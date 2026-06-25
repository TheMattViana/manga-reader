// Service worker for offline use (e.g. reading on the road on iPhone).
// - Navigations: network-first, falling back to the cached app shell offline.
// - Other GETs (JS/CSS/wasm/OCR model): cache-first, populated as you browse.
// Imported manga (images + OCR text) lives in IndexedDB, so it's already
// available offline once imported — this just makes the app itself load offline.
const CACHE = "mr-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);

      if (req.mode === "navigate") {
        try {
          const res = await fetch(req);
          cache.put(req, res.clone());
          return res;
        } catch {
          // Offline: fall back to the cached page, then the app shell at the
          // registration scope (handles the /manga-reader/ base on Pages).
          return (
            (await cache.match(req)) ||
            (await cache.match(self.registration.scope)) ||
            (await cache.match(self.registration.scope + "index.html")) ||
            Response.error()
          );
        }
      }

      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.status === 200 && res.type !== "opaque") {
          cache.put(req, res.clone());
        }
        return res;
      } catch {
        return cached || Response.error();
      }
    })(),
  );
});
