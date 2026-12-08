/** Sitemaps lezen: adressen en (indien aanwezig) productfoto's. */

import type { Http } from '../http.ts';
import { decodeHtml } from './page.ts';

export interface SitemapEntry {
  loc: string;
  images: string[];
  imageTitle: string | null;
}

export function parseSitemap(xml: string): { entries: SitemapEntry[]; sitemaps: string[] } {
  const entries: SitemapEntry[] = [];
  for (const match of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const body = match[1];
    const loc = body.match(/<loc>\s*([^<\s]+)\s*<\/loc>/)?.[1];
    if (!loc) continue;
    const images = [...body.matchAll(/<image:loc>\s*([^<\s]+)\s*<\/image:loc>/g)].map((m) => decodeHtml(m[1]));
    const title = body.match(/<image:title>([^<]*)<\/image:title>/)?.[1];
    entries.push({ loc: decodeHtml(loc), images, imageTitle: title ? decodeHtml(title) : null });
  }
  const sitemaps = [...xml.matchAll(/<sitemap>[\s\S]*?<loc>\s*([^<\s]+)\s*<\/loc>[\s\S]*?<\/sitemap>/g)].map((m) => decodeHtml(m[1]));
  return { entries, sitemaps };
}

/** Haalt een sitemap op en volgt een sitemap-index één niveau diep (met optioneel filter). */
export async function fetchSitemap(http: Http, url: string, follow: (url: string) => boolean = () => true): Promise<SitemapEntry[]> {
  const first = parseSitemap(await http.text(url, { timeoutMs: 120_000 }));
  if (first.sitemaps.length === 0) return first.entries;
  const all = [...first.entries];
  for (const child of first.sitemaps.filter(follow)) all.push(...parseSitemap(await http.text(child, { timeoutMs: 120_000 })).entries);
  return all;
}
