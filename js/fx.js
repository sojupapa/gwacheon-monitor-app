// 시각 효과: 날씨 애니메이션(canvas), 리스트 FLIP 재배열, 마커 이동 보간
const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// condition: 'rain' | 'snow' | 'cloud' | 'sun' | 'fog' | 'storm' | 'clear-night'
export function startWeatherFx(canvas, condition) {
  if (!canvas || typeof canvas.getContext !== "function") return () => {};
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  let raf = 0, stopped = false;
  const resize = () => {
    const r = canvas.parentElement?.getBoundingClientRect();
    canvas.width = Math.max(200, Math.floor(r?.width || 600));
    canvas.height = Math.max(120, Math.floor(r?.height || 220));
  };
  resize();
  const W = () => canvas.width, H = () => canvas.height;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const drops = Array.from({ length: 90 }, () => ({ x: rnd(0, 1200), y: rnd(0, 400), s: rnd(9, 18), l: rnd(10, 22) }));
  const flakes = Array.from({ length: 80 }, () => ({ x: rnd(0, 1200), y: rnd(0, 400), r: rnd(1, 3.4), s: rnd(.4, 1.4), ph: rnd(0, 6.28) }));
  const clouds = Array.from({ length: 7 }, (_, i) => ({ x: rnd(-100, 1100), y: 18 + i * 26 + rnd(-6, 6), s: rnd(.12, .4), r: rnd(46, 110) }));
  let t = 0;

  function frame() {
    if (stopped) return;
    t += 1;
    ctx.clearRect(0, 0, W(), H());
    if (condition === "sun" || condition === "clear-night") {
      const cx = W() - 86, cy = 66;
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 92);
      grad.addColorStop(0, condition === "sun" ? "rgba(255,214,90,.85)" : "rgba(210,225,255,.7)");
      grad.addColorStop(1, "rgba(255,214,90,0)");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(cx, cy, 92, 0, 6.29); ctx.fill();
      if (condition === "sun") {
        ctx.strokeStyle = "rgba(255,205,80,.55)"; ctx.lineWidth = 3; ctx.lineCap = "round";
        for (let i = 0; i < 12; i++) {
          const a = t * 0.004 + i * Math.PI / 6;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
          ctx.lineTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48);
          ctx.stroke();
        }
      }
    }
    if (["cloud", "rain", "snow", "storm", "fog"].includes(condition)) {
      for (const c of clouds) {
        c.x += c.s; if (c.x - c.r > W()) c.x = -c.r;
        ctx.fillStyle = condition === "fog" ? "rgba(190,205,235,.10)" : "rgba(190,205,235,.16)";
        for (const [dx, dy, rr] of [[0, 0, 1], [-.55, .12, .7], [.55, .12, .75], [.1, -.22, .65]]) {
          ctx.beginPath();
          ctx.ellipse(c.x + dx * c.r, c.y + dy * c.r, c.r * rr, c.r * rr * .42, 0, 0, 6.29);
          ctx.fill();
        }
      }
    }
    if (condition === "rain" || condition === "storm") {
      ctx.strokeStyle = "rgba(120,200,255,.55)"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
      for (const d of drops) {
        d.y += d.s; d.x += d.s * .22;
        if (d.y > H()) { d.y = -20; d.x = rnd(-80, W()); }
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.l * .22, d.y + d.l); ctx.stroke();
      }
      if (condition === "storm" && (t % 260) < 5) {
        ctx.fillStyle = "rgba(230,240,255,.20)"; ctx.fillRect(0, 0, W(), H());
      }
    }
    if (condition === "snow") {
      ctx.fillStyle = "rgba(255,255,255,.9)";
      for (const f of flakes) {
        f.y += f.s; f.x += Math.sin(t * .02 + f.ph) * .6;
        if (f.y > H()) { f.y = -6; f.x = rnd(0, W()); }
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.29); ctx.fill();
      }
    }
    if (condition === "fog") {
      for (let i = 0; i < 4; i++) {
        const y = H() * (.35 + i * .17) + Math.sin(t * .01 + i) * 6;
        const g = ctx.createLinearGradient(0, y - 18, 0, y + 18);
        g.addColorStop(0, "rgba(200,215,245,0)");
        g.addColorStop(.5, "rgba(200,215,245,.16)");
        g.addColorStop(1, "rgba(200,215,245,0)");
        ctx.fillStyle = g; ctx.fillRect(0, y - 18, W(), 36);
      }
    }
    if (!reducedMotion()) raf = requestAnimationFrame(frame);
  }
  frame();
  const onResize = () => resize();
  window.addEventListener?.("resize", onResize);
  return () => { stopped = true; cancelAnimationFrame(raf); window.removeEventListener?.("resize", onResize); };
}

// FLIP: 이전 위치 맵(key->DOMRect)을 받아 새 DOM 노드들을 부드럽게 이동
export function snapshotPositions(container, selector, keyOf) {
  const map = new Map();
  container?.querySelectorAll(selector).forEach(el => map.set(keyOf(el), el.getBoundingClientRect()));
  return map;
}
export function flipAnimate(container, selector, keyOf, before) {
  if (!container || !before?.size || reducedMotion()) return;
  container.querySelectorAll(selector).forEach(el => {
    const prev = before.get(keyOf(el));
    if (!prev) {
      el.animate?.([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
        { duration: 420, easing: "cubic-bezier(.2,.8,.25,1)" });
      return;
    }
    const now = el.getBoundingClientRect();
    const dx = prev.left - now.left, dy = prev.top - now.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      el.animate?.([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }],
        { duration: 620, easing: "cubic-bezier(.2,.8,.25,1)" });
    }
  });
}

// Leaflet 마커를 이전 좌표에서 새 좌표로 부드럽게 이동
export function animateMarker(marker, toLatLng, durationMs = 1400) {
  if (!marker || !toLatLng) return;
  const from = marker.getLatLng?.();
  if (!from || reducedMotion()) { marker.setLatLng?.(toLatLng); return; }
  const start = performance.now();
  const step = now => {
    const p = Math.min(1, (now - start) / durationMs);
    const e = 1 - Math.pow(1 - p, 3);
    marker.setLatLng([from.lat + (toLatLng[0] - from.lat) * e,
                      from.lng + (toLatLng[1] - from.lng) * e]);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
