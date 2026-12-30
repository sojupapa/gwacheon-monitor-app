// 직접 그린 날씨 그림과 메뉴 아이콘
import { condition, CONDITION_NAME } from "../../js/sources/weather.js";
const NS = "http://www.w3.org/2000/svg";
const svg = (cls, box, inner, label) => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", box); s.setAttribute("class", cls); label ? (s.setAttribute("role", "img"), s.setAttribute("aria-label", label)) : s.setAttribute("aria-hidden", "true"); s.innerHTML = inner; return s; };
const sun = '<circle cx="16" cy="16" r="6.5" fill="#ffb938"/><path d="M16 3v3.500M16 25.500V29M3 16h3.500M25.500 16H29M6.800 6.800l2.500 2.500M22.700 22.700l2.500 2.500M25.200 6.800l-2.500 2.500M9.300 22.700l-2.500 2.500" stroke="#ffb938" stroke-width="2.400" stroke-linecap="round"/>';
const moon = '<path d="M21.500 20.500A10 10 0 0 1 12.800 5.500a11 11 0 1 0 13.200 13.800 10 10 0 0 1-4.500 1.200z" fill="#c9d4f7"/>';
const cloud = (y = 0) => `<path transform="translate(0 ${y})" d="M9.500 24h13.500a5.800 5.800 0 0 0 .7-11.550A8.200 8.200 0 0 0 8.300 14.200 5 5 0 0 0 9.500 24z" fill="var(--cloud,#b7c4e4)"/>`;
const drop = (x, y) => `<path d="M${x} ${y}l-1.600 4.200" stroke="#4b9bff" stroke-width="2.500" stroke-linecap="round"/>`, flake = (x, y) => `<circle cx="${x}" cy="${y}" r="1.900" fill="var(--flake,#fff)"/>`;
const G = { clear: sun, moon, cloud: cloud(0), partly: `<g transform="translate(9 -4) scale(.78)">${sun}</g>${cloud(3)}`, rain: cloud(-4) + drop(11, 23) + drop(17, 23) + drop(23, 23), snow: cloud(-4) + flake(10, 25) + flake(16, 28) + flake(22, 25), sleet: cloud(-4) + drop(11, 23) + flake(20, 26), storm: `${cloud(-4)}<path d="M17 19l-4.500 6h4l-1.500 5 6-7h-4l2-4z" fill="#ffb938"/>`, fog: `${cloud(-5)}<path d="M7 24h18M10 28h13" stroke="var(--cloud,#b7c4e4)" stroke-width="2.400" stroke-linecap="round"/>`, none: "" };
export function wx(x, night) { const c = condition(x); return svg("wxi", "0 0 32 32", c === "clear" && night ? G.moon : G[c], CONDITION_NAME[c]); }
const I = {
  home: "M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z", transit: "M5 5h14v12H5zM5 11h14M8 20v-3M16 20v-3M8 14.200h.01M16 14.200h.01", weather: "M8 19h9a4 4 0 0 0 .5-7.970A6 6 0 0 0 6 12.500 3.300 3.300 0 0 0 8 19z",
  calendar: "M4 6h16v14H4zM4 10.500h16M8 3.500V8M16 3.500V8M8 14h2M14 14h2", market: "M4 20h16M4 15l5-5 4 3 7-8M20 5h-4.500M20 5v4.500", photo: "M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9h.01", memo: "M5 4h14v11l-5 5H5zM14 20v-5h5M8.500 8.500h7M8.500 12h4",
  alarm: "M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9.500V13l2.500 1.500M4 6.500L7 4M20 6.500L17 4", mic: "M12 4a2.500 2.500 0 0 0-2.500 2.500v5a2.500 2.500 0 0 0 5 0v-5A2.500 2.500 0 0 0 12 4zM6 11.500a6 6 0 0 0 12 0M12 17.500V21", settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4.500v5M8 14.500v5",
};
export const nav = n => svg("ni", "0 0 24 24", `<path d="${I[n]}"/>`);
