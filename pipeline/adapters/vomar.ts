/**
 * Vomar: eigen adapter op de openbare product-gateway van vomar.nl (dezelfde die de site
 * gebruikt). Levert het volledige assortiment met gestructureerde inhoud en EAN.
 */

import { normalize } from '../../src/shared/normalize.ts';
import { parseQuantity, type Quantity } from '../../src/shared/units.ts';
import type { AdapterContext, ChainAdapter, FetchResult, ProductRow } from './types.ts';

const GATEWAY = 'https://gateway.vomar.nl';
/** Bestandsserver van vomar.nl (staat in de configuratie van de site). */
const FILES = 'https://d3vricquk1sjgf.cloudfront.net/';
const SOURCE = { id: 'vomar.nl', label: 'vomar.nl', url: 'https://www.vomar.nl/producten' };

interface Department {
  departmentNumber: number;
  departmentDescription: string;
  mainGroups: { mainGroupNumber: number; mainGroupDescription: string }[];
}

export interface VomarProduct {
  articleNumber: number;
  description?: string;
  contents?: string | number;
  unit?: string;
  price?: number;
  primaryEan?: string;
  brand?: string;
  images?: { fileName?: string; imageType?: string }[];
}

interface ProductPage {
  products: (VomarProduct | { product: VomarProduct })[];
  totalPages?: number;
}

/** Vomar geeft inhoud en eenheid los ("1000" + "ml", "500" + "gram"). */
export function vomarQuantity(contents: string | number | undefined, unit: string | undefined): Quantity | null {
  if (contents === undefined || contents === '' || !unit) return null;
  return parseQuantity(`${contents} ${unit}`);
}

function slug(text: string): string {
  return normalize(text).replace(/ /g, '-');
}

export function mapVomarProduct(product: VomarProduct, departmentSlug: string): ProductRow | null {
  const name = product.description?.trim();
  if (!name || !product.articleNumber || typeof product.price !== 'number') return null;
  const quantity = vomarQuantity(product.contents, product.unit);
  return {
    id: String(product.articleNumber),
    name,
    brand: product.brand?.trim() || null,
    sizeText: product.contents && product.unit ? `${product.contents} ${product.unit}` : '',
    quantity,
    price: product.price,
    link: `${departmentSlug}/x/x/${product.articleNumber}`,
    ean: product.primaryEan?.trim() || null,
    image: product.images?.[0]?.fileName ? FILES + product.images[0].fileName : null,
  };
}

async function fetchProducts(context: AdapterContext): Promise<FetchResult<ProductRow>> {
  const { departments } = await context.http.json<{ departments: Department[] }>(`${GATEWAY}/departments`);
  if (!Array.isArray(departments) || departments.length === 0) throw new Error('Vomar: geen afdelingen ontvangen');
  const byId = new Map<string, ProductRow>();
  let groups = 0;
  let failed = 0;
  for (const department of departments) {
    const departmentSlug = slug(department.departmentDescription);
    for (const group of department.mainGroups ?? []) {
      groups++;
      try {
        for (let page = 1; page <= 10; page++) {
          const params = new URLSearchParams({
            departmentNumber: String(department.departmentNumber),
            mainGroupNumber: String(group.mainGroupNumber),
            pageSize: '1000',
            page: String(page),
          });
          const data = await context.http.json<ProductPage>(`${GATEWAY}/products?${params}`);
          for (const entry of data.products ?? []) {
            const row = mapVomarProduct('product' in entry ? entry.product : entry, departmentSlug);
            if (row) byId.set(row.id, row);
          }
          if (page >= (data.totalPages ?? 1)) break;
        }
      } catch (error) {
        failed++;
        context.log(`  Vomar: ${department.departmentDescription} / ${group.mainGroupDescription} overgeslagen (${error instanceof Error ? error.message : String(error)})`);
      }
    }
  }
  if (failed > groups * 0.2) throw new Error(`Vomar: ${failed} van ${groups} productgroepen mislukt`);
  return { rows: [...byId.values()], source: SOURCE, urlPrefix: 'https://www.vomar.nl/producten/' };
}

export const vomar: ChainAdapter = {
  chain: 'vomar',
  products: {
    note: 'Prijs rechtstreeks van vomar.nl.',
    fetch: fetchProducts,
  },
  offers: {
    unavailable:
      'Vomar publiceert de weekaanbiedingen alleen als folderbeelden, zonder gestructureerde producten en prijzen. Er wordt met de gewone prijs gerekend.',
  },
};
