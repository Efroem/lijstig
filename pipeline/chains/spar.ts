/**
 * Spar: assortiment uit de eigen webwinkel; Checkjebon als terugval.
 *
 * De subcategorieën komen uit de sitemap. Een categoriepagina toont 36 producten; met ?p=N
 * toont Spar de eerste N×36 ("meer laden"), dus een pagina wordt alleen vervolgd zolang hij vol is.
 * Acties verschillen per winkel en lopen via een deel van de site dat robots.txt uitsluit.
 */

import { parseQuantity } from '../../src/shared/units.ts';
import { decodeHtml } from '../lib/page.ts';
import { fetchSitemap } from '../lib/sitemap.ts';
import { checkjebonProducts } from './checkjebon.ts';
import type { ChainSource, ProductRow, RunContext } from './types.ts';

const ORIGIN = 'https://www.spar.nl';
const PER_PAGE = 36;
/** Veiligheidsgrens per categorie (36 × 30 = 1080 producten). */
const MAX_PAGES = 30;

interface GaData {
  ProductName?: string;
  Price?: number;
  Brand?: string | null;
}

/** Producttegels op een categoriepagina. */
export function parseSparTiles(html: string): ProductRow[] {
  const rows: ProductRow[] = [];
  const tiles = html.split(/<div[^>]*class="product-tile"/).slice(1);
  for (const tile of tiles) {
    const href = tile.match(/href="\/([^"]+\/)"/)?.[1];
    const gaRaw = tile.match(/data-ga-product-data="([^"]*)"/)?.[1];
    if (!href || !gaRaw) continue;
    let ga: GaData;
    try {
      ga = JSON.parse(decodeHtml(gaRaw)) as GaData;
    } catch {
      continue;
    }
    const name = decodeHtml(tile.match(/<p class="spar-paragraph__16-600[^"]*">([^<]+)<\/p>/)?.[1] ?? ga.ProductName ?? '').trim();
    const sizeText = decodeHtml(tile.match(/<\/p>\s*<span class="spar-paragraph__14-400">([^<]*)<\/span>/)?.[1] ?? '').trim();
    const price = typeof ga.Price === 'number' ? ga.Price : Number.NaN;
    if (!name || !(price > 0)) continue;
    const image = tile.match(/data-src="(https:\/\/media\.spar\.nl\/product\/[^"]+)"/)?.[1] ?? null;
    rows.push({
      id: href,
      name,
      brand: ga.Brand ?? null,
      sizeText,
      quantity: parseQuantity(sizeText, name),
      price,
      link: null,
      image,
    });
  }
  return rows;
}

async function fetchCategory(context: RunContext, url: string, into: Map<string, ProductRow>): Promise<void> {
  for (let page = 1; page <= MAX_PAGES; page++) {
    const tiles = parseSparTiles(await context.http.text(page === 1 ? url : `${url}?p=${page}`));
    for (const row of tiles) if (!into.has(row.id)) into.set(row.id, row);
    // Niet vol: dit was alles in deze categorie.
    if (tiles.length < page * PER_PAGE) return;
  }
}

async function fetchProducts(context: RunContext) {
  const entries = await fetchSitemap(context.http, `${ORIGIN}/sitemap/categories.xml`);
  // Alleen de diepste categorieën; daar staan alle producten in, zonder dubbel werk.
  const all = entries.map((e) => e.loc).filter((loc) => loc.startsWith(`${ORIGIN}/boodschappen/`));
  const leaves = all.filter((loc) => !all.some((other) => other !== loc && other.startsWith(loc)));
  if (leaves.length < 100) throw new Error(`Spar-sitemap gaf maar ${leaves.length} categorieën`);
  context.log(`  Spar: ${leaves.length} categorieën`);
  const rows = new Map<string, ProductRow>();
  let failed = 0;
  for (let i = 0; i < leaves.length; i++) {
    try {
      await fetchCategory(context, leaves[i], rows);
    } catch (error) {
      failed++;
      context.log(`  Spar: ${leaves[i]} overgeslagen (${error instanceof Error ? error.message : String(error)})`);
      if (failed > leaves.length * 0.1) throw new Error(`Spar: ${failed} van ${leaves.length} categorieën mislukt`);
    }
    if ((i + 1) % 100 === 0) context.log(`  Spar: ${i + 1}/${leaves.length} categorieën, ${rows.size} producten`);
  }
  return { rows: [...rows.values()], source: { id: 'spar.nl', label: 'spar.nl', url: `${ORIGIN}/boodschappen/` }, urlPrefix: `${ORIGIN}/` };
}

export const spar: ChainSource = {
  chain: 'spar',
  products: { note: 'Prijs en foto van spar.nl (landelijke webwinkelprijs; een filiaal kan afwijken).', fetch: fetchProducts },
  productsFallback: checkjebonProducts('spar'),
  offers: {
    unavailable:
      'Acties van Spar verschillen per winkel en worden opgehaald via een deel van spar.nl dat in robots.txt is uitgesloten. Er wordt met de gewone prijs gerekend.',
  },
};
