/** Filialen van de ondersteunde ketens uit OpenStreetMap, via de Overpass API. */

import type { ChainId } from '../../src/shared/chains.ts';
import { distanceKm } from '../../src/shared/geo.ts';
import type { FetchResult } from '../adapters/types.ts';
import type { StoredStore } from '../db.ts';
import type { Http } from '../http.ts';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

// Eén query voor heel Nederland; filteren op keten gebeurt hier, niet met dure regexen op de server.
const QUERY = `[out:json][timeout:240];
area["ISO3166-1"="NL"][admin_level=2]->.nl;
(
  nwr["shop"="supermarket"](area.nl);
  nwr["shop"="convenience"]["brand"~"^spar",i](area.nl);
);
out center tags;`;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const CHAIN_PATTERNS: [ChainId, RegExp][] = [
  ['ah', /^albert heijn( xl)?$/],
  ['jumbo', /^jumbo( foodmarkt| city)?$/],
  ['lidl', /^lidl$/],
  ['aldi', /^aldi$/],
  ['plus', /^plus$/],
  ['dirk', /^dirk( van den broek)?$/],
  ['hoogvliet', /^hoogvliet$/],
  ['vomar', /^vomar( voordeelmarkt)?$/],
  ['dekamarkt', /^deka ?markt$/],
  ['spar', /^spar( enjoy)?$/],
];

// Andere formules met eigen prijzen en een kleiner assortiment, en afhaalpunten.
const EXCLUDED = /to go|pick ?up|afhaal|express|city|university/;

const NAME_PREFIX: [ChainId, RegExp][] = [
  ['ah', /^albert heijn\b/],
  ['jumbo', /^jumbo\b/],
  ['lidl', /^lidl\b/],
  ['aldi', /^aldi\b/],
  ['plus', /^plus\b/],
  ['dirk', /^dirk van den broek\b/],
  ['hoogvliet', /^hoogvliet\b/],
  ['vomar', /^vomar\b/],
  ['dekamarkt', /^deka ?markt\b/],
  ['spar', /^spar\b/],
];

/** Bepaalt bij welke keten een OSM-winkel hoort, of null als die niet meetelt. */
export function classifyStore(tags: Record<string, string>): ChainId | null {
  const brand = tags.brand?.trim().toLowerCase();
  if (brand) {
    for (const [chain, pattern] of CHAIN_PATTERNS) if (pattern.test(brand)) return chain;
    return null;
  }
  // Zonder brand-tag alleen op naam, en dan streng: "Jumbo City" hoort er wel bij (via brand),
  // maar "Albert Heijn to go" of een afhaalpunt niet.
  const name = tags.name?.trim().toLowerCase();
  if (!name || EXCLUDED.test(name)) return null;
  for (const [chain, pattern] of NAME_PREFIX) if (pattern.test(name)) return chain;
  return null;
}

function address(tags: Record<string, string>): string {
  const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
  const city = [tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(' ');
  return [street, city].filter(Boolean).join(', ');
}

/** Zet Overpass-elementen om naar filialen en haalt dubbel ingetekende winkels eruit. */
export function mapStores(elements: readonly OverpassElement[]): StoredStore[] {
  const stores: StoredStore[] = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const chain = classifyStore(tags);
    const lat = element.lat ?? element.center?.lat;
    const lon = element.lon ?? element.center?.lon;
    if (!chain || lat === undefined || lon === undefined) continue;
    // Dezelfde winkel staat soms als punt én als gebouw in OSM.
    const duplicate = stores.some((s) => s.chain === chain && Math.abs(s.lat - lat) < 0.001 && distanceKm(s, { lat, lon }) < 0.06);
    if (duplicate) continue;
    stores.push({
      osmId: `${element.type}/${element.id}`,
      chain,
      name: tags.name?.trim() || tags.brand?.trim() || chain,
      address: address(tags),
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
    });
  }
  return stores;
}

export async function fetchStores(http: Http, log: (message: string) => void = () => {}): Promise<FetchResult<StoredStore>> {
  let lastError: unknown;
  for (const endpoint of ENDPOINTS) {
    try {
      log(`… filialen ophalen bij ${new URL(endpoint).host} (kan een paar minuten duren)`);
      const data = await http.json<{ elements: OverpassElement[]; osm3s?: { timestamp_osm_base?: string } }>(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ data: QUERY }),
        timeoutMs: 300_000,
        retries: 0,
      });
      return {
        rows: mapStores(data.elements),
        source: {
          id: 'openstreetmap',
          label: 'OpenStreetMap (Overpass API)',
          url: 'https://www.openstreetmap.org/copyright',
          updatedAt: data.osm3s?.timestamp_osm_base,
        },
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
