/** AI summary task. */
import { streamCompletion } from './llm.js';
import { metaBlock, transcriptForPrompt, SUMMARY_SYSTEM } from './prompts.js';

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.js').TaskOpts} [opts] */
export async function summarize(ctx, route, { meta, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 52000);
  const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出结构化总结。'].join('\n');
  return streamCompletion(ctx, route, { system: SUMMARY_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
}
