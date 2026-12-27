const express = require("express");
const path = require("node:path");
const contract = require("../../shared/contract");
const { verifyToken, requireRole } = require("../middleware/auth");
const uploadMiddleware = require("../middleware/upload");
const { validateAttachment, mimeTypeFor } = require("../middleware/upload");
const { getStorage } = require("../storage/cloudinary");
const createUpvoteRouter = require("./upvote");

const UPVOTE_COUNT = "(SELECT COUNT(*) FROM upvote u WHERE u.id_aspirasi = a.id_aspirasi) AS upvotes";
// Parameter: NIM pengguna yang sedang login
const HAS_VOTED = "EXISTS(SELECT 1 FROM upvote v WHERE v.id_aspirasi = a.id_aspirasi AND v.nim = ?) AS voted";

const CATEGORY_LABELS = new Map(contract.categories.map(({ value, label }) => [value, label]));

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
    upvotes: Number(row.upvotes || 0),
    voted: Boolean(Number(row.voted || 0)),
    canUpvote: false,
  };
  if (own) {
    record.attachment = attachmentName ? {
      id,
      originalName: attachmentDisplayName(row, { owner: own }),
      size: Number(row.ukuran_lampiran || 0),
    } : null;
  }
  return record;
}

function makeAttachmentUrl(id) {
  return `/aspirasi/${encodeURIComponent(id)}/lampiran`;
}

function contentDispositionInline(filename) {
  const cleaned = String(filename || "lampiran").replace(/["\r\n]/g, "");
  const ascii = cleaned.replace(/[^\x20-\x7E]/g, "_") || "lampiran";
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`;
}

function parseAspirationInput(body = {}) {
  const category = contract.normalizeCategory(body.category);
  const aspiration = typeof body.aspiration === "string" ? body.aspiration.trim() : "";
  if (!category || !aspiration || aspiration.length > 1000) {
    throw Object.assign(
      new Error("Kategori harus valid dan isi aspirasi wajib diisi (maksimal 1000 karakter)."),
      { status: 400 },
    );
  }
  const anonymous = body.anonymous === "on" || body.anonymous === "true" ? 1 : 0;
  return { category, aspiration, anonymous };
}

function withUpvoteAccess(record, row, user) {
  record.canUpvote = user.role === "mahasiswa" && row.nim !== user.nim && record.status !== "complete";
  return record;
}

function createAspirasiRouter(pool, { upload = uploadMiddleware, storage } = {}) {
  const router = express.Router();
  const resolveStorage = () => storage || getStorage();
  router.use(verifyToken);
  router.use(createUpvoteRouter(pool));

  router.post(
    "/",
    requireRole("mahasiswa"),
    upload.single("attachment"),
    async (req, res, next) => {
      let conn;
      let transactionStarted = false;
      let attachment = null;
      try {
        const { category, aspiration, anonymous } = parseAspirationInput(req.body);
        const extension = validateAttachment(req.file);
        const originalName = req.file
          ? path.basename(req.file.originalname.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 180)
          : null;
        let attachmentBytes = null;
        if (req.file) {
          const uploaded = await resolveStorage().uploadRaw(req.file.buffer, extension);
          attachment = uploaded.publicId;
          attachmentBytes = req.file.buffer.length;
        }

        conn = await pool.getConnection();
        await conn.beginTransaction();
        transactionStarted = true;
        const [result] = await conn.query(
          `INSERT INTO form_aspirasi
           (nim, isi_aspirasi, kategori, anonim, lampiran, nama_lampiran, ukuran_lampiran)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [req.user.nim, aspiration, category, anonymous, attachment, originalName, attachmentBytes],
        );
        await conn.query(
          "INSERT INTO riwayat_status (id_aspirasi, status) VALUES (?, ?)",
          [result.insertId, contract.databaseStatuses.pending],
        );
        await conn.commit();
        transactionStarted = false;
        const savedAttachment = attachment;
        attachment = null;
        return res.status(201).json({
          id: String(result.insertId),
          category,
          text: aspiration,
          status: "pending",
          anonymous: Boolean(anonymous),
          hasAttachment: Boolean(savedAttachment),
        });
      } catch (error) {
        if (transactionStarted) {
          try {
            await conn.rollback();
          } catch (rollbackError) {
            console.error("Rollback gagal:", rollbackError.message);
          }
        }
        if (attachment) {
          try {
            await resolveStorage().destroyRaw(attachment);
          } catch (cleanupError) {
            console.error("Gagal menghapus lampiran setelah transaksi gagal:", cleanupError.message);
          }
        }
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
                a.tanggal_kirim, m.nama_mahasiswa, a.nim, ${UPVOTE_COUNT}, ${HAS_VOTED}
         FROM form_aspirasi a JOIN mahasiswa m ON m.nim = a.nim
         ORDER BY a.tanggal_kirim DESC, a.id_aspirasi DESC`,
        [req.user.nim || null],
      );
      const records = rows.map((row) => withUpvoteAccess(normalizeRecord(row), row, req.user));
      res.json(records);
    } catch (error) {
      next(error);
    }
  });

  router.get("/saya", requireRole("mahasiswa"), async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT a.id_aspirasi, a.kategori, a.isi_aspirasi, a.status, a.anonim, a.lampiran, a.nama_lampiran,
                a.ukuran_lampiran, a.tanggal_kirim, ${UPVOTE_COUNT}
         FROM form_aspirasi a
         WHERE a.nim = ?
         ORDER BY a.tanggal_kirim DESC, a.id_aspirasi DESC`,
        [req.user.nim],
      );
      const records = rows.map((row) => {
        const record = normalizeRecord(row, { own: true });
        if (record.attachment) record.attachment.size = Number(row.ukuran_lampiran || 0);
        return record;
      });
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
        `SELECT id_aspirasi, nim, anonim, lampiran, nama_lampiran
         FROM form_aspirasi WHERE id_aspirasi = ?`,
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
      const bytes = await resolveStorage().fetchRaw(aspiration.lampiran);
      res.setHeader("Content-Type", mimeTypeFor(aspiration.lampiran));
      res.setHeader("Content-Length", String(bytes.length));
      res.setHeader("Content-Disposition", contentDispositionInline(downloadName));
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.end(bytes);
    } catch (error) {
      if (error.status === 404) return res.status(404).json({ error: "Lampiran tidak ditemukan" });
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
                a.ukuran_lampiran, a.tanggal_kirim, m.nama_mahasiswa, ${UPVOTE_COUNT}, ${HAS_VOTED}
         FROM form_aspirasi a JOIN mahasiswa m ON m.nim = a.nim
         WHERE a.id_aspirasi = ?`,
        [req.user.nim || null, req.params.id],
      );
      if (!rows.length) return res.status(404).json({ error: "Aspirasi tidak ditemukan" });
      const row = rows[0];
      const owner = req.user.role === "mahasiswa" && row.nim === req.user.nim;
      const record = withUpvoteAccess(normalizeRecord(row, { own: owner }), row, req.user);
      const [history] = await pool.query(
        `SELECT status, informasi_tindak_lanjut, tanggal_update
         FROM riwayat_status WHERE id_aspirasi = ?
         ORDER BY tanggal_update DESC, id_riwayat DESC LIMIT 1`,
        [req.params.id],
      );
      record.followUpInfo = history[0]?.informasi_tindak_lanjut || "";
      record.attachments = [];
      if (row.lampiran) {
        const mimeType = mimeTypeFor(row.lampiran);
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
