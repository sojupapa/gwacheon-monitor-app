// 음력, 공휴일, 디데이, 캘린더(ICS) 해석
import { kst, ymd } from "../../js/kst.js";

const DANGI = new Intl.DateTimeFormat("ko-KR-u-ca-dangi", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric" });
export const dateOf = s => new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), 3)); // 한국시간 정오
export const shift = (s, n) => ymd(new Date(+dateOf(s) + n * 86400000));
export const dowOf = s => dateOf(s).getUTCDay();
export const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
export function lunar(s) {
  try {
    const p = Object.fromEntries(DANGI.formatToParts(dateOf(s)).map(x => [x.type, x.value]));
    const leap = /\D/.test(p.month), m = parseInt(String(p.month).replace(/\D/g, ""), 10), d = parseInt(p.day, 10);
    return m && d ? { m, d, leap } : null;
  } catch { return null; }
}
export const lunarText = s => { const l = lunar(s); return l ? `음력 ${l.leap ? "윤" : ""}${l.m}월 ${l.d}일` : ""; };

// 관공서의 공휴일에 관한 규정 (2026년 4월 개정, 노동절·제헌절 포함). 선거일과 임시공휴일은 들어 있지 않다.
const FIXED = [["0101", "새해 첫날", 0], ["0301", "삼일절", 1], ["0501", "노동절", 1], ["0505", "어린이날", 1], ["0606", "현충일", 0], ["0717", "제헌절", 1], ["0815", "광복절", 1], ["1003", "개천절", 1], ["1009", "한글날", 1], ["1225", "성탄절", 1]];
const cache = new Map();
export function holidays(year) {
  if (cache.has(year)) return cache.get(year);
  const map = new Map(), subs = [];
  const add = (s, name) => map.set(s, map.has(s) ? `${map.get(s)}, ${name}` : name);
  for (const [md, name, sub] of FIXED) { const s = year + md; add(s, name); if (sub) subs.push([s, name, "satsun"]); }
  for (let s = `${year}0101`; s.startsWith(year); s = shift(s, 1)) {
    const l = lunar(s);
    if (!l || l.leap) continue;
    const big = l.m === 1 && l.d === 1 ? "설날" : l.m === 8 && l.d === 15 ? "추석" : "";
    if (big) { add(shift(s, -1), `${big} 연휴`); add(s, big); add(shift(s, 1), `${big} 연휴`); subs.push([s, big, "three"]); }
    if (l.m === 4 && l.d === 8) { add(s, "부처님오신날"); subs.push([s, "부처님오신날", "satsun"]); }
  }
  // 대체공휴일: 주말(설·추석은 일요일)이나 다른 공휴일과 겹치면 다음 첫 평일
  subs.sort((a, b) => a[0].localeCompare(b[0]));
  const taken = new Set();
  for (const [s, name, kind] of subs) {
    const days = kind === "three" ? [shift(s, -1), s, shift(s, 1)] : [s];
    let clash = days.some(d => dowOf(d) === 0 || (kind === "satsun" && dowOf(d) === 6));
    if (!clash && days.some(d => map.get(d)?.includes(", ") && dowOf(d) !== 6 && !taken.has(d))) { clash = true; days.forEach(d => taken.add(d)); }
    if (!clash) continue;
    let d = shift(days.at(-1), 1);
    while (map.has(d) || dowOf(d) === 0 || dowOf(d) === 6) d = shift(d, 1);
    add(d, `대체공휴일(${name})`);
  }
  cache.set(year, map);
  return map;
}
export const holiday = s => holidays(s.slice(0, 4)).get(s) || "";
export const isDayOff = s => dowOf(s) === 0 || dowOf(s) === 6 || !!holiday(s);

// 디데이: { id, name, date: "YYYYMMDD", type: "once"|"yearly"|"lunar"|"since" }
export function dday(item, today = ymd()) {
  if (item.type === "since") { const n = daysBetween(item.date, today) + 1; return n > 0 ? { text: `${n.toLocaleString("ko-KR")}일째`, days: 0, since: n } : { text: `D-${1 - n}`, days: 1 - n }; }
  let next = item.date;
  if (item.type === "yearly") {
    const on = y => { const s = y + item.date.slice(4); return ymd(dateOf(s)) === s ? s : `${y}0301`; }; // 2월 29일
    next = on(today.slice(0, 4)); if (next < today) next = on(String(+today.slice(0, 4) + 1));
  } else if (item.type === "lunar") {
    const l = { m: +item.date.slice(4, 6), d: +item.date.slice(6, 8) };
    next = today; let i = 0;
    for (; i < 400; i++, next = shift(next, 1)) {
      const x = lunar(next);
      if (!x || x.leap) continue;
      if (x.m === l.m && x.d === l.d) break;
      if (l.d === 30 && x.m === l.m && x.d === 29 && lunar(shift(next, 1)).m !== l.m) break; // 그믐이 29일인 해
    }
    if (i === 400) return null;
  }
  const n = daysBetween(today, next);
  return n < 0 ? { text: `D+${-n}`, days: n, date: next } : { text: n === 0 ? "오늘" : `D-${n}`, days: n, date: next };
}

// ICS → [{ day, end, time, sort, title, place, color }] (기간 안의 날짜별 일정)
export function parseIcs(ICAL, text, from, to, color) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) { const id = tz.getFirstPropertyValue("tzid"); if (id && !ICAL.TimezoneService.has(id)) ICAL.TimezoneService.register(tz); }
  const groups = new Map();
  for (const c of root.getAllSubcomponents("vevent")) {
    const uid = c.getFirstPropertyValue("uid") || Math.random();
    if (!groups.has(uid)) groups.set(uid, { main: null, ex: [] });
    c.hasProperty("recurrence-id") ? groups.get(uid).ex.push(c) : groups.get(uid).main = c;
  }
  const out = [], lo = +dateOf(from) - 86400000, hi = +dateOf(to) + 86400000;
  const push = (ev, start, end) => {
    if (ev.component.getFirstPropertyValue("status") === "CANCELLED") return;
    const all = start.isDate, a = all ? start.toString().replaceAll("-", "") : ymd(start.toJSDate());
    let b = all ? shift(end.toString().replaceAll("-", ""), -1) : ymd(new Date(+end.toJSDate() - 1));
    if (b < a) b = a;
    const k = all ? null : kst(start.toJSDate());
    for (let d = a < from ? from : a, i = 0; d <= b && d <= to && i < 62; d = shift(d, 1), i++)
      out.push({ day: d, time: all || d !== a ? "" : `${String(k.h).padStart(2, "0")}:${String(k.mi).padStart(2, "0")}`, title: ev.summary || "제목 없음", place: ev.location || "", color, at: all ? null : +start.toJSDate() });
  };
  for (const { main, ex } of groups.values()) try {
    if (!main) { for (const c of ex) { const e = new ICAL.Event(c); push(e, e.startDate, e.endDate); } continue; }
    const ev = new ICAL.Event(main, { exceptions: ex });
    if (!ev.isRecurring()) { push(ev, ev.startDate, ev.endDate); continue; }
    const it = ev.iterator();
    for (let n = it.next(), i = 0; n && i < 8000; n = it.next(), i++) {
      const t = +n.toJSDate(); if (t > hi) break; if (t < lo - 40 * 86400000) continue;
      const o = ev.getOccurrenceDetails(n); push(o.item, o.startDate, o.endDate);
    }
  } catch { /* 해석하지 못한 일정 하나 때문에 전체를 버리지 않는다 */ }
  return out.filter(e => e.day >= from && e.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
}
