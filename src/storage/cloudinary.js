const crypto = require("node:crypto");

const DELIVERY_HOST = "res.cloudinary.com";
const URL_TTL_SECONDS = 60;

function createStorage(sdk) {
  return {
    async uploadRaw(buffer, extension) {
      const publicId = crypto.randomBytes(16).toString("hex") + extension;
      const result = await new Promise((resolve, reject) => {
        const stream = sdk.uploader.upload_stream({
          resource_type: "raw",
          type: "authenticated",
          public_id: publicId,
          overwrite: false,
          unique_filename: false,
          use_filename: false,
        }, (error, uploaded) => (error ? reject(error) : resolve(uploaded)));
        stream.end(buffer);
      });
      if (!result || typeof result.public_id !== "string" || !result.public_id) {
        throw new Error("Upload lampiran gagal");
      }
      return { publicId: result.public_id, bytes: buffer.length };
    },

    async destroyRaw(publicId) {
      await sdk.uploader.destroy(publicId, { resource_type: "raw", type: "authenticated" });
    },

    async fetchRaw(publicId) {
      const url = sdk.url(publicId, {
        resource_type: "raw",
        type: "authenticated",
        sign_url: true,
        secure: true,
        expires_at: Math.floor(Date.now() / 1000) + URL_TTL_SECONDS,
      });
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.hostname !== DELIVERY_HOST) {
        throw Object.assign(new Error("Lampiran tidak dapat diambil"), { status: 502 });
      }
      let response;
      try {
        response = await fetch(url);
      } catch {
        throw Object.assign(new Error("Lampiran tidak dapat diambil"), { status: 502 });
      }
      if (!response.ok) {
        throw Object.assign(new Error("Lampiran tidak dapat diambil"), { status: response.status === 404 ? 404 : 502 });
      }
      return Buffer.from(await response.arrayBuffer());
    },
  };
}

let singleton;

function getStorage() {
  if (!singleton) {
    const cloudinary = require("cloudinary").v2;
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    singleton = createStorage(cloudinary);
  }
  return singleton;
}

module.exports = { createStorage, getStorage, URL_TTL_SECONDS };
