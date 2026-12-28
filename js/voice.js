// 음성 알림/설명 (Web Speech API). 브라우저 정책상 첫 발화는 사용자 제스처가 필요하다.
export const speechSupported = () =>
  typeof window !== "undefined" && "speechSynthesis" in window &&
  typeof window.SpeechSynthesisUtterance === "function";

let unlocked = false;
export const voiceUnlocked = () => unlocked;

function pickKoreanVoice() {
  try {
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.find(v => /^ko(-|_)/i.test(v.lang)) || voices.find(v => /korean|한국/i.test(v.name)) || null;
  } catch { return null; }
}

export function speak(text, { interrupt = false, rate = 1.02 } = {}) {
  if (!speechSupported() || !text) return false;
  try {
    if (interrupt) window.speechSynthesis.cancel();
    const u = new window.SpeechSynthesisUtterance(text);
    u.lang = "ko-KR";
    u.rate = rate;
    const v = pickKoreanVoice();
    if (v) u.voice = v;
    u.onstart = () => { unlocked = true; };
    window.speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}

// 설정의 "음성 테스트/활성화" 버튼(사용자 제스처)에서 호출
export function testVoice() {
  const ok = speak("과천 모니터 음성 알림이 활성화됐습니다.", { interrupt: true });
  if (ok) unlocked = true; // 사용자 제스처에서 호출되므로 재생이 허용됨
  return ok;
}

export function stopSpeaking() {
  if (!speechSupported()) return;
  try { window.speechSynthesis.cancel(); } catch { /* 무시 */ }
}

// 도착 임박 음성 워처: 같은 차량/같은 임계값은 한 번만, 버스가 지나가면 리셋
export class ArrivalAnnouncer {
  constructor() {
    this.announced = new Map(); // key -> 마지막 predictTime
  }
  reset() { this.announced.clear(); }

  // items: [{id, label, predictMin}]  leadMin: 알림 시작 분
  // 반환: 이번에 발화한 문장 배열
  check(items, leadMin, enabled) {
    const spoken = [];
    const seen = new Set();
    const thresholds = [...new Set([leadMin, 10, 5, 1].filter(t => t <= leadMin && t > 0))]
      .sort((a, b) => b - a);
    for (const it of items) {
      if (it.predictMin == null || !Number.isFinite(it.predictMin)) continue;
      seen.add(it.id);
      const prev = this.announced.get(it.id);
      // 도착시간이 크게 늘면(다음 버스로 교체 등) 리셋
      if (prev && it.predictMin > prev.lastPredict + 5) this.announced.delete(it.id);
      const rec = this.announced.get(it.id) || { done: new Set(), lastPredict: it.predictMin };
      rec.lastPredict = it.predictMin;
      rec.lastSeen = Date.now();
      this.announced.set(it.id, rec);
      // 음성이 아직 활성화(사용자 제스처)되지 않았으면 임계값을 소진하지 않는다
      if (!enabled || !unlocked) continue;
      // 현재 해당하는 가장 작은 임계값 하나만 발화하고, 지난 임계값은 모두 소진 처리
      const hit = thresholds.filter(t => it.predictMin <= t);
      if (hit.length) {
        const t = Math.min(...hit);
        if (!rec.done.has(t)) {
          thresholds.filter(x => x >= t).forEach(x => rec.done.add(x));
          const when = it.predictMin <= 0 ? "곧 도착합니다" : `${Math.round(it.predictMin)}분 후 도착합니다`;
          const sentence = `${it.label}, ${when}.`;
          if (speak(sentence)) spoken.push(sentence);
        }
      }
    }
    // 목록에서 사라진 차량은 3분 유예 후 기록 삭제 (일시적 API 누락으로 재알림 방지)
    for (const [id, rec] of [...this.announced]) {
      if (!seen.has(id) && Date.now() - (rec.lastSeen || 0) > 180000) this.announced.delete(id);
    }
    return spoken;
  }
}
