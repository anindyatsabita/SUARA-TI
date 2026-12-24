const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const { derivePasswordHash, LOCKOUT_MINUTES } = require("../src/routes/auth");
const { createApp } = require("../server");

const jwtSecret = "test-only-jwt-secret-not-for-production";
const student = { nim: "2024001", nama_mahasiswa: "Test Student", email_mahasiswa: "student@example.test" };
const adminPassword = "private-test-admin-password";
let server;
let baseUrl;
let previousNodeEnv;
let previousVercel;
const attempts = new Map();

const connection = {
  async beginTransaction() {},
  async commit() {},
  async rollback() {},
  release() {},
  async query(sql, params = []) {
    if (sql.includes("INSERT IGNORE INTO login_attempts")) {
      if (!attempts.has(params[0])) attempts.set(params[0], { failed_attempts: 0, locked_until: 0 });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("SELECT failed_attempts")) {
      const state = attempts.get(params[0]);
      return [[{
        failed_attempts: state.failed_attempts,
        lock_expired: Boolean(state.locked_until && state.locked_until <= Date.now()),
        is_locked: state.locked_until > Date.now(),
        retry_after: Math.max(0, Math.ceil((state.locked_until - Date.now()) / 1000)),
      }]];
    }
    if (sql.includes("UPDATE login_attempts")) {
      attempts.set(params[2], {
        failed_attempts: params[0],
        locked_until: params[1] ? Date.now() + LOCKOUT_MINUTES * 60 * 1000 : 0,
      });
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected auth test transaction query: ${sql}`);
  },
};

const database = {
  async getConnection() {
    return connection;
  },
  async query(sql, params = []) {
    if (sql.includes("SELECT GREATEST") && sql.includes("login_attempts")) {
      const state = attempts.get(params[0]);
      return [state?.locked_until > Date.now()
        ? [{ retry_after: Math.ceil((state.locked_until - Date.now()) / 1000) }]
        : []];
    }
    if (sql.includes("DELETE FROM login_attempts")) {
      attempts.delete(params[0]);
      return [{ affectedRows: 1 }];
    }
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
  previousNodeEnv = process.env.NODE_ENV;
  previousVercel = process.env.VERCEL;
  process.env.NODE_ENV = "test";
  delete process.env.VERCEL;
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
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
  if (previousVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = previousVercel;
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

test("eight consecutive failures trigger a temporary IP lockout across login routes", async () => {
  async function studentLogin(nim, headers = {}) {
    return fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ email: student.email_mahasiswa, nim }),
    });
  }

  for (let attempt = 0; attempt < 7; attempt += 1) {
    assert.equal((await studentLogin("incorrect")).status, 401);
  }
  assert.equal((await studentLogin(student.nim)).status, 200);

  for (let attempt = 0; attempt < 7; attempt += 1) {
    assert.equal((await studentLogin("incorrect")).status, 401);
  }
  const eighthFailure = await studentLogin("incorrect");
  assert.equal(eighthFailure.status, 429);
  assert.equal(Number(eighthFailure.headers.get("retry-after")), LOCKOUT_MINUTES * 60);

  const changedRequest = await studentLogin(student.nim, {
    "X-Forwarded-For": "203.0.113.99",
    Cookie: "suara_ti_session=unrelated",
  });
  assert.equal(changedRequest.status, 429);
  const otherLoginRoute = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: database.admin.email_admin, password: adminPassword }),
  });
  assert.equal(otherLoginRoute.status, 200);
});
