(function (root, factory) {
  const contract = factory();
  if (typeof module === "object" && module.exports) module.exports = contract;
  else root.SuaraTiContract = contract;
}(typeof globalThis === "object" ? globalThis : this, () => {
  const categories = [
    { value: "akademik", label: "Akademik" },
    { value: "fasilitas", label: "Fasilitas" },
    { value: "bullying_dan_kekerasan", label: "Bullying dan Kekerasan" },
    { value: "administrasi", label: "Administrasi" },
    { value: "keuangan_dan_beasiswa", label: "Keuangan dan Beasiswa" },
    { value: "teknologi_dan_sistem_informasi", label: "Teknologi dan Sistem Informasi" },
    { value: "lainnya", label: "Lainnya" },
  ];

  const statuses = {
    pending: { label: "Belum Diproses", icon: "!" },
    progress: { label: "Sedang Diproses", icon: "◷" },
    complete: { label: "Sudah Tuntas", icon: "✓" },
  };

  const categoryAliases = new Map([
    ...categories.flatMap(({ value, label }) => [[value, value], [label.toLocaleLowerCase("id"), value]]),
    ["academic", "akademik"],
    ["facilities", "fasilitas"],
    ["bullying", "bullying_dan_kekerasan"],
    ["finance", "keuangan_dan_beasiswa"],
    ["technology", "teknologi_dan_sistem_informasi"],
    ["other", "lainnya"],
    ["layanan", "lainnya"],
  ]);
  const statusAliases = new Map([
    ["pending", "pending"],
    ["menunggu", "pending"],
    ["belum diproses", "pending"],
    ["progress", "progress"],
    ["diproses", "progress"],
    ["diteruskan", "progress"],
    ["sedang diproses", "progress"],
    ["complete", "complete"],
    ["selesai", "complete"],
    ["tuntas", "complete"],
    ["sudah tuntas", "complete"],
  ]);
  const databaseStatuses = {
    pending: "Menunggu",
    progress: "Diproses",
    complete: "Selesai",
  };
  const api = Object.freeze({
    auth: "/auth",
    studentLogin: "/auth/login",
    adminLogin: "/auth/admin/login",
    logout: "/auth/logout",
    aspirations: "/aspirasi",
    publicAspirations: "/aspirasi/publik",
    myAspirations: "/aspirasi/saya",
    aspirationStats: "/aspirasi/statistik",
    adminAspirations: "/admin/aspirasi",
    adminUpdates: "/admin/riwayat",
    admin: "/admin",
  });

  return Object.freeze({
    api,
    categories: Object.freeze(categories.map((category) => Object.freeze(category))),
    statuses: Object.freeze(statuses),
    databaseStatuses: Object.freeze(databaseStatuses),
    normalizeCategory(value) {
      return typeof value === "string" ? categoryAliases.get(value.trim().toLocaleLowerCase("id")) || null : null;
    },
    categoryLabel(value) {
      const canonical = this.normalizeCategory(value);
      return categories.find((category) => category.value === canonical)?.label || null;
    },
    normalizeStatus(value) {
      return typeof value === "string" ? statusAliases.get(value.trim().toLocaleLowerCase("id")) || null : null;
    },
    databaseStatus(value) {
      const canonical = this.normalizeStatus(value);
      return canonical ? databaseStatuses[canonical] : null;
    },
  });
}));
