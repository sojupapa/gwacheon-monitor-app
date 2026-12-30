// 시장 화면: 목록과 차트
import { $, fill, fmt, h } from "../../js/ui/dom.js";
import { hm, kst } from "../../js/kst.js";
import { chartPath, RANGES } from "./quotes.js";
import { delta, NS, price, spark, tone } from "./home.js";

export function list(m, sel, pick) {
  return h("div.ql", m.rows.map(r => r.missing ? h("div.qr", h("span", r.name), h("small", "시세 없음")) :
    h("button.qr", { type: "button", "aria-pressed": String(r.s === sel), onclick: e => { e.stopPropagation(); pick(r.s); } }, h("span", r.name, r.old && h("small", r.old)), spark(r), h("b.num", price(r)), h(`em.num.${tone(r) || "same"}`, delta(r)))));
}
const when = (t, range) => { const d = new Date(t * 1000), k = kst(d); return range === "1d" ? hm(d) : range === "5d" ? `${k.mo}.${k.d} ${hm(d)}` : `${k.y}.${k.mo}.${k.d}`; };
export function chart(m, u, { pickRange }) {
  const r = m.rows.find(x => x.s === u.chart && !x.missing) || m.rows.find(x => !x.missing), c = m.chart, ok = c && c.s === r.s && c.range === u.range && c.points?.length > 1;
  const W = 800, H = 300, box = h("div.plot"), tip = h("p.tipline");
  const base = ok ? (u.range === "1d" ? c.prev : c.points[0][1]) : null, now = ok ? c.price : null, ch = ok ? { change: now - base, rate: (now - base) / base * 100, yield: r.yield } : r;
  if (ok) {
    const pts = base != null && u.range === "1d" ? [...c.points] : c.points, v = pts.map(p => p[1]);
    const lo = Math.min(...v, u.range === "1d" ? base : Infinity), hi = Math.max(...v, u.range === "1d" ? base : -Infinity), k = hi - lo || 1, y = p => 8 + (1 - (p - lo) / k) * (H - 16);
    // 1일 차트는 장 시작부터 끝까지를 가로 전체로 잡아 장중에는 오른쪽이 비어 있게 한다
    const t0 = pts[0][0], t1 = u.range === "1d" && c.open && c.close && t0 >= c.open - 600 && t0 < c.close ? Math.max(c.close, pts.at(-1)[0]) : pts.at(-1)[0];
    const x = u.range === "1d" ? p => (p[0] - t0) / (t1 - t0 || 1) * W : (p, i) => i / (pts.length - 1) * W;
    const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p, i).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(""), end = x(pts.at(-1), pts.length - 1);
    const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", `0 0 ${W} ${H}`); s.setAttribute("preserveAspectRatio", "none"); s.setAttribute("class", `big ${tone(ch)}`); s.setAttribute("role", "img"); s.setAttribute("aria-label", `${r.name} ${RANGES.find(q => q[0] === u.range)[1]} 차트`);
    s.innerHTML = `<path class="a" d="${line}L${end} ${H}L0 ${H}Z"/>${u.range === "1d" ? `<path class="base" d="M0 ${y(base)}H${W}"/>` : ""}<path class="l" d="${line}"/><path class="cur" d=""/>`;
    const lab = (p, t) => h("span", { style: `top:${y(p) / H * 100}%` }, t);
    fill(box, s, h("div.ax", lab(hi, fmt(hi, r.d)), lab(lo, fmt(lo, r.d))));
    const move = e => { const q = s.getBoundingClientRect(), f = (e.clientX - q.left) / q.width * W; let best = 0; pts.forEach((p, i) => { if (Math.abs(x(p, i) - f) < Math.abs(x(pts[best], best) - f)) best = i; }); $(".cur", s).setAttribute("d", `M${x(pts[best], best)} 0V${H}`); tip.textContent = `${when(pts[best][0], u.range)}  ${fmt(pts[best][1], r.d)}`; };
    s.addEventListener("pointermove", move); s.addEventListener("pointerdown", move); s.addEventListener("click", e => e.stopPropagation());
    tip.textContent = `${when(pts[0][0], u.range)}부터 ${when(pts.at(-1)[0], u.range)}까지. 차트를 누르면 그때 값을 보여줍니다.`;
  } else fill(box, h("p.msg", m.chartError || (m.fallback ? "지금은 차트를 받을 수 없습니다." : "차트 불러오는 중")));
  return h("div.cw", h("div.chead", h("h2", r.name), h("b.num", price(r)), h(`em.num.${tone(ch) || "same"}`, delta(ch))),
    h("div.seg", RANGES.map(([k, n]) => h("button", { type: "button", "aria-pressed": String(k === u.range), onclick: e => { e.stopPropagation(); pickRange(k); } }, n))), box, tip, h("p.src" + (m.fallback ? ".warn" : ""), m.basis));
}
export { chartPath };
