import { checkjebonProducts } from './shared.ts';
import type { ChainAdapter } from './types.ts';

export const spar: ChainAdapter = {
  chain: 'spar',
  products: checkjebonProducts('spar'),
  offers: {
    unavailable:
      'Acties van Spar verschillen per winkel en worden opgehaald via een deel van spar.nl dat in robots.txt is uitgesloten. Er wordt met de gewone prijs gerekend.',
  },
};
