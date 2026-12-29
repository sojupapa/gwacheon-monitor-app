// 지도. Leaflet은 저장소에 함께 들어 있어 외부 CDN이 필요 없다.
import { $, h, text } from "./dom.js";
import { reduced } from "../fx.js";
let loading;
export function leaflet() {
  if (window.L) return Promise.resolve(window.L);
  loading ||= new Promise((ok, no) => {
    const css = h("link", { rel: "stylesheet", href: "vendor/leaflet.css" });
    const js = h("script", { src: "vendor/leaflet.js", onload: () => window.L ? ok(window.L) : no(new Error("Leaflet")), onerror: () => { loading = null; no(new Error("Leaflet")); } });
    document.head.append(css, js);
  });
  return loading;
}
export const STATION = [37.42656, 126.98982]; // 정부과천청사역
export async function createMap(box, center, zoom) {
  const L = await leaflet();
  box.replaceChildren();
  const map = L.map(box, { zoomControl: false, scrollWheelZoom: false }).setView(center, zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  map.attributionControl.setPrefix("Leaflet");
  L.control.zoom({ position: "topright" }).addTo(map);
  new ResizeObserver(() => map.invalidateSize()).observe(box);
  return map;
}
export const pin = (label, cls = "") => {
  const box = h(`div.mpin${cls}`, h("span", label));
  return window.L.divIcon({ className: "", html: box, iconSize: [0, 0], iconAnchor: [0, 0] });
};

// 이전 위치에서 새 위치까지 약 1.9초 동안 이동. path가 있으면 정류장들을 따라간다.
export function moveAlong(marker, path, ms = 1900) {
  cancelAnimationFrame(marker._raf);
  const end = path.at(-1);
  if (reduced() || document.hidden || path.length < 2) { marker.setLatLng(end); return; }
  const len = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], (p[1] - path[i][1]) * 0.79));
  const total = len.reduce((a, b) => a + b, 0);
  if (!total) { marker.setLatLng(end); return; }
  const t0 = performance.now();
  const step = t => {
    const k = Math.min(1, (t - t0) / ms);
    let rest = (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2) * total, i = 0;
    while (i < len.length - 1 && rest > len[i]) rest -= len[i++];
    const f = len[i] ? Math.min(1, rest / len[i]) : 1, a = path[i], b = path[i + 1];
    marker.setLatLng([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    if (k < 1) marker._raf = requestAnimationFrame(step); else marker.setLatLng(end);
  };
  marker._raf = requestAnimationFrame(step);
}

let map = null, creating = null, busM = null, busKey = "", lastSeq = null, line = null, touched = false;
const stopMs = new Map();
export function mountMap(box, retry) {
  creating ||= createMap(box, STATION, 14).then(m => {
    map = m; m.on("dragstart zoomstart", e => { if (e.type === "dragstart") touched = true; });
    window.L.marker(STATION, { icon: pin("4호선 정부과천청사역", ".sub"), zIndexOffset: -100 }).addTo(m);
    return m;
  }).catch(() => { creating = null; box.replaceChildren(h("p.msg", "지도를 불러오지 못했습니다. 다른 정보는 정상입니다. ", h("button", { type: "button", onclick: () => mountMap(box, retry)?.then(retry) }, "다시 시도"))); });
  return creating;
}
// pos: { lat, lng, kind: "gps"|"seq", seq, heading, speed, near, at } 또는 null
export function renderMap(stops, pos, hero, stations) {
  if (!map) return;
  const L = window.L, keep = new Set();
  for (const s of stops) if (Number.isFinite(s.x) && Number.isFinite(s.y) && s.x) {
    keep.add(s.id);
    if (!stopMs.has(s.id)) stopMs.set(s.id, L.marker([s.y, s.x], { icon: pin(s.stationName, stopMs.size % 2 ? ".right" : ".left") }).addTo(map));
    else stopMs.get(s.id).setLatLng([s.y, s.x]);
  }
  for (const [id, m] of stopMs) if (!keep.has(id)) { m.remove(); stopMs.delete(id); }
  const badge = $("#mapBadge"), note = $("#mapNote");
  if (!pos) {
    busM?.remove(); busM = null; line?.remove(); line = null; busKey = ""; badge.hidden = true;
    text(note, `${hero.routeName}번 버스 위치를 확인할 수 없어 정류장만 표시합니다.`);
    return;
  }
  const to = [pos.lat, pos.lng], key = `${hero.routeName}${pos.plate}`;
  const icon = pin(`${hero.routeName}${pos.speed != null ? ` ${Math.round(pos.speed)}km/h` : ""}`, ".bus");
  if (pos.heading != null) icon.options.html.prepend(h("i.arrow", { style: `transform:rotate(${pos.heading}deg)` }));
  if (!busM || busKey !== key) { busM?.remove(); busM = L.marker(to, { icon, zIndexOffset: 500 }).addTo(map); }
  else {
    busM.setIcon(icon);
    const c = busM.getLatLng(), mid = pos.kind === "seq" && pos.seq != null && lastSeq != null && pos.seq > lastSeq ? stations.filter(s => s.seq > lastSeq && s.seq < pos.seq && s.x).map(s => [s.y, s.x]) : [];
    if (c.lat !== to[0] || c.lng !== to[1]) moveAlong(busM, [[c.lat, c.lng], ...mid, to]);
  }
  busKey = key; lastSeq = pos.seq ?? null;
  const rest = pos.seq != null && pos.goalSeq ? stations.filter(s => s.seq >= pos.seq && s.seq <= pos.goalSeq && s.x).map(s => [s.y, s.x]) : [];
  if (pos.kind === "gps" && rest.length) rest[0] = to;
  line?.remove(); line = rest.length > 1 ? L.polyline(rest, { color: "#ff5a52", weight: 4, opacity: 0.55, dashArray: "2 9" }).addTo(map) : null;
  if (!touched) map.fitBounds(L.latLngBounds([to, ...[...stopMs.values()].map(m => m.getLatLng())]).pad(0.18), { maxZoom: 15 });
  badge.hidden = false; badge.className = "tag" + (pos.kind === "gps" ? " live" : ""); text(badge, pos.kind === "gps" ? "실제 GPS" : "정류장 좌표 기준");
  text(note, pos.kind === "gps" ? `행정안전부 초정밀버스 GPS${pos.clock ? `, ${pos.clock} 수집` : ""}. 점선은 남은 정류장을 이은 선입니다.`
    : `${pos.near} 정류장 좌표에 표시했습니다. GPS가 아닙니다. 점선은 남은 정류장을 이은 선으로 실제 도로와 다를 수 있습니다.`);
}
