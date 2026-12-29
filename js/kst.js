// 모든 시각은 기기 시간대와 무관하게 한국시간(KST)으로 계산한다.
const OFFSET = 9 * 3600 * 1000;
const p2 = n => String(n).padStart(2, "0");

export function kst(date = new Date()) {
  const s = new Date(date.getTime() + OFFSET);
  return {
    y: s.getUTCFullYear(), mo: s.getUTCMonth() + 1, d: s.getUTCDate(),
    h: s.getUTCHours(), mi: s.getUTCMinutes(), s: s.getUTCSeconds(), dow: s.getUTCDay(),
  };
}
export const ymd = (date = new Date()) => { const k = kst(date); return `${k.y}${p2(k.mo)}${p2(k.d)}`; };
export const hm = (date = new Date()) => { const k = kst(date); return `${p2(k.h)}:${p2(k.mi)}`; };
export const addDays = (date, n) => new Date(date.getTime() + n * 86400000);
export const addMin = (date, n) => new Date(date.getTime() + n * 60000);
export const DOW = ["일", "월", "화", "수", "목", "금", "토"];

// "2026-12-29 08:56:15.363" 또는 "20261229085615" 형식의 한국시간 문자열 → Date
export function parseKst(text) {
  const m = String(text ?? "").match(/^(\d{4})-?(\d{2})-?(\d{2})[ T]?(\d{2}):?(\d{2}):?(\d{2})?/);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - OFFSET;
  return Number.isFinite(t) ? new Date(t) : null;
}
// "20261229" → "12/29 (화)"
export function dayLabel(s) {
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)));
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} (${DOW[d.getUTCDay()]})`;
}
