/** Persistent search index (cache/search-index.json) + relevance-ranked cross-video candidate search. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const HOME = await mkdtemp(join(tmpdir(), 'vg-search-index-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});
const kb = await import('../../src/host/library/knowledge.ts');
const ops = await import('../../src/host/ops.ts');

const LIB = join(HOME, 'library');
const CACHE = join(HOME, 'cache');
let seq = 0;

beforeEach(async () => {
  await rm(LIB, { recursive: true, force: true });
  await rm(CACHE, { recursive: true, force: true });
  kb.clearSearchCache();
});

async function seedVideo(over: SeedOver = {}) {
  const id = over.id || `idx-${++seq}`;
  const dir = join(LIB, id);
  await mkdir(dir, { recursive: true });
  const meta = {
    id,
    platform: over.platform || 'bilibili',
    title: over.title ?? '默认标题',
    author: over.author ?? '作者',
    duration: 600,
    url: `https://example.com/${id}`,
    tags: over.tags || [],
    collections: over.collections || [],
    favorite: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(over.meta || {}),
  };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta));
  for (const name of ['notes', 'cards', 'quiz', 'summary', 'transcript'] as const) {
    if (over[name] !== undefined) await writeFile(join(dir, `${name}.json`), JSON.stringify(over[name]));
  }
  return { id, dir };
}

interface PersistedEntry {
  n: string;
  s: string;
  m: Record<string, unknown>;
  t: string;
  k: string[];
}

interface PersistedWrapper {
  schema: string;
  version: number;
  savedAt: string;
  encoding: string;
  data: string;
}

/** Read back the persisted wrapper and its gzip+base64 entries. */
async function readPersisted() {
  const wrapper = JSON.parse(await readFile(kb.SEARCH_INDEX_FILE, 'utf8')) as PersistedWrapper;
  const entries = JSON.parse(gunzipSync(Buffer.from(wrapper.data, 'base64')).toString('utf8')) as PersistedEntry[];
  return { wrapper, entries };
}

interface SeedOver {
  id?: string;
  platform?: string;
  title?: string;
  author?: string;
  tags?: string[];
  collections?: string[];
  meta?: Record<string, unknown>;
  notes?: unknown;
  cards?: unknown;
  quiz?: unknown;
  summary?: unknown;
  transcript?: unknown;
}

test('searchLibrary persists the index and a simulated restart serves from disk without rebuilding', async () => {
  const { id: a } = await seedVideo({ id: 'persist-a', title: '量子纠缠导论', summary: { text: '量子纠缠的 applepersist 实验' } });
  const { id: b } = await seedVideo({ id: 'persist-b', title: '深度学习热身', summary: { text: 'warmup 调度与学习率 warmupcurriculum' } });
  const first = await kb.searchLibrary('', { limit: 50 });
  assert.deepEqual(first.map((h) => h.id).sort(), [a, b].sort());
  assert.equal(existsSync(kb.SEARCH_INDEX_FILE), true, 'cache/search-index.json must exist after a search');
  const { wrapper, entries } = await readPersisted();
  assert.equal(wrapper.schema, kb.SEARCH_INDEX_SCHEMA);
  assert.equal(wrapper.version, kb.SEARCH_INDEX_VERSION);
  assert.equal(wrapper.encoding, 'gzip+base64');
  assert.ok(!Number.isNaN(Date.parse(wrapper.savedAt)));
  assert.deepEqual(entries.map((e) => e.n).sort(), [a, b].sort());
  assert.ok(entries.every((e) => typeof e.s === 'string' && e.t.includes(e.n === a ? '量子纠缠' : 'warmup') && Array.isArray(e.k) && e.k.length));

  // Simulated process restart: memory cache is dropped, the on-disk index survives.
  const before = kb.searchCacheStats();
  kb.clearSearchCache();
  assert.equal(existsSync(kb.SEARCH_INDEX_FILE), true, 'clearSearchCache must not delete the persisted index');
  assert.equal(kb.searchCacheStats().size, 0);
  const hit = await kb.searchLibrary('applepersist');
  assert.equal(hit.length, 1);
  assert.equal(hit[0]!.id, a);
  assert.ok(hit[0]!.snippet.includes('applepersist'));
  const afterRestart = kb.searchCacheStats();
  assert.equal(afterRestart.builds, before.builds, 'warm restart must not rebuild the index');
  assert.equal(afterRestart.loads, before.loads + 2, 'both entries came back from the persisted index');
  assert.equal(afterRestart.size, 2);
  // Filters and the full text still work from the restored entries.
  assert.equal((await kb.searchLibrary('warmup')).length, 1);
  assert.equal((await kb.searchLibrary('warmup', { platform: 'youtube' })).length, 0);
  assert.equal((await kb.searchLibrary('warmup', { tag: 'x' })).length, 0);
});

test('persistent index invalidates a video whose source changed after restart and rewrites only that entry', async () => {
  const { id, dir } = await seedVideo({ id: 'persist-change', title: '缓存签名', summary: { text: '旧关键词 pineappletoken' } });
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 1);
  kb.clearSearchCache();
  const builds0 = kb.searchCacheStats().builds;
  // Unchanged restart: disk entry valid, no rebuild.
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 1);
  assert.equal(kb.searchCacheStats().builds, builds0);
  // Change summary.json on disk after the persisted entry was written.
  await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: '新关键词 watermeloncandidate 更长一些' }));
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 0);
  assert.equal(kb.searchCacheStats().builds, builds0 + 1, 'signature mismatch must rebuild that video');
  assert.equal((await kb.searchLibrary('watermeloncandidate')).length, 1);
  assert.equal(kb.searchCacheStats().builds, builds0 + 1);
  // Updated entry was persisted: another restart serves the new text with no rebuild.
  kb.clearSearchCache();
  assert.equal((await kb.searchLibrary('watermeloncandidate')).length, 1);
  assert.equal(kb.searchCacheStats().builds, builds0 + 1);
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 0);
  assert.equal(id, 'persist-change');
});

test('corrupt, wrong-version and malformed persisted indexes are ignored, rebuilt and repaired', async () => {
  await seedVideo({ id: 'persist-repair', title: '修复索引', summary: { text: 'corruptrepairtoken' } });
  assert.equal((await kb.searchLibrary('corruptrepairtoken')).length, 1);
  const good = await readFile(kb.SEARCH_INDEX_FILE, 'utf8');

  // (a) not JSON at all
  await writeFile(kb.SEARCH_INDEX_FILE, '{broken not json');
  kb.clearSearchCache();
  await kb.searchLibrary('corruptrepairtoken');
  assert.equal((await kb.searchLibrary('corruptrepairtoken')).length, 1);
  let parsed = await readPersisted();
  assert.equal(parsed.wrapper.schema, kb.SEARCH_INDEX_SCHEMA, 'corrupt index must be rewritten');

  // (b) schema/version mismatch
  const wrapper = JSON.parse(good);
  await writeFile(kb.SEARCH_INDEX_FILE, JSON.stringify({ ...wrapper, schema: 'dsh-vidglean/search-index@0', version: 0 }));
  kb.clearSearchCache();
  let builds = kb.searchCacheStats().builds;
  assert.equal((await kb.searchLibrary('corruptrepairtoken')).length, 1);
  assert.equal(kb.searchCacheStats().builds, builds + 1);
  parsed = await readPersisted();
  assert.equal(parsed.wrapper.schema, kb.SEARCH_INDEX_SCHEMA);

  // (c) schema matches but the gzip payload is corrupt / not an array
  await writeFile(kb.SEARCH_INDEX_FILE, JSON.stringify({ ...wrapper, data: Buffer.from('not gzip').toString('base64') }));
  kb.clearSearchCache();
  builds = kb.searchCacheStats().builds;
  assert.equal((await kb.searchLibrary('corruptrepairtoken')).length, 1);
  assert.equal(kb.searchCacheStats().builds, builds + 1);
  assert.equal((await readPersisted()).wrapper.schema, kb.SEARCH_INDEX_SCHEMA);
});

test('persisted index prunes deleted videos, adds new ones and forgetSearchVideo drops immediately', async () => {
  const { id: a } = await seedVideo({ id: 'persist-a', title: '保留视频', summary: { text: 'keeper token' } });
  const { id: b } = await seedVideo({ id: 'persist-b', title: '将被删除', summary: { text: 'gone token' } });
  assert.equal((await kb.searchLibrary('', { limit: 50 })).length, 2);
  kb.clearSearchCache();
  await rm(join(LIB, b), { recursive: true, force: true });
  const afterDelete = await kb.searchLibrary('', { limit: 50 });
  assert.deepEqual(
    afterDelete.map((h) => h.id),
    [a]
  );
  assert.deepEqual(
    (await readPersisted()).entries.map((e) => e.n),
    [a],
    'deleted entry must be pruned from the persisted index'
  );
  // New video: after the next scan it is persisted for the following restart.
  const { id: c } = await seedVideo({ id: 'persist-c', title: '新视频', summary: { text: 'fresh token' } });
  assert.equal((await kb.searchLibrary('fresh token')).length, 1);
  kb.clearSearchCache();
  assert.equal((await kb.searchLibrary('fresh token')).length, 1);
  assert.deepEqual((await readPersisted()).entries.map((e) => e.n).sort(), [a, c].sort());

  // opDelete removes the video directory: the persisted index must not keep the deleted entry.
  await ops.opDelete({ id: a });
  assert.equal(existsSync(join(LIB, a)), false);
  assert.deepEqual(
    (await readPersisted()).entries.map((e) => e.n),
    [c]
  );
  // forgetSearchVideo also works when the index was loaded from disk and then invalidated.
  kb.clearSearchCache();
  await kb.searchLibrary('', { limit: 50 });
  await rm(join(LIB, c), { recursive: true, force: true });
  await kb.forgetSearchVideo(c);
  assert.equal(
    (await readPersisted()).entries.some((e) => e.n === c),
    false
  );
});

test('persisted index keeps long transcripts in full and handles concurrent searches atomically', async () => {
  const tail = 'zebraendwordpersisted';
  await seedVideo({
    id: 'persist-long',
    title: '长内容',
    summary: { text: `${'a'.repeat(9000)} ${tail}` },
    transcript: { segments: [{ start: 0, end: 5, text: `begin ${'b'.repeat(21000)} ${tail}` }] },
  });
  await seedVideo({ id: 'persist-long2', title: '并发', transcript: { segments: [{ start: 0, end: 5, text: '并发 concurrencytoken' }] } });
  // Overlapping searches while entries are being rebuilt serialize their writes.
  const [r1, r2] = await Promise.all([kb.searchLibrary(tail), kb.searchLibrary('concurrencytoken')]);
  assert.equal(r1.length, 1);
  assert.equal(r2.length, 1);
  const buildsAfterCold = kb.searchCacheStats().builds;
  assert.equal(existsSync(kb.SEARCH_INDEX_FILE), true);
  const parsed = await readPersisted();
  assert.equal(parsed.entries.length, 2, 'concurrent writes must not drop each other');
  // Restart and search the tail of the very long transcript.
  kb.clearSearchCache();
  const res = await kb.searchLibrary(tail);
  assert.equal(res.length, 1);
  assert.equal(res[0]!.id, 'persist-long');
  assert.ok(res[0]!.snippet.includes(tail));
  assert.equal(kb.searchCacheStats().builds, buildsAfterCold, 'no rebuild after restart');
});

test('searchLibraryScored ranks partial token matches by IDF and returns matched terms', async () => {
  await seedVideo({ id: 'score-1', title: '梯度下降', transcript: { segments: [{ start: 0, end: 30, text: '学习率太大时就会震荡' }] } });
  await seedVideo({ id: 'score-2', title: '优化技巧', transcript: { segments: [{ start: 0, end: 30, text: 'warmup 预热学习率再慢慢衰减' }] } });
  await seedVideo({ id: 'score-3', title: '数据库', transcript: { segments: [{ start: 0, end: 30, text: 'B 加树索引与事务隔离' }] } });
  const q = '学习率太大时会发生什么？';
  assert.deepEqual(await kb.searchLibrary(q), [], 'strict AND search has no verbatim match for the natural question');
  const scored = await kb.searchLibraryScored(q, { limit: 2 });
  assert.equal(scored.length, 2);
  assert.equal(scored[0]!.id, 'score-1', 'the video containing the rarer full phrase ranks first');
  assert.equal(scored[1]!.id, 'score-2');
  assert.ok(!scored.some((h) => h.id === 'score-3'));
  assert.ok(scored[0]!.score > scored[1]!.score);
  assert.ok(scored[0]!.matchedTerms.includes('大时'));
  assert.ok(scored[1]!.matchedTerms.includes('学习'));
  assert.ok(scored[0]!.snippet.includes('学习率太大'));
  // Shape matches searchLibrary hits plus score/matchedTerms; no extra field on plain search hits.
  assert.deepEqual(Object.keys(scored[0]!).sort(), [...Object.keys((await kb.searchLibrary('', { limit: 1 }))[0]!), 'matchedTerms', 'score'].sort());
  assert.deepEqual(await kb.searchLibraryScored('量子纠缠退相干'), []);
  assert.deepEqual(await kb.searchLibraryScored('如何为什么'), []);
  assert.deepEqual(await kb.searchLibraryScored(q, { limit: 0 }), []);
  const filtered = await kb.searchLibraryScored(q, { platform: 'youtube' });
  assert.deepEqual(filtered, []);
});

test('concurrent cold-start searches share one disk load instead of rebuilding twice', async () => {
  await seedVideo({ id: 'cold-1', title: '并发冷启动' });
  await seedVideo({ id: 'cold-2', title: '第二个视频' });
  await kb.searchLibrary('并发'); // warm + persist the index
  const before = kb.searchCacheStats();
  kb.clearSearchCache(); // simulate restart: in-memory cache gone, index on disk
  const [r1, r2, r3] = await Promise.all([kb.searchLibrary('并发'), kb.searchLibrary('第二个'), kb.searchLibrary('视频')]);
  assert.ok(r1.length >= 1 && r2.length >= 1 && r3.length >= 1);
  const s = kb.searchCacheStats();
  assert.equal(s.builds, before.builds, 'entries restored from disk must not be rebuilt');
  assert.equal(s.loads - before.loads, 2, 'both entries were loaded once, not twice');
  const persisted = await readPersisted();
  assert.equal(persisted.entries.length, 2);
});

test('schema @2 persists an inverted postings payload and postings prefilter keeps results identical to tokens', async () => {
  await seedVideo({ id: 'inv-1', title: '倒排索引', summary: { text: 'postinglisttoken 倒排 检索 频率' } });
  await seedVideo({ id: 'inv-2', title: '另一篇', summary: { text: '另一个 postinglisttoken 文档' } });
  await seedVideo({ id: 'inv-3', title: '无关', summary: { text: '完全无关的正文' } });
  const direct = await kb.searchLibrary('postinglisttoken');
  assert.deepEqual(direct.map((h) => h.id).sort(), ['inv-1', 'inv-2']);
  const rawWrapper = JSON.parse(await readFile(kb.SEARCH_INDEX_FILE, 'utf8')) as PersistedWrapper & { postings?: string };
  assert.equal(typeof rawWrapper.postings, 'string', 'schema @2 stores a gzip+base64 postings payload');
  const postings = JSON.parse(gunzipSync(Buffer.from(rawWrapper.postings!, 'base64')).toString('utf8')) as Array<[string, Array<[string, number]>]>;
  const terms = new Map(postings.map(([term, list]) => [term, list]));
  assert.ok(terms.has('postinglisttoken'), 'query term is present in the postings map');
  assert.deepEqual(
    terms
      .get('postinglisttoken')!
      .map(([n]) => n)
      .sort(),
    ['inv-1', 'inv-2'],
    'posting list holds the matching video dir names'
  );
  assert.ok(
    terms.get('postinglisttoken')!.every(([, tf]) => Number.isInteger(tf) && tf >= 1),
    'postings carry a positive term frequency'
  );
  // After a simulated restart the postings are restored from disk (no rebuild) and the same query answers identically.
  kb.clearSearchCache();
  const before = kb.searchCacheStats();
  const restarted = await kb.searchLibrary('postinglisttoken');
  assert.deepEqual(restarted.map((h) => h.id).sort(), direct.map((h) => h.id).sort());
  assert.equal(kb.searchCacheStats().builds, before.builds, 'restored postings do not rebuild the index');
  // Scored partial-match search still returns candidates through the union of postings.
  const scored = await kb.searchLibraryScored('postinglisttoken 文档');
  assert.ok(scored.length >= 2);
  assert.ok(scored.some((h) => h.id === 'inv-1'));
  // A query with no posting list entry returns nothing without scanning every doc.
  assert.deepEqual(await kb.searchLibrary('definitelynotpresentterm'), []);
});

/* ------------------------- cross-process search-index lock ------------------------- */

const LOCK = kb.SEARCH_INDEX_LOCK_FILE;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Spawn an idle child and return its pid; caller must kill it in a finally block. */
async function liveChild() {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  await new Promise((done, fail) => {
    child.once('spawn', done);
    child.once('error', fail);
  });
  return child;
}
/** Spawn a process that has already exited and return its (dead) pid. */
async function deadPid() {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  await new Promise((done) => child.once('exit', done));
  return child.pid;
}
async function withLockEnv(overrides: Record<string, string | number>, fn: () => Promise<unknown>) {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(overrides)) prev[k] = process.env[k];
  for (const [k, v] of Object.entries(overrides)) process.env[k] = String(v);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(overrides)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

test('search-index write lock: a lock held by another live pid blocks the save until released', async () => {
  assert.equal(LOCK, join(CACHE, 'search-index.lock'));
  // Generous wait budget: the default 2 s can be exhausted on a loaded Windows runner when the
  // test's own sleep(150)+rm(LOCK) is delayed, which made this test flake on windows-latest 22.x
  // (save skipped -> snapshot not written after release).
  const child = await liveChild();
  try {
    await withLockEnv({ VIDGLEAN_SEARCH_LOCK_WAIT_MS: 20000, VIDGLEAN_SEARCH_LOCK_RETRY_MS: 10 }, async () => {
      const { id, dir } = await seedVideo({ id: 'lock-wait', title: '锁等待', summary: { text: 'oldlocktoken' } });
      assert.equal((await kb.searchLibrary('oldlocktoken')).length, 1);
      const before = await readFile(kb.SEARCH_INDEX_FILE, 'utf8');
      await writeFile(LOCK, JSON.stringify({ pid: child.pid, ts: Date.now(), token: 'other' }), 'utf8');
      // Force a rebuild (signature change) so the next search must persist a new index.
      await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: 'newlockwaittoken with more bytes' }));
      let settled = false;
      const pending = kb.searchLibrary('newlockwaittoken').then((hits) => {
        settled = true;
        return hits;
      });
      await sleep(150);
      assert.equal(settled, false, 'the save must wait while another live pid holds the lock');
      assert.equal(await readFile(kb.SEARCH_INDEX_FILE, 'utf8'), before, 'the index is untouched while the lock is held');
      await rm(LOCK, { force: true }); // the other process releases
      const hits = await pending;
      assert.equal(hits.length, 1);
      assert.equal(hits[0]!.id, id);
      assert.ok(
        (await readPersisted()).entries.some((e) => e.t.includes('newlockwaittoken')),
        'after release the new snapshot is written'
      );
      assert.equal(existsSync(LOCK), false, 'our lock file is removed after the write');
    });
  } finally {
    child.kill();
    await rm(LOCK, { force: true }).catch(() => {});
  }
});

test('search-index write lock: a lock held for the whole wait budget skips the write best-effort and retries on the next scan', async () => {
  const child = await liveChild();
  try {
    const { dir } = await seedVideo({ id: 'lock-skip', title: '锁跳过', summary: { text: 'skiplockoldtoken' } });
    assert.equal((await kb.searchLibrary('skiplockoldtoken')).length, 1);
    await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: 'skiplocknewtoken with more bytes' }));
    await writeFile(LOCK, JSON.stringify({ pid: child.pid, ts: Date.now(), token: 'holder' }), 'utf8');
    const savesBefore = kb.searchCacheStats().saves;
    await withLockEnv({ VIDGLEAN_SEARCH_LOCK_WAIT_MS: 80, VIDGLEAN_SEARCH_LOCK_RETRY_MS: 10 }, async () => {
      const hits = await kb.searchLibrary('skiplocknewtoken');
      assert.equal(hits.length, 1, 'the search itself succeeds even when the index save is skipped');
    });
    assert.equal(kb.searchCacheStats().saves, savesBefore, 'no save happened while the lock was held');
    const wrapper = JSON.parse(await readFile(kb.SEARCH_INDEX_FILE, 'utf8'));
    const entries = JSON.parse(gunzipSync(Buffer.from(wrapper.data, 'base64')).toString('utf8'));
    assert.equal(entries[0].t.includes('skiplocknewtoken'), false, 'the old on-disk index was not overwritten');
    const held = JSON.parse(await readFile(LOCK, 'utf8'));
    assert.equal(held.pid, child.pid);
    assert.equal(held.token, 'holder', 'the holder’s lock is left in place for it to release');
    // The holder releases; the pending write is retried on the next scan even without a rebuild.
    await rm(LOCK, { force: true });
    await kb.searchLibrary('skiplocknewtoken');
    assert.ok(
      (await readPersisted()).entries.some((e) => e.t.includes('skiplocknewtoken')),
      'the pending snapshot is written on the next scan'
    );
    assert.equal(existsSync(LOCK), false);
  } finally {
    child.kill();
    await rm(LOCK, { force: true }).catch(() => {});
  }
});

test('search-index write lock: a stale lock from a dead pid is cleaned and the write proceeds', async () => {
  const pid = await deadPid();
  await seedVideo({ id: 'lock-dead', title: '死锁', summary: { text: 'deadlockoldtoken' } });
  assert.equal((await kb.searchLibrary('deadlockoldtoken')).length, 1);
  await writeFile(LOCK, JSON.stringify({ pid, ts: Date.now(), token: 'dead' }), 'utf8');
  await writeFile(join(LIB, 'lock-dead', 'summary.json'), JSON.stringify({ text: 'deadlocknewtoken with more bytes' }));
  const t0 = Date.now();
  assert.equal((await kb.searchLibrary('deadlocknewtoken')).length, 1);
  assert.ok(Date.now() - t0 < 1500, 'a dead-pid lock is cleaned instead of waiting out the whole budget');
  assert.ok((await readPersisted()).entries.some((e) => e.t.includes('deadlocknewtoken')));
  assert.equal(existsSync(LOCK), false, 'the stale lock was removed and our lock released');
});
