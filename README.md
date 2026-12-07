# SUARA-TI
SUARA TI adalah sebuah layanan aspirasi berbasis website yang dirancang khusus untuk menjadi jembatan komunikasi lingkup prodi yang terstruktur antara mahasiswa dan pihak prodi. Melalui website ini, mahasiswa dapat mengirimkan keluhan, kritik, maupun saran dengan mudah dalam satu pintu.

Website ini ditujukan khusus bagi mahasiswa aktif Program Studi Teknik Informatika. Ketentuan ini diterapkan untuk memastikan bahwa aspirasi yang disampaikan berasal dari mahasiswa yang sedang menjalani proses akademik dan aktivitas di lingkungan kampus. Dengan demikian, masyarakat umum, alumni, maupun mahasiswa dari program studi lain tidak memiliki akses untuk menyampaikan aspirasi pada platform ini. Untuk mendukung verifikasi tersebut, data pengguna akan disinkronisasikan secara langsung dengan data pada platform eSemesta.

## Login dan menjalankan situs

Situs ini memerlukan Node.js 18 atau lebih baru dan harus dijalankan melalui server lokal, bukan dengan membuka HTML langsung sebagai `file://`.

1. Jalankan `node server.js --create-user` di terminal interaktif untuk mendaftarkan akun uji. Masukkan nama, email mahasiswa, dan password minimal 12 karakter; password tidak ditampilkan saat diketik.
2. Jalankan `node server.js`, lalu buka `http://localhost:3000`.
3. Login menggunakan email dan password akun yang baru didaftarkan. Keluar melalui tombol **Keluar** di navigasi.
4. Jalankan pemeriksaan autentikasi dan aspirasi dengan `node --test`.

Data akun disimpan di `data/users.json`; password hanya disimpan sebagai hash scrypt dengan salt acak. Aspirasi disimpan di `data/aspirations.json`, sedangkan lampiran disimpan di `data/uploads/` dan hanya dapat diunduh oleh pemilik aspirasi melalui sesi login. Semua berkas data tersebut diabaikan Git. Buat akun hanya dari terminal yang dipercaya.

Pengiriman aspirasi menyimpan kategori, isi, pilihan anonim, pemilik akun, waktu, status awal **Belum Diproses**, dan metadata lampiran opsional. Riwayat publik menampilkan semua aspirasi dan menyamarkan nama pengirim yang memilih anonim. Riwayat pribadi hanya mengembalikan aspirasi milik akun yang sedang login. Statistik di halaman Home dihitung ulang dari status tersimpan (`pending`, `progress`, `complete`).

Untuk memperbarui status aspirasi dari terminal lokal, hentikan server, lalu jalankan `node server.js --set-status <id-aspirasi> <pending|progress|complete>`, kemudian jalankan kembali `node server.js`. ID tersedia di `data/aspirations.json`. Perubahan status memengaruhi riwayat dan statistik dari data tersimpan, bukan angka contoh.

Sistem ini membatasi login ke akun yang telah didaftarkan secara lokal; verifikasi mahasiswa aktif dan sinkronisasi eSemesta belum tersedia karena layanan backend/integrasi tersebut belum disediakan. Penyerahan aspirasi kini disimpan lokal, tetapi belum tersinkron ke sistem kampus.

## Implementasi FR-04
### 1. Identifikasi Kode dan Deskripsi FR
Kode FR: FR-04

Nama Fitur: Pengiriman Aspirasi Mahasiswa

Deskripsi:
Sistem menyediakan fitur bagi mahasiswa untuk mengirimkan aspirasi dengan memilih kategori masalah, mengisi isi aspirasi, melampirkan foto atau file pendukung secara opsional, serta memilih visibilitas identitas (anonim atau tidak). Sebelum aspirasi disimpan, sistem akan melakukan validasi kelengkapan formulir. Jika aspirasi berhasil melewati pemeriksaan, sistem akan menyimpan data lokal dan menghasilkan ID unik yang dapat digunakan untuk melacak status aspirasi.
