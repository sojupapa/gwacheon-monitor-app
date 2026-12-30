// v2에서 새로 생긴 설정. 버스·인증키 설정은 기존 저장소(gwacheon-monitor-v1)를 그대로 쓴다.
const KEY = "gwacheon-monitor-v2";
export const MODES = [["commute", "출근"], ["living", "거실"], ["frame", "액자"], ["market", "시장"], ["night", "밤"]];
const D = {
  theme: "auto", dim: 0, idleMin: 3, nightAuto: false, nightStart: "23:30", nightEnd: "06:00", marketAuto: false,
  calendars: [], ddays: [], memos: [], alarms: [], music: [], photoSec: 60, link: null, since: null, chart: "^KS11", range: "1d", suffix: {}, names: {},
};
export function normalize(r) {
  const u = { ...structuredClone(D), ...(r && typeof r === "object" ? r : {}) };
  for (const k of ["calendars", "ddays", "memos", "alarms", "music"]) if (!Array.isArray(u[k])) u[k] = [];
  u.dim = Math.min(80, Math.max(0, +u.dim || 0)); u.photoSec = Math.min(1800, Math.max(5, +u.photoSec || 60)); u.idleMin = Math.min(60, Math.max(1, +u.idleMin || 3));
  return u;
}
export function load() { try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch { return normalize(); } }
export function save(u) { try { localStorage.setItem(KEY, JSON.stringify(u)); return true; } catch { return false; } }
const mins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
export const inRange = (cur, a, b) => { a = mins(a); b = mins(b); return a <= b ? cur >= a && cur < b : cur >= a || cur < b; };
// 시간대에 맞는 홈 화면
export function autoMode(u, { commute, minute, tradingDay }) {
  if (commute) return "commute";
  if (u.nightAuto && inRange(minute, u.nightStart, u.nightEnd)) return "night";
  if (u.marketAuto && tradingDay && minute >= 540 && minute < 940) return "market";
  return "living";
}
// 백업에는 인증키, 비공개 캘린더 주소, 휴대폰 연결 열쇠를 넣지 않는다.
export function backup(state, u) {
  const { apiKey, seoulKey, ...s } = state, { calendars, link, since, ...v } = u;
  return JSON.stringify({ app: "gwacheon-monitor", version: 2, state: s, prefs: v }, null, 1);
}
export function restore(text) {
  const j = JSON.parse(text);
  if (j?.app !== "gwacheon-monitor" || !j.state || !j.prefs) throw new Error("과천 모니터 백업 파일이 아닙니다");
  for (const k of ["apiKey", "seoulKey"]) delete j.state[k];
  for (const k of ["calendars", "link", "since"]) delete j.prefs[k];
  return j;
}
