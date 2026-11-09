/** Tekst normaliseren voor zoeken en matchen. */

const SPECIAL_STEMS: Record<string, string> = {
  eieren: 'ei',
  eitjes: 'ei',
  eitje: 'ei',
  aardappelen: 'aardappel',
  aardappels: 'aardappel',
  uien: 'ui',
  koeien: 'koe',
};

/** Kleine letters, zonder accenten en leestekens. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' en ')
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Grove Nederlandse stam: genoeg om "halfvolle"/"halfvol", "tomaten"/"tomaat" en
 * "druiven"/"druif" op elkaar te laten vallen. Beide kanten van een vergelijking krijgen
 * dezelfde bewerking, dus taalkundige precisie is niet nodig.
 */
export function stem(token: string): string {
  if (token.length <= 3 || /\d/.test(token)) return token;
  const special = SPECIAL_STEMS[token];
  if (special) return special;
  // "scharreleieren" → "scharrelei", zodat zoeken op "eieren" de samenstelling vindt.
  if (token.endsWith('eieren')) return `${token.slice(0, -6)}ei`;
  let t = token;
  // Twee rondes, zodat "groene" → "groen" → "gro" gelijk uitkomt met "groen" → "gro".
  for (let pass = 0; pass < 2; pass++) {
    const before = t;
    if (t.length > 5 && t.endsWith('jes')) t = t.slice(0, -3);
    else if (t.length > 4 && t.endsWith('je')) t = t.slice(0, -2);
    else if (t.length > 4 && t.endsWith('en')) t = t.slice(0, -2);
    else if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
    else if (t.length > 3 && /[^aeiou]e$/.test(t)) t = t.slice(0, -1);
    if (t === before) break;
  }
  // tomat(en) ↔ tomaat, banan(en) ↔ banaan
  t = t.replace(/(aa|ee|oo|uu)(?=[a-z]$)/, (m) => m[0]);
  // druiv(en) ↔ druif, kaz(en) ↔ kaas
  if (t.endsWith('v')) t = t.slice(0, -1) + 'f';
  else if (t.endsWith('z')) t = t.slice(0, -1) + 's';
  // voll(e) ↔ vol
  t = t.replace(/([b-df-hj-np-tv-z])\1$/, '$1');
  return t;
}

export function tokenize(text: string): string[] {
  const norm = normalize(text);
  return norm ? norm.split(' ') : [];
}

export function stemTokens(text: string): string[] {
  return tokenize(text).map(stem);
}
