/** Actiemechanismen herkennen en doorrekenen. */

import { roundCents } from './units';

export type Mechanism =
  /** Vaste actieprijs per stuk. */
  | { type: 'price'; price: number }
  /** "2 voor 3,99": qty stuks samen voor price. */
  | { type: 'xForPrice'; qty: number; price: number }
  /** "1+1 gratis", "2+1 gratis". */
  | { type: 'xPlusY'; buy: number; free: number }
  /** "2e halve prijs": elk nth-de stuk met percent korting. */
  | { type: 'nthDiscount'; nth: number; percent: number }
  /** "25% korting", eventueel pas vanaf minQty stuks. */
  | { type: 'percent'; percent: number; minQty: number }
  /** "€ 1 korting" per stuk, eventueel pas vanaf minQty stuks. */
  | { type: 'amountOff'; amount: number; minQty: number }
  /** Label is niet te interpreteren; er wordt met de gewone prijs gerekend. */
  | { type: 'unknown' };

function cleanLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/[ _\n\r\t]+/g, ' ')
    .replace(/€/g, ' ')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)\.-/g, '$1.00')
    .replace(/\s+/g, ' ')
    .trim();
}

const PACK_WORDS = '(?:stuks?|st\\.?|x|pak(?:ken)?|fles(?:sen)?|blik(?:ken|jes)?|zak(?:ken|jes)?|bak(?:ken|jes)?|dozen|doos|krat(?:ten)?|bossen|bos|pack)';

/**
 * Zet een actielabel om in een mechanisme. Is er een losse actieprijs per stuk bekend
 * (`promoPrice`) en beschrijft het label geen meerstuksactie, dan wint die prijs.
 */
export function parsePromoLabel(label: string, context: { promoPrice?: number | null } = {}): Mechanism {
  const text = cleanLabel(label);
  const promoPrice = context.promoPrice ?? null;
  const fixed = (): Mechanism => (promoPrice != null && promoPrice > 0 ? { type: 'price', price: promoPrice } : { type: 'unknown' });

  let m = text.match(/(\d+)\s*\+\s*(\d+)(?!\s*(?:jaar|mnd|maanden))/);
  if (m) {
    const buy = Number(m[1]);
    const free = Number(m[2]);
    if (buy > 0 && free > 0 && buy <= 12 && free <= 12) return { type: 'xPlusY', buy, free };
  }

  if (/\b(2e|tweede)\s+(artikel\s+)?gratis\b/.test(text)) return { type: 'xPlusY', buy: 1, free: 1 };
  if (/\b(2e|tweede)\s+(artikel\s+)?(halve prijs|voor de helft|half geld)\b/.test(text)) {
    return { type: 'nthDiscount', nth: 2, percent: 50 };
  }
  m = text.match(/\b(\d)e\s+(?:artikel\s+)?(?:met\s+)?(\d{1,2})\s*%/);
  if (m) return { type: 'nthDiscount', nth: Number(m[1]), percent: Number(m[2]) };

  m = text.match(new RegExp(`(\\d+)\\s*${PACK_WORDS}?\\s*(?:voor|à|a|=)\\s*(\\d+(?:\\.\\d{1,2})?)(?!\\s*%)`));
  if (!m) m = text.match(new RegExp(`(\\d+)\\s*${PACK_WORDS}\\s+(\\d+\\.\\d{2})`));
  if (m) {
    const qty = Number(m[1]);
    const price = Number(m[2]);
    if (qty >= 2 && qty <= 24 && price > 0) return { type: 'xForPrice', qty, price };
    if (qty === 1 && price > 0) return { type: 'price', price };
  }

  m = text.match(/(\d{1,2})\s*%/);
  if (m) {
    if (promoPrice != null && promoPrice > 0) return { type: 'price', price: promoPrice };
    const percent = Number(m[1]);
    const min = text.match(/(?:bij|vanaf)\s+(\d+)/) ?? text.match(new RegExp(`(\\d+)\\s*${PACK_WORDS}\\b`));
    const minQty = min ? Math.max(1, Number(min[1])) : 1;
    if (percent > 0 && percent < 100) return { type: 'percent', percent, minQty };
  }

  if (promoPrice != null && promoPrice > 0) return { type: 'price', price: promoPrice };

  m = text.match(/(\d+(?:\.\d{1,2})?)\s*(?:euro\s+)?korting/);
  if (m && Number(m[1]) > 0) return { type: 'amountOff', amount: Number(m[1]), minQty: 1 };

  m = text.match(/(?:voor|nu|actieprijs|per \w+)\s*(\d+\.\d{2})/) ?? text.match(/^(\d+\.\d{2})$/);
  if (m) return { type: 'price', price: Number(m[1]) };

  return fixed();
}

export interface PromoCost {
  /** Te betalen voor het hele aantal, afgerond op centen. */
  total: number;
  /** Heeft de actie bij dit aantal effect? */
  applied: boolean;
  /** Vanaf hoeveel stuks de actie werkt. */
  minQty: number;
}

/** Rekent uit wat `qty` stuks kosten met de actie, uitgaande van de gewone stuksprijs. */
export function promoCost(mechanism: Mechanism, regularPrice: number, qty: number): PromoCost {
  const regular = (n: number) => n * regularPrice;
  switch (mechanism.type) {
    case 'price':
      return { total: roundCents(qty * mechanism.price), applied: qty > 0, minQty: 1 };
    case 'xForPrice': {
      const groups = Math.floor(qty / mechanism.qty);
      const rest = qty % mechanism.qty;
      return { total: roundCents(groups * mechanism.price + regular(rest)), applied: groups > 0, minQty: mechanism.qty };
    }
    case 'xPlusY': {
      const size = mechanism.buy + mechanism.free;
      const groups = Math.floor(qty / size);
      const rest = qty % size;
      // Voorzichtig gerekend: alleen volledige sets krijgen de gratis stuks.
      const paid = groups * mechanism.buy + rest;
      return { total: roundCents(regular(paid)), applied: groups > 0, minQty: size };
    }
    case 'nthDiscount': {
      const discounted = Math.floor(qty / mechanism.nth);
      return {
        total: roundCents(regular(qty) - discounted * regularPrice * (mechanism.percent / 100)),
        applied: discounted > 0,
        minQty: mechanism.nth,
      };
    }
    case 'percent': {
      const applies = qty >= mechanism.minQty;
      return {
        total: roundCents(applies ? regular(qty) * (1 - mechanism.percent / 100) : regular(qty)),
        applied: applies && qty > 0,
        minQty: mechanism.minQty,
      };
    }
    case 'amountOff': {
      const applies = qty >= mechanism.minQty;
      return {
        total: roundCents(applies ? qty * Math.max(0, regularPrice - mechanism.amount) : regular(qty)),
        applied: applies && qty > 0,
        minQty: mechanism.minQty,
      };
    }
    case 'unknown':
      return { total: roundCents(regular(qty)), applied: false, minQty: 1 };
  }
}

const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });

/** Korte Nederlandse omschrijving van het mechanisme. */
export function describeMechanism(mechanism: Mechanism): string {
  switch (mechanism.type) {
    case 'price':
      return `actieprijs ${euro.format(mechanism.price)}`;
    case 'xForPrice':
      return `${mechanism.qty} voor ${euro.format(mechanism.price)}`;
    case 'xPlusY':
      return `${mechanism.buy}+${mechanism.free} gratis`;
    case 'nthDiscount':
      return mechanism.nth === 2 && mechanism.percent === 50 ? '2e halve prijs' : `${mechanism.nth}e ${mechanism.percent}% korting`;
    case 'percent':
      return mechanism.minQty > 1 ? `${mechanism.percent}% korting bij ${mechanism.minQty} stuks` : `${mechanism.percent}% korting`;
    case 'amountOff':
      return `${euro.format(mechanism.amount)} korting`;
    case 'unknown':
      return 'actie';
  }
}

/** Geldig op `today` (yyyy-mm-dd)? Ontbrekende datums tellen als open einde. */
export function isActiveOn(validFrom: string | null, validUntil: string | null, today: string): boolean {
  if (validFrom && validFrom.slice(0, 10) > today) return false;
  if (validUntil && validUntil.slice(0, 10) < today) return false;
  return true;
}
