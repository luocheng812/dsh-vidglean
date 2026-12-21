/** AI flashcard task. */
import { streamCompletion } from './llm.js';
import { metaBlock, transcriptForPrompt, CARDS_SYSTEM } from './prompts.js';
import { parseJsonLoose } from './json.js';
import { repairListTimestamps } from './timestamps.js';
import { StudyError } from '../shared/errors.js';
import { clock } from '../shared/clock.js';

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.js').TaskOpts} [opts] */
export async function buildCards(ctx, route, { meta, notes, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 42000);
  const outline = notes?.chapters?.map((c) => '- [' + clock(c.start) + '] ' + c.title).join('\n') || '';
  const prompt = [metaBlock(meta), outline ? '【章节大纲】\n' + outline : '', '', '【转写稿（带时间戳）】', full, '', '请输出 flashcards JSON 数组。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: CARDS_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
  const parsed = parseJsonLoose(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cards) ? parsed.cards : null;
  if (!list) throw new StudyError('BAD_JSON', '模型返回的卡片不是合法 JSON 数组');
  const cards = list
    .map((c) => ({ q: String(c.q ?? '').trim(), a: String(c.a ?? '').trim(), t: Number(c.t ?? c.time ?? 0) || 0, tag: String(c.tag ?? '').trim() }))
    .filter((c) => c.q && c.a)
    .slice(0, 40);
  return repairListTimestamps(cards, transcript, (c) => c.q + ' ' + c.a);
}
