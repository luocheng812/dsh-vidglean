/** Host operations behind vidglean: ingest, summarize, notes, cards, quiz, ask, learn, export, delete. */
import { promises as fs } from 'node:fs';
import { relative, isAbsolute, join } from 'node:path';
import { throwIfAborted } from './shared/abort.ts';
import * as store from './library/store.ts';
import * as pipeline from './pipeline.ts';
import { currentRoute } from './ai/llm.ts';
import { summarize } from './ai/summarize.ts';
import { buildNotes } from './ai/notes.ts';
import { buildCards } from './ai/cards.ts';
import { buildQuiz } from './ai/quiz.ts';
import { answerQuestion, answerAcrossVideos, retrieveCrossSources, NO_CROSS_MATCH_ANSWER, CROSS_TOP_K } from './ai/ask.ts';
import { forgetSearchVideo } from './library/knowledge.ts';
import { renderNotesMarkdown, renderSrt } from './ai/markdown.ts';
import * as yt from './media/youtube.ts';
import { needsYoutubeCookies, getAdapter } from './media/adapters.ts';
import { withTempYoutubeCookies } from './settings/cookie-files.ts';
import { youtubeCookieSource } from './settings/settings.ts';
import { readSecrets } from './runtime/state.ts';
import { findRunningJobFor } from './runtime/jobs.ts';
import * as vector from './library/vector.ts';
import { embeddingConfig } from './ai/embeddings.ts';
import { errorLike } from './shared/errors.ts';
import type { Card, Citation, CrossSource, Notes, QuizItem, Settings, TaskContext, VideoMeta } from './shared/types.ts';
import type { CrossCitation } from './ai/ask.ts';
import type { JobLog, JobParams, JobProgressSetter } from './runtime/jobs.ts';

import { loadVideo } from './library/store.ts';
export { loadVideo };

/** Export formats accepted by opExport: Markdown study notes (default) or SubRip captions. */
export type ExportFormat = 'md' | 'srt';

/** Parameters accepted by ops.* (HTTP body / persisted job params / tool args). */
export interface OpParams extends JobParams {
  maxChars?: number | undefined;
}
/** The settings subset ops really read (partial so callers/tests can pass small fixtures). */
export type OpSettings = Partial<Settings>;
/** Options shared by the op* entry points. */
export interface OpOptions {
  settings: OpSettings;
  log: JobLog;
  ctx?: TaskContext | null | undefined;
  signal?: AbortSignal | undefined;
  setProgress?: JobProgressSetter | undefined;
  [key: string]: unknown;
}

/** Result of opIngest: the local id and the merged metadata. */
export interface IngestResult {
  id: string;
  meta: VideoMeta;
}
export interface SummaryResult {
  id: string;
  text: string;
  summary: { chars: number; createdAt: string };
}
export interface NotesResult {
  id: string;
  notes: Notes;
}
export interface CardsResult {
  id: string;
  cards: Card[];
}
export interface QuizResult {
  id: string;
  quiz: QuizItem[];
}
export interface AskResult {
  id: string;
  text: string;
  citations: Citation[];
  retrieved: import('./ai/ask.ts').RankedSegment[];
}
export interface AskAllResult {
  text: string;
  citations: CrossCitation[];
  sources: CrossSource[];
  retrieved: number;
  retrieval: { mode: string; model?: string };
}
export interface ExportResult {
  id: string;
  path: string;
  chars: number;
  format: ExportFormat;
}
export interface DeleteResult {
  id: string;
  deleted: boolean;
}
export interface LearnResult {
  id: string;
  meta: VideoMeta;
  summary?: SummaryResult;
  summaryError?: string | undefined;
  notes?: NotesResult;
  notesError?: string | undefined;
  cards?: CardsResult;
  cardsError?: string | undefined;
  quiz?: QuizResult;
  quizError?: string | undefined;
}

/** Map human log lines to a coarse progress phase for the UI job progress bar. */
const STAGE_PATTERNS: Array<[RegExp, string, string]> = [
  [/获取.*视频信息|解析链接|B 站视频信息/, '获取视频信息', 'progress.phase.fetchInfo'],
  [/获取.*字幕|尝试获取.*字幕|字幕/, '获取字幕', 'progress.phase.fetchSubtitle'],
  [/播放流|下载音频|下载视频|合并|DASH|durl/i, '下载媒体', 'progress.phase.download'],
  [/抽取音频|转写|Whisper|语音/i, '语音转写', 'progress.phase.transcribe'],
  [/生成 AI 总结|AI 总结|总结\.\.\./, '生成 AI 总结', 'progress.phase.summary'],
  [/提取知识点|知识点结构/, '提取知识点', 'progress.phase.notes'],
  [/闪卡|复习卡片/, '生成闪卡', 'progress.phase.cards'],
  [/自测|出题/, '生成自测题', 'progress.phase.quiz'],
  [/检索转写稿|回答/, '检索与回答', 'progress.phase.ask'],
  [/导出/, '导出', 'progress.phase.export'],
];
function stageTap(setProgress: JobProgressSetter | undefined): (m: string) => void {
  let last = '';
  return (m: string) => {
    if (typeof setProgress !== 'function') return;
    for (const [re, phase, phaseKey] of STAGE_PATTERNS) {
      if (re.test(m) && phase !== last) {
        last = phase;
        setProgress({ mode: 'indeterminate', phase, phaseKey });
        break;
      }
    }
  };
}
/** Best-effort refresh of the per-video notes.md snapshot after AI artifacts change. */
async function syncNotesMarkdown(id: string) {
  try {
    const d = await loadVideo(id);
    if (!d) return;
    const md = renderNotesMarkdown(d.meta, d.transcript, d.summary?.text || '', d.notes, d.quiz, d.cards);
    await store.writeVideoNotes(id, md);
  } catch {}
}

/**
 * Per-site network options for ingest (0.6.0): generic yt-dlp sites (everything that is not
 * YouTube/Bilibili) use their own genericProxy / genericMaxHeight when set, falling back to the
 * YouTube values (and process/env proxy autodetection) so existing single-setting users keep working.
 * The adapter actually chosen for `input` (getAdapter(input).id) always wins; an explicit
 * `platform` hint is only a fallback when the input cannot be recognized. HTTP callers can send a
 * stale/guessed platform with a URL of another site — settings must follow the real adapter, not the hint.
 */
/** Find the most specific per-site override for a hostname (exact, then parent domains). */
function perSiteFor(map: Record<string, { proxy?: string | undefined; maxHeight?: number | undefined }>, host: string) {
  const labels = host.toLowerCase().split('.').filter(Boolean);
  for (let i = 0; i < labels.length - 1; i++) {
    const candidate = labels.slice(i).join('.');
    if (Object.hasOwn(map, candidate)) return map[candidate];
  }
  return undefined;
}

/* Hostname of an http(s) input URL (lowercased, port stripped); '' when it cannot be parsed. */
export function inputHost(input?: string | null): string {
  try {
    const u = new URL(String(input ?? ''));
    return u.hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function ingestSiteSettings(
  settings: OpSettings | null | undefined,
  platform?: string | null,
  input?: string | null
): { platform: string; proxy: string | undefined; useGenericProxy: boolean; maxHeight: number } {
  const detected = input ? getAdapter(input)?.id || '' : '';
  const pid = String(detected || platform || '');
  const isGeneric = pid === 'generic';
  // Per-site override (schema 3 optional field): generic sites look up their hostname in
  // settings.perSite; an unset field falls back to the generic values, which in turn fall back
  // to the YouTube/auto values below. Unknown hosts and non-generic platforms are unaffected.
  const host = isGeneric ? inputHost(input) : '';
  // Match the exact host, its www.-stripped form, or a parent domain (a.b -> b) so
  // a perSite['vimeo.com'] entry also covers www.vimeo.com and player.vimeo.com.
  const per = isGeneric && host && settings?.perSite ? perSiteFor(settings.perSite, host) : undefined;
  const overrideProxy = per && typeof per.proxy === 'string' ? per.proxy.trim() : '';
  const baseProxy = isGeneric ? String(settings?.genericProxy || '').trim() : '';
  const explicit = overrideProxy || baseProxy;
  const baseHeight = isGeneric ? Number(settings?.genericMaxHeight) || 720 : Number(settings?.youtubeMaxHeight) || 720;
  const overrideHeight = per && Number.isFinite(Number(per.maxHeight)) && Number(per.maxHeight) > 0 ? Number(per.maxHeight) : 0;
  return {
    platform: pid,
    proxy: explicit || undefined,
    useGenericProxy: Boolean(explicit),
    maxHeight: overrideHeight || baseHeight,
  };
}

export async function opIngest(params: OpParams, { settings, log, ctx: _ctx, signal, setProgress }: OpOptions): Promise<IngestResult> {
  throwIfAborted(signal);
  const tap = stageTap(setProgress);
  const stageLog = (m: string) => {
    tap(m);
    log(m);
  };
  const input = params.input ?? params.url;
  // Adapter detection is authoritative: params.platform may be a stale/guessed hint from HTTP and
  // must not pick another site's proxy/quality or cookie handling for this input.
  const site = ingestSiteSettings(settings, params.platform, input);
  // Generic sites use their own proxy when configured; otherwise both platforms use YouTube's/auto.
  const proxy = site.proxy || settings.youtubeProxy || (await yt.resolveProxy(settings));
  const maxHeight = site.maxHeight;
  const secrets = await readSecrets();
  // Only real YouTube jobs get the YouTube cookies file; generic sites and Bilibili never do.
  const ytSource = needsYoutubeCookies(input) ? youtubeCookieSource(settings, secrets) : { mode: 'none', browser: '', cookiesContent: '' };
  // Per-site generic cookies (schema 3 perSite hosts + the dsh-vidglean/site-cookies credential record):
  // a host listed in perSite with a stored cookie may use that file for its own generic ingest only.
  const perHost = site.platform === 'generic' ? inputHost(input) : '';
  const perMatched = perHost && settings.perSite ? perSiteFor(settings.perSite, perHost) : undefined;
  const perHas = Boolean(perMatched);
  const perCookieHost = perHas ? (Object.keys(secrets.sites ?? {}).find((h) => perHost === h || perHost.endsWith(`.${h}`)) ?? perHost) : '';
  const ytCookies = ytSource.cookiesContent || (perHas && perCookieHost && secrets.sites?.[perCookieHost]?.content ? String(secrets.sites[perCookieHost]?.content) : '');
  // Browser cookie extraction is likewise YouTube-only; cookies file (when present) takes priority in netArgs.
  const ytBrowser = ytSource.browser;
  try {
    return await withTempYoutubeCookies(store.DATA_ROOT, ytCookies, async (cookiesFile) => {
      const meta = await pipeline.prepare(input ?? '', {
        cookie: secrets.bilibili.cookie,
        page: params.page,
        force: Boolean(params.force),
        keepMedia: params.keepMedia ?? settings.keepMedia,
        asrModel: params.asrModel || settings.asrModel,
        lang: params.lang || settings.language || 'zh',
        log: stageLog,
        proxy,
        cookies: cookiesFile,
        browser: ytBrowser,
        allowSiteCookies: perHas,
        maxHeight,
        signal,
      });
      return { id: String(meta.id ?? ''), meta };
    });
  } finally {
    // The temp cookie file is always removed by withTempYoutubeCookies.
  }
}

export async function opSummary(params: OpParams, { settings, log, ctx, signal, setProgress }: OpOptions): Promise<SummaryResult> {
  throwIfAborted(signal);
  const data = await loadVideo(params.id ?? '');
  if (!data) throw new Error(`找不到视频：${params.id}`);
  const route = currentRoute(ctx, settings);
  log('生成 AI 总结...');
  setProgress?.({ mode: 'indeterminate', phase: '生成 AI 总结', phaseKey: 'progress.phase.summary' });
  const text = await summarize(ctx, route, {
    meta: data.meta,
    transcript: data.transcript,
    force: params?.force === true,
    sessionId: `vidglean-${params.id}`,
    signal,
    log,
    onProgress: ({ chunk, total }) =>
      setProgress?.({
        mode: 'measured',
        phase: `分块总结 ${chunk} / ${total}`,
        phaseKey: 'progress.phase.chunkSummary',
        phaseParams: { current: chunk, total },
        current: chunk,
        total,
      }),
  });
  const summary = { chars: text.length, createdAt: new Date().toISOString() };
  await store.saveSummary(params.id ?? '', { text, lang: 'zh', createdAt: new Date().toISOString() });
  // Field-level patch under the per-video lock: do not write back the stale meta snapshot
  // loaded before the LLM call (that would erase tags/review edits made while it ran).
  await store.patchMeta(params.id ?? '', { summary });
  await syncNotesMarkdown(params.id ?? '');
  return { id: params.id ?? '', text, summary };
}

export async function opNotes(params: OpParams, { settings, log, ctx, signal, setProgress }: OpOptions): Promise<NotesResult> {
  throwIfAborted(signal);
  const data = await loadVideo(params.id ?? '');
  if (!data) throw new Error(`找不到视频：${params.id}`);
  const route = currentRoute(ctx, settings);
  log('提取知识点结构...');
  setProgress?.({ mode: 'indeterminate', phase: '提取知识点', phaseKey: 'progress.phase.notes' });
  const notes = await buildNotes(ctx, route, {
    meta: data.meta,
    transcript: data.transcript,
    force: params?.force === true,
    sessionId: `vidglean-${params.id}`,
    signal,
    log,
    onProgress: ({ chunk, total }) =>
      setProgress?.({
        mode: 'measured',
        phase: `分块提取知识点 ${chunk} / ${total}`,
        phaseKey: 'progress.phase.chunkNotes',
        phaseParams: { current: chunk, total },
        current: chunk,
        total,
      }),
  });
  notes.createdAt = new Date().toISOString();
  await store.saveNotes(params.id ?? '', notes);
  await store.patchMeta(params.id ?? '', { notes: { title: notes.title, chapters: notes.chapters.length } });
  await syncNotesMarkdown(params.id ?? '');
  return { id: params.id ?? '', notes };
}

export async function opCards(params: OpParams, { settings, log, ctx, signal, setProgress }: OpOptions): Promise<CardsResult> {
  throwIfAborted(signal);
  const data = await loadVideo(params.id ?? '');
  if (!data) throw new Error(`找不到视频：${params.id}`);
  const route = currentRoute(ctx, settings);
  log('生成复习闪卡...');
  setProgress?.({ mode: 'indeterminate', phase: '生成闪卡', phaseKey: 'progress.phase.cards' });
  const cards = await buildCards(ctx, route, {
    meta: data.meta,
    notes: data.notes,
    transcript: data.transcript,
    force: params?.force === true,
    sessionId: `vidglean-${params.id}`,
    signal,
    log,
    onProgress: ({ chunk, total }) =>
      setProgress?.({
        mode: 'measured',
        phase: `分块生成闪卡 ${chunk} / ${total}`,
        phaseKey: 'progress.phase.chunkCards',
        phaseParams: { current: chunk, total },
        current: chunk,
        total,
      }),
  });
  await store.saveCards(params.id ?? '', cards);
  await store.patchMeta(params.id ?? '', { cardCount: cards.length });
  await syncNotesMarkdown(params.id ?? '');
  return { id: params.id ?? '', cards };
}

export async function opQuiz(params: OpParams, { settings, log, ctx, signal, setProgress }: OpOptions): Promise<QuizResult> {
  throwIfAborted(signal);
  const data = await loadVideo(params.id ?? '');
  if (!data) throw new Error(`找不到视频：${params.id}`);
  const route = currentRoute(ctx, settings);
  log('生成自测题...');
  setProgress?.({ mode: 'indeterminate', phase: '生成自测题', phaseKey: 'progress.phase.quiz' });
  const quiz = await buildQuiz(ctx, route, {
    meta: data.meta,
    notes: data.notes,
    transcript: data.transcript,
    force: params?.force === true,
    sessionId: `vidglean-${params.id}`,
    signal,
    log,
    onProgress: ({ chunk, total }) =>
      setProgress?.({
        mode: 'measured',
        phase: `分块生成自测题 ${chunk} / ${total}`,
        phaseKey: 'progress.phase.chunkQuiz',
        phaseParams: { current: chunk, total },
        current: chunk,
        total,
      }),
  });
  await store.writeQuiz(params.id ?? '', quiz);
  await syncNotesMarkdown(params.id ?? '');
  return { id: params.id ?? '', quiz };
}

export async function opAsk(params: OpParams, { settings, log, ctx, signal }: OpOptions): Promise<AskResult> {
  throwIfAborted(signal);
  const data = await loadVideo(params.id ?? '');
  if (!data) throw new Error(`找不到视频：${params.id}`);
  const route = currentRoute(ctx, settings);
  log('检索转写稿并回答...');
  const res = await answerQuestion(ctx, route, {
    meta: data.meta,
    transcript: data.transcript,
    notes: data.notes,
    question: params.question,
    sessionId: `vidglean-${params.id}`,
    signal,
  });
  await store.appendChat(params.id ?? '', { q: params.question ?? '', a: res.text, citations: res.citations, at: new Date().toISOString() }, 100);
  return { id: params.id ?? '', ...res };
}

/**
 * Cross-video Q&A: retrieve evidence from several videos in the library, answer with citations that
 * carry their source video (id/title/t) and never call the LLM when nothing relevant was found.
 * Unlike opAsk, no per-video chat entry is written (the answer spans several videos).
 * Process: a job passes setProgress, so the retrieval loop reports measured progress
 * (candidate i / total) and the LLM answer switches to the indeterminate "检索与回答" phase.
 */
export async function opAskAll(params: OpParams, { settings, log, ctx, signal, setProgress }: OpOptions): Promise<AskAllResult> {
  throwIfAborted(signal);
  const question = String(params?.question ?? '').trim();
  if (!question) throw new Error('缺少 question：请提供要跨资料库提问的问题');
  const semOn = embeddingConfig(settings).enabled;
  log(semOn ? '语义检索全库并筛选相关视频片段...' : '检索全库并筛选相关视频片段...');
  setProgress?.({ mode: 'indeterminate', phase: '检索全库并筛选相关视频片段', phaseKey: 'progress.phase.ask' });
  const topK = params?.topK === undefined || params?.topK === null ? CROSS_TOP_K : Number(params.topK);
  const found = await retrieveCrossSources(question, {
    topK,
    perVideo: params?.perVideo,
    platform: params?.platform || '',
    tag: params?.tag || '',
    collection: params?.collection || '',
    settings,
    signal,
    onProgress: ({ current, total }) => setProgress?.({ mode: 'measured', phase: '检索全库并筛选相关视频片段', phaseKey: 'progress.phase.ask', current, total }),
  });
  throwIfAborted(signal);
  const { sources } = found;
  const retrieval = found.retrieval;
  const ret = retrieval && typeof retrieval === 'object' ? retrieval : { mode: 'keyword' };
  if (semOn && ret.mode === 'keyword') log('语义检索不可用（未建索引或 Ollama 不可达），已回退关键词检索。');
  if (!sources.length) return { text: NO_CROSS_MATCH_ANSWER, citations: [], sources: [], retrieved: 0, retrieval: ret };
  const route = currentRoute(ctx, settings);
  log('生成跨视频回答...');
  setProgress?.({ mode: 'indeterminate', phase: '检索与回答', phaseKey: 'progress.phase.ask' });
  const res = await answerAcrossVideos(ctx, route, { question, sources, signal, sessionId: 'vidglean-ask-all' });
  throwIfAborted(signal);
  return {
    text: res.text,
    citations: res.citations,
    // Full retrieval detail (id/title/matched segments) for the tool rendering and API callers.
    sources: sources.map((s) => ({
      label: s.label,
      id: s.id,
      title: s.title,
      url: s.url || '',
      author: s.author,
      duration: s.duration,
      platform: s.platform,
      score: s.score,
      segments: s.segments,
    })),
    retrieved: sources.reduce((n, s) => n + s.segments.length, 0),
    retrieval: ret,
  };
}

/**
 * Rebuild the embedding index for the library as a cancellable job. Embeds only chunks whose
 * content hash (or model) changed unless `force` is set. Returns counts + model/dim for the UI.
 */
export async function opReindex(params: OpParams, { settings, log, signal, setProgress }: OpOptions): Promise<vector.EnsureEmbeddingsResult> {
  throwIfAborted(signal);
  const cfg = embeddingConfig(settings);
  if (!cfg.enabled) throw new Error('未启用 embedding 服务：请先在知识库的「检索设置」里选择 Ollama。');
  log(`重建知识库向量索引（${cfg.model}）...`);
  setProgress?.({ mode: 'indeterminate', phase: '构建检索索引', phaseKey: 'progress.phase.reindex' });
  const out = await vector.ensureEmbeddings({
    settings,
    ids: params?.ids,
    force: params?.force === true,
    signal,
    log,
    onProgress: (p: { mode: 'measured'; phase: string; phaseKey: string; current: number; total: number }) =>
      setProgress?.({ ...p, phase: '构建检索索引', phaseKey: 'progress.phase.reindex' }),
  });
  throwIfAborted(signal);
  if (out.orphansRemoved) log(`清理 ${out.orphansRemoved} 个已删除视频的孤儿向量索引`);
  log(`完成：${out.chunks} 个片段，新嵌入 ${out.embedded}，复用 ${out.reused}，维度 ${out.dim || '?'}。`);
  return out;
}
export async function opLearn(params: OpParams, { settings, log, ctx, signal, setProgress }: OpOptions): Promise<LearnResult> {
  const ing = await opIngest(params, { settings, log, ctx, signal, setProgress });
  const id = ing.id;
  const out: LearnResult = { id, meta: ing.meta };
  // A cancelled step must abort the whole learn run, not be recorded as a step error.
  const rethrowIfAborted = (e: unknown) => {
    if (errorLike(e).name === 'AbortError' || errorLike(e).code === 'ABORTED' || signal?.aborted) throw e;
  };
  try {
    out.summary = await opSummary({ id, force: params?.force === true }, { settings, log, ctx, signal, setProgress });
  } catch (e: unknown) {
    rethrowIfAborted(e);
    log(`总结失败：${errorLike(e).message}`);
    out.summaryError = errorLike(e).message;
  }
  try {
    out.notes = await opNotes({ id, force: params?.force === true }, { settings, log, ctx, signal, setProgress });
  } catch (e: unknown) {
    rethrowIfAborted(e);
    log(`知识点提取失败：${errorLike(e).message}`);
    out.notesError = errorLike(e).message;
  }
  try {
    out.cards = await opCards({ id, force: params?.force === true }, { settings, log, ctx, signal, setProgress });
  } catch (e: unknown) {
    rethrowIfAborted(e);
    log(`闪卡失败：${errorLike(e).message}`);
    out.cardsError = errorLike(e).message;
  }
  try {
    out.quiz = await opQuiz({ id, force: params?.force === true }, { settings, log, ctx, signal, setProgress });
  } catch (e: unknown) {
    rethrowIfAborted(e);
    log(`出题失败：${errorLike(e).message}`);
    out.quizError = errorLike(e).message;
  }
  return out;
}

export async function opExport(params: OpParams, { settings: _settings, log: _log }: OpOptions): Promise<ExportResult> {
  const data = await loadVideo(params.id ?? '');
  if (!data) throw new Error(`找不到视频：${params.id}`);
  const raw = params['format'];
  if (raw !== undefined && raw !== 'md' && raw !== 'srt') throw new Error(`不支持的导出格式：${String(raw)}（可选 md / srt）`);
  const format: ExportFormat = raw === 'srt' ? 'srt' : 'md';
  const id = params.id ?? '';
  if (format === 'srt') {
    const srt = renderSrt(data.transcript);
    if (!srt) throw new Error('该视频没有可导出的转写段落');
    const file = await store.writeVideoTranscriptSrt(id, srt);
    return { id, path: file, chars: srt.length, format };
  }
  const md = renderNotesMarkdown(data.meta, data.transcript, data.summary?.text || '', data.notes, data.quiz, data.cards);
  const file = await store.writeVideoNotes(id, md);
  return { id, path: file, chars: md.length, format };
}

export async function opDelete(params: OpParams, _opts?: OpOptions): Promise<DeleteResult> {
  if (!params?.id) throw new Error('缺少 id');
  // Never pull a video out from under a running job (ingest / summary / ask / export).
  const busy = findRunningJobFor(params.id, { excludeActions: ['delete'] });
  if (busy) throw new Error(`该视频还有任务正在运行（${busy.action}），请等它结束或取消后再删除`);
  const dir = store.videoDir(params.id);
  // Containment must hold on every platform: compare with path.relative (a trailing
  // backslash prefix fails on POSIX, where LIB_DIR uses '/').
  const rel = relative(store.LIB_DIR, dir);
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('bad path');
  // Delete under the same per-video meta lock as tag/review/AI writes: otherwise a concurrent
  // updateMeta that already read meta.json could write it back after rm and recreate a half-empty
  // video directory (writeJson does mkdir -p). Waiting writers then see no meta and return null.
  await store.withMetaLock(params.id, async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await store.cleanExportSnapshots(params.id ?? '');
    // Long-video chunk caches are derived data keyed by video id; drop them with the video.
    try {
      await fs.rm(join(store.DATA_ROOT, 'cache', store.safeId(params.id)), { recursive: true, force: true });
    } catch {}
    // Drop the video from the persistent search index now, not just on the next search.
    await forgetSearchVideo(params.id);
    // Derived embedding index lives outside cache/<id>/: drop it too so a deleted video leaves no orphan.
    await vector.removeEmbeddingIndex(params.id);
  });
  return { id: params.id, deleted: true };
}
