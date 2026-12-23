/** AI flashcard task: one-shot for normal videos, map + deterministic merge with a chunk cache for long transcripts. */
import { streamCompletion } from './llm.ts';
import { metaBlock, transcriptForPrompt, CARDS_SYSTEM, CARDS_CHUNK_SYSTEM } from './prompts.ts';
import { parseJsonLoose } from './json.ts';
import { repairListTimestamps } from './timestamps.ts';
import { StudyError } from '../shared/errors.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { clock } from '../shared/clock.ts';
import {
  CARDS_INPUT_BUDGET,
  CARDS_CHUNK_MAX_CHARS,
  CARDS_CHUNK_PROMPT_VERSION,
  chunkTranscript,
  transcriptNeedsChunking,
  runChunkMap,
  chunkCachePath,
  chunkKey,
  dedupeBy,
  dedupeKey,
  capEvenly,
} from './chunks.ts';

/** Hard cap on stored flashcards (unchanged from the single-shot path). */
export const MAX_CARDS = 40;

/** File holding one video's cached per-chunk flashcards: <DATA_ROOT>/cache/<id>/cards-chunks.json. */
export function cardsChunksPath(id: any) {
  return chunkCachePath(id, 'cards');
}

/** Normalise one chunk's flashcards array; returns null when the model did not return a JSON array. */
function parseCardList(text: any) {
  const parsed = parseJsonLoose(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cards) ? parsed.cards : null;
  if (!list) return null;
  return list
    .map((c: any) => ({ q: String(c?.q ?? '').trim(), a: String(c?.a ?? '').trim(), t: Number(c?.t ?? c?.time ?? 0) || 0, tag: String(c?.tag ?? '').trim() }))
    .filter((c: any) => c.q && c.a);
}

/** Parse callback for the chunk cache: invalid JSON/shape is a cache miss (returns null). */
function parseChunkCards(raw: any) {
  return parseCardList(raw);
}

/** Merge per-chunk flashcards: de-duplicate (question-keyed), order chronologically, cap evenly at MAX_CARDS. */
export function mergeChunkCards(parts: any) {
  const merged = dedupeBy(
    parts.flatMap((p: any) => p || []),
    (c: any) => dedupeKey(c.q)
  );
  // 先按时间排序，再均匀采样，保证上限截断后依然覆盖视频开头、中段和结尾。
  const sorted = merged.map((c: any, i: any) => ({ c, i })).sort((a: any, b: any) => (Number(a.c.t) || 0) - (Number(b.c.t) || 0) || a.i - b.i);
  return capEvenly(
    sorted.map((x: any) => x.c),
    MAX_CARDS
  );
}

/** Prompt for one chunk: metadata + this chunk's timestamped transcript and time range. */
function chunkPrompt(meta: any, chunk: any, total: any, segmentCount: any) {
  return [
    metaBlock(meta),
    '',
    `【分块信息】第 ${chunk.index + 1} / ${total} 块，覆盖时间 [${clock(chunk.start)}]–[${clock(chunk.end)}]（本块 ${chunk.segments} 段 / 原转写稿共 ${segmentCount} 段）`,
    '',
    '【本块转写稿（带时间戳）】',
    chunk.text,
    '',
    '请只针对本块输出 flashcards JSON 数组。',
  ].join('\n');
}

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.ts').TaskOpts & { log?: (m: string) => void, onProgress?: (p: { chunk: number, total: number }) => void }} [opts] */
export async function buildCards(ctx: any, route: any, { meta, notes, transcript, signal, sessionId, log, onProgress, force = false }: any = {}) {
  throwIfAborted(signal);
  const emitLog = typeof log === 'function' ? log : () => {};
  const outline = notes?.chapters?.map((c: any) => `- [${clock(c.start)}] ${c.title}`).join('\n') || '';
  // 不超预算：保持历史路径（单次调用 + 章节大纲）。
  if (!transcriptNeedsChunking(transcript, CARDS_INPUT_BUDGET)) {
    const full = transcriptForPrompt(transcript, CARDS_INPUT_BUDGET);
    const prompt = [metaBlock(meta), outline ? `【章节大纲】\n${outline}` : '', '', '【转写稿（带时间戳）】', full, '', '请输出 flashcards JSON 数组。'].join('\n');
    const text = await streamCompletion(ctx, route, { system: CARDS_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
    const list = parseCardList(text);
    if (!list) throw new StudyError('BAD_JSON', '模型返回的卡片不是合法 JSON 数组');
    return repairListTimestamps(list.slice(0, MAX_CARDS), transcript, (c: any) => `${c.q} ${c.a}`);
  }
  const chunks = chunkTranscript(transcript, { maxChars: CARDS_CHUNK_MAX_CHARS });
  if (chunks.length <= 1) {
    const full = transcriptForPrompt(transcript, CARDS_INPUT_BUDGET);
    const prompt = [metaBlock(meta), outline ? `【章节大纲】\n${outline}` : '', '', '【转写稿（带时间戳）】', full, '', '请输出 flashcards JSON 数组。'].join('\n');
    const text = await streamCompletion(ctx, route, { system: CARDS_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
    const list = parseCardList(text);
    if (!list) throw new StudyError('BAD_JSON', '模型返回的卡片不是合法 JSON 数组');
    return repairListTimestamps(list.slice(0, MAX_CARDS), transcript, (c: any) => `${c.q} ${c.a}`);
  }
  const total = chunks.length;
  emitLog(`转写稿较长，分 ${total} 块提取闪卡（每块 ≤ ${CARDS_CHUNK_MAX_CHARS} 字符）`);
  const { values } = await runChunkMap({
    ctx,
    route,
    meta,
    transcript,
    chunks,
    kind: 'cards',
    promptVersion: CARDS_CHUNK_PROMPT_VERSION,
    chunkChars: CARDS_CHUNK_MAX_CHARS,
    // chunk prompts embed metaBlock(meta): include a meta digest so title/author/desc edits invalidate cached chunks.
    signatureExtra: metaBlock(meta),
    writeSignatureAlias: true,
    force,
    system: CARDS_CHUNK_SYSTEM,
    maxTokens: 4096,
    promptForChunk: (chunk: any, all: any) => chunkPrompt(meta, chunk, all, transcript?.segments?.length || 0),
    parse: parseChunkCards,
    label: '分块闪卡',
    sessionId,
    signal,
    log,
    onProgress,
  });
  throwIfAborted(signal);
  const parts = chunks.map((c: any) => values.get(chunkKey(c)) || []);
  emitLog(`合并 ${total} 块闪卡...`);
  const merged = mergeChunkCards(parts).slice(0, MAX_CARDS);
  return repairListTimestamps(merged, transcript, (c: any) => `${c.q} ${c.a}`);
}
