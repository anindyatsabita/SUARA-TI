const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const readline = require("node:readline");

const PORT = Number(process.env.PORT || 3000);
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const PASSWORD_HASH_BYTES = 64;
const USERS_FILE = process.env.SUARA_TI_USERS_FILE || path.join(__dirname, "data", "users.json");
const ASPIRATIONS_FILE = process.env.SUARA_TI_ASPIRATIONS_FILE || path.join(__dirname, "data", "aspirations.json");
const UPLOADS_DIR = process.env.SUARA_TI_UPLOADS_DIR || path.join(__dirname, "data", "uploads");
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_ATTACHMENT_BYTES + 64 * 1024;
const CATEGORIES = new Set([
  "Akademik",
  "Fasilitas",
  "Bullying dan Kekerasan",
  "Administrasi",
  "Keuangan dan Beasiswa",
  "Teknologi dan Sistem Informasi",
  "Lainnya",
]);
const STATUSES = new Set(["pending", "progress", "complete"]);
const STATUS_LABELS = {
  pending: "Belum Diproses",
  progress: "Sedang Diproses",
  complete: "Sudah Tuntas",
};
const PUBLIC_FILES = new Set([
  "app.js",
  "detail.html",
  "form.html",
  "index.html",
  "login.css",
  "login.html",
  "login.js",
  "riwayat.html",
  "styles.css",
]);
const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

function derivePasswordHash(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, PASSWORD_HASH_BYTES, (error, hash) => {
      if (error) reject(error);
      else resolve(hash.toString("hex"));
    });
  });
}

async function loadUsers(usersFile) {
  let contents;
  try {
    contents = await fs.readFile(usersFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const users = JSON.parse(contents);
  if (!Array.isArray(users) || users.some((user) =>
    typeof user.name !== "string"
    || typeof user.email !== "string"
    || typeof user.salt !== "string"
    || !/^[a-f0-9]{32}$/i.test(user.salt)
    || typeof user.passwordHash !== "string"
    || !/^[a-f0-9]{128}$/i.test(user.passwordHash)
  )) {
    throw new Error(`Account file has an invalid format: ${usersFile}`);
  }
  return users;
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let tooLarge = false;
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      if (tooLarge) return;
      if (tooLarge) return;
      body += chunk;
      if (body.length > 16_384) {
        tooLarge = true;
      }
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(Object.assign(new Error("Request body is too large."), { statusCode: 413 }));
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON."), { statusCode: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function readMultipartBody(request, boundary) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      if (tooLarge) return;
      length += chunk.length;
      if (length > MAX_MULTIPART_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(Object.assign(new Error("Ukuran permintaan melebihi batas 5 MB."), { statusCode: 413 }));
        return;
      }
      try {
        resolve(parseMultipart(Buffer.concat(chunks), boundary));
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function parseMultipart(body, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const fields = Object.create(null);
  let position = 0;
  if (!body.subarray(0, delimiter.length).equals(delimiter)) {
    throw Object.assign(new Error("Format lampiran tidak valid."), { statusCode: 400 });
  }
  position = delimiter.length;

  while (position < body.length) {
    if (body.subarray(position, position + 2).equals(Buffer.from("--"))) break;
    if (!body.subarray(position, position + 2).equals(Buffer.from("\r\n"))) {
      throw Object.assign(new Error("Format lampiran tidak valid."), { statusCode: 400 });
    }
    position += 2;
    const headerEnd = body.indexOf(Buffer.from("\r\n\r\n"), position);
    if (headerEnd < 0) throw Object.assign(new Error("Format lampiran tidak valid."), { statusCode: 400 });
    const headerText = body.subarray(position, headerEnd).toString("latin1");
    const disposition = headerText.match(/^content-disposition:\s*form-data;([^\r\n]+)$/im)?.[1];
    const fieldName = disposition?.match(/(?:^|;)\s*name="([^"]*)"/i)?.[1];
    const fileName = disposition?.match(/(?:^|;)\s*filename="([^"]*)"/i)?.[1];
    if (!fieldName) throw Object.assign(new Error("Format formulir tidak valid."), { statusCode: 400 });
    if (Object.hasOwn(fields, fieldName)) {
      throw Object.assign(new Error("Formulir berisi kolom ganda."), { statusCode: 400 });
    }

    const valueStart = headerEnd + 4;
    const nextBoundary = body.indexOf(delimiter, valueStart);
    if (nextBoundary < 0) throw Object.assign(new Error("Format lampiran tidak valid."), { statusCode: 400 });
    let valueEnd = nextBoundary;
    if (body.subarray(valueEnd - 2, valueEnd).equals(Buffer.from("\r\n"))) valueEnd -= 2;
    const value = body.subarray(valueStart, valueEnd);

    if (fileName !== undefined) {
      if (fileName && value.length) {
        if (fields.attachment) {
          throw Object.assign(new Error("Hanya satu lampiran yang dapat dikirim."), { statusCode: 400 });
        }
        fields.attachment = {
          originalName: path.basename(fileName.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 180),
          mediaType: headerText.match(/^content-type:\s*([^\r\n]+)/im)?.[1]?.trim().toLowerCase() || "",
          data: value,
        };
      }
    } else {
      fields[fieldName] = value.toString("utf8");
    }
    position = nextBoundary + delimiter.length;
  }

  if (!body.subarray(position, position + 2).equals(Buffer.from("--"))) {
    throw Object.assign(new Error("Format lampiran tidak valid."), { statusCode: 400 });
  }
  return fields;
}

async function loadAspirations(filePath) {
  let contents;
  try {
    contents = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const records = JSON.parse(contents);
  if (!Array.isArray(records) || records.some((item) =>
    typeof item.id !== "string"
    || typeof item.ownerEmail !== "string"
    || typeof item.category !== "string"
    || typeof item.text !== "string"
    || !STATUSES.has(item.status)
  )) {
    throw new Error(`Aspirations file has an invalid format: ${filePath}`);
  }
  return records;
}

async function saveAspirations(filePath, records) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, `${JSON.stringify(records, null, 2)}\n`, { flag: "wx" });
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true });
    throw error;
  }
}

function validateAttachment(file) {
  if (!file) return null;
  if (file.data.length > MAX_ATTACHMENT_BYTES) {
    throw Object.assign(new Error("Ukuran file melebihi batas maksimal 5 MB."), { statusCode: 413 });
  }
  const extension = path.extname(file.originalName).toLowerCase();
  const signatures = {
    ".jpg": { mediaType: "image/jpeg", valid: (data) => data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
    ".jpeg": { mediaType: "image/jpeg", valid: (data) => data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
    ".png": { mediaType: "image/png", valid: (data) => data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
    ".pdf": { mediaType: "application/pdf", valid: (data) => data.subarray(0, 5).toString("ascii") === "%PDF-" },
  };
  const format = signatures[extension];
  if (!format || !format.valid(file.data)) {
    throw Object.assign(new Error("Format file harus JPG, PNG, atau PDF yang valid."), { statusCode: 400 });
  }
  return { ...file, mediaType: format.mediaType };
}

function publicAspiration(item) {
  return {
    id: item.id,
    category: item.category,
    text: item.text,
    status: item.status,
    date: item.date,
    authorName: item.anonymous ? "Anonim" : item.authorName,
    anonymous: item.anonymous,
    hasAttachment: Boolean(item.attachment),
  };
}

function personalAspiration(item) {
  return {
    ...publicAspiration(item),
    attachment: item.attachment ? {
      id: item.attachment.id,
      originalName: item.attachment.originalName,
      size: item.attachment.size,
    } : null,
  };
}

function sendJson(response, statusCode, data, headers = {}) {
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(data));
}

function getSession(request, sessions) {
  const token = request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("suara_ti_session="))
    ?.slice("suara_ti_session=".length);
  if (!token) return null;

  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function createServer({
  rootDir = __dirname,
  usersFile = USERS_FILE,
  aspirationsFile = ASPIRATIONS_FILE,
  uploadsDir = UPLOADS_DIR,
  secureCookies = process.env.NODE_ENV === "production",
} = {}) {
  const sessions = new Map();
  const secure = secureCookies ? "; Secure" : "";
  let writeQueue = Promise.resolve();
  const withWriteLock = (operation) => {
    const result = writeQueue.then(operation);
    writeQueue = result.catch(() => {});
    return result;
  };

  return http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, "http://localhost");
    const pathname = requestUrl.pathname;

    try {
      if (request.method === "POST" && pathname === "/api/login") {
        const body = await readRequestBody(request);
        const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body?.password === "string" ? body.password : "";
        if (!email || !password) {
          sendJson(response, 400, { message: "Masukkan email dan password." });
          return;
        }

        const users = await loadUsers(usersFile);
        const user = users.find((account) => account.email.toLowerCase() === email);
        const salt = user?.salt || "suara-ti-invalid-user-salt";
        const candidateHash = await derivePasswordHash(password, salt);
        if (!user || !crypto.timingSafeEqual(
          Buffer.from(candidateHash, "hex"),
          Buffer.from(user.passwordHash, "hex"),
        )) {
          sendJson(response, 401, { message: "Email atau password salah. Silakan coba lagi." });
          return;
        }

        const now = Date.now();
        for (const [token, session] of sessions) {
          if (session.expiresAt <= now) sessions.delete(token);
        }
        const token = crypto.randomBytes(32).toString("base64url");
        sessions.set(token, { name: user.name, email: user.email.toLowerCase(), expiresAt: now + SESSION_DURATION_SECONDS * 1000 });
        sendJson(response, 200, { name: user.name }, {
          "Set-Cookie": `suara_ti_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DURATION_SECONDS}${secure}`,
        });
        return;
      }

      const session = getSession(request, sessions);
      if (pathname.startsWith("/api/") && pathname !== "/api/login" && pathname !== "/api/logout") {
        if (!session) {
          sendJson(response, 401, { message: "Silakan login kembali." });
          return;
        }

        if (request.method === "GET" && pathname === "/api/aspirations/public") {
          const records = await loadAspirations(aspirationsFile);
          sendJson(response, 200, records
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
            .map(publicAspiration));
          return;
        }

        if (request.method === "GET" && pathname === "/api/aspirations/mine") {
          const records = await loadAspirations(aspirationsFile);
          sendJson(response, 200, records
            .filter((item) => item.ownerEmail === session.email)
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
            .map(personalAspiration));
          return;
        }

        if (request.method === "GET" && pathname === "/api/stats") {
          const records = await loadAspirations(aspirationsFile);
          const counts = { total: records.length, pending: 0, progress: 0, complete: 0 };
          for (const item of records) counts[item.status] += 1;
          sendJson(response, 200, counts);
          return;
        }

        if (request.method === "POST" && pathname === "/api/aspirations") {
          const contentType = request.headers["content-type"] || "";
          const boundary = contentType.match(/^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i);
          if (!boundary) {
            sendJson(response, 415, { message: "Kirim formulir menggunakan multipart/form-data." });
            return;
          }
          const boundaryValue = boundary[1] || boundary[2];
          if (boundaryValue.length > 70 || !/^[0-9a-z'()+_,\-./:=?]+$/i.test(boundaryValue)) {
            sendJson(response, 400, { message: "Format formulir tidak valid." });
            return;
          }
          const fields = await readMultipartBody(request, boundaryValue);
          if (Object.keys(fields).some((field) => !["category", "aspiration", "anonymous", "attachment"].includes(field))) {
            sendJson(response, 400, { message: "Formulir berisi kolom yang tidak dikenal." });
            return;
          }
          const category = typeof fields.category === "string" ? fields.category.trim() : "";
          const text = typeof fields.aspiration === "string" ? fields.aspiration.trim() : "";
          const anonymousValue = fields.anonymous || "";
          if (!CATEGORIES.has(category)) {
            sendJson(response, 400, { message: "Pilih kategori aspirasi yang valid." });
            return;
          }
          if (!text || text.length > 1000) {
            sendJson(response, 400, { message: "Isi aspirasi wajib diisi dan maksimal 1000 karakter." });
            return;
          }
          if (anonymousValue !== "" && anonymousValue !== "on" && anonymousValue !== "true") {
            sendJson(response, 400, { message: "Pilihan anonim tidak valid." });
            return;
          }

          const attachment = validateAttachment(fields.attachment);
          const record = {
            id: crypto.randomUUID(),
            ownerEmail: session.email,
            authorName: session.name,
            anonymous: anonymousValue === "on" || anonymousValue === "true",
            category,
            text,
            status: "pending",
            createdAt: new Date().toISOString(),
            date: new Intl.DateTimeFormat("id-ID", {
              dateStyle: "long",
              timeStyle: "short",
              timeZone: "Asia/Jakarta",
            }).format(new Date()),
            attachment: attachment ? {
              id: crypto.randomUUID(),
              originalName: attachment.originalName,
              mediaType: attachment.mediaType,
              size: attachment.data.length,
            } : null,
          };

          await withWriteLock(async () => {
            let storedAttachmentPath;
            try {
              if (attachment) {
                await fs.mkdir(uploadsDir, { recursive: true });
                storedAttachmentPath = path.join(uploadsDir, `${record.attachment.id}${path.extname(attachment.originalName).toLowerCase()}`);
                await fs.writeFile(storedAttachmentPath, attachment.data, { flag: "wx" });
              }
              const records = await loadAspirations(aspirationsFile);
              await saveAspirations(aspirationsFile, [...records, record]);
            } catch (error) {
              if (storedAttachmentPath) await fs.rm(storedAttachmentPath, { force: true });
              throw error;
            }
          });
          sendJson(response, 201, personalAspiration(record));
          return;
        }

        const detailMatch = pathname.match(/^\/api\/aspirations\/([0-9a-f-]{36})$/i);
        if (request.method === "GET" && detailMatch) {
          const records = await loadAspirations(aspirationsFile);
          const record = records.find((item) => item.id === detailMatch[1]);
          if (!record) {
            sendJson(response, 404, { message: "Aspirasi tidak ditemukan." });
            return;
          }
          sendJson(response, 200, publicAspiration(record));
          return;
        }

        const attachmentMatch = pathname.match(/^\/api\/attachments\/([0-9a-f-]{36})$/i);
        if (request.method === "GET" && attachmentMatch) {
          const records = await loadAspirations(aspirationsFile);
          const record = records.find((item) =>
            item.ownerEmail === session.email && item.attachment?.id === attachmentMatch[1]);
          if (!record) {
            sendJson(response, 404, { message: "Lampiran tidak ditemukan." });
            return;
          }
          const extension = path.extname(record.attachment.originalName).toLowerCase();
          const filePath = path.join(uploadsDir, `${record.attachment.id}${extension}`);
          const data = await fs.readFile(filePath);
          response.writeHead(200, {
            "Cache-Control": "no-store",
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(record.attachment.originalName)}`,
            "Content-Length": data.length,
            "Content-Type": record.attachment.mediaType,
            "X-Content-Type-Options": "nosniff",
          });
          response.end(request.method === "HEAD" ? undefined : data);
          return;
        }

        if (pathname.startsWith("/api/")) {
          sendJson(response, 404, { message: "Not found." });
          return;
        }
      }

      if (request.method === "POST" && pathname === "/api/logout") {
        const session = getSession(request, sessions);
        if (session) {
          const token = request.headers.cookie
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith("suara_ti_session="))
            .slice("suara_ti_session=".length);
          sessions.delete(token);
        }
        sendJson(response, 200, { ok: true }, {
          "Set-Cookie": `suara_ti_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
        });
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        sendJson(response, 405, { message: "Method not allowed." }, { Allow: "GET, HEAD, POST" });
        return;
      }

      const isLoginPage = pathname === "/login.html";
      if (pathname === "/" || pathname === "/index.html" || pathname === "/form.html"
        || pathname === "/riwayat.html" || pathname === "/detail.html") {
        if (!session) {
          response.writeHead(302, { Location: "/login.html", "Cache-Control": "no-store" });
          response.end();
          return;
        }
        if (pathname === "/") {
          response.writeHead(302, { Location: "/index.html", "Cache-Control": "no-store" });
          response.end();
          return;
        }
      } else if (isLoginPage && session) {
        response.writeHead(302, { Location: "/index.html", "Cache-Control": "no-store" });
        response.end();
        return;
      }

      const filename = pathname === "/" ? "index.html" : pathname.slice(1);
      if (!PUBLIC_FILES.has(filename)) {
        sendJson(response, 404, { message: "Not found." });
        return;
      }
      const content = await fs.readFile(path.join(rootDir, filename));
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": CONTENT_TYPES[path.extname(filename)],
        "X-Content-Type-Options": "nosniff",
      });
      response.end(request.method === "HEAD" ? undefined : content);
    } catch (error) {
      if (response.headersSent || response.destroyed) return;
      if (error.statusCode) {
        sendJson(response, error.statusCode, { message: error.message });
        return;
      }
      console.error("Request failed:", error);
      sendJson(response, 500, { message: "Terjadi kesalahan server. Silakan coba lagi." });
    }
  });
}

async function createUser() {
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (prompt) => new Promise((resolve) => input.question(prompt, resolve));
  const name = (await ask("Nama mahasiswa: ")).trim();
  const email = (await ask("Email mahasiswa: ")).trim().toLowerCase();
  input.close();

  const password = await readHiddenPassword("Password (minimal 12 karakter): ");
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
    throw new Error("Nama, email yang valid, dan password minimal 12 karakter wajib diisi.");
  }
  const users = await loadUsers(USERS_FILE);
  if (users.some((user) => user.email.toLowerCase() === email)) {
    throw new Error("Akun dengan email tersebut sudah terdaftar.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = await derivePasswordHash(password, salt);
  await fs.mkdir(path.dirname(USERS_FILE), { recursive: true });
  await fs.writeFile(USERS_FILE, `${JSON.stringify([...users, { name, email, salt, passwordHash }], null, 2)}\n`);
  console.log(`Akun untuk ${email} berhasil dibuat.`);
}

async function setAspirationStatus(id, status) {
  if (!id || !STATUSES.has(status)) {
    throw new Error("Gunakan: node server.js --set-status <id> <pending|progress|complete>");
  }
  const records = await loadAspirations(ASPIRATIONS_FILE);
  const record = records.find((item) => item.id === id);
  if (!record) throw new Error(`Aspirasi dengan ID ${id} tidak ditemukan.`);
  record.status = status;
  record.statusUpdatedAt = new Date().toISOString();
  await saveAspirations(ASPIRATIONS_FILE, records);
  console.log(`Status aspirasi ${id} diperbarui menjadi ${STATUS_LABELS[status]}.`);
}

function readHiddenPassword(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdin.setRawMode) {
      reject(new Error("Buat akun dari terminal interaktif agar password tidak ditampilkan."));
      return;
    }
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    process.stdin.resume();
    let password = "";
    const onData = (key) => {
      if (key === "\u0003") {
        cleanup();
        reject(new Error("Pembuatan akun dibatalkan."));
      } else if (key === "\r" || key === "\n") {
        cleanup();
        process.stdout.write("\n");
        resolve(password);
      } else if (key === "\u007f" || key === "\b") {
        password = password.slice(0, -1);
      } else {
        password += key;
      }
    };
    const cleanup = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
    };
    process.stdin.on("data", onData);
  });
}

if (require.main === module) {
  if (process.argv[2] === "--create-user") {
    createUser().catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  } else if (process.argv[2] === "--set-status") {
    setAspirationStatus(process.argv[3], process.argv[4]).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  } else {
    createServer().listen(PORT, () => {
      console.log(`SUARA-TI is running at http://localhost:${PORT}`);
    });
  }
}

module.exports = { createServer, derivePasswordHash };
