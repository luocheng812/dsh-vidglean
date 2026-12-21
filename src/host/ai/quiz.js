/** AI quiz task. */
import { streamCompletion } from './llm.js';
import { metaBlock, transcriptForPrompt, QUIZ_SYSTEM } from './prompts.js';
import { parseJsonLoose } from './json.js';
import { repairListTimestamps } from './timestamps.js';
import { StudyError } from '../shared/errors.js';

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.js').TaskOpts} [opts] */
export async function buildQuiz(ctx, route, { meta, notes, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 36000);
  const noteText = notes ? JSON.stringify(notes).slice(0, 16000) : '';
  const prompt = [metaBlock(meta), noteText ? '【学习笔记】\n' + noteText : '', '', '【转写稿节选】', full, '', '请输出 quiz JSON 数组。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: QUIZ_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
  const parsed = parseJsonLoose(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.quiz) ? parsed.quiz : null;
  if (!list) throw new StudyError('BAD_JSON', '模型返回的试题不是合法 JSON 数组');
  const quiz = list
    .map((q) => ({
      q: String(q.q ?? '').trim(),
      type: q.type === 'choice' ? 'choice' : 'short',
      options: Array.isArray(q.options) ? q.options.map(String) : [],
      answer: String(q.answer ?? '').trim(),
      explain: String(q.explain ?? '').trim(),
      t: Number(q.t ?? 0) || 0,
    }))
    .filter((q) => q.q && q.answer);
  return repairListTimestamps(quiz, transcript, (q) => q.q + ' ' + (q.explain || ''));
}
