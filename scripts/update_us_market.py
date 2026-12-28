#!/usr/bin/env python3
"""미국시장 전 거래일 종가를 받아 data/us-market.json으로 저장한다.

브라우저에서는 Stooq/Yahoo가 CORS·봇 검증으로 막히므로(2026-12-29 라이브 확인),
GitHub Actions가 매일 서버측에서 받아 정적 JSON으로 커밋하고 앱은 같은 출처의
그 파일을 읽는다. 소스는 Stooq 일봉 CSV 우선, 실패 시 Yahoo chart API 폴백.
세 지수 모두 성공해야 파일을 쓴다(부분/가짜 데이터 금지).
"""
import json
import math
import sys
import urllib.parse
import urllib.request
from datetime import datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

INDICES = [
    {"name": "S&P 500", "stooq": "^spx", "yahoo": "^GSPC"},
    {"name": "나스닥 종합", "stooq": "^ndq", "yahoo": "^IXIC"},
    {"name": "다우존스", "stooq": "^dji", "yahoo": "^DJI"},
]
OUT = Path(__file__).resolve().parent.parent / "data" / "us-market.json"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"}
NY = ZoneInfo("America/New_York")


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as res:
        return res.read().decode("utf-8", "replace")


def drop_unfinished(points):
    """미국장 마감(16:00 ET) 전이면 오늘자 일봉은 장중 값이라 제외한다."""
    now_ny = datetime.now(NY)
    if now_ny.time() < time(16, 5):
        today = now_ny.date().isoformat()
        points = [p for p in points if p[0] != today]
    return points


def last_two(points):
    pts = [(d, c) for d, c in points if d and isinstance(c, (int, float)) and math.isfinite(c)]
    pts = drop_unfinished(sorted(pts))
    if len(pts) < 2:
        raise ValueError("종가 2거래일분이 없음")
    (prev_date, prev_close), (date, close) = pts[-2], pts[-1]
    return {"date": date, "close": round(close, 2),
            "prevDate": prev_date, "prevClose": round(prev_close, 2)}


def from_stooq(ix):
    url = "https://stooq.com/q/d/l/?s=" + urllib.parse.quote(ix["stooq"]) + "&i=d"
    text = fetch(url)
    lines = text.strip().splitlines()
    if not lines or not lines[0].lower().startswith("date,open,high,low,close"):
        raise ValueError("Stooq CSV가 아님 (봇 검증 페이지 가능)")
    points = []
    for line in lines[1:]:
        parts = line.split(",")
        if len(parts) >= 5:
            try:
                points.append((parts[0], float(parts[4])))
            except ValueError:
                pass
    return last_two(points)


def from_yahoo(ix):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
           + urllib.parse.quote(ix["yahoo"]) + "?range=10d&interval=1d")
    chart = json.loads(fetch(url))["chart"]["result"][0]
    stamps = chart.get("timestamp") or []
    closes = (chart.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
    points = []
    for ts, close in zip(stamps, closes):
        if close is None:
            continue
        date = datetime.fromtimestamp(ts, NY).date().isoformat()
        points.append((date, float(close)))
    return last_two(points)


def main():
    rows, sources = [], []
    for ix in INDICES:
        row, source, errors = None, None, []
        for label, fn in (("Stooq 일봉", from_stooq), ("Yahoo Finance 일봉", from_yahoo)):
            try:
                row, source = fn(ix), label
                break
            except Exception as e:  # noqa: BLE001 - 폴백 후 전체 실패 시 사유 출력
                errors.append(f"{label}: {e}")
        if row is None:
            print(f"실패 {ix['name']}: " + " / ".join(errors), file=sys.stderr)
            return 1
        rows.append({"name": ix["name"], "symbol": ix["stooq"].upper(), **row})
        sources.append(source)
    payload = {
        "source": sources[0] if len(set(sources)) == 1 else " / ".join(dict.fromkeys(sources)),
        "updatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "indices": rows,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"저장 {OUT}: " + ", ".join(f"{r['name']} {r['date']} {r['close']}" for r in rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
