import { fill, fmt, h } from "./dom.js";
import { dayLabel } from "../kst.js";
const sign = r => r.change > 0 ? ["rise", "▲"] : r.change < 0 ? ["fall", "▼"] : ["", ""];
const row = (r, base) => {
  if (r.missing) return h("tr", h("td", r.name), h("td.c", { colSpan: 2 }, "종목코드를 확인하세요"));
  const [c, s] = sign(r), index = r.close % 1 !== 0 || /코스|S&P|나스닥|다우/.test(r.name);
  return h("tr", h("td", r.name, r.date !== base && h("span.src", ` ${dayLabel(r.date)}`)), h("td.num", fmt(r.close, index ? 2 : 0)),
    h("td.num.c" + (c ? `.${c}` : ""), `${s} ${fmt(Math.abs(r.change ?? 0), index ? 2 : 0)} (${r.rate > 0 ? "+" : ""}${(r.rate ?? 0).toFixed(2)}%)`));
};
export function renderMarket(box, { kr, us }) {
  const part = (title, d, cls, foot) => {
    const base = d.data?.rows.filter(r => r.date).map(r => r.date).sort().at(-1);
    return h("div" + cls, h("h2", title), d.data ? [h("table", h("tbody", d.data.rows.map(r => row(r, base)))), h("p.src" + (d.error || d.data.stale ? ".warn" : ""), foot(d.data, dayLabel(base)), d.error && ` 갱신 실패: ${d.error}`)] : h("p.msg", d.error || "불러오는 중"));
  };
  fill(box, part("국내시장", kr, "", (d, b) => `${b} 종가, ${d.source}. 실시간 시세가 아닙니다.${d.failed ? ` 일부 실패: ${d.failed}` : ""}`),
    part("어제 미국시장", us, ".us", (d, b) => `${b} 현지 종가, ${d.source}.${d.stale ? " 5일 넘게 갱신되지 않았습니다. GitHub Actions를 확인하세요." : ""}`));
}
