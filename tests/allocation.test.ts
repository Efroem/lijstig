import { describe, expect, it } from 'vitest';
import { allocateMaxStores, allocateSingle, allocateSplit, savings, worstCaseTotal, type AllocationItem } from '../src/shared/allocation';
import type { ChainId } from '../src/shared/chains';

/** Regel met dezelfde prijs als vergelijkings- en kassabedrag. */
function item(id: string, prices: Partial<Record<ChainId, number>>): AllocationItem {
  const costs: AllocationItem['costs'] = {};
  for (const [chain, price] of Object.entries(prices)) costs[chain as ChainId] = { comparable: price, total: price };
  return { id, costs };
}

const CHAINS: ChainId[] = ['ah', 'jumbo', 'lidl'];

const ITEMS = [
  item('melk', { ah: 1.19, jumbo: 1.15, lidl: 1.09 }),
  item('rookworst', { ah: 2.99, jumbo: 3.09, lidl: 1.79 }),
  item('pindakaas', { ah: 2.49, jumbo: 2.29 }),
  item('cola', { ah: 1.5, jumbo: 1.6, lidl: 1.4 }),
  item('hagelslag', { ah: 1.89, jumbo: 1.99 }),
];

describe('allocateSplit', () => {
  it('kiest per product de goedkoopste winkel', () => {
    const result = allocateSplit(ITEMS, CHAINS);
    const where = Object.fromEntries(result.assignments.map((a) => [a.itemId, a.chain]));
    expect(where).toEqual({ melk: 'lidl', rookworst: 'lidl', pindakaas: 'jumbo', cola: 'lidl', hagelslag: 'ah' });
    expect(result.comparableTotal).toBe(8.46);
    expect(result.payTotal).toBe(8.46);
    expect(result.chains.sort()).toEqual(['ah', 'jumbo', 'lidl']);
    expect(result.missing).toEqual([]);
  });

  it('kiest bij gelijke prijs de winkel waar al het meest wordt gehaald', () => {
    const items = [item('a', { lidl: 1, jumbo: 2 }), item('b', { lidl: 1, jumbo: 3 }), item('c', { ah: 2, jumbo: 2, lidl: 2 })];
    const result = allocateSplit(items, CHAINS);
    // c kost overal hetzelfde; Lidl wint omdat a en b daar al vandaan komen.
    expect(result.assignments.find((a) => a.itemId === 'c')?.chain).toBe('lidl');
    expect(result.chains).toEqual(['lidl']);
  });

  it('meldt producten die nergens te koop zijn', () => {
    const result = allocateSplit([...ITEMS, item('truffel', {})], CHAINS);
    expect(result.missing).toEqual(['truffel']);
    expect(result.comparableTotal).toBe(8.46);
  });

  it('kijkt alleen naar de opgegeven winkels', () => {
    const result = allocateSplit(ITEMS, ['ah', 'jumbo']);
    expect(result.assignments.every((a) => a.chain !== 'lidl')).toBe(true);
    expect(result.comparableTotal).toBe(9.82);
  });
});

describe('allocateSingle', () => {
  it('zet volledige winkels vooraan, goedkoopste eerst', () => {
    const result = allocateSingle(ITEMS, CHAINS);
    expect(result.map((a) => a.chains[0])).toEqual(['ah', 'jumbo', 'lidl']);
    expect(result[0].comparableTotal).toBe(10.06);
    expect(result[1].comparableTotal).toBe(10.12);
    expect(result[2].missing.sort()).toEqual(['hagelslag', 'pindakaas']);
    expect(result[2].comparableTotal).toBe(4.28);
  });

  it('geeft een winkel zonder producten een lege verdeling', () => {
    const [only] = allocateSingle([item('a', { ah: 1 })], ['spar']);
    expect(only.chains).toEqual(['spar']);
    expect(only.assignments).toEqual([]);
    expect(only.missing).toEqual(['a']);
  });
});

describe('allocateMaxStores', () => {
  it('met één winkel is het de beste enkele winkel', () => {
    const result = allocateMaxStores(ITEMS, CHAINS, 1);
    expect(result.chains).toEqual(['ah']);
    expect(result.comparableTotal).toBe(10.06);
  });

  it('vindt de beste combinatie van twee winkels', () => {
    const result = allocateMaxStores(ITEMS, CHAINS, 2);
    // AH + Lidl: 1,09 + 1,79 + 2,49 + 1,40 + 1,89 = 8,66; Jumbo + Lidl: 8,56.
    expect(result.chains.sort()).toEqual(['jumbo', 'lidl']);
    expect(result.comparableTotal).toBe(8.56);
    expect(result.missing).toEqual([]);
  });

  it('is met genoeg winkels gelijk aan de vrije verdeling', () => {
    expect(allocateMaxStores(ITEMS, CHAINS, 3).comparableTotal).toBe(allocateSplit(ITEMS, CHAINS).comparableTotal);
    expect(allocateMaxStores(ITEMS, CHAINS, 10).comparableTotal).toBe(8.46);
  });

  it('gaat eerst voor volledigheid, dan pas voor de laagste prijs', () => {
    const items = [item('a', { lidl: 1 }), item('b', { lidl: 1 }), item('c', { ah: 9 })];
    // Alleen Lidl is het goedkoopst (2,00) maar mist c; AH + Lidl heeft alles.
    expect(allocateMaxStores(items, CHAINS, 1).chains).toEqual(['lidl']);
    const two = allocateMaxStores(items, CHAINS, 2);
    expect(two.chains.sort()).toEqual(['ah', 'lidl']);
    expect(two.missing).toEqual([]);
  });

  it('gebruikt niet meer winkels dan nodig', () => {
    const items = [item('a', { ah: 1, jumbo: 1 }), item('b', { ah: 2, jumbo: 2 })];
    expect(allocateMaxStores(items, CHAINS, 3).chains).toHaveLength(1);
  });

  it('werkt zonder winkels of producten', () => {
    expect(allocateMaxStores(ITEMS, [], 2).assignments).toEqual([]);
    expect(allocateMaxStores(ITEMS, [], 2).missing).toHaveLength(ITEMS.length);
    expect(allocateMaxStores([], CHAINS, 2).comparableTotal).toBe(0);
  });
});

describe('besparing', () => {
  it('vergelijkt met overal de duurste keuze', () => {
    const split = allocateSplit(ITEMS, CHAINS);
    // Duurste per product: 1,19 + 3,09 + 2,49 + 1,60 + 1,99 = 10,36.
    expect(worstCaseTotal(ITEMS, CHAINS, split)).toBe(10.36);
    expect(savings(ITEMS, CHAINS, split)).toBe(1.9);
  });

  it('telt alleen de producten mee die in de verdeling zitten', () => {
    const lidlOnly = allocateSingle(ITEMS, CHAINS).find((a) => a.chains[0] === 'lidl')!;
    // Alleen melk, rookworst en cola: duurste 1,19 + 3,09 + 1,60 = 5,88; Lidl 4,28.
    expect(worstCaseTotal(ITEMS, CHAINS, lidlOnly)).toBe(5.88);
    expect(savings(ITEMS, CHAINS, lidlOnly)).toBe(1.6);
  });

  it('is nooit negatief', () => {
    const one = [item('a', { ah: 2 })];
    expect(savings(one, ['ah'], allocateSplit(one, ['ah']))).toBe(0);
  });

  it('rekent met het vergelijkingsbedrag, niet met het kassabedrag', () => {
    const items: AllocationItem[] = [
      { id: 'melk', costs: { ah: { comparable: 1.19, total: 1.19 }, lidl: { comparable: 1.06, total: 1.59 } } },
    ];
    const split = allocateSplit(items, ['ah', 'lidl']);
    expect(split.assignments[0].chain).toBe('lidl');
    expect(split.comparableTotal).toBe(1.06);
    expect(split.payTotal).toBe(1.59);
  });
});
