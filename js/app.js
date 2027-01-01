/**
 * BierpreisLive PWA — UI controller.
 */

import {
  collectAvailableBrands,
  dealMatchesBrand,
  fetchLiveOffers,
  filterDealsByBrand,
  formatDistance,
  isCheaperThan,
  matchOffers,
  NoOffersFoundError,
  normalizeBrandQuery,
  sortDeals,
  suggestedBrandsForCountry
} from "./beer-service.js";
import {
  DEFAULT_CITY,
  DEFAULT_LOCATION_PRESET_ID,
  DEFAULT_POSTAL_CODE,
  findLocationPreset,
  findNearbyStoresViaNominatim,
  findNearbyStoresViaOverpass,
  LOCATION_PRESETS,
  resolveLocation
} from "./location-service.js";
import { initBeerBackground } from "./background.js";

const CACHE_KEY = "bierpreislive.cache.v1";
const FAVORITE_BRAND_KEY = "bierpreislive.favoriteBrand.v1";

const ICONS = {
  store:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M20 4H4v2h16V4zm1 10v-2l-1-5H4l-1 5v2h1v6h10v-6h4v6h2v-6h1zm-9 4H6v-4h6v4z"/></svg>',
  directions:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M21.71 11.29l-9-9c-.39-.39-1.02-.39-1.41 0l-9 9c-.39.39-.39 1.02 0 1.41l9 9c.39.39 1.02.39 1.41 0l9-9c.39-.38.39-1.02 0-1.41zM14 14.5V12h-4v3H8v-4c0-.55.45-1 1-1h5V7.5l3.5 3.5-3.5 3.5z"/></svg>',
  refresh:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>',
  star:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>',
  starOutline:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z"/></svg>',
  close:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
  pin:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
  gps:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/></svg>'
};

let activeRefreshId = 0;

const state = {
  deals: [],
  isLoading: false,
  errorMessage: null,
  cityName: DEFAULT_CITY,
  postalCode: DEFAULT_POSTAL_CODE,
  country: "AT",
  selectedLocationId: DEFAULT_LOCATION_PRESET_ID,
  isUsingFallbackLocation: false,
  sortMode: "unit",
  favoriteBrand: "",
  staleNotice: null,
  lastUpdated: null
};

// MARK: - Helpers

const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function formatTime(ms) {
  try {
    return new Date(ms).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function loadCache() {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.deals)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCache() {
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: 1,
        savedAt: state.lastUpdated ?? Date.now(),
        location: {
          cityName: state.cityName,
          postalCode: state.postalCode,
          country: state.country,
          isUsingFallbackLocation: state.isUsingFallbackLocation
        },
        sortMode: state.sortMode,
        deals: state.deals
      })
    );
  } catch {
    // Storage may be unavailable (private mode); caching is optional.
  }
}

function loadFavoriteBrand() {
  try {
    return String(window.localStorage.getItem(FAVORITE_BRAND_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

function saveFavoriteBrand(brand) {
  try {
    if (brand) window.localStorage.setItem(FAVORITE_BRAND_KEY, brand);
    else window.localStorage.removeItem(FAVORITE_BRAND_KEY);
  } catch {
    // Storage may be unavailable (private mode); preference stays in memory.
  }
}

function announce(message) {
  const region = document.getElementById("sr-status");
  if (region) region.textContent = message;
}

/** Applies the last successfully cached result and marks it as stale. */
function applyCachedDeals(cached) {
  state.deals = sortDeals(cached.deals, state.sortMode, state.favoriteBrand);
  state.cityName = cached.location?.cityName ?? state.cityName;
  state.postalCode = cached.location?.postalCode ?? state.postalCode;
  state.country = cached.location?.country ?? state.country;
  state.isUsingFallbackLocation = Boolean(cached.location?.isUsingFallbackLocation);
  const time = formatTime(cached.savedAt ?? Date.now());
  state.staleNotice = `Offline – zuletzt geladene Angebote von ${time}`;
  state.errorMessage = null;
  return time;
}

function directionsUrl(deal) {
  if (deal.storeLatitude != null && deal.storeLongitude != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${deal.storeLatitude},${deal.storeLongitude}`;
  }
  const city = state.cityName.trim();
  const query = city ? `${deal.storeName} ${city}` : deal.storeName;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function openDirections(deal) {
  const link = document.createElement("a");
  link.href = directionsUrl(deal);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// MARK: - Rendering

function visibleDeals() {
  return filterDealsByBrand(state.deals, state.favoriteBrand);
}

function renderHeader() {
  const header = document.getElementById("store-header");
  if (!header) return;
  const deal = visibleDeals()[0];

  if (deal) {
    const distance = formatDistance(deal.distanceMeters);
    header.innerHTML = `
      <button type="button" class="store-button" data-action="directions"
        aria-label="${escapeHtml(`Route zu ${deal.storeName} in Google Maps öffnen`)}">
        <span class="store-name-row">
          <span class="store-icon">${ICONS.store}</span>
          <span class="store-name">${escapeHtml(deal.storeName)}</span>
          <span class="store-icon">${ICONS.directions}</span>
        </span>
        <span class="store-address">${escapeHtml(deal.storeAddress)}</span>
        ${distance ? `<span class="store-distance">${escapeHtml(distance)} entfernt</span>` : ""}
      </button>`;
  } else if (state.isLoading) {
    const preset = findLocationPreset(state.selectedLocationId);
    const subtitle =
      preset.id !== DEFAULT_LOCATION_PRESET_ID
        ? `${preset.label} (${preset.country})`
        : state.lastUpdated
          ? state.cityName
          : "Aktueller Standort";
    header.innerHTML = `
      <div class="store-placeholder">
        <div class="store-placeholder-title is-loading">Umliegende Geschäfte…</div>
        <div class="store-placeholder-subtitle">${escapeHtml(subtitle)}</div>
      </div>`;
  } else {
    header.innerHTML = `
      <div class="store-placeholder">
        <div class="store-placeholder-title">BierpreisLive</div>
      </div>`;
  }
}

function renderStaleNotice() {
  const notice = document.getElementById("stale-notice");
  if (!notice) return;
  if (state.staleNotice) {
    notice.textContent = state.staleNotice;
    notice.hidden = false;
  } else {
    notice.textContent = "";
    notice.hidden = true;
  }
}

function renderHero() {
  const hero = document.getElementById("hero");
  if (!hero) return;
  const visible = visibleDeals();
  const deal = visible[0];

  if (deal) {
    const isFav = Boolean(state.favoriteBrand) && dealMatchesBrand(deal, state.favoriteBrand);
    hero.innerHTML = `
      ${isFav ? `<div class="hero-favorite-badge">${ICONS.star}<span>Lieblingsmarke</span></div>` : ""}
      <div class="hero-brand">${escapeHtml(deal.beerBrand)}</div>
      <div class="hero-price">${escapeHtml(deal.formattedPrice)}</div>
      ${deal.unitDetails ? `<div class="hero-unit">${escapeHtml(deal.unitDetails)}</div>` : ""}`;
  } else if (state.isLoading) {
    const loadingText = state.favoriteBrand
      ? `Suche Angebote für ${state.favoriteBrand}…`
      : "Suche billigsten Bierpreis…";
    hero.innerHTML = `
      <div class="hero-loading">
        <span class="spinner" role="progressbar" aria-label="Angebote werden geladen"></span>
        <span class="hero-loading-text">${escapeHtml(loadingText)}</span>
      </div>`;
  } else if (state.errorMessage) {
    hero.innerHTML = `
      <p class="hero-error">${escapeHtml(state.errorMessage)}</p>
      <button type="button" class="retry-button" data-action="retry">
        ${ICONS.refresh}<span>Erneut suchen</span>
      </button>`;
  } else if (state.favoriteBrand && state.deals.length > 0) {
    hero.innerHTML = `
      <p class="hero-error">Kein aktuelles Angebot für ${escapeHtml(state.favoriteBrand)} gefunden.</p>
      <button type="button" class="retry-button" data-action="clear-brand">
        ${ICONS.close}<span>Alle Marken anzeigen</span>
      </button>`;
  } else {
    hero.innerHTML = "";
  }
}

function dealCardHtml(deal, heroDeal, heroIsFavorite) {
  const distance = formatDistance(deal.distanceMeters);
  const isFav = Boolean(state.favoriteBrand) && dealMatchesBrand(deal, state.favoriteBrand);
  const isCheaper = heroIsFavorite && isCheaperThan(deal, heroDeal, state.sortMode);
  const labelParts = [
    `${deal.beerBrand}${isFav ? " (Lieblingsmarke)" : ""}`,
    `${deal.formattedPrice}${isCheaper ? " (günstiger als Lieblingsmarke)" : ""}`,
    `bei ${deal.storeName}. Route in Google Maps öffnen`
  ];
  return `
    <button type="button" class="deal-card" data-deal-id="${escapeHtml(deal.id)}"
      aria-label="${escapeHtml(labelParts.join(", "))}">
      <span class="card-brand-row">
        <span class="card-brand">${escapeHtml(deal.beerBrand)}</span>
        ${isFav ? `<span class="card-fav-star" aria-hidden="true">${ICONS.star}</span>` : ""}
      </span>
      <span class="card-price-row">
        <span class="card-price">${escapeHtml(deal.formattedPrice)}</span>
        ${isCheaper ? '<span class="card-cheaper-badge">Günstiger</span>' : ""}
      </span>
      <span class="card-meta">
        <span class="card-icon card-icon-store">${ICONS.store}</span>
        <span class="card-store">${escapeHtml(deal.storeName)}</span>
        <span class="card-icon card-icon-directions">${ICONS.directions}</span>
        ${distance ? `<span class="card-distance">${escapeHtml(distance)}</span>` : ""}
      </span>
    </button>`;
}

function renderDeals() {
  const dealsCol = document.getElementById("deals-col");
  const list = document.getElementById("deals-list");
  if (!dealsCol || !list) return;
  const visible = visibleDeals();
  const heroDeal = visible[0];
  const heroIsFavorite = Boolean(state.favoriteBrand) && heroDeal != null && dealMatchesBrand(heroDeal, state.favoriteBrand);
  const others = visible.slice(1, 25);
  dealsCol.classList.toggle("has-others", others.length > 0);
  list.innerHTML = others.map((deal) => dealCardHtml(deal, heroDeal, heroIsFavorite)).join("");
}

function renderControls() {
  document.querySelectorAll(".sort-pill").forEach((button) => {
    const selected = button.dataset.sort === state.sortMode;
    button.setAttribute("aria-pressed", String(selected));
  });
  const brandButton = document.getElementById("brand-button");
  if (brandButton) {
    const hasFavorite = Boolean(state.favoriteBrand);
    const label = hasFavorite ? state.favoriteBrand : "Marke";
    brandButton.classList.toggle("is-active", hasFavorite);
    brandButton.setAttribute(
      "aria-label",
      hasFavorite
        ? `Lieblingsmarke: ${state.favoriteBrand}. Marke ändern`
        : "Lieblingsmarke wählen"
    );
    brandButton.innerHTML = `${hasFavorite ? ICONS.star : ICONS.starOutline}<span class="brand-button-label">${escapeHtml(label)}</span>`;
  }
  const locationButton = document.getElementById("location-button");
  if (locationButton) {
    const preset = findLocationPreset(state.selectedLocationId);
    const isTest = preset.id !== DEFAULT_LOCATION_PRESET_ID;
    const label = isTest ? `${preset.country} · ${preset.label}` : "Standort";
    locationButton.classList.toggle("is-active", isTest);
    locationButton.setAttribute(
      "aria-label",
      isTest
        ? `Test-Standort: ${preset.label} (${preset.country}). Standort ändern`
        : `Aktueller Standort (${state.cityName}). Standort oder Test-Ort wählen`
    );
    locationButton.innerHTML = `${isTest ? ICONS.pin : ICONS.gps}<span class="location-button-label">${escapeHtml(label)}</span>`;
  }
  const refreshButton = document.getElementById("refresh-button");
  if (!refreshButton) return;
  refreshButton.disabled = state.isLoading;
  refreshButton.setAttribute("aria-busy", String(state.isLoading));
  refreshButton.innerHTML = state.isLoading
    ? '<span class="spinner spinner-small" aria-hidden="true"></span>'
    : ICONS.refresh;
}

function brandChipHtml({ name, count = 0, selected = false, isAll = false }) {
  const value = isAll ? "" : name;
  return `
    <button type="button" class="brand-chip${selected ? " is-selected" : ""}"
      data-brand="${escapeHtml(value)}" aria-pressed="${String(selected)}">
      ${selected ? ICONS.star : ""}
      <span class="brand-chip-name">${escapeHtml(isAll ? "Alle Marken" : name)}</span>
      ${!isAll && count > 0 ? `<span class="brand-chip-count">${count}</span>` : ""}
    </button>`;
}

function renderBrandDialog() {
  const body = document.getElementById("brand-dialog-body");
  const input = document.getElementById("brand-search-input");
  const submit = document.getElementById("brand-search-submit");
  const closeButton = document.getElementById("brand-dialog-close");
  if (closeButton && !closeButton.innerHTML) closeButton.innerHTML = ICONS.close;
  if (!body) return;

  const query = String(input?.value ?? "").trim();
  const normalizedQuery = normalizeBrandQuery(query);
  if (submit) submit.disabled = !query;

  const brands = collectAvailableBrands(state.deals, suggestedBrandsForCountry(state.country));
  const favKey = normalizeBrandQuery(state.favoriteBrand);
  if (favKey && !brands.some((entry) => entry.key === favKey)) {
    brands.unshift({ name: state.favoriteBrand, key: favKey, count: 0 });
  }

  const filtered = normalizedQuery
    ? brands.filter((entry) => entry.key.includes(normalizedQuery))
    : brands;

  const activeOffers = filtered
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"));
  const otherBrands = filtered.filter((entry) => entry.count === 0);

  const sections = [];

  if (!normalizedQuery) {
    sections.push(`
      <section>
        <div class="brand-chips">
          ${brandChipHtml({ name: "Alle Marken", selected: !favKey, isAll: true })}
        </div>
      </section>`);
  }

  if (activeOffers.length > 0) {
    sections.push(`
      <section>
        <h3 class="brand-section-title">Aktuell im Angebot</h3>
        <div class="brand-chips">
          ${activeOffers
            .map((entry) =>
              brandChipHtml({
                name: entry.name,
                count: entry.count,
                selected: entry.key === favKey
              })
            )
            .join("")}
        </div>
      </section>`);
  }

  if (otherBrands.length > 0) {
    sections.push(`
      <section>
        <h3 class="brand-section-title">${activeOffers.length > 0 ? "Weitere Biermarken" : "Biermarken"}</h3>
        <div class="brand-chips">
          ${otherBrands
            .map((entry) =>
              brandChipHtml({
                name: entry.name,
                count: entry.count,
                selected: entry.key === favKey
              })
            )
            .join("")}
        </div>
      </section>`);
  }

  if (normalizedQuery && !filtered.some((entry) => entry.key === normalizedQuery)) {
    sections.push(`
      <section>
        <h3 class="brand-section-title">Eigene Suche</h3>
        <div class="brand-chips">
          ${brandChipHtml({
            name: query,
            count: 0,
            selected: normalizedQuery === favKey
          })}
        </div>
        ${filtered.length === 0 ? '<p class="brand-empty">Kein Vorschlag gefunden – wähle deine Eingabe direkt als Favorit.</p>' : ""}
      </section>`);
  }

  body.innerHTML = sections.join("");
}

function openBrandDialog() {
  const dialog = document.getElementById("brand-dialog");
  const button = document.getElementById("brand-button");
  const input = document.getElementById("brand-search-input");
  if (!dialog) return;
  if (input) input.value = "";
  renderBrandDialog();
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
  button?.setAttribute("aria-expanded", "true");
}

function closeBrandDialog() {
  const dialog = document.getElementById("brand-dialog");
  const button = document.getElementById("brand-button");
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
  button?.setAttribute("aria-expanded", "false");
}

function locationChipHtml(preset, selected) {
  return `
    <button type="button" class="brand-chip location-chip${selected ? " is-selected" : ""}"
      data-location-id="${escapeHtml(preset.id)}" aria-pressed="${String(selected)}">
      ${ICONS.pin}
      <span class="brand-chip-name">${escapeHtml(preset.label)}</span>
      ${preset.postalCode ? `<span class="brand-chip-count">${escapeHtml(preset.postalCode)}</span>` : ""}
    </button>`;
}

function renderLocationDialog() {
  const body = document.getElementById("location-dialog-body");
  const closeButton = document.getElementById("location-dialog-close");
  if (closeButton && !closeButton.innerHTML) closeButton.innerHTML = ICONS.close;
  if (!body) return;

  const isAuto = state.selectedLocationId === DEFAULT_LOCATION_PRESET_ID;
  const atPresets = LOCATION_PRESETS.filter((entry) => entry.country === "AT");
  const dePresets = LOCATION_PRESETS.filter((entry) => entry.country === "DE");

  body.innerHTML = `
    <section>
      <h3 class="brand-section-title">Standard</h3>
      <button type="button" class="location-option-auto${isAuto ? " is-selected" : ""}"
        data-location-id="${DEFAULT_LOCATION_PRESET_ID}" aria-pressed="${String(isAuto)}">
        <span class="location-option-icon">${ICONS.gps}</span>
        <span class="location-option-text">
          <span class="location-option-title">Aktueller Standort</span>
          <span class="location-option-sub">GPS · Automatisch erkennen</span>
        </span>
        <span class="location-option-badge">Standard</span>
      </button>
    </section>
    <section>
      <h3 class="brand-section-title">Test-Standorte Österreich (AT)</h3>
      <div class="brand-chips">
        ${atPresets.map((preset) => locationChipHtml(preset, state.selectedLocationId === preset.id)).join("")}
      </div>
    </section>
    <section>
      <h3 class="brand-section-title">Test-Standorte Deutschland (DE)</h3>
      <div class="brand-chips">
        ${dePresets.map((preset) => locationChipHtml(preset, state.selectedLocationId === preset.id)).join("")}
      </div>
    </section>`;
}

function openLocationDialog() {
  const dialog = document.getElementById("location-dialog");
  const button = document.getElementById("location-button");
  if (!dialog) return;
  renderLocationDialog();
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
  button?.setAttribute("aria-expanded", "true");
}

function closeLocationDialog() {
  const dialog = document.getElementById("location-dialog");
  const button = document.getElementById("location-button");
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
  button?.setAttribute("aria-expanded", "false");
}

function selectLocationPreset(presetId) {
  const preset = findLocationPreset(presetId);
  closeLocationDialog();
  if (state.selectedLocationId === preset.id && !state.errorMessage && state.deals.length > 0) {
    return;
  }
  state.selectedLocationId = preset.id;
  state.deals = [];
  if (preset.id !== DEFAULT_LOCATION_PRESET_ID) {
    state.cityName = preset.city;
    state.postalCode = preset.postalCode;
    state.country = preset.country;
    announce(`Test-Standort ${preset.label} (${preset.country}) gewählt.`);
  } else {
    announce("Aktueller Standort (GPS) gewählt.");
  }
  render();
  refresh({ force: true });
}

function render() {
  renderHeader();
  renderStaleNotice();
  renderHero();
  renderDeals();
  renderControls();
}

// MARK: - Actions

async function refresh({ force = false } = {}) {
  if (state.isLoading && !force) return;
  const requestId = ++activeRefreshId;
  const presetId = state.selectedLocationId;
  state.isLoading = true;
  state.errorMessage = null;
  state.staleNotice = null;
  render();

  // Offline: skip the network round trips (which would otherwise wait for
  // several Nominatim fallback queries) and show the cached result at once.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    state.isLoading = false;
    const cached = presetId === DEFAULT_LOCATION_PRESET_ID ? loadCache() : null;
    if (cached) {
      const time = applyCachedDeals(cached);
      render();
      announce(`Offline. Zuletzt geladene Angebote von ${time} werden angezeigt.`);
    } else {
      state.errorMessage = "Du bist offline. Bitte Verbindung prüfen und erneut versuchen.";
      render();
      announce(state.errorMessage);
    }
    return;
  }

  announce("Suche aktuelle Bier-Angebote…");

  try {
    const resolved = await resolveLocation({ presetId });
    if (requestId !== activeRefreshId) return;
    state.cityName = resolved.city;
    state.postalCode = resolved.postalCode;
    state.country = resolved.country;
    state.isUsingFallbackLocation = resolved.usedFallback;

    // Start the Overpass store lookup and the offer search in parallel.
    // If Overpass does not answer, fall back to Nominatim place search
    // for the chains that actually have offers right now.
    const overpassPromise = findNearbyStoresViaOverpass(
      resolved.latitude,
      resolved.longitude,
      resolved.city
    ).catch(() => []);
    const offers = await fetchLiveOffers({
      city: resolved.city,
      postalCode: resolved.postalCode,
      favoriteBrand: state.favoriteBrand,
      country: resolved.country,
      latitude: resolved.latitude,
      longitude: resolved.longitude
    });
    if (requestId !== activeRefreshId) return;
    let stores = await overpassPromise;
    if (requestId !== activeRefreshId) return;
    if (stores.length === 0) {
      const chainHints = [...new Set(offers.map((offer) => offer.chain).filter(Boolean))];
      stores = await findNearbyStoresViaNominatim(
        resolved.latitude,
        resolved.longitude,
        resolved.city,
        fetch,
        { chainHints }
      );
      if (requestId !== activeRefreshId) return;
    }

    const matched = matchOffers(offers, stores, state.sortMode, resolved.city, state.favoriteBrand);
    if (matched.length === 0) throw new NoOffersFoundError(resolved.country);

    state.deals = matched;
    state.isLoading = false;
    state.errorMessage = null;
    state.staleNotice = null;
    state.lastUpdated = Date.now();
    if (presetId === DEFAULT_LOCATION_PRESET_ID) {
      saveCache();
    }
    render();
    const visible = visibleDeals();
    if (visible[0]) {
      announce(
        `Günstigstes Angebot: ${visible[0].beerBrand} für ${visible[0].formattedPrice} bei ${visible[0].storeName}.`
      );
    } else if (state.favoriteBrand) {
      announce(`Kein aktuelles Angebot für ${state.favoriteBrand} gefunden.`);
    }
  } catch (error) {
    if (requestId !== activeRefreshId) return;
    state.isLoading = false;
    const cached = presetId === DEFAULT_LOCATION_PRESET_ID ? loadCache() : null;
    if (cached) {
      // Network / API failure: show last successfully loaded deals.
      const time = applyCachedDeals(cached);
      render();
      announce(`Offline. Zuletzt geladene Angebote von ${time} werden angezeigt.`);
    } else if (state.deals.length > 0) {
      state.staleNotice = "Aktualisierung fehlgeschlagen – zuletzt geladene Angebote werden angezeigt.";
      state.errorMessage = null;
      render();
    } else {
      state.errorMessage =
        error instanceof NoOffersFoundError
          ? error.message
          : "Angebote konnten nicht geladen werden. Bitte Verbindung prüfen und erneut versuchen.";
      render();
      announce(state.errorMessage);
    }
  }
}

function switchSortMode(mode) {
  if (mode !== "unit" && mode !== "liter") return;
  if (state.sortMode === mode) return;
  state.sortMode = mode;
  if (state.deals.length === 0) {
    render();
    refresh();
    return;
  }
  state.deals = sortDeals(state.deals, mode, state.favoriteBrand);
  saveCache();
  render();
}

function selectFavoriteBrand(rawBrand) {
  const trimmed = String(rawBrand ?? "").trim();
  const normalized = normalizeBrandQuery(trimmed);
  const canonical = trimmed
    ? collectAvailableBrands(state.deals, suggestedBrandsForCountry(state.country)).find(
        (entry) => entry.key === normalized
      )?.name ?? trimmed
    : "";

  const changed = normalizeBrandQuery(state.favoriteBrand) !== normalizeBrandQuery(canonical);
  state.favoriteBrand = canonical;
  saveFavoriteBrand(canonical);
  closeBrandDialog();

  if (state.deals.length > 0) {
    state.deals = sortDeals(state.deals, state.sortMode, state.favoriteBrand);
  }
  render();

  if (canonical) {
    announce(`Marke ${canonical} gewählt. Es werden nur Angebote dieser Marke angezeigt.`);
    // Trigger a live refresh when online so the chosen brand is queried directly.
    const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    if (changed && isOnline) {
      refresh({ force: true });
    }
  } else {
    announce("Markenfilter entfernt. Angebote aller Marken werden angezeigt.");
  }
}

// MARK: - Events & startup

function bindEvents() {
  document.getElementById("store-header")?.addEventListener("click", (event) => {
    const heroDeal = visibleDeals()[0];
    if (event.target.closest(".store-button") && heroDeal) {
      openDirections(heroDeal);
    }
  });

  document.getElementById("hero")?.addEventListener("click", (event) => {
    if (event.target.closest('[data-action="retry"]')) refresh();
    else if (event.target.closest('[data-action="clear-brand"]')) selectFavoriteBrand("");
  });

  document.getElementById("deals-list")?.addEventListener("click", (event) => {
    const card = event.target.closest(".deal-card");
    if (!card) return;
    const deal = visibleDeals().find((entry) => entry.id === card.dataset.dealId);
    if (deal) openDirections(deal);
  });

  document.querySelectorAll(".sort-pill").forEach((button) => {
    button.addEventListener("click", () => switchSortMode(button.dataset.sort));
  });

  document.getElementById("brand-button")?.addEventListener("click", () => openBrandDialog());
  document.getElementById("brand-dialog-close")?.addEventListener("click", () => closeBrandDialog());

  const brandDialog = document.getElementById("brand-dialog");
  brandDialog?.addEventListener("click", (event) => {
    if (event.target === brandDialog) closeBrandDialog();
  });
  brandDialog?.addEventListener("close", () => {
    document.getElementById("brand-button")?.setAttribute("aria-expanded", "false");
  });

  document.getElementById("brand-search-input")?.addEventListener("input", () => renderBrandDialog());
  document.getElementById("brand-search-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = document.getElementById("brand-search-input")?.value ?? "";
    if (value.trim()) selectFavoriteBrand(value);
  });

  document.getElementById("brand-dialog-body")?.addEventListener("click", (event) => {
    const chip = event.target.closest(".brand-chip");
    if (!chip) return;
    selectFavoriteBrand(chip.dataset.brand ?? "");
  });

  document.getElementById("location-button")?.addEventListener("click", () => openLocationDialog());
  document.getElementById("location-dialog-close")?.addEventListener("click", () => closeLocationDialog());

  const locationDialog = document.getElementById("location-dialog");
  locationDialog?.addEventListener("click", (event) => {
    if (event.target === locationDialog) closeLocationDialog();
  });
  locationDialog?.addEventListener("close", () => {
    document.getElementById("location-button")?.setAttribute("aria-expanded", "false");
  });

  document.getElementById("location-dialog-body")?.addEventListener("click", (event) => {
    const option = event.target.closest("[data-location-id]");
    if (!option) return;
    selectLocationPreset(option.dataset.locationId ?? DEFAULT_LOCATION_PRESET_ID);
  });

  document.getElementById("refresh-button")?.addEventListener("click", () => refresh());

  window.addEventListener("online", () => {
    if (state.staleNotice && !state.isLoading) refresh();
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {
      // Service worker is an enhancement (offline shell); the app works without it.
    });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

function init() {
  state.favoriteBrand = loadFavoriteBrand();
  const canvas = document.getElementById("beer-bg");
  if (canvas) initBeerBackground(canvas);
  bindEvents();
  registerServiceWorker();
  renderControls();
  refresh();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
