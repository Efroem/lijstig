/**
 * Data ophalen en in de cache zetten.
 *
 * Per keten draait het assortiment en daarna de aanbiedingen; ketens lopen naast elkaar (andere
 * servers), binnen één server gaat alles na elkaar met één verzoek per seconde. Elke keten heeft
 * een eigen bron en waar mogelijk een terugvalbron. Een mislukte bron laat de vorige data staan
 * en raakt de andere ketens niet.
 */

import { join } from 'node:path';
import { CHAIN_IDS, CHAINS, type ChainId } from '../src/shared/chains.ts';
import { isPlausibleProduct } from '../src/shared/plausible.ts';
import { parseQuantity } from '../src/shared/units.ts';
import { SOURCES } from './chains/index.ts';
import { isUnavailable, type Dataset, type FetchResult, type OfferRow, type ProductRow, type RunContext, type Unavailable } from './chains/types.ts';
import { Db, type DatasetKind, type DatasetState } from './db.ts';
import { exportData } from './export.ts';
import { Http } from './http.ts';
import { CheckjebonSource } from './sources/checkjebon.ts';
import { fetchStores } from './sources/overpass.ts';

const HOUR = 3_600_000;

/**
 * Wanneer data opnieuw wordt opgehaald:
 * - assortiment: elke kalenderdag (en uiterlijk na 12 uur), zodat prijzen van vandaag zijn;
 * - aanbiedingen: na 6 uur, en altijd op de dag dat de actieweek van de keten ingaat;
 * - filialen: wekelijks.
 */
const MAX_AGE_HOURS: Record<DatasetKind, number> = { products: 12, offers: 6, stores: 24 * 7 };
const DAILY: Record<DatasetKind, boolean> = { products: true, offers: true, stores: false };

const KIND_LABEL: Record<DatasetKind, string> = { products: 'assortiment', offers: 'aanbiedingen', stores: 'filialen' };

export interface RefreshOptions {
  dataDir: string;
  outDir: string;
  chains?: ChainId[];
  kinds?: DatasetKind[];
  /** Ook verversen als de data nog vers is. */
  force?: boolean;
  log?: (message: string) => void;
  now?: Date;
}

export interface RefreshOutcome {
  chain: string;
  kind: DatasetKind;
  status: 'ververst' | 'terugval' | 'vers' | 'mislukt' | 'geen bron';
  count?: number;
  error?: string;
  seconds?: number;
}

function localDay(date: Date): { date: string; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Amsterdam',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { date: `${get('year')}-${get('month')}-${get('day')}`, weekday };
}

/** Moet dit onderdeel nu opnieuw worden opgehaald? */
export function isDue(kind: DatasetKind, lastFetchedAt: string | null, now: Date, offerWeekStartsOn?: number): boolean {
  if (!lastFetchedAt) return true;
  const last = new Date(lastFetchedAt);
  if (now.getTime() - last.getTime() >= MAX_AGE_HOURS[kind] * HOUR) return true;
  const today = localDay(now);
  const fetchedToday = localDay(last).date === today.date;
  if (DAILY[kind] && !fetchedToday) return true;
  if (kind === 'offers' && offerWeekStartsOn !== undefined && today.weekday === offerWeekStartsOn && !fetchedToday) return true;
  return false;
}

function cleanText(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** Alleen echte https-adressen; al het andere wordt geen foto. */
export function cleanImage(url: string | null | undefined): string | null {
  const value = url?.trim();
  return value && /^https:\/\/[^\s"<>]+$/.test(value) ? value : null;
}

export function prepareProducts(rows: readonly ProductRow[]) {
  const seen = new Set<string>();
  const out = [];
  for (const row of rows) {
    const name = cleanText(row.name);
    if (!name || !row.id || seen.has(row.id)) continue;
    if (!isPlausibleProduct(name, row.price)) continue;
    seen.add(row.id);
    const sizeText = cleanText(row.sizeText);
    const quantity = row.quantity ?? parseQuantity(sizeText, name);
    out.push({
      id: row.id,
      name,
      brand: cleanText(row.brand) || null,
      sizeText,
      amount: quantity?.amount ?? null,
      kind: quantity?.kind ?? null,
      price: Math.round(row.price * 100) / 100,
      link: row.link ?? null,
      ean: row.ean ?? null,
      image: cleanImage(row.image),
    });
  }
  return out;
}

export function prepareOffers(rows: readonly OfferRow[]) {
  const seen = new Set<string>();
  const out = [];
  for (const row of rows) {
    const title = cleanText(row.title);
    if (!row.id || !title || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push({
      ...row,
      title,
      description: cleanText(row.description),
      label: cleanText(row.label),
      products: row.products.map((p) => ({ ...p, name: cleanText(p.name), sizeText: cleanText(p.sizeText), image: cleanImage(p.image) })),
    });
  }
  return out;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createContext(http: Http, dataDir: string, now: Date, log: (message: string) => void): RunContext {
  const memo = new Map<string, Promise<unknown>>();
  return {
    http,
    checkjebon: new CheckjebonSource(http, join(dataDir, 'checkjebon-supermarkets.json')),
    cacheDir: dataDir,
    now,
    log,
    memo<T>(key: string, work: () => Promise<T>): Promise<T> {
      let promise = memo.get(key) as Promise<T> | undefined;
      if (!promise) {
        promise = work();
        memo.set(key, promise);
      }
      return promise;
    },
  };
}

export async function refresh(options: RefreshOptions): Promise<RefreshOutcome[]> {
  const log = options.log ?? (() => {});
  const now = options.now ?? new Date();
  const kinds = options.kinds ?? ['products', 'offers', 'stores'];
  const chains = options.chains ?? [...CHAIN_IDS];
  const db = new Db(join(options.dataDir, 'cache.sqlite'));
  const http = new Http();
  const context = createContext(http, options.dataDir, now, log);
  const outcomes: RefreshOutcome[] = [];

  const due = (chain: ChainId | '*', kind: DatasetKind): { due: boolean; state: DatasetState | null } => {
    const state = db.dataset(chain, kind);
    const weekStart = chain === '*' ? undefined : CHAINS[chain].offerWeekStartsOn;
    return { state, due: Boolean(options.force) || !state?.ok || isDue(kind, state.source?.fetchedAt ?? null, now, weekStart) };
  };

  /** Haalt één onderdeel op, met terugvalbron; een fout laat de vorige data staan. */
  const run = async <T>(
    chain: ChainId | '*',
    kind: DatasetKind,
    primary: Dataset<T> | Unavailable | undefined,
    fallback: Dataset<T> | undefined,
    store: (result: FetchResult<T>, fetchedAt: string, state: DatasetState | null, warning: string | null) => number,
  ): Promise<void> => {
    const name = chain === '*' ? 'Filialen' : `${CHAINS[chain].name} ${KIND_LABEL[kind]}`;
    if (!primary || isUnavailable(primary)) {
      outcomes.push({ chain, kind, status: 'geen bron' });
      return;
    }
    const { due: isDueNow, state } = due(chain, kind);
    if (!isDueNow) {
      outcomes.push({ chain, kind, status: 'vers', count: state?.count });
      return;
    }
    const started = Date.now();
    const seconds = () => Math.round((Date.now() - started) / 1000);
    try {
      const count = store(await primary.fetch(context), new Date().toISOString(), state, null);
      outcomes.push({ chain, kind, status: 'ververst', count, seconds: seconds() });
      log(`✓ ${name}: ${count} (${seconds()} s)`);
      return;
    } catch (error) {
      const reason = message(error);
      if (!fallback) {
        db.markFailed(chain, kind, reason, new Date().toISOString());
        outcomes.push({ chain, kind, status: 'mislukt', error: reason, seconds: seconds() });
        log(`✗ ${name}: ${reason}`);
        return;
      }
      log(`! ${name}: eigen bron mislukt (${reason}); terugvalbron proberen`);
      try {
        const count = store(await fallback.fetch(context), new Date().toISOString(), state, `Eigen bron mislukt (${reason}); gegevens uit de terugvalbron.`);
        outcomes.push({ chain, kind, status: 'terugval', count, error: reason, seconds: seconds() });
        log(`✓ ${name}: ${count} uit terugvalbron`);
      } catch (fallbackError) {
        const both = `${reason}; terugval: ${message(fallbackError)}`;
        db.markFailed(chain, kind, both, new Date().toISOString());
        outcomes.push({ chain, kind, status: 'mislukt', error: both, seconds: seconds() });
        log(`✗ ${name}: ${both}`);
      }
    }
  };

  const storeProducts = (chain: ChainId) => (result: FetchResult<ProductRow>, fetchedAt: string, state: DatasetState | null, warning: string | null) => {
    const rows = prepareProducts(result.rows);
    if (rows.length === 0) throw new Error('Bron gaf geen producten');
    // Een bron die ineens de helft kwijt is, is waarschijnlijk stuk: oude data laten staan.
    if (!options.force && state && state.count > 100 && rows.length < state.count * 0.5) {
      throw new Error(`Bron gaf ${rows.length} producten, eerder ${state.count}`);
    }
    db.replaceProducts(chain, rows, result.source, fetchedAt, result.urlPrefix ?? null, warning);
    return rows.length;
  };

  // Ketens lopen naast elkaar; binnen een keten eerst het assortiment, dan de aanbiedingen.
  const tasks: Promise<void>[] = chains.map(async (chain) => {
    const source = SOURCES[chain];
    if (kinds.includes('products')) await run(chain, 'products', source.products, source.productsFallback, storeProducts(chain));
    if (kinds.includes('offers')) {
      await run(chain, 'offers', source.offers, undefined, (result, fetchedAt) => {
        const rows = prepareOffers(result.rows);
        db.replaceOffers(chain, rows, result.source, fetchedAt);
        return rows.length;
      });
    }
  });
  if (kinds.includes('stores')) {
    tasks.push(
      run('*', 'stores', { fetch: () => fetchStores(http, log) }, undefined, (result, fetchedAt) => {
        if (result.rows.length < 1000) throw new Error(`Overpass gaf maar ${result.rows.length} filialen`);
        db.replaceStores(result.rows, result.source, fetchedAt);
        return result.rows.length;
      }),
    );
  }
  await Promise.all(tasks);

  exportData(db, options.outDir, now);
  db.close();
  log(`Klaar: ${http.requestCount} verzoeken, data staat in ${options.outDir}`);
  return outcomes;
}
