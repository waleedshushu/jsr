// إدارة حسابات المستخدمين — حساب أدمن واحد (من متغيرات البيئة) + حسابات ضيوف ينشئها الأدمن.
// يُخزَّن ملف المستخدمين نفسه عبر طبقة storage، فيبقى دائمًا لو استخدمت تخزين سحابي.

const bcrypt = require("bcryptjs");
const storage = require("./storage");

const USERS_KEY = "_system/users.json";
const MIN_PW = parseInt(process.env.MIN_PASSWORD_LENGTH || "8", 10);
const USERNAME_RE = /^[\p{L}\p{N}_.-]{2,32}$/u;

function validatePassword(pw) {
  if (!pw || pw.length < MIN_PW) throw new Error(`كلمة المرور يجب ألا تقل عن ${MIN_PW} أحرف`);
}
let cache = null; // { [username]: { passwordHash, role } }

async function loadUsers() {
  if (cache) return cache;
  const buf = await storage.getFileBuffer(USERS_KEY);
  cache = buf ? JSON.parse(buf.toString("utf8")) : {};
  return cache;
}

async function saveUsers(users) {
  cache = users;
  await storage.putFile(USERS_KEY, Buffer.from(JSON.stringify(users, null, 2)));
}

// يتأكد من وجود حساب الأدمن (يُنشأ أو تُحدَّث كلمة سره من متغيرات البيئة عند كل إقلاع)
async function ensureAdmin() {
  const username = process.env.ADMIN_USERNAME || "admin";
  const password = process.env.ADMIN_PASSWORD;
  let pw = password;
  if (!pw) {
    pw = require("crypto").randomBytes(9).toString("base64url");
    console.warn("⚠️  لم تُحدَّد ADMIN_PASSWORD — كلمة مرور مؤقتة لهذا التشغيل فقط: " + pw);
  }
  const users = await loadUsers();
  users[username] = {
    ...(users[username] || {}),
    passwordHash: bcrypt.hashSync(pw, 10),
    role: "admin",
  };
  await saveUsers(users);
  return username;
}

async function verifyLogin(username, password) {
  const users = await loadUsers();
  const user = users[username];
  if (!user) return null;
  const ok = bcrypt.compareSync(password, user.passwordHash);
  if (!ok) return null;
  user.lastLogin = Date.now();
  await saveUsers(users);
  return { username, role: user.role };
}

async function listGuests() {
  const users = await loadUsers();
  return Object.entries(users)
    .filter(([, u]) => u.role === "guest")
    .map(([username, u]) => ({ username, lastLogin: u.lastLogin || null, createdAt: u.createdAt || null }));
}

async function listAll() {
  const users = await loadUsers();
  return Object.entries(users).map(([username, u]) => ({ username, role: u.role }));
}

async function createGuest(username, password) {
  const users = await loadUsers();
  if (!USERNAME_RE.test(username) || /^\.+$/.test(username))
    throw new Error("اسم المستخدم من 2 إلى 32 حرفًا (حروف وأرقام و _ . - فقط)");
  if (users[username]) throw new Error("اسم المستخدم موجود مسبقًا");
  validatePassword(password);
  users[username] = { passwordHash: bcrypt.hashSync(password, 10), role: "guest", createdAt: Date.now() };
  await saveUsers(users);
}

async function deleteGuest(username) {
  const users = await loadUsers();
  if (!users[username] || users[username].role !== "guest") throw new Error("حساب غير موجود");
  delete users[username];
  await saveUsers(users);
}

async function userStillValid(username) {
  const users = await loadUsers();
  return !!users[username];
}

async function changePassword(username, currentPassword, newPassword) {
  const usersMap = await loadUsers();
  const user = usersMap[username];
  if (!user) throw new Error("الحساب غير موجود");
  const ok = bcrypt.compareSync(currentPassword, user.passwordHash);
  if (!ok) throw new Error("كلمة المرور الحالية غير صحيحة");
  validatePassword(newPassword);
  user.passwordHash = bcrypt.hashSync(newPassword, 10);
  usersMap[username] = user;
  await saveUsers(usersMap);
}

async function resetGuestPassword(username, newPassword) {
  const usersMap = await loadUsers();
  const user = usersMap[username];
  if (!user || user.role !== "guest") throw new Error("حساب غير موجود");
  validatePassword(newPassword);
  user.passwordHash = bcrypt.hashSync(newPassword, 10);
  usersMap[username] = user;
  await saveUsers(usersMap);
}

async function getUserInfo(username) {
  const usersMap = await loadUsers();
  const user = usersMap[username];
  if (!user) return null;
  return { username, role: user.role };
}

module.exports = {
  ensureAdmin,
  verifyLogin,
  listGuests,
  createGuest,
  deleteGuest,
  userStillValid,
  changePassword,
  resetGuestPassword,
  getUserInfo,
  listAll,
  MIN_PW,
};
