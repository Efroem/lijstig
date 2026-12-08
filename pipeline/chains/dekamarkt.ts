/** DekaMarkt: assortiment en aanbiedingen uit de eigen webwinkel; Checkjebon als terugval. */

import { checkjebonProducts } from './checkjebon.ts';
import { detailresultOffers, detailresultProducts } from './detailresult.ts';
import type { ChainSource } from './types.ts';

export const dekamarkt: ChainSource = {
  chain: 'dekamarkt',
  products: detailresultProducts('https://www.dekamarkt.nl', '/producten', 'dekamarkt.nl'),
  productsFallback: checkjebonProducts('dekamarkt'),
  offers: detailresultOffers('https://www.dekamarkt.nl', 'dekamarkt.nl'),
};
