/**
 * BierpreisLive service worker: caches the app shell for offline use and
 * serves same-origin assets network-first with a cache fallback.
 * Cross-origin API calls (marktguru.at, Overpass, Nominatim) are not
 * intercepted; the app itself keeps the last successful deals in localStorage.
 */

const CACHE_PREFIX = "bierpreislive-";
const CACHE_VERSION = "bierpreislive-v10";

const PRECACHE_PATHS = [
  "./",
  "index.html",
  "css/styles.css",
  "js/app.js",
  "js/beer-service.js",
  "js/location-service.js",
  "js/background.js",
  "manifest.webmanifest",
  "icons/favicon-32-v2.png",
  "icons/icon-192-v2.png",
  "icons/icon-512-v2.png",
  "icons/icon-maskable-512-v2.png",
  "icons/apple-touch-icon-v2.png"
];

const scopeUrl = (path) => new URL(path, self.location.href).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_PATHS.map(scopeUrl)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache same-origin API proxies (/api/stores, /api/kaufda); live data is fetched fresh.
  if (url.pathname.startsWith("/api/") || url.pathname.includes("/api/")) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          await cache.put(request, response.clone());
          if (request.mode === "navigate") {
            await cache.put(scopeUrl("index.html"), response.clone());
          }
        }
        return response;
      } catch {
        if (request.mode === "navigate") {
          const fallback =
            (await cache.match(scopeUrl("index.html"))) ||
            (await cache.match(scopeUrl("./")));
          if (fallback) return fallback;
        }
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        return new Response("Offline – diese Ressource ist nicht zwischengespeichert.", {
          status: 503,
          statusText: "Offline",
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })()
  );
});
