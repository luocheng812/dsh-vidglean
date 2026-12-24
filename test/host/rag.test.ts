import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LlmStreamOptions, TranscriptSegment } from '../../src/host/shared/types.ts';
import { errorLike } from '../../src/host/shared/errors.ts';

const HOME = await mkdtemp(join(tmpdir(), 'vg-rag-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});
const ask = await import('../../src/host/ai/ask.ts');
const sum = await import('../../src/host/ai/summarize.ts');
const chunks = await import('../../src/host/ai/chunks.ts');
const prompts = await import('../../src/host/ai/prompts.ts');

const ROUTE = { provider: 'p', model: 'm' };

function seg(start: number, end: number, text: string): TranscriptSegment {
  return { start, end, text };
}

type StreamOptions = LlmStreamOptions;

type Responder = string | ((options: StreamOptions, index: number) => string);

interface ChunkDigest {
  summary: string;
}

interface ChunkCache {
  promptVersion: string;
  signature: string;
  chunks: ChunkDigest[];
}

/** Fake ctx.llm.stream: records every request, yields the provided text in chunks. */
function fakeCtx(responder: Responder) {
  const calls: StreamOptions[] = [];
  return {
    calls,
    llm: {
      stream(options: StreamOptions) {
        calls.push(options);
        const text = typeof responder === 'function' ? responder(options, calls.length - 1) : responder;
        return (async function* () {
          yield { type: 'text-delta', text };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
}

const META = { id: 'rag-video', title: 'RAG 测试视频', author: '测试作者', duration: 400 };
const TRANSCRIPT = {
  segments: [
    seg(0, 20, '开场闲聊，没有重点'),
    seg(20, 40, '矩阵乘法的定义是行乘列再求和'),
    seg(40, 60, '梯度下降需要设置合适的学习率'),
    seg(60, 80, '学习率太大会震荡，太小则收敛慢'),
    seg(80, 100, '这里有 2024 年的一个基准测试数字 0.87'),
    seg(100, 120, '最后提到矩阵乘法在 GPU 上的实现'),
  ],
};

beforeEach(async () => {
  await rm(join(HOME, 'cache'), { recursive: true, force: true });
  await rm(join(HOME, 'library'), { recursive: true, force: true });
});

test('rankSegments: BM25-lite prefers rare-term hit and normalises length; returns chronologically', () => {
  const segs = [seg(0, 10, '矩阵 矩阵 矩阵 的 内容 很多 废话 很多 废话'), seg(10, 20, '这里短句只提矩阵'), seg(20, 30, '完全不相关的句子'), seg(30, 40, '梯度下降 与 矩阵')];
  const top = ask.rankSegments(segs, '矩阵', 3);
  assert.equal(top.length, 3);
  assert.deepEqual(
    top.map((s) => s.start),
    [0, 10, 30]
  );
  for (const s of top) assert.ok(s.score > 0);
  // BM25 length normalisation: equal term frequency, shorter segment wins
  const byLen = ask.rankSegments([seg(0, 10, `矩阵 ${'填充 '.repeat(12)}矩阵`), seg(10, 20, '矩阵 矩阵')], '矩阵', 2);
  assert.deepEqual(
    byLen.map((s) => s.start),
    [0, 10],
    'top results come back chronologically'
  );
  assert.ok(byLen.find((s) => s.start === 10)!.score > byLen.find((s) => s.start === 0)!.score, 'shorter segment with same term frequency should score higher');
  // IDF: a rare term outranks a frequent one that appears many times in one long segment
  const byIdf = ask.rankSegments(
    [seg(0, 10, '矩阵 矩阵 矩阵 矩阵 矩阵 矩阵 矩阵'), seg(10, 20, '矩阵 梯度 其他 其他 其他 其他 其他 其他 其他 其他 其他 其他 其他 其他'), seg(20, 30, '矩阵 其他 其他')],
    '矩阵 梯度',
    3
  );
  assert.deepEqual(
    byIdf.map((s) => s.start),
    [0, 10, 20],
    'all matches sorted by time'
  );
  assert.ok(byIdf.find((s) => s.start === 10)!.score > byIdf.find((s) => s.start === 0)!.score, 'rare-term segment should score highest');
  const byIdfTop = ask.rankSegments(
    [seg(0, 10, '矩阵 矩阵 矩阵 矩阵 矩阵 矩阵 矩阵'), seg(10, 20, '矩阵 梯度 其他 其他 其他 其他 其他 其他 其他 其他 其他 其他 其他 其他')],
    '矩阵 梯度',
    1
  );
  assert.equal(byIdfTop[0]!.start, 10, 'limit=1 must keep the highest BM25 score, not the earliest segment');
});

test('rankSegments: zero match returns [] (no fallback to earliest segments); stopword-only returns []', () => {
  assert.deepEqual(ask.rankSegments(TRANSCRIPT.segments, '量子纠缠'), []);
  assert.deepEqual(ask.rankSegments(TRANSCRIPT.segments, '如何为什么'), []);
  assert.deepEqual(ask.rankSegments(TRANSCRIPT.segments, ''), []);
  assert.deepEqual(ask.rankSegments([], '矩阵'), []);
  assert.deepEqual(ask.rankSegments(TRANSCRIPT.segments, '矩阵', 0), []);
});

test('rankSegments: numeric and explicit timecode bonuses', () => {
  const numeric = ask.rankSegments(TRANSCRIPT.segments, '2024 基准');
  assert.equal(numeric.length, 1);
  assert.equal(numeric[0]!.start, 80);
  const byTime = ask.rankSegments(TRANSCRIPT.segments, '学习率 01:10');
  assert.ok(
    byTime.some((s) => s.start === 60),
    'explicit timecode 01:10 should hit the 60-80s segment'
  );
  const noTime = ask.rankSegments(TRANSCRIPT.segments, '学习率');
  assert.ok(byTime.find((s) => s.start === 60)!.score > noTime.find((s) => s.start === 60)!.score);
});

test('citationsFromAnswer: extracts only [mm:ss] actually in the answer and maps to segments', () => {
  const answer = '矩阵乘法是行乘列求和 [00:25]。学习率太大震荡 [01:05]。再次提到 [00:25]，以及 [06:30]。无效格式 [99] 不算。';
  const cites = ask.citationsFromAnswer(answer, TRANSCRIPT.segments);
  assert.equal(cites.length, 2);
  assert.deepEqual(
    cites.map((c) => c.t),
    [20, 60]
  );
  assert.equal(cites[0]?.text, TRANSCRIPT.segments[1]?.text.slice(0, 120));
  assert.equal(cites[0]?.end, 40);
  assert.deepEqual(Object.keys(cites[0] ?? {}).sort(), ['end', 't', 'text']);
  assert.deepEqual(ask.citationsFromAnswer('没有任何时间戳的回答', TRANSCRIPT.segments), []);
  assert.deepEqual(ask.citationsFromAnswer('[00:10] 但片段列表为空', []), []);
  // h:mm:ss supported
  const longSegs = [seg(3660, 3690, '一小时零一分的内容')];
  const c2 = ask.citationsFromAnswer('看看 [1:01:05]', longSegs);
  assert.equal(c2.length, 1);
  assert.equal(c2[0]!.t, 3660);
});

test('answerQuestion: zero hit never calls the LLM, returns honest text + empty citations/retrieved', async () => {
  const ctx = fakeCtx('不应被调用');
  const res = await ask.answerQuestion(ctx, ROUTE, { meta: META, transcript: TRANSCRIPT, question: '量子纠缠是什么', sessionId: 's1' });
  assert.equal(ctx.calls.length, 0);
  assert.deepEqual(res.citations, []);
  assert.deepEqual(res.retrieved, []);
  assert.match(res.text, /没有明显提到/);
  assert.equal(typeof res.text, 'string');
});

test('answerQuestion: retrieves BM25 top <=10, returns retrieved with score, citations from answer timestamps, and keeps text', async () => {
  const answer = '矩阵乘法把行和列相乘再求和 [00:25]；GPU 实现见 [01:45]。';
  const ctx = fakeCtx(answer);
  const res = await ask.answerQuestion(ctx, ROUTE, { meta: META, transcript: TRANSCRIPT, question: '矩阵乘法 GPU', sessionId: 's2' });
  assert.equal(ctx.calls.length, 1);
  assert.equal(res.text, answer);
  assert.ok(Array.isArray(res.retrieved) && res.retrieved.length >= 1 && res.retrieved.length <= 10);
  assert.ok(res.retrieved.every((s) => typeof s.score === 'number' && s.score > 0));
  assert.ok(res.retrieved.some((s) => s.start === 100));
  // retrieved chronological
  assert.deepEqual(
    res.retrieved.map((s) => s.start),
    [...res.retrieved.map((s) => s.start)].sort((a, b) => a - b)
  );
  const prompt = ctx.calls[0]!.messages[0]!.content[0]!.text!;
  assert.ok(prompt.includes('[00:20]') && prompt.includes('[01:40]'));
  assert.ok(prompt.includes('矩阵乘法的定义'));
  assert.deepEqual(
    res.citations.map((c) => c.t),
    [20, 100]
  );
  assert.equal(res.citations[0]?.text, TRANSCRIPT.segments[1]?.text);
});

test('answerQuestion: answer with no timestamps yields citations=[] while still returning text and retrieved', async () => {
  const ctx = fakeCtx('一个没有任何时间戳引用的回答。');
  const res = await ask.answerQuestion(ctx, ROUTE, { meta: META, transcript: TRANSCRIPT, question: '学习率', sessionId: 's3' });
  assert.equal(ctx.calls.length, 1);
  assert.deepEqual(res.citations, []);
  assert.ok(res.retrieved.length >= 2);
  assert.equal(res.text, '一个没有任何时间戳引用的回答。');
});

test('answerQuestion: abort before retrieval throws AbortError without calling the LLM', async () => {
  const ac = new AbortController();
  ac.abort();
  const ctx = fakeCtx('x');
  await assert.rejects(
    () => ask.answerQuestion(ctx, ROUTE, { meta: META, transcript: TRANSCRIPT, question: '矩阵', signal: ac.signal }),
    (e) => errorLike(e).name === 'AbortError'
  );
  assert.equal(ctx.calls.length, 0);
});

/* -------------------------- chunking + long-video summary -------------------------- */

function longTranscript(n = 60, textLen = 1000) {
  const segments: TranscriptSegment[] = [];
  for (let i = 0; i < n; i++) segments.push(seg(i * 10, i * 10 + 9, `第${i}段 ${'知'.repeat(textLen)}`));
  return { language: 'zh', duration: n * 10, segments };
}

test('chunkTranscript: every chunk <= maxChars, keeps timestamps and time ranges, covers all segments', () => {
  const tr = longTranscript();
  const cs = chunks.chunkTranscript(tr, { maxChars: 40000 });
  assert.ok(cs.length >= 2);
  for (const c of cs) {
    assert.ok(c.chars <= 40000, `chunk chars=${c.chars}`);
    assert.ok(c.text.startsWith('['));
    assert.ok(c.end >= c.start);
  }
  assert.equal(cs[0]?.start, 0);
  assert.equal(cs[cs.length - 1]?.end, tr.segments[tr.segments.length - 1]!.end);
  assert.equal(
    cs.reduce((a, c) => a + c.segments, 0),
    tr.segments.length
  );
  assert.equal(chunks.transcriptNeedsChunking(tr), true);
  assert.equal(chunks.transcriptNeedsChunking({ segments: [seg(0, 1, '短')] }), false);
  // an enormous single segment is split across chunks, not overflowing
  const huge = { segments: [seg(0, 10, '字'.repeat(90000))] };
  const hs = chunks.chunkTranscript(huge, { maxChars: 40000 });
  assert.ok(hs.length >= 3);
  for (const c of hs) assert.ok(c.chars <= 40000);
  assert.ok(hs.every((c) => c.start === 0 && c.end === 10));
});

test('summarize: short transcript keeps the single-call legacy path and uses SUMMARY_SYSTEM', async () => {
  const tr = { segments: [seg(0, 5, '短转写内容')] };
  const ctx = fakeCtx('## 一句话总结\n短');
  const out = await sum.summarize(ctx, ROUTE, { meta: { ...META, id: 'short1' }, transcript: tr, sessionId: 'vidglean-short1' });
  assert.equal(ctx.calls.length, 1);
  assert.equal(out, '## 一句话总结\n短');
  assert.equal(ctx.calls[0]!.system, prompts.SUMMARY_SYSTEM);
  assert.ok(ctx.calls[0]!.messages[0]!.content[0]!.text!.includes('短转写内容'));
});

test('summarize: long transcript map-reduce calls chunks then reduce, progress reports {chunk,total}, cache reuses chunk summaries', async () => {
  const tr = longTranscript();
  const id = 'long1';
  const meta = { ...META, id };
  const ctx = fakeCtx((options, i) => {
    if (options.system === prompts.SUMMARY_CHUNK_SYSTEM) return `- [00:00] 分块摘要 ${i}`;
    return '## 一句话总结\n最终总结';
  });
  const progress: Array<{ chunk: number; total: number }> = [];
  const logs: string[] = [];
  const out = await sum.summarize(ctx, ROUTE, {
    meta,
    transcript: tr,
    sessionId: `vidglean-${id}`,
    log: (m: string) => {
      logs.push(m);
    },
    onProgress: (p: { chunk: number; total: number }) => progress.push(p),
  });
  assert.equal(out, '## 一句话总结\n最终总结');
  const total = chunks.chunkTranscript(tr, { maxChars: CHUNK_MAX_CHARS_FOR_TEST() }).length;
  assert.ok(total >= 2);
  assert.equal(ctx.calls.length, total + 1);
  // first `total` calls are chunk summaries, the last is the reduce over all chunk digests
  for (let i = 0; i < total; i++) {
    assert.equal(ctx.calls[i]!.system, prompts.SUMMARY_CHUNK_SYSTEM);
    assert.equal(ctx.calls[i]!.maxTokens, 1600);
  }
  assert.equal(ctx.calls[total]!.system, prompts.SUMMARY_REDUCE_SYSTEM);
  const reducePrompt = ctx.calls[total]!.messages[0]!.content[0]!.text!;
  assert.ok(reducePrompt.includes('分块摘要 0'));
  assert.ok(reducePrompt.includes(`共 ${tr.segments.length} 段`));
  assert.ok(reducePrompt.includes(`1 / ${total}`) || reducePrompt.includes(`第 1 / ${total}`));
  assert.deepEqual(
    progress,
    Array.from({ length: total }, (_, i) => ({ chunk: i + 1, total }))
  );
  assert.ok(logs.length >= total);
  // cache written under <DATA_ROOT>/cache/<id>/chunk-summaries.json with signature + promptVersion
  const cacheFile = sum.chunkSummariesPath(id);
  assert.ok(cacheFile.includes(join('cache', id, 'chunk-summaries.json')));
  const cache = JSON.parse(await readFile(cacheFile, 'utf8')) as ChunkCache;
  assert.equal(cache.promptVersion, sum.PROMPT_VERSION);
  assert.equal(cache.signature, `${chunks.transcriptSignature(tr)}+${chunks.chunkHash(prompts.metaBlock(meta))}`);
  assert.equal(cache.chunks.length, total);
  assert.ok(cache.chunks.every((c) => c.summary.startsWith('- [00:00] 分块摘要')));

  // Second run: every chunk summary comes from cache; only the reduce call hits the LLM.
  const ctx2 = fakeCtx('## 一句话总结\n第二次总结');
  const out2 = await sum.summarize(ctx2, ROUTE, { meta, transcript: tr, sessionId: `vidglean-${id}` });
  assert.equal(ctx2.calls.length, 1);
  assert.equal(ctx2.calls[0]!.system, prompts.SUMMARY_REDUCE_SYSTEM);
  assert.equal(out2, '## 一句话总结\n第二次总结');
  assert.ok(ctx2.calls[0]!.messages[0]!.content[0]!.text!.includes('分块摘要 0'));
});

function CHUNK_MAX_CHARS_FOR_TEST() {
  return chunks.CHUNK_MAX_CHARS;
}

test('summarize: corrupt chunk cache is tolerated and rebuilt', async () => {
  const tr = longTranscript();
  const id = 'corrupt1';
  const meta = { ...META, id };
  const cacheFile = sum.chunkSummariesPath(id);
  await mkdir(join(HOME, 'cache', id), { recursive: true });
  await writeFile(cacheFile, '{ not valid json !!!');
  const ctx = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 新摘要' : '最终'));
  const out = await sum.summarize(ctx, ROUTE, { meta, transcript: tr, sessionId: 's' });
  assert.equal(out, '最终');
  assert.ok(ctx.calls.length >= 3);
  const cache = JSON.parse(await readFile(cacheFile, 'utf8')) as ChunkCache;
  assert.ok(cache.chunks.length >= 2);
  assert.ok(cache.chunks.every((c) => c.summary === '- [00:00] 新摘要'));
  // wrong promptVersion is also a miss
  const ctx2 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 再摘要' : '最终2'));
  await writeFile(cacheFile, JSON.stringify({ ...cache, promptVersion: 'other-version' }));
  await sum.summarize(ctx2, ROUTE, { meta, transcript: tr, sessionId: 's' });
  assert.ok(ctx2.calls.length >= 3);
});

test('summarize: changed transcript signature invalidates chunk cache; partial cache survives an abort', async () => {
  const tr = longTranscript();
  const id = 'invalidate1';
  const meta = { ...META, id };
  const ctx = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 原摘要' : '最终'));
  await sum.summarize(ctx, ROUTE, { meta, transcript: tr, sessionId: 's' });
  const firstCalls = ctx.calls.length;
  assert.ok(firstCalls >= 3);
  // change a segment: signature differs -> every chunk is regenerated
  const tr2 = { ...tr, segments: tr.segments.map((s, i) => (i === 0 ? { ...s, text: `${s.text} 改` } : s)) };
  const ctx2 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 改后摘要' : '最终改'));
  await sum.summarize(ctx2, ROUTE, { meta, transcript: tr2, sessionId: 's' });
  assert.equal(ctx2.calls.length, firstCalls);
  // abort after the first chunk finished: that chunk is already cached, the rest do not run
  const id2 = 'abort1';
  const meta2 = { ...META, id: id2 };
  const ac = new AbortController();
  const ctx3 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 第一块' : '最终'));
  await assert.rejects(
    () => sum.summarize(ctx3, ROUTE, { meta: meta2, transcript: tr, signal: ac.signal, sessionId: 's', onProgress: (p: { chunk: number }) => p.chunk === 1 && ac.abort() }),
    (e) => errorLike(e).name === 'AbortError' || errorLike(e).code === 'ABORTED'
  );
  assert.equal(ctx3.calls.length, 1, 'must not run remaining chunks after abort');
  const partial = JSON.parse(await readFile(sum.chunkSummariesPath(id2), 'utf8')) as ChunkCache;
  assert.equal(partial.chunks.length, 1);
  assert.equal(partial.chunks[0]!.summary, '- [00:00] 第一块');
  // resume: only the remaining chunks are generated, cached first chunk is reused
  const ctx4 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 续跑摘要' : '最终'));
  await sum.summarize(ctx4, ROUTE, { meta: meta2, transcript: tr, sessionId: 's' });
  assert.equal(ctx4.calls.length, firstCalls - 1, 'remaining chunks + reduce only');
  const resumed = JSON.parse(await readFile(sum.chunkSummariesPath(id2), 'utf8')) as ChunkCache;
  assert.equal(resumed.chunks.length, chunks.chunkTranscript(tr).length);
  assert.equal(resumed.chunks[0]!.summary, '- [00:00] 第一块');
});

test('summarize: already-aborted signal makes no LLM call', async () => {
  const ac = new AbortController();
  ac.abort();
  const ctx = fakeCtx('x');
  await assert.rejects(
    () => sum.summarize(ctx, ROUTE, { meta: META, transcript: longTranscript(), signal: ac.signal }),
    (e) => errorLike(e).name === 'AbortError'
  );
  assert.equal(ctx.calls.length, 0);
});

test('promptVersion is exported from both summarize.js and chunks.js and matches', () => {
  assert.equal(typeof sum.PROMPT_VERSION, 'string');
  assert.equal(sum.promptVersion, sum.PROMPT_VERSION);
  assert.equal(chunks.PROMPT_VERSION, sum.PROMPT_VERSION);
  assert.equal(chunks.promptVersion, sum.PROMPT_VERSION);
});
