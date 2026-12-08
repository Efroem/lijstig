/** Dirk: assortiment en aanbiedingen uit de eigen webwinkel; Checkjebon als terugval. */

import { checkjebonProducts } from './checkjebon.ts';
import { detailresultOffers, detailresultProducts } from './detailresult.ts';
import type { ChainSource } from './types.ts';

export const dirk: ChainSource = {
  chain: 'dirk',
  products: detailresultProducts('https://www.dirk.nl', '/boodschappen', 'dirk.nl'),
  productsFallback: checkjebonProducts('dirk'),
  offers: detailresultOffers('https://www.dirk.nl', 'dirk.nl'),
};
