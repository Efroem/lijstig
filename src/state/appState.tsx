/** Lijst en instellingen van de gebruiker; bewaard in localStorage, zonder account. */

import { createContext, useContext, useEffect, useReducer, type Dispatch, type ReactNode } from 'react';
import { CHAIN_IDS, isChainId, type ChainId } from '../shared/chains';

export interface ListItem {
  id: string;
  text: string;
  /** Aantal verpakkingen. */
  count: number;
  checked: boolean;
  /** Door de gebruiker vastgezette producten per keten. */
  picks: Partial<Record<ChainId, string>>;
}

export type ResultView = 'split' | 'single' | 'max';

export interface Place {
  lat: number;
  lon: number;
  label: string;
}

export interface AppState {
  items: ListItem[];
  chains: Record<ChainId, boolean>;
  place: Place | null;
  radiusKm: number;
  maxStores: number;
  view: ResultView;
  /** Gekozen winkel in de weergave "één winkel"; null = de goedkoopste. */
  singleChain: ChainId | null;
  /** Acties meerekenen waarvoor een app of klantenkaart nodig is (bijv. Lidl Plus). */
  useCards: boolean;
}

export type Action =
  | { type: 'addItem'; text: string; count?: number; picks?: Partial<Record<ChainId, string>> }
  | { type: 'editItem'; id: string; text: string }
  | { type: 'setCount'; id: string; count: number }
  | { type: 'toggleChecked'; id: string }
  | { type: 'setPick'; id: string; chain: ChainId; productId: string | null }
  | { type: 'removeItem'; id: string }
  | { type: 'removeChecked' }
  | { type: 'clearList' }
  | { type: 'toggleChain'; chain: ChainId }
  | { type: 'setAllChains'; value: boolean }
  | { type: 'setPlace'; place: Place | null }
  | { type: 'setRadius'; radiusKm: number }
  | { type: 'setMaxStores'; maxStores: number }
  | { type: 'setView'; view: ResultView }
  | { type: 'setSingleChain'; chain: ChainId | null }
  | { type: 'setUseCards'; value: boolean };

const STORAGE_KEY = 'lijstig:v1';
export const MIN_RADIUS = 1;
export const MAX_RADIUS = 25;

function allChains(value: boolean): Record<ChainId, boolean> {
  return Object.fromEntries(CHAIN_IDS.map((id) => [id, value])) as Record<ChainId, boolean>;
}

const DEFAULT_STATE: AppState = {
  items: [],
  chains: allChains(true),
  place: null,
  radiusKm: 5,
  maxStores: 2,
  view: 'split',
  singleChain: null,
  useCards: true,
};

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function reducer(state: AppState, action: Action): AppState {
  const mapItem = (id: string, change: (item: ListItem) => ListItem): AppState => ({
    ...state,
    items: state.items.map((item) => (item.id === id ? change(item) : item)),
  });
  switch (action.type) {
    case 'addItem': {
      const text = action.text.trim();
      if (!text) return state;
      const item: ListItem = { id: newId(), text, count: clamp(action.count ?? 1, 1, 99), checked: false, picks: action.picks ?? {} };
      return { ...state, items: [...state.items, item] };
    }
    case 'editItem': {
      const text = action.text.trim();
      if (!text) return state;
      // Andere tekst is een ander product: vastgezette keuzes vervallen.
      return mapItem(action.id, (item) => (item.text === text ? item : { ...item, text, picks: {} }));
    }
    case 'setCount':
      return mapItem(action.id, (item) => ({ ...item, count: clamp(Math.round(action.count), 1, 99) }));
    case 'toggleChecked':
      return mapItem(action.id, (item) => ({ ...item, checked: !item.checked }));
    case 'setPick':
      return mapItem(action.id, (item) => {
        const picks = { ...item.picks };
        if (action.productId) picks[action.chain] = action.productId;
        else delete picks[action.chain];
        return { ...item, picks };
      });
    case 'removeItem':
      return { ...state, items: state.items.filter((item) => item.id !== action.id) };
    case 'removeChecked':
      return { ...state, items: state.items.filter((item) => !item.checked) };
    case 'clearList':
      return { ...state, items: [] };
    case 'toggleChain':
      return { ...state, chains: { ...state.chains, [action.chain]: !state.chains[action.chain] } };
    case 'setAllChains':
      return { ...state, chains: allChains(action.value) };
    case 'setPlace':
      return { ...state, place: action.place };
    case 'setRadius':
      return { ...state, radiusKm: clamp(Math.round(action.radiusKm), MIN_RADIUS, MAX_RADIUS) };
    case 'setMaxStores':
      return { ...state, maxStores: clamp(Math.round(action.maxStores), 1, CHAIN_IDS.length) };
    case 'setView':
      return { ...state, view: action.view };
    case 'setSingleChain':
      return { ...state, singleChain: action.chain };
    case 'setUseCards':
      return { ...state, useCards: action.value };
  }
}

/** Leest de bewaarde staat en vult ontbrekende of ongeldige velden aan met de standaard. */
export function restoreState(raw: string | null): AppState {
  if (!raw) return DEFAULT_STATE;
  try {
    const saved = JSON.parse(raw) as Partial<AppState>;
    const items: ListItem[] = Array.isArray(saved.items)
      ? saved.items
          .filter((item): item is ListItem => Boolean(item) && typeof item.text === 'string' && item.text.trim() !== '')
          .map((item) => ({
            id: typeof item.id === 'string' ? item.id : newId(),
            text: item.text,
            count: clamp(Number(item.count) || 1, 1, 99),
            checked: Boolean(item.checked),
            picks: Object.fromEntries(
              Object.entries(item.picks ?? {}).filter(([chain, id]) => isChainId(chain) && typeof id === 'string'),
            ),
          }))
      : [];
    const chains = allChains(true);
    for (const id of CHAIN_IDS) if (saved.chains && typeof saved.chains[id] === 'boolean') chains[id] = saved.chains[id];
    const place =
      saved.place && Number.isFinite(saved.place.lat) && Number.isFinite(saved.place.lon)
        ? { lat: saved.place.lat, lon: saved.place.lon, label: String(saved.place.label ?? 'Gekozen locatie') }
        : null;
    return {
      items,
      chains,
      place,
      radiusKm: clamp(Number(saved.radiusKm) || DEFAULT_STATE.radiusKm, MIN_RADIUS, MAX_RADIUS),
      maxStores: clamp(Number(saved.maxStores) || DEFAULT_STATE.maxStores, 1, CHAIN_IDS.length),
      view: saved.view === 'single' || saved.view === 'max' ? saved.view : 'split',
      singleChain: saved.singleChain && isChainId(saved.singleChain) ? saved.singleChain : null,
      useCards: saved.useCards !== false,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

const StateContext = createContext<AppState>(DEFAULT_STATE);
const DispatchContext = createContext<Dispatch<Action>>(() => {});

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, null, () => restoreState(readStorage()));
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Privémodus of volle opslag: de lijst werkt dan alleen in deze sessie.
    }
  }, [state]);
  return (
    <StateContext.Provider value={state}>
      <DispatchContext.Provider value={dispatch}>{children}</DispatchContext.Provider>
    </StateContext.Provider>
  );
}

export function useAppState(): AppState {
  return useContext(StateContext);
}

export function useDispatch(): Dispatch<Action> {
  return useContext(DispatchContext);
}
