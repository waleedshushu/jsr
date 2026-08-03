// جِسر — سيرفر نقل الملفات بين الجوال والكمبيوتر عبر الشبكة المحلية
const express = require("express");
const http = require("http");
const path = require("path");
const os = require("os");
const fs = require("fs");
const multer = require("multer");
const QRCode = require("qrcode");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = path.join(__dirname, "public", "uploads");

// تأكد من وجود مجلد الرفع
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

// ---------- إعداد رفع الملفات ----------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    // نحافظ على الاسم الأصلي، ونضيف بادئة زمنية لتفادي التكرار
    const safeName = Buffer.from(file.originalname, "latin1").toString("utf8");
    const unique = Date.now() + "-" + Math.round(Math.random() * 1e6);
    cb(null, unique + "__" + safeName);
  },
});
const MAX_FILE_MB = parseInt(process.env.MAX_FILE_MB || "200", 10);
const upload = multer({ storage, limits: { fileSize: MAX_FILE_MB * 1024 * 1024 } });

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

// يبني الرابط العام بالاعتماد على الطلب نفسه (يشتغل صح سواء محليًا أو بعد الرفع على استضافة)
function getPublicUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, "");
  const proto = req.headers["x-forwarded-proto"] || req.protocol;
  const host = req.headers["x-forwarded-host"] || req.get("host");
  return `${proto}://${host}`;
}

function listFiles() {
  return fs
    .readdirSync(UPLOAD_DIR)
    .filter((f) => !f.startsWith("."))
    .map((f) => {
      const stat = fs.statSync(path.join(UPLOAD_DIR, f));
      const sepIndex = f.indexOf("__");
      const originalName = sepIndex !== -1 ? f.slice(sepIndex + 2) : f;
      return {
        storedName: f,
        name: originalName,
        size: stat.size,
        uploadedAt: stat.mtimeMs,
      };
    })
    .sort((a, b) => b.uploadedAt - a.uploadedAt);
}

// ---------- المسارات (API) ----------

// معلومات الاتصال (الرابط + رمز QR) — يُبنى من الطلب نفسه، فيعمل صح محليًا أو بعد النشر على الإنترنت
app.get("/api/info", async (req, res) => {
  const url = getPublicUrl(req);
  try {
    const qr = await QRCode.toDataURL(url, { margin: 1, scale: 6 });
    res.json({ url, qr });
  } catch (err) {
    res.status(500).json({ error: "تعذر إنشاء رمز QR" });
  }
});

// قائمة الملفات الحالية
app.get("/api/files", (req, res) => {
  res.json(listFiles());
});

// رفع ملف أو أكثر
app.post("/api/upload", (req, res) => {
  upload.array("files")(req, res, (err) => {
    if (err) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `حجم الملف أكبر من الحد المسموح (${MAX_FILE_MB} ميجا)`
          : "تعذر رفع الملف";
      return res.status(400).json({ ok: false, error: message });
    }
    io.emit("files-updated", listFiles());
    res.json({ ok: true, count: req.files ? req.files.length : 0 });
  });
});

// تنزيل ملف باسمه الأصلي
app.get("/download/:storedName", (req, res) => {
  const filePath = path.join(UPLOAD_DIR, req.params.storedName);
  if (!fs.existsSync(filePath)) return res.status(404).send("الملف غير موجود");
  const sepIndex = req.params.storedName.indexOf("__");
  const originalName =
    sepIndex !== -1 ? req.params.storedName.slice(sepIndex + 2) : req.params.storedName;
  res.download(filePath, originalName);
});

// حذف ملف
app.delete("/api/files/:storedName", (req, res) => {
  const filePath = path.join(UPLOAD_DIR, req.params.storedName);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  io.emit("files-updated", listFiles());
  res.json({ ok: true });
});

// ---------- Socket.io ----------
io.on("connection", (socket) => {
  socket.emit("files-updated", listFiles());
});

server.listen(PORT, "0.0.0.0", () => {
  const ip = getLocalIP();
  console.log("========================================");
  console.log("  جِسر يعمل الآن 🚀");
  console.log(`  محليًا:            http://localhost:${PORT}`);
  console.log(`  بنفس شبكة الواي فاي: http://${ip}:${PORT}`);
  console.log("  بعد النشر على استضافة، الرابط العام سيظهر تلقائيًا داخل الصفحة");
  console.log("========================================");
});
