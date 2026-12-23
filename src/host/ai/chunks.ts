/** Long-transcript helpers: char-budget chunking, transcript signatures, cache keys, and chunk-cache I/O. */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { clock } from '../shared/clock.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { StudyError } from '../shared/errors.ts';
import * as store from '../library/store.ts';
import { streamCompletion } from './llm.ts';

/** Character budget of the single-shot summary prompt (same as the historical 52000). */
export const SUMMARY_INPUT_BUDGET = 52000;
/** Max characters of formatted (timestamped) transcript lines per chunk. */
export const CHUNK_MAX_CHARS = 40000;
/** Bump whenever chunk/reduce prompts or the chunking algorithm change; part of the chunk cache key. */
export const PROMPT_VERSION = 'summary-chunk-v1';
/** Lower-case alias kept for callers/tests that refer to the cache-key prompt version. */
export const promptVersion = PROMPT_VERSION;

/** Single-shot input budgets for notes/cards/quiz (unchanged from 0.2.0; above these we chunk). */
export const NOTES_INPUT_BUDGET = 52000;
export const CARDS_INPUT_BUDGET = 42000;
export const QUIZ_INPUT_BUDGET = 36000;
/**
 * Per-task map chunk limits. Each is <= that task's 88% head budget (the part transcriptForPrompt
 * keeps before the tail), so a transcript that `transcriptNeedsChunking()` flags really splits.
 */
export const NOTES_CHUNK_MAX_CHARS = 40000;
export const CARDS_CHUNK_MAX_CHARS = 36000;
export const QUIZ_CHUNK_MAX_CHARS = 30000;
/** Bump a task's version whenever its map prompt or merge rules change; it is part of that cache key. */
export const NOTES_CHUNK_PROMPT_VERSION = 'notes-chunk-v1';
export const CARDS_CHUNK_PROMPT_VERSION = 'cards-chunk-v1';
export const QUIZ_CHUNK_PROMPT_VERSION = 'quiz-chunk-v1';
/** Char budget of the merged notes draft fed to the final NOTES_SYSTEM reduce call. */
export const NOTES_REDUCE_INPUT_BUDGET = 52000;
/** On-disk schema identifiers for the per-task chunk caches. */
export const CHUNK_CACHE_SCHEMAS = {
  summary: 'dsh-vidglean/chunk-summaries@1',
  notes: 'dsh-vidglean/notes-chunks@1',
  cards: 'dsh-vidglean/cards-chunks@1',
  quiz: 'dsh-vidglean/quiz-chunks@1',
};

export type TranscriptChunk = { index: number; start: number; end: number; chars: number; text: string; segments: number };

/**
 * True when transcriptForPrompt() would silently drop middle segments at this budget.
 * Mirrors its head-budget loop exactly (same budget split and formatted line) rather than sniffing
 * its omission marker, which a transcript could theoretically contain.
 * @param {{ segments?: Array<{ start?: number, end?: number, text?: string }> } | null | undefined} transcript
 * @param {number} [maxChars]
 */
export function transcriptNeedsChunking(transcript: any, maxChars: any = SUMMARY_INPUT_BUDGET) {
  const segs = transcript?.segments || [];
  const headBudget = maxChars - Math.floor(maxChars * 0.12);
  let used = 0;
  let len = 0;
  for (const s of segs) {
    const line = `[${clock(s?.start)}] ${String(s?.text || '').trim()}`;
    if (len + line.length + 1 > headBudget) break;
    len += line.length + 1;
    used++;
  }
  return used < segs.length;
}

/**
 * Split transcript segments into chronological chunks whose formatted text is ≤ maxChars.
 * Each line keeps its [mm:ss] timestamp and each chunk records its start/end time range.
 * A single over-long segment is split into repeated time ranges rather than overflowing a chunk.
 * @param {{ segments?: Array<{ start?: number, end?: number, text?: string }> } | null | undefined} transcript
 * @param {{ maxChars?: number }} [opts]
 * @returns {TranscriptChunk[]}
 */
export function chunkTranscript(transcript: any, { maxChars = CHUNK_MAX_CHARS }: any = {}) {
  const limit = Math.max(16, Math.trunc(Number(maxChars)) || CHUNK_MAX_CHARS);
  const chunks: TranscriptChunk[] = [];
  let lines: string[] = [];
  let chars = 0;
  let start = 0;
  let end = 0;
  let count = 0;
  const flush = () => {
    if (!lines.length) return;
    chunks.push({ index: chunks.length, start, end, chars, text: lines.join('\n'), segments: count });
    lines = [];
    chars = 0;
    count = 0;
  };
  /** @param {string} line @param {number} s @param {number} e */
  const add = (line: any, s: any, e: any) => {
    if (lines.length && chars + 1 + line.length > limit) flush();
    if (!lines.length) {
      start = s;
      end = e;
      chars = line.length;
      count = 0;
    } else {
      chars += 1 + line.length;
      end = e;
    }
    lines.push(line);
    count += 1;
  };
  for (const seg of transcript?.segments || []) {
    const s = Number(seg?.start) || 0;
    const rawEnd = Number(seg?.end);
    const e = Number.isFinite(rawEnd) && rawEnd >= s ? rawEnd : s;
    let body = String(seg?.text ?? '').trim();
    if (!body) continue;
    const prefix = `[${clock(s)}] `;
    // 单段文本超过块上限时按字符切开，沿用原时间段（同一时间戳可出现多行）。
    const room = Math.max(1, limit - prefix.length);
    while (body.length > room) {
      add(prefix + body.slice(0, room), s, e);
      body = body.slice(room);
    }
    add(prefix + body, s, e);
  }
  flush();
  return chunks;
}

/** Stable content signature of a transcript's segments (time + text). */
export function transcriptSignature(transcript: any) {
  const segs = transcript?.segments || [];
  const payload = segs.map((s: any) => [Number(s?.start) || 0, Number.isFinite(Number(s?.end)) ? Number(s?.end) : Number(s?.start) || 0, String(s?.text ?? '')]);
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** Short hash of one chunk's formatted text, stored next to its cached summary. */
export function chunkHash(text: any) {
  return createHash('sha256')
    .update(String(text ?? ''))
    .digest('hex')
    .slice(0, 24);
}

/**
 * Stable per-chunk identity used for map/cache lookups: position + content hash.
 * Position is part of the key because an over-long single segment is split into several
 * chunks whose fixed-size prefixes can be byte-identical (same hash); keying by hash alone
 * made the second chunk reuse the first chunk's value and silently drop its content.
 * @param {{ index?: number, text?: string }} chunk
 */
export function chunkKey(chunk: any) {
  return `${String(chunk?.index ?? 0)}:${chunkHash(chunk?.text)}`;
}

/** Normalise text for cross-chunk de-duplication (case/punctuation/whitespace-insensitive). */
export function dedupeKey(text: any) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\s\u3000，。,.!?！？、；;：:()（）[\]「」『』"'“”‘’—\-_/\\]/g, '');
}

/**
 * Keep the first item for each non-empty key (then drop key-less items). Pure, order-preserving.
 * @template T
 * @param {T[]} list
 * @param {(item: T) => string} keyFn
 * @returns {T[]}
 */
export function dedupeBy(list: any, keyFn: any) {
  const seen = new Set();
  /** @type {T[]} */
  const out: any[] = [];
  for (const item of list || []) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Down-sample to at most `max` items with evenly spaced indices (always keeps first and last),
 * so a capped merged list still covers the whole video instead of only its beginning.
 * @template T
 * @param {T[]} list
 * @param {number} max
 * @returns {T[]}
 */
export function capEvenly(list: any, max: any) {
  const items = list || [];
  if (!Number.isFinite(max) || max <= 0) return [];
  if (items.length <= max) return items.slice();
  if (max === 1) return [items[0]];
  const out: any[] = [];
  let last = -1;
  for (let i = 0; i < max; i++) {
    const idx = Math.round((i * (items.length - 1)) / (max - 1));
    if (idx === last) continue;
    last = idx;
    out.push(items[idx]);
  }
  return out;
}

/* --------------------------- chunk-result caches --------------------------- */

/** Per-task cache file names under <DATA_ROOT>/cache/<id>/. */
export const CHUNK_CACHE_FILES = {
  summary: 'chunk-summaries.json',
  notes: 'notes-chunks.json',
  cards: 'cards-chunks.json',
  quiz: 'quiz-chunks.json',
};

/**
 * Path of a task's per-chunk cache file: <DATA_ROOT>/cache/<safeId(id)>/<file>.
 * @param {string} id
 * @param {'summary'|'notes'|'cards'|'quiz'} [kind]
 */
export function chunkCachePath(id: any, kind: any = 'summary') {
  const file = (CHUNK_CACHE_FILES as Record<string, string>)[kind] || CHUNK_CACHE_FILES.summary;
  return join(store.DATA_ROOT, 'cache', store.safeId(id), file);
}

/**
 * Read a per-chunk cache as raw strings keyed by chunk hash.
 * Anything unreadable, corrupt, wrong-schema or keyed to another transcript / prompt version / chunk size is a miss.
 * @param {string} file
 * @param {{ schema: string, promptVersion: string, signature: string, chunkChars: number, field?: string }} key
 * @returns {Promise<Map<string, string>>}
 */
export async function readChunkCache(file: any, { schema, promptVersion: pv, signature, chunkChars, field = 'value' }: any) {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return new Map();
    if (raw.schema !== schema) return new Map();
    const storedSignature = raw.signature ?? raw.transcriptSignature;
    // 缓存 key：transcript 签名 + promptVersion + schema（+ 分块上限，改上限也会让块边界变化）。
    if (storedSignature !== signature || raw.promptVersion !== pv || raw.chunkChars !== chunkChars) return new Map();
    const map = new Map();
    if (Array.isArray(raw.chunks)) {
      for (const c of raw.chunks) {
        const value = c && c[field];
        if (c && typeof value === 'string' && value.trim()) {
          // 0.4.1+ stores `key` (index:hash); older caches only have `hash` and get one rebuild.
          const key = typeof c.key === 'string' ? c.key : typeof c.hash === 'string' ? c.hash : '';
          if (key) map.set(key, value);
        }
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

/**
 * Best-effort atomic write of a per-chunk cache; failures never fail the task itself.
 * @param {string} file
 * @param {object} opts
 * @param {string} opts.schema
 * @param {string} opts.promptVersion
 * @param {string} opts.signature
 * @param {number} opts.chunkChars
 * @param {string} [opts.field]
 * @param {TranscriptChunk[]} opts.chunks
 * @param {Map<string, string>} opts.values raw model answers keyed by chunk hash
 * @param {boolean} [opts.transcriptSignatureAlias] also write `transcriptSignature` (new task caches do)
 */
export async function writeChunkCache(file: any, { schema, promptVersion: pv, signature, chunkChars, field = 'value', chunks, values, transcriptSignatureAlias = false }: any) {
  try {
    const payload = {
      schema,
      promptVersion: pv,
      signature,
      ...(transcriptSignatureAlias ? { transcriptSignature: signature } : {}),
      chunkChars,
      chunks: chunks.map((c: any) => ({
        hash: chunkHash(c.text),
        index: c.index ?? 0,
        key: chunkKey(c),
        start: c.start,
        end: c.end,
        chars: c.chars,
        [field]: values.get(chunkKey(c)) || '',
      })),
    };
    await store.atomicWrite(file, JSON.stringify(payload, null, 2));
  } catch {}
}

/**
 * Map phase shared by the long-video tasks: one LLM call per transcript chunk, parsed with
 * `parse(raw, chunk)`, cached atomically after every completed chunk (so an abort/failure keeps
 * the finished chunks for the next run), and skipped on a later run when the cache still matches.
 *
 * @param {object} opts
 * @param {any} opts.ctx
 * @param {{ provider: string, model: string } | null} opts.route
 * @param {any} opts.meta
 * @param {any} opts.transcript
 * @param {TranscriptChunk[]} opts.chunks
 * @param {'summary'|'notes'|'cards'|'quiz'} opts.kind
 * @param {string} opts.promptVersion
 * @param {number} opts.chunkChars
 * @param {string} opts.system
 * @param {number} opts.maxTokens
 * @param {string} [opts.cacheField] payload key in cache chunks (default 'value'; summary keeps 'summary')
 * @param {boolean} [opts.writeSignatureAlias] also persist `transcriptSignature` next to `signature`
 * @param {string} [opts.signatureExtra] extra input that affects the map output (e.g. quiz notes digest); folded into the cache signature
 * @param {boolean} [opts.force] ignore the on-disk chunk cache and regenerate every chunk
 * @param {(chunk: TranscriptChunk, total: number) => string} opts.promptForChunk
 * @param {(raw: string, chunk: TranscriptChunk) => any | null} opts.parse returns null when the raw answer is unusable
 * @param {string} [opts.label] human-readable artifact name used in logs/errors (e.g. 分块笔记)
 * @param {string} [opts.cacheId] cache namespace; defaults to meta.id || sessionId || 'unknown'
 * @param {string} [opts.sessionId]
 * @param {AbortSignal} [opts.signal]
 * @param {(m: string) => void} [opts.log]
 * @param {(p: { chunk: number, total: number }) => void} [opts.onProgress]
 * @returns {Promise<{ chunks: TranscriptChunk[], values: Map<string, any>, cacheFile: string }>}
 */
export async function runChunkMap({
  ctx,
  route,
  meta,
  transcript,
  chunks,
  kind,
  promptVersion: pv,
  chunkChars,
  system,
  maxTokens,
  cacheField = 'value',
  writeSignatureAlias = false,
  signatureExtra = '',
  force = false,
  promptForChunk,
  parse,
  label = kind,
  cacheId,
  sessionId,
  signal,
  log,
  onProgress,
}: any) {
  throwIfAborted(signal);
  const emitLog = typeof log === 'function' ? log : () => {};
  const schema = (CHUNK_CACHE_SCHEMAS as Record<string, string>)[kind];
  if (!schema) throw new Error(`未知的分块缓存类型：${kind}`);
  const id = cacheId || meta?.id || sessionId || 'unknown';
  const cacheFile = chunkCachePath(id, kind);
  const signature = transcriptSignature(transcript) + (signatureExtra ? `+${chunkHash(signatureExtra)}` : '');
  const cached = force ? new Map() : await readChunkCache(cacheFile, { schema, promptVersion: pv, signature, chunkChars, field: cacheField });
  /** @type {Map<string, any>} */
  const values = new Map();
  /** @type {Map<string, string>} */
  const rawTexts = new Map();
  // 先验证可复用的缓存：解析不了的条目当 miss，下次重新生成并覆盖。
  for (const chunk of chunks) {
    const hash = chunkKey(chunk);
    if (values.has(hash)) continue;
    const raw = cached.get(hash);
    if (raw == null) continue;
    let parsedValue = null;
    try {
      parsedValue = parse(raw, chunk);
    } catch {
      parsedValue = null;
    }
    if (parsedValue != null) {
      values.set(hash, parsedValue);
      rawTexts.set(hash, raw);
    }
  }
  const total = chunks.length;
  for (const chunk of chunks) {
    throwIfAborted(signal);
    const hash = chunkKey(chunk);
    if (values.has(hash)) {
      emitLog(`${label} ${chunk.index + 1}/${total} 复用缓存`);
    } else {
      emitLog(`${label} ${chunk.index + 1}/${total} 生成中...`);
      const raw = await streamCompletion(ctx, route, { system, prompt: promptForChunk(chunk, total), maxTokens, signal, sessionId });
      throwIfAborted(signal);
      const parsedValue = parse(raw, chunk);
      if (parsedValue == null) throw new StudyError('BAD_JSON', `模型返回的第 ${chunk.index + 1} 块${label}不是合法内容：${String(raw).slice(0, 200)}`);
      values.set(hash, parsedValue);
      rawTexts.set(hash, raw);
    }
    // 每完成一块就落盘：后续块失败/取消时，已完成的块下次可直接复用。
    const doneChunks = chunks.filter((c: any) => values.has(chunkKey(c)));
    /** @type {Map<string, string>} */
    const rawValues = new Map(doneChunks.map((c: any) => [chunkKey(c), rawTexts.get(chunkKey(c)) || '']));
    await writeChunkCache(cacheFile, {
      schema,
      promptVersion: pv,
      signature,
      chunkChars,
      field: cacheField,
      chunks: doneChunks,
      values: rawValues,
      transcriptSignatureAlias: writeSignatureAlias,
    });
    throwIfAborted(signal);
    onProgress?.({ chunk: chunk.index + 1, total });
  }
  return { chunks, values, cacheFile };
}
