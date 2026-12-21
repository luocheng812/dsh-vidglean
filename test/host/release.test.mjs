import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
const existsSyncCompat = existsSync;
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('no legacy name in shipped runtime files', () => {
  const files = [];
  for (const dir of ['src/host', 'src/client', 'python', 'test', 'locale', 'docs']) {
    for (const rel of readdirSync(join(ROOT, dir))) {
      const p = join(ROOT, dir, rel);
      if (statSync(p).isFile()) files.push(p);
    }
  }
  files.push(join(ROOT, 'index.js'), join(ROOT, 'client.js'), join(ROOT, 'README.md'), join(ROOT, 'package.json'), join(ROOT, 'cordis.patch.yml'));
  for (const rel of ['src/host/routes', 'test/host']) {
    for (const f of readdirSync(join(ROOT, rel))) if (statSync(join(ROOT, rel, f)).isFile()) files.push(join(ROOT, rel, f));
  }
  const hits = [];
  for (const f of files) {
    if (f === fileURLToPath(import.meta.url)) continue; // the test itself must name the forbidden pattern
    const text = readFileSync(f, 'utf8');
    if (/bili-study|bili_study|BILI_STUDY|bilibili_study|dsh-bili/i.test(text)) hits.push(f.replace(ROOT + '\\', ''));
  }
  assert.deepEqual(hits, []);
});

test('store DATA_ROOT is controlled only by VIDGLEAN_HOME and defaults to ~/.dsh/vidglean', () => {
  const script = "import('./src/host/store.js').then(s=>console.log(s.DATA_ROOT))";
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT,
    env: { ...process.env, VIDGLEAN_HOME: '', BILI_STUDY_HOME: '' },
    encoding: 'utf8',
  }).trim();
  assert.match(out, /[\\/]\.dsh[\\/]vidglean$/);
});

test('safeId rejects empty ids and videoDir never resolves to LIB_DIR', async () => {
  const store = await import('../../src/host/store.js');
  assert.throws(() => store.safeId(''));
  assert.throws(() => store.safeId(undefined));
  assert.throws(() => store.videoDir(''));
  assert.equal(store.safeId('a/b..c'), 'a_b__c');
});

test('extractId is host-anchored (spoofed YouTube URLs stay generic)', async () => {
  const yt = await import('../../src/host/youtube.js');
  assert.equal(yt.extractId('https://notyoutube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.extractId('https://example.com/?u=youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.extractId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('transcriptForPrompt respects the maxChars budget', async () => {
  const { transcriptForPrompt } = await import('../../src/host/analyze.js');
  const segs = Array.from({ length: 100 }, (_, i) => ({ start: i * 10, end: i * 10 + 9, text: '长'.repeat(500) }));
  const out = transcriptForPrompt({ segments: segs }, 1000);
  assert.ok(out.length <= 1000, 'length=' + out.length);
});

test('normalizeNotes rejects arrays and empty objects', async () => {
  const { normalizeNotes } = await import('../../src/host/analyze.js');
  assert.equal(normalizeNotes([]), null);
  assert.equal(normalizeNotes({}), null);
  assert.equal(normalizeNotes(null), null);
  assert.ok(normalizeNotes({ title: 'T', overview: 'O', chapters: [{ start: 1, title: 'c', points: [] }] }));
});

test('package metadata is release-ready for 0.1.1', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.1.1');
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4');
  assert.equal(pkg.engines.node, '>=20.11');
  assert.ok(!pkg.files.includes('docs/DETAIL.md'));
  assert.ok(pkg.files.includes('docs/ARCHITECTURE.md'));
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, 'no runtime npm dependencies');
  assert.ok(pkg.devDependencies.bumpp, 'bumpp is the version-management tool');
  assert.equal(pkg.scripts.release, 'bumpp');
  assert.ok(readFileSync(join(ROOT, 'bump.config.mjs'), 'utf8').includes('v%s'));
  assert.equal(/tag:\s*'[^']*\{version\}/.test(readFileSync(join(ROOT, 'bump.config.mjs'), 'utf8')), false, 'bumpp 10 uses %s, not {version}');
  assert.ok(readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8').includes('0.1.1'));
  assert.ok(readFileSync(join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8').includes('src/host/abort.js'));
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /windows-latest/, 'CI must run on Windows too');
  assert.match(readFileSync(join(ROOT, 'package.json'), 'utf8'), /eslint \. --max-warnings=0/);
});

test('locales omit meta.detail and describe data flows', () => {
  for (const locale of ['en', 'zh']) {
    const meta = JSON.parse(readFileSync(join(ROOT, 'locale', locale + '.json'), 'utf8')).meta;
    assert.ok(meta.title && meta.description);
    assert.equal('detail' in meta, false, locale + ' must fall back to README');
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
  assert.equal(/FB7299|bilibili/i.test(svg), false, 'no Bilibili brand tile');
  assert.equal(Buffer.byteLength(svg) <= 256 * 1024, true);
});

test('release files: CI, license text, peer dependency pin', () => {
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /npm run check/);
  assert.match(ci, /20\.x/);
  const notices = readFileSync(join(ROOT, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  assert.match(notices, /Permission is hereby granted, free of charge/);
  assert.match(notices, /@deepseek-ai\/dsh-tools@0\.3\.0-rc\.4/);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-tools'], '^0.3.0-rc.4');
  assert.equal(existsSyncCompat(join(ROOT, 'src/host/define-tool.js')), false, 'vendored define-tool copy is gone');
  const toolsSource = readFileSync(join(ROOT, 'src/host/tools.js'), 'utf8');
  assert.match(toolsSource, /import \{ defineTool \} from '@deepseek-ai\/dsh-tools'/);
});
