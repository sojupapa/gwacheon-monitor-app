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

// FLIP: 이전 위치 맵(key->DOMRect)을 받아 새 DOM 노드들을 확확 재배열 애니메이션
// transform/opacity 위주라 태블릿에서도 가볍다. 순서가 바뀐 행은 번쩍이며 이동한다.
export function snapshotPositions(container, selector, keyOf) {
  const map = new Map();
  container?.querySelectorAll(selector).forEach(el => map.set(keyOf(el), el.getBoundingClientRect()));
  return map;
}
export function flipAnimate(container, selector, keyOf, before) {
  if (!container || reducedMotion()) return;
  const els = [...container.querySelectorAll(selector)];
  els.forEach((el, i) => {
    if (!el.animate) return;
    const prev = before?.get(keyOf(el));
    const delay = Math.min(i * 45, 270); // 위에서부터 차례로
    if (!prev) {
      // 새로 들어온 버스: 오른쪽에서 미끄러져 들어오며 등장
      el.animate(
        [{ opacity: 0, transform: "translateX(46px) scale(.96)" },
         { opacity: 1, transform: "translateX(-4px) scale(1.01)", offset: .7 },
         { opacity: 1, transform: "none" }],
        { duration: 560, delay, easing: "cubic-bezier(.2,.85,.25,1)", fill: "backwards" });
      return;
    }
    const now = el.getBoundingClientRect();
    const dx = prev.left - now.left, dy = prev.top - now.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      const movedUp = dy > 0; // 순위가 올라간 버스
      el.animate(
        [{ transform: `translate(${dx}px,${dy}px) scale(1)`,
           backgroundColor: movedUp ? "rgba(61,255,176,.22)" : "rgba(56,225,255,.14)",
           zIndex: 5 },
         { transform: `translate(${dx * .25}px,${dy * .25 - 4}px) scale(1.03)`,
           backgroundColor: movedUp ? "rgba(61,255,176,.13)" : "rgba(56,225,255,.08)",
           zIndex: 5, offset: .65 },
         { transform: "none", backgroundColor: "transparent", zIndex: 1 }],
        { duration: 780, delay, easing: "cubic-bezier(.22,.9,.24,1)", fill: "backwards" });
    }
  });
}

// Leaflet 마커를 이전 좌표에서 새 좌표로 부드럽게 이동
export function animateMarker(marker, toLatLng, durationMs = 1900) {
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
