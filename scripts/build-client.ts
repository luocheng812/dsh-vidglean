// Assemble the browser bundle from TypeScript source fragments in src/client/.
// Each fragment is a slice of the module factory closure (not a standalone module): the
// whole concatenation is stripped of TS type syntax with Node's stripTypeScriptTypes,
// then formatted with Prettier and written to client.js.
// Usage: node scripts/build-client.ts   (run from the package root or anywhere)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import { stripTypeScriptTypes } from 'node:module';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(scriptDir, '..');
const SRC_DIR = path.join(ROOT, 'src', 'client');
const TARGET = path.join(ROOT, 'client.js');

/** Explicit concat order (reading/maintenance order; only bundle-header first and panel-apply last are mandatory). */
export const CLIENT_ORDER = [
  'bundle-header.ts',
  'styles.ts',
  'lib/i18n-zh.ts',
  'lib/i18n-en.ts',
  'lib/i18n.ts',
  'lib/api.ts',
  'lib/format.ts',
  'lib/markdown.ts',
  'state.ts',
  'video-actions.ts',
  'settings-actions.ts',
  'components/confirm-dialog.ts',
  'views/views-study.ts',
  'views/views-home.ts',
  'views/views-player.ts',
  'views/views-session.ts',
  'views/views-kb.ts',
  'views/views-kb-parts.ts',
  'views/views-kb-data.ts',
  'settings/common.ts',
  'settings/bili.ts',
  'settings/youtube.ts',
  'settings/transcribe.ts',
  'settings/storage.ts',
  'settings/router.ts',
  'app-shell.ts',
  'study-app.ts',
  'panel-apply.ts',
];

function walkFragments(dir: string, base: string = dir): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFragments(p, base));
    else if (e.name.endsWith('.ts')) out.push(path.relative(base, p).replace(/\\/g, '/'));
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
  // The concatenated factory body is valid TypeScript (fragments are closure slices, not modules).
  const stripped = stripTypeScriptTypes(raw, { mode: 'strip' });
  const prettierConfig = await prettier.resolveConfig(TARGET);
  const formatted = await prettier.format(stripped, { ...prettierConfig, parser: 'babel' });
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
