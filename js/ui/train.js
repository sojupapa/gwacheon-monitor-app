import { $, fill, h, text } from "./dom.js";
import { hm } from "../kst.js";
import { WINDOW, HOME, nextTrains, stationIndex } from "../sources/subway.js";

// 화면·음성이 함께 쓰는 형태로 정리: mode = live | timetable | none
export function trainView(d, now = new Date()) {
  if (d.live && now - d.live.at < 300000) {
    const gone = Math.floor((now - d.live.at) / 60000);
    // 도착한 열차는 90초가 지나면 떠난 것으로 보고 지운다.
    const adj = l => l.filter(t => !(t.here && t.received && now - t.received > 90000)).map(t => ({ ...t, min: t.min == null ? null : Math.max(0, t.min - gone) }));
    return { mode: "live", up: adj(d.live.up), down: adj(d.live.down) };
  }
  if (d.plan) return { mode: "timetable", up: nextTrains(d.plan.table.up, now), down: nextTrains(d.plan.table.down, now) };
  return { mode: "none", up: [], down: [] };
}
const xs = i => 10 + i * 20;
export function mountTrain(box) {
  const dir = (cls, name) => h(`div.dir.${cls}`, h("h3", name), h("div.list"));
  fill(box, h("div.bar", h("h2", `4호선 ${HOME}역`), h("span.tag")),
    h("div.dirs", dir("up", "서울 방향 (불암산 방면)"), dir("down", "오이도 방면")),
    h("div.rail", { role: "img", "aria-label": `왼쪽부터 ${WINDOW.join(", ")}. 오른쪽이 서울 방향` }, h("i.r.up"), h("i.r.dn"),
      WINDOW.map((n, i) => [h("i.st" + (n === HOME ? ".home" : ""), { style: `left:${xs(i)}%` }), h("span.nm" + (n === HOME ? ".home" : ""), { style: `left:${xs(i)}%` }, n)]), h("div.cars")),
    h("p.src"));
}
export function renderTrain(box, d, now = new Date()) {
  const v = trainView(d, now), tag = $(".tag", box);
  tag.className = "tag" + (v.mode === "live" ? " live" : v.mode === "timetable" ? " plan" : "");
  text(tag, { live: "실시간", timetable: "시간표 (실시간 아님)", none: d.loading ? "불러오는 중" : "정보 없음" }[v.mode]);
  for (const k of ["up", "down"]) {
    const list = v[k];
    fill($(`.dir.${k} .list`, box), list.length ? list.map(t => h("div.tr", big(t), h("p", t.dest ? `${t.dest}행` : "종착역 정보 없음", h("span", v.mode === "timetable" ? `${t.clock} 출발 예정` : where(t)))))
      : h("p.msg", v.mode === "none" ? (d.loading ? "불러오는 중" : "도착 정보를 표시할 수 없습니다.") : "남은 열차가 없습니다."));
  }
  cars($(".cars", box), v);
  const src = $(":scope > .src", box);
  src.className = "src" + (v.mode === "none" && !d.loading ? " warn" : "");
  const parts = [];
  if (v.mode === "live") {
    parts.push(`서울 열린데이터광장, ${hm(d.live.received || d.live.at)} 수신.`);
    const l = [...v.up, ...v.down];
    if (l.length && l.every(t => t.min == null || t.here)) parts.push("이 구간은 남은 분이 제공되지 않아 역 수로 표시합니다.");
  }
  if (v.mode === "timetable") {
    parts.push(`${d.plan.source}, ${d.plan.dayName} 기준. 열차 위치는 표시할 수 없습니다.`);
    if (!d.plan.holidayKnown) parts.push("설·추석·대체공휴일은 반영되지 않습니다.");
  }
  if (v.mode === "none") parts.push(...[d.liveError, d.planError].filter(Boolean));
  text(src, parts.join(" "));
}
const where = t => t.at ? `${t.at}역${t.away > 0 && t.min != null ? `, ${t.away}역 전` : ""}` : t.message;
const big = t => t.here ? h("span.n.word", t.here) : t.min == null ? h("span.n.word", t.away > 0 ? `${t.away}역 전` : t.message || "시간 정보 없음") : t.min <= 0 ? h("span.n.word", "곧 도착") : h("span.n.num", t.min, h("small", "분"));

// 실제 위치가 확인된 열차만 선로에 올린다. 5개 역 밖이면 가장자리에 표시한다.
function cars(box, v) {
  const want = new Map();
  box.parentElement.classList.toggle("bare", v.mode !== "live");
  if (v.mode === "live") for (const [k, cls] of [["up", "up"], ["down", "dn"]]) for (const t of v[k]) {
    if (!t.at) continue;
    const i = WINDOW.findIndex(n => stationIndex(n) === stationIndex(t.at));
    if (i >= 0) want.set(`${k}${t.id}`, { cls, x: xs(i), label: t.dest || "" });
    else if (t.away > 0 && !want.has(`out-${k}`)) want.set(`out-${k}`, { cls: k === "up" ? "out.l" : "out.r", out: true, label: `창 밖 ${t.at}, ${t.away}역 전` });
  }
  for (const el of [...box.children]) if (!want.has(el.dataset.k)) el.remove();
  for (const [key, c] of want) {
    let el = [...box.children].find(x => x.dataset.k === key);
    if (!el) { el = h(`span.t.${c.cls}`); el.dataset.k = key; el.style.setProperty("--p", c.x); box.append(el); }
    text(el, c.label); if (!c.out) el.style.setProperty("--p", c.x);
  }
}
