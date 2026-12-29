import { $, fill, h, text } from "./dom.js";
import { dayLabel, hm, kst, ymd } from "../kst.js";
import { condition, CONDITION_NAME } from "../sources/weather.js";
import { kindText, precipKind, schoolWindows } from "../briefing.js";
import { weatherCanvas } from "../fx.js";

const G = {
  sun: '<circle cx="14" cy="14" r="5.5" fill="#ffc857"/><path d="M14 2v3.5M14 22.5V26M2 14h3.5M22.5 14H26M5.5 5.5 8 8M20 20l2.5 2.5M22.5 5.5 20 8M8 20l-2.5 2.5" stroke="#ffc857" stroke-width="2" stroke-linecap="round"/>',
  moon: '<path d="M18.5 17.5A8.5 8.5 0 0 1 11 5a9.5 9.5 0 1 0 11.500 12 8.500 8.500 0 0 1-4 .5z" fill="#dfe7ff"/>',
  cloud: '<path d="M8 20h12a5 5 0 0 0 .6-9.960A7 7 0 0 0 7.300 11.600 4.300 4.300 0 0 0 8 20z" fill="#b9c6e8"/>',
};
const small = `<g transform="translate(0 -4)">${G.cloud}</g>`;
G.partly = `<g transform="translate(6 -4) scale(.8)">${G.sun}</g><g transform="translate(-1 3)">${G.cloud}</g>`;
G.rain = `${small}<path d="M9 20l-1.500 4M14.500 20 13 24M20 20l-1.500 4" stroke="#6db3ff" stroke-width="2.200" stroke-linecap="round"/>`;
G.snow = `${small}<g fill="#fff"><circle cx="9" cy="21" r="1.700"/><circle cx="14" cy="24" r="1.700"/><circle cx="19" cy="21" r="1.700"/></g>`;
G.sleet = `${small}<path d="M9 20l-1.500 4" stroke="#6db3ff" stroke-width="2.200" stroke-linecap="round"/><circle cx="18" cy="22" r="1.800" fill="#fff"/>`;
const night = hour => hour < 6 || hour >= 19;
function glyph(x, isNight) {
  const c = condition(x), k = { clear: isNight ? "moon" : "sun", partly: "partly", cloud: "cloud", rain: "rain", storm: "rain", snow: "snow", sleet: "sleet", fog: "cloud" }[c];
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 28 28"); s.setAttribute("class", "g"); s.setAttribute("role", "img"); s.setAttribute("aria-label", CONDITION_NAME[c]);
  s.innerHTML = G[k] || ""; return s; // 고정된 그림만 들어간다
}
const WIND = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
// 환경부 예보 등급 기준
const grade = (v, a) => v <= a[0] ? ["좋음", "good"] : v <= a[1] ? ["보통", "good"] : v <= a[2] ? ["나쁨", "soso"] : ["매우 나쁨", "bad"];
const uvGrade = v => v < 3 ? "낮음" : v < 6 ? "보통" : v < 8 ? "높음" : v < 11 ? "매우 높음" : "위험";

let canvas;
export function renderWeather(card, d, now = new Date()) {
  canvas ||= weatherCanvas($("canvas", card));
  const box = $(".wx", card), w = d.data;
  if (!w) { fill(box, h("h2", "과천 날씨"), h("p.msg", d.error || "불러오는 중")); return; }
  const cond = condition(w), k = kst(now), key = ymd(now);
  canvas.set(cond, night(k.h));
  const wins = schoolWindows(w.hours, now).map(({ day, name, from, to, win }) => {
    const wet = !!win?.kind, maybe = !wet && win?.pop >= 40;
    return h("div.win" + (wet ? ".wet" : maybe ? ".maybe" : ""), h("h3", `${day} ${name} ${from}~${to}시`),
      h("p", !win ? "예보 없음" : wet ? `${kindText(win.kind)} ${win.from === win.to ? `${win.from}시` : `${win.from}~${win.to}시`}` : "비·눈 없음"),
      win?.pop != null && h("small", `강수확률 ${Math.round(win.pop)}%`));
  });
  const hours = w.hours.filter(x => x.date > key || (x.date === key && x.h > k.h)).slice(0, 12);
  const air = w.air, pm = (v, a) => { const [n, c] = grade(v, a); return [Math.round(v), " ", h("span." + c, n)]; };
  const det = (n, v) => v == null ? null : h("div", h("dt", n), h("dd", v));
  const deg = v => v == null ? "–" : `${Math.round(v)}°`;
  fill(box,
    h("div.wx-top", h("div.wx-now", h("span.n.num", w.temp == null ? "–" : `${w.temp.toFixed(1)}°`), h("p", CONDITION_NAME[cond], w.feels != null && h("span", `체감 ${w.feels.toFixed(1)}°`))), h("div.wins", wins)),
    h("div.hours", hours.map(x => h("div" + (precipKind(x) ? ".wet" : ""), h("span", x.h === 0 ? "내일" : `${x.h}시`), glyph(x, night(x.h)), h("b.num", deg(x.temp)), h("span.p", x.pop != null ? `${x.pop}%` : "–"), (x.rain || x.snow) && h("span.p", (x.snow || x.rain).replace(/^(.+) 미만$/, "~$1"))))),
    h("div.days", w.daily.map(x => h("div", h("div", x.date === key ? "오늘" : dayLabel(x.date)), glyph(x, false), h("span.num", h("span.lo", deg(x.min)), " / ", deg(x.max))))),
    h("dl.det", det("습도", w.humidity != null && `${Math.round(w.humidity)}%`), det("바람", w.wind != null && `${w.windDir != null ? WIND[Math.round(w.windDir / 45) % 8] + "풍 " : ""}${w.wind.toFixed(1)}m/s${w.gust != null ? `, 돌풍 ${w.gust.toFixed(1)}` : ""}`),
      det("1시간 강수", w.rain != null && `${w.rain}mm`), det("기압", w.pressure != null && `${Math.round(w.pressure)}hPa`), det("자외선", w.uv != null && `${w.uv.toFixed(1)} ${uvGrade(w.uv)}`),
      det("일출·일몰", w.sunrise && `${w.sunrise}, ${w.sunset}`), air?.pm10 != null && det("미세먼지", pm(air.pm10, [30, 80, 150])), air?.pm25 != null && det("초미세먼지", pm(air.pm25, [15, 35, 75]))),
    h("p.src" + (w.fallback || d.error ? ".warn" : ""), w.fallback ? `기상청 연결 실패로 Open-Meteo 값을 표시합니다 (${w.basis}). ${w.fallbackReason}` : `과천, 기상청 ${w.basis}. 돌풍·기압·자외선·일출몰·미세먼지는 Open-Meteo(에어코리아 공식값 아님).`,
      d.error && ` 갱신 실패, ${hm(w.at)} 값입니다.`));
}
