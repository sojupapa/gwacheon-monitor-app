# 설계 문서 — 과천 모니터

## 기획 경위 (AI 팀)

- 2026-12-28 새벽, AI 팀 CLI(`ai_team.py run`)로 기획을 실행했다. 원문: `docs/ai-team-planning-raw.txt`
- 결과: **Claude(팀장) 단독 기획안**이 나왔다. Gemini는 시간 초과, ChatGPT는 HTTP 429(크레딧/쿼터),
  Muse 좌석은 API 키 미연결로 결과가 없었다. 교차검증이 없었으므로 아래 원칙 중
  API 필드명·한도 등은 실키 발급 후 실측으로 검증해야 한다.
- Claude 기획의 핵심 원칙을 그대로 채택했다:
  1. 3초 판독 — 2~3m 거리에서 "7007-1 몇 분 남았나"가 바로 보여야 한다
  2. 가짜 데이터 금지 — 없으면 이유와 함께 비워 둔다
  3. 모든 값에 출처·시각 표시 — 오래된 값이 현재값처럼 보이면 안 된다
  4. 한국 공공데이터 우선 — 대체 소스는 이름을 화면에 밝힌다

## 가정 (문서에 명시)

- 요구사항 2번 "정부과천청사역 서울방향 버스 도착현황"은
  **정부과천청사역2번출구(21009) 정류장의 전체 노선 도착현황**으로 해석했다.
  (1번 대표 버스 7007-1과 같은 정류장, 전체 노선 버전)
- 요구사항 3번 수자원공사·센트레빌아스테리움(21006)은 서울 반대 방향 흐름이므로
  카드에 방향을 명시해 오해를 막는다.
- 출근시간 기본값은 평일 06:30–09:30 (설정 변경 가능).
- 국내 주가는 실시간이 아닌 금융위 일별 종가로 시작한다. 실시간은 증권사 API가 필요해 로드맵으로 분리.

## 아키텍처

- 빌드 없는 정적 PWA. `js/api.js`(데이터 소스) / `js/store.js`(상태) / `js/app.js`(UI·스케줄러) 분리.
- 인증키는 localStorage에만. 서버가 없으므로 키가 코드/레포에 들어가지 않는다.
  단, 브라우저에서 공공데이터 API를 직접 호출하므로 CORS 허용 여부에 의존한다.
  apis.data.go.kr은 일반적으로 CORS를 허용하지만, 실키 테스트에서 막히면
  NAS/서버리스 프록시를 추가하는 것이 다음 단계다.
- 서비스워커는 앱 셸만 캐시(네트워크 우선). API 응답은 절대 캐시하지 않아
  오래된 도착정보가 최신처럼 보이지 않는다.
- 새로고침: 출근시간 60초 / 평상시 300초 기본. 화면 복귀·온라인 복귀 시 즉시 갱신.
  마지막 갱신시각과 stale 경고(출근시간 150초 초과) 표시.
- Wake Lock(화면유지)과 전체화면 버튼으로 태블릿 키오스크 사용 지원.
  PWA 백그라운드 제약상 화면이 꺼지면 갱신도 멈추므로, 상시 표시는 화면유지 + 충전 연결 권장.

## 데이터 소스 상세

### 경기도 버스 (apis.data.go.kr/6410000, v2)
- 도착: `busarrivalservice/v2/getBusArrivalListv2?stationId`
  → predictTime1/2(분), locationNo1/2(몇 정거장 전), remainSeatCnt1/2, crowded1/2, lowPlate1, plateNo1/2, routeDestName, staOrder
- 정류소 검색: `busstationservice/v2/getBusStationListv2?keyword`
  → 정류장번호(mobileNo 21009)를 내부 stationId로 변환하는 데 사용
- 주변 정류소: `busstationservice/v2/getBusStationAroundListv2?x&y` (지도 추가)
- 노선 검색/경유 정류장: `busrouteservice/v2/getBusRouteListv2`, `getBusRouteStationListv2`
  → staOrder - locationNo 로 버스 현재 위치 부근 정류장명 계산
- 주의: 서울 시내버스 노선(441/502/540/541, 정류장번호 37018)은 경기도 API에 없을 수 있다.
  보완하려면 서울시 버스정보 API(ws.bus.go.kr, 별도 키) 추가 필요. 로드맵.

### 기상청 (1360000/VilageFcstInfoService_2.0)
- 초단기실황 getUltraSrtNcst (매시 40분 이후 제공 → 45분 기준으로 직전 정시 조회)
- 단기예보 getVilageFcst (02/05/08/11/14/17/20/23시 발표 +10분)
- 과천 격자 nx=59, ny=123
- 키 없을 때/실패 시 Open-Meteo 폴백, 화면에 폴백 명시

### 금융위원회 (1160100)
- 지수: GetMarketIndexInfoService_V3/getStockMarketIndex_V3 (코스피/코스닥)
- 종목: GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3 (관심 종목 코드 설정)
- 일별 종가 기준임을 화면에 명시. 실시간 대안: 한국투자증권 Open API 등 (서버 프록시 권장)

### 미국시장
- 브라우저에서 Stooq/Yahoo 직접·프록시 경유가 모두 막혀(2026-12-29 라이브 확인),
  GitHub Actions(`.github/workflows/us-market.yml`)가 매일 08:00 KST에
  `scripts/update_us_market.py`로 Stooq 일봉 CSV(^SPX, ^NDQ, ^DJI, 실패 시 Yahoo
  chart API 폴백)를 받아 `data/us-market.json`으로 커밋한다. 앱은 같은 출처의
  그 JSON을 먼저 읽고, 실패하면 기존 브라우저 소스 체인으로 폴백한다.
- 전 거래일 종가, 출처와 기준일 명시. 한국시간 아침 = 전날 미국장 마감.
  휴장일이면 마지막 거래일 날짜가 그대로 표시된다.

## 호출량 추정

- 출근 3시간 × 1분 = 180회 × (대표 1 + 정류장 N) 도착 조회.
  정류장 2개 기준 약 540회/일 + 날씨/시장 소량. 개발계정 일 1,000회 한도 안쪽이지만
  정류장을 늘리면 한도에 닿을 수 있어 운영계정 증설 안내를 README에 넣었다.

## 로드맵

1. 실키 발급 후 실측 검증: stationId 변환, 필드명, CORS, 트래픽
2. 서울시 버스 API 보완 (37018 정류장 서울 노선)
3. 에어코리아 미세먼지, 환율(한국은행 ECOS/공공데이터) 카드
4. 버스 도착 임박 알림 (Notification, Capacitor 전환 시 푸시)
5. Capacitor 안드로이드 래핑 + 위젯
6. 설정 백업/복원(JSON 내보내기), 기기 간 동기화는 서버 도입 시 검토

## Claude 코드 리뷰 반영 (2026-12-28)

공동 개발 리뷰(`docs/claude-code-review.txt`) 지적 중 설치 전 필수 항목을 반영했다:
인증키 이중 인코딩 방지(Encoding 키 붙여넣기 대응), XML 인증오류 메시지 추출,
GBIS 결과없음(코드 4)을 빈 목록으로 처리, 단건 객체 응답 방어,
노선번호/정류장번호 타입 정규화, Open-Meteo 시간 필터 UTC 버그 수정,
^NDQ 라벨을 나스닥 종합으로 정정, 잘못된 종목 폴백 제거.

## v2 업그레이드 (2026-12-29)

- 버스 트랙 애니메이션: 도착정보 locationNo + 노선 경유 정류장 순서로 버스 아이콘 위치 계산, CSS transition 이동.
  지도 마커는 버스위치 API(getBusLocationListv2) 차량번호 매칭 → 해당 정류장 좌표, 없으면 도착정보 기준 정류장 좌표.
  GPS 좌표가 아니므로 화면에 명시. 좌표 없는 항목은 지도에 표시하지 않음.
- 도착 리스트 FLIP: 정류장 DOM 구조를 유지하고 도착 행만 교체, 이전/새 위치 차이로 transform 애니메이션.
- 열차: 정부과천청사역 4호선, 앞뒤 2역 창(평촌-인덕원-정부과천청사-과천-대공원). 서울방향 강조, 방향별 도착 2건, 창 밖 열차는 가장자리+표시. 키 없으면 장식 애니메이션(실제 위치 아님 명시).
  서울 방면은 불암산 방향(구 당고개)(다음 역 과천), 반대는 오이도 방향(다음 역 인덕원).
  실시간은 서울 열린데이터광장 realtimeStationArrival(별도 키, 20초 타임아웃+시간초과/네트워크 시 1회 재시도). 서울시 이외 역구간 미제공이라 정부과천청사역은 INFO-200 가능 → 미제공 안내+시간표 대안 문구, 가짜 시간 금지. 키 없으면 역 순서 안내만.
- 날씨: canvas 애니메이션(비/눈/구름/태양/안개/뇌우), 시간별 12개+일별, 미세먼지 Open-Meteo 대기질.
  현재값/상세 셀/시간별/일별 간 중복 지표 제거.
- 음성: speechSynthesis ko-KR. 출근시간+워칭 교통편, 임계값 lead/10/5/1분, 차량별 중복 방지·리셋. 브리핑(js/briefing.js)은 7007-1+4호선 서울방향+날씨만, 주식 제외. 날씨 강수는 등교·출근 7~9시와 하교 오후 4시 전후 15~17시 창을 명시(저녁이면 내일 창).
  자동재생 정책상 설정의 테스트 버튼 제스처 필요. 전체 설명 버튼 + 자동 낭독 옵션(기본 꺼짐).
- 배포: .github/workflows/pages.yml (configure-pages enablement, upload-pages-artifact, deploy-pages).
- 아이콘: SVG any 포함. PNG는 커넥터 스냅샷 푸시로 못 올라갈 수 있어 README에 한계 명시.

## 배포 주의 (2026-12-29)
- js/config.js의 DEFAULT_DATA_GO_KR_KEY에는 사용자 승인으로 실제 공공데이터 키가 GitHub 웹에서 직접 입력됨 (공개 저장소). 이후 스냅샷 푸시 시 js/config.js를 제외할 것 (로컬 빈 값으로 덮어쓰면 키가 사라짐).
