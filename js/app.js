import * as api from "./api.js";
import { load, save, reset, isCommuteTime } from "./store.js";
import { speak, testVoice, stopSpeaking, speechSupported, ArrivalAnnouncer } from "./voice.js";
import { startWeatherFx, snapshotPositions, flipAnimate, animateMarker } from "./fx.js";
import { DEFAULT_DATA_GO_KR_KEY, DEFAULT_SEOUL_KEY } from "./config.js";
import { buildBriefing } from "./briefing.js";

let state = load();
let lastRefreshAt = null;
let nextRefreshAt = null;
let timer = null;
let wakeLock = null;
let map = null, mapMarkers = [];
let liveMap = null, liveMarkers = new Map();
let stopFx = null;               // 날씨 애니메이션 정지 함수
let heroPrev = { plate: null, pct: null };   // 대표 버스 이전 위치(차량번호 기준)
let heroPrev2 = { plate: null, pct: null };  // 다음 버스 이전 위치(차량번호 기준)
let heroPrevPredict = null;      // 도착분 변화 감지(ETA 플래시용)
const latest = {};               // 음성 설명용 최신 데이터 캐시
let watchItems = [];             // 음성 워칭 후보 (갱신마다 수집)
const announcer = new ArrivalAnnouncer();
// 설정 입력 키가 우선, 없으면 공개 배포용 기본 키(config.js) 사용
const effectiveKey = () => (state.apiKey || "").trim() || (DEFAULT_DATA_GO_KR_KEY || "").trim();
const effectiveSeoulKey = () => (state.seoulKey || "").trim() || (DEFAULT_SEOUL_KEY || "").trim();

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, digits = 0) => n == null || !Number.isFinite(n) ? "—" :
  n.toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

// ---------- 시계/신선도 ----------
function tickClock() {
  const now = new Date();
  $("#clock").textContent = now.toLocaleTimeString("ko-KR", { hour12: false });
  $("#todayLine").textContent = now.toLocaleDateString("ko-KR",
    { year: "numeric", month: "long", day: "numeric", weekday: "long" }) + " · 과천";
  const commute = isCommuteTime(state, now);
  const badge = $("#modeBadge");
  const stale = lastRefreshAt && (now - lastRefreshAt) > (commute ? 150000 : 900000);
  badge.textContent = stale ? "⚠ 데이터 오래됨" : commute ? "출근시간 · 1분 갱신" : "평상시 모드";
  badge.className = "badge" + (stale ? " stale" : commute ? " commute" : "");
  $("#lastUpdated").textContent = lastRefreshAt
    ? `마지막 갱신 ${lastRefreshAt.toLocaleTimeString("ko-KR", { hour12: false })}` : "아직 갱신 안 됨";
  if (nextRefreshAt) {
    const sec = Math.max(0, Math.round((nextRefreshAt - now) / 1000));
    $("#countdown").textContent = `다음 갱신 ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} 후`;
  }
  $("#netStatus").textContent = navigator.onLine ? "온라인" : "⚠ 오프라인 — 마지막 데이터 표시 중";
}
setInterval(tickClock, 1000);

// ---------- 버스 ----------
async function resolveStationId(stop) {
  if (stop.stationId) return stop.stationId;
  const found = await api.searchStations(effectiveKey(), stop.mobileNo || stop.stationName);
  const exact = found.find(s => s.mobileNo === stop.mobileNo) ||
                found.find(s => s.stationName === stop.stationName) || found[0];
  if (!exact) throw new api.ApiError(`정류장을 찾지 못했습니다: ${stop.stationName} (${stop.mobileNo})`, "NOT_FOUND");
  stop.stationId = exact.stationId;
  stop.stationName = exact.stationName;
  if (exact.mobileNo) stop.mobileNo = exact.mobileNo;
  if (Number.isFinite(exact.x) && Number.isFinite(exact.y)) { stop.x = exact.x; stop.y = exact.y; }
  save(state);
  return stop.stationId;
}

function seatBadge(cnt) {
  if (cnt == null || cnt < 0) return "";
  if (cnt === 0) return `<span class="seat full">만석</span>`;
  if (cnt <= 5) return `<span class="seat mid">잔여 ${cnt}석</span>`;
  return `<span class="seat ok">잔여 ${cnt}석</span>`;
}
const crowdedText = c => ({ 1: "여유", 2: "보통", 3: "혼잡", 4: "매우혼잡" }[c] || "");

function etaText(min) {
  if (min == null) return "정보 없음";
  if (min <= 0) return "곧 도착";
  return `${min}분 후`;
}

async function renderHero() {
  const body = $("#heroBody");
  const hero = state.hero;
  if (!effectiveKey()) {
    body.innerHTML = `<div class="hero-route"><span class="route-no">${esc(hero.routeName)}</span>
      <span class="hero-dest">서울 · 여의도 방향</span></div>
      <p class="hero-stop">${esc(hero.stationName)} (${esc(hero.mobileNo)})</p>
      <p class="error">인증키를 입력하면 실시간 도착시간·버스 위치·다음 버스·잔여좌석이 여기에 표시됩니다.</p>`;
    return;
  }
  try {
    const stop = { stationName: hero.stationName, mobileNo: hero.mobileNo, stationId: hero.stationId };
    const stationId = await resolveStationId(stop);
    hero.stationId = stationId; hero.stationName = stop.stationName; save(state);
    const { items, queryTime } = await api.stationArrivals(effectiveKey(), stationId);
    const a = items.find(x => x.routeName === hero.routeName);
    if (!a) {
      body.innerHTML = `<div class="hero-route"><span class="route-no">${esc(hero.routeName)}</span></div>
        <p class="empty">지금 이 정류장에 ${esc(hero.routeName)}번 도착 예정 정보가 없습니다. (운행 종료·배차 간격 가능)</p>
        <p class="small-note">${esc(hero.stationName)} (${esc(hero.mobileNo)}) · 조회 ${esc(queryTime || "")}</p>`;
      return;
    }
    // 버스 현재 위치 정류장명 + 노선 트랙 + 지도 좌표
    let locName1 = "", locName2 = "", trackHtml = "";
    latest.hero = { routeName: a.routeName, dest: a.routeDestName, stopName: hero.stationName,
      predict1: a.predictTime1, predict2: a.predictTime2, locationNo1: a.locationNo1, locName1: "" };
    watchItems.push({ id: `bus:${hero.mobileNo}:${a.routeName}:${a.plateNo1 || "next"}`,
      label: `${a.routeName}번 버스`, predictMin: a.predictTime1, routeName: a.routeName });
    try {
      const seq = await api.routeStations(effectiveKey(), a.routeId);
      const at = (staOrder, locNo) => locNo == null ? null :
        seq.find(x => x.stationSeq === staOrder - locNo) || null;
      const cur1 = at(a.staOrder, a.locationNo1), cur2 = at(a.staOrder, a.locationNo2);
      locName1 = cur1?.stationName || ""; locName2 = cur2?.stationName || "";
      latest.hero.locName1 = locName1;
      // 지도 마커용 좌표: 차량번호가 위치 API와 일치하면 그 정류장, 아니면 도착정보의 정거장 전 기준
      let busStation = cur1;
      try {
        const locs = await api.busLocations(effectiveKey(), a.routeId);
        const mine = locs.find(b => a.plateNo1 && b.plateNo === a.plateNo1);
        if (mine) busStation = seq.find(x => x.stationSeq === mine.stationSeq) || busStation;
      } catch { /* 위치 API 실패 시 도착정보 기준 위치 사용 */ }
      if (busStation && Number.isFinite(busStation.x) && Number.isFinite(busStation.y)) {
        latest.heroBus = { lat: busStation.y, lng: busStation.x, gps: false,
          label: `${a.routeName}번 ${a.plateNo1 || ""} · ${busStation.stationName} 부근` };
      } else latest.heroBus = null;
      // 초정밀버스 실제 GPS가 있으면 정류장 좌표 근사를 실제 좌표로 교체
      try {
        const gps = await api.preciseBusLocation(effectiveKey(),
          { routeName: a.routeName, plateNo: a.plateNo1 });
        if (gps) {
          latest.heroBus = { lat: gps.lat, lng: gps.lng, gps: true,
            heading: gps.heading, speed: gps.speed,
            label: `${a.routeName}번 ${gps.plateNo || a.plateNo1 || ""} · 실제 GPS` +
              `${gps.speed != null ? ` · ${Math.round(gps.speed)}km/h` : ""}` +
              `${gps.collectedAt ? ` · 수집 ${gps.collectedAt}` : ""}` };
        }
      } catch { /* 초정밀버스 실패/미제공 시 정류장 좌표 폴백 유지 */ }
      // 애니메이션 트랙: 내 정류장 앞 최대 7개 + 내 정류장
      if (a.locationNo1 != null) {
        const from = Math.max(1, a.staOrder - 7);
        const nodes = seq.filter(x => x.stationSeq >= from && x.stationSeq <= a.staOrder);
        if (nodes.length >= 2) {
          const span = a.staOrder - from;
          const pct = Math.max(0, Math.min(100, (a.staOrder - a.locationNo1 - from) / span * 100));
          const pct2 = a.locationNo2 != null
            ? Math.max(0, Math.min(100, (a.staOrder - a.locationNo2 - from) / span * 100)) : null;
          trackHtml = `<div class="bus-track" aria-label="버스 위치 트랙">
            <div class="track-line"></div>
            <div class="track-trail" data-pct="${pct}" style="transform:scaleX(${(heroPrev.plate === a.plateNo1 && heroPrev.pct != null ? heroPrev.pct : pct) / 100})"></div>
            ${nodes.map(n => `<div class="track-node ${n.stationSeq === a.staOrder ? "target" : ""}"
              style="left:${(n.stationSeq - from) / span * 100}%" title="${esc(n.stationName)}"></div>`).join("")}
            ${pct2 != null && a.locationNo2 <= 7 ? `<div class="track-bus next-bus" data-pct="${pct2}" style="left:${heroPrev2.plate === a.plateNo2 && heroPrev2.pct != null ? heroPrev2.pct : pct2}%" title="다음 버스">🚌</div>` : ""}
            <div class="track-bus ${a.predictTime1 != null && a.predictTime1 <= 3 ? "soon" : ""}" data-pct="${pct}" style="left:${heroPrev.plate === a.plateNo1 && heroPrev.pct != null ? heroPrev.pct : pct}%">🚌</div>
            <div class="track-labels"><span>${esc(nodes[0].stationName)}</span>
              <span class="track-cur">${esc(locName1 || a.locationNo1 + "정거장 전")}</span>
              <span>${esc(hero.stationName)}</span></div></div>`;
          heroPrev = { plate: a.plateNo1, pct }; heroPrev2 = { plate: a.plateNo2, pct: pct2 };
        }
      }
    } catch { /* 위치명 실패해도 도착시간은 표시 */ }
    const etaClock = min => min == null ? "" :
      new Date(Date.now() + min * 60000).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
    body.innerHTML = `
      <div class="hero-route"><span class="route-no">${esc(a.routeName)}</span>
        <span class="hero-dest">${esc(a.routeDestName)} 방향</span>${a.lowPlate1 ? '<span class="seat ok">저상</span>' : ""}</div>
      <p class="hero-stop">${esc(hero.stationName)} (${esc(hero.mobileNo)}) 기준 · 조회 ${esc(queryTime || "")}</p>
      <div class="hero-eta">
        <div class="eta-box">
          <div class="label">이번 버스</div>
          <div class="eta-big">${a.predictTime1 == null ? "—" : a.predictTime1 <= 0 ? "곧 도착" : `${a.predictTime1}<small>분 후</small>`}</div>
          <div class="eta-sub">${etaClock(a.predictTime1)} 도착 예정
            ${a.locationNo1 != null ? `· ${a.locationNo1}정거장 전${locName1 ? ` (${esc(locName1)} 부근)` : ""}` : ""}
            ${seatBadge(a.remainSeatCnt1)} ${crowdedText(a.crowded1) ? `· 차내 ${crowdedText(a.crowded1)}` : ""}
            ${a.plateNo1 ? `<br>차량 ${esc(a.plateNo1)}` : ""}${latest.heroBus?.gps ? ` · <span class="seat ok">실제 GPS</span>${latest.heroBus.speed != null ? ` ${Math.round(latest.heroBus.speed)}km/h` : ""}` : ""}</div>
        </div>
        <div class="eta-box next">
          <div class="label">다음 버스</div>
          <div class="eta-big">${a.predictTime2 == null ? "—" : `${a.predictTime2}<small>분 후</small>`}</div>
          <div class="eta-sub">${a.predictTime2 == null ? "다음 버스 정보 없음" :
            `${etaClock(a.predictTime2)} 도착 예정 ${a.locationNo2 != null ? `· ${a.locationNo2}정거장 전${locName2 ? ` (${esc(locName2)} 부근)` : ""}` : ""} ${seatBadge(a.remainSeatCnt2)}`}</div>
        </div>
      </div>
      ${trackHtml}`;
    // 트랙 버스 아이콘을 이전 위치에서 새 위치로 부드럽게 이동
    requestAnimationFrame(() => requestAnimationFrame(() => {
      body.querySelectorAll(".track-bus").forEach(el => { el.style.left = el.dataset.pct + "%"; });
      const trail = body.querySelector(".track-trail");
      if (trail) trail.style.transform = `scaleX(${trail.dataset.pct / 100})`;
      // 도착분이 바뀌면 ETA 박스를 한 번 번쩍여 변화가 눈에 들어오게
      if (heroPrevPredict != null && a.predictTime1 !== heroPrevPredict &&
          !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        body.querySelector(".eta-box")?.animate?.(
          [{ transform: "scale(1)", boxShadow: "0 0 0 rgba(56,225,255,0)" },
           { transform: "scale(1.035)", boxShadow: "0 0 34px rgba(56,225,255,.55)" },
           { transform: "scale(1)", boxShadow: "0 0 0 rgba(56,225,255,0)" }],
          { duration: 720, easing: "cubic-bezier(.2,.8,.25,1)" });
      }
      heroPrevPredict = a.predictTime1;
    }));
  } catch (e) {
    body.innerHTML = `<div class="hero-route"><span class="route-no">${esc(hero.routeName)}</span></div>
      <p class="error">버스 정보를 불러오지 못했습니다: ${esc(e.message)}</p>`;
  }
}

let stopsSignature = "";
async function renderStops() {
  const wrap = $("#stopsBody");
  const sorted = [...state.stops].sort((a, b) => (b.pinned - a.pinned));
  if (!sorted.length) {
    stopsSignature = "";
    wrap.innerHTML = `<p class="empty">등록된 정류장이 없습니다. “＋ 정류장/버스 추가”로 검색하거나 지도에서 골라 추가하세요.</p>`;
    return;
  }
  // 구조(정류장 목록/순서/고정)가 같으면 DOM을 유지해 도착 리스트 FLIP 애니메이션이 보이게 한다
  const sig = sorted.map(x => `${x.id}:${x.pinned ? 1 : 0}:${x.stationName}`).join("|");
  if (sig !== stopsSignature) {
    stopsSignature = sig;
    wrap.innerHTML = sorted.map(stop => `
    <div class="stop-box ${stop.pinned ? "pinned" : ""}" data-stop="${stop.id}">
      <div class="stop-head">
        <div>
          <div class="stop-name">${stop.pinned ? "⭐ " : ""}${esc(stop.stationName)}</div>
          <div class="stop-meta">정류장번호 ${esc(stop.mobileNo || "—")}${stop.note ? ` · ${esc(stop.note)}` : ""}</div>
        </div>
        <div class="stop-tools">
          <button class="icon-btn" data-act="pin" title="대표 고정/해제">📌</button>
          <button class="icon-btn" data-act="up" title="위로">↑</button>
          <button class="icon-btn" data-act="down" title="아래로">↓</button>
          <button class="icon-btn" data-act="hero" title="대표 버스로 지정(첫 노선)">★</button>
          <button class="icon-btn" data-act="del" title="삭제">✕</button>
        </div>
      </div>
      <div class="stop-arrivals"><p class="empty">${effectiveKey() ? "불러오는 중…" : "인증키 입력 후 실시간 도착정보가 표시됩니다."}</p></div>
    </div>`).join("");
    wrap.querySelectorAll(".stop-box").forEach(box => {
      const stop = state.stops.find(s => s.id === box.dataset.stop);
      box.querySelectorAll("[data-act]").forEach(btn => btn.addEventListener("click", () => stopAction(stop, btn.dataset.act)));
    });
  }

  if (!effectiveKey()) return;
  await Promise.all(sorted.map(async stop => {
    const box = wrap.querySelector(`[data-stop="${stop.id}"] .stop-arrivals`);
    try {
      const stationId = await resolveStationId(stop);
      const { items, queryTime } = await api.stationArrivals(effectiveKey(), stationId);
      const list = (stop.routeFilter ? items.filter(a => a.routeName === stop.routeFilter) : items)
        .slice().sort((x, y) => (x.predictTime1 ?? 999) - (y.predictTime1 ?? 999));
      list.forEach(a => watchItems.push({
        id: `bus:${stop.mobileNo}:${a.routeName}:${a.plateNo1 || "next"}`,
        label: `${stop.stationName} ${a.routeName}번 버스`,
        predictMin: a.predictTime1, routeName: a.routeName }));
      latest.stops = latest.stops || {};
      latest.stops[stop.id] = { stopName: stop.stationName,
        first: list[0] ? { routeName: list[0].routeName, predict: list[0].predictTime1 } : null };
      if (!list.length) {
        box.innerHTML = `<p class="empty">도착 예정 버스 정보가 없습니다.</p>
          <p class="small-note">조회 ${esc(queryTime || "")}</p>`;
        return;
      }
      const before = snapshotPositions(box, ".arrival", el => el.dataset.key);
      box.innerHTML = list.slice(0, 8).map((a, rank) => `
        <div class="arrival ${rank === 0 ? "rank-first" : ""}" data-key="${esc(a.routeId)}:${esc(a.plateNo1 || a.routeName)}"><span class="arr-rank">${rank + 1}</span>
          <div class="arr-route">${esc(a.routeName)}<small>${esc(a.routeDestName)} 방향</small></div>
          <div class="arr-main">
            <div class="arr-eta">${a.predictTime1 != null && a.predictTime1 <= 3 ? `<span class="soon">${etaText(a.predictTime1)}</span>` : etaText(a.predictTime1)}${seatBadge(a.remainSeatCnt1)}</div>
            <div class="arr-sub">${a.locationNo1 != null ? `${a.locationNo1}정거장 전` : ""}${crowdedText(a.crowded1) ? ` · 차내 ${crowdedText(a.crowded1)}` : ""}${a.lowPlate1 ? " · 저상" : ""}</div>
          </div>
          <div class="arr-next">다음<br><b>${a.predictTime2 == null ? "—" : a.predictTime2 + "분"}</b></div>
        </div>`).join("") +
        `<p class="small-note">조회 ${esc(queryTime || "")} · 경기도 버스정보 실시간 예측 · 도착 순서대로 정렬</p>`;
      flipAnimate(box, ".arrival", el => el.dataset.key, before);
    } catch (e) {
      box.innerHTML = `<p class="error">불러오기 실패: ${esc(e.message)}</p>`;
    }
  }));
}

function stopAction(stop, act) {
  const idx = state.stops.findIndex(s => s.id === stop.id);
  if (act === "del") {
    if (!confirm(`"${stop.stationName}" 정류장을 삭제할까요?`)) return;
    state.stops.splice(idx, 1);
  } else if (act === "pin") {
    stop.pinned = !stop.pinned;
  } else if (act === "up" && idx > 0) {
    [state.stops[idx - 1], state.stops[idx]] = [state.stops[idx], state.stops[idx - 1]];
  } else if (act === "down" && idx < state.stops.length - 1) {
    [state.stops[idx + 1], state.stops[idx]] = [state.stops[idx], state.stops[idx + 1]];
  } else if (act === "hero") {
    const route = prompt("대표 버스로 볼 노선번호를 입력하세요", state.hero.routeName);
    if (!route) return;
    state.hero = { routeName: route.trim(), mobileNo: stop.mobileNo, stationName: stop.stationName, stationId: stop.stationId, routeId: null };
    toast(`대표 버스: ${route.trim()}번 @ ${stop.stationName}`);
  }
  save(state);
  renderStops(); renderHero();
}

// ---------- 날씨 ----------
const SKY = { 1: ["☀️", "맑음"], 3: ["⛅", "구름많음"], 4: ["☁️", "흐림"] };
const PTY = { 0: "", 1: "🌧 비", 2: "🌨 비/눈", 3: "❄️ 눈", 4: "🌦 소나기" };
const WMO = c => c === 0 ? ["☀️", "맑음"] : c <= 2 ? ["⛅", "대체로 맑음"] : c === 3 ? ["☁️", "흐림"]
  : c <= 48 ? ["🌫", "안개"] : c <= 57 ? ["🌦", "이슬비"] : c <= 67 ? ["🌧", "비"]
  : c <= 77 ? ["❄️", "눈"] : c <= 82 ? ["🌦", "소나기"] : c <= 86 ? ["🌨", "눈"] : ["⛈", "뇌우"];
const windDirText = deg => deg == null ? "" :
  ["북", "북동", "동", "남동", "남", "남서", "서", "북서"][Math.round(deg / 45) % 8] + "풍";
const pmGrade = (v, cuts) => v == null ? "" : v <= cuts[0] ? "좋음" : v <= cuts[1] ? "보통" : v <= cuts[2] ? "나쁨" : "매우나쁨";
const dayLabel = d => {
  const today = new Date(); const key = x => `${x.getFullYear()}${String(x.getMonth()+1).padStart(2,"0")}${String(x.getDate()).padStart(2,"0")}`;
  const tom = new Date(today); tom.setDate(tom.getDate() + 1);
  if (d === key(today)) return "오늘";
  if (d === key(tom)) return "내일";
  return `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))} (${"일월화수목금토"[new Date(+d.slice(0,4), +d.slice(4,6)-1, +d.slice(6,8)).getDay()]})`;
};
function wxCondition(w) {
  if (w.code !== undefined && w.code !== null) {
    const c = w.code;
    if (c >= 95) return "storm";
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
    if (c >= 51) return "rain";
    if (c >= 45) return "fog";
    if (c >= 2) return "cloud";
    const h = new Date().getHours();
    return h >= 6 && h < 19 ? "sun" : "clear-night";
  }
  if (w.pty === 3 || w.pty === 2) return "snow";
  if (w.pty) return "rain";
  const sky = w.hours?.[0]?.sky;
  if (sky === 4 || sky === 3) return "cloud";
  const h = new Date().getHours();
  return h >= 6 && h < 19 ? "sun" : "clear-night";
}

async function renderWeather(forceFallback = false) {
  const body = $("#weatherBody");
  try {
    const [w, air] = await Promise.all([
      effectiveKey() && !forceFallback ? api.kmaWeather(effectiveKey()) : api.openMeteoWeather(),
      api.airQuality().catch(() => null),
    ]);
    $("#weatherSource").textContent = w.source;
    const [icon, desc] = w.code !== undefined && w.code !== null ? WMO(w.code)
      : (w.pty ? [PTY[w.pty]?.split(" ")[0] || "🌦", PTY[w.pty]?.split(" ")[1] || ""] : SKY[w.hours?.[0]?.sky] || ["🌡", ""]);
    latest.weather = { temp: w.temp, desc, feels: w.feels, tmn: w.tmn, tmx: w.tmx,
      humidity: w.humidity, wind: w.wind, pm10: air?.pm10 ?? null, pm25: air?.pm25 ?? null,
      hours: w.hours || [] };
    const upcoming = (w.hours || []).slice(0, 12);
    // 중복 제거: 현재값은 상단, 상세 셀은 서로 다른 지표만, 시간별/일별은 예보만
    const cells = [
      ["오늘 최저 / 최고", `${fmt(w.tmn, 0)}° / ${fmt(w.tmx, 0)}°`],
      ["습도", `${fmt(w.humidity, 0)}%`],
      ["바람", `${windDirText(w.windDir)} ${fmt(w.wind, 1)}m/s${w.gust != null ? ` (돌풍 ${fmt(w.gust, 1)})` : ""}`],
      ["강수(최근 1시간)", w.rain1h == null ? "—" : fmt(w.rain1h, 1) + "mm"],
    ];
    if (air && (air.pm10 != null || air.pm25 != null))
      cells.push(["미세먼지 PM10 / 초미세 PM2.5",
        `${fmt(air.pm10, 0)} ${pmGrade(air.pm10, [30, 80, 150])} / ${fmt(air.pm25, 0)} ${pmGrade(air.pm25, [15, 35, 75])} ㎍/㎥`]);
    if (w.uvMax != null) cells.push(["자외선지수 최고", fmt(w.uvMax, 1)]);
    if (w.pressure != null) cells.push(["기압", `${fmt(w.pressure, 0)}hPa`]);
    if (w.sunrise) cells.push(["일출 / 일몰", `${w.sunrise} / ${w.sunset}`]);
    body.innerHTML = `
      <div class="wx-now">
        <div class="wx-icon">${icon}</div>
        <div><div class="wx-temp">${fmt(w.temp, 1)}°</div>
        <div class="wx-desc">${esc(desc)}${w.feels != null ? ` · 체감 ${fmt(w.feels, 1)}°` : ""}</div></div>
      </div>
      <div class="wx-grid">${cells.map(([k, v]) =>
        `<div class="wx-cell"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</div>
      ${upcoming.length ? `<div class="wx-subhead">시간별 예보</div><div class="wx-hours">${upcoming.map(h => {
        const [hi] = h.code !== undefined && h.code !== null ? WMO(h.code)
          : (h.pty ? [PTY[h.pty]?.split(" ")[0] || "🌦"] : SKY[h.sky] || ["🌡"]);
        return `<div class="wx-hour"><div class="t">${h.time.slice(0, 2)}시</div><div class="i">${hi}</div>
          <div class="v">${fmt(h.tmp, 0)}°</div>
          <div class="p">${h.pop != null ? "💧" + fmt(h.pop, 0) + "%" : ""}</div>
          <div class="p dim">${h.reh != null ? "습도 " + fmt(h.reh, 0) + "%" : ""}</div></div>`;
      }).join("")}</div>` : ""}
      ${(w.daily || []).length ? `<div class="wx-subhead">일별 예보</div><div class="wx-daily">${w.daily.map(d => {
        const [di, dd] = d.code !== undefined && d.code !== null ? WMO(d.code)
          : (d.pty ? [PTY[d.pty]?.split(" ")[0] || "🌦", PTY[d.pty]?.split(" ")[1] || ""] : SKY[d.sky] || ["🌡", ""]);
        return `<div class="wx-day"><span class="d">${dayLabel(d.date)}</span><span class="i">${di}</span>
          <span class="desc">${esc(dd)}</span>
          <span class="range"><b class="lo">${fmt(d.tmn, 0)}°</b> / <b class="hi">${fmt(d.tmx, 0)}°</b></span>
          <span class="p">${d.popMax != null ? "💧" + fmt(d.popMax, 0) + "%" : ""}${d.precipSum != null && d.precipSum > 0 ? ` · ${fmt(d.precipSum, 1)}mm` : ""}</span></div>`;
      }).join("")}</div>` : ""}
      <p class="small-note">${esc(w.source)} · ${esc(w.baseTime || "")}${air ? ` · 대기질: ${esc(air.source)} ${esc(air.time)}` : ""}</p>`;
    stopFx?.();
    stopFx = startWeatherFx($("#wxFx"), wxCondition(w));
  } catch (e) {
    if (effectiveKey() && !forceFallback) {
      try {
        await renderWeather(true);
        $("#weatherSource").textContent = "기상청 실패 → Open-Meteo 폴백";
        body.insertAdjacentHTML("afterbegin",
          `<p class="error">기상청 조회 실패(${esc(e.message)}). 아래는 폴백 데이터입니다.</p>`);
        return;
      } catch { /* 아래 오류 표시 */ }
    }
    body.innerHTML = `<p class="error">날씨를 불러오지 못했습니다: ${esc(e.message)}</p>`;
  }
}

// ---------- 시장 ----------
const chgHtml = (change, rate) => {
  if (change == null) return `<span class="flat">—</span>`;
  const cls = change > 0 ? "up" : change < 0 ? "down" : "flat";
  const arrow = change > 0 ? "▲" : change < 0 ? "▼" : "―";
  return `<span class="${cls}">${arrow} ${fmt(Math.abs(change), 2)} (${change > 0 ? "+" : ""}${fmt(rate, 2)}%)</span>`;
};
const dateText = d => d && d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d || "";

async function renderKr() {
  const body = $("#krBody");
  if (!effectiveKey()) {
    body.innerHTML = `<p class="empty">인증키를 입력하면 코스피·코스닥과 관심 종목의 최근 종가(금융위원회 공공데이터, 일별 기준)가 표시됩니다.</p>
      <p class="small-note">실시간 호가는 공공데이터로 제공되지 않아 표시하지 않습니다.</p>`;
    return;
  }
  try {
    const m = await api.krMarket(effectiveKey(), state.stockCodes);
    latest.kr = [...m.indices, ...m.stocks];
    $("#krSource").textContent = m.source;
    const rows = [
      ...m.indices.map(i => ({ name: i.name, sub: `${dateText(i.date)} 종가`, ...i })),
      ...m.stocks.map(s => ({ name: s.name, sub: `${s.code} · ${dateText(s.date)} 종가`, ...s })),
    ];
    body.innerHTML = rows.map(r => `
      <div class="mkt-row"><div class="mkt-name">${esc(r.name)}<small>${esc(r.sub)}</small></div>
      <div class="mkt-val"><div class="mkt-price">${fmt(r.close, r.close < 10000 ? 2 : 0)}</div>
      <div class="mkt-chg">${chgHtml(r.change, r.changeRate)}</div></div></div>`).join("") +
      `<p class="small-note">${esc(m.source)}. 장중 실시간 가격이 아닙니다.</p>`;
  } catch (e) {
    body.innerHTML = `<p class="error">국내 시장 정보를 불러오지 못했습니다: ${esc(e.message)}</p>` +
      (e.code === "AUTH"
        ? `<p class="small-note">공공데이터포털에서 “금융위원회 주식시세정보/지수시세정보” 활용신청이 되어 있어야 합니다.</p>`
        : "");
  }
}

async function renderUs() {
  const body = $("#usBody");
  try {
    const m = await api.usMarket();
    latest.us = m.rows;
    $("#usSource").textContent = m.source;
    body.innerHTML = m.rows.map(r => `
      <div class="mkt-row"><div class="mkt-name">${esc(r.name)}<small>${esc(r.date)} 종가 (미국 현지)</small></div>
      <div class="mkt-val"><div class="mkt-price">${fmt(r.close, 2)}</div>
      <div class="mkt-chg">${chgHtml(r.change, r.changeRate)}</div></div></div>`).join("") +
      `<p class="small-note">${esc(m.source)}. 한국시간 아침에는 전날 미국장 마감값입니다.</p>`;
  } catch (e) {
    body.innerHTML = `<p class="error">미국시장 정보를 불러오지 못했습니다: ${esc(e.message)}</p>`;
  }
}


// ---------- 열차: 정부과천청사역 4호선 ----------
// 정부과천청사 앞뒤 2역 창: 평촌-인덕원-[정부과천청사]-과천-대공원
// 서울방향(불암산 방면) 진행 순서 그대로, 반대 방향은 역순.
const LINE4_WINDOW = ["평촌", "인덕원", "정부과천청사", "과천", "대공원"];
const trainPrev = { up: [], down: [] }; // 방향별 [{id, pct}] 열차 아이콘 이전 위치(열차번호 기준)
const STATION_ALIAS = { "서울대공원": "대공원", "정부과천청사역": "정부과천청사", "서울": "서울역" };
const cleanStation = name => {
  const c = String(name || "").replace(/\([^)]*\)/g, "").replace(/역$/, "").trim();
  return STATION_ALIAS[c] || c;
};
// 전체 노선 순서에서 현재 역의 상대 위치(창 밖이면 가장자리로 클램프 + 밖 표시)
const LINE4_FULL = ["오이도", "정왕", "신길온천", "안산", "초지", "고잔", "중앙", "한대앞", "상록수",
  "반월", "대야미", "수리산", "산본", "금정", "범계", "평촌", "인덕원", "정부과천청사", "과천",
  "대공원", "경마공원", "선바위", "남태령", "사당", "총신대입구", "동작", "이촌", "신용산", "삼각지",
  "숙대입구", "서울역", "회현", "명동", "충무로", "동대문역사문화공원", "동대문", "혜화", "한성대입구",
  "성신여대입구", "길음", "미아사거리", "미아", "수유", "쌍문", "창동", "노원", "상계", "불암산"];
function trainPctInWindow(stations, curName) {
  if (!curName) return null;
  const name = cleanStation(curName);
  const idx = stations.indexOf(name);
  if (idx >= 0) return { pct: idx / (stations.length - 1) * 100, outside: false };
  // 창 밖: 전체 순서로 어느 쪽인지 판단해 가장자리에 붙인다 (위치를 지어내지 않고 '창 밖' 표시)
  const fullIdx = LINE4_FULL.indexOf(name);
  const winFull = stations.map(x => LINE4_FULL.indexOf(x));
  if (fullIdx < 0 || winFull.some(i => i < 0)) return null;
  const before = fullIdx < Math.min(...winFull);
  // stations가 진행 순서이므로, 진행 방향 기준 앞/뒤를 pct로 환산
  const ascending = winFull[winFull.length - 1] > winFull[0];
  const atStart = ascending ? before : !before;
  return { pct: atStart ? 0 : 100, outside: true };
}
function trainTrackHtml(dirKey, dirLabel, destLabel, stations, trains) {
  // trains: [{pct, outside, label}] 실제 위치가 확인된 열차만. 비어 있으면 아이콘 없음.
  const n = stations.length;
  const icons = (trains || []).map((t, i) => {
    const prev = trainPrev[dirKey].find(p => p.id && p.id === t.id);
    const from = prev ? prev.pct : t.pct; // 새 열차는 애니메이션 없이 제자리 배치
    return `<div class="track-bus train-icon ${i > 0 ? "next-train" : ""} ${t.outside ? "outside" : ""}"
      data-pct="${t.pct}" style="left:${from}%" title="${esc(t.label || "")}">🚇${t.outside ? '<span class="outside-tag">창 밖</span>' : ""}</div>`;
  }).join("");
  trainPrev[dirKey] = (trains || []).map(t => ({ id: t.id, pct: t.pct }));
  return `<div class="train-dir ${dirKey === "up" ? "seoul-bound" : ""}">
    <div class="train-dir-head"><b>${esc(dirLabel)}</b><span>${esc(destLabel)}</span></div>
    <div class="bus-track train-track">
      <div class="track-line"></div>
      ${stations.map((name, i) => `<div class="track-node ${name === "정부과천청사" ? "target" : ""}"
        style="left:${i / (n - 1) * 100}%" title="${esc(name)}역"></div>
        <div class="track-stname ${name === "정부과천청사" ? "target" : ""}"
        style="left:${i / (n - 1) * 100}%">${esc(name)}</div>`).join("")}
      ${icons}
    </div></div>`;
}
function ghostTrainHtml() {
  // 실시간 키가 없을 때의 장식 애니메이션. 실제 열차 위치가 아님을 명시한다.
  return `<div class="ghost-train" aria-hidden="true">🚇</div>`;
}
async function renderTrain() {
  const body = $("#trainBody");
  const northbound = LINE4_WINDOW;                    // 불암산 방면(서울)
  const southbound = [...LINE4_WINDOW].reverse();     // 오이도 방면
  if (!effectiveSeoulKey()) {
    latest.train = null;
    latest.trainState = "no-key";
    body.innerHTML = `
      <div class="train-stage">${ghostTrainHtml()}
      ${trainTrackHtml("up", "불암산 방면 · 서울 방향", "인덕원 → 정부과천청사 → 과천 → 대공원", northbound, [])}
      ${trainTrackHtml("down", "오이도 방면", "과천 → 정부과천청사 → 인덕원 → 평촌", southbound, [])}</div>
      <p class="error">실시간 도착시간은 서울 열린데이터광장 인증키가 필요합니다. 설정에서 입력하세요. 가짜 시간은 표시하지 않습니다. 흐린 열차는 장식 애니메이션으로 실제 위치가 아닙니다.</p>`;
    return;
  }
  try {
    const { items, source } = await api.subwayArrivals(effectiveSeoulKey());
    $("#trainSource").textContent = source;
    const up = items.filter(a => a.updnLine.includes("상행"));
    const down = items.filter(a => a.updnLine.includes("하행"));
    latest.train = { up: up[0] || null, down: down[0] || null };
    latest.trainState = "ok";
    if (up[0]) watchItems.push({ id: `train:up:${up[0].btrainNo || up[0].destName}`, label: "4호선 불암산 방면 열차",
      predictMin: up[0].barvlDt != null ? up[0].barvlDt / 60 : null, routeName: "4호선" });
    if (down[0]) watchItems.push({ id: `train:down:${down[0].btrainNo || down[0].destName}`, label: "4호선 오이도 방면 열차",
      predictMin: down[0].barvlDt != null ? down[0].barvlDt / 60 : null, routeName: "4호선" });
    const block = (dirKey, label, dest, stations, list) => {
      const trains = list.slice(0, 2).map(a => {
        const pos = trainPctInWindow(stations, a.arvlMsg3);
        return pos ? { ...pos, id: a.btrainNo || a.destName, label: `${a.destName}행 · 현재 ${a.arvlMsg3}` } : null;
      }).filter(Boolean);
      return trainTrackHtml(dirKey, label, dest, stations, trains) +
        (list.length ? list.slice(0, 2).map((a, rank) => `
          <div class="arrival ${rank === 0 ? "rank-first" : ""}"><span class="arr-rank">${rank + 1}</span>
            <div class="arr-route train-no">4호선<small>${esc(a.destName)}행</small></div>
            <div class="arr-main"><div class="arr-eta">${esc(a.arvlMsg2 || (a.barvlDt != null ? Math.ceil(a.barvlDt / 60) + "분 후" : "정보 없음"))}</div>
            <div class="arr-sub">${a.arvlMsg3 ? `현재 ${esc(a.arvlMsg3)}` : ""} ${esc(a.trainLineNm)}</div></div></div>`).join("")
          : `<p class="empty">도착 예정 정보가 없습니다.</p>`);
    };
    body.innerHTML =
      block("up", "불암산 방면 · 서울 방향", "인덕원 → 정부과천청사 → 과천 → 대공원", northbound, up) +
      block("down", "오이도 방면", "과천 → 정부과천청사 → 인덕원 → 평촌", southbound, down) +
      `<p class="small-note">${esc(source)} · 정부과천청사 앞뒤 2역 표시 · 열차 아이콘은 현재 위치 역 기준(창 밖이면 가장자리에 표시)</p>`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      body.querySelectorAll(".train-icon").forEach(el => { el.style.left = el.dataset.pct + "%"; });
    }));
  } catch (e) {
    latest.train = null;
    // INFO-200(미제공 역)은 일시적 실패가 아니므로 상태와 문구를 구분한다.
    const unsupported = e.code === "SEOUL_NO_DATA";
    latest.trainState = unsupported ? "unsupported" : "error";
    $("#trainSource").textContent = "서울 열린데이터광장 지하철 실시간 도착정보";
    body.innerHTML = `
      ${trainTrackHtml("up", "불암산 방면 · 서울 방향", "인덕원 → 정부과천청사 → 과천 → 대공원", northbound, [])}
      ${trainTrackHtml("down", "오이도 방면", "과천 → 정부과천청사 → 인덕원 → 평촌", southbound, [])}
      <p class="error">${unsupported ? esc(e.message) : `열차 정보를 불러오지 못했습니다: ${esc(e.message)}`}</p>`;
  }
}

// ---------- 실시간 위치 지도 ----------
const STATION_COORD = [37.4247, 126.9897]; // 정부과천청사역
function divIcon(html, cls) {
  return L.divIcon({ className: "live-icon " + cls, html, iconSize: [38, 38], iconAnchor: [19, 19] });
}
// 지도 카드는 항상 1개만 유지한다. 어떤 경로로든 중복 삽입되면 첫 카드만 남기고 제거.
function dedupeLiveMapCards() {
  const cards = document.querySelectorAll("#liveMapCard");
  cards.forEach((card, i) => { if (i > 0) card.remove(); });
  const maps = document.querySelectorAll("#liveMap");
  maps.forEach((el, i) => { if (i > 0) el.remove(); });
}
function updateLiveMap() {
  dedupeLiveMapCards();
  const note = $("#liveMapNote");
  if (typeof L === "undefined") {
    note.textContent = "지도 라이브러리(CDN)를 불러오지 못했습니다. 네트워크를 확인하세요. 버스 트랙·리스트는 정상 동작합니다.";
    return;
  }
  if (!liveMap) {
    const container = document.getElementById("liveMap");
    if (container && container._leaflet_id) container._leaflet_id = undefined; // 재초기화 충돌 방지
    liveMap = L.map("liveMap", { scrollWheelZoom: false }).setView(STATION_COORD, 14);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors", maxZoom: 19,
    }).addTo(liveMap);
    setTimeout(() => liveMap.invalidateSize(), 100);
  }
  const wanted = new Map();
  wanted.set("station", { latlng: STATION_COORD, html: "🚇", cls: "station",
    popup: "<b>정부과천청사역</b><br>4호선" });
  for (const stop of state.stops) {
    if (Number.isFinite(stop.x) && Number.isFinite(stop.y)) {
      wanted.set("stop:" + stop.id, { latlng: [stop.y, stop.x], html: "🚏", cls: "stop",
        popup: `<b>${esc(stop.stationName)}</b><br>정류장번호 ${esc(stop.mobileNo || "—")}` });
    }
  }
  if (latest.heroBus) {
    const hb = latest.heroBus;
    const arrow = hb.gps && hb.heading != null
      ? `<span class="bus-dir" style="transform:translate(-50%,-50%) rotate(${hb.heading}deg)">➤</span>` : "";
    wanted.set("heroBus", { latlng: [hb.lat, hb.lng], html: `🚌${arrow}`, cls: "bus",
      popup: `<b>${esc(hb.label)}</b><br>${hb.gps
        ? "초정밀버스 실시간 GPS 좌표" : "노선 위 정류장 좌표 기준 (GPS 미수신)"}` });
  }
  for (const [id, m] of [...liveMarkers]) {
    if (!wanted.has(id)) { m.remove(); liveMarkers.delete(id); }
  }
  for (const [id, w] of wanted) {
    const existing = liveMarkers.get(id);
    if (existing) {
      animateMarker(existing, w.latlng);
      existing.setIcon(divIcon(w.html, w.cls)); // 방향각 화살표 갱신
      existing.setPopupContent(w.popup);
    } else {
      const mk = L.marker(w.latlng, { icon: divIcon(w.html, w.cls) }).addTo(liveMap).bindPopup(w.popup);
      liveMarkers.set(id, mk);
    }
  }
  const busNote = latest.heroBus
    ? `대표 버스 마커: ${latest.heroBus.label} (${latest.heroBus.gps
        ? "초정밀버스 실제 GPS 좌표, 화살표는 진행 방향" : "노선 위 정류장 좌표 기준"}, 갱신 시 이동)`
    : "대표 버스 좌표는 인증키 입력 후 노선 데이터에서 표시됩니다. 좌표 없는 항목은 지도에 지어내지 않습니다.";
  note.textContent = busNote;
}

// ---------- 음성 설명 ----------
function briefingText() {
  // 범위: 대표 버스 + 4호선 서울방향 + 날씨(등교·출근/하교 강수)만. 주식은 읽지 않는다.
  return buildBriefing(latest, new Date());
}
function speakBriefing() {
  if (!speechSupported()) { toast("이 브라우저는 음성 읽기를 지원하지 않습니다"); return; }
  speak(briefingText(), { interrupt: true });
}

// ---------- 새로고침 정책 ----------
async function doRefresh(manual = false) {
  $("#keyBanner").classList.toggle("hidden", !!effectiveKey());
  watchItems = [];
  await Promise.allSettled([renderHero(), renderStops(), renderWeather(), renderKr(), renderUs(), renderTrain()]);
  updateLiveMap();
  // 음성 도착 알림: 출근시간 + 워칭 교통편만, 같은 버스/임계값 중복 방지
  const routes = new Set((state.voiceRoutes || []).map(r => String(r).trim()).filter(Boolean));
  const targets = watchItems.filter(it => routes.has(it.routeName));
  announcer.check(targets, state.voiceLeadMin || 20,
    !!state.voiceEnabled && isCommuteTime(state));
  if (state.voiceAutoBrief && speechSupported()) speak(briefingText());
  lastRefreshAt = new Date();
  scheduleNext();
  tickClock();
  if (manual) toast("새로고침 완료");
}
let refreshInFlight = null, refreshPending = false;
function refreshAll(manual = false, force = false) {
  if (refreshInFlight) { refreshPending ||= force; return refreshInFlight; }
  clearTimeout(timer);
  $("#refreshBtn").classList.add("busy");
  refreshInFlight = doRefresh(manual)
    .catch(e => { console.error(e); scheduleNext(); })
    .finally(() => {
      refreshInFlight = null;
      $("#refreshBtn").classList.remove("busy");
      if (refreshPending) { refreshPending = false; refreshAll(); }
    });
  return refreshInFlight;
}
function scheduleNext() {
  clearTimeout(timer);
  const sec = isCommuteTime(state) ? state.refreshCommuteSec : state.refreshNormalSec;
  nextRefreshAt = new Date(Date.now() + sec * 1000);
  timer = setTimeout(() => {
    // 숨은 탭은 호출 중지(한도 절약). 단 출근시간 음성 알림은 유지.
    if (document.hidden && !(state.voiceEnabled && isCommuteTime(state))) return scheduleNext();
    refreshAll();
  }, sec * 1000);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && lastRefreshAt && Date.now() - lastRefreshAt > 60000) refreshAll();
});
window.addEventListener("online", () => refreshAll());

// ---------- 추가 모달: 검색 ----------
function openModal(id) { $("#" + id).classList.remove("hidden"); }
function closeModal(id) { $("#" + id).classList.add("hidden"); }
document.querySelectorAll("[data-close]").forEach(b =>
  b.addEventListener("click", () => closeModal(b.dataset.close)));
document.querySelectorAll(".modal").forEach(m =>
  m.addEventListener("click", e => { if (e.target === m) m.classList.add("hidden"); }));
document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === t));
  $("#tab-search").classList.toggle("hidden", t.dataset.tab !== "search");
  $("#tab-map").classList.toggle("hidden", t.dataset.tab !== "map");
  if (t.dataset.tab === "map") initMap();
}));

function addStop(stop) {
  if (state.stops.some(s => s.stationId && s.stationId === stop.stationId)) {
    toast("이미 추가된 정류장입니다"); return;
  }
  state.stops.push({ id: "s" + Date.now(), pinned: false, routeFilter: "", note: "", ...stop });
  save(state);
  toast(`추가됨: ${stop.stationName}`);
  renderStops();
}

async function doSearch() {
  const kw = $("#searchInput").value.trim();
  const type = $("#searchType").value;
  const box = $("#searchResults");
  if (!kw) { toast("검색어를 입력하세요"); return; }
  if (!effectiveKey()) { box.innerHTML = `<p class="error">검색에는 공공데이터 인증키가 필요합니다. 설정에서 먼저 입력하세요.</p>`; return; }
  box.innerHTML = `<p class="empty">검색 중…</p>`;
  try {
    if (type === "station") {
      const list = await api.searchStations(effectiveKey(), kw);
      box.innerHTML = list.length ? list.slice(0, 20).map((s, i) => `
        <div class="result"><div><div class="r-name">${esc(s.stationName)}</div>
        <div class="r-meta">정류장번호 ${esc(s.mobileNo || "—")} · ${esc(s.regionName)}</div></div>
        <button class="btn small primary" data-add="${i}" type="button">추가</button></div>`).join("")
        : `<p class="empty">검색 결과가 없습니다.</p>`;
      box.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => {
        const s = list[Number(b.dataset.add)];
        addStop({ stationName: s.stationName, mobileNo: s.mobileNo, stationId: s.stationId, x: s.x, y: s.y });
      }));
    } else {
      const list = await api.searchRoutes(effectiveKey(), kw);
      box.innerHTML = list.length ? list.slice(0, 20).map((r, i) => `
        <div class="result"><div><div class="r-name">${esc(r.routeName)}번 <small>${esc(r.routeTypeName)}</small></div>
        <div class="r-meta">${esc(r.startStationName)} ↔ ${esc(r.endStationName)} · ${esc(r.regionName)}</div></div>
        <button class="btn small primary" data-route="${i}" type="button">정류장 골라 추가</button></div>`).join("")
        : `<p class="empty">검색 결과가 없습니다.</p>`;
      box.querySelectorAll("[data-route]").forEach(b => b.addEventListener("click", async () => {
        const r = list[Number(b.dataset.route)];
        box.innerHTML = `<p class="empty">${esc(r.routeName)}번 경유 정류장 불러오는 중…</p>`;
        try {
          const seq = await api.routeStations(effectiveKey(), r.routeId);
          box.innerHTML = `<p class="hint">${esc(r.routeName)}번 경유 정류장 — 추가할 정류장을 고르세요. 추가하면 이 노선만 필터링해 보여줍니다.</p>` +
            seq.map((s, i) => `
            <div class="result"><div><div class="r-name">${s.stationSeq}. ${esc(s.stationName)}</div>
            <div class="r-meta">정류장번호 ${esc(s.mobileNo || "—")}</div></div>
            <button class="btn small primary" data-seq="${i}" type="button">추가</button></div>`).join("");
          box.querySelectorAll("[data-seq]").forEach(bb => bb.addEventListener("click", () => {
            const s = seq[Number(bb.dataset.seq)];
            addStop({ stationName: s.stationName, mobileNo: s.mobileNo, stationId: s.stationId,
                      routeFilter: r.routeName, note: `${r.routeName}번 전용 보기` });
          }));
        } catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
      }));
    }
  } catch (e) {
    box.innerHTML = `<p class="error">검색 실패: ${esc(e.message)}</p>`;
  }
}
$("#searchBtn").addEventListener("click", doSearch);
$("#searchInput").addEventListener("keydown", e => { if (e.key === "Enter") doSearch(); });
$("#addStopBtn").addEventListener("click", () => openModal("addModal"));

// ---------- 추가 모달: 지도 ----------
function initMap() {
  if (map || typeof L === "undefined") {
    if (typeof L === "undefined") $("#mapResults").innerHTML = `<p class="error">지도 라이브러리를 불러오지 못했습니다 (네트워크 확인).</p>`;
    if (map) setTimeout(() => map.invalidateSize(), 100);
    return;
  }
  map = L.map("map").setView([37.4292, 126.9876], 15); // 정부과천청사역 부근
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap contributors", maxZoom: 19,
  }).addTo(map);
  setTimeout(() => map.invalidateSize(), 100);
}
$("#mapHereBtn").addEventListener("click", () => {
  if (!navigator.geolocation) { toast("위치 기능을 사용할 수 없습니다"); return; }
  navigator.geolocation.getCurrentPosition(
    p => { initMap(); map?.setView([p.coords.latitude, p.coords.longitude], 16); },
    () => toast("위치 권한이 필요합니다"));
});
$("#mapSearchBtn").addEventListener("click", async () => {
  const box = $("#mapResults");
  if (!effectiveKey()) { box.innerHTML = `<p class="error">주변 정류장 조회에는 인증키가 필요합니다.</p>`; return; }
  if (!map) { initMap(); return; }
  const c = map.getCenter();
  box.innerHTML = `<p class="empty">주변 정류장 찾는 중…</p>`;
  try {
    const list = await api.stationsAround(effectiveKey(), c.lng, c.lat);
    mapMarkers.forEach(m => m.remove()); mapMarkers = [];
    list.forEach(s => {
      if (Number.isFinite(s.y) && Number.isFinite(s.x)) {
        const mk = L.marker([s.y, s.x]).addTo(map)
          .bindPopup(`<b>${esc(s.stationName)}</b><br>정류장번호 ${esc(s.mobileNo || "—")}`);
        mapMarkers.push(mk);
      }
    });
    box.innerHTML = list.length ? list.slice(0, 20).map((s, i) => `
      <div class="result"><div><div class="r-name">${esc(s.stationName)}</div>
      <div class="r-meta">정류장번호 ${esc(s.mobileNo || "—")} · ${esc(s.regionName)}</div></div>
      <button class="btn small primary" data-mapadd="${i}" type="button">추가</button></div>`).join("")
      : `<p class="empty">주변에 정류장이 없습니다. 지도를 옮겨 다시 시도하세요.</p>`;
    box.querySelectorAll("[data-mapadd]").forEach(b => b.addEventListener("click", () => {
      const s = list[Number(b.dataset.mapadd)];
      addStop({ stationName: s.stationName, mobileNo: s.mobileNo, stationId: s.stationId, x: s.x, y: s.y });
    }));
  } catch (e) {
    box.innerHTML = `<p class="error">주변 정류장 조회 실패: ${esc(e.message)}</p>`;
  }
});

// ---------- 설정 ----------
function fillSettings() {
  $("#apiKeyInput").value = state.apiKey;
  $("#seoulKeyInput").value = state.seoulKey || "";
  $("#voiceEnabled").checked = !!state.voiceEnabled;
  $("#voiceLeadMin").value = state.voiceLeadMin ?? 20;
  $("#voiceRoutes").value = (state.voiceRoutes || []).join(",");
  $("#voiceAutoBrief").checked = !!state.voiceAutoBrief;
  $("#commuteStart").value = state.commuteStart;
  $("#commuteEnd").value = state.commuteEnd;
  $("#commuteDays").value = state.commuteDays;
  $("#refreshCommute").value = state.refreshCommuteSec;
  $("#refreshNormal").value = state.refreshNormalSec;
  $("#stockCodes").value = state.stockCodes.join(",");
}
$("#settingsBtn").addEventListener("click", () => { fillSettings(); openModal("settingsModal"); });
$("#keyBannerBtn").addEventListener("click", () => { fillSettings(); openModal("settingsModal"); });
$("#settingsSave").addEventListener("click", () => {
  state.apiKey = $("#apiKeyInput").value.trim();
  state.seoulKey = $("#seoulKeyInput").value.trim();
  state.voiceEnabled = $("#voiceEnabled").checked;
  state.voiceLeadMin = Math.min(60, Math.max(2, Number($("#voiceLeadMin").value) || 20));
  state.voiceRoutes = $("#voiceRoutes").value.split(/[,\s]+/).map(x => x.trim()).filter(Boolean);
  state.voiceAutoBrief = $("#voiceAutoBrief").checked;
  announcer.reset();
  state.commuteStart = $("#commuteStart").value || "06:30";
  state.commuteEnd = $("#commuteEnd").value || "09:30";
  state.commuteDays = $("#commuteDays").value;
  state.refreshCommuteSec = Math.max(30, Number($("#refreshCommute").value) || 60);
  state.refreshNormalSec = Math.max(60, Number($("#refreshNormal").value) || 300);
  state.stockCodes = $("#stockCodes").value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
  save(state);
  closeModal("settingsModal");
  toast("설정 저장됨");
  refreshAll(false, true);
});
$("#settingsReset").addEventListener("click", () => {
  if (!confirm("모든 설정과 추가한 정류장을 기본값으로 되돌릴까요?")) return;
  state = reset();
  fillSettings();
  closeModal("settingsModal");
  refreshAll(false, true);
});

// ---------- 상단 버튼 ----------
$("#refreshBtn").addEventListener("click", () => refreshAll(true));
$("#speakBtn").addEventListener("click", speakBriefing);
$("#voiceTestBtn").addEventListener("click", () => {
  if (!speechSupported()) { toast("이 브라우저는 음성 읽기를 지원하지 않습니다"); return; }
  testVoice(); toast("음성 활성화됨");
});
$("#voiceStopBtn").addEventListener("click", stopSpeaking);
$("#fullscreenBtn").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast("전체화면을 사용할 수 없습니다"));
});
const wakeBtn = $("#wakeBtn");
let wantWake = false;
async function acquireWake() {
  const lock = await navigator.wakeLock.request("screen");
  wakeLock = lock;
  wakeBtn.classList.add("on");
  lock.addEventListener("release", () => {
    if (wakeLock === lock) { wakeLock = null; wakeBtn.classList.remove("on"); }
  });
}
wakeBtn.addEventListener("click", async () => {
  try {
    if (wantWake) { wantWake = false; await wakeLock?.release(); toast("화면유지 해제"); }
    else { await acquireWake(); wantWake = true; toast("화면 꺼짐 방지 켜짐 (항시 모니터링용)"); }
  } catch { wantWake = false; toast("이 기기/브라우저는 화면유지를 지원하지 않습니다"); }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && wantWake && !wakeLock) acquireWake().catch(() => {});
});

// ---------- 시작 ----------
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* 오프라인 캐시 없이 동작 */ });
}
tickClock();
refreshAll();
