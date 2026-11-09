# Lijstig

Boodschappenlijstje dat per product laat zien bij welke Nederlandse supermarkt je het het voordeligst koopt,
met lopende aanbiedingen, een locatiefilter met kaart en een verdeling over winkels.

> Status: de app werkt lokaal, maar het resultaatscherm en het aanbiedingenscherm zijn nog niet in de
> browser nagelopen en de deploy-workflow ontbreekt nog. Zie "Nog te doen".

## Installeren en starten

Vereist: Node.js 24 of nieuwer.

```bash
npm install
```

```bash
npm start
```

`npm start` haalt de eerste keer de prijsdata op (een paar minuten) en start daarna de app op
<http://localhost:5173>. Is de data ouder dan zes uur, dan wordt die op de achtergrond ververst.

## Data verversen

```bash
npm run data:refresh
```

Ververst alleen wat verlopen is: prijzen en aanbiedingen na 20 uur, filialen na een week. Aanbiedingen
worden altijd opnieuw opgehaald op de dag dat de actieweek van een keten ingaat. Opties:

- `npm run data:refresh -- --force` haalt alles opnieuw op
- `npm run data:refresh -- --only=offers` alleen aanbiedingen (ook: `products`, `stores`)
- `npm run data:refresh -- --chains=aldi,vomar` alleen deze ketens

Voor een dagelijkse verversing kun je dit commando inplannen (Windows Taakplanner of cron). De data komt in
`data/cache.sqlite` (cache met bron en tijdstip per prijs) en wordt geëxporteerd naar `public/data/`.

## Testen

```bash
npm test
```

163 tests voor productmatching, actieprijzen, winkelverdeling, eenheidsprijzen, de parsers per supermarkt
en de cache.

## Hoe het werkt

- **Stack**: Vite + React + TypeScript als statische app; de datapipeline draait in Node en schrijft naar
  SQLite. Onderbouwing staat in [plan.md](plan.md).
- **Adapters**: één module per supermarkt in `pipeline/adapters/`, achter één interface. Faalt een bron, dan
  blijft de vorige data staan en gaat de rest door.
- **Netjes ophalen**: eerlijke user-agent, `robots.txt` wordt gecontroleerd, één verzoek per seconde per host.
- **Rekenregels**: gelijke verpakkingen worden op prijs vergeleken, verschillende op eenheidsprijs. Acties
  worden doorgerekend op het ingestelde aantal.

Het onderzoek naar de bronnen staat in [docs/data-bronnen.md](docs/data-bronnen.md).

## Beperkingen per supermarkt

| Supermarkt | Prijzen | Aanbiedingen |
|---|---|---|
| Albert Heijn | Checkjebon.nl | Geen bron: ah.nl weigert geautomatiseerde verzoeken en de app-API is in robots.txt uitgesloten |
| Jumbo | Checkjebon.nl | jumbo.com; acties die alleen online gelden tellen niet mee |
| Lidl | Checkjebon.nl (via boodschaapje.nl), inhoud ontbreekt vaak, bevat ook non-food | lidl.nl, alleen wat op de overzichtspagina staat |
| Aldi | aldi.nl; niet het hele winkelassortiment staat online | aldi.nl |
| Plus | Checkjebon.nl | Geen bron: de actielijst vereist een browsersessie |
| Dirk | Checkjebon.nl | dirk.nl |
| Hoogvliet | Checkjebon.nl | hoogvliet.nl; een groepsactie staat als één actieproduct in de lijst |
| Vomar | vomar.nl (volledig assortiment) | Geen bron: de folder bestaat alleen uit afbeeldingen |
| DekaMarkt | Checkjebon.nl | dekamarkt.nl |
| Spar | Checkjebon.nl | Geen bron: acties zijn winkelgebonden en in robots.txt uitgesloten |

Verder:

- Checkjebon-prijzen kunnen een dag achterlopen en zijn soms een (oude) actieprijs.
- Prijzen zijn landelijke webwinkelprijzen; een filiaal kan afwijken.
- AH to go, SPAR express, SPAR city en SPAR university tellen niet als filiaal.
- Filialen komen uit OpenStreetMap en kunnen onvolledig zijn.

## Nog te doen

- Resultaatscherm (drie weergaven) en aanbiedingenscherm in de browser nalopen, op mobiel en desktop.
- Gratis deployen: de build is statisch (`npm run build` → `dist/`) en past op GitHub Pages, Cloudflare
  Pages of Netlify. Een workflow die dagelijks de data ververst en publiceert is nog niet geschreven.
