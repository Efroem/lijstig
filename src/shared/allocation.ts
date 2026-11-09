/** Winkelverdeling: wat koop je waar, bij vrije keuze, één winkel of maximaal N winkels. */

import type { ChainId } from './chains';
import { roundCents } from './units';

export interface ItemCost {
  /** Vergelijkingsbedrag (omgerekend naar gelijke inhoud). */
  comparable: number;
  /** Bedrag aan de kassa. */
  total: number;
}

export interface AllocationItem {
  id: string;
  costs: Partial<Record<ChainId, ItemCost>>;
}

export interface Assignment {
  itemId: string;
  chain: ChainId;
  comparable: number;
  total: number;
}

export interface Allocation {
  /** Winkels die in deze verdeling worden bezocht. */
  chains: ChainId[];
  assignments: Assignment[];
  /** Regels die bij geen van de winkels in deze verdeling te koop zijn. */
  missing: string[];
  comparableTotal: number;
  payTotal: number;
}

function sum(values: number[]): number {
  return roundCents(values.reduce((a, b) => a + b, 0));
}

function build(items: readonly AllocationItem[], choose: (item: AllocationItem) => ChainId | null): Allocation {
  const assignments: Assignment[] = [];
  const missing: string[] = [];
  const used = new Set<ChainId>();
  for (const item of items) {
    const chain = choose(item);
    const cost = chain ? item.costs[chain] : undefined;
    if (!chain || !cost) {
      missing.push(item.id);
      continue;
    }
    used.add(chain);
    assignments.push({ itemId: item.id, chain, comparable: cost.comparable, total: cost.total });
  }
  return {
    chains: [...used],
    assignments,
    missing,
    comparableTotal: sum(assignments.map((a) => a.comparable)),
    payTotal: sum(assignments.map((a) => a.total)),
  };
}

function cheapestIn(item: AllocationItem, chains: readonly ChainId[], prefer?: ReadonlyMap<ChainId, number>): ChainId | null {
  let best: ChainId | null = null;
  let bestCost = Infinity;
  for (const chain of chains) {
    const cost = item.costs[chain];
    if (!cost) continue;
    const tie = Math.abs(cost.comparable - bestCost) < 0.005;
    if (cost.comparable < bestCost - 0.005 || (tie && best && (prefer?.get(chain) ?? 0) > (prefer?.get(best) ?? 0))) {
      best = chain;
      bestCost = cost.comparable;
    }
  }
  return best;
}

/** Goedkoopste per product. Bij gelijke prijs wint de winkel waar je toch al het meest haalt. */
export function allocateSplit(items: readonly AllocationItem[], chains: readonly ChainId[]): Allocation {
  const wins = new Map<ChainId, number>();
  for (const item of items) {
    const chain = cheapestIn(item, chains);
    if (chain) wins.set(chain, (wins.get(chain) ?? 0) + 1);
  }
  return build(items, (item) => cheapestIn(item, chains, wins));
}

/** Alles bij één winkel: per keten een verdeling, volledigste en goedkoopste eerst. */
export function allocateSingle(items: readonly AllocationItem[], chains: readonly ChainId[]): Allocation[] {
  return chains
    .map((chain) => ({ ...build(items, (item) => (item.costs[chain] ? chain : null)), chains: [chain] }))
    .sort((a, b) => a.missing.length - b.missing.length || a.comparableTotal - b.comparableTotal);
}

function* subsets<T>(values: readonly T[], maxSize: number): Generator<T[]> {
  const pick: T[] = [];
  function* walk(start: number): Generator<T[]> {
    if (pick.length > 0) yield [...pick];
    if (pick.length === maxSize) return;
    for (let i = start; i < values.length; i++) {
      pick.push(values[i]);
      yield* walk(i + 1);
      pick.pop();
    }
  }
  yield* walk(0);
}

/**
 * Beste verdeling over hooguit `maxStores` winkels. Eerst zo min mogelijk ontbrekende
 * producten, dan het laagste bedrag, dan zo min mogelijk winkels.
 */
export function allocateMaxStores(items: readonly AllocationItem[], chains: readonly ChainId[], maxStores: number): Allocation {
  const useful = chains.filter((chain) => items.some((item) => item.costs[chain]));
  let best: Allocation | null = null;
  for (const subset of subsets(useful, Math.max(1, Math.floor(maxStores)))) {
    const candidate = allocateSplit(items, subset);
    if (
      !best ||
      candidate.missing.length < best.missing.length ||
      (candidate.missing.length === best.missing.length &&
        (candidate.comparableTotal < best.comparableTotal - 0.005 ||
          (Math.abs(candidate.comparableTotal - best.comparableTotal) < 0.005 && candidate.chains.length < best.chains.length)))
    ) {
      best = candidate;
    }
  }
  return best ?? build(items, () => null);
}

/** De duurste keuze per product, over de regels die in `allocation` zijn toegewezen. */
export function worstCaseTotal(items: readonly AllocationItem[], chains: readonly ChainId[], allocation: Allocation): number {
  const covered = new Set(allocation.assignments.map((a) => a.itemId));
  const worst: number[] = [];
  for (const item of items) {
    if (!covered.has(item.id)) continue;
    let max = 0;
    for (const chain of chains) max = Math.max(max, item.costs[chain]?.comparable ?? 0);
    worst.push(max);
  }
  return sum(worst);
}

/** Besparing ten opzichte van overal de duurste optie kiezen. */
export function savings(items: readonly AllocationItem[], chains: readonly ChainId[], allocation: Allocation): number {
  return roundCents(Math.max(0, worstCaseTotal(items, chains, allocation) - allocation.comparableTotal));
}
