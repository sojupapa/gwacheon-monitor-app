// 홈 화면 카드. 각 함수는 카드 하나의 내용을 새로 그린다.
import { $, busColor, fill, fmt, h, text } from "../../js/ui/dom.js";
import { DOW, hm, kst, ymd } from "../../js/kst.js";
import { condition, CONDITION_NAME } from "../../js/sources/weather.js";
import { kindText, schoolWindows } from "../../js/briefing.js";
import { liveBuses } from "../../js/ui/live.js";
import { trainView } from "../../js/ui/train.js";
import { setNumber } from "../../js/fx.js";
import { wx } from "./glyph.js";
import { dday, dowOf, holiday, lunar, lunarText, shift } from "./calendar.js";
import { chartPath } from "./quotes.js";

export const NS = "http://www.w3.org/2000/svg";
const isNight = (w, k) => { const t = `${String(k.h).padStart(2, "0")}:${String(k.mi).padStart(2, "0")}`; return t < (w?.sunrise || "07:00") || t >= (w?.sunset || "18:00"); };

// 카드 높이를 넘는 줄은 반쯤 잘리지 않게 끝에서부터 뺀다
export function fit(box, sel) {
  if (!box.offsetParent) return;
  const l = [...box.querySelectorAll(sel)];
  while (l.length > 1 && box.scrollHeight > box.clientHeight + 1) l.pop().remove();
}
export function clock(box, now = new Date()) {
  const k = kst(now), d = ymd(now), hol = holiday(d);
  if (!$("time", box)) fill(box, h("time.num"), h("p.date"), h("p.luna"));
  text($("time", box), hm(now)); text($(".date", box), `${k.mo}월 ${k.d}일 ${DOW[k.dow]}요일`);
  fill($(".luna", box), lunarText(d), hol && h("b", hol));
}
// 우산·마스크처럼 나가기 전에 챙길 것
export function advice(w, now = new Date()) {
  const out = [], wins = schoolWindows(w.hours, now).filter(x => x.isToday), wet = wins.find(x => x.win?.kind), maybe = wins.find(x => x.win?.pop >= 60);
  if (wet) out.push(`우산 챙기기 (${wet.name} ${kindText(wet.win.kind)})`); else if (maybe) out.push(`우산 챙기기 (${maybe.name} ${maybe.win.pop}%)`);
  if (w.air?.pm25 > 35 || w.air?.pm10 > 80) out.push("마스크 쓰기 (미세먼지 나쁨)");
  return out;
}
export function weather(box, d, now = new Date()) {
  const w = d.data;
  if (!w) return fill(box, h("p.msg", d.error || "날씨 불러오는 중"));
  const k = kst(now), c = condition(w), today = w.daily.find(x => x.date === ymd(now)), deg = v => v == null ? "–" : `${Math.round(v)}°`;
  fill(box, h("div.wn", wx(w, isNight(w, k)), h("b.num", w.temp == null ? "–" : `${w.temp.toFixed(1)}°`), h("p", CONDITION_NAME[c], h("span", [today && `${deg(today.min)} / ${deg(today.max)}`, w.feels != null && `체감 ${Math.round(w.feels)}°`].filter(Boolean).join(", ")))),
    h("div.wwins", schoolWindows(w.hours, now).map(({ day, name, from, to, win }) => h("div" + (win?.kind ? ".wet" : win?.pop >= 40 ? ".maybe" : ""), h("span", `${day} ${name}`), h("b", !win ? "예보 없음" : win.kind ? `${kindText(win.kind)} ${win.from === win.to ? win.from : `${win.from}~${win.to}`}시` : "비·눈 없음"), h("span", win?.pop != null ? `${from}~${to}시 ${Math.round(win.pop)}%` : `${from}~${to}시`)))),
    advice(w, now).map(t => h("p.tip", t)), (d.error || w.fallback) && h("p.src.warn", d.error ? `갱신 실패, ${hm(w.at)} 값` : "기상청 대신 Open-Meteo 값"));
}
export function week(now, events, onDay) {
  const t = ymd(now), first = shift(t, -dowOf(t));
  return h("div.week", Array.from({ length: 7 }, (_, i) => {
    const d = shift(first, i), l = lunar(d), hol = holiday(d), n = events.filter(e => e.day === d);
    return h("button.wd" + (d === t ? ".today" : "") + (i === 0 || hol ? ".off" : i === 6 ? ".sat" : ""), { type: "button", "aria-label": `${+d.slice(4, 6)}월 ${+d.slice(6)}일 ${hol}`, onclick: e => { e.stopPropagation(); onDay(d); } },
      h("span", DOW[i]), h("b.num", +d.slice(6)), h("small", hol ? hol.replace(/대체공휴일.*/, "대체휴일").slice(0, 5) : l ? `${l.m}.${l.d}` : ""), h("i.dots", [...new Set(n.map(e => e.color))].slice(0, 3).map(c => h("i", { style: `background:${c}` }))));
  }));
}
export const eventRow = e => h("li", h("i", { style: `background:${e.color}` }), h("span.num", e.time || "종일"), h("b", e.title, e.place && h("small", e.place)));
export function agenda(box, { events, ddays, error, linked }, onDay, now = new Date()) {
  const t = ymd(now), hhmm = hm(now), tomorrow = shift(t, 1), left = events.filter(e => e.day === t && (!e.time || e.time >= hhmm || +now - e.at < 3600000)), next = events.filter(e => e.day === tomorrow);
  const dd = ddays.map(x => ({ x, r: dday(x, t) })).filter(v => v.r && v.r.days >= 0).sort((a, b) => a.r.days - b.r.days).slice(0, 3);
  fill(box, week(now, events, onDay),
    left.length > 0 && h("ul.ev", left.slice(0, 4).map(eventRow)),
    next.length > 0 && [h("h3", "내일"), h("ul.ev", next.slice(0, left.length > 2 ? 1 : 3).map(eventRow))],
    !left.length && !next.length && h("p.msg", linked ? "오늘과 내일은 일정이 없습니다." : "눌러서 캘린더를 연결하세요."),
    dd.length > 0 && h("div.dd", dd.map(({ x, r }) => h("span", x.name, h("b.num", r.text)))), error && h("p.src.warn", error));
  fit(box, ".week, .ev li, h3, .dd");
}
export function memos(box, u, on) {
  const l = u.memos.filter(m => !m.done);
  fill(box, h("div.ch", h("h2", "메모"), l.length > 4 && h("span", `${l.length}개`)), l.length ? h("ul.mm", l.slice(0, 5).map(m => h("li", h("button.chk", { type: "button", "aria-label": `${m.text} 끝냄`, onclick: e => { e.stopPropagation(); on.done(m.id); } }), h("span", m.text)))) : h("p.msg", "남은 메모가 없습니다."));
  fit(box, ".mm li");
}
const COLORS = { red: "red", yellow: "yellow", blue: "blue", green: "green" };
export function busMini(box, d, state, now = Date.now()) {
  const [a, b] = liveBuses(d.arrival, d.at, now), hero = state.hero;
  if (!$(".v", box)) fill(box, h("span.rt.num"), h("div.v", h("b.num"), h("small")), h("p"), h("p.nx"));
  const rt = $(".rt", box); rt.className = `rt num ${COLORS[busColor(d.arrival?.typeCd, hero.routeName)]}`; text(rt, hero.routeName);
  const n = $(".v b", box), u = $(".v small", box);
  n.classList.toggle("word", !a || a.min <= 0);
  setNumber(n, a ? a.min <= 0 ? "곧 도착" : a.min : !d.at ? d.error ? "정보 없음" : "확인 중" : "버스 없음"); text(u, a?.min > 0 ? "분" : "");
  text($("p", box), a ? [`${hm(a.eta)} 도착`, a.away > 0 && `${a.away}정거장 전`, a.seats != null && (a.seats ? `잔여 ${a.seats}석` : "만석")].filter(Boolean).join(", ") : d.error || "접근 중인 버스가 없습니다");
  text($(".nx", box), b ? `다음 ${b.min}분` : ""); box.classList.toggle("soon", !!a && a.min <= 3);
}
export function trainMini(box, d, now = new Date()) {
  const v = trainView(d, now), big = t => !t ? "정보 없음" : t.here || (t.min != null ? t.min <= 0 ? "곧 도착" : [t.min, h("small", "분")] : t.away > 0 ? [t.away, h("small", "역 전")] : t.message || "정보 없음");
  const [t, t2] = v.up;
  if (!$(".v", box)) fill(box, h("span.l4", "4"), h("div.v", h("b.num")), h("p"), h("p.nx"));
  const b = $(".v b", box), val = big(t); b.classList.toggle("word", typeof val === "string"); fill(b, val);
  text($("p", box), t ? `서울 방향 ${t.dest ? `${t.dest}행` : ""}${t.at && !t.here ? `, ${t.at}역` : ""}` : d.loading ? "불러오는 중" : d.liveError || "도착 예정 열차가 없습니다");
  text($(".nx", box), v.mode === "timetable" ? "시간표 값" : t2 ? t2.min != null ? `다음 ${t2.min}분` : t2.away > 0 ? `다음 ${t2.away}역 전` : "" : "");
}
export function stopsMini(box, state, stops, now = Date.now()) {
  const list = [...state.stops].sort((a, b) => !!b.pinned - !!a.pinned), s = list[0], d = s && stops.get(s.id);
  if (!s) return fill(box, h("p.msg", "등록한 정류장이 없습니다."));
  const rows = (d?.items || []).map(a => ({ a, b: liveBuses(a, d.at, now) })).filter(x => x.b.length && x.a.routeName !== state.hero.routeName).sort((x, y) => x.b[0].min - y.b[0].min).slice(0, 5);
  fill(box, h("div.ch", h("h2", s.stationName), h("span", s.note || s.mobileNo)), rows.length ? h("div.sr", rows.map(({ a, b }) => h("div", h(`span.rt.num.${busColor(a.typeCd, a.routeName)}`, a.routeName), h("span.ds", a.dest), h("b.num", b[0].min <= 0 ? h("small", "곧") : [b[0].min, h("small", "분")])))) : h("p.msg", d?.error || (d?.at ? "도착 예정인 버스가 없습니다." : "불러오는 중")));
  fit(box, ".sr>div");
}
// ---------- 시장 ----------
export const tone = r => r.change > 0 ? "rise" : r.change < 0 ? "fall" : "";
export const price = r => r.price == null ? "–" : `${fmt(r.price, r.d)}${r.yield ? "%" : ""}`;
export const delta = r => r.change == null ? "" : r.yield ? `${r.change > 0 ? "▲" : r.change < 0 ? "▼" : ""}${Math.abs(r.change).toFixed(3)}%p` : `${r.change > 0 ? "▲" : r.change < 0 ? "▼" : ""}${Math.abs(r.rate).toFixed(2)}%`;
export function spark(r, w = 120, H = 34) {
  const s = document.createElementNS(NS, "svg"), c = chartPath(r.points, w, H); s.setAttribute("class", `spark ${tone(r)}`); s.setAttribute("viewBox", `0 0 ${w} ${H}`); s.setAttribute("preserveAspectRatio", "none"); s.setAttribute("aria-hidden", "true");
  if (c) s.innerHTML = `<path class="a" d="${c.area}"/><path class="l" d="${c.line}"/>`; return s;
}
export function marketStrip(box, m) {
  if (!m.rows) return fill(box, h("p.msg", m.error || "시세 불러오는 중"));
  const want = ["^KS11", "^KQ11", "KRW=X", "^GSPC"], rows = want.map(s => m.rows.find(r => r.s === s)).filter(r => r && !r.missing);
  fill(box, rows.map(r => h("div.q", h("span", r.name), h("b.num", price(r)), h(`em.num.${tone(r) || "same"}`, delta(r)))), h("p.src" + (m.fallback ? ".warn" : ""), m.basis));
}
