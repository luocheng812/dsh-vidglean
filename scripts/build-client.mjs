// Assemble the browser bundle from plain-JS source fragments in src/client/.
// Usage: node scripts/build-client.mjs   (run from the package root or anywhere)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(scriptDir, '..');
const SRC_DIR = path.join(ROOT, 'src', 'client');
const TARGET = path.join(ROOT, 'client.js');

export function listClientFragments() {
  return fs
    .readdirSync(SRC_DIR)
    .filter((name) => name.endsWith('.js'))
    .sort();
}

/** Concatenate src/client/*.js in filename order and format the bundle with Prettier. */
export async function buildClientSource() {
  const files = listClientFragments();
  if (!files.length) throw new Error('No source fragments found in ' + SRC_DIR);
  const raw = files.map((name) => fs.readFileSync(path.join(SRC_DIR, name), 'utf8')).join('\n');
  const prettierConfig = await prettier.resolveConfig(TARGET);
  const formatted = await prettier.format(raw, { ...prettierConfig, parser: 'babel' });
  return formatted.endsWith('\n') ? formatted : formatted + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = await buildClientSource();
  fs.writeFileSync(TARGET, source, 'utf8');
  console.log('built client.js from', listClientFragments().length, 'fragments:', Buffer.byteLength(source, 'utf8'), 'bytes');
}
