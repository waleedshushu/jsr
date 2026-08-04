// طبقة التخزين — تدعم وضعين:
// 1) تخزين محلي على القرص (افتراضي، لا يحتاج إعداد، لكن غير دائم على استضافات مجانية)
// 2) تخزين سحابي متوافق مع S3 (مثل Cloudflare R2) — دائم حتى لو أعاد السيرفر التشغيل
//
// يتحدد الوضع تلقائيًا حسب وجود متغيرات البيئة S3_* بالأسفل.

const fs = require("fs");
const path = require("path");

const USE_S3 = !!(
  process.env.S3_ENDPOINT &&
  process.env.S3_ACCESS_KEY_ID &&
  process.env.S3_SECRET_ACCESS_KEY &&
  process.env.S3_BUCKET
);

const LOCAL_DIR = path.join(__dirname, "..", "data", "uploads");
if (!USE_S3 && !fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });

let s3Client = null;
let S3Commands = null;
if (USE_S3) {
  const {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
    ListObjectsV2Command,
  } = require("@aws-sdk/client-s3");
  S3Commands = { PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command };
  s3Client = new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
  });
}

const BUCKET = process.env.S3_BUCKET;

// يحوّل مسار مفتاح (key) إلى مسار ملف محلي آمن (يمنع الخروج خارج مجلد uploads)
function localPathFor(key) {
  const safe = key.replace(/\.\./g, "");
  return path.join(LOCAL_DIR, safe);
}

// ---------- رفع ملف ----------
// key: المسار المنطقي للملف، مثل "users/ali/172839__photo.png"
// buffer: محتوى الملف (Buffer)
async function putFile(key, buffer) {
  if (USE_S3) {
    await s3Client.send(
      new S3Commands.PutObjectCommand({ Bucket: BUCKET, Key: key, Body: buffer })
    );
  } else {
    const filePath = localPathFor(key);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buffer);
  }
}

// ---------- قراءة ملف (لإرساله للتنزيل) ----------
async function getFileBuffer(key) {
  if (USE_S3) {
    const res = await s3Client.send(
      new S3Commands.GetObjectCommand({ Bucket: BUCKET, Key: key })
    );
    const chunks = [];
    for await (const chunk of res.Body) chunks.push(chunk);
    return Buffer.concat(chunks);
  } else {
    const filePath = localPathFor(key);
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath);
  }
}

// ---------- حذف ملف ----------
async function deleteFile(key) {
  if (USE_S3) {
    await s3Client.send(new S3Commands.DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  } else {
    const filePath = localPathFor(key);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
}

// ---------- سرد الملفات ضمن بادئة معيّنة (prefix) ----------
// يرجع مصفوفة { key, size, lastModified }
async function listFiles(prefix = "") {
  if (USE_S3) {
    const out = [];
    let ContinuationToken;
    do {
      const res = await s3Client.send(
        new S3Commands.ListObjectsV2Command({
          Bucket: BUCKET,
          Prefix: prefix,
          ContinuationToken,
        })
      );
      (res.Contents || []).forEach((obj) => {
        out.push({ key: obj.Key, size: obj.Size, lastModified: obj.LastModified.getTime() });
      });
      ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return out;
  } else {
    const baseDir = path.join(LOCAL_DIR, prefix);
    if (!fs.existsSync(baseDir)) return [];
    const out = [];
    const walk = (dir, relPrefix) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith(".")) continue;
        const full = path.join(dir, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(full, rel);
        } else {
          const stat = fs.statSync(full);
          out.push({ key: `${prefix}${rel}`, size: stat.size, lastModified: stat.mtimeMs });
        }
      }
    };
    walk(baseDir, "");
    return out;
  }
}

module.exports = { putFile, getFileBuffer, deleteFile, listFiles, USE_S3 };
