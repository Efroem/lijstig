import { detailresultOffers } from './detailresult.ts';
import { checkjebonProducts } from './shared.ts';
import type { ChainAdapter } from './types.ts';

export const dirk: ChainAdapter = {
  chain: 'dirk',
  products: checkjebonProducts('dirk'),
  offers: detailresultOffers('https://www.dirk.nl', 'dirk.nl'),
};
