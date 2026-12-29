import { $, h, icon, text, toast, fill } from "./ui/dom.js";
import { DOW, hm, kst } from "./kst.js";
import { callCounts } from "./net.js";
import * as store from "./store.js";
import * as bus from "./sources/bus.js";
import * as subway from "./sources/subway.js";
import { weather } from "./sources/weather.js";
import { krMarket, usMarket } from "./sources/market.js";
import * as voice from "./voice.js";
import { buildBriefing } from "./briefing.js";
import { RELAY_URL } from "./site.js";
import { mountHero, renderHero } from "./ui/hero.js";
import { renderStops } from "./ui/stops.js";
import { mountTrain, renderTrain, trainView } from "./ui/train.js";
import { renderWeather } from "./ui/weather.js";
import { renderMarket } from "./ui/market.js";
import { mountMap, renderMap } from "./ui/map.js";
import { liveBuses } from "./ui/live.js";

const VERSION = "1.1.0"; // 배포할 때 version.json, sw.js와 함께 올린다
// 키 파일이 없어도 앱은 떠야 한다.
const cfg = await import("./config.js").catch(() => ({}));
let state = store.load();
const dataKey = () => state.apiKey || cfg.DEFAULT_DATA_GO_KR_KEY || "";
const relayUrl = () => state.relayUrl || RELAY_URL;

const D = {
  hero: { arrival: null, stations: null, at: null, error: "", pos: null }, stops: new Map(),
  train: { live: null, plan: null, liveError: "", planError: "", loading: true },
  weather: { data: null, error: "", next: 0 }, kr: { data: null, error: "", next: 0 }, us: { data: null, error: "", next: 0 },
};
const announcer = new voice.Announcer();

// ---------- 그리기 ----------
const el = { hero: $("#hero"), train: $("#train"), weather: $("#weather"), stops: $("#stopList"), market: $("#market"), map: $("#map") };
const draw = {
  hero: () => renderHero(D.hero, state), train: () => renderTrain(el.train, D.train), weather: () => renderWeather(el.weather, D.weather),
  stops: () => renderStops(el.stops, state, D.stops, stopActions), market: () => renderMarket(el.market, D),
  map: () => renderMap(state.stops.map(s => ({ ...s, ...(D.stops.get(s.id)?.place || {}) })), D.hero.pos, state.hero, D.hero.stations || []),
};
const drawAll = () => { for (const [k, f] of Object.entries(draw)) try { f(); } catch (e) { console.error(`${k} 표시 오류`, e); } };

// ---------- 데이터 ----------
async function refreshBus() {
  const key = dataKey(), byId = new Map();
  const arrivals = place => { if (!byId.has(place.stationId)) byId.set(place.stationId, bus.stationArrivals(key, place.stationId)); return byId.get(place.stationId); };
  const one = async s => { const place = await bus.resolveStation(key, s); return { place, ...(await arrivals(place)) }; };
  const heroWant = state.hero;
  await Promise.all([
    ...state.stops.map(async s => {
      const d = D.stops.get(s.id) || {}; D.stops.set(s.id, d);
      try { const r = await one(s); Object.assign(d, { items: r.items, at: r.at, error: "", place: { x: r.place.x, y: r.place.y } }); } catch (e) { d.error = e.message; }
      draw.stops();
    }),
    (async () => {
      const d = D.hero;
      try {
        const r = await one(heroWant);
        if (state.hero !== heroWant) return;
        const a = r.items.find(x => x.routeId === heroWant.routeId) || r.items.find(x => x.routeName === heroWant.routeName) || null;
        const routeId = a?.routeId || heroWant.routeId;
        Object.assign(d, { at: r.at, error: "", arrival: a || (d.arrival ? { ...d.arrival, buses: [] } : { buses: [], routeId }) });
        if (routeId) d.stations = await bus.routeStations(key, routeId).catch(() => d.stations);
        draw.hero();
        d.pos = await locate(key, d).catch(() => null);
      } catch (e) { d.error = e.message; if (!d.at || Date.now() - d.at > 600000) d.pos = null; }
      draw.hero();
    })(),
  ]);
  draw.map();
}
// 위치 우선순위: 실제 GPS → 위치정보 API의 차량번호 → 도착정보의 "몇 정거장 전"
async function locate(key, d) {
  const a = d.arrival, b = a?.buses?.[0];
  if (!b) return null;
  const guess = d.stations ? bus.stationBefore(d.stations, a.staOrder, b.away) : null;
  const goalSeq = a.staOrder, plate = bus.normPlate(b.plate);
  const gps = await bus.gpsLocation(key, { routeName: a.routeName, plate }).catch(() => null);
  if (gps) return { ...gps, plate, kind: "gps", seq: guess?.seq, goalSeq, clock: gps.at ? hm(gps.at) : "" };
  let seq = null;
  if (plate) seq = (await bus.busLocations(key, a.routeId).catch(() => [])).find(x => x.plate === plate)?.seq ?? null;
  const s = (seq != null && d.stations?.find(x => x.seq === seq)) || guess;
  return s?.x && s?.y ? { lat: s.y, lng: s.x, kind: "seq", seq: s.seq, goalSeq, near: s.stationName, plate } : null;
}
async function refreshTrain() {
  const t = D.train;
  try { t.live = await subway.realtime({ relayUrl: relayUrl(), seoulKey: state.seoulKey || cfg.DEFAULT_SEOUL_KEY }); t.liveError = ""; }
  catch (e) { t.liveError = e.message; }
  // 실시간에 열차가 하나도 없으면 시간표도 함께 확인한다.
  if (t.live && !t.live.up.length && !t.live.down.length) { t.live = null; t.liveError = "실시간 도착 예정 열차가 없습니다."; }
  if (!t.live || t.liveError) {
    try { t.plan = await subway.timetable(dataKey()); t.planError = ""; } catch (e) { t.plan = null; t.planError = e.message; }
  }
  t.loading = false; draw.train();
}
// 오래 유효한 데이터는 정해진 간격이 지나야 다시 부른다. 실패하면 2분 뒤 재시도.
const slow = (slot, every, load, paint) => async force => {
  const d = D[slot];
  if (!force && Date.now() < d.next) return;
  try { d.data = await load(); d.error = ""; d.next = Date.now() + every; }
  catch (e) { d.error = e.message; d.next = Date.now() + 120000; }
  paint();
};
const refreshWeather = slow("weather", 600000, () => weather(dataKey()), () => draw.weather());
const refreshKr = slow("kr", 3600000, () => krMarket(dataKey(), state.stockCodes), () => draw.market());
const refreshUs = slow("us", 1800000, () => usMarket(), () => draw.market());

// ---------- 갱신 주기 ----------
let running = null, queued = false, nextAt = 0, lastAt = null, trainAt = 0;
const TRAIN_MS = 120000; // 열차는 빨리 움직여 평소에도 2분마다 갱신한다 (새벽 제외)
const intervalMs = () => {
  let s = store.refreshSeconds(state);
  // 한도가 가까우면 출근시간을 위해 평소 갱신을 늦춘다.
  if (!store.isCommuteTime(state) && (callCounts()["경기도 버스도착정보"] || 0) > 800) s = Math.max(s, 900);
  return s * 1000;
};
function refresh({ force = false } = {}) {
  if (running) { if (force) queued = true; return running; }
  const btn = $("#btnRefresh"); btn.classList.add("busy"); btn.setAttribute("aria-busy", "true");
  nextAt = Date.now() + intervalMs();
  trainAt = Date.now();
  const buses = refreshBus();
  running = Promise.allSettled([buses, refreshTrain(), refreshWeather(force), refreshKr(force), refreshUs(force)]).then(() => {
    lastAt = new Date(); running = null; btn.classList.remove("busy"); btn.removeAttribute("aria-busy");
    drawAll(); announce();
    if (queued) { queued = false; return refresh({ force: true }); }
    if (state.voiceAutoBrief && voice.isUnlocked()) voice.speak(briefing());
  });
  return running;
}

// ---------- 음성 ----------
function briefing() {
  const d = D.hero, near = b => d.stations ? bus.stationBefore(d.stations, d.arrival?.staOrder, b.away)?.stationName : "";
  const buses = liveBuses(d.arrival, d.at).map(b => ({ ...b, near: near(b) }));
  return buildBriefing({ bus: { routeName: state.hero.routeName, buses, error: d.error && !buses.length }, train: trainView(D.train), hours: D.weather.data?.hours });
}
function watched() {
  const items = [], lead = voice.steps(state.voiceLeadMin);
  for (const name of state.voiceRoutes) {
    if (/^4호선/.test(name)) {
      const v = trainView(D.train);
      // 남은 분이 없으면 역 수로 알린다: 2역 전에 한 번.
      v.up.filter(t => t.min == null && !t.here && t.away >= 0).forEach(t => items.push({ id: `train${t.id}`, min: t.away, steps: [2], label: `4호선 서울 방향 ${t.dest ? `${t.dest}행 ` : ""}열차가`, text: t.away ? `${t.away}역 전, ${t.at}역에 있습니다.` : "곧 도착합니다." }));
      v.up.filter(t => t.min != null && !t.here).forEach(t => items.push({ id: `train${t.id}`, min: t.min, steps: [Math.min(5, state.voiceLeadMin)], label: `4호선 서울 방향 ${t.dest ? `${t.dest}행 ` : ""}열차, ${v.mode === "timetable" ? "시간표로 " : ""}` }));
      continue;
    }
    let a = null, at = null, where = "";
    if (name === state.hero.routeName) ({ arrival: a, at } = D.hero);
    else for (const s of [...state.stops].sort((x, y) => !!y.pinned - !!x.pinned)) {
      const d = D.stops.get(s.id); a = d?.items?.find(x => x.routeName === name);
      if (a) { at = d.at; where = `${s.stationName.replace(/[.·]/g, " ")}에 `; break; }
    }
    liveBuses(a, at).forEach((b, i) => items.push({ id: `${name}:${bus.normPlate(b.plate) || i}`, min: b.min, steps: lead, label: `${name}번 버스, ${where}` }));
  }
  return items;
}
function announce() {
  if (!store.isCommuteTime(state)) return;
  announcer.check(watched(), { active: state.voiceEnabled && voice.isUnlocked() });
}

// ---------- 정류장 관리 ----------
function commit(patch, { reload = false } = {}) {
  state = store.normalize({ ...state, ...patch });
  if (!store.save(state)) toast("이 브라우저에 설정을 저장하지 못했습니다");
  drawAll(); if (reload) refresh({ force: true });
}
const ordered = () => [...state.stops].sort((a, b) => !!b.pinned - !!a.pinned);
const shift = (id, n) => { const l = ordered(), i = l.findIndex(s => s.id === id), j = i + n; if (l[j]) { [l[i], l[j]] = [l[j], l[i]]; if (!!l[i].pinned !== !!l[j].pinned) l.forEach(s => { if (s.id === id) s.pinned = l[i].pinned; }); commit({ stops: l }); } };
const stopActions = {
  pin: id => commit({ stops: state.stops.map(s => s.id === id ? { ...s, pinned: !s.pinned } : s) }),
  up: id => shift(id, -1), down: id => shift(id, 1),
  remove: id => { const s = state.stops.find(x => x.id === id); if (confirm(`${s.stationName}을 목록에서 지울까요?`)) { D.stops.delete(id); commit({ stops: state.stops.filter(x => x.id !== id) }); } },
  hero: (id, routeId) => { const s = state.stops.find(x => x.id === id), a = D.stops.get(id)?.items.find(x => x.routeId === routeId); if (s && a) { setHero({ routeName: a.routeName, routeId, stationId: s.stationId, stationName: s.stationName, mobileNo: s.mobileNo }); toast(`대표 버스를 ${a.routeName}번으로 바꿨습니다`); } },
  redraw: () => draw.stops(),
};
function setHero(hero) {
  const old = state.hero.routeName;
  D.hero = { arrival: null, stations: null, at: null, error: "", pos: null };
  // 알림 대상에 예전 대표 버스가 있으면 새 버스로 바꾼다.
  const routes = state.voiceRoutes.includes(old) ? [...new Set(state.voiceRoutes.map(r => r === old ? hero.routeName : r))] : state.voiceRoutes;
  commit({ hero, voiceRoutes: routes }, { reload: true });
}
const sameStop = (a, b) => a.stationId && b.stationId ? a.stationId === b.stationId : !!a.mobileNo && a.mobileNo === b.mobileNo;
const has = s => state.stops.some(x => sameStop(x, s));
function addStop(s) {
  if (has(s)) return;
  commit({ stops: [...state.stops, { id: `s${Date.now()}`, stationId: s.stationId, stationName: s.stationName, mobileNo: s.mobileNo, x: s.x, y: s.y, note: "", pinned: false }] }, { reload: true });
  toast(`${s.stationName}을 추가했습니다`);
}

// ---------- 버튼 ----------
for (const [id, ic] of [["btnRefresh", "refresh"], ["btnSpeak", "speak"], ["btnFull", "full"], ["btnWake", "sun"], ["btnSettings", "gear"], ["btnEdit", "edit"], ["btnAdd", "plus"]]) {
  const b = $(`#${id}`); b.setAttribute("aria-label", b.textContent); b.prepend(icon(ic));
}
$("#btnRefresh").onclick = () => refresh({ force: true });
let speakingUntil = 0;
$("#btnSpeak").onclick = () => {
  if (window.speechSynthesis?.speaking && Date.now() < speakingUntil) { voice.stop(); speakingUntil = 0; return; }
  if (!voice.unlock(briefing())) return toast("이 브라우저는 음성을 지원하지 않습니다");
  speakingUntil = Date.now() + 60000; banner();
};
$("#btnFull").onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => toast("전체화면으로 바꾸지 못했습니다"));
let lock = null, wantLock = false;
async function keepAwake(quiet) {
  if (!navigator.wakeLock) { if (!quiet) toast("이 브라우저는 화면유지를 지원하지 않습니다"); wantLock = false; }
  else try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; showLock(); }); } catch { if (!quiet) toast("화면유지를 켜지 못했습니다. 배터리 절약 모드를 확인하세요"); }
  showLock();
}
const showLock = () => $("#btnWake").setAttribute("aria-pressed", String(!!lock));
$("#btnWake").onclick = () => {
  wantLock = !lock;
  try { localStorage.setItem("gm-awake", wantLock ? "1" : ""); } catch { /* 무시 */ }
  wantLock ? keepAwake() : lock.release();
};
$("#btnEdit").onclick = e => { const on = $("#stops").classList.toggle("editing"); e.currentTarget.setAttribute("aria-pressed", String(on)); };
$("#btnAdd").onclick = async () => { const { openAdd } = await import("./ui/add.js"); openAdd($("#dlgAdd"), { key: dataKey(), addStop, setHero, has }); };
const settings = async () => {
  const { openSettings } = await import("./ui/settings.js");
  openSettings($("#dlgSettings"), state, {
    version: VERSION, builtInKeys: !!cfg.DEFAULT_DATA_GO_KR_KEY,
    save: p => { subway.resetSubway(); subway.resetTimetable(); bus.resetGps(); commit(p, { reload: true }); banner(); },
    reset: () => { state = store.reset(); D.stops.clear(); D.hero = { arrival: null, stations: null, at: null, error: "", pos: null }; drawAll(); banner(); refresh({ force: true }); },
  });
};
$("#btnSettings").onclick = settings;
// 음성 알림을 켜 두었다면 첫 터치로 소리를 연다.
addEventListener("pointerdown", () => { if (state.voiceEnabled && !voice.isUnlocked()) { voice.unlock(); banner(); } }, { capture: true });

function banner() {
  const b = $("#banner");
  if (!dataKey()) { b.hidden = false; fill(b, "공공데이터 인증키가 없어 버스와 기상청 정보를 표시할 수 없습니다.", h("button", { type: "button", onclick: settings }, "키 입력")); }
  else if (state.voiceEnabled && voice.supported() && !voice.isUnlocked()) { b.hidden = false; fill(b, "화면을 한 번 누르면 음성 알림이 켜집니다."); }
  else b.hidden = true;
}

// ---------- 시계와 주기 ----------
let lastMinute = "";
function tick() {
  const now = new Date(), k = kst(now), clock = hm(now), commute = store.isCommuteTime(state, now);
  text($("#clock"), clock); text($("#date"), `${k.mo}월 ${k.d}일 ${DOW[k.dow]}요일`);
  const busAt = Math.max(0, +(D.hero.at || 0), ...[...D.stops.values()].map(d => +(d.at || 0)));
  const stale = busAt && now - busAt > intervalMs() * 2 + 30000, mode = $("#mode");
  mode.className = "mode" + (stale ? " stale" : commute ? " commute" : ""); text(mode, stale ? `${Math.floor((now - busAt) / 60000)}분째 갱신 안 됨` : commute ? "출근시간" : "평소");
  text($("#updated"), !navigator.onLine ? "인터넷 연결 없음" : lastAt ? `${hm(lastAt)} 갱신` : "불러오는 중");
  const left = Math.max(0, Math.ceil((nextAt - now) / 1000));
  text($("#countdown"), running ? "" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`);
  if (clock !== lastMinute) { lastMinute = clock; if (lastAt && !document.hidden) { draw.hero(); draw.stops(); draw.train(); draw.weather(); } if (lastAt) announce(); }
  // 출근시간이 시작되면 5분 간격이 끝나기를 기다리지 않는다.
  if (nextAt - now > intervalMs() + 1000) nextAt = +now + intervalMs();
  if (relayUrl() && lastAt && !running && !document.hidden && navigator.onLine && now - trainAt >= TRAIN_MS && store.refreshSeconds(state) < 1800) { trainAt = +now; refreshTrain(); }
  const background = commute && state.voiceEnabled && voice.isUnlocked();
  if (now >= nextAt && !running && navigator.onLine && (!document.hidden || background)) refresh();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (wantLock && !lock) keepAwake(true); refresh(); checkUpdate(); } });
addEventListener("online", () => refresh({ force: true }));
addEventListener("offline", tick);

// 항시 켜 둔 태블릿도 새 버전을 받도록 확인한다. 출근시간과 대화상자가 열린 동안은 미룬다.
async function checkUpdate() {
  if (store.isCommuteTime(state) || $("dialog[open]")) return;
  try {
    const { version } = await (await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" })).json();
    if (!version || version === VERSION || sessionStorage.getItem("gm-tried") === version) return;
    sessionStorage.setItem("gm-tried", version); location.reload();
  } catch { /* 다음에 다시 확인 */ }
}

mountHero(el.hero); mountTrain(el.train); drawAll(); banner(); tick();
setInterval(tick, 1000); setInterval(checkUpdate, 1800000);
mountMap(el.map, () => draw.map())?.then(() => draw.map());
refresh();
try { if (localStorage.getItem("gm-awake")) { wantLock = true; keepAwake(true); } } catch { /* 무시 */ }
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
