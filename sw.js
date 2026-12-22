/* Офлайн: приложение и снимки курортов кешируются при первом заходе.
 * Снимок обновляется «сначала сеть, потом кеш», оболочка — «сначала кеш». */
const VERSION = "vp-2026-12-23-01";
const SHELL = ["./", "index.html", "styles.css", "app.js", "config.js", "core/engine.js", "core/player.js", "scenarios.js", "manifest.webmanifest", "icon.svg", "snapshots/ergaki.js", "snapshots/zolotaya-dolina.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/api/")) return;
  if (url.pathname.includes("/snapshots/")) {
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
