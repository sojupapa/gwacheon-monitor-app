// 말로 한 명령을 해석한다. 결과: { type, ... } 또는 null
import { ymd, kst } from "../../js/kst.js";
import { shift, dowOf } from "./calendar.js";
const KN = { 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12, 스무: 20, 이십: 20, 삼십: 30, 십오: 15, 십: 10, 오: 5, 일: 1, 이: 2, 삼: 3 };
const num = s => /^\d+$/.test(s) ? +s : KN[s] ?? null;
const N = "(\\d+|열한|열두|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|이십|삼십|십오|십|오|일|이|삼)";
const VIEWS = [["transit", /교통|버스.*화면|지도/], ["weather", /날씨.*(화면|열)/], ["calendar", /달력|캘린더/], ["market", /(시장|주식|주가).*(화면|열|보여)/], ["photo", /사진/], ["memo", /메모.*(화면|열|보여)/], ["alarm", /알람.*(화면|열|보여|목록)/], ["settings", /설정/], ["home", /홈|처음/]];
export function parseTime(t, now = new Date()) {
  const m = t.match(new RegExp(`(오전|아침|새벽|오후|저녁|밤|낮)?\\s*${N}\\s*시(?:\\s*(반|${N}\\s*분))?`));
  if (!m) return null;
  let h = num(m[2]); const mi = !m[3] ? 0 : m[3] === "반" ? 30 : num(m[4]);
  if (h == null || h > 23 || mi == null || mi > 59) return null;
  if (/오후|저녁|밤|낮/.test(m[1] || "") && h < 12 && !(m[1] === "낮" && h >= 10)) h += 12;
  else if (/오전|새벽|아침/.test(m[1] || "") && h === 12) h = 0;
  else if (/밤/.test(m[1] || "") && h === 12) h = 0;
  let date = ymd(now), fixed = false;
  if (/모레/.test(t)) { date = shift(date, 2); fixed = true; } else if (/내일/.test(t)) { date = shift(date, 1); fixed = true; }
  const k = kst(now), cur = k.h * 60 + k.mi;
  if (!m[1] && /깨워|기상/.test(t) && h >= 4 && h < 12) { if (!fixed && h * 60 + mi <= cur) date = shift(date, 1); } // 깨우는 시각은 아침으로 본다
  else if (!fixed && h * 60 + mi <= cur) {
    if (!m[1] && h < 12 && (h + 12) * 60 + mi > cur) h += 12; // "7시"라고만 했으면 다가오는 7시
    else { date = shift(date, 1); }
  }
  return { time: `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`, date };
}
export function parse(raw, now = new Date()) {
  const t = String(raw || "").trim().replace(/[.?!]/g, "");
  if (!t) return null;
  if (/(조용|그만|멈춰|중지|꺼\s*줘?)/.test(t) && !/화면/.test(t) && t.length < 12) return { type: "stop" };
  let m = t.match(new RegExp(`${N}\\s*(시간|분|초)(?:\\s*${N}\\s*분)?\\s*(?:뒤|후|있다가|타이머|동안)`));
  if (m) { const u = { 시간: 3600, 분: 60, 초: 1 }[m[2]], label = clean(t.replace(m[0], "").replace(/타이머|맞춰|시작/g, "")); return { type: "timer", seconds: num(m[1]) * u + (m[3] ? num(m[3]) * 60 : 0), label }; }
  if (/깨워|알람|알려\s*줘|알림/.test(t)) {
    const at = parseTime(t, now);
    if (at) {
      const w = t.match(/매주\s*([일월화수목금토])요일/), repeat = /매일/.test(t) ? "daily" : /평일/.test(t) ? "weekday" : /주말/.test(t) ? "weekend" : null;
      if ((w || repeat) && !/오전|아침|새벽|오후|저녁|밤|낮/.test(t)) { const hr = t.match(new RegExp(`${N}\\s*시`)); const h = num(hr[1]); at.time = `${String(h).padStart(2, "0")}${at.time.slice(2)}`; }
      const label = clean(t.replace(/매주\s*[일월화수목금토]요일|매일|평일(마다|에)?|주말(마다|에)?|내일|모레|오늘/g, "").replace(new RegExp(`(오전|아침|새벽|오후|저녁|밤|낮)?\\s*${N}\\s*시(\\s*(반|${N}\\s*분))?(에|마다)?`), "").replace(/알람|알림|깨워|맞춰|설정|해/g, ""));
      return { type: "alarm", time: at.time, ...(w ? { days: ["일월화수목금토".indexOf(w[1])] } : repeat ? { repeat } : { date: at.date }), label };
    }
  }
  m = t.match(/^(.*?)(?:이라고|라고)?\s*메모(?:해|에\s*(?:적어|추가해)|\s*추가해?)?\s*(?:줘|둬)?$/) || t.match(/^메모(?:에|로)?\s+(.+?)(?:\s*(?:적어|추가해|써|해)?\s*(?:줘|둬))?$/);
  if (m?.[1]?.trim()) return { type: "memo", text: m[1].trim() };
  if (/밤\s*화면|불\s*꺼|화면\s*꺼|잘\s*자/.test(t)) return { type: "night" };
  if (/출근\s*(모드|화면)/.test(t)) return { type: "mode", mode: "commute" };
  if (/거실\s*(모드|화면)/.test(t)) return { type: "mode", mode: "living" };
  if (/액자/.test(t)) return { type: "mode", mode: "frame" };
  if (/시장\s*(모드|화면)|투자/.test(t)) return { type: "mode", mode: "market" };
  for (const [view, re] of VIEWS) if (re.test(t) && /(열|보여|화면|가\s*줘|가자|으로|로\s*가)/.test(t)) return { type: "view", view };
  if (/새로\s*고침|갱신/.test(t)) return { type: "refresh" };
  if (/지하철|4호선|사호선|전철/.test(t)) return { type: "ask", about: "train" };
  if (/버스/.test(t)) return { type: "ask", about: "bus" };
  if (/날씨|비\s*와|눈\s*와|우산|기온|몇\s*도|추워|더워/.test(t)) return { type: "ask", about: "weather", day: /내일/.test(t) ? 1 : 0 };
  if (/일정|약속|스케줄/.test(t)) return { type: "ask", about: "agenda", day: /모레/.test(t) ? 2 : /내일/.test(t) ? 1 : 0 };
  if (/코스피|코스닥|환율|달러|나스닥|주가|시장|주식/.test(t)) return { type: "ask", about: "market" };
  if (/몇\s*시|시간\s*알려/.test(t)) return { type: "ask", about: "time" };
  if (/며칠|무슨\s*요일|날짜/.test(t)) return { type: "ask", about: "date" };
  if (/브리핑|읽어/.test(t)) return { type: "brief" };
  return null;
}
const clean = s => s.replace(/(알려|해|맞춰)?\s*(줘|주세요|줄래)$/g, "").replace(/\s+/g, " ").replace(/^\s*(에|뒤에|후에)\s+/, "").trim();
export { dowOf };
