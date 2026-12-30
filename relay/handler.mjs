// 과천 모니터 중계의 공통 부분: 4호선 도착, 지연 시세, 캘린더(ICS).
// 정해진 곳만 대신 불러 주므로 남이 범용 프록시로 쓸 수 없다. 받은 내용은 저장하거나 기록하지 않는다.
const SEOUL = "http://swopenapi.seoul.go.kr/api/subway";
const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/";
// 아침(6~10시)에는 40초, 그 외 110초에 한 번만 서울 API를 부른다 (하루 한도 1,000회 보호).
const subwayTtl = t => { const h = new Date(t + 9 * 3600_000).getUTCHours(); return h >= 6 && h < 10 ? 40_000 : 110_000; };
const RANGES = { "1d": ["5m", 60_000], "5d": ["30m", 300_000], "1mo": ["1d", 900_000], "6mo": ["1d", 1800_000], "1y": ["1wk", 1800_000] };
const SYMBOL = /^[\^]?[A-Z0-9]{1,10}([.=-][A-Z0-9]{1,4})?$/;
// 비공개 캘린더 주소를 받을 수 있는 곳만 허용
const ICS_HOST = /^(calendar\.google\.com|([a-z0-9-]+\.)*calendar\.naver\.com|p\d+-(caldav|calendars)\.icloud\.com|outlook\.(live|office365|office)\.com)$/;

let subway = null, subwayPending = null;
const quotes = new Map(), quotePending = new Map();
export const resetCache = () => { subway = null; subwayPending = null; quotes.clear(); quotePending.clear(); };

async function loadSubway(key, fetchImpl) {
  const res = await fetchImpl(`${SEOUL}/${encodeURIComponent(key)}/json/realtimeStationArrival/0/30/${encodeURIComponent("정부과천청사")}`, { signal: AbortSignal.timeout(7000) });
  const json = await res.json();
  if (!json.realtimeArrivalList && !json.errorMessage && !json.code) throw new Error("format");
  return JSON.stringify(json);
}
export function trimQuote(symbol, json) {
  const r = json?.chart?.result?.[0], m = r?.meta;
  if (!m || !Number.isFinite(m.regularMarketPrice)) return { s: symbol, error: true };
  const close = r.indicators?.quote?.[0]?.close || [], round = v => +v.toPrecision(8);
  return {
    s: symbol, price: m.regularMarketPrice, prev: m.previousClose ?? m.chartPreviousClose ?? null, base: m.chartPreviousClose ?? null, time: m.regularMarketTime,
    high: m.regularMarketDayHigh ?? null, low: m.regularMarketDayLow ?? null, yearHigh: m.fiftyTwoWeekHigh ?? null, yearLow: m.fiftyTwoWeekLow ?? null,
    open: m.currentTradingPeriod?.regular?.start ?? null, close: m.currentTradingPeriod?.regular?.end ?? null, currency: m.currency || "",
    points: (r.timestamp || []).map((t, i) => [t, close[i]]).filter(p => p[1] != null).map(([t, v]) => [t, round(v)]),
  };
}
async function quote(symbol, range, { fetchImpl, now }) {
  const id = `${symbol} ${range}`, hit = quotes.get(id), [interval, ttl] = RANGES[range];
  if (hit && now() - hit.at < ttl) return hit.data;
  if (!quotePending.has(id)) quotePending.set(id, (async () => {
    try {
      const res = await fetchImpl(`${YAHOO}${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(7000) });
      const data = trimQuote(symbol, await res.json());
      if (quotes.size > 200) quotes.clear();
      if (!data.error || res.status === 404) quotes.set(id, { at: now(), data });
      return data.error && hit ? hit.data : data;
    } catch { return hit?.data || { s: symbol, error: true }; }
    finally { quotePending.delete(id); }
  })());
  return quotePending.get(id);
}
async function calendar(body, fetchImpl) {
  let url;
  try { url = new URL(String(JSON.parse(body).url).replace(/^webcal:/i, "https:")); } catch { return [400, "캘린더 주소를 읽지 못했습니다"]; }
  for (let i = 0; i < 3; i++) {
    if (url.protocol !== "https:" || url.port || !ICS_HOST.test(url.hostname)) return [400, "구글·네이버·iCloud·아웃룩 캘린더 주소만 쓸 수 있습니다"];
    const res = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(9000) });
    if (res.status >= 300 && res.status < 400) { url = new URL(res.headers.get("location"), url); continue; }
    if (!res.ok) return [502, `캘린더가 HTTP ${res.status}를 돌려줬습니다. 비공개 주소를 다시 확인하세요`];
    const text = await res.text();
    if (text.length > 6_000_000) return [502, "캘린더가 너무 큽니다"];
    return text.trimStart().startsWith("BEGIN:VCALENDAR") ? [200, text] : [502, "iCal 형식의 주소가 아닙니다"];
  }
  return [502, "캘린더 주소가 계속 다른 곳으로 넘어갑니다"];
}

export async function handle({ method, path, origin, query = new URLSearchParams(), body = "" }, { key, origins, fetchImpl = fetch, now = Date.now }) {
  const allowed = origins.includes(origin);
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin", ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}) };
  const out = (status, b) => ({ status, headers, body: typeof b === "string" ? b : JSON.stringify(b) });
  const fail = (status, message) => out(status, { code: "RELAY-ERROR", message });
  if (method === "OPTIONS") return { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true" }, body: "" };
  if (method === "GET" && path === "/health") return out(200, { ok: true, key: !!key, version: 2 });
  if (origin && !allowed) return fail(403, "허용되지 않은 사이트입니다");

  if (method === "GET" && path === "/subway/arrivals") {
    if (!key) return fail(200, "SEOUL_KEY가 설정되지 않았습니다");
    if (subway && now() - subway.at < subwayTtl(now())) return out(200, subway.body);
    try {
      subwayPending ||= loadSubway(key, fetchImpl).finally(() => { subwayPending = null; });
      const text = await subwayPending;
      subway = { at: now(), body: text };
      return out(200, text);
    } catch (e) {
      // 오류 원문에는 키가 든 주소가 섞일 수 있어 내보내지 않는다.
      return fail(200, e?.name === "TimeoutError" ? "서울 API가 7초 안에 응답하지 않습니다" : "서울 API에 연결하지 못했습니다");
    }
  }
  // 아래 둘은 앱에서 온 요청만 받는다.
  if (method === "GET" && path === "/quotes") {
    if (!allowed) return fail(403, "앱에서만 쓸 수 있습니다");
    const range = query.get("r") || "1d", symbols = [...new Set((query.get("s") || "").split(",").filter(Boolean))];
    if (!RANGES[range] || !symbols.length || symbols.length > 20 || !symbols.every(s => SYMBOL.test(s))) return fail(400, "종목이나 기간이 올바르지 않습니다");
    return out(200, { at: now(), quotes: await Promise.all(symbols.map(s => quote(s, range, { fetchImpl, now }))) });
  }
  if (method === "POST" && path === "/calendar") {
    if (!allowed) return fail(403, "앱에서만 쓸 수 있습니다");
    try {
      const [status, text] = await calendar(body, fetchImpl);
      return status === 200 ? out(200, { ics: text }) : fail(200, text);
    } catch { return fail(200, "캘린더에 연결하지 못했습니다"); }
  }
  return fail(404, "없는 주소입니다");
}
