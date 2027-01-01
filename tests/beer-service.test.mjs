import test from "node:test";
import assert from "node:assert/strict";

import {
  buildKaufdaSearchTerms,
  buildSearchTerms,
  classifyChain,
  collectAvailableBrands,
  dealMatchesBrand,
  estimatePricePerLiter,
  extractWebConfig,
  fallbackAddress,
  fallbackPostalCode,
  fetchLiveOffers,
  filterDealsByBrand,
  formatDistance,
  formatEuro,
  formatPricePerLiter,
  getMarktguruCredentials,
  isCheaperThan,
  matchOffers,
  normalizeBrandQuery,
  offerDisplayName,
  parseKaufdaSearchJSON,
  parseMarktguruSearchJSON,
  parseNumericPrice,
  parsePricePerLiter,
  resetCredentialCache,
  resetKaufdaProxyCache,
  resolvedPostalCode,
  selectStaticKaufdaOffers,
  sortDeals,
  SUGGESTED_BEER_BRANDS,
  SUGGESTED_BEER_BRANDS_DE,
  suggestedBrandsForCountry
} from "../js/beer-service.js";

const VALID_UNTIL = "2099-12-24T22:59:59.000Z";

function offer(overrides = {}) {
  return {
    id: "test-offer",
    brand: "Stiegl",
    title: "Goldbräu",
    publisherName: "BILLA",
    chain: "BILLA",
    price: 13.8,
    formattedPrice: "13,80 €",
    pricePerLiter: 1.38,
    unitDetails: "20 x 0,5 l · 1,38 €/l",
    validUntil: VALID_UNTIL,
    isPureBeer: true,
    ...overrides
  };
}

test("parsePricePerLiter handles common formats", () => {
  assert.equal(parsePricePerLiter("(1 l = 1.00)"), 1.0);
  assert.equal(parsePricePerLiter("(0.90 / l)"), 0.9);
  assert.equal(parsePricePerLiter("(1.- / l)"), 1.0);
  assert.equal(parsePricePerLiter("1 Liter = 1.54"), 1.54);
  assert.equal(parsePricePerLiter("1l=3.18"), 3.18);
  assert.equal(parsePricePerLiter("(1 Liter = 2,02 €)"), 2.02);
  assert.equal(parsePricePerLiter("1,58 € / 1,0 l"), 1.58);
  assert.equal(parsePricePerLiter("je Fl=1.13"), null);
  assert.equal(parsePricePerLiter("(1 kg = 9.16 - 12.73)"), null);
  assert.equal(parsePricePerLiter("EUR 14,75 / 1,0 kg"), null);
  assert.equal(parsePricePerLiter("1.19 / Fl"), null);
  assert.equal(parsePricePerLiter(""), null);
  assert.equal(parsePricePerLiter("kein Preis"), null);
});

test("estimatePricePerLiter derives liter price from description", () => {
  assert.ok(
    Math.abs(estimatePricePerLiter(8.49, "20 x 0,5-l-Fl.-Kasten zzgl. 3.10 Pfand") - 0.849) < 0.001
  );
  assert.ok(Math.abs(estimatePricePerLiter(0.55, "0,5-l-Dose zzgl. 0.25 Pfand") - 1.1) < 0.001);
  assert.equal(estimatePricePerLiter(2.0, "Bier ohne Mengenangabe"), null);
});

test("parseNumericPrice handles numbers, strings and invalid values", () => {
  assert.equal(parseNumericPrice(13.8), 13.8);
  assert.equal(parseNumericPrice("1,99 €"), 1.99);
  assert.equal(parseNumericPrice(" 2.50 "), 2.5);
  assert.equal(parseNumericPrice(null), null);
  assert.equal(parseNumericPrice("keine Zahl"), null);
});

test("Austrian chain classification", () => {
  assert.equal(classifyChain("BILLA"), "BILLA");
  assert.equal(classifyChain("BILLA PLUS"), "BILLA_PLUS");
  assert.equal(classifyChain("BILLA-PLUS"), "BILLA_PLUS");
  assert.equal(classifyChain("Merkur"), "BILLA_PLUS");
  assert.equal(classifyChain("SPAR"), "SPAR");
  assert.equal(classifyChain("EUROSPAR"), "EUROSPAR");
  assert.equal(classifyChain("INTERSPAR"), "INTERSPAR");
  assert.equal(classifyChain("Spar Gourmet"), "SPAR_GOURMET");
  assert.equal(classifyChain("SPAR-Gourmet"), "SPAR_GOURMET");
  assert.equal(classifyChain("HOFER"), "HOFER");
  assert.equal(classifyChain("Lidl"), "LIDL");
  assert.equal(classifyChain("PENNY"), "PENNY");
  assert.equal(classifyChain("Unimarkt"), "UNIMARKT");
  assert.equal(classifyChain("ADEG Nahversorger"), "ADEG");
  assert.equal(classifyChain("ADEG Aktiv"), "ADEG");
  assert.equal(classifyChain("Nah & Frisch"), "NAH_UND_FRISCH");
  assert.equal(classifyChain("Denns Biomarkt"), "DENNLS");
  assert.equal(classifyChain("METRO"), "METRO");
  assert.equal(classifyChain("Transgourmet"), "TRANSGOURMET");
  assert.equal(classifyChain("DM Drogerie Markt"), "DM");
  assert.equal(classifyChain("dm"), "DM");
  assert.equal(classifyChain("Müller Drogerie"), "MUELLER");
  assert.equal(classifyChain("Billa Möbel"), null);
  assert.equal(classifyChain("Metzgerei Müller"), null);
  assert.equal(classifyChain("Bäckerei Hoffmann"), null);
  assert.equal(classifyChain("METRONOM"), null);
  assert.equal(classifyChain(""), null);
});

test("offerDisplayName combines brand and title without duplicates", () => {
  assert.equal(offerDisplayName({ brand: "Gösser", title: "Märzen" }), "Gösser Märzen");
  assert.equal(offerDisplayName({ brand: "Gösser", title: "Gösser Märzen" }), "Gösser Märzen");
  assert.equal(offerDisplayName({ brand: "Gösser", title: "Gösser" }), "Gösser");
  assert.equal(offerDisplayName({ brand: "", title: "Bier" }), "Bier");
  assert.equal(offerDisplayName({ brand: "Bier", title: "" }), "Bier");
});

test("formatting helpers use German number format", () => {
  assert.equal(formatEuro(13.8), "13,80 €");
  assert.equal(formatPricePerLiter(1.38), "1,38 €/l");
  assert.equal(formatPricePerLiter(null), null);
  assert.equal(formatDistance(375.4), "375 m");
  assert.equal(formatDistance(1240), "1,2 km");
  assert.equal(formatDistance(null), "");
});

test("marktguru JSON parsing filters non-beer and matches Austrian stores", () => {
  const sample = {
    totalResults: 5,
    results: [
      {
        id: 1,
        brand: { name: "XXXLutz" },
        product: { name: "LED-Deckenleuchte" },
        advertisers: [{ name: "XXXLutz" }],
        description: "",
        categories: [{ name: "Möbel und Wohnen" }],
        price: 69.99,
        referencePrice: 69.99,
        volume: 1.0,
        quantity: 1.0,
        unit: { shortName: "Stk" }
      },
      {
        id: 2,
        brand: { name: "Paulaner" },
        product: { name: "Spezi" },
        advertisers: [{ name: "BILLA" }],
        description: "20 x 0,5 l",
        categories: [{ name: "Getränke" }],
        price: 10.99,
        referencePrice: 1.1,
        volume: 0.5,
        quantity: 20.0,
        unit: { shortName: "l" }
      },
      {
        id: 3,
        brand: { name: "Gösser" },
        product: { name: "Märzen" },
        advertisers: [{ name: "BILLA" }],
        description: "20 x 0,5 l",
        categories: [{ name: "Bier" }],
        price: 13.8,
        referencePrice: 1.38,
        volume: 0.5,
        quantity: 20.0,
        isMultiProduct: false,
        unit: { shortName: "l" },
        validityDates: [{ from: "2026-12-16T23:00:00Z", to: VALID_UNTIL }]
      },
      {
        id: 4,
        brand: { name: "Schwechater" },
        product: { name: "Bier" },
        advertisers: [{ name: "HOFER" }],
        description: "0,5 Liter",
        categories: [{ name: "Bier" }],
        price: 0.49,
        referencePrice: 0.98,
        volume: 0.5,
        quantity: 1.0,
        unit: { shortName: "l" },
        validityDates: [{ from: "2026-12-16T23:00:00Z", to: VALID_UNTIL }]
      },
      {
        id: 5,
        brand: { name: "Gösser" },
        product: { name: "Märzen" },
        advertisers: [{ name: "Lidl" }],
        description: "Naturradler Zitrone od. Naturgold alkoholfrei 0,33 l",
        categories: [{ name: "Bier" }],
        price: 0.64,
        referencePrice: 1.94,
        volume: 0.33,
        quantity: 1.0,
        unit: { shortName: "l" },
        validityDates: [{ from: "2026-12-16T23:00:00Z", to: VALID_UNTIL }]
      }
    ]
  };

  const parsed = parseMarktguruSearchJSON(JSON.stringify(sample));
  assert.equal(parsed.totalResults, 5);
  const offers = parsed.offers;

  // Non-beer and Spezi are filtered out; Radler is kept but flagged non-pure.
  assert.equal(offers.length, 3);
  assert.deepEqual(offers.map((entry) => entry.id), ["3", "4", "5"]);

  const goeser = offers[0];
  assert.equal(offerDisplayName(goeser), "Gösser Märzen");
  assert.equal(goeser.publisherName, "BILLA");
  assert.equal(goeser.chain, "BILLA");
  assert.equal(goeser.formattedPrice, "13,80 €");
  assert.ok(Math.abs(goeser.pricePerLiter - 1.38) < 0.001);
  assert.equal(goeser.validUntil, VALID_UNTIL);
  assert.equal(goeser.isPureBeer, true);
  assert.equal(goeser.unitDetails, "20 x 0,5 l · 1,38 €/l");

  assert.equal(offerDisplayName(offers[1]), "Schwechater Bier");
  assert.equal(offers[1].chain, "HOFER");
  assert.ok(Math.abs(offers[1].pricePerLiter - 0.98) < 0.001);
  assert.equal(offers[2].isPureBeer, false);

  const stores = [
    { id: "billaplus1", name: "BILLA PLUS Hauptbahnhof", address: "Am Hauptbahnhof 1, 1100 Wien", latitude: 48.185, longitude: 16.376, distanceMeters: 100, chain: "BILLA_PLUS" },
    { id: "billa1", name: "BILLA Landstraße", address: "Landstraßer Hauptstraße 10, 1030 Wien", latitude: 48.206, longitude: 16.384, distanceMeters: 250, chain: "BILLA" },
    { id: "hofer1", name: "HOFER Erdberg", address: "Erdberger Lände 20, 1030 Wien", latitude: 48.196, longitude: 16.411, distanceMeters: 900, chain: "HOFER" }
  ];

  const matched = matchOffers(offers, stores, "unit", "Wien");
  assert.equal(matched.length, 2);
  assert.equal(matched[0].beerBrand, "Schwechater Bier");
  assert.equal(matched[0].storeName, "HOFER Erdberg");
  assert.equal(matched[0].storeAddress, "Erdberger Lände 20, 1030 Wien");
  assert.equal(matched[0].formattedPrice, "0,49 €");

  const goeserDeal = matched.find((deal) => deal.beerBrand === "Gösser Märzen");
  assert.equal(goeserDeal.storeName, "BILLA Landstraße");
  assert.equal(goeserDeal.distanceMeters, 250);
  assert.equal(goeserDeal.storeLatitude, 48.206);
  assert.equal(goeserDeal.storeLongitude, 16.384);

  const byLiter = matchOffers(offers, stores, "liter");
  assert.equal(byLiter[0].beerBrand, "Schwechater Bier");
  assert.equal(byLiter[0].storeName, "HOFER Erdberg");
});

test("matchOffers picks the nearest store within the same chain", () => {
  const testOffer = offer({ id: "test1" });
  const multipleStores = [
    { id: "billa1", name: "BILLA Favoriten", address: "Favoritenstraße 120, 1100 Wien", latitude: 48.17, longitude: 16.38, distanceMeters: 900, chain: "BILLA" },
    { id: "billa2", name: "BILLA Stadtmitte", address: "Kärntner Straße 10, 1010 Wien", latitude: 48.208, longitude: 16.372, distanceMeters: 300, chain: "BILLA" },
    { id: "billa3", name: "BILLA Mariahilf", address: "Mariahilfer Straße 50, 1060 Wien", latitude: 48.197, longitude: 16.35, distanceMeters: 500, chain: "BILLA" }
  ];

  const matched = matchOffers([testOffer], multipleStores, "unit");
  assert.equal(matched.length, 1);
  assert.equal(matched[0].storeName, "BILLA Stadtmitte");
  assert.equal(matched[0].storeAddress, "Kärntner Straße 10, 1010 Wien");
  assert.equal(matched[0].distanceMeters, 300);
  assert.equal(matched[0].beerBrand, "Stiegl Goldbräu");
  assert.equal(matched[0].storeLatitude, 48.208);
  assert.equal(matched[0].storeLongitude, 16.372);
  assert.equal(matched[0].id, "test1-billa2");
});

test("matchOffers falls back when no nearby store of the chain exists", () => {
  const testOffer = offer({ id: "test2", brand: "Gösser", title: "Märzen", publisherName: "HOFER", chain: "HOFER", price: 4.99, formattedPrice: "4,99 €", pricePerLiter: 1.0 });
  const stores = [
    { id: "billa1", name: "BILLA City", address: "Kärntner Straße 10, 1010 Wien", latitude: 48.208, longitude: 16.372, distanceMeters: 250, chain: "BILLA" }
  ];
  const matched = matchOffers([testOffer], stores, "unit", "Wien");
  assert.equal(matched.length, 1);
  assert.equal(matched[0].storeName, "HOFER");
  assert.equal(matched[0].storeAddress, "Filialangebot – HOFER nicht in Ihrer Nähe (Wien)");
  assert.equal(matched[0].distanceMeters, null);
  assert.equal(matched[0].storeLatitude, null);
  assert.equal(matched[0].storeLongitude, null);
});

test("fallbackAddress formats chain and city variants", () => {
  assert.equal(fallbackAddress("HOFER", "Wien"), "Filialangebot – HOFER nicht in Ihrer Nähe (Wien)");
  assert.equal(fallbackAddress("HOFER", "   "), "Filialangebot – HOFER nicht in Ihrer Nähe");
  assert.equal(fallbackAddress(null, "Wien"), "Aktuelles Prospekt-Angebot");
});

test("matchOffers keeps unknown chains with publisher name", () => {
  const testOffer = offer({ id: "test3", brand: "Lindemans", title: "Kriek", publisherName: "Metzgerei Müller", chain: null, price: 12.99, formattedPrice: "12,99 €", pricePerLiter: 2.6 });
  const stores = [
    { id: "billa1", name: "BILLA City", address: "Kärntner Straße 10, 1010 Wien", latitude: 48.208, longitude: 16.372, distanceMeters: 250, chain: "BILLA" }
  ];
  const matched = matchOffers([testOffer], stores, "unit");
  assert.equal(matched.length, 1);
  assert.equal(matched[0].storeName, "Metzgerei Müller");
  assert.equal(matched[0].storeAddress, "Aktuelles Prospekt-Angebot");
  assert.equal(matched[0].distanceMeters, null);
});

test("expired offers are dropped", () => {
  const expired = offer({ id: "old", validUntil: new Date(Date.now() - 3600_000).toISOString() });
  assert.ok(matchOffers([expired], [], "unit").length === 0);
  // Offers without an end date stay live.
  const openEnded = offer({ id: "open", validUntil: null });
  assert.equal(matchOffers([openEnded], [], "unit").length, 1);
});

test("pure beer offers are preferred, non-pure kept when alone", () => {
  const radler = offer({ id: "radler", publisherName: "Lidl", chain: "LIDL", isPureBeer: false, price: 0.6, formattedPrice: "0,60 €", pricePerLiter: 1.94 });
  const beer = offer({ id: "beer", publisherName: "HOFER", chain: "HOFER", price: 0.49, formattedPrice: "0,49 €", pricePerLiter: 0.98 });
  assert.deepEqual(matchOffers([radler, beer], [], "unit").map((entry) => entry.id), ["beer"]);
  assert.deepEqual(matchOffers([radler], [], "unit").map((entry) => entry.id), ["radler"]);
});

test("sortDeals sorts by unit price then distance, or by liter price then price", () => {
  const deals = [
    { id: "a", price: 1.0, pricePerLiter: 2.0, distanceMeters: 500 },
    { id: "b", price: 1.0, pricePerLiter: 1.5, distanceMeters: 200 },
    { id: "c", price: 0.9, pricePerLiter: null, distanceMeters: null },
    { id: "d", price: 0.9, pricePerLiter: 1.8, distanceMeters: 900 }
  ];
  // Equal prices are ordered by distance (unknown distance last).
  assert.deepEqual(sortDeals(deals, "unit").map((entry) => entry.id), ["d", "c", "b", "a"]);
  assert.deepEqual(sortDeals(deals, "liter").map((entry) => entry.id), ["b", "d", "a", "c"]);

  // Fully equal deals keep a stable order regardless of the previous sort mode.
  const tied = [
    { id: "1", beerBrand: "Zwettler Export", price: 0.66, pricePerLiter: 1.32, storeName: "METRO", distanceMeters: null },
    { id: "2", beerBrand: "Puntigamer Märzen", price: 0.66, pricePerLiter: 1.32, storeName: "METRO", distanceMeters: null },
    { id: "3", beerBrand: "Egger Bier", price: 0.66, pricePerLiter: 1.32, storeName: "METRO", distanceMeters: null }
  ];
  const byUnit = sortDeals(tied, "unit").map((entry) => entry.id);
  const viaLiter = sortDeals(sortDeals(tied, "liter"), "unit").map((entry) => entry.id);
  assert.deepEqual(viaLiter, byUnit);
  assert.deepEqual(byUnit, ["3", "2", "1"]);
});

test("non-beer bakery items sharing beer keywords are filtered out", () => {
  const sample = {
    totalResults: 1,
    results: [
      {
        id: 99,
        brand: { name: "Spar" },
        product: { name: "Weizenmehl" },
        advertisers: [{ name: "SPAR" }],
        description: "versch. Sorten, 1 kg",
        categories: [{ name: "Grundnahrungsmittel" }],
        price: 0.62,
        referencePrice: 0.62,
        volume: 1.0,
        quantity: 1.0,
        unit: { shortName: "kg" }
      }
    ]
  };
  assert.ok(parseMarktguruSearchJSON(sample).offers.length === 0);
});

test("Austrian postal code resolution", () => {
  assert.equal(resolvedPostalCode("8010", "Graz"), "8010");
  assert.equal(resolvedPostalCode("", "Graz"), "8010");
  assert.equal(resolvedPostalCode("  ", "Linz"), "4020");
  assert.equal(resolvedPostalCode("", "Salzburg"), "5020");
  assert.equal(resolvedPostalCode("", "Irgendwo"), "1010");
  assert.equal(resolvedPostalCode("", "St. Pölten"), "3100");
  assert.equal(fallbackPostalCode("Wiener Neustadt"), "2700");
  assert.equal(fallbackPostalCode("Klagenfurt am Wörthersee"), "9020");
  assert.equal(fallbackPostalCode("Linz-Land"), "4020");
});

test("web config extraction from homepage HTML", () => {
  const html =
    '<html><script type="application/json">{"config":{"apiHostAddress":"api.marktguru.at","apiKey":"abc","clientKey":"def"}}</script></html>';
  const config = extractWebConfig(html);
  assert.equal(config.apiHostAddress, "api.marktguru.at");
  assert.equal(config.apiKey, "abc");
  assert.equal(config.clientKey, "def");
});

test("credentials refresh the client key and fall back on errors", async () => {
  resetCredentialCache();
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    return {
      ok: true,
      headers: new Headers({ "x-clientkey": "freshClientKey=" }),
      json: async () => ({ totalResults: 0, results: [] })
    };
  };
  const credentials = await getMarktguruCredentials(fetchImpl);
  assert.equal(credentials.clientKey, "freshClientKey=");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/v1\/configurations\/web$/);
  assert.equal(calls[0].options.headers["x-apikey"], credentials.apiKey);

  // Second call is served from cache.
  await getMarktguruCredentials(fetchImpl);
  assert.equal(calls.length, 1);

  resetCredentialCache();
  const failingFetch = async () => {
    throw new Error("offline");
  };
  const fallback = await getMarktguruCredentials(failingFetch);
  assert.ok(fallback.clientKey.length > 10);
  assert.equal(fallback.host, "api.marktguru.at");
  resetCredentialCache();
});

test("fetchLiveOffers queries all search terms, uses zip code and deduplicates", async () => {
  resetCredentialCache();
  const requests = [];
  const goeser = {
    id: 3,
    brand: { name: "Gösser" },
    product: { name: "Märzen" },
    advertisers: [{ name: "BILLA" }],
    description: "20 x 0,5 l",
    categories: [{ name: "Bier" }],
    price: 13.8,
    referencePrice: 1.38,
    volume: 0.5,
    quantity: 20.0,
    unit: { shortName: "l" },
    validityDates: [{ to: VALID_UNTIL }]
  };
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/api/v1/configurations/web")) {
      return { ok: true, headers: new Headers({ "x-clientkey": "dynamicKey" }) };
    }
    requests.push({ url, options });
    const parsed = new URL(url);
    const term = parsed.searchParams.get("q");
    let results = [];
    if (term === "Bier" || term === "Märzen") results = [goeser];
    if (term === "Weizen") results = [{ ...goeser, id: 77, product: { name: "Weizenmehl" }, categories: [{ name: "Grundnahrungsmittel" }] }];
    return {
      ok: true,
      headers: new Headers(),
      json: async () => ({ totalResults: results.length, results })
    };
  };

  const offers = await fetchLiveOffers({ city: "Wien", postalCode: "", fetchImpl });
  assert.equal(requests.length, 6);
  for (const entry of requests) {
    const parsed = new URL(entry.url);
    assert.equal(parsed.searchParams.get("zipCode"), "1010");
    assert.equal(parsed.searchParams.get("limit"), "100");
    assert.equal(parsed.searchParams.get("offset"), "0");
    assert.equal(entry.options.headers["X-ApiKey"], "pCcm1AVCYa6Gx0ir8zmMbj755T0JDRLjrL4AXZ4n2HQ=");
    assert.equal(entry.options.headers["X-ClientKey"], "dynamicKey");
  }
  assert.equal(offers.length, 1);
  assert.equal(offers[0].id, "3");
  resetCredentialCache();
});

test("fetchLiveOffers paginates until totalResults is reached", async () => {
  resetCredentialCache();
  const offsets = [];
  const makeItem = (id) => ({
    id,
    brand: { name: "Stiegl" },
    product: { name: `Bier ${id}` },
    advertisers: [{ name: "SPAR" }],
    description: "0,5 l",
    categories: [{ name: "Bier" }],
    price: 1.0 + id * 0.01,
    referencePrice: 2.0 + id * 0.02,
    unit: { shortName: "l" },
    validityDates: [{ to: VALID_UNTIL }]
  });
  const fetchImpl = async (url) => {
    if (url.endsWith("/api/v1/configurations/web")) {
      return { ok: true, headers: new Headers() };
    }
    const parsed = new URL(url);
    const term = parsed.searchParams.get("q");
    const offset = Number(parsed.searchParams.get("offset"));
    if (term !== "Bier") {
      return { ok: true, json: async () => ({ totalResults: 0, results: [] }) };
    }
    offsets.push(offset);
    const results = offset === 0 ? [makeItem(1), makeItem(2)] : [makeItem(3)];
    return { ok: true, json: async () => ({ totalResults: 101, results }) };
  };
  const offers = await fetchLiveOffers({ city: "Graz", fetchImpl });
  assert.deepEqual(offsets, [0, 100]);
  assert.deepEqual(offers.map((entry) => entry.id).sort(), ["1", "2", "3"]);
  resetCredentialCache();
});

test("buildSearchTerms prioritizes favorite brand and deduplicates", () => {
  assert.deepEqual(buildSearchTerms(""), ["Bier", "Pils", "Weizen", "Märzen", "Helles", "Lager"]);
  assert.deepEqual(buildSearchTerms("Gösser"), [
    "Gösser",
    "Bier",
    "Pils",
    "Weizen",
    "Märzen",
    "Helles",
    "Lager"
  ]);
  // Umlaut-/case-insensitive deduplication against generic terms.
  assert.deepEqual(buildSearchTerms("maerzen"), [
    "maerzen",
    "Bier",
    "Pils",
    "Weizen",
    "Helles",
    "Lager"
  ]);
});

test("normalizeBrandQuery and dealMatchesBrand support umlauts and multi-word brands", () => {
  assert.equal(normalizeBrandQuery("  Gösser  "), "goesser");
  assert.equal(normalizeBrandQuery("Freistädter"), "freistaedter");

  assert.equal(dealMatchesBrand({ brand: "Gösser", beerBrand: "Gösser Märzen" }, "goesser"), true);
  assert.equal(dealMatchesBrand({ brand: "Corona Extra", beerBrand: "Corona Extra" }, "Corona"), true);
  assert.equal(dealMatchesBrand({ brand: "Budweiser Budvar (CZ)", beerBrand: "Budweiser Budvar (CZ)" }, "Budweiser"), true);
  // Older cached deals without explicit `brand` fall back to `beerBrand`.
  assert.equal(dealMatchesBrand({ beerBrand: "Stiegl Goldbräu" }, "stiegl"), true);
  assert.equal(dealMatchesBrand({ brand: "Schwechater", beerBrand: "Schwechater Bier" }, "Stiegl"), false);
  assert.equal(dealMatchesBrand({ brand: "Schwechater", beerBrand: "Schwechater Bier" }, ""), false);
});

test("sortDeals promotes favorite hero while keeping cheaper alternatives visible", () => {
  const deals = [
    { id: "schwechater", brand: "Schwechater", beerBrand: "Schwechater Bier", price: 0.49, pricePerLiter: 0.98, distanceMeters: 300 },
    { id: "egger", brand: "Egger", beerBrand: "Egger Märzen", price: 0.59, pricePerLiter: 1.18, distanceMeters: 150 },
    { id: "goesser-dear", brand: "Gösser", beerBrand: "Gösser Zwickl", price: 1.19, pricePerLiter: 2.38, distanceMeters: 200 },
    { id: "goesser-best", brand: "Gösser", beerBrand: "Gösser Märzen", price: 0.74, pricePerLiter: 1.48, distanceMeters: 150 }
  ];

  // Unit price: cheapest Gösser becomes hero, cheaper alternatives stay right behind it.
  const byUnit = sortDeals(deals, "unit", "Gösser");
  assert.deepEqual(byUnit.map((d) => d.id), ["goesser-best", "schwechater", "egger", "goesser-dear"]);
  assert.equal(isCheaperThan(byUnit[1], byUnit[0], "unit"), true);
  assert.equal(isCheaperThan(byUnit[2], byUnit[0], "unit"), true);
  assert.equal(isCheaperThan(byUnit[3], byUnit[0], "unit"), false);

  // Toggling unit -> liter -> unit stays deterministic.
  const viaLiter = sortDeals(sortDeals(deals, "liter", "Gösser"), "unit", "Gösser");
  assert.deepEqual(viaLiter.map((d) => d.id), byUnit.map((d) => d.id));

  // Missing favorite falls back cleanly to cheapest overall.
  const missingFav = sortDeals(deals, "unit", "Augustiner");
  assert.deepEqual(missingFav.map((d) => d.id), ["schwechater", "egger", "goesser-best", "goesser-dear"]);
});

test("filterDealsByBrand returns only matching brand offers when selected", () => {
  const deals = [
    { id: "schwechater", brand: "Schwechater", beerBrand: "Schwechater Bier", price: 0.49 },
    { id: "goesser-1", brand: "Gösser", beerBrand: "Gösser Märzen", price: 0.74 },
    { id: "egger", brand: "Egger", beerBrand: "Egger Märzen", price: 0.59 },
    { id: "goesser-2", brand: "Gösser", beerBrand: "Gösser Zwickl", price: 1.19 }
  ];

  // Empty or whitespace-only brand keeps all deals unchanged.
  assert.deepEqual(filterDealsByBrand(deals, "").map((d) => d.id), [
    "schwechater",
    "goesser-1",
    "egger",
    "goesser-2"
  ]);
  assert.deepEqual(filterDealsByBrand(deals, "   ").map((d) => d.id), [
    "schwechater",
    "goesser-1",
    "egger",
    "goesser-2"
  ]);

  // Selected brand (umlaut-insensitive) keeps only matching deals in order.
  assert.deepEqual(filterDealsByBrand(deals, "goesser").map((d) => d.id), [
    "goesser-1",
    "goesser-2"
  ]);

  // Unmatched brand returns empty list with no fallback to other brands.
  assert.deepEqual(filterDealsByBrand(deals, "Augustiner"), []);
});

test("matchOffers stores brand field and prioritizes favoriteBrand", () => {
  const offers = [
    offer({ id: "cheap", brand: "Schwechater", title: "Bier", publisherName: "HOFER", chain: "HOFER", price: 0.49, formattedPrice: "0,49 €", pricePerLiter: 0.98 }),
    offer({ id: "fav", brand: "Gösser", title: "Märzen", publisherName: "BILLA", chain: "BILLA", price: 0.74, formattedPrice: "0,74 €", pricePerLiter: 1.48 })
  ];
  const matched = matchOffers(offers, [], "unit", "Wien", "Gösser");
  assert.equal(matched[0].id, "fav");
  assert.equal(matched[0].brand, "Gösser");
  assert.equal(matched[1].id, "cheap");
  assert.equal(matched[1].brand, "Schwechater");
});

test("collectAvailableBrands merges suggestions with live brands and counts offers", () => {
  assert.ok(SUGGESTED_BEER_BRANDS.includes("Gösser"));
  assert.ok(SUGGESTED_BEER_BRANDS.includes("Stiegl"));
  const brands = collectAvailableBrands([
    { brand: "Gösser", beerBrand: "Gösser Märzen" },
    { brand: "Gösser", beerBrand: "Gösser Gold" },
    { brand: "Corona Extra", beerBrand: "Corona Extra" },
    { brand: "Bergkönig", beerBrand: "Bergkönig" }
  ]);
  const goesser = brands.find((b) => b.name === "Gösser");
  const corona = brands.find((b) => b.name === "Corona");
  const bergkoenig = brands.find((b) => b.name === "Bergkönig");
  assert.equal(goesser.count, 2);
  assert.equal(corona.count, 1);
  assert.equal(bergkoenig.count, 1);
});

test("fetchLiveOffers queries favoriteBrand first", async () => {
  resetCredentialCache();
  const queriedTerms = [];
  const fetchImpl = async (url) => {
    if (url.endsWith("/api/v1/configurations/web")) {
      return { ok: true, headers: new Headers() };
    }
    const parsed = new URL(url);
    queriedTerms.push(parsed.searchParams.get("q"));
    return { ok: true, json: async () => ({ totalResults: 0, results: [] }) };
  };
  await fetchLiveOffers({ city: "Wien", postalCode: "1010", favoriteBrand: "Ottakringer", fetchImpl });
  assert.equal(queriedTerms[0], "Ottakringer");
  assert.ok(queriedTerms.includes("Bier"));
  assert.equal(queriedTerms.length, 7);
  resetCredentialCache();
});

// MARK: - Germany (kaufDA + marktguru.de)

test("classifyChain recognises German chains", () => {
  assert.equal(classifyChain("ALDI NORD"), "ALDI");
  assert.equal(classifyChain("ALDI SÜD"), "ALDI");
  assert.equal(classifyChain("EDEKA Center"), "EDEKA");
  assert.equal(classifyChain("E center"), "EDEKA");
  assert.equal(classifyChain("nah & gut"), "EDEKA");
  assert.equal(classifyChain("Marktkauf"), "MARKTKAUF");
  assert.equal(classifyChain("REWE City"), "REWE");
  assert.equal(classifyChain("Kaufland"), "KAUFLAND");
  assert.equal(classifyChain("Netto Marken-Discount"), "NETTO");
  assert.equal(classifyChain("NORMA"), "NORMA");
  assert.equal(classifyChain("Globus"), "GLOBUS");
  assert.equal(classifyChain("Handelshof"), "HANDELSHOF");
  assert.equal(classifyChain("trinkgut"), "TRINKGUT");
  assert.equal(classifyChain("Getränke Hoffmann"), "GETRAENKE_HOFFMANN");
  assert.equal(classifyChain("Hol'ab! Getränkemarkt"), "HOL_AB");
  assert.equal(classifyChain("nahkauf"), "NAHKAUF");
  assert.equal(classifyChain("combi"), "COMBI");
  assert.equal(classifyChain("Profi Getränke - Alldrink"), "ALLDRINK");
  assert.equal(classifyChain("Getränkewelt Dünnwald"), "GETRAENKEWELT");
  assert.equal(classifyChain("Thomas Philipps"), "THOMAS_PHILIPPS");
  assert.equal(classifyChain("budni"), "BUDNI");
  assert.equal(classifyChain("Alnatura"), "ALNATURA");
  assert.equal(classifyChain("HIT Markt"), "HIT");
  assert.equal(classifyChain("V-Markt"), "V_MARKT");
  assert.equal(classifyChain("Sparkasse"), null);
  // Austrian chains keep working.
  assert.equal(classifyChain("HOFER"), "HOFER");
  assert.equal(classifyChain("Lidl"), "LIDL");
});

test("German postal codes are resolved with 5 digits", () => {
  assert.equal(resolvedPostalCode("80331", "München", "DE"), "80331");
  assert.equal(resolvedPostalCode("", "München", "DE"), "80331");
  assert.equal(resolvedPostalCode("", "Köln", "DE"), "50667");
  assert.equal(resolvedPostalCode("1010", "Irgendwo", "DE"), "10115");
  assert.equal(fallbackPostalCode("Frankfurt am Main", "DE"), "60311");
  assert.equal(fallbackPostalCode("Düsseldorf", "DE"), "40213");
  // Austrian default remains unchanged.
  assert.equal(resolvedPostalCode("80331", "Wien"), "1010");
});

test("beer garden furniture is not treated as a beer offer", () => {
  const { offers } = parseMarktguruSearchJSON({
    totalResults: 2,
    results: [
      {
        id: 1,
        brand: { name: "Krombacher" },
        product: { name: "Pils" },
        advertisers: [{ name: "Kaufland" }],
        description: "Kasten 20 x 0,5-l-Fl.",
        categories: [{ name: "Bier" }],
        price: 10.99,
        referencePrice: 1.1,
        unit: { shortName: "l" },
        validityDates: [{ to: VALID_UNTIL }]
      },
      {
        id: 2,
        brand: { name: "" },
        product: { name: "Bierzeltgarnitur" },
        advertisers: [{ name: "Höffner" }],
        description: "Tisch und 2 Bänke",
        categories: [{ name: "Gartenmöbel" }],
        price: 89.99,
        validityDates: [{ to: VALID_UNTIL }]
      }
    ]
  });
  assert.equal(offers.length, 1);
  assert.equal(offers[0].chain, "KAUFLAND");
  assert.equal(offers[0].pricePerLiter, 1.1);
});

test("fetchLiveOffers combines kaufDA and marktguru.de for country DE and enriches duplicates", async () => {
  resetCredentialCache();
  resetKaufdaProxyCache();
  const marktguruRequests = [];
  const kaufdaRequests = [];
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/api/v1/configurations/web")) {
      assert.match(url, /^https:\/\/api\.marktguru\.de\//);
      return { ok: true, headers: new Headers({ "x-clientkey": "deKey" }) };
    }
    const parsed = new URL(url);
    if (parsed.host === "www.kaufda.de") {
      kaufdaRequests.push({ url, options });
      if (parsed.searchParams.get("query") === "Bier") {
        return {
          ok: true,
          json: async () => ({
            searchResults: {
              contents: {
                brochures: [
                  {
                    content: {
                      id: "bro-1",
                      validFrom: "2026-12-20T00:00:00.000+0100",
                      validUntil: VALID_UNTIL
                    }
                  }
                ],
                offers: [
                  {
                    id: "kd-1",
                    publisherName: "REWE",
                    brand: "Turmbräu",
                    title: "Premium Pils",
                    parentContent: { id: "bro-1" },
                    categoryPaths: [[{ id: "DE-1496", name: "Bier" }]],
                    prices: { mainPrice: 0.49, priceByBaseUnit: "(1 l = 0.98)" }
                  },
                  {
                    id: "kd-2",
                    publisherName: "Lidl",
                    brand: "Beck’s",
                    title: "Pils",
                    parentContent: { id: "bro-1" },
                    categoryPaths: [[{ id: "DE-1496", name: "Bier" }]],
                    prices: { mainPrice: 0.75, priceByBaseUnit: "1 l = 1.50" }
                  }
                ]
              }
            }
          })
        };
      }
      return { ok: true, json: async () => ({ searchResults: { contents: { offers: [], brochures: [] } } }) };
    }

    marktguruRequests.push({ url, options });
    if (parsed.searchParams.get("q") === "Bier") {
      return {
        ok: true,
        json: async () => ({
          totalResults: 1,
          results: [
            {
              id: 501,
              brand: { name: "Beck's" },
              product: { name: "Pils" },
              advertisers: [{ name: "Lidl" }],
              description: "0,5-l-Dose",
              categories: [{ name: "Bier" }],
              price: 0.75,
              referencePrice: 1.5,
              unit: { shortName: "l" },
              validityDates: [{ to: VALID_UNTIL }]
            }
          ]
        })
      };
    }
    return { ok: true, json: async () => ({ totalResults: 0, results: [] }) };
  };

  const offers = await fetchLiveOffers({
    city: "München",
    postalCode: "",
    country: "DE",
    latitude: 48.1374,
    longitude: 11.5755,
    fetchImpl
  });

  assert.equal(marktguruRequests.length, 6);
  assert.equal(kaufdaRequests.length, 6);
  for (const entry of marktguruRequests) {
    const parsed = new URL(entry.url);
    assert.equal(parsed.host, "api.marktguru.de");
    assert.equal(parsed.searchParams.get("zipCode"), "80331");
    assert.equal(entry.options.headers["X-ApiKey"], "8Kk+pmbf7TgJ9nVj2cXeA7P5zBGv8iuutVVMRfOfvNE=");
    assert.equal(entry.options.headers["X-ClientKey"], "deKey");
    assert.equal(entry.options.headers["Accept-Language"], "de-DE,de;q=0.9");
  }
  for (const entry of kaufdaRequests) {
    const parsed = new URL(entry.url);
    assert.equal(parsed.searchParams.get("lat"), "48.1374");
    assert.equal(parsed.searchParams.get("lng"), "11.5755");
  }

  // REWE from kaufDA + Beck's deduplicated & enriched with marktguru's package description.
  assert.equal(offers.length, 2);
  const rewe = offers.find((entry) => entry.chain === "REWE");
  const becks = offers.find((entry) => entry.chain === "LIDL");
  assert.ok(rewe);
  assert.equal(rewe.price, 0.49);
  assert.ok(becks);
  assert.match(becks.unitDetails, /0,5-l-Dose/);

  // Credentials are cached per country: AT still uses marktguru.at.
  const atCredentials = await getMarktguruCredentials(async () => {
    throw new Error("offline");
  }, "AT");
  assert.equal(atCredentials.host, "api.marktguru.at");
  resetCredentialCache();
});

test("parseKaufdaSearchJSON joins brochure dates, flags beer mixes and rejects false positives", () => {
  const payload = {
    searchResults: {
      metadata: { contentCount: { offer: 8 } },
      contents: {
        brochures: [
          {
            content: {
              id: "b-penny",
              validFrom: "2099-01-05T00:00:00.000+0100",
              validUntil: VALID_UNTIL
            }
          }
        ],
        offers: [
          {
            id: "ok-pils",
            publisherName: "Penny",
            brand: "Krombacher",
            title: "Pils",
            parentContent: { id: "b-penny" },
            categoryPaths: [[{ id: "DE-1496", name: "Bier" }, { id: "DE-96570862", name: "Pils" }]],
            prices: { mainPrice: 0.65, priceByBaseUnit: "(1 l = 1.30)" }
          },
          {
            id: "mix-offer",
            publisherName: "Penny",
            brand: "Karlsberg",
            title: "Mixery",
            parentContent: { id: "b-penny" },
            categoryPaths: [[{ id: "DE-1496", name: "Bier" }, { id: "DE-30528561", name: "Bier-Mix" }]],
            prices: { mainPrice: 0.88, priceByBaseUnit: "(1 l = 1.76)" }
          },
          {
            id: "af-offer",
            publisherName: "Penny",
            brand: "Jever",
            title: "Fun",
            parentContent: { id: "b-penny" },
            categoryPaths: [[{ id: "DE-1496", name: "Bier" }, { id: "DE-107191160", name: "alkoholfreies Bier" }]],
            prices: { mainPrice: 0.79, priceByBaseUnit: "(1 l = 1.58)" }
          },
          {
            id: "bad-baguette",
            publisherName: "EDEKA",
            brand: null,
            title: "Weizen-baguette",
            categoryPaths: [[{ id: "DE-1", name: "Backwaren" }]],
            prices: { mainPrice: 0.59, priceByBaseUnit: "" }
          },
          {
            id: "bad-poultry",
            publisherName: "REWE",
            brand: null,
            title: "Premium Geflügelrolle",
            categoryPaths: [[{ id: "DE-2", name: "Fleisch" }, { id: "DE-1496", name: "Bier" }]],
            prices: { mainPrice: 0.99, priceByBaseUnit: "" }
          },
          {
            id: "bad-pong",
            publisherName: "Rossmann",
            brand: null,
            title: "Bier- oder Champagner-Pong",
            categoryPaths: [[{ id: "DE-3", name: "Party-Sets" }, { id: "DE-4", name: "Bier-Pong-Set" }]],
            prices: { mainPrice: 4.99, priceByBaseUnit: "" }
          },
          {
            id: "bad-ikea",
            publisherName: "IKEA",
            brand: "STEGESUND",
            title: "Regal Bambus hell",
            categoryPaths: [],
            prices: { mainPrice: 39.99, priceByBaseUnit: "" }
          },
          {
            id: "bad-coupon",
            publisherName: "Penny",
            brand: "Naturgut",
            title: "20 % Coupon",
            categoryPaths: [[{ id: "DE-5", name: "Coupons" }]],
            prices: { mainPrice: 0, priceByBaseUnit: "" }
          }
        ]
      }
    }
  };

  const parsed = parseKaufdaSearchJSON(payload);
  assert.equal(parsed.totalResults, 8);
  assert.equal(parsed.offers.length, 3);
  assert.deepEqual(
    parsed.offers.map((entry) => [entry.id, entry.isPureBeer]),
    [
      ["kaufda-ok-pils", true],
      ["kaufda-mix-offer", false],
      ["kaufda-af-offer", false]
    ]
  );
  assert.equal(parsed.offers[0].chain, "PENNY");
  assert.equal(parsed.offers[0].pricePerLiter, 1.3);
  assert.equal(parsed.offers[0].validUntil, VALID_UNTIL);
  assert.ok(parsed.offers[0].validFrom.startsWith("2099-01-0"));
});

test("matchOffers prepends 'ab DD.MM.' for future validFrom and omits it once active", () => {
  const futureStart = "2099-12-28T00:00:00.000+0100";
  const pastStart = "2020-01-01T00:00:00.000Z";
  const futureOffer = offer({
    id: "upcoming",
    brand: "Turmbräu",
    title: "Pils",
    publisherName: "REWE",
    chain: "REWE",
    unitDetails: "0,98 €/l",
    validFrom: futureStart
  });
  const activeOffer = offer({
    id: "active",
    brand: "Krombacher",
    title: "Pils",
    publisherName: "REWE",
    chain: "REWE",
    unitDetails: "1,30 €/l",
    validFrom: pastStart
  });
  const matched = matchOffers([futureOffer, activeOffer], [], "unit", "München");
  const upcomingDeal = matched.find((d) => d.id === "upcoming");
  const activeDeal = matched.find((d) => d.id === "active");
  assert.equal(upcomingDeal.unitDetails, "ab 28.12. · 0,98 €/l");
  assert.equal(activeDeal.unitDetails, "1,30 €/l");
});

test("browser static hosting falls back from /api/kaufda 404 to data/de-offers.json", async () => {
  resetCredentialCache();
  resetKaufdaProxyCache();
  const previousDocument = globalThis.document;
  globalThis.document = { baseURI: "https://example.github.io/BierpreisLivePWA/" };
  const calledUrls = [];

  try {
    const fetchImpl = async (url) => {
      calledUrls.push(url);
      if (url.includes("/api/kaufda")) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      if (url.endsWith("/data/de-offers.json")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 1,
            hubs: [
              { name: "Berlin", lat: 52.52, lon: 13.405 },
              { name: "München", lat: 48.1374, lon: 11.5755 }
            ],
            offers: [
              {
                id: "kaufda-muc",
                brand: "Augustiner",
                title: "Helles",
                publisherName: "EDEKA",
                chain: "EDEKA",
                price: 16.99,
                formattedPrice: "16,99 €",
                pricePerLiter: 1.7,
                unitDetails: "1,70 €/l",
                validFrom: null,
                validUntil: VALID_UNTIL,
                isPureBeer: true,
                hubs: [1]
              },
              {
                id: "kaufda-ber",
                brand: "Berliner Kindl",
                title: "Pils",
                publisherName: "REWE",
                chain: "REWE",
                price: 11.99,
                formattedPrice: "11,99 €",
                pricePerLiter: 1.2,
                unitDetails: "1,20 €/l",
                validFrom: null,
                validUntil: VALID_UNTIL,
                isPureBeer: true,
                hubs: [0]
              }
            ]
          })
        };
      }
      if (url.endsWith("/api/v1/configurations/web")) {
        return { ok: true, headers: new Headers() };
      }
      return { ok: true, json: async () => ({ totalResults: 0, results: [] }) };
    };

    const offers = await fetchLiveOffers({
      city: "München",
      postalCode: "80331",
      country: "DE",
      latitude: 48.1374,
      longitude: 11.5755,
      fetchImpl
    });

    assert.equal(calledUrls.filter((u) => u.includes("/api/kaufda")).length, 1);
    assert.ok(calledUrls.some((u) => u.endsWith("/data/de-offers.json")));
    assert.equal(offers.length, 1);
    assert.equal(offers[0].id, "kaufda-muc");
    assert.equal(offers[0].chain, "EDEKA");
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    resetKaufdaProxyCache();
    resetCredentialCache();
  }
});

test("selectStaticKaufdaOffers drops expired offers and falls back to nearest hub", () => {
  const snapshot = {
    version: 1,
    hubs: [
      { name: "Berlin", lat: 52.52, lon: 13.405 },
      { name: "München", lat: 48.1374, lon: 11.5755 }
    ],
    offers: [
      { id: "live", validUntil: VALID_UNTIL, hubs: [1] },
      { id: "expired", validUntil: "2020-01-01T00:00:00.000Z", hubs: [1] }
    ]
  };
  const selected = selectStaticKaufdaOffers(snapshot, 47.6, 12.2);
  assert.deepEqual(selected.map((o) => o.id), ["live"]);
  assert.equal("hubs" in selected[0], false);
});

test("suggestedBrandsForCountry returns German brands for DE and Austrian for AT", () => {
  assert.equal(suggestedBrandsForCountry("AT"), SUGGESTED_BEER_BRANDS);
  assert.equal(suggestedBrandsForCountry("DE"), SUGGESTED_BEER_BRANDS_DE);
  assert.ok(SUGGESTED_BEER_BRANDS_DE.includes("Krombacher"));
  assert.ok(SUGGESTED_BEER_BRANDS_DE.includes("Beck's"));
  assert.ok(SUGGESTED_BEER_BRANDS_DE.includes("Bitburger"));
  assert.deepEqual(buildKaufdaSearchTerms("Augustiner")[0], "Augustiner");
});

test("buckwheat (Buchweizen) is not treated as Weizen beer", () => {
  const { offers } = parseMarktguruSearchJSON({
    totalResults: 1,
    results: [
      {
        id: 9,
        brand: { name: "Bio Smiley" },
        product: { name: "Buchweizen" },
        advertisers: [{ name: "ALDI SÜD" }],
        description: "500-g-Packung",
        categories: [{ name: "Getreide" }],
        price: 1.69,
        validityDates: [{ to: VALID_UNTIL }]
      }
    ]
  });
  assert.equal(offers.length, 0);
});
