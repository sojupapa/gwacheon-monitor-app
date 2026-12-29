import { $, busColor, fill, h, icon, text } from "./dom.js";
import { hm } from "../kst.js";
import { reconcile, setNumber } from "../fx.js";
import { liveBuses } from "./live.js";
import { seatText } from "./hero.js";

const SHOW = 8, open = new Set();
export function renderStops(box, state, data, on, now = Date.now()) {
  if (!state.stops.length) { fill(box, h("p.msg", "등록한 정류장이 없습니다. ‘정류장 추가’로 등록하세요.")); return; }
  if (box.firstElementChild?.matches(".msg")) fill(box);
  const list = [...state.stops].sort((a, b) => !!b.pinned - !!a.pinned).map(s => ({ key: s.id, s }));
  reconcile(box, list, { create: () => card(on), update: (el, { s }, i) => updateCard(el, s, data.get(s.id) || {}, state, on, now, i, list.length) });
}
function card(on) {
  const id = e => e.currentTarget.closest(".stop").dataset.key;
  const b = (cls, ic, label, act) => h(`button.${cls}`, { type: "button", onclick: e => on[act](id(e)) }, icon(ic), label);
  return h("article.stop",
    h("header", h("div", h("h3"), h("p", h("b"), h("span")))),
    h("div.edit", b("pin", "pin", "맨 위 고정", "pin"), b("mvu", "up", "위로", "up"), b("mvd", "down", "아래로", "down"), b("del", "trash", "삭제", "remove")),
    h("div.rows"), h("footer", h("p.src"), h("button.more", { type: "button", onclick: e => { const k = id(e); open.has(k) ? open.delete(k) : open.add(k); on.redraw(); } })));
}
function updateCard(el, s, d, state, on, now, i, total) {
  text($("h3", el), s.stationName);
  text($("header b", el), s.note || "");
  text($("header span", el), `${s.note ? " " : ""}${s.mobileNo ? `정류장번호 ${s.mobileNo}` : ""}`);
  el.classList.toggle("away", s.mobileNo === "21006");
  $(".pin", el).setAttribute("aria-pressed", !!s.pinned);
  $(".mvu", el).disabled = i === 0; $(".mvd", el).disabled = i === total - 1;

  const all = (d.items || []).map(a => ({ key: a.routeId, a, buses: liveBuses(a, d.at, now) }));
  const coming = all.filter(x => x.buses.length)
    .sort((x, y) => x.buses[0].min - y.buses[0].min || (x.buses[0].away ?? 99) - (y.buses[0].away ?? 99) || x.a.routeName.localeCompare(y.a.routeName, "ko", { numeric: true }));
  const shown = open.has(s.id) ? coming : coming.slice(0, SHOW);
  const rows = $(".rows", el);
  if (!shown.length) {
    fill(rows, h("p.msg", { }, d.error ? "정보를 받지 못했습니다." : !d.at ? "불러오는 중" : now - d.at > 600000 ? "정보가 오래돼 시간을 표시하지 않습니다." : "도착 예정인 버스가 없습니다."));
  } else {
    rows.querySelector(".msg")?.remove();
    reconcile(rows, shown, { create: () => row(on), update: (r, x, n) => updateRow(r, x, n, s, state) });
  }
  const none = all.length - coming.length, src = $("footer .src", el), more = $(".more", el);
  src.className = "src" + (d.error ? " warn" : "");
  text(src, d.error ? `${d.error}${d.at ? ` (${hm(d.at)} 조회 값)` : ""}` : d.at ? `경기도 버스정보, ${hm(d.at)} 조회${none ? `. 도착 정보 없는 노선 ${none}개` : ""}` : "");
  more.hidden = coming.length <= SHOW;
  text(more, open.has(s.id) ? "접기" : `전체 ${coming.length}개 보기`);
}
const row = on => h("div.row", h("i.flash"), h("span.rt.num"), h("div.d"), h("div.m.num"), h("div.m2.num"),
  h("button.mk", { type: "button", "aria-label": "대표 버스로 지정", onclick: e => { const r = e.currentTarget.closest(".row"); on.hero(r.closest(".stop").dataset.key, r.dataset.key); } }, icon("star")));
function updateRow(r, { a, buses: [b1, b2] }, i, s, state) {
  r.classList.toggle("lead", i === 0);
  const rt = $(".rt", r); rt.className = `rt num ${busColor(a.typeCd, a.routeName)}${a.routeName.length > 5 ? " long" : ""}`; text(rt, a.routeName);
  fill($(".d", r), `${a.dest || "종점 정보 없음"} 방향`, h("div.sub", b1.away > 0 && h("span", `${b1.away}정거장 전`), seatText(b1.seats), b1.crowd && b1.seats == null && h("span", `차내 ${b1.crowd}`)));
  const m = $(".m", r), word = b1.min <= 0;
  m.className = "m num" + (word ? " word" : "");
  if (word) { m.replaceChildren(); m.textContent = "곧 도착"; }
  else {
    if (!m.querySelector("b")) fill(m, h("b"), h("small", "분"));
    setNumber($("b", m), b1.min); $("b", m).style.display = "inline-block";
  }
  fill($(".m2", r), b2 ? [b2.min, h("small", "분")] : "");
  $(".mk", r).classList.toggle("on", state.hero.routeId ? state.hero.routeId === a.routeId && state.hero.mobileNo === s.mobileNo : state.hero.routeName === a.routeName && state.hero.mobileNo === s.mobileNo);
}
