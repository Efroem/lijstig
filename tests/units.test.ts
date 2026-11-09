import { describe, expect, it } from 'vitest';
import { stem } from '../src/shared/normalize';
import { formatQuantity, parseQuantity, roundCents, sameQuantity, splitQuantityFromQuery, unitPrice } from '../src/shared/units';

describe('parseQuantity', () => {
  it.each([
    ['1 l', { amount: 1000, kind: 'ml' }],
    ['1,5 l', { amount: 1500, kind: 'ml' }],
    ['0,75 l', { amount: 750, kind: 'ml' }],
    ['7.92 liter', { amount: 7920, kind: 'ml' }],
    ['330ML', { amount: 330, kind: 'ml' }],
    ['187 Milliliter', { amount: 187, kind: 'ml' }],
    ['Per 350 g', { amount: 350, kind: 'g' }],
    ['1 kg (ca. 2 stuks)', { amount: 1000, kind: 'g' }],
    ['Zak 1 kilo.', { amount: 1000, kind: 'g' }],
    ['1.000 g', { amount: 1000, kind: 'g' }],
    ['24 x 300 ml', { amount: 7200, kind: 'ml' }],
    ['6x33cl', { amount: 1980, kind: 'ml' }],
    ['20 stuks', { amount: 20, kind: 'st' }],
    ['18 rollen.', { amount: 18, kind: 'st' }],
    ['Per stuk', { amount: 1, kind: 'st' }],
  ])('leest "%s"', (text, expected) => {
    expect(parseQuantity(text)).toEqual(expected);
  });

  it('valt terug op de productnaam en pakt daar de laatste hoeveelheid', () => {
    expect(parseQuantity('', 'Jumbo Pitloze Druiven Wit 500 g')).toEqual({ amount: 500, kind: 'g' });
    expect(parseQuantity('', 'Pampers maat 4 9-14 kg 40 stuks')).toEqual({ amount: 40, kind: 'st' });
    expect(parseQuantity('', 'Chocomel Vol 6x200ml')).toEqual({ amount: 1200, kind: 'ml' });
  });

  it('geeft null als er geen hoeveelheid staat', () => {
    expect(parseQuantity('', '7up Free')).toBeNull();
    expect(parseQuantity('', "'To Go' Koffiemok")).toBeNull();
    expect(parseQuantity(null)).toBeNull();
  });
});

describe('splitQuantityFromQuery', () => {
  it('haalt de inhoud uit de zoektekst', () => {
    expect(splitQuantityFromQuery('halfvolle melk 1L')).toEqual({ text: 'halfvolle melk', quantity: { amount: 1000, kind: 'ml' } });
    expect(splitQuantityFromQuery('spaghetti 500 g')).toEqual({ text: 'spaghetti', quantity: { amount: 500, kind: 'g' } });
    expect(splitQuantityFromQuery('cola 6x33cl')).toEqual({ text: 'cola', quantity: { amount: 1980, kind: 'ml' } });
  });

  it('laat tekst zonder inhoud met rust', () => {
    expect(splitQuantityFromQuery('rookworst')).toEqual({ text: 'rookworst', quantity: null });
    expect(splitQuantityFromQuery('7up')).toEqual({ text: '7up', quantity: null });
  });

  it('houdt het product over als het telwoord het product is', () => {
    expect(splitQuantityFromQuery('10 eieren')).toEqual({ text: 'eieren', quantity: { amount: 10, kind: 'st' } });
  });
});

describe('eenheidsprijs', () => {
  it('rekent om naar kg, liter of stuk', () => {
    const perLiter = unitPrice(1.59, { amount: 1500, kind: 'ml' });
    expect(perLiter?.per).toBe('l');
    expect(perLiter?.value).toBeCloseTo(1.06, 5);
    const perKilo = unitPrice(2.99, { amount: 275, kind: 'g' });
    expect(perKilo?.per).toBe('kg');
    expect(perKilo?.value).toBeCloseTo(10.87, 2);
    const perPiece = unitPrice(2.4, { amount: 12, kind: 'st' });
    expect(perPiece?.per).toBe('stuk');
    expect(perPiece?.value).toBeCloseTo(0.2, 5);
    expect(unitPrice(1, null)).toBeNull();
  });

  it('vergelijkt hoeveelheden met een marge', () => {
    expect(sameQuantity({ amount: 1000, kind: 'ml' }, { amount: 1000, kind: 'ml' })).toBe(true);
    expect(sameQuantity({ amount: 1000, kind: 'ml' }, { amount: 1040, kind: 'ml' })).toBe(true);
    expect(sameQuantity({ amount: 1000, kind: 'ml' }, { amount: 1500, kind: 'ml' })).toBe(false);
    expect(sameQuantity({ amount: 1000, kind: 'ml' }, { amount: 1000, kind: 'g' })).toBe(false);
    expect(sameQuantity(null, { amount: 1, kind: 'st' })).toBe(false);
  });

  it('toont hoeveelheden leesbaar', () => {
    expect(formatQuantity({ amount: 1500, kind: 'ml' })).toBe('1,5 l');
    expect(formatQuantity({ amount: 275, kind: 'g' })).toBe('275 g');
    expect(formatQuantity({ amount: 1, kind: 'st' })).toBe('1 stuk');
  });

  it('rondt af op centen', () => {
    expect(roundCents(1.005)).toBe(1.01);
    expect(roundCents(2.674999)).toBe(2.67);
  });
});

describe('stem', () => {
  it.each([
    ['halfvolle', 'halfvol'],
    ['tomaten', 'tomaat'],
    ['bananen', 'banaan'],
    ['druiven', 'druif'],
    ['eieren', 'ei'],
    ['scharreleieren', 'scharrelei'],
    ['appels', 'appel'],
    ['broodjes', 'brood'],
    ['groene', 'groen'],
    ['rode', 'rood'],
    ['uien', 'ui'],
  ])('%s en %s krijgen dezelfde stam', (a, b) => {
    expect(stem(a)).toBe(stem(b));
  });

  it('laat korte woorden en woorden met cijfers met rust', () => {
    expect(stem('kip')).toBe('kip');
    expect(stem('7up')).toBe('7up');
  });
});
