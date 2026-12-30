// 배경 풍경: 관악산 능선과 과천 시내. 실제 해 뜨고 지는 시각과 지금 날씨를 따라 바뀐다. 모두 코드로 그린다.
import { kst } from "../../js/kst.js";
import { reduced } from "../../js/fx.js";
const SKY = { // 위, 가운데, 지평선, 먼 산, 가까운 산, 시내
  night: ["#040814", "#0a1431", "#1b2b57", "#141f44", "#0b1430", "#060b1c"],
  dawn: ["#1d2c60", "#87709f", "#f4ab84", "#5d5684", "#322f57", "#191a38"],
  day: ["#2f78c9", "#7db4e6", "#d9eaf5", "#7f9fc0", "#4b6f86", "#2c4a5c"],
  dusk: ["#20265c", "#9a4f7d", "#f68f59", "#5a406f", "#2f2650", "#171433"],
};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("")}`; };
const mins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
// 하늘 색과 낮 여부
export function phase(now, sunrise = "07:00", sunset = "18:00") {
  const k = kst(now), t = k.h * 60 + k.mi, r = mins(sunrise), s = mins(sunset), steps = [[r - 60, "night"], [r - 5, "dawn"], [r + 60, "day"], [s - 60, "day"], [s + 5, "dusk"], [s + 65, "night"]];
  let a = steps[0], b = steps[0];
  if (t >= steps.at(-1)[0]) a = b = steps.at(-1);
  else for (let i = 1; i < steps.length; i++) if (t >= steps[i - 1][0] && t < steps[i][0]) { a = steps[i - 1]; b = steps[i]; }
  const f = a === b ? 0 : (t - a[0]) / (b[0] - a[0]);
  return { colors: SKY[a[1]].map((c, i) => mix(c, SKY[b[1]][i], f)), day: t >= r + 15 && t < s - 5, sun: (t - r) / (s - r), t };
}
const RIDGE = { // 관악산: 연주대 봉우리와 팔봉 능선
  far: [[0.05, 0.10, 0.10], [0.30, 0.13, 0.13], [0.86, 0.17, 0.12]],
  near: [[0.13, 0.09, 0.07], [0.60, 0.235, 0.085], [0.695, 0.17, 0.05], [0.45, 0.14, 0.07], [0.81, 0.12, 0.07], [0.31, 0.10, 0.06], [0.95, 0.09, 0.08]],
};
const rough = (x, s) => Math.sin(x * 37 + s) * 0.006 + Math.sin(x * 83 + s * 2) * 0.004 + Math.sin(x * 171 + s * 3) * 0.002;
const height = (list, x, s) => Math.max(...list.map(([c, h, w]) => h * Math.exp(-(((x - c) / w) ** 2)))) + 0.02 + rough(x, s);

// 가장자리가 부드러운 구름 한 덩이를 미리 그려 두고 크기만 바꿔 쓴다
function puff(rgb, a) {
  const c = document.createElement("canvas"), x = c.getContext("2d"); c.width = 480; c.height = 200;
  for (const [cx, cy, r, k] of [[240, 120, 92, 1], [150, 132, 70, 0.9], [335, 130, 76, 0.9], [205, 88, 62, 0.8], [285, 82, 58, 0.8], [82, 142, 46, 0.7], [402, 142, 48, 0.7]]) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${rgb},${a * k})`); g.addColorStop(0.55, `rgba(${rgb},${a * k * 0.5})`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(0, 0, 480, 200);
  }
  return c;
}
export function createScene(canvas) {
  const ctx = canvas.getContext("2d"), base = document.createElement("canvas"), bx = base.getContext("2d");
  const puffs = { day: puff("255,255,255", 0.6), night: puff("120,138,186", 0.2) };
  let w = 0, h = 0, d = 1, st = { cond: "none", sunrise: "07:00", sunset: "18:00" }, parts = [], clouds = [], raf = 0, last = 0, t = 0, bolt = 0, stars = [], on = true;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function size() {
    d = Math.min(devicePixelRatio || 1, 1.5); w = innerWidth; h = innerHeight;
    for (const c of [canvas, base]) { c.width = w * d; c.height = h * d; } ctx.setTransform(d, 0, 0, d, 0, 0); bx.setTransform(d, 0, 0, d, 0, 0);
    seed = 7; stars = Array.from({ length: Math.round(w * h / 9000) }, () => [rnd() * w, rnd() * h * 0.6, 0.4 + rnd() * 1.1, rnd() * 6]);
    populate(); paint();
  }
  function populate() {
    const wet = { rain: 150, storm: 210, sleet: 130, snow: 140 }[st.cond] || 0, n = Math.round(wet * Math.min(1.5, w / 1100));
    parts = Array.from({ length: n }, (_, i) => ({ x: Math.random() * w, y: Math.random() * h, z: 0.35 + Math.random() * 0.65, p: Math.random() * 6, snow: st.cond === "snow" || (st.cond === "sleet" && i % 2) }));
    const c = { cloud: 9, rain: 9, storm: 10, snow: 8, sleet: 9, partly: 5, fog: 5 }[st.cond] || (st.cond === "clear" ? 0 : 2);
    clouds = Array.from({ length: c }, () => ({ x: Math.random() * w * 1.2 - w * 0.1, y: h * (0.03 + Math.random() * 0.33), r: 60 + Math.random() * 130, v: 2 + Math.random() * 5 }));
  }
  function ridge(list, s, color, y0, k) {
    bx.fillStyle = color; bx.beginPath(); bx.moveTo(0, h);
    for (let x = 0; x <= w + 4; x += 4) bx.lineTo(x, y0 - height(list, x / w, s) * h * k);
    bx.lineTo(w, h); bx.fill();
  }
  function paint(now = new Date()) {
    if (!w) return;
    const p = phase(now, st.sunrise, st.sunset), gray = { cloud: 0.45, rain: 0.62, storm: 0.75, snow: 0.5, sleet: 0.6, fog: 0.5, partly: 0.12 }[st.cond] || 0;
    const tone = p.day ? "#93a4b6" : "#1a2036", c = p.colors.map((x, i) => mix(x, tone, gray * (i < 3 ? 1 : 0.55)));
    canvas.dataset.day = p.day; st.day = p.day;
    const g = bx.createLinearGradient(0, 0, 0, h * 0.82); g.addColorStop(0, c[0]); g.addColorStop(0.55, c[1]); g.addColorStop(1, c[2]);
    bx.fillStyle = g; bx.fillRect(0, 0, w, h);
    const clear = 1 - gray;
    if (p.sun > -0.03 && p.sun < 1.03 && clear > 0.3) {
      const x = w * (0.08 + 0.84 * p.sun), y = h * (0.62 - 0.5 * Math.sin(Math.PI * Math.min(1, Math.max(0, p.sun)))), s = bx.createRadialGradient(x, y, 4, x, y, h * 0.34);
      s.addColorStop(0, `rgba(255,240,205,${0.95 * clear})`); s.addColorStop(0.09, `rgba(255,226,160,${0.6 * clear})`); s.addColorStop(1, "rgba(255,210,140,0)"); bx.fillStyle = s; bx.fillRect(0, 0, w, h);
    } else if (!p.day && clear > 0.4) {
      const f = ((p.t + 1440 - mins(st.sunset)) % 1440) / ((mins(st.sunrise) + 1440 - mins(st.sunset)) % 1440), x = w * (0.1 + 0.8 * f), y = h * (0.42 - 0.28 * Math.sin(Math.PI * f));
      // 음력 날짜에 맞춘 달 모양
      const age = (((now - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) % 29.530588) / 29.530588, r = Math.min(26, h * 0.035), lit = Math.cos(age * 2 * Math.PI);
      bx.save(); bx.translate(x, y); bx.fillStyle = "#f3efdf"; bx.beginPath(); const right = age < 0.5;
      bx.arc(0, 0, r, right ? -Math.PI / 2 : Math.PI / 2, right ? Math.PI / 2 : -Math.PI / 2); bx.ellipse(0, 0, Math.abs(lit) * r, r, 0, right ? Math.PI / 2 : -Math.PI / 2, right ? -Math.PI / 2 : Math.PI / 2, lit > 0); bx.fill(); bx.restore();
    }
    ridge(RIDGE.far, 1, c[3], h * 0.80, 1.05);
    ridge(RIDGE.near, 4, c[4], h * 0.86, 1.25);
    // 정상의 기상레이더와 송신탑
    const px = w * 0.60, py = h * 0.86 - height(RIDGE.near, 0.60, 4) * h * 1.25, u = Math.max(0.8, h / 900);
    bx.fillStyle = c[4]; bx.beginPath(); bx.arc(px, py - 6 * u, 8 * u, 0, 7); bx.fill(); bx.fillRect(px - 5 * u, py - 5 * u, 10 * u, 10 * u);
    for (const [dx, hh] of [[24, 34], [36, 24]]) { const tx = px + dx * u, ty = h * 0.86 - height(RIDGE.near, tx / w, 4) * h * 1.25; bx.fillRect(tx - u, ty - hh * u, 2 * u, hh * u + 4); if (!p.day) { bx.fillStyle = "#ff5a52"; bx.beginPath(); bx.arc(tx, ty - hh * u, 2 * u, 0, 7); bx.fill(); bx.fillStyle = c[4]; } }
    // 시내 아파트와 가로수
    seed = 11; let x = -10; bx.fillStyle = c[5];
    const lights = [];
    while (x < w) {
      const bw = (22 + rnd() * 34) * u, bh = (24 + rnd() * 66) * u * (rnd() > 0.25 ? 1 : 0.45), y = h * 0.93 - bh; bx.fillRect(x, y, bw, h - y);
      if (rnd() > 0.5) bx.fillRect(x + bw * 0.3, y - 5 * u, bw * 0.3, 6 * u);
      for (let yy = y + 7 * u; yy < h * 0.93; yy += 8 * u) for (let xx = x + 5 * u; xx < x + bw - 5 * u; xx += 7 * u) if (rnd() > 0.68) lights.push([xx, yy]);
      x += bw + rnd() * 16 * u;
    }
    if (!p.day) { const late = p.t < 300 || p.t > 1410; bx.fillStyle = "rgba(255,214,140,.75)"; lights.forEach(([a, b], i) => { if (!late || i % 6 === 0) bx.fillRect(a, b, 3 * u, 3.6 * u); }); }
    bx.fillStyle = mix(c[5], "#000000", 0.25); bx.fillRect(0, h * 0.93, w, h); for (let a = 0; a < w; a += 17 * u) { bx.beginPath(); bx.arc(a, h * 0.935, (7 + rnd() * 7) * u, 0, 7); bx.fill(); }
    if (st.cond === "snow") { bx.fillStyle = "rgba(255,255,255,.16)"; bx.fillRect(0, h * 0.925, w, h); }
    frame(0);
  }
  function frame(dt) {
    t += dt; ctx.drawImage(base, 0, 0, w, h);
    if (!st.day && ["clear", "partly", "none"].includes(st.cond)) for (const [x, y, r, p] of stars) { ctx.globalAlpha = 0.45 + 0.35 * Math.sin(t * 0.9 + p); ctx.fillStyle = "#e6ecff"; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    const puff = st.day ? puffs.day : puffs.night;
    for (const c of clouds) { c.x += c.v * dt; if (c.x - c.r * 2.4 > w) c.x = -c.r * 2.4; ctx.drawImage(puff, c.x - c.r * 2.4, c.y - c.r, c.r * 4.8, c.r * 2); }
    if (st.cond === "fog") { const g = ctx.createLinearGradient(0, h * 0.35, 0, h); g.addColorStop(0, "rgba(200,210,225,0)"); g.addColorStop(1, st.day ? "rgba(220,228,238,.75)" : "rgba(120,132,160,.4)"); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
    for (const p of parts) {
      if (p.snow) { p.y += (28 + 55 * p.z) * dt; p.x += Math.sin(t + p.p) * 20 * dt; ctx.globalAlpha = 0.4 + 0.5 * p.z; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(p.x, p.y, 1.2 + 2.6 * p.z, 0, 7); ctx.fill(); }
      else { p.y += (520 + 420 * p.z) * dt; p.x -= 90 * p.z * dt; ctx.globalAlpha = 0.2 + 0.35 * p.z; ctx.strokeStyle = st.day ? "#f2f8ff" : "#9ccbff"; ctx.lineWidth = 0.8 + p.z; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 4 * p.z, p.y - 24 * p.z); ctx.stroke(); }
      if (p.y > h + 24) { p.y = -20; p.x = Math.random() * (w + 80); }
    }
    ctx.globalAlpha = 1;
    if (st.cond === "storm") { if (Math.random() < dt / 9) bolt = 0.3; if (bolt > 0) { ctx.fillStyle = `rgba(225,235,255,${bolt})`; ctx.fillRect(0, 0, w, h); bolt -= dt; } }
  }
  const lively = () => parts.length || clouds.length || !st.day;
  function loop(n) { raf = requestAnimationFrame(loop); if (n - last < (parts.length ? 33 : 90)) return; const dt = Math.min(0.12, (n - last) / 1000); last = n; frame(dt); }
  function play() { cancelAnimationFrame(raf); raf = 0; if (on && !document.hidden && !reduced() && lively()) raf = requestAnimationFrame(loop); else frame(0); }
  addEventListener("resize", () => { size(); play(); }); document.addEventListener("visibilitychange", play);
  size(); play();
  return {
    update(o, now) { const changed = o.cond !== undefined && o.cond !== st.cond; Object.assign(st, Object.fromEntries(Object.entries(o).filter(([, v]) => v != null))); if (changed) populate(); paint(now); play(); return st.day; },
    active(v) { on = v; play(); }, get day() { return st.day; },
  };
}
