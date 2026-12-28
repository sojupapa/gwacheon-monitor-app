// 앱 셸 캐시 (데이터 API 응답은 캐시하지 않음 — 항상 최신 조회)
const CACHE = "gwacheon-monitor-shell-v5";
const SHELL = ["./", "index.html", "css/app.css", "js/app.js", "js/api.js", "js/store.js",
  "manifest.webmanifest", "icons/icon.svg", "js/voice.js", "js/fx.js", "js/config.js", "js/briefing.js"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return; // API는 네트워크 직행
  if (url.pathname.includes("/data/")) {
    // 미국시장 JSON 등 데이터 파일은 캐시에 넣지 않고 network-first (오프라인 때만 기존 캐시)
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
