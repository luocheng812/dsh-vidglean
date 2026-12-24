import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-long-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});

const chunks = await import('../../src/host/ai/chunks.ts');
const prompts = await import('../../src/host/ai/prompts.ts');
const notesMod = await import('../../src/host/ai/notes.ts');
const cardsMod = await import('../../src/host/ai/cards.ts');
const quizMod = await import('../../src/host/ai/quiz.ts');
const sum = await import('../../src/host/ai/summarize.ts');

const ROUTE = { provider: 'p', model: 'm' };
const opsMod = await import('../../src/host/ops.ts');
const storeMod = await import('../../src/host/library/store.ts');
const { registerAdapter, unregisterAdapter } = await import('../../src/host/media/adapters.ts');
import { errorLike } from '../../src/host/shared/errors.ts';
import type { Card, LlmChunk, LlmRoute, LlmStreamOptions, Notes, QuizItem, TaskContext, Transcript, TranscriptSegment, VideoMeta } from '../../src/host/shared/types.ts';

type TestLlmOptions = Omit<LlmStreamOptions, 'messages'> & {
  messages: [{ role: string; content: [{ type: string; text: string }] }];
};
type Responder = string | Error | ((options: TestLlmOptions, index: number) => string | Error);
interface FakeCtx extends TaskContext {
  calls: TestLlmOptions[];
  llm: { stream(options: LlmStreamOptions): AsyncGenerator<LlmChunk> };
}
interface ChunkInfo {
  index: number;
  total: number;
  start: number;
  end: number;
  text: string;
}
interface ChunkProgress {
  chunk: number;
  total: number;
}
interface NotesCache {
  schema: string;
  promptVersion: string;
  chunkChars: number;
  signature: string;
  transcriptSignature: string;
  chunks: Array<{ hash: string; start: number; value: string }>;
}
type ChunkQuizItem = Omit<QuizItem, 'type'> & { type: string };
type ChunkCard = Partial<Card>;

function seg(start: number, end: number, text: string): TranscriptSegment {
  return { start, end, text };
}

/** Fake ctx.llm.stream: records every request and yields a responder-provided text (or throws). */
function fakeCtx(responder: Responder): FakeCtx {
  const calls: TestLlmOptions[] = [];
  return {
    calls,
    llm: {
      stream(options: LlmStreamOptions) {
        const narrow = options as TestLlmOptions;
        calls.push(narrow);
        const idx = calls.length - 1;
        const text: string | Error = typeof responder === 'function' ? responder(narrow, idx) : responder;
        return (async function* () {
          if (text instanceof Error) throw text;
          yield { type: 'text-delta', text: String(text) };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
}

const META: VideoMeta = { id: 'lv-video', title: '长视频测试', author: '测试作者', duration: 2400 };

/** Long transcript: 120 segments x ~900 chars -> notes ~3, cards ~4, quiz ~4 chunks. */
function longTranscript(count = 120, fill = 900, middleAt = 60): Transcript {
  const segments: TranscriptSegment[] = [];
  for (let i = 0; i < count; i++) {
    const marker = i === middleAt ? ' 中部关键标记MID ' : ' ';
    segments.push(seg(i * 20, i * 20 + 19, `第${i}段${marker}${'知'.repeat(fill)} 结尾术语T${i}。`));
  }
  return { language: 'zh', duration: count * 20, segments };
}

function shortTranscript(): Transcript {
  return {
    language: 'zh',
    duration: 120,
    segments: [seg(0, 10, '开场：这节课讲梯度下降'), seg(10, 20, '学习率太大就会震荡'), seg(20, 30, '学习率太小收敛很慢'), seg(30, 40, '总结：先设 0.01 再调小')],
  };
}

/** Parse [mm:ss] / [h:mm:ss] back to seconds. */
function toSec(text: string): number {
  return text.split(':').reduce((a: number, x: string) => a * 60 + Number(x), 0);
}

/** Extract chunk index / start / end from a map-phase prompt. */
function chunkInfo(options: TestLlmOptions): ChunkInfo {
  const text = options.messages[0].content[0].text;
  const m = /第 (\d+) \/ (\d+) 块，覆盖时间 \[([^\]]+)\]–\[([^\]]+)\]/.exec(text);
  if (!m) throw new Error(`no chunk info in prompt: ${text.slice(0, 200)}`);
  return { index: Number(m[1]), total: Number(m[2]), start: toSec(m[3]!), end: toSec(m[4]!), text };
}

/** First transcript line of a map prompt (used for a real evidence quote). */
function firstQuote(promptText: string): string {
  const line = promptText.split('\n').find((l) => l.startsWith('[') && l.includes('] '))!;
  return line.slice(line.indexOf('] ') + 2, line.indexOf('] ') + 2 + 30);
}

function chunkNotes(info: ChunkInfo): Notes {
  return {
    title: `第${info.index}块主题`,
    overview: `第${info.index}块概述`,
    chapters: [
      {
        start: info.start,
        title: `第${info.index}章`,
        summary: `第${info.index}章摘要`,
        points: [{ title: `知识点${info.index}`, detail: `第${info.index}块要点`, evidence: [{ t: info.start, quote: firstQuote(info.text) }] }],
      },
    ],
    concepts: [{ term: `术语${info.index}`, meaning: `含义${info.index}`, t: info.start }],
    formulas: [{ name: `公式${info.index}`, value: `v${info.index}`, note: '', t: info.start }],
    tips: [`第${info.index}块易错点`],
    takeaways: [`第${info.index}块结论`],
  };
}

function finalNotes(transcript: Transcript): Notes {
  return {
    title: '全片总主题',
    overview: '全片总览',
    chapters: [
      { start: 0, title: '终章', summary: '总结', points: [{ title: '终章要点', detail: '概括', evidence: [{ t: 0, quote: transcript.segments[0]!.text.slice(0, 20) }] }] },
    ],
    concepts: [{ term: '梯度下降', meaning: '优化方法', t: 0 }],
    formulas: [],
    tips: ['先小步试学习率'],
    takeaways: ['先设 0.01'],
  };
}

function chunkCards(info: ChunkInfo): ChunkCard[] {
  const out: ChunkCard[] = [];
  for (let i = 0; i < 5; i++) {
    out.push({ q: `第${info.index}块问题${i}`, a: `答案${i}`, t: info.start + i, tag: `t${info.index}` });
  }
  // one duplicate inside the same chunk is dropped by the merge
  out.push({ q: `第${info.index}块问题0`, a: '重复', t: info.start, tag: 'dup' });
  // one invalid item is dropped
  out.push({ q: '缺答案', a: '', t: info.start });
  return out;
}

function chunkQuiz(info: ChunkInfo): ChunkQuizItem[] {
  const out: ChunkQuizItem[] = [];
  for (let i = 0; i < 5; i++) {
    out.push(
      i === 0
        ? { q: `第${info.index}块选择题${i}`, type: 'choice', options: ['A.1', 'B.2'], answer: 'A', explain: `解析${i}`, t: info.start + i }
        : { q: `第${info.index}块简答题${i}`, type: 'weird', options: [], answer: `参考答案${i}`, explain: `解析${i}`, t: info.start + i }
    );
  }
  out.push({ q: `第${info.index}块选择题0`, type: 'choice', options: ['A.1'], answer: 'A', explain: '重复题', t: info.start });
  out.push({ q: '无答案', type: 'short', options: [], answer: '', explain: '', t: 0 });
  return out;
}

beforeEach(async () => {
  await rm(join(HOME, 'cache'), { recursive: true, force: true });
});

/* ------------------------------- budgets + helpers ------------------------------- */

test('long-video budgets: chunk limits split above each single-shot budget and stay within the limit', () => {
  const tr = longTranscript();
  assert.equal(chunks.NOTES_INPUT_BUDGET, 52000);
  assert.equal(chunks.CARDS_INPUT_BUDGET, 42000);
  assert.equal(chunks.QUIZ_INPUT_BUDGET, 36000);
  for (const [budget, maxChars] of [
    [chunks.NOTES_INPUT_BUDGET, chunks.NOTES_CHUNK_MAX_CHARS],
    [chunks.CARDS_INPUT_BUDGET, chunks.CARDS_CHUNK_MAX_CHARS],
    [chunks.QUIZ_INPUT_BUDGET, chunks.QUIZ_CHUNK_MAX_CHARS],
  ] as [number, number][]) {
    assert.equal(chunks.transcriptNeedsChunking(tr, budget), true);
    const cs = chunks.chunkTranscript(tr, { maxChars });
    assert.ok(cs.length >= 2, `must split: ${maxChars}`);
    for (const c of cs) assert.ok(c.chars <= maxChars, `chars=${c.chars} > ${maxChars}`);
    assert.equal(
      cs.reduce((a, c) => a + c.segments, 0),
      tr.segments.length
    );
    assert.ok(cs[0]!.text.includes('第0段'));
    assert.ok(cs.some((c) => c.text.includes('中部关键标记MID')));
    assert.ok(cs[cs.length - 1]!.text.includes(`第${tr.segments.length - 1}段`));
  }
});

test('dedupeBy / dedupeKey / capEvenly keep order, normalise text, and always cover first+last', () => {
  assert.equal(chunks.dedupeKey(' 学习率，太大！ '), chunks.dedupeKey('学习率太大'));
  const deduped = chunks.dedupeBy([{ k: 'A' }, { k: 'a' }, { k: '' }, { k: 'b' }, { k: 'A!' }], (x) => chunks.dedupeKey(x.k));
  assert.deepEqual(
    deduped.map((x) => x.k),
    ['A', 'b']
  );
  const list = Array.from({ length: 100 }, (_, i) => i);
  const capped = chunks.capEvenly(list, 20);
  assert.equal(capped.length, 20);
  assert.equal(capped[0], 0);
  assert.equal(capped[capped.length - 1], 99);
  assert.ok(
    capped.some((x) => x > 30 && x < 70),
    'must keep middle items'
  );
  assert.deepEqual(chunks.capEvenly([1, 2, 3], 20), [1, 2, 3]);
  assert.deepEqual(chunks.capEvenly(list, 1), [0]);
});

/* ------------------------------- short legacy paths ------------------------------- */

test('notes: short transcript keeps single-call legacy path, uses NOTES_SYSTEM, works without onProgress', async () => {
  const tr = shortTranscript();
  const ctx = fakeCtx((_o) =>
    JSON.stringify({
      title: '梯度下降',
      overview: '讲学习率选择',
      chapters: [{ start: 5, title: '学习率', summary: '大小影响', points: [{ title: '震荡', detail: '太大', evidence: [{ t: 5, quote: '学习率太大就会震荡' }] }] }],
      concepts: [{ term: '学习率', meaning: '步长', t: 10 }],
      formulas: [],
      tips: ['先设 0.01'],
      takeaways: ['太大震荡太小慢'],
    })
  );
  const notes = (await notesMod.buildNotes(ctx, ROUTE, { meta: { ...META, id: 'short-notes' }, transcript: tr, sessionId: 's' })) as Notes;
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.NOTES_SYSTEM);
  assert.equal(ctx.calls[0]!.maxTokens, 6144);
  assert.ok(ctx.calls[0]!.messages[0].content[0].text.includes('学习率太大就会震荡'));
  assert.equal(notes.title, '梯度下降');
  assert.equal(notes.chapters.length, 1);
  assert.equal(notes.chapters[0]!.start, 10, 'quote snaps chapter start from 5 to the real segment second 10');
  assert.equal(notes.chapters[0]!.points[0]!.evidence[0]!.t, 10);
  assert.equal(notes.chapters[0]!.points[0]!.evidence[0]!.quote, '学习率太大就会震荡');
});

test('cards: short transcript keeps single call with CARDS_SYSTEM + outline, normalises the 40 cap', async () => {
  const tr = shortTranscript();
  const list = Array.from({ length: 45 }, (_, i) => ({ q: `问题${i}`, a: `答案${i}`, t: 10, tag: 't' }));
  const ctx = fakeCtx(() => JSON.stringify(list));
  const cards = await cardsMod.buildCards(ctx, ROUTE, {
    meta: { ...META, id: 'short-cards' },
    transcript: tr,
    notes: { chapters: [{ start: 10, title: '学习率' }] },
    sessionId: 's',
  });
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.CARDS_SYSTEM);
  assert.ok(ctx.calls[0]!.messages[0].content[0].text.includes('【章节大纲】'));
  assert.equal(cards.length, 40);
  assert.equal(cards[0]!.q, '问题0');
  assert.equal(cards[0]!.t, 10);
});

test('quiz: short transcript keeps single call with QUIZ_SYSTEM and existing field constraints', async () => {
  const tr = shortTranscript();
  const ctx = fakeCtx(() =>
    JSON.stringify([
      { q: '学习率太大？', type: 'choice', options: ['A.震荡', 'B.收敛'], answer: 'A', explain: '太大震荡', t: 10 },
      { q: '学习率太小？', type: 'odd', options: 'oops', answer: '收敛慢', explain: '太小收敛慢', t: 20 },
      { q: '缺答案', type: 'short', answer: '' },
    ])
  );
  const quiz = await quizMod.buildQuiz(ctx, ROUTE, { meta: { ...META, id: 'short-quiz' }, transcript: tr, notes: { overview: '关于学习率' }, sessionId: 's' });
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.QUIZ_SYSTEM);
  assert.ok(ctx.calls[0]!.messages[0].content[0].text.includes('【学习笔记】'));
  assert.equal(quiz.length, 2);
  assert.equal(quiz[1]!.type, 'short');
  assert.deepEqual(quiz[1]!.options, []);
});

/* --------------------------------- notes long video --------------------------------- */

function notesResponder(transcript: Transcript, reduceImpl?: (options: TestLlmOptions) => string | Error) {
  return (options: TestLlmOptions) => {
    if (options.system === prompts.NOTES_CHUNK_SYSTEM) return JSON.stringify(chunkNotes(chunkInfo(options)));
    assert.equal(options.system, prompts.NOTES_SYSTEM);
    return typeof reduceImpl === 'function' ? reduceImpl(options) : JSON.stringify(finalNotes(transcript));
  };
}

test('notes: long transcript maps every chunk then reduces with NOTES_SYSTEM; middle content reaches prompts; progress/log reported', async () => {
  const tr = longTranscript();
  const id = 'long-notes';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  assert.ok(total >= 3);
  const ctx = fakeCtx(notesResponder(tr));
  const progress: ChunkProgress[] = [];
  const logs: string[] = [];
  const notes = await notesMod.buildNotes(ctx, ROUTE, {
    meta,
    transcript: tr,
    sessionId: `vg-${id}`,
    log: (m: string) => {
      logs.push(m);
    },
    onProgress: (p: ChunkProgress) => progress.push(p),
  });
  assert.equal(ctx.calls.length, total + 1, 'one map call per chunk + one reduce call');
  for (let i = 0; i < total; i++) {
    assert.equal(ctx.calls[i]!.system, prompts.NOTES_CHUNK_SYSTEM);
    assert.equal(ctx.calls[i]!.maxTokens, 4096);
    const promptsText = ctx.calls[i]!.messages[0].content[0].text;
    assert.ok(promptsText.includes(`第 ${i + 1} / ${total} 块`));
    assert.ok(promptsText.length < 44000, `map prompt stays bounded: ${promptsText.length}`);
  }
  assert.equal(ctx.calls[total]!.system, prompts.NOTES_SYSTEM);
  const allMapPrompts = ctx.calls
    .slice(0, total)
    .map((c) => c.messages[0].content[0].text)
    .join('\n');
  assert.ok(allMapPrompts.includes('中部关键标记MID'), 'middle transcript content must reach a map prompt (not silently dropped)');
  const reducePrompt = ctx.calls[total]!.messages[0].content[0].text;
  assert.ok(reducePrompt.length <= chunks.NOTES_REDUCE_INPUT_BUDGET);
  assert.ok(reducePrompt.includes('【分块笔记】'));
  for (let i = 1; i <= total; i++) assert.ok(reducePrompt.includes(`第${i}块主题`), `reduce prompt includes digest of chunk ${i}`);
  assert.deepEqual(
    progress,
    Array.from({ length: total }, (_, i) => ({ chunk: i + 1, total }))
  );
  assert.ok(logs.length >= total);
  assert.equal(notes.title, '全片总主题');
  assert.equal(notes.chapters[0]!.title, '终章');
  assert.equal(notes.chapters[0]!.start, 0);

  const cacheFile = notesMod.notesChunksPath(id);
  assert.ok(cacheFile.includes(join('cache', id, 'notes-chunks.json')));
  const cache = JSON.parse(await readFile(cacheFile, 'utf8')) as NotesCache;
  assert.equal(cache.schema, chunks.CHUNK_CACHE_SCHEMAS.notes);
  assert.equal(cache.promptVersion, chunks.NOTES_CHUNK_PROMPT_VERSION);
  assert.equal(cache.chunkChars, chunks.NOTES_CHUNK_MAX_CHARS);
  assert.equal(cache.signature, `${chunks.transcriptSignature(tr)}+${chunks.chunkHash(prompts.metaBlock(meta))}`);
  assert.equal(cache.transcriptSignature, cache.signature);
  assert.equal(cache.chunks.length, total);
  assert.ok(cache.chunks.every((c) => typeof c.value === 'string' && c.value.includes(`第${c.hash}块`) === false && c.value.includes('chapters')));
});

test('force=true bypasses the chunk cache and regenerates every map chunk; default keeps reusing', async () => {
  const tr = longTranscript();
  const id = 'long-notes-force';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  const ctx1 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx1, ROUTE, { meta, transcript: tr });
  assert.equal(ctx1.calls.length, total + 1);
  const ctx2 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx2, ROUTE, { meta, transcript: tr });
  assert.equal(ctx2.calls.length, 1, 'warm cache: reduce only');
  const ctx3 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx3, ROUTE, { meta, transcript: tr, force: true });
  assert.equal(ctx3.calls.length, total + 1, 'force=true regenerates all map chunks + reduce');
  // force also works through summarize()
  const sid = 'long-sum-force';
  const smeta = { ...META, id: sid };
  const sctx1 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 摘要' : '最终'));
  await sum.summarize(sctx1, ROUTE, { meta: smeta, transcript: tr });
  const sctx2 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 摘要' : '最终'));
  await sum.summarize(sctx2, ROUTE, { meta: smeta, transcript: tr });
  assert.equal(sctx2.calls.length, 1, 'summary warm cache: reduce only');
  const sctx3 = fakeCtx((options) => (options.system === prompts.SUMMARY_CHUNK_SYSTEM ? '- [00:00] 摘要' : '最终'));
  await sum.summarize(sctx3, ROUTE, { meta: smeta, transcript: tr, force: true });
  assert.ok(sctx3.calls.length > 1, 'summary force=true regenerates chunks');
});
test('notes chunk cache is invalidated when metaBlock changes (title/author/desc)', async () => {
  const tr = longTranscript();
  const id = 'long-notes-meta-invalid';
  const meta = { ...META, id, title: '旧标题' };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  const ctx1 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx1, ROUTE, { meta, transcript: tr });
  assert.equal(ctx1.calls.length, total + 1);
  const ctx2 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx2, ROUTE, { meta: { ...meta, title: '新标题' }, transcript: tr });
  assert.equal(ctx2.calls.length, total + 1, 'changed title invalidates all cached map chunks + reduce');
  assert.ok(ctx2.calls[0]!.messages[0].content[0].text.includes('新标题'), 'map prompt uses the new title');
  const ctx3 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx3, ROUTE, { meta: { ...meta, desc: '新简介' }, transcript: tr });
  assert.equal(ctx3.calls.length, total + 1, 'changed desc invalidates');
  const ctx4 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx4, ROUTE, { meta: { ...meta, desc: '新简介' }, transcript: tr });
  assert.equal(ctx4.calls.length, 1, 'same meta -> only reduce call');
});
test('notes: second run reuses the chunk cache and only calls the reduce LLM', async () => {
  const tr = longTranscript();
  const id = 'long-notes-cache';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  const ctx1 = fakeCtx(notesResponder(tr));
  const progress1: ChunkProgress[] = [];
  await notesMod.buildNotes(ctx1, ROUTE, { meta, transcript: tr, onProgress: (p: ChunkProgress) => progress1.push(p) });
  assert.equal(ctx1.calls.length, total + 1);
  const ctx2 = fakeCtx(notesResponder(tr));
  const progress2: ChunkProgress[] = [];
  const notes2 = await notesMod.buildNotes(ctx2, ROUTE, { meta, transcript: tr, onProgress: (p: ChunkProgress) => progress2.push(p) });
  assert.equal(ctx2.calls.length, 1, 'only the reduce call should hit the LLM on a warm cache');
  assert.equal(ctx2.calls[0]!.system, prompts.NOTES_SYSTEM);
  assert.equal(notes2.title, '全片总主题');
  assert.deepEqual(
    progress2,
    Array.from({ length: total }, (_, i) => ({ chunk: i + 1, total }))
  );
  const cache = JSON.parse(await readFile(notesMod.notesChunksPath(id), 'utf8'));
  assert.equal(cache.chunks.length, total);
  // the summary cache must not be touched by the notes cache
  await assert.rejects(() => readFile(sum.chunkSummariesPath(id), 'utf8'));
});

test('notes: reduce failure/illegal JSON falls back to deterministic merge (chapters time-ordered, lists de-duplicated)', async () => {
  const tr = longTranscript();
  const id = 'long-notes-fallback';
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  // reduce throws
  const ctx = fakeCtx(notesResponder(tr, () => new Error('reduce exploded')));
  const logs: string[] = [];
  const notes = (await notesMod.buildNotes(ctx, ROUTE, {
    meta: { ...META, id },
    transcript: tr,
    log: (m: string) => {
      logs.push(m);
    },
  })) as Notes;
  assert.equal(ctx.calls.length, total + 1);
  assert.ok(notes && notes.title);
  assert.equal(notes.chapters.length, total);
  const starts = notes.chapters.map((c) => c.start);
  assert.deepEqual(
    starts,
    [...starts].sort((a, b) => a - b),
    'chapters sorted chronologically'
  );
  assert.deepEqual(
    notes.takeaways,
    Array.from({ length: total }, (_, i) => `第${i + 1}块结论`)
  );
  assert.ok(logs.some((m) => m.includes('改用分块合并结果')));
  // illegal JSON reduce -> same fallback
  const ctx2 = fakeCtx(notesResponder(tr, () => 'not json at all'));
  const notes2 = await notesMod.buildNotes(ctx2, ROUTE, { meta: { ...META, id }, transcript: tr });
  assert.equal(notes2.chapters.length, total);
  assert.equal(notes2.title, '第1块主题');
});

test('mergeChunkNotes: chapters ordered by time and concepts/formulas/tips/takeaways de-duplicated', () => {
  const tr = { segments: [seg(0, 10, '甲'), seg(10, 20, '乙')] };
  const merged = notesMod.mergeChunkNotes(
    [
      {
        title: '后块',
        overview: '后',
        chapters: [{ start: 100, title: '后面的章节', summary: 'b', points: [] }],
        concepts: [
          { term: '学习率', meaning: 'x', t: 100 },
          { term: '梯度', meaning: 'y', t: 100 },
        ],
        formulas: [{ name: '公式A', value: '1', note: '', t: 100 }],
        tips: ['先小步试', '看损失曲线'],
        takeaways: ['后块结论', '共同结论'],
      },
      {
        title: '前块',
        overview: '前',
        chapters: [{ start: 20, title: '前面的章节', summary: 'a', points: [] }],
        concepts: [{ term: '学习率！', meaning: '重复', t: 20 }],
        formulas: [{ name: '公式A', value: '1', note: '重复', t: 20 }],
        tips: ['先小步试'],
        takeaways: ['共同结论', '前块结论'],
      },
    ],
    tr
  );
  assert.ok(merged);
  assert.deepEqual(
    merged.chapters.map((c) => c.title),
    ['前面的章节', '后面的章节']
  );
  assert.deepEqual(
    merged.concepts.map((c) => c.term),
    ['学习率', '梯度']
  );
  assert.equal(merged.formulas.length, 1);
  assert.deepEqual(merged.tips, ['先小步试', '看损失曲线']);
  assert.deepEqual(merged.takeaways, ['后块结论', '共同结论', '前块结论']);
});

/* --------------------------------- cards long video --------------------------------- */

function cardsResponder(options: TestLlmOptions) {
  return JSON.stringify(chunkCards(chunkInfo(options)));
}

test('cards: long transcript maps chunks, middle content reaches a map prompt, merges de-duplicated and chronologically', async () => {
  const tr = longTranscript();
  const id = 'long-cards';
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.CARDS_CHUNK_MAX_CHARS }).length;
  assert.ok(total >= 3);
  const ctx = fakeCtx(cardsResponder);
  const progress: ChunkProgress[] = [];
  const logs: string[] = [];
  const cards = await cardsMod.buildCards(ctx, ROUTE, {
    meta: { ...META, id },
    transcript: tr,
    log: (m: string) => {
      logs.push(m);
    },
    onProgress: (p: ChunkProgress) => progress.push(p),
  });
  assert.equal(ctx.calls.length, total, 'cards use map only + deterministic merge (no extra reduce LLM)');
  assert.ok(ctx.calls.every((c) => c.system === prompts.CARDS_CHUNK_SYSTEM));
  const allPrompts = ctx.calls.map((c) => c.messages[0].content[0].text).join('\n');
  assert.ok(allPrompts.includes('中部关键标记MID'));
  assert.deepEqual(
    progress,
    Array.from({ length: total }, (_, i) => ({ chunk: i + 1, total }))
  );
  assert.ok(logs.length >= total);
  assert.equal(cards.length, total * 5, 'in-chunk duplicate + invalid item removed');
  assert.deepEqual(
    cards.map((c) => c.q),
    [...new Set(cards.map((c) => c.q))]
  );
  const times = cards.map((c) => c.t);
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b)
  );
  assert.ok(cards.some((c) => c.q.startsWith(`第${total}块`)));
  const cache = JSON.parse(await readFile(cardsMod.cardsChunksPath(id), 'utf8'));
  assert.equal(cache.schema, chunks.CHUNK_CACHE_SCHEMAS.cards);
  assert.equal(cache.promptVersion, chunks.CARDS_CHUNK_PROMPT_VERSION);
  assert.equal(cache.chunks.length, total);
});

test('cards: merge caps at 40 by even sampling so head/middle/tail stay covered', () => {
  const parts = [0, 1, 2].map((k) => Array.from({ length: 30 }, (_, i) => ({ q: `k${k}-q${i}`, a: 'a', t: k * 1000 + i, tag: '' })));
  // add cross-chunk duplicates
  parts[1]!.push({ q: 'k0-q0', a: 'dup', t: 1000, tag: '' });
  const merged = cardsMod.mergeChunkCards(parts);
  assert.equal(merged.length, 40);
  assert.equal(new Set(merged.map((c) => c.q)).size, 40);
  assert.equal(merged[0]!.t, 0, 'keeps the earliest card');
  assert.equal(merged[merged.length - 1]!.t, 2029, 'keeps the latest card');
  assert.ok(
    merged.some((c) => c.t >= 1000 && c.t < 2000),
    'keeps cards from the middle chunk'
  );
  const times = merged.map((c) => c.t);
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b)
  );
});

test('cards: warm cache skips all chunk LLM calls and rotates with transcript signature', async () => {
  const tr = longTranscript();
  const id = 'long-cards-cache';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.CARDS_CHUNK_MAX_CHARS }).length;
  const ctx1 = fakeCtx(cardsResponder);
  const first = await cardsMod.buildCards(ctx1, ROUTE, { meta, transcript: tr });
  assert.equal(ctx1.calls.length, total);
  const ctx2 = fakeCtx(cardsResponder);
  const second = await cardsMod.buildCards(ctx2, ROUTE, { meta, transcript: tr });
  assert.equal(ctx2.calls.length, 0, 'all chunks served from cache');
  assert.deepEqual(second, first);
  // changed transcript -> signature mismatch -> every chunk regenerated
  const tr2 = { ...tr, segments: tr.segments.map((s, i) => (i === 0 ? { ...s, text: `${s.text} 改` } : s)) };
  const ctx3 = fakeCtx(cardsResponder);
  await cardsMod.buildCards(ctx3, ROUTE, { meta, transcript: tr2 });
  assert.equal(ctx3.calls.length, total);
});

/* --------------------------------- quiz long video --------------------------------- */

function quizResponder(options: TestLlmOptions) {
  return JSON.stringify(chunkQuiz(chunkInfo(options)));
}

test('quiz: long transcript maps chunks, middle content reaches a map prompt, merges with field constraints + cap 20', async () => {
  const tr = longTranscript();
  const id = 'long-quiz';
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.QUIZ_CHUNK_MAX_CHARS }).length;
  assert.ok(total >= 3);
  const ctx = fakeCtx(quizResponder);
  const progress: ChunkProgress[] = [];
  const quiz = await quizMod.buildQuiz(ctx, ROUTE, {
    meta: { ...META, id },
    transcript: tr,
    notes: { overview: '全片笔记提要', chapters: [] },
    onProgress: (p: ChunkProgress) => progress.push(p),
  });
  assert.equal(ctx.calls.length, total);
  assert.ok(ctx.calls.every((c) => c.system === prompts.QUIZ_CHUNK_SYSTEM));
  const allPrompts = ctx.calls.map((c) => c.messages[0].content[0].text).join('\n');
  assert.ok(allPrompts.includes('中部关键标记MID'));
  assert.ok(allPrompts.includes('全片笔记提要'));
  assert.deepEqual(
    progress,
    Array.from({ length: total }, (_, i) => ({ chunk: i + 1, total }))
  );
  assert.equal(quiz.length, 20);
  assert.equal(new Set(quiz.map((q) => q.q)).size, 20);
  for (const q of quiz) {
    assert.ok(q.type === 'choice' || q.type === 'short');
    assert.ok(Array.isArray(q.options));
    assert.ok(q.options.every((o) => typeof o === 'string'));
    assert.ok(q.q && q.answer);
    assert.equal(typeof q.explain, 'string');
  }
  const choice = quiz.find((q) => q.type === 'choice');
  assert.ok(choice && choice.options.length === 2);
  const weird = quiz.find((q) => q.q.includes('简答题'));
  assert.ok(weird);
  assert.equal(weird.type, 'short');
  const times = quiz.map((q) => q.t);
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b)
  );
  assert.ok(quiz[0]!.q.includes('第1块'));
  assert.ok(quiz[quiz.length - 1]!.q.includes(`第${total}块`));
  const cache = JSON.parse(await readFile(quizMod.quizChunksPath(id), 'utf8'));
  assert.equal(cache.schema, chunks.CHUNK_CACHE_SCHEMAS.quiz);
  assert.equal(cache.promptVersion, chunks.QUIZ_CHUNK_PROMPT_VERSION);
  assert.equal(cache.chunks.length, total);
});

test('quiz: merge caps at 20 by even sampling and keeps chronological order', () => {
  const parts: QuizItem[][] = [0, 1, 2, 3].map((k) =>
    Array.from({ length: 8 }, (_, i) => ({ q: `k${k}-q${i}`, type: 'short' as const, options: [], answer: 'a', explain: '', t: k * 100 + i }))
  );
  const merged = quizMod.mergeChunkQuiz(parts);
  assert.equal(merged.length, 20);
  assert.equal(new Set(merged.map((q) => q.q)).size, 20);
  assert.equal(merged[0]!.t, 0);
  assert.equal(merged[merged.length - 1]!.t, 307);
  assert.ok(merged.some((q) => q.t >= 100 && q.t < 200));
  assert.ok(merged.some((q) => q.t >= 200 && q.t < 300));
  const times = merged.map((q) => q.t);
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b)
  );
});

test('quiz: warm cache skips all chunk LLM calls', async () => {
  const tr = longTranscript();
  const id = 'long-quiz-cache';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.QUIZ_CHUNK_MAX_CHARS }).length;
  const ctx1 = fakeCtx(quizResponder);
  await quizMod.buildQuiz(ctx1, ROUTE, { meta, transcript: tr });
  assert.equal(ctx1.calls.length, total);
  const ctx2 = fakeCtx(quizResponder);
  await quizMod.buildQuiz(ctx2, ROUTE, { meta, transcript: tr });
  assert.equal(ctx2.calls.length, 0);
});

/* -------------------------- cache robustness / cancellation -------------------------- */

test('corrupt / mismatched chunk caches are treated as a miss and rebuilt', async () => {
  const tr = longTranscript();
  const id = 'corrupt-notes';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  await mkdir(join(HOME, 'cache', id), { recursive: true });
  const cacheFile = notesMod.notesChunksPath(id);
  await writeFile(cacheFile, '{ not valid json !!!');
  const ctx = fakeCtx(notesResponder(tr));
  const notes = await notesMod.buildNotes(ctx, ROUTE, { meta, transcript: tr });
  assert.equal(notes.title, '全片总主题');
  assert.equal(ctx.calls.length, total + 1);
  const rebuilt = JSON.parse(await readFile(cacheFile, 'utf8'));
  assert.equal(rebuilt.chunks.length, total);
  // wrong schema, wrong promptVersion, wrong chunkChars each force a rebuild
  for (const patch of [{ schema: 'other@1' }, { promptVersion: 'other' }, { chunkChars: 1234 }, { signature: 'deadbeef' }]) {
    await writeFile(cacheFile, JSON.stringify({ ...rebuilt, ...patch }));
    const ctx2 = fakeCtx(notesResponder(tr));
    await notesMod.buildNotes(ctx2, ROUTE, { meta, transcript: tr });
    assert.equal(ctx2.calls.length, total + 1, `cache patch ${JSON.stringify(patch)} must miss`);
  }
  // a chunk whose cached value cannot be parsed is a miss for that chunk only
  const broken = JSON.parse(JSON.stringify(rebuilt));
  broken.chunks[1].value = 'not json';
  await writeFile(cacheFile, JSON.stringify(broken));
  const ctx3 = fakeCtx(notesResponder(tr));
  await notesMod.buildNotes(ctx3, ROUTE, { meta, transcript: tr });
  assert.equal(ctx3.calls.length, 2, 'only the corrupted chunk + reduce are regenerated');
});

test('abort after the first chunk keeps that chunk cached; resume only generates the rest', async () => {
  const tr = longTranscript();
  const id = 'abort-notes';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  const ac = new AbortController();
  const progress: ChunkProgress[] = [];
  const ctx = fakeCtx(notesResponder(tr));
  await assert.rejects(
    () =>
      notesMod.buildNotes(ctx, ROUTE, {
        meta,
        transcript: tr,
        signal: ac.signal,
        onProgress: (p: ChunkProgress) => {
          progress.push(p);
          if (p.chunk === 1) ac.abort();
        },
      }),
    (e) => errorLike(e).name === 'AbortError' || errorLike(e).code === 'ABORTED'
  );
  assert.equal(ctx.calls.length, 1, 'must not run remaining chunks or reduce after abort');
  assert.deepEqual(progress, [{ chunk: 1, total }]);
  const partial = JSON.parse(await readFile(notesMod.notesChunksPath(id), 'utf8'));
  assert.equal(partial.chunks.length, 1);
  assert.equal(partial.chunks[0].start, 0);
  // resume: cached first chunk is reused -> total-1 map calls + 1 reduce
  const ctx2 = fakeCtx(notesResponder(tr));
  const progress2: ChunkProgress[] = [];
  const resumed = await notesMod.buildNotes(ctx2, ROUTE, { meta, transcript: tr, onProgress: (p: ChunkProgress) => progress2.push(p) });
  assert.equal(ctx2.calls.length, total - 1 + 1, 'remaining chunks + reduce only');
  assert.equal(ctx2.calls[0]!.system, prompts.NOTES_CHUNK_SYSTEM);
  assert.ok(ctx2.calls[0]!.messages[0].content[0].text.includes(`第 2 / ${total} 块`));
  assert.equal(resumed.title, '全片总主题');
  const full = JSON.parse(await readFile(notesMod.notesChunksPath(id), 'utf8'));
  assert.equal(full.chunks.length, total);
  assert.deepEqual(
    progress2,
    Array.from({ length: total }, (_, i) => ({ chunk: i + 1, total }))
  );
});

test('a failed chunk keeps the already-finished chunks cached and a retry only regenerates the failed + remaining chunks', async () => {
  const tr = longTranscript();
  const id = 'error-cards';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.CARDS_CHUNK_MAX_CHARS }).length;
  assert.ok(total >= 3);
  let failedOnce = false;
  const ctx = fakeCtx((options) => {
    const info = chunkInfo(options);
    if (info.index === 2 && !failedOnce) {
      failedOnce = true;
      return new Error('network down');
    }
    return JSON.stringify(chunkCards(info));
  });
  await assert.rejects(
    () => cardsMod.buildCards(ctx, ROUTE, { meta, transcript: tr }),
    (e) => errorLike(e).code === 'LLM_FAILED' || /模型调用失败/.test(errorLike(e).message ?? '')
  );
  assert.equal(ctx.calls.length, 2, 'stops after the failed second chunk');
  const partial = JSON.parse(await readFile(cardsMod.cardsChunksPath(id), 'utf8'));
  assert.equal(partial.chunks.length, 1, 'the first finished chunk is already on disk');
  // retry: chunk 1 from cache, chunks 2..total regenerate
  const ctx2 = fakeCtx((options) => JSON.stringify(chunkCards(chunkInfo(options))));
  const cards = await cardsMod.buildCards(ctx2, ROUTE, { meta, transcript: tr });
  assert.equal(ctx2.calls.length, total - 1);
  assert.ok(!ctx2.calls[0]!.messages[0].content[0].text.includes(`第 1 / ${total} 块`));
  assert.ok(cards.length > 0);
});

test('an illegal chunk answer raises BAD_JSON after keeping previous chunks; quiz retry resumes', async () => {
  const tr = longTranscript();
  const id = 'bad-json-quiz';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.QUIZ_CHUNK_MAX_CHARS }).length;
  const ctx = fakeCtx((options) => {
    const info = chunkInfo(options);
    return info.index === 2 ? '不是 JSON' : JSON.stringify(chunkQuiz(info));
  });
  await assert.rejects(
    () => quizMod.buildQuiz(ctx, ROUTE, { meta, transcript: tr }),
    (e) => errorLike(e).code === 'BAD_JSON'
  );
  assert.equal(ctx.calls.length, 2);
  const partial = JSON.parse(await readFile(quizMod.quizChunksPath(id), 'utf8'));
  assert.equal(partial.chunks.length, 1);
  const ctx2 = fakeCtx((options) => JSON.stringify(chunkQuiz(chunkInfo(options))));
  const quiz = await quizMod.buildQuiz(ctx2, ROUTE, { meta, transcript: tr });
  assert.equal(ctx2.calls.length, total - 1);
  assert.equal(quiz.length, 20);
});

test('pre-aborted signals make no LLM call for notes, cards and quiz', async () => {
  const tr = longTranscript();
  interface CallOpts {
    meta: VideoMeta;
    transcript: Transcript;
    signal: AbortSignal;
  }
  type InputBuilder = (ctx: TaskContext, route: LlmRoute, opts: CallOpts) => Promise<Notes | Card[] | QuizItem[]>;
  const tasks: Array<[string, InputBuilder]> = [
    ['notes', notesMod.buildNotes],
    ['cards', cardsMod.buildCards],
    ['quiz', quizMod.buildQuiz],
  ];
  for (const [name, fn] of tasks) {
    const ac = new AbortController();
    ac.abort();
    const ctx = fakeCtx('x');
    await assert.rejects(
      () => fn(ctx, ROUTE, { meta: { ...META, id: `pre-abort-${name}` }, transcript: tr, signal: ac.signal }),
      (e) => errorLike(e).name === 'AbortError',
      `${name} should reject with AbortError`
    );
    assert.equal(ctx.calls.length, 0, `${name} must not call the LLM`);
  }
});

test('abort while a chunk LLM call is streaming surfaces AbortError and does not corrupt the cache', async () => {
  const tr = longTranscript();
  const id = 'midstream-abort-cards';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.CARDS_CHUNK_MAX_CHARS }).length;
  const ac = new AbortController();
  const ctx: FakeCtx = {
    calls: [],
    llm: {
      stream(options: LlmStreamOptions) {
        const narrow = options as TestLlmOptions;
        ctx.calls.push(narrow);
        return (async function* () {
          // abort mid-stream of the second chunk
          if (ctx.calls.length === 2) ac.abort();
          yield { type: 'text-delta', text: JSON.stringify(chunkCards(chunkInfo(narrow))) };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
  await assert.rejects(
    () => cardsMod.buildCards(ctx, ROUTE, { meta, transcript: tr, signal: ac.signal }),
    (e) => errorLike(e).name === 'AbortError' || errorLike(e).code === 'ABORTED'
  );
  assert.equal(ctx.calls.length, 2);
  const partial = JSON.parse(await readFile(cardsMod.cardsChunksPath(id), 'utf8'));
  assert.equal(partial.chunks.length, 1, 'mid-stream abort must not persist the aborted chunk');
  assert.equal(partial.promptVersion, chunks.CARDS_CHUNK_PROMPT_VERSION);
  assert.equal(partial.signature, `${chunks.transcriptSignature(tr)}+${chunks.chunkHash(prompts.metaBlock(meta))}`);
  assert.equal(partial.chunks[0].hash, chunks.chunkHash(chunks.chunkTranscript(tr, { maxChars: chunks.CARDS_CHUNK_MAX_CHARS })[0]!.text));
  assert.ok(total >= 3);
});

test('notes/cards/quiz chunk prompts are bounded and public system prompts are untouched', async () => {
  const tr = longTranscript();
  const ctx = fakeCtx((options) => {
    if (options.system === prompts.NOTES_CHUNK_SYSTEM) return JSON.stringify(chunkNotes(chunkInfo(options)));
    if (options.system === prompts.NOTES_SYSTEM) return JSON.stringify(finalNotes(tr));
    if (options.system === prompts.CARDS_CHUNK_SYSTEM) return JSON.stringify(chunkCards(chunkInfo(options)));
    return JSON.stringify(chunkQuiz(chunkInfo(options)));
  });
  await notesMod.buildNotes(ctx, ROUTE, { meta: { ...META, id: 'bounded-notes' }, transcript: tr });
  await cardsMod.buildCards(ctx, ROUTE, { meta: { ...META, id: 'bounded-cards' }, transcript: tr });
  await quizMod.buildQuiz(ctx, ROUTE, { meta: { ...META, id: 'bounded-quiz' }, transcript: tr });
  for (const call of ctx.calls) {
    const prompt = call.messages[0].content[0].text;
    if (call.system === prompts.NOTES_CHUNK_SYSTEM) assert.ok(prompt.length < 44000);
    if (call.system === prompts.CARDS_CHUNK_SYSTEM) assert.ok(prompt.length < 40000);
    if (call.system === prompts.QUIZ_CHUNK_SYSTEM) assert.ok(prompt.length < 36000);
  }
  // reduce prompt respects the NOTES budget even when chunk digests are large
  const reduceCall = ctx.calls.find((c) => c.system === prompts.NOTES_SYSTEM);
  assert.ok(reduceCall!.messages[0].content[0].text.length <= chunks.NOTES_REDUCE_INPUT_BUDGET);
  // legacy prompts still exist as stable exports
  for (const key of [
    'SUMMARY_SYSTEM',
    'SUMMARY_CHUNK_SYSTEM',
    'SUMMARY_REDUCE_SYSTEM',
    'NOTES_SYSTEM',
    'CARDS_SYSTEM',
    'QUIZ_SYSTEM',
    'ASK_SYSTEM',
    'NOTES_CHUNK_SYSTEM',
    'CARDS_CHUNK_SYSTEM',
    'QUIZ_CHUNK_SYSTEM',
  ]) {
    const value: unknown = (prompts as Record<string, unknown>)[key];
    assert.equal(typeof value, 'string');
    assert.ok((value as string).length > 20);
  }
  // summary promptVersion & cache schema are unchanged by the shared helper refactor
  assert.equal(sum.PROMPT_VERSION, 'summary-chunk-v1');
  assert.equal(chunks.CHUNK_CACHE_SCHEMAS.summary, 'dsh-vidglean/chunk-summaries@1');
  assert.equal(sum.chunkSummariesPath('bounded-notes'), join(HOME, 'cache', 'bounded-notes', 'chunk-summaries.json'));
});

/* --------------------------- timestamp repair (regression) --------------------------- */

test('snapToTranscript: bigram Dice score now matches (Map size bug fixed), empty text stays 0', async () => {
  const { snapToTranscript, repairNotesTimestamps, repairListTimestamps } = await import('../../src/host/ai/timestamps.ts');
  const segments = [seg(0, 10, '开场：这节课讲梯度下降'), seg(10, 20, '学习率太大就会震荡'), seg(20, 30, '学习率太小收敛很慢')];
  const hit = snapToTranscript('学习率太大就会震荡', segments);
  assert.ok(hit && hit.t === 10 && hit.score > 0.9, JSON.stringify(hit));
  assert.equal(snapToTranscript('', segments), null);
  assert.equal(snapToTranscript('完全无关的内容zzz', segments)!.score < 0.1, true);
  // repairNotesTimestamps: evidence quote with score >= 0.38 snaps its timestamp to the segment start
  const notes = {
    title: 't',
    overview: 'o',
    chapters: [{ start: 0, title: '学习率', summary: '', points: [{ title: 'p', detail: '', evidence: [{ t: 1, quote: '学习率太大就会震荡' }] }] }],
    concepts: [{ term: '梯度下降', meaning: '开场讲梯度下降', t: 0 }],
    formulas: [],
    tips: [],
    takeaways: [],
  };
  repairNotesTimestamps(notes, { duration: 120, segments });
  assert.equal(notes.chapters[0]!.points[0]!.evidence[0]!.t, 10);
  assert.equal(notes.chapters[0]!.start, 10);
  // low-similarity quote keeps its own (clamped) timestamp instead of snapping
  const notes2 = {
    title: 't',
    overview: 'o',
    chapters: [{ start: 0, title: 'x', summary: '', points: [{ title: 'p', detail: '', evidence: [{ t: 3, quote: '毫无关系 abc' }] }] }],
    concepts: [],
    formulas: [],
    tips: [],
    takeaways: [],
  };
  repairNotesTimestamps(notes2, { duration: 120, segments });
  assert.equal(notes2.chapters[0]!.points[0]!.evidence[0]!.t, 3);
  // repairListTimestamps: score >= 0.5 snaps
  const cards = [{ q: '学习率太大会怎样', a: '学习率太大就会震荡', t: 1, tag: '' }];
  repairListTimestamps(cards, { duration: 120, segments }, (c: Card) => `${c.q} ${c.a}`);
  assert.equal(cards[0]!.t, 10);
});

test('long notes: merged/reduced evidence quoting the middle segment snaps to the real middle timestamp', async () => {
  const tr = longTranscript();
  const id = 'snap-middle-notes';
  const mid = tr.segments.find((s) => s.text.includes('中部关键标记MID'));
  assert.ok(mid);
  const expected = mid.start;
  const ctx = fakeCtx((options) => {
    if (options.system === prompts.NOTES_CHUNK_SYSTEM) return JSON.stringify(chunkNotes(chunkInfo(options)));
    // reduce answers with a quote from the middle segment but a wrong (early) timestamp
    return JSON.stringify({
      title: '全片总主题',
      overview: '全片总览',
      chapters: [
        {
          start: 0,
          title: '中段章节',
          summary: '中段',
          points: [{ title: '中段要点', detail: '中部关键标记', evidence: [{ t: 0, quote: mid.text.slice(0, 40) }] }],
        },
      ],
      concepts: [],
      formulas: [],
      tips: [],
      takeaways: [],
    });
  });
  const notes = await notesMod.buildNotes(ctx, ROUTE, { meta: { ...META, id }, transcript: tr });
  assert.equal(notes.chapters[0]!.points[0]!.evidence[0]!.t, expected);
  assert.equal(notes.chapters[0]!.start, expected, 'chapter start follows the snapped evidence timestamp');
});

test('quiz: changing the notes digest invalidates the quiz chunk cache (notes text is part of the map prompt)', async () => {
  const tr = longTranscript();
  const id = 'notes-digest-quiz-cache';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.QUIZ_CHUNK_MAX_CHARS }).length;
  const ctx1 = fakeCtx(quizResponder);
  await quizMod.buildQuiz(ctx1, ROUTE, { meta, transcript: tr, notes: { overview: '第一版笔记' } });
  assert.equal(ctx1.calls.length, total);
  const ctx2 = fakeCtx(quizResponder);
  await quizMod.buildQuiz(ctx2, ROUTE, { meta, transcript: tr, notes: { overview: '第一版笔记' } });
  assert.equal(ctx2.calls.length, 0, 'same notes digest -> warm cache');
  const ctx3 = fakeCtx(quizResponder);
  await quizMod.buildQuiz(ctx3, ROUTE, { meta, transcript: tr, notes: { overview: '第二版笔记，内容变了' } });
  assert.equal(ctx3.calls.length, total, 'changed notes digest -> cache miss for map chunks');
  const cache = JSON.parse(await readFile(quizMod.quizChunksPath(id), 'utf8'));
  assert.equal(cache.signature, `${chunks.transcriptSignature(tr)}+${chunks.chunkHash(`${prompts.metaBlock(meta)}\n${JSON.stringify({ overview: '第二版笔记，内容变了' })}`)}`);
});

test('done-marker cache: re-running notes/cards/quiz with default options does not mutate previously saved artifacts', async () => {
  // A regression guard for existing callers that pass neither onProgress nor log.
  const tr = shortTranscript();
  const ctx = fakeCtx((o) => {
    if (o.system === prompts.NOTES_SYSTEM) return JSON.stringify(finalNotes(tr));
    if (o.system === prompts.CARDS_SYSTEM) return JSON.stringify([{ q: '梯度下降是什么', a: '优化方法', t: 0, tag: '概念' }]);
    return JSON.stringify([{ q: '学习率太大？', type: 'choice', options: ['A.震荡', 'B.收敛'], answer: 'A', explain: '太大震荡', t: 10 }]);
  });
  const meta = { ...META, id: 'compat-short' };
  const notes = await notesMod.buildNotes(ctx, ROUTE, { meta, transcript: tr });
  const cards = await cardsMod.buildCards(ctx, ROUTE, { meta, transcript: tr });
  const quiz = await quizMod.buildQuiz(ctx, ROUTE, { meta, transcript: tr });
  assert.equal(ctx.calls.length, 3);
  assert.ok(notes.title && Array.isArray(notes.chapters));
  assert.equal(cards.length, 1);
  assert.equal(quiz.length, 1);
});

test('notes reduce prompt compaction stays within budget and keeps chunk coverage when chunk digests are huge', async () => {
  const tr = longTranscript(300, 1200, 150); // ~7 notes chunks
  const id = 'huge-notes-budget';
  const meta = { ...META, id };
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  assert.ok(total >= 5);
  const hugeNotes = (info: ChunkInfo) => {
    const n = chunkNotes(info);
    n.chapters[0]!.summary = '很长的本章摘要'.repeat(120);
    n.takeaways = [`结论${info.index} ${'延伸'.repeat(200)}`];
    return n;
  };
  const ctx = fakeCtx((options) => {
    if (options.system === prompts.NOTES_CHUNK_SYSTEM) return JSON.stringify(hugeNotes(chunkInfo(options)));
    return JSON.stringify(finalNotes(tr));
  });
  const notes = await notesMod.buildNotes(ctx, ROUTE, { meta, transcript: tr });
  assert.equal(ctx.calls.length, total + 1);
  const reducePrompt = ctx.calls[total]!.messages[0].content[0].text;
  assert.ok(reducePrompt.length <= chunks.NOTES_REDUCE_INPUT_BUDGET, `reduce prompt length=${reducePrompt.length}`);
  assert.ok(reducePrompt.includes(`第 1 / ${total} 块`), 'reduce prompt still covers the first chunk');
  assert.ok(reducePrompt.includes(`第 ${total} / ${total} 块`), 'reduce prompt still covers the last chunk');
  assert.equal(notes.title, '全片总主题');
});

test('notes reduce prompt marks excerpted blocks and evenly samples head+tail when even one short digest per block cannot fit', async () => {
  const tr = longTranscript(120, 900); // 3 map chunks
  const total = chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length;
  assert.equal(total, 3);
  const chunkHeaders = (promptText: string): string[] => [...promptText.matchAll(/### 第 (\d+) \/ (\d+) 块/g)].map((m) => m[1]!);
  /** Huge per-chunk digests: every block is far larger than the per-block allowance. */
  const hugeDigest = (info: ChunkInfo): Notes => {
    const n = chunkNotes(info);
    n.chapters[0]!.summary = '很长的本章摘要'.repeat(4500);
    return n;
  };
  /** A long video description enlarges the reduce header and leaves room for only 2 / 1 blocks. */
  const run = async (descLen: number, id: string) => {
    const meta = { ...META, id, desc: '简'.repeat(descLen) };
    const ctx = fakeCtx((options) => (options.system === prompts.NOTES_CHUNK_SYSTEM ? JSON.stringify(hugeDigest(chunkInfo(options))) : JSON.stringify(finalNotes(tr))));
    const notes = await notesMod.buildNotes(ctx, ROUTE, { meta, transcript: tr });
    assert.equal(ctx.calls.length, total + 1);
    assert.equal(notes.title, '全片总主题', 'the reduce answer is still what is returned');
    const reducePrompt = ctx.calls[total]!.messages[0].content[0].text;
    assert.ok(reducePrompt.length <= chunks.NOTES_REDUCE_INPUT_BUDGET, `reduce prompt length=${reducePrompt.length}`);
    assert.ok(reducePrompt.includes(prompts.metaBlock(meta)), 'compaction keeps the metadata header');
    assert.ok(reducePrompt.includes('【分块笔记】'));
    assert.ok(reducePrompt.includes('…[本块笔记节选]…'), 'oversized blocks are marked as excerpts');
    return { reducePrompt, headers: chunkHeaders(reducePrompt) };
  };
  // budget allows the marker alone for 2 blocks (240 chars each) -> evenly sampled picks [0, 2]
  const two = await run(51200, 'notes-compact-two');
  assert.deepEqual(two.headers, ['1', '3'], 'keeps the first and last block instead of only leading blocks');
  assert.equal(two.reducePrompt.split('…[本块笔记节选]…').length - 1, 2, 'each kept block carries exactly one excerpt marker');
  // budget allows only 1 block -> picks [0] instead of sampling to an empty set
  const one = await run(51400, 'notes-compact-one');
  assert.deepEqual(one.headers, ['1'], 'with room for one block only the first block survives');
  assert.equal(one.reducePrompt.split('…[本块笔记节选]…').length - 1, 1);
});

test('notes: chunks<=1 despite transcriptNeedsChunking falls back to the single-shot prompt (no chunk cache) and repairs timestamps', async () => {
  // 5100 blank segments make transcriptNeedsChunking() true while chunkTranscript() emits just one chunk.
  const tr: Transcript = {
    language: 'zh',
    duration: 3600,
    segments: [...Array.from({ length: 5100 }, () => seg(0, 0, '   ')), seg(3600, 3610, '结尾真实转写内容FINAL')],
  };
  assert.equal(chunks.transcriptNeedsChunking(tr, chunks.NOTES_INPUT_BUDGET), true);
  assert.equal(chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length, 1);
  const id = 'notes-single-chunk-fallback';
  const ctx = fakeCtx(() =>
    JSON.stringify({
      title: '回退成功',
      overview: '单块回退',
      chapters: [{ start: 3600, title: '结尾章', summary: '结尾', points: [] }],
      concepts: [],
      formulas: [],
      tips: [],
      takeaways: [],
    })
  );
  const notes = await notesMod.buildNotes(ctx, ROUTE, { meta: { ...META, id }, transcript: tr });
  assert.equal(ctx.calls.length, 1, 'fallback makes one plain NOTES_SYSTEM call, not map/reduce');
  assert.equal(ctx.calls[0]!.system, prompts.NOTES_SYSTEM);
  assert.equal(ctx.calls[0]!.maxTokens, 6144);
  const prompt = ctx.calls[0]!.messages[0].content[0].text;
  assert.ok(prompt.includes('【转写稿（带时间戳）】'));
  assert.ok(prompt.includes('因上下文限制被省略'), 'the fallback reuses the budgeted transcriptForPrompt output');
  assert.ok(prompt.includes('结尾真实转写内容FINAL'), 'the tail transcript survives the fallback budget');
  assert.equal(notes.title, '回退成功');
  assert.equal(notes.chapters[0]!.start, 3599, 'timestamp repair clamps the fallback answer to the transcript duration');
  await assert.rejects(() => readFile(notesMod.notesChunksPath(id), 'utf8'), 'the fallback path never creates a per-chunk cache');
});

test('notes: chunks<=1 fallback with illegal JSON raises BAD_JSON after a single single-shot call', async () => {
  const tr: Transcript = {
    language: 'zh',
    duration: 3600,
    segments: [...Array.from({ length: 5100 }, () => seg(0, 0, '')), seg(3600, 3610, '结尾真实转写内容FINAL')],
  };
  assert.equal(chunks.transcriptNeedsChunking(tr, chunks.NOTES_INPUT_BUDGET), true);
  assert.equal(chunks.chunkTranscript(tr, { maxChars: chunks.NOTES_CHUNK_MAX_CHARS }).length, 1);
  const ctx = fakeCtx(() => '完全不是 JSON');
  await assert.rejects(
    () => notesMod.buildNotes(ctx, ROUTE, { meta: { ...META, id: 'notes-single-chunk-bad-json' }, transcript: tr }),
    (e) => errorLike(e).code === 'BAD_JSON' && /不是合法 JSON/.test(errorLike(e).message ?? '')
  );
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.NOTES_SYSTEM);
});

test('transcript just under each single-shot budget stays single-call; above it chunks', async () => {
  // 1 segment whose formatted line is just inside each budget's 88% head -> no chunking
  const make = (budget: number) => {
    const fill = Math.floor(budget * 0.88) - 12;
    return { duration: 100, segments: [seg(0, 10, '甲'.repeat(fill))] };
  };
  /** @type {Array<[number, string]>} */
  const budgets: Array<[number, string]> = [
    [chunks.NOTES_INPUT_BUDGET, prompts.NOTES_SYSTEM],
    [chunks.CARDS_INPUT_BUDGET, prompts.CARDS_SYSTEM],
    [chunks.QUIZ_INPUT_BUDGET, prompts.QUIZ_SYSTEM],
  ];
  for (const [budget, sys] of budgets) {
    const tr = make(budget);
    assert.equal(chunks.transcriptNeedsChunking(tr, budget), false);
    const ctx = fakeCtx((o) =>
      o.system === sys ? (sys === prompts.NOTES_SYSTEM ? JSON.stringify(finalNotes(tr)) : JSON.stringify([{ q: 'q', a: 'a', t: 0 }])) : JSON.stringify([{ q: 'q', a: 'a', t: 0 }])
    );
    if (sys === prompts.NOTES_SYSTEM) await notesMod.buildNotes(ctx, ROUTE, { meta: { ...META, id: 'edge-notes' }, transcript: tr });
    else if (sys === prompts.CARDS_SYSTEM) await cardsMod.buildCards(ctx, ROUTE, { meta: { ...META, id: 'edge-cards' }, transcript: tr });
    else await quizMod.buildQuiz(ctx, ROUTE, { meta: { ...META, id: 'edge-quiz' }, transcript: tr });
    assert.equal(ctx.calls.length, 1, `below budget must stay single-call; system=${sys}`);
    // add a second segment -> above budget -> map path
    const tr2 = { duration: 100, segments: [...tr.segments, seg(10, 20, '乙'.repeat(200))] };
    assert.equal(chunks.transcriptNeedsChunking(tr2, budget), true);
  }
});

test('chunkKey includes index so byte-identical split chunks do not collide (0.4.1)', async () => {
  const cs = chunks.chunkTranscript({ segments: [{ start: 0, end: 10, text: 'a'.repeat(90000) }] }, { maxChars: 40000 });
  assert.equal(cs.length, 3);
  const hashes = new Set(cs.map((c) => chunks.chunkHash(c.text)));
  assert.ok(hashes.size < cs.length, 'raw content hashes collide for identical prefixes');
  const keys = new Set(cs.map((c) => chunks.chunkKey(c)));
  assert.equal(keys.size, cs.length, 'chunkKey (index:hash) is unique per position');
});

test('opLearn forwards force=true to summary/notes/cards/quiz so chunk caches are regenerated', async () => {
  const tr = longTranscript();
  const id = 'long-learn-force';
  const adapter = {
    id: 'long-learn-test',
    label: 'Long Learn Test',
    matches: (input: unknown) => String(input ?? '').startsWith('longlearn://'),
    resolveId: async () => id,
    async prepare(input: string, _opts: Record<string, unknown>) {
      await storeMod.saveTranscript(id, tr);
      return storeMod.writeMeta(id, {
        id,
        platform: 'long-learn-test',
        title: '长视频 learn force',
        author: '测试作者',
        duration: tr.duration,
        url: input,
        transcriptSource: 'longlearn:zh',
        transcriptChars: 1,
      });
    },
    capabilities: Object.freeze({ usesCookies: false, acceptsYoutubeCookies: false, cookieKind: 'none' }),
  };
  const responder = (o: TestLlmOptions) => {
    if (o.system === prompts.SUMMARY_CHUNK_SYSTEM) return '- [00:00] 摘要';
    if (o.system === prompts.SUMMARY_REDUCE_SYSTEM) return '最终总结';
    if (o.system === prompts.NOTES_CHUNK_SYSTEM) return JSON.stringify(chunkNotes(chunkInfo(o)));
    if (o.system === prompts.NOTES_SYSTEM) return JSON.stringify(finalNotes(tr));
    if (o.system === prompts.CARDS_CHUNK_SYSTEM) return JSON.stringify(chunkCards(chunkInfo(o)));
    if (o.system === prompts.QUIZ_CHUNK_SYSTEM) return JSON.stringify(chunkQuiz(chunkInfo(o)));
    throw new Error(`unexpected system ${String(o.system).slice(0, 60)}`);
  };
  const ctxFor = (): TaskContext => ({
    llm: {
      stream(o: LlmStreamOptions) {
        const text = responder(o as TestLlmOptions);
        return (async function* () {
          yield { type: 'text-delta', text };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });
  const settings = { provider: 'p', model: 'm', youtubeProxy: 'http://127.0.0.1:9', youtubeMaxHeight: 720, keepMedia: false, asrModel: 'tiny', language: 'zh' };
  const runOpts = (ctx: TaskContext) => ({ settings, log: () => {}, ctx, signal: undefined, setProgress: () => {} });
  registerAdapter(adapter);
  try {
    const first = await opsMod.opLearn({ input: 'longlearn://force', keepMedia: false }, runOpts(ctxFor()));
    assert.ok(first.summary && first.notes && first.cards && first.quiz);
    const warm = await opsMod.opLearn({ input: 'longlearn://force', keepMedia: false }, runOpts(ctxFor()));
    assert.ok(warm.summary && warm.notes && warm.cards && warm.quiz);
    const forced = await opsMod.opLearn({ input: 'longlearn://force', keepMedia: false, force: true }, runOpts(ctxFor()));
    assert.ok(forced.summary && forced.notes && forced.cards && forced.quiz);
    // Second (non-forced) run reuses all chunk caches. Re-run force on a fresh ctx and count calls:
    const countCalls = async (force: boolean) => {
      let n = 0;
      const base = ctxFor();
      const ctx: TaskContext = {
        llm: {
          stream(o: LlmStreamOptions) {
            n++;
            return base.llm!.stream!(o);
          },
        },
      };
      await opsMod.opLearn({ input: 'longlearn://force', keepMedia: false, ...(force ? { force: true } : {}) }, runOpts(ctx));
      return n;
    };
    const warmCalls = await countCalls(false);
    const forceCalls = await countCalls(true);
    assert.ok(forceCalls > warmCalls, `force=true must regenerate chunk caches (warm=${warmCalls}, force=${forceCalls})`);
  } finally {
    unregisterAdapter('long-learn-test');
  }
});
