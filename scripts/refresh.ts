/**
 * Data verversen.
 *
 *   npm run data:refresh                      alles wat verlopen is
 *   npm run data:refresh -- --force           alles opnieuw ophalen
 *   npm run data:refresh -- --only=offers     alleen aanbiedingen (ook: products, stores)
 *   npm run data:refresh -- --chains=ah,jumbo alleen deze ketens
 */

import { isChainId, type ChainId } from '../src/shared/chains.ts';
import type { DatasetKind } from '../pipeline/db.ts';
import { refresh } from '../pipeline/refresh.ts';
import { DATA_DIR, OUT_DIR } from './paths.ts';

const KINDS: DatasetKind[] = ['products', 'offers', 'stores'];

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

const only = option('only')?.split(',').map((s) => s.trim());
const kinds = only ? KINDS.filter((kind) => only.includes(kind)) : undefined;
if (only && kinds?.length !== only.length) {
  console.error(`Onbekende waarde voor --only. Kies uit: ${KINDS.join(', ')}`);
  process.exit(1);
}

const chainArgs = option('chains')?.split(',').map((s) => s.trim());
const unknown = chainArgs?.filter((c) => !isChainId(c));
if (unknown?.length) {
  console.error(`Onbekende keten: ${unknown.join(', ')}`);
  process.exit(1);
}

const started = Date.now();
const outcomes = await refresh({
  dataDir: DATA_DIR,
  outDir: OUT_DIR,
  kinds,
  chains: chainArgs as ChainId[] | undefined,
  force: process.argv.includes('--force'),
  log: (message) => console.log(message),
});

const failed = outcomes.filter((o) => o.status === 'mislukt');
const refreshed = outcomes.filter((o) => o.status === 'ververst').length;
console.log(`\n${refreshed} onderdelen ververst, ${failed.length} mislukt, in ${Math.round((Date.now() - started) / 1000)} s.`);
for (const outcome of failed) console.log(`  mislukt: ${outcome.chain} ${outcome.kind} — ${outcome.error}`);
// Een mislukte bron breekt de rest niet: de vorige data blijft staan. Alleen als er helemaal
// niets is gelukt terwijl er wel iets te doen was, geldt de run als mislukt.
const attempted = outcomes.filter((o) => o.status === 'ververst' || o.status === 'mislukt').length;
process.exit(attempted > 0 && refreshed === 0 ? 1 : 0);
