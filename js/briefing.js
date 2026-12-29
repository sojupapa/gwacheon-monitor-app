// 읽어주기 문장. 딱 세 가지만 읽는다: 대표 버스, 4호선 서울 방향, 등교·하교 시간대 비/눈.
import { addDays, kst, ymd } from "./kst.js";

const KIND = { rain: "비", snow: "눈", mixed: "비나 눈" };
export function precipKind(h) {
  if (h?.pty == null) return null;
  return { 1: "rain", 2: "mixed", 3: "snow", 4: "rain", 5: "rain", 6: "mixed", 7: "snow" }[h.pty] || null;
}
// 양끝 시각 포함. 예보가 없으면 null
export function precipWindow(hours, date, from, to) {
  const hs = (hours || []).filter(h => h.date === date && h.h >= from && h.h <= to && (h.pty != null || h.pop != null));
  if (!hs.length) return null;
  const kinds = new Set(hs.map(precipKind).filter(Boolean));
  const pops = hs.map(h => h.pop).filter(v => v != null);
  const wet = hs.filter(precipKind).map(h => h.h);
  return {
    kind: kinds.has("mixed") || kinds.size > 1 ? "mixed" : [...kinds][0] || null,
    pop: pops.length ? Math.max(...pops) : null, from: wet[0] ?? null, to: wet.at(-1) ?? null,
    temp: hs.find(h => h.temp != null)?.temp ?? null, partial: hs.length < to - from + 1,
  };
}
// 화면과 음성이 같은 두 시간대를 쓴다. 지난 시간대는 내일로 넘긴다.
export function schoolWindows(hours, now = new Date()) {
  const h = kst(now).h, tomorrow = addDays(now, 1);
  const make = (key, name, spoken, from, to, isToday) => ({
    key, name, spoken, day: isToday ? "오늘" : "내일", from, to, win: precipWindow(hours, ymd(isToday ? now : tomorrow), from, to), isToday,
  });
  const go = make("go", "등교·출근", "등교와 출근 시간 7시부터 9시", 7, 9, h < 9 || (h === 9 && kst(now).mi === 0));
  const back = make("back", "하교", "하교 시간 오후 4시 전후", 15, 17, h < 17 || (h === 17 && kst(now).mi === 0));
  return !go.isToday && back.isToday ? [back, go] : [go, back];
}
const clockWord = h => h < 12 ? `오전 ${h}시` : h === 12 ? "낮 12시" : `오후 ${h - 12}시`;
function windowSentence({ day, spoken, win }) {
  const head = `${day} ${spoken}에는`;
  if (!win) return `${head} 비나 눈 예보를 확인할 수 없습니다.`;
  const pop = win.pop != null ? ` 강수확률은 최대 ${Math.round(win.pop)}퍼센트입니다.` : "";
  if (win.kind) return `${head} ${KIND[win.kind]} 예보가 있습니다. ${clockWord(win.from)}${win.to !== win.from ? `부터 ${clockWord(win.to)}까지` : ""}입니다.${pop}`;
  return `${head} 비나 눈 예보가 없습니다.${pop}`;
}
export const kindText = k => KIND[k] || "";

const minWord = m => m <= 0 ? "곧" : `${m}분 후`;
// bus: { routeName, buses:[{min, away, near}], error }, train: { mode, up:[...], error }, hours
export function buildBriefing({ bus, train, hours }, now = new Date()) {
  const out = [];
  if (bus) {
    const [a, b] = bus.buses || [];
    if (bus.error) out.push(`${bus.routeName}번 버스 정보를 불러오지 못했습니다.`);
    else if (!a) out.push(`${bus.routeName}번 버스는 지금 오고 있는 차가 없습니다.`);
    else {
      out.push(`${bus.routeName}번 버스는 ${minWord(a.min)} 도착 예정입니다.`);
      if (a.away > 0) out.push(`지금 ${a.away}정거장 전${a.near ? `, ${a.near.replace(/[.·]/g, " ")} 부근` : ""}입니다.`);
      out.push(b ? `다음 버스는 ${b.min}분 후입니다.` : "그다음 버스 정보는 아직 없습니다.");
    }
  }
  const t = train?.up?.[0];
  if (!train || train.mode === "none") out.push("4호선 서울 방향 열차 정보는 확인할 수 없습니다.");
  else if (!t) out.push("4호선 서울 방향은 도착 예정 열차가 없습니다.");
  else if (train.mode === "timetable") out.push(`4호선 서울 방향은 시간표로 ${minWord(t.min)} ${t.dest ? `${t.dest}행 ` : ""}열차가 있습니다. 실시간 정보는 아닙니다.`);
  else out.push(`4호선 서울 방향 ${t.dest ? `${t.dest}행 ` : ""}열차는 ${t.here ? `지금 역에 ${t.here === "진입 중" ? "들어오고 있습니다" : t.here === "도착" ? "도착해 있습니다" : "출발했습니다"}` : t.min != null ? `${minWord(t.min)} 도착 예정입니다` : t.away > 0 ? `${t.away}역 전, ${t.at}역에 있습니다` : "위치만 확인됩니다"}${!t.here && t.min != null && t.at ? `. 지금 ${t.at}역입니다` : ""}.`);
  for (const w of schoolWindows(hours, now)) out.push(windowSentence(w));
  return out.join(" ");
}
