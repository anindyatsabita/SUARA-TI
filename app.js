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

const page = document.body.dataset.page;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function createStatusBadge(status) {
  const info = statuses[status];
  return `<span class="status-badge status-${status}"><span aria-hidden="true">${info.icon}</span>${info.label}</span>`;
}

function createHistoryCard(item, index) {
  const excerpt = item.text.length > 205 ? `${item.text.slice(0, 205).trimEnd()}…` : item.text;
  const attachment = item.hasAttachment
    ? `<span class="history-attachment">${page === "history" && item.attachment
      ? `<a href="/api/attachments/${encodeURIComponent(item.attachment.id)}">${escapeHtml(item.attachment.originalName)}</a>`
      : "Lampiran tersedia"}</span>`
    : "";
  return `
    <article class="history-card panel-card reveal" style="--reveal-delay:${Math.min(index, 6) * 55}ms">
      <div class="history-copy">
        <span class="category-chip">${escapeHtml(item.category)}</span>
        <p>${escapeHtml(excerpt)}</p>
        <span class="history-author">${escapeHtml(item.authorName)}${item.date ? ` · ${escapeHtml(item.date)}` : ""}</span>
        ${attachment}
      </div>
      <div class="history-progress">
        <span class="progress-label">Progress</span>
        ${createStatusBadge(item.status)}
        <a class="button button-light detail-link" href="detail.html?id=${encodeURIComponent(item.id)}">Lihat Detail</a>
      </div>
    </article>`;
}

function fillFilterOptions() {
  document.querySelectorAll('[data-filter="category"]').forEach((select) => {
    select.innerHTML = `<option value="">Semua Kategori</option>${categories
      .map((category) => `<option value="${category}">${category}</option>`)
      .join("")}`;
  });
  document.querySelectorAll('[data-filter="status"]').forEach((select) => {
    select.innerHTML = `<option value="">Semua Status</option>${Object.entries(statuses)
      .map(([value, status]) => `<option value="${value}">${status.label}</option>`)
      .join("")}`;
  });
}

function renderHistory(list, datasetIsEmpty, hasActiveFilters) {
  document.querySelectorAll("[data-history-list]").forEach((container) => {
    container.innerHTML = list.map(createHistoryCard).join("");
    container.querySelectorAll(".reveal").forEach((card) => revealObserver?.observe(card));
  });
  document.querySelectorAll("[data-empty-state]").forEach((empty) => {
    empty.hidden = list.length !== 0;
    if (empty.hidden) return;

    const isPersonal = empty.dataset.emptyState === "personal";
    const title = empty.querySelector("[data-empty-title]");
    const description = empty.querySelector("[data-empty-description]");
    if (datasetIsEmpty) {
      title.textContent = isPersonal ? "Belum Ada Riwayat Aspirasi" : "Belum Ada Aspirasi";
      description.textContent = isPersonal
        ? "Anda belum mengirimkan aspirasi. Aspirasi yang telah Anda kirimkan akan muncul di halaman ini."
        : "Saat ini belum ada aspirasi yang dipublikasikan. Aspirasi yang telah dipublikasikan akan muncul di sini.";
      return;
    }

    title.textContent = "Tidak ada aspirasi yang sesuai";
    description.textContent = hasActiveFilters
      ? "Ubah kata kunci atau filter kategori dan status untuk melihat aspirasi lainnya."
      : "Belum ada aspirasi yang dapat ditampilkan.";
  });
}

function setupFilters() {
  const categoryFilters = [...document.querySelectorAll('[data-filter="category"]')];
  const statusFilters = [...document.querySelectorAll('[data-filter="status"]')];
  const searchFields = [...document.querySelectorAll('[data-filter="search"]')];
  if (!categoryFilters.length && !statusFilters.length && !searchFields.length) return;

  const update = () => {
    const category = categoryFilters[0]?.value || "";
    const status = statusFilters[0]?.value || "";
    const query = (searchFields[0]?.value || "").trim().toLocaleLowerCase("id");
    categoryFilters.slice(1).forEach((field) => { field.value = category; });
    statusFilters.slice(1).forEach((field) => { field.value = status; });
    searchFields.slice(1).forEach((field) => { field.value = searchFields[0].value; });
    const filtered = records.filter((item) =>
      (!category || item.category === category)
      && (!status || item.status === status)
      && (!query || `${item.category} ${item.text} ${statuses[item.status].label}`.toLocaleLowerCase("id").includes(query)),
    );
    renderHistory(filtered, records.length === 0, Boolean(category || status || query));
  };

  let records = [];
  [...categoryFilters, ...statusFilters].forEach((field) => field.addEventListener("change", update));
  searchFields.forEach((field) => field.addEventListener("input", update));
  update();

  fetch(page === "history" ? "/api/aspirations/mine" : "/api/aspirations/public")
    .then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Riwayat aspirasi tidak dapat dimuat.");
      records = result;
      update();
    })
    .catch((error) => {
      renderHistory([], false, false);
      document.querySelectorAll("[data-empty-state]").forEach((empty) => {
        empty.hidden = false;
        empty.querySelector("[data-empty-title]").textContent = "Riwayat tidak dapat dimuat";
        empty.querySelector("[data-empty-description]").textContent = error.message || "Silakan coba lagi.";
      });
    });
}

let revealObserver;

function setupReveals() {
  const elements = document.querySelectorAll(".reveal");
  if (reducedMotion || !("IntersectionObserver" in window)) {
    elements.forEach((element) => element.classList.add("is-visible"));
    return;
  }
  revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  elements.forEach((element) => revealObserver.observe(element));
}

function setupCountUp() {
  const counters = document.querySelectorAll("[data-count]");
  if (!counters.length) return;
  const animate = (element) => {
    const target = Number(element.dataset.count);
    if (reducedMotion) {
      element.textContent = target.toLocaleString("id-ID");
      return;
    }
    const duration = 1100;
    const started = performance.now();
    const tick = (now) => {
      const progress = Math.min((now - started) / duration, 1);
      const eased = 1 - (1 - progress) ** 3;
      element.textContent = Math.round(target * eased).toLocaleString("id-ID");
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  fetch("/api/stats")
    .then(async (response) => {
      const counts = await response.json();
      if (!response.ok) throw new Error(counts.message || "Statistik tidak dapat dimuat.");
      counters.forEach((element) => {
        const key = element.dataset.stat;
        if (!(key in counts)) return;
        element.dataset.count = counts[key];
        if (reducedMotion || !("IntersectionObserver" in window)) {
          animate(element);
          return;
        }
        const observer = new IntersectionObserver((entries, currentObserver) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              animate(entry.target);
              currentObserver.unobserve(entry.target);
            }
          });
        }, { threshold: 0.6 });
        observer.observe(element);
      });
    })
    .catch((error) => {
      counters.forEach((element) => { element.textContent = "–"; });
      const toast = document.querySelector("[data-toast]");
      if (toast) {
        toast.textContent = error.message || "Statistik tidak dapat dimuat.";
        toast.hidden = false;
      }
    });
}

function setupForm() {
  const form = document.querySelector("#aspiration-form");
  if (!form) return;
  const textarea = form.querySelector("#aspiration");
  const counter = form.querySelector("[data-character-count]");
  const fileInput = form.querySelector("#attachment");
  const uploadArea = form.querySelector("[data-upload-area]");
  const uploadName = form.querySelector("[data-upload-name]");
  const uploadFeedback = form.querySelector("[data-upload-feedback]");
  const dialog = document.querySelector("[data-confirm-dialog]");
  const toast = document.querySelector("[data-toast]");
  let toastTimer;

  const showToast = (message) => {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3500);
  };

  textarea.addEventListener("input", () => {
    counter.textContent = textarea.value.length;
  });

  const validateFile = () => {
    const file = fileInput.files[0];
    uploadFeedback.textContent = "";
    if (!file) return true;
    const allowed = /\.(jpe?g|png|pdf)$/i.test(file.name);
    if (!allowed) {
      uploadFeedback.textContent = "Format file harus JPG, PNG, atau PDF.";
      fileInput.value = "";
      uploadName.textContent = "Pilih file atau seret ke sini";
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      uploadFeedback.textContent = "Ukuran file melebihi batas maksimal 5 MB.";
      fileInput.value = "";
      uploadName.textContent = "Pilih file atau seret ke sini";
      return false;
    }
    uploadName.textContent = file.name;
    uploadName.classList.remove("file-enter");
    requestAnimationFrame(() => uploadName.classList.add("file-enter"));
    return true;
  };

  fileInput.addEventListener("change", validateFile);
  ["dragenter", "dragover"].forEach((eventName) => {
    uploadArea.addEventListener(eventName, (event) => {
      event.preventDefault();
      uploadArea.classList.add("is-dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    uploadArea.addEventListener(eventName, (event) => {
      event.preventDefault();
      uploadArea.classList.remove("is-dragging");
    });
  });
  uploadArea.addEventListener("drop", (event) => {
    const [file] = event.dataTransfer.files;
    if (!file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    fileInput.files = transfer.files;
    validateFile();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!validateFile()) {
      fileInput.focus();
      return;
    }
    if (form.reportValidity()) dialog.showModal();
  });

  document.querySelector("[data-confirm-cancel]").addEventListener("click", () => dialog.close());
  document.querySelector("[data-confirm-submit]").addEventListener("click", async (event) => {
    const submitButton = event.currentTarget;
    submitButton.disabled = true;
    try {
      const response = await fetch("/api/aspirations", {
        method: "POST",
        body: new FormData(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Aspirasi tidak dapat dikirim.");
      dialog.close();
      window.location.replace("/index.html?submitted=1");
    } catch (error) {
      dialog.close();
      showToast(error.message || "Aspirasi tidak dapat dikirim. Silakan coba lagi.");
    } finally {
      submitButton.disabled = false;
    }
  });
}

async function setupDetail() {
  const card = document.querySelector("[data-detail-card]");
  if (!card) return;
  const requestedId = new URLSearchParams(window.location.search).get("id");
  if (!requestedId) {
    card.innerHTML = '<p class="empty-state">Aspirasi tidak ditemukan. Silakan kembali ke daftar riwayat.</p>';
    return;
  }
  try {
    const response = await fetch(`/api/aspirations/${encodeURIComponent(requestedId)}`);
    const item = await response.json();
    if (!response.ok) throw new Error(item.message || "Aspirasi tidak dapat dimuat.");
    card.innerHTML = `
      <span class="category-chip">${escapeHtml(item.category)}</span>
      <h2>Isi Aspirasi</h2>
      <p class="detail-copy">${escapeHtml(item.text)}</p>
      <div class="detail-meta">
        <div><h3>Pengirim</h3><p>${escapeHtml(item.authorName)}</p></div>
        <div><h3>Waktu</h3><p>${escapeHtml(item.date)}</p></div>
        <div><h3>Status Progress</h3>${createStatusBadge(item.status)}</div>
      </div>`;
    document.querySelector("[data-progress-copy]").textContent = `Status aspirasi saat ini: ${statuses[item.status].label}.`;
  } catch (error) {
    card.innerHTML = `<p class="empty-state">${escapeHtml(error.message || "Aspirasi tidak dapat dimuat.")}</p>`;
    document.querySelector("[data-progress-copy]").textContent = "Informasi progress tidak tersedia.";
  }
}

function setupButtonsAndNavigation() {
  document.addEventListener("click", (event) => {
    const logoutButton = event.target.closest("[data-logout]");
    if (logoutButton) {
      logoutButton.disabled = true;
      fetch("/api/logout", { method: "POST" })
        .then((response) => {
          if (!response.ok) throw new Error("Logout gagal.");
          window.location.replace("/login.html");
        })
        .catch(() => {
          logoutButton.disabled = false;
          document.querySelector("[data-toast]")?.replaceChildren(
            document.createTextNode("Tidak dapat keluar. Silakan coba lagi."),
          );
          const toast = document.querySelector("[data-toast]");
          if (toast) toast.hidden = false;
        });
      return;
    }

    const button = event.target.closest(".button");
    if (button && !reducedMotion) {
      const rect = button.getBoundingClientRect();
      const ripple = document.createElement("span");
      ripple.className = "ripple";
      ripple.style.left = `${event.clientX - rect.left}px`;
      ripple.style.top = `${event.clientY - rect.top}px`;
      button.append(ripple);
      ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
    }

    const link = event.target.closest("a[href]");
    if (!link || reducedMotion || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || link.target || link.origin !== window.location.origin
      || link.pathname === window.location.pathname
      || link.hash && link.pathname === window.location.pathname) return;
    event.preventDefault();
    document.body.classList.add("is-leaving");
    window.setTimeout(() => { window.location.href = link.href; }, 170);
  });
}

fillFilterOptions();
setupReveals();
setupCountUp();
setupFilters();
setupForm();
setupDetail();
setupButtonsAndNavigation();
