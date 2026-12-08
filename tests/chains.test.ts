/**
 * Parsertests op kleine uitsneden van echte pagina's (opgehaald op 9 november 2026).
 * Ze bewaken dat een adapter de structuur van zijn bron nog begrijpt.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { aldiImage, aldiName, categoryUrlsFromSitemap, parseCategoryPage, parseOffersPage } from '../pipeline/chains/aldi';
import { categoryLinks, collectListProducts, listProductToRow as listProductRow, mapDetailresultOffers } from '../pipeline/chains/detailresult';
import { hoogvlietImageIndex, parseHoogvlietOffers } from '../pipeline/chains/hoogvliet';
import { SOURCES } from '../pipeline/chains/index';
import { buildCatalog, catalogOfferProducts, collectPromotions, detailProducts, isStorePromotion, listProductToRow, mapJumboProducts, parseListPage, quantityFromUnitPrice, toOfferRow } from '../pipeline/chains/jumbo';
import { parseLidlOffers } from '../pipeline/chains/lidl';
import { extractNextData, extractNuxtData, toLocalDate, toLocalEndDate } from '../pipeline/lib/page';
import { parseSparTiles } from '../pipeline/chains/spar';
import { isUnavailable } from '../pipeline/chains/types';
import { parseSitemap } from '../pipeline/lib/sitemap';
import { mapVomarProduct, vomarQuantity } from '../pipeline/chains/vomar';
import { mapCheckjebonProducts } from '../pipeline/sources/checkjebon';
import { classifyStore, mapStores } from '../pipeline/sources/overpass';
import { CHAIN_IDS } from '../src/shared/chains';

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const fixture = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');
const json = (name: string) => JSON.parse(fixture(name)) as unknown;

describe('gedeelde hulpfuncties', () => {
  it('pakt een Nuxt-payload uit naar een objectboom', () => {
    const payload = [{ data: 1 }, { offers: 2 }, [3, 4], { id: 5, name: 6 }, { id: 7, name: 8, when: 9 }, 12, 'Melk', 34, 'Kaas', ['Date', '2026-11-09T00:00:00.000Z']];
    const html = `<html><script type="application/json" id="__NUXT_DATA__" data-ssr="true">${JSON.stringify(payload)}</script></html>`;
    expect(extractNuxtData(html)).toEqual({
      data: { offers: [{ id: 12, name: 'Melk' }, { id: 34, name: 'Kaas', when: '2026-11-09T00:00:00.000Z' }] },
    });
  });

  it('meldt het als de paginadata ontbreekt', () => {
    expect(() => extractNuxtData('<html></html>')).toThrow(/__NUXT_DATA__/);
    expect(() => extractNextData('<html></html>')).toThrow(/__NEXT_DATA__/);
  });

  it('rekent tijdstippen om naar een Nederlandse datum', () => {
    expect(toLocalDate('2026-11-10T23:59:59+01:00')).toBe('2026-11-10');
    expect(toLocalDate('2026-11-10T23:30:00Z')).toBe('2026-11-11');
    expect(toLocalDate(1794178800)).toBe('2026-11-09');
    expect(toLocalDate(null)).toBeNull();
    // Middernacht van de dag erna telt als de dag ervoor.
    expect(toLocalEndDate('2026-11-11T00:00:00+01:00')).toBe('2026-11-10');
  });
});

describe('Checkjebon', () => {
  it('zet de ruwe lijst om en slaat onbruikbare regels over', () => {
    const rows = mapCheckjebonProducts([
      { n: '100% Coconut grove', l: 'wi415202/100-coconut-grove', p: 2.49, s: '1 l' },
      { n: 'Dubbel', l: 'wi415202/100-coconut-grove', p: 9.99, s: '1 l' },
      { n: 'Zonder prijs', l: 'x', s: '1 l' },
      { n: 'Gratis', l: 'y', p: 0, s: '' },
      { n: 'Picnic melk', p: 1.09, s: '1 l' },
      { n: '', l: 'z', p: 1 },
    ]);
    expect(rows).toEqual([
      { id: 'wi415202/100-coconut-grove', name: '100% Coconut grove', sizeText: '1 l', price: 2.49, link: null },
      { id: 'Picnic melk|1 l', name: 'Picnic melk', sizeText: '1 l', price: 1.09, link: '' },
    ]);
  });
});

describe('Dirk en DekaMarkt', () => {
  it('leest een actie met vaste actieprijs en producten (Dirk)', () => {
    const rows = mapDetailresultOffers(json('dirk-offers.json'), 'https://www.dirk.nl/aanbiedingen');
    expect(rows).toHaveLength(3);
    const [potatoes, trial] = rows;
    expect(potatoes).toMatchObject({
      id: '140255',
      title: '1 de Beste Aardappelen',
      label: '',
      mechanism: { type: 'price', price: 0.99 },
      validFrom: '2026-11-04',
      validUntil: '2026-11-10',
    });
    expect(potatoes.products[0]).toEqual({ productId: '108146', name: '1 de Beste Aardappelen kruimig', sizeText: '1 kg', regularPrice: 1.09, promoPrice: 0.99, image: null });
    expect(trial.label).toBe('Probeerprijs');
    expect(trial.mechanism).toEqual({ type: 'price', price: 0.49 });
  });

  it('leest ook het nieuwe formaat van Dirk (december 2026)', () => {
    const rows = mapDetailresultOffers(json('dirk-offers-2026-12.json'), 'https://www.dirk.nl/aanbiedingen');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      title: 'Bistro minikrieltjes',
      description: 'Zak 700 gram.',
      label: '',
      mechanism: { type: 'price', price: 0.99 },
      validFrom: '2026-12-02',
      validUntil: '2026-12-08',
    });
    expect(rows[0].products[0]).toEqual({ productId: '113449', name: '1 de Beste Bistro minikrieltjes', sizeText: '700 g', regularPrice: 1.35, promoPrice: 0.99, image: null });
    expect(rows[1].label).toBe('STUNTPRIJS');
    // "500 GRAM" is alleen een hoeveelheid, geen actietekst.
    expect(rows[2].label).toBe('');
  });

  it('herkent meerstuksacties en laat de normale stuksprijs staan (DekaMarkt)', () => {
    const rows = mapDetailresultOffers(json('dekamarkt-offers.json'), 'https://www.dekamarkt.nl/aanbiedingen');
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
    expect(byId['138067'].mechanism).toEqual({ type: 'xForPrice', qty: 2, price: 4.49 });
    expect(byId['138067'].products[0]).toMatchObject({ productId: '51040', regularPrice: 3.35, promoPrice: null });
    expect(byId['138082'].mechanism).toEqual({ type: 'xPlusY', buy: 1, free: 1 });
    expect(byId['138057'].mechanism).toEqual({ type: 'price', price: 0.99 });
    expect(byId['138104'].mechanism).toEqual({ type: 'percent', percent: 25, minQty: 1 });
    expect(byId['138047'].mechanism).toEqual({ type: 'price', price: 1.59 });
    expect(rows.every((row) => row.validFrom === '2026-11-03' && row.validUntil === '2026-11-09')).toBe(true);
  });
});

describe('Jumbo', () => {
  it('leest acties uit het overzicht en filtert acties die niet in de winkel gelden', () => {
    const promotions = collectPromotions(json('jumbo-overview.json'));
    expect(promotions.map((p) => p.id)).toContain('3023487');
    const store = promotions.filter(isStorePromotion);
    expect(store.some((p) => p.id === '3023866')).toBe(false);
    const rows = Object.fromEntries(store.map((p) => [p.id, toOfferRow(p, [])]));
    expect(rows['3023487']).toMatchObject({ label: '2 voor 3,99', mechanism: { type: 'xForPrice', qty: 2, price: 3.99 }, validFrom: '2026-11-04', validUntil: '2026-11-10' });
    expect(rows['3021914'].mechanism).toEqual({ type: 'xPlusY', buy: 1, free: 1 });
    expect(rows['3021942'].mechanism).toEqual({ type: 'nthDiscount', nth: 2, percent: 50 });
    // Een kiloprijs is geen prijs per verpakking en wordt dus niet doorgerekend.
    expect(rows['3023790'].mechanism).toEqual({ type: 'unknown' });
  });

  it('koppelt de producten van de detailpagina, met de gewone prijs', () => {
    const detail = collectPromotions(json('jumbo-detail.json')).find((p) => p.products);
    expect(detail?.id).toBe('3023487');
    const row = toOfferRow(detail!, mapJumboProducts(detail!.products!));
    expect(row.products).toEqual([{ productId: 'jumbo-pitloze-druiven-wit-500-g-306009BAK', name: 'Jumbo Pitloze Druiven Wit 500 g', sizeText: '500 G', regularPrice: 2.59, promoPrice: null, image: null }]);
    expect(row.url).toBe('https://www.jumbo.com/aanbiedingen/pitloze-witte-druiven/3023487');
  });
});

describe('Aldi', () => {
  it('haalt de categoriepagina’s uit de sitemap en slaat bovenliggende pagina’s over', () => {
    const xml = ['producten/zuivel-eieren-boter', 'producten/zuivel-eieren-boter/verse-zuivel', 'producten/zuivel-eieren-boter/eieren', 'producten/wijn', 'aanbiedingen']
      .map((p) => `<url><loc>https://www.aldi.nl/${p}.html</loc></url>`)
      .join('');
    expect(categoryUrlsFromSitemap(xml)).toEqual([
      'https://www.aldi.nl/producten/zuivel-eieren-boter/verse-zuivel.html',
      'https://www.aldi.nl/producten/zuivel-eieren-boter/eieren.html',
      'https://www.aldi.nl/producten/wijn.html',
    ]);
  });

  it('leest producten met de huidige prijs en zet het merk voor de naam', () => {
    const rows = parseCategoryPage(fixture('aldi-category.html'));
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.id === '1240380')).toEqual({ id: '1240380', name: 'Milsani Verse magere melk', brand: 'MILSANI', sizeText: '1 l', price: 0.95, link: 'verse-magere-melk-1240380.html', image: null });
    // Afgeprijsd product: de huidige prijs telt, niet de doorgestreepte.
    expect(rows.find((r) => r.id === '1244671')?.price).toBe(0.79);
    expect(aldiName({ objectID: '1', name: 'Coca-Cola regular', brandName: 'COCA-COLA' })).toBe('Coca-Cola regular');
  });

  it('leest weekaanbiedingen, ook setprijzen en acties die later ingaan', () => {
    const rows = Object.fromEntries(parseOffersPage(fixture('aldi-offers.html')).map((row) => [row.id, row]));
    expect(Object.keys(rows)).toHaveLength(4);
    expect(rows['1201073']).toMatchObject({ label: '-33%', mechanism: { type: 'price', price: 0.79 }, validFrom: '2026-11-09', validUntil: '2026-11-15' });
    expect(rows['1201073'].products[0]).toMatchObject({ productId: '1201073', regularPrice: 1.19, promoPrice: 0.79 });
    expect(rows['1200608'].products[0].regularPrice).toBeNull();
    // "2 VOOR" met prijs 3,00 en doorgestreept 3,98: twee voor drie euro, normaal 1,99 per stuk.
    expect(rows['1244830'].mechanism).toEqual({ type: 'xForPrice', qty: 2, price: 3 });
    expect(rows['1244830'].products[0]).toMatchObject({ regularPrice: 1.99, promoPrice: 1.5 });
    expect(rows['1232067']).toMatchObject({ label: 'OP=OP', validFrom: '2026-11-11', validUntil: '2026-12-05' });
  });
});

describe('Hoogvliet', () => {
  const rows = Object.fromEntries(parseHoogvlietOffers(fixture('hoogvliet-offers.html')).map((row) => [row.id, row]));

  it('slaat gratis bezorging en vaste lage prijzen over', () => {
    expect(Object.keys(rows).sort()).toEqual(['202645018', '202645048', '202645050', '202645077']);
  });

  it('maakt van een groepsactie met vaste prijs één actieproduct', () => {
    expect(rows['202645018']).toMatchObject({ title: 'Coolbest 100% juice of Healthy People', mechanism: { type: 'price', price: 1.99 }, validFrom: '2026-11-04', validUntil: '2026-11-10' });
    expect(rows['202645018'].products).toEqual([{ productId: null, name: 'Coolbest 100% juice of Healthy People', sizeText: 'Alle pakken van 1 liter', regularPrice: null, promoPrice: 1.99, image: null }]);
  });

  it('rekent een meerstuksactie zonder vaste normale prijs niet door', () => {
    expect(rows['202645048']).toMatchObject({ label: '4 voor 2,49', mechanism: { type: 'xForPrice', qty: 4, price: 2.49 }, products: [] });
    expect(rows['202645077']).toMatchObject({ mechanism: { type: 'xPlusY', buy: 1, free: 1 }, products: [] });
  });

  it('gebruikt bij één product de genoemde actieprijs en normale prijs', () => {
    expect(rows['202645050'].mechanism).toEqual({ type: 'price', price: 14.21 });
    expect(rows['202645050'].products[0]).toMatchObject({ name: 'Heineken Premium Pilsener Bier Fles Krat', regularPrice: 18.95, promoPrice: 14.21 });
  });
});

describe('Lidl', () => {
  const rows = parseLidlOffers(fixture('lidl-offers.html'), '2026-11-09');

  it('leest weekaanbiedingen en slaat non-food over', () => {
    expect(rows.map((row) => row.id)).toEqual(['11563244', '11372028', '11115702-plus']);
    expect(rows[0]).toMatchObject({ title: 'Croky chips', mechanism: { type: 'price', price: 1.99 }, validFrom: '2026-11-09', validUntil: '2026-11-15', requiresCard: false });
  });

  it('neemt de doorgestreepte prijs over en haalt het losse streepje uit de titel', () => {
    expect(rows[1]).toMatchObject({ title: 'AT Grüner Veltliner niederösterreic', label: '-25%' });
    expect(rows[1].products[0]).toMatchObject({ regularPrice: 4.39, promoPrice: 3.29, sizeText: '0,75 l' });
  });

  it('maakt van een Lidl Plus-prijs een aparte actie waarvoor de app nodig is', () => {
    expect(rows[2]).toMatchObject({ title: 'Handsinaasappels', requiresCard: true, mechanism: { type: 'price', price: 1.99 }, validFrom: null, validUntil: null });
    expect(rows[2].products[0]).toMatchObject({ regularPrice: 2.89, promoPrice: 1.99 });
  });
});

describe('Vomar', () => {
  it('zet een product uit de gateway om, met gestructureerde inhoud en EAN', () => {
    const row = mapVomarProduct(
      { articleNumber: 137115, description: 'Campina Hb Melk Halfvol', contents: '1000', unit: 'ml', price: 1.68, primaryEan: '8712800147008', brand: 'Campina' },
      'vers',
    );
    expect(row).toEqual({
      id: '137115',
      name: 'Campina Hb Melk Halfvol',
      brand: 'Campina',
      sizeText: '1000 ml',
      quantity: { amount: 1000, kind: 'ml' },
      price: 1.68,
      link: 'vers/x/x/137115',
      ean: '8712800147008',
      image: null,
    });
    expect(mapVomarProduct({ articleNumber: 1, description: 'Zonder prijs' }, 'vers')).toBeNull();
  });

  it('begrijpt de eenheden van de gateway', () => {
    expect(vomarQuantity('1000', 'gram')).toEqual({ amount: 1000, kind: 'g' });
    expect(vomarQuantity('1.5', 'liter')).toEqual({ amount: 1500, kind: 'ml' });
    expect(vomarQuantity(6, 'stuks')).toEqual({ amount: 6, kind: 'st' });
    expect(vomarQuantity('', 'ml')).toBeNull();
  });
});

describe('filialen', () => {
  it('telt alleen gewone supermarkten van de ondersteunde ketens', () => {
    const { elements } = json('overpass.json') as { elements: Parameters<typeof mapStores>[0] };
    const stores = mapStores(elements);
    expect(stores.map((s) => s.chain)).toEqual(['ah', 'ah', 'jumbo', 'jumbo', 'spar', 'plus', 'dekamarkt', 'lidl', 'aldi']);
    expect(stores[0]).toEqual({ osmId: 'node/30839686', chain: 'ah', name: 'Albert Heijn', address: 'Het Hoekstuk 6, 1852KX Heiloo', lat: 52.60388, lon: 4.68801 });
    // Een gebouw (way) krijgt het middelpunt als locatie.
    expect(stores.find((s) => s.chain === 'lidl')?.osmId).toMatch(/^way\//);
  });

  it('sluit andere formules, afhaalpunten en naamgenoten uit', () => {
    expect(classifyStore({ brand: 'Albert Heijn to go' })).toBeNull();
    expect(classifyStore({ brand: 'SPAR express' })).toBeNull();
    expect(classifyStore({ brand: 'SPAR city' })).toBeNull();
    expect(classifyStore({ name: 'Albert Heijn Pickup Point' })).toBeNull();
    expect(classifyStore({ name: 'Food plus' })).toBeNull();
    expect(classifyStore({ name: 'Aldisco' })).toBeNull();
    expect(classifyStore({ name: 'Toko Hoogvliet' })).toBeNull();
    expect(classifyStore({ brand: 'Dirk van den Broek' })).toBe('dirk');
    expect(classifyStore({ brand: 'SPAR enjoy' })).toBe('spar');
    expect(classifyStore({ name: 'Plus Hooijschuur' })).toBe('plus');
  });

  it('haalt een dubbel ingetekende winkel eruit', () => {
    const tags = { brand: 'Jumbo', name: 'Jumbo' };
    const stores = mapStores([
      { type: 'node', id: 1, lat: 52.1, lon: 5.1, tags },
      { type: 'way', id: 2, center: { lat: 52.1001, lon: 5.1001 }, tags },
      { type: 'node', id: 3, lat: 52.2, lon: 5.1, tags },
    ]);
    expect(stores.map((s) => s.osmId)).toEqual(['node/1', 'node/3']);
  });
});

describe('adapters', () => {
  it('heeft voor elke supermarkt een adapter met een bron of een uitleg', () => {
    for (const chain of CHAIN_IDS) {
      const adapter = SOURCES[chain];
      expect(adapter.chain).toBe(chain);
      if (isUnavailable(adapter.products)) expect(adapter.products.unavailable.length).toBeGreaterThan(20);
      else expect(typeof adapter.products.fetch).toBe('function');
      if (isUnavailable(adapter.offers)) expect(adapter.offers.unavailable.length).toBeGreaterThan(20);
      else expect(typeof adapter.offers.fetch).toBe('function');
    }
  });

  it('is eerlijk over ketens zonder bron voor aanbiedingen', () => {
    const without = CHAIN_IDS.filter((chain) => isUnavailable(SOURCES[chain].offers));
    expect(without).toEqual(['ah', 'plus', 'vomar', 'spar']);
    expect(CHAIN_IDS.every((chain) => !isUnavailable(SOURCES[chain].products))).toBe(true);
  });
});

describe('productfoto’s', () => {
  it('Aldi: kiest de hoofdfoto en vraagt een klein formaat', () => {
    expect(
      aldiImage({
        objectID: '1',
        assets: [
          { type: 'seal', url: 'https://s7g10.scene7.com/is/image/aldinord/PEFC-2' },
          { type: 'primary', url: 'https://s7g10.scene7.com/is/image/aldinord/product_1200608_main?bfc=on' },
        ],
      }),
    ).toBe('https://s7g10.scene7.com/is/image/aldinord/product_1200608_main?wid=240&hei=240&fit=constrain');
    expect(aldiImage({ objectID: '2' })).toBeNull();
  });

  it('Vomar: foto van de bestandsserver van de site', () => {
    const row = mapVomarProduct({ articleNumber: 1, description: 'Kaas', price: 2, images: [{ fileName: 'product-images/abc.png' }] }, 'vers');
    expect(row?.image).toBe('https://d3vricquk1sjgf.cloudfront.net/product-images/abc.png');
  });

  it('Dirk en DekaMarkt: relatief pad wordt een klein formaat op de bestandsserver', () => {
    const root = { offers: [{ offerId: 1, headerText: 'Kaas', products: [{ productId: 5, normalPrice: 3, offerPrice: 2, productInformation: { headerText: 'Kaas', image: 'artikelen/5_1.png' } }] }] };
    const [row] = mapDetailresultOffers(root, 'https://www.dirk.nl/aanbiedingen', 'https://web-fileserver.dirk.nl/');
    expect(row.products[0].image).toBe('https://web-fileserver.dirk.nl/artikelen/5_1.png?width=240');
    expect(mapDetailresultOffers(root, 'https://www.dirk.nl/aanbiedingen')[0].products[0].image).toBeNull();
  });

  it('Jumbo: neemt de foto van het product over', () => {
    const [product] = mapJumboProducts([{ title: 'Druiven', link: '/producten/druiven-1', image: 'https://www.jumbo.com/dam-images/x.png', price: { price: 259 } }]);
    expect(product.image).toBe('https://www.jumbo.com/dam-images/x.png');
  });
});

describe('Jumbo, formaat december 2026', () => {
  it('leest de producten uit het aparte blok als de actie alleen stubs bevat', () => {
    const root = json('jumbo-detail-2026-12.json');
    const products = mapJumboProducts(detailProducts(root, '3025365'));
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({
      productId: 'jumbo-sint-paardjes-melk-en-witte-chocolade-praline-125-g-760877ZK',
      name: 'Jumbo Sint Paardjes Melk- en Witte Chocolade Praliné 125 g',
      regularPrice: 3.29,
    });
    expect(products[0].image).toMatch(/^https:\/\/www\.jumbo\.com\/dam-images\//);
  });

  it('leest het oude formaat nog steeds', () => {
    expect(mapJumboProducts(detailProducts(json('jumbo-detail.json'), '3023487'))).toHaveLength(1);
  });
});

describe('Jumbo: productoverzicht', () => {
  const page = parseListPage(fixture('jumbo-list.html'));

  it('leest het totaal en de producten van een overzichtspagina', () => {
    expect(page.count).toBe(17484);
    expect(page.products).toHaveLength(3);
  });

  it('zet producten om met prijs, foto en een inhoud afgeleid uit de prijs per eenheid', () => {
    const catalog = buildCatalog([page], '2026-12-08T10:00:00Z');
    expect(catalog.rows[0]).toMatchObject({
      id: 'jumbo-dole-bananen-5-stuks-532148ZK',
      name: 'Jumbo Dole Bananen 5 Stuks',
      price: 1.99,
      quantity: { amount: 5, kind: 'st' },
    });
    expect(catalog.rows[0].image).toMatch(/^https:\/\/www\.jumbo\.com\/dam-images\//);
    // De actie op het kipfilet wordt gekoppeld via het actienummer.
    expect(catalog.promotions['3013668']).toEqual(['jumbo-scharrel-kipfilet-120-g-714364STK']);
    expect(catalogOfferProducts(catalog, '3013668')[0]).toMatchObject({ productId: 'jumbo-scharrel-kipfilet-120-g-714364STK', regularPrice: 2.89 });
  });

  it('rekent prijs per eenheid om naar een inhoud', () => {
    expect(quantityFromUnitPrice(289, { price: 2408, unit: 'kg' })).toEqual({ amount: 120, kind: 'g' });
    expect(quantityFromUnitPrice(199, { price: 40, unit: 'pieces' })).toEqual({ amount: 5, kind: 'st' });
    expect(quantityFromUnitPrice(129, { price: 86, unit: 'l' })).toEqual({ amount: 1500, kind: 'ml' });
    expect(quantityFromUnitPrice(199, { price: 70, unit: 'pieces' })).toBeNull();
    expect(quantityFromUnitPrice(199, null)).toBeNull();
  });

  it('slaat producten over die uit het assortiment zijn', () => {
    expect(listProductToRow({ title: 'Oud', link: '/producten/oud-1', price: { price: 100 }, availability: { reason: 'DELISTED' } })).toBeNull();
  });
});

describe('Dirk en DekaMarkt: categoriepagina’s', () => {
  it('leest producten met gewone prijs en foto (Dirk)', () => {
    const rows = collectListProducts(extractNuxtData(fixture('dirk-category.html'))).map(listProductRow);
    expect(rows[0]).toEqual({
      id: '6091',
      name: 'Kanzi Appelen',
      brand: 'Kanzi',
      sizeText: '1.5 kg',
      price: 3.69,
      link: '/boodschappen/aardappelen-groente-fruit/fruit/kanzi%20appelen/6091',
      image: 'https://web-fileserver.dirk.nl/artikelen/106385_1_342343_638318439538255464.png?width=240',
    });
  });

  it('leest producten van DekaMarkt in hetzelfde formaat', () => {
    const rows = collectListProducts(extractNuxtData(fixture('dekamarkt-category.html'))).map(listProductRow);
    expect(rows[0]).toMatchObject({ id: '92261', name: 'Kinderappeltjes verpakt', price: 3.49 });
    expect(rows[0]?.image).toMatch(/^https:\/\/web-fileserver\.dekamarkt\.nl\/artikelen\/.+\?width=240$/);
  });

  it('vindt afdelingen en subcategorieën, maar geen productpagina’s', () => {
    const links = categoryLinks(fixture('dirk-category.html'), '/boodschappen');
    expect(links.departments).toEqual(['/boodschappen/aardappelen-groente-fruit']);
    expect(links.subcategories).toContain('/boodschappen/aardappelen-groente-fruit/fruit');
    expect(links.subcategories.every((l) => l.split('/').length === 4)).toBe(true);
  });
});

describe('Spar: producttegels', () => {
  it('leest naam, inhoud, prijs en foto', () => {
    const rows = parseSparTiles(fixture('spar-category.html'));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      id: 'fyffes-bananen-182907/',
      name: 'Fyffes bananen',
      sizeText: '200 gram',
      quantity: { amount: 200, kind: 'g' },
      price: 0.47,
      image: 'https://media.spar.nl/product/fyffes-bananen-1-Kilogram-182907-2242.jpg',
    });
  });
});

describe('Hoogvliet: foto’s uit de sitemap', () => {
  const lookup = hoogvlietImageIndex(parseSitemap(fixture('hoogvliet-sitemap.xml')).entries);

  it('koppelt op de naam, met of zonder merk ervoor', () => {
    expect(lookup('hoogvliet-casino-wit')).toBe('https://static.hoogvliet.nl/ecom/product/980498000.jpg');
    expect(lookup('casino-wit')).toBe('https://static.hoogvliet.nl/ecom/product/980498000.jpg');
    // Checkjebon zet soms een volgnummer achter dubbele namen.
    expect(lookup('casino-wit2')).toBe('https://static.hoogvliet.nl/ecom/product/980498000.jpg');
  });

  it('geeft geen foto bij een onbekende of dubbelzinnige naam', () => {
    expect(lookup('bestaat-niet')).toBeNull();
    // "kip-amp-ei" hoort bij zowel bami als nasi.
    expect(lookup('kip-amp-ei')).toBeNull();
  });
});

describe('DekaMarkt: afdelingsnamen met haakjes', () => {
  it('neemt ook "vlees(waren)-vis-vega" mee', () => {
    const html = '<a href="/producten/vlees(waren)-vis-vega">x</a><a href="/producten/vlees(waren)-vis-vega/rookworst">y</a>';
    expect(categoryLinks(html, '/producten')).toEqual({ departments: ['/producten/vlees(waren)-vis-vega'], subcategories: ['/producten/vlees(waren)-vis-vega/rookworst'] });
  });
});
