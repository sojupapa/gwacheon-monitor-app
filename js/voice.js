// 음성 (Web Speech API). 브라우저 정책상 화면을 한 번 눌러야 소리가 난다.
let unlocked = false;
export const supported = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
export const isUnlocked = () => unlocked;
export const setUnlocked = v => { unlocked = v; }; // 테스트용

function koreanVoice() {
  try { return window.speechSynthesis.getVoices().find(v => /^ko([-_]|$)/i.test(v.lang)) || null; } catch { return null; }
}
export function speak(text, { interrupt = false, volume = 1 } = {}) {
  if (!supported() || !text) return false;
  try {
    if (interrupt) window.speechSynthesis.cancel();
    // 긴 문장은 안드로이드에서 중간에 끊길 수 있어 문장 단위로 나눠 읽는다.
    for (const part of text.match(/[^.]+\.?/g) || [text]) {
      if (!part.trim()) continue;
      const u = new window.SpeechSynthesisUtterance(part.trim());
      u.lang = "ko-KR"; u.volume = volume;
      const v = koreanVoice(); if (v) u.voice = v;
      window.speechSynthesis.speak(u);
    }
    return true;
  } catch { return false; }
}
export const stop = () => { try { window.speechSynthesis.cancel(); } catch { /* 무시 */ } };
// 사용자가 버튼이나 화면을 누른 순간에만 부른다.
export function unlock(text) {
  const ok = text ? speak(text, { interrupt: true }) : speak(" ", { volume: 0 }) || supported();
  if (ok) unlocked = true;
  return ok;
}

// 접근 알림. 같은 차량의 같은 단계는 한 번만 말한다.
const GRACE = 180000; // 잠깐 사라진 차량은 3분까지 같은 차량으로 본다
export class Announcer {
  constructor(say = speak) { this.seen = new Map(); this.say = say; }
  reset() { this.seen.clear(); }
  // items: [{ id, label, min, steps }]
  check(items, { active }, now = Date.now()) {
    const said = [];
    for (const it of items) {
      if (it.min == null || !it.id) continue;
      let r = this.seen.get(it.id);
      if (!r || it.min > r.min + 10 || now - r.at > GRACE) r = { done: Infinity };
      r.min = it.min; r.at = now; this.seen.set(it.id, r);
      if (!active) continue; // 음성이 꺼져 있거나 잠겨 있으면 단계를 소모하지 않는다
      const hit = Math.min(...it.steps.filter(s => it.min <= s));
      if (hit >= r.done || hit === Infinity) continue;
      const line = it.text ? `${it.label} ${it.text}` : `${it.label} ${it.min <= 0 ? "곧 도착합니다" : `${it.min}분 후 도착합니다`}.`;
      if (this.say(line)) { r.done = hit; said.push(line); }
    }
    for (const [id, r] of this.seen) if (now - r.at > GRACE) this.seen.delete(id);
    return said;
  }
}
export const steps = lead => [...new Set([lead, 10, 5, 1])].filter(s => s <= lead).sort((a, b) => b - a);
