// سجل نشاط بسيط — يحتفظ بآخر الأحداث (رفع، حذف، دخول، إدارة حسابات) لعرضها للأدمن
const storage = require("./storage");

const LOG_KEY = "_system/activity.json";
const MAX_ENTRIES = 200;
let cache = null;

async function load() {
  if (cache) return cache;
  const buf = await storage.getFileBuffer(LOG_KEY);
  cache = buf ? JSON.parse(buf.toString("utf8")) : [];
  return cache;
}

async function log(type, username, detail = "") {
  const entries = await load();
  entries.unshift({ type, username, detail, at: Date.now() });
  if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES;
  cache = entries;
  await storage.putFile(LOG_KEY, Buffer.from(JSON.stringify(entries, null, 2)));
}

async function list(limit = 50) {
  const entries = await load();
  return entries.slice(0, limit);
}

module.exports = { log, list };
