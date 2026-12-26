# BierpreisLive – Progressive Web App (PWA)

Die günstigsten aktuellen Bier-Angebote in österreichischen und deutschen Supermärkten – mit der
nächsten echten Filiale in deiner Nähe. Reine Client-seitige Web-App ohne Build-Schritt
und ohne npm-Abhängigkeiten; läuft auf jedem statischen HTTPS-Webspace und lässt sich
als App installieren.

| Hochformat (390 × 844) | Querformat (1280 × 720) |
| --- | --- |
| ![Hochformat](docs/screenshots/portrait.png) | ![Querformat](docs/screenshots/wide.png) |

Weitere Screenshots: [Querformat Smartphone](docs/screenshots/landscape-phone.png),
[Offline-Modus](docs/screenshots/offline.png),
[Nominatim-Fallback](docs/screenshots/nominatim-fallback.png).

## Funktionen

- **Live-Angebote von marktguru.at** (Österreich): durchsucht das öffentliche Web-API
  nach `Bier`, `Pils`, `Weizen`, `Märzen`, `Helles`, `Lager` und führt die Ergebnisse
  über die Angebots-ID zusammen. Der kurzlebige `x-clientkey` wird über
  `GET /api/v1/configurations/web` aktualisiert (Fallback auf die öffentlichen
  Web-Zugangsdaten).
- **Deutschland (kaufDA / Bonial + marktguru.de):** Liegt der Standort in Deutschland
  (Nominatim `country_code=de`, Fallback: Koordinaten-Check mit grobem Österreich-Umriss),
  kombiniert die App zwei Quellen parallel und führt identische Angebote zusammen:
  - **kaufDA / MeinProspekt (Bonial):** deckt über 1.500 deutsche Händler ab – u. a.
    REWE, EDEKA, E center, Marktkauf, nahkauf, PENNY, Netto (Marken-Discount & Scottie),
    Kaufland, Lidl, ALDI (Nord/Süd), NORMA, Globus, Handelshof, tegut, famila, Combi,
    HIT, V-Markt, Thomas Philipps, budni, Alnatura, Denns, METRO sowie Getränkemärkte
    (trinkgut, alldrink, Getränkewelt, Getränke Hoffmann, Hol'ab!, Fristo). Mit
    `serve.mjs` live über den Same-Origin-Proxy `/api/kaufda` (Failover auf
    `meinprospekt.de`); auf rein statischem Hosting (z. B. GitHub Pages) automatisch über
    den regionalisierten Snapshot `data/de-offers.json` (16 deutsche Regionen, per
    GitHub Action 2× täglich aktualisiert).
  - **marktguru.de:** läuft direkt per CORS im Browser mit (inkl. 5-stelliger PLZ,
    freier Lieblingsmarken-Suche und Gebindegrößen).
- **Nur Bier:** Getränke- und Biersortiment-Filter inklusive Ausschluss von Backwaren
  mit Bier-Schlagwörtern (z. B. „Weizenmehl“, „Bierteig“, „Brot“, „Gebäck“) – wie in
  der iOS- und Android-App.
- **Österreichische Handelsketten:** BILLA, BILLA PLUS, SPAR, EUROSPAR, INTERSPAR,
  SPAR Gourmet, HOFER, LIDL, PENNY, UNIMARKT, ADEG, Nah & Frisch, DENNS u. a.
- **Echte Filialen in der Nähe & Test-Standorte:** Standardmäßig bestimmt die App den
  **aktuellen GPS-Standort** (Fallback: Wien, 48.2082 / 16.3738, 1010 Wien). Über den
  Standort-Button in der unteren Leiste lassen sich zusätzlich Test-Standorte in
  Österreich (Wien, Graz, Linz, Salzburg, Innsbruck) und Deutschland (München, Berlin,
  Hamburg, Köln, Frankfurt, Passau) direkt auswählen; beim Neustart ist immer wieder
  der aktuelle Standort aktiv. Reverse-Geocoding und Filialsuche erfolgen über
  OpenStreetMap (Details siehe unten).
- **Hero-Deal + weitere Angebote:** größtes Angebot (günstigster Preis) oben,
  weitere Angebote als horizontale Leiste (Hochformat) bzw. als vollständiges Grid
  in zwei Spalten (Querformat / breite Fenster).
- **Sortierung:** „Preis“ (Stückpreis, dann Entfernung) oder „€/Liter“
  (Literpreis, dann Stückpreis) – sofortiges Umsortieren ohne Neuladen.
- **Lieblingsmarke:** kuratierte Vorschläge österreichischer & beliebter
  Supermarkt-Biermarken (plus Live-Anzahl im Angebot und freie Suche) als Favorit
  speicherbar (`bierpreislive.favoriteBrand.v1`). Die Lieblingsmarke wird bei
  marktguru.at zuerst gesucht und oben als Hero-Angebot angezeigt – günstigere
  Alternativen anderer Marken bleiben in „Weitere Angebote“ weiterhin sichtbar
  (mit Badge „Günstiger“).
- **Routing:** Tippen auf Kopfzeile oder Angebotskarte öffnet Google Maps mit
  Routendetails zur Filiale; ohne echte Filiale wird eine Standortsuche (Kette + Ort)
  geöffnet.
- **Animierter Bier-Hintergrund:** Canvas mit Blasen und Schaumkrone, pausiert bei
  `prefers-reduced-motion` und im inaktiven Tab.
- **Installierbar (PWA):** Web-Manifest (`standalone`, Icons 192/512, maskable Icon,
  Apple-Touch-Icon, Favicon), Service Worker mit Offline-Shell und Cache-Fallback.
- **Offline:** zuletzt erfolgreich geladene Angebote werden in `localStorage`
  (`bierpreislive.cache.v1`) gespeichert und bei Offline-Start sofort mit Hinweis
  „Offline – zuletzt geladene Angebote von HH:MM“ angezeigt. Nach Wiederverbindung
  aktualisiert die App automatisch bzw. über den Aktualisieren-Button.
- **Barrierefreiheit:** Fokusführungen, `aria-pressed` für Sortier-Pills,
  `aria-live`-Statusmeldung, sichtbare Fokusringe, reduzierte Bewegung.

## Schnellstart

Voraussetzungen: Node.js ≥ 18 (entwickelt und getestet mit Node 26) – oder jeder
andere statische Webserver.

```bash
cd BierpreisLivePWA
npm start                # entspricht: node serve.mjs
# → http://127.0.0.1:5173
```

`serve.mjs` ist ein abhängigkeitsfreier Entwicklungsserver mit drei Aufgaben:

1. Ausliefern der statischen Dateien (inkl. korrekter MIME-Typen, u. a.
   `application/manifest+json` für `.webmanifest`), `Cache-Control: no-cache`.
2. Same-Origin-Proxy `GET /api/stores?lat=…&lon=…&radius=…` für die Overpass-Abfrage
   (setzt einen echten `User-Agent`, fragt die Overpass-Spiegel parallel ab und
   beantwortet Anfragen bei einem Ausfall bis zu 3 Minuten lang sofort mit HTTP 502).
3. Same-Origin-Proxy `GET /api/kaufda?q=…&lat=…&lon=…` für die deutsche kaufDA-
   Angebotssuche (mit automatischem Failover auf `meinprospekt.de`).

Konfiguration über Umgebungsvariablen: `PORT` (Standard `5173`), `HOST`
(Standard `127.0.0.1`; z. B. `HOST=0.0.0.0` für Zugriff vom Smartphone im WLAN).

Zum reinen Ansehen der App genügt auch ein beliebiger Static-Host:

```bash
python3 -m http.server 5173
```

Dann fehlt der `/api/stores`-Proxy; die App versucht die Overpass-Spiegel direkt und
wechselt andernfalls automatisch auf die Nominatim-Suche (siehe unten).

## Deployment

Alle Pfade im Projekt sind relativ (`./`), `start_url` und `scope` im Manifest sind
`./`. Die Dateien können daher unverändert im Wurzelverzeichnis oder in einem
Unterpfad eines statischen HTTPS-Hostings liegen (GitHub Pages, Netlify, Cloudflare
Pages, eigener Webserver). Der Service Worker und die Installation als PWA setzen
HTTPS voraus (`localhost` / `127.0.0.1` funktionieren ausgenommen).

Hinweis: Ohne `serve.mjs` (z. B. auf GitHub Pages) gibt es keinen `/api/stores`-Proxy.
Die Filialsuche funktioniert dann über die direkt angesprochenen Overpass-Spiegel
(bestenfalls) und den Nominatim-Fallback (zuverlässig). Für die beste Erfahrung den
kleinen Node-Server hinter einem Reverse Proxy mit HTTPS betreiben.

## Filialsuche: Datenquellen und Reihenfolge

Alle Kartendaten stammen von OpenStreetMap (ODbL). Die App verwendet keine API-Keys
und keine kostenpflichtigen Dienste.

1. **Geolocation** → Land über Reverse-Geocoding (`AT` oder `DE`); außerhalb beider
   Länder oder abgelehnt: Wien (48.2082, 16.3738).
2. **Reverse-Geocoding** über Nominatim (`/reverse`, `accept-language=de`) für Ort und
   Postleitzahl (Fallback: `1010 Wien`).
3. **Overpass** (`shop=supermarket|beverages|convenience`, `around:6000`, `out center tags 500`):
   - Mit `serve.mjs`: über den Same-Origin-Proxy `/api/stores`. Der Proxy fragt drei
     Overpass-Spiegel parallel ab, bricht nach 4,5 s ab und cached einen Ausfall
     3 Minuten lang (schnelles 502).
   - Ohne Proxy (rein statisches Hosting): direkte parallele Abfrage der Spiegel aus
     dem Browser (5 s Abbruch). Manche Spiegel lehnen Browser-Anfragen ohne eigenen
     `User-Agent` ab (CORS) – das ist erwartet und wird abgefangen.
   - Übernimmt nur Filialen bekannter österreichischer Ketten, filtert Möbel-/
     Kaufhaus-Treffer und dedupliziert nach Standort.
4. **Nominatim-Suche als Live-Fallback**, wenn Overpass nicht erreichbar ist oder
   nichts liefert:
   - Eine allgemeine, auf den Radius begrenzte Suche `q=supermarket&limit=40`
     (`viewbox` + `bounded=1`, `addressdetails=1`, `jsonv2`).
   - Für Ketten, die aktuell Angebote haben, aber noch nicht gefunden wurden, je eine
     gezielte Suche (z. B. `q=Lidl`, `q=ADEG`), maximal eine Anfrage pro Sekunde
     (`NOMINATIM_REQUEST_SPACING_MS = 1100`). Ketten ohne verbrauchernahe Filialen
     (METRO, TRANSGOURMET, DM, Müller) werden übersprungen.
   - Nur `category=shop` mit `type` in `supermarket|convenience|beverages` und bekannte
     Ketten; optional erweiterter Radius (15 km), falls im 6-km-Radius nichts liegt.
   - Ist Nominatim nicht erreichbar, bricht die Suche sofort ab (keine unnötigen
     Wartezeiten offline).
5. **Angebots-Matching:** Jedes Angebot wird der nächstgelegenen Filiale derselben
   Kette zugeordnet; gibt es keine, erscheint ein Fallback-Hinweis
   („Filialangebot – KETTE nicht in Ihrer Nähe (Ort)“) bzw. der Herausgebername.

## PWA / Offline-Verhalten

- **`manifest.webmanifest`**: Name/Kurzname „BierpreisLive“, `lang: de-AT`,
  `display: standalone`, Theme `#f7f0df`, Hintergrund `#b85c05`, Icons
  `icons/icon-192-v2.png`, `icons/icon-512-v2.png`, `icons/icon-maskable-512-v2.png`
  (erzeugt aus dem iOS-App-Icon).
- **`sw.js`** (`bierpreislive-v7`): precacht die App-Shell (HTML, CSS, JS, Manifest,
  Icons), holt same-origin GET-Anfragen network-first mit Cache-Update und fällt bei
  Netzfehlern auf den Cache zurück; Navigationen liefern offline das gecachte
  `index.html`. `/api/*`-Endpunkte (`/api/stores`, `/api/kaufda`) werden nie gecacht.
- **Offline-Start:** Die App erkennt `navigator.onLine === false`, zeigt sofort die
  gecachten Angebote und den Hinweis an. Schlägt das Laden trotz vermeintlicher
  Verbindung fehl (z. B. Captive Portal), greift sie nach dem Fehlschlag auf denselben
  Cache zurück.
- **Kein HTTP-Cache für Live-Daten:** Alle API-Aufrufe (marktguru, Overpass, Nominatim)
  verwenden `cache: "no-store"`, damit ein Offline-Neuladen keine veralteten
  API-Antworten aus dem Browser-Cache als „frisch“ wertet.
- **Installation:** Chrome/Edge: Installationssymbol in der Adressleiste oder
  „App installieren“; Safari (macOS/iOS): „Zum Dock hinzufügen“ / „Zum Home-Bildschirm“;
  Firefox: unterstützt installierbare PWAs auf Desktop inzwischen ebenfalls.

## Tests

```bash
npm test                 # entspricht: node --test tests/*.test.mjs
```

58 Tests (alle grün, inkl. Deutschland-Unterstützung mit kaufDA + marktguru.de und Standort-Auswahl):

- `tests/beer-service.test.mjs` (20 Tests): Preis-/Literpreis-Erkennung, Ketten-
  Klassifizierung, Angebotsnamen, Formatierung, marktguru-Parsing, Filial-Matching
  inkl. Fallbacks und abgelaufener Angebote, Sortierlogik (inkl. stabiler
  Gleichstands-Reihenfolge), Backwaren-Filter, PLZ-Auflösung, Web-Config-Extraktion,
  Credential-Refresh und Live-Suche.
- `tests/location-service.test.mjs` (15 Tests): Haversine, Österreich-Grenzen,
  Overpass-Parsing, Standortauflösung, Nominatim-Reverse, Proxy-/Spiegel-Verhalten
  (Proxy bevorzugt, kein Direktversuch bei 502, paralleler Spiegel-Wettlauf ohne
  Proxy), `parseNominatimResults` (Filter, Adressformat, Distanz), gezielte
  Ketten-Suchen mit Abstand, Radius-Erweiterung, sofortiger Abbruch bei nicht
  erreichbarem Nominatim.

Zusätzlich wurde die App in echtem Chrome (Headless via Playwright-core, Profil ohne
Inkognito-Modus) gegen `serve.mjs` geprüft; Ergebnisse und Screenshots liegen unter
`docs/verify-report.json` und `docs/screenshots/`.

Geprüfte Szenarien (Wien, 48.2082 / 16.3738, 18.12.2026):

- Start mit echten Live-Angeboten: Top-Deal „Schwechater Bier, 0,49 €“ bei einer echten
  nahen SPAR-Filiale („Wollzeile 39, 1010 Wien“, 375 m), 61 gematchte Deals, davon 48
  mit echter Filiale; 5 sichtbare Karten in der Hochformat-Leiste, 24 im Grid.
- Sortier-Pills: „€/Liter“ und zurück zu „Preis“ – `aria-pressed` wechselt, Reihenfolge
  ändert sich zwischen den Modi und ist nach dem Zurückschalten wieder identisch.
- Routing-Klick öffnet Google Maps mit den Filialkoordinaten.
- Manifest: HTTP 200, `application/manifest+json`, keine Manifest-Fehler; im
  nicht-inkognito Profil meldet `Page.getInstallabilityErrors` keine Fehler.
- Service Worker: registriert, aktiv, kontrolliert die Seite; Cache
  `bierpreislive-v1` mit 13 Shell-Ressourcen.
- Layouts: 390 × 844 (Hochformat), 1280 × 720 (zwei Spalten, 560 px + 584 px, 24
  Karten), 844 × 390 (Querformat Smartphone).
- Offline-Neuladen: Seite lädt in ~0,2 s aus dem Service-Worker-Cache, zeigt die
  gecachten Deals inkl. echter Filialen und den Offline-Hinweis; nach dem
  Wiederverbinden und Aktualisieren verschwindet der Hinweis.
- Static-Hosting-Simulation ( `/api/stores` → 404): Overpass-Spiegel werden versucht,
  danach übernimmt der Nominatim-Fallback (Top-Deal bei Interspar, Gigergasse 1030 Wien,
  833 m). Dabei meldet der Browser erwartete CORS-/404-Fehler der externen Overpass-
  Spiegel; die App selbst wirft keine Fehler.

## Projektstruktur

```text
BierpreisLivePWA/
├── index.html                 App-Shell
├── manifest.webmanifest       Web-App-Manifest
├── sw.js                      Service Worker (Offline-Shell)
├── serve.mjs                  Statischer Server + /api/stores-Overpass-Proxy
├── package.json               Scripts start/test, type: module
├── css/styles.css             Layout, Theme, Compact/Wide-Breakpoints, Safe Areas
├── js/
│   ├── app.js                 Zustand, Cache, Rendering, Events, SW-Registrierung
│   ├── beer-service.js        marktguru-API, Parsing, Ketten, Matching, Sortierung
│   ├── location-service.js    Geolocation, Nominatim, Overpass-Proxy/Spiegel/Fallback
│   └── background.js          Animierter Bier-Canvas-Hintergrund
├── icons/                     PWA- und Apple-Icons (aus dem iOS-App-Icon abgeleitet)
├── tests/                     Node-Tests (node --test)
└── docs/                      Verifikationsbericht + Screenshots
```

## Hinweise und Grenzen

- **Overpass-Spiegel sind unzuverlässig:** Die öffentlichen Overpass-Instanzen waren
  während der Entwicklung wiederholt nicht erreichbar (HTTP 502, Timeouts, CORS).
  Deshalb gibt es den Nominatim-Fallback und im `serve.mjs` einen parallelen
  Spiegel-Wettlauf mit kurzem Timeout. Ist Overpass verfügbar, liefert der Proxy
  innerhalb von ~1 s echte Filialdaten (inkl. kleiner Ketten wie ADEG); ist es nicht
  verfügbar, zeigt die App nach wenigen Sekunden Nominatim-Ergebnisse.
- **Nominatim-Nutzungsbedingungen:** max. 1 Anfrage/Sekunde und identifizierender
  `User-Agent`. Die App hält den Abstand ein und sendet `BierpreisLive/1.0 (Web)`;
  Browser lassen das Setzen des `User-Agent`-Headers nicht zu (dort sendet der Browser
  seinen eigenen). Für stark frequentierte öffentliche Deployments empfiehlt sich ein
  eigener Proxy/Cache.
- **marktguru-API:** inoffizielle Nutzung des öffentlichen Web-Endpunkts von
  marktguru.at; Änderungen an API oder Zugangsdaten können die Angebotssuche
  beeinträchtigen. Die App fällt bei Fehlern auf den letzten Cache zurück.
- **Google Maps:** Routing öffnet `https://www.google.com/maps/dir/?api=1&destination=…`
  in einem neuen Tab; im ersten Lauf kann Google eine Consent-Seite vorschalten (im
  Test beobachtet, Weiterleitung auf das Routenziel ist darin enthalten).
- **Keine Bilderzeugung:** Die Icons wurden aus
  `../BierpreisLive/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png` skaliert
  (192/512, maskable mit Safe-Zone, 180 Apple-Touch, 32 Favicon).
- **Kein Backend-Zwang:** Die App ist vollständig statisch; `serve.mjs` ist optional und
  dient nur dem Komfort (Overpass-Proxy) bzw. der lokalen Entwicklung.

## Verwandte Projekte

- `../BierpreisLive` – native iOS-App (SwiftUI), Quelle des Icons und Referenz für
  Features und Texte.
- `../BierpreisLiveAndroid` – native Android-App (Kotlin/Compose).
