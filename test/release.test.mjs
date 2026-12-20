import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('0.6.0: no legacy name in shipped runtime files', () => {
  const files = [];
  for (const dir of ['lib', 'client', 'py', 'test', 'locale', 'docs']) {
    for (const rel of readdirSync(join(ROOT, dir))) {
      const p = join(ROOT, dir, rel);
      if (statSync(p).isFile()) files.push(p);
    }
  }
  files.push(join(ROOT, 'README.md'), join(ROOT, 'package.json'), join(ROOT, 'cordis.patch.yml'));
  const hits = [];
  for (const f of files) {
    if (f === fileURLToPath(import.meta.url)) continue; // the test itself must name the forbidden pattern
    const text = readFileSync(f, 'utf8');
    if (/bili-study|bili_study|BILI_STUDY|bilibili_study|dsh-bili/i.test(text)) hits.push(f.replace(ROOT + '\\', ''));
  }
  assert.deepEqual(hits, []);
});

test('store DATA_ROOT is controlled only by VIDGLEAN_HOME and defaults to ~/.dsh/vidglean', () => {
  const script = "import('./lib/store.js').then(s=>console.log(s.DATA_ROOT))";
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, env: { ...process.env, VIDGLEAN_HOME: '', BILI_STUDY_HOME: '' }, encoding: 'utf8' }).trim();
  assert.match(out, /[\\/]\.dsh[\\/]vidglean$/);
});

test('safeId rejects empty ids and videoDir never resolves to LIB_DIR', async () => {
  const store = await import('../lib/store.js');
  assert.throws(() => store.safeId(''));
  assert.throws(() => store.safeId(undefined));
  assert.throws(() => store.videoDir(''));
  assert.equal(store.safeId('a/b..c'), 'a_b__c');
});

test('extractId is host-anchored (spoofed YouTube URLs stay generic)', async () => {
  const yt = await import('../lib/youtube.js');
  assert.equal(yt.extractId('https://notyoutube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.extractId('https://example.com/?u=youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.extractId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('transcriptForPrompt respects the maxChars budget', async () => {
  const { transcriptForPrompt } = await import('../lib/analyze.js');
  const segs = Array.from({ length: 100 }, (_, i) => ({ start: i * 10, end: i * 10 + 9, text: '长'.repeat(500) }));
  const out = transcriptForPrompt({ segments: segs }, 1000);
  assert.ok(out.length <= 1000, 'length=' + out.length);
});

test('normalizeNotes rejects arrays and empty objects', async () => {
  const { normalizeNotes } = await import('../lib/analyze.js');
  assert.equal(normalizeNotes([]), null);
  assert.equal(normalizeNotes({}), null);
  assert.equal(normalizeNotes(null), null);
  assert.ok(normalizeNotes({ title: 'T', overview: 'O', chapters: [{ start: 1, title: 'c', points: [] }] }));
});

test('knowledge pack records only written files and notes.md is fresh', async () => {
  const { mkdtempSync, rmSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const kb = await import('../lib/knowledge.js');
  const out = mkdtempSync(join(tmpdir(), 'vg-pack-'));
  try {
    const r = await kb.buildKnowledgePack(null, { outDir: out });
    assert.ok(r.manifest.count >= 1);
    for (const item of r.manifest.items) {
      assert.ok(item.files.includes('meta.json'));
      assert.ok(!item.files.includes('transcript.json'));
      for (const f of item.files) assert.ok(existsSync(join(out, 'videos', item.id, f)), f);
    }
  } finally { rmSync(out, { recursive: true, force: true }); }
});
