import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** SQLite-cache en gedownloade bronbestanden. */
export const DATA_DIR = join(ROOT, 'data');
/** JSON-bestanden die de app inlaadt. */
export const OUT_DIR = join(ROOT, 'public', 'data');
