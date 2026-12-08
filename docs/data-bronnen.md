# Databronnen — onderzoek en keuze

Peildatum onderzoek: 9 november 2026. Alle bronnen zijn getest met een eerlijke user-agent
(`Lijstig/0.1 (persoonlijk boodschappenlijstje; open source)`), zonder account, API-sleutel of betaling.

## Uitgangspunten

- Alleen gratis bronnen, geen sleutels, geen accounts.
- `robots.txt` wordt gevolgd. Waar een site geautomatiseerde verzoeken weigert (403, login vereist),
  wordt die blokkade **niet** omzeild (geen nagebootste browser of app, geen sessietrucs).
- Maximaal 1 verzoek per seconde per host, alle resultaten gaan in een SQLite-cache.
- Ontbreekt een betrouwbare bron, dan toont de app dat. Er worden geen prijzen geschat of verzonnen.

## Samenvatting per supermarkt

| Supermarkt | Assortimentsprijzen | Aanbiedingen | Opmerking |
|---|---|---|---|
| Albert Heijn | Checkjebon (± 16.200 producten) | **geen bron** | `www.ah.nl` geeft 403 op geautomatiseerde verzoeken; `api.ah.nl/robots.txt` is `Disallow: /`. Bonus kan dus niet netjes worden opgehaald. |
| Jumbo | Checkjebon (± 17.200) | jumbo.com (ingebedde paginadata) | Overzicht + detailpagina per actie (gekoppelde producten). |
| Lidl | Checkjebon, via boodschaapje.nl (± 22.000, incl. non-food) | lidl.nl (ingebedde paginadata) | Lidl heeft geen volledig online assortiment; inhoud ontbreekt vaak. |
| Aldi | aldi.nl categoriepagina's (eigen adapter) | aldi.nl aanbiedingenpagina | Checkjebon heeft voor Aldi momenteel 0 producten. |
| Plus | Checkjebon (± 16.100) | **geen bron** | Actielijst zit achter een OutSystems-schermservice die zonder sessie `Invalid Login` (403) geeft. |
| Dirk | Checkjebon (± 7.400) | dirk.nl (ingebedde paginadata) | Actie bevat normale prijs en actieprijs per product. |
| Hoogvliet | Checkjebon (± 7.400) | hoogvliet.nl (ingebedde paginadata) | Site is verhuisd van hoogvliet.com naar hoogvliet.nl. |
| Vomar | gateway.vomar.nl (eigen adapter, volledig assortiment met EAN) | **geen bron** | Checkjebon heeft maar ± 900 Vomar-producten. Folder staat alleen als afbeeldingen op Publitas. |
| Dekamarkt | Checkjebon (± 10.700) | dekamarkt.nl (ingebedde paginadata) | Zelfde platform als Dirk. |
| Spar | Checkjebon (± 7.700) | **geen bron** | Acties zijn winkelgebonden en lopen via `/remote/*`, dat in robots.txt is uitgesloten. |

## Onderzochte bronnen

### 1. Checkjebon.nl — open dataset (gekozen als basis voor assortimentsprijzen)

- Repository: <https://github.com/supermarkt/checkjebon>, MIT-licentie.
- Bestand: `data/supermarkets.json` (± 10 MB), dagelijks bijgewerkt (laatste commit 9 nov 2026 06:09 UTC).
- Formaat: per supermarkt een lijst `{n: naam, l: link, p: prijs, s: inhoud}`.
- Dekking nu: AH, Jumbo, Lidl (via boodschaapje.nl), Plus, Dirk, Hoogvliet, Dekamarkt, Spar, Poiesz;
  Vomar onvolledig (887), Aldi en Ekoplaza leeg.
- Beperkingen:
  - Geen actie-informatie. De prijs is de prijs die de webwinkel toonde op het moment van ophalen.
    Vergelijking met de Dirk-aanbiedingen laat zien dat dit meestal de normale prijs is, maar soms een
    (oude) actieprijs of een prijs van een paar dagen terug.
  - Jumbo en Lidl hebben vaak geen apart inhoud-veld; de inhoud staat dan in de productnaam (wordt geparsed).
  - Het is een bron van derden: Checkjebon haalt de prijzen zelf bij de webwinkels op. Lijstig belast de
    supermarktsites hiervoor dus niet, maar is afhankelijk van de kwaliteit van die dataset.
- Gebruik: één download per dag van `raw.githubusercontent.com`, tijdstip van de dataset uit de GitHub-commit.

### 2. Eigen adapters op openbare pagina's van de supermarkten

| Bron | Wat | robots.txt | Verzoeken per verversing |
|---|---|---|---|
| `www.aldi.nl/producten/**.html` | Volledige productlijst per categorie in `__NEXT_DATA__` (`algoliaState`), incl. prijs, inhoud, doorgestreepte prijs | toegestaan (alleen `?filters` e.d. uitgesloten) | ± 200 (uit de sitemap) |
| `www.aldi.nl/aanbiedingen.html` | ± 190 weekaanbiedingen met prijs, oude prijs, label en geldigheid | toegestaan | 1 |
| `gateway.vomar.nl/departments`, `/products?departmentNumber=&mainGroupNumber=&pageSize=1000` | Assortiment met prijs, inhoud, eenheid, merk, EAN | geen robots.txt op de gateway; vomar.nl staat alles toe | ± 100 |
| `www.jumbo.com/aanbiedingen/nu` + `/aanbiedingen/<slug>/<id>` | Acties (titel, label als "2 voor 3,99", looptijd) en op de detailpagina de gekoppelde producten met prijs | toegestaan | 1 + aantal nieuwe acties (± 150 per week) |
| `www.dirk.nl/aanbiedingen` | ± 120 acties met normale prijs, actieprijs, looptijd, producten | `Allow: /` | 1 |
| `www.dekamarkt.nl/aanbiedingen` | ± 80 acties, zelfde structuur als Dirk | `Allow: /` | 1 |
| `hoogvliet.nl/aanbiedingen` | ± 150 acties in `__NEXT_DATA__` met label, prijs, looptijd | toegestaan | 1 |
| `www.lidl.nl/c/aanbiedingen/a10008785` | Weekaanbiedingen in `data-grid-data` (prijs, oude prijs, Lidl Plus-prijs, looptijd) | toegestaan (zoek- en pagineer-parameters zijn uitgesloten en worden niet gebruikt) | 1 |

### 3. Afgevallen bronnen

- **AH mobiele API (`api.ah.nl`)** — werkt technisch (anoniem token), maar `robots.txt` zegt `Disallow: /`. Niet gebruikt.
- **`www.ah.nl/bonus`** — door robots.txt toegestaan, maar de site antwoordt met 403 (botbeveiliging). Niet omzeild.
- **Plus `screenservices`** — `Invalid Login` zonder browsersessie. Niet omzeild.
- **Spar-acties** — winkelgebonden, via `/remote/*` (Disallow).
- **Vomar-folder (Publitas)** — alleen paginabeelden, geen gestructureerde producten of prijzen.
- **Jumbo mobiele API, supermarktconnector, AppiePy** — verouderd of gebaseerd op de afgeschermde app-API's.
- **Apify-scrapers, Supermarktscanner e.d.** — betaald of geen open data.
- **Open Food Facts** — bevat productgegevens, maar geen betrouwbare actuele Nederlandse winkelprijzen.

## Locatie en kaart

| Onderdeel | Bron | Gebruik |
|---|---|---|
| Kaarttegels | OpenStreetMap-tegels via Leaflet | Alleen bij het openen van de kaart, met naamsvermelding. |
| Geocoding (postcode, plaats) | PDOK Locatieserver (`api.pdok.nl/bzk/locatieserver/search/v3_1`) | Gratis, geen sleutel, CORS toegestaan, suggesties tijdens typen zijn toegestaan (bij Nominatim niet). |
| Filialen | Overpass API (OpenStreetMap) | Eén query voor heel Nederland in het ververs-script (± 4.000 filialen, duurt ± 3 minuten), wekelijks. De app filtert daarna lokaal op straal; er gaat tijdens gebruik geen verzoek naar Overpass. |

Niet meegeteld als filiaal, omdat daar andere prijzen en een kleiner assortiment gelden dan in de webwinkel:
AH to go, SPAR express, SPAR city en SPAR university. Afhaalpunten tellen ook niet mee.

## Versheid en verversing

- Assortimentsprijzen: dagelijks.
- Aanbiedingen: dagelijks, en altijd op de dag dat de actieweek van de keten ingaat
  (ma: Lidl, Aldi · wo: Jumbo, Dirk, Hoogvliet · zo: Dekamarkt).
- Filialen: wekelijks.
- Elke prijs en elke aanbieding wordt met bron en ophaaltijdstip opgeslagen; de app toont beide.
- Faalt een bron, dan blijft de vorige data uit de cache staan (met de oude datum) en gaat de rest gewoon door.

## Productfoto's

Foto's worden **niet gekopieerd of opgeslagen**: de app slaat alleen het adres op en de browser laadt de
foto rechtstreeks van de server van de supermarkt (zonder referrer, pas als de foto in beeld komt). De
rechten op de foto's blijven bij de supermarkt of het merk.

| Bron | Foto's voor |
|---|---|
| aldi.nl (Scene7, klein formaat) | hele Aldi-assortiment en Aldi-aanbiedingen |
| vomar.nl (bestandsserver van de site) | hele Vomar-assortiment |
| web-fileserver.dirk.nl / .dekamarkt.nl | producten in de aanbieding bij Dirk en DekaMarkt |
| jumbo.com | producten in de aanbieding bij Jumbo |
| hoogvliet.nl, lidl.nl | aanbiedingen |

De open dataset van Checkjebon bevat geen foto's. Producten van AH, Plus en Spar, en het gewone
assortiment van Jumbo, Lidl, Dirk, Hoogvliet en DekaMarkt, hebben daarom geen foto, tenzij ze in de
aanbieding zijn. De app toont dan een neutraal vlak.

## Logboek

- **8 december 2026**: Dirk heeft de aanbiedingenpagina omgebouwd (andere veldnamen, actie-id als
  tekst). De adapter leest nu beide formaten; er is een testfixture van het nieuwe formaat.
- **8 december 2026**: Overpass gaf één keer een foutpagina (XML) in plaats van JSON. De vorige
  filiaaldata bleef staan; de volgende run slaagde.
