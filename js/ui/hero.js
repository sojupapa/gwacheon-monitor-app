import { $, busColor, fill, h, text } from "./dom.js";
import { hm } from "../kst.js";
import { setNumber } from "../fx.js";
import { liveBuses } from "./live.js";
import { normPlate, stationBefore } from "../sources/bus.js";

const COLORS = { red: "var(--red)", green: "var(--green)", yellow: "var(--yellow)", blue: "var(--navy)" };
const busSvg = () => {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 78 46" aria-hidden="true"><g class="body"><rect x="2" y="4" width="73" height="32" rx="7" fill="currentColor"/><path d="M8 10h12v11H8zM23 10h12v11H23zM38 10h12v11H38zM53 10h20l1 13H53z" fill="#0b1430"/><rect x="2" y="26" width="73" height="3" fill="#fff" opacity=".55"/><circle cx="73" cy="31" r="2.6" fill="#ffe9a8"/></g><g fill="#070b1a" stroke="#c9d4f5" stroke-width="3"><circle cx="19" cy="37" r="6"/><circle cx="59" cy="37" r="6"/></g></svg>`;
  return t.content.firstChild;
};
export function seatText(n) {
  return n == null ? null : h("span.seat" + (n === 0 ? ".none" : n <= 5 ? ".low" : ""), n === 0 ? "만석" : `잔여 ${n}석`);
}
const facts = (b, plate) => [seatText(b.seats), b.crowd && h("span", `차내 ${b.crowd}`), b.low && h("span", "저상버스"), plate && b.plate && h("span", b.plate)];

let el = null;
export function mountHero(box) {
  fill(box,
    h("div.hero-row", h("div.hero-id", h("span.plate.num"), h("p.to"), h("p.from")),
      h("div.eta", h("div.eta-n", h("b.num"), h("i", "분")), h("div.eta-d", h("div.clock.num"), h("p.place"), h("div.facts"))),
      h("div.next", h("h3", "다음 버스"), h("div.n.num"), h("div.facts.nf"))),
    h("div.road", { role: "img" }, h("div.lane", h("i")), h("div.ticks"), h("div.goal"), h("div.veh.second", busSvg()), h("div.veh.first", busSvg()), h("span.at.here"), h("span.at.end")),
    h("p.src"));
  el = box;
}

const X0 = 3, X1 = 97;
export const trackX = (away, span) => X1 - (X1 - X0) * Math.min(away, span) / span;

export function renderHero(d, state, now = Date.now()) {
  const q = s => $(s, el), a = d.arrival, buses = liveBuses(a, d.at, now), [b1, b2] = buses;
  el.style.setProperty("--c", COLORS[busColor(a?.typeCd, state.hero.routeName)]);
  text(q(".plate"), state.hero.routeName);
  text(q(".to"), a?.dest ? `${a.dest} 방향` : state.hero.mobileNo === "21009" && state.hero.routeName === "7007-1" ? "한국거래소(여의도) 방향" : "");
  text(q(".from"), `${state.hero.stationName}${state.hero.mobileNo ? ` ${state.hero.mobileNo}` : ""}에서`);

  const n = q(".eta-n b"), unit = q(".eta-n i");
  const say = (t, cls) => { n.className = cls || "num"; unit.hidden = !!cls; setNumber(n, t); };
  const near = b => b && d.stations ? stationBefore(d.stations, a.staOrder, b.away) : null;
  if (b1) {
    b1.min <= 0 ? say("곧 도착", "word") : say(b1.min);
    fill(q(".clock"), hm(b1.eta), h("small", "도착 예정"));
    const s = near(b1);
    text(q(".place"), b1.away > 0 ? `${b1.away}정거장 전${s ? `, ${s.stationName} 부근` : ""}` : "정류장 진입 중");
    fill(q(".eta-d .facts"), facts(b1, true));
  } else {
    say(d.error && !a ? "정보를 받지 못했습니다" : !d.at ? "불러오는 중" : now - d.at > 600000 ? "정보가 오래됐습니다" : "오고 있는 버스 없음", "dash");
    fill(q(".clock")); fill(q(".eta-d .facts"));
    text(q(".place"), !d.at || d.error ? "" : a?.flag === "WAIT" ? "회차지에서 대기 중" : "운행 시간이 아니거나 아직 출발 전입니다");
  }
  q(".next").hidden = !b1;
  if (b1) {
    fill(q(".next .n"), b2 ? [b2.min, h("small", "분")] : h("small", "정보 없음"));
    fill(q(".nf"), b2 && [h("span", `${hm(b2.eta)} 도착 예정`), b2.away != null && h("span", `${b2.away}정거장 전`), facts(b2)]);
  }
  el.classList.toggle("soon", !!b1 && b1.min <= 3);

  // 도로: 오른쪽 끝이 우리 정류장
  const span = Math.min(24, Math.max(6, (b1?.away ?? 0) + 1, (b2?.away ?? 0) + 1));
  const ticks = q(".ticks");
  if (Number(ticks.dataset.n) !== span) {
    ticks.dataset.n = span;
    fill(ticks, Array.from({ length: span }, (_, i) => h("i.tick", { style: `left:${trackX(i + 1, span)}%` })));
  }
  const place = (v, b) => { v.hidden = !b || b.away == null; if (b?.away != null) v.style.setProperty("--p", trackX(b.away, span)); };
  place(q(".veh.first"), b1); place(q(".veh.second"), b2);
  const x = b1?.away != null ? trackX(b1.away, span) : X0;
  q(".lane i").style.transform = `scaleX(${b1?.away != null ? (x - X0) / (X1 - X0) : 0})`;
  const here = q(".at.here"), s = near(b1);
  here.hidden = !s || x > 66; if (s) { text(here, s.stationName); here.style.left = `${x}%`; here.classList.toggle("l", x < 14); }
  text(q(".at.end"), state.hero.stationName);
  q(".road").setAttribute("aria-label", b1 ? `${b1.away}정거장 전` : "접근 중인 버스 없음");

  const src = el.querySelector(":scope > .src");
  src.className = "src" + (d.error ? " warn" : "");
  text(src, d.error ? `${d.error}${d.at ? ` (${hm(d.at)} 조회 값 표시 중)` : ""}` : d.at ? `경기도 버스정보, ${hm(d.at)} 조회` : "");
}
export { normPlate };
