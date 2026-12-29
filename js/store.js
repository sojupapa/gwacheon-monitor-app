// 설정 저장 (localStorage). 저장 키는 v0.3과 같아 기존 즐겨찾기가 그대로 이어진다.
import { kst } from "./kst.js";
const KEY = "gwacheon-monitor-v1";

export const DEFAULTS = {
  apiKey: "", seoulKey: "", relayUrl: "",
  voiceEnabled: false, voiceLeadMin: 20, voiceRoutes: ["7007-1"], voiceAutoBrief: false,
  commuteStart: "06:30", commuteEnd: "09:30", commuteDays: "weekday",
  refreshCommuteSec: 60, refreshNormalSec: 300,
  stockCodes: ["005930", "000660"],
  hero: { routeName: "7007-1", mobileNo: "21009", stationName: "정부과천청사역2번출구", stationId: null, routeId: null },
  stops: [
    { id: "s1", stationName: "정부과천청사역2번출구", mobileNo: "21009", stationId: null, note: "서울(여의도) 방향", pinned: true },
    { id: "s2", stationName: "수자원공사.센트레빌아스테리움", mobileNo: "21006", stationId: null, note: "서울 반대 방향 (지식정보타운·판교·용인)", pinned: false },
  ],
};
const clone = v => JSON.parse(JSON.stringify(v));

export function normalize(raw) {
  const d = clone(DEFAULTS), r = raw && typeof raw === "object" ? raw : {};
  const s = { ...d, ...r, hero: { ...d.hero, ...(r.hero || {}) } };
  if (!Array.isArray(s.voiceRoutes)) s.voiceRoutes = d.voiceRoutes;
  if (!Array.isArray(s.stockCodes)) s.stockCodes = d.stockCodes;
  s.stops = (Array.isArray(r.stops) ? r.stops : d.stops).filter(x => x && (x.mobileNo || x.stationId)).map((x, i) => ({
    ...x, id: x.id || `s${i}-${x.mobileNo || x.stationId}`, mobileNo: String(x.mobileNo ?? "").trim(),
    // 21006은 서울 방향으로 오해하기 쉬워 방향 문구를 고정한다.
    note: String(x.mobileNo) === "21006" ? d.stops[1].note : String(x.mobileNo) === "21009" ? d.stops[0].note : (x.note || ""),
  }));
  s.refreshCommuteSec = Math.max(30, Number(s.refreshCommuteSec) || 60);
  s.refreshNormalSec = Math.max(60, Number(s.refreshNormalSec) || 300);
  s.voiceLeadMin = Math.min(60, Math.max(1, Number(s.voiceLeadMin) || 20));
  return s;
}
export function load() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch { return clone(DEFAULTS); }
}
export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}
export function reset() {
  try { localStorage.removeItem(KEY); } catch { /* 무시 */ }
  return clone(DEFAULTS);
}

const mins = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
export function isCommuteTime(state, now = new Date()) {
  const k = kst(now);
  if (state.commuteDays === "weekday" && (k.dow === 0 || k.dow === 6)) return false;
  const cur = k.h * 60 + k.mi;
  return cur >= mins(state.commuteStart) && cur <= mins(state.commuteEnd);
}
// 다음 갱신까지 초. 새벽 1시~4시 반은 버스·전철이 없어 30분으로 늘려 호출 한도를 아낀다.
export function refreshSeconds(state, now = new Date()) {
  if (isCommuteTime(state, now)) return state.refreshCommuteSec;
  const k = kst(now), cur = k.h * 60 + k.mi;
  if (cur >= 60 && cur < 270) return Math.max(1800, state.refreshNormalSec);
  return state.refreshNormalSec;
}
