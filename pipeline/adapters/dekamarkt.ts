import { detailresultOffers } from './detailresult.ts';
import { checkjebonProducts } from './shared.ts';
import type { ChainAdapter } from './types.ts';

export const dekamarkt: ChainAdapter = {
  chain: 'dekamarkt',
  products: checkjebonProducts('dekamarkt'),
  offers: detailresultOffers('https://www.dekamarkt.nl', 'dekamarkt.nl'),
};
