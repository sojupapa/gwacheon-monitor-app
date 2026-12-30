import test from "node:test"; import assert from "node:assert/strict";
import * as C from "../v2/js/calendar.js"; import { parse } from "../v2/js/command.js"; import * as M from "../v2/js/memo.js"; import * as P from "../v2/js/prefs.js"; import * as AL from "../v2/js/alarm.js";
import { nextId, exifDate } from "../v2/js/photos.js"; import { chartPath, isOpen } from "../v2/js/quotes.js"; import * as relay from "../relay/handler.mjs";
const { default: ICAL } = await import("../vendor/ical.min.js");
const at = s => new Date(`${s}+09:00`);

test("공휴일과 대체공휴일 2027", () => {
  const h = C.holidays("2027");
  for (const d of ["20270209", "20270503", "20270719", "20270816", "20271004", "20271011", "20271227"]) assert.match(h.get(d) || "", /대체/, d);
  assert.equal(h.get("20270207"), "설날"); assert.equal(h.get("20270915"), "추석"); assert.ok(!h.get("20270607")); assert.equal(h.get("20270513"), "부처님오신날");
});
test("추석과 개천절이 겹치는 2028년에도 대체공휴일이 하루 붙는다", () => { const h = C.holidays("2028"); assert.match(h.get("20281003"), /추석/); assert.equal([...h.values()].filter(v => /대체공휴일\((추석|개천절)/.test(v)).length, 1); });
test("디데이", () => {
  assert.equal(C.dday({ date: "20270110", type: "once" }, "20261229").text, "D-12"); assert.equal(C.dday({ date: "20200101", type: "yearly" }, "20261229").text, "D-3");
  assert.equal(C.dday({ date: "20200101", type: "lunar" }, "20261229").date, "20270207"); assert.equal(C.dday({ date: "20261229", type: "since" }, "20261229").text, "1일째");
  assert.equal(C.dday({ date: "20200229", type: "yearly" }, "20270227").date, "20270301"); assert.equal(C.dday({ date: "20261228", type: "once" }, "20261229").text, "D+1");
});
test("캘린더: 반복, 예외, 종일, 취소, 자정 넘김, UTC", () => {
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:x", "BEGIN:VTIMEZONE", "TZID:Asia/Seoul", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0900", "TZOFFSETTO:+0900", "TZNAME:KST", "END:STANDARD", "END:VTIMEZONE",
    "BEGIN:VEVENT", "UID:a", "DTSTART;TZID=Asia/Seoul:20261201T193000", "DTEND;TZID=Asia/Seoul:20261201T210000", "RRULE:FREQ=WEEKLY", "EXDATE;TZID=Asia/Seoul:20261215T193000", "SUMMARY:훈련", "END:VEVENT",
    "BEGIN:VEVENT", "UID:a", "RECURRENCE-ID;TZID=Asia/Seoul:20261222T193000", "DTSTART;TZID=Asia/Seoul:20261223T100000", "DTEND;TZID=Asia/Seoul:20261223T110000", "SUMMARY:훈련(변경)", "END:VEVENT",
    "BEGIN:VEVENT", "UID:b", "DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261226", "SUMMARY:여행", "END:VEVENT",
    "BEGIN:VEVENT", "UID:c", "DTSTART:20261228T160000Z", "DTEND:20261228T170000Z", "SUMMARY:통화", "END:VEVENT",
    "BEGIN:VEVENT", "UID:d", "DTSTART;VALUE=DATE:20261224", "STATUS:CANCELLED", "SUMMARY:취소", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const e = C.parseIcs(ICAL, ics, "20261201", "20261231", "#000").map(x => `${x.day} ${x.time} ${x.title}`);
  assert.deepEqual(e, ["20261201 19:30 훈련", "20261208 19:30 훈련", "20261223 10:00 훈련(변경)", "20261224  여행", "20261225  여행", "20261229 01:00 통화", "20261229 19:30 훈련"]);
});
test("말로 한 명령", () => {
  const now = at("2026-12-30T10:00:00"), p = t => parse(t, now);
  assert.deepEqual(p("7시에 깨워 줘"), { type: "alarm", time: "07:00", date: "20261231", label: "" }); assert.equal(p("7시에 약 먹으라고 알려 줘").time, "19:00");
  assert.deepEqual(p("매주 목요일 저녁 8시에 분리수거 알려 줘"), { type: "alarm", time: "20:00", days: [4], label: "분리수거" }); assert.equal(p("평일 6시 40분에 깨워줘").repeat, "weekday");
  assert.equal(p("10분 뒤에 라면 알려줘").seconds, 600); assert.equal(p("우유 사 오기 메모해 줘").text, "우유 사 오기"); assert.equal(p("내일 날씨 알려 줘").day, 1);
  assert.equal(p("버스 언제 와").about, "bus"); assert.equal(p("오늘 일정 알려 줘").about, "agenda"); assert.equal(p("달력 보여 줘").view, "calendar"); assert.equal(p("코스피 얼마야").about, "market"); assert.equal(p("아무 말"), null);
});
test("알람: 한 분에 한 번, 공휴일 제외", () => {
  const a = { on: true, time: "06:40", repeat: "weekday" }; assert.ok(AL.due(a, at("2026-12-30T06:40:10"))); assert.ok(!AL.due({ ...a, last: "2026123006:40" }, at("2026-12-30T06:40:50")));
  assert.ok(!AL.due(a, at("2027-01-01T06:40:10"))); assert.ok(!AL.due({ on: true, time: "06:40", date: "20261231" }, at("2026-12-30T06:40:00"))); assert.ok(AL.due({ on: true, time: "20:00", days: [3] }, at("2026-12-30T20:00:00")));
});
test("휴대폰 메모 암호화", async () => { const l = M.newLink(), s = await M.seal("우유", l.key); assert.ok(!s.includes("우유")); assert.equal(await M.open(s, l.key), "우유"); await assert.rejects(M.open(s, M.newLink().key)); });
test("백업에 비밀 값이 없다", () => { const t = P.backup({ apiKey: "K1", seoulKey: "K2", stops: [] }, P.normalize({ calendars: [{ url: "https://secret" }], link: { key: "LK" } })); assert.ok(!/K1|K2|secret|LK/.test(t)); assert.throws(() => P.restore("{}")); assert.ok(P.restore(t).prefs); });
test("화면 자동 전환", () => { const u = P.normalize({ nightAuto: true, marketAuto: true }), m = (minute, commute = false, tradingDay = true) => P.autoMode(u, { minute, commute, tradingDay }); assert.equal(m(420, true), "commute"); assert.equal(m(600), "market"); assert.equal(m(600, false, false), "living"); assert.equal(m(1420), "night"); assert.equal(m(100), "night"); assert.equal(m(1200), "living"); });
test("사진 고르기와 촬영일", () => { const ids = ["20251230-a", "20240501-b"]; assert.equal(nextId(ids, "20240501-b", "20261230", 1), "20251230-a"); assert.equal(nextId([], null, "20261230", 0), null); assert.equal(exifDate(new TextEncoder().encode("Exif..2025:12:30 10:00:00 2026:01:01 00:00:00").buffer), "20251230"); });
test("차트", () => { assert.equal(chartPath([[1, 2]], 10, 10), null); assert.match(chartPath([[1, 2], [2, 3]], 10, 10).line, /^M0/); assert.ok(isOpen({ open: 100, close: 200 }, 150000)); assert.ok(!isOpen({ open: 100, close: 200 }, 1500000)); });

const O = "https://sojupapa.github.io", env = f => ({ key: "SECRET", origins: [O], fetchImpl: f }), Y = { chart: { result: [{ meta: { regularMarketPrice: 5, previousClose: 4, regularMarketTime: 9 }, timestamp: [1, 2], indicators: { quote: [{ close: [4, null] }] } }] } };
test("중계: 시세", async () => {
  relay.resetCache(); let n = 0; const f = async u => { n++; assert.match(String(u), /^https:\/\/query1\.finance\.yahoo\.com\//); return Response.json(Y); }, get = (q, origin = O) => relay.handle({ method: "GET", path: "/quotes", origin, query: new URLSearchParams(q) }, env(f));
  const r = JSON.parse((await get("s=%5EKS11,KRW=X&r=1d")).body); assert.equal(r.quotes[0].price, 5); assert.deepEqual(r.quotes[0].points, [[1, 4]]); await get("s=%5EKS11"); assert.equal(n, 2);
  assert.equal((await get("s=%5EKS11", "")).status, 403); assert.equal((await get("s=../x")).status, 400); assert.equal((await get("s=A&r=9y")).status, 400); assert.equal((await get(`s=${Array.from({ length: 21 }, (_, i) => `A${i}`)}`)).status, 400);
});
test("중계: 캘린더는 정해진 곳만, 넘겨주기도 다시 확인", async () => {
  const post = (url, f = async () => new Response("BEGIN:VCALENDAR\nEND:VCALENDAR"), origin = O) => relay.handle({ method: "POST", path: "/calendar", origin, body: JSON.stringify({ url }) }, env(f));
  assert.match((await post("webcal://calendar.google.com/calendar/ical/x/basic.ics")).body, /VCALENDAR/);
  for (const u of ["http://calendar.google.com/x", "https://evil.com/", "https://calendar.google.com.evil.com/", "https://169.254.169.254/", "https://calendar.google.com:8443/", "x"]) assert.match((await post(u)).body, /RELAY-ERROR/, u);
  assert.match((await post("https://calendar.google.com/x", async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }))).body, /RELAY-ERROR/);
  assert.match((await post("https://calendar.google.com/x", async () => { throw new Error("https://calendar.google.com/비밀"); })).body, /^(?!.*비밀).*RELAY-ERROR/); assert.equal((await post("https://calendar.google.com/x", undefined, "")).status, 403);
});
