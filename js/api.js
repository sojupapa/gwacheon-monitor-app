// 데이터 소스 계층. 모든 응답에 출처/기준시각을 붙여 UI가 정직하게 표시한다.
// 가짜 데이터 금지: 실패하면 throw 하고 UI가 오류/안내를 보여준다.

const GBIS = "https://apis.data.go.kr/6410000";
const KMA = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0";
// 금융위 시세 API는 구 /service/... 주소가 폐기돼 400(NO_OPENAPI_SERVICE_ERROR)이 난다.
// 현행 주소는 _V3 (2026-12-29 무키 호출로 확인: 구 주소 400, V3 401 SERVICE_KEY_IS_NULL).
const FSC_STOCK = "https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3";
const FSC_INDEX = "https://apis.data.go.kr/1160100/GetMarketIndexInfoService_V3";

export class ApiError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

// 공공데이터포털 공통 인증 오류 안내. 403은 대개 (1) 해당 API 활용신청 미승인
// (API마다 따로 신청해야 함) 또는 (2) 승인 직후 권한 반영 지연이다.
// 포털/기관 안내 기준 반영까지 최대 약 1시간 걸릴 수 있다.
export function authGuidance(status) {
  return status === 403
    ? "해당 API의 활용신청이 승인됐는지 확인하세요(API마다 따로 신청). 승인 직후라면 키 반영까지 최대 1시간 걸릴 수 있습니다."
    : "활용신청 승인과 인증키(디코딩 키)를 확인하세요.";
}

async function fetchJson(url, timeoutMs = 12000, label = "") {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  const prefix = label ? `${label}: ` : "";
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); }
    catch {
      const authMsg = text.match(/<returnAuthMsg>([^<]+)<\/returnAuthMsg>/)?.[1];
      if (authMsg) throw new ApiError(
        `${prefix}인증 오류(HTTP ${res.status}): ${authMsg} — ${authGuidance(res.status)}`, "AUTH");
      throw new ApiError(`${prefix}응답을 해석할 수 없습니다 (HTTP ${res.status})`, "PARSE");
    }
    // 포털 게이트웨이 오류는 JSON 본문(OpenAPI_ServiceResponse)에 사유가 들어 있다.
    // 상태코드만 보여주면 원인을 알 수 없으므로 사유를 그대로 드러낸다.
    const cmm = json?.OpenAPI_ServiceResponse?.cmmMsgHeader;
    if (cmm?.errMsg || cmm?.returnAuthMsg) {
      const reason = [cmm.errMsg, cmm.returnAuthMsg].filter(Boolean).join(" · ");
      const isAuth = res.status === 401 || res.status === 403;
      throw new ApiError(
        `${prefix}HTTP ${res.status} ${reason}${isAuth ? ` — ${authGuidance(res.status)}` : ""}`,
        isAuth ? "AUTH" : "HTTP");
    }
    if (!res.ok) {
      const hdr = json?.response?.header;
      const detail = hdr?.resultMsg ? ` ${hdr.resultMsg} (코드 ${hdr.resultCode})`
        : text && text.length < 300 ? ` ${text.replace(/\s+/g, " ").trim()}` : "";
      const e = new ApiError(
        `${prefix}HTTP ${res.status} 오류${detail}${res.status === 403 ? ` — ${authGuidance(403)}` : ""}`,
        res.status === 403 ? "AUTH" : "HTTP");
      e.status = res.status;
      throw e;
    }
    return json;
  } catch (e) {
    if (e.name === "AbortError") throw new ApiError("응답 시간 초과", "TIMEOUT");
    if (e instanceof ApiError) throw e;
    throw new ApiError("네트워크 연결 실패 (CORS/오프라인 가능)", "NETWORK");
  } finally { clearTimeout(t); }
}

// 포털 Encoding 키를 붙여넣어도 이중 인코딩되지 않게 정규화
export const encKey = k => {
  const t = String(k || "").trim();
  try { return encodeURIComponent(/%[0-9a-f]{2}/i.test(t) ? decodeURIComponent(t) : t); }
  catch { return encodeURIComponent(t); }
};

function requireKey(key) {
  if (!key) throw new ApiError("공공데이터 인증키가 필요합니다. 설정에서 입력하세요.", "NO_KEY");
}

// ---------- 경기도 버스 ----------
function gbisItems(json) {
  const header = json?.response?.msgHeader;
  if (header && Number(header.resultCode) === 4) return []; // 결과 없음 = 빈 목록
  if (header && Number(header.resultCode) !== 0) {
    throw new ApiError(`경기버스 API: ${header.resultMessage || "오류"} (코드 ${header.resultCode})`, "GBIS");
  }
  const body = json?.response?.msgBody;
  if (!body) return [];
  const list = Object.values(body).find(Array.isArray);
  if (list) return list;
  const single = Object.values(body).find(v => v && typeof v === "object");
  return single ? [single] : [];
}
// label: 어느 경기도 API에서 막혔는지 화면에 드러내기 위함.
// 활용신청은 API마다 따로라, 도착정보가 승인돼도 정류소/노선 조회가 미승인이면 그 호출만 403이 난다.
const gbis = (path, key, params, label) =>
  fetchJson(`${GBIS}${path}?serviceKey=${encKey(key)}&format=json&${new URLSearchParams(params)}`,
    12000, label);

// 정류장명/번호 검색 → [{stationId, stationName, mobileNo, regionName, x, y}]
export async function searchStations(key, keyword) {
  requireKey(key);
  const json = await gbis("/busstationservice/v2/getBusStationListv2", key, { keyword }, "경기도 버스정류소 조회");
  return gbisItems(json).map(s => ({
    stationId: String(s.stationId), stationName: s.stationName,
    mobileNo: String(s.mobileNo ?? "").trim(), regionName: s.regionName || "",
    x: Number(s.x), y: Number(s.y),
  }));
}

// 좌표 주변 정류장 (지도 추가용)
export async function stationsAround(key, x, y) {
  requireKey(key);
  const json = await gbis("/busstationservice/v2/getBusStationAroundListv2", key, { x, y }, "경기도 버스정류소 조회");
  return gbisItems(json).map(s => ({
    stationId: String(s.stationId), stationName: s.stationName,
    mobileNo: String(s.mobileNo ?? "").trim(), regionName: s.regionName || "",
    x: Number(s.x), y: Number(s.y),
  }));
}

// 버스번호 검색 → [{routeId, routeName, routeTypeName, regionName, startStationName, endStationName}]
export async function searchRoutes(key, keyword) {
  requireKey(key);
  const json = await gbis("/busrouteservice/v2/getBusRouteListv2", key, { keyword }, "경기도 버스노선 조회");
  return gbisItems(json).map(r => ({
    routeId: String(r.routeId), routeName: String(r.routeName),
    routeTypeName: r.routeTypeName || "", regionName: r.regionName || "",
    startStationName: r.startStationName || "", endStationName: r.endStationName || "",
  }));
}

// 정류장 전체 노선 도착정보
export async function stationArrivals(key, stationId) {
  requireKey(key);
  const json = await gbis("/busarrivalservice/v2/getBusArrivalListv2", key, { stationId }, "경기도 버스도착정보 조회");
  const queryTime = json?.response?.msgHeader?.queryTime || null;
  const items = gbisItems(json).map(a => ({
    routeId: String(a.routeId), routeName: String(a.routeName),
    routeDestName: a.routeDestName || "", staOrder: Number(a.staOrder),
    predictTime1: numOrNull(a.predictTime1), predictTime2: numOrNull(a.predictTime2),
    locationNo1: numOrNull(a.locationNo1), locationNo2: numOrNull(a.locationNo2),
    plateNo1: a.plateNo1 || "", plateNo2: a.plateNo2 || "",
    remainSeatCnt1: numOrNull(a.remainSeatCnt1), remainSeatCnt2: numOrNull(a.remainSeatCnt2),
    crowded1: numOrNull(a.crowded1), crowded2: numOrNull(a.crowded2),
    lowPlate1: a.lowPlate1 === 1 || a.lowPlate1 === "1",
    flag: a.flag || "",
  }));
  items.sort((x, y) => (x.predictTime1 ?? 999) - (y.predictTime1 ?? 999));
  return { items, queryTime };
}

// 노선 경유 정류장 순서 (버스 현재 위치를 정류장명으로 바꾸기 위함)
const routeStationsCache = new Map();
export async function routeStations(key, routeId) {
  if (routeStationsCache.has(routeId)) return routeStationsCache.get(routeId);
  requireKey(key);
  const json = await gbis("/busrouteservice/v2/getBusRouteStationListv2", key, { routeId }, "경기도 버스노선 조회");
  const items = gbisItems(json).map(s => ({
    stationSeq: Number(s.stationSeq), stationId: String(s.stationId),
    stationName: s.stationName, mobileNo: String(s.mobileNo ?? "").trim(),
    x: Number(s.x), y: Number(s.y),
  })).sort((a, b) => a.stationSeq - b.stationSeq);
  routeStationsCache.set(routeId, items);
  return items;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ---------- 기상청 (과천 격자 nx=59, ny=123) ----------
const NX = 59, NY = 123;
function kmaBaseDateTime(now = new Date()) {
  // 초단기실황: 매시 40분 이후 제공 → 안전하게 45분 기준으로 직전 정시 사용
  const d = new Date(now);
  if (d.getMinutes() < 45) d.setHours(d.getHours() - 1);
  return { base_date: ymd(d), base_time: `${String(d.getHours()).padStart(2, "0")}00` };
}
function kmaVilageBase(now = new Date()) {
  // 단기예보 발표: 02,05,08,11,14,17,20,23시 (+10분 후 제공)
  const slots = [23, 20, 17, 14, 11, 8, 5, 2];
  const d = new Date(now);
  const h = d.getHours() + d.getMinutes() / 60;
  const slot = slots.find(s => h >= s + 0.2);
  if (slot === undefined) { d.setDate(d.getDate() - 1); return { base_date: ymd(d), base_time: "2300" }; }
  return { base_date: ymd(d), base_time: `${String(slot).padStart(2, "0")}00` };
}
const ymd = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

function kmaItems(json) {
  const header = json?.response?.header;
  if (header && header.resultCode !== "00") {
    throw new ApiError(`기상청 API: ${header.resultMsg || "오류"} (코드 ${header.resultCode})`, "KMA");
  }
  const item = json?.response?.body?.items?.item;
  return Array.isArray(item) ? item : item ? [item] : [];
}
const kma = (op, key, params) => fetchJson(
  `${KMA}/${op}?serviceKey=${encKey(key)}&dataType=JSON&numOfRows=1000&pageNo=1&nx=${NX}&ny=${NY}&${new URLSearchParams(params)}`);

export async function kmaWeather(key) {
  requireKey(key);
  const ncstBase = kmaBaseDateTime();
  const vilBase = kmaVilageBase();
  const [ncst, vil] = await Promise.all([
    kma("getUltraSrtNcst", key, ncstBase),
    kma("getVilageFcst", key, vilBase),
  ]);
  const now = {};
  for (const i of kmaItems(ncst)) now[i.category] = i.obsrValue;
  const fcst = kmaItems(vil);
  const byTime = new Map();
  for (const i of fcst) {
    const k = `${i.fcstDate}${i.fcstTime}`;
    if (!byTime.has(k)) byTime.set(k, { date: i.fcstDate, time: i.fcstTime });
    byTime.get(k)[i.category] = i.fcstValue;
  }
  const today = ymd(new Date());
  const nowKey = `${today}${String(new Date().getHours()).padStart(2, "0")}00`;
  const allHours = [...byTime.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const hours = allHours.filter(h => h.date + h.time >= nowKey);
  const todayHours = allHours.filter(h => h.date === today);
  const tmn = todayHours.find(h => h.TMN !== undefined)?.TMN;
  const tmx = todayHours.find(h => h.TMX !== undefined)?.TMX;
  const dailyMap = new Map();
  for (const h of allHours) {
    if (!dailyMap.has(h.date)) dailyMap.set(h.date, { date: h.date, tmps: [], pops: [], sky: null, pty: 0, tmn: null, tmx: null });
    const d = dailyMap.get(h.date);
    if (h.TMP !== undefined) d.tmps.push(Number(h.TMP));
    if (h.POP !== undefined) d.pops.push(Number(h.POP));
    if (h.TMN !== undefined) d.tmn = Number(h.TMN);
    if (h.TMX !== undefined) d.tmx = Number(h.TMX);
    if (h.time === "1200" || (d.sky == null && h.SKY !== undefined)) d.sky = numOrNull(h.SKY);
    if (Number(h.PTY) > 0) d.pty = Number(h.PTY);
  }
  const daily = [...dailyMap.values()].filter(d => d.date >= today).slice(0, 4).map(d => ({
    date: d.date, tmn: d.tmn ?? (d.tmps.length ? Math.min(...d.tmps) : null),
    tmx: d.tmx ?? (d.tmps.length ? Math.max(...d.tmps) : null),
    popMax: d.pops.length ? Math.max(...d.pops) : null, sky: d.sky, pty: d.pty,
  }));
  return {
    source: "기상청 단기예보·초단기실황 (과천 격자)",
    baseTime: `${ncstBase.base_date} ${ncstBase.base_time.slice(0, 2)}시 실황`,
    temp: numOrNull(now.T1H), humidity: numOrNull(now.REH), wind: numOrNull(now.WSD),
    windDir: numOrNull(now.VEC), rain1h: numOrNull(now.RN1), pty: numOrNull(now.PTY),
    tmn: numOrNull(tmn), tmx: numOrNull(tmx),
    feels: feelsLike(numOrNull(now.T1H), numOrNull(now.WSD), numOrNull(now.REH)),
    daily,
    hours: hours.filter(h => h.TMP !== undefined).slice(0, 24).map(h => ({
      date: h.date, time: h.time, tmp: numOrNull(h.TMP), pop: numOrNull(h.POP),
      sky: numOrNull(h.SKY), pty: numOrNull(h.PTY),
      reh: numOrNull(h.REH), wsd: numOrNull(h.WSD), vec: numOrNull(h.VEC),
      pcp: h.PCP || null, sno: h.SNO || null,
    })),
  };
}

export function feelsLike(temp, windMs, humidity) {
  if (temp == null) return null;
  if (temp <= 10 && windMs != null && windMs > 1.3) {
    const v = Math.pow(windMs * 3.6, 0.16);
    return Math.round((13.12 + 0.6215 * temp - 11.37 * v + 0.3965 * v * temp) * 10) / 10;
  }
  if (temp >= 27 && humidity != null) {
    const t = temp, r = humidity;
    const hi = -8.784695 + 1.61139411 * t + 2.338549 * r - 0.14611605 * t * r
      - 0.012308094 * t * t - 0.016424828 * r * r + 0.002211732 * t * t * r
      + 0.00072546 * t * r * r - 0.000003582 * t * t * r * r;
    return Math.round(hi * 10) / 10;
  }
  return temp;
}

// 키 없을 때 폴백: Open-Meteo (비공식, 화면에 폴백임을 명시)
export async function openMeteoWeather() {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=37.4292&longitude=126.9876" +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,surface_pressure" +
    "&hourly=temperature_2m,precipitation_probability,weather_code,relative_humidity_2m,wind_speed_10m,apparent_temperature" +
    "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset,uv_index_max,weather_code" +
    "&timezone=Asia%2FSeoul&forecast_days=7";
  const j = await fetchJson(url);
  const n = new Date();
  const from = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}T${String(n.getHours()).padStart(2, "0")}`;
  const hours = (j.hourly?.time || []).map((t, i) => ({
    at: t, date: t.slice(0, 10).replaceAll("-", ""), time: t.slice(11, 13) + "00",
    tmp: j.hourly.temperature_2m[i],
    pop: j.hourly.precipitation_probability?.[i] ?? null, code: j.hourly.weather_code?.[i],
    reh: j.hourly.relative_humidity_2m?.[i] ?? null,
    wsd: j.hourly.wind_speed_10m?.[i] != null ? Math.round(j.hourly.wind_speed_10m[i] / 3.6 * 10) / 10 : null,
    feels: j.hourly.apparent_temperature?.[i] ?? null,
  })).filter(h => h.at.slice(0, 13) >= from).slice(0, 24);
  const daily = (j.daily?.time || []).map((t, i) => ({
    date: t.replaceAll("-", ""), code: j.daily.weather_code?.[i],
    tmn: j.daily.temperature_2m_min?.[i] ?? null, tmx: j.daily.temperature_2m_max?.[i] ?? null,
    popMax: j.daily.precipitation_probability_max?.[i] ?? null,
    precipSum: j.daily.precipitation_sum?.[i] ?? null,
    uvMax: j.daily.uv_index_max?.[i] ?? null,
  }));
  return {
    source: "Open-Meteo 폴백 (기상청 키 입력 시 기상청으로 전환)",
    baseTime: j.current?.time ? j.current.time.replace("T", " ") + " 기준" : "",
    temp: j.current?.temperature_2m ?? null, feels: j.current?.apparent_temperature ?? null,
    humidity: j.current?.relative_humidity_2m ?? null,
    wind: j.current?.wind_speed_10m != null ? Math.round(j.current.wind_speed_10m / 3.6 * 10) / 10 : null,
    rain1h: j.current?.precipitation ?? null, code: j.current?.weather_code,
    tmn: j.daily?.temperature_2m_min?.[0] ?? null, tmx: j.daily?.temperature_2m_max?.[0] ?? null,
    popMax: j.daily?.precipitation_probability_max?.[0] ?? null,
    sunrise: j.daily?.sunrise?.[0]?.slice(11, 16), sunset: j.daily?.sunset?.[0]?.slice(11, 16),
    windDir: j.current?.wind_direction_10m ?? null,
    gust: j.current?.wind_gusts_10m != null ? Math.round(j.current.wind_gusts_10m / 3.6 * 10) / 10 : null,
    pressure: j.current?.surface_pressure ?? null,
    uvMax: j.daily?.uv_index_max?.[0] ?? null,
    daily, hours,
  };
}

// ---------- 금융위원회 (국내 지수/종목 일별) ----------
function fscItems(json) {
  const header = json?.response?.header;
  if (header && header.resultCode !== "00") {
    throw new ApiError(`금융위 API: ${header.resultMsg || "오류"} (코드 ${header.resultCode})`, "FSC");
  }
  const item = json?.response?.body?.items?.item;
  return Array.isArray(item) ? item : item ? [item] : [];
}
// 금융위 데이터는 기준일 다음 영업일 13시 이후 개방이라 오늘/휴장일 basDt로는 비어 있다.
// 최근 10일 범위를 한 번에 받아 가장 최근 기준일 행을 고른다(최근 영업일 폴백).
// beginBasDt는 이상, endBasDt는 미만이라 종료일은 내일로 잡는다.
export function recentBasDtRange(now = new Date()) {
  const begin = new Date(now); begin.setDate(begin.getDate() - 10);
  const end = new Date(now); end.setDate(end.getDate() + 1);
  return { beginBasDt: ymd(begin), endBasDt: ymd(end) };
}
const latestByBasDt = items =>
  items.reduce((best, it) => (!best || String(it.basDt) > String(best.basDt) ? it : best), null);

// V3가 400을 내면 유지 중인 V2 주소로 한 번 더 시도한다(기존 URL 90일 유지 공지).
async function fscFetch(v3Url, v2Url, label) {
  try { return await fetchJson(v3Url, 12000, label); }
  catch (e) {
    if (e.status !== 400) throw e;
    return fetchJson(v2Url, 12000, label);
  }
}

export async function krMarket(key, stockCodes) {
  requireKey(key);
  const out = { source: "금융위원회 공공데이터 (일별 종가 기준, 실시간 아님)", indices: [], stocks: [] };
  const { beginBasDt, endBasDt } = recentBasDtRange();
  const range = `beginBasDt=${beginBasDt}&endBasDt=${endBasDt}`;
  for (const idxNm of ["코스피", "코스닥"]) {
    const q = `serviceKey=${encKey(key)}&resultType=json&numOfRows=30&pageNo=1&${range}&idxNm=${encodeURIComponent(idxNm)}`;
    const j = await fscFetch(
      `${FSC_INDEX}/getStockMarketIndex_V3?${q}`,
      `https://apis.data.go.kr/1160100/GetMarketIndexInfoService_V2/getStockMarketIndex_V2?${q}`,
      "금융위원회 지수시세정보");
    const it = latestByBasDt(fscItems(j));
    if (it) out.indices.push({
      name: idxNm, date: it.basDt, close: numOrNull(it.clpr),
      change: numOrNull(it.vs), changeRate: numOrNull(it.fltRt),
    });
  }
  for (const code of stockCodes) {
    // V3부터 srtnCd 정확일치 파라미터 제공 (구 likeSrtnCd 부분일치 대체)
    const j = await fscFetch(
      `${FSC_STOCK}/getStockPriceInfo_V3?serviceKey=${encKey(key)}&resultType=json&numOfRows=30&pageNo=1&${range}&srtnCd=${encodeURIComponent(code)}`,
      `https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2?serviceKey=${encKey(key)}&resultType=json&numOfRows=30&pageNo=1&${range}&likeSrtnCd=${encodeURIComponent(code)}`,
      "금융위원회 주식시세정보");
    const it = latestByBasDt(fscItems(j).filter(x => String(x.srtnCd) === code));
    if (it) out.stocks.push({
      name: it.itmsNm, code, date: it.basDt, close: numOrNull(it.clpr),
      change: numOrNull(it.vs), changeRate: numOrNull(it.fltRt),
    });
  }
  if (!out.indices.length && !out.stocks.length) throw new ApiError("금융위 API에서 데이터를 받지 못했습니다. 활용신청 여부를 확인하세요.", "FSC_EMPTY");
  return out;
}

// ---------- 미국시장 (전 거래일 종가) ----------
// 브라우저에서 Stooq/Yahoo 직접·프록시 경유 모두 막혀(2026-12-29 라이브 확인),
// GitHub Actions가 매일 서버측에서 받아 커밋한 같은 출처 data/us-market.json을
// 먼저 읽는다. 실패하면 기존 소스 체인을 폴백으로 시도한다. 가짜 데이터 금지.
const US_INDICES = [
  { name: "S&P 500", stooq: "^spx", yahoo: "^GSPC" },
  { name: "나스닥 종합", stooq: "^ndq", yahoo: "^IXIC" },
  { name: "다우존스", stooq: "^dji", yahoo: "^DJI" },
];

async function fetchTextTimeout(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, "HTTP");
    return await res.text();
  } finally { clearTimeout(t); }
}

function rowFromCloses(name, points) {
  const pts = points.filter(x => x && x.date && Number.isFinite(x.close));
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1], prev = pts[pts.length - 2];
  return {
    name, date: last.date, close: last.close,
    change: last.close - prev.close,
    changeRate: prev.close ? (last.close - prev.close) / prev.close * 100 : null,
  };
}

function parseStooqCsv(name, text) {
  const lines = String(text || "").trim().split("\n");
  if (!/^Date,Open,High,Low,Close/i.test(lines[0] || "")) return null; // 봇 검증 HTML 등 거부
  return rowFromCloses(name, lines.slice(1).map(l => {
    const [date, , , , close] = l.split(",");
    return { date, close: Number(close) };
  }));
}

function parseYahooChart(name, text) {
  let j; try { j = JSON.parse(text); } catch { return null; }
  const r = j?.chart?.result?.[0];
  const ts = r?.timestamp || [];
  const closes = r?.indicators?.quote?.[0]?.close || [];
  const fmtDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
  return rowFromCloses(name, ts.map((t, i) => ({
    date: fmtDate.format(new Date(t * 1000)), close: Number(closes[i]),
  })));
}

// data/us-market.json 형식: {source, updatedAt, indices:[{name, symbol, date, close, prevDate, prevClose}]}
export function parseUsMarketJson(json) {
  const rows = (json?.indices || []).map(ix => {
    const close = numOrNull(ix?.close), prevClose = numOrNull(ix?.prevClose);
    if (!ix?.name || !ix?.date || close == null || prevClose == null) return null;
    return {
      name: ix.name, date: ix.date, close,
      change: close - prevClose,
      changeRate: prevClose ? (close - prevClose) / prevClose * 100 : null,
    };
  }).filter(Boolean);
  if (rows.length !== US_INDICES.length) return null;
  const baseDate = rows.map(r => r.date).sort().at(-1);
  return {
    source: `${json.source || "Stooq 일봉"} · GitHub Actions 갱신 (${baseDate} 종가, 전 거래일)`,
    rows,
  };
}

async function usMarketFromStaticJson() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`data/us-market.json?t=${Date.now()}`,
      { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) return null;
    return parseUsMarketJson(await res.json());
  } catch { return null; }
  finally { clearTimeout(t); }
}

export async function usMarket() {
  const fromJson = await usMarketFromStaticJson();
  if (fromJson) return fromJson;
  const attempts = [
    { source: "Stooq 일봉 종가 (전 거래일, 지연 데이터)",
      url: ix => `https://stooq.com/q/d/l/?s=${encodeURIComponent(ix.stooq)}&i=d`,
      parse: parseStooqCsv },
    { source: "Yahoo Finance 일봉 종가 (전 거래일, 지연 데이터)",
      url: ix => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ix.yahoo)}?range=10d&interval=1d`,
      parse: parseYahooChart },
    // corsproxy.io는 2026-12-29 라이브 확인 결과 API 키를 요구(HTTP 401)해 제외.
    // 프록시는 allorigins raw 우선, codetabs를 마지막 폴백으로 둔다.
    { source: "Yahoo Finance 일봉 종가 (전 거래일, 지연 데이터, 프록시 경유)",
      url: ix => `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ix.yahoo)}?range=10d&interval=1d`)}`,
      parse: parseYahooChart },
    { source: "Stooq 일봉 종가 (전 거래일, 지연 데이터, 프록시 경유)",
      url: ix => `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://stooq.com/q/d/l/?s=${encodeURIComponent(ix.stooq)}&i=d`)}`,
      parse: parseStooqCsv },
    { source: "Yahoo Finance 일봉 종가 (전 거래일, 지연 데이터, 프록시 경유)",
      url: ix => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ix.yahoo)}?range=10d&interval=1d`)}`,
      parse: parseYahooChart },
  ];
  let best = null;
  for (const attempt of attempts) {
    const settled = await Promise.allSettled(US_INDICES.map(async ix =>
      attempt.parse(ix.name, await fetchTextTimeout(attempt.url(ix)))));
    const rows = settled.map(x => x.status === "fulfilled" ? x.value : null).filter(Boolean);
    if (rows.length === US_INDICES.length) return { source: attempt.source, rows };
    if (rows.length && (!best || rows.length > best.rows.length))
      best = { source: attempt.source, rows };
  }
  if (best) return best;
  throw new ApiError("미국시장 데이터 연결 실패 (Stooq·Yahoo 모두 응답 없음)", "NETWORK");
}

// ---------- 경기도 버스 위치 (노선 위 차량들) ----------
export async function busLocations(key, routeId) {
  requireKey(key);
  const json = await gbis("/buslocationservice/v2/getBusLocationListv2", key, { routeId }, "경기도 버스위치정보 조회");
  return gbisItems(json).map(b => ({
    stationId: String(b.stationId), stationSeq: numOrNull(b.stationSeq),
    plateNo: b.plateNo || "", remainSeatCnt: numOrNull(b.remainSeatCnt),
    crowded: numOrNull(b.crowded), lowPlate: b.lowPlate === 1 || b.lowPlate === "1",
    endBus: b.endBus === 1 || b.endBus === "1",
  }));
}

// ---------- 서울 지하철 실시간 도착 (정부과천청사역 4호선) ----------
// 서울 열린데이터광장 realtimeStationArrival. 별도 인증키 필요.
// 주의: 데이터셋 안내상 "서울시 이외의 역구간은 미제공"이라, 과천 소재
// 정부과천청사역은 INFO-200(해당하는 데이터가 없습니다)이 돌아올 수 있다.
// 그 경우 가짜 도착시간을 만들지 않고 미제공 사실과 시간표 대안을 안내한다.
// swopenapi는 브라우저 직접 호출이 CORS/네트워크로 막힐 때가 있어,
// 소스 체인을 쓴다: 직접 → allorigins raw → codetabs.
// (corsproxy.io는 2026-12-29 라이브 확인 결과 API 키 요구 HTTP 401이라 제외)
// 네트워크/시간초과/비JSON(PARSE, 프록시의 HTML 오류 페이지 포함)이면
// 다음 소스로 넘어간다. 프록시 자체의 HTTP 오류(401/403 등)도 다음 소스로
// 넘기되, 직접 호출의 인증 오류(AUTH)와 서울 API가 JSON으로 돌려준
// 오류 코드(INFO-200 미제공 포함)는 확정 응답이라 재시도하지 않는다.
const SEOUL_SUBWAY_TIMEOUT_MS = 6000;
const SEOUL_PROXY_TIMEOUT_MS = 10000;
async function fetchSeoulSubwayJson(url) {
  // swopenapi 공식 예제는 http:// 주소다. 프록시에는 http 주소를 넘겨
  // 프록시가 서버측에서 호출하게 한다 (Claude 진단 2026-12-29).
  const plain = url.replace(/^https:/, "http:");
  const attempts = [
    { url, viaProxy: false, timeoutMs: SEOUL_SUBWAY_TIMEOUT_MS },
    { url: `https://api.allorigins.win/raw?url=${encodeURIComponent(plain)}`,
      viaProxy: true, timeoutMs: SEOUL_PROXY_TIMEOUT_MS },
    { url: `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(plain)}`,
      viaProxy: true, timeoutMs: SEOUL_PROXY_TIMEOUT_MS },
  ];
  let lastError = null;
  for (const attempt of attempts) {
    try {
      const json = await fetchJson(attempt.url, attempt.timeoutMs, "서울 지하철 실시간 도착정보");
      // 프록시 자체 오류 JSON을 "열차 없음"으로 오인하지 않게 형식 확인
      if (!json?.realtimeArrivalList && !json?.errorMessage && !json?.code)
        throw new ApiError("예상하지 못한 응답 형식", "PARSE");
      return { json, viaProxy: attempt.viaProxy };
    } catch (e) {
      // 프록시 시도의 HTTP/AUTH는 프록시 자체 오류(키 요구 401 등)로 보고
      // 다음 소스로 넘긴다. 서울 API의 인증/미제공 응답은 JSON 코드로 오므로
      // 여기서 걸리지 않는다.
      const retryable = e instanceof ApiError &&
        (e.code === "TIMEOUT" || e.code === "NETWORK" || e.code === "PARSE" ||
         (attempt.viaProxy && (e.code === "HTTP" || e.code === "AUTH")));
      if (!retryable) throw e;
      lastError = e;
    }
  }
  throw new ApiError(
    `서울 지하철 실시간 도착정보 연결 실패 (직접·프록시 모두 응답 없음: ${lastError?.message || "네트워크 오류"})`,
    lastError?.code || "NETWORK");
}
export async function subwayArrivals(seoulKey, stationName = "정부과천청사") {
  if (!seoulKey) throw new ApiError("서울 열린데이터광장 인증키가 필요합니다. 설정에서 입력하세요.", "NO_SEOUL_KEY");
  const url = `https://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(seoulKey.trim())}` +
    `/json/realtimeStationArrival/0/30/${encodeURIComponent(stationName)}`;
  const { json: j, viaProxy } = await fetchSeoulSubwayJson(url);
  const code = j?.errorMessage?.code || j?.code;
  const message = j?.errorMessage?.message || j?.message || "";
  if (code === "INFO-200") {
    const e = new ApiError(
      `${stationName}역은 서울 열린데이터광장 실시간 도착정보 미제공 역입니다 ` +
      `(서울시 이외 역구간 미제공 · 응답 INFO-200: ${message || "해당하는 데이터가 없습니다"}). ` +
      `실시간 도착시간 대신 시간표 기반 '다음 열차 예정(시간표)' 표시로 대체할 수 있습니다.`,
      "SEOUL_NO_DATA");
    e.seoulCode = code;
    throw e;
  }
  if (code && code !== "INFO-000") {
    const e = new ApiError(`서울 지하철 API 오류 ${code}${message ? `: ${message}` : ""}`, "SEOUL");
    e.seoulCode = code;
    throw e;
  }
  const list = (j?.realtimeArrivalList || []).filter(a => String(a.subwayId) === "1004");
  return {
    source: `서울 열린데이터광장 지하철 실시간 도착정보${viaProxy ? " (CORS 프록시 경유)" : ""}`,
    items: list.map(a => ({
      updnLine: a.updnLine || "",           // 상행(불암산 방면) / 하행(오이도 방면)
      trainLineNm: a.trainLineNm || "",     // 예: 불암산행 - 과천방면
      destName: a.bstatnNm || "",
      arvlMsg2: a.arvlMsg2 || "",           // 예: 전역 출발, 3분 후 도착
      arvlMsg3: a.arvlMsg3 || "",           // 현재 위치 역명
      barvlDt: correctedBarvlDt(a),         // 도착까지 초 (수신시각 경과 보정, 정보없음 0은 null)
      btrainNo: a.btrainNo || "",           // 열차번호 (차량 식별)
      arvlCd: numOrNull(a.arvlCd),
      recptnDt: a.recptnDt || "",
    })).sort((x, y) => (x.barvlDt ?? 99999) - (y.barvlDt ?? 99999)),
  };
}

function correctedBarvlDt(a) {
  let sec = numOrNull(a.barvlDt);
  if (sec == null) return null;
  if (sec === 0) {
    // 서울 API는 시간 정보가 없을 때도 0을 줄 수 있어, 도착/진입이 확인될 때만 0으로 인정
    const cd = numOrNull(a.arvlCd);
    const msg = a.arvlMsg2 || "";
    return (cd === 0 || cd === 1 || /도착|진입/.test(msg)) ? 0 : null;
  }
  const recv = a.recptnDt ? new Date(String(a.recptnDt).replace(" ", "T")) : null;
  if (recv && Number.isFinite(recv.getTime())) {
    const elapsed = (Date.now() - recv.getTime()) / 1000;
    if (elapsed > 0 && elapsed < 600) sec = Math.max(0, sec - elapsed);
  }
  return sec;
}

// ---------- 대기질 (Open-Meteo Air Quality, 키 불필요) ----------
export async function airQuality() {
  const url = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=37.4292&longitude=126.9876" +
    "&current=pm10,pm2_5&timezone=Asia%2FSeoul";
  const j = await fetchJson(url);
  return {
    source: "Open-Meteo 대기질 (과천 좌표)",
    pm10: j.current?.pm10 ?? null, pm25: j.current?.pm2_5 ?? null,
    time: j.current?.time ? j.current.time.replace("T", " ") : "",
  };
}

// ---------- 초정밀버스 실시간 GPS 위치 (행정안전부 전국 통합데이터) ----------
// https://www.data.go.kr/data/15157601/openapi.do
// GET apis.data.go.kr/B551982/rte/rtm_loc_info
// 파라미터: serviceKey(필수), pageNo, numOfRows, type=JSON, stdgCd(지자체 법정동코드, 선택)
// 응답 항목: 지자체코드/명, 노선아이디, 차량번호, 수집일시, 노선번호, 위도, 경도,
//            방향각, 버스속도, 운행 이벤트, 수신 타입(GNSS/GPS)
// 주의: 응답 필드 영문명은 실키로 아직 검증되지 않아, 알려진 명명 관례의 별칭들을
//       모두 허용하는 파서로 읽는다. 좌표가 유효한 항목만 반환한다(가짜 좌표 금지).
const PRECISE_BUS = "https://apis.data.go.kr/B551982/rte/rtm_loc_info";
// 과천(4129000000) → 용인(4146000000, 7007-1 기점권) → 경기도(4100000000) → 서울(1100000000)
const PRECISE_STDG_CANDIDATES = ["4129000000", "4146000000", "4100000000", "1100000000"];
let preciseStdgCache = null; // 매칭에 성공한 지자체코드 (호출 절약)

function pickField(obj, aliases) {
  const keys = Object.keys(obj);
  for (const a of aliases) {
    const k = keys.find(x => x.toLowerCase() === a.toLowerCase());
    if (k !== undefined && obj[k] !== "" && obj[k] != null) return obj[k];
  }
  return null;
}

function preciseItems(json) {
  const header = json?.response?.header;
  if (header && header.resultCode && !["00", "0"].includes(String(header.resultCode))) {
    throw new ApiError(`초정밀버스 API: ${header.resultMsg || "오류"} (코드 ${header.resultCode})`, "PRECISE");
  }
  const item = json?.response?.body?.items?.item ?? json?.response?.body?.items ?? json?.body?.items?.item;
  if (Array.isArray(item)) return item;
  if (item && typeof item === "object") return [item];
  return [];
}

export function parsePreciseBusItem(it) {
  const lat = numOrNull(pickField(it, ["lat", "latitude", "vhclLat", "busLat", "gpsLat", "crdntY", "yCrdnt", "y"]));
  const lng = numOrNull(pickField(it, ["lot", "lng", "lon", "longitude", "vhclLot", "vhclLng", "busLot", "gpsLot", "gpsLng", "crdntX", "xCrdnt", "x"]));
  if (lat == null || lng == null) return null;
  if (lat < 33 || lat > 39.5 || lng < 124 || lng > 132) return null; // 한반도 밖 좌표 제외
  return {
    lat, lng,
    heading: numOrNull(pickField(it, ["drctAngl", "directionAngle", "heading", "angl", "dirAngl", "vhclDrctAngl", "drctnAngl"])),
    speed: numOrNull(pickField(it, ["spd", "speed", "busSpd", "vhclSpd", "oprSpd"])),
    plateNo: String(pickField(it, ["vhclNo", "vehicleNo", "plateNo", "carNo", "vhclRegNo", "registNo"]) || "").trim(),
    routeName: String(pickField(it, ["rteNo", "routeNo", "routeName", "rteNm", "routeNm"]) || "").trim(),
    routeId: String(pickField(it, ["rteId", "routeId"]) || "").trim(),
    collectedAt: String(pickField(it, ["clctDt", "collectDt", "dataClctDt", "rcptDt", "clctYmdt", "ocrnDt"]) || "").trim(),
    stdgCd: String(pickField(it, ["stdgCd"]) || "").trim(),
    stdgNm: String(pickField(it, ["stdgNm", "stdgName"]) || "").trim(),
  };
}

const normPlate = s => String(s || "").replace(/[\s-]/g, "");

// 워칭 버스(노선번호+차량번호)의 실제 GPS 위치. 못 찾으면 null (호출측이 정류장 좌표로 폴백).
export async function preciseBusLocation(key, { routeName, plateNo } = {}) {
  requireKey(key);
  const candidates = preciseStdgCache
    ? [preciseStdgCache, ...PRECISE_STDG_CANDIDATES.filter(c => c !== preciseStdgCache)]
    : PRECISE_STDG_CANDIDATES;
  let lastError = null;
  for (const stdgCd of candidates) {
    let items;
    try {
      const json = await fetchJson(
        `${PRECISE_BUS}?serviceKey=${encKey(key)}&pageNo=1&numOfRows=1000&type=JSON&stdgCd=${stdgCd}`,
        12000, "초정밀버스 위치정보");
      items = preciseItems(json).map(parsePreciseBusItem).filter(Boolean);
    } catch (e) {
      lastError = e;
      if (e.code === "AUTH") throw e; // 키/활용신청 문제면 후보를 바꿔도 소용없음
      continue;
    }
    if (!items.length) continue;
    const byPlate = plateNo ? items.find(b => normPlate(b.plateNo) === normPlate(plateNo)) : null;
    const byRoute = routeName ? items.filter(b => b.routeName === String(routeName)) : [];
    // 차량번호 일치가 최우선. 노선만 일치하는 차량이 여럿이면 어느 차인지 특정할 수 없어 쓰지 않는다.
    const found = byPlate || (byRoute.length === 1 ? byRoute[0] : null);
    if (found) {
      preciseStdgCache = stdgCd;
      return { ...found, stdgCd: found.stdgCd || stdgCd,
        source: "초정밀버스 실시간 GPS (행정안전부 전국 통합데이터)" };
    }
  }
  if (lastError && !preciseStdgCache) throw lastError;
  return null;
}
