#!/usr/bin/env node
/**
 * Print the repository's code-size facts used in docs/ARCHITECTURE.md so the numbers can be
 * re-synced after refactors instead of drifting (0.4.0 shipped a stale line-count table).
 * Usage: node scripts/docs-counts.mjs [--json]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const count = (p) => (readFileSync(p, 'utf8').match(/\n/g) || []).length;
function walk(dir, filter, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, filter, out);
    else if (filter(p)) out.push(p);
  }
  return out;
}
const host = walk(join(ROOT, 'src/host'), (p) => p.endsWith('.js')).sort();
const client = walk(join(ROOT, 'src/client'), (p) => p.endsWith('.js')).sort();
const tests = walk(join(ROOT, 'test'), (p) => p.endsWith('.mjs')).sort();
const hostLines = host.reduce((n, f) => n + count(f), 0);
const indexLines = count(join(ROOT, 'index.js'));
const clientLines = client.reduce((n, f) => n + count(f), 0);
const testLines = tests.reduce((n, f) => n + count(f), 0);
// Top-level test() calls (node --test also counts suites/subtests; 316 is what CI prints).
const testCount = tests.reduce((n, f) => n + (readFileSync(f, 'utf8').match(/^test\(/gm) || []).length, 0);
const router = readFileSync(join(ROOT, 'src/host/http/router.js'), 'utf8');
const routes = (router.match(/^\s*'(?:GET|POST|PUT|DELETE) [^']+':/gm) || []).length;
const clientFiles = client.map((f) => ({ path: relative(ROOT, f).replace(/\\/g, '/'), lines: count(f) }));
const hostFiles = host.map((f) => ({ path: relative(ROOT, f).replace(/\\/g, '/'), lines: count(f) }));
const out = {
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
  hostFiles,
  clientFiles,
};
if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  console.log(JSON.stringify({ ...out, hostFiles: undefined, clientFiles: undefined }, null, 2));
  console.log('\nPer-file host lines:');
  for (const f of hostFiles) console.log(f.path, f.lines);
}
