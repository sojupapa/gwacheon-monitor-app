// 서울 지하철 API 중계의 공통 부분. NAS(server.mjs)와 Cloudflare Worker(worker.mjs)가 함께 쓴다.
// 역 하나만 조회할 수 있고 주소를 넘겨받지 않으므로, 남이 다른 용도로 쓸 수 없다.
const UPSTREAM = "http://swopenapi.seoul.go.kr/api/subway";
// 여러 기기가 동시에 불러도 아침(6~10시)에는 40초, 그 외에는 110초에 한 번만 서울 API를 부른다.
// 하루 한도 1,000회를 넘지 않게 하기 위함이다.
const ttl = t => { const h = new Date(t + 9 * 3600_000).getUTCHours(); return h >= 6 && h < 10 ? 40_000 : 110_000; };
let cache = null, pending = null;
export const resetCache = () => { cache = null; pending = null; };

async function load(key, fetchImpl) {
  const url = `${UPSTREAM}/${encodeURIComponent(key)}/json/realtimeStationArrival/0/30/${encodeURIComponent("정부과천청사")}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(7000) });
  const json = await res.json();
  if (!json.realtimeArrivalList && !json.errorMessage && !json.code) throw new Error("format");
  return JSON.stringify(json);
}
export async function handle({ method, path, origin }, { key, origins, fetchImpl = fetch, now = Date.now }) {
  const allowed = origins.includes(origin);
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin", ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}) };
  const out = (status, body) => ({ status, headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  if (method === "OPTIONS") return { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Private-Network": "true" }, body: "" };
  if (method !== "GET") return out(405, { code: "RELAY-ERROR", message: "GET만 지원합니다" });
  if (path === "/health") return out(200, { ok: true, key: !!key, cachedAt: cache ? new Date(cache.at).toISOString() : null });
  if (path !== "/subway/arrivals") return out(404, { code: "RELAY-ERROR", message: "없는 주소입니다" });
  if (origin && !allowed) return out(403, { code: "RELAY-ERROR", message: "허용되지 않은 사이트입니다" });
  if (!key) return out(200, { code: "RELAY-ERROR", message: "SEOUL_KEY가 설정되지 않았습니다" });
  if (cache && now() - cache.at < ttl(now())) return out(200, cache.body);
  try {
    pending ||= load(key, fetchImpl).finally(() => { pending = null; });
    const body = await pending;
    cache = { at: now(), body };
    return out(200, body);
  } catch (e) {
    // 오류 원문에는 키가 든 주소가 섞일 수 있어 내보내지 않는다.
    return out(200, { code: "RELAY-ERROR", message: e?.name === "TimeoutError" ? "서울 API가 7초 안에 응답하지 않습니다" : "서울 API에 연결하지 못했습니다" });
  }
}
