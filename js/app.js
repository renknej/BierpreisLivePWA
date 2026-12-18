/**
 * BierpreisLive PWA — UI controller.
 */

import {
  fetchLiveOffers,
  formatDistance,
  matchOffers,
  NoOffersFoundError,
  sortDeals
} from "./beer-service.js";
import {
  DEFAULT_CITY,
  DEFAULT_POSTAL_CODE,
  findNearbyStoresViaNominatim,
  findNearbyStoresViaOverpass,
  resolveLocation
} from "./location-service.js";
import { initBeerBackground } from "./background.js";

const CACHE_KEY = "bierpreislive.cache.v1";

const ICONS = {
  store:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M20 4H4v2h16V4zm1 10v-2l-1-5H4l-1 5v2h1v6h10v-6h4v6h2v-6h1zm-9 4H6v-4h6v4z"/></svg>',
  directions:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M21.71 11.29l-9-9c-.39-.39-1.02-.39-1.41 0l-9 9c-.39.39-.39 1.02 0 1.41l9 9c.39.39 1.02.39 1.41 0l9-9c.39-.38.39-1.02 0-1.41zM14 14.5V12h-4v3H8v-4c0-.55.45-1 1-1h5V7.5l3.5 3.5-3.5 3.5z"/></svg>',
  refresh:
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>'
};

const state = {
  deals: [],
  isLoading: false,
  errorMessage: null,
  cityName: DEFAULT_CITY,
  postalCode: DEFAULT_POSTAL_CODE,
  isUsingFallbackLocation: false,
  sortMode: "unit",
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

function announce(message) {
  const region = document.getElementById("sr-status");
  if (region) region.textContent = message;
}

/** Applies the last successfully cached result and marks it as stale. */
function applyCachedDeals(cached) {
  state.deals = sortDeals(cached.deals, state.sortMode);
  state.cityName = cached.location?.cityName ?? state.cityName;
  state.postalCode = cached.location?.postalCode ?? state.postalCode;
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

function renderHeader() {
  const header = document.getElementById("store-header");
  if (!header) return;
  const deal = state.deals[0];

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
    header.innerHTML = `
      <div class="store-placeholder">
        <div class="store-placeholder-title is-loading">Umliegende Geschäfte…</div>
        <div class="store-placeholder-subtitle">${escapeHtml(state.cityName)}</div>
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
  const deal = state.deals[0];

  if (deal) {
    hero.innerHTML = `
      <div class="hero-brand">${escapeHtml(deal.beerBrand)}</div>
      <div class="hero-price">${escapeHtml(deal.formattedPrice)}</div>
      ${deal.unitDetails ? `<div class="hero-unit">${escapeHtml(deal.unitDetails)}</div>` : ""}`;
  } else if (state.isLoading) {
    hero.innerHTML = `
      <div class="hero-loading">
        <span class="spinner" role="progressbar" aria-label="Angebote werden geladen"></span>
        <span class="hero-loading-text">Suche billigsten Bierpreis…</span>
      </div>`;
  } else if (state.errorMessage) {
    hero.innerHTML = `
      <p class="hero-error">${escapeHtml(state.errorMessage)}</p>
      <button type="button" class="retry-button" data-action="retry">
        ${ICONS.refresh}<span>Erneut suchen</span>
      </button>`;
  } else {
    hero.innerHTML = "";
  }
}

function dealCardHtml(deal) {
  const distance = formatDistance(deal.distanceMeters);
  return `
    <button type="button" class="deal-card" data-deal-id="${escapeHtml(deal.id)}"
      aria-label="${escapeHtml(`${deal.beerBrand}, ${deal.formattedPrice} bei ${deal.storeName}. Route in Google Maps öffnen`)}">
      <span class="card-brand">${escapeHtml(deal.beerBrand)}</span>
      <span class="card-price">${escapeHtml(deal.formattedPrice)}</span>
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
  const others = state.deals.slice(1, 25);
  dealsCol.classList.toggle("has-others", others.length > 0);
  list.innerHTML = others.map(dealCardHtml).join("");
}

function renderControls() {
  document.querySelectorAll(".sort-pill").forEach((button) => {
    const selected = button.dataset.sort === state.sortMode;
    button.setAttribute("aria-pressed", String(selected));
  });
  const refreshButton = document.getElementById("refresh-button");
  if (!refreshButton) return;
  refreshButton.disabled = state.isLoading;
  refreshButton.setAttribute("aria-busy", String(state.isLoading));
  refreshButton.innerHTML = state.isLoading
    ? '<span class="spinner spinner-small" aria-hidden="true"></span>'
    : ICONS.refresh;
}

function render() {
  renderHeader();
  renderStaleNotice();
  renderHero();
  renderDeals();
  renderControls();
}

// MARK: - Actions

async function refresh() {
  if (state.isLoading) return;
  state.isLoading = true;
  state.errorMessage = null;
  state.staleNotice = null;
  render();

  // Offline: skip the network round trips (which would otherwise wait for
  // several Nominatim fallback queries) and show the cached result at once.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    state.isLoading = false;
    const cached = loadCache();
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
    const resolved = await resolveLocation();
    state.cityName = resolved.city;
    state.postalCode = resolved.postalCode;
    state.isUsingFallbackLocation = resolved.usedFallback;

    // Start the Overpass store lookup and the marktguru offer search in
    // parallel. If Overpass does not answer, fall back to Nominatim place
    // search for the chains that actually have offers right now.
    const overpassPromise = findNearbyStoresViaOverpass(
      resolved.latitude,
      resolved.longitude,
      resolved.city
    ).catch(() => []);
    const offers = await fetchLiveOffers({ city: resolved.city, postalCode: resolved.postalCode });
    let stores = await overpassPromise;
    if (stores.length === 0) {
      const chainHints = [...new Set(offers.map((offer) => offer.chain).filter(Boolean))];
      stores = await findNearbyStoresViaNominatim(
        resolved.latitude,
        resolved.longitude,
        resolved.city,
        fetch,
        { chainHints }
      );
    }

    const matched = matchOffers(offers, stores, state.sortMode, resolved.city);
    if (matched.length === 0) throw new NoOffersFoundError();

    state.deals = matched;
    state.isLoading = false;
    state.errorMessage = null;
    state.staleNotice = null;
    state.lastUpdated = Date.now();
    saveCache();
    render();
    announce(
      `Günstigstes Angebot: ${matched[0].beerBrand} für ${matched[0].formattedPrice} bei ${matched[0].storeName}.`
    );
  } catch (error) {
    state.isLoading = false;
    const cached = loadCache();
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
  state.deals = sortDeals(state.deals, mode);
  saveCache();
  render();
}

// MARK: - Events & startup

function bindEvents() {
  document.getElementById("store-header")?.addEventListener("click", (event) => {
    if (event.target.closest(".store-button") && state.deals[0]) {
      openDirections(state.deals[0]);
    }
  });

  document.getElementById("hero")?.addEventListener("click", (event) => {
    if (event.target.closest('[data-action="retry"]')) refresh();
  });

  document.getElementById("deals-list")?.addEventListener("click", (event) => {
    const card = event.target.closest(".deal-card");
    if (!card) return;
    const deal = state.deals.find((entry) => entry.id === card.dataset.dealId);
    if (deal) openDirections(deal);
  });

  document.querySelectorAll(".sort-pill").forEach((button) => {
    button.addEventListener("click", () => switchSortMode(button.dataset.sort));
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
  const canvas = document.getElementById("beer-bg");
  if (canvas) initBeerBackground(canvas);
  bindEvents();
  registerServiceWorker();
  refresh();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
