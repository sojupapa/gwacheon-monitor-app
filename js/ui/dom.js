export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
// h("div.card", {onclick}, "글", 자식요소) — 글은 항상 텍스트로 들어가 외부 데이터의 태그가 실행되지 않는다.
export function h(spec, props, ...kids) {
  const [tag, ...cls] = spec.split(".");
  const el = document.createElement(tag || "div");
  if (cls.length) el.className = cls.join(" ");
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else if (k in el && !k.startsWith("aria") && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false && x !== ""));
  return el;
}
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter(x => x != null && x !== false && x !== ""));
export const text = (el, v) => { if (el.textContent !== String(v)) el.textContent = v; };
let timer;
export function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(timer); timer = setTimeout(() => t.classList.remove("on"), 3200);
}
export const fmt = (n, d = 0) => Number(n).toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });
// 버스 종류별 색 (수도권 버스 색 체계)
export function busColor(typeCd, name = "") {
  if ([11, 14, 16, 21].includes(typeCd)) return "red";
  if ([30].includes(typeCd)) return "yellow";
  if ([12, 22].includes(typeCd)) return "blue";
  if (typeCd != null) return "green";
  return /^\d{4}(-\d+)?$/.test(name) ? "red" : "green";
}
const paths = {
  refresh: "M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7", speak: "M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
  gear: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5", plus: "M12 5v14M5 12h14", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", pin: "M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", star: "M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7 9.6 9z", edit: "M5 19l1-4L16 5l3 3L9 18l-4 1z", close: "M6 6l12 12M18 6L6 18",
};
export function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "ic"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(s.namespaceURI, "path"); p.setAttribute("d", paths[name]); s.append(p);
  return s;
}
