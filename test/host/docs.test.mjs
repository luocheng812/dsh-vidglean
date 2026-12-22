import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const docs = [
  'README.md',
  ...readdirSync(join(ROOT, 'docs'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => `docs/${f}`),
];

test('every relative markdown link in README/docs resolves to an existing file', () => {
  const missing = [];
  for (const rel of docs) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    for (const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = m[1].split('#')[0].trim();
      if (!target || /^(https?:|mailto:)/i.test(target)) continue;
      const base = rel.startsWith('docs/') ? join(ROOT, 'docs') : ROOT;
      if (!existsSync(resolve(base, target))) missing.push(`${rel} -> ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('all docs agree on the current version string', () => {
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  assert.ok(arch.includes(pkg.version), 'ARCHITECTURE names the package version');
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes(pkg.version), 'README names the package version');
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes(`## [${pkg.version}]`), 'CHANGELOG has an entry for the current version');
  const pub = readFileSync(join(ROOT, 'docs/PUBLISHING.md'), 'utf8');
  assert.ok(pub.includes(`v${pkg.version}`), 'PUBLISHING names the current release');
});

test('docs do not leak machine-local absolute paths', () => {
  for (const rel of docs) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    assert.equal(/D:\\Projects|C:\\Users\\Administrator/i.test(text), false, `${rel} must not contain local absolute paths`);
  }
});

test('README and ARCHITECTURE document the current tool name (vidglean), not the removed legacy name', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes('`vidglean`'));
  assert.equal(/\bvideo_study\b/.test(readme), false, 'README should not mention the removed tool name');
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  assert.ok(arch.includes('vidglean(action'));
  assert.equal(/\bvideo_study\b/.test(arch), false, 'ARCHITECTURE should not mention the removed tool name');
});

test('documented architecture counts match the actual tree', () => {
  const hostFiles = walk(join(ROOT, 'src/host')).filter((f) => f.endsWith('.js'));
  const clientFiles = walk(join(ROOT, 'src/client')).filter((f) => f.endsWith('.js'));
  const testFiles = walk(join(ROOT, 'test')).filter((f) => f.endsWith('.mjs'));
  assert.equal(hostFiles.length, 53, 'src/host holds 53 modules (52 + map-limit helper); update the module table if this changes');
  assert.equal(clientFiles.length, 23, 'src/client holds 23 fragments');
  assert.ok(testFiles.length >= 22);
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  assert.ok(arch.includes(`${String(clientFiles.length)} 个客户端分片`) || arch.includes('23 个客户端分片'), 'ARCHITECTURE states the client fragment count');
});

test('the 0.4.0 security and contribution docs exist and are non-trivial', () => {
  for (const f of ['CONTRIBUTING.md', 'SECURITY.md', 'TROUBLESHOOTING.md', 'GLOSSARY.md', 'PERFORMANCE.md']) {
    const p = join(ROOT, 'docs', f);
    assert.ok(existsSync(p), `missing docs/${f}`);
    assert.ok(statSync(p).size > 800, `docs/${f} is too small to be meaningful`);
  }
});

test('eslint config documents the strict correctness rules', () => {
  const cfg = readFileSync(join(ROOT, 'eslint.config.mjs'), 'utf8');
  for (const rule of [
    'eqeqeq',
    'no-var',
    'prefer-const',
    'no-throw-literal',
    'no-return-await',
    'no-unneeded-ternary',
    'no-useless-return',
    'no-loop-func',
    'object-shorthand',
    'prefer-template',
    'no-shadow',
    'no-param-reassign',
    'consistent-return',
  ]) {
    assert.ok(cfg.includes(rule), `eslint.config.mjs should configure ${rule}`);
  }
});

test('pnpm is enforced: workspace settings, preinstall guard, packageManager', () => {
  const ws = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8');
  for (const s of ['verifyDepsBeforeRun: error', 'engineStrict: true', 'strictPeerDependencies: true', 'autoInstallPeers: false', 'strictDepBuilds: true'])
    assert.ok(ws.includes(s), `pnpm-workspace.yaml should set ${s}`);
  assert.match(pkg.scripts.check || '', /^pnpm run verify:pnpm && /);
  assert.equal(pkg.scripts['verify:pnpm'], 'node scripts/check-pnpm.mjs');
  assert.equal(existsSync(join(ROOT, 'scripts/check-pnpm.mjs')), true);
  assert.equal(pkg.scripts.preinstall, undefined, 'preinstall would run in consumers without scripts/');
  assert.match(pkg.packageManager, /^pnpm@/);
});
