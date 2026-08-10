const loginScreen = document.getElementById("login-screen");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const appRoot = document.getElementById("app-root");
const userLabel = document.getElementById("user-label");
const logoutBtn = document.getElementById("logout-btn");
const navAdmin = document.getElementById("nav-admin");
const addGuestForm = document.getElementById("add-guest-form");
const adminError = document.getElementById("admin-error");
const guestsList = document.getElementById("guests-list");
const changePasswordForm = document.getElementById("change-password-form");
const accountError = document.getElementById("account-error");
const accountSuccess = document.getElementById("account-success");

const statusEl = document.getElementById("conn-status");
const statusLabel = document.getElementById("conn-label");
const dropzone = document.getElementById("dropzone");
const urlEl = document.getElementById("local-url");
const qrImg = document.getElementById("qr-img");
const fileInput = document.getElementById("file-input");
const filesList = document.getElementById("files-list");
const emptyState = document.getElementById("empty-state");
const filesCount = document.getElementById("files-count");
const progressWrap = document.getElementById("upload-progress-wrap");
const progressFill = document.getElementById("progress-fill");
const progressLabel = document.getElementById("progress-label");
const quotaWrap = document.getElementById("quota-wrap");
const quotaFill = document.getElementById("quota-fill");
const quotaLabel = document.getElementById("quota-label");
const filesSearch = document.getElementById("files-search");
const filesSkeleton = document.getElementById("files-skeleton");

let currentUser = null;
let socket = null;

// ---------- إظهار/إخفاء كلمة المرور ----------
document.querySelectorAll(".pw-toggle").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.target);
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    btn.querySelector(".eye-open").classList.toggle("hidden", isHidden);
    btn.querySelector(".eye-closed").classList.toggle("hidden", !isHidden);
  });
});

// ---------- الوضع النهاري/الليلي ----------
const themeToggleBtn = document.getElementById("theme-toggle");
const themeIconDark = document.getElementById("theme-icon-dark");
const themeIconLight = document.getElementById("theme-icon-light");

function applyTheme(theme) {
  document.documentElement.classList.toggle("light", theme === "light");
  themeIconDark.classList.toggle("hidden", theme === "light");
  themeIconLight.classList.toggle("hidden", theme !== "light");
}
applyTheme(localStorage.getItem("jisr-theme") || "dark");

themeToggleBtn.addEventListener("click", () => {
  const next = document.documentElement.classList.contains("light") ? "dark" : "light";
  applyTheme(next);
  localStorage.setItem("jisr-theme", next);
});

// ---------- الساعة والتاريخ (هجري وميلادي) ----------
const clockTimeEl = document.getElementById("clock-time");
const clockGregEl = document.getElementById("clock-greg");
const clockHijriEl = document.getElementById("clock-hijri");

function updateClock() {
  const now = new Date();
  clockTimeEl.textContent = new Intl.DateTimeFormat("ar", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(now);
  clockGregEl.textContent = new Intl.DateTimeFormat("ar-u-ca-gregory", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
  clockHijriEl.textContent = new Intl.DateTimeFormat("ar-u-ca-islamic-umalqura", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now) + " هـ";
}
updateClock();
setInterval(updateClock, 1000);

// ---------- المصادقة ----------
async function checkSession() {
  const res = await fetch("/api/me");
  const data = await res.json();
  if (data.user) {
    currentUser = data.user;
    enterApp();
  } else {
    loginScreen.classList.remove("hidden");
    appRoot.classList.add("hidden");
  }
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.classList.add("hidden");
  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value;
  const remember = document.getElementById("remember-me").checked;
  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, remember }),
    });
    const data = await res.json();
    if (!data.ok) {
      loginError.textContent = data.error || "تعذر تسجيل الدخول";
      loginError.classList.remove("hidden");
      return;
    }
    currentUser = data.user;
    enterApp();
  } catch (err) {
    loginError.textContent = "تعذر الاتصال بالسيرفر";
    loginError.classList.remove("hidden");
  }
});

logoutBtn.addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  currentUser = null;
  if (socket) socket.disconnect();
  location.reload();
});

function enterApp() {
  loginScreen.classList.add("hidden");
  appRoot.classList.remove("hidden");
  userLabel.textContent = `${currentUser.username}${currentUser.role === "admin" ? " (أدمن)" : ""}`;
  navAdmin.classList.toggle("hidden", currentUser.role !== "admin");
  if (currentUser.role === "admin") {
    loadGuests();
    loadActivity();
  }
  initRealtime();
  loadFiles();
  loadInfo();
  loadQuota();
}

// ---------- التنقل بين الأقسام (القائمة الجانبية) ----------
const navItems = document.querySelectorAll(".nav-item");
const views = {
  home: document.getElementById("view-home"),
  admin: document.getElementById("view-admin"),
  account: document.getElementById("view-account"),
};
function switchView(name) {
  Object.entries(views).forEach(([key, el]) => el.classList.toggle("hidden", key !== name));
  navItems.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === name));
  if (name === "admin" && currentUser.role === "admin") {
    loadGuests();
    loadActivity();
  }
}
navItems.forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

// ---------- تغيير كلمة المرور ----------
changePasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  accountError.classList.add("hidden");
  accountSuccess.classList.add("hidden");
  const currentPassword = document.getElementById("current-password").value;
  const newPassword = document.getElementById("new-password").value;
  const res = await fetch("/api/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await res.json();
  if (!data.ok) {
    accountError.textContent = data.error || "تعذر تغيير كلمة المرور";
    accountError.classList.remove("hidden");
    return;
  }
  changePasswordForm.reset();
  accountSuccess.classList.remove("hidden");
});

// ---------- لوحة الأدمن ----------
let resetOpenFor = null;

async function loadGuests() {
  const res = await fetch("/api/users");
  const data = await res.json();
  guestsList.innerHTML = "";
  (data.guests || []).forEach((guest) => {
    const username = guest.username;
    const lastLoginText = guest.lastLogin ? `آخر دخول: ${formatTime(guest.lastLogin)}` : "لم يسجّل دخول بعد";
    const li = document.createElement("li");
    li.className = "guest-row";
    li.innerHTML = `<span class="guest-info"><span class="guest-name">${escapeHtml(username)}</span><span class="guest-last-login">${lastLoginText}</span></span>
      <div class="guest-row-actions">
        <button class="reset-btn" data-username="${username}" aria-label="إعادة تعيين كلمة مرور ${escapeHtml(username)}" title="إعادة تعيين كلمة المرور">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M15 7a4 4 0 1 0-3.9 5H4v3h2v3h3v-3h2.1A4 4 0 0 0 15 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16" cy="7" r="1" fill="currentColor"/></svg>
        </button>
        <button class="delete-btn" data-username="${username}" aria-label="حذف ${escapeHtml(username)}" title="حذف الحساب">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>`;
    guestsList.appendChild(li);

    if (resetOpenFor === username) {
      const formLi = document.createElement("li");
      formLi.className = "guest-reset-row";
      formLi.innerHTML = `
        <input type="text" class="reset-pw-input" placeholder="كلمة مرور جديدة لـ ${escapeHtml(username)}" minlength="4" />
        <button class="primary-btn small confirm-reset-btn">تأكيد</button>
      `;
      guestsList.appendChild(formLi);
      formLi.querySelector(".confirm-reset-btn").addEventListener("click", async () => {
        const newPassword = formLi.querySelector(".reset-pw-input").value;
        if (!newPassword || newPassword.length < 4) {
          alert("كلمة المرور يجب ألا تقل عن 4 أحرف");
          return;
        }
        const r = await fetch(`/api/users/${encodeURIComponent(username)}/reset-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword }),
        });
        const d = await r.json();
        if (!d.ok) {
          alert(d.error || "تعذر إعادة تعيين كلمة المرور");
          return;
        }
        resetOpenFor = null;
        loadGuests();
      });
    }
  });

  guestsList.querySelectorAll(".reset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      resetOpenFor = resetOpenFor === btn.dataset.username ? null : btn.dataset.username;
      loadGuests();
    });
  });
  guestsList.querySelectorAll(".delete-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm(`حذف حساب "${btn.dataset.username}" وكل ملفاته؟`)) return;
      await fetch(`/api/users/${encodeURIComponent(btn.dataset.username)}`, { method: "DELETE" });
      loadGuests();
    });
  });
}

addGuestForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  adminError.classList.add("hidden");
  const username = document.getElementById("new-guest-username").value.trim();
  const password = document.getElementById("new-guest-password").value;
  const res = await fetch("/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (!data.ok) {
    adminError.textContent = data.error || "تعذر إنشاء الحساب";
    adminError.classList.remove("hidden");
    return;
  }
  addGuestForm.reset();
  loadGuests();
});

const activityList = document.getElementById("activity-list");
const ACTIVITY_LABELS = {
  login: "سجّل دخول",
  "change-password": "غيّر كلمة مروره",
  "create-guest": "أنشأ حساب ضيف",
  "reset-password": "أعاد تعيين كلمة مرور",
  "delete-guest": "حذف حساب ضيف",
  upload: "رفع",
  "delete-file": "حذف ملف",
  "create-share": "أنشأ رابط مشاركة لـ",
};

async function loadActivity() {
  if (!activityList) return;
  const res = await fetch("/api/activity");
  const data = await res.json();
  activityList.innerHTML = (data.events || [])
    .map((e) => {
      const label = ACTIVITY_LABELS[e.type] || e.type;
      const detail = e.detail ? ` — ${escapeHtml(e.detail)}` : "";
      return `<li class="activity-row"><span class="activity-user">${escapeHtml(e.username)}</span> ${label}${detail}<span class="activity-time">${formatTime(e.at)}</span></li>`;
    })
    .join("");
}

// ---------- حالة الاتصال اللحظي ----------
function initRealtime() {
  socket = io();
  socket.on("connect", () => {
    statusEl.classList.add("online");
    statusEl.classList.remove("offline");
    statusLabel.textContent = "متصل بالشبكة";
  });
  socket.on("disconnect", () => {
    statusEl.classList.remove("online");
    statusEl.classList.add("offline");
    statusLabel.textContent = "انقطع الاتصال";
  });
  socket.on("files-changed", () => {
    loadFiles();
    loadQuota();
  });
}

// ---------- معلومات الرابط ورمز QR ----------
async function loadInfo() {
  try {
    const res = await fetch("/api/info");
    const { url, qr } = await res.json();
    urlEl.textContent = url;
    qrImg.src = qr;
  } catch (e) {
    urlEl.textContent = "تعذر تحميل الرابط";
  }
}

// ---------- حصة التخزين ----------
async function loadQuota() {
  try {
    const res = await fetch("/api/quota");
    const data = await res.json();
    if (data.unlimited) {
      quotaWrap.classList.add("hidden");
      return;
    }
    quotaWrap.classList.remove("hidden");
    const pct = Math.min(100, Math.round((data.usedBytes / data.quotaBytes) * 100));
    quotaFill.style.width = pct + "%";
    quotaFill.classList.toggle("quota-fill-warn", pct >= 90);
    quotaLabel.textContent = `${formatSize(data.usedBytes)} من ${formatSize(data.quotaBytes)}`;
  } catch (e) {}
}

// ---------- قائمة الملفات ----------
function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}

function formatTime(ms) {
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "الآن";
  if (mins < 60) return `منذ ${mins} د`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `منذ ${hours} س`;
  return new Date(ms).toLocaleDateString("ar-SA");
}

const FILE_TYPES = {
  image: { ext: ["jpg", "jpeg", "png", "gif", "webp", "svg", "heic", "bmp"] },
  pdf: { ext: ["pdf"] },
  word: { ext: ["doc", "docx"] },
  excel: { ext: ["xls", "xlsx", "csv"] },
  powerpoint: { ext: ["ppt", "pptx"] },
  archive: { ext: ["zip", "rar", "7z", "tar", "gz"] },
  video: { ext: ["mp4", "mov", "avi", "mkv"] },
  audio: { ext: ["mp3", "wav", "m4a", "ogg"] },
};

function getFileKind(name) {
  const ext = name.split(".").pop().toLowerCase();
  for (const [kind, def] of Object.entries(FILE_TYPES)) {
    if (def.ext.includes(ext)) return kind;
  }
  return "other";
}

const ICONS = {
  image: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="M4 17l5-5 4 4 3-3 4 4" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  pdf: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 2v5h5" stroke="currentColor" stroke-width="1.6"/><text x="6.5" y="18" font-size="7" fill="currentColor" font-family="sans-serif">PDF</text></svg>`,
  word: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 2v5h5" stroke="currentColor" stroke-width="1.6"/><text x="7" y="18" font-size="6.5" fill="currentColor" font-family="sans-serif">DOC</text></svg>`,
  excel: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 2v5h5" stroke="currentColor" stroke-width="1.6"/><text x="7" y="18" font-size="6.5" fill="currentColor" font-family="sans-serif">XLS</text></svg>`,
  powerpoint: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 2v5h5" stroke="currentColor" stroke-width="1.6"/><text x="7" y="18" font-size="6.5" fill="currentColor" font-family="sans-serif">PPT</text></svg>`,
  archive: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 2v5h5" stroke="currentColor" stroke-width="1.6"/><path d="M11 9v1m0 2v1m0 2v1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  video: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="14" height="14" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M17 10l4-2v8l-4-2" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  audio: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M9 18V6l10-2v12" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="18" r="2.3" stroke="currentColor" stroke-width="1.6"/><circle cx="17" cy="16" r="2.3" stroke="currentColor" stroke-width="1.6"/></svg>`,
  other: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 2v5h5" stroke="currentColor" stroke-width="1.6"/></svg>`,
};

let lastFiles = [];
let filesLoadedOnce = false;

async function loadFiles() {
  if (!filesLoadedOnce) filesSkeleton.classList.remove("hidden");
  try {
    const res = await fetch("/api/files");
    if (res.status === 401) return; // انتهت الجلسة
    const files = await res.json();
    lastFiles = files;
    renderFiles(filterFiles(files));
  } catch (e) {
  } finally {
    filesLoadedOnce = true;
    filesSkeleton.classList.add("hidden");
  }
}

function filterFiles(files) {
  const q = filesSearch.value.trim().toLowerCase();
  if (!q) return files;
  return files.filter((f) => f.name.toLowerCase().includes(q));
}

filesSearch.addEventListener("input", () => {
  renderFiles(filterFiles(lastFiles));
});

const PREVIEWABLE_EXT = ["jpg","jpeg","png","gif","webp","svg","bmp","pdf","mp4","mov","webm","mp3","wav","ogg","m4a","txt","csv","json","md","log"];
const previewModal = document.getElementById("preview-modal");
const previewBody = document.getElementById("preview-body");
const previewName = document.getElementById("preview-name");
const previewDownload = document.getElementById("preview-download");
const previewClose = document.getElementById("preview-close");

function openPreview(f) {
  const ext = f.name.split(".").pop().toLowerCase();
  const url = `/view/${encodeURIComponent(f.owner)}/${encodeURIComponent(f.storedName)}`;
  previewName.textContent = f.name;
  previewDownload.href = `/download/${encodeURIComponent(f.owner)}/${encodeURIComponent(f.storedName)}`;
  previewBody.innerHTML = "";

  if (["jpg","jpeg","png","gif","webp","svg","bmp"].includes(ext)) {
    previewBody.innerHTML = `<img src="${url}" alt="${escapeHtml(f.name)}" />`;
  } else if (ext === "pdf") {
    previewBody.innerHTML = `<iframe src="${url}" title="${escapeHtml(f.name)}"></iframe>`;
  } else if (["mp4","mov","webm"].includes(ext)) {
    previewBody.innerHTML = `<video src="${url}" controls autoplay></video>`;
  } else if (["mp3","wav","ogg","m4a"].includes(ext)) {
    previewBody.innerHTML = `<audio src="${url}" controls autoplay></audio>`;
  } else if (["txt","csv","json","md","log"].includes(ext)) {
    previewBody.innerHTML = `<pre class="preview-text">جاري التحميل…</pre>`;
    fetch(url).then((r) => r.text()).then((text) => {
      previewBody.querySelector(".preview-text").textContent = text;
    });
  }
  previewModal.classList.remove("hidden");
}

function closePreview() {
  previewModal.classList.add("hidden");
  previewBody.innerHTML = "";
}
previewClose.addEventListener("click", closePreview);
previewModal.querySelector(".preview-backdrop").addEventListener("click", closePreview);

const FOLDER_ICON = `<svg class="folder-icon" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const CHEVRON_ICON = `<svg class="chevron" width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function fileRowHtml(f) {
  const kind = getFileKind(f.name);
  const iconMarkup =
    kind === "image"
      ? `<img class="file-thumb" src="/view/${encodeURIComponent(f.owner)}/${encodeURIComponent(f.storedName)}" alt="" loading="lazy" />`
      : ICONS[kind];

  const ext = f.name.split(".").pop().toLowerCase();
  const canPreview = PREVIEWABLE_EXT.includes(ext);
  const previewBtn = canPreview
    ? `<button class="preview-trigger" title="معاينة" aria-label="معاينة ${escapeHtml(f.name)}" data-owner="${f.owner}" data-name="${f.storedName}" data-fname="${escapeHtml(f.name)}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.6"/></svg>
      </button>`
    : "";

  const shareBtn = `<button class="share-trigger" title="مشاركة رابط مؤقت" aria-label="مشاركة ${escapeHtml(f.name)}" data-owner="${f.owner}" data-name="${f.storedName}">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="6" cy="12" r="2.4" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="6" r="2.4" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="18" r="2.4" stroke="currentColor" stroke-width="1.6"/><path d="M8.2 10.8 15.8 7.2M8.2 13.2l7.6 3.6" stroke="currentColor" stroke-width="1.6"/></svg>
    </button>`;

  return `
    <div class="file-row">
      <div class="file-icon ft-${kind}">${iconMarkup}</div>
      <div class="file-meta">
        <p class="file-name">${escapeHtml(f.name)}</p>
        <p class="file-sub">${formatSize(f.size)} · ${formatTime(f.uploadedAt)}</p>
      </div>
      <div class="file-actions">
        ${previewBtn}
        ${shareBtn}
        <a href="/download/${encodeURIComponent(f.owner)}/${encodeURIComponent(f.storedName)}" title="تنزيل" aria-label="تنزيل ${escapeHtml(f.name)}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 4v11m0 0-4-4m4 4 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 18v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </a>
        <button title="حذف" aria-label="حذف ${escapeHtml(f.name)}" data-owner="${f.owner}" data-name="${f.storedName}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
    </div>
  `;
}

async function handleShare(owner, storedName) {
  const res = await fetch(`/api/files/${encodeURIComponent(owner)}/${encodeURIComponent(storedName)}/share`, {
    method: "POST",
  });
  const data = await res.json();
  if (!data.ok) {
    alert(data.error || "تعذر إنشاء رابط المشاركة");
    return;
  }
  try {
    await navigator.clipboard.writeText(data.url);
    alert(`تم نسخ رابط المشاركة (صالح ${data.expiresInHours} ساعة، لا يحتاج تسجيل دخول):\n${data.url}`);
  } catch (e) {
    prompt(`رابط المشاركة (صالح ${data.expiresInHours} ساعة):`, data.url);
  }
}

function renderFiles(files) {
  filesCount.textContent = files.length;
  emptyState.classList.toggle("show", files.length === 0);

  if (currentUser.role === "admin") {
    // نجمع الملفات في "مجلد" منفصل لكل مستخدم
    const byOwner = {};
    files.forEach((f) => {
      if (!byOwner[f.owner]) byOwner[f.owner] = [];
      byOwner[f.owner].push(f);
    });
    const owners = Object.keys(byOwner).sort((a, b) => (a === currentUser.username ? -1 : a.localeCompare(b)));
    filesList.innerHTML = owners
      .map((owner) => {
        const ownerFiles = byOwner[owner];
        return `
          <details class="owner-group" open>
            <summary>
              ${FOLDER_ICON}
              <span class="owner-name">${escapeHtml(owner)}</span>
              <span class="owner-count">${ownerFiles.length} ملف</span>
              ${CHEVRON_ICON}
            </summary>
            <div class="owner-files">${ownerFiles.map(fileRowHtml).join("")}</div>
          </details>
        `;
      })
      .join("");
  } else {
    filesList.innerHTML = files.map(fileRowHtml).join("");
  }

  filesList.querySelectorAll(".preview-trigger").forEach((btn) => {
    btn.addEventListener("click", () => {
      openPreview({ owner: btn.dataset.owner, storedName: btn.dataset.name, name: btn.dataset.fname });
    });
  });
  filesList.querySelectorAll(".share-trigger").forEach((btn) => {
    btn.addEventListener("click", () => handleShare(btn.dataset.owner, btn.dataset.name));
  });
  filesList.querySelectorAll(".file-actions > button:not(.preview-trigger):not(.share-trigger)").forEach((btn) => {
    btn.addEventListener("click", () => deleteFile(btn.dataset.owner, btn.dataset.name));
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function deleteFile(owner, storedName) {
  fetch(`/api/files/${encodeURIComponent(owner)}/${encodeURIComponent(storedName)}`, { method: "DELETE" });
}

// ---------- الرفع ----------
function uploadFiles(fileListLike) {
  if (!fileListLike || fileListLike.length === 0) return;
  const formData = new FormData();
  for (const file of fileListLike) formData.append("files", file);

  const xhr = new XMLHttpRequest();
  xhr.open("POST", "/api/upload");

  progressWrap.classList.remove("hidden");
  progressFill.style.width = "0%";
  progressLabel.textContent = "0%";

  xhr.upload.addEventListener("progress", (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100);
      progressFill.style.width = pct + "%";
      progressLabel.textContent = pct + "%";
    }
  });

  xhr.onload = () => {
    setTimeout(() => progressWrap.classList.add("hidden"), 600);
    if (xhr.status >= 400) {
      try {
        const res = JSON.parse(xhr.responseText);
        alert(res.error || "تعذر رفع الملف");
      } catch (e) {
        alert("تعذر رفع الملف");
      }
    }
  };
  xhr.onerror = () => {
    progressWrap.classList.add("hidden");
    alert("حدث خطأ أثناء الرفع، تأكد من اتصالك بالإنترنت.");
  };

  xhr.send(formData);
}

dropzone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => uploadFiles(fileInput.files));

const pasteBtn = document.getElementById("paste-btn");
pasteBtn.addEventListener("click", async (e) => {
  e.stopPropagation();
  try {
    const clipboardItems = await navigator.clipboard.read();
    const files = [];
    for (const item of clipboardItems) {
      for (const type of item.types) {
        if (type.startsWith("image/")) {
          const blob = await item.getType(type);
          const ext = type.split("/")[1] || "png";
          files.push(new File([blob], `pasted-${Date.now()}.${ext}`, { type }));
        }
      }
    }
    if (files.length === 0) {
      alert("ما فيه صورة منسوخة بالحافظة حاليًا.");
      return;
    }
    uploadFiles(files);
  } catch (err) {
    alert('متصفحك ما يدعم هذا الزر مباشرة. انسخ الصورة، ثم اضغط مطولًا داخل مربع الرفع واختر "لصق" من القائمة.');
  }
});

["dragover", "dragenter"].forEach((evt) =>
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add("drag-over");
  })
);
["dragleave", "drop"].forEach((evt) =>
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.remove("drag-over");
  })
);
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  uploadFiles(e.dataTransfer.files);
});

// ---------- لصق صورة من الحافظة مباشرة (بدون حفظها كملف أولاً) ----------
document.addEventListener("paste", (e) => {
  if (!currentUser || views.home.classList.contains("hidden")) return;
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  const pastedFiles = [];
  for (const item of items) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file) pastedFiles.push(file);
    }
  }
  if (pastedFiles.length > 0) {
    e.preventDefault();
    uploadFiles(pastedFiles);
  }
});

checkSession();
