// ===== جِسر — الطبقة الفاخرة: بطاقة النقل، الخلفية الحية، الإضاءة والميلان =====
"use strict";
const Premium = (() => {
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
  const fmt = (b) => {
    if (!isFinite(b) || b < 0) b = 0;
    const u = ["بايت", "ك.ب", "م.ب", "ج.ب"];
    let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i ? b.toFixed(b < 10 ? 1 : 0) : Math.round(b)) + " " + u[i];
  };
  const fmtTime = (s) => {
    if (!isFinite(s) || s <= 0) return "";
    if (s < 60) return `${Math.ceil(s)} ث`;
    return `${Math.floor(s / 60)}:${String(Math.ceil(s % 60)).padStart(2, "0")} د`;
  };

  // ======================================================
  // بطاقة النقل (الرفع والتنزيل)
  // ======================================================
  // بطاقة بسيطة: اسم الملف والنسبة، وشريط يمتلئ من اليمين إلى اليسار، وتحته السرعة والوقت المتبقي
  let hud, s = {};
  function build() {
    if (hud) return hud;
    hud = document.createElement("div");
    hud.id = "xfer";
    hud.setAttribute("role", "status");
    hud.setAttribute("aria-live", "polite");
    hud.innerHTML = `
      <div class="x-card">
        <div class="x-top">
          <span class="x-ic"><svg viewBox="0 0 24 24"><path class="x-arrow" d="M12 19V6m0 0l-5 5m5-5l5 5"/><path class="x-ok" d="M5 12.5l4.5 4.5L19 7"/><path class="x-no" d="M7 7l10 10M17 7L7 17"/></svg></span>
          <div class="x-text"><span class="x-title"></span><span class="x-name"></span></div>
          <b class="x-pct">0%</b>
          <button class="x-close" aria-label="إخفاء">×</button>
        </div>
        <div class="x-bar"><span></span></div>
        <div class="x-meta"><span class="x-speed"></span><span class="x-eta"></span><span class="x-count"></span></div>
      </div>`;
    document.body.appendChild(hud);
    hud.querySelector(".x-close").onclick = () => hide();
    return hud;
  }
  const q = (c) => hud.querySelector(c);
  function setPct(p) {
    p = Math.max(0, Math.min(100, p));
    q(".x-bar span").style.width = p + "%";
    q(".x-pct").textContent = Math.round(p) + "%";
  }
  function open({ mode = "up", title, name = "", indeterminate = false }) {
    build();
    clearTimeout(s.hideT);
    s = { lastT: performance.now(), lastB: 0, speed: 0 };
    hud.className = `show mode-${mode}${indeterminate ? " indet" : ""}`;
    q(".x-title").textContent = title || (mode === "up" ? "جارٍ الرفع" : "جارٍ التنزيل");
    q(".x-name").textContent = name;
    ["x-speed", "x-eta", "x-count"].forEach((c) => (q("." + c).textContent = ""));
    q(".x-bar span").style.transition = "none";
    setPct(0);
    void hud.offsetWidth;
    q(".x-bar span").style.transition = "";
    if (indeterminate) q(".x-pct").textContent = "";
  }
  function progress({ loaded, total, name, idx, count }) {
    if (!hud || !hud.classList.contains("show")) return;
    const now = performance.now(), dt = (now - s.lastT) / 1000;
    if (dt > 0.3) {
      const inst = (loaded - s.lastB) / dt;
      s.speed = s.speed ? s.speed * 0.7 + inst * 0.3 : inst;
      s.lastT = now; s.lastB = loaded;
      q(".x-speed").textContent = s.speed > 0 ? fmt(s.speed) + "/ث" : "";
      const left = total && s.speed > 0 ? fmtTime((total - loaded) / s.speed) : "";
      q(".x-eta").textContent = left ? "باقي " + left : "";
    }
    if (name != null) q(".x-name").textContent = name;
    q(".x-count").textContent = count > 1 ? `${idx} من ${count}` : "";
    if (total) { hud.classList.remove("indet"); setPct((loaded / total) * 100); }
    else q(".x-pct").textContent = fmt(loaded);
  }
  function success(text, sub = "") {
    if (!hud) return;
    hud.classList.remove("indet");
    setPct(100);
    hud.classList.add("done");
    q(".x-title").textContent = text;
    q(".x-name").textContent = sub;
    ["x-eta", "x-count"].forEach((c) => (q("." + c).textContent = ""));
    s.hideT = setTimeout(hide, 2600);
  }
  function error(text) {
    if (!hud) return;
    hud.classList.remove("indet");
    hud.classList.add("err");
    q(".x-title").textContent = text;
    s.hideT = setTimeout(hide, 4200);
  }
  function hide() { if (hud) hud.classList.remove("show"); }

  // قصاصات ملونة تنطلق من نقطة
  function confetti(x, y, n = 26) {
    if (reduce()) return;
    const colors = ["#2DD4BF", "#F3B23F", "#7DD3FC", "#5ED69A", "#FF8A65", "#FFD66B"];
    for (let i = 0; i < n; i++) {
      const c = document.createElement("i");
      c.className = "confetti";
      const w = 5 + Math.random() * 5;
      c.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${w * (Math.random() > .5 ? 2.2 : 1)}px;background:${colors[i % colors.length]};border-radius:${Math.random() > .6 ? "50%" : "2px"}`;
      document.body.appendChild(c);
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 110;
      const dx = Math.cos(a) * v, dy = Math.sin(a) * v - 70;
      c.animate([
        { transform: "translate(-50%,-50%) rotate(0) scale(1)", opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${Math.random() * 540}deg) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx * 1.2}px), calc(-50% + ${dy + 120}px)) rotate(${Math.random() * 900}deg) scale(.6)`, opacity: 0 },
      ], { duration: 1100 + Math.random() * 500, easing: "cubic-bezier(.2,.7,.3,1)" }).finished.then(() => c.remove());
    }
  }

  // ======================================================
  // تنزيل بنسبة حقيقية (للملفات حتى 120 ميجا)، وما فوقها يُنزَّل مباشرة
  // ======================================================
  const DL_LIMIT = 120 * 1048576;
  async function download(url, name, size) {
    const canStream = window.ReadableStream && window.fetch && "download" in HTMLAnchorElement.prototype;
    if (!canStream || (size && size > DL_LIMIT)) {
      open({ mode: "down", title: "بدأ التنزيل", name, indeterminate: true });
      location.href = url;
      setTimeout(() => success("بدأ التنزيل في جهازك", name), 900);
      return;
    }
    open({ mode: "down", name });
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) throw new Error(res.status === 404 ? "الملف غير موجود" : "تعذر التنزيل");
      const total = +res.headers.get("content-length") || size || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        progress({ loaded: got, total });
      }
      const blob = new Blob(chunks, { type: res.headers.get("content-type") || "application/octet-stream" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      success("اكتمل التنزيل", `${name} · ${fmt(got)}`);
    } catch (e) {
      error(e.message || "تعذر التنزيل");
    }
  }

  // ======================================================
  // الخلفية الحية + الإضاءة التي تتبع المؤشر + ميلان البطاقات
  // ======================================================
  function aurora() {
    if (document.getElementById("aurora")) return;
    const a = document.createElement("div");
    a.id = "aurora";
    a.setAttribute("aria-hidden", "true");
    a.innerHTML = "<i></i><i></i><i></i><span class='grain'></span>";
    document.body.prepend(a);
  }
  const SPOT = ".card, .stat, .file-row, .login-card, .hero-banner";
  function spotlight(e) {
    const el = e.target.closest && e.target.closest(SPOT);
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", e.clientX - r.left + "px");
    el.style.setProperty("--my", e.clientY - r.top + "px");
  }
  const TILT = ".stat, .hero-banner, .file-card";
  function tilt(e) {
    const el = e.target.closest && e.target.closest(TILT);
    document.querySelectorAll(".tilting").forEach((t) => { if (t !== el) { t.classList.remove("tilting"); t.style.transform = ""; } });
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    const k = el.classList.contains("hero-banner") ? 3 : 7;
    el.classList.add("tilting");
    el.style.transform = `perspective(900px) rotateX(${(-py * k).toFixed(2)}deg) rotateY(${(px * k).toFixed(2)}deg) translateY(-2px)`;
  }
  // أزرار مغناطيسية خفيفة
  function magnet(e) {
    const b = e.target.closest && e.target.closest(".primary-btn, .fab");
    document.querySelectorAll(".magnet").forEach((m) => { if (m !== b) { m.classList.remove("magnet"); m.style.translate = ""; } });
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    b.classList.add("magnet");
    b.style.translate = `${((e.clientX - r.left) / r.width - 0.5) * 6}px ${((e.clientY - r.top) / r.height - 0.5) * 5}px`;
  }

  // الحد المتحرك حول منطقة الرفع
  function dropzoneBorder() {
    const dz = document.getElementById("dropzone");
    if (!dz || dz.querySelector(".dz-ants")) return;
    dz.insertAdjacentHTML("afterbegin", `<svg class="dz-ants" aria-hidden="true"><rect x="1.5" y="1.5" rx="18" ry="18" width="calc(100% - 3px)" height="calc(100% - 3px)"/></svg><span class="dz-orbit" aria-hidden="true"></span>`);
  }

  function init() {
    aurora();
    dropzoneBorder();
    if (fine() && !reduce()) {
      document.addEventListener("pointermove", (e) => { spotlight(e); tilt(e); magnet(e); }, { passive: true });
      document.addEventListener("pointerleave", () => document.querySelectorAll(".tilting,.magnet").forEach((t) => { t.style.transform = ""; t.style.translate = ""; t.classList.remove("tilting", "magnet"); }));
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  return { hud: { open, progress, success, error, hide }, download, confetti, fmt };
})();
