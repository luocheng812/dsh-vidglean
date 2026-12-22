/** Cross-video Q&A: retrieval across the library, prompt/source numbering, verified citations, ops + tool + HTTP handler. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-ask-all-'));
process.env.VIDGLEAN_HOME = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});

const store = await import('../../src/host/library/store.js');
const kb = await import('../../src/host/library/knowledge.js');
const ask = await import('../../src/host/ai/ask.js');
const ops = await import('../../src/host/ops.js');
const { toolsFor } = await import('../../src/host/tools.js');
const { askAll: askAllRoute } = await import('../../src/host/http/routes/library.js');

const SETTINGS = { provider: 'p', model: 'm' };

/** Fake ctx.llm.stream: records every request; responder(options) returns text or an Error. */
function fakeCtx(responder) {
  const calls = [];
  return {
    calls,
    llm: {
      stream(options) {
        calls.push(options);
        const text = typeof responder === 'function' ? responder(options, calls.length - 1) : responder;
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

async function seedVideo(id, title, segments, extra = {}) {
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
  const { sources } = await ask.retrieveCrossSources(q);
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
  assert.equal(sources[0].title, '优化器与预热');
  assert.equal(sources[0].author, '作者xb');
  assert.equal(sources[0].duration, 120);
  assert.equal(sources[0].platform, 'bilibili');
  assert.equal(sources[0].segments.length, 2);
  assert.deepEqual(
    sources[0].segments.map((s) => s.start).sort((x, y) => x - y),
    [0, 20],
    'segments come back chronological'
  );
  assert.ok(sources[0].segments.every((s) => typeof s.text === 'string' && s.text.length > 0));
  assert.ok(sources[1].segments.some((s) => s.start === 20 && s.text.includes('学习率太大')));
  // Cross-video answer context: the weaker video is only kept because its transcript matches the question.
  assert.ok(sources[1].score < sources[0].score);
});

test('retrieveCrossSources: no lexical match returns [] without calling the LLM; topK and platform filters apply', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const none = await ask.retrieveCrossSources('量子纠缠退相干');
  assert.deepEqual(none, { sources: [], candidates: 0 });
  const { sources } = await ask.retrieveCrossSources('学习率', { topK: 1, platform: 'youtube' });
  assert.deepEqual(sources, []);
  const { sources: yt } = await ask.retrieveCrossSources('学习率', { topK: 1, platform: 'bilibili' });
  assert.equal(yt.length, 1);
  assert.equal(yt[0].id, 'xa');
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
  assert.equal(c[1].id, 'xb');
  assert.equal(c[1].t, 0);
  // A bare [mm:ss] has no source attribution; an unknown #9 is dropped; an out-of-range time is dropped.
  assert.deepEqual(ask.parseCrossCitations('裸时间 [00:25]，未知 [#9 00:25]，越界 [#1 09:59]，无标签 [#1]。', sources), []);
  // Timestamps in a source's gap within tolerance attach to the closest earlier retrieved segment (same rule as single-video).
  const gap = ask.parseCrossCitations('间隔 [#1 00:45]', sources);
  assert.equal(gap.length, 1);
  assert.equal(gap[0].t, 20);
});

/* ------------------------------ ops.opAskAll ------------------------------ */

test('opAskAll answers across two videos and returns source-attributed verified citations', async () => {
  const a = await seedVideo('xa', '梯度下降实战', SEG_A);
  const b = await seedVideo('xb', '优化器与预热', SEG_B);
  await seedVideo('xc', '数据库索引', SEG_C);
  // Source #1 is xb (优化器与预热), source #2 is xa (梯度下降实战).
  const answer = '预热让学习率从很小逐渐升高 [#1 00:05]；学习率太大会震荡 [#2 00:25]。';
  const ctx = fakeCtx(answer);
  const logs = [];
  const res = await ops.opAskAll({ question: 'warmup 预热怎么影响学习率？' }, { settings: SETTINGS, log: (m) => logs.push(m), ctx });
  assert.equal(ctx.calls.length, 1, 'one LLM call for the whole cross-video answer');
  const call = ctx.calls[0];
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
  assert.equal(res.sources[0].label, 1);
  assert.equal(res.retrieved, 4);
  assert.equal(res.citations.length, 2);
  const c1 = res.citations.find((c) => c.id === a);
  const c2 = res.citations.find((c) => c.id === b);
  assert.equal(c1.t, 20);
  assert.equal(c1.label, 2);
  assert.equal(c1.title, '梯度下降实战');
  assert.ok(c1.text.includes('学习率太大'));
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

test('opAskAll validates the question and honors abort before retrieval/LLM', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('x');
  await assert.rejects(ops.opAskAll({}, { settings: SETTINGS, log: () => {}, ctx }), /缺少 question/);
  await assert.rejects(ops.opAskAll({ question: '   ' }, { settings: SETTINGS, log: () => {}, ctx }), /缺少 question/);
  assert.equal(ctx.calls.length, 0);
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(ops.opAskAll({ question: '学习率' }, { settings: SETTINGS, log: () => {}, ctx, signal: ac.signal }), (e) => /** @type {any} */ (e)?.name === 'AbortError');
  assert.equal(ctx.calls.length, 0, 'pre-aborted call must not retrieve or call the LLM');
});

test('opAskAll drops unverifiable citations and never trusts a fabricated source/timestamp', async () => {
  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。编造 [#7 00:05] 与 [#1 08:00]。');
  const res = await ops.opAskAll({ question: '学习率太大时会发生什么？' }, { settings: SETTINGS, log: () => {}, ctx });
  assert.equal(res.citations.length, 1);
  assert.equal(res.citations[0].id, 'xa');
  assert.equal(res.citations[0].t, 20);
  assert.equal(res.sources.length, 1);
});

test('opAskAll forwards topK/platform/tag/collection filters and caps the context', async () => {
  const many = [];
  for (let i = 0; i < 8; i++)
    many.push(
      await seedVideo(`xm-${i}`, `学习率视频 ${i}`, [{ start: 0, end: 10, text: `第 ${i} 个视频讲学习率调整经验 ${'补充内容'.repeat(40)}` }], {
        tags: i === 0 ? ['target'] : ['other'],
      })
    );
  const ctx = fakeCtx('见各视频 [1 00:00]'.replace('[1 ', '[#1 '));
  const r = await ops.opAskAll({ question: '学习率调整经验', topK: 2 }, { settings: SETTINGS, log: () => {}, ctx });
  assert.equal(r.sources.length, 2);
  const prompt = ctx.calls[0].messages[0].content[0].text;
  assert.match(prompt, /【来源 #2】/);
  assert.ok(!prompt.includes('【来源 #3】'), 'topK must limit the number of sources');
  const filtered = await ops.opAskAll({ question: '学习率调整经验', topK: 8, tag: 'target' }, { settings: SETTINGS, log: () => {}, ctx });
  assert.equal(filtered.sources.length, 1);
  assert.equal(filtered.sources[0].id, 'xm-0');
  assert.match(ctx.calls[1].messages[0].content[0].text, /标签|学习率调整经验/);
  assert.ok(many.length === 8);
});

/* ------------------------------ tool surface ------------------------------ */

function harness(overrides = {}) {
  const calls = [];
  const deps = {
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
  return { tool: /** @type {any} */ (toolsFor({ current: null }, deps)[0]), calls };
}

test('tool: ask without id/url answers across the library; ask-all alias does the same; ask with id stays single-video', async () => {
  const { tool, calls } = harness();
  const out = String(await tool.execute({ action: 'ask', question: '预热怎么影响学习率？' }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'askAll');
  assert.equal(calls[0][1].question, '预热怎么影响学习率？');
  assert.match(out, /问题：预热怎么影响学习率？/);
  assert.match(out, /跨视频答案/);
  assert.match(out, /\[#1\] \[00:20\] 梯度下降实战（xa） 学习率太大会导致训练震荡/);
  assert.match(out, /【来源视频】/);
  assert.match(out, /- \[#1\] 梯度下降实战（xa，02:00）/);

  const alias = String(await tool.execute({ action: 'ask-all', question: '预热怎么影响学习率？' }));
  assert.equal(calls.length, 2);
  assert.equal(calls[1][0], 'askAll');
  assert.match(alias, /【依据】/);

  // Explicit id: the existing single-video path is unchanged.
  const single = await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' });
  assert.equal(calls.length, 3);
  assert.equal(calls[2][0], 'ask');
  assert.deepEqual(calls[2][1], { id: 'yt-abc', question: 'why' });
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
  await tool.execute({ action: 'ask-all', question: '学习率', topK: 2, platform: 'bilibili', tag: 'ml', collection: 'c1' }, { signal: ac.signal });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], { question: '学习率', topK: 2, platform: 'bilibili', tag: 'ml', collection: 'c1' });
  assert.equal(calls[0][2].signal, ac.signal, 'caller cancellation is forwarded to the op');
  const bad = harness({
    opAskAll: async () => {
      throw new Error('plain failure');
    },
  });
  assert.match(String(await bad.tool.execute({ action: 'ask-all', question: '学习率' })), /出错（ERROR）：plain failure/);
  const schema = harness().tool.parameters.properties;
  assert.match(schema.action.description, /ask-all/);
  assert.match(schema.question.description, /跨资料库/);
  assert.equal(schema.topK.type, 'integer');
  assert.match(String(await harness().tool.execute({ action: 'nope' })), /未知 action：nope.*ask-all/);
});

/* ------------------------------ HTTP handler ------------------------------ */

test('askAll HTTP handler: 400 on missing question, 200 with value+logs, 400 with error message', async () => {
  const mkRes = () => ({
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = String(body || '');
    },
  });
  const reqFor = (body) => ({
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body));
    },
  });
  const url = new URL('http://x/ask-all');
  // Empty question → 400, no ctx touched, no LLM.
  let res = mkRes();
  await askAllRoute({ req: reqFor({}), res, url, settings: SETTINGS, ctx: fakeCtx('x') });
  assert.equal(res.status, 400);
  assert.match(JSON.parse(res.body).error, /missing question/);

  await seedVideo('xa', '梯度下降实战', SEG_A);
  const ctx = fakeCtx('学习率太大会震荡 [#1 00:25]。');
  res = mkRes();
  await askAllRoute({ req: reqFor({ question: '学习率太大时会发生什么？', topK: 1 }), res, url, settings: SETTINGS, ctx });
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.match(body.value.text, /学习率太大会震荡/);
  assert.equal(body.value.citations[0].id, 'xa');
  assert.ok(body.logs.some((l) => l.includes('检索全库')));
  assert.equal(ctx.calls.length, 1);
  const boom = fakeCtx(new Error('boom'));
  res = mkRes();
  await askAllRoute({ req: reqFor({ question: '学习率太大时会发生什么？' }), res, url, settings: SETTINGS, ctx: boom });
  assert.equal(res.status, 400);
  assert.match(JSON.parse(res.body).error, /模型调用失败/);
});
