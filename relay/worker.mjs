// Cloudflare Worker용. 서울 API가 해외 IP를 막는 것으로 보여 동작하지 않을 수 있다. Vercel 서울 리전이나 NAS를 먼저 쓴다.
import { handle } from "./handler.mjs";
export default {
  async fetch(req, env) {
    const r = await handle({ method: req.method, path: new URL(req.url).pathname, query: new URL(req.url).searchParams, body: req.method === "POST" ? (await req.text()).slice(0, 5000) : "", origin: req.headers.get("Origin") || "" },
      { key: env.SEOUL_KEY, origins: (env.ALLOW_ORIGINS || "https://sojupapa.github.io").split(",") });
    return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
  },
};
