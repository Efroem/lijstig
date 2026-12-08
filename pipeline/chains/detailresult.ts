/**
 * Dirk en DekaMarkt draaien op hetzelfde platform (Detailresult). De aanbiedingenpagina bevat
 * alle acties met normale prijs, actieprijs, looptijd en gekoppelde producten in de paginadata.
 * Sinds eind november 2026 gebruikt Dirk een nieuwer formaat (andere veldnamen, id als tekst);
 * beide formaten worden gelezen.
 */

import { parsePromoLabel, type Mechanism } from '../../src/shared/promo.ts';
import { crawl } from '../lib/crawl.ts';
import { extractNuxtData } from '../lib/page.ts';
import type { Dataset, OfferProductRow, OfferRow, ProductRow } from './types.ts';

interface RawOfferProduct {
  productId?: number;
  normalPrice?: number;
  offerPrice?: number;
  productInformation?: { headerText?: string; packaging?: string; brand?: string; image?: string } | null;
}

interface RawOffer {
  offerId?: number | string;
  headerText?: string;
  /** Nieuw formaat: titel. */
  description?: string;
  packaging?: string;
  /** Nieuw formaat: verpakking. */
  packagingDescription?: string;
  subText?: string;
  offerPrice?: number;
  /** Nieuw formaat: actieprijs. */
  actionPrice?: number;
  normalPrice?: number;
  textPriceSign?: string;
  /** Nieuw formaat: actietekst. */
  bannerText?: string | null;
  startDate?: string;
  endDate?: string;
  disclaimerStartDate?: string;
  disclaimerEndDate?: string;
  products?: (RawOfferProduct | null)[];
  articles?: (RawOfferProduct | null)[];
}

/** Zoekt alle actie-objecten in de paginadata, waar ze ook hangen. */
function collectOffers(root: unknown): RawOffer[] {
  const found = new Map<string, RawOffer>();
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const object = value as Record<string, unknown>;
    const id = object.offerId;
    const title = object.headerText ?? object.description;
    const products = object.products ?? object.articles;
    if ((typeof id === 'number' || typeof id === 'string') && typeof title === 'string' && Array.isArray(products)) {
      if (!found.has(String(id))) found.set(String(id), object as RawOffer);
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

/**
 * Actietekst voor de interface. "ACTIE" of alleen een hoeveelheid ("500 GRAM", "PER PAKKET")
 * zegt niets extra's: de prijs zelf is dan de actie.
 */
export function labelFor(sign: string): string {
  if (/^probeer ?prijs$/i.test(sign)) return 'Probeerprijs';
  if (/^(actie|per\b.*|\d+([.,]\d+)?\s*(gram|gr|g|kilo|kg|ml|liter|l|stuks?|st)\.?)$/i.test(sign)) return '';
  return sign;
}

function datePart(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

export function parseDetailresultOffers(html: string, offersUrl: string, imageBase?: string): OfferRow[] {
  return mapDetailresultOffers(extractNuxtData<unknown>(html), offersUrl, imageBase);
}

/** "artikelen/123_1.png" → klein formaat op de bestandsserver van de keten. */
function imageUrl(path: string | undefined, imageBase: string | undefined): string | null {
  if (!path || !imageBase) return null;
  if (path.startsWith('https://')) return path;
  return `${imageBase}${path.replace(/^\/+/, '')}?width=240`;
}

/** Zet de (al uitgepakte) paginadata om naar actieregels. */
export function mapDetailresultOffers(root: unknown, offersUrl: string, imageBase?: string): OfferRow[] {
  const rows: OfferRow[] = [];
  for (const offer of collectOffers(root)) {
    const sign = (offer.textPriceSign ?? offer.bannerText ?? '').replace(/[_\s]+/g, ' ').trim();
    const packaging = offer.packaging ?? offer.packagingDescription;
    const description = [packaging, offer.subText].map((s) => s?.trim()).filter(Boolean).join(' · ');
    const base = {
      title: offer.headerText ?? offer.description ?? '',
      description,
      label: labelFor(sign),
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

    const products = (offer.products ?? offer.articles ?? []).filter((p): p is RawOfferProduct => Boolean(p?.productId));
    for (const product of products) {
      const regularPrice = positive(product.normalPrice);
      const promoPrice = unitPromo(product.offerPrice, regularPrice);
      add(parsePromoLabel(sign, { promoPrice }), {
        productId: String(product.productId),
        name: product.productInformation?.headerText?.trim() || base.title,
        sizeText: product.productInformation?.packaging?.trim() ?? '',
        regularPrice,
        promoPrice,
        image: imageUrl(product.productInformation?.image, imageBase),
      });
    }
    if (products.length === 0) {
      const mechanism = parsePromoLabel(sign, { promoPrice: unitPromo(offer.offerPrice ?? offer.actionPrice, positive(offer.normalPrice)) });
      // Zonder productlijst is alleen een vaste actieprijs bruikbaar als prijs per stuk.
      const fixed = mechanism.type === 'price';
      add(mechanism, {
        productId: null,
        name: base.title,
        sizeText: packaging?.trim() ?? '',
        regularPrice: fixed ? positive(offer.normalPrice) : null,
        promoPrice: fixed ? mechanism.price : null,
      });
    }

    let index = 0;
    for (const group of groups.values()) {
      // Valt één actie uiteen in meerdere prijzen, dan krijgt een regel met één product diens naam,
      // zodat er niet drie keer dezelfde titel onder elkaar staat.
      const title = groups.size > 1 && group.products.length === 1 ? group.products[0].name : base.title;
      rows.push({ ...base, title, id: index === 0 ? String(offer.offerId) : `${offer.offerId}-${index}`, mechanism: group.mechanism, products: group.products });
      index++;
    }
  }
  return rows;
}

// ---- Assortiment uit de afdelings- en subcategoriepagina's ----

interface ListProduct {
  productId?: number;
  headerText?: string;
  packaging?: string;
  image?: string;
  url?: string;
  brand?: string;
  price?: { normalPrice?: number; offerPrice?: number; isOffer?: boolean } | null;
}

/** Alle producten met prijs in de paginadata van een categoriepagina. */
export function collectListProducts(root: unknown): ListProduct[] {
  const found: ListProduct[] = [];
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const object = value as Record<string, unknown>;
    const price = object.price as ListProduct['price'];
    if (typeof object.productId === 'number' && typeof object.headerText === 'string' && price && typeof price === 'object' && typeof price.normalPrice === 'number') {
      found.push(object as ListProduct);
      return;
    }
    Object.values(object).forEach(walk);
  };
  walk(root);
  return found;
}

/** Foto in een klein formaat; "artikelen%2F123.png" wordt "artikelen/123.png?width=240". */
export function listImage(url: string | undefined): string | null {
  if (!url?.startsWith('https://')) return null;
  const clean = url.replace(/%2F/gi, '/').split('?')[0];
  return `${clean}?width=240`;
}

export function listProductToRow(product: ListProduct): ProductRow | null {
  const price = product.price?.normalPrice;
  if (!product.productId || !product.headerText || typeof price !== 'number' || price <= 0) return null;
  return {
    id: String(product.productId),
    name: product.headerText.trim(),
    brand: product.brand?.trim() || null,
    sizeText: product.packaging?.trim() ?? '',
    price,
    link: product.url ?? '',
    image: listImage(product.image),
  };
}

/** Links naar afdelingen (/root/a) en subcategorieën (/root/a/b) op een pagina. */
export function categoryLinks(html: string, rootPath: string): { departments: string[]; subcategories: string[] } {
  const departments = new Set<string>();
  const subcategories = new Set<string>();
  const pattern = new RegExp(`href="(${rootPath}/[a-z0-9()%._-]+(?:/[a-z0-9()%._-]+)?)"`, 'g');
  for (const match of html.matchAll(pattern)) {
    const path = match[1];
    if (path.split('/').length === 3) departments.add(path);
    else subcategories.add(path);
  }
  return { departments: [...departments], subcategories: [...subcategories] };
}

/** Crawlt het hele assortiment: startpagina → afdelingen → subcategorieën. */
export function detailresultProducts(origin: string, rootPath: string, label: string): Dataset<ProductRow> {
  return {
    note: `Actuele prijs en foto van ${label}.`,
    fetch: async (context) => {
      const start = categoryLinks(await context.http.text(origin + rootPath), rootPath);
      if (start.departments.length < 5) throw new Error(`${label}: maar ${start.departments.length} afdelingen gevonden`);
      const rows = new Map<string, ProductRow>();
      const add = (html: string) => {
        for (const product of collectListProducts(extractNuxtData<unknown>(html))) {
          const row = listProductToRow(product);
          if (row && !rows.has(row.id)) rows.set(row.id, row);
        }
      };
      const subcategories = new Set(start.subcategories);
      const departments = await crawl(context, start.departments.map((path) => origin + path), (html) => {
        add(html);
        return categoryLinks(html, rootPath).subcategories;
      }, { label, maxFailureRatio: 0.2 });
      for (const list of departments.results) for (const path of list) subcategories.add(path);
      if (subcategories.size < 20) throw new Error(`${label}: maar ${subcategories.size} subcategorieën gevonden`);
      await crawl(context, [...subcategories].map((path) => origin + path), (html) => add(html), { label, maxFailureRatio: 0.1 });
      return { rows: [...rows.values()], source: { id: label, label, url: origin + rootPath }, urlPrefix: origin };
    },
  };
}

export function detailresultOffers(origin: string, label: string): Dataset<OfferRow> {
  const url = `${origin}/aanbiedingen`;
  // Foto's staan op web-fileserver.<domein>, bijvoorbeeld web-fileserver.dirk.nl.
  const imageBase = `https://web-fileserver.${new URL(origin).hostname.replace(/^www\./, '')}/`;
  return {
    fetch: async (context) => {
      const rows = parseDetailresultOffers(await context.http.text(url), url, imageBase);
      if (rows.length === 0) throw new Error(`Geen aanbiedingen gevonden op ${url}`);
      return { rows, source: { id: label, label, url } };
    },
  };
}
