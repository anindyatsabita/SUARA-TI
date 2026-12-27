const { categories, statuses } = window.SuaraTiContract;
const { api } = window.SuaraTiContract;

function categoryLabel(value) {
  return categories.find((category) => category.value === value)?.label || value;
}

const page = document.body.dataset.page;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const storageKeys = {
  returnState: "suara-ti-detail-return-state",
};

let records = [];

function readStoredArray(key) {
  const stored = localStorage.getItem(key);
  return stored ? JSON.parse(stored) : [];
}

function formatRecordDate(item) {
  if (item.date) return item.date;
  if (!item.createdAt) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(item.createdAt));
}

function recordTimestamp(item) {
  return new Date(item.createdAt || item.date || 0).getTime();
}

async function readJsonResponse(response, fallbackMessage) {
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(fallbackMessage);
  }
  if (!response.ok) throw new Error(result.message || result.error || fallbackMessage);
  return result;
}

function upvoteCount(item) {
  return Number(item.upvotes || 0);
}

// Yang belum selesai di atas, diurutkan menurut upvote; yang selesai di bawah menurut tanggal
function compareByUpvote(a, b, direction) {
  const aDone = a.status === "complete";
  const bDone = b.status === "complete";
  if (aDone !== bDone) return aDone ? 1 : -1;
  const byVotes = aDone ? 0 : (upvoteCount(b) - upvoteCount(a)) * direction;
  return byVotes || recordTimestamp(b) - recordTimestamp(a);
}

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

function createUpvoteButton(item) {
  const voted = Boolean(item.voted);
  const count = upvoteCount(item);
  const label = !item.canUpvote ? "Upvote tidak tersedia" : voted ? "Batalkan upvote" : "Beri upvote";
  return `<button class="upvote-button${voted ? " is-active" : ""}" type="button" data-upvote="${escapeHtml(item.id)}" aria-pressed="${voted}" aria-label="${label}; ${count} upvote" title="${label}" ${item.canUpvote ? "" : "disabled"}>
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3Zm0 10h10.2a2 2 0 0 0 1.9-1.4l1.5-5A2 2 0 0 0 18.7 11H14l.7-3.1A2.4 2.4 0 0 0 12.4 5L7 11v9Z"/></svg>
    <span>${count.toLocaleString("id-ID")}</span>
  </button>`;
}

function createHistoryCard(item, index) {
  const excerpt = item.text.length > 205 ? `${item.text.slice(0, 205).trimEnd()}…` : item.text;
  const authorName = item.authorName || (page === "home" ? "Anonim" : "Anda");
  const date = formatRecordDate(item);
  const attachment = item.hasAttachment
    ? `<span class="history-attachment">${page === "history" && item.attachment
      ? `<a href="/aspirasi/${encodeURIComponent(item.id)}/lampiran">${escapeHtml(item.attachment.originalName)}</a>`
      : "Lampiran tersedia"}</span>`
    : "";
  return `
    <article class="history-card panel-card reveal" style="--reveal-delay:${Math.min(index, 6) * 55}ms">
      <div class="history-copy">
        <div class="history-card-topline">
          <span class="category-chip">${escapeHtml(categoryLabel(item.category))}</span>
          ${createUpvoteButton(item)}
        </div>
        <p>${escapeHtml(excerpt)}</p>
        <span class="history-author">${escapeHtml(authorName)}${date ? ` · ${escapeHtml(date)}` : ""}</span>
        ${attachment}
      </div>
      <div class="history-progress">
        <span class="progress-label">Progress</span>
        ${createStatusBadge(item.status)}
        <a class="button button-light detail-link" data-detail-link href="detail.html?id=${encodeURIComponent(item.id)}">Lihat Detail</a>
      </div>
    </article>`;
}

function renderHistory(list, pageNumber, pageCount, resultCount) {
  const start = (pageNumber - 1) * 10;
  const pageItems = list.slice(start, start + 10);
  const container = document.querySelector("[data-history-list]");
  container.innerHTML = pageItems.map(createHistoryCard).join("");
  container.querySelectorAll(".reveal").forEach((card) => revealObserver?.observe(card));

  const summary = document.querySelector("[data-history-summary]");
  summary.textContent = resultCount
    ? `Menampilkan ${start + 1}–${Math.min(start + pageItems.length, resultCount)} dari ${resultCount} aspirasi`
    : "Menampilkan 0 aspirasi";

  const pagination = document.querySelector("[data-pagination]");
  pagination.hidden = resultCount <= 10;
  pagination.innerHTML = resultCount <= 10 ? "" : `
    <button class="page-button" type="button" data-page-action="previous" aria-label="Halaman sebelumnya" ${pageNumber === 1 ? "disabled" : ""}>Sebelumnya</button>
    ${Array.from({ length: pageCount }, (_, index) => `<button class="page-button${pageNumber === index + 1 ? " is-current" : ""}" type="button" data-page-number="${index + 1}" ${pageNumber === index + 1 ? 'aria-current="page"' : ""}>${index + 1}</button>`).join("")}
    <button class="page-button" type="button" data-page-action="next" aria-label="Halaman berikutnya" ${pageNumber === pageCount ? "disabled" : ""}>Berikutnya</button>`;

  document.querySelectorAll("[data-empty-state]").forEach((empty) => {
    empty.hidden = resultCount !== 0;
    if (empty.hidden) return;
    const isPersonal = empty.dataset.emptyState === "personal";
    empty.querySelector("[data-empty-title]").textContent = records.length
      ? "Tidak ada aspirasi yang sesuai"
      : isPersonal ? "Belum Ada Riwayat Aspirasi" : "Belum Ada Aspirasi";
    empty.querySelector("[data-empty-description]").textContent = records.length
      ? "Ubah kata kunci atau filter kategori dan status untuk melihat aspirasi lainnya."
      : isPersonal
        ? "Anda belum mengirimkan aspirasi. Aspirasi yang telah Anda kirimkan akan muncul di halaman ini."
        : "Aspirasi yang telah dipublikasikan akan muncul di sini.";
  });
}

const sortOptions = [
  { value: "upvotes-desc", label: "Upvote terbanyak" },
  { value: "upvotes-asc", label: "Upvote tersedikit" },
  { value: "created-desc", label: "Terbaru" },
  { value: "created-asc", label: "Terlama" },
];

function buildFilterOptions(container) {
  container.innerHTML = `
    <fieldset class="filter-group">
      <legend>Kategori</legend>
      ${categories.map((category, index) => `<label class="filter-option">
        <input type="checkbox" data-category-option value="${escapeHtml(category.value)}" id="filter-category-${index}">
        <span class="custom-checkbox" aria-hidden="true"></span>
        <span>${escapeHtml(category.label)}</span>
      </label>`).join("")}
    </fieldset>
    <fieldset class="filter-group">
      <legend>Status</legend>
      ${Object.entries(statuses).map(([value, status]) => `<label class="filter-option filter-status-option">
        <input type="checkbox" data-status-option value="${value}" id="filter-status-${value}">
        <span class="custom-checkbox" aria-hidden="true"></span>
        <span class="status-badge status-${value}"><span aria-hidden="true">${status.icon}</span>${status.label}</span>
      </label>`).join("")}
    </fieldset>`;
}

function setupFilters() {
  const controls = document.querySelector(".history-controls");
  if (!controls) return;

  const sortToggle = controls.querySelector("[data-sort-toggle]");
  const sortOptionsContainer = controls.querySelector("[data-sort-options]");
  const sortLabel = controls.querySelector("[data-sort-label]");
  const filterToggle = controls.querySelector("[data-filter-toggle]");
  const filterPanel = controls.querySelector("[data-filter-panel]");
  const filterOptions = controls.querySelector("[data-filter-options]");
  const filterApply = controls.querySelector("[data-filter-apply]");
  const filterSearch = controls.querySelector("[data-filter-search]");
  const pageKey = page === "history" ? "history" : "home";
  const storedState = sessionStorage.getItem(storageKeys.returnState);
  const savedState = storedState ? JSON.parse(storedState) : null;
  const restored = savedState?.pageKey === pageKey ? savedState : null;
  if (restored) sessionStorage.removeItem(storageKeys.returnState);

  let sort = restored?.sort || (page === "home" ? "upvotes-desc" : "created-desc");
  let selectedCategories = restored?.categories || [];
  let selectedStatuses = restored?.statuses || [];
  let currentPage = restored?.currentPage || 1;
  let draftCategories = [...selectedCategories];
  let draftStatuses = [...selectedStatuses];
  filterSearch.value = restored?.query || "";
  buildFilterOptions(filterOptions);
  sortOptionsContainer.innerHTML = sortOptions.map((option) => `<button class="sort-option" type="button" role="option" data-sort-value="${option.value}">
    <span>${option.label}</span><span class="sort-check" aria-hidden="true">✓</span>
  </button>`).join("");

  let filterCloseTimer;
  let sortCloseTimer;
  const filterRecords = (categoriesSelected, statusesSelected, query) => records.filter((item) =>
    (!categoriesSelected.length || categoriesSelected.includes(item.category))
    && (!statusesSelected.length || statusesSelected.includes(item.status))
    && (!query || `${item.category} ${item.text} ${statuses[item.status].label}`
      .toLocaleLowerCase("id").includes(query.toLocaleLowerCase("id"))),
  );
  const updateFilterCount = () => {
    const count = filterRecords(draftCategories, draftStatuses, filterSearch.value.trim()).length;
    filterApply.textContent = `Tampilkan ${count} hasil`;
  };
  const updateFilterBadge = () => {
    const count = selectedCategories.length + selectedStatuses.length;
    const badge = controls.querySelector("[data-filter-count]");
    badge.textContent = count;
    badge.hidden = count === 0;
    controls.dataset.sort = sort;
    controls.dataset.categories = JSON.stringify(selectedCategories);
    controls.dataset.statuses = JSON.stringify(selectedStatuses);
    controls.dataset.currentPage = currentPage;
  };
  const render = () => {
    const filtered = filterRecords(selectedCategories, selectedStatuses, filterSearch.value.trim());
    const compareCreated = (a, b) => recordTimestamp(b) - recordTimestamp(a);
    const sorted = [...filtered].sort((a, b) => {
      if (sort === "upvotes-desc") return compareByUpvote(a, b, 1);
      if (sort === "upvotes-asc") return compareByUpvote(a, b, -1);
      return sort === "created-asc" ? compareCreated(b, a) : compareCreated(a, b);
    });
    const pageCount = Math.max(1, Math.ceil(sorted.length / 10));
    currentPage = Math.min(currentPage, pageCount);
    renderHistory(sorted, currentPage, pageCount, sorted.length);
    updateFilterBadge();
    updateFilterCount();
  };
  const syncDraft = () => {
    filterOptions.querySelectorAll("[data-category-option]").forEach((checkbox) => {
      checkbox.checked = draftCategories.includes(checkbox.value);
    });
    filterOptions.querySelectorAll("[data-status-option]").forEach((checkbox) => {
      checkbox.checked = draftStatuses.includes(checkbox.value);
    });
    updateFilterCount();
  };
  const setSort = (value, resetPage = true) => {
    sort = value;
    if (resetPage) currentPage = 1;
    sortLabel.textContent = sortOptions.find((option) => option.value === sort).label;
    sortOptionsContainer.querySelectorAll("[role=option]").forEach((option) => {
      const active = option.dataset.sortValue === sort;
      option.setAttribute("aria-selected", String(active));
      option.classList.toggle("is-selected", active);
    });
    render();
  };
  const closeSort = (returnFocus = false) => {
    window.clearTimeout(sortCloseTimer);
    sortOptionsContainer.classList.remove("is-open");
    sortToggle.setAttribute("aria-expanded", "false");
    sortCloseTimer = window.setTimeout(() => { sortOptionsContainer.hidden = true; }, reducedMotion ? 0 : 180);
    if (returnFocus) sortToggle.focus();
  };
  const setFilterPanel = (open, returnFocus = false) => {
    window.clearTimeout(filterCloseTimer);
    if (open) {
      filterPanel.hidden = false;
      requestAnimationFrame(() => filterPanel.classList.add("is-open"));
      filterToggle.setAttribute("aria-expanded", "true");
      filterPanel.querySelector("[data-filter-close]").focus();
      return;
    }
    filterPanel.classList.remove("is-open");
    filterToggle.setAttribute("aria-expanded", "false");
    filterCloseTimer = window.setTimeout(() => { filterPanel.hidden = true; }, reducedMotion ? 0 : 190);
    if (returnFocus) filterToggle.focus();
  };

  syncDraft();
  setSort(sort, false);
  filterOptions.querySelectorAll("input[type=checkbox]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      draftCategories = [...filterOptions.querySelectorAll("[data-category-option]:checked")].map((input) => input.value);
      draftStatuses = [...filterOptions.querySelectorAll("[data-status-option]:checked")].map((input) => input.value);
      updateFilterCount();
    });
  });
  sortToggle.addEventListener("click", () => {
    const open = sortToggle.getAttribute("aria-expanded") !== "true";
    window.clearTimeout(sortCloseTimer);
    if (open) {
      sortOptionsContainer.hidden = false;
      requestAnimationFrame(() => sortOptionsContainer.classList.add("is-open"));
      sortToggle.setAttribute("aria-expanded", "true");
      sortOptionsContainer.querySelector(`[data-sort-value="${sort}"]`).focus();
    } else closeSort();
  });
  sortOptionsContainer.addEventListener("click", (event) => {
    const option = event.target.closest("[data-sort-value]");
    if (!option) return;
    setSort(option.dataset.sortValue);
    closeSort(true);
  });
  sortOptionsContainer.addEventListener("keydown", (event) => {
    const options = [...sortOptionsContainer.querySelectorAll("[role=option]")];
    const index = options.indexOf(document.activeElement);
    let targetIndex = index;
    if (event.key === "ArrowDown") targetIndex = (index + 1) % options.length;
    else if (event.key === "ArrowUp") targetIndex = (index - 1 + options.length) % options.length;
    else if (event.key === "Home") targetIndex = 0;
    else if (event.key === "End") targetIndex = options.length - 1;
    else if (event.key === "Escape") {
      event.preventDefault();
      closeSort(true);
      return;
    } else return;
    event.preventDefault();
    options[targetIndex].focus();
  });
  filterToggle.addEventListener("click", () => {
    const open = filterToggle.getAttribute("aria-expanded") !== "true";
    if (open) syncDraft();
    setFilterPanel(open);
  });
  filterPanel.querySelector("[data-filter-close]").addEventListener("click", () => setFilterPanel(false, true));
  filterPanel.querySelector("[data-filter-reset]").addEventListener("click", () => {
    draftCategories = [];
    draftStatuses = [];
    syncDraft();
  });
  filterApply.addEventListener("click", () => {
    selectedCategories = [...draftCategories];
    selectedStatuses = [...draftStatuses];
    currentPage = 1;
    render();
    setFilterPanel(false, true);
  });
  filterSearch.addEventListener("input", () => {
    currentPage = 1;
    render();
  });
  document.querySelector("[data-pagination]").addEventListener("click", (event) => {
    const number = event.target.closest("[data-page-number]");
    const action = event.target.closest("[data-page-action]");
    if (number) currentPage = Number(number.dataset.pageNumber);
    if (action) currentPage += action.dataset.pageAction === "next" ? 1 : -1;
    if (number || action) render();
  });
  document.querySelectorAll("[data-reset-filters]").forEach((button) => button.addEventListener("click", () => {
    selectedCategories = [];
    selectedStatuses = [];
    draftCategories = [];
    draftStatuses = [];
    filterSearch.value = "";
    currentPage = 1;
    syncDraft();
    render();
  }));
  document.addEventListener("click", (event) => {
    if (filterToggle.getAttribute("aria-expanded") === "true"
      && !event.target.closest(".filter-popover-anchor")) setFilterPanel(false, true);
    if (!event.target.closest(".sort-control") && !sortOptionsContainer.hidden) closeSort();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && filterToggle.getAttribute("aria-expanded") === "true") {
      setFilterPanel(false, true);
    }
  });

  render();
  fetch(page === "history" ? api.myAspirations : api.publicAspirations, { credentials: "same-origin" })
    .then(async (response) => {
      const result = await readJsonResponse(response, "Riwayat aspirasi tidak dapat dimuat.");
      if (!Array.isArray(result)) throw new Error("Data riwayat aspirasi tidak valid.");
      records = result;
      currentPage = 1;
      render();
    })
    .catch((error) => {
      records = [];
      render();
      document.querySelectorAll("[data-empty-state]").forEach((empty) => {
        empty.hidden = false;
        empty.querySelector("[data-empty-title]").textContent = "Riwayat tidak dapat dimuat";
        empty.querySelector("[data-empty-description]").textContent = error.message || "Silakan coba lagi.";
      });
    });
  if (restored) requestAnimationFrame(() => window.scrollTo(0, restored.scrollY));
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
  fetch(api.aspirationStats, { credentials: "same-origin" })
    .then(async (response) => {
      const counts = await readJsonResponse(response, "Statistik tidak dapat dimuat.");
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
    if (file.size > 4 * 1024 * 1024) {
      uploadFeedback.textContent = "Ukuran file melebihi batas maksimal 4 MB.";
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
      const response = await fetch(api.aspirations, {
        method: "POST",
        credentials: "same-origin",
        body: new FormData(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || result.message || "Aspirasi tidak dapat dikirim.");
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

function getReturnState() {
 const stored = sessionStorage.getItem(storageKeys.returnState);
 return stored ? JSON.parse(stored) : null;
}

async function setupDetail() {
  const card = document.querySelector("[data-detail-card]");
  if (!card) return;
  const requestedId = new URLSearchParams(window.location.search).get("id");
  const savedState = getReturnState();
  const returnState = savedState?.itemId === requestedId ? savedState : null;
  if (savedState && !returnState) sessionStorage.removeItem(storageKeys.returnState);
  const backButton = document.querySelector("[data-back-button]");
  backButton.href = returnState?.pageKey === "history" ? "riwayat.html" : "index.html#riwayat";
  if (!requestedId) {
    card.innerHTML = '<p class="empty-state">Aspirasi tidak ditemukan. Silakan kembali ke daftar riwayat.</p>';
    return;
  }
  try {
    const response = await fetch(`${api.aspirations}/${encodeURIComponent(requestedId)}`, { credentials: "same-origin" });
    const item = await readJsonResponse(response, "Aspirasi tidak dapat dimuat.");
    records = [item];
    card.innerHTML = `
      <div class="detail-card-topline">
        <span class="category-chip">${escapeHtml(categoryLabel(item.category))}</span>
        ${createUpvoteButton(item)}
      </div>
      <h2>Isi Aspirasi</h2>
      <p class="detail-copy">${escapeHtml(item.text)}</p>
      <div class="detail-meta">
        <div><h3>Pengirim</h3><p>${escapeHtml(item.authorName)}</p></div>
        <div><h3>Waktu</h3><p>${escapeHtml(formatRecordDate(item))}</p></div>
        <div><h3>Status Progress</h3>${createStatusBadge(item.status)}</div>
      </div>`;
    document.querySelector("[data-progress-copy]").textContent = item.followUpInfo || "Belum ada informasi tindak lanjut.";
  } catch (error) {
    card.innerHTML = `<p class="empty-state">${escapeHtml(error.message || "Aspirasi tidak dapat dimuat.")}</p>`;
    document.querySelector("[data-progress-copy]").textContent = "Informasi progress tidak tersedia.";
  }
}

async function toggleUpvote(button) {
  const item = records.find((record) => record.id === button.dataset.upvote);
  if (!item) return;
  button.disabled = true;
  try {
    const response = await fetch(`${api.aspirations}/${encodeURIComponent(item.id)}/upvote`, {
      method: item.voted ? "DELETE" : "PUT",
      credentials: "same-origin",
    });
    Object.assign(item, await readJsonResponse(response, "Upvote gagal disimpan."));
    button.outerHTML = createUpvoteButton(item);
  } catch (error) {
    button.disabled = false;
    window.alert(error.message);
  }
}

function setupButtonsAndNavigation() {
  document.addEventListener("click", (event) => {
    const upvoteButton = event.target.closest("[data-upvote]");
    if (upvoteButton) {
      event.preventDefault();
      event.stopPropagation();
      toggleUpvote(upvoteButton);
      return;
    }

    const logoutButton = event.target.closest("[data-logout]");
    if (logoutButton) {
      logoutButton.disabled = true;
      fetch(api.logout, { method: "POST", credentials: "same-origin" })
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

    const detailLink = event.target.closest("[data-detail-link]");
    if (detailLink) {
      const controls = document.querySelector(".history-controls");
      const pageKey = page === "history" ? "history" : "home";
      const itemId = new URL(detailLink.href).searchParams.get("id");
      sessionStorage.setItem(storageKeys.returnState, JSON.stringify({
        itemId,
        pageKey,
        scrollY: window.scrollY,
        sort: controls.dataset.sort || "created-desc",
        categories: JSON.parse(controls.dataset.categories || "[]"),
        statuses: JSON.parse(controls.dataset.statuses || "[]"),
        currentPage: Number(controls.dataset.currentPage || 1),
        query: controls.querySelector("[data-filter-search]").value,
      }));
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
    if (page === "detail" && link && !link.matches("[data-back-button]")) {
      sessionStorage.removeItem(storageKeys.returnState);
    }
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

setupReveals();
setupCountUp();
setupFilters();
setupForm();
setupDetail();
setupButtonsAndNavigation();
