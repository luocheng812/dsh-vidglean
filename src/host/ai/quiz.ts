/** AI quiz task: one-shot for normal videos, map + deterministic merge with a chunk cache for long transcripts. */
import { streamCompletion } from './llm.ts';
import { metaBlock, transcriptForPrompt, QUIZ_SYSTEM, QUIZ_CHUNK_SYSTEM } from './prompts.ts';
import { parseJsonLoose } from './json.ts';
import { repairListTimestamps } from './timestamps.ts';
import { StudyError } from '../shared/errors.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { clock } from '../shared/clock.ts';
import {
  QUIZ_INPUT_BUDGET,
  QUIZ_CHUNK_MAX_CHARS,
  QUIZ_CHUNK_PROMPT_VERSION,
  chunkTranscript,
  transcriptNeedsChunking,
  runChunkMap,
  chunkCachePath,
  chunkKey,
  dedupeBy,
  dedupeKey,
  capEvenly,
} from './chunks.ts';

/** Hard cap after merging chunk quiz items (evenly sampled so head/middle/tail stay covered). */
export const MAX_QUIZ_ITEMS = 20;

/** File holding one video's cached per-chunk quiz items: <DATA_ROOT>/cache/<id>/quiz-chunks.json. */
export function quizChunksPath(id: any) {
  return chunkCachePath(id, 'quiz');
}

/** Normalise one quiz array, keeping the existing field/type constraints. */
function normalizeQuizList(list: any) {
  return list
    .map((q: any) => ({
      q: String(q?.q ?? '').trim(),
      type: q?.type === 'choice' ? 'choice' : 'short',
      options: Array.isArray(q?.options) ? q.options.map(String) : [],
      answer: String(q?.answer ?? '').trim(),
      explain: String(q?.explain ?? '').trim(),
      t: Number(q?.t ?? 0) || 0,
    }))
    .filter((q: any) => q.q && q.answer);
}

/** Parse a model answer into a quiz array; returns null when it is not a JSON array/shape. */
function parseQuizList(text: any) {
  const parsed = parseJsonLoose(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.quiz) ? parsed.quiz : null;
  if (!list) return null;
  return normalizeQuizList(list);
}

/** Merge per-chunk quiz items: de-duplicate, order chronologically, cap evenly at MAX_QUIZ_ITEMS. */
export function mergeChunkQuiz(parts: any) {
  const merged = dedupeBy(
    parts.flatMap((p: any) => p || []),
    (q: any) => dedupeKey(q.q)
  );
  const sorted = merged.map((q: any, i: any) => ({ q, i })).sort((a: any, b: any) => (Number(a.q.t) || 0) - (Number(b.q.t) || 0) || a.i - b.i);
  return capEvenly(
    sorted.map((x: any) => x.q),
    MAX_QUIZ_ITEMS
  );
}

/** Compact global notes digest for the map prompt (budgeted so a chunk prompt stays bounded). */
function notesDigest(notes: any, budget: any = 6000) {
  if (!notes) return '';
  let text = '';
  try {
    text = JSON.stringify(notes);
  } catch {
    return '';
  }
  return text.length > budget ? text.slice(0, budget) : text;
}

/** Prompt for one chunk: metadata + optional notes digest + this chunk's transcript and time range. */
function chunkPrompt(meta: any, notesText: any, chunk: any, total: any, segmentCount: any) {
  return [
    metaBlock(meta),
    notesText ? `【全片笔记提要（仅作参考，题目必须依据本块转写稿）】\n${notesText}\n` : '',
    `【分块信息】第 ${chunk.index + 1} / ${total} 块，覆盖时间 [${clock(chunk.start)}]–[${clock(chunk.end)}]（本块 ${chunk.segments} 段 / 原转写稿共 ${segmentCount} 段）`,
    '',
    '【本块转写稿（带时间戳）】',
    chunk.text,
    '',
    '请只针对本块输出 quiz JSON 数组。',
  ].join('\n');
}

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.ts').TaskOpts & { log?: (m: string) => void, onProgress?: (p: { chunk: number, total: number }) => void }} [opts] */
export async function buildQuiz(ctx: any, route: any, { meta, notes, transcript, signal, sessionId, log, onProgress, force = false }: any = {}) {
  throwIfAborted(signal);
  const emitLog = typeof log === 'function' ? log : () => {};
  const noteText = notes ? JSON.stringify(notes).slice(0, 16000) : '';
  // 不超预算：保持历史路径（单次调用 + 笔记节选）。
  if (!transcriptNeedsChunking(transcript, QUIZ_INPUT_BUDGET)) {
    const full = transcriptForPrompt(transcript, QUIZ_INPUT_BUDGET);
    const prompt = [metaBlock(meta), noteText ? `【学习笔记】\n${noteText}` : '', '', '【转写稿节选】', full, '', '请输出 quiz JSON 数组。'].join('\n');
    const text = await streamCompletion(ctx, route, { system: QUIZ_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
    const quiz = parseQuizList(text);
    if (!quiz) throw new StudyError('BAD_JSON', '模型返回的试题不是合法 JSON 数组');
    return repairListTimestamps(quiz, transcript, (q: any) => `${q.q} ${q.explain || ''}`);
  }
  const chunks = chunkTranscript(transcript, { maxChars: QUIZ_CHUNK_MAX_CHARS });
  if (chunks.length <= 1) {
    const full = transcriptForPrompt(transcript, QUIZ_INPUT_BUDGET);
    const prompt = [metaBlock(meta), noteText ? `【学习笔记】\n${noteText}` : '', '', '【转写稿节选】', full, '', '请输出 quiz JSON 数组。'].join('\n');
    const text = await streamCompletion(ctx, route, { system: QUIZ_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
    const quiz = parseQuizList(text);
    if (!quiz) throw new StudyError('BAD_JSON', '模型返回的试题不是合法 JSON 数组');
    return repairListTimestamps(quiz, transcript, (q: any) => `${q.q} ${q.explain || ''}`);
  }
  const total = chunks.length;
  const digest = notesDigest(notes);
  emitLog(`转写稿较长，分 ${total} 块出题（每块 ≤ ${QUIZ_CHUNK_MAX_CHARS} 字符）`);
  const { values } = await runChunkMap({
    ctx,
    route,
    meta,
    transcript,
    chunks,
    kind: 'quiz',
    promptVersion: QUIZ_CHUNK_PROMPT_VERSION,
    chunkChars: QUIZ_CHUNK_MAX_CHARS,
    // chunk prompts embed metaBlock(meta): include a meta digest so title/author/desc edits invalidate cached chunks.
    signatureExtra: `${metaBlock(meta)}\n${digest}`,
    writeSignatureAlias: true,
    force,
    system: QUIZ_CHUNK_SYSTEM,
    maxTokens: 4096,
    promptForChunk: (chunk: any, all: any) => chunkPrompt(meta, digest, chunk, all, transcript?.segments?.length || 0),
    parse: parseQuizList,
    label: '分块试题',
    sessionId,
    signal,
    log,
    onProgress,
  });
  throwIfAborted(signal);
  const parts = chunks.map((c: any) => values.get(chunkKey(c)) || []);
  emitLog(`合并 ${total} 块试题...`);
  const merged = mergeChunkQuiz(parts).slice(0, MAX_QUIZ_ITEMS);
  return repairListTimestamps(merged, transcript, (q: any) => `${q.q} ${q.explain || ''}`);
}
