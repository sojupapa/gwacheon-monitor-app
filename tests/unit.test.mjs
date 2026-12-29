import test from "node:test";
import assert from "node:assert/strict";
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const net = await import("../js/net.js");
const bus = await import("../js/sources/bus.js");
const sub = await import("../js/sources/subway.js");
const wx = await import("../js/sources/weather.js");
const mk = await import("../js/sources/market.js");
const br = await import("../js/briefing.js");
const vo = await import("../js/voice.js");
const st = await import("../js/store.js");
const { liveBuses } = await import("../js/ui/live.js");
const { parseKst, ymd, hm } = await import("../js/kst.js");
const { trainView } = await import("../js/ui/train.js");
const relay = await import("../relay/handler.mjs");

let calls = [];
const mock = f => { calls = []; globalThis.fetch = async (u, o) => { calls.push(String(u)); const r = await f(String(u), o); if (r instanceof Error) throw r; return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? r), { status: r.status || 200 }); }; };
const gb = (body, code = 0) => ({ body: { response: { msgHeader: { resultCode: code, resultMessage: "m", queryTime: "" }, msgBody: body } } });
const kst = s => parseKst(s);

test("시각: 기기 시간대와 무관하게 한국시간", () => {
  const d = new Date("2026-12-28T23:56:00Z");
  assert.equal(ymd(d), "20261229"); assert.equal(hm(d), "08:56");
  assert.deepEqual(wx.nowcastBase(d), { base_date: "20261229", base_time: "0800" });
  assert.deepEqual(wx.forecastBase(new Date("2026-12-28T16:00:00Z")), { base_date: "20261228", base_time: "2300" });
});
test("키: 이중 인코딩 방지", () => { assert.equal(net.encKey("a+b/c=="), "a%2Bb%2Fc%3D%3D"); assert.equal(net.encKey("a%2Bb%2Fc%3D%3D"), "a%2Bb%2Fc%3D%3D"); });

test("버스: 정렬, 단건 객체, 결과없음, 403 문구, XML 인증오류", async () => {
  mock(() => gb({ busArrivalList: [{ routeId: 1, routeName: "3030", predictTime1: 9, locationNo1: 3 }, { routeId: 2, routeName: "7007-1", predictTime1: 4, locationNo1: 2 }, { routeId: 3, routeName: "917", predictTime1: "" }] }));
  assert.deepEqual((await bus.stationArrivals("k", "1")).items.map(x => x.routeName), ["7007-1", "3030", "917"]);
  mock(() => gb({ busArrivalList: { routeId: 2, routeName: "7007-1", predictTime1: 4 } }));
  assert.equal((await bus.stationArrivals("k", "2")).items.length, 1);
  mock(() => gb({}, 4)); assert.equal((await bus.stationArrivals("k", "3")).items.length, 0);
  mock(() => ({ status: 403, body: "Forbidden" }));
  await assert.rejects(bus.stationArrivals("k", "4"), e => e.code === "AUTH" && /버스도착정보/.test(e.message) && /활용신청/.test(e.message));
  mock(() => ({ status: 200, body: "<r><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></r>" }));
  await assert.rejects(bus.stationArrivals("k", "5"), e => e.code === "AUTH");
  mock(() => ({ status: 200, body: "<r><returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</returnAuthMsg></r>" }));
  await assert.rejects(bus.stationArrivals("k", "6"), e => e.code === "LIMIT" && /한도/.test(e.message));
  await assert.rejects(bus.stationArrivals("", "1"), e => e.code === "NO_KEY");
});
test("버스: 동시에 같은 주소는 한 번만 호출", async () => { mock(() => gb({ busArrivalList: [] })); await Promise.all([bus.stationArrivals("k", "9"), bus.stationArrivals("k", "9")]); assert.equal(calls.length, 1); });
test("버스: 일반 시내버스의 0석은 만석이 아니다", () => { assert.equal(bus.seats(0, 13), null); assert.equal(bus.seats(0, 11), 0); assert.equal(bus.seats(17, 11), 17); assert.equal(bus.seats(-1, 11), null); assert.equal(bus.seats(0, null), null); });
test("버스: 지난 시간 차감, 지나간 차 제거, 10분 만료", () => {
  const at = new Date(1e12), a = { buses: [{ min: 1 }, { min: 12 }] };
  assert.deepEqual(liveBuses(a, at, 1e12 + 60000).map(b => b.min), [0, 11]);
  assert.deepEqual(liveBuses(a, at, 1e12 + 180000).map(b => b.min), [9]);
  assert.deepEqual(liveBuses(a, at, 1e12 + 601000), []);
});
test("버스: 정류장번호 정확히 일치하고 과천 우선", async () => {
  mock(() => gb({ busStationList: [{ stationId: 1, mobileNo: "21009 ", regionName: "안산", x: 1, y: 1 }, { stationId: 2, mobileNo: " 21009", regionName: "과천", x: 126.9, y: 37.4 }, { stationId: 3, mobileNo: "121009", regionName: "과천" }] }));
  assert.equal((await bus.resolveStation("k", { mobileNo: "21009", stationName: "x" })).stationId, "2");
});
test("GPS: 차량번호 우선, 다른 차·오래된 좌표·한반도 밖 거부", () => {
  const L = (o) => bus.parseGps({ lat: 37.4, lot: 127, vhclNo: "경기78아2971", rteNo: "7007-1", ...o });
  assert.equal(bus.parseGps({ lat: 0, lot: 0 }), null);
  assert.ok(bus.matchGps([L()], { routeName: "7007-1", plate: "경기78아 2971" }));
  assert.equal(bus.matchGps([L({ vhclNo: "경기78아0000" })], { routeName: "7007-1", plate: "경기78아2971" }), null);
  assert.equal(bus.matchGps([L({ gthrDt: "20200101000000" })], { routeName: "7007-1", plate: "경기78아2971" }), null);
});

const row = (o) => ({ subwayId: "1004", updnLine: "상행", bstatnNm: "불암산", barvlDt: "240", btrainNo: "4100", arvlMsg3: "평촌", arvlMsg2: "", recptnDt: "2026-12-29 08:00:00", ...o });
const okS = list => ({ errorMessage: { code: "INFO-000" }, realtimeArrivalList: list });
test("4호선: 방향 판정", () => {
  for (const s of ["진접", "불암산", "당고개", "사당", "서울역", "한성대입구"]) assert.equal(sub.directionByDest(s), "up", s);
  for (const s of ["오이도", "안산", "금정", "산본"]) assert.equal(sub.directionByDest(s), "down", s);
  assert.equal(sub.stationsAway("평촌", "up"), 2); assert.equal(sub.stationsAway("과천", "down"), 1); assert.equal(sub.stationsAway("과천", "up"), -1);
  assert.deepEqual(sub.LINE4.slice(sub.LINE4.indexOf("사당"), sub.LINE4.indexOf("평촌") + 1), ["사당", "남태령", "선바위", "경마공원", "대공원", "과천", "정부과천청사", "인덕원", "평촌"]);
});
test("4호선: 수신시각 보정, 0초 처리, 어긋난 방향·다른 호선 제외", () => {
  const now = +kst("2026-12-29 08:01:00");
  const r = sub.parseArrivals(okS([row(), row({ btrainNo: "4102", barvlDt: "0", arvlCd: "99", arvlMsg3: "범계" }), row({ updnLine: "하행" }), row({ subwayId: "1001" }), row({ updnLine: "하행", bstatnNm: "오이도", arvlMsg3: "과천", btrainNo: "9" })]), now);
  assert.deepEqual(r.up.map(t => [t.id, t.min, t.away]), [["4100", 3, 2], ["4102", null, 3]]);
  assert.deepEqual(r.down.map(t => t.id), ["9"]);
});
test("4호선: 2026-12-29 실제 응답(초 없음, 역 수만)", () => {
  const list = [row({ barvlDt: "0", btrainNo: "4574", arvlCd: "1", arvlMsg3: "정부과천청사", recptnDt: "2026-12-29 11:47:42" }), row({ barvlDt: "0", btrainNo: "4576", arvlCd: "99", arvlMsg3: "범계", arvlMsg2: "[3]번째 전역 (범계)", recptnDt: "2026-12-29 11:47:42" }), row({ updnLine: "하행", bstatnNm: "오이도", barvlDt: "0", btrainNo: "4579", arvlCd: "99", arvlMsg3: "경마공원", recptnDt: "2026-12-29 11:48:20" })];
  const at = kst("2026-12-29 11:48:30"), r = sub.parseArrivals(okS(list), +at);
  assert.deepEqual(r.up.map(t => [t.id, t.here, t.min, t.away]), [["4574", "도착", 0, 0], ["4576", "", null, 3]]);
  assert.deepEqual(r.down.map(t => [t.min, t.away]), [[null, 3]]); assert.equal(hm(r.received), "11:48");
  assert.deepEqual(trainView({ live: { ...r, at } }, kst("2026-12-29 11:49:30")).up.map(t => t.id), ["4576"]);
  const say = up => br.buildBriefing({ train: { mode: "live", up } }, at);
  assert.match(say(r.up), /도착해 있습니다/); assert.match(say([r.up[1]]), /불암산행 열차는 3역 전, 범계역에 있습니다\./);
});
test("4호선: 직접 실패는 30분 쉬고, INFO-200은 15분 쉬며, 중계 오류를 구분", async () => {
  sub.resetSubway(); mock(() => new TypeError("fail"));
  await assert.rejects(sub.realtime({ seoulKey: "k" }), e => e.code === "NO_RELAY"); await assert.rejects(sub.realtime({ seoulKey: "k" }));
  assert.equal(calls.length, 1); assert.ok(!calls.some(u => /allorigins|codetabs|corsproxy/.test(u)));
  sub.resetSubway(); mock(() => ({ body: { status: 500, code: "INFO-200", message: "해당하는 데이터가 없습니다." } }));
  await assert.rejects(sub.realtime({ relayUrl: "https://r" }), e => e.code === "NO_DATA"); await assert.rejects(sub.realtime({ relayUrl: "https://r" })); assert.equal(calls.length, 1);
  sub.resetSubway(); mock(() => ({ body: { code: "RELAY-ERROR", message: "x" } })); await assert.rejects(sub.realtime({ relayUrl: "https://r" }), e => e.code === "RELAY");
  sub.resetSubway(); mock(() => ({ body: okS([row({ recptnDt: "" })]) })); assert.equal((await sub.realtime({ relayUrl: "https://r/" })).up[0].min, 4); assert.equal(calls[0], "https://r/subway/arrivals");
});
test("4호선 시간표: 요일, 새벽 운행일, 방향 검증, 미신청 안내", async () => {
  assert.equal(sub.dayType(kst("2026-12-29 08:00")), "01"); assert.equal(sub.dayType(kst("2027-01-01 08:00")), "03"); assert.equal(sub.dayType(kst("2027-01-02 08:00")), "02");
  assert.equal(sub.dayType(kst("2027-01-02 00:30")), "03"); assert.equal(sub.dayType(kst("2027-02-08 08:00"), ["20270208"]), "03");
  const T = [{ t: "001700", dest: "진접" }, { t: "235000", dest: "사당" }, { t: "081000", dest: "진접" }];
  assert.deepEqual(sub.nextTrains(T, kst("2026-12-29 23:55")).map(x => [x.clock, x.min]), [["00:17", 22]]);
  assert.deepEqual(sub.nextTrains(T, kst("2026-12-29 08:05")).map(x => x.clock), ["08:10", "23:50"]);
  assert.throws(() => sub.parseTimetable([{ depTime: "081000", endSubwayStationNm: "오이도" }], "up"), e => e.code === "DIRECTION");
  sub.resetTimetable(); mock(() => ({ status: 403, body: "Forbidden" })); await assert.rejects(sub.timetable("k"), e => e.code === "NEED_APPLY" && /활용신청/.test(e.message));
  sub.resetTimetable();
  mock(u => { const items = i => ({ body: { response: { header: { resultCode: "00" }, body: { items: { item: i } } } } });
    if (u.includes("SpcdeInfo")) return items([{ locdate: 20270101, isHoliday: "Y" }]);
    if (/Find|Fnd/.test(u)) return items({ subwayStationId: "MTRKR4439", subwayStationName: "정부과천청사", subwayRouteName: "수도권 4호선" });
    return items([{ depTime: "081000", endSubwayStationNm: u.includes("upDownTypeCode=U") ? "불암산" : "오이도" }]); });
  const p = await sub.timetable("k", kst("2026-12-29 08:00")); assert.equal(p.dayName, "평일"); assert.equal(p.table.up[0].dest, "불암산");
  const v = trainView({ plan: p }, kst("2026-12-29 08:00")); assert.equal(v.mode, "timetable"); assert.equal(v.up[0].min, 10); assert.equal(v.up[0].at, undefined);
});

const H = (date, from, to, o = {}) => Array.from({ length: to - from + 1 }, (_, i) => ({ date, h: from + i, temp: 1, pop: 10, pty: 0, ...o }));
test("날씨: 최저·최고 합치기, 폴백, 결측 거부", async () => {
  const f = (d, t, c, v) => ({ fcstDate: d, fcstTime: t, category: c, fcstValue: v });
  const hs = wx.mergeForecast([f("20261229", "0600", "TMP", "-5"), f("20261229", "0600", "TMN", "-6.0")], [f("20261229", "1500", "TMP", "3"), f("20261229", "1500", "TMX", "4.0"), f("20261229", "1500", "PCP", "강수없음")]);
  assert.deepEqual(wx.daily(hs, "20261229").map(d => [d.min, d.max]), [[-6, 4]]); assert.equal(hs[1].rain, null);
  mock(u => u.includes("open-meteo") ? { body: { current: { temperature_2m: 2, weather_code: 71 }, hourly: {}, daily: {} } } : { status: 403, body: "x" });
  const w = await wx.weather("k"); assert.equal(w.fallback, true); assert.equal(wx.condition(w), "snow"); assert.equal(w.source, "Open-Meteo");
  for (const [c, k] of [[0, "clear"], [45, "fog"], [61, "rain"], [95, "storm"], [3, "cloud"]]) assert.equal(wx.condition(wx.fromWmo(c)), k);
});
test("시장: V3 400이면 V2, 불완전한 미국 파일 거부, 봇 HTML 거부", async () => {
  mock(u => u.includes("_V3") ? { status: 400, body: { response: { header: { resultCode: "99", resultMsg: "bad" } } } } : { body: { response: { header: { resultCode: "00" }, body: { items: { item: [{ basDt: "20261223", idxNm: "코스피", clpr: "1", vs: "0", fltRt: "0" }, { basDt: "20261224", idxNm: "코스피", clpr: "5246.43", vs: "22.99", fltRt: ".44" }] } } } } });
  const r = await mk.krMarket("k", []); assert.equal(r.rows[0].date, "20261224"); assert.match(net.diagnostics.get("금융위 지수시세").note, /V2/);
  assert.throws(() => mk.parseUs({ indices: [{ name: "a", date: "2026-12-28", close: 1, prevClose: 1 }] }), e => e.code === "INCOMPLETE");
  mock(() => ({ body: "<html>bot</html>" })); await assert.rejects(mk.usMarket(), e => e.code === "PARSE");
});

test("브리핑: 세 가지만, 아침 맑음 + 오후 4시 눈, 저녁이면 내일", () => {
  const base = { bus: { routeName: "7007-1", buses: [{ min: 5, away: 3, near: "의왕청계영업소" }, { min: 39 }] }, train: { mode: "live", up: [{ min: 4, dest: "진접", at: "평촌" }] } };
  const t = br.buildBriefing({ ...base, hours: [...H("20261229", 7, 9), ...H("20261229", 15, 17, { pty: 3, pop: 70 })] }, kst("2026-12-29 07:10"));
  assert.match(t, /7007-1번 버스는 5분 후/); assert.match(t, /다음 버스는 39분 후/); assert.match(t, /4호선 서울 방향 진접행 열차는 4분 후/);
  assert.match(t, /오늘 등교와 출근.*없습니다/); assert.match(t, /오늘 하교 시간 오후 4시 전후에는 눈 예보가 있습니다/);
  assert.doesNotMatch(t, /코스피|주식|삼성|미세먼지|습도/);
  const e = br.buildBriefing({ ...base, train: { mode: "none" }, hours: H("20261230", 7, 9) }, kst("2026-12-29 19:00"));
  assert.match(e, /내일 등교/); assert.match(e, /내일 하교.*확인할 수 없습니다/); assert.match(e, /4호선 서울 방향 열차 정보는 확인할 수 없습니다/);
  assert.match(br.buildBriefing({ ...base, train: { mode: "timetable", up: [{ min: 3, dest: "사당" }] } }, kst("2026-12-29 07:00")), /시간표로 3분 후.*실시간 정보는 아닙니다/);
});
test("알림: 단계별 1회, 미활성 시 미소모, 일시 소실, 다음 차", () => {
  const a = new vo.Announcer(() => true), s = vo.steps(20), it = (min, id = "A") => [{ id, min, steps: s, label: "7007-1번 버스," }], on = { active: true };
  assert.deepEqual(s, [20, 10, 5, 1]); let t = 0; const go = (m, o = on, id) => a.check(m == null ? [] : it(m, id), o, t += 60000).length;
  assert.equal(go(25), 0); assert.equal(go(19), 1); assert.equal(go(18), 0); assert.equal(go(10), 1); assert.equal(go(null), 0); assert.equal(go(8), 0); assert.equal(go(4), 1); assert.equal(go(1), 1); assert.equal(go(0), 0);
  assert.equal(go(19, on, "B"), 1);
  const b = new vo.Announcer(() => true); assert.equal(b.check(it(9), { active: false }, 1).length, 0); assert.equal(b.check(it(8), on, 2).length, 1); assert.equal(b.check(it(8), on, 3).length, 0);
  b.check([], on, 400000); assert.equal(b.seen.size, 0);
});
test("설정: v0.3 저장값 이어받기, 21006 방향 고정, 출근시간, 심야 간격", () => {
  const s = st.normalize({ hero: { routeName: "3030" }, stops: [{ id: "s2", mobileNo: "21006", stationName: "x", note: "틀린 방향" }], refreshCommuteSec: 5 });
  assert.equal(s.hero.routeName, "3030"); assert.match(s.stops[0].note, /서울 반대/); assert.equal(s.refreshCommuteSec, 30);
  const d = st.DEFAULTS; assert.ok(st.isCommuteTime(d, kst("2026-12-29 07:00"))); assert.ok(!st.isCommuteTime(d, kst("2027-01-02 07:00")));
  assert.equal(st.refreshSeconds(d, kst("2026-12-29 07:00")), 60); assert.equal(st.refreshSeconds(d, kst("2026-12-29 14:00")), 300); assert.equal(st.refreshSeconds(d, kst("2026-12-29 02:00")), 1800);
});
test("중계: 허용 사이트만, 캐시, 키 비노출", async () => {
  let n = 0; const env = { key: "SECRET", origins: ["https://sojupapa.github.io"], fetchImpl: async () => { n++; return new Response(JSON.stringify(okS([]))); } };
  const get = (o, e = env) => relay.handle({ method: "GET", path: "/subway/arrivals", origin: o }, e);
  assert.equal((await get("https://evil.example")).status, 403); await get("https://sojupapa.github.io"); const r = await get("https://sojupapa.github.io");
  assert.equal(n, 1); assert.equal(r.headers["Access-Control-Allow-Origin"], "https://sojupapa.github.io");
  relay.resetCache(); const bad = await get("https://sojupapa.github.io", { ...env, fetchImpl: async u => { throw new Error(u); } });
  assert.match(bad.body, /RELAY-ERROR/); assert.doesNotMatch(bad.body, /SECRET/);
});
