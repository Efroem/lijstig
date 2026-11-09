import type { ChainId } from '../../src/shared/chains.ts';
import { ah } from './ah.ts';
import { jumbo } from './jumbo.ts';
import type { ChainAdapter } from './types.ts';

/** Eén adapter per supermarkt. Een keten vervangen of toevoegen gebeurt alleen hier. */
export const ADAPTERS: Partial<Record<ChainId, ChainAdapter>> = {
  ah,
  jumbo,
};
