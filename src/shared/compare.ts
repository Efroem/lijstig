/** Per lijstregel uitrekenen wat het gekozen product bij elke keten kost, met acties. */

import type { ChainId } from './chains';
import type { Certainty, ItemMatch, UnsureReason } from './matching';
import { isActiveOn, promoCost } from './promo';
import type { Offer, OfferProduct, Product } from './types';
import { roundCents, sameQuantity, unitPrice, type Quantity, type UnitPrice } from './units';

export interface ActiveOffer {
  offer: Offer;
  product: OfferProduct;
}

export type OfferIndex = ReadonlyMap<string, ActiveOffer[]>;

export function offerKey(chain: ChainId, productId: string): string {
  return `${chain}:${productId}`;
}

/** Index van de op `today` geldige aanbiedingen per product. */
export function buildOfferIndex(offers: readonly Offer[], today: string): OfferIndex {
  const index = new Map<string, ActiveOffer[]>();
  for (const offer of offers) {
    if (!isActiveOn(offer.validFrom, offer.validUntil, today)) continue;
    for (const product of offer.products) {
      if (!product.productId) continue;
      const key = offerKey(offer.chain, product.productId);
      const list = index.get(key);
      if (list) list.push({ offer, product });
      else index.set(key, [{ offer, product }]);
    }
  }
  return index;
}

export interface PriceLine {
  chain: ChainId;
  product: Product;
  certainty: Certainty;
  reason?: UnsureReason;
  /** Aantal verpakkingen. */
  count: number;
  /** Gewone prijs per verpakking. */
  regularPrice: number;
  regularTotal: number;
  /** Te betalen aan de kassa, met de actie als die bij dit aantal geldt. */
  total: number;
  /** Beste lopende actie voor dit product, ook als die bij dit aantal nog niet geldt. */
  offer: Offer | null;
  offerApplied: boolean;
  /** Vanaf hoeveel stuks de actie werkt. */
  offerMinQty: number;
  /** Effectieve prijs per kg, liter of stuk (na actie). */
  perUnit: UnitPrice | null;
  /** Bedrag omgerekend naar de referentie-inhoud, zodat ketens optelbaar vergelijkbaar zijn. */
  comparable: number;
  /** Verpakking wijkt af van de referentie-inhoud. */
  sizeDiffers: boolean;
}

export interface ItemComparison {
  reference: Quantity | null;
  /** Waarop wordt vergeleken: verpakkingsprijs, of eenheidsprijs als de verpakkingen verschillen. */
  basis: 'prijs' | 'eenheidsprijs';
  lines: Partial<Record<ChainId, PriceLine>>;
  /** Ketens (van de gevraagde) zonder passend product. */
  missing: ChainId[];
  cheapest: ChainId | null;
}

/** Prijsregel voor één product bij één aantal, met de voordeligste geldige actie. */
export function priceProduct(product: Product, count: number, offers: OfferIndex): Omit<PriceLine, 'chain' | 'certainty' | 'reason' | 'comparable' | 'sizeDiffers'> {
  const active = offers.get(offerKey(product.chain, product.id)) ?? [];
  let regularPrice = product.price;
  let best: { offer: Offer; total: number; applied: boolean; minQty: number; regular: number } | null = null;
  for (const { offer, product: offerProduct } of active) {
    const regular = offerProduct.regularPrice ?? product.price;
    const cost = promoCost(offer.mechanism, regular, count);
    // Een actie die duurder uitkomt dan de gewone prijs is geen actie (of een verkeerde koppeling).
    if (offer.mechanism.type !== 'unknown' && cost.applied && cost.total > roundCents(regular * count) + 0.001) continue;
    const better = !best || (cost.applied && !best.applied) || (cost.applied === best.applied && cost.total < best.total);
    if (better) best = { offer, total: cost.total, applied: cost.applied, minQty: cost.minQty, regular };
  }
  if (best) regularPrice = best.regular;
  const regularTotal = roundCents(regularPrice * count);
  const total = best?.applied ? Math.min(best.total, regularTotal) : regularTotal;
  const perUnit = product.quantity ? unitPrice(total / count, product.quantity) : null;
  return {
    product,
    count,
    regularPrice,
    regularTotal,
    total,
    offer: best?.offer ?? null,
    offerApplied: Boolean(best?.applied),
    offerMinQty: best?.minQty ?? 1,
    perUnit,
  };
}

/** Vergelijkt één lijstregel over de gevraagde ketens. */
export function compareItem(match: ItemMatch, count: number, offers: OfferIndex, chains: readonly ChainId[]): ItemComparison {
  const lines: Partial<Record<ChainId, PriceLine>> = {};
  const missing: ChainId[] = [];
  const reference = match.reference;
  let basis: ItemComparison['basis'] = 'prijs';
  let cheapest: ChainId | null = null;

  for (const chain of chains) {
    const chainMatch = match.chains[chain];
    if (!chainMatch?.product) {
      missing.push(chain);
      continue;
    }
    const priced = priceProduct(chainMatch.product, count, offers);
    const quantity = chainMatch.product.quantity;
    let comparable = priced.total;
    let sizeDiffers = false;
    if (reference && quantity && quantity.kind === reference.kind && !sameQuantity(quantity, reference, 0.05)) {
      comparable = roundCents((priced.total * reference.amount) / quantity.amount);
      sizeDiffers = true;
      basis = 'eenheidsprijs';
    }
    lines[chain] = { ...priced, chain, certainty: chainMatch.certainty, reason: chainMatch.reason, comparable, sizeDiffers };
    if (cheapest === null || comparable < lines[cheapest]!.comparable) cheapest = chain;
  }
  return { reference, basis, lines, missing, cheapest };
}
