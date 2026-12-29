// 조회한 도착 분에서 지난 시간을 빼 지금 기준 값으로 바꾼다.
export const EXPIRE_MS = 600000; // 10분 넘은 버스 정보는 시간을 보여주지 않는다
export function liveBuses(arrival, at, now = Date.now()) {
  if (!arrival || !at || now - at > EXPIRE_MS) return [];
  const gone = Math.max(0, Math.floor((now - at) / 60000));
  return arrival.buses.map(b => ({ ...b, min: b.min - gone, eta: new Date(at.getTime() + b.min * 60000) }))
    .filter(b => b.min >= -1).map(b => ({ ...b, min: Math.max(0, b.min) }));
}
