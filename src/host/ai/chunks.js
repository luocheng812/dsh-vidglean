/** Long-transcript helpers: char-budget chunking, transcript signatures, and cache-key constants. */
import { createHash } from 'node:crypto';
import { clock } from '../shared/clock.js';

/** Character budget of the single-shot summary prompt (same as the historical 52000). */
export const SUMMARY_INPUT_BUDGET = 52000;
/** Max characters of formatted (timestamped) transcript lines per chunk. */
export const CHUNK_MAX_CHARS = 40000;
/** Bump whenever chunk/reduce prompts or the chunking algorithm change; part of the chunk cache key. */
export const PROMPT_VERSION = 'summary-chunk-v1';
/** Lower-case alias kept for callers/tests that refer to the cache-key prompt version. */
export const promptVersion = PROMPT_VERSION;

/** @typedef {{ index: number, start: number, end: number, chars: number, text: string, segments: number }} TranscriptChunk */

/**
 * True when transcriptForPrompt() would silently drop middle segments at this budget.
 * Mirrors its head-budget loop exactly (same budget split and formatted line) rather than sniffing
 * its omission marker, which a transcript could theoretically contain.
 * @param {{ segments?: Array<{ start?: number, end?: number, text?: string }> } | null | undefined} transcript
 * @param {number} [maxChars]
 */
export function transcriptNeedsChunking(transcript, maxChars = SUMMARY_INPUT_BUDGET) {
  const segs = transcript?.segments || [];
  const headBudget = maxChars - Math.floor(maxChars * 0.12);
  let used = 0;
  let len = 0;
  for (const s of segs) {
    const line = '[' + clock(s?.start) + '] ' + String(s?.text || '').trim();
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
export function chunkTranscript(transcript, { maxChars = CHUNK_MAX_CHARS } = {}) {
  const limit = Math.max(16, Math.trunc(Number(maxChars)) || CHUNK_MAX_CHARS);
  /** @type {TranscriptChunk[]} */
  const chunks = [];
  /** @type {string[]} */
  let lines = [];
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
  const add = (line, s, e) => {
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
    const prefix = '[' + clock(s) + '] ';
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
export function transcriptSignature(transcript) {
  const segs = transcript?.segments || [];
  const payload = segs.map((s) => [Number(s?.start) || 0, Number.isFinite(Number(s?.end)) ? Number(s?.end) : Number(s?.start) || 0, String(s?.text ?? '')]);
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** Short hash of one chunk's formatted text, stored next to its cached summary. */
export function chunkHash(text) {
  return createHash('sha256')
    .update(String(text ?? ''))
    .digest('hex')
    .slice(0, 24);
}
