// جِسر — سيرفر نقل الملفات، بحسابات أدمن/ضيوف وتخزين قابل للدوام (محلي أو سحابي)
const express = require("express");
const http = require("http");
const path = require("path");
const os = require("os");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const QRCode = require("qrcode");
const session = require("express-session");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const archiver = require("archiver");
const { Server } = require("socket.io");

const storage = require("./lib/storage");
const users = require("./lib/users");
const activity = require("./lib/activity");
const share = require("./lib/share");
const meta = require("./lib/meta");
const rememberTokens = require("./lib/rememberTokens");

const PORT = process.env.PORT || 3000;
const MAX_FILE_MB = parseInt(process.env.MAX_FILE_MB || "200", 10);
const MAX_USER_MB = parseInt(process.env.MAX_USER_MB || "1024", 10); // حصة كل ضيف (الأدمن بلا حد)
const SESSION_SECRET_SET = !!process.env.SESSION_SECRET;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const TMP_DIR = path.join(os.tmpdir(), "jisr-uploads");
fs.mkdirSync(TMP_DIR, { recursive: true });

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});

const sessionMiddleware = session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24 * 7,
  },
});
app.use(sessionMiddleware);

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  maxAge: rememberTokens.TTL_MS,
};

// استرجاع الدخول من كوكي "تذكرني" إذا لم توجد جلسة
async function restoreFromRemember(req) {
  if (!req.session.user && req.cookies && req.cookies.remember_token) {
    const username = await rememberTokens.resolveToken(req.cookies.remember_token);
    if (username) {
      const info = await users.getUserInfo(username);
      if (info) req.session.user = info;
    }
  }
}
app.use(async (req, res, next) => {
  try {
    await restoreFromRemember(req);
  } catch (e) {}
  next();
});

// فحص خفيف بلا تسجيل دخول — يستخدمه منبّه الإبقاء صاحيًا
app.get("/healthz", (req, res) => res.type("text").set("Cache-Control", "no-store").send("ok"));

app.use(express.static(path.join(__dirname, "public"), {
  maxAge: "1h",
  // الصفحة الرئيسية لا تُخزَّن، حتى تظهر التحديثات فورًا بعد كل نشر
  setHeaders: (res, file) => { if (/\.(html|js|css|json)$/.test(file)) res.setHeader("Cache-Control", "no-cache"); },
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "محاولات دخول كثيرة، حاول بعد ربع ساعة" },
});

// ---------- أدوات مساعدة ----------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function getLocalIP() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) return iface.address;
    }
  }
  return "127.0.0.1";
}

function getPublicUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, "");
  const proto = req.headers["x-forwarded-proto"] || req.protocol;
  const host = req.headers["x-forwarded-host"] || req.get("host");
  return `${proto}://${host}`;
}

const requireAuth = wrap(async (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ ok: false, error: "يلزم تسجيل الدخول" });
  const stillValid = await users.userStillValid(req.session.user.username);
  if (!stillValid) {
    req.session.destroy(() => {});
    return res.status(401).json({ ok: false, error: "تم إلغاء هذا الحساب" });
  }
  next();
});

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin") {
    return res.status(403).json({ ok: false, error: "هذا الإجراء للأدمن فقط" });
  }
  next();
}

const isAdmin = (req) => req.session.user && req.session.user.role === "admin";
const canAccess = (req, owner) => isAdmin(req) || req.session.user.username === owner;
const fileKey = (owner, storedName) => `users/${owner}/${storedName}`;

function validStoredName(s) {
  return typeof s === "string" && s.length > 0 && !s.includes("/") && !s.includes("\\") && !s.includes("..");
}

function displayName(storedName) {
  const i = storedName.indexOf("__");
  return i !== -1 ? storedName.slice(i + 2) : storedName;
}

function cleanName(name) {
  return String(name || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\.\.+/g, ".")
    .trim()
    .slice(0, 180);
}

function newStoredName(name) {
  return `${Date.now()}-${Math.round(Math.random() * 1e6)}__${cleanName(name) || "file"}`;
}

async function toFileEntry(raw, metaMap) {
  const parts = raw.key.split("/");
  const owner = parts[1];
  const storedName = parts.slice(2).join("/");
  const m = metaMap[raw.key] || {};
  return {
    owner,
    storedName,
    name: displayName(storedName),
    size: raw.size,
    uploadedAt: m.uploadedAt || raw.lastModified,
    sha256: m.sha256 || null,
    note: m.note || "",
    expiresAt: m.expiresAt || null,
    uploadedBy: m.uploadedBy || owner,
  };
}

async function listFilesFor(user) {
  const prefix = user.role === "admin" ? "users/" : `users/${user.username}/`;
  const raw = await storage.listFiles(prefix);
  const metaMap = await meta.all();
  const out = [];
  for (const r of raw) out.push(await toFileEntry(r, metaMap));
  return out.sort((a, b) => b.uploadedAt - a.uploadedAt);
}

async function usageOf(username) {
  const raw = await storage.listFiles(`users/${username}/`);
  return { count: raw.length, bytes: raw.reduce((s, f) => s + f.size, 0) };
}

function sha256OfFile(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(p)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

// إشعار لحظي: الأدمن يستلم كل شيء، والضيف يستلم ما يخص حسابه فقط
function notify(owners, payload) {
  const list = Array.isArray(owners) ? owners : [owners];
  let target = io.to("admins");
  for (const o of list) target = target.to(`user:${o}`);
  target.emit("files-changed", payload || {});
}

function sendFileStream(res, found, filename, disposition) {
  res.setHeader(
    "Content-Disposition",
    `${disposition}; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  if (found.size != null) res.setHeader("Content-Length", found.size);
  found.stream.on("error", () => res.destroy());
  found.stream.pipe(res);
}

// ---------- المصادقة ----------
app.post(
  "/api/login",
  loginLimiter,
  wrap(async (req, res) => {
    const { username, password, remember } = req.body || {};
    if (!username || !password)
      return res.status(400).json({ ok: false, error: "أدخل اسم المستخدم وكلمة المرور" });
    const user = await users.verifyLogin(String(username).trim(), String(password));
    if (!user) return res.status(401).json({ ok: false, error: "بيانات الدخول غير صحيحة" });
    req.session.regenerate(async () => {
      req.session.user = user;
      if (remember) {
        const token = await rememberTokens.createToken(user.username);
        res.cookie("remember_token", token, COOKIE_OPTS);
      }
      await activity.log("login", user.username);
      res.json({ ok: true, user });
    });
  })
);

app.post(
  "/api/logout",
  wrap(async (req, res) => {
    if (req.cookies && req.cookies.remember_token) {
      await rememberTokens.revokeToken(req.cookies.remember_token);
      res.clearCookie("remember_token");
    }
    req.session.destroy(() => res.json({ ok: true }));
  })
);

app.get("/api/me", (req, res) => {
  res.json({ user: req.session.user || null, minPassword: users.MIN_PW });
});

app.post(
  "/api/change-password",
  requireAuth,
  wrap(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword)
      return res.status(400).json({ ok: false, error: "أدخل كلمة المرور الحالية والجديدة" });
    try {
      await users.changePassword(req.session.user.username, currentPassword, newPassword);
      await activity.log("change-password", req.session.user.username);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  })
);

// ---------- إعدادات عامة يعرضها الموقع ----------
app.get("/api/config", requireAuth, (req, res) => {
  res.json({
    maxFileMb: MAX_FILE_MB,
    maxUserMb: MAX_USER_MB,
    minPassword: users.MIN_PW,
    persistent: storage.USE_S3,
    sessionSecretSet: SESSION_SECRET_SET,
  });
});

// ---------- إدارة الحسابات (أدمن فقط) ----------
app.get(
  "/api/users",
  requireAdmin,
  wrap(async (req, res) => {
    const guests = await users.listGuests();
    for (const g of guests) Object.assign(g, await usageOf(g.username));
    res.json({ guests });
  })
);

app.get(
  "/api/accounts",
  requireAuth,
  requireAdmin,
  wrap(async (req, res) => res.json({ accounts: await users.listAll() }))
);

app.get(
  "/api/stats",
  requireAdmin,
  wrap(async (req, res) => {
    const raw = await storage.listFiles("users/");
    const accounts = await users.listAll();
    res.json({
      accounts: accounts.length,
      files: raw.length,
      bytes: raw.reduce((s, f) => s + f.size, 0),
      persistent: storage.USE_S3,
      sessionSecretSet: SESSION_SECRET_SET,
    });
  })
);

app.get(
  "/api/activity",
  requireAdmin,
  wrap(async (req, res) => res.json({ events: await activity.list(200) }))
);

app.post(
  "/api/users",
  requireAdmin,
  wrap(async (req, res) => {
    const { username, password } = req.body || {};
    try {
      await users.createGuest(String(username || "").trim(), password);
      await activity.log("create-guest", req.session.user.username, String(username).trim());
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  })
);

app.post(
  "/api/users/:username/reset-password",
  requireAdmin,
  wrap(async (req, res) => {
    try {
      await users.resetGuestPassword(req.params.username, (req.body || {}).newPassword);
      await activity.log("reset-password", req.session.user.username, req.params.username);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  })
);

app.delete(
  "/api/users/:username",
  requireAdmin,
  wrap(async (req, res) => {
    try {
      await users.deleteGuest(req.params.username);
      const raw = await storage.listFiles(`users/${req.params.username}/`);
      for (const f of raw) {
        await storage.deleteFile(f.key);
        await meta.remove(f.key);
      }
      await activity.log("delete-guest", req.session.user.username, req.params.username);
      notify(req.params.username, { action: "delete" });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  })
);

// ---------- الرابط ورمز QR ----------
app.get(
  "/api/info",
  wrap(async (req, res) => {
    const url = getPublicUrl(req);
    const qr = await QRCode.toDataURL(url, { margin: 1, scale: 6 });
    res.json({ url, qr });
  })
);

// ---------- الملفات ----------
app.get(
  "/api/files",
  requireAuth,
  wrap(async (req, res) => res.json(await listFilesFor(req.session.user)))
);

const upload = multer({
  storage: multer.diskStorage({ destination: TMP_DIR }),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024 },
});

app.post("/api/upload", requireAuth, (req, res, next) => {
  upload.array("files")(req, res, async (err) => {
    const cleanup = () => (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
    if (err) {
      cleanup();
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `حجم الملف أكبر من الحد المسموح (${MAX_FILE_MB} ميجا)`
          : "تعذر رفع الملف";
      return res.status(400).json({ ok: false, error: message });
    }
    try {
      const { username, role } = req.session.user;
      // الأدمن يقدر يرفع مباشرة إلى حساب آخر
      let owner = username;
      if (role === "admin" && req.body && req.body.owner && req.body.owner !== username) {
        if (!(await users.getUserInfo(req.body.owner))) {
          cleanup();
          return res.status(400).json({ ok: false, error: "الحساب المستهدف غير موجود" });
        }
        owner = req.body.owner;
      }
      const incoming = (req.files || []).reduce((s, f) => s + f.size, 0);
      const ownerInfo = await users.getUserInfo(owner);
      if (ownerInfo.role !== "admin") {
        const { bytes } = await usageOf(owner);
        if (bytes + incoming > MAX_USER_MB * 1024 * 1024) {
          cleanup();
          return res.status(400).json({
            ok: false,
            error: `تجاوزت الحصة المسموحة (${MAX_USER_MB} ميجا). احذف ملفات قديمة أو تواصل مع الأدمن.`,
          });
        }
      }
      const days = parseFloat((req.body && req.body.expireDays) || "0");
      const expiresAt = days > 0 ? Date.now() + days * 86400000 : null;
      const note = String((req.body && req.body.note) || "").trim().slice(0, 200);

      const saved = [];
      for (const file of req.files || []) {
        const original = Buffer.from(file.originalname, "latin1").toString("utf8");
        const storedName = newStoredName(original);
        const key = fileKey(owner, storedName);
        const sha256 = await sha256OfFile(file.path);
        await storage.putFileFromPath(key, file.path);
        await meta.set(key, { sha256, expiresAt, note, uploadedAt: Date.now(), uploadedBy: username });
        saved.push({ owner, storedName, name: displayName(storedName), sha256, size: file.size });
      }
      cleanup();
      await activity.log(
        "upload",
        username,
        saved.map((s) => s.name).join("، ") + (owner !== username ? ` ← ${owner}` : "")
      );
      notify(owner, { action: "upload", by: username, owner, count: saved.length, names: saved.map((s) => s.name) });
      res.json({ ok: true, count: saved.length, files: saved });
    } catch (e) {
      cleanup();
      next(e);
    }
  });
});

// أنواع تُعرض داخل المتصفح
const PREVIEW_MIME = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp",
  pdf: "application/pdf",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  txt: "text/plain; charset=utf-8", csv: "text/plain; charset=utf-8",
  json: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
};
const extOf = (n) => n.split(".").pop().toLowerCase();

function fileRoute(handler) {
  return wrap(async (req, res) => {
    const { owner, storedName } = req.params;
    if (!validStoredName(storedName)) return res.status(400).json({ ok: false, error: "اسم غير صالح" });
    if (!canAccess(req, owner)) return res.status(403).json({ ok: false, error: "غير مصرح لك بهذا الملف" });
    return handler(req, res, owner, storedName, fileKey(owner, storedName));
  });
}

app.get(
  "/view/:owner/:storedName",
  requireAuth,
  fileRoute(async (req, res, owner, storedName, key) => {
    const mime = PREVIEW_MIME[extOf(storedName)];
    if (!mime) return res.status(415).send("لا تتوفر معاينة لهذا النوع من الملفات");
    const found = await storage.getFileStream(key);
    if (!found) return res.status(404).send("الملف غير موجود");
    res.setHeader("Content-Type", mime);
    // يمنع تشغيل أي سكربت داخل الملفات المرفوعة (مثل SVG)
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'");
    sendFileStream(res, found, displayName(storedName), "inline");
  })
);

app.get(
  "/download/:owner/:storedName",
  requireAuth,
  fileRoute(async (req, res, owner, storedName, key) => {
    const found = await storage.getFileStream(key);
    if (!found) return res.status(404).send("الملف غير موجود");
    const m = await meta.get(key);
    if (m.sha256) res.setHeader("X-Checksum-SHA256", m.sha256);
    res.setHeader("Content-Type", "application/octet-stream");
    sendFileStream(res, found, displayName(storedName), "attachment");
  })
);

// بصمة الملف (تُحسب عند الطلب للملفات القديمة التي رُفعت قبل هذه الميزة)
app.get(
  "/api/files/:owner/:storedName/hash",
  requireAuth,
  fileRoute(async (req, res, owner, storedName, key) => {
    const m = await meta.get(key);
    if (m.sha256) return res.json({ ok: true, sha256: m.sha256 });
    const found = await storage.getFileStream(key);
    if (!found) return res.status(404).json({ ok: false, error: "الملف غير موجود" });
    const h = crypto.createHash("sha256");
    for await (const chunk of found.stream) h.update(chunk);
    const sha256 = h.digest("hex");
    await meta.set(key, { sha256 });
    res.json({ ok: true, sha256 });
  })
);

app.get(
  "/api/quota",
  requireAuth,
  wrap(async (req, res) => {
    const { username, role } = req.session.user;
    const { bytes, count } = await usageOf(username);
    if (role === "admin") return res.json({ unlimited: true, usedBytes: bytes, count });
    res.json({ unlimited: false, usedBytes: bytes, count, quotaBytes: MAX_USER_MB * 1024 * 1024 });
  })
);

async function deleteOne(req, owner, storedName) {
  const key = fileKey(owner, storedName);
  await storage.deleteFile(key);
  await meta.remove(key);
}

app.delete(
  "/api/files/:owner/:storedName",
  requireAuth,
  fileRoute(async (req, res, owner, storedName) => {
    await deleteOne(req, owner, storedName);
    await activity.log("delete-file", req.session.user.username, displayName(storedName));
    notify(owner, { action: "delete", by: req.session.user.username });
    res.json({ ok: true });
  })
);

// تعديل: إعادة تسمية، ملاحظة، تاريخ حذف تلقائي
app.patch(
  "/api/files/:owner/:storedName",
  requireAuth,
  fileRoute(async (req, res, owner, storedName, key) => {
    if (!(await storage.exists(key))) return res.status(404).json({ ok: false, error: "الملف غير موجود" });
    const { name, note, expireDays } = req.body || {};
    let finalStored = storedName;
    let finalKey = key;
    if (typeof name === "string" && cleanName(name) && cleanName(name) !== displayName(storedName)) {
      const prefix = storedName.includes("__") ? storedName.split("__")[0] : String(Date.now());
      finalStored = `${prefix}__${cleanName(name)}`;
      finalKey = fileKey(owner, finalStored);
      if (await storage.exists(finalKey)) return res.status(400).json({ ok: false, error: "يوجد ملف بنفس الاسم" });
      await storage.moveFile(key, finalKey);
      await meta.rename(key, finalKey);
      await activity.log("rename", req.session.user.username, `${displayName(storedName)} ← ${cleanName(name)}`);
    }
    const patch = {};
    if (typeof note === "string") patch.note = note.trim().slice(0, 200);
    if (expireDays !== undefined) {
      const d = parseFloat(expireDays);
      patch.expiresAt = d > 0 ? Date.now() + d * 86400000 : null;
    }
    if (Object.keys(patch).length) await meta.set(finalKey, patch);
    notify(owner, { action: "update", by: req.session.user.username });
    res.json({ ok: true, storedName: finalStored });
  })
);

// ---------- عمليات جماعية: نقل/نسخ بين الحسابات، حذف ----------
app.post(
  "/api/files/bulk",
  requireAuth,
  wrap(async (req, res) => {
    const { action, items, to } = req.body || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 200)
      return res.status(400).json({ ok: false, error: "لم تُحدَّد ملفات" });
    for (const it of items) {
      if (!it || !validStoredName(it.storedName) || !canAccess(req, it.owner))
        return res.status(403).json({ ok: false, error: "غير مصرح لك ببعض الملفات" });
    }
    const me = req.session.user.username;
    const touched = new Set();

    if (action === "delete") {
      for (const it of items) {
        await deleteOne(req, it.owner, it.storedName);
        touched.add(it.owner);
      }
      await activity.log("delete-file", me, `${items.length} ملف`);
      notify([...touched], { action: "delete", by: me });
      return res.json({ ok: true, count: items.length });
    }

    if (action === "move" || action === "copy") {
      if (!isAdmin(req)) return res.status(403).json({ ok: false, error: "النقل بين الحسابات للأدمن فقط" });
      const target = await users.getUserInfo(to);
      if (!target) return res.status(400).json({ ok: false, error: "الحساب المستهدف غير موجود" });
      let done = 0;
      for (const it of items) {
        if (it.owner === to && action === "move") continue;
        const src = fileKey(it.owner, it.storedName);
        const dst = fileKey(to, newStoredName(displayName(it.storedName)));
        if (action === "move") {
          await storage.moveFile(src, dst);
          await meta.rename(src, dst);
        } else {
          await storage.copyFile(src, dst);
          await meta.rename(src, dst, true);
        }
        await meta.set(dst, { movedBy: me, movedAt: Date.now() });
        touched.add(it.owner);
        done++;
      }
      touched.add(to);
      await activity.log(action === "move" ? "move" : "copy", me, `${done} ملف ← ${to}`);
      notify([...touched], { action, by: me, owner: to, count: done });
      return res.json({ ok: true, count: done });
    }

    res.status(400).json({ ok: false, error: "إجراء غير معروف" });
  })
);

// ---------- تنزيل عدة ملفات كملف ZIP ----------
const zipJobs = new Map(); // token -> { items, user, expiresAt }
app.post(
  "/api/zip",
  requireAuth,
  wrap(async (req, res) => {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 500)
      return res.status(400).json({ ok: false, error: "لم تُحدَّد ملفات" });
    for (const it of items) {
      if (!it || !validStoredName(it.storedName) || !canAccess(req, it.owner))
        return res.status(403).json({ ok: false, error: "غير مصرح لك ببعض الملفات" });
    }
    const token = crypto.randomBytes(16).toString("hex");
    zipJobs.set(token, { items, user: req.session.user.username, expiresAt: Date.now() + 5 * 60000 });
    res.json({ ok: true, url: `/zip/${token}` });
  })
);

app.get(
  "/zip/:token",
  requireAuth,
  wrap(async (req, res) => {
    const job = zipJobs.get(req.params.token);
    if (!job || job.expiresAt < Date.now() || job.user !== req.session.user.username)
      return res.status(404).send("انتهت صلاحية طلب التنزيل، أعد المحاولة");
    zipJobs.delete(req.params.token);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`jisr-${stamp}.zip`)}`);
    const zip = archiver("zip", { zlib: { level: 6 } });
    zip.on("error", () => res.destroy());
    zip.pipe(res);
    const used = new Set();
    const multiOwner = new Set(job.items.map((i) => i.owner)).size > 1;
    for (const it of job.items) {
      const found = await storage.getFileStream(fileKey(it.owner, it.storedName));
      if (!found) continue;
      let name = (multiOwner ? `${it.owner}/` : "") + displayName(it.storedName);
      let n = 2;
      while (used.has(name)) name = name.replace(/(\.[^.]*)?$/, (m) => ` (${n++})${m}`);
      used.add(name);
      zip.append(found.stream, { name });
    }
    await zip.finalize();
    await activity.log("zip", req.session.user.username, `${job.items.length} ملف`);
  })
);

// ---------- روابط مشاركة مؤقتة ----------
const SHARE_HOURS = { 1: 1, 24: 24, 72: 72, 168: 168 };
app.post(
  "/api/files/:owner/:storedName/share",
  requireAuth,
  fileRoute(async (req, res, owner, storedName, key) => {
    if (!(await storage.exists(key))) return res.status(404).json({ ok: false, error: "الملف غير موجود" });
    const hours = SHARE_HOURS[(req.body || {}).hours] || 24;
    const token = await share.createShare(owner, storedName, hours * 3600000);
    await activity.log("create-share", req.session.user.username, displayName(storedName));
    const url = `${getPublicUrl(req)}/s/${token}`;
    const qr = await QRCode.toDataURL(url, { margin: 1, scale: 5 });
    res.json({ ok: true, url, qr, expiresInHours: hours });
  })
);

app.get(
  "/s/:token",
  wrap(async (req, res) => {
    const entry = await share.resolveShare(req.params.token);
    if (!entry) return res.status(404).send("رابط المشاركة غير صالح أو انتهت صلاحيته");
    const found = await storage.getFileStream(fileKey(entry.owner, entry.storedName));
    if (!found) return res.status(404).send("الملف غير موجود");
    res.setHeader("Content-Type", "application/octet-stream");
    sendFileStream(res, found, displayName(entry.storedName), "attachment");
  })
);

// ---------- الحذف التلقائي للملفات المنتهية ----------
async function purgeExpired() {
  const m = await meta.all();
  const now = Date.now();
  const owners = new Set();
  for (const [key, v] of Object.entries(m)) {
    if (v.expiresAt && v.expiresAt < now && key.startsWith("users/")) {
      try {
        await storage.deleteFile(key);
      } catch (e) {}
      await meta.remove(key);
      owners.add(key.split("/")[1]);
      await activity.log("auto-delete", "النظام", displayName(key.split("/").slice(2).join("/")));
    }
  }
  if (owners.size) notify([...owners], { action: "delete" });
}
setInterval(() => purgeExpired().catch(() => {}), 30 * 60000);

// ---------- Socket.io ----------
io.engine.use(sessionMiddleware);
io.on("connection", (socket) => {
  const u = socket.request.session && socket.request.session.user;
  if (!u) return socket.disconnect(true);
  socket.join(`user:${u.username}`);
  if (u.role === "admin") socket.join("admins");
});

// ---------- معالجة الأخطاء ----------
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return res.destroy();
  res.status(500).json({ ok: false, error: "حدث خطأ في السيرفر" });
});

// ---------- إبقاء الموقع صاحيًا وقت الدوام ----------
// الخدمة المجانية في Render تنام بعد 15 دقيقة بلا زيارات. هنا يزور الموقع نفسه كل 10 دقائق
// من الأحد إلى الخميس، 8:00 صباحًا – 4:00 عصرًا بتوقيت الرياض فقط. الجمعة والسبت لا شيء، فينام.
// الإيقاظ الصباحي يتولاه GitHub Actions (.github/workflows/wake.yml) لأن الخادم النائم لا يوقظ نفسه.
const KEEPAWAKE_URL = process.env.KEEPAWAKE_URL || process.env.RENDER_EXTERNAL_URL || "";
function inWorkHours(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Riyadh", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(d);
  const wd = parts.find((p) => p.type === "weekday").value;
  const h = +parts.find((p) => p.type === "hour").value;
  return ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(wd) && h >= 8 && h < 16;
}
if (KEEPAWAKE_URL && process.env.KEEPAWAKE !== "off") {
  setInterval(() => {
    if (!inWorkHours()) return;
    fetch(KEEPAWAKE_URL.replace(/\/$/, "") + "/healthz", { signal: AbortSignal.timeout(20000) }).catch(() => {});
  }, 10 * 60 * 1000).unref();
}

// ---------- الإقلاع ----------
(async () => {
  const adminUsername = await users.ensureAdmin();
  await purgeExpired().catch(() => {});
  server.listen(PORT, "0.0.0.0", () => {
    console.log("========================================");
    console.log("  جِسر يعمل الآن 🚀");
    console.log(`  محليًا:            http://localhost:${PORT}`);
    console.log(`  بنفس الشبكة:        http://${getLocalIP()}:${PORT}`);
    console.log(`  حساب الأدمن:        ${adminUsername}`);
    console.log(`  وضع التخزين:        ${storage.USE_S3 ? "سحابي (دائم)" : "محلي (يُمسح عند إعادة التشغيل على الاستضافة المجانية)"}`);
    if (!SESSION_SECRET_SET) console.log("  ⚠️ SESSION_SECRET غير محدد — الجلسات تنتهي عند كل إعادة تشغيل");
    console.log("========================================");
  });
})();
