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
  const CIRC = 2 * Math.PI * 52;
  let hud, s = {};
  function build() {
    if (hud) return hud;
    hud = document.createElement("div");
    hud.id = "xfer";
    hud.setAttribute("role", "status");
    hud.setAttribute("aria-live", "polite");
    hud.innerHTML = `
      <div class="x-glow"></div>
      <div class="x-card">
        <div class="x-orb">
          <svg viewBox="0 0 120 120" class="x-ring">
            <defs>
              <linearGradient id="xg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2DD4BF"/><stop offset=".55" stop-color="#7DD3FC"/><stop offset="1" stop-color="#F3B23F"/></linearGradient>
              <clipPath id="xclip"><circle cx="60" cy="60" r="44"/></clipPath>
            </defs>
            <circle class="x-track" cx="60" cy="60" r="52"/>
            <circle class="x-prog" cx="60" cy="60" r="52" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}"/>
            <g clip-path="url(#xclip)">
              <circle cx="60" cy="60" r="44" class="x-well"/>
              <g class="x-liquid">
                <path class="x-w1" d="M-120 8 Q -90 -2 -60 8 T 0 8 T 60 8 T 120 8 T 180 8 T 240 8 V 140 H -120 Z"/>
                <path class="x-w2" d="M-120 8 Q -90 18 -60 8 T 0 8 T 60 8 T 120 8 T 180 8 T 240 8 V 140 H -120 Z"/>
              </g>
            </g>
            <path class="x-tick" d="M42 61 l12 12 l25 -27"/>
            <path class="x-cross" d="M47 47 L73 73 M73 47 L47 73"/>
          </svg>
          <div class="x-pct"><b>0</b><small>%</small></div>
        </div>
        <div class="x-body">
          <div class="x-top"><span class="x-title"></span><button class="x-close" aria-label="إخفاء">×</button></div>
          <div class="x-name"></div>
          <svg class="x-bridge" viewBox="0 0 220 50">
            <path class="x-arc" d="M196 38 Q110 -8 24 38"/>
            <path class="x-deck" d="M8 42 H212"/>
            <g class="x-end x-from"><rect x="196" y="28" width="18" height="18" rx="5"/></g>
            <g class="x-end x-to"><rect x="6" y="28" width="18" height="18" rx="5"/></g>
            <g class="x-dots">${Array.from({ length: 7 }, (_, i) => `<circle r="2.6" style="--i:${i}"/>`).join("")}</g>
          </svg>
          <div class="x-meta"><span class="x-speed"></span><span class="x-eta"></span><span class="x-count"></span></div>
        </div>
      </div>`;
    document.body.appendChild(hud);
    hud.querySelector(".x-close").onclick = () => hide();
    return hud;
  }

  let shownPct = 0, targetPct = 0, raf;
  function tickPct() {
    shownPct += (targetPct - shownPct) * 0.18;
    if (Math.abs(targetPct - shownPct) < 0.15) shownPct = targetPct;
    paint(shownPct);
    if (shownPct !== targetPct) raf = requestAnimationFrame(tickPct); else raf = null;
  }
  function paint(p) {
    hud.querySelector(".x-pct b").textContent = Math.round(p);
    hud.querySelector(".x-prog").style.strokeDashoffset = CIRC * (1 - p / 100);
    hud.querySelector(".x-liquid").style.transform = `translateY(${104 - p * 0.9}px)`;
  }
  function setPct(p) {
    targetPct = Math.max(0, Math.min(100, p));
    if (reduce()) { shownPct = targetPct; paint(shownPct); return; }
    if (!raf) raf = requestAnimationFrame(tickPct);
  }

  function open({ mode = "up", title, name = "", indeterminate = false }) {
    build();
    clearTimeout(s.hideT);
    s = { mode, t0: performance.now(), lastT: performance.now(), lastB: 0, speed: 0 };
    shownPct = targetPct = 0; paint(0);
    hud.className = `show mode-${mode}${indeterminate ? " indet" : ""}`;
    hud.querySelector(".x-title").textContent = title || (mode === "up" ? "جارٍ الرفع" : "جارٍ التنزيل");
    hud.querySelector(".x-name").textContent = name;
    hud.querySelector(".x-speed").textContent = "";
    hud.querySelector(".x-eta").textContent = "";
    hud.querySelector(".x-count").textContent = "";
    hud.style.setProperty("--flow", "1.6s");
  }
  // loaded/total بالبايت، idx/count لعدد الملفات
  function progress({ loaded, total, name, idx, count }) {
    if (!hud || !hud.classList.contains("show")) return;
    const now = performance.now();
    const dt = (now - s.lastT) / 1000;
    if (dt > 0.25) {
      const inst = (loaded - s.lastB) / dt;
      s.speed = s.speed ? s.speed * 0.7 + inst * 0.3 : inst;
      s.lastT = now; s.lastB = loaded;
      hud.querySelector(".x-speed").textContent = s.speed > 0 ? fmt(s.speed) + "/ث" : "";
      if (total) hud.querySelector(".x-eta").textContent = fmtTime((total - loaded) / s.speed) ? "باقي " + fmtTime((total - loaded) / s.speed) : "";
      // كلما زادت السرعة، جرت النقاط على الجسر أسرع
      const mbps = s.speed / 1048576;
      hud.style.setProperty("--flow", Math.max(0.45, 1.8 - Math.min(mbps, 10) * 0.13).toFixed(2) + "s");
    }
    if (name != null) hud.querySelector(".x-name").textContent = name;
    if (count > 1) hud.querySelector(".x-count").textContent = `${idx} من ${count}`;
    if (total) { hud.classList.remove("indet"); setPct((loaded / total) * 100); }
    else hud.querySelector(".x-pct b").textContent = fmt(loaded).split(" ")[0], hud.querySelector(".x-pct small").textContent = fmt(loaded).split(" ")[1] || "";
  }
  function success(text, sub = "") {
    if (!hud) return;
    hud.classList.remove("indet");
    hud.querySelector(".x-pct small").textContent = "%";
    setPct(100);
    setTimeout(() => {
      hud.classList.add("done");
      hud.querySelector(".x-title").textContent = text;
      hud.querySelector(".x-name").textContent = sub;
      hud.querySelector(".x-eta").textContent = "";
      hud.querySelector(".x-count").textContent = "";
      const orb = hud.querySelector(".x-orb").getBoundingClientRect();
      confetti(orb.left + orb.width / 2, orb.top + orb.height / 2);
      s.hideT = setTimeout(hide, 2600);
    }, reduce() ? 0 : 380);
  }
  function error(text) {
    if (!hud) return;
    hud.classList.remove("indet");
    hud.classList.add("err");
    hud.querySelector(".x-title").textContent = text;
    if (!reduce()) hud.querySelector(".x-card").animate([{ transform: "translateX(0)" }, { transform: "translateX(-9px)" }, { transform: "translateX(8px)" }, { transform: "translateX(-4px)" }, { transform: "none" }], { duration: 420 });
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
