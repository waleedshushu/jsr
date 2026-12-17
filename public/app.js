// ===== جِسر — منطق الواجهة v3 =====
"use strict";

// ---------- أدوات عامة ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const icon = (id, cls = "") => `<svg class="${cls}"><use href="#${id}"/></svg>`;
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function api(url, opts = {}) {
  if (typeof Motion !== "undefined") Motion.busy(true);
  try { return await apiRaw(url, opts); } finally { if (typeof Motion !== "undefined") Motion.busy(false); }
}
async function apiRaw(url, opts = {}) {
  const init = { method: opts.method || "GET", headers: {} };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, init);
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (res.status === 401 && url !== "/api/login") {
    showLogin();
    throw new Error(data.error || "انتهت الجلسة");
  }
  if (!res.ok || data.ok === false) throw new Error(data.error || "حدث خطأ غير متوقع");
  return data;
}

function formatSize(b) {
  if (b == null) return "";
  return "\u2066" + rawSize(b) + "\u2069"; // عزل اتجاه الأرقام داخل النص العربي
}
function rawSize(b) {
  if (b < 1024) return b + " B";
  if (b < 1048576) return (b / 1024).toFixed(1) + " KB";
  if (b < 1073741824) return (b / 1048576).toFixed(1) + " MB";
  return (b / 1073741824).toFixed(2) + " GB";
}
const arNum = new Intl.NumberFormat("ar-SA-u-nu-latn");
function formatTime(ms) {
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "الآن";
  if (mins < 60) return `قبل ${mins} د`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `قبل ${h} س`;
  const d = Math.floor(h / 24);
  if (d === 1) return "أمس";
  if (d < 7) return `قبل ${d} أيام`;
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short", year: "numeric" }).format(ms);
}
function formatFull(ms) {
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(ms);
}
function timeLeft(ms) {
  const d = ms - Date.now();
  if (d <= 0) return "قريبًا";
  const h = Math.round(d / 3600000);
  if (h < 24) return `${h} س`;
  return `${Math.round(h / 24)} يوم`;
}

// ---------- أنواع الملفات ----------
const KINDS = {
  pdf: { label: "PDF", ext: ["pdf"], tag: "PDF" },
  excel: { label: "إكسل", ext: ["xls", "xlsx", "xlsm", "xlsb", "csv", "ods"], tag: "XLS" },
  word: { label: "وورد", ext: ["doc", "docx", "docm", "rtf", "odt"], tag: "DOC" },
  powerpoint: { label: "عروض", ext: ["ppt", "pptx", "pptm", "odp"], tag: "PPT" },
  image: { label: "صور", ext: ["jpg", "jpeg", "png", "gif", "webp", "svg", "heic", "bmp"] },
  video: { label: "فيديو", ext: ["mp4", "mov", "avi", "mkv", "webm"], tag: "VID" },
  audio: { label: "صوت", ext: ["mp3", "wav", "m4a", "ogg"], tag: "AUD" },
  archive: { label: "مضغوط", ext: ["zip", "rar", "7z", "tar", "gz"], tag: "ZIP" },
};
const MACRO_EXT = ["xlsm", "xlsb", "docm", "pptm", "bas"];
const PREVIEW_EXT = ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "pdf", "mp4", "mov", "webm", "mp3", "wav", "ogg", "m4a", "txt", "csv", "json", "md", "log"];
const extOf = (n) => (n.includes(".") ? n.split(".").pop().toLowerCase() : "");
function kindOf(name) {
  const e = extOf(name);
  for (const [k, d] of Object.entries(KINDS)) if (d.ext.includes(e)) return k;
  return "other";
}
const fileUrl = (f, kind = "download") => `/${kind}/${encodeURIComponent(f.owner)}/${encodeURIComponent(f.storedName)}`;
function fileIconHtml(f) {
  const k = kindOf(f.name);
  if (k === "image") return `<div class="file-icon ft-image"><img class="file-thumb" src="${fileUrl(f, "view")}" alt="" loading="lazy" /></div>`;
  const t = KINDS[k] && KINDS[k].tag;
  const ext = extOf(f.name).toUpperCase().slice(0, 4);
  return `<div class="file-icon ft-${k}">${t ? esc(ext || t) : icon("i-files")}</div>`;
}

// ---------- الحالة ----------
const state = {
  me: null,
  config: {},
  files: [],
  accounts: [],
  selected: new Set(),
  filter: { q: "", type: "all", owner: "all", sort: store.get("jisr-sort", "new") },
  layout: store.get("jisr-layout", "list"),
  fresh: new Set(),
  collapsed: new Set(),
  unread: 0,
  loaded: false,
};
const keyOf = (f) => `${f.owner}/${f.storedName}`;
const findFile = (k) => state.files.find((f) => keyOf(f) === k);

// ---------- الإشعارات المنبثقة ----------
function toast(msg, type = "", action) {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  const ic = type === "ok" ? "i-check" : type === "err" ? "i-warn" : "i-upload";
  el.innerHTML = `${icon(ic)}<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement("button");
    b.className = "t-act";
    b.textContent = action.label;
    b.onclick = (e) => { e.stopPropagation(); action.fn(); el.remove(); };
    el.appendChild(b);
  }
  const ttl = action ? 6000 : 3800;
  el.style.setProperty("--ttl", ttl + "ms");
  Craft.stackAdd(el, ttl);
}

// ---------- النوافذ ----------
let modalResolve = null;
function openModal({ title, body, actions = [], onOpen }) {
  const m = $("#modal");
  $("#modal-title").textContent = title;
  const b = $("#modal-body");
  if (typeof body === "string") b.innerHTML = body; else { b.innerHTML = ""; b.appendChild(body); }
  const foot = $("#modal-foot");
  foot.innerHTML = "";
  return new Promise((resolve) => {
    modalResolve = resolve;
    actions.forEach((a) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = a.cls || "ghost-btn small";
      btn.textContent = a.label;
      btn.onclick = async () => {
        if (a.handler) {
          btn.disabled = true;
          try { const r = await a.handler(); if (r === false) { btn.disabled = false; return; } closeModal(r === undefined ? true : r); }
          catch (e) { btn.disabled = false; toast(e.message, "err"); }
        } else closeModal(a.value);
      };
      foot.appendChild(btn);
    });
    m.classList.remove("hidden");
    if (onOpen) onOpen(b);
    const first = b.querySelector("input, select, textarea") || foot.querySelector(".primary-btn, .danger-btn");
    if (first) setTimeout(() => first.focus(), 30);
  });
}
function closeModal(v) {
  $("#modal").classList.add("hidden");
  if (modalResolve) { const r = modalResolve; modalResolve = null; r(v); }
}
$$("#modal [data-close]").forEach((el) => el.addEventListener("click", () => closeModal(null)));
$("#modal").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.tagName === "INPUT") {
    const p = $("#modal-foot .primary-btn, #modal-foot .danger-btn");
    if (p) { e.preventDefault(); p.click(); }
  }
});

function confirmDialog(title, text, okLabel = "تأكيد", danger = true) {
  return openModal({
    title,
    body: `<p>${text}</p>`,
    actions: [
      { label: okLabel, cls: danger ? "danger-btn" : "primary-btn small", value: true },
      { label: "إلغاء", value: false },
    ],
  });
}

// ---------- كلمة المرور: إظهار/إخفاء ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest(".pw-toggle");
  if (!t) return;
  const input = document.getElementById(t.dataset.target);
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  t.querySelector("use").setAttribute("href", show ? "#i-eye-off" : "#i-eye");
});

// ---------- الوضع الليلي ----------
function syncThemeColor() {
  $('meta[name="theme-color"]').content = document.documentElement.classList.contains("dark") ? "#0E1B26" : "#FBF8F2";
}
syncThemeColor();
$("#theme-toggle").addEventListener("click", (e) => {
  Craft.themeWipe(e.currentTarget, () => {
    const dark = document.documentElement.classList.toggle("dark");
    store.set("jisr-theme2", dark ? "dark" : "light");
    syncThemeColor();
  });
});

// ---------- الساعة ----------
function updateClock() {
  const now = new Date();
  $("#clock-time").textContent = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit" }).format(now);
  $("#clock-greg").textContent = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
  $("#clock-hijri").textContent = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", year: "numeric" }).format(now);
  const h = now.getHours();
  $("#greeting").textContent = (h < 12 ? "صباح الخير" : "مساء الخير") + (state.me ? `، ${state.me.username}` : "");
}
setInterval(updateClock, 15000);

// ---------- الدخول ----------
function showLogin() {
  $("#app-root").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
  if (socket) socket.disconnect();
  setTimeout(() => $("#login-username").focus(), 50);
}

async function checkSession() {
  try {
    const res = await fetch("/api/me");
    const data = await res.json();
    if (data.user) { state.me = data.user; await enterApp(); }
    else showLogin();
  } catch (e) { showLogin(); }
  Motion.hideSplash();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#login-error");
  err.classList.add("hidden");
  const btn = $("#login-btn");
  const card = $("#login-form");
  Motion.btnState(btn, "loading", "جاري الدخول…");
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: { username: $("#login-username").value.trim(), password: $("#login-password").value, remember: $("#remember-me").checked },
    });
    state.me = data.user;
    $("#login-password").value = "";
    const h = await Motion.loginSuccess(card, btn, state.me.username);
    const ready = enterApp();
    await Motion.revealApp(h, $("#app-root"));
    await ready;
    Motion.btnState(btn, "idle");
  } catch (ex) {
    Motion.btnState(btn, "idle");
    err.textContent = ex.message === "Failed to fetch" ? "تعذر الاتصال بالخادم — قد يكون يستيقظ، حاول بعد لحظات" : ex.message;
    err.classList.remove("hidden");
    Motion.shake(card);
    $("#login-password").select();
  }
});

$("#logout-btn").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  location.hash = "";
  location.reload();
});

// قائمة المستخدم
$("#user-chip").addEventListener("click", (e) => {
  e.stopPropagation();
  const d = $("#user-dropdown");
  d.classList.toggle("hidden");
  $("#user-chip").setAttribute("aria-expanded", String(!d.classList.contains("hidden")));
});
document.addEventListener("click", () => $("#user-dropdown").classList.add("hidden"));
$('#user-dropdown [data-action="shortcuts"]').addEventListener("click", showShortcuts);

async function enterApp() {
  $("#login-screen").classList.add("hidden");
  $("#app-root").classList.remove("hidden");
  const admin = state.me.role === "admin";
  document.body.classList.toggle("is-admin", admin);
  $("#user-label").textContent = state.me.username;
  $("#user-role").textContent = admin ? "أدمن" : "ضيف";
  $("#user-avatar").textContent = state.me.username.slice(0, 1).toUpperCase();
  updateClock();
  try {
    state.config = await api("/api/config");
    $("#max-file-label").textContent = arNum.format(state.config.maxFileMb);
    if (admin && !state.config.persistent && store.get("jisr-banner-hidden", "") !== "1") $("#storage-banner").classList.remove("hidden");
  } catch (e) {}
  if (admin) await loadAccounts();
  initRealtime();
  await loadFiles();
  loadQuota();
  route();
}

$("#dismiss-banner").addEventListener("click", () => {
  $("#storage-banner").classList.add("hidden");
  store.set("jisr-banner-hidden", "1");
});

// ---------- التنقل (روابط #/...) ----------
const VIEWS = ["home", "files", "admin", "activity", "account"];
const ADMIN_VIEWS = ["admin", "activity"];
const TITLES = { home: "الرئيسية", files: "الملفات", admin: "الحسابات", activity: "النشاط", account: "حسابي" };
let currentView = "home";

let routed = false;
const motionToggle = $("#motion-toggle");
motionToggle.checked = !document.documentElement.classList.contains("no-motion");
motionToggle.addEventListener("change", () => {
  document.documentElement.classList.toggle("no-motion", !motionToggle.checked);
  store.set("jisr-motion", motionToggle.checked ? "on" : "off");
  toast(motionToggle.checked ? "تم تشغيل الحركات" : "تم إيقاف الحركات", "ok");
});
function route() {
  if (!state.me) return;
  let name = (location.hash.replace(/^#\/?/, "") || "home").split("?")[0];
  if (!VIEWS.includes(name) || (ADMIN_VIEWS.includes(name) && state.me.role !== "admin")) name = "home";
  const prev = currentView;
  currentView = name;
  $$("[data-view]").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
  Motion.moveNavPill();
  Motion.moveBottomPill();
  updateTitle();
  const apply = () => {
    VIEWS.forEach((v) => $(`#view-${v}`).classList.toggle("hidden", v !== name));
    window.scrollTo({ top: 0 });
    if (name === "files") renderFiles();
    const view = $(`#view-${name}`);
    Motion.enterView(view);
    // صفوف الملفات تتضح من الضبابية واحدًا بعد الآخر، مثل النمط ب
    if (name === "files") Motion.blurIn($$("#files-list .file-row, #files-list .owner-group"), 120, 40);
    if (name === "home") setTimeout(() => Craft.odometer($("#home-stats")), 150);
    if (name === "admin") loadAdmin();
    if (name === "activity") loadActivity();
  };
  if (prev && prev !== name && routed) Motion.blurSwap($(`#view-${prev}`), apply);
  else apply();
  routed = true;
}
window.addEventListener("hashchange", route);
window.addEventListener("resize", () => { Motion.moveNavPill(); Motion.moveBottomPill(); });
const go = (v) => { location.hash = `#/${v}`; };

function updateTitle() {
  const n = state.unread;
  document.title = `${n ? `(${n}) ` : ""}${TITLES[currentView] || ""} — جِسر`;
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { state.unread = 0; updateTitle(); }
});

// ---------- الاتصال اللحظي ----------
let socket = null;
function initRealtime() {
  if (socket) socket.disconnect();
  socket = io();
  const st = $("#conn-status");
  socket.on("connect", () => { st.className = "status online"; $("#conn-label").textContent = "متصل"; });
  socket.on("disconnect", () => { st.className = "status offline"; $("#conn-label").textContent = "غير متصل"; });
  socket.on("files-changed", async (p = {}) => {
    await loadFiles(true);
    loadQuota();
    if (currentView === "admin") loadAdmin();
    if (p.by && p.by !== state.me.username) {
      if (p.action === "upload") {
        const where = p.owner && p.owner !== p.by ? ` إلى ${p.owner}` : "";
        toast(`${p.by} رفع ${p.count > 1 ? `${p.count} ملفات` : `«${(p.names || [""])[0]}»`}${where}`, "", { label: "عرض", fn: () => go("files") });
        if (document.hidden) { state.unread += p.count || 1; updateTitle(); }
      } else if (p.action === "move" || p.action === "copy") {
        toast(`${p.by} ${p.action === "move" ? "نقل" : "نسخ"} ${p.count} ملف إلى ${p.owner}`);
      }
    }
  });
}

// ---------- الحصة ----------
async function loadQuota() {
  try {
    const d = await api("/api/quota");
    const fill = $("#quota-fill");
    if (d.unlimited) {
      fill.style.width = "100%";
      fill.classList.remove("warn");
      $("#quota-label").textContent = `${formatSize(d.usedBytes)} · بلا حد`;
    } else {
      const pct = Math.min(100, Math.round((d.usedBytes / d.quotaBytes) * 100));
      fill.style.width = pct + "%";
      fill.classList.toggle("warn", pct >= 85);
      $("#quota-label").textContent = `${formatSize(d.usedBytes)} من ${formatSize(d.quotaBytes)}`;
    }
  } catch (e) {}
}

// ---------- الحسابات (للأدمن) ----------
async function loadAccounts() {
  try {
    const d = await api("/api/accounts");
    state.accounts = d.accounts.map((a) => a.username).sort((a, b) => (a === state.me.username ? -1 : b === state.me.username ? 1 : a.localeCompare(b)));
  } catch (e) { state.accounts = [state.me.username]; }
  const up = $("#upload-owner");
  const cur = up.value;
  up.innerHTML = state.accounts.map((u) => `<option value="${esc(u)}">${esc(u)}${u === state.me.username ? " (أنا)" : ""}</option>`).join("");
  if (state.accounts.includes(cur)) up.value = cur;
  const of = $("#owner-filter");
  const cf = state.filter.owner;
  of.innerHTML = `<option value="all">كل الحسابات</option>` + state.accounts.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
  of.value = state.accounts.includes(cf) ? cf : "all";
}

// ---------- الملفات ----------
async function loadFiles(silent) {
  try {
    const before = new Set(state.files.map(keyOf));
    state.files = await api("/api/files");
    if (state.loaded) state.files.forEach((f) => { if (!before.has(keyOf(f))) state.fresh.add(keyOf(f)); });
    state.loaded = true;
    for (const k of [...state.selected]) if (!findFile(k)) state.selected.delete(k);
  } catch (e) { if (!silent) toast(e.message, "err"); }
  $("#files-skeleton").classList.add("hidden");
  renderAll();
  setTimeout(() => state.fresh.clear(), 2600);
}

function filtered() {
  const { q, type, owner, sort } = state.filter;
  const qq = q.trim().toLowerCase();
  let list = state.files.filter((f) =>
    (type === "all" || kindOf(f.name) === type) &&
    (owner === "all" || f.owner === owner) &&
    (!qq || f.name.toLowerCase().includes(qq) || (f.note || "").toLowerCase().includes(qq))
  );
  const by = {
    new: (a, b) => b.uploadedAt - a.uploadedAt,
    old: (a, b) => a.uploadedAt - b.uploadedAt,
    name: (a, b) => a.name.localeCompare(b.name, "ar"),
    big: (a, b) => b.size - a.size,
    small: (a, b) => a.size - b.size,
  }[sort] || ((a, b) => b.uploadedAt - a.uploadedAt);
  return list.sort(by);
}

function fileRowHtml(f, opts = {}) {
  const k = keyOf(f);
  const e = extOf(f.name);
  const isAdmin = state.me.role === "admin";
  const tags = [];
  if (MACRO_EXT.includes(e)) tags.push(`<span class="tag macro" title="يحتوي على ماكرو — شغّله من نسخة محلية">ماكرو</span>`);
  if (f.expiresAt) tags.push(`<span class="tag exp" title="يُحذف تلقائيًا ${esc(formatFull(f.expiresAt))}">${icon("i-clock")}${timeLeft(f.expiresAt)}</span>`);
  if (isAdmin && opts.showOwner) tags.push(`<span class="tag owner">${esc(f.owner)}</span>`);
  const canPrev = PREVIEW_EXT.includes(e);
  return `
  <div class="file-row${state.selected.has(k) ? " selected" : ""}${state.fresh.has(k) ? " fresh" : ""}" data-key="${esc(k)}">
    ${opts.noCheck ? "" : `<label class="row-check" title="تحديد"><input type="checkbox" data-select ${state.selected.has(k) ? "checked" : ""} aria-label="تحديد ${esc(f.name)}" /></label>`}
    ${fileIconHtml(f)}
    <div class="file-meta">
      <p class="file-name"><span class="nm" data-act="${canPrev ? "preview" : "info"}" title="${esc(f.name)}">${esc(f.name)}</span>${tags.join("")}</p>
      <p class="file-sub"><span class="ltr">${formatSize(f.size)}</span><span class="sep">·</span><span title="${esc(formatFull(f.uploadedAt))}">${formatTime(f.uploadedAt)}</span>${f.uploadedBy && f.uploadedBy !== f.owner ? `<span class="sep">·</span><span>من ${esc(f.uploadedBy)}</span>` : ""}</p>
      ${f.note ? `<p class="note-line">${icon("i-note")}<span>${esc(f.note)}</span></p>` : ""}
    </div>
    <div class="file-actions">
      ${canPrev ? `<button class="icon-btn hide-sm" data-act="preview" title="معاينة" aria-label="معاينة">${icon("i-eye")}</button>` : ""}
      <a class="icon-btn dl" href="${fileUrl(f)}" title="تنزيل" aria-label="تنزيل ${esc(f.name)}" data-act="download">${icon("i-download")}</a>
      <button class="icon-btn" data-act="menu" title="المزيد" aria-label="خيارات ${esc(f.name)}" aria-haspopup="true">${icon("i-more")}</button>
    </div>
  </div>`;
}

function renderChips() {
  const counts = { all: 0 };
  state.files.forEach((f) => {
    if (state.filter.owner !== "all" && f.owner !== state.filter.owner) return;
    counts.all++;
    const k = kindOf(f.name);
    counts[k] = (counts[k] || 0) + 1;
  });
  const defs = [["all", "الكل"], ...Object.entries(KINDS).map(([k, d]) => [k, d.label]), ["other", "أخرى"]];
  $("#type-chips").innerHTML = defs
    .filter(([k]) => k === "all" || counts[k])
    .map(([k, l]) => `<button class="chip${state.filter.type === k ? " active" : ""}" data-type="${k}">${l} <b>${arNum.format(counts[k] || 0)}</b></button>`)
    .join("");
}

function renderFiles() {
  const list = filtered();
  const box = $("#files-list");
  box.className = `files-list ${state.layout === "grid" ? "grid" : ""}`;
  box.classList.toggle("selecting", state.selected.size > 0);
  $("#files-count").textContent = arNum.format(list.length);
  renderChips();
  $$(".view-toggle .icon-btn").forEach((b) => b.classList.toggle("active", b.dataset.layout === state.layout));

  const isAdmin = state.me.role === "admin";
  if (isAdmin && state.filter.owner === "all" && state.accounts.length > 1 && state.filter.sort !== "big" && state.filter.sort !== "small") {
    const groups = {};
    list.forEach((f) => (groups[f.owner] = groups[f.owner] || []).push(f));
    const owners = Object.keys(groups).sort((a, b) => (a === state.me.username ? -1 : b === state.me.username ? 1 : a.localeCompare(b)));
    box.className = "";
    box.innerHTML = owners.map((o) => {
      const fs = groups[o];
      const bytes = fs.reduce((s, f) => s + f.size, 0);
      return `<section class="owner-group${state.collapsed.has(o) ? " collapsed" : ""}" data-owner="${esc(o)}">
        <button class="owner-head" type="button" data-toggle-owner="${esc(o)}" aria-expanded="${!state.collapsed.has(o)}">${icon("i-files")}<b>${esc(o)}</b>${o === state.me.username ? " (أنا)" : ""}<small>${arNum.format(fs.length)} ملف · ${formatSize(bytes)}</small></button>
        <div class="files-list ${state.layout === "grid" ? "grid" : ""}">${fs.map((f) => fileRowHtml(f)).join("")}</div>
      </section>`;
    }).join("");
  } else {
    box.innerHTML = list.map((f) => fileRowHtml(f, { showOwner: isAdmin && state.filter.owner === "all" })).join("");
  }

  const empty = list.length === 0;
  $("#empty-state").classList.toggle("hidden", !empty);
  if (empty) {
    const searching = state.filter.q || state.filter.type !== "all" || state.filter.owner !== "all";
    $("#empty-title").textContent = searching ? "لا توجد نتائج مطابقة" : "لا توجد ملفات بعد";
    $("#empty-sub").textContent = searching ? "جرّب كلمة أخرى أو أزل التصفية" : "ارفع أول ملف من الرئيسية وسيظهر هنا فورًا";
    $("#empty-cta").textContent = searching ? "إزالة التصفية" : "رفع ملف";
    $("#empty-cta").onclick = searching ? (e) => { e.preventDefault(); resetFilters(); } : null;
  }
  renderSelectBar();
}

function renderRecent() {
  const list = [...state.files].sort((a, b) => b.uploadedAt - a.uploadedAt).slice(0, 5);
  $("#recent-list").innerHTML = list.length
    ? list.map((f) => fileRowHtml(f, { noCheck: true, showOwner: state.me.role === "admin" })).join("")
    : `<p class="muted">لا توجد ملفات بعد — ارفع أول ملف من الأعلى.</p>`;
}

function renderStats() {
  const mine = state.files.filter((f) => f.owner === state.me.username);
  const bytes = mine.reduce((s, f) => s + f.size, 0);
  const week = mine.filter((f) => Date.now() - f.uploadedAt < 7 * 86400000).length;
  const exp = state.files.filter((f) => f.expiresAt).length;
  // نعيد الرسم فقط إذا تغيّرت الأرقام، ثم تدور الأرقام الجديدة
  const sig = [mine.length, bytes, week, exp].join("|");
  if (sig === renderStats.sig) return;
  renderStats.sig = sig;
  setTimeout(() => { if (currentView === "home") Craft.odometer($("#home-stats")); }, 0);
  $("#home-stats").innerHTML = `
    <div class="stat"><span class="stat-ic">${icon("i-files")}</span><div><b>${arNum.format(mine.length)}</b><small>ملفاتي</small></div></div>
    <div class="stat"><span class="stat-ic c">${icon("i-download")}</span><div><b>${formatSize(bytes)}</b><small>المساحة المستخدمة</small></div></div>
    <div class="stat"><span class="stat-ic g">${icon("i-upload")}</span><div><b>${arNum.format(week)}</b><small>رُفعت هذا الأسبوع</small></div></div>
    <div class="stat"><span class="stat-ic r">${icon("i-clock")}</span><div><b>${arNum.format(exp)}</b><small>بحذف تلقائي</small></div></div>`;
}

function renderAll() {
  $("#nav-files-count").textContent = state.files.length ? arNum.format(state.files.length) : "";
  renderStats();
  renderRecent();
  renderFiles();
}

function resetFilters() {
  state.filter.q = ""; state.filter.type = "all"; state.filter.owner = "all";
  $("#files-search").value = "";
  $("#owner-filter").value = "all";
  renderFiles();
}

// أدوات الملفات
let searchT;
$("#files-search").addEventListener("input", (e) => {
  clearTimeout(searchT);
  searchT = setTimeout(() => { state.filter.q = e.target.value; renderFiles(); }, 120);
});
$("#sort-select").value = state.filter.sort;
$("#sort-select").addEventListener("change", (e) => { state.filter.sort = e.target.value; store.set("jisr-sort", e.target.value); renderFiles(); });
$("#owner-filter").addEventListener("change", (e) => { state.filter.owner = e.target.value; state.filter.type = "all"; renderFiles(); });
$("#type-chips").addEventListener("click", (e) => {
  const c = e.target.closest(".chip");
  if (!c) return;
  state.filter.type = c.dataset.type;
  renderFiles();
});
$$(".view-toggle .icon-btn").forEach((b) => b.addEventListener("click", () => {
  state.layout = b.dataset.layout;
  store.set("jisr-layout", state.layout);
  renderFiles();
}));

// التفاعل مع صفوف الملفات (تفويض واحد للصفحة كلها)
document.addEventListener("click", (e) => {
  const tg = e.target.closest("[data-toggle-owner]");
  if (tg) {
    const o = tg.dataset.toggleOwner;
    state.collapsed.has(o) ? state.collapsed.delete(o) : state.collapsed.add(o);
    renderFiles();
    return;
  }
  const row = e.target.closest(".file-row");
  if (!row || !row.dataset.key) return;
  const f = findFile(row.dataset.key);
  if (!f) return;
  if (e.target.matches("[data-select]")) {
    toggleSelect(row.dataset.key, e.target.checked, e.shiftKey);
    return;
  }
  const act = e.target.closest("[data-act]");
  if (!act) return;
  const a = act.dataset.act;
  if (a === "download") { e.preventDefault(); Motion.downloadFx(act, f.name); Premium.download(fileUrl(f), f.name, f.size); return; }
  e.preventDefault();
  if (a === "preview") openPreview(f);
  else if (a === "info") showInfo(f);
  else if (a === "menu") openFileMenu(f, act);
});

// إجراءات سحب الصف في الجوال
window.JisrActions = {
  download: (k) => { const f = findFile(k); if (f) Premium.download(fileUrl(f), f.name, f.size); },
  share: (k) => { const f = findFile(k); if (f) shareDialog(f); },
  delete: (k) => { const f = findFile(k); if (f) deleteOne(f); },
};

// ---------- التحديد ----------
let lastSelected = null;
function toggleSelect(k, on, range) {
  if (range && lastSelected) {
    const keys = filtered().map(keyOf);
    const [a, b] = [keys.indexOf(lastSelected), keys.indexOf(k)].sort((x, y) => x - y);
    if (a >= 0 && b >= 0) keys.slice(a, b + 1).forEach((x) => (on ? state.selected.add(x) : state.selected.delete(x)));
  } else on ? state.selected.add(k) : state.selected.delete(k);
  lastSelected = k;
  renderFiles();
}
function renderSelectBar() {
  const n = state.selected.size;
  $("#select-bar").classList.toggle("hidden", n === 0);
  $("#select-count").textContent = `${arNum.format(n)} محدد`;
  const vis = filtered();
  $("#select-all").checked = n > 0 && vis.every((f) => state.selected.has(keyOf(f)));
}
$("#select-all").addEventListener("change", (e) => {
  filtered().forEach((f) => (e.target.checked ? state.selected.add(keyOf(f)) : state.selected.delete(keyOf(f))));
  renderFiles();
});
$("#clear-selection").addEventListener("click", () => { state.selected.clear(); renderFiles(); });
const selectedItems = () => [...state.selected].map(findFile).filter(Boolean).map((f) => ({ owner: f.owner, storedName: f.storedName }));

$$("[data-bulk]").forEach((b) => b.addEventListener("click", () => runBulk(b.dataset.bulk, selectedItems())));

async function runBulk(action, items) {
  if (!items.length) return;
  if (action === "zip") return downloadZip(items);
  if (action === "delete") {
    const ok = await confirmDialog("حذف الملفات", `سيتم حذف <b>${arNum.format(items.length)}</b> ملف نهائيًا ولا يمكن استرجاعها. متأكد؟`, "حذف نهائي");
    if (!ok) return;
    try {
      await api("/api/files/bulk", { method: "POST", body: { action: "delete", items } });
      await Promise.all(items.map((it) => $$(`.file-row[data-key="${CSS.escape(it.owner + "/" + it.storedName)}"]`).map((r) => Motion.collapse(r))).flat());
      state.selected.clear();
      toast(`تم حذف ${arNum.format(items.length)} ملف`, "ok");
      loadFiles(true); loadQuota();
    } catch (e) { toast(e.message, "err"); }
    return;
  }
  if (action === "move" || action === "copy") return moveDialog(action, items);
}

async function downloadZip(items) {
  try {
    const d = await api("/api/zip", { method: "POST", body: { items } });
    const a = document.createElement("a");
    a.href = d.url;
    document.body.appendChild(a);
    a.click();
    a.remove();
    Premium.hud.open({ mode: "down", title: "تجهيز الملف المضغوط", name: `${arNum.format(items.length)} ملفات`, indeterminate: true });
    setTimeout(() => Premium.hud.success("بدأ تنزيل الملف المضغوط", `${arNum.format(items.length)} ملفات`), 1200);
  } catch (e) { toast(e.message, "err"); }
}

async function moveDialog(action, items) {
  const owners = new Set(items.map((i) => i.owner));
  const targets = state.accounts.filter((u) => !(action === "move" && owners.size === 1 && owners.has(u)));
  const verb = action === "move" ? "نقل" : "نسخ";
  await openModal({
    title: `${verb} ${arNum.format(items.length)} ملف إلى حساب آخر`,
    body: `<p class="muted">${action === "move" ? "سيُحذف الملف من حسابه الحالي ويظهر في الحساب المختار." : "يبقى الملف الأصلي، وتُنشأ نسخة في الحساب المختار."}</p>
      <label class="field-label" for="mv-target">الحساب المستهدف</label>
      <select id="mv-target">${targets.map((u) => `<option value="${esc(u)}">${esc(u)}${u === state.me.username ? " (أنا)" : ""}</option>`).join("")}</select>`,
    actions: [
      { label: verb, cls: "primary-btn small", handler: async () => {
        const to = $("#mv-target").value;
        const d = await api("/api/files/bulk", { method: "POST", body: { action, items, to } });
        state.selected.clear();
        toast(`تم ${verb} ${arNum.format(d.count)} ملف إلى ${to}`, "ok");
        loadFiles(true);
      } },
      { label: "إلغاء", value: false },
    ],
  });
}

// ---------- قائمة خيارات الملف ----------
function openFileMenu(f, anchor) {
  const isAdmin = state.me.role === "admin";
  const canPrev = PREVIEW_EXT.includes(extOf(f.name));
  const items = [
    canPrev && ["i-eye", "معاينة", () => openPreview(f)],
    ["i-download", "تنزيل", () => Premium.download(fileUrl(f), f.name, f.size)],
    ["i-share", "رابط مشاركة مؤقت", () => shareDialog(f)],
    "-",
    ["i-edit", "إعادة تسمية", () => renameDialog(f)],
    ["i-note", f.note ? "تعديل الملاحظة" : "إضافة ملاحظة", () => noteDialog(f)],
    ["i-clock", "الحذف التلقائي", () => expiryDialog(f)],
    ["i-fp", "البصمة والتفاصيل", () => showInfo(f)],
    isAdmin && "-",
    isAdmin && ["i-move", "نقل إلى حساب", () => moveDialog("move", [{ owner: f.owner, storedName: f.storedName }])],
    isAdmin && ["i-copy", "نسخ إلى حساب", () => moveDialog("copy", [{ owner: f.owner, storedName: f.storedName }])],
    "-",
    ["i-trash", "حذف", () => deleteOne(f), "danger"],
  ].filter(Boolean);
  showMenu(anchor, items);
}

function showMenu(anchor, items) {
  const m = $("#menu");
  m.innerHTML = "";
  items.forEach((it) => {
    if (it === "-") { if (m.lastChild && m.lastChild.tagName !== "HR") m.appendChild(document.createElement("hr")); return; }
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    if (it[3]) b.className = it[3];
    b.innerHTML = `${icon(it[0])}<span>${esc(it[1])}</span>`;
    b.onclick = () => { hideMenu(); it[2](); };
    m.appendChild(b);
  });
  m.classList.remove("hidden");
  const r = anchor.getBoundingClientRect();
  const mw = m.offsetWidth, mh = m.offsetHeight;
  let left = r.left;
  if (left + mw > innerWidth - 8) left = innerWidth - mw - 8;
  let top = r.bottom + 6;
  if (top + mh > innerHeight - 8) top = r.top - mh - 6 >= 8 ? r.top - mh - 6 : Math.max(8, innerHeight - mh - 8);
  m.style.left = Math.max(8, left) + "px";
  m.style.top = top + "px";
  m.querySelector("button").focus();
}
function hideMenu() { $("#menu").classList.add("hidden"); }
document.addEventListener("click", (e) => { if (!e.target.closest("#menu") && !e.target.closest('[data-act="menu"]')) hideMenu(); });
window.addEventListener("scroll", hideMenu, { passive: true });
$("#menu").addEventListener("keydown", (e) => {
  const btns = $$("#menu button");
  const i = btns.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
  if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
});

const filePath = (f) => `/api/files/${encodeURIComponent(f.owner)}/${encodeURIComponent(f.storedName)}`;

async function deleteOne(f) {
  const ok = await confirmDialog("حذف ملف", `سيُحذف «<b>${esc(f.name)}</b>» نهائيًا. متأكد؟`, "حذف نهائي");
  if (!ok) return;
  try {
    await api(filePath(f), { method: "DELETE" });
    await Promise.all($$(`.file-row[data-key="${CSS.escape(keyOf(f))}"]`).map((r) => Motion.collapse(r)));
    state.selected.delete(keyOf(f));
    toast("تم حذف الملف", "ok");
    loadFiles(true); loadQuota();
  } catch (e) { toast(e.message, "err"); }
}

function renameDialog(f) {
  const dot = f.name.lastIndexOf(".");
  openModal({
    title: "إعادة تسمية",
    body: `<label class="field-label" for="rn">الاسم الجديد</label><input id="rn" type="text" value="${esc(f.name)}" />`,
    onOpen: () => setTimeout(() => { const i = $("#rn"); i.focus(); i.setSelectionRange(0, dot > 0 ? dot : f.name.length); }, 40),
    actions: [
      { label: "حفظ", cls: "primary-btn small", handler: async () => {
        const name = $("#rn").value.trim();
        if (!name || name === f.name) return;
        await api(filePath(f), { method: "PATCH", body: { name } });
        toast("تم تغيير الاسم", "ok");
        loadFiles(true);
      } },
      { label: "إلغاء", value: false },
    ],
  });
}

function noteDialog(f) {
  openModal({
    title: "ملاحظة على الملف",
    body: `<p class="muted">مثل: «نسخة معتمدة» أو «قبل تعديل الماكرو». تظهر تحت اسم الملف ويُبحث بها.</p><textarea id="nt" maxlength="200">${esc(f.note || "")}</textarea>`,
    actions: [
      { label: "حفظ", cls: "primary-btn small", handler: async () => {
        await api(filePath(f), { method: "PATCH", body: { note: $("#nt").value } });
        toast("تم حفظ الملاحظة", "ok");
        loadFiles(true);
      } },
      { label: "إلغاء", value: false },
    ],
  });
}

function expiryDialog(f) {
  const opts = [[0, "بدون حذف تلقائي"], [1, "بعد يوم"], [7, "بعد أسبوع"], [30, "بعد شهر"]];
  openModal({
    title: "الحذف التلقائي",
    body: `<p class="muted">${f.expiresAt ? `الحالي: يُحذف ${esc(formatFull(f.expiresAt))}` : "لا يوجد حذف تلقائي لهذا الملف."} يُحسب الموعد الجديد من الآن.</p>
      <select id="ex">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>`,
    actions: [
      { label: "حفظ", cls: "primary-btn small", handler: async () => {
        await api(filePath(f), { method: "PATCH", body: { expireDays: $("#ex").value } });
        toast("تم التحديث", "ok");
        loadFiles(true);
      } },
      { label: "إلغاء", value: false },
    ],
  });
}

async function showInfo(f) {
  const body = document.createElement("div");
  body.innerHTML = `<dl class="info-grid">
      <dt>الاسم</dt><dd>${esc(f.name)}</dd>
      <dt>الحجم</dt><dd class="ltr">${formatSize(f.size)} (${arNum.format(f.size)} بايت)</dd>
      <dt>رُفع</dt><dd>${esc(formatFull(f.uploadedAt))}${f.uploadedBy ? ` بواسطة ${esc(f.uploadedBy)}` : ""}</dd>
      ${state.me.role === "admin" ? `<dt>الحساب</dt><dd>${esc(f.owner)}</dd>` : ""}
      ${f.expiresAt ? `<dt>الحذف التلقائي</dt><dd>${esc(formatFull(f.expiresAt))}</dd>` : ""}
      ${f.note ? `<dt>ملاحظة</dt><dd>${esc(f.note)}</dd>` : ""}
    </dl>
    <label class="field-label">بصمة SHA-256</label>
    <div class="hash-box" id="hash-box">${f.sha256 ? esc(f.sha256) : "جاري الحساب…"}</div>
    <p class="muted" style="margin-top:10px">تطابق البصمة بين الملف قبل الرفع وبعد التنزيل يعني أنه نزل كاملًا دون أي تغيير. في ويندوز: <span class="ltr" style="font-family:var(--font-mono)">certutil -hashfile "الملف" SHA256</span></p>`;
  openModal({
    title: "تفاصيل الملف",
    body,
    actions: [
      { label: "نسخ البصمة", cls: "primary-btn small", handler: async () => { await navigator.clipboard.writeText($("#hash-box").textContent); toast("تم نسخ البصمة", "ok"); return false; } },
      { label: "إغلاق", value: true },
    ],
  });
  if (!f.sha256) {
    try {
      const d = await api(`${filePath(f)}/hash`);
      f.sha256 = d.sha256;
      if ($("#hash-box")) $("#hash-box").textContent = d.sha256;
    } catch (e) { if ($("#hash-box")) $("#hash-box").textContent = "تعذر الحساب"; }
  }
}

function shareDialog(f) {
  openModal({
    title: "رابط مشاركة مؤقت",
    body: `<p class="muted">أي شخص معه الرابط يقدر ينزّل «${esc(f.name)}» بدون تسجيل دخول، حتى تنتهي صلاحيته.</p>
      <label class="field-label" for="sh-h">مدة الصلاحية</label>
      <select id="sh-h"><option value="1">ساعة</option><option value="24" selected>يوم</option><option value="72">3 أيام</option><option value="168">أسبوع</option></select>`,
    actions: [
      { label: "إنشاء الرابط", cls: "primary-btn small", handler: async () => {
        const d = await api(`${filePath(f)}/share`, { method: "POST", body: { hours: $("#sh-h").value } });
        setTimeout(() => showShareResult(d), 10);
      } },
      { label: "إلغاء", value: false },
    ],
  });
}
function showShareResult(d) {
  openModal({
    title: "الرابط جاهز",
    body: `<div class="share-box"><img src="${d.qr}" alt="رمز QR للرابط" />
      <div class="copy-field"><input id="sh-url" type="text" readonly value="${esc(d.url)}" /></div>
      <p class="muted">صالح لمدة ${d.expiresInHours >= 24 ? `${d.expiresInHours / 24} يوم` : "ساعة"}.</p></div>`,
    actions: [
      { label: "نسخ الرابط", cls: "primary-btn small", handler: async () => { await navigator.clipboard.writeText(d.url); toast("تم نسخ الرابط", "ok"); return false; } },
      { label: "إغلاق", value: true },
    ],
  });
}

// ---------- المعاينة ----------
function openPreview(f) {
  const e = extOf(f.name);
  const url = fileUrl(f, "view");
  $("#preview-name").textContent = f.name;
  $("#preview-download").href = fileUrl(f);
  $("#preview-download").onclick = (e) => { e.preventDefault(); Premium.download(fileUrl(f), f.name, f.size); };
  const b = $("#preview-body");
  if (["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"].includes(e)) b.innerHTML = `<img src="${url}" alt="${esc(f.name)}" />`;
  else if (e === "pdf") b.innerHTML = `<iframe src="${url}" title="${esc(f.name)}"></iframe>`;
  else if (["mp4", "mov", "webm"].includes(e)) b.innerHTML = `<video src="${url}" controls autoplay></video>`;
  else if (["mp3", "wav", "ogg", "m4a"].includes(e)) b.innerHTML = `<audio src="${url}" controls autoplay></audio>`;
  else {
    b.innerHTML = `<pre class="preview-text">جاري التحميل…</pre>`;
    fetch(url).then((r) => r.text()).then((t) => { $(".preview-text", b).textContent = t; });
  }
  $("#preview-modal").classList.remove("hidden");
}
function closePreview() { $("#preview-modal").classList.add("hidden"); $("#preview-body").innerHTML = ""; }
$$("#preview-modal [data-close]").forEach((el) => el.addEventListener("click", closePreview));

// ---------- الرفع (طابور مع تقدم لكل ملف) ----------
const queue = [];
let uploading = false;

function enqueue(fileList) {
  const files = [...(fileList || [])].filter((f) => f && f.size !== undefined);
  if (!files.length) return;
  if (currentView !== "home") go("home");
  const max = (state.config.maxFileMb || 200) * 1048576;
  const ul = $("#upload-queue");
  files.forEach((file) => {
    const li = document.createElement("li");
    li.className = "uq-item";
    const name = file.webkitRelativePath || file.name;
    li.innerHTML = `${fileIconHtml({ name, owner: "", storedName: "" }).replace(/<img[^>]*>/, icon("i-files"))}
      <span class="uq-name" title="${esc(name)}">${esc(name)}</span>
      <span class="uq-state">بانتظار الرفع</span>
      <div class="uq-line"><span><i></i></span></div>`;
    const cancel = document.createElement("button");
    cancel.className = "icon-btn uq-cancel";
    cancel.title = "إلغاء";
    cancel.innerHTML = icon("i-x");
    li.querySelector(".uq-state").after(cancel);
    ul.prepend(li);
    const job = { file, name, li, xhr: null, cancelled: false };
    cancel.onclick = () => {
      job.cancelled = true;
      if (job.xhr) job.xhr.abort();
      li.remove();
    };
    if (file.size > max) return fail(job, `أكبر من الحد (${state.config.maxFileMb} ميجا)`);
    queue.push(job);
  });
  pump();
}

function fail(job, msg) {
  job.li.classList.add("error");
  job.li.querySelector(".uq-state").textContent = msg;
}

async function pump() {
  if (uploading) return;
  uploading = true;
  let ok = 0, bad = 0, idx = 0, doneBytes = 0;
  const batch = { total: queue.reduce((a, j) => a + j.file.size, 0), count: queue.length };
  Premium.hud.open({ mode: "up", name: queue[0] ? queue[0].name : "" });
  while (queue.length) {
    const job = queue.shift();
    if (job.cancelled) { batch.total -= job.file.size; batch.count--; continue; }
    idx++;
    job.onp = (loaded) => Premium.hud.progress({ loaded: doneBytes + loaded, total: batch.total, name: job.name, idx, count: batch.count });
    job.onp(0);
    if (await uploadOne(job)) ok++; else bad++;
    doneBytes += job.file.size;
  }
  uploading = false;
  if (ok) Premium.hud.success(ok === 1 ? "تم الرفع" : `تم رفع ${arNum.format(ok)} ملفات`, bad ? `تعذر ${arNum.format(bad)}` : Premium.fmt(batch.total));
  else if (bad) Premium.hud.error("تعذر الرفع");
  else Premium.hud.hide();
  if (ok) {
    toast(ok === 1 ? "تم رفع الملف" : `تم رفع ${arNum.format(ok)} ملفات`, "ok", { label: "عرض", fn: () => go("files") });
    loadFiles(true); loadQuota();
  }
  setTimeout(() => $$("#upload-queue .uq-item.done").forEach((li) => li.remove()), 5000);
}

function uploadOne(job) {
  return new Promise((resolve) => {
    const fd = new FormData();
    fd.append("expireDays", $("#upload-expiry").value);
    if (state.me.role === "admin") fd.append("owner", $("#upload-owner").value || state.me.username);
    fd.append("files", job.file, job.name.replace(/\//g, " - "));
    const xhr = new XMLHttpRequest();
    job.xhr = xhr;
    const st = job.li.querySelector(".uq-state");
    const fillEl = job.li.querySelector(".uq-line span");
    const bar = { set width(v) { fillEl.style.width = v; } };
    bar.width = "0%";
    xhr.open("POST", "/api/upload");
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = Math.round((e.loaded / e.total) * 100);
      bar.width = pct + "%";
      job.onp && job.onp(e.loaded);
      st.textContent = pct < 100 ? `${pct}% · ${formatSize(e.loaded)}` : "جاري الحفظ…";
    };
    xhr.onload = () => {
      let r = {};
      try { r = JSON.parse(xhr.responseText); } catch (e) {}
      if (xhr.status < 400 && r.ok) {
        job.li.classList.add("done");
        bar.width = "100%";
        st.innerHTML = `<svg class="tick" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg> تم`;
        Motion.burst(job.li.querySelector(".uq-line i"));
        job.li.querySelector(".uq-cancel").remove();
        resolve(true);
      } else { fail(job, r.error || "تعذر الرفع"); resolve(false); }
    };
    xhr.onerror = () => { fail(job, "انقطع الاتصال أثناء الرفع"); resolve(false); };
    xhr.onabort = () => resolve(false);
    xhr.send(fd);
  });
}

const fileInput = $("#file-input");
const folderInput = $("#folder-input");
$("#dropzone").addEventListener("click", (e) => { if (!e.target.closest("button")) fileInput.click(); });
$("#dropzone").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
$("#pick-btn").addEventListener("click", () => fileInput.click());
$("#pick-folder-btn").addEventListener("click", () => folderInput.click());
$("#fab-upload").addEventListener("click", () => fileInput.click());
$("#hero-upload").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => { enqueue(fileInput.files); fileInput.value = ""; });
folderInput.addEventListener("change", () => { enqueue(folderInput.files); folderInput.value = ""; });

// سحب وإفلات في أي مكان بالصفحة
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
window.addEventListener("dragenter", (e) => { if (!state.me || !hasFiles(e)) return; e.preventDefault(); dragDepth++; $("#drop-overlay").classList.remove("hidden"); $("#dropzone").classList.add("drag-over"); });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("#drop-overlay").classList.add("hidden"); $("#dropzone").classList.remove("drag-over"); } });
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $("#drop-overlay").classList.add("hidden");
  $("#dropzone").classList.remove("drag-over");
  if (state.me) enqueue(e.dataTransfer.files);
});

// لصق ملف أو صورة
document.addEventListener("paste", (e) => {
  if (!state.me || e.target.closest("input, textarea")) return;
  const files = [...((e.clipboardData && e.clipboardData.items) || [])]
    .filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean)
    .map((f) => (f.name === "image.png" ? new File([f], `لقطة-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.png`, { type: f.type }) : f));
  if (files.length) { e.preventDefault(); enqueue(files); }
});

// ---------- رمز QR ----------
async function showQr() {
  try {
    const d = await api("/api/info");
    openModal({
      title: "افتح جِسر على جوالك",
      body: `<div class="share-box"><img src="${d.qr}" alt="رمز QR" /><p class="muted">امسح الرمز بكاميرا الجوال، أو افتح:</p><div class="copy-field"><input type="text" readonly value="${esc(d.url)}" /></div></div>`,
      actions: [{ label: "إغلاق", value: true }],
    });
  } catch (e) { toast(e.message, "err"); }
}
$("#show-qr").addEventListener("click", showQr);
$("#show-qr-2").addEventListener("click", showQr);

// ---------- صفحة الحسابات ----------
async function loadAdmin() {
  try {
    const [s, g] = await Promise.all([api("/api/stats"), api("/api/users")]);
    $("#admin-stats").innerHTML = `
      <div class="stat"><span class="stat-ic">${icon("i-users")}</span><div><b>${arNum.format(s.accounts)}</b><small>حسابات</small></div></div>
      <div class="stat"><span class="stat-ic c">${icon("i-files")}</span><div><b>${arNum.format(s.files)}</b><small>ملفات</small></div></div>
      <div class="stat"><span class="stat-ic g">${icon("i-download")}</span><div><b>${formatSize(s.bytes)}</b><small>إجمالي المساحة</small></div></div>
      <div class="stat"><span class="stat-ic ${s.persistent ? "g" : "r"}">${icon(s.persistent ? "i-shield" : "i-warn")}</span><div><b>${s.persistent ? "دائم" : "مؤقت"}</b><small>${s.persistent ? "التخزين على R2" : "يُمسح عند إعادة التشغيل"}</small></div></div>`;
    Craft.odometer($("#admin-stats"));
    Motion.stagger($$("#admin-stats .stat"), 60, 10);
    const quota = (state.config.maxUserMb || 1024) * 1048576;
    const rows = g.guests.map((u) => {
      const pct = Math.min(100, Math.round((u.bytes / quota) * 100));
      return `<tr>
        <td><span class="acct"><span class="avatar">${esc(u.username.slice(0, 1).toUpperCase())}</span>${esc(u.username)}</span></td>
        <td class="num">${arNum.format(u.count)}</td>
        <td><span class="num">${formatSize(u.bytes)}</span><div class="mini-bar" title="${pct}% من الحصة"><span style="width:${pct}%"></span></div></td>
        <td class="num">${u.lastLogin ? formatTime(u.lastLogin) : "لم يدخل بعد"}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-g="files" data-u="${esc(u.username)}" title="عرض ملفاته">${icon("i-files")}</button>
          <button class="icon-btn" data-g="reset" data-u="${esc(u.username)}" title="إعادة تعيين كلمة المرور">${icon("i-key")}</button>
          <button class="icon-btn del" data-g="delete" data-u="${esc(u.username)}" title="حذف الحساب">${icon("i-trash")}</button>
        </div></td></tr>`;
    });
    $("#guests-body").innerHTML = rows.join("");
    $("#guests-empty").classList.toggle("hidden", g.guests.length > 0);
  } catch (e) { toast(e.message, "err"); }
}

$("#guests-body").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-g]");
  if (!b) return;
  const u = b.dataset.u;
  if (b.dataset.g === "files") {
    state.filter.owner = u;
    $("#owner-filter").value = u;
    go("files");
  } else if (b.dataset.g === "reset") {
    openModal({
      title: `كلمة مرور جديدة لـ ${u}`,
      body: `<div class="password-field"><input id="rp" type="text" autocomplete="off" value="${genPassword()}" /></div><p class="muted" style="margin-top:8px">انسخها قبل الحفظ.</p>`,
      onOpen: () => Motion.attachStrength($("#rp"), minPw),
      actions: [
        { label: "حفظ", cls: "primary-btn small", handler: async () => {
          const pw = $("#rp").value;
          if (await rejectIfWeak($("#rp"))) return false;
          await api(`/api/users/${encodeURIComponent(u)}/reset-password`, { method: "POST", body: { newPassword: pw } });
          try { await navigator.clipboard.writeText(pw); } catch (x) {}
          toast("تم تغيير كلمة المرور ونسخها", "ok");
        } },
        { label: "إلغاء", value: false },
      ],
    });
  } else if (b.dataset.g === "delete") {
    const ok = await confirmDialog("حذف حساب", `سيُحذف حساب «<b>${esc(u)}</b>» وكل ملفاته نهائيًا. إن أردت الاحتفاظ بملفاته، انقلها لحسابك أولًا من صفحة الملفات.`, "حذف الحساب وملفاته");
    if (!ok) return;
    try {
      await api(`/api/users/${encodeURIComponent(u)}`, { method: "DELETE" });
      toast("تم حذف الحساب", "ok");
      await loadAccounts();
      loadAdmin(); loadFiles(true);
    } catch (x) { toast(x.message, "err"); }
  }
});

function genPassword(n = 14) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const a = new Uint32Array(n);
  crypto.getRandomValues(a);
  return [...a].map((x) => chars[x % chars.length]).join("");
}
$("#gen-password").addEventListener("click", () => {
  const i = $("#new-guest-password");
  i.value = genPassword();
  i.type = "text";
  i.select();
});

const minPw = () => state.config.minPassword || 8;
Motion.attachStrength($("#new-guest-password"), minPw);
Motion.attachStrength($("#new-password"), minPw);
$("#new-guest-password").addEventListener("input", () => $("#admin-error").classList.add("hidden"));
$("#new-password").addEventListener("input", () => $("#account-error").classList.add("hidden"));
async function rejectIfWeak(input, errEl) {
  const r = Motion.strength(input.value, minPw());
  if (r.level >= 2) return false;
  await Motion.throwOut(input);
  if (errEl) { errEl.textContent = r.level === 1 && input.value === "" ? "كلمة المرور ضعيفة، اختر أطول منها" : r.text; errEl.classList.remove("hidden"); }
  return true;
}
$("#add-guest-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#admin-error");
  err.classList.add("hidden");
  const username = $("#new-guest-username").value.trim();
  const password = $("#new-guest-password").value;
  if (await rejectIfWeak($("#new-guest-password"), err)) return;
  const sbtn = e.submitter || $("#add-guest-form .primary-btn");
  Motion.btnState(sbtn, "loading", "جارٍ الإنشاء…");
  try {
    await api("/api/users", { method: "POST", body: { username, password } });
    e.target.reset();
    $("#new-guest-password").type = "password";
    $("#new-guest-password")._meterUpdate && $("#new-guest-password")._meterUpdate();
    Motion.btnState(sbtn, "done", "تم");
    setTimeout(() => Motion.btnState(sbtn, "idle"), 1200);
    toast(`تم إنشاء حساب ${username}`, "ok", { label: "نسخ البيانات", fn: () => navigator.clipboard.writeText(`${location.origin}\n${username}\n${password}`) });
    await loadAccounts();
    loadAdmin();
  } catch (x) { Motion.btnState(sbtn, "idle"); err.textContent = x.message; err.classList.remove("hidden"); Motion.shake($("#add-guest-form")); }
});

// ---------- النشاط ----------
const ACT = {
  login: ["سجّل الدخول", "i-account", ""],
  "change-password": ["غيّر كلمة مروره", "i-key", ""],
  "create-guest": ["أنشأ حساب", "i-users", "mv"],
  "reset-password": ["أعاد تعيين كلمة مرور", "i-key", ""],
  "delete-guest": ["حذف حساب", "i-trash", "del"],
  upload: ["رفع", "i-upload", "up"],
  "delete-file": ["حذف", "i-trash", "del"],
  "auto-delete": ["حذف تلقائيًا", "i-clock", "del"],
  "create-share": ["أنشأ رابط مشاركة لـ", "i-share", "mv"],
  move: ["نقل", "i-move", "mv"],
  copy: ["نسخ", "i-copy", "mv"],
  rename: ["أعاد تسمية", "i-edit", ""],
  zip: ["نزّل مضغوطًا", "i-zip", ""],
};
let activityCache = [];
async function loadActivity() {
  try {
    activityCache = (await api("/api/activity")).events || [];
    renderActivity();
  } catch (e) { toast(e.message, "err"); }
}
function renderActivity() {
  const f = $("#activity-filter").value;
  const list = activityCache.filter((e) => !f || e.type === f || (f === "move" && e.type === "copy") || (f === "delete-file" && e.type === "auto-delete"));
  let day = "";
  const dayFmt = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long" });
  const timeFmt = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit" });
  $("#activity-list").innerHTML = list.map((e) => {
    const d = dayFmt.format(e.at);
    const head = d !== day ? `<li class="activity-day">${d}</li>` : "";
    day = d;
    const [label, ic, cls] = ACT[e.type] || [e.type, "i-activity", ""];
    return `${head}<li class="activity-row"><span class="a-ic ${cls}">${icon(ic)}</span>
      <span class="a-text"><span class="activity-user">${esc(e.username)}</span> ${label}${e.detail ? ` <span>${esc(e.detail)}</span>` : ""}</span>
      <span class="activity-time">${timeFmt.format(e.at)}</span></li>`;
  }).join("") || `<p class="muted">لا يوجد نشاط.</p>`;
}
$("#activity-filter").addEventListener("change", renderActivity);

// ---------- حسابي ----------
$("#change-password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#account-error");
  err.classList.add("hidden");
  if (await rejectIfWeak($("#new-password"), err)) return;
  const sbtn = e.submitter || $("#change-password-form .primary-btn");
  Motion.btnState(sbtn, "loading", "جارٍ الحفظ…");
  try {
    await api("/api/change-password", { method: "POST", body: { currentPassword: $("#current-password").value, newPassword: $("#new-password").value } });
    e.target.reset();
    $("#new-password")._meterUpdate && $("#new-password")._meterUpdate();
    Motion.btnState(sbtn, "done", "تم الحفظ");
    setTimeout(() => Motion.btnState(sbtn, "idle"), 1400);
    toast("تم تغيير كلمة المرور", "ok");
  } catch (x) { Motion.btnState(sbtn, "idle"); err.textContent = x.message; err.classList.remove("hidden"); Motion.shake($("#change-password-form")); }
});

// ---------- البحث السريع ----------
let palIndex = 0;
let palItems = [];
function openPalette() {
  if (!state.me) return;
  $("#palette").classList.remove("hidden");
  const i = $("#palette-input");
  i.value = "";
  renderPalette();
  setTimeout(() => i.focus(), 20);
}
function closePalette() { $("#palette").classList.add("hidden"); }
function renderPalette() {
  const q = $("#palette-input").value.trim().toLowerCase();
  const pages = VIEWS.filter((v) => !ADMIN_VIEWS.includes(v) || state.me.role === "admin")
    .map((v) => ({ type: "page", label: TITLES[v], run: () => go(v), ic: { home: "i-home", files: "i-files", admin: "i-users", activity: "i-activity", account: "i-account" }[v] }));
  const actions = [
    { type: "act", label: "رفع ملفات", ic: "i-upload", run: () => fileInput.click() },
    { type: "act", label: "عرض رمز QR", ic: "i-qr", run: showQr },
    { type: "act", label: "تبديل الوضع الليلي", ic: "i-moon", run: () => $("#theme-toggle").click() },
    { type: "act", label: "اختصارات لوحة المفاتيح", ic: "i-keyboard", run: showShortcuts },
  ];
  const files = state.files
    .filter((f) => !q || f.name.toLowerCase().includes(q) || (f.note || "").toLowerCase().includes(q))
    .slice(0, 8)
    .map((f) => ({ type: "file", f, label: f.name, run: () => (PREVIEW_EXT.includes(extOf(f.name)) ? openPreview(f) : showInfo(f)) }));
  const match = (x) => !q || x.label.toLowerCase().includes(q);
  palItems = [...files, ...pages.filter(match), ...actions.filter(match)];
  palIndex = 0;
  let html = "";
  let lastType = "";
  const G = { file: "الملفات", page: "الصفحات", act: "إجراءات" };
  palItems.forEach((it, i) => {
    if (it.type !== lastType) { html += `<li class="group">${G[it.type]}</li>`; lastType = it.type; }
    const ic = it.f ? fileIconHtml(it.f).replace(/<img[^>]*>/, icon("i-files")) : `<span class="file-icon ft-other">${icon(it.ic)}</span>`;
    html += `<li role="option" data-i="${i}" class="${i === 0 ? "active" : ""}">${ic}<span>${esc(it.label)}</span>${it.f ? `<small>${formatSize(it.f.size)}${state.me.role === "admin" ? ` · ${esc(it.f.owner)}` : ""}</small>` : ""}</li>`;
  });
  $("#palette-results").innerHTML = html || `<li class="group">لا توجد نتائج</li>`;
}
function palMove(d) {
  if (!palItems.length) return;
  palIndex = (palIndex + d + palItems.length) % palItems.length;
  $$("#palette-results [data-i]").forEach((li) => li.classList.toggle("active", +li.dataset.i === palIndex));
  const a = $("#palette-results .active");
  if (a) a.scrollIntoView({ block: "nearest" });
}
function palRun(i) { const it = palItems[i]; if (!it) return; closePalette(); it.run(); }
$("#palette-input").addEventListener("input", renderPalette);
$("#palette-input").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); palMove(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); palMove(-1); }
  else if (e.key === "Enter") { e.preventDefault(); palRun(palIndex); }
});
$("#palette-results").addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) palRun(+li.dataset.i); });
$$("#palette [data-close]").forEach((el) => el.addEventListener("click", closePalette));
$("#open-palette").addEventListener("click", openPalette);

// ---------- اختصارات لوحة المفاتيح ----------
function showShortcuts() {
  openModal({
    title: "اختصارات لوحة المفاتيح",
    body: `<div class="shortcuts">
      <kbd>/</kbd><span>بحث سريع عن ملف أو صفحة (أو Ctrl+K)</span>
      <kbd>U</kbd><span>رفع ملفات</span>
      <kbd>1</kbd><span>الرئيسية</span>
      <kbd>2</kbd><span>الملفات</span>
      ${state.me && state.me.role === "admin" ? "<kbd>3</kbd><span>الحسابات</span><kbd>4</kbd><span>النشاط</span>" : ""}
      <kbd>5</kbd><span>حسابي</span>
      <kbd>Ctrl+V</kbd><span>رفع ملف أو صورة من الحافظة</span>
      <kbd>Shift</kbd><span>مع النقر لتحديد مجموعة ملفات متتالية</span>
      <kbd>Esc</kbd><span>إغلاق النوافذ وإلغاء التحديد</span>
      <kbd>?</kbd><span>هذه القائمة</span></div>`,
    actions: [{ label: "إغلاق", value: true }],
  });
}

document.addEventListener("keydown", (e) => {
  if (!state.me) return;
  if (e.key === "Escape") {
    if (!$("#palette").classList.contains("hidden")) return closePalette();
    if (!$("#menu").classList.contains("hidden")) return hideMenu();
    if (!$("#preview-modal").classList.contains("hidden")) return closePreview();
    if (!$("#modal").classList.contains("hidden")) return closeModal(null);
    if (state.selected.size) { state.selected.clear(); renderFiles(); }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return openPalette(); }
  const typing = e.target.closest("input, textarea, select, [contenteditable]");
  const modalOpen = !$("#modal").classList.contains("hidden") || !$("#palette").classList.contains("hidden");
  if (typing || modalOpen || e.ctrlKey || e.metaKey || e.altKey) return;
  const map = { 1: "home", 2: "files", 3: "admin", 4: "activity", 5: "account" };
  if (map[e.key]) { e.preventDefault(); go(map[e.key]); }
  else if (e.key === "/") { e.preventDefault(); openPalette(); }
  else if (e.key.toLowerCase() === "u") { e.preventDefault(); fileInput.click(); }
  else if (e.key === "?") { e.preventDefault(); showShortcuts(); }
});

checkSession();
