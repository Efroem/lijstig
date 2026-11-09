import { checkjebonProducts } from './shared.ts';
import type { ChainAdapter } from './types.ts';

export const ah: ChainAdapter = {
  chain: 'ah',
  products: checkjebonProducts('ah'),
  offers: {
    unavailable:
      'Albert Heijn staat geautomatiseerd ophalen van de Bonus niet toe (ah.nl weigert het verzoek, de app-API is in robots.txt uitgesloten). Er wordt met de gewone prijs gerekend.',
  },
};
