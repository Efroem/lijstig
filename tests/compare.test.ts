import { describe, expect, it } from 'vitest';
import { buildOfferIndex, compareItem, findItemOffers, priceProduct } from '../src/shared/compare';
import { distanceKm, nearestPerChain, storesWithin, chainsInRange } from '../src/shared/geo';
import { matchItem } from '../src/shared/matching';
import type { Store } from '../src/shared/types';
import { catalog, offer, product } from './helpers';

const TODAY = '2026-11-09';

describe('priceProduct', () => {
  const melk = product('jumbo', 'j-melk', 'Jumbo Halfvolle Melk 1 L', '', 1.19);

  it('rekent zonder actie met de gewone prijs', () => {
    const line = priceProduct(melk, 3, buildOfferIndex([], TODAY));
    expect(line).toMatchObject({ regularTotal: 3.57, total: 3.57, offer: null, offerApplied: false });
    expect(line.perUnit?.per).toBe('l');
    expect(line.perUnit?.value).toBeCloseTo(1.19, 5);
  });

  it('past 1+1 gratis pas toe bij twee stuks en zegt vanaf wanneer het geldt', () => {
    const index = buildOfferIndex([offer('jumbo', 'a', { type: 'xPlusY', buy: 1, free: 1 }, ['j-melk'])], TODAY);
    expect(priceProduct(melk, 1, index)).toMatchObject({ total: 1.19, offerApplied: false, offerMinQty: 2 });
    expect(priceProduct(melk, 1, index).offer?.id).toBe('a');
    const two = priceProduct(melk, 2, index);
    expect(two).toMatchObject({ regularTotal: 2.38, total: 1.19, offerApplied: true });
    expect(two.perUnit?.value).toBeCloseTo(0.595, 5);
  });

  it('gebruikt de normale prijs uit de actie als de assortimentsprijs al de actieprijs is', () => {
    // Checkjebon ving de actieprijs (1,99) op; de actie zelf zegt dat de normale prijs 2,65 is.
    const kaas = product('dirk', '115209', 'Beemster Jonge kaas 48+ plakken', '150 g', 1.99);
    const deal = offer('dirk', 'a', { type: 'price', price: 1.99 }, []);
    deal.products = [{ productId: '115209', name: 'Beemster', sizeText: '150 g', regularPrice: 2.65, promoPrice: 1.99 }];
    const line = priceProduct(kaas, 2, buildOfferIndex([deal], TODAY));
    expect(line).toMatchObject({ regularPrice: 2.65, regularTotal: 5.3, total: 3.98, offerApplied: true });
  });

  it('negeert verlopen acties en acties die nog moeten ingaan', () => {
    const expired = offer('jumbo', 'oud', { type: 'price', price: 0.5 }, ['j-melk'], { validFrom: '2026-11-01', validUntil: '2026-11-08' });
    const upcoming = offer('jumbo', 'straks', { type: 'price', price: 0.6 }, ['j-melk'], { validFrom: '2026-11-11', validUntil: '2026-11-17' });
    expect(priceProduct(melk, 1, buildOfferIndex([expired, upcoming], TODAY)).total).toBe(1.19);
  });

  it('kiest bij meerdere acties de voordeligste', () => {
    const index = buildOfferIndex(
      [offer('jumbo', 'prijs', { type: 'price', price: 0.99 }, ['j-melk']), offer('jumbo', 'set', { type: 'xForPrice', qty: 2, price: 1.5 }, ['j-melk'])],
      TODAY,
    );
    expect(priceProduct(melk, 1, index).offer?.id).toBe('prijs');
    expect(priceProduct(melk, 2, index)).toMatchObject({ total: 1.5 });
    expect(priceProduct(melk, 2, index).offer?.id).toBe('set');
  });

  it('laat een "actie" die duurder uitkomt links liggen', () => {
    const index = buildOfferIndex([offer('jumbo', 'duur', { type: 'price', price: 1.49 }, ['j-melk'])], TODAY);
    expect(priceProduct(melk, 1, index)).toMatchObject({ total: 1.19, offerApplied: false });
  });

  it('toont een actie met onbekend mechanisme zonder de prijs te veranderen', () => {
    const index = buildOfferIndex([offer('jumbo', 'x', { type: 'unknown' }, ['j-melk'], { label: 'Gratis kookwekker bij 2 stuks' })], TODAY);
    expect(priceProduct(melk, 2, index)).toMatchObject({ total: 2.38, offerApplied: false });
    expect(priceProduct(melk, 2, index).offer?.label).toBe('Gratis kookwekker bij 2 stuks');
  });
});

describe('compareItem', () => {
  const catalogs = {
    ah: catalog([product('ah', 'a1', 'AH Cola', '1 l', 1.2)]),
    jumbo: catalog([product('jumbo', 'j1', 'Jumbo Cola', '1 l', 1.1)]),
    lidl: catalog([product('lidl', 'l2', 'Freeway Cola', '2 l', 1.5)]),
    dirk: catalog([product('dirk', 'd0', 'Chips', '200 g', 1)]),
  };
  const none = buildOfferIndex([], TODAY);

  it('vergelijkt op prijs als de verpakkingen gelijk zijn', () => {
    const comparison = compareItem(matchItem('cola', {}, catalogs), 1, none, ['ah', 'jumbo']);
    expect(comparison.basis).toBe('prijs');
    expect(comparison.cheapest).toBe('jumbo');
    expect(comparison.lines.jumbo).toMatchObject({ total: 1.1, comparable: 1.1, sizeDiffers: false });
  });

  it('vergelijkt op eenheidsprijs als de verpakkingen verschillen', () => {
    const comparison = compareItem(matchItem('cola', {}, catalogs), 1, none, ['ah', 'jumbo', 'lidl']);
    expect(comparison.reference).toEqual({ amount: 1000, kind: 'ml' });
    expect(comparison.basis).toBe('eenheidsprijs');
    // Lidl: € 1,50 voor 2 liter is € 0,75 per liter en dus het goedkoopst, al is het pak duurder.
    expect(comparison.lines.lidl).toMatchObject({ total: 1.5, comparable: 0.75, sizeDiffers: true });
    expect(comparison.cheapest).toBe('lidl');
  });

  it('meldt ketens zonder passend product', () => {
    const comparison = compareItem(matchItem('cola', {}, catalogs), 1, none, ['ah', 'dirk', 'spar']);
    expect(comparison.missing).toEqual(['dirk', 'spar']);
    expect(Object.keys(comparison.lines)).toEqual(['ah']);
  });

  it('verwerkt aantallen en acties in het vergelijkingsbedrag', () => {
    const index = buildOfferIndex([offer('ah', 'a', { type: 'nthDiscount', nth: 2, percent: 50 }, ['a1'])], TODAY);
    const comparison = compareItem(matchItem('cola', {}, catalogs), 2, index, ['ah', 'jumbo']);
    // AH: 2e halve prijs → 1,20 + 0,60 = 1,80; Jumbo: 2 × 1,10 = 2,20.
    expect(comparison.lines.ah).toMatchObject({ total: 1.8, regularTotal: 2.4, offerApplied: true });
    expect(comparison.cheapest).toBe('ah');
  });

  it('laat acties met app of kaart weg uit de index als die zijn uitgefilterd', () => {
    const plus = offer('lidl', 'p', { type: 'price', price: 0.99 }, ['l2'], { requiresCard: true });
    const withCards = compareItem(matchItem('cola', {}, catalogs), 1, buildOfferIndex([plus], TODAY), ['lidl']);
    expect(withCards.lines.lidl?.total).toBe(0.99);
    expect(withCards.lines.lidl?.offer?.requiresCard).toBe(true);
    const without = compareItem(matchItem('cola', {}, catalogs), 1, buildOfferIndex([plus].filter((o) => !o.requiresCard), TODAY), ['lidl']);
    expect(without.lines.lidl?.total).toBe(1.5);
  });
});

describe('afstand en straal', () => {
  const dom: { lat: number; lon: number } = { lat: 52.0907, lon: 5.1214 };
  const stores: Store[] = [
    { chain: 'ah', lat: 52.0931, lon: 5.1182, name: 'AH Centrum', address: '' },
    { chain: 'jumbo', lat: 52.1009, lon: 5.0891, name: 'Jumbo West', address: '' },
    { chain: 'ah', lat: 52.0731, lon: 5.1392, name: 'AH Zuid', address: '' },
    { chain: 'lidl', lat: 52.3702, lon: 4.8952, name: 'Lidl Amsterdam', address: '' },
  ];

  it('rekent de afstand over de bol uit', () => {
    // Utrecht Domtoren → Amsterdam Dam is hemelsbreed ongeveer 35 km.
    expect(distanceKm(dom, { lat: 52.3731, lon: 4.8926 })).toBeGreaterThan(34);
    expect(distanceKm(dom, { lat: 52.3731, lon: 4.8926 })).toBeLessThan(36);
    expect(distanceKm(dom, dom)).toBe(0);
  });

  it('geeft de filialen binnen de straal, dichtstbijzijnde eerst', () => {
    expect(storesWithin(stores, dom, 1).map((s) => s.name)).toEqual(['AH Centrum']);
    expect(storesWithin(stores, dom, 5).map((s) => s.name)).toEqual(['AH Centrum', 'AH Zuid', 'Jumbo West']);
    expect(storesWithin(stores, dom, 25)).toHaveLength(3);
  });

  it('bepaalt welke ketens binnen de straal vallen en wat het dichtstbijzijnde filiaal is', () => {
    const inRange = storesWithin(stores, dom, 5);
    expect(chainsInRange(inRange)).toEqual(['ah', 'jumbo']);
    expect(nearestPerChain(inRange).ah?.name).toBe('AH Centrum');
    expect(chainsInRange(storesWithin(stores, dom, 0.1))).toEqual([]);
  });
});

describe('findItemOffers', () => {
  const unox = product('jumbo', 'j-unox', 'Unox Gelderse rookworst', '275 g', 3.49);
  const huismerk = product('jumbo', 'j-rook', 'Jumbo Gelderse rookworst', '250 g', 2.29);
  const knakworst = product('jumbo', 'j-knak', 'Jumbo Knakworst', '200 g', 1.99);
  const ah = product('ah', 'a-rook', 'AH Rookworst', '250 g', 2.19);
  const catalogs = { jumbo: catalog([unox, huismerk, knakworst]), ah: catalog([ah]) };

  it('vindt een aanbieding op een ander passend product dan het gekozen product', () => {
    const index = buildOfferIndex([offer('jumbo', 'u', { type: 'xForPrice', qty: 2, price: 5 }, ['j-unox'])], TODAY);
    const match = matchItem('rookworst', {}, catalogs);
    expect(match.chains.jumbo?.product?.id).toBe('j-rook');
    const found = findItemOffers(match, 2, index, ['ah', 'jumbo']);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ chain: 'jumbo', chosen: false });
    expect(found[0].product.id).toBe('j-unox');
    expect(found[0].priced).toMatchObject({ total: 5, offerApplied: true });
  });

  it('markeert een aanbieding op het gekozen product', () => {
    const index = buildOfferIndex([offer('ah', 'a', { type: 'price', price: 1.79 }, ['a-rook'])], TODAY);
    const found = findItemOffers(matchItem('rookworst', {}, catalogs), 1, index, ['ah', 'jumbo']);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ chain: 'ah', chosen: true, priced: { total: 1.79 } });
  });

  it('negeert aanbiedingen op producten die niet bij de zoekvraag passen, en labels zonder voordeel', () => {
    const index = buildOfferIndex(
      [offer('jumbo', 'k', { type: 'price', price: 0.99 }, ['j-knak']), offer('ah', 'x', { type: 'unknown' }, ['a-rook'])],
      TODAY,
    );
    expect(findItemOffers(matchItem('rookworst', {}, catalogs), 1, index, ['ah', 'jumbo'])).toEqual([]);
  });

  it('kijkt alleen bij de winkels die meetellen', () => {
    const index = buildOfferIndex([offer('ah', 'a', { type: 'price', price: 1.79 }, ['a-rook'])], TODAY);
    expect(findItemOffers(matchItem('rookworst', {}, catalogs), 1, index, ['jumbo'])).toEqual([]);
  });
});
