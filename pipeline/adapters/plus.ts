import { checkjebonProducts } from './shared.ts';
import type { ChainAdapter } from './types.ts';

export const plus: ChainAdapter = {
  chain: 'plus',
  products: checkjebonProducts('plus'),
  offers: {
    unavailable:
      'De actielijst van plus.nl is alleen op te vragen met een browsersessie; zonder die sessie weigert de site het verzoek. Er wordt met de gewone prijs gerekend.',
  },
};
