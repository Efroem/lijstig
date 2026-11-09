# Plan Lijstig

Boodschappenlijstje met prijsvergelijking tussen Nederlandse supermarkten. Onderzoek naar de data staat in
[docs/data-bronnen.md](docs/data-bronnen.md).

## Stack

- **Vite + React + TypeScript**, als statische single-page app. Geen server nodig: gratis te hosten op
  GitHub Pages, Cloudflare Pages of Netlify, zonder koude starts of limieten die geld kosten.
- **Datapipeline in Node (TypeScript, `tsx`)** met één adapter per supermarkt. De pipeline schrijft naar
  een **SQLite-prijscache** (`node:sqlite`, ingebouwd in Node 24, dus geen native build op Windows) en
  exporteert daaruit compacte JSON-bestanden per keten naar `public/data/`.
- De app laadt alleen de bestanden van de ketens die aanstaan en binnen de straal liggen, en doet zoeken,
  matchen en rekenen in de browser. Filters werken daardoor direct, zonder netwerkverzoek.
- **Leaflet + OpenStreetMap** voor de kaart, **PDOK Locatieserver** voor postcode en plaatsnaam,
  **Overpass** (alleen in het ververs-script) voor de filialen.
- **Vitest** voor tests.

Waarom geen Next.js met een server: een server met SQLite gratis en blijvend hosten is het wankelste
onderdeel; met een statische export vervalt dat probleem en blijft SQLite de cache van de pipeline.

## Datamodel (kern)

- `Product`: keten, id, naam, merk, inhoud (tekst + genormaliseerd naar g / ml / stuks), prijs, link, bron, tijdstip.
- `Aanbieding`: keten, titel, mechanisme (vaste actieprijs, X voor Y, X+Y gratis, 2e halve prijs, % korting),
  origineel label, geldig van/tot, gekoppelde producten, bron, tijdstip.
- `Filiaal`: keten, naam, adres, coördinaten (OpenStreetMap).

## Rekenregels

- Per lijstregel kiest de matcher per keten één product; bij een onzekere match kiest de gebruiker zelf.
- Zijn de verpakkingen gelijk, dan wordt op prijs vergeleken. Verschillen ze, dan op eenheidsprijs
  (per kg, liter of stuk), omgerekend naar één referentiehoeveelheid zodat totalen optelbaar blijven.
  Het kassabedrag wordt er apart bij getoond als het afwijkt.
- Acties worden doorgerekend op het ingestelde aantal (1+1 gratis telt pas bij 2 stuks).
- Winkelverdeling: goedkoopste per product, alles bij één winkel, of maximaal N winkels (uitputtend
  zoeken over alle combinaties; bij tien ketens is dat klein).

## Stappen

1. Verticale slice: Checkjebon-bron, AH en Jumbo, zoeken met autocomplete, lijst, prijsvergelijking.
2. Overige ketens (Checkjebon) en eigen adapters voor Aldi en Vomar.
3. Aanbiedingen: Aldi, Dirk, Dekamarkt, Jumbo, Hoogvliet, Lidl; weergave "Aanbiedingen deze week".
4. Locatie, straal, kaart en filialen.
5. Winkelverdeling met drie weergaven.
6. Tests, browsertest op mobiel en desktop, README, deploy-workflow.

## Bekende gaten (geen betrouwbare, toegestane bron)

- **Aanbiedingen van Albert Heijn (Bonus), Plus, Spar en Vomar** zijn niet netjes op te halen
  (zie data-bronnen.md). De app toont bij die ketens "geen aanbiedingendata" en rekent met de gewone prijs.
- Lidl heeft geen volledig online assortiment; prijzen komen via een dataset van derden.
