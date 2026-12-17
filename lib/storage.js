// طبقة التخزين — تدعم وضعين:
// 1) تخزين محلي على القرص (افتراضي، لا يحتاج إعداد، لكن غير دائم على استضافات مجانية)
// 2) تخزين سحابي متوافق مع S3 (مثل Cloudflare R2) — دائم حتى لو أعاد السيرفر التشغيل
//
// يتحدد الوضع تلقائيًا حسب وجود متغيرات البيئة S3_* بالأسفل.
// الملفات الكبيرة تُنقل كتيار (stream) بدل تحميلها كاملة في الذاكرة.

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

let s3 = null;
let C = null;
if (USE_S3) {
  const sdk = require("@aws-sdk/client-s3");
  C = sdk;
  s3 = new sdk.S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT,
    // Backblaze B2 و Cloudflare R2 ترفض ترويسات التحقق الجديدة (CRC32) التي ترسلها نسخ AWS SDK الحديثة افتراضيًا
    requestChecksumCalculation: "WHEN_REQUIRED",
    // عنوان بنمط المسار (endpoint/bucket) — يدعمه B2 و R2، ويتجنب مشاكل أسماء الحاويات
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
  });
}
const BUCKET = process.env.S3_BUCKET;

function isNotFound(err) {
  return (
    err &&
    (err.name === "NoSuchKey" || err.name === "NotFound" || err.Code === "NoSuchKey" ||
      (err.$metadata && err.$metadata.httpStatusCode === 404))
  );
}

// يحوّل مفتاح منطقي إلى مسار محلي آمن داخل مجلد uploads فقط
function localPathFor(key) {
  const full = path.resolve(LOCAL_DIR, key.replace(/\\/g, "/"));
  if (!full.startsWith(path.resolve(LOCAL_DIR) + path.sep)) throw new Error("مسار غير صالح");
  return full;
}

// ---------- كتابة ----------
async function putFile(key, buffer) {
  if (USE_S3) {
    await s3.send(new C.PutObjectCommand({ Bucket: BUCKET, Key: key, Body: buffer }));
  } else {
    const p = localPathFor(key);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, buffer);
  }
}

// يرفع ملفًا موجودًا على القرص (ملف مؤقت) دون تحميله كاملًا في الذاكرة
async function putFileFromPath(key, srcPath) {
  if (USE_S3) {
    const size = fs.statSync(srcPath).size;
    await s3.send(
      new C.PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: fs.createReadStream(srcPath),
        ContentLength: size,
      })
    );
  } else {
    const p = localPathFor(key);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    await fs.promises.copyFile(srcPath, p);
  }
}

// ---------- قراءة ----------
async function getFileBuffer(key) {
  if (USE_S3) {
    try {
      const res = await s3.send(new C.GetObjectCommand({ Bucket: BUCKET, Key: key }));
      const chunks = [];
      for await (const chunk of res.Body) chunks.push(chunk);
      return Buffer.concat(chunks);
    } catch (err) {
      if (isNotFound(err)) return null; // أول تشغيل: الملف غير موجود بعد
      throw err;
    }
  }
  const p = localPathFor(key);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p);
}

// يرجع { stream, size } أو null
async function getFileStream(key) {
  if (USE_S3) {
    try {
      const res = await s3.send(new C.GetObjectCommand({ Bucket: BUCKET, Key: key }));
      return { stream: res.Body, size: res.ContentLength };
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }
  const p = localPathFor(key);
  if (!fs.existsSync(p)) return null;
  return { stream: fs.createReadStream(p), size: fs.statSync(p).size };
}

async function exists(key) {
  if (USE_S3) {
    try {
      await s3.send(new C.HeadObjectCommand({ Bucket: BUCKET, Key: key }));
      return true;
    } catch (err) {
      if (isNotFound(err)) return false;
      throw err;
    }
  }
  return fs.existsSync(localPathFor(key));
}

// ---------- حذف / نسخ / نقل ----------
async function deleteFile(key) {
  if (USE_S3) {
    await s3.send(new C.DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  } else {
    const p = localPathFor(key);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

async function copyFile(srcKey, dstKey) {
  if (USE_S3) {
    await s3.send(
      new C.CopyObjectCommand({
        Bucket: BUCKET,
        Key: dstKey,
        CopySource: `${BUCKET}/${srcKey.split("/").map(encodeURIComponent).join("/")}`,
      })
    );
  } else {
    const dst = localPathFor(dstKey);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    await fs.promises.copyFile(localPathFor(srcKey), dst);
  }
}

async function moveFile(srcKey, dstKey) {
  await copyFile(srcKey, dstKey);
  await deleteFile(srcKey);
}

// ---------- سرد الملفات ضمن بادئة ----------
// يرجع مصفوفة { key, size, lastModified }
async function listFiles(prefix = "") {
  if (USE_S3) {
    const out = [];
    let ContinuationToken;
    do {
      const res = await s3.send(
        new C.ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken })
      );
      (res.Contents || []).forEach((obj) =>
        out.push({ key: obj.Key, size: obj.Size, lastModified: obj.LastModified.getTime() })
      );
      ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return out;
  }
  const baseDir = path.join(LOCAL_DIR, prefix);
  if (!fs.existsSync(baseDir)) return [];
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, r);
      else {
        const st = fs.statSync(full);
        out.push({ key: `${prefix}${r}`, size: st.size, lastModified: st.mtimeMs });
      }
    }
  };
  walk(baseDir, "");
  return out;
}

module.exports = {
  putFile,
  putFileFromPath,
  getFileBuffer,
  getFileStream,
  exists,
  deleteFile,
  copyFile,
  moveFile,
  listFiles,
  USE_S3,
};
