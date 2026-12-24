/** RAG follow-up: BM25-lite transcript retrieval, answer with timestamp-verified citations. */
import { streamCompletion } from './llm.ts';
import { metaBlock, ASK_SYSTEM } from './prompts.ts';
import { clock } from '../shared/clock.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { errorLike } from '../shared/errors.ts';
import { tokenize, tokenizeIndex } from '../shared/text.ts';
import * as store from '../library/store.ts';
import { searchLibraryScored } from '../library/knowledge.ts';
import { embeddingConfig } from './embeddings.ts';
import type { EmbeddingSettings, FetchLike } from './embeddings.ts';
import type { Citation, CrossSource, LlmRoute, TaskContext, TaskOpts, TranscriptSegment } from '../shared/types.ts';
import { retrieveSemanticSources } from '../library/vector.ts';

const BM25_K1 = 1.2;
const BM25_B = 0.75;
/** Fallback answer when no transcript segment matches the question (no LLM call is made). */
export const NO_MATCH_ANSWER = '视频里没有明显提到相关内容。可以换个问法，或查看完整转写稿后再试。';

/** A transcript segment with a relevance score. */
export type RankedSegment = TranscriptSegment & { score: number };

/** Split a question into normalised numeric values (timecodes removed so 03:15 is not read as 3 and 15). */
function numericQuery(question: unknown): string[] {
  const stripped = String(question ?? '').replace(/\d{1,3}:\d{2}(?::\d{2})?/g, ' ');
  const nums = stripped.match(/\d+(?:\.\d+)?/g) || [];
  return [...new Set(nums)];
}

/** Parse explicit mm:ss / h:mm:ss mentions in the question into seconds. */
function timeRefs(question: unknown): number[] {
  const out: number[] = [];
  for (const m of String(question ?? '').matchAll(/\b(?:(\d{1,3}):)?(\d{1,2}):(\d{2})\b/g)) {
    const h = Number(m[1] || 0);
    const mm = Number(m[2]);
    const ss = Number(m[3]);
    out.push(h * 3600 + mm * 60 + ss);
  }
  return [...new Set(out)];
}

/** Does `num` occur as a standalone number in `text` (e.g. 2024 does not match 12024 or 2024.5)? */
function numericHit(text: string, num: string): boolean {
  const esc = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![0-9.])${esc}(?![0-9.])`).test(text);
}
/**
 * BM25-lite ranking over transcript segments: IDF + length normalisation + numeric/time bonuses.
 * Stopwords are dropped; every query term is a CJK bigram or an English/number word. Only segments
 * with a positive score are returned (no fallback to the earliest segments); the top `limit` are
 * returned in chronological order with a `score` field.
 */
export function rankSegments(segments: readonly TranscriptSegment[] | null | undefined, question: unknown, limit: number = 8): RankedSegment[] {
  const segs: readonly TranscriptSegment[] = Array.isArray(segments) ? segments : [];
  // Time references are handled by the time bonus, not as numeric tokens (so 01:30 does not require literal "01"/"30").
  const terms = [...new Set(tokenize(String(question ?? '').replace(/\b(?:(?:\d{1,3}):)?\d{1,2}:\d{2}\b/g, ' ')))];
  if (!segs.length || !terms.length || limit <= 0) return [];
  const docs = segs.map((s) => tokenizeIndex(String(s?.text ?? '').toLowerCase()));
  const n = segs.length;
  const avgdl = docs.reduce((a, d) => a + d.length, 0) / n || 1;
  const df = new Map<string, number>();
  for (const d of docs) {
    for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  }
  const idfOf = (t: string): number => {
    const f = df.get(t) || 0;
    return Math.log(1 + (n - f + 0.5) / (f + 0.5));
  };
  const qnums = numericQuery(question);
  const qt = timeRefs(question);
  const scored: Array<{ i: number; score: number }> = [];
  for (let i = 0; i < n; i++) {
    const doc = docs[i] || [];
    const dl = doc.length || 1;
    const tf = new Map<string, number>();
    for (const t of doc) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const t of terms) {
      const f = tf.get(t) || 0;
      if (!f) continue;
      score += (idfOf(t) * f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + (BM25_B * dl) / avgdl));
    }
    // 数字加成：问题里的数字（年份/参数/阈值）作为独立数字出现在片段里时提权。
    const text = String(segs[i]?.text ?? '');
    for (const num of qnums) {
      if (numericHit(text, num)) score += 1.5;
    }
    // 时间加成：问题明确提到某个时间点时，覆盖该时间点的片段 +2.5；紧邻时间点的片段小幅加分。
    const start = Number(segs[i]?.start) || 0;
    const rawEnd = Number(segs[i]?.end);
    const end = Number.isFinite(rawEnd) && rawEnd >= start ? rawEnd : start;
    for (const t of qt) {
      if (t >= start && t <= end) score += 2.5;
      else if (start - t <= 15 && t < start) score += 0.8;
      else if (t - end <= 15 && t > end) score += 0.8;
    }
    if (score > 0) scored.push({ i, score });
  }
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const top = scored.slice(0, limit);
  top.sort((a, b) => a.i - b.i);
  return top.map(({ i, score }) => ({ ...(segs[i] as TranscriptSegment), score: Math.round(score * 10000) / 10000 }));
}

/**
 * Extract [mm:ss] / [h:mm:ss] timestamps actually present in the model's answer and map each to
 * the transcript segment it points at. Deduplicated, chronological; keeps the legacy { t, end, text }
 * citation shape (UI clicks t). Timestamps that map to no segment are dropped.
 */
export function citationsFromAnswer(answer: unknown, segments: readonly TranscriptSegment[] | null | undefined): Citation[] {
  const segs: readonly TranscriptSegment[] = Array.isArray(segments) ? segments : [];
  if (!segs.length) return [];
  const seen = new Set<number>();
  const out: Citation[] = [];
  for (const m of String(answer ?? '').matchAll(/\[(?:(\d{1,3}):)?(\d{1,2}):(\d{2})\]/g)) {
    const t = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    let idx = -1;
    for (let i = 0; i < segs.length; i++) {
      const s = Number(segs[i]?.start) || 0;
      const rawEnd = Number(segs[i]?.end);
      const e = Number.isFinite(rawEnd) && rawEnd >= s ? rawEnd : s;
      if (t >= s && t <= e) {
        idx = i;
        break;
      }
    }
    if (idx < 0) {
      // 时间戳落在段间隙或略超出时长：挂到时间上最近的前一段（没有则第一段）。
      let best = 0;
      for (let i = 0; i < segs.length; i++) {
        if ((Number(segs[i]?.start) || 0) <= t) best = i;
      }
      const firstStart = Number(segs[0]?.start) || 0;
      const last = segs[segs.length - 1];
      const lastEnd = Math.max(Number(last?.start) || 0, Number(last?.end) || 0);
      if (t < firstStart - 30 || t > lastEnd + 30) continue;
      idx = best;
    }
    const seg = segs[idx];
    const st = Math.round(Number(seg?.start) || 0);
    if (seen.has(st)) continue;
    seen.add(st);
    const rawEnd = Number(seg?.end);
    out.push({ t: st, end: Number.isFinite(rawEnd) ? rawEnd : st, text: String(seg?.text ?? '').slice(0, 120) });
  }
  out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  return out;
}

export interface AnswerQuestionOpts extends TaskOpts {
  question?: string | undefined;
  plan?: string | undefined;
}

export interface AnswerQuestionResult {
  text: string;
  citations: Citation[];
  retrieved: RankedSegment[];
}

export async function answerQuestion(
  ctx: TaskContext | null | undefined,
  route: LlmRoute | null | undefined,
  { meta, transcript, notes, question, signal, sessionId }: AnswerQuestionOpts = {}
): Promise<AnswerQuestionResult> {
  throwIfAborted(signal);
  const segments = transcript?.segments || [];
  const ranked = rankSegments(segments, question, 10);
  if (!ranked.length) {
    // 零命中：不调用 LLM，也不把最早的片段硬塞给模型；如实告知并留空 citations/retrieved。
    return { text: NO_MATCH_ANSWER, citations: [], retrieved: [] };
  }
  const context = ranked.map((s) => `[${clock(s.start)}] ${s.text}`).join('\n');
  const noteText = notes ? `\n【视频学习笔记（摘要）】\n${notes.overview}\n${(notes.takeaways || []).join('\n')}` : '';
  const prompt = [
    metaBlock(meta),
    noteText,
    '',
    '【相关转写稿片段（按相关度检索，按时间排序）】',
    context || '（没有可用的转写稿）',
    '',
    `【用户问题】${question}`,
    '',
    '请回答。引用片段时务必在句末标出转写稿里真实出现过的 [mm:ss] 或 [mm:ss]-[mm:ss] 时间戳。',
  ].join('\n');
  const text = await streamCompletion(ctx, route, { system: ASK_SYSTEM, prompt, maxTokens: 2048, signal, sessionId });
  throwIfAborted(signal);
  const citations = citationsFromAnswer(text, segments);
  return { text, citations, retrieved: ranked };
}

/* ------------------------------ cross-video Q&A ------------------------------ */

/** Default number of videos and per-video segments fed to the cross-video answer. */
export const CROSS_TOP_K = 4;
export const CROSS_SEGMENTS_PER_VIDEO = 4;
/** Char budget for all cross-video context lines together (keeps the prompt bounded). */
export const CROSS_CONTEXT_CHARS = 12000;
const CROSS_SEGMENT_CHARS = 320;

/** Fallback answer when no video transcript contains anything relevant (no LLM call is made). */
export const NO_CROSS_MATCH_ANSWER = '资料库里没有明显提到相关内容的视频。可以换个问法，或换更具体的关键词/主题再试。';

export const CROSS_ASK_SYSTEM =
  '你是视频学习助理。用户会针对整个视频资料库提问；下面给出从多个视频的转写稿里按相关度检索到的带 [mm:ss] 时间戳的片段，每个来源有编号 #1、#2…以及标题、视频 ID。\n' +
  '要求：\n' +
  '1. 只依据给出的片段回答，不要编造视频里没有的内容；片段不足以回答时明确说「资料库里没有明显提到」。\n' +
  '2. 问题可能要求比较多个视频：请按来源区分观点（例如「视频 #1 认为…」「#1 和 #2 都提到…」），并指出相同点与差异。\n' +
  '3. 引用视频内容时，必须在句末标出来源编号和时间戳，格式为 [#编号 mm:ss]（例如 [#1 01:30]，可连写多个如 [#1 01:30][#2 02:05]）。时间戳必须逐字来自该编号来源的片段；不要引用没有给出编号的视频，也不要只写视频里的裸 [mm:ss]。\n' +
  '4. 回答要具体、有结构；如果解释概念需要补充一般性知识，标注「补充（非视频内容）」。\n' +
  '5. 用用户提问的语言回答（默认中文）。';

/** Format seconds as [mm:ss] / [h:mm:ss] for prompt lines. */
function stamp(sec: unknown): string {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Parse a [mm:ss] / [h:mm:ss] literal into seconds (NaN when malformed). */
function parseStamp(text: unknown): number {
  const m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/.exec(String(text || ''));
  if (!m) return NaN;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export interface CrossRetrieveOpts {
  topK?: number | undefined;
  perVideo?: number | undefined;
  maxChars?: number | undefined;
  platform?: string | undefined;
  tag?: string | undefined;
  collection?: string | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((p: { current: number; total: number }) => void) | undefined;
  settings?: EmbeddingSettings | null | undefined;
  fetchImpl?: FetchLike | undefined;
}

export interface RetrievalInfo {
  mode: string;
  model?: string;
}

export interface CrossRetrieveResult {
  sources: CrossSource[];
  candidates: number;
  retrieval?: RetrievalInfo;
}

/** Search-result candidate row used by lexical cross-video retrieval. */
interface ScoredVideoCandidate {
  id: string;
  title?: string;
  author?: string;
  duration?: number;
  platform?: string;
  score?: number;
  matchedTerms?: string[];
}

/**
 * Retrieve the context for a cross-video question: rank library videos by IDF-weighted query-token
 * coverage (searchLibraryScored — partial matches allowed, unlike the AND search), then for each
 * candidate rank its transcript segments with the same BM25-lite `rankSegments` used for single-video
 * Q&A. A candidate whose transcript has no matching segment is skipped (its matched notes/summary are
 * not enough to answer with timestamps); retrieval continues down the ranked list until `topK`
 * videos with evidence are found or the context char budget is exhausted.
 * A caller-owned AbortSignal is honored during the candidate loop (throwIfAborted before/after each
 * library read) so cancelling a cross-video ask job does not keep scanning videos. An optional
 * onProgress({ current, total }) callback reports how many ranked candidates were examined so a
 * job can show measured progress (and may itself abort the signal).
 */
export async function retrieveCrossSources(
  question: unknown,
  {
    topK = CROSS_TOP_K,
    perVideo = CROSS_SEGMENTS_PER_VIDEO,
    maxChars = CROSS_CONTEXT_CHARS,
    platform = '',
    tag = '',
    collection = '',
    signal,
    onProgress,
    settings,
    fetchImpl,
  }: CrossRetrieveOpts = {}
): Promise<CrossRetrieveResult> {
  throwIfAborted(signal);
  const q = String(question ?? '').trim();
  if (!q) return { sources: [], candidates: 0 };
  const maxVideos = Math.max(1, Math.min(8, Math.trunc(Number(topK)) || CROSS_TOP_K));
  const per = Math.max(1, Math.min(8, Math.trunc(Number(perVideo)) || CROSS_SEGMENTS_PER_VIDEO));
  // Semantic-first when an embedding provider is configured: rank transcript windows by cosine
  // similarity across every indexed video. Any failure (Ollama down, no index yet) degrades to
  // the lexical path below, so cross-video Q&A keeps working without an embedding model.
  const semCfg = embeddingConfig(settings);
  if (semCfg.enabled) {
    try {
      const sem = await retrieveSemanticSources(q, { settings, topK: maxVideos, perVideo: per, maxChars, platform, tag, collection, signal, onProgress, fetchImpl });
      throwIfAborted(signal);
      if (sem.sources.length) {
        return { sources: sem.sources, candidates: sem.candidates, retrieval: { mode: 'semantic', model: semCfg.model } };
      }
    } catch (e) {
      if (errorLike(e).name === 'AbortError' || signal?.aborted) throw e;
      // fall through to lexical retrieval
    }
  }
  // Pull a wider candidate list than topK: high-scoring videos whose transcript does not match are skipped.
  const candidates = (await searchLibraryScored(q, { limit: Math.max(20, maxVideos * 5), platform, tag, collection })) as ScoredVideoCandidate[];
  throwIfAborted(signal);
  if (!candidates.length) return { sources: [], candidates: 0 };
  let budget = Math.max(600, Math.trunc(Number(maxChars)) || CROSS_CONTEXT_CHARS);
  const sources: CrossSource[] = [];
  for (let i = 0; i < candidates.length; i++) {
    throwIfAborted(signal);
    if (sources.length >= maxVideos || budget <= 0) break;
    onProgress?.({ current: i + 1, total: candidates.length });
    throwIfAborted(signal);
    const c = candidates[i];
    if (!c) continue;
    const data = await store.getVideo(c.id);
    throwIfAborted(signal);
    const segs: TranscriptSegment[] = data?.transcript?.segments || [];
    const ranked = rankSegments(segs, q, per);
    if (!ranked.length) continue;
    const picked: Array<TranscriptSegment & { score: number }> = [];
    for (const s of ranked) {
      const text = String(s.text ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, CROSS_SEGMENT_CHARS);
      if (!text) continue;
      const cost = text.length + 12;
      if (cost > budget) break;
      budget -= cost;
      const start = Math.round(Number(s.start) || 0);
      const rawEnd = Number(s.end);
      picked.push({ start, end: Number.isFinite(rawEnd) && rawEnd >= start ? rawEnd : start, text, score: s.score });
    }
    if (!picked.length) continue;
    picked.sort((a, b) => a.start - b.start);
    sources.push({
      label: sources.length + 1,
      id: c.id,
      title: c.title || c.id,
      url: data?.meta?.url || '',
      author: c.author || '',
      duration: c.duration || 0,
      platform: c.platform || 'bilibili',
      score: c.score,
      matchedTerms: c.matchedTerms || [],
      segments: picked,
    });
  }
  return { sources, candidates: candidates.length };
}

/** The subset of a cross-video source the prompt/citation builders need (partial test/fixture shapes accepted). */
export interface CrossSourceInput {
  label?: number | undefined;
  id?: string | undefined;
  title?: string | undefined;
  author?: string | undefined;
  duration?: number | undefined;
  platform?: string | undefined;
  url?: string | undefined;
  score?: number | undefined;
  matchedTerms?: string[] | undefined;
  segments?: ReadonlyArray<{ start?: number | undefined; end?: number | undefined; text?: string | undefined; score?: number | undefined }> | undefined;
}

/**
 * Build the cross-video prompt: per-source header (#n, title, video id, author, duration) and its
 * chronological [mm:ss] lines, then the question and the [#n mm:ss] citation instruction.
 */
export function buildCrossPrompt(sources: readonly CrossSourceInput[] | null | undefined, question: unknown): string {
  const list: readonly CrossSourceInput[] = Array.isArray(sources) ? sources : [];
  const blocks = list.map((s) => {
    const header = [
      `【来源 #${s.label}】${s.title || ''}`,
      `视频 ID：${s.id}`,
      `作者：${s.author || '未知'}；时长：${stamp(s.duration)}（${s.duration || 0} 秒）；平台：${s.platform || 'bilibili'}`,
    ].join('\n');
    return `${header}\n${(s.segments || []).map((seg) => `[${stamp(seg.start)}] ${seg.text}`).join('\n')}`;
  });
  return [
    `【跨视频检索到的资料片段（来源编号 #1..#${blocks.length}；每个片段的时间戳是该视频内的时间）】`,
    blocks.join('\n\n'),
    '',
    `【用户问题】${question}`,
    '',
    '请回答。引用某个视频的内容时，必须用 [#编号 mm:ss] 的形式在句末标出来源编号和该视频片段里真实出现过的时间戳（例如 [#1 01:30]），不要写片段里没有的时间戳。',
  ].join('\n');
}

/** A verified cross-video citation: always carries its source label/id/title and a real timestamp. */
export interface CrossCitation extends Citation {
  label: number;
  id: string;
  title: string;
  t: number;
  end: number;
  text: string;
}

/**
 * Verify the model's cross-video citations against the RETRIEVED sources only: `[#n mm:ss]` maps to
 * a segment of source #n (timestamp inside that segment, or a small gap tolerance as single-video
 * citations); a label without a matching source is dropped. A bare `[mm:ss]` without a [#n] label is
 * NOT accepted for cross-video answers (it has no source attribution); a timestamp-less `[#n]` is
 * not a verifiable citation either and is dropped. Each citation carries its source id/title.
 */
export function parseCrossCitations(answer: unknown, sources: readonly CrossSourceInput[] | null | undefined): CrossCitation[] {
  const list: readonly CrossSourceInput[] = Array.isArray(sources) ? sources : [];
  const byLabel = new Map<number, CrossSourceInput>(list.map((s, i) => [Number(s.label ?? i + 1), s]));
  const seen = new Set<string>();
  const out: CrossCitation[] = [];
  for (const m of String(answer ?? '').matchAll(/\[#\s*(\d+)(?:\s+((?:\d{1,3}:)?\d{1,2}:\d{2}))?\]/g)) {
    const label = Number(m[1]);
    const src = byLabel.get(label);
    if (!src) continue;
    if (!m[2]) continue;
    const t = parseStamp(m[2]);
    if (!Number.isFinite(t)) continue;
    const segs = src.segments || [];
    let idx = -1;
    for (let i = 0; i < segs.length; i++) {
      const st = Number(segs[i]?.start) || 0;
      const rawEnd = Number(segs[i]?.end);
      const en = Number.isFinite(rawEnd) && rawEnd >= st ? rawEnd : st;
      if (t >= st && t <= en) {
        idx = i;
        break;
      }
    }
    if (idx < 0) {
      // Small gap tolerance (same rule as single-video citationsFromAnswer): attach to the closest
      // earlier retrieved segment when within 30s, otherwise treat the timestamp as unverified.
      let best = -1;
      for (let i = 0; i < segs.length; i++) if ((Number(segs[i]?.start) || 0) <= t) best = i;
      if (best >= 0) {
        const st = Number(segs[best]?.start) || 0;
        const rawEnd = Number(segs[best]?.end);
        const en = Number.isFinite(rawEnd) && rawEnd >= st ? rawEnd : st;
        if (t - en <= 30) idx = best;
      }
    }
    if (idx < 0) continue;
    const seg = segs[idx];
    const st = Math.round(Number(seg?.start) || 0);
    const key = `${label}:${st}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rawEnd = Number(seg?.end);
    out.push({ label, id: src.id ?? '', title: src.title || src.id || '', t: st, end: Number.isFinite(rawEnd) ? rawEnd : st, text: String(seg?.text ?? '').slice(0, 160) });
  }
  out.sort((a, b) => a.label - b.label || (a.t ?? -1) - (b.t ?? -1));
  return out;
}

export interface AnswerAcrossOpts {
  question?: string | undefined;
  sources?: readonly CrossSourceInput[] | undefined;
  signal?: AbortSignal | undefined;
  sessionId?: string | undefined;
}

/**
 * Answer a question across the retrieved sources with a timestamp + source-verified citation list.
 */
export async function answerAcrossVideos(
  ctx: TaskContext | null | undefined,
  route: LlmRoute | null | undefined,
  { question = '', sources = [], signal, sessionId }: AnswerAcrossOpts = {}
): Promise<{ text: string; citations: CrossCitation[] }> {
  throwIfAborted(signal);
  const prompt = buildCrossPrompt(sources, question);
  const text = await streamCompletion(ctx, route, { system: CROSS_ASK_SYSTEM, prompt, maxTokens: 2048, signal, sessionId: sessionId || 'vidglean-ask-all' });
  throwIfAborted(signal);
  return { text, citations: parseCrossCitations(text, sources) };
}
