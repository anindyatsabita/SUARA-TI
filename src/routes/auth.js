const router = require('express').Router();
const jwt = require('jsonwebtoken');
const pool = require('../db/connection');

const sign = (payload) =>
  jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '2h' });

router.post('/login', async (req, res, next) => {
  try {
    const { email, nim } = req.body;
    if (!email || !nim) {
      return res.status(400).json({ error: 'Email dan NIM wajib diisi' });
    }
    const [rows] = await pool.query(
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
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email wajib diisi' });
    const [rows] = await pool.query(
      'SELECT id_admin, nama_admin FROM administrator WHERE email_admin = ?',
      [email]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Autentikasi gagal' });
    }
    const token = sign({ id_admin: rows[0].id_admin, role: 'admin' });
    res.json({ token, nama: rows[0].nama_admin });
  } catch (err) {
    next(err);
  }
});

module.exports = router;