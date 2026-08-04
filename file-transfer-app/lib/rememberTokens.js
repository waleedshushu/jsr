// رموز "تذكرني" — تسمح بالبقاء مسجّلاً حتى لو أعاد السيرفر تشغيل نفسه (خلافًا لجلسة express-session العادية
// التي تُخزَّن بالذاكرة وتُفقد عند إعادة التشغيل). تُخزَّن هنا عبر طبقة storage فتبقى دائمة.

const crypto = require("crypto");
const storage = require("./storage");

const TOKENS_KEY = "_system/remember-tokens.json";
const TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 يوم
let cache = null;

async function load() {
  if (cache) return cache;
  const buf = await storage.getFileBuffer(TOKENS_KEY);
  cache = buf ? JSON.parse(buf.toString("utf8")) : {};
  return cache;
}

async function save(map) {
  cache = map;
  await storage.putFile(TOKENS_KEY, Buffer.from(JSON.stringify(map, null, 2)));
}

async function createToken(username) {
  const map = await load();
  const token = crypto.randomBytes(24).toString("hex");
  map[token] = { username, expiresAt: Date.now() + TTL_MS };
  await save(map);
  return token;
}

async function resolveToken(token) {
  const map = await load();
  const entry = map[token];
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    delete map[token];
    await save(map);
    return null;
  }
  return entry.username;
}

async function revokeToken(token) {
  const map = await load();
  if (map[token]) {
    delete map[token];
    await save(map);
  }
}

module.exports = { createToken, resolveToken, revokeToken, TTL_MS };
