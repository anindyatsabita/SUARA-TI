const express = require("express");
const contract = require("../../shared/contract");
const { requireRole } = require("../middleware/auth");

const DONE = contract.databaseStatuses.complete;

// Memberi dan membatalkan upvote. Dipasang di bawah /aspirasi (sudah melewati verifyToken).
function createUpvoteRouter(pool) {
  const router = express.Router();

  const changeUpvote = (voted) => async (req, res, next) => {
    try {
      const { id } = req.params;
      const [rows] = await pool.query("SELECT nim, status FROM form_aspirasi WHERE id_aspirasi = ?", [id]);
      if (!rows.length) return res.status(404).json({ error: "Aspirasi tidak ditemukan" });
      if (rows[0].nim === req.user.nim) {
        return res.status(403).json({ error: "Tidak bisa upvote aspirasi sendiri" });
      }
      if (contract.normalizeStatus(rows[0].status) === "complete") {
        return res.status(409).json({ error: "Aspirasi sudah selesai, upvote dibekukan" });
      }

      // Status diperiksa lagi di dalam query, untuk berjaga bila admin baru saja menyelesaikannya
      const sql = voted
        ? `INSERT IGNORE INTO upvote (id_aspirasi, nim)
           SELECT id_aspirasi, ? FROM form_aspirasi WHERE id_aspirasi = ? AND status <> ?`
        : `DELETE FROM upvote WHERE nim = ? AND id_aspirasi IN
           (SELECT id_aspirasi FROM form_aspirasi WHERE id_aspirasi = ? AND status <> ?)`;
      await pool.query(sql, [req.user.nim, id, DONE]);

      const [[total]] = await pool.query("SELECT COUNT(*) AS jumlah FROM upvote WHERE id_aspirasi = ?", [id]);
      return res.json({ upvotes: Number(total.jumlah), voted });
    } catch (error) {
      return next(error);
    }
  };

  router.put("/:id/upvote", requireRole("mahasiswa"), changeUpvote(true));
  router.delete("/:id/upvote", requireRole("mahasiswa"), changeUpvote(false));
  return router;
}

module.exports = createUpvoteRouter;
