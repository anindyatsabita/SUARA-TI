(() => {
  const categories = [
    "Akademik",
    "Fasilitas",
    "Bullying dan Kekerasan",
    "Administrasi",
    "Keuangan dan Beasiswa",
    "Teknologi dan Sistem Informasi",
    "Lainnya",
  ];
  const statuses = {
    complete: { label: "Sudah Tuntas", icon: "✓" },
    progress: { label: "Sedang Diproses", icon: "◷" },
    pending: { label: "Belum Diproses", icon: "!" },
  };
  const texts = [
    "Mohon penambahan jadwal konsultasi akademik pada sore hari agar mahasiswa yang mengikuti kelas pagi dapat berdiskusi dengan dosen pembimbing.",
    "Lampu di area parkir sepeda sering mati pada malam hari. Mohon dilakukan pemeriksaan dan perbaikan.",
    "Perlu tersedia ruang aman dan kanal pelaporan yang mudah diakses untuk mencegah perundungan di lingkungan kampus.",
    "Proses pengajuan surat keterangan aktif masih memerlukan waktu cukup lama. Mohon informasi persyaratan dan estimasi waktu diperjelas.",
    "Informasi beasiswa semester depan diharapkan diumumkan lebih awal agar mahasiswa dapat menyiapkan dokumen.",
    "Jaringan Wi-Fi di laboratorium lantai dua sering terputus saat praktikum berlangsung.",
    "Mohon ditambahkan tempat duduk di area tunggu dekat ruang kelas.",
    "Materi dan jadwal kuliah pada portal akademik perlu diperbarui secara konsisten.",
    "Perlu penanda jalur evakuasi yang lebih terlihat di sekitar gedung perkuliahan.",
    "Mohon tersedia loket konsultasi administrasi pada jam istirahat siang.",
    "Informasi bantuan biaya pendidikan perlu disatukan dalam satu halaman yang mudah ditemukan.",
    "Aplikasi presensi terkadang tidak menyimpan kehadiran setelah koneksi kembali stabil.",
    "Kondisi pendingin ruangan di ruang kelas 3.2 kurang optimal pada siang hari.",
    "Mohon ada pengumuman jika terjadi perubahan jadwal ujian secara mendadak.",
    "Papan informasi kegiatan mahasiswa dapat dilengkapi dengan kalender agenda bulanan.",
    "Mohon penambahan stopkontak di beberapa meja laboratorium komputer.",
    "Prosedur peminjaman ruang diskusi sebaiknya dapat dilihat secara daring.",
    "Perlu sosialisasi berkala mengenai layanan konseling dan pendampingan mahasiswa.",
    "Beberapa kursi di ruang kelas perlu diperbaiki agar nyaman digunakan.",
    "Mohon panduan pengisian KRS dibuat lebih ringkas dan disertai contoh.",
    "Sistem informasi kadang menampilkan notifikasi yang sama berulang kali.",
    "Mohon sediakan tempat sampah terpilah di koridor gedung.",
    "Informasi jadwal dosen pengampu di portal belum diperbarui untuk semester ini.",
    "Diperlukan tambahan pencahayaan di jalur pejalan kaki menuju gedung kuliah.",
    "Mohon tenggat pengumpulan dokumen administrasi diumumkan melalui beberapa kanal.",
    "Akses Wi-Fi di ruang baca sering melemah ketika banyak mahasiswa menggunakannya.",
    "Perlu petunjuk arah yang lebih jelas menuju ruang layanan akademik.",
    "Mohon tersedia jadwal penggunaan laboratorium yang dapat diakses semua mahasiswa.",
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640" viewBox="0 0 960 640"><rect width="960" height="640" fill="#e4edf4"/><path d="M0 460 260 250l180 150 155-180 365 260v160H0Z" fill="#c7d9e5"/><circle cx="740" cy="170" r="68" fill="#f2c230"/><rect x="72" y="72" width="816" height="496" rx="28" fill="none" stroke="#2f4157" stroke-width="8"/><text x="480" y="545" text-anchor="middle" fill="#17263a" font-family="Inter,Arial,sans-serif" font-size="32">Contoh lampiran gambar aspirasi</text></svg>`;
  const imageUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const pdfStream = "BT /F1 18 Tf 48 700 Td (Lampiran dummy SUARA-TI) Tj 0 -30 Td (Contoh PDF untuk pratinjau admin.) Tj 0 -30 Td (Tidak berisi data pribadi.) Tj ET";
  const pdfObjects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${pdfStream.length} >>\nstream\n${pdfStream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  pdfObjects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  const pdfUrl = `data:application/pdf;base64,${btoa(pdf)}`;
  const start = Date.now();
  const statusSequence = ["pending", "progress", "complete", "progress", "pending", "complete"];
  const records = texts.map((text, index) => {
    const status = statusSequence[index % statusSequence.length];
    const createdAt = new Date(start - (index + 1) * 86400000 * 1.7).toISOString();
    const processedAt = status === "pending"
      ? null
      : new Date(new Date(createdAt).getTime() + 86400000 * 0.6).toISOString();
    const completedAt = status === "complete"
      ? new Date(new Date(createdAt).getTime() + 86400000 * 1.2).toISOString()
      : null;
    const attachment = index % 9 === 0
      ? { id: "gambar", name: "dokumentasi-area.svg", type: "Gambar · SVG", mimeType: "image/svg+xml", size: new Blob([svg]).size, url: imageUrl }
      : index % 9 === 1
        ? { id: "pdf", name: "bukti-pendukung.pdf", type: "Dokumen · PDF", mimeType: "application/pdf", size: pdf.length, url: pdfUrl }
        : null;
    return {
      id: `asp-${1001 + index}`,
      category: categories[index % categories.length],
      text,
      status,
      upvotes: 3 + ((index * 7) % 46),
      createdAt,
      processedAt,
      completedAt,
      followUpInfo: status === "pending"
        ? "Aspirasi telah diterima dan menunggu peninjauan."
        : status === "progress"
          ? "Tim terkait sedang meninjau aspirasi dan mengoordinasikan tindak lanjut."
          : "Tindak lanjut telah selesai dan hasilnya sudah disampaikan kepada pihak terkait.",
      attachments: attachment ? [attachment] : [],
    };
  });
  const updateCopy = [
    "Aspirasi diteruskan ke unit terkait untuk ditinjau.",
    "Koordinasi dengan pengelola fasilitas sedang berlangsung.",
    "Perbaikan telah dijadwalkan setelah pemeriksaan awal.",
    "Informasi tindak lanjut disampaikan melalui kanal resmi program studi.",
    "Tim sedang mengumpulkan masukan tambahan sebelum mengambil keputusan.",
    "Permohonan telah diperiksa dan langkah berikutnya sudah ditetapkan.",
  ];
  const updates = Array.from({ length: 26 }, (_, index) => {
    const record = records[(index * 5 + 2) % records.length];
    const updatedAt = new Date(start - (index + 1) * 7 * 3600000).toISOString();
    return {
      id: `upd-${index + 1}`,
      recordId: record.id,
      category: record.category,
      text: record.text,
      info: updateCopy[index % updateCopy.length],
      status: statusSequence[(index + 1) % statusSequence.length],
      updatedAt,
      adminName: "Nadia Putri",
    };
  });

  window.SUARA_ADMIN_DATA = { categories, statuses, records, updates, adminName: "Nadia Putri" };
})();
