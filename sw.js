// 앱 파일만 저장한다. 항상 네트워크를 먼저 쓰고, 끊겼을 때만 저장본을 쓴다. API 응답은 저장하지 않는다.
const CACHE = "gwacheon-monitor-1.1.0";
const SHELL = ["./", "index.html", "css/app.css", "css/digits.css", "vendor/leaflet.js", "vendor/leaflet.css", "manifest.webmanifest", "icons/icon.svg",
  "js/app.js", "js/config.js", "js/site.js", "js/kst.js", "js/net.js", "js/store.js", "js/fx.js", "js/voice.js", "js/briefing.js",
  "js/sources/bus.js", "js/sources/subway.js", "js/sources/weather.js", "js/sources/market.js",
  "js/ui/dom.js", "js/ui/live.js", "js/ui/hero.js", "js/ui/stops.js", "js/ui/train.js", "js/ui/weather.js", "js/ui/market.js", "js/ui/map.js", "js/ui/add.js", "js/ui/settings.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE)
  .then(c => Promise.allSettled(SHELL.map(u => c.add(new Request(u, { cache: "no-cache" }))))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith("gwacheon-monitor-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.includes("/data/") || u.pathname.endsWith("version.json")) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request.url, { cache: "no-cache" }); // GitHub Pages의 10분 캐시를 건너뛴다
      if (res.ok) cache.put(e.request.url, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request.url)) || (e.request.mode === "navigate" ? await cache.match("./") : null) || Response.error();
    }
  })());
});
