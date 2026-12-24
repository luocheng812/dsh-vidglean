/** Cross-video Q&A: retrieval across the library, prompt/source numbering, verified citations, ops + tool + HTTP handler. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-ask-all-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await jm.flushJobWrites();
  await rm(HOME, { recursive: true, force: true });
});

const store = await import('../../src/host/library/store.ts');
const kb = await import('../../src/host/library/knowledge.ts');
const ask = await import('../../src/host/ai/ask.ts');
const ops = await import('../../src/host/ops.ts');
const { toolsFor } = await import('../../src/host/tools.ts');
const { askAll: askAllRoute } = await import('../../src/host/http/routes/library.ts');
const jm = await import('../../src/host/runtime/jobs.ts');
const { start: startJobRoute, get: getJobRoute, cancel: cancelJobRoute } = await import('../../src/host/http/routes/jobs.ts');
import { errorLike } from '../../src/host/shared/errors.ts';
import type { Citation, CrossSource, Job, JobProgress, LlmChunk, LlmStreamOptions, Settings, TaskContext, TranscriptSegment, VideoMeta } from '../../src/host/shared/types.ts';
import type { RouteContext } from '../../src/host/http/http.ts';
import type { OpOptions, OpParams } from '../../src/host/ops.ts';
import type { ToolDeps } from '../../src/host/tools.ts';

const SETTINGS = { provider: 'p', model: 'm' };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** The fake LLM only ever receives one user text block, so the test options narrow the shared shape. */
type TestLlmOptions = Omit<LlmStreamOptions, 'messages'> & {
  messages: [{ role: string; content: [{ type: string; text: string }] }];
};
type Responder = string | Error | ((options: TestLlmOptions, index: number) => string | Error);
interface FakeCtx extends TaskContext {
  calls: TestLlmOptions[];
  llm: { stream(options: LlmStreamOptions): AsyncGenerator<LlmChunk> };
}
interface MockRes extends EventEmitter {
  status: number;
  headers: Record<string, string>;
  body: string;
  writableEnded: boolean;
  clientGone?: boolean;
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: unknown): void;
}
interface MockReq extends EventEmitter {
  [Symbol.asyncIterator](): AsyncGenerator<Buffer>;
}
interface AskAllResult {
  text: string;
  citations: Citation[];
  sources: CrossSource[];
  retrieved: number;
}
type AskAllJob = Job & { result: AskAllResult | null };
interface RetrievedSegment {
  start: number;
  end: number;
  text: string;
  score?: number;
}
interface RetrievedSource {
  label: number;
  id: string;
  title: string;
  author: string;
  duration: number;
  platform: string;
  url: string;
  score: number;
  matchedTerms?: string[];
  segments: RetrievedSegment[];
}
interface RetrieveResult {
  sources: RetrievedSource[];
  candidates: number;
  retrieval?: { mode: string; model?: string };
}
interface ApiPayload<T> {
  ok: boolean;
  value: T;
  error?: string;
  code?: string;
  logs?: string[];
}

/** Route handlers take real node req/res and full Settings; the tests drive them with lightweight doubles. */
interface RouteArgs {
  req?: MockReq | null;
  res: MockRes;
  url: URL;
  settings?: typeof SETTINGS;
  ctx?: FakeCtx | null;
}
function routeArgs({ req, res, url, settings = SETTINGS, ctx }: RouteArgs): RouteContext {
  return {
    req: (req ?? null) as unknown as IncomingMessage,
    res,
    url,
    settings,
    ctx,
  } as unknown as RouteContext;
}

/** Minimal res double that records writeHead/end and can emit 'close' like a real ServerResponse. */
function mkRes(): MockRes {
  const res = new EventEmitter() as MockRes;
  res.status = 0;
  res.headers = {};
  res.body = '';
  res.writableEnded = false;
  res.writeHead = (status, headers) => {
    res.status = status;
    res.headers = headers ?? {};
  };
  res.end = (body?: unknown) => {
    res.body = String(body || '');
    res.writableEnded = true;
    res.emit('close'); // real responses emit close after end; the handler must NOT treat this as a disconnect
  };
  return res;
}
/** Minimal req double: async-iterable JSON body + EventEmitter for 'aborted'. */
function reqFor(body: unknown): MockReq {
  const req = new EventEmitter() as MockReq;
  req[Symbol.asyncIterator] = async function* () {
    yield Buffer.from(JSON.stringify(body));
  };
  return req;
}

async function waitJobSettled(id: string, ms = 3000): Promise<AskAllJob> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const j = jm.jobs.get(id) as AskAllJob | undefined;
    if (j && j.status !== 'running') return j;
    await tick();
  }
  throw new Error(`job did not settle: ${id}`);
}

/** Fake ctx.llm.stream: records every request; responder(options) returns text or an Error. */
function fakeCtx(responder: Responder): FakeCtx {
  const calls: TestLlmOptions[] = [];
  return {
    calls,
    llm: {
      stream(options: LlmStreamOptions) {
        const narrow = options as TestLlmOptions;
        calls.push(narrow);
        const text: string | Error = typeof responder === 'function' ? responder(narrow, calls.length - 1) : responder;
        return (async function* () {
          if (text instanceof Error) throw text;
          yield { type: 'text-delta', text: String(text) };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
}

const SEG_A = [
  { start: 0, end: 20, text: '开场介绍今天的主题' },
  { start: 20, end: 40, text: '学习率太大会导致训练震荡，需要调小' },
  { start: 40, end: 60, text: '学习率太小收敛很慢' },
];
const SEG_B = [
  { start: 0, end: 20, text: 'warmup 预热会把学习率从很小逐渐升高' },
  { start: 20, end: 40, text: '余弦衰减让学习率平滑下降' },
];
const SEG_C = [{ start: 0, end: 20, text: 'B 加树索引与事务隔离' }];

async function seedVideo(id: string, title: string, segments: TranscriptSegment[], extra: Partial<VideoMeta> = {}) {
  const dir = join(store.LIB_DIR, id);
  await mkdir(dir, { recursive: true });
  const meta = {
    id,
    title,
    platform: 'bilibili',
    author: `作者${id}`,
    duration: 120,
    url: `https://example.test/${id}`,
    tags: ['ml'],
    collections: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta));
  await writeFile(join(dir, 'transcript.json'), JSON.stringify({ segments }));
  return id;
}

beforeEach(async () => {
  await rm(store.LIB_DIR, { recursive: true, force: true });
  await rm(join(HOME, 'cache'), { recursive: true, force: true });
  kb.clearSearchCache();
});

/* ------------------------------ retrieval ------------------------------ */

test('retrieveCrossSources: partial-match ranking pulls evidence from several videos with per-video timestamps', async () => {
  const a = await seedVideo('xa', '梯度下降实战', SEG_A);
  const b = await seedVideo('xb', '优化器与预热', SEG_B);
  await seedVideo('xc', '数据库索引', SEG_C);
  const q = 'warmup 预热怎么影响学习率？';
  // The strict AND search cannot answer a natural question; relevance ranking can.
  assert.deepEqual(await kb.searchLibrary(q), []);
  const { sources } = (await ask.retrieveCrossSources(q)) as RetrieveResult;
  assert.equal(sources.length, 2, 'the unrelated database video must not be retrieved');
  assert.deepEqual(
    sources.map((s) => s.id),
    [b, a],
    'strongest match gets #1'
  );
  assert.deepEqual(
    sources.map((s) => s.label),
    [1, 2]
  );
  assert.equal(sources[0]!.title, '优化器与预热');
  assert.equal(sources[0]!.author, '作者xb');
  assert.equal(sources[0]!.url, 'https://example.test/xb', 'each retrieved source carries meta.url for citation time-jump');
  assert.equal(sources[0]!.duration, 120);
  assert.equal(sources[0]!.platform, 'bilibili');
  assert.equal(sources[0]!.segments.length, 2);
  assert.deepEqual(
    sources[0]!.segments.map((s) => s.start).sort((x, y) => x - y),
    [0, 20],
    'segments come back chronological'
  );
  assert.ok(sources[0]!.segments.every((s) => typeof s.text === 'string' && s.text.length > 0));
  assert.ok(sources[1]!.segments.some((s) => s.start === 20 && s.text.includes('学习率太大')));
  // Cross-video answer context: the weaker video is only kept because its transcript matches the question.
  assert.ok(sources[1]!.score < sources[0]!.score);
});

test('retrieveCrossSources: no lexical match returns [] without calling the LLM; topK and platform filters apply', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const none = (await ask.retrieveCrossSources('量子纠缠退相干')) as RetrieveResult;
  assert.deepEqual(none, { sources: [], candidates: 0 });
  const { sources } = (await ask.retrieveCrossSources('学习率', { topK: 1, platform: 'youtube' })) as RetrieveResult;
  assert.deepEqual(sources, []);
  const { sources: yt } = (await ask.retrieveCrossSources('学习率', { topK: 1, platform: 'bilibili' })) as RetrieveResult;
  assert.equal(yt.length, 1);
  assert.equal(yt[0]!.id, 'xa');
});

test('buildCrossPrompt: numbered sources carry title/id/author and chronological [mm:ss] lines', () => {
  const sources = [
    { label: 1, id: 'xa', title: '梯度下降实战', author: '甲', duration: 125, platform: 'bilibili', segments: [{ start: 20, end: 40, text: '学习率太大会震荡' }] },
    { label: 2, id: 'xb', title: '优化器与预热', author: '乙', duration: 62, platform: 'youtube', segments: [{ start: 0, end: 20, text: 'warmup 预热' }] },
  ];
  const prompt = ask.buildCrossPrompt(sources, '学习率怎么设置？');
  assert.match(prompt, /【来源 #1】梯度下降实战/);
  assert.match(prompt, /视频 ID：xa/);
  assert.match(prompt, /【来源 #2】优化器与预热/);
  assert.match(prompt, /视频 ID：xb/);
  assert.match(prompt, /\[00:20\] 学习率太大会震荡/);
  assert.match(prompt, /\[00:00\] warmup 预热/);
  assert.match(prompt, /【用户问题】学习率怎么设置？/);
  assert.match(prompt, /\[#编号 mm:ss\]/);
  assert.ok(prompt.indexOf('【来源 #1】') < prompt.indexOf('【来源 #2】'));
});

/* ------------------------------ citation verification ------------------------------ */

test('parseCrossCitations: keeps only [video label + timestamp] present in the retrieved segment, with source id/title', () => {
  const sources = [
    { label: 1, id: 'xa', title: '梯度下降实战', segments: [{ start: 20, end: 40, text: '学习率太大会导致训练震荡，需要调小' }] },
    { label: 2, id: 'xb', title: '优化器与预热', segments: [{ start: 0, end: 20, text: 'warmup 预热会把学习率从很小逐渐升高' }] },
  ];
  const answer = '学习率太大会震荡 [#1 00:25]。预热阶段逐步升高学习率 [#2 00:05]。再次引用 [#1 00:25]。';
  const c = ask.parseCrossCitations(answer, sources);
  assert.equal(c.length, 2, 'duplicate citations are collapsed; timestamp-less [#n] is dropped');
  assert.deepEqual(c[0], { label: 1, id: 'xa', title: '梯度下降实战', t: 20, end: 40, text: '学习率太大会导致训练震荡，需要调小' });
  assert.equal(c[1]!.id, 'xb');
  assert.equal(c[1]!.t, 0);
  // A bare [mm:ss] has no source attribution; an unknown #9 is dropped; an out-of-range time is dropped.
  assert.deepEqual(ask.parseCrossCitations('裸时间 [00:25]，未知 [#9 00:25]，越界 [#1 09:59]，无标签 [#1]。', sources), []);
  // Timestamps in a source's gap within tolerance attach to the closest earlier retrieved segment (same rule as single-video).
  const gap = ask.parseCrossCitations('间隔 [#1 00:45]', sources);
  assert.equal(gap.length, 1);
  assert.equal(gap[0]!.t, 20);
});

/* ------------------------------ ops.opAskAll ------------------------------ */

test('opAskAll answers across two videos and returns source-attributed verified citations', async () => {
  const a = await seedVideo('xa', '梯度下降实战', SEG_A);
  const b = await seedVideo('xb', '优化器与预热', SEG_B);
  await seedVideo('xc', '数据库索引', SEG_C);
  // Source #1 is xb (优化器与预热), source #2 is xa (梯度下降实战).
  const answer = '预热让学习率从很小逐渐升高 [#1 00:05]；学习率太大会震荡 [#2 00:25]。';
  const ctx = fakeCtx(answer);
  const logs: string[] = [];
  const res: AskAllResult = await ops.opAskAll({ question: 'warmup 预热怎么影响学习率？' }, { settings: SETTINGS, log: (m: string) => logs.push(m), ctx });
  assert.equal(ctx.calls.length, 1, 'one LLM call for the whole cross-video answer');
  const call = ctx.calls[0]!;
  assert.equal(call.system, ask.CROSS_ASK_SYSTEM);
  assert.equal(call.provider, 'p');
  assert.equal(call.model, 'm');
  assert.equal(call.sessionId, 'vidglean-ask-all');
  const prompt = call.messages[0].content[0].text;
  assert.match(prompt, /梯度下降实战/);
  assert.match(prompt, /优化器与预热/);
  assert.match(prompt, /视频 ID：xa/);
  assert.match(prompt, /视频 ID：xb/);
  assert.ok(!prompt.includes('数据库索引'), 'unrelated videos must not enter the prompt');
  assert.match(prompt, /\[00:20\] 学习率太大会导致训练震荡/);
  assert.match(prompt, /\[00:00\] warmup 预热/);
  assert.equal(res.text, answer);
  assert.deepEqual(
    res.sources.map((s) => s.id),
    [b, a]
  );
  assert.equal(res.sources[0]!.label, 1);
  assert.equal(res.sources[0]!.url, 'https://example.test/xb', 'opAskAll source keeps meta.url for the client openAt(url,t) jump');
  assert.equal(res.sources[1]!.url, 'https://example.test/xa');
  assert.equal(res.retrieved, 4);
  assert.equal(res.citations.length, 2);
  const c1 = res.citations.find((c) => c.id === a);
  const c2 = res.citations.find((c) => c.id === b);
  assert.ok(c1);
  assert.ok(c2);
  assert.equal(c1.t, 20);
  assert.equal(c1.label, 2);
  assert.equal(c1.title, '梯度下降实战');
  assert.ok(c1.text!.includes('学习率太大'));
  assert.equal(c2.t, 0);
  assert.equal(c2.id, b);
  assert.ok(logs.some((l) => l.includes('检索全库')));
});

test('opAskAll: no match returns the fallback without an LLM call and without requiring a model', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('should not be called');
  const res = await ops.opAskAll({ question: '量子纠缠退相干' }, { settings: {}, log: () => {}, ctx });
  assert.equal(res.text, ask.NO_CROSS_MATCH_ANSWER);
  assert.deepEqual(res.citations, []);
  assert.deepEqual(res.sources, []);
  assert.equal(res.retrieved, 0);
  assert.equal(ctx.calls.length, 0);
  // Empty library with no ctx at all also returns the fallback (no route/LLM needed).
  await rm(store.LIB_DIR, { recursive: true, force: true });
  const empty = await ops.opAskAll({ question: '学习率' }, { settings: {}, log: () => {}, ctx: undefined });
  assert.equal(empty.text, ask.NO_CROSS_MATCH_ANSWER);
  assert.equal(empty.citations.length, 0);
});

test('opAskAll sources carry url from meta.url and fall back to an empty string when the video has none', async () => {
  await seedVideo('xu1', '带链接的视频', SEG_A);
  await seedVideo('xu2', '没有链接的视频', SEG_B, { url: '' });
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。');
  const res = (await ops.opAskAll({ question: 'warmup 预热怎么影响学习率？', topK: 2, perVideo: 1 }, { settings: SETTINGS, log: () => {}, ctx })) as AskAllResult;
  assert.equal(res.sources.length, 2);
  for (const s of res.sources) assert.equal(typeof s.url, 'string', `${s.id} source.url is always a string`);
  assert.equal(res.sources.find((s) => s.id === 'xu1')?.url, 'https://example.test/xu1');
  assert.equal(res.sources.find((s) => s.id === 'xu2')?.url, '', 'missing meta.url becomes an empty url, not undefined');
  const { sources } = (await ask.retrieveCrossSources('学习率调整', { topK: 2 })) as RetrieveResult;
  const noUrl = sources.find((s) => s.id === 'xu2');
  assert.ok(noUrl, 'xu2 is still retrieved by its transcript');
  assert.equal(noUrl.url, '', 'retrieveCrossSources also uses an empty-string fallback');
});

test('opAskAll validates the question and honors abort before retrieval/LLM', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('x');
  await assert.rejects(ops.opAskAll({}, { settings: SETTINGS, log: () => {}, ctx }), /缺少 question/);
  await assert.rejects(ops.opAskAll({ question: '   ' }, { settings: SETTINGS, log: () => {}, ctx }), /缺少 question/);
  assert.equal(ctx.calls.length, 0);
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(ops.opAskAll({ question: '学习率' }, { settings: SETTINGS, log: () => {}, ctx, signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
  assert.equal(ctx.calls.length, 0, 'pre-aborted call must not retrieve or call the LLM');
});

test('opAskAll drops unverifiable citations and never trusts a fabricated source/timestamp', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。编造 [#7 00:05] 与 [#1 08:00]。');
  const res = (await ops.opAskAll({ question: '学习率太大时会发生什么？' }, { settings: SETTINGS, log: () => {}, ctx })) as AskAllResult;
  assert.equal(res.citations.length, 1);
  assert.equal(res.citations[0]!.id, 'xa');
  assert.equal(res.citations[0]!.t, 20);
  assert.equal(res.sources.length, 1);
});

test('opAskAll forwards topK/platform/tag/collection filters and caps the context', async () => {
  const many: string[] = [];
  for (let i = 0; i < 8; i++)
    many.push(
      await seedVideo(`xm-${i}`, `学习率视频 ${i}`, [{ start: 0, end: 10, text: `第 ${i} 个视频讲学习率调整经验 ${'补充内容'.repeat(40)}` }], {
        tags: i === 0 ? ['target'] : ['other'],
      })
    );
  const ctx = fakeCtx('见各视频 [1 00:00]'.replace('[1 ', '[#1 '));
  const r = (await ops.opAskAll({ question: '学习率调整经验', topK: 2 }, { settings: SETTINGS, log: () => {}, ctx })) as AskAllResult;
  assert.equal(r.sources.length, 2);
  const prompt = ctx.calls[0]!.messages[0].content[0].text;
  assert.match(prompt, /【来源 #2】/);
  assert.ok(!prompt.includes('【来源 #3】'), 'topK must limit the number of sources');
  const filtered = (await ops.opAskAll({ question: '学习率调整经验', topK: 8, tag: 'target' }, { settings: SETTINGS, log: () => {}, ctx })) as AskAllResult;
  assert.equal(filtered.sources.length, 1);
  assert.equal(filtered.sources[0]!.id, 'xm-0');
  assert.match(ctx.calls[1]!.messages[0].content[0].text, /标签|学习率调整经验/);
  assert.ok(many.length === 8);
});

/* ------------------------------ tool surface ------------------------------ */

type HarnessCall = ['ask' | 'askAll', OpParams, OpOptions];
interface HarnessOverrides {
  opAsk?: (params: OpParams, opts: OpOptions) => Promise<unknown>;
  opAskAll?: (params: OpParams, opts: OpOptions) => Promise<unknown>;
}
interface ToolParamSchema {
  description: string;
  type?: string;
}
interface ToolProperties {
  action: ToolParamSchema;
  question: ToolParamSchema;
  topK: ToolParamSchema;
  perVideo: ToolParamSchema;
  [name: string]: ToolParamSchema;
}
/** The tool definition exposes a wider SDK run context; these tests only pass an optional signal. */
interface TestTool {
  execute(args: unknown, exec?: { signal?: AbortSignal }): Promise<unknown>;
  parameters: { properties: ToolProperties };
}

function harness(overrides: HarnessOverrides = {}) {
  const calls: HarnessCall[] = [];
  const deps: ToolDeps = {
    opAsk: async (p, o) => {
      calls.push(['ask', p, o]);
      return { text: 'A', citations: [{ t: 10, end: 20, text: '片段' }] };
    },
    opAskAll: async (p, o) => {
      calls.push(['askAll', p, o]);
      return {
        text: '跨视频答案 [#1 00:20]。',
        citations: [{ label: 1, id: 'xa', title: '梯度下降实战', t: 20, end: 40, text: '学习率太大会导致训练震荡' }],
        sources: [{ label: 1, id: 'xa', title: '梯度下降实战', author: '甲', duration: 120, platform: 'bilibili', segments: [] }],
        retrieved: 1,
      };
    },
    ...overrides,
  };
  return { tool: toolsFor({ current: null }, deps)[0] as unknown as TestTool, calls };
}

const paramsOf = (tool: TestTool) => tool.parameters.properties;

test('tool: ask without id/url answers across the library; ask-all alias does the same; ask with id stays single-video', async () => {
  const { tool, calls } = harness();
  const out = String(await tool.execute({ action: 'ask', question: '预热怎么影响学习率？' }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0]![0], 'askAll');
  assert.equal(calls[0]![1].question, '预热怎么影响学习率？');
  assert.match(out, /问题：预热怎么影响学习率？/);
  assert.match(out, /跨视频答案/);
  assert.match(out, /\[#1\] \[00:20\] 梯度下降实战（xa） 学习率太大会导致训练震荡/);
  assert.match(out, /【来源视频】/);
  assert.match(out, /- \[#1\] 梯度下降实战（xa，02:00）/);

  const alias = String(await tool.execute({ action: 'ask-all', question: '预热怎么影响学习率？' }));
  assert.equal(calls.length, 2);
  assert.equal(calls[1]![0], 'askAll');
  assert.match(alias, /【依据】/);

  // Explicit id: the existing single-video path is unchanged.
  const single = await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' });
  assert.equal(calls.length, 3);
  assert.equal(calls[2]![0], 'ask');
  assert.deepEqual(calls[2]![1], { id: 'yt-abc', question: 'why' });
  assert.match(String(single), /【依据】/);
  assert.match(String(single), /\[00:10\] 片段/);
});

test('tool: ask-all validates question, passes topK/filters/signal and surfaces thrown errors as friendly text', async () => {
  const { tool, calls } = harness();
  const missing = String(await tool.execute({ action: 'ask-all', question: '  ' }));
  assert.match(missing, /缺少 question/);
  const missingAsk = String(await tool.execute({ action: 'ask', question: '' }));
  assert.match(missingAsk, /缺少 question/);
  assert.equal(calls.length, 0);
  const ac = new AbortController();
  await tool.execute({ action: 'ask-all', question: '学习率', topK: 2, perVideo: 3, platform: 'bilibili', tag: 'ml', collection: 'c1' }, { signal: ac.signal });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]![1], { question: '学习率', topK: 2, perVideo: 3, platform: 'bilibili', tag: 'ml', collection: 'c1' });
  assert.equal(calls[0]![2].signal, ac.signal, 'caller cancellation is forwarded to the op');
  // ask without id/url is the same cross-video path and must forward perVideo too.
  await tool.execute({ action: 'ask', question: '学习率', topK: 3, perVideo: 2 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1]![0], 'askAll');
  assert.deepEqual(calls[1]![1], { question: '学习率', topK: 3, perVideo: 2, platform: '', tag: '', collection: '' });
  const bad = harness({
    opAskAll: async () => {
      throw new Error('plain failure');
    },
  });
  assert.match(String(await bad.tool.execute({ action: 'ask-all', question: '学习率' })), /出错（ERROR）：plain failure/);
  const schema = paramsOf(harness().tool);
  assert.match(schema.action.description, /ask-all/);
  assert.match(schema.question.description, /跨资料库/);
  assert.equal(schema.topK.type, 'integer');
  assert.equal(schema.perVideo.type, 'integer', 'perVideo is part of the tool schema, not only the HTTP body');
  assert.match(schema.perVideo.description, /每个视频/);
  assert.match(String(await harness().tool.execute({ action: 'nope' })), /未知 action：nope.*ask-all/);
});

/* ------------------------------ HTTP handler ------------------------------ */

test('askAll HTTP handler: 400 on missing question, 200 with value+logs, 400 with error message', async () => {
  const url = new URL('http://x/ask-all');
  // Empty question → 400, no ctx touched, no LLM.
  let res = mkRes();
  await askAllRoute(routeArgs({ req: reqFor({}), res, url, settings: SETTINGS, ctx: fakeCtx('x') }));
  assert.equal(res.status, 400);
  assert.match(JSON.parse(res.body).error, /missing question/);

  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。');
  res = mkRes();
  await askAllRoute(routeArgs({ req: reqFor({ question: '学习率太大时会发生什么？', topK: 1 }), res, url, settings: SETTINGS, ctx }));
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.match(body.value.text, /学习率太大会震荡/);
  assert.equal(body.value.citations[0].id, 'xa');
  assert.ok(body.logs.some((l: string) => l.includes('检索全库')));
  assert.equal(ctx.calls.length, 1);
  const boom = fakeCtx(new Error('boom'));
  res = mkRes();
  await askAllRoute(routeArgs({ req: reqFor({ question: '学习率太大时会发生什么？' }), res, url, settings: SETTINGS, ctx: boom }));
  assert.equal(res.status, 400);
  assert.match(JSON.parse(res.body).error, /模型调用失败/);
});

/* ------------------------------ abort: retrieval + HTTP handler ------------------------------ */

test('retrieveCrossSources honors an AbortSignal during the candidate loop (stops scanning videos)', async () => {
  for (let i = 0; i < 4; i++) await seedVideo(`xab-${i}`, `学习率视频 ${i}`, [{ start: 0, end: 10, text: `学习率调整经验 ${i}` }]);
  const ac = new AbortController();
  const baseline = await ask.retrieveCrossSources('学习率调整经验', { topK: 4 });
  assert.equal(baseline.sources.length, 4);
  const progress: Array<[number, number]> = [];
  const pending = ask.retrieveCrossSources('学习率调整经验', {
    topK: 4,
    signal: ac.signal,
    onProgress: ({ current, total }: { current: number; total: number }) => {
      progress.push([current, total]);
      if (current === 2) ac.abort();
    },
  });
  await assert.rejects(pending, (e) => errorLike(e).name === 'AbortError' && errorLike(e).code === 'ABORTED');
  assert.deepEqual(progress[0], [1, baseline.candidates], 'onProgress reports measured candidate progress');
  assert.ok(
    progress.some(([c]) => c === 2),
    'abort was requested from the progress callback'
  );
  assert.equal(
    progress.some(([c]) => c > 2),
    false,
    'the loop stopped at the abort instead of scanning every candidate'
  );
});

test('opAskAll forwards the signal into retrieval and rejects when aborted mid-retrieval (before any LLM call)', async () => {
  await seedVideo('xam', '梯度下降实战', SEG_A);
  await seedVideo('xam-b', '学习率入门', [{ start: 0, end: 10, text: '学习率太大会导致训练震荡' }]);
  const ctx = fakeCtx('should not be called');
  const ac = new AbortController();
  const p = ops.opAskAll({ question: '学习率太大时会发生什么？', perVideo: 1 }, { settings: SETTINGS, log: () => {}, ctx, signal: ac.signal });
  ac.abort();
  await assert.rejects(p, (e) => errorLike(e).name === 'AbortError');
  assert.equal(ctx.calls.length, 0, 'aborted retrieval must not call the LLM');
});

test('opAskAll reports measured retrieval progress through setProgress and passes perVideo to retrieval', async () => {
  await seedVideo('xap', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。');
  const progress: JobProgress[] = [];
  const res = await ops.opAskAll(
    { question: '学习率太大时会发生什么？', topK: 1, perVideo: 1 },
    {
      settings: SETTINGS,
      log: () => {},
      ctx,
      setProgress: (p) => {
        progress.push(p);
      },
    }
  );
  assert.equal(res.sources.length, 1);
  assert.equal(res.sources[0]!.segments.length, 1, 'perVideo=1 caps each video at one segment');
  assert.ok(
    progress.some((p) => p.mode === 'measured' && (p.total ?? 0) >= 1 && (p.current ?? 0) >= 1),
    'measured retrieval progress is reported'
  );
  assert.ok(
    progress.some((p) => p.mode === 'indeterminate' && /回答/.test(p.phase ?? '')),
    'LLM phase is reported as indeterminate'
  );
});

test('askAll HTTP handler: body perVideo is forwarded to retrieval and changes the retrieved count', async () => {
  await seedVideo('xh1', '梯度下降实战', SEG_A);
  await seedVideo('xh2', '优化器与预热', SEG_B);
  const url = new URL('http://x/ask-all');
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。');
  const res = mkRes();
  await askAllRoute(routeArgs({ req: reqFor({ question: 'warmup 预热怎么影响学习率？', topK: 2, perVideo: 1 }), res, url, settings: SETTINGS, ctx }));
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body) as ApiPayload<AskAllResult>;
  assert.equal(body.value.retrieved, 2, 'perVideo=1 keeps one segment per source (without it xh1 would contribute 2)');
  assert.equal(body.value.sources.length, 2);
  assert.ok(body.value.sources.every((s) => s.segments.length === 1));
});

test('askAll HTTP handler: a client disconnect (res close before end) aborts the op and no response is written after abort', async () => {
  await seedVideo('xha', '梯度下降实战', SEG_A);
  await seedVideo('xhb', '优化器与预热', SEG_B);
  const url = new URL('http://x/ask-all');
  let release: (() => void) | null = null;
  const ctx: FakeCtx = {
    calls: [],
    llm: {
      stream(options: TestLlmOptions) {
        ctx.calls.push(options);
        return (async function* () {
          await new Promise<void>((r) => (release = r));
          if (options.signal?.aborted) {
            const e = new Error('aborted');
            e.name = 'AbortError';
            throw e;
          }
          yield { type: 'text-delta', text: '学习率太大会震荡 [#1 00:25]。' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
  const res = mkRes();
  let wroteAfterAbort = false;
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = function (status: number, headers?: Record<string, string>) {
    if (res.clientGone) wroteAfterAbort = true;
    origWriteHead(status, headers);
  };
  const pending = askAllRoute(routeArgs({ req: reqFor({ question: '学习率太大时会发生什么？', topK: 1, perVideo: 1 }), res, url, settings: SETTINGS, ctx }));
  for (let i = 0; i < 400 && !release; i++) await tick(5);
  assert.ok(release, 'LLM call started');
  assert.equal(ctx.calls.length, 1);
  assert.ok(ctx.calls[0]?.signal, 'the LLM call receives the HTTP handler AbortSignal');
  assert.equal(ctx.calls[0]?.signal.aborted, false, 'no false abort before a real disconnect');
  res.clientGone = true;
  res.writableEnded = false;
  res.emit('close');
  assert.equal(ctx.calls[0]?.signal.aborted, true, 'res close (not ended) aborts the signal forwarded to the op');
  release!();
  await pending;
  assert.equal(wroteAfterAbort, false, 'nothing is written to the response after the client disconnected');
  assert.equal(res.status, 0);
});

test('askAll HTTP handler: a normal response end (close after end) does not false-abort; req aborted aborts before LLM', async () => {
  await seedVideo('xhc', '梯度下降实战', SEG_A);
  const url = new URL('http://x/ask-all');
  // mkRes emits 'close' from end(): if the handler treated that as a disconnect the op would be aborted and fail.
  const res = mkRes();
  await askAllRoute(routeArgs({ req: reqFor({ question: '学习率太大时会发生什么？' }), res, url, settings: SETTINGS, ctx: fakeCtx('学习率太大会震荡 [#1 00:25]。') }));
  assert.equal(res.status, 200);
  assert.equal(res.writableEnded, true);
  // req 'aborted' path: abort arrives before the async body iteration completes.
  const acCtx = fakeCtx('should not be called');
  const r2 = mkRes();
  const req2 = new EventEmitter() as MockReq;
  let first = true;
  req2[Symbol.asyncIterator] = async function* () {
    yield Buffer.from(JSON.stringify({ question: '学习率太大时会发生什么？' }));
    if (first) {
      first = false;
      req2.emit('aborted');
    }
  };
  await askAllRoute(routeArgs({ req: req2, res: r2, url, settings: SETTINGS, ctx: acCtx }));
  assert.equal(acCtx.calls.length, 0, 'a req aborted event aborts before the LLM call');
  assert.equal(r2.status, 0, 'no response is written for an aborted request');
});

/* ------------------------------ ask-all as a job ------------------------------ */

test('POST /jobs {action:ask-all} runs, reports logs/progress, and GET /job returns the full result {text,citations,sources,retrieved}', async () => {
  await seedVideo('xja', '梯度下降实战', SEG_A);
  await seedVideo('xjb', '优化器与预热', SEG_B);
  // xja is retrieved with only its 00:40 segment (perVideo=1), so cite [#2 00:45] (inside that segment).
  const ctx = fakeCtx('预热让学习率从很小逐渐升高 [#1 00:05]；学习率太大会震荡 [#2 00:45]。');
  const url = new URL('http://x/jobs');
  const res = mkRes();
  await startJobRoute(routeArgs({ req: reqFor({ action: 'ask-all', question: 'warmup 预热怎么影响学习率？', topK: 2, perVideo: 1 }), res, url, settings: SETTINGS, ctx }));
  assert.equal(res.status, 200);
  const started = JSON.parse(res.body);
  assert.equal(started.ok, true);
  assert.equal(started.value.action, 'ask-all');
  const job = await waitJobSettled(started.value.id);
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.error, null);
  assert.ok(
    job.logs.some((l) => l.includes('检索全库')),
    'job logs include retrieval'
  );
  assert.ok(job.progress, 'job progress is recorded');
  const getRes = mkRes();
  await getJobRoute(routeArgs({ req: reqFor({}), res: getRes, url: new URL(`http://x/job?id=${encodeURIComponent(job.id)}`), settings: SETTINGS, ctx }));
  assert.equal(getRes.status, 200);
  interface JobValue {
    action: string;
    status: string;
    result: AskAllResult;
    resultRef: string | null;
    logs: string[];
  }
  const value = JSON.parse(getRes.body).value as JobValue;
  assert.ok(job.result);
  assert.equal(value.action, 'ask-all');
  assert.equal(value.status, 'done');
  assert.equal(value.result.text, job.result.text);
  assert.equal(value.result.citations.length, 2);
  assert.equal(value.result.sources.length, 2);
  assert.equal(value.result.retrieved, 2, 'perVideo=1 caps retrieved segments to one per source video');
  assert.ok(
    value.result.sources.every((s) => s.url === `https://example.test/${s.id}`),
    'job result sources keep meta.url for citation time-jump'
  );
  assert.equal(value.resultRef, null, 'ask-all has no per-video export snapshot');
  assert.deepEqual(value.logs, job.logs);
  const exportsDir = await readdir(join(HOME, 'exports')).catch(() => []);
  assert.equal(
    exportsDir.some((f) => f.includes('ask-all')),
    false,
    'no exports snapshot is written for ask-all'
  );
});

test('POST /jobs {action:ask-all}: missing question settles as an error job; empty library returns the fallback without an LLM', async () => {
  const ctx = fakeCtx('should not be called');
  const url = new URL('http://x/jobs');
  let res = mkRes();
  await startJobRoute(routeArgs({ req: reqFor({ action: 'ask-all', question: '   ' }), res, url, settings: SETTINGS, ctx }));
  assert.equal(res.status, 200, 'the job starts; validation happens in the operation');
  const bad = await waitJobSettled(JSON.parse(res.body).value.id);
  assert.equal(bad.status, 'error');
  assert.ok(bad.error);
  assert.match(bad.error.message, /缺少 question/);
  assert.equal(ctx.calls.length, 0);
  res = mkRes();
  await startJobRoute(routeArgs({ req: reqFor({ action: 'ask-all', question: '量子纠缠退相干' }), res, url, settings: SETTINGS, ctx }));
  const empty = await waitJobSettled(JSON.parse(res.body).value.id);
  assert.equal(empty.status, 'done');
  assert.ok(empty.result);
  assert.equal(empty.result.text, ask.NO_CROSS_MATCH_ANSWER);
  assert.deepEqual(empty.result.sources, []);
  assert.equal(empty.result.retrieved, 0);
  assert.equal(ctx.calls.length, 0, 'no-match job never calls the LLM');
});

test('POST /jobs {action:ask-all}: read-only (never conflicts with per-video writes) and triggers no conflict', async () => {
  const blocker = jm.startJob(
    'summary',
    { id: 'xj-conflict' },
    (_log: (message: string) => void, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  try {
    await seedVideo('xjc', '梯度下降实战', SEG_A);
    const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。');
    const res = mkRes();
    await startJobRoute(routeArgs({ req: reqFor({ action: 'ask-all', question: '学习率太大时会发生什么？' }), res, url: new URL('http://x/jobs'), settings: SETTINGS, ctx }));
    assert.equal(res.status, 200, 'ask-all is not blocked by an unrelated per-video write');
    const job = await waitJobSettled(JSON.parse(res.body).value.id);
    assert.equal(job.status, 'done');
    assert.equal(jm.jobConflict('ask-all', { question: '学习率' }), null, 'ask-all never conflicts');
    assert.equal(jm.jobConflict('ask-all', { id: 'xj-conflict' }), null, 'ask-all never conflicts even with an id');
  } finally {
    blocker.controller!.abort();
    await waitJobSettled(blocker.id);
  }
});

test('POST /jobs {action:ask-all}: POST /jobs/cancel aborts a running ask-all job and settles it as cancelled', async () => {
  await seedVideo('xkd', '梯度下降实战', SEG_A);
  const ctx: FakeCtx = {
    calls: [],
    llm: {
      stream(options: TestLlmOptions) {
        return (async function* () {
          // Wait until the job signal aborts (or a long timeout), then throw AbortError like a real aborted stream.
          await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(undefined), 5000);
            options.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                resolve(undefined);
              },
              { once: true }
            );
          });
          if (options.signal?.aborted) {
            const e = new Error('aborted');
            e.name = 'AbortError';
            throw e;
          }
          yield { type: 'text-delta', text: 'late' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
  const url = new URL('http://x/jobs');
  let res = mkRes();
  await startJobRoute(routeArgs({ req: reqFor({ action: 'ask-all', question: '学习率太大时会发生什么？' }), res, url, settings: SETTINGS, ctx }));
  const id = JSON.parse(res.body).value.id;
  for (let i = 0; i < 400; i++) {
    const j = jm.jobs.get(id);
    if (j?.status === 'running' && j.logs.some((l: string) => l.includes('生成跨视频回答'))) break;
    await tick(5);
  }
  res = mkRes();
  await cancelJobRoute(routeArgs({ req: reqFor({ id }), res, url, settings: SETTINGS, ctx }));
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).value.cancelling, true);
  const settled = await waitJobSettled(id);
  assert.equal(settled.status, 'cancelled');
  assert.ok(settled.finishedAt);
});

test('jobExecutor(ask-all) resolves the registered handler; unknown/prototype actions still return null', async () => {
  const { jobExecutor } = await import('../../src/host/http/routes/jobs.ts');
  const deps = { getSettings: async () => SETTINGS as unknown as Settings, getCtx: () => fakeCtx('x') };
  assert.equal(typeof jobExecutor('ask-all', { question: '学习率' }, deps), 'function', 'ask-all is a registered job handler');
  assert.equal(jobExecutor('toString', {}, deps), null);
  assert.equal(jobExecutor('nope', {}, deps), null);
});
