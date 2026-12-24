import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: every test runs against a temp data root; set VIDGLEAN_HOME before importing store/knowledge.
const HOME = await mkdtemp(join(tmpdir(), 'vg-knowledge-'));
process.env['VIDGLEAN_HOME'] = HOME;
/** @type {string[]} */
const packDirs: string[] = [];
const mkPackDir = async () => {
  const d = await mkdtemp(join(tmpdir(), 'vg-pack-'));
  packDirs.push(d);
  return d;
};
after(async () => {
  await rm(HOME, { recursive: true, force: true });
  for (const d of packDirs) await rm(d, { recursive: true, force: true });
});
const kb = await import('../../src/host/library/knowledge.ts');
const store = await import('../../src/host/library/store.ts');

const VIDEO_ID = 'yt-hermetic01';
async function seed() {
  const dir = join(HOME, 'library', VIDEO_ID);
  await mkdir(dir, { recursive: true });
  const meta = {
    id: VIDEO_ID,
    platform: 'youtube',
    title: 'Hermetic test video',
    author: 'Tester',
    duration: 65,
    url: 'https://www.youtube.com/watch?v=hermetic01',
    cover: 'C:/Users/secret/cover.webp',
    files: { mp4: 'C:/Users/secret/video.mp4' },
    tags: ['alpha'],
    collections: [],
    favorite: false,
    transcriptSource: 'youtube-auto:en',
    transcriptChars: 20,
    cardCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  await writeFile(
    join(dir, 'transcript.json'),
    JSON.stringify({ source: 'youtube-auto:en', language: 'en', duration: 65, segments: [{ start: 0, end: 2, text: 'hermetic transcript secrettext' }] })
  );
  await writeFile(join(dir, 'notes.json'), JSON.stringify({ title: 'Hermetic notes', overview: 'overview', chapters: [] }));
  await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: 'summary text' }));
  await writeFile(join(dir, 'chat.json'), JSON.stringify([{ q: 'q1', a: 'a1' }]));
  await writeFile(join(dir, 'cards.json'), JSON.stringify([{ q: 'cardq', a: 'carda' }]));
  await writeFile(join(dir, 'quiz.json'), JSON.stringify([{ q: 'quizq', options: ['a', 'b'], answer: 'a', explain: 'e' }]));
  return dir;
}

test('DATA_ROOT follows VIDGLEAN_HOME in this hermetic process', () => {
  assert.equal(store.DATA_ROOT, HOME);
});

test('knowledge pack: default omits transcript/chat, projects meta, records only written files', async () => {
  await seed();
  const out = await mkPackDir();
  const r = await kb.buildKnowledgePack(null, { outDir: out });
  assert.equal(r.manifest.count, 1);
  assert.equal(r.manifest.includes.transcript, false);
  assert.equal(r.manifest.includes.chat, false);
  assert.equal(r.manifest.includes.cookies, false);
  const item = r.manifest.items[0]!;
  assert.ok(item.files.includes('meta.json'));
  assert.ok(item.files.includes('notes.md'));
  assert.ok(!item.files.includes('transcript.json'));
  assert.ok(!item.files.includes('chat.json'));
  for (const f of item.files) await readFile(join(out, 'videos', VIDEO_ID, f), 'utf8');
  const metaProj = JSON.parse(await readFile(join(out, 'videos', VIDEO_ID, 'meta.json'), 'utf8'));
  assert.equal(metaProj.files, undefined);
  assert.equal(metaProj.cover, undefined);
  const all: string[] = [];
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else all.push(p);
    }
  };
  await walk(out);
  for (const f of all) {
    const t = await readFile(f, 'utf8');
    assert.equal(t.includes('C:/Users/secret'), false, f);
    assert.equal(t.includes('secrettext'), false, f);
  }
});

test('knowledge pack: includeTranscript/includeChat opt in explicitly', async () => {
  await seed();
  const out = await mkPackDir();
  const r = await kb.buildKnowledgePack([VIDEO_ID], { outDir: out, includeTranscript: true, includeChat: true });
  assert.equal(r.manifest.includes.transcript, true);
  assert.equal(r.manifest.includes.chat, true);
  assert.ok(r.manifest.items[0]!.files.includes('transcript.json'));
  assert.ok(r.manifest.items[0]!.files.includes('chat.json'));
  const notes = await readFile(join(out, 'videos', VIDEO_ID, 'notes.md'), 'utf8');
  assert.match(notes, /secrettext/);
});

test('knowledge pack: ids filters to selected videos', async () => {
  await seed();
  const out = await mkPackDir();
  const none = await kb.buildKnowledgePack(['does-not-exist'], { outDir: out });
  assert.equal(none.manifest.count, 0);
  const one = await kb.buildKnowledgePack([VIDEO_ID], { outDir: await mkPackDir() });
  assert.equal(one.manifest.count, 1);
});

test('searchLibrary finds body text and filters by platform/tag', async () => {
  await seed();
  const hits = await kb.searchLibrary('secrettext');
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.id, VIDEO_ID);
  assert.equal((await kb.searchLibrary('secrettext', { platform: 'bilibili' })).length, 0);
  assert.equal((await kb.searchLibrary('', { tag: 'alpha' })).length, 1);
  assert.equal((await kb.searchLibrary('', { limit: 1 })).length, 1);
});
