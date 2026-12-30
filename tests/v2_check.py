"""v2 화면 점검: 가짜 응답으로 앱을 띄워 동작을 확인하고 스크린샷을 남긴다.
준비: pip install playwright, 크롬. 실행: python3 tests/v2_check.py [스크린샷 폴더]"""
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
PREFS = "{calendars:[{id:'c1',name:'가족',url:'https://calendar.google.com/x',color:'#2f7de1'}],ddays:[{id:'d',name:'결혼기념일',date:'20200110',type:'yearly'}],memos:[{id:'m',text:'우유 사 오기',at:1}],alarms:[]}"
DAY = "2026-12-29T13:12:00+09:00"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def page(w, h, at=DAY, mock="", prefs=PREFS, **kw):
        c = b.new_context(viewport={"width": w, "height": h}, service_workers="block", timezone_id=kw.pop("tz", "Asia/Seoul"), **kw)
        g = c.new_page(); g.errors = []
        g.on("pageerror", lambda e: g.errors.append(str(e)))
        g.on("console", lambda m: g.errors.append(m.text) if m.type == "error" and "표시 오류" in m.text else None)
        g.on("dialog", lambda d: d.accept())
        g.clock.install(time=datetime.fromisoformat(at)); g.route("**/tile.openstreetmap.org/**", lambda r: r.abort())
        g.add_init_script(SPEECH + MOCK + "MOCK.train='stations';" + mock + f"localStorage.getItem('gwacheon-monitor-v2')||localStorage.setItem('gwacheon-monitor-v2',JSON.stringify({prefs}));")
        g.goto(URL + "v2/"); g.wait_for_timeout(2600); return g
    def view(g, k): g.click(f"#dock [data-k={k}]"); g.wait_for_timeout(700)
    def say(g, t):
        g.click("#dock [data-k=mic]"); g.fill("#dlgTalk input", t); g.evaluate("SAID.length=0"); g.click("#dlgTalk form button"); g.wait_for_timeout(500)
        r = " ".join(g.evaluate("SAID")); g.evaluate("document.querySelector('#dlgTalk').open&&document.querySelector('#dlgTalk').close()"); return r
    mode = lambda g: g.evaluate("document.body.dataset.mode")
    # 카드 안의 내용이 잘리는지: 자식이 카드 아래로 넘치면 실패
    cut = lambda g: g.evaluate("[...document.querySelectorAll('#home>.c')].filter(c=>c.offsetParent&&!c.matches('.c-clock,.c-photo,.c-mlist')&&c.scrollHeight>c.clientHeight+3).map(c=>c.className+' '+c.scrollHeight+'>'+c.clientHeight)")

    g = page(1280, 800, at="2026-12-29T07:52:00+09:00"); g.screenshot(path=OUT/"v2-commute.png")
    ok("출근 화면 자동", mode(g) == "commute"); ok("대표 버스 12분", g.inner_text(".c-bus .eta-n b") == "12"); ok("4호선 역 수", "1역 전" in g.inner_text(".c-train")); ok("출근 카드 잘림 없음", not cut(g), cut(g))
    g.clock.run_for(61000); g.wait_for_timeout(500); ok("오류 없음(출근)", not g.errors, g.errors)

    g = page(1280, 800); g.screenshot(path=OUT/"v2-living.png")
    ok("거실 화면", mode(g) == "living" and g.evaluate("document.body.dataset.theme") == "light"); ok("일정과 디데이", "유소년 정기훈련" in g.inner_text(".c-agenda") and "D-12" in g.inner_text(".c-agenda"), g.inner_text(".c-agenda"))
    ok("지연 시세 표시", "5,153.43" in g.inner_text(".c-mstrip") and "늦은 시세" in g.inner_text(".c-mstrip")); ok("거실 카드 잘림 없음", not cut(g), cut(g))
    for k in ["transit", "weather", "calendar", "market", "photo", "memo", "alarm", "music", "settings"]:
        view(g, k); ok(f"화면 열림 {k}", g.is_visible("#view") and len(g.inner_text("#view .vb")) > 20); small = g.evaluate("[...document.querySelectorAll('#view button')].filter(b=>b.offsetParent&&(b.offsetHeight<43||b.offsetWidth<43)).map(b=>b.className+b.textContent)"); ok(f"터치 44px {k}", not small, small[:4]); g.screenshot(path=OUT/f"v2-view-{k}.png")
    ok("진단·화면에 키 없음", "TESTKEY" not in g.inner_text("body"))
    view(g, "market"); g.click("#view .seg button:text-is('6개월')"); g.wait_for_timeout(500); g.click("#view .qr:has-text('삼성전자')"); g.wait_for_timeout(500); ok("차트 종목·기간 바꾸기", "삼성전자" in g.inner_text("#view .chead") and g.locator("#view .big").count() == 1)
    g.click("#view .big", position={"x": 200, "y": 100}); ok("차트에서 값 읽기", "2026" in g.inner_text("#view .tipline"), g.inner_text("#view .tipline"))
    view(g, "calendar"); g.fill("#view .add input[type=text]", "수능"); g.fill("#view .add input[type=date]", "2027-01-05"); g.click("#view .add button"); g.wait_for_timeout(300); ok("디데이 추가", "D-7" in g.inner_text("#view"))
    view(g, "memo"); g.fill("#view .find input", "건전지"); g.click("#view .find button"); g.wait_for_timeout(200); ok("메모 추가", "건전지" in g.inner_text("#view .mm")); g.click("text=휴대폰 메모 켜기"); g.wait_for_timeout(600); ok("QR 표시", g.locator("#view .qrc svg").count() == 1); g.screenshot(path=OUT/"v2-qr.png")
    g.evaluate("(async()=>{const m=await import('/v2/js/memo.js');await m.send(JSON.parse(localStorage['gwacheon-monitor-v2']).link,'휴대폰에서 보낸 메모')})()"); g.clock.run_for(62000); g.wait_for_timeout(600)
    ok("휴대폰 메모 도착", "휴대폰에서 보낸 메모" in g.inner_text("#view .mm")); ok("전달 서비스에는 암호문만", "휴대폰" not in g.evaluate("MOCK.sent.join()"))
    g.click("#view .close"); g.wait_for_timeout(300); g.locator(".c-memo .chk").first.click(); g.wait_for_timeout(200); ok("메모 끝냄은 화면을 열지 않음", g.is_hidden("#view"))
    r = say(g, "버스 언제 와"); ok("말하기: 버스", "7007-1번" in r and "코스피" not in r and "4호선" not in r, r); r = say(g, "4호선 어디야"); ok("말하기: 4호선", "1역 전" in r and "7007" not in r and "예보" not in r, r)
    r = say(g, "내일 날씨 알려 줘"); ok("말하기: 날씨", "내일 과천" in r and "최저 영하 5도" in r, r); r = say(g, "오늘 일정 알려 줘"); ok("말하기: 일정", "유소년 정기훈련" in r, r); r = say(g, "코스피 얼마야"); ok("말하기: 시장", "지연 시세" in r, r)
    r = say(g, "내일 아침 7시에 깨워 줘"); ok("말하기: 알람", "내일 오전 7시" in r and g.evaluate("JSON.parse(localStorage['gwacheon-monitor-v2']).alarms[0].date") == "20261230", r)
    say(g, "1분 뒤에 라면 알려 줘"); ok("타이머 표시", "라면" in g.inner_text("#tools .timer")); g.clock.run_for(62000); g.wait_for_timeout(300); ok("타이머 울림", g.evaluate("document.querySelector('#dlgRing').open") and "라면" in g.inner_text("#dlgRing")); g.screenshot(path=OUT/"v2-ring.png"); g.click("#dlgRing .strong"); g.wait_for_timeout(200); ok("알람 끄기", not g.evaluate("document.querySelector('#dlgRing').open"))
    say(g, "달력 보여 줘"); ok("말하기: 화면 이동", g.is_visible("#view .month")); g.clock.run_for(200000); g.wait_for_timeout(300); ok("3분 뒤 홈으로", g.is_hidden("#view"))
    # 사진
    import io
    from PIL import Image
    def jpg(c, w, h): f = io.BytesIO(); Image.new("RGB", (w, h), c).save(f, "JPEG"); return f.getvalue()
    view(g, "photo"); g.set_input_files("#view input[type=file]", [{"name": "a.jpg", "mimeType": "image/jpeg", "buffer": jpg((180, 90, 60), 2400, 1600)}, {"name": "b.jpg", "mimeType": "image/jpeg", "buffer": jpg((60, 120, 90), 900, 1400)}, {"name": "c.jpg", "mimeType": "image/jpeg", "buffer": b"broken"}]); g.wait_for_timeout(1500)
    ok("사진 추가, 깨진 파일은 건너뜀", g.locator("#view .ph img").count() == 2); g.click("#view .close"); g.wait_for_timeout(500); g.clock.run_for(1500); g.wait_for_timeout(600); ok("거실에 사진", g.locator(".c-photo .fg").count() >= 1); ok("거실(사진) 카드 잘림 없음", not cut(g), cut(g)); ok("시계 겹침 없음", g.evaluate("document.querySelector('.c-clock .luna').getBoundingClientRect().bottom<=document.querySelector('.c-wx').getBoundingClientRect().top+1")); g.screenshot(path=OUT/"v2-living-photo.png")
    g.click("#modes [data-m=frame]"); g.wait_for_timeout(500); g.clock.run_for(1500); g.wait_for_timeout(600); ok("액자 화면", g.locator("#frame .fg").count() >= 1); g.screenshot(path=OUT/"v2-frame.png")
    g.click("#modes [data-m=market]"); g.wait_for_timeout(900); ok("시장 화면", g.is_visible(".c-chart .big") and not g.is_visible("#view")); ok("시장 카드 잘림 없음", not cut(g), cut(g)); g.screenshot(path=OUT/"v2-market.png")
    g.click("#modes [data-m=night]"); g.wait_for_timeout(300); ok("밤 화면", g.is_visible("#night b")); g.click("#night"); g.wait_for_timeout(300); ok("누르면 돌아옴", g.is_hidden("#night"))
    g.reload(); g.wait_for_timeout(2000); ok("새로 열어도 유지", "건전지" in g.evaluate("localStorage['gwacheon-monitor-v2']")); ok("오류 없음(거실)", not g.errors, g.errors)

    g = page(1280, 800, mock="MOCK.quoteFail=true;MOCK.calFail=true;MOCK.busFail=true;MOCK.train='none';"); t = g.inner_text("#home")
    ok("시세 실패 시 종가로 표시", "일별 종가" in t and "5,246.43" in t, t); ok("캘린더 실패 이유", "404" in t); ok("버스 실패 시 숫자 없음", "정보 없음" in g.inner_text(".c-busm")); g.screenshot(path=OUT/"v2-fail.png"); ok("오류 없음(실패)", not g.errors, g.errors)
    g = page(1280, 800, at="2026-12-29T23:40:00+09:00", tz="UTC", prefs="{nightAuto:true}"); ok("밤 자동, UTC 기기에서도 한국시간", mode(g) == "night" and g.inner_text("#night b").startswith("23:4"), g.inner_text("#night"))
    for name, w, h in [("phone", 390, 844), ("fold-closed", 344, 882), ("fold-open", 768, 884), ("tablet-port", 800, 1280), ("tablet-1920", 1920, 1200), ("tablet-1340", 1340, 800), ("tablet-1280x720", 1280, 720), ("tablet-1024", 1024, 640)]:
        for at, tag in [("2026-12-29T07:52:00+09:00", "am"), (DAY, "pm")]:
            g = page(w, h, at=at); ok(f"가로 넘침 없음 {name} {tag}", g.evaluate("document.documentElement.scrollWidth<=innerWidth+1")); c = cut(g); ok(f"카드 잘림 없음 {name} {tag}", not c, c); g.screenshot(path=OUT/f"v2-{name}-{tag}.png", full_page=w < 1000); ok(f"오류 없음 {name} {tag}", not g.errors, g.errors)
            if tag == "pm":
                for k in ["calendar", "market", "transit", "settings"]: view(g, k); ok(f"{k} 가로 넘침 없음 {name}", g.evaluate("document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('#view').scrollWidth<=document.querySelector('#view').clientWidth+1")); g.screenshot(path=OUT/f"v2-{name}-{k}.png")
    b.close()
print("\n실패:", bad or "없음"); sys.exit(bool(bad))
