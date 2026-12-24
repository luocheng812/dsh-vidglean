/** Human-readable text formatters for the vidglean tool results (shared by tools.ts). */
import * as store from './library/store.ts';
import type { Card, Notes, QuizItem, VideoMeta } from './shared/types.ts';

export function formatNotes(id: string, notes: Notes, meta: Pick<VideoMeta, 'title'>): string {
  const lines = [`# ${notes.title || meta.title}`, '', notes.overview || '', ''];
  for (const c of notes.chapters || []) {
    lines.push(`## [${store.clock(c.start)}] ${c.title}`, '');
    if (c.summary) lines.push(c.summary, '');
    for (const p of c.points || []) lines.push(`- **${p.title}**：${p.detail}${p.evidence?.length ? ` ${p.evidence.map((e) => `[${store.clock(e.t)}]`).join(' ')}` : ''}`);
    lines.push('');
  }
  if (notes.concepts?.length) {
    lines.push('## 关键概念', '', ...notes.concepts.map((c) => `- **${c.term}**：${c.meaning} [${store.clock(c.t)}]`), '');
  }
  if (notes.formulas?.length) {
    lines.push('## 关键数字 / 公式 / 参数', '', ...notes.formulas.map((f) => `- **${f.name}**：${f.value}${f.note ? `（${f.note}）` : ''} [${store.clock(f.t)}]`), '');
  }
  if (notes.tips?.length) {
    lines.push('## 易错点与提醒', '', ...notes.tips.map((t) => `- ${t}`), '');
  }
  if (notes.takeaways?.length) {
    lines.push('## 核心收获', '', ...notes.takeaways.map((t) => `- ${t}`), '');
  }
  lines.push(`（视频 ID：${id}；原文与后续操作见资料库）`);
  return lines.join('\n');
}

export function formatIngestResult(m: VideoMeta, logs: string[]): string {
  const lines = [
    `✅ 已转写：${m.title}`,
    `作者：${m.author || '未知'} · 时长 ${store.clock(m.duration)} · 原片 ${m.url}`,
    `转写来源：${m.transcriptSource}（${m.transcriptChars} 字）`,
  ];
  if (m.files?.mp4 || m.files?.audio) lines.push(`本地文件：${m.files.mp4 || ''} ${m.files.audio || ''}`.trim());
  lines.push('', `视频 ID：${m.id}（后续可 action=summary/notes/cards/quiz/ask/export）`);
  if (logs.length) lines.push('— 过程 —', ...logs.slice(-10));
  return lines.join('\n');
}

/** The summary/notes/cards/quiz shapes formatLearnResult reads (the op results, tolerably partial). */
export interface LearnFormatInput {
  meta: VideoMeta;
  summary?: { text?: string | undefined } | undefined;
  summaryError?: string | undefined;
  notes?: { notes?: Notes | null | undefined } | undefined;
  notesError?: string | undefined;
  cards?: { cards: Card[] } | undefined;
  quiz?: { quiz: QuizItem[] } | undefined;
}

export function formatLearnResult(r: LearnFormatInput, logs: string[]): string {
  const m = r.meta;
  const lines = [`✅ 已处理：${m.title}`, `UP 主：${m.author} · 时长 ${store.clock(m.duration)} · 原片 ${m.url}`, `转写来源：${m.transcriptSource}（${m.transcriptChars} 字）`];
  if (m.files?.mp4 || m.files?.audio) lines.push(`本地文件：${m.files.mp4 || ''} ${m.files.audio || ''}`.trim());
  lines.push('', `视频 ID：${m.id}（后续可 action=notes/cards/quiz/ask/export）`, '');
  if (r.summary?.text) lines.push('## AI 总结', '', r.summary.text, '');
  else lines.push(`（AI 总结未生成：${r.summaryError || '未知'}）`, '');
  if (r.notes?.notes) lines.push(formatNotes(m.id, r.notes.notes, m), '');
  else lines.push(`（知识点笔记未生成：${r.notesError || '未知'}）`, '');
  if (r.cards?.cards?.length) lines.push('## 复习闪卡', '', ...r.cards.cards.slice(0, 20).map((c, i) => `${i + 1}. Q: ${c.q}\n   A: ${c.a}`), '');
  if (r.quiz?.quiz?.length)
    lines.push(
      '## 自测题',
      '',
      ...r.quiz.quiz.map(
        (q, i) =>
          `${i + 1}. ${q.q}\n${(q.options || [])
            .map((o, j) => {
              const L = String.fromCharCode(65 + j);
              const s = String(o);
              return `   ${/^[A-D][.、)．]\s*/.test(s) ? s : `${L}. ${s}`}`;
            })
            .join('\n')}\n   答案：${q.answer}\n   解析：${q.explain}`
      ),
      ''
    );
  if (logs.length) lines.push('— 过程 —', ...logs.slice(-10));
  return lines.join('\n');
}
