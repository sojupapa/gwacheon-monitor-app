// 애니메이션: 목록 재배열(FLIP), 숫자 바뀜, 날씨 캔버스
export const reduced = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// 요소를 재사용하면서 순서를 바꾸고, 이전 위치에서 새 위치로 움직인다.
// items: [{key, ...}], create(item) → 요소, update(el, item, index)
export function reconcile(box, items, { create, update, animate = true }) {
  const old = new Map([...box.children].map(el => [el.dataset.key, el]));
  const move = animate && !reduced() && old.size > 0 && !document.hidden;
  const from = new Map();
  if (move) for (const [k, el] of old) from.set(k, { top: el.offsetTop, left: el.offsetLeft });
  items.forEach((it, i) => {
    let el = old.get(it.key);
    if (!el) { el = create(it); el.dataset.key = it.key; }
    old.delete(it.key);
    update(el, it, i);
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
  });
  old.forEach(el => el.remove());
  if (!move) return;
  const plan = [...box.children].map(el => ({ el, a: from.get(el.dataset.key), top: el.offsetTop, left: el.offsetLeft }));
  plan.forEach(({ el, a, top, left }, i) => {
    if (!a) {
      el.animate([{ opacity: 0, transform: "translateX(60px)" }, { opacity: 1, transform: "none" }],
        { duration: 420, delay: Math.min(i * 25, 120), easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" });
      return;
    }
    const dy = a.top - top, dx = a.left - left;
    if (!dy && !dx) return;
    const up = dy > 0;
    el.style.zIndex = up ? 3 : 1;
    const an = el.animate([
      { transform: `translate(${dx}px,${dy}px)` },
      { transform: `translate(${dx * 0.12}px,${dy * 0.12}px) scale(${up ? 1.035 : 0.985})`, offset: 0.55 },
      { transform: "none" },
    ], { duration: 520, easing: "cubic-bezier(.2,.9,.25,1)" });
    an.onfinish = an.oncancel = () => { el.style.zIndex = ""; };
    if (up) {
      const flash = el.querySelector(".flash");
      flash?.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 700, easing: "ease-out" });
    }
  });
}

// 값이 바뀔 때만 숫자를 위로 넘긴다. 처음 표시할 때는 움직이지 않는다.
export function setNumber(el, text) {
  text = String(text);
  if (el.dataset.v === text) return;
  const first = el.dataset.v === undefined;
  el.dataset.v = text; el.textContent = text;
  if (!first && !reduced()) el.animate?.([{ transform: "translateY(.32em)", opacity: 0.2 }, { transform: "none", opacity: 1 }], { duration: 380, easing: "cubic-bezier(.16,1,.3,1)" });
}

// ---- 날씨 캔버스 ----
export function weatherCanvas(canvas) {
  const ctx = canvas.getContext?.("2d");
  let kind = "none", night = false, raf = 0, last = 0, w = 0, h = 0, t = 0, bolt = 0;
  const R = (a, b) => a + Math.random() * (b - a);
  let parts = [], clouds = [], stars = [];
  function size() {
    const r = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 1.5);
    if (!r.width) return;
    w = r.width; h = r.height; canvas.width = w * d; canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0); seed();
  }
  function seed() {
    const wet = { rain: 90, storm: 130, sleet: 80, snow: 90 }[kind] || 0;
    parts = Array.from({ length: Math.round(wet * Math.min(1.4, w / 520)) }, (_, i) => ({ x: R(0, w), y: R(0, h), z: R(0.4, 1), snow: kind === "snow" || (kind === "sleet" && i % 2 === 0), p: R(0, 6) }));
    const n = { cloud: 7, rain: 6, storm: 7, snow: 5, sleet: 6, partly: 4, fog: 0 }[kind] || 0;
    clouds = Array.from({ length: n }, () => ({ x: R(-60, w), y: R(-10, h * 0.42), r: R(38, 92), v: R(4, 13) }));
    stars = kind === "clear" || kind === "partly" ? Array.from({ length: 44 }, () => ({ x: R(0, w), y: R(0, h * 0.7), r: R(0.5, 1.5), p: R(0, 6) })) : [];
  }
  function draw(dt) {
    t += dt; ctx.clearRect(0, 0, w, h);
    if (kind === "clear" || kind === "partly") {
      const cx = w - 74, cy = 62;
      if (night) {
        for (const s of stars) { ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.4 + s.p); ctx.fillStyle = "#dfe7ff"; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill(); }
        ctx.globalAlpha = 0.9; ctx.fillStyle = "#dfe7ff"; ctx.beginPath(); ctx.arc(cx, cy, 24, 0, 7); ctx.fill();
        ctx.globalCompositeOperation = "destination-out"; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(cx + 11, cy - 8, 21, 0, 7); ctx.fill(); ctx.globalCompositeOperation = "source-over";
      } else {
        const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 130 + 8 * Math.sin(t));
        g.addColorStop(0, "rgba(255,200,87,.55)"); g.addColorStop(1, "rgba(255,200,87,0)");
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "rgba(255,200,87,.75)"; ctx.lineWidth = 3; ctx.lineCap = "round";
        for (let i = 0; i < 12; i++) { const a = t * 0.18 + i * Math.PI / 6, l = 40 + 4 * Math.sin(t * 2 + i); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32); ctx.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); ctx.stroke(); }
        ctx.fillStyle = "#ffc857"; ctx.beginPath(); ctx.arc(cx, cy, 23, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const c of clouds) {
      c.x += c.v * dt; if (c.x - c.r * 1.6 > w) c.x = -c.r * 1.6;
      ctx.fillStyle = "rgba(150,170,215,.13)";
      for (const [dx, dy, k] of [[0, 0, 1], [-0.75, 0.15, 0.68], [0.75, 0.13, 0.72], [0.15, -0.28, 0.7]]) { ctx.beginPath(); ctx.ellipse(c.x + dx * c.r, c.y + dy * c.r, c.r * k, c.r * k * 0.5, 0, 0, 7); ctx.fill(); }
    }
    ctx.lineCap = "round";
    for (const p of parts) {
      if (p.snow) {
        p.y += (22 + 40 * p.z) * dt; p.x += Math.sin(t * 0.9 + p.p) * 16 * dt;
        ctx.globalAlpha = 0.35 + 0.5 * p.z; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(p.x, p.y, 1 + 2.1 * p.z, 0, 7); ctx.fill();
      } else {
        p.y += (330 + 330 * p.z) * dt; p.x -= 70 * p.z * dt;
        ctx.globalAlpha = 0.25 + 0.4 * p.z; ctx.strokeStyle = "#8fc9ff"; ctx.lineWidth = 1 + p.z * 0.7; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 3.4 * p.z, p.y - 17 * p.z); ctx.stroke();
      }
      if (p.y > h + 20) { p.y = -10; p.x = R(0, w + 60); }
    }
    ctx.globalAlpha = 1;
    if (kind === "fog") for (let i = 0; i < 5; i++) {
      const y = h * (0.15 + i * 0.18), x = Math.sin(t * 0.22 + i * 1.7) * 60, g = ctx.createLinearGradient(0, y - 26, 0, y + 26);
      g.addColorStop(0, "rgba(195,208,235,0)"); g.addColorStop(0.5, "rgba(195,208,235,.17)"); g.addColorStop(1, "rgba(195,208,235,0)");
      ctx.fillStyle = g; ctx.fillRect(x - 80, y - 26, w + 160, 52);
    }
    if (kind === "storm") {
      if (Math.random() < dt / 7) bolt = 0.22;
      if (bolt > 0) { ctx.fillStyle = `rgba(215,228,255,${bolt})`; ctx.fillRect(0, 0, w, h); bolt -= dt; }
    }
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 32) return; // 태블릿 부담을 줄이려고 초당 30장까지만
    const dt = Math.min(0.08, (now - last) / 1000 || 0.03); last = now; draw(dt);
  }
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  let visible = true;
  function run() {
    stop();
    if (!ctx || kind === "none") { ctx?.clearRect(0, 0, w, h); return; }
    if (reduced()) { draw(0.03); return; }
    if (visible && !document.hidden) raf = requestAnimationFrame(loop);
  }
  if (ctx) {
    new ResizeObserver(() => { size(); run(); }).observe(canvas);
    new IntersectionObserver(e => { visible = e.at(-1).isIntersecting; run(); }).observe(canvas);
    document.addEventListener("visibilitychange", run);
  }
  return { set(k, isNight) { if (k === kind && isNight === night) return; kind = k; night = isNight; canvas.dataset.kind = k; if (ctx) { if (w) seed(); else size(); run(); } } };
}
