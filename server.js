const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const readline = require("node:readline");

const PORT = Number(process.env.PORT || 3000);
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const PASSWORD_HASH_BYTES = 64;
const USERS_FILE = process.env.SUARA_TI_USERS_FILE || path.join(__dirname, "data", "users.json");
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

function createServer({ rootDir = __dirname, usersFile = USERS_FILE, secureCookies = process.env.NODE_ENV === "production" } = {}) {
  const sessions = new Map();
  const secure = secureCookies ? "; Secure" : "";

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
        sessions.set(token, { name: user.name, expiresAt: now + SESSION_DURATION_SECONDS * 1000 });
        sendJson(response, 200, { name: user.name }, {
          "Set-Cookie": `suara_ti_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DURATION_SECONDS}${secure}`,
        });
        return;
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

      const session = getSession(request, sessions);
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
  } else {
    createServer().listen(PORT, () => {
      console.log(`SUARA-TI is running at http://localhost:${PORT}`);
    });
  }
}

module.exports = { createServer, derivePasswordHash };
