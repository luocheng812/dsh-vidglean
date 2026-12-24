#!/usr/bin/env node
/**
 * Print the repository's code-size facts used in docs/ARCHITECTURE.md so the numbers can be
 * re-synced after refactors instead of drifting (0.4.0 shipped a stale line-count table).
 * test/host/docs.test.ts imports collectDocsCounts() to keep the docs honest.
 * Usage: node scripts/docs-counts.ts [--json]
 */
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} p */
const count = (p: string) => (readFileSync(p, 'utf8').match(/\n/g) || []).length;

/**
 * @param {string} dir
 * @param {(p: string) => boolean} filter
 * @param {string[]} [out]
 */
function walk(dir: string, filter: (p: string) => boolean, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, filter, out);
    else if (filter(p)) out.push(p);
  }
  return out;
}

/**
 * Keys of one client i18n dictionary fragment (lib/i18n-<locale>.js). The fragments are
 * closure-scoped consts, so the key names are read from the source instead of importing them.
 * @param {string} root
 * @param {'zh' | 'en'} locale
 * @returns {string[]}
 */
function readI18nKeys(root: string, locale: 'zh' | 'en'): string[] {
  const src = readFileSync(join(root, 'src/client/lib', `i18n-${locale}.ts`), 'utf8');
  return [...src.matchAll(/"([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)"\s*:/g)].map((m) => m[1] ?? '');
}

/**
 * Every number docs/ARCHITECTURE.md quotes, computed from the actual tree.
 * @param {string} [root]
 */
export function collectDocsCounts(root = ROOT) {
  const host = walk(join(root, 'src/host'), (p) => p.endsWith('.ts')).sort();
  const client = walk(join(root, 'src/client'), (p) => p.endsWith('.ts')).sort();
  const tests = walk(join(root, 'test'), (p) => p.endsWith('.ts')).sort();
  const hostLines = host.reduce((n, f) => n + count(f), 0);
  const indexLines = count(join(root, 'index.ts'));
  const clientLines = client.reduce((n, f) => n + count(f), 0);
  const testLines = tests.reduce((n, f) => n + count(f), 0);
  // Top-level test() calls (suites/subtests are not counted; node --test prints the same number).
  const testCount = tests.reduce((n, f) => n + (readFileSync(f, 'utf8').match(/^test\(/gm) || []).length, 0);
  const router = readFileSync(join(root, 'src/host/http/router.ts'), 'utf8');
  const routes = (router.match(/^\s*'(?:GET|POST|PUT|DELETE) [^']+':/gm) || []).length;
  const clientFiles = client.map((f) => ({ path: relative(root, f).replace(/\\/g, '/'), lines: count(f) }));
  const hostFiles = host.map((f) => ({ path: relative(root, f).replace(/\\/g, '/'), lines: count(f) }));
  const zhKeys = readI18nKeys(root, 'zh');
  const enKeys = readI18nKeys(root, 'en');
  const enKeySet = new Set(enKeys);
  const i18nKeysMatch = zhKeys.length === enKeys.length && zhKeys.every((k) => enKeySet.has(k));
  return {
    hostModules: host.length,
    hostLines,
    indexLines,
    hostPlusIndexLines: hostLines + indexLines,
    clientFragments: client.length,
    clientLines,
    clientMinLines: Math.min(...clientFiles.map((f) => f.lines)),
    clientMaxLines: Math.max(...clientFiles.map((f) => f.lines)),
    testFiles: tests.length,
    testLines,
    testCount,
    routes,
    i18nKeys: zhKeys.length,
    i18nKeysEn: enKeys.length,
    i18nKeysMatch,
    hostFiles,
    clientFiles,
  };
}

// Only print when run as a script; importing collectDocsCounts() is side-effect free.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) {
  const out = collectDocsCounts();
  if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  else {
    console.log(JSON.stringify({ ...out, hostFiles: undefined, clientFiles: undefined }, null, 2));
    console.log('\nPer-file host lines:');
    for (const f of out.hostFiles) console.log(f.path, f.lines);
  }
}
