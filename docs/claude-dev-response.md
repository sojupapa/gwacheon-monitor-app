# Claude 개발 응답 (2026-12-29)

요청: docs/CLAUDE-DEV-BRIEF.md + js/api.js, js/app.js, js/briefing.js, index.html 첨부.
(a) 4호선 진단/해결 (b) 애니메이션/UX 고도화 (c) 코드 품질 — 파일별 패치 요청.

---

# 과천 모니터: 4호선 진단과 패치

**검토 범위**
- 첨부된 `api.js`, `app.js`, `briefing.js`, `index.html`만 확인했습니다.
- `app.css`, `fx.js`, `voice.js`, `store.js`, `sw.js`는 없어서, 관련 내용은 **[추정]** 으로 표시했습니다.
- 코드 실행과 외부 API 호출은 하지 않았습니다. 아래 패치는 적용 후 검증이 필요합니다.

## 먼저 볼 것

| 순위 | 항목 | 영향 | 위험도 |
|---|---|---|---|
| P0-1 | 화면유지 버튼 버그 (`await` 뒤 `e.currentTarget`이 null) | 항시 표시 기능 오작동 | 낮음 |
| P0-2 | 4호선 호출 경로 | 실시간 도착 미표시 | 중간 |
| P0-3 | 새로고침 중첩, 느린 열차 호출이 전체를 지연 | 갱신·음성 지연 | 중간 |
| P0-4 | 하루 호출 한도 초과 가능 | 오후에 데이터 끊김 | 중간 |
| P0-5 | 실패 후에도 이전 버스 정보가 남음 | 오래된 정보 낭독·표시 | 낮음 |

---

# (a) 4호선 진단

## 코드에서 확인되는 단서

08:28에 본 문구 `열차 정보를 불러오지 못했습니다: 응답 시간 초과`는 **현재 첨부 코드가 만들 수 있는 문구와 다릅니다.** 지금의 `fetchSeoulSubwayJson`은 최종 실패 시 `서울 지하철 실시간 도착정보 연결 실패 (직접·프록시 모두 응답 없음: …)`를 던집니다.

따라서 그때 화면은 **프록시 체인이 없는 구버전**이었을 가능성이 높습니다. 체인 배포 후에 다시 확인한 문구가 있다면 그 문구를 기준으로 판단해야 합니다.

## 원인 순위 [모두 추정]

1. **`swopenapi.seoul.go.kr`이 HTTPS를 제대로 제공하지 않음**
   - 공식 예제 주소는 `http://`로 알고 있습니다.
   - 코드는 `https://`로 호출하고, **프록시에도 `https://` 주소를 넘깁니다.** 그래서 세 경로가 모두 시간 초과되는 현상이 설명됩니다.
   - HTTPS 페이지에서 `http://`를 직접 호출하면 혼합 콘텐츠로 차단되므로, 중계 서버가 필요합니다.
2. **공개 CORS 프록시의 제한이나 불안정**
   - `corsproxy.io` 무료 사용은 운영 도메인에서 제한될 수 있습니다.
3. **서비스워커나 HTTP 캐시로 구버전 실행** (위 문구 단서)
4. **정부과천청사역 데이터 미제공**
   - 이것만으로는 무응답이 설명되지 않습니다.
   - 다만 연결을 고친 뒤 `INFO-200`이 나올 수 있습니다.

## 검증 방법

**① PC 터미널** (`sample`은 공식 예시용 키이며 소량만 조회됩니다)
```bash
P='api/subway/sample/json/realtimeStationArrival/0/5'
curl -sv -m 10 "http://swopenapi.seoul.go.kr/$P/%EC%82%AC%EB%8B%B9"    # 사당, HTTP
curl -sv -m 10 "https://swopenapi.seoul.go.kr/$P/%EC%82%AC%EB%8B%B9"   # 사당, HTTPS
curl -sv -m 10 "http://swopenapi.seoul.go.kr/$P/%EC%A0%95%EB%B6%80%EA%B3%BC%EC%B2%9C%EC%B2%AD%EC%82%AC"
```

| 결과 | 판정 |
|---|---|
| HTTP 성공, HTTPS 실패 | 원인 1 확정 |
| 사당은 데이터 있음, 청사역은 `INFO-200` | 원인 4. 아래 시간표로 전환 |
| 청사역에 `subwayId 1004` 데이터 있음 | 중계 서버만 만들면 실시간 가능 |

**② 라이브 콘솔에서 실행 중인 버전 확인**
```js
(await (await fetch('js/api.js')).text()).includes('fetchSeoulSubwayJson')   // 서비스워커를 거친 결과
await navigator.serviceWorker.getRegistrations()
await caches.keys()
```
그다음 DevTools → Application → Service Workers에서 *Bypass for network*를 켜고 새로고침해 비교합니다. 태블릿은 `chrome://inspect`로 원격 디버깅합니다.

**③ Network 탭:** 각 요청이 `(canceled)`, CORS 오류, 403, 429 중 무엇인지 확인합니다. 키가 URL에 들어 있으니 화면 캡처를 공유할 때는 가려야 합니다.

## 해결 1: 자체 HTTPS 중계 (원인 1이 확정되면 권장)

Cloudflare Worker 예시입니다. 키는 Worker의 Secret `SEOUL_KEY`에 직접 넣습니다. 해외 서버에서 서울 API에 접속되는지는 배포 후 확인해야 합니다.

```js
export default {
  async fetch(req, env, ctx) {
    const cors = { "Access-Control-Allow-Origin": "https://sojupapa.github.io" };
    const cacheKey = new Request(new URL("/arrivals", req.url));
    const hit = await caches.default.match(cacheKey);
    if (hit) return hit;
    try {
      const r = await fetch(`http://swopenapi.seoul.go.kr/api/subway/${env.SEOUL_KEY}/json/realtimeStationArrival/0/30/${encodeURIComponent("정부과천청사")}`,
        { signal: AbortSignal.timeout(6000) });
      const res = new Response(await r.text(), { status: r.status,
        head


<!-- 이어받기 1 -->

```js
        headers: { ...cors, "Content-Type": "application/json; charset=utf-8",
                   "Cache-Control": "public, max-age=90" } });
      const code = await res.clone().json()
        .then(j => j?.errorMessage?.code || j?.code).catch(() => null);
      if (r.ok && (code === "INFO-000" || code === "INFO-200"))
        ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
      return res;
    } catch {
      return new Response(JSON.stringify({ code: "RELAY-ERROR", message: "중계 서버에서 서울 API 응답 없음" }),
        { status: 502, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
    }
  },
};
```

Cache API는 `workers.dev` 주소에서 동작하지 않을 수 있습니다. 커스텀 도메인에서 확인하세요. CORS 헤더는 다른 웹페이지의 읽기만 막으며, 직접 호출은 막지 못합니다.

이번에는 `css`, `fx.js`, `voice.js`, `store.js`, `sw.js`까지 확인하고 패치했습니다. 모두 실행 검증 전입니다.

## 해결 2: 중계 연결 및 프록시에 http 주소 전달

**[A2] P0-2 · 위험 중간 · `js/api.js` / `fetchSeoulSubwayJson` 함수 전체 교체**

```js
const SEOUL_RELAY_URL = ""; // 배포한 Worker 주소. 비우면 직접→프록시
export const hasSeoulRelay = () => !!SEOUL_RELAY_URL;

async function fetchSeoulSubwayJson(url) {
  const plain = url.replace(/^https:/, "http:"); // 프록시가 서버측에서 호출할 주소
  const attempts = SEOUL_RELAY_URL
    ? [{ url: SEOUL_RELAY_URL, via: "자체 중계", timeoutMs: 9000 }]
    : [
        { url, via: "", timeoutMs: 8000 },
        { url: `https://corsproxy.io/?url=${encodeURIComponent(plain)}`, via: "corsproxy.io", timeoutMs: 10000 },
        { url: `https://api.allorigins.win/raw?url=${encodeURIComponent(plain)}`, via: "allorigins", timeoutMs: 10000 },
      ];
  let lastError;
  for (const a of attempts) {
    try {
      return { json: await fetchJson(a.url, a.timeoutMs, "서울 지하철 실시간 도착정보"), via: a.via };
    } catch (e) {
      if (!["TIMEOUT", "NETWORK", "PARSE", "HTTP"].includes(e.code)) throw e;
      lastError = e;
    }
  }
  throw new ApiError(`서울 지하철 연결 실패: ${lastError?.message || "응답 없음"}`, lastError?.code || "NETWORK");
}
```

**같은 파일 `subwayArrivals` 안의 교체**

```js
// 키 검사
if (!seoulKey && !SEOUL_RELAY_URL) throw new ApiError("서울 열린데이터광장 인증키가 필요합니다.", "NO_SEOUL_KEY");
// URL의 키 부분
const url = `https://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(String(seoulKey || "").trim())}` +
  `/json/realtimeStationArrival/0/30/${encodeURIComponent(stationName)}`;
const { json: j, via } = await fetchSeoulSubwayJson(url);
// 반환 객체의 source
source: `서울 열린데이터광장 지하철 실시간 도착정보${via ? ` (${via} 경유)` : ""}`,
```

`js/app.js`의 `renderTrain` 조건은 `if (!effectiveSeoulKey() && !api.hasSeoulRelay())`로 바꿉니다. 프록시 경유 방식은 키가 제3자 서버에 전달되므로, 중계 서버가 확인되면 그쪽을 쓰세요.

## 해결 3: TAGO 시간표 대체

시간표를 Actions에서 미리 받아 JSON으로 커밋합니다. 브라우저의 CORS, 호출 한도, 키 노출 문제를 피할 수 있습니다.

- TAGO 지하철정보(15098554)와 특일정보(15012690)의 활용신청이 필요합니다.
- 아래 주소와 필드명은 기억에 근거한 **[추정]** 입니다. 활용가이드와 대조하세요.

**[A3-1] P1 · 위험 중간 · 새 파일 `scripts/update_line4_timetable.py`**

```python
import json, os, sys, datetime, urllib.parse, urllib.request

KEY = urllib.parse.unquote(os.environ["DATA_GO_KR_KEY"])
TAGO = "https://apis.data.go.kr/1613000/SubwayInfoService"
HOLI = "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo"
KST = datetime.timezone(datetime.timedelta(hours=9))

def get(url, **params):
    q = urllib.parse.urlencode({"serviceKey": KEY, "_type": "json", "numOfRows": 1000, "pageNo": 1, **params})
    with urllib.request.urlopen(f"{url}?{q}", timeout=30) as r:
        res = json.load(r)["response"]
    if res["header"]["resultCode"] != "00":
        raise RuntimeError(res["header"]["resultMsg"])
    items = res["body"].get("items") or {}
    item = items.get("item", [])
    return item if isinstance(item, list) else [item]

found = [s for s in get(f"{TAGO}/getKwrdFndSubwaySttnList", subwayStationName="정부과천청사")
         if "정부과천청사" in s.get("subwayStationName", "")]
if len(found) != 1:
    sys.exit(f"역 특정 실패: {found}")
sid = found[0]["subwayStationId"]

days = {}
for day in ("01", "02", "03"):
    days[day] = {}
    for name, code in (("up", "U"), ("down", "D")):
        rows = get(f"{TAGO}/getSubwaySttnAcctoSchdulList",
                   subwayStationId=sid, dailyTypeCode=day, upDownTypeCode=code)
        out = [{"t": str(x["depTime"]).zfill(6), "dest": x.get("endSubwayStationNm", "")}
               for x in rows if str(x.get("depTime", "0")) not in ("0", "", "000000")]
        if not out:
            sys.exit(f"빈 시간표 {day}/{name}: 기존 파일 유지")
        dests = {x["dest"] for x in out}
        wrong = {"오이도", "안산"} if name == "up" else {"불암산", "당고개", "사당"}
        if dests & wrong:
            sys.exit(f"방향 검증 실패 {name}: {dests}")
        days[day][name] = sorted(out, key=lambda x: x["t"])

now = datetime.datetime.now(KST)
holidays, years = [], []
for y in (now.year, now.year + 1):
    try:
        rows = get(HOLI, solYear=y)
        if rows:
            holidays += [str(x["locdate"]) for x in rows if x.get("isHoliday") == "Y"]
            years.append(y)
    except Exception as e:
        print(f"공휴일 {y} 조회 실패: {type(e).__name__}")

os.makedirs("data", exist_ok=True)
with open("data/line4-timetable.json", "w", encoding="utf-8") as f:
    json.dump({"source": "국토교통부 TAGO 지하철정보 (시간표)", "fetchedAt": now.isoformat(timespec="minutes"),
               "holidays": holidays, "holidayYears": years, "days": days}, f, ensure_ascii=False)
```

**[A3-2] P1 · 위험 낮음 · 새 파일 `.github/workflows/line4-timetable.yml`**

웹 편집기로 커밋하고, 저장소 Secret `DATA_GO_KR_KEY`를 등록합니다.

```yaml
name: line4-timetable
on:
  workflow_dispatch:
  schedule:
    - cron: "0 18 * * 0"   # 월요일 03:00 KST
permissions:
  contents: write
jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: python3 scripts/update_line4_timetable.py
        env:
          DATA_GO_KR_KEY: ${{ secrets.DATA_GO_KR_KEY }}
      - run: |
          git config user.name "github-actions[bot]"
          git config user.email "github-actions[bot]@users.noreply.github.com"
          git add data/line4-timetable.json
          git diff --cached --quiet || (git commit -m "data: line4 timetable" && git push)
```

**[A3-3] P1 · 위험 낮음 · 새 파일 `js/timetable.js`**

```js
const fmtKst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const parts = d => Object.fromEntries(fmtKst.formatToParts(d).map(p => [p.type, p.value]));
// 새벽 3시 전 열차는 전날 운행일
const seconds = (h, m, s) => (h < 3 ? h + 24 : h) * 3600 + m * 60 + s;

export function nextTrains(table, now = new Date(), count = 2) {
  const p = parts(now), s = parts(new Date(now.getTime() - 3 * 3600000));
  const ymd = s.year + s.month + s.day;
  const dow = new Date(Date.UTC(+s.year, +s.month - 1, +s.day)).getUTCDay();
  const day = dow === 0 || table.holidays?.includes(ymd) ? "03" : dow === 6 ? "02" : "01";
  const cur = seconds(+p.hour, +p.minute, +p.second);
  const pick = dir => (table.days?.[day]?.[dir] || [])
    .map(x => ({ ...x, sec: seconds(+x.t.slice(0, 2), +x.t.slice(2, 4), +x.t.slice(4, 6)) }))
    .filter(x => x.sec >= cur).sort((a, b) => a.sec - b.sec).slice(0, count)
    .map(x => ({ dest: x.dest, clock: `${x.t.slice(0, 2)}:${x.t.slice(2, 4)}`, min: Math.floor((x.sec - cur) / 60) }));
  return { up: pick("up"), down: pick("down"),
    dayLabel: { "01": "평일", "02": "토요일", "03": "일요일·공휴일" }[day],
    holidayKnown: !!table.holidayYears?.includes(+s.year) };
}

export async function loadTimetable() {
  try {
    const res = await fetch("data/line4-timetable


<!-- 이어받기 2 -->

# 이어서: 마무리 패치

실행 검증은 하지 않았습니다. 적용 후 브라우저에서 확인하세요.

## (a) 시간표와 프록시 마무리

**A1 · P1 · 위험 낮음 · `js/timetable.js`**: 끊긴 `loadTimetable`을 아래 전체로 교체

```js
export async function loadTimetable() {
  try {
    const res = await fetch("data/line4-timetable.json", { cache: "no-cache" });
    if (!res.ok) return null;
    const t = await res.json();
    return t?.days && t.fetchedAt ? t : null;
  } catch { return null; }
}
```

**A2 · P1 · 위험 낮음 · `js/app.js`**

```js
// import 추가
import { loadTimetable, nextTrains } from "./timetable.js";

// renderTrain 위에 추가
async function timetableHtml() {
  const t = await loadTimetable();
  if (!t) return `<p class="small-note">시간표 파일이 아직 없습니다.</p>`;
  const r = nextTrains(t);
  const line = (label, list) => `<p><b>${label}</b> ${list.length
    ? list.map(x => `${esc(x.clock)} ${esc(x.dest)}행`).join(" · ") : "남은 열차 정보 없음"}</p>`;
  return `<div class="wx-subhead">시간표 (${r.dayLabel} · 실시간 아님)</div>
    ${line("불암산 방면", r.up)}${line("오이도 방면", r.down)}
    <p class="small-note">${esc(t.source)} · 수집 ${esc(t.fetchedAt.slice(0, 10))}${
      r.holidayKnown ? "" : " · 공휴일 미반영"}</p>`;
}
```

`renderTrain`에서 바꿀 곳:
- 키 없음 조건: `if (!effectiveSeoulKey() && !api.hasSeoulRelay())`
- 키 없음 분기와 `catch`의 `body.innerHTML`: 끝에 `${await timetableHtml()}` 추가
- `latest.train = null`은 유지합니다. 시간표를 음성에서 실시간처럼 읽지 않게 하기 위해서입니다.

**A3 · P0 · 위험 중간 · `js/api.js`**: 두 타임아웃 상수와 `fetchSeoulSubwayJson` 전체를 교체 (`SEOUL_RELAY_URL` 기존 선언이 있으면 중복 제거)

```js
const SEOUL_RELAY_URL = ""; // 본인 중계 서버가 있을 때만 입력 (키는 서버에 보관)
export const hasSeoulRelay = () => !!SEOUL_RELAY_URL;

async function fetchSeoulSubwayJson(url) {
  const plain = url.replace(/^https:/, "http:"); // 프록시에는 http 주소 전달
  const hasKey = !url.includes("/api/subway//");
  const attempts = [
    ...(SEOUL_RELAY_URL ? [{ url: `${SEOUL_RELAY_URL}?station=${url.split("/").pop()}`, via: "중계 서버", timeoutMs: 8000 }] : []),
    ...(hasKey ? [
      { url, via: "", timeoutMs: 6000 },
      { url: `https://corsproxy.io/?url=${encodeURIComponent(plain)}`, via: "corsproxy", timeoutMs: 10000 },
      { url: `https://api.allorigins.win/raw?url=${encodeURIComponent(plain)}`, via: "allorigins", timeoutMs: 10000 },
    ] : []),
  ];
  let lastError;
  for (const a of attempts) {
    try {
      const json = await fetchJson(a.url, a.timeoutMs, "서울 지하철 실시간 도착정보");
      // 프록시 자체의 오류 JSON을 "열차 없음"으로 오인하지 않게 형식 확인
      if (!json?.realtimeArrivalList && !json?.errorMessage && !json?.code)
        throw new ApiError("예상하지 못한 응답 형식", "PARSE");
      return { json, via: a.via };
    } catch (e) { lastError = e; }
  }
  throw new ApiError(`서울 지하철 연결 실패: ${lastError?.message || "응답 없음"}`, lastError?.code || "NETWORK");
}
```

⚠ 무료 프록시를 쓰면 키가 제3자에게 전달되고, 프록시에서 서울 서버까지는 평문입니다. 중계 서버는 서울 API의 JSON을 그대로 돌려준다고 가정했습니다.

## (b) 애니메이션/UX (`css/app.css`는 파일 끝에 추가가 기본)

**B1 · P1 · 위험 낮음 · 지도 버스 마커 위치 어긋남**
`bob`의 `margin-top`이 Leaflet의 앵커 여백을 덮어씁니다. `position:relative`도 마커 배치를 깨뜨립니다.

```css
/* 기존 @keyframes bob 교체 */
@keyframes bob{from{translate:0 0}to{translate:0 -5px}}
/* 기존 .live-icon.bus{animation:...;position:relative} 교체 */
.live-icon.bus{animation:bob 1s ease-in-out infinite alternate}
```

**B2 · P2 · 위험 낮음 · 새로고침 진행 표시** (C2가 클래스를 토글)

```css
#refreshBtn.busy{opacity:.6;cursor:progress;animation:pulse 1s infinite}
```

**B3 · P2 · 위험 낮음 · 도착분 변경 강조** (`app.js` `renderStops`)

```js
// const before = ... 앞에 추가
const prevEta = new Map([...box.querySelectorAll(".arrival")].map(el => [el.dataset.key, el.dataset.eta]));
// 템플릿의 data-key="..." 뒤에 속성 추가
data-eta="${a.predictTime1 ?? ""}"
// flipAnimate(...) 뒤에 추가
if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
  box.querySelectorAll(".arrival").forEach(el => {
    if (prevEta.has(el.dataset.key) && prevEta.get(el.dataset.key) !== el.dataset.eta)
      el.querySelector(".arr-eta").animate([{ color: "#38e1ff", opacity: .3 }, { opacity: 1 }], 900);
  });
```

**B4 · P2 · 위험 낮음 · 동작 줄이기 설정 누락분**

```css
@media (prefers-reduced-motion:reduce){
  .track-node.target,.arrival .arr-eta .soon,#refreshBtn.busy{animation:none!important}
}
```

**B5 · P2 · 위험 낮음 · 휴대폰 터치 영역**

```css
@media (max-width:680px){
  .stop-head{flex-wrap:wrap}
  .icon-btn{width:44px;height:44px}
}
```

## (c) 코드 품질

**C1 · P0 · 위험 낮음 · 화면유지 버튼** (`app.js`, 기존 `#wakeBtn` 리스너 전체 교체)

```js
const wakeBtn = $("#wakeBtn");
let wantWake = false;
async function acquireWake() {
  const lock = await navigator.wakeLock.request("screen");
  wakeLock = lock;
  wakeBtn.classList.add("on");
  lock.addEventListener("release", () => {
    if (wakeLock === lock) { wakeLock = null; wakeBtn.classList.remove("on"); }
  });
}
wakeBtn.addEventListener("click", async () => {
  try {
    if (wantWake) { wantWake = false; await wakeLock?.release(); toast("화면유지 해제"); }
    else { await acquireWake(); wantWake = true; toast("화면 꺼짐 방지 켜짐"); }
  } catch { wantWake = false; toast("화면유지를 사용할 수 없습니다"); }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && wantWake && !wakeLock) acquireWake().catch(() => {});
});
```

**C2 · P0 · 위험 중간 · 새로고침 중첩 방지** (`app.js`)

기존 `refreshAll`의 이름을 `doRefresh`로 바꾸고 아래를 추가합니다.

```js
let inFlight = null, pending = false;
function refreshAll(manual = false, force = false) {
  if (inFlight) { pending ||= force; return inFlight; }
  clearTimeout(timer);
  $("#refreshBtn").classList.add("busy");
  inFlight = doRefresh(manual)
    .catch(e => { console.error(e); scheduleNext(); })
    .finally(() => {
      inFlight = null;
      $("#refreshBtn").classList.remove("busy");
      if (pending) { pending = false; refreshAll(); }
    });
  return inFlight;
}
```

설정 저장과 초기화의 호출은 `refreshAll(false, true)`로 바꿉니다.

**C3 · P1 · 위험 중간 · 호출 한도**

`api.js` 상단에 추가:

```js
const memo = new Map();
const withTtl = (name, ttl, fn) => (...args) => {
  const k = JSON.stringify([name, args]), hit = memo.get(k);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  const p = fn(...args);
  memo.set(k, { at: Date.now(), p });
  p.catch(() => memo.delete(k));
  return p;
};
```

아래 함수는 선언의 `export async function X`를 `async function XRaw`로 바꾸고, 그 아래에 한 줄씩 추가합니다.

```js
export const stationArrivals = withTtl("arr", 25000, stationArrivalsRaw);
export const busLocations = withTtl("loc", 25000, busLocationsRaw);
export const subwayArrivals = withTtl("sub", 50000, subwayArrivalsRaw);
export const preciseBusLocation = withTtl("gps", 55000, preciseBusLocationRaw);
export const kmaWeather = withTtl("kma", 600000, kmaWeatherRaw);
export const krMarket = withTtl("kr", 3600000, krMarketRaw);
```

`app.js` `scheduleNext`의 타이머 줄 교체 (숨은 탭은 호출 중지, 출근시간 음성 알림은 유지):

```js
timer = setTimeout(() => {
  if (document.hidden && !(state.voiceEnabled && isCommuteTime(state))) return scheduleNext();
  refreshAll();
}, sec * 1000);
```

**C4 · P0 · 위험 중간 · 실패 시 오래된 정보** (`app.js`)

최근 3분 이내 성공분만 경과 시간을 표시해 남기고, 그보다 오래되면 지웁니다.

```js
const lastOk = new WeakMap();
function markOk(el, id) {
  el.classList.remove("stale-data");
  lastOk.set(el, { id, at: Date.now(), html: el.innerHTML });
}
function showFailure(el, id, msg) {
  const s = lastOk.get(el), age = s ? Date.now() - s.at : Infinity;
  const keep = s?.id === id && age <= 180000;
  el.classList.toggle("stale-data", keep);
  el.innerHTML = `<p class="error">갱신 실패: ${esc(msg)}${
    keep ? ` · 아래는 ${Math.round(age / 1000)}초 전 정보입니다` : ""}</p>${keep ? s.html : ""}`;
  el.querySelectorAll(".track-bus[data-pct]").forEach(x => { x.style.left = x.dataset.pct + "%"; });
}
```

적용 위치:

```js
// renderHero: 성공 body.innerHTML = `...` 직후
markOk(body, `${hero.mobileNo}:${hero.routeName}`);
// renderHero: if (!a) 블록의 return 전
lastOk.delete(body); body.classList.remove("stale-data");
delete latest.hero; latest.heroBus = null;
// renderHero: 바깥 catch의 body.innerHTML 교체
delete latest.hero; latest.heroBus = null;
showFailure(body, `${hero.mobileNo}:${hero.routeName}`, e.message);

// renderStops: 빈 목록의 return 전, 그리고 목록 렌더의 flipAnimate 뒤
markOk(box, stop.id);
// renderStops: catch 교체
delete latest.stops?.[stop.id];
showFailure(box, stop.id, e.message);
```

```css
.stale-data > :not(.error){opacity:.5}
```

## 적용 순서
1. C1, C2, C4, A3
2. A1, A2 (이전 A3-1~3 포함), C3
3. B1~B5

배포 후 `sw.js`가 `js/timetable.js`와 시간표 JSON을 오래 캐시하지 않는지 확인하고, 필요하면 캐시 버전을 올리세요.
