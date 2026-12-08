/**
 * Lidl: assortiment uit Checkjebon (via boodschaapje.nl), weekaanbiedingen van lidl.nl.
 * De aanbiedingenpagina bevat per product een blok JSON in het attribuut `data-grid-data`.
 */

import { decodeHtml, stripTags, toLocalDate } from '../lib/page.ts';
import { checkjebonProducts } from './checkjebon.ts';
import type { ChainSource, OfferRow } from './types.ts';

const ORIGIN = 'https://www.lidl.nl';
const OFFERS_URL = `${ORIGIN}/c/aanbiedingen/a10008785`;

interface LidlPrice {
  price?: number;
  oldPrice?: number;
  discount?: { deletedPrice?: number; percentageDiscount?: number };
  packaging?: { text?: string };
}

interface LidlItem {
  productId?: number;
  fullTitle?: string;
  title?: string;
  category?: string;
  canonicalUrl?: string;
  keyfacts?: { description?: string } | string;
  price?: LidlPrice;
  storeStartDate?: number;
  storeEndDate?: number;
  stockAvailability?: { badgeInfoV2?: { validFrom?: number; validUntil?: number }[] };
  lidlPlus?: { price?: LidlPrice; lidlPlusText?: string; highlightText?: string }[];
  image?: string;
}

function positive(value: number | undefined): number | null {
  return typeof value === 'number' && value > 0 ? value : null;
}

export function parseLidlOffers(html: string, today: string = toLocalDate(new Date().toISOString()) ?? ''): OfferRow[] {
  const rows: OfferRow[] = [];
  const seen = new Set<number>();
  for (const match of html.matchAll(/data-grid-data="([^"]*)"/g)) {
    let item: LidlItem;
    try {
      item = JSON.parse(decodeHtml(match[1])) as LidlItem;
    } catch {
      continue;
    }
    const price = positive(item.price?.price);
    // Zonder merk begint de volledige titel bij Lidl met een los streepje.
    const title = (item.fullTitle ?? item.title ?? '').replace(/^[\s\-–]+/, '').trim();
    // Non-food (kleding, gereedschap) hoort niet op een boodschappenlijst.
    if (!item.productId || !title || price === null || seen.has(item.productId) || item.category === 'NonFood') continue;
    seen.add(item.productId);

    const badge = item.stockAvailability?.badgeInfoV2?.[0];
    let validFrom = toLocalDate(item.storeStartDate ?? badge?.validFrom);
    let validUntil = toLocalDate(item.storeEndDate ?? badge?.validUntil);
    // Staat een product op de actuele pagina met een einddatum in het verleden, dan hoort die
    // datum bij een eerdere periode. De looptijd is dan onbekend, niet verlopen.
    if (validUntil && validUntil < today) {
      validFrom = null;
      validUntil = null;
    }
    const sizeText = item.price?.packaging?.text?.trim() ?? '';
    const facts = typeof item.keyfacts === 'string' ? item.keyfacts : (item.keyfacts?.description ?? '');
    const oldPrice = positive(item.price?.oldPrice ?? item.price?.discount?.deletedPrice);
    const percent = item.price?.discount?.percentageDiscount;
    const url = item.canonicalUrl ? ORIGIN + item.canonicalUrl : OFFERS_URL;
    const id = String(item.productId);
    const description = [sizeText, stripTags(facts)].filter(Boolean).join(' · ').slice(0, 200);
    const image = typeof item.image === 'string' && item.image.startsWith('https://') ? item.image : null;

    // Zonder weekperiode en zonder doorgestreepte prijs is dit de gewone prijs en geen actie;
    // dan telt alleen een eventuele Lidl Plus-korting.
    if (validFrom !== null || oldPrice !== null) {
      rows.push({
        id,
        title,
        description,
        label: oldPrice !== null && percent ? `-${percent}%` : '',
        mechanism: { type: 'price', price },
        validFrom,
        validUntil,
        requiresCard: false,
        url,
        products: [{ productId: null, name: title, sizeText, regularPrice: oldPrice, promoPrice: price, image }],
      });
    }

    // Extra korting met de Lidl Plus-app: aparte actie, zodat duidelijk is dat de app nodig is.
    const plus = item.lidlPlus?.[0];
    const plusPrice = positive(plus?.price?.price);
    if (plus && plusPrice !== null && plusPrice < price) {
      rows.push({
        id: `${id}-plus`,
        title,
        description,
        label: [plus.highlightText, plus.lidlPlusText ?? 'met Lidl Plus'].filter(Boolean).join(' '),
        mechanism: { type: 'price', price: plusPrice },
        validFrom,
        validUntil,
        requiresCard: true,
        url,
        // Zelfde naam en inhoud als hierboven, zodat beide acties aan hetzelfde product hangen.
        products: [{ productId: null, name: title, sizeText, regularPrice: price, promoPrice: plusPrice, image }],
      });
    }
  }
  return rows;
}

export const lidl: ChainSource = {
  chain: 'lidl',
  products: checkjebonProducts('lidl', {
    note: 'Lidl heeft geen volledig online assortiment. Prijs uit de open dataset van Checkjebon.nl (via boodschaapje.nl); de inhoud ontbreekt vaak en de prijs kan achterlopen. Foto\'s alleen bij aanbiedingen.',
  }),
  offers: {
    note: 'Alleen de aanbiedingen die Lidl op de overzichtspagina toont.',
    fetch: async (context) => {
      const rows = parseLidlOffers(await context.http.text(OFFERS_URL));
      if (rows.length === 0) throw new Error('Geen aanbiedingen gevonden op lidl.nl');
      return { rows, source: { id: 'lidl.nl', label: 'lidl.nl', url: OFFERS_URL } };
    },
  },
};
