const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const { derivePasswordHash } = require("../src/routes/auth");
const { createApp } = require("../server");
const contract = require("../shared/contract");
const { MAX_BYTES } = require("../src/middleware/upload");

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
  ukuran_lampiran: 12345,
  tanggal_kirim: new Date("2026-01-15T10:00:00Z"),
  nama_mahasiswa: "Test Student",
};
const student = { nim: "2024001", nama_mahasiswa: "Test Student", email_mahasiswa: "student@example.test" };
const otherStudent = { nim: "2024999", nama_mahasiswa: "Other Student", email_mahasiswa: "other@example.test" };
const students = [student, otherStudent];
const aspirations = [aspiration];
const history = [];
const loginAttempts = new Map();
let server;
let baseUrl;
let adminCookie;
let studentCookie;
let failNextInsert = false;
let riwayatQueries = 0;
const storedFiles = new Map();
const destroyed = [];
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function attachmentFile(name, type, bytes) {
  return new File([bytes], name, { type });
}

const storage = {
  async uploadRaw(buffer, extension) {
    const publicId = crypto.randomBytes(16).toString("hex") + extension;
    storedFiles.set(publicId, Buffer.from(buffer));
    return { publicId, bytes: buffer.length };
  },
  async destroyRaw(publicId) {
    destroyed.push(publicId);
    storedFiles.delete(publicId);
  },
  async fetchRaw(publicId) {
    const bytes = storedFiles.get(publicId);
    if (!bytes) throw Object.assign(new Error("Lampiran tidak dapat diambil"), { status: 404 });
    return Buffer.from(bytes);
  },
};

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
      if (failNextInsert) {
        failNextInsert = false;
        throw new Error("simulated insert failure");
      }
      const newAspiration = {
        id_aspirasi: aspirations.length + 59,
        nim: params[0],
        isi_aspirasi: params[1],
        kategori: params[2],
        anonim: params[3],
        status: "Menunggu",
        lampiran: params[4],
        nama_lampiran: params[5],
        ukuran_lampiran: params[6],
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
      const match = students.find((item) => item.nim === params[0] && item.email_mahasiswa === params[1]);
      return [[match].filter(Boolean)];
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
      riwayatQueries += 1;
      return [history
        .filter((entry) => !sql.includes("IN (?)") || params[0].map(String).includes(String(entry.id_aspirasi)))
        .map((entry) => ({ ...entry, nama_admin: "Test Admin" }))];
    }
    if (sql.includes("FROM form_aspirasi a") && sql.includes("WHERE a.nim = ?")) {
      return [aspirations.filter((record) => record.nim === params[0]).map((record) => ({ ...record }))];
    }
    if (sql.includes("FROM form_aspirasi WHERE id_aspirasi")) {
      const record = aspirations.find((item) => String(item.id_aspirasi) === String(params[0]));
      return [[record ? {
        id_aspirasi: record.id_aspirasi,
        nim: record.nim,
        anonim: record.anonim,
        lampiran: record.lampiran,
        nama_lampiran: record.nama_lampiran,
      } : undefined].filter(Boolean)];
    }
    throw new Error(`Unexpected test query: ${sql}`);
  },
};

before(async () => {
  process.env.JWT_SECRET = jwtSecret;
  process.env.NODE_ENV = "test";
  delete process.env.VERCEL;
  storedFiles.set(aspiration.lampiran, Buffer.from("private attachment"));
  const salt = crypto.randomBytes(16).toString("hex");
  database.admin = {
    id_admin: 4,
    nama_admin: "Test Admin",
    email_admin: "admin@example.test",
    password_salt: salt,
    password_hash: (await derivePasswordHash("private-test-admin-password", salt)).toString("hex"),
  };
  server = createApp({ database, storage }).listen(0, "127.0.0.1");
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
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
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

  const historyQueriesBefore = riwayatQueries;
  const adminListResponse = await fetch(`${baseUrl}/admin/aspirasi`, { headers: { Cookie: adminCookie } });
  assert.equal(adminListResponse.status, 200);
  assert.equal(riwayatQueries - historyQueriesBefore, 1);
  const adminList = await adminListResponse.json();
  assert.equal(adminList[0].attachments[0].name, "lampiran-59.png");
  assert.equal(adminList[0].attachments[0].size, aspiration.ukuran_lampiran);
  assert.equal(adminList[0].attachments[0].url, "/aspirasi/59/lampiran");
  assert.equal(JSON.stringify(adminList).includes("cloudinary"), false);
  assert.equal(JSON.stringify(adminList).includes(aspiration.nama_lampiran), false);

  const adminDownload = await fetch(`${baseUrl}/aspirasi/59/lampiran`, { headers: { Cookie: adminCookie } });
  assert.equal(adminDownload.status, 200);
  assert.match(adminDownload.headers.get("content-disposition"), /lampiran-59\.png/);
  assert.equal(adminDownload.headers.get("content-disposition").includes(aspiration.nama_lampiran), false);

  const ownHistoryResponse = await fetch(`${baseUrl}/aspirasi/saya`, { headers: { Cookie: studentCookie } });
  const ownRecord = (await ownHistoryResponse.json()).find((record) => record.id === "59");
  assert.equal(ownRecord.attachment.originalName, aspiration.nama_lampiran);
  assert.equal(ownRecord.attachment.size, aspiration.ukuran_lampiran);
  const ownerDownload = await fetch(`${baseUrl}/aspirasi/59/lampiran`, { headers: { Cookie: studentCookie } });
  assert.equal(ownerDownload.status, 200);
  assert.ok(ownerDownload.headers.get("content-disposition").includes(aspiration.nama_lampiran));
  assert.equal(Buffer.from(await ownerDownload.arrayBuffer()).toString(), "private attachment");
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

test("unsupported, mismatched, and oversized attachments are rejected before upload", async () => {
  const storedBefore = storedFiles.size;
  const destroyedBefore = destroyed.length;
  const cases = [
    {
      name: "catatan.txt",
      type: "text/plain",
      bytes: Buffer.from("bukan lampiran"),
      status: 400,
      error: "Tipe file tidak didukung",
    },
    {
      name: "foto.png",
      type: "image/png",
      bytes: Buffer.from("ini bukan PNG"),
      status: 400,
      error: "Format lampiran tidak cocok dengan isi file.",
    },
    {
      name: "besar.png",
      type: "image/png",
      bytes: Buffer.concat([PNG_MAGIC, Buffer.alloc(MAX_BYTES)]),
      status: 413,
      error: "Ukuran file maksimal 4 MB",
    },
  ];

  for (const item of cases) {
    const form = new FormData();
    form.set("category", "akademik");
    form.set("aspiration", "Lampiran ini harus ditolak.");
    form.set("attachment", attachmentFile(item.name, item.type, item.bytes));
    const response = await fetch(`${baseUrl}/aspirasi`, {
      method: "POST",
      headers: { Cookie: studentCookie },
      body: form,
    });
    assert.equal(response.status, item.status, item.name);
    assert.equal((await response.json()).error, item.error);
  }

  assert.equal(storedFiles.size, storedBefore);
  assert.equal(destroyed.length, destroyedBefore);
});

test("attachment downloads require the owner or an admin and stay on this server", async () => {
  const unauthenticated = await fetch(`${baseUrl}/aspirasi/59/lampiran`);
  assert.equal(unauthenticated.status, 401);
  assert.equal((await unauthenticated.json()).error, "Token tidak ada");

  const otherLogin = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: otherStudent.email_mahasiswa, nim: otherStudent.nim }),
  });
  assert.equal(otherLogin.status, 200);
  const otherCookie = otherLogin.headers.get("set-cookie").split(";")[0];
  const denied = await fetch(`${baseUrl}/aspirasi/59/lampiran`, { headers: { Cookie: otherCookie } });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, "Akses ditolak");

  const textOnly = await fetch(`${baseUrl}/aspirasi/60/lampiran`, { headers: { Cookie: studentCookie } });
  assert.equal(textOnly.status, 404);
  assert.equal((await textOnly.json()).error, "Lampiran tidak ditemukan");

  const adminDownload = await fetch(`${baseUrl}/aspirasi/59/lampiran`, { headers: { Cookie: adminCookie } });
  assert.equal(adminDownload.status, 200);
  assert.equal(adminDownload.headers.get("content-type"), "image/png");
  assert.match(adminDownload.headers.get("content-disposition"), /inline; filename="lampiran-59\.png"/);
  assert.equal(adminDownload.headers.get("cache-control"), "private, no-store");
  assert.equal([...adminDownload.headers.values()].join(" ").includes("cloudinary"), false);
  assert.equal(Buffer.from(await adminDownload.arrayBuffer()).toString(), "private attachment");
});

test("a valid attachment is stored by public id and removed when the database insert fails", async () => {
  const form = new FormData();
  form.set("category", "fasilitas");
  form.set("aspiration", "Mohon perbaikan dengan bukti.");
  form.set("anonymous", "on");
  form.set("attachment", attachmentFile("bukti-rahasia.png", "image/png", PNG_MAGIC));
  const response = await fetch(`${baseUrl}/aspirasi`, {
    method: "POST",
    headers: { Cookie: studentCookie },
    body: form,
  });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal(created.hasAttachment, true);
  const saved = aspirations.find((item) => String(item.id_aspirasi) === created.id);
  assert.match(saved.lampiran, /^[a-f0-9]{32}\.png$/);
  assert.equal(saved.nama_lampiran, "bukti-rahasia.png");
  assert.equal(saved.ukuran_lampiran, PNG_MAGIC.length);

  const download = await fetch(`${baseUrl}/aspirasi/${created.id}/lampiran`, { headers: { Cookie: adminCookie } });
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), new RegExp(`lampiran-${created.id}\\.png`));
  assert.equal(download.headers.get("content-disposition").includes("bukti-rahasia.png"), false);
  assert.equal(Buffer.compare(Buffer.from(await download.arrayBuffer()), PNG_MAGIC), 0);

  failNextInsert = true;
  const failing = new FormData();
  failing.set("category", "akademik");
  failing.set("aspiration", "Transaksi ini gagal setelah unggah.");
  failing.set("attachment", attachmentFile("bukti.pdf", "application/pdf", Buffer.from("%PDF-1.7\n")));
  const failed = await fetch(`${baseUrl}/aspirasi`, {
    method: "POST",
    headers: { Cookie: studentCookie },
    body: failing,
  });
  assert.equal(failed.status, 500);
  const removed = destroyed.at(-1);
  assert.match(removed, /^[a-f0-9]{32}\.pdf$/);
  assert.equal(storedFiles.has(removed), false);
  assert.equal(aspirations.some((item) => item.lampiran === removed), false);
});
