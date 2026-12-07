const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { createServer, derivePasswordHash } = require("../server");

const email = "test@student.example.edu";
const password = "a-private-test-password";
let server;
let baseUrl;
let tempDirectory;
let cookie;

before(async () => {
  tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "suara-ti-auth-"));
  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = await derivePasswordHash(password, salt);
  const usersFile = path.join(tempDirectory, "users.json");
  await fs.writeFile(usersFile, JSON.stringify([{ name: "Test Student", email, salt, passwordHash }]));
  server = createServer({ usersFile, secureCookies: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(tempDirectory, { recursive: true, force: true });
});

test("unauthenticated requests are redirected away from protected pages", async () => {
  for (const page of ["/", "/index.html", "/form.html", "/riwayat.html", "/detail.html"]) {
    const response = await fetch(`${baseUrl}${page}`, { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/login.html");
  }
});

test("invalid credentials are rejected and protected pages remain unavailable", async () => {
  for (const credentials of [
    { email, password: "incorrect-password" },
    { email: "unknown@student.example.edu", password },
  ]) {
    const response = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    assert.equal(response.status, 401);
    assert.match((await response.json()).message, /Email atau password salah/);
  }
  const page = await fetch(`${baseUrl}/form.html`, { redirect: "manual" });
  assert.equal(page.status, 302);
});

test("registered users receive an HttpOnly session and can access protected pages", async () => {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.match(response.headers.get("set-cookie"), /SameSite=Lax/);
  cookie = response.headers.get("set-cookie").split(";")[0];

  const page = await fetch(`${baseUrl}/form.html`, { headers: { Cookie: cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Sampaikan Aspirasi/);
});

test("logout invalidates the session", async () => {
  const response = await fetch(`${baseUrl}/api/logout`, {
    method: "POST",
    headers: { Cookie: cookie },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);

  const page = await fetch(`${baseUrl}/index.html`, {
    headers: { Cookie: cookie },
    redirect: "manual",
  });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("location"), "/login.html");
});
