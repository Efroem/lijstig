import type { ChainId } from '../../src/shared/chains.ts';
import { ah } from './ah.ts';
import { aldi } from './aldi.ts';
import { dekamarkt } from './dekamarkt.ts';
import { dirk } from './dirk.ts';
import { hoogvliet } from './hoogvliet.ts';
import { jumbo } from './jumbo.ts';
import { lidl } from './lidl.ts';
import { plus } from './plus.ts';
import { spar } from './spar.ts';
import type { ChainAdapter } from './types.ts';
import { vomar } from './vomar.ts';

/** Eén adapter per supermarkt. Een bron vervangen of een keten toevoegen gebeurt alleen hier. */
export const ADAPTERS: Record<ChainId, ChainAdapter> = {
  ah,
  jumbo,
  lidl,
  aldi,
  plus,
  dirk,
  hoogvliet,
  vomar,
  dekamarkt,
  spar,
};
