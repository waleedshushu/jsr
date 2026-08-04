// روابط مشاركة مؤقتة لملف واحد — تسمح لأي شخص بتنزيل ملف محدد بدون تسجيل دخول
const crypto = require("crypto");
const storage = require("./storage");

const SHARES_KEY = "_system/shares.json";
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 ساعة
let cache = null;

async function load() {
  if (cache) return cache;
  const buf = await storage.getFileBuffer(SHARES_KEY);
  cache = buf ? JSON.parse(buf.toString("utf8")) : {};
  return cache;
}

async function save(shares) {
  cache = shares;
  await storage.putFile(SHARES_KEY, Buffer.from(JSON.stringify(shares, null, 2)));
}

async function createShare(owner, storedName, ttlMs = DEFAULT_TTL_MS) {
  const shares = await load();
  const token = crypto.randomBytes(12).toString("hex");
  shares[token] = { owner, storedName, expiresAt: Date.now() + ttlMs };
  await save(shares);
  return token;
}

async function resolveShare(token) {
  const shares = await load();
  const entry = shares[token];
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    delete shares[token];
    await save(shares);
    return null;
  }
  return entry;
}

module.exports = { createShare, resolveShare };
