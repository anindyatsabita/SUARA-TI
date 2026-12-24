const express = require("express");
const path = require("node:path");
const contract = require("../../shared/contract");
const { verifyToken, requireRole } = require("../middleware/auth");
const { attachmentDisplayName, normalizeRecord } = require("./aspirasi");

function toTimestamp(value) {
  return value ? new Date(value).toISOString() : null;
}

function mimeTypeFor(filename) {
  const extension = path.extname(filename || "").toLowerCase();
  if (extension === ".pdf") return "application/pdf";
  if (extension === ".png") return "image/png";
  return "image/jpeg";
}

function createAdminRouter(pool) {
  const router = express.Router();
  const adminOnly = [verifyToken, requireRole("admin")];

  router.get("/aspirasi", ...adminOnly, async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT a.id_aspirasi, a.nim, a.isi_aspirasi, a.kategori, a.anonim,
                a.status, a.lampiran, a.nama_lampiran, a.ukuran_lampiran, a.tanggal_kirim, m.nama_mahasiswa
         FROM form_aspirasi a JOIN mahasiswa m ON m.nim = a.nim
         ORDER BY a.tanggal_kirim DESC, a.id_aspirasi DESC`,
      );
      const historyById = new Map();
      if (rows.length) {
        const [historyRows] = await pool.query(
          `SELECT r.id_aspirasi, r.status, r.informasi_tindak_lanjut, r.tanggal_update, ad.nama_admin
           FROM riwayat_status r
           LEFT JOIN administrator ad ON ad.id_admin = r.id_admin
           WHERE r.id_aspirasi IN (?)
           ORDER BY r.tanggal_update, r.id_riwayat`,
          [rows.map((row) => row.id_aspirasi)],
        );
        for (const entry of historyRows) {
          const key = String(entry.id_aspirasi);
          if (!historyById.has(key)) historyById.set(key, []);
          historyById.get(key).push(entry);
        }
      }
      const records = rows.map((row) => {
        const record = normalizeRecord(row);
        const history = historyById.get(String(row.id_aspirasi)) || [];
        record.statusHistory = history.map((entry) => ({
          status: contract.normalizeStatus(entry.status),
          info: entry.informasi_tindak_lanjut || "",
          updatedAt: toTimestamp(entry.tanggal_update),
          adminName: entry.nama_admin || "",
        }));
        const latest = history[history.length - 1];
        record.followUpInfo = latest?.informasi_tindak_lanjut || "";
        record.processedAt = history.find((entry) => contract.normalizeStatus(entry.status) !== "pending")
          ? toTimestamp(history.find((entry) => contract.normalizeStatus(entry.status) !== "pending").tanggal_update)
          : null;
        const completed = [...history].reverse().find((entry) => contract.normalizeStatus(entry.status) === "complete");
        record.completedAt = completed ? toTimestamp(completed.tanggal_update) : null;
        record.attachments = [];
        if (row.lampiran) {
          const mimeType = mimeTypeFor(row.lampiran);
          record.attachments.push({
            name: attachmentDisplayName(row),
            type: mimeType,
            mimeType,
            size: Number(row.ukuran_lampiran || 0),
            url: `/aspirasi/${encodeURIComponent(record.id)}/lampiran`,
          });
        }
        return record;
      });
      res.json(records);
    } catch (error) {
      next(error);
    }
  });

  router.get("/riwayat", ...adminOnly, async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT r.id_riwayat, r.id_aspirasi, r.status, r.informasi_tindak_lanjut,
                r.tanggal_update, a.kategori, a.isi_aspirasi, ad.nama_admin
         FROM riwayat_status r
         JOIN form_aspirasi a ON a.id_aspirasi = r.id_aspirasi
         LEFT JOIN administrator ad ON ad.id_admin = r.id_admin
         WHERE r.id_admin = ?
         ORDER BY r.tanggal_update DESC, r.id_riwayat DESC`,
        [req.user.id_admin],
      );
      res.json(rows.map((row) => ({
        id: String(row.id_riwayat),
        recordId: String(row.id_aspirasi),
        category: contract.normalizeCategory(row.kategori),
        text: row.isi_aspirasi,
        info: row.informasi_tindak_lanjut || "",
        status: contract.normalizeStatus(row.status),
        updatedAt: toTimestamp(row.tanggal_update),
        adminName: row.nama_admin || "",
        upvotes: 0,
      })));
    } catch (error) {
      next(error);
    }
  });

  router.patch("/aspirasi/:id/status", ...adminOnly, async (req, res, next) => {
    const status = contract.normalizeStatus(req.body?.status);
    const info = typeof req.body?.info === "string" ? req.body.info.trim() : "";
    if (!status || !info || info.length > 500) {
      return res.status(400).json({ error: "Status tidak valid atau informasi tindak lanjut wajib diisi (maksimal 500 karakter)." });
    }

    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [aspirations] = await connection.query(
        "SELECT status FROM form_aspirasi WHERE id_aspirasi = ? FOR UPDATE",
        [req.params.id],
      );
      if (!aspirations.length) {
        await connection.rollback();
        return res.status(404).json({ error: "Aspirasi tidak ditemukan" });
      }

      const databaseStatus = contract.databaseStatus(status);
      await connection.query(
        "UPDATE form_aspirasi SET status = ?, id_admin = ? WHERE id_aspirasi = ?",
        [databaseStatus, req.user.id_admin, req.params.id],
      );
      await connection.query(
        `INSERT INTO riwayat_status
         (id_aspirasi, id_admin, status, informasi_tindak_lanjut)
         VALUES (?, ?, ?, ?)`,
        [req.params.id, req.user.id_admin, databaseStatus, info],
      );
      await connection.commit();
      return res.json({
        ok: true,
        status,
        followUpInfo: info,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      if (connection) await connection.rollback();
      return next(error);
    } finally {
      connection?.release();
    }
  });

  router.patch("/aspirasi/:id/teruskan", ...adminOnly, (req, res) =>
    res.status(409).json({ error: "Penerusan aspirasi belum termasuk status pada antarmuka saat ini." }));

  return router;
}

module.exports = createAdminRouter;
