const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createStorage } = require("../src/storage/cloudinary");

function fakeSdk() {
  const calls = [];
  return {
    calls,
    uploader: {
      upload_stream(options, callback) {
        calls.push({ upload: options });
        return {
          end(buffer) {
            callback(null, { public_id: options.public_id, bytes: buffer.length });
          },
        };
      },
      async destroy(publicId, options) {
        calls.push({ destroy: publicId, options });
        return { result: "ok" };
      },
    },
    url(publicId, options) {
      calls.push({ sign: publicId, options });
      return `https://res.cloudinary.com/demo/raw/authenticated/${publicId}?signature=test`;
    },
  };
}

test("raw authenticated uploads keep the extension and are not delivered by a public URL", async () => {
  const sdk = fakeSdk();
  const storage = createStorage(sdk);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const uploaded = await storage.uploadRaw(png, ".png");

  assert.match(uploaded.publicId, /^[a-f0-9]{32}\.png$/);
  assert.equal(uploaded.bytes, png.length);
  const options = sdk.calls[0].upload;
  assert.equal(options.resource_type, "raw");
  assert.equal(options.type, "authenticated");
  assert.equal(options.public_id, uploaded.publicId);
  assert.equal(options.overwrite, false);

  await storage.destroyRaw(uploaded.publicId);
  assert.deepEqual(sdk.calls.at(-1), {
    destroy: uploaded.publicId,
    options: { resource_type: "raw", type: "authenticated" },
  });
});

test("attachment bytes are fetched through a short-lived signed Cloudinary URL", async () => {
  const sdk = fakeSdk();
  const storage = createStorage(sdk);
  const payload = Buffer.from("private attachment");
  const seen = [];
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    seen.push(url);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from(payload).buffer,
    };
  };
  try {
    const bytes = await storage.fetchRaw("abc123.png");
    assert.deepEqual(bytes, payload);
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(seen.length, 1);
  const signed = new URL(seen[0]);
  assert.equal(signed.protocol, "https:");
  assert.equal(signed.hostname, "res.cloudinary.com");
  assert.equal(sdk.calls[0].sign, "abc123.png");
  assert.equal(sdk.calls[0].options.resource_type, "raw");
  assert.equal(sdk.calls[0].options.type, "authenticated");
  assert.equal(sdk.calls[0].options.sign_url, true);
  assert.equal(sdk.calls[0].options.secure, true);
  assert.ok(sdk.calls[0].options.expires_at > Math.floor(Date.now() / 1000));
});

test("signed URL hosts other than Cloudinary are refused before any request", async () => {
  const sdk = fakeSdk();
  sdk.url = () => "https://files.example.test/secret.pdf";
  const storage = createStorage(sdk);
  let called = false;
  const originalFetch = global.fetch;
  global.fetch = async () => {
    called = true;
    throw new Error("network must not be called");
  };
  try {
    await assert.rejects(
      () => storage.fetchRaw("secret.pdf"),
      (error) => error.status === 502,
    );
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(called, false);
});
