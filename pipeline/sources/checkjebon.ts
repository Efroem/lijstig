/**
 * Checkjebon.nl: open dataset (MIT) met dagelijkse webwinkelprijzen van meerdere supermarkten.
 * Eén download per verversing, gedeeld door alle adapters die erop leunen.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { FetchResult, ProductRow } from '../adapters/types.ts';
import type { Http } from '../http.ts';

const DATA_URL = 'https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json';
const COMMITS_URL = 'https://api.github.com/repos/supermarkt/checkjebon/commits?path=data/supermarkets.json&per_page=1';
const PROJECT_URL = 'https://github.com/supermarkt/checkjebon';

interface RawProduct {
  n?: string;
  l?: string;
  p?: number;
  s?: string;
}

interface RawChain {
  n: string;
  c?: string;
  u?: string;
  d?: RawProduct[];
}

interface Loaded {
  chains: Map<string, RawChain>;
  updatedAt?: string;
}

/** Zet de ruwe Checkjebon-lijst van één keten om naar productrijen. */
export function mapCheckjebonProducts(raw: readonly RawProduct[]): ProductRow[] {
  const seen = new Set<string>();
  const rows: ProductRow[] = [];
  for (const item of raw) {
    const name = item.n?.trim();
    const price = item.p;
    if (!name || typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue;
    const sizeText = (item.s ?? '').trim();
    const link = item.l?.trim() || null;
    // Zonder link is naam + inhoud de enige stabiele sleutel.
    const id = link ?? `${name}|${sizeText}`;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, name, sizeText, price, link: link ? null : '' });
  }
  return rows;
}

export class CheckjebonSource {
  private loaded?: Promise<Loaded>;

  constructor(
    private readonly http: Http,
    /** Lokale kopie met ETag, zodat een ongewijzigd bestand niet opnieuw wordt gedownload. */
    private readonly cachePath: string,
  ) {}

  private async load(): Promise<Loaded> {
    const etagPath = `${this.cachePath}.etag`;
    const haveCache = existsSync(this.cachePath) && existsSync(etagPath);
    const headers: Record<string, string> = haveCache ? { 'If-None-Match': readFileSync(etagPath, 'utf8').trim() } : {};
    const response = await this.http.request(DATA_URL, { headers, timeoutMs: 120_000 });
    let text: string;
    if (response.status === 304) {
      text = readFileSync(this.cachePath, 'utf8');
    } else {
      text = await response.text();
      mkdirSync(dirname(this.cachePath), { recursive: true });
      writeFileSync(this.cachePath, text);
      const etag = response.headers.get('etag');
      if (etag) writeFileSync(etagPath, etag);
    }
    const parsed = JSON.parse(text) as RawChain[];
    if (!Array.isArray(parsed)) throw new Error('Checkjebon: onverwacht formaat');

    let updatedAt: string | undefined;
    try {
      const commits = await this.http.json<{ commit?: { committer?: { date?: string } } }[]>(COMMITS_URL);
      updatedAt = commits[0]?.commit?.committer?.date;
    } catch {
      // Zonder commitdatum tonen we alleen ons eigen ophaaltijdstip.
    }
    return { chains: new Map(parsed.map((chain) => [chain.n, chain])), updatedAt };
  }

  /** Assortiment van één keten uit de dataset. */
  async products(code: string, minimum = 500): Promise<FetchResult<ProductRow>> {
    this.loaded ??= this.load();
    const { chains, updatedAt } = await this.loaded;
    const chain = chains.get(code);
    const rows = mapCheckjebonProducts(chain?.d ?? []);
    if (rows.length < minimum) {
      throw new Error(`Checkjebon bevat voor "${code}" maar ${rows.length} producten (minimaal ${minimum} verwacht)`);
    }
    return {
      rows,
      urlPrefix: chain?.u ?? null,
      source: { id: 'checkjebon', label: 'Checkjebon.nl (open dataset)', url: PROJECT_URL, updatedAt },
    };
  }
}
