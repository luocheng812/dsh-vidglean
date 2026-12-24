/** Markdown export of notes + summary + cards + quiz + transcript. Pure (only depends on shared/clock). */
import { clock } from '../shared/clock.ts';
import type { Card, Notes, QuizItem, Transcript, VideoMeta } from '../shared/types.ts';

/* ------------------------------ markdown export ------------------------------ */
export function renderNotesMarkdown(
  meta: VideoMeta,
  transcript: Transcript | null | undefined,
  summaryText: string | null | undefined,
  notes: Notes | null | undefined,
  quiz: QuizItem[] | null | undefined,
  cards: Card[] | null | undefined
): string {
  const lines: string[] = [];
  lines.push(`# ${meta.title}`, '');
  lines.push(
    `- 作者：${meta.author || '未知'}`,
    `- 时长：${clock(meta.duration)}`,
    `- 原片：${meta.url}`,
    `- 转写来源：${meta.transcriptSource || '—'}（${meta.transcriptChars || 0} 字）`,
    ''
  );
  if (summaryText) {
    lines.push('## 一、AI 总结', '', summaryText, '');
  }
  if (notes) {
    lines.push('## 二、知识点笔记', '', `**主题**：${notes.title}`, '', notes.overview, '');
    for (const c of notes.chapters || []) {
      lines.push(`### [${clock(c.start)}] ${c.title}`, '', c.summary, '');
      for (const p of c.points || []) {
        lines.push(`- **${p.title}**：${p.detail}${p.evidence?.length ? ` ${p.evidence.map((e) => `[${clock(e.t)}]`).join(' ')}` : ''}`);
      }
      lines.push('');
    }
    if (notes.concepts?.length) {
      lines.push(
        '### 关键概念',
        '',
        '| 概念 | 解释 | 时间 |',
        '| --- | --- | --- |',
        ...notes.concepts.map((c) => `| ${c.term} | ${String(c.meaning).replace(/\|/g, '/')} | ${clock(c.t)} |`),
        ''
      );
    }
    if (notes.formulas?.length) {
      lines.push('### 关键数字 / 公式 / 参数', '', ...notes.formulas.map((f) => `- **${f.name}**：${f.value}${f.note ? `（${f.note}）` : ''} [${clock(f.t)}]`), '');
    }
    if (notes.tips?.length) {
      lines.push('### 易错点与提醒', '', ...notes.tips.map((t) => `- ${t}`), '');
    }
    if (notes.takeaways?.length) {
      lines.push('### 核心收获', '', ...notes.takeaways.map((t) => `- ${t}`), '');
    }
  }
  if (cards?.length) {
    lines.push('## 三、复习闪卡（主动回忆）', '', ...cards.flatMap((c, i) => [`${i + 1}. **${c.q}**`, `   - 答案：${c.a}${c.t ? ` [${clock(c.t)}]` : ''}`]), '');
  }
  if (quiz?.length) {
    lines.push(
      '## 四、自测题',
      '',
      ...quiz.flatMap((q, i) => [
        `**${i + 1}. ${q.q}**`,
        ...(q.options || []).map((o, j) => `   ${String.fromCharCode(65 + j)}. ${o}`),
        `   - 答案：${q.answer}`,
        `   - 解析：${q.explain}${q.t ? ` [${clock(q.t)}]` : ''}`,
        '',
      ]),
      ''
    );
  }
  const segs = transcript?.segments || [];
  if (segs.length) lines.push('## 五、原文（带时间戳）', '', ...segs.map((s) => `- [${clock(s.start)}] ${s.text}`), '');
  return lines.join('\n');
}

/** Format seconds as an SRT timestamp (HH:MM:SS,mmm). Negative / non-finite input clamps to zero. */
function srtTime(seconds: unknown): string {
  const n = Number(seconds);
  const ms = Math.max(0, Math.round(Number.isFinite(n) ? n * 1000 : 0));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
}

/**
 * Render transcript segments as SubRip (.srt) text: 1-based ordinal, HH:MM:SS,mmm --> HH:MM:SS,mmm,
 * then the segment text, separated by a blank line. Empty-text segments are skipped; a segment whose
 * end is before its start is clamped to its start. Pure: depends only on its input.
 */
export function renderSrt(transcript: Transcript | null | undefined): string {
  const out: string[] = [];
  let n = 0;
  for (const seg of transcript?.segments ?? []) {
    const text = String(seg.text ?? '')
      .replace(/\r\n?/g, '\n')
      .trim();
    if (!text) continue;
    const start = Math.max(0, Number(seg.start) || 0);
    const end = Math.max(start, Number(seg.end) || start);
    n += 1;
    out.push(String(n), `${srtTime(start)} --> ${srtTime(end)}`, text, '');
  }
  return out.join('\n');
}
