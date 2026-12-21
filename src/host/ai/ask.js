/** RAG follow-up: BM25-lite transcript retrieval, answer with timestamp-verified citations. */
import { streamCompletion } from './llm.js';
import { metaBlock, ASK_SYSTEM } from './prompts.js';
import { clock } from '../shared/clock.js';
import { throwIfAborted } from '../shared/abort.js';
import { tokenize, tokenizeIndex } from '../shared/text.js';

const BM25_K1 = 1.2;
const BM25_B = 0.75;
/** Fallback answer when no transcript segment matches the question (no LLM call is made). */
export const NO_MATCH_ANSWER = '视频里没有明显提到相关内容。可以换个问法，或查看完整转写稿后再试。';

/** Split a question into normalised numeric values (timecodes removed so 03:15 is not read as 3 and 15). */
function numericQuery(question) {
  const stripped = String(question ?? '').replace(/\d{1,3}:\d{2}(?::\d{2})?/g, ' ');
  const nums = stripped.match(/\d+(?:\.\d+)?/g) || [];
  return [...new Set(nums)];
}

/** Parse explicit mm:ss / h:mm:ss mentions in the question into seconds. */
function timeRefs(question) {
  const out = [];
  for (const m of String(question ?? '').matchAll(/\b(?:(\d{1,3}):)?(\d{1,2}):(\d{2})\b/g)) {
    const h = Number(m[1] || 0);
    const mm = Number(m[2]);
    const ss = Number(m[3]);
    out.push(h * 3600 + mm * 60 + ss);
  }
  return [...new Set(out)];
}

/** Does `num` occur as a standalone number in `text` (e.g. 2024 does not match 12024 or 2024.5)? */
function numericHit(text, num) {
  const esc = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?<![0-9.])' + esc + '(?![0-9.])').test(text);
}
/**
 * BM25-lite ranking over transcript segments: IDF + length normalisation + numeric/time bonuses.
 * Stopwords are dropped; every query term is a CJK bigram or an English/number word. Only segments
 * with a positive score are returned (no fallback to the earliest segments); the top `limit` are
 * returned in chronological order with a `score` field.
 * @param {Array<{ start?: number, end?: number, text?: string }>} segments
 * @param {string} question
 * @param {number} [limit]
 */
export function rankSegments(segments, question, limit = 8) {
  const segs = Array.isArray(segments) ? segments : [];
  // Time references are handled by the time bonus, not as numeric tokens (so 01:30 does not require literal "01"/"30").
  const terms = [...new Set(tokenize(String(question ?? '').replace(/\b(?:(?:\d{1,3}):)?\d{1,2}:\d{2}\b/g, ' ')))];
  if (!segs.length || !terms.length || limit <= 0) return [];
  const docs = segs.map((s) => tokenizeIndex(String(s?.text ?? '').toLowerCase()));
  const n = segs.length;
  const avgdl = docs.reduce((a, d) => a + d.length, 0) / n || 1;
  const df = new Map();
  for (const d of docs) {
    for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  }
  const idfOf = (t) => {
    const f = df.get(t) || 0;
    return Math.log(1 + (n - f + 0.5) / (f + 0.5));
  };
  const qnums = numericQuery(question);
  const qt = timeRefs(question);
  const scored = [];
  for (let i = 0; i < n; i++) {
    const dl = docs[i].length || 1;
    /** @type {Map<string, number>} */
    const tf = new Map();
    for (const t of docs[i]) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const t of terms) {
      const f = tf.get(t) || 0;
      if (!f) continue;
      score += (idfOf(t) * f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + (BM25_B * dl) / avgdl));
    }
    // 数字加成：问题里的数字（年份/参数/阈值）作为独立数字出现在片段里时提权。
    const text = String(segs[i]?.text ?? '');
    for (const num of qnums) {
      if (numericHit(text, num)) score += 1.5;
    }
    // 时间加成：问题明确提到某个时间点时，覆盖该时间点的片段 +2.5；紧邻时间点的片段小幅加分。
    const start = Number(segs[i]?.start) || 0;
    const rawEnd = Number(segs[i]?.end);
    const end = Number.isFinite(rawEnd) && rawEnd >= start ? rawEnd : start;
    for (const t of qt) {
      if (t >= start && t <= end) score += 2.5;
      else if (start - t <= 15 && t < start) score += 0.8;
      else if (t - end <= 15 && t > end) score += 0.8;
    }
    if (score > 0) scored.push({ i, score });
  }
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const top = scored.slice(0, limit);
  top.sort((a, b) => a.i - b.i);
  return top.map(({ i, score }) => ({ ...segs[i], score: Math.round(score * 10000) / 10000 }));
}

/**
 * Extract [mm:ss] / [h:mm:ss] timestamps actually present in the model's answer and map each to
 * the transcript segment it points at. Deduplicated, chronological; keeps the legacy { t, end, text }
 * citation shape (UI clicks t). Timestamps that map to no segment are dropped.
 * @param {string} answer
 * @param {Array<{ start?: number, end?: number, text?: string }>} segments
 */
export function citationsFromAnswer(answer, segments) {
  const segs = Array.isArray(segments) ? segments : [];
  if (!segs.length) return [];
  const seen = new Set();
  const out = [];
  for (const m of String(answer ?? '').matchAll(/\[(?:(\d{1,3}):)?(\d{1,2}):(\d{2})\]/g)) {
    const t = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    let idx = -1;
    for (let i = 0; i < segs.length; i++) {
      const s = Number(segs[i]?.start) || 0;
      const rawEnd = Number(segs[i]?.end);
      const e = Number.isFinite(rawEnd) && rawEnd >= s ? rawEnd : s;
      if (t >= s && t <= e) {
        idx = i;
        break;
      }
    }
    if (idx < 0) {
      // 时间戳落在段间隙或略超出时长：挂到时间上最近的前一段（没有则第一段）。
      let best = 0;
      for (let i = 0; i < segs.length; i++) {
        if ((Number(segs[i]?.start) || 0) <= t) best = i;
      }
      const firstStart = Number(segs[0]?.start) || 0;
      const last = segs[segs.length - 1];
      const lastEnd = Math.max(Number(last?.start) || 0, Number(last?.end) || 0);
      if (t < firstStart - 30 || t > lastEnd + 30) continue;
      idx = best;
    }
    const seg = segs[idx];
    const st = Math.round(Number(seg?.start) || 0);
    if (seen.has(st)) continue;
    seen.add(st);
    const rawEnd = Number(seg?.end);
    out.push({ t: st, end: Number.isFinite(rawEnd) ? rawEnd : st, text: String(seg?.text ?? '').slice(0, 120) });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** @param {any} ctx @param {{ provider: string, model: string } | null} route @param {import('../shared/types.js').TaskOpts & { question?: string, plan?: string }} [opts] */
export async function answerQuestion(ctx, route, { meta, transcript, notes, question, signal, sessionId } = {}) {
  throwIfAborted(signal);
  const segments = transcript?.segments || [];
  const ranked = rankSegments(segments, question, 10);
  if (!ranked.length) {
    // 零命中：不调用 LLM，也不把最早的片段硬塞给模型；如实告知并留空 citations/retrieved。
    return { text: NO_MATCH_ANSWER, citations: [], retrieved: [] };
  }
  const context = ranked.map((s) => '[' + clock(s.start) + '] ' + s.text).join('\n');
  const noteText = notes ? '\n【视频学习笔记（摘要）】\n' + notes.overview + '\n' + (notes.takeaways || []).join('\n') : '';
  const prompt = [
    metaBlock(meta),
    noteText,
    '',
    '【相关转写稿片段（按相关度检索，按时间排序）】',
    context || '（没有可用的转写稿）',
    '',
    '【用户问题】' + question,
    '',
    '请回答。引用片段时务必在句末标出转写稿里真实出现过的 [mm:ss] 或 [mm:ss]-[mm:ss] 时间戳。',
  ].join('\n');
  const text = await streamCompletion(ctx, route, { system: ASK_SYSTEM, prompt, maxTokens: 2048, signal, sessionId });
  throwIfAborted(signal);
  const citations = citationsFromAnswer(text, segments);
  return { text, citations, retrieved: ranked };
}
