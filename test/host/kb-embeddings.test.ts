/** Knowledge-base embedding index + hybrid search: chunking, Ollama client, incremental cache, routes, semantic cross-video retrieval. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, writeFile, readFile, rm, rm as fs_rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-kbembed-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});

const store = await import('../../src/host/library/store.ts');
const kb = await import('../../src/host/library/knowledge.ts');
const vector = await import('../../src/host/library/vector.ts');
const emb = await import('../../src/host/ai/embeddings.ts');
const ask = await import('../../src/host/ai/ask.ts');
const ops = await import('../../src/host/ops.ts');
const routes = await import('../../src/host/http/routes/kb.ts');
const { embeddingConfig, normalizeVector } = emb;
const { validateSettingsPatch } = await import('../../src/host/settings/validate.ts');
import { errorLike } from '../../src/host/shared/errors.ts';
import type { JobProgress, LlmStreamOptions, TranscriptSegment } from '../../src/host/shared/types.ts';
import type { FetchLike } from '../../src/host/ai/embeddings.ts';
import type { RouteContext } from '../../src/host/http/http.ts';

const SETTINGS = { provider: 'p', model: 'm', embeddingProvider: 'ollama', embeddingBaseUrl: 'http://127.0.0.1:11434', embeddingModel: 'fake-embed' };

interface EmbedCall {
  model: string;
  input: string[];
}
interface KbSeedExtra {
  platform?: string;
  notes?: {
    overview: string;
    chapters: Array<{ start: number; title: string; summary: string; points: Array<{ title: string; detail: string; evidence: Array<{ t: number; quote: string }> }> }>;
    concepts: Array<{ term: string; meaning: string; t: number }>;
    formulas: Array<{ name: string; value: string; t: number }>;
    tips: string[];
    takeaways: string[];
  };
  cards?: Array<{ q: string; a: string; t: number; tag: string }>;
  quiz?: Array<{ q: string; type: string; options: string[]; answer: string; explain: string; t: number }>;
  summary?: string;
}
interface MockRes extends EventEmitter {
  status: number;
  headers: Record<string, string>;
  body: string;
  writableEnded: boolean;
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: unknown): void;
}
type LlmCall = LlmStreamOptions;
interface AskAllResult {
  text: string;
  citations: Array<{ id?: string; title?: string; label?: number; t?: number | null; text?: string }>;
  sources: Array<{ label: number; id: string; title: string; url: string; segments: Array<TranscriptSegment & { score?: number }> }>;
  retrieved: number;
  retrieval: { mode: string; model?: string };
}

/** Deterministic toy embedding: hashed bag of CJK bigrams + latin words. */
const DIM = 24;
function toyVec(text: unknown): number[] {
  const v = new Array(DIM).fill(0);
  const s = String(text || '').toLowerCase();
  for (const w of s.match(/[a-z0-9]+/g) || []) {
    let h = 0;
    for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    v[h % DIM] += 1.5;
  }
  for (let i = 0; i < s.length - 1; i++) {
    const a = s.charCodeAt(i),
      b = s.charCodeAt(i + 1);
    if (a > 255 && b > 255) v[(a * 131 + b) % DIM] += 1;
  }
  return normalizeVector(v);
}
/** Fake fetch for Ollama /api/embed and /api/tags. */
function fakeOllama({ tags = ['fake-embed'], fail = false, embedCalls = [] }: { tags?: string[]; fail?: boolean; embedCalls?: EmbedCall[] } = {}): FetchLike {
  const fn: FetchLike = async (url, init) => {
    const u = String(url);
    if (fail) throw new Error('connect ECONNREFUSED 127.0.0.1:11434');
    if (u.endsWith('/api/tags')) {
      return { ok: true, status: 200, json: async () => ({ models: tags.map((name) => ({ name })) }) };
    }
    if (u.endsWith('/api/embed')) {
      const body = JSON.parse(String(init?.body ?? '')) as EmbedCall;
      embedCalls.push(body);
      return { ok: true, status: 200, json: async () => ({ embeddings: body.input.map((t) => toyVec(t)) }) };
    }
    throw new Error(`unexpected ${u}`);
  };
  return fn;
}

async function seed(id: string, title: string, segments: TranscriptSegment[], extra: KbSeedExtra = {}) {
  const dir = join(store.LIB_DIR, id);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'meta.json'),
    JSON.stringify({ id, title, platform: extra.platform || 'bilibili', author: '作者', duration: 100, url: `https://example.test/${id}`, tags: ['ml'], collections: [], ...extra })
  );
  await writeFile(join(dir, 'transcript.json'), JSON.stringify({ source: 'subtitle', language: 'zh', duration: 100, segments }));
  if (extra.notes) await writeFile(join(dir, 'notes.json'), JSON.stringify(extra.notes));
  if (extra.cards) await writeFile(join(dir, 'cards.json'), JSON.stringify(extra.cards));
  if (extra.quiz) await writeFile(join(dir, 'quiz.json'), JSON.stringify(extra.quiz));
  if (extra.summary) await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: extra.summary, lang: 'zh', createdAt: '2026-01-01T00:00:00.000Z' }));
  return id;
}

beforeEach(async () => {
  await rm(store.LIB_DIR, { recursive: true, force: true });
  await rm(join(HOME, 'cache'), { recursive: true, force: true });
  kb.clearSearchCache();
});

/* ------------------------------ chunking ------------------------------ */

test('buildChunks: transcript windows merge to ~420 chars with start/end; notes/concepts/cards/quiz/summary become typed chunks', async () => {
  await seed(
    'v1',
    '梯度下降入门',
    [
      { start: 0, end: 10, text: '今天的主题是梯度下降' },
      { start: 10, end: 30, text: '学习率太大会导致训练震荡，需要调小学习率' },
      { start: 30, end: 50, text: '学习率太小收敛很慢' },
    ],
    {
      notes: {
        overview: '这份笔记讲梯度下降。',
        chapters: [{ start: 10, title: '学习率', summary: '如何选择学习率', points: [{ title: '太大', detail: '会震荡', evidence: [{ t: 12, quote: '学习率太大' }] }] }],
        concepts: [{ term: '学习率', meaning: '控制步长的超参数', t: 12 }],
        formulas: [{ name: '更新规则', value: 'w = w - lr * grad', t: 20 }],
        tips: ['学习率要随训练衰减'],
        takeaways: ['学习率是训练成败的关键'],
      },
      cards: [{ q: '学习率太大的后果？', a: '训练震荡', t: 12, tag: '优化' }],
      quiz: [{ q: '学习率过大容易？', type: 'single', options: ['收敛慢', '震荡'], answer: 'B', explain: '步长太大', t: 12 }],
      summary: '本视频讲解了梯度下降和学习率的选取。',
    }
  );
  const video = await vector.loadVideoForIndex('v1');
  const chunks = vector.buildChunks(video);
  const kinds = new Set(chunks.map((c) => c.kind));
  for (const k of ['transcript', 'notes', 'concept', 'card', 'quiz', 'summary', 'meta'] as const) assert.ok(kinds.has(k), `missing kind ${k}`);
  const tr = chunks.filter((c) => c.kind === 'transcript');
  assert.equal(tr.length, 1, 'three short segments merge into one transcript chunk');
  assert.equal(tr[0]!.start, 0);
  assert.equal(tr[0]!.end, 50);
  assert.ok(tr[0]!.text.includes('梯度下降') && tr[0]!.text.includes('收敛很慢'));
  const concept = chunks.find((c) => c.kind === 'concept');
  assert.ok(concept);
  assert.equal(concept.start, 12);
  assert.ok(concept.text.includes('学习率'));
  assert.ok(chunks.every((c) => c.id && c.hash && c.text.length <= vector.CHUNK_TEXT_MAX));
  // Deterministic: rebuilding the same video gives identical ids/hashes (cache reuse relies on it).
  assert.deepEqual(
    vector.buildChunks(video).map((c) => c.hash),
    chunks.map((c) => c.hash)
  );
  assert.equal(vector.embeddingFile('v1').endsWith('v1.json'), true);
  assert.match(vector.embeddingFile('../x'), /[a-z0-9-]+\.json$/);
});

test('buildChunks: long transcripts split into multiple windows; empty videos still produce nothing but meta', () => {
  const segs = Array.from({ length: 12 }, (_, i) => ({ start: i * 10, end: i * 10 + 10, text: `第${i}${'段内容'.repeat(20)}` }));
  const chunks = vector.buildChunks({ meta: { id: 'x', title: 'T' }, transcript: { segments: segs } });
  const tr = chunks.filter((c) => c.kind === 'transcript');
  assert.ok(tr.length >= 2, 'windows split at the char budget');
  assert.equal(tr[0]!.start, 0);
  assert.ok(tr.every((c) => c.text.length <= vector.CHUNK_TEXT_MAX));
  const empty = vector.buildChunks({ meta: { id: 'y' } });
  assert.deepEqual(
    empty.map((c) => c.kind),
    ['meta']
  );
});

/* ------------------------------ embedding helpers ------------------------------ */

test('embeddings: config defaults, vector encode/decode round-trip, cosine & normalize edge cases', () => {
  assert.deepEqual(embeddingConfig({}), { enabled: false, provider: 'off', baseUrl: 'http://127.0.0.1:11434', model: 'qwen3-embedding:0.6b' });
  assert.equal(embeddingConfig(undefined).enabled, false);
  const on = embeddingConfig({ embeddingProvider: 'ollama', embeddingBaseUrl: 'http://x:1/', embeddingModel: 'm' });
  assert.equal(on.enabled, true);
  assert.equal(on.baseUrl, 'http://x:1');
  assert.equal(emb.embeddingLabel(on), 'ollama:m');
  assert.equal(emb.embeddingLabel({ enabled: false }), 'off');
  const vec = [0.6, 0.8, 0];
  const enc = emb.encodeVector(vec);
  const dec = emb.decodeVector(enc);
  assert.equal(dec.length, 3);
  assert.ok(Math.abs(dec[0]! - 0.6) < 1e-6 && Math.abs(dec[1]! - 0.8) < 1e-6);
  assert.deepEqual(emb.decodeVector('not-base64!!'), []);
  assert.deepEqual(emb.decodeVector(''), []);
  assert.ok(Math.abs(emb.cosine([1, 0], [1, 0]) - 1) < 1e-9);
  assert.equal(emb.cosine([1, 0], [0, 1]), 0);
  assert.equal(emb.cosine([1, 2], [1]), 0);
  assert.equal(emb.cosine([0, 0], [1, 1]), 0);
  assert.deepEqual(emb.normalizeVector([0, 0]), [0, 0]);
});

test('embedTexts: batches inputs to POST /api/embed, preserves order and parses vectors', async () => {
  const calls: EmbedCall[] = [];
  const fetch = fakeOllama({ embedCalls: calls });
  const texts = Array.from({ length: 5 }, (_, i) => `text ${i}`);
  const vecs = await emb.embedTexts(texts, { baseUrl: 'http://h', model: 'fake-embed', fetchImpl: fetch, batchSize: 2 });
  assert.equal(vecs.length, 5);
  assert.equal(calls.length, 3, '5 inputs at batchSize 2 => 3 requests');
  assert.deepEqual(
    calls.map((c) => c.input.length),
    [2, 2, 1]
  );
  assert.ok(calls.every((c) => c.model === 'fake-embed'));
  assert.deepEqual(vecs[0], toyVec('text 0'));
  assert.deepEqual(await emb.embedTexts([], { fetchImpl: fetch }), []);
});

test('embedTexts: network error, HTTP error and malformed payload surface as EMBED_UNAVAILABLE', async () => {
  await assert.rejects(
    () => emb.embedTexts(['x'], { fetchImpl: fakeOllama({ fail: true }) }),
    (e) => errorLike(e).code === 'EMBED_UNAVAILABLE'
  );
  const httpErr = async () => ({ ok: false, status: 500, json: async () => ({ error: 'model not found' }) });
  await assert.rejects(
    () => emb.embedTexts(['x'], { fetchImpl: httpErr }),
    (e) => errorLike(e).code === 'EMBED_UNAVAILABLE' && /model not found/.test(errorLike(e).message ?? '')
  );
  const wrongCount = async () => ({ ok: true, status: 200, json: async () => ({ embeddings: [[1, 2]] }) });
  await assert.rejects(
    () => emb.embedTexts(['a', 'b'], { fetchImpl: wrongCount }),
    (e) => errorLike(e).code === 'EMBED_UNAVAILABLE'
  );
  const emptyVec = async () => ({ ok: true, status: 200, json: async () => ({ embeddings: [[]] }) });
  await assert.rejects(
    () => emb.embedTexts(['a'], { fetchImpl: emptyVec }),
    (e) => errorLike(e).code === 'EMBED_UNAVAILABLE'
  );
  const badJson = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new Error('bad json');
    },
  });
  await assert.rejects(
    () => emb.embedTexts(['a'], { fetchImpl: badJson }),
    (e) => errorLike(e).code === 'EMBED_UNAVAILABLE'
  );
});

test('embedTexts: a caller abort propagates AbortError instead of EMBED_UNAVAILABLE', async () => {
  const ac = new AbortController();
  const pending = emb.embedTexts(['x'], {
    signal: ac.signal,
    fetchImpl: async (_u, init) =>
      new Promise((_, reject) => {
        init!.signal!.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
        ac.abort();
      }),
  });
  await assert.rejects(pending, (e) => errorLike(e).name === 'AbortError');
});

test('probeEmbedding: reports reachable, modelInstalled and offline without throwing', async () => {
  const cfg = embeddingConfig(SETTINGS);
  const ok = await emb.probeEmbedding(cfg, { fetchImpl: fakeOllama({ tags: ['fake-embed:latest'] }) });
  assert.equal(ok.ok, true);
  assert.equal(ok.modelInstalled, true);
  const miss = await emb.probeEmbedding(cfg, { fetchImpl: fakeOllama({ tags: ['other'] }) });
  assert.equal(miss.ok, true);
  assert.equal(miss.modelInstalled, false);
  const down = await emb.probeEmbedding(cfg, { fetchImpl: fakeOllama({ fail: true }) });
  assert.equal(down.ok, false);
  assert.equal(down.reachable, false);
  assert.ok(down.error.length > 0);
  const off = await emb.probeEmbedding(embeddingConfig({}), {});
  assert.equal(off.ok, false);
  assert.equal(off.error, 'disabled');
});

/* ------------------------------ incremental index ------------------------------ */

test('ensureEmbeddings: builds indexes, a second run embeds nothing, and a changed transcript re-embeds only changed chunks', async () => {
  await seed('v1', '梯度下降入门', [
    { start: 0, end: 20, text: '学习率太大会导致训练震荡' },
    { start: 20, end: 40, text: '学习率太小收敛很慢' },
  ]);
  await seed('v2', '预热技巧', [{ start: 0, end: 20, text: 'warmup 预热把学习率逐渐升高' }]);
  const fetch = fakeOllama();
  const first = await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fetch });
  assert.equal(first.chunks, 4, '2 transcript chunks for v1 + 1 for v2 + meta chunks');
  assert.equal(first.embedded, first.chunks);
  assert.equal(first.reused, 0);
  assert.equal(first.dim, DIM);
  assert.equal(first.videos.length, 2);
  const files = await readdir(join(HOME, 'cache', 'embeddings'));
  assert.deepEqual(files.sort(), ['v1.json', 'v2.json']);
  const doc = JSON.parse(await readFile(join(HOME, 'cache', 'embeddings', 'v1.json'), 'utf8'));
  assert.equal(doc.schema, emb.EMBEDDING_SCHEMA);
  assert.equal(doc.model, 'fake-embed');
  assert.equal(doc.dim, DIM);
  assert.equal(typeof doc.chunks[0].vec, 'string');
  const second = await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fetch });
  assert.equal(second.embedded, 0, 'unchanged chunks are reused');
  assert.equal(second.reused, first.chunks);
  // Change one transcript segment: only the affected transcript chunk is re-embedded.
  await seed('v1', '梯度下降入门', [
    { start: 0, end: 20, text: '学习率太大会导致训练震荡，还会发散' },
    { start: 20, end: 40, text: '学习率太小收敛很慢' },
  ]);
  const third = await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fetch });
  assert.equal(third.embedded, 1, 'only the changed transcript chunk is re-embedded');
  const forced = await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fetch, force: true });
  assert.equal(forced.embedded, forced.chunks);
  // Switching model invalidates the cache even with identical content.
  const other = await vector.ensureEmbeddings({ settings: { ...SETTINGS, embeddingModel: 'fake-embed-2' }, fetchImpl: fakeOllama() });
  assert.equal(other.embedded, other.chunks);
  const docs = await readdir(join(HOME, 'cache', 'embeddings'));
  assert.equal(docs.length, 2);
});

test('ensureEmbeddings: rejects when disabled, respects ids filter and abort', async () => {
  await seed('v1', 'A', [{ start: 0, end: 10, text: '学习率' }]);
  await seed('v2', 'B', [{ start: 0, end: 10, text: '预热' }]);
  await assert.rejects(
    () => vector.ensureEmbeddings({ settings: {} }),
    (e) => errorLike(e).code === 'EMBED_DISABLED'
  );
  const only = await vector.ensureEmbeddings({ settings: SETTINGS, ids: ['v2'], fetchImpl: fakeOllama() });
  assert.equal(only.videos.length, 1);
  assert.equal(only.videos[0]!.id, 'v2');
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => vector.ensureEmbeddings({ settings: SETTINGS, signal: ac.signal, fetchImpl: fakeOllama() }));
});

test('ensureEmbeddings: a full run prunes orphan embedding indexes of deleted videos, an ids-filtered run leaves them alone', async () => {
  await seed('v1', '梯度下降入门', [{ start: 0, end: 20, text: '学习率太大会导致训练震荡' }]);
  await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama() });
  // Simulate a pre-fix delete / crash / manual library removal that leaves a stale index behind.
  await writeFile(join(HOME, 'cache', 'embeddings', 'ghost.json'), JSON.stringify({ schema: emb.EMBEDDING_SCHEMA, id: 'ghost', model: 'fake-embed', chunks: [] }));
  // A library directory with no meta.json (e.g. a crash mid-import) is still a live video: its index must survive.
  await mkdir(join(store.LIB_DIR, 'nometa'), { recursive: true });
  await writeFile(join(HOME, 'cache', 'embeddings', 'nometa.json'), JSON.stringify({ schema: emb.EMBEDDING_SCHEMA, id: 'nometa', model: 'fake-embed', chunks: [] }));
  // ids-filtered rebuild must not drop anything (it only owns the selected videos).
  const partial = await vector.ensureEmbeddings({ settings: SETTINGS, ids: ['v1'], fetchImpl: fakeOllama() });
  assert.equal(partial.orphansRemoved, 0);
  assert.equal((await readdir(join(HOME, 'cache', 'embeddings'))).includes('ghost.json'), true);
  const full = await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama() });
  assert.equal(full.orphansRemoved, 1);
  const left = await readdir(join(HOME, 'cache', 'embeddings'));
  assert.equal(left.includes('ghost.json'), false, 'orphan index is pruned');
  assert.equal(left.includes('v1.json'), true, 'live video index survives');
  assert.equal(left.includes('nometa.json'), true, 'a library dir without meta.json is still live');
  await fs_rm(join(store.LIB_DIR, 'nometa'), { recursive: true, force: true });
  await writeFile(join(HOME, 'cache', 'embeddings', 'nometa.json'), JSON.stringify({ schema: emb.EMBEDDING_SCHEMA, id: 'nometa', model: 'fake-embed', chunks: [] }));
  assert.equal((await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama() })).orphansRemoved, 1, 'index is pruned once the directory is gone');
  // A second full run finds nothing left to prune.
  assert.equal((await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama() })).orphansRemoved, 0);
});

test('loadEmbeddingIndex tolerates a missing or corrupt file', async () => {
  assert.equal(await vector.loadEmbeddingIndex('nope'), null);
  await mkdir(join(HOME, 'cache', 'embeddings'), { recursive: true });
  await writeFile(join(HOME, 'cache', 'embeddings', 'bad.json'), '{oops');
  assert.equal(await vector.loadEmbeddingIndex('bad'), null);
  await writeFile(join(HOME, 'cache', 'embeddings', 'wrong.json'), JSON.stringify({ schema: 'other', chunks: [] }));
  assert.equal(await vector.loadEmbeddingIndex('wrong'), null);
});

test('embedding index cache: repeated reads hit memory, stat changes and rebuilds invalidate it', async () => {
  await seed('cache-v1', '缓存测试', [{ start: 0, end: 20, text: '缓存命中与失效' }]);
  vector.clearEmbeddingIndexCache();
  await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama() });
  vector.clearEmbeddingIndexCache();
  const first = await vector.loadEmbeddingIndex('cache-v1');
  assert.ok(first && first.chunks.length > 0);
  const hitsBefore = vector.embeddingCacheStats().hits;
  const second = await vector.loadEmbeddingIndex('cache-v1');
  assert.equal(second, first, 'second read returns the same cached object');
  assert.ok(vector.embeddingCacheStats().hits > hitsBefore, 'cache hit recorded');
  // A full rebuild with force=true writes a new file (atomic rename -> new inode/ctime): must not return the stale object.
  await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama(), ids: ['cache-v1'], force: true });
  const third = await vector.loadEmbeddingIndex('cache-v1');
  assert.notEqual(third, first, 'rebuilt index is re-read, not the cached object');
  assert.ok(third);
  assert.ok(third.chunks.length > 0);
  // External overwrite (same path, new content) is detected by the stat signature.
  const file = join(HOME, 'cache', 'embeddings', 'cache-v1.json');
  const edited = JSON.parse(await readFile(file, 'utf8'));
  edited.updatedAt = '2000-01-01T00:00:00.000Z';
  edited.note = 'x'.repeat(64);
  await writeFile(file, JSON.stringify(edited));
  const fourth = await vector.loadEmbeddingIndex('cache-v1');
  assert.equal(fourth!.updatedAt, '2000-01-01T00:00:00.000Z', 'edited file content is picked up');
});
/* ------------------------------ hybrid search ------------------------------ */

async function seedIndexed() {
  await seed('v1', '梯度下降入门', [
    { start: 0, end: 20, text: '开场介绍深度学习和梯度下降' },
    { start: 20, end: 40, text: '学习率太大会导致训练震荡，需要调小学习率' },
    { start: 40, end: 60, text: '学习率太小收敛很慢' },
  ]);
  await seed('v2', '预热技巧', [{ start: 0, end: 20, text: 'warmup 预热把学习率逐渐升高，然后余弦衰减' }]);
  await seed('v3', '数据库索引', [{ start: 0, end: 20, text: 'B 加树索引与事务隔离级别' }]);
  await vector.ensureEmbeddings({ settings: SETTINGS, fetchImpl: fakeOllama() });
  kb.clearSearchCache();
}

test('hybridSearch keyword: BM25 over chunks works with no embedding service and no fetch', async () => {
  await seedIndexed();
  const res = await vector.hybridSearch('学习率', { settings: {}, mode: 'keyword', limit: 5 });
  assert.equal(res.mode, 'keyword');
  assert.equal(res.degraded, false);
  assert.ok(res.hits.length >= 1);
  assert.ok(res.hits.every((h) => h.kind && h.id && typeof h.text === 'string'));
  assert.ok(res.hits.some((h) => h.id === 'v1'));
  assert.equal(res.hits[0]!.semantic, null);
  assert.ok(res.hits[0]!.score > 0 && res.hits[0]!.score <= 1);
  assert.equal(res.requestedMode, 'keyword');
  const empty = await vector.hybridSearch('   ', { settings: {}, limit: 5 });
  assert.deepEqual(empty.hits, []);
  assert.equal(empty.reason, 'empty');
});

test('hybridSearch hybrid: fuses cosine + BM25, filters by platform, and returns semantic/lexical scores', async () => {
  await seedIndexed();
  const fetch = fakeOllama();
  const res = await vector.hybridSearch('学习率太大', { settings: SETTINGS, mode: 'auto', limit: 10, fetchImpl: fetch });
  assert.equal(res.mode, 'hybrid');
  assert.equal(res.degraded, false);
  assert.ok(res.hits.length > 0);
  assert.ok(res.hits.some((h) => h.id === 'v1' && h.kind === 'transcript' && h.semantic !== null));
  assert.ok(res.hits.every((h) => h.semantic !== null || h.lexical !== null));
  assert.ok(res.hits[0]!.score >= res.hits[res.hits.length - 1]!.score, 'sorted by fused score');
  const semantic = await vector.hybridSearch('学习率太大了应该怎么办', { settings: SETTINGS, mode: 'semantic', limit: 5, fetchImpl: fetch });
  assert.equal(semantic.mode, 'semantic');
  assert.ok(semantic.hits.every((h) => h.semantic !== null));
  const filtered = await vector.hybridSearch('学习率', { settings: SETTINGS, mode: 'auto', limit: 10, platform: 'youtube', fetchImpl: fetch });
  assert.deepEqual(filtered.hits, []);
  const tagFiltered = await vector.hybridSearch('学习率', { settings: SETTINGS, mode: 'auto', limit: 10, tag: 'nope', fetchImpl: fetch });
  assert.deepEqual(tagFiltered.hits, []);
  const collFiltered = await vector.hybridSearch('学习率', { settings: SETTINGS, mode: 'auto', limit: 10, collection: 'nope', fetchImpl: fetch });
  assert.deepEqual(collFiltered.hits, []);
  const limited = await vector.hybridSearch('学习率', { settings: SETTINGS, limit: 1, fetchImpl: fetch });
  assert.equal(limited.hits.length, 1);
});

test('hybridSearch: a dead Ollama degrades to keyword results with degraded=true and a reason', async () => {
  await seedIndexed();
  const res = await vector.hybridSearch('学习率', { settings: SETTINGS, limit: 5, fetchImpl: fakeOllama({ fail: true }) });
  assert.equal(res.degraded, true);
  assert.equal(res.mode, 'keyword');
  assert.ok(res.hits.length > 0, 'keyword fallback still returns hits');
  assert.ok(res.reason.includes('embedding') || res.reason.length > 0);
  const disabled = await vector.hybridSearch('学习率', { settings: {}, limit: 5 });
  assert.equal(disabled.mode, 'keyword');
  assert.equal(disabled.degraded, false);
  assert.equal(disabled.reason, 'disabled');
});

test('hybridSearch: works before any vector index exists (chunks built on the fly), and semantic mode with empty index returns none', async () => {
  await seed('v1', '梯度下降入门', [{ start: 0, end: 20, text: '学习率太大会导致训练震荡' }]);
  const kw = await vector.hybridSearch('学习率', { settings: {}, mode: 'keyword' });
  assert.ok(kw.hits.length >= 1);
  const sem = await vector.hybridSearch('学习率', { settings: SETTINGS, mode: 'semantic', fetchImpl: fakeOllama() });
  assert.equal(sem.mode, 'semantic');
  assert.deepEqual(sem.hits, []);
});

/* ------------------------------ status ------------------------------ */

test('kbStatus: reports coverage, probe, paths and needsReindex; tolerates offline Ollama', async () => {
  await seedIndexed();
  const before = await vector.kbStatus({ settings: SETTINGS, fetchImpl: fakeOllama() });
  assert.equal(before.totals.videos, 3);
  assert.equal(before.totals.indexedVideos, 3);
  assert.equal(before.totals.embedded, before.totals.chunks);
  assert.equal(before.ready, true);
  assert.equal(before.dim, DIM);
  assert.equal(before.needsReindex.length, 0);
  assert.ok(before.paths.embeddings.endsWith('embeddings'));
  assert.equal(before.videos.length, 3);
  assert.ok(before.videos.every((v) => v.indexed && v.chunks > 0 && v.dim === DIM));
  const offline = await vector.kbStatus({ settings: SETTINGS, fetchImpl: fakeOllama({ fail: true }) });
  assert.equal(offline.ready, false);
  assert.equal(offline.probe.ok, false);
  const disabled = await vector.kbStatus({ settings: {} });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.ready, false);
  const noProbe = await vector.kbStatus({ settings: SETTINGS, probe: false });
  assert.equal(noProbe.probe.error, 'not probed');
  // A new video without an index needs a rebuild.
  await seed('v4', '新视频', [{ start: 0, end: 5, text: '新的内容' }]);
  const stale = await vector.kbStatus({ settings: SETTINGS, fetchImpl: fakeOllama() });
  assert.deepEqual(stale.needsReindex, ['v4']);
  assert.equal(stale.ready, false);
});

test('kbStatus: model mismatch flags every video for reindex', async () => {
  await seedIndexed();
  const st = await vector.kbStatus({ settings: { ...SETTINGS, embeddingModel: 'another-model' }, fetchImpl: fakeOllama({ tags: ['another-model'] }) });
  assert.equal(st.totals.indexedVideos, 0);
  assert.equal(st.needsReindex.length, 3);
  assert.equal(st.ready, false);
});

/* ------------------------------ routes ------------------------------ */

function mkRes(): MockRes {
  const res = new EventEmitter() as MockRes;
  res.status = 0;
  res.headers = {};
  res.body = '';
  res.writableEnded = false;
  res.writeHead = function (s: number, h?: Record<string, string>) {
    res.status = s;
    res.headers = h ?? {};
  };
  res.end = function (b?: unknown) {
    res.body = String(b || '');
    res.writableEnded = true;
    res.emit('close');
  };
  return res;
}

/** Drive a route handler with the lightweight req/res doubles; the handler only reads res/url/settings. */
function routeCtx(parts: { res: MockRes; url: URL; settings: typeof SETTINGS; ctx?: RouteContext['ctx'] }): RouteContext {
  return {
    req: {} as unknown as RouteContext['req'],
    res: parts.res as unknown as RouteContext['res'],
    url: parts.url,
    settings: parts.settings as unknown as RouteContext['settings'],
    ctx: parts.ctx,
  };
}

test('kb routes: GET /kb/status returns index value; GET /kb/search validates q and returns keyword results', async () => {
  await seedIndexed();
  let res = mkRes();
  await routes.kbStatus(routeCtx({ res, url: new URL('http://x/kb/status?probe=0'), settings: SETTINGS, ctx: null }));
  let payload = JSON.parse(res.body);
  assert.equal(payload.ok, true);
  assert.equal(payload.value.totals.videos, 3);
  assert.equal(payload.value.probe.error, 'not probed');
  res = mkRes();
  await routes.kbSearch(routeCtx({ res, url: new URL('http://x/kb/search'), settings: SETTINGS, ctx: null }));
  assert.equal(res.status, 400);
  assert.equal(JSON.parse(res.body).code, 'BAD_REQUEST');
  res = mkRes();
  await routes.kbSearch(routeCtx({ res, url: new URL(`http://x/kb/search?q=${encodeURIComponent('学习率')}&mode=keyword&limit=2`), settings: SETTINGS, ctx: null }));
  payload = JSON.parse(res.body);
  assert.equal(res.status, 200);
  assert.equal(payload.ok, true);
  assert.equal(payload.value.query, '学习率');
  assert.equal(payload.value.mode, 'keyword');
  assert.ok(payload.value.hits.length >= 1 && payload.value.hits.length <= 2);
  res = mkRes();
  await routes.kbSearch(routeCtx({ res, url: new URL(`http://x/kb/search?q=${encodeURIComponent('学习率')}&keywordOnly=1`), settings: SETTINGS, ctx: null }));
  assert.equal(JSON.parse(res.body).value.mode, 'keyword');
});

/* ------------------------------ semantic retrieval + ask-all ------------------------------ */

test('retrieveCrossSources: semantic-first when embedding is configured; returns the same source shape', async () => {
  await seedIndexed();
  const sem = await ask.retrieveCrossSources('学习率太大会怎么样', { settings: SETTINGS, fetchImpl: fakeOllama(), topK: 2, perVideo: 2 });
  assert.ok(sem.sources.length >= 1);
  assert.equal(sem.sources[0]!.label, 1);
  assert.equal(sem.sources[0]!.id, 'v1');
  assert.ok(sem.sources[0]!.segments.length >= 1);
  assert.ok(
    sem.sources[0]!.segments.some((g) => g.text.includes('学习率')),
    'the 学习率 transcript window is retained'
  );
  assert.deepEqual(sem.sources[0]!.matchedTerms, []);
  assert.equal((sem.sources[0]!.score ?? 0) > 0.3, true);
  const semRetrieval = sem.retrieval;
  assert.ok(semRetrieval && semRetrieval.mode === 'semantic');
});

test('retrieveCrossSources: falls back to lexical when the embedding call fails, keeping the old contract', async () => {
  await seedIndexed();
  const res = await ask.retrieveCrossSources('学习率', { settings: SETTINGS, fetchImpl: fakeOllama({ fail: true }) });
  assert.ok(res.sources.length >= 1);
  assert.equal(res.retrieval, undefined, 'lexical result keeps the original shape');
  // No settings => keyword path unchanged.
  const plain = await ask.retrieveCrossSources('学习率');
  assert.ok(plain.sources.length >= 1);
  assert.equal(plain.retrieval, undefined);
});

test('opAskAll: reports semantic retrieval mode; falls back with a log when the embedding service is down', async () => {
  await seedIndexed();
  const calls: LlmCall[] = [];
  const ctx = {
    llm: {
      stream(options: LlmCall) {
        calls.push(options);
        return (async function* () {
          yield { type: 'text-delta', text: '学习率太大会震荡 [#1 00:25]。' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
  const logs: string[] = [];
  // Semantic path needs a fetch with the fake Ollama; global fetch is stubbed for this test.
  const realFetch = globalThis.fetch;
  globalThis.fetch = fakeOllama() as unknown as typeof globalThis.fetch;
  try {
    const ok = (await ops.opAskAll({ question: '学习率太大会怎么样' }, { settings: SETTINGS, log: (m: string) => logs.push(m), ctx })) as AskAllResult;
    assert.equal(ok.retrieval.mode, 'semantic');
    assert.ok(ok.retrieval.model);
    assert.ok(ok.sources.length >= 1);
    assert.ok(calls.length === 1);
  } finally {
    globalThis.fetch = fakeOllama({ fail: true }) as unknown as typeof globalThis.fetch;
  }
  try {
    const fallback = (await ops.opAskAll({ question: '学习率' }, { settings: SETTINGS, log: (m: string) => logs.push(m), ctx })) as AskAllResult;
    assert.equal(fallback.retrieval.mode, 'keyword');
    assert.ok(
      logs.some((l) => l.includes('回退')),
      'fallback is logged'
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('opReindex: rebuilds the embedding index through a cancellable job and rejects when disabled', async () => {
  await seedIndexed();
  const realFetch = globalThis.fetch;
  const logs: string[] = [];
  let progress: JobProgress | null = null;
  try {
    await assert.rejects(() => ops.opReindex({}, { settings: {}, log: () => {} }), /未启用/);
    globalThis.fetch = fakeOllama() as unknown as typeof globalThis.fetch;
    const out = await ops.opReindex(
      { force: true },
      {
        settings: SETTINGS,
        log: (m: string) => logs.push(m),
        setProgress: (p: JobProgress) => {
          progress = p;
        },
      }
    );
    assert.equal(out.chunks, out.embedded);
    assert.ok(out.chunks > 0);
    assert.equal(progress!.phaseKey, 'progress.phase.reindex');
    assert.ok(logs.some((l) => l.includes('重建')));
  } finally {
    globalThis.fetch = realFetch;
  }
});

/* ------------------------------ embedding settings ------------------------------ */

test('embedding settings: validation accepts ollama/off + http(s) URL and rejects bad values', () => {
  assert.equal(validateSettingsPatch({ embeddingProvider: 'ollama' }), null);
  assert.equal(validateSettingsPatch({ embeddingProvider: 'off', embeddingBaseUrl: 'http://127.0.0.1:11434', embeddingModel: 'qwen3-embedding:0.6b' }), null);
  assert.match(validateSettingsPatch({ embeddingProvider: 'openai' }) ?? '', /embeddingProvider/);
  assert.match(validateSettingsPatch({ embeddingBaseUrl: 'ftp://x' }) ?? '', /embeddingBaseUrl/);
  assert.match(validateSettingsPatch({ embeddingModel: 'a b' }) ?? '', /embeddingModel/);
  assert.match(validateSettingsPatch({ embeddingModel: 'x'.repeat(201) }) ?? '', /embeddingModel/);
});

test('embedding settings: normalizeSettings round-trips embedding fields for schema 2 and 3', async () => {
  const st = await import('../../src/host/settings/settings.ts');
  const v3 = st.normalizeSettings({ schema: 3, embedding: { provider: 'off', baseUrl: 'http://h:11434', model: 'm1' } });
  assert.equal(v3.embeddingProvider, 'off');
  assert.equal(v3.embeddingBaseUrl, 'http://h:11434');
  assert.equal(v3.embeddingModel, 'm1');
  const def = st.normalizeSettings({ schema: 3 });
  assert.equal(def.embeddingProvider, 'ollama');
  assert.equal(def.embeddingBaseUrl, 'http://127.0.0.1:11434');
  assert.equal(def.embeddingModel, 'qwen3-embedding:0.6b');
  const legacy = st.normalizeSettings({ schema: 2, embedding: { provider: 'ollama', model: 'm2' } });
  assert.equal(legacy.embeddingProvider, 'ollama');
  assert.equal(legacy.embeddingModel, 'm2');
  assert.ok(st.HTTP_WRITABLE_SETTINGS.includes('embeddingProvider'));
  assert.ok(st.HTTP_WRITABLE_SETTINGS.includes('embeddingBaseUrl'));
  assert.ok(st.HTTP_WRITABLE_SETTINGS.includes('embeddingModel'));
});
