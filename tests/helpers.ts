import type { ChainId } from '../src/shared/chains';
import { indexName, type Catalog } from '../src/shared/matching';
import type { Mechanism } from '../src/shared/promo';
import type { Offer, Product, SourceRef } from '../src/shared/types';
import { parseQuantity } from '../src/shared/units';

export const SOURCE: SourceRef = { id: 'test', label: 'Testbron', url: 'https://example.test', fetchedAt: '2026-11-09T06:00:00Z' };

/** Bouwt een product zoals de app dat uit een databestand opbouwt. */
export function product(chain: ChainId, id: string, name: string, sizeText: string, price: number): Product {
  return {
    chain,
    id,
    name,
    sizeText,
    price,
    quantity: parseQuantity(sizeText, name),
    url: null,
    image: null,
    source: SOURCE,
    fromOffer: false,
    ...indexName(name),
  };
}

export function catalog(products: Product[]): Catalog {
  return { products, byId: new Map(products.map((p) => [p.id, p])) };
}

export function offer(chain: ChainId, id: string, mechanism: Mechanism, productIds: string[], extra: Partial<Offer> = {}): Offer {
  return {
    chain,
    id,
    title: `Actie ${id}`,
    description: '',
    label: '',
    mechanism,
    validFrom: '2026-11-09',
    validUntil: '2026-11-15',
    requiresCard: false,
    url: null,
    products: productIds.map((productId) => ({ productId, name: productId, sizeText: '', regularPrice: null, promoPrice: null })),
    source: SOURCE,
    ...extra,
  };
}
