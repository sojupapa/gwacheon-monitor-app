#!/bin/bash
# 시놀로지 NAS에 4호선 중계 서버를 설치하고, 서울 API가 실제로 응답하는지까지 확인한다.
# 사용: SSH 접속 후  sudo bash install.sh
set -euo pipefail
RAW="https://raw.githubusercontent.com/sojupapa/gwacheon-monitor-app/main/relay"
DIR="${RELAY_DIR:-/volume1/docker/gwacheon-relay}"
NAME=gwacheon-relay
PORT=8787

command -v docker >/dev/null || { echo "Docker가 없습니다. 패키지 센터에서 Container Manager를 먼저 설치하세요."; exit 1; }
mkdir -p "$DIR"; cd "$DIR"
for f in handler.mjs server.mjs; do curl -fsSL -m 30 "$RAW/$f" -o "$f"; done

if [ ! -s .env ]; then
  printf '서울 열린데이터광장 인증키를 붙여넣고 Enter (화면에 보이지 않습니다): '
  read -rs KEY < /dev/tty; echo
  [ -n "$KEY" ] || { echo "키가 비어 있습니다."; exit 1; }
  (umask 077; printf 'SEOUL_KEY=%s\nALLOW_ORIGINS=https://sojupapa.github.io\n' "$KEY" > .env)
fi

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --restart unless-stopped --env-file .env -p "$PORT:8787" \
  -v "$DIR/handler.mjs:/app/handler.mjs:ro" -v "$DIR/server.mjs:/app/server.mjs:ro" -w /app node:22-alpine node server.mjs >/dev/null
for _ in $(seq 20); do curl -fs -m 2 "http://localhost:$PORT/health" >/dev/null 2>&1 && break; sleep 1; done

R=$(curl -s -m 15 "http://localhost:$PORT/subway/arrivals" || true)
echo
case "$R" in
  *'"realtimeArrivalList":[{'*) echo "성공: 정부과천청사역 실시간 정보를 받았습니다. 이제 HTTPS 주소를 만드세요 (README 2번)." ;;
  *INFO-200*) echo "연결은 됐지만 이 역 데이터가 없습니다 (INFO-200). 낮에도 같으면 서울시가 제공하지 않는 역입니다." ;;
  *RELAY-ERROR*) echo "중계 서버는 켜졌지만 서울 API에 연결하지 못했습니다. 잠시 뒤 다시 실행해 보세요." ;;
  "") echo "중계 서버가 응답하지 않습니다. 확인: docker logs $NAME" ;;
  *) echo "서울 API가 다른 답을 보냈습니다. 인증키를 확인하세요. 키를 바꾸려면 $DIR/.env를 지우고 다시 실행하세요."; echo "$R" | grep -o '"code":"[^"]*"' | head -1 || true ;;
esac
