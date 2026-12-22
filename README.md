# SUARA-TI
SUARA TI adalah sebuah layanan aspirasi berbasis website yang dirancang khusus untuk menjadi jembatan komunikasi lingkup prodi yang terstruktur antara mahasiswa dan pihak prodi. Melalui website ini, mahasiswa dapat mengirimkan keluhan, kritik, maupun saran dengan mudah dalam satu pintu.

Website ini ditujukan khusus bagi mahasiswa aktif Program Studi Teknik Informatika. Ketentuan ini diterapkan untuk memastikan bahwa aspirasi yang disampaikan berasal dari mahasiswa yang sedang menjalani proses akademik dan aktivitas di lingkungan kampus. Dengan demikian, masyarakat umum, alumni, maupun mahasiswa dari program studi lain tidak memiliki akses untuk menyampaikan aspirasi pada platform ini. Untuk mendukung verifikasi tersebut, data pengguna akan disinkronisasikan secara langsung dengan data pada platform eSemesta.


## Implementasi FR-04
### 1. Identifikasi Kode dan Deskripsi FR
Kode FR: FR-04

Nama Fitur: Pengiriman Aspirasi Mahasiswa

Deskripsi:
Sistem menyediakan fitur bagi mahasiswa untuk mengirimkan aspirasi dengan memilih kategori masalah, mengisi isi aspirasi, melampirkan foto atau file pendukung secara opsional, serta memilih visibilitas identitas (anonim atau tidak). Sebelum aspirasi disimpan, sistem akan melakukan validasi kelengkapan formulir. Jika aspirasi berhasil melewati pemeriksaan, sistem akan menyimpan data lokal dan menghasilkan ID unik yang dapat digunakan untuk melacak status aspirasi.

## Menjalankan aplikasi lokal

Frontend, API, autentikasi, dan dashboard admin dilayani oleh Express pada origin yang sama. Data aspirasi, status, dan riwayatnya disimpan di MySQL.

1. Gunakan Node.js 20 atau lebih baru dan MySQL. Dari root repositori, jalankan `npm ci`.
2. Buat database dan tabel dengan menjalankan `schema.sql` pada MySQL. Untuk instalasi yang sudah memiliki tabel lama, tambahkan kolom yang dipakai integrasi ini sebelum menjalankan server:

   ```sql
   ALTER TABLE administrator
     ADD COLUMN password_salt CHAR(32) NULL,
     ADD COLUMN password_hash CHAR(128) NULL;
   ALTER TABLE form_aspirasi ADD COLUMN nama_lampiran VARCHAR(180) NULL;
   ALTER TABLE riwayat_status
     ADD COLUMN informasi_tindak_lanjut VARCHAR(500) NULL;
   ```

   Lewati `ALTER TABLE` untuk kolom yang sudah ada.
3. Siapkan variabel lingkungan `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, dan `JWT_SECRET` (gunakan nilai rahasia yang berbeda untuk lingkungan nyata). Jangan commit file `.env` atau kredensial.
4. Jalankan `npm start`, lalu buka `http://localhost:3000/login.html`. `npm run dev` menjalankan server dalam mode pengembangan jika `nodemon` tersedia.

`schema.sql` menyediakan satu mahasiswa uji (`test@student.ac.id`, NIM `2024001`). Login mahasiswa mencocokkan email dan NIM yang terdaftar. Baris admin uji menggunakan `admin@kampus.ac.id`; atur password admin secara lokal dan interaktif melalui `node scripts/set-admin-password.js`. Password tidak ditampilkan saat diketik dan tidak disimpan dalam source code. Aspirasi yang dikirim akan muncul di riwayat publik dan riwayat pemiliknya; status `pending`, `progress`, dan `complete` disimpan sebagai `Menunggu`, `Diproses`, dan `Selesai` di database.

Halaman admin hanya dapat dibuka dengan sesi admin. Perubahan status dan informasi tindak lanjut dicatat di database dalam satu transaksi. Lampiran (JPG, PNG, atau PDF, maksimal 5 MB) disimpan di folder lokal `uploads/`, dan hanya dapat diunduh oleh pemilik aspirasi atau admin. Jalankan server dengan `npm run dev` (watch mode) atau `npm start`, dan jalankan pengujian dengan `npm test`.
