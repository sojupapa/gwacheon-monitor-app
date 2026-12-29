import { $, $$, fill, h, icon, toast } from "./dom.js";
import { callCounts, diagnostics } from "../net.js";
import { hm } from "../kst.js";
import * as voice from "../voice.js";

const LIMITS = { "초정밀버스 GPS": 5000 };
export function diagText(version) {
  const n = callCounts();
  return [`과천 모니터 ${version} 연결 진단, ${new Date().toISOString()}`,
    ...[...diagnostics].map(([k, d]) => `${k}: ${d.ok ? "정상" : `실패 ${d.message}`}${d.ms != null ? ` ${d.ms}ms` : ""}, 오늘 ${n[k] || 0}회${d.note ? `, ${d.note}` : ""}`)].join("\n");
}
export function openSettings(dlg, state, { save, reset, version, builtInKeys }) {
  const f = {};
  const inp = (k, props, value = state[k]) => (f[k] = h("input", { ...props, value: value ?? "" }));
  const field = (name, el, hint) => h("label", name, el, hint && h("small", hint));
  const check = (k, name) => h("label.ck", f[k] = h("input", { type: "checkbox", checked: !!state[k] }), name);
  const group = (name, ...kids) => h("fieldset", h("legend", name), ...kids);
  const days = f.commuteDays = h("select", h("option", { value: "weekday" }, "평일"), h("option", { value: "everyday" }, "매일")); days.value = state.commuteDays;
  const main = h("form", { id: "setForm", onsubmit: e => { e.preventDefault(); submit(); } },
    group("출근시간", h("div.two", field("시작", inp("commuteStart", { type: "time", required: true })), field("끝", inp("commuteEnd", { type: "time", required: true })), field("요일", days)),
      h("div.two", field("출근시간 갱신(초)", inp("refreshCommuteSec", { type: "number", min: 30, max: 600 })), field("평소 갱신(초)", inp("refreshNormalSec", { type: "number", min: 60, max: 3600 }))),
      h("p.hint", "새벽 1시부터 4시 30분까지는 호출 한도를 아끼려고 30분마다 갱신합니다.")),
    group("음성", check("voiceEnabled", "출근시간에 도착이 가까워지면 말하기"),
      h("div.two", field("몇 분 전부터", inp("voiceLeadMin", { type: "number", min: 1, max: 60 }), "그 뒤 10분, 5분, 1분 전에 다시 알립니다."),
        field("알릴 교통편", inp("voiceRoutes", { type: "text" }, state.voiceRoutes.join(", ")), "쉼표로 구분. 예: 7007-1, 4호선. 4호선은 5분 전에 한 번만 알립니다.")),
      check("voiceAutoBrief", "갱신할 때마다 전체 읽어주기"),
      h("div.acts", h("button", { type: "button", onclick: () => toast(voice.unlock("음성이 켜졌습니다.") ? "음성이 켜졌습니다" : "이 브라우저는 음성을 지원하지 않습니다") }, "음성 켜기·테스트"), h("button", { type: "button", onclick: voice.stop }, "읽기 중단")),
      h("p.hint", "앱을 새로 열 때마다 화면을 한 번 눌러야 소리가 납니다. 화면이 꺼지거나 다른 앱으로 가면 갱신과 알림이 멈추니 ‘화면유지’를 켜 두세요.")),
    group("관심종목", field("종목코드", inp("stockCodes", { type: "text", inputMode: "numeric" }, state.stockCodes.join(", ")), "6자리 코드, 쉼표로 구분")),
    group("4호선 실시간", field("중계 서버 주소", inp("relayUrl", { type: "url", placeholder: "https://" }), "비우면 시간표로 표시합니다. 만드는 방법은 저장소의 relay/README.md에 있습니다.")),
    group("인증키", field("공공데이터포털 (디코딩 키)", inp("apiKey", { type: "password", autocomplete: "off", placeholder: builtInKeys ? "비우면 기본 키 사용" : "키를 붙여넣으세요" })),
      field("서울 열린데이터광장", inp("seoulKey", { type: "password", autocomplete: "off", placeholder: "중계 서버를 쓰면 필요 없음" })), h("p.hint", "입력한 키는 이 기기에만 저장되고, 해당 API를 부를 때만 전송됩니다.")),
    group("설치", h("p.hint", "크롬 메뉴에서 ‘홈 화면에 추가’를 누르면 앱처럼 열립니다. 태블릿은 충전기를 꽂고 ‘화면유지’를 켜 두세요.")),
    h("div.foot", h("button", { type: "button", onclick: () => { if (confirm("정류장과 설정을 모두 기본값으로 되돌릴까요? 입력한 인증키도 지워집니다.")) { reset(); dlg.close(); } } }, "초기화"), h("button.strong", { type: "submit" }, "저장")));
  const diag = h("div", { hidden: true });
  function drawDiag() {
    const n = callCounts();
    fill(diag, h("p.hint", "데이터별 마지막 연결 상태입니다. 호출 수는 이 기기만 센 값이라 여러 대를 쓰면 합산해서 보세요."), h("br"),
      h("div.diag", [...diagnostics].map(([k, d]) => h("div", h("b", k, h(d.ok ? "span.ok" : "span.no", d.ok ? "정상" : "실패")), `${d.at ? hm(new Date(d.at)) : "–"}${d.ms != null ? `, ${d.ms}ms` : ""}, 오늘 ${n[k] || 0}회${/Open-Meteo|파일|중계/.test(k) ? "" : ` / 하루 ${LIMITS[k] || 1000}회`}`, !d.ok && h("p.warn", d.message), d.note && h("p.src", d.note)))), h("br"),
      h("div.acts", h("button", { type: "button", onclick: async () => { try { await navigator.clipboard.writeText(diagText(version)); toast("진단 내용을 복사했습니다"); } catch { toast("복사하지 못했습니다"); } } }, "진단 복사"), h("button", { type: "button", onclick: drawDiag }, "다시 보기")), h("p.src", `버전 ${version}`));
  }
  const tab = (name, on) => h("button", { type: "button", role: "tab", "aria-selected": String(on), onclick: e => { const d = name === "연결 진단"; main.hidden = d; diag.hidden = !d; if (d) drawDiag(); $$("[role=tab]", dlg).forEach(b => b.setAttribute("aria-selected", String(b === e.currentTarget))); } }, name);
  function submit() {
    const list = s => [...new Set(s.split(/[,\s]+/).map(x => x.trim()).filter(Boolean))];
    const codes = list(f.stockCodes.value), bad = codes.find(c => !/^[0-9A-Z]{6}$/i.test(c));
    if (bad) return toast(`종목코드 ${bad}을 확인하세요. 6자리여야 합니다`);
    if (f.commuteStart.value >= f.commuteEnd.value) return toast("출근시간의 끝이 시작보다 늦어야 합니다");
    const relay = f.relayUrl.value.trim();
    if (relay && !relay.startsWith("https://")) return toast("중계 서버 주소는 https://로 시작해야 합니다");
    save({ commuteStart: f.commuteStart.value, commuteEnd: f.commuteEnd.value, commuteDays: days.value, refreshCommuteSec: +f.refreshCommuteSec.value, refreshNormalSec: +f.refreshNormalSec.value,
      voiceEnabled: f.voiceEnabled.checked, voiceLeadMin: +f.voiceLeadMin.value, voiceRoutes: list(f.voiceRoutes.value), voiceAutoBrief: f.voiceAutoBrief.checked,
      stockCodes: codes, relayUrl: relay, apiKey: f.apiKey.value.trim(), seoulKey: f.seoulKey.value.trim() });
    if (f.voiceEnabled.checked) voice.unlock(); // 저장 버튼을 누른 순간이라 음성을 켤 수 있다
    dlg.close(); toast("저장했습니다");
  }
  fill(dlg, h("div.head", h("h2", "설정"), h("button", { type: "button", "aria-label": "닫기", onclick: () => dlg.close() }, icon("close"))), h("div.tabs", { role: "tablist" }, tab("설정", true), tab("연결 진단", false)), main, diag);
  dlg.showModal();
}
