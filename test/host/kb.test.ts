// Knowledge-base loop: review state, collections search filter and knowledge-pack import.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

// Hermetic: set VIDGLEAN_HOME before importing any host module (store.js reads it at load).
const HOME = await mkdtemp(join(tmpdir(), 'vg-kb-'));
process.env['VIDGLEAN_HOME'] = HOME;
type JsonObject = Record<string, unknown>;

const kb = await import('../../src/host/library/knowledge.ts');
const store = await import('../../src/host/library/store.ts');

/** Every pack dir handed out by mkPack(); removed with HOME in the file-level after hook. */
const packDirs: string[] = [];
const mkPack = async () => {
  const d = await mkdtemp(join(tmpdir(), 'vg-kb-pack-'));
  packDirs.push(d);
  return d;
};
after(async () => {
  for (const d of packDirs) await rm(d, { recursive: true, force: true });
  await rm(HOME, { recursive: true, force: true });
});
const readJson = async (file: string): Promise<JsonObject> => JSON.parse(await readFile(file, 'utf8')) as JsonObject;
const fileExists = async (file: string) => {
  try {
    await readFile(file);
    return true;
  } catch {
    return false;
  }
};

interface WritePackOpts {
  meta?: Record<string, unknown>;
  item?: Record<string, unknown>;
  manifest?: Record<string, unknown>;
}

/** Write a valid knowledge pack directory with one video id and optional file overrides. */
async function writePack(ids: string[] = ['vid-a'], opts: WritePackOpts = {}) {
  const dir = await mkPack();
  const items: Array<{ id: string; title: string } & Record<string, unknown>> = [];
  for (const id of ids) {
    const sub = join(dir, 'videos', id);
    await mkdir(sub, { recursive: true });
    const title = `Pack ${id}`;
    const meta = {
      id,
      platform: 'youtube',
      title,
      author: 'Packer',
      duration: 90,
      url: `https://example.com/watch?v=${id}`,
      cover: 'C:/secret/local.webp',
      files: { mp4: 'C:/secret/v.mp4' },
      tags: ['imported'],
      collections: ['主题甲'],
      favorite: false,
      studiedAt: null,
      transcriptSource: 'youtube-auto:en',
      transcriptChars: 12,
      summary: { chars: 1 },
      notes: { title: 'N', chapters: 1 },
      cardCount: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      ...(opts.meta || {}),
    };
    await writeFile(join(sub, 'meta.json'), JSON.stringify(meta, null, 2));
    await writeFile(join(sub, 'summary.md'), `# ${title}\n\n总结正文第一条\n第二条关键词 zebraimport\n`, 'utf8');
    await writeFile(
      join(sub, 'notes.json'),
      JSON.stringify({
        title: `笔记 ${id}`,
        overview: 'overview',
        chapters: [{ start: 0, title: '第一章', summary: '', points: [{ title: '要点', detail: '', evidence: [] }] }],
        concepts: [],
        formulas: [],
        tips: [],
        takeaways: [],
      })
    );
    await writeFile(join(sub, 'cards.json'), JSON.stringify([{ q: '问题?', a: '答案', t: 3, tag: '' }]));
    await writeFile(join(sub, 'quiz.json'), JSON.stringify([{ q: '题目?', options: ['A. x', 'B. y'], answer: 'A', explain: '解析', t: 4 }]));
    items.push({ id, title, ...(opts.item || {}) });
  }
  const manifest = {
    schema: 'dsh-vidglean/knowledge-pack@1',
    generator: 'dsh-vidglean',
    kind: 'knowledge-pack',
    count: items.length,
    includes: { transcript: false, chat: false, media: false, cookies: false },
    items,
    ...(opts.manifest || {}),
  };
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return dir;
}

async function cleanLibrary() {
  await rm(store.LIB_DIR, { recursive: true, force: true });
  kb.clearSearchCache();
}

/* ------------------------------ review state ------------------------------ */

test('summaryOf / normalizeReview default legacy meta to new / 0 / null', () => {
  const s = store.summaryOf({ id: 'legacy', title: 'Old', tags: [], collections: [] });
  assert.equal(s.state, 'new');
  assert.equal(s.reviewCount, 0);
  assert.equal(s.lastReviewedAt, null);
  assert.deepEqual(store.normalizeReview(undefined), { state: 'new', count: 0, lastReviewedAt: null, ease: 2.5, intervalDays: 0, reps: 0, dueAt: null, lapses: 0 });
  // Garbage values are normalized, never trusted.
  assert.deepEqual(store.normalizeReview({ state: 'bogus', count: -3, lastReviewedAt: 42 }), {
    state: 'new',
    count: 0,
    lastReviewedAt: null,
    ease: 2.5,
    intervalDays: 0,
    reps: 0,
    dueAt: null,
    lapses: 0,
  });
  assert.deepEqual(store.normalizeReview({ state: 'mastered', count: '2', lastReviewedAt: '2026-02-02T00:00:00.000Z' }), {
    state: 'mastered',
    count: 2,
    lastReviewedAt: '2026-02-02T00:00:00.000Z',
    ease: 2.5,
    intervalDays: 0,
    reps: 0,
    dueAt: null,
    lapses: 0,
  });
  assert.deepEqual(store.REVIEW_STATES, ['new', 'learning', 'reviewed', 'mastered']);
});

test('setReview writes meta.review, increments count per accepted call and stamps lastReviewedAt', async () => {
  await cleanLibrary();
  const id = 'rev-1';
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: 'R', tags: ['keep'], createdAt: '2026-01-01T00:00:00.000Z' }));
  const before = Date.now();
  const r1 = (await store.setReview(id, 'learning'))!;
  assert.equal(r1.id, id);
  assert.equal(r1.state, 'learning');
  assert.equal(r1.count, 1);
  assert.ok(r1.lastReviewedAt && Date.parse(r1.lastReviewedAt) >= before - 5, 'lastReviewedAt is an ISO timestamp');
  {
    const rv = await store.normalizeReview((await store.getVideo(id))!.meta.review);
    assert.deepEqual(
      { ...rv, dueAt: undefined },
      { state: 'learning', count: 1, lastReviewedAt: r1.lastReviewedAt, ease: 2.5, intervalDays: 1, reps: 0, dueAt: undefined, lapses: 0 }
    );
    assert.ok(rv.dueAt && Date.parse(rv.dueAt) > Date.parse(r1.lastReviewedAt), 'legacy state review schedules a due date');
  }
  // Same state again still counts as another review interaction.
  const r2 = (await store.setReview(id, 'learning'))!;
  assert.equal(r2.count, 2);
  const r3 = (await store.setReview(id, 'mastered'))!;
  assert.equal(r3.state, 'mastered');
  assert.equal(r3.count, 3);
  // Tags and other meta survive.
  const data = await store.getVideo(id);
  assert.deepEqual(data!.meta.tags, ['keep']);
  // Invalid state rejects and does not touch the stored record.
  await assert.rejects(store.setReview(id, 'bogus'), /无效的复习状态/);
  await assert.rejects(store.setReview(id, ''), /无效的复习状态/);
  assert.equal((await store.getVideo(id))!.meta.review!.count, 3);
  // Unknown id returns null.
  assert.equal(await store.setReview('no-such-id', 'reviewed'), null);
  // listVideos exposes the review fields.
  const s = (await store.listVideos()).find((v) => v.id === id);
  assert.equal(s!.state, 'mastered');
  assert.equal(s!.reviewCount, 3);
  assert.equal(s!.lastReviewedAt, r3.lastReviewedAt);
});

/* ------------------------------ pack import ------------------------------ */

test('importKnowledgePack imports a valid pack: summary.md -> summary.json, strips files/local cover/transcript claims', async () => {
  await cleanLibrary();
  const dir = await writePack(['vid-a', 'vid-b']);
  const r = await kb.importKnowledgePack(dir);
  assert.equal(r.total, 2);
  assert.deepEqual(r.imported, ['vid-a', 'vid-b']);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.errors, []);
  assert.equal(r.dir, dir);
  const a = await store.loadVideo('vid-a');
  assert.equal(a!.meta.id, 'vid-a');
  assert.equal(a!.meta.files, undefined, 'files is stripped from imported meta');
  assert.equal(a!.meta.cover, undefined, 'local cover path is dropped');
  assert.equal(a!.meta.transcriptSource, null, 'pack without transcript does not claim local transcript');
  assert.equal(a!.meta.transcriptChars, 0);
  assert.equal(a!.meta.cardCount, 1);
  assert.deepEqual(a!.meta.tags, ['imported']);
  assert.deepEqual(a!.meta.collections, ['主题甲']);
  assert.equal(a!.summary!.text, '总结正文第一条\n第二条关键词 zebraimport');
  assert.equal(a!.summary!.text.includes('# Pack'), false, 'export heading is stripped from summary text');
  assert.equal(a!.notes!.title, '笔记 vid-a');
  assert.equal(a!.cards.length, 1);
  assert.equal(a!.quiz.length, 1);
  assert.equal(await fileExists(join(store.videoDir('vid-a'), 'transcript.json')), false, 'transcript is never imported');
  assert.equal(await fileExists(join(store.videoDir('vid-a'), 'chat.json')), false, 'chat is optional and absent in this pack');
  assert.equal((await store.listVideos()).length, 2);
  // Remote covers survive.
  const dir2 = await writePack(['vid-c'], { meta: { cover: 'https://i.example/cover.jpg' } });
  await kb.importKnowledgePack(dir2);
  assert.equal((await store.getVideo('vid-c'))!.meta.cover, 'https://i.example/cover.jpg');
});

test("importKnowledgePack resets a new import's status to new while overwrite keeps the local status", async () => {
  await cleanLibrary();
  const dir = await writePack(['vid-status'], { meta: { status: 'transcribed' } });
  const r = await kb.importKnowledgePack(dir);
  assert.deepEqual(r.imported, ['vid-status']);
  const fresh = (await store.getVideo('vid-status'))!.meta;
  assert.equal(fresh.status, 'new', 'a source status (transcribed) must not survive import without a transcript');
  assert.equal(fresh.transcriptSource, null);
  // Overwrite: local status and transcript pointers are kept even when the pack claims another status.
  await store.patchMeta('vid-status', { status: 'transcribed', transcriptSource: 'bilibili-sub:zh', transcriptChars: 33 });
  const dir2 = await writePack(['vid-status'], { meta: { status: 'new', transcriptSource: 'youtube-auto:en', transcriptChars: 12 } });
  const r2 = await kb.importKnowledgePack(dir2, { overwrite: true });
  assert.deepEqual(r2.imported, ['vid-status']);
  const kept = (await store.getVideo('vid-status'))!.meta;
  assert.equal(kept.status, 'transcribed', 'local processing status survives an overwrite');
  assert.equal(kept.transcriptSource, 'bilibili-sub:zh');
  assert.equal(kept.transcriptChars, 33);
  // A legacy local meta without a status field but with a local transcript infers transcribed.
  await writeFile(join(store.videoDir('vid-status'), 'meta.json'), JSON.stringify({ id: 'vid-status', title: 'Legacy', transcriptSource: 'bilibili-sub:zh', transcriptChars: 5 }));
  await kb.importKnowledgePack(dir2, { overwrite: true });
  assert.equal((await store.getVideo('vid-status'))!.meta.status, 'transcribed', 'legacy local transcript implies transcribed');
});

test('importKnowledgePack reports busy videos via isBusy in errors (not skipped) and leaves no directory', async () => {
  await cleanLibrary();
  const dir = await writePack(['busy-a', 'free-a']);
  const seenLocks: Array<{ id: string; dir: boolean; lock: boolean }> = [];
  const r = await kb.importKnowledgePack(dir, {
    isBusy: (id: string) => {
      // The callback runs while the per-video lock is held: a fresh video directory must exist and carry .meta.lock.
      seenLocks.push({ id, dir: existsSync(store.videoDir(id)), lock: existsSync(join(store.videoDir(id), store.META_LOCK_FILE)) });
      return id === 'busy-a';
    },
  });
  assert.deepEqual(r.imported, ['free-a']);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0]!.id, 'busy-a');
  assert.match(r.errors[0]!.message, /任务正在运行/);
  assert.equal(existsSync(store.videoDir('busy-a')), false, 'a busy fresh video directory is cleaned up');
  assert.equal(existsSync(join(store.videoDir('free-a'), 'meta.json')), true);
  assert.equal(existsSync(join(store.videoDir('free-a'), store.META_LOCK_FILE)), false, 'no lock file left behind');
  const busySeen = seenLocks.find((x) => x.id === 'busy-a');
  assert.ok(busySeen, 'isBusy was consulted for the busy id');
  assert.equal(busySeen.lock, true, 'a brand-new video is locked (directory created before withMetaLock)');
  // Busy check happens before reading/writing local meta: a pre-existing local meta stays untouched.
  await mkdir(store.videoDir('busy-b'), { recursive: true });
  await writeFile(join(store.videoDir('busy-b'), 'meta.json'), JSON.stringify({ id: 'busy-b', title: 'Local B', tags: ['keep'] }));
  const dir2 = await writePack(['busy-b'], { meta: { title: 'Pack B' } });
  const r2 = await kb.importKnowledgePack(dir2, { overwrite: true, isBusy: (id: string) => id === 'busy-b' });
  assert.equal(r2.errors[0]!.id, 'busy-b');
  assert.equal((await store.getVideo('busy-b'))!.meta.title, 'Local B', 'busy overwrite does not touch local meta');
});

test('importKnowledgePack waits on the cross-process meta lock (overwrite) and times out without partial writes', async () => {
  await cleanLibrary();
  const id = 'lock-ow';
  const localDir = store.videoDir(id);
  await mkdir(localDir, { recursive: true });
  await writeFile(join(localDir, 'meta.json'), JSON.stringify({ id, title: 'Old', status: 'transcribed' }));
  await writeFile(join(localDir, 'summary.json'), JSON.stringify({ text: 'old summary' }));
  const dir = await writePack([id], { meta: { title: 'Pack New' } });
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    child.once('spawn', () => resolve(undefined));
    child.once('error', reject);
  });
  const lock = join(localDir, store.META_LOCK_FILE);
  const prevWait = process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
  const prevRetry = process.env['VIDGLEAN_META_LOCK_RETRY_MS'];
  process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = '150';
  process.env['VIDGLEAN_META_LOCK_RETRY_MS'] = '15';
  try {
    await writeFile(lock, JSON.stringify({ pid: child.pid, ts: Date.now(), token: 'other-process' }), 'utf8');
    const blocked = await kb.importKnowledgePack(dir, { overwrite: true });
    assert.deepEqual(blocked.imported, []);
    assert.equal(blocked.errors[0]!.id, id);
    assert.match(blocked.errors[0]!.message, /锁等待超时|稍后重试/);
    assert.equal((await store.getVideo(id))!.meta.title, 'Old', 'no meta write while another process holds the lock');
    assert.equal((await store.getVideo(id))!.summary!.text, 'old summary', 'no artifact write while locked');
    assert.equal(existsSync(lock), true, 'the holder’s lock file is left for it to release');
    await rm(lock, { force: true });
    const ok = await kb.importKnowledgePack(dir, { overwrite: true });
    assert.deepEqual(ok.imported, [id]);
    assert.equal((await store.getVideo(id))!.meta.title, 'Pack New');
    assert.equal(existsSync(lock), false, 'lock released and removed after the import');
  } finally {
    if (prevWait === undefined) delete process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
    else process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = prevWait;
    if (prevRetry === undefined) delete process.env['VIDGLEAN_META_LOCK_RETRY_MS'];
    else process.env['VIDGLEAN_META_LOCK_RETRY_MS'] = prevRetry;
    child.kill();
    await rm(lock, { force: true }).catch(() => {});
  }
});
test('importKnowledgePack skips existing videos by default and reports them', async () => {
  await cleanLibrary();
  const dir = await writePack(['vid-skip']);
  await mkdir(store.videoDir('vid-skip'), { recursive: true });
  await writeFile(join(store.videoDir('vid-skip'), 'meta.json'), JSON.stringify({ id: 'vid-skip', title: 'Local', tags: ['local'], favorite: true }));
  await writeFile(join(store.videoDir('vid-skip'), 'summary.json'), JSON.stringify({ text: 'local summary' }));
  const r = await kb.importKnowledgePack(dir);
  assert.deepEqual(r.imported, []);
  assert.deepEqual(r.skipped, ['vid-skip']);
  assert.deepEqual(r.errors, []);
  const local = await store.getVideo('vid-skip');
  assert.equal(local!.meta.title, 'Local');
  assert.equal(local!.summary!.text, 'local summary');
});

test('importKnowledgePack merge mode merges artifacts by content, keeps local conflicts, and is idempotent', async () => {
  await cleanLibrary();
  const id = 'vid-merge';
  const dir = await writePack([id]);
  // Local artifacts: one chapter/card/quiz/chat and a local summary.
  await mkdir(store.videoDir(id), { recursive: true });
  await writeFile(join(store.videoDir(id), 'meta.json'), JSON.stringify({ id, title: 'Local', cardCount: 1, tags: ['local'], summary: { chars: 5 } }));
  await writeFile(
    join(store.videoDir(id), 'notes.json'),
    JSON.stringify({
      title: 'local notes',
      overview: 'local overview',
      chapters: [{ start: 0, title: '第一章', summary: 'local', points: [] }],
      concepts: [{ term: '术语A', meaning: 'local', t: 1 }],
      formulas: [],
      tips: [],
      takeaways: [],
    })
  );
  await writeFile(join(store.videoDir(id), 'cards.json'), JSON.stringify([{ q: '问题?', a: '答案', t: 3, tag: '' }]));
  await writeFile(join(store.videoDir(id), 'quiz.json'), JSON.stringify([{ q: '题目?', options: ['A. x'], answer: 'A', explain: '本地解析', t: 4 }]));
  await writeFile(join(store.videoDir(id), 'chat.json'), JSON.stringify([{ q: '本地问', a: '本地答', citations: [], at: '2026-01-01T00:00:00.000Z' }]));
  await writeFile(join(store.videoDir(id), 'summary.json'), JSON.stringify({ text: '本地总结' }));
  // Pack artifacts: same card/quiz plus a new card/quiz/chat and a new chapter/concept.
  await writeFile(
    join(dir, 'videos', id, 'cards.json'),
    JSON.stringify([
      { q: '问题?', a: '答案', t: 3, tag: '' },
      { q: '新问题?', a: '新答案', t: 6, tag: '' },
    ])
  );
  await writeFile(
    join(dir, 'videos', id, 'quiz.json'),
    JSON.stringify([
      { q: '题目?', options: ['A. x'], answer: 'A', explain: '包内解析', t: 4 },
      { q: '新题目?', options: ['A. y'], answer: 'A', explain: '新解析', t: 7 },
    ])
  );
  await writeFile(join(dir, 'videos', id, 'chat.json'), JSON.stringify([{ q: '包内问', a: '包内答', citations: [], at: '2026-02-01T00:00:00.000Z' }]));
  await writeFile(
    join(dir, 'videos', id, 'notes.json'),
    JSON.stringify({
      title: 'pack notes',
      overview: 'pack overview',
      chapters: [
        { start: 0, title: '第一章', summary: 'pack', points: [] },
        { start: 10, title: '第二章', summary: 'new', points: [] },
      ],
      concepts: [{ term: '术语B', meaning: 'pack', t: 2 }],
      formulas: [],
      tips: [],
      takeaways: [],
    })
  );
  const r = await kb.importKnowledgePack(dir, { mode: 'merge' });
  assert.deepEqual(r.imported, [id]);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.merged, [id]);
  const summaryConflict = r.conflicts.find((c) => c.id === id && c.field === 'summary');
  assert.ok(summaryConflict, 'local summary conflict recorded');
  assert.equal(summaryConflict!.local, '本地总结', 'conflict names the kept local value');
  assert.match(summaryConflict!.incoming ?? '', /总结正文第一条/, 'conflict names the discarded incoming value');
  const quizConflict = r.conflicts.find((c) => c.field === 'quiz');
  assert.ok(quizConflict, 'local quiz conflict recorded');
  assert.match(quizConflict!.local ?? '', /本地解析/, 'quiz conflict previews the local item');
  assert.match(quizConflict!.incoming ?? '', /包内解析/, 'quiz conflict previews the incoming item');
  const overviewConflict = r.conflicts.find((c) => c.id === id && c.field === 'notes.overview');
  assert.ok(overviewConflict, 'notes.overview conflict recorded with its own field');
  assert.equal(overviewConflict!.local, 'local overview');
  assert.equal(overviewConflict!.incoming, 'pack overview');
  assert.equal(
    r.conflicts.some((c) => c.field === 'notes.entries'),
    false,
    'entry conflicts now name the concrete notes list instead of one opaque notes.entries row'
  );
  const v = await store.getVideo(id);
  assert.equal(v!.meta.title, `Pack ${id}`, 'pack meta fields still apply');
  assert.equal(v!.summary!.text, '本地总结', 'merge keeps the local summary on conflict');
  assert.equal(v!.notes!.chapters.length, 2, 'new chapter was merged in');
  assert.equal(v!.notes!.concepts.length, 2, 'new concept was merged in');
  assert.equal(v!.cards.length, 2, 'local card kept and pack card added');
  assert.equal((await store.readQuiz(id)).length, 2, 'local quiz kept and pack quiz added');
  assert.equal((await store.readChat(id)).length, 2, 'chat entries are merged, not replaced');
  assert.equal(v!.meta.cardCount, 2);
  // Running the same merge twice must not duplicate anything.
  const r2 = await kb.importKnowledgePack(dir, { mode: 'merge' });
  assert.deepEqual(r2.merged, [id]);
  const v2 = await store.getVideo(id);
  assert.equal(v2!.notes!.chapters.length, 2);
  assert.equal(v2!.cards.length, 2);
  assert.equal((await store.readQuiz(id)).length, 2);
  assert.equal((await store.readChat(id)).length, 2);
  // Explicit mode takes precedence over the legacy overwrite flag.
  const r3 = await kb.importKnowledgePack(dir, { overwrite: true, mode: 'skip' });
  assert.deepEqual(r3.skipped, [id]);
  assert.deepEqual(r3.imported, []);
});

test('importKnowledgePack merge mode keeps local notes when the pack has no notes.json, and leaves local artifacts intact on item errors', async () => {
  await cleanLibrary();
  const id = 'vid-merge-notes';
  const dir = await writePack([id]);
  await mkdir(store.videoDir(id), { recursive: true });
  await writeFile(join(store.videoDir(id), 'meta.json'), JSON.stringify({ id, title: 'Local', cardCount: 1 }));
  await writeFile(
    join(store.videoDir(id), 'notes.json'),
    JSON.stringify({
      title: 'local notes',
      overview: 'local overview',
      chapters: [{ start: 0, title: '第一章', summary: 'local', points: [] }],
      concepts: [],
      formulas: [],
      tips: [],
      takeaways: [],
    })
  );
  await writeFile(join(store.videoDir(id), 'cards.json'), JSON.stringify([{ q: '问题?', a: '答案', t: 3, tag: '' }]));
  await writeFile(join(store.videoDir(id), 'quiz.json'), JSON.stringify([{ q: '题目?', options: ['A. x'], answer: 'A', explain: '本地解析', t: 4 }]));
  // The pack has no notes.json but does overlap the quiz (conflict) and has a new quiz.
  await rm(join(dir, 'videos', id, 'notes.json'));
  await writeFile(
    join(dir, 'videos', id, 'quiz.json'),
    JSON.stringify([
      { q: '题目?', options: ['A. x'], answer: 'A', explain: '包内解析', t: 4 },
      { q: '新题?', options: ['B. y'], answer: 'B', explain: '新解析', t: 5 },
    ])
  );
  const r = await kb.importKnowledgePack(dir, { mode: 'merge' });
  assert.deepEqual(r.imported, [id]);
  const v = await store.getVideo(id);
  assert.equal(v!.notes!.title, 'local notes', 'local notes survive when the pack carries none');
  assert.equal(v!.notes!.chapters.length, 1);
  assert.equal((await store.readQuiz(id)).length, 2, 'pack quiz entries were merged in');
});

test('importKnowledgePack mode=replace matches the legacy overwrite path', async () => {
  await cleanLibrary();
  const id = 'vid-replace';
  const dir = await writePack([id]);
  await mkdir(store.videoDir(id), { recursive: true });
  await writeFile(join(store.videoDir(id), 'meta.json'), JSON.stringify({ id, title: 'Local', cardCount: 3, tags: ['local'] }));
  await writeFile(join(store.videoDir(id), 'cards.json'), JSON.stringify([{ q: 'local?', a: 'x', t: 0, tag: '' }]));
  const r = await kb.importKnowledgePack(dir, { mode: 'replace' });
  assert.deepEqual(r.imported, [id]);
  assert.deepEqual(r.merged, []);
  const v = await store.getVideo(id);
  assert.equal(v!.meta.title, `Pack ${id}`);
  assert.equal(v!.cards.length, 1);
  assert.equal(v!.cards[0]!.q, '问题?', 'replace takes the pack card, not a merge');
});

test('importKnowledgePack overwrite replaces knowledge while preserving tags/collections/favorite/studiedAt/review and local media', async () => {
  await cleanLibrary();
  const id = 'vid-ow';
  const localDir = store.videoDir(id);
  await mkdir(localDir, { recursive: true });
  const review = { state: 'reviewed', count: 4, lastReviewedAt: '2026-03-03T00:00:00.000Z' };
  await writeFile(
    join(localDir, 'meta.json'),
    JSON.stringify({
      id,
      title: 'Old local',
      tags: ['local-tag'],
      collections: ['本地合辑'],
      favorite: true,
      studiedAt: '2026-02-01T00:00:00.000Z',
      review,
      files: { mp4: 'C:/local/v.mp4' },
      transcriptSource: 'bilibili-sub:zh',
      transcriptChars: 77,
      cardCount: 9,
    })
  );
  await writeFile(join(localDir, 'summary.json'), JSON.stringify({ text: 'old summary' }));
  await writeFile(join(localDir, 'transcript.json'), JSON.stringify({ segments: [{ start: 0, text: 'keep me' }] }));
  await writeFile(join(localDir, 'quiz.json'), JSON.stringify([{ q: 'old', options: [], answer: 'a', explain: '' }]));
  const dir = await writePack([id], {
    meta: { tags: ['pack-tag'], collections: ['Pack 主题'], favorite: false, studiedAt: '2020-01-01T00:00:00.000Z', review: { state: 'new', count: 0, lastReviewedAt: null } },
  });
  const r = await kb.importKnowledgePack(dir, { overwrite: true });
  assert.deepEqual(r.imported, [id]);
  assert.deepEqual(r.skipped, []);
  const got = await store.loadVideo(id);
  assert.equal(got!.meta.title, `Pack ${id}`, 'title comes from the pack');
  assert.deepEqual(got!.meta.tags!.sort(), ['local-tag', 'pack-tag'], 'tags merged');
  assert.deepEqual(got!.meta.collections!.sort(), ['Pack 主题', '本地合辑'].sort(), 'collections merged');
  assert.equal(got!.meta.favorite, true, 'local favorite kept');
  assert.equal(got!.meta.studiedAt, '2026-02-01T00:00:00.000Z', 'local studiedAt kept');
  assert.equal(got!.meta.review!.state, review.state, 'local review state kept');
  assert.equal(got!.meta.review!.count, review.count);
  assert.equal(got!.meta.review!.lastReviewedAt, review.lastReviewedAt);
  assert.deepEqual(got!.meta.files, { mp4: 'C:/local/v.mp4' }, 'local media pointers kept');
  assert.equal(got!.meta.transcriptSource, 'bilibili-sub:zh', 'local transcript claims kept');
  assert.equal(got!.meta.transcriptChars, 77);
  assert.equal(got!.meta.cardCount, 1, 'cardCount follows the pack');
  assert.equal(got!.summary!.text!.includes('总结正文第一条'), true, 'summary replaced by pack');
  assert.equal(got!.quiz.length, 1);
  assert.equal(got!.quiz[0]!.q, '题目?', 'quiz replaced by pack');
  // Local transcript file is untouched by an overwrite.
  const transcript = (await readJson(join(localDir, 'transcript.json'))) as { segments: Array<{ text: string }> };
  assert.equal(transcript.segments[0]!.text, 'keep me');
});

test('importKnowledgePack tolerates missing optional files, chat import and erroring items without aborting the batch', async () => {
  await cleanLibrary();
  const dir = await mkPack();
  await mkdir(join(dir, 'videos', 'good-empty'), { recursive: true });
  await writeFile(join(dir, 'videos', 'good-empty', 'meta.json'), JSON.stringify({ id: 'good-empty', title: 'Only meta' }));
  await writeFile(join(dir, 'videos', 'good-empty', 'chat.json'), JSON.stringify([{ q: '问', a: '答' }]));
  await mkdir(join(dir, 'videos', 'missing-meta'), { recursive: true });
  await mkdir(join(dir, 'videos', 'bad-id'), { recursive: true });
  await writeFile(join(dir, 'videos', 'bad-id', 'meta.json'), JSON.stringify({ id: 'something-else' }));
  await mkdir(join(dir, 'videos', 'bad-cards'), { recursive: true });
  await writeFile(join(dir, 'videos', 'bad-cards', 'meta.json'), JSON.stringify({ id: 'bad-cards', title: 'Bad cards' }));
  await writeFile(join(dir, 'videos', 'bad-cards', 'cards.json'), JSON.stringify([{ q: 'no answer' }]));
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: [{ id: 'good-empty' }, { id: 'missing-meta' }, { id: 'bad-id' }, { id: 'bad-cards' }] })
  );
  const r = await kb.importKnowledgePack(dir);
  assert.equal(r.total, 4);
  assert.deepEqual(r.imported, ['good-empty']);
  assert.equal(r.errors.length, 3);
  assert.deepEqual(
    r.errors.map((e) => e.id),
    ['missing-meta', 'bad-id', 'bad-cards']
  );
  assert.match(r.errors[0]!.message, /meta\.json/);
  assert.match(r.errors[1]!.message, /id/);
  assert.match(r.errors[2]!.message, /cards\.json/);
  const got = await store.getVideo('good-empty');
  assert.equal(got!.meta.title, 'Only meta');
  assert.equal(got!.notes, null);
  assert.deepEqual(got!.cards, []);
  assert.equal(got!.meta.review!.state, 'new');
  const chat = JSON.parse(await readFile(join(store.videoDir('good-empty'), 'chat.json'), 'utf8'));
  assert.equal(chat[0].q, '问');
  // Failed items leave no video directory behind.
  assert.equal(await fileExists(store.videoDir('bad-cards')), false);
  assert.equal(await fileExists(store.videoDir('bad-id')), false);
});

test('importKnowledgePack rejects bad manifest/schema and missing dir', async () => {
  await cleanLibrary();
  const dir = await writePack(['vid-x']);
  const badSchema = join(dir, 'manifest.json');
  await writeFile(badSchema, JSON.stringify({ schema: 'other/schema@9', items: [{ id: 'vid-x' }] }));
  await assert.rejects(kb.importKnowledgePack(dir), /schema/);
  await writeFile(badSchema, '{not json');
  await assert.rejects(kb.importKnowledgePack(dir), /manifest\.json/);
  await writeFile(badSchema, JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: 'nope' }));
  await assert.rejects(kb.importKnowledgePack(dir), /items/);
  await assert.rejects(kb.importKnowledgePack(join(dir, 'does-not-exist')), /manifest\.json/);
  await assert.rejects(kb.importKnowledgePack(''), /缺少知识包目录/);
  // Nothing was imported by the rejected manifests.
  assert.equal((await store.listVideos()).length, 0);
});

test('importKnowledgePack rejects path traversal ids (../, separators, absolute, unsafe chars) with no writes', async () => {
  await cleanLibrary();
  const dir = await mkPack();
  await mkdir(join(dir, 'videos'), { recursive: true });
  const outside = join(dir, 'outside-victim');
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, 'meta.json'), JSON.stringify({ id: 'outside-victim', title: 'VICTIM' }));
  const ids = ['../outside-victim', '..\\outside-victim', 'a/b', 'a\\b', '/etc/passwd', 'C:\\Windows', '.', '..', '', 'bad id', 'ok-1..x'];
  await writeFile(join(dir, 'manifest.json'), JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: ids.map((id) => ({ id })) }));
  const r = await kb.importKnowledgePack(dir);
  assert.equal(r.total, ids.length);
  assert.deepEqual(r.imported, []);
  assert.equal(r.errors.length, ids.length);
  for (const e of r.errors) assert.match(e.message, /非法|不安全|越界/);
  // The victim outside videos/ was not imported and the library is untouched.
  assert.equal((await store.listVideos()).length, 0);
  assert.equal(await fileExists(join(store.LIB_DIR, 'outside-victim', 'meta.json')), false);
  // A manifest id may also disagree with meta.id even when safe.
  const dir2 = await writePack(['safe-a']);
  await writeFile(join(dir2, 'videos', 'safe-a', 'meta.json'), JSON.stringify({ id: 'other-id', title: 'X' }));
  const r2 = await kb.importKnowledgePack(dir2);
  assert.deepEqual(
    r2.errors.map((e) => e.id),
    ['safe-a']
  );
  assert.equal((await store.listVideos()).length, 0);
});

test('importKnowledgePack is idempotent on schema-valid round trips and keeps the search index consistent', async () => {
  await cleanLibrary();
  const dir = await writePack(['vid-rt']);
  const r = await kb.importKnowledgePack(dir);
  assert.deepEqual(r.imported, ['vid-rt']);
  const hits = await kb.searchLibrary('zebraimport');
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.id, 'vid-rt');
  assert.equal(hits[0]!.state, 'new');
  // Exporting the imported video produces a pack that imports cleanly into an empty library.
  const out = await mkPack();
  await kb.buildKnowledgePack(['vid-rt'], { outDir: out });
  await cleanLibrary();
  const r2 = await kb.importKnowledgePack(out);
  assert.deepEqual(r2.imported, ['vid-rt']);
  assert.equal((await store.loadVideo('vid-rt'))!.meta.review!.state, 'new');
});

/* ---------------------- collections filter in search ---------------------- */

test('searchLibrary supports a backward-compatible collection filter', async () => {
  await cleanLibrary();
  const mk = async (id: string, collections: string[]) => {
    await mkdir(join(store.LIB_DIR, id), { recursive: true });
    await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: `T ${id}`, tags: ['shared'], collections }));
  };
  await mk('c1', ['主题甲', '其他']);
  await mk('c2', ['主题乙']);
  await mk('c3', []);
  assert.equal((await kb.searchLibrary('')).length, 3, 'no collection option still lists everything');
  assert.equal((await kb.searchLibrary('', { collection: '主题甲' })).length, 1);
  assert.equal((await kb.searchLibrary('', { collection: '#主题甲' })).length, 1, 'collection is normalized like tags');
  assert.equal((await kb.searchLibrary('', { collection: '不存在' })).length, 0);
  assert.equal((await kb.searchLibrary('T', { collection: '主题乙' })).length, 1);
  assert.equal((await kb.searchLibrary('T', { collection: '主题乙', tag: 'shared' })).length, 1);
});

/* ------------------------------ HTTP endpoints ------------------------------ */

interface CredRecord {
  kind: string;
  payload: Record<string, unknown>;
}

type CredMutator = (current: CredRecord | undefined) => CredRecord | undefined | Promise<CredRecord | undefined>;

function fakeCreds(initial: Record<string, CredRecord> = {}) {
  const map = new Map<string, CredRecord>(Object.entries(initial));
  return {
    map,
    readRecord: async (key: string) => map.get(key),
    modifyRecord: async (key: string, mutate: CredMutator) => {
      const cur = map.get(key);
      const next = await mutate(cur);
      if (next !== undefined) map.set(key, next);
      return next ?? cur;
    },
    deleteRecord: async (key: string) => {
      map.delete(key);
    },
  };
}

interface VideoReviewValue {
  id: string;
  state: string;
  count: number;
  lastReviewedAt: string | null;
}

interface ImportValue {
  total: number;
  imported: string[];
  skipped: string[];
}

interface KbApiJson {
  ok: boolean;
  allowed?: string[];
  value: VideoReviewValue & ImportValue;
}

interface KbApiResponse {
  status: number;
  json: KbApiJson;
}

async function startServer() {
  const mod = await import('../../index.ts');
  const state: {
    tools: Array<{ name: string; parameters: { properties: Record<string, unknown> } }>;
    handler: ((req: http.IncomingMessage, res: http.ServerResponse) => unknown) | null;
    disposers: Array<() => void>;
  } = { tools: [], handler: null, disposers: [] };
  const services = {
    tools: {
      register: (t: { name: string; parameters: { properties: Record<string, unknown> } }) => {
        state.tools.push(t);
        return () => {};
      },
    },
    webServer: {
      register: (opts: { handler: (req: http.IncomingMessage, res: http.ServerResponse) => unknown }) => {
        state.handler = opts.handler;
        return () => {};
      },
    },
    llm: null,
    agentDefaultModel: null,
  };
  const ctx: import('../../index.ts').HostContext = {
    get: (name: string) => (name === 'credentials' ? fakeCreds() : (services[name as keyof typeof services] ?? undefined)),
    credentials: fakeCreds(),
    inject(_names, cb) {
      cb({
        inject: ctx.inject,
        effect: (fn) => {
          const d = fn();
          if (typeof d === 'function') state.disposers.push(d);
        },
        ...services,
      });
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') state.disposers.push(d);
    },
  };
  mod.apply(ctx);
  const server = http.createServer((req, res) => state.handler?.(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/vidglean`;
  const post = async (path: string, body: unknown): Promise<KbApiResponse> => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    return { status: r.status, json: (await r.json()) as KbApiJson };
  };
  return { state, server, base, post };
}

test('HTTP: POST /video-review validates state, records count/lastReviewedAt and 404s unknown ids', async () => {
  await cleanLibrary();
  const { server, post } = await startServer();
  try {
    await mkdir(join(store.LIB_DIR, 'rv-1'), { recursive: true });
    await writeFile(join(store.LIB_DIR, 'rv-1', 'meta.json'), JSON.stringify({ id: 'rv-1', title: 'Review me' }));
    const bad = await post('/video-review', { id: 'rv-1', state: 'nope' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.ok, false);
    assert.deepEqual(bad.json.allowed, ['new', 'learning', 'reviewed', 'mastered']);
    const missingState = await post('/video-review', { id: 'rv-1' });
    assert.equal(missingState.status, 400);
    const notFound = await post('/video-review', { id: 'ghost', state: 'learning' });
    assert.equal(notFound.status, 404);
    const ok = await post('/video-review', { id: 'rv-1', state: 'reviewed' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.ok, true);
    assert.equal(ok.json.value.id, 'rv-1');
    assert.equal(ok.json.value.state, 'reviewed');
    assert.equal(ok.json.value.count, 1);
    assert.ok(ok.json.value.lastReviewedAt);
    const ok2 = await post('/video-review', { id: 'rv-1', state: 'mastered' });
    assert.equal(ok2.json.value.count, 2);
    assert.equal(ok2.json.value.state, 'mastered');
    const list = await store.listVideos();
    assert.equal(list[0]!.state, 'mastered');
    assert.equal(list[0]!.reviewCount, 2);
  } finally {
    server.close();
  }
});

test('HTTP: POST /knowledge-pack-import imports a pack and reports counts; bad dir is 400', async () => {
  await cleanLibrary();
  const dir = await writePack(['http-a', 'http-b']);
  const { server, post } = await startServer();
  try {
    const missing = await post('/knowledge-pack-import', {});
    assert.equal(missing.status, 400);
    const r = await post('/knowledge-pack-import', { dir });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.value.total, 2);
    assert.deepEqual(r.json.value.imported, ['http-a', 'http-b']);
    assert.deepEqual(r.json.value.skipped, []);
    const again = await post('/knowledge-pack-import', { dir });
    assert.deepEqual(again.json.value.imported, []);
    assert.deepEqual(again.json.value.skipped, ['http-a', 'http-b']);
    const overwrite = await post('/knowledge-pack-import', { dir, overwrite: true });
    assert.deepEqual(overwrite.json.value.imported, ['http-a', 'http-b']);
    const bad = await post('/knowledge-pack-import', { dir: join(dir, 'missing') });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.ok, false);
  } finally {
    server.close();
  }
});

test('HTTP: GET /library exposes review fields and GET /search accepts collection filter', async () => {
  await cleanLibrary();
  const dir = await writePack(['s-a', 's-b']);
  await writeFile(join(dir, 'videos', 's-b', 'meta.json'), JSON.stringify({ id: 's-b', title: 'Other topic', tags: ['imported'], collections: ['主题乙'] }));
  await kb.importKnowledgePack(dir);
  await store.setReview('s-a', 'learning');
  const { server, base, post } = await startServer();
  try {
    const lib = (await (await fetch(`${base}/library`)).json()) as { ok: boolean; value: Array<{ id: string; state: string; reviewCount: number; lastReviewedAt: string | null }> };
    assert.equal(lib.ok, true);
    const a = lib.value.find((v) => v.id === 's-a')!;
    assert.equal(a.state, 'learning');
    assert.equal(a.reviewCount, 1);
    assert.ok(a.lastReviewedAt);
    const b = lib.value.find((v) => v.id === 's-b')!;
    assert.equal(b.state, 'new');
    assert.equal(b.reviewCount, 0);
    assert.equal(b.lastReviewedAt, null);
    const col = (await (await fetch(`${base}/search?collection=${encodeURIComponent('主题乙')}`)).json()) as { ok: boolean; value: Array<{ id: string }> };
    assert.equal(col.ok, true);
    assert.deepEqual(
      col.value.map((h) => h.id),
      ['s-b']
    );
    const all = (await (await fetch(`${base}/search?collection=`)).json()) as { ok: boolean; value: unknown[] };
    assert.equal(all.value.length, 2);
    await post('/video-review', { id: 's-b', state: 'mastered' });
    const lib2 = (await (await fetch(`${base}/library`)).json()) as { ok: boolean; value: Array<{ id: string; state: string; reviewCount: number }> };
    assert.equal(lib2.value.find((v) => v.id === 's-b')!.state, 'mastered');
    assert.equal(lib2.value.find((v) => v.id === 's-b')!.reviewCount, 1);
  } finally {
    server.close();
  }
});

test('tool action import-pack imports and reports, and search accepts the collection param', async () => {
  const { toolsFor } = await import('../../src/host/tools.ts');
  interface KbTool {
    parameters: { properties: Record<string, unknown> };
    execute(args: Record<string, unknown>): Promise<string>;
  }
  const tool = toolsFor({ current: null }, {})[0] as unknown as KbTool;
  assert.ok(tool.parameters.properties['dir'] && tool.parameters.properties['overwrite'] && tool.parameters.properties['collection'], 'new tool params are declared');
  await cleanLibrary();
  const dir = await writePack(['tool-a']);
  const out = await tool.execute({ action: 'import-pack', dir });
  assert.match(out, /导入 1 个/);
  assert.match(out, /跳过已存在 0 个/);
  const again = await tool.execute({ action: 'import-pack', dir });
  assert.match(again, /导入 0 个，跳过已存在 1 个/);
  const hit = await tool.execute({ action: 'search', query: 'zebraimport', collection: '主题甲' });
  assert.match(hit, /tool-a/);
  const miss = await tool.execute({ action: 'search', query: 'zebraimport', collection: '不存在' });
  assert.match(miss, /没有匹配/);
  const noDir = await tool.execute({ action: 'import-pack' });
  assert.match(noDir, /缺少 dir/);
});

/* ------------------------------ invalid meta.json visibility (0.5.0) ------------------------------ */

test('listVideos: corrupt meta.json stays visible as an invalid placeholder and warns once', async () => {
  await cleanLibrary();
  const id = 'bad-meta-1';
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), '{not valid json');
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...a) => warnings.push(a.join(' '));
  try {
    const list = await store.listVideos();
    const entry = list.find((v) => v.id === id);
    assert.ok(entry, 'a corrupt meta.json must not silently disappear from listVideos');
    assert.equal(entry.invalid, true);
    assert.match(entry!.metaError!, /meta\.json 无法解析/);
    assert.equal(entry.title, id);
    assert.equal(entry.platform, '');
    assert.equal(entry.author, undefined);
    assert.equal(entry.hasSummary, false);
    assert.equal(entry.hasNotes, false);
    assert.equal(entry.state, 'new');
    assert.equal(entry.reviewCount, 0);
    assert.ok(warnings.length >= 1, 'corrupt meta should be reported on console.warn');
    assert.ok(
      warnings.some((w) => w.includes(id) && w.includes('无法解析')),
      warnings.join('\n')
    );
    // A second listVideos with the same broken file does not spam the log again.
    await store.listVideos();
    assert.equal(warnings.length, 1, 'one warning per corrupt entry until its meta parses');
    // Other library entries are unaffected and remain listed next to the placeholder.
    await mkdir(join(store.LIB_DIR, 'good-meta-1'), { recursive: true });
    await writeFile(join(store.LIB_DIR, 'good-meta-1', 'meta.json'), JSON.stringify({ id: 'good-meta-1', title: '正常', updatedAt: '2026-01-01T00:00:00.000Z' }));
    const list2 = await store.listVideos();
    assert.equal(list2.length, 2);
    const good = list2.find((v) => v.id === 'good-meta-1');
    assert.ok(good);
    assert.equal(good.invalid, undefined);
    assert.equal(good.metaError, undefined);
    assert.equal(list2[0]!.id, 'good-meta-1', 'dated entries sort ahead of the invalid placeholder');
    // getVideo stays conservative: it returns null for an unreadable meta (operations report it as missing).
    assert.equal(await store.getVideo(id), null);
    // The cache of warned ids clears once the file becomes parseable again.
    await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: '修复了', metaError: undefined }));
    const fixed = (await store.listVideos()).find((v) => v.id === id);
    assert.ok(fixed);
    assert.equal(fixed.title, '修复了');
    assert.equal(fixed.invalid, undefined);
    assert.equal(fixed.metaError, undefined);
    await writeFile(join(store.LIB_DIR, id, 'meta.json'), '[');
    await store.listVideos();
    assert.equal(warnings.length, 2, 'the warn-once marker resets after a successful parse');
  } finally {
    console.warn = origWarn;
  }
});

test('listVideos: a directory without meta.json is still skipped silently (no placeholder, no warning)', async () => {
  await cleanLibrary();
  await mkdir(join(store.LIB_DIR, 'half-created'), { recursive: true });
  await writeFile(join(store.LIB_DIR, 'half-created', 'audio.m4a'), 'x');
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...a) => warnings.push(a.join(' '));
  try {
    const list = await store.listVideos();
    assert.equal(
      list.some((v) => v.id === 'half-created'),
      false,
      'dirs without meta.json (temp dirs) stay hidden'
    );
    assert.equal(warnings.length, 0);
  } finally {
    console.warn = origWarn;
  }
});

test('listVideos: a meta.json that parses to a non-object (null/array) is also flagged, not dropped', async () => {
  await cleanLibrary();
  for (const [id, body] of [
    ['null-meta', 'null'],
    ['array-meta', '[1,2]'],
  ] as [string, string][]) {
    await mkdir(join(store.LIB_DIR, id), { recursive: true });
    await writeFile(join(store.LIB_DIR, id, 'meta.json'), body!);
  }
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const list = await store.listVideos();
    assert.equal(list.length, 2);
    for (const id of ['null-meta', 'array-meta']) assert.match(list.find((v) => v.id === id)!.metaError!, /无法解析/);
  } finally {
    console.warn = origWarn;
  }
});
