import type { ChainId } from './chains';
import type { Mechanism } from './promo';
import type { Quantity, UnitKind } from './units';

/** Waar een prijs of aanbieding vandaan komt en hoe oud die is. */
export interface SourceRef {
  id: string;
  label: string;
  url: string;
  /** Tijdstip waarop Lijstig de bron ophaalde (ISO). */
  fetchedAt: string;
  /** Tijdstip waarop de bron zelf is bijgewerkt, als dat bekend is (ISO). */
  updatedAt?: string;
}

export interface Product {
  chain: ChainId;
  id: string;
  name: string;
  sizeText: string;
  /** Prijs per verpakking zoals de bron die geeft, in euro. */
  price: number;
  quantity: Quantity | null;
  url: string | null;
  /** Productfoto, geladen van de server van de supermarkt; null als de bron er geen heeft. */
  image: string | null;
  source: SourceRef;
  /** Komt alleen uit een aanbieding en is dus tijdelijk verkrijgbaar. */
  fromOffer: boolean;
  /** Zoekindex: stammen van de naam, en dezelfde stammen aan elkaar. */
  tokens: string[];
  joined: string;
}

export interface OfferProduct {
  /** Verwijzing naar een product in het assortimentsbestand van dezelfde keten. */
  productId: string | null;
  name: string;
  sizeText: string;
  regularPrice: number | null;
  promoPrice: number | null;
  image?: string | null;
}

export interface Offer {
  chain: ChainId;
  id: string;
  title: string;
  description: string;
  /** Actietekst zoals de supermarkt die toont ("2 voor 3,99"). */
  label: string;
  mechanism: Mechanism;
  /** Geldigheid als yyyy-mm-dd, inclusief begin- en einddag. */
  validFrom: string | null;
  validUntil: string | null;
  /** Alleen met klantenkaart of app (bijv. Lidl Plus). */
  requiresCard: boolean;
  url: string | null;
  products: OfferProduct[];
  source: SourceRef;
}

export interface Store {
  chain: ChainId;
  lat: number;
  lon: number;
  name: string;
  address: string;
}

// ---- Bestandsformaten in public/data ----

/** [id, naam, inhoud, prijs, hoeveelheid, eenheid, link (null = id), bronindex, vlaggen, foto (achter imageBase)] */
export type ProductTuple = [
  id: string,
  name: string,
  sizeText: string,
  price: number,
  amount: number | null,
  kind: UnitKind | null,
  link: string | null,
  source: number,
  flags: number,
  image?: string | null,
];

export const FLAG_FROM_OFFER = 1;

export interface ProductFile {
  chain: ChainId;
  generatedAt: string;
  /** Voorvoegsel voor productlinks; null als de keten geen productpagina's heeft. */
  urlPrefix: string | null;
  /** Gemeenschappelijk begin van de foto-adressen in dit bestand. */
  imageBase?: string;
  sources: SourceRef[];
  products: ProductTuple[];
}

export interface OffersFile {
  generatedAt: string;
  offers: Offer[];
}

/** [keten, lat, lon, naam, adres] */
export type StoreTuple = [chain: ChainId, lat: number, lon: number, name: string, address: string];

export interface StoresFile {
  generatedAt: string;
  source: SourceRef;
  stores: StoreTuple[];
}

export interface DatasetStatus {
  /** Is er data voor dit onderdeel? */
  available: boolean;
  count: number;
  source: SourceRef | null;
  /** Waarom er geen (actuele) data is; wordt in de interface getoond. */
  reason?: string;
  /** Laatste verversing mislukt; de getoonde data komt uit de cache. */
  stale?: boolean;
  /** Aanvullende kanttekening bij de bron. */
  note?: string;
  /** Aantal producten met een foto. */
  images?: number;
}

export interface MetaFile {
  generatedAt: string;
  chains: Record<ChainId, { products: DatasetStatus; offers: DatasetStatus }>;
  stores: DatasetStatus;
}
