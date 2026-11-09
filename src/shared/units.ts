/** Hoeveelheden uit productteksten halen en eenheidsprijzen berekenen. */

export type UnitKind = 'g' | 'ml' | 'st';

/** Hoeveelheid in basiseenheden: gram, milliliter of stuks. */
export interface Quantity {
  amount: number;
  kind: UnitKind;
}

const UNITS: Record<string, { kind: UnitKind; factor: number }> = {
  mg: { kind: 'g', factor: 0.001 },
  g: { kind: 'g', factor: 1 },
  gr: { kind: 'g', factor: 1 },
  gram: { kind: 'g', factor: 1 },
  kg: { kind: 'g', factor: 1000 },
  kilo: { kind: 'g', factor: 1000 },
  kilogram: { kind: 'g', factor: 1000 },
  ml: { kind: 'ml', factor: 1 },
  milliliter: { kind: 'ml', factor: 1 },
  cl: { kind: 'ml', factor: 10 },
  centiliter: { kind: 'ml', factor: 10 },
  dl: { kind: 'ml', factor: 100 },
  l: { kind: 'ml', factor: 1000 },
  lt: { kind: 'ml', factor: 1000 },
  ltr: { kind: 'ml', factor: 1000 },
  liter: { kind: 'ml', factor: 1000 },
  liters: { kind: 'ml', factor: 1000 },
};

const PIECE_WORDS = [
  'st', 'stk', 'stuk', 'stuks', 'rol', 'rollen', 'tabletten', 'tabs', 'capsules', 'caps', 'cups', 'pads',
  'zakjes', 'zakje', 'wasbeurten', 'plakken', 'eieren', 'doekjes', 'sachets', 'blikjes', 'flesjes', 'pack',
  'pak', 'bos', 'bosje',
];
for (const word of PIECE_WORDS) UNITS[word] = { kind: 'st', factor: 1 };

const UNIT_PATTERN = Object.keys(UNITS)
  .sort((a, b) => b.length - a.length)
  .join('|');

// Optioneel multipack ("6 x"), getal met komma of punt, eenheid.
const QUANTITY_RE = new RegExp(
  `(?<![a-z0-9.,])(?:(\\d+)\\s*[x×*]\\s*)?(\\d+(?:[.,]\\d+)?)\\s*(${UNIT_PATTERN})(?![a-z])`,
  'g',
);

function toNumber(raw: string, unit: string): number {
  // "1.000 g" is duizend gram, "1.5 l" is anderhalve liter.
  if (/^\d{1,3}\.\d{3}$/.test(raw) && (unit === 'g' || unit === 'gr' || unit === 'gram' || unit === 'ml')) {
    return Number(raw.replace('.', ''));
  }
  return Number(raw.replace(',', '.'));
}

function findQuantities(text: string): Quantity[] {
  const lower = text.toLowerCase();
  const found: Quantity[] = [];
  for (const match of lower.matchAll(QUANTITY_RE)) {
    const [, multi, raw, unit] = match;
    const def = UNITS[unit];
    const value = toNumber(raw, unit) * (multi ? Number(multi) : 1) * def.factor;
    if (Number.isFinite(value) && value > 0) {
      found.push({ amount: Math.round(value * 1000) / 1000, kind: def.kind });
    }
  }
  return found;
}

/**
 * Hoeveelheid uit een inhoud-veld ("1,5 l", "Per 350 g", "6 x 33 cl") of, als dat niets
 * oplevert, uit de productnaam ("Jumbo Druiven Wit 500 g").
 */
export function parseQuantity(sizeText: string | null | undefined, name?: string): Quantity | null {
  if (sizeText) {
    const fromSize = findQuantities(sizeText);
    if (fromSize.length > 0) return fromSize[0];
    if (/\b(per stuk|los|stuk)\b/i.test(sizeText)) return { amount: 1, kind: 'st' };
  }
  if (name) {
    // In namen staat de inhoud bijna altijd achteraan ("... maat 4 9-14 kg 40 stuks").
    const fromName = findQuantities(name);
    if (fromName.length > 0) return fromName[fromName.length - 1];
  }
  return null;
}

/** Haalt een hoeveelheid uit vrije invoer en geeft de rest van de tekst terug. */
export function splitQuantityFromQuery(query: string): { text: string; quantity: Quantity | null } {
  const lower = query.toLowerCase();
  const matches = [...lower.matchAll(QUANTITY_RE)];
  if (matches.length === 0) return { text: query.trim(), quantity: null };
  const last = matches[matches.length - 1];
  const quantity = findQuantities(last[0])[0] ?? null;
  const start = last.index ?? 0;
  const text = (query.slice(0, start) + ' ' + query.slice(start + last[0].length)).replace(/\s+/g, ' ').trim();
  // "10 eieren": het telwoord is hier zelf het product.
  if (!text) return { text: last[3].length > 3 ? last[3] : query.trim(), quantity };
  return { text, quantity };
}

export function sameQuantity(a: Quantity | null, b: Quantity | null, tolerance = 0.05): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  const max = Math.max(a.amount, b.amount);
  return max > 0 && Math.abs(a.amount - b.amount) / max <= tolerance;
}

export type UnitLabel = 'kg' | 'l' | 'stuk';

export interface UnitPrice {
  value: number;
  per: UnitLabel;
}

export function unitLabel(kind: UnitKind): UnitLabel {
  return kind === 'g' ? 'kg' : kind === 'ml' ? 'l' : 'stuk';
}

/** Prijs per kg, liter of stuk. */
export function unitPrice(price: number, quantity: Quantity | null): UnitPrice | null {
  if (!quantity || quantity.amount <= 0) return null;
  const scale = quantity.kind === 'st' ? 1 : 1000;
  return { value: (price / quantity.amount) * scale, per: unitLabel(quantity.kind) };
}

const decimal = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 });

export function formatQuantity(quantity: Quantity): string {
  if (quantity.kind === 'st') return quantity.amount === 1 ? '1 stuk' : `${decimal.format(quantity.amount)} stuks`;
  const big = quantity.kind === 'g' ? 'kg' : 'l';
  const small = quantity.kind === 'g' ? 'g' : 'ml';
  if (quantity.amount >= 1000) return `${decimal.format(quantity.amount / 1000)} ${big}`;
  return `${decimal.format(quantity.amount)} ${small}`;
}

const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });

export function formatEuro(value: number): string {
  return euro.format(value);
}

export function formatUnitPrice(price: UnitPrice): string {
  return `${euro.format(price.value)}/${price.per}`;
}

/** Rondt af op hele centen, zoals op de kassabon. */
export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
