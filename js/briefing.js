// 음성 브리핑 문장 생성 (순수 함수 — DOM/음성 API 없음, 테스트 가능)
// 범위: 대표 버스(7007-1) + 4호선 서울방향 + 날씨만. 주식/시장은 읽지 않는다.
// 날씨는 등교·출근 시간대(7~9시)와 하교 시간(오후 4시 전후 15~17시)의 비/눈 여부를 명시한다.

const ymd = d =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

// 시간별 예보 한 칸의 강수 종류: 'rain' | 'snow' | 'mixed' | null
// KMA는 pty(0없음 1비 2비/눈 3눈 4소나기), Open-Meteo는 WMO code를 준다.
export function precipKind(h) {
  if (!h) return null;
  if (h.pty != null) {
    if (h.pty === 3) return "snow";
    if (h.pty === 2) return "mixed";
    if (h.pty === 1 || h.pty === 4) return "rain";
    return null;
  }
  const c = h.code;
  if (c == null) return null;
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
  if (c >= 51 && c <= 67) return "rain";
  if (c >= 80 && c <= 82) return "rain";
  if (c >= 95) return "rain";
  return null;
}

const KIND_TEXT = { rain: "비", snow: "눈", mixed: "비나 눈" };

// [startHour, endHour] 구간(양끝 포함)의 강수 요약. 데이터가 없으면 null.
export function precipWindow(hours, dateYmd, startHour, endHour) {
  const inWin = (hours || []).filter(h =>
    h.date === dateYmd &&
    Number(String(h.time).slice(0, 2)) >= startHour &&
    Number(String(h.time).slice(0, 2)) <= endHour);
  if (!inWin.length) return null;
  const kinds = new Set(inWin.map(precipKind).filter(Boolean));
  const kind = kinds.has("mixed") || (kinds.has("rain") && kinds.has("snow")) ? "mixed"
    : kinds.has("snow") ? "snow" : kinds.has("rain") ? "rain" : null;
  const pops = inWin.map(h => h.pop).filter(v => v != null && Number.isFinite(v));
  const maxPop = pops.length ? Math.max(...pops) : null;
  const precipHours = inWin.filter(h => precipKind(h)).map(h => Number(String(h.time).slice(0, 2)));
  return { kind, maxPop, precipHours, count: inWin.length };
}

function windowSentence(label, win) {
  if (!win) return `${label}의 비나 눈 예보를 확인할 수 없습니다.`;
  const popText = win.maxPop != null ? ` 강수확률은 최대 ${Math.round(win.maxPop)}퍼센트입니다.` : "";
  if (win.kind) {
    const when = win.precipHours.length
      ? ` ${win.precipHours[0]}시${win.precipHours.length > 1 ? `부터 ${win.precipHours[win.precipHours.length - 1]}시까지` : ""}` : "";
    return `${label}에는${when} ${KIND_TEXT[win.kind]} 예보가 있습니다.${popText}`;
  }
  if (win.maxPop != null && win.maxPop >= 60)
    return `${label}에는 강수확률이 최대 ${Math.round(win.maxPop)}퍼센트로 비나 눈이 올 가능성이 높습니다. 우산을 챙기세요.`;
  if (win.maxPop != null && win.maxPop >= 30)
    return `${label}에는 강수확률이 최대 ${Math.round(win.maxPop)}퍼센트로 비나 눈이 올 수 있습니다.`;
  return `${label}에는 비나 눈 예보가 없습니다.${popText}`;
}

// latest: { hero, train, trainState, weather } (app.js 캐시 형태)
// trainState: 'ok' | 'no-key' | 'unsupported' | 'error' | undefined
export function buildBriefing(latest, now = new Date()) {
  const parts = [];
  parts.push(`현재 ${now.getHours()}시 ${now.getMinutes()}분입니다.`);

  // 1) 대표 버스 (7007-1)
  if (latest.hero) {
    const h = latest.hero;
    parts.push(h.predict1 == null
      ? `${h.routeName}번 버스는 ${h.stopName} 도착 정보가 없습니다.`
      : `${h.routeName}번 버스는 ${h.stopName}에 ${h.predict1 <= 0 ? "곧" : h.predict1 + "분 후"} 도착 예정입니다${h.locationNo1 != null ? `, ${h.locationNo1}정거장 전${h.locName1 ? ` ${h.locName1} 부근` : ""}입니다` : ""}.`);
    if (h.predict2 != null) parts.push(`다음 버스는 ${h.predict2}분 후입니다.`);
  }

  // 2) 4호선 서울방향
  const up = latest.train?.up;
  if (up) {
    const msg = up.arvlMsg2 || (up.barvlDt != null
      ? (up.barvlDt <= 30 ? "곧 도착" : `${Math.ceil(up.barvlDt / 60)}분 후 도착`) : null);
    parts.push(msg
      ? `4호선 서울 방향 열차는 ${msg}${up.arvlMsg3 ? `, 현재 ${up.arvlMsg3} 부근` : ""}입니다.`
      : "4호선 서울 방향 열차 도착 정보를 확인 중입니다.");
  } else if (latest.trainState === "no-key") {
    parts.push("4호선 서울 방향 실시간 도착정보는 서울 인증키가 없어 확인할 수 없습니다.");
  } else if (latest.trainState === "ok") {
    parts.push("4호선 서울 방향 도착 예정 열차가 없습니다.");
  } else if (latest.trainState === "unsupported") {
    parts.push("4호선 정부과천청사역은 서울 실시간 도착정보 미제공 역이라 도착시간을 확인할 수 없습니다.");
  } else if (latest.trainState === "error") {
    parts.push("4호선 서울 방향 열차 정보를 불러오지 못했습니다.");
  }

  // 3) 날씨 + 등교·출근 / 하교(오후 4시) 강수
  const w = latest.weather;
  if (w) {
    if (w.temp != null)
      parts.push(`과천 날씨는 ${w.desc || ""}${w.desc ? ", " : ""}${Math.round(w.temp)}도${w.feels != null ? `, 체감 ${Math.round(w.feels)}도` : ""}입니다.`);
    if (w.tmn != null && w.tmx != null)
      parts.push(`오늘 ${Math.round(w.tmn)}도에서 ${Math.round(w.tmx)}도${w.humidity != null ? `, 습도 ${Math.round(w.humidity)}퍼센트` : ""}입니다.`);
    // 아침 창: 오전 10시 전이면 오늘, 이후면 내일 아침. 하교 창: 오후 5시 전이면 오늘, 이후면 내일.
    const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
    const morningDate = now.getHours() < 9 ? now : tomorrow;
    const afternoonDate = now.getHours() < 17 ? now : tomorrow;
    const morningLabel = `${morningDate === now ? "오늘" : "내일"} 등교와 출근 시간대인 아침 7시부터 9시`;
    const afternoonLabel = `${afternoonDate === now ? "오늘" : "내일"} 하교 시간인 오후 4시 전후`;
    const m = windowSentence(morningLabel, precipWindow(w.hours, ymd(morningDate), 7, 9));
    const a = windowSentence(afternoonLabel, precipWindow(w.hours, ymd(afternoonDate), 15, 17));
    if (m) parts.push(m);
    if (a) parts.push(a);
    if (w.pm10 != null && w.pm25 != null)
      parts.push(`미세먼지 ${Math.round(w.pm10)}, 초미세먼지 ${Math.round(w.pm25)}입니다.`);
  }

  if (parts.length <= 1) parts.push("아직 불러온 데이터가 없습니다. 새로고침을 확인하세요.");
  return parts.join(" ");
}
