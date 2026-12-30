// 화면 점검용 가짜 응답. 앱 본체는 이 파일을 불러오지 않는다. (window.fetch를 바꿔치기)
(() => {
  const S = window.MOCK = { step: 0, train: "timetable", pty: 3, busFail: false, gps: false, noBus: false };
  const p2 = n => String(n).padStart(2, "0"), K = (ms = Date.now()) => new Date(ms + 9 * 3600e3);
  const ymd = d => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}`;
  const stamp = ms => K(ms).toISOString().slice(0, 23).replace("T", " ");
  const names = ["단국대.치과병원", "죽전역", "오리역", "미금역", "청솔주공6단지", "정자역", "서현역", "이매촌", "성남역.백현마을2단지", "백현마을1단지", "판교역.낙생육교.현대백화점", "판교TG(미정차)", "청계터널진입(미정차)", "의왕청계영업소", "과천터널진입(미정차)", "정부과천청사역2번출구", "과천시청", "사당역", "여의도환승센터", "한국거래소"];
  const pts = [[37.321, 127.126], [37.3246, 127.1074], [37.3398, 127.1089], [37.3500, 127.1089], [37.3560, 127.1100], [37.3661, 127.1080], [37.3850, 127.1230], [37.3950, 127.1280], [37.3945, 127.1206], [37.3925, 127.1150], [37.3948, 127.1112], [37.4010, 127.0960], [37.4060, 127.0560], [37.4060, 127.0300], [37.4120, 127.0080], [37.4262, 126.9893], [37.4290, 126.9876], [37.4766, 126.9816], [37.5250, 126.9250], [37.5230, 126.9270]];
  const g = (body, code = 0) => ({ response: { msgHeader: { resultCode: code, resultMessage: "정상", queryTime: stamp(Date.now()) }, msgBody: body } });
  const port = item => ({ response: { header: { resultCode: "00" }, body: { items: { item } } } });
  const A = (id, routeName, type, dest, m1, l1, m2, l2, seat = 0, crowd = 1, plate = "") => ({ routeId: id, routeName, routeTypeCd: type, routeDestName: dest, staOrder: 16, predictTime1: m1, locationNo1: l1, predictTime2: m2, locationNo2: l2, remainSeatCnt1: seat, remainSeatCnt2: seat && 30, crowded1: crowd, crowded2: 1, lowPlate1: 1, plateNo1: plate || `경기70자${id}1`, plateNo2: `경기70자${id}2`, flag: "RUN" });
  const arrivals = id => {
    const s = S.step, dec = n => Math.max(0, n - s * 3), hero = Math.max(1, 12 - s * 5);
    if (id === "2006") return [A(21, "11-2", 13, "군포공영차고지", 1 + s * 5, 1 + s, 9, 6), A(22, "11-5", 13, "군포공영차고지", 3, 2, 19, 11), A(1, "7007-1", 11, "단국대.치과병원", 4, 2, 39, 14, 17), A(23, "540", 13, "군포공영차고지", 5, 3, 14, 7), A(24, "1", 30, "문원도서관", 7, 4, 12, 7)];
    return [...(S.noBus ? [] : [A(1, "7007-1", 11, "한국거래소", hero, Math.max(1, 5 - s * 2), 39, 13, 36, 1, "경기78아2971")]), A(2, "540", 13, "서울성모병원", s ? 14 : 2, s ? 8 : 1, 17, 9), A(3, "11-3", 13, "잠실종합운동장", dec(6), 1, 14, 6, 0, 2), A(4, "11-5", 13, "정금마을.방배경찰서(중)", dec(8), 4, 16, 9, 0, 2), A(5, "777", 30, "사당역(중)", 9, 5, 37, 17), A(6, "502", 13, "한국은행.신세계앞", 5 + s, 3, 13, 8), A(7, "917", 13, "신사역8번출구.가로수길", 11, 7, 38, 21, 0, 2), A(8, "3030", 11, "강남역", dec(10), 6, 22, 12, 3), A(9, "441", 13, "한강버스압구정선착장A", 13, 8, 17, 10), A(10, "541", 13, "신분당선강남역(중)", 15, 9, 19, 12), { ...A(11, "103", 13, "사당역"), predictTime1: "", predictTime2: "" }];
  };
  const fcst = () => {
    const out = [], now = K(), base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    for (let i = 3; i < 96; i++) {
      const d = new Date(base + i * 3600e3), h = d.getUTCHours(), wet = S.pty && i >= 14 && i <= 19, add = (category, fcstValue) => out.push({ fcstDate: ymd(d), fcstTime: `${p2(h)}00`, category, fcstValue: String(fcstValue) });
      add("TMP", Math.round(-1 + 4 * Math.sin((h - 9) / 24 * 6.28))); add("POP", wet ? 70 : i < 24 ? 20 : 0); add("PTY", wet ? S.pty : 0); add("SKY", wet || i > 48 ? 4 : i < 24 ? 3 : 1); add("PCP", wet && S.pty === 1 ? "1.0mm" : "강수없음"); add("SNO", wet && S.pty === 3 ? "1cm 미만" : "적설없음"); add("REH", 60); add("WSD", 1.6);
      if (h === 6) add("TMN", -5); if (h === 15) add("TMX", 3);
    }
    return out;
  };
  const times = up => { const o = []; for (let m = 332; m < 1455; m += m < 600 ? 7 : 11) o.push({ depTime: `${p2(Math.floor((m + (up ? 0 : 3)) / 60) % 24)}${p2((m + (up ? 0 : 3)) % 60)}00`, endSubwayStationNm: up ? ["진접", "불암산", "사당"][o.length % 3] : ["오이도", "안산"][o.length % 2] }); return o; };
  const T = (u, dest, sec, at, no) => ({ subwayId: "1004", updnLine: u, bstatnNm: dest, barvlDt: String(sec), arvlMsg2: "", arvlMsg3: at, btrainNo: no, arvlCd: "99", recptnDt: stamp(Date.now()).slice(0, 19) });
  const live = () => { const s = S.step; return { errorMessage: { code: "INFO-000" }, realtimeArrivalList: [T("상행", "진접", 260 - s * 120, ["평촌", "인덕원", "인덕원"][s] || "인덕원", "4521"), T("상행", "사당", 900, "상록수", "4523"), T("하행", "오이도", 130, s ? "과천" : "대공원", "4602"), T("하행", "안산", 720, "이촌", "4604")] }; };
  const real = window.fetch?.bind(window);
  window.fetch = async (u, o) => {
    u = decodeURIComponent(String(u?.url || u));
    await new Promise(r => setTimeout(r, 60));
    const J = (b, status = 200) => new Response(JSON.stringify(b), { status });
    if (u.includes("busarrivalservice")) return S.busFail ? new Response("Forbidden", { status: 403 }) : J(g({ busArrivalList: arrivals(u.match(/stationId=(\d+)/)[1]) }));
    if (u.includes("getBusStationListv2")) { const l = [{ stationId: 2009, stationName: "정부과천청사역2번출구", mobileNo: " 21009", regionName: "과천", x: 126.9893, y: 37.4262 }, { stationId: 2006, stationName: "수자원공사.센트레빌아스테리움", mobileNo: " 21006", regionName: "과천", x: 126.9935, y: 37.4258 }, { stationId: 2011, stationName: "정부과천청사역11번출구", mobileNo: " 21011", regionName: "과천", x: 126.9890, y: 37.4270 }]; const k = u.match(/keyword=([^&]+)/)[1]; const r = l.filter(s => s.mobileNo.includes(k) || s.stationName.includes(k)); return r.length ? J(g({ busStationList: r })) : J(g({}, 4)); }
    if (u.includes("getBusRouteListv2")) return J(g({ busRouteList: { routeId: 1, routeName: "7007-1", routeTypeCd: 11, routeTypeName: "직행좌석형시내버스", regionName: "용인", startStationName: "단국대.치과병원", endStationName: "한국거래소" } }));
    if (u.includes("getBusRouteStationListv2")) return J(g({ busRouteStationList: names.map((n, i) => ({ stationSeq: i + 1, stationId: 100 + i, stationName: n, mobileNo: 40000 + i, x: pts[i][1], y: pts[i][0] })) }));
    if (u.includes("buslocationservice")) return J(g({ busLocationList: [{ stationSeq: 16 - Math.max(1, 5 - S.step * 2), stationId: 1, plateNo: "경기78아2971" }] }));
    if (u.includes("rtm_loc_info")) return J(port(S.gps ? [{ vhclNo: "경기78아2971", rteNo: "7007-1", lat: 37.406 + S.step * .005, lot: 127.02 - S.step * .01, oprDrct: 300, oprSpd: 62, gthrDt: stamp(Date.now()).replace(/\D/g, "").slice(0, 14) }] : []));
    if (u.includes("getUltraSrtNcst")) return J(port([["T1H", -2.3], ["REH", 49], ["WSD", 1.6], ["VEC", 10], ["RN1", 0], ["PTY", S.now ?? 0]].map(([category, obsrValue]) => ({ category, obsrValue }))));
    if (u.includes("getVilageFcst")) return J(port(fcst()));
    if (u.includes("air-quality")) return J({ current: { pm10: 62, pm2_5: 41 } });
    if (u.includes("open-meteo")) return J({ current: { time: "2026-12-29T08:00", temperature_2m: -2, wind_gusts_10m: 4.1, pressure_msl: 1024 }, hourly: {}, daily: { uv_index_max: [2.1], sunrise: ["2026-12-29T07:45"], sunset: ["2026-12-29T17:22"] } });
    if (u.includes("IndexInfo")) return J(port([{ basDt: "20261224", idxNm: u.includes("코스피") ? "코스피" : "코스닥", clpr: u.includes("코스피") ? "5246.43" : "737.23", vs: u.includes("코스피") ? "22.99" : "-3.3", fltRt: u.includes("코스피") ? ".44" : "-.45" }]));
    if (u.includes("StockSec")) { const s = u.includes("005930"); return J(port([{ basDt: "20261224", srtnCd: s ? "005930" : "000660", itmsNm: s ? "삼성전자" : "SK하이닉스", clpr: s ? "183700" : "1178000", vs: s ? "2900" : "1000", fltRt: s ? "1.6" : ".08" }])); }
    if (u.includes("us-market")) return J({ source: "Yahoo Finance 일봉", updatedAt: "2026-12-28T23:00:10+00:00", indices: [["S&P 500", 7418.97, 7430.93], ["나스닥 종합", 25090.63, 25187.15], ["다우존스", 50481.92, 50539.15]].map(([name, close, prevClose]) => ({ name, date: "2026-12-28", prevDate: "2026-12-24", close, prevClose })) });
    if (u.includes("SpcdeInfo")) return J(port([{ locdate: 20260101, isHoliday: "Y" }]));
    if (/SubwaySttnList/.test(u)) return S.train === "none" ? new Response("Forbidden", { status: 403 }) : J(port([{ subwayStationId: "X1", subwayStationName: "정부과천청사", subwayRouteName: "4호선" }]));
    if (/SchdulList/.test(u)) return J(port(times(u.includes("upDownTypeCode=U"))));
    if (u.includes("/subway/arrivals")) return S.train === "stations" ? J({ errorMessage: { code: "INFO-000" }, realtimeArrivalList: [T("상행", "불암산", 0, "인덕원", "4576"), T("상행", "진접", 0, "산본", "4578"), T("하행", "오이도", 0, "경마공원", "4579")] }) : S.train === "live" ? J(live()) : J({ code: "INFO-200", message: "없음" });
    if (u.includes("/quotes")) {
      if (S.quoteFail) throw new TypeError("Failed to fetch");
      const now = Math.floor(Date.now() / 1000), day = Math.floor((now + 32400) / 86400) * 86400 - 32400, range = u.match(/r=(\w+)/)[1], base = { "^KS11": [5153.43, 5238.44], "^KQ11": [731.2, 725.1], "KRW=X": [1462.3, 1466.1], "^GSPC": [7418.97, 7430.93], "^IXIC": [25090.63, 25187.15], "^DJI": [50481.92, 50539.15], "^TNX": [4.121, 4.139], "005930.KS": [181200, 183700], "000660.KS": [1192000, 1178000] };
      return J({ at: Date.now(), quotes: u.match(/s=([^&]+)/)[1].split(",").map(s => { const b = base[s]; if (!b) return { s, error: true }; const n = 70; return { s, price: b[0], prev: b[1], time: now - 1200, open: day + 32400, close: day + 55800, points: Array.from({ length: n }, (_, i) => [range === "1d" ? day + 32400 + i * 300 : now - (n - i) * 86400, b[1] + (b[0] - b[1]) * i / (n - 1) + Math.sin(i / 5) * b[1] * .002 * (1 - i / n)]) }; }) });
    }
    if (u.includes("/calendar")) {
      const t = ymd(K()), t1 = ymd(K(Date.now() + 864e5)); if (S.calFail) return J({ code: "RELAY-ERROR", message: "캘린더가 HTTP 404를 돌려줬습니다. 비공개 주소를 다시 확인하세요" });
      return J({ ics: ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:x", "BEGIN:VEVENT", "UID:a", `DTSTART;TZID=Asia/Seoul:${t}T193000`, `DTEND;TZID=Asia/Seoul:${t}T210000`, "SUMMARY:유소년 정기훈련", "LOCATION:과천 빙상장", "RRULE:FREQ=WEEKLY;COUNT=20", "END:VEVENT", "BEGIN:VEVENT", "UID:b", `DTSTART;VALUE=DATE:${t1}`, "SUMMARY:겨울방학 시작", "END:VEVENT", "END:VCALENDAR"].join("\r\n") });
    }
    if (u.includes("ntfy.sh")) { if (o?.method === "POST") { (S.sent ||= []).push(o.body); return J({}); } return new Response((S.sent || []).map((m, i) => JSON.stringify({ id: `n${i}`, event: "message", message: m })).join("\n")); }
    if (u.includes("v2/version.json")) return J({ version: "2.0.0" });
    if (u.includes("version.json")) return J({ version: "1.1.1" });
    if (/swopenapi/.test(u)) throw new TypeError("Failed to fetch");
    return real ? real(u, o) : J({});
  };
})();
