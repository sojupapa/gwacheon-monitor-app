// 4호선 정부과천청사역.
// 1순위 실시간: 중계 서버(국내 IP) → 서울 API. 2순위: TAGO 시간표(실시간 아님을 표시).
// 서울 API 서버는 해외 IP에서 접속되지 않아(2026-12-29 확인) 공개 CORS 프록시는 쓰지 않는다.
import { ApiError, diskCache, encKey, getJson, note, num, portalItems } from "../net.js";
import { kst, parseKst, ymd } from "../kst.js";

export const HOME = "정부과천청사";
// 서울 쪽(북) → 오이도 쪽(남) 순서
export const LINE4 = ["진접", "오남", "별내별가람", "불암산", "상계", "노원", "창동", "쌍문", "수유", "미아", "미아사거리", "길음",
  "성신여대입구", "한성대입구", "혜화", "동대문", "동대문역사문화공원", "충무로", "명동", "회현", "서울역", "숙대입구", "삼각지",
  "신용산", "이촌", "동작", "총신대입구", "사당", "남태령", "선바위", "경마공원", "대공원", "과천", HOME, "인덕원", "평촌",
  "범계", "금정", "산본", "수리산", "대야미", "반월", "상록수", "한대앞", "중앙", "고잔", "초지", "안산", "신길온천", "정왕", "오이도"];
export const WINDOW = ["평촌", "인덕원", HOME, "과천", "대공원"]; // 화면 왼쪽 → 오른쪽(서울)
const ALIAS = { 당고개: "불암산", 서울: "서울역", 이수: "총신대입구", 능길: "신길온천" };
const HOME_IDX = LINE4.indexOf(HOME);

export function stationIndex(name) {
  let n = String(name || "").replace(/\(.*?\)/g, "").trim();
  if (n !== "서울역") n = n.replace(/역$/, "");
  return LINE4.indexOf(ALIAS[n] || n);
}
// 종착역으로 방향을 판정한다. up = 서울(불암산) 방면, down = 오이도 방면
export function directionByDest(dest) {
  const i = stationIndex(dest);
  return i < 0 || i === HOME_IDX ? null : i < HOME_IDX ? "up" : "down";
}
// 해당 방향 열차가 청사역까지 몇 역 남았는지. 이미 지났으면 음수.
export function stationsAway(name, dir) {
  const i = stationIndex(name);
  if (i < 0) return null;
  return dir === "up" ? i - HOME_IDX : HOME_IDX - i;
}

const NO_DATA_TEXT = "서울시 실시간 정보에 이 역 데이터가 없습니다 (INFO-200: 미제공 구간이거나 운행 시간 외).";
const REAL = "서울 지하철 실시간";
function seoulCode(json) {
  const e = json?.errorMessage || json || {};
  return { code: e.code || "", message: e.message || "" };
}
function seconds(a, now) {
  let sec = num(a.barvlDt);
  if (sec == null) return null;
  // 0은 "정보 없음"일 수 있어 진입·도착이 확인될 때만 인정한다.
  if (sec === 0) return ["0", "1"].includes(String(a.arvlCd)) ? 0 : null;
  const recv = parseKst(a.recptnDt);
  if (recv) {
    const gone = (now - recv) / 1000;
    if (gone > 600) return null; // 10분 넘은 정보는 시간으로 쓰지 않는다
    if (gone > 0) sec = Math.max(0, sec - gone);
  }
  return sec;
}
export function parseArrivals(json, now = Date.now()) {
  const { code, message } = seoulCode(json);
  if (code === "INFO-200") throw new ApiError(NO_DATA_TEXT, "NO_DATA");
  if (code && code !== "INFO-000") throw new ApiError(`${REAL}: ${message || "오류"} (${code})`, "SEOUL");
  if (!Array.isArray(json?.realtimeArrivalList)) throw new ApiError(`${REAL}: 응답 형식이 올바르지 않습니다.`, "PARSE");
  const out = { up: [], down: [] };
  for (const a of json.realtimeArrivalList) {
    if (String(a.subwayId) !== "1004") continue;
    const stated = /상행|내선/.test(a.updnLine) ? "up" : /하행|외선/.test(a.updnLine) ? "down" : null;
    const dest = String(a.bstatnNm || "").trim();
    const byDest = directionByDest(dest);
    if (stated && byDest && stated !== byDest) continue; // 방향이 어긋나는 행은 버린다
    const dir = byDest || stated;
    if (!dir) continue;
    const sec = seconds(a, now);
    out[dir].push({
      id: String(a.btrainNo || ""), dest, min: sec == null ? null : Math.floor(sec / 60),
      at: stationIndex(a.arvlMsg3) >= 0 ? a.arvlMsg3 : "", message: a.arvlMsg2 || "",
      away: stationsAway(a.arvlMsg3, dir), received: parseKst(a.recptnDt),
      // 이 역에 들어오는 중이거나 도착한 상태 (0 진입, 1 도착, 2 출발)
      here: { 0: "진입 중", 1: "도착", 2: "출발" }[String(a.arvlCd)] || "",
    });
  }
  const all = [...out.up, ...out.down].map(t => +(t.received || 0));
  out.received = all.some(Boolean) ? new Date(Math.max(...all)) : null;
  const rank = t => t.min ?? (t.away != null ? t.away * 2.5 : 999); // 정렬용일 뿐 화면에는 쓰지 않는다
  for (const d of ["up", "down"]) out[d] = out[d].sort((x, y) => rank(x) - rank(y)).slice(0, 2);
  return out;
}

let directRetryAt = 0, noDataUntil = 0;
export const resetSubway = () => { directRetryAt = 0; noDataUntil = 0; };
export async function realtime({ relayUrl, seoulKey }) {
  if (Date.now() < noDataUntil) throw new ApiError(NO_DATA_TEXT, "NO_DATA");
  const path = `/json/realtimeStationArrival/0/30/${encodeURIComponent(HOME)}`;
  let json;
  if (relayUrl) {
    json = await getJson(`${relayUrl.replace(/\/+$/, "")}/subway/arrivals`, { label: "4호선 중계 서버", timeoutMs: 9000 });
    if (json?.code === "RELAY-ERROR") throw new ApiError(`4호선 중계 서버: ${json.message}`, "RELAY");
  } else {
    if (!seoulKey) throw new ApiError("실시간 연결이 아직 없습니다.", "NO_RELAY");
    if (Date.now() < directRetryAt) throw new ApiError("서울 API에 직접 연결되지 않습니다. 중계 서버가 필요합니다.", "NO_RELAY");
    try {
      json = await getJson(`https://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(seoulKey.trim())}${path}`, { label: REAL, timeoutMs: 6000 });
    } catch (e) {
      directRetryAt = Date.now() + 1800000; // 직접 연결은 30분에 한 번만 다시 시도
      throw new ApiError("서울 API에 직접 연결되지 않습니다. 중계 서버가 필요합니다.", "NO_RELAY");
    }
  }
  try { return { ...parseArrivals(json), source: `서울 열린데이터광장 실시간${relayUrl ? " (중계 서버)" : ""}`, at: new Date() }; }
  catch (e) {
    // 심야에도 오는 코드라 길게 막지 않는다.
    if (e.code === "NO_DATA") { noDataUntil = Date.now() + 900000; note(REAL, "INFO-200: 데이터 없음 (15분 뒤 재확인)"); }
    throw e;
  }
}

// ---- TAGO 시간표 ----
// 포털 표기 주소가 바뀐 이력이 있어 새 주소부터 차례로 시도하고, 성공한 주소만 쓴다.
const TAGO = [
  ["https://apis.data.go.kr/1613000/SubwayInfo", "GetKwrdFndSubwaySttnList", "GetSubwaySttnAcctoSchdulList"],
  ["https://apis.data.go.kr/1613000/SubwayInfoService", "getKwrdFndSubwaySttnList", "getSubwaySttnAcctoSchdulList"],
];
const TT = "TAGO 지하철 시간표";
const q = (key, o) => `serviceKey=${encKey(key)}&_type=json&pageNo=1&numOfRows=500&${new URLSearchParams(o)}`;
export function parseTimetable(rows, dir) {
  const list = [];
  for (const r of rows) {
    const t = String(r.depTime ?? "").padStart(6, "0");
    if (!/^\d{6}$/.test(t) || t === "000000" && !r.endSubwayStationNm) continue;
    const dest = String(r.endSubwayStationNm || "").trim();
    list.push({ t, dest, dir: directionByDest(dest) });
  }
  const known = list.filter(x => x.dir);
  if (known.length && known.filter(x => x.dir === dir).length < known.length / 2)
    throw new ApiError(`${TT}: 방향 표기가 예상과 달라 표시하지 않습니다.`, "DIRECTION");
  return list.filter(x => !x.dir || x.dir === dir).map(({ t, dest }) => ({ t, dest }));
}
async function fetchTimetable(key, day) {
  let lastError;
  for (const [base, findOp, listOp] of TAGO) {
    try {
      const found = portalItems(await getJson(`${base}/${findOp}?${q(key, { subwayStationName: HOME })}`, { label: TT }), TT)
        .filter(s => String(s.subwayStationName || "").includes(HOME) && (!s.subwayRouteName || String(s.subwayRouteName).includes("4")));
      if (!found.length) throw new ApiError(`${TT}: ${HOME}역을 찾지 못했습니다.`, "NO_STATION");
      const id = found[0].subwayStationId;
      const get = async (code, dir) => parseTimetable(portalItems(await getJson(
        `${base}/${listOp}?${q(key, { subwayStationId: id, dailyTypeCode: day, upDownTypeCode: code })}`, { label: TT }), TT), dir);
      const [up, down] = await Promise.all([get("U", "up"), get("D", "down")]);
      if (!up.length || !down.length) throw new ApiError(`${TT}: 시간표가 비어 있습니다.`, "EMPTY");
      return { up, down };
    } catch (e) {
      lastError = e;
      if (e.code === "LIMIT" || e.code === "DIRECTION" || e.code === "TIMEOUT") break;
    }
  }
  throw lastError;
}

const FIXED = new Set(["0101", "0301", "0501", "0505", "0606", "0717", "0815", "1003", "1009", "1225"]);
async function holidays(key, year) {
  const ck = `holidays:${year}`;
  const hit = diskCache.get(ck, 30 * 86400000);
  if (hit) return hit;
  const json = await getJson(`https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?serviceKey=${encKey(key)}&_type=json&numOfRows=100&solYear=${year}`, { label: "공휴일(특일정보)" });
  const list = portalItems(json, "공휴일(특일정보)").filter(x => x.isHoliday === "Y").map(x => String(x.locdate));
  if (list.length) diskCache.set(ck, list);
  return list;
}
// 새벽 3시 전 열차는 전날 운행으로 본다.
const service = now => new Date(now.getTime() - 3 * 3600000);
const secOf = (h, m, s) => (h < 3 ? h + 24 : h) * 3600 + m * 60 + s;
export function dayType(now, holidayList) {
  const s = service(now), k = kst(s), d = ymd(s);
  if (k.dow === 0 || FIXED.has(d.slice(4)) || holidayList?.includes(d)) return "03";
  return k.dow === 6 ? "02" : "01";
}
export const DAY_NAME = { "01": "평일", "02": "토요일", "03": "일요일·공휴일" };
export function nextTrains(list, now = new Date(), count = 2) {
  const k = kst(now), cur = secOf(k.h, k.mi, k.s);
  return list.map(x => ({ ...x, sec: secOf(+x.t.slice(0, 2), +x.t.slice(2, 4), +x.t.slice(4, 6)) }))
    .filter(x => x.sec >= cur).sort((a, b) => a.sec - b.sec).slice(0, count)
    .map(x => ({ id: `t${x.t}`, dest: x.dest, clock: `${x.t.slice(0, 2)}:${x.t.slice(2, 4)}`, min: Math.floor((x.sec - cur) / 60) }));
}
let ttRetryAt = 0, ttError = null, holidayRetryAt = 0;
export const resetTimetable = () => { ttRetryAt = 0; holidayRetryAt = 0; };
export async function timetable(key, now = new Date()) {
  if (!key) throw new ApiError("공공데이터 인증키가 없습니다.", "NO_KEY");
  let known = true, hol = null;
  if (Date.now() >= holidayRetryAt) {
    try { hol = await holidays(key, kst(service(now)).y); } catch { holidayRetryAt = Date.now() + 6 * 3600000; }
  }
  if (!hol?.length) known = false;
  const day = dayType(now, hol), ck = `line4:${day}`;
  let table = diskCache.get(ck, 7 * 86400000);
  if (!table) {
    if (Date.now() < ttRetryAt) throw ttError;
    try { table = await fetchTimetable(key, day); diskCache.set(ck, table); }
    catch (e) {
      ttError = ["AUTH", "HTTP"].includes(e.code)
        ? new ApiError("시간표를 보려면 data.go.kr에서 ‘국토교통부(TAGO) 지하철정보’ 활용신청이 필요합니다.", "NEED_APPLY") : e;
      ttRetryAt = Date.now() + 1800000;
      throw ttError;
    }
  }
  return { table, dayName: DAY_NAME[day], holidayKnown: known, source: "국토교통부 TAGO 시간표" };
}
