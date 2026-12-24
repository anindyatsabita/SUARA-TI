const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../db/connection');

const sign = (payload) =>
  jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '2h' });

function derivePasswordHash(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, hash) => {
      if (error) reject(error);
      else resolve(hash);
    });
  });
}

function createAuthRouter(database = pool) {
  const router = express.Router();

  router.post('/login', async (req, res, next) => {
    try {
      const { email, nim } = req.body;
      if (!email || !nim) {
        return res.status(400).json({ error: 'Email dan NIM wajib diisi' });
      }
      const [rows] = await database.query(
        'SELECT nim, nama_mahasiswa FROM mahasiswa WHERE nim = ? AND email_mahasiswa = ?',
        [nim, email]
      );
      if (rows.length === 0) {
        return res.status(401).json({ error: 'Autentikasi gagal' }); // "Tampilan login gagal"
      }
      const token = sign({ nim: rows[0].nim, role: 'mahasiswa' });
      res.json({ token, nama: rows[0].nama_mahasiswa });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/login', async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!email || password.length < 8) {
        return res.status(400).json({ error: 'Email dan password minimal 8 karakter wajib diisi' });
      }
      const [rows] = await database.query(
        `SELECT id_admin, nama_admin, password_salt, password_hash
         FROM administrator WHERE LOWER(email_admin) = ?`,
        [email]
      );
      if (!rows.length || !rows[0].password_salt || !rows[0].password_hash) {
        return res.status(401).json({ error: 'Autentikasi gagal' });
      }
      const hash = await derivePasswordHash(password, rows[0].password_salt);
      const expected = Buffer.from(rows[0].password_hash, 'hex');
      if (expected.length !== hash.length || !crypto.timingSafeEqual(hash, expected)) {
        return res.status(401).json({ error: 'Autentikasi gagal' });
      }
      const token = sign({ id_admin: rows[0].id_admin, role: 'admin' });
      res.json({ token, nama: rows[0].nama_admin });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const router = createAuthRouter();
router.createAuthRouter = createAuthRouter;
router.derivePasswordHash = derivePasswordHash;

module.exports = router;