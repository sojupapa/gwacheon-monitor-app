// 기상청 단기예보·초단기실황 + Open-Meteo 보완/폴백
import { encKey, getJson, num, portalItems, requireKey } from "../net.js";
import { addDays, kst, ymd } from "../kst.js";

const KMA = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0", LABEL = "기상청 단기예보";
const p2 = n => String(n).padStart(2, "0");

export function nowcastBase(now = new Date()) {
  const d = kst(now).mi < 45 ? new Date(now.getTime() - 3600000) : now;
  return { base_date: ymd(d), base_time: `${p2(kst(d).h)}00` };
}
export function forecastBase(now = new Date()) {
  const k = kst(now), cur = k.h * 60 + k.mi;
  const slot = [23, 20, 17, 14, 11, 8, 5, 2].find(h => cur >= h * 60 + 12);
  return slot === undefined ? { base_date: ymd(addDays(now, -1)), base_time: "2300" } : { base_date: ymd(now), base_time: `${p2(slot)}00` };
}
// 오늘의 최저·최고와 이미 지난 아침 예보는 02시 발표분에만 다 들어 있다.
export function morningBase(now = new Date()) {
  const k = kst(now);
  return k.h * 60 + k.mi >= 132 ? { base_date: ymd(now), base_time: "0200" } : { base_date: ymd(addDays(now, -1)), base_time: "2300" };
}
const call = async (op, key, base) => portalItems(await getJson(
  `${KMA}/${op}?serviceKey=${encKey(key)}&dataType=JSON&numOfRows=1000&pageNo=1&nx=59&ny=123&${new URLSearchParams(base)}`, { label: LABEL }), LABEL);

const memo = new Map();
async function memoCall(op, key, base) {
  const id = `${op}${base.base_date}${base.base_time}`;
  if (!memo.has(id)) {
    const v = await call(op, key, base);
    if (!v.length) return v;
    if (memo.size > 6) memo.clear();
    memo.set(id, v);
  }
  return memo.get(id);
}

// "강수없음", "1mm 미만", "30.0~50.0mm" 같은 문구를 그대로 살린다.
const amount = v => !v || /없음/.test(v) || v === "0" ? null : /[가-힣m]/.test(v) ? String(v) : `${v}mm`;

export function mergeForecast(older, newer) {
  const by = new Map();
  for (const i of [...older, ...newer]) {
    const k = i.fcstDate + i.fcstTime;
    if (!by.has(k)) by.set(k, { date: i.fcstDate, h: +i.fcstTime.slice(0, 2) });
    by.get(k)[i.category] = i.fcstValue;
  }
  return [...by.values()].filter(x => x.TMP !== undefined).sort((a, b) => a.date.localeCompare(b.date) || a.h - b.h)
    .map(x => ({ date: x.date, h: x.h, temp: num(x.TMP), pop: num(x.POP), sky: num(x.SKY), pty: num(x.PTY), rain: amount(x.PCP), snow: amount(x.SNO), tmn: num(x.TMN), tmx: num(x.TMX), wind: num(x.WSD) }));
}
export function daily(hours, today) {
  const days = new Map();
  for (const h of hours) if (h.date >= today) { if (!days.has(h.date)) days.set(h.date, []); days.get(h.date).push(h); }
  return [...days].slice(0, 5).map(([date, hs]) => {
    const has = k => hs.map(x => x[k]).filter(v => v != null);
    // 공식 최저·최고가 없으면, 하루 대부분의 예보가 있을 때만 시간별 값으로 계산한다.
    const full = hs.length >= 8;
    const mid = hs.find(x => x.h === 12) || hs[Math.floor(hs.length / 2)];
    const wet = hs.find(x => x.pty > 0);
    return {
      date, min: has("tmn")[0] ?? (full ? Math.min(...has("temp")) : null), max: has("tmx")[0] ?? (full ? Math.max(...has("temp")) : null),
      pop: has("pop").length ? Math.max(...has("pop")) : null, sky: mid.sky, pty: wet?.pty || 0,
    };
  }).filter(d => d.min != null || d.max != null);
}
export function feels(t, wind, hum) {
  if (t == null) return null;
  if (t <= 10 && wind > 1.3) { const v = (wind * 3.6) ** 0.16; return 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * v * t; }
  if (t >= 27 && hum != null) {
    const r = hum;
    return -8.784695 + 1.61139411 * t + 2.338549 * r - 0.14611605 * t * r - 0.012308094 * t * t - 0.016424828 * r * r + 0.002211732 * t * t * r + 0.00072546 * t * r * r - 0.000003582 * t * t * r * r;
  }
  return t;
}
const valid = v => v != null && v > -90 && v < 900 ? v : null; // 관측 결측은 ±900대로 온다

export async function kmaWeather(key, now = new Date()) {
  requireKey(key);
  const nb = nowcastBase(now), fb = forecastBase(now), mb = morningBase(now);
  const [obs, fresh, morning] = await Promise.all([
    call("getUltraSrtNcst", key, nb), memoCall("getVilageFcst", key, fb),
    memoCall("getVilageFcst", key, mb).catch(() => []),
  ]);
  const o = Object.fromEntries(obs.map(i => [i.category, valid(num(i.obsrValue))]));
  const all = mergeForecast(morning, fresh), today = ymd(now), h = kst(now).h;
  const cur = all.find(x => x.date === today && x.h === h);
  return {
    source: "기상청", basis: `${nb.base_time.slice(0, 2)}시 실황, ${fb.base_time.slice(0, 2)}시 발표 예보`,
    temp: o.T1H ?? null, feels: feels(o.T1H ?? null, o.WSD, o.REH), humidity: o.REH ?? null, wind: o.WSD ?? null, windDir: o.VEC ?? null,
    rain: o.RN1 ?? null, pty: o.PTY ?? cur?.pty ?? 0, sky: cur?.sky ?? null,
    hours: all, daily: daily(all, today),
  };
}

// WMO 날씨 코드 → 기상청식 하늘/강수 코드
export function fromWmo(c) {
  if (c == null) return { sky: null, pty: null };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { sky: 4, pty: 3 };
  if (c === 66 || c === 67 || c === 56 || c === 57) return { sky: 4, pty: 2 };
  if ((c >= 51 && c <= 65) || (c >= 80 && c <= 82)) return { sky: 4, pty: 1 };
  if (c >= 95) return { sky: 4, pty: 1, storm: true };
  if (c === 45 || c === 48) return { sky: 4, pty: 0, fog: true };
  return { sky: c <= 1 ? 1 : c === 2 ? 3 : 4, pty: 0 };
}
export async function openMeteo(now = new Date()) {
  const j = await getJson("https://api.open-meteo.com/v1/forecast?latitude=37.4292&longitude=126.9876" +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,pressure_msl" +
    "&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max,weather_code" +
    "&wind_speed_unit=ms&timezone=Asia%2FSeoul&forecast_days=5", { label: "Open-Meteo 날씨" });
  const c = j.current || {}, H = j.hourly || {}, D = j.daily || {}, w = fromWmo(c.weather_code);
  return {
    source: "Open-Meteo", basis: `${String(c.time || "").slice(11, 16)} 기준`,
    temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m), wind: num(c.wind_speed_10m), windDir: num(c.wind_direction_10m),
    rain: num(c.precipitation), pty: w.pty, sky: w.sky, fog: w.fog, storm: w.storm,
    gust: num(c.wind_gusts_10m), pressure: num(c.pressure_msl), uv: num(D.uv_index_max?.[0]),
    sunrise: D.sunrise?.[0]?.slice(11, 16) || null, sunset: D.sunset?.[0]?.slice(11, 16) || null,
    hours: (H.time || []).map((t, i) => { const x = fromWmo(H.weather_code?.[i]); return { date: t.slice(0, 10).replaceAll("-", ""), h: +t.slice(11, 13), temp: num(H.temperature_2m?.[i]), pop: num(H.precipitation_probability?.[i]), sky: x.sky, pty: x.pty, rain: null, snow: null, wind: num(H.wind_speed_10m?.[i]) }; }),
    daily: (D.time || []).map((t, i) => { const x = fromWmo(D.weather_code?.[i]); return { date: t.replaceAll("-", ""), min: num(D.temperature_2m_min?.[i]), max: num(D.temperature_2m_max?.[i]), pop: num(D.precipitation_probability_max?.[i]), sky: x.sky, pty: x.pty }; }),
  };
}
export async function airQuality() {
  const j = await getJson("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=37.4292&longitude=126.9876&current=pm10,pm2_5&timezone=Asia%2FSeoul", { label: "Open-Meteo 대기질" });
  return { pm10: num(j.current?.pm10), pm25: num(j.current?.pm2_5) };
}
// 기상청을 우선하고, 기상청에 없는 항목(돌풍·기압·자외선·일출몰)만 Open-Meteo로 채운다.
export async function weather(key, now = new Date()) {
  const [k, m, a] = await Promise.allSettled([kmaWeather(key, now), openMeteo(now), airQuality()]);
  if (k.status === "rejected" && m.status === "rejected") throw k.reason;
  const om = m.value, fallback = k.status === "rejected";
  const base = fallback ? om : k.value;
  return {
    ...base, fallback, fallbackReason: fallback ? k.reason.message : "",
    gust: om?.gust ?? null, pressure: om?.pressure ?? null, uv: om?.uv ?? null, sunrise: om?.sunrise ?? null, sunset: om?.sunset ?? null,
    fog: !(base.pty > 0) && !!om?.fog, storm: base.pty > 0 && !!om?.storm, air: a.value || null, at: new Date(),
  };
}

export function condition(w) {
  if (w.storm) return "storm";
  if (w.pty === 3 || w.pty === 7) return "snow";
  if (w.pty === 2 || w.pty === 6) return "sleet";
  if (w.pty > 0) return "rain";
  if (w.fog) return "fog";
  return w.sky === 1 ? "clear" : w.sky === 3 ? "partly" : w.sky === 4 ? "cloud" : "none";
}
export const CONDITION_NAME = { storm: "천둥번개", snow: "눈", sleet: "비 또는 눈", rain: "비", fog: "안개", clear: "맑음", partly: "구름 많음", cloud: "흐림", none: "하늘 정보 없음" };
