/** AI summary task: one-shot for normal videos, map-reduce with a cached chunk cache for long transcripts. */
import { streamCompletion } from './llm.ts';
import { metaBlock, transcriptForPrompt, SUMMARY_SYSTEM, SUMMARY_CHUNK_SYSTEM, SUMMARY_REDUCE_SYSTEM } from './prompts.ts';
import { CHUNK_MAX_CHARS, SUMMARY_INPUT_BUDGET, chunkKey, chunkTranscript, promptVersion, transcriptNeedsChunking, chunkCachePath, runChunkMap } from './chunks.ts';
import { clock } from '../shared/clock.ts';
import { throwIfAborted } from '../shared/abort.ts';
import type { LlmRoute, TaskContext, TaskOpts, Transcript, VideoMeta } from '../shared/types.ts';
import type { TranscriptChunk } from './chunks.ts';

export { PROMPT_VERSION, promptVersion } from './chunks.ts';

/** File holding one video's cached chunk summaries: <DATA_ROOT>/cache/<id>/chunk-summaries.json. */
export function chunkSummariesPath(id: string | number | null | undefined): string {
  return chunkCachePath(id, 'summary');
}

/** Prompt for one chunk: same video metadata + this chunk's timestamped transcript. */
function chunkPrompt(meta: VideoMeta | null | undefined, chunk: TranscriptChunk, total: number, segmentCount: number): string {
  return [
    metaBlock(meta),
    '',
    `【分块信息】第 ${chunk.index + 1} / ${total} 块，覆盖时间 [${clock(chunk.start)}]–[${clock(chunk.end)}]（本块 ${chunk.segments} 段 / 原转写稿共 ${segmentCount} 段）`,
    '',
    '【本块转写稿（带时间戳）】',
    chunk.text,
    '',
    '请输出本块的压缩摘要（要点列表，每条带 [mm:ss]）。',
  ].join('\n');
}

/** Reduce prompt: video header/footer metadata + all chunk digests, asking for the same 7 sections. */
function reducePrompt(meta: VideoMeta | null | undefined, chunks: readonly TranscriptChunk[], summaries: Map<string, string>, transcript: Transcript | null | undefined): string {
  const segs = transcript?.segments || [];
  const firstStart = Number(segs[0]?.start) || 0;
  const last = segs[segs.length - 1];
  const lastEnd = Math.max(Number(last?.start) || 0, Number(last?.end) || 0);
  const parts = chunks.map((c) => `### 第 ${c.index + 1} / ${chunks.length} 块（${clock(c.start)}–${clock(c.end)}）\n${(summaries.get(chunkKey(c)) || '').trim()}`);
  return [
    metaBlock(meta),
    '',
    `【转写稿概况】共 ${segs.length} 段，时间范围 [${clock(firstStart)}]–[${clock(lastEnd)}]。转写稿较长，已按时间顺序分成 ${chunks.length} 块分别摘要，以下为全部分块摘要。`,
    '',
    '【分块摘要】',
    ...parts,
    '',
    '请基于以上分块摘要，输出整期视频的结构化总结（仍按七个小节，引用时间戳只能来自上述分块摘要）。',
  ].join('\n');
}

export async function summarize(
  ctx: TaskContext | null | undefined,
  route: LlmRoute | null | undefined,
  { meta, transcript, signal, sessionId, log, onProgress, force = false }: TaskOpts = {}
): Promise<string> {
  throwIfAborted(signal);
  const emitLog: (m: string) => void = typeof log === 'function' ? log : () => {};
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
  const total = chunks.length;
  emitLog(`转写稿较长，分 ${total} 块总结（每块 ≤ ${CHUNK_MAX_CHARS} 字符）`);
  const { values: summaries } = await runChunkMap<string>({
    ctx,
    route,
    meta,
    transcript,
    chunks,
    kind: 'summary',
    promptVersion,
    chunkChars: CHUNK_MAX_CHARS,
    system: SUMMARY_CHUNK_SYSTEM,
    maxTokens: 1600,
    cacheField: 'summary',
    force,
    // chunkPrompt embeds metaBlock(meta): a title/author/desc change must invalidate cached chunks.
    signatureExtra: metaBlock(meta),
    promptForChunk: (chunk, all) => chunkPrompt(meta, chunk, all, transcript?.segments?.length || 0),
    parse: (raw) => raw,
    label: '分块摘要',
    cacheId: id,
    sessionId,
    signal,
    log,
    onProgress,
  });
  throwIfAborted(signal);
  emitLog(`合并 ${total} 块摘要生成最终总结...`);
  const prompt = reducePrompt(meta, chunks, summaries, transcript);
  return streamCompletion(ctx, route, { system: SUMMARY_REDUCE_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
}
