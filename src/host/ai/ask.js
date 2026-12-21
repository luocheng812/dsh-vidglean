/** RAG follow-up: keyword-rank transcript segments and answer with citations. */
import { streamCompletion } from './llm.js';
import { metaBlock, ASK_SYSTEM } from './prompts.js';
import { clock } from '../shared/clock.js';

function tokenize(s) {
  const text = String(s ?? '').toLowerCase();
  const out = [];
  for (const m of text.matchAll(/[a-z0-9_]{2,}|[\u4e00-\u9fff]{1,2}/g)) out.push(m[0]);
  return out;
}

export function rankSegments(segments, question, limit = 8) {
  const qt = tokenize(question);
  if (!qt.length) return (segments || []).slice(0, limit).map((s) => ({ ...s, score: 0 }));
  const scored = (segments || []).map((s, i) => {
    const text = String(s.text || '').toLowerCase();
    let score = 0;
    for (const t of qt) {
      if (text.includes(t)) score += t.length >= 2 ? 2 : 1;
    }
    const numq = question.match(/\d+(?:\.\d+)?/);
    if (numq && text.includes(numq[0])) score += 3;
    return { ...s, i, score };
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const top = scored.filter((s) => s.score > 0).slice(0, limit);
  const chosen = top.length ? top : scored.slice(0, limit);
  chosen.sort((a, b) => a.i - b.i);
  return chosen;
}

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.js').TaskOpts & { question?: string, plan?: string }} [opts] */
export async function answerQuestion(ctx, route, { meta, transcript, notes, question, signal, sessionId } = {}) {
  const ranked = rankSegments(transcript?.segments || [], question, 10);
  const context = ranked.map((s) => '[' + clock(s.start) + '] ' + s.text).join('\n');
  const noteText = notes ? '\n【视频学习笔记（摘要）】\n' + notes.overview + '\n' + (notes.takeaways || []).join('\n') : '';
  const prompt = [metaBlock(meta), noteText, '', '【相关转写稿片段】', context || '（没有可用的转写稿）', '', '【用户问题】' + question, '', '请回答。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: ASK_SYSTEM, prompt, maxTokens: 2048, signal, sessionId });
  return { text, citations: ranked.map((s) => ({ t: s.start, end: s.end, text: String(s.text).slice(0, 120) })) };
}
