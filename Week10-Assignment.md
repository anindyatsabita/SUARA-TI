# Software Construction & Good Coding Practices
SUARA TI adalah sebuah layanan aspirasi berbasis website yang dirancang khusus untuk menjadi jembatan komunikasi lingkup prodi yang terstruktur antara mahasiswa dan pihak prodi. Melalui website ini, mahasiswa dapat mengirimkan keluhan, kritik, maupun saran dengan mudah dalam satu pintu.

Website ini ditujukan khusus bagi mahasiswa aktif Program Studi Teknik Informatika. Ketentuan ini diterapkan untuk memastikan bahwa aspirasi yang disampaikan berasal dari mahasiswa yang sedang menjalani proses akademik dan aktivitas di lingkungan kampus. Dengan demikian, masyarakat umum, alumni, maupun mahasiswa dari program studi lain tidak memiliki akses untuk menyampaikan aspirasi pada platform ini. Untuk mendukung verifikasi tersebut, data pengguna akan disinkronisasikan secara langsung dengan data pada platform eSemesta.


## Tahap 1 - Pemilihan Fitur
### 1.1 Identifikasi Kode dan Deskripsi FR
* **Kode FR**: `FR-04`.
* **Nama Fitur**: Pengiriman Aspirasi Mahasiswa.
* **Deskripsi**: Mahasiswa dapat menulis dan mengirimkan aspirasi melalui formulir dengan lampiran yang bersifat opsional.

### 1.2 Alur Proses
1. Mahasiswa melakukan login ke dalam website.
2. Mahasiswa membuka formulir untuk mengirimkan aspirasi.
3. Mahasiswa mengisi kategori, isi aspirasi, opsi pengiriman (anonim/tidak anonim), dan lampiran (opsional).
4. Sistem memvalidasi isian dan lampiran.
5. Sistem menyimpan lampiran, data aspirasi, dan riwayat status awal.
6. Aspirasi tampil di Main Page (Aspirasi Publik) dan terkirim juga ke dashboard admin.

### 1.3 Input, Proses, dan Output
| **Bagian** | **Isi** |
| :--- | :--- |
| Input | Kategori, isi aspirasi (1-1000 karakter), pilihan anonim, lampiran (JPG/PNG/PDF, dengan maksimal berukuran 4 MB) | 
| Proses | Cek sesi dan peran, validasi, dan menyimpan dalam satu transaksi database | 
| Output | Aspirasi terkirim atau pesan tidak valid | 

## Tahap 2 - Software Construction
| **Prinsip** | **Contoh pada Kode** |
| :--- | :--- |
| Meaningful Naming (Camel) | `parseAspirationInput`, `validateAttachment`, dan `findStatusTime`. Kolom database tetap memakai snake_case. |
| Modularity | Kode dipisah menjadi `routes`, `middleware`, `db`, dan `storage`. |
| Single Responsibility | Validasi input terpisah dari proses penyimpanan. |
| DRY | `mimeTypeFor` dan daftar kategori `(shared/contract.js)` dipakai bersama. |
| Input Validation | Kategori, panjang teks, ukuran, tipe, dan isi file diperiksa. |
| Error Handling | Transaksi dibatalkan (rollback) dan lampiran dihapus jika penyimpanan gagal. |
| Readability | Format, indentasi, dan struktur dibuat konsisten. |

## Tahap 3 - Code Review dan Refactoring
### Temuan 1: Fungsi Penentu Tipe File Ditulis Dua Kali
* **Bagian Kode**: `aspirasi,js` dan `admin.js`.
* **Masalah**: Logika sama di dua tempat (melanggar DRY).
* **Perbaikan**: Logika yang awalnya berada di kedua file kini menjadi satu fungsi di `upload.js`, kemudian dipakai untuk keduanya.

```tsk
// SEBELUM PERBAIKAN: 
function mimeTypeFor(filename) {
  const extension = path.extname(filename || "").toLowerCase();
  if (extension === ".pdf") return "application/pdf";
  if (extension === ".png") return "image/png";
  return "image/jpeg";
}

// SETELAH PERBAIKAN:
function mimeTypeFor(filename) {
  const extension = path.extname(filename || "").toLowerCase();
  return ALLOWED.get(extension) || "image/jpeg";
}
```
---
### Temuan 2: Validasi Bercampur dengan Proses Penyimpanan
* **Bagian Kode**: route `POST/aspirasi`.
* **Masalah**: Satu fungsi mengerjakan terlalu banyak hal.
* **Perbaikan**: Validasi dipindahkan ke fungsi `parseAspirationInput` yang melempar error 400 dengan pesan yang sama.

```tsk
// SEBELUM PERBAIKAN: 
const category = contract.normalizeCategory(req.body.category);
const aspiration = typeof req.body.aspiration === "string" ? req.body.aspiration.trim() : "";
if (!category || !aspiration || aspiration.length > 1000) {
  return res.status(400).json({ error: "..." });
}
const anonymous = req.body.anonymous === "on" || req.body.anonymous === "true" ? 1 : 0;

// SETELAH PERBAIKAN:
const { category, aspiration, anonymous } = parseAspirationInput(req.body);
```
---

### Temuan 3: Pencarian Riwayat yang Berulang
* **Bagian Kode**: `admin.js` ketika waktu diproses dan selesai.
* **Masalah**: Pencarian yang sama dijalankan dua kali dan sulit dibaca.
* **Perbaikan**:

```tsk
// SEBELUM PERBAIKAN: 
record.processedAt = history.find((entry) => contract.normalizeStatus(entry.status) !== "pending")
  ? toTimestamp(history.find((entry) => contract.normalizeStatus(entry.status) !== "pending").tanggal_update)
  : null;

// SETELAH PERBAIKAN:
record.processedAt = findStatusTime(history, (status) => status !== "pending");
record.completedAt = findStatusTime([...history].reverse(), (status) => status === "complete");
```

## Tahap 4 - Testing 
| **FR** | **Jenis** | **Langkah** | **Hasil yang Diharapkan** | **Hasil Aktual** | **Status** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| FR-03 (Pilihan Anonim)  | Normal | 1. Pilih opsi anonim di form.<br>2. Kirim form.<br>3. Kembali ke Main Page dan melihat daftar aspirasi publik | Nama tersembunyi | Tampil "Anonim" | [x] Sesuai |
| FR-04 (Submit Form Aspirasi) | Normal | 1. Mengisi form aspirasi dengan lengkap.<br>2. Kirim form. | Tersimpan dan terkirim | Aspirasi tersimpan dan dapat dilihat di Main Page | [x] Sesuai |
| FR-04 (Submit Form Aspirasi) | Normal | 1. Melampirkan dokumen.<br>2. Mengunduh lampiran. | File sama | File dapat terunduh dan merupakan file yang sama | [x] Sesuai |
| FR-04 (Submit Form Aspirasi) | Invalid | 1. Tidak mengisi form.<br>2. Mencoba mengirim form. | Ditolak | Ditolak dan tampil "Invalid" | [x] Sesuai |
| FR-04 (Submit Form Aspirasi) | Edge | 1. Mengisi form dengan 1000 teks dan 10001 karakter.<br>2. Mencoba mengirim form | Diterima lalu ditolak | Terkirim dan "Invalid" | [x] Sesuai |
| FR-04 (Submit Form Aspirasi) | Edge | 1. Melampirkan dokumen dengan ukuran yang lebih dari 4 MB.<br> | Ditolak | Tidak tersimpan dan terdapat pemberitahuan | [x] Sesuai |

## Daftar Kontribusi Anggota Kelompok
* Nabila Ghaida: Implementasi FR-04 dan Front-End
* Anindya Tsabita: Software Construction
* Najwaturrohmah: Code Review dan Refactoring
* Ratu Ayu Rania: Code Review dan Refactoring
