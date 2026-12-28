// 설정/즐겨찾기 저장 (localStorage 전용, 인증키는 기기 밖으로 나가지 않음)
const KEY = "gwacheon-monitor-v1";

export const DEFAULTS = {
  apiKey: "",
  seoulKey: "",            // 서울 열린데이터광장 지하철 실시간 도착 키 (선택)
  voiceEnabled: false,     // 음성 알림 켜기/끄기
  voiceLeadMin: 20,        // 도착 몇 분 전부터 알릴지
  voiceRoutes: ["7007-1"], // 음성 워칭 교통편 (버스번호, "4호선" 포함 가능)
  voiceAutoBrief: false,   // 갱신 시 자동 음성 설명 (기본 꺼짐)
  commuteStart: "06:30",
  commuteEnd: "09:30",
  commuteDays: "weekday",
  refreshCommuteSec: 60,
  refreshNormalSec: 300,
  stockCodes: ["005930", "000660"],
  // 대표 버스: 7007-1, 정부과천청사역2번출구(21009) 서울/여의도 방향
  hero: { routeName: "7007-1", mobileNo: "21009", stationName: "정부과천청사역2번출구", stationId: null, routeId: null },
  stops: [
    { id: "s1", stationName: "정부과천청사역2번출구", mobileNo: "21009", stationId: null,
      note: "서울(여의도) 방향 흐름 · 7007-1/3030 등", pinned: true, routeFilter: "" },
    { id: "s2", stationName: "수자원공사.센트레빌아스테리움", mobileNo: "21006", stationId: null,
      note: "서울 반대 방향(지식정보타운·용인 방향) 흐름", pinned: false, routeFilter: "" },
  ],
};

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    return { ...structuredClone(DEFAULTS), ...parsed,
             hero: { ...DEFAULTS.hero, ...(parsed.hero || {}) },
             voiceRoutes: Array.isArray(parsed.voiceRoutes) ? parsed.voiceRoutes : [...DEFAULTS.voiceRoutes] };
  } catch { return structuredClone(DEFAULTS); }
}

export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 저장 실패 무시 */ }
}

export function reset() {
  localStorage.removeItem(KEY);
  return structuredClone(DEFAULTS);
}

export function isCommuteTime(state, now = new Date()) {
  const day = now.getDay();
  if (state.commuteDays === "weekday" && (day === 0 || day === 6)) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = state.commuteStart.split(":").map(Number);
  const [eh, em] = state.commuteEnd.split(":").map(Number);
  return cur >= sh * 60 + sm && cur <= eh * 60 + em;
}
