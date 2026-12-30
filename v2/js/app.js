import { $, $$, fill, h, icon, text, toast } from "../../js/ui/dom.js";
import { DOW, dayLabel, hm, kst, ymd } from "../../js/kst.js";
import { callCounts } from "../../js/net.js";
import * as store from "../../js/store.js";
import * as bus from "../../js/sources/bus.js";
import * as subway from "../../js/sources/subway.js";
import { condition, CONDITION_NAME, weather } from "../../js/sources/weather.js";
import { krMarket, usMarket } from "../../js/sources/market.js";
import * as voice from "../../js/voice.js";
import { buildBriefing, kindText, schoolWindows } from "../../js/briefing.js";
import { RELAY_URL } from "../../js/site.js";
import { mountHero, renderHero } from "../../js/ui/hero.js";
import { renderStops } from "../../js/ui/stops.js";
import { mountTrain, renderTrain, trainView } from "../../js/ui/train.js";
import { renderWeather } from "../../js/ui/weather.js";
import { mountMap, renderMap } from "../../js/ui/map.js";
import { liveBuses } from "../../js/ui/live.js";
import { reduced } from "../../js/fx.js";
import * as prefs from "./prefs.js";
import * as card from "./home.js";
import * as mk from "./market.js";
import * as Q from "./quotes.js";
import { createScene } from "./scene.js";
import { nav } from "./glyph.js";
import { isDayOff, parseIcs, shift } from "./calendar.js";
import * as alarm from "./alarm.js";
import * as photos from "./photos.js";
import * as phone from "./memo.js";
import { parse } from "./command.js";
import { openDay, VIEWS } from "./views.js";

const VERSION = "2.0.0";
const cfg = await import("../../js/config.js").catch(() => ({}));
let state = store.load(), U = prefs.load(), mode = "living", held = null, lastAuto = null, view = null;
const dataKey = () => state.apiKey || cfg.DEFAULT_DATA_GO_KR_KEY || "", relayUrl = () => state.relayUrl || RELAY_URL;
const D = {
  hero: { arrival: null, stations: null, at: null, error: "", pos: null }, stops: new Map(), train: { live: null, plan: null, liveError: "", planError: "", loading: true },
  weather: { data: null, error: "", next: 0 }, market: { rows: null, error: "", next: 0, basis: "", chart: null }, cal: { events: [], per: new Map(), next: 0 },
};
const announcer = new voice.Announcer(), scene = createScene($("#scene"));

// ---------- 화면 뼈대 ----------
const C = {}; // 카드
const mkCard = (id, label, to) => {
  const el = h(`section.c.c-${id}`, { "aria-label": label, tabIndex: to ? 0 : -1 });
  if (to) { el.setAttribute("role", "group"); el.onclick = () => open(to, el); el.onkeydown = e => { if (e.key === "Enter" && e.target === el) open(to, el); }; }
  return C[id] = el;
};
const heroBox = h("section.hero", { "aria-label": "대표 버스" }), trainBox = h("section.card.train", { "aria-label": "4호선" });
mountHero(heroBox); mountTrain(trainBox);
$("#home").append(mkCard("clock", "시계", "alarm"), mkCard("wx", "날씨", "weather"), mkCard("bus", "대표 버스", "transit"), mkCard("train", "4호선", "transit"), mkCard("busm", "대표 버스", "transit"), mkCard("trainm", "4호선", "transit"),
  mkCard("stops", "정류장", "transit"), mkCard("agenda", "일정", "calendar"), mkCard("memo", "메모", "memo"), mkCard("photo", "사진", "photo"), mkCard("mstrip", "시장", "market"), mkCard("chart", "차트", "market"), mkCard("mlist", "종목", "market"));
const DOCK = [["home", "홈"], ["transit", "교통"], ["weather", "날씨"], ["calendar", "달력"], ["market", "시장"], ["photo", "사진"], ["memo", "메모"], ["alarm", "알람"], ["music", "음악"], ["mic", "말하기"], ["settings", "설정"]];
const dockIcon = k => k === "music" ? (() => { const s = nav("home"); $("path", s).setAttribute("d", "M9 17.5V6l10-2v11.500M9 17.500a2.500 2.500 0 1 1-2.500-2.500A2.500 2.500 0 0 1 9 17.500zM19 15.500a2.500 2.500 0 1 1-2.500-2.500 2.500 2.500 0 0 1 2.500 2.500z"); return s; })() : nav(k);
$("#dock").append(...DOCK.map(([k, n]) => h("button", { type: "button", "data-k": k, onclick: e => k === "mic" ? talk() : k === "home" ? close() : open(k, e.currentTarget) }, dockIcon(k), h("span", n))));

// 교통 화면은 지도와 정류장 목록을 계속 재사용한다
const wxCard = h("section.card.weather", h("canvas", { "aria-hidden": "true" }), h("div.wx"));
const stopList = h("div.stop-list"), mapBox = h("div.map"), btnEdit = h("button", { type: "button", "aria-pressed": "false", onclick: () => btnEdit.setAttribute("aria-pressed", String(stopsBox.classList.toggle("editing"))) }, icon("edit"), "편집");
const stopsBox = h("section.stops", { "aria-label": "정류장 도착현황" }, h("div.bar", h("h2", "정류장 도착현황"), btnEdit, h("button.strong", { type: "button", onclick: async () => { const { openAdd } = await import("../../js/ui/add.js"); openAdd($("#dlgAdd"), { key: dataKey(), addStop, setHero, has }); } }, icon("plus"), "정류장 추가")), stopList);
const transit = h("div.tr-grid", h("div.slot-hero"), h("div.slot-train"), h("section.card.map-card", { "aria-label": "지도" }, h("div.bar", h("h2", "버스 위치"), h("span.tag", { id: "mapBadge", hidden: true })), mapBox, h("p.src", { id: "mapNote" })), stopsBox);

// ---------- 그리기 ----------
const events = () => [...D.cal.events, ...U.alarms.filter(a => a.date && a.on).map(a => ({ day: a.date, time: a.time, title: a.label || "알람", place: "", color: "#c77700", at: +new Date(`${a.date.slice(0, 4)}-${a.date.slice(4, 6)}-${a.date.slice(6)}T${a.time}:00+09:00`) }))].sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
const calError = () => [...D.cal.per.values()].map(p => p.error).find(Boolean) || "";
const see = id => !view && C[id].offsetParent;
const draw = {
  hero() { if (heroBox.isConnected) renderHero(D.hero, state); card.busMini(C.busm, D.hero, state); },
  train() { renderTrain(trainBox, D.train); card.trainMini(C.trainm, D.train); },
  weather() { card.weather(C.wx, D.weather); if (view === "weather") renderWeather(wxCard, D.weather); paintScene(); },
  stops() { card.stopsMini(C.stops, state, D.stops); if (view === "transit") renderStops(stopList, state, D.stops, stopActions); },
  map() { if (view === "transit") renderMap(state.stops.map(s => ({ ...s, ...(D.stops.get(s.id)?.place || {}) })), D.hero.pos, state.hero, D.hero.stations || []); },
  market() {
    card.marketStrip(C.mstrip, D.market);
    if (mode === "market" && !view && D.market.rows) { fill(C.chart, mk.chart(D.market, U, { pickRange: r => A.pickChart({ range: r }) })); fill(C.mlist, mk.list(D.market, U.chart, s => A.pickChart({ chart: s }))); }
    else if (mode === "market" && !view) { fill(C.chart, h("p.msg", D.market.error || "시세 불러오는 중")); fill(C.mlist); }
    if (view === "market") redraw();
  },
  clock() { card.clock(C.clock); },
  agenda() { card.agenda(C.agenda, { events: events(), ddays: U.ddays, error: calError(), linked: U.calendars.length > 0 }, d => { openDay(d); open("calendar", C.agenda); }); },
  memo() { card.memos(C.memo, U, { done: id => A.memo.toggle(id) }); },
};
const drawAll = () => { for (const [k, f] of Object.entries(draw)) try { f(); } catch (e) { console.error(`${k} 표시 오류`, e); } };
function paintScene() {
  const w = D.weather.data;
  scene.update({ cond: w ? condition(w) : undefined, sunrise: w?.sunrise, sunset: w?.sunset });
  const dark = mode === "frame" && hasPhoto() ? true : U.theme === "auto" ? !scene.day : U.theme === "dark";
  document.body.dataset.theme = dark ? "dark" : "light"; document.body.dataset.sky = scene.day ? "day" : "night";
}
// 큰 버스·열차 카드는 하나뿐이라 보이는 곳으로 옮겨 쓴다
function place() {
  const inTransit = view === "transit";
  (inTransit ? $(".slot-hero", transit) : C.bus).append(heroBox); (inTransit ? $(".slot-train", transit) : C.train).append(trainBox);
}

// ---------- 홈 화면 종류 ----------
const autoNow = () => { const k = kst(); return prefs.autoMode(U, { commute: store.isCommuteTime(state) && !(state.commuteDays === "weekday" && isDayOff(ymd())), minute: k.h * 60 + k.mi, tradingDay: !isDayOff(ymd()) }); };
function applyMode() {
  const a = autoNow();
  if (held && lastAuto && a !== lastAuto) held = null; // 시간대가 바뀌면 자동으로 돌아간다
  lastAuto = a;
  const next = held || a;
  if (next !== mode || !document.body.dataset.ready) {
    mode = next; document.body.dataset.mode = mode; document.body.dataset.ready = "1";
    $("#night").hidden = mode !== "night"; scene.active(mode !== "night" && !(mode === "frame" && hasPhoto()));
    if (!reduced()) $("#home").animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
    showPhoto(); paintScene(); drawAll(); nightTick(); if (mode === "market") loadChart();
  }
  $$("#modes button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === (held || "auto"))));
}
function setMode(m) { held = m === "auto" ? null : m; if (view) close(); applyMode(); if (m === "night") toast("화면을 누르면 돌아옵니다"); }
$("#modes").append(...[["auto", "자동"], ...prefs.MODES].map(([k, n]) => h("button", { type: "button", "data-m": k, onclick: () => setMode(k) }, n)));
$("#night").onclick = () => { held = autoNow() === "night" ? "living" : null; applyMode(); };
function nightTick() {
  if (mode !== "night") return;
  const now = new Date(), k = kst(now), box = $("#night"), next = nextAlarm();
  fill(box, h("div", h("b.num", hm(now)), h("p", `${k.mo}월 ${k.d}일 ${DOW[k.dow]}요일`), next && h("p", `알람 ${next}`)));
  box.style.setProperty("--x", `${8 + (k.mi * 37) % 50}%`); box.style.setProperty("--y", `${10 + (k.mi * 23) % 52}%`); // 화면 번짐을 막으려고 매분 자리를 옮긴다
}
const nextAlarm = () => { const t = hm(), today = ymd(); const l = U.alarms.filter(a => a.on && (!a.date || a.date >= today) && !(a.date === today && a.time < t)).map(a => a.time).sort(); return l.find(x => x > t) || l[0]; };

// ---------- 큰 화면 열고 닫기 ----------
const TITLES = { transit: "교통", weather: "날씨" };
let activity = Date.now();
function open(name, from) {
  const box = $("#view"), r = from?.getBoundingClientRect?.(); view = name; activity = Date.now();
  const body = h("div.vb"); fill(box, h("div.vh", h("h1", TITLES[name] || VIEWS[name][0]), h("button.close", { type: "button", onclick: close }, icon("close"), "닫기")), body);
  $("#home").hidden = true; box.hidden = false; document.body.dataset.view = name; box.scrollTop = 0;
  if (name === "transit") { body.append(transit); place(); draw.hero(); draw.train(); draw.stops(); mountMap(mapBox, () => draw.map())?.then(() => draw.map()); }
  else if (name === "weather") { body.append(wxCard); draw.weather(); }
  else redraw();
  if (name === "market") loadChart(); if (name === "calendar") refreshCalendars();
  $$("#dock button").forEach(b => b.setAttribute("aria-current", String(b.dataset.k === name)));
  if (r && !reduced()) { const v = box.getBoundingClientRect(); box.animate([{ transformOrigin: `${r.x + r.width / 2 - v.x}px ${r.y + r.height / 2 - v.y}px`, transform: "scale(.72)", opacity: 0 }, { transformOrigin: `${r.x + r.width / 2 - v.x}px ${r.y + r.height / 2 - v.y}px`, transform: "none", opacity: 1 }], { duration: 340, easing: "cubic-bezier(.16,1,.3,1)" }); }
  $(".close", box).focus({ preventScroll: true });
}
function close() {
  if (view) { view = null; delete document.body.dataset.view; $("#view").hidden = true; $("#view").replaceChildren(); $("#home").hidden = false; place(); drawAll(); showPhoto(); }
  $$("#dock button").forEach(b => b.setAttribute("aria-current", String(b.dataset.k === "home")));
}
function redraw() { const b = $("#view .vb"); if (b && VIEWS[view]) VIEWS[view][1](b, A); }
for (const t of ["pointerdown", "keydown", "scroll"]) addEventListener(t, () => { activity = Date.now(); }, { capture: true, passive: true });
addEventListener("keydown", e => { if (e.key === "Escape" && view && !$("dialog[open]")) close(); });

// 큰 화면들이 쓰는 기능
function set(patch, { calendars = false } = {}) {
  U = prefs.normalize({ ...U, ...patch }); if (!prefs.save(U)) toast("이 브라우저에 설정을 저장하지 못했습니다");
  if (calendars) { D.cal.next = 0; for (const id of D.cal.per.keys()) if (!U.calendars.some(c => c.id === id)) D.cal.per.delete(id); mergeCal(); refreshCalendars(true); }
  if ("link" in patch && patch.link) pullMemos();
  if ("photoSec" in patch) schedulePhoto();
  dim(U.dim); paintScene(); draw.agenda(); draw.memo(); applyMode(); redraw();
}
const dim = v => { $("#dim").style.opacity = v / 100; };
let timers = [];
const A = {
  get U() { return U; }, state: () => state, version: VERSION, set, open, redraw, dim, setMode, events, calError, market: () => D.market, timers: () => timers, refreshCalendars: () => refreshCalendars(true),
  calState: c => { const p = D.cal.per.get(c.id); return p?.error || (p?.at ? `${hm(new Date(p.at))} 확인, 일정 ${p.events.length}개` : "불러오는 중"); },
  testCalendar: async c => { await fetchCalendar(c, U.calendars.length); },
  pickChart: p => { set(p); loadChart(); draw.market(); },
  memo: { add: (t, extra) => set({ memos: [{ id: `m${Date.now()}`, text: t.slice(0, 200), at: Date.now(), ...extra }, ...U.memos].slice(0, 100) }), toggle: id => set({ memos: U.memos.map(m => m.id === id ? { ...m, done: !m.done } : m) }) },
  addAlarm: a => { alarm.unlockAudio(); set({ alarms: [...U.alarms, { id: `a${Date.now()}`, on: true, ...a, ...(a.repeat === "once" ? { repeat: undefined, date: a.time > hm() ? ymd() : shift(ymd(), 1) } : {}) }].sort((x, y) => x.time.localeCompare(y.time)) }); },
  addTimer: (sec, label) => { if (!(sec > 0)) return; alarm.unlockAudio(); timers.push({ id: Date.now() + Math.random(), end: Date.now() + sec * 1000, label }); toast(`타이머 ${sec >= 60 ? `${Math.floor(sec / 60)}분${sec % 60 ? ` ${sec % 60}초` : ""}` : `${sec}초`}을 시작했습니다`); redraw(); showTimer(); },
  removeTimer: id => { timers = timers.filter(t => t.id !== id); redraw(); showTimer(); },
  photosChanged: () => loadPhotos(),
  play(m) { const q = new URLSearchParams({ autoplay: 1, playsinline: 1, ...(m.l ? { list: m.l } : {}) }), p = $("#player"); p.hidden = false; fill(p, h("div", h("b", m.name), h("button", { type: "button", "aria-label": "음악 끄기", onclick: () => { p.hidden = true; fill(p); } }, icon("close"))), h("iframe", { src: `https://www.youtube-nocookie.com/embed/${m.v || "videoseries"}?${q}`, title: m.name, allow: "autoplay; encrypted-media; picture-in-picture", referrerPolicy: "strict-origin-when-cross-origin" })); },
  core: async () => { const { openSettings } = await import("../../js/ui/settings.js"); openSettings($("#dlgSettings"), state, { version: VERSION, builtInKeys: !!cfg.DEFAULT_DATA_GO_KR_KEY, save: p => { subway.resetSubway(); subway.resetTimetable(); bus.resetGps(); D.market.next = 0; commit(p, { reload: true }); banner(); applyMode(); redraw(); }, reset: () => { state = store.reset(); D.stops.clear(); D.hero = { arrival: null, stations: null, at: null, error: "", pos: null }; drawAll(); banner(); refresh({ force: true }); } }); },
  restore(t) { const j = prefs.restore(t); state = store.normalize({ ...j.state, apiKey: state.apiKey, seoulKey: state.seoulKey }); store.save(state); D.stops.clear(); set({ ...j.prefs, calendars: U.calendars, link: U.link, since: U.since }); refresh({ force: true }); },
};

// ---------- 버스와 열차 (v1과 같은 규칙) ----------
async function refreshBus() {
  const key = dataKey(), byId = new Map(), arrivals = p => { if (!byId.has(p.stationId)) byId.set(p.stationId, bus.stationArrivals(key, p.stationId)); return byId.get(p.stationId); };
  const one = async s => { const p = await bus.resolveStation(key, s); return { place: p, ...(await arrivals(p)) }; }, want = state.hero;
  await Promise.all([...state.stops.map(async s => {
    const d = D.stops.get(s.id) || {}; D.stops.set(s.id, d);
    try { const r = await one(s); Object.assign(d, { items: r.items, at: r.at, error: "", place: { x: r.place.x, y: r.place.y } }); } catch (e) { d.error = e.message; }
    draw.stops();
  }), (async () => {
    const d = D.hero;
    try {
      const r = await one(want); if (state.hero !== want) return;
      const a = r.items.find(x => x.routeId === want.routeId) || r.items.find(x => x.routeName === want.routeName) || null, routeId = a?.routeId || want.routeId;
      Object.assign(d, { at: r.at, error: "", arrival: a || (d.arrival ? { ...d.arrival, buses: [] } : { buses: [], routeId }) });
      if (routeId) d.stations = await bus.routeStations(key, routeId).catch(() => d.stations);
      draw.hero(); d.pos = await locate(key, d).catch(() => null);
    } catch (e) { d.error = e.message; if (!d.at || Date.now() - d.at > 600000) d.pos = null; }
    draw.hero();
  })()]);
  draw.map();
}
async function locate(key, d) {
  const a = d.arrival, b = a?.buses?.[0]; if (!b) return null;
  const guess = d.stations ? bus.stationBefore(d.stations, a.staOrder, b.away) : null, goalSeq = a.staOrder, plate = bus.normPlate(b.plate);
  const gps = await bus.gpsLocation(key, { routeName: a.routeName, plate }).catch(() => null);
  if (gps) return { ...gps, plate, kind: "gps", seq: guess?.seq, goalSeq, clock: gps.at ? hm(gps.at) : "" };
  let seq = null; if (plate) seq = (await bus.busLocations(key, a.routeId).catch(() => [])).find(x => x.plate === plate)?.seq ?? null;
  const s = (seq != null && d.stations?.find(x => x.seq === seq)) || guess;
  return s?.x && s?.y ? { lat: s.y, lng: s.x, kind: "seq", seq: s.seq, goalSeq, near: s.stationName, plate } : null;
}
async function refreshTrain() {
  const t = D.train;
  try { t.live = await subway.realtime({ relayUrl: relayUrl(), seoulKey: state.seoulKey || cfg.DEFAULT_SEOUL_KEY }); t.liveError = ""; } catch (e) { t.liveError = e.message; }
  if (t.live && !t.live.up.length && !t.live.down.length) { t.live = null; t.liveError = "실시간 도착 예정 열차가 없습니다."; }
  if (!t.live || t.liveError) try { t.plan = await subway.timetable(dataKey()); t.planError = ""; } catch (e) { t.plan = null; t.planError = e.message; }
  t.loading = false; draw.train();
}
async function refreshWeather(force) {
  const d = D.weather; if (!force && Date.now() < d.next) return;
  try { d.data = await weather(dataKey()); d.error = ""; d.next = Date.now() + 600000; } catch (e) { d.error = e.message; d.next = Date.now() + 120000; }
  draw.weather();
}

// ---------- 시장 ----------
const FALL = { 코스피: "^KS11", 코스닥: "^KQ11", "S&P 500": "^GSPC", "나스닥 종합": "^IXIC", 나스닥: "^IXIC", 다우존스: "^DJI" };
let krLast = 0;
async function refreshMarket(force) {
  const m = D.market; if (!force && Date.now() < m.next) return;
  try {
    const rows = await Q.board(relayUrl(), state.stockCodes, U.names, U.suffix), newest = Math.max(...rows.filter(r => !r.missing && !/=X/.test(r.s)).map(r => r.time || 0)), today = ymd();
    for (const r of rows) if (!r.missing && ymd(new Date(r.time * 1000)) !== today) r.old = `${dayLabel(ymd(new Date(r.time * 1000)))} 값`;
    const open = rows.some(r => !r.missing && Q.isOpen(r)); m.rows = rows; m.fallback = false; m.error = "";
    m.basis = `야후 파이낸스, ${open ? "최대 20분 늦은 시세" : "장 마감 값"}. ${newest ? `${ymd(new Date(newest * 1000)) === today ? "" : `${dayLabel(ymd(new Date(newest * 1000)))} `}${hm(new Date(newest * 1000))} 기준` : ""}`;
    m.next = Date.now() + (open ? 60000 : 600000);
    if (state.stockCodes.some(c => !U.names[c] && !["005930", "000660"].includes(c)) && Date.now() - krLast > 3600000) learnNames();
  } catch (e) {
    const [kr, us] = await Promise.allSettled([krMarket(dataKey(), state.stockCodes), usMarket()]), rows = [...(kr.value?.rows || []), ...(us.value?.rows || [])].filter(r => !r.missing).map(r => ({ s: FALL[r.name] || r.name, name: r.name, price: r.close, change: r.change, rate: r.rate, d: r.close % 1 ? 2 : 0, old: `${dayLabel(r.date)} 종가` }));
    if (rows.length) { m.rows = rows; m.fallback = true; m.basis = `지연 시세 연결 실패로 일별 종가를 표시합니다. ${e.message}`; } else if (m.rows) m.basis = `갱신 실패: ${e.message}`; else m.error = e.message;
    m.next = Date.now() + 180000;
  }
  draw.market(); if (mode === "market" || view === "market") loadChart(true);
}
// 관심종목 이름은 금융위 자료에서 한 번만 받아 온다
async function learnNames() { krLast = Date.now(); try { const got = {}; for (const c of state.stockCodes) if (!U.names[c]) { const r = (await krMarket(dataKey(), [c])).rows.at(-1); if (r && !r.missing && !["코스피", "코스닥"].includes(r.name)) got[c] = r.name; } if (Object.keys(got).length) { U.names = { ...U.names, ...got }; prefs.save(U); D.market.next = 0; refreshMarket(); } } catch { /* 다음에 다시 */ } }
let chartAt = 0;
async function loadChart(keep) {
  const m = D.market, s = U.chart, range = U.range; if (m.fallback || !m.rows) return;
  if (keep && m.chart?.s === s && m.chart.range === range && Date.now() - chartAt < 55000) return;
  try { const q = (await Q.loadQuotes(relayUrl(), [s], range)).get(s); if (s !== U.chart || range !== U.range) return; if (!q) throw new Error("이 종목의 차트가 없습니다."); m.chart = { ...q, range }; m.chartError = ""; chartAt = Date.now(); } catch (e) { m.chart = null; m.chartError = e.message; }
  draw.market();
}

// ---------- 캘린더 ----------
async function fetchCalendar(c, i = 0) {
  const res = await fetch(`${relayUrl().replace(/\/+$/, "")}/calendar?i=${i}`, { method: "POST", body: JSON.stringify({ url: c.url }), signal: AbortSignal.timeout(15000) }).catch(() => { throw new Error("캘린더 서버에 연결하지 못했습니다"); });
  const j = await res.json().catch(() => ({})); if (typeof j.ics !== "string") throw new Error(j.message || "캘린더를 읽지 못했습니다");
  const { default: ICAL } = await import("../../vendor/ical.min.js"), t = ymd();
  return parseIcs(ICAL, j.ics, shift(t, -400), shift(t, 400), c.color);
}
const mergeCal = () => { D.cal.events = [...D.cal.per.values()].flatMap(p => p.events); };
async function refreshCalendars(force) {
  if (!U.calendars.length || (!force && Date.now() < D.cal.next) || (force && Date.now() - (D.cal.at || 0) < 20000 && D.cal.per.size === U.calendars.length)) return;
  D.cal.next = Date.now() + 900000; D.cal.at = Date.now();
  await Promise.all(U.calendars.map(async (c, i) => { const p = D.cal.per.get(c.id) || { events: [] }; try { p.events = await fetchCalendar(c, i); p.at = Date.now(); p.error = ""; } catch (e) { p.error = `${c.name}: ${e.message}`; D.cal.next = Date.now() + 180000; } D.cal.per.set(c.id, p); }));
  mergeCal(); draw.agenda(); if (view === "calendar" || (view === "settings" && !$("#view").contains(document.activeElement?.closest("form")))) redraw();
}
let memoAt = 0;
async function pullMemos() {
  if (!U.link) return; memoAt = Date.now(); const link = U.link;
  try {
    const { memos, last } = await phone.receive(link, U.since); if (U.link !== link || last === U.since) return;
    const fresh = memos.filter(m => !U.memos.some(x => x.id === m.id)); U.since = last; prefs.save(U);
    if (fresh.length) { U = prefs.normalize({ ...U, memos: [...fresh.reverse(), ...U.memos].slice(0, 100) }); prefs.save(U); draw.memo(); if (view === "memo" && !document.activeElement?.matches("input")) redraw(); toast(`휴대폰 메모: ${fresh[0].text}`); alarm.chime(0.25, [880, 1175]); }
  } catch { /* 1분 뒤 다시 */ }
}

// ---------- 사진 ----------
let ids = [], cur = null, turn = 0, photoTimer = 0, urls = [];
const hasPhoto = () => ids.length > 0;
async function loadPhotos() { try { ids = await photos.keys(); } catch { ids = []; } document.body.classList.toggle("nophoto", !ids.length); if (!ids.includes(cur)) cur = null; await showPhoto(true); paintScene(); scene.active(mode !== "night" && !(mode === "frame" && hasPhoto())); }
async function showPhoto(next) {
  const wanted = !view && (mode === "frame" || mode === "living"); clearTimeout(photoTimer);
  if (!ids.length) { fill($("#frame")); fill(C.photo); return; }
  if (!wanted) return;
  if (next || !cur) cur = photos.nextId(ids, cur, ymd(), turn++);
  const p = await photos.get(cur).catch(() => null); if (!p) return schedulePhoto();
  const u = URL.createObjectURL(p.blob), old = urls; urls = [u];
  const target = mode === "frame" ? $("#frame") : C.photo, memory = p.day.slice(4) === ymd().slice(4) && p.day < ymd(), years = +ymd().slice(0, 4) - +p.day.slice(0, 4);
  const el = h("figure.shot", h("img.bg", { src: u, alt: "" }), h("img.fg" + (p.h > p.w * 0.9 || mode === "living" ? "" : ".cover"), { src: u, alt: "" }), h("figcaption", memory ? `${years}년 전 오늘` : `${p.day.slice(0, 4)}년 ${+p.day.slice(4, 6)}월`));
  await $(".fg", el).decode?.().catch(() => {});
  const prev = [...target.children]; target.append(el);
  if (!reduced()) await el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1200, easing: "ease" }).finished.catch(() => {});
  prev.forEach(x => x.remove()); old.forEach(x => URL.revokeObjectURL(x)); schedulePhoto();
}
function schedulePhoto() { clearTimeout(photoTimer); if (ids.length > 1) photoTimer = setTimeout(() => showPhoto(true), U.photoSec * 1000); }

// ---------- 음성 안내와 말하기 ----------
function briefing() {
  const d = D.hero, near = b => d.stations ? bus.stationBefore(d.stations, d.arrival?.staOrder, b.away)?.stationName : "", buses = liveBuses(d.arrival, d.at).map(b => ({ ...b, near: near(b) }));
  return { bus: { routeName: state.hero.routeName, buses, error: d.error && !buses.length }, train: trainView(D.train), hours: D.weather.data?.hours };
}
const readAll = () => buildBriefing(briefing());
function watched() {
  const items = [], lead = voice.steps(state.voiceLeadMin);
  for (const name of state.voiceRoutes) {
    if (/^4호선/.test(name)) {
      const v = trainView(D.train), who = t => `4호선 서울 방향 ${t.dest ? `${t.dest}행 ` : ""}열차`;
      v.up.filter(t => t.min == null && !t.here && t.away >= 0).forEach(t => items.push({ id: `train${t.id}`, min: t.away, steps: [2], label: `${who(t)}가`, text: t.away ? `${t.away}역 전, ${t.at}역에 있습니다.` : "곧 도착합니다." }));
      v.up.filter(t => t.min != null && !t.here).forEach(t => items.push({ id: `train${t.id}`, min: t.min, steps: [Math.min(5, state.voiceLeadMin)], label: `${who(t)}, ${v.mode === "timetable" ? "시간표로 " : ""}` }));
      continue;
    }
    let a = null, at = null, where = "";
    if (name === state.hero.routeName) ({ arrival: a, at } = D.hero);
    else for (const s of [...state.stops].sort((x, y) => !!y.pinned - !!x.pinned)) { const d = D.stops.get(s.id); a = d?.items?.find(x => x.routeName === name); if (a) { at = d.at; where = `${s.stationName.replace(/[.·]/g, " ")}에 `; break; } }
    liveBuses(a, at).forEach((b, i) => items.push({ id: `${name}:${bus.normPlate(b.plate) || i}`, min: b.min, steps: lead, label: `${name}번 버스, ${where}` }));
  }
  return items;
}
const announce = () => { if (store.isCommuteTime(state)) announcer.check(watched(), { active: state.voiceEnabled && voice.isUnlocked() }); };
function answer(c) {
  const day = shift(ymd(), c.day || 0), dayName = ["오늘", "내일", "모레"][c.day || 0], b = briefing();
  if (c.about === "bus") return buildBriefing({ bus: b.bus, train: { mode: "live", up: [] }, hours: [] }).split("4호선")[0].trim();
  if (c.about === "train") return `4호선${buildBriefing({ bus: null, train: b.train, hours: [] }).split(/(?<=[.]) (?=오늘|내일)/)[0].replace(/^4호선/, "")}`;
  if (c.about === "weather") {
    const w = D.weather.data, d = w?.daily.find(x => x.date === day); if (!w || !d) return "날씨 정보를 아직 받지 못했습니다.";
    const n = v => `${v < 0 ? "영하 " : ""}${Math.abs(Math.round(v))}도`, wet = w.hours.filter(h => h.date === day && h.pty > 0 && (c.day || h.h >= kst().h)), wins = schoolWindows(w.hours).find(x => x.day === dayName && x.win?.kind);
    return `${dayName} 과천은 ${c.day ? `${CONDITION_NAME[condition({ ...d, pty: 0 })]}` : `지금 ${n(w.temp ?? d.max)}, ${CONDITION_NAME[condition(w)]}`}입니다. ${d.min != null ? `최저 ${n(d.min)}, ` : ""}${d.max != null ? `최고 ${n(d.max)}입니다. ` : ""}${wins ? `${wins.name} 시간에 ${kindText(wins.win.kind)} 예보가 있습니다.` : wet.length ? `${wet[0].h}시쯤 ${wet[0].pty === 3 ? "눈" : "비"} 예보가 있습니다.` : "비나 눈 예보는 없습니다."}`;
  }
  if (c.about === "agenda") { const l = events().filter(e => e.day === day && (c.day || !e.time || e.time >= hm())); return l.length ? `${dayName} 일정은 ${l.length}개입니다. ${l.slice(0, 5).map(e => `${e.time ? `${+e.time.slice(0, 2)}시${+e.time.slice(3) ? ` ${+e.time.slice(3)}분` : ""} ` : ""}${e.title}`).join(", ")}.` : U.calendars.length || events().length ? `${dayName}은 남은 일정이 없습니다.` : "연결된 캘린더가 없습니다."; }
  if (c.about === "market") { const m = D.market; if (!m.rows) return "시세를 아직 받지 못했습니다."; return `${["^KS11", "^KQ11", "KRW=X"].map(s => m.rows.find(r => r.s === s)).filter(r => r?.price != null).map(r => `${r.name} ${Math.round(r.price).toLocaleString("ko-KR")}, ${r.change > 0 ? "상승" : r.change < 0 ? "하락" : "보합"} ${Math.abs(r.rate || 0).toFixed(1)}퍼센트`).join(". ")}. ${m.fallback ? "일별 종가입니다." : "지연 시세입니다."}`; }
  const k = kst(); if (c.about === "time") return `${k.h < 12 ? "오전" : "오후"} ${k.h % 12 || 12}시 ${k.mi}분입니다.`;
  return `${k.mo}월 ${k.d}일 ${DOW[k.dow]}요일입니다.`;
}
function perform(raw) {
  const c = parse(raw); if (!c) return "알아듣지 못했습니다. 아래 예시처럼 말해 보세요.";
  const T = t => { const [H, m] = t.split(":").map(Number); return `${H < 12 ? "오전" : "오후"} ${H % 12 || 12}시${m ? ` ${m}분` : ""}`; };
  switch (c.type) {
    case "stop": voice.stop(); alarm.stopRing(); return "";
    case "timer": A.addTimer(c.seconds, c.label); return `${Math.floor(c.seconds / 60) ? `${Math.floor(c.seconds / 60)}분` : `${c.seconds}초`} 뒤에 ${c.label ? `${c.label}, ` : ""}알려 드리겠습니다.`;
    case "alarm": { const { type, ...a } = c; A.addAlarm(a); return `${a.date ? (a.date === ymd() ? "오늘 " : a.date === shift(ymd(), 1) ? "내일 " : "모레 ") : `${alarm.repeatText(a).replace("(공휴일 제외)", "")} `}${T(a.time)}에 ${a.label ? `${a.label}, ` : ""}알람을 맞췄습니다.`; }
    case "memo": A.memo.add(c.text); return `메모했습니다. ${c.text}.`;
    case "night": setMode("night"); return "";
    case "mode": setMode(c.mode); return `${prefs.MODES.find(m => m[0] === c.mode)[1]} 화면으로 바꿨습니다.`;
    case "view": c.view === "home" ? close() : open(c.view); return "";
    case "refresh": refresh({ force: true }); return "새로고침합니다.";
    case "brief": return readAll();
    default: return answer(c);
  }
}
let rec = null;
function talk() {
  const dlg = $("#dlgTalk"), SR = window.SpeechRecognition || window.webkitSpeechRecognition, heard = h("p.heard", SR ? "듣고 있습니다" : "이 브라우저는 음성 인식을 지원하지 않습니다. 글로 입력하세요."), reply = h("p.reply"), i = h("input", { type: "text", placeholder: "또는 글로 입력", "aria-label": "명령 입력" }), mic = h("button.mic", { type: "button", "aria-label": "다시 말하기", hidden: !SR, onclick: listen }, nav("mic"));
  voice.stop(); voice.unlock(); alarm.unlockAudio(); let timer = 0;
  const run = t => { text(heard, `“${t}”`); const was = view, r = perform(t); text(reply, r); if (r) voice.speak(r, { interrupt: true }); clearTimeout(timer); if (!r || view !== was) dlg.close(); else if (!/알아듣지/.test(r)) timer = setTimeout(() => dlg.open && !document.activeElement?.matches("#dlgTalk input") && dlg.close(), 9000); };
  function listen() {
    try { rec?.abort(); } catch { /* 무시 */ }
    rec = new SR(); rec.lang = "ko-KR"; rec.interimResults = true; mic.classList.add("on"); text(heard, "듣고 있습니다"); text(reply, "");
    let final = "";
    rec.onresult = e => { const r = e.results[e.results.length - 1]; text(heard, r[0].transcript); if (r.isFinal) final = r[0].transcript; };
    rec.onerror = e => { text(heard, { "not-allowed": "마이크 권한이 꺼져 있습니다. 브라우저의 사이트 설정에서 허용하세요.", "no-speech": "말소리가 들리지 않았습니다. 마이크를 누르고 다시 말해 보세요.", network: "음성 인식 서버에 연결하지 못했습니다." }[e.error] || "듣지 못했습니다. 다시 눌러 보세요."); };
    rec.onend = () => { mic.classList.remove("on"); if (final) run(final); };
    try { rec.start(); } catch { mic.classList.remove("on"); }
  }
  fill(dlg, h("div.head", h("h2", "말하기"), h("button", { type: "button", "aria-label": "닫기", onclick: () => dlg.close() }, icon("close"))), h("div.talk", mic, heard, reply), h("form.find", { onsubmit: e => { e.preventDefault(); if (i.value.trim()) { run(i.value.trim()); i.value = ""; } } }, i, h("button.strong", { type: "submit" }, "보내기")),
    h("div.eg", ["버스 언제 와", "4호선 어디야", "내일 날씨 알려 줘", "오늘 일정 알려 줘", "내일 아침 7시에 깨워 줘", "10분 뒤에 알려 줘", "우유 사 오기 메모해 줘", "코스피 얼마야"].map(t => h("button", { type: "button", onclick: () => run(t) }, t))));
  dlg.onclose = () => { clearTimeout(timer); try { rec?.abort(); } catch { /* 무시 */ } }; dlg.showModal(); if (SR) listen();
}

// ---------- 알람 ----------
let ringQueue = [];
function ringNow(title, snooze) { ringQueue.push({ title, snooze }); if (!$("#dlgRing").open) showRing(); }
function showRing() {
  const r = ringQueue[0], dlg = $("#dlgRing"); if (!r) return; alarm.ring(0.6); if (r.title) voice.speak(`${r.title}.`);
  const end = () => { alarm.stopRing(); voice.stop(); ringQueue.shift(); dlg.close(); if (ringQueue.length) showRing(); };
  fill(dlg, h("b.num", hm()), h("h2", r.title || "알람"), !alarm.audioReady() && h("p.hint", "소리가 잠겨 있어 화면으로만 알립니다. 앱을 연 뒤 화면을 한 번 누르면 소리가 납니다."), h("div.acts", r.snooze && h("button", { type: "button", onclick: () => { end(); A.addTimer(300, r.title); } }, "5분 뒤 다시"), h("button.strong", { type: "button", onclick: end }, "끄기"))); dlg.oncancel = e => { e.preventDefault(); end(); }; if (!dlg.open) dlg.showModal();
}
function checkAlarms(now) {
  for (const a of U.alarms.filter(x => alarm.due(x, now))) { a.last = ymd(now) + a.time; if (a.date) a.on = false; prefs.save(U); ringNow(a.label || "알람", true); draw.agenda(); }
  const done = timers.filter(t => t.end <= now); if (done.length) { timers = timers.filter(t => t.end > now); done.forEach(t => ringNow(t.label || "타이머가 끝났습니다", false)); if (view === "alarm") redraw(); }
  showTimer();
}
const left = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}` : Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const chip = h("button.timer", { type: "button", hidden: true, onclick: () => open("alarm") });
function showTimer() { const t = [...timers].sort((a, b) => a.end - b.end)[0]; chip.hidden = !t; if (t) text(chip, `${t.label || "타이머"} ${left(t.end - Date.now())}`); $$("[data-end]").forEach(e => text(e, left(+e.dataset.end - Date.now()))); }

// ---------- 정류장 관리 ----------
function commit(patch, { reload = false } = {}) { state = store.normalize({ ...state, ...patch }); if (!store.save(state)) toast("이 브라우저에 설정을 저장하지 못했습니다"); drawAll(); if (reload) refresh({ force: true }); }
const ordered = () => [...state.stops].sort((a, b) => !!b.pinned - !!a.pinned);
const moveStop = (id, n) => { const l = ordered(), i = l.findIndex(s => s.id === id), j = i + n; if (l[j]) { [l[i], l[j]] = [l[j], l[i]]; if (!!l[i].pinned !== !!l[j].pinned) l.forEach(s => { if (s.id === id) s.pinned = l[i].pinned; }); commit({ stops: l }); } };
const stopActions = {
  pin: id => commit({ stops: state.stops.map(s => s.id === id ? { ...s, pinned: !s.pinned } : s) }), up: id => moveStop(id, -1), down: id => moveStop(id, 1), redraw: () => draw.stops(),
  remove: id => { const s = state.stops.find(x => x.id === id); if (confirm(`${s.stationName}을 목록에서 지울까요?`)) { D.stops.delete(id); commit({ stops: state.stops.filter(x => x.id !== id) }); } },
  hero: (id, routeId) => { const s = state.stops.find(x => x.id === id), a = D.stops.get(id)?.items.find(x => x.routeId === routeId); if (s && a) { setHero({ routeName: a.routeName, routeId, stationId: s.stationId, stationName: s.stationName, mobileNo: s.mobileNo }); toast(`대표 버스를 ${a.routeName}번으로 바꿨습니다`); } },
};
function setHero(hero) { const old = state.hero.routeName; D.hero = { arrival: null, stations: null, at: null, error: "", pos: null }; commit({ hero, voiceRoutes: state.voiceRoutes.includes(old) ? [...new Set(state.voiceRoutes.map(r => r === old ? hero.routeName : r))] : state.voiceRoutes }, { reload: true }); }
const has = s => state.stops.some(x => x.stationId && s.stationId ? x.stationId === s.stationId : !!x.mobileNo && x.mobileNo === s.mobileNo);
function addStop(s) { if (has(s)) return; commit({ stops: [...state.stops, { id: `s${Date.now()}`, stationId: s.stationId, stationName: s.stationName, mobileNo: s.mobileNo, x: s.x, y: s.y, note: "", pinned: false }] }, { reload: true }); toast(`${s.stationName}을 추가했습니다`); }

// ---------- 갱신 주기 ----------
let running = null, queued = false, nextAt = 0, lastAt = null, trainAt = 0;
const interval = () => { let s = store.refreshSeconds(state); if (!store.isCommuteTime(state) && (callCounts()["경기도 버스도착정보"] || 0) > 800) s = Math.max(s, 900); return s * 1000; };
function refresh({ force = false } = {}) {
  if (running) { if (force) queued = true; return running; }
  const b = $("#btnRefresh"); b.classList.add("busy"); nextAt = Date.now() + interval(); trainAt = Date.now();
  running = Promise.allSettled([refreshBus(), refreshTrain(), refreshWeather(force), refreshMarket(force), refreshCalendars()]).then(() => {
    lastAt = new Date(); running = null; b.classList.remove("busy"); drawAll(); announce();
    if (queued) { queued = false; return refresh({ force: true }); }
    if (state.voiceAutoBrief && voice.isUnlocked()) voice.speak(readAll());
  });
  return running;
}

// ---------- 위쪽 줄 ----------
const tool = (id, ic, label, onclick) => h("button", { type: "button", id, "aria-label": label, title: label, onclick }, icon(ic));
let speaking = 0, lock = null, wantLock = false;
const showLock = () => $("#btnWake").setAttribute("aria-pressed", String(!!lock));
async function keepAwake(quiet) {
  if (!navigator.wakeLock) { if (!quiet) toast("이 브라우저는 화면유지를 지원하지 않습니다"); wantLock = false; }
  else try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; showLock(); }); if (!quiet) toast("화면이 꺼지지 않게 했습니다"); } catch { if (!quiet) toast("화면유지를 켜지 못했습니다. 배터리 절약 모드를 확인하세요"); }
  showLock();
}
$("#tools").append(chip, h("span.bat", { id: "bat", hidden: true }),
  tool("btnRefresh", "refresh", "새로고침", () => refresh({ force: true })), tool("btnSpeak", "speak", "읽어주기", () => { if (window.speechSynthesis?.speaking && Date.now() < speaking) { voice.stop(); speaking = 0; return; } if (!voice.unlock(readAll())) return toast("이 브라우저는 음성을 지원하지 않습니다"); speaking = Date.now() + 60000; banner(); }),
  tool("btnWake", "sun", "화면유지", () => { wantLock = !lock; try { localStorage.setItem("gm-awake", wantLock ? "1" : ""); } catch { /* 무시 */ } wantLock ? keepAwake() : lock.release(); }), tool("btnFull", "full", "전체화면", () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => toast("전체화면으로 바꾸지 못했습니다"))));
navigator.getBattery?.().then(b => { const f = () => { const e = $("#bat"); e.hidden = false; text(e, `배터리 ${Math.round(b.level * 100)}%${b.charging ? " 충전 중" : ""}`); e.classList.toggle("low", !b.charging && b.level <= 0.2); }; f(); b.addEventListener("levelchange", f); b.addEventListener("chargingchange", f); }).catch(() => {});
addEventListener("pointerdown", () => { alarm.unlockAudio(); if (state.voiceEnabled && !voice.isUnlocked()) { voice.unlock(); banner(); } }, { capture: true });
function banner() {
  const b = $("#banner");
  if (!dataKey()) { b.hidden = false; fill(b, "공공데이터 인증키가 없어 버스와 기상청 정보를 표시할 수 없습니다.", h("button", { type: "button", onclick: A.core }, "키 입력")); }
  else if (state.voiceEnabled && voice.supported() && !voice.isUnlocked()) { b.hidden = false; fill(b, "화면을 한 번 누르면 음성 알림이 켜집니다."); } else b.hidden = true;
}

// ---------- 시계 ----------
let minute = "";
function tick() {
  const now = new Date(), t = hm(now), commute = store.isCommuteTime(state, now), busAt = Math.max(0, +(D.hero.at || 0), ...[...D.stops.values()].map(d => +(d.at || 0))), stale = busAt && now - busAt > interval() * 2 + 30000;
  text($("#status"), !navigator.onLine ? "인터넷 연결 없음" : stale ? `${Math.floor((now - busAt) / 60000)}분째 갱신 안 됨` : lastAt ? `${hm(lastAt)} 갱신` : "불러오는 중"); $("#status").classList.toggle("warn", !!stale || !navigator.onLine);
  checkAlarms(now);
  if (t !== minute) { minute = t; draw.clock(); applyMode(); nightTick(); if (!document.hidden) { paintScene(); draw.hero(); draw.stops(); draw.train(); draw.weather(); draw.agenda(); } if (lastAt) announce(); }
  if (view && !$("dialog[open]") && now - activity > U.idleMin * 60000 && !document.activeElement?.matches("#view input:not([type=checkbox]):not([type=range])")) close();
  if (nextAt - now > interval() + 1000) nextAt = +now + interval();
  const online = navigator.onLine && !document.hidden;
  if (online && lastAt && !running && now - trainAt >= 120000 && store.refreshSeconds(state) < 1800) { trainAt = +now; refreshTrain(); }
  if (online && lastAt && !running && now >= D.market.next) { D.market.next = +now + 60000; refreshMarket(true); }
  if (online && U.link && now - memoAt > 60000) pullMemos();
  if (now >= nextAt && !running && navigator.onLine && (!document.hidden || (commute && state.voiceEnabled && voice.isUnlocked()))) refresh();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (wantLock && !lock) keepAwake(true); refresh(); checkUpdate(); } });
let sizing = 0; addEventListener("resize", () => { clearTimeout(sizing); sizing = setTimeout(drawAll, 200); });
addEventListener("online", () => refresh({ force: true })); addEventListener("offline", tick);
async function checkUpdate() {
  if (store.isCommuteTime(state) || $("dialog[open]") || view || timers.length || !$("#player").hidden) return;
  try { const { version } = await (await fetch(`v2/version.json?t=${Date.now()}`, { cache: "no-store" })).json(); if (!version || version === VERSION || sessionStorage.getItem("gm-tried") === version) return; sessionStorage.setItem("gm-tried", version); location.reload(); } catch { /* 다음에 */ }
}

dim(U.dim); place(); document.body.classList.add("nophoto"); applyMode(); drawAll(); banner(); close(); tick(); loadPhotos(); pullMemos();
setInterval(tick, 1000); setInterval(checkUpdate, 1800000); refresh();
try { if (localStorage.getItem("gm-awake")) { wantLock = true; keepAwake(true); } } catch { /* 무시 */ }
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
