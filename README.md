# Lijstig

Boodschappenlijstje dat per product laat zien bij welke Nederlandse supermarkt je het het voordeligst koopt,
met lopende aanbiedingen, een locatiefilter met kaart en een verdeling over winkels.

**Live:** <https://efroem.github.io/lijstig/> (elke ochtend ververst via GitHub Actions)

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

Ververst alleen wat verlopen is: het assortiment elke dag, aanbiedingen na 6 uur en op de dag dat de
actieweek van een keten ingaat, filialen na een week. Een volledige verversing duurt ± 14 minuten. Opties:

- `npm run data:refresh -- --force` haalt alles opnieuw op
- `npm run data:refresh -- --only=offers` alleen aanbiedingen (ook: `products`, `stores`)
- `npm run data:refresh -- --chains=aldi,vomar` alleen deze ketens

Voor een dagelijkse verversing kun je dit commando inplannen (Windows Taakplanner of cron). De data komt in
`data/cache.sqlite` (cache met bron en tijdstip per prijs) en wordt geëxporteerd naar `public/data/`.

## Testen

```bash
npm test
```

Tests voor productmatching, actieprijzen, winkelverdeling, eenheidsprijzen, de parsers per supermarkt
en de cache.

## Hoe het werkt

- **Stack**: Vite + React + TypeScript als statische app; de datapipeline draait in Node en schrijft naar
  SQLite. Onderbouwing staat in [plan.md](plan.md).
- **Bronnen**: één module per supermarkt in `pipeline/chains/`, achter één interface. Waar het mag komt
  alles uit de eigen webwinkel (prijzen van vandaag en foto's); anders, of als die bron faalt, uit de open
  dataset van Checkjebon. Faalt een bron helemaal, dan blijft de vorige data staan en gaat de rest door.
- **Netjes ophalen**: eerlijke user-agent, `robots.txt` wordt gecontroleerd, één verzoek per seconde per host.
- **Rekenregels**: gelijke verpakkingen worden op prijs vergeleken, verschillende op eenheidsprijs. Acties
  worden doorgerekend op het ingestelde aantal.

Het onderzoek naar de bronnen staat in [docs/data-bronnen.md](docs/data-bronnen.md).

## Beperkingen per supermarkt

| Supermarkt | Prijzen en foto's | Aanbiedingen |
|---|---|---|
| Albert Heijn | Checkjebon.nl; geen foto's (ah.nl staat geen geautomatiseerd ophalen toe) | Geen bron: ah.nl weigert geautomatiseerde verzoeken en de app-API is in robots.txt uitgesloten |
| Jumbo | jumbo.com, met foto's | jumbo.com; acties die alleen online gelden tellen niet mee |
| Lidl | Checkjebon.nl (via boodschaapje.nl), inhoud ontbreekt vaak; foto's alleen bij acties | lidl.nl, alleen wat op de overzichtspagina staat |
| Aldi | aldi.nl, met foto's; niet het hele winkelassortiment staat online | aldi.nl |
| Plus | Checkjebon.nl; geen foto's (plus.nl vereist een browsersessie) | Geen bron: de actielijst vereist een browsersessie |
| Dirk | dirk.nl, met foto's | dirk.nl |
| Hoogvliet | Checkjebon.nl; foto's voor ± 64% uit de sitemap | hoogvliet.nl; een groepsactie staat als één actieproduct in de lijst |
| Vomar | vomar.nl, met foto's | Geen bron: de folder bestaat alleen uit afbeeldingen |
| DekaMarkt | dekamarkt.nl, met foto's | dekamarkt.nl |
| Spar | spar.nl, met foto's | Geen bron: acties zijn winkelgebonden en in robots.txt uitgesloten |

Verder:

- Prijzen uit Checkjebon (AH, Plus, Lidl, Hoogvliet) kunnen een dag achterlopen en zijn soms een (oude) actieprijs.
- Prijzen zijn landelijke webwinkelprijzen; een filiaal kan afwijken.
- AH to go, SPAR express, SPAR city en SPAR university tellen niet als filiaal.
- Filialen komen uit OpenStreetMap en kunnen onvolledig zijn.
- Foto's worden rechtstreeks van de server van de supermarkt geladen, niet gekopieerd.

## Gratis deployen

De app is na `npm run build` een statische site in `dist/` (inclusief de prijsdata), zonder server.

**GitHub Pages (aanbevolen)**: de workflow in [.github/workflows/deploy.yml](.github/workflows/deploy.yml)
draait om 06:30, 11:30 en 16:30 UTC, ververst wat verlopen is, draait de tests en publiceert de site.
Handmatig starten kan via Actions → Run workflow, met de optie om alles opnieuw op te halen.

1. Zet de code in een **openbare** GitHub-repository (GitHub Pages is alleen voor openbare repositories gratis).
2. Ga naar Settings → Pages en kies bij Source: **GitHub Actions**.
3. Start de workflow één keer via Actions → "Data verversen en publiceren" → Run workflow.

De SQLite-cache blijft tussen runs bewaard via de Actions-cache, zodat een tijdelijk kapotte bron de
vorige data laat staan. Let op: GitHub zet geplande workflows uit na 60 dagen zonder activiteit in de
repository; een commit of handmatige run zet ze weer aan. Sommige supermarktsites kunnen verzoeken vanaf
datacenters weigeren; die keten toont dan de vorige data met de oude datum.

**Alternatief**: Cloudflare Pages of Netlify (gratis account, geen creditcard): build-commando
`npm run data:refresh && npm run build`, publicatiemap `dist`.
