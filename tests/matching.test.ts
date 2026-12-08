import { describe, expect, it } from 'vitest';
import { findCandidates, matchItem, pickBest, prepareQuery, referenceQuantity, scoreProduct, suggest } from '../src/shared/matching';
import { catalog, product } from './helpers';

const ah = catalog([
  product('ah', 'ah-hv1', 'AH Halfvolle melk', '1 l', 1.19),
  product('ah', 'ah-hv2', 'AH Halfvolle melk', '2 l', 2.19),
  product('ah', 'ah-vol', 'AH Volle melk', '1 l', 1.29),
  product('ah', 'ah-choco', 'AH Chocolademelk halfvol', '1 l', 1.59),
  product('ah', 'ah-reep', 'AH Melkchocolade reep', '100 g', 0.99),
  product('ah', 'ah-unox', 'Unox Gelderse rookworst', '275 g', 2.99),
  product('ah', 'ah-rook', 'AH Rookworst', '250 g', 2.19),
  product('ah', 'ah-kip', 'AH Kipfilet', '300 g', 3.49),
  product('ah', 'ah-tom', 'AH Trostomaten', '500 g', 1.99),
  product('ah', 'ah-ei', 'AH Scharreleieren M', '10 stuks', 2.89),
]);

const jumbo = catalog([
  product('jumbo', 'j-hv1', 'Jumbo Halfvolle Melk 1 L', '', 1.15),
  product('jumbo', 'j-hv15', 'Jumbo Halfvolle Melk 1,5 L', '', 1.65),
  product('jumbo', 'j-unox', 'Unox Gelderse Rookworst 275 g', '', 3.09),
  product('jumbo', 'j-kip', 'Jumbo Kip Filet 300 g', '', 3.29),
]);

const lidl = catalog([
  product('lidl', 'l-rook', 'Gelderse rookworst', '375 g', 1.79),
  product('lidl', 'l-hv', 'Milbona Halfvolle melk', '1 l', 1.09),
  product('lidl', 'l-reep', 'Melkchocolade reep', '100 g', 0.89),
]);

const catalogs = { ah, jumbo, lidl };

describe('scoreProduct', () => {
  const score = (query: string, name: string, size = '') => scoreProduct(prepareQuery(query), product('ah', 'x', name, size, 1));

  it('weegt de kern van een samenstelling zwaarder dan het begin', () => {
    const melk = score('melk', 'Halfvolle melk');
    const chocolademelk = score('melk', 'Chocolademelk');
    const melkchocolade = score('melk', 'Melkchocolade');
    expect(melk).toBeGreaterThan(chocolademelk);
    expect(chocolademelk).toBeGreaterThan(melkchocolade);
    expect(melkchocolade).toBeGreaterThan(0);
  });

  it('eist dat elk zoekwoord voorkomt', () => {
    expect(score('halfvolle melk', 'AH Volle melk')).toBe(0);
    expect(score('rookworst', 'AH Halfvolle melk')).toBe(0);
  });

  it('negeert hoofdletters, accenten en verbuigingen', () => {
    expect(score('creme fraiche', 'Crème fraîche')).toBeGreaterThan(0.9);
    expect(score('halfvol melk', 'Halfvolle Melk')).toBeGreaterThan(0.9);
    expect(score('tomaat', 'Tomaten')).toBeGreaterThan(0.9);
  });

  it('beloont de gevraagde inhoud en straft een andere af', () => {
    const right = score('melk 1L', 'Halfvolle melk', '1 l');
    const double = score('melk 1L', 'Halfvolle melk', '2 l');
    const unknown = score('melk 1L', 'Halfvolle melk');
    expect(right).toBeGreaterThan(unknown);
    expect(unknown).toBeGreaterThan(double);
  });

  it('herkent woorden die aan elkaar of los geschreven zijn', () => {
    expect(score('kipfilet', 'Jumbo Kip Filet 300 g')).toBeGreaterThan(0.85);
    expect(score('kip filet', 'AH Kipfilet')).toBeGreaterThan(0.85);
  });

  it('telt een woord na "met" of "zonder" als toevoeging, niet als het product', () => {
    expect(score('eieren', 'Bladerdeeghapjes met ei')).toBeLessThan(0.6);
    expect(score('eieren', 'Scharreleieren')).toBeGreaterThan(0.7);
    // Chocolade-eitjes zijn geen eieren.
    expect(score('eieren', 'Gevulde eitjes')).toBe(0);
  });

  it('verkiest het product zelf boven een product met die smaak', () => {
    expect(score('bananen', 'AH Bananen')).toBeGreaterThan(score('bananen', 'Danoontje Knijpyoghurt banaan') + 0.1);
    expect(score('halfvolle melk', 'Milbona Halfvolle melk')).toBeGreaterThan(score('halfvolle melk', 'Halfvolle choco melk') + 0.15);
    // Een smaak die de gebruiker zelf noemt, is geen bezwaar.
    expect(score('choco melk', 'Halfvolle choco melk')).toBeGreaterThan(0.85);
  });

  it('vindt korte kernwoorden achter in een samenstelling', () => {
    expect(score('eieren', 'AH Scharreleieren M')).toBeGreaterThan(0.6);
    expect(score('tomaten', 'AH Trostomaten')).toBeGreaterThan(0.6);
  });
});

describe('findCandidates en pickBest', () => {
  it('kiest bij gelijke match het goedkoopste product', () => {
    const { candidates, partial } = findCandidates(prepareQuery('melk'), ah.products);
    expect(partial).toBe(false);
    expect(pickBest(candidates, null)?.product.id).toBe('ah-hv1');
  });

  it('geeft de voorkeur aan de referentie-inhoud', () => {
    const { candidates } = findCandidates(prepareQuery('halfvolle melk'), ah.products);
    expect(pickBest(candidates, { amount: 2000, kind: 'ml' })?.product.id).toBe('ah-hv2');
  });

  it('laat het merk weg als de winkel dat merk niet voert', () => {
    const { candidates, partial } = findCandidates(prepareQuery('Unox Gelderse rookworst'), lidl.products);
    expect(partial).toBe(true);
    expect(candidates[0].product.id).toBe('l-rook');
  });

  it('vindt niets voor een onbekend product', () => {
    expect(findCandidates(prepareQuery('drakenfruitsiroop'), ah.products).candidates).toEqual([]);
  });
});

describe('referenceQuantity', () => {
  it('neemt de meest voorkomende inhoud, bij gelijke stand de kleinste', () => {
    const one = product('ah', 'a', 'Cola', '1,5 l', 1);
    const two = product('jumbo', 'b', 'Cola', '1,5 l', 1);
    const small = product('lidl', 'c', 'Cola', '330 ml', 1);
    expect(referenceQuantity([one, two, small])).toEqual({ amount: 1500, kind: 'ml' });
    expect(referenceQuantity([one, small])).toEqual({ amount: 330, kind: 'ml' });
    expect(referenceQuantity([null, undefined])).toBeNull();
  });
});

describe('matchItem', () => {
  it('matcht "halfvolle melk 1L" bij elke keten op het pak van een liter', () => {
    const match = matchItem('halfvolle melk 1L', {}, catalogs);
    expect(match.reference).toEqual({ amount: 1000, kind: 'ml' });
    expect(match.chains.ah?.product?.id).toBe('ah-hv1');
    expect(match.chains.jumbo?.product?.id).toBe('j-hv1');
    expect(match.chains.lidl?.product?.id).toBe('l-hv');
    expect(match.chains.ah?.certainty).toBe('sure');
  });

  it('behandelt een huismerk in de zoektekst als optioneel bij andere ketens', () => {
    const match = matchItem('AH Halfvolle melk 1 l', {}, catalogs);
    expect(match.chains.jumbo?.product?.id).toBe('j-hv1');
    expect(match.chains.jumbo?.certainty).toBe('sure');
    expect(match.chains.lidl?.product?.id).toBe('l-hv');
  });

  it('markeert een ander merk als onzeker', () => {
    const match = matchItem('Unox Gelderse rookworst', {}, catalogs);
    expect(match.chains.ah?.product?.id).toBe('ah-unox');
    expect(match.chains.ah?.certainty).toBe('sure');
    expect(match.chains.jumbo?.product?.id).toBe('j-unox');
    expect(match.chains.lidl?.product?.id).toBe('l-rook');
    expect(match.chains.lidl?.certainty).toBe('unsure');
    expect(match.chains.lidl?.reason).toBe('partial');
  });

  it('markeert een zwakke match als onzeker', () => {
    const match = matchItem('melk', {}, { lidl: catalog([product('lidl', 'l-reep', 'Melkchocolade reep', '100 g', 0.89)]) });
    expect(match.chains.lidl?.product?.id).toBe('l-reep');
    expect(match.chains.lidl?.reason).toBe('weak');
  });

  it('stemt de verpakkingen tussen ketens op elkaar af', () => {
    const a = catalog([product('ah', 'a15', 'Cola', '1,5 l', 1.5)]);
    const b = catalog([product('jumbo', 'b15', 'Cola', '1,5 l', 1.6), product('jumbo', 'b033', 'Cola', '330 ml', 0.6)]);
    const c = catalog([product('lidl', 'c15', 'Cola', '1,5 l', 1.4)]);
    const match = matchItem('cola', {}, { ah: a, jumbo: b, lidl: c });
    expect(match.reference).toEqual({ amount: 1500, kind: 'ml' });
    // Zonder afstemming zou Jumbo op het blikje van 60 cent uitkomen.
    expect(match.chains.jumbo?.product?.id).toBe('b15');
  });

  it('meldt het als een keten alleen een andere inhoud heeft', () => {
    const a = catalog([product('ah', 'a1', 'Cola', '1 l', 1.2)]);
    const b = catalog([product('jumbo', 'b1', 'Cola', '1 l', 1.1)]);
    const c = catalog([product('lidl', 'c2', 'Cola', '2 l', 1.5)]);
    const match = matchItem('cola', {}, { ah: a, jumbo: b, lidl: c });
    expect(match.chains.lidl?.product?.id).toBe('c2');
    expect(match.chains.lidl?.reason).toBe('size');
  });

  it('respecteert een door de gebruiker gekozen product', () => {
    const match = matchItem('melk', { ah: 'ah-vol' }, catalogs);
    expect(match.chains.ah?.product?.id).toBe('ah-vol');
    expect(match.chains.ah?.certainty).toBe('pinned');
    expect(match.reference).toEqual({ amount: 1000, kind: 'ml' });
  });

  it('negeert een vastgezet product dat niet meer bestaat', () => {
    const match = matchItem('melk', { ah: 'bestaat-niet' }, catalogs);
    expect(match.chains.ah?.product?.id).toBe('ah-hv1');
    expect(match.chains.ah?.certainty).toBe('sure');
  });

  it('geeft geen product als een keten niets passends heeft', () => {
    const match = matchItem('rookworst', {}, catalogs);
    expect(match.chains.ah?.product).not.toBeNull();
    expect(match.chains.jumbo?.product?.id).toBe('j-unox');
    const none = matchItem('drakenfruitsiroop', {}, catalogs);
    expect(none.chains.ah?.product).toBeNull();
  });
});

describe('suggest', () => {
  it('vult een half getypt woord aan en ontdubbelt over ketens', () => {
    const suggestions = suggest('rookw', catalogs);
    const unox = suggestions.find((s) => s.name.toLowerCase().includes('unox'));
    expect(unox?.chains.sort()).toEqual(['ah', 'jumbo']);
    expect(unox?.picks).toEqual({ ah: 'ah-unox', jumbo: 'j-unox' });
    expect(unox?.lowestPrice).toBe(2.99);
    expect(suggestions.some((s) => s.name === 'AH Rookworst')).toBe(true);
  });

  it('geeft niets bij te korte invoer', () => {
    expect(suggest('r', catalogs)).toEqual([]);
    expect(suggest('', catalogs)).toEqual([]);
  });

  it('zet de inhoud in de tekst als die niet al in de naam staat', () => {
    const [first] = suggest('scharreleieren', catalogs);
    expect(first.text).toBe('AH Scharreleieren M 10 stuks');
    const jumboMelk = suggest('jumbo halfvolle melk 1 l', { jumbo })[0];
    expect(jumboMelk.text).toBe('Jumbo Halfvolle Melk 1 L');
  });
});
