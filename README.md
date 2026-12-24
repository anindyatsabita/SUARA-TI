# SUARA-TI
SUARA TI adalah sebuah layanan aspirasi berbasis website yang dirancang khusus untuk menjadi jembatan komunikasi lingkup prodi yang terstruktur antara mahasiswa dan pihak prodi. Melalui website ini, mahasiswa dapat mengirimkan keluhan, kritik, maupun saran dengan mudah dalam satu pintu.

Website ini ditujukan khusus bagi mahasiswa aktif Program Studi Teknik Informatika. Ketentuan ini diterapkan untuk memastikan bahwa aspirasi yang disampaikan berasal dari mahasiswa yang sedang menjalani proses akademik dan aktivitas di lingkungan kampus. Dengan demikian, masyarakat umum, alumni, maupun mahasiswa dari program studi lain tidak memiliki akses untuk menyampaikan aspirasi pada platform ini. Untuk mendukung verifikasi tersebut, data pengguna akan disinkronisasikan secara langsung dengan data pada platform eSemesta.


## Implementasi FR-04
### 1. Identifikasi Kode dan Deskripsi FR
Kode FR: FR-04

Nama Fitur: Pengiriman Aspirasi Mahasiswa

Deskripsi:
Sistem menyediakan fitur bagi mahasiswa untuk mengirimkan aspirasi dengan memilih kategori masalah, mengisi isi aspirasi, melampirkan foto atau file pendukung secara opsional, serta memilih visibilitas identitas (anonim atau tidak). Sebelum aspirasi disimpan, sistem akan melakukan validasi kelengkapan formulir. Jika aspirasi berhasil melewati pemeriksaan, sistem akan menyimpan data lokal dan menghasilkan ID unik yang dapat digunakan untuk melacak status aspirasi.

## Antarmuka Admin

Halaman admin berada di `admin/`. Untuk mencoba antarmukanya tanpa backend, jalankan server file statis dari root repositori:

```powershell
py -m http.server 8000
```

Buka `http://localhost:8000/admin/dashboard.html`. Tidak ada aspirasi, lampiran, atau riwayat pembaruan dummy. Tanpa integrasi API, Dashboard dan Riwayat menampilkan state kosong. Login admin menggunakan email dan password melalui endpoint backend `/auth/admin/login`. Setelah membuat akun admin di database, atur password dengan `node scripts/set-admin-password.js`. Untuk database yang sudah ada, tambahkan kolom password satu kali:

```sql
ALTER TABLE administrator
  ADD COLUMN password_salt CHAR(32) NULL,
  ADD COLUMN password_hash CHAR(128) NULL;
```

Sebelum menghubungkan data nyata, backend perlu menyediakan kontrak field dan status yang konsisten dengan UI, menyimpan informasi tindak lanjut per pembaruan, serta memastikan API admin tidak mengirim identitas pengirim ke browser. Antarmuka admin sengaja hanya menampilkan pengirim sebagai anonim. Endpoint login mahasiswa yang digunakan UI juga belum sesuai dengan route dan field yang dipasang server.
