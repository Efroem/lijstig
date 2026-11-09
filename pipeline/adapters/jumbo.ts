/**
 * Jumbo: assortiment uit Checkjebon, acties van jumbo.com. Het overzicht geeft titel, label en
 * looptijd; de detailpagina van een actie geeft de gekoppelde producten met hun prijs.
 * Detailpagina's worden een paar dagen bewaard, zodat een dagelijkse verversing licht blijft.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePromoLabel } from '../../src/shared/promo.ts';
import { checkjebonProducts, extractNuxtData, toLocalDate } from './shared.ts';
import type { AdapterContext, ChainAdapter, FetchResult, OfferProductRow, OfferRow } from './types.ts';

const ORIGIN = 'https://www.jumbo.com';
const OVERVIEW_URL = `${ORIGIN}/aanbiedingen/nu`;
const DETAIL_MAX_AGE_MS = 3 * 24 * 3_600_000;

interface PromotionTag {
  text?: string;
  inverse?: boolean;
}

export interface JumboPromotion {
  id: string;
  title?: string;
  subtitle?: string | null;
  url?: string;
  start?: { iso?: string };
  end?: { iso?: string };
  tags?: PromotionTag[];
  products?: JumboProduct[];
}

interface JumboProduct {
  sku?: string;
  title?: string;
  subtitle?: string | null;
  link?: string;
  price?: { price?: number | null; promoPrice?: number | null };
}

interface DetailCache {
  [promotionId: string]: { fetchedAt: string; products: OfferProductRow[] };
}

/** Alle promotie-objecten uit de paginadata, ontdubbeld op id. */
export function collectPromotions(root: unknown): JumboPromotion[] {
  const found = new Map<string, JumboPromotion>();
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const object = value as Record<string, unknown>;
    if (object.__typename === 'Promotion' && typeof object.id === 'string' && typeof object.title === 'string' && Array.isArray(object.tags)) {
      const known = found.get(object.id);
      // De variant met producten (detailpagina) is de volledigste.
      if (!known || (Array.isArray(object.products) && !known.products)) found.set(object.id, object as unknown as JumboPromotion);
    }
    Object.values(object).forEach(walk);
  };
  walk(root);
  return [...found.values()];
}

const NOT_IN_STORE = /alleen online|slijterij/i;

/** Acties die niet in de gewone winkel gelden, tellen niet mee. */
export function isStorePromotion(promotion: JumboPromotion): boolean {
  return !(promotion.tags ?? []).some((tag) => NOT_IN_STORE.test(tag.text ?? ''));
}

export function mapJumboProducts(products: readonly JumboProduct[]): OfferProductRow[] {
  const rows: OfferProductRow[] = [];
  for (const product of products) {
    const cents = product.price?.price;
    if (!product.title || !product.link || typeof cents !== 'number') continue;
    const promoCents = product.price?.promoPrice;
    rows.push({
      productId: product.link.replace(/^\/producten\//, ''),
      name: product.title,
      sizeText: product.subtitle ?? '',
      regularPrice: cents / 100,
      promoPrice: typeof promoCents === 'number' && promoCents < cents ? promoCents / 100 : null,
    });
  }
  return rows;
}

export function toOfferRow(promotion: JumboPromotion, products: OfferProductRow[]): OfferRow {
  const tags = promotion.tags ?? [];
  const main = tags.find((tag) => !tag.inverse && tag.text)?.text ?? '';
  const notes = tags.filter((tag) => tag.inverse && tag.text).map((tag) => tag.text);
  // Geeft Jumbo zelf één actieprijs per stuk voor alle producten, dan gebruiken we die.
  const promoPrices = [...new Set(products.map((p) => p.promoPrice))];
  const promoPrice = promoPrices.length === 1 ? promoPrices[0] : null;
  return {
    id: promotion.id,
    title: promotion.title ?? '',
    description: [promotion.subtitle, ...notes].filter(Boolean).join(' · '),
    label: main,
    mechanism: parsePromoLabel(main, { promoPrice }),
    validFrom: toLocalDate(promotion.start?.iso),
    validUntil: toLocalDate(promotion.end?.iso),
    requiresCard: false,
    url: promotion.url ? ORIGIN + promotion.url : OVERVIEW_URL,
    products,
  };
}

async function fetchOffers(context: AdapterContext): Promise<FetchResult<OfferRow>> {
  const overview = collectPromotions(extractNuxtData<unknown>(await context.http.text(OVERVIEW_URL))).filter(isStorePromotion);
  if (overview.length === 0) throw new Error('Geen acties gevonden op jumbo.com/aanbiedingen');

  const cachePath = join(context.cacheDir, 'jumbo-acties.json');
  let cache: DetailCache = {};
  try {
    if (existsSync(cachePath)) cache = JSON.parse(readFileSync(cachePath, 'utf8')) as DetailCache;
  } catch {
    cache = {};
  }

  const fresh: DetailCache = {};
  const rows: OfferRow[] = [];
  let fetched = 0;
  let failed = 0;
  for (const promotion of overview) {
    const cached = cache[promotion.id];
    let products = cached?.products ?? [];
    const stale = !cached || Date.now() - new Date(cached.fetchedAt).getTime() > DETAIL_MAX_AGE_MS;
    if (stale && promotion.url) {
      try {
        const html = await context.http.text(ORIGIN + promotion.url);
        const detail = collectPromotions(extractNuxtData<unknown>(html)).find((p) => p.id === promotion.id && p.products);
        products = mapJumboProducts(detail?.products ?? []);
        fresh[promotion.id] = { fetchedAt: new Date().toISOString(), products };
        fetched++;
        if (fetched % 25 === 0) context.log(`  Jumbo: ${fetched} actiepagina's opgehaald…`);
      } catch {
        // Zonder detailpagina staat de actie wel in het overzicht, maar zonder gekoppelde producten.
        failed++;
        if (cached) fresh[promotion.id] = cached;
      }
    } else if (cached) {
      fresh[promotion.id] = cached;
    }
    rows.push(toOfferRow(promotion, products));
  }
  writeFileSync(cachePath, JSON.stringify(fresh));
  if (failed > 0) context.log(`  Jumbo: ${failed} actiepagina's niet opgehaald`);
  return { rows, source: { id: 'jumbo.com', label: 'jumbo.com', url: OVERVIEW_URL } };
}

export const jumbo: ChainAdapter = {
  chain: 'jumbo',
  products: checkjebonProducts('jumbo'),
  offers: { fetch: fetchOffers },
};
