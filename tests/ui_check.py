"""화면 점검: 가짜 응답으로 앱을 띄워 동작을 확인하고 스크린샷을 남긴다.
준비: pip install playwright, 크롬. 실행: python3 tests/ui_check.py [스크린샷 폴더]"""
import functools, http.server, pathlib, sys, threading
from datetime import datetime
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/shots"); OUT.mkdir(parents=True, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/js/config.js"):
            self.send_response(200); self.send_header("Content-Type", "text/javascript"); self.end_headers()
            self.wfile.write(b'export const DEFAULT_DATA_GO_KR_KEY="TESTKEY";export const DEFAULT_SEOUL_KEY="TESTSEOUL";'); return
        super().do_GET()
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_port}/"
MOCK = (ROOT / "tests/mock-fetch.js").read_text()
SPEECH = "window.SAID=[];Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.SAID.push(u.text),cancel(){},getVoices:()=>[],speaking:false}});window.SpeechSynthesisUtterance=class{constructor(t){this.text=t}};"
bad = []
def ok(name, cond, info=""):
    print(("통과 " if cond else "실패 ") + name, info if not cond else "")
    if not cond: bad.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def page(w, h, mock="", at="2026-12-29T07:12:00+09:00", store=None, touch=False, **kw):
        c = b.new_context(viewport={"width": w, "height": h}, service_workers="block", timezone_id=kw.pop("tz", "Asia/Seoul"), **kw)
        g = c.new_page(); g.errors = []
        g.on("pageerror", lambda e: g.errors.append(str(e)))
        g.on("console", lambda m: g.errors.append(m.text) if m.type == "error" and "표시 오류" in m.text else None)
        g.clock.install(time=datetime.fromisoformat(at))
        g.route("**/tile.openstreetmap.org/**", lambda r: r.abort())
        g.add_init_script(SPEECH + MOCK + mock)
        if store: g.add_init_script(f"localStorage.getItem('gwacheon-monitor-v1')||localStorage.setItem('gwacheon-monitor-v1',JSON.stringify({store}))")
        g.goto(URL); g.wait_for_selector(".row", state="attached", timeout=8000) if "busFail" not in mock else g.wait_for_timeout(1500)
        g.wait_for_timeout(1800); return g
    def fits(g): return g.evaluate("document.documentElement.scrollWidth<=innerWidth+1")

    g = page(1280, 800)
    g.screenshot(path=OUT/"tablet.png"); g.screenshot(path=OUT/"tablet-full.png", full_page=True)
    ok("대표 버스 12분, 부근 정류장", g.inner_text("#hero .eta-n b") == "12" and "5정거장 전, 백현마을1단지" not in g.inner_text("#hero") and "판교역" in g.inner_text("#hero .place"), g.inner_text("#hero"))
    ok("다음 버스", "39" in g.inner_text(".next .n"))
    ok("도착순 정렬", g.locator(".stop").first.locator(".rt").all_inner_texts()[0] == "540")
    ok("일반버스 만석 오표시 없음", "만석" not in g.inner_text("#stops"))
    ok("21006 방향 명시", "서울 반대 방향" in g.inner_text("#stops"))
    ok("시간표에 실시간 아님 표시", "실시간 아님" in g.inner_text("#train .tag") and g.locator("#train .cars .t").count() == 0)
    ok("하교 눈 강조, 최저·최고", "눈" in g.inner_text(".win.wet") and "-5°" in g.inner_text(".days"), g.inner_text(".days"))
    ok("날씨 캔버스 상태 연동", g.get_attribute("#weather canvas", "data-kind") == "partly")
    ok("GPS 아님 표시", "GPS가 아닙니다" in g.inner_text("#mapNote"))
    ok("가로 넘침 없음 1280", fits(g))
    g.evaluate("MOCK.step=1"); g.click("#btnRefresh"); g.wait_for_timeout(230)
    n = g.evaluate("document.querySelector('.rows').getAnimations({subtree:true}).filter(a=>a.effect.getKeyframes().some(k=>/translate/.test(k.transform||''))).length")
    ok("순서 바뀜 애니메이션", n > 0, n); g.screenshot(path=OUT/"flip.png")
    g.wait_for_timeout(2500); ok("7007-1이 앞으로", g.locator(".stop").first.locator(".rt").all_inner_texts().index("7007-1") < 6)
    n0 = g.evaluate("JSON.parse(localStorage['gwacheon-monitor-calls']).n['경기도 버스도착정보']")
    g.clock.run_for(61000); g.wait_for_timeout(800); n1 = g.evaluate("JSON.parse(localStorage['gwacheon-monitor-calls']).n['경기도 버스도착정보']")
    ok("출근시간 1분 갱신, 정류장당 1회", n1 - n0 == 2, (n0, n1))
    g.click("#btnSpeak"); said = " ".join(g.evaluate("SAID")); ok("읽어주기 범위", "7007-1번" in said and "4호선" in said and "하교" in said and "코스피" not in said, said)
    g.click("#btnAdd"); g.fill("#dlgAdd input", "7007-1"); g.click("#dlgAdd .find button"); g.click("text=정류장 고르기"); g.wait_for_timeout(300)
    ok("버스번호로 경유 정류장", "판교역" in g.inner_text("#dlgAdd")); g.screenshot(path=OUT/"add.png")
    g.fill("#dlgAdd input", "11번출구"); g.click("#dlgAdd .find button"); g.click("#dlgAdd li button:text-is('추가')"); ok("정류장 추가", g.locator(".stop").count() == 3)
    g.click("#dlgAdd .head button"); g.click("#btnEdit"); g.screenshot(path=OUT/"edit.png", full_page=True)
    g.locator(".stop").nth(2).locator(".mvu").click(); g.wait_for_timeout(700); ok("순서 변경", "11번출구" in g.locator(".stop h3").nth(1).inner_text())
    g.on("dialog", lambda d: d.accept()); g.locator(".stop").nth(1).locator(".del").click(); g.wait_for_timeout(200); ok("삭제", g.locator(".stop").count() == 2)
    g.locator(".row[data-key='8'] .mk").first.click(); g.wait_for_timeout(600); ok("대표 버스 변경", g.inner_text("#hero .plate") == "3030")
    g.reload(); g.wait_for_timeout(1500); ok("설정 유지", g.inner_text("#hero .plate") == "3030")
    g.click("#btnSettings"); g.wait_for_timeout(300); g.screenshot(path=OUT/"settings.png"); g.click("text=연결 진단"); g.wait_for_timeout(200); g.screenshot(path=OUT/"diag.png")
    ok("진단에 키 없음", "TESTKEY" not in g.inner_text("#dlgSettings")); ok("오류 없음", not g.errors, g.errors)

    g = page(1280, 800, "MOCK.train='live';MOCK.gps=true;MOCK.now=3;MOCK.step=2;", store="{relayUrl:'https://relay.test',voiceEnabled:true}")
    ok("실시간 열차 배치", "실시간" in g.inner_text("#train .tag") and g.locator("#train .t.up").count() == 1 and "창 밖" in g.inner_text("#train .cars"), g.inner_text("#train")); ok("실제 GPS 표시", g.inner_text("#mapBadge") == "실제 GPS")
    ok("임박 강조", "soon" in g.get_attribute("#hero", "class")); ok("눈 캔버스", g.get_attribute("canvas", "data-kind") == "snow")
    ok("음성 안내 배너", "한 번 누르면" in g.inner_text("#banner")); g.mouse.click(400, 300); g.clock.run_for(61000); g.wait_for_timeout(600)
    said = g.evaluate("SAID.filter(x=>x.trim())"); ok("접근 알림", any("7007-1번 버스" in s for s in said), said)
    k = len([s for s in said if "7007-1" in s]); g.clock.run_for(61000); g.wait_for_timeout(500); ok("중복 알림 없음", len([s for s in g.evaluate("SAID") if "7007-1" in s]) <= k + 1)
    g.screenshot(path=OUT/"live.png", full_page=True); ok("오류 없음(실시간)", not g.errors, g.errors)

    g = page(1280, 800, "MOCK.train='stations';", store="{voiceEnabled:true,voiceRoutes:['4호선']}")
    t = g.inner_text("#train"); ok("역 수 표시(실제 응답 형태)", "1역 전" in t and "인덕원역" in t and "남은 분이 제공되지 않아" in t and "분\n" not in t, t)
    g.mouse.click(400, 300); g.clock.run_for(61000); g.wait_for_timeout(500); said = g.evaluate("SAID.filter(x=>x.trim())"); ok("4호선 역 수 알림", any("1역 전" in x for x in said), said); g.locator("#train").screenshot(path=OUT/"train.png")
    g = page(1280, 800, "MOCK.busFail=true;MOCK.train='none';")
    t = g.inner_text("main"); ok("실패 시 이유 표시, 숫자 없음", "활용신청" in t and g.locator("#hero .next").is_hidden() and "12" not in g.inner_text("#hero .eta-n"), t[:300]); g.screenshot(path=OUT/"fail.png", full_page=True)
    ok("오류 없음(실패)", not g.errors, g.errors)
    g = page(1280, 800, "MOCK.noBus=true;", at="2026-12-29T23:30:00+09:00", tz="UTC"); ok("접근 버스 없음", "오고 있는 버스 없음" in g.inner_text("#hero")); ok("UTC 기기에서도 한국시간", g.inner_text("#clock").startswith("23:3"))
    for name, w, h in [("phone", 390, 844), ("fold-closed", 344, 882), ("fold-open", 768, 884), ("tablet-port", 800, 1280), ("tablet-1920", 1920, 1200)]:
        g = page(w, h, device_scale_factor=1 if w > 1000 else 1.5); ok(f"가로 넘침 없음 {name} {w}", fits(g)); g.screenshot(path=OUT/f"{name}.png", full_page=True)
        small = g.evaluate("[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&(b.offsetHeight<44||b.offsetWidth<44)).length"); ok(f"터치 44px {name}", small == 0, small); ok(f"오류 없음 {name}", not g.errors, g.errors)
    g = page(800, 1280, reduced_motion="reduce"); ok("동작 줄이기", g.evaluate("getComputedStyle(document.querySelector('.veh.first .body')).animationName") == "none")
    b.close()
print("\n실패:", bad or "없음"); sys.exit(bool(bad))
