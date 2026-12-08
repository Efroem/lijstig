/** Schrijft de inhoud van de SQLite-cache weg als compacte JSON-bestanden voor de app. */

import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHAIN_IDS, type ChainId } from '../src/shared/chains.ts';
import { normalize } from '../src/shared/normalize.ts';
import {
  FLAG_FROM_OFFER,
  type DatasetStatus,
  type MetaFile,
  type Offer,
  type OffersFile,
  type ProductFile,
  type ProductTuple,
  type SourceRef,
  type StoresFile,
} from '../src/shared/types.ts';
import { isPlausibleProduct } from '../src/shared/plausible.ts';
import { parseQuantity, sameQuantity, type Quantity } from '../src/shared/units.ts';
import { SOURCES } from './chains/index.ts';
import { isUnavailable, type Dataset, type Unavailable } from './chains/types.ts';
import type { Db, DatasetState, StoredOffer, StoredProduct } from './db.ts';

const MAX_NAMED_PRODUCTS = 6;

/** Gemeenschappelijk begin (tot en met de laatste "/") van alle foto-adressen; scheelt veel bytes. */
export function commonImageBase(images: readonly (string | null | undefined)[]): string {
  const present = images.filter((i): i is string => Boolean(i));
  if (present.length < 2) return '';
  let prefix = present[0];
  for (const image of present) {
    let i = 0;
    while (i < prefix.length && i < image.length && prefix[i] === image[i]) i++;
    prefix = prefix.slice(0, i);
    if (!prefix) return '';
  }
  return prefix.slice(0, prefix.lastIndexOf('/') + 1);
}

/** Foto als tiende veld; zonder foto blijft de regel negen velden lang. */
function withImage(tuple: ProductTuple, image: string | null): ProductTuple {
  const [id, name, sizeText, price, amount, kind, link, source, flags] = tuple;
  return image ? [id, name, sizeText, price, amount, kind, link, source, flags, image] : [id, name, sizeText, price, amount, kind, link, source, flags];
}

function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, path);
}

function localDate(date: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(date);
}

function status<T>(state: DatasetState | null, dataset: Dataset<T> | Unavailable | undefined, count: number, images?: number): DatasetStatus {
  if (!dataset) return { available: false, count: 0, source: null, reason: 'Voor deze supermarkt is nog geen bron gekoppeld.' };
  if (isUnavailable(dataset)) return { available: false, count: 0, source: null, reason: dataset.unavailable };
  if (!state?.source) {
    return {
      available: false,
      count: 0,
      source: null,
      reason: state?.lastError ? `Ophalen is mislukt: ${state.lastError}` : 'Nog niet opgehaald.',
    };
  }
  const result: DatasetStatus = { available: true, count, source: state.source, note: dataset.note, ...(images !== undefined ? { images } : {}) };
  // Geslaagd, maar via de terugvalbron: dat melden in plaats van de beschrijving van de eigen bron.
  if (state.ok && state.lastError) result.note = state.lastError;
  if (!state.ok) {
    result.stale = true;
    result.reason = `Laatste verversing is mislukt (${state.lastError ?? 'onbekende fout'}); dit is de vorige data.`;
  }
  return result;
}

function quantityOf(product: StoredProduct): Quantity | null {
  return product.amount !== null && product.kind !== null ? { amount: product.amount, kind: product.kind } : null;
}

/**
 * Koppelt de producten uit aanbiedingen aan het assortiment: eerst op id, dan op exact dezelfde
 * naam (en inhoud). Lukt dat niet en is er een prijs, dan komt het actieproduct zelf in de
 * productlijst, zodat het vindbaar is zolang de actie loopt.
 */
export function linkOffers(
  chain: ChainId,
  products: readonly StoredProduct[],
  offers: readonly StoredOffer[],
  offerSource: SourceRef | null,
): { offers: Offer[]; extra: ProductTuple[] } {
  const byId = new Map(products.map((p) => [p.id, p]));
  const byName = new Map<string, StoredProduct[]>();
  for (const product of products) {
    const key = normalize(product.name);
    const list = byName.get(key);
    if (list) list.push(product);
    else byName.set(key, [product]);
  }
  const extra: ProductTuple[] = [];
  /** Eén actieproduct per naam en inhoud, ook als er meerdere acties op lopen. */
  const synthetic = new Map<string, string>();
  const linked: Offer[] = [];
  if (!offerSource) return { offers: linked, extra };

  for (const offer of offers) {
    const offerProducts = offer.products.map((item, index) => {
      let productId: string | null = null;
      if (item.productId && byId.has(item.productId)) {
        productId = item.productId;
      } else {
        const quantity = parseQuantity(item.sizeText, item.name);
        let candidates = byName.get(normalize(item.name)) ?? [];
        if (candidates.length > 1 && quantity) candidates = candidates.filter((c) => sameQuantity(quantityOf(c), quantity, 0.05));
        if (candidates.length === 1) {
          const candidateQuantity = quantityOf(candidates[0]);
          if (!quantity || !candidateQuantity || sameQuantity(candidateQuantity, quantity, 0.05)) productId = candidates[0].id;
        }
        const price = item.regularPrice ?? item.promoPrice;
        if (!productId && price !== null && price > 0 && item.name) {
          const key = `${normalize(item.name)}|${normalize(item.sizeText)}`;
          productId = synthetic.get(key) ?? null;
          if (!productId) {
            productId = `actie:${offer.id}:${index}`;
            synthetic.set(key, productId);
            extra.push([productId, item.name, item.sizeText, price, quantity?.amount ?? null, quantity?.kind ?? null, '', 1, FLAG_FROM_OFFER, item.image ?? null]);
          }
        }
      }
      return { ...item, productId };
    });
    // Bij grote acties ("alle Always") staan de namen al in het assortimentsbestand; het
    // overzicht toont er maar een paar. Dat houdt offers.json klein.
    const compact = offerProducts.map((item, index) => (index >= MAX_NAMED_PRODUCTS && item.productId ? { ...item, name: '', sizeText: '' } : item));
    linked.push({
      chain,
      id: offer.id,
      title: offer.title,
      description: offer.description,
      label: offer.label,
      mechanism: offer.mechanism,
      validFrom: offer.validFrom,
      validUntil: offer.validUntil,
      requiresCard: offer.requiresCard,
      url: offer.url,
      products: compact,
      source: offerSource,
    });
  }
  return { offers: linked, extra };
}

export function exportData(db: Db, outDir: string, now: Date = new Date()): MetaFile {
  mkdirSync(outDir, { recursive: true });
  const generatedAt = now.toISOString();
  const today = localDate(now);
  const allOffers: Offer[] = [];
  const chains = {} as MetaFile['chains'];

  for (const chain of CHAIN_IDS) {
    const adapter = SOURCES[chain];
    const productState = db.dataset(chain, 'products');
    const offerState = db.dataset(chain, 'offers');
    // Ook bij het exporteren filteren, zodat oudere cache-inhoud meteen schoon is.
    const products = db.products(chain).filter((p) => isPlausibleProduct(p.name, p.price));
    // Afgelopen acties gaan niet mee; acties die nog moeten ingaan wel.
    const offers = db.offers(chain).filter((offer) => !offer.validUntil || offer.validUntil >= today);
    const { offers: linked, extra } = linkOffers(chain, products, offers, offerState?.source ?? null);
    allOffers.push(...linked);

    const sources: SourceRef[] = [];
    if (productState?.source) sources.push(productState.source);
    else if (offerState?.source) sources.push(offerState.source);
    if (offerState?.source) sources.push(offerState.source);

    // Een product zonder eigen foto krijgt de foto uit een aanbieding waaraan het gekoppeld is.
    const offerImages = new Map<string, string>();
    for (const offer of linked) {
      for (const item of offer.products) if (item.productId && item.image && !offerImages.has(item.productId)) offerImages.set(item.productId, item.image);
    }
    const tuples: ProductTuple[] = products.map((p) => [p.id, p.name, p.sizeText, p.price, p.amount, p.kind, p.link, 0, 0, p.image ?? offerImages.get(p.id) ?? null]);
    const all = [...tuples, ...extra];
    const imageBase = commonImageBase(all.map((t) => t[9] ?? null));
    const file: ProductFile = {
      chain,
      generatedAt,
      urlPrefix: productState?.urlPrefix ?? null,
      ...(imageBase ? { imageBase } : {}),
      sources,
      products: all.map((t) => (t[9] ? withImage(t, t[9].slice(imageBase.length)) : withImage(t, null))),
    };
    writeJson(join(outDir, `products-${chain}.json`), file);

    chains[chain] = {
      products: status(productState, adapter?.products, products.length, tuples.filter((t) => t[9]).length),
      offers: status(offerState, adapter?.offers, linked.length),
    };
  }

  const offersFile: OffersFile = { generatedAt, offers: allOffers };
  writeJson(join(outDir, 'offers.json'), offersFile);

  const storeState = db.dataset('*', 'stores');
  const stores = db.stores();
  if (storeState?.source) {
    const storesFile: StoresFile = {
      generatedAt,
      source: storeState.source,
      stores: stores.map((s) => [s.chain, s.lat, s.lon, s.name, s.address]),
    };
    writeJson(join(outDir, 'stores.json'), storesFile);
  }

  const meta: MetaFile = {
    generatedAt,
    chains,
    stores: storeState?.source
      ? {
          available: true,
          count: stores.length,
          source: storeState.source,
          ...(storeState.ok ? {} : { stale: true, reason: `Laatste verversing is mislukt (${storeState.lastError ?? 'onbekende fout'}).` }),
        }
      : { available: false, count: 0, source: null, reason: storeState?.lastError ? `Ophalen is mislukt: ${storeState.lastError}` : 'Nog niet opgehaald.' },
  };
  writeJson(join(outDir, 'meta.json'), meta);
  return meta;
}
