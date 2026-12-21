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

/** Explicit concat order (dependency order); the numeric-free names sort differently, so the order lives here. */
export const CLIENT_ORDER = [
  'bundle-header.js',
  'styles.js',
  'api.js',
  'format.js',
  'markdown.js',
  'state.js',
  'video-actions.js',
  'settings-actions.js',
  'views-study.js',
  'views-ask.js',
  'settings-common.js',
  'settings-bili.js',
  'settings-youtube.js',
  'settings-transcribe.js',
  'settings-storage.js',
  'settings-view.js',
  'app-shell.js',
  'study-app.js',
  'panel-apply.js',
];

/** Names of the src/client fragments in concatenation order. */
export function listClientFragments() {
  return [...CLIENT_ORDER];
}

/** Concatenate src/client fragments (CLIENT_ORDER) and format the bundle with Prettier. */
export async function buildClientSource() {
  const files = listClientFragments();
  if (!files.length) throw new Error('No source fragments found in ' + SRC_DIR);
  for (const f of files) if (!fs.existsSync(path.join(SRC_DIR, f))) throw new Error('missing client fragment: ' + f);
  const all = fs.readdirSync(SRC_DIR).filter((n) => n.endsWith('.js'));
  for (const f of all) if (!files.includes(f)) throw new Error('client fragment not listed in CLIENT_ORDER: ' + f);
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
