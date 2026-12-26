import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_CITY,
  DEFAULT_LATITUDE,
  DEFAULT_LOCATION_PRESET_ID,
  DEFAULT_LONGITUDE,
  findLocationPreset,
  findNearbyStores,
  findNearbyStoresViaNominatim,
  findNearbyStoresViaOverpass,
  guessCountry,
  haversineMeters,
  isInAustria,
  isInGermany,
  LOCATION_PRESETS,
  parseNominatimResults,
  parseOverpass,
  resolveLocation,
  reverseGeocodeNominatim
} from "../js/location-service.js";

const BILLA_OVERPASS_BODY = JSON.stringify({
  elements: [
    {
      type: "node",
      lat: 48.2092,
      lon: 16.3735,
      tags: { name: "Billa", "addr:street": "Wollzeile", "addr:housenumber": "39", "addr:postcode": "1010", "addr:city": "Wien" }
    }
  ]
});

const overpassResponse = (status = 200, body = "busy") => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => body
});

function withDocument(baseURI, fn) {
  return async () => {
    const previousDocument = globalThis.document;
    if (baseURI === undefined) delete globalThis.document;
    else globalThis.document = { baseURI };
    try {
      await fn();
    } finally {
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
    }
  };
}

test("haversineMeters computes plausible distances", () => {
  const d = haversineMeters(48.2082, 16.3738, 48.2082, 16.3838);
  assert.ok(d > 700 && d < 800, `expected ~743 m, got ${d}`);
  assert.equal(haversineMeters(48.2082, 16.3738, 48.2082, 16.3738), 0);
});

test("Austria bounding box includes Austrian cities and excludes neighbours", () => {
  assert.equal(isInAustria(48.2082, 16.3738), true); // Wien
  assert.equal(isInAustria(47.0707, 15.4395), true); // Graz
  assert.equal(isInAustria(47.2692, 11.4041), true); // Innsbruck
  assert.equal(isInAustria(47.5031, 9.7471), true); // Bregenz
  assert.equal(isInAustria(52.52, 13.405), false); // Berlin
  assert.equal(isInAustria(50.0755, 14.4378), false); // Prag
  assert.equal(isInAustria(47.3769, 8.5417), false); // Zürich
  assert.equal(isInAustria(53.5511, 9.9937), false); // Hamburg
  assert.equal(isInAustria(null, 16.37), false);
});

test("parseOverpass keeps known chains within radius and formats addresses", () => {
  const response = {
    elements: [
      {
        type: "node",
        lat: 48.2092,
        lon: 16.3735,
        tags: { name: "Billa", shop: "supermarket", "addr:street": "Wollzeile", "addr:housenumber": "39", "addr:postcode": "1010", "addr:city": "Wien" }
      },
      {
        type: "way",
        center: { lat: 48.21, lon: 16.38 },
        tags: { name: "SPAR Gourmet", shop: "supermarket" }
      },
      {
        type: "node",
        lat: 48.2105,
        lon: 16.374,
        tags: { name: "BILLA PLUS", shop: "supermarket" }
      },
      {
        type: "node",
        lat: 48.2092,
        lon: 16.3735,
        tags: { name: "Merkur", shop: "supermarket" }
      },
      { type: "node", lat: 48.209, lon: 16.374, tags: { name: "Billa Möbel", shop: "supermarket" } },
      { type: "node", lat: 48.209, lon: 16.374, tags: { name: "Obi", shop: "supermarket" } },
      { type: "node", lat: 48.209, lon: 16.374, tags: { name: "Tante Emma Laden", shop: "supermarket" } },
      { type: "node", lat: 48.209, lon: 16.374, tags: { shop: "supermarket" } },
      { type: "node", lat: 49.5, lon: 16.374, tags: { name: "Billa", shop: "supermarket" } }
    ]
  };

  const stores = parseOverpass(JSON.stringify(response), 48.2082, 16.3738, 6000, "Wien");
  const names = stores.map((store) => store.name).sort();
  assert.deepEqual(names, ["BILLA PLUS", "Billa", "Merkur", "SPAR Gourmet"]);

  const billa = stores.find((store) => store.name === "Billa");
  assert.equal(billa.address, "Wollzeile 39, 1010 Wien");
  assert.equal(billa.chain, "BILLA");
  assert.ok(billa.distanceMeters > 0 && billa.distanceMeters < 200);

  const sparGourmet = stores.find((store) => store.name === "SPAR Gourmet");
  assert.equal(sparGourmet.chain, "SPAR_GOURMET");
  assert.equal(sparGourmet.address, "Wien");

  const merkur = stores.find((store) => store.name === "Merkur");
  assert.equal(merkur.chain, "BILLA_PLUS");
  assert.equal(merkur.address, "Wien");

  // Invalid JSON and missing elements yield an empty list.
  assert.deepEqual(parseOverpass("<html>error</html>", 48.2, 16.3, 6000, "Wien"), []);
  assert.deepEqual(parseOverpass({ elements: [] }, 48.2, 16.3, 6000, "Wien"), []);
});

test("resolveLocation falls back to Vienna outside Austria and Germany", async () => {
  const reverseCalls = [];
  const resolved = await resolveLocation({
    geolocate: async () => ({ lat: 48.8566, lon: 2.3522 }), // Paris
    reverseGeocode: async (lat, lon) => {
      reverseCalls.push([lat, lon]);
      return { city: "Wien", postalCode: "1010" };
    }
  });
  assert.equal(resolved.latitude, DEFAULT_LATITUDE);
  assert.equal(resolved.longitude, DEFAULT_LONGITUDE);
  assert.equal(resolved.city, "Wien");
  assert.equal(resolved.postalCode, "1010");
  assert.equal(resolved.country, "AT");
  assert.equal(resolved.usedFallback, true);
  assert.deepEqual(reverseCalls, [[DEFAULT_LATITUDE, DEFAULT_LONGITUDE]]);
});

test("resolveLocation keeps German coordinates and returns country DE", async () => {
  const resolved = await resolveLocation({
    geolocate: async () => ({ lat: 52.52, lon: 13.405 }),
    reverseGeocode: async () => ({ city: "Berlin", postalCode: "10178", countryCode: "DE" })
  });
  assert.equal(resolved.latitude, 52.52);
  assert.equal(resolved.longitude, 13.405);
  assert.equal(resolved.city, "Berlin");
  assert.equal(resolved.postalCode, "10178");
  assert.equal(resolved.country, "DE");
  assert.equal(resolved.usedFallback, false);
});

test("resolveLocation trusts reverse geocoding near the AT/DE border", async () => {
  // Munich lies inside the old Austrian bounding box.
  const munich = await resolveLocation({
    geolocate: async () => ({ lat: 48.1374, lon: 11.5755 }),
    reverseGeocode: async () => ({ city: "München", postalCode: "80331", countryCode: "de" })
  });
  assert.equal(munich.country, "DE");
  assert.equal(munich.postalCode, "80331");

  // Without reverse geocoding the polygon decides.
  const munichOffline = await resolveLocation({
    geolocate: async () => ({ lat: 48.1374, lon: 11.5755 }),
    reverseGeocode: async () => null
  });
  assert.equal(munichOffline.country, "DE");
  assert.equal(munichOffline.usedFallback, false);
  assert.equal(munichOffline.postalCode, "10115");

  const salzburgOffline = await resolveLocation({
    geolocate: async () => ({ lat: 47.8095, lon: 13.055 }),
    reverseGeocode: async () => null
  });
  assert.equal(salzburgOffline.country, "AT");
});

test("isInGermany and guessCountry distinguish Austria and Germany", () => {
  assert.equal(isInGermany(52.52, 13.405), true); // Berlin
  assert.equal(isInGermany(48.1374, 11.5755), true); // München
  assert.equal(isInGermany(48.5665, 13.4312), true); // Passau
  assert.equal(isInGermany(47.8467, 12.9776), true); // Freilassing
  assert.equal(isInGermany(47.4917, 11.0955), true); // Garmisch-Partenkirchen
  assert.equal(isInGermany(48.2082, 16.3738), false); // Wien
  assert.equal(guessCountry(47.8095, 13.055), "AT"); // Salzburg
  assert.equal(guessCountry(47.5833, 12.1667), "AT"); // Kufstein
  assert.equal(guessCountry(48.2563, 13.0398), "AT"); // Braunau
  assert.equal(guessCountry(53.5511, 9.9937), "DE"); // Hamburg
  assert.equal(guessCountry(48.8566, 2.3522), null); // Paris
});

test("reverseGeocodeNominatim returns the upper-case country code", async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({ address: { city: "Köln", postcode: "50667", country_code: "de" } })
  });
  const result = await reverseGeocodeNominatim(50.94, 6.96, fetchImpl);
  assert.deepEqual(result, { city: "Köln", postalCode: "50667", countryCode: "DE" });
});

test("parseOverpass accepts German chains", () => {
  const body = JSON.stringify({
    elements: [
      { type: "node", lat: 52.521, lon: 13.41, tags: { name: "REWE", "addr:street": "Alexanderplatz", "addr:housenumber": "1", "addr:postcode": "10178", "addr:city": "Berlin" } },
      { type: "node", lat: 52.522, lon: 13.4, tags: { name: "Kaufland", "addr:street": "Rathausstraße", "addr:postcode": "10178", "addr:city": "Berlin" } },
      { type: "node", lat: 52.523, lon: 13.401, tags: { name: "Getränke Hoffmann", "addr:city": "Berlin" } },
      { type: "node", lat: 52.524, lon: 13.402, tags: { name: "Sparkasse", "addr:city": "Berlin" } }
    ]
  });
  const stores = parseOverpass(body, 52.52, 13.405, 6000, "Berlin");
  assert.deepEqual(stores.map((store) => store.chain).sort(), ["GETRAENKE_HOFFMANN", "KAUFLAND", "REWE"]);
});

test("resolveLocation uses Austrian coordinates and geocoded city", async () => {
  const resolved = await resolveLocation({
    geolocate: async () => ({ lat: 47.0707, lon: 15.4395 }),
    reverseGeocode: async () => ({ city: "Graz", postalCode: "8010" })
  });
  assert.equal(resolved.latitude, 47.0707);
  assert.equal(resolved.longitude, 15.4395);
  assert.equal(resolved.city, "Graz");
  assert.equal(resolved.postalCode, "8010");
  assert.equal(resolved.usedFallback, false);
});

test("resolveLocation handles denied geolocation and failed reverse geocoding", async () => {
  const resolved = await resolveLocation({
    geolocate: async () => null,
    reverseGeocode: async () => null
  });
  assert.equal(resolved.usedFallback, true);
  assert.equal(resolved.city, DEFAULT_CITY);
  assert.equal(resolved.postalCode, "1010");
  assert.equal(resolved.isTestLocation, false);
  assert.equal(resolved.presetId, DEFAULT_LOCATION_PRESET_ID);
});

test("LOCATION_PRESETS defaults to auto and includes AT and DE test locations", () => {
  assert.equal(LOCATION_PRESETS[0].id, "auto");
  assert.equal(findLocationPreset("unknown-id").id, "auto");
  assert.equal(findLocationPreset("").id, "auto");

  const atPresets = LOCATION_PRESETS.filter((entry) => entry.country === "AT");
  const dePresets = LOCATION_PRESETS.filter((entry) => entry.country === "DE");
  assert.ok(atPresets.length >= 4);
  assert.ok(dePresets.length >= 4);
  for (const preset of atPresets) {
    assert.match(preset.postalCode, /^\d{4}$/);
    assert.equal(isInAustria(preset.latitude, preset.longitude), true);
  }
  for (const preset of dePresets) {
    assert.match(preset.postalCode, /^\d{5}$/);
    assert.equal(isInGermany(preset.latitude, preset.longitude), true);
  }
});

test("resolveLocation uses AT and DE test presets without invoking GPS or reverse geocoding", async () => {
  let geolocateCalled = false;
  let reverseCalled = false;
  const geolocate = async () => {
    geolocateCalled = true;
    return { lat: 48.2082, lon: 16.3738 };
  };
  const reverseGeocode = async () => {
    reverseCalled = true;
    return { city: "Wien", postalCode: "1010", countryCode: "AT" };
  };

  const munich = await resolveLocation({ presetId: "de-muenchen", geolocate, reverseGeocode });
  assert.equal(munich.country, "DE");
  assert.equal(munich.city, "München");
  assert.equal(munich.postalCode, "80331");
  assert.equal(munich.isTestLocation, true);
  assert.equal(munich.usedFallback, false);
  assert.equal(munich.presetId, "de-muenchen");

  const graz = await resolveLocation({ presetId: "at-graz", geolocate, reverseGeocode });
  assert.equal(graz.country, "AT");
  assert.equal(graz.city, "Graz");
  assert.equal(graz.postalCode, "8010");
  assert.equal(graz.isTestLocation, true);
  assert.equal(graz.usedFallback, false);
  assert.equal(graz.presetId, "at-graz");

  assert.equal(geolocateCalled, false);
  assert.equal(reverseCalled, false);
});

test("reverseGeocodeNominatim parses city, town or village", async () => {
  const fetchImpl = async (url) => {
    assert.match(url, /nominatim\.openstreetmap\.org\/reverse/);
    assert.match(url, /lat=47\.07/);
    return {
      ok: true,
      json: async () => ({ address: { town: "Hallstatt", postcode: "4830" } })
    };
  };
  assert.deepEqual(await reverseGeocodeNominatim(47.07, 13.65, fetchImpl), {
    city: "Hallstatt",
    postalCode: "4830",
    countryCode: null
  });

  const failing = async () => {
    throw new Error("offline");
  };
  assert.equal(await reverseGeocodeNominatim(47.07, 13.65, failing), null);
});

test("findNearbyStoresViaOverpass prefers the same-origin proxy when available", withDocument("http://localhost:5173/", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    assert.match(url, /^http:\/\/localhost:5173\/api\/stores\?lat=48\.2082&lon=16\.3738&radius=6000$/);
    return { ok: true, text: async () => BILLA_OVERPASS_BODY };
  };

  const stores = await findNearbyStoresViaOverpass(48.2082, 16.3738, "Wien", fetchImpl);
  assert.equal(stores.length, 1);
  assert.equal(stores[0].name, "Billa");
  assert.equal(stores[0].address, "Wollzeile 39, 1010 Wien");
  assert.equal(calls.length, 1);
}));

test("findNearbyStoresViaOverpass skips direct mirrors when the proxy reports Overpass down", withDocument("http://localhost:5173/", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: false, status: 502, text: async () => JSON.stringify({ error: "Overpass derzeit nicht erreichbar" }) };
  };
  const stores = await findNearbyStoresViaOverpass(48.2082, 16.3738, "Wien", fetchImpl);
  assert.deepEqual(stores, []);
  assert.equal(calls.length, 1);
}));

test("findNearbyStoresViaOverpass races direct mirrors when static hosting has no proxy", withDocument("https://static.example/", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(url);
    if (url.startsWith("https://static.example/api/stores")) {
      return { ok: false, status: 404, text: async () => "Not Found" };
    }
    if (url.includes("openstreetmap.fr")) return overpassResponse(403, "This service is only available to white-listed usages");
    if (url.includes("private.coffee")) throw new Error("offline");
    // overpass-api.de answers correctly.
    const query = decodeURIComponent(String(options.body).replace(/^data=/, ""));
    assert.match(query, /around:6000,48\.2082,16\.3738/);
    assert.match(query, /out center tags 500/);
    return overpassResponse(200, BILLA_OVERPASS_BODY);
  };

  const stores = await findNearbyStoresViaOverpass(48.2082, 16.3738, "Wien", fetchImpl);
  assert.equal(stores.length, 1);
  assert.equal(stores[0].name, "Billa");
  assert.equal(calls[0], "https://static.example/api/stores?lat=48.2082&lon=16.3738&radius=6000");
  for (const endpoint of [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter"
  ]) {
    assert.ok(calls.includes(endpoint), `expected ${endpoint} to be queried`);
  }
}));

test("parseNominatimResults converts shop results and filters unrelated or distant places", () => {
  const results = [
    {
      osm_type: "node",
      osm_id: 1,
      lat: "48.2092",
      lon: "16.3735",
      category: "shop",
      type: "supermarket",
      name: "Billa",
      address: { road: "Wollzeile", house_number: "39", postcode: "1010", city: "Wien" }
    },
    {
      osm_type: "node",
      osm_id: 2,
      lat: "48.2100",
      lon: "16.3740",
      category: "shop",
      type: "supermarket",
      name: "Spar Gourmet",
      address: { postcode: "1010", city: "Wien" }
    },
    {
      osm_type: "node",
      osm_id: 3,
      lat: "48.2092",
      lon: "16.3735",
      category: "shop",
      type: "supermarket",
      name: "Polski Sklep Multipoll",
      address: { road: "Wollzeile", postcode: "1010", city: "Wien" }
    },
    {
      osm_type: "node",
      osm_id: 4,
      lat: "48.2092",
      lon: "16.3735",
      category: "shop",
      type: "supermarket",
      name: "Billa Möbel",
      address: { road: "Wollzeile", postcode: "1010", city: "Wien" }
    },
    {
      osm_type: "node",
      osm_id: 5,
      lat: "48.2092",
      lon: "16.3735",
      category: "office",
      type: "company",
      name: "Billa Zentrale",
      address: { road: "Wollzeile", postcode: "1010", city: "Wien" }
    },
    {
      osm_type: "node",
      osm_id: 6,
      lat: "49.5000",
      lon: "16.3735",
      category: "shop",
      type: "supermarket",
      name: "Hofer",
      address: { road: "Dorfstraße", house_number: "1", postcode: "1010", city: "Wien" }
    }
  ];

  const stores = parseNominatimResults(results, 48.2082, 16.3738, 6000, "Wien");
  assert.deepEqual(stores.map((store) => store.name).sort(), ["Billa", "Spar Gourmet"]);

  const billa = stores.find((store) => store.name === "Billa");
  assert.equal(billa.address, "Wollzeile 39, 1010 Wien");
  assert.equal(billa.chain, "BILLA");
  assert.equal(billa.id, "nominatim-node-1");
  assert.ok(Math.abs(billa.distanceMeters - 113) < 6);

  const sparGourmet = stores.find((store) => store.name === "Spar Gourmet");
  assert.equal(sparGourmet.address, "1010 Wien");
  assert.equal(sparGourmet.chain, "SPAR_GOURMET");

  assert.deepEqual(parseNominatimResults(null, 48.2, 16.3, 6000, "Wien"), []);
  assert.deepEqual(parseNominatimResults([], 48.2, 16.3, 6000, "Wien"), []);
});

test("findNearbyStoresViaNominatim uses the bounded search and targeted chain queries", async () => {
  const previousDocument = globalThis.document;
  delete globalThis.document;
  try {
    const queries = [];
    const sleeps = [];
    const fetchImpl = async (url) => {
      const parsed = new URL(url);
      assert.equal(parsed.origin + parsed.pathname, "https://nominatim.openstreetmap.org/search");
      assert.equal(parsed.searchParams.get("format"), "jsonv2");
      assert.equal(parsed.searchParams.get("addressdetails"), "1");
      assert.equal(parsed.searchParams.get("bounded"), "1");
      assert.equal(parsed.searchParams.get("accept-language"), "de");
      queries.push({
        q: parsed.searchParams.get("q"),
        limit: parsed.searchParams.get("limit"),
        viewbox: parsed.searchParams.get("viewbox")
      });
      if (parsed.searchParams.get("q") === "supermarket") {
        return {
          ok: true,
          json: async () => [
            {
              osm_type: "node",
              osm_id: 1,
              lat: "48.2092",
              lon: "16.3735",
              category: "shop",
              type: "supermarket",
              name: "Billa",
              address: { road: "Wollzeile", house_number: "39", postcode: "1010", city: "Wien" }
            }
          ]
        };
      }
      if (parsed.searchParams.get("q") === "Lidl") {
        return {
          ok: true,
          json: async () => [
            {
              osm_type: "way",
              osm_id: 7,
              lat: "48.1940",
              lon: "16.3950",
              category: "shop",
              type: "supermarket",
              name: "Lidl",
              address: { road: "Landstraßer Hauptstraße", house_number: "120", postcode: "1030", city: "Wien" }
            }
          ]
        };
      }
      throw new Error(`unexpected query ${parsed.searchParams.get("q")}`);
    };

    const stores = await findNearbyStoresViaNominatim(48.2082, 16.3738, "Wien", fetchImpl, {
      chainHints: ["BILLA", "LIDL", "METRO", "LIDL"],
      sleep: async (ms) => {
        sleeps.push(ms);
      }
    });

    assert.deepEqual(queries.map((query) => query.q), ["supermarket", "Lidl"]);
    assert.deepEqual(queries.map((query) => query.limit), ["40", "20"]);
    assert.deepEqual(sleeps, [1100]);
    assert.deepEqual(stores.map((store) => store.chain).sort(), ["BILLA", "LIDL"]);
    const lidl = stores.find((store) => store.chain === "LIDL");
    assert.equal(lidl.address, "Landstraßer Hauptstraße 120, 1030 Wien");
    assert.equal(lidl.id, "nominatim-way-7");
    assert.ok(lidl.distanceMeters > 1500 && lidl.distanceMeters < 2500);

    // Viewbox covers roughly 6 km around the center (lat/lon deltas).
    const [left, top, right, bottom] = queries[0].viewbox.split(",").map(Number);
    assert.ok(left < 16.3738 && right > 16.3738);
    assert.ok(top > 48.2082 && top - 48.2082 > 0.05 && top - 48.2082 < 0.06);
    assert.ok(bottom < 48.2082);
  } finally {
    if (previousDocument !== undefined) globalThis.document = previousDocument;
  }
});

test("findNearbyStores uses Overpass results without querying Nominatim", withDocument(undefined, async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes("openstreetmap.fr")) return overpassResponse(200, BILLA_OVERPASS_BODY);
    throw new Error("offline");
  };
  const stores = await findNearbyStores(48.2082, 16.3738, "Wien", fetchImpl);
  assert.equal(stores.length, 1);
  assert.equal(stores[0].name, "Billa");
  assert.ok(urls.every((url) => !url.includes("nominatim")));
}));

test("findNearbyStores falls back to Nominatim and widens the radius when Overpass fails", withDocument(undefined, async () => {
  const urls = [];
  const nominatimQueries = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes("/api/interpreter")) return overpassResponse(502, "busy");
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "nominatim.openstreetmap.org");
    nominatimQueries.push({
      q: parsed.searchParams.get("q"),
      viewbox: parsed.searchParams.get("viewbox")
    });
    if (parsed.searchParams.get("limit") === "40" && nominatimQueries.length === 2) {
      // Second general query uses the widened 15 km viewbox and finds a Hofer.
      return {
        ok: true,
        json: async () => [
          {
            osm_type: "node",
            osm_id: 11,
            lat: "48.3000",
            lon: "16.3738",
            category: "shop",
            type: "supermarket",
            name: "Hofer",
            address: { road: "Hauptstraße", house_number: "5", postcode: "1210", city: "Wien" }
          }
        ]
      };
    }
    return { ok: true, json: async () => [] };
  };

  const stores = await findNearbyStores(48.2082, 16.3738, "Wien", fetchImpl, {
    sleep: async () => {}
  });
  assert.equal(stores.length, 1);
  assert.equal(stores[0].name, "Hofer");
  assert.equal(stores[0].chain, "HOFER");
  assert.ok(stores[0].distanceMeters > 9000 && stores[0].distanceMeters < 11000);

  // Three direct Overpass mirrors in parallel per attempt, then two Nominatim
  // searches (6 km radius, then 15 km radius).
  assert.equal(urls.filter((url) => url.includes("/api/interpreter")).length, 3);
  assert.deepEqual(nominatimQueries.map((query) => query.q), ["supermarket", "supermarket"]);
  assert.notEqual(nominatimQueries[0].viewbox, nominatimQueries[1].viewbox);
}));

test("findNearbyStoresViaNominatim aborts at once when Nominatim is unreachable", async () => {
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    throw new TypeError("Failed to fetch");
  };
  const stores = await findNearbyStoresViaNominatim(48.2082, 16.3738, "Wien", fetchImpl, {
    chainHints: ["BILLA", "LIDL", "SPAR"],
    sleep: async (ms) => {
      sleeps.push(ms);
    }
  });
  assert.deepEqual(stores, []);
  // Offline: the very first search fails, so no chain hints, no spacing waits
  // and no widened second radius are attempted.
  assert.equal(calls.length, 1);
  assert.match(calls[0], /q=supermarket/);
  assert.deepEqual(sleeps, []);
});
