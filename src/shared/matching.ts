/** Producten zoeken en per keten het best passende product kiezen. */

import { CHAIN_IDS, type ChainId } from './chains';
import { normalize, stem } from './normalize';
import type { Product } from './types';
import { sameQuantity, splitQuantityFromQuery, type Quantity } from './units';

const STOP_WORDS = new Set(['de', 'het', 'een', 'en', 'met', 'van', 'voor', 'in', 'op', 'per', 'of', 'uit', 'a', 'ca']);

const UNIT_TOKENS = new Set([
  'g', 'gr', 'gram', 'kg', 'kilo', 'ml', 'cl', 'dl', 'l', 'lt', 'ltr', 'liter', 'st', 'stuk', 'stuks', 'x',
]);

/**
 * Huismerken. In een zoekopdracht zijn deze woorden optioneel, zodat "AH Halfvolle melk"
 * bij Jumbo gewoon op "Jumbo Halfvolle melk" uitkomt.
 */
const HOUSE_BRANDS = new Set([
  'ah', 'jumbo', 'lidl', 'aldi', 'plus', 'dirk', 'hoogvliet', 'vomar', 'dekamarkt', 'deka', 'spar', 'gwoon',
  'milbona', 'milsani', 'huismerk',
]);

/** Huismerken zoals ze na stammen in productnamen staan; die tellen niet als extra woord. */
const HOUSE_BRAND_STEMS = new Set([...HOUSE_BRANDS].map(stem));

/**
 * Na deze woorden volgt een toevoeging, niet het product zelf: "Bladerdeeghapjes met ei" is
 * geen ei. Een zoekwoord dat alleen daarna voorkomt, telt maar half.
 */
const MODIFIER_WORDS = new Set(['met', 'zonder']);

/**
 * Smaakwoorden maken er een ander product van ("halfvolle choco melk" is geen halfvolle melk).
 * Staan ze in de naam maar niet in de zoekvraag, dan tellen ze extra zwaar.
 */
const FLAVOR_STEMS = new Set(
  // Geen "chocolade": bij hagelslag of pasta is dat geen smaakvariant maar het product zelf.
  ['choco', 'aardbei', 'vanille', 'framboos', 'perzik', 'mango', 'karamel', 'hazelnoot', 'kers', 'cappuccino', 'mokka', 'yoghurt', 'kwark', 'light', 'zero', 'zoet', 'salade'].map(stem),
);

const SHORT_HEADS = new Set(['ei', 'ui']);

export type ProductIndex = Pick<Product, 'tokens' | 'joined'>;

/** Bouwt de zoekindex voor een productnaam. */
export function indexName(name: string): ProductIndex {
  const norm = normalize(name).replace(/\b1 de beste\b/g, ' ');
  const tokens = norm ? norm.split(' ').filter(Boolean).map(stem) : [];
  return { tokens, joined: tokens.join('') };
}

export interface PreparedQuery {
  raw: string;
  /** Verplichte zoekwoorden (stammen). */
  tokens: string[];
  /** Huismerkwoorden: tellen mee als ze matchen, maar zijn niet verplicht. */
  optional: string[];
  joined: string;
  quantity: Quantity | null;
  /** Laatste woord is nog niet af (tijdens typen): voorvoegsel telt als volwaardige match. */
  prefixLast: boolean;
}

export function prepareQuery(text: string, options: { prefixLast?: boolean } = {}): PreparedQuery {
  const { text: rest, quantity } = splitQuantityFromQuery(text);
  const norm = normalize(rest).replace(/\b1 de beste\b/g, ' ');
  const all = norm ? norm.split(' ').filter(Boolean) : [];
  let words = all.filter((t) => !STOP_WORDS.has(t));
  if (words.length === 0) words = all;
  const optional: string[] = [];
  let required = words.filter((t) => {
    if (HOUSE_BRANDS.has(t)) {
      optional.push(stem(t));
      return false;
    }
    return true;
  });
  // Alleen een huismerknaam ingetikt ("jumbo"): dan is dat wel het zoekwoord.
  if (required.length === 0) {
    required = words;
    optional.length = 0;
  }
  const tokens = required.map(stem);
  return { raw: text, tokens, optional, joined: tokens.join(''), quantity, prefixLast: options.prefixLast ?? false };
}

function tokenScore(query: string, token: string, prefixCounts: boolean): number {
  if (token === query) return 1;
  if (/^\d+$/.test(query)) return 0;
  if (query.length >= 3) {
    // In een Nederlandse samenstelling staat de kern achteraan: "chocolademelk" is melk,
    // "melkchocolade" niet. Een match op het einde weegt daarom zwaarder dan op het begin.
    if (token.endsWith(query)) return 0.8;
    if (token.startsWith(query)) return prefixCounts ? 0.92 : 0.6;
    if (query.length >= 4 && token.includes(query)) return 0.4;
  } else {
    // Korte kernwoorden die vaak achter in een samenstelling staan: "scharrelei", "zilverui".
    if (SHORT_HEADS.has(query) && token.endsWith(query)) return 0.8;
    if (prefixCounts && token.startsWith(query)) return 0.8;
  }
  return 0;
}

function isNoise(token: string): boolean {
  return /^\d+$/.test(token) || UNIT_TOKENS.has(token) || STOP_WORDS.has(token) || HOUSE_BRAND_STEMS.has(token);
}

/** Staat dit woord na "met" of "zonder"? */
function isModifier(tokens: readonly string[], index: number): boolean {
  for (let j = 0; j < index; j++) if (MODIFIER_WORDS.has(tokens[j])) return true;
  return false;
}

/** Score tussen 0 (geen match) en ± 1,2 (alle woorden exact, juiste inhoud). */
export function scoreProduct(query: PreparedQuery, product: ProductIndex & { quantity: Quantity | null }): number {
  const { tokens } = query;
  if (tokens.length === 0) return 0;
  for (const t of tokens) if (!product.joined.includes(t)) return 0;

  const used = new Set<number>();
  let sum = 0;
  for (let i = 0; i < tokens.length; i++) {
    const q = tokens[i];
    const prefixCounts = query.prefixLast && i === tokens.length - 1;
    let best = 0;
    let bestIndex = -1;
    for (let j = 0; j < product.tokens.length; j++) {
      const s = tokenScore(q, product.tokens[j], prefixCounts);
      if (s > best) {
        best = s;
        bestIndex = j;
        if (s === 1) break;
      }
    }
    if (best === 0) {
      // "kipfilet" gezocht, "kip filet" in de naam.
      for (let j = 0; j + 1 < product.tokens.length; j++) {
        if (product.tokens[j] + product.tokens[j + 1] === q) {
          best = 0.95;
          used.add(j);
          bestIndex = j + 1;
          break;
        }
      }
    }
    if (best === 0) return 0;
    if (isModifier(product.tokens, bestIndex)) best *= 0.5;
    used.add(bestIndex);
    sum += best;
  }

  let score = sum / tokens.length;
  // "kip filet" gezocht, "kipfilet" in de naam.
  if (tokens.length > 1 && score < 0.95 && product.tokens.includes(query.joined)) score = 0.95;

  for (const opt of query.optional) {
    const index = product.tokens.indexOf(opt);
    if (index >= 0) used.add(index);
  }

  let extras = 0;
  let flavors = 0;
  for (let j = 0; j < product.tokens.length; j++) {
    if (used.has(j) || isNoise(product.tokens[j])) continue;
    extras++;
    if (FLAVOR_STEMS.has(product.tokens[j])) flavors++;
  }
  score -= Math.min(0.4, extras * 0.08) + flavors * 0.1;

  if (query.quantity && product.quantity) {
    if (product.quantity.kind !== query.quantity.kind) score -= 0.1;
    else if (sameQuantity(product.quantity, query.quantity, 0.05)) score += 0.2;
    else score -= 0.2 * Math.min(1, Math.abs(Math.log2(product.quantity.amount / query.quantity.amount)));
  }
  return Math.max(0.01, score);
}

export interface MatchCandidate {
  product: Product;
  score: number;
}

function topCandidates(query: PreparedQuery, products: readonly Product[], limit: number, penalty = 0): MatchCandidate[] {
  const out: MatchCandidate[] = [];
  for (const product of products) {
    const score = scoreProduct(query, product);
    if (score > 0) out.push({ product, score: score - penalty });
  }
  out.sort((a, b) => b.score - a.score || a.product.price - b.product.price);
  return out.slice(0, limit);
}

export interface CandidateSearch {
  candidates: MatchCandidate[];
  /** Niet alle zoekwoorden kwamen voor; er is een woord weggelaten. */
  partial: boolean;
}

const MIN_PARTIAL_SCORE = 0.3;

/**
 * Zoekt kandidaten. Levert de volledige zoekopdracht niets op, dan wordt er één woord
 * weggelaten (bij voorkeur het eerste, meestal het merk), en bij lange zoekopdrachten twee.
 */
export function findCandidates(query: PreparedQuery, products: readonly Product[], limit = 25): CandidateSearch {
  const full = topCandidates(query, products, limit);
  if (full.length > 0 || query.tokens.length < 2) return { candidates: full, partial: false };

  const merged = new Map<string, MatchCandidate>();
  const tryWithout = (drop: number[], penalty: number) => {
    const tokens = query.tokens.filter((_, i) => !drop.includes(i));
    const reduced: PreparedQuery = { ...query, tokens, joined: tokens.join('') };
    for (const candidate of topCandidates(reduced, products, limit, penalty)) {
      if (candidate.score < MIN_PARTIAL_SCORE) continue;
      const known = merged.get(candidate.product.id);
      if (!known || known.score < candidate.score) merged.set(candidate.product.id, candidate);
    }
  };

  for (let i = 0; i < query.tokens.length; i++) tryWithout([i], i === 0 ? 0.25 : 0.4);
  if (merged.size === 0 && query.tokens.length >= 4) {
    for (let i = 0; i < query.tokens.length; i++) {
      for (let j = i + 1; j < query.tokens.length; j++) tryWithout([i, j], i === 0 ? 0.45 : 0.55);
    }
  }
  const candidates = [...merged.values()].sort((a, b) => b.score - a.score || a.product.price - b.product.price);
  return { candidates: candidates.slice(0, limit), partial: candidates.length > 0 };
}

/** Kandidaten binnen deze marge van de beste score gelden als even goed; dan beslist de prijs. */
const SCORE_BAND = 0.06;

/** Kiest uit de kandidaten: beste score, liefst de referentie-inhoud, daarbinnen de laagste prijs. */
export function pickBest(candidates: readonly MatchCandidate[], reference: Quantity | null): MatchCandidate | null {
  if (candidates.length === 0) return null;
  const top = candidates[0].score;
  let band = candidates.filter((c) => c.score >= top - SCORE_BAND);
  if (reference) {
    const sized = band.filter((c) => sameQuantity(c.product.quantity, reference, 0.1));
    if (sized.length > 0) band = sized;
  }
  return band.reduce((a, b) => (b.product.price < a.product.price ? b : a));
}

/** Meest voorkomende inhoud onder de gekozen producten; bij gelijke stand de kleinste. */
export function referenceQuantity(products: readonly (Product | null | undefined)[]): Quantity | null {
  const quantities = products.flatMap((p) => (p?.quantity ? [p.quantity] : []));
  if (quantities.length === 0) return null;
  const perKind = new Map<string, number>();
  for (const q of quantities) perKind.set(q.kind, (perKind.get(q.kind) ?? 0) + 1);
  const kind = [...perKind.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const same = quantities.filter((q) => q.kind === kind).sort((a, b) => a.amount - b.amount);
  let best = same[0];
  let bestCount = 0;
  for (const q of same) {
    const count = same.filter((other) => sameQuantity(other, q, 0.1)).length;
    if (count > bestCount) {
      best = q;
      bestCount = count;
    }
  }
  return best;
}

export interface Catalog {
  products: readonly Product[];
  byId: ReadonlyMap<string, Product>;
}

export type Certainty = 'pinned' | 'sure' | 'unsure';
export type UnsureReason = 'partial' | 'weak' | 'size';

export interface ChainMatch {
  chain: ChainId;
  product: Product | null;
  /** Alternatieven, beste eerst (bevat ook het gekozen product). */
  candidates: MatchCandidate[];
  certainty: Certainty;
  reason?: UnsureReason;
}

export interface ItemMatch {
  query: PreparedQuery;
  /** Hoeveelheid waarop de ketens onderling worden vergeleken. */
  reference: Quantity | null;
  chains: Partial<Record<ChainId, ChainMatch>>;
}

const WEAK_SCORE = 0.7;

/**
 * Matcht één lijstregel tegen alle geladen ketens. `picks` zijn producten die de gebruiker
 * zelf per keten heeft vastgezet.
 */
export function matchItem(
  text: string,
  picks: Partial<Record<ChainId, string>>,
  catalogs: Partial<Record<ChainId, Catalog>>,
): ItemMatch {
  const query = prepareQuery(text);
  const searches = new Map<ChainId, CandidateSearch>();
  const pinned = new Map<ChainId, Product>();
  for (const chain of CHAIN_IDS) {
    const catalog = catalogs[chain];
    if (!catalog) continue;
    searches.set(chain, findCandidates(query, catalog.products));
    const pick = picks[chain];
    const product = pick ? catalog.byId.get(pick) : undefined;
    if (product) pinned.set(chain, product);
  }

  let reference = query.quantity;
  if (!reference && pinned.size > 0) reference = referenceQuantity([...pinned.values()]);
  if (!reference) {
    const firstRound = [...searches.values()].map((s) => pickBest(s.candidates, null)?.product);
    reference = referenceQuantity(firstRound);
  }

  const chains: Partial<Record<ChainId, ChainMatch>> = {};
  for (const [chain, search] of searches) {
    const pin = pinned.get(chain);
    if (pin) {
      chains[chain] = { chain, product: pin, candidates: search.candidates, certainty: 'pinned' };
      continue;
    }
    const best = pickBest(search.candidates, reference);
    if (!best) {
      chains[chain] = { chain, product: null, candidates: [], certainty: 'unsure' };
      continue;
    }
    let reason: UnsureReason | undefined;
    if (search.partial) reason = 'partial';
    else if (best.score < WEAK_SCORE) reason = 'weak';
    else if (reference && best.product.quantity && !sameQuantity(best.product.quantity, reference, 0.1)) reason = 'size';
    chains[chain] = {
      chain,
      product: best.product,
      candidates: search.candidates,
      certainty: reason ? 'unsure' : 'sure',
      reason,
    };
  }
  return { query, reference, chains };
}

export interface Suggestion {
  /** Tekst die als lijstregel wordt toegevoegd. */
  text: string;
  name: string;
  sizeText: string;
  /** Ketens waar dit product (onder dezelfde naam en inhoud) is gevonden. */
  chains: ChainId[];
  /** Per keten het product-id, om bij toevoegen vast te zetten. */
  picks: Partial<Record<ChainId, string>>;
  lowestPrice: number;
  score: number;
  /** Foto van een van de gevonden producten, als er een is. */
  image: string | null;
}

/** Suggesties tijdens het typen, ontdubbeld over ketens heen. */
export function suggest(text: string, catalogs: Partial<Record<ChainId, Catalog>>, limit = 8): Suggestion[] {
  const query = prepareQuery(text, { prefixLast: true });
  if (query.tokens.length === 0 || query.joined.length < 2) return [];
  const groups = new Map<string, Suggestion>();
  for (const chain of CHAIN_IDS) {
    const catalog = catalogs[chain];
    if (!catalog) continue;
    for (const { product, score } of topCandidates(query, catalog.products, 12)) {
      const amount = product.quantity ? `${product.quantity.kind}${Math.round(product.quantity.amount)}` : '';
      const key = [...product.tokens].filter((t) => !isNoise(t)).sort().join(' ') + '|' + amount;
      const known = groups.get(key);
      if (known) {
        if (!known.picks[chain]) {
          known.chains.push(chain);
          known.picks[chain] = product.id;
        }
        known.lowestPrice = Math.min(known.lowestPrice, product.price);
        known.image ??= product.image;
        known.score = Math.max(known.score, score);
      } else {
        const size = product.sizeText && !normalize(product.name).includes(normalize(product.sizeText)) ? product.sizeText : '';
        groups.set(key, {
          text: size ? `${product.name} ${size}` : product.name,
          name: product.name,
          sizeText: product.sizeText,
          chains: [chain],
          picks: { [chain]: product.id },
          lowestPrice: product.price,
          score,
          image: product.image,
        });
      }
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.score + b.chains.length * 0.02 - (a.score + a.chains.length * 0.02) || a.name.length - b.name.length)
    .slice(0, limit);
}
