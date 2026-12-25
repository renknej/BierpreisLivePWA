#!/usr/bin/env node
/**
 * Minimal zero-dependency static file server for the BierpreisLive PWA.
 * Usage: node serve.mjs  (PORT=5173 HOST=127.0.0.1 by default)
 */

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "127.0.0.1";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

const OVERPASS_ENDPOINTS = [
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];

const OVERPASS_TIMEOUT_MS = 4500;
const KAUFDA_SEARCH_ENDPOINTS = [
  "https://www.kaufda.de/api/search",
  "https://www.meinprospekt.de/api/search"
];
const KAUFDA_TIMEOUT_MS = 6000;
// After all mirrors failed, report Overpass as unavailable for a short while so
// the client can switch to its Nominatim fallback without waiting again.
const OVERPASS_RETRY_INTERVAL_MS = 3 * 60 * 1000;
let overpassRetryAfter = 0;

/** Races all configured Overpass mirrors and resolves with the first valid element list. */
async function fetchOverpassElements(query) {
  const body = `data=${encodeURIComponent(query)}`;
  const controllers = [];
  const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const controller = new AbortController();
    controllers.push(controller);
    const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
    try {
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "BierpreisLive/1.0 (Web)"
        },
        body,
        signal: controller.signal
      });
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      const text = await upstream.text();
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.elements)) throw new Error("Ungültige Antwort");
      return data.elements;
    } finally {
      clearTimeout(timer);
    }
  });

  try {
    return await Promise.any(attempts);
  } catch {
    return null;
  } finally {
    for (const controller of controllers) {
      try {
        controller.abort();
      } catch {
        // Request already finished.
      }
    }
  }
}

/**
 * Same-origin proxy for the Overpass API. Browsers cannot set a custom
 * User-Agent, and some public Overpass mirrors reject or throttle browser
 * requests; the server fetches the raw Overpass JSON with a proper UA instead.
 * The client parses the response with parseOverpass(); if this endpoint
 * answers 502 the client falls back to Nominatim place search.
 */
async function handleStoresApi(requestUrl, response) {
  const lat = Number(requestUrl.searchParams.get("lat"));
  const lon = Number(requestUrl.searchParams.get("lon"));
  const radiusParam = Number(requestUrl.searchParams.get("radius") || 6000);
  const radius = Number.isFinite(radiusParam) ? Math.min(20000, Math.max(500, Math.round(radiusParam))) : 6000;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "Ungültige Koordinaten" }));
    return;
  }

  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (Date.now() < overpassRetryAfter) {
    response.writeHead(502, headers);
    response.end(JSON.stringify({ error: "Overpass derzeit nicht erreichbar" }));
    return;
  }

  const query =
    "[out:json][timeout:25];" +
    'nwr["shop"~"^(supermarket|beverages|convenience)$"]' +
    `(around:${radius},${lat},${lon});out center tags 500;`;

  const elements = await fetchOverpassElements(query);
  if (elements) {
    overpassRetryAfter = 0;
    response.writeHead(200, headers);
    response.end(JSON.stringify({ elements }));
    return;
  }

  overpassRetryAfter = Date.now() + OVERPASS_RETRY_INTERVAL_MS;
  response.writeHead(502, headers);
  response.end(JSON.stringify({ error: "Overpass derzeit nicht erreichbar" }));
}

/**
 * Same-origin proxy for kaufDA / MeinProspekt (Bonial) offer search in Germany.
 * Browser cross-origin requests are blocked by kaufda.de's CORS policy, so
 * serve.mjs forwards the search query with failover to meinprospekt.de.
 */
async function handleKaufdaApi(requestUrl, response) {
  const query = String(requestUrl.searchParams.get("q") ?? "").trim();
  const lat = Number(requestUrl.searchParams.get("lat"));
  const lon = Number(requestUrl.searchParams.get("lon"));
  const limitParam = Number(requestUrl.searchParams.get("limit") || 100);
  const offsetParam = Number(requestUrl.searchParams.get("offset") || 0);
  const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.round(limitParam))) : 100;
  const offset = Number.isFinite(offsetParam) ? Math.min(300, Math.max(0, Math.round(offsetParam))) : 0;

  if (
    !query ||
    query.length > 80 ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "Ungültige Suchparameter" }));
    return;
  }

  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  const params = new URLSearchParams({
    query,
    lat: String(lat),
    lng: String(lon),
    offset: String(offset),
    limit: String(limit)
  });

  for (const endpoint of KAUFDA_SEARCH_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), KAUFDA_TIMEOUT_MS);
    try {
      const upstream = await fetch(`${endpoint}?${params.toString()}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "BierpreisLive/1.0 (Web)"
        },
        signal: controller.signal
      });
      if (!upstream.ok) continue;
      const text = await upstream.text();
      const data = JSON.parse(text);
      if (!data || !data.searchResults) continue;
      response.writeHead(200, headers);
      response.end(text);
      return;
    } catch {
      // Try mirror endpoint.
    } finally {
      clearTimeout(timer);
    }
  }

  response.writeHead(502, headers);
  response.end(JSON.stringify({ error: "kaufDA derzeit nicht erreichbar" }));
}

const server = createServer(async (request, response) => {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end("Method Not Allowed");
      return;
    }

    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (requestUrl.pathname === "/api/stores" || requestUrl.pathname.endsWith("/api/stores")) {
      await handleStoresApi(requestUrl, response);
      return;
    }
    if (requestUrl.pathname === "/api/kaufda" || requestUrl.pathname.endsWith("/api/kaufda")) {
      await handleKaufdaApi(requestUrl, response);
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
      response.writeHead(400);
      response.end("Bad Request");
      return;
    }
    if (pathname.endsWith("/")) pathname += "index.html";

    const filePath = resolve(join(ROOT, normalize(pathname)));
    if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not Found");
      return;
    }

    const data = await readFile(filePath);
    const contentType = MIME_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream";
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": data.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Internal Server Error");
  }
});

server.listen(PORT, HOST, () => {
  const displayHost = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
  console.log(`BierpreisLive PWA läuft auf http://${displayHost}:${PORT}`);
});
