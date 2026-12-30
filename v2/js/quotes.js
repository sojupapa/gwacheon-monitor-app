// 지연 시세 (야후 파이낸스, 중계 서버 경유)
import { ApiError, getJson } from "../../js/net.js";
export const BASE = [
  { s: "^KS11", name: "코스피", d: 2 }, { s: "^KQ11", name: "코스닥", d: 2 }, { s: "KRW=X", name: "원/달러", d: 2 }, { s: "^GSPC", name: "S&P 500", d: 2 },
  { s: "^IXIC", name: "나스닥", d: 2 }, { s: "^DJI", name: "다우존스", d: 2 }, { s: "^TNX", name: "미국 10년물", d: 3, yield: true },
];
const NAMES = { "005930": "삼성전자", "000660": "SK하이닉스" };
export const RANGES = [["1d", "1일"], ["5d", "5일"], ["1mo", "1개월"], ["6mo", "6개월"], ["1y", "1년"]];
export async function loadQuotes(relay, symbols, range = "1d") {
  if (!relay) throw new ApiError("중계 서버 주소가 없습니다.", "NO_RELAY");
  const j = await getJson(`${relay.replace(/\/+$/, "")}/quotes?r=${range}&s=${symbols.map(encodeURIComponent).join(",")}`, { label: "지연 시세(중계)", timeoutMs: 12000 });
  if (j.code === "RELAY-ERROR") throw new ApiError(`시세: ${j.message}`, "RELAY");
  return new Map(j.quotes.filter(q => !q.error).map(q => [q.s, q]));
}
// 종목코드는 코스피(.KS)를 먼저, 없으면 코스닥(.KQ)으로 찾는다.
export async function board(relay, codes, names = {}, suffix = {}) {
  const want = [...BASE, ...codes.map(c => ({ code: c, s: `${c}${suffix[c] || ".KS"}`, name: names[c] || NAMES[c] || c, d: 0 }))];
  const got = await loadQuotes(relay, want.map(w => w.s));
  const miss = want.filter(w => w.code && !got.has(w.s) && !suffix[w.code]);
  if (miss.length) for (const [k, v] of await loadQuotes(relay, miss.map(w => `${w.code}.KQ`))) { got.set(k, v); const w = miss.find(x => `${x.code}.KQ` === k); w.s = k; suffix[w.code] = ".KQ"; }
  const rows = want.map(w => ({ ...w, ...(got.get(w.s) || { missing: true }) })).map(r => r.missing ? r : { ...r, ...diff(r) });
  if (!rows.some(r => !r.missing)) throw new ApiError("야후 파이낸스가 시세를 주지 않았습니다.", "EMPTY");
  return rows;
}
export function diff(r) {
  const change = r.prev ? r.price - r.prev : null;
  return { change, rate: r.prev ? change / r.prev * 100 : null };
}
export const isOpen = (r, now = Date.now()) => r.open && r.close && now / 1000 >= r.open && now / 1000 < r.close + 1200;
export function chartPath(points, w, h, pad = 3) {
  if (!points || points.length < 2) return null;
  const v = points.map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), k = hi - lo || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, pad + (1 - (p[1] - lo) / k) * (h - pad * 2)]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  return { line, area: `${line}L${w} ${h}L0 ${h}Z`, lo, hi, y: val => pad + (1 - (val - lo) / k) * (h - pad * 2) };
}
