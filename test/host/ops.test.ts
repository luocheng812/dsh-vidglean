/** Orchestration tests for src/host/ops.js: summary / notes / cards / quiz / ask / export / learn. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: point VIDGLEAN_HOME at a fresh temp dir before importing any host module.
const HOME = await mkdtemp(join(tmpdir(), 'vg-ops-'));
process.env['VIDGLEAN_HOME'] = HOME;

const store = await import('../../src/host/library/store.ts');
const ops = await import('../../src/host/ops.ts');
const prompts = await import('../../src/host/ai/prompts.ts');
const { renderNotesMarkdown, renderSrt } = await import('../../src/host/ai/markdown.ts');
const { NO_MATCH_ANSWER } = await import('../../src/host/ai/ask.ts');
const { registerAdapter, unregisterAdapter } = await import('../../src/host/media/adapters.ts');
import type {
  Card,
  ChatEntry,
  JobProgress,
  LlmChunk,
  LlmStreamOptions,
  Notes,
  QuizItem,
  SummaryFile,
  TaskContext,
  Transcript,
  TranscriptSegment,
  VideoMeta,
} from '../../src/host/shared/types.ts';
import type { OpOptions, OpParams } from '../../src/host/ops.ts';

type TestLlmOptions = Omit<LlmStreamOptions, 'messages'> & {
  messages: [{ role: string; content: [{ type: string; text: string }] }];
};
type Responder = string | Error | ((options: TestLlmOptions, index: number) => string | Error);
interface FakeCtx extends TaskContext {
  calls: TestLlmOptions[];
  llm: { stream(options: LlmStreamOptions): AsyncGenerator<LlmChunk> };
}
interface TestRunOpts {
  settings: Record<string, unknown>;
  log: (m: string) => void;
  ctx: FakeCtx;
  signal?: AbortSignal | undefined;
  setProgress: (p: JobProgress) => void;
  logs: string[];
  progress: JobProgress[];
  [key: string]: unknown;
}
interface RunOverrides {
  settings?: Record<string, unknown>;
  signal?: AbortSignal;
}
interface WriteVideoOpts {
  meta?: Partial<VideoMeta>;
  notes?: Notes;
  summary?: SummaryFile;
  cards?: Card[];
  quiz?: QuizItem[];
  transcript?: Transcript;
}
interface PrepareOpts {
  log: (message: string) => void;
  proxy?: string;
  maxHeight?: number;
  cookie?: string;
  cookies?: string;
  page?: number;
  force?: boolean;
  keepMedia?: boolean;
  asrModel?: string;
  lang?: string;
  browser?: string;
}
interface PreparedCall {
  input: string;
  opts: PrepareOpts;
}
type OpsFn = (params: OpParams, opts: OpOptions) => Promise<unknown>;
type OpsCase = [OpsFn, OpParams];
interface AdapterCapabilities {
  usesCookies: boolean;
  acceptsYoutubeCookies: boolean;
  cookieKind: string;
}
interface TestAdapter {
  id: string;
  label: string;
  matches: (input: unknown) => boolean;
  resolveId: () => Promise<string>;
  prepare: (input: string, opts: PrepareOpts) => Promise<VideoMeta>;
  capabilities: Readonly<AdapterCapabilities>;
}

after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));

const SETTINGS = {
  provider: 'p',
  model: 'm',
  // An explicit proxy keeps opIngest from probing local proxy ports.
  youtubeProxy: 'http://127.0.0.1:9',
  youtubeMaxHeight: 720,
  keepMedia: false,
  asrModel: 'tiny',
  language: 'zh',
};

const SEGMENTS: TranscriptSegment[] = [
  { start: 0, end: 9, text: '开场：这节课讲梯度下降' },
  { start: 10, end: 19, text: '学习率太大就会震荡' },
  { start: 20, end: 29, text: '学习率太小收敛很慢' },
  { start: 30, end: 40, text: '总结：先设 0.01 再调小' },
];
const TRANSCRIPT: Transcript = { language: 'zh', duration: 120, segments: SEGMENTS };
const TRANSCRIPT_CHARS = SEGMENTS.reduce((n, s) => n + s.text.length, 0);

const SUMMARY_TEXT = [
  '## 一句话总结',
  '这节课讲梯度下降中学习率和步长的取舍。',
  '',
  '## 核心观点',
  '- 学习率太大会让训练震荡 [00:10]',
  '- 学习率太小收敛会很慢 [00:20]',
  '',
  '## 内容脉络',
  '- [00:00] 开场介绍梯度下降',
  '- [00:10] 说明学习率太大的后果',
  '- [00:20] 说明学习率太小的后果',
  '- [00:30] 给出初始学习率建议',
  '',
  '## 关键要点',
  '1. 学习率太大就会震荡 [00:10]',
  '2. 学习率太小收敛很慢 [00:20]',
  '3. 先设 0.01 再调小 [00:30]',
  '',
  '## 值得记住的说法',
  '“学习率太大就会震荡。” [00:10]',
  '',
  '## 适合谁看',
  '适合刚开始学习梯度下降的人。',
  '',
  '## 继续追问',
  '- 学习率如何衰减？',
  '- 为什么先设 0.01？',
  '- 学习率太大怎么办？',
].join('\n');

const NOTES_RESPONSE: Notes = {
  title: '梯度下降学习率',
  overview: '这节课讲梯度下降中学习率大小的取舍。',
  chapters: [
    {
      start: 10,
      title: '学习率太大的问题',
      summary: '学习率太大会导致震荡。',
      points: [{ title: '震荡', detail: '学习率太大就会震荡。', evidence: [{ t: 10, quote: '学习率太大就会震荡' }] }],
    },
    {
      start: 30,
      title: '学习率的设置',
      summary: '先设 0.01 再调小。',
      points: [{ title: '初始值', detail: '先设 0.01 再调小。', evidence: [{ t: 30, quote: '总结：先设 0.01 再调小' }] }],
    },
  ],
  concepts: [{ term: '学习率', meaning: '控制每步更新步长的超参数', t: 10 }],
  formulas: [{ name: '初始学习率', value: '0.01', note: '先设再调小', t: 30 }],
  tips: ['学习率太大会震荡'],
  takeaways: ['先设 0.01 再调小'],
};

const CARDS_RESPONSE: Card[] = [
  { q: '学习率太大会出现什么现象？', a: '训练会来回震荡。', t: 10, tag: '学习率' },
  { q: '梯度下降的学习率可以先设多少？', a: '先设 0.01 再调小。', t: 30, tag: '实践' },
];

const QUIZ_RESPONSE: QuizItem[] = [
  { q: '学习率太大会导致什么？', type: 'choice', options: ['A. 震荡', 'B. 收敛更快'], answer: 'A', explain: '学习率太大就会震荡。', t: 10 },
  { q: '学习率太小会怎样？', type: 'short', options: [], answer: '收敛很慢', explain: '学习率太小收敛很慢。', t: 20 },
  { q: '视频建议的初始学习率是多少？', type: 'choice', options: ['A. 0.01', 'B. 1'], answer: 'A', explain: '先设 0.01 再调小。', t: 30 },
];

const ASK_QUESTION = '学习率太大时会发生什么？';
const ASK_ANSWER = '学习率太大时训练会来回震荡 [00:10]。可以把学习率调小，例如先设 0.01 [00:30]。';

/** Fake ctx.llm.stream: records each request and streams the responder's text (or throws an Error). */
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

/** Responder keyed by the system prompt, so each op gets a contract-valid answer. */
function answer(options: TestLlmOptions): string {
  if (options.system === prompts.SUMMARY_SYSTEM) return SUMMARY_TEXT;
  if (options.system === prompts.NOTES_SYSTEM) return JSON.stringify(NOTES_RESPONSE);
  if (options.system === prompts.CARDS_SYSTEM) return JSON.stringify(CARDS_RESPONSE);
  if (options.system === prompts.QUIZ_SYSTEM) return JSON.stringify(QUIZ_RESPONSE);
  if (options.system === prompts.ASK_SYSTEM) return ASK_ANSWER;
  throw new Error(`unexpected system prompt: ${String(options.system).slice(0, 60)}`);
}

function runOpts(ctx: FakeCtx, overrides: RunOverrides = {}): TestRunOpts {
  const logs: string[] = [];
  const progress: JobProgress[] = [];
  return {
    settings: SETTINGS,
    log: (m: string) => {
      logs.push(m);
    },
    ctx,
    signal: undefined,
    setProgress: (p: JobProgress) => {
      progress.push(p);
    },
    logs,
    progress,
    ...overrides,
  };
}

function metaFor(id: string, extra: Partial<VideoMeta> = {}): VideoMeta {
  return {
    id,
    platform: 'ops-test',
    title: '梯度下降入门',
    author: '测试作者',
    duration: 120,
    url: `https://example.test/watch/${id}`,
    transcriptSource: 'ops-test:zh',
    transcriptChars: TRANSCRIPT_CHARS,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

/**
 * Write one library video through the real store (meta + transcript + optional artifacts).
 */
async function writeVideo(id: string, { meta = {}, notes, summary, cards, quiz, transcript = TRANSCRIPT }: WriteVideoOpts = {}) {
  await store.saveTranscript(id, transcript);
  if (summary) await store.saveSummary(id, summary);
  if (notes) await store.saveNotes(id, notes);
  if (cards) await store.saveCards(id, cards);
  if (quiz) await store.writeQuiz(id, quiz);
  // Keep meta's artifact summaries in step with the seeded files, like a real library entry.
  const seeded: Partial<VideoMeta> = { ...meta };
  if (summary) seeded.summary = { chars: summary.text!.length, createdAt: summary.createdAt };
  if (notes) seeded.notes = { title: notes.title, chapters: notes.chapters.length };
  if (cards) seeded.cardCount = cards.length;
  return store.writeMeta(id, metaFor(id, seeded));
}

const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8')) as T;
const fileExists = async (file: string) => {
  try {
    await readFile(file);
    return true;
  } catch {
    return false;
  }
};

beforeEach(async () => {
  await rm(store.LIB_DIR, { recursive: true, force: true });
  await rm(join(HOME, 'cache'), { recursive: true, force: true });
  await rm(join(HOME, 'exports'), { recursive: true, force: true });
});

/* ------------------------------ one-shot AI ops ------------------------------ */

test('opSummary writes summary.json, updates meta.summary and returns the markdown text', async () => {
  const id = 'ops-summary';
  await writeVideo(id);
  const ctx = fakeCtx(answer);
  const opts = runOpts(ctx);
  const res = await ops.opSummary({ id }, opts);

  assert.equal(res.id, id);
  assert.equal(res.text, SUMMARY_TEXT);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.SUMMARY_SYSTEM);
  assert.equal(ctx.calls[0]!.provider, 'p');
  assert.equal(ctx.calls[0]!.model, 'm');
  assert.equal(ctx.calls[0]!.sessionId, `vidglean-${id}`);
  assert.match(ctx.calls[0]!.messages[0].content[0].text, /\[00:10\] 学习率太大就会震荡/);

  const saved = await readJson<SummaryFile>(join(store.LIB_DIR, id, 'summary.json'));
  assert.equal(saved.text, SUMMARY_TEXT);
  assert.equal(saved.lang, 'zh');
  assert.ok(!Number.isNaN(Date.parse(saved.createdAt!)));

  const meta = await readJson<VideoMeta>(join(store.LIB_DIR, id, 'meta.json'));
  assert.ok(meta.summary);
  assert.equal(meta.summary.chars, SUMMARY_TEXT.length);
  assert.ok(!Number.isNaN(Date.parse(meta.summary.createdAt!)));
  assert.equal(res.summary.chars, SUMMARY_TEXT.length);

  const md = await readFile(join(store.LIB_DIR, id, 'notes.md'), 'utf8');
  assert.ok(md.startsWith('# 梯度下降入门'));
  assert.ok(md.includes('## 一、AI 总结'));
  assert.ok(md.includes(SUMMARY_TEXT));
  assert.deepEqual(
    opts.progress.map((p) => p.phase),
    ['生成 AI 总结']
  );
  assert.ok(opts.logs.includes('生成 AI 总结...'));
});

test('opNotes writes normalized notes.json, updates meta.notes and refreshes notes.md', async () => {
  const id = 'ops-notes';
  await writeVideo(id);
  const ctx = fakeCtx(answer);
  const opts = runOpts(ctx);
  const res = await ops.opNotes({ id }, opts);

  assert.equal(res.id, id);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.NOTES_SYSTEM);
  assert.equal(ctx.calls[0]!.sessionId, `vidglean-${id}`);

  const saved = await readJson<Notes>(join(store.LIB_DIR, id, 'notes.json'));
  assert.equal(saved.title, NOTES_RESPONSE.title);
  assert.equal(saved.overview, NOTES_RESPONSE.overview);
  assert.deepEqual(
    saved.chapters.map((c) => c.title),
    ['学习率太大的问题', '学习率的设置']
  );
  // repairNotesTimestamps derives each chapter start from its evidence timestamp.
  assert.deepEqual(
    saved.chapters.map((c) => c.start),
    [10, 30]
  );
  assert.equal(saved.chapters[0]!.points[0]!.evidence[0]!.t, 10);
  assert.equal(saved.chapters[1]!.points[0]!.evidence[0]!.t, 30);
  assert.equal(saved.chapters[0]!.points[0]!.evidence[0]!.quote, '学习率太大就会震荡');
  assert.equal(saved.concepts[0]!.term, '学习率');
  assert.equal(saved.concepts[0]!.t, 10);
  assert.equal(saved.formulas[0]!.value, '0.01');
  assert.deepEqual(saved.tips, NOTES_RESPONSE.tips);
  assert.deepEqual(saved.takeaways, NOTES_RESPONSE.takeaways);
  assert.ok(!Number.isNaN(Date.parse(saved.createdAt!)));
  assert.deepEqual(res.notes, saved);

  const meta = await readJson<VideoMeta>(join(store.LIB_DIR, id, 'meta.json'));
  assert.deepEqual(meta.notes, { title: saved.title, chapters: saved.chapters.length });

  const md = await readFile(join(store.LIB_DIR, id, 'notes.md'), 'utf8');
  assert.ok(md.includes('## 二、知识点笔记'));
  assert.ok(md.includes(`**主题**：${saved.title}`));
  assert.ok(md.includes('### [00:10] 学习率太大的问题'));
  assert.ok(md.includes('### [00:30] 学习率的设置'));
  assert.ok(md.includes('学习率太大就会震荡'));
  assert.deepEqual(
    opts.progress.map((p) => p.phase),
    ['提取知识点']
  );
});

test('opCards writes cards.json, sets meta.cardCount and refreshes notes.md', async () => {
  const id = 'ops-cards';
  await writeVideo(id, { notes: NOTES_RESPONSE });
  const ctx = fakeCtx(answer);
  const opts = runOpts(ctx);
  const res = await ops.opCards({ id }, opts);

  assert.equal(res.id, id);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.CARDS_SYSTEM);
  const prompt = ctx.calls[0]!.messages[0].content[0].text;
  assert.match(prompt, /【章节大纲】/);
  assert.match(prompt, /\[00:10\] 学习率太大的问题/);
  assert.match(prompt, /\[00:30\] 学习率的设置/);

  const saved = await readJson<Card[]>(join(store.LIB_DIR, id, 'cards.json'));
  assert.equal(saved.length, CARDS_RESPONSE.length);
  assert.deepEqual(
    saved.map((c) => c.q),
    CARDS_RESPONSE.map((c) => c.q)
  );
  assert.deepEqual(
    saved.map((c) => c.a),
    CARDS_RESPONSE.map((c) => c.a)
  );
  assert.deepEqual(
    saved.map((c) => c.t),
    [10, 30]
  );
  assert.deepEqual(
    saved.map((c) => c.tag),
    ['学习率', '实践']
  );
  assert.deepEqual(res.cards, saved);

  const meta = await readJson<VideoMeta>(join(store.LIB_DIR, id, 'meta.json'));
  assert.equal(meta.cardCount, saved.length);
  assert.equal(meta.notes?.chapters, NOTES_RESPONSE.chapters.length);

  const md = await readFile(join(store.LIB_DIR, id, 'notes.md'), 'utf8');
  assert.ok(md.includes('## 三、复习闪卡（主动回忆）'));
  assert.ok(md.includes(CARDS_RESPONSE[0]!.q));
  assert.ok(md.includes(`答案：${CARDS_RESPONSE[0]!.a}`));
  assert.deepEqual(
    opts.progress.map((p) => p.phase),
    ['生成闪卡']
  );
});

test('opQuiz writes quiz.json with normalized items and refreshes notes.md', async () => {
  const id = 'ops-quiz';
  await writeVideo(id, { notes: NOTES_RESPONSE });
  const ctx = fakeCtx(answer);
  const opts = runOpts(ctx);
  const res = await ops.opQuiz({ id }, opts);

  assert.equal(res.id, id);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.QUIZ_SYSTEM);
  const prompt = ctx.calls[0]!.messages[0].content[0].text;
  assert.match(prompt, /【学习笔记】/);
  assert.match(prompt, /学习率太大就会震荡/);

  const saved = await readJson<QuizItem[]>(join(store.LIB_DIR, id, 'quiz.json'));
  assert.equal(saved.length, QUIZ_RESPONSE.length);
  assert.deepEqual(
    saved.map((q) => q.q),
    QUIZ_RESPONSE.map((q) => q.q)
  );
  assert.deepEqual(
    saved.map((q) => q.type),
    ['choice', 'short', 'choice']
  );
  assert.deepEqual(saved[0]!.options, ['A. 震荡', 'B. 收敛更快']);
  assert.deepEqual(saved[0]!.answer, 'A');
  assert.equal(saved[0]!.explain, '学习率太大就会震荡。');
  assert.deepEqual(saved[1]!.options, []);
  assert.equal(saved[1]!.answer, '收敛很慢');
  assert.deepEqual(
    saved.map((q) => q.t),
    [10, 20, 30]
  );
  assert.deepEqual(res.quiz, saved);

  const meta = await readJson<VideoMeta>(join(store.LIB_DIR, id, 'meta.json'));
  assert.equal(meta['quiz'], undefined, 'opQuiz stores the quiz in quiz.json, not in meta');
  assert.equal(meta.notes?.chapters, NOTES_RESPONSE.chapters.length);

  const md = await readFile(join(store.LIB_DIR, id, 'notes.md'), 'utf8');
  assert.ok(md.includes('## 四、自测题'));
  assert.ok(md.includes(`**1. ${QUIZ_RESPONSE[0]!.q}`));
  assert.ok(md.includes(`解析：${QUIZ_RESPONSE[0]!.explain}`));
  assert.deepEqual(
    opts.progress.map((p) => p.phase),
    ['生成自测题']
  );
});

/* ------------------------------ ask ------------------------------ */

test('opAsk answers from retrieved transcript lines and persists the answer with verified citations', async () => {
  const id = 'ops-ask';
  await writeVideo(id, { notes: NOTES_RESPONSE });
  const ctx = fakeCtx(answer);
  const opts = runOpts(ctx);
  const res = await ops.opAsk({ id, question: ASK_QUESTION }, opts);

  assert.equal(res.id, id);
  assert.equal(res.text, ASK_ANSWER);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0]!.system, prompts.ASK_SYSTEM);
  assert.equal(ctx.calls[0]!.sessionId, `vidglean-${id}`);
  const prompt = ctx.calls[0]!.messages[0].content[0].text;
  assert.match(prompt, /【相关转写稿片段/);
  assert.match(prompt, /\[00:10\] 学习率太大就会震荡/);
  assert.match(prompt, /【用户问题】学习率太大时会发生什么？/);

  assert.deepEqual(res.citations, [
    { t: 10, end: 19, text: '学习率太大就会震荡' },
    { t: 30, end: 40, text: '总结：先设 0.01 再调小' },
  ]);
  assert.ok(res.retrieved.some((s) => s.start === 10 && s.text === '学习率太大就会震荡'));

  const chat = await readJson<ChatEntry[]>(join(store.LIB_DIR, id, 'chat.json'));
  assert.equal(chat.length, 1);
  assert.equal(chat[0]!.q, ASK_QUESTION);
  assert.equal(chat[0]!.a, ASK_ANSWER);
  assert.deepEqual(chat[0]!.citations, res.citations);
  assert.ok(!Number.isNaN(Date.parse(chat[0]!.at)));
});

test('opAsk records the no-match fallback without calling the LLM or inventing citations', async () => {
  const id = 'ops-ask-nomatch';
  await writeVideo(id);
  const ctx = fakeCtx(answer);
  const opts = runOpts(ctx);
  const question = 'What is quantum entanglement?';
  const res = await ops.opAsk({ id, question }, opts);

  assert.equal(res.text, NO_MATCH_ANSWER);
  assert.deepEqual(res.citations, []);
  assert.deepEqual(res.retrieved, []);
  assert.equal(ctx.calls.length, 0);

  const chat = await readJson<ChatEntry[]>(join(store.LIB_DIR, id, 'chat.json'));
  assert.equal(chat.length, 1);
  assert.equal(chat[0]!.q, question);
  assert.equal(chat[0]!.a, NO_MATCH_ANSWER);
  assert.deepEqual(chat[0]!.citations, []);
});

/* ------------------------------ export ------------------------------ */

test('opExport writes notes.md containing summary, notes, cards, quiz and transcript and returns its path/chars', async () => {
  const id = 'ops-export';
  await writeVideo(id, {
    summary: { text: SUMMARY_TEXT, lang: 'zh', createdAt: '2026-01-01T00:00:00.000Z' },
    notes: NOTES_RESPONSE,
    cards: CARDS_RESPONSE,
    quiz: QUIZ_RESPONSE,
  });
  const loaded = await store.loadVideo(id);
  const expected = renderNotesMarkdown(loaded!.meta, loaded!.transcript, loaded!.summary!.text ?? '', loaded!.notes, loaded!.quiz, loaded!.cards);
  const opts = runOpts(fakeCtx('unused'));
  const res = await ops.opExport({ id }, opts);

  assert.equal(res.id, id);
  assert.equal(res.path, join(store.LIB_DIR, id, 'notes.md'));
  assert.equal(res.chars, expected.length);
  const md = await readFile(res.path, 'utf8');
  assert.equal(md, expected);
  for (const heading of ['## 一、AI 总结', '## 二、知识点笔记', '## 三、复习闪卡（主动回忆）', '## 四、自测题', '## 五、原文（带时间戳）']) {
    assert.ok(md.includes(heading), heading);
  }
  assert.ok(md.includes(SUMMARY_TEXT));
  assert.ok(md.includes(`**主题**：${NOTES_RESPONSE.title}`));
  assert.ok(md.includes(CARDS_RESPONSE[0]!.q));
  assert.ok(md.includes(QUIZ_RESPONSE[0]!.q));
  assert.ok(md.includes('- [00:10] 学习率太大就会震荡'));
  assert.equal(opts.ctx.calls.length, 0, 'export is pure rendering: no LLM call');
});

test('renderSrt renders SubRip entries with comma milliseconds, skips empty text and clamps bad ranges', () => {
  const srt = renderSrt({
    segments: [
      { start: 0, end: 1.5, text: '开场' },
      { start: 2, end: 3, text: '   ' },
      { start: 3661.234, end: 3662.5, text: '一小时以后\n第二行' },
      { start: 10, end: 5, text: '倒挂' },
    ],
  });
  assert.equal(
    srt,
    ['1', '00:00:00,000 --> 00:00:01,500', '开场', '', '2', '01:01:01,234 --> 01:01:02,500', '一小时以后\n第二行', '', '3', '00:00:10,000 --> 00:00:10,000', '倒挂', ''].join('\n')
  );
  assert.equal(renderSrt(null), '');
  assert.equal(renderSrt({ segments: [] }), '');
});

test('opExport format=srt writes transcript.srt; default stays Markdown; unknown format is rejected', async () => {
  const id = 'ops-export-srt';
  await writeVideo(id, {});
  const opts = runOpts(fakeCtx('unused'));
  const res = await ops.opExport({ id, format: 'srt' }, opts);
  assert.equal(res.id, id);
  assert.equal(res.format, 'srt');
  assert.equal(res.path, join(store.LIB_DIR, id, 'transcript.srt'));
  const srt = await readFile(res.path, 'utf8');
  assert.equal(res.chars, srt.length);
  assert.match(srt, /^1\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/);
  assert.ok(srt.includes(SEGMENTS[0]!.text));
  const md = await ops.opExport({ id }, opts);
  assert.equal(md.format, 'md');
  assert.equal(md.path, join(store.LIB_DIR, id, 'notes.md'));
  await assert.rejects(() => ops.opExport({ id, format: 'txt' }, opts), /不支持的导出格式/);
});

test('opExport format=srt rejects a video with no transcript segments', async () => {
  const id = 'ops-export-srt-empty';
  await writeVideo(id, { transcript: { segments: [] } });
  await assert.rejects(() => ops.opExport({ id, format: 'srt' }, runOpts(fakeCtx('unused'))), /没有可导出的转写段落/);
});

/* ------------------------------ opLearn ------------------------------ */

/** A test-only platform adapter that writes a video through the real store, with no network. */
function learnAdapter(id: string, prepared: PreparedCall[]): TestAdapter {
  return {
    id: 'ops-test-site',
    label: 'Ops Test Site',
    matches: (input) => String(input ?? '').startsWith('ops-test://'),
    resolveId: async () => id,
    async prepare(input, opts) {
      prepared.push({ input, opts });
      opts.log(`解析链接：${input}`);
      opts.log('获取字幕：内置测试字幕');
      await store.saveTranscript(id, TRANSCRIPT);
      return store.writeMeta(id, metaFor(id, { platform: 'ops-test-site', url: input }));
    },
    capabilities: Object.freeze({ usesCookies: false, acceptsYoutubeCookies: false, cookieKind: 'none' }),
  };
}

/** Register the test adapter for one test and always remove it again. */
async function withLearnAdapter<T>(id: string, run: (prepared: PreparedCall[]) => Promise<T>): Promise<T> {
  const prepared: PreparedCall[] = [];
  registerAdapter(learnAdapter(id, prepared));
  try {
    return await run(prepared);
  } finally {
    unregisterAdapter('ops-test-site');
  }
}

test('perSite override: a generic host uses its own proxy/maxHeight, unknown hosts fall back to generic values', async () => {
  const { ingestSiteSettings, inputHost } = await import('../../src/host/ops.ts');
  const s = {
    youtubeProxy: 'http://yt:1',
    youtubeMaxHeight: 1080,
    genericProxy: 'http://generic:2',
    genericMaxHeight: 480,
    perSite: { 'vimeo.com': { proxy: 'http://vimeo:3', maxHeight: 720 }, 'ted.com': { maxHeight: 1080 } },
  };
  const vimeo = ingestSiteSettings(s, 'generic', 'https://www.vimeo.com/123?x=1');
  assert.equal(vimeo.proxy, 'http://vimeo:3');
  assert.equal(vimeo.maxHeight, 720);
  const ted = ingestSiteSettings(s, 'generic', 'https://ted.com/talks/x');
  assert.equal(ted.proxy, 'http://generic:2', 'missing per-site proxy falls back to genericProxy');
  assert.equal(ted.maxHeight, 1080);
  const other = ingestSiteSettings(s, 'generic', 'https://unknown.example/1');
  assert.equal(other.proxy, 'http://generic:2');
  assert.equal(other.maxHeight, 480);
  const ytSite = ingestSiteSettings(s, 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(ytSite.proxy, undefined, 'YouTube is not affected by the generic per-site overrides');
  assert.equal(ytSite.maxHeight, 1080);
  assert.equal(inputHost('https://WWW.Vimeo.com:443/123'), 'www.vimeo.com');
  assert.equal(inputHost('not a url'), '');
});

test('0.6.0 ingestSiteSettings: generic sites use genericProxy/genericMaxHeight and fall back to YouTube/auto', async () => {
  const { ingestSiteSettings } = await import('../../src/host/ops.ts');
  const s = { youtubeProxy: 'http://yt:1', youtubeMaxHeight: 1080, genericProxy: 'http://generic:2', genericMaxHeight: 480 };
  assert.equal(ingestSiteSettings(s, 'generic', 'https://vimeo.com/1').proxy, 'http://generic:2');
  assert.equal(ingestSiteSettings(s, 'generic', 'https://vimeo.com/1').maxHeight, 480);
  assert.equal(ingestSiteSettings(s, 'generic', 'https://vimeo.com/1').useGenericProxy, true);
  assert.equal(ingestSiteSettings(s, 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ').maxHeight, 1080);
  assert.equal(ingestSiteSettings(s, 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ').proxy, undefined, 'YouTube keeps its own proxy path');
  assert.equal(ingestSiteSettings(s, 'bilibili', 'BV1xx411c7mD').maxHeight, 1080);
  // empty generic proxy -> undefined => caller falls back to youtubeProxy / env autodetect
  const noGen = { youtubeProxy: 'http://yt:1', youtubeMaxHeight: 720, genericProxy: '', genericMaxHeight: 0 };
  assert.equal(ingestSiteSettings(noGen, 'generic', 'https://vimeo.com/1').proxy, undefined);
  assert.equal(ingestSiteSettings(noGen, 'generic', 'https://vimeo.com/1').maxHeight, 720);
  // detection from URL when platform is omitted
  assert.equal(ingestSiteSettings(s, '', 'https://vimeo.com/1').platform, 'generic');
  assert.equal(ingestSiteSettings(s, '', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ').platform, 'youtube');
});

test('0.6.0 platform consistency: the detected adapter wins over a stale platform hint (no wrong proxy/quality)', async () => {
  const { ingestSiteSettings } = await import('../../src/host/ops.ts');
  const s = { youtubeProxy: 'http://yt:1', youtubeMaxHeight: 1080, genericProxy: 'http://generic:2', genericMaxHeight: 480 };
  // A Vimeo URL with platform:'youtube' must still use the generic site settings and never YouTube cookies.
  for (const hint of ['youtube', 'bilibili', 'generic']) {
    const site = ingestSiteSettings(s, hint, 'https://vimeo.com/1');
    assert.equal(site.platform, 'generic', `hint ${hint} must not override the detected generic adapter`);
    assert.equal(site.proxy, 'http://generic:2');
    assert.equal(site.maxHeight, 480);
    assert.equal(site.useGenericProxy, true);
  }
  // ...and a YouTube URL with platform:'generic' uses the YouTube settings, not genericProxy.
  const ytSite = ingestSiteSettings(s, 'generic', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(ytSite.platform, 'youtube');
  assert.equal(ytSite.proxy, undefined);
  assert.equal(ytSite.maxHeight, 1080);
  // The hint is only a fallback for input the registry cannot recognize.
  assert.equal(ingestSiteSettings(s, 'generic', 'not-a-recognizable-url').platform, 'generic');
});

test('0.6.0 opIngest selects per-site proxy/maxHeight from the detected adapter, not params.platform', async () => {
  const id = 'ops-platform-ingest';
  await withLearnAdapter(id, async (prepared) => {
    const ctx = fakeCtx('unused');
    // A non-generic adapter (ops-test-site) for an ops-test:// URL, while the caller hints platform:'generic'.
    const settings = { ...SETTINGS, youtubeProxy: 'http://127.0.0.1:9', youtubeMaxHeight: 1080, genericProxy: 'http://generic:2', genericMaxHeight: 480 };
    const out = await ops.opIngest({ input: 'ops-test://platform', platform: 'generic' }, runOpts(ctx, { settings }));
    assert.equal(out.id, id);
    assert.equal(prepared.length, 1);
    assert.equal(prepared[0]!.opts.proxy, 'http://127.0.0.1:9', 'detected adapter is not generic -> genericProxy must not be used');
    assert.equal(prepared[0]!.opts.maxHeight, 1080, 'detected adapter is not generic -> genericMaxHeight must not be used');
    assert.equal(prepared[0]!.opts.cookies, '', 'a platform youtube hint must not materialise YouTube cookies for this input');
  });
});

test('opIngest passes settings.youtubeBrowser for YouTube only and never for other adapters', async () => {
  const id = 'yt-dQw4w9WgXcQ';
  const prepared: PreparedCall[] = [];
  const ytLike: TestAdapter = {
    id: 'ops-test-youtube',
    label: 'Ops Test YouTube',
    matches: (input) => /youtube\.com\/watch\?v=/.test(String(input ?? '')),
    resolveId: async () => id,
    async prepare(input, opts) {
      prepared.push({ input, opts });
      await store.saveTranscript(id, TRANSCRIPT);
      return store.writeMeta(id, metaFor(id, { platform: 'youtube', url: input }));
    },
    capabilities: Object.freeze({ usesCookies: true, acceptsYoutubeCookies: true, cookieKind: 'youtube' }),
  };
  registerAdapter(ytLike, { before: 'youtube' });
  try {
    const settings = { ...SETTINGS, youtubeBrowser: 'chrome' };
    const out = await ops.opIngest({ input: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', keepMedia: false }, runOpts(fakeCtx('unused'), { settings }));
    assert.equal(out.id, id);
    assert.equal(prepared.length, 1);
    assert.equal(prepared[0]!.opts.browser, 'chrome', 'YouTube ingest forwards settings.youtubeBrowser');
    assert.equal(prepared[0]!.opts.cookies, '', 'no cookies file -> empty string, never a stale temp path');
    // Missing youtubeBrowser on an old settings object falls back to empty string.
    prepared.length = 0;
    await ops.opIngest({ input: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', keepMedia: false }, runOpts(fakeCtx('unused'), { settings: { ...SETTINGS } }));
    assert.equal(prepared[0]!.opts.browser, '');
  } finally {
    unregisterAdapter('ops-test-youtube');
  }
  // A non-YouTube adapter (ops-test-site) must not receive the YouTube browser setting.
  await withLearnAdapter('ops-browser-generic', async (prepared2) => {
    const settings = { ...SETTINGS, youtubeBrowser: 'chrome' };
    await ops.opIngest({ input: 'ops-test://browser', keepMedia: false }, runOpts(fakeCtx('unused'), { settings }));
    assert.equal(prepared2.length, 1);
    assert.equal(prepared2[0]!.opts.browser, '', 'non-YouTube adapters never inherit youtubeBrowser');
  });
});

test('opLearn ingests through the adapter then runs summary, notes, cards and quiz, persisting every artifact', async () => {
  const id = 'ops-learn-ok';
  await withLearnAdapter(id, async (prepared) => {
    const ctx = fakeCtx(answer);
    const opts = runOpts(ctx);
    const out = await ops.opLearn({ input: 'ops-test://learn-ok', page: 1, keepMedia: false }, opts);

    assert.equal(prepared.length, 1);
    assert.equal(prepared[0]!.input, 'ops-test://learn-ok');
    const popts = prepared[0]!.opts;
    assert.equal(popts.page, 1);
    assert.equal(popts.force, false);
    assert.equal(popts.keepMedia, false);
    assert.equal(popts.asrModel, 'tiny');
    assert.equal(popts.lang, 'zh');
    assert.equal(popts.proxy, SETTINGS.youtubeProxy);
    assert.equal(popts.cookie, '');
    assert.equal(popts.cookies, '');
    assert.equal(popts.maxHeight, 720);

    assert.equal(out.id, id);
    assert.equal(out.meta.id, id);
    assert.equal('summaryError' in out, false);
    assert.equal('notesError' in out, false);
    assert.equal('cardsError' in out, false);
    assert.equal('quizError' in out, false);
    assert.equal(out.summary!.text, SUMMARY_TEXT);
    assert.equal(out.notes!.notes.title, NOTES_RESPONSE.title);
    assert.equal(out.cards!.cards.length, CARDS_RESPONSE.length);
    assert.equal(out.quiz!.quiz.length, QUIZ_RESPONSE.length);

    assert.deepEqual(
      ctx.calls.map((c) => c.system),
      [prompts.SUMMARY_SYSTEM, prompts.NOTES_SYSTEM, prompts.CARDS_SYSTEM, prompts.QUIZ_SYSTEM]
    );
    for (const call of ctx.calls) {
      assert.equal(call.provider, 'p');
      assert.equal(call.model, 'm');
      assert.equal(call.sessionId, `vidglean-${id}`);
    }

    const dir = join(store.LIB_DIR, id);
    assert.equal((await readJson<SummaryFile>(join(dir, 'summary.json'))).text, SUMMARY_TEXT);
    const notes = await readJson<Notes>(join(dir, 'notes.json'));
    assert.equal(notes.title, NOTES_RESPONSE.title);
    const cards = await readJson<Card[]>(join(dir, 'cards.json'));
    assert.equal(cards.length, CARDS_RESPONSE.length);
    const quiz = await readJson<QuizItem[]>(join(dir, 'quiz.json'));
    assert.equal(quiz.length, QUIZ_RESPONSE.length);
    const meta = await readJson<VideoMeta>(join(dir, 'meta.json'));
    assert.equal(meta.summary?.chars, SUMMARY_TEXT.length);
    assert.deepEqual(meta.notes, { title: notes.title, chapters: notes.chapters.length });
    assert.equal(meta.cardCount, cards.length);

    const md = await readFile(join(dir, 'notes.md'), 'utf8');
    for (const heading of ['## 一、AI 总结', '## 二、知识点笔记', '## 三、复习闪卡（主动回忆）', '## 四、自测题', '## 五、原文（带时间戳）']) {
      assert.ok(md.includes(heading), heading);
    }

    assert.deepEqual(
      opts.progress.map((p) => p.phase),
      ['获取视频信息', '获取字幕', '生成 AI 总结', '提取知识点', '生成闪卡', '生成自测题']
    );
    assert.ok(opts.progress.every((p) => p.mode === 'indeterminate'));
    for (const line of ['生成 AI 总结...', '提取知识点结构...', '生成复习闪卡...', '生成自测题...']) {
      assert.ok(opts.logs.includes(line), `missing log: ${line}`);
    }
  });
});

test('opLearn records one error per failed AI step and persists no artifacts when every LLM call fails', async () => {
  const id = 'ops-learn-allfail';
  await withLearnAdapter(id, async () => {
    const ctx = fakeCtx(() => new Error('模型挂了'));
    const opts = runOpts(ctx);
    const out = await ops.opLearn({ input: 'ops-test://learn-allfail' }, opts);

    assert.equal(out.id, id);
    assert.match(out.summaryError!, /模型挂了/);
    assert.match(out.notesError!, /模型挂了/);
    assert.match(out.cardsError!, /模型挂了/);
    assert.match(out.quizError!, /模型挂了/);
    assert.equal('summary' in out, false);
    assert.equal('notes' in out, false);
    assert.equal('cards' in out, false);
    assert.equal('quiz' in out, false);
    assert.equal(ctx.calls.length, 4);

    const dir = join(store.LIB_DIR, id);
    for (const name of ['summary.json', 'notes.json', 'cards.json', 'quiz.json', 'notes.md']) {
      assert.equal(await fileExists(join(dir, name)), false, `${name} must not exist`);
    }
    const meta = await readJson<VideoMeta>(join(dir, 'meta.json'));
    assert.equal(meta.summary, undefined);
    assert.equal(meta.notes, undefined);
    assert.equal(meta.cardCount, undefined);

    for (const prefix of ['总结失败：', '知识点提取失败：', '闪卡失败：', '出题失败：']) {
      assert.ok(
        opts.logs.some((line) => line.startsWith(prefix)),
        `missing log: ${prefix}`
      );
    }
  });
});

test('opLearn keeps the successful summary and still builds cards/quiz when notes fails', async () => {
  const id = 'ops-learn-partial';
  await withLearnAdapter(id, async () => {
    const ctx = fakeCtx((options) => {
      if (options.system === prompts.NOTES_SYSTEM) return '这不是合法的 JSON';
      return answer(options);
    });
    const opts = runOpts(ctx);
    const out = await ops.opLearn({ input: 'ops-test://learn-partial' }, opts);

    assert.equal(out.summary!.text, SUMMARY_TEXT);
    assert.match(out.notesError!, /不是合法 JSON/);
    assert.equal('notes' in out, false);
    assert.equal('summaryError' in out, false);
    assert.equal(out.cards!.cards.length, CARDS_RESPONSE.length);
    assert.equal(out.quiz!.quiz.length, QUIZ_RESPONSE.length);
    assert.equal(ctx.calls.length, 4);
    assert.deepEqual(
      ctx.calls.map((c) => c.system),
      [prompts.SUMMARY_SYSTEM, prompts.NOTES_SYSTEM, prompts.CARDS_SYSTEM, prompts.QUIZ_SYSTEM]
    );

    const dir = join(store.LIB_DIR, id);
    assert.equal(await fileExists(join(dir, 'summary.json')), true);
    assert.equal(await fileExists(join(dir, 'notes.json')), false);
    assert.equal(await fileExists(join(dir, 'cards.json')), true);
    assert.equal(await fileExists(join(dir, 'quiz.json')), true);
    const meta = await readJson<VideoMeta>(join(dir, 'meta.json'));
    assert.equal(meta.summary?.chars, SUMMARY_TEXT.length);
    assert.equal(meta.notes, undefined);
    assert.equal(meta.cardCount, CARDS_RESPONSE.length);

    const md = await readFile(join(dir, 'notes.md'), 'utf8');
    assert.ok(md.includes('## 一、AI 总结'));
    assert.ok(!md.includes('## 二、知识点笔记'));
    assert.ok(md.includes('## 三、复习闪卡（主动回忆）'));
    assert.ok(md.includes('## 四、自测题'));
    assert.ok(opts.logs.some((line) => line.startsWith('知识点提取失败：')));
  });
});

test('opLearn rethrows an abort instead of recording a step error and stops the remaining steps', async () => {
  const id = 'ops-learn-abort';
  await withLearnAdapter(id, async () => {
    const ac = new AbortController();
    const ctx = fakeCtx((options) => {
      if (options.system === prompts.NOTES_SYSTEM) {
        ac.abort();
        return 'aborted answer';
      }
      return answer(options);
    });
    const opts = runOpts(ctx, { signal: ac.signal });
    await assert.rejects(ops.opLearn({ input: 'ops-test://learn-abort' }, opts), { name: 'AbortError', code: 'ABORTED' });

    assert.equal(ctx.calls.length, 2);
    assert.deepEqual(
      ctx.calls.map((c) => c.system),
      [prompts.SUMMARY_SYSTEM, prompts.NOTES_SYSTEM]
    );
    const dir = join(store.LIB_DIR, id);
    assert.equal(await fileExists(join(dir, 'summary.json')), true);
    assert.equal(await fileExists(join(dir, 'notes.json')), false);
    assert.equal(await fileExists(join(dir, 'cards.json')), false);
    assert.equal(await fileExists(join(dir, 'quiz.json')), false);
    assert.ok(opts.logs.every((line) => !line.includes('知识点提取失败')));
  });
});

/* ------------------------------ shared guards ------------------------------ */

test('ops reject an unknown video id with the same 找不到视频 message', async () => {
  const ctx = fakeCtx('unused');
  const opts = runOpts(ctx);
  const cases: OpsCase[] = [
    [ops.opSummary, { id: 'missing' }],
    [ops.opNotes, { id: 'missing' }],
    [ops.opCards, { id: 'missing' }],
    [ops.opQuiz, { id: 'missing' }],
    [ops.opAsk, { id: 'missing', question: '学习率？' }],
    [ops.opExport, { id: 'missing' }],
  ];
  for (const [fn, params] of cases) {
    await assert.rejects(fn(params, opts), /找不到视频：missing/);
  }
  assert.equal(ctx.calls.length, 0);
});

test('AI ops reject a pre-aborted signal before reading the video or calling the LLM', async () => {
  const ac = new AbortController();
  ac.abort();
  const ctx = fakeCtx('should not be called');
  const opts = runOpts(ctx, { signal: ac.signal });
  const cases: OpsCase[] = [
    [ops.opSummary, { id: 'missing' }],
    [ops.opNotes, { id: 'missing' }],
    [ops.opCards, { id: 'missing' }],
    [ops.opQuiz, { id: 'missing' }],
    [ops.opAsk, { id: 'missing', question: '学习率？' }],
    [ops.opLearn, { input: 'ops-test://nope' }],
  ];
  for (const [fn, params] of cases) {
    await assert.rejects(fn(params, opts), { name: 'AbortError', code: 'ABORTED' });
  }
  assert.equal(ctx.calls.length, 0);
});

test('opSummary falls back to ctx.agentDefaultModel when settings carry no provider/model', async () => {
  const id = 'ops-route-fallback';
  await writeVideo(id);
  const base = fakeCtx(SUMMARY_TEXT);
  const ctx = { ...base, agentDefaultModel: { currentSelection: () => ({ provider: 'agent-p', model: 'agent-m' }) } };
  const opts = runOpts(ctx, { settings: { ...SETTINGS, provider: '', model: '' } });
  const res = await ops.opSummary({ id }, opts);

  assert.equal(res.text, SUMMARY_TEXT);
  assert.equal(base.calls.length, 1);
  assert.equal(base.calls[0]!.provider, 'agent-p');
  assert.equal(base.calls[0]!.model, 'agent-m');
});
