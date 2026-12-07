const router = require('express').Router();
const pool = require('../db/connection');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken, requireRole('admin')); // everything below is admin-only

const STATUSES = ['Menunggu', 'Diproses', 'Diteruskan', 'Selesai', 'Ditolak'];

router.get('/aspirasi', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, m.nama_mahasiswa, m.email_mahasiswa
       FROM form_aspirasi a JOIN mahasiswa m ON m.nim = a.nim
       ORDER BY a.tanggal_kirim DESC`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/aspirasi/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status tidak valid' });
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query(
        'UPDATE form_aspirasi SET status = ?, id_admin = ? WHERE id_aspirasi = ?',
        [status, req.user.id_admin, req.params.id]
      );
      if (result.affectedRows === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Tidak ditemukan' });
      }
      await conn.query(
        'INSERT INTO riwayat_status (id_aspirasi, id_admin, status) VALUES (?, ?, ?)',
        [req.params.id, req.user.id_admin, status]
      );
      await conn.commit();
      res.json({ ok: true, status });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    next(err);
  }
});

router.patch('/aspirasi/:id/teruskan', async (req, res, next) => {
  try {
    const { id_unit } = req.body;
    const [unit] = await pool.query('SELECT id_unit FROM pihak_kampus WHERE id_unit = ?', [id_unit]);
    if (unit.length === 0) return res.status(400).json({ error: 'Unit tidak ditemukan' });
    await pool.query(
      'UPDATE form_aspirasi SET id_unit = ?, id_admin = ? WHERE id_aspirasi = ?',
      [id_unit, req.user.id_admin, req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;