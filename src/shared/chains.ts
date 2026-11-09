export const CHAIN_IDS = [
  'ah',
  'jumbo',
  'lidl',
  'aldi',
  'plus',
  'dirk',
  'hoogvliet',
  'vomar',
  'dekamarkt',
  'spar',
] as const;

export type ChainId = (typeof CHAIN_IDS)[number];

export interface ChainInfo {
  id: ChainId;
  name: string;
  short: string;
  /** Merkkleur voor stip, kaartmarker en accenten. */
  color: string;
  /** Tekstkleur op de merkkleur. */
  onColor: string;
  /** Dag waarop de actieweek ingaat (0 = zondag … 6 = zaterdag). */
  offerWeekStartsOn: number;
  /** Naam van het actieprogramma, voor in de interface. */
  offerName: string;
}

export const CHAINS: Record<ChainId, ChainInfo> = {
  ah: { id: 'ah', name: 'Albert Heijn', short: 'AH', color: '#00A0E2', onColor: '#ffffff', offerWeekStartsOn: 1, offerName: 'Bonus' },
  jumbo: { id: 'jumbo', name: 'Jumbo', short: 'Jumbo', color: '#FDC513', onColor: '#1a1a1a', offerWeekStartsOn: 3, offerName: 'Jumbo-acties' },
  lidl: { id: 'lidl', name: 'Lidl', short: 'Lidl', color: '#0050AA', onColor: '#ffffff', offerWeekStartsOn: 1, offerName: 'weekaanbiedingen' },
  aldi: { id: 'aldi', name: 'Aldi', short: 'Aldi', color: '#00B4DC', onColor: '#0b1f33', offerWeekStartsOn: 1, offerName: 'weekaanbiedingen' },
  plus: { id: 'plus', name: 'Plus', short: 'Plus', color: '#78B928', onColor: '#102200', offerWeekStartsOn: 0, offerName: 'weekaanbiedingen' },
  dirk: { id: 'dirk', name: 'Dirk', short: 'Dirk', color: '#E30613', onColor: '#ffffff', offerWeekStartsOn: 3, offerName: 'weekaanbiedingen' },
  hoogvliet: { id: 'hoogvliet', name: 'Hoogvliet', short: 'Hoogvliet', color: '#005CA9', onColor: '#ffffff', offerWeekStartsOn: 3, offerName: 'weekaanbiedingen' },
  vomar: { id: 'vomar', name: 'Vomar', short: 'Vomar', color: '#E2001A', onColor: '#ffffff', offerWeekStartsOn: 0, offerName: 'weekaanbiedingen' },
  dekamarkt: { id: 'dekamarkt', name: 'DekaMarkt', short: 'Deka', color: '#D7141A', onColor: '#ffffff', offerWeekStartsOn: 2, offerName: 'weekaanbiedingen' },
  spar: { id: 'spar', name: 'Spar', short: 'Spar', color: '#00843D', onColor: '#ffffff', offerWeekStartsOn: 4, offerName: 'weekaanbiedingen' },
};

export function isChainId(value: string): value is ChainId {
  return (CHAIN_IDS as readonly string[]).includes(value);
}
