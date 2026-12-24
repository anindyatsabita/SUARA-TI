const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");

const SESSION_SECONDS = 2 * 60 * 60;
const MAX_FAILED_LOGINS = 8;
const LOCKOUT_MINUTES = 15;

function sign(payload) {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET belum dikonfigurasi.");
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: SESSION_SECONDS });
}

function setSessionCookie(response, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `suara_ti_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}${secure}`,
  );
}

function derivePasswordHash(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, hash) => {
      if (error) reject(error);
      else resolve(hash);
    });
  });
}

function getLoginKey(req) {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET belum dikonfigurasi.");
  return crypto.createHmac("sha256", process.env.JWT_SECRET).update(`${req.ip}|${req.path}|${String(req.body?.email || "").trim().toLowerCase()}`)
.digest("hex");
}

async function getLockout(pool, key) {
  const [rows] = await pool.query(
    `SELECT GREATEST(0, TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP, locked_until)) AS retry_after
     FROM login_attempts
     WHERE ip_hash = ? AND locked_until > CURRENT_TIMESTAMP`,
    [key],
  );
  return rows[0] ? Number(rows[0].retry_after) : 0;
}

async function recordFailedLogin(pool, key) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      "INSERT IGNORE INTO login_attempts (ip_hash, failed_attempts) VALUES (?, 0)",
      [key],
    );
    const [rows] = await connection.query(
      `SELECT failed_attempts,
              locked_until <= CURRENT_TIMESTAMP AS lock_expired,
              locked_until > CURRENT_TIMESTAMP AS is_locked,
              GREATEST(0, TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP, locked_until)) AS retry_after
       FROM login_attempts WHERE ip_hash = ? FOR UPDATE`,
      [key],
    );
    const current = rows[0];
    if (Number(current.is_locked)) {
      await connection.commit();
      return Number(current.retry_after);
    }

    const attempts = Number(current.lock_expired) ? 0 : Number(current.failed_attempts);
    const nextAttempts = attempts + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_LOGINS;
    await connection.query(
      `UPDATE login_attempts
       SET failed_attempts = ?, locked_until = IF(?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ${LOCKOUT_MINUTES} MINUTE), NULL)
       WHERE ip_hash = ?`,
      [nextAttempts, shouldLock, key],
    );
    await connection.commit();
    return shouldLock ? LOCKOUT_MINUTES * 60 : 0;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function clearFailedLogins(pool, key) {
  await pool.query("DELETE FROM login_attempts WHERE ip_hash = ?", [key]);
}

function respondLockedOut(res, retryAfter) {
  if (!retryAfter) return false;
  res.setHeader("Retry-After", String(retryAfter));
  res.status(429).json({ error: "Terlalu banyak percobaan login. Coba lagi setelah 15 menit." });
  return true;
}

async function beginLoginAttempt(pool, req, res) {
  const key = getLoginKey(req);
  const retryAfter = await getLockout(pool, key);
  if (respondLockedOut(res, retryAfter)) return null;
  return key;
}

async function rejectLogin(pool, key, res, status = 401) {
  const retryAfter = await recordFailedLogin(pool, key);
  if (respondLockedOut(res, retryAfter)) return;
  return res.status(status).json({ error: "Autentikasi gagal" });
}

function createAuthRouter(pool) {
  const router = express.Router();

  router.post("/login", async (req, res, next) => {
    try {
      const loginKey = await beginLoginAttempt(pool, req, res);
      if (!loginKey) return;
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const nim = typeof req.body?.nim === "string" ? req.body.nim.trim() : "";
      if (!email || !nim) return rejectLogin(pool, loginKey, res, 400);
      const [rows] = await pool.query(
        "SELECT nim, nama_mahasiswa FROM mahasiswa WHERE nim = ? AND LOWER(email_mahasiswa) = ?",
        [nim, email],
      );
      if (!rows.length) return rejectLogin(pool, loginKey, res);

      await clearFailedLogins(pool, loginKey);
      const token = sign({ nim: rows[0].nim, role: "mahasiswa" });
      setSessionCookie(res, token);
      return res.json({ token, nama: rows[0].nama_mahasiswa, role: "mahasiswa" });
    } catch (error) {
      next(error);
    }
  });

  router.post("/admin/login", async (req, res, next) => {
    try {
      const loginKey = await beginLoginAttempt(pool, req, res);
      if (!loginKey) return;
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!email || !password) return rejectLogin(pool, loginKey, res, 400);
      const [rows] = await pool.query(
        `SELECT id_admin, nama_admin, password_salt, password_hash
         FROM administrator WHERE LOWER(email_admin) = ?`,
        [email],
      );
      if (!rows.length || !rows[0].password_salt || !rows[0].password_hash) {
        return rejectLogin(pool, loginKey, res);
      }

      const hash = await derivePasswordHash(password, rows[0].password_salt);
      const expected = Buffer.from(rows[0].password_hash, "hex");
      if (expected.length !== hash.length || !crypto.timingSafeEqual(hash, expected)) {
        return rejectLogin(pool, loginKey, res);
      }

      await clearFailedLogins(pool, loginKey);
      const token = sign({ id_admin: rows[0].id_admin, role: "admin" });
      setSessionCookie(res, token);
      return res.json({ token, nama: rows[0].nama_admin, role: "admin" });
    } catch (error) {
      next(error);
    }
  });

  router.post("/logout", (req, res) => {
    res.setHeader("Set-Cookie", "suara_ti_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
    res.json({ ok: true });
  });

  return router;
}

module.exports = createAuthRouter;
module.exports.derivePasswordHash = derivePasswordHash;
module.exports.MAX_FAILED_LOGINS = MAX_FAILED_LOGINS;
module.exports.LOCKOUT_MINUTES = LOCKOUT_MINUTES;
