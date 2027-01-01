/**
 * Beer offer search, parsing and store matching for BierpreisLive (PWA).
 *
 * This is a direct port of the iOS/Android service logic. Requests go straight
 * from the browser to the public marktguru web API (marktguru.at for Austria,
 * marktguru.de for Germany; both reflect any Origin via CORS), so no backend
 * is required.
 */

/** Supported countries: "AT" (Österreich, default) and "DE" (Deutschland). */
export const SUPPORTED_COUNTRIES = Object.freeze(["AT", "DE"]);

export function normalizeCountry(country) {
  const upper = String(country ?? "").trim().toUpperCase();
  return SUPPORTED_COUNTRIES.includes(upper) ? upper : "AT";
}

export function countryDisplayName(country) {
  return normalizeCountry(country) === "DE" ? "Deutschland" : "Österreich";
}

export class NoOffersFoundError extends Error {
  constructor(country = "AT") {
    super(`Keine aktuellen Bier-Angebote für Ihre Region in ${countryDisplayName(country)} gefunden.`);
    this.name = "NoOffersFoundError";
  }
}

// MARK: - Store chains

export const CHAIN_DISPLAY_NAMES = Object.freeze({
  BILLA: "BILLA",
  BILLA_PLUS: "BILLA PLUS",
  SPAR: "SPAR",
  EUROSPAR: "EUROSPAR",
  INTERSPAR: "INTERSPAR",
  SPAR_GOURMET: "SPAR-Gourmet",
  NAH_UND_FRISCH: "Nah & Frisch",
  ADEG: "ADEG",
  HOFER: "HOFER",
  LIDL: "Lidl",
  PENNY: "PENNY",
  UNIMARKT: "Unimarkt",
  DENNLS: "Denns Biomarkt",
  DM: "DM",
  MUELLER: "Müller",
  METRO: "METRO",
  TRANSGOURMET: "Transgourmet",
  // German chains
  ALDI: "ALDI",
  EDEKA: "EDEKA",
  MARKTKAUF: "Marktkauf",
  REWE: "REWE",
  KAUFLAND: "Kaufland",
  NETTO: "Netto",
  NORMA: "NORMA",
  GLOBUS: "Globus",
  HANDELSHOF: "Handelshof",
  TEGUT: "tegut",
  FAMILA: "famila",
  TRINKGUT: "trinkgut",
  GETRAENKE_HOFFMANN: "Getränke Hoffmann",
  HOL_AB: "Hol'ab!",
  FRISTO: "Fristo",
  ROSSMANN: "Rossmann",
  NAHKAUF: "nahkauf",
  COMBI: "Combi",
  ALLDRINK: "alldrink",
  GETRAENKEWELT: "Getränkewelt",
  THOMAS_PHILIPPS: "Thomas Philipps",
  BUDNI: "budni",
  ALNATURA: "Alnatura",
  HIT: "HIT",
  V_MARKT: "V-Markt"
});

const WORD_CHARS = "A-Za-z0-9äöüÄÖÜß";

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word match, treating hyphens and punctuation as word separators. */
function containsWord(text, phrase) {
  const pattern = new RegExp(`(^|[^${WORD_CHARS}])${escapeRegex(phrase)}(?=$|[^${WORD_CHARS}])`);
  return pattern.test(text);
}

/**
 * Attempts to classify an Austrian store name or offer publisher into a
 * canonical chain. Word-boundary based so unrelated names (e.g. "Metzgerei
 * Müller", "Billa Möbel") are not misclassified.
 */
export function classifyChain(rawName) {
  const lower = String(rawName ?? "").toLowerCase().replaceAll("&amp;", "&").trim();
  if (!lower) return null;

  if (lower.includes("möbel") || lower.includes("moebel")) return null;

  // BILLA PLUS / MERKUR before plain BILLA so the more specific name wins.
  if (
    containsWord(lower, "billa plus") ||
    containsWord(lower, "billaplus") ||
    lower.includes("billa-plus") ||
    containsWord(lower, "merkur")
  ) {
    return "BILLA_PLUS";
  }
  if (containsWord(lower, "billa")) return "BILLA";

  // SPAR variants before plain SPAR.
  if (containsWord(lower, "spar-gourmet") || containsWord(lower, "spar gourmet")) return "SPAR_GOURMET";
  if (containsWord(lower, "eurospar") || containsWord(lower, "euro spar")) return "EUROSPAR";
  if (containsWord(lower, "interspar") || containsWord(lower, "inter spar")) return "INTERSPAR";
  if (containsWord(lower, "spar")) return "SPAR";

  if (
    lower.includes("nah & frisch") ||
    lower.includes("nah&frisch") ||
    lower.includes("nah und frisch") ||
    lower.includes("nahfrisch")
  ) {
    return "NAH_UND_FRISCH";
  }
  if (containsWord(lower, "adeg")) return "ADEG";
  if (containsWord(lower, "hofer")) return "HOFER";
  if (containsWord(lower, "lidl")) return "LIDL";
  if (containsWord(lower, "penny")) return "PENNY";
  if (containsWord(lower, "unimarkt")) return "UNIMARKT";
  if (containsWord(lower, "denns") || containsWord(lower, "denn's")) return "DENNLS";
  if (containsWord(lower, "transgourmet")) return "TRANSGOURMET";
  if (containsWord(lower, "metro")) return "METRO";

  // German chains (ALDI NORD / ALDI SÜD share one chain: their regions do not overlap).
  if (containsWord(lower, "aldi")) return "ALDI";
  if (containsWord(lower, "marktkauf")) return "MARKTKAUF";
  if (
    containsWord(lower, "edeka") ||
    containsWord(lower, "e center") ||
    containsWord(lower, "e-center") ||
    lower.includes("nah & gut") ||
    lower.includes("nah und gut")
  ) {
    return "EDEKA";
  }
  if (containsWord(lower, "rewe")) return "REWE";
  if (containsWord(lower, "kaufland")) return "KAUFLAND";
  if (containsWord(lower, "netto")) return "NETTO";
  if (containsWord(lower, "norma")) return "NORMA";
  if (containsWord(lower, "globus")) return "GLOBUS";
  if (containsWord(lower, "handelshof")) return "HANDELSHOF";
  if (containsWord(lower, "tegut")) return "TEGUT";
  if (containsWord(lower, "famila")) return "FAMILA";
  if (containsWord(lower, "trinkgut")) return "TRINKGUT";
  if (lower.includes("getränke hoffmann") || lower.includes("getraenke hoffmann")) return "GETRAENKE_HOFFMANN";
  if (lower.includes("hol'ab") || lower.includes("hol ab") || lower.includes("holab")) return "HOL_AB";
  if (containsWord(lower, "fristo")) return "FRISTO";
  if (containsWord(lower, "rossmann")) return "ROSSMANN";
  if (containsWord(lower, "nahkauf")) return "NAHKAUF";
  if (containsWord(lower, "combi")) return "COMBI";
  if (containsWord(lower, "alldrink")) return "ALLDRINK";
  if (containsWord(lower, "getränkewelt") || containsWord(lower, "getraenkewelt")) return "GETRAENKEWELT";
  if (lower.includes("thomas philipps")) return "THOMAS_PHILIPPS";
  if (containsWord(lower, "budni") || containsWord(lower, "budnikowsky")) return "BUDNI";
  if (containsWord(lower, "alnatura")) return "ALNATURA";
  if (lower.includes("v-markt") || containsWord(lower, "v markt")) return "V_MARKT";
  if (
    lower === "hit" ||
    lower.startsWith("hit ") ||
    lower.startsWith("hit-") ||
    lower.includes("hit markt") ||
    lower.includes("hit-markt") ||
    lower.includes("hit supermarkt")
  ) {
    return "HIT";
  }

  // Drugstores: "Müller" alone is ambiguous (butcher, bakery, …), so only
  // accept exact store names or an explicit drugstore context.
  if (
    lower === "dm" ||
    lower.startsWith("dm ") ||
    lower.includes("dm drogerie") ||
    lower.includes("dm markt")
  ) {
    return "DM";
  }
  if (
    lower === "müller" ||
    lower === "mueller" ||
    lower.includes("müller drogerie") ||
    lower.includes("mueller drogerie")
  ) {
    return "MUELLER";
  }
  return null;
}

export function chainDisplayName(chain) {
  return chain ? CHAIN_DISPLAY_NAMES[chain] ?? chain : "";
}

// MARK: - Formatting helpers

export function formatEuro(value) {
  return `${Number(value).toFixed(2).replace(".", ",")} €`;
}

export function formatPricePerLiter(value) {
  if (value == null) return null;
  return `${Number(value).toFixed(2).replace(".", ",")} €/l`;
}

export function formatDistance(meters) {
  if (meters == null) return "";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

// MARK: - Offer model

/** Computes the display title from brand, product title and description. */
export function offerDisplayName({ brand = "", title = "" }) {
  const trimmedBrand = String(brand).trim();
  const trimmedTitle = String(title).trim();
  if (!trimmedBrand) return trimmedTitle;
  if (!trimmedTitle || trimmedTitle.toLowerCase() === trimmedBrand.toLowerCase()) return trimmedBrand;
  if (trimmedTitle.toLowerCase().startsWith(trimmedBrand.toLowerCase())) return trimmedTitle;
  return `${trimmedBrand} ${trimmedTitle}`;
}

// MARK: - marktguru credentials

export const MARKTGURU_FALLBACK = Object.freeze({
  host: "api.marktguru.at",
  apiKey: "pCcm1AVCYa6Gx0ir8zmMbj755T0JDRLjrL4AXZ4n2HQ=",
  clientKey: "WlYazKkEjqWV/8TUtUXp19Ngc535PE/EI8mVGF40gKk="
});

/** Public web credentials of marktguru.de (German offers). */
export const MARKTGURU_FALLBACK_DE = Object.freeze({
  host: "api.marktguru.de",
  apiKey: "8Kk+pmbf7TgJ9nVj2cXeA7P5zBGv8iuutVVMRfOfvNE=",
  clientKey: "WU/RH+PMGDi+gkZer3WbMelt6zcYHSTytNB7VpTia90="
});

const MARKTGURU_FALLBACKS = Object.freeze({ AT: MARKTGURU_FALLBACK, DE: MARKTGURU_FALLBACK_DE });
const ACCEPT_LANGUAGE = Object.freeze({ AT: "de-AT,de;q=0.9", DE: "de-DE,de;q=0.9" });

const cachedCredentials = new Map();

/** Clears the in-memory credential cache (used by tests). */
export function resetCredentialCache() {
  cachedCredentials.clear();
}

/**
 * Extracts the embedded web configuration object from the marktguru home page.
 * Kept for parity with the native apps; the browser cannot read the home page
 * cross-origin, so the public values + configurations/web endpoint are used.
 */
export function extractWebConfig(html) {
  const openTag = '<script type="application/json">';
  let searchFrom = 0;
  while (true) {
    const open = html.indexOf(openTag, searchFrom);
    if (open < 0) break;
    const contentStart = open + openTag.length;
    const close = html.indexOf("</script>", contentStart);
    if (close < 0) break;
    searchFrom = close + "</script>".length;
    const jsonText = html.slice(contentStart, close);
    if (!jsonText.includes('"apiHostAddress"')) continue;
    try {
      const root = JSON.parse(jsonText);
      const config = root && root.config;
      if (!config) continue;
      const result = {};
      for (const key of ["apiHostAddress", "apiKey", "clientKey"]) {
        if (typeof config[key] === "string" && config[key]) result[key] = config[key];
      }
      if (Object.keys(result).length > 0) return result;
    } catch {
      // Try the next JSON script block.
    }
  }
  return {};
}

/**
 * Returns the public web credentials marktguru.at itself uses. The API key is
 * public; the short-lived client key is refreshed from the configurations/web
 * endpoint, falling back to the current public values on any error.
 */
export async function getMarktguruCredentials(fetchImpl = fetch, country = "AT") {
  const countryCode = normalizeCountry(country);
  if (cachedCredentials.has(countryCode)) return cachedCredentials.get(countryCode);
  const credentials = { ...MARKTGURU_FALLBACKS[countryCode] };

  // The home page is not readable cross-origin, so read the home page config
  // if a CORS-enabled deployment ever exposes it, then always try the direct
  // config endpoint for a fresh client key.
  try {
    const response = await fetchImpl(`https://${credentials.host}/api/v1/configurations/web`, {
      headers: { "x-apikey": credentials.apiKey },
      cache: "no-store"
    });
    if (response && response.ok) {
      const freshClientKey = response.headers?.get?.("x-clientkey");
      if (freshClientKey) credentials.clientKey = freshClientKey;
    }
  } catch {
    // Use fallback credentials.
  }

  cachedCredentials.set(countryCode, credentials);
  return credentials;
}

// MARK: - Parsing

function parseIsoInstant(text) {
  if (!text) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** Parses a price value that may be a number or a string like "1,99 €". */
export function parseNumericPrice(raw) {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const normalized = raw.replaceAll("€", "").replaceAll(" ", "").replaceAll(",", ".").trim();
    if (!normalized) return null;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

function firstDecimal(text) {
  const match = /\d+(?:\.\d+)?/.exec(text);
  return match ? Number.parseFloat(match[0]) : null;
}

/** Parses strings like "(1 l = 1.00)", "(0.90 / l)", "(1.- / l)", "1 Liter = 1.54", "1l=3.18". */
export function parsePricePerLiter(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const normalized = trimmed.replaceAll(".-", ".00").replaceAll(",", ".");

  const eq = normalized.indexOf("=");
  if (eq >= 0) {
    const leftPart = normalized.slice(0, eq).toLowerCase();
    if (/(?:^|[\s(\d])(?:l|lt|liter)(?:$|[\s)])/.test(leftPart)) {
      const rightPart = normalized.slice(eq + 1);
      const value = firstDecimal(rightPart);
      if (value != null && value > 0.1 && value < 50) return value;
    }
  }
  const lower = normalized.toLowerCase();
  if (/\/\s*(?:1(?:\.0+)?\s*)?(?:l|lt|liter)(?:$|[^a-zäöüß])/.test(lower)) {
    const value = firstDecimal(normalized);
    if (value != null && value > 0.1 && value < 50) return value;
  }
  return null;
}

/** Estimates the price per liter from a description like "20 x 0,5-l-Fl." or "0,5-l-Dose". */
export function estimatePricePerLiter(price, description) {
  const normalized = String(description ?? "").toLowerCase().replaceAll(",", ".");

  // e.g. "20 x 0.5" followed by "-l" or "liter"
  let match = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(?:-?\s*l|liter)/.exec(normalized);
  if (match) {
    const count = Number.parseFloat(match[1]);
    const volume = Number.parseFloat(match[2]);
    if (Number.isFinite(count) && Number.isFinite(volume) && count * volume > 0) {
      return price / (count * volume);
    }
  }
  // e.g. "0.5-l-dose" or "0.5 liter"
  match = /(\d+(?:\.\d+)?)\s*(?:-?\s*l|liter)/.exec(normalized);
  if (match) {
    const volume = Number.parseFloat(match[1]);
    if (Number.isFinite(volume) && volume > 0 && volume <= 5.0) {
      return price / volume;
    }
  }
  return null;
}

function cleanUnitDescription(description, pricePerLiter) {
  const parts = [];
  const compact = String(description ?? "").replace(/\s+/g, " ").trim();
  if (compact) {
    const zzglIndex = compact.toLowerCase().indexOf("zzgl.");
    if (zzglIndex >= 0) {
      const before = compact.slice(0, zzglIndex).trim();
      if (before) parts.push(before);
    } else {
      parts.push(compact);
    }
  }
  if (pricePerLiter != null) {
    parts.push(formatPricePerLiter(pricePerLiter));
  }
  return parts.join(" · ");
}

const EXCLUDED_OFFER_WORDS = [
  "spezi", "cola", "limo", "wurst", "schinken", "käse", "kaese",
  "senf", "sauce", "essig", "gurke", "decke", "leuchte",
  "spannbetttuch", "vorhang", "bettwäsche", "kissen", "seife",
  "shampoo", "duschgel", "einlege",
  // Baking ingredients / food that share beer-style keywords
  // (e.g. "Weizenmehl" matching the "Weizen" search term).
  "mehl", "grieß", "griess", "teig", "brot", "semmel", "nudel",
  "flocken", "müsli", "muesli", "kuchen", "keks", "gebäck", "gebaeck",
  "buchweizen", "getreide", "baguette", "brötchen", "broetchen",
  // Beer garden furniture, food and accessories (frequent in German catalogs).
  "garnitur", "bierbank", "biertisch", "bierzelt", "festzelt", "gläser",
  "bierglas", "bierkrug", "zapfanlage", "kühlschrank",
  "geflügel", "gefluegel", "fleisch", "schnitzel", "pong", "coupon"
];

const STRICT_BEER_KEYWORDS = [
  "pils", "helles", "weizen", "weißbier", "weissbier", "märzen",
  "maerzen", "export", "lager", "kölsch", "altbier", "bockbier"
];

const BEER_KEYWORDS = [
  "pils", "bier", "helles", "hell", "weizen", "weißbier", "weissbier",
  "export", "lager", "kölsch", "altbier", "märzen", "maerzen"
];

const NON_PURE_BEER_WORDS = [
  "radler", "alkoholfrei", "0,0%", "0.0%", "0,0 %", "fassbrause",
  "malzbier", "malz", "spezi", "bowle",
  "bier-mix", "mixery", "grapefruit", "mojito", "tequila", "agave",
  "lemon", "zitrone", "blutorange", "curuba"
];

function isBeerOffer(item) {
  const brand = item?.brand?.name ?? "";
  const product = item?.product?.name ?? "";
  const description = item?.description ?? "";
  const combined = `${brand} ${product} ${description}`.toLowerCase();

  if (EXCLUDED_OFFER_WORDS.some((word) => combined.includes(word))) return false;

  if (Array.isArray(item.categories)) {
    for (const category of item.categories) {
      const name = String(category?.name ?? "").toLowerCase();
      if (name === "bier" || name === "biersorten" || name.includes("bier")) return true;
    }
    // Categories exist but none is beer-related. Still allow explicit beer
    // styles (e.g. Pils) in case the catalog categorised it oddly.
    return STRICT_BEER_KEYWORDS.some((keyword) => combined.includes(keyword));
  }

  return BEER_KEYWORDS.some((keyword) => combined.includes(keyword));
}

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `offer-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function parseMarktguruItem(item) {
  if (!isBeerOffer(item)) return null;

  // Retailer / publisher (e.g. BILLA, HOFER, SPAR)
  let publisher = "";
  if (Array.isArray(item.advertisers)) {
    for (const advertiser of item.advertisers) {
      const name = String(advertiser?.name ?? "").trim();
      if (name) {
        publisher = name;
        break;
      }
    }
  }
  if (!publisher) return null;

  const mainPrice = parseNumericPrice(item.price);
  if (mainPrice == null || mainPrice <= 0.05) return null;

  const brand = String(item.brand?.name ?? "").trim();
  const productName = String(item.product?.name ?? "").trim();
  const description = String(item.description ?? "").replace(/\s+/g, " ").trim();
  const title = productName || description;

  const unitShort = String(item.unit?.shortName ?? "").toLowerCase();
  const referencePrice = parseNumericPrice(item.referencePrice);

  let pricePerLiter = null;
  if (["l", "liter", "lt"].includes(unitShort) && referencePrice != null && referencePrice > 0) {
    pricePerLiter = referencePrice;
  } else if (referencePrice != null && referencePrice > 0 && unitShort === "") {
    pricePerLiter = referencePrice;
  } else {
    pricePerLiter = estimatePricePerLiter(mainPrice, description);
    if (pricePerLiter == null) {
      const volume = parseNumericPrice(item.volume);
      const quantity = parseNumericPrice(item.quantity);
      if (volume != null && quantity != null && volume * quantity > 0) {
        pricePerLiter = mainPrice / (volume * quantity);
      }
    }
  }

  const unitDetails = cleanUnitDescription(description, pricePerLiter);

  let validUntilMs = null;
  if (Array.isArray(item.validityDates)) {
    const parsed = [];
    for (const validity of item.validityDates) {
      const ms = parseIsoInstant(validity?.to);
      if (ms != null) parsed.push(ms);
    }
    if (parsed.length > 0) validUntilMs = Math.max(...parsed);
  }

  const id = item.id != null ? String(item.id) : randomId();
  const combinedName = `${brand} ${productName} ${description}`.toLowerCase();
  const isPureBeer = !NON_PURE_BEER_WORDS.some((word) => combinedName.includes(word));

  return {
    id,
    brand,
    title,
    publisherName: publisher,
    chain: classifyChain(publisher),
    price: mainPrice,
    formattedPrice: formatEuro(mainPrice),
    pricePerLiter,
    unitDetails,
    validUntil: validUntilMs != null ? new Date(validUntilMs).toISOString() : null,
    isPureBeer
  };
}

/** Converts raw marktguru offer objects into normalized beer offers. */
export function parseMarktguruItems(rawItems) {
  const result = [];
  if (!Array.isArray(rawItems)) return result;
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const offer = parseMarktguruItem(item);
    if (offer) result.push(offer);
  }
  return result;
}

/** Parses the JSON payload of the marktguru offer search endpoint. */
export function parseMarktguruSearchJSON(data) {
  try {
    const root = typeof data === "string" ? JSON.parse(data) : data;
    if (!root || typeof root !== "object") return { offers: [], totalResults: 0 };
    const totalResults = Number.isFinite(Number(root.totalResults)) ? Number(root.totalResults) : 0;
    if (!Array.isArray(root.results)) return { offers: [], totalResults };
    return { offers: parseMarktguruItems(root.results), totalResults };
  } catch {
    return { offers: [], totalResults: 0 };
  }
}

// MARK: - kaufDA / Bonial parsing (Germany)

const KAUFDA_BEER_CATEGORY_IDS = new Set([
  "DE-1496",
  "DE-252606334",
  "DE-108104713",
  "DE-107191160"
]);

const KAUFDA_BEER_CATEGORY_NAMES = new Set([
  "bier", "biersorten", "biermarken", "alkoholfreies bier",
  "pils", "helles", "weizen", "weizenbier", "weißbier", "weissbier",
  "kölsch", "altbier", "lager", "lagerbier", "export", "exportbier",
  "kellerbier", "bockbier", "märzen", "bier-mix", "radler"
]);

const EXCLUDED_CATEGORY_WORDS = [
  "fleisch", "geflügel", "wurst", "backwaren", "brot", "möbel",
  "party-deko", "party-sets", "bier-pong", "coupons", "spielzeug",
  "bekleidung", "mode", "baumarkt", "gartenmöbel"
];

function extractKaufdaBrochureMap(root) {
  const map = new Map();
  const sources = [];
  if (Array.isArray(root?.searchResults?.contents?.brochures)) {
    sources.push(...root.searchResults.contents.brochures);
  }
  if (Array.isArray(root?.brochures?.keyword)) {
    sources.push(...root.brochures.keyword);
  }
  for (const entry of sources) {
    const content = entry?.content ?? entry;
    if (!content || typeof content !== "object") continue;
    const dates = {
      validFrom: content.validFrom || content.publishedFrom || null,
      validUntil: content.validUntil || content.publishedUntil || null
    };
    if (!dates.validFrom && !dates.validUntil) continue;
    if (content.id != null) map.set(String(content.id), dates);
    if (content.contentId != null) map.set(String(content.contentId), dates);
    if (content.legacyId != null) map.set(String(content.legacyId), dates);
  }
  return map;
}

function parseKaufdaItem(rawEntry, brochureMap) {
  const item = rawEntry?.content && rawEntry?.type !== "OFFER" ? rawEntry.content : rawEntry;
  if (!item || typeof item !== "object") return null;

  const publisher = String(item.publisherName ?? item.publisher?.name ?? "").trim();
  if (!publisher) return null;

  const rawBrand = item.brand == null ? "" : String(item.brand).trim();
  const brand = rawBrand.toLowerCase() === "null" ? "" : rawBrand;
  const title = String(item.title ?? "").trim();
  const description = String(item.description ?? item.prices?.description ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const combined = `${brand} ${title} ${description}`.toLowerCase();

  if (EXCLUDED_OFFER_WORDS.some((word) => combined.includes(word))) return null;

  const catIds = new Set();
  const catNames = new Set();
  if (Array.isArray(item.categoryPaths)) {
    for (const path of item.categoryPaths) {
      if (!Array.isArray(path)) continue;
      for (const node of path) {
        if (node?.id) catIds.add(String(node.id));
        if (node?.name) catNames.add(String(node.name).toLowerCase().trim());
      }
    }
  }
  if (Array.isArray(item.categories)) {
    for (const category of item.categories) {
      if (typeof category === "string" && category.trim()) {
        catNames.add(category.toLowerCase().trim());
      } else if (category?.name) {
        catNames.add(String(category.name).toLowerCase().trim());
      }
    }
  }

  for (const name of catNames) {
    if (EXCLUDED_CATEGORY_WORDS.some((word) => name.includes(word))) return null;
  }

  const chain = classifyChain(publisher);
  const hasBeerCat =
    [...catIds].some((id) => KAUFDA_BEER_CATEGORY_IDS.has(id)) ||
    [...catNames].some((name) => KAUFDA_BEER_CATEGORY_NAMES.has(name));
  if (!hasBeerCat) {
    const hasNoCategories = catIds.size === 0 && catNames.size === 0;
    if (!(hasNoCategories && chain != null && STRICT_BEER_KEYWORDS.some((kw) => combined.includes(kw)))) {
      return null;
    }
  }

  const mainPrice = parseNumericPrice(item.prices?.mainPrice ?? item.price);
  if (mainPrice == null || mainPrice <= 0.05) return null;

  const pricePerLiter =
    parsePricePerLiter(item.prices?.priceByBaseUnit) ?? estimatePricePerLiter(mainPrice, description);
  const unitDetails = cleanUnitDescription(description, pricePerLiter);

  const parentId = item.parentContent?.id != null ? String(item.parentContent.id) : "";
  const parentLegacyId = item.parentContent?.legacyId != null ? String(item.parentContent.legacyId) : "";
  const brochureDates =
    (parentId ? brochureMap.get(parentId) : null) ??
    (parentLegacyId ? brochureMap.get(parentLegacyId) : null) ??
    null;

  const validFromMs = parseIsoInstant(item.validFrom ?? brochureDates?.validFrom);
  const validUntilMs = parseIsoInstant(item.validUntil ?? brochureDates?.validUntil);

  const combinedWithCats = `${combined} ${[...catNames].join(" ")}`;
  const isPureBeer = !NON_PURE_BEER_WORDS.some((word) => combinedWithCats.includes(word));

  return {
    id: item.id != null ? `kaufda-${item.id}` : randomId(),
    brand,
    title: title || description,
    publisherName: publisher,
    chain,
    price: mainPrice,
    formattedPrice: formatEuro(mainPrice),
    pricePerLiter,
    unitDetails,
    validFrom: validFromMs != null ? new Date(validFromMs).toISOString() : null,
    validUntil: validUntilMs != null ? new Date(validUntilMs).toISOString() : null,
    isPureBeer
  };
}

/** Converts raw kaufDA / Bonial offer objects into normalized beer offers. */
export function parseKaufdaItems(rawItems, brochureMap = new Map()) {
  const result = [];
  if (!Array.isArray(rawItems)) return result;
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const offer = parseKaufdaItem(item, brochureMap);
    if (offer) result.push(offer);
  }
  return result;
}

/** Parses the JSON payload of the kaufDA / MeinProspekt search endpoint. */
export function parseKaufdaSearchJSON(data) {
  try {
    const root = typeof data === "string" ? JSON.parse(data) : data;
    if (!root || typeof root !== "object") return { offers: [], totalResults: 0 };
    const offersRaw =
      root?.searchResults?.contents?.offers ??
      root?.offers?.main?.items ??
      (Array.isArray(root?.offers) ? root.offers : []);
    if (!Array.isArray(offersRaw)) return { offers: [], totalResults: 0 };
    const totalRaw =
      root?.searchResults?.metadata?.contentCount?.offer ??
      root?.offers?.main?.totalItems ??
      offersRaw.length;
    const totalResults = Number.isFinite(Number(totalRaw)) ? Number(totalRaw) : offersRaw.length;
    const brochureMap = extractKaufdaBrochureMap(root);
    return { offers: parseKaufdaItems(offersRaw, brochureMap), totalResults };
  } catch {
    return { offers: [], totalResults: 0 };
  }
}

// MARK: - Beer brand suggestions & matching

/**
 * Curated beer brands commonly promoted on marktguru.at in Austria and well
 * suited as dedicated search queries.
 */
export const SUGGESTED_BEER_BRANDS = Object.freeze([
  // Top-Angebotsmarken in Österreich
  "Gösser",
  "Stiegl",
  "Schwechater",
  "Wieselburger",
  "Puntigamer",
  "Zipfer",
  "Ottakringer",
  "Egger",
  "Hirter",
  "Zwettler",
  "Kaiser",
  // Weitere österreichische & regionale Marken
  "Murauer",
  "Villacher",
  "Schladminger",
  "Pittinger",
  "Freistädter",
  "Fohrenburger",
  "Mohren",
  // Beliebte internationale Marken im Supermarkt
  "Corona",
  "Heineken",
  "Budweiser",
  "Franziskaner",
  "Paulaner",
  "Erdinger",
  "Augustiner"
]);

/**
 * Curated beer brands commonly promoted in German supermarkets.
 */
export const SUGGESTED_BEER_BRANDS_DE = Object.freeze([
  "Krombacher",
  "Beck's",
  "Bitburger",
  "Warsteiner",
  "Veltins",
  "Paulaner",
  "Augustiner",
  "Radeberger",
  "Erdinger",
  "Franziskaner",
  "Jever",
  "Oettinger",
  "Hasseröder",
  "Holsten",
  "Flensburger",
  "Astra",
  "Tegernseer",
  "Spaten",
  "Löwenbräu",
  "Bayreuther",
  "Benediktiner",
  "Rothaus",
  "Freiberger",
  "Ur-Krostitzer",
  "Lübzer",
  "Wernesgrüner",
  "Gaffel",
  "Reissdorf",
  "Früh",
  "5,0 Original",
  "Corona",
  "Heineken",
  "Budweiser"
]);

export function suggestedBrandsForCountry(country = "AT") {
  return normalizeCountry(country) === "DE" ? SUGGESTED_BEER_BRANDS_DE : SUGGESTED_BEER_BRANDS;
}

/** Normalizes a brand name or query for umlaut- and case-insensitive matching. */
export function normalizeBrandQuery(value) {
  return String(value ?? "")
    .toLowerCase()
    .trim()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .replace(/\s+/g, " ");
}

/**
 * Returns true if a deal or offer matches the chosen favorite brand.
 * Matches whole words so e.g. "Corona" matches "Corona Extra" and
 * "Budweiser" matches "Budweiser Budvar (CZ)".
 */
export function dealMatchesBrand(deal, favoriteBrand) {
  const needle = normalizeBrandQuery(favoriteBrand);
  if (!needle) return false;
  const brandField = normalizeBrandQuery(deal?.brand ?? "");
  const displayField = normalizeBrandQuery(deal?.beerBrand ?? "");
  if (!brandField && !displayField) return false;
  if (brandField && containsWord(brandField, needle)) return true;
  return Boolean(displayField) && containsWord(displayField, needle);
}

/** Returns only deals matching `favoriteBrand`, or all deals when empty. */
export function filterDealsByBrand(deals = [], favoriteBrand = "") {
  const trimmed = String(favoriteBrand ?? "").trim();
  if (!trimmed) return [...deals];
  return deals.filter((deal) => dealMatchesBrand(deal, trimmed));
}

/** Returns true when `deal` is strictly cheaper than `reference` under `sortMode`. */
export function isCheaperThan(deal, reference, sortMode = "unit") {
  if (!deal || !reference) return false;
  if (sortMode === "liter") {
    if (deal.pricePerLiter == null || reference.pricePerLiter == null) return false;
    return comparePrice(deal.pricePerLiter, reference.pricePerLiter) < 0;
  }
  return comparePrice(deal.price, reference.price) < 0;
}

/**
 * Builds the list of brand suggestions merged with brands found in live deals,
 * along with offer counts for each brand.
 */
export function collectAvailableBrands(deals = [], suggested = SUGGESTED_BEER_BRANDS) {
  const counts = new Map();
  const displayNames = new Map();

  for (const name of suggested) {
    const trimmed = String(name ?? "").trim();
    const key = normalizeBrandQuery(trimmed);
    if (!key || displayNames.has(key)) continue;
    displayNames.set(key, trimmed);
    counts.set(key, 0);
  }

  for (const deal of deals) {
    const rawBrand = String(deal?.brand ?? "").trim();
    const key = normalizeBrandQuery(rawBrand);
    if (rawBrand && key) {
      let matchedAny = false;
      for (const suggestedKey of displayNames.keys()) {
        if (containsWord(key, suggestedKey)) {
          counts.set(suggestedKey, (counts.get(suggestedKey) ?? 0) + 1);
          matchedAny = true;
        }
      }
      if (!matchedAny) {
        displayNames.set(key, rawBrand);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    } else if (deal?.beerBrand) {
      const displayKey = normalizeBrandQuery(deal.beerBrand);
      for (const suggestedKey of displayNames.keys()) {
        if (containsWord(displayKey, suggestedKey)) {
          counts.set(suggestedKey, (counts.get(suggestedKey) ?? 0) + 1);
        }
      }
    }
  }

  return [...displayNames.entries()].map(([key, name]) => ({
    name,
    key,
    count: counts.get(key) ?? 0
  }));
}

// MARK: - Live search

export const SEARCH_TERMS = ["Bier", "Pils", "Weizen", "Märzen", "Helles", "Lager"];

export const DE_KAUFDA_SEARCH_TERMS = Object.freeze([
  "Bier",
  "Pils",
  "Weizen",
  "Helles",
  "Kölsch",
  "Export"
]);

/** Representative German regional hubs used for the static kaufDA snapshot. */
export const GERMAN_OFFER_HUBS = Object.freeze([
  Object.freeze({ name: "Berlin", lat: 52.52, lon: 13.405, zipPrefix: "1" }),
  Object.freeze({ name: "Hamburg", lat: 53.5511, lon: 9.9937, zipPrefix: "2" }),
  Object.freeze({ name: "München", lat: 48.1374, lon: 11.5755, zipPrefix: "8" }),
  Object.freeze({ name: "Köln", lat: 50.9375, lon: 6.9603, zipPrefix: "5" }),
  Object.freeze({ name: "Frankfurt am Main", lat: 50.1109, lon: 8.6821, zipPrefix: "6" }),
  Object.freeze({ name: "Stuttgart", lat: 48.7758, lon: 9.1829, zipPrefix: "7" }),
  Object.freeze({ name: "Düsseldorf", lat: 51.2277, lon: 6.7735, zipPrefix: "4" }),
  Object.freeze({ name: "Leipzig", lat: 51.3397, lon: 12.3731, zipPrefix: "0" }),
  Object.freeze({ name: "Hannover", lat: 52.3759, lon: 9.732, zipPrefix: "3" }),
  Object.freeze({ name: "Nürnberg", lat: 49.4521, lon: 11.0767, zipPrefix: "9" }),
  Object.freeze({ name: "Bremen", lat: 53.0793, lon: 8.8017, zipPrefix: "28" }),
  Object.freeze({ name: "Dresden", lat: 51.0504, lon: 13.7373, zipPrefix: "01" }),
  Object.freeze({ name: "Dortmund", lat: 51.5136, lon: 7.4653, zipPrefix: "44" }),
  Object.freeze({ name: "Kiel", lat: 54.3233, lon: 10.1228, zipPrefix: "24" }),
  Object.freeze({ name: "Rostock", lat: 54.0924, lon: 12.0991, zipPrefix: "18" }),
  Object.freeze({ name: "Freiburg im Breisgau", lat: 47.999, lon: 7.8421, zipPrefix: "79" })
]);

const KAUFDA_DIRECT_ENDPOINTS = [
  "https://www.kaufda.de/api/search",
  "https://www.meinprospekt.de/api/search"
];

let kaufdaProxyStatus = null; // null | "available" | "unavailable"

/** Resets the cached same-origin kaufDA proxy detection state (used by tests). */
export function resetKaufdaProxyCache() {
  kaufdaProxyStatus = null;
}

function haversineMetersLocal(lat1, lon1, lat2, lon2) {
  const earthRadius = 6_371_000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return earthRadius * 2 * Math.asin(Math.sqrt(a));
}

function resolveGermanCoordinates({ latitude, longitude, city = "", postalCode = "" } = {}) {
  if (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= 47.2 &&
    latitude <= 55.2 &&
    longitude >= 5.5 &&
    longitude <= 15.5
  ) {
    return { lat: latitude, lon: longitude };
  }
  const normCity = normalizeBrandQuery(city);
  if (normCity) {
    const byCity = GERMAN_OFFER_HUBS.find((hub) => {
      const hubNorm = normalizeBrandQuery(hub.name);
      return normCity === hubNorm || normCity.includes(hubNorm) || hubNorm.includes(normCity);
    });
    if (byCity) return { lat: byCity.lat, lon: byCity.lon };
  }
  const zip = resolvedPostalCode(postalCode, city, "DE");
  const byTwoDigit = GERMAN_OFFER_HUBS.find((hub) => hub.zipPrefix.length === 2 && zip.startsWith(hub.zipPrefix));
  if (byTwoDigit) return { lat: byTwoDigit.lat, lon: byTwoDigit.lon };
  const byOneDigit = GERMAN_OFFER_HUBS.find((hub) => hub.zipPrefix.length === 1 && zip.startsWith(hub.zipPrefix));
  if (byOneDigit) return { lat: byOneDigit.lat, lon: byOneDigit.lon };
  return { lat: 52.52, lon: 13.405 };
}

/**
 * Selects non-expired offers from a pre-built static German kaufDA snapshot
 * (`data/de-offers.json`) for hubs near the given coordinates.
 */
export function selectStaticKaufdaOffers(snapshot, latitude, longitude, now = Date.now()) {
  if (!snapshot || !Array.isArray(snapshot.hubs) || !Array.isArray(snapshot.offers)) return [];
  if (snapshot.hubs.length === 0) return [];

  const distances = snapshot.hubs.map((hub, index) => ({
    index,
    distance: haversineMetersLocal(latitude, longitude, Number(hub.lat), Number(hub.lon))
  }));
  distances.sort((a, b) => a.distance - b.distance);

  const selectedHubs = new Set(
    distances.filter((entry) => entry.distance <= 180_000).map((entry) => entry.index)
  );
  if (selectedHubs.size === 0 && distances.length > 0) {
    selectedHubs.add(distances[0].index);
  }

  const result = [];
  for (const raw of snapshot.offers) {
    if (!raw || typeof raw !== "object") continue;
    if (Array.isArray(raw.hubs) && !raw.hubs.some((idx) => selectedHubs.has(idx))) continue;
    if (raw.validUntil) {
      const ms = Date.parse(raw.validUntil);
      if (!Number.isNaN(ms) && ms < now) continue;
    }
    const { hubs: _hubs, ...offer } = raw;
    result.push(offer);
  }
  return result;
}

/**
 * Returns the marktguru search terms with an optional favorite brand placed
 * first (deduplicated case-/umlaut-insensitively).
 */
export function buildSearchTerms(favoriteBrand = "") {
  const trimmed = String(favoriteBrand ?? "").trim();
  if (!trimmed) return [...SEARCH_TERMS];
  const favKey = normalizeBrandQuery(trimmed);
  const terms = [trimmed];
  for (const term of SEARCH_TERMS) {
    if (normalizeBrandQuery(term) !== favKey) terms.push(term);
  }
  return terms;
}

/**
 * Returns the kaufDA German search terms with an optional favorite brand
 * placed first (deduplicated case-/umlaut-insensitively).
 */
export function buildKaufdaSearchTerms(favoriteBrand = "") {
  const trimmed = String(favoriteBrand ?? "").trim();
  if (!trimmed) return [...DE_KAUFDA_SEARCH_TERMS];
  const favKey = normalizeBrandQuery(trimmed);
  const terms = [trimmed];
  for (const term of DE_KAUFDA_SEARCH_TERMS) {
    if (normalizeBrandQuery(term) !== favKey) terms.push(term);
  }
  return terms;
}

async function fetchKaufdaProxyTerm(fetchImpl, term, lat, lon) {
  const url = new URL("api/kaufda", document.baseURI);
  url.searchParams.set("q", term);
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lon));
  url.searchParams.set("limit", "100");
  url.searchParams.set("offset", "0");
  const response = await fetchImpl(url.toString(), {
    cache: "no-store",
    headers: { Accept: "application/json" }
  });
  return response;
}

async function fetchStaticKaufdaSnapshot(fetchImpl, lat, lon) {
  try {
    const url = new URL("data/de-offers.json", document.baseURI);
    const response = await fetchImpl(url.toString(), {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (!response || !response.ok) return [];
    const snapshot = await response.json();
    return selectStaticKaufdaOffers(snapshot, lat, lon);
  } catch {
    return [];
  }
}

async function fetchKaufdaDirectTerm(fetchImpl, term, lat, lon) {
  const params = new URLSearchParams({
    query: term,
    lat: String(lat),
    lng: String(lon),
    offset: "0",
    limit: "100"
  });
  const endpoints = fetchImpl === fetch ? KAUFDA_DIRECT_ENDPOINTS : [KAUFDA_DIRECT_ENDPOINTS[0]];
  for (const base of endpoints) {
    try {
      const response = await fetchImpl(`${base}?${params.toString()}`, {
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "User-Agent": "BierpreisLive/1.0 (Web)"
        }
      });
      if (!response || !response.ok) continue;
      const body = await response.json();
      return parseKaufdaSearchJSON(body).offers;
    } catch {
      // Try mirror if available.
    }
  }
  return [];
}

/**
 * Fetches German beer offers from kaufDA / Bonial:
 *  - In the browser: uses the same-origin `serve.mjs` proxy (`api/kaufda`)
 *    when available, and falls back to the pre-built regional snapshot
 *    (`data/de-offers.json`) on static hosting (e.g. GitHub Pages).
 *  - In Node.js: queries `kaufda.de/api/search` (with `meinprospekt.de`
 *    mirror failover) directly.
 */
export async function fetchKaufdaOffers({
  latitude = null,
  longitude = null,
  city = "",
  postalCode = "",
  favoriteBrand = "",
  fetchImpl = fetch
} = {}) {
  const { lat, lon } = resolveGermanCoordinates({ latitude, longitude, city, postalCode });
  const terms = buildKaufdaSearchTerms(favoriteBrand);

  if (typeof document !== "undefined") {
    if (kaufdaProxyStatus !== "unavailable") {
      try {
        const first = await fetchKaufdaProxyTerm(fetchImpl, terms[0], lat, lon);
        if (first && first.ok) {
          kaufdaProxyStatus = "available";
          const firstOffers = parseKaufdaSearchJSON(await first.json()).offers;
          const rest = await Promise.all(
            terms.slice(1).map(async (term) => {
              try {
                const res = await fetchKaufdaProxyTerm(fetchImpl, term, lat, lon);
                if (!res || !res.ok) return [];
                return parseKaufdaSearchJSON(await res.json()).offers;
              } catch {
                return [];
              }
            })
          );
          return [...firstOffers, ...rest.flat()];
        }
        if (first && [403, 404, 405, 501].includes(first.status)) {
          kaufdaProxyStatus = "unavailable";
        }
      } catch {
        // Fall back to static snapshot.
      }
    }
    return fetchStaticKaufdaSnapshot(fetchImpl, lat, lon);
  }

  const results = await Promise.all(terms.map((term) => fetchKaufdaDirectTerm(fetchImpl, term, lat, lon)));
  return results.flat();
}

async function fetchOffers(fetchImpl, term, zipCode, credentials, acceptLanguage) {
  const collected = [];
  const pageSize = 100;
  let offset = 0;

  while (offset < 300) {
    const params = new URLSearchParams({
      as: "web",
      q: term,
      zipCode,
      limit: String(pageSize),
      offset: String(offset)
    });
    const url = `https://${credentials.host}/api/v1/offers/search?${params.toString()}`;
    let body;
    try {
      const response = await fetchImpl(url, {
        cache: "no-store",
        headers: {
          "X-ApiKey": credentials.apiKey,
          "X-ClientKey": credentials.clientKey,
          Accept: "application/json",
          "Accept-Language": acceptLanguage
        }
      });
      if (!response || !response.ok) break;
      body = await response.json();
    } catch {
      break;
    }

    const parsed = parseMarktguruSearchJSON(body);
    collected.push(...parsed.offers);
    offset += pageSize;
    if (parsed.offers.length === 0 || offset >= parsed.totalResults) break;
  }
  return collected;
}

function deduplicateOffers(allOffers) {
  const seenIds = new Set();
  const byKey = new Map();
  const deduplicated = [];
  for (const offer of allOffers) {
    if (seenIds.has(offer.id)) continue;
    seenIds.add(offer.id);
    const retailerKey = offer.chain ?? offer.publisherName.toLowerCase().trim();
    const nameKey = normalizeBrandQuery(offerDisplayName(offer)).replace(/[’‘`']/g, "");
    const key = [retailerKey, nameKey, offer.price.toFixed(2)].join("|");
    const existing = byKey.get(key);
    if (!existing) {
      const entry = { ...offer };
      byKey.set(key, entry);
      deduplicated.push(entry);
    } else {
      // Cross-source enrichment: prefer richer unit details, liter price, brand and validity dates.
      if (existing.pricePerLiter == null && offer.pricePerLiter != null) {
        existing.pricePerLiter = offer.pricePerLiter;
      }
      if (offer.unitDetails && (!existing.unitDetails || offer.unitDetails.length > existing.unitDetails.length)) {
        existing.unitDetails = offer.unitDetails;
      }
      if (!existing.validUntil && offer.validUntil) existing.validUntil = offer.validUntil;
      if (!existing.validFrom && offer.validFrom) existing.validFrom = offer.validFrom;
      if (!existing.brand && offer.brand) existing.brand = offer.brand;
    }
  }
  return deduplicated;
}

/**
 * Concurrently fetches beer offers for the given country:
 *  - "AT": marktguru.at
 *  - "DE": kaufDA / Bonial (live proxy or regional static snapshot) +
 *          marktguru.de in parallel, merged and deduplicated.
 */
export async function fetchLiveOffers({
  city = "",
  postalCode = "",
  country = "AT",
  favoriteBrand = "",
  latitude = null,
  longitude = null,
  fetchImpl = fetch
} = {}) {
  const countryCode = normalizeCountry(country);
  const zip = resolvedPostalCode(postalCode, city, countryCode);
  const terms = buildSearchTerms(favoriteBrand);

  const fetchMarktguru = async () => {
    const credentials = await getMarktguruCredentials(fetchImpl, countryCode);
    const results = await Promise.all(
      terms.map((term) => fetchOffers(fetchImpl, term, zip, credentials, ACCEPT_LANGUAGE[countryCode]))
    );
    return results.flat();
  };

  if (countryCode === "DE") {
    const [kaufdaOffers, marktguruOffers] = await Promise.all([
      fetchKaufdaOffers({ latitude, longitude, city, postalCode, favoriteBrand, fetchImpl }).catch(() => []),
      fetchMarktguru().catch(() => [])
    ]);
    return deduplicateOffers([...kaufdaOffers, ...marktguruOffers]);
  }

  const allOffers = await fetchMarktguru();
  return deduplicateOffers(allOffers);
}

// MARK: - Matching

function formatValidFromPrefix(validFrom, now) {
  if (!validFrom) return "";
  const fromMs = parseIsoInstant(validFrom);
  if (fromMs == null || fromMs <= now) return "";
  try {
    const formatted = new Intl.DateTimeFormat("de-DE", {
      day: "2-digit",
      month: "2-digit",
      timeZone: "Europe/Berlin"
    }).format(new Date(fromMs));
    const datePart = formatted.endsWith(".") ? formatted : `${formatted}.`;
    return `ab ${datePart}`;
  } catch {
    return "";
  }
}

function effectiveUnitDetails(offer, now) {
  const prefix = formatValidFromPrefix(offer.validFrom, now);
  if (!prefix) return offer.unitDetails;
  return offer.unitDetails ? `${prefix} · ${offer.unitDetails}` : prefix;
}

/** Matches internet beer offers to the nearest real physical store for each retailer chain. */
export function matchOffers(offers, nearbyStores, sortMode = "unit", cityName = "", favoriteBrand = "") {
  // Drop expired offers up front — their prices no longer reflect any real deal.
  const now = Date.now();
  const liveOffers = offers.filter((offer) => {
    if (!offer.validUntil) return true;
    const ms = Date.parse(offer.validUntil);
    return Number.isNaN(ms) || ms >= now;
  });

  // Prefer pure beer deals if available; fall back to all beer-category offers.
  const pureBeers = liveOffers.filter((offer) => offer.isPureBeer);
  const candidateOffers = pureBeers.length === 0 ? liveOffers : pureBeers;

  const matched = [];
  for (const offer of candidateOffers) {
    const chain = offer.chain;
    const unitDetails = effectiveUnitDetails(offer, now);
    if (chain) {
      const matchingStores = nearbyStores.filter(
        (store) => store.chain != null && store.chain === chain
      );
      if (matchingStores.length > 0) {
        const nearestStore = matchingStores.reduce((best, store) =>
          store.distanceMeters < best.distanceMeters ? store : best
        );
        matched.push({
          id: `${offer.id}-${nearestStore.id}`,
          brand: offer.brand,
          beerBrand: offerDisplayName(offer),
          price: offer.price,
          formattedPrice: offer.formattedPrice,
          pricePerLiter: offer.pricePerLiter,
          unitDetails,
          storeName: nearestStore.name,
          storeAddress: nearestStore.address,
          distanceMeters: nearestStore.distanceMeters,
          storeLatitude: nearestStore.latitude,
          storeLongitude: nearestStore.longitude,
          validUntil: offer.validUntil
        });
      } else {
        matched.push({
          id: offer.id,
          brand: offer.brand,
          beerBrand: offerDisplayName(offer),
          price: offer.price,
          formattedPrice: offer.formattedPrice,
          pricePerLiter: offer.pricePerLiter,
          unitDetails,
          storeName: chainDisplayName(chain),
          storeAddress: fallbackAddress(chain, cityName),
          distanceMeters: null,
          storeLatitude: null,
          storeLongitude: null,
          validUntil: offer.validUntil
        });
      }
    } else {
      matched.push({
        id: offer.id,
        brand: offer.brand,
        beerBrand: offerDisplayName(offer),
        price: offer.price,
        formattedPrice: offer.formattedPrice,
        pricePerLiter: offer.pricePerLiter,
        unitDetails,
        storeName: offer.publisherName,
        storeAddress: fallbackAddress(null, cityName),
        distanceMeters: null,
        storeLatitude: null,
        storeLongitude: null,
        validUntil: offer.validUntil
      });
    }
  }
  return sortDeals(matched, sortMode, favoriteBrand);
}

function comparePrice(lhs, rhs) {
  if (lhs === rhs) return 0;
  // Sub-cent differences count as equal, matching the display precision.
  if (Number.isFinite(lhs) && Number.isFinite(rhs) && Math.abs(lhs - rhs) <= 0.001) return 0;
  return lhs < rhs ? -1 : 1;
}

function compareText(lhs, rhs) {
  return (
    String(lhs.beerBrand ?? "").localeCompare(String(rhs.beerBrand ?? ""), "de") ||
    String(lhs.storeName ?? "").localeCompare(String(rhs.storeName ?? ""), "de") ||
    String(lhs.id ?? "").localeCompare(String(rhs.id ?? ""))
  );
}

function dealComparator(sortMode) {
  return (lhs, rhs) => {
    const price = comparePrice(lhs.price, rhs.price);
    const perLiter = comparePrice(
      lhs.pricePerLiter ?? Number.POSITIVE_INFINITY,
      rhs.pricePerLiter ?? Number.POSITIVE_INFINITY
    );
    const distance = comparePrice(
      lhs.distanceMeters ?? Number.POSITIVE_INFINITY,
      rhs.distanceMeters ?? Number.POSITIVE_INFINITY
    );
    // Final tie-breakers keep the order deterministic, so toggling between
    // "Preis" and "€/Liter" always restores the same order for equal deals.
    if (sortMode === "liter") return perLiter || price || distance || compareText(lhs, rhs);
    return price || distance || perLiter || compareText(lhs, rhs);
  };
}

/**
 * Sorts deals by `sortMode` ("unit" or "liter"). When `favoriteBrand` is set
 * and matches at least one deal, the cheapest matching deal is promoted to the
 * top (Hero) while all remaining deals stay sorted by price/liter so cheaper
 * alternative brands remain immediately visible.
 */
export function sortDeals(deals, sortMode, favoriteBrand = "") {
  const sorted = [...deals].sort(dealComparator(sortMode));
  const trimmedFavorite = String(favoriteBrand ?? "").trim();
  if (!trimmedFavorite) return sorted;
  const favIndex = sorted.findIndex((deal) => dealMatchesBrand(deal, trimmedFavorite));
  if (favIndex <= 0) return sorted;
  const [favoriteHero] = sorted.splice(favIndex, 1);
  return [favoriteHero, ...sorted];
}

export function fallbackAddress(chain, cityName = "") {
  const trimmedCity = String(cityName ?? "").trim();
  if (chain) {
    const name = chainDisplayName(chain);
    return trimmedCity
      ? `Filialangebot – ${name} nicht in Ihrer Nähe (${trimmedCity})`
      : `Filialangebot – ${name} nicht in Ihrer Nähe`;
  }
  return "Aktuelles Prospekt-Angebot";
}

// MARK: - Postal codes

const CITY_TO_POSTAL_CODE = {
  "wien": "1010", "vienna": "1010", "graz": "8010", "linz": "4020",
  "salzburg": "5020", "innsbruck": "6020", "klagenfurt": "9020",
  "klagenfurt am woerthersee": "9020", "villach": "9500", "wels": "4600",
  "st. poelten": "3100", "st poelten": "3100", "sankt poelten": "3100",
  "dornbirn": "6850", "wiener neustadt": "2700", "steyr": "4400",
  "feldkirch": "6800", "bregenz": "6900", "leoben": "8700",
  "krems": "3500", "krems an der donau": "3500", "baden": "2500",
  "eisenstadt": "7000", "klosterneuburg": "3400", "traun": "4050",
  "amstetten": "3300", "kapfenberg": "8605", "hallein": "5400",
  "kufstein": "6330", "schwechat": "2320", "moedling": "2340",
  "voesendorf": "2331", "stockerau": "2000", "tulln": "3430",
  "hollabrunn": "2020", "mistelbach": "2130", "gmuend": "3950",
  "gmuend in niederoesterreich": "3950", "ried im innkreis": "4910",
  "braunau am inn": "5280", "saalfelden": "5760", "zell am see": "5700",
  "kitzbuehel": "6370", "lienz": "9900", "spittal an der drau": "9800",
  "wolfsberg": "9400", "voelkermarkt": "9100", "hartberg": "8230",
  "leibnitz": "8430", "deutschlandsberg": "8530", "judenburg": "8750",
  "knittelfeld": "8720", "bruck an der mur": "8600"
};

const DE_CITY_TO_POSTAL_CODE = {
  "berlin": "10115", "hamburg": "20095", "muenchen": "80331", "munich": "80331",
  "koeln": "50667", "cologne": "50667", "frankfurt am main": "60311", "frankfurt": "60311",
  "stuttgart": "70173", "duesseldorf": "40213", "leipzig": "04109", "dortmund": "44135",
  "essen": "45127", "bremen": "28195", "dresden": "01067", "hannover": "30159",
  "nuernberg": "90402", "duisburg": "47051", "bochum": "44787", "wuppertal": "42103",
  "bielefeld": "33602", "bonn": "53111", "muenster": "48143", "mannheim": "68159",
  "karlsruhe": "76133", "augsburg": "86150", "wiesbaden": "65183", "mainz": "55116",
  "aachen": "52062", "kiel": "24103", "freiburg im breisgau": "79098", "freiburg": "79098",
  "regensburg": "93047", "passau": "94032", "rosenheim": "83022", "ingolstadt": "85049",
  "wuerzburg": "97070", "bamberg": "96047", "erfurt": "99084", "rostock": "18055",
  "magdeburg": "39104", "potsdam": "14467", "saarbruecken": "66111", "luebeck": "23552",
  "heidelberg": "69117", "ulm": "89073", "kassel": "34117", "halle": "06108",
  "chemnitz": "09111", "braunschweig": "38100", "oldenburg": "26122", "osnabrueck": "49074",
  "kempten": "87435", "lindau": "88131", "konstanz": "78462", "garmisch-partenkirchen": "82467",
  "berchtesgaden": "83471", "freilassing": "83395", "traunstein": "83278"
};

const SORTED_CITY_KEYS = Object.keys(CITY_TO_POSTAL_CODE).sort((a, b) => b.length - a.length);
const SORTED_DE_CITY_KEYS = Object.keys(DE_CITY_TO_POSTAL_CODE).sort((a, b) => b.length - a.length);

export const DEFAULT_POSTAL_CODES = Object.freeze({ AT: "1010", DE: "10115" });

/** Resolves a usable postal code for marktguru (4 digits in AT, 5 digits in DE). */
export function resolvedPostalCode(postalCode, city, country = "AT") {
  const countryCode = normalizeCountry(country);
  const trimmedZip = String(postalCode ?? "").trim();
  const pattern = countryCode === "DE" ? /^\d{5}$/ : /^\d{4}$/;
  if (pattern.test(trimmedZip)) return trimmedZip;
  return fallbackPostalCode(city, countryCode);
}

export function fallbackPostalCode(city, country = "AT") {
  const countryCode = normalizeCountry(country);
  const table = countryCode === "DE" ? DE_CITY_TO_POSTAL_CODE : CITY_TO_POSTAL_CODE;
  const keys = countryCode === "DE" ? SORTED_DE_CITY_KEYS : SORTED_CITY_KEYS;
  const normalized = String(city ?? "")
    .toLowerCase()
    .trim()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss");
  if (table[normalized]) return table[normalized];
  for (const key of keys) {
    if (normalized.startsWith(key) || normalized.includes(key)) return table[key];
  }
  return DEFAULT_POSTAL_CODES[countryCode];
}

export function citySlug(city) {
  const trimmed = String(city ?? "").trim();
  if (!trimmed) return null;
  return trimmed
    .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue")
    .replaceAll("Ä", "Ae").replaceAll("Ö", "Oe").replaceAll("Ü", "Ue")
    .replaceAll("ß", "ss").replaceAll(" ", "-");
}
