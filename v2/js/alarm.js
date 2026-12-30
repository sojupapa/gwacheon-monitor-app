// 알람과 타이머. 앱이 켜져 있는 동안만 울린다.
import { kst, ymd } from "../../js/kst.js";
import { isDayOff } from "./calendar.js";
const p2 = n => String(n).padStart(2, "0");
export const hhmm = d => { const k = kst(d); return `${p2(k.h)}:${p2(k.mi)}`; };
export const REPEAT = { once: "한 번", daily: "매일", weekday: "평일(공휴일 제외)", weekend: "주말·공휴일" };
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
export const repeatText = a => Array.isArray(a.days) && a.days.length ? `매주 ${a.days.map(d => DAYS[d]).join("·")}` : a.date ? `${+a.date.slice(4, 6)}월 ${+a.date.slice(6)}일` : REPEAT[a.repeat] || "한 번";
export function due(a, now = new Date()) {
  if (!a.on || a.time !== hhmm(now)) return false;
  const today = ymd(now);
  if (a.last === today + a.time) return false;
  if (a.date) return a.date === today;
  if (Array.isArray(a.days) && a.days.length) return a.days.includes(kst(now).dow);
  return a.repeat === "weekday" ? !isDayOff(today) : a.repeat === "weekend" ? isDayOff(today) : true;
}
let ctx = null, ringing = null;
export function unlockAudio() { try { ctx ||= new AudioContext(); ctx.resume(); } catch { /* 소리를 못 내는 환경 */ } }
export const audioReady = () => ctx?.state === "running";
export function chime(volume = 0.5, notes = [784, 988, 1175]) {
  if (!audioReady()) return false;
  notes.forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.17;
    o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume * 0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 1);
  });
  return true;
}
export function ring(volume) { stopRing(); chime(volume); const t0 = Date.now(); ringing = setInterval(() => Date.now() - t0 > 180000 ? stopRing() : chime(volume), 1600); }
export function stopRing() { clearInterval(ringing); ringing = null; }
