import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
const existsSyncCompat = existsSync;
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const rel of readdirSync(dir)) {
    const p = join(dir, rel);
    if (statSync(p).isDirectory()) walkFiles(p, out);
    else if (statSync(p).isFile()) out.push(p);
  }
  return out;
}

test('no legacy name in shipped runtime files', () => {
  const files: string[] = [];
  for (const dir of ['src/host', 'src/client', 'test', 'locale', 'docs']) walkFiles(join(ROOT, dir), files);
  files.push(join(ROOT, 'index.ts'), join(ROOT, 'index.js'), join(ROOT, 'client.js'), join(ROOT, 'README.md'), join(ROOT, 'package.json'), join(ROOT, 'cordis.patch.yml'));
  const hits: string[] = [];
  for (const f of files) {
    if (f === fileURLToPath(import.meta.url)) continue; // the test itself must name the forbidden pattern
    const text = readFileSync(f, 'utf8');
    if (/bili-study|bili_study|BILI_STUDY|bilibili_study|dsh-bili/i.test(text)) hits.push(f.replace(`${ROOT}\\`, ''));
  }
  assert.deepEqual(hits, []);
});

test('host is organized by domain and obeys the dependency direction', () => {
  // Top-level domain directories (see docs/ARCHITECTURE.md §2).
  for (const dir of ['shared', 'library', 'media', 'ai', 'settings', 'runtime', 'http']) {
    assert.ok(statSync(join(ROOT, 'src/host', dir)).isDirectory(), `missing host domain directory: ${dir}`);
  }
  // The pure AI layer must not depend on the media layer or the pipeline dispatcher.
  for (const f of statSync(join(ROOT, 'src/host', 'ai')).isDirectory() ? readdirSync(join(ROOT, 'src/host', 'ai')) : []) {
    const src = readFileSync(join(ROOT, 'src/host', 'ai', f), 'utf8');
    assert.equal(/from ['"][^'"]*pipeline\.ts['"]/.test(src), false, `ai/${f} must not import pipeline.ts`);
    assert.equal(/from ['"][^'"]*\/media\//.test(src), false, `ai/${f} must not import media/`);
  }
  // Library/knowledge must not pull in the whole AI surface: only the pure markdown renderer is allowed.
  const kb = readFileSync(join(ROOT, 'src/host', 'library', 'knowledge.ts'), 'utf8');
  assert.equal(/from ['"][^'"]*ai\/(llm|summarize|notes|cards|quiz|ask)\.ts['"]/.test(kb), false);
  // Runtime diagnostics use media/exec.js directly instead of the pipeline dispatcher.
  for (const rel of ['runtime/environment.ts', 'http/routes/settings.ts', 'http/routes/account.ts']) {
    const src = readFileSync(join(ROOT, 'src/host', rel), 'utf8');
    assert.equal(/from ['"][^'"]*pipeline\.ts['"]/.test(src), false, `${rel} should import media/exec.ts, not pipeline.ts`);
  }
});
test('store DATA_ROOT is controlled only by VIDGLEAN_HOME and defaults to ~/.dsh/vidglean', () => {
  const script = "import('./src/host/library/store.ts').then(s=>console.log(s.DATA_ROOT))";
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT,
    env: { ...process.env, VIDGLEAN_HOME: '', DSH_HOME: '', BILI_STUDY_HOME: '' },
    encoding: 'utf8',
  }).trim();
  assert.match(out, /[\\/]\.dsh[\\/]vidglean$/);
});

test('safeId rejects empty ids and videoDir never resolves to LIB_DIR', async () => {
  const store = await import('../../src/host/library/store.ts');
  assert.throws(() => store.safeId(''));
  assert.throws(() => store.safeId(undefined));
  assert.throws(() => store.videoDir(''));
  assert.equal(store.safeId('a/b..c'), 'a_b__c');
});

test('extractId is host-anchored (spoofed YouTube URLs stay generic)', async () => {
  const yt = await import('../../src/host/media/youtube.ts');
  assert.equal(yt.extractId('https://notyoutube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.extractId('https://example.com/?u=youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.extractId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('transcriptForPrompt respects the maxChars budget', async () => {
  const { transcriptForPrompt } = await import('../../src/host/ai/prompts.ts');
  const segs = Array.from({ length: 100 }, (_, i) => ({ start: i * 10, end: i * 10 + 9, text: '长'.repeat(500) }));
  const out = transcriptForPrompt({ segments: segs }, 1000);
  assert.ok(out.length <= 1000, `length=${out.length}`);
});

test('normalizeNotes rejects arrays and empty objects', async () => {
  const { normalizeNotes } = await import('../../src/host/ai/json.ts');
  assert.equal(normalizeNotes([]), null);
  assert.equal(normalizeNotes({}), null);
  assert.equal(normalizeNotes(null), null);
  assert.ok(normalizeNotes({ title: 'T', overview: 'O', chapters: [{ start: 1, title: 'c', points: [] }] }));
});

test('normalizeNotes tolerates null elements in chapters/concepts/points (0.4.1)', async () => {
  const { normalizeNotes } = await import('../../src/host/ai/json.ts');
  const n = normalizeNotes({
    title: 'T',
    chapters: [null, { start: 1, title: 'c1', points: [null, { title: 'p', detail: 'd', evidence: [null, { t: 2, quote: 'q' }] }] }],
    concepts: [null, { term: 'x', meaning: 'y' }],
    formulas: [null, { name: 'f', value: 'v' }],
  });
  assert.ok(n, 'null array entries must be skipped, not throw');
  assert.equal(n.chapters.length, 1);
  assert.equal(n.chapters[0]?.points.length, 1);
  assert.equal(n.chapters[0]?.points[0]?.evidence.length, 1);
  assert.equal(n.concepts.length, 1);
  assert.equal(n.formulas.length, 1);
  assert.equal(normalizeNotes({ title: 'only nulls', chapters: [null], concepts: [null], formulas: [null] })?.chapters.length, 0);
});

test('package metadata is release-ready (version read dynamically)', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'package version should be semver');
  assert.match(String(pkg.packageManager || ''), /^pnpm@\d+\.\d+\.\d+$/, 'packageManager must pin pnpm');
  assert.equal(existsSyncCompat(join(ROOT, 'package-lock.json')), false, 'npm lockfile must be gone after the pnpm migration');
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8');
  assert.match(lock, /^lockfileVersion: '9\.0'/m, 'pnpm lockfile must be lockfile v9');
  assert.ok(lock.includes('importers:') && lock.includes('sherpa-onnx-node') && lock.includes('@deepseek-ai/dsh-tools'), 'pnpm lock should cover runtime + dev deps');
  assert.ok(lock.includes('espree'), 'espree is an explicit devDependency (used by the client token test)');
  assert.equal(/^version:/m.test(lock), false, 'pnpm-lock has no top-level root version field; package.json is the only version source');
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4');
  assert.equal(pkg.engines.node, '>=22.18');
  assert.ok(pkg.files.includes('docs/DETAIL.md'), 'DETAIL.md is back and shipped');
  assert.ok(pkg.files.includes('preview.svg'), 'preview.svg ships with the plugin');
  assert.ok(pkg.files.includes('README.zh.md'), 'README.zh.md ships with the plugin');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.ok(Array.isArray(pkg.dsh.client.inject) && pkg.dsh.client.inject.every((n: unknown) => typeof n === 'string'), 'dsh.client.inject declares loader dependencies');
  assert.ok(
    pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale') && pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'),
    'client inject names the services the factory uses'
  );
  assert.ok(pkg.files.includes('docs/ARCHITECTURE.md'));
  // Runtime npm dependencies are deliberately few: QR (uqr), local Whisper (sherpa-onnx-node),
  // a proxy agent, and p-limit (bounded-concurrency helper).
  assert.deepEqual(Object.keys(pkg.dependencies || {}).sort(), ['https-proxy-agent', 'p-limit', 'sherpa-onnx-node', 'uqr']);
  assert.equal(pkg.dependencies.uqr, '^0.1.3');
  assert.equal(pkg.dependencies['sherpa-onnx-node'], '^1.13.8');
  assert.equal(pkg.dependencies['https-proxy-agent'], '^9.1.0');
  assert.equal(pkg.dependencies['p-limit'], '^7.3.3');
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-tools'], '^0.3.0-rc.4');
  assert.ok(pkg.devDependencies.bumpp, 'bumpp is the version-management tool');
  assert.equal(pkg.scripts.release, 'bumpp');
  assert.ok(readFileSync(join(ROOT, 'bump.config.mjs'), 'utf8').includes('v%s'));
  assert.equal(/tag:\s*'[^']*\{version\}/.test(readFileSync(join(ROOT, 'bump.config.mjs'), 'utf8')), false, 'bumpp 10 uses %s, not {version}');
  const arch = readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  // bumpp's `execute` runs check before committing the bump, so during release prep the docs may
  // already name the next minor while package.json still holds the published version.
  const nextPatch = `${pkg.version.split('.')[0]}.${pkg.version.split('.')[1]}.${Number(pkg.version.split('.')[2]) + 1}`;
  const nextMinor = `${pkg.version.split('.')[0]}.${Number(pkg.version.split('.')[1]) + 1}.0`;
  assert.ok(arch.includes(pkg.version) || arch.includes(nextPatch) || arch.includes(nextMinor), 'ARCHITECTURE names the current or the release-prep version');
  assert.ok(arch.includes('shared/abort.js'), 'ARCHITECTURE should document the shared host layer');
  assert.ok(arch.includes('### 2.1 依赖方向'), 'ARCHITECTURE should document dependency direction');
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /windows-latest/, 'CI must run on Windows too');
  assert.match(readFileSync(join(ROOT, 'package.json'), 'utf8'), /eslint \. --max-warnings=0/);
});

test('locales omit meta.detail and describe data flows', () => {
  for (const locale of ['en', 'zh']) {
    const meta = JSON.parse(readFileSync(join(ROOT, 'locale', `${locale}.json`), 'utf8')).meta;
    assert.ok(meta.title && meta.description);
    assert.equal('detail' in meta, false, `${locale} must fall back to README`);
    assert.match(meta.description, /credentials|凭据|hf-mirror/);
  }
  assert.equal(readFileSync(join(ROOT, 'README.md'), 'utf8').includes('D:\\Projects'), false, 'no local path in README');
  assert.equal(readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8').includes('D:\\Projects'), false, 'no local path in ARCHITECTURE');
});

test('icon is an original 36x36 transparent LineIcon with no brand fill', () => {
  const svg = readFileSync(join(ROOT, 'icon.svg'), 'utf8');
  assert.match(svg, /width="36"/);
  assert.match(svg, /height="36"/);
  assert.match(svg, /viewBox="0 0 36 36"/);
  assert.equal(/<rect|<text|<style|<image|<script|foreignObject/i.test(svg), false);
  assert.match(svg, /<svg[^>]*fill="none"/, 'icon background is transparent, not a filled brand tile');
  assert.equal(/fill="(?!none|currentColor)[#a-zA-Z]/i.test(svg), false, 'no opaque fill color anywhere in the icon');
  assert.equal(/FB7299|bilibili/i.test(svg), false, 'no Bilibili brand tile');
  assert.equal(Buffer.byteLength(svg) <= 256 * 1024, true);
});

test('pnpm enforcement: workspace strict settings, check-time pnpm guard, no install lifecycle scripts', () => {
  const ws = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8');
  for (const setting of ['verifyDepsBeforeRun: error', 'engineStrict: true', 'strictPeerDependencies: true', 'autoInstallPeers: false', 'strictDepBuilds: true']) {
    assert.ok(ws.includes(setting), `pnpm-workspace.yaml must set ${setting}`);
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.ok(existsSyncCompat(join(ROOT, 'scripts', 'check-pnpm.ts')), 'check-pnpm guard must exist');
  // The guard is a repo check (runs inside pnpm run check), not an install-time lifecycle script:
  // consumers installing the published tarball do not receive scripts/ (0.4.0 shipped preinstall
  // -> scripts/check-pnpm.ts while excluding scripts/ and every consumer install failed).
  assert.match(pkg.scripts.check || '', /^pnpm run verify:pnpm && /, 'check must run the pnpm guard first');
  assert.equal(pkg.scripts['verify:pnpm'], 'node scripts/check-pnpm.ts');
  assert.equal(pkg.scripts.preinstall, undefined, 'no install-time script may reference an unpacked file');
  assert.equal(pkg.scripts.install, undefined);
  assert.equal(pkg.scripts.postinstall, undefined);
  // Backwards: a fake npm user-agent must fail the guard; a pnpm one must pass.
  const npmRun = spawnSync(process.execPath, ['scripts/check-pnpm.ts'], {
    cwd: ROOT,
    env: { ...process.env, npm_execpath: '/usr/bin/npm', npm_config_user_agent: 'npm/11.0.0 node/v22 linux' },
    encoding: 'utf8',
  });
  assert.notEqual(npmRun.status, 0, 'the guard must reject npm');
  assert.match(npmRun.stderr, /pnpm/);
  const pnpmRun = spawnSync(process.execPath, ['scripts/check-pnpm.ts'], {
    cwd: ROOT,
    env: { ...process.env, npm_execpath: '/usr/bin/pnpm', npm_config_user_agent: 'pnpm/12.30.1 npm/? node/v22 linux' },
    encoding: 'utf8',
  });
  assert.equal(pnpmRun.status, 0, 'the guard must accept pnpm');
  // A stale pnpm version must be rejected against the pinned packageManager.
  const staleRun = spawnSync(process.execPath, ['scripts/check-pnpm.ts'], {
    cwd: ROOT,
    env: { ...process.env, npm_execpath: '/usr/bin/pnpm', npm_config_user_agent: 'pnpm/12.18.0 npm/? node/v22 linux' },
    encoding: 'utf8',
  });
  assert.notEqual(staleRun.status, 0, 'the guard must reject a pnpm version other than the pinned one');
  // execPath containing 'pnpm' is not proof of pnpm when the user agent says yarn.
  const yarnRun = spawnSync(process.execPath, ['scripts/check-pnpm.ts'], {
    cwd: ROOT,
    env: { ...process.env, npm_execpath: '/opt/pnpm-store/bin/yarn', npm_config_user_agent: 'yarn/4.0.0 npm/? node/v22 linux' },
    encoding: 'utf8',
  });
  assert.notEqual(yarnRun.status, 0, 'the guard must reject yarn even when its path contains pnpm');
});

test('release files: CI, license text, peer dependency pin', () => {
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /pnpm run check/);
  assert.match(ci, /pnpm\/action-setup@v6/);
  assert.match(ci, /actions\/checkout@v7/);
  assert.match(ci, /actions\/setup-node@v7/);
  assert.match(ci, /concurrency:/);
  assert.match(ci, /timeout-minutes: 25/);
  assert.match(ci, /cancel-in-progress: true/);
  assert.match(ci, /pnpm install --frozen-lockfile/);
  assert.match(ci, /cache: pnpm/);
  assert.match(ci, /22\.x/);
  assert.match(ci, /26\.x/);
  assert.equal(/20\.x/.test(ci), false, 'Node 20 cannot install the eslint 10 transitive deps (hookified/qified need >=22.18)');
  assert.match(ci, /coverage:/, 'CI runs a dedicated coverage gate job');
  assert.match(ci, /pnpm run coverage:gate/);
  const pkgCov = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkgCov.scripts['coverage:gate'] || '', /--test-coverage-lines=\d+/);
  assert.match(pkgCov.scripts['coverage:gate'] || '', /--test-coverage-branches=\d+/);
  assert.match(pkgCov.scripts['coverage:gate'] || '', /--test-coverage-functions=\d+/);
  const dep = readFileSync(join(ROOT, '.github/dependabot.yml'), 'utf8');
  assert.match(dep, /package-ecosystem: npm/);
  assert.match(dep, /package-ecosystem: github-actions/);
  const notices = readFileSync(join(ROOT, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  assert.match(notices, /Permission is hereby granted, free of charge/);
  assert.match(notices, /@deepseek-ai\/dsh-tools@0\.3\.0-rc\.4/);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-tools'], '^0.3.0-rc.4');
  assert.equal(existsSyncCompat(join(ROOT, 'src/host/define-tool.js')), false, 'vendored define-tool copy is gone');
  const toolsSource = readFileSync(join(ROOT, 'src/host/tools.ts'), 'utf8');
  assert.match(toolsSource, /import \{ defineTool \} from '@deepseek-ai\/dsh-tools'/);
});

test('StudyError does not grow an own detailCode key unless set (TS emit shape stays compatible)', async () => {
  const { StudyError } = await import('../../src/host/shared/errors.ts');
  const e = new StudyError('X', 'msg');
  assert.equal(Object.prototype.hasOwnProperty.call(e, 'detailCode'), false);
  assert.equal('detailCode' in e, false);
  e.detailCode = 'CAUSE';
  assert.equal(e.detailCode, 'CAUSE');
});

test('build-host orphan detection flags .js with no TS source and accepts an exact mapping', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync: exists } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { orphanedHostJs, buildHostSources } = await import('../../scripts/build-host.ts');
  const tmp = mkdtempSync(join(tmpdir(), 'vg-buildhost-'));
  try {
    mkdirSync(join(tmp, 'src', 'host', 'shared'), { recursive: true });
    writeFileSync(join(tmp, 'src', 'host', 'shared', 'a.js'), '');
    writeFileSync(join(tmp, 'src', 'host', 'shared', 'a.ts'), '');
    writeFileSync(join(tmp, 'src', 'host', 'ghost.js'), '');
    writeFileSync(join(tmp, 'index.js'), '');
    assert.deepEqual(orphanedHostJs(['index.js', 'src/host/shared/a.js'], tmp), ['src/host/ghost.js']);
    assert.deepEqual(orphanedHostJs(['index.js', 'src/host/shared/a.js', 'src/host/ghost.js'], tmp), []);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  // buildHostSources cleans its temp dir after a successful run
  const docs = await buildHostSources();
  assert.equal(exists(join(ROOT, '.tmp-host-build')), false);
  assert.ok(docs.length >= 61);
});
