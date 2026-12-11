/* uani built-in frontend */
(() => {
  "use strict";

  const view = document.getElementById("view");
  const actionsEl = document.getElementById("topbar-actions");
  const toastStack = document.getElementById("toast-stack");
  const tokenDialog = document.getElementById("token-dialog");
  const tokenInput = document.getElementById("token-input");
  const modal = document.getElementById("modal");
  const loadingDialog = document.getElementById("loading-dialog");
  const noticeDialog = document.getElementById("notice-dialog");
  const loadingText = document.getElementById("loading-text");
  const modalBody = document.getElementById("modal-body");
  const imageDialog = document.getElementById("image-dialog");
  const imagePreview = document.getElementById("image-preview");
  const imageCaption = document.getElementById("image-caption");
  const sidebar = document.getElementById("sidebar");

  function setSidebarOpen(open) {
    sidebar.classList.toggle("open", !!open);
    document.body.classList.toggle("sidebar-open", !!open);
  }

  const state = {
    token: localStorage.getItem("uani_token") || "",
    route: "subscriptions",
    settingsFocusFiles: false,
    version: "uani",
    subscriptions: [],
    subscriptionFilter: ["all", "3", "1", "4", "2", "5", "cached"].includes(localStorage.getItem("uani_collect_type") || "")
      ? localStorage.getItem("uani_collect_type")
      : "all",
    subscriptionQuery: "",
    subscriptionLayout: localStorage.getItem("uani_collect_layout") === "grid" ? "grid" : "list",
    subscriptionSort: ["recent", "title", "episode", "downloaded"].includes(localStorage.getItem("uani_collect_sort") || "")
      ? localStorage.getItem("uani_collect_sort")
      : "recent",
    followSyncSource: "both",
    followSyncLoaded: false,
    mirrors: [],
    activeMirror: "",
    mcp: {},
    settingsTab: "bangumi",
    settingsSection: ["sync", "source", "history", "openlist", "files", "runtime", "data"].includes(localStorage.getItem("uani_settings_section") || "")
      ? localStorage.getItem("uani_settings_section")
      : "sync",
    source: { data_source: "", data_source_label: "", data_source_name: "", sites: [], download_delegate: "" },
    calendar: {},
    timeline: {
      days: [],
      day: "",
      season: "",
      seasonCache: {},
      sort: [1, 2, 3].includes(Number(localStorage.getItem("uani_timeline_sort"))) ? Number(localStorage.getItem("uani_timeline_sort")) : 3,
      filterAbandoned: localStorage.getItem("uani_timeline_filter_abandoned") === "1",
      filterWatched: localStorage.getItem("uani_timeline_filter_watched") === "1",
      filterOnlyWatching: localStorage.getItem("uani_timeline_filter_watching") === "1",
      visible: [],
      loading: false,
      error: "",
      refreshing: "",
      collectionsLoaded: false,
    },
    recommend: { tag: "", query: "", subjects: [], cache: {}, categoriesLoaded: false, exhausted: false, loadingMore: false, observer: null, searchOpen: false },
    search: {
      filter: { keyword: "", tags: [], sort: "heat", season: "", dateRange: null, rankRange: null, scoreRange: null, weekdays: [] },
      submitted: null,
      items: [],
      offset: 0,
      hasMore: false,
      loading: false,
      error: "",
      generation: 0,
      hideWatched: localStorage.getItem("uani_search_hide_watched") === "1",
      hideAbandoned: localStorage.getItem("uani_search_hide_abandoned") === "1",
      collectionsLoaded: false,
      observer: null,
    },
    files: { tab: "tasks", tasks: [], files: [], rules: [], catalog: [], catalogLoaded: false, settings: null, loaded: false, taskGroupOpen: {} },
    openlist: {
      status: null,
      statusLoaded: false,
      path: "/",
      entries: [],
      loading: false,
      loaded: false,
      error: "",
      page: 1,
      perPage: 200,
      total: 0,
      view: "browse",
      searchResults: null,
      searchKeyword: "",
      matches: {},
      matchPromises: {},
    },
    detail: { subjectId: 0, subject: null, local: null, name: "", tab: "overview", sections: {}, history: { items: [], loading: false, loaded: false, error: "" }, collectionType: 0, collectionLoaded: false, navItems: [], navIndex: -1 },
    watch: { name: "", loading: false, sources: [], selected: null, roads: [], error: "", downloadTasks: [], taskIds: {} },
    history: { items: [], loading: false, filter: "all", query: "", loaded: false, error: "", manage: false },
    player: null,
    playerContext: null,
    playerPending: false,
    detailDownload: { selected: new Set() },
    danmakuLayer: null,
    danmakuLoadedFor: "",
    danmakuSource: { step: 0, keyword: "", animes: [], anime: null, episodes: [] },
    playerComments: { episode: 0, loaded: false, ascending: false, items: [], info: null, episodes: null, picker: false, loading: false },
    episodeView: localStorage.getItem("uani_episode_view") === "grid" ? "grid" : "list",
    downloadPicker: { roadIndex: 0 },
    followUpdate: { mode: "kazumi", selected: new Set(), showAll: false },
    sourceDownload: { name: "", names: [], keyword: "", items: [], selected: new Set(), queued: new Set(), sourceLabel: "", loading: false, error: "", searched: false },
    image: { items: [], index: 0 },
    preloaded: [],
    timer: null,
  };

  let playerKeyHandler = null;
  let floatingMenu = null;
  let danmakuSourceDialog = null;
  let downloadPickerDialog = null;
  let detailDownloadDialog = null;
  let watchDialog = null;
  let watchBody = null;
  let detailEpisodesDialog = null;
  const episodeThumbCache = new Map();
  const episodeThumbPending = new Map();
  let episodeThumbQueue = Promise.resolve();
  let sourceDownloadDialog = null;
  let followUpdateDialog = null;
  let watchDownloadTimer = null;
  let cacheAllDanmakuRunning = false;
  let calendarEpisodesRunning = false;
  let calendarEpisodeState = {};
  let navLabelTimer = null;

  const routes = {
    subscriptions: { render: renderSubscriptions },
    calendar: { render: renderCalendar },
    timeline: { render: renderKazumiTimeline },
    recommend: { render: renderKazumiRecommend },
    openlist: { render: renderOpenListPage },
    search: { render: renderSearchPage },
    settings: { render: renderSettings },
  };

  // ---------- helpers ----------
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  // Encode a relative media path once. encodeURI leaves "#" and "?" untouched,
  // which breaks file names containing those characters, so encode per segment.
  const encodePathSegments = (value) => String(value == null ? "" : value).split("/").map((segment) => encodeURIComponent(segment)).join("/");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function toast(message, type = "info", duration = 3600) {
    const node = document.createElement("div");
    node.className = `toast ${type}`;
    node.textContent = message;
    toastStack.appendChild(node);
    setTimeout(() => { node.style.opacity = "0"; node.style.transform = "translateY(8px)"; node.style.transition = ".2s"; }, Math.max(1200, duration - 300));
    setTimeout(() => node.remove(), duration);
  }

  function formatSize(bytes) {
    bytes = Number(bytes || 0);
    if (bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${units[i]}`;
  }

  function formatTime(ts) {
    if (!ts) return "-";
    let value = Number(ts);
    if (!Number.isFinite(value) || value <= 0) return "-";
    if (value > 1e12) {
      // already milliseconds
    } else if (value > 1e10) {
      value *= 1;
    } else {
      value *= 1000;
    }
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function dayName(day) {
    if (!day || String(day).toLowerCase() === "unknown") return "未知";
    return { mon: "周一", tue: "周二", wed: "周三", thu: "周四", fri: "周五", sat: "周六", sun: "周日" }[String(day).toLowerCase()] || day;
  }

  function coverURL(value) {
    if (!value) return "";
    let raw = String(value).trim();
    if (!raw) return "";
    if (raw.startsWith("//")) raw = "https:" + raw;
    if (raw.startsWith("http")) return raw;
    return raw.startsWith("/") ? raw : `/${raw}`;
  }

  function proxyImageURL(value) {
    if (!value) return "";
    let raw = String(value).trim();
    if (!raw) return "";
    if (raw.startsWith("//")) raw = "https:" + raw;
    if (/^https?:\/\/lain\.bgm\.tv\//i.test(raw) || /^https?:\/\/api\.bgm\.tv\/v0\/(subjects|characters|persons)\/\d+\/image(?:\?.*)?$/i.test(raw)) {
      return `/api/image?url=${encodeURIComponent(raw)}`;
    }
    return "";
  }

  // Comment avatars and [img] attachments come from many hosts. Route remote
  // images through the backend proxy so they still load on networks where the
  // original host is slow or blocked, and keep the original URL as a fallback.
  function commentImageURL(value) {
    let raw = String(value == null ? "" : value).trim();
    if (!raw) return "";
    if (raw.startsWith("//")) raw = "https:" + raw;
    const bangumi = proxyImageURL(raw);
    if (bangumi) return bangumi;
    if (/^https?:\/\//i.test(raw)) return `/api/image?remote=1&url=${encodeURIComponent(raw)}`;
    if (raw.startsWith("/")) return raw;
    return "";
  }

  function localCoverURL(value) {
    if (!value) return "";
    let raw = String(value).trim();
    if (!/^https?:\/\//i.test(raw)) return "";
    raw = raw.replace(/\/+/g, "/").replace(/[:*?"<>|']/g, "").replace(/^\/+/, "");
    return `/covers/${raw}`;
  }

  function coverImgTag(url, alt = "", extraClass = "cover", extraAttrs = "", eager = false) {
    if (!url) return "";
    const raw = String(url).trim();
    const proxy = proxyImageURL(raw);
    const loading = eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
    // Prefer the built-in image proxy so Bangumi covers respect the configured
    // acceleration mode instead of hanging on a slow direct connection. The
    // proxy warms the /covers cache in the background, so a failed request
    // retries the local copy before falling back to the original URL.
    if (proxy && proxy !== raw) {
      const local = localCoverURL(raw);
      return `<img class="${esc(extraClass)}" ${loading} decoding="async" referrerpolicy="no-referrer" src="${esc(proxy)}" alt="${esc(alt)}" ${extraAttrs} data-fallback="${esc(raw)}" data-local="${esc(local)}" onerror="if(!this.dataset.localTried&&this.dataset.local){this.dataset.localTried=1;setTimeout(()=>{this.src=this.dataset.local},1200)}else if(!this.dataset.tried&&this.dataset.fallback){this.dataset.tried=1;setTimeout(()=>{this.src=this.dataset.fallback},300)}else{this.style.display='none'}" />`;
    }
    return `<img class="${esc(extraClass)}" ${loading} decoding="async" referrerpolicy="no-referrer" src="${esc(raw)}" alt="${esc(alt)}" ${extraAttrs} onerror="this.style.display='none'" />`;
  }

  const preloadedImages = new Set();

  function preloadImages(urls) {
    const list = (urls || []).map((value) => String(value || "").trim()).filter(Boolean).slice(0, 24);
    for (const url of list) {
      if (preloadedImages.has(url)) continue;
      preloadedImages.add(url);
      const image = new Image();
      image.decoding = "async";
      image.loading = "lazy";
      image.src = url;
      state.preloaded.push(image);
      if (state.preloaded.length > 80) state.preloaded.shift();
    }
  }

  function preloadCovers(items) {
    if (document.hidden) return;
    const urls = (items || [])
      .map((item) => {
        const cover = coverURL(item && item.cover);
        if (!cover) return "";
        if (cover.startsWith("/") && !cover.startsWith("/api/image")) return cover;
        return proxyImageURL(cover);
      })
      .filter(Boolean)
      .slice(0, 16);
    if (!urls.length) return;
    const run = () => preloadImages(urls);
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 800 });
    else setTimeout(run, 0);
  }

  function showNotice(title, text, type = "info", action = null) {
    const icon = document.getElementById("notice-icon");
    const titleNode = document.getElementById("notice-title");
    const textNode = document.getElementById("notice-text");
    const actions = noticeDialog ? noticeDialog.querySelector(".dialog-actions") : null;
    if (icon) { icon.textContent = type === "good" ? "✓" : type === "bad" ? "!" : type === "warn" ? "!" : "i"; icon.className = `notice-icon ${type}`; }
    if (titleNode) titleNode.textContent = title;
    if (textNode) textNode.textContent = text || "";
    if (actions) {
      actions.classList.remove("choice-actions");
      actions.innerHTML = action
        ? `<button class="btn ghost" type="button" id="notice-ok">关闭</button><button class="btn primary" type="button" data-action="${esc(action.action)}">${esc(action.label)}</button>`
        : `<button class="btn primary" id="notice-ok">知道了</button>`;
      const ok = document.getElementById("notice-ok");
      if (ok) ok.onclick = () => closeDialog(noticeDialog);
    }
    toast(`${title}${text ? "：" + text : ""}`, type === "info" ? "warn" : type, 5200);
    openDialog(noticeDialog);
    const ok = document.getElementById("notice-ok");
    if (ok) setTimeout(() => ok.focus(), 0);
  }

  function showChoice(title, text, choices) {
    const icon = document.getElementById("notice-icon");
    const titleNode = document.getElementById("notice-title");
    const textNode = document.getElementById("notice-text");
    const actions = noticeDialog ? noticeDialog.querySelector(".dialog-actions") : null;
    if (icon) { icon.textContent = "i"; icon.className = "notice-icon info"; }
    if (titleNode) titleNode.textContent = title;
    if (textNode) textNode.textContent = text || "";
    if (actions) {
      actions.classList.add("choice-actions");
      actions.innerHTML = choices.map((choice) => `<button class="btn ${choice.primary ? "primary" : "ghost"}" type="button" data-action="${esc(choice.action)}">${esc(choice.label)}</button>`).join("");
    }
    openDialog(noticeDialog);
  }

  function closeFloatingMenu() {
    if (floatingMenu) {
      floatingMenu.remove();
      floatingMenu = null;
    }
  }

  // Small Material-style popover used by 追番 sorting and collection status.
  function openFloatingMenu(anchor, items) {
    closeFloatingMenu();
    if (!anchor || !items || !items.length) return;
    const menu = document.createElement("div");
    menu.className = "popover-menu";
    menu.innerHTML = items.map((item, index) => `
      <button class="popover-item${item.active ? " active" : ""}${item.danger ? " danger" : ""}" type="button" data-menu-index="${index}">
        <span>${esc(item.label)}</span><span class="popover-check">${item.active ? "✓" : ""}</span>
      </button>`).join("");
    document.body.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth || 180;
    const height = menu.offsetHeight || 0;
    const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left));
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 6);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.addEventListener("click", (event) => {
      const node = event.target.closest("[data-menu-index]");
      if (!node) return;
      const item = items[Number(node.dataset.menuIndex)];
      closeFloatingMenu();
      if (item && typeof item.action === "function") item.action();
    });
    floatingMenu = menu;
  }

  document.addEventListener("click", (event) => {
    if (!floatingMenu) return;
    if (floatingMenu.contains(event.target)) return;
    if (event.target.closest("[data-action='subscription-sort'],[data-action='subscription-status'],[data-action='detail-collection-menu'],[data-action='detail-rating']")) return;
    closeFloatingMenu();
  }, true);
  window.addEventListener("resize", () => {
    closeFloatingMenu();
    if (state.route === "timeline") syncTimelineStickyTop();
    if (state.detail && document.getElementById("detail-inline-episodes")) scheduleInlineEpisodeSync();
  });
  window.addEventListener("scroll", closeFloatingMenu, true);

  let loadingTimer = null;
  let loadingCloseTimer = null;
  let loadingValue = 0;
  let loadingController = null;

  function renderLoadingProgress(value) {
    const bar = document.getElementById("loading-progress");
    const label = document.getElementById("loading-percent");
    if (bar) bar.style.width = `${value}%`;
    if (label) label.textContent = `${value}%`;
  }

  function showLoading(text = "加载中…") {
    if (loadingCloseTimer) { clearTimeout(loadingCloseTimer); loadingCloseTimer = null; }
    if (loadingTimer) { clearInterval(loadingTimer); loadingTimer = null; }
    if (loadingController) {
      try { loadingController.abort(); } catch (_) {}
    }
    loadingController = new AbortController();
    if (loadingText) loadingText.textContent = text;
    loadingValue = 4;
    renderLoadingProgress(loadingValue);
    openDialog(loadingDialog);
    loadingTimer = setInterval(() => {
      loadingValue = Math.min(90, loadingValue + Math.max(1, Math.round((90 - loadingValue) / 12)));
      renderLoadingProgress(loadingValue);
    }, 350);
  }

  function hideLoading() {
    if (loadingTimer) { clearInterval(loadingTimer); loadingTimer = null; }
    loadingController = null;
    loadingValue = 100;
    renderLoadingProgress(100);
    loadingCloseTimer = setTimeout(() => {
      loadingCloseTimer = null;
      closeDialog(loadingDialog);
    }, 180);
  }

  function cancelLoading() {
    if (loadingController) {
      try { loadingController.abort(); } catch (_) {}
      loadingController = null;
    }
    if (loadingTimer) { clearInterval(loadingTimer); loadingTimer = null; }
    if (loadingCloseTimer) { clearTimeout(loadingCloseTimer); loadingCloseTimer = null; }
    closeDialog(loadingDialog);
    toast("操作已取消", "warn");
  }

  if (loadingDialog) {
    loadingDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      cancelLoading();
    });
  }

  let detailScrollY = 0;
  let detailScrollLocked = false;
  let restoreDetailScrollOnClose = true;
  function lockDetailScroll(savedY) {
    if (detailScrollLocked) return;
    detailScrollY = typeof savedY === "number"
      ? savedY
      : (window.scrollY || document.documentElement.scrollTop || 0);
    document.body.classList.add("detail-scroll-lock");
    document.documentElement.classList.add("detail-scroll-lock");
    detailScrollLocked = true;
  }
  function unlockDetailScroll(restore = true) {
    if (!detailScrollLocked) return;
    document.body.classList.remove("detail-scroll-lock");
    document.documentElement.classList.remove("detail-scroll-lock");
    detailScrollLocked = false;
    if (!restore) return;
    const y = detailScrollY;
    // overflow:hidden clamps the document to the top; put the list back where
    // the user left it when they close the detail page.
    requestAnimationFrame(() => window.scrollTo(0, y));
  }
  function openDialog(dialog) {
    if (!dialog) return;
    if (dialog === modal && !modalBody.querySelector("#player-video")) stopVideoPlayback();
    if (dialog.open) return;
    try {
      // The detail page behaves like a routed page: open it non-modally so the
      // left navigation rail stays visible and clickable.
      const pageLike = dialog === modal && (dialog.classList.contains("detail-fullscreen") || dialog.classList.contains("player-immersive"));
      // Capture the list position before opening: the :has() scroll lock kicks
      // in as soon as the dialog gets [open], which resets the document to 0.
      const savedY = pageLike ? (window.scrollY || document.documentElement.scrollTop || 0) : 0;
      if (pageLike && typeof dialog.show === "function") dialog.show();
      else if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      // A non-modal dialog does not lock the document behind it, so lock it
      // explicitly: otherwise the page underneath still scrolls/swipes.
      if (pageLike) lockDetailScroll(savedY);
    } catch (_) {
      try { dialog.setAttribute("open", ""); } catch (e) {}
    }
  }
  function closeDialog(dialog) {
    if (dialog === modal) {
      const wasPage = dialog.classList.contains("detail-fullscreen") || dialog.classList.contains("player-immersive");
      stopVideoPlayback();
      modalBody.classList.remove("player-mode", "player-immersive");
      modal.classList.remove("player-mode", "player-immersive", "detail-fullscreen", "picker-mode");
      if (wasPage) unlockDetailScroll(restoreDetailScrollOnClose);
    }
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }

  async function api(path, { method = "GET", body, admin = false, signal, timeout = 0 } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (admin) {
      if (!state.token) {
        openTokenDialog();
        throw new Error("请先设置管理令牌");
      }
      headers.Authorization = `Bearer ${state.token}`;
    }
    const controller = new AbortController();
    let timer = null;
    let timedOut = false;
    let cancelled = false;
    const forwardAbort = (source) => {
      if (!source || typeof source.addEventListener !== "function") return;
      if (source.aborted) {
        cancelled = true;
        controller.abort();
        return;
      }
      source.addEventListener("abort", () => {
        cancelled = true;
        controller.abort();
      }, { once: true });
    };
    forwardAbort(signal);
    if (!signal && loadingController) forwardAbort(loadingController.signal);
    if (timeout > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeout);
    }
    let response;
    try {
      response = await fetch(path, { method, headers, signal: controller.signal, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (err) {
      if (err && err.name === "AbortError") {
        if (timedOut) throw new Error(timeout > 0 ? "请求超时，请检查网络或镜像设置" : "请求已取消");
        const abortError = new Error(cancelled ? "操作已取消" : "请求已取消");
        abortError.cancelled = true;
        throw abortError;
      }
      throw new Error(`网络错误：${err.message}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (response.status === 403 && admin) {
      openTokenDialog();
      throw new Error("管理令牌无效，请重新设置");
    }
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`;
      try {
        const payload = await response.json();
        message = payload.detail || payload.message || message;
      } catch (_) {}
      throw new Error(message);
    }
    if (response.status === 204) return {};
    return response.json();
  }

  function setActions(html) {
    actionsEl.innerHTML = html || "";
  }

  function loadingCards(count = 6) {
    return `<div class="grid card-grid">${Array.from({ length: count }, () => '<div class="skeleton" style="aspect-ratio:.7;height:auto"></div>').join("")}</div>`;
  }

  function emptyState(icon, text) {
    return `<div class="empty"><div class="big">${icon}</div><div>${esc(text)}</div></div>`;
  }

  const HISTORY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/></svg>';
  const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>';

  const MANAGE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>';

  const DELETE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';

  const OPENLIST_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 6 20h13a5 5 0 0 0 .35-9.96zM19 18H6a4 4 0 0 1-.33-7.98l1.06-.09.5-.93A5.5 5.5 0 0 1 12 6a5.49 5.49 0 0 1 5.36 4.28l.24 1.17 1.19.08A3 3 0 0 1 19 18z"/></svg>';

  function historyJumpButton(tabStyle = false) {
    const className = tabStyle ? "cat-tab cat-tab-icon" : "icon-btn history-jump";
    return `<button class="${className}" type="button" data-action="go-history" title="历史记录" aria-label="历史记录">${HISTORY_ICON}</button>`;
  }

  function openListJumpButton() {
    return `<button class="cat-tab cat-tab-icon" type="button" data-action="go-openlist-page" title="OpenList 网盘" aria-label="OpenList 网盘">${OPENLIST_ICON}</button>`;
  }

  // Hovering previous/next gives the background prefetch a head start.
  document.addEventListener("mouseover", (event) => {
    const target = event.target.closest("[data-action='detail-nav']");
    if (!target || target.disabled) return;
    const items = state.detail.navItems || [];
    const index = Number(state.detail.navIndex);
    const delta = Number(target.dataset.delta || 0);
    const item = items[index + delta];
    if (item && item.subjectId) prefetchDetailSubject(item.subjectId);
  });

  // Event delegation for dynamic [data-action] (works in the view and dialogs).
  document.addEventListener("click", async (event) => {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    event.preventDefault();
    try {
      await handleAction(target.dataset.action, target);
    } catch (err) {
      if (err && err.cancelled) return;
      toast(err.message || String(err), "bad");
    }
  });

  async function handleAction(action, target) {
    if (action.startsWith("player-collection-")) {
      const type = Number(action.slice("player-collection-".length));
      closeDialog(noticeDialog);
      await setPlayerCollection(type, document.querySelector(".heart-btn"));
      return;
    }
    switch (action) {
      case "refresh":
        closeDialog(modal);
        await renderRoute(true);
        break;
      case "toggle-recommend-search": {
        state.recommend.searchOpen = !state.recommend.searchOpen;
        const row = document.getElementById("recommend-search-row");
        const input = document.getElementById("recommend-search");
        if (row) row.hidden = !state.recommend.searchOpen;
        target.classList.toggle("is-active", state.recommend.searchOpen);
        target.setAttribute("aria-expanded", state.recommend.searchOpen ? "true" : "false");
        if (state.recommend.searchOpen && input) setTimeout(() => { try { input.focus(); } catch (_) {} }, 20);
        break;
      }
      case "go-history":
        openHistoryPage();
        break;
      case "calendar-catchup":
        await calendarCatchup();
        break;
      case "calendar-refresh-episodes":
        await calendarRefreshEpisodes();
        break;
      case "calendar-refresh-episode":
        await calendarRefreshEpisode(target.dataset.name || "");
        break;
      case "calendar-retry-failed":
        await calendarRetryFailedEpisodes();
        break;
      case "calendar-catchup-day":
        await calendarCatchup(target.dataset.names || "", "day");
        break;
      case "add-subscription":
        openAddDialog();
        break;
      case "update-all":
        openFollowUpdateDialog();
        break;
      case "follow-update-mode":
        setFollowUpdateMode(target.dataset.mode || "kazumi");
        break;
      case "follow-update-toggle-all":
        toggleFollowUpdateAll();
        break;
      case "follow-update-show-all":
        state.followUpdate.showAll = !state.followUpdate.showAll;
        renderFollowUpdateDialog();
        break;
      case "follow-update-cancel":
        closeFollowUpdateDialog();
        break;
      case "follow-update-confirm":
        await startFollowUpdate();
        break;
      case "cache-followed":
        await cacheFollowed();
        break;
      case "clear-detail-cache":
        await clearDetailCache();
        break;
      case "export-follows":
        chooseFollowExport();
        break;
      case "export-follows-json":
        closeDialog(noticeDialog);
        await exportFollows();
        break;
      case "export-follows-bundle":
        closeDialog(noticeDialog);
        await exportFollowsBundle();
        break;
      case "close-notice":
        closeDialog(noticeDialog);
        break;
      case "import-follows":
        importFollows();
        break;
      case "export-cache":
        await exportCache();
        break;
      case "import-cache":
        importCache();
        break;
      case "export-downloads":
        await exportDownloads();
        break;
      case "import-downloads":
        importDownloads();
        break;
      case "export-browse-cache":
        await exportBrowseCache();
        break;
      case "import-browse-cache":
        importBrowseCache();
        break;
      case "open-show":
        await openShow(target.dataset.id, target);
        break;
      case "open-local-watch":
        await openLocalWatch(target.dataset.id, target.dataset.name);
        break;
      case "open-image":
        openImageDialog(target.dataset.src, target.dataset.title, target.closest("[data-comment-gallery]"));
        break;
      case "comment-mask":
        target.classList.toggle("is-revealed");
        break;
      case "comment-replies-toggle": {
        const wrap = target.closest("[data-replies]");
        if (!wrap) break;
        const expanded = wrap.classList.toggle("is-expanded");
        const label = wrap.querySelector(".comment-replies-label");
        const extra = wrap.querySelectorAll(".comment-reply.is-extra").length;
        if (label) label.textContent = expanded ? "收起回复" : `展开其余 ${extra} 条回复`;
        break;
      }
      case "image-prev":
        stepImage(-1);
        break;
      case "image-next":
        stepImage(1);
        break;
      case "watch-online":
        await startWatchingOnline(target.dataset.name || (state.watch && state.watch.name) || (state.detail ? detailName() : ""));
        break;
      case "watch-close":
        closeWatchDialog();
        break;
      case "open-kazumi-subject": {
        const id = Number(target.dataset.id);
        const index = Number(target.dataset.cardIndex);
        let navItems = [];
        let navIndex = -1;
        if (state.route === "recommend" && Array.isArray(state.recommend.subjects)) {
          navItems = state.recommend.subjects.map((item) => ({
            subjectId: Number(item.id),
            name: item.name_cn || item.name || "",
            local: { name: item.name_cn || item.name || "", name_cn: item.name_cn, cover: item.cover || "", score: item.score, update_day: "" },
          }));
          navIndex = Number.isInteger(index) && index >= 0 ? index : navItems.findIndex((item) => item.subjectId === id);
        } else if (state.route === "search" && Array.isArray(state.search.items)) {
          const visible = filteredSearchItems(state.search.items);
          navItems = visible.map((item) => ({
            subjectId: Number(item.id),
            name: item.name_cn || item.name || "",
            local: { name: item.name_cn || item.name || "", name_cn: item.name_cn, cover: item.cover || "", score: item.score, update_day: "" },
          }));
          navIndex = Number.isInteger(index) && index >= 0 ? index : navItems.findIndex((item) => item.subjectId === id);
        } else if (state.route === "timeline" && (Array.isArray(state.timeline.visible) || Array.isArray(state.timeline.days))) {
          const list = Array.isArray(state.timeline.visible) && state.timeline.visible.length
            ? state.timeline.visible
            : (((state.timeline.days.find((item) => item.weekday === state.timeline.day) || state.timeline.days[0]) || {}).items || []);
          navItems = list.map((item) => ({
            subjectId: Number(item.id),
            name: item.name_cn || item.name || "",
            local: { name: item.name_cn || item.name || "", name_cn: item.name_cn, cover: item.cover || "", score: item.score, update_day: "" },
          }));
          navIndex = Number.isInteger(index) && index >= 0 ? index : navItems.findIndex((item) => item.subjectId === id);
        }
        const card = navIndex >= 0 ? navItems[navIndex] : null;
        await openSubjectDetail({
          subjectId: id,
          name: card ? card.name : "",
          local: card ? card.local : null,
          navItems,
          navIndex,
        });
        break;
      }
      case "open-calendar-item":
        await openCalendarCard(target);
        break;
      case "detail-tab":
        await switchDetailTab(target.dataset.tab);
        break;
      case "detail-summary-toggle": {
        const card = document.getElementById("detail-summary");
        if (!card) break;
        const collapsed = card.classList.toggle("collapsed");
        target.textContent = collapsed ? "显示更多" : "收起";
        break;
      }
      case "detail-tags-toggle": {
        const box = document.getElementById("detail-tags");
        if (!box) break;
        const expanded = box.classList.toggle("is-expanded");
        target.textContent = expanded ? "显示更少" : "显示更多";
        break;
      }
      case "detail-home":
        closeDialog(modal);
        navigate("#/subscriptions");
        break;
      case "detail-rating":
        openDetailRatingMenu(target);
        break;
      case "detail-episodes":
        await openDetailEpisodesDialog();
        break;
      case "detail-episodes-close":
        if (detailEpisodesDialog) closeDialog(detailEpisodesDialog);
        break;
      case "detail-episodes-prev":
        changeInlineEpisodePage(-1);
        break;
      case "detail-episodes-next":
        changeInlineEpisodePage(1);
        break;
      case "detail-download-picker":
        openDetailDownloadDialog();
        break;
      case "detail-download-close":
        closeDetailDownloadDialog();
        break;
      case "detail-download-confirm":
        await confirmDetailDownloadDialog();
        break;
      case "detail-episode-play":
        if (detailEpisodesDialog) closeDialog(detailEpisodesDialog);
        openDetailEpisode(target);
        break;
      case "detail-episode-online":
        if (detailEpisodesDialog) closeDialog(detailEpisodesDialog);
        toast("该集暂无本地资源，正在搜索在线来源…", "info", 3200);
        await startWatchingOnline(detailName());
        break;
      case "detail-nav":
        await navigateDetail(Number(target.dataset.delta || 0));
        break;
      case "detail-retry":
        state.detail.sections[target.dataset.tab] = null;
        await switchDetailTab(target.dataset.tab, true);
        break;
      case "detail-collection-menu":
        openDetailCollectionMenu(target);
        break;
      case "detail-aliases":
        openDetailAliasesMenu(target);
        break;
      case "set-collection":
        await setCollection(Number(target.dataset.type));
        break;
      case "link-bangumi-submit":
        await linkBangumi();
        break;
      case "open-related-subject":
        await openSubjectDetail({ subjectId: Number(target.dataset.id) });
        break;
      case "start-watching":
        await startWatching(target.dataset.name);
        break;
      case "source-download":
        openSourceDownloadDialog(target.dataset.name || detailName());
        break;
      case "source-download-close":
        if (sourceDownloadDialog) closeDialog(sourceDownloadDialog);
        break;
      case "source-download-search":
        await searchSourceDownloads();
        break;
      case "source-pick-all":
        selectAllSourceDownloads();
        break;
      case "source-download-one":
        await downloadSourceEpisode(Number(target.dataset.index), { notify: true });
        break;
      case "source-download-selected":
        await downloadSelectedSourceEpisodes();
        break;
      case "save-source":
        await saveDataSource(target.dataset.id || "");
        break;
      case "openlist-refresh":
        await loadOpenListDirectory(state.openlist.path, true, state.openlist.page);
        break;
      case "openlist-reload":
        await renderOpenListPage(true);
        break;
      case "openlist-open":
        await loadOpenListDirectory(target.dataset.path || "/", true, 1);
        break;
      case "openlist-play":
        playOpenListFile(target.dataset.path || "", target.dataset.name || "");
        break;
      case "openlist-search":
        await searchOpenList();
        break;
      case "openlist-search-clear":
        state.openlist.view = "browse";
        state.openlist.searchResults = null;
        state.openlist.searchKeyword = "";
        renderOpenListPage(true);
        break;
      case "openlist-prev":
        if (state.openlist.page > 1) await loadOpenListDirectory(state.openlist.path, false, state.openlist.page - 1);
        break;
      case "openlist-next":
        await loadOpenListDirectory(state.openlist.path, false, state.openlist.page + 1);
        break;
      case "openlist-settings":
      case "go-openlist-settings":
        state.settingsSection = "openlist";
        navigate("#/settings");
        break;
      case "go-openlist-page":
        navigate("#/openlist");
        break;
      case "go-subscriptions":
        navigate("#/subscriptions");
        break;
      case "save-openlist":
        await saveOpenListSettings();
        break;
      case "test-openlist":
        await testOpenListConnection();
        break;
      case "watch-source":
        await loadWatchChapters(Number(target.dataset.index));
        break;
      case "watch-episode":
        await downloadWatchEpisode(Number(target.dataset.road), Number(target.dataset.index));
        break;
      case "watch-download-all":
        await downloadWatchEpisodesBatch(Number(target.dataset.road), true);
        break;
      case "watch-download-selected":
        await downloadWatchEpisodesBatch(Number(target.dataset.road), false);
        break;
      case "player-download":
        if (state.playerContext && state.playerContext.kind !== "online") {
          await searchLocalDownloadSources();
        } else {
          openDownloadPicker(Number(target.dataset.road));
        }
        break;
      case "player-retry-download":
        await retryPlayerDownload(target.dataset.taskId);
        break;
      case "player-add-subscription":
        openPlayerCollectionMenu();
        break;
      case "download-picker-cancel":
        if (downloadPickerDialog) closeDialog(downloadPickerDialog);
        break;
      case "download-picker-confirm":
        await confirmDownloadPicker();
        break;
      case "episode-view": {
        state.episodeView = target.dataset.view === "grid" ? "grid" : "list";
        localStorage.setItem("uani_episode_view", state.episodeView);
        refreshPlayerEpisodePanel();
        break;
      }
      case "player-fit": {
        const video = document.getElementById("player-video");
        const fit = ["contain", "cover", "fill"].includes(target.dataset.fit) ? target.dataset.fit : "contain";
        if (video) video.style.objectFit = fit;
        savePlayerPrefs({ fit });
        const group = target.closest(".player-fit-group");
        if (group) $$("[data-action='player-fit']", group).forEach((node) => node.classList.toggle("active", node.dataset.fit === fit));
        break;
      }
      case "watch-select-road": {
        const road = Number(target.dataset.road);
        const checked = !!target.checked;
        if (!watchBody) break;
        $$(".watch-episode-check", watchBody).forEach((box) => {
          if (Number(box.dataset.road) === road && !box.disabled) box.checked = checked;
        });
        break;
      }
      case "watch-play":
        await playWatchEpisode(Number(target.dataset.road), Number(target.dataset.index));
        break;
      case "watch-alias":
        await startWatchingOnline(target.dataset.name);
        break;
      case "alias-add":
        await addCustomAlias();
        break;
      case "alias-remove":
        await removeCustomAlias(target.dataset.alias);
        break;
      case "watch-back":
        state.watch.selected = null;
        state.watch.roads = [];
        state.watch.showAllRoads = false;
        state.watch.auto = false;
        renderWatch();
        break;
      case "local-watch-back":
        if (state.detail && (state.detail.subjectId || state.detail.name || state.detail.local)) renderDetail();
        else closeDialog(modal);
        break;
      case "player-back":
        stopVideoPlayback();
        modalBody.classList.remove("player-mode", "player-immersive");
        modal.classList.remove("player-mode", "player-immersive", "picker-mode");
        if (state.playerContext && state.playerContext.kind === "online") {
          state.playerContext = null;
          // Returning from the player goes straight back to the detail page;
          // do not reopen the source picker automatically.
          if (state.detail) {
            if (!modal.open) openDialog(modal);
            modal.classList.add("detail-fullscreen");
            renderDetail();
          } else {
            closeDialog(modal);
          }
        } else if (state.playerContext && state.playerContext.kind === "files") {
          state.playerContext = null;
          closeDialog(modal);
        } else if (state.playerContext && state.playerContext.kind === "openlist") {
          state.playerContext = null;
          closeDialog(modal);
        } else if (state.playerContext && state.playerContext.kind === "local" && state.detail) {
          state.playerContext = null;
          if (!modal.open && !modal.hasAttribute("open")) openDialog(modal);
          modal.classList.add("detail-fullscreen");
          renderDetail();
        } else if (state.playerContext && state.detail && state.detail.local) renderLocalWatch();
        else closeDialog(modal);
        break;
      case "player-online-episode":
        await playWatchEpisode(Number(target.dataset.road), Number(target.dataset.index));
        break;
      case "player-online-road":
        await playWatchEpisode(Number(target.dataset.road), Number(target.dataset.episode));
        break;
      case "player-online-source":
        await switchWatchSource(Number(target.dataset.index), { episodeIndex: Number(target.dataset.episode) });
        break;
      case "player-tab": {
        const panel = target.closest(".player-panel");
        if (!panel) break;
        const tab = target.dataset.tab || "episodes";
        $$(".player-tab", panel).forEach((node) => {
          const active = node.dataset.tab === tab;
          node.classList.toggle("is-active", active);
          node.setAttribute("aria-selected", String(active));
        });
        $$(".player-tab-panel", panel).forEach((node) => node.classList.toggle("hidden", node.dataset.panel !== tab));
        if (tab === "comments") await ensurePlayerComments();
        break;
      }
      case "danmaku-toggle": {
        const layer = state.danmakuLayer;
        if (!layer) break;
        const enabled = !layer.config.enabled;
        layer.setConfig({ enabled });
        target.classList.toggle("on", enabled);
        target.setAttribute("aria-pressed", String(enabled));
        break;
      }
      case "danmaku-reload":
        await loadPlayerDanmaku(state.playerContext, true);
        break;
      case "danmaku-source":
        openDanmakuSourceDialog();
        break;
      case "danmaku-source-close":
        if (danmakuSourceDialog) closeDialog(danmakuSourceDialog);
        break;
      case "danmaku-source-search":
        await searchDanmakuSource();
        break;
      case "danmaku-source-anime":
        await loadDanmakuSourceEpisodes(target.dataset.id, target.dataset.title);
        break;
      case "danmaku-source-episode":
        await applyDanmakuSourceEpisode(target.dataset.id, target.dataset.title);
        break;
      case "danmaku-source-back": {
        const data = state.danmakuSource;
        data.step = Math.max(0, (Number(data.step) || 0) - 1);
        renderDanmakuSourceDialog();
        break;
      }
      case "comment-sort":
        state.playerComments.ascending = !state.playerComments.ascending;
        renderPlayerComments();
        break;
      case "comment-episode-picker":
        await toggleCommentEpisodePicker();
        break;
      case "comment-episode":
        await selectCommentEpisode(Number(target.dataset.episode));
        break;
      case "comment-refresh":
        await ensurePlayerComments(true);
        break;
      case "player-prev":
        await stepPlayer(-1);
        break;
      case "player-next":
        await stepPlayer(1);
        break;
      case "player-locate": {
        const row = modalBody.querySelector(".ep-row.is-current, .player-ep-row.is-current, .episode-item.is-current, .ep-tile.is-current");
        if (row) row.scrollIntoView({ behavior: "smooth", block: "center" });
        else toast("还没有开始播放", "warn");
        break;
      }
      case "player-fullscreen":
        await togglePlayerFullscreen();
        break;
      case "player-pip":
        await togglePictureInPicture(document.getElementById("player-video"));
        break;
      case "player-reload": {
        const context = state.playerContext;
        if (!context) break;
        if (context.kind === "online") {
          await playWatchEpisode(Number(context.roadIndex) || 0, Number(context.episodeIndex) || 0);
        } else if (typeof state.playerReload === "function") {
          state.playerReload();
        }
        break;
      }
      case "detail-back":
        cancelDetailLoad();
        closeDialog(modal);
        break;
      case "watch-show-all-roads":
        state.watch.showAllRoads = true;
        renderWatch();
        break;
      case "add-kazumi-subject":
        await addKazumiSubject(target.dataset.id, target);
        break;
      case "timeline-day":
        state.timeline.day = target.dataset.day || "";
        renderTimelineContent();
        break;
      case "timeline-season-picker":
        openTimelineSeasonPicker();
        break;
      case "timeline-season":
        await selectTimelineSeason(target.dataset.season || "");
        break;
      case "timeline-options":
        openTimelineOptions();
        break;
      case "timeline-sort": {
        const value = Number(target.dataset.sort) || 3;
        state.timeline.sort = value;
        localStorage.setItem("uani_timeline_sort", String(value));
        $$("#modal [data-action='timeline-sort']").forEach((chip) => {
          const active = Number(chip.dataset.sort) === value;
          chip.classList.toggle("active", active);
          chip.textContent = `${active ? "✓ " : ""}${chip.dataset.label || ""}`;
        });
        renderTimelineContent();
        break;
      }
      case "timeline-filter": {
        const key = target.dataset.key || "";
        if (!["filterAbandoned", "filterWatched", "filterOnlyWatching"].includes(key)) break;
        state.timeline[key] = !state.timeline[key];
        localStorage.setItem(`uani_timeline_${key === "filterAbandoned" ? "filter_abandoned" : key === "filterWatched" ? "filter_watched" : "filter_watching"}`, state.timeline[key] ? "1" : "0");
        target.classList.toggle("on", state.timeline[key]);
        target.setAttribute("aria-pressed", String(state.timeline[key]));
        renderTimelineContent();
        break;
      }
      case "timeline-clear-filters":
        state.timeline.filterAbandoned = false;
        state.timeline.filterWatched = false;
        state.timeline.filterOnlyWatching = false;
        localStorage.setItem("uani_timeline_filter_abandoned", "0");
        localStorage.setItem("uani_timeline_filter_watched", "0");
        localStorage.setItem("uani_timeline_filter_watching", "0");
        renderTimelineContent();
        break;
      case "search-tag":
        searchByTag(target.dataset.tag || "");
        break;
      case "search-filter":
        openSearchFilterDialog();
        break;
      case "search-sort":
        openSearchSortMenu(target);
        break;
      case "search-more":
        await loadSearchPage(false);
        break;
      case "search-retry":
        await loadSearchPage(false);
        break;
      case "search-show-all":
        state.search.hideWatched = false;
        state.search.hideAbandoned = false;
        try {
          localStorage.setItem("uani_search_hide_watched", "0");
          localStorage.setItem("uani_search_hide_abandoned", "0");
        } catch (_) {}
        renderSearchResults();
        break;
      case "search-history-run": {
        const keyword = target.dataset.keyword || "";
        const input = document.getElementById("search-input");
        const form = document.getElementById("search-form");
        if (input) input.value = keyword;
        syncSearchClearButton();
        if (form && typeof form.requestSubmit === "function") form.requestSubmit();
        break;
      }
      case "search-history-fill": {
        const input = document.getElementById("search-input");
        if (input) {
          input.value = target.dataset.keyword || "";
          syncSearchClearButton();
          input.focus();
        }
        break;
      }
      case "search-history-clear":
        saveSearchHistory([]);
        renderSearchIdle();
        break;
      case "recommend-picker":
        openRecommendPicker();
        break;
      case "recommend-tag":
        closeDialog(modal);
        state.recommend.tag = target.dataset.tag || "";
        state.recommend.exhausted = false;
        await loadRecommendations(state.recommend.query || "", false);
        break;
      case "recommend-more":
        await loadMoreRecommendations();
        break;
      case "delete-show":
        await deleteShow(target.dataset.name);
        break;
      case "play-episode":
        openDetailEpisode(target);
        break;
      case "player-episode": {
        const context = { ...(state.playerContext || {}), current: formatEpisodeNumber(target.dataset.episode || ""), currentPath: target.dataset.path || "" };
        const entry = (context.episodes || []).find((item) => String(item.path) === String(context.currentPath));
        context.episode = Number(target.dataset.episode) || (entry && entry.number) || 0;
        context.danmakuCached = !!(entry && entry.danmaku_cached);
        context.danmakuCount = Number(entry && entry.danmaku_count) || 0;
        openPlayer(target.dataset.path, target.dataset.title, false, context);
        break;
      }
      case "play-local-player":
        await playLocalFile(target.dataset.path);
        break;
      case "player-open-window":
        pauseVideoPlayback();
        window.open(target.dataset.src, "_blank", "noopener,noreferrer");
        break;
      case "kazumi-install":
        await installRule(target.dataset.name);
        break;
      case "kazumi-remove":
        await removeRule(target.dataset.name);
        break;
      case "kazumi-update":
        await updateRules(target.dataset.name || "");
        break;
      case "kazumi-rule-file":
        await openRuleFile(target.dataset.name);
        break;
      case "kazumi-save-settings":
        await saveKazumiSettings();
        break;
      case "kazumi-save-download-settings":
        await saveKazumiDownloadSettings();
        break;
      case "files-tab":
        state.files.tab = target.dataset.tab;
        if (state.files.tab === "catalog" && !state.files.catalogLoaded) await loadRuleCatalog();
        renderFilesContent();
        break;
      case "go-files-tasks":
        // Close both the notification and the "开始观看" card so the Files
        // section is actually visible after jumping to the download queue.
        closeDialog(noticeDialog);
        closeDialog(modal);
        state.files.tab = "tasks";
        state.settingsFocusFiles = true;
        state.settingsSection = "files";
        if (state.route === "settings") await renderSettings();
        else navigate("#/settings");
        break;
      case "subscription-filter":
        state.subscriptionFilter = target.dataset.type || "all";
        localStorage.setItem("uani_collect_type", state.subscriptionFilter);
        updateSubscriptionFilterUI();
        break;
      case "sync-follows":
        await syncFollows();
        break;
      case "history-sync":
        showLoading("正在同步观看历史…");
        try {
          await loadHistory("1");
        } finally {
          hideLoading();
        }
        break;
      case "history-refresh":
        await loadHistory("");
        break;
      case "history-manage":
        state.history.manage = !state.history.manage;
        updateHistoryManageUI();
        renderHistoryBody();
        break;
      case "history-clear":
        await clearHistory();
        break;
      case "history-filter":
        state.history.filter = target.dataset.filter || "all";
        renderHistoryBody();
        break;
      case "history-play":
        await resumeHistory(decodeURIComponent(target.dataset.key || ""));
        break;
      case "history-delete":
        await deleteHistoryItem(decodeURIComponent(target.dataset.key || ""));
        break;
      case "history-detail": {
        const id = Number(target.dataset.id || 0);
        if (!id) break;
        await openSubjectDetail({ subjectId: id });
        break;
      }
      case "subscription-layout": {
        const layout = target.dataset.layout === "grid" ? "grid" : "list";
        state.subscriptionLayout = layout;
        localStorage.setItem("uani_collect_layout", layout);
        $$("#view [data-action='subscription-layout']").forEach((node) => {
          node.classList.toggle("active", node.dataset.layout === layout);
        });
        renderSubscriptionBody();
        break;
      }
      case "subscription-sort": {
        const current = state.subscriptionSort || "recent";
        openFloatingMenu(target, subscriptionSorts.map(([value, label]) => ({
          label,
          active: value === current,
          action: () => {
            state.subscriptionSort = value;
            localStorage.setItem("uani_collect_sort", value);
            const button = document.querySelector("#view [data-action='subscription-sort']");
            if (button) button.textContent = `${label} ▾`;
            renderSubscriptionBody();
          },
        })));
        break;
      }
      case "subscription-status": {
        const subjectId = Number(target.dataset.subject || 0);
        if (!subjectId) {
          toast("该追番没有关联 Bangumi 条目", "warn");
          break;
        }
        const current = Number(target.dataset.type || 3);
        openFloatingMenu(target, collectionTypes.map(([value, label]) => ({
          label,
          active: value === current,
          action: () => changeSubscriptionStatus(subjectId, value),
        })));
        break;
      }
      case "cancel-task":
        await cancelTask(target.dataset.id);
        break;
      case "retry-task":
        await retryTask(target.dataset.id);
        break;
      case "delete-task":
        await deleteTask(target.dataset.id);
        break;
      case "retry-failed-tasks":
        await retryFailedTasks();
        break;
      case "delete-failed-tasks":
        await deleteFailedTasks();
        break;
      case "kazumi-browse-refresh":
        await refreshKazumiBrowseCache();
        break;
      case "kazumi-browse-clear":
        await clearKazumiBrowseCacheAction();
        break;
      case "play-file":
        // openPlayer() encodes each path segment exactly once. Passing an
        // already encoded path here double-encodes Chinese folder names and
        // makes every downloaded episode return 404.
        playKazumiFile(target.dataset.path, target.dataset.name, target.dataset.episode);
        break;
      case "delete-file":
        await deleteFile(target.dataset.path);
        break;
      case "cache-file-danmaku":
        await cacheFileDanmaku(target.dataset.path, target.dataset.name, Number(target.dataset.episode) || 0, Number(target.dataset.subject) || 0);
        break;
      case "cache-all-danmaku":
        await cacheAllFileDanmaku();
        break;
      case "danmaku-cache":
        await cacheCurrentDanmaku();
        break;
      case "save-rule-file":
        await saveRuleFile();
        break;
      case "bangumi-sync-run":
        await runBangumiSync();
        break;
      case "bangumi-logout":
        await bangumiLogout();
        break;
      case "save-bangumi":
        await saveBangumiSettings();
        break;
      case "save-webdav":
        await saveWebDAV();
        break;
      case "webdav-sync":
        await syncWebDAV();
        break;
      case "add-bangumi-mirror":
        await addBangumiMirror();
        break;
      case "remove-bangumi-mirror":
        await removeBangumiMirror(target.dataset.url);
        break;
      case "test-bangumi-mirror":
        await testBangumiMirror(target.dataset.url);
        break;
      case "use-bangumi-mirror":
        await setActiveBangumiMirror(target.dataset.url);
        break;
      case "use-bangumi-origin":
        await addBangumiMirror("https://api.bgm.tv");
        break;
      case "open-token":
        openTokenDialog();
        break;
      case "settings-tab":
        setSettingsTab(target.dataset.tab);
        break;
      case "settings-section":
        setSettingsSection(target.dataset.section);
        if (state.settingsSection === "files" && !state.files.loaded) renderSettingsFilesSection();
        break;
      case "upgrade-self":
        await upgradeSelf();
        break;
      case "check-upgrade":
        await checkUpgrade();
        break;
      case "sync-source":
        await syncUpgradeSource();
        break;
      case "toggle-mcp":
        await toggleMCP();
        break;
      case "cancel-loading":
        cancelLoading();
        break;
      default:
        break;
    }
  }

  // ---------- routing ----------
  function currentRoute() {
    let raw = (location.hash || "").replace(/^#\/?/, "");
    if (raw === "history") {
      // Watch history now lives inside Settings. Keep old links working.
      state.settingsSection = "history";
      try { history.replaceState(null, "", "#/settings"); } catch (_) { location.hash = "#/settings"; }
      raw = "settings";
    }
    if (raw === "kazumi" || raw === "files") {
      // Kazumi Files is now part of Settings. Keep old links working.
      if (raw === "kazumi") state.files.tab = "tasks";
      state.settingsFocusFiles = true;
      state.settingsSection = "files";
      try { history.replaceState(null, "", "#/settings"); } catch (_) { location.hash = "#/settings"; }
      raw = "settings";
    }
    return routes[raw] ? raw : "subscriptions";
  }

  async function renderRoute(force = false) {
    // Leaving the detail page or player through the nav rail closes it first.
    if (modal.open && (modal.classList.contains("detail-fullscreen") || modal.classList.contains("player-mode"))) {
      restoreDetailScrollOnClose = false;
      closeDialog(modal);
      restoreDetailScrollOnClose = true;
    }
    state.route = currentRoute();
    view.classList.toggle("view-flush", state.route === "recommend" || state.route === "timeline");
    if (state.route !== "settings") state.history.manage = false;
    const route = routes[state.route];
    const leadEl = document.getElementById("topbar-lead");
    if (leadEl) leadEl.innerHTML = "";
    const routeTitles = { subscriptions: "追番", calendar: "放送日历" };
    if (leadEl && routeTitles[state.route]) {
      leadEl.innerHTML = `<h1 class="topbar-route-title">${esc(routeTitles[state.route])}</h1>`;
    }
    setActions("");
    $$(".nav-item, .nav-search").forEach((item) => item.classList.toggle("active", item.dataset.route === state.route || (state.route === "openlist" && item.dataset.route === "subscriptions")));
    sidebar.classList.remove("open");
    document.body.classList.remove("sidebar-open");
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    if (state.recommend.observer) {
      try { state.recommend.observer.disconnect(); } catch (_) {}
      state.recommend.observer = null;
    }
    if (state.search.observer) {
      try { state.search.observer.disconnect(); } catch (_) {}
      state.search.observer = null;
    }
    view.classList.remove("route-switching");
    // Yield so navigation highlight updates paint before rendering.
    if (!force) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    try {
      await route.render(force);
    } catch (err) {
      const message = err.message || String(err);
      view.innerHTML = emptyState("!", message) + (message.includes("令牌") ? `<div style="text-align:center;margin-top:-24px;padding-bottom:40px"><button class="btn primary" data-action="open-token">设置管理令牌</button></div>` : "");
    }
  }

  function navigate(hash) {
    location.hash = hash;
  }

  // ---------- subscriptions ----------
  const followStatuses = [
    ["all", "全部"],
    ["3", "在看"],
    ["1", "想看"],
    ["4", "搁置"],
    ["2", "看过"],
    ["5", "抛弃"],
  ];
  const collectTabs = [...followStatuses, ["cached", "已缓存"]];
  const subscriptionSorts = [
    ["recent", "最近更新"],
    ["title", "番剧名称"],
    ["episode", "集数进度"],
    ["downloaded", "已缓存集数"],
  ];

  function followSyncSourceLabel(source) {
    return source === "webdav" ? "WebDAV" : source === "bangumi" ? "Bangumi" : "WebDAV + Bangumi";
  }

  function followSyncSourceIncludes(source, backend) {
    return source === "both" || source === backend;
  }

  // Load the saved 追番 sync backend once per page session. The select stays
  // usable with the default "both" if the admin token is missing or the API is
  // unavailable.
  async function ensureFollowSyncSource() {
    if (state.followSyncLoaded || !state.token) return;
    state.followSyncLoaded = true;
    try {
      const payload = await api("/api/admin/sync/follows", { admin: true, timeout: 8000 });
      if (payload && ["both", "webdav", "bangumi"].includes(payload.source)) state.followSyncSource = payload.source;
    } catch (_) {
      // Keep the default source and do not retry on every background refresh;
      // the user can still pick a source from the select.
    }
  }

  function bindFollowSyncSource() {
    const select = document.getElementById("follow-sync-source");
    if (!select) return;
    select.value = state.followSyncSource;
    select.addEventListener("change", async () => {
      const source = select.value;
      const previous = state.followSyncSource;
      state.followSyncSource = source;
      try {
        await api("/api/admin/sync/follows", { method: "PATCH", body: { source }, admin: true });
        toast(`追番同步来源已切换为 ${followSyncSourceLabel(source)}`, "good");
      } catch (err) {
        state.followSyncSource = previous;
        select.value = previous;
        toast(`保存追番同步来源失败：${err.message || String(err)}`, "warn", 5200);
      }
    });
  }

  async function renderSubscriptions(force = false) {
    await ensureFollowSyncSource();
    setActions(`
      <button class="btn" data-action="refresh">刷新</button>
      <label class="follow-sync-source" title="选择追番同步使用 WebDAV、Bangumi 或两者">
        <span>来源</span>
        <select id="follow-sync-source" aria-label="追番同步来源">
          <option value="both" ${state.followSyncSource === "both" ? "selected" : ""}>WebDAV + Bangumi</option>
          <option value="webdav" ${state.followSyncSource === "webdav" ? "selected" : ""}>WebDAV</option>
          <option value="bangumi" ${state.followSyncSource === "bangumi" ? "selected" : ""}>Bangumi</option>
        </select>
      </label>
      <button class="btn" data-action="sync-follows" title="同步 ${followSyncSourceLabel(state.followSyncSource)} 追番数据">同步</button>
      <button class="btn" data-action="cache-followed">更新追番信息</button>
      <button class="btn" data-action="export-follows">导出追番</button>
      <button class="btn" data-action="import-follows">导入追番</button>
      <button class="btn" data-action="export-downloads">导出下载库</button>
      <button class="btn" data-action="import-downloads">导入下载库</button>
      <button class="btn" data-action="update-all">追更下载</button>
      <button class="btn primary" data-action="add-subscription">添加订阅</button>
    `);
    bindFollowSyncSource();
    const hasCache = state.subscriptions.length > 0;
    if (hasCache) renderSubscriptionList();
    if (!hasCache || force) {
      if (!hasCache) {
        view.innerHTML = `<div class="collect-page">
          <div class="skeleton" style="height:42px;margin:4px 0 14px"></div>
          <div class="skeleton" style="height:42px;margin-bottom:18px;max-width:520px"></div>
          ${loadingCards(8)}
        </div>`;
      }
      const payload = await api(force ? "/api/index/index?refresh=1" : "/api/index/index");
      if (state.route !== "subscriptions") return;
      state.version = payload.version || state.version;
      document.getElementById("app-version").textContent = `uani ${state.version}`;
      state.subscriptions = Array.isArray(payload.data) ? payload.data : [];
      preloadCovers(state.subscriptions);
      renderSubscriptionList();
      return;
    }
    // Refresh in background so switching to this page is instant.
    api("/api/index/index").then((payload) => {
      if (state.route !== "subscriptions") return;
      state.version = payload.version || state.version;
      document.getElementById("app-version").textContent = `uani ${state.version}`;
      const next = Array.isArray(payload.data) ? payload.data : [];
      const same = JSON.stringify(next.map((x) => [x.id, x.bangumi_name, x.episode, x.status, x.downloaded, x.downloaded_count, x.collection_type, x.cover, x.updated_time, x.recent_time, x.airing, x.completed, x.total_episodes, x.aired_episodes])) === JSON.stringify(state.subscriptions.map((x) => [x.id, x.bangumi_name, x.episode, x.status, x.downloaded, x.downloaded_count, x.collection_type, x.cover, x.updated_time, x.recent_time, x.airing, x.completed, x.total_episodes, x.aired_episodes]));
      state.subscriptions = next;
      if (!same) renderSubscriptionList();
    }).catch(() => {});
  }

  function subscriptionSortLabel(value) {
    return (subscriptionSorts.find(([key]) => key === value) || [value, value])[1];
  }

  function subscriptionCollectedCount(item) {
    const source = [
      ...(Array.isArray(item.kazumi_episodes) ? item.kazumi_episodes : []),
      ...Object.keys(item.player || {}),
    ];
    return new Set(source.map(Number).filter((value) => value > 0)).size;
  }

  // Progress shown on the card cover while a subscription is still airing.
  // The air-date estimate is capped by the total episode count and by the
  // highest actually recorded episode, which fixes stale values such as
  // "连载至 168" for a show that only has a dozen episodes.
  function subscriptionRecentTime(item) {
    return Number(item && item.recent_time) || Number(item && item.updated_time) || 0;
  }

  function subscriptionAiringProgress(item) {
    // Every subscription that has not finished airing should show the same
    // progress badge. It must not depend on the show being in the current
    // season's 时间表, otherwise long-running or off-season shows silently lose
    // their "更新中" progress. Script entries expose no completed flag, so they
    // stay unchanged.
    if (!item || item.completed !== false || Number(item.collection_type || 3) === 2) return null;
    const total = Number(item.total_episodes) || 0;
    const recorded = Math.max(
      Number(item.episode) || 0,
      ...(Array.isArray(item.episodes) ? item.episodes.map((episode) => Number(episode) || 0) : []),
      ...(Array.isArray(item.kazumi_episodes) ? item.kazumi_episodes.map((episode) => Number(episode) || 0) : []),
      ...Object.keys(item.player || {}).map((episode) => Number(episode) || 0),
    );
    let aired = Number(item.aired_episodes) || 0;
    if (aired <= 0) aired = recorded > 0 ? recorded : (total > 0 ? estimateAiredEpisodes(item.air_date, total) : 0);
    if (aired > 0) aired = Math.max(aired, recorded);
    if (total > 0) aired = Math.min(total, Math.max(0, aired));
    return { aired, total };
  }

  function subscriptionUpdateDay(item) {
    const day = item && item.update_day ? dayName(item.update_day) : "";
    return day && day !== "未知" ? day : "";
  }

  function subscriptionProgressLabel(progress, item) {
    if (!progress) return "";
    let text = "更新中";
    if (progress.total > 0) text = `更新中 ${progress.aired}/${progress.total} 话`;
    else if (progress.aired > 0) text = `更新至 ${progress.aired} 话`;
    const day = subscriptionUpdateDay(item);
    return day ? `${text} · ${day}` : text;
  }

  function subscriptionStatusLabel(item) {
    const type = Number(item.collection_type || 3);
    return (collectionTypes.find(([value]) => value === type) || [3, "在看"])[1];
  }

  function renderSubscriptionList() {
    preloadCovers(state.subscriptions);
    const filter = state.subscriptionFilter || "all";
    const layout = state.subscriptionLayout || "list";
    view.innerHTML = `
      <div class="collect-page">
        <div class="collect-head">
          <div class="cat-tabs" role="tablist">
            ${collectTabs.map(([value, label]) => `<button class="cat-tab ${filter === value ? "is-active" : ""}" type="button" role="tab" aria-selected="${filter === value}" data-action="subscription-filter" data-type="${value}">${label}</button>`).join("")}
            ${openListJumpButton()}
            ${historyJumpButton(true)}
          </div>
          <div class="collect-count" id="collect-count"></div>
        </div>
        <div class="collect-controls">
          <div class="searchbox collect-search"><input id="subscription-search" type="search" placeholder="搜索追番、别名…" value="${esc(state.subscriptionQuery || "")}" /></div>
          <button class="btn small collect-sort" type="button" data-action="subscription-sort">${esc(subscriptionSortLabel(state.subscriptionSort))} ▾</button>
          <div class="seg-toggle" role="group" aria-label="布局">
            <button class="seg-btn ${layout === "grid" ? "active" : ""}" type="button" data-action="subscription-layout" data-layout="grid" aria-label="卡片视图" title="卡片视图">▦</button>
            <button class="seg-btn ${layout === "list" ? "active" : ""}" type="button" data-action="subscription-layout" data-layout="list" aria-label="列表视图" title="列表视图">☰</button>
          </div>
        </div>
        <div id="subscription-cards"></div>
      </div>
    `;
    const input = document.getElementById("subscription-search");
    if (input) {
      let searchTimer = null;
      const apply = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          state.subscriptionQuery = input.value;
          renderSubscriptionBody();
        }, 120);
      };
      input.addEventListener("input", apply);
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        clearTimeout(searchTimer);
        state.subscriptionQuery = input.value;
        renderSubscriptionBody();
      });
    }
    renderSubscriptionBody();
  }

  function subscriptionEmptyText() {
    const filter = state.subscriptionFilter || "all";
    if (state.subscriptionQuery) return filter === "all" ? "没有找到匹配的追番" : "当前分类没有匹配的番剧";
    if (filter === "cached") return "还没有已缓存的番剧";
    if (filter === "all") return "还没有收藏的番剧";
    const label = (collectTabs.find(([value]) => value === filter) || [filter, ""])[1];
    return `还没有${label}的番剧`;
  }

  function renderGridChunked(grid, items, renderItem, isAlive = () => true) {
    if (!grid) return;
    const total = items.length;
    let index = 0;
    const chunk = 18;
    const token = String((Number(grid.dataset.renderToken) || 0) + 1);
    grid.dataset.renderToken = token;
    const step = () => {
      if (grid.dataset.renderToken !== token || !isAlive() || !grid.isConnected) return;
      const end = Math.min(index + chunk, total);
      let html = "";
      for (; index < end; index++) html += renderItem(items[index], index);
      grid.insertAdjacentHTML("beforeend", html);
      if (index < total) requestAnimationFrame(step);
    };
    grid.innerHTML = "";
    // Render the first chunk synchronously so observers/height calculations
    // never see an empty grid (which used to trigger an immediate "load more"
    // and duplicate the first page of posters).
    step();
  }

  function renderSubscriptionBody() {
    const container = document.getElementById("subscription-cards");
    if (!container) return;
    const items = filteredSubscriptions();
    const count = document.getElementById("collect-count");
    if (count) count.textContent = `${items.length} 部`;
    const layout = state.subscriptionLayout || "list";
    if (!items.length) {
      container.innerHTML = emptyState(state.subscriptionQuery ? "⌕" : "▦", subscriptionEmptyText());
      return;
    }
    container.innerHTML = `<div class="${layout === "grid" ? "collect-grid" : "collect-list"}"></div>`;
    const grid = container.firstElementChild;
    renderGridChunked(grid, items, layout === "grid" ? collectItemCard : collectItemRow, () => state.route === "subscriptions");
  }

  function filteredSubscriptions() {
    const filter = state.subscriptionFilter || "all";
    const query = String(state.subscriptionQuery || "").trim().toLowerCase();
    const words = query.split(/\s+/).filter(Boolean);
    const list = state.subscriptions.filter((item) => {
      if (filter === "cached") {
        if (!item.downloaded) return false;
      } else if (filter !== "all" && Number(item.collection_type || 3) !== Number(filter)) return false;
      if (!words.length) return true;
      const haystack = [
        item.bangumi_name,
        item.display_name,
        ...(Array.isArray(item.aliases) ? item.aliases : []),
        ...(Array.isArray(item.custom_aliases) ? item.custom_aliases : []),
      ].filter(Boolean).join(" ").toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    const titleOf = (item) => String(item.bangumi_name || item.display_name || "").toLowerCase();
    const sort = state.subscriptionSort || "recent";
    return list.sort((a, b) => {
      let diff = 0;
      if (sort === "title") diff = titleOf(a).localeCompare(titleOf(b), "zh-CN");
      else if (sort === "episode") diff = Number(b.episode || 0) - Number(a.episode || 0);
      else if (sort === "downloaded") diff = subscriptionCollectedCount(b) - subscriptionCollectedCount(a);
      else {
        // Keep 更新中 shows above 已完结 ones. A finished show must never
        // outrank a still-airing subscription just because it has a newer
        // local timestamp or a usable air date.
        const aDone = a.completed === true;
        const bDone = b.completed === true;
        if (aDone !== bDone) diff = aDone ? 1 : -1;
        else diff = subscriptionRecentTime(b) - subscriptionRecentTime(a);
      }
      return diff || titleOf(a).localeCompare(titleOf(b), "zh-CN");
    });
  }

  function collectStatusButton(item) {
    const label = subscriptionStatusLabel(item);
    const subjectId = Number(item.subject_id || 0);
    if (!subjectId) return `<span class="badge muted">${esc(label)}</span>`;
    return `<button class="btn small collect-status-btn" type="button" data-action="subscription-status" data-subject="${subjectId}" data-id="${esc(item.id || "")}" data-type="${Number(item.collection_type || 3)}" title="修改追番状态">${esc(label)}<span class="collect-caret">▾</span></button>`;
  }

  function collectItemRow(item, index) {
    const name = item.bangumi_name || item.display_name || "";
    const cover = coverURL(item.cover);
    const count = subscriptionCollectedCount(item);
    const progress = subscriptionAiringProgress(item);
    const weekday = item.update_day ? dayName(item.update_day) : "";
    const meta = [
      weekday,
      `记录到 EP ${Number(item.episode || 0)}`,
      item.display_name && item.display_name !== name ? item.display_name : "",
    ].filter(Boolean).join(" · ");
    return `
      <div class="collect-row" data-action="open-show" data-id="${esc(item.id || name)}" data-card-index="${index}" role="button" tabindex="0">
        <div class="collect-row-cover">
          <div class="collect-fallback">${esc((name || "?").slice(0, 1))}</div>
          ${coverImgTag(cover, name, "collect-img", "", index < 8)}
        </div>
        <div class="collect-body">
          <div class="collect-title">${esc(name)}</div>
          <div class="collect-meta">${esc(meta || "暂无播出信息")}</div>
          <div class="collect-foot">
            ${collectStatusButton(item)}
            ${Number(item.status) === 2 ? '<span class="badge good">有更新</span>' : ""}
            ${progress ? `<span class="badge good" title="${esc(subscriptionProgressLabel(progress, item))}">${esc(subscriptionProgressLabel(progress, item))}</span>` : ""}
            ${count ? `<span class="badge muted">已缓存 ${count} 集</span>` : ""}
            <span class="spacer"></span>
            ${item.downloaded ? `<button class="btn small primary" type="button" data-action="open-local-watch" data-id="${esc(item.id || "")}" data-name="${esc(name)}">开始观看</button>` : ""}
          </div>
        </div>
      </div>`;
  }

  function collectItemCard(item, index) {
    const name = item.bangumi_name || item.display_name || "";
    const cover = coverURL(item.cover);
    const count = subscriptionCollectedCount(item);
    const progress = subscriptionAiringProgress(item);
    const progressLabel = subscriptionProgressLabel(progress, item);
    const progressDay = subscriptionUpdateDay(item);
    const progressPercent = progress && progress.total > 0 ? Math.round((progress.aired / progress.total) * 100) : 0;
    return `
      <article class="collect-card" data-action="open-show" data-id="${esc(item.id || name)}" data-card-index="${index}" role="button" tabindex="0">
        <div class="collect-card-cover">
          <div class="collect-card-fallback">${esc((name || "?").slice(0, 1))}</div>
          ${coverImgTag(cover, name, "collect-card-img", "", index < 8)}
          <div class="collect-badge-overlay">
            ${Number(item.status) === 2 ? '<span class="badge good">有更新</span>' : ""}
            ${count ? `<span class="badge good">已缓存 ${count} 集</span>` : ""}
          </div>
          ${progress ? `<div class="collect-progress-overlay" title="${esc(progressLabel)}">
            <span class="collect-progress-text"><strong>更新中</strong>${progress.total > 0 ? `<span>${progress.aired}/${progress.total} 话</span>` : progress.aired > 0 ? `<span>已更新 ${progress.aired} 话</span>` : ""}${progressDay ? `<span>${esc(progressDay)}</span>` : ""}</span>
            ${progress.total > 0 ? `<span class="collect-progress-bar"><i style="width:${progressPercent}%"></i></span>` : ""}
          </div>` : ""}
        </div>
        <div class="collect-card-foot">
          <div class="collect-card-text">
            <div class="collect-card-title">${esc(name)}</div>
          </div>
          ${collectStatusButton(item)}
        </div>
      </article>`;
  }

  async function changeSubscriptionStatus(subjectId, type) {
    const item = state.subscriptions.find((entry) => Number(entry.subject_id) === Number(subjectId));
    if (!item) return;
    const label = (collectionTypes.find(([value]) => value === Number(type)) || [type, type])[1];
    const oldType = Number(item.collection_type || 3);
    // Save the local state immediately and only then talk to Bangumi. The
    // server also persists locally first, so a missing token or a slow mirror
    // can no longer make this switch hang or fail.
    item.collection_type = Number(type);
    if (state.detail && Number(state.detail.subjectId) === Number(subjectId)) {
      state.detail.collectionType = Number(type);
      state.detail.collectionLoaded = true;
    }
    renderSubscriptionList();
    try {
      await api("/api/admin/bangumi/collection", {
        method: "POST",
        body: { subject_id: Number(subjectId), type: Number(type), name: item.bangumi_name },
        admin: true,
      });
      clearedCollections.delete(Number(subjectId));
      toast(`已标记为「${label}」`, "good", 3200);
    } catch (err) {
      item.collection_type = oldType;
      if (state.detail && Number(state.detail.subjectId) === Number(subjectId)) {
        state.detail.collectionType = oldType;
      }
      renderSubscriptionList();
      showNotice("状态更新失败", err.message || String(err), "bad");
    }
  }

  function updateSubscriptionFilterUI() {
    const filter = state.subscriptionFilter || "all";
    const tabs = $$("#view [data-action='subscription-filter']");
    if (!tabs.length) {
      renderSubscriptionList();
      return;
    }
    tabs.forEach((node) => {
      const active = (node.dataset.type || "all") === filter;
      node.classList.toggle("is-active", active);
      node.setAttribute("aria-selected", String(active));
    });
    renderSubscriptionBody();
  }

  function episodeSummary(item, downloadedOnly = false) {
    const playerEpisodes = Object.keys(item.player || {}).filter((episode) => {
      if (!downloadedOnly) return true;
      const entry = (item.player || {})[episode];
      return !entry || entry.kind !== "openlist";
    });
    const source = [
      ...(!downloadedOnly && Array.isArray(item.episodes) ? item.episodes : []),
      ...(Array.isArray(item.kazumi_episodes) ? item.kazumi_episodes : []),
      ...playerEpisodes,
    ];
    const episodes = [...new Set(source.map(Number).filter((n) => n > 0))].sort((a, b) => a - b);
    if (!episodes.length) return "0 集";
    const parts = [];
    let start = episodes[0], prev = episodes[0];
    for (let i = 1; i <= episodes.length; i++) {
      const value = episodes[i];
      if (i === episodes.length || value !== prev + 1) {
        parts.push(start === prev ? `${start}` : `${start}-${prev}`);
        start = value;
      }
      prev = value;
    }
    return `${episodes.length} 集 · ${parts.slice(0, 10).join(",")}${parts.length > 10 ? "…" : ""}`;
  }

  async function openShow(id, target) {
    const list = filteredSubscriptions();
    let navIndex = target ? Number(target.dataset.cardIndex) : -1;
    if (!Number.isInteger(navIndex) || navIndex < 0 || navIndex >= list.length) navIndex = -1;
    const local = navIndex >= 0 ? list[navIndex] : (state.subscriptions.find((entry) => String(entry.id || entry.bangumi_name) === String(id)) || null);
    const navItems = list.map((entry) => ({ name: entry.bangumi_name, local: entry }));
    const name = (local && local.bangumi_name) || "";
    if (local) openSubjectDetail({ name, local, navItems, navIndex });
    const hasLocalDetail = local && (local.player && Object.keys(local.player).length || local.downloaded || Array.isArray(local.kazumi_episodes));
    if (hasLocalDetail) return;
    try {
      const payload = await api(`/api/player/${encodeURIComponent(id)}`, { timeout: 10000 });
      const item = payload.data || local || {};
      if (!local) {
        await openSubjectDetail({ name: item.bangumi_name || name, local: item, navItems, navIndex });
        return;
      }
      if (navIndex >= 0) navItems[navIndex] = { name: item.bangumi_name || navItems[navIndex].name, local: item };
      if (state.detail && state.detail.name === (item.bangumi_name || name)) {
        const before = JSON.stringify({ player: state.detail.local && state.detail.local.player, ep: state.detail.local && state.detail.local.episode, d: state.detail.local && state.detail.local.downloaded, ke: state.detail.local && state.detail.local.kazumi_episodes });
        const previousPlayer = (state.detail.local && state.detail.local.player) || {};
        state.detail.local = { ...(state.detail.local || {}), ...item, player: { ...previousPlayer, ...(item.player || {}) } };
        const after = JSON.stringify({ player: state.detail.local.player, ep: state.detail.local.episode, d: state.detail.local.downloaded, ke: state.detail.local.kazumi_episodes });
        if (before !== after) renderDetail();
      }
    } catch (err) {
      if (!local) toast(err.message || String(err), "bad");
    }
  }

  function danmakuPrefs() {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem("uani_danmaku_prefs") || "{}") || {}; } catch (_) { stored = {}; }
    const enabled = stored.enabled !== false;
    const fontSize = Math.min(36, Math.max(14, Number(stored.fontSize) || 22));
    const opacity = Math.min(1, Math.max(0.2, Number(stored.opacity) || 0.8));
    const speed = Math.min(20, Math.max(5, Number(stored.speed) || 10));
    return { enabled, fontSize, opacity, speed };
  }

  function saveDanmakuPrefs(patch) {
    try { localStorage.setItem("uani_danmaku_prefs", JSON.stringify({ ...danmakuPrefs(), ...patch })); } catch (_) {}
  }

  // Canvas danmaku renderer adapted from KazumiWeb. It keeps a small lane
  // scheduler so rolling / top / bottom comments do not overlap.
  class DanmakuLayer {
    constructor(video, container) {
      this.video = video;
      this.container = container;
      this.canvas = document.createElement("canvas");
      this.canvas.className = "danmaku-canvas";
      this.canvas.setAttribute("aria-hidden", "true");
      container.append(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      this.items = [];
      this.cursor = 0;
      this.activeRolling = [];
      this.activeFixed = [];
      this.lanes = { rolling: [], top: [], bottom: [] };
      this.lineH = 28;
      this.lastVideoTime = 0;
      this.lastTickAt = 0;
      this.rafId = null;
      this.config = danmakuPrefs();
      this.applyVisibility();
      if (typeof ResizeObserver === "function") {
        this.resizeObs = new ResizeObserver(() => this.resize());
        this.resizeObs.observe(container);
      }
      this.resize();
      this.start();
    }

    applyVisibility() {
      this.canvas.classList.toggle("is-hidden", !this.config.enabled);
    }

    setConfig(patch) {
      Object.assign(this.config, patch);
      saveDanmakuPrefs(this.config);
      this.applyVisibility();
      this.recomputeLanes();
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
      this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.cssWidth = rect.width;
      this.cssHeight = rect.height;
      this.recomputeLanes();
    }

    recomputeLanes() {
      const lineH = this.config.fontSize + 6;
      this.lineH = lineH;
      const maxLanes = Math.max(1, Math.floor((this.cssHeight || 0) * 0.75 / lineH));
      const reset = (arr) => {
        const out = new Array(maxLanes).fill(0);
        for (let i = 0; i < Math.min(arr.length, maxLanes); i += 1) out[i] = arr[i];
        return out;
      };
      this.lanes.rolling = reset(this.lanes.rolling);
      this.lanes.top = reset(this.lanes.top);
      this.lanes.bottom = reset(this.lanes.bottom);
    }

    load(items) {
      this.items = (items || [])
        .filter((item) => item && Number.isFinite(Number(item.time)) && String(item.message || "").trim())
        .map((item) => ({ ...item, time: Number(item.time) || 0 }))
        .sort((a, b) => a.time - b.time);
      this.cursor = 0;
      this.activeRolling = [];
      this.activeFixed = [];
      this.lanes.rolling = this.lanes.rolling.map(() => 0);
      this.lanes.top = this.lanes.top.map(() => 0);
      this.lanes.bottom = this.lanes.bottom.map(() => 0);
    }

    get count() { return this.items.length; }

    start() {
      if (this.rafId != null) return;
      const tick = (now) => {
        if (!this.lastTickAt) this.lastTickAt = now;
        const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
        this.lastTickAt = now;
        this.update(dt);
        this.render();
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    stop() {
      if (this.rafId != null) cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    dispose() {
      this.stop();
      try { if (this.resizeObs) this.resizeObs.disconnect(); } catch (_) {}
      try { this.canvas.remove(); } catch (_) {}
      this.items = [];
    }

    update(dt) {
      if (!this.config.enabled || !this.items.length || !this.video) return;
      const now = this.video.currentTime;
      if (Math.abs(now - this.lastVideoTime) > 1) {
        let lo = 0;
        let hi = this.items.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (this.items[mid].time < now) lo = mid + 1;
          else hi = mid;
        }
        this.cursor = lo;
        this.activeRolling = [];
        this.activeFixed = [];
      }
      this.lastVideoTime = now;
      if (this.video.paused) return;
      while (this.cursor < this.items.length && this.items[this.cursor].time <= now) {
        this.emit(this.items[this.cursor]);
        this.cursor += 1;
      }
      for (const item of this.activeRolling) item.x -= item.speed * dt;
      this.activeRolling = this.activeRolling.filter((item) => item.x + item.width > 0);
      this.activeFixed = this.activeFixed.filter((item) => now < item.endTime);
    }

    emit(item) {
      const W = this.cssWidth || 0;
      const H = this.cssHeight || 0;
      if (!W || !H) return;
      this.ctx.font = `${this.config.fontSize}px sans-serif`;
      const width = this.ctx.measureText(item.message).width;
      const color = `#${(Number(item.color) || 0xffffff).toString(16).padStart(6, "0")}`;
      if (item.type === 1) {
        const duration = this.config.speed;
        const speed = (W + width) / duration;
        const now = this.video.currentTime;
        let laneIdx = -1;
        for (let i = 0; i < this.lanes.rolling.length; i += 1) {
          if (this.lanes.rolling[i] <= now) { laneIdx = i; break; }
        }
        if (laneIdx < 0) return;
        this.lanes.rolling[laneIdx] = now + width / speed + 0.3;
        this.activeRolling.push({
          message: item.message, x: W, y: laneIdx * this.lineH + this.config.fontSize,
          speed, width, color,
        });
      } else if (item.type === 4 || item.type === 5) {
        const top = item.type === 5;
        const lanes = top ? this.lanes.top : this.lanes.bottom;
        const now = this.video.currentTime;
        let laneIdx = -1;
        for (let i = 0; i < lanes.length; i += 1) {
          if (lanes[i] <= now) { laneIdx = i; break; }
        }
        if (laneIdx < 0) return;
        const duration = 4;
        lanes[laneIdx] = now + duration;
        const y = top
          ? laneIdx * this.lineH + this.config.fontSize + 4
          : H - laneIdx * this.lineH - 8;
        this.activeFixed.push({
          message: item.message, x: Math.max(4, (W - width) / 2), y,
          width, color, endTime: now + duration,
        });
      }
    }

    render() {
      if (!this.config.enabled) return;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.cssWidth || 0, this.cssHeight || 0);
      ctx.globalAlpha = this.config.opacity;
      ctx.font = `${this.config.fontSize}px sans-serif`;
      ctx.textBaseline = "alphabetic";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 3;
      for (const item of this.activeRolling) {
        ctx.fillStyle = item.color;
        ctx.fillText(item.message, item.x, item.y);
      }
      for (const item of this.activeFixed) {
        ctx.fillStyle = item.color;
        ctx.fillText(item.message, item.x, item.y);
      }
    }
  }

  function disposeDanmakuLayer() {
    if (state.danmakuLayer) {
      try { state.danmakuLayer.dispose(); } catch (_) {}
      state.danmakuLayer = null;
    }
    state.danmakuLoadedFor = "";
  }

  function stopVideoPlayback() {
    state.playerPending = false;
    disposeDanmakuLayer();
    disposePlayerKeys();
    if (downloadPickerDialog && downloadPickerDialog.open) closeDialog(downloadPickerDialog);
    if (detailDownloadDialog && detailDownloadDialog.open) closeDialog(detailDownloadDialog);
    if (danmakuSourceDialog && danmakuSourceDialog.open) closeDialog(danmakuSourceDialog);
    const pseudo = modalBody.querySelector(".player-wrap.is-pseudo-fullscreen");
    if (pseudo) pseudo.classList.remove("is-pseudo-fullscreen");
    document.body.classList.remove("player-pseudo-fullscreen");
    if (document.fullscreenElement && modalBody.contains(document.fullscreenElement)) {
      try { document.exitFullscreen(); } catch (_) {}
    }
    const player = state.player;
    state.player = null;
    state.playerReload = null;
    if (!player) return;
    try { if (player.hls) player.hls.destroy(); } catch (_) {}
    const video = player.video;
    if (video) {
      try { video.pause(); } catch (_) {}
      video.removeAttribute("src");
      try { video.load(); } catch (_) {}
    }
  }

  function pauseVideoPlayback() {
    const video = (state.player && state.player.video) || document.getElementById("player-video");
    if (!video) return;
    try { video.pause(); } catch (_) {}
  }

  function collectGalleryImages(scope = null) {
    const root = scope || (modal.open ? modalBody : view);
    return $$('[data-action="open-image"]', root)
      .map((node) => ({
        src: node.dataset.src || node.getAttribute("src") || node.currentSrc || "",
        title: node.dataset.title || node.getAttribute("alt") || "",
      }))
      .filter((item) => item.src);
  }

  function openImageDialog(src, title = "", scope = null) {
    if (!src) return;
    const items = collectGalleryImages(scope);
    let index = items.findIndex((item) => item.src === src);
    if (index < 0) {
      items.unshift({ src, title });
      index = 0;
    }
    state.image = { items, index };
    renderImageDialog();
    openDialog(imageDialog);
  }

  function renderImageDialog() {
    const items = state.image.items || [];
    const index = Math.max(0, Math.min(Number(state.image.index) || 0, items.length - 1));
    const item = items[index] || {};
    state.image.index = index;
    if (imagePreview) {
      imagePreview.src = item.src || "";
      imagePreview.alt = item.title || "";
    }
    if (imageCaption) {
      const title = item.title || "图片";
      imageCaption.textContent = items.length > 1 ? `${title} · ${index + 1} / ${items.length}` : title;
    }
    const many = items.length > 1;
    const prev = document.getElementById("image-prev");
    const next = document.getElementById("image-next");
    if (prev) prev.classList.toggle("hidden", !many);
    if (next) next.classList.toggle("hidden", !many);
  }

  function stepImage(delta) {
    const items = state.image.items || [];
    if (items.length < 2 || !delta) return;
    state.image.index = (state.image.index + delta + items.length) % items.length;
    renderImageDialog();
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !modal.open) return;
    if (!modal.classList.contains("detail-fullscreen") || modal.classList.contains("player-immersive")) return;
    closeDialog(modal);
  });

  document.addEventListener("keydown", (event) => {
    if (!imageDialog || !imageDialog.open) return;
    if (event.key === "ArrowLeft") { event.preventDefault(); stepImage(-1); }
    else if (event.key === "ArrowRight") { event.preventDefault(); stepImage(1); }
  });


  function playerCurrentEpisodeIndex(context) {
    if (!context) return -1;
    if (context.kind === "online") return Math.max(0, Number(context.episodeIndex) || 0);
    const episodes = Array.isArray(context.episodes) ? context.episodes : [];
    if (context.currentPath) {
      const byPath = episodes.findIndex((entry) => String(entry.path) === String(context.currentPath));
      if (byPath >= 0) return byPath;
    }
    if (context.current) {
      const byEpisode = episodes.findIndex((entry) => String(entry.episode) === String(context.current));
      if (byEpisode >= 0) return byEpisode;
    }
    return -1;
  }

  function playerEpisodeCount(context) {
    if (!context) return 0;
    if (context.kind === "online") {
      const road = (context.roads || [])[context.roadIndex] || {};
      return (road.urls || []).length;
    }
    return (context.episodes || []).length;
  }

  function playerPrefs() {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem("uani_player_prefs") || "{}") || {}; } catch (_) { stored = {}; }
    const rate = Number(stored.rate);
    const fit = String(stored.fit || "");
    return {
      rate: [0.5, 0.75, 1, 1.25, 1.5, 2].includes(rate) ? rate : 1,
      fit: ["contain", "cover", "fill"].includes(fit) ? fit : "contain",
    };
  }

  function savePlayerPrefs(patch) {
    try { localStorage.setItem("uani_player_prefs", JSON.stringify({ ...playerPrefs(), ...patch })); } catch (_) {}
  }

  function supportsPictureInPicture() {
    if (document.pictureInPictureEnabled) return true;
    try { return typeof document.createElement("video").webkitSetPresentationMode === "function"; } catch (_) { return false; }
  }

  function playerEpisodeRow({ active, name, sub, subHtml, action, attrs = "", disabled = false }) {
    return `<button class="ep-row ${active ? "is-current" : ""}" type="button" ${disabled ? "disabled" : `data-action="${action}"`} ${attrs}>
      <span class="ep-row-body"><span class="ep-row-name">${esc(name)}</span>${subHtml ? `<span class="ep-row-sub">${subHtml}</span>` : sub ? `<span class="ep-row-sub">${esc(sub)}</span>` : ""}</span>
      <span class="ep-row-icon">${active ? "▶" : disabled ? "×" : "›"}</span>
    </button>`;
  }

  const episodeViewIcons = {
    list: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1" fill="currentColor" stroke="none"/></svg>`,
    grid: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>`,
  };
  const downloadIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>`;
  const locateIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>`;
  const reloadIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-.6 4"/><path d="M20 4v7h-7"/></svg>`;
  const heartIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>`;

  function episodeViewToggleTemplate() {
    const nextView = state.episodeView === "grid" ? "list" : "grid";
    const icon = nextView === "grid" ? episodeViewIcons.grid : episodeViewIcons.list;
    const title = nextView === "grid" ? "切换为网格视图" : "切换为列表视图";
    return `<button class="circle-icon-btn" type="button" data-action="episode-view" data-view="${nextView}" title="${title}" aria-label="${title}">${icon}</button>`;
  }

  function episodeToolbarTemplate(downloadAttrs, downloadEnabled = true, extra = "", downloadTitle = "") {
    const title = downloadTitle || (downloadEnabled ? "选择要下载的集数" : "本地剧集已下载");
    const download = downloadAttrs
      ? `<button class="circle-icon-btn" type="button" data-action="player-download" ${downloadAttrs} ${downloadEnabled ? "" : "disabled"} title="${title}" aria-label="下载">${downloadIcon}</button>`
      : "";
    return `<div class="ep-toolbar ep-actions-row">
      <button class="circle-icon-btn" type="button" data-action="player-locate" title="定位当前集" aria-label="定位当前集">${locateIcon}</button>
      ${episodeViewToggleTemplate()}
      ${download}
      ${extra}
    </div>`;
  }

  function localEpisodeModel(context) {
    const episodes = Array.isArray(context.episodes) ? context.episodes : [];
    const map = new Map();
    let maxNumber = 0;
    episodes.forEach((entry, index) => {
      const number = Math.floor(Number(entry.number || entry.episode) || index + 1);
      if (number > 0) {
        map.set(number, entry);
        maxNumber = Math.max(maxNumber, number);
      }
    });
    const subjectTotal = Math.floor(Number(context.total) || detailEpisodeTotal(state.detail && state.detail.subject) || 0);
    const minNumber = map.size ? Math.min(...map.keys()) : 1;
    const start = subjectTotal > 0 && minNumber > subjectTotal ? minNumber : 1;
    const total = subjectTotal > 0 ? subjectTotal : Math.max(maxNumber, episodes.length);
    const end = start + total - 1;
    const model = [];
    for (let number = start; number <= end; number += 1) {
      const entry = map.get(number) || null;
      model.push({ number, label: formatEpisodeNumber(number), entry, downloaded: !!entry });
    }
    return { model, total, downloaded: map.size };
  }

  function localEpisodeListTemplate(context, pending = false) {
    const episodes = Array.isArray(context.episodes) ? context.episodes : [];
    if (!episodes.length) {
      if (pending) return `<div class="player-empty"><span class="spin"></span> 正在搜索播放来源…</div>`;
      return emptyState("◌", "没有可播放的剧集");
    }
    const current = playerCurrentEpisodeIndex(context);
    const currentEntry = current >= 0 ? episodes[current] : null;
    const currentNumber = Math.floor(Number((currentEntry && (currentEntry.number || currentEntry.episode)) || 0) || 0);
    const { model, total } = localEpisodeModel(context);
    const counts = `<span class="ep-count">共 ${total} 集</span>`;
    const airCtx = playerAirContext(context);
    if (state.episodeView === "grid") {
      return `${episodeToolbarTemplate('data-road="-2"', true, counts, "自动搜索下载源")}
        <div class="ep-grid">${model.map((item) => {
          const active = currentNumber > 0 && Number(item.number) === currentNumber;
          if (!item.downloaded) {
            const info = watchRowInfo(item.number);
            const aired = playerEpisodeIsAired(airCtx, item.number);
            const status = playerDownloadStatusLabel(info, aired);
            const downloading = aired && info.running;
            const retryable = aired && info.failed && info.task && info.task.id;
            const classes = `ep-tile player-ep-cell${downloading ? " is-downloading" : retryable ? " is-failed" : " is-missing"}${info.queued ? " is-queued" : ""}${aired ? "" : " is-unaired"}`;
            const action = retryable ? `data-action="player-retry-download" data-task-id="${esc(info.task.id)}"` : "disabled";
            const title = !aired ? "该集尚未更新" : retryable ? "下载失败，点击重试" : downloading ? "正在下载" : info.queued ? "已加入下载队列" : "未下载";
            return `<button class="${classes}" type="button" ${action} title="${esc(title)}">
              <span class="ep-tile-name">${esc(item.label)}</span>
              <span class="ep-tile-sub">${esc(status)}</span>
            </button>`;
          }
          const danmakuCached = !!item.entry.danmaku_cached;
          return `<button class="ep-tile player-ep-cell ${active ? "is-current" : ""} is-downloaded" type="button" data-action="player-episode" data-path="${esc(item.entry.path)}" data-title="${esc(item.entry.title || `第 ${item.label} 集`)}" data-episode="${esc(item.label)}">
            <span class="ep-tile-name">${esc(item.label)}</span>
            <span class="ep-tile-sub">${active ? "播放中" : `✓ 已下载${danmakuCached ? " · 弹幕已缓存" : ""}`}</span>
          </button>`;
        }).join("")}</div>`;
    }
    return `${episodeToolbarTemplate('data-road="-2"', true, counts, "自动搜索下载源")}
      <div class="ep-list">${model.map((item) => {
        if (!item.downloaded) {
          const info = watchRowInfo(item.number);
          const aired = playerEpisodeIsAired(airCtx, item.number);
          const status = playerDownloadStatusLabel(info, aired);
          const downloading = aired && info.running;
          const retryable = aired && info.failed && info.task && info.task.id;
          const badgeClass = !aired ? "muted" : info.failed ? "bad" : downloading ? "warn" : "muted";
          const rowClass = downloading ? "episode-item player-ep-row is-downloading" : retryable ? "episode-item player-ep-row is-failed" : "episode-item player-ep-row is-missing";
          const retry = retryable ? `<button class="btn small primary watch-ep-download" type="button" data-action="player-retry-download" data-task-id="${esc(info.task.id)}" title="重新下载">重试</button>` : "";
          const progress = downloading ? `<div class="watch-ep-progress is-active">${watchTaskProgressInner(info.task)}</div>` : "";
          return `<div class="${rowClass}">
            <span class="episode-label player-ep-play">第 ${esc(item.label)} 集 <span class="badge ${badgeClass}">${esc(status)}</span></span>
            ${retry}
            ${progress}
          </div>`;
        }
        const active = currentNumber > 0 && Number(item.number) === currentNumber;
        const danmakuCached = !!item.entry.danmaku_cached;
        return playerEpisodeRow({
          active,
          name: `第 ${item.label} 集`,
          subHtml: active ? "正在播放" : `<span class="badge downloaded-badge">✓ 已下载</span>${danmakuCached ? '<span class="badge good">● 弹幕已缓存</span>' : ""}`,
          action: "player-episode",
          attrs: `data-path="${esc(item.entry.path)}" data-title="${esc(item.entry.title || `第 ${item.label} 集`)}" data-episode="${esc(item.label)}"`,
        });
      }).join("")}</div>`;
  }

  // Episode numbers shown by the detail page's 选集 grid. The player list uses
  // the same numbers so both places agree on the episode count and labels.
  function detailEpisodeNumbers(context) {
    if (!state.detail) return [];
    const detailSubjectId = Number(state.detail.subjectId) || 0;
    const contextSubjectId = Number(context && context.subjectId) || 0;
    if (detailSubjectId && contextSubjectId && detailSubjectId !== contextSubjectId) return [];
    const detail = state.detail;
    const ctx = detailEpisodeContext();
    let numbers = (ctx.episodes || []).map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0);
    if (!numbers.length) {
      const subject = detail.subject || {};
      const local = detail.local || {};
      const total = Math.floor(detailEpisodeTotal(subject) || Number(subject.total_episodes) || Number(local.total_episodes) || Number(local.eps) || 0);
      if (total > 0) numbers = Array.from({ length: total }, (_, index) => index + 1);
    }
    return Array.from(new Set(numbers)).sort((a, b) => a - b);
  }

  function onlineEpisodeRows(context) {
    const roads = Array.isArray(context.roads) ? context.roads : [];
    if (!roads.length) return { roadIndex: 0, road: {}, rows: [] };
    const roadIndex = Math.max(0, Math.min(Number(context.roadIndex) || 0, roads.length - 1));
    const road = roads[roadIndex] || {};
    const urls = Array.isArray(road.urls) ? road.urls : [];
    const detailNumbers = detailEpisodeNumbers(context);
    let rows;
    if (detailNumbers.length) {
      rows = detailNumbers.map((number) => {
        const index = watchEpisodeIndexForNumber(road, number);
        return { number, index, url: index >= 0 ? urls[index] : "" };
      });
    } else {
      rows = urls.map((url, index) => ({ number: watchEpisodeNumber(road, index), index, url }));
    }
    return { roadIndex, road, rows };
  }

  function onlineEpisodeListTemplate(context) {
    const roads = Array.isArray(context.roads) ? context.roads : [];
    if (!roads.length) return emptyState("◌", "该来源没有可用剧集");
    const { roadIndex, road, rows } = onlineEpisodeRows(context);
    const sources = state.watch.sources || [];
    const sourceIndex = Number(context.sourceIndex);
    const currentNumber = Math.floor(Number(context.episode) || 0)
      || Math.floor(Number(watchEpisodeNumber(road, Number(context.episodeIndex) || 0)) || 0);
    const detailNumbers = detailEpisodeNumbers(context);

    const sourceSelect = sources.length ? `
      <label class="route-select-wrap"><span>播放来源</span>
        <select class="route-select" id="player-source-select" aria-label="播放来源">
          ${sources.map((item, index) => {
            const usable = !!item.source && !item.error;
            const label = [item.rule || `来源 ${index + 1}`, item.name, item.error].filter(Boolean).join(" · ");
            return `<option value="${index}" ${index === sourceIndex ? "selected" : ""} ${usable ? "" : "disabled"}>${esc(label)}</option>`;
          }).join("")}
        </select>
      </label>` : "";

    const routeSelect = roads.length ? `
      <label class="route-select-wrap"><span>播放线路</span>
        <select class="route-select" id="player-road-select" aria-label="播放线路">
          ${roads.map((item, index) => {
            const total = detailNumbers.length;
            const count = total
              ? detailNumbers.filter((number) => watchEpisodeIndexForNumber(item, number) >= 0).length
              : (item.urls || []).length;
            const countLabel = total && count !== total ? `${count}/${total} 集` : `${count} 集`;
            return `<option value="${index}" ${index === roadIndex ? "selected" : ""}>${esc(item.name || `线路 ${index + 1}`)} · ${countLabel}</option>`;
          }).join("")}
        </select>
      </label>` : "";

    const body = onlineEpisodeRowsHTML(context, rows, { roadIndex, currentNumber });

    return `${sourceSelect}
      ${routeSelect}
      ${episodeToolbarTemplate(`data-road="${roadIndex}"`, true, `<span class="ep-count">共 ${rows.length} 集</span>`)}
      ${body}`;
  }

  // Shared grid/list markup for the player's episode panel. Placeholder rows
  // (index < 0) are used before a source's chapters have arrived, so the
  // episode numbers and buttons are visible immediately.
  function onlineEpisodeRowsHTML(context, rows, options = {}) {
    const roadIndex = Number(options.roadIndex) || 0;
    const currentNumber = Math.floor(Number(options.currentNumber) || 0);
    const matching = !!options.matching;
    const airCtx = playerAirContext(context);
    if (state.episodeView === "grid") {
      return `<div class="ep-grid">${rows.map(({ number, index, url }) => {
        const info = watchRowInfo(number);
        const active = Number(number) === currentNumber;
        const aired = playerEpisodeIsAired(airCtx, number);
        const playable = index >= 0;
        const retryable = aired && info.failed && info.task && info.task.id;
        const percent = info.running ? watchTaskPercent(info.task) : 0;
        const sub = !aired ? "未更新"
          : info.running ? (percent > 0 ? `${percent}%` : "下载中")
            : info.failed ? "失败 · 重试"
              : info.queued ? "已加入"
                : info.downloaded ? "✓ 已下载"
                  : !playable ? (matching ? "待匹配" : "未收录")
                    : active ? (context.pending ? "当前" : "播放中") : "未下载";
        const action = !aired ? "disabled"
          : retryable ? `data-action="player-retry-download" data-task-id="${esc(info.task.id)}"`
            : playable ? `data-action="player-online-episode" data-road="${roadIndex}" data-index="${index}"`
              : "disabled";
        const title = !aired ? "该集尚未更新"
          : retryable ? "下载失败，点击重试"
            : url || (matching ? "正在匹配播放线路…" : "该集未在来源中收录");
        const classes = `ep-tile player-ep-cell ${active ? "is-current" : ""} ${info.downloaded ? "is-downloaded" : ""} ${info.running ? "is-downloading" : info.failed ? "is-failed" : info.queued ? "is-queued" : ""} ${!aired || !playable ? "is-missing" : ""}`;
        return `<button class="${classes}" type="button" ${action} title="${esc(title)}">
          <span class="ep-tile-name">${esc(formatEpisodeNumber(number))}</span>
          <span class="ep-tile-sub">${esc(sub)}</span>
        </button>`;
      }).join("")}</div>`;
    }
    return `<div class="ep-list">${rows.map(({ number, index, url }) => {
      const info = watchRowInfo(number);
      const active = Number(number) === currentNumber;
      const aired = playerEpisodeIsAired(airCtx, number);
      const playable = index >= 0;
      const retryable = aired && info.failed && info.task && info.task.id;
      if (!aired || !playable) {
        const badge = !aired
          ? '<span class="badge muted">未更新</span>'
          : (watchBadgeHTML(info) || `<span class="badge muted">${esc(matching ? "待匹配" : "未收录")}</span>`);
        const retry = retryable ? `<button class="btn small primary watch-ep-download" type="button" data-action="player-retry-download" data-task-id="${esc(info.task.id)}" title="重新下载">重试</button>` : "";
        const progress = info.running ? `<div class="watch-ep-progress is-active">${watchTaskProgressInner(info.task)}</div>` : "";
        const rowClass = info.running ? "is-downloading" : info.failed ? "is-failed" : "is-missing";
        return `<div class="episode-item player-ep-row ${rowClass} ${active ? "is-current" : ""}">
          <span class="episode-label player-ep-play">第 ${esc(formatEpisodeNumber(number))} 集 ${badge}</span>
          ${retry}
          ${progress}
        </div>`;
      }
      const retry = retryable ? `<button class="btn small primary watch-ep-download" type="button" data-action="player-retry-download" data-task-id="${esc(info.task.id)}" title="重新下载">重试</button>` : "";
      return `
        <div class="episode-item player-ep-row ${active ? "is-current" : ""} ${info.downloaded ? "is-downloaded" : ""} ${info.running ? "is-downloading" : info.failed ? "is-failed" : info.queued ? "is-queued" : ""}" data-road="${roadIndex}" data-index="${index}">
          <button class="episode-label player-ep-play" type="button" data-action="player-online-episode" data-road="${roadIndex}" data-index="${index}" title="${esc(url)}">
            第 ${esc(formatEpisodeNumber(number))} 集
            ${active ? `<span class="badge good">${context.pending ? "当前" : "播放中"}</span>` : ""}
            ${watchBadgeHTML(info)}
          </button>
          ${retry}
          <div class="watch-ep-progress ${info.running ? "is-active" : ""}">${info.running ? watchTaskProgressInner(info.task) : ""}</div>
        </div>`;
    }).join("")}</div>`;
  }

  // The pre-play page has the detail page's episode numbers before any
  // network source responds. Render them as disabled placeholders so the
  // episode count and the locate / view / download toolbar appear at once.
  function pendingEpisodeListTemplate(context, sources) {
    const numbers = detailEpisodeNumbers(context);
    if (!numbers.length) {
      return `<div class="player-empty"><span class="spin"></span> 正在加载集数…</div>`;
    }
    const usable = (Array.isArray(sources) ? sources : []).filter((item) => item && item.source && !item.error);
    const sourceList = usable.length ? `
      <div class="ep-toolbar"><span class="ep-count">播放来源 · ${usable.length} 个</span></div>
      <div class="ep-list">${usable.map((item, index) => `
        <div class="ep-row">
          <span class="ep-row-body">
            <span class="ep-row-name">${esc(item.rule || `来源 ${index + 1}`)}</span>
            <span class="ep-row-sub">${esc(item.name || "已匹配")}</span>
          </span>
          <span class="ep-row-icon">·</span>
        </div>`).join("")}</div>` : `<div class="player-empty muted small"><span class="spin"></span> 正在搜索播放来源…</div>`;
    const rows = numbers.map((number) => ({ number, index: -1, url: "" }));
    return `${sourceList}
      ${episodeToolbarTemplate('data-road="0"', false, `<span class="ep-count">共 ${numbers.length} 集</span>`)}
      ${onlineEpisodeRowsHTML(context, rows, { roadIndex: 0, currentNumber: Number(context.episode) || 1, matching: true })}
      <p class="muted small" style="margin:10px 2px">正在匹配播放线路并解析视频地址…</p>`;
  }

  function onlineSourcesTemplate(context) {
    const sources = state.watch.sources || [];
    const roads = Array.isArray(context.roads) ? context.roads : [];
    const roadIndex = Math.max(0, Math.min(Number(context.roadIndex) || 0, roads.length - 1));
    const currentSource = Number(context.sourceIndex);
    const sourceRows = sources.map((item, index) => {
      const usable = !!item.source && !item.error;
      const active = index === currentSource;
      return playerEpisodeRow({
        active,
        name: item.rule || `来源 ${index + 1}`,
        sub: item.error || item.name || (usable ? "可用" : "不可用"),
        action: "player-online-source",
        attrs: `data-index="${index}" data-episode="${Number(context.episodeIndex) || 0}"`,
        disabled: !usable,
      });
    }).join("");
    const roadRows = roads.length > 1 ? `
      <div class="ep-toolbar"><span class="ep-count">播放线路 · ${roads.length} 条</span></div>
      <div class="ep-list">${roads.map((item, index) => playerEpisodeRow({
        active: index === roadIndex,
        name: item.name || `线路 ${index + 1}`,
        sub: `${(item.urls || []).length} 集`,
        action: "player-online-road",
        attrs: `data-road="${index}" data-episode="${Number(context.episodeIndex) || 0}"`,
      })).join("")}</div>` : "";
    return `
      <div class="ep-toolbar"><span class="ep-count">播放来源 · ${sources.length} 个</span></div>
      <div class="ep-list">${sourceRows || emptyState("◌", "没有可用来源")}</div>
      ${roadRows}`;
  }

  // While a source search has already returned (from the detail page prefetch)
  // but the automatic source/road selection is still running, show the known
  // sources immediately instead of an empty "没有可播放的剧集" panel.
  function pendingSourcesTemplate(sources) {
    const usable = (Array.isArray(sources) ? sources : []).filter((item) => item && item.source && !item.error);
    if (!usable.length) return "";
    return `
      <div class="ep-toolbar"><span class="ep-count">播放来源 · ${usable.length} 个</span></div>
      <div class="ep-list">${usable.map((item, index) => {
        const roads = detailWatchChapterCache.get(`${item.rule}|${item.source}`) || [];
        const sub = [item.name || "已匹配", roads.length ? `${roads.length} 条线路` : ""].filter(Boolean).join(" · ");
        return `
        <div class="ep-row">
          <span class="ep-row-body">
            <span class="ep-row-name">${esc(item.rule || `来源 ${index + 1}`)}</span>
            <span class="ep-row-sub">${esc(sub)}</span>
          </span>
          <span class="ep-row-icon">·</span>
        </div>`;
      }).join("")}</div>
      ${episodeToolbarTemplate('data-road="0"', false, `<span class="ep-count">正在获取集数…</span>`)}
      <p class="muted small" style="margin:10px 2px">正在选择播放线路并测试可播放性…</p>`;
  }

  function playerLocalInfoTemplate(context) {
    const episodes = Array.isArray(context.episodes) ? context.episodes : [];
    const current = playerCurrentEpisodeIndex(context);
    const entry = current >= 0 ? episodes[current] : null;
    return `
      <div class="player-info-list">
        <div class="player-info-row"><span>名称</span><b>${esc(context.name || "本地视频")}</b></div>
        <div class="player-info-row"><span>已缓存</span><b>${episodes.length} 集</b></div>
        <div class="player-info-row"><span>当前</span><b>${entry ? `第 ${esc(formatEpisodeNumber(entry.episode))} 集` : "-"}</b></div>
      </div>
      <p class="muted small">MKV / HEVC 等格式可能无法在浏览器中直接播放，可以改用本地播放器或在新窗口打开。</p>`;
  }

  // Only files served from the Kazumi download directory can own a companion
  // danmaku cache. Online episodes and OpenList streams do not have one.
  function danmakuCacheablePath(path) {
    const text = String(path || "");
    if (/^\/kazumi-files\//i.test(text)) return text;
    if (/^kazumi-files\//i.test(text)) return `/${text}`;
    return "";
  }

  function danmakuPanelTemplate(context) {
    const prefs = danmakuPrefs();
    const cachePath = danmakuCacheablePath(context && context.currentPath);
    const cached = !!(context && context.danmakuCached);
    const cachedCount = Number(context && context.danmakuCount) || 0;
    const cacheBadge = cached
      ? `<span class="badge good" id="dm-cache-badge">● 弹幕已缓存${cachedCount ? ` ${cachedCount} 条` : ""}</span>`
      : `<span class="badge good" id="dm-cache-badge" style="display:none">● 弹幕已缓存</span>`;
    const cacheButton = cachePath
      ? `<button class="btn small" type="button" id="dm-cache-button" data-action="danmaku-cache" data-path="${esc(cachePath)}" data-episode="${Number(context && context.episode) || 0}" data-subject="${Number(context && context.subjectId) || 0}" data-name="${esc(context.name || "")}">${cached ? "更新本地缓存" : "缓存到本地"}</button>`
      : "";
    return `
      <div class="dm-panel" id="danmaku-panel">
        <div class="dm-head">
          <div class="grow">
            <div class="dm-title">弹幕 ${cacheBadge}</div>
            <div class="muted small" id="dm-desc">${context && context.subjectId ? "正在匹配弹幕…" : "缺少 Bangumi 条目 ID，可手动选择弹幕源"}</div>
          </div>
          <button class="btn small" type="button" data-action="danmaku-source">弹幕源</button>
        </div>
        <div class="dm-row">
          <span>显示弹幕</span>
          <button class="switch ${prefs.enabled ? "on" : ""}" type="button" role="switch" aria-pressed="${prefs.enabled}" data-action="danmaku-toggle"></button>
        </div>
        <label class="dm-row">
          <span>字号</span>
          <input id="dm-font" type="range" min="14" max="36" step="1" value="${prefs.fontSize}" />
          <b id="dm-font-value">${prefs.fontSize} px</b>
        </label>
        <label class="dm-row">
          <span>不透明度</span>
          <input id="dm-opacity" type="range" min="20" max="100" step="5" value="${Math.round(prefs.opacity * 100)}" />
          <b id="dm-opacity-value">${Math.round(prefs.opacity * 100)}%</b>
        </label>
        <label class="dm-row">
          <span>滚动时长</span>
          <input id="dm-speed" type="range" min="5" max="20" step="1" value="${prefs.speed}" />
          <b id="dm-speed-value">${prefs.speed} 秒</b>
        </label>
        <div class="dm-actions">
          ${cacheButton}
          <button class="btn small ghost" type="button" data-action="danmaku-reload">重新加载弹幕</button>
        </div>
      </div>`;
  }

  function playerCommentsTemplate() {
    return `<div class="ep-comments" id="player-comments">
      <div class="player-empty muted small">打开「评论」标签后加载本集评论。</div>
    </div>`;
  }

  function playerPanelTemplate(context, options = {}) {
    if (!context) return "";
    const online = context.kind === "online";
    const embed = !!context.embed;
    const tabs = [["episodes", "选集"]];
    tabs.push(["comments", "评论"]);
    if (!embed) tabs.push(["danmaku", "弹幕"]);
    if (!online && !options.hideInfo) tabs.push(["info", "信息"]);
    const pendingSources = Array.isArray(options.pendingSources) ? options.pendingSources : [];
    const pendingPlaceholders = !online && !!options.pending && !((context.episodes || []).length);
    const episodeBody = online
      ? onlineEpisodeListTemplate(context)
      : (pendingPlaceholders && detailEpisodeNumbers(context).length)
        ? pendingEpisodeListTemplate(context, pendingSources)
        : (pendingSources.length ? pendingSourcesTemplate(pendingSources) : localEpisodeListTemplate(context, !!options.pending));
    const bodies = {
      episodes: episodeBody,
      comments: playerCommentsTemplate(),
      danmaku: danmakuPanelTemplate(context),
      info: online ? "" : playerLocalInfoTemplate(context),
    };
    return `
      <aside class="player-panel" aria-label="播放选集">
        <div class="player-tabs" role="tablist">
          ${tabs.map(([key, label], index) => `<button class="player-tab ${index === 0 ? "is-active" : ""}" type="button" role="tab" aria-selected="${index === 0}" data-action="player-tab" data-tab="${key}">${label}</button>`).join("")}
        </div>
        <div class="player-panel-body">
          ${tabs.map(([key], index) => `<div class="player-tab-panel ${index === 0 ? "" : "hidden"}" data-panel="${key}" ${key === "episodes" ? 'id="player-episodes"' : ""}>${bodies[key] || ""}</div>`).join("")}
        </div>
      </aside>`;
  }

  function playerCollectionLabel(type) {
    const found = collectionTypes.find(([value]) => Number(value) === Number(type));
    return found ? found[1] : "";
  }

  function playerCollectionType() {
    const local = (state.detail && state.detail.local) || {};
    const explicit = Number(state.detail && state.detail.collectionType);
    if (explicit > 0) return explicit;
    const cached = Number(local.collection_type);
    if (cached > 0) return cached;
    return local.bangumi_name || (state.detail && state.detail.subscribed) ? 3 : 0;
  }

  function playerControlsTemplate(context) {
    if (!context) return "";
    const prefs = playerPrefs();
    const embed = !!context.embed;
    const index = playerCurrentEpisodeIndex(context);
    const total = playerEpisodeCount(context);
    const prevDisabled = index <= 0;
    const nextDisabled = index < 0 || index >= total - 1;
    const pip = supportsPictureInPicture();
    const collectionType = playerCollectionType();
    const collectionLabel = playerCollectionLabel(collectionType);
    const heartTitle = collectionType ? `收藏状态：${collectionLabel}（点击切换）` : "设置追番 / 收藏状态";
    const heart = `<button class="circle-icon-btn heart-btn ${collectionType ? "is-active" : ""}" type="button" data-action="player-add-subscription" data-status="${collectionType}" title="${heartTitle}" aria-label="${heartTitle}" aria-pressed="${collectionType ? "true" : "false"}">${heartIcon}</button>`;
    return `
      <div class="player-controls">
        <button class="btn small" type="button" data-action="player-prev" ${prevDisabled ? "disabled" : ""}>⏮ 上一集</button>
        <button class="btn small" type="button" data-action="player-next" ${nextDisabled ? "disabled" : ""}>下一集 ⏭</button>
        ${embed ? "" : `
        <span class="player-controls-sep"></span>
        <select class="player-select" id="player-rate" aria-label="播放倍速">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => `<option value="${rate}" ${rate === prefs.rate ? "selected" : ""}>倍速 ${rate}x</option>`).join("")}</select>
        <div class="player-fit-group" role="group" aria-label="画面比例">
          <button class="seg-btn ${prefs.fit === "contain" ? "active" : ""}" type="button" data-action="player-fit" data-fit="contain" title="适应：完整显示画面">适应</button>
          <button class="seg-btn ${prefs.fit === "cover" ? "active" : ""}" type="button" data-action="player-fit" data-fit="cover" title="填充：铺满播放器，可能裁切">填充</button>
          <button class="seg-btn ${prefs.fit === "fill" ? "active" : ""}" type="button" data-action="player-fit" data-fit="fill" title="拉伸：铺满播放器，画面变形">拉伸</button>
        </div>
        <button class="btn small" type="button" data-action="player-fullscreen">全屏</button>
        ${pip ? `<button class="btn small" type="button" data-action="player-pip">画中画</button>` : ""}
        ${context.kind === "local" || context.kind === "openlist" ? `<button class="circle-icon-btn" type="button" data-action="player-reload" title="重新加载视频" aria-label="重新加载视频">${reloadIcon}</button>` : ""}
        ${context.kind === "online" ? `<button class="btn small" type="button" data-action="player-reload">重新解析</button>` : ""}
        `}
        <span class="player-controls-sep"></span>
        ${heart}
      </div>`;
  }

  function detailPlayerContext() {
    const local = state.detail.local || {};
    const subject = state.detail.subject || {};
    const name = local.bangumi_name || local.name || state.detail.name || "本地视频";
    const episodes = localPlayerEntries()
      .map((episode) => {
        const entry = local.player[episode] || {};
        const label = formatEpisodeNumber(episode);
        return { episode: label, number: Number(episode) || 0, path: entry.path || "", title: `${name} EP${label}`, kind: entry.kind || "" };
      })
      .filter((entry) => entry.path);
    return {
      kind: "local",
      name,
      displayName: subject.name_cn || subject.name || local.display_name || name,
      cover: (subject.images && (subject.images.large || subject.images.common)) || local.cover || "",
      episodes,
      openListCount: episodes.filter((entry) => entry.kind === "openlist").length,
      subjectId: Number(state.detail.subjectId) || Number(local.subject_id) || 0,
      total: Math.max(
        detailEpisodeTotal(subject),
        Number(subject.total_episodes) || 0,
        Number(local.total_episodes) || 0,
        Number(local.eps) || 0
      ),
      current: "",
      currentPath: "",
      episode: 0,
    };
  }

  function currentWatchSubjectId() {
    return Number(state.watch && state.watch.subjectId)
      || Number(state.detail && state.detail.subjectId)
      || Number(state.detail && state.detail.local && state.detail.local.subject_id)
      || 0;
  }

  function onlinePlayerContext(roadIndex, episodeIndex, episodeNumber) {
    const source = state.watch.selected || {};
    const detail = state.detail || {};
    const detailSubject = detail.subject || {};
    return {
      kind: "online",
      name: state.watch.name || "",
      displayName: state.watch.displayName || (detailSubject.name_cn || detailSubject.name) || state.watch.name || "",
      cover: state.watch.cover || (detailSubject.images && (detailSubject.images.large || detailSubject.images.common)) || "",
      rule: source.rule || "",
      sourceName: source.name || "",
      animeSource: source.source || "",
      sourceIndex: (state.watch.sources || []).indexOf(source),
      roads: state.watch.roads || [],
      roadIndex: Number(roadIndex) || 0,
      episodeIndex: Number(episodeIndex) || 0,
      episode: Number(episodeNumber) || (Number(episodeIndex) + 1) || 0,
      subjectId: currentWatchSubjectId(),
      auto: !!(state.watch && state.watch.auto),
    };
  }

  function openDetailEpisode(target) {
    const context = detailPlayerContext();
    context.current = formatEpisodeNumber(target.dataset.episode || "");
    context.currentPath = target.dataset.path || "";
    const entry = (context.episodes || []).find((item) => String(item.path) === String(context.currentPath));
    context.episode = Number(target.dataset.episode) || (entry && entry.number) || 0;
    openPlayer(target.dataset.path, target.dataset.title, false, context);
  }

  async function playLocalFile(path) {
    if (!path) throw new Error("缺少本地文件路径");
    pauseVideoPlayback();
    const result = await api("/api/admin/play-local", {
      method: "POST",
      body: { path },
      admin: true,
    });
    toast(`已用本地播放器打开${result.command ? `：${result.command}` : ""}`, "good", 5200);
  }

  function playerEpisodeLabel(title) {
    const text = String(title || "");
    const match = text.match(/第\s*([0-9]+(?:\.[0-9]+)?)\s*[集话話]/) || text.match(/\bEP?\s*0*([0-9]+(?:\.[0-9]+)?)\b/i);
    return match ? `第 ${formatEpisodeNumber(match[1])} 集` : "";
  }

  function disposePlayerKeys() {
    if (playerKeyHandler) {
      document.removeEventListener("keydown", playerKeyHandler);
      playerKeyHandler = null;
    }
  }

  function bindPlayerKeys(video) {
    disposePlayerKeys();
    playerKeyHandler = (event) => {
      const tag = (event.target && event.target.tagName) || "";
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
      if (!document.body.contains(video)) return;
      // Space must always control playback, even when a button still has
      // focus after clicking it. Blur the button so its keyup activation does
      // not fire in addition to our toggle.
      if (event.key === " " || event.code === "Space") {
        event.preventDefault();
        if (event.repeat) return;
        const active = document.activeElement;
        if (active && active.tagName === "BUTTON") {
          try { active.blur(); } catch (_) {}
        }
        if (video.paused) video.play().catch(() => {});
        else video.pause();
        return;
      }
      if (tag === "BUTTON" && event.key === "Enter") return;
      switch (event.key) {
        case " ": // handled above; kept for completeness
          break;
        case "Escape": {
          const wrap = video.closest(".player-wrap");
          if (wrap && wrap.classList.contains("is-pseudo-fullscreen")) {
            event.preventDefault();
            wrap.classList.remove("is-pseudo-fullscreen");
            document.body.classList.remove("player-pseudo-fullscreen");
            resizePlayerDanmaku();
          }
          break;
        }
        case "ArrowLeft":
          event.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 5);
          break;
        case "ArrowRight":
          event.preventDefault();
          video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 5);
          break;
        case "ArrowUp":
          event.preventDefault();
          video.volume = Math.min(1, video.volume + 0.1);
          break;
        case "ArrowDown":
          event.preventDefault();
          video.volume = Math.max(0, video.volume - 0.1);
          break;
        case "f":
        case "F":
          event.preventDefault();
          togglePlayerFullscreen();
          break;
        case "m":
        case "M":
          event.preventDefault();
          video.muted = !video.muted;
          break;
        case "p":
        case "P":
          event.preventDefault();
          togglePictureInPicture(video);
          break;
      }
    };
    document.addEventListener("keydown", playerKeyHandler);
  }

  async function togglePictureInPicture(video) {
    if (!video) return;
    try {
      if (typeof video.webkitSetPresentationMode === "function" && !document.pictureInPictureEnabled) {
        const mode = video.webkitPresentationMode;
        video.webkitSetPresentationMode(mode === "picture-in-picture" ? "inline" : "picture-in-picture");
        return;
      }
      if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch (err) {
      toast((err && err.message) || "无法开启画中画", "warn");
    }
  }

  async function togglePlayerFullscreen() {
    const video = document.getElementById("player-video");
    if (!video) return;
    // Fullscreen the wrapper rather than the <video> element so the canvas
    // danmaku layer stays visible. The native iOS video fullscreen API cannot
    // render overlays, so a fixed-position fallback is used when the browser
    // does not allow element fullscreen.
    const wrap = video.closest(".player-wrap") || video;
    if (wrap.classList.contains("is-pseudo-fullscreen")) {
      wrap.classList.remove("is-pseudo-fullscreen");
      document.body.classList.remove("player-pseudo-fullscreen");
      resizePlayerDanmaku();
      return;
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (wrap.requestFullscreen) {
        await wrap.requestFullscreen();
        resizePlayerDanmaku();
        return;
      }
    } catch (_) {}
    wrap.classList.add("is-pseudo-fullscreen");
    document.body.classList.add("player-pseudo-fullscreen");
    resizePlayerDanmaku();
  }

  function resizePlayerDanmaku() {
    const layer = state.danmakuLayer;
    if (!layer) return;
    requestAnimationFrame(() => {
      try { layer.resize(); } catch (_) {}
    });
    setTimeout(() => {
      try { layer.resize(); } catch (_) {}
    }, 120);
  }

  document.addEventListener("fullscreenchange", resizePlayerDanmaku);
  document.addEventListener("webkitfullscreenchange", resizePlayerDanmaku);
  // If the user used the browser's native <video> fullscreen button, switch
  // the fullscreen target to the wrapper so the danmaku canvas stays visible.
  document.addEventListener("fullscreenchange", () => {
    const video = document.getElementById("player-video");
    if (!video || document.fullscreenElement !== video) return;
    const wrap = video.closest(".player-wrap");
    if (wrap && wrap.requestFullscreen) {
      wrap.requestFullscreen().catch(() => {
        toast("当前浏览器不支持带弹幕的原生全屏，请使用播放器控制栏的全屏按钮", "warn", 5200);
      });
    }
  });

  async function stepPlayer(delta) {
    const context = state.playerContext;
    if (!context) return;
    if (context.kind === "online") {
      const road = (context.roads || [])[context.roadIndex] || {};
      const index = Number(context.episodeIndex) || 0;
      const next = index + delta;
      if (next < 0 || next >= (road.urls || []).length) return;
      await playWatchEpisode(context.roadIndex, next);
      return;
    }
    const episodes = Array.isArray(context.episodes) ? context.episodes : [];
    if (!episodes.length) return;
    const index = playerCurrentEpisodeIndex(context);
    const next = index < 0 ? (delta > 0 ? 0 : episodes.length - 1) : index + delta;
    const entry = episodes[next];
    if (!entry || !entry.path) return;
    const label = formatEpisodeNumber(entry.episode || next + 1);
    openPlayer(entry.path, entry.title || `第 ${label} 集`, false, {
      ...context,
      current: label,
      currentPath: entry.path,
      episode: Number(entry.number) || Number(entry.episode) || next + 1,
      danmakuCached: !!entry.danmaku_cached,
      danmakuCount: Number(entry.danmaku_count) || 0,
    });
  }

  function bindPlayerEpisodeControls() {
    const roadSelect = document.getElementById("player-road-select");
    if (roadSelect) {
      roadSelect.addEventListener("change", () => {
        const current = state.playerContext;
        if (!current || current.kind !== "online") return;
        const roadIndex = Number(roadSelect.value) || 0;
        const road = (current.roads || [])[roadIndex] || {};
        const episodeIndex = Math.min(Number(current.episodeIndex) || 0, Math.max(0, (road.urls || []).length - 1));
        playWatchEpisode(roadIndex, episodeIndex);
      });
    }
    const sourceSelect = document.getElementById("player-source-select");
    if (sourceSelect) {
      sourceSelect.addEventListener("change", () => {
        const current = state.playerContext;
        if (!current || current.kind !== "online") return;
        switchWatchSource(Number(sourceSelect.value), { episodeIndex: Number(current.episodeIndex) || 0 });
      });
    }
  }

  function refreshPlayerEpisodePanel() {
    const panel = document.getElementById("player-episodes");
    const context = state.playerContext;
    if (!panel || !context) return;
    const scroller = panel.closest(".player-panel-body");
    const scrollTop = scroller ? scroller.scrollTop : 0;
    const pendingSources = context.kind === "local" && state.playerPending
      ? cachedWatchSourcesFor((state.watch && state.watch.name) || (state.detail ? detailName() : ""))
      : [];
    const pendingNumbers = context.kind !== "online" && state.playerPending ? detailEpisodeNumbers(context) : [];
    panel.innerHTML = pendingNumbers.length
      ? pendingEpisodeListTemplate(context, pendingSources)
      : pendingSources.length
        ? pendingSourcesTemplate(pendingSources)
        : context.kind === "online"
          ? onlineEpisodeListTemplate(context)
          : localEpisodeListTemplate(context, !!state.playerPending);
    bindPlayerEpisodeControls();
    if (scroller) scroller.scrollTop = scrollTop;
  }

  // Record playback position so the history page can resume online and local
  // episodes. Progress is written at most every 10 seconds and on pause/end.
  function bindPlayerHistory(video, context, title) {
    if (!video || !context || context.noHistory) return;
    const isOnline = context.kind === "online";
    const identity = {
      kind: isOnline ? "online" : "offline",
      subject_id: Number(context.subjectId) || 0,
      bangumi_name: context.name || "",
      display_name: context.displayName || context.name || "",
      cover: context.cover || "",
      episode: Math.max(0, Math.floor(Number(context.episode) || 0)),
      episode_title: title || "",
      source: isOnline ? (context.rule || "online") : "local",
      source_name: isOnline ? (context.sourceName || "") : "本地缓存",
      road: Number(context.roadIndex) || 0,
      episode_index: isOnline ? (Number(context.episodeIndex) || 0) : -1,
      source_url: isOnline ? (context.animeSource || "") : "",
      media_path: isOnline ? "" : (context.currentPath || ""),
    };
    if (!identity.episode || !identity.bangumi_name) return;
    let lastSavedAt = 0;
    let saving = false;
    const save = (force = false) => {
      if (saving) return;
      const now = Date.now();
      if (!force && now - lastSavedAt < 10000) return;
      const position = Number(video.currentTime) || 0;
      if (!Number.isFinite(position) || position < 3) return;
      const duration = Number(video.duration);
      const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
      const progress = total > 0 && position >= total - 15 ? 0 : position;
      lastSavedAt = now;
      saving = true;
      api("/api/history", {
        method: "POST",
        body: { ...identity, progress, duration: total, updated_time: Math.floor(now / 1000) },
        timeout: 12000,
      }).catch(() => {}).finally(() => { saving = false; });
    };
    video.addEventListener("timeupdate", () => save(false));
    video.addEventListener("pause", () => save(true));
    video.addEventListener("ended", () => save(true));
    const query = new URLSearchParams({
      kind: identity.kind,
      subject_id: String(identity.subject_id),
      name: identity.bangumi_name,
      episode: String(identity.episode),
      source: identity.source,
    });
    video.addEventListener("loadedmetadata", async () => {
      try {
        const payload = await api(`/api/history/progress?${query.toString()}`, { timeout: 12000 });
        const saved = payload && payload.item;
        const position = Number(saved && saved.progress) || 0;
        if (position <= 5) return;
        const total = Number(video.duration);
        if (Number.isFinite(total) && total > 0 && position >= total - 5) return;
        video.currentTime = position;
        toast(`已定位到上次观看位置 ${formatClock(position)}`, "info", 2600);
      } catch (_) {}
    }, { once: true });
  }

  // Render the player page immediately when "开始观看" is pressed, before any
  // history/source request finishes. The real player replaces this view once a
  // source has been selected, so the click feels instant even on slow networks.
  function openPlayerPending(title, context, options = {}) {
    stopVideoPlayback();
    modal.classList.remove("detail-fullscreen");
    modalBody.classList.add("player-mode", "player-immersive");
    modal.classList.add("player-mode", "player-immersive");
    state.playerContext = context || null;
    state.playerPending = true;
    if (!modal.open && !modal.hasAttribute("open")) openDialog(modal);
    const errorText = String(options.error || "");
    const body = errorText
      ? `<div class="player-pending is-error">
          <div class="player-pending-title">暂时无法自动播放</div>
          <p class="muted small">${esc(errorText)}</p>
          <div class="chips">
            ${options.manualName ? `<button class="btn small primary" type="button" data-action="watch-online" data-name="${esc(options.manualName)}">手动选择来源</button>` : ""}
            <button class="btn small" type="button" data-action="player-back">返回详情</button>
          </div>
        </div>`
      : `<div class="player-pending">
          <span class="spin"></span>
          <div class="muted small">${esc(options.message || "正在选择播放来源…")}</div>
        </div>`;
    // Build the complete player page up front exactly like entering a cached
    // video, except the video area shows a loading indicator. Only the source
    // itself is still being fetched.
    const localContext = !state.playerContext || state.playerContext.kind === "local";
    const localEpisodes = (state.playerContext && Array.isArray(state.playerContext.episodes)) ? state.playerContext.episodes : [];
    const pendingSources = !errorText && localContext && !localEpisodes.length ? cachedWatchSourcesFor(title) : [];
    const panel = playerPanelTemplate(state.playerContext, { hideInfo: true, pending: !errorText, pendingSources });
    const controls = playerControlsTemplate(state.playerContext);
    const current = state.playerContext || {};
    const contextBadge = !state.playerContext ? "" : state.playerContext.kind === "online"
      ? `<span class="badge good">${esc(state.playerContext.rule || "在线")}${state.playerContext.sourceName ? ` · ${esc(state.playerContext.sourceName)}` : ""}</span>`
      : Number(current.openListCount) > 0
        ? `<span class="badge good">${(current.episodes || []).length - Number(current.openListCount)} 本地 · ${Number(current.openListCount)} 网盘</span>`
        : `<span class="badge good">已缓存 ${(current.episodes || []).length} 集</span>`;
    modalBody.innerHTML = `
      <div class="player-page">
        <div class="player-page-head">
          <button class="btn small" type="button" data-action="player-back" aria-label="返回" title="返回">←</button>
          <div class="player-head-info">
            <h2>${esc(title || "播放")}</h2>
            <div class="player-head-badges"><span class="badge">正在加载播放来源</span>${contextBadge}</div>
          </div>
          <div class="spacer"></div>
          <div class="player-head-actions">
            <button class="btn small" type="button" data-action="player-back">返回详情</button>
          </div>
        </div>
        <div class="player-layout ${panel ? "" : "no-panel"}">
          <div class="player-main">
            <div class="player-wrap">${body}</div>
            ${controls}
            <div class="player-meta">${errorText ? "可手动选择来源，或返回详情页。" : "正在后台搜索并测试播放来源，选中后会自动开始播放。"}</div>
            <div class="panel player-fallback hidden" id="player-fallback"></div>
          </div>
          ${panel}
        </div>
      </div>`;
    bindPlayerEpisodeControls();
    startWatchDownloadPolling();
    // Warm the comments tab while the source search runs so the panel is
    // already populated when the viewer opens it.
    if (Number(current.subjectId) > 0) ensurePlayerComments().catch(() => {});
  }

  function openPlayer(path, title, absolute = false, context = null) {
    stopVideoPlayback();
    modal.classList.remove("detail-fullscreen");
    modalBody.classList.add("player-mode");
    modal.classList.add("player-mode");
    state.playerContext = context && (context.kind === "online" || Array.isArray(context.episodes)) ? context : null;
    const online = !!(state.playerContext && state.playerContext.kind === "online");
    const embed = !!(state.playerContext && state.playerContext.embed);
    // Both local and online playback use the full-bleed player layout so the
    // video always fills the available frame (the left nav rail stays visible).
    modalBody.classList.add("player-immersive");
    modal.classList.add("player-immersive");
    const prefs = playerPrefs();
    const episodeLabel = playerEpisodeLabel(title);
    const episodeBadge = episodeLabel ? `<span class="badge good">${esc(episodeLabel)}</span>` : "";
    const embedBadge = embed ? '<span class="badge warn">网页播放</span>' : "";
    const contextBadge = !state.playerContext ? "" : state.playerContext.kind === "online"
      ? `<span class="badge good">${esc(state.playerContext.rule || "在线")}${state.playerContext.sourceName ? ` · ${esc(state.playerContext.sourceName)}` : ""}</span>`
      : state.playerContext.kind === "openlist"
        ? `<span class="badge good">OpenList ${state.playerContext.episodes.length} 集</span>`
        : Number(state.playerContext.openListCount) > 0
          ? `<span class="badge good">${state.playerContext.episodes.length - Number(state.playerContext.openListCount)} 本地 · ${Number(state.playerContext.openListCount)} 网盘</span>`
          : `<span class="badge good">已缓存 ${state.playerContext.episodes.length} 集</span>`;
    const isAbsolute = absolute || /^https?:\/\//i.test(path) || /^\/(?:kazumi-files|bangumi)\//.test(path) || /^\/api\/openlist\/stream(?:\?|$)/.test(path);
    let src = isAbsolute ? path : `/bangumi${path.startsWith("/") ? "" : "/"}${path}`;
    if (!/^https?:\/\//i.test(src)) {
      src = encodePathSegments(src);
    }
    const isHLS = /\.m3u8(\?|$)/i.test(src);
    const localPath = (!absolute || /^\/(?:bangumi|kazumi-files)\//.test(path)) && !/^\/api\/openlist\/stream(?:\?|$)/.test(path) ? path : "";
    const localButton = localPath ? `<button class="btn small" type="button" data-action="play-local-player" data-path="${esc(localPath)}">本地播放器</button>` : "";
    const panel = playerPanelTemplate(state.playerContext);
    modalBody.innerHTML = `
      <div class="player-page">
        <div class="player-page-head">
          <button class="btn small" type="button" data-action="player-back" aria-label="返回" title="返回">←</button>
          <div class="player-head-info">
            <h2>${esc(title || "播放")}</h2>
            <div class="player-head-badges">${episodeBadge}${embedBadge}${contextBadge}</div>
          </div>
          <div class="spacer"></div>
          <div class="player-head-actions">
            ${localButton}
            <button class="btn small" type="button" data-action="player-open-window" data-src="${esc(src)}">新窗口打开</button>
          </div>
        </div>
        <div class="player-layout ${panel ? "" : "no-panel"}">
          <div class="player-main">
            <div class="player-wrap ${embed ? "player-embed-wrap" : ""}">${embed
              ? `<iframe class="player player-embed" src="${esc(src)}" allow="autoplay; fullscreen; picture-in-picture" referrerpolicy="no-referrer" allowfullscreen></iframe>`
              : `<video class="player" id="player-video" controls controlslist="nofullscreen nodownload noremoteplayback" autoplay playsinline preload="metadata"></video>`}</div>
            ${playerControlsTemplate(state.playerContext)}
            <div class="player-meta">${embed
              ? "该来源通过网页播放器直接播放，进度记录、弹幕和倍速控制可能不可用；如无法播放可点「新窗口打开」。"
              : isHLS ? "HLS 流媒体需要浏览器支持；已尝试使用 hls.js。" : "浏览器不支持的格式（如 MKV）请使用新窗口打开或本地播放器。"}</div>
            <div class="panel player-fallback hidden" id="player-fallback"></div>
          </div>
          ${panel}
        </div>
      </div>
    `;
    if (!modal.open && !modal.hasAttribute("open")) openDialog(modal);
    resetPlayerComments(state.playerContext);
    // Prefetch this episode's comments in the background; the cached payload
    // makes the 评论 tab instant instead of waiting for Bangumi.
    if (state.playerContext && Number(state.playerContext.subjectId) > 0) ensurePlayerComments().catch(() => {});
    bindPlayerEpisodeControls();
    startWatchDownloadPolling();
    if (embed) {
      // The external player owns the iframe. Keyboard shortcuts and the
      // danmaku overlay cannot reach into it, so only the sidebar controls
      // (episodes / sources / comments) stay active.
      return;
    }
    const video = document.getElementById("player-video");
    if (!video) return;
    video.style.objectFit = prefs.fit;
    bindPlayerHistory(video, state.playerContext, title);
    const rateSelect = document.getElementById("player-rate");
    if (rateSelect) {
      rateSelect.addEventListener("change", () => {
        const rate = Number(rateSelect.value) || 1;
        try { video.playbackRate = rate; } catch (_) {}
        savePlayerPrefs({ rate });
      });
      if (prefs.rate !== 1) {
        video.addEventListener("loadedmetadata", () => { try { video.playbackRate = prefs.rate; } catch (_) {} }, { once: true });
      }
    }
    const playerWrap = modalBody.querySelector(".player-wrap");
    if (playerWrap) {
      state.danmakuLayer = new DanmakuLayer(video, playerWrap);
      bindDanmakuSettings();
      loadPlayerDanmaku(state.playerContext);
    }
    bindPlayerKeys(video);
    let errorHandler = null;
    const showPlayerFallback = (message) => {
      const fallback = document.getElementById("player-fallback");
      if (!fallback) return;
      fallback.innerHTML = `
        <div class="title">${esc(title || "视频")}${episodeLabel ? ` · ${esc(episodeLabel)}` : ""}</div>
        <p class="muted small" style="margin:6px 0 10px">${esc(message || "浏览器无法直接播放这个格式（常见于 MKV / HEVC）。可以改用本地播放器，或手动在新窗口打开。")}</p>
        <div class="chips">
          ${localPath ? `<button class="btn small primary" data-action="play-local-player" data-path="${esc(localPath)}">本地播放器</button>` : ""}
          <button class="btn small" data-action="player-open-window" data-src="${esc(src)}">新窗口打开</button>
        </div>`;
      fallback.classList.remove("hidden");
    };
    const attach = () => {
      if (errorHandler) {
        try { video.removeEventListener("error", errorHandler); } catch (_) {}
      }
      const onError = () => {
        try {
          video.removeEventListener("error", onError);
          const context = state.playerContext;
          // Auto-selected sources are tested on the player page itself: when
          // one cannot play, try the next matching source for the same
          // episode before showing the manual fallback.
          if (context && context.kind === "online" && context.auto) {
            toast("当前来源无法播放，正在自动测试下一个来源…", "warn", 3600);
            autoPlayNextSource(context).then((switched) => {
              if (!switched) showPlayerFallback("已测试所有可用来源，但都无法在浏览器中直接播放。可以使用本地播放器或新窗口打开。");
            }).catch(() => showPlayerFallback());
            return;
          }
          // The detail page's main watch button prefers a cached local file.
          // Browsers cannot decode every container/codec, so when the local
          // file fails, fall back to the automatic online-search flow instead
          // of leaving a dead player on screen.
          if (context && context.kind === "local" && context.localAutoFallback) {
            const autoName = String(context.name || (state.detail ? detailName() : "") || "").trim();
            const autoEpisode = Math.max(1, Math.floor(Number(context.autoEpisode || context.episode) || 1));
            toast("本地文件无法直接播放，正在自动测试在线来源…", "warn", 3600);
            startWatchingAuto(autoName, autoEpisode).then((switched) => {
              if (!switched) showPlayerFallback("本地文件无法在浏览器中直接播放，在线来源也不可用。可以使用本地播放器或新窗口打开。");
            }).catch(() => showPlayerFallback());
            return;
          }
          // Never jump to a new tab on our own: show the episode and let the
          // viewer choose the fallback (external player or manual new window).
          showPlayerFallback();
          toast("该视频无法在浏览器中直接播放，请选择本地播放器或新窗口打开", "warn", 5600);
        } catch (_) {}
      };
      errorHandler = onError;
      video.addEventListener("error", onError);
      if (isHLS && window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls();
        hls.loadSource(src);
        hls.attachMedia(video);
        state.player = { video, hls };
      } else {
        video.src = src;
        state.player = { video };
      }
    };
    // 重新加载当前视频：保留播放进度，重新建立缓冲/解析（本地视频卡住时使用）。
    state.playerReload = () => {
      const time = Number(video.currentTime) || 0;
      const resume = !video.paused;
      if (state.player && state.player.hls) {
        try { state.player.hls.destroy(); } catch (_) {}
      }
      try { video.pause(); } catch (_) {}
      video.removeAttribute("src");
      try { video.load(); } catch (_) {}
      if (time > 0 || resume) {
        video.addEventListener("loadedmetadata", () => {
          try {
            if (time > 0) {
              const duration = Number(video.duration);
              video.currentTime = Number.isFinite(duration) && duration > 0 ? Math.min(time, duration) : time;
            }
          } catch (_) {}
          if (resume) video.play().catch(() => {});
        }, { once: true });
      }
      attach();
    };
    if (isHLS && !window.Hls && !window.__hlsLoading) {
      window.__hlsLoading = true;
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js";
      script.onload = () => { window.__hlsLoading = false; attach(); };
      script.onerror = () => { window.__hlsLoading = false; attach(); };
      document.head.appendChild(script);
      return;
    }
    attach();
  }

  function bindDanmakuSettings() {
    const layer = state.danmakuLayer;
    if (!layer) return;
    const font = document.getElementById("dm-font");
    const opacity = document.getElementById("dm-opacity");
    const speed = document.getElementById("dm-speed");
    if (font) {
      font.addEventListener("input", () => {
        const value = Number(font.value) || 22;
        layer.setConfig({ fontSize: value });
        const label = document.getElementById("dm-font-value");
        if (label) label.textContent = `${value} px`;
      });
    }
    if (opacity) {
      opacity.addEventListener("input", () => {
        const value = Math.min(100, Math.max(20, Number(opacity.value) || 80));
        layer.setConfig({ opacity: value / 100 });
        const label = document.getElementById("dm-opacity-value");
        if (label) label.textContent = `${value}%`;
      });
    }
    if (speed) {
      speed.addEventListener("input", () => {
        const value = Number(speed.value) || 10;
        layer.setConfig({ speed: value });
        const label = document.getElementById("dm-speed-value");
        if (label) label.textContent = `${value} 秒`;
      });
    }
  }

  function setDanmakuDesc(text) {
    const desc = document.getElementById("dm-desc");
    if (desc) desc.textContent = text || "";
  }

  function setDanmakuCacheState(cached, count = 0) {
    const badge = document.getElementById("dm-cache-badge");
    if (badge) {
      badge.style.display = cached ? "" : "none";
      badge.textContent = cached ? `● 弹幕已缓存${Number(count) > 0 ? ` ${Number(count)} 条` : ""}` : "● 弹幕已缓存";
    }
    const button = document.getElementById("dm-cache-button");
    if (button) button.textContent = cached ? "更新本地缓存" : "缓存到本地";
    if (state.playerContext) {
      state.playerContext.danmakuCached = !!cached;
      state.playerContext.danmakuCount = Number(count) || 0;
    }
  }

  async function loadPlayerDanmaku(context, force = false) {
    const layer = state.danmakuLayer;
    if (!layer) return;
    if (!context) {
      setDanmakuDesc("当前页面无法加载弹幕");
      return;
    }
    const subjectId = Number(context.subjectId) || 0;
    const episode = Math.max(0, Math.floor(Number(context.episode) || 0));
    if (!subjectId || !episode) {
      setDanmakuDesc(subjectId ? "缺少分集编号，可手动选择弹幕源" : "缺少 Bangumi 条目 ID，可手动选择弹幕源");
      return;
    }
    const key = `${subjectId}:${episode}`;
    if (!force && state.danmakuLoadedFor === key) return;
    state.danmakuLoadedFor = key;
    setDanmakuDesc("正在加载弹幕…");
    try {
      const query = new URLSearchParams({ bangumiId: String(subjectId), episode: String(episode) });
      if (context.name) query.set("keyword", context.name);
      if (context.currentPath) query.set("path", context.currentPath);
      if (force) query.set("refresh", "1");
      const payload = await api(`/api/danmaku?${query.toString()}`, { timeout: 20000 });
      const items = Array.isArray(payload.items) ? payload.items : [];
      layer.load(items);
      setDanmakuCacheState(!!payload.cached, items.length);
      if (items.length) {
        setDanmakuDesc(`共 ${items.length} 条${payload.cached ? "（本地缓存）" : ""}`);
      } else if (payload.cached) {
        setDanmakuDesc("本地缓存的弹幕为空，可手动选择其他弹幕源");
      } else if (payload.reason === "dandan_bangumi_not_found") {
        setDanmakuDesc("自动匹配未找到弹幕，可手动选择弹幕源");
      } else {
        setDanmakuDesc("这一集还没有弹幕，可手动选择其他弹幕源");
      }
    } catch (err) {
      state.danmakuLoadedFor = "";
      setDanmakuDesc("弹幕加载失败");
      toast(`弹幕加载失败：${err.message || String(err)}`, "warn", 5200);
    }
  }

  // Cache the current local episode's danmaku without touching the video. The
  // backend writes <episode>.danmaku.json next to the media file, which the
  // player will use automatically on the next open (even offline).
  async function cacheCurrentDanmaku() {
    const context = state.playerContext;
    const path = danmakuCacheablePath(context && context.currentPath);
    if (!context || !path) {
      toast("只有 Kazumi 下载目录中的视频可以单独缓存弹幕", "warn");
      return;
    }
    showLoading("正在缓存弹幕…");
    try {
      const payload = await api("/api/admin/kazumi/danmaku/cache", {
        method: "POST",
        body: {
          path,
          name: context.name || "",
          bangumi_id: Number(context.subjectId) || 0,
          episode: Math.max(0, Math.floor(Number(context.episode) || 0)),
        },
        admin: true,
        timeout: 35000,
      });
      const count = Number(payload && payload.count) || 0;
      setDanmakuCacheState(true, count);
      markFileDanmakuCached(path, count);
      state.danmakuLoadedFor = "";
      await loadPlayerDanmaku(context, false);
      toast(`弹幕已缓存到本地${count ? `（${count} 条）` : ""}`, "good");
    } catch (err) {
      toast(`缓存弹幕失败：${err.message || String(err)}`, "warn", 5200);
    } finally {
      hideLoading();
    }
  }

  function resetPlayerComments(context) {
    const episode = Math.max(0, Math.floor(Number(context && context.episode) || 0));
    state.playerComments = {
      episode,
      loaded: false,
      ascending: false,
      items: [],
      info: null,
      episodes: null,
      picker: false,
      loading: false,
      subjectId: Number(context && context.subjectId) || 0,
      lookupTried: false,
    };
    const panel = document.getElementById("player-comments");
    if (panel) panel.innerHTML = `<div class="player-empty muted small">打开「评论」标签后加载本集评论。</div>`;
  }

  // Bangumi comments are BBCode ("吐槽"). Kazumi renders them with an inline
  // BBCode reader that also shows [img] attachments, so mirror that here while
  // escaping every piece of user text before it reaches innerHTML.
  function bbSafeURL(value) {
    let raw = String(value == null ? "" : value).trim();
    if (!raw) return "";
    if (raw.startsWith("//")) raw = "https:" + raw;
    if (!/^https?:\/\//i.test(raw) && !/^\/[^/]/.test(raw)) return "";
    return raw;
  }

  function bbColor(value) {
    const raw = String(value || "").trim();
    if (/^#[0-9a-f]{3,8}$/i.test(raw)) return raw;
    if (/^[a-z]{3,20}$/i.test(raw)) return raw.toLowerCase();
    return "";
  }

  function bbSize(value) {
    const raw = String(value || "").trim().replace(/px$/i, "");
    if (/^\d+(?:\.\d+)?%$/.test(raw)) {
      const pct = Math.max(80, Math.min(200, Number(raw.slice(0, -1)) || 100));
      return `${Math.round(pct)}%`;
    }
    const size = Number(raw);
    if (!Number.isFinite(size) || size <= 0) return "";
    return `${Math.max(10, Math.min(32, Math.round(size)))}px`;
  }

  function bbImage(rawURL, title = "评论图片") {
    const url = bbSafeURL(rawURL);
    if (!url) return "";
    const display = commentImageURL(url) || url;
    const fallback = display === url ? "" : url;
    return `<span class="comment-media"><img class="comment-image" src="${esc(display)}" data-action="open-image" data-src="${esc(display)}" data-title="${esc(title || "评论图片")}" ${fallback ? `data-fallback="${esc(fallback)}"` : ""} loading="lazy" referrerpolicy="no-referrer" alt="${esc(title || "评论图片")}" onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.removeAttribute('data-fallback')}else{this.closest('.comment-media')?.remove()}" /></span>`;
  }

  function bbText(chunk) {
    const emote = (src) => `<img class="comment-emote" src="${esc(commentImageURL(src) || src)}" loading="lazy" referrerpolicy="no-referrer" alt="" onerror="this.remove()" />`;
    return esc(chunk)
      .replace(/\((bgm|BGM)(\d{1,3})\)/g, (_, _tag, id) => emote(`https://lain.bgm.tv/img/smiles/bgm/${id}.png`))
      .replace(/\((tv|TV)(\d{1,3})\)/g, (_, _tag, id) => emote(`https://lain.bgm.tv/img/smiles/tv/${id}.gif`))
      .replace(/\((musume_)(\d{1,3})\)/gi, (_, _tag, id) => emote(`https://lain.bgm.tv/img/smiles/musume/musume_${id}.gif`));
  }

  function bbFindClose(text, start, name) {
    const re = new RegExp(`\\[\\s*(/?)\\s*${name}\\s*(?:=[^\\]]*?)?\\s*\\]`, "gi");
    re.lastIndex = start;
    let depth = 1;
    let match = re.exec(text);
    while (match) {
      if (match[1] === "/") {
        depth -= 1;
        if (depth === 0) return { start: match.index, end: re.lastIndex };
      } else {
        depth += 1;
      }
      match = re.exec(text);
    }
    return null;
  }

  function bbRenderTag(name, value, inner, depth) {
    const body = bbParseBBCode(inner, depth + 1);
    switch (name) {
      case "b":
        return `<strong>${body}</strong>`;
      case "i":
        return `<em>${body}</em>`;
      case "u":
        return `<u>${body}</u>`;
      case "s":
        return `<del>${body}</del>`;
      case "color": {
        const color = bbColor(value);
        return color ? `<span style="color:${color}">${body}</span>` : body;
      }
      case "size": {
        const size = bbSize(value);
        return size ? `<span style="font-size:${size}">${body}</span>` : body;
      }
      case "quote":
        return `<blockquote class="comment-quote">${body}</blockquote>`;
      case "code":
        return `<pre class="comment-code">${esc(inner)}</pre>`;
      case "mask":
        return `<span class="comment-mask" role="button" tabindex="0" data-action="comment-mask" title="点击显示">${body}</span>`;
      case "center":
        return `<div class="comment-align-center">${body}</div>`;
      case "left":
        return `<div class="comment-align-left">${body}</div>`;
      case "right":
        return `<div class="comment-align-right">${body}</div>`;
      case "url": {
        let href = bbSafeURL(value);
        if (!href) href = bbSafeURL(inner.replace(/\[[^\]]*\]/g, "").trim());
        if (!href) return body;
        return `<a class="comment-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${body}</a>`;
      }
      default:
        return body;
    }
  }

  function bbParseBBCode(text, depth = 0) {
    if (depth > 8) return esc(text);
    let out = "";
    let index = 0;
    while (index < text.length) {
      const open = text.indexOf("[", index);
      if (open < 0) {
        out += bbText(text.slice(index));
        break;
      }
      out += bbText(text.slice(index, open));
      const match = /^\[\s*(\/?)\s*([a-zA-Z]+)\s*(?:=\s*([^\]]*?))?\s*\]/.exec(text.slice(open));
      if (!match) {
        out += esc("[");
        index = open + 1;
        continue;
      }
      const closing = match[1] === "/";
      const name = match[2].toLowerCase();
      const value = (match[3] || "").trim();
      if (closing) {
        out += esc(match[0]);
        index = open + match[0].length;
        continue;
      }
      index = open + match[0].length;
      if (name === "img") {
        // `[img]url[/img]` is the common form; `[img=w,h]url[/img]` carries
        // display dimensions in the attribute, which we simply ignore.
        const close = bbFindClose(text, index, "img");
        let url = "";
        if (close) {
          url = text.slice(index, close.start).trim();
          index = close.end;
        }
        out += bbImage(url || value);
        continue;
      }
      const close = bbFindClose(text, index, name);
      if (!close) {
        out += esc(match[0]);
        continue;
      }
      out += bbRenderTag(name, value, text.slice(index, close.start), depth);
      index = close.end;
    }
    return out;
  }

  function renderCommentBBCode(raw) {
    const text = String(raw == null ? "" : raw);
    return text ? bbParseBBCode(text) : "";
  }

  function commentBodyHTML(raw) {
    const text = String(raw == null ? "" : raw).trim();
    if (!text) return `<span class="comment-deleted">该评论已被删除</span>`;
    return renderCommentBBCode(text);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const mask = event.target && event.target.closest && event.target.closest('[data-action="comment-mask"]');
    if (!mask) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    mask.classList.toggle("is-revealed");
  });

  function commentUser(user) {
    user = user || {};
    return user.nickname || user.username || "匿名";
  }

  function commentAvatar(item) {
    const user = (item && item.user) || {};
    const raw = user.cover || user.avatar || "";
    const direct = coverURL(raw);
    const cover = commentImageURL(raw) || direct;
    if (cover) {
      const fallback = direct && direct !== cover ? direct : "";
      return `<img class="avatar" src="${esc(cover)}" ${fallback ? `data-fallback="${esc(fallback)}"` : ""} referrerpolicy="no-referrer" loading="lazy" alt="" onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.removeAttribute('data-fallback')}else{this.style.display='none'}" />`;
    }
    return `<div class="avatar avatar-fallback">${esc(commentUser(user).slice(0, 1) || "?")}</div>`;
  }

  function commentReplies(items) {
    items = Array.isArray(items) ? items : [];
    if (!items.length) return "";
    const extra = items.length - 2;
    return `<div class="comment-replies" data-replies>${items.map((reply, index) => `
      <div class="comment-reply${index >= 2 ? " is-extra" : ""}">
        <span class="comment-reply-user">${esc(commentUser(reply.user))}</span>
        <span class="comment-reply-text comment-body" data-comment-gallery>${commentBodyHTML(reply.content || reply.comment || "")}</span>
      </div>`).join("")}${extra > 0 ? `
      <button class="comment-replies-toggle" type="button" data-action="comment-replies-toggle">
        <span class="comment-replies-label">展开其余 ${extra} 条回复</span>
        <span class="comment-replies-caret" aria-hidden="true">▾</span>
      </button>` : ""}</div>`;
  }

  function renderPlayerComments() {
    const panel = document.getElementById("player-comments");
    if (!panel) return;
    const data = state.playerComments;
    if (!data.subjectId) {
      panel.innerHTML = `<div class="player-empty muted small">缺少 Bangumi 条目 ID，无法加载分集评论。</div>`;
      return;
    }
    if (data.picker) {
      const episodes = Array.isArray(data.episodes) ? data.episodes : [];
      panel.innerHTML = `
        <div class="ep-comments-head">
          <div class="grow"><b>选择分集</b><div class="muted small">共 ${episodes.length} 集</div></div>
          <button class="btn small ghost" type="button" data-action="comment-episode-picker">返回评论</button>
        </div>
        <div class="ep-list">${episodes.length ? episodes.map((item, index) => {
          const number = Number(item.episode || item.sort || index + 1);
          const title = item.name_cn || item.name || `第 ${formatEpisodeNumber(number)} 集`;
          return `<button class="ep-row ${Math.floor(number) === data.episode ? "is-current" : ""}" type="button" data-action="comment-episode" data-episode="${esc(Math.floor(number) || index + 1)}">
            <span class="ep-row-body"><span class="ep-row-name">${esc(title)}</span><span class="ep-row-sub">第 ${esc(formatEpisodeNumber(number))} 集</span></span>
            <span class="ep-row-icon">›</span>
          </button>`;
        }).join("") : emptyState("◌", "没有可用的分集列表")}</div>`;
      return;
    }
    if (data.loading) {
      panel.innerHTML = `<div class="player-empty"><span class="spin"></span> 正在加载评论…</div>`;
      return;
    }
    const info = data.info || {};
    const subtitle = [info.name_cn || info.name, info.air_date].filter(Boolean).join(" · ");
    const items = (data.items || []).slice().sort((a, b) => {
      const left = Number(a.created_at || a.createdAt || 0);
      const right = Number(b.created_at || b.createdAt || 0);
      return data.ascending ? left - right : right - left;
    });
    const header = `
      <div class="ep-comments-head">
        <div class="grow">
          <b>第 ${esc(formatEpisodeNumber(data.episode || 1))} 集</b>
          <div class="muted small">${esc(subtitle || "本集评论")}</div>
        </div>
        <button class="btn small ghost" type="button" data-action="comment-episode-picker">切换分集</button>
        <button class="btn small ghost" type="button" data-action="comment-sort">${data.ascending ? "正序" : "倒序"}</button>
      </div>`;
    if (!items.length) {
      panel.innerHTML = `${header}<div class="player-empty"><div class="muted small" style="margin-bottom:10px">这一集还没有评论</div><button class="btn small" type="button" data-action="comment-refresh">重新加载</button></div>`;
      return;
    }
    panel.innerHTML = `${header}<div class="comment-list">${items.map((item) => {
      const replyCount = Array.isArray(item.replies) ? item.replies.length : 0;
      return `
      <div class="comment-row fade-in">
        ${commentAvatar(item)}
        <div class="grow" style="flex:1;min-width:0">
          <div class="comment-title-row">
            <div class="title">${esc(commentUser(item.user))}</div>
            ${replyCount ? `<span class="comment-reply-count" title="${replyCount} 条回复"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>${replyCount}</span>` : ""}
          </div>
          <div class="sub">${esc(formatTime(item.created_at || item.createdAt || 0))}</div>
          <div class="comment-text comment-body" data-comment-gallery>${commentBodyHTML(item.content || item.comment || "")}</div>
          ${commentReplies(item.replies)}
        </div>
      </div>`;
    }).join("")}</div>`;
  }

  async function ensurePlayerComments(force = false) {
    const context = state.playerContext;
    if (!context) return;
    const data = state.playerComments;
    let subjectId = Number(context.subjectId) || Number(data.subjectId) || 0;
    // History entries and the plain online source popup do not always carry a
    // subject id. Resolve it from the local name links before giving up so the
    // 评论 tab (avatars, images and text) still works while an external player
    // page is embedded.
    if (!subjectId && !data.lookupTried) {
      data.lookupTried = true;
      const lookupName = String(context.displayName || context.name || "").trim();
      if (lookupName) {
        try {
          const found = await api(`/api/kazumi/lookup?name=${encodeURIComponent(lookupName)}&local=1`, { timeout: 4000 });
          subjectId = Number(found && found.subject_id) || 0;
          if (subjectId > 0) {
            context.subjectId = subjectId;
            if (state.watch) state.watch.subjectId = subjectId;
          }
        } catch (_) {}
      }
    }
    const episode = Math.max(1, Math.floor(Number(context.episode) || Number(data.episode) || 1));
    data.subjectId = subjectId;
    if (!subjectId) {
      data.loaded = true;
      renderPlayerComments();
      return;
    }
    if (!force && data.loaded && data.episode === episode) {
      renderPlayerComments();
      return;
    }
    data.episode = episode;
    data.picker = false;
    data.loading = true;
    renderPlayerComments();
    try {
      const payload = await api(`/api/kazumi/subject/${subjectId}/episode-comments?episode=${episode}`, { timeout: 20000 });
      data.items = Array.isArray(payload.items) ? payload.items : [];
      data.info = payload.episode || null;
      data.loaded = true;
      data.loading = false;
    } catch (err) {
      data.loading = false;
      data.loaded = true;
      data.items = [];
      data.info = null;
      const panel = document.getElementById("player-comments");
      if (panel) {
        panel.innerHTML = `<div class="player-empty"><div class="muted small" style="margin-bottom:10px">评论获取失败：${esc(err.message || String(err))}</div><button class="btn small" type="button" data-action="comment-refresh">重试</button></div>`;
      }
      return;
    }
    renderPlayerComments();
  }

  async function toggleCommentEpisodePicker() {
    const data = state.playerComments;
    if (data.picker) {
      data.picker = false;
      renderPlayerComments();
      return;
    }
    if (!data.subjectId) {
      renderPlayerComments();
      return;
    }
    if (!data.episodes) {
      try {
        const payload = await api(`/api/kazumi/subject/${data.subjectId}/episodes`, { timeout: 20000 });
        data.episodes = Array.isArray(payload.items) ? payload.items : [];
      } catch (err) {
        toast(`分集列表加载失败：${err.message || String(err)}`, "warn", 5200);
        return;
      }
    }
    data.picker = true;
    renderPlayerComments();
  }

  async function selectCommentEpisode(episode) {
    const data = state.playerComments;
    data.episode = Math.max(1, Number(episode) || 1);
    data.picker = false;
    data.loaded = false;
    if (state.playerContext) state.playerContext.episode = data.episode;
    await ensurePlayerComments(true);
  }

  function ensureDanmakuSourceDialog() {
    if (danmakuSourceDialog) return danmakuSourceDialog;
    const dialog = document.createElement("dialog");
    dialog.className = "dialog";
    dialog.innerHTML = `
      <div class="dialog-card" style="max-width:620px;max-height:84vh;overflow:auto">
        <button class="modal-close" type="button" data-action="danmaku-source-close" aria-label="关闭">×</button>
        <h2 id="danmaku-source-title">选择弹幕源</h2>
        <p class="muted small" id="danmaku-source-desc"></p>
        <div id="danmaku-source-body"></div>
      </div>`;
    document.body.append(dialog);
    danmakuSourceDialog = dialog;
    return dialog;
  }

  function renderDanmakuSourceDialog() {
    const dialog = ensureDanmakuSourceDialog();
    const data = state.danmakuSource;
    const title = dialog.querySelector("#danmaku-source-title");
    const desc = dialog.querySelector("#danmaku-source-desc");
    const body = dialog.querySelector("#danmaku-source-body");
    if (title) title.textContent = ["选择弹幕源", "选择番剧", "选择分集"][data.step] || "选择弹幕源";
    if (desc) desc.textContent = data.step === 1 ? data.keyword : data.step === 2 && data.anime ? data.anime.animeTitle : "";
    if (!body) return;
    if (data.step === 0) {
      body.innerHTML = `
        <div class="searchbox" style="margin-bottom:12px"><input id="danmaku-source-keyword" type="search" placeholder="输入番剧名称…" value="${esc(data.keyword || "")}" /></div>
        <div class="dialog-actions" style="justify-content:flex-end">
          <button class="btn ghost" type="button" data-action="danmaku-source-close">取消</button>
          <button class="btn primary" type="button" data-action="danmaku-source-search">搜索</button>
        </div>`;
      const input = body.querySelector("#danmaku-source-keyword");
      if (input) {
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            searchDanmakuSource();
          }
        });
        setTimeout(() => { try { input.focus(); } catch (_) {} }, 30);
      }
      return;
    }
    if (data.step === 1) {
      const items = Array.isArray(data.animes) ? data.animes : [];
      body.innerHTML = `
        <div class="ep-list">${items.length ? items.map((item) => `
          <button class="ep-row" type="button" data-action="danmaku-source-anime" data-id="${esc(item.animeId)}" data-title="${esc(item.animeTitle || "")}">
            <span class="ep-row-body"><span class="ep-row-name">${esc(item.animeTitle || "")}</span><span class="ep-row-sub">${esc(item.typeDescription || "")}${item.episodeCount ? ` · ${esc(item.episodeCount)} 集` : ""}</span></span>
            <span class="ep-row-icon">›</span>
          </button>`).join("") : emptyState("⌕", "没有找到匹配的番剧")}</div>
        <div class="dialog-actions" style="justify-content:flex-start">
          <button class="btn ghost" type="button" data-action="danmaku-source-back">返回搜索</button>
        </div>`;
      return;
    }
    const items = Array.isArray(data.episodes) ? data.episodes : [];
    body.innerHTML = `
      <div class="ep-list">${items.length ? items.map((item, index) => `
        <button class="ep-row" type="button" data-action="danmaku-source-episode" data-id="${esc(item.episodeId)}" data-title="${esc(item.episodeTitle || `第 ${index + 1} 话`)}">
          <span class="ep-row-body"><span class="ep-row-name">${esc(item.episodeTitle || `第 ${index + 1} 话`)}</span><span class="ep-row-sub">弹幕 ID ${esc(item.episodeId)}</span></span>
          <span class="ep-row-icon">›</span>
        </button>`).join("") : emptyState("◌", "这部番剧没有分集弹幕")}</div>
      <div class="dialog-actions" style="justify-content:flex-start">
        <button class="btn ghost" type="button" data-action="danmaku-source-back">返回番剧</button>
      </div>`;
  }

  function openDanmakuSourceDialog() {
    const context = state.playerContext || {};
    state.danmakuSource = {
      step: 0,
      keyword: context.name || (state.detail && state.detail.name) || "",
      animes: [],
      anime: null,
      episodes: [],
    };
    renderDanmakuSourceDialog();
    openDialog(ensureDanmakuSourceDialog());
  }

  async function searchDanmakuSource() {
    const input = document.getElementById("danmaku-source-keyword");
    const keyword = (input && input.value || state.danmakuSource.keyword || "").trim();
    if (!keyword) {
      toast("请输入番剧名称", "warn");
      return;
    }
    const data = state.danmakuSource;
    data.keyword = keyword;
    data.step = 1;
    data.animes = [];
    const body = danmakuSourceDialog && danmakuSourceDialog.querySelector("#danmaku-source-body");
    if (body) body.innerHTML = `<div class="player-empty"><span class="spin"></span> 正在检索弹幕源…</div>`;
    try {
      const payload = await api(`/api/danmaku/search?keyword=${encodeURIComponent(keyword)}`, { timeout: 20000 });
      data.animes = Array.isArray(payload.items) ? payload.items : [];
      renderDanmakuSourceDialog();
    } catch (err) {
      data.step = 0;
      renderDanmakuSourceDialog();
      toast(`弹幕源检索失败：${err.message || String(err)}`, "warn", 5200);
    }
  }

  async function loadDanmakuSourceEpisodes(animeId, title) {
    const data = state.danmakuSource;
    const anime = (data.animes || []).find((item) => String(item.animeId) === String(animeId)) || { animeId, animeTitle: title };
    data.anime = anime;
    data.step = 2;
    data.episodes = [];
    const body = danmakuSourceDialog && danmakuSourceDialog.querySelector("#danmaku-source-body");
    if (body) body.innerHTML = `<div class="player-empty"><span class="spin"></span> 正在获取分集…</div>`;
    try {
      const payload = await api(`/api/danmaku/episodes?animeId=${encodeURIComponent(animeId)}`, { timeout: 20000 });
      data.episodes = Array.isArray(payload.items) ? payload.items : [];
      renderDanmakuSourceDialog();
    } catch (err) {
      data.step = 1;
      renderDanmakuSourceDialog();
      toast(`获取分集失败：${err.message || String(err)}`, "warn", 5200);
    }
  }

  async function applyDanmakuSourceEpisode(episodeId, title) {
    const layer = state.danmakuLayer;
    if (!layer) return;
    try {
      const payload = await api(`/api/danmaku/episode?episodeId=${encodeURIComponent(episodeId)}`, { timeout: 20000 });
      const items = Array.isArray(payload.items) ? payload.items : [];
      layer.load(items);
      setDanmakuDesc(`共 ${items.length} 条${title ? ` · ${title}` : ""}`);
      toast(`已切换弹幕源，共 ${items.length} 条`, "good");
      closeDialog(ensureDanmakuSourceDialog());
    } catch (err) {
      toast(`弹幕加载失败：${err.message || String(err)}`, "warn", 5200);
    }
  }

  async function deleteShow(name) {
    if (!confirm(`确认将「${name}」标记为未追？同时会清除其 Bangumi 收藏状态（想看/看过/在看/搁置/抛弃）。`)) return;
    const subjectId = state.detail.subjectId;
    const payload = await api("/api/admin/delete", { method: "POST", body: { bangumi: name, ...(subjectId ? { subject_id: subjectId } : {}) }, admin: true });
    if (subjectId) clearedCollections.add(subjectId);
    clearRememberedCollection(subjectId);
    if (state.detail) {
      state.detail.collectionType = 0;
      state.detail.collectionLoaded = false;
      if (state.detail.local && state.detail.local.bangumi_name === name) {
        state.detail.local = null;
      }
    }
    closeDialog(modal);
    if (payload && payload.collection_error) {
      toast(`已标记为未追，但清除 Bangumi 收藏失败：${payload.collection_error}`, "warn", 7000);
    } else if (payload && Number(payload.subject_id || 0) > 0) {
      toast("已标记为未追，并已清除 Bangumi 收藏状态", "good", 5200);
    } else {
      toast("已标记为未追", "good");
    }
    await renderRoute(true);
  }

  async function exportFollows() {
    const payload = await api("/api/admin/bangumi/export", { admin: true });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `uani-follows-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast("追番信息已导出", "good");
  }

  function chooseFollowExport() {
    showChoice("导出追番", "可以只导出追番列表，也可以把已缓存的封面和番剧文字信息一起打包。", [
      { label: "取消", action: "close-notice" },
      { label: "仅追番 JSON", action: "export-follows-json" },
      { label: "含封面/文字 ZIP", action: "export-follows-bundle", primary: true },
    ]);
  }

  async function exportFollowsBundle() {
    const date = new Date().toISOString().slice(0, 10);
    const filename = `uani-follows-${date}.zip`;
    const handle = await pickArchiveTarget(filename);
    if (handle === null) return;
    showLoading("正在打包追番（封面 + 文字）…");
    try {
      const response = await fetchArchive("/api/admin/bangumi/export/bundle");
      if (await saveArchiveResponse(response, handle, filename)) {
        toast("追番备份已导出（含封面与文字）", "good");
      }
    } finally {
      hideLoading();
    }
  }

  async function exportCache() {
    showLoading("正在导出缓存数据…");
    try {
      const payload = await api("/api/admin/cache/export", { admin: true });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `uani-cache-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      toast("缓存数据已导出", "good");
    } finally {
      hideLoading();
    }
  }

  function importCache() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (!confirm("导入缓存会覆盖同一条目的本地缓存，但不会修改追番、订阅和已下载文件，继续吗？")) return;
      showLoading("正在导入缓存数据…");
      try {
        const text = await file.text();
        const snapshot = JSON.parse(text);
        const payload = await api("/api/admin/cache/import", { method: "POST", body: snapshot, admin: true });
        showNotice("导入完成", payload.message || "缓存数据已导入", "good");
        state.recommend.cache = {};
        state.recommend.categoriesLoaded = false;
        state.recommend.exhausted = false;
        state.timeline.days = [];
        state.timeline.day = "";
        state.timeline.seasonCache = {};
        state.timeline.collectionsLoaded = false;
        detailMemory.clear();
        await renderRoute(false);
      } catch (err) {
        showNotice("导入失败", err.message || String(err), "bad");
      } finally {
        hideLoading();
      }
    };
    input.click();
  }

  function archiveHeaders() {
    if (!state.token) {
      openTokenDialog();
      throw new Error("请先设置管理令牌");
    }
    return { Authorization: `Bearer ${state.token}` };
  }

  async function fetchArchive(path) {
    let response;
    try {
      response = await fetch(path, { headers: archiveHeaders(), signal: loadingController ? loadingController.signal : undefined });
    } catch (err) {
      if (err && err.name === "AbortError") {
        const cancelled = new Error("操作已取消");
        cancelled.cancelled = true;
        throw cancelled;
      }
      throw err;
    }
    if (response.status === 403) {
      openTokenDialog();
      throw new Error("管理令牌无效，请重新设置");
    }
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`;
      try {
        const payload = await response.json();
        message = payload.detail || payload.message || message;
      } catch (_) {}
      throw new Error(message);
    }
    return response;
  }

  async function pickArchiveTarget(filename) {
    if (!window.showSaveFilePicker) return undefined;
    try {
      return await window.showSaveFilePicker({ suggestedName: filename });
    } catch (err) {
      if (err && err.name === "AbortError") return null;
      return undefined;
    }
  }

  async function saveArchiveResponse(response, handle, filename) {
    if (handle && response.body) {
      const writable = await handle.createWritable();
      await response.body.pipeTo(writable);
      return true;
    }
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
  }

  async function uploadArchive(path, file) {
    let response;
    try {
      response = await fetch(path, {
        method: "POST",
        headers: { ...archiveHeaders(), "Content-Type": "application/zip" },
        body: file,
        signal: loadingController ? loadingController.signal : undefined,
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        const cancelled = new Error("操作已取消");
        cancelled.cancelled = true;
        throw cancelled;
      }
      throw err;
    }
    if (response.status === 403) {
      openTokenDialog();
      throw new Error("管理令牌无效，请重新设置");
    }
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`;
      try {
        const payload = await response.json();
        message = payload.detail || payload.message || message;
      } catch (_) {}
      throw new Error(message);
    }
    return response.json();
  }

  async function exportDownloads() {
    const date = new Date().toISOString().slice(0, 10);
    const filename = `uani-downloads-${date}.zip`;
    const handle = await pickArchiveTarget(filename);
    if (handle === null) return;
    showLoading("正在打包下载库（视频 + 封面 + 信息）…");
    try {
      const response = await fetchArchive("/api/admin/kazumi/downloads/export");
      if (await saveArchiveResponse(response, handle, filename)) {
        toast("下载库压缩包已导出（含视频）", "good");
      }
    } finally {
      hideLoading();
    }
  }

  function importDownloads() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".zip,application/zip";
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (!confirm("导入下载库压缩包会恢复视频文件、已缓存封面和番剧信息，并为缺失的已下载番剧补全追番条目，继续吗？")) return;
      showLoading("正在导入下载库（视频 + 封面 + 信息）…");
      try {
        const payload = await uploadArchive("/api/admin/kazumi/downloads/import", file);
        showNotice("导入完成", payload.message || "下载库已导入", "good");
        state.subscriptions = [];
        state.timeline.collectionsLoaded = false;
        state.files.loaded = false;
        state.files.tasks = [];
        state.files.files = [];
        state.files.taskGroupOpen = {};
        detailMemory.clear();
        await renderSubscriptions(true);
      } catch (err) {
        showNotice("导入失败", err.message || String(err), "bad");
      } finally {
        hideLoading();
      }
    };
    input.click();
  }

  async function exportBrowseCache() {
    const date = new Date().toISOString().slice(0, 10);
    const filename = `uani-kazumi-cache-${date}.zip`;
    const handle = await pickArchiveTarget(filename);
    if (handle === null) return;
    showLoading("正在打包 Kazumi 缓存（封面 + 文字）…");
    try {
      const response = await fetchArchive("/api/admin/kazumi/browse/export");
      if (await saveArchiveResponse(response, handle, filename)) {
        toast("时间表/推荐缓存已导出（含封面与文字）", "good");
      }
    } finally {
      hideLoading();
    }
  }

  function importBrowseCache() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".zip,application/zip";
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (!confirm("导入会覆盖本地时间表/推荐缓存，并恢复其中的封面和番剧文字信息，继续吗？")) return;
      showLoading("正在导入 Kazumi 缓存（封面 + 文字）…");
      try {
        const payload = await uploadArchive("/api/admin/kazumi/browse/import", file);
        showNotice("导入完成", payload.message || "Kazumi 缓存已导入", "good");
        state.timeline.days = [];
        state.timeline.day = "";
        state.timeline.seasonCache = {};
        state.timeline.collectionsLoaded = false;
        state.recommend.cache = {};
        state.recommend.subjects = [];
        state.recommend.categoriesLoaded = false;
        state.recommend.exhausted = false;
        await renderRoute(false);
      } catch (err) {
        showNotice("导入失败", err.message || String(err), "bad");
      } finally {
        hideLoading();
      }
    };
    input.click();
  }

  function importFollows() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,.zip,application/json,application/zip";
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const isZip = /\.zip$/i.test(file.name) || /zip/i.test(file.type);
      showLoading(isZip ? "正在导入追番备份（封面 + 文字）…" : "正在导入追番信息…");
      try {
        let payload;
        if (isZip) {
          payload = await uploadArchive("/api/admin/bangumi/import/bundle", file);
        } else {
          const text = await file.text();
          const snapshot = JSON.parse(text);
          payload = await api("/api/admin/bangumi/import", { method: "POST", body: snapshot, admin: true });
        }
        showNotice("导入完成", payload.message || "追番信息已导入", "good");
        await renderSubscriptions(true);
      } catch (err) {
        showNotice("导入失败", err.message || String(err), "bad");
      } finally {
        hideLoading();
      }
    };
    input.click();
  }

  async function cacheFollowed() {
    showLoading("正在下载追番完整信息…");
    try {
      // Force a refresh so stale total/completion weekdays are corrected, not
      // only caches that are still missing a section.
      const payload = await api("/api/admin/bangumi/cache", { method: "POST", body: { refresh: true }, admin: true });
      toast(payload.message || "追番信息更新完成", "good");
      await renderSubscriptions(true);
    } finally {
      hideLoading();
    }
  }

  async function clearDetailCache() {
    if (!confirm("清除番剧详情、角色、吐槽等缓存？不会删除追番、订阅、下载记录和已下载文件。")) return;
    showLoading("正在清理缓存…");
    try {
      const payload = await api("/api/admin/bangumi/cache/clear", { method: "POST", admin: true });
      toast(payload.message || "缓存已清除", "good");
    } finally {
      hideLoading();
    }
  }

  function followUpdateEntries() {
    return (state.subscriptions || [])
      .filter((item) => !item.is_script && (item.bangumi_name || item.name))
      .map((item) => ({
        name: String(item.bangumi_name || item.name || ""),
        displayName: String(item.display_name || item.bangumi_name || item.name || ""),
        cover: item.cover || "",
        episode: Number(item.episode) || 0,
        downloaded: Number(item.downloaded_count) || subscriptionCollectedCount(item),
        weekday: String(item.update_day || ""),
      }));
  }

  // Build a selection entry from the broadcast calendar when a subscription
  // list item is missing (for example a followed show that was not returned by
  // /api/index/index yet).
  function calendarFollowEntry(name) {
    const data = state.calendar || {};
    for (const items of Object.values(data)) {
      for (const item of (Array.isArray(items) ? items : [])) {
        if (!item || !item.followed) continue;
        const itemName = String(item.bangumi_name || item.name || "");
        if (itemName !== name) continue;
        return {
          name,
          displayName: String(item.display_name || item.name || name),
          cover: item.cover || "",
          episode: Number(item.episode) || 0,
          downloaded: Number(item.downloaded_count) || 0,
          weekday: String(item.update_day || ""),
        };
      }
    }
    return null;
  }

  function ensureFollowUpdateDialog() {
    if (followUpdateDialog) return followUpdateDialog;
    const dialog = document.createElement("dialog");
    dialog.className = "dialog";
    dialog.innerHTML = `
      <div class="dialog-card" style="max-width:720px;max-height:88vh;overflow:auto">
        <button class="modal-close" type="button" data-action="follow-update-cancel" aria-label="关闭">×</button>
        <h2 id="follow-update-title">追更下载</h2>
        <p class="muted small" id="follow-update-desc"></p>
        <div id="follow-update-body"></div>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" data-action="follow-update-cancel">取消</button>
          <button class="btn primary" type="button" data-action="follow-update-confirm">开始下载</button>
        </div>
      </div>`;
    dialog.addEventListener("change", (event) => {
      const check = event.target.closest(".follow-update-check");
      if (!check) return;
      const name = check.dataset.name || "";
      if (!name) return;
      if (check.checked) state.followUpdate.selected.add(name);
      else state.followUpdate.selected.delete(name);
      const row = check.closest(".follow-update-row");
      if (row) row.classList.toggle("is-checked", check.checked);
      updateFollowUpdateCount();
    });
    document.body.append(dialog);
    followUpdateDialog = dialog;
    return dialog;
  }

  function renderFollowUpdateDialog() {
    const dialog = ensureFollowUpdateDialog();
    const entries = Array.isArray(state.followUpdate.entries) ? state.followUpdate.entries : followUpdateEntries();
    const valid = new Set(entries.map((item) => item.name));
    for (const name of Array.from(state.followUpdate.selected)) {
      if (!valid.has(name)) state.followUpdate.selected.delete(name);
    }
    const total = entries.length;
    const limit = state.followUpdate.showAll ? total : Math.min(9, total);
    const shown = entries.slice(0, limit);
    const mode = state.followUpdate.mode === "source" ? "source" : "kazumi";
    const scope = state.followUpdate.scope || "";
    const title = dialog.querySelector("#follow-update-title");
    if (title) title.textContent = scope === "week" ? "追更本周（周一至周日）" : scope === "day" ? "追更当日" : "追更下载";
    const desc = dialog.querySelector("#follow-update-desc");
    if (desc) {
      const prefix = scope === "week"
        ? `本周（周一至周日，仅放送日历范围）共 ${total} 部追番`
        : scope === "day"
          ? `当日共 ${total} 部追番`
          : `共 ${total} 部追番`;
      desc.textContent = total > 9
        ? `${prefix}，默认显示前 9 部。选择下载方式并勾选要追更的番剧，然后点击「开始下载」。`
        : `${prefix}。选择下载方式并勾选要追更的番剧，然后点击「开始下载」。`;
    }
    const body = dialog.querySelector("#follow-update-body");
    if (!body) return;
    const modes = `
      <div class="follow-update-modes">
        <button type="button" class="follow-update-mode ${mode === "kazumi" ? "is-active" : ""}" data-action="follow-update-mode" data-mode="kazumi">
          <span class="follow-update-mode-title">Kazumi / 数据源在线下载</span>
          <span class="follow-update-mode-sub">使用已安装的 Kazumi 规则搜索并下载缺失剧集，进度实时显示在下载任务中。</span>
        </button>
        <button type="button" class="follow-update-mode ${mode === "source" ? "is-active" : ""}" data-action="follow-update-mode" data-mode="source">
          <span class="follow-update-mode-title">数据源 / BT 下载（原有方式）</span>
          <span class="follow-update-mode-sub">按当前数据源的种子，通过已配置的下载器获取新剧集。</span>
        </button>
      </div>`;
    const allSelected = shown.length > 0 && shown.every((item) => state.followUpdate.selected.has(item.name));
    const toolbar = `
      <div class="toolbar follow-update-tools">
        <button type="button" class="btn small" data-action="follow-update-toggle-all">${allSelected ? "取消全选" : "全选"}</button>
        <span class="muted small" id="follow-update-count"></span>
        <div class="spacer"></div>
        ${total > 9 ? `<button type="button" class="btn small ghost" data-action="follow-update-show-all">${state.followUpdate.showAll ? "收起" : `显示全部 ${total} 部`}</button>` : ""}
      </div>`;
    const list = shown.length ? `<div class="follow-update-list">${shown.map((item) => {
      const checked = state.followUpdate.selected.has(item.name);
      const cover = coverURL(item.cover);
      const weekday = item.weekday ? dayName(item.weekday) : "";
      const meta = [
        weekday && weekday !== "未知" ? weekday : "",
        item.episode ? `EP ${formatEpisodeNumber(item.episode)}` : "",
        item.downloaded ? `已缓存 ${item.downloaded} 集` : "",
      ].filter(Boolean).join(" · ");
      return `<label class="follow-update-row ${checked ? "is-checked" : ""}">
        <input type="checkbox" class="follow-update-check" data-name="${esc(item.name)}" ${checked ? "checked" : ""} />
        <span class="follow-update-cover">
          <span class="follow-update-fallback">${esc((item.displayName || item.name || "?").slice(0, 1))}</span>
          ${cover ? coverImgTag(cover, item.displayName || item.name, "follow-update-img", "", true) : ""}
        </span>
        <span class="grow" style="min-width:0">
          <span class="follow-update-title">${esc(item.displayName || item.name)}</span>
          <span class="follow-update-sub">${esc(meta || "尚无下载记录")}</span>
        </span>
      </label>`;
    }).join("")}</div>` : emptyState("♡", "还没有可追更的追番");
    body.innerHTML = `${modes}${toolbar}${list}`;
    updateFollowUpdateCount();
  }

  function updateFollowUpdateCount() {
    if (!followUpdateDialog) return;
    const count = state.followUpdate.selected.size;
    const label = followUpdateDialog.querySelector("#follow-update-count");
    if (label) label.textContent = `已选 ${count} 部`;
    const confirm = followUpdateDialog.querySelector('[data-action="follow-update-confirm"]');
    if (confirm) {
      confirm.disabled = count === 0;
      confirm.textContent = count > 0 ? `开始下载（${count} 部）` : "开始下载";
    }
  }

  function setFollowUpdateMode(mode) {
    state.followUpdate.mode = mode === "source" ? "source" : "kazumi";
    renderFollowUpdateDialog();
  }

  function toggleFollowUpdateAll() {
    const entries = Array.isArray(state.followUpdate.entries) ? state.followUpdate.entries : followUpdateEntries();
    const limit = state.followUpdate.showAll ? entries.length : Math.min(9, entries.length);
    const shown = entries.slice(0, limit);
    const allSelected = shown.length > 0 && shown.every((item) => state.followUpdate.selected.has(item.name));
    for (const item of shown) {
      if (allSelected) state.followUpdate.selected.delete(item.name);
      else state.followUpdate.selected.add(item.name);
    }
    renderFollowUpdateDialog();
  }

  function closeFollowUpdateDialog() {
    if (followUpdateDialog && followUpdateDialog.open) closeDialog(followUpdateDialog);
  }

  async function openFollowUpdateDialog(options = {}) {
    if (!Array.isArray(state.subscriptions) || !state.subscriptions.length) {
      try {
        const payload = await api("/api/index/index");
        state.subscriptions = Array.isArray(payload.data) ? payload.data : [];
      } catch (_) {}
    }
    const onlyNames = Array.isArray(options.names)
      ? [...new Set(options.names.map((name) => String(name || "").trim()).filter(Boolean))]
      : null;
    let entries = followUpdateEntries();
    if (onlyNames) {
      const byName = new Map(entries.map((item) => [item.name, item]));
      entries = onlyNames
        .map((name) => byName.get(name) || calendarFollowEntry(name))
        .filter(Boolean);
    }
    if (!entries.length) {
      toast(onlyNames ? "本周（周一至周日）没有可追更的已订阅番剧" : "还没有可追更的番剧", "warn");
      return;
    }
    const previousMode = state.followUpdate && state.followUpdate.mode === "source" ? "source" : "kazumi";
    state.followUpdate = {
      mode: previousMode,
      showAll: false,
      selected: new Set(entries.map((item) => item.name)),
      entries,
      scope: options.scope === "week" || options.scope === "day" ? options.scope : "",
    };
    renderFollowUpdateDialog();
    openDialog(ensureFollowUpdateDialog());
  }

  async function startFollowUpdate() {
    const names = Array.from(state.followUpdate.selected).filter(Boolean);
    if (!names.length) {
      toast("请先选择要追更的番剧", "warn");
      return;
    }
    const mode = state.followUpdate.mode === "source" ? "source" : "kazumi";
    closeFollowUpdateDialog();
    showLoading(mode === "kazumi" ? `正在启动 Kazumi 追更（${names.length} 部）…` : `正在启动追更下载（${names.length} 部）…`);
    try {
      if (mode === "kazumi") {
        await api("/api/admin/update/kazumi", { method: "POST", body: { names }, admin: true, timeout: 20000 });
      } else {
        await api("/api/admin/update", { method: "POST", body: { names, not_ignore: true }, admin: true, timeout: 20000 });
      }
      const label = mode === "kazumi" ? "Kazumi 在线源" : "数据源 / BT";
      toast(`已开始追更 ${names.length} 部番剧`, "good");
      showNotice("追更下载已开始", `已通过${label}开始追更 ${names.length} 部番剧，下载进度可在「设置 → Kazumi 文件」查看。`, "good", { action: "go-files-tasks", label: "查看下载" });
      setTimeout(() => { if (state.route === "calendar") renderCalendar(true); if (state.route === "subscriptions") renderSubscriptions(true); }, 4000);
      setTimeout(() => { if (state.route === "calendar") renderCalendar(true); if (state.route === "subscriptions") renderSubscriptions(true); }, 12000);
    } catch (err) {
      showNotice("追更下载失败", err && err.message ? err.message : String(err), "bad");
    } finally {
      hideLoading();
    }
  }

  function openAddDialog() {
    modalBody.innerHTML = `
      <h2>添加订阅</h2>
      <div class="chips" id="add-tabs">
        <button class="chip active" data-tab="name">按名称</button>
        <button class="chip" data-tab="bgm">bgm.tv 条目</button>
      </div>
      <div id="add-name-body">
        <label class="field"><span>番剧名称</span><input id="add-name" type="text" placeholder="例如：葬送的芙莉莲" /></label>
        <p class="muted small">名称可部分匹配当前数据源中的番剧。</p>
      </div>
      <div id="add-bgm-body" class="hidden">
        <label class="field"><span>bgm.tv 条目 ID 或链接</span><input id="add-bgm" type="text" placeholder="253 或 https://bgm.tv/subject/253" /></label>
        <p class="muted small">匹配不到数据源时会创建手动订阅。</p>
      </div>
      <div class="dialog-actions">
        <button class="btn ghost" type="button" id="add-cancel">取消</button>
        <button class="btn primary" type="button" id="add-confirm">添加</button>
      </div>
    `;
    openDialog(modal);
    let mode = "name";
    $$("#add-tabs .chip", modalBody).forEach((chip) => {
      chip.addEventListener("click", () => {
        mode = chip.dataset.tab;
        $$("#add-tabs .chip", modalBody).forEach((item) => item.classList.toggle("active", item === chip));
        document.getElementById("add-name-body").classList.toggle("hidden", mode !== "name");
        document.getElementById("add-bgm-body").classList.toggle("hidden", mode !== "bgm");
      });
    });
    document.getElementById("add-cancel").onclick = () => closeDialog(modal);
    const confirmAdd = document.getElementById("add-confirm");
    confirmAdd.onclick = async () => {
      if (confirmAdd.disabled) return;
      confirmAdd.disabled = true;
      confirmAdd.textContent = "添加中…";
      try {
        const body = mode === "bgm"
          ? { bgm_url: document.getElementById("add-bgm").value.trim() }
          : { name: document.getElementById("add-name").value.trim() };
        if (mode === "bgm" && !body.bgm_url) throw new Error("请输入 bgm.tv 条目");
        if (mode === "name" && !body.name) throw new Error("请输入番剧名称");
        await api("/api/admin/add", { method: "POST", body, admin: true });
        closeDialog(modal);
        toast("订阅已添加", "good");
        await renderSubscriptions(true);
      } catch (err) {
        toast(err.message, "bad");
      } finally {
        confirmAdd.disabled = false;
        confirmAdd.textContent = "添加";
      }
    };
  }

  // ---------- history (inside Settings) ----------
  const historyFilters = [["all", "全部"], ["online", "在线"], ["offline", "缓存"]];

  function formatClock(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (value) => String(value).padStart(2, "0");
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
  }

  function historyTitle(item) {
    return item.display_name || item.bangumi_name || "未知番剧";
  }

  function historyCoverURL(item) {
    const raw = coverURL(item.cover || "");
    return proxyImageURL(raw) || raw;
  }

  function historyProgressText(item) {
    if (item.finished || (Number(item.duration) > 0 && Number(item.progress) <= 0)) return "已看完";
    if (Number(item.progress) > 0) return `看到 ${formatClock(item.progress)}`;
    return "未记录进度";
  }

  function historyProgressPercent(item) {
    const duration = Number(item.duration) || 0;
    const progress = Number(item.progress) || 0;
    if (duration <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((progress / duration) * 100)));
  }

  function historySectionActive() {
    return state.route === "settings" && state.settingsSection === "history";
  }

  function historyHost() {
    return document.getElementById("settings-history-body");
  }

  function filteredHistory() {
    const filter = state.history.filter || "all";
    const query = String(state.history.query || "").trim().toLowerCase();
    const words = query.split(/\s+/).filter(Boolean);
    const items = Array.isArray(state.history.items) ? state.history.items : [];
    return items.filter((item) => {
      if (filter !== "all" && (item.kind === "offline" ? "offline" : "online") !== filter) return false;
      if (!words.length) return true;
      const haystack = [
        historyTitle(item),
        item.bangumi_name,
        item.display_name,
        item.episode_title,
        item.source,
        item.source_name,
        item.kind === "offline" ? "缓存 本地" : "在线 网络",
        `第 ${formatEpisodeNumber(item.episode || 1)} 集`,
        String(item.episode || ""),
      ].filter(Boolean).join(" ").toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }

  // Lazy-load the history pane when the Settings section is opened.
  function renderSettingsHistorySection() {
    const host = historyHost();
    if (!host) return;
    if (state.history.loading) {
      if (!host.querySelector(".history-page")) {
        host.innerHTML = `<div class="collect-page"><div class="skeleton" style="height:42px;margin:4px 0 14px"></div>${loadingCards(6)}</div>`;
      }
      return;
    }
    if (state.history.loaded) {
      renderHistoryContent();
      // Refresh in the background so newly watched episodes appear without
      // waiting for the user to press 刷新.
      api("/api/history").then((payload) => {
        if (!historySectionActive() || !historyHost()) return;
        state.history.items = Array.isArray(payload.items) ? payload.items : [];
        state.history.loaded = true;
        state.history.error = "";
        renderHistoryBody();
      }).catch(() => {});
      return;
    }
    host.innerHTML = `<div class="collect-page"><div class="skeleton" style="height:42px;margin:4px 0 14px"></div>${loadingCards(6)}</div>`;
    loadHistory("");
  }

  async function loadHistory(sync = "") {
    state.history.loading = true;
    try {
      const payload = await api(`/api/history${sync === "1" ? "?sync=1" : ""}`, { timeout: 30000 });
      state.history.items = Array.isArray(payload.items) ? payload.items : [];
      state.history.loaded = true;
      state.history.error = "";
      if (payload.sync_message && sync === "1" && !payload.sync_error) {
        toast(payload.sync_message, "good", 4200);
      } else if (payload.sync_error && sync === "1") {
        toast(`观看历史同步失败：${payload.sync_error}`, "warn", 5200);
      }
    } catch (err) {
      state.history.error = err.message || String(err);
      if (historySectionActive()) toast(`历史记录加载失败：${state.history.error}`, "bad", 5200);
    } finally {
      state.history.loading = false;
      if (historyHost()) renderHistoryContent();
    }
  }

  function updateHistoryManageUI() {
    const manage = !!state.history.manage;
    $$("[data-action='history-manage']").forEach((button) => {
      button.classList.toggle("is-active", manage);
      button.setAttribute("aria-pressed", String(manage));
      button.title = manage ? "退出管理" : "管理历史记录";
      button.setAttribute("aria-label", button.title);
    });
    const clear = document.getElementById("history-clear");
    if (clear) clear.classList.toggle("hidden", !manage);
  }

  function renderHistoryContent() {
    const host = historyHost();
    if (!host) return;
    const filter = state.history.filter || "all";
    updateHistoryManageUI();
    host.innerHTML = `
      <div class="collect-page history-page">
        <div class="collect-head">
          <div class="cat-tabs" role="tablist">
            ${historyFilters.map(([value, label]) => `<button class="cat-tab ${filter === value ? "is-active" : ""}" type="button" role="tab" aria-selected="${filter === value}" data-action="history-filter" data-filter="${value}">${label}</button>`).join("")}
          </div>
          <div class="collect-count" id="history-count"></div>
        </div>
        <div class="collect-controls">
          <div class="searchbox collect-search">
            <input id="history-search" type="search" placeholder="搜索番剧、集名或来源…" value="${esc(state.history.query || "")}" autocomplete="off" />
          </div>
        </div>
        <div id="history-cards"></div>
      </div>`;
    const input = document.getElementById("history-search");
    if (input) {
      let searchTimer = null;
      const apply = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          state.history.query = input.value;
          renderHistoryBody();
        }, 120);
      };
      input.addEventListener("input", apply);
      input.addEventListener("search", apply);
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        clearTimeout(searchTimer);
        state.history.query = input.value;
        renderHistoryBody();
      });
    }
    renderHistoryBody();
  }

  function renderHistoryBody() {
    const container = document.getElementById("history-cards");
    if (!container) return;
    const items = filteredHistory();
    const total = (state.history.items || []).length;
    const filter = state.history.filter || "all";
    const query = String(state.history.query || "").trim();
    const count = document.getElementById("history-count");
    if (count) count.textContent = `${items.length}${filter === "all" && !query ? "" : ` / ${total}`} 条`;
    $$("#settings-history-body [data-action='history-filter']").forEach((button) => {
      const active = (button.dataset.filter || "all") === filter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    if (!items.length) {
      let text = "还没有观看记录，播放一集后会出现在这里";
      if (state.history.error) text = "历史记录暂时不可用，请稍后重试";
      else if (!total) text = "还没有观看记录，播放一集后会出现在这里";
      else if (query) text = "没有找到匹配的历史记录";
      else if (filter === "online") text = "还没有在线观看记录";
      else if (filter === "offline") text = "还没有缓存观看记录";
      container.innerHTML = emptyState(query && total ? "⌕" : "◷", text);
      return;
    }
    container.innerHTML = `<div class="collect-list history-list">${items.map((item) => historyRow(item)).join("")}</div>`;
  }

  function historyRow(item) {
    const cover = historyCoverURL(item);
    const title = historyTitle(item);
    const episodeLabel = item.episode_title || `第 ${formatEpisodeNumber(item.episode || 1)} 集`;
    const kindLabel = item.kind === "offline" ? "缓存" : "在线";
    const sourceLabel = item.kind === "offline" ? "本地" : (item.source || "在线");
    const percent = historyProgressPercent(item);
    const key = esc(encodeURIComponent(item.key || ""));
    return `
      <div class="collect-row history-row">
        <div class="collect-row-cover history-cover" ${Number(item.subject_id) > 0 ? `data-action="history-detail" data-id="${Number(item.subject_id)}"` : ""}>
          ${cover
            ? `<img class="collect-img" src="${esc(cover)}" referrerpolicy="no-referrer" loading="lazy" alt="" onerror="this.style.display='none'" />`
            : `<div class="collect-fallback">◷</div>`}
        </div>
        <div class="collect-body">
          <div class="collect-title">${esc(title)}</div>
          <div class="collect-meta history-episode"><b>${esc(episodeLabel)}</b></div>
          <div class="history-progress" aria-hidden="true"><i style="width:${percent}%"></i></div>
          <div class="collect-meta">${esc(historyProgressText(item))}${Number(item.count) > 1 ? ` · 已看 ${Number(item.count)} 集` : ""}</div>
          <div class="collect-meta">${esc(kindLabel)} · ${esc(sourceLabel)} · ${esc(formatTime(item.updated_time))}</div>
          <div class="collect-foot history-actions">
            <button class="btn small primary" type="button" data-action="history-play" data-key="${key}">继续观看</button>
            ${Number(item.subject_id) > 0 ? `<button class="btn small" type="button" data-action="history-detail" data-id="${Number(item.subject_id)}">详情</button>` : ""}
            ${state.history.manage ? `<button class="btn small danger history-delete" type="button" data-action="history-delete" data-key="${key}" title="删除该记录" aria-label="删除该记录">${DELETE_ICON}</button>` : ""}
          </div>
        </div>
      </div>`;
  }

  function historyItemByKey(key) {
    return (state.history.items || []).find((item) => item.key === key);
  }

  function openHistoryPage() {
    state.settingsSection = "history";
    try { localStorage.setItem("uani_settings_section", "history"); } catch (_) {}
    if (state.route === "settings") {
      setSettingsSection("history");
      return;
    }
    navigate("#/settings");
  }

  async function resumeHistory(key) {
    const item = historyItemByKey(key);
    if (!item) return;
    const episodeTitle = item.episode_title || `${historyTitle(item)} 第 ${formatEpisodeNumber(item.episode || 1)} 集`;
    if (item.kind === "offline") {
      const path = String(item.media_path || "");
      if (!path) {
        toast("该记录缺少本地文件路径，无法继续播放", "warn");
        return;
      }
      // Offline history playback is self-contained; drop any stale detail.
      state.detail = null;
      const label = formatEpisodeNumber(item.episode || 1);
      const context = {
        kind: "local",
        name: item.bangumi_name || historyTitle(item),
        displayName: item.display_name || historyTitle(item),
        cover: item.cover || "",
        subjectId: Number(item.subject_id) || 0,
        total: Math.max(1, Number(item.episode) || 1),
        episodes: [{ episode: label, number: Number(item.episode) || 0, path, title: episodeTitle }],
        current: label,
        currentPath: path,
        episode: Number(item.episode) || 0,
      };
      openPlayer(path, episodeTitle, false, context);
      return;
    }
    if (!item.source_url) {
      toast("该在线记录缺少来源信息，请重新搜索在线资源", "warn");
      return;
    }
    // Resuming from history has no detail page behind it. Clear leftover
    // detail state so player back returns to the source popup cleanly.
    state.detail = null;
    state.watch = {
      name: item.bangumi_name || historyTitle(item),
      subjectId: Number(item.subject_id) || 0,
      displayName: item.display_name || historyTitle(item),
      cover: item.cover || "",
      loading: false,
      sources: [{
        rule: item.source || "",
        name: item.source_name || "",
        source: item.source_url,
        has_match: true,
      }],
      selected: null,
      roads: [],
      error: "",
      progress: { total: 0, done: 0 },
      queuedEpisodes: new Set(),
      downloadTasks: [],
      taskIds: {},
    };
    openWatchDialog();
    renderWatch();
    await switchWatchSource(0, {
      episodeIndex: Math.max(0, Number(item.episode_index) || 0),
      roadIndex: Math.max(0, Number(item.road) || 0),
    });
  }

  async function deleteHistoryItem(key) {
    const item = historyItemByKey(key);
    if (!item) return;
    const episodeLabel = item.episode_title || `第 ${formatEpisodeNumber(item.episode || 1)} 集`;
    if (!confirm(`删除「${historyTitle(item)} · ${episodeLabel}」这条观看记录？此操作无法撤销。`)) return;
    const query = new URLSearchParams({
      subject_id: String(Number(item.subject_id) || 0),
      name: item.bangumi_name || "",
      kind: item.kind || "online",
      source: item.source || "",
    });
    await api(`/api/history?${query.toString()}`, { method: "DELETE" });
    state.history.items = (state.history.items || []).filter((entry) => entry.key !== key);
    renderHistoryBody();
    toast("已删除该历史记录", "good");
  }

  async function clearHistory() {
    if (!confirm("清空全部观看历史？在线和缓存记录都会被删除，此操作无法撤销。")) return;
    await api("/api/history?all=1", { method: "DELETE" });
    state.history.items = [];
    renderHistoryBody();
    toast("观看历史已清空", "good");
  }

  // ---------- calendar ----------
  async function renderCalendar(force = false) {
    setActions(`<button class="btn" data-action="refresh">刷新</button>`);
    const hasCache = Object.keys(state.calendar || {}).length > 0;
    if (hasCache) renderCalendarContent();
    if (!hasCache || force) {
      if (!hasCache) view.innerHTML = loadingCards(7);
      const data = await api("/api/calendar");
      if (state.route !== "calendar") return;
      state.calendar = data || {};
      preloadCovers(Object.values(state.calendar).flat());
      renderCalendarContent();
      return;
    }
    api("/api/calendar").then((data) => {
      if (state.route !== "calendar") return;
      state.calendar = data || {};
      renderCalendarContent();
    }).catch(() => {});
  }

  const CALENDAR_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const CALENDAR_REFRESH_CHUNK = 8;

  function calendarEpisodeNames(namesArg = null) {
    if (Array.isArray(namesArg) && namesArg.length) {
      return [...new Set(namesArg.map((name) => String(name || "").trim()).filter(Boolean))];
    }
    const data = state.calendar || {};
    const names = [];
    for (const day of CALENDAR_DAYS) {
      for (const item of (Array.isArray(data[day]) ? data[day] : [])) {
        if (item && item.name) names.push(String(item.name));
      }
    }
    return [...new Set(names)];
  }

  async function requestCalendarEpisodes(names) {
    const payload = await api("/api/admin/calendar/episodes", {
      method: "POST",
      body: { names },
      admin: true,
      timeout: 90000,
    });
    return {
      payload: payload || {},
      episodes: payload && payload.episodes ? payload.episodes : {},
    };
  }

  function applyCalendarEpisodeResults(names, payload, episodes) {
    const data = state.calendar || {};
    let updated = 0;
    let failed = 0;
    let kazumiHits = 0;
    for (const name of names) {
      const info = episodes[name];
      const episode = Number(info && info.episode) || 0;
      if (episode > 0) {
        for (const day of CALENDAR_DAYS) {
          for (const item of (Array.isArray(data[day]) ? data[day] : [])) {
            if (!item || item.name !== name) continue;
            item.latest_episode = episode;
            item.latest_episode_updated = Number(info.updated_at) || 0;
            item.latest_episode_source = info.source || "";
          }
        }
        calendarEpisodeState[name] = { loading: false, error: "" };
        updated += 1;
        if (info.source === "kazumi") kazumiHits += 1;
      } else {
        const error = (payload.errors && payload.errors[name]) || "没有找到已更新的剧集";
        calendarEpisodeState[name] = { loading: false, error };
        failed += 1;
      }
    }
    return { updated, failed, kazumiHits };
  }

  async function calendarRefreshEpisodes(namesArg = null) {
    if (calendarEpisodesRunning) return;
    const unique = calendarEpisodeNames(namesArg);
    if (!unique.length) {
      toast("放送日历还没有番剧", "warn");
      return;
    }
    const chunks = [];
    for (let i = 0; i < unique.length; i += CALENDAR_REFRESH_CHUNK) {
      chunks.push(unique.slice(i, i + CALENDAR_REFRESH_CHUNK));
    }
    calendarEpisodesRunning = true;
    const snapshot = captureScrollPosition();
    let updated = 0;
    let failed = 0;
    let done = 0;
    let kazumiHits = 0;
    showLoading(`正在更新集数 0/${unique.length}…`);
    try {
      for (let index = 0; index < chunks.length; index++) {
        if (loadingText) loadingText.textContent = `正在更新集数 ${done}/${unique.length}（第 ${index + 1}/${chunks.length} 批）…`;
        const { payload, episodes } = await requestCalendarEpisodes(chunks[index]);
        const counts = applyCalendarEpisodeResults(chunks[index], payload, episodes);
        updated += counts.updated;
        failed += counts.failed;
        kazumiHits += counts.kazumiHits;
        done += chunks[index].length;
      }
      renderCalendarContent();
      withPreservedScroll(snapshot);
      const kazumiNote = kazumiHits ? `，Kazumi ${kazumiHits} 部` : "";
      showNotice("已更新集数", `成功 ${updated} 部${kazumiNote}${failed ? `，失败 ${failed} 部` : ""}`, failed ? "warn" : "good");
    } catch (err) {
      if (err && err.cancelled) return;
      showNotice("更新集数失败", err && err.message ? err.message : String(err), "bad");
    } finally {
      calendarEpisodesRunning = false;
      hideLoading();
    }
  }

  async function calendarRefreshEpisode(name) {
    const key = String(name || "").trim();
    if (!key) return;
    const current = calendarEpisodeState[key];
    if (current && current.loading) return;
    calendarEpisodeState[key] = { loading: true, error: "" };
    const snapshot = captureScrollPosition();
    renderCalendarContent();
    withPreservedScroll(snapshot);
    try {
      const { payload, episodes } = await requestCalendarEpisodes([key]);
      const counts = applyCalendarEpisodeResults([key], payload, episodes);
      renderCalendarContent();
      withPreservedScroll(snapshot);
      if (counts.failed) {
        const error = (calendarEpisodeState[key] && calendarEpisodeState[key].error) || "更新失败";
        const hint = String(error).includes("Kazumi 来源") ? "，可打开「开始观看」搜索弹窗添加别名后重试" : "";
        toast(`更新失败：${key} · ${error}${hint}`, "warn", 5200);
      } else {
        const info = episodes[key];
        const episode = Number(info && info.episode) || 0;
        toast(`已更新：${key}${episode ? ` 已更新 ${episode} 集` : ""}`, "good");
      }
    } catch (err) {
      if (err && err.cancelled) return;
      const message = err && err.message ? err.message : String(err);
      calendarEpisodeState[key] = { loading: false, error: message };
      renderCalendarContent();
      withPreservedScroll(snapshot);
      const hint = String(message).includes("Kazumi 来源") ? "，可打开「开始观看」搜索弹窗添加别名后重试" : "";
      toast(`更新失败：${key} · ${message}${hint}`, "warn", 5200);
    }
  }

  async function calendarRetryFailedEpisodes() {
    const names = Object.keys(calendarEpisodeState).filter((name) => calendarEpisodeState[name] && calendarEpisodeState[name].error);
    if (!names.length) {
      toast("没有需要重试的番剧", "warn");
      return;
    }
    await calendarRefreshEpisodes(names);
  }

  async function calendarCatchup(namesArg = "", scope = "week") {
    let names = [];
    if (namesArg) {
      names = namesArg.split("|").map((name) => name.trim()).filter(Boolean);
    } else {
      const data = state.calendar || {};
      // Only the Monday–Sunday range displayed by the broadcast calendar.
      for (const day of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
        for (const item of (Array.isArray(data[day]) ? data[day] : [])) {
          if (item.followed && item.bangumi_name) names.push(item.bangumi_name);
        }
      }
    }
    names = [...new Set(names)];
    if (!names.length) {
      toast(scope === "day" ? "当日没有已订阅的番剧可追更" : "本周（周一至周日）没有已订阅的番剧可追更", "warn");
      return;
    }
    await openFollowUpdateDialog({ names, scope });
  }

  function renderCalendarContent() {
    const data = state.calendar || {};
    const order = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    const todayKey = order[(new Date().getDay() + 6) % 7];
    const allFollowedNames = [];
    const weekMissing = [];
    for (const day of order) {
      for (const item of (Array.isArray(data[day]) ? data[day] : [])) {
        if (item.followed && item.bangumi_name) allFollowedNames.push(item.bangumi_name);
      }
    }
    const uniqueFollowed = [...new Set(allFollowedNames)];
    const failedEpisodes = Object.keys(calendarEpisodeState).filter((name) => calendarEpisodeState[name] && calendarEpisodeState[name].error);
    setActions(`<button class="btn" data-action="refresh">刷新</button><button class="btn" data-action="calendar-refresh-episodes" title="使用与「开始观看」相同的 Kazumi 规则搜索，需要网络">更新集数</button>${failedEpisodes.length ? `<button class="btn" data-action="calendar-retry-failed">重试失败 (${failedEpisodes.length})</button>` : ""}${uniqueFollowed.length ? `<button class="btn primary" data-action="calendar-catchup">追更本周 (${uniqueFollowed.length})</button>` : ""}`);

    view.innerHTML = `<div class="roads">${order.map((day) => {
      const items = Array.isArray(data[day]) ? data[day] : [];
      const followedNames = items.filter((item) => item.followed && item.bangumi_name).map((item) => item.bangumi_name);
      return `
        <section class="panel" id="day-${day}">
          <div class="panel-head">
            <h2>${dayName(day)}</h2>
            <span class="badge ${day === todayKey ? "good" : "muted"}">${items.length} 部</span>
            ${followedNames.length ? `<button class="btn small" data-action="calendar-catchup-day" data-names="${esc(followedNames.join("|"))}">追更当日</button>` : ""}
          </div>
          ${items.length ? `<div class="grid card-grid">${items.map((item, index) => {
            const installed = Number(item.installed_count || (Array.isArray(item.installed_episodes) ? item.installed_episodes.length : 0) || 0);
            const latest = Number(item.latest_episode) || 0;
            const latestUpdated = Number(item.latest_episode_updated) || 0;
            const latestSource = item.latest_episode_source === "kazumi" ? "Kazumi" : item.latest_episode_source === "datasource" ? "数据源" : "";
            const latestTitle = [
              latestUpdated ? `最后更新：${formatTime(latestUpdated)}` : "",
              latestSource ? `来源：${latestSource}` : "",
            ].filter(Boolean).join(" · ");
            const badges = [];
            if (item.followed) badges.push(`<span class="badge ${installed > 0 ? "good" : "warn"}">已缓存 ${installed} 集</span>`);
            else badges.push('<span class="badge muted">未订阅</span>');
            const episodeState = calendarEpisodeState[item.name] || {};
            const episodeLoading = !!episodeState.loading;
            const episodeError = episodeState.error || "";
            const episodeLabel = episodeLoading ? "更新中" : episodeError ? "重试" : "更新集数";
            const episodeButton = `<button class="btn small ${episodeError ? "" : "ghost"} calendar-ep-refresh" type="button" data-action="calendar-refresh-episode" data-name="${esc(item.name)}" ${episodeLoading ? "disabled" : ""} title="${esc(episodeError ? `上次更新失败：${episodeError}` : "只更新这部番剧的已更新集数")}">${episodeLoading ? '<span class="spin" style="width:10px;height:10px"></span> ' : ""}${esc(episodeLabel)}</button>`;
            return `
            <article class="show-card calendar-card" data-action="open-calendar-item" data-name="${esc(item.name)}" data-cover="${esc(item.cover || "")}" data-day="${esc(item.update_day || "")}" data-list-day="${esc(day)}" data-card-index="${index}" data-episode="${Number(item.episode || 0)}" data-subtitles="${esc((item.subtitle_group || []).join(","))}" data-status="${Number(item.status || 0)}">
              <div class="cover-wrap">
                <div class="cover-fallback">${esc((item.name || "?").slice(0, 1))}</div>
                ${coverImgTag(coverURL(item.cover), "", "cover", "", index < 8)}
                ${latest ? `<span class="cover-update-badge" title="${esc(latestTitle || "手动更新集数后显示")}">已更新 ${latest} 集</span>` : ""}
              </div>
              <div class="show-meta">
                <div class="show-name">${esc(item.name)}</div>
                <div class="show-sub"><span>源 ${Number(item.episode || 0)}</span><span>${esc(dayName(item.update_day || ""))}</span></div>
                <div class="chips" style="margin-top:6px">${badges.join("")}${episodeButton}</div>
              </div>
            </article>`;
          }).join("")}</div>` : `<p class="muted small">今天没有放送。</p>`}
        </section>`;
    }).join("")}</div>`;
  }


  function calendarDetailOption(item) {
    return {
      name: item.name,
      local: {
        name: item.name,
        cover: item.cover || "",
        update_day: item.update_day || "",
        episode: Number(item.episode || 0),
        subtitle_group: Array.isArray(item.subtitle_group) ? item.subtitle_group : [],
        status: Number(item.status || 0),
      },
    };
  }

  async function openCalendarCard(target) {
    const day = target.dataset.listDay || "";
    const items = Array.isArray(state.calendar[day]) ? state.calendar[day] : [];
    const navItems = items.map(calendarDetailOption);
    let navIndex = Number(target.dataset.cardIndex);
    if (!Number.isInteger(navIndex) || navIndex < 0 || navIndex >= navItems.length) navIndex = -1;
    const current = navIndex >= 0
      ? navItems[navIndex]
      : {
        name: target.dataset.name,
        local: {
          name: target.dataset.name,
          cover: target.dataset.cover,
          update_day: target.dataset.day,
          episode: Number(target.dataset.episode || 0),
          subtitle_group: (target.dataset.subtitles || "").split(",").filter(Boolean),
          status: Number(target.dataset.status || 0),
        },
      };
    await openSubjectDetail({ ...current, navItems, navIndex });
  }


  // ---------- kazumi timeline / recommend ----------
  const SEASON_NAMES = ["冬季", "春季", "夏季", "秋季"];
  const SEASON_MONTHS = ["1 — 3 月", "4 — 6 月", "7 — 9 月", "10 — 12 月"];

  function seasonKeyOf(date = new Date()) {
    const quarter = Math.floor(date.getMonth() / 3) + 1;
    return `${date.getFullYear()}-${quarter}`;
  }

  function parseSeasonKey(key) {
    const match = /^(\d{4})-([1-4])$/.exec(String(key || ""));
    if (!match) return null;
    return { year: Number(match[1]), quarter: Number(match[2]) };
  }

  function seasonLabel(key) {
    const parsed = parseSeasonKey(key);
    if (!parsed) return "当季新番";
    return `${parsed.year}年${SEASON_NAMES[parsed.quarter - 1]}`;
  }

  function seasonMonths(key) {
    const parsed = parseSeasonKey(key);
    return parsed ? SEASON_MONTHS[parsed.quarter - 1] : "";
  }

  function isCurrentSeason(key) {
    return key === seasonKeyOf();
  }

  function currentWeekdayCode() {
    return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()];
  }

  function currentDateLabel(date = new Date()) {
    const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${weekdays[date.getDay()]}`;
  }

  function timelineSortLabel(sort) {
    if (Number(sort) === 1) return "默认顺序";
    if (Number(sort) === 2) return "评分优先";
    return "热度优先";
  }

  function downloadedEpisodeCount(item) {
    return Number(
      item.downloaded_count ||
      (Array.isArray(item.downloaded_episodes) ? item.downloaded_episodes.length : 0) ||
      (Array.isArray(item.kazumi_episodes) ? item.kazumi_episodes.length : 0) ||
      0
    );
  }

  // Poster card used by the popular/tag page. Mirrors KazumiWeb's
  // buildPosterCard: tall cover with the title underneath, no card chrome.
  function posterCard(item, index = -1) {
    const name = item.name_cn || item.name || "未知番剧";
    const cover = coverURL(item.cover);
    const downloaded = downloadedEpisodeCount(item);
    return `
      <article class="poster-card" data-action="open-kazumi-subject" data-id="${esc(item.id)}" data-card-index="${index}">
        <div class="poster-cover-wrap">
          <div class="poster-cover-fallback">${esc(name.slice(0, 1))}</div>
          ${coverImgTag(cover, name, "poster-cover", "", index >= 0 && index < 12)}
          ${downloaded ? `<span class="cover-download-badge">已下载 ${downloaded} 集</span>` : ""}
        </div>
        <div class="poster-name">${esc(name)}</div>
      </article>`;
  }

  function kazumiCard(item, index = -1) {
    const name = item.name_cn || item.name || "未知番剧";
    const cover = coverURL(item.cover);
    const score = Number(item.score || 0);
    const scoreText = score > 0 ? score.toFixed(1) : "暂无评分";
    const tags = (item.meta_tags || []).slice(0, 2).join(" · ");
    const badgeClass = score >= 7.5 ? "good" : score > 0 ? "" : "muted";
    const downloaded = downloadedEpisodeCount(item);
    return `
      <article class="show-card" data-action="open-kazumi-subject" data-id="${esc(item.id)}" data-card-index="${index}">
        <div class="cover-wrap">
          <div class="cover-fallback">${esc(name.slice(0, 1))}</div>
          ${coverImgTag(cover, name, "cover", "", index >= 0 && index < 8)}
          ${downloaded ? `<span class="cover-download-badge">已下载 ${downloaded} 集</span>` : ""}
        </div>
        <div class="show-meta">
          <div class="show-name">${esc(name)}</div>
          <div class="show-sub"><span class="badge ${badgeClass}">${esc(scoreText)}</span><span>${esc(tags)}</span></div>
        </div>
      </article>`;
  }

  // BangumiTimelineCard: poster card matching the recommend/calendar covers,
  // with episode/tag metadata, a rating pill and an "在追" bookmark.
  let timelineStatusSets = { watching: new Set(), watched: new Set(), abandoned: new Set() };

  function timelineCard(item, index = -1) {
    const name = item.name_cn || item.name || "未知番剧";
    const cover = coverURL(item.cover);
    const score = Number(item.score || 0);
    const scoreText = score > 0 ? score.toFixed(1) : "暂无评分";
    const badgeClass = score >= 7.5 ? "good" : score > 0 ? "" : "muted";
    const meta = [];
    const epMatch = /^\s*([1-9]\d*)\s*[话話集]/.exec(String(item.info || ""));
    if (epMatch) meta.push(`${epMatch[1]} 话`);
    if (!meta.length && item.date) meta.push(String(item.date).slice(5));
    for (const raw of item.meta_tags || []) {
      const tag = String(raw || "").trim();
      if (tag && !meta.includes(tag)) meta.push(tag);
    }
    if (!meta.length && item.name && item.name !== name) meta.push(item.name);
    const metaText = meta.slice(0, 3).join(" · ");
    const watching = timelineStatusSets.watching.has(Number(item.id));
    const downloaded = downloadedEpisodeCount(item);
    const watchers = Number(item.watchers || 0);
    return `
      <article class="poster-card tl-poster-card" data-action="open-kazumi-subject" data-id="${esc(item.id)}" data-card-index="${index}">
        <div class="poster-cover-wrap">
          <div class="poster-cover-fallback">${esc(name.slice(0, 1))}</div>
          ${coverImgTag(cover, name, "poster-cover", "", index >= 0 && index < 12)}
          ${downloaded ? `<span class="cover-download-badge">已下载 ${downloaded} 集</span>` : ""}
        </div>
        <div class="poster-name">${esc(name)}</div>
        ${metaText ? `<div class="tl-poster-sub">${esc(metaText)}</div>` : ""}
        <div class="tl-poster-meta">
          <span class="badge ${badgeClass}">${esc(scoreText)}</span>
          ${watching ? '<span class="badge good">在追</span>' : ""}
          ${watchers > 0 ? `<span class="muted">${watchers.toLocaleString("zh-CN")} 人关注</span>` : ""}
        </div>
      </article>`;
  }

  function timelineCollectionSets() {
    const watching = new Set();
    const watched = new Set();
    const abandoned = new Set();
    for (const item of state.subscriptions || []) {
      const subjectID = Number(item.subject_id || 0);
      if (!subjectID) continue;
      const type = Number(item.collection_type || 3);
      if (type === 3) watching.add(subjectID);
      else if (type === 2) watched.add(subjectID);
      else if (type === 5) abandoned.add(subjectID);
    }
    return { watching, watched, abandoned };
  }

  function timelineFilterCount() {
    return [state.timeline.filterAbandoned, state.timeline.filterWatched, state.timeline.filterOnlyWatching].filter(Boolean).length;
  }

  function sortTimelineItems(items) {
    const list = (items || []).slice();
    const sort = Number(state.timeline.sort || 3);
    if (sort === 1) list.sort((a, b) => Number(a.id || 0) - Number(b.id || 0));
    else if (sort === 2) list.sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
    else list.sort((a, b) => Number(b.watchers || b.total || 0) - Number(a.watchers || a.total || 0));
    return list;
  }

  function filterTimelineItems(items, sets = timelineStatusSets) {
    let list = items || [];
    if (state.timeline.filterAbandoned) list = list.filter((item) => !sets.abandoned.has(Number(item.id)));
    if (state.timeline.filterWatched) list = list.filter((item) => !sets.watched.has(Number(item.id)));
    if (state.timeline.filterOnlyWatching) list = list.filter((item) => sets.watching.has(Number(item.id)));
    return list;
  }

  function ensureTimelineDay() {
    const days = state.timeline.days || [];
    if (!days.length) return;
    if (days.some((day) => day.weekday === state.timeline.day)) return;
    const today = currentWeekdayCode();
    const preferred = isCurrentSeason(state.timeline.season)
      ? days.find((day) => day.weekday === today)
      : null;
    const fallback = days.find((day) => (day.items || []).length) || days[0];
    state.timeline.day = (preferred || fallback).weekday;
  }

  function loadTimelineCollections() {
    if (state.subscriptions.length || state.timeline.collectionsLoaded) return;
    state.timeline.collectionsLoaded = true;
    api("/api/index/index").then((payload) => {
      if (Array.isArray(payload.data)) state.subscriptions = payload.data;
      if (state.route === "timeline") renderTimelineContent();
    }).catch(() => {
      state.timeline.collectionsLoaded = false;
    });
  }

  async function renderKazumiTimeline(force = false) {
    setActions(`<button class="btn" id="timeline-sort-btn" data-action="timeline-options">${esc(timelineSortLabel(state.timeline.sort))}</button><button class="btn" data-action="refresh">刷新</button><button class="btn" data-action="kazumi-browse-refresh">更新缓存</button><button class="btn" data-action="export-browse-cache">导出缓存</button><button class="btn" data-action="import-browse-cache">导入缓存</button><button class="btn" data-action="kazumi-browse-clear">清除缓存</button>`);
    if (!state.timeline.season) state.timeline.season = seasonKeyOf();
    loadTimelineCollections();
    const key = state.timeline.season;
    const cached = state.timeline.seasonCache[key];
    if (cached && cached.length && !force) {
      state.timeline.days = cached;
      ensureTimelineDay();
      renderTimelineContent();
      if (isCurrentSeason(key)) refreshTimelineSilently(key);
      return;
    }
    if (!cached) view.innerHTML = `<section class="panel">${loadingCards(12)}</section>`;
    await loadTimelineSeason(key, force);
  }

  async function loadTimelineSeason(key, force = false) {
    state.timeline.season = key;
    state.timeline.loading = true;
    state.timeline.error = "";
    state.timeline.days = state.timeline.seasonCache[key] || [];
    ensureTimelineDay();
    renderTimelineContent();
    const params = [];
    if (!isCurrentSeason(key)) params.push(`season=${encodeURIComponent(key)}`);
    if (force) params.push("refresh=1");
    const url = `/api/kazumi/timeline${params.length ? `?${params.join("&")}` : ""}`;
    try {
      const payload = await api(url, { timeout: 20000 });
      if (state.route !== "timeline" || state.timeline.season !== key) return;
      const days = payload.days || [];
      state.timeline.days = days;
      state.timeline.seasonCache[key] = days;
      ensureTimelineDay();
    } catch (err) {
      if (state.timeline.season === key) state.timeline.error = err.message || String(err);
    } finally {
      if (state.timeline.season === key) {
        state.timeline.loading = false;
        if (state.route === "timeline") renderTimelineContent();
      }
    }
  }

  function refreshTimelineSilently(key) {
    if (state.timeline.refreshing === key) return;
    state.timeline.refreshing = key;
    api("/api/kazumi/timeline", { timeout: 15000 }).then((payload) => {
      const days = payload.days || [];
      if (!days.length) return;
      const next = JSON.stringify(days.map((day) => [day.weekday, (day.items || []).map((item) => [item.id, downloadedEpisodeCount(item), item.watchers])]));
      const prev = JSON.stringify((state.timeline.seasonCache[key] || []).map((day) => [day.weekday, (day.items || []).map((item) => [item.id, downloadedEpisodeCount(item), item.watchers])]));
      state.timeline.seasonCache[key] = days;
      if (state.route === "timeline" && state.timeline.season === key && next !== prev) {
        state.timeline.days = days;
        ensureTimelineDay();
        renderTimelineContent();
      }
    }).catch(() => {}).finally(() => {
      if (state.timeline.refreshing === key) state.timeline.refreshing = "";
    });
  }

  function syncTimelineStickyTop() {
    const topbar = document.querySelector(".topbar");
    const height = topbar ? Math.round(topbar.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--timeline-sticky-top", `${height}px`);
  }

  function renderTimelineLead(key) {
    const lead = document.getElementById("topbar-lead");
    if (!lead) return;
    lead.innerHTML = `
      <div class="season-head" data-action="timeline-season-picker" title="切换季度">
        <h2 class="season-name">${esc(seasonLabel(key))}</h2>
        <button class="season-expand" type="button" data-action="timeline-season-picker" aria-label="切换季度">⌄</button>
      </div>`;
  }

  function renderTimelineContent() {
    const key = state.timeline.season || seasonKeyOf();
    const days = state.timeline.days || [];
    renderTimelineLead(key);
    syncTimelineStickyTop();
    timelineStatusSets = timelineCollectionSets();
    const filterCount = timelineFilterCount();
    const sortButton = document.getElementById("timeline-sort-btn");
    if (sortButton) {
      sortButton.innerHTML = `${esc(timelineSortLabel(state.timeline.sort))}${filterCount ? ` <span class="badge">${filterCount}</span>` : ""}`;
    }
    if (state.timeline.loading && !days.length) {
      view.innerHTML = `<section class="panel"><div class="empty"><div class="big"><span class="spin"></span></div><div>正在加载时间表…</div></div></section>`;
      return;
    }
    if (!days.length) {
      view.innerHTML = `<section class="panel">${emptyState("◫", state.timeline.error || "时间表暂时不可用，请稍后刷新")}<div style="text-align:center"><button class="btn" data-action="refresh">重试</button></div></section>`;
      return;
    }
    const day = days.find((item) => item.weekday === state.timeline.day) || days[0];
    state.timeline.day = day.weekday;
    const visible = filterTimelineItems(sortTimelineItems(day.items || []));
    state.timeline.visible = visible;
    preloadCovers(visible);
    const today = currentWeekdayCode();
    const viewingCurrent = isCurrentSeason(key);
    const tabs = days.map((item) => {
      const count = filterTimelineItems(item.items || []).length;
      const label = viewingCurrent && item.weekday === today ? "今天" : item.label;
      return `<button class="week-tab ${item.weekday === day.weekday ? "is-active" : ""}" data-action="timeline-day" data-day="${esc(item.weekday)}">
        <span>${esc(label)}</span><span class="count">${count}</span>
      </button>`;
    }).join("");
    const empty = filterCount
      ? `<div class="empty"><div class="big">▽</div><div>没有符合筛选的番剧</div><div style="margin-top:12px"><button class="btn" data-action="timeline-clear-filters">清除筛选</button></div></div>`
      : emptyState("◌", "这一天暂无放送");
    view.innerHTML = `
      <section class="timeline-page">
        ${state.timeline.error ? `<div class="badge warn" style="margin-bottom:12px">${esc(state.timeline.error)}</div>` : ""}
        <div class="week-bar"><div class="week-tabs">${tabs}</div></div>
        ${visible.length ? `<div class="timeline-grid poster-grid" id="timeline-grid"></div>` : empty}
      </section>`;
    if (visible.length) {
      const expected = day.weekday;
      renderGridChunked(document.getElementById("timeline-grid"), visible, timelineCard, () => state.route === "timeline" && state.timeline.day === expected);
    }
  }

  function openTimelineSeasonPicker() {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentQuarter = Math.floor(now.getMonth() / 3) + 1;
    const selected = parseSeasonKey(state.timeline.season) || parseSeasonKey(seasonKeyOf());
    const sections = [];
    for (let offset = 0; offset < 20; offset++) {
      const year = currentYear - offset;
      const buttons = [];
      for (let quarter = 1; quarter <= 4; quarter++) {
        if (year > currentYear || (year === currentYear && quarter > currentQuarter)) continue;
        const key = `${year}-${quarter}`;
        const active = selected && selected.year === year && selected.quarter === quarter;
        buttons.push(`<button class="season-opt ${active ? "is-selected" : ""}" data-action="timeline-season" data-season="${key}">
          <span>${SEASON_NAMES[quarter - 1]}</span><span class="muted small">${SEASON_MONTHS[quarter - 1]}</span>
        </button>`);
      }
      if (!buttons.length) continue;
      sections.push(`<div class="season-year"><div class="season-year-title">${year} 年</div><div class="season-grid">${buttons.join("")}</div></div>`);
    }
    modalBody.innerHTML = `<div class="sheet-handle"></div><h2 class="sheet-title">选择放送季</h2><p class="muted small">可以回看往季新番，时间表会按星期分组显示。</p><div class="season-picker">${sections.join("")}</div>`;
    modalBody.classList.remove("player-mode", "player-immersive");
    modal.classList.remove("player-mode", "player-immersive", "detail-fullscreen");
    modal.classList.add("picker-mode");
    openDialog(modal);
  }

  function openTimelineOptions() {
    const sorts = [[3, "热度优先"], [2, "评分优先"], [1, "默认顺序"]];
    const filters = [
      ["filterAbandoned", "隐藏已抛弃", "不显示标记为抛弃的番剧"],
      ["filterWatched", "隐藏已看过", "不显示标记为看过的番剧"],
      ["filterOnlyWatching", "只看在追", "只显示正在追的番剧"],
    ];
    const chips = sorts.map(([value, label]) => {
      const active = Number(state.timeline.sort) === value;
      return `<button class="chip ${active ? "active" : ""}" data-action="timeline-sort" data-sort="${value}" data-label="${label}">${active ? "✓ " : ""}${label}</button>`;
    }).join("");
    const rows = filters.map(([key, title, desc]) => {
      const active = !!state.timeline[key];
      return `<div class="option-row">
        <div class="grow"><div class="option-title">${title}</div><div class="muted small">${desc}</div></div>
        <button class="switch ${active ? "on" : ""}" type="button" role="switch" aria-pressed="${active}" data-action="timeline-filter" data-key="${key}"></button>
      </div>`;
    }).join("");
    modalBody.innerHTML = `<h2>排序与筛选</h2><p class="muted small">结果会立即应用到当前时间表</p>
      <h3 class="option-heading">排序方式</h3><div class="chips">${chips}</div>
      <h3 class="option-heading">显示范围</h3><div class="option-list">${rows}</div>`;
    openDialog(modal);
  }

  async function selectTimelineSeason(key) {
    if (!parseSeasonKey(key)) return;
    closeDialog(modal);
    if (key === state.timeline.season && (state.timeline.days || []).length) return;
    state.timeline.season = key;
    state.timeline.day = "";
    if (state.timeline.seasonCache[key] && state.timeline.seasonCache[key].length) {
      state.timeline.days = state.timeline.seasonCache[key];
      state.timeline.error = "";
      ensureTimelineDay();
      renderTimelineContent();
      if (isCurrentSeason(key)) refreshTimelineSilently(key);
      return;
    }
    await loadTimelineSeason(key, false);
  }

  // ---------- 番剧搜索（对齐 KazumiWeb search_page / search_filter_sheet） ----------
  const SEARCH_DEFAULT_TAGS = ["日常", "原创", "校园", "搞笑", "奇幻", "百合", "恋爱", "悬疑", "热血", "后宫", "机战", "轻改", "偶像", "治愈", "异世界"];
  const SEARCH_SORTS = { heat: "热度", rank: "排名", score: "评分", match: "匹配" };
  const SEARCH_SORT_MENU = { heat: "按热度排序", rank: "按排名排序", score: "按评分排序", match: "按匹配排序" };
  const SEARCH_WEEKDAY_NAMES = "一二三四五六日";
  const SEARCH_PAGE_SIZE = 20;
  const SEARCH_HISTORY_KEY = "uani_search_history";

  function defaultSearchFilter(keyword = "") {
    return { keyword: keyword || "", tags: [], sort: "heat", season: "", dateRange: null, rankRange: null, scoreRange: null, weekdays: [] };
  }

  function cloneSearchFilter(filter) {
    return JSON.parse(JSON.stringify(filter || defaultSearchFilter("")));
  }

  function searchRangeValid(range) {
    return !!range && (range.min != null || range.max != null);
  }

  function searchRangeToken(range, isDouble) {
    const fmt = (value) => value == null ? "" : isDouble ? Number(value).toFixed(1).replace(/\.0$/, "") : String(value);
    return `${fmt(range.min)}..${fmt(range.max)}`;
  }

  function searchFormatDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function searchSeasonLabels() {
    return ["冬季", "春季", "夏季", "秋季"];
  }

  function searchSeasonOptions() {
    const now = new Date();
    const labels = searchSeasonLabels();
    const out = [];
    for (let year = now.getFullYear(); year >= now.getFullYear() - 19; year--) {
      for (let quarter = 4; quarter >= 1; quarter--) {
        if (now > new Date(year, (quarter - 1) * 3, 1)) {
          out.push({ value: `${year}Q${quarter}`, label: `${year} ${labels[quarter - 1]}` });
        }
      }
    }
    return out;
  }

  function searchSeasonToDateRange(season) {
    const match = /^(\d{4})Q([1-4])$/i.exec(season || "");
    if (!match) return null;
    const year = Number(match[1]);
    const startMonth = (Number(match[2]) - 1) * 3;
    return { start: searchFormatDate(new Date(year, startMonth - 1, 1)), end: searchFormatDate(new Date(year, startMonth + 2, 1)) };
  }

  function effectiveSearchDateRange(filter) {
    if (filter && filter.dateRange && filter.dateRange.start && filter.dateRange.end) return filter.dateRange;
    return filter && filter.season ? searchSeasonToDateRange(filter.season) : null;
  }

  function searchHasAdvancedFilters(filter) {
    if (!filter) return false;
    return !!(filter.tags.length || filter.sort !== "heat" || filter.season || filter.dateRange ||
      searchRangeValid(filter.rankRange) || searchRangeValid(filter.scoreRange) || filter.weekdays.length);
  }

  function searchFilterSummary(filter) {
    if (!filter) return "";
    const parts = [...(filter.tags || [])];
    if (filter.season) parts.push(filter.season);
    else if (filter.dateRange) parts.push(`${filter.dateRange.start} 至 ${filter.dateRange.end}`);
    if (searchRangeValid(filter.scoreRange)) parts.push(`评分 ${searchRangeToken(filter.scoreRange, true)}`);
    if (searchRangeValid(filter.rankRange)) parts.push(`排名 ${searchRangeToken(filter.rankRange)}`);
    if (filter.weekdays && filter.weekdays.length) parts.push(`周${filter.weekdays.map((day) => SEARCH_WEEKDAY_NAMES[day - 1]).join("、")}`);
    return parts.join(" · ");
  }

  function searchQueryURL(filter, offset) {
    const query = new URLSearchParams();
    query.set("keyword", filter.keyword || "");
    query.set("offset", String(offset || 0));
    query.set("limit", String(SEARCH_PAGE_SIZE));
    query.set("sort", filter.sort || "heat");
    for (const tag of filter.tags || []) query.append("tag", tag);
    const range = effectiveSearchDateRange(filter);
    if (range) query.set("airDate", `${range.start}..${range.end}`);
    if (searchRangeValid(filter.rankRange)) query.set("rank", searchRangeToken(filter.rankRange));
    if (searchRangeValid(filter.scoreRange)) query.set("score", searchRangeToken(filter.scoreRange, true));
    if (filter.weekdays && filter.weekdays.length) query.set("weekday", filter.weekdays.join(","));
    return `/api/bangumi/search?${query.toString()}`;
  }

  function loadSearchHistory() {
    try {
      const list = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || "[]");
      return Array.isArray(list) ? list.filter((item) => typeof item === "string" && item.trim()) : [];
    } catch (_) {
      return [];
    }
  }

  function saveSearchHistory(list) {
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list)); } catch (_) {}
  }

  function pushSearchHistory(keyword) {
    const value = (keyword || "").trim();
    if (!value) return;
    const list = loadSearchHistory().filter((item) => item !== value);
    list.unshift(value);
    if (list.length > 10) list.length = 10;
    saveSearchHistory(list);
  }

  function searchCollectionSets() {
    const watched = new Set();
    const abandoned = new Set();
    for (const item of state.subscriptions || []) {
      const id = Number(item.subject_id || 0);
      if (!id) continue;
      const type = Number(item.collection_type || 3);
      if (type === 2) watched.add(id);
      else if (type === 5) abandoned.add(id);
    }
    return { watched, abandoned };
  }

  function filteredSearchItems(items) {
    let output = Array.isArray(items) ? items : [];
    if (!state.search.hideWatched && !state.search.hideAbandoned) return output;
    const sets = searchCollectionSets();
    if (state.search.hideWatched) output = output.filter((item) => !sets.watched.has(Number(item.id)));
    if (state.search.hideAbandoned) output = output.filter((item) => !sets.abandoned.has(Number(item.id)));
    return output;
  }

  async function ensureSearchCollections() {
    if (state.search.collectionsLoaded) return;
    state.search.collectionsLoaded = true;
    try {
      if (!state.subscriptions.length) {
        const payload = await api("/api/index/index", { timeout: 12000 });
        if (Array.isArray(payload.data)) state.subscriptions = payload.data;
      }
    } catch (_) {}
    if (state.route === "search" && state.search.submitted && !state.search.loading) renderSearchResults();
  }

  function searchResultCard(item, index = -1) {
    const name = item.name_cn || item.name || "未知番剧";
    const cover = coverURL(item.cover);
    const score = Number(item.score || 0);
    const year = String(item.date || "").slice(0, 4);
    return `
      <article class="search-result-card" data-action="open-kazumi-subject" data-id="${esc(item.id)}" data-card-index="${index}">
        <div class="search-cover-wrap">
          <div class="search-cover-fallback">${esc(name.slice(0, 1))}</div>
          ${coverImgTag(cover, name, "search-cover", "", index >= 0 && index < 8)}
        </div>
        <div class="search-result-title">${esc(name)}</div>
        <div class="search-result-meta">
          ${score > 0 ? `<span class="search-result-score">★ ${score.toFixed(1)}</span>` : ""}
          ${year ? `<span class="search-result-year">${esc(year)}</span>` : ""}
        </div>
      </article>`;
  }

  function syncSearchClearButton() {
    const input = document.getElementById("search-input");
    const button = document.getElementById("search-clear");
    if (!button) return;
    const hasValue = !!(input && input.value.trim()) || !!state.search.submitted;
    button.style.visibility = hasValue ? "visible" : "hidden";
  }

  async function renderSearchPage() {
    setActions("");
    const filter = state.search.submitted || state.search.filter;
    view.innerHTML = `
      <div class="page search ${state.search.submitted ? "has-results" : ""}" id="search-page">
        <div class="search-top">
          <form class="search-box is-high is-tall search-form" id="search-form">
            <button class="icon-btn search-submit" type="submit" aria-label="搜索">⌕</button>
            <input id="search-input" type="search" placeholder="搜索番剧名称" autocomplete="off" autocorrect="off" spellcheck="false" value="${esc(filter.keyword || "")}" />
            <button class="icon-btn search-clear" id="search-clear" type="button" aria-label="清空搜索">×</button>
          </form>
        </div>
        <div id="search-body"></div>
      </div>`;
    const topbar = document.querySelector(".topbar");
    if (topbar) document.documentElement.style.setProperty("--search-top", `${topbar.getBoundingClientRect().height}px`);
    const form = document.getElementById("search-form");
    const input = document.getElementById("search-input");
    const clear = document.getElementById("search-clear");
    if (clear) {
      clear.addEventListener("click", () => {
        state.search.filter = defaultSearchFilter("");
        state.search.submitted = null;
        state.search.items = [];
        state.search.offset = 0;
        state.search.hasMore = false;
        state.search.error = "";
        state.search.loading = false;
        state.search.generation++;
        if (input) input.value = "";
        syncSearchClearButton();
        renderSearchIdle();
        if (input) input.focus();
      });
    }
    if (input) {
      input.addEventListener("input", syncSearchClearButton);
    }
    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const keyword = input ? input.value.trim() : "";
        const draft = cloneSearchFilter(state.search.submitted || state.search.filter);
        draft.keyword = keyword;
        if (!keyword && !searchHasAdvancedFilters(draft)) {
          toast("请输入关键词或选择筛选条件", "warn");
          return;
        }
        applySearchFilters(draft);
      });
    }
    if (state.search.pendingLoad && state.search.submitted) {
      state.search.pendingLoad = false;
      loadSearchPage(true);
    } else if (state.search.submitted) {
      renderSearchResults();
    } else {
      renderSearchIdle();
    }
    syncSearchClearButton();
    ensureSearchCollections().catch(() => {});
    if (!state.search.submitted) setTimeout(() => { try { if (input) input.focus(); } catch (_) {} }, 60);
  }

  function renderSearchIdle() {
    const page = document.getElementById("search-page");
    if (page) page.classList.remove("has-results");
    const body = document.getElementById("search-body");
    if (!body) return;
    const hasOptions = searchHasAdvancedFilters(state.search.filter) || state.search.hideWatched || state.search.hideAbandoned;
    const history = loadSearchHistory();
    body.innerHTML = `
      <button class="search-filter-entry" type="button" data-action="search-filter">
        <span class="search-filter-entry-icon">☰</span>
        <span class="search-filter-entry-body">
          <span class="search-filter-entry-title">按条件查找</span>
          <span class="search-filter-entry-desc">题材、放送时间与评分</span>
        </span>
        ${hasOptions ? '<span class="search-filter-dot" aria-label="已设置筛选"></span>' : ""}
        <span class="search-filter-entry-chevron">›</span>
      </button>
      ${history.length ? `
        <div class="search-recent-head">
          <span>最近搜索</span>
          <button class="search-recent-clear" type="button" data-action="search-history-clear">清空</button>
        </div>
        <div class="search-recent-list">
          ${history.map((keyword) => `
            <div class="search-recent-item">
              <button class="search-recent-main" type="button" data-action="search-history-run" data-keyword="${esc(keyword)}">
                <span class="search-recent-icon">◷</span>
                <span class="search-recent-text">${esc(keyword)}</span>
              </button>
              <button class="search-recent-fill" type="button" data-action="search-history-fill" data-keyword="${esc(keyword)}" aria-label="填入搜索框">↖</button>
            </div>`).join("")}
        </div>` : ""}`;
  }

  function renderSearchResults() {
    const S = state.search;
    const page = document.getElementById("search-page");
    const body = document.getElementById("search-body");
    if (!body || !S.submitted) return;
    if (page) page.classList.add("has-results");
    const filter = S.submitted;
    const shown = filteredSearchItems(S.items);
    const hidden = S.items.length - shown.length;
    const summary = searchFilterSummary(filter);
    const dot = searchHasAdvancedFilters(filter) || S.hideWatched || S.hideAbandoned;
    const countText = S.loading && !S.items.length
      ? "正在搜索…"
      : `${shown.length} 部番剧${hidden > 0 ? ` · 隐藏 ${hidden} 部` : ""}`;
    body.innerHTML = `
      <div class="search-results-head">
        <div class="search-results-title">搜索结果</div>
        <div class="search-results-ctrls">
          <button class="btn ghost small search-sort-btn" type="button" data-action="search-sort">${esc(SEARCH_SORTS[filter.sort] || "热度")} ▾</button>
          <button class="icon-btn search-filter-btn${dot ? " has-dot" : ""}" type="button" data-action="search-filter" aria-label="筛选番剧">☰</button>
        </div>
      </div>
      <div class="search-results-sub" id="search-results-sub">${esc(countText)}</div>
      ${summary ? `<div class="search-results-summary">${esc(summary)}</div>` : ""}
      <div id="search-results-content"></div>`;
    const content = document.getElementById("search-results-content");
    if (!content) return;
    if (S.loading && !S.items.length) {
      content.innerHTML = `<div class="search-results-grid search-loading">${Array.from({ length: 8 }, () => '<div class="skeleton search-card-skeleton"></div>').join("")}</div>`;
      return;
    }
    if (S.error && !S.items.length) {
      content.innerHTML = `<div class="search-error">${emptyState("!", `搜索失败：${S.error}`)}<div class="search-error-actions"><button class="btn" type="button" data-action="search-retry">重试</button></div></div>`;
      return;
    }
    if (!S.items.length) {
      content.innerHTML = emptyState("⌕", "没有找到番剧");
      return;
    }
    if (!shown.length) {
      content.innerHTML = `<div class="search-hidden-empty">${emptyState("☰", "这些番剧被筛选隐藏了")}<div class="search-error-actions"><button class="btn" type="button" data-action="search-show-all">显示全部</button></div></div>`;
      return;
    }
    content.innerHTML = `<div class="search-results-grid" id="search-results-grid"></div><div class="search-results-more" id="search-more"></div>`;
    const grid = document.getElementById("search-results-grid");
    if (grid) renderGridChunked(grid, shown, searchResultCard, () => state.route === "search");
    renderSearchFooter();
    setupSearchInfiniteScroll();
  }

  function renderSearchFooter() {
    const S = state.search;
    const slot = document.getElementById("search-more");
    if (!slot) return;
    if (S.loading) {
      slot.innerHTML = '<span class="muted small"><span class="spin"></span> 正在加载更多…</span>';
      return;
    }
    if (S.error) {
      slot.innerHTML = '<button class="btn small" type="button" data-action="search-retry">重试</button>';
      return;
    }
    if (S.hasMore) {
      slot.innerHTML = '<button class="btn small" type="button" data-action="search-more">加载更多</button>';
      return;
    }
    slot.innerHTML = '<span class="muted small">已经看到全部结果</span>';
  }

  function setupSearchInfiniteScroll() {
    const S = state.search;
    if (S.observer) {
      try { S.observer.disconnect(); } catch (_) {}
      S.observer = null;
    }
    if (typeof IntersectionObserver !== "function") return;
    if (!S.submitted || !S.hasMore || S.loading) return;
    const sentinel = document.getElementById("search-more");
    if (!sentinel) return;
    S.observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadSearchPage(false);
    }, { rootMargin: "360px" });
    S.observer.observe(sentinel);
  }

  async function loadSearchPage(reset) {
    const S = state.search;
    if (!S.submitted || S.loading) return;
    if (reset) {
      S.items = [];
      S.offset = 0;
      S.hasMore = true;
      S.error = "";
    }
    if (!S.hasMore) {
      renderSearchFooter();
      return;
    }
    S.loading = true;
    S.error = "";
    const generation = S.generation;
    if (state.route === "search") renderSearchResults();
    try {
      for (let pages = 0; pages < 3; pages++) {
        const payload = await api(searchQueryURL(S.submitted, S.offset), { timeout: 15000 });
        if (S.generation !== generation || state.route !== "search") return;
        const raw = Array.isArray(payload.items) ? payload.items : [];
        const rawCount = Number.isFinite(Number(payload.rawCount)) ? Number(payload.rawCount) : raw.length;
        const known = new Set(S.items.map((item) => Number(item.id)));
        const fresh = raw.filter((item) => !known.has(Number(item.id)));
        S.items = S.items.concat(fresh);
        S.offset += rawCount;
        S.hasMore = rawCount === SEARCH_PAGE_SIZE;
        if (fresh.length || !S.hasMore) break;
      }
    } catch (err) {
      if (S.generation === generation && state.route === "search") S.error = err.message || String(err);
    } finally {
      if (S.generation === generation) {
        S.loading = false;
        if (state.route === "search") renderSearchResults();
      }
    }
  }

  function applySearchFilters(filter) {
    const S = state.search;
    const next = cloneSearchFilter(filter);
    S.filter = cloneSearchFilter(next);
    S.submitted = cloneSearchFilter(next);
    S.generation++;
    S.loading = false;
    const input = document.getElementById("search-input");
    if (input) input.value = next.keyword || "";
    syncSearchClearButton();
    if (next.keyword) pushSearchHistory(next.keyword);
    window.scrollTo({ top: 0, behavior: "smooth" });
    loadSearchPage(true);
  }

  // Detail-page tag chips jump to 番剧搜索 with that tag preselected.
  function searchByTag(tag) {
    const value = String(tag || "").trim();
    if (!value) return;
    closeDialog(modal);
    const filter = defaultSearchFilter("");
    filter.tags = [value];
    if (state.route === "search") {
      applySearchFilters(filter);
      return;
    }
    const S = state.search;
    S.filter = cloneSearchFilter(filter);
    S.submitted = cloneSearchFilter(filter);
    S.items = [];
    S.offset = 0;
    S.hasMore = false;
    S.error = "";
    S.loading = false;
    S.generation++;
    S.pendingLoad = true;
    navigate("#/search");
  }

  function openSearchSortMenu(anchor) {
    const filter = state.search.submitted || state.search.filter;
    openFloatingMenu(anchor, Object.keys(SEARCH_SORTS).map((key) => ({
      label: SEARCH_SORT_MENU[key],
      active: key === filter.sort,
      action: () => {
        const next = cloneSearchFilter(filter);
        next.sort = key;
        applySearchFilters(next);
      },
    })));
  }

  function openSearchFilterDialog() {
    const initial = state.search.submitted || state.search.filter;
    const draft = cloneSearchFilter(initial);
    let hideWatched = state.search.hideWatched;
    let hideAbandoned = state.search.hideAbandoned;
    modalBody.innerHTML = '<div class="search-filter-sheet" id="search-filter-sheet"></div>';
    openDialog(modal);
    renderFilter();

    function renderFilter() {
      const host = document.getElementById("search-filter-sheet");
      if (!host) return;
      const tags = [...new Set([...SEARCH_DEFAULT_TAGS, ...(draft.tags || [])])];
      const seasonOptions = searchSeasonOptions();
      if (draft.season && !seasonOptions.some((option) => option.value === draft.season)) {
        seasonOptions.unshift({ value: draft.season, label: draft.season });
      }
      const dateRange = draft.dateRange || { start: "", end: "" };
      const scoreOn = searchRangeValid(draft.scoreRange);
      const rankOn = searchRangeValid(draft.rankRange);
      const dateDesc = (draft.season || (draft.dateRange ? `${draft.dateRange.start} 至 ${draft.dateRange.end}` : "不限日期")) +
        (draft.weekdays.length ? ` · 已选 ${draft.weekdays.length} 天` : "");
      const scoreDesc = [scoreOn ? `评分 ${searchRangeToken(draft.scoreRange, true)}` : "", rankOn ? `排名 ${searchRangeToken(draft.rankRange)}` : ""].filter(Boolean).join(" · ") || "不限";
      host.innerHTML = `
        <h2>筛选番剧</h2>
        <section class="search-filter-section">
          <h3>排序方式</h3>
          <div class="chips">
            ${Object.keys(SEARCH_SORTS).map((key) => `<button class="chip ${draft.sort === key ? "active" : ""}" type="button" data-filter-sort="${key}">${esc(SEARCH_SORT_MENU[key])}</button>`).join("")}
          </div>
        </section>
        <section class="search-filter-section">
          <h3>题材标签 <span>${draft.tags.length ? esc(draft.tags.join("、")) : "不限题材"}</span></h3>
          <div class="chips">
            ${tags.map((tag) => `<button class="chip ${draft.tags.includes(tag) ? "active" : ""}" type="button" data-filter-tag="${esc(tag)}">${esc(tag)}</button>`).join("")}
          </div>
          <div class="search-filter-field-row">
            <input id="search-filter-tag-input" type="text" placeholder="自定义标签" autocomplete="off" />
            <button class="icon-btn" type="button" id="search-filter-tag-add" aria-label="添加标签">+</button>
          </div>
        </section>
        <section class="search-filter-section">
          <h3>放送时间 <span>${esc(dateDesc)}</span></h3>
          <div class="search-filter-field-row">
            <select id="search-filter-season">
              <option value="">不限季度</option>
              ${seasonOptions.map((option) => `<option value="${esc(option.value)}" ${option.value === draft.season ? "selected" : ""}>${esc(option.label)}</option>`).join("")}
            </select>
            ${draft.season || draft.dateRange ? '<button class="btn ghost small" type="button" id="search-filter-clear-date">清除日期</button>' : ""}
          </div>
          <div class="search-filter-label">自定义日期</div>
          <div class="search-filter-field-row">
            <input id="search-filter-date-start" type="date" value="${esc(dateRange.start || "")}" />
            <span class="muted small">至</span>
            <input id="search-filter-date-end" type="date" value="${esc(dateRange.end || "")}" />
          </div>
          <div class="search-filter-label">放送星期</div>
          <div class="chips">
            ${Array.from({ length: 7 }, (_, index) => {
              const day = index + 1;
              return `<button class="chip ${draft.weekdays.includes(day) ? "active" : ""}" type="button" data-filter-weekday="${day}">周${SEARCH_WEEKDAY_NAMES[index]}</button>`;
            }).join("")}
          </div>
        </section>
        <section class="search-filter-section">
          <h3>评分与排名 <span>${esc(scoreDesc)}</span></h3>
          <div class="search-filter-toggle-row">
            <span>限定评分</span>
            <button class="switch ${scoreOn ? "on" : ""}" type="button" role="switch" aria-pressed="${scoreOn}" data-filter-score-switch></button>
          </div>
          ${scoreOn ? `
            <div class="search-filter-slider">
              <div><span>最低评分</span><b data-filter-score-min-label>${(draft.scoreRange.min ?? 0).toFixed(1)}</b></div>
              <input type="range" min="0" max="10" step="0.5" value="${draft.scoreRange.min ?? 0}" data-filter-score-min />
            </div>
            <div class="search-filter-slider">
              <div><span>最高评分</span><b data-filter-score-max-label>${(draft.scoreRange.max ?? 10).toFixed(1)}</b></div>
              <input type="range" min="0" max="10" step="0.5" value="${draft.scoreRange.max ?? 10}" data-filter-score-max />
            </div>` : ""}
          <div class="search-filter-toggle-row">
            <span>限定排名</span>
            <button class="switch ${rankOn ? "on" : ""}" type="button" role="switch" aria-pressed="${rankOn}" data-filter-rank-switch></button>
          </div>
          ${rankOn ? `
            <div class="search-filter-slider">
              <div><span>最前排名</span><b data-filter-rank-min-label>#${draft.rankRange.min ?? 1}</b></div>
              <input type="range" min="1" max="10000" step="1" value="${draft.rankRange.min ?? 1}" data-filter-rank-min />
            </div>
            <div class="search-filter-slider">
              <div><span>最后排名</span><b data-filter-rank-max-label>#${draft.rankRange.max ?? 10000}</b></div>
              <input type="range" min="1" max="10000" step="1" value="${draft.rankRange.max ?? 10000}" data-filter-rank-max />
            </div>` : ""}
        </section>
        <section class="search-filter-section">
          <h3>收藏状态 <span>${[hideWatched ? "隐藏已看" : "", hideAbandoned ? "隐藏已弃" : ""].filter(Boolean).join(" · ") || "显示全部"}</span></h3>
          <div class="search-filter-toggle-row">
            <span>隐藏看过的番剧</span>
            <button class="switch ${hideWatched ? "on" : ""}" type="button" role="switch" aria-pressed="${hideWatched}" data-filter-hide-watched></button>
          </div>
          <div class="search-filter-toggle-row">
            <span>隐藏抛弃的番剧</span>
            <button class="switch ${hideAbandoned ? "on" : ""}" type="button" role="switch" aria-pressed="${hideAbandoned}" data-filter-hide-abandoned></button>
          </div>
        </section>
        <div class="search-filter-actions">
          <button class="btn ghost" type="button" id="search-filter-reset">重置</button>
          <button class="btn primary" type="button" id="search-filter-apply">查看结果</button>
        </div>`;

      $$("[data-filter-sort]", host).forEach((button) => button.addEventListener("click", () => {
        draft.sort = button.dataset.filterSort;
        renderFilter();
      }));
      $$("[data-filter-tag]", host).forEach((button) => button.addEventListener("click", () => {
        const tag = button.dataset.filterTag;
        draft.tags = draft.tags.includes(tag) ? draft.tags.filter((value) => value !== tag) : draft.tags.concat(tag);
        renderFilter();
      }));
      const tagInput = host.querySelector("#search-filter-tag-input");
      const addTag = () => {
        const value = tagInput ? tagInput.value.trim() : "";
        if (!value || draft.tags.includes(value)) return;
        draft.tags = draft.tags.concat(value);
        renderFilter();
      };
      if (tagInput) tagInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          addTag();
        }
      });
      const addTagButton = host.querySelector("#search-filter-tag-add");
      if (addTagButton) addTagButton.addEventListener("click", addTag);

      const seasonSelect = host.querySelector("#search-filter-season");
      if (seasonSelect) seasonSelect.addEventListener("change", () => {
        draft.season = seasonSelect.value;
        draft.dateRange = null;
        renderFilter();
      });
      const clearDate = host.querySelector("#search-filter-clear-date");
      if (clearDate) clearDate.addEventListener("click", () => {
        draft.season = "";
        draft.dateRange = null;
        renderFilter();
      });
      const startInput = host.querySelector("#search-filter-date-start");
      const endInput = host.querySelector("#search-filter-date-end");
      const applyDate = () => {
        if (!startInput || !endInput || !startInput.value || !endInput.value) return;
        draft.dateRange = { start: startInput.value, end: endInput.value };
        draft.season = "";
        renderFilter();
      };
      if (startInput) startInput.addEventListener("change", applyDate);
      if (endInput) endInput.addEventListener("change", applyDate);
      $$("[data-filter-weekday]", host).forEach((button) => button.addEventListener("click", () => {
        const day = Number(button.dataset.filterWeekday);
        draft.weekdays = draft.weekdays.includes(day)
          ? draft.weekdays.filter((value) => value !== day)
          : draft.weekdays.concat(day).sort((a, b) => a - b);
        renderFilter();
      }));

      const scoreSwitch = host.querySelector("[data-filter-score-switch]");
      if (scoreSwitch) scoreSwitch.addEventListener("click", () => {
        draft.scoreRange = scoreOn ? null : { min: 7, max: 10 };
        renderFilter();
      });
      const rankSwitch = host.querySelector("[data-filter-rank-switch]");
      if (rankSwitch) rankSwitch.addEventListener("click", () => {
        draft.rankRange = rankOn ? null : { min: 1, max: 5000 };
        renderFilter();
      });
      const scoreMin = host.querySelector("[data-filter-score-min]");
      const scoreMax = host.querySelector("[data-filter-score-max]");
      if (scoreMin) scoreMin.addEventListener("input", () => {
        draft.scoreRange.min = Math.min(Number(scoreMin.value), draft.scoreRange.max ?? 10);
        const label = host.querySelector("[data-filter-score-min-label]");
        if (label) label.textContent = Number(draft.scoreRange.min).toFixed(1);
      });
      if (scoreMax) scoreMax.addEventListener("input", () => {
        draft.scoreRange.max = Math.max(Number(scoreMax.value), draft.scoreRange.min ?? 0);
        const label = host.querySelector("[data-filter-score-max-label]");
        if (label) label.textContent = Number(draft.scoreRange.max).toFixed(1);
      });
      const rankMin = host.querySelector("[data-filter-rank-min]");
      const rankMax = host.querySelector("[data-filter-rank-max]");
      if (rankMin) rankMin.addEventListener("input", () => {
        draft.rankRange.min = Math.min(Number(rankMin.value), draft.rankRange.max ?? 10000);
        const label = host.querySelector("[data-filter-rank-min-label]");
        if (label) label.textContent = `#${draft.rankRange.min}`;
      });
      if (rankMax) rankMax.addEventListener("input", () => {
        draft.rankRange.max = Math.max(Number(rankMax.value), draft.rankRange.min ?? 1);
        const label = host.querySelector("[data-filter-rank-max-label]");
        if (label) label.textContent = `#${draft.rankRange.max}`;
      });
      const hideWatchedSwitch = host.querySelector("[data-filter-hide-watched]");
      if (hideWatchedSwitch) hideWatchedSwitch.addEventListener("click", () => {
        hideWatched = !hideWatched;
        hideWatchedSwitch.classList.toggle("on", hideWatched);
        hideWatchedSwitch.setAttribute("aria-pressed", String(hideWatched));
      });
      const hideAbandonedSwitch = host.querySelector("[data-filter-hide-abandoned]");
      if (hideAbandonedSwitch) hideAbandonedSwitch.addEventListener("click", () => {
        hideAbandoned = !hideAbandoned;
        hideAbandonedSwitch.classList.toggle("on", hideAbandoned);
        hideAbandonedSwitch.setAttribute("aria-pressed", String(hideAbandoned));
      });

      const reset = host.querySelector("#search-filter-reset");
      if (reset) reset.addEventListener("click", () => {
        Object.assign(draft, defaultSearchFilter(draft.keyword));
        hideWatched = false;
        hideAbandoned = false;
        renderFilter();
      });
      const apply = host.querySelector("#search-filter-apply");
      if (apply) apply.addEventListener("click", () => {
        state.search.hideWatched = hideWatched;
        state.search.hideAbandoned = hideAbandoned;
        try {
          localStorage.setItem("uani_search_hide_watched", hideWatched ? "1" : "0");
          localStorage.setItem("uani_search_hide_abandoned", hideAbandoned ? "1" : "0");
        } catch (_) {}
        const input = document.getElementById("search-input");
        draft.keyword = input ? input.value.trim() : draft.keyword;
        closeDialog(modal);
        if (!draft.keyword && !searchHasAdvancedFilters(draft)) {
          state.search.filter = cloneSearchFilter(draft);
          if (state.search.submitted) {
            state.search.submitted = cloneSearchFilter(draft);
            state.search.generation++;
            state.search.loading = false;
            renderSearchResults();
          } else {
            renderSearchIdle();
          }
          syncSearchClearButton();
          return;
        }
        applySearchFilters(draft);
      });
    }
  }

  const recommendTags = ["", "日常", "原创", "校园", "搞笑", "奇幻", "百合", "恋爱", "悬疑", "热血", "后宫", "机战", "轻改", "偶像", "治愈", "异世界"];

  let recommendSearchTimer = null;
  let recommendRequestId = 0;
  let recommendAbort = null;
  let recommendCategoriesGeneration = 0;

  function recommendSearchToggleButton() {
    const active = !!state.recommend.searchOpen;
    return `<button class="icon-btn history-jump recommend-search-toggle ${active ? "is-active" : ""}" type="button" data-action="toggle-recommend-search" title="搜索番剧" aria-label="搜索番剧" aria-expanded="${active ? "true" : "false"}">${SEARCH_ICON}</button>`;
  }

  async function renderKazumiRecommend(force = false) {
    setActions(`${recommendSearchToggleButton()}${historyJumpButton()}<button class="btn" data-action="refresh">刷新</button><button class="btn" data-action="kazumi-browse-refresh">更新缓存</button><button class="btn" data-action="export-browse-cache">导出缓存</button><button class="btn" data-action="import-browse-cache">导入缓存</button><button class="btn" data-action="kazumi-browse-clear">清除缓存</button>`);
    renderRecommendLead();
    const hasCache = state.recommend.subjects.length > 0;
    if (hasCache) renderRecommendPage();
    if (!state.recommend.categoriesLoaded) loadRecommendationCategories().catch(() => {});
    if (!hasCache || force) {
      if (!hasCache) view.innerHTML = `<section class="panel">${loadingCards(1)}<p class="muted small" style="text-align:center">正在请求 Bangumi，正在尝试直连与已配置的镜像…</p></section>`;
      loadRecommendations(state.recommend.query || "", !hasCache || force, false).catch(() => {});
      return;
    }
    loadRecommendations(state.recommend.query || "", false, true).catch(() => {});
  }

  function recommendHeading() {
    return state.recommend.query ? "搜索结果" : (state.recommend.tag || "热门番组");
  }

  function renderRecommendLead() {
    const lead = document.getElementById("topbar-lead");
    if (!lead) return;
    lead.innerHTML = `
      <button class="title-drop" type="button" data-action="recommend-picker">
        <span class="title-drop-text" id="recommend-title-text">${esc(recommendHeading())}</span><span class="title-drop-icon" aria-hidden="true">⌄</span>
      </button>
      <span class="badge muted" id="recommend-count">${state.recommend.subjects.length} 部</span>`;
  }

  function syncRecommendPickerButton() {
    const title = document.getElementById("recommend-title-text");
    if (title) title.textContent = recommendHeading();
  }

  // Load every cached recommendation category in one request. After the
  // browse cache has been refreshed this makes category chips switch without
  // touching the network.
  async function loadRecommendationCategories(retry = 0, generation = null) {
    if (retry === 0) {
      state.recommend.categoriesLoaded = true;
      generation = ++recommendCategoriesGeneration;
    }
    if (generation !== recommendCategoriesGeneration) return;
    let payload;
    try {
      payload = await api("/api/kazumi/recommend/all", { timeout: 10000 });
    } catch (err) {
      if (retry === 0) state.recommend.categoriesLoaded = false;
      throw err;
    }
    if (generation !== recommendCategoriesGeneration) return;
    const categories = payload && payload.categories ? payload.categories : {};
    let current = null;
    let known = 0;
    for (const [tag, subjects] of Object.entries(categories)) {
      if (!Array.isArray(subjects) || !subjects.length) continue;
      known++;
      const key = `${tag}|`;
      const existing = state.recommend.cache[key];
      if (existing && existing.subjects && existing.subjects.length >= subjects.length) continue;
      // The warmed payload is only the first page. Keep the category open for
      // infinite scroll so switching to 日常 / 原创 / ... can keep loading
      // more entries from the network just like 热门番组.
      state.recommend.cache[key] = { at: Date.now(), subjects: subjects.slice(), exhausted: false };
      if (!state.recommend.query && tag === (state.recommend.tag || "")) {
        current = state.recommend.subjects = subjects.slice();
        state.recommend.exhausted = false;
      }
    }
    if (current) {
      preloadCovers(current);
      if (state.route === "recommend" && document.getElementById("recommend-grid")) {
        const grid = document.getElementById("recommend-grid");
        grid.style.opacity = "1";
        renderGridChunked(grid, current, posterCard, () => state.route === "recommend");
        const count = document.getElementById("recommend-count");
        if (count) count.textContent = `${current.length} 部`;
        const status = document.getElementById("recommend-status");
        if (status) status.textContent = "";
        updateRecommendMore();
        setupRecommendInfiniteScroll();
      }
    }
    // The backend warms missing categories in the background. Poll a few
    // times so the chips become instant as the caches fill up.
    if (known < recommendTags.length && retry < 3) {
      const delay = [1200, 3000, 6000][retry];
      setTimeout(() => {
        loadRecommendationCategories(retry + 1, generation).catch(() => {});
      }, delay);
    }
  }

  async function loadRecommendations(keyword = "", fullRender = false, silent = false, append = false) {
    const tag = state.recommend.tag || "";
    state.recommend.query = keyword;
    const requestId = ++recommendRequestId;
    const offset = append ? state.recommend.subjects.length : 0;
    const cacheKey = `${tag}|${keyword}`;
    const cache = !append && state.recommend.cache && state.recommend.cache[cacheKey] ? state.recommend.cache[cacheKey] : null;
    const now = Date.now();
    const url = `/api/kazumi/recommend?limit=24&offset=${offset}&tag=${encodeURIComponent(tag)}&keyword=${encodeURIComponent(keyword)}`;
    const status = document.getElementById("recommend-status");
    const grid = document.getElementById("recommend-grid");

    // Stale-while-revalidate: show cached results instantly when switching.
    if (cache && cache.subjects) {
      state.recommend.subjects = cache.subjects.slice();
      state.recommend.exhausted = cache.exhausted !== false;
      preloadCovers(state.recommend.subjects);
      const gridEl = document.getElementById("recommend-grid");
      const statusEl = document.getElementById("recommend-status");
      if (fullRender || !gridEl) {
        renderRecommendPage();
      } else {
        const title = document.getElementById("recommend-title-text");
        const count = document.getElementById("recommend-count");
        gridEl.style.opacity = "0.92";
        if (!state.recommend.subjects.length) gridEl.innerHTML = emptyState("★", keyword ? "没有找到匹配的番剧，试试其他关键词" : "没有找到推荐番剧");
        else renderGridChunked(gridEl, state.recommend.subjects, posterCard, () => state.route === "recommend");
        if (title) title.textContent = recommendHeading();
        if (count) count.textContent = `${state.recommend.subjects.length} 部`;
        syncRecommendPickerButton();
        if (statusEl && !silent) statusEl.innerHTML = `<span class="spin"></span> 正在更新内容…`;
        updateRecommendMore();
        setupRecommendInfiniteScroll();
      }
      if (now - (cache.at || 0) < 120000) {
        const s = document.getElementById("recommend-status");
        const g = document.getElementById("recommend-grid");
        if (s) s.textContent = "";
        if (g) g.style.opacity = "1";
        return;
      }
    } else if (fullRender) {
      view.innerHTML = `<section class="panel">${loadingCards(1)}<p class="muted small" style="text-align:center">正在请求 Bangumi，正在尝试直连与已配置的镜像…</p></section>`;
    } else if (!silent) {
      if (status) status.innerHTML = `<span class="spin"></span> 正在加载内容…`;
      if (grid) grid.style.opacity = "0.7";
      if (!grid && !status) renderRecommendPage();
    } else {
      if (status) status.textContent = "";
      if (grid) grid.style.opacity = "1";
    }

    let payload;
    try {
      if (recommendAbort) recommendAbort.abort();
      recommendAbort = new AbortController();
      payload = await api(url, { signal: recommendAbort.signal, timeout: keyword ? 12000 : 10000 });
    } catch (err) {
      const message = err.message || String(err);
      if ((err && err.cancelled) || message === "请求已取消") return;
      if (requestId === recommendRequestId) {
        if (cache && cache.subjects) {
          const statusEl = document.getElementById("recommend-status");
          const gridEl = document.getElementById("recommend-grid");
          if (statusEl) statusEl.innerHTML = `<span class="badge warn">网络较慢</span> <span class="muted small">已显示缓存结果</span>`;
          if (gridEl) gridEl.style.opacity = "1";
        } else {
          showNotice("搜索失败", message, "bad");
          const statusEl = document.getElementById("recommend-status");
          const gridEl = document.getElementById("recommend-grid");
          if (fullRender) {
            view.innerHTML = `<section class="panel">${emptyState("!", `搜索失败：${message}`)}</section>`;
          } else {
            if (statusEl) statusEl.innerHTML = `<span class="badge bad">加载失败</span> <span class="muted small">${esc(message)}</span>`;
            if (gridEl) gridEl.style.opacity = "1";
          }
        }
      }
      return;
    }
    if (requestId !== recommendRequestId || state.route !== "recommend") return;
    const items = (payload.subjects || []).slice();
    // Tag categories paginate through the network too. Only an empty page or
    // an active keyword search marks the list as finished.
    state.recommend.exhausted = !!keyword || items.length === 0;
    state.recommend.cache[cacheKey] = { at: Date.now(), subjects: items, exhausted: state.recommend.exhausted };
    state.recommend.subjects = items;
    preloadCovers(state.recommend.subjects);
    if (payload.fallback) showNotice("在线搜索暂不可用", "已显示本地时间表中匹配的番剧。可在「设置 → Kazumi 文件 → 网络设置」中添加可用的 Bangumi 镜像后重试。", "warn");
    if (!fullRender && document.getElementById("recommend-grid")) {
      const gridEl = document.getElementById("recommend-grid");
      const statusEl = document.getElementById("recommend-status");
      if (gridEl) {
        gridEl.style.opacity = "1";
        if (!state.recommend.subjects.length) gridEl.innerHTML = emptyState("★", keyword ? "没有找到匹配的番剧，试试其他关键词" : "没有找到推荐番剧");
        else renderGridChunked(gridEl, state.recommend.subjects, posterCard, () => state.route === "recommend");
      }
      if (statusEl) statusEl.textContent = "";
      const count = document.getElementById("recommend-count");
      if (count) count.textContent = `${state.recommend.subjects.length} 部`;
      const title = document.getElementById("recommend-title-text");
      if (title) title.textContent = recommendHeading();
      syncRecommendPickerButton();
      updateRecommendMore();
      setupRecommendInfiniteScroll();
      return;
    }
    renderRecommendPage();
  }

  async function loadMoreRecommendations() {
    if (state.recommend.loadingMore) return;
    if (state.recommend.query || state.recommend.exhausted) return;
    if (!state.recommend.subjects.length) return;
    state.recommend.loadingMore = true;
    updateRecommendMore();
    const before = state.recommend.subjects.length;
    const epoch = recommendRequestId;
    const tag = state.recommend.tag || "";
    const keyword = state.recommend.query || "";
    const cacheKey = `${tag}|${keyword}`;
    try {
      const payload = await api(`/api/kazumi/recommend?limit=24&offset=${before}&tag=${encodeURIComponent(tag)}&keyword=${encodeURIComponent(keyword)}`, { timeout: 12000 });
      // A category change or a new search while this page was in flight means
      // these entries no longer belong in the grid.
      if (state.route !== "recommend" || epoch !== recommendRequestId || (state.recommend.tag || "") !== tag || (state.recommend.query || "") !== keyword) return;
      const incoming = Array.isArray(payload.subjects) ? payload.subjects : [];
      const seen = new Set(state.recommend.subjects.map((item) => Number(item.id)));
      const fresh = incoming.filter((item) => !seen.has(Number(item.id)));
      if (!incoming.length || !fresh.length) {
        state.recommend.exhausted = true;
      } else {
        state.recommend.subjects = state.recommend.subjects.concat(fresh);
        state.recommend.cache[cacheKey] = { at: Date.now(), subjects: state.recommend.subjects.slice(), exhausted: false };
        preloadCovers(fresh);
        const grid = document.getElementById("recommend-grid");
        if (grid) {
          let html = "";
          fresh.forEach((item, index) => {
            html += posterCard(item, before + index);
          });
          grid.insertAdjacentHTML("beforeend", html);
        }
        const count = document.getElementById("recommend-count");
        if (count) count.textContent = `${state.recommend.subjects.length} 部`;
      }
    } catch (err) {
      if (state.route === "recommend") showNotice("加载更多失败", err.message || String(err), "bad");
    } finally {
      state.recommend.loadingMore = false;
      updateRecommendMore();
      setupRecommendInfiniteScroll();
    }
  }

  function updateRecommendMore() {
    const slot = document.getElementById("recommend-more");
    if (!slot) return;
    const s = state.recommend;
    if (!s.subjects.length || s.query) {
      slot.innerHTML = "";
      return;
    }
    if (s.exhausted) {
      slot.innerHTML = '<span class="muted small">已经到底了</span>';
      return;
    }
    slot.innerHTML = s.loadingMore
      ? '<span class="muted small"><span class="spin"></span> 正在加载更多…</span>'
      : '<button class="btn" data-action="recommend-more">加载更多</button>';
  }

  function setupRecommendInfiniteScroll() {
    if (state.recommend.observer) {
      try { state.recommend.observer.disconnect(); } catch (_) {}
      state.recommend.observer = null;
    }
    const s = state.recommend;
    if (typeof IntersectionObserver !== "function") return;
    if (!s.subjects.length || s.query || s.exhausted || s.loadingMore) return;
    const sentinel = document.getElementById("recommend-more");
    if (!sentinel) return;
    state.recommend.observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMoreRecommendations();
    }, { rootMargin: "360px" });
    state.recommend.observer.observe(sentinel);
  }

  function openRecommendPicker() {
    const tag = state.recommend.tag || "";
    const options = recommendTags.map((item) => {
      const active = item === tag;
      return `<button class="season-opt ${active ? "is-selected" : ""}" data-action="recommend-tag" data-tag="${esc(item)}">
        <span>${item ? esc(item) : "热门番组"}</span>${active ? '<span class="muted small">当前</span>' : ""}
      </button>`;
    }).join("");
    modalBody.innerHTML = `<div class="sheet-handle"></div><h2 class="sheet-title">选择分类</h2><p class="muted small">切换推荐番剧的分类，结果会立即刷新。</p>
      <div class="season-picker"><div class="season-year"><div class="season-year-title">番剧分类</div><div class="season-grid picker-grid">${options}</div></div></div>`;
    modalBody.classList.remove("player-mode", "player-immersive");
    modal.classList.remove("player-mode", "player-immersive", "detail-fullscreen");
    modal.classList.add("picker-mode");
    openDialog(modal);
  }

  function renderRecommendPage() {
    const keyword = state.recommend.query || "";
    preloadCovers(state.recommend.subjects);
    renderRecommendLead();
    view.innerHTML = `
      <section class="popular-page">
        <div class="popular-search" id="recommend-search-row" ${state.recommend.searchOpen ? "" : "hidden"}>
          <div class="searchbox grow"><input id="recommend-search" type="search" placeholder="搜索 Bangumi 番剧…" value="${esc(keyword)}" /></div>
        </div>
        <div id="recommend-status" class="muted small" style="min-height:20px;margin-bottom:8px"></div>
        <div class="poster-grid" id="recommend-grid"></div>
        <div class="load-more-slot" id="recommend-more"></div>
      </section>`;
    const grid = document.getElementById("recommend-grid");
    if (grid) {
      if (!state.recommend.subjects.length) grid.outerHTML = emptyState("★", state.recommend.query ? "没有找到匹配的番剧，试试其他关键词" : "没有找到推荐番剧");
      else renderGridChunked(grid, state.recommend.subjects, posterCard, () => state.route === "recommend");
    }
    updateRecommendMore();
    setupRecommendInfiniteScroll();
    const input = document.getElementById("recommend-search");
    if (input) {
      input.addEventListener("input", () => {
        state.recommend.query = input.value;
        clearTimeout(recommendSearchTimer);
        recommendSearchTimer = setTimeout(() => {
          loadRecommendations(state.recommend.query, false);
        }, 550);
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          clearTimeout(recommendSearchTimer);
          loadRecommendations(state.recommend.query, false);
        }
      });
      const button = document.getElementById("recommend-search-btn");
      if (button) button.addEventListener("click", () => {
        clearTimeout(recommendSearchTimer);
        loadRecommendations(state.recommend.query, false);
      });
    }
  }

  const collectionTypes = [
    [1, "想看"],
    [2, "看过"],
    [3, "在看"],
    [4, "搁置"],
    [5, "抛弃"],
  ];

  function cancelDetailLoad() {
    if (state.detailAbort) {
      try { state.detailAbort.abort(); } catch (_) {}
      state.detailAbort = null;
    }
    if (detailPrefetchTimer) {
      clearTimeout(detailPrefetchTimer);
      detailPrefetchTimer = null;
    }
    for (const timer of state.detailTimers || []) clearTimeout(timer);
    state.detailTimers = [];
  }

  let detailPrefetchTimer = null;
  let lastDetailOpenAt = 0;
  const prefetchedEpisodeComments = new Set();
  let detailWatchSourcesKey = "";
  let detailWatchSourceCache = { name: "", sources: [], at: 0 };
  const detailWatchChapterCache = new Map();

  // In-memory detail cache. It is populated by normal detail requests and by
  // background prefetches for the adjacent cards, so previous/next remains
  // instant after the browse cache has been refreshed.
  const detailMemory = new Map();
  const clearedCollections = new Set();
  const detailMemoryTTL = 5 * 60 * 1000;
  const detailPrefetching = new Set();

  function rememberedDetail(subjectId) {
    const id = Number(subjectId || 0);
    if (!id) return null;
    const entry = detailMemory.get(id);
    if (!entry) return null;
    if (Date.now() - entry.at > detailMemoryTTL) {
      detailMemory.delete(id);
      return null;
    }
    return entry;
  }

  function rememberDetailSubject(subjectId, subject) {
    const id = Number(subjectId || 0);
    if (!id || !subject) return;
    const current = detailMemory.get(id);
    detailMemory.set(id, {
      subject,
      sections: current ? current.sections || null : null,
      at: Date.now(),
    });
  }

  function rememberDetailSection(subjectId, tab, payload) {
    const id = Number(subjectId || 0);
    const entry = id ? detailMemory.get(id) : null;
    if (!entry) return;
    entry.sections = { ...(entry.sections || {}), [tab]: payload };
    entry.at = Date.now();
  }

  function clearRememberedCollection(subjectId) {
    const id = Number(subjectId || 0);
    if (!id) return;
    const entry = detailMemory.get(id);
    if (!entry || !entry.subject) return;
    const subject = { ...entry.subject, collection_type: 0 };
    delete subject.subscription;
    entry.subject = subject;
    entry.at = Date.now();
  }

  function rememberedDetailSection(subjectId, tab) {
    const entry = rememberedDetail(subjectId);
    const section = entry && entry.sections ? entry.sections[tab] || null : null;
    // Never serve a previous "unavailable" response from memory; opening or
    // retrying the tab should ask the mirrors again.
    if (section && section.unavailable) return null;
    return section;
  }

  function prefetchDetailSubject(subjectId) {
    const id = Number(subjectId || 0);
    if (!id || detailPrefetching.has(id)) return;
    const existing = detailMemory.get(id);
    if (existing && Date.now() - existing.at < detailMemoryTTL) return;
    detailPrefetching.add(id);
    api(`/api/kazumi/subject/${id}?local=1`, { timeout: 6000 }).then((payload) => {
      if (!payload || payload.cached === false || !payload.subject) return;
      const current = detailMemory.get(id);
      detailMemory.set(id, {
        subject: payload.subject,
        sections: current ? current.sections || null : null,
        at: Date.now(),
      });
    }).catch(() => {}).finally(() => detailPrefetching.delete(id));
  }

  function prefetchAdjacentDetail(items, index, delta = 0) {
    const list = Array.isArray(items) ? items : [];
    const current = Number(index);
    if (!list.length || !Number.isInteger(current) || current < 0) return;
    const direction = Number(delta || 0);
    const offsets = direction > 0 ? [1, 2] : direction < 0 ? [-1, -2] : [-2, -1, 1, 2];
    for (const offset of offsets) {
      const item = list[current + offset];
      if (item && item.subjectId) prefetchDetailSubject(item.subjectId);
    }
  }

  function schedulePrefetchAdjacentDetail(items, index, delta = 0) {
    if (detailPrefetchTimer) clearTimeout(detailPrefetchTimer);
    // Wait for a short pause so rapid previous/next clicks do not queue up
    // extra background detail requests, then warm the direction of travel.
    detailPrefetchTimer = setTimeout(() => {
      detailPrefetchTimer = null;
      prefetchAdjacentDetail(items, index, delta);
    }, 220);
  }

  async function loadDetailHistory(requestId, signal = null) {
    const detail = state.detail;
    if (!detail) return;
    const local = detail.local || {};
    const name = String(local.bangumi_name || local.name || detail.name || "").trim();
    const subjectId = Number(detail.subjectId || local.subject_id || 0);
    if (!local.bangumi_name && !local.name) return;
    if (!name && !subjectId) return;
    detail.history = { items: [], loading: true, loaded: false, error: "" };
    if (detail.tab === "overview") renderDetail();
    else updateDetailHistoryLine();
    const query = new URLSearchParams();
    if (subjectId > 0) query.set("subject_id", String(subjectId));
    if (name) query.set("name", name);
    try {
      const payload = await api(`/api/history/show?${query.toString()}`, { timeout: 12000, ...(signal ? { signal } : {}) });
      if (!state.detail || state.detail._requestId !== requestId) return;
      state.detail.history = {
        items: Array.isArray(payload.items) ? payload.items : [],
        loading: false,
        loaded: true,
        error: "",
      };
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (!state.detail || state.detail._requestId !== requestId) return;
      state.detail.history = { items: [], loading: false, loaded: true, error: err.message || String(err) };
    }
    if (!state.detail) return;
    // The pre-play page resumes the newest recorded episode; warm its comments
    // as well so the player panel is instant on the first open.
    const latest = (state.detail.history.items || []).find((item) => Number(item.episode) > 0);
    if (latest && state.detail.subjectId) {
      prefetchEpisodeComments(state.detail.subjectId, Math.floor(Number(latest.episode) || 0));
    }
    if (state.detail.tab === "overview") renderDetail();
    else updateDetailHistoryLine();
  }

  async function openSubjectDetail(options = {}) {
    modalBody.classList.remove("player-mode", "player-immersive");
    modal.classList.remove("player-mode", "player-immersive", "picker-mode");
    modal.classList.add("detail-fullscreen");
    let local = options.local || null;
    const name = String(options.name || (local && local.bangumi_name) || (local && local.name) || "").trim();
    const subjectId = Number(options.subjectId || 0);
    if (subjectId && clearedCollections.has(subjectId)) {
      local = null;
    }
    const navItems = Array.isArray(options.navItems) ? options.navItems : [];
    let navIndex = Number(options.navIndex);
    if (!Number.isInteger(navIndex) || navIndex < 0 || navIndex >= navItems.length) navIndex = -1;
    const localOnly = !!options.localOnly;
    const navDelta = Number(options.navDelta || 0);
    cancelDetailLoad();
    const controller = new AbortController();
    state.detailAbort = controller;
    const timers = [];
    state.detailTimers = timers;
    state.detail = {
      subjectId,
      subject: null,
      local,
      name,
      tab: "overview",
      sections: {},
      history: { items: [], loading: false, loaded: false, error: "" },
      collectionType: local && local.bangumi_name ? Number(local.collection_type || 3) : 0,
      collectionLoaded: false,
      navItems,
      navIndex,
      localOnly,
      loading: !!(subjectId || name),
      loadError: "",
    };
    const remembered = subjectId ? rememberedDetail(subjectId) : null;
    if (remembered && remembered.subject) {
      applySubjectMeta({ subject: remembered.subject });
      if (remembered.sections) state.detail.sections = { ...remembered.sections };
      state.detail.loading = false;
    }
    openDialog(modal);
    renderDetail();
    // Warm the previous/next cards. The first open prefetches immediately;
    // rapid clicking is debounced so extra requests do not pile up.
    const now = Date.now();
    const rapidNavigation = now - lastDetailOpenAt < 600;
    lastDetailOpenAt = now;
    if (rapidNavigation) {
      schedulePrefetchAdjacentDetail(navItems, navIndex, navDelta);
    } else {
      prefetchAdjacentDetail(navItems, navIndex, navDelta);
    }
    const requestId = (state.detail._requestId = (state.detail._requestId || 0) + 1);
    const alive = () => state.detail._requestId === requestId && !controller.signal.aborted;
    const localQuery = localOnly ? "?local=1" : "";
    (async () => {
      try {
        if (subjectId) {
          // Local-only navigation can use the remembered copy directly. When
          // the cache was refreshed before browsing, this is the same data
          // the server would return, so avoid another round trip.
          const cached = rememberedDetail(subjectId);
          if (!(localOnly && cached && cached.subject)) {
            const payload = await api(`/api/kazumi/subject/${subjectId}${localQuery}`, { signal: controller.signal, timeout: localOnly ? 4000 : 12000 });
            if (!alive() || state.detail.subjectId !== subjectId) return;
            applySubjectMeta(payload);
            if (payload.subject) rememberDetailSubject(subjectId, payload.subject);
          }
        } else if (name) {
          try {
            const payload = await api(`/api/kazumi/lookup?name=${encodeURIComponent(name)}${localOnly ? "&local=1" : ""}`, { signal: controller.signal, timeout: localOnly ? 4000 : 12000 });
            if (!alive() || state.detail.name !== name) return;
            applySubjectMeta(payload);
            const resolved = Number(payload.subject_id || (payload.subject && payload.subject.id) || 0);
            if (resolved && payload.subject) rememberDetailSubject(resolved, payload.subject);
          } catch (err) {
            if (err && err.name === "AbortError") return;
            if (alive()) state.detail.subject = null;
          }
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (alive()) state.detail.loadError = err.message || String(err);
      } finally {
        if (alive()) {
          state.detail.loading = false;
          renderDetail();
          loadOpenListEpisodesForDetail().catch(() => {});
        }
      }
      if (alive()) loadDetailHistory(requestId, controller.signal);
      if (alive()) loadDetailEpisodes();
      if (!alive() || !state.detail.subjectId) return;
      renderDetail();
      if (state.token && !localOnly) loadCollectionType(state.detail.subjectId, controller.signal).catch(() => {});
      // Warm the pre-play page's network data (sources and episode comments)
      // while the viewer is still reading the detail page.
      timers.push(setTimeout(() => {
        if (!alive()) return;
        prefetchDetailWatchSources();
        if (state.detail.subjectId) prefetchEpisodeComments(state.detail.subjectId, 1);
      }, 800));
      // Prefetch sections lazily; local-only navigation never touches the network.
      const hasLocalDetail = localOnly || !!((state.detail.local && (state.detail.local.downloaded || (state.detail.local.player && Object.keys(state.detail.local.player).length))));
      const prefetchDelay = hasLocalDetail ? 500 : 200;
      timers.push(setTimeout(() => {
        if (!alive() || !state.detail.subjectId) return;
        for (const tab of ["characters", "relations"]) {
          if (!state.detail.sections[tab]) prefetchDetailSection(tab, requestId, controller.signal).catch(() => {});
        }
        timers.push(setTimeout(() => {
          if (!alive() || !state.detail.subjectId) return;
          for (const tab of ["staff", "comments"]) {
            if (!state.detail.sections[tab]) prefetchDetailSection(tab, requestId, controller.signal).catch(() => {});
          }
        }, hasLocalDetail ? 700 : 700));
      }, prefetchDelay));
    })();
  }

  async function prefetchDetailSection(tab, requestId = state.detail._requestId, signal = null) {
    const endpoint = { comments: "comments", characters: "characters", relations: "relations", staff: "staff" }[tab];
    if (!endpoint || !state.detail.subjectId || (state.detail.sections[tab] && state.detail.sections[tab].loading)) return;
    const subjectId = state.detail.subjectId;
    const rid = requestId;
    if (!state.detail.sections[tab]) {
      const rememberedSection = rememberedDetailSection(subjectId, tab);
      if (rememberedSection) {
        state.detail.sections[tab] = rememberedSection;
        if (state.detail._requestId === rid && state.detail.tab === tab) renderDetail();
        return;
      }
    }
    const suffix = state.detail.localOnly ? "?local=1" : "";
    state.detail.sections[tab] = { loading: true };
    try {
      const payload = await api(`/api/kazumi/subject/${subjectId}/${endpoint}${suffix}`, signal ? { signal } : {});
      if (state.detail._requestId !== rid || state.detail.subjectId !== subjectId) return;
      state.detail.sections[tab] = payload;
      if (!(payload && payload.unavailable)) rememberDetailSection(subjectId, tab, payload);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (state.detail._requestId !== rid || state.detail.subjectId !== subjectId) return;
      // Keep prefetch failures silent/non-sticky so opening the tab can retry.
      state.detail.sections[tab] = null;
    }
    if (state.detail._requestId === rid && state.detail.tab === tab) renderDetail();
  }

  function applySubjectMeta(payload) {
    const subject = payload.subject || null;
    state.detail.subject = subject;
    if (payload.subject_id) state.detail.subjectId = Number(payload.subject_id);
    const cleared = clearedCollections.has(Number(state.detail.subjectId));
    if (subject && subject.subscription && !cleared) {
      const current = state.detail.local || {};
      state.detail.local = {
        ...current,
        ...subject.subscription,
        player: { ...(current.player || {}), ...(subject.subscription.player || {}) },
      };
    }
    if (cleared) {
      state.detail.collectionType = 0;
      return;
    }
    const collectionType = Number(subject && subject.collection_type || payload.collection_type || 0);
    if (collectionType > 0) state.detail.collectionType = collectionType;
    else if (state.detail.local && state.detail.local.bangumi_name) state.detail.collectionType = 3;
  }

  function detailName() {
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    return subject.name_cn || subject.name || local.bangumi_name || local.name || state.detail.name || "番剧详情";
  }

  // Aliases that are used when searching for the anime. The displayed title
  // and the original Japanese name (shown under the title) are not aliases.
  function detailAliasList() {
    if (!state.detail) return [];
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    const display = detailName();
    const seen = new Set([display]);
    const original = String(subject.name || "").trim();
    if (original) seen.add(original);
    const values = [];
    const push = (value) => {
      const text = String(value || "").trim();
      if (!text || seen.has(text)) return;
      seen.add(text);
      values.push(text);
    };
    push(local.display_name);
    push(subject.name_cn);
    const custom = Array.isArray(local.custom_aliases) ? local.custom_aliases : [];
    custom.forEach(push);
    const localAliases = Array.isArray(local.aliases) ? local.aliases : [];
    localAliases.forEach(push);
    const aliases = Array.isArray(subject.aliases) ? subject.aliases : [];
    aliases.forEach(push);
    return values;
  }

  function openDetailAliasesMenu(anchor) {
    const aliases = detailAliasList();
    if (!aliases.length) return;
    openFloatingMenu(anchor, aliases.map((label) => ({ label })));
  }

  function detailCover() {
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    const candidates = [subject.cover, local.cover].filter(Boolean);
    const localFirst = candidates.find((value) => String(value).startsWith("/")) || candidates[0] || "";
    return coverURL(localFirst);
  }

  function detailNavigation() {
    const items = state.detail.navItems || [];
    const index = Number(state.detail.navIndex);
    let html = `<div class="detail-nav"><button class="btn small" data-action="detail-back">← 返回</button>`;
    if (items.length >= 2 && index >= 0) {
      html += `
        <button class="btn small" data-action="detail-nav" data-delta="-1" ${index <= 0 ? "disabled" : ""}>‹ 上一部</button>
        <span class="muted small">${index + 1} / ${items.length}</span>
        <button class="btn small" data-action="detail-nav" data-delta="1" ${index >= items.length - 1 ? "disabled" : ""}>下一部 ›</button>`;
    }
    return html + `</div>`;
  }

  async function navigateDetail(delta) {
    const items = state.detail.navItems || [];
    const index = Number(state.detail.navIndex);
    const next = index + Number(delta || 0);
    if (!delta || index < 0 || next < 0 || next >= items.length) return;
    const now = Date.now();
    if (state.detailNavLock && now - state.detailNavLock < 60) return;
    state.detailNavLock = now;
    modalBody.scrollTop = 0;
    // Previous/next navigation is local-only so it never waits for the network.
    await openSubjectDetail({ ...items[next], navItems: items, navIndex: next, localOnly: true, navDelta: Number(delta || 0) });
  }

  function detailHistorySummary(local) {
    if (!local || !local.bangumi_name) return "";
    const history = (state.detail && state.detail.history) || {};
    const items = Array.isArray(history.items) ? history.items : [];
    const latest = items[0] || null;
    if (latest) {
      const percent = historyProgressPercent(latest);
      const percentText = percent > 0 && !latest.finished ? `（${percent}%）` : "";
      const finished = items.filter((item) => item.finished).length;
      return `<span class="badge muted">观看历史</span><span class="muted small">上次观看 EP ${esc(formatEpisodeNumber(latest.episode))} · ${esc(historyProgressText(latest))}${percentText}</span><span class="muted small">已看 ${items.length} 集${finished ? ` · ${finished} 集已看完` : ""}</span>`;
    }
    if (history.loading || !history.loaded) return `<span class="badge muted">观看历史</span><span class="muted small">正在读取观看记录…</span>`;
    if (history.error) return `<span class="badge muted">观看历史</span><span class="muted small">观看记录暂时不可用</span>`;
    return `<span class="badge muted">观看历史</span><span class="muted small">暂无观看记录</span>`;
  }

  // Update only the hero summary so loading history never rebuilds the whole
  // detail body (and never resets scroll while another tab is open).
  function updateDetailHistoryLine() {
    if (!state.detail) return;
    const line = detailHistorySummary(state.detail.local || {});
    const host = modalBody.querySelector(".detail-hero-history");
    if (host) {
      host.innerHTML = line;
      host.style.display = line ? "" : "none";
      return;
    }
    if (!line) return;
    const chips = modalBody.querySelector(".detail-hero-chips");
    if (!chips) return;
    const div = document.createElement("div");
    div.className = "chips detail-hero-history";
    div.innerHTML = line;
    chips.insertAdjacentElement("afterend", div);
  }

  function detailAirDateLabel(value) {
    const match = /^(\d{4})-(\d{1,2})/.exec(String(value || ""));
    if (!match) return String(value || "");
    return `${match[1]} 年 ${Number(match[2])} 月`;
  }

  function detailInfoMatch(subject) {
    return /(\d+)\s*[话話集]\s*\/\s*(\d{4})[年-](\d{1,2})(?:[月-](\d{1,2}))?/.exec(String((subject && subject.info) || ""));
  }

  function leadingInt(value) {
    const match = /(\d+)/.exec(String(value || "").replace(/^[全共约約\s]+/, ""));
    return match ? Number(match[1]) : 0;
  }

  function detailEpisodeTotal(subject) {
    const explicit = Number(subject && subject.eps) || 0;
    if (explicit > 0) return explicit;
    const fields = Array.isArray(subject && subject.info_fields) ? subject.info_fields : [];
    for (const field of fields) {
      const key = String((field && (field.key || field.Key)) || "");
      if (!/(话数|話數|集数|集數)/.test(key)) continue;
      const value = leadingInt(field.value || field.Value);
      if (value > 0) return value;
    }
    const info = String((subject && subject.info) || "");
    const fieldMatch = /(?:话数|話數|集数|集數)\s*[:：=]\s*([^\n]+)/.exec(info);
    if (fieldMatch) {
      const value = leadingInt(fieldMatch[1]);
      if (value > 0) return value;
    }
    const match = detailInfoMatch(subject || {});
    return match ? Number(match[1]) || 0 : 0;
  }

  function detailRecordedEpisode(local) {
    return Math.max(
      Number(local && local.episode) || 0,
      ...(Array.isArray(local && local.episodes) ? local.episodes.map((episode) => Number(episode) || 0) : []),
    );
  }

  // A date-only estimate grows forever for shows without a known total and can
  // produce values like "连载至 168". Prefer the actual recorded episode in
  // that case, and cap the estimate by the total whenever it is known.
  function detailDatePassed(value) {
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(value || ""));
    if (!match) return false;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const date = `${match[1]}-${String(Number(match[2])).padStart(2, "0")}-${String(Number(match[3])).padStart(2, "0")}`;
    return date <= today;
  }

  function detailAiringProgress(subject, local, episodeData) {
    const total = detailEpisodeTotal(subject) || Number(subject && subject.total_episodes) || 0;
    const recorded = detailRecordedEpisode(local);
    let aired = Number(subject && subject.aired_episodes) || 0;
    let completed = !!(subject && subject.completed === true) || Number(subject && subject.collection_type) === 2;
    let exact = false;
    // 选集 uses the real episode list. When every scheduled episode has an air
    // date in the past, the show is finished even if only one local/downloaded
    // episode was recorded. This keeps old completed shows from showing
    // "连载至 1 · 全 12 话" forever.
    const data = episodeData || (state.detail && state.detail.episodes) || null;
    if (data && data.loaded && !data.error && Array.isArray(data.items) && data.items.length && total > 0) {
      const ctx = detailEpisodeContext();
      let airedFromAPI = 0;
      let allAired = true;
      for (let ep = 1; ep <= total; ep += 1) {
        const info = ctx.apiMap.get(ep);
        if (!info || !detailEpisodeIsAired(info, ep, ctx)) {
          allAired = false;
          continue;
        }
        airedFromAPI = ep;
      }
      aired = Math.max(aired, recorded, airedFromAPI);
      completed = completed || allAired;
      exact = true;
    }
    if (!exact) {
      const estimated = estimateAiredEpisodes(detailAirDate(subject), total);
      const airing = !!(subject && subject.airing === true);
      if (aired <= 0) aired = recorded > 0 ? recorded : estimated;
      else aired = Math.max(aired, recorded);
      // A show listed in the current-season 时间表 is still airing even when
      // the date estimate has reached the planned total.
      if (!completed && !airing && subject && detailDatePassed(subject.end_date)) completed = true;
      if (!completed && !airing && total > 0 && aired >= total) completed = true;
    }
    if (total > 0) aired = Math.min(total, Math.max(0, aired));
    else aired = recorded;
    if (completed && total > 0) aired = total;
    return { aired, total, recorded, completed };
  }

  function detailAirDate(subject) {
    const explicit = String((subject && subject.date) || "").trim();
    if (explicit) return explicit;
    const match = detailInfoMatch(subject || {});
    if (!match) return "";
    return `${match[2]}-${match[3]}${match[4] ? `-${match[4]}` : ""}`;
  }

  function detailUpdateDayLabel(subject, local) {
    const direct = local && local.update_day ? dayName(local.update_day) : "";
    if (direct && direct !== "未知") return direct;
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(detailAirDate(subject));
    if (!match) return "";
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(date.getTime())) return "";
    return dayName(["sun", "mon", "tue", "wed", "thu", "fri", "sat"][date.getDay()]);
  }

  function estimateAiredEpisodes(dateStr, total) {
    const match = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/.exec(String(dateStr || ""));
    if (!match) return 0;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3] || 1));
    if (Number.isNaN(date.getTime())) return 0;
    const now = Date.now();
    if (date.getTime() > now) return 0;
    const weeks = Math.floor((now - date.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1;
    return total > 0 ? Math.max(0, Math.min(total, weeks)) : Math.max(0, weeks);
  }

  function detailSummaryText(subject) {
    return String((subject && subject.summary) || "")
      .replace(/\r\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function detailCollectionLabel() {
    const type = Number((state.detail && state.detail.collectionType) || 0);
    const found = collectionTypes.find(([value]) => value === type);
    return found ? found[1] : "";
  }

  function localRatings() {
    try {
      const parsed = JSON.parse(localStorage.getItem("uani_ratings") || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function localRatingFor(subjectId) {
    const value = Number(localRatings()[String(Number(subjectId) || 0)] || 0);
    return Math.max(0, Math.min(10, value));
  }

  function saveLocalRating(subjectId, value) {
    const id = String(Number(subjectId) || 0);
    if (!id || id === "0") return;
    const map = localRatings();
    if (Number(value) > 0) map[id] = Math.max(1, Math.min(10, Number(value)));
    else delete map[id];
    localStorage.setItem("uani_ratings", JSON.stringify(map));
  }

  function openDetailRatingMenu(anchor) {
    if (!state.detail || !state.detail.subjectId) return;
    const subjectId = Number(state.detail.subjectId);
    const current = localRatingFor(subjectId);
    const items = [];
    for (let value = 10; value >= 1; value--) {
      items.push({
        label: `${value} 分`,
        active: value === current,
        action: () => {
          saveLocalRating(subjectId, value);
          toast(`已评分：${value} 分`, "good", 3000);
          renderDetail();
        },
      });
    }
    if (current > 0) {
      items.push({
        label: "清除评分",
        danger: true,
        action: () => {
          saveLocalRating(subjectId, 0);
          toast("已清除评分", "good", 3000);
          renderDetail();
        },
      });
    }
    openFloatingMenu(anchor, items);
  }

  function renderDetail() {
    // Late async detail responses must never overwrite an open player. The
    // player can be launched from the source popup before every detail request
    // has settled, so guard here instead of relying on call ordering.
    if (!state.detail) return;
    if (state.playerPending && modalBody.querySelector(".player-pending")) return;
    if (modal.classList.contains("player-mode") && modalBody.querySelector("#player-video")) return;
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    const name = detailName();
    const cover = detailCover();
    const aliasValues = detailAliasList();
    const aliasButton = aliasValues.length ? `
      <button class="detail-alias-btn" type="button" data-action="detail-aliases" title="${esc(aliasValues.join(" / "))}" aria-label="查看别名">
        <span class="detail-alias-text">${esc(aliasValues[0])}</span>
        ${aliasValues.length > 1 ? `<span class="detail-alias-more">+${aliasValues.length - 1}</span>` : ""}
      </button>` : "";
    const score = Number(subject.score || local.score || 0);
    const platform = typeof subject.platform === "string"
      ? subject.platform
      : (subject.platform && (subject.platform.typeCN || subject.platform.type)) || "";
    const history = state.detail.history || {};
    const historyItems = Array.isArray(history.items) ? history.items : [];
    const latestHistory = historyItems[0] || null;
    const collectionLabel = detailCollectionLabel() || (local.bangumi_name ? "在看" : "");
    const myRating = state.detail.subjectId ? localRatingFor(state.detail.subjectId) : 0;
    const totalEpisodes = detailEpisodeTotal(subject);
    const airDate = detailAirDate(subject);
    const collectionStats = subject.collection_stats && typeof subject.collection_stats === "object" ? subject.collection_stats : null;
    const openListLine = local.openlist_matched && !local.bangumi_name && !local.name
      ? `<span class="badge">OpenList</span><span class="muted small">已匹配 ${localPlayerEntries().length} 集</span>`
      : "";
    const localLine = !local.bangumi_name && local.name
      ? `<span class="badge">放送日历</span><span class="muted small">${esc(dayName(local.update_day || ""))} · EP ${Number(local.episode || 0)}</span>`
      : !local.bangumi_name
        ? openListLine
        : "";
    const airing = detailAiringProgress(subject, local);
    const airedEpisodes = airing.aired;
    const completed = airing.completed;
    const updateDay = detailUpdateDayLabel(subject, local);
    let airingText = "";
    if (completed) {
      airingText = totalEpisodes > 0 ? `全${totalEpisodes}话 已完结` : "已完结";
    } else {
      const airingBits = [];
      if (totalEpisodes > 0 && airedEpisodes > 0) airingBits.push(`${airedEpisodes}/${totalEpisodes}`);
      else if (airedEpisodes > 0) airingBits.push(`连载至 ${airedEpisodes} 话`);
      if (updateDay) airingBits.push(updateDay);
      if (airingBits.length) airingText = `更新中 ${airingBits.join(" · ")}`;
    }
    const historyLine = detailHistorySummary(local);
    // Animeko-style collection button: one pill shows the current Bangumi
    // status and opens every status (plus 未追) in a compact popover. All
    // states are still saved locally first, so no Bangumi login is required.
    const collectPill = (state.detail.subjectId || local.bangumi_name) ? `
      <button class="detail-collect-pill${collectionLabel ? " is-active" : ""}" type="button" data-action="detail-collection-menu" aria-haspopup="menu" title="设置 Bangumi 收藏状态">
        <span class="detail-collect-icon">${collectionLabel ? "♥" : "♡"}</span>
        <span>${esc(collectionLabel || "收藏")}</span>
        <span class="detail-collect-caret">▾</span>
      </button>` : "";
    const collectionStatsLine = collectionStats
      ? `<div class="detail-collection-stats">${Number(collectionStats.collect || 0).toLocaleString("zh-CN")} 收藏 · ${Number(collectionStats.doing || 0).toLocaleString("zh-CN")} 在看 · ${Number(collectionStats.dropped || 0).toLocaleString("zh-CN")} 抛弃</div>`
      : "";
    const stars = Array.from({ length: 5 }, (_, index) => {
      const filled = score > 0 && index < Math.round(score / 2);
      return `<span class="${filled ? "" : "is-empty"}">★</span>`;
    }).join("");
    const watchLabel = latestHistory && Number(latestHistory.episode) > 0
      ? `继续观看 EP ${formatEpisodeNumber(latestHistory.episode)}`
      : "开始观看";
    const navIndex = Number(state.detail.navIndex);
    const navItems = state.detail.navItems || [];
    const pager = navItems.length >= 2 && navIndex >= 0 ? `
      <div class="detail-pager">
        <button class="icon-btn overlay" type="button" data-action="detail-nav" data-delta="-1" ${navIndex <= 0 ? "disabled" : ""} aria-label="上一部">‹</button>
        <span>${navIndex + 1} / ${navItems.length}</span>
        <button class="icon-btn overlay" type="button" data-action="detail-nav" data-delta="1" ${navIndex >= navItems.length - 1 ? "disabled" : ""} aria-label="下一部">›</button>
      </div>` : "";
    const tabs = state.detail.subjectId ? `
      <div class="detail-tabs">
        ${[["overview", "详情"], ["comments", "吐槽"], ["characters", "角色"], ["relations", "关联"], ["staff", "制作人员"]].map(([key, label]) => `<button class="tab ${state.detail.tab === key ? "active" : ""}" data-action="detail-tab" data-tab="${key}">${label}</button>`).join("")}
      </div>` : "";
    modalBody.innerHTML = `
      <div class="detail-page">
        <header class="detail-hero">
          ${cover ? coverImgTag(cover, "", "detail-hero-bg", 'aria-hidden="true"', true) : ""}
          <div class="detail-hero-top">
            <button class="icon-btn overlay" type="button" data-action="detail-back" aria-label="返回">←</button>
            <div class="spacer"></div>
            ${pager}
            ${subject.url ? `<a class="icon-btn overlay" href="${esc(subject.url)}" target="_blank" rel="noopener" aria-label="打开 bgm.tv" title="打开 bgm.tv">↗</a>` : ""}
          </div>
          <div class="detail-hero-inner">
            <div class="detail-hero-row">
              <div class="detail-cover-wrap">
                <div class="detail-cover detail-cover-fallback">${esc(name.slice(0, 1))}</div>
                ${cover ? coverImgTag(cover, name, "detail-cover", `data-action="open-image" data-src="${esc(cover)}" data-title="${esc(name)}"`, true) : ""}
              </div>
              <div class="detail-hero-meta">
                <div class="detail-hero-head">
                  <div class="detail-title-row">
                    <h1 class="detail-hero-title">${esc(name)}</h1>
                    ${aliasButton}
                  </div>
                  ${subject.name && subject.name !== name ? `<div class="detail-original-name">${esc(subject.name)}</div>` : ""}
                  <div class="detail-hero-pills">
                    ${airDate ? `<span class="detail-pill">${esc(detailAirDateLabel(airDate))}</span>` : ""}
                    ${platform ? `<span class="detail-pill">${esc(platform)}</span>` : ""}
                    ${local.bangumi_name ? `<span class="detail-pill accent">订阅中</span>` : ""}
                  </div>
                  ${airingText ? `<div class="detail-airing-line">${esc(airingText)}</div>` : ""}
                </div>
                ${state.detail.subjectId ? `<div class="detail-rating-line">
                  <span class="detail-score-big">${score > 0 ? score.toFixed(1) : "暂无"}</span>
                  <span class="detail-stars">${stars}</span>
                  <div class="detail-rating-meta">
                    <button class="detail-my-rating${myRating ? " is-rated" : ""}" type="button" data-action="detail-rating" title="设置你的评分">你的评分${myRating ? `: ${myRating}` : ""}</button>
                    ${subject.total ? `<span>${Number(subject.total).toLocaleString("zh-CN")} 人评分</span>` : ""}
                    ${subject.rank ? `<span>Bangumi Ranked #${Number(subject.rank)}</span>` : ""}
                  </div>
                </div>` : ""}
                ${localLine ? `<div class="chips detail-hero-chips">${localLine}</div>` : ""}
                ${historyLine ? `<div class="chips detail-hero-history">${historyLine}</div>` : ""}
                ${collectionStatsLine}
                <div class="detail-primary-actions">
                  ${collectPill}
                  <button class="detail-watch-btn" type="button" data-action="start-watching" data-name="${esc(name)}"><span class="detail-fab-icon">▶</span>${esc(watchLabel)}</button>
                  <button class="btn small detail-source-download-btn" type="button" data-action="source-download" data-name="${esc(name)}" title="使用当前数据源搜索匹配种子并下载">数据源下载</button>
                </div>
              </div>
            </div>
          </div>
        </header>
        ${tabs}
        <div class="detail-body" id="detail-body">${renderDetailBody()}</div>
      </div>
    `;
    bindDetailEpisodeStills(modalBody);
    scheduleInlineEpisodeSync();
  }

  function renderDetailBody() {
    const tab = state.detail.tab;
    if (tab === "overview") return renderDetailOverview();
    const section = state.detail.sections[tab];
    if (!section || section.loading) return `<div class="empty"><span class="spin"></span><div class="muted small" style="margin-top:10px">正在加载…</div></div>`;
    if (section.error) return `<div class="empty"><div class="muted" style="margin-bottom:10px">${esc(section.error)}</div><button class="btn small" data-action="detail-retry" data-tab="${esc(tab)}">重试</button></div>`;
    if (tab === "comments") return renderComments(section);
    if (tab === "characters") return renderCharacters(section);
    if (tab === "relations") return renderRelations(section);
    if (tab === "staff") return renderStaff(section);
    return "";
  }

  function renderDetailOverview() {
    const subject = state.detail.subject || {};
    const tagItems = Array.isArray(subject.tags) ? subject.tags : [];
    const tags = tagItems.map((tag) => `<button class="detail-tag" type="button" data-action="search-tag" data-tag="${esc(tag.name)}" title="在番剧搜索中查找「${esc(tag.name)}」">${esc(tag.name)}${tag.count ? `<span class="count">${tag.count}</span>` : ""}</button>`).join("");
    const linkBlock = !state.detail.subjectId ? `
      <div class="panel" style="background:rgba(255,255,255,.03);margin-top:16px">
        <div class="panel-head"><h3>关联 Bangumi 条目</h3></div>
        <p class="muted small" style="margin-top:0">未能自动匹配到 Bangumi 条目，可输入 bgm.tv 条目 ID 或链接后查看完整详情。</p>
        <div class="toolbar">
          <div class="searchbox grow"><input id="link-subject-input" type="text" placeholder="253 或 https://bgm.tv/subject/253" /></div>
          <button class="btn primary" data-action="link-bangumi-submit">关联</button>
        </div>
      </div>` : "";
    const summaryText = detailSummaryText(subject);
    const inlineEpisodes = detailInlineEpisodesHTML();
    const hasContent = !!(summaryText || tags || inlineEpisodes);
    const loadingBlock = state.detail.loading && !hasContent ? `
      <div class="panel" style="background:rgba(255,255,255,.03);margin-top:16px">
        <div class="empty" style="padding:18px 10px"><span class="spin"></span><div class="muted small" style="margin-top:10px">正在加载番剧详情，请稍候…</div></div>
      </div>` : "";
    const emptyBlock = !state.detail.loading && !hasContent ? emptyState("◌", state.detail.loadError ? "详情暂时不可用，可稍后重试" : "暂无更多信息") : "";
    return `
      ${inlineEpisodes ? `<div id="detail-inline-episodes">${inlineEpisodes}</div>` : ""}
      ${summaryText ? `
        <h3 class="h-section">简介</h3>
        <div class="summary-card collapsed" id="detail-summary">${esc(summaryText)}</div>
        <button class="btn small summary-toggle" type="button" data-action="detail-summary-toggle">显示更多</button>` : ""}
      ${tags ? `<h3 class="h-section">标签</h3><div class="chips detail-tags" id="detail-tags">${tags}</div>${tagItems.length > 8 ? `<button class="detail-show-more" type="button" data-action="detail-tags-toggle">显示更多</button>` : ""}` : ""}
      ${linkBlock}
      ${loadingBlock}
      ${emptyBlock}
    `;
  }

  function ratingStarsHTML(rate) {
    const rating = Number(rate) || 0;
    const filled = Math.max(0, Math.min(5, Math.round(rating / 2)));
    return `<span class="review-stars">${Array.from({ length: 5 }, (_, index) => `<span class="${index < filled ? "" : "is-empty"}">★</span>`).join("")}</span>`;
  }

  function renderComments(section) {
    if (section && section.unavailable) {
      return `
        <div class="empty" style="padding:20px 10px">
          <div class="muted" style="margin-bottom:8px">吐槽暂时不可用，可能是网络或镜像响应超时。</div>
          <div class="muted small" style="margin-bottom:12px;opacity:.8">已自动尝试缓存与镜像；你可以稍后重试。</div>
          <button class="btn small" data-action="detail-retry" data-tab="comments">重试加载吐槽</button>
        </div>`;
    }
    const rawItems = Array.isArray(section) ? section : ((section && section.items) || []);
    const items = rawItems.map((item) => {
      if (!item || typeof item !== "object") return item;
      const updated = item.updated_at || item.updatedAt || item.updated || item.createdAt || item.created_at;
      return {
        ...item,
        comment: item.comment || item.content || "",
        updated_at: updated || 0,
        user: item.user || {},
      };
    });
    if (!items.length) {
      return `
        <div class="empty" style="padding:28px 10px">
          <div class="big">…</div>
          <div class="muted" style="margin-bottom:12px">还没有吐槽</div>
          <button class="btn small" data-action="detail-retry" data-tab="comments">重新加载吐槽</button>
        </div>`;
    }
    return `<div class="review-grid">${items.map((item) => {
      const name = item.user && (item.user.nickname || item.user.username) || "匿名";
      const avatar = item.user && item.user.cover ? (commentImageURL(item.user.cover) || coverURL(item.user.cover)) : "";
      return `<article class="review-card fade-in">
        <div class="review-head">
          <div class="review-avatar-wrap">
            <div class="review-avatar-fallback">${esc(name.slice(0, 1))}</div>
            ${avatar ? `<img class="review-avatar" src="${esc(avatar)}" referrerpolicy="no-referrer" loading="lazy" data-action="open-image" data-src="${esc(avatar)}" data-title="${esc(name)}" alt="" onerror="this.style.display='none'" />` : ""}
          </div>
          <div class="review-author">
            <div class="review-name">${esc(name)}</div>
            <div class="review-time">${esc(formatTime(item.updated_at))}</div>
          </div>
          ${item.rate ? ratingStarsHTML(item.rate) : ""}
        </div>
        <div class="review-body comment-body" data-comment-gallery>${commentBodyHTML(item.comment || "")}</div>
      </article>`;
    }).join("")}</div>`;
  }

  function renderCharacters(section) {
    const items = section.items || [];
    if (!items.length) return emptyState("◌", "没有角色信息");
    return `<div class="person-list">${items.map((item) => {
      const actors = (item.actors || []).map((actor) => actor.name).filter(Boolean);
      const subtitle = [item.relation || "", actors.length ? `CV：${actors.join(" / ")}` : ""].filter(Boolean).join(" · ");
      return `<div class="person-row">
        <div class="person-avatar-wrap">
          <div class="person-avatar-fallback">${esc((item.name || "?").slice(0, 1))}</div>
          ${item.cover ? `<img class="person-avatar" loading="lazy" src="${esc(coverURL(item.cover))}" data-action="open-image" data-src="${esc(coverURL(item.cover))}" data-title="${esc(item.name || "")}" alt="" onerror="this.style.display='none'" />` : ""}
        </div>
        <div class="person-text">
          <div class="person-row-name">${esc(item.name)}</div>
          ${subtitle ? `<div class="person-row-sub">${esc(subtitle)}</div>` : ""}
        </div>
      </div>`;
    }).join("")}</div>`;
  }

  function renderRelations(section) {
    const items = section.items || [];
    if (!items.length) return emptyState("◌", "没有关联");
    return `<div class="related-grid">${items.map((item) => `
      <article class="related-card" data-action="open-related-subject" data-id="${esc(item.id)}">
        <div class="related-cover-wrap">
          <div class="related-cover-fallback">${esc((item.name_cn || item.name || "?").slice(0, 1))}</div>
          ${item.cover ? `<img class="related-cover" loading="lazy" src="${esc(coverURL(item.cover))}" alt="" onerror="this.remove()" />` : ""}
        </div>
        <div class="related-name">${esc(item.name_cn || item.name)}</div>
        ${item.relation ? `<div class="related-relation">${esc(item.relation)}</div>` : ""}
      </article>`).join("")}</div>`;
  }

  function renderStaff(section) {
    const items = section.items || [];
    if (!items.length) return emptyState("◌", "没有制作人员信息");
    return `<div class="staff-grid">${items.map((item) => `
      <div class="staff-cell">
        <div class="staff-position">${esc(item.relation || "制作")}</div>
        <div class="staff-name">${esc(item.name)}</div>
      </div>`).join("")}</div>`;
  }

  async function switchDetailTab(tab, force = false) {
    if (!state.detail.subjectId) return;
    state.detail.tab = tab;
    const endpoint = { comments: "comments", characters: "characters", relations: "relations", staff: "staff" }[tab];
    if (!endpoint) {
      renderDetail();
      return;
    }
    const existing = state.detail.sections[tab];
    if (!force && existing) {
      // Auto-retry failed prefetch when user opens the tab.
      if (existing.error) {
        state.detail.sections[tab] = null;
      } else if (existing.loading) {
        renderDetail();
        return;
      } else {
        renderDetail();
        return;
      }
    }
    if (state.detail.sections[tab]) {
      renderDetail();
      return;
    }
    const subjectId = state.detail.subjectId;
    // A forced retry (the retry button) must always hit the network instead of
    // replaying the in-memory section that just failed.
    const rememberedSection = force ? null : rememberedDetailSection(subjectId, tab);
    if (rememberedSection) {
      state.detail.sections[tab] = rememberedSection;
      renderDetail();
      return;
    }
    const params = [];
    // Retrying a failed section must leave local-only mode: otherwise the
    // server keeps returning the local (possibly empty) cache and the retry
    // can never succeed.
    if (state.detail.localOnly && !force) params.push("local=1");
    if (force) {
      params.push("refresh=1");
      params.push(`t=${Date.now()}`);
    }
    const suffix = params.length ? `?${params.join("&")}` : "";
    state.detail.sections[tab] = { loading: true };
    renderDetail();
    try {
      const payload = await api(`/api/kazumi/subject/${subjectId}/${endpoint}${suffix}`);
      if (state.detail.subjectId !== subjectId) return;
      state.detail.sections[tab] = payload;
      if (!(payload && payload.unavailable)) rememberDetailSection(subjectId, tab, payload);
      if (force && tab === "comments" && payload && !payload.unavailable &&
          Array.isArray(payload.items) && payload.items.length === 0) {
        toast("该条目暂时没有吐槽，可稍后重试", "warn");
      }
    } catch (err) {
      if (state.detail.subjectId !== subjectId) return;
      state.detail.sections[tab] = { error: err.message || String(err) };
    }
    if (state.detail.tab === tab) renderDetail();
  }

  async function loadCollectionType(subjectId, signal = null) {
    if (clearedCollections.has(Number(subjectId))) {
      state.detail.collectionType = 0;
      state.detail.collectionLoaded = true;
      renderDetail();
      return;
    }
    try {
      const payload = await api(`/api/admin/bangumi/collection/${subjectId}`, { admin: true, signal });
      if (state.detail.subjectId !== subjectId) return;
      const type = Number(payload.type || 0);
      state.detail.collectionType = type;
      state.detail.collectionLoaded = true;
      renderDetail();
    } catch (_) {}
  }

  function openDetailCollectionMenu(anchor) {
    if (!state.detail || !state.detail.subjectId) {
      toast("该条目还没有关联 Bangumi ID", "warn");
      return;
    }
    const current = Number(state.detail.collectionType || 0) || (state.detail.local && state.detail.local.bangumi_name ? 3 : 0);
    const local = state.detail.local || {};
    const items = collectionTypes.map(([value, label]) => ({
      label,
      active: value === current,
      action: () => setCollection(value),
    }));
    if (local.bangumi_name) {
      items.push({
        label: "未追",
        danger: true,
        action: () => deleteShow(local.bangumi_name),
      });
    }
    openFloatingMenu(anchor, items);
  }

  async function setCollection(type) {
    if (!state.detail.subjectId) return;
    const subjectId = Number(state.detail.subjectId);
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    const oldType = Number(state.detail.collectionType || 0);
    const hadLocal = !!(local && local.bangumi_name);
    const localName = (local && local.bangumi_name) || detailName();
    const label = (collectionTypes.find((item) => item[0] === type) || [0, type])[1];
    // Render the new state first. Remote Bangumi sync runs on the server with
    // a short timeout and never blocks the local switch.
    state.detail.collectionType = type;
    state.detail.collectionLoaded = true;
    state.detail.local = {
      ...(local || {}),
      bangumi_name: localName,
      name: (local && local.name) || localName,
      collection_type: type,
    };
    renderDetail();
    try {
      const payload = await api("/api/admin/bangumi/collection", {
        method: "POST",
        body: {
          subject_id: subjectId,
          type,
          name: localName,
          cover: detailCover(),
          update_day: (local && local.update_day) || "",
          air_date: subject.date || (local && local.date) || "",
          display_name: subject.name_cn || (local && local.display_name) || "",
        },
        admin: true,
      });
      clearedCollections.delete(subjectId);
      const finalName = payload.local_name || localName;
      state.detail.local = {
        ...(state.detail.local || {}),
        bangumi_name: finalName,
        name: (state.detail.local && state.detail.local.name) || finalName,
        collection_type: type,
      };
      state.detail.autoSubscribed = true;
      const subscription = state.subscriptions.find((item) =>
        Number(item.subject_id) === subjectId || item.bangumi_name === finalName);
      if (subscription) {
        subscription.collection_type = type;
        subscription.bangumi_name = subscription.bangumi_name || finalName;
      }
      renderDetail();
      if (payload.add_error) {
        toast(`已保存「${label}」，但加入追番失败：${payload.add_error}`, "warn", 6000);
      } else {
        toast(hadLocal ? `已标记为「${label}」` : `已标记为「${label}」并加入追番`, "good", 4200);
      }
    } catch (err) {
      state.detail.collectionType = oldType;
      if (!hadLocal) state.detail.local = local;
      renderDetail();
      showNotice("状态更新失败", err.message || String(err), "bad");
    }
  }

  async function linkBangumi() {
    const input = document.getElementById("link-subject-input");
    const value = (input && input.value || "").trim();
    if (!value) throw new Error("请输入 bgm.tv 条目 ID 或链接");
    const name = state.detail.name || detailName();
    const payload = await api("/api/admin/bangumi/link", { method: "POST", body: { name, subject: value }, admin: true });
    toast("已关联 Bangumi 条目", "good");
    await openSubjectDetail({ subjectId: Number(payload.subject_id || 0), local: state.detail.local, name });
  }

  function localPlayerEntries() {
    const player = (state.detail.local && state.detail.local.player) || {};
    return Object.keys(player)
      .filter((episode) => player[episode] && player[episode].path)
      .sort((a, b) => Number(a) - Number(b));
  }

  function ensureDetailEpisodesDialog() {
    if (detailEpisodesDialog) return detailEpisodesDialog;
    detailEpisodesDialog = document.createElement("dialog");
    detailEpisodesDialog.className = "dialog watch-dialog detail-episodes-dialog";
    detailEpisodesDialog.innerHTML = `
      <div class="watch-card" role="dialog" aria-modal="true">
        <div class="sheet-header">
          <div class="sheet-heading">
            <div class="sheet-title" id="detail-episodes-title">选集</div>
            <div class="sheet-desc" id="detail-episodes-desc"></div>
          </div>
          <button class="icon-btn" type="button" data-action="detail-episodes-close" aria-label="关闭">×</button>
        </div>
        <div class="sheet-body" id="detail-episodes-body"></div>
      </div>`;
    document.body.append(detailEpisodesDialog);
    return detailEpisodesDialog;
  }

  function episodeMediaURL(path) {
    const value = String(path || "");
    if (!value) return "";
    if (/^https?:\/\//i.test(value) || value.startsWith("/api/openlist/stream")) return value;
    const normalized = normalizeKazumiFilePath(value);
    return `/kazumi-files/${encodePathSegments(normalized)}`;
  }

  function generateEpisodeStill(url) {
    return new Promise((resolve) => {
      if (!url) {
        resolve("");
        return;
      }
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.style.position = "fixed";
      video.style.left = "-9999px";
      video.style.width = "1px";
      video.style.height = "1px";
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        try { video.pause(); } catch (_) {}
        video.removeAttribute("src");
        try { video.load(); } catch (_) {}
        video.remove();
        resolve(value);
      };
      const timer = setTimeout(() => finish(""), 9000);
      video.addEventListener("loadedmetadata", () => {
        const duration = Number(video.duration) || 0;
        const target = duration > 20 ? Math.min(15, Math.max(4, duration * 0.04)) : 0.1;
        try { video.currentTime = Math.max(0.05, target); } catch (_) { finish(""); }
      }, { once: true });
      video.addEventListener("seeked", () => {
        try {
          const width = 480;
          const sourceW = video.videoWidth || 16;
          const sourceH = video.videoHeight || 9;
          const height = Math.max(1, Math.round(width * sourceH / sourceW));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          canvas.getContext("2d").drawImage(video, 0, 0, width, height);
          clearTimeout(timer);
          finish(canvas.toDataURL("image/jpeg", 0.72));
        } catch (_) {
          clearTimeout(timer);
          finish("");
        }
      }, { once: true });
      video.addEventListener("error", () => {
        clearTimeout(timer);
        finish("");
      }, { once: true });
      document.body.append(video);
      video.src = url;
      video.load();
    });
  }

  function scheduleEpisodeStill(path, img) {
    if (!img || !path) return;
    if (episodeThumbCache.has(path)) {
      const cached = episodeThumbCache.get(path);
      if (cached) img.src = cached;
      return;
    }
    let pending = episodeThumbPending.get(path);
    if (!pending) {
      pending = episodeThumbQueue.then(() => generateEpisodeStill(episodeMediaURL(path)));
      episodeThumbQueue = pending.catch(() => "");
      episodeThumbPending.set(path, pending);
      pending.then((url) => {
        episodeThumbCache.set(path, url || "");
      }).finally(() => episodeThumbPending.delete(path));
    }
    pending.then((url) => {
      if (url && img.isConnected) img.src = url;
    }).catch(() => {});
  }

  // A 1x1 transparent GIF is used as the thumbnail of episodes that have not
  // aired yet, so the tile shows its own background instead of the cover art.
  const transparentStill = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

  function detailEpisodeContext() {
    const data = (state.detail && state.detail.episodes) || { items: [], loading: false, loaded: false, error: "" };
    const local = (state.detail && state.detail.local) || {};
    const subject = (state.detail && state.detail.subject) || {};
    const player = local.player || {};
    const history = (state.detail && state.detail.history) || {};
    const watched = new Map();
    for (const item of history.items || []) {
      const ep = Number(item.episode) || 0;
      if (ep > 0 && !watched.has(ep)) watched.set(ep, item);
    }
    const apiMap = new Map();
    for (const item of data.items || []) {
      const ep = Number(item.episode || item.sort) || 0;
      if (ep > 0 && !apiMap.has(ep)) apiMap.set(ep, item);
    }
    const localEpisodes = localPlayerEntries().map((value) => Number(value)).filter((value) => value > 0);
    const knownNumbers = new Set([...localEpisodes, ...apiMap.keys()]);
    // Always show the full scheduled episode count (全 N 话), even when the
    // episode metadata has only been published up to the latest aired one.
    // The player panel relies on the same numbers so it can render every episode
    // before the source search finishes.
    const subjectTotal = Math.floor(
      detailEpisodeTotal(subject)
      || Number(subject.total_episodes)
      || Number(local.total_episodes)
      || Number(local.eps)
      || 0
    );
    const maxKnown = knownNumbers.size ? Math.max(...knownNumbers) : 0;
    const total = Math.max(subjectTotal, maxKnown);
    for (let ep = 1; ep <= total; ep += 1) knownNumbers.add(ep);
    const episodes = Array.from(knownNumbers).filter((ep) => ep > 0).sort((a, b) => a - b);
    const airDate = detailAirDate(subject);
    const airedEpisodes = estimateAiredEpisodes(airDate, total);
    return { data, local, player, watched, apiMap, localEpisodes, episodes, total, airDate, airedEpisodes, fallbackStill: detailCover() };
  }

  function detailEpisodeIsAired(info, episode, ctx) {
    const rawDate = String((info && info.air_date) || "").trim();
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(rawDate);
    if (match) {
      const airTime = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (Number.isFinite(airTime)) return airTime <= today.getTime();
    }
    const aired = Number(ctx && ctx.airedEpisodes) || 0;
    if (aired > 0) return Number(episode) <= aired;
    return true;
  }

  // Player panels share the detail page's airing model, but only when the
  // context belongs to the currently open subject. A null result means the
  // episode's release state is unknown and should be treated as aired.
  function playerAirContext(context) {
    if (!state.detail) return null;
    const detailSubjectId = Number(state.detail.subjectId) || 0;
    const contextSubjectId = Number(context && context.subjectId) || 0;
    if (!detailSubjectId || !contextSubjectId || detailSubjectId !== contextSubjectId) return null;
    return detailEpisodeContext();
  }

  function playerEpisodeIsAired(airCtx, episode) {
    if (!airCtx) return true;
    const number = Number(episode) || 0;
    const entry = airCtx.player[String(number)];
    if (entry && entry.path) return true;
    if (detailEpisodeIsAired(airCtx.apiMap.get(number) || {}, number, airCtx)) return true;
    // A downloaded copy means the episode is usable even when its scheduled
    // air date is still in the future (for example an early source release).
    return downloadedWatchEpisodeSet().has(number);
  }

  function playerDownloadStatusLabel(info, aired) {
    if (!aired) return "未更新";
    if (!info) return "未下载";
    if (info.downloaded) return "✓ 已下载";
    if (info.running) {
      if (Number(info.task && info.task.status) === 0) return "等待下载";
      const percent = watchTaskPercent(info.task);
      return percent > 0 ? `下载中 ${percent}%` : "下载中";
    }
    if (info.failed) return "下载失败";
    if (info.queued) return "已加入下载";
    return "未下载";
  }

  function detailEpisodeCardsHTML(episodes, ctx) {
    return (episodes || []).map((ep) => {
      const entry = ctx.player[String(ep)] || {};
      const info = ctx.apiMap.get(ep) || {};
      const path = entry.path || "";
      const canStill = !!path && entry.kind !== "openlist" && !/^https?:\/\//i.test(path) && !path.startsWith("/api/openlist/stream");
      const aired = !!path || detailEpisodeIsAired(info, ep, ctx);
      const name = info.name_cn || info.name || "";
      const watchedItem = ctx.watched.get(ep);
      const label = formatEpisodeNumber(ep);
      const isFinished = !!(watchedItem && watchedItem.finished);
      const percent = watchedItem ? historyProgressPercent(watchedItem) : 0;
      return `<button class="detail-episode-tile${path ? " is-local" : ""}${watchedItem ? " is-watched" : ""}${aired ? "" : " is-unaired"}" type="button" data-action="${path ? "detail-episode-play" : "detail-episode-online"}" data-episode="${esc(label)}" data-path="${esc(path)}" data-title="${esc(`${detailName()} EP${label}`)}">
        <img class="detail-episode-still" src="${esc(aired ? ctx.fallbackStill : transparentStill)}" ${canStill ? `data-still-path="${esc(path)}"` : ""} alt="" onerror="this.style.display='none'" />
        <span class="detail-episode-still-shade"></span>
        ${path ? `<span class="detail-episode-cache">已缓存</span>` : ""}
        ${isFinished ? `<span class="detail-episode-watched">已看完</span>` : ""}
        <span class="detail-episode-body">
          <span class="detail-episode-num">EP ${esc(label)}</span>
          ${name ? `<span class="detail-episode-name">${esc(name)}</span>` : ""}
        </span>
        ${percent > 0 && !isFinished ? `<span class="detail-episode-progress"><i style="width:${percent}%"></i></span>` : ""}
      </button>`;
    }).join("");
  }

  function bindDetailEpisodeStills(root) {
    (root || document).querySelectorAll(".detail-episode-still[data-still-path]").forEach((img) => {
      scheduleEpisodeStill(img.dataset.stillPath || "", img);
    });
  }

  // The inline grid always shows exactly two rows. The column count depends on
  // the current width, so the page size is measured from the rendered grid and
  // cached on the detail state.
  function inlineEpisodePageSize() {
    const cached = Math.max(0, Math.floor(Number(state.detail && state.detail.episodePageSize) || 0));
    if (cached > 0) return cached;
    return 8;
  }

  function inlineEpisodePageCount(total, pageSize) {
    return Math.max(1, Math.ceil((Number(total) || 0) / Math.max(1, pageSize)));
  }

  function detailInlineEpisodesHTML() {
    if (!state.detail) return "";
    const ctx = detailEpisodeContext();
    const total = ctx.episodes.length;
    const pageSize = inlineEpisodePageSize();
    const pageCount = inlineEpisodePageCount(total, pageSize);
    const paginated = total > pageSize;
    let page = Number(state.detail.episodePage) || 0;
    if (!Number.isInteger(page) || page < 0 || page >= pageCount) page = 0;
    state.detail.episodePage = page;
    const shown = paginated ? ctx.episodes.slice(page * pageSize, (page + 1) * pageSize) : ctx.episodes;
    // When every episode fits in the two visible rows there is no second page,
    // so the pager is skipped entirely.
    const pager = paginated && pageCount > 1 ? `<div class="detail-episode-pager">
      <button class="circle-icon-btn detail-pager-arrow" type="button" data-action="detail-episodes-prev" ${page <= 0 ? "disabled" : ""} aria-label="上一页" title="上一页">‹</button>
      <span>${page + 1} / ${pageCount}</span>
      <button class="circle-icon-btn detail-pager-arrow" type="button" data-action="detail-episodes-next" ${page >= pageCount - 1 ? "disabled" : ""} aria-label="下一页" title="下一页">›</button>
    </div>` : "";
    const head = `<div class="detail-section-head"><h3 class="h-section">选集</h3><span class="spacer"></span><button class="circle-icon-btn detail-download-toggle" type="button" data-action="detail-download-picker" title="选择要下载的集数" aria-label="下载">${downloadIcon}</button>${pager}</div>`;
    if (!total) {
      if (ctx.data.loading || (!ctx.data.loaded && state.detail.subjectId)) {
        return `${head}<div class="detail-episodes-status"><span class="spin" style="width:12px;height:12px"></span> 正在获取分集信息…</div>`;
      }
      return state.detail.subjectId ? `${head}<div class="muted small">分集信息暂时不可用</div>` : "";
    }
    return `${head}<div class="detail-episode-grid inline">${detailEpisodeCardsHTML(shown, ctx)}</div>`;
  }

  // Count the columns the grid actually lays out. Chrome/Safari resolve
  // grid-template-columns to a pixel list; Firefox may keep the repeat() form,
  // so fall back to the container width and the inline grid's minimum track.
  function inlineEpisodeColumnCount(grid) {
    const style = getComputedStyle(grid);
    const raw = String(style.gridTemplateColumns || "").trim();
    const fixedRepeat = raw.match(/^repeat\(\s*(\d+)\s*,/);
    if (fixedRepeat) return Number(fixedRepeat[1]);
    if (raw && raw !== "none" && !/repeat\(|minmax\(|auto/.test(raw)) {
      const count = raw.split(/\s+/).filter(Boolean).length;
      if (count > 0) return count;
    }
    const width = grid.clientWidth;
    const gap = parseFloat(style.columnGap) || 10;
    if (width > 0) return Math.max(1, Math.floor((width + gap) / (220 + gap)));
    return 0;
  }

  // Measure the actual column count and keep two full rows per page. Called
  // after the detail markup is in the document and on viewport resizes.
  function syncInlineEpisodePageSize() {
    if (!state.detail) return false;
    const host = document.getElementById("detail-inline-episodes");
    const grid = host && host.querySelector(".detail-episode-grid.inline");
    if (!grid) return false;
    const columns = inlineEpisodeColumnCount(grid);
    if (!columns) return false;
    const pageSize = Math.max(1, columns * 2);
    if (Math.floor(Number(state.detail.episodePageSize) || 0) === pageSize) return false;
    state.detail.episodePageSize = pageSize;
    const ctx = detailEpisodeContext();
    const pageCount = inlineEpisodePageCount(ctx.episodes.length, pageSize);
    state.detail.episodePage = Math.max(0, Math.min(pageCount - 1, Number(state.detail.episodePage) || 0));
    refreshInlineEpisodeSection();
    return true;
  }

  let inlineEpisodeSyncFrame = 0;
  function scheduleInlineEpisodeSync() {
    if (inlineEpisodeSyncFrame) return;
    inlineEpisodeSyncFrame = requestAnimationFrame(() => {
      inlineEpisodeSyncFrame = 0;
      syncInlineEpisodePageSize();
    });
  }

  function changeInlineEpisodePage(delta) {
    if (!state.detail) return;
    const ctx = detailEpisodeContext();
    const pageSize = inlineEpisodePageSize();
    const pageCount = inlineEpisodePageCount(ctx.episodes.length, pageSize);
    const current = Math.max(0, Math.min(pageCount - 1, Number(state.detail.episodePage) || 0));
    const next = Math.max(0, Math.min(pageCount - 1, current + Number(delta || 0)));
    if (next === current) return;
    state.detail.episodePage = next;
    refreshInlineEpisodeSection();
  }

  function refreshInlineEpisodeSection() {
    const host = document.getElementById("detail-inline-episodes");
    if (!host) return;
    host.innerHTML = detailInlineEpisodesHTML();
    bindDetailEpisodeStills(host);
  }

  function renderDetailEpisodes() {
    const dialog = ensureDetailEpisodesDialog();
    const body = dialog.querySelector("#detail-episodes-body");
    const desc = dialog.querySelector("#detail-episodes-desc");
    if (!state.detail || !body) return;
    const ctx = detailEpisodeContext();
    if (desc) {
      const localCount = ctx.localEpisodes.length;
      desc.textContent = ctx.episodes.length
        ? `共 ${ctx.episodes.length} 集${localCount ? ` · 本地已缓存 ${localCount} 集` : ""}`
        : "暂无可播放的分集";
    }
    const status = ctx.data.loading
      ? `<div class="detail-episodes-status"><span class="spin" style="width:12px;height:12px"></span> 正在获取分集信息…</div>`
      : ctx.data.error
        ? `<div class="detail-episodes-status warn">分集信息暂时不可用：${esc(ctx.data.error)}</div>`
        : "";
    if (!ctx.episodes.length) {
      body.innerHTML = `${status}${ctx.data.loading ? "" : `<div class="empty" style="padding:18px 8px">暂无可播放的分集</div>`}`;
      return;
    }
    body.innerHTML = `${status}<div class="detail-episode-grid">${detailEpisodeCardsHTML(ctx.episodes, ctx)}</div>`;
    bindDetailEpisodeStills(body);
  }

  async function loadDetailEpisodes() {
    if (!state.detail) return;
    const detailRef = state.detail;
    const subjectId = Number(detailRef.subjectId || 0);
    const data = detailRef.episodes || (detailRef.episodes = { items: [], loading: false, loaded: false, error: "" });
    if (data.loading || data.loaded || !subjectId) return;
    data.loading = true;
    data.error = "";
    refreshInlineEpisodeSection();
    if (detailEpisodesDialog && detailEpisodesDialog.open) renderDetailEpisodes();
    try {
      const payload = await api(`/api/kazumi/subject/${subjectId}/episodes`, { timeout: 20000 });
      if (state.detail !== detailRef) return;
      data.items = Array.isArray(payload.items) ? payload.items : [];
    } catch (err) {
      if (state.detail !== detailRef) return;
      data.error = err.message || String(err);
    } finally {
      if (state.detail === detailRef) {
        data.loading = false;
        data.loaded = true;
        refreshInlineEpisodeSection();
        if (detailEpisodesDialog && detailEpisodesDialog.open) renderDetailEpisodes();
      }
    }
  }

  async function openDetailEpisodesDialog() {
    if (!state.detail) return;
    const dialog = ensureDetailEpisodesDialog();
    openDialog(dialog);
    renderDetailEpisodes();
    await loadDetailEpisodes();
    if (state.detail && detailEpisodesDialog && detailEpisodesDialog.open) renderDetailEpisodes();
  }

  // A cached episode is played straight away instead of asking the viewer to
  // pick one. Resume the newest cached history entry when it still points to a
  // local file, otherwise start from the lowest available episode (episode 1
  // when it is cached, or the only cached episode such as 05).
  async function localWatchResumeEntry(context) {
    const episodes = Array.isArray(context && context.episodes) ? context.episodes : [];
    if (!episodes.length) return null;
    const local = (state.detail && state.detail.local) || {};
    const subjectId = Number(context.subjectId) || Number(local.subject_id) || 0;
    const names = [context.name, context.displayName, local.bangumi_name, local.name, local.display_name]
      .map((value) => normalizeWatchName(value))
      .filter(Boolean);
    let items = [];
    try {
      const payload = await api("/api/history", { timeout: 8000 });
      items = Array.isArray(payload.items) ? payload.items : [];
    } catch (_) {
      return null;
    }
    const history = items.find((item) => {
      const kind = String(item.kind || "");
      const source = String(item.source || "");
      if (kind !== "offline" && source !== "local") return false;
      if (subjectId > 0 && Number(item.subject_id) === subjectId) return true;
      return names.includes(normalizeWatchName(item.bangumi_name))
        || names.includes(normalizeWatchName(item.display_name));
    });
    if (!history) return null;
    const episode = Math.max(0, Math.floor(Number(history.episode) || 0));
    return episodes.find((entry) => Math.floor(Number(entry.number || entry.episode) || 0) === episode)
      || episodes.find((entry) => history.media_path && String(entry.path) === String(history.media_path))
      || null;
  }

  async function playLocalWatchDefault(name) {
    const episodes = localPlayerEntries();
    if (!episodes.length) return false;
    const detail = state.detail;
    const context = detailPlayerContext();
    if (!context.episodes.length) return false;
    const resume = await localWatchResumeEntry(context);
    if (state.detail !== detail) return false;
    const target = resume || context.episodes[0];
    context.current = target.episode;
    context.currentPath = target.path;
    context.episode = Math.floor(Number(target.number || target.episode) || 0);
    const title = `${context.name || name || ""} EP${target.episode}`;
    openPlayer(target.path, title, false, context);
    return true;
  }

  async function openLocalWatch(id, name) {
    if (!id) throw new Error("缺少追番 ID");
    const payload = await api(`/api/player/${encodeURIComponent(id)}`);
    const item = payload.data || {};
    const title = item.bangumi_name || name || "";
    state.detail = {
      subjectId: 0,
      subject: null,
      local: item,
      name: title,
      tab: "overview",
      sections: {},
      history: { items: [], loading: false, loaded: false, error: "" },
      collectionType: item.bangumi_name ? Number(item.collection_type || 3) : 0,
      collectionLoaded: false,
      navItems: [],
      navIndex: -1,
      localOnly: true,
      loading: false,
      loadError: "",
    };
    if (!localPlayerEntries().length) {
      toast("这部番还没有下载完成的视频", "warn");
      return;
    }
    const subjectId = Number(item.subject_id) || 0;
    if (subjectId) {
      api(`/api/kazumi/subject/${subjectId}?local=1`, { timeout: 4000 }).then((subjectPayload) => {
        if (!state.detail || state.detail.local !== item) return;
        state.detail.subjectId = subjectId;
        state.detail.subject = subjectPayload.subject || null;
        if (state.playerContext && state.playerContext.kind === "local") {
          state.playerContext.total = Math.max(
            detailEpisodeTotal(state.detail.subject),
            Number(state.detail.subject && state.detail.subject.total_episodes) || 0,
            Number(item.total_episodes) || 0,
            Number(item.eps) || 0
          );
          refreshPlayerEpisodePanel();
        }
      }).catch(() => {});
    }
    if (await playLocalWatchDefault(title)) return;
    if (state.detail && state.detail.local === item) renderLocalWatch();
  }

  function renderLocalWatch() {
    const local = state.detail.local || {};
    const name = local.bangumi_name || state.detail.name || "已下载剧集";
    const episodes = localPlayerEntries();
    if (!episodes.length) {
      toast("这部番还没有可播放的视频", "warn");
      return;
    }
    const openListCount = episodes.filter((episode) => (local.player[episode] || {}).kind === "openlist").length;
    const localCount = episodes.length - openListCount;
    const badgeText = [localCount ? `本地 ${localCount} 集` : "", openListCount ? `OpenList ${openListCount} 集` : ""].filter(Boolean).join(" · ");
    modalBody.innerHTML = `
      <div class="panel-head">
        <button class="btn small" data-action="local-watch-back" aria-label="返回" title="返回">←</button>
        <h2>开始观看</h2><span class="badge good">${esc(badgeText)}</span>
        <div class="spacer"></div>
        <button class="btn small" data-action="watch-online" data-name="${esc(name)}">在线搜索更多来源</button>
      </div>
      <p class="muted small">直接播放 Kazumi 文件、本地目录或 OpenList 中匹配到的剧集，不再进行在线搜索。播放器顶部可选择「本地播放器」弹出到 mpv / VLC 等外部播放器。</p>
      <div class="episode-grid">${episodes.map((episode) => {
        const entry = local.player[episode] || {};
        const label = formatEpisodeNumber(episode);
        return `<button class="episode-btn" data-action="play-episode" data-episode="${esc(label)}" data-title="${esc(name)} EP${esc(label)}" data-path="${esc(entry.path || "")}">${esc(label)}</button>`;
      }).join("")}</div>
    `;
    modalBody.classList.remove("player-mode", "player-immersive");
    modal.classList.remove("player-mode", "player-immersive", "picker-mode", "detail-fullscreen");
    openDialog(modal);
  }

  function playLocalEpisodeNumber(episodeNumber, name, options = {}) {
    const context = detailPlayerContext();
    const target = Math.floor(Number(episodeNumber) || 0);
    const entry = (context.episodes || []).find((item) => Math.floor(Number(item.number) || 0) === target);
    if (!entry) return false;
    context.current = entry.episode;
    context.currentPath = entry.path;
    context.episode = Number(entry.number) || target;
    // "开始观看" tries the cached local file first, but the player should
    // still automatically test online sources if the browser cannot play it.
    if (options.autoFallback) {
      context.localAutoFallback = true;
      context.autoEpisode = Number(entry.number) || target;
    }
    const title = `${context.name || name || ""} EP${entry.episode}`;
    openPlayer(entry.path, title, false, context);
    return true;
  }

  // Decide where "开始观看" should begin: resume the newest recorded episode,
  // or start from episode 1 when there is no watch history yet.
  async function detailStartEpisode() {
    const detail = state.detail || {};
    const local = detail.local || {};
    const subject = detail.subject || {};
    const latestEpisode = (items) => {
      const latest = (Array.isArray(items) ? items : []).find((item) => Number(item.episode) > 0);
      return latest ? Math.max(1, Math.floor(Number(latest.episode) || 0)) : 1;
    };
    const history = detail.history || {};
    if (history.loaded) return latestEpisode(history.items);
    const name = String(local.bangumi_name || local.name || detail.name || subject.name_cn || subject.name || "").trim();
    const subjectId = Number(detail.subjectId || local.subject_id || 0);
    if (!name && !subjectId) return latestEpisode(history.items);
    try {
      const query = new URLSearchParams();
      if (subjectId > 0) query.set("subject_id", String(subjectId));
      if (name) query.set("name", name);
      const payload = await api(`/api/history/show?${query.toString()}`, { timeout: 8000 });
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (state.detail === detail) {
        detail.history = { items, loading: false, loaded: true, error: "" };
      }
      return latestEpisode(items);
    } catch (_) {
      return latestEpisode(history.items);
    }
  }

  function nearestLocalEpisode(episodeNumber) {
    const episodes = localPlayerEntries();
    if (!episodes.length) return 0;
    const wanted = Math.floor(Number(episodeNumber) || 0);
    return Number(episodes.find((episode) => Number(episode) === wanted) || episodes[0]) || 0;
  }

  // Warm the backend cache for one episode's comments. The pre-play page and
  // the player's 评论 tab then read the cached payload instead of waiting for
  // Bangumi. Failures stay silent and may be retried later.
  function prefetchEpisodeComments(subjectId, episode) {
    const sid = Math.floor(Number(subjectId) || 0);
    const ep = Math.max(1, Math.floor(Number(episode) || 1));
    if (!sid) return Promise.resolve();
    const key = `${sid}:${ep}`;
    if (prefetchedEpisodeComments.has(key)) return Promise.resolve();
    prefetchedEpisodeComments.add(key);
    return api(`/api/kazumi/subject/${sid}/episode-comments?episode=${ep}`, { timeout: 20000 }).catch(() => {
      prefetchedEpisodeComments.delete(key);
    });
  }

  // Warm the source search for the current detail page. It only runs for
  // series without local episodes, where 开始观看 is going to need the online
  // sources anyway, and the result is reused by the pre-play page through the
  // backend cache.
  function prefetchDetailWatchSources() {
    if (!state.detail || !state.token) return;
    const name = String(detailName() || "").trim();
    if (!name || name === "番剧详情") return;
    if (localPlayerEntries().length) return;
    if (detailWatchSourcesKey === name) return;
    detailWatchSourcesKey = name;
    api("/api/admin/kazumi/sources", {
      method: "POST",
      body: { keyword: name },
      admin: true,
      timeout: 15000,
    }).then((payload) => {
      const sources = Array.isArray(payload && payload.sources) ? payload.sources : [];
      if (!sources.length) return;
      detailWatchSourceCache = { name, sources, at: Date.now() };
      // Warm chapters for the most likely sources so the pre-play page's
      // automatic route selection does not start from a cold network request.
      const usable = sources.filter((item) => item && item.source && !item.error).slice(0, 4);
      usable.forEach((item) => {
        const chapterKey = `${item.rule}|${item.source}`;
        api("/api/admin/kazumi/chapters", {
          method: "POST",
          body: { rule: item.rule, source: item.source },
          admin: true,
          timeout: 20000,
        }).then((payload) => {
          const roads = Array.isArray(payload && payload.roads) ? payload.roads : [];
          if (roads.length) detailWatchChapterCache.set(chapterKey, roads);
        }).catch(() => {});
      });
    }).catch(() => {
      if (detailWatchSourcesKey === name) detailWatchSourcesKey = "";
    });
  }

  function cachedWatchSourcesFor(name) {
    const key = String(name || "").trim();
    if (!key || !detailWatchSourceCache.sources.length) return [];
    // The cached title is the exact keyword the pre-play page searches with.
    if (detailWatchSourceCache.name !== key) return [];
    if (Date.now() - Number(detailWatchSourceCache.at || 0) > 10 * 60 * 1000) return [];
    return detailWatchSourceCache.sources;
  }

  async function startWatching(name) {
    const detail = state.detail;
    if (!detail) return;
    const watchName = String(name || detailName() || "").trim();
    const pendingContext = detailPlayerContext();
    // Jump straight to the player view; the source lookup keeps running behind
    // the loading state instead of blocking the click on a search/loading modal.
    openPlayerPending(watchName, pendingContext);
    const stillPending = () => state.detail === detail && state.playerPending;
    // Kick off the online source search in parallel with the history/OpenList
    // lookups. The pre-play page already showed the local information; this
    // removes the source search from the critical path as much as possible.
    const hasLocal = localPlayerEntries().length > 0;
    const sourcesReady = hasLocal ? null : searchWatchSources(watchName, { silent: true }).catch(() => false);
    try {
      if (!hasLocal) {
        try { await loadOpenListEpisodesForDetail(); } catch (_) {}
      }
      if (!stillPending()) return;
      const targetEpisode = await detailStartEpisode();
      if (!stillPending()) return;
      const wanted = targetEpisode > 0 ? targetEpisode : 1;
      const subjectId = Number(state.detail && state.detail.subjectId) || 0;
      if (subjectId) prefetchEpisodeComments(subjectId, wanted);
      // Local files always win: play the requested episode directly when it is
      // already cached, without opening any source picker. If the browser cannot
      // play the local format, the player will test online sources next.
      if (playLocalEpisodeNumber(wanted, watchName, { autoFallback: true })) return;
      // Nothing local for this episode: search every installed rule, test the
      // best matching sources and start playback automatically.
      if (await startWatchingAuto(watchName, wanted, { loading: false, isCancelled: () => !stillPending(), sourcesReady })) return;
      if (!stillPending()) return;
      const fallback = nearestLocalEpisode(wanted);
      if (fallback > 0 && playLocalEpisodeNumber(fallback, watchName)) {
        toast("在线来源暂时不可用，已播放本地缓存", "warn", 4200);
        return;
      }
      if (stillPending()) {
        openPlayerPending(watchName, pendingContext, {
          error: "已安装规则没有找到可自动播放的来源。可以手动选择一个来源，或稍后重试。",
          manualName: watchName,
        });
      }
    } catch (err) {
      if (stillPending()) {
        openPlayerPending(watchName, pendingContext, {
          error: err.message || String(err),
          manualName: watchName,
        });
        return;
      }
      throw err;
    }
  }

  function updatePlayerHeart(target, type) {
    if (!target) return;
    const numeric = Number(type) || 0;
    const label = playerCollectionLabel(numeric);
    const title = numeric ? `收藏状态：${label}（点击切换）` : "设置追番 / 收藏状态";
    target.dataset.status = String(numeric);
    target.classList.toggle("is-active", numeric > 0);
    target.setAttribute("aria-pressed", numeric > 0 ? "true" : "false");
    target.title = title;
    target.setAttribute("aria-label", title);
  }

  function openPlayerCollectionMenu() {
    const context = state.playerContext || {};
    const subjectId = Number(context.subjectId || (state.detail && state.detail.subjectId) || 0);
    if (!subjectId) {
      toast("缺少 Bangumi 条目 ID，无法设置收藏状态", "warn");
      return;
    }
    const current = playerCollectionType();
    const currentLabel = playerCollectionLabel(current);
    showChoice(
      "切换收藏状态",
      currentLabel ? `当前状态：${currentLabel}。选择新的状态后将同步到 Bangumi。` : "选择想看 / 看过 / 在看 / 搁置 / 抛弃。",
      [
        ...collectionTypes.map(([value, label]) => ({
          label,
          action: `player-collection-${value}`,
          primary: Number(value) === current,
        })),
        { label: "取消", action: "close-notice" },
      ],
    );
  }

  async function setPlayerCollection(type, target) {
    const context = state.playerContext || {};
    const detail = state.detail || {};
    const subjectId = Number(context.subjectId || detail.subjectId || 0);
    if (!subjectId) {
      toast("缺少 Bangumi 条目 ID，无法设置收藏状态", "warn");
      return;
    }
    const label = playerCollectionLabel(type);
    const oldType = playerCollectionType();
    const local = detail.local || {};
    const localName = context.name || local.bangumi_name || detail.name || context.displayName || "";
    const subject = detail.subject || {};
    // Update the heart immediately. The server persists the local subscription
    // and collection status before trying Bangumi, so this never blocks.
    // A player opened from history has no detail model, so only patch it when
    // one exists.
    if (state.detail) {
      state.detail.collectionType = type;
      state.detail.collectionLoaded = true;
      state.detail.local = {
        ...(local || {}),
        bangumi_name: local.bangumi_name || localName,
        name: local.name || localName,
        collection_type: type,
      };
    }
    updatePlayerHeart(target, type);
    try {
      const payload = await api("/api/admin/bangumi/collection", {
        method: "POST",
        timeout: 15000,
        body: {
          subject_id: subjectId,
          type,
          name: localName,
          cover: subject.cover || local.cover || "",
          update_day: local.update_day || "",
          air_date: subject.date || local.date || "",
          display_name: subject.name_cn || local.display_name || "",
        },
        admin: true,
      });
      clearedCollections.delete(subjectId);
      const finalName = payload.local_name || localName;
      if (state.detail) {
        state.detail.local = {
          ...(state.detail.local || {}),
          bangumi_name: finalName,
          name: (state.detail.local && state.detail.local.name) || finalName,
          collection_type: type,
          subject_id: subjectId,
        };
        state.detail.subjectId = state.detail.subjectId || subjectId;
        state.detail.subscribed = true;
      }
      for (const item of state.subscriptions) {
        if (Number(item.subject_id) === subjectId || item.bangumi_name === finalName) {
          item.collection_type = type;
          item.bangumi_name = item.bangumi_name || finalName;
        }
      }
      toast(payload.add_error
        ? `已保存「${label}」，但加入追番失败：${payload.add_error}`
        : `已标记为「${label}」并加入追番`, payload.add_error ? "warn" : "good", 4200);
    } catch (err) {
      if (state.detail) {
        state.detail.collectionType = oldType;
        if (state.detail.local) state.detail.local.collection_type = oldType;
      }
      updatePlayerHeart(target, oldType);
      toast(err.message || String(err), "bad", 5200);
    }
  }

  async function searchLocalDownloadSources() {
    const name = (state.playerContext && state.playerContext.name)
      || (state.detail && (state.detail.name || (state.detail.local && state.detail.local.bangumi_name)))
      || "";
    if (!name) {
      toast("缺少番剧名称，无法自动搜索下载源", "warn");
      return;
    }
    toast("本地缺少未下载剧集，正在自动搜索可用下载源…", "info", 3200);
    stopVideoPlayback();
    modalBody.classList.remove("player-mode", "player-immersive");
    modal.classList.remove("player-mode", "player-immersive", "picker-mode");
    state.playerContext = null;
    await startWatchingOnline(name);
  }

  // The playback-source picker lives in its own centered dialog so the
  // detail page can stay visible underneath and the list opens like a popup.
  function ensureWatchDialog() {
    if (watchDialog) return watchDialog;
    watchDialog = document.createElement("dialog");
    watchDialog.className = "dialog watch-dialog";
    watchDialog.innerHTML = `
      <div class="watch-card" role="dialog" aria-modal="true">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <div class="sheet-heading">
            <div class="sheet-title" id="watch-title">播放来源</div>
            <div class="sheet-desc" id="watch-desc"></div>
          </div>
          <button class="icon-btn" type="button" data-action="watch-close" aria-label="关闭">×</button>
        </div>
        <div id="watch-body" class="sheet-body"></div>
      </div>`;
    document.body.append(watchDialog);
    watchBody = watchDialog.querySelector("#watch-body");
    watchDialog.addEventListener("close", () => {
      const playerOpen = !!(modal.open && state.playerContext);
      if (!playerOpen) stopWatchDownloadPolling();
    });
    return watchDialog;
  }

  function openWatchDialog() {
    ensureWatchDialog();
    openDialog(watchDialog);
    return watchDialog;
  }

  function closeWatchDialog() {
    if (watchDialog && watchDialog.open) closeDialog(watchDialog);
  }

  function buildWatchState(name) {
    const detailSubject = (state.detail && state.detail.subject) || {};
    const detailLocal = (state.detail && state.detail.local) || {};
    const subjectId = Number(state.detail && state.detail.subjectId) || Number(detailLocal.subject_id) || 0;
    state.watch = {
      name,
      subjectId,
      displayName: detailSubject.name_cn || detailSubject.name || detailLocal.display_name || name,
      cover: (detailSubject.images && (detailSubject.images.large || detailSubject.images.common)) || detailLocal.cover || "",
      loading: true,
      sources: [],
      selected: null,
      roads: [],
      error: "",
      progress: { total: 0, done: 0 },
      queuedEpisodes: new Set(),
      downloadTasks: [],
      taskIds: {},
      auto: false,
      autoTried: new Set(),
    };
    return state.watch;
  }

  // Search every installed Kazumi rule in parallel. The regular "播放来源"
  // popup and the automatic start/download flows share this so their source
  // lists stay identical. Silent mode performs the search without opening or
  // re-rendering the popup.
  async function searchWatchSources(name, options = {}) {
    const silent = !!options.silent;
    const watch = buildWatchState(name);
    if (silent) closeWatchDialog();
    else {
      openWatchDialog();
      renderWatch();
    }
    let rules = [];
    try {
      const payload = await api("/api/admin/kazumi/rules", { admin: true });
      rules = (payload.rules || []).map((item) => item.name || item).filter(Boolean);
    } catch (err) {
      watch.error = err.message || String(err);
      watch.loading = false;
      if (!silent) renderWatch();
      return false;
    }
    if (!rules.length) {
      watch.loading = false;
      if (!silent) {
        renderWatch();
        showNotice("未找到播放源", "还没有安装播放规则。可先在「设置 → Kazumi 文件」安装规则后重试。", "bad");
      }
      return false;
    }
    watch.progress = { total: rules.length, done: 0 };
    if (!silent) renderWatch();
    const keyword = String(name || "").trim();
    const normalizedKeyword = normalizeWatchName(keyword);
    let cursor = 0;
    // Kazumi queries every installed plugin concurrently. The backend shares
    // in-flight searches with the detail-page prefetch, so this stays cheap.
    const workers = Array.from({ length: rules.length }, async () => {
      while (cursor < rules.length) {
        const index = cursor++;
        const rule = rules[index];
        try {
          const result = await api("/api/admin/kazumi/search", { method: "POST", body: { rule, keyword }, admin: true, timeout: 15000 });
          const items = Array.isArray(result.results) ? result.results : [];
          if (!items.length) {
            watch.sources.push({ rule, name: "", source: "", has_match: false, error: "无结果" });
          } else {
            // Kazumi shows one entry per rule. Prefer the first result whose
            // title matches the requested bangumi, otherwise keep the first.
            const best = items.find((item) => watchNameMatches(normalizedKeyword, item.name || "")) || items[0];
            const sourceName = best.name || "";
            watch.sources.push({
              rule,
              name: sourceName,
              source: best.src || "",
              has_match: watchNameMatches(normalizedKeyword, sourceName),
            });
          }
        } catch (err) {
          watch.sources.push({ rule, name: "", source: "", error: err.message || String(err), has_match: false });
        } finally {
          watch.progress.done += 1;
          watch.sources.sort((a, b) => Number(b.has_match) - Number(a.has_match) || String(a.rule).localeCompare(String(b.rule)) || String(a.name || "").localeCompare(String(b.name || "")));
          if (!silent && !watch.selected) renderWatch();
        }
      }
    });
    await Promise.allSettled(workers);
    watch.loading = false;
    if (!silent) renderWatch();
    return true;
  }

  async function startWatchingOnline(name) {
    const ok = await searchWatchSources(name, {});
    if (!ok) {
      if (state.watch && state.watch.error) showNotice("搜索失败", state.watch.error, "bad");
      else showNotice("未找到播放源", "还没有安装播放规则。可先在「设置 → Kazumi 文件」安装规则后重试。", "bad");
      return;
    }
    if (!state.watch.sources.some((item) => item.source && !item.error)) {
      showNotice("未找到播放源", "已安装规则没有找到可用来源。可以尝试弹窗中的别名，或先在「设置 → Kazumi 文件」安装更多规则。", "bad");
    }
  }

  function bestWatchRoadIndex(roads) {
    const list = Array.isArray(roads) ? roads : [];
    if (!list.length) return 0;
    return list.reduce((best, road, index) => ((road.urls || []).length > (list[best].urls || []).length ? index : best), 0);
  }

  function watchEpisodeIndexForNumber(road, episodeNumber) {
    const urls = (road && road.urls) || [];
    const wanted = Math.floor(Number(episodeNumber) || 0);
    if (wanted > 0) {
      const found = urls.findIndex((_, index) => Math.floor(Number(watchEpisodeNumber(road, index)) || 0) === wanted);
      // Do not silently fall back to episode 1: a source that does not list
      // the resume episode must be skipped by the automatic selector.
      return found;
    }
    return 0;
  }

  // Pick the longest road that actually contains the requested episode.
  // Returns -1 when none does, so the caller can try the next source.
  function watchRoadIndexForEpisode(roads, episodeNumber) {
    const list = Array.isArray(roads) ? roads : [];
    const wanted = Math.floor(Number(episodeNumber) || 0);
    if (wanted <= 0) return bestWatchRoadIndex(list);
    let best = -1;
    list.forEach((road, index) => {
      if (watchEpisodeIndexForNumber(road, wanted) < 0) return;
      if (best < 0 || (road.urls || []).length > (list[best].urls || []).length) best = index;
    });
    return best;
  }

  // Every road that carries the requested episode. MacCMS sources such as
  // 7sefun usually expose several player lines for the same episode: one line
  // may only be a full web player page (often an ad wrapper), while another
  // line is a direct mp4/m3u8. Keeping all matching roads lets the resolver
  // prefer the direct stream instead of embedding an entire website in the
  // video box, matching Kazumi's native playback behaviour.
  function watchEpisodeCandidates(roads, episodeNumber, preferredRoad = -1) {
    const list = Array.isArray(roads) ? roads : [];
    const wanted = Math.floor(Number(episodeNumber) || 0);
    const candidates = [];
    list.forEach((road, roadIndex) => {
      const urls = (road && road.urls) || [];
      if (!urls.length) return;
      const episodeIndex = wanted > 0 ? watchEpisodeIndexForNumber(road, wanted) : 0;
      if (episodeIndex < 0) return;
      candidates.push({
        roadIndex,
        episodeIndex,
        count: urls.length,
        preferred: roadIndex === Number(preferredRoad),
      });
    });
    candidates.sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.count - a.count || a.roadIndex - b.roadIndex);
    return candidates;
  }

  function watchEpisodeLabelForIndex(road, episodeIndex) {
    const rawName = ((road && road.names) || [])[episodeIndex] || "";
    return /第\s*\d+/.test(rawName) ? rawName : `第 ${formatEpisodeNumber(episodeIndex + 1)} 集`;
  }

  async function resolveWatchSourceEpisode(source, road, episodeIndex) {
    const sourceURL = ((road && road.urls) || [])[episodeIndex];
    if (!source || !sourceURL) return null;
    const payload = await api("/api/admin/kazumi/resolve", {
      method: "POST",
      body: { rule: source.rule, source: sourceURL },
      admin: true,
    });
    if (!payload || !payload.url) return null;
    return { url: payload.url, media: !!payload.media, episodeLabel: watchEpisodeLabelForIndex(road, episodeIndex) };
  }

  // Resolve an episode across every matching road. A direct media URL always
  // wins; the first embeddable player page is kept as a fallback for rules
  // that only offer a web player.
  async function resolveWatchEpisodeRoads(source, roads, episodeNumber, preferredRoad = -1, options = {}) {
    const limit = Math.max(1, Number(options.limit) || 6);
    const candidates = watchEpisodeCandidates(roads, episodeNumber, preferredRoad).slice(0, limit);
    let embed = null;
    for (const candidate of candidates) {
      const road = (Array.isArray(roads) ? roads[candidate.roadIndex] : null) || {};
      const resolved = await resolveWatchSourceEpisode(source, road, candidate.episodeIndex).catch(() => null);
      if (!resolved) continue;
      const pick = { ...candidate, resolved };
      if (resolved.media) return pick;
      if (!embed) embed = pick;
    }
    return embed;
  }

  function sortedUsableWatchSources() {
    return ((state.watch && state.watch.sources) || [])
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item && item.source && !item.error)
      .sort((a, b) => Number(b.item.has_match) - Number(a.item.has_match) || Number(a.index) - Number(b.index));
  }

  // Automatically pick the first source that can actually be resolved. This
  // is what "开始观看" uses instead of asking the viewer to choose a source.
  async function autoSelectWatchSource(episodeNumber, options = {}) {
    const sources = sortedUsableWatchSources();
    if (!sources.length) return null;

    const probeRoads = async ({ item, index }) => {
      const payload = await api("/api/admin/kazumi/chapters", {
        method: "POST",
        body: { rule: item.rule, source: item.source },
        admin: true,
      });
      const roads = payload.roads || [];
      if (!roads.length) return null;
      const candidates = watchEpisodeCandidates(roads, episodeNumber);
      if (!candidates.length) return null;
      const first = candidates[0];
      return {
        source: item,
        index,
        roads,
        roadIndex: first.roadIndex,
        episodeIndex: first.episodeIndex,
        candidates,
      };
    };

    // Downloads only need the episode list; resolve the stream when the
    // download actually starts.
    if (options.download) {
      for (const source of sources) {
        try {
          const pick = await probeRoads(source);
          if (!pick) continue;
          state.watch.selected = pick.source;
          state.watch.roads = pick.roads;
          state.watch.showAllRoads = false;
          state.watch.auto = false;
          state.watch.autoTried = new Set([pick.index]);
          return pick;
        } catch (_) {}
      }
      return null;
    }

    let settled = false;
    let shownRoads = false;
    let embedPick = null;
    let finalize;
    const finalPromise = new Promise((resolve) => { finalize = resolve; });
    const done = (pick) => {
      if (settled) return false;
      settled = true;
      finalize(pick || null);
      return true;
    };
    // Direct media always wins. Do not hand a web-player page to the video
    // box while another source is still resolving a real mp4/m3u8 stream.
    // The fallback is used only after every source finished (or the overall
    // timeout), never on a short timer that can beat a slightly slower line.
    const overall = setTimeout(() => done(embedPick), 12000);

    const probe = async (source) => {
      if (settled) return;
      try {
        const pick = await probeRoads(source);
        if (settled || !pick) return;
        // Publish the episode buttons as soon as the first source returns its
        // roads; resolving the stream URL can keep running in the background.
        if (!shownRoads) {
          shownRoads = true;
          state.watch.selected = pick.source;
          state.watch.roads = pick.roads;
          state.watch.showAllRoads = false;
          state.watch.auto = true;
          state.watch.autoTried = new Set([pick.index]);
          if (options.onRoads) {
            try { options.onRoads(pick); } catch (_) {}
          }
        }
        // Try every player line of this source, not just the longest one.
        // A direct stream on any line is much better than embedding a whole
        // player website in the video box.
        const best = await resolveWatchEpisodeRoads(pick.source, pick.roads, episodeNumber);
        if (settled || !best) return;
        const choice = { ...pick, roadIndex: best.roadIndex, episodeIndex: best.episodeIndex, resolved: best.resolved };
        if (best.resolved.media) {
          if (done(choice)) clearTimeout(overall);
        } else if (!embedPick) {
          // Keep this web-player page only as the last resort. Other sources
          // are still probing; the fallback is committed once they settle.
          embedPick = choice;
        }
      } catch (_) {}
    };

    // Probe every usable source, matching Kazumi's source sheet. Limiting this
    // pool to 4 could skip the only source with a direct stream and made the
    // player fall back to an embedded website even though a video URL existed.
    let cursor = 0;
    const workers = Array.from({ length: sources.length }, () => (async () => {
      while (!settled) {
        const index = cursor++;
        if (index >= sources.length) return;
        await probe(sources[index]);
      }
    })());
    Promise.allSettled(workers).then(() => done(embedPick));

    const picked = await finalPromise;
    clearTimeout(overall);
    return picked;
  }

  async function startWatchingAuto(name, episodeNumber, options = {}) {
    const target = Math.max(0, Math.floor(Number(episodeNumber) || 0)) || 1;
    const useLoading = options.loading !== false;
    if (useLoading) showLoading("正在自动搜索播放来源…");
    let picked = null;
    try {
      // The caller may have started the search as soon as the pre-play page
      // opened; reuse it instead of searching every rule twice.
      const ready = options.sourcesReady
        ? await options.sourcesReady
        : await searchWatchSources(name, { silent: true });
      if (!ready) return false;
      picked = await autoSelectWatchSource(target, {
        // Paint the source's episode buttons immediately, before the stream
        // URL is resolved. This mirrors Kazumi's source -> episode flow.
        onRoads: ({ source, roadIndex, episodeIndex, roads }) => {
          if (typeof options.isCancelled === "function" && options.isCancelled()) return;
          const road = roads[roadIndex] || {};
          const label = watchEpisodeLabelForIndex(road, episodeIndex);
          const title = state.watch.name ? `${state.watch.name} · ${label}` : label;
          const context = onlinePlayerContext(roadIndex, episodeIndex, watchEpisodeNumber(road, episodeIndex));
          context.auto = true;
          context.pending = true;
          openPlayerPending(title, context, { message: "正在解析视频地址…" });
        },
      });
    } finally {
      if (useLoading) hideLoading();
    }
    if (!picked || !picked.resolved) return false;
    if (typeof options.isCancelled === "function" && options.isCancelled()) return false;
    state.watch.selected = picked.source;
    state.watch.roads = picked.roads;
    state.watch.showAllRoads = false;
    state.watch.auto = true;
    state.watch.autoTried = new Set([picked.index]);
    const road = picked.roads[picked.roadIndex];
    const title = state.watch.name ? `${state.watch.name} · ${picked.resolved.episodeLabel}` : picked.resolved.episodeLabel;
    const context = onlinePlayerContext(picked.roadIndex, picked.episodeIndex, watchEpisodeNumber(road, picked.episodeIndex));
    context.auto = true;
    context.embed = !picked.resolved.media;
    openPlayer(picked.resolved.url, title, true, context);
    toast(`已自动选择来源：${picked.source.rule}`, "good", 3200);
    return true;
  }

  // When the browser fails to play the auto-selected source, quietly test the
  // next matching source for the same episode instead of showing a dead player.
  async function autoPlayNextSource(context) {
    if (!context || context.kind !== "online" || !state.watch) return false;
    const tried = state.watch.autoTried instanceof Set ? state.watch.autoTried : (state.watch.autoTried = new Set());
    tried.add(Math.max(0, Number(context.sourceIndex) || 0));
    const targetEpisode = Math.max(0, Number(context.episode) || 0);
    let embedPick = null;
    for (const { item, index } of sortedUsableWatchSources()) {
      if (tried.has(index)) continue;
      tried.add(index);
      try {
        const payload = await api("/api/admin/kazumi/chapters", {
          method: "POST",
          body: { rule: item.rule, source: item.source },
          admin: true,
        });
        const roads = payload.roads || [];
        if (!roads.length) continue;
        const best = await resolveWatchEpisodeRoads(item, roads, targetEpisode);
        if (!best) continue;
        const candidate = {
          item,
          index,
          roads,
          roadIndex: best.roadIndex,
          episodeIndex: best.episodeIndex,
          resolved: best.resolved,
          road: roads[best.roadIndex] || {},
        };
        if (!best.resolved.media) {
          if (!embedPick) embedPick = candidate;
          continue;
        }
        playAutoPickedSource(candidate);
        return true;
      } catch (_) {}
    }
    if (embedPick) {
      playAutoPickedSource(embedPick);
      return true;
    }
    return false;
  }

  function playAutoPickedSource(pick) {
    const { item, roadIndex, episodeIndex, resolved, roads, road } = pick;
    state.watch.selected = item;
    state.watch.roads = roads;
    state.watch.showAllRoads = false;
    state.watch.auto = true;
    const title = state.watch.name ? `${state.watch.name} · ${resolved.episodeLabel}` : resolved.episodeLabel;
    const nextContext = onlinePlayerContext(roadIndex, episodeIndex, watchEpisodeNumber(road, episodeIndex));
    nextContext.auto = true;
    nextContext.embed = !resolved.media;
    openPlayer(resolved.url, title, true, nextContext);
    toast(`已自动切换到可用来源：${item.rule}`, "good", 3600);
  }

  // The detail page's download icon lists every known episode without loading
  // any playback source. Sources are only searched when the viewer confirms
  // which episodes to download.
  function detailDownloadEntries() {
    const ctx = detailEpisodeContext();
    const subject = (state.detail && state.detail.subject) || {};
    const local = (state.detail && state.detail.local) || {};
    const numbers = new Set();
    (ctx.episodes || []).forEach((value) => {
      const episode = Math.floor(Number(value) || 0);
      if (episode > 0) numbers.add(episode);
    });
    const items = ctx.data.items || [];
    const hasItems = items.some((item) => Number(item.episode || item.sort) > 0);
    if (!hasItems) {
      const total = Math.floor(Number(
        (Number(subject.eps) > 0 ? subject.eps : 0)
        || Number(subject.total_episodes)
        || Number(local.total_episodes)
        || Number(local.eps)
        || 0
      ));
      for (let episode = 1; episode <= total; episode += 1) numbers.add(episode);
    }
    return [...numbers].sort((a, b) => a - b).map((episode) => {
      const info = ctx.apiMap.get(episode) || {};
      return { episode, name: String(info.name_cn || info.name || "").trim() };
    });
  }

  function ensureDetailDownloadDialog() {
    if (detailDownloadDialog) return detailDownloadDialog;
    const dialog = document.createElement("dialog");
    dialog.className = "dialog detail-download-dialog";
    dialog.innerHTML = `
      <div class="dialog-card detail-download-card">
        <button class="modal-close" type="button" data-action="detail-download-close" aria-label="关闭">×</button>
        <h2>选择下载集数</h2>
        <p class="muted small" id="detail-download-desc"></p>
        <div class="download-picker-tools">
          <label><input type="checkbox" id="detail-download-all" /> 全选</label>
          <span class="muted small" id="detail-download-count"></span>
        </div>
        <div class="ep-list" id="detail-download-list"></div>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" data-action="detail-download-close">取消</button>
          <button class="btn primary" type="button" data-action="detail-download-confirm">下载所选</button>
        </div>
      </div>`;
    document.body.append(dialog);
    detailDownloadDialog = dialog;
    return dialog;
  }

  function updateDetailDownloadCount() {
    const dialog = detailDownloadDialog;
    if (!dialog) return;
    const checks = $$(".detail-dl-check", dialog);
    const usable = checks.filter((box) => !box.disabled);
    const checked = usable.filter((box) => box.checked);
    const count = dialog.querySelector("#detail-download-count");
    if (count) count.textContent = `已选 ${checked.length} / ${usable.length} 集`;
    const all = dialog.querySelector("#detail-download-all");
    if (all) {
      all.checked = usable.length > 0 && checked.length === usable.length;
      all.indeterminate = checked.length > 0 && checked.length < usable.length;
      all.disabled = usable.length === 0;
    }
  }

  function renderDetailDownloadDialog() {
    const dialog = ensureDetailDownloadDialog();
    const entries = detailDownloadEntries();
    const downloaded = downloadedWatchEpisodeSet();
    const queued = watchQueuedEpisodeSet();
    const selected = state.detailDownload.selected instanceof Set
      ? state.detailDownload.selected
      : (state.detailDownload.selected = new Set());
    for (const episode of [...selected]) {
      if (!entries.some((entry) => entry.episode === episode)) selected.delete(episode);
    }
    const desc = dialog.querySelector("#detail-download-desc");
    if (desc) {
      desc.textContent = entries.length
        ? `共 ${entries.length} 集 · 勾选后点击「下载所选」，届时才会自动选择可用来源。`
        : "暂无可下载的分集";
    }
    const list = dialog.querySelector("#detail-download-list");
    if (!list) return;
    list.innerHTML = entries.length ? entries.map(({ episode, name }) => {
      const done = downloaded.has(episode);
      const inQueue = !done && queued.has(episode);
      const disabled = done || inQueue;
      const checked = !disabled && selected.has(episode);
      const statusText = done ? "✓ 已下载" : inQueue ? "已加入下载" : "未下载";
      const statusClass = done ? "badge downloaded-badge" : "badge muted";
      return `<label class="dl-pick-row${done ? " is-downloaded" : ""}${inQueue ? " is-queued" : ""}">
        <input type="checkbox" class="detail-dl-check" data-episode="${episode}" ${disabled ? "disabled" : ""} ${checked ? "checked" : ""} />
        <span class="grow detail-dl-label"><span class="detail-dl-ep">EP ${formatEpisodeNumber(episode)}</span>${name ? ` · <span class="detail-dl-name">${esc(name)}</span>` : ""}</span>
        <span class="${statusClass} dl-pick-status">${esc(statusText)}</span>
      </label>`;
    }).join("") : emptyState("◌", "暂无可下载的分集");
    $$(".detail-dl-check", dialog).forEach((box) => {
      box.onchange = () => {
        const episode = Number(box.dataset.episode) || 0;
        if (box.checked) selected.add(episode);
        else selected.delete(episode);
        updateDetailDownloadCount();
      };
    });
    const all = dialog.querySelector("#detail-download-all");
    if (all) {
      all.onchange = () => {
        $$(".detail-dl-check", dialog).forEach((box) => {
          if (box.disabled) return;
          box.checked = all.checked;
          const episode = Number(box.dataset.episode) || 0;
          if (box.checked) selected.add(episode);
          else selected.delete(episode);
        });
        updateDetailDownloadCount();
      };
    }
    updateDetailDownloadCount();
  }

  function openDetailDownloadDialog() {
    if (!state.detail) return;
    state.detailDownload = { selected: new Set() };
    ensureDetailDownloadDialog();
    renderDetailDownloadDialog();
    openDialog(detailDownloadDialog);
    const detail = state.detail;
    // Episode metadata comes from Bangumi; no playback source is touched here.
    loadDetailEpisodes().then(() => {
      if (state.detail === detail && detailDownloadDialog && detailDownloadDialog.open) renderDetailDownloadDialog();
    }).catch(() => {});
    startWatchDownloadPolling();
  }

  function closeDetailDownloadDialog() {
    if (detailDownloadDialog && detailDownloadDialog.open) closeDialog(detailDownloadDialog);
  }

  async function confirmDetailDownloadDialog() {
    const selected = [...(state.detailDownload.selected || [])]
      .map((value) => Math.floor(Number(value) || 0))
      .filter((episode) => episode > 0)
      .sort((a, b) => a - b);
    if (!selected.length) {
      toast("请先选择要下载的集数", "warn");
      return;
    }
    const name = state.detail ? detailName() : "";
    if (!name || name === "番剧详情") {
      toast("缺少番剧名称，无法搜索下载来源", "warn");
      return;
    }
    showLoading("正在自动选择下载来源…");
    let picked = null;
    try {
      if (await searchWatchSources(name, { silent: true })) {
        picked = await autoSelectWatchSource(0, { download: true });
      }
    } finally {
      hideLoading();
    }
    if (!picked) {
      showNotice("未找到下载来源", (state.watch && state.watch.error) || "已安装规则没有找到可用来源，可先安装更多规则后重试。", "bad");
      return;
    }
    const road = (state.watch.roads || [])[picked.roadIndex] || {};
    const indexes = [];
    const missing = [];
    for (const episode of selected) {
      const index = watchEpisodeIndexForNumber(road, episode);
      if (index >= 0) indexes.push(index);
      else missing.push(episode);
    }
    if (!indexes.length) {
      toast("所选剧集在可用来源中不存在，请换几集或稍后重试", "warn", 4600);
      return;
    }
    closeDetailDownloadDialog();
    if (missing.length) toast(`有 ${missing.length} 集在可用来源中未找到，已跳过`, "warn", 4600);
    await downloadPlayerEpisodeIndexes(picked.roadIndex, indexes);
  }

  function normalizeWatchName(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
  }

  function watchNameMatches(keyword, name) {
    const normalized = normalizeWatchName(name);
    if (!keyword || !normalized) return false;
    return normalized.includes(keyword) || keyword.includes(normalized);
  }

  function renderWatch() {
    ensureWatchDialog();
    const watch = state.watch;
    const title = watch.selected ? `${watch.name} · ${watch.selected.rule}` : watch.name;
    let body = "";
    if (watch.selected) {
      body = `
        <div class="watch-selected-bar">
          <div class="watch-selected-name">
            <div class="src-name">${esc(watch.selected.rule)}</div>
            <div class="src-sub">${esc(watch.selected.name || watch.name)}</div>
          </div>
          <button class="btn small" type="button" data-action="watch-back">返回来源</button>
        </div>` + watchRoadsTemplate(watch.roads);
    } else if (watch.error && !(watch.sources || []).length) {
      body = emptyState("!", watch.error);
    } else {
      const sources = watch.sources || [];
      const detail = state.detail || {};
      const detailSubject = detail.subject || {};
      const detailLocal = detail.local || {};
      const rawAliases = [
        ...(detailSubject.aliases || []),
        ...(detailLocal.aliases || []),
      ];
      const seenAliases = new Set([String(watch.name || "").toLowerCase()]);
      const aliases = rawAliases
        .map((value) => String(value || "").trim())
        .filter((value) => {
          const key = value.toLowerCase();
          if (!value || seenAliases.has(key)) return false;
          seenAliases.add(key);
          return true;
        })
        .slice(0, 8);
      const aliasChips = aliases.length ? `<div class="chips" style="margin-bottom:12px"><span class="muted small" style="align-self:center">使用别名搜索：</span>${aliases.map((value) => `<button class="chip" data-action="watch-alias" data-name="${esc(value)}">${esc(value)}</button>`).join("")}</div>` : "";
      const local = detailLocal;
      const customAliases = local.custom_aliases || [];
      const aliasManage = local.bangumi_name ? `<div class="toolbar" style="margin-bottom:12px">
        <div class="searchbox grow"><input id="alias-input" type="text" placeholder="添加自定义别名…" /></div>
        <button class="btn small" data-action="alias-add">添加别名</button>
        ${customAliases.length ? `<div class="chips">${customAliases.map((value) => `<span class="chip">${esc(value)} <button class="alias-remove" data-action="alias-remove" data-alias="${esc(value)}" title="删除别名">×</button></span>`).join("")}</div>` : ""}
      </div>` : "";
      const progress = watch.progress || { total: 0, done: 0 };
      const progressBar = watch.loading ? `
        <div class="panel" style="margin-bottom:12px;padding:10px 12px;background:rgba(255,255,255,.03)">
          <div style="display:flex;align-items:center;gap:10px"><span class="spin"></span><div class="muted small">正在并行搜索播放来源… ${progress.done}/${progress.total || "?"}</div></div>
        </div>` : "";
      if (!sources.length && watch.loading) {
        body = aliasManage + aliasChips + progressBar + emptyState("⌕", "正在搜索已安装规则，请稍候…");
      } else if (!sources.length) {
        body = aliasManage + aliasChips + emptyState("⌕", "已安装规则都没有找到可用来源，可尝试上面的别名，或先在「设置 → Kazumi 文件」安装更多规则");
      } else {
        body = aliasManage + aliasChips + progressBar + `<div class="src-list">${sources.map((item, index) => {
          const available = !item.error && !!item.source;
          return `<div class="src-row ${available ? "is-available" : "is-disabled"}" ${available ? `data-action="watch-source" data-index="${index}"` : ""}>
            <span class="src-play" aria-hidden="true">${available ? "▶" : "·"}</span>
            <div class="src-row-body">
              <div class="src-name">${esc(item.rule)}</div>
              <div class="src-sub">${esc(item.error || item.name || "无结果")}</div>
            </div>
            <span class="src-status ${item.has_match ? "is-great" : ""} ${item.error ? "is-error" : ""}">${item.has_match ? "匹配" : watch.loading && !item.error && !item.source ? "检索中" : available ? "可用" : "不可用"}</span>
          </div>`;
        }).join("")}</div>`;
      }
    }
    const scrollTop = watchBody.scrollTop;
    const preserveScroll = !watch.selected && (watch.loading || (watch.sources || []).length > 0);
    const progress = watch.progress || { total: 0, done: 0 };
    const sourceCount = (watch.sources || []).filter((item) => item.source && !item.error).length;
    const titleNode = watchDialog && watchDialog.querySelector("#watch-title");
    const descNode = watchDialog && watchDialog.querySelector("#watch-desc");
    if (titleNode) titleNode.textContent = watch.selected ? "选集" : "播放来源";
    if (descNode) {
      descNode.textContent = watch.selected
        ? `${watch.selected.rule} · ${(watch.roads || []).length} 条线路`
        : watch.loading
          ? `检索中 ${progress.done || 0}/${progress.total || 0} · ${sourceCount} 个可用来源`
          : `${sourceCount} 个可用来源 · 《${title}》`;
    }
    watchBody.innerHTML = `<div class="fade-in">${body}</div>`;
    if (preserveScroll) watchBody.scrollTop = scrollTop;
    if (watch.selected) startWatchDownloadPolling();
  }

  // Episodes already available locally (from Kazumi downloads or an existing
  // player map) must not be queued again. The watch list uses this to show an
  // "已下载" badge and to disable the download button.
  function downloadedWatchEpisodeSet() {
    const local = (state.detail && state.detail.local) || {};
    const episodes = new Set();
    (Array.isArray(local.kazumi_episodes) ? local.kazumi_episodes : []).forEach((value) => {
      const number = Number(value);
      if (Number.isFinite(number) && number > 0) episodes.add(Math.floor(number));
    });
    const player = local.player || {};
    Object.keys(player).forEach((key) => {
      const entry = player[key];
      const number = Number(key);
      if (entry && entry.path && Number.isFinite(number) && number > 0) episodes.add(Math.floor(number));
    });
    // Download tasks that finished while the watch page is open are not yet
    // reflected in state.detail.local, so treat completed tasks as downloaded.
    (Array.isArray(state.watch.downloadTasks) ? state.watch.downloadTasks : []).forEach((task) => {
      if (!watchTaskMatches(task) || Number(task.status) !== 2) return;
      const episode = Math.floor(Number(task.episode) || 0);
      if (episode > 0) episodes.add(episode);
    });
    return episodes;
  }

  function watchEpisodeNumber(road, index) {
    return episodeFromName(((road && road.names) || [])[index] || "", index + 1);
  }

  function watchQueuedEpisodeSet() {
    if (!(state.watch.queuedEpisodes instanceof Set)) state.watch.queuedEpisodes = new Set();
    return state.watch.queuedEpisodes;
  }

  function watchDownloadNameCandidates() {
    const local = (state.detail && state.detail.local) || {};
    const player = state.playerContext || {};
    return [
      state.watch && state.watch.name,
      state.watch && state.watch.displayName,
      player.name,
      player.displayName,
      local.bangumi_name,
      local.display_name,
    ].map((value) => String(value || "").trim()).filter(Boolean);
  }

  function watchTaskMatches(task) {
    if (!task) return false;
    const id = String(task.id || "");
    const ids = state.watch && state.watch.taskIds;
    if (id && ids && Object.values(ids).some((value) => String(value) === id)) return true;
    const taskName = normalizeWatchName(task.name || "");
    if (!taskName) return false;
    return watchDownloadNameCandidates().some((name) => {
      const value = normalizeWatchName(name);
      if (!value) return false;
      return value === taskName || value.includes(taskName) || taskName.includes(value);
    });
  }

  function watchEpisodeTask(episode) {
    const target = Math.floor(Number(episode) || 0);
    if (!target) return null;
    const tasks = (Array.isArray(state.watch.downloadTasks) ? state.watch.downloadTasks : [])
      .filter((task) => watchTaskMatches(task) && Math.floor(Number(task.episode) || 0) === target);
    if (!tasks.length) return null;
    const done = tasks.find((task) => Number(task.status) === 2);
    if (done) return done;
    return tasks.reduce((best, task) => {
      if (!best) return task;
      return (Number(task.updated_time) || 0) >= (Number(best.updated_time) || 0) ? task : best;
    }, null);
  }

  function watchTaskPercent(task) {
    if (!task) return 0;
    const reported = Number(task.progress) || 0;
    if (reported > 0) return Math.min(99, Math.max(1, Math.floor(reported)));
    const size = Number(task.size) || 0;
    const total = Number(task.total_size) || 0;
    if (size > 0 && total > 0) return Math.min(99, Math.max(1, Math.floor(size * 100 / total)));
    return 0;
  }

  function watchTaskProgressInner(task) {
    if (!task) return "";
    const status = Number(task.status);
    const percent = watchTaskPercent(task);
    const bits = [];
    bits.push(status === 0 ? "等待中" : status === 1 ? (percent > 0 ? `下载中 ${percent}%` : "下载中") : "准备下载");
    const speed = Number(task.speed) || 0;
    if (speed > 0) bits.push(`${formatSize(speed)}/s`);
    const size = Number(task.size) || 0;
    const total = Number(task.total_size) || 0;
    if (size > 0) bits.push(total > 0 ? `${formatSize(size)} / ${formatSize(total)}` : formatSize(size));
    if (task.error) bits.push(String(task.error));
    const bar = percent > 0
      ? `<div class="progress"><i style="width:${percent}%"></i></div>`
      : `<div class="progress"><i class="indeterminate"></i></div>`;
    return `<div class="watch-ep-progress-text">${bits.map((value) => esc(value)).join(" · ")}</div>${bar}`;
  }

  function watchRowInfo(episode) {
    const task = watchEpisodeTask(episode);
    const status = task ? Number(task.status) : -1;
    const downloaded = downloadedWatchEpisodeSet().has(episode) || status === 2;
    const running = !downloaded && (status === 0 || status === 1);
    const failed = !downloaded && status === 3;
    const queued = !downloaded && !running && !failed && watchQueuedEpisodeSet().has(episode);
    return { task, downloaded, running, failed, queued };
  }

  function watchBadgeHTML(info) {
    if (info.downloaded) return '<span class="badge downloaded-badge watch-ep-badge">✓ 已下载</span>';
    if (info.running) {
      const percent = watchTaskPercent(info.task);
      const label = Number(info.task.status) === 0 ? "等待下载" : (percent > 0 ? `下载中 ${percent}%` : "下载中");
      return `<span class="badge warn watch-ep-badge">${esc(label)}</span>`;
    }
    if (info.failed) return '<span class="badge bad watch-ep-badge">下载失败</span>';
    if (info.queued) return '<span class="badge muted watch-queued-badge watch-ep-badge">已加入下载</span>';
    return '<span class="watch-ep-badge"></span>';
  }

  function watchDownloadButtonHTML(info, roadIndex, index) {
    if (info.downloaded) return '<button class="btn small watch-ep-download" type="button" disabled title="该集已下载，不能重复下载">已下载</button>';
    if (info.running) {
      const percent = watchTaskPercent(info.task);
      const label = Number(info.task.status) === 0 ? "等待中" : (percent > 0 ? `${percent}%` : "下载中");
      return `<button class="btn small watch-ep-download" type="button" disabled title="正在下载">${esc(label)}</button>`;
    }
    if (info.queued) return '<button class="btn small watch-ep-download" type="button" disabled title="该集已加入下载队列">已加入</button>';
    if (info.failed) return `<button class="btn small primary watch-ep-download" data-action="watch-episode" data-road="${roadIndex}" data-index="${index}" title="重新下载">重试</button>`;
    return `<button class="btn small primary watch-ep-download" data-action="watch-episode" data-road="${roadIndex}" data-index="${index}">下载</button>`;
  }

  function applyWatchEpisodeRow(row, info) {
    row.classList.toggle("is-downloaded", !!info.downloaded);
    row.classList.toggle("is-queued", !!info.queued || !!info.running);
    row.classList.toggle("is-downloading", !!info.running);
    const box = row.querySelector(".watch-episode-check");
    if (box) {
      box.disabled = !!(info.downloaded || info.running || info.queued);
      if (box.disabled) box.checked = false;
    }
    const badge = row.querySelector(".watch-ep-badge");
    if (badge) badge.outerHTML = watchBadgeHTML(info);
    const progress = row.querySelector(".watch-ep-progress");
    if (progress) {
      progress.classList.toggle("is-active", !!info.running);
      progress.innerHTML = info.running ? watchTaskProgressInner(info.task) : "";
    }
    const button = row.querySelector(".watch-ep-download");
    if (button) {
      const disabled = !!(info.downloaded || info.running || info.queued);
      button.disabled = disabled;
      if (disabled) button.removeAttribute("data-action");
      else button.setAttribute("data-action", "watch-episode");
      if (info.downloaded) button.textContent = "已下载";
      else if (info.running) {
        const percent = watchTaskPercent(info.task);
        button.textContent = Number(info.task.status) === 0 ? "等待中" : (percent > 0 ? `${percent}%` : "下载中");
      } else if (info.queued) button.textContent = "已加入";
      else if (info.failed) button.textContent = "重试";
      else button.textContent = "下载";
    }
    const gridSub = row.querySelector(".ep-tile-sub");
    if (gridSub) {
      if (info.downloaded) gridSub.textContent = "✓ 已下载";
      else if (info.running) {
        const percent = watchTaskPercent(info.task);
        gridSub.textContent = percent > 0 ? `${percent}%` : "下载中";
      } else if (info.queued) gridSub.textContent = "已加入";
      else if (info.failed) gridSub.textContent = "失败";
    }
  }

  function updateWatchDownloadRows() {
    if (!state.watch.selected || !watchBody) return;
    $$(".episode-item[data-road]", watchBody).forEach((row) => {
      const roadIndex = Number(row.dataset.road);
      const index = Number(row.dataset.index);
      const road = (state.watch.roads || [])[roadIndex];
      if (!road) return;
      applyWatchEpisodeRow(row, watchRowInfo(watchEpisodeNumber(road, index)));
    });
  }

  function startWatchDownloadPolling() {
    if (watchDownloadTimer) return;
    watchDownloadTimer = setInterval(() => { refreshWatchDownloads(); }, 2500);
    refreshWatchDownloads();
  }

  function stopWatchDownloadPolling() {
    if (watchDownloadTimer) {
      clearInterval(watchDownloadTimer);
      watchDownloadTimer = null;
    }
  }

  async function refreshWatchDownloads() {
    const watching = !!(watchDialog && watchDialog.open && state.watch && state.watch.name);
    const playing = !!(modal.open && state.playerContext);
    const picking = !!(downloadPickerDialog && downloadPickerDialog.open);
    const detailPicking = !!(detailDownloadDialog && detailDownloadDialog.open);
    if (!watching && !playing && !picking && !detailPicking) {
      stopWatchDownloadPolling();
      return;
    }
    if (!state.token) return;
    try {
      const payload = await api("/api/admin/kazumi/downloads", { admin: true, timeout: 8000 });
      const tasks = (Array.isArray(payload.tasks) ? payload.tasks : []).filter((task) => watchTaskMatches(task));
      const signature = (list) => (list || [])
        .map((task) => [task.id, task.status, task.progress, task.size, task.total_size, task.speed].join(":"))
        .sort()
        .join("|");
      if (signature(tasks) === signature(state.watch.downloadTasks)) return;
      state.watch.downloadTasks = tasks;
      const queued = watchQueuedEpisodeSet();
      for (const task of tasks) {
        const status = Number(task.status);
        if (status === 2 || status === 3 || status === 4) {
          queued.delete(Math.floor(Number(task.episode) || 0));
        }
      }
      updateWatchDownloadRows();
      if (modal.open && state.playerContext) refreshPlayerEpisodePanel();
      updateDownloadPickerProgress();
      if (detailDownloadDialog && detailDownloadDialog.open && state.detail) renderDetailDownloadDialog();
    } catch (_) {}
  }

  function markWatchEpisodeQueued(roadIndex, episodeIndex) {
    const road = (state.watch.roads || [])[roadIndex];
    if (!road) return;
    const selector = `.episode-item[data-road="${roadIndex}"][data-index="${episodeIndex}"], .player-ep-cell[data-road="${roadIndex}"][data-index="${episodeIndex}"]`;
    const row = (watchBody && watchBody.querySelector(selector)) || modalBody.querySelector(selector);
    if (row) applyWatchEpisodeRow(row, watchRowInfo(watchEpisodeNumber(road, episodeIndex)));
  }

  function watchRoadsTemplate(roads) {
    if (!roads || !roads.length) return emptyState("◌", "该来源没有可用剧集");
    const downloadedEpisodes = downloadedWatchEpisodeSet();
    const bestIndex = roads.reduce((best, road, index, list) => (road.urls.length > list[best].urls.length ? index : best), 0);
    return `<div class="roads">${roads.map((road, roadIndex) => {
      const hidden = roads.length > 1 && roadIndex !== bestIndex && !state.watch.showAllRoads;
      const downloadedCount = road.urls.filter((_, index) => downloadedEpisodes.has(watchEpisodeNumber(road, index))).length;
      return `
      <div class="road-block ${hidden ? "hidden" : ""}" data-road-block="${roadIndex}">
        <div class="road-head">
          <label class="muted small" style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-action="watch-select-road" data-road="${roadIndex}" /> 全选</label>
          <span class="badge">${esc(road.name)}</span>
          <span class="muted small">${road.urls.length} 集${downloadedCount ? ` · 已下载 ${downloadedCount}` : ""}</span>
          <div class="spacer"></div>
          <button class="btn small" data-action="watch-download-selected" data-road="${roadIndex}">下载所选</button>
          <button class="btn small primary" data-action="watch-download-all" data-road="${roadIndex}" ${downloadedCount >= road.urls.length ? 'title="该线路剧集已全部下载"' : ""}>下载全部</button>
        </div>
        <div class="episode-list">${road.urls.map((url, index) => {
          const episode = watchEpisodeNumber(road, index);
          const info = watchRowInfo(episode);
          return `
          <div class="episode-item ${info.downloaded ? "is-downloaded" : ""} ${info.queued || info.running ? "is-queued" : ""} ${info.running ? "is-downloading" : ""}" data-road="${roadIndex}" data-index="${index}">
            <label class="episode-label" style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">
              <input type="checkbox" class="watch-episode-check" data-road="${roadIndex}" data-index="${index}" ${info.downloaded || info.running || info.queued ? "disabled" : ""} />
              <span>${esc(road.names[index] || `第${index + 1}集`)}</span>
              ${watchBadgeHTML(info)}
            </label>
            <div class="watch-ep-progress ${info.running ? "is-active" : ""}">${info.running ? watchTaskProgressInner(info.task) : ""}</div>
            <div class="episode-actions">
              <button class="btn small" data-action="watch-play" data-road="${roadIndex}" data-index="${index}">播放</button>
              ${watchDownloadButtonHTML(info, roadIndex, index)}
            </div>
          </div>`;
        }).join("")}</div>
      </div>`;
    }).join("")}</div>`;
  }

  async function playWatchEpisode(roadIndex, episodeIndex) {
    const item = state.watch.selected;
    if (!item) throw new Error("请先选择来源");
    const road = state.watch.roads[roadIndex];
    if (!road) throw new Error("线路不存在");
    const episodeNumber = Math.floor(Number(watchEpisodeNumber(road, episodeIndex)) || 0) || (Number(episodeIndex) + 1);
    showLoading("正在解析播放地址…");
    let pick = null;
    try {
      // Probe the selected line first, then the other lines that carry this
      // episode. MacCMS sources often put the direct stream on a secondary
      // line while the first line is only a web player page.
      pick = await resolveWatchEpisodeRoads(item, state.watch.roads, episodeNumber, roadIndex);
    } catch (err) {
      showNotice("解析失败", err.message || String(err), "bad");
      return;
    } finally {
      hideLoading();
    }
    if (!pick || !pick.resolved || !pick.resolved.url) {
      showNotice("无播放地址", "未解析到可用的视频地址，可返回列表尝试其他来源。", "warn");
      return;
    }
    const playedRoad = state.watch.roads[pick.roadIndex] || road;
    const playedEpisode = watchEpisodeNumber(playedRoad, pick.episodeIndex);
    const playedLabel = watchEpisodeLabelForIndex(playedRoad, pick.episodeIndex);
    const playedTitle = state.watch.name ? `${state.watch.name} · ${playedLabel}` : playedLabel;
    try {
      closeWatchDialog();
      const context = onlinePlayerContext(pick.roadIndex, pick.episodeIndex, playedEpisode);
      context.embed = !pick.resolved.media;
      openPlayer(pick.resolved.url, playedTitle, true, context);
    } catch (_) {
      showNotice("播放失败", "无法打开播放器，请重试或选择其他来源。", "bad");
    }
  }

  async function switchWatchSource(index, options = {}) {
    const item = state.watch.sources[index];
    if (!item || !item.source) throw new Error("来源不可用");
    if (!options.auto) state.watch.auto = false;
    const wantedEpisode = Math.max(0, Number(options.episodeIndex) || 0);
    showLoading("正在切换来源…");
    let roads = [];
    try {
      const payload = await api("/api/admin/kazumi/chapters", { method: "POST", body: { rule: item.rule, source: item.source }, admin: true });
      roads = payload.roads || [];
    } catch (err) {
      showNotice("切换来源失败", err.message || String(err), "bad");
      return;
    } finally {
      hideLoading();
    }
    if (!roads.length) {
      showNotice("来源不可用", "该来源没有可用剧集，请换一个来源。", "warn");
      return;
    }
    state.watch.selected = item;
    state.watch.roads = roads;
    startWatchDownloadPolling();
    state.watch.showAllRoads = false;
    const preferredRoad = Math.max(0, Number(options.roadIndex) || 0);
    const bestRoad = options.roadIndex != null && roads[preferredRoad]
      ? preferredRoad
      : roads.reduce((best, road, idx, list) => ((road.urls || []).length > (list[best].urls || []).length ? idx : best), 0);
    const episodeIndex = Math.min(wantedEpisode, Math.max(0, (roads[bestRoad].urls || []).length - 1));
    await playWatchEpisode(bestRoad, episodeIndex);
  }

  async function loadWatchChapters(index) {
    const item = state.watch.sources[index];
    if (!item || !item.source) throw new Error("来源不可用");
    state.watch.auto = false;
    state.watch.selected = item;
    state.watch.roads = [];
    renderWatch();
    showLoading("正在加载剧集…");
    try {
      const payload = await api("/api/admin/kazumi/chapters", { method: "POST", body: { rule: item.rule, source: item.source }, admin: true });
      state.watch.roads = payload.roads || [];
    } catch (err) {
      state.watch.roads = [];
      toast(err.message || String(err), "bad");
    } finally {
      hideLoading();
    }
    renderWatch();
  }

  async function downloadWatchEpisode(roadIndex, episodeIndex) {
    await queueWatchDownload(roadIndex, episodeIndex, { notify: true });
  }

  // Retry a failed task directly from the player's episode panel. The task
  // already stores its rule/source, so this works even when the player was
  // opened from local cache and no source picker is available.
  async function retryPlayerDownload(taskId) {
    const id = String(taskId || "").trim();
    if (!id) return;
    const known = (Array.isArray(state.watch.downloadTasks) ? state.watch.downloadTasks : [])
      .find((task) => String(task.id) === id);
    const label = known && Number(known.episode) > 0 ? `EP${formatEpisodeNumber(known.episode)}` : "该集";
    try {
      const payload = await api(`/api/admin/kazumi/downloads/${encodeURIComponent(id)}/retry`, {
        method: "POST",
        admin: true,
      });
      const task = payload && payload.task;
      if (task) {
        state.watch.downloadTasks = [
          ...(Array.isArray(state.watch.downloadTasks) ? state.watch.downloadTasks : []).filter((item) => String(item.id) !== String(task.id)),
          task,
        ];
        if (!(state.watch.taskIds instanceof Object)) state.watch.taskIds = {};
        state.watch.taskIds[Number(task.episode) || 0] = task.id;
        watchQueuedEpisodeSet().delete(Math.floor(Number(task.episode) || 0));
      }
      toast(`${label} 已重新加入下载队列`, "good", 3600);
      refreshPlayerEpisodePanel();
      startWatchDownloadPolling();
    } catch (err) {
      toast(err && err.message ? err.message : String(err), "bad", 5200);
    }
  }

  async function queueWatchDownload(roadIndex, episodeIndex, options = {}) {
    const item = state.watch.selected;
    if (!item) throw new Error("请先选择来源");
    const road = state.watch.roads[roadIndex];
    if (!road) throw new Error("线路不存在");
    const source = road.urls[episodeIndex];
    const title = road.names[episodeIndex] || state.watch.name;
    const episode = watchEpisodeNumber(road, episodeIndex);
    if (downloadedWatchEpisodeSet().has(episode)) {
      if (options.notify) toast(`EP${formatEpisodeNumber(episode)} 已下载，不能重复下载`, "warn");
      return { episode, skipped: true };
    }
    const queued = watchQueuedEpisodeSet();
    if (queued.has(episode)) {
      if (options.notify) toast(`EP${formatEpisodeNumber(episode)} 已在下载队列中`, "warn");
      return { episode, skipped: true };
    }
    const detail = state.detail || {};
    const local = detail.local || {};
    const downloadName = local.bangumi_name || state.watch.name;
    let task = null;
    try {
      const payload = await api("/api/admin/kazumi/download", {
        method: "POST",
        admin: true,
        body: { rule: item.rule, name: downloadName, bangumi_id: state.watch.subjectId || detail.subjectId || undefined, title, episode, source },
      });
      task = payload && payload.task ? payload.task : null;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (message.includes("已下载完成")) {
        if (options.notify) toast(`EP${formatEpisodeNumber(episode)} 已下载，不能重复下载`, "warn");
        return { episode, skipped: true };
      }
      throw err;
    }
    queued.add(episode);
    if (task) {
      if (!(state.watch.taskIds instanceof Object)) state.watch.taskIds = {};
      state.watch.taskIds[episode] = task.id;
      state.watch.downloadTasks = [...(Array.isArray(state.watch.downloadTasks) ? state.watch.downloadTasks : []), task];
      startWatchDownloadPolling();
    }
    markWatchEpisodeQueued(roadIndex, episodeIndex);
    if (options.notify) {
      toast(`已加入下载：${state.watch.name} EP${formatEpisodeNumber(episode)}（${item.rule}）`, "good");
      showNotice("开始下载", `${downloadName} EP${formatEpisodeNumber(episode)} 已加入下载队列（${item.rule}），进度会实时显示。`, "good", { action: "go-files-tasks", label: "查看下载" });
    }
    return { episode, skipped: false };
  }

  function ensureDownloadPickerDialog() {
    if (downloadPickerDialog) return downloadPickerDialog;
    const dialog = document.createElement("dialog");
    dialog.className = "dialog";
    dialog.innerHTML = `
      <div class="dialog-card" style="max-width:600px;max-height:86vh;overflow:auto">
        <button class="modal-close" type="button" data-action="download-picker-cancel" aria-label="关闭">×</button>
        <h2>选择下载集数</h2>
        <p class="muted small" id="download-picker-desc"></p>
        <div class="download-picker-tools">
          <label><input type="checkbox" id="download-picker-all" /> 全选</label>
          <span class="muted small" id="download-picker-count"></span>
        </div>
        <div class="ep-list" id="download-picker-list"></div>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" data-action="download-picker-cancel">取消</button>
          <button class="btn primary" type="button" data-action="download-picker-confirm">下载</button>
        </div>
      </div>`;
    document.body.append(dialog);
    downloadPickerDialog = dialog;
    return dialog;
  }

  function updateDownloadPickerCount() {
    const dialog = downloadPickerDialog;
    if (!dialog) return;
    const checks = $$(".dl-pick-check", dialog);
    const usable = checks.filter((box) => !box.disabled);
    const checked = usable.filter((box) => box.checked);
    const count = dialog.querySelector("#download-picker-count");
    if (count) count.textContent = `已选 ${checked.length} / ${usable.length} 集`;
    const all = dialog.querySelector("#download-picker-all");
    if (all) {
      all.checked = usable.length > 0 && checked.length === usable.length;
      all.indeterminate = checked.length > 0 && checked.length < usable.length;
      all.disabled = usable.length === 0;
    }
  }

  function renderDownloadPicker() {
    const dialog = ensureDownloadPickerDialog();
    const roadIndex = Number(state.downloadPicker.roadIndex) || 0;
    const road = (state.watch.roads || [])[roadIndex] || {};
    const { rows } = onlineEpisodeRows({
      kind: "online",
      roads: state.watch.roads || [],
      roadIndex,
      episode: 0,
      subjectId: currentWatchSubjectId(),
    });
    const desc = dialog.querySelector("#download-picker-desc");
    const sourceRule = (state.watch && state.watch.selected && state.watch.selected.rule) || "";
    if (desc) desc.textContent = `${sourceRule ? `来源 ${sourceRule} · ` : ""}${road.name || `线路 ${roadIndex + 1}`} · 共 ${rows.length} 集；已下载和已在队列中的剧集不可重复选择。`;
    const list = dialog.querySelector("#download-picker-list");
    if (!list) return;
    list.innerHTML = rows.length ? rows.map(({ number, index }) => {
      if (index < 0) {
        return `<label class="dl-pick-row is-missing">
          <input type="checkbox" class="dl-pick-check" disabled />
          <span class="grow">第 ${esc(formatEpisodeNumber(number))} 集</span>
          <span class="badge muted dl-pick-status">未收录</span>
        </label>`;
      }
      const info = watchRowInfo(number);
      const label = `第 ${esc(formatEpisodeNumber(number))} 集`;
      const percent = info.running ? watchTaskPercent(info.task) : 0;
      const statusText = info.downloaded ? "✓ 已下载"
        : info.running ? (percent > 0 ? `下载中 ${percent}%` : "下载中")
          : info.queued ? "已加入下载"
            : info.failed ? "下载失败，可重试"
              : "未下载";
      const statusClass = info.downloaded ? "badge downloaded-badge"
        : info.running ? "badge warn"
          : info.queued ? "badge muted"
            : info.failed ? "badge bad"
              : "badge muted";
      return `<label class="dl-pick-row ${info.downloaded ? "is-downloaded" : ""} ${info.queued || info.running ? "is-queued" : ""}">
        <input type="checkbox" class="dl-pick-check" data-index="${index}" ${info.downloaded || info.running || info.queued ? "disabled" : ""} />
        <span class="grow">${label}</span>
        <span class="${statusClass} dl-pick-status">${esc(statusText)}</span>
      </label>`;
    }).join("") : emptyState("◌", "该线路没有剧集");
    const all = dialog.querySelector("#download-picker-all");
    if (all) {
      all.onchange = () => {
        $$(".dl-pick-check", dialog).forEach((box) => {
          if (!box.disabled) box.checked = all.checked;
        });
        updateDownloadPickerCount();
      };
    }
    $$(".dl-pick-check", dialog).forEach((box) => {
      box.onchange = updateDownloadPickerCount;
    });
    updateDownloadPickerCount();
  }

  function updateDownloadPickerProgress() {
    const dialog = downloadPickerDialog;
    if (!dialog || !dialog.open) return;
    const roadIndex = Number(state.downloadPicker.roadIndex) || 0;
    const road = (state.watch.roads || [])[roadIndex];
    if (!road || !Array.isArray(road.urls)) return;
    $$(".dl-pick-row", dialog).forEach((row) => {
      const box = row.querySelector(".dl-pick-check");
      const status = row.querySelector(".dl-pick-status");
      if (!box || !status) return;
      const index = Number(box.dataset.index);
      if (!Number.isInteger(index) || index < 0) return;
      const info = watchRowInfo(watchEpisodeNumber(road, index));
      const percent = info.running ? watchTaskPercent(info.task) : 0;
      row.classList.toggle("is-downloaded", !!info.downloaded);
      row.classList.toggle("is-queued", !!info.queued || !!info.running);
      box.disabled = !!(info.downloaded || info.running || info.queued);
      if (box.disabled) box.checked = false;
      if (info.downloaded) {
        status.className = "badge downloaded-badge dl-pick-status";
        status.textContent = "✓ 已下载";
      } else if (info.running) {
        status.className = "badge warn dl-pick-status";
        status.textContent = percent > 0 ? `下载中 ${percent}%` : "下载中";
      } else if (info.queued) {
        status.className = "badge muted dl-pick-status";
        status.textContent = "已加入下载";
      } else if (info.failed) {
        status.className = "badge bad dl-pick-status";
        status.textContent = "下载失败，可重试";
      } else {
        status.className = "badge muted dl-pick-status";
        status.textContent = "未下载";
      }
    });
    updateDownloadPickerCount();
  }

  function openDownloadPicker(roadIndex) {
    state.downloadPicker = { roadIndex: Number(roadIndex) || 0 };
    renderDownloadPicker();
    openDialog(ensureDownloadPickerDialog());
  }

  async function confirmDownloadPicker() {
    const dialog = downloadPickerDialog;
    if (!dialog) return;
    const indexes = $$(".dl-pick-check", dialog)
      .filter((box) => box.checked && !box.disabled)
      .map((box) => Number(box.dataset.index))
      .filter((index) => Number.isInteger(index) && index >= 0);
    if (!indexes.length) {
      toast("请先选择要下载的集数", "warn");
      return;
    }
    const roadIndex = Number(state.downloadPicker.roadIndex) || 0;
    closeDialog(dialog);
    await downloadPlayerEpisodeIndexes(roadIndex, indexes);
  }

  async function downloadPlayerEpisodeIndexes(roadIndex, indexes) {
    const road = (state.watch.roads || [])[roadIndex];
    if (!road) throw new Error("线路不存在");
    const downloadedEpisodes = downloadedWatchEpisodeSet();
    const queuedEpisodes = watchQueuedEpisodeSet();
    const available = [];
    let skipped = 0;
    for (const index of indexes) {
      const episode = watchEpisodeNumber(road, index);
      if (downloadedEpisodes.has(episode) || queuedEpisodes.has(episode)) skipped += 1;
      else available.push(index);
    }
    if (!available.length) {
      toast("所选剧集已经下载或已在下载队列中", "warn");
      return;
    }
    showLoading(`正在加入 ${available.length} 个下载任务…`);
    let ok = 0;
    let failed = 0;
    try {
      for (const index of available) {
        try {
          const result = await queueWatchDownload(roadIndex, index, { notify: false });
          if (result && result.skipped) skipped += 1;
          else ok += 1;
        } catch (_) {
          failed += 1;
        }
      }
    } finally {
      hideLoading();
    }
    refreshPlayerEpisodePanel();
    const parts = [`已加入 ${ok} 个下载任务`];
    if (skipped) parts.push(`跳过 ${skipped} 个已下载/已在队列中的剧集`);
    if (failed) parts.push(`${failed} 个失败`);
    const message = parts.join("，");
    showNotice(failed ? "批量下载部分完成" : "批量下载已加入队列", message, failed ? "warn" : "good", { action: "go-files-tasks", label: "查看下载" });
  }

  function detailSourceNames(name) {
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    const values = [
      local.bangumi_name,
      subject.name,
      subject.name_cn,
      name,
      local.display_name,
      local.name,
      ...(Array.isArray(subject.aliases) ? subject.aliases : []),
      ...(Array.isArray(local.aliases) ? local.aliases : []),
      ...(Array.isArray(local.custom_aliases) ? local.custom_aliases : []),
    ];
    const seen = new Set();
    const out = [];
    for (const value of values) {
      const text = String(value == null ? "" : value).trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push(text);
    }
    return out;
  }

  function ensureSourceDownloadDialog() {
    if (sourceDownloadDialog) return sourceDownloadDialog;
    const dialog = document.createElement("dialog");
    dialog.className = "dialog";
    dialog.innerHTML = `
      <div class="dialog-card" style="max-width:760px;max-height:88vh;overflow:auto">
        <button class="modal-close" type="button" data-action="source-download-close" aria-label="关闭">×</button>
        <h2>数据源下载</h2>
        <p class="muted small" id="source-download-desc"></p>
        <div class="toolbar">
          <div class="searchbox grow"><input id="source-download-keyword" type="search" placeholder="输入番剧名称或别名…" /></div>
          <button class="btn primary" type="button" data-action="source-download-search">搜索匹配</button>
        </div>
        <div class="chips" id="source-download-meta" style="margin-top:10px"></div>
        <div id="source-download-body" style="margin-top:12px"></div>
        <div class="dialog-actions" style="align-items:center">
          <button class="btn small ghost" type="button" data-action="source-pick-all">全选</button>
          <span class="muted small" id="source-download-count" style="margin-right:auto"></span>
          <button class="btn ghost" type="button" data-action="source-download-close">关闭</button>
          <button class="btn primary" type="button" data-action="source-download-selected">下载选中</button>
        </div>
      </div>`;
    dialog.addEventListener("change", (event) => {
      const box = event.target.closest(".source-pick-check");
      if (!box) return;
      const url = box.dataset.url || "";
      if (!url) return;
      if (box.checked) state.sourceDownload.selected.add(url);
      else state.sourceDownload.selected.delete(url);
      updateSourceDownloadCount();
    });
    dialog.addEventListener("input", (event) => {
      if (event.target && event.target.id === "source-download-keyword") {
        state.sourceDownload.keyword = event.target.value;
      }
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      if (!event.target || event.target.id !== "source-download-keyword") return;
      event.preventDefault();
      searchSourceDownloads();
    });
    document.body.append(dialog);
    sourceDownloadDialog = dialog;
    return dialog;
  }

  function updateSourceDownloadCount() {
    if (!sourceDownloadDialog) return;
    const usable = state.sourceDownload.items.filter((item) => !state.sourceDownload.queued.has(item.download));
    const count = usable.filter((item) => state.sourceDownload.selected.has(item.download)).length;
    const label = sourceDownloadDialog.querySelector("#source-download-count");
    if (label) label.textContent = `已选 ${count} / ${usable.length} 个种子`;
  }

  function renderSourceDownloadDialog() {
    const dialog = ensureSourceDownloadDialog();
    const stateDownload = state.sourceDownload;
    const desc = dialog.querySelector("#source-download-desc");
    if (desc) desc.textContent = `使用当前数据源「${stateDownload.sourceLabel || state.source.data_source_name || state.source.data_source || "未知"}」按番剧名称与别名搜索匹配，下载任务会交给已配置的下载器。`;
    const input = dialog.querySelector("#source-download-keyword");
    if (input && document.activeElement !== input) input.value = stateDownload.keyword || "";
    const meta = dialog.querySelector("#source-download-meta");
    if (meta) {
      const names = (stateDownload.names || []).slice(0, 5);
      meta.innerHTML = `<span class="badge muted">匹配名称 ${stateDownload.names.length} 个</span>${names.map((item) => `<span class="badge">${esc(item)}</span>`).join("")}${stateDownload.names.length > names.length ? '<span class="muted small">…</span>' : ""}`;
    }
    const body = dialog.querySelector("#source-download-body");
    if (!body) return;
    if (stateDownload.loading) {
      body.innerHTML = `<div class="empty" style="padding:26px 10px"><span class="spin"></span><div class="muted small" style="margin-top:10px">正在搜索数据源…</div></div>`;
    } else if (stateDownload.error) {
      body.innerHTML = `<div class="empty" style="padding:26px 10px"><div class="muted" style="margin-bottom:10px">${esc(stateDownload.error)}</div><button class="btn small" type="button" data-action="source-download-search">重试搜索</button></div>`;
    } else if (!stateDownload.searched) {
      body.innerHTML = `<div class="empty" style="padding:26px 10px"><div class="muted">输入名称后点击「搜索匹配」，或直接使用上方预填的番剧名称。</div></div>`;
    } else if (!stateDownload.items.length) {
      body.innerHTML = `<div class="empty" style="padding:26px 10px"><div class="big">◌</div><div class="muted">没有在当前数据源匹配到种子，可尝试修改名称后重新搜索。</div></div>`;
    } else {
      body.innerHTML = `<div class="ep-list">${stateDownload.items.map((item, index) => {
        const queued = stateDownload.queued.has(item.download);
        const checked = stateDownload.selected.has(item.download);
        const subtitle = item.subtitle_group ? `<span class="badge muted">${esc(item.subtitle_group)}</span>` : "";
        return `<div class="dl-pick-row ${queued ? "is-queued" : ""}">
          <input type="checkbox" class="source-pick-check" data-index="${index}" data-url="${esc(item.download)}" ${queued ? "disabled" : ""} ${checked ? "checked" : ""} />
          <span class="grow" style="min-width:0">
            <span style="display:block;word-break:break-word">${esc(item.title || "未命名种子")}</span>
            <span class="muted small">EP ${esc(formatEpisodeNumber(item.episode))} · ${esc(formatTime(item.time))}</span>
            ${subtitle}
          </span>
          ${queued ? '<span class="badge muted">已加入下载</span>' : `<button class="btn small" type="button" data-action="source-download-one" data-index="${index}">下载</button>`}
        </div>`;
      }).join("")}</div>`;
    }
    updateSourceDownloadCount();
  }

  function openSourceDownloadDialog(name) {
    const resolved = String(name || detailName() || "").trim();
    const names = detailSourceNames(resolved);
    const local = state.detail.local || {};
    state.sourceDownload = {
      name: local.bangumi_name || resolved,
      names,
      keyword: resolved,
      items: [],
      selected: new Set(),
      queued: new Set(),
      sourceLabel: state.source.data_source_name || state.source.data_source_label || "",
      loading: false,
      error: "",
      searched: false,
    };
    renderSourceDownloadDialog();
    const dialog = ensureSourceDownloadDialog();
    openDialog(dialog);
    searchSourceDownloads();
  }

  async function searchSourceDownloads() {
    const stateDownload = state.sourceDownload;
    const input = sourceDownloadDialog && sourceDownloadDialog.querySelector("#source-download-keyword");
    const keyword = String((input && input.value) || stateDownload.keyword || "").trim();
    stateDownload.keyword = keyword;
    stateDownload.loading = true;
    stateDownload.error = "";
    stateDownload.searched = true;
    stateDownload.items = [];
    stateDownload.selected.clear();
    renderSourceDownloadDialog();
    try {
      const payload = await api("/api/admin/source/search", {
        method: "POST",
        admin: true,
        body: { names: stateDownload.names, keyword, count: 3 },
        timeout: 45000,
      });
      if (!sourceDownloadDialog || !sourceDownloadDialog.open) return;
      stateDownload.items = Array.isArray(payload.episodes) ? payload.episodes : [];
      stateDownload.sourceLabel = payload.data_source_name || payload.data_source_label || stateDownload.sourceLabel;
      stateDownload.loading = false;
      renderSourceDownloadDialog();
    } catch (err) {
      if (!sourceDownloadDialog || !sourceDownloadDialog.open) return;
      stateDownload.loading = false;
      stateDownload.error = err && err.message ? err.message : String(err);
      renderSourceDownloadDialog();
    }
  }

  function selectAllSourceDownloads() {
    const stateDownload = state.sourceDownload;
    const usable = stateDownload.items.filter((item) => !stateDownload.queued.has(item.download));
    const allSelected = usable.length > 0 && usable.every((item) => stateDownload.selected.has(item.download));
    stateDownload.selected.clear();
    if (!allSelected) {
      for (const item of usable) stateDownload.selected.add(item.download);
    }
    renderSourceDownloadDialog();
  }

  async function downloadSourceEpisode(index, options = {}) {
    const stateDownload = state.sourceDownload;
    const item = stateDownload.items[Number(index)];
    if (!item) return false;
    if (stateDownload.queued.has(item.download)) {
      if (options.notify) toast("该种子已加入下载队列", "warn");
      return true;
    }
    try {
      await api("/api/admin/source/download", {
        method: "POST",
        admin: true,
        body: {
          name: stateDownload.name,
          title: item.title,
          episode: item.episode,
          download: item.download,
        },
      });
      stateDownload.queued.add(item.download);
      stateDownload.selected.delete(item.download);
      if (options.notify) toast(`已加入下载：${item.title || "种子"}`, "good", 4800);
      if (sourceDownloadDialog && sourceDownloadDialog.open) renderSourceDownloadDialog();
      return true;
    } catch (err) {
      if (options.notify || !options.silent) toast(err && err.message ? err.message : String(err), "bad", 6000);
      return false;
    }
  }

  async function downloadSelectedSourceEpisodes() {
    const stateDownload = state.sourceDownload;
    const targets = stateDownload.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => stateDownload.selected.has(item.download) && !stateDownload.queued.has(item.download));
    if (!targets.length) {
      toast("请先选择要下载的种子", "warn");
      return;
    }
    showLoading(`正在加入 ${targets.length} 个下载任务…`);
    let ok = 0;
    let failed = 0;
    try {
      for (const { index } of targets) {
        if (await downloadSourceEpisode(index, { silent: true })) ok += 1;
        else failed += 1;
      }
    } finally {
      hideLoading();
    }
    if (sourceDownloadDialog && sourceDownloadDialog.open) renderSourceDownloadDialog();
    const message = [`已加入 ${ok} 个下载任务`];
    if (failed) message.push(`${failed} 个失败`);
    showNotice(failed ? "批量下载部分完成" : "下载已加入队列", message.join("，") + "。", failed ? "warn" : "good");
  }

  async function downloadWatchEpisodesBatch(roadIndex, all = false) {
    const road = state.watch.roads[roadIndex];
    if (!road) throw new Error("线路不存在");
    const downloadedEpisodes = downloadedWatchEpisodeSet();
    const queuedEpisodes = watchQueuedEpisodeSet();
    let indexes = road.urls.map((_, index) => index);
    if (!all) {
      indexes = indexes.filter((index) => {
        const box = watchBody && watchBody.querySelector(`.watch-episode-check[data-road="${roadIndex}"][data-index="${index}"]`);
        return box && box.checked;
      });
    }
    if (!indexes.length) {
      toast("请先选择要下载的剧集", "warn");
      return;
    }
    const available = [];
    let skipped = 0;
    for (const index of indexes) {
      const episode = watchEpisodeNumber(road, index);
      if (downloadedEpisodes.has(episode) || queuedEpisodes.has(episode)) skipped += 1;
      else available.push(index);
    }
    if (!available.length) {
      toast("所选剧集已经下载或已在下载队列中，不会重复下载", "warn");
      return;
    }
    showLoading(`正在加入 ${available.length} 个下载任务…`);
    let ok = 0;
    let failed = 0;
    try {
      for (const index of available) {
        try {
          const result = await queueWatchDownload(roadIndex, index, { notify: false });
          if (result && result.skipped) skipped += 1;
          else ok += 1;
        } catch (_) {
          failed += 1;
        }
      }
    } finally {
      hideLoading();
    }
    const parts = [`已加入 ${ok} 个下载任务`];
    if (skipped) parts.push(`跳过 ${skipped} 个已下载/已在队列中的剧集`);
    if (failed) parts.push(`${failed} 个失败`);
    const msg = parts.join("，");
    showNotice(failed ? "批量下载部分完成" : "批量下载已加入队列", msg, failed ? "warn" : "good", { action: "go-files-tasks", label: "查看下载" });
    toast(msg, failed ? "warn" : "good");
  }

  function aliasOwnerName() {
    const local = state.detail.local || {};
    return local.bangumi_name || state.detail.name || state.watch.name;
  }

  async function addCustomAlias() {
    const input = document.getElementById("alias-input");
    const alias = (input && input.value || "").trim();
    if (!alias) throw new Error("请输入别名");
    const name = aliasOwnerName();
    await api("/api/admin/bangumi/alias", { method: "POST", body: { name, alias }, admin: true });
    const local = state.detail.local || {};
    local.custom_aliases = Array.from(new Set([...(local.custom_aliases || []), alias]));
    local.aliases = Array.from(new Set([...(local.aliases || []), alias]));
    state.detail.local = local;
    toast(`已添加别名：${alias}`, "good");
    await startWatchingOnline(alias);
  }

  async function removeCustomAlias(alias) {
    if (!alias) return;
    const name = aliasOwnerName();
    await api(`/api/admin/bangumi/alias?name=${encodeURIComponent(name)}&alias=${encodeURIComponent(alias)}`, { method: "DELETE", admin: true });
    const local = state.detail.local || {};
    local.custom_aliases = (local.custom_aliases || []).filter((value) => value !== alias);
    local.aliases = (local.aliases || []).filter((value) => value !== alias);
    state.detail.local = local;
    toast("别名已删除", "good");
    if (state.watch.name) await startWatchingOnline(state.watch.name);
    else renderWatch();
  }

  async function addKazumiSubject(id, target = null) {
    const subjectId = Number(id) || Number(state.detail.subjectId) || 0;
    if (!subjectId) throw new Error("缺少 Bangumi 条目 ID");
    const subject = state.detail.subject || {};
    const local = state.detail.local || {};
    const names = [subject.name_cn, subject.name, local.display_name, local.bangumi_name, local.name, state.detail.name]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter((value, index, list) => list.indexOf(value) === index);
    const localName = names[0] || "";
    if (!localName) throw new Error("番剧信息还在加载，请稍后重试");
    if (target) {
      target.disabled = true;
      target.textContent = "添加中…";
    }
    try {
      // Adding a subscription only writes local data. The backend queues the
      // optional Bangumi collection write in the background, so this returns
      // immediately instead of waiting for the network.
      const payload = await api("/api/admin/bangumi/collection", {
        method: "POST",
        body: {
          subject_id: subjectId,
          type: 3,
          name: localName,
          cover: detailCover(),
          update_day: local.update_day || "",
          air_date: subject.date || local.date || "",
          display_name: subject.name_cn || local.display_name || "",
          aliases: names.slice(1),
        },
        admin: true,
      });
      const finalName = payload.local_name || localName;
      state.detail.collectionType = 3;
      state.detail.collectionLoaded = true;
      state.detail.subscribed = true;
      state.detail.local = {
        ...(local || {}),
        bangumi_name: finalName,
        name: (local && local.name) || finalName,
        display_name: (local && local.display_name) || subject.name_cn || "",
        update_day: (local && local.update_day) || "",
        cover: (local && local.cover) || detailCover(),
        collection_type: 3,
      };
      clearedCollections.delete(subjectId);
      detailMemory.delete(subjectId);
      const subscriptions = state.subscriptions || (state.subscriptions = []);
      const item = {
        id: finalName,
        subject_id: subjectId,
        bangumi_name: finalName,
        name: finalName,
        display_name: state.detail.local.display_name,
        update_day: state.detail.local.update_day,
        cover: state.detail.local.cover,
        collection_type: 3,
        status: 1,
        episode: 0,
        downloaded_count: 0,
      };
      const existing = subscriptions.find((entry) =>
        Number(entry.subject_id) === subjectId || entry.bangumi_name === finalName);
      if (existing) Object.assign(existing, item);
      else subscriptions.unshift(item);
      renderDetail();
      if (state.route === "subscriptions") renderSubscriptionList();
      else if (state.route === "timeline") renderTimelineContent();
      // Rebuild the cached index in the background so a later refresh sees the
      // new subscription even if the 10s index cache is still warm.
      api("/api/index/index?refresh=1").then((next) => {
        if (!Array.isArray(next.data)) return;
        state.subscriptions = next.data;
        if (state.route === "subscriptions") renderSubscriptionList();
      }).catch(() => {});
      if (payload.add_error) toast(`已加入追番，但同步本地信息失败：${payload.add_error}`, "warn", 6000);
      else toast("已添加订阅", "good");
    } finally {
      if (target && target.isConnected) {
        target.disabled = false;
        target.textContent = "添加订阅";
      }
    }
  }

  // ---------- kazumi ----------
  function modeOptions(options, current) {
    return (options || []).map((item) => `<option value="${esc(item.value)}" ${item.value === current ? "selected" : ""}>${esc(item.label)}</option>`).join("");
  }

  function installedRulesTemplate(rules) {
    if (!rules.length) return emptyState("K", "还没有安装规则，请到「规则仓库」安装");
    return `<div class="panel"><div class="panel-head"><h2>已安装规则</h2><span class="badge muted">${rules.length}</span><div class="spacer"></div><button class="btn small" data-action="kazumi-update">更新全部</button></div>
      <div class="list">${rules.map((rule) => `
        <div class="row">
          <div class="grow">
            <div class="title">${esc(rule.name)} <span class="badge muted">${esc(rule.version || "-")}</span></div>
            <div class="sub">${esc(rule.api || "")} · ${rule.antiCrawlerEnabled ? "反爬" : "普通"} · ${esc(formatTime(rule.updated_at))}</div>
          </div>
          <div class="actions">
            <button class="btn small" data-action="kazumi-update" data-name="${esc(rule.name)}">更新</button>
            <button class="btn small" data-action="kazumi-rule-file" data-name="${esc(rule.name)}">文件</button>
            <button class="btn small danger" data-action="kazumi-remove" data-name="${esc(rule.name)}">删除</button>
          </div>
        </div>`).join("")}</div></div>`;
  }

  function catalogTemplate(items) {
    if (!items.length) return emptyState("⌕", "仓库中没有匹配的规则");
    return `<div class="panel"><div class="panel-head"><h2>规则仓库</h2><div class="spacer"></div><span class="muted small">${esc((state.files.settings && state.files.settings.rule_repository) || "")}</span></div>
      <div class="searchbox" style="margin-bottom:12px"><input id="catalog-filter" type="search" placeholder="搜索规则名称或作者…" /></div>
      <div class="list" id="catalog-list">${items.map((item) => `
        <div class="row">
          <div class="grow"><div class="title">${esc(item.name)} <span class="badge muted">${esc(item.version || "-")}</span></div><div class="sub">${esc(item.author || "KazumiRules")} · ${item.installed ? "已安装 " + esc(item.installed_version || "") : "未安装"}</div></div>
          <div class="actions">${item.installed ? '<span class="badge good">已安装</span>' : `<button class="btn small primary" data-action="kazumi-install" data-name="${esc(item.name)}">安装</button>`}</div>
        </div>`).join("")}</div></div>`;
  }

  function downloadSettingsTemplate(settings) {
    const value = settings || {};
    const episodes = Number(value.download_parallel_episodes) || 3;
    const segments = Number(value.download_parallel_segments) || 4;
    return `<div class="panel"><div class="panel-head"><h2>下载设置</h2><span class="badge muted">参考 Kazumi</span></div>
      <p class="muted small">调整同时下载的集数与分片数；修改只影响之后开始的任务。</p>
      <div class="grid form-grid">
        <label class="field"><span>同时下载集数：<b id="download-episodes-value">${episodes} 集</b></span>
          <input id="download-parallel-episodes" type="range" min="1" max="5" step="1" value="${episodes}" />
          <span class="muted small">并行下载的剧集数量（1–5）</span>
        </label>
        <label class="field"><span>分片并发数：<b id="download-segments-value">${segments} 个</b></span>
          <input id="download-parallel-segments" type="range" min="1" max="10" step="1" value="${segments}" />
          <span class="muted small">每集同时下载的分片数量（1–10）</span>
        </label>
      </div>
      <div class="divider"></div>
      <div class="chips">
        <label class="chip"><input id="download-danmaku" type="checkbox" ${value.download_danmaku !== false ? "checked" : ""} /> 缓存弹幕</label>
      </div>
      <p class="muted small">开启后，视频下载完成时会同时缓存本集弹幕到同目录的 <span class="mono">&lt;集数&gt;.danmaku.json</span>，离线播放也能显示弹幕；弹幕获取失败不会影响视频下载。</p>
      <div class="dialog-actions" style="justify-content:flex-start;margin-top:14px">
        <button class="btn primary" data-action="kazumi-save-download-settings">保存设置</button>
        <span class="muted small">并发较高可能触发站点限速。</span>
      </div></div>`;
  }

  function bindDownloadSettings() {
    const bind = (id, labelId, suffix) => {
      const input = document.getElementById(id);
      const label = document.getElementById(labelId);
      if (!input || !label) return;
      const update = () => { label.textContent = `${input.value} ${suffix}`; };
      input.addEventListener("input", update);
      update();
    };
    bind("download-parallel-episodes", "download-episodes-value", "集");
    bind("download-parallel-segments", "download-segments-value", "个");
  }

  function networkSettingsTemplate(settings) {
    const value = settings || {};
    const mirrors = bangumiMirrorRows(state.mirrors, state.activeMirror);
    return `<div class="panel"><div class="panel-head"><h2>网络加速</h2></div>
      <div class="grid form-grid">
        <label class="field"><span>番剧条目</span><select id="setting-bangumi">${modeOptions(value.bangumi_modes, value.bangumi_acceleration)}</select></label>
        <label class="field"><span>规则仓库镜像</span><select id="setting-rules">${modeOptions(value.rules_modes, value.rules_mirror)}</select></label>
        <label class="field"><span>图片加速</span><select id="setting-image">${modeOptions(value.image_modes, value.image_acceleration)}</select></label>
        <label class="field"><span>自定义规则仓库</span><input id="setting-repo" type="text" value="${esc(value.rule_repository || "")}" placeholder="https://raw.githubusercontent.com/..." /></label>
      </div>
      <div class="divider"></div>
      <div class="panel-head"><h3>Bangumi 镜像</h3><span class="badge muted">可添加多个</span></div>
      <p class="muted small">搜索、吐槽和详情接口都会并发尝试这些地址；留空使用默认镜像。</p>
      <div class="list">${mirrors}</div>
      <div class="toolbar" style="margin-top:12px">
        <div class="searchbox grow"><input id="bangumi-mirror-new" type="text" placeholder="https://next.bangumi.lat" /></div>
        <button class="btn" data-action="add-bangumi-mirror">添加</button>
        <button class="btn" data-action="use-bangumi-origin">原地址</button>
      </div>
      <p class="muted small" id="mirror-result" style="margin-bottom:0"></p>
      <div class="dialog-actions" style="justify-content:flex-start;margin-top:14px">
        <button class="btn primary" data-action="kazumi-save-settings">保存设置</button>
      </div></div>`;
  }

  function bindCatalogFilter() {
    const filter = document.getElementById("catalog-filter");
    if (!filter) return;
    filter.addEventListener("input", () => {
      const keyword = filter.value.toLowerCase().trim();
      const items = state.files.catalog.filter((item) => !keyword || item.name.toLowerCase().includes(keyword) || String(item.author || "").toLowerCase().includes(keyword));
      const list = document.getElementById("catalog-list");
      if (list) list.innerHTML = items.map((item) => `
        <div class="row">
          <div class="grow"><div class="title">${esc(item.name)} <span class="badge muted">${esc(item.version || "-")}</span></div><div class="sub">${esc(item.author || "KazumiRules")} · ${item.installed ? "已安装 " + esc(item.installed_version || "") : "未安装"}</div></div>
          <div class="actions">${item.installed ? '<span class="badge good">已安装</span>' : `<button class="btn small primary" data-action="kazumi-install" data-name="${esc(item.name)}">安装</button>`}</div>
        </div>`).join("");
    });
  }

  async function loadRuleCatalog() {
    const payload = await api("/api/admin/kazumi/catalog", { admin: true });
    state.files.catalog = payload.rules || [];
    state.files.catalogLoaded = true;
  }

  async function refreshFiles(tab) {
    await loadFiles();
    if (tab === "catalog") await loadRuleCatalog();
    renderFilesContent(true);
  }

  async function installRule(name) {
    await api("/api/admin/kazumi/rules", { method: "POST", body: { names: [name] }, admin: true });
    toast(`已安装 ${name}`, "good");
    await refreshFiles(state.files.tab);
  }

  async function removeRule(name) {
    if (!confirm(`删除规则 ${name}？`)) return;
    await api(`/api/admin/kazumi/rules/${encodeURIComponent(name)}`, { method: "DELETE", admin: true });
    toast("规则已删除", "good");
    await refreshFiles(state.files.tab);
  }

  async function updateRules(name) {
    await api("/api/admin/kazumi/rules/update", { method: "POST", body: name ? { names: [name] } : {}, admin: true });
    toast("规则已更新", "good");
    await refreshFiles(state.files.tab);
  }

  async function saveKazumiSettings() {
    const body = {
      bangumi_acceleration: document.getElementById("setting-bangumi").value,
      rules_mirror: document.getElementById("setting-rules").value,
      image_acceleration: document.getElementById("setting-image").value,
      bangumi_mirrors: state.mirrors,
      rule_repository: document.getElementById("setting-repo").value.trim(),
    };
    await api("/api/admin/kazumi/settings", { method: "PATCH", body, admin: true });
    toast("网络设置已保存", "good");
    await refreshFiles("network");
  }

  async function saveKazumiDownloadSettings() {
    const episodes = Number(document.getElementById("download-parallel-episodes").value) || 3;
    const segments = Number(document.getElementById("download-parallel-segments").value) || 4;
    const danmaku = !!document.getElementById("download-danmaku").checked;
    await api("/api/admin/kazumi/settings", {
      method: "PATCH",
      body: {
        download_parallel_episodes: episodes,
        download_parallel_segments: segments,
        download_danmaku: danmaku,
      },
      admin: true,
    });
    toast("下载设置已保存", "good");
    await refreshFiles("download");
  }

  function episodeFromName(name, fallback) {
    const match = String(name || "").match(/(\d+(?:\.\d+)?)/);
    if (!match) return fallback;
    const value = Number(match[1]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
  }

  // Episode numbers are displayed as two-digit labels ("01", "02", …) so a
  // file named "01.mp4" and a source titled "第02集" render the same way.
  function formatEpisodeNumber(value) {
    const text = String(value == null ? "" : value).trim();
    if (!/^\d+(?:\.\d+)?$/.test(text)) return text;
    const [whole, fraction] = text.split(".");
    return `${whole.padStart(2, "0")}${fraction ? `.${fraction}` : ""}`;
  }

  // ---------- files ----------
  // Re-rendering the Files page must not move the reader. Capture the scroll
  // offset before swapping markup and put it back once layout is settled.
  function captureScrollPosition() {
    return {
      windowY: window.scrollY || document.documentElement.scrollTop || 0,
      viewY: view.scrollTop || 0,
    };
  }

  function restoreScrollPosition(snapshot) {
    if (!snapshot) return;
    if (snapshot.viewY) view.scrollTop = snapshot.viewY;
    if (snapshot.windowY) window.scrollTo(0, snapshot.windowY);
  }

  function withPreservedScroll(snapshot) {
    restoreScrollPosition(snapshot);
    requestAnimationFrame(() => restoreScrollPosition(snapshot));
  }

  async function loadFiles() {
    const [downloads, files, rules, settings] = await Promise.all([
      api("/api/admin/kazumi/downloads", { admin: true }),
      api("/api/admin/kazumi/files", { admin: true }),
      api("/api/admin/kazumi/rules", { admin: true }),
      api("/api/admin/kazumi/settings", { admin: true }),
    ]);
    state.files.tasks = downloads.tasks || [];
    state.files.files = files.files || [];
    state.files.rules = rules.rules || [];
    state.files.settings = settings || {};
    state.files.loaded = true;
    state.mirrors = [...((settings || {}).bangumi_mirrors || [])];
    state.activeMirror = (settings || {}).bangumi_mirror || state.mirrors[0] || "";
  }

  function activeDownloadTasks(tasks) {
    return (Array.isArray(tasks) ? tasks : []).filter((task) => Number(task.status) !== 2);
  }

  function filesTabsHTML() {
    const { tab, tasks, files, rules } = state.files;
    return `
      <div class="chips settings-files-tabs">
        <button class="chip ${tab === "tasks" ? "active" : ""}" data-action="files-tab" data-tab="tasks">下载任务 <span class="badge muted">${activeDownloadTasks(tasks).length}</span></button>
        <button class="chip ${tab === "download" ? "active" : ""}" data-action="files-tab" data-tab="download">下载设置</button>
        <button class="chip ${tab === "files" ? "active" : ""}" data-action="files-tab" data-tab="files">媒体文件 <span class="badge muted">${files.length}</span></button>
        <button class="chip ${tab === "installed" ? "active" : ""}" data-action="files-tab" data-tab="installed">已安装规则 <span class="badge muted">${rules.length}</span></button>
        <button class="chip ${tab === "catalog" ? "active" : ""}" data-action="files-tab" data-tab="catalog">规则仓库</button>
        <button class="chip ${tab === "network" ? "active" : ""}" data-action="files-tab" data-tab="network">网络设置</button>
        <button class="chip ${tab === "rules" ? "active" : ""}" data-action="files-tab" data-tab="rules">规则文件</button>
      </div>`;
  }

  function filesBodyHTML() {
    const { tab, tasks, files, rules, catalog, settings } = state.files;
    return tab === "tasks" ? tasksTemplate(tasks)
      : tab === "download" ? downloadSettingsTemplate(settings)
      : tab === "files" ? filesTemplate(files)
      : tab === "installed" ? installedRulesTemplate(rules)
      : tab === "catalog" ? catalogTemplate(catalog)
      : tab === "network" ? networkSettingsTemplate(settings)
      : rulesTemplate(rules);
  }

  function renderFilesContent(preserveScroll = false, snapshot = null) {
    const host = document.getElementById("settings-files-body");
    if (!host) return;
    const { tab } = state.files;
    const scroll = preserveScroll ? (snapshot || captureScrollPosition()) : null;
    host.innerHTML = `${filesTabsHTML()}<div id="files-body">${filesBodyHTML()}</div>`;
    if (tab === "catalog") bindCatalogFilter();
    if (tab === "tasks") bindTaskGroups();
    if (tab === "download") bindDownloadSettings();
    if (scroll) withPreservedScroll(scroll);
  }

  function statusBadge(status) {
    switch (Number(status)) {
      case 1: return '<span class="badge warn"><span class="spin" style="width:10px;height:10px"></span> 下载中</span>';
      case 2: return '<span class="badge good">已完成</span>';
      case 3: return '<span class="badge bad">失败</span>';
      case 4: return '<span class="badge muted">已取消</span>';
      default: return '<span class="badge muted">等待中</span>';
    }
  }

  function taskStatusPriority(status) {
    const value = Number(status);
    if (value === 1 || value === 0) return 0;
    if (value === 3) return 1;
    if (value === 2) return 2;
    return 3;
  }

  function groupedTasks(tasks) {
    const groups = new Map();
    for (const task of tasks) {
      const key = task.name || task.display_name || "未知番剧";
      const title = task.display_name || task.name || "未知番剧";
      let group = groups.get(key);
      if (!group) {
        group = { key, title, cover: "", tasks: [], running: 0, queued: 0, done: 0, failed: 0, canceled: 0, size: 0, modified: 0 };
        groups.set(key, group);
      }
      if (!group.cover && task.cover) group.cover = task.cover;
      group.tasks.push(task);
      group.size += Number(task.size) || 0;
      group.modified = Math.max(group.modified, Number(task.updated_time) || 0);
      const status = Number(task.status);
      if (status === 1) group.running++;
      else if (status === 2) group.done++;
      else if (status === 3) group.failed++;
      else if (status === 4) group.canceled++;
      else group.queued++;
    }
    const out = Array.from(groups.values());
    for (const group of out) {
      group.active = group.running + group.queued + group.failed > 0;
      group.tasks.sort((a, b) => taskStatusPriority(a.status) - taskStatusPriority(b.status) || (Number(b.episode) || 0) - (Number(a.episode) || 0));
      group.latest = group.tasks.reduce((best, task) => ((Number(task.episode) || 0) >= (Number(best.episode) || 0) ? task : best), group.tasks[0]);
    }
    out.sort((a, b) => Number(b.active) - Number(a.active) || b.modified - a.modified || a.title.localeCompare(b.title));
    return out;
  }

  function bindTaskGroups() {
    $$("#files-body details.task-group").forEach((element) => {
      element.addEventListener("toggle", () => {
        state.files.taskGroupOpen[element.dataset.group] = element.open;
      });
    });
  }

  function tasksTemplate(tasks) {
    tasks = activeDownloadTasks(tasks);
    if (!tasks.length) return emptyState("⇣", "还没有正在进行的下载任务");
    const groups = groupedTasks(tasks);
    const counts = tasks.reduce((acc, task) => {
      const status = Number(task.status);
      if (status === 1) acc.running++;
      else if (status === 2) acc.done++;
      else if (status === 3) acc.failed++;
      else if (status === 4) acc.canceled++;
      else acc.queued++;
      return acc;
    }, { running: 0, queued: 0, done: 0, failed: 0, canceled: 0 });
    const failedCount = counts.failed;
    const actions = failedCount ? `
      <div class="toolbar" style="margin-bottom:12px">
        <button class="btn small" data-action="retry-failed-tasks">一键重试失败 (${failedCount})</button>
        <button class="btn small danger" data-action="delete-failed-tasks">一键删除失败 (${failedCount})</button>
      </div>` : "";
    const stats = `<div class="task-stats">
      ${counts.running ? `<span class="badge warn"><span class="spin" style="width:10px;height:10px"></span> 下载中 ${counts.running}</span>` : ""}
      ${counts.queued ? `<span class="badge muted">等待中 ${counts.queued}</span>` : ""}
      ${counts.done ? `<span class="badge good">已完成 ${counts.done}</span>` : ""}
      ${counts.failed ? `<span class="badge bad">失败 ${counts.failed}</span>` : ""}
      ${counts.canceled ? `<span class="badge muted">已取消 ${counts.canceled}</span>` : ""}
    </div>`;
    return `<div class="panel">${stats}${actions}<div class="task-groups">${groups.map((group) => {
      const cover = coverURL(group.cover);
      const open = typeof state.files.taskGroupOpen[group.key] === "boolean" ? state.files.taskGroupOpen[group.key] : group.active;
      return `
      <details class="task-group" data-group="${esc(group.key)}" ${open ? "open" : ""}>
        <summary class="task-group-head">
          ${cover ? `<img class="file-cover" loading="lazy" src="${esc(cover)}" alt="" referrerpolicy="no-referrer" onerror="this.style.display='none'" />` : `<div class="file-cover file-cover-fallback">${esc(String(group.title).slice(0, 1) || "⇣")}</div>`}
          <div class="grow">
            <div class="title">${esc(group.title)} <span class="badge muted">${group.tasks.length} 集</span></div>
            <div class="sub">${[
              group.running ? `下载中 ${group.running}` : "",
              group.queued ? `等待 ${group.queued}` : "",
              group.done ? `完成 ${group.done}` : "",
              group.failed ? `失败 ${group.failed}` : "",
              formatSize(group.size),
              formatTime(group.modified),
            ].filter(Boolean).join(" · ")}</div>
          </div>
          <span class="media-chevron" aria-hidden="true">▾</span>
        </summary>
        <div class="list task-episodes">${group.tasks.map((task) => {
      const running = Number(task.status) === 1 || Number(task.status) === 0;
      const speed = Number(task.speed) || 0;
      const size = Number(task.size) || 0;
      const total = Number(task.total_size) || 0;
      const episode = Number(task.episode) || 0;
      const episodeLabel = episode ? formatEpisodeNumber(episode) : "";
      const rawTitle = episodeExtraTitle(task.title || task.name, episodeLabel);
      const reportedPercent = Number(task.progress) || 0;
      const percent = running
        ? (reportedPercent > 0 ? Math.min(99, Math.max(1, reportedPercent)) : (total > 0 && size > 0 ? Math.min(99, Math.max(1, Math.floor(size * 100 / total))) : 0))
        : 0;
      const progress = running ? `
        <div style="margin-top:8px">
          <div class="chips" style="gap:6px;margin-bottom:6px">
            <span class="badge warn">${Number(task.status) === 1 ? "下载中" : "等待中"}</span>
            <span class="badge muted">已下载 ${formatSize(size)}${total > 0 ? ` / 约 ${formatSize(total)}` : ""}</span>
            ${speed > 0 ? `<span class="badge good">${formatSize(speed)}/s</span>` : `<span class="badge muted">正在连接/解析…</span>`}
            ${percent > 0 ? `<span class="badge muted">${percent}%</span>` : ""}
          </div>
          ${percent > 0 ? `<div class="progress"><i style="width:${percent}%"></i></div>` : `<div class="progress"><i class="indeterminate"></i></div>`}
        </div>` : "";
      return `
          <div class="row task-row" style="align-items:flex-start">
            <span class="badge ${Number(task.status) === 3 ? "bad" : episode ? "muted" : "muted"}">${episodeLabel ? `EP ${episodeLabel}` : "EP ?"}</span>
            <div class="grow">
              <div class="title">${esc(episodeLabel || rawTitle)}</div>
              <div class="sub">${episodeLabel && rawTitle ? `${esc(rawTitle)} · ` : ""}${esc(task.rule || "-")}${!running ? ` · 已下载 ${formatSize(size)}` : ""}${speed > 0 && !running ? ` · ${formatSize(speed)}/s` : ""} · ${esc(formatTime(task.updated_time))}</div>
              ${progress}
              ${task.error ? `<div class="sub" style="color:var(--bad);margin-top:6px" title="${esc(task.error)}">${esc(task.error)}</div>` : ""}
            </div>
            <div class="actions">
              ${statusBadge(task.status)}
              ${task.path && Number(task.status) === 2 ? `<button class="btn small" data-action="play-file" data-path="${esc(task.path)}" data-episode="${esc(episodeLabel)}" data-name="${esc(group.title)}${episodeLabel ? ` EP${esc(episodeLabel)}` : ""}">播放</button>` : ""}
              ${Number(task.status) <= 1
          ? `<button class="btn small danger" data-action="cancel-task" data-id="${task.id}">取消</button>`
          : `<button class="btn small" data-action="retry-task" data-id="${task.id}">重试</button><button class="btn small danger" data-action="delete-task" data-id="${task.id}">删除</button>`}
            </div>
          </div>`;
    }).join("")}</div>
      </details>`;
    }).join("")}</div></div>`;
  }

  function groupedMediaFiles(files) {
    const groups = new Map();
    for (const file of files) {
      const folder = String(file.path || "").split("/")[0] || "";
      const key = file.bangumi_name || file.display_name || folder || file.name || "未命名";
      const title = file.display_name || file.bangumi_name || folder || file.name || "未命名";
      let group = groups.get(key);
      if (!group) {
        group = { key, title, cover: "", displayName: file.display_name || title, subjectId: 0, files: [] };
        groups.set(key, group);
      }
      if (!group.cover && file.cover) group.cover = file.cover;
      if (!group.subjectId && Number(file.bangumi_id) > 0) group.subjectId = Number(file.bangumi_id);
      if (file.display_name) group.displayName = file.display_name;
      group.files.push(file);
    }
    const out = Array.from(groups.values());
    for (const group of out) {
      group.files.sort((a, b) => mediaFileEpisode(a) - mediaFileEpisode(b) || String(a.name).localeCompare(String(b.name)));
      group.totalSize = group.files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
      group.modified = group.files.reduce((max, file) => Math.max(max, Number(file.modified) || 0), 0);
      group.latest = group.files.reduce((best, file) => (mediaFileEpisode(file) >= mediaFileEpisode(best) ? file : best), group.files[0]);
    }
    out.sort((a, b) => b.modified - a.modified || a.title.localeCompare(b.title));
    return out;
  }

  function normalizeKazumiFilePath(value) {
    return String(value || "").trim().replace(/^\/+/, "").replace(/^kazumi-files\//i, "");
  }

  function mediaFileEpisode(file) {
    const episode = Number(file && file.episode) || 0;
    if (episode > 0) return Math.floor(episode);
    return episodeFromName((file && (file.title || file.name)) || "", 0);
  }

  // Hide the original title when it only repeats the episode number, so
  // "第02集" and "02.mp4" both display as "02" instead of mixed formats.
  function episodeExtraTitle(title, label) {
    const text = String(title || "").trim();
    if (!text || !label) return text;
    const stripped = text
      .replace(/\.(?:mp4|mkv|avi|webm|flv|rmvb|mov|ts)$/i, "")
      .replace(/\bEP?\s*0*\d+(?:\.\d+)?\b/ig, "")
      .replace(/(?:第\s*)?0*\d+(?:\.\d+)?\s*[集话話]?/g, "")
      .replace(/[^a-z0-9\u4e00-\u9fff]/gi, "");
    return stripped ? text : "";
  }

  function filesPlayerContext(group, currentFile) {
    const episodes = (group.files || []).map((file, index) => {
      const label = formatEpisodeNumber(mediaFileEpisode(file) || index + 1);
      return {
        episode: label,
        path: `/kazumi-files/${normalizeKazumiFilePath(file.path)}`,
        title: `${group.title} EP${label}`,
        danmaku_cached: !!file.danmaku_cached,
        danmaku_count: Number(file.danmaku_count) || 0,
      };
    });
    const current = currentFile ? mediaFileEpisode(currentFile) : 0;
    return {
      kind: "files",
      name: group.title,
      displayName: group.displayName || group.title,
      cover: group.cover || "",
      subjectId: Number(group.subjectId) || Number(currentFile && currentFile.bangumi_id) || 0,
      episodes,
      current: current > 0 ? formatEpisodeNumber(current) : "",
      currentPath: currentFile && currentFile.path ? `/kazumi-files/${normalizeKazumiFilePath(currentFile.path)}` : "",
      episode: current,
      danmakuCached: !!(currentFile && currentFile.danmaku_cached),
      danmakuCount: Number(currentFile && currentFile.danmaku_count) || 0,
    };
  }

  function playKazumiFile(path, title, episode) {
    const wanted = normalizeKazumiFilePath(path);
    const groups = groupedMediaFiles(state.files.files || []);
    const group = groups.find((item) => item.files.some((file) => normalizeKazumiFilePath(file.path) === wanted));
    const file = group ? group.files.find((item) => normalizeKazumiFilePath(item.path) === wanted) : { path, episode: Number(episode) || 0, name: title };
    const context = group ? filesPlayerContext(group, file) : null;
    const label = file ? formatEpisodeNumber(mediaFileEpisode(file)) : "";
    const playerTitle = title || (group ? `${group.title}${label ? ` EP${label}` : ""}` : path);
    openPlayer(`/kazumi-files/${path}`, playerTitle, true, context);
  }

  function filesTemplate(files) {
    if (!files.length) return emptyState("▤", "Kazumi 下载目录还是空的");
    const groups = groupedMediaFiles(files);
    return `<div class="panel"><div class="panel-head"><h2>媒体文件</h2><span class="badge muted">${groups.length} 部番剧</span><span class="badge muted">${files.length} 集</span><div class="spacer"></div><span class="muted small">同名番剧已合并，点击展开选集</span><button class="btn small primary" data-action="cache-all-danmaku">一键更新/下载弹幕</button></div><div class="media-groups">${groups.map((group) => {
      const cover = coverURL(group.cover);
      const latestEpisode = group.latest ? mediaFileEpisode(group.latest) : 0;
      const fallback = esc(String(group.title).slice(0, 1) || "▤");
      const danmakuCached = group.files.filter((file) => file.danmaku_cached).length;
      return `
      <details class="media-group" data-group="${esc(group.key)}">
        <summary class="media-group-head">
          ${cover ? `<img class="file-cover" loading="lazy" src="${esc(cover)}" alt="" referrerpolicy="no-referrer" onerror="this.style.display='none'" />` : `<div class="file-cover file-cover-fallback">${fallback}</div>`}
          <div class="grow">
            <div class="title">${esc(group.title)} <span class="badge muted">${group.files.length} 集</span>${danmakuCached ? `<span class="badge good">● 弹幕已缓存 ${danmakuCached}/${group.files.length}</span>` : ""}</div>
            <div class="sub">${latestEpisode ? `最新 EP ${formatEpisodeNumber(latestEpisode)} · ` : ""}${formatSize(group.totalSize)} · ${esc(formatTime(group.modified))} · 点击展开选集</div>
          </div>
          <span class="media-chevron" aria-hidden="true">▾</span>
        </summary>
        <div class="list media-episodes">${group.files.map((file) => {
      const episodeNumber = mediaFileEpisode(file);
      const episodeLabel = episodeNumber ? formatEpisodeNumber(episodeNumber) : "";
      const episodeTitle = file.title || file.name;
      const extraTitle = episodeExtraTitle(episodeTitle, episodeLabel);
      const cached = !!file.danmaku_cached;
      const cachedCount = Number(file.danmaku_count) || 0;
      const subjectId = Number(group.subjectId) || Number(file.bangumi_id) || 0;
      return `
          <div class="row file-row">
            <span class="badge ${episodeLabel ? "warn" : "muted"}">${episodeLabel ? `EP ${episodeLabel}` : "EP ?"}</span>
            <div class="grow">
              <div class="title">${esc(episodeLabel || episodeTitle)} ${cached ? `<span class="badge good" title="本地已有 ${cachedCount || "该集"} 条弹幕缓存">● 弹幕已缓存${cachedCount ? ` ${cachedCount} 条` : ""}</span>` : ""}</div>
              <div class="sub">${extraTitle ? `${esc(extraTitle)} · ` : ""}${formatSize(file.size)} · ${esc(formatTime(file.modified))} · ${esc(file.path)}</div>
            </div>
            <div class="actions">
              <button class="btn small" data-action="play-file" data-path="${esc(file.path)}" data-episode="${esc(episodeLabel)}" data-name="${esc(group.title)}${episodeLabel ? ` EP${esc(episodeLabel)}` : ""}">播放</button>
              <button class="btn small ${cached ? "" : "primary"}" data-action="cache-file-danmaku" data-path="${esc(file.path)}" data-episode="${esc(episodeNumber)}" data-name="${esc(file.bangumi_name || group.title)}" data-subject="${subjectId}">${cached ? "更新弹幕" : "缓存弹幕"}</button>
              <a class="btn small" href="/kazumi-files/${esc(encodePathSegments(file.path))}" target="_blank" rel="noopener">打开</a>
              <button class="btn small danger" data-action="delete-file" data-path="${esc(file.path)}">删除</button>
            </div>
          </div>`;
    }).join("")}</div>
      </details>`;
    }).join("")}</div></div>`;
  }

  function rulesTemplate(rules) {
    if (!rules.length) return emptyState("K", "还没有安装 Kazumi 规则");
    return `<div class="panel"><div class="list">${rules.map((rule) => `
      <div class="row">
        <div class="grow"><div class="title">${esc(rule.name)} <span class="badge muted">${esc(rule.version || "-")}</span></div><div class="sub">${esc(rule.api || "")} · ${esc(formatTime(rule.updated_at))}</div></div>
        <div class="actions"><button class="btn small" data-action="kazumi-rule-file" data-name="${esc(rule.name)}">查看 / 编辑</button></div>
      </div>`).join("")}</div></div>`;
  }

  async function cancelTask(id) {
    await api(`/api/admin/kazumi/downloads/${id}`, { method: "DELETE", admin: true });
    toast("任务已取消", "good");
    await loadFiles();
    renderFilesContent(true);
  }

  async function retryTask(id) {
    const task = (state.files.tasks || []).find((item) => String(item.id) === String(id));
    const downloaded = task && Number(task.status) === 2;
    if (downloaded) {
      const label = `${task.display_name || task.name || "该视频"}${task.episode ? ` EP${formatEpisodeNumber(task.episode)}` : ""}`;
      const ok = confirm(`「${label}」已经下载完成。\n\n重新下载会替换当前文件；如果下载失败会保留原文件。是否继续？`);
      if (!ok) {
        toast("已取消重试", "warn");
        return;
      }
    }
    await api(`/api/admin/kazumi/downloads/${id}/retry${downloaded ? "?force=1" : ""}`, { method: "POST", admin: true });
    toast(downloaded ? "已重新加入下载队列，下载完成后会替换现有文件" : "已重新加入下载队列", "good");
    await loadFiles();
    renderFilesContent(true);
  }

  async function deleteTask(id) {
    if (!confirm("删除该任务及已下载文件？")) return;
    await api(`/api/admin/kazumi/downloads/${id}?delete=1`, { method: "DELETE", admin: true });
    toast("任务已删除", "good");
    await loadFiles();
    renderFilesContent(true);
  }

  async function retryFailedTasks() {
    const failed = (state.files.tasks || []).filter((task) => Number(task.status) === 3);
    if (!failed.length) return;
    showLoading(`正在重试 ${failed.length} 个失败任务…`);
    let ok = 0;
    try {
      for (const task of failed) {
        try {
          await api(`/api/admin/kazumi/downloads/${task.id}/retry`, { method: "POST", admin: true });
          ok += 1;
        } catch (_) {}
      }
    } finally {
      hideLoading();
    }
    toast(`已重试 ${ok}/${failed.length} 个失败任务`, ok ? "good" : "warn");
    await loadFiles();
    renderFilesContent(true);
  }

  async function deleteFailedTasks() {
    const failed = (state.files.tasks || []).filter((task) => Number(task.status) === 3);
    if (!failed.length) return;
    if (!confirm(`删除 ${failed.length} 个失败任务及其缓存文件？`)) return;
    showLoading(`正在删除 ${failed.length} 个失败任务…`);
    let ok = 0;
    try {
      for (const task of failed) {
        try {
          await api(`/api/admin/kazumi/downloads/${task.id}?delete=1`, { method: "DELETE", admin: true });
          ok += 1;
        } catch (_) {}
      }
    } finally {
      hideLoading();
    }
    toast(`已删除 ${ok}/${failed.length} 个失败任务`, ok ? "good" : "warn");
    await loadFiles();
    renderFilesContent(true);
  }

  async function refreshKazumiBrowseCache() {
    showLoading("正在启动 Kazumi 缓存更新…");
    try {
      const payload = await api("/api/admin/kazumi/browse/refresh", { method: "POST", admin: true });
      toast(payload.message || "已开始更新 Kazumi 缓存", "good");
      state.recommend.cache = {};
      state.recommend.categoriesLoaded = false;
      state.recommend.exhausted = false;
      // Cache updates always warm the current quarter, so jump the timeline
      // back to it instead of leaving a previously browsed season on screen.
      state.timeline.season = seasonKeyOf();
      state.timeline.day = "";
      state.timeline.seasonCache = {};
      recommendCategoriesGeneration++;
      detailMemory.clear();
      // Keep showing the old cached content while the backend warms the new cache.
      const reload = () => {
        if (state.route === "timeline" || state.route === "recommend") renderRoute(false);
      };
      setTimeout(reload, 2500);
      setTimeout(() => {
        state.recommend.categoriesLoaded = false;
        reload();
      }, 9000);
      setTimeout(() => {
        state.recommend.categoriesLoaded = false;
        reload();
      }, 16000);
    } finally {
      hideLoading();
    }
  }

  async function clearKazumiBrowseCacheAction() {
    if (!confirm("清除时间表/推荐的本地缓存？（不影响追番、订阅和下载）")) return;
    await api("/api/admin/kazumi/browse/cache", { method: "DELETE", admin: true });
    state.timeline.days = [];
    state.timeline.day = "";
    state.timeline.seasonCache = {};
    state.recommend.subjects = [];
    state.recommend.cache = {};
    state.recommend.categoriesLoaded = false;
    state.recommend.exhausted = false;
    recommendCategoriesGeneration++;
    detailMemory.clear();
    toast("Kazumi 缓存已清除", "good");
    await renderRoute(true);
  }

  function markFileDanmakuCached(path, count) {
    const wanted = normalizeKazumiFilePath(path);
    if (!wanted) return;
    const file = (state.files.files || []).find((item) => normalizeKazumiFilePath(item.path) === wanted);
    if (!file) return;
    file.danmaku_cached = true;
    file.danmaku_count = Number(count) || 0;
  }

  // The media file page offers the same independent cache action as the
  // player, so users can cache danmaku for multiple episodes from one list.
  async function cacheFileDanmaku(path, name, episode, subjectId) {
    if (!path) return;
    const snapshot = captureScrollPosition();
    showLoading("正在缓存弹幕…");
    try {
      const payload = await api("/api/admin/kazumi/danmaku/cache", {
        method: "POST",
        body: {
          path,
          name: name || "",
          bangumi_id: Number(subjectId) || 0,
          episode: Number(episode) || 0,
        },
        admin: true,
        timeout: 35000,
      });
      const count = Number(payload && payload.count) || 0;
      markFileDanmakuCached(path, count);
      renderFilesContent(true, snapshot);
      toast(`弹幕已缓存到本地${count ? `（${count} 条）` : ""}`, "good");
    } catch (err) {
      toast(`缓存弹幕失败：${err.message || String(err)}`, "warn", 5200);
    } finally {
      hideLoading();
    }
  }

  async function deleteFile(path) {
    if (!confirm(`删除文件 ${path}？`)) return;
    await api(`/api/admin/kazumi/files?path=${encodeURIComponent(path)}`, { method: "DELETE", admin: true });
    toast("文件已删除", "good");
    await loadFiles();
    renderFilesContent(true);
  }

  // One-click danmaku for the whole media library: missing caches are
  // downloaded and existing caches are refreshed. Requests run sequentially so
  // a large library does not hammer the danmaku API all at once.
  async function cacheAllFileDanmaku() {
    if (cacheAllDanmakuRunning) {
      toast("弹幕任务正在进行中", "warn");
      return;
    }
    const files = Array.isArray(state.files.files) ? state.files.files : [];
    if (!files.length) {
      toast("媒体目录还没有文件", "warn");
      return;
    }
    const items = [];
    for (const group of groupedMediaFiles(files)) {
      for (const file of group.files) {
        items.push({
          file,
          name: file.bangumi_name || group.title || file.name || "",
          subjectId: Number(file.bangumi_id) || Number(group.subjectId) || 0,
          episode: mediaFileEpisode(file),
        });
      }
    }
    if (!items.length) return;
    const uncached = items.filter((item) => !item.file.danmaku_cached).length;
    const cached = items.length - uncached;
    if (!confirm(`将为 ${items.length} 集媒体文件下载/更新弹幕。\n\n未缓存 ${uncached} 集，已缓存 ${cached} 集将更新。\n可能耗时较长，是否继续？`)) return;
    cacheAllDanmakuRunning = true;
    const snapshot = captureScrollPosition();
    let ok = 0;
    let failed = 0;
    try {
      for (let index = 0; index < items.length; index++) {
        const item = items[index];
        const label = item.file.title || item.file.name || item.file.path;
        showLoading(`正在更新弹幕 ${index + 1}/${items.length}：${label}`);
        try {
          const payload = await api("/api/admin/kazumi/danmaku/cache", {
            method: "POST",
            body: {
              path: item.file.path,
              name: item.name,
              bangumi_id: item.subjectId,
              episode: item.episode,
            },
            admin: true,
            timeout: 35000,
          });
          markFileDanmakuCached(item.file.path, Number(payload && payload.count) || 0);
          ok++;
        } catch (_) {
          failed++;
        }
      }
    } finally {
      cacheAllDanmakuRunning = false;
      hideLoading();
    }
    renderFilesContent(true, snapshot);
    const parts = [`成功 ${ok} 集`];
    if (failed) parts.push(`失败 ${failed} 集`);
    showNotice(failed ? "弹幕更新部分完成" : "弹幕更新完成", parts.join("，"), failed ? "warn" : "good");
  }

  let editingRuleName = "";
  async function openRuleFile(name) {
    const payload = await api(`/api/admin/kazumi/rules/${encodeURIComponent(name)}/file`, { admin: true });
    editingRuleName = name;
    modalBody.innerHTML = `
      <div class="panel-head"><h2>${esc(name)}.json</h2><div class="spacer"></div><span class="muted small">可直接编辑并保存</span></div>
      <textarea id="rule-editor" spellcheck="false">${esc(payload.content || "")}</textarea>
      <div class="dialog-actions">
        <button class="btn ghost" type="button" id="rule-cancel">关闭</button>
        <button class="btn primary" data-action="save-rule-file">保存</button>
      </div>
    `;
    openDialog(modal);
    document.getElementById("rule-cancel").onclick = () => closeDialog(modal);
  }

  async function saveRuleFile() {
    const content = document.getElementById("rule-editor")?.value || "";
    try {
      JSON.parse(content);
    } catch (_) {
      throw new Error("JSON 格式不正确");
    }
    await api(`/api/admin/kazumi/rules/${encodeURIComponent(editingRuleName)}/file`, { method: "PUT", body: { content }, admin: true });
    toast("规则文件已保存", "good");
    closeDialog(modal);
  }

  // ---------- OpenList ----------
  function openListStreamURL(filePath) {
    return `/api/openlist/stream?path=${encodeURIComponent(filePath)}`;
  }

  function openListBaseName(value) {
    const parts = String(value || "").replace(/\/+$/, "").split("/").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "OpenList";
  }

  function openListVisibleEntries() {
    if (state.openlist.view === "search") return Array.isArray(state.openlist.searchResults) ? state.openlist.searchResults : [];
    return Array.isArray(state.openlist.entries) ? state.openlist.entries : [];
  }

  async function ensureOpenListStatus(force = false) {
    if (!force && state.openlist.statusLoaded) return state.openlist.status;
    try {
      state.openlist.status = await api("/api/openlist/status", { timeout: 12000 });
    } catch (err) {
      state.openlist.status = { enabled: false, configured: false, error: err.message || String(err) };
    }
    state.openlist.statusLoaded = true;
    return state.openlist.status;
  }

  function openListBreadcrumbs(status) {
    const root = String((status && status.root) || "/") || "/";
    const current = state.openlist.path || root;
    const relative = root === "/" ? current.replace(/^\/+/, "") : current.slice(root.length).replace(/^\/+/, "");
    let html = `<button class="chip ${current === root ? "active" : ""}" type="button" data-action="openlist-open" data-path="${esc(root)}">${esc(root === "/" ? "根目录" : openListBaseName(root))}</button>`;
    let accumulated = root === "/" ? "" : root;
    for (const segment of relative.split("/").filter(Boolean)) {
      accumulated += "/" + segment;
      html += `<span class="muted">/</span><button class="chip" type="button" data-action="openlist-open" data-path="${esc(accumulated)}">${esc(segment)}</button>`;
    }
    return html;
  }

  function openListEntryRow(entry) {
    const path = entry.path || "";
    if (entry.is_dir) {
      return `<div class="row">
        <div class="grow"><div class="title">📁 ${esc(entry.name || openListBaseName(path))}</div><div class="sub">目录</div></div>
        <div class="actions"><button class="btn small" type="button" data-action="openlist-open" data-path="${esc(path)}">打开</button></div>
      </div>`;
    }
    if (entry.video) {
      return `<div class="row">
        <div class="grow"><div class="title">🎬 ${esc(entry.name || openListBaseName(path))}</div><div class="sub">${formatSize(entry.size)}${entry.modified ? ` · ${esc(entry.modified)}` : ""}</div></div>
        <div class="actions"><button class="btn small primary" type="button" data-action="openlist-play" data-path="${esc(path)}" data-name="${esc(entry.name || "")}">播放</button></div>
      </div>`;
    }
    return `<div class="row">
      <div class="grow"><div class="title">${esc(entry.name || openListBaseName(path))}</div><div class="sub">${formatSize(entry.size)}${entry.modified ? ` · ${esc(entry.modified)}` : ""}</div></div>
      <span class="badge muted">文件</span>
    </div>`;
  }

  function openListViewHTML(status) {
    const searching = state.openlist.view === "search";
    const entries = openListVisibleEntries();
    const keyword = state.openlist.searchKeyword || "";
    const currentLabel = searching
      ? `搜索：${keyword}`
      : (state.openlist.path === (status.root || "/") ? "根目录" : openListBaseName(state.openlist.path));
    const countText = searching
      ? `${entries.length} 个结果`
      : `${entries.filter((entry) => entry.is_dir).length} 个目录 · ${entries.filter((entry) => entry.video).length} 个视频`;
    let body = "";
    if (state.openlist.error) {
      body = emptyState("!", state.openlist.error);
    } else if (state.openlist.loading) {
      body = `<div class="empty"><span class="spin"></span><div class="muted small" style="margin-top:10px">正在读取 OpenList…</div></div>`;
    } else if (!entries.length) {
      body = emptyState("◌", searching ? "没有找到匹配的文件" : "这个目录是空的");
    } else {
      body = `<div class="list">${entries.map(openListEntryRow).join("")}</div>`;
    }
    const pagination = !searching && state.openlist.total > state.openlist.perPage
      ? `<div class="toolbar" style="margin-top:14px">
          <button class="btn small" type="button" data-action="openlist-prev" ${state.openlist.page <= 1 ? "disabled" : ""}>上一页</button>
          <span class="muted small">第 ${state.openlist.page} 页 · 共 ${state.openlist.total} 项</span>
          <button class="btn small" type="button" data-action="openlist-next" ${state.openlist.page * state.openlist.perPage >= state.openlist.total ? "disabled" : ""}>下一页</button>
        </div>` : "";
    return `<div class="panel">
      <div class="panel-head">
        <h2>OpenList</h2>
        <span class="badge ${status.enabled ? "good" : "muted"}">${status.enabled ? "已连接" : "未启用"}</span>
        <div class="spacer"></div>
        <span class="muted small mono">${esc(status.url || "")}</span>
      </div>
      <div class="chips openlist-breadcrumb" style="margin-bottom:12px">${openListBreadcrumbs(status)}</div>
      <div class="toolbar" style="margin-bottom:12px">
        <div class="searchbox grow"><input id="openlist-search-input" type="search" placeholder="搜索这个网盘中的番剧或视频…" value="${esc(keyword)}" /></div>
        <button class="btn small" type="button" data-action="openlist-search">搜索</button>
        ${searching ? '<button class="btn small ghost" type="button" data-action="openlist-search-clear">返回目录</button>' : ""}
        <button class="btn small" type="button" data-action="openlist-refresh">刷新</button>
      </div>
      <div class="panel-head"><h3>${esc(currentLabel)}</h3><span class="muted small">${esc(countText)}</span></div>
      ${body}
      ${pagination}
    </div>`;
  }

  async function renderOpenListPage(force = false) {
    setActions(`
      <button class="btn" data-action="go-subscriptions">← 追番</button>
      <button class="btn" data-action="openlist-refresh">刷新</button>
      <button class="btn" data-action="go-openlist-settings">设置</button>
    `);
    const status = await ensureOpenListStatus(force);
    if (state.route !== "openlist") return;
    if (!status || status.error) {
      view.innerHTML = emptyState("!", status && status.error ? status.error : "无法读取 OpenList 设置") +
        `<div style="text-align:center;margin-top:-24px;padding-bottom:40px"><button class="btn primary" data-action="openlist-reload">重试</button></div>`;
      return;
    }
    if (!status.enabled || !status.configured) {
      view.innerHTML = emptyState("☁", "还没有启用 OpenList。配置地址和 Token 后即可浏览网盘中的番剧。") +
        `<div style="text-align:center;margin-top:-24px;padding-bottom:40px"><button class="btn primary" data-action="go-openlist-settings">去设置</button></div>`;
      return;
    }
    if (force || !state.openlist.loaded) {
      view.innerHTML = `<div class="panel"><div class="empty"><span class="spin"></span><div class="muted small" style="margin-top:10px">正在读取 OpenList…</div></div></div>`;
      await loadOpenListDirectory(state.openlist.path || status.root || "/", force, state.openlist.page, status);
      return;
    }
    view.innerHTML = openListViewHTML(status);
    bindOpenListSearchInput();
  }

  function bindOpenListSearchInput() {
    const input = document.getElementById("openlist-search-input");
    if (!input) return;
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        searchOpenList();
      }
    });
  }

  async function loadOpenListDirectory(dir, force = false, page = 1, knownStatus = null) {
    const status = knownStatus || await ensureOpenListStatus();
    if (!status || !status.enabled) return;
    const root = String(status.root || "/") || "/";
    let target = dir || root;
    if (root !== "/" && target !== root && !String(target).startsWith(root + "/")) target = root;
    state.openlist.path = target;
    state.openlist.page = Math.max(1, Number(page) || 1);
    state.openlist.view = "browse";
    state.openlist.searchResults = null;
    state.openlist.searchKeyword = "";
    state.openlist.loading = true;
    state.openlist.error = "";
    if (state.route === "openlist") {
      view.innerHTML = `<div class="panel"><div class="empty"><span class="spin"></span><div class="muted small" style="margin-top:10px">正在读取 OpenList…</div></div></div>`;
    }
    try {
      const payload = await api(`/api/openlist/list?path=${encodeURIComponent(state.openlist.path)}&page=${state.openlist.page}&per_page=${state.openlist.perPage}${force ? "&refresh=1" : ""}`, { timeout: 25000 });
      state.openlist.entries = Array.isArray(payload.entries) ? payload.entries : [];
      state.openlist.total = Number(payload.total) || state.openlist.entries.length;
      state.openlist.loaded = true;
    } catch (err) {
      state.openlist.entries = [];
      state.openlist.error = err.message || String(err);
    } finally {
      state.openlist.loading = false;
      if (state.route === "openlist") {
        view.innerHTML = openListViewHTML(status);
        bindOpenListSearchInput();
      }
    }
  }

  async function searchOpenList() {
    const input = document.getElementById("openlist-search-input");
    const keyword = String((input && input.value) || state.openlist.searchKeyword || "").trim();
    if (!keyword) {
      toast("请输入要搜索的关键词", "warn");
      return;
    }
    const status = await ensureOpenListStatus();
    if (!status || !status.enabled) return;
    state.openlist.view = "search";
    state.openlist.searchKeyword = keyword;
    state.openlist.loading = true;
    state.openlist.error = "";
    if (state.route === "openlist") {
      view.innerHTML = openListViewHTML(status);
      bindOpenListSearchInput();
    }
    try {
      const payload = await api(`/api/openlist/search?keyword=${encodeURIComponent(keyword)}&path=${encodeURIComponent(state.openlist.path || status.root || "/")}`, { timeout: 30000 });
      state.openlist.searchResults = Array.isArray(payload.entries) ? payload.entries : [];
    } catch (err) {
      state.openlist.searchResults = [];
      state.openlist.error = err.message || String(err);
    } finally {
      state.openlist.loading = false;
      if (state.route === "openlist") {
        view.innerHTML = openListViewHTML(status);
        bindOpenListSearchInput();
      }
    }
  }

  function playOpenListFile(filePath, name) {
    if (!filePath) return;
    let entries = openListVisibleEntries().filter((entry) => entry.video && entry.path);
    if (!entries.length) entries = [{ name: name || openListBaseName(filePath), path: filePath, video: true }];
    let index = entries.findIndex((entry) => entry.path === filePath);
    if (index < 0) {
      entries = [{ name: name || openListBaseName(filePath), path: filePath, video: true }, ...entries];
      index = 0;
    }
    const videos = entries.map((entry, position) => ({
      episode: String(position + 1),
      number: position + 1,
      path: openListStreamURL(entry.path),
      title: entry.name || `第 ${position + 1} 集`,
    }));
    const title = name || (entries[index] && entries[index].name) || "OpenList";
    const context = {
      kind: "openlist",
      name: state.openlist.view === "search" ? `OpenList · ${state.openlist.searchKeyword}` : openListBaseName(state.openlist.path),
      displayName: "OpenList",
      cover: "",
      episodes: videos,
      subjectId: 0,
      total: videos.length,
      current: String(index + 1),
      currentPath: openListStreamURL(filePath),
      episode: index + 1,
      noHistory: true,
    };
    openPlayer(openListStreamURL(filePath), title, true, context);
  }

  function openListDetailNames() {
    const local = (state.detail && state.detail.local) || {};
    const subject = (state.detail && state.detail.subject) || {};
    const name = String(
      (state.detail && state.detail.name)
      || local.bangumi_name
      || local.name
      || subject.name_cn
      || subject.name
      || ""
    ).trim();
    const seen = new Set();
    const aliases = [];
    for (const value of [
      local.display_name,
      ...(Array.isArray(local.aliases) ? local.aliases : []),
      ...(Array.isArray(local.custom_aliases) ? local.custom_aliases : []),
      subject.name_cn,
      subject.name,
    ]) {
      const alias = String(value || "").trim();
      if (!alias || alias === name || seen.has(alias)) continue;
      seen.add(alias);
      aliases.push(alias);
    }
    return { name, aliases };
  }

  function applyOpenListMatch(payload, detailRef) {
    if (!payload || !payload.enabled || !payload.player || state.detail !== detailRef) return;
    const currentLocal = state.detail.local || {};
    const player = { ...(currentLocal.player || {}) };
    let added = 0;
    Object.keys(payload.player).forEach((episode) => {
      if (!player[episode] || !player[episode].path) {
        player[episode] = { ...payload.player[episode] };
        added += 1;
      }
    });
    if (added === 0) return;
    const openEpisodes = Object.keys(payload.player)
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0)
      .sort((a, b) => a - b);
    state.detail.local = {
      ...currentLocal,
      player,
      openlist_episodes: openEpisodes,
      openlist_matched: true,
    };
    if (state.detail.tab === "overview") renderDetail();
  }

  async function loadOpenListEpisodesForDetail() {
    if (!state.detail) return null;
    const { name, aliases } = openListDetailNames();
    if (!name) return null;
    const key = `${normalizeWatchName(name)}|${aliases.map(normalizeWatchName).join(",")}`;
    if (Object.prototype.hasOwnProperty.call(state.openlist.matches, key)) {
      const cached = state.openlist.matches[key];
      applyOpenListMatch(cached, state.detail);
      return cached;
    }
    if (state.openlist.matchPromises[key]) return state.openlist.matchPromises[key];
    const detailRef = state.detail;
    const query = new URLSearchParams({ name });
    if (aliases.length) query.set("aliases", aliases.join(","));
    const promise = api(`/api/openlist/match?${query.toString()}`, { timeout: 15000 }).then((payload) => {
      state.openlist.matches[key] = payload;
      applyOpenListMatch(payload, detailRef);
      return payload;
    }).catch((err) => ({ enabled: false, error: err.message || String(err) }))
      .finally(() => { delete state.openlist.matchPromises[key]; });
    state.openlist.matchPromises[key] = promise;
    return promise;
  }

  async function saveOpenListSettings() {
    const status = state.openlist.status || {};
    const token = document.getElementById("openlist-token")?.value || "";
    const password = document.getElementById("openlist-pass")?.value || "";
    const clearToken = !!document.getElementById("openlist-clear-token")?.checked;
    const body = {
      url: (document.getElementById("openlist-url")?.value || "").trim(),
      username: (document.getElementById("openlist-user")?.value || "").trim(),
      root: (document.getElementById("openlist-root")?.value || "/").trim() || "/",
      enabled: !!document.getElementById("openlist-enabled")?.checked,
      auto_match: !!document.getElementById("openlist-automatch")?.checked,
    };
    if (token) body.token = token;
    else if (clearToken) body.token = "";
    if (password) body.password = password;
    if (!body.url && body.enabled) throw new Error("启用 OpenList 前请填写地址");
    const willHaveToken = !!token || (!!status.token_set && !clearToken);
    const willHaveLogin = !!body.username && (!!password || !!status.password_set);
    if (body.enabled && !willHaveToken && !willHaveLogin) {
      throw new Error("请填写 Token，或填写用户名和密码");
    }
    await api("/api/admin/openlist", { method: "PATCH", body, admin: true });
    state.openlist.statusLoaded = false;
    state.openlist.loaded = false;
    state.openlist.path = "/";
    state.openlist.page = 1;
    state.openlist.entries = [];
    state.openlist.matches = {};
    toast("OpenList 设置已保存", "good");
    await renderSettings();
  }

  async function testOpenListConnection() {
    const result = document.getElementById("openlist-test-result");
    if (result) result.textContent = "正在测试…";
    try {
      const payload = await api("/api/admin/openlist/test", { method: "POST", admin: true, timeout: 20000 });
      if (result) {
        result.textContent = payload.ok
          ? `连接成功 · ${payload.latency_ms || 0} ms · ${payload.entries || 0} 项`
          : `连接失败：${payload.message || "未知错误"}`;
      }
    } catch (err) {
      if (result) result.textContent = `测试失败：${err.message || String(err)}`;
    }
  }

  // ---------- settings ----------
  async function renderSettings() {
    setActions("");
    if (state.settingsFocusFiles) state.settingsSection = "files";
    view.innerHTML = `<div class="two-col">${loadingCards(2)}</div>`;
    const upgradeRequest = api("/api/admin/upgrade", { admin: true, timeout: 45000 })
      .then((status) => status || {})
      .catch((err) => ({ error: err.message || String(err) }));
    Promise.allSettled([
      api("/api/admin/bangumi/sync", { admin: true }),
      api("/api/admin/webdav", { admin: true }),
      api("/api/admin/kazumi/settings", { admin: true }),
      api("/api/index/index"),
      api("/api/admin/http/settings", { admin: true }),
      api("/api/admin/openlist", { admin: true }),
      api("/api/admin/source", { admin: true }),
    ]).then(([syncRes, webdavRes, kazumiRes, indexRes, mcpRes, openListRes, sourceRes]) => {
      if (state.route !== "settings") return;
      const sync = syncRes.status === "fulfilled" ? syncRes.value : {};
      const webdavStatus = webdavRes.status === "fulfilled" ? webdavRes.value : {};
      const kazumiSettings = kazumiRes.status === "fulfilled" ? kazumiRes.value : { bangumi_mirrors: [], bangumi_mirror: "" };
      const indexPayload = indexRes.status === "fulfilled" ? indexRes.value : {};
      state.mcp = mcpRes.status === "fulfilled" ? mcpRes.value : {};
      const openListStatus = openListRes.status === "fulfilled" ? openListRes.value : {};
      state.openlist.status = openListStatus;
      state.openlist.statusLoaded = openListRes.status === "fulfilled";
      state.source = sourceRes.status === "fulfilled" ? sourceRes.value : state.source;
      state.version = indexPayload.version || state.version;
      state.mirrors = [...(kazumiSettings.bangumi_mirrors || state.mirrors || [])];
      state.activeMirror = kazumiSettings.bangumi_mirror || state.mirrors[0] || "";
      view.innerHTML = renderSettingsHTML(sync, webdavStatus, kazumiSettings, { checking: true }, state.mcp, openListStatus, state.source);
      setSettingsSection(state.settingsSection, false);
      renderSettingsFilesSection();
      upgradeRequest.then((upgradeStatus) => {
        if (state.route !== "settings") return;
        const node = document.getElementById("upgrade-info");
        if (node) node.innerHTML = upgradeInfoHTML(upgradeStatus);
      });
    }).catch((err) => {
      if (state.route === "settings") view.innerHTML = emptyState("!", err.message || String(err));
    });
  }

  function renderSettingsFilesSection() {
    const host = document.getElementById("settings-files-body");
    if (!host) return;
    if (state.files.loaded) {
      renderFilesContent();
    } else {
      loadFiles().then(() => {
        if (state.route !== "settings") return;
        renderFilesContent();
      }).catch((err) => {
        if (state.route !== "settings") return;
        const target = document.getElementById("settings-files-body");
        if (target) target.innerHTML = emptyState("!", `加载 Kazumi 文件失败：${err.message || String(err)}`);
      });
    }
    startSettingsFilesPolling();
    if (state.settingsFocusFiles) {
      state.settingsFocusFiles = false;
      requestAnimationFrame(() => {
        const section = document.getElementById("settings-files");
        if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  function startSettingsFilesPolling() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    state.timer = setInterval(async () => {
      if (state.route !== "settings" || state.files.tab !== "tasks") return;
      if (!document.getElementById("settings-files-body")) return;
      try {
        const payload = await api("/api/admin/kazumi/downloads", { admin: true });
        const nextTasks = payload.tasks || [];
        const changed = JSON.stringify(nextTasks) !== JSON.stringify(state.files.tasks);
        state.files.tasks = nextTasks;
        if (!changed) return;
        const body = document.getElementById("files-body");
        if (body) {
          const scroll = captureScrollPosition();
          body.innerHTML = tasksTemplate(state.files.tasks);
          bindTaskGroups();
          withPreservedScroll(scroll);
        }
        const count = document.querySelector('[data-action="files-tab"][data-tab="tasks"] .badge');
        if (count) count.textContent = String(activeDownloadTasks(state.files.tasks).length);
      } catch (_) {}
    }, 3000);
  }

  function upgradeInfoHTML(status = {}) {
    let action = "";
    if (status.checking) {
      action = '<span class="badge muted">检查中…</span>';
    } else {
      const check = '<button class="btn small" data-action="check-upgrade">检查更新</button>';
      if (status.go_available === false) {
        action = `${check}<span class="badge warn">需要安装 Go</span>`;
      } else if (status.go_available) {
        const label = status.updatable ? `升级到 ${esc(status.latest)}` : "重新安装";
        action = `${check}<select id="upgrade-mode" class="upgrade-mode" title="选择升级方式"><option value="remote">远程 go install</option><option value="local">本地源码</option></select><button class="btn small primary" data-action="upgrade-self">${label}</button>`;
      } else {
        action = check;
      }
    }
    const latest = status.latest ? ` · 最新 ${esc(status.latest)}` : "";
    const checkError = status.error ? ` · 检查失败：${esc(status.error)}` : "";
    const goState = !status.checking && !status.error && status.go_available === false ? " · 未检测到 Go" : "";
    const installPath = status.install_path ? ` · 安装到 <span class="mono">${esc(status.install_path)}</span>` : "";
    const sourceVersion = status.source_ready ? (status.source_version || "未知版本") : "未同步";
    const sourceActions = `${status.source_ready ? '<span class="badge good">本地可用</span>' : '<span class="badge muted">未同步</span>'}<button class="btn small" data-action="sync-source">同步源码</button>`;
    return `<div class="row"><div class="grow"><div class="title">版本</div><div class="sub">uani ${esc(state.version)}${latest}${checkError}</div></div><div class="actions">${action}</div></div>
              <div class="row"><div class="grow"><div class="title">指定版本</div><div class="sub">留空安装最新版；可填写 v1.2.3 或分支名</div></div><input id="upgrade-version" type="text" style="max-width:180px" placeholder="latest" /></div>
              <div class="row"><div class="grow"><div class="title">升级方式</div><div class="sub"><span class="mono">go install github.com/HanamiSakiP/u-ani/cmd/uani@latest</span>${installPath}${goState}</div></div></div>
              <div class="row"><div class="grow"><div class="title">源码目录</div><div class="sub"><span class="mono">${esc(status.source_path || "")}</span> · ${esc(sourceVersion)}</div></div><div class="actions">${sourceActions}</div></div>`;
  }

  function mcpSettingsHTML(status = {}) {
    const known = typeof status.mcp_enabled === "boolean";
    const enabled = !!status.mcp_enabled;
    const toggleable = !!status.mcp_toggle;
    let action = "";
    if (!known) {
      action = '<span class="badge muted">状态未知</span>';
    } else {
      action = `<span class="badge ${enabled ? "good" : "muted"}">${enabled ? "已启用" : "已关闭"}</span>`;
      if (toggleable) {
        action += `<button class="btn small ${enabled ? "danger" : "primary"}" data-action="toggle-mcp">${enabled ? "关闭 MCP" : "启用 MCP"}</button>`;
      } else {
        action += '<span class="badge muted">启动参数锁定</span>';
      }
    }
    return `<div class="row"><div class="grow"><div class="title">MCP</div><div class="sub"><span class="mono">/mcp</span> · <span class="mono">/mcp/sse</span> · 修改后立即生效并写入 config.toml</div></div><div class="actions">${action}</div></div>`;
  }

  const SETTINGS_SECTIONS = [
    { id: "sync", label: "同步与镜像", desc: "Bangumi 追番、WebDAV 与镜像加速", group: "应用", icon: "cloud" },
    { id: "source", label: "数据源", desc: "切换番剧资源站并用于详情页搜索下载", group: "应用", icon: "source" },
    { id: "history", label: "历史记录", desc: "继续播放、搜索与清理观看记录", group: "应用", icon: "history" },
    { id: "openlist", label: "OpenList 网盘", desc: "连接网盘、浏览文件与自动匹配追番", group: "资源", icon: "cloud" },
    { id: "files", label: "Kazumi 文件", desc: "下载任务、媒体与规则管理", group: "资源", icon: "folder" },
    { id: "runtime", label: "运行与更新", desc: "版本升级、MCP 与源码同步", group: "其他", icon: "update" },
    { id: "data", label: "数据与管理", desc: "管理令牌、缓存导出与清理", group: "其他", icon: "storage" },
  ];
  const SETTINGS_ICONS = {
    cloud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 6 20h13a5 5 0 0 0 .35-9.96zM19 18H6a4 4 0 0 1-.33-7.98l1.06-.09.5-.93A5.5 5.5 0 0 1 12 6a5.49 5.49 0 0 1 5.36 4.28l.24 1.17 1.19.08A3 3 0 0 1 19 18z"/></svg>',
    source: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v3H4V5zm0 5h16v4H4v-4zm0 6h10v3H4v-3zm12 0h4v3h-4v-3z"/></svg>',
    history: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/></svg>',
    folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2zM4 6h5.17l2 2H20v10H4V6z"/></svg>',
    update: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 0 0-7.9 7h2.02A6 6 0 1 1 12 18c-1.66 0-3.14-.69-4.22-1.78L11 13H4v7l2.34-2.34A8 8 0 1 0 17.65 6.35z"/></svg>',
    storage: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C7.58 2 4 3.34 4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5c0-1.66-3.58-3-8-3zm0 2c3.87 0 6 1.05 6 1s-2.13 1-6 1-6-1.05-6-1 2.13-1 6-1zm0 16c-3.87 0-6-1.05-6-1v-2.23C7.61 17.55 9.71 18 12 18s4.39-.45 6-1.23V19c0-.05-2.13 1-6 1zm0-4c-3.87 0-6-1.05-6-1v-2.23C7.61 13.55 9.71 14 12 14s4.39-.45 6-1.23V15c0-.05-2.13 1-6 1zm0-4c-3.87 0-6-1.05-6-1V8.77C7.61 9.55 9.71 10 12 10s4.39-.45 6-1.23V11c0-.05-2.13 1-6 1z"/></svg>',
  };

  function settingsSectionNavHTML(active) {
    let html = "";
    let currentGroup = "";
    for (const item of SETTINGS_SECTIONS) {
      if (item.group !== currentGroup) {
        if (currentGroup) html += "</div>";
        currentGroup = item.group;
        html += `<div class="settings-nav-group"><div class="settings-nav-group-title">${esc(currentGroup)}</div>`;
      }
      html += `
        <button class="settings-nav-item ${item.id === active ? "active" : ""}" type="button" data-action="settings-section" data-section="${item.id}">
          <span class="settings-nav-icon">${SETTINGS_ICONS[item.icon] || ""}</span>
          <span class="settings-nav-text"><span class="settings-nav-label">${esc(item.label)}</span><span class="settings-nav-desc">${esc(item.desc)}</span></span>
          <span class="settings-nav-chevron">›</span>
        </button>`;
    }
    if (currentGroup) html += "</div>";
    return html;
  }

  function normalizeSettingsSection(section) {
    return SETTINGS_SECTIONS.some((item) => item.id === section) ? section : "sync";
  }

  function setSettingsSection(section, scroll = true) {
    state.settingsSection = normalizeSettingsSection(section);
    if (state.settingsSection !== "history") state.history.manage = false;
    try { localStorage.setItem("uani_settings_section", state.settingsSection); } catch (_) {}
    $$("[data-settings-section]").forEach((pane) => pane.classList.toggle("hidden", pane.dataset.settingsSection !== state.settingsSection));
    $$('[data-action="settings-section"]').forEach((button) => button.classList.toggle("active", button.dataset.section === state.settingsSection));
    if (state.settingsSection === "history") renderSettingsHistorySection();
    if (scroll) {
      const top = document.querySelector(".settings-layout");
      if (top) top.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderSettingsHTML(sync = {}, webdavStatus = {}, kazumiSettings = {}, upgradeStatus = {}, mcpStatus = {}, openListStatus = {}, sourceStatus = {}) {
    const active = normalizeSettingsSection(state.settingsSection);
    return `
      <div class="settings-layout">
        <aside class="settings-nav" aria-label="设置分类">
          ${settingsSectionNavHTML(active)}
        </aside>

        <div class="settings-detail">
          <section class="settings-section" data-settings-section="sync">
            <section class="panel" id="settings-sync-panel">
              <div class="panel-head"><h2>同步与镜像</h2><span class="badge muted">通过按钮切换</span></div>
              <div class="chips" style="margin-bottom:16px">
                <button class="chip ${state.settingsTab === "bangumi" ? "active" : ""}" data-action="settings-tab" data-tab="bangumi">Bangumi 同步</button>
                <button class="chip ${state.settingsTab === "webdav" ? "active" : ""}" data-action="settings-tab" data-tab="webdav">WebDAV 同步</button>
                <button class="chip ${state.settingsTab === "mirror" ? "active" : ""}" data-action="settings-tab" data-tab="mirror">镜像源</button>
              </div>
              <div data-settings-pane="bangumi" class="${state.settingsTab === "bangumi" ? "" : "hidden"}">
                <div class="panel-head"><h3>Bangumi 追番同步</h3>${sync.token_configured ? '<span class="badge good">已连接</span>' : '<span class="badge muted">未连接</span>'}</div>
                <div class="list">
                  <div class="row"><div class="grow"><div class="title">账号</div><div class="sub">${esc(sync.username || "未登录")}</div></div></div>
                  <div class="row"><div class="grow"><div class="title">自动同步</div><div class="sub">开启后每次 update 前同步追番</div></div><label class="chip"><input id="bangumi-enabled" type="checkbox" ${sync.sync_enabled ? "checked" : ""} /> 启用</label></div>
                  <div class="row"><div class="grow"><div class="title">同步分类</div><div class="sub">wish / watched / watching / on_hold / dropped</div></div><input id="bangumi-types" type="text" style="max-width:260px" value="${esc((sync.sync_types || []).join(","))}" /><button class="btn small" data-action="bangumi-sync-run">立即同步</button></div>
                  <div class="row"><div class="grow"><div class="title">上次同步</div><div class="sub">${esc(formatTime(sync.last_sync))}</div></div><button class="btn small danger" data-action="bangumi-logout">退出</button></div>
                </div>
                <div class="divider"></div>
                <div class="toolbar">
                  <div class="searchbox grow"><input id="bangumi-token" type="password" placeholder="Bangumi Access Token" /></div>
                  <button class="btn primary" data-action="save-bangumi">保存</button>
                </div>
                <p class="muted small" style="margin-bottom:0">在 https://next.bgm.tv/demo/access-token 创建个人令牌。</p>
              </div>
              <div data-settings-pane="webdav" class="${state.settingsTab === "webdav" ? "" : "hidden"}">
                <div class="panel-head"><h3>WebDAV 同步</h3>${webdavStatus.enabled ? '<span class="badge good">已启用</span>' : '<span class="badge muted">未启用</span>'}</div>
                <div class="grid form-grid">
                  <label class="field" style="grid-column:1/-1"><span>WebDAV 地址</span><input id="webdav-url" type="text" value="${esc(webdavStatus.url || "")}" placeholder="https://dav.example.com/remote.php/dav/files/user" /></label>
                  <label class="field"><span>用户名</span><input id="webdav-user" type="text" value="${esc(webdavStatus.username || "")}" /></label>
                  <label class="field"><span>密码 / 应用授权码</span><input id="webdav-pass" type="password" placeholder="${webdavStatus.password_set ? "已设置，留空不修改" : "密码"}" /></label>
                  <label class="field" style="grid-column:1/-1"><span>同步方向</span><select id="webdav-direction">
                    <option value="download" ${(webdavStatus.sync_direction || "download") === "download" ? "selected" : ""}>云端 → 本地（默认）</option>
                    <option value="upload" ${webdavStatus.sync_direction === "upload" ? "selected" : ""}>本地 → 云端</option>
                  </select></label>
                </div>
                <div class="chips" style="margin-top:12px">
                  <label class="chip"><input id="webdav-enabled" type="checkbox" ${webdavStatus.enabled ? "checked" : ""} /> 启用同步</label>
                  <label class="chip"><input id="webdav-collect" type="checkbox" ${webdavStatus.sync_collectibles !== false ? "checked" : ""} /> 同步收藏状态</label>
                  <label class="chip"><input id="webdav-history" type="checkbox" ${webdavStatus.sync_history !== false ? "checked" : ""} /> 同步观看历史</label>
                  <span class="muted small" style="align-self:center">上次同步：${esc(formatTime(webdavStatus.last_sync))}</span>
                </div>
                <div class="dialog-actions" style="justify-content:flex-start;margin-top:14px">
                  <button class="btn primary" data-action="save-webdav">保存</button>
                  <button class="btn" data-action="webdav-sync">立即同步</button>
                </div>
                <p class="muted small" style="margin-bottom:0">使用 Kazumi 相同的 <span class="mono">/kazumiSync</span> 目录保存 uani 收藏快照，可在多个 uani 实例间通用。</p>
              </div>
              <div data-settings-pane="mirror" class="${state.settingsTab === "mirror" ? "" : "hidden"}">
                <div class="panel-head"><h3>Bangumi 镜像</h3><span class="badge muted">可添加多个</span></div>
                <p class="muted small">搜索、吐槽和详情会优先使用当前镜像，并并发尝试列表中的地址。</p>
                <div class="list">${bangumiMirrorRows(kazumiSettings.bangumi_mirrors || [], kazumiSettings.bangumi_mirror || (kazumiSettings.bangumi_mirrors || [])[0] || "")}</div>
                <div class="toolbar" style="margin-top:12px">
                  <div class="searchbox grow"><input id="bangumi-mirror-new" type="text" placeholder="https://next.bangumi.lat" /></div>
                  <button class="btn" data-action="add-bangumi-mirror">添加</button>
                  <button class="btn" data-action="use-bangumi-origin">原地址</button>
                </div>
                <p class="muted small" id="mirror-result" style="margin-bottom:0"></p>
              </div>
            </section>
          </section>

          <section class="settings-section" data-settings-section="source">
            <section class="panel" id="settings-source">
              <div class="panel-head">
                <h2>数据源</h2>
                <span class="badge ${sourceStatus.data_source ? "good" : "muted"}">${esc(sourceStatus.data_source_name || sourceStatus.data_source_label || "未设置")}</span>
                <div class="spacer"></div>
                <span class="muted small">下载器：${esc(sourceStatus.download_delegate || "-")}</span>
              </div>
              <p class="muted small">番剧详情页会使用当前数据源按番剧名称与别名搜索匹配种子，并交给已配置的下载器下载。</p>
              <div class="list">
                ${(sourceStatus.sites || []).map((site) => {
                  const active = site.id === sourceStatus.data_source;
                  return `<div class="row ${active ? "mirror-active" : ""}">
                    <div class="grow">
                      <div class="title">${esc(site.name || site.id)}${active ? ' <span class="badge good">当前使用</span>' : ""}</div>
                      <div class="sub mono">${esc(site.label || site.id)}</div>
                    </div>
                    <div class="actions">
                      ${active
                        ? '<span class="badge good">已启用</span>'
                        : `<button class="btn small" data-action="save-source" data-id="${esc(site.id)}">切换</button>`}
                    </div>
                  </div>`;
                }).join("") || '<div class="muted small">暂无可用数据源</div>'}
              </div>
              <p class="muted small" style="margin-bottom:0;color:#a15c00">切换数据源会清空当前数据源下的番剧缓存、订阅、字幕组与下载记录（与命令行 <span class="mono">uani source</span> 行为一致），请谨慎操作。</p>
            </section>
          </section>

          <section class="settings-section" data-settings-section="history">
            <section class="panel settings-history" id="settings-history">
              <div class="panel-head">
                <h2>历史记录</h2>
                <span class="badge muted">在线 · 缓存</span>
                <div class="spacer"></div>
                <button class="btn small" data-action="history-sync" title="与 WebDAV 同步观看历史">同步</button>
                <button class="btn small" data-action="history-refresh" title="重新加载观看记录">刷新</button>
                <button class="btn small danger ${state.history.manage ? "" : "hidden"}" id="history-clear" type="button" data-action="history-clear" title="清空全部观看历史">清空历史</button>
                <button class="btn small history-manage ${state.history.manage ? "is-active" : ""}" type="button" data-action="history-manage" title="${state.history.manage ? "退出管理" : "管理历史记录"}" aria-label="${state.history.manage ? "退出管理" : "管理历史记录"}" aria-pressed="${state.history.manage ? "true" : "false"}">${MANAGE_ICON}</button>
              </div>
              <p class="muted small settings-history-desc">按最近观看时间展示在线与缓存记录，可继续播放、搜索；进入管理后可删除单条或清空全部。</p>
              <div id="settings-history-body"><div class="loading is-inline"><span class="spin"></span><span>正在加载观看历史…</span></div></div>
            </section>
          </section>

          <section class="settings-section" data-settings-section="openlist">
            <section class="panel" id="settings-openlist">
              <div class="panel-head">
                <h2>OpenList 网盘</h2>
                <span class="badge ${openListStatus.enabled ? "good" : "muted"}">${openListStatus.enabled ? "已启用" : "未启用"}</span>
                <div class="spacer"></div>
                <button class="btn small" type="button" data-action="test-openlist" title="使用已保存的设置测试连接">测试已保存连接</button>
              </div>
              <p class="muted small">连接 OpenList（兼容 AList）后，可在「网盘」页面浏览目录、搜索并播放视频；开启自动匹配后，追番详情会按番剧名称查找 OpenList 中的剧集。</p>
              <div class="grid form-grid">
                <label class="field" style="grid-column:1/-1"><span>OpenList 地址</span><input id="openlist-url" type="text" value="${esc(openListStatus.url || "")}" placeholder="https://openlist.example.com" /></label>
                <label class="field" style="grid-column:1/-1"><span>Token</span><input id="openlist-token" type="password" autocomplete="off" placeholder="${openListStatus.token_set ? "已设置，留空不修改" : "在 OpenList 后台生成的令牌"}" /></label>
                <label class="field"><span>用户名（可选）</span><input id="openlist-user" type="text" value="${esc(openListStatus.username || "")}" placeholder="未填 Token 时使用账号密码登录" /></label>
                <label class="field"><span>密码（可选）</span><input id="openlist-pass" type="password" autocomplete="off" placeholder="${openListStatus.password_set ? "已设置，留空不修改" : "账号密码"}" /></label>
                <label class="field" style="grid-column:1/-1"><span>浏览根目录</span><input id="openlist-root" type="text" value="${esc(openListStatus.root || "/")}" placeholder="/" /></label>
              </div>
              <div class="chips" style="margin-top:12px">
                <label class="chip"><input id="openlist-enabled" type="checkbox" ${openListStatus.enabled ? "checked" : ""} /> 启用 OpenList</label>
                <label class="chip"><input id="openlist-automatch" type="checkbox" ${openListStatus.auto_match !== false ? "checked" : ""} /> 自动匹配追番</label>
                ${openListStatus.token_set ? '<label class="chip"><input id="openlist-clear-token" type="checkbox" /> 清除已保存的 Token</label>' : ""}
                <span class="muted small" style="align-self:center">Token 优先；留空 Token 时使用用户名 / 密码登录。</span>
              </div>
              <div class="dialog-actions" style="justify-content:flex-start;margin-top:14px">
                <button class="btn primary" type="button" data-action="save-openlist">保存</button>
                <button class="btn" type="button" data-action="go-openlist-page">打开网盘</button>
                <span class="muted small" id="openlist-test-result"></span>
              </div>
            </section>
          </section>

          <section class="settings-section" data-settings-section="files">
            <section class="panel settings-files" id="settings-files">
              <div class="panel-head">
                <h2>Kazumi 文件</h2>
                <span class="badge muted">下载 · 媒体 · 规则</span>
                <div class="spacer"></div>
                <button class="btn small" data-action="refresh" title="刷新文件和下载任务">刷新</button>
              </div>
              <p class="muted small settings-files-desc">下载的剧集保存在 <span class="mono">save_path/kazumi</span>。可在这里查看下载任务、播放或删除媒体文件、管理 Kazumi 规则与网络设置。</p>
              <div id="settings-files-body">
                <div class="loading is-inline"><span class="spin"></span><span>正在加载 Kazumi 文件…</span></div>
              </div>
            </section>
          </section>

          <section class="settings-section" data-settings-section="runtime">
            <section class="panel">
              <div class="panel-head"><h2>运行信息与升级</h2></div>
              <div class="list" id="upgrade-info">${upgradeInfoHTML(upgradeStatus)}</div>
              <div class="list">
                <div class="row"><div class="grow"><div class="title">前端</div><div class="sub">内置 Web UI</div></div></div>
                <div class="row"><div class="grow"><div class="title">日历订阅</div><div class="sub"><a class="mono" href="/resource/calendar.ics" target="_blank">/resource/calendar.ics</a></div></div></div>
                <div id="mcp-settings">${mcpSettingsHTML(mcpStatus)}</div>
              </div>
            </section>
          </section>

          <section class="settings-section" data-settings-section="data">
            <section class="panel">
              <div class="panel-head"><h2>管理令牌</h2><span class="badge ${state.token ? "good" : "bad"}">${state.token ? "已设置" : "未设置"}</span></div>
              <p class="muted small">用于调用管理 API。令牌只保存在浏览器 localStorage。</p>
              <div class="toolbar" style="margin-top:12px">
                <span class="muted small">${state.token ? "管理 API 可用" : "管理操作不可用"}</span>
                <div class="spacer" style="flex:1"></div>
                <button class="btn primary" data-action="open-token">修改令牌</button>
              </div>
            </section>
            <section class="panel">
              <div class="panel-head"><h2>缓存与数据</h2><span class="badge muted">本地</span></div>
              <div class="list">
                <div class="row"><div class="grow"><div class="title">缓存</div><div class="sub">导出 / 导入番剧详情、吐槽与时间表 / 推荐缓存；清理只影响缓存，保留追番、订阅与下载信息</div></div><div class="actions"><button class="btn small" data-action="export-cache">导出缓存</button><button class="btn small" data-action="import-cache">导入缓存</button><button class="btn small danger" data-action="clear-detail-cache">清理缓存</button></div></div>
              </div>
            </section>
          </section>
        </div>
      </div>
    `;
  }

  async function toggleMCP() {
    if (!state.mcp || !state.mcp.mcp_toggle) {
      toast("MCP 已被启动参数锁定，无法在 Web 中修改", "warn", 6000);
      return;
    }
    const enabled = !!state.mcp.mcp_enabled;
    showLoading(enabled ? "正在关闭 MCP…" : "正在启动 MCP…");
    try {
      const result = await api("/api/admin/http/settings", {
        method: "PATCH",
        body: { mcp_enabled: !enabled },
        admin: true,
      });
      state.mcp = result;
      const node = document.getElementById("mcp-settings");
      if (node) node.innerHTML = mcpSettingsHTML(result);
      toast(result.mcp_enabled ? "MCP 已启动" : "MCP 已关闭", "good");
    } catch (err) {
      if (!(err && err.cancelled)) toast(err.message || String(err), "bad", 6000);
    } finally {
      hideLoading();
    }
  }

  async function saveDataSource(id) {
    const target = String(id || "").trim();
    if (!target || target === state.source.data_source) return;
    const site = (state.source.sites || []).find((item) => item.id === target);
    const label = site ? (site.name || site.label || target) : target;
    if (!confirm(`切换到数据源「${label}」会清空当前数据源下的番剧缓存、订阅、字幕组与下载记录。\n\n确定继续吗？`)) return;
    showLoading(`正在切换数据源到 ${label}…`);
    try {
      const payload = await api("/api/admin/source", {
        method: "PATCH",
        body: { data_source: target },
        admin: true,
      });
      state.source = payload;
      state.subscriptions = [];
      state.calendar = {};
      toast(`数据源已切换为 ${payload.data_source_name || label}`, "good", 5000);
      await renderSettings();
    } catch (err) {
      if (!(err && err.cancelled)) toast(err.message || String(err), "bad", 7000);
    } finally {
      hideLoading();
    }
  }

  function applyUpgradeStatus(status = {}) {
    const node = document.getElementById("upgrade-info");
    if (node) node.innerHTML = upgradeInfoHTML(status);
  }

  async function checkUpgrade() {
    showLoading("正在检查 uani 更新…");
    try {
      const status = await api("/api/admin/upgrade", { admin: true, timeout: 45000 });
      applyUpgradeStatus(status || {});
      if (status && status.error) toast(`检查更新失败：${status.error}`, "warn", 6000);
      else if (status && status.updatable) toast(`发现新版本 ${status.latest}`, "good");
      else toast("已是最新版本", "good");
    } catch (err) {
      if (!(err && err.cancelled)) toast(err.message || String(err), "bad", 6000);
    } finally {
      hideLoading();
    }
  }

  async function syncUpgradeSource() {
    showLoading("正在同步 uani 源码…");
    try {
      const result = await api("/api/admin/upgrade/source", {
        method: "POST",
        body: { version: "latest" },
        admin: true,
        timeout: 600000,
      });
      toast(`源码 ${result.version} 已同步到 ${result.path}`, "good", 6000);
      const status = await api("/api/admin/upgrade", { admin: true, timeout: 45000 });
      applyUpgradeStatus(status || {});
    } catch (err) {
      if (!(err && err.cancelled)) toast(err.message || String(err), "bad", 6000);
    } finally {
      hideLoading();
    }
  }

  async function upgradeSelf() {
    const modeSelect = document.getElementById("upgrade-mode");
    const mode = modeSelect ? modeSelect.value : "remote";
    const versionInput = document.getElementById("upgrade-version");
    const version = (versionInput && versionInput.value.trim()) || "latest";
    const local = mode === "local";
    const prompt = local
      ? `将从本地源码构建并安装 uani ${version}，升级完成后需要重启 uani http。继续吗？`
      : `将通过 go install 升级 uani 到 ${version}，升级完成后需要重启 uani http。继续吗？`;
    if (!confirm(prompt)) return;
    showLoading(local ? "正在从本地源码构建 uani…" : "正在通过 go install 升级 uani…");
    try {
      const result = await api("/api/admin/upgrade", {
        method: "POST",
        body: { mode, version },
        admin: true,
        timeout: 900000,
      });
      hideLoading();
      const installed = result.version ? `uani ${result.version}` : "uani";
      const path = result.path ? `已安装到 ${result.path}。` : "";
      const source = result.source_error ? `源码同步失败：${result.source_error}。` : (result.source_version ? `源码已同步到 ${result.source_version}。` : "");
      const migration = result.migration_error ? `数据库迁移失败：${result.migration_error}。` : "";
      const warn = result.source_error || result.migration_error;
      showNotice("升级完成", `${installed} ${path}${source}${migration}重启 uani http 后生效。`, warn ? "warn" : "good");
    } catch (err) {
      hideLoading();
      toast(err.message || String(err), "bad", 8000);
    }
  }

  async function saveBangumiSettings() {
    const token = document.getElementById("bangumi-token").value.trim();
    const enabled = document.getElementById("bangumi-enabled").checked;
    if (!token) throw new Error("请输入 Bangumi Access Token");
    const types = (document.getElementById("bangumi-types")?.value || "")
      .split(",").map((value) => value.trim()).filter(Boolean);
    await api("/api/admin/bangumi/token", { method: "POST", body: { access_token: token }, admin: true });
    await api("/api/admin/bangumi/sync", { method: "PATCH", body: { sync_enabled: enabled, ...(types.length ? { sync_types: types } : {}) }, admin: true });
    toast("Bangumi 账号已保存", "good");
    await renderSettings();
  }

  function setSettingsTab(tab) {
    if (!["bangumi", "webdav", "mirror"].includes(tab)) tab = "bangumi";
    state.settingsTab = tab;
    $$("[data-action=\"settings-tab\"]").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
    $$("[data-settings-pane]").forEach((pane) => pane.classList.toggle("hidden", pane.dataset.settingsPane !== tab));
  }

  function bangumiMirrorRows(mirrors, active) {
    if (!(mirrors || []).length) return '<div class="muted small">当前使用默认镜像</div>';
    return mirrors.map((url) => {
      const isActive = url === active;
      return `<div class="row ${isActive ? "mirror-active" : ""}"><div class="grow"><div class="title mono">${esc(url)}</div><div class="sub">${isActive ? "当前使用" : "切换后优先使用此镜像"}</div></div><div class="actions">${isActive ? '<span class="badge good">当前使用</span>' : `<button class="btn small" data-action="use-bangumi-mirror" data-url="${esc(url)}">切换</button>`}<button class="btn small" data-action="test-bangumi-mirror" data-url="${esc(url)}">测试</button><button class="btn small danger" data-action="remove-bangumi-mirror" data-url="${esc(url)}">删除</button></div></div>`;
    }).join("");
  }

  async function setActiveBangumiMirror(url) {
    if (!url) throw new Error("镜像地址不能为空");
    const payload = await api("/api/admin/kazumi/settings", { method: "PATCH", body: { bangumi_mirror: url }, admin: true });
    state.activeMirror = payload.bangumi_mirror || url;
    toast("已切换 Bangumi 镜像", "good");
    if (state.route === "files") await refreshFiles("network");
    else if (state.route === "settings") await renderSettings();
  }

  async function persistBangumiMirrors() {
    const payload = await api("/api/admin/kazumi/settings", { method: "PATCH", body: { bangumi_mirrors: state.mirrors }, admin: true });
    state.mirrors = [...(payload.bangumi_mirrors || [])];
    state.activeMirror = payload.bangumi_mirror || state.mirrors[0] || "";
    if (state.route === "files") {
      await refreshFiles("network");
    } else if (state.route === "settings") {
      await renderSettings();
    }
  }

  async function addBangumiMirror(value) {
    const input = document.getElementById("bangumi-mirror-new");
    const url = String(value || (input && input.value) || "").trim();
    if (!url) throw new Error("请输入镜像地址");
    if (!/^https?:\/\//i.test(url)) throw new Error("镜像地址必须以 http:// 或 https:// 开头");
    if (!state.mirrors.includes(url)) state.mirrors.push(url);
    await persistBangumiMirrors();
    toast("镜像已添加", "good");
  }

  async function removeBangumiMirror(url) {
    state.mirrors = state.mirrors.filter((item) => item !== url);
    await persistBangumiMirrors();
    toast("镜像已删除", "good");
  }

  async function testBangumiMirror(url) {
    const input = document.getElementById("bangumi-mirror-new");
    const value = String(url || (input && input.value) || "").trim();
    const result = document.getElementById("mirror-result");
    if (result) result.textContent = "正在测试…";
    try {
      const payload = await api("/api/admin/kazumi/test-mirror", { method: "POST", body: { url: value }, admin: true });
      if (result) {
        if (payload.ok) {
          result.textContent = payload.warning
            ? `可用 · ${payload.latency_ms} ms（${payload.warning}）`
            : `可用 · ${payload.latency_ms} ms`;
        } else {
          result.textContent = `不可用：${payload.message}`;
        }
      }
    } catch (err) {
      if (result) result.textContent = `测试失败：${err.message}`;
    }
  }

  async function saveWebDAV() {
    const password = document.getElementById("webdav-pass").value;
    const body = {
      url: document.getElementById("webdav-url").value.trim(),
      username: document.getElementById("webdav-user").value,
      enabled: document.getElementById("webdav-enabled").checked,
      sync_collectibles: document.getElementById("webdav-collect").checked,
      sync_history: document.getElementById("webdav-history").checked,
      sync_direction: document.getElementById("webdav-direction").value,
    };
    if (password) body.password = password;
    await api("/api/admin/webdav", { method: "PATCH", body, admin: true });
    toast("WebDAV 设置已保存", "good");
    await renderSettings();
  }

  async function syncWebDAV() {
    showLoading("正在同步 WebDAV…");
    try {
      const direction = document.getElementById("webdav-direction").value;
      const payload = await api("/api/admin/webdav/sync", { method: "POST", body: { direction }, admin: true });
      toast(payload.message || "WebDAV 同步完成", "good");
      await renderSettings();
    } finally {
      hideLoading();
    }
  }

  async function syncFollows() {
    if (!state.token) {
      toast("请先在设置中填写管理令牌", "warn");
      return;
    }
    const select = document.getElementById("follow-sync-source");
    const source = (select && select.value) || state.followSyncSource || "both";
    state.followSyncSource = source;
    showLoading(`正在同步追番（${followSyncSourceLabel(source)}）…`);
    const messages = [];
    try {
      if (followSyncSourceIncludes(source, "webdav")) {
        const webdav = await api("/api/admin/webdav", { admin: true }).catch(() => null);
        if (webdav && webdav.enabled && webdav.url) {
          try {
            const payload = await api("/api/admin/webdav/sync", {
              method: "POST",
              body: { direction: webdav.sync_direction || "download" },
              admin: true,
            });
            messages.push(payload.message || "WebDAV 同步完成");
          } catch (err) {
            messages.push(`WebDAV 同步失败：${err.message || String(err)}`);
          }
        }
      }
      if (followSyncSourceIncludes(source, "bangumi")) {
        const bangumi = await api("/api/admin/bangumi/sync", { admin: true }).catch(() => null);
        if (bangumi && bangumi.token_configured) {
          try {
            const payload = await api("/api/admin/bangumi/sync", { method: "POST", body: {}, admin: true });
            const summary = payload.summary || {};
            messages.push(`Bangumi 同步完成：新增 ${summary.added || 0}，已存在 ${summary.existing || 0}`);
          } catch (err) {
            messages.push(`Bangumi 同步失败：${err.message || String(err)}`);
          }
        }
      }
    } finally {
      hideLoading();
    }
    if (!messages.length) {
      const missing = source === "webdav"
        ? "还没有启用 WebDAV 同步（需要填写地址并勾选启用）。"
        : source === "bangumi"
          ? "还没有配置 Bangumi Access Token。"
          : "还没有配置 Bangumi Access Token 或 WebDAV 同步。";
      showNotice("同步未执行", `${missing} 可前往「设置 → 同步与镜像」配置后重试。`, "warn");
      return;
    }
    const failed = messages.some((message) => message.includes("失败"));
    toast(messages.join("；"), failed ? "warn" : "good", 6200);
    if (!failed) await renderSubscriptions(true);
  }

  async function runBangumiSync() {
    toast("正在同步 Bangumi 追番…");
    const payload = await api("/api/admin/bangumi/sync", { method: "POST", body: {}, admin: true });
    const summary = payload.summary || {};
    toast(`同步完成：新增 ${summary.added || 0}，已存在 ${summary.existing || 0}`, "good");
  }

  async function bangumiLogout() {
    if (!confirm("退出 Bangumi 账号并关闭自动同步？")) return;
    await api("/api/admin/bangumi/token", { method: "DELETE", admin: true });
    toast("已退出 Bangumi", "good");
    await renderSettings();
  }

  // ---------- token ----------
  function updateTokenChip() {
    const dot = document.getElementById("token-dot");
    const label = document.getElementById("token-label");
    const dotTop = document.getElementById("token-dot-top");
    const chip = document.getElementById("token-chip");
    const chipTop = document.getElementById("token-chip-top");
    const text = state.token ? "管理令牌已设置" : "未设置管理令牌";
    if (dot) dot.classList.toggle("ok", !!state.token);
    if (dotTop) dotTop.classList.toggle("ok", !!state.token);
    if (label) label.textContent = text;
    if (chip) chip.title = text;
    if (chipTop) chipTop.title = text;
  }

  function openTokenDialog() {
    tokenInput.value = state.token;
    openDialog(tokenDialog);
  }

  document.getElementById("modal-close").addEventListener("click", () => closeDialog(modal));
  document.getElementById("notice-ok").addEventListener("click", () => closeDialog(noticeDialog));
  document.getElementById("image-close").addEventListener("click", () => closeDialog(imageDialog));
  imageDialog.addEventListener("click", (event) => {
    if (event.target === imageDialog) closeDialog(imageDialog);
  });
  modal.addEventListener("close", () => { stopVideoPlayback(); stopWatchDownloadPolling(); unlockDetailScroll(true); modalBody.classList.remove("player-mode", "player-immersive"); modal.classList.remove("player-mode", "player-immersive", "detail-fullscreen", "picker-mode"); });
  document.getElementById("token-chip").addEventListener("click", openTokenDialog);
  const tokenChipTop = document.getElementById("token-chip-top");
  if (tokenChipTop) tokenChipTop.addEventListener("click", openTokenDialog);
  document.getElementById("token-cancel").addEventListener("click", () => closeDialog(tokenDialog));
  document.getElementById("token-form").addEventListener("submit", (event) => {
    event.preventDefault();
    state.token = tokenInput.value.trim();
    if (state.token) localStorage.setItem("uani_token", state.token);
    else localStorage.removeItem("uani_token");
    updateTokenChip();
    closeDialog(tokenDialog);
    toast("管理令牌已保存", "good");
    renderRoute(true);
  });

  document.getElementById("menu-toggle").addEventListener("click", () => setSidebarOpen(!sidebar.classList.contains("open")));
  const navEl = document.getElementById("nav");
  if (navEl) {
    navEl.addEventListener("click", (event) => {
      const item = event.target.closest ? event.target.closest(".nav-item") : null;
      if (!item) return;
      $$(".nav-item.label-visible").forEach((el) => { if (el !== item) el.classList.remove("label-visible"); });
      item.classList.add("label-visible");
      if (navLabelTimer) clearTimeout(navLabelTimer);
      navLabelTimer = setTimeout(() => {
        item.classList.remove("label-visible");
        navLabelTimer = null;
      }, 2400);
    });
  }
  $$(".js-nav-search").forEach((entry) => {
    entry.addEventListener("click", (event) => {
      // 推荐页共用番剧搜索：点搜索入口时直接聚焦推荐页的搜索框。
      if (state.route === "recommend") {
        const recommendInput = document.getElementById("recommend-search");
        if (recommendInput) {
          event.preventDefault();
          recommendInput.focus();
          try { recommendInput.select(); } catch (_) {}
          return;
        }
      }
      if (state.route !== "search") return;
      event.preventDefault();
      const input = document.getElementById("search-input");
      if (input) { input.focus(); try { input.select(); } catch (_) {} }
    });
  });
  const sidebarScrim = document.getElementById("sidebar-scrim");
  if (sidebarScrim) sidebarScrim.addEventListener("click", () => setSidebarOpen(false));
  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) setSidebarOpen(false);
  });
  document.addEventListener("click", (event) => {
    if (window.innerWidth <= 900 && sidebar.classList.contains("open") && !sidebar.contains(event.target) && event.target.id !== "menu-toggle") {
      setSidebarOpen(false);
    }
  });

  window.addEventListener("hashchange", () => renderRoute());
  window.addEventListener("DOMContentLoaded", () => {
    updateTokenChip();
    if (!location.hash) location.hash = "#/subscriptions";
    renderRoute();
  });
})();
