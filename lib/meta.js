// بيانات إضافية لكل ملف: بصمة SHA-256، ملاحظة، تاريخ الحذف التلقائي.
// المفتاح هو مسار الملف في التخزين (users/<owner>/<storedName>).
const storage = require("./storage");

const META_KEY = "_system/meta.json";
let cache = null;
let writing = Promise.resolve();

async function load() {
  if (cache) return cache;
  const buf = await storage.getFileBuffer(META_KEY);
  cache = buf ? JSON.parse(buf.toString("utf8")) : {};
  return cache;
}

function save() {
  // تسلسل الكتابات حتى لا تتداخل
  writing = writing.then(() => storage.putFile(META_KEY, Buffer.from(JSON.stringify(cache))));
  return writing;
}

async function get(key) {
  const m = await load();
  return m[key] || {};
}

async function set(key, patch) {
  const m = await load();
  m[key] = { ...(m[key] || {}), ...patch };
  for (const k of Object.keys(m[key])) if (m[key][k] === null || m[key][k] === "") delete m[key][k];
  await save();
  return m[key];
}

async function remove(key) {
  const m = await load();
  if (m[key]) {
    delete m[key];
    await save();
  }
}

async function rename(oldKey, newKey, keepOld = false) {
  const m = await load();
  if (m[oldKey]) {
    m[newKey] = { ...m[oldKey] };
    if (!keepOld) delete m[oldKey];
    await save();
  }
}

async function all() {
  return load();
}

module.exports = { get, set, remove, rename, all };
