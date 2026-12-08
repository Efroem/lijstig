/** SQLite-prijscache. Elke prijs en aanbieding wordt met bron en tijdstip bewaard. */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ChainId } from '../src/shared/chains.ts';
import type { Mechanism } from '../src/shared/promo.ts';
import type { UnitKind } from '../src/shared/units.ts';

export type DatasetKind = 'products' | 'offers' | 'stores';

export interface SourceInfo {
  id: string;
  label: string;
  url: string;
  /** Tijdstip waarop de bron zelf is bijgewerkt, als dat bekend is. */
  updatedAt?: string;
}

export interface StoredProduct {
  chain: ChainId;
  id: string;
  name: string;
  brand: string | null;
  sizeText: string;
  amount: number | null;
  kind: UnitKind | null;
  price: number;
  link: string | null;
  ean: string | null;
  image: string | null;
  sourceId: string;
  fetchedAt: string;
}

export interface StoredOfferProduct {
  productId: string | null;
  name: string;
  sizeText: string;
  regularPrice: number | null;
  promoPrice: number | null;
  image?: string | null;
}

export interface StoredOffer {
  chain: ChainId;
  id: string;
  title: string;
  description: string;
  label: string;
  mechanism: Mechanism;
  validFrom: string | null;
  validUntil: string | null;
  requiresCard: boolean;
  url: string | null;
  products: StoredOfferProduct[];
  sourceId: string;
  fetchedAt: string;
}

export interface StoredStore {
  osmId: string;
  chain: ChainId;
  name: string;
  address: string;
  lat: number;
  lon: number;
}

export interface DatasetState {
  chain: string;
  kind: DatasetKind;
  ok: boolean;
  count: number;
  source: (SourceInfo & { fetchedAt: string }) | null;
  urlPrefix: string | null;
  lastAttemptAt: string;
  lastError: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  chain TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  size_text TEXT NOT NULL DEFAULT '',
  amount REAL,
  kind TEXT,
  price REAL NOT NULL,
  link TEXT,
  ean TEXT,
  source_id TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (chain, id)
);
CREATE TABLE IF NOT EXISTS offers (
  chain TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  mechanism TEXT NOT NULL,
  valid_from TEXT,
  valid_until TEXT,
  requires_card INTEGER NOT NULL DEFAULT 0,
  url TEXT,
  products TEXT NOT NULL,
  source_id TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (chain, id)
);
CREATE TABLE IF NOT EXISTS stores (
  osm_id TEXT PRIMARY KEY,
  chain TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lon REAL NOT NULL
);
-- Stand per keten en onderdeel: laatste geslaagde bron en laatste poging.
CREATE TABLE IF NOT EXISTS datasets (
  chain TEXT NOT NULL,
  kind TEXT NOT NULL,
  ok INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  source_id TEXT,
  source_label TEXT,
  source_url TEXT,
  source_updated_at TEXT,
  fetched_at TEXT,
  url_prefix TEXT,
  last_attempt_at TEXT NOT NULL,
  last_error TEXT,
  PRIMARY KEY (chain, kind)
);
-- Prijsgeschiedenis: alleen een nieuwe rij als de prijs verandert.
CREATE TABLE IF NOT EXISTS price_history (
  chain TEXT NOT NULL,
  id TEXT NOT NULL,
  price REAL NOT NULL,
  source_id TEXT NOT NULL,
  seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS price_history_product ON price_history (chain, id, seen_at);
`;

type Row = Record<string, string | number | null>;

export class Db {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
    // Kolommen die later zijn toegevoegd; bestaande caches krijgen ze er hier bij.
    const columns = (this.db.prepare('PRAGMA table_info(products)').all() as Row[]).map((r) => String(r.name));
    if (!columns.includes('image')) this.db.exec('ALTER TABLE products ADD COLUMN image TEXT');
  }

  close(): void {
    this.db.close();
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private markOk(chain: string, kind: DatasetKind, count: number, source: SourceInfo, fetchedAt: string, urlPrefix: string | null, warning: string | null = null): void {
    this.db
      .prepare(
        `INSERT INTO datasets (chain, kind, ok, count, source_id, source_label, source_url, source_updated_at, fetched_at, url_prefix, last_attempt_at, last_error)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (chain, kind) DO UPDATE SET ok = 1, count = excluded.count, source_id = excluded.source_id,
           source_label = excluded.source_label, source_url = excluded.source_url, source_updated_at = excluded.source_updated_at,
           fetched_at = excluded.fetched_at, url_prefix = excluded.url_prefix, last_attempt_at = excluded.last_attempt_at, last_error = excluded.last_error`,
      )
      .run(chain, kind, count, source.id, source.label, source.url, source.updatedAt ?? null, fetchedAt, urlPrefix, fetchedAt, warning);
  }

  /** Legt een mislukte verversing vast; de bestaande data blijft staan. */
  markFailed(chain: string, kind: DatasetKind, error: string, at: string): void {
    this.db
      .prepare(
        `INSERT INTO datasets (chain, kind, ok, count, last_attempt_at, last_error) VALUES (?, ?, 0, 0, ?, ?)
         ON CONFLICT (chain, kind) DO UPDATE SET ok = 0, last_attempt_at = excluded.last_attempt_at, last_error = excluded.last_error`,
      )
      .run(chain, kind, at, error.slice(0, 500));
  }

  /** Vervangt het assortiment van een keten in één transactie. */
  replaceProducts(chain: ChainId, rows: (Omit<StoredProduct, 'chain' | 'sourceId' | 'fetchedAt' | 'image'> & { image?: string | null })[], source: SourceInfo, fetchedAt: string, urlPrefix: string | null, warning: string | null = null): void {
    this.transaction(() => {
      const previous = new Map<string, number>();
      for (const row of this.db.prepare('SELECT id, price FROM products WHERE chain = ?').all(chain) as Row[]) {
        previous.set(String(row.id), Number(row.price));
      }
      this.db.prepare('DELETE FROM products WHERE chain = ?').run(chain);
      const insert = this.db.prepare(
        `INSERT OR REPLACE INTO products (chain, id, name, brand, size_text, amount, kind, price, link, ean, image, source_id, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const history = this.db.prepare('INSERT INTO price_history (chain, id, price, source_id, seen_at) VALUES (?, ?, ?, ?, ?)');
      for (const row of rows) {
        insert.run(chain, row.id, row.name, row.brand, row.sizeText, row.amount, row.kind, row.price, row.link, row.ean, row.image ?? null, source.id, fetchedAt);
        if (previous.get(row.id) !== row.price) history.run(chain, row.id, row.price, source.id, fetchedAt);
      }
      this.markOk(chain, 'products', rows.length, source, fetchedAt, urlPrefix, warning);
    });
  }

  replaceOffers(chain: ChainId, rows: Omit<StoredOffer, 'chain' | 'sourceId' | 'fetchedAt'>[], source: SourceInfo, fetchedAt: string): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM offers WHERE chain = ?').run(chain);
      const insert = this.db.prepare(
        `INSERT OR REPLACE INTO offers (chain, id, title, description, label, mechanism, valid_from, valid_until, requires_card, url, products, source_id, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const row of rows) {
        insert.run(
          chain, row.id, row.title, row.description, row.label, JSON.stringify(row.mechanism), row.validFrom, row.validUntil,
          row.requiresCard ? 1 : 0, row.url, JSON.stringify(row.products), source.id, fetchedAt,
        );
      }
      this.markOk(chain, 'offers', rows.length, source, fetchedAt, null);
    });
  }

  replaceStores(rows: StoredStore[], source: SourceInfo, fetchedAt: string): void {
    this.transaction(() => {
      this.db.exec('DELETE FROM stores');
      const insert = this.db.prepare('INSERT OR REPLACE INTO stores (osm_id, chain, name, address, lat, lon) VALUES (?, ?, ?, ?, ?, ?)');
      for (const row of rows) insert.run(row.osmId, row.chain, row.name, row.address, row.lat, row.lon);
      this.markOk('*', 'stores', rows.length, source, fetchedAt, null);
    });
  }

  products(chain: ChainId): StoredProduct[] {
    const rows = this.db.prepare('SELECT * FROM products WHERE chain = ? ORDER BY name, id').all(chain) as Row[];
    return rows.map((r) => ({
      chain,
      id: String(r.id),
      name: String(r.name),
      brand: r.brand === null ? null : String(r.brand),
      sizeText: String(r.size_text),
      amount: r.amount === null ? null : Number(r.amount),
      kind: r.kind === null ? null : (String(r.kind) as UnitKind),
      price: Number(r.price),
      link: r.link === null ? null : String(r.link),
      ean: r.ean === null ? null : String(r.ean),
      image: r.image === null || r.image === undefined ? null : String(r.image),
      sourceId: String(r.source_id),
      fetchedAt: String(r.fetched_at),
    }));
  }

  offers(chain: ChainId): StoredOffer[] {
    const rows = this.db.prepare('SELECT * FROM offers WHERE chain = ? ORDER BY title, id').all(chain) as Row[];
    return rows.map((r) => ({
      chain,
      id: String(r.id),
      title: String(r.title),
      description: String(r.description),
      label: String(r.label),
      mechanism: JSON.parse(String(r.mechanism)) as Mechanism,
      validFrom: r.valid_from === null ? null : String(r.valid_from),
      validUntil: r.valid_until === null ? null : String(r.valid_until),
      requiresCard: Number(r.requires_card) === 1,
      url: r.url === null ? null : String(r.url),
      products: JSON.parse(String(r.products)) as StoredOfferProduct[],
      sourceId: String(r.source_id),
      fetchedAt: String(r.fetched_at),
    }));
  }

  stores(): StoredStore[] {
    const rows = this.db.prepare('SELECT * FROM stores ORDER BY chain, osm_id').all() as Row[];
    return rows.map((r) => ({
      osmId: String(r.osm_id),
      chain: String(r.chain) as ChainId,
      name: String(r.name),
      address: String(r.address),
      lat: Number(r.lat),
      lon: Number(r.lon),
    }));
  }

  dataset(chain: string, kind: DatasetKind): DatasetState | null {
    const r = this.db.prepare('SELECT * FROM datasets WHERE chain = ? AND kind = ?').get(chain, kind) as Row | undefined;
    if (!r) return null;
    return {
      chain,
      kind,
      ok: Number(r.ok) === 1,
      count: Number(r.count),
      source:
        r.source_id === null || r.fetched_at === null
          ? null
          : {
              id: String(r.source_id),
              label: String(r.source_label),
              url: String(r.source_url),
              updatedAt: r.source_updated_at === null ? undefined : String(r.source_updated_at),
              fetchedAt: String(r.fetched_at),
            },
      urlPrefix: r.url_prefix === null ? null : String(r.url_prefix),
      lastAttemptAt: String(r.last_attempt_at),
      lastError: r.last_error === null ? null : String(r.last_error),
    };
  }
}
