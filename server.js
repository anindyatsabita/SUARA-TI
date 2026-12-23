require("dotenv").config();

const express = require("express");
const jwt = require("jsonwebtoken");
const pool = require("./src/db/connection");
const createAuthRouter = require("./src/routes/auth");
const createAspirasiRouter = require("./src/routes/aspirasi");
const createAdminRouter = require("./src/routes/admin");
const { api } = require("./shared/contract");
const { getSessionToken } = require("./src/middleware/auth");

const FRONTEND_FILES = new Map([
  ["/login.html", "login.html"],
  ["/login.css", "login.css"],
  ["/login.js", "login.js"],
  ["/styles.css", "styles.css"],
  ["/app.js", "app.js"],
  ["/shared/contract.js", "shared/contract.js"],
  ["/admin/admin.css", "admin/admin.css"],
  ["/admin/admin.js", "admin/admin.js"],
]);
const STUDENT_PAGES = new Set(["/", "/index.html", "/form.html", "/riwayat.html", "/detail.html"]);
const ADMIN_PAGES = new Set(["/admin/dashboard.html", "/admin/detail.html", "/admin/riwayat.html"]);

function requirePageRole(role) {
  return (req, res, next) => {
    const token = getSessionToken(req);
    if (!token || !process.env.JWT_SECRET) return res.redirect("/login.html");
    try {
      const user = jwt.verify(token, process.env.JWT_SECRET);
      if (user.role !== role) return res.redirect("/login.html");
      req.user = user;
      return next();
    } catch {
      return res.redirect("/login.html");
    }
  };
}

function createApp({ database = pool, frontendRoot = __dirname, uploadsDir } = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) app.set("trust proxy", 1);
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (req, res) => res.json({ ok: true }));
  app.get("/health/db", async (req, res) => {
    try {
      const [rows] = await database.query("SELECT 1 AS ok");
      return res.json({ db: rows[0].ok === 1 });
    } catch {
      return res.status(500).json({ error: "Database tidak tersedia" });
    }
  });

  app.use(api.auth, createAuthRouter(database));
  app.use(api.aspirations, createAspirasiRouter(database, { uploadsDir }));
  app.use(api.admin, createAdminRouter(database, { uploadsDir }));

  for (const [url, filename] of FRONTEND_FILES) {
    app.get(url, (req, res, next) => res.sendFile(filename, { root: frontendRoot }, (error) => {
      if (error) next(error);
    }));
  }
  app.get([...STUDENT_PAGES], requirePageRole("mahasiswa"), (req, res, next) => {
    const filename = req.path === "/" ? "index.html" : req.path.slice(1);
    res.sendFile(filename, { root: frontendRoot }, (error) => {
      if (error) next(error);
    });
  });
  app.get([...ADMIN_PAGES], requirePageRole("admin"), (req, res, next) => {
    res.sendFile(req.path.slice(1), { root: frontendRoot }, (error) => {
      if (error) next(error);
    });
  });

  app.use((req, res) => res.status(404).json({ error: "Tidak ditemukan" }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.name === "MulterError") {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({ error: status === 413 ? "Ukuran file maksimal 4 MB" : "Lampiran tidak valid" });
    }
    if (error.message === "Tipe file tidak didukung") {
      return res.status(400).json({ error: error.message });
    }
    // Jangan log objek error utuh: error SQL memuat nilai query (NIM, isi aspirasi).
    console.error("Request failed:", error.code || error.name, error.sqlMessage ? "(kesalahan database)" : error.message);
    return res.status(500).json({ error: "Terjadi kesalahan pada server" });
  });
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`Server jalan di http://localhost:${port}`));
}

module.exports = { createApp };
