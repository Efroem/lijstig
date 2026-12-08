/**
 * Postcode en plaatsnaam opzoeken via de PDOK Locatieserver (gratis, geen sleutel,
 * suggesties tijdens typen toegestaan).
 */

import type { Place } from '../state/appState';

const BASE = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1';
const TYPES = 'type:(gemeente OR woonplaats OR postcode OR weg OR adres)';

export interface PlaceSuggestion {
  id: string;
  label: string;
  type: string;
}

interface PdokDoc {
  id: string;
  weergavenaam: string;
  type: string;
  centroide_ll?: string;
}

interface PdokResponse {
  response: { docs: PdokDoc[] };
}

/** "POINT(5.12 52.09)" → { lat, lon } */
export function parsePoint(point: string | undefined): { lat: number; lon: number } | null {
  const match = point?.match(/POINT\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/);
  if (!match) return null;
  return { lon: Number(match[1]), lat: Number(match[2]) };
}

async function get(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<PdokDoc[]> {
  const response = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, { signal });
  if (!response.ok) throw new Error(`PDOK: HTTP ${response.status}`);
  return ((await response.json()) as PdokResponse).response.docs;
}

export async function suggestPlaces(query: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const docs = await get('suggest', { q: query, rows: '6', fq: TYPES }, signal);
  return docs.map((doc) => ({ id: doc.id, label: doc.weergavenaam, type: doc.type }));
}

function toPlace(doc: PdokDoc | undefined): Place | null {
  const point = parsePoint(doc?.centroide_ll);
  return doc && point ? { ...point, label: doc.weergavenaam } : null;
}

export async function lookupPlace(id: string): Promise<Place | null> {
  return toPlace((await get('lookup', { id, fl: 'id,weergavenaam,type,centroide_ll' }))[0]);
}

/** Beste treffer voor vrije invoer ("3511 AB", "Zwolle"). */
export async function findPlace(query: string): Promise<Place | null> {
  return toPlace((await get('free', { q: query, rows: '1', fq: TYPES, fl: 'id,weergavenaam,type,centroide_ll' }))[0]);
}

/** Naam van de plaats bij coördinaten, voor het label bij "mijn locatie". */
export async function nearestPlaceName(lat: number, lon: number): Promise<string | null> {
  try {
    const docs = await get('reverse', { lat: String(lat), lon: String(lon), rows: '1', type: 'woonplaats', fl: 'id,weergavenaam,type' });
    return docs[0]?.weergavenaam ?? null;
  } catch {
    return null;
  }
}
