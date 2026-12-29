// 국내시장(금융위 일별 종가)과 미국시장(Actions가 커밋한 JSON)
import { ApiError, encKey, getJson, note, num, portalItems, requireKey } from "../net.js";
import { addDays, ymd } from "../kst.js";

const B = "https://apis.data.go.kr/1160100";
const latest = items => items.reduce((a, b) => !a || String(b.basDt) > String(a.basDt) ? b : a, null);
// V3가 400이면 V2로 한 번 더. 어느 쪽이 쓰였는지 연결 진단에 남긴다.
async function v3v2(label, v3, v2) {
  try { const r = portalItems(await getJson(v3, { label }), label); note(label, "V3 사용"); return r; }
  catch (e) {
    if (e.status !== 400 && e.status !== 404) throw e;
    const r = portalItems(await getJson(v2, { label }), label);
    note(label, `V2 폴백 사용 (V3: ${e.message})`);
    return r;
  }
}
const row = (name, it) => it && num(it.clpr) != null ? { name, date: String(it.basDt), close: num(it.clpr), change: num(it.vs), rate: num(it.fltRt) } : null;

export async function krMarket(key, codes, now = new Date()) {
  requireKey(key);
  const range = `serviceKey=${encKey(key)}&resultType=json&numOfRows=30&pageNo=1&beginBasDt=${ymd(addDays(now, -10))}&endBasDt=${ymd(addDays(now, 1))}`;
  const index = async name => {
    const s = `${range}&idxNm=${encodeURIComponent(name)}`;
    return row(name, latest((await v3v2("금융위 지수시세", `${B}/GetMarketIndexInfoService_V3/getStockMarketIndex_V3?${s}`, `${B}/GetMarketIndexInfoService_V2/getStockMarketIndex_V2?${s}`)).filter(x => !x.idxNm || x.idxNm === name)));
  };
  const stock = async code => {
    const it = latest((await v3v2("금융위 주식시세", `${B}/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3?${range}&srtnCd=${encodeURIComponent(code)}`,
      `${B}/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2?${range}&likeSrtnCd=${encodeURIComponent(code)}`)).filter(x => String(x.srtnCd).replace(/^A/, "") === code));
    return row(it?.itmsNm || code, it) || { name: code, missing: true };
  };
  const res = await Promise.allSettled([index("코스피"), index("코스닥"), ...codes.map(stock)]);
  const rows = res.map(r => r.value).filter(Boolean);
  if (!rows.some(r => !r.missing)) throw res.find(r => r.reason)?.reason || new ApiError("금융위 API가 빈 결과를 돌려줬습니다.", "EMPTY");
  return { rows, source: "금융위원회 일별 종가", failed: res.find(r => r.reason)?.reason?.message || "", at: new Date() };
}

export function parseUs(json) {
  const rows = (json?.indices || []).map(x => {
    const close = num(x?.close), prev = num(x?.prevClose);
    return x?.name && x?.date && close > 0 && prev > 0 ? { name: x.name, date: x.date.replaceAll("-", ""), close, change: close - prev, rate: (close - prev) / prev * 100 } : null;
  }).filter(Boolean);
  if (rows.length < 3) throw new ApiError("미국시장 파일이 불완전합니다. GitHub Actions 실행 결과를 확인하세요.", "INCOMPLETE");
  return { rows, source: json.source || "출처 표기 없음", updatedAt: json.updatedAt };
}
export async function usMarket(now = new Date()) {
  const r = parseUs(await getJson(`data/us-market.json?t=${Math.floor(now / 600000)}`, { label: "미국시장 파일", timeoutMs: 8000, init: { cache: "no-store" } }));
  const newest = r.rows.map(x => x.date).sort().at(-1);
  // 연휴를 감안해 5일 넘게 지난 종가면 수집이 멈춘 것으로 본다.
  return { ...r, stale: newest < ymd(addDays(now, -5)), at: now };
}
