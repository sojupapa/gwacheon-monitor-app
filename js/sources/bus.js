// 경기도 버스정보(GBIS v2)와 초정밀버스 GPS
import { ApiError, diskCache, encKey, getJson, note, num, portalItems, requireKey } from "../net.js";
import { parseKst } from "../kst.js";

const GBIS = "https://apis.data.go.kr/6410000";
const L = { arrival: "경기도 버스도착정보", location: "경기도 버스위치정보", route: "경기도 버스노선", station: "경기도 정류소", gps: "초정밀버스 GPS" };

export function gbisItems(json, label = "경기도 버스") {
  const h = json?.response?.msgHeader;
  if (h && Number(h.resultCode) === 4) return []; // 결과 없음
  if (h && Number(h.resultCode) !== 0)
    throw new ApiError(`${label}: ${h.resultMessage || "오류"} (코드 ${h.resultCode})`, "GBIS");
  const body = json?.response?.msgBody;
  if (!body) return [];
  const values = Object.values(body);
  const list = values.find(Array.isArray);
  if (list) return list;
  const one = values.find(v => v && typeof v === "object"); // 단건이면 배열이 아닌 객체로 온다
  return one ? [one] : [];
}
async function gbis(path, key, params, label) {
  requireKey(key);
  const json = await getJson(`${GBIS}${path}?serviceKey=${encKey(key)}&format=json&${new URLSearchParams(params)}`, { label });
  return { json, items: gbisItems(json, label) };
}

const toStation = s => ({
  stationId: String(s.stationId), stationName: String(s.stationName || ""), mobileNo: String(s.mobileNo ?? "").trim(),
  regionName: s.regionName || "", x: num(s.x), y: num(s.y),
});
export const searchStations = async (key, keyword) =>
  (await gbis("/busstationservice/v2/getBusStationListv2", key, { keyword }, L.station)).items.map(toStation);
export const stationsAround = async (key, x, y) =>
  (await gbis("/busstationservice/v2/getBusStationAroundListv2", key, { x, y }, L.station)).items.map(toStation);
export const searchRoutes = async (key, keyword) =>
  (await gbis("/busrouteservice/v2/getBusRouteListv2", key, { keyword }, L.route)).items.map(r => ({
    routeId: String(r.routeId), routeName: String(r.routeName), typeCd: num(r.routeTypeCd), typeName: r.routeTypeName || "",
    regionName: r.regionName || "", start: r.startStationName || "", end: r.endStationName || "",
  }));

// 정류장번호 → 내부 stationId. 번호가 정확히 같은 곳만 인정하고, 여러 곳이면 과천과 이름 일치를 우선한다.
export async function resolveStation(key, stop) {
  if (stop.stationId && stop.x != null) return stop;
  const ck = `station:${stop.mobileNo || stop.stationId}`;
  const hit = diskCache.get(ck, 30 * 86400000);
  if (hit) return { ...stop, ...hit };
  const found = (await searchStations(key, stop.mobileNo || stop.stationName))
    .filter(s => stop.mobileNo ? s.mobileNo === stop.mobileNo : s.stationId === stop.stationId);
  const score = s => (stop.stationId && s.stationId === stop.stationId ? 4 : 0) + (s.regionName.includes("과천") ? 2 : 0) + (s.stationName === stop.stationName ? 1 : 0);
  const best = found.sort((a, b) => score(b) - score(a))[0];
  if (!best) {
    if (stop.stationId) return stop;
    throw new ApiError(`정류장번호 ${stop.mobileNo}을 찾지 못했습니다. 삭제한 뒤 다시 추가하세요.`, "NO_STATION");
  }
  const data = { stationId: best.stationId, x: best.x, y: best.y };
  diskCache.set(ck, data);
  return { ...stop, ...data };
}

// 좌석제 노선(직행좌석·좌석·광역급행·순환)만 잔여석을 믿는다.
// 일반 시내버스와 마을버스는 0이 내려와도 만석이라는 뜻이 아니다.
const SEAT_TYPES = new Set([11, 12, 14, 16, 17, 21, 22]);
export function seats(count, typeCd) {
  if (count == null || count < 0) return null;
  if (typeCd == null) return count > 0 ? count : null;
  return SEAT_TYPES.has(typeCd) ? count : null;
}
const CROWD = { 1: "여유", 2: "보통", 3: "혼잡", 4: "매우 혼잡" };

export function toArrival(a) {
  const typeCd = num(a.routeTypeCd);
  const bus = n => {
    const min = num(a[`predictTime${n}`]);
    if (min == null) return null;
    return {
      min, away: num(a[`locationNo${n}`]), plate: String(a[`plateNo${n}`] || "").trim(),
      seats: seats(num(a[`remainSeatCnt${n}`]), typeCd), crowd: CROWD[num(a[`crowded${n}`])] || "",
      low: Number(a[`lowPlate${n}`]) === 1,
    };
  };
  const b1 = bus(1), b2 = bus(2);
  return {
    routeId: String(a.routeId), routeName: String(a.routeName), typeCd, dest: a.routeDestName || "",
    staOrder: num(a.staOrder), flag: a.flag || "", buses: [b1, b2].filter(Boolean).sort((x, y) => x.min - y.min),
  };
}
export async function stationArrivals(key, stationId) {
  const { json, items } = await gbis("/busarrivalservice/v2/getBusArrivalListv2", key, { stationId }, L.arrival);
  const list = items.map(toArrival);
  list.sort((a, b) => (a.buses[0]?.min ?? 999) - (b.buses[0]?.min ?? 999) || a.routeName.localeCompare(b.routeName, "ko", { numeric: true }));
  const at = parseKst(json?.response?.msgHeader?.queryTime) || new Date();
  // 서버 시각이 기기와 크게 다르면 기기 시각을 쓴다(남은 분 계산이 틀어지지 않게).
  return { items: list, at: Math.abs(Date.now() - at) < 300000 ? at : new Date() };
}

export async function routeStations(key, routeId) {
  const ck = `route:${routeId}`;
  const hit = diskCache.get(ck, 7 * 86400000);
  if (hit) return hit;
  const { items } = await gbis("/busrouteservice/v2/getBusRouteStationListv2", key, { routeId }, L.route);
  const list = items.map(s => ({ seq: num(s.stationSeq), ...toStation(s) })).sort((a, b) => a.seq - b.seq);
  if (list.length) diskCache.set(ck, list);
  return list;
}
// 정류장 순번(staOrder)에서 n정거장 전 정류장
export const stationBefore = (stations, staOrder, away) =>
  staOrder == null || away == null ? null : stations.find(s => s.seq === staOrder - away) || null;

export const normPlate = s => String(s || "").replace(/[\s-]/g, "");
export async function busLocations(key, routeId) {
  return (await gbis("/buslocationservice/v2/getBusLocationListv2", key, { routeId }, L.location)).items
    .map(b => ({ seq: num(b.stationSeq), stationId: String(b.stationId), plate: normPlate(b.plateNo) }));
}

// ---- 초정밀버스 GPS ----
const GPS = "https://apis.data.go.kr/B551982/rte/rtm_loc_info";
const REGIONS = [["4129000000", "과천"], ["4146000000", "용인"], ["4100000000", "경기도"], ["1100000000", "서울"]];
let gpsRegion = null, gpsRetryAt = 0;
export const resetGps = () => { gpsRegion = null; gpsRetryAt = 0; };

const pick = (o, names) => {
  const keys = Object.keys(o);
  for (const n of names) {
    const k = keys.find(x => x.toLowerCase() === n.toLowerCase());
    if (k && o[k] !== "" && o[k] != null) return o[k];
  }
  return null;
};
// 응답 영문 필드명이 공개돼 있지 않아 후보를 넓게 받는다. 실제 필드명은 연결 진단에 표시된다.
export function parseGps(o) {
  const lat = num(pick(o, ["lat", "latitude", "vhclLat", "gpsLat", "y"]));
  const lng = num(pick(o, ["lot", "lng", "lon", "longitude", "vhclLot", "gpsLot", "x"]));
  if (lat == null || lng == null || lat < 33 || lat > 39.5 || lng < 124 || lng > 132) return null;
  return {
    lat, lng, heading: num(pick(o, ["oprDrct", "drctAngl", "vhclDrctAngl", "heading", "angl", "drct"])),
    speed: num(pick(o, ["oprSpd", "spd", "speed", "vhclSpd", "busSpd"])),
    plate: normPlate(pick(o, ["vhclNo", "plateNo", "carNo", "vhclRegNo"])),
    routeName: String(pick(o, ["rteNo", "routeNo", "rteNm", "routeNm"]) || "").trim(),
    at: parseKst(pick(o, ["gthrDt", "clctDt", "totDt", "collectDt", "rcptDt", "ocrnDt"])),
  };
}
export function matchGps(list, { routeName, plate }, now = Date.now()) {
  const fresh = list.filter(b => !b.at || now - b.at < 300000);
  const p = normPlate(plate);
  const exact = p ? fresh.find(b => b.plate === p) : null;
  if (exact) return exact;
  if (p && fresh.some(b => b.plate)) return null; // 차량번호가 있는데 다르면 다른 버스다
  const same = fresh.filter(b => b.routeName === routeName);
  return same.length === 1 ? same[0] : null;
}
// 못 찾으면 null. 모든 지역에 없으면 30분 동안 다시 묻지 않는다.
export async function gpsLocation(key, want) {
  requireKey(key);
  if (!gpsRegion && Date.now() < gpsRetryAt) return null;
  const order = gpsRegion ? [gpsRegion] : REGIONS;
  const log = [];
  let lastError = null;
  for (const region of order) {
    try {
      const json = await getJson(`${GPS}?serviceKey=${encKey(key)}&pageNo=1&numOfRows=1000&type=JSON&stdgCd=${region[0]}`, { label: L.gps });
      const raw = portalItems(json, L.gps, ["00", "0", "000", "K0"]);
      const list = raw.map(parseGps).filter(Boolean);
      const total = json?.response?.body?.totalCount ?? json?.body?.totalCount ?? raw.length;
      log.push(`${region[1]} ${total}대${raw[0] ? ` [${Object.keys(raw[0]).join(",")}]` : ""}`);
      const found = matchGps(list, want);
      if (found) { gpsRegion = region; note(L.gps, `${log.join(" / ")} → 차량 찾음`); return found; }
    } catch (e) {
      lastError = e; log.push(`${region[1]} 실패`);
      if (e.code === "AUTH" || e.code === "LIMIT") break;
    }
  }
  note(L.gps, `${log.join(" / ")} → ${want.routeName} ${want.plate || ""} 없음`);
  if (gpsRegion) gpsRegion = null; else gpsRetryAt = Date.now() + 1800000;
  if (lastError && log.every(x => x.endsWith("실패"))) throw lastError;
  return null;
}
