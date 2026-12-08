/** Winkelverdelingen voor de huidige lijst; gedeeld door het lijst- en het resultaatscherm. */

import { useMemo } from 'react';
import { allocateMaxStores, allocateSingle, allocateSplit, savings, worstCaseTotal, type Allocation } from '../shared/allocation';
import type { ChainId } from '../shared/chains';
import { useAppState, type ResultView } from './appState';
import { useData } from './data';

export interface Allocations {
  /** Ketens die meetellen en waarvan het assortiment geladen is. */
  chains: ChainId[];
  split: Allocation;
  singles: Allocation[];
  single: Allocation | null;
  limited: Allocation;
  byView: Record<ResultView, Allocation | null>;
  /** Verdeling van de weergave die de gebruiker gekozen heeft. */
  current: Allocation | null;
  worst: number;
  saved: number;
}

export function useAllocations(): Allocations {
  const state = useAppState();
  const { allocationItems, activeChains, catalogs } = useData();
  const chains = useMemo(() => activeChains.filter((chain) => catalogs[chain]), [activeChains, catalogs]);
  const split = useMemo(() => allocateSplit(allocationItems, chains), [allocationItems, chains]);
  const singles = useMemo(() => allocateSingle(allocationItems, chains), [allocationItems, chains]);
  const limited = useMemo(() => allocateMaxStores(allocationItems, chains, state.maxStores), [allocationItems, chains, state.maxStores]);

  const single = singles.find((a) => a.chains[0] === state.singleChain) ?? singles[0] ?? null;
  const byView: Record<ResultView, Allocation | null> = { split, single, max: limited };
  const current = chains.length > 0 ? byView[state.view] : null;
  return {
    chains,
    split,
    singles,
    single,
    limited,
    byView,
    current,
    worst: current ? worstCaseTotal(allocationItems, chains, current) : 0,
    saved: current ? savings(allocationItems, chains, current) : 0,
  };
}
