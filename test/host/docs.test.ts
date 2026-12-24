import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectDocsCounts } from '../../scripts/docs-counts.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const COUNTS = collectDocsCounts(ROOT);
// Package version is the single source; docs may lead it by exactly one patch or one minor
// during release prep (bumpp's `execute` runs check before committing the bump).
const [major, minor, patch] = pkg.version.split('.').map(Number) as [number, number, number];
const releasePrep: string[] = [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`];
const archHeader = () => readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8').split('\n')[0] ?? '';
const readmeHeader = () => readFileSync(join(ROOT, 'README.md'), 'utf8').split('\n')[2] ?? '';
const pubHeader = () => readFileSync(join(ROOT, 'docs/PUBLISHING.md'), 'utf8').split('\n')[3] ?? '';
const changelogHeader = () => readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8').match(/^## \[[^\]]+\]/m)?.[0] ?? '';
const prepVersion = (): string | null => {
  const headers = [archHeader(), readmeHeader(), pubHeader(), changelogHeader()];
  return releasePrep.find((v) => headers.some((h) => h.includes(v))) ?? null;
};
function currentBand(): string {
  return (prepVersion() ?? pkg.version).split('.').slice(0, 2).join('.');
}
const CURRENT_BAND = currentBand();

function walk(dir: string, out: string[] = []): string[] {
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
  const missing: string[] = [];
  for (const rel of docs) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    for (const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = (m[1] ?? '').split('#')[0]?.trim() ?? '';
      if (!target || /^(https?:|mailto:)/i.test(target)) continue;
      const base = rel.startsWith('docs/') ? join(ROOT, 'docs') : ROOT;
      if (!existsSync(resolve(base, target))) missing.push(`${rel} -> ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('all docs agree on the current version string', () => {
  const claimed = prepVersion() ?? pkg.version;
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  assert.ok(arch.includes(claimed), 'ARCHITECTURE names the package or release-prep version');
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes(claimed), 'README names the package or release-prep version');
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes(`## [${claimed}]`), 'CHANGELOG has an entry for the current or release-prep version');
  const pub = readFileSync(join(ROOT, 'docs/PUBLISHING.md'), 'utf8');
  assert.ok(pub.includes(`v${claimed}`), 'PUBLISHING names the current or release-prep release');
  // Only version-bearing headers count; an example command in PUBLISHING must not look like release prep.
  if (prepVersion()) {
    const claims = [archHeader(), readmeHeader(), pubHeader(), changelogHeader()].map((text) => text.includes(claimed));
    assert.ok(claims.every(Boolean), `release-prep headers must all name ${claimed}`);
  }
});

test('CHANGELOG top section is [Unreleased] and carries the batch entries (no bump per release-cadence rule)', () => {
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const first = changelog.match(/^## \[([^\]]+)\]/m);
  assert.ok(first, 'CHANGELOG has at least one version heading');
  assert.ok(['Unreleased', pkg.version, ...releasePrep].includes(first[1] ?? ''), 'the newest CHANGELOG section is [Unreleased] or a released / release-prep version');
  const head = changelog.slice((first.index ?? 0) + (first[0] ?? '').length).split(/^## \[/m)[0] ?? '';
  if (first[1] !== 'Unreleased') return; // release notes body, not an unreleased batch
  for (const needle of ['ask-all', '/cover', 'importKnowledgePack', 'docs.test.ts']) {
    assert.ok(head.includes(needle), `CHANGELOG [Unreleased] should mention ${needle}`);
  }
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

test('docs headers do not carry stale version bands (CHANGELOG history is exempt)', () => {
  const claims = [
    { re: /适用于[^\n]*?(\d+)\.(\d+)(?:\.x|\.[0-9]+)/g, what: 'applicable version' },
    { re: /以\s*(\d+)\.(\d+)\.\d+\s*为准/g, what: 'authoritative version' },
    { re: /当前最新[：:]\s*\*\*v(\d+)\.(\d+)\.\d+\*\*/g, what: 'latest release' },
    { re: /当前\s*(\d+)\.(\d+)\.x\s*主线/g, what: 'supported line' },
    { re: /（观笺）\s*(\d+)\.(\d+)\.x\s*的术语速查/g, what: 'glossary header' },
  ];
  const offenders: string[] = [];
  for (const rel of docs) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    for (const { re, what } of claims) {
      for (const m of text.matchAll(re)) {
        if (`${m[1]}.${m[2]}` !== CURRENT_BAND) offenders.push(`${rel}: ${what} claims ${m[0]} (expected ${CURRENT_BAND}.x)`);
      }
    }
    for (const [i, line] of text.split('\n').entries()) {
      if (/适用于|为准|当前最新|当前版本/.test(line) && /(?<![\d.])0\.[0-5]\.x/.test(line)) offenders.push(`${rel}:${i + 1} stale band header: ${line.trim().slice(0, 90)}`);
    }
  }
  assert.deepEqual(offenders, [], `stale version headers:\n${offenders.join('\n')}`);
  for (const f of ['CONTRIBUTING.md', 'SECURITY.md', 'TROUBLESHOOTING.md', 'GLOSSARY.md']) {
    assert.ok(readFileSync(join(ROOT, 'docs', f), 'utf8').includes(`${CURRENT_BAND}.x`), `docs/${f} should state the current version band ${CURRENT_BAND}.x`);
  }
});

test('ARCHITECTURE key numbers equal docs-counts computed from the tree', () => {
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  const num = (s: string | undefined) => Number(String(s).replace(/,/g, ''));
  const one = (re: RegExp, what: string) => {
    const m = arch.match(re);
    assert.ok(m, `ARCHITECTURE should state ${what} (pattern ${re})`);
    return num(m[1]);
  };
  assert.equal(COUNTS.i18nKeysMatch, true, 'zh/en i18n dictionaries expose the same key set');
  assert.equal(COUNTS.i18nKeys, COUNTS.i18nKeysEn, 'zh/en i18n dictionaries have the same key count');
  assert.equal(one(/共 \*\*([\d,]+) 个宿主模块\*\*/, 'host module count'), COUNTS.hostModules);
  const total = arch.match(/= ([\d,]+) 个文件，([\d,]+) 行（`src\/host` ([\d,]+) \+ `index\.js` ([\d,]+)）/);
  assert.ok(total, 'ARCHITECTURE should state host file/line totals');
  assert.equal(num(total[1]), COUNTS.hostModules + 1, 'host file total = host modules + index.js');
  assert.equal(num(total[2]), COUNTS.hostPlusIndexLines, 'host + index line total');
  assert.equal(num(total[3]), COUNTS.hostLines, 'src/host line total');
  assert.equal(num(total[4]), COUNTS.indexLines, 'index.ts source line count');
  const row = arch.match(/另有 ([\d,]+) 个客户端分片 ([\d,]+) 行、([\d,]+) 个测试文件 ([\d,]+) 用例/);
  assert.ok(row, 'ARCHITECTURE should state client fragments and test totals');
  assert.equal(num(row[1]), COUNTS.clientFragments, 'client fragment count');
  assert.equal(num(row[2]), COUNTS.clientLines, 'client line total');
  assert.equal(num(row[3]), COUNTS.testFiles, 'test file count');
  assert.equal(num(row[4]), COUNTS.testCount, 'test case count');
  const testRow = arch.match(/\| *([\d,]+) 用例（([\d,]+) 文件） *\|/);
  assert.ok(testRow, 'ARCHITECTURE module table should state the test totals');
  assert.equal(num(testRow[1]), COUNTS.testCount, 'module-table test case count');
  assert.equal(num(testRow[2]), COUNTS.testFiles, 'module-table test file count');
  const clientRow = arch.match(/（([\d,]+) 片，([\d,]+) 个子目录）\s*\|\s*([\d,]+)–([\d,]+)/);
  assert.ok(clientRow, 'ARCHITECTURE module table should state client fragment size range');
  assert.equal(num(clientRow[1]), COUNTS.clientFragments, 'module-table client fragment count');
  assert.equal(num(clientRow[3]), COUNTS.clientMinLines, 'smallest client fragment');
  assert.equal(num(clientRow[4]), COUNTS.clientMaxLines, 'largest client fragment');
  const routeMentions = [...arch.matchAll(/([\d,]+) 条路由/g)].map((m) => num(m[1]));
  assert.ok(routeMentions.length >= 1, 'ARCHITECTURE should state the route count');
  for (const n of routeMentions) assert.equal(n, COUNTS.routes, `ARCHITECTURE route count ${n} != router.js ${COUNTS.routes}`);
  const i18nMentions = [...arch.matchAll(/（([\d,]+) key）/g)].map((m) => num(m[1]));
  assert.ok(i18nMentions.length >= 1, 'ARCHITECTURE should state the i18n key count');
  for (const n of i18nMentions) assert.equal(n, COUNTS.i18nKeys, `ARCHITECTURE i18n key count ${n} != dictionaries ${COUNTS.i18nKeys}`);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes(`${COUNTS.routes} 条路由`), `README should state the current route count (${COUNTS.routes})`);
  // Static counts outside ARCHITECTURE are drift-prone; derive them from the tree/build output.
  assert.ok(readme.includes(`${COUNTS.clientFragments} 个分片`), 'README directory tree states the current client fragment count');
  const clientBytes = statSync(join(ROOT, 'client.js')).size;
  const useStateCalls = (readFileSync(join(ROOT, 'client.js'), 'utf8').match(/useState\(/g) || []).length;
  const perf = readFileSync(join(ROOT, 'docs/PERFORMANCE.md'), 'utf8');
  assert.ok(perf.includes(`${clientBytes.toLocaleString('en-US')} 字节`), 'PERFORMANCE states the current client.js byte size');
  assert.ok(perf.includes(`${useStateCalls} 个`), 'PERFORMANCE states the current useState call count');
  const routesDir = readdirSync(join(ROOT, 'src/host/http/routes')).filter((f) => f.endsWith('.ts'));
  assert.ok(readme.includes(`${routesDir.length} 个按资源拆的`), 'README states the current routes handler file count');
});

test('README documents ask-all/topK and the meta-lock env knobs; CONTRIBUTING names every host test file', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  for (const token of ['ask-all', 'topK']) assert.ok(readme.includes(token), `README should document ${token}`);
  for (const env of ['VIDGLEAN_META_LOCK_WAIT_MS', 'VIDGLEAN_META_LOCK_RETRY_MS', 'VIDGLEAN_META_LOCK_STALE_MS']) {
    assert.ok(readme.includes(env), `README env list should document ${env}`);
  }
  const contrib = readFileSync(join(ROOT, 'docs/CONTRIBUTING.md'), 'utf8');
  const hostStems = walk(join(ROOT, 'test/host'))
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => basename(f, '.test.ts'));
  const missing = hostStems.filter((stem) => !contrib.includes(stem));
  assert.deepEqual(missing, [], `CONTRIBUTING host test map is missing: ${missing.join(', ')}`);
});

test('markdown docs have unique headings and no file-title spliced into a body line', () => {
  const offenders: string[] = [];
  for (const rel of docs) {
    const lines = readFileSync(join(ROOT, rel), 'utf8').split(/\r?\n/);
    const seen = new Map();
    let inFence = false;
    for (const [i, line] of lines.entries()) {
      if (line.trim().startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (/^#{1,3} /.test(line)) seen.set(line, [...(seen.get(line) || []), i + 1]);
      // A markdown heading (or another file's H1 title) must never appear mid-line: that is
      // how a botched doc rewrite once spliced the whole ARCHITECTURE/SECURITY file into itself.
      if (/(?<!#{1,3} )#{1,3} (架构（VidGlean|安全（SECURITY）)/.test(line) && !/^#{1,3} /.test(line)) {
        if (!line.includes('`#')) offenders.push(`${rel}:${i + 1} file title spliced into line`);
      }
    }
    for (const [heading, at] of seen) {
      if (/^## \d/.test(heading) && at.length > 1) offenders.push(`${rel} repeats ${heading} at lines ${at.join(', ')}`);
    }
  }
  assert.deepEqual(offenders, [], `duplicated/spliced doc headings:\n${offenders.join('\n')}`);
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  const numbers = [...arch.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(
    numbers,
    [...numbers].sort((a, b) => a - b),
    'ARCHITECTURE section numbers are in order'
  );
  assert.equal(new Set(numbers).size, numbers.length, 'ARCHITECTURE section numbers are unique');
});

test('markdown tables keep a consistent column count (GLOSSARY corruption guard)', () => {
  const strip = (line: string) => line.replace(/`[^`]*`/g, '');
  const offenders: string[] = [];
  for (const rel of docs) {
    const lines = readFileSync(join(ROOT, rel), 'utf8').split(/\r?\n/);
    let inFence = false;
    let expected = 0;
    for (const [i, line] of lines.entries()) {
      if (line.trim().startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (line.startsWith('|')) {
        const cols = (strip(line).match(/\|/g) || []).length;
        if (!expected) expected = cols;
        else if (cols !== expected) offenders.push(`${rel}:${i + 1} has ${cols - 1} columns, table expects ${expected - 1}`);
      } else if (!line.startsWith(' ')) {
        expected = 0;
      }
    }
  }
  assert.deepEqual(offenders, [], `malformed markdown tables:\n${offenders.join('\n')}`);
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
  assert.equal(pkg.scripts['verify:pnpm'], 'node scripts/check-pnpm.ts');
  assert.equal(existsSync(join(ROOT, 'scripts/check-pnpm.ts')), true);
  assert.equal(pkg.scripts.preinstall, undefined, 'preinstall would run in consumers without scripts/');
  assert.match(pkg.packageManager, /^pnpm@/);
});
