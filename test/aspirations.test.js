const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { after, before, test } = require("node:test");
const { createServer, derivePasswordHash } = require("../server");

const accounts = [
  { name: "Student One", email: "one@student.example.edu", password: "private-test-password-one" },
  { name: "Student Two", email: "two@student.example.edu", password: "private-test-password-two" },
];
let server;
let baseUrl;
let tempDirectory;
let ownerCookie;
let otherCookie;

async function login(account) {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

function aspirationForm({ category = "Akademik", text = "Mohon penambahan jadwal konsultasi.", anonymous = false, attachment } = {}) {
  const form = new FormData();
  form.set("category", category);
  form.set("aspiration", text);
  if (anonymous) form.set("anonymous", "on");
  if (attachment) form.set("attachment", new Blob([attachment.data], { type: attachment.type }), attachment.name);
  return form;
}

before(async () => {
  tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "suara-ti-aspirations-"));
  const usersFile = path.join(tempDirectory, "users.json");
  const userRecords = await Promise.all(accounts.map(async (account) => {
    const salt = crypto.randomBytes(16).toString("hex");
    return {
      name: account.name,
      email: account.email,
      salt,
      passwordHash: await derivePasswordHash(account.password, salt),
    };
  }));
  await fs.writeFile(usersFile, JSON.stringify(userRecords));
  server = createServer({
    usersFile,
    aspirationsFile: path.join(tempDirectory, "aspirations.json"),
    uploadsDir: path.join(tempDirectory, "uploads"),
    secureCookies: false,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  ownerCookie = await login(accounts[0]);
  otherCookie = await login(accounts[1]);
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(tempDirectory, { recursive: true, force: true });
});

test("aspiration APIs require an authenticated session", async () => {
  const response = await fetch(`${baseUrl}/api/aspirations/public`);
  assert.equal(response.status, 401);
});

test("submissions are persisted and appear in public and owner-only histories", async () => {
  const response = await fetch(`${baseUrl}/api/aspirations`, {
    method: "POST",
    headers: { Cookie: ownerCookie },
    body: aspirationForm({ anonymous: true }),
  });
  assert.equal(response.status, 201);
  const submitted = await response.json();
  assert.equal(submitted.status, "pending");
  assert.equal(submitted.authorName, "Anonim");
  assert.equal(submitted.anonymous, true);
  assert.equal(submitted.category, "Akademik");
  assert.ok(submitted.id);

  const publicResponse = await fetch(`${baseUrl}/api/aspirations/public`, { headers: { Cookie: ownerCookie } });
  const publicItems = await publicResponse.json();
  assert.equal(publicItems.length, 1);
  assert.equal(publicItems[0].authorName, "Anonim");
  assert.equal("ownerEmail" in publicItems[0], false);

  const detailResponse = await fetch(`${baseUrl}/api/aspirations/${submitted.id}`, {
    headers: { Cookie: otherCookie },
  });
  const detail = await detailResponse.json();
  assert.equal(detailResponse.status, 200);
  assert.equal(detail.authorName, "Anonim");
  assert.equal("ownerEmail" in detail, false);

  const ownResponse = await fetch(`${baseUrl}/api/aspirations/mine`, { headers: { Cookie: ownerCookie } });
  const ownItems = await ownResponse.json();
  assert.equal(ownItems.length, 1);
  assert.equal(ownItems[0].id, submitted.id);

  const otherResponse = await fetch(`${baseUrl}/api/aspirations/mine`, { headers: { Cookie: otherCookie } });
  assert.deepEqual(await otherResponse.json(), []);
});

test("category and content are validated on the server", async () => {
  for (const fields of [
    { category: "Tidak Dikenal", text: "Isi aspirasi." },
    { category: "Akademik", text: "  " },
    { category: "Akademik", text: "a".repeat(1001) },
  ]) {
    const response = await fetch(`${baseUrl}/api/aspirations`, {
      method: "POST",
      headers: { Cookie: ownerCookie },
      body: aspirationForm({ category: fields.category, text: fields.text }),
    });
    assert.equal(response.status, 400);
  }
});

test("attachments are stored privately and verified by file signature", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const accepted = await fetch(`${baseUrl}/api/aspirations`, {
    method: "POST",
    headers: { Cookie: ownerCookie },
    body: aspirationForm({ text: "Aspirasi dengan lampiran.", attachment: { name: "bukti.png", type: "image/png", data: png } }),
  });
  assert.equal(accepted.status, 201);
  const record = await accepted.json();
  assert.equal(record.hasAttachment, true);
  assert.equal(record.attachment.originalName, "bukti.png");

  const download = await fetch(`${baseUrl}/api/attachments/${record.attachment.id}`, { headers: { Cookie: ownerCookie } });
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);

  const denied = await fetch(`${baseUrl}/api/attachments/${record.attachment.id}`, { headers: { Cookie: otherCookie } });
  assert.equal(denied.status, 404);

  const rejected = await fetch(`${baseUrl}/api/aspirations`, {
    method: "POST",
    headers: { Cookie: ownerCookie },
    body: aspirationForm({ attachment: { name: "palsu.png", type: "image/png", data: Buffer.from("not an image") } }),
  });
  assert.equal(rejected.status, 400);
});

test("status metrics count persisted records by their real status", async () => {
  const file = path.join(tempDirectory, "aspirations.json");
  const records = JSON.parse(await fs.readFile(file, "utf8"));
  for (const [index, status] of [[0, "progress"], [1, "complete"]]) {
    const result = spawnSync(process.execPath, [
      path.join(__dirname, "..", "server.js"),
      "--set-status",
      records[index].id,
      status,
    ], {
      encoding: "utf8",
      env: { ...process.env, SUARA_TI_ASPIRATIONS_FILE: file },
    });
    assert.equal(result.status, 0, result.stderr);
  }

  const response = await fetch(`${baseUrl}/api/stats`, { headers: { Cookie: ownerCookie } });
  assert.deepEqual(await response.json(), { total: 2, pending: 0, progress: 1, complete: 1 });
});
