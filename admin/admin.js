(() => {
  const page = document.body.dataset.adminPage;
  const { categories, statuses } = window.SuaraTiContract;
  const { api } = window.SuaraTiContract;
  const savedSession = sessionStorage.getItem("suara-ti-admin-session");
  let session;
  try {
    session = savedSession ? JSON.parse(savedSession) : null;
  } catch {
    session = null;
    sessionStorage.removeItem("suara-ti-admin-session");
  }
  const adminName = session?.role === "admin" && session.name ? session.name : "Admin";
  const returnKey = "suara-ti-admin-return-state";
  const listStateKey = `suara-ti-admin-list-state-${page}`;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sortOptions = [
    { value: "upvotes-desc", label: "Upvote terbanyak" },
    { value: "upvotes-asc", label: "Upvote tersedikit" },
    { value: "created-desc", label: "Terbaru" },
    { value: "created-asc", label: "Terlama" },
  ];
  let model;
  let revealObserver;

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("Respons server tidak dapat dibaca.");
    }
    if (!response.ok) {
      const error = new Error(result.error || result.message || "Permintaan tidak dapat diproses.");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function loadModel() {
    const [records, updates] = await Promise.all([
      apiRequest(api.adminAspirations),
      apiRequest(api.adminUpdates),
    ]);
    if (!Array.isArray(records) || !Array.isArray(updates)) {
      throw new Error("Data dashboard dari server tidak valid.");
    }
    return { records, updates, adminName };
  }

  function categoryLabel(value) {
    return categories.find((category) => category.value === value)?.label || value;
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

  function statusBadge(status) {
    const info = statuses[status];
    return `<span class="status-badge status-${status}"><span aria-hidden="true">${info.icon}</span>${info.label}</span>`;
  }

  function formatDate(value) {
    if (!value) return "Belum tersedia";
    return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" })
      .format(new Date(value));
  }

  function showReveals(root = document) {
    const elements = root.querySelectorAll(".reveal:not(.is-visible)");
    if (reducedMotion || !("IntersectionObserver" in window)) {
      elements.forEach((element) => element.classList.add("is-visible"));
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.12 });
    }
    elements.forEach((element) => revealObserver.observe(element));
  }

  function buildFilterOptions(container) {
    container.innerHTML = `
      <fieldset class="filter-group">
        <legend>Kategori</legend>
      ${categories.map((category, index) => `<label class="filter-option">
        <input type="checkbox" data-category-option value="${escapeHtml(category.value)}" id="admin-filter-category-${index}">
        <span class="custom-checkbox" aria-hidden="true"></span><span>${escapeHtml(category.label)}</span>
        </label>`).join("")}
      </fieldset>
      <fieldset class="filter-group">
        <legend>Status</legend>
        ${Object.entries(statuses).map(([value, status]) => `<label class="filter-option filter-status-option">
          <input type="checkbox" data-status-option value="${value}" id="admin-filter-status-${value}">
          <span class="custom-checkbox" aria-hidden="true"></span>
          <span class="status-badge status-${value}"><span aria-hidden="true">${status.icon}</span>${status.label}</span>
        </label>`).join("")}
      </fieldset>`;
  }

  function createUpvote(item) {
    return `<span class="upvote-button admin-upvote" aria-label="${item.upvotes} upvote">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3Zm0 10h10.2a2 2 0 0 0 1.9-1.4l1.5-5A2 2 0 0 0 18.7 11H14l.7-3.1A2.4 2.4 0 0 0 12.4 5L7 11v9Z"/></svg>
      <span>${Number(item.upvotes).toLocaleString("id-ID")}</span>
    </span>`;
  }

  function createDashboardCard(item, index) {
    const excerpt = item.text.length > 205 ? `${item.text.slice(0, 205).trimEnd()}…` : item.text;
    const attachment = item.attachments.length ? `<span class="history-attachment">Lampiran tersedia</span>` : "";
    return `<article class="history-card panel-card reveal" style="--reveal-delay:${Math.min(index, 6) * 55}ms">
      <div class="history-copy">
        <div class="history-card-topline"><span class="category-chip">${escapeHtml(categoryLabel(item.category))}</span>${createUpvote(item)}</div>
        <p>${escapeHtml(excerpt)}</p>
        <span class="history-author">${escapeHtml(item.authorName || "Anonim")} · ${escapeHtml(formatDate(item.createdAt))}</span>
        ${attachment}
      </div>
      <div class="history-progress">
        <span class="progress-label">Progress</span>${statusBadge(item.status)}
        <a class="button button-light detail-link" data-detail-link href="detail.html?id=${encodeURIComponent(item.id)}&amp;from=dashboard">Lihat Detail</a>
      </div>
    </article>`;
  }

  function createHistoryCard(item, index) {
    const record = model.records.find((aspiration) => aspiration.id === item.recordId);
    const text = item.info || item.text;
    const excerpt = text.length > 205 ? `${text.slice(0, 205).trimEnd()}…` : text;
    const aspirationExcerpt = item.text.length > 110 ? `${item.text.slice(0, 110).trimEnd()}…` : item.text;
    return `<article class="history-card admin-history-card panel-card reveal" style="--reveal-delay:${Math.min(index, 6) * 55}ms">
      <div class="history-copy">
        <div class="history-card-topline"><span class="category-chip">${escapeHtml(categoryLabel(item.category))}</span>${createUpvote({ upvotes: record?.upvotes || 0 })}</div>
        <p>${escapeHtml(excerpt)}</p>
        <span class="update-context">Aspirasi: ${escapeHtml(aspirationExcerpt)}</span>
        <span class="admin-update-time">${escapeHtml(formatDate(item.updatedAt))}</span>
      </div>
      <div class="history-progress">
        <span class="progress-label">Status pembaruan</span>${statusBadge(item.status)}
        <a class="button button-light detail-link" data-detail-link href="detail.html?id=${encodeURIComponent(item.recordId)}&amp;from=history">Lihat Detail</a>
      </div>
    </article>`;
  }

  function setupDashboardStats() {
    const countByStatus = model.records.reduce((counts, item) => {
      counts[item.status] += 1;
      return counts;
    }, { complete: 0, progress: 0, pending: 0 });
    const values = {
      total: model.records.length,
      complete: countByStatus.complete,
      progress: countByStatus.progress,
      pending: countByStatus.pending,
    };
    document.querySelector("[data-total-count]").textContent = `${values.total} aspirasi`;
    document.querySelectorAll("[data-stat]").forEach((counter) => {
      const target = values[counter.dataset.stat];
      if (reducedMotion) {
        counter.textContent = target.toLocaleString("id-ID");
        return;
      }
      const started = performance.now();
      const tick = (now) => {
        const progress = Math.min((now - started) / 650, 1);
        counter.textContent = Math.round(target * (1 - (1 - progress) ** 3)).toLocaleString("id-ID");
        if (progress < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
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
    const stored = sessionStorage.getItem(listStateKey);
    const returnState = sessionStorage.getItem(returnKey);
    let restored = stored ? JSON.parse(stored) : null;
    if (returnState) {
      const fromDetail = JSON.parse(returnState);
      if (fromDetail.page === page) restored = fromDetail.state;
      sessionStorage.removeItem(returnKey);
    }

    let sort = restored?.sort || (page === "dashboard" ? "upvotes-desc" : "created-desc");
    let selectedCategories = restored?.categories || [];
    let selectedStatuses = restored?.statuses || [];
    let draftCategories = [...selectedCategories];
    let draftStatuses = [...selectedStatuses];
    let currentPage = restored?.currentPage || 1;
    filterSearch.value = restored?.query || "";
    buildFilterOptions(filterOptions);
    sortOptionsContainer.innerHTML = sortOptions.map((option) => `<button class="sort-option" type="button" role="option" data-sort-value="${option.value}">
      <span>${option.label}</span><span class="sort-check" aria-hidden="true">✓</span>
    </button>`).join("");

    const sourceItems = page === "history"
      ? model.updates.filter((item) => item.adminName === model.adminName)
      : model.records;
    const selectedRows = (categoriesSelected, statusesSelected, query) => sourceItems.filter((item) =>
      (!categoriesSelected.length || categoriesSelected.includes(item.category))
      && (!statusesSelected.length || statusesSelected.includes(item.status))
      && (!query || `${item.category} ${item.text} ${item.info || ""} ${statuses[item.status].label}`
        .toLocaleLowerCase("id").includes(query.toLocaleLowerCase("id"))),
    );
    const updateFilterCount = () => {
      filterApply.textContent = `Tampilkan ${selectedRows(draftCategories, draftStatuses, filterSearch.value.trim()).length} hasil`;
    };
    const syncState = () => {
      const state = {
        sort,
        categories: selectedCategories,
        statuses: selectedStatuses,
        currentPage,
        query: filterSearch.value,
      };
      sessionStorage.setItem(listStateKey, JSON.stringify(state));
      controls.dataset.sort = sort;
      controls.dataset.categories = JSON.stringify(selectedCategories);
      controls.dataset.statuses = JSON.stringify(selectedStatuses);
      controls.dataset.currentPage = currentPage;
    };
    const render = () => {
      const filtered = selectedRows(selectedCategories, selectedStatuses, filterSearch.value.trim());
      const sorted = [...filtered].sort((a, b) => {
        const dateDifference = new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt);
        const aUpvotes = a.upvotes || model.records.find((record) => record.id === a.recordId)?.upvotes || 0;
        const bUpvotes = b.upvotes || model.records.find((record) => record.id === b.recordId)?.upvotes || 0;
        if (sort === "upvotes-desc" || sort === "upvotes-asc") {
          const aDone = a.status === "complete";
          const bDone = b.status === "complete";
          if (aDone !== bDone) return aDone ? 1 : -1;
          const direction = sort === "upvotes-desc" ? 1 : -1;
          return (aDone ? 0 : (bUpvotes - aUpvotes) * direction) || dateDifference;
        }
        return sort === "created-asc" ? -dateDifference : dateDifference;
      });
      const pageCount = Math.max(1, Math.ceil(sorted.length / 10));
      currentPage = Math.min(currentPage, pageCount);
      const start = (currentPage - 1) * 10;
      const pageItems = sorted.slice(start, start + 10);
      const list = document.querySelector("[data-history-list]");
      const createCard = page === "history" ? createHistoryCard : createDashboardCard;
      list.innerHTML = pageItems.map(createCard).join("");
      showReveals(list);
      const summary = document.querySelector("[data-history-summary]");
      const itemName = page === "history" ? "pembaruan" : "aspirasi";
      summary.textContent = sorted.length
        ? `Menampilkan ${start + 1}–${Math.min(start + pageItems.length, sorted.length)} dari ${sorted.length} ${itemName}`
        : page === "history" ? "Menampilkan 0 pembaruan" : "Menampilkan 0 aspirasi";
      const pagination = document.querySelector("[data-pagination]");
      pagination.hidden = sorted.length <= 10;
      pagination.innerHTML = sorted.length <= 10 ? "" : `
        <button class="page-button" type="button" data-page-action="previous" aria-label="Halaman sebelumnya" ${currentPage === 1 ? "disabled" : ""}>Sebelumnya</button>
        ${Array.from({ length: pageCount }, (_, index) => `<button class="page-button${currentPage === index + 1 ? " is-current" : ""}" type="button" data-page-number="${index + 1}" ${currentPage === index + 1 ? 'aria-current="page"' : ""}>${index + 1}</button>`).join("")}
        <button class="page-button" type="button" data-page-action="next" aria-label="Halaman berikutnya" ${currentPage === pageCount ? "disabled" : ""}>Berikutnya</button>`;
      const empty = document.querySelector("[data-empty-state]");
      empty.hidden = sorted.length !== 0;
      if (!empty.hidden) {
        const totalItems = page === "history" ? model.updates.length : model.records.length;
        empty.querySelector("[data-empty-title]").textContent = totalItems
          ? page === "history" ? "Tidak ada pembaruan yang sesuai" : "Tidak ada aspirasi yang sesuai"
          : page === "history" ? "Belum Ada Riwayat Pembaruan" : "Belum Ada Aspirasi";
        empty.querySelector("[data-empty-description]").textContent = totalItems
          ? "Ubah kata kunci atau filter kategori dan status untuk melihat hasil lainnya."
          : page === "history"
            ? "Pembaruan tindak lanjut yang Anda lakukan akan muncul di halaman ini."
            : "Aspirasi yang masuk akan muncul di halaman ini.";
      }
      syncState();
      updateFilterCount();
      const activeFilters = selectedCategories.length + selectedStatuses.length;
      const count = controls.querySelector("[data-filter-count]");
      count.textContent = activeFilters;
      count.hidden = activeFilters === 0;
      sortLabel.textContent = sortOptions.find((option) => option.value === sort).label;
      sortOptionsContainer.querySelectorAll("[role=option]").forEach((option) => {
        const active = option.dataset.sortValue === sort;
        option.setAttribute("aria-selected", String(active));
        option.classList.toggle("is-selected", active);
      });
    };
    let filterCloseTimer;
    let sortCloseTimer;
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
    const syncDraft = () => {
      filterOptions.querySelectorAll("[data-category-option]").forEach((input) => { input.checked = draftCategories.includes(input.value); });
      filterOptions.querySelectorAll("[data-status-option]").forEach((input) => { input.checked = draftStatuses.includes(input.value); });
      updateFilterCount();
    };

    syncDraft();
    sortToggle.addEventListener("click", () => {
      const open = sortToggle.getAttribute("aria-expanded") !== "true";
      window.clearTimeout(sortCloseTimer);
      if (!open) {
        closeSort();
        return;
      }
      sortOptionsContainer.hidden = false;
      requestAnimationFrame(() => sortOptionsContainer.classList.add("is-open"));
      sortToggle.setAttribute("aria-expanded", "true");
      sortOptionsContainer.querySelector(`[data-sort-value="${sort}"]`).focus();
    });
    sortOptionsContainer.addEventListener("click", (event) => {
      const option = event.target.closest("[data-sort-value]");
      if (!option) return;
      sort = option.dataset.sortValue;
      currentPage = 1;
      render();
      closeSort(true);
    });
    sortOptionsContainer.addEventListener("keydown", (event) => {
      const options = [...sortOptionsContainer.querySelectorAll("[role=option]")];
      const index = options.indexOf(document.activeElement);
      let nextIndex = index;
      if (event.key === "ArrowDown") nextIndex = (index + 1) % options.length;
      else if (event.key === "ArrowUp") nextIndex = (index - 1 + options.length) % options.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = options.length - 1;
      else if (event.key === "Escape") { closeSort(true); return; }
      else return;
      event.preventDefault();
      options[nextIndex].focus();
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
    filterOptions.addEventListener("change", (event) => {
      if (!event.target.matches("input[type=checkbox]")) return;
      draftCategories = [...filterOptions.querySelectorAll("[data-category-option]:checked")].map((input) => input.value);
      draftStatuses = [...filterOptions.querySelectorAll("[data-status-option]:checked")].map((input) => input.value);
      updateFilterCount();
    });
    filterApply.addEventListener("click", () => {
      selectedCategories = [...draftCategories];
      selectedStatuses = [...draftStatuses];
      currentPage = 1;
      render();
      setFilterPanel(false, true);
    });
    filterSearch.addEventListener("input", () => { currentPage = 1; render(); });
    document.querySelector("[data-pagination]").addEventListener("click", (event) => {
      const number = event.target.closest("[data-page-number]");
      const action = event.target.closest("[data-page-action]");
      if (number) currentPage = Number(number.dataset.pageNumber);
      if (action) currentPage += action.dataset.pageAction === "next" ? 1 : -1;
      if (number || action) render();
    });
    document.querySelector("[data-reset-filters]").addEventListener("click", () => {
      selectedCategories = [];
      selectedStatuses = [];
      draftCategories = [];
      draftStatuses = [];
      filterSearch.value = "";
      currentPage = 1;
      syncDraft();
      render();
    });
    document.addEventListener("click", (event) => {
      if (filterToggle.getAttribute("aria-expanded") === "true" && !event.target.closest(".filter-popover-anchor")) setFilterPanel(false, true);
      if (!event.target.closest(".sort-control") && !sortOptionsContainer.hidden) closeSort();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && filterToggle.getAttribute("aria-expanded") === "true") setFilterPanel(false, true);
    });
    render();
    if (restored) requestAnimationFrame(() => window.scrollTo(0, restored.scrollY || 0));
  }

  function setupHeader() {
    const toggle = document.querySelector("[data-avatar-toggle]");
    const menu = document.querySelector("[data-avatar-menu]");
    if (!toggle || !menu) return;
    document.querySelectorAll(".avatar-name").forEach((name) => { name.textContent = model.adminName; });
    const avatarInitial = toggle.querySelector("[data-avatar-initial], span");
    if (avatarInitial) {
      avatarInitial.textContent = Array.from(model.adminName.trim())[0]?.toLocaleUpperCase("id") || "A";
    }
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".avatar-menu")) {
        menu.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
      }
    });
    toggle.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        menu.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
  }

  function setupNavigation() {
    document.addEventListener("click", (event) => {
      const logoutButton = event.target.closest("[data-logout]");
      if (logoutButton) {
        logoutButton.disabled = true;
        apiRequest(api.logout, { method: "POST" })
          .then(() => {
            sessionStorage.removeItem("suara-ti-admin-session");
            window.location.replace("/login.html");
          })
          .catch((error) => {
            logoutButton.disabled = false;
            showToast(error.message || "Tidak dapat keluar. Silakan coba lagi.", true);
          });
        return;
      }
      const detailLink = event.target.closest("[data-detail-link]");
      if (detailLink) {
        const controls = document.querySelector(".history-controls");
        const state = {
          sort: controls.dataset.sort || "created-desc",
          categories: JSON.parse(controls.dataset.categories || "[]"),
          statuses: JSON.parse(controls.dataset.statuses || "[]"),
          currentPage: Number(controls.dataset.currentPage || 1),
          query: controls.querySelector("[data-filter-search]").value,
          scrollY: window.scrollY,
        };
        const itemId = new URL(detailLink.href).searchParams.get("id");
        sessionStorage.setItem(returnKey, JSON.stringify({ page, state, itemId }));
      }
      const link = event.target.closest("a[href]");
      if (page === "detail" && link && !link.matches("[data-back-button], [download]")) sessionStorage.removeItem(returnKey);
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

  function setupDetail() {
    const card = document.querySelector("[data-detail-card]");
    if (!card) return;
    const requestedId = new URLSearchParams(window.location.search).get("id");
    const returnState = sessionStorage.getItem(returnKey);
    const savedReturn = returnState ? JSON.parse(returnState) : null;
    const requestedFrom = new URLSearchParams(window.location.search).get("from");
    const from = requestedFrom || (savedReturn?.itemId === requestedId ? savedReturn.page : null);
    const backButton = document.querySelector("[data-back-button]");
    backButton.href = from === "history" ? "riwayat.html" : "dashboard.html";
    const record = model.records.find((item) => item.id === requestedId);
    if (!record) {
      card.innerHTML = '<p class="empty-state">Aspirasi tidak ditemukan. Silakan kembali ke daftar.</p>';
      document.querySelector("[data-progress-copy]").textContent = "Informasi progress tidak tersedia.";
      document.querySelector("[data-status-editor]").hidden = true;
      document.querySelector("[data-edit-status]").hidden = true;
      return;
    }

    const formatSize = (bytes) => bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    const attachments = record.attachments.length
      ? `<ul class="attachment-list">${record.attachments.map((file, index) => `<li class="attachment-row">
          <div class="attachment-copy"><strong>${escapeHtml(file.name)}</strong><span>${escapeHtml(file.type)} · ${formatSize(file.size)}</span></div>
          <div class="attachment-actions">
            <button class="button button-light" type="button" data-view-attachment="${index}">Lihat</button>
            <a class="button button-primary" href="${file.url}" download="${escapeHtml(file.name)}">Unduh</a>
          </div>
        </li>`).join("")}</ul>`
      : '<p class="empty-attachment">Tidak ada lampiran</p>';
    card.innerHTML = `
      <div class="detail-card-topline">
        <span class="category-chip">${escapeHtml(categoryLabel(record.category))}</span>${createUpvote(record)}
      </div>
      <h2>Isi Aspirasi</h2>
      <p class="detail-copy">${escapeHtml(record.text)}</p>
      <div class="detail-meta admin-detail-meta">
        <div><h3>Pengirim</h3><p>${escapeHtml(record.authorName || "Anonim")}</p></div>
        <div><h3>Waktu dikirim</h3><p>${escapeHtml(formatDate(record.createdAt))}</p></div>
        <div><h3>Status Progress</h3><p data-detail-status>${statusBadge(record.status)}</p></div>
        <div><h3>Waktu diproses</h3><p data-processed-at>${escapeHtml(formatDate(record.processedAt))}</p></div>
        <div><h3>Waktu tuntas</h3><p data-completed-at>${escapeHtml(formatDate(record.completedAt))}</p></div>
      </div>
      <section class="attachment-section" aria-labelledby="attachment-title">
        <h2 id="attachment-title">Lampiran</h2>${attachments}
      </section>`;
    document.querySelector("[data-progress-copy]").textContent = record.followUpInfo || "Belum ada informasi tindak lanjut.";
    document.querySelector("[data-current-status]").innerHTML = statusBadge(record.status);
    document.querySelector("[data-status-toggle]").disabled = false;
    setupStatusEditor(record);

    const dialog = document.querySelector("[data-attachment-dialog]");
    const preview = document.querySelector("[data-attachment-preview]");
    const dialogTitle = document.querySelector("#attachment-dialog-title");
    const closePreview = () => {
      dialog.close();
      preview.replaceChildren();
    };
    card.querySelectorAll("[data-view-attachment]").forEach((button) => {
      button.addEventListener("click", () => {
        const file = record.attachments[Number(button.dataset.viewAttachment)];
        dialogTitle.textContent = `Pratinjau: ${file.name}`;
        preview.replaceChildren();
        if (file.mimeType.startsWith("image/")) {
          const image = document.createElement("img");
          image.src = file.url;
          image.alt = `Pratinjau lampiran ${file.name}`;
          preview.append(image);
        } else if (file.mimeType === "application/pdf") {
          const frame = document.createElement("iframe");
          frame.src = file.url;
          frame.title = `Pratinjau PDF ${file.name}`;
          preview.append(frame);
        }
        dialog.showModal();
        document.querySelector("[data-close-attachment]").focus();
      });
    });
    document.querySelector("[data-close-attachment]").addEventListener("click", closePreview);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closePreview();
    });
  }

  function setupStatusEditor(record) {
    const toggle = document.querySelector("[data-status-toggle]");
    const options = document.querySelector("[data-status-options]");
    const currentLabel = document.querySelector("[data-current-status]");
    const editButton = document.querySelector("[data-edit-status]");
    const editor = document.querySelector("[data-status-editor]");
    const cancelEditButton = document.querySelector("[data-cancel-edit]");
    const followUpField = document.querySelector("[data-follow-up-field]");
    const followUpInput = document.querySelector("#follow-up-info");
    const followUpError = document.querySelector("#follow-up-error");
    const characterCount = document.querySelector("#follow-up-count");
    const saveButton = document.querySelector("[data-save-status]");
    const confirmDialog = document.querySelector("[data-status-confirm]");
    const toast = document.querySelector("[data-toast]");
    let selectedStatus = record.status;
    let toastTimer;
    let closeOptionsTimer;
    let hideFollowUpTimer;

    options.innerHTML = Object.entries(statuses).map(([value, status]) => `<button class="status-option" type="button" role="option" data-status-value="${value}" aria-selected="${value === selectedStatus}">
      <span class="status-badge status-${value}"><span aria-hidden="true">${status.icon}</span>${status.label}</span><span aria-hidden="true">✓</span>
    </button>`).join("");

    const closeOptions = (returnFocus = false) => {
      window.clearTimeout(closeOptionsTimer);
      options.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      closeOptionsTimer = window.setTimeout(() => { options.hidden = true; }, reducedMotion ? 0 : 180);
      if (returnFocus) toggle.focus();
    };
    const updateForm = (showError = false) => {
      window.clearTimeout(hideFollowUpTimer);
      const changed = selectedStatus !== record.status;
      if (changed) {
        followUpField.hidden = false;
        requestAnimationFrame(() => followUpField.classList.add("is-visible"));
        followUpInput.required = true;
      } else {
        followUpField.classList.remove("is-visible");
        hideFollowUpTimer = window.setTimeout(() => { followUpField.hidden = true; }, reducedMotion ? 0 : 200);
        followUpInput.required = false;
        followUpInput.value = "";
      }
      const hasInfo = Boolean(followUpInput.value.trim());
      characterCount.textContent = `${followUpInput.value.length} / 500`;
      saveButton.disabled = !changed || !hasInfo;
      followUpError.textContent = showError && changed && !hasInfo
        ? "Informasi tindak lanjut wajib diisi sebelum pembaruan disimpan."
        : "";
      followUpInput.setAttribute("aria-invalid", String(showError && changed && !hasInfo));
    };
    const selectStatus = (value) => {
      selectedStatus = value;
      currentLabel.innerHTML = statusBadge(value);
      options.querySelectorAll("[role=option]").forEach((option) => {
        option.setAttribute("aria-selected", String(option.dataset.statusValue === value));
      });
      updateForm();
      closeOptions(true);
    };
    const closeEditor = (returnFocus = true) => {
      window.clearTimeout(hideFollowUpTimer);
      closeOptions();
      selectedStatus = record.status;
      currentLabel.innerHTML = statusBadge(record.status);
      options.querySelectorAll("[role=option]").forEach((option) => {
        option.setAttribute("aria-selected", String(option.dataset.statusValue === record.status));
      });
      followUpInput.value = "";
      followUpError.textContent = "";
      followUpInput.setAttribute("aria-invalid", "false");
      updateForm();
      editor.hidden = true;
      editButton.hidden = false;
      editButton.setAttribute("aria-expanded", "false");
      if (returnFocus) editButton.focus();
    };

    editButton.addEventListener("click", () => {
      editor.hidden = false;
      editButton.hidden = true;
      editButton.setAttribute("aria-expanded", "true");
      updateForm();
      toggle.focus();
    });
    cancelEditButton.addEventListener("click", () => closeEditor());
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      if (!open) {
        closeOptions();
        return;
      }
      window.clearTimeout(closeOptionsTimer);
      options.hidden = false;
      requestAnimationFrame(() => options.classList.add("is-open"));
      toggle.setAttribute("aria-expanded", "true");
      options.querySelector(`[data-status-value="${selectedStatus}"]`).focus();
    });
    options.addEventListener("click", (event) => {
      const option = event.target.closest("[data-status-value]");
      if (option) selectStatus(option.dataset.statusValue);
    });
    options.addEventListener("keydown", (event) => {
      const choices = [...options.querySelectorAll("[role=option]")];
      const index = choices.indexOf(document.activeElement);
      let nextIndex = index;
      if (event.key === "ArrowDown") nextIndex = (index + 1) % choices.length;
      else if (event.key === "ArrowUp") nextIndex = (index - 1 + choices.length) % choices.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = choices.length - 1;
      else if (event.key === "Escape") { closeOptions(true); return; }
      else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choices[index]?.click();
        return;
      } else return;
      event.preventDefault();
      choices[nextIndex].focus();
    });
    followUpInput.addEventListener("input", () => updateForm());
    followUpInput.addEventListener("blur", () => updateForm(true));
    saveButton.addEventListener("click", () => {
      if (saveButton.disabled) {
        updateForm(true);
        return;
      }
      document.querySelector("#status-confirm-copy").textContent =
        `Status akan diperbarui menjadi “${statuses[selectedStatus].label}”. Pastikan informasi tindak lanjut sudah benar.`;
      confirmDialog.showModal();
      document.querySelector("[data-confirm-status]").focus();
    });
    document.querySelector("[data-cancel-status]").addEventListener("click", () => {
      confirmDialog.close();
      saveButton.focus();
    });
    document.querySelector("[data-confirm-status]").addEventListener("click", async (event) => {
      const info = followUpInput.value.trim();
      if (selectedStatus === record.status || !info) {
        confirmDialog.close();
        updateForm(true);
        return;
      }
      const confirmButton = event.currentTarget;
      confirmButton.disabled = true;
      try {
        const result = await apiRequest(`${api.adminAspirations}/${encodeURIComponent(record.id)}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: selectedStatus, info }),
        });
        const previousStatus = record.status;
        Object.assign(record, {
          status: result.status,
          followUpInfo: result.followUpInfo,
          updatedAt: result.updatedAt,
          processedAt: record.processedAt || (result.status !== "pending" ? result.updatedAt : null),
          completedAt: result.status === "complete" ? result.updatedAt : record.completedAt,
          statusHistory: [
            ...(record.statusHistory || []),
            { status: result.status, info: result.followUpInfo, updatedAt: result.updatedAt, adminName: model.adminName },
          ],
        });
        if (previousStatus === "complete" && result.status !== "complete") record.completedAt = null;
        model.updates = await apiRequest(api.adminUpdates);
        currentLabel.innerHTML = statusBadge(record.status);
        document.querySelector("[data-detail-status]").innerHTML = statusBadge(record.status);
        document.querySelector("[data-detail-card] [data-processed-at]").textContent = formatDate(record.processedAt);
        document.querySelector("[data-detail-card] [data-completed-at]").textContent = formatDate(record.completedAt);
        document.querySelector("[data-progress-copy]").textContent = record.followUpInfo;
        confirmDialog.close();
        closeEditor();
        showToast("Pembaruan status berhasil disimpan.", false);
      } catch (error) {
        confirmDialog.close();
        showToast(error.message || "Pembaruan status gagal disimpan.", true);
      } finally {
        confirmButton.disabled = false;
      }
    });
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".status-select-anchor") && !options.hidden) closeOptions();
    });
    updateForm();
  }

  function showToast(message, isError) {
    const toast = document.querySelector("[data-toast]");
    toast.classList.toggle("is-error", isError);
    toast.textContent = message;
    toast.hidden = false;
    window.setTimeout(() => { toast.hidden = true; }, 4500);
  }

  async function initialize() {
    try {
      model = await loadModel();
      setupHeader();
      setupNavigation();
      showReveals();
      if (page === "dashboard") {
        setupDashboardStats();
        setupFilters();
      }
      if (page === "history") setupFilters();
      if (page === "detail") setupDetail();
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        sessionStorage.removeItem("suara-ti-admin-session");
        window.location.replace("/login.html");
        return;
      }
      const toast = document.querySelector("[data-toast]");
      toast.classList.add("is-error");
      toast.textContent = error.message || "Data admin tidak dapat dimuat.";
      toast.hidden = false;
      const empty = document.querySelector("[data-empty-state]");
      if (empty) {
        empty.hidden = false;
        empty.querySelector("[data-empty-title]").textContent = "Dashboard tidak dapat dimuat";
        empty.querySelector("[data-empty-description]").textContent = error.message || "Silakan coba lagi.";
      }
      const card = document.querySelector("[data-detail-card]");
      if (card) card.innerHTML = `<p class="empty-state">${escapeHtml(error.message || "Detail tidak dapat dimuat.")}</p>`;
    }
  }
  initialize();
})();
