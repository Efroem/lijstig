/**
 * Eén commando om Lijstig lokaal te draaien: `npm start`.
 * Zorgt dat er data is (eerste keer ophalen, daarna op de achtergrond verversen) en start de app.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { refresh } from '../pipeline/refresh.ts';
import type { MetaFile } from '../src/shared/types.ts';
import { DATA_DIR, OUT_DIR, ROOT } from './paths.ts';

const metaPath = join(OUT_DIR, 'meta.json');
const log = (message: string) => console.log(`[data] ${message}`);

function runRefresh() {
  return refresh({ dataDir: DATA_DIR, outDir: OUT_DIR, log });
}

if (!existsSync(metaPath)) {
  console.log('Nog geen prijsdata gevonden. Die wordt nu opgehaald; dat duurt de eerste keer een paar minuten.\n');
  await runRefresh();
} else {
  const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as MetaFile;
  const ageHours = (Date.now() - new Date(meta.generatedAt).getTime()) / 3_600_000;
  if (ageHours > 6) {
    log(`Data is ${Math.round(ageHours)} uur oud; verversen op de achtergrond.`);
    void runRefresh()
      .then(() => log('Data ververst. Herlaad de pagina om de nieuwe prijzen te zien.'))
      .catch((error: unknown) => log(`Verversen mislukt: ${error instanceof Error ? error.message : String(error)}`));
  }
}

const server = await createServer({ root: ROOT, server: { open: process.argv.includes('--open') } });
await server.listen();
console.log('\nLijstig draait:');
server.printUrls();
