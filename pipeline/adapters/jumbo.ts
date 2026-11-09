import { checkjebonProducts } from './shared.ts';
import type { ChainAdapter } from './types.ts';

export const jumbo: ChainAdapter = {
  chain: 'jumbo',
  products: checkjebonProducts('jumbo'),
  offers: { unavailable: 'Nog niet gekoppeld.' },
};
