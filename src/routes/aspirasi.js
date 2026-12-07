const router = require('express').Router();
const pool = require('../db/connection');
const { verifyToken, requireRole } = require('../middleware/auth');
const upload = require('../middleware/upload');

const CATEGORIES = ['akademik', 'fasilitas', 'layanan', 'lainnya'];

// Submit. The field names match your HTML: category, aspiration, anonymous, attachment
router.post(
  '/',
  verifyToken,
  requireRole('mahasiswa'),
  upload.single('attachment'),
  async (req, res, next) => {
    try {
      const { category, aspiration } = req.body;

      // Validasi form
      if (!CATEGORIES.includes(category) || !aspiration || !aspiration.trim()) {
        return res.status(400).json({ error: 'Form tidak lengkap' }); // "Form tidak terkirim"
      }

      const anonim = req.body.anonymous === 'on' || req.body.anonymous === 'true' ? 1 : 0;
      const lampiran = req.file ? req.file.filename : null;

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [result] = await conn.query(
          `INSERT INTO form_aspirasi (nim, isi_aspirasi, kategori, anonim, lampiran)
           VALUES (?, ?, ?, ?, ?)`,
          [req.user.nim, aspiration.trim(), category, anonim, lampiran]
        );
        await conn.query(
          'INSERT INTO riwayat_status (id_aspirasi, status) VALUES (?, ?)',
          [result.insertId, 'Menunggu']
        );
        await conn.commit();
        res.status(201).json({ kode: result.insertId, status: 'Menunggu' });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    } catch (err) {
      next(err);
    }
  }
);

// Public list: anonymous posts hide the sender, and the NIM is never returned
router.get('/publik', verifyToken, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.id_aspirasi, a.kategori, a.isi_aspirasi, a.status, a.tanggal_kirim,
              CASE WHEN a.anonim = 1 THEN NULL ELSE m.nama_mahasiswa END AS pengirim
       FROM form_aspirasi a
       JOIN mahasiswa m ON m.nim = a.nim
       ORDER BY a.tanggal_kirim DESC`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// My own aspirations
router.get('/saya', verifyToken, requireRole('mahasiswa'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id_aspirasi, kategori, isi_aspirasi, status, lampiran, tanggal_kirim
       FROM form_aspirasi WHERE nim = ? ORDER BY tanggal_kirim DESC`,
      [req.user.nim]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Status history (owner or admin only)
router.get('/:id/riwayat', verifyToken, async (req, res, next) => {
  try {
    const [owner] = await pool.query(
      'SELECT nim FROM form_aspirasi WHERE id_aspirasi = ?', [req.params.id]
    );
    if (owner.length === 0) return res.status(404).json({ error: 'Tidak ditemukan' });
    if (req.user.role !== 'admin' && owner[0].nim !== req.user.nim) {
      return res.status(403).json({ error: 'Akses ditolak' });
    }
    const [rows] = await pool.query(
      `SELECT status, tanggal_update FROM riwayat_status
       WHERE id_aspirasi = ? ORDER BY tanggal_update`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

module.exports = router;