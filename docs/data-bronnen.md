# Databronnen

Eerste onderzoek: 9 november 2026. Datalaag herschreven: 8 december 2026. Alle bronnen zijn getest
met een eerlijke user-agent (`Lijstig/0.1 (persoonlijk boodschappenlijstje; open source)`), zonder
account, API-sleutel of betaling.

## Uitgangspunten

- Alleen gratis bronnen, geen sleutels, geen accounts.
- `robots.txt` wordt gevolgd. Waar een site geautomatiseerde verzoeken weigert (403, login vereist),
  wordt die blokkade **niet** omzeild (geen nagebootste browser of app, geen sessietrucs).
- Maximaal 1 verzoek per seconde per server; alle resultaten gaan in een SQLite-cache.
- Waar de eigen webwinkel het toestaat, komt alles daarvandaan: prijzen van vandaag, actieprijzen
  en foto's. De open dataset van Checkjebon is bron voor ketens die dat niet toestaan, en terugval
  als een eigen bron een keer faalt.
- Ontbreekt een betrouwbare bron, dan toont de app dat. Er worden geen prijzen geschat of verzonnen.

## Bronnen per supermarkt

| Supermarkt | Assortiment (bron, ± aantal, foto's) | Aanbiedingen | Verzoeken per verversing |
|---|---|---|---|
| Albert Heijn | Checkjebon (16.200), **geen foto's** | **geen bron** | 1 (gedeeld) |
| Jumbo | jumbo.com productoverzichten (17.500), 100% foto | jumbo.com; producten uit dezelfde crawl | ± 730 + 1 + nieuwe acties |
| Lidl | Checkjebon via boodschaapje.nl (23.000), foto's alleen bij acties | lidl.nl | 1 |
| Aldi | aldi.nl categoriepagina's (2.300), 100% foto | aldi.nl | ± 200 |
| Plus | Checkjebon (16.100), **geen foto's** | **geen bron** | 1 (gedeeld) |
| Dirk | dirk.nl afdelingen en subcategorieën (7.600), 100% foto | dirk.nl | ± 140 |
| Hoogvliet | Checkjebon (7.400) + foto's uit de catalogussitemap (± 64%) | hoogvliet.nl | 2 |
| Vomar | vomar.nl product-gateway (6.400), 100% foto | **geen bron** | ± 100 |
| DekaMarkt | dekamarkt.nl afdelingen en subcategorieën (9.300), 100% foto | dekamarkt.nl | ± 140 |
| Spar | spar.nl categoriepagina's uit de sitemap (7.800), 100% foto | **geen bron** | ± 650 |

Jumbo, Dirk, DekaMarkt en Spar vallen terug op Checkjebon als hun eigen crawl mislukt; de app meldt
dat dan bij de bron. Een volledige verversing duurt ± 14 minuten (ketens parallel, per server één
verzoek per seconde).

Waarom geen eigen bron voor:

- **Albert Heijn**: ah.nl weigert geautomatiseerde verzoeken (403) en de app-API staat in robots.txt
  op `Disallow: /`. De productsitemap bevat geen foto's.
- **Plus**: de webwinkel laadt producten en acties pas met een browsersessie (`Invalid Login`
  zonder); de productsitemap bevat geen foto's.
- **Lidl**: Lidl heeft geen volledig online assortiment.
- **Hoogvliet** (prijzen): de categoriepagina's tonen alleen de eerste tien producten; de rest laadt
  via een API die zonder browser niets teruggeeft.

## Eigen bronnen in detail

| Bron | Wat | robots.txt | Verzoeken |
|---|---|---|---|
| `www.jumbo.com/producten/?offSet=N` | Volledig assortiment, 24 per pagina, met prijs, actieprijs, prijs per eenheid, foto en acties per product | expliciet toegestaan (`Allow: /producten/*?offSet=`) | ± 730 |
| `www.jumbo.com/aanbiedingen/nu` | Acties met titel, label en looptijd; de detailpagina alleen voor acties die nog niet aan producten hangen (vaak die van volgende week) | toegestaan | 1 + nieuwe acties |
| `www.dirk.nl/boodschappen/<afdeling>/<sub>` | Alle producten per subcategorie met prijs, actie en foto | `Allow: /` | ± 140 |
| `www.dekamarkt.nl/producten/<afdeling>/<sub>` | Idem (zelfde platform als Dirk) | `Allow: /` | ± 140 |
| `www.dirk.nl/aanbiedingen`, `www.dekamarkt.nl/aanbiedingen` | Acties met normale prijs, actieprijs, looptijd en producten | `Allow: /` | 1 per keten |
| `www.spar.nl/boodschappen/**` (subcategorieën uit `/sitemap/categories.xml`) | Producttegels met naam, inhoud, prijs en foto; `?p=N` toont de eerste N×36 | toegestaan (`/remote/*` wordt niet gebruikt) | ± 650 |
| `www.aldi.nl/producten/**.html` | Productlijst per categorie in `__NEXT_DATA__`, met prijs, inhoud en foto | toegestaan | ± 200 (uit de sitemap) |
| `www.aldi.nl/aanbiedingen.html` | Weekaanbiedingen met prijs, oude prijs, label en geldigheid | toegestaan | 1 |
| `gateway.vomar.nl/products?...` | Assortiment met prijs, inhoud, merk, EAN en foto | geen robots.txt op de gateway; vomar.nl staat alles toe | ± 100 |
| `hoogvliet.nl/aanbiedingen` | Acties in `__NEXT_DATA__` met label, prijs en looptijd | toegestaan | 1 |
| `hoogvliet.nl/sitemap-catalog.xml` | Productfoto per product, gekoppeld op productnaam | toegestaan | 1 |
| `www.lidl.nl/c/aanbiedingen/a10008785` | Weekaanbiedingen (prijs, oude prijs, Lidl Plus-prijs, looptijd, foto) | toegestaan | 1 |

### Checkjebon.nl — open dataset

- Repository: <https://github.com/supermarkt/checkjebon>, MIT-licentie.
- Bestand: `data/supermarkets.json` (± 10 MB), dagelijks rond 06:10 UTC bijgewerkt.
- Formaat: per supermarkt een lijst `{n: naam, l: link, p: prijs, s: inhoud}`; geen foto's, geen acties.
- Kan een dag achterlopen en is soms een (oude) actieprijs. Lijstig toont de datum van de dataset zelf.

### Afgevallen bronnen

- **AH mobiele API (`api.ah.nl`)**: werkt technisch, maar `robots.txt` zegt `Disallow: /`.
- **`www.ah.nl/bonus`**: door robots.txt toegestaan, maar de site antwoordt met 403. Niet omzeild.
- **Plus `screenservices`**: `Invalid Login` zonder browsersessie. Niet omzeild.
- **Spar-acties**: winkelgebonden, via `/remote/*` (Disallow).
- **Vomar-folder (Publitas)**: alleen paginabeelden, geen gestructureerde producten of prijzen.
- **Hoogvliet GraphQL**: geeft zonder browsersessie geen producten terug.
- **Apify-scrapers, Supermarktscanner e.d.**: betaald of geen open data.
- **Open Food Facts**: productgegevens, maar geen actuele Nederlandse winkelprijzen.

## Productfoto's

Foto's worden **niet gekopieerd of opgeslagen**: de app slaat alleen het adres op en de browser laadt de
foto rechtstreeks van de server van de supermarkt (zonder referrer, pas als de foto in beeld komt). De
rechten op de foto's blijven bij de supermarkt of het merk.

| Keten | Foto's |
|---|---|
| Jumbo, Dirk, DekaMarkt, Spar, Aldi, Vomar | het hele assortiment, uit de eigen webwinkel |
| Hoogvliet | ± 64%, uit de catalogussitemap |
| Lidl | alleen producten in de aanbieding |
| Albert Heijn, Plus | geen: beide staan geen geautomatiseerd ophalen van de webwinkel toe |

## Locatie en kaart

| Onderdeel | Bron | Gebruik |
|---|---|---|
| Kaarttegels | OpenStreetMap-tegels via Leaflet | Alleen bij het openen van de kaart, met naamsvermelding. |
| Geocoding (postcode, plaats) | PDOK Locatieserver (`api.pdok.nl/bzk/locatieserver/search/v3_1`) | Gratis, geen sleutel, CORS toegestaan, suggesties tijdens typen zijn toegestaan (bij Nominatim niet). |
| Filialen | Overpass API (OpenStreetMap) | Eén query voor heel Nederland, wekelijks. De app filtert lokaal op straal. |

Niet meegeteld als filiaal, omdat daar andere prijzen en een kleiner assortiment gelden dan in de webwinkel:
AH to go, SPAR express, SPAR city en SPAR university. Afhaalpunten tellen ook niet mee.

## Versheid en verversing

- Assortiment: elke kalenderdag opnieuw (en uiterlijk na 12 uur).
- Aanbiedingen: na 6 uur opnieuw, en altijd op de dag dat de actieweek van de keten ingaat.
- Filialen: wekelijks.
- De GitHub-workflow draait om 06:30 UTC (na de update van de open dataset), 11:30 en 16:30 UTC; de
  latere runs halen alleen op wat verlopen of mislukt is.
- Elke prijs en aanbieding wordt met bron en ophaaltijdstip opgeslagen; de app toont beide.
- Faalt een bron, dan blijft de vorige data staan (met de oude datum) en gaat de rest door.

## Logboek

- **8 december 2026**: datalaag herschreven. Jumbo, Dirk, DekaMarkt en Spar komen nu uit de eigen
  webwinkel (prijzen van vandaag en foto's), met Checkjebon als terugval; Hoogvliet krijgt foto's uit de
  sitemap.
- **8 december 2026**: Jumbo zet de producten van een actie sinds eind november in een apart blok, en
  Dirk bouwde de aanbiedingenpagina om. Beide formaten worden gelezen, met testfixtures.
- **8 december 2026**: Overpass gaf één keer een foutpagina (XML) in plaats van JSON. De vorige
  filiaaldata bleef staan; de volgende run slaagde.
