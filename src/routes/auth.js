const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");

const SESSION_SECONDS = 2 * 60 * 60;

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

function createAuthRouter(pool) {
  const router = express.Router();

  router.post("/login", async (req, res, next) => {
    try {
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const nim = typeof req.body?.nim === "string" ? req.body.nim.trim() : "";
      if (!email || !nim) return res.status(400).json({ error: "Email dan NIM wajib diisi" });
      const [rows] = await pool.query(
        "SELECT nim, nama_mahasiswa FROM mahasiswa WHERE nim = ? AND LOWER(email_mahasiswa) = ?",
        [nim, email],
      );
      if (!rows.length) return res.status(401).json({ error: "Autentikasi gagal" });

      const token = sign({ nim: rows[0].nim, role: "mahasiswa" });
      setSessionCookie(res, token);
      return res.json({ token, nama: rows[0].nama_mahasiswa, role: "mahasiswa" });
    } catch (error) {
      next(error);
    }
  });

  router.post("/admin/login", async (req, res, next) => {
    try {
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!email || !password) return res.status(400).json({ error: "Email dan password admin wajib diisi" });
      const [rows] = await pool.query(
        `SELECT id_admin, nama_admin, password_salt, password_hash
         FROM administrator WHERE LOWER(email_admin) = ?`,
        [email],
      );
      if (!rows.length || !rows[0].password_salt || !rows[0].password_hash) {
        return res.status(401).json({ error: "Autentikasi gagal" });
      }

      const hash = await derivePasswordHash(password, rows[0].password_salt);
      const expected = Buffer.from(rows[0].password_hash, "hex");
      if (expected.length !== hash.length || !crypto.timingSafeEqual(hash, expected)) {
        return res.status(401).json({ error: "Autentikasi gagal" });
      }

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
