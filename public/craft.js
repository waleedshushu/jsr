// ===== جِسر — تفاصيل الحركة الدقيقة =====
// 1) عدّاد دوّار للأرقام  2) مسح عضوي عند تبديل الوضع الليلي
// 3) إشعارات مكدّسة  4) سحب صف الملف لإظهار الإجراءات (في الجوال)
"use strict";
const Craft = (() => {
  const off = () => document.documentElement.classList.contains("no-motion");
  const EXPO = "cubic-bezier(.16,1,.3,1)";

  // ======================================================
  // 1) العدّاد الدوّار: كل رقم عمود يدور حتى يستقر على قيمته
  // ======================================================
  function odometer(root) {
    if (!root || off()) return;
    root.querySelectorAll(".stat b").forEach((b) => {
      // نرجع النص الأصلي أولًا، فيدور العدّاد من جديد كل مرة
      if (b.dataset.orig === undefined) b.dataset.orig = b.innerHTML; else b.innerHTML = b.dataset.orig;
      const finalText = b.textContent;
      if (!/\d/.test(finalText)) return;
      b.setAttribute("aria-label", finalText.replace(/[\u2066-\u2069]/g, ""));
      let i = 0;
      const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach((tn) => {
        const frag = document.createDocumentFragment();
        let buf = "";
        const flush = () => { if (buf) { frag.appendChild(document.createTextNode(buf)); buf = ""; } };
        for (const ch of tn.textContent) {
          if (ch >= "0" && ch <= "9") {
            flush();
            const col = document.createElement("span");
            col.className = "odo-col";
            col.setAttribute("aria-hidden", "true");
            const reel = document.createElement("span");
            reel.className = "odo-reel";
            reel.innerHTML = "01234567890123456789".split("").map((d) => `<span>${d}</span>`).join("");
            col.appendChild(reel);
            frag.appendChild(col);
            const d = +ch, delay = i++ * 70;
            requestAnimationFrame(() => requestAnimationFrame(() => {
              reel.style.transition = `transform 1.25s ${EXPO} ${delay}ms`;
              reel.style.transform = `translateY(${-(10 + d) * 1.15}em)`;
              reel.animate([{ filter: "blur(2.5px)" }, { filter: "blur(0)" }], { duration: 1100, delay, easing: EXPO });
            }));
          } else buf += ch;
        }
        flush();
        tn.replaceWith(frag);
      });
    });
  }

  // ======================================================
  // 2) الوضع الليلي: يمتد من الزر بحافة عضوية متموجة
  // ======================================================
  function blob(cx, cy, r, phase, n = 48) {
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const wob = 1 + 0.09 * Math.sin(a * 3 + phase) + 0.06 * Math.sin(a * 5 - phase * 1.7) + 0.04 * Math.sin(a * 7 + phase * 0.6);
      pts.push(`${(cx + Math.cos(a) * r * wob).toFixed(1)}px ${(cy + Math.sin(a) * r * wob).toFixed(1)}px`);
    }
    return `polygon(${pts.join(",")})`;
  }
  function themeWipe(btn, apply) {
    if (off() || !document.startViewTransition) return apply();
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.25;
    const t = document.startViewTransition(apply);
    t.ready.then(() => {
      const frames = [];
      for (let k = 0; k <= 14; k++) {
        const p = k / 14;
        frames.push({ clipPath: blob(x, y, Math.max(1, far * p), p * 6) });
      }
      document.documentElement.animate(frames, { duration: 800, easing: "cubic-bezier(.65,0,.25,1)", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
  }

  // ======================================================
  // 3) الإشعارات المكدّسة: الأحدث في الأمام، والأقدم خلفه أصغر قليلًا
  //    المرور بالمؤشر أو الضغط يفرشها فوق بعض
  // ======================================================
  const box = () => document.getElementById("toasts");
  let expanded = false;
  function layout() {
    const el = box();
    if (!el) return;
    const items = [...el.querySelectorAll(".toast:not(.leaving)")].reverse(); // الأحدث أولًا
    let acc = 0;
    items.forEach((t, i) => {
      const h = t.offsetHeight;
      const y = expanded ? -acc : -i * 12;
      const s = expanded ? 1 : Math.max(0.82, 1 - i * 0.06);
      t.style.transform = `translateY(${y}px) scale(${s})`;
      t.style.opacity = !expanded && i > 2 ? 0 : 1;
      t.style.zIndex = 100 - i;
      t.style.pointerEvents = expanded || i === 0 ? "auto" : "none";
      t.classList.toggle("behind", !expanded && i > 0);
      acc += h + 10;
    });
    el.style.height = (expanded ? acc : (items[0] ? items[0].offsetHeight + Math.min(items.length - 1, 2) * 12 : 0)) + "px";
  }
  function stackAdd(t, ttl) {
    const el = box();
    t.classList.add("stacked");
    t.style.transform = "translateY(110%) scale(.96)";
    t.style.opacity = 0;
    el.appendChild(t);
    void t.offsetHeight;
    layout();
    let timer = setTimeout(() => remove(t), ttl);
    t._pause = () => clearTimeout(timer);
    t._resume = () => { clearTimeout(timer); timer = setTimeout(() => remove(t), 1800); };
  }
  function remove(t) {
    if (!t.isConnected || t.classList.contains("leaving")) return;
    t.classList.add("leaving");
    t.style.opacity = 0;
    t.style.transform += " translateY(14px) scale(.96)";
    layout();
    setTimeout(() => { t.remove(); layout(); }, 320);
  }
  function initToasts() {
    const el = box();
    if (!el) return;
    const open = (v) => { expanded = v; el.querySelectorAll(".toast").forEach((t) => (v ? t._pause && t._pause() : t._resume && t._resume())); layout(); };
    el.addEventListener("mouseenter", () => open(true));
    el.addEventListener("mouseleave", () => open(false));
    // في الجوال (بلا مؤشر) الضغط يفرش الإشعارات ويطويها
    el.addEventListener("click", (e) => { if (matchMedia("(hover: none)").matches && !e.target.closest(".t-act") && el.querySelectorAll(".toast").length > 1) open(!expanded); });
  }

  // ======================================================
  // 4) سحب صف الملف لليسار يُظهر: تنزيل · مشاركة · حذف (لمس فقط)
  // ======================================================
  const BTN = 68, W = BTN * 3 + 12;
  let sw = null, openRow = null, openTray = null;
  const springBack = "transform .5s cubic-bezier(.32,.72,0,1)";
  function trayFor(row) {
    const list = row.parentElement;
    const tray = document.createElement("div");
    tray.className = "swipe-tray";
    tray.style.cssText = `top:${row.offsetTop}px;height:${row.offsetHeight}px;left:${row.offsetLeft}px;width:${row.offsetWidth}px`;
    tray.innerHTML = `
      <button data-sw="download" aria-label="تنزيل"><i><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg></i><span>تنزيل</span></button>
      <button data-sw="share" aria-label="مشاركة"><i><svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg></i><span>مشاركة</span></button>
      <button data-sw="delete" class="danger" aria-label="حذف"><i><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></svg></i><span>حذف</span></button>`;
    list.insertBefore(tray, row);
    tray.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sw]");
      if (!b) return;
      const key = row.dataset.key, act = b.dataset.sw;
      close();
      window.JisrActions && window.JisrActions[act] && window.JisrActions[act](key);
    });
    return tray;
  }
  function setX(row, tray, x, animate) {
    row.style.transition = animate ? springBack : "none";
    row.style.transform = x ? `translateX(${x}px)` : "";
    const p = Math.min(1, Math.abs(x) / W);
    if (tray) {
      tray.style.setProperty("--p", p.toFixed(3));
      if (animate) tray.classList.add("anim"); else tray.classList.remove("anim");
    }
  }
  function close() {
    if (!openRow) return;
    const r = openRow, t = openTray;
    setX(r, t, 0, true);
    openRow = openTray = null;
    setTimeout(() => { if (t && t !== openTray) t.remove(); r.style.transition = ""; }, 500);
  }
  function initSwipe() {
    const list = document.getElementById("files-list");
    if (!list) return;
    list.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch" || list.classList.contains("grid")) return;
      const row = e.target.closest(".file-row");
      if (!row || e.target.closest("input,label")) return;
      if (openRow && openRow !== row) close();
      sw = { row, x0: e.clientX, y0: e.clientY, base: row === openRow ? -W : 0, mode: null, id: e.pointerId };
    }, { passive: true });
    list.addEventListener("pointermove", (e) => {
      if (!sw || e.pointerId !== sw.id) return;
      const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
      if (!sw.mode) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          sw.mode = "x";
          if (sw.row !== openRow) { openTray && openTray.remove(); openTray = trayFor(sw.row); openRow = sw.row; }
          try { sw.row.setPointerCapture(e.pointerId); } catch (_) {}
        } else if (Math.abs(dy) > 10) { sw = null; return; }
        else return;
      }
      let x = sw.base + dx;
      if (x > 0) x = x * 0.25;
      if (x < -W) x = -W + (x + W) * 0.3;
      sw.x = x;
      setX(sw.row, openTray, x, false);
    });
    const end = () => {
      if (!sw) return;
      const s = sw; sw = null;
      if (s.mode !== "x") return;
      s.row._swiped = Date.now();
      if (s.x < -W * 0.4) { setX(s.row, openTray, -W, true); if (navigator.vibrate) navigator.vibrate(8); }
      else close();
    };
    list.addEventListener("pointerup", end);
    list.addEventListener("pointercancel", end);
    // الضغط على صف مفتوح يغلقه بدل أن ينفّذ شيئًا
    list.addEventListener("click", (e) => {
      const row = e.target.closest(".file-row");
      if (row && (row === openRow || Date.now() - (row._swiped || 0) < 400)) { e.preventDefault(); e.stopPropagation(); if (row === openRow && Date.now() - (row._swiped || 0) > 400) close(); }
    }, true);
    document.addEventListener("pointerdown", (e) => { if (openRow && !e.target.closest(".file-row, .swipe-tray")) close(); }, true);
    window.addEventListener("scroll", () => close(), { passive: true });
    // عند إعادة رسم القائمة تُزال الأدراج اليتيمة
    new MutationObserver(() => {
      if (openRow && !openRow.isConnected) { openTray && openTray.remove(); openRow = openTray = null; }
    }).observe(list, { childList: true });
  }

  function init() { initToasts(); initSwipe(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  return { odometer, themeWipe, stackAdd, closeSwipe: close };
})();
