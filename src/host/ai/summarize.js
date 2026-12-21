/** AI summary task: one-shot for normal videos, map-reduce with a cached chunk cache for long transcripts. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { streamCompletion } from './llm.js';
import { metaBlock, transcriptForPrompt, SUMMARY_SYSTEM, SUMMARY_CHUNK_SYSTEM, SUMMARY_REDUCE_SYSTEM } from './prompts.js';
import { CHUNK_MAX_CHARS, SUMMARY_INPUT_BUDGET, chunkHash, chunkTranscript, promptVersion, transcriptNeedsChunking, transcriptSignature } from './chunks.js';
import { clock } from '../shared/clock.js';
import { throwIfAborted } from '../shared/abort.js';
import * as store from '../library/store.js';

export { PROMPT_VERSION, promptVersion } from './chunks.js';

/** File holding one video's cached chunk summaries: <DATA_ROOT>/cache/<id>/chunk-summaries.json. */
export function chunkSummariesPath(id) {
  return join(store.DATA_ROOT, 'cache', store.safeId(id), 'chunk-summaries.json');
}

/**
 * Read the chunk-summary cache; anything unreadable/corrupt/wrong-shaped is treated as a miss.
 * @param {string} file
 * @param {string} signature
 * @param {number} chunkChars
 * @returns {Promise<Map<string, string>>}
 */
async function readChunkCache(file, signature, chunkChars) {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return new Map();
    // 缓存 key：transcript 签名 + promptVersion（+ 分块上限，改上限也会让块边界变化）。
    if (raw.signature !== signature || raw.promptVersion !== promptVersion || raw.chunkChars !== chunkChars) return new Map();
    const map = new Map();
    if (Array.isArray(raw.chunks)) {
      for (const c of raw.chunks) {
        if (c && typeof c.hash === 'string' && typeof c.summary === 'string' && c.summary.trim()) map.set(c.hash, c.summary);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

/** Best-effort atomic write of the chunk-summary cache; failures never fail the summary itself. */
async function writeChunkCache(file, { signature, chunkChars, chunks, summaries }) {
  try {
    const payload = {
      schema: 'dsh-vidglean/chunk-summaries@1',
      promptVersion,
      signature,
      chunkChars,
      chunks: chunks.map((c) => ({ hash: chunkHash(c.text), start: c.start, end: c.end, chars: c.chars, summary: summaries.get(chunkHash(c.text)) || '' })),
    };
    await store.atomicWrite(file, JSON.stringify(payload, null, 2));
  } catch {}
}

/** Prompt for one chunk: same video metadata + this chunk's timestamped transcript. */
function chunkPrompt(meta, chunk, total, segmentCount) {
  return [
    metaBlock(meta),
    '',
    '【分块信息】第 ' +
      (chunk.index + 1) +
      ' / ' +
      total +
      ' 块，覆盖时间 [' +
      clock(chunk.start) +
      ']–[' +
      clock(chunk.end) +
      ']（本块 ' +
      chunk.segments +
      ' 段 / 原转写稿共 ' +
      segmentCount +
      ' 段）',
    '',
    '【本块转写稿（带时间戳）】',
    chunk.text,
    '',
    '请输出本块的压缩摘要（要点列表，每条带 [mm:ss]）。',
  ].join('\n');
}

/** Reduce prompt: video header/footer metadata + all chunk digests, asking for the same 7 sections. */
function reducePrompt(meta, chunks, summaries, transcript) {
  const segs = transcript?.segments || [];
  const firstStart = Number(segs[0]?.start) || 0;
  const last = segs[segs.length - 1];
  const lastEnd = Math.max(Number(last?.start) || 0, Number(last?.end) || 0);
  const parts = chunks.map(
    (c) => '### 第 ' + (c.index + 1) + ' / ' + chunks.length + ' 块（' + clock(c.start) + '–' + clock(c.end) + '）\n' + (summaries.get(chunkHash(c.text)) || '').trim()
  );
  return [
    metaBlock(meta),
    '',
    '【转写稿概况】共 ' +
      segs.length +
      ' 段，时间范围 [' +
      clock(firstStart) +
      ']–[' +
      clock(lastEnd) +
      ']。转写稿较长，已按时间顺序分成 ' +
      chunks.length +
      ' 块分别摘要，以下为全部分块摘要。',
    '',
    '【分块摘要】',
    ...parts,
    '',
    '请基于以上分块摘要，输出整期视频的结构化总结（仍按七个小节，引用时间戳只能来自上述分块摘要）。',
  ].join('\n');
}

/**
 * @param {any} ctx
 * @param {{ provider: string, model: string } | null} route
 * @param {import('../shared/types.js').TaskOpts & { log?: (m: string) => void, onProgress?: (p: { chunk: number, total: number }) => void }} [opts]
 */
export async function summarize(ctx, route, { meta, transcript, signal, sessionId, log, onProgress } = {}) {
  throwIfAborted(signal);
  const emitLog = typeof log === 'function' ? log : () => {};
  // 不超预算：保持历史路径——把完整转写稿（transcriptForPrompt 预算内）一次送入 LLM。
  if (!transcriptNeedsChunking(transcript, SUMMARY_INPUT_BUDGET)) {
    const full = transcriptForPrompt(transcript, SUMMARY_INPUT_BUDGET);
    const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出结构化总结。'].join('\n');
    return streamCompletion(ctx, route, { system: SUMMARY_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
  }
  const chunks = chunkTranscript(transcript, { maxChars: CHUNK_MAX_CHARS });
  if (chunks.length <= 1) {
    // 极端边界：切不动（理论上不会发生）时回退到原路径。
    const full = transcriptForPrompt(transcript, SUMMARY_INPUT_BUDGET);
    const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出结构化总结。'].join('\n');
    return streamCompletion(ctx, route, { system: SUMMARY_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
  }
  const id = meta?.id || sessionId || 'unknown';
  const file = chunkSummariesPath(id);
  const signature = transcriptSignature(transcript);
  const cached = await readChunkCache(file, signature, CHUNK_MAX_CHARS);
  /** @type {Map<string, string>} */
  const summaries = new Map();
  const total = chunks.length;
  emitLog('转写稿较长，分 ' + total + ' 块总结（每块 ≤ ' + CHUNK_MAX_CHARS + ' 字符）');
  for (const chunk of chunks) {
    throwIfAborted(signal);
    const hash = chunkHash(chunk.text);
    let summary = cached.get(hash);
    if (summary) {
      emitLog('分块摘要 ' + (chunk.index + 1) + '/' + total + ' 复用缓存');
    } else {
      emitLog('分块摘要 ' + (chunk.index + 1) + '/' + total + ' 生成中...');
      summary = await streamCompletion(ctx, route, {
        system: SUMMARY_CHUNK_SYSTEM,
        prompt: chunkPrompt(meta, chunk, total, transcript?.segments?.length || 0),
        maxTokens: 1600,
        signal,
        sessionId,
      });
      throwIfAborted(signal);
    }
    summaries.set(hash, summary);
    // 每完成一块就落盘：后续块失败/取消时，已完成的块下次可直接复用。
    await writeChunkCache(file, { signature, chunkChars: CHUNK_MAX_CHARS, chunks: chunks.slice(0, chunk.index + 1), summaries });
    throwIfAborted(signal);
    onProgress?.({ chunk: chunk.index + 1, total });
  }
  throwIfAborted(signal);
  emitLog('合并 ' + total + ' 块摘要生成最终总结...');
  const prompt = reducePrompt(meta, chunks, summaries, transcript);
  return streamCompletion(ctx, route, { system: SUMMARY_REDUCE_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
}
