# Deploy SUARA-TI (Vercel + TiDB Cloud + Cloudinary)

## 1. TiDB Cloud
1. Buat instance **Starter** di region Singapore. Port koneksi: **4000**. Biarkan `DB_SSL=true` (TLS dengan verifikasi sertifikat).
2. Database baru: jalankan seluruh `schema.sql` di SQL Editor.
   Database yang sudah ada, jalankan perintah yang belum terpasang:

```sql
ALTER TABLE form_aspirasi ADD COLUMN ukuran_lampiran INT UNSIGNED NULL;
CREATE INDEX idx_riwayat_aspirasi_waktu ON riwayat_status (id_aspirasi, tanggal_update, id_riwayat);
```

3. Ambil host, user, dan password dari tombol **Connect**.

## 2. Cloudinary
Salin Cloud name, API Key, dan API Secret dari dashboard ke environment Vercel.
Lampiran diunggah sebagai `raw` + `authenticated` (maksimal 4 MB: JPG, PNG, PDF).
URL Cloudinary tidak dikirim ke browser. Unduhan tetap lewat `GET /aspirasi/:id/lampiran` setelah cek pemilik atau admin.

## 3. Password admin (dari komputer sendiri)
Salin `.env.example` menjadi `.env`, isi nilainya, lalu:

    npm ci
    node scripts/set-admin-password.js

Jangan commit `.env`.

## 4. Vercel
1. Push ke GitHub, lalu **Add New > Project** di Vercel. Root Directory: folder yang berisi `vercel.json`.
2. Isi Environment Variables sesuai `.env.example`. Buat `JWT_SECRET` dengan:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
3. Deploy. Biarkan `public/` kosong selain `.gitkeep` supaya halaman lewat Express dan cek login tetap jalan.

## 5. Cek setelah deploy
- `/health` dan `/health/db` mengembalikan JSON sukses.
- `/schema.sql` dan `/server.js` mengembalikan 404.
- Login mahasiswa dan admin, kirim aspirasi anonim dengan PNG dan PDF, unduh sebagai admin:
  nama file harus `lampiran-<id>`.
- Pratinjau lampiran di halaman admin tetap tampil, dan tautan unduhan tidak mengarah ke domain Cloudinary.
