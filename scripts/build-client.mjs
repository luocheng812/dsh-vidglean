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

/** Explicit concat order (reading/maintenance order; only bundle-header first and panel-apply last are mandatory). */
export const CLIENT_ORDER = [
  'bundle-header.js',
  'styles.js',
  'lib/i18n-zh.js',
  'lib/i18n-en.js',
  'lib/i18n.js',
  'lib/api.js',
  'lib/format.js',
  'lib/markdown.js',
  'state.js',
  'video-actions.js',
  'settings-actions.js',
  'components/confirm-dialog.js',
  'views/views-study.js',
  'views/views-home.js',
  'views/views-player.js',
  'views/views-session.js',
  'views/views-kb.js',
  'views/views-kb-parts.js',
  'views/views-kb-data.js',
  'settings/common.js',
  'settings/bili.js',
  'settings/youtube.js',
  'settings/transcribe.js',
  'settings/storage.js',
  'settings/router.js',
  'app-shell.js',
  'study-app.js',
  'panel-apply.js',
];

function walkFragments(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFragments(p, base));
    else if (e.name.endsWith('.js')) out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out.sort();
}

/** Names of the src/client fragments (relative to src/client) in concatenation order. */
export function listClientFragments() {
  return [...CLIENT_ORDER];
}

/** Concatenate src/client fragments (CLIENT_ORDER) and format the bundle with Prettier. */
export async function buildClientSource() {
  const files = listClientFragments();
  if (!files.length) throw new Error(`No source fragments found in ${SRC_DIR}`);
  for (const f of files) if (!fs.existsSync(path.join(SRC_DIR, f))) throw new Error(`missing client fragment: ${f}`);
  const all = walkFragments(SRC_DIR);
  for (const f of all) if (!files.includes(f)) throw new Error(`client fragment not listed in CLIENT_ORDER: ${f}`);
  for (const f of files) if (!all.includes(f)) throw new Error(`listed client fragment missing on disk: ${f}`);
  const raw = files.map((name) => fs.readFileSync(path.join(SRC_DIR, name), 'utf8')).join('\n');
  const prettierConfig = await prettier.resolveConfig(TARGET);
  const formatted = await prettier.format(raw, { ...prettierConfig, parser: 'babel' });
  return formatted.endsWith('\n') ? formatted : `${formatted}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = await buildClientSource();
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(TARGET) ? fs.readFileSync(TARGET, 'utf8') : '';
    if (current !== source) {
      console.error('client.js is stale: run `npm run build` and commit the result.');
      process.exit(1);
    }
    console.log(`client.js is up to date (${Buffer.byteLength(source, 'utf8')} bytes, ${listClientFragments().length} fragments)`);
  } else {
    fs.writeFileSync(TARGET, source, 'utf8');
    console.log('built client.js from', listClientFragments().length, 'fragments:', Buffer.byteLength(source, 'utf8'), 'bytes');
  }
}
