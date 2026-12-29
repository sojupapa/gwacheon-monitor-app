// 네트워크 공통 계층: 시간 초과, 오류 해석, 호출 합치기, 호출 수 집계, 연결 진단 기록
import { ymd } from "./kst.js";

export class ApiError extends Error {
  constructor(message, code, status) { super(message); this.name = "ApiError"; this.code = code; this.status = status; }
}

export const num = v => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// 인코딩 키를 붙여넣어도 이중 인코딩되지 않게 한 번만 인코딩한다.
export const encKey = k => {
  const t = String(k || "").trim();
  try { return encodeURIComponent(/%[0-9a-f]{2}/i.test(t) ? decodeURIComponent(t) : t); }
  catch { return encodeURIComponent(t); }
};
export function requireKey(key) {
  if (!key) throw new ApiError("공공데이터 인증키가 없습니다. 설정에서 입력하세요.", "NO_KEY");
}

// ---- 연결 진단 (키 값은 절대 기록하지 않는다) ----
export const diagnostics = new Map(); // 이름 → { ok, at, ms, message, note, lastOkAt }
export function note(label, text) {
  diagnostics.set(label, { ...(diagnostics.get(label) || {}), note: text });
}
function record(label, ok, ms, message) {
  const prev = diagnostics.get(label) || {};
  diagnostics.set(label, { ...prev, ok, ms, message, at: Date.now(), lastOkAt: ok ? Date.now() : prev.lastOkAt });
}

// ---- 하루 호출 수 (이 기기 기준) ----
const COUNT_KEY = "gwacheon-monitor-calls";
let counts = null;
export function callCounts() {
  const today = ymd();
  if (!counts || counts.day !== today) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(COUNT_KEY)); } catch { /* 저장소를 못 쓰는 환경 */ }
    counts = saved?.day === today ? saved : { day: today, n: {} };
  }
  return counts.n;
}
function count(label) {
  const n = callCounts();
  n[label] = (n[label] || 0) + 1;
  try { localStorage.setItem(COUNT_KEY, JSON.stringify(counts)); } catch { /* 무시 */ }
}

function authHelp(status) {
  return status === 403
    ? "이 API의 활용신청 승인을 확인하세요. 방금 승인됐다면 최대 1시간 걸립니다."
    : "인증키(디코딩 키)와 활용신청 승인을 확인하세요.";
}
const LIMIT = /LIMITED_NUMBER_OF_SERVICE_REQUESTS|한도|EXCEEDS/i;

function gatewayError(label, status, reason) {
  if (LIMIT.test(reason) || status === 429)
    return new ApiError(`${label}: 오늘 호출 한도를 넘었습니다. 자정 이후 풀리며, data.go.kr에서 트래픽 증설을 신청할 수 있습니다.`, "LIMIT", status);
  const auth = status === 401 || status === 403 || /KEY|ACCESS_DENIED|PERMISSION/i.test(reason);
  return new ApiError(`${label}: ${reason || `HTTP ${status}`}${auth ? `. ${authHelp(status)}` : ""}`, auth ? "AUTH" : "HTTP", status);
}

const inflight = new Map();
// 같은 주소를 동시에 부르면 한 번만 호출한다.
export function getJson(url, opts = {}) {
  if (inflight.has(url)) return inflight.get(url);
  const p = doFetch(url, opts).finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

async function doFetch(url, { label = "데이터", timeoutMs = 12000, init = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  count(label);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 아래에서 처리 */ }
    if (!json) {
      // 인증 오류는 JSON을 요청해도 XML로 올 수 있다.
      const tag = n => text.match(new RegExp(`<${n}>([^<]+)</${n}>`))?.[1];
      const reason = [tag("errMsg"), tag("returnAuthMsg")].filter(Boolean).join(" ");
      if (reason || !res.ok) throw gatewayError(label, res.status, reason);
      throw new ApiError(`${label}: 응답 형식이 올바르지 않습니다 (HTTP ${res.status}).`, "PARSE", res.status);
    }
    const cmm = json?.OpenAPI_ServiceResponse?.cmmMsgHeader;
    if (cmm?.errMsg || cmm?.returnAuthMsg)
      throw gatewayError(label, res.status, [cmm.errMsg, cmm.returnAuthMsg].filter(Boolean).join(" "));
    if (!res.ok) {
      const h = json?.response?.header;
      throw gatewayError(label, res.status, h?.resultMsg ? `HTTP ${res.status} ${h.resultMsg} (코드 ${h.resultCode})` : "");
    }
    record(label, true, Date.now() - t0, "정상");
    return json;
  } catch (e) {
    const err = e instanceof ApiError ? e
      : e?.name === "AbortError" ? new ApiError(`${label}: ${Math.round(timeoutMs / 1000)}초 안에 응답이 없습니다.`, "TIMEOUT")
      : new ApiError(`${label}: 연결하지 못했습니다. 인터넷 연결이나 상대 서버 상태를 확인하세요.`, "NETWORK");
    record(label, false, Date.now() - t0, err.message);
    throw err;
  } finally { clearTimeout(timer); }
}

// data.go.kr 표준 응답(response.header/body.items.item) 해석
export function portalItems(json, label, okCodes = ["00", "0", "000"]) {
  const h = json?.response?.header ?? json?.header;
  if (h?.resultCode != null && !okCodes.includes(String(h.resultCode))) {
    if (String(h.resultCode) === "03") return []; // NODATA
    const err = gatewayError(label, 200, `${h.resultMsg || "오류"} (코드 ${h.resultCode})`);
    record(label, false, null, err.message);
    throw err;
  }
  const body = json?.response?.body ?? json?.body;
  const items = body?.items?.item ?? body?.items;
  if (Array.isArray(items)) return items;
  return items && typeof items === "object" && Object.keys(items).length ? [items] : [];
}

// 브라우저 저장소 캐시 (시간표, 노선 정류장처럼 잘 안 바뀌는 것만)
export const diskCache = {
  get(key, maxAgeMs) {
    try {
      const v = JSON.parse(localStorage.getItem(`gm-cache:${key}`));
      return v && Date.now() - v.at < maxAgeMs ? v.data : null;
    } catch { return null; }
  },
  set(key, data) {
    try { localStorage.setItem(`gm-cache:${key}`, JSON.stringify({ at: Date.now(), data })); } catch { /* 용량 초과 등 무시 */ }
  },
};
