import { CHAIN_IDS, type ChainId } from './chains';
import type { Store } from './types';

export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_KM = 6371.0088;

/** Afstand over het aardoppervlak in kilometers. */
export function distanceKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface StoreInRange extends Store {
  distanceKm: number;
}

/** Filialen binnen de straal, dichtstbijzijnde eerst. */
export function storesWithin(stores: readonly Store[], center: LatLon, radiusKm: number): StoreInRange[] {
  // Grove voorselectie op een vierkant, daarna de echte afstand.
  const latMargin = radiusKm / 111;
  const lonMargin = radiusKm / (111 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  const result: StoreInRange[] = [];
  for (const store of stores) {
    if (Math.abs(store.lat - center.lat) > latMargin || Math.abs(store.lon - center.lon) > lonMargin) continue;
    const d = distanceKm(center, store);
    if (d <= radiusKm) result.push({ ...store, distanceKm: d });
  }
  return result.sort((a, b) => a.distanceKm - b.distanceKm);
}

/** Per keten het dichtstbijzijnde filiaal binnen de straal. */
export function nearestPerChain(inRange: readonly StoreInRange[]): Partial<Record<ChainId, StoreInRange>> {
  const nearest: Partial<Record<ChainId, StoreInRange>> = {};
  for (const store of inRange) {
    const known = nearest[store.chain];
    if (!known || store.distanceKm < known.distanceKm) nearest[store.chain] = store;
  }
  return nearest;
}

export function chainsInRange(inRange: readonly StoreInRange[]): ChainId[] {
  const present = new Set(inRange.map((s) => s.chain));
  return CHAIN_IDS.filter((id) => present.has(id));
}
