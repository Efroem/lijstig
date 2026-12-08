/**
 * Plus: alleen de open dataset van Checkjebon. De webwinkel laadt producten en acties pas met een
 * browsersessie, en de sitemap bevat geen foto's.
 */

import { checkjebonProducts } from './checkjebon.ts';
import type { ChainSource } from './types.ts';

export const plus: ChainSource = {
  chain: 'plus',
  products: checkjebonProducts('plus', {
    note: 'Prijs uit de open dataset van Checkjebon.nl. plus.nl toont producten alleen met een browsersessie, daarom zijn er geen foto\'s.',
  }),
  offers: {
    unavailable:
      'De actielijst van plus.nl is alleen op te vragen met een browsersessie; zonder die sessie weigert de site het verzoek. Er wordt met de gewone prijs gerekend.',
  },
};
