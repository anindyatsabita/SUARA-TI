# Deploy SUARA-TI (Vercel + TiDB Cloud + Cloudinary)

## 1. TiDB Cloud
1. Buat instance **Starter** di region Singapore.
2. Jalankan isi `schema.sql` di SQL Editor.
   Jika tabel lama sudah ada: `ALTER TABLE form_aspirasi ADD COLUMN ukuran_lampiran INT UNSIGNED NULL;`
3. Ambil host, user, dan password dari tombol **Connect**.

## 2. Cloudinary
Salin Cloud name, API Key, dan API Secret dari dashboard.

## 3. Password admin (dari komputer sendiri)
Salin `.env.example` menjadi `.env`, isi nilainya, lalu:

    npm ci
    node scripts/set-admin-password.js

## 4. Vercel
1. Push ke GitHub, lalu **Add New > Project** di Vercel. Root Directory: folder yang berisi `vercel.json`.
2. Isi Environment Variables sesuai `.env.example`. Buat `JWT_SECRET` dengan:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
3. Deploy.

## 5. Cek setelah deploy
- `/health` dan `/health/db` mengembalikan JSON sukses.
- `/schema.sql` dan `/server.js` mengembalikan 404.
- Login mahasiswa dan admin, kirim aspirasi anonim dengan PNG dan PDF, unduh sebagai admin:
  nama file harus `lampiran-<id>`.
