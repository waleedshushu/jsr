// جِسر — سيرفر نقل الملفات، بحسابات أدمن/ضيوف وتخزين قابل للدوام (محلي أو سحابي)
const express = require("express");
const http = require("http");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const multer = require("multer");
const QRCode = require("qrcode");
const session = require("express-session");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const { Server } = require("socket.io");

const storage = require("./lib/storage");
const users = require("./lib/users");
const activity = require("./lib/activity");
const share = require("./lib/share");
const rememberTokens = require("./lib/rememberTokens");

const PORT = process.env.PORT || 3000;
const MAX_FILE_MB = parseInt(process.env.MAX_FILE_MB || "200", 10);
const MAX_USER_MB = parseInt(process.env.MAX_USER_MB || "1024", 10); // حصة كل ضيف (الأدمن بلا حد)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.set("trust proxy", 1);
app.use(express.json());
app.use(cookieParser());
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 24 * 7, // أسبوع
    },
  })
);

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  maxAge: rememberTokens.TTL_MS,
};

// لو ما فيه جلسة نشطة (مثلاً بعد إعادة تشغيل السيرفر المجاني)، حاول استرجاع الدخول من كوكي "تذكرني"
app.use(async (req, res, next) => {
  if (!req.session.user && req.cookies && req.cookies.remember_token) {
    const username = await rememberTokens.resolveToken(req.cookies.remember_token);
    if (username) {
      const info = await users.getUserInfo(username);
      if (info) req.session.user = info;
    }
  }
  next();
});

app.use(express.static(path.join(__dirname, "public")));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "محاولات دخول كثيرة، حاول بعد شوي" },
});

// ---------- أدوات مساعدة ----------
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

async function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ ok: false, error: "يلزم تسجيل الدخول" });
  const stillValid = await users.userStillValid(req.session.user.username);
  if (!stillValid) {
    req.session.destroy(() => {});
    return res.status(401).json({ ok: false, error: "تم إلغاء هذا الحساب" });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin") {
    return res.status(403).json({ ok: false, error: "هذا الإجراء للأدمن فقط" });
  }
  next();
}

// يحوّل سجلات storage.listFiles الخام إلى شكل جاهز للواجهة
function toFileEntry(raw) {
  // المفتاح شكله: users/<username>/<storedName>
  const parts = raw.key.split("/");
  const owner = parts[1];
  const storedName = parts.slice(2).join("/");
  const sepIndex = storedName.indexOf("__");
  const name = sepIndex !== -1 ? storedName.slice(sepIndex + 2) : storedName;
  return {
    owner,
    storedName,
    name,
    size: raw.size,
    uploadedAt: raw.lastModified,
  };
}

async function listFilesForSession(sessionUser) {
  const prefix = sessionUser.role === "admin" ? "users/" : `users/${sessionUser.username}/`;
  const raw = await storage.listFiles(prefix);
  return raw.map(toFileEntry).sort((a, b) => b.uploadedAt - a.uploadedAt);
}

async function broadcastRefresh() {
  io.emit("files-changed");
}

// ---------- المصادقة ----------
app.post("/api/login", loginLimiter, async (req, res) => {
  const { username, password, remember } = req.body || {};
  if (!username || !password) return res.status(400).json({ ok: false, error: "أدخل اسم المستخدم وكلمة المرور" });
  const user = await users.verifyLogin(username, password);
  if (!user) return res.status(401).json({ ok: false, error: "بيانات الدخول غير صحيحة" });
  req.session.user = user;
  if (remember) {
    const token = await rememberTokens.createToken(user.username);
    res.cookie("remember_token", token, COOKIE_OPTS);
  }
  await activity.log("login", user.username);
  res.json({ ok: true, user });
});

app.post("/api/logout", async (req, res) => {
  if (req.cookies && req.cookies.remember_token) {
    await rememberTokens.revokeToken(req.cookies.remember_token);
    res.clearCookie("remember_token");
  }
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/me", (req, res) => {
  res.json({ user: req.session.user || null });
});

app.post("/api/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ ok: false, error: "أدخل كلمة المرور الحالية والجديدة" });
  }
  try {
    await users.changePassword(req.session.user.username, currentPassword, newPassword);
    await activity.log("change-password", req.session.user.username);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ---------- إدارة حسابات الضيوف (أدمن فقط) ----------
app.get("/api/users", requireAdmin, async (req, res) => {
  res.json({ guests: await users.listGuests() });
});

app.get("/api/activity", requireAdmin, async (req, res) => {
  res.json({ events: await activity.list(50) });
});

app.post("/api/users", requireAdmin, async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password || password.length < 4) {
    return res.status(400).json({ ok: false, error: "اسم المستخدم وكلمة مرور لا تقل عن 4 أحرف مطلوبان" });
  }
  try {
    await users.createGuest(username.trim(), password);
    await activity.log("create-guest", req.session.user.username, username.trim());
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post("/api/users/:username/reset-password", requireAdmin, async (req, res) => {
  const { newPassword } = req.body || {};
  try {
    await users.resetGuestPassword(req.params.username, newPassword);
    await activity.log("reset-password", req.session.user.username, req.params.username);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete("/api/users/:username", requireAdmin, async (req, res) => {
  try {
    await users.deleteGuest(req.params.username);
    // احذف ملفات هذا الضيف أيضًا
    const raw = await storage.listFiles(`users/${req.params.username}/`);
    for (const f of raw) await storage.deleteFile(f.key);
    await activity.log("delete-guest", req.session.user.username, req.params.username);
    await broadcastRefresh();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ---------- معلومات الرابط ورمز QR (عام، لا يحتاج دخول) ----------
app.get("/api/info", async (req, res) => {
  const url = getPublicUrl(req);
  try {
    const qr = await QRCode.toDataURL(url, { margin: 1, scale: 6 });
    res.json({ url, qr });
  } catch (err) {
    res.status(500).json({ error: "تعذر إنشاء رمز QR" });
  }
});

// ---------- الملفات ----------
app.get("/api/files", requireAuth, async (req, res) => {
  res.json(await listFilesForSession(req.session.user));
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024 },
});

app.post("/api/upload", requireAuth, (req, res) => {
  upload.array("files")(req, res, async (err) => {
    if (err) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `حجم الملف أكبر من الحد المسموح (${MAX_FILE_MB} ميجا)`
          : "تعذر رفع الملف";
      return res.status(400).json({ ok: false, error: message });
    }
    const { username, role } = req.session.user;
    const incomingBytes = (req.files || []).reduce((sum, f) => sum + f.size, 0);

    if (role !== "admin") {
      const existing = await storage.listFiles(`users/${username}/`);
      const usedBytes = existing.reduce((sum, f) => sum + f.size, 0);
      const quotaBytes = MAX_USER_MB * 1024 * 1024;
      if (usedBytes + incomingBytes > quotaBytes) {
        return res.status(400).json({
          ok: false,
          error: `تجاوزت حصتك المسموحة (${MAX_USER_MB} ميجا). احذف ملفات قديمة أو تواصل مع الأدمن.`,
        });
      }
    }

    for (const file of req.files || []) {
      const safeName = Buffer.from(file.originalname, "latin1").toString("utf8");
      const unique = Date.now() + "-" + Math.round(Math.random() * 1e6);
      const storedName = `${unique}__${safeName}`;
      await storage.putFile(`users/${username}/${storedName}`, file.buffer);
    }
    await activity.log("upload", username, `${req.files ? req.files.length : 0} ملف`);
    await broadcastRefresh();
    res.json({ ok: true, count: req.files ? req.files.length : 0 });
  });
});

// خرائط أنواع الملفات المدعومة للمعاينة داخل المتصفح
const PREVIEW_MIME = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp",
  pdf: "application/pdf",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8", md: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
};

function extOf(name) {
  return name.split(".").pop().toLowerCase();
}

// معاينة اختيارية داخل المتصفح (بدون إجبار تنزيل) — لنفس صلاحيات التنزيل
app.get("/view/:owner/:storedName", requireAuth, async (req, res) => {
  const { owner, storedName } = req.params;
  if (req.session.user.role !== "admin" && req.session.user.username !== owner) {
    return res.status(403).send("غير مصرح لك بهذا الملف");
  }
  const mime = PREVIEW_MIME[extOf(storedName)];
  if (!mime) return res.status(415).send("لا تتوفر معاينة لهذا النوع من الملفات");
  const buf = await storage.getFileBuffer(`users/${owner}/${storedName}`);
  if (!buf) return res.status(404).send("الملف غير موجود");
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Disposition", "inline");
  res.send(buf);
});

app.get("/download/:owner/:storedName", requireAuth, async (req, res) => {
  const { owner, storedName } = req.params;
  if (req.session.user.role !== "admin" && req.session.user.username !== owner) {
    return res.status(403).send("غير مصرح لك بهذا الملف");
  }
  const buf = await storage.getFileBuffer(`users/${owner}/${storedName}`);
  if (!buf) return res.status(404).send("الملف غير موجود");
  const sepIndex = storedName.indexOf("__");
  const originalName = sepIndex !== -1 ? storedName.slice(sepIndex + 2) : storedName;
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(originalName)}`);
  res.send(buf);
});

app.get("/api/quota", requireAuth, async (req, res) => {
  const { username, role } = req.session.user;
  if (role === "admin") return res.json({ unlimited: true });
  const existing = await storage.listFiles(`users/${username}/`);
  const usedBytes = existing.reduce((sum, f) => sum + f.size, 0);
  res.json({ unlimited: false, usedBytes, quotaBytes: MAX_USER_MB * 1024 * 1024 });
});

app.delete("/api/files/:owner/:storedName", requireAuth, async (req, res) => {
  const { owner, storedName } = req.params;
  if (req.session.user.role !== "admin" && req.session.user.username !== owner) {
    return res.status(403).json({ ok: false, error: "غير مصرح لك بهذا الملف" });
  }
  await storage.deleteFile(`users/${owner}/${storedName}`);
  await activity.log("delete-file", req.session.user.username, storedName);
  await broadcastRefresh();
  res.json({ ok: true });
});

// ---------- روابط مشاركة مؤقتة لملف واحد (بدون تسجيل دخول) ----------
app.post("/api/files/:owner/:storedName/share", requireAuth, async (req, res) => {
  const { owner, storedName } = req.params;
  if (req.session.user.role !== "admin" && req.session.user.username !== owner) {
    return res.status(403).json({ ok: false, error: "غير مصرح لك بهذا الملف" });
  }
  const exists = await storage.getFileBuffer(`users/${owner}/${storedName}`);
  if (!exists) return res.status(404).json({ ok: false, error: "الملف غير موجود" });
  const token = await share.createShare(owner, storedName);
  await activity.log("create-share", req.session.user.username, storedName);
  res.json({ ok: true, url: `${getPublicUrl(req)}/s/${token}`, expiresInHours: 24 });
});

app.get("/s/:token", async (req, res) => {
  const entry = await share.resolveShare(req.params.token);
  if (!entry) return res.status(404).send("رابط المشاركة غير صالح أو انتهت صلاحيته");
  const buf = await storage.getFileBuffer(`users/${entry.owner}/${entry.storedName}`);
  if (!buf) return res.status(404).send("الملف غير موجود");
  const sepIndex = entry.storedName.indexOf("__");
  const originalName = sepIndex !== -1 ? entry.storedName.slice(sepIndex + 2) : entry.storedName;
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(originalName)}`);
  res.send(buf);
});

// ---------- Socket.io: مجرد إشعار بضرورة إعادة الجلب (كل عميل يجلب حسب صلاحياته) ----------
io.on("connection", (socket) => {
  socket.emit("files-changed");
});

// ---------- الإقلاع ----------
(async () => {
  const adminUsername = await users.ensureAdmin();
  server.listen(PORT, "0.0.0.0", () => {
    const ip = getLocalIP();
    console.log("========================================");
    console.log("  جِسر يعمل الآن 🚀");
    console.log(`  محليًا:            http://localhost:${PORT}`);
    console.log(`  بنفس شبكة الواي فاي: http://${ip}:${PORT}`);
    console.log(`  حساب الأدمن:        ${adminUsername}`);
    console.log(`  وضع التخزين:        ${storage.USE_S3 ? "سحابي (دائم)" : "محلي (قد لا يكون دائمًا)"}`);
    console.log("========================================");
  });
})();
