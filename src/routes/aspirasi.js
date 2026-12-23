const express = require("express");
const fs = require("node:fs/promises");
const path = require("node:path");
const contract = require("../../shared/contract");
const { verifyToken, requireRole } = require("../middleware/auth");
const createUpload = require("../middleware/upload");

const CATEGORY_LABELS = new Map(contract.categories.map(({ value, label }) => [value, label]));
const UPLOADS_DIR = path.resolve(__dirname, "../../uploads");

function toTimestamp(value) {
  return value ? new Date(value).toISOString() : null;
}

function formatDate(value) {
  return value ? new Intl.DateTimeFormat("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value)) : "";
}

function attachmentDisplayName(row, { owner = false } = {}) {
  if (!row.lampiran) return null;
  if (owner || !row.anonim) return row.nama_lampiran || path.basename(row.lampiran);
  const storedExtension = path.extname(path.basename(row.lampiran)).toLowerCase();
  const extension = [".pdf", ".png", ".jpg", ".jpeg"].includes(storedExtension) ? storedExtension : "";
  return `lampiran-${row.id_aspirasi}${extension}`;
}

function normalizeRecord(row, { own = false } = {}) {
  const category = contract.normalizeCategory(row.kategori) || row.kategori;
  const status = contract.normalizeStatus(row.status);
  const id = String(row.id_aspirasi);
  const attachmentName = row.lampiran || null;
  const authorName = own ? "Anda" : row.anonim ? "Anonim" : row.nama_mahasiswa || row.pengirim || "Mahasiswa";
  const record = {
    id,
    category,
    text: row.isi_aspirasi,
    status,
    createdAt: toTimestamp(row.tanggal_kirim),
    date: formatDate(row.tanggal_kirim),
    authorName,
    anonymous: Boolean(row.anonim),
    hasAttachment: Boolean(attachmentName),
    upvotes: 0,
  };
  if (own) {
    record.attachment = attachmentName ? {
      id,
      originalName: attachmentDisplayName(row, { owner: own }),
      size: Number(row.attachment_size || 0),
    } : null;
  }
  return record;
}

function makeAttachmentUrl(id) {
  return `/aspirasi/${encodeURIComponent(id)}/lampiran`;
}

async function validateUploadSignature(file) {
  if (!file) return;
  const content = await fs.readFile(file.path);
  const extension = path.extname(file.originalname).toLowerCase();
  const valid = extension === ".pdf"
    ? content.subarray(0, 5).toString("ascii") === "%PDF-"
    : extension === ".png"
      ? content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : extension === ".jpg" || extension === ".jpeg"
        ? content.length >= 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff
        : false;
  if (!valid) throw Object.assign(new Error("Format lampiran tidak cocok dengan isi file."), { status: 400 });
}

function createAspirasiRouter(pool, { upload = createUpload, uploadsDir = UPLOADS_DIR } = {}) {
  const router = express.Router();
  router.use(verifyToken);

  router.post(
    "/",
    requireRole("mahasiswa"),
    upload.single("attachment"),
    async (req, res, next) => {
      let conn;
      let transactionStarted = false;
      try {
        const category = contract.normalizeCategory(req.body.category);
        const aspiration = typeof req.body.aspiration === "string" ? req.body.aspiration.trim() : "";
        if (!category || !aspiration || aspiration.length > 1000) {
          if (req.file) await fs.rm(req.file.path, { force: true });
          return res.status(400).json({ error: "Kategori harus valid dan isi aspirasi wajib diisi (maksimal 1000 karakter)." });
        }
        await validateUploadSignature(req.file);
        const anonymous = req.body.anonymous === "on" || req.body.anonymous === "true" ? 1 : 0;
        const attachment = req.file ? path.basename(req.file.filename) : null;
        const originalName = req.file
          ? path.basename(req.file.originalname.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 180)
          : null;

        conn = await pool.getConnection();
        await conn.beginTransaction();
        transactionStarted = true;
        const [result] = await conn.query(
          `INSERT INTO form_aspirasi
           (nim, isi_aspirasi, kategori, anonim, lampiran, nama_lampiran)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [req.user.nim, aspiration, category, anonymous, attachment, originalName],
        );
        await conn.query(
          "INSERT INTO riwayat_status (id_aspirasi, status) VALUES (?, ?)",
          [result.insertId, contract.databaseStatuses.pending],
        );
        await conn.commit();
        transactionStarted = false;
        return res.status(201).json({
          id: String(result.insertId),
          category,
          text: aspiration,
          status: "pending",
          anonymous: Boolean(anonymous),
          hasAttachment: Boolean(attachment),
        });
      } catch (error) {
        if (transactionStarted) await conn.rollback();
        if (req.file) await fs.rm(req.file.path, { force: true });
        if (error.status === 400) return res.status(400).json({ error: error.message });
        return next(error);
      } finally {
        conn?.release();
      }
    },
  );

  router.get("/publik", async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT a.id_aspirasi, a.kategori, a.isi_aspirasi, a.status, a.anonim, a.lampiran, a.nama_lampiran,
                a.tanggal_kirim, m.nama_mahasiswa
         FROM form_aspirasi a JOIN mahasiswa m ON m.nim = a.nim
         ORDER BY a.tanggal_kirim DESC, a.id_aspirasi DESC`,
      );
      const records = rows.map((row) => normalizeRecord(row));
      res.json(records);
    } catch (error) {
      next(error);
    }
  });

  router.get("/saya", requireRole("mahasiswa"), async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT a.id_aspirasi, a.kategori, a.isi_aspirasi, a.status, a.anonim, a.lampiran, a.nama_lampiran,
                a.tanggal_kirim
         FROM form_aspirasi a
         WHERE a.nim = ?
         ORDER BY a.tanggal_kirim DESC, a.id_aspirasi DESC`,
        [req.user.nim],
      );
      const records = await Promise.all(rows.map(async (row) => {
        const record = normalizeRecord(row, { own: true });
        if (row.lampiran) {
          try {
            record.attachment.size = (await fs.stat(path.join(uploadsDir, path.basename(row.lampiran)))).size;
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
          }
        }
        return record;
      }));
      res.json(records);
    } catch (error) {
      next(error);
    }
  });

  router.get("/statistik", async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        "SELECT status, COUNT(*) AS jumlah FROM form_aspirasi GROUP BY status",
      );
      const statistics = { total: 0, pending: 0, progress: 0, complete: 0 };
      for (const row of rows) {
        const count = Number(row.jumlah);
        if (!Number.isSafeInteger(count) || count < 0) continue;
        statistics.total += count;
        const status = contract.normalizeStatus(row.status);
        if (!status) continue;
        statistics[status] += count;
      }
      res.json(statistics);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/lampiran", async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT nim, lampiran, nama_lampiran FROM form_aspirasi WHERE id_aspirasi = ?`,
        [req.params.id],
      );
      const aspiration = rows[0];
      if (!aspiration || !aspiration.lampiran) {
        return res.status(404).json({ error: "Lampiran tidak ditemukan" });
      }
      if (req.user.role !== "admin" && aspiration.nim !== req.user.nim) {
        return res.status(403).json({ error: "Akses ditolak" });
      }
      const owner = req.user.role === "mahasiswa" && aspiration.nim === req.user.nim;
      const downloadName = attachmentDisplayName(aspiration, { owner });
      const filePath = path.join(uploadsDir, path.basename(aspiration.lampiran));
      return res.download(filePath, downloadName, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/riwayat", async (req, res, next) => {
    try {
      const [owners] = await pool.query(
        "SELECT nim FROM form_aspirasi WHERE id_aspirasi = ?",
        [req.params.id],
      );
      if (!owners.length) return res.status(404).json({ error: "Aspirasi tidak ditemukan" });
      if (req.user.role !== "admin" && owners[0].nim !== req.user.nim) {
        return res.status(403).json({ error: "Akses ditolak" });
      }
      const [rows] = await pool.query(
        `SELECT status, informasi_tindak_lanjut, tanggal_update
         FROM riwayat_status WHERE id_aspirasi = ?
         ORDER BY tanggal_update, id_riwayat`,
        [req.params.id],
      );
      return res.json(rows.map((row) => ({
        status: contract.normalizeStatus(row.status),
        info: row.informasi_tindak_lanjut || "",
        updatedAt: toTimestamp(row.tanggal_update),
      })));
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT a.id_aspirasi, a.nim, a.kategori, a.isi_aspirasi, a.status, a.anonim, a.lampiran, a.nama_lampiran,
                a.tanggal_kirim, m.nama_mahasiswa
         FROM form_aspirasi a JOIN mahasiswa m ON m.nim = a.nim
         WHERE a.id_aspirasi = ?`,
        [req.params.id],
      );
      if (!rows.length) return res.status(404).json({ error: "Aspirasi tidak ditemukan" });
      const row = rows[0];
      const owner = req.user.role === "mahasiswa" && row.nim === req.user.nim;
      const record = normalizeRecord(row, { own: owner });
      const [history] = await pool.query(
        `SELECT status, informasi_tindak_lanjut, tanggal_update
         FROM riwayat_status WHERE id_aspirasi = ?
         ORDER BY tanggal_update DESC, id_riwayat DESC LIMIT 1`,
        [req.params.id],
      );
      record.followUpInfo = history[0]?.informasi_tindak_lanjut || "";
      record.attachments = [];
      if (row.lampiran) {
        const extension = path.extname(row.lampiran).toLowerCase();
        const mimeType = extension === ".pdf" ? "application/pdf"
          : extension === ".png" ? "image/png" : "image/jpeg";
        record.attachments.push({
          name: attachmentDisplayName(row, { owner }),
          mimeType,
          type: mimeType,
          url: makeAttachmentUrl(row.id_aspirasi),
        });
      }
      return res.json(record);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = createAspirasiRouter;
module.exports.CATEGORY_LABELS = CATEGORY_LABELS;
module.exports.normalizeRecord = normalizeRecord;
module.exports.attachmentDisplayName = attachmentDisplayName;
