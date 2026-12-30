// Vercel 함수. vercel.json이 서울 리전(icn1)에서 실행하도록 고정한다.
import { handle } from "../handler.mjs";
export default async function (req, res) {
  const query = new URL(req.url, "http://x").searchParams, path = query.get("p") || "";
  let body = "";
  if (req.method === "POST") body = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
  const r = await handle({ method: req.method, path, query, body, origin: req.headers.origin || "" }, {
    key: (process.env.SEOUL_KEY || "").trim(),
    origins: (process.env.ALLOW_ORIGINS || "https://sojupapa.github.io").split(",").map(s => s.trim()),
  });
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.setHeader("X-Relay-Region", process.env.VERCEL_REGION || "unknown");
  res.statusCode = r.status; res.end(r.body);
}
