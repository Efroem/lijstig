/**
 * Aldi: eigen adapter op aldi.nl. Het assortiment staat per categoriepagina in de paginadata
 * (`algoliaState`), de weekaanbiedingen op /aanbiedingen.html (`apiData`).
 */

import { parsePromoLabel, type Mechanism } from '../../src/shared/promo.ts';
import { extractNextData } from './shared.ts';
import type { AdapterContext, ChainAdapter, FetchResult, OfferRow, ProductRow } from './types.ts';

const ORIGIN = 'https://www.aldi.nl';
const SITEMAP_URL = `${ORIGIN}/sitemaps/.aldi-nord-sitemap-pages.xml`;
const OFFERS_URL = `${ORIGIN}/aanbiedingen.html`;
const SOURCE = { id: 'aldi.nl', label: 'aldi.nl', url: `${ORIGIN}/producten.html` };

interface AldiPrice {
  priceValue?: number;
  strikePrice?: { strikePriceValue?: number };
  priceTagLabels?: { promoText1?: string };
  validFrom?: number;
  validUntil?: number;
  validFromLocalDate?: string;
  validUntilLocalDate?: string;
}

export interface AldiProduct {
  objectID: string;
  name?: string;
  brandName?: string;
  salesUnit?: string;
  shortDescription?: string;
  productSlug?: string;
  currentPrice?: AldiPrice;
  promotionPrices?: AldiPrice[];
  assets?: { type?: string; url?: string }[];
}

interface CategoryPage {
  props: { pageProps: { algoliaState?: { initialResults?: Record<string, { results?: { hits?: AldiProduct[] }[] }> } } };
}

interface OffersPage {
  props: { pageProps: { apiData?: string | [string, { res?: { algoliaDataMap?: Record<string, AldiProduct> } }][] } };
}

function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());
}

/** Aldi zet het merk in een apart veld, in hoofdletters. */
export function aldiName(product: AldiProduct): string {
  const name = (product.name ?? '').trim();
  const brand = (product.brandName ?? '').trim();
  if (!brand || name.toLowerCase().includes(brand.toLowerCase())) return name;
  return `${titleCase(brand)} ${name}`;
}

/** Productfoto in een klein formaat (Scene7 schaalt zelf). */
export function aldiImage(product: AldiProduct): string | null {
  const assets = product.assets ?? [];
  const asset = assets.find((a) => a.type === 'primary') ?? assets.find((a) => a.type !== 'seal');
  const url = asset?.url?.split('?')[0];
  return url && url.startsWith('https://') ? `${url}?wid=240&hei=240&fit=constrain` : null;
}

/** "2 VOOR": de getoonde prijs is dan de prijs van de hele set. */
function bundleSize(price: AldiPrice): number {
  const match = price.priceTagLabels?.promoText1?.match(/^(\d+)\s+VOOR$/i);
  return match ? Math.max(1, Number(match[1])) : 1;
}

/** Leaf-categorieën uit de sitemap: pagina's waar geen andere pagina onder hangt. */
export function categoryUrlsFromSitemap(xml: string): string[] {
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()).filter((url) => url.startsWith(`${ORIGIN}/producten/`) && url.endsWith('.html'));
  const paths = new Set(urls.map((url) => url.slice(0, -'.html'.length)));
  return urls.filter((url) => {
    const base = `${url.slice(0, -'.html'.length)}/`;
    for (const path of paths) if (path.startsWith(base)) return false;
    return true;
  });
}

export function parseCategoryPage(html: string): ProductRow[] {
  const data = extractNextData<CategoryPage>(html);
  const rows: ProductRow[] = [];
  for (const index of Object.values(data.props.pageProps.algoliaState?.initialResults ?? {})) {
    for (const result of index.results ?? []) {
      for (const hit of result.hits ?? []) {
        const current = hit.currentPrice;
        if (!hit.objectID || !hit.name || typeof current?.priceValue !== 'number') continue;
        const size = bundleSize(current);
        rows.push({
          id: hit.objectID,
          name: aldiName(hit),
          brand: hit.brandName ?? null,
          sizeText: (hit.salesUnit ?? '').replace(/\.$/, ''),
          // Bij een setprijs ("2 VOOR") is de stuksprijs de doorgestreepte prijs gedeeld door het aantal.
          price: size > 1 ? (current.strikePrice?.strikePriceValue ?? current.priceValue) / size : current.priceValue,
          link: hit.productSlug ? `${hit.productSlug}.html` : '',
          image: aldiImage(hit),
        });
      }
    }
  }
  return rows;
}

async function fetchProducts(context: AdapterContext): Promise<FetchResult<ProductRow>> {
  const urls = categoryUrlsFromSitemap(await context.http.text(SITEMAP_URL));
  if (urls.length < 20) throw new Error(`Aldi-sitemap gaf maar ${urls.length} categorieën`);
  const byId = new Map<string, ProductRow>();
  let failed = 0;
  for (const url of urls) {
    try {
      for (const row of parseCategoryPage(await context.http.text(url))) byId.set(row.id, row);
    } catch (error) {
      failed++;
      context.log(`  Aldi: ${url} overgeslagen (${error instanceof Error ? error.message : String(error)})`);
      // Losse kapotte pagina's zijn geen ramp; valt een groot deel uit, dan is de bron stuk.
      if (failed > urls.length * 0.2) throw new Error(`Aldi: ${failed} van ${urls.length} categoriepagina's mislukt`);
    }
  }
  return { rows: [...byId.values()], source: SOURCE, urlPrefix: `${ORIGIN}/product/` };
}

function unixToDate(seconds: number | undefined): string | null {
  if (!seconds) return null;
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date(seconds * 1000));
}

export function parseOffersPage(html: string): OfferRow[] {
  const data = extractNextData<OffersPage>(html);
  const raw = data.props.pageProps.apiData;
  const calls = typeof raw === 'string' ? (JSON.parse(raw) as Exclude<typeof raw, string>) : (raw ?? []);
  const rows: OfferRow[] = [];
  for (const [name, body] of calls ?? []) {
    if (name !== 'OFFER_GET') continue;
    for (const item of Object.values(body.res?.algoliaDataMap ?? {})) {
      // promotionPrices beschrijft de actie (ook als die pas later deze week ingaat).
      const price = item.promotionPrices?.[0] ?? item.currentPrice;
      if (!item.objectID || !item.name || typeof price?.priceValue !== 'number') continue;
      const size = bundleSize(price);
      const strike = price.strikePrice?.strikePriceValue ?? null;
      const label = price.priceTagLabels?.promoText1 ?? '';
      const mechanism: Mechanism = size > 1 ? { type: 'xForPrice', qty: size, price: price.priceValue } : parsePromoLabel(label, { promoPrice: price.priceValue });
      const name = aldiName(item);
      const sizeText = (item.salesUnit ?? '').replace(/\.$/, '');
      rows.push({
        id: item.objectID,
        title: name,
        description: sizeText,
        // "v.a. wo. 11.11." is geen actietekst maar een ingangsdatum; die staat al in de looptijd.
        label: /^v\.a\./i.test(label) ? '' : label,
        mechanism,
        validFrom: price.validFromLocalDate ?? unixToDate(price.validFrom),
        validUntil: price.validUntilLocalDate ?? unixToDate(price.validUntil),
        requiresCard: false,
        url: item.productSlug ? `${ORIGIN}/product/${item.productSlug}.html` : OFFERS_URL,
        products: [
          {
            productId: item.objectID,
            name,
            sizeText,
            regularPrice: strike !== null ? strike / size : null,
            promoPrice: size > 1 ? price.priceValue / size : price.priceValue,
            image: aldiImage(item),
          },
        ],
      });
    }
  }
  return rows;
}

export const aldi: ChainAdapter = {
  chain: 'aldi',
  products: {
    note: 'Prijs van aldi.nl, opgehaald per categoriepagina. Aldi toont online niet het hele winkelassortiment.',
    fetch: fetchProducts,
  },
  offers: {
    fetch: async (context) => {
      const rows = parseOffersPage(await context.http.text(OFFERS_URL));
      if (rows.length === 0) throw new Error('Geen aanbiedingen gevonden op aldi.nl/aanbiedingen.html');
      return { rows, source: { ...SOURCE, url: OFFERS_URL } };
    },
  },
};
