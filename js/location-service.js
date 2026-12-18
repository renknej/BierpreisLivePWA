/**
 * Browser location, reverse geocoding and nearby store lookup for
 * BierpreisLive (PWA).
 *
 * Data sources (all OpenStreetMap based):
 *  - Geolocation API for the user's position (Vienna fallback outside Austria)
 *  - Nominatim for reverse geocoding
 *  - Overpass API (via the bundled same-origin proxy when served by serve.mjs,
 *    otherwise direct mirrors) for real nearby stores
 *  - Nominatim place search as a live fallback when Overpass is unreachable
 */

import { classifyChain, fallbackPostalCode } from "./beer-service.js";

export const DEFAULT_LATITUDE = 48.2082;
export const DEFAULT_LONGITUDE = 16.3738;
export const DEFAULT_POSTAL_CODE = "1010";
export const DEFAULT_CITY = "Wien";

const AUSTRIA_BOUNDS = { minLat: 46.3, maxLat: 49.1, minLon: 9.5, maxLon: 17.2 };

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

// Terms used for chain-specific Nominatim fallback queries.
const CHAIN_SEARCH_TERMS = Object.freeze({
  BILLA: "Billa",
  BILLA_PLUS: "Billa Plus",
  SPAR: "Spar",
  EUROSPAR: "Eurospar",
  INTERSPAR: "Interspar",
  SPAR_GOURMET: "Spar Gourmet",
  HOFER: "Hofer",
  LIDL: "Lidl",
  PENNY: "Penny",
  UNIMARKT: "Unimarkt",
  ADEG: "ADEG",
  NAH_UND_FRISCH: "Nah & Frisch",
  DENNLS: "Denns"
});

const ALLOWED_NOMINATIM_SHOP_TYPES = new Set(["supermarket", "convenience", "beverages"]);

// Direct Overpass mirrors are only a best-effort fallback for static hosting
// without the bundled Node proxy. Public mirrors are frequently overloaded and
// some reject browser requests (no custom User-Agent); the Nominatim fallback
// below takes over whenever Overpass does not answer.
const DIRECT_OVERPASS_ENDPOINTS = [
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];

// Browsers forbid setting User-Agent (it is ignored there), while non-browser
// runtimes need an identifying UA for the public Nominatim / Overpass services.
const PUBLIC_API_USER_AGENT = "BierpreisLive/1.0 (Web)";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Haversine distance in meters between two WGS84 coordinates. */
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const earthRadius = 6_371_000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return earthRadius * 2 * Math.asin(Math.sqrt(a));
}

export function isInAustria(latitude, longitude) {
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    latitude >= AUSTRIA_BOUNDS.minLat &&
    latitude <= AUSTRIA_BOUNDS.maxLat &&
    longitude >= AUSTRIA_BOUNDS.minLon &&
    longitude <= AUSTRIA_BOUNDS.maxLon
  );
}

async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Live API answers must never come from the HTTP cache, otherwise an
    // offline reload could silently "succeed" with stale responses.
    return await fetchImpl(url, { cache: "no-store", ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Requests a single browser geolocation fix, resolving to null on failure/denial. */
export function getBrowserPosition({ timeoutMs = 10000 } = {}) {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve(null);
      return;
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({ lat: position.coords.latitude, lon: position.coords.longitude });
        },
        () => resolve(null),
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 300000 }
      );
    } catch {
      resolve(null);
    }
  });
}

/** Reverse geocodes coordinates into an Austrian city name and postal code. */
export async function reverseGeocodeNominatim(latitude, longitude, fetchImpl = fetch) {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(latitude),
    lon: String(longitude),
    "accept-language": "de",
    zoom: "14"
  });
  try {
    const response = await fetchWithTimeout(
      fetchImpl,
      `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
      { headers: { Accept: "application/json", "User-Agent": PUBLIC_API_USER_AGENT } },
      10000
    );
    if (!response || !response.ok) return null;
    const data = await response.json();
    const address = data?.address ?? {};
    const city =
      address.city || address.town || address.village || address.municipality || address.suburb || address.county || "";
    const postalCode = address.postcode || null;
    if (!city) return null;
    return { city, postalCode };
  } catch {
    return null;
  }
}

/**
 * Resolves the user's location inside Austria together with city and postal
 * code. Anything outside Austria (or without permission) falls back to Vienna.
 */
export async function resolveLocation({
  geolocate = getBrowserPosition,
  reverseGeocode = reverseGeocodeNominatim
} = {}) {
  const raw = await geolocate();
  const inAustria = raw != null && isInAustria(raw.lat, raw.lon);
  const latitude = inAustria ? raw.lat : DEFAULT_LATITUDE;
  const longitude = inAustria ? raw.lon : DEFAULT_LONGITUDE;
  const usedFallback = !inAustria;

  let geocoded = null;
  try {
    geocoded = await reverseGeocode(latitude, longitude);
  } catch {
    geocoded = null;
  }
  const city = String(geocoded?.city ?? "").trim() || DEFAULT_CITY;
  const postalCode = String(geocoded?.postalCode ?? "").trim() || fallbackPostalCode(city);

  return { latitude, longitude, city, postalCode, usedFallback };
}

function isDepartmentStore(name) {
  const lower = name.toLowerCase();
  const excludedKeywords = [
    "kaufhof", "galeria", "saturn", "media markt", "mediamarkt",
    "expert", "ikea", "hornbach", "bauhaus", "toom", "hema",
    "xxxlutz", "lutz", "kika", "forstinger", "lagerhaus", "obi"
  ];
  if (excludedKeywords.some((keyword) => lower.includes(keyword))) return true;
  for (const token of ["obi", "real"]) {
    if (lower === token || lower.startsWith(`${token} `)) return true;
  }
  return false;
}

function dedupeStores(stores) {
  const seen = new Set();
  const unique = [];
  for (const store of [...stores].sort((a, b) => a.distanceMeters - b.distanceMeters)) {
    const latKey = Math.round(store.latitude * 2000);
    const lonKey = Math.round(store.longitude * 2000);
    const key = `${store.name.toLowerCase()}_${latKey}_${lonKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(store);
    }
  }
  return unique;
}

function buildStoreAddress(street, houseNumber, postal, city, fallbackCity) {
  const streetLine = street ? (houseNumber ? `${street} ${houseNumber}` : street) : "";
  const cityLine = [postal, city].filter(Boolean).join(" ");
  if (streetLine && cityLine) return `${streetLine}, ${cityLine}`;
  return streetLine || cityLine || fallbackCity || "";
}

/** Parses an Overpass JSON response into nearby stores of known Austrian chains. */
export function parseOverpass(body, centerLat, centerLon, radiusMeters, cityName) {
  const result = [];
  try {
    const data = typeof body === "string" ? JSON.parse(body) : body;
    const elements = data?.elements;
    if (!Array.isArray(elements)) return [];

    for (const element of elements) {
      const tags = element?.tags;
      if (!tags) continue;
      const name = String(tags.name ?? "").trim();
      if (!name || isDepartmentStore(name)) continue;
      const chain = classifyChain(name);
      if (!chain) continue;

      const lat = element.lat ?? element.center?.lat;
      const lon = element.lon ?? element.center?.lon;
      if (typeof lat !== "number" || typeof lon !== "number" || Number.isNaN(lat) || Number.isNaN(lon)) continue;

      const distance = haversineMeters(centerLat, centerLon, lat, lon);
      if (distance > radiusMeters) continue;

      const street = String(tags["addr:street"] ?? "").trim();
      const houseNumber = String(tags["addr:housenumber"] ?? "").trim();
      const postal = String(tags["addr:postcode"] ?? "").trim();
      const city = String(tags["addr:city"] ?? "").trim() || cityName;
      const address = buildStoreAddress(street, houseNumber, postal, city, cityName);
      if (!address) continue;

      result.push({
        id: `${name}-${lat}-${lon}`,
        name,
        address,
        latitude: lat,
        longitude: lon,
        distanceMeters: distance,
        chain
      });
    }
  } catch {
    return [];
  }
  return dedupeStores(result);
}

/**
 * Parses Nominatim search results (addressdetails=1) into nearby stores of
 * known Austrian chains. Only shop results of grocery types are accepted.
 */
export function parseNominatimResults(results, centerLat, centerLon, radiusMeters, cityName) {
  if (!Array.isArray(results)) return [];
  const stores = [];
  for (const item of results) {
    if (!item) continue;
    const name = String(item.name ?? "").trim();
    if (!name || isDepartmentStore(name)) continue;
    if (item.category !== "shop" || !ALLOWED_NOMINATIM_SHOP_TYPES.has(item.type)) continue;
    const chain = classifyChain(name);
    if (!chain) continue;

    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const distance = haversineMeters(centerLat, centerLon, lat, lon);
    if (distance > radiusMeters) continue;

    const address = item.address ?? {};
    const street = String(address.road ?? address.pedestrian ?? address.footway ?? "").trim();
    const houseNumber = String(address.house_number ?? "").trim();
    const postal = String(address.postcode ?? "").trim();
    const city =
      String(address.city || address.town || address.village || address.municipality || "").trim() || cityName;
    const formattedAddress = buildStoreAddress(street, houseNumber, postal, city, cityName);
    if (!formattedAddress) continue;

    stores.push({
      id: `nominatim-${item.osm_type ?? "place"}-${item.osm_id ?? `${lat}-${lon}`}`,
      name,
      address: formattedAddress,
      latitude: lat,
      longitude: lon,
      distanceMeters: distance,
      chain
    });
  }
  return dedupeStores(stores);
}

function nominatimViewbox(latitude, longitude, radiusMeters) {
  const latDelta = radiusMeters / 111_320;
  const cosLat = Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  const lonDelta = radiusMeters / (111_320 * cosLat);
  const left = Math.max(-180, longitude - lonDelta);
  const right = Math.min(180, longitude + lonDelta);
  const top = Math.min(90, latitude + latDelta);
  const bottom = Math.max(-90, latitude - latDelta);
  return `${left.toFixed(4)},${top.toFixed(4)},${right.toFixed(4)},${bottom.toFixed(4)}`;
}

async function queryNominatim(fetchImpl, query, latitude, longitude, radiusMeters, limit) {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    limit: String(limit),
    viewbox: nominatimViewbox(latitude, longitude, radiusMeters),
    bounded: "1",
    "accept-language": "de"
  });
  try {
    const response = await fetchWithTimeout(
      fetchImpl,
      `${NOMINATIM_SEARCH_URL}?${params.toString()}`,
      { headers: { Accept: "application/json", "User-Agent": PUBLIC_API_USER_AGENT } },
      12000
    );
    if (!response || !response.ok) return { ok: false, data: [] };
    const data = await response.json();
    return { ok: true, data: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, data: [] };
  }
}

// Nominatim's usage policy allows at most one request per second.
const NOMINATIM_REQUEST_SPACING_MS = 1100;

async function searchNominatim(fetchImpl, latitude, longitude, radiusMeters, cityName, chainHints, sleepImpl) {
  // General grocery query in the bounding box: up to 40 supermarkets, ranked
  // by relevance/distance, in a single request.
  const general = await queryNominatim(fetchImpl, "supermarket", latitude, longitude, radiusMeters, 40);
  // Unreachable (offline, 5xx, 429): stop at once instead of spending the
  // request spacing on further queries that cannot succeed either.
  if (!general.ok) return { failed: true, stores: [] };
  const stores = parseNominatimResults(general.data, latitude, longitude, radiusMeters, cityName);

  // Chains with current offers that are not covered yet get one targeted query
  // each (e.g. Lidl, ADEG, Interspar) so every relevant chain can be matched.
  const presentChains = new Set(stores.map((store) => store.chain));
  const missingChains = [...new Set(chainHints)].filter(
    (chain) => CHAIN_SEARCH_TERMS[chain] && !presentChains.has(chain)
  );
  for (const chain of missingChains) {
    await sleepImpl(NOMINATIM_REQUEST_SPACING_MS);
    const result = await queryNominatim(
      fetchImpl,
      CHAIN_SEARCH_TERMS[chain],
      latitude,
      longitude,
      radiusMeters,
      20
    );
    if (!result.ok) break;
    stores.push(...parseNominatimResults(result.data, latitude, longitude, radiusMeters, cityName));
  }

  return {
    failed: false,
    stores: dedupeStores(stores.filter((store) => store.distanceMeters <= radiusMeters))
  };
}

/**
 * Live fallback store lookup via Nominatim place search. Tries a 6 km radius
 * first and widens to 15 km when nothing nearby is found.
 */
export async function findNearbyStoresViaNominatim(
  latitude,
  longitude,
  cityName,
  fetchImpl = fetch,
  { chainHints = [], sleep: sleepImpl = sleep } = {}
) {
  for (const [index, radiusMeters] of [6000, 15000].entries()) {
    if (index > 0) await sleepImpl(NOMINATIM_REQUEST_SPACING_MS);
    const { failed, stores } = await searchNominatim(
      fetchImpl,
      latitude,
      longitude,
      radiusMeters,
      cityName,
      chainHints,
      sleepImpl
    );
    if (failed) return [];
    if (stores.length > 0) return stores;
  }
  return [];
}

async function fetchOverpassViaProxy(fetchImpl, latitude, longitude, radiusMeters) {
  // The bundled Node server (serve.mjs) exposes a same-origin Overpass proxy
  // with proper User-Agent handling and mirror racing.
  if (typeof document === "undefined" || typeof fetchImpl !== "function") {
    return { proxyAnswered: false, body: null };
  }
  try {
    const url = new URL("api/stores", document.baseURI);
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));
    url.searchParams.set("radius", String(radiusMeters));
    const response = await fetchWithTimeout(fetchImpl, url.toString(), { headers: { Accept: "application/json" } }, 9000);
    if (!response) return { proxyAnswered: false, body: null };
    if (response.ok) return { proxyAnswered: true, body: await response.text() };
    // 403/404/405/501 mean static hosting without the proxy: try direct mirrors.
    if ([403, 404, 405, 501].includes(response.status)) return { proxyAnswered: false, body: null };
    // The proxy answered but Overpass is unavailable right now.
    return { proxyAnswered: true, body: null };
  } catch {
    return { proxyAnswered: false, body: null };
  }
}

async function fetchOverpassDirect(fetchImpl, latitude, longitude, radiusMeters) {
  const query =
    "[out:json][timeout:25];" +
    'nwr["shop"~"^(supermarket|beverages|convenience)$"]' +
    `(around:${radiusMeters},${latitude},${longitude});out center tags 500;`;
  const formBody = `data=${encodeURIComponent(query)}`;
  const controllers = [];

  const attempt = (endpoint) =>
    new Promise((resolve, reject) => {
      const controller = new AbortController();
      controllers.push(controller);
      const timer = setTimeout(() => controller.abort(), 5000);
      Promise.resolve()
        .then(() =>
          fetchImpl(endpoint, {
            method: "POST",
            cache: "no-store",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Accept: "application/json",
              "User-Agent": PUBLIC_API_USER_AGENT
            },
            body: formBody,
            signal: controller.signal
          })
        )
        .then(async (response) => {
          if (!response || !response.ok) throw new Error(`Overpass HTTP ${response?.status ?? "error"}`);
          const body = await response.text();
          const data = JSON.parse(body);
          if (!data || !Array.isArray(data.elements)) throw new Error("Ungültige Overpass-Antwort");
          clearTimeout(timer);
          resolve(body);
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });

  try {
    return await Promise.any(DIRECT_OVERPASS_ENDPOINTS.map(attempt));
  } catch {
    return null;
  } finally {
    for (const controller of controllers) {
      try {
        controller.abort();
      } catch {
        // Ignore abort errors of already finished requests.
      }
    }
  }
}

async function searchOverpass(fetchImpl, latitude, longitude, radiusMeters, cityName) {
  const proxy = await fetchOverpassViaProxy(fetchImpl, latitude, longitude, radiusMeters);
  if (proxy.proxyAnswered) {
    if (!proxy.body) return [];
    return parseOverpass(proxy.body, latitude, longitude, radiusMeters, cityName);
  }

  const body = await fetchOverpassDirect(fetchImpl, latitude, longitude, radiusMeters);
  if (!body) return [];
  return parseOverpass(body, latitude, longitude, radiusMeters, cityName);
}

/** Finds real nearby supermarkets and beverage stores via OpenStreetMap Overpass. */
export async function findNearbyStoresViaOverpass(
  latitude,
  longitude,
  cityName,
  fetchImpl = fetch,
  radiusMeters = 6000
) {
  return searchOverpass(fetchImpl, latitude, longitude, radiusMeters, cityName);
}

/**
 * Combined lookup: Overpass first; when it is unreachable or empty, falls back
 * to Nominatim place search with live chain hints.
 */
export async function findNearbyStores(latitude, longitude, cityName, fetchImpl = fetch, options = {}) {
  const viaOverpass = await findNearbyStoresViaOverpass(latitude, longitude, cityName, fetchImpl);
  if (viaOverpass.length > 0) return viaOverpass;
  return findNearbyStoresViaNominatim(latitude, longitude, cityName, fetchImpl, options);
}
