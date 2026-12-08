/**
 * Jumbo: alles uit de eigen webwinkel.
 *
 * - Assortiment: de productoverzichten /producten/?offSet=N (expliciet toegestaan in robots.txt,
 *   24 producten per pagina). Per product: actuele prijs, actieprijs, prijs per eenheid, foto en
 *   de acties waaraan het meedoet.
 * - Aanbiedingen: /aanbiedingen/nu voor titel, label en looptijd; de producten per actie komen uit
 *   dezelfde crawl. Alleen acties die niet in de crawl zitten, worden los opgehaald.
 * - Terugval voor het assortiment: de open dataset van Checkjebon (zonder foto's).
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePromoLabel } from '../../src/shared/promo.ts';
import { parseQuantity, type Quantity } from '../../src/shared/units.ts';
import { crawl } from '../lib/crawl.ts';
import { extractNuxtData, toLocalDate } from '../lib/page.ts';
import { checkjebonProducts } from './checkjebon.ts';
import type { ChainSource, FetchResult, OfferProductRow, OfferRow, ProductRow, RunContext } from './types.ts';

const ORIGIN = 'https://www.jumbo.com';
const LIST_URL = `${ORIGIN}/producten/`;
const OVERVIEW_URL = `${ORIGIN}/aanbiedingen/nu`;
const PAGE_SIZE = 24;
/** Een opgeslagen crawl is bruikbaar voor de aanbiedingen zolang die niet ouder is dan dit. */
const CATALOG_MAX_AGE_MS = 26 * 3_600_000;
const SOURCE = { id: 'jumbo.com', label: 'jumbo.com', url: LIST_URL };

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

export interface JumboProduct {
  id?: string;
  sku?: string;
  title?: string;
  subtitle?: string | null;
  brand?: string | null;
  link?: string;
  image?: string;
  availability?: { reason?: string | null } | null;
  price?: { price?: number | null; promoPrice?: number | null; pricePerUnit?: { price?: number; unit?: string } | null };
  promotions?: { id?: string }[];
}

// ---- Productoverzicht ----

export interface ListPage {
  start: number;
  count: number;
  products: JumboProduct[];
}

export function parseListPage(html: string): ListPage {
  const root = extractNuxtData<{ pinia?: { productStore?: { start?: number; count?: number; products?: JumboProduct[] } } }>(html);
  const store = root?.pinia?.productStore;
  if (!store || !Array.isArray(store.products)) throw new Error('Geen productoverzicht in de pagina');
  return { start: Number(store.start) || 0, count: Number(store.count) || 0, products: store.products.filter(Boolean) };
}

/**
 * Inhoud afgeleid uit prijs en prijs per eenheid, als de titel er niets over zegt:
 * € 1,99 bij € 0,40 per stuk is 5 stuks; € 2,89 bij € 24,08 per kg is 120 g.
 */
export function quantityFromUnitPrice(price: number, perUnit: { price?: number; unit?: string } | null | undefined): Quantity | null {
  const unitPrice = perUnit?.price;
  if (!unitPrice || unitPrice <= 0 || !price) return null;
  const ratio = price / unitPrice;
  const unit = (perUnit?.unit ?? '').toLowerCase();
  if (unit === 'pieces' || unit === 'piece' || unit === 'stuk') {
    const pieces = Math.round(ratio);
    return pieces >= 1 && Math.abs(ratio - pieces) < 0.15 ? { amount: pieces, kind: 'st' } : null;
  }
  const kind = unit === 'kg' ? 'g' : unit === 'l' || unit === 'liter' ? 'ml' : null;
  if (!kind) return null;
  const amount = ratio * 1000;
  const rounded = amount >= 100 ? Math.round(amount / 5) * 5 : Math.round(amount);
  return rounded > 0 ? { amount: rounded, kind } : null;
}

export function productId(product: JumboProduct): string | null {
  return product.link ? product.link.replace(/^\/producten\//, '') : null;
}

export function listProductToRow(product: JumboProduct): ProductRow | null {
  const id = productId(product);
  const cents = product.price?.price;
  if (!id || !product.title || typeof cents !== 'number' || cents <= 0) return null;
  // Uit het assortiment gehaald: niet meer te koop.
  if (product.availability?.reason === 'DELISTED') return null;
  const price = cents / 100;
  const sizeText = product.subtitle?.trim() ?? '';
  return {
    id,
    name: product.title.trim(),
    brand: product.brand ?? null,
    sizeText,
    quantity: parseQuantity(sizeText, product.title) ?? quantityFromUnitPrice(cents, product.price?.pricePerUnit),
    price,
    link: null,
    image: product.image?.startsWith('https://') ? product.image : null,
  };
}

interface CatalogEntry {
  name: string;
  sizeText: string;
  regular: number;
  promo: number | null;
  image: string | null;
}

/** Resultaat van één crawl: producten en per actie de productnummers. */
export interface JumboCatalog {
  fetchedAt: string;
  rows: ProductRow[];
  entries: Record<string, CatalogEntry>;
  promotions: Record<string, string[]>;
}

export function buildCatalog(pages: readonly ListPage[], fetchedAt: string): JumboCatalog {
  const rows = new Map<string, ProductRow>();
  const entries: Record<string, CatalogEntry> = {};
  const promotions: Record<string, string[]> = {};
  for (const page of pages) {
    for (const product of page.products) {
      const row = listProductToRow(product);
      if (!row || rows.has(row.id)) continue;
      rows.set(row.id, row);
      const promo = product.price?.promoPrice;
      entries[row.id] = {
        name: row.name,
        sizeText: row.sizeText,
        regular: row.price,
        promo: typeof promo === 'number' && promo > 0 && promo < (product.price?.price ?? 0) ? promo / 100 : null,
        image: row.image ?? null,
      };
      for (const promotion of product.promotions ?? []) {
        if (!promotion?.id) continue;
        (promotions[promotion.id] ??= []).push(row.id);
      }
    }
  }
  return { fetchedAt, rows: [...rows.values()], entries, promotions };
}

async function crawlCatalog(context: RunContext): Promise<JumboCatalog> {
  const first = parseListPage(await context.http.text(`${LIST_URL}?offSet=0`));
  if (first.count < 1000) throw new Error(`Jumbo meldt maar ${first.count} producten`);
  const urls: string[] = [];
  for (let offset = PAGE_SIZE; offset < first.count; offset += PAGE_SIZE) urls.push(`${LIST_URL}?offSet=${offset}`);
  context.log(`  Jumbo: ${first.count} producten, ${urls.length + 1} pagina's`);
  const { results } = await crawl(context, urls, parseListPage, { label: 'Jumbo', maxFailureRatio: 0.05, logEvery: 100 });
  const catalog = buildCatalog([first, ...results], new Date().toISOString());
  // Bewaren voor de aanbiedingen in een latere run, als het assortiment dan nog vers is.
  writeFileSync(join(context.cacheDir, 'jumbo-catalogus.json'), JSON.stringify({ ...catalog, rows: [] }));
  return catalog;
}

function loadCachedCatalog(context: RunContext): JumboCatalog | null {
  try {
    const path = join(context.cacheDir, 'jumbo-catalogus.json');
    if (!existsSync(path)) return null;
    const catalog = JSON.parse(readFileSync(path, 'utf8')) as JumboCatalog;
    return context.now.getTime() - new Date(catalog.fetchedAt).getTime() < CATALOG_MAX_AGE_MS ? catalog : null;
  } catch {
    return null;
  }
}

const catalogOnce = (context: RunContext) => context.memo('jumbo-catalogus', () => crawlCatalog(context));

// ---- Aanbiedingen ----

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
      image: product.image?.startsWith('https://') ? product.image : null,
    });
  }
  return rows;
}

/**
 * Producten van een actie op de detailpagina. Tot eind november 2026 hingen ze aan de actie zelf;
 * sindsdien staan ze in een apart blok "promotion-products:<id>". Beide worden gelezen.
 */
export function detailProducts(root: unknown, promotionId: string): JumboProduct[] {
  // In het nieuwe formaat staan aan de actie alleen nog stubs (id zonder titel of prijs).
  const detail = collectPromotions(root).find((p) => p.id === promotionId && p.products?.some((x) => x.title && x.link));
  if (detail?.products) return detail.products;
  const data = (root as { data?: Record<string, { products?: unknown } | undefined> } | null)?.data;
  const separate = data?.[`promotion-products:${promotionId}`]?.products;
  return Array.isArray(separate) ? (separate as JumboProduct[]) : [];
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

/** Actieproducten uit de crawl, in het formaat van een actieregel. */
export function catalogOfferProducts(catalog: JumboCatalog, promotionId: string): OfferProductRow[] {
  return (catalog.promotions[promotionId] ?? []).flatMap((id) => {
    const entry = catalog.entries[id];
    return entry ? [{ productId: id, name: entry.name, sizeText: entry.sizeText, regularPrice: entry.regular, promoPrice: entry.promo, image: entry.image }] : [];
  });
}

async function fetchOffers(context: RunContext): Promise<FetchResult<OfferRow>> {
  const overview = collectPromotions(extractNuxtData<unknown>(await context.http.text(OVERVIEW_URL))).filter(isStorePromotion);
  if (overview.length === 0) throw new Error('Geen acties gevonden op jumbo.com/aanbiedingen');

  let catalog = loadCachedCatalog(context);
  if (!catalog) {
    try {
      catalog = await catalogOnce(context);
    } catch (error) {
      context.log(`  Jumbo: geen productcrawl beschikbaar (${error instanceof Error ? error.message : String(error)}); acties los ophalen`);
    }
  }

  const rows: OfferRow[] = [];
  let separate = 0;
  for (const promotion of overview) {
    let products = catalog ? catalogOfferProducts(catalog, promotion.id) : [];
    // Niet in de crawl (bijvoorbeeld een nieuwe actie): de actiepagina zelf bekijken.
    if (products.length === 0 && promotion.url) {
      try {
        products = mapJumboProducts(detailProducts(extractNuxtData<unknown>(await context.http.text(ORIGIN + promotion.url)), promotion.id));
        separate++;
      } catch {
        // Dan staat de actie wel in het overzicht, maar zonder gekoppelde producten.
      }
    }
    rows.push(toOfferRow(promotion, products));
  }
  if (separate > 0) context.log(`  Jumbo: ${separate} actiepagina's los opgehaald`);
  return { rows, source: { id: 'jumbo.com', label: 'jumbo.com', url: OVERVIEW_URL } };
}

export const jumbo: ChainSource = {
  chain: 'jumbo',
  products: {
    note: 'Actuele prijs en foto van jumbo.com.',
    fetch: async (context) => {
      const catalog = await catalogOnce(context);
      return { rows: catalog.rows, source: SOURCE, urlPrefix: LIST_URL };
    },
  },
  productsFallback: checkjebonProducts('jumbo'),
  offers: { fetch: fetchOffers },
};
