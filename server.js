require('dotenv').config(); // must be first so process.env is filled
const express = require('express');
const cors = require('cors');
const pool = require('./src/db/connection');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public')); // optional: serves your HTML/CSS

app.get('/health', (req, res) => res.json({ ok: true }));

app.get('/health/db', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT 1 AS ok');
    res.json({ db: rows[0].ok === 1 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// routes: uncomment each one when you create its file
app.use('/auth', require('./src/routes/auth'));
app.use('/aspirasi', require('./src/routes/aspirasi'));
app.use('/admin', require('./src/routes/admin'));

// error handler (must come after the routes)
app.use((err, req, res, next) => {
  console.error(err);
  if (err.name === 'MulterError' || err.message === 'Tipe file tidak didukung') {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: 'Terjadi kesalahan pada server' });
});

app.listen(process.env.PORT || 3000, () =>
  console.log(`Server jalan di http://localhost:${process.env.PORT || 3000}`)
);