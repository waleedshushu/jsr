// ===== جِسر — طبقة الحركة =====
// كل الحركات هنا، وتتوقف تلقائيًا إذا فعّل المستخدم «تقليل الحركة» في جهازه.
"use strict";
const Motion = (() => {
  const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const anim = (el, frames, opts) => (reduce() || !el.animate ? Promise.resolve() : el.animate(frames, { fill: "both", ...opts }).finished.catch(() => {}));

  // ---------- قوة كلمة المرور ----------
  function strength(v, min) {
    const words = v.trim().split(/[\s\-_.]+/).filter(Boolean).length;
    const len = v.length;
    const common = /^(?:1234|12345|123456|1234567|12345678|123456789|password|qwerty|11111111|00000000|abc123)/i.test(v);
    if (!len) return { level: 0, pct: 0, text: `${min} أحرف على الأقل، والجملة الطويلة أقوى من الرموز`, cls: "" };
    if (common) return { level: 1, pct: 22, text: "نمط مشهور، يُكسر فورًا. الطول أهم من الرموز", cls: "weak" };
    if (len < min) return { level: 1, pct: Math.max(10, (len / min) * 40), text: `ضعيفة. أضف ${min - len} ${min - len === 1 ? "حرفًا" : min - len <= 10 ? "أحرف" : "حرفًا"}`, cls: "weak" };
    let s = 1;
    if (len >= 12) s++;
    if (len >= 16 || words >= 3) s++;
    if (/[A-Za-z]/.test(v) && /\d/.test(v)) s++;
    if (/[^A-Za-z0-9\s]/.test(v) || /[\u0600-\u06FF]/.test(v)) s++;
    if (s <= 2) return { level: 2, pct: 55, text: "متوسطة. أطِلها قليلًا لتصير أقوى", cls: "mid" };
    return { level: 3, pct: 100, text: "قوية. الطول يغلب التعقيد", cls: "strong" };
  }

  // يربط حقل كلمة مرور بشريط قوة ونص تلميح يتحدثان أثناء الكتابة
  function attachStrength(input, minFn) {
    if (!input || input.dataset.meter) return;
    input.dataset.meter = "1";
    const field = input.closest(".password-field") || input;
    const wrap = document.createElement("div");
    wrap.className = "pw-live";
    wrap.innerHTML = `<div class="pw-bar"><span></span></div><p class="pw-hint"></p>`;
    field.after(wrap);
    const bar = wrap.querySelector("span");
    const hint = wrap.querySelector(".pw-hint");
    const update = () => {
      const r = strength(input.value, minFn());
      bar.style.width = r.pct + "%";
      wrap.className = "pw-live " + r.cls;
      field.classList.remove("pw-weak", "pw-mid", "pw-strong");
      if (r.cls) field.classList.add("pw-" + r.cls);
      if (hint.textContent !== r.text) {
        hint.textContent = r.text;
        anim(hint, [{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "ease-out" });
      }
    };
    input.addEventListener("input", update);
    update();
    input._meterUpdate = update;
  }

  // ---------- رمي كلمة المرور الضعيفة ----------
  // الحقل ينثني مثل المطاط ثم يقذف النقاط للأعلى ويُفرَّغ
  async function throwOut(input) {
    const field = input.closest(".password-field") || input;
    const n = Math.min(Math.max(input.value.length, 4), 18);
    if (reduce()) { input.value = ""; input.dispatchEvent(new Event("input")); return; }
    const r = field.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "throw-layer";
    layer.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    const W = r.width, H = r.height;
    layer.innerHTML = `<svg width="${W}" height="${H + 60}" viewBox="0 0 ${W} ${H + 60}"><path class="band" d="M6 ${H - 3} Q ${W / 2} ${H - 3} ${W - 6} ${H - 3}"/></svg>`;
    document.body.appendChild(layer);
    const band = layer.querySelector(".band");
    const dots = [];
    // النقاط تبدأ من جهة النص (اليمين في العربي) وتمتد بالعرض الذي تشغله الكتابة
    const startX = W - 22, gap = Math.min(10, (W - 60) / n);
    for (let i = 0; i < n; i++) {
      const d = document.createElement("i");
      d.className = "throw-dot";
      d.style.left = startX - i * gap + "px";
      d.style.top = H / 2 - 3 + "px";
      layer.appendChild(d);
      dots.push(d);
    }
    const saved = input.style.color;
    input.style.color = "transparent";
    field.classList.add("pw-throwing");
    // 1) الشد للأسفل: الشريط ينحني والنقاط تنزل معه
    const pull = 26;
    const bend = (y) => band.setAttribute("d", `M6 ${H - 3} Q ${W / 2} ${H - 3 + y} ${W - 6} ${H - 3}`);
    const t0 = performance.now();
    await new Promise((res) => {
      const step = (t) => {
        const k = Math.min(1, (t - t0) / 260);
        const e = 1 - Math.pow(1 - k, 3);
        bend(pull * 2 * e);
        dots.forEach((d) => {
          const x = parseFloat(d.style.left) / W;
          const curve = 4 * x * (1 - x);
          d.style.transform = `translateY(${(H / 2 + pull * curve) * e}px)`;
        });
        k < 1 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
    input.value = "";
    input.style.color = saved;
    // 2) الإطلاق: الشريط يرتد، والنقاط تُقذف للأعلى وتتلاشى
    anim(band, [{ d: `path("M6 ${H - 3} Q ${W / 2} ${H - 3 + pull * 2} ${W - 6} ${H - 3}")` }, { d: `path("M6 ${H - 3} Q ${W / 2} ${H - 3 - pull} ${W - 6} ${H - 3}")` }, { d: `path("M6 ${H - 3} Q ${W / 2} ${H + 4} ${W - 6} ${H - 3}")` }, { d: `path("M6 ${H - 3} Q ${W / 2} ${H - 3} ${W - 6} ${H - 3}")` }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" }).catch?.(() => {});
    await Promise.all(dots.map((d, i) => {
      const x = parseFloat(d.style.left) / W;
      const curve = 4 * x * (1 - x);
      const fromY = H / 2 + pull * curve;
      const vx = (Math.random() - 0.5) * 120;
      const up = 110 + Math.random() * 90;
      return d.animate([
        { transform: `translate(0, ${fromY}px) scale(1)`, opacity: 1 },
        { transform: `translate(${vx * 0.6}px, ${-up * 0.8}px) scale(1.1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${vx}px, ${-up + 40}px) scale(.4)`, opacity: 0 },
      ], { duration: 640 + i * 8, easing: "cubic-bezier(.15,.85,.3,1)", fill: "both" }).finished;
    }));
    layer.remove();
    field.classList.remove("pw-throwing");
    input.dispatchEvent(new Event("input"));
    input.focus();
  }

  // ---------- اهتزاز الخطأ ----------
  function shake(el) {
    return anim(el, [
      { transform: "translateX(0)" }, { transform: "translateX(-10px)" }, { transform: "translateX(9px)" },
      { transform: "translateX(-6px)" }, { transform: "translateX(4px)" }, { transform: "translateX(0)" },
    ], { duration: 420, easing: "ease-out", fill: "none" });
  }

  // ---------- أزرار بثلاث حالات ----------
  function btnState(btn, st, label) {
    if (!btn._orig) btn._orig = btn.innerHTML;
    btn.classList.remove("is-loading", "is-done");
    if (st === "loading") { btn.classList.add("is-loading"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span><span>${label || "جارٍ…"}</span>`; }
    else if (st === "done") { btn.classList.add("is-done"); btn.innerHTML = `<svg class="tick" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg><span>${label || "تم"}</span>`; }
    else { btn.disabled = false; btn.innerHTML = btn._orig; }
  }

  // ---------- نجاح الدخول: «عبور الجسر» ----------
  // الحقول تتلاشى، الزر يتحول إلى سطح جسر، يُرسم القوس فوقه وتعبره نقطة مضيئة،
  // ثم تنفتح الشاشة كبوابتين ويظهر الموقع من خلفها.
  const done = (a) => a.finished.then(() => { try { a.commitStyles(); } catch (e) {} a.cancel(); }).catch(() => {});
  async function loginSuccess(card, btn) {
    btnState(btn, "done", "أهلًا بك");
    if (reduce()) return null;
    const screen = card.closest(".login-screen");
    card.classList.add("leaving");
    await wait(380);
    // 1) بقية عناصر البطاقة تصعد وتختفي بالتتابع
    const items = [...card.children].filter((el) => el !== btn && el.offsetParent !== null);
    items.forEach((el, i) => done(el.animate([{ opacity: 1, transform: "none", filter: "blur(0)" }, { opacity: 0, transform: "translateY(-14px)", filter: "blur(4px)" }], { duration: 300, delay: i * 35, easing: "ease-in", fill: "both" })));
    // 2) الزر ينضغط إلى خط ذهبي (سطح الجسر)
    btn.innerHTML = "";
    const br = btn.getBoundingClientRect();
    await done(btn.animate([
      { height: br.height + "px", paddingTop: getComputedStyle(btn).paddingTop, paddingBottom: getComputedStyle(btn).paddingBottom, minHeight: "0px", borderRadius: "14px", transform: "none" },
      { height: "4px", paddingTop: "0px", paddingBottom: "0px", minHeight: "0px", borderRadius: "4px", transform: `translateY(${br.height / 2 - 2}px)` },
    ], { duration: 380, delay: 120, easing: "cubic-bezier(.7,0,.2,1)", fill: "both" }));
    // 3) رسم القوس والحبال فوق السطح
    const r = btn.getBoundingClientRect();
    const W = r.width, H = 90, y = r.top + r.height / 2;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "gate-bridge");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.style.cssText = `left:${r.left}px;top:${y - H + 2}px;width:${W}px;height:${H}px`;
    const arcD = `M${W - 2} ${H - 2} Q ${W / 2} ${-H * 0.55} 2 ${H - 2}`;
    let hangers = "";
    for (let k = 1; k < 8; k++) {
      const t = k / 8, x = (1 - t) * (W - 2) + t * 2;
      const ay = (1 - t) * (1 - t) * (H - 2) + 2 * (1 - t) * t * (-H * 0.55) + t * t * (H - 2);
      hangers += `<line class="hg" x1="${x}" y1="${ay}" x2="${x}" y2="${H - 2}" style="--k:${k}"/>`;
    }
    svg.innerHTML = `<defs><linearGradient id="gb" x1="1" x2="0"><stop offset="0" stop-color="#F3B23F"/><stop offset="1" stop-color="#2DD4BF"/></linearGradient></defs>${hangers}<path class="arc" d="${arcD}"/>`;
    document.body.appendChild(svg);
    const arc = svg.querySelector(".arc");
    const L = arc.getTotalLength();
    arc.style.strokeDasharray = L; arc.style.strokeDashoffset = L;
    await arc.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 520, easing: "cubic-bezier(.6,0,.2,1)", fill: "both" }).finished;
    svg.classList.add("hung");
    await wait(220);
    // 4) نقطة مضيئة تعبر الجسر من اليمين إلى اليسار مع ذيل
    const dots = [0, 1, 2, 3, 4].map((i) => {
      const d = document.createElement("i");
      d.className = "gate-dot" + (i ? " tail" : "");
      d.style.setProperty("--s", 1 - i * 0.17);
      document.body.appendChild(d);
      return d;
    });
    const t0 = performance.now(), dur = 760;
    await new Promise((res) => {
      const step = (t) => {
        dots.forEach((d, i) => {
          const k = Math.max(0, Math.min(1, (t - t0 - i * 38) / dur));
          const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          const p = arc.getPointAtLength(L * e);
          d.style.transform = `translate(${r.left + p.x}px, ${y - H + 2 + p.y}px) scale(var(--s))`;
          d.style.opacity = k <= 0 ? 0 : 1;
        });
        (t - t0) < dur + 4 * 38 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
    dots.slice(1).forEach((d) => d.remove());
    const head = dots[0];
    head.classList.add("flash");
    await wait(180);
    // 5) تجميد الشاشة في نسخة ثابتة، لتنفتح كبوابتين بعد إظهار الموقع خلفها
    const ghost = screen.cloneNode(true);
    ghost.removeAttribute("id");
    ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    ghost.classList.add("gate-ghost");
    document.body.appendChild(ghost);
    // إعادة الشاشة الأصلية لوضعها الطبيعي (لو سجّل خروج لاحقًا)
    items.forEach((el) => (el.style.cssText = el.style.cssText.replace(/opacity[^;]*;?|transform[^;]*;?|filter[^;]*;?/g, "")));
    ["height", "border-radius", "transform", "padding-top", "padding-bottom", "min-height"].forEach((k) => btn.style.removeProperty(k));
    card.classList.remove("leaving");
    btnState(btn, "idle");
    card.style.visibility = "";
    return { ghost, svg, head, cx: r.left + r.width * 0, cy: y };
  }
  async function revealApp(h, appRoot) {
    if (!h) return;
    const { ghost, svg, head } = h;
    // نقطة الفصل: حدّ لوحة الترحيب في الكمبيوتر، ومنتصف الشاشة في الجوال
    const hero = ghost.querySelector(".login-hero");
    const hr = hero && hero.offsetParent !== null ? hero.getBoundingClientRect() : null;
    const split = hr ? (hr.left > innerWidth / 2 ? hr.left : hr.right) : innerWidth / 2;
    const right = ghost, left = ghost.cloneNode(true);
    document.body.appendChild(left);
    right.style.clipPath = `inset(0 0 0 ${split}px)`;
    left.style.clipPath = `inset(0 ${innerWidth - split}px 0 0)`;
    const ease = "cubic-bezier(.76,0,.24,1)";
    head.animate([{ opacity: 1, filter: "brightness(1)" }, { opacity: 0, filter: "brightness(2)" }], { duration: 420, easing: "ease-out", fill: "both" }).finished.then(() => head.remove());
    svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "both" }).finished.then(() => svg.remove());
    appRoot.animate([{ opacity: 0.3, transform: "scale(.93)", filter: "blur(14px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: 950, delay: 80, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
    await Promise.all([
      right.animate([{ transform: "none" }, { transform: `translateX(${innerWidth - split + 40}px)` }], { duration: 880, easing: ease, fill: "both" }).finished,
      left.animate([{ transform: "none" }, { transform: `translateX(${-split - 40}px)` }], { duration: 880, easing: ease, fill: "both" }).finished,
    ]);
    right.remove(); left.remove();
  }

  // ---------- دخول الصفحات والعناصر بالتتابع ----------
  function enterView(view) {
    if (reduce() || !view) return;
    anim(view, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(.2,.8,.2,1)", fill: "none" });
    stagger(view.querySelectorAll(":scope > *"), 50, 14);
  }
  function stagger(nodes, step = 35, dy = 10, max = 14) {
    if (reduce()) return;
    [...nodes].slice(0, max).forEach((el, i) => {
      el.animate([{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: "none" }], { duration: 360, delay: i * step, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
    });
  }

  // ---------- عدّاد الأرقام ----------
  function countUp(root) {
    if (reduce()) return;
    root.querySelectorAll(".stat b").forEach((b) => {
      const txt = b.textContent.replace(/[\u2066\u2069]/g, "");
      const m = txt.match(/^([\d.,]+)(.*)$/);
      if (!m) return;
      const target = parseFloat(m[1].replace(/,/g, ""));
      if (!isFinite(target) || target === 0) return;
      const dec = (m[1].split(".")[1] || "").length;
      const t0 = performance.now(), dur = 700;
      const step = (t) => {
        const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        b.textContent = "\u2066" + (target * e).toFixed(dec) + m[2] + "\u2069";
        if (k < 1) requestAnimationFrame(step); else b.textContent = "\u2066" + txt + "\u2069";
      };
      requestAnimationFrame(step);
    });
  }

  // ---------- مؤشر التحميل أعلى الصفحة ----------
  let pending = 0, barTimer;
  const topbar = () => document.getElementById("top-progress");
  function busy(on) {
    const el = topbar();
    if (!el) return;
    pending = Math.max(0, pending + (on ? 1 : -1));
    clearTimeout(barTimer);
    if (pending > 0) { barTimer = setTimeout(() => el.classList.add("on"), 120); }
    else { el.classList.add("done"); barTimer = setTimeout(() => el.classList.remove("on", "done"), 380); }
  }

  // ---------- تموّج عند الضغط ----------
  function ripple(e) {
    const b = e.target.closest(".primary-btn, .ghost-btn, .hb-btn, .chip, .nav-item, .fab, .bottom-nav a");
    if (!b || reduce()) return;
    const r = b.getBoundingClientRect();
    const s = document.createElement("span");
    s.className = "ripple";
    const d = Math.max(r.width, r.height) * 2;
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    b.appendChild(s);
    s.animate([{ transform: "scale(0)", opacity: 0.35 }, { transform: "scale(1)", opacity: 0 }], { duration: 560, easing: "ease-out" }).finished.then(() => s.remove());
  }
  document.addEventListener("pointerdown", ripple);

  // ---------- مؤشر القائمة الجانبية المنزلق ----------
  function moveNavPill() {
    const pill = document.getElementById("nav-pill");
    const a = document.querySelector(".sidebar .nav-item.active");
    if (!pill || !a || a.offsetParent === null) return;
    pill.style.transform = `translateY(${a.offsetTop}px)`;
    pill.style.height = a.offsetHeight + "px";
    pill.style.opacity = 1;
  }

  // ---------- إزالة عنصر بانطواء ----------
  function collapse(el) {
    if (!el || reduce()) return Promise.resolve();
    const h = el.offsetHeight;
    return el.animate([{ opacity: 1, height: h + "px", transform: "none" }, { opacity: 0, height: h + "px", transform: "translateX(-30px)", offset: 0.5 }, { opacity: 0, height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px" }], { duration: 420, easing: "ease-in", fill: "both" }).finished.catch(() => {});
  }

  // ---------- تبديل الوضع الليلي بدائرة تنتشر من الزر ----------
  function themeSwitch(btn, apply) {
    if (reduce() || !document.startViewTransition) return apply();
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const t = document.startViewTransition(apply);
    t.ready.then(() => {
      document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 560, easing: "cubic-bezier(.65,0,.25,1)", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
  }

  // ---------- انفجار صغير عند اكتمال الرفع ----------
  function burst(el) {
    if (!el || reduce()) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const colors = ["#2DD4BF", "#F3B23F", "#1F9D62", "#FFC75A"];
    for (let i = 0; i < 12; i++) {
      const d = document.createElement("i");
      d.className = "burst";
      d.style.cssText = `left:${cx - 3}px;top:${cy - 3}px;background:${colors[i % 4]}`;
      document.body.appendChild(d);
      const a = (i / 12) * Math.PI * 2, dist = 26 + Math.random() * 18;
      d.animate([{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(a) * dist}px, ${Math.sin(a) * dist}px) scale(.2)`, opacity: 0 }], { duration: 560, easing: "cubic-bezier(.15,.85,.3,1)" }).finished.then(() => d.remove());
    }
  }

  // ---------- التنزيل: الأيقونة تنزل وتطير نسخة صغيرة للأسفل مع شريط ----------
  function downloadFx(btn, name) {
    if (btn) {
      btn.classList.remove("dl-go"); void btn.offsetWidth; btn.classList.add("dl-go");
      setTimeout(() => btn.classList.remove("dl-go"), 900);
    }
    return;
    const from = btn ? btn.getBoundingClientRect() : { left: innerWidth / 2 - 20, top: innerHeight / 2 - 20, width: 40, height: 40 };
    const chip = document.createElement("div");
    chip.className = "dl-chip";
    chip.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg><span>${(name || "").replace(/[<>&"]/g, "")}</span><b></b>`;
    document.body.appendChild(chip);
    const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2;
    const x1 = innerWidth / 2, y1 = innerHeight - 70;
    chip.style.left = x0 + "px"; chip.style.top = y0 + "px";
    chip.animate([
      { transform: "translate(-50%,-50%) scale(.3)", opacity: 0 },
      { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: .15 },
      { transform: `translate(calc(-50% + ${(x1 - x0) * .5}px), calc(-50% + ${(y1 - y0) * .5 - 60}px)) scale(1)`, opacity: 1, offset: .45 },
      { transform: `translate(calc(-50% + ${x1 - x0}px), calc(-50% + ${y1 - y0}px)) scale(1)`, opacity: 1, offset: .7 },
      { transform: `translate(calc(-50% + ${x1 - x0}px), calc(-50% + ${y1 - y0 + 40}px)) scale(.8)`, opacity: 0 },
    ], { duration: 1500, easing: "cubic-bezier(.3,.7,.3,1)" }).finished.then(() => chip.remove());
  }

  // ---------- شاشة البداية ----------
  const bootAt = performance.now();
  async function hideSplash() {
    const s = document.getElementById("splash");
    if (!s) return;
    const left = 1400 - (performance.now() - bootAt);
    if (left > 0 && !reduce()) await wait(left);
    s.classList.add("out");
    setTimeout(() => s.remove(), 600);
  }

  return { strength, attachStrength, throwOut, shake, btnState, loginSuccess, revealApp, enterView, stagger, countUp, busy, moveNavPill, collapse, themeSwitch, hideSplash, burst, downloadFx, wait, reduce };
})();
