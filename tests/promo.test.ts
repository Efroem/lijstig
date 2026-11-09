import { describe, expect, it } from 'vitest';
import { describeMechanism, isActiveOn, parsePromoLabel, promoCost, type Mechanism } from '../src/shared/promo';

describe('parsePromoLabel', () => {
  it.each<[string, Mechanism]>([
    ['1+1 gratis', { type: 'xPlusY', buy: 1, free: 1 }],
    ['1 + 1 Gratis', { type: 'xPlusY', buy: 1, free: 1 }],
    ['2+1 GRATIS', { type: 'xPlusY', buy: 2, free: 1 }],
    ['10+2 gratis', { type: 'xPlusY', buy: 10, free: 2 }],
    ['2e gratis', { type: 'xPlusY', buy: 1, free: 1 }],
    ['2e halve prijs', { type: 'nthDiscount', nth: 2, percent: 50 }],
    ['Tweede halve prijs', { type: 'nthDiscount', nth: 2, percent: 50 }],
    ['2 voor 3,99', { type: 'xForPrice', qty: 2, price: 3.99 }],
    ['3 voor 5.00', { type: 'xForPrice', qty: 3, price: 5 }],
    ['4 voor 10', { type: 'xForPrice', qty: 4, price: 10 }],
    ['2 stuks voor € 4,00', { type: 'xForPrice', qty: 2, price: 4 }],
    ['25% korting', { type: 'percent', percent: 25, minQty: 1 }],
    ['2 stuks 25% korting', { type: 'percent', percent: 25, minQty: 2 }],
    ['30% korting bij 3 stuks', { type: 'percent', percent: 30, minQty: 3 }],
    ['voor 0,99', { type: 'price', price: 0.99 }],
    ['per stuk 1,59', { type: 'price', price: 1.59 }],
    ['1,00 korting', { type: 'amountOff', amount: 1, minQty: 1 }],
  ])('herkent "%s"', (label, expected) => {
    expect(parsePromoLabel(label)).toEqual(expected);
  });

  it('gebruikt een bekende actieprijs als het label geen meerstuksactie is', () => {
    expect(parsePromoLabel('ACTIE_\n ', { promoPrice: 1.79 })).toEqual({ type: 'price', price: 1.79 });
    expect(parsePromoLabel('-33%', { promoPrice: 0.79 })).toEqual({ type: 'price', price: 0.79 });
    expect(parsePromoLabel('OP=OP', { promoPrice: 5.99 })).toEqual({ type: 'price', price: 5.99 });
    expect(parsePromoLabel('1.5 kilo 1,59', { promoPrice: 1.59 })).toEqual({ type: 'price', price: 1.59 });
  });

  it('laat een meerstuksactie voorgaan op een losse actieprijs', () => {
    expect(parsePromoLabel('2 voor 4,49', { promoPrice: 4.49 })).toEqual({ type: 'xForPrice', qty: 2, price: 4.49 });
    expect(parsePromoLabel('1+1 GRATIS', { promoPrice: 2.45 })).toEqual({ type: 'xPlusY', buy: 1, free: 1 });
  });

  it('geeft "unknown" bij labels zonder prijsvoordeel', () => {
    expect(parsePromoLabel('Gratis kookwekker bij 2 stuks')).toEqual({ type: 'unknown' });
    expect(parsePromoLabel('2,99 per kilo')).toEqual({ type: 'unknown' });
    expect(parsePromoLabel('Alleen online')).toEqual({ type: 'unknown' });
    expect(parsePromoLabel('')).toEqual({ type: 'unknown' });
  });
});

describe('promoCost', () => {
  it('vaste actieprijs geldt per stuk', () => {
    expect(promoCost({ type: 'price', price: 1.79 }, 2.29, 3)).toEqual({ total: 5.37, applied: true, minQty: 1 });
  });

  it('1+1 gratis telt pas bij twee stuks', () => {
    const deal: Mechanism = { type: 'xPlusY', buy: 1, free: 1 };
    expect(promoCost(deal, 2.45, 1)).toEqual({ total: 2.45, applied: false, minQty: 2 });
    expect(promoCost(deal, 2.45, 2)).toEqual({ total: 2.45, applied: true, minQty: 2 });
    expect(promoCost(deal, 2.45, 3)).toEqual({ total: 4.9, applied: true, minQty: 2 });
    expect(promoCost(deal, 2.45, 4)).toEqual({ total: 4.9, applied: true, minQty: 2 });
  });

  it('2+1 gratis: elk derde stuk is gratis', () => {
    const deal: Mechanism = { type: 'xPlusY', buy: 2, free: 1 };
    expect(promoCost(deal, 1.5, 2).total).toBe(3);
    expect(promoCost(deal, 1.5, 3).total).toBe(3);
    expect(promoCost(deal, 1.5, 5).total).toBe(6);
    expect(promoCost(deal, 1.5, 6).total).toBe(6);
  });

  it('2 voor 3,99: sets tegen de setprijs, de rest tegen de gewone prijs', () => {
    const deal: Mechanism = { type: 'xForPrice', qty: 2, price: 3.99 };
    expect(promoCost(deal, 2.59, 1)).toEqual({ total: 2.59, applied: false, minQty: 2 });
    expect(promoCost(deal, 2.59, 2)).toEqual({ total: 3.99, applied: true, minQty: 2 });
    expect(promoCost(deal, 2.59, 3)).toEqual({ total: 6.58, applied: true, minQty: 2 });
    expect(promoCost(deal, 2.59, 4).total).toBe(7.98);
  });

  it('2e halve prijs: elk tweede stuk voor de helft', () => {
    const deal: Mechanism = { type: 'nthDiscount', nth: 2, percent: 50 };
    expect(promoCost(deal, 3, 1)).toEqual({ total: 3, applied: false, minQty: 2 });
    expect(promoCost(deal, 3, 2).total).toBe(4.5);
    expect(promoCost(deal, 3, 3).total).toBe(7.5);
    expect(promoCost(deal, 3, 4).total).toBe(9);
  });

  it('procentkorting, eventueel met een minimum aantal', () => {
    expect(promoCost({ type: 'percent', percent: 25, minQty: 1 }, 18.95, 1).total).toBe(14.21);
    const fromTwo: Mechanism = { type: 'percent', percent: 25, minQty: 2 };
    expect(promoCost(fromTwo, 4, 1)).toEqual({ total: 4, applied: false, minQty: 2 });
    expect(promoCost(fromTwo, 4, 2)).toEqual({ total: 6, applied: true, minQty: 2 });
  });

  it('korting in euro gaat niet onder nul', () => {
    expect(promoCost({ type: 'amountOff', amount: 1, minQty: 1 }, 3.49, 2).total).toBe(4.98);
    expect(promoCost({ type: 'amountOff', amount: 5, minQty: 1 }, 3.49, 1).total).toBe(0);
  });

  it('onbekende actie verandert de prijs niet', () => {
    expect(promoCost({ type: 'unknown' }, 2.5, 2)).toEqual({ total: 5, applied: false, minQty: 1 });
  });

  it('rondt het regeltotaal af op centen', () => {
    expect(promoCost({ type: 'percent', percent: 33, minQty: 1 }, 1.99, 1).total).toBe(1.33);
  });
});

describe('weergave en looptijd', () => {
  it('beschrijft het mechanisme in het Nederlands', () => {
    expect(describeMechanism({ type: 'xPlusY', buy: 1, free: 1 })).toBe('1+1 gratis');
    expect(describeMechanism({ type: 'nthDiscount', nth: 2, percent: 50 })).toBe('2e halve prijs');
    expect(describeMechanism({ type: 'percent', percent: 25, minQty: 2 })).toBe('25% korting bij 2 stuks');
    expect(describeMechanism({ type: 'xForPrice', qty: 2, price: 3.99 })).toMatch(/^2 voor €\s?3,99$/u);
  });

  it('telt begin- en einddag mee', () => {
    expect(isActiveOn('2026-11-04', '2026-11-10', '2026-11-04')).toBe(true);
    expect(isActiveOn('2026-11-04', '2026-11-10', '2026-11-10')).toBe(true);
    expect(isActiveOn('2026-11-04', '2026-11-10', '2026-11-11')).toBe(false);
    expect(isActiveOn('2026-11-11', '2026-11-17', '2026-11-09')).toBe(false);
    expect(isActiveOn(null, null, '2026-11-09')).toBe(true);
  });
});
