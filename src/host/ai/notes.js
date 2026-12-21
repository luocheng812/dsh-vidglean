/** AI knowledge-notes task: ask for JSON notes, parse tolerantly, normalize, repair timestamps. */
import { streamCompletion } from './llm.js';
import { metaBlock, transcriptForPrompt, NOTES_SYSTEM } from './prompts.js';
import { parseJsonLoose, normalizeNotes } from './json.js';
import { repairNotesTimestamps } from './timestamps.js';
import { StudyError } from '../shared/errors.js';

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.js').TaskOpts} [opts] */
export async function buildNotes(ctx, route, { meta, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 52000);
  const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出学习笔记 JSON。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: NOTES_SYSTEM, prompt, maxTokens: 6144, signal, sessionId });
  const parsed = parseJsonLoose(text);
  const notes = normalizeNotes(parsed);
  if (!notes) throw new StudyError('BAD_JSON', '模型返回的笔记不是合法 JSON：' + text.slice(0, 200));
  repairNotesTimestamps(notes, transcript);
  return notes;
}
