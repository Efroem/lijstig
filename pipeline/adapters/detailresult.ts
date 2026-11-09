/**
 * Dirk en DekaMarkt draaien op hetzelfde platform (Detailresult). De aanbiedingenpagina bevat
 * alle acties met normale prijs, actieprijs, looptijd en gekoppelde producten in de paginadata.
 */

import { parsePromoLabel, type Mechanism } from '../../src/shared/promo.ts';
import { extractNuxtData } from './shared.ts';
import type { Dataset, OfferProductRow, OfferRow } from './types.ts';

interface RawOfferProduct {
  productId?: number;
  normalPrice?: number;
  offerPrice?: number;
  productInformation?: { headerText?: string; packaging?: string; brand?: string } | null;
}

interface RawOffer {
  offerId?: number;
  headerText?: string;
  packaging?: string;
  subText?: string;
  offerPrice?: number;
  normalPrice?: number;
  textPriceSign?: string;
  startDate?: string;
  endDate?: string;
  disclaimerStartDate?: string;
  disclaimerEndDate?: string;
  products?: (RawOfferProduct | null)[];
}

/** Zoekt alle actie-objecten in de paginadata, waar ze ook hangen. */
function collectOffers(root: unknown): RawOffer[] {
  const found = new Map<number, RawOffer>();
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const object = value as Record<string, unknown>;
    if (typeof object.offerId === 'number' && typeof object.headerText === 'string' && Array.isArray(object.products)) {
      if (!found.has(object.offerId)) found.set(object.offerId, object as RawOffer);
      return;
    }
    Object.values(object).forEach(walk);
  };
  walk(root);
  return [...found.values()];
}

function positive(value: number | undefined): number | null {
  return typeof value === 'number' && value > 0 ? value : null;
}

/**
 * Actieprijs per stuk. Bij meerstuksacties ("2 voor", "1+1") geeft de bron hier gewoon de
 * normale prijs; dat is dan geen actieprijs en mag het label niet overstemmen.
 */
function unitPromo(offerPrice: number | undefined, regularPrice: number | null): number | null {
  const promo = positive(offerPrice);
  if (promo === null) return null;
  return regularPrice === null || promo < regularPrice - 0.001 ? promo : null;
}

function datePart(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

export function parseDetailresultOffers(html: string, offersUrl: string): OfferRow[] {
  return mapDetailresultOffers(extractNuxtData<unknown>(html), offersUrl);
}

/** Zet de (al uitgepakte) paginadata om naar actieregels. */
export function mapDetailresultOffers(root: unknown, offersUrl: string): OfferRow[] {
  const rows: OfferRow[] = [];
  for (const offer of collectOffers(root)) {
    const sign = (offer.textPriceSign ?? '').replace(/[_\s]+/g, ' ').trim();
    // "ACTIE" zegt niets extra's; de prijs zelf is dan de actie.
    const label = /^actie$/i.test(sign) ? '' : /^probeer ?prijs$/i.test(sign) ? 'Probeerprijs' : sign;
    const description = [offer.packaging, offer.subText].map((s) => s?.trim()).filter(Boolean).join(' · ');
    const base = {
      title: offer.headerText ?? '',
      description,
      label,
      validFrom: datePart(offer.disclaimerStartDate) ?? datePart(offer.startDate),
      validUntil: datePart(offer.disclaimerEndDate) ?? datePart(offer.endDate),
      requiresCard: false,
      url: offersUrl,
    };

    // Per product kan de actieprijs verschillen; elk mechanisme wordt een eigen actieregel.
    const groups = new Map<string, { mechanism: Mechanism; products: OfferProductRow[] }>();
    const add = (mechanism: Mechanism, product: OfferProductRow) => {
      const key = JSON.stringify(mechanism);
      const group = groups.get(key);
      if (group) group.products.push(product);
      else groups.set(key, { mechanism, products: [product] });
    };

    const products = (offer.products ?? []).filter((p): p is RawOfferProduct => Boolean(p?.productId));
    for (const product of products) {
      const regularPrice = positive(product.normalPrice);
      const promoPrice = unitPromo(product.offerPrice, regularPrice);
      add(parsePromoLabel(sign, { promoPrice }), {
        productId: String(product.productId),
        name: product.productInformation?.headerText?.trim() || base.title,
        sizeText: product.productInformation?.packaging?.trim() ?? '',
        regularPrice,
        promoPrice,
      });
    }
    if (products.length === 0) {
      const mechanism = parsePromoLabel(sign, { promoPrice: unitPromo(offer.offerPrice, positive(offer.normalPrice)) });
      // Zonder productlijst is alleen een vaste actieprijs bruikbaar als prijs per stuk.
      const fixed = mechanism.type === 'price';
      add(mechanism, {
        productId: null,
        name: base.title,
        sizeText: offer.packaging?.trim() ?? '',
        regularPrice: fixed ? positive(offer.normalPrice) : null,
        promoPrice: fixed ? mechanism.price : null,
      });
    }

    let index = 0;
    for (const group of groups.values()) {
      rows.push({ ...base, id: index === 0 ? String(offer.offerId) : `${offer.offerId}-${index}`, mechanism: group.mechanism, products: group.products });
      index++;
    }
  }
  return rows;
}

export function detailresultOffers(origin: string, label: string): Dataset<OfferRow> {
  const url = `${origin}/aanbiedingen`;
  return {
    fetch: async (context) => {
      const rows = parseDetailresultOffers(await context.http.text(url), url);
      if (rows.length === 0) throw new Error(`Geen aanbiedingen gevonden op ${url}`);
      return { rows, source: { id: label, label, url } };
    },
  };
}
