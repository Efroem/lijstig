import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Db } from '../pipeline/db';
import { exportData, linkOffers } from '../pipeline/export';
import { isDue, prepareOffers, prepareProducts } from '../pipeline/refresh';
import { parseRobots } from '../pipeline/robots';
import { FLAG_FROM_OFFER, type MetaFile, type OffersFile, type ProductFile } from '../src/shared/types';

describe('robots.txt', () => {
  const jumbo = parseRobots(`User-agent: *

# 1. Pagination
Allow: /producten/*?offSet=

# 2. Internal search
Disallow: /producten/*?searchType=keyword&searchTerms=
Disallow: /mandje/
Disallow: /mijn/`);

  it('staat toe wat niet is uitgesloten', () => {
    expect(jumbo.isAllowed('/aanbiedingen/nu')).toBe(true);
    expect(jumbo.isAllowed('/aanbiedingen/pitloze-witte-druiven/3023487')).toBe(true);
  });

  it('volgt Disallow, ook met jokertekens', () => {
    expect(jumbo.isAllowed('/mijn/bestellingen')).toBe(false);
    expect(jumbo.isAllowed('/producten/zuivel?searchType=keyword&searchTerms=melk')).toBe(false);
    expect(jumbo.isAllowed('/producten/zuivel?offSet=24')).toBe(true);
  });

  it('laat de langste regel winnen en begrijpt het $-anker', () => {
    const rules = parseRobots('User-agent: *\nDisallow: /data/\nAllow: /data/winkels\nDisallow: /*.pdf$');
    expect(rules.isAllowed('/data/prijzen')).toBe(false);
    expect(rules.isAllowed('/data/winkels/1606')).toBe(true);
    expect(rules.isAllowed('/folder.pdf')).toBe(false);
    expect(rules.isAllowed('/folder.pdf?x=1')).toBe(true);
  });

  it('sluit alles uit bij "Disallow: /" en niets bij een leeg bestand', () => {
    expect(parseRobots('User-agent: *\nDisallow: /').isAllowed('/mobile-services/product/search')).toBe(false);
    expect(parseRobots('').isAllowed('/alles')).toBe(true);
  });

  it('voegt herhaalde groepen voor dezelfde agent samen', () => {
    const rules = parseRobots('User-agent: MJ12bot\nDisallow: /\n\nUser-agent: *\nDisallow: /misc/cookies\n\nUser-agent: *\nDisallow: /misc/default\n\nUser-agent: *\nAllow: /');
    expect(rules.isAllowed('/aanbiedingen')).toBe(true);
    expect(rules.isAllowed('/misc/cookies')).toBe(false);
    expect(rules.isAllowed('/misc/default/x')).toBe(false);
  });

  it('gebruikt een eigen groep als die er is', () => {
    const rules = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: lijstig\nDisallow: /');
    expect(rules.isAllowed('/aanbiedingen')).toBe(false);
  });
});

describe('isDue', () => {
  const at = (iso: string) => new Date(iso);

  it('haalt het assortiment elke kalenderdag opnieuw op', () => {
    expect(isDue('products', null, at('2026-11-09T07:00:00Z'))).toBe(true);
    // Gisteravond opgehaald, nu is het een nieuwe dag (Nederlandse tijd).
    expect(isDue('products', '2026-11-08T21:00:00Z', at('2026-11-09T06:30:00Z'))).toBe(true);
    // Vanochtend al opgehaald: de tweede run van de dag slaat het over.
    expect(isDue('products', '2026-11-09T06:30:00Z', at('2026-11-09T11:30:00Z'))).toBe(false);
    // Na 12 uur toch opnieuw.
    expect(isDue('products', '2026-11-09T06:00:00Z', at('2026-11-09T19:00:00Z'))).toBe(true);
  });

  it('ververst aanbiedingen na 6 uur en op de dag dat de actieweek ingaat', () => {
    expect(isDue('offers', '2026-11-11T06:30:00Z', at('2026-11-11T11:30:00Z'))).toBe(false);
    expect(isDue('offers', '2026-11-11T05:00:00Z', at('2026-11-11T11:30:00Z'))).toBe(true);
    // Dinsdagavond 22:00 opgehaald; woensdag 00:30 (Nederlandse tijd) begint de nieuwe actieweek.
    expect(isDue('offers', '2026-11-10T21:00:00Z', at('2026-11-10T23:30:00Z'), 3)).toBe(true);
  });

  it('haalt filialen wekelijks op', () => {
    expect(isDue('stores', '2026-11-05T07:00:00Z', at('2026-11-09T07:00:00Z'))).toBe(false);
    expect(isDue('stores', '2026-11-01T07:00:00Z', at('2026-11-09T07:00:00Z'))).toBe(true);
  });
});

describe('opschonen van bronrijen', () => {
  it('ontdubbelt, verwerpt onmogelijke prijzen en leest de inhoud', () => {
    const rows = prepareProducts([
      { id: 'a', name: '  Halfvolle   melk ', sizeText: '1 l', price: 1.189 },
      { id: 'a', name: 'Dubbel', sizeText: '', price: 2 },
      { id: 'b', name: 'Druiven wit 500 g', sizeText: '', price: 2.59 },
      { id: 'c', name: 'Gratis', sizeText: '', price: 0 },
      { id: 'd', name: 'Kapot', sizeText: '', price: Number.NaN },
      { id: 'e', name: '', sizeText: '', price: 1 },
      { id: 'f', name: 'Kaas', sizeText: 'ca. 500 g', price: 4.5, quantity: { amount: 480, kind: 'g' }, ean: '871' },
    ]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'f']);
    expect(rows[0]).toMatchObject({ name: 'Halfvolle melk', price: 1.19, amount: 1000, kind: 'ml' });
    expect(rows[1]).toMatchObject({ amount: 500, kind: 'g' });
    // Een gestructureerde inhoud van de bron gaat voor op de geparste tekst.
    expect(rows[2]).toMatchObject({ amount: 480, kind: 'g', ean: '871' });
  });

  it('ontdubbelt aanbiedingen op id', () => {
    const base = { description: '', label: '', mechanism: { type: 'unknown' as const }, validFrom: null, validUntil: null, requiresCard: false, url: null, products: [] };
    expect(prepareOffers([{ ...base, id: '1', title: ' Kaas ' }, { ...base, id: '1', title: 'Kaas' }, { ...base, id: '2', title: '' }]).map((o) => o.title)).toEqual(['Kaas']);
  });
});

const SOURCE = { id: 'test', label: 'test.nl', url: 'https://test.nl' };
const OFFER_SOURCE = { id: 'acties', label: 'acties.nl', url: 'https://acties.nl', fetchedAt: '2026-11-09T07:00:00.000Z' };

function stored(id: string, name: string, sizeText: string, price: number) {
  const [, amount, unit] = sizeText.match(/^(\d+) (g|ml)$/) ?? [];
  return { chain: 'dirk' as const, id, name, brand: null, sizeText, amount: amount ? Number(amount) : null, kind: (unit as 'g' | 'ml' | undefined) ?? null, price, link: null, ean: null, image: null, sourceId: 'test', fetchedAt: '2026-11-09T07:00:00.000Z' };
}

function storedOffer(id: string, products: { productId: string | null; name: string; sizeText: string; regularPrice: number | null; promoPrice: number | null }[]) {
  return { chain: 'dirk' as const, id, title: `Actie ${id}`, description: '', label: '', mechanism: { type: 'price' as const, price: 1 }, validFrom: '2026-11-04', validUntil: '2026-11-10', requiresCard: false, url: null, products, sourceId: 'acties', fetchedAt: OFFER_SOURCE.fetchedAt };
}

describe('linkOffers', () => {
  const products = [stored('1', 'Beemster Jonge kaas', '150 g', 2.65), stored('2', 'Cola', '330 ml', 0.6), stored('3', 'Cola', '1500 ml', 1.5)];

  it('koppelt op id als de bron dat geeft', () => {
    const { offers, extra } = linkOffers('dirk', products, [storedOffer('a', [{ productId: '1', name: 'Iets anders', sizeText: '', regularPrice: 2.65, promoPrice: 1.99 }])], OFFER_SOURCE);
    expect(offers[0].products[0].productId).toBe('1');
    expect(extra).toEqual([]);
  });

  it('koppelt anders op exact dezelfde naam, en bij meerdere op inhoud', () => {
    const { offers, extra } = linkOffers(
      'dirk',
      products,
      [
        storedOffer('a', [{ productId: '999', name: 'beemster jonge KAAS', sizeText: '150 g', regularPrice: null, promoPrice: 1.99 }]),
        storedOffer('b', [{ productId: null, name: 'Cola', sizeText: '1,5 l', regularPrice: null, promoPrice: 1 }]),
      ],
      OFFER_SOURCE,
    );
    expect(offers[0].products[0].productId).toBe('1');
    expect(offers[1].products[0].productId).toBe('3');
    expect(extra).toEqual([]);
  });

  it('maakt een actieproduct als koppelen niet lukt, en hergebruikt dat', () => {
    const item = { productId: null, name: 'Handsinaasappels', sizeText: '2000 g', regularPrice: null, promoPrice: 2.89 };
    const { offers, extra } = linkOffers('dirk', products, [storedOffer('a', [item]), storedOffer('a-plus', [{ ...item, regularPrice: 2.89, promoPrice: 1.99 }])], OFFER_SOURCE);
    expect(extra).toEqual([['actie:a:0', 'Handsinaasappels', '2000 g', 2.89, 2000, 'g', '', 1, FLAG_FROM_OFFER, null]]);
    expect(offers.map((o) => o.products[0].productId)).toEqual(['actie:a:0', 'actie:a:0']);
  });

  it('verzint geen product als er geen prijs bekend is', () => {
    const { offers, extra } = linkOffers('dirk', products, [storedOffer('a', [{ productId: null, name: 'Onbekend', sizeText: '', regularPrice: null, promoPrice: null }])], OFFER_SOURCE);
    expect(offers[0].products[0].productId).toBeNull();
    expect(extra).toEqual([]);
  });

  it('koppelt niet als dezelfde naam bij meerdere inhouden hoort en de inhoud onbekend is', () => {
    const { offers, extra } = linkOffers('dirk', products, [storedOffer('a', [{ productId: null, name: 'Cola', sizeText: '', regularPrice: null, promoPrice: 0.5 }])], OFFER_SOURCE);
    expect(offers[0].products[0].productId).toBe('actie:a:0');
    expect(extra).toHaveLength(1);
  });
});

describe('cache en export', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('bewaart bron en tijdstip, houdt oude data bij een mislukte verversing en exporteert de status', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lijstig-test-'));
    dirs.push(dir);
    const db = new Db(':memory:');
    const first = '2026-11-08T07:00:00.000Z';
    const product = { id: '115118', name: '1 de Beste Kipfilet gerookt', brand: null, sizeText: '100 g', amount: 100, kind: 'g' as const, price: 2.39, link: null, ean: null };
    db.replaceProducts('dirk', [product], { ...SOURCE, updatedAt: '2026-11-08T06:09:00Z' }, first, 'https://www.dirk.nl/boodschappen/x/x/x/');
    db.replaceOffers(
      'dirk',
      [
        { id: 'nu', title: 'Kipfilet', description: '', label: '', mechanism: { type: 'price', price: 1.99 }, validFrom: '2026-11-04', validUntil: '2026-11-10', requiresCard: false, url: null, products: [{ productId: '115118', name: 'Kipfilet gerookt', sizeText: '100 g', regularPrice: 2.39, promoPrice: 1.99 }] },
        { id: 'oud', title: 'Voorbij', description: '', label: '', mechanism: { type: 'unknown' }, validFrom: '2026-10-28', validUntil: '2026-11-03', requiresCard: false, url: null, products: [] },
      ],
      { id: 'dirk.nl', label: 'dirk.nl', url: 'https://www.dirk.nl/aanbiedingen' },
      first,
    );
    // De volgende dag faalt de bron: de data van gisteren moet blijven staan.
    db.markFailed('dirk', 'products', 'HTTP 503 voor https://example.test', '2026-11-09T07:00:00.000Z');

    expect(db.products('dirk')).toHaveLength(1);
    expect(db.products('dirk')[0]).toMatchObject({ sourceId: 'test', fetchedAt: first, price: 2.39 });
    expect(db.dataset('dirk', 'products')).toMatchObject({ ok: false, count: 1, lastError: 'HTTP 503 voor https://example.test', source: { fetchedAt: first, updatedAt: '2026-11-08T06:09:00Z' } });

    const meta = exportData(db, dir, new Date('2026-11-09T08:00:00Z'));
    db.close();

    expect(meta.chains.dirk.products).toMatchObject({ available: true, count: 1, stale: true, source: { id: 'test', fetchedAt: first } });
    expect(meta.chains.dirk.offers).toMatchObject({ available: true, count: 1 });
    // Ketens zonder bron krijgen de uitleg van hun adapter mee.
    expect(meta.chains.ah.offers.available).toBe(false);
    expect(meta.chains.ah.offers.reason).toMatch(/Albert Heijn/);
    expect(meta.chains.jumbo.products).toMatchObject({ available: false, reason: 'Nog niet opgehaald.' });
    expect(meta.stores.available).toBe(false);

    const file = JSON.parse(readFileSync(join(dir, 'products-dirk.json'), 'utf8')) as ProductFile;
    expect(file.urlPrefix).toBe('https://www.dirk.nl/boodschappen/x/x/x/');
    expect(file.products).toEqual([['115118', '1 de Beste Kipfilet gerookt', '100 g', 2.39, 100, 'g', null, 0, 0]]);
    expect(file.sources[0]).toMatchObject({ id: 'test', fetchedAt: first });

    // Afgelopen acties gaan niet mee in de export.
    const offers = (JSON.parse(readFileSync(join(dir, 'offers.json'), 'utf8')) as OffersFile).offers;
    expect(offers.map((o) => o.id)).toEqual(['nu']);
    expect(offers[0].source).toMatchObject({ id: 'dirk.nl', fetchedAt: first });
    expect((JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as MetaFile).generatedAt).toBe('2026-11-09T08:00:00.000Z');
  });

  it('houdt de prijsgeschiedenis bij en vervangt het assortiment in één keer', () => {
    const db = new Db(':memory:');
    const row = (id: string, price: number) => ({ id, name: id, brand: null, sizeText: '', amount: null, kind: null, price, link: null, ean: null });
    db.replaceProducts('ah', [row('a', 1), row('b', 2)], SOURCE, '2026-11-08T07:00:00.000Z', null);
    db.replaceProducts('ah', [row('a', 1.1)], SOURCE, '2026-11-09T07:00:00.000Z', null);
    expect(db.products('ah').map((p) => [p.id, p.price, p.fetchedAt])).toEqual([['a', 1.1, '2026-11-09T07:00:00.000Z']]);
    expect(db.dataset('ah', 'products')).toMatchObject({ ok: true, count: 1 });
    db.close();
  });
});

describe('isPlausibleProduct', () => {
  it('laat technische regels en symbolische prijzen weg', async () => {
    const { isPlausibleProduct } = await import('../src/shared/plausible');
    expect(isPlausibleProduct('Halfvolle melk', 0.99)).toBe(true);
    expect(isPlausibleProduct('Krentenbol', 0.15)).toBe(true);
    expect(isPlausibleProduct('(X) Heffing SUP', 0.01)).toBe(false);
    expect(isPlausibleProduct('+ refill verpakking', 0.25)).toBe(false);
    expect(isPlausibleProduct('ROBLOX cadeaukaart', 25)).toBe(false);
    expect(isPlausibleProduct('__MISSING_PRODUCT__', 1)).toBe(false);
    expect(isPlausibleProduct('LidlMini Banaan', 0.01)).toBe(false);
    expect(isPlausibleProduct('Kapot', Number.NaN)).toBe(false);
  });
});
