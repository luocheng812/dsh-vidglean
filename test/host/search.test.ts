import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: every test runs against a temp data root; set VIDGLEAN_HOME before importing store/knowledge.
const HOME = await mkdtemp(join(tmpdir(), 'vg-search-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});
const kb = await import('../../src/host/library/knowledge.ts');
const { tokenize, tokenizeIndex } = await import('../../src/host/shared/text.ts');

const LIB = join(HOME, 'library');
let seq = 0;

beforeEach(async () => {
  await rm(LIB, { recursive: true, force: true });
  kb.clearSearchCache();
});

interface SeedOver {
  id?: string;
  platform?: string;
  title?: string;
  author?: string;
  tags?: string[];
  meta?: Record<string, unknown>;
  notes?: unknown;
  cards?: unknown;
  quiz?: unknown;
  summary?: unknown;
  transcript?: unknown;
}

async function seedVideo(over: SeedOver = {}) {
  const { platform, title, author, tags, meta: metaOver, ...files } = over;
  const id = over.id || `v${++seq}`;
  const dir = join(LIB, id);
  await mkdir(dir, { recursive: true });
  const meta = {
    id,
    platform: platform || 'bilibili',
    title: title ?? '默认标题',
    author: author ?? '作者',
    duration: 600,
    url: `https://example.com/${id}`,
    tags: tags || [],
    collections: [],
    favorite: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(metaOver || {}),
  };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta));
  for (const name of ['notes', 'cards', 'quiz', 'summary', 'transcript'] as const) {
    const value = files[name];
    if (value !== undefined) await writeFile(join(dir, `${name}.json`), JSON.stringify(value));
  }
  return { id, dir };
}

test('tokenize: CJK bigrams, English words, stopwords dropped, single CJK chars kept', () => {
  assert.deepEqual(tokenize('视频学习'), ['视频', '频学', '学习']);
  assert.deepEqual(tokenize('如何学习视频'), ['学习', '习视', '视频']);
  assert.deepEqual(tokenize('this is a test'), ['test']);
  assert.deepEqual(tokenize('为什么'), []);
  assert.deepEqual(tokenize('学习方法'), ['学习', '习方', '方法']);
  assert.deepEqual(tokenize('熵'), ['熵']);
  assert.deepEqual(tokenize('   ,,。!!  '), []);
  // single-character query against multi-character word works via index-side unigrams
  const idx = new Set(tokenizeIndex('熵增定律'));
  assert.ok(idx.has('熵') && idx.has('熵增'));
  assert.deepEqual(tokenize('有效的方法'), ['方法']);
  assert.deepEqual(tokenize('什么是矩阵'), ['矩阵']);
  assert.deepEqual(tokenize('矩阵是什么'), ['矩阵']);
  assert.deepEqual(tokenize('有效'), ['有效']);
  assert.deepEqual(tokenize('在线学习'), ['线学', '学习']); // no pure bigram -> raw bigrams fallback
  assert.deepEqual(tokenize('如何学习'), ['学习']);
  assert.deepEqual(tokenize('2024 GDP'), ['2024', 'gdp']);
  // A query with 的 still matches a document that omits it, and vice versa (bidirectional).
  const doc = new Set(tokenizeIndex('有效方法可以提高学习效率'));
  assert.ok(tokenize('有效的方法').every((t) => doc.has(t)));
  const doc2 = new Set(tokenizeIndex('有效的方法可以提高学习效率'));
  assert.ok(tokenize('有效方法').every((t) => doc2.has(t)));
});

test('searchLibrary: CJK bigram query matches title/body, returns metaKnowledge shape + snippet', async () => {
  const { id } = await seedVideo({ title: '视频学习入门', summary: { text: '本课程讲解视频学习的步骤' }, meta: { summary: { chars: 13 } } });
  const hits = await kb.searchLibrary('视频学习');
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.id, id);
  assert.equal(hits[0]!.hasSummary, true);
  assert.deepEqual(Object.keys(hits[0]!).sort(), [
    'author',
    'cardCount',
    'collections',
    'createdAt',
    'duration',
    'favorite',
    'hasNotes',
    'hasSummary',
    'id',
    'lastReviewedAt',
    'platform',
    'reviewCount',
    'snippet',
    'state',
    'studiedAt',
    'tags',
    'title',
    'transcriptChars',
    'transcriptSource',
    'updatedAt',
    'url',
  ]);
  assert.ok(hits[0]!.snippet.includes('视频学习'));
});

test('searchLibrary: AND semantics across query tokens and across languages', async () => {
  await seedVideo({ title: '视频学习入门', summary: { text: '只谈学习方法' } });
  await seedVideo({ title: '视频剪辑入门', summary: { text: '只谈剪辑技巧' } });
  assert.equal((await kb.searchLibrary('视频学习')).length, 1);
  assert.equal((await kb.searchLibrary('视频 剪辑')).length, 1);
  assert.equal((await kb.searchLibrary('视频 不存在的词')).length, 0);
  await seedVideo({ title: '学习', summary: { text: 'machine learning and video' } });
  assert.equal((await kb.searchLibrary('video learning')).length, 1);
});

test('searchLibrary: stopword-only query returns nothing, empty query still lists all with tag filter', async () => {
  await seedVideo({ title: '甲', tags: ['t1'] });
  await seedVideo({ title: '乙', tags: ['t2'] });
  assert.deepEqual(await kb.searchLibrary('如何'), []);
  assert.deepEqual(await kb.searchLibrary('的 了 吗'), []);
  assert.equal((await kb.searchLibrary('')).length, 2);
  assert.equal((await kb.searchLibrary('', { tag: 't1' })).length, 1);
  assert.equal((await kb.searchLibrary('', { limit: 1 })).length, 1);
  // a query whose content words are all stopwords must not accidentally match every document
  assert.deepEqual(await kb.searchLibrary('这个是什么'), []);
});

test('searchLibrary: no silent truncation - summary tail and transcript tail are searchable', async () => {
  const tailWord = 'zebraendword';
  const summaryText = `${'a'.repeat(9000)} ${tailWord}`;
  const segs = [{ start: 0, end: 5, text: `begin ${'b'.repeat(21000)} ${tailWord}` }];
  const { id } = await seedVideo({ title: '长内容', summary: { text: summaryText }, transcript: { segments: segs } });
  const s = await kb.searchLibrary(tailWord);
  assert.equal(s.length, 1);
  assert.equal(s[0]!.id, id);
  assert.ok(s[0]!.snippet.includes(tailWord));
  // tail word far beyond the old slice limits must still be indexed
  assert.equal((await kb.searchLibrary('zebraendword')).length, 1);
});

test('searchLibrary: in-process cache rebuilds only when a read file changes (mtime+size)', async () => {
  kb.clearSearchCache();
  const before = kb.searchCacheStats();
  const { dir } = await seedVideo({ title: '缓存测试', summary: { text: '旧关键词 pineappletoken' } });
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 1);
  const afterFirst = kb.searchCacheStats();
  assert.equal(afterFirst.builds, before.builds + 1);
  // Same content again: served from cache, no rebuild.
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 1);
  assert.equal(kb.searchCacheStats().builds, afterFirst.builds);
  // Rewrite summary.json with a new word (different size guarantees a signature change).
  await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: '新关键词 watermeloncandidate, longer than before' }));
  assert.equal((await kb.searchLibrary('pineappletoken')).length, 0);
  assert.equal(kb.searchCacheStats().builds, afterFirst.builds + 1);
  assert.equal((await kb.searchLibrary('watermeloncandidate')).length, 1);
  // Touch only mtime (same content/size): signature changes and the index is rebuilt.
  const file = join(dir, 'summary.json');
  const future = new Date(Date.now() + 60000);
  await utimes(file, future, future);
  const buildsBeforeTouch = kb.searchCacheStats().builds;
  assert.equal((await kb.searchLibrary('watermeloncandidate')).length, 1);
  assert.equal(kb.searchCacheStats().builds, buildsBeforeTouch + 1);
  // A transcript change also invalidates.
  await writeFile(join(dir, 'transcript.json'), JSON.stringify({ segments: [{ start: 0, end: 1, text: 'transcriptonlytoken' }] }));
  assert.equal((await kb.searchLibrary('transcriptonlytoken')).length, 1);
  assert.equal(kb.searchCacheStats().builds, buildsBeforeTouch + 2);
});

test('searchLibrary: same-size rewrite with the mtime restored is invalidated via ctime/inode', async () => {
  kb.clearSearchCache();
  const { dir } = await seedVideo({ title: '同长改写', summary: { text: 'placeholder' } });
  const file = join(dir, 'summary.json');
  const fixed = new Date(Date.now() - 60000);
  const one = JSON.stringify({ text: 'alphaone' });
  const two = JSON.stringify({ text: 'betatwo!' });
  assert.equal(Buffer.byteLength(one), Buffer.byteLength(two), 'fixture must use same-length bodies');
  await writeFile(file, one);
  await utimes(file, fixed, fixed);
  const s1 = await stat(file);
  assert.equal((await kb.searchLibrary('alphaone')).length, 1);
  const builds1 = kb.searchCacheStats().builds;
  // Same size and same mtime, but a new write: only ctime/inode can tell the content changed.
  await writeFile(file, two);
  await utimes(file, fixed, fixed);
  const s2 = await stat(file);
  assert.equal(s2.size, s1.size);
  assert.equal(s2.mtimeMs, s1.mtimeMs);
  assert.ok(s2.ctimeMs !== s1.ctimeMs || s2.ino !== s1.ino, 'fixture must change ctime or inode');
  assert.equal((await kb.searchLibrary('alphaone')).length, 0, 'old keyword must disappear after the same-size rewrite');
  assert.equal(kb.searchCacheStats().builds, builds1 + 1, 'the cache entry must be rebuilt');
  assert.equal((await kb.searchLibrary('betatwo!')).length, 1);
});

test('searchLibrary: cache size stays bounded by SEARCH_CACHE_MAX, evicting oldest-inserted entries', async () => {
  kb.clearSearchCache();
  const n = kb.SEARCH_CACHE_MAX + 5;
  for (let i = 0; i < n; i++) await seedVideo({ id: `cap-${String(i).padStart(3, '0')}`, title: `容量测试 ${i}` });
  const all = await kb.searchLibrary('', { limit: n + 50 });
  assert.equal(all.length, n);
  const st = kb.searchCacheStats();
  assert.equal(st.size, kb.SEARCH_CACHE_MAX, `cache must not exceed SEARCH_CACHE_MAX (${kb.SEARCH_CACHE_MAX})`);
  // Every entry can be re-served; the cache never returns stale/missing docs for evicted entries.
  const again = await kb.searchLibrary('', { limit: n + 50 });
  assert.equal(again.length, n);
  assert.ok(kb.searchCacheStats().size <= kb.SEARCH_CACHE_MAX);
});

test('searchLibrary: filters by platform/tag and honors limit', async () => {
  await seedVideo({ title: 'alpha one', platform: 'youtube', tags: ['alpha'] });
  await seedVideo({ title: 'alpha two', platform: 'bilibili', tags: ['alpha'] });
  await seedVideo({ title: 'alpha three', platform: 'youtube', tags: ['beta'] });
  assert.equal((await kb.searchLibrary('alpha')).length, 3);
  assert.equal((await kb.searchLibrary('alpha', { platform: 'youtube' })).length, 2);
  assert.equal((await kb.searchLibrary('alpha', { tag: 'alpha' })).length, 2);
  assert.equal((await kb.searchLibrary('alpha', { platform: 'youtube', tag: 'alpha' })).length, 1);
  assert.equal((await kb.searchLibrary('alpha', { limit: 2 })).length, 2);
  assert.equal((await kb.searchLibrary('alpha', { limit: 0 })).length, 0);
});

test('searchLibrary: searches notes/cards/quiz bodies too', async () => {
  await seedVideo({
    title: '结构体',
    notes: { title: 'N', overview: 'O', concepts: [{ term: '量子场论', meaning: '概念解释' }], takeaways: ['takeawayword'] },
    cards: [{ q: 'cardquestionword', a: 'cardanswerword' }],
    quiz: [{ q: 'quizquestionword', options: ['optA', 'optB'], explain: 'explainword' }],
  });
  assert.equal((await kb.searchLibrary('量子场论')).length, 1);
  assert.equal((await kb.searchLibrary('takeawayword')).length, 1);
  assert.equal((await kb.searchLibrary('cardanswerword')).length, 1);
  assert.equal((await kb.searchLibrary('explainword')).length, 1);
});
