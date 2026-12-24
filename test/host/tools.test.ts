import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-tools-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});
const { toolsFor } = await import('../../src/host/tools.ts');
const kb = await import('../../src/host/library/knowledge.ts');
const jm = await import('../../src/host/runtime/jobs.ts');
import { errorLike } from '../../src/host/shared/errors.ts';

interface TestToolProperty {
  type: string;
  description?: string;
  items?: { type: string };
}

interface TestTool {
  parameters: { properties: Record<string, TestToolProperty>; required: string[] };
  execute(args: Record<string, unknown>, exec?: { signal?: AbortSignal }): Promise<string>;
}

type OpOptions = import('../../src/host/ops.ts').OpOptions;
type ToolDepsForTest = import('../../src/host/tools.ts').ToolDeps;
type CallEntry = ['ingest' | 'learn' | 'summary' | 'notes' | 'cards' | 'quiz' | 'ask' | 'askAll' | 'export' | 'delete', Record<string, unknown>];
type HarnessOverrides = Partial<ToolDepsForTest>;

function harness(overrides: HarnessOverrides = {}) {
  const calls: CallEntry[] = [];
  const meta = { id: 'yt-abc', title: 'T', author: 'A', duration: 65, url: 'https://example.test/v', transcriptSource: 'youtube-auto:en', transcriptChars: 10, files: {} };
  const deps = {
    opIngest: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['ingest', p]);
      return { id: 'yt-abc', meta };
    },
    opLearn: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['learn', p]);
      return {
        id: 'yt-abc',
        meta,
        summary: { text: 'S' },
        notes: { notes: { title: 'N', chapters: [] } },
        cards: { cards: [{ q: 'Q', a: 'A' }] },
        quiz: { quiz: [{ q: 'Q', options: ['a'], answer: 'A', explain: 'E' }] },
      };
    },
    opSummary: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['summary', p]);
      return { text: 'S' };
    },
    opNotes: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['notes', p]);
      return { notes: { title: 'N', chapters: [] } };
    },
    opCards: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['cards', p]);
      return { cards: [] };
    },
    opQuiz: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['quiz', p]);
      return { quiz: [] };
    },
    opAsk: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['ask', p]);
      return { text: 'A', citations: [] };
    },
    opExport: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['export', p]);
      return { path: '/tmp/notes.md', chars: 1 };
    },
    opDelete: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['delete', p]);
      return { deleted: true };
    },
    ...overrides,
  };
  // The tool surface is typed by defineTool for real DSH contexts; this lightweight harness passes a partial context.
  return { tool: toolsFor({ current: null }, deps)[0] as unknown as TestTool, calls, meta };
}

test('tool schema declares ids array for pack', () => {
  const { tool } = harness();
  const ids = tool.parameters.properties['ids']!;
  assert.equal(ids.type, 'array');
  assert.equal(ids.items?.type, 'string');
  assert.deepEqual(tool.parameters.required, ['action'], 'action stays required');
});

test('tool schema declares perVideo (integer, ask-all per-video segment cap) next to topK', () => {
  const { tool } = harness();
  const p = tool.parameters.properties;
  const topK = p['topK']!;
  const perVideo = p['perVideo']!;
  assert.equal(topK.type, 'integer');
  assert.equal(perVideo.type, 'integer');
  assert.match(perVideo.description ?? '', /ask-all|ask 不带 id\/url/);
  assert.match(perVideo.description ?? '', /每个视频/);
  assert.match(perVideo.description ?? '', /默认 4/);
  assert.deepEqual(tool.parameters.required, ['action'], 'perVideo is optional');
});

test('ingest dispatches to opIngest only (never summary/notes/cards/quiz)', async () => {
  const { tool, calls } = harness();
  const out = await tool.execute({ action: 'ingest', url: 'https://example.test/v' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['ingest']
  );
  assert.match(out, /已转写/);
});

test('learn routes to opLearn (which orchestrates ingest and the AI steps)', async () => {
  const { tool, calls } = harness();
  const out = await tool.execute({ action: 'learn', url: 'https://example.test/v' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['learn']
  );
  assert.match(out, /已处理/);
  assert.match(out, /AI 总结/);
});

test('learn keeps other results when one step fails', async () => {
  const { tool, calls } = harness({
    opLearn: async (p: Record<string, unknown>, _o: OpOptions) => {
      calls.push(['learn', p]);
      const meta = { id: 'yt-abc', title: 'T', author: 'A', duration: 65, url: 'u', transcriptSource: 'x', transcriptChars: 1 };
      return { id: 'yt-abc', meta, summary: { text: 'S' }, notesError: 'notes failed' };
    },
  });
  const out = await tool.execute({ action: 'learn', url: 'https://example.test/v' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['learn']
  );
  assert.match(out, /知识点笔记未生成/);
});

test('ask, export, delete route to their own ops', async () => {
  const { tool, calls } = harness();
  await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' });
  await tool.execute({ action: 'export', id: 'yt-abc' });
  await tool.execute({ action: 'delete', id: 'yt-abc' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['ask', 'export', 'delete']
  );
  assert.equal(calls[0]![1]['question'], 'why');
});

test('pack passes ids through and defaults to null', async () => {
  const seen: Array<[string[] | null, Record<string, unknown>]> = [];
  const { tool } = harness({
    buildKnowledgePack: async (ids, opts) => {
      seen.push([ids, opts]);
      return { dir: '/tmp/pack', manifest: { count: 1 } };
    },
  });
  await tool.execute({ action: 'pack', ids: ['a', 'b'], includeTranscript: true });
  await tool.execute({ action: 'pack' });
  assert.deepEqual(seen[0]![0], ['a', 'b']);
  assert.equal(seen[0]![1]['includeTranscript'], true);
  assert.equal(seen[1]![0], null);
});

test('validation rejects a non-string action and accepts an unknown action gracefully', async () => {
  const { tool, calls } = harness();
  await assert.rejects(tool.execute({ action: 42 }), /must be/);
  assert.match(await tool.execute({ action: 'nope' }), /未知 action/);
  assert.equal(calls.length, 0);
});

test('unknown action and missing url return friendly errors', async () => {
  const { tool, calls } = harness();
  assert.match(await tool.execute({ action: 'learn' }), /缺少 url/);
  assert.match((await tool.execute({ action: 'doctor', url: 'x' })) ?? '', /.*/);
  assert.equal(calls.length, 0);
});

test('execute forwards the caller-owned AbortSignal to operations and rethrows AbortError', async () => {
  const seen: Array<AbortSignal | undefined> = [];
  const { tool } = harness({
    opAsk: async (_p, o) => {
      seen.push(o.signal);
      return { text: 'A', citations: [] };
    },
  });
  const ac = new AbortController();
  await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' }, { signal: ac.signal });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], ac.signal, 'the exact signal object is forwarded');

  const { tool: t2 } = harness({
    opAsk: async () => {
      const e = new Error('cancelled');
      e.name = 'AbortError';
      throw e;
    },
  });
  await assert.rejects(t2.execute({ action: 'ask', id: 'yt-abc', question: 'why' }, { signal: new AbortController().signal }), (e) => errorLike(e).name === 'AbortError');
});

test('execute turns a pre-aborted signal into a rejected AbortError, not an error string', async () => {
  const ac = new AbortController();
  ac.abort();
  const { tool } = harness({
    opIngest: async (_p, o) => {
      if (o.signal?.aborted) {
        const e = new Error('cancelled');
        e.name = 'AbortError';
        throw e;
      }
      return { id: 'x', meta: {} };
    },
  });
  await assert.rejects(tool.execute({ action: 'ingest', url: 'https://example.test/v' }, { signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
});

/* ---------- jobConflict before tool actions (P2): the agent tool shares the per-video job mutex ---------- */

const waitJobSettled = async (id: string, ms = 2000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const j = jm.jobs.get(id);
    if (!j || j.status !== 'running') return j;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`job did not settle: ${id}`);
};

test('tool: running job blocks conflicting write actions before any op is called; unrelated target still runs', async () => {
  // The blocker id is also the YouTube id for https://youtu.be/abcdefghijk, so the id-based AND URL-based
  // actions both resolve to the same jobTargetKey.
  const blocker = jm.startJob(
    'summary',
    { id: 'yt-abcdefghijk' },
    (_log: (m: string) => void, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  try {
    const { tool, calls } = harness();
    const blocked = [
      { action: 'summary', id: 'yt-abcdefghijk' },
      { action: 'notes', id: 'yt-abcdefghijk' },
      { action: 'cards', id: 'yt-abcdefghijk' },
      { action: 'quiz', id: 'yt-abcdefghijk' },
      { action: 'ask', id: 'yt-abcdefghijk', question: 'why' },
      { action: 'export', id: 'yt-abcdefghijk' },
      { action: 'delete', id: 'yt-abcdefghijk' },
      { action: 'learn', url: 'https://youtu.be/abcdefghijk' },
      { action: 'ingest', url: 'https://youtu.be/abcdefghijk' },
    ];
    for (const args of blocked) {
      const out = await tool.execute(args);
      assert.match(String(out), /无法执行/, `${args.action} is refused with a readable conflict message`);
      assert.match(String(out), /正在运行|已有任务/, `${args.action} message carries the conflict reason`);
    }
    assert.equal(calls.length, 0, 'no op is called while the target video has a running job');

    // Another video is not blocked by this job: delete proceeds to its op.
    assert.match(String(await tool.execute({ action: 'delete', id: 'yt-zzzzzzzzzzz' })), /已删除 yt-zzzzzzzzzzz/);
    assert.deepEqual(
      calls.map(([name]) => name),
      ['delete']
    );

    // ask-all is read-only and never checks jobConflict.
    const crossCalls: Array<[string, Record<string, unknown>]> = [];
    const askAll = harness({
      opAskAll: async (p) => {
        crossCalls.push(['askAll', p]);
        return { text: '跨视频答案', citations: [], sources: [], retrieved: 0 };
      },
    });
    const cross = await askAll.tool.execute({ action: 'ask-all', question: '学习率' });
    assert.match(String(cross), /跨视频答案/);
    assert.equal(crossCalls.length, 1, 'a running per-video job does not block ask-all');
    // ask without id/url is the cross-video path too and stays unblocked.
    await askAll.tool.execute({ action: 'ask', question: '学习率' });
    assert.equal(crossCalls.length, 2);
  } finally {
    blocker.controller!.abort();
    await waitJobSettled(blocker.id);
  }
  // Once the job settled, the same action is no longer refused (and reaches its op).
  const { id } = await seedVideo({ id: 'yt-abcdefghijk', title: '冲突解除' });
  const post = harness();
  const out = String(await post.tool.execute({ action: 'summary', id }));
  assert.match(out, /总结正文|S$/);
  assert.deepEqual(
    post.calls.map(([name]) => name),
    ['summary']
  );
});

test('tool: url-started ingest job conflicts with same-video tool actions via normalized URL keys; url resolution is not needed for the check', async () => {
  const blocker = jm.startJob(
    'ingest',
    { url: 'https://www.youtube.com/watch?v=abcdefghijk' },
    (_log: (m: string) => void, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  try {
    const { tool, calls } = harness();
    // A different URL spelling of the same video is refused; the message names the running action.
    const out = String(await tool.execute({ action: 'summary', id: 'yt-abcdefghijk' }));
    assert.match(out, /无法执行 summary/);
    assert.match(out, /ingest/);
    const outUrl = String(await tool.execute({ action: 'ingest', url: 'https://youtu.be/abcdefghijk' }));
    assert.match(outUrl, /无法执行 ingest/);
    assert.equal(calls.length, 0);
    // A different URL is fine as far as the mutex is concerned (op is called).
    const other = harness();
    await other.tool.execute({ action: 'ingest', url: 'https://youtu.be/zzzzzzzzzzz' });
    assert.deepEqual(
      other.calls.map(([name]) => name),
      ['ingest']
    );
  } finally {
    blocker.controller!.abort();
    await waitJobSettled(blocker.id);
  }
});

/* ---------- real-library action coverage: list / show / search / tag / import-pack ---------- */

const LIB = join(HOME, 'library');
let seq = 0;

/** Seed one video directory under the temp data root with the fields list/show/search read. */
interface SeedOver {
  id?: string;
  title?: string;
  author?: string;
  duration?: number;
  tags?: string[];
  collections?: string[];
  updatedAt?: string;
  meta?: Record<string, unknown>;
  summary?: unknown;
  notes?: unknown;
  cards?: unknown;
  quiz?: unknown;
  transcript?: unknown;
}

async function seedVideo(over: SeedOver = {}) {
  const id = over.id || `seed-${++seq}`;
  const dir = join(LIB, id);
  await mkdir(dir, { recursive: true });
  const meta = {
    id,
    platform: 'youtube',
    title: over.title ?? '视频标题',
    author: over.author ?? '作者',
    duration: over.duration ?? 125,
    url: `https://example.test/${id}`,
    tags: over.tags || [],
    collections: over.collections || [],
    favorite: false,
    transcriptSource: 'youtube-auto:en',
    transcriptChars: 9,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: over.updatedAt || '2026-01-01T00:00:00.000Z',
    ...(over.meta || {}),
  };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta));
  const files = { 'summary.json': over.summary, 'notes.json': over.notes, 'cards.json': over.cards, 'quiz.json': over.quiz, 'transcript.json': over.transcript };
  for (const [name, value] of Object.entries(files)) {
    if (value !== undefined) await writeFile(join(dir, name), JSON.stringify(value));
  }
  return { id, dir, meta };
}

test('list returns the empty-library hint when there are no videos', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { tool } = harness();
  const out = await tool.execute({ action: 'list' });
  assert.match(String(out), /资料库还是空的/);
});

test('list renders one compact line per video with platform, transcript, summary and card state', async () => {
  await rm(LIB, { recursive: true, force: true });
  const a = await seedVideo({
    id: 'list-a',
    title: '列表甲',
    author: '甲作者',
    duration: 65,
    tags: ['T'],
    meta: { summary: { chars: 5 }, notes: { title: 'n', chapters: 2 }, cardCount: 3 },
  });
  await seedVideo({ id: 'list-b', title: '列表乙', author: '', duration: 3700, meta: { platform: 'bilibili', transcriptSource: null }, updatedAt: '2026-01-02T00:00:00.000Z' });
  const { tool } = harness();
  const out = String(await tool.execute({ action: 'list' }));
  const rows = out.split('\n');
  assert.equal(rows.length, 2, 'one line per video, newest first');
  assert.match(rows[0] ?? '', /list-b \[B站\] · 列表乙（未知作者，1:01:40）· 转写:无 · 总结:无 · 笔记:无 · 卡片:0/);
  assert.match(rows[1] ?? '', /list-a \[YouTube\] · 列表甲（甲作者，01:05）· 转写:youtube-auto:en · 总结:有 · 笔记:有 · 卡片:3/);
  assert.ok(out.includes(a.id));
});

test('show reports friendly not-found for an unknown id and JSON detail for a seeded video', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { tool, calls } = harness();
  assert.match(String(await tool.execute({ action: 'show', id: 'missing-x' })), /找不到视频 missing-x/);
  assert.equal(calls.length, 0);
  const { id, dir } = await seedVideo({
    id: 'show-a',
    title: '展示视频',
    summary: { text: 'S'.repeat(900) },
    notes: {
      title: '我的笔记',
      chapters: [
        { start: 0, title: 'c1', points: [] },
        { start: 10, title: 'c2', points: [] },
      ],
    },
    cards: [
      { q: 'Q', a: 'A' },
      { q: 'Q2', a: 'A2' },
    ],
    quiz: [{ q: 'Q', options: ['a'], answer: 'A', explain: 'E' }],
    transcript: {
      segments: [
        { start: 0, end: 2, text: 'hi' },
        { start: 2, end: 4, text: 'there' },
      ],
    },
  });
  const out = String(await tool.execute({ action: 'show', id }));
  const got = JSON.parse(out);
  assert.equal(got.meta.id, 'show-a');
  assert.equal(got.transcriptSegments, 2);
  assert.equal(got.summary, 'S'.repeat(800), 'summary is truncated to 800 chars in show');
  assert.equal(got.notesTitle, '我的笔记');
  assert.equal(got.chapterCount, 2);
  assert.equal(got.cardCount, 2);
  assert.equal(got.quizCount, 1);
  assert.equal(got.dataRoot, dir);
  assert.deepEqual(got.files, null, 'missing meta.files renders as null');
});

test('show resolves a YouTube URL through the default adapter when args.id is absent', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { id } = await seedVideo({ id: 'yt-dQw4w9WgXcQ', title: 'URL 展示' });
  const { tool } = harness();
  const got = JSON.parse(String(await tool.execute({ action: 'show', url: 'https://youtu.be/dQw4w9WgXcQ' })));
  assert.equal(got.meta.id, id);
});

test('search returns a friendly miss and formatted hits with tags and snippet', async () => {
  await rm(LIB, { recursive: true, force: true });
  kb.clearSearchCache();
  const { tool } = harness();
  assert.match(String(await tool.execute({ action: 'search', query: '量子隧穿' })), /没有匹配「量子隧穿」/);
  await seedVideo({ id: 'search-a', title: '线性代数导论', author: '数学老师', duration: 65, tags: ['数学', '矩阵'], summary: { text: '矩阵乘法与特征值' } });
  await seedVideo({ id: 'search-b', title: '另一个视频', author: '别的', tags: ['数学'] });
  const out = String(await tool.execute({ action: 'search', query: '矩阵' }));
  assert.match(out, /- search-a \[YouTube\] 线性代数导论（数学老师，01:05） 标签:数学\/矩阵/);
  assert.match(out, /矩阵乘法与特征值/);
  assert.ok(!out.includes('search-b'));
  // Filters are passed through to searchLibrary: tag=数学 matches both, platform=youtube narrows nothing, platform=bilibili misses.
  assert.match(String(await tool.execute({ action: 'search', query: '', tag: '数学' })), /search-a[\s\S]*search-b/);
  assert.match(String(await tool.execute({ action: 'search', query: '矩阵', platform: 'bilibili' })), /没有匹配/);
});

test('tag normalizes comma-separated tags and persists them into meta.json', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { id } = await seedVideo({ id: 'tag-a', tags: ['old'] });
  const { tool, calls } = harness();
  assert.match(String(await tool.execute({ action: 'tag', id: 'missing-tag', tags: 'x' })), /找不到视频 missing-tag/);
  const out = String(await tool.execute({ action: 'tag', id, tags: '数学 , 矩阵,数学, #数学,  ' }));
  assert.match(out, /已更新标签：tag-a → 数学, 矩阵/);
  const saved = JSON.parse(await readFile(join(LIB, id, 'meta.json'), 'utf8'));
  assert.deepEqual(saved.tags, ['数学', '矩阵']);
  // Blank tags clear the list and render the explicit empty marker.
  assert.match(String(await tool.execute({ action: 'tag', id, tags: '' })), /（无）/);
  assert.deepEqual(JSON.parse(await readFile(join(LIB, id, 'meta.json'), 'utf8')).tags, []);
  assert.equal(calls.length, 0);
});

test('import-pack requires dir, reports a successful import, and appends per-item errors', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { tool, calls } = harness();
  assert.match(String(await tool.execute({ action: 'import-pack' })), /缺少 dir/);
  assert.equal(calls.length, 0);
  const pack = join(HOME, 'pack-ok');
  await mkdir(join(pack, 'videos', 'pack-a'), { recursive: true });
  await writeFile(join(pack, 'manifest.json'), JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: [{ id: 'pack-a', title: '包里标题' }] }));
  await writeFile(join(pack, 'videos', 'pack-a', 'meta.json'), JSON.stringify({ id: 'pack-a', title: '包里标题', url: 'https://example.test/pack-a' }));
  await writeFile(join(pack, 'videos', 'pack-a', 'summary.md'), '# 包里标题\n\n包总结\n');
  const ok = String(await tool.execute({ action: 'import-pack', dir: pack }));
  assert.match(ok, /已导入知识包：.*（共 1 个，导入 1 个，跳过已存在 0 个）/);
  assert.ok(ok.includes(pack));
  assert.ok(await readFile(join(LIB, 'pack-a', 'meta.json'), 'utf8'));
  // Second import skips the existing id; include one invalid item to exercise the error suffix.
  const pack2 = join(HOME, 'pack-mixed');
  await mkdir(join(pack2, 'videos', 'pack-a'), { recursive: true });
  await writeFile(join(pack2, 'videos', 'pack-a', 'meta.json'), JSON.stringify({ id: 'pack-a', title: '包里标题' }));
  await mkdir(join(pack2, 'videos', 'bad id'), { recursive: true });
  await writeFile(join(pack2, 'manifest.json'), JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: [{ id: 'pack-a' }, { id: 'bad id' }] }));
  const mixed = String(await tool.execute({ action: 'import-pack', dir: pack2 }));
  assert.match(mixed, /共 2 个，导入 0 个，跳过已存在 1 个；失败 1 项：bad id/);
  assert.match(mixed, /非法的视频 ID/);
});

test('summary / notes / cards / quiz return friendly not-found for unknown ids', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { tool, calls } = harness();
  for (const action of ['summary', 'notes', 'cards', 'quiz']) {
    assert.match(String(await tool.execute({ action, id: 'missing-op' })), /找不到视频 missing-op/);
  }
  assert.equal(calls.length, 0, 'no AI op is called for a missing video');
});

test('summary / notes / cards / quiz render the op results once a video exists', async () => {
  await rm(LIB, { recursive: true, force: true });
  const { id } = await seedVideo({ id: 'op-a', title: '操作视频', meta: { url: 'https://example.test/op-a' } });
  const seen: string[] = [];
  const { tool } = harness({
    opSummary: async () => {
      seen.push('summary');
      return { text: '总结正文' };
    },
    opNotes: async () => {
      seen.push('notes');
      return {
        notes: {
          title: '我的笔记',
          overview: '概览',
          chapters: [{ start: 5, title: '第一节', summary: '小结', points: [{ title: '要点', detail: '细节', evidence: [{ t: 65, quote: '原文' }] }] }],
          concepts: [{ term: '概念', meaning: '含义', t: 2 }],
          tips: ['易错'],
        },
      };
    },
    opCards: async () => {
      seen.push('cards');
      return {
        cards: [
          { q: '问', a: '答', t: 65 },
          { q: '问2', a: '答2' },
        ],
      };
    },
    opQuiz: async () => {
      seen.push('quiz');
      return { quiz: [{ q: '题目？', options: ['A选项', 'B. 已带前缀'], answer: 'B', explain: '因为' }] };
    },
  });
  const summary = String(await tool.execute({ action: 'summary', id }));
  assert.match(summary, /【操作视频】\nhttps:\/\/example\.test\/op-a\n\n总结正文/);
  const notes = String(await tool.execute({ action: 'notes', id }));
  assert.match(notes, /# 我的笔记/);
  assert.match(notes, /## \[00:05\] 第一节/);
  assert.match(notes, /\*\*要点\*\*：细节 \[01:05\]/);
  assert.match(notes, /\*\*概念\*\*：含义 \[00:02\]/);
  const cards = String(await tool.execute({ action: 'cards', id }));
  assert.match(cards, /1\. Q: 问\n {3}A: 答 \[01:05\]\n2\. Q: 问2\n {3}A: 答2/);
  const quiz = String(await tool.execute({ action: 'quiz', id }));
  assert.match(quiz, /1\. 题目？\n {3}A\. A选项\n {3}B\. 已带前缀\n {3}答案: B\n {3}解析: 因为/);
  assert.deepEqual(seen, ['summary', 'notes', 'cards', 'quiz']);
});

test('doctor returns the environment probe as pretty JSON without touching the library', async () => {
  const { tool } = harness();
  const out = String(await tool.execute({ action: 'doctor' }));
  const env = JSON.parse(out);
  assert.equal(typeof env.ffmpeg.ok, 'boolean');
  assert.equal(env.asr.engine, 'sherpa-onnx-whisper');
  assert.equal(env.qrcode.engine, 'uqr');
  assert.equal(env.dataRoot, HOME);
  assert.ok(out.includes('\n  "ffmpeg"'), 'pretty-printed with two-space indent');
});

test('a thrown dependency error is rendered as a friendly code/message string (non-abort)', async () => {
  const { tool } = harness({
    opAsk: async () => {
      const e = new Error('模型不可用') as Error & { code?: string };
      e.code = 'NO_MODEL';
      throw e;
    },
  });
  const out = String(await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' }));
  assert.match(out, /VidGlean（观笺）出错（NO_MODEL）：模型不可用/);
  const { tool: t2 } = harness({
    opAsk: async () => {
      throw new Error('plain failure');
    },
  });
  assert.match(String(await t2.execute({ action: 'ask', id: 'yt-abc', question: 'why' })), /出错（ERROR）：plain failure/);
});

test('import-pack registers manifest ids for conflict checks during the import and blocks overlapping writers', async () => {
  const pack = join(HOME, 'pack-tracked');
  await mkdir(join(pack, 'videos', 'tracked-a'), { recursive: true });
  await writeFile(join(pack, 'manifest.json'), JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: [{ id: 'tracked-a', title: 'Tracked' }] }));
  await writeFile(join(pack, 'videos', 'tracked-a', 'meta.json'), JSON.stringify({ id: 'tracked-a', title: 'Tracked' }));
  const seen = { conflict: null as string | null, found: false, active: false };
  const { tool } = harness({
    importKnowledgePack: async () => {
      seen.conflict = jm.jobConflict('summary', { id: 'tracked-a' });
      seen.found = Boolean(jm.findRunningJobFor('tracked-a'));
      seen.active = jm.listActiveOps().some((op) => op.action === 'import-pack' && Array.isArray(op.params.ids) && op.params.ids.includes('tracked-a'));
      throw new Error('probe stop');
    },
  });
  const out = String(await tool.execute({ action: 'import-pack', dir: pack }));
  assert.match(out, /出错|probe stop/);
  assert.ok(seen.conflict, 'a per-video writer is blocked while import-pack runs');
  assert.equal(seen.found, true, 'findRunningJobFor sees the import target');
  assert.equal(seen.active, true, 'the active op carries the manifest ids');
  assert.equal(
    jm.listActiveOps().some((op) => op.action === 'import-pack'),
    false,
    'release after the import'
  );
  assert.equal(jm.jobConflict('summary', { id: 'tracked-a' }), null);

  // A pre-existing writer on one of the manifest ids prevents the import from starting.
  const release = jm.beginActiveOp('summary', { id: 'tracked-a' });
  try {
    let called = false;
    const second = harness({
      importKnowledgePack: async () => {
        called = true;
        return null;
      },
    });
    const blocked = String(await second.tool.execute({ action: 'import-pack', dir: pack }));
    assert.match(blocked, /无法执行 import-pack|任务正在运行|已有任务/);
    assert.equal(called, false, 'the import does not start while a target writer is running');
  } finally {
    release();
  }
});
