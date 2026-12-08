/** Laadt de gegenereerde databestanden uit public/data. */

import type { ChainId } from '../shared/chains';
import { indexName, type Catalog } from '../shared/matching';
import {
  FLAG_FROM_OFFER,
  type MetaFile,
  type Offer,
  type OffersFile,
  type Product,
  type ProductFile,
  type SourceRef,
  type Store,
  type StoresFile,
} from '../shared/types';

const BASE = `${import.meta.env.BASE_URL}data/`;

async function getJson<T>(file: string): Promise<T> {
  const response = await fetch(BASE + file, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

export function loadMeta(): Promise<MetaFile> {
  return getJson<MetaFile>('meta.json');
}

export async function loadOffers(): Promise<Offer[]> {
  return (await getJson<OffersFile>('offers.json')).offers;
}

export interface StoreData {
  stores: Store[];
  source: SourceRef;
}

export async function loadStores(): Promise<StoreData> {
  const file = await getJson<StoresFile>('stores.json');
  return {
    source: file.source,
    stores: file.stores.map(([chain, lat, lon, name, address]) => ({ chain, lat, lon, name, address })),
  };
}

const UNKNOWN_SOURCE: SourceRef = { id: 'onbekend', label: 'Onbekende bron', url: '', fetchedAt: '' };

export async function loadCatalog(chain: ChainId): Promise<Catalog> {
  const file = await getJson<ProductFile>(`products-${chain}.json`);
  const products: Product[] = [];
  const byId = new Map<string, Product>();
  for (const [id, name, sizeText, price, amount, kind, link, sourceIndex, flags, image] of file.products) {
    const url = file.urlPrefix && link !== '' ? file.urlPrefix + (link ?? id) : null;
    const product: Product = {
      chain,
      id,
      name,
      sizeText,
      price,
      quantity: amount !== null && kind !== null ? { amount, kind } : null,
      url,
      image: image ? (file.imageBase ?? '') + image : null,
      source: file.sources[sourceIndex] ?? file.sources[0] ?? UNKNOWN_SOURCE,
      fromOffer: (flags & FLAG_FROM_OFFER) !== 0,
      ...indexName(name),
    };
    products.push(product);
    byId.set(id, product);
  }
  return { products, byId };
}
