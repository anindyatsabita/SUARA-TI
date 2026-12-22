const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const { derivePasswordHash } = require("../src/routes/auth");
const { createApp } = require("../server");

const jwtSecret = "test-only-jwt-secret-not-for-production";
const student = { nim: "2024001", nama_mahasiswa: "Test Student", email_mahasiswa: "student@example.test" };
const adminPassword = "private-test-admin-password";
let server;
let baseUrl;

const database = {
  async query(sql, params = []) {
    if (sql.includes("FROM mahasiswa WHERE")) {
      return [[student.nim === params[0] && student.email_mahasiswa === params[1] ? student : undefined].filter(Boolean)];
    }
    if (sql.includes("FROM administrator WHERE")) {
      const admin = database.admin;
      return [[admin && admin.email_admin === params[0] ? admin : undefined].filter(Boolean)];
    }
    throw new Error(`Unexpected test query: ${sql}`);
  },
};

before(async () => {
  process.env.JWT_SECRET = jwtSecret;
  const salt = crypto.randomBytes(16).toString("hex");
  database.admin = {
    id_admin: 4,
    nama_admin: "Test Admin",
    email_admin: "admin@example.test",
    password_salt: salt,
    password_hash: (await derivePasswordHash(adminPassword, salt)).toString("hex"),
  };
  server = createApp({ database }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  delete process.env.JWT_SECRET;
});

test("student pages and aspiration APIs require authentication", async () => {
  for (const page of ["/", "/index.html", "/form.html", "/riwayat.html", "/detail.html"]) {
    const response = await fetch(`${baseUrl}${page}`, { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/login.html");
  }
  const response = await fetch(`${baseUrl}/aspirasi/publik`);
  assert.equal(response.status, 401);
});

test("student login uses registered email and NIM and grants only student access", async () => {
  const denied = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: student.email_mahasiswa, nim: "wrong" }),
  });
  assert.equal(denied.status, 401);

  const response = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: student.email_mahasiswa, nim: student.nim }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const page = await fetch(`${baseUrl}/form.html`, { headers: { Cookie: cookie.split(";")[0] } });
  assert.equal(page.status, 200);
  const adminPage = await fetch(`${baseUrl}/admin/dashboard.html`, {
    headers: { Cookie: cookie.split(";")[0] },
    redirect: "manual",
  });
  assert.equal(adminPage.status, 302);
});

test("admin pages are protected and admin authentication requires the stored password", async () => {
  const unguardedPage = await fetch(`${baseUrl}/admin/dashboard.html`, { redirect: "manual" });
  assert.equal(unguardedPage.status, 302);

  const denied = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: database.admin.email_admin, password: "wrong-password" }),
  });
  assert.equal(denied.status, 401);

  const response = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: database.admin.email_admin, password: adminPassword }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const page = await fetch(`${baseUrl}/admin/dashboard.html`, { headers: { Cookie: cookie } });
  assert.equal(page.status, 200);
  const studentPage = await fetch(`${baseUrl}/index.html`, { headers: { Cookie: cookie }, redirect: "manual" });
  assert.equal(studentPage.status, 302);
});
