// 정류장 추가: 검색(정류장명·번호·버스번호)과 지도
import { $, $$, fill, h, icon, toast } from "./dom.js";
import { createMap, pin, STATION } from "./map.js";
import * as bus from "../sources/bus.js";

export function openAdd(dlg, { key, addStop, setHero, has }) {
  let map = null, pins = [], seq = 0;
  const results = h("ul.res"), mapResults = h("ul.res"), box = h("div.map");
  const input = h("input", { type: "search", placeholder: "정류장 이름, 번호 또는 버스번호", "aria-label": "검색어", enterKeyHint: "search" });
  const addBtn = s => {
    const b = h("button", { type: "button", disabled: has(s), onclick: () => { addStop(s); b.disabled = true; b.textContent = "추가됨"; } }, has(s) ? "추가됨" : "추가");
    return b;
  };
  const stationRow = s => h("li", h("div", s.stationName, h("span", [s.mobileNo && `번호 ${s.mobileNo}`, s.regionName].filter(Boolean).join(", "))), addBtn(s));
  const busy = (box, p) => { const my = ++seq; fill(box, h("li", h("div", "찾는 중"))); return p.then(els => my === seq && fill(box, els.length ? els : h("li", h("div", "검색 결과가 없습니다. 이름을 줄이거나 번호로 찾아보세요.")))).catch(e => my === seq && fill(box, h("li", h("div.warn", e.message)))); };

  async function search() {
    const t = input.value.trim(); if (!t) return [];
    // 숫자로 시작하는 짧은 검색어는 버스번호일 수 있어 둘 다 찾는다.
    const maybeBus = /^[0-9A-Za-z가-힣]{0,4}\d[\d-]*$/.test(t);
    const jobs = [t.length >= 2 ? bus.searchStations(key, t) : [], maybeBus ? bus.searchRoutes(key, t) : []];
    const [st, rt] = await Promise.allSettled(jobs.map(j => Promise.resolve(j)));
    const routes = (rt.value || []).sort((a, b) => (b.routeName === t) - (a.routeName === t));
    if (!st.value?.length && !routes.length && (st.reason || rt.reason)) throw st.reason || rt.reason;
    return [
      ...routes.slice(0, 15).map(r => h("li", h("div", `${r.routeName}번`, h("span", [r.typeName, r.regionName, r.start && `${r.start} ↔ ${r.end}`].filter(Boolean).join(", "))), h("button", { type: "button", onclick: () => busy(results, viaRoute(r)) }, "정류장 고르기"))),
      ...(st.value || []).slice(0, 40).map(stationRow),
    ];
  }
  async function viaRoute(r) {
    const list = await bus.routeStations(key, r.routeId);
    return [h("li", h("div", `${r.routeName}번 경유 정류장 ${list.length}곳`, h("span", "운행 순서입니다. 같은 이름이면 방향을 확인하세요.")), h("button", { type: "button", onclick: () => busy(results, search()) }, "뒤로")),
      ...list.map(s => h("li", h("div", `${s.seq}. ${s.stationName}`, h("span", s.mobileNo ? `번호 ${s.mobileNo}` : "번호 없음")),
        h("button", { type: "button", onclick: () => { setHero({ routeName: r.routeName, routeId: r.routeId, stationId: s.stationId, stationName: s.stationName, mobileNo: s.mobileNo, x: s.x, y: s.y }); toast(`대표 버스를 ${r.routeName}번, ${s.stationName}으로 바꿨습니다`); } }, "대표 버스로"), addBtn(s)))];
  }
  async function around() {
    if (!map) return [];
    const c = map.getCenter(), list = await bus.stationsAround(key, c.lng.toFixed(6), c.lat.toFixed(6));
    pins.forEach(p => p.remove());
    pins = list.filter(s => s.x && s.y).map(s => window.L.marker([s.y, s.x], { icon: pin(s.stationName) }).addTo(map).on("click", () => { addStop(s); fill(mapResults, list.map(stationRow)); }));
    return list.map(stationRow);
  }
  const panes = {
    find: h("div", h("form.find", { onsubmit: e => { e.preventDefault(); busy(results, search()); } }, input, h("button.strong", { type: "submit" }, "찾기")), results),
    map: h("div", { hidden: true }, h("p.hint", "지도를 옮긴 뒤 ‘이 주변 찾기’를 누르세요. 지도의 정류장 이름을 눌러도 추가됩니다."), box,
      h("div.acts", h("button", { type: "button", onclick: () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { map?.setView([p.coords.latitude, p.coords.longitude], 16); busy(mapResults, around()); }, () => toast("위치를 가져오지 못했습니다. 브라우저의 위치 권한을 확인하세요."), { timeout: 10000 }) : toast("이 기기에서는 위치를 쓸 수 없습니다.") }, "내 위치"),
        h("button.strong", { type: "button", onclick: () => busy(mapResults, around()) }, "이 주변 찾기")), h("br"), mapResults),
  };
  const tab = (id, name) => h("button", { type: "button", role: "tab", "aria-selected": String(id === "find"), onclick: async e => {
    $$("[role=tab]", dlg).forEach(b => b.setAttribute("aria-selected", String(b === e.currentTarget)));
    for (const k in panes) panes[k].hidden = k !== id;
    if (id === "map" && !map) { try { map = await createMap(box, STATION, 16); } catch { fill(box, h("p", "지도를 불러오지 못했습니다. 검색으로 추가하세요.")); } }
  } }, name);
  fill(dlg, h("div.head", h("h2", "정류장 추가"), h("button", { type: "button", "aria-label": "닫기", onclick: () => dlg.close() }, icon("close"))),
    h("div.tabs", { role: "tablist" }, tab("find", "검색"), tab("map", "지도")), panes.find, panes.map);
  dlg.onclose = () => { map?.remove(); map = null; };
  dlg.showModal(); input.focus();
}
