/** Hulpfuncties die meerdere adapters gebruiken. */

import type { Dataset, ProductRow } from './types.ts';

export const CHECKJEBON_NOTE =
  'Prijs uit de open dataset van Checkjebon.nl (dagelijks opgehaald bij de webwinkel). Kan een dag achterlopen en soms een actieprijs zijn.';

/** Assortiment uit de Checkjebon-dataset. */
export function checkjebonProducts(code: string, note = CHECKJEBON_NOTE): Dataset<ProductRow> {
  return {
    note,
    fetch: (context) => context.checkjebon.products(code),
  };
}

/** Haalt de JSON uit `<script id="__NEXT_DATA__">`. */
export function extractNextData<T>(html: string): T {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Geen __NEXT_DATA__ gevonden in de pagina');
  return JSON.parse(match[1]) as T;
}

const NUXT_WRAPPERS = new Set(['Reactive', 'ShallowReactive', 'Ref', 'ShallowRef', 'EmptyRef', 'EmptyShallowRef', 'NuxtError']);

/**
 * Haalt de Nuxt 3-payload uit `<script id="__NUXT_DATA__">` en zet de platte lijst met
 * verwijzingen om naar een gewone objectboom.
 */
export function extractNuxtData<T>(html: string): T {
  const match = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Geen __NUXT_DATA__ gevonden in de pagina');
  const flat = JSON.parse(match[1]) as unknown[];
  const cache = new Map<number, unknown>();
  const hydrate = (index: unknown): unknown => {
    if (typeof index !== 'number') return index;
    if (index < 0) return undefined;
    if (cache.has(index)) return cache.get(index);
    const value = flat[index];
    if (value === null || typeof value !== 'object') {
      cache.set(index, value);
      return value;
    }
    if (Array.isArray(value)) {
      if (typeof value[0] === 'string' && (NUXT_WRAPPERS.has(value[0]) || value[0] === 'Date')) {
        const inner = value[0] === 'Date' ? value[1] : hydrate(value[1]);
        cache.set(index, inner);
        return inner;
      }
      const list: unknown[] = [];
      cache.set(index, list);
      for (const item of value) list.push(hydrate(item));
      return list;
    }
    const object: Record<string, unknown> = {};
    cache.set(index, object);
    for (const [key, item] of Object.entries(value)) object[key] = hydrate(item);
    return object;
  };
  return hydrate(0) as T;
}

/** yyyy-mm-dd in Nederlandse tijd voor een ISO-tijdstip of Unix-tijd in seconden. */
export function toLocalDate(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(date);
}

/**
 * Einddatum van een actie. Bronnen geven het einde vaak als middernacht van de dag erna;
 * dat telt dan als de dag ervoor.
 */
export function toLocalEndDate(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return toLocalDate(new Date(date.getTime() - 60_000).toISOString());
}

export function decodeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
