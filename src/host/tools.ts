/** The vidglean tool definition: schema, action dispatch and text rendering. */
import { defineTool } from '@deepseek-ai/dsh-tools';
import * as store from './library/store.ts';
import { labelOf } from './media/platforms.ts';
import { resolveIdFromUrl } from './media/ids.ts';
import * as kb from './library/knowledge.ts';
import { loadSettings, readSecrets } from './runtime/state.ts';
import * as ops from './ops.ts';
import { jobConflict, findRunningJobFor, beginActiveOp } from './runtime/jobs.ts';
import type { JobParams } from './runtime/jobs.ts';
import { environment } from './runtime/environment.ts';
import { formatNotes, formatIngestResult, formatLearnResult } from './format.ts';
import { errorLike } from './shared/errors.ts';
import type { Citation, CrossSource, TaskContext } from './shared/types.ts';

/** The slice of a cross-video answer the text renderer reads. */
interface AskAllView {
  text: string;
  citations?: Citation[] | undefined;
  sources?: CrossSource[] | undefined;
}

/** Render a cross-video answer: text, source-attributed citations, then the source video list. */
function formatAskAll(question: unknown, res: AskAllView): string {
  const lines = [`问题：${String(question)}`, '', res.text];
  const sources = Array.isArray(res.sources) ? res.sources : [];
  const citations = Array.isArray(res.citations) ? res.citations : [];
  if (citations.length) {
    lines.push('', '【依据】');
    for (const c of citations) {
      const src = sources.find((s) => s.id === c.id);
      const label = c.label ?? src?.label;
      const prefix = label !== undefined ? `[#${label}] ` : '';
      if (c.t === null || c.t === undefined) lines.push(`- ${prefix}${c.title || c.id}（${c.id}）`);
      else lines.push(`- ${prefix}[${store.clock(c.t)}] ${c.title || c.id}（${c.id}） ${c.text || ''}`);
    }
  }
  if (sources.length) {
    lines.push('', '【来源视频】');
    for (const s of sources) lines.push(`- [#${s.label}] ${s.title}（${s.id}，${store.clock(s.duration)}）`);
  }
  return lines.join('\n');
}

/** Overrides used by tests to stub individual operations. */
export interface ToolDeps {
  opIngest?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opSummary?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opNotes?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opCards?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opQuiz?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opAsk?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opAskAll?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opExport?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opLearn?(params: ops.OpParams, opts: ops.OpOptions): Promise<unknown>;
  opDelete?(params: ops.OpParams, opts?: ops.OpOptions): Promise<unknown>;
  resolveIdFromUrl?: (url: string, opts: { cookie: string }) => Promise<string>;
  buildKnowledgePack?: (ids: string[] | null, opts: PackOptions) => Promise<unknown>;
  importKnowledgePack?: (dir: string, opts: kb.ImportKnowledgePackOptions) => Promise<unknown>;
}
export interface PackOptions {
  includeTranscript?: boolean | undefined;
  includeChat?: boolean | undefined;
  [key: string]: unknown;
}

/** The declared vidglean tool parameter contract (what InferArgs infers from the schema). */
interface ToolArgs {
  action: string;
  query?: string;
  tags?: string;
  tag?: string;
  collection?: string;
  platform?: string;
  dir?: string;
  overwrite?: boolean;
  mode?: string;
  format?: string;
  includeTranscript?: boolean;
  includeChat?: boolean;
  url?: string;
  id?: string;
  question?: string;
  topK?: number;
  perVideo?: number;
  page?: number;
  force?: boolean;
  keepMedia?: boolean;
  ids?: string[];
}

export function toolsFor(ctxRefArg: unknown, deps: ToolDeps = {}) {
  const resolveId = deps.resolveIdFromUrl || resolveIdFromUrl;
  // toolsFor receives ctxRefRef from index.ts; tolerate either the ref or a plain ctx in tests.
  const getCtx = (): TaskContext | null | undefined => {
    if (ctxRefArg && typeof ctxRefArg === 'object' && 'current' in ctxRefArg) {
      return (ctxRefArg as { current: TaskContext | null | undefined }).current;
    }
    return ctxRefArg as TaskContext | null | undefined;
  };
  /** Resolve args.id, or derive the id from args.url (cookie read lazily from the credential store). */
  const idOf = async (a: ToolArgs): Promise<string> => {
    if (a.id) return a.id;
    let cookie = '';
    try {
      cookie = (await readSecrets()).bilibili.cookie || '';
    } catch {}
    return resolveId(a.url ?? '', { cookie });
  };
  const op = {
    ingest: deps.opIngest || ops.opIngest,
    summary: deps.opSummary || ops.opSummary,
    notes: deps.opNotes || ops.opNotes,
    cards: deps.opCards || ops.opCards,
    quiz: deps.opQuiz || ops.opQuiz,
    ask: deps.opAsk || ops.opAsk,
    askAll: deps.opAskAll || ops.opAskAll,
    export: deps.opExport || ops.opExport,
    learn: deps.opLearn || ops.opLearn,
    delete: deps.opDelete || ops.opDelete,
  };
  /**
   * User-facing refusal when a running job already targets this video/URL (same per-video mutex as
   * POST /jobs). Returns null when the action may proceed. `params` must mirror the job's own shape:
   * `{ id }` for id-based actions and `{ url }` for learn/ingest so jobTargetKey can normalise both.
   */
  const conflictOf = (action: string, params: JobParams): string | null => {
    const conflict = jobConflict(action, params);
    return conflict ? `无法执行 ${action}：${conflict}` : null;
  };
  /** Run a mutating/long op registered as an active tool-side operation (visible to jobConflict/storage clean). */
  const tracked = async <T>(action: string, params: JobParams, fn: () => Promise<T>): Promise<T> => {
    const release = beginActiveOp(action, params || {});
    try {
      return await fn();
    } finally {
      release();
    }
  };
  const main = defineTool({
    name: 'vidglean',
    description: [
      'VidGlean（观笺）视频学习助手（B 站 / YouTube / 其他 yt-dlp 站点）：把一个视频变成可学习、可复习的笔记。支持：下载视频/音频（B 站 DASH；YouTube 用 yt-dlp）、优先取站方字幕、无字幕时用本机 sherpa-onnx Whisper 语音转写，并生成 AI 总结、知识点笔记（章节+要点+概念+公式）、思维导图、复习闪卡、自测题，以及基于转写稿的带时间戳追问。',
      '何时用：用户发来 B 站视频链接/BV 号/b23.tv 短链、YouTube 链接（watch、youtu.be、shorts、live），或任意 yt-dlp 支持的站点 URL（Vimeo、TED、archive.org 等）并想总结、学习、整理笔记、提取知识点、做思维导图/闪卡/测验、或针对视频提问。',
      '其他站点：非 B 站/YouTube 的 URL 走通用 yt-dlp 适配器（platform=generic，本地 id 为 web-<host>-<hash>）；不支持需登录/DRM 的站点。',
      '推荐流程：先 action=learn（一条龙：转写+总结+笔记+闪卡+测验），或 action=ingest 只准备素材；再按需 summary/notes/cards/quiz/ask/export。action=list 看本地资料库，action=show 看某个视频已有内容，action=doctor 检查本机依赖（含 yt-dlp 与 YouTube 代理探测）。',
      'YouTube 说明：多数公开视频不登录也能学；本机自动探测本地代理（如 Clash 127.0.0.1:7890）。若 YouTube 要求验证（not a bot），请先在插件设置 → YouTube 选择「从浏览器读取」 cookies，仍不行再导入 cookies.txt 或换代理节点。',
      '登录凭据：B 站扫码/SESSDATA 与 YouTube cookies 通过 DSH 凭据库保存（设置 → 观笺），也可通过浏览器面板导入。YouTube cookies 只在调用 yt-dlp 时写入临时文件并在结束后删除。',
      '输出会带 [mm:ss] 时间戳，可点击链接回看原片。',
    ].join('\n'),
    parameters: {
      action: {
        type: 'string',
        required: true,
        description: 'learn | ingest | summary | notes | cards | quiz | ask | ask-all | export | list | show | doctor | delete | search | tag | pack | import-pack',
      },
      query: { type: 'string', description: 'action=search 的关键词：跨资料库搜标题/作者/标签/总结/笔记/概念/转写正文' },
      tags: { type: 'string', description: 'action=tag 时的标签（逗号分隔，覆盖该视频标签）' },
      tag: { type: 'string', description: 'action=search 时按标签过滤' },
      collection: { type: 'string', description: 'action=search 时按合辑过滤' },
      platform: { type: 'string', description: 'action=search 时按平台过滤：bilibili | youtube | generic（其他站点）' },
      dir: { type: 'string', description: 'action=import-pack 时知识包目录（含 manifest.json 与 videos/）' },
      overwrite: { type: 'boolean', description: 'action=import-pack 时是否覆盖已存在的本地视频（默认 false：跳过）' },
      mode: { type: 'string', description: 'action=import-pack 的导入模式：merge（合并去重）/ replace（覆盖）/ skip（跳过已存在，默认）' },
      format: { type: 'string', description: 'action=export 时的输出格式：md（默认，学习笔记 notes.md）或 srt（逐字稿字幕 transcript.srt）' },
      includeTranscript: { type: 'boolean', description: 'action=pack 时是否包含逐字稿（默认不含）' },
      includeChat: { type: 'boolean', description: 'action=pack 时是否包含问答记录（默认不含）' },
      url: {
        type: 'string',
        description:
          '视频链接：B 站链接 / BV 号 / b23.tv 短链，YouTube 链接（watch?v=、youtu.be、shorts、live）或 11 位视频 ID，或任意 yt-dlp 支持的站点 URL（Vimeo/TED 等，platform=generic）；learn/ingest 时必填；其他 action 可用 id 指定本地视频',
      },
      id: { type: 'string', description: '本地视频 ID（B 站如 BV1xxxx-p1；YouTube 如 yt-dQw4w9WgXcQ），可由 list/show/ingest 返回' },
      question: { type: 'string', description: 'action=ask 时针对单个视频（带 id/url）的问题；ask 不带 id/url 或 action=ask-all 时跨资料库多个视频检索并带来源引用回答' },
      topK: { type: 'integer', description: 'action=ask-all（或 ask 不带 id/url）时最多参考几个视频，默认 4（1-8）' },
      perVideo: { type: 'integer', description: 'action=ask-all（或 ask 不带 id/url）时每个视频最多检索几段转写稿片段，默认 4（1-8）' },
      page: { type: 'integer', description: 'B 站分 P 序号，默认 1（YouTube 忽略）' },
      force: { type: 'boolean', description: '强制重新转写或重新生成' },
      keepMedia: { type: 'boolean', description: '是否保留 video.mp4 / audio.m4a（默认保留）' },
      ids: { type: 'array', items: { type: 'string' }, description: 'action=pack 时可选的视频 ID 列表；省略则打包整个资料库' },
    },
    output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: String(v) }] },
    timeoutMs: 3600000,
    async execute(args, exec) {
      const a = String(args.action ?? '').trim();
      const settings = await loadSettings();
      const logs: string[] = [];
      const log = (m: string) => logs.push(m);
      const ctxRef = getCtx();
      const signal = exec?.signal; // caller-owned cancellation from DSH
      try {
        if (a === 'doctor') return JSON.stringify(await environment(settings), null, 2);
        if (a === 'list') {
          const list = await store.listVideos();
          if (!list.length) return '资料库还是空的。发一个 B 站或 YouTube 链接并调用 vidglean action=learn 开始第一个视频。';
          return list
            .map(
              (v) =>
                `- ${v.id} [${labelOf(v.platform)}] · ${v.title}（${v.author || '未知作者'}，${store.clock(v.duration)}）· 转写:${v.transcriptSource || '无'} · 总结:${v.hasSummary ? '有' : '无'} · 笔记:${v.hasNotes ? '有' : '无'} · 卡片:${v.cardCount}`
            )
            .join('\n');
        }
        if (a === 'show') {
          const id = await idOf(args);
          const data = await ops.loadVideo(id);
          if (!data) return `找不到视频 ${id}。先 action=learn 或 action=list。`;
          return JSON.stringify(
            {
              meta: data.meta,
              transcriptSegments: data.transcript?.segments?.length || 0,
              summary: data.summary?.text?.slice(0, 800) || null,
              notesTitle: data.notes?.title || null,
              chapterCount: data.notes?.chapters?.length ?? 0,
              cardCount: data.cards?.length ?? 0,
              quizCount: data.quiz?.length ?? 0,
              files: data.meta?.files || null,
              dataRoot: store.videoDir(id),
            },
            null,
            2
          );
        }
        if (a === 'search') {
          const hits = await kb.searchLibrary(args.query || '', { platform: args.platform || '', tag: args.tag || '', collection: args.collection || '', limit: 20 });
          if (!hits.length) return `资料库里没有匹配「${args.query || ''}」的视频。`;
          return hits
            .map(
              (h) =>
                `- ${h.id} [${labelOf(h.platform)}] ${h.title}（${h.author || ''}，${store.clock(h.duration)}）${
                  h.tags?.length ? ` 标签:${h.tags.join('/')}` : ''
                }${h.snippet ? `\n   …${h.snippet}` : ''}`
            )
            .join('\n');
        }
        if (a === 'tag') {
          const id = await idOf(args);
          const data = await store.getVideo(id);
          if (!data) return `找不到视频 ${id}`;
          const tags = kb.normTags(args.tags || '');
          await tracked('tag', { id }, () => store.patchMeta(id, { tags }));
          return `已更新标签：${id} → ${tags.join(', ') || '（无）'}`;
        }
        if (a === 'pack') {
          const ids = Array.isArray(args.ids) && args.ids.length ? args.ids.map(String) : null;
          const r = (await (deps.buildKnowledgePack || kb.buildKnowledgePack)(ids, {
            includeTranscript: args.includeTranscript === true,
            includeChat: args.includeChat === true,
          })) as {
            dir: string;
            manifest: { count: number };
          };
          return `已生成只读知识包：${r.dir}（${r.manifest.count} 个视频，默认只含派生知识，不含逐字稿/聊天/媒体/Cookie；如需逐字稿传 includeTranscript=true）`;
        }
        if (a === 'import-pack') {
          if (!args.dir) return '缺少 dir：请提供知识包目录（含 manifest.json 与 videos/）';
          // Register the manifest's target ids for conflict checks. The params object stays the
          // same reference held by activeOps, so mutating ids below is visible to conflict checks.
          // Register the manifest's ids while the import runs: conflict checks (and findRunningJobFor,
          // which per-item isBusy uses) then see a running import for those videos. Check then track
          // is synchronous (no await between) so no other op can slip in between.
          const opParams = { ids: await kb.readPackManifestIds(String(args.dir)) };
          const conflict = jobConflict('import-pack', opParams);
          if (conflict) return `无法执行 import-pack：${conflict}`;
          const r = (await tracked('import-pack', opParams, () =>
            (deps.importKnowledgePack || kb.importKnowledgePack)(String(args.dir), {
              overwrite: args.overwrite === true,
              mode: args.mode === 'merge' || args.mode === 'replace' || args.mode === 'skip' ? args.mode : undefined,
              isBusy: (id: string) => Boolean(findRunningJobFor(id, { excludeActions: ['import-pack'] })),
            })
          )) as kb.ImportKnowledgePackResult;
          const errs = r.errors.length ? `；失败 ${r.errors.length} 项：${r.errors.map((e) => `${e.id}「${e.message}」`).join('；')}` : '';
          const mergeNote = r.merged?.length ? `，合并 ${r.merged.length} 个` : '';
          const conflictNote = r.conflicts?.length ? `，保留本地冲突 ${r.conflicts.length} 项` : '';
          return `已导入知识包：${r.dir}（共 ${r.total} 个，导入 ${r.imported.length} 个${mergeNote}，跳过已存在 ${r.skipped.length} 个${conflictNote}${errs ? errs : ''}）`;
        }
        if (a === 'delete') {
          const id = await idOf(args);
          const conflict = conflictOf(a, { id });
          if (conflict) return conflict;
          await tracked('delete', { id }, () => op.delete({ id }, { settings, log }));
          return `已删除 ${id}`;
        }
        if (a === 'ask') {
          // No id/url: this is a library-wide question across videos, not a single-video follow-up.
          if (!args.id && !args.url) {
            const question = String(args.question ?? '').trim();
            if (!question) return '缺少 question：请提供要跨资料库提问的问题';
            const res = (await op.askAll(
              { question, topK: args.topK, perVideo: args.perVideo, platform: args.platform || '', tag: args.tag || '', collection: args.collection || '' },
              { settings, log, ctx: ctxRef, signal }
            )) as AskAllView;
            return formatAskAll(args.question, res);
          }
          const id = await idOf(args);
          const conflict = conflictOf(a, { id });
          if (conflict) return conflict;
          const res = (await tracked('ask', { id }, () => op.ask({ id, question: args.question }, { settings, log, ctx: ctxRef, signal }))) as ops.AskResult;
          return `问题：${args.question}\n\n${res.text}\n\n【依据】\n${res.citations.map((c) => `- [${store.clock(c.t)}] ${c.text}`).join('\n')}`;
        }
        if (a === 'ask-all') {
          const question = String(args.question ?? '').trim();
          if (!question) return '缺少 question：请提供要跨资料库提问的问题';
          const res = (await tracked('ask-all', { question }, () =>
            op.askAll(
              { question, topK: args.topK, perVideo: args.perVideo, platform: args.platform || '', tag: args.tag || '', collection: args.collection || '' },
              { settings, log, ctx: ctxRef, signal }
            )
          )) as AskAllView;
          return formatAskAll(args.question, res);
        }
        if (a === 'export') {
          const id = await idOf(args);
          const format = args.format === 'srt' ? 'srt' : 'md';
          const conflict = conflictOf(a, { id });
          if (conflict) return conflict;
          const r = (await tracked('export', { id, format }, () => op.export({ id, format }, { settings, log }))) as ops.ExportResult;
          return format === 'srt' ? `已导出 SRT：${r.path}（${r.chars} 字）` : `已导出 Markdown：${r.path}（${r.chars} 字）`;
        }
        if (a === 'learn') {
          if (!args.url) return '缺少 url：请提供视频链接、BV 号或视频 ID';
          const conflict = conflictOf(a, { url: args.url });
          if (conflict) return conflict;
          const r = (await tracked('learn', { url: args.url }, () =>
            op.learn({ input: args.url, page: args.page, force: args.force, keepMedia: args.keepMedia }, { settings, log, ctx: ctxRef, signal })
          )) as ops.LearnResult;
          return formatLearnResult(r, logs);
        }
        if (a === 'ingest') {
          if (!args.url) return '缺少 url：请提供视频链接、BV 号或视频 ID';
          const conflict = conflictOf(a, { url: args.url });
          if (conflict) return conflict;
          const r = (await tracked('ingest', { url: args.url }, () =>
            op.ingest({ input: args.url, page: args.page, force: args.force, keepMedia: args.keepMedia }, { settings, log, ctx: ctxRef, signal })
          )) as ops.IngestResult;
          return formatIngestResult(r.meta, logs);
        }
        if (a === 'summary' || a === 'notes' || a === 'cards' || a === 'quiz') {
          const id = await idOf(args);
          const conflict = conflictOf(a, { id });
          if (conflict) return conflict;
          const data = await ops.loadVideo(id);
          if (!data) return `找不到视频 ${id}。先 action=ingest 准备素材。`;
          if (a === 'summary') {
            const r = (await tracked('summary', { id }, () => op.summary({ id, force: args.force === true }, { settings, log, ctx: ctxRef, signal }))) as ops.SummaryResult;
            return `【${data.meta.title}】\n${data.meta.url}\n\n${r.text}`;
          }
          if (a === 'notes') {
            const r = (await tracked('notes', { id }, () => op.notes({ id, force: args.force === true }, { settings, log, ctx: ctxRef, signal }))) as ops.NotesResult;
            return formatNotes(id, r.notes, data.meta);
          }
          if (a === 'cards') {
            const r = (await tracked('cards', { id }, () => op.cards({ id, force: args.force === true }, { settings, log, ctx: ctxRef, signal }))) as ops.CardsResult;
            return r.cards.map((c, i) => `${i + 1}. Q: ${c.q}\n   A: ${c.a}${c.t ? ` [${store.clock(c.t)}]` : ''}`).join('\n');
          }
          if (a === 'quiz') {
            const r = (await tracked('quiz', { id }, () => op.quiz({ id, force: args.force === true }, { settings, log, ctx: ctxRef, signal }))) as ops.QuizResult;
            return r.quiz
              .map(
                (q, i) =>
                  `${i + 1}. ${q.q}\n${(q.options || [])
                    .map((o, j) => {
                      const L = String.fromCharCode(65 + j);
                      const s = String(o);
                      return `   ${/^[A-D][.、)．]\s*/.test(s) ? s : `${L}. ${s}`}`;
                    })
                    .join('\n')}\n   答案: ${q.answer}\n   解析: ${q.explain}`
              )
              .join('\n\n');
          }
        }
        return `未知 action：${a}。可用：learn | ingest | summary | notes | cards | quiz | ask | ask-all | export | list | show | doctor | delete | search | tag | pack | import-pack`;
      } catch (e: unknown) {
        // Let DSH classify user cancellation as ABORTED instead of returning it as text.
        if (errorLike(e).name === 'AbortError' || errorLike(e).code === 'ABORTED' || signal?.aborted) throw e;
        const tail = logs.length ? `\n过程日志：\n${logs.slice(-8).join('\n')}` : '';
        return `VidGlean（观笺）出错（${errorLike(e).code || 'ERROR'}）：${errorLike(e).message || e}${tail}`;
      }
    },
  });
  return [main];
}
