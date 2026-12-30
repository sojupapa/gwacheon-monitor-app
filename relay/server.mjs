// 시놀로지 NAS나 집 PC에서 실행하는 중계 서버. 추가 패키지가 필요 없다 (Node 20 이상).
import { createServer } from "node:http";
import { handle } from "./handler.mjs";
const key = (process.env.SEOUL_KEY || "").trim();
const origins = (process.env.ALLOW_ORIGINS || "https://sojupapa.github.io").split(",").map(s => s.trim());
const port = Number(process.env.PORT || 8787);
createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let body = "";
  for await (const c of req) { body += c; if (body.length > 5000) { res.writeHead(413).end(); return; } }
  const r = await handle({ method: req.method, path: url.pathname, query: url.searchParams, body, origin: req.headers.origin || "" }, { key, origins });
  res.writeHead(r.status, r.headers); res.end(r.body);
}).listen(port, () => console.log(`4호선 중계 서버 시작: 포트 ${port}, 키 ${key ? "있음" : "없음"}`));
