/** AI knowledge-notes task: one-shot for normal videos, map-reduce with a cached chunk cache for long transcripts. */
import { streamCompletion } from './llm.ts';
import { metaBlock, transcriptForPrompt, NOTES_SYSTEM, NOTES_CHUNK_SYSTEM } from './prompts.ts';
import { parseJsonLoose, normalizeNotes } from './json.ts';
import { repairNotesTimestamps } from './timestamps.ts';
import { errorLike, StudyError } from '../shared/errors.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { clock } from '../shared/clock.ts';
import type { LlmRoute, NoteChapter, NoteConcept, NoteFormula, Notes, TaskContext, TaskOpts, Transcript, VideoMeta } from '../shared/types.ts';
import {
  NOTES_INPUT_BUDGET,
  NOTES_CHUNK_MAX_CHARS,
  NOTES_CHUNK_PROMPT_VERSION,
  NOTES_REDUCE_INPUT_BUDGET,
  chunkTranscript,
  transcriptNeedsChunking,
  runChunkMap,
  chunkKey,
  chunkCachePath,
  dedupeBy,
  dedupeKey,
} from './chunks.ts';
import type { TranscriptChunk } from './chunks.ts';

/** One chunk's parsed notes: the chunk-scoped fields (title/overview are re-synthesised in reduce). */
export type ChunkNotes = Pick<Notes, 'title' | 'overview' | 'chapters' | 'concepts' | 'formulas' | 'tips' | 'takeaways'>;

/** File holding one video's cached per-chunk notes: <DATA_ROOT>/cache/<id>/notes-chunks.json. */
export function notesChunksPath(id: string | number | null | undefined): string {
  return chunkCachePath(id, 'notes');
}

/** Parse one chunk's note JSON and keep only the chunk-scoped fields (title/overview are re-synthesised in reduce). */
function parseChunkNotes(raw: string): ChunkNotes | null {
  const n = normalizeNotes(parseJsonLoose(raw));
  if (!n) return null;
  return { title: n.title, overview: n.overview, chapters: n.chapters, concepts: n.concepts, formulas: n.formulas, tips: n.tips, takeaways: n.takeaways };
}

/** Prompt for one chunk: video metadata + this chunk's timestamped transcript + time range. */
function chunkPrompt(meta: VideoMeta | null | undefined, chunk: TranscriptChunk, total: number, segmentCount: number): string {
  return [
    metaBlock(meta),
    '',
    `【分块信息】第 ${chunk.index + 1} / ${total} 块，覆盖时间 [${clock(chunk.start)}]–[${clock(chunk.end)}]（本块 ${chunk.segments} 段 / 原转写稿共 ${segmentCount} 段）`,
    '',
    '【本块转写稿（带时间戳）】',
    chunk.text,
    '',
    '请只针对本块输出学习笔记 JSON。',
  ].join('\n');
}

/**
 * Deterministic merge of per-chunk notes (also the fallback when the reduce LLM fails):
 * chapters in time order, concepts/formulas/tips/takeaways de-duplicated.
 */
export function mergeChunkNotes(parts: ReadonlyArray<ChunkNotes | null | undefined>, transcript: Transcript | null | undefined): Notes | null {
  const list = Array.isArray(parts) ? parts.filter((p): p is ChunkNotes => Boolean(p)) : [];
  const chapters: NoteChapter[] = [];
  for (const p of list)
    for (const c of p.chapters || []) chapters.push({ ...c, points: (c.points || []).map((pt) => ({ ...pt, evidence: (pt.evidence || []).map((e) => ({ ...e })) })) });
  chapters.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
  const concepts: NoteConcept[] = dedupeBy(
    list.flatMap((p) => p.concepts || []),
    (c) => dedupeKey(c.term)
  );
  const formulas: NoteFormula[] = dedupeBy(
    list.flatMap((p) => p.formulas || []),
    (f) => `${dedupeKey(f.name)}|${dedupeKey(f.value)}`
  );
  const tips: string[] = dedupeBy(
    list.flatMap((p) => p.tips || []),
    (t) => dedupeKey(t)
  );
  const takeaways: string[] = dedupeBy(
    list.flatMap((p) => p.takeaways || []),
    (t) => dedupeKey(t)
  );
  const headings = list.map((p) => p.title).filter(Boolean);
  const merged = {
    title: (list[0]?.title || '').slice(0, 30) || (headings[0] || '').slice(0, 30),
    overview: list
      .map((p) => p.overview)
      .filter(Boolean)
      .slice(0, 3)
      .join(' '),
    chapters,
    concepts,
    formulas,
    tips,
    takeaways: takeaways.slice(0, 20),
  };
  const normalized = normalizeNotes(merged);
  if (!normalized) return null;
  repairNotesTimestamps(normalized, transcript);
  return normalized;
}

/**
 * Reduce prompt: video metadata + all chunk note digests (compacted to a char budget).
 * The model is asked to return the same full-notes JSON structure (NOTES_SYSTEM is the same system prompt).
 */
function reducePrompt(
  meta: VideoMeta | null | undefined,
  chunks: readonly TranscriptChunk[],
  parts: ReadonlyArray<ChunkNotes | null>,
  transcript: Transcript | null | undefined
): string {
  const segs = transcript?.segments || [];
  const firstStart = Number(segs[0]?.start) || 0;
  const last = segs[segs.length - 1];
  const lastEnd = Math.max(Number(last?.start) || 0, Number(last?.end) || 0);
  const header = [
    metaBlock(meta),
    '',
    `【转写稿概况】共 ${segs.length} 段，时间范围 [${clock(firstStart)}]–[${clock(lastEnd)}]。转写稿较长，已按时间顺序分成 ${chunks.length} 块分别整理，以下为各块的笔记 JSON。`,
    '',
    '【分块笔记】',
  ].join('\n');
  const footer =
    '\n\n请基于以上分块笔记，输出整期视频的完整学习笔记 JSON（结构与系统要求一致：title/overview 需综合全片，chapters 按时间顺序合并、不得重复，concepts/formulas/tips/takeaways 去重，覆盖视频开头到结尾；引用时间戳只能来自上述分块笔记）。';
  const blockOf = (i: number): string => `### 第 ${i + 1} / ${chunks.length} 块（${clock(chunks[i]?.start)}–${clock(chunks[i]?.end)}）\n${JSON.stringify(parts[i])}`;
  const blocks = chunks.map((_, i) => blockOf(i));
  const budget = NOTES_REDUCE_INPUT_BUDGET - header.length - footer.length - 1;
  let body = blocks.join('\n');
  if (body.length > budget && blocks.length > 1) {
    // 不够放时按均匀采样保留头/中/尾块并逐块节选，而不是只留开头。
    const MIN_PER_BLOCK = 240;
    let picks = blocks.map((_, i) => i);
    if (blocks.length * MIN_PER_BLOCK > budget) {
      const keep = Math.max(1, Math.floor(budget / MIN_PER_BLOCK));
      if (keep === 1) picks = [0];
      else {
        picks = [];
        for (let i = 0; i < keep; i++) picks.push(Math.round((i * (blocks.length - 1)) / (keep - 1)));
        picks = [...new Set(picks)];
      }
    }
    const per = Math.max(MIN_PER_BLOCK, Math.floor((budget - picks.length * 2) / picks.length));
    body = picks
      .map((i) => {
        const b = blocks[i] ?? '';
        if (b.length <= per) return b;
        const cut = Math.max(80, Math.floor(per * 0.8));
        const tailLen = Math.max(20, per - cut - 24);
        return `${b.slice(0, cut)} …[本块笔记节选]… ${b.slice(-tailLen)}`;
      })
      .join('\n');
    if (picks.length < blocks.length) body += `\n（为控制长度，以上按时间顺序节选部分分块笔记；共 ${blocks.length} 块。）`;
    if (body.length > budget) body = body.slice(0, budget);
  }
  return `${header}\n${body}${footer}`;
}

export async function buildNotes(
  ctx: TaskContext | null | undefined,
  route: LlmRoute | null | undefined,
  { meta, transcript, signal, sessionId, log, onProgress, force = false }: TaskOpts = {}
): Promise<Notes> {
  throwIfAborted(signal);
  const emitLog: (m: string) => void = typeof log === 'function' ? log : () => {};
  // 不超预算：保持历史路径——把完整转写稿（transcriptForPrompt 预算内）一次送入 LLM。
  if (!transcriptNeedsChunking(transcript, NOTES_INPUT_BUDGET)) {
    const full = transcriptForPrompt(transcript, NOTES_INPUT_BUDGET);
    const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出学习笔记 JSON。'].join('\n');
    const text = await streamCompletion(ctx, route, { system: NOTES_SYSTEM, prompt, maxTokens: 6144, signal, sessionId });
    const notes = normalizeNotes(parseJsonLoose(text));
    if (!notes) throw new StudyError('BAD_JSON', `模型返回的笔记不是合法 JSON：${text.slice(0, 200)}`);
    repairNotesTimestamps(notes, transcript);
    return notes;
  }
  const chunks = chunkTranscript(transcript, { maxChars: NOTES_CHUNK_MAX_CHARS });
  if (chunks.length <= 1) {
    // 极端边界：切不动时回退到原路径。
    const full = transcriptForPrompt(transcript, NOTES_INPUT_BUDGET);
    const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出学习笔记 JSON。'].join('\n');
    const text = await streamCompletion(ctx, route, { system: NOTES_SYSTEM, prompt, maxTokens: 6144, signal, sessionId });
    const notes = normalizeNotes(parseJsonLoose(text));
    if (!notes) throw new StudyError('BAD_JSON', `模型返回的笔记不是合法 JSON：${text.slice(0, 200)}`);
    repairNotesTimestamps(notes, transcript);
    return notes;
  }
  const total = chunks.length;
  emitLog(`转写稿较长，分 ${total} 块提取学习笔记（每块 ≤ ${NOTES_CHUNK_MAX_CHARS} 字符）`);
  const { values } = await runChunkMap<ChunkNotes>({
    ctx,
    route,
    meta,
    transcript,
    chunks,
    kind: 'notes',
    promptVersion: NOTES_CHUNK_PROMPT_VERSION,
    chunkChars: NOTES_CHUNK_MAX_CHARS,
    // chunk prompts embed metaBlock(meta): include a meta digest so title/author/desc edits invalidate cached chunks.
    signatureExtra: metaBlock(meta),
    writeSignatureAlias: true,
    force,
    system: NOTES_CHUNK_SYSTEM,
    maxTokens: 4096,
    promptForChunk: (chunk, all) => chunkPrompt(meta, chunk, all, transcript?.segments?.length || 0),
    parse: parseChunkNotes,
    label: '分块笔记',
    sessionId,
    signal,
    log,
    onProgress,
  });
  throwIfAborted(signal);
  const parts: Array<ChunkNotes | null> = chunks.map((c) => values.get(chunkKey(c)) || null);
  const fallback = mergeChunkNotes(parts, transcript);
  emitLog(`合并 ${total} 块笔记生成最终笔记...`);
  let reduced: Notes | null = null;
  try {
    const text = await streamCompletion(ctx, route, {
      system: NOTES_SYSTEM,
      prompt: reducePrompt(meta, chunks, parts, transcript),
      maxTokens: 6144,
      signal,
      sessionId,
    });
    reduced = normalizeNotes(parseJsonLoose(text));
    if (reduced) repairNotesTimestamps(reduced, transcript);
  } catch (e) {
    const err = errorLike(e);
    if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
    emitLog(`最终笔记成稿失败，改用分块合并结果：${err.message || String(e)}`);
    reduced = null;
  }
  if (reduced) return reduced;
  if (fallback) return fallback;
  throw new StudyError('BAD_JSON', '模型返回的学习笔记无法解析，分块合并也未得到有效笔记');
}
