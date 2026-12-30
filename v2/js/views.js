// 카드를 눌렀을 때 열리는 큰 화면들
import { $, fill, h, icon, text, toast } from "../../js/ui/dom.js";
import { DOW, kst, ymd } from "../../js/kst.js";
import { eventRow } from "./home.js";
import { dateOf, dday, dowOf, holiday, lunar, lunarText, shift } from "./calendar.js";
import { REPEAT, repeatText } from "./alarm.js";
import * as photos from "./photos.js";
import * as memo from "./memo.js";
import { backup, MODES } from "./prefs.js";
import * as market from "./market.js";

const field = (name, el, hint) => h("label", name, el, hint && h("small", hint));
const input = (type, props = {}) => h("input", { type, ...props });
const btn = (label, onclick, cls = "") => h(`button${cls}`, { type: "button", onclick }, label);
const del = (label, onclick) => h("button.x", { type: "button", "aria-label": label, onclick }, icon("trash"));
const dateIn = v => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`, dateOut = v => v.replaceAll("-", "");
const longDay = d => `${+d.slice(4, 6)}월 ${+d.slice(6)}일 ${DOW[dowOf(d)]}요일`;
const COLORS = ["#2f7de1", "#0f9d6b", "#d9483b", "#9a5bd6", "#c77700"];

let month = null, picked = null;
export const openDay = d => { month = d.slice(0, 6); picked = d; };
function calendar(box, A) {
  const t = ymd(); month ||= t.slice(0, 6); picked ||= t;
  const first = `${month}01`, start = shift(first, -dowOf(first)), move = n => { const k = kst(dateOf(first)), v = k.y * 12 + k.mo - 1 + n; month = `${Math.floor(v / 12)}${String(v % 12 + 1).padStart(2, "0")}`; picked = month === t.slice(0, 6) ? t : `${month}01`; A.redraw(); A.refreshCalendars(); };
  const weeks = dowOf(first) + new Date(Date.UTC(+month.slice(0, 4), +month.slice(4), 0)).getUTCDate() > 35 ? 6 : 5;
  const on = A.events(), of = d => on.filter(e => e.day === d);
  const grid = h("div.month", DOW.map(d => h("span.hd", d)), Array.from({ length: weeks * 7 }, (_, i) => {
    const d = shift(start, i), l = lunar(d), hol = holiday(d), ev = of(d);
    return h("button.md" + (d === t ? ".today" : "") + (d === picked ? ".sel" : "") + (d.slice(0, 6) !== month ? ".out" : "") + (dowOf(d) === 0 || hol ? ".off" : dowOf(d) === 6 ? ".sat" : ""), { type: "button", "aria-label": `${longDay(d)} ${hol} 일정 ${ev.length}개`, "aria-pressed": String(d === picked), onclick: () => { picked = d; A.redraw(); } },
      h("span.dn", h("b.num", +d.slice(6)), l && (l.d === 1 || l.d === 15 || dowOf(d) === 0) && h("small", `${l.leap ? "윤" : ""}${l.m}.${l.d}`)), hol && h("em", hol), ev.slice(0, hol ? 1 : 2).map(e => h("i.eb", { style: `--k:${e.color}` }, e.title)), ev.length > (hol ? 1 : 2) && h("small.more", `+${ev.length - (hol ? 1 : 2)}`));
  }));
  const list = of(picked), dds = A.U.ddays.map(x => ({ x, r: dday(x, t) })).filter(v => v.r).sort((a, b) => Math.abs(a.r.days) - Math.abs(b.r.days));
  const form = { name: input("text", { placeholder: "예: 결혼기념일", maxLength: 20, required: true }), date: input("date", { value: dateIn(picked), required: true }), type: h("select", h("option", { value: "once" }, "그날까지"), h("option", { value: "yearly" }, "매년 (양력)"), h("option", { value: "lunar" }, "매년 (음력)"), h("option", { value: "since" }, "며칠째인지 세기")) };
  fill(box, h("div.cal", h("div", h("div.chead", btn("이전", () => move(-1)), h("h2", `${+month.slice(0, 4)}년 ${+month.slice(4)}월`), btn("다음", () => move(1)), month !== t.slice(0, 6) && btn("오늘", () => { openDay(t); A.redraw(); })), grid),
    h("aside", h("section.pane", h("h2", longDay(picked)), h("p.src", `${lunarText(picked)}${holiday(picked) ? `, ${holiday(picked)}` : ""}`), list.length ? h("ul.ev", list.map(eventRow)) : h("p.msg", A.U.calendars.length ? "일정이 없습니다." : "연결한 캘린더가 없습니다."), !A.U.calendars.length && btn("캘린더 연결하기", () => A.open("settings")), A.calError() && h("p.src.warn", A.calError())),
      h("section.pane", h("h2", "디데이"), dds.length ? h("ul.dl", dds.map(({ x, r }) => h("li", h("span", x.name, h("small", x.type === "lunar" ? `음력 ${+x.date.slice(4, 6)}월 ${+x.date.slice(6)}일${r.date ? `, 올해는 ${longDay(r.date)}`.replace("올해는", "다음은") : ""}` : longDay(r.date || x.date))), h("b.num", r.text), del(`${x.name} 지우기`, () => A.set({ ddays: A.U.ddays.filter(y => y !== x) }))))) : h("p.msg", "생일, 기념일, 시험일을 등록해 두세요."),
        h("form.add", { onsubmit: e => { e.preventDefault(); A.set({ ddays: [...A.U.ddays, { id: `d${Date.now()}`, name: form.name.value.trim(), date: dateOut(form.date.value), type: form.type.value }] }); } }, form.name, h("div.two", form.date, form.type), h("small.hint", "음력은 음력 월·일을 날짜 칸에 그대로 넣으세요."), h("button.strong", { type: "submit" }, "디데이 추가"))))));
}

async function memoView(box, A) {
  const i = input("text", { placeholder: "예: 우유 사 오기", maxLength: 200, required: true, "aria-label": "메모 내용" }), qr = h("div.qr-box");
  const active = A.U.memos.filter(m => !m.done), done = A.U.memos.filter(m => m.done), row = m => h("li" + (m.done ? ".done" : ""), h("button.chk", { type: "button", "aria-label": m.done ? "다시 남겨 두기" : "끝냄", onclick: () => A.memo.toggle(m.id) }), h("span", m.text, m.phone && h("small", "휴대폰에서 보냄")), del("메모 지우기", () => A.set({ memos: A.U.memos.filter(x => x.id !== m.id) })));
  fill(box, h("div.split", h("section.pane", h("form.find", { onsubmit: e => { e.preventDefault(); if (i.value.trim()) A.memo.add(i.value.trim()); } }, i, h("button.strong", { type: "submit" }, "추가")), active.length || done.length ? h("ul.mm.big", [...active, ...done].map(row)) : h("p.msg", "적어 둘 일을 추가하세요. ‘우유 사 오기 메모해 줘’라고 말해도 됩니다."), done.length > 0 && btn("끝낸 메모 지우기", () => A.set({ memos: active }))),
    h("section.pane", h("h2", "휴대폰에서 보내기"), qr)));
  if (!A.U.link) return fill(qr, h("p.hint", "켜면 QR이 나옵니다. 가족이 휴대폰으로 찍어 메모를 보내면 1분 안에 이 화면에 뜹니다."), btn("휴대폰 메모 켜기", () => A.set({ link: memo.newLink(), since: null }), ".strong"));
  const url = `${location.origin}${location.pathname.replace(/[^/]*$/, "")}memo.html#${A.U.link.topic}.${A.U.link.key}`;
  try { const { default: qrcode } = await import("../../vendor/qrcode.mjs"), q = qrcode(0, "M"); q.addData(url); q.make(); const t = document.createElement("template"); t.innerHTML = q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); fill(qr, h("div.qrc", t.content.firstChild)); } catch { fill(qr, h("p.msg", "QR을 만들지 못했습니다. 주소를 복사해 보내세요.")); }
  qr.append(h("p.hint", "이 QR을 가진 사람은 누구나 메모를 보낼 수 있습니다. 내용은 암호화되어 공개 전달 서비스(ntfy.sh)를 거칩니다."), h("div.acts", btn("주소 복사", async () => { try { await navigator.clipboard.writeText(url); toast("주소를 복사했습니다"); } catch { toast("복사하지 못했습니다"); } }), btn("새 QR로 바꾸기", () => confirm("지금까지 나눠 준 QR은 더는 쓸 수 없게 됩니다. 바꿀까요?") && A.set({ link: memo.newLink(), since: null })), btn("끄기", () => A.set({ link: null, since: null }))));
}

function alarmView(box, A) {
  const time = input("time", { required: true, value: "07:00" }), label = input("text", { placeholder: "이름 (선택)", maxLength: 30 }), rep = h("select", Object.entries(REPEAT).map(([k, n]) => h("option", { value: k }, n))), min = input("number", { min: 1, max: 600, value: 10, required: true });
  const timers = A.timers();
  fill(box, h("div.split", h("section.pane", h("h2", "알람"), A.U.alarms.length ? h("ul.al", A.U.alarms.map(a => h("li" + (a.on ? "" : ".done"), h("b.num", a.time), h("span", a.label || "알람", h("small", repeatText(a))), h("input.sw", { type: "checkbox", checked: a.on, "aria-label": `${a.time} 알람 켜기`, onchange: e => A.set({ alarms: A.U.alarms.map(x => x === a ? { ...a, on: e.target.checked, last: null } : x) }) }), del("알람 지우기", () => A.set({ alarms: A.U.alarms.filter(x => x !== a) }))))) : h("p.msg", "등록한 알람이 없습니다."),
    h("form.add", { onsubmit: e => { e.preventDefault(); A.addAlarm({ time: time.value, label: label.value.trim(), repeat: rep.value }); } }, h("div.two", time, rep), label, h("button.strong", { type: "submit" }, "알람 추가"))),
  h("section.pane", h("h2", "타이머"), timers.length > 0 && h("ul.al", timers.map(t => h("li", h("b.num.left", { "data-end": t.end }, ""), h("span", t.label || "타이머"), del("타이머 지우기", () => A.removeTimer(t.id))))), h("div.acts", [1, 3, 5, 10, 20, 30].map(n => btn(`${n}분`, () => A.addTimer(n * 60, "")))),
    h("form.find", { onsubmit: e => { e.preventDefault(); A.addTimer(+min.value * 60, ""); } }, min, h("button.strong", { type: "submit" }, "분 타이머 시작")), h("p.hint", "이 앱이 켜져 있고 화면이 꺼지지 않은 동안만 울립니다. 놓치면 안 되는 기상 알람은 휴대폰에도 맞춰 두세요."))));
}

async function photoView(box, A) {
  let ids = []; try { ids = await photos.keys(); } catch { /* 저장소를 쓸 수 없는 환경 */ }
  const file = input("file", { accept: "image/*", multiple: true, hidden: true, onchange: async () => {
    let ok = 0, bad = 0; const list = [...file.files];
    for (const f of list) { try { await photos.add(f); ok++; } catch { bad++; } text(prog, `${ok + bad} / ${list.length}장 저장 중`); }
    toast(`${ok}장을 추가했습니다${bad ? `. ${bad}장은 열 수 없는 형식이거나 저장 공간이 부족합니다` : ""}`); A.photosChanged(); A.redraw();
  } }), prog = h("p.src"), sec = h("select", { onchange: e => A.set({ photoSec: +e.target.value }) }, [[5, "5초"], [10, "10초"], [30, "30초"], [60, "1분"], [300, "5분"], [1800, "30분"]].map(([v, n]) => h("option", { value: v, selected: A.U.photoSec === v }, n)));
  const grid = h("div.ph");
  fill(box, h("section.pane", h("div.chead", h("h2", `사진 ${ids.length}장`), field("넘기는 간격", sec), btn("액자로 보기", () => A.setMode("frame")), btn("사진 추가", () => file.click(), ".strong"), ids.length > 0 && btn("모두 지우기", async () => { if (confirm(`사진 ${ids.length}장을 이 앱에서 지울까요? 원본은 그대로 있습니다.`)) { await photos.clear(); A.photosChanged(); A.redraw(); } })), file, prog,
    ids.length ? grid : h("p.msg", "거실과 액자 화면에 띄울 사진을 추가하세요."), h("p.hint", "사진은 이 기기 안에만 저장되고 어디로도 전송되지 않습니다. 예전 같은 날짜에 찍은 사진은 그날 더 자주 나옵니다.")));
  for (const id of ids.slice(-60).reverse()) {
    if (!grid.isConnected) return;
    const p = await photos.get(id); if (!p) continue; const u = URL.createObjectURL(p.blob);
    grid.append(h("figure", h("img", { src: u, alt: `${longDay(p.day)} 사진`, onload: () => URL.revokeObjectURL(u) }), del("사진 지우기", async e => { e.currentTarget.closest("figure").remove(); await photos.remove(id); A.photosChanged(); })));
  }
}

export const youtubeId = s => { try { const u = new URL(s.trim()), host = u.hostname.replace(/^(www|m|music)\./, ""); const l = u.searchParams.get("list"); const v = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" ? u.searchParams.get("v") || u.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]+)/)?.[1] : null; return (/^[\w-]{6,20}$/.test(v || "") || (host === "youtube.com" && /^[\w-]{10,60}$/.test(l || ""))) ? { v: /^[\w-]{6,20}$/.test(v || "") ? v : null, l: /^[\w-]{10,60}$/.test(l || "") ? l : null } : null; } catch { return null; } };
function musicView(box, A) {
  const name = input("text", { placeholder: "이름 (예: 아침 재즈)", maxLength: 30, required: true }), url = input("url", { placeholder: "유튜브 영상이나 재생목록 주소", required: true });
  fill(box, h("section.pane", h("h2", "음악"), A.U.music.length ? h("ul.al", A.U.music.map(m => h("li", btn("재생", () => A.play(m), ".strong"), h("span", m.name), del(`${m.name} 지우기`, () => A.set({ music: A.U.music.filter(x => x !== m) }))))) : h("p.msg", "자주 듣는 유튜브 영상이나 재생목록을 등록하세요."),
    h("form.add", { onsubmit: e => { e.preventDefault(); const id = youtubeId(url.value); if (!id) return toast("유튜브 주소를 확인하세요"); A.set({ music: [...A.U.music, { name: name.value.trim(), ...id }] }); } }, name, url, h("button.strong", { type: "submit" }, "추가")), h("p.hint", "재생하면 작은 플레이어가 화면 오른쪽 아래에 뜹니다. 유튜브가 다른 사이트에서의 재생을 막은 영상은 나오지 않습니다.")));
}

function settingsView(box, A) {
  const U = A.U, S = A.state(), name = input("text", { placeholder: "이름 (예: 가족)", maxLength: 12, required: true }), url = input("url", { placeholder: "https://calendar.google.com/calendar/ical/…", required: true, autocomplete: "off" });
  const ck = (k, label) => h("label.ck", input("checkbox", { checked: U[k], onchange: e => A.set({ [k]: e.target.checked }) }), label), tm = k => input("time", { value: U[k], onchange: e => e.target.value && A.set({ [k]: e.target.value }) });
  const rest = input("file", { accept: "application/json,.json", hidden: true, onchange: async () => { try { A.restore(await rest.files[0].text()); toast("설정을 불러왔습니다"); } catch (e) { toast(e instanceof SyntaxError ? "백업 파일을 읽지 못했습니다" : e.message); } } });
  const wait = h("p.src");
  fill(box, h("div.split", h("div",
    h("section.pane", h("h2", "화면"), h("div.seg", [["auto", "낮밤 자동"], ["light", "밝게"], ["dark", "어둡게"]].map(([k, n]) => h("button", { type: "button", "aria-pressed": String(U.theme === k), onclick: () => A.set({ theme: k }) }, n))),
      field(`화면 어둡게 ${U.dim}%`, input("range", { min: 0, max: 80, step: 10, value: U.dim, oninput: e => A.dim(+e.target.value), onchange: e => A.set({ dim: +e.target.value }) }), "앱 위에 어두운 막을 씌웁니다. 태블릿 자체 밝기는 기기 설정에서 바꾸세요."),
      field("다른 화면을 열어 둔 뒤 홈으로 돌아가기(분)", input("number", { min: 1, max: 60, value: U.idleMin, onchange: e => A.set({ idleMin: +e.target.value || 3 }) }))),
    h("section.pane", h("h2", "시간대별 자동 전환"), h("p.hint", `출근시간(${S.commuteStart}~${S.commuteEnd}, ${S.commuteDays === "weekday" ? "평일" : "매일"})에는 출근 화면, 그 외에는 거실 화면이 나옵니다.`), ck("marketAuto", "장 열리는 날 9시~15시 40분에는 시장 화면"), ck("nightAuto", "밤에는 어두운 시계 화면"), h("div.two", field("밤 시작", tm("nightStart")), field("밤 끝", tm("nightEnd")))),
    h("section.pane", h("h2", "버스, 음성, 관심종목, 인증키"), h("p.hint", "출근시간과 갱신 주기, 도착 음성 알림, 종목코드, 연결 진단이 들어 있습니다."), btn("열기", A.core, ".strong"))),
  h("div", h("section.pane", h("h2", "캘린더"), U.calendars.length > 0 && h("ul.dl", U.calendars.map(c => h("li", h("i.dot", { style: `background:${c.color}` }), h("span", c.name, h("small", A.calState(c))), del(`${c.name} 연결 끊기`, () => A.set({ calendars: U.calendars.filter(x => x !== c) }, { calendars: true }))))),
    h("form.add", { onsubmit: async e => { e.preventDefault(); text(wait, "확인하는 중"); const c = { id: `c${Date.now()}`, name: name.value.trim(), url: url.value.trim(), color: COLORS.find(x => !U.calendars.some(y => y.color === x)) || COLORS[0] }; try { await A.testCalendar(c); A.set({ calendars: [...A.U.calendars, c] }, { calendars: true }); toast(`${c.name} 캘린더를 연결했습니다`); } catch (err) { text(wait, err.message); wait.classList.add("warn"); } } }, name, url, h("button.strong", { type: "submit" }, "캘린더 연결")), wait,
    h("p.hint", "구글: 컴퓨터에서 calendar.google.com, 설정, 내 캘린더, 캘린더 통합의 ‘iCal 형식의 비공개 주소’를 복사해 넣으세요."), h("p.hint", "이 주소를 아는 사람은 일정을 볼 수 있으니 다른 곳에 올리지 마세요. 주소는 이 기기에만 저장되고, 일정을 읽을 때 우리 중계 서버를 거칩니다. 서버에는 남기지 않습니다. 읽기 전용입니다.")),
    h("section.pane", h("h2", "백업"), h("p.hint", "정류장, 디데이, 메모, 알람, 화면 설정을 파일로 저장합니다. 인증키, 캘린더 주소, 휴대폰 메모 열쇠, 사진은 들어가지 않습니다."), h("div.acts", btn("파일로 저장", () => { const a = h("a", { href: URL.createObjectURL(new Blob([backup(S, U)], { type: "application/json" })), download: `gwacheon-monitor-${ymd()}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }), btn("파일 불러오기", () => rest.click())), rest, h("p.src", `버전 ${A.version}`)))));
}
function marketView(box, A) {
  const m = A.market();
  if (!m.rows) return fill(box, h("p.msg", m.error || "시세 불러오는 중"));
  fill(box, h("div.mk", h("section.pane", market.chart(m, A.U, { pickRange: r => A.pickChart({ range: r }) })), h("section.pane", market.list(m, A.U.chart, s => A.pickChart({ chart: s })), h("p.hint", "종목은 설정의 ‘관심종목’에서 6자리 코드로 바꿉니다."))));
}
export const VIEWS = { calendar: ["달력", calendar], market: ["시장", marketView], photo: ["사진", photoView], memo: ["메모", memoView], alarm: ["알람과 타이머", alarmView], music: ["음악", musicView], settings: ["설정", settingsView] };
export { MODES };
