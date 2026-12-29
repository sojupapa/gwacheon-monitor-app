# 4호선 실시간 중계 서버

> 현재는 Firebase `gc-icecrews`의 `gwacheonSubway`를 쓰고 있습니다. 아래는 그것을 못 쓰게 됐을 때의 대안입니다.

서울 실시간 도착 API(`swopenapi.seoul.go.kr`)는 브라우저에서 바로 부를 수 없습니다. 2026-12-29에 해외 서버에서 http와 https 모두 접속해 봤지만 연결 자체가 시간 초과였습니다. 공개 프록시와 Cloudflare 같은 해외 서버도 같은 이유로 실패할 가능성이 높습니다. 그래서 **서울에서 실행되는 중계 서버**를 씁니다. 아래 A를 먼저 쓰고, 안 되면 B로 갑니다.

## A. Vercel 서울 리전 (권장, NAS 불필요)

1. [배포 링크](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsojupapa%2Fgwacheon-monitor-app%2Ftree%2Fmain%2Frelay&project-name=gwacheon-relay&repository-name=gwacheon-relay&env=SEOUL_KEY)를 열고 GitHub로 로그인합니다.
2. `SEOUL_KEY`에 서울 열린데이터광장 키를 넣고 Deploy를 누릅니다.
3. `https://프로젝트이름.vercel.app/subway/arrivals`를 엽니다. `realtimeArrivalList`가 보이면 성공입니다. `INFO-200`이면 열차가 다니는 낮에 다시 보고, 낮에도 같으면 미제공 역입니다.
4. 그 주소(`/subway/arrivals` 제외)를 `js/site.js`의 `RELAY_URL`에 넣으면 모든 기기에 적용됩니다.

주소를 열 때 Vercel 로그인을 요구하면 프로젝트 Settings > Deployment Protection에서 끄세요. 켜져 있으면 앱도 받지 못합니다. `RELAY-ERROR`가 계속 나오면 서울 API가 이 서버도 막는 것이니 B를 쓰세요.

# B. 집 NAS

## 1. NAS에 설치하고 확인

DSM의 Container Manager(또는 Docker)와 서울 열린데이터광장 키가 필요합니다. NAS에 SSH로 접속해 실행하세요.

```bash
curl -fsSLO https://raw.githubusercontent.com/sojupapa/gwacheon-monitor-app/main/relay/install.sh
sudo bash install.sh
```

설치가 끝나면 이 역의 실시간 정보를 실제로 받아 보고 결과를 알려 줍니다. 열차가 다니는 낮에 실행하세요.

| 결과 | 할 일 |
|---|---|
| 성공 | 아래 2번으로 |
| 데이터가 없음 (INFO-200) | 낮에도 같으면 서울시 미제공 역이므로 시간표를 사용 |
| 서울 API에 연결하지 못함 | 서버 장애이거나 접속 차단. 나중에 다시 실행 |

SSH 대신 Container Manager를 쓰려면 이 폴더를 NAS에 복사하고 `.env.example`을 `.env`로 바꿔 키를 넣은 뒤 `docker-compose.yml`로 프로젝트를 만드세요.

## 2. HTTPS 주소 만들기

앱이 HTTPS라서 중계 서버도 HTTPS여야 합니다. 둘 중 하나를 고르세요.

- **시놀로지 DDNS**: 제어판 > 외부 액세스에서 DDNS와 Let's Encrypt 인증서를 만들고, 로그인 포털 > 고급 > 역방향 프록시에서 `https://이름.synology.me:8443`을 `http://localhost:8787`로 연결합니다. 공유기에서 8443 포트를 열어야 합니다. 태블릿에 따로 설치할 것이 없습니다.
- **Tailscale**: NAS에서 `tailscale serve --bg 8787`을 실행하면 `https://nas이름.tailnet이름.ts.net` 주소가 생깁니다. 외부에 포트를 열지 않지만 태블릿에도 Tailscale을 설치해야 합니다.

## 3. 앱에 연결

- 한 기기만: 앱 설정 > 중계 서버 주소
- 모든 기기: `js/site.js`의 `RELAY_URL`

연결되면 카드 표시가 "시간표"에서 "실시간"으로 바뀝니다.

## 동작

- 정부과천청사역 하나만 조회합니다. 임의 주소를 대신 불러 주지 않습니다.
- 아침 40초, 그 외 110초 동안 결과를 재사용하므로 여러 대가 써도 호출 수가 늘지 않습니다. 서울 API 한도는 하루 1,000회입니다.
- 키는 NAS에만 있고 응답이나 기록에 남지 않습니다.
