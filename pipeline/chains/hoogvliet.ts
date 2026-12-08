/**
 * Hoogvliet: assortiment uit Checkjebon, acties van hoogvliet.nl/aanbiedingen (paginadata).
 * Een actie geldt meestal voor een groep producten waarvan alleen de groepsnaam bekend is;
 * die groep komt daarom als één actieproduct in de lijst.
 */

import { parsePromoLabel, type Mechanism } from '../../src/shared/promo.ts';
import { extractNextData } from '../lib/page.ts';
import { fetchSitemap, type SitemapEntry } from '../lib/sitemap.ts';
import { checkjebonProducts } from './checkjebon.ts';
import type { ChainSource, OfferRow, ProductRow, RunContext } from './types.ts';

const OFFERS_URL = 'https://hoogvliet.nl/aanbiedingen';

interface PromotionMeta {
  korting_label?: string;
  valid_from?: string;
  valid_to?: string;
  prijs?: string;
  promotie_prijs?: string;
  promotie_beschrijving?: string;
  actietype?: string;
  raw_discount_label?: { text?: string; price?: number };
}

interface PromotionItem {
  sku?: string;
  name?: string;
  display_name?: string;
  brand?: { value?: string };
  thumbnail?: { url?: string };
  promotion_meta_data?: PromotionMeta;
  product_link?: string;
  first_child_product_link?: string;
  is_promotion_online_only?: boolean;
  is_online_only?: boolean;
  child_skus?: string[];
}

interface OffersPage {
  props: {
    pageProps: {
      promotionPeriods?: { validFrom?: string; validTo?: string; groups?: { items?: PromotionItem[] }[] }[];
    };
  };
}

// Geen prijsacties: vaste lage prijs, nieuw in het assortiment, gratis bezorging.
const NOT_AN_OFFER = /^(vast laag|nieuw|gsk)$/i;

/** "1.99" → 1.99; "2.59 - 3.59" (een reeks) → null. */
function singlePrice(text: string | undefined): number | null {
  if (!text || !/^\s*\d+(?:[.,]\d+)?\s*$/.test(text)) return null;
  const value = Number(text.replace(',', '.'));
  return value > 0 ? value : null;
}

function datePart(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

export function parseHoogvlietOffers(html: string): OfferRow[] {
  const data = extractNextData<OffersPage>(html);
  const rows: OfferRow[] = [];
  const seen = new Set<string>();
  for (const period of data.props.pageProps.promotionPeriods ?? []) {
    for (const group of period.groups ?? []) {
      for (const item of group.items ?? []) {
        const meta = item.promotion_meta_data;
        if (!item.sku || !item.name || !meta || seen.has(item.sku)) continue;
        if (NOT_AN_OFFER.test(meta.actietype ?? '') || item.is_promotion_online_only || item.is_online_only) continue;
        seen.add(item.sku);

        const labelText = (meta.korting_label ?? '').replace(/\s+/g, ' ').trim();
        const labelPrice = meta.raw_discount_label?.price ?? singlePrice(meta.promotie_prijs);
        const multi = labelText.match(/^(\d+)\s*voor$/i);
        let mechanism: Mechanism;
        let label = labelText;
        if (multi && labelPrice) {
          // "4 voor" met de setprijs in een apart veld.
          mechanism = Number(multi[1]) > 1 ? { type: 'xForPrice', qty: Number(multi[1]), price: labelPrice } : { type: 'price', price: labelPrice };
          label = `${multi[1]} voor ${labelPrice.toFixed(2).replace('.', ',')}`;
        } else {
          mechanism = parsePromoLabel(labelText, { promoPrice: labelPrice ?? null });
          // "per pak" zegt alleen de eenheid; de actie is de prijs.
          if (/^per\b/i.test(labelText)) label = '';
        }

        const setSize = mechanism.type === 'xForPrice' ? mechanism.qty : mechanism.type === 'xPlusY' ? mechanism.buy + mechanism.free : 1;
        const listed = singlePrice(meta.prijs);
        // Bij meerstuksacties noemt Hoogvliet de normale prijs van de hele set.
        const regularPrice = listed !== null ? listed / setSize : null;
        const brand = item.brand?.value?.trim();
        const single = (item.child_skus?.length ?? 0) === 1;
        const name = single && brand && !item.name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${item.name}` : item.name;
        const link = item.product_link ?? item.first_child_product_link;
        // Zonder vaste normale prijs is een meerstuks- of procentactie niet door te rekenen;
        // die staat dan alleen in het overzicht.
        const priced = mechanism.type === 'price' || regularPrice !== null;

        rows.push({
          id: item.sku,
          title: name,
          description: meta.promotie_beschrijving ?? '',
          label,
          mechanism,
          validFrom: datePart(meta.valid_from) ?? datePart(period.validFrom),
          validUntil: datePart(meta.valid_to) ?? datePart(period.validTo),
          requiresCard: false,
          url: link ? `https://hoogvliet.nl${link}` : OFFERS_URL,
          products: priced
            ? [
                {
                  productId: null,
                  name,
                  sizeText: meta.promotie_beschrijving ?? '',
                  regularPrice,
                  promoPrice: mechanism.type === 'price' ? mechanism.price : null,
                  image: item.thumbnail?.url?.startsWith('https://') ? item.thumbnail.url : null,
                },
              ]
            : [],
        });
      }
    }
  }
  return rows;
}

/**
 * Koppelt foto's uit de catalogussitemap aan de producten uit Checkjebon. De sitemap-adressen zijn
 * "<merk>-<naam>-<artikelnummer>"; Checkjebon kent de naamslug (soms met een volgnummer erachter).
 */
export function hoogvlietImageIndex(entries: readonly SitemapEntry[]): (slug: string) => string | null {
  const exact = new Map<string, string>();
  const bySuffix = new Map<string, string | null>();
  for (const entry of entries) {
    const match = entry.loc.match(/^https:\/\/hoogvliet\.nl\/([a-z0-9-]+)-\d{9}$/);
    const image = entry.images[0];
    if (!match || !image) continue;
    exact.set(match[1], image);
    const parts = match[1].split('-');
    for (let i = 1; i < parts.length; i++) {
      const key = parts.slice(i).join('-');
      // Hoort hetzelfde achtervoegsel bij meerdere producten, dan is het niet bruikbaar.
      bySuffix.set(key, bySuffix.has(key) && bySuffix.get(key) !== image ? null : image);
    }
  }
  return (slug: string) => {
    const clean = slug.replace(/(?<=[a-z])\d+$/, '');
    return exact.get(clean) ?? bySuffix.get(clean) ?? null;
  };
}

async function addSitemapImages(rows: ProductRow[], context: RunContext): Promise<ProductRow[]> {
  const lookup = hoogvlietImageIndex(await fetchSitemap(context.http, 'https://hoogvliet.nl/sitemap-catalog.xml'));
  return rows.map((row) => ({ ...row, image: row.image ?? lookup(row.link || row.id) }));
}

export const hoogvliet: ChainSource = {
  chain: 'hoogvliet',
  products: checkjebonProducts('hoogvliet', {
    note: 'Prijs uit de open dataset van Checkjebon.nl; foto\'s uit de catalogus van hoogvliet.nl (niet voor elk product).',
    enrich: addSitemapImages,
  }),
  offers: {
    note: 'Acties gelden vaak voor een groep producten; die staat als één actieproduct in de lijst.',
    fetch: async (context) => {
      const rows = parseHoogvlietOffers(await context.http.text(OFFERS_URL));
      if (rows.length === 0) throw new Error('Geen aanbiedingen gevonden op hoogvliet.nl/aanbiedingen');
      return { rows, source: { id: 'hoogvliet.nl', label: 'hoogvliet.nl', url: OFFERS_URL } };
    },
  },
};
