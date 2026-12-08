/** Laadt de data en rekent alles uit wat de schermen delen: actieve ketens, matches, prijzen. */

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadCatalog, loadMeta, loadOffers, loadStores, type StoreData } from '../data/loader';
import type { AllocationItem } from '../shared/allocation';
import { CHAIN_IDS, type ChainId } from '../shared/chains';
import { buildOfferIndex, compareItem, findItemOffers, offerKey, type ItemComparison, type ItemOffer, type OfferIndex } from '../shared/compare';
import { nearestPerChain, storesWithin, type StoreInRange } from '../shared/geo';
import { matchItem, type Catalog, type ItemMatch } from '../shared/matching';
import type { MetaFile, Offer } from '../shared/types';
import { useAppState, type ListItem } from './appState';

export interface ChainState {
  selected: boolean;
  /** Is er assortimentsdata voor deze keten? */
  hasData: boolean;
  /** Filialen binnen de straal; null als er geen locatie of geen filiaaldata is. */
  storeCount: number | null;
  nearest: StoreInRange | null;
  /** Doet mee in de vergelijking. */
  active: boolean;
  loading: boolean;
  failed: boolean;
}

export interface Row {
  item: ListItem;
  match: ItemMatch | null;
  comparison: ItemComparison | null;
  /** Lopende aanbiedingen voor deze regel bij de winkels die meetellen. */
  offers: ItemOffer[];
}

export interface Derived {
  /** Vandaag als yyyy-mm-dd (Nederlandse tijd). */
  today: string;
  meta: MetaFile | null;
  /** Foutmelding als de basisdata niet geladen kon worden. */
  loadError: string | null;
  offers: Offer[];
  offerIndex: OfferIndex;
  stores: StoreData | null;
  inRange: StoreInRange[];
  chainState: Record<ChainId, ChainState>;
  activeChains: ChainId[];
  catalogs: Partial<Record<ChainId, Catalog>>;
  /** Actieve ketens waarvan het assortiment nog laadt. */
  pending: ChainId[];
  rows: Row[];
  allocationItems: AllocationItem[];
}

function todayLocal(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date());
}

const DerivedContext = createContext<Derived | null>(null);

type CatalogStatus = 'loading' | 'ready' | 'failed';

export function DataProvider({ children }: { children: ReactNode }) {
  const state = useAppState();
  const [today] = useState(todayLocal);
  const [meta, setMeta] = useState<MetaFile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [stores, setStores] = useState<StoreData | null>(null);
  const [rawCatalogs, setRawCatalogs] = useState<Partial<Record<ChainId, Catalog>>>({});
  const [catalogStatus, setCatalogStatus] = useState<Partial<Record<ChainId, CatalogStatus>>>({});
  const requested = useRef(new Set<ChainId>());

  useEffect(() => {
    loadMeta()
      .then(setMeta)
      .catch(() => setLoadError('De prijsdata ontbreekt. Draai eerst `npm run data:refresh`.'));
    loadOffers().then(setOffers).catch(() => setOffers([]));
    loadStores().then(setStores).catch(() => setStores(null));
  }, []);

  // Acties met app of klantenkaart tellen alleen mee als de gebruiker dat wil.
  const offerIndex = useMemo(
    () => buildOfferIndex(state.useCards ? offers : offers.filter((offer) => !offer.requiresCard), today),
    [offers, today, state.useCards],
  );

  const inRange = useMemo(
    () => (stores && state.place ? storesWithin(stores.stores, state.place, state.radiusKm) : []),
    [stores, state.place, state.radiusKm],
  );

  const chainState = useMemo(() => {
    const nearest = nearestPerChain(inRange);
    const counts = new Map<ChainId, number>();
    for (const store of inRange) counts.set(store.chain, (counts.get(store.chain) ?? 0) + 1);
    const locationKnown = Boolean(stores && state.place);
    const result = {} as Record<ChainId, ChainState>;
    for (const chain of CHAIN_IDS) {
      const selected = state.chains[chain];
      const hasData = Boolean(meta?.chains[chain]?.products.available);
      const storeCount = locationKnown ? (counts.get(chain) ?? 0) : null;
      result[chain] = {
        selected,
        hasData,
        storeCount,
        nearest: nearest[chain] ?? null,
        // Alleen ketens met een filiaal binnen de cirkel tellen mee (als er een locatie is).
        active: selected && hasData && (storeCount === null || storeCount > 0),
        loading: catalogStatus[chain] === 'loading',
        failed: catalogStatus[chain] === 'failed',
      };
    }
    return result;
  }, [inRange, stores, state.place, state.chains, meta, catalogStatus]);

  const activeChains = useMemo(() => CHAIN_IDS.filter((chain) => chainState[chain].active), [chainState]);

  // Assortiment pas laden als een keten meedoet.
  useEffect(() => {
    for (const chain of activeChains) {
      if (requested.current.has(chain)) continue;
      requested.current.add(chain);
      setCatalogStatus((s) => ({ ...s, [chain]: 'loading' }));
      loadCatalog(chain)
        .then((catalog) => {
          setRawCatalogs((c) => ({ ...c, [chain]: catalog }));
          setCatalogStatus((s) => ({ ...s, [chain]: 'ready' }));
        })
        .catch(() => setCatalogStatus((s) => ({ ...s, [chain]: 'failed' })));
    }
  }, [activeChains]);

  // Producten die alleen uit een actie komen, bestaan alleen zolang die actie loopt.
  const catalogs = useMemo(() => {
    const result: Partial<Record<ChainId, Catalog>> = {};
    for (const chain of CHAIN_IDS) {
      const catalog = rawCatalogs[chain];
      if (!catalog) continue;
      const products = catalog.products.filter((p) => !p.fromOffer || offerIndex.has(offerKey(chain, p.id)));
      result[chain] = products.length === catalog.products.length ? catalog : { products, byId: new Map(products.map((p) => [p.id, p])) };
    }
    return result;
  }, [rawCatalogs, offerIndex]);

  const matchCache = useRef(new Map<string, ItemMatch>());
  const catalogKey = useRef<Partial<Record<ChainId, Catalog>> | null>(null);

  const rows = useMemo<Row[]>(() => {
    if (catalogKey.current !== catalogs) {
      matchCache.current.clear();
      catalogKey.current = catalogs;
    }
    const hasCatalog = Object.keys(catalogs).length > 0;
    return state.items.map((item) => {
      if (!hasCatalog) return { item, match: null, comparison: null, offers: [] };
      const key = `${item.text}\u0000${JSON.stringify(item.picks)}`;
      let match = matchCache.current.get(key);
      if (!match) {
        match = matchItem(item.text, item.picks, catalogs);
        matchCache.current.set(key, match);
      }
      const loadedActive = activeChains.filter((chain) => catalogs[chain]);
      return {
        item,
        match,
        comparison: compareItem(match, item.count, offerIndex, loadedActive),
        offers: findItemOffers(match, item.count, offerIndex, loadedActive),
      };
    });
  }, [state.items, catalogs, offerIndex, activeChains]);

  const allocationItems = useMemo<AllocationItem[]>(
    () =>
      rows.map(({ item, comparison }) => {
        const costs: AllocationItem['costs'] = {};
        for (const line of Object.values(comparison?.lines ?? {})) {
          costs[line.chain] = { comparable: line.comparable, total: line.total };
        }
        return { id: item.id, costs };
      }),
    [rows],
  );

  const pending = useMemo(() => activeChains.filter((chain) => !catalogs[chain] && !chainState[chain].failed), [activeChains, catalogs, chainState]);

  const value: Derived = {
    today,
    meta,
    loadError,
    offers,
    offerIndex,
    stores,
    inRange,
    chainState,
    activeChains,
    catalogs,
    pending,
    rows,
    allocationItems,
  };
  return <DerivedContext.Provider value={value}>{children}</DerivedContext.Provider>;
}

export function useData(): Derived {
  const value = useContext(DerivedContext);
  if (!value) throw new Error('useData buiten DataProvider');
  return value;
}
