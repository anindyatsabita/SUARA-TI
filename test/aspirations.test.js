const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { derivePasswordHash } = require("../src/routes/auth");
const { createApp } = require("../server");
const contract = require("../shared/contract");

const jwtSecret = "test-only-jwt-secret-not-for-production";
const aspiration = {
  id_aspirasi: 59,
  nim: "2024001",
  isi_aspirasi: "Mohon penambahan jadwal konsultasi.",
  kategori: "Akademik",
  anonim: 1,
  status: "Menunggu",
  lampiran: "private.png",
  nama_lampiran: "student-name-and-id.png",
  tanggal_kirim: new Date("2026-01-15T10:00:00Z"),
  nama_mahasiswa: "Test Student",
};
const student = { nim: "2024001", nama_mahasiswa: "Test Student", email_mahasiswa: "student@example.test" };
const aspirations = [aspiration];
const history = [];
const loginAttempts = new Map();
let server;
let baseUrl;
let adminCookie;
let studentCookie;
let uploadsDir;

const connection = {
  async beginTransaction() {},
  async commit() {},
  async rollback() {},
  release() {},
  async query(sql, params = []) {
    if (sql.includes("INSERT IGNORE INTO login_attempts")) {
      if (!loginAttempts.has(params[0])) loginAttempts.set(params[0], { failed_attempts: 0, locked_until: 0 });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("SELECT failed_attempts")) {
      const state = loginAttempts.get(params[0]);
      return [[{
        failed_attempts: state.failed_attempts,
        lock_expired: Boolean(state.locked_until && state.locked_until <= Date.now()),
        is_locked: state.locked_until > Date.now(),
        retry_after: Math.max(0, Math.ceil((state.locked_until - Date.now()) / 1000)),
      }]];
    }
    if (sql.includes("UPDATE login_attempts")) {
      loginAttempts.set(params[2], {
        failed_attempts: params[0],
        locked_until: params[1] ? Date.now() + 15 * 60 * 1000 : 0,
      });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("INSERT INTO form_aspirasi")) {
      const newAspiration = {
        id_aspirasi: 60,
        nim: params[0],
        isi_aspirasi: params[1],
        kategori: params[2],
        anonim: params[3],
        status: "Menunggu",
        lampiran: params[4],
        nama_lampiran: params[5],
        tanggal_kirim: new Date(),
        nama_mahasiswa: student.nama_mahasiswa,
      };
      aspirations.push(newAspiration);
      return [{ insertId: newAspiration.id_aspirasi }];
    }
    if (sql.includes("INSERT INTO riwayat_status") && sql.includes("(id_aspirasi, status)")) {
      history.push({ id_aspirasi: params[0], status: params[1] });
      return [{ insertId: history.length }];
    }
    if (sql.includes("SELECT status FROM form_aspirasi")) {
      const record = aspirations.find((item) => String(item.id_aspirasi) === params[0]);
      return [[record ? { status: record.status } : undefined].filter(Boolean)];
    }
    if (sql.includes("UPDATE form_aspirasi SET status")) {
      const record = aspirations.find((item) => String(item.id_aspirasi) === params[2]);
      if (record) record.status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("INSERT INTO riwayat_status")) {
      history.push({ id_aspirasi: params[0], id_admin: params[1], status: params[2], info: params[3] });
      return [{ insertId: history.length }];
    }
    throw new Error(`Unexpected connection query: ${sql}`);
  },
};

const database = {
  async getConnection() {
    return connection;
  },
  async query(sql, params = []) {
    if (sql.includes("SELECT GREATEST") && sql.includes("login_attempts")) {
      const state = loginAttempts.get(params[0]);
      return [state?.locked_until > Date.now()
        ? [{ retry_after: Math.ceil((state.locked_until - Date.now()) / 1000) }]
        : []];
    }
    if (sql.includes("DELETE FROM login_attempts")) {
      loginAttempts.delete(params[0]);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("FROM mahasiswa WHERE")) {
      return [[student.nim === params[0] && student.email_mahasiswa === params[1] ? student : undefined].filter(Boolean)];
    }
    if (sql.includes("FROM administrator WHERE")) {
      const admin = database.admin;
      return [[admin && admin.email_admin === params[0] ? admin : undefined].filter(Boolean)];
    }
    if (sql.includes("GROUP BY status")) {
      const statuses = new Map();
      for (const record of aspirations) statuses.set(record.status, (statuses.get(record.status) || 0) + 1);
      return [[...statuses].map(([status, jumlah]) => ({ status, jumlah }))];
    }
    if (sql.includes("FROM form_aspirasi a JOIN mahasiswa")) {
      return [aspirations.map((record) => ({ ...record }))];
    }
    if (sql.includes("FROM riwayat_status")) {
      return [[]];
    }
    if (sql.includes("FROM form_aspirasi a") && sql.includes("WHERE a.nim = ?")) {
      return [aspirations.filter((record) => record.nim === params[0]).map((record) => ({ ...record }))];
    }
    if (sql.includes("SELECT nim, lampiran, nama_lampiran FROM form_aspirasi")) {
      const record = aspirations.find((item) => String(item.id_aspirasi) === params[0]);
      return [[record ? { nim: record.nim, lampiran: record.lampiran, nama_lampiran: record.nama_lampiran, anonim: record.anonim, id_aspirasi: record.id_aspirasi } : undefined].filter(Boolean)];
    }
    throw new Error(`Unexpected test query: ${sql}`);
  },
};

before(async () => {
  process.env.JWT_SECRET = jwtSecret;
  uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), "suara-ti-upload-test-"));
  await fs.writeFile(path.join(uploadsDir, "private.png"), Buffer.from("private attachment"));
  const salt = crypto.randomBytes(16).toString("hex");
  database.admin = {
    id_admin: 4,
    nama_admin: "Test Admin",
    email_admin: "admin@example.test",
    password_salt: salt,
    password_hash: (await derivePasswordHash("private-test-admin-password", salt)).toString("hex"),
  };
  server = createApp({ database, uploadsDir }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: database.admin.email_admin, password: "private-test-admin-password" }),
  });
  assert.equal(login.status, 200);
  adminCookie = login.headers.get("set-cookie").split(";")[0];
  const studentLogin = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: student.email_mahasiswa, nim: student.nim }),
  });
  assert.equal(studentLogin.status, 200);
  studentCookie = studentLogin.headers.get("set-cookie").split(";")[0];
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(uploadsDir, { recursive: true, force: true });
  delete process.env.JWT_SECRET;
});

test("category and status normalization preserves the API contract", () => {
  assert.equal(contract.normalizeCategory("Teknologi dan Sistem Informasi"), "teknologi_dan_sistem_informasi");
  assert.equal(contract.normalizeCategory("academic"), "akademik");
  assert.equal(contract.normalizeStatus("Menunggu"), "pending");
  assert.equal(contract.normalizeStatus("Diproses"), "progress");
  assert.equal(contract.normalizeStatus("Selesai"), "complete");
  assert.equal(contract.normalizeStatus("invalid"), null);
});

test("student submissions appear in public and owner-only histories", async () => {
  const form = new FormData();
  form.set("category", "teknologi_dan_sistem_informasi");
  form.set("aspiration", "Mohon perbaikan sistem informasi.");
  form.set("anonymous", "on");
  const submittedResponse = await fetch(`${baseUrl}/aspirasi`, {
    method: "POST",
    headers: { Cookie: studentCookie },
    body: form,
  });
  assert.equal(submittedResponse.status, 201);
  const submitted = await submittedResponse.json();
  assert.equal(submitted.category, "teknologi_dan_sistem_informasi");
  assert.equal(submitted.status, "pending");
  assert.equal(submitted.anonymous, true);

  const publicResponse = await fetch(`${baseUrl}/aspirasi/publik`, { headers: { Cookie: studentCookie } });
  const publicRecords = await publicResponse.json();
  assert.equal(publicRecords.find((record) => record.id === submitted.id).authorName, "Anonim");

  const ownResponse = await fetch(`${baseUrl}/aspirasi/saya`, { headers: { Cookie: studentCookie } });
  const ownRecords = await ownResponse.json();
  const ownRecord = ownRecords.find((record) => record.id === submitted.id);
  assert.ok(ownRecord);
  assert.equal(ownRecord.authorName, "Anda");
});

test("anonymous attachment filenames stay private except in the owner's history and download", async () => {
  const publicDetailResponse = await fetch(`${baseUrl}/aspirasi/59`, { headers: { Cookie: adminCookie } });
  assert.equal(publicDetailResponse.status, 200);
  const publicDetail = await publicDetailResponse.json();
  assert.equal(publicDetail.authorName, "Anonim");
  assert.equal(publicDetail.attachments[0].name, "lampiran-59.png");
  assert.equal(JSON.stringify(publicDetail).includes(aspiration.nama_lampiran), false);

  const adminListResponse = await fetch(`${baseUrl}/admin/aspirasi`, { headers: { Cookie: adminCookie } });
  assert.equal(adminListResponse.status, 200);
  const adminList = await adminListResponse.json();
  assert.equal(adminList[0].attachments[0].name, "lampiran-59.png");
  assert.equal(JSON.stringify(adminList).includes(aspiration.nama_lampiran), false);

  const adminDownload = await fetch(`${baseUrl}/aspirasi/59/lampiran`, { headers: { Cookie: adminCookie } });
  assert.equal(adminDownload.status, 200);
  assert.match(adminDownload.headers.get("content-disposition"), /lampiran-59\.png/);
  assert.equal(adminDownload.headers.get("content-disposition").includes(aspiration.nama_lampiran), false);

  const ownHistoryResponse = await fetch(`${baseUrl}/aspirasi/saya`, { headers: { Cookie: studentCookie } });
  const ownRecord = (await ownHistoryResponse.json()).find((record) => record.id === "59");
  assert.equal(ownRecord.attachment.originalName, aspiration.nama_lampiran);
  const ownerDownload = await fetch(`${baseUrl}/aspirasi/59/lampiran`, { headers: { Cookie: studentCookie } });
  assert.equal(ownerDownload.status, 200);
  assert.ok(ownerDownload.headers.get("content-disposition").includes(aspiration.nama_lampiran));
});

test("only admins may persist a status change, and student-facing metrics reflect it", async () => {
  const unauthorized = await fetch(`${baseUrl}/admin/aspirasi/59/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "progress", info: "Sedang ditinjau." }),
  });
  assert.equal(unauthorized.status, 401);

  const invalid = await fetch(`${baseUrl}/admin/aspirasi/59/status`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "unknown", info: "Status tidak valid." }),
  });
  assert.equal(invalid.status, 400);

  for (const [status, databaseStatus] of [["progress", "Diproses"], ["complete", "Selesai"]]) {
    const response = await fetch(`${baseUrl}/admin/aspirasi/59/status`, {
      method: "PATCH",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ status, info: `Pembaruan ${status}.` }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, status);
    assert.equal(aspiration.status, databaseStatus);
  }

  const changedHistory = history.filter((entry) => entry.id_aspirasi === "59");
  assert.equal(changedHistory.length, 2);
  assert.equal(changedHistory[1].status, "Selesai");
  const statsResponse = await fetch(`${baseUrl}/aspirasi/statistik`, { headers: { Cookie: adminCookie } });
  assert.deepEqual(await statsResponse.json(), { total: 2, pending: 1, progress: 0, complete: 1 });
  const publicResponse = await fetch(`${baseUrl}/aspirasi/publik`, { headers: { Cookie: adminCookie } });
  const records = await publicResponse.json();
  const updatedRecord = records.find((record) => record.id === "59");
  assert.ok(updatedRecord);
  assert.equal(updatedRecord.status, "complete");
  assert.equal(updatedRecord.authorName, "Anonim");
});
