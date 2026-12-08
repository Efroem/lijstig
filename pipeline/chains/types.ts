/**
 * Gezamenlijke interface voor alle supermarkten.
 *
 * Per keten is er een bron voor het assortiment (bij voorkeur de eigen webwinkel: actuele prijzen
 * en foto's), eventueel een terugvalbron (de open dataset van Checkjebon) en een bron voor de
 * aanbiedingen. Faalt een bron, dan blijft de vorige data staan; de rest loopt gewoon door.
 */

import type { ChainId } from '../../src/shared/chains.ts';
import type { Mechanism } from '../../src/shared/promo.ts';
import type { Quantity } from '../../src/shared/units.ts';
import type { SourceInfo } from '../db.ts';
import type { Http } from '../http.ts';
import type { CheckjebonSource } from '../sources/checkjebon.ts';

export interface ProductRow {
  id: string;
  name: string;
  brand?: string | null;
  /** Inhoud zoals de bron die geeft ("1,5 l"). */
  sizeText: string;
  /** Gestructureerde inhoud, als de bron die levert; anders wordt sizeText/naam geparsed. */
  quantity?: Quantity | null;
  /** Gewone prijs per verpakking (zonder actie). */
  price: number;
  /** Pad achter het url-voorvoegsel van de keten; weglaten als het gelijk is aan `id`. */
  link?: string | null;
  ean?: string | null;
  /** Productfoto (volledige URL) op de server van de supermarkt. */
  image?: string | null;
}

export interface OfferProductRow {
  /** Id van het product in het assortiment van dezelfde keten, als de bron dat geeft. */
  productId: string | null;
  name: string;
  sizeText: string;
  regularPrice: number | null;
  promoPrice: number | null;
  /** Productfoto (volledige URL) op de server van de supermarkt. */
  image?: string | null;
}

export interface OfferRow {
  id: string;
  title: string;
  description: string;
  /** Actietekst zoals de supermarkt die toont. */
  label: string;
  mechanism: Mechanism;
  /** yyyy-mm-dd, inclusief. */
  validFrom: string | null;
  validUntil: string | null;
  requiresCard: boolean;
  url: string | null;
  products: OfferProductRow[];
}

export interface FetchResult<T> {
  rows: T[];
  source: SourceInfo;
  /** Alleen voor assortiment: voorvoegsel voor productlinks. */
  urlPrefix?: string | null;
}

export interface RunContext {
  http: Http;
  checkjebon: CheckjebonSource;
  /** Map waarin een bron tussenresultaten mag bewaren tussen runs. */
  cacheDir: string;
  now: Date;
  log(message: string): void;
  /**
   * Eén keer uitvoeren per run en het resultaat delen. Zo crawlt een keten haar webwinkel één
   * keer voor zowel het assortiment als de aanbiedingen.
   */
  memo<T>(key: string, work: () => Promise<T>): Promise<T>;
}

export interface Dataset<T> {
  fetch(context: RunContext): Promise<FetchResult<T>>;
  /** Kanttekening bij deze bron, voor in de interface. */
  note?: string;
}

/** Er is geen betrouwbare, toegestane bron; `unavailable` is de uitleg voor de gebruiker. */
export interface Unavailable {
  unavailable: string;
}

export interface ChainSource {
  chain: ChainId;
  products: Dataset<ProductRow> | Unavailable;
  /** Wordt gebruikt als de eigen bron faalt; de interface meldt dat dan. */
  productsFallback?: Dataset<ProductRow>;
  offers: Dataset<OfferRow> | Unavailable;
}

export function isUnavailable<T>(dataset: Dataset<T> | Unavailable): dataset is Unavailable {
  return 'unavailable' in dataset;
}
