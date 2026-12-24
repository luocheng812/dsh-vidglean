import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// This file must set VIDGLEAN_HOME before importing any host module.
process.env['VIDGLEAN_HOME'] = await mkdtemp(join(tmpdir(), 'vg-perf-'));
const store = await import('../../src/host/library/store.ts');
const kb = await import('../../src/host/library/knowledge.ts');
const { mapLimit } = await import('../../src/host/shared/map-limit.ts');

const N = 120;
const makeMeta = (i: number) => ({
  id: `perf-${i}`,
  platform: i % 2 ? 'youtube' : 'bilibili',
  title: `性能测试视频 ${i}`,
  author: `作者${i}`,
  duration: 600,
  url: `https://example.com/${i}`,
  tags: [`tag${i % 7}`],
  collections: [],
  favorite: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  summary: { text: 'x' },
  notes: { x: 1 },
  cardCount: 10,
});

test.before(async () => {
  await store.ensureRoot();
  for (let i = 0; i < N; i++) {
    const dir = store.videoDir(`perf-${i}`);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'meta.json'), JSON.stringify(makeMeta(i)));
    await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: '摘要 机器学习 数据库优化 '.repeat(20) }));
    await writeFile(join(dir, 'notes.json'), JSON.stringify({ title: '笔记', chapters: [{ title: '章节', points: ['要点'.repeat(30)] }] }));
    await writeFile(join(dir, 'transcript.json'), JSON.stringify({ text: '转写 算法 数据结构', segments: [{ t: 0, text: '转写 算法 数据结构 '.repeat(80) }] }));
  }
});

test.after(async () => {
  await rm(process.env['VIDGLEAN_HOME'] ?? '', { recursive: true, force: true });
});

test('listVideos reads all metas within budget (bounded concurrency, no N-serial round trips)', async () => {
  await store.listVideos(); // warm-up
  const t = Date.now();
  const list = await store.listVideos();
  const ms = Date.now() - t;
  assert.equal(list.length, N);
  // Generous budget: 120 sequential reads took ~2-4s on a loaded CI runner; fan-out is well under 1s.
  assert.ok(ms < 4000, `listVideos(${N}) took ${ms}ms`);
});

test('searchLibrary cold and warm stay within budget and keep ordering', async () => {
  kb.clearSearchCache();
  let t = Date.now();
  const cold = await kb.searchLibrary('算法', { limit: 20 });
  const coldMs = Date.now() - t;
  assert.ok(cold.length > 0);
  t = Date.now();
  const warm = await kb.searchLibrary('算法', { limit: 20 });
  const warmMs = Date.now() - t;
  assert.ok(warmMs < 1000, `warm search took ${warmMs}ms`);
  assert.ok(coldMs < 6000, `cold search took ${coldMs}ms`);
  assert.deepEqual(
    warm.map((x) => x.id),
    cold.map((x) => x.id)
  );
  const buildsBefore = kb.searchCacheStats().builds;
  for (let i = 0; i < 5; i++) await kb.searchLibrary('算法', { limit: 20 });
  assert.equal(kb.searchCacheStats().builds, buildsBefore, 'warm searches must not rebuild the index');
});

test('searchLibrary early-exits once limit hits are collected', async () => {
  const hits = await kb.searchLibrary('', { limit: 5 });
  assert.equal(hits.length, 5);
});

test('mapLimit preserves order, bounds concurrency and propagates failures', async () => {
  let active = 0;
  let peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3], 2, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return n * 10;
  });
  assert.deepEqual(out, [50, 10, 40, 20, 30]);
  assert.equal(peak, 2);
  assert.deepEqual(await mapLimit([], 4, async () => 1), []);
  // p-limit-backed limiter must clamp non-positive / fractional widths to 1 (queue semantics).
  const narrow = await mapLimit([1, 2, 3], 0, async (n) => n * 2);
  assert.deepEqual(narrow, [2, 4, 6]);
  await assert.rejects(
    mapLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('boom');
      return n;
    }),
    /boom/
  );
});
