const socket = io();
const statusEl = document.getElementById("conn-status");
const statusLabel = document.getElementById("conn-label");
const urlEl = document.getElementById("local-url");
const qrImg = document.getElementById("qr-img");
const copyBtn = document.getElementById("copy-btn");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("file-input");
const filesList = document.getElementById("files-list");
const emptyState = document.getElementById("empty-state");
const filesCount = document.getElementById("files-count");
const progressWrap = document.getElementById("upload-progress-wrap");
const progressFill = document.getElementById("progress-fill");
const progressLabel = document.getElementById("progress-label");

// ---------- حالة الاتصال ----------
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

// ---------- معلومات الرابط ورمز QR ----------
fetch("/api/info")
  .then((r) => r.json())
  .then(({ url, qr }) => {
    urlEl.textContent = url;
    qrImg.src = qr;
  })
  .catch(() => {
    urlEl.textContent = "تعذر تحميل الرابط";
  });

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(urlEl.textContent);
    copyBtn.title = "تم النسخ!";
    setTimeout(() => (copyBtn.title = "نسخ الرابط"), 1500);
  } catch (e) {}
});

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
  image: { ext: ["jpg", "jpeg", "png", "gif", "webp", "svg", "heic", "bmp"], cls: "ft-image" },
  pdf: { ext: ["pdf"], cls: "ft-pdf" },
  word: { ext: ["doc", "docx"], cls: "ft-word" },
  excel: { ext: ["xls", "xlsx", "csv"], cls: "ft-excel" },
  powerpoint: { ext: ["ppt", "pptx"], cls: "ft-ppt" },
  archive: { ext: ["zip", "rar", "7z", "tar", "gz"], cls: "ft-archive" },
  video: { ext: ["mp4", "mov", "avi", "mkv"], cls: "ft-video" },
  audio: { ext: ["mp3", "wav", "m4a", "ogg"], cls: "ft-audio" },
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

function renderFiles(files) {
  filesCount.textContent = files.length;
  filesList.innerHTML = "";
  emptyState.classList.toggle("show", files.length === 0);

  files.forEach((f) => {
    const kind = getFileKind(f.name);
    const li = document.createElement("li");
    li.className = "file-row";

    const iconMarkup =
      kind === "image"
        ? `<img class="file-thumb" src="/uploads/${encodeURIComponent(f.storedName)}" alt="" loading="lazy" />`
        : ICONS[kind];

    li.innerHTML = `
      <div class="file-icon ft-${kind}">${iconMarkup}</div>
      <div class="file-meta">
        <p class="file-name">${escapeHtml(f.name)}</p>
        <p class="file-sub">${formatSize(f.size)} · ${formatTime(f.uploadedAt)}</p>
      </div>
      <div class="file-actions">
        <a href="/download/${encodeURIComponent(f.storedName)}" title="تنزيل" aria-label="تنزيل ${escapeHtml(f.name)}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 4v11m0 0-4-4m4 4 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 18v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </a>
        <button title="حذف" aria-label="حذف ${escapeHtml(f.name)}" data-name="${f.storedName}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
    `;
    filesList.appendChild(li);
  });

  filesList.querySelectorAll("button[data-name]").forEach((btn) => {
    btn.addEventListener("click", () => deleteFile(btn.dataset.name));
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function deleteFile(storedName) {
  fetch(`/api/files/${encodeURIComponent(storedName)}`, { method: "DELETE" });
}

socket.on("files-updated", renderFiles);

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
    alert("حدث خطأ أثناء الرفع، تأكد من الاتصال بالشبكة نفسها.");
  };

  xhr.send(formData);
}

dropzone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => uploadFiles(fileInput.files));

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
