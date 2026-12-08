/**
 * Albert Heijn: alleen de open dataset van Checkjebon. ah.nl weigert geautomatiseerde verzoeken
 * en de app-API is in robots.txt uitgesloten; de sitemap bevat geen foto's.
 */

import { checkjebonProducts } from './checkjebon.ts';
import type { ChainSource } from './types.ts';

export const ah: ChainSource = {
  chain: 'ah',
  products: checkjebonProducts('ah', {
    note: 'Prijs uit de open dataset van Checkjebon.nl. Albert Heijn staat geen geautomatiseerd ophalen toe, daarom zijn er geen foto\'s.',
  }),
  offers: {
    unavailable:
      'Albert Heijn staat geautomatiseerd ophalen van de Bonus niet toe (ah.nl weigert het verzoek, de app-API is in robots.txt uitgesloten). Er wordt met de gewone prijs gerekend.',
  },
};
