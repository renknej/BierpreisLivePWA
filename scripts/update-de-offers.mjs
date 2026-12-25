#!/usr/bin/env node
/**
 * Fetches current German beer offers from kaufDA / MeinProspekt (Bonial)
 * across 16 regional hubs and writes a compact static snapshot to
 * `data/de-offers.json` for static hosting (e.g. GitHub Pages).
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DE_KAUFDA_SEARCH_TERMS,
  GERMAN_OFFER_HUBS,
  normalizeBrandQuery,
  offerDisplayName,
  parseKaufdaSearchJSON
} from "../js/beer-service.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUTPUT_PATH = resolve(ROOT, "data/de-offers.json");
const ENDPOINTS = [
  "https://www.kaufda.de/api/search",
  "https://www.meinprospekt.de/api/search"
];
const REQUEST_TIMEOUT_MS = 12000;
const CONCURRENCY = 4;

async function fetchHubTerm(hub, term) {
  const params = new URLSearchParams({
    query: term,
    lat: String(hub.lat),
    lng: String(hub.lon),
    offset: "0",
    limit: "100"
  });
  for (const endpoint of ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${endpoint}?${params.toString()}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "BierpreisLive/1.0 (Web)"
        },
        signal: controller.signal
      });
      if (!response.ok) continue;
      const body = await response.json();
      if (!body || !body.searchResults) continue;
      return parseKaufdaSearchJSON(body).offers;
    } catch {
      // Try mirror endpoint.
    } finally {
      clearTimeout(timer);
    }
  }
  return [];
}

async function runPool(tasks, concurrency) {
  const results = new Array(tasks.length);
  let cursor = 0;
  async function worker() {
    while (cursor < tasks.length) {
      const index = cursor++;
      results[index] = await tasks[index]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

async function main() {
  const tasks = [];
  for (let hubIndex = 0; hubIndex < GERMAN_OFFER_HUBS.length; hubIndex += 1) {
    const hub = GERMAN_OFFER_HUBS[hubIndex];
    for (const term of DE_KAUFDA_SEARCH_TERMS) {
      tasks.push(async () => ({ hubIndex, offers: await fetchHubTerm(hub, term) }));
    }
  }

  const batches = await runPool(tasks, CONCURRENCY);
  const byKey = new Map();
  const offers = [];

  for (const { hubIndex, offers: hubOffers } of batches) {
    for (const offer of hubOffers) {
      const retailerKey = offer.chain ?? offer.publisherName.toLowerCase().trim();
      const nameKey = normalizeBrandQuery(offerDisplayName(offer)).replace(/[’‘`']/g, "");
      const key = [retailerKey, nameKey, offer.price.toFixed(2)].join("|");
      const existing = byKey.get(key);
      if (!existing) {
        const entry = { ...offer, hubs: [hubIndex] };
        byKey.set(key, entry);
        offers.push(entry);
      } else {
        if (!existing.hubs.includes(hubIndex)) existing.hubs.push(hubIndex);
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
  }

  for (const entry of offers) {
    entry.hubs.sort((a, b) => a - b);
  }
  offers.sort((a, b) => a.price - b.price || a.id.localeCompare(b.id));

  if (offers.length < 20) {
    throw new Error(`Zu wenige deutsche Angebote gefunden (${offers.length}); bestehender Snapshot bleibt unverändert.`);
  }

  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    hubs: GERMAN_OFFER_HUBS.map(({ name, lat, lon }) => ({ name, lat, lon })),
    offers
  };

  const json = `${JSON.stringify(payload)}\n`;
  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, json, "utf8");

  const chains = new Set(offers.map((entry) => entry.chain || entry.publisherName));
  console.log(
    `data/de-offers.json aktualisiert: ${offers.length} Angebote, ${chains.size} Händler, ${(Buffer.byteLength(json) / 1024).toFixed(1)} KB`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
