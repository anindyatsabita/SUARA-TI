CREATE DATABASE IF NOT EXISTS suara_ti;
USE suara_ti;

CREATE TABLE mahasiswa (
  nim VARCHAR(20) PRIMARY KEY,
  nama_mahasiswa VARCHAR(100) NOT NULL,
  email_mahasiswa VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE pihak_kampus (
  id_unit INT AUTO_INCREMENT PRIMARY KEY,
  nama_unit VARCHAR(100) NOT NULL,
  email_unit VARCHAR(100)
);

CREATE TABLE administrator (
  id_admin INT AUTO_INCREMENT PRIMARY KEY,
  nama_admin VARCHAR(100) NOT NULL,
  email_admin VARCHAR(100) NOT NULL UNIQUE,
  password_salt CHAR(32) NULL,
  password_hash CHAR(128) NULL
);

CREATE TABLE form_aspirasi (
  id_aspirasi INT AUTO_INCREMENT PRIMARY KEY,
  nim VARCHAR(20) NOT NULL,
  id_unit INT NULL,
  id_admin INT NULL,
  isi_aspirasi TEXT NOT NULL,
  kategori VARCHAR(30) NOT NULL,
  anonim TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'Menunggu',
  lampiran VARCHAR(255) NULL,
  nama_lampiran VARCHAR(180) NULL,
  ukuran_lampiran INT UNSIGNED NULL,
  tanggal_kirim DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (nim) REFERENCES mahasiswa(nim),
  FOREIGN KEY (id_unit) REFERENCES pihak_kampus(id_unit),
  FOREIGN KEY (id_admin) REFERENCES administrator(id_admin)
) /*T![auto_id_cache] AUTO_ID_CACHE=1 */;

CREATE TABLE riwayat_status (
  id_riwayat INT AUTO_INCREMENT PRIMARY KEY,
  id_aspirasi INT NOT NULL,
  id_admin INT NULL,
  status VARCHAR(20) NOT NULL,
  informasi_tindak_lanjut VARCHAR(500) NULL,
  tanggal_update DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (id_aspirasi) REFERENCES form_aspirasi(id_aspirasi),
  FOREIGN KEY (id_admin) REFERENCES administrator(id_admin),
  INDEX idx_riwayat_aspirasi_waktu (id_aspirasi, tanggal_update, id_riwayat)
) /*T![auto_id_cache] AUTO_ID_CACHE=1 */;

-- Satu akun hanya bisa satu upvote per aspirasi (primary key gabungan)
CREATE TABLE upvote (
  id_aspirasi INT NOT NULL,
  nim VARCHAR(20) NOT NULL,
  dibuat_pada DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_aspirasi, nim),
  FOREIGN KEY (id_aspirasi) REFERENCES form_aspirasi(id_aspirasi),
  FOREIGN KEY (nim) REFERENCES mahasiswa(nim)
);

CREATE TABLE login_attempts (
  ip_hash CHAR(64) PRIMARY KEY,
  failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Test data only. Configure the admin password with scripts/set-admin-password.js.
INSERT INTO mahasiswa VALUES ('20260011', 'Test Mahasiswa', 'test@student.ac.id');
INSERT INTO administrator (nama_admin, email_admin) VALUES ('Admin Test', 'admin@kampus.ac.id');
INSERT INTO pihak_kampus (nama_unit, email_unit) VALUES ('Bagian Akademik', 'akademik@kampus.ac.id');
