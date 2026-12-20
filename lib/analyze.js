/** AI analysis for dsh-vidglean: summary, knowledge notes, flashcards, quiz, RAG follow-up, markdown export. */
import { StudyError } from './pipeline.js';
import { clock } from './store.js';

const PANEL_SESSION = 'dsh-vidglean';

export function currentRoute(ctx, config) {
  const provider = String(config?.provider ?? '').trim();
  const model = String(config?.model ?? '').trim();
  if (provider && model) return { provider, model };
  try {
    const sel = ctx?.agentDefaultModel?.currentSelection?.();
    if (sel?.provider && sel?.model) return { provider: String(sel.provider), model: String(sel.model) };
  } catch {}
  return null;
}

export async function streamCompletion(ctx, route, { system, prompt, maxTokens = 4096, signal, sessionId } = {}) {
  if (!ctx?.llm?.stream) throw new StudyError('NO_LLM', '当前 profile 没有可用的模型服务（ctx.llm）');
  if (!route?.provider || !route?.model) throw new StudyError('NO_MODEL', '还没有可用的默认模型，请先在 DSH 里选一个模型');
  const options = {
    provider: route.provider, model: route.model, system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    maxTokens, sessionId: sessionId || PANEL_SESSION,
    ...(signal ? { signal } : {}),
  };
  let text = ''; let finish = null;
  try {
    for await (const chunk of ctx.llm.stream(options)) {
      if (chunk?.type === 'text-delta') text += chunk.text || '';
      else if (chunk?.type === 'finish') finish = chunk.reason ?? null;
    }
  } catch (e) {
    throw new StudyError('LLM_FAILED', '模型调用失败：' + (e?.message || e));
  }
  if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
    throw new StudyError('LLM_FAILED', '模型调用失败：' + (finish.failure?.message || finish.kind));
  }
  if (!text.trim()) throw new StudyError('LLM_EMPTY', '模型没有返回任何内容');
  return text.trim();
}

function metaBlock(meta) {
  return [
    '标题：' + (meta.title || ''),
    'UP 主：' + (meta.author || '未知'),
    '时长：' + clock(meta.duration) + '（' + (meta.duration || 0) + ' 秒）',
    meta.desc ? '简介：' + meta.desc : '',
  ].filter(Boolean).join('\n');
}

export function transcriptForPrompt(transcript, maxChars = 52000) {
  const segs = transcript?.segments || [];
  let out = ''; let used = 0;
  for (const s of segs) {
    const line = '[' + clock(s.start) + '] ' + String(s.text || '').trim();
    if (out.length + line.length + 1 > maxChars) break;
    out += line + '\n'; used++;
  }
  if (used < segs.length) {
    out += '\n...[后面 ' + (segs.length - used) + ' 段因上下文限制被省略；以下是最后时间段]\n' + segs.slice(-Math.min(30, segs.length - used)).map((s) => '[' + clock(s.start) + '] ' + s.text).join('\n');
  }
  return out.trim();
}

export function chunkTranscript(transcript, chunkChars = 18000, maxChunks = 8) {
  const segs = transcript?.segments || [];
  const chunks = []; let cur = []; let len = 0;
  for (const s of segs) {
    const l = String(s.text || '').length + 12;
    if (len + l > chunkChars && cur.length) { chunks.push(cur); cur = []; len = 0; }
    cur.push(s); len += l;
  }
  if (cur.length) chunks.push(cur);
  if (chunks.length <= maxChunks) return chunks;
  const head = chunks.slice(0, maxChunks - 1);
  head.push(chunks.slice(maxChunks - 1).flat());
  return head;
}

/* ------------------------------ summary ------------------------------ */
const SUMMARY_SYSTEM = "你是一位严谨的中文视频学习助理。用户会给你一个 B 站视频的标题、UP 主、时长和带 [mm:ss] 时间戳的转写稿。\n你的任务是把视频讲的内容整理成一份可以直接用来学习和复习的总结。\n硬性要求：\n1. 只依据给出的标题、简介和转写稿，绝不编造转写稿里没有的事实、数字、人名、型号。\n2. 引用时间戳必须来自转写稿里的 [mm:ss]，不要自己算；每个关键要点至少带一个时间戳。\n3. 不要复述整段转写；用你自己的话提炼，保留关键操作、条件、数字、比较基准和因果。\n4. 转写稿里可能有语音识别错误；拿不准的词可以保留原文并加（?），不要假装确定。\n5. 严格输出 Markdown，按下面七个小节，顺序不变，不要一级标题，不要代码块：\n## 一句话总结\n（一句话讲清这期视频到底在说什么，不超过 60 字）\n## 核心观点\n（3-5 条，每条一行，短句开头加「-」，带时间戳）\n## 内容脉络\n（按时间顺序 4-8 条，每条格式：`- [mm:ss] 这段讲了什么`）\n## 关键要点\n（4-8 条可以带走的结论、方法、步骤或数据，每条用「1.」编号，带时间戳）\n## 值得记住的说法\n（1-3 句原话，带 [mm:ss]；没有值得摘录的原话就写「转写稿中没有特别出彩的原句」）\n## 适合谁看\n（1-2 句：什么人值得看，什么情况下可以直接跳过）\n## 继续追问\n（3 条用户看完这期视频后最可能追问的问题，每条一行、以「- 」开头，每条不超过 30 字）\n\n全文 600-1100 字，具体、不注水。";

export async function summarize(ctx, route, { meta, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 52000);
  const prompt = [metaBlock(meta), '', '【转写稿（带时间戳）】', full, '', '请输出结构化总结。'].join('\n');
  return streamCompletion(ctx, route, { system: SUMMARY_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
}

/* ------------------------------ knowledge notes ------------------------------ */
const NOTES_SYSTEM = "你是一位擅长把课程/演讲视频整理成学习笔记的知识工程师。输入是一个 B 站视频的元信息和带 [mm:ss] 时间戳的转写稿。\n请输出一份严格 JSON（不要 markdown 代码块、不要注释），结构如下：\n{\n  \"title\": \"一句话主题（≤ 30 字）\",\n  \"overview\": \"这段视频在解决什么问题/主要讲了什么（2-3 句）\",\n  \"chapters\": [\n    { \"start\": 秒数(数字), \"title\": \"章节标题（≤ 20 字）\", \"summary\": \"这一章讲了什么（1-2 句）\",\n      \"points\": [ { \"title\": \"知识点标题\", \"detail\": \"解释（1-3 句，保留关键条件、数字和因果）\", \"evidence\": [{ \"t\": 秒数, \"quote\": \"转写稿里对应的原话片段（≤ 50 字）\" }] } ] }\n  ],\n  \"concepts\": [ { \"term\": \"术语/概念\", \"meaning\": \"用一两句话解释\", \"t\": 秒数 } ],\n  \"formulas\": [ { \"name\": \"公式/规则/参数名\", \"value\": \"内容\", \"note\": \"适用条件（可选）\", \"t\": 秒数 } ],\n  \"tips\": [ \"注意事项/易错点\" ],\n  \"takeaways\": [ \"最重要的 3-5 条结论\" ]\n}\n要求：\n- 章节按时间顺序，4-8 个；每个章节 2-5 个知识点；总知识点 8-20 个。\n- 所有 start/t 必须是转写稿中出现过的时间（秒），evidence.quote 尽量逐字来自转写稿。\n- 只依据转写稿，不要编造；转写稿没讲到的字段用空数组。\n- JSON 必须合法：字符串里的双引号要转义，不能有尾逗号。";

export function parseJsonLoose(text) {
  let s = String(text ?? '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(s); } catch {}
  const first = s.indexOf('{'); const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    let body = s.slice(first, last + 1);
    try { return JSON.parse(body); } catch {}
    body = body.replace(/,\s*([}\]])/g, '$1');
    try { return JSON.parse(body); } catch {}
  }
  const f2 = s.indexOf('['); const l2 = s.lastIndexOf(']');
  if (f2 >= 0 && l2 > f2) {
    let body = s.slice(f2, l2 + 1);
    try { return JSON.parse(body); } catch {}
    body = body.replace(/,\s*([}\]])/g, '$1');
    try { return JSON.parse(body); } catch {}
  }
  return null;
}

export function normalizeNotes(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const arr = (x) => (Array.isArray(x) ? x : []);
  const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  const str = (x) => String(x ?? '').trim();
  return {
    title: str(raw.title).slice(0, 80),
    overview: str(raw.overview),
    chapters: arr(raw.chapters).map((c) => ({
      start: num(c.start), title: str(c.title).slice(0, 60), summary: str(c.summary),
      points: arr(c.points).map((p) => ({
        title: str(p.title).slice(0, 80), detail: str(p.detail),
        evidence: arr(p.evidence).map((e) => ({ t: num(e.t), quote: str(e.quote).slice(0, 120) })),
      })),
    })).filter((c) => c.title || c.points.length),
    concepts: arr(raw.concepts).map((c) => ({ term: str(c.term).slice(0, 60), meaning: str(c.meaning), t: num(c.t) })).filter((c) => c.term),
    formulas: arr(raw.formulas).map((f) => ({ name: str(f.name).slice(0, 80), value: str(f.value), note: str(f.note), t: num(f.t) })).filter((f) => f.name || f.value),
    tips: arr(raw.tips).map(str).filter(Boolean),
    takeaways: arr(raw.takeaways).map(str).filter(Boolean),
  };
}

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


/* ------------------------------ timestamp repair ------------------------------ */
function _norm(s) { return String(s ?? '').toLowerCase().replace(/[\s，。,.!?！？、；;：:（）()\[\]「」『』"'“”‘’—\-]/g, ''); }
function _bigrams(s) { const out = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); } return out; }
function _contain(a, b) { if (!a.length || !b.length) return 0; let hit = 0; for (const [g, n] of a) { if (b.has(g)) hit += Math.min(n, b.get(g)); } return (2 * hit) / (a.size + b.size); }
/** Find the transcript segment that best matches a piece of text. */
export function snapToTranscript(text, segments) {
  const target = _norm(text);
  if (!target || !segments?.length) return null;
  const grams = _bigrams(target);
  let best = null;
  for (const s of segments) {
    const score = _contain(grams, _bigrams(_norm(s.text)));
    if (!best || score > best.score) best = { t: Number(s.start) || 0, score };
  }
  return best;
}
/** Models sometimes turn mm:ss into an integer like 315 (for 03:15); also clamp to duration. */
function _fixTime(t, duration) {
  let n = Number(t) || 0;
  const d = Number(duration) || 0;
  if (n > d && n < 600) { const mm = Math.floor(n / 100); const ss = n % 100; if (ss < 60) { const v = mm * 60 + ss; if (!d || v <= d + 2) n = v; } }
  if (d) n = Math.min(n, Math.max(0, d - 1));
  return Math.max(0, Math.round(n));
}
export function repairNotesTimestamps(notes, transcript) {
  if (!notes) return notes;
  const segs = transcript?.segments || [];
  const d = Number(transcript?.duration) || 0;
  const fixEv = (e) => {
    const snap = segs.length ? snapToTranscript(e.quote, segs) : null;
    let t = _fixTime(e.t, d);
    if (snap && snap.score >= 0.38) t = Math.round(snap.t);
    return { ...e, t };
  };
  for (const c of notes.chapters || []) {
    for (const p of c.points || []) p.evidence = (p.evidence || []).map(fixEv).sort((a, b) => a.t - b.t);
    const evTimes = (c.points || []).flatMap((p) => (p.evidence || []).map((e) => e.t)).filter((x) => Number.isFinite(x));
    if (evTimes.length) c.start = Math.min(...evTimes);
    else c.start = _fixTime(c.start, d);
  }
  notes.chapters = (notes.chapters || []).sort((a, b) => a.start - b.start);
  for (const c of notes.concepts || []) {
    const snap = segs.length ? snapToTranscript(c.term + ' ' + c.meaning, segs) : null;
    c.t = snap && snap.score >= 0.5 ? Math.round(snap.t) : _fixTime(c.t, d);
  }
  for (const f of notes.formulas || []) f.t = _fixTime(f.t, d);
  return notes;
}
export function repairListTimestamps(list, transcript, textOf) {
  const segs = transcript?.segments || [];
  const d = Number(transcript?.duration) || 0;
  for (const item of list || []) {
    const snap = segs.length ? snapToTranscript(textOf(item), segs) : null;
    item.t = snap && snap.score >= 0.5 ? Math.round(snap.t) : _fixTime(item.t, d);
  }
  return list;
}

/* ------------------------------ mindmap ------------------------------ */
export function notesToMindmap(notes) {
  return {
    title: notes.title || '视频知识结构',
    children: notes.chapters.map((c) => ({
      title: c.title, at: c.start, children: c.points.map((p) => ({ title: p.title, at: p.evidence?.[0]?.t ?? null })),
    })),
  };
}

export function mindmapToMarkdown(mm) {
  const lines = ['# ' + (mm.title || ''), ''];
  for (const c of mm.children || []) {
    lines.push('- **[' + clock(c.at || 0) + '] ' + c.title + '**');
    for (const p of c.children || []) lines.push('  - ' + (p.at != null ? '[' + clock(p.at) + '] ' : '') + p.title);
  }
  return lines.join('\n');
}

export function mindmapToMermaid(mm) {
  const lines = ['mindmap', '  root((' + String(mm.title || '视频').replace(/[()]/g, '') + '))'];
  for (const c of mm.children || []) {
    lines.push('    ' + String(c.title).replace(/[()\[\]]/g, ''));
    for (const p of c.children || []) lines.push('      ' + String(p.title).replace(/[()\[\]]/g, ''));
  }
  return lines.join('\n');
}

/* ------------------------------ flashcards ------------------------------ */
const CARDS_SYSTEM = "你是学习卡片设计师。根据视频元信息和带 [mm:ss] 时间戳的转写稿，生成用于主动回忆的问答卡（flashcards）。\n严格输出 JSON 数组，每项：{\"q\":\"问题\",\"a\":\"简洁准确的答案\",\"t\":秒数,\"tag\":\"主题标签\"}。\n要求：12-20 张；问题要具体、可检验，能覆盖各章节和关键概念/公式/步骤；答案 1-3 句；t 用转写稿里的时间；不编造。\n不要 markdown 代码块，只输出 JSON 数组。";

export async function buildCards(ctx, route, { meta, notes, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 42000);
  const outline = notes?.chapters?.map((c) => '- [' + clock(c.start) + '] ' + c.title).join('\n') || '';
  const prompt = [metaBlock(meta), outline ? '【章节大纲】\n' + outline : '', '', '【转写稿（带时间戳）】', full, '', '请输出 flashcards JSON 数组。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: CARDS_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
  const parsed = parseJsonLoose(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cards) ? parsed.cards : null;
  if (!list) throw new StudyError('BAD_JSON', '模型返回的卡片不是合法 JSON 数组');
  const cards = list.map((c) => ({ q: String(c.q ?? '').trim(), a: String(c.a ?? '').trim(), t: Number(c.t ?? c.time ?? 0) || 0, tag: String(c.tag ?? '').trim() })).filter((c) => c.q && c.a).slice(0, 40);
  return repairListTimestamps(cards, transcript, (c) => c.q + ' ' + c.a);
}

/* ------------------------------ quiz ------------------------------ */
const QUIZ_SYSTEM = "你是出题教练。根据视频学习笔记和转写稿，出 8-12 道检查理解的选择题或简答题，用来检验是否真的学会了。\n严格输出 JSON 数组，每项：{\"q\":\"题目\",\"type\":\"choice\"|\"short\",\"options\":[\"A...\",\"B...\",\"C...\",\"D...\"]（choice 才有）,\"answer\":\"正确答案（choice 写选项字母，short 写参考答案）\",\"explain\":\"解析\",\"t\":秒数}。\n题目要有区分度：覆盖定义、原因、步骤、易错点；不要只考数字；不要编造。只输出 JSON 数组，不要代码块。";

export async function buildQuiz(ctx, route, { meta, notes, transcript, signal, sessionId } = {}) {
  const full = transcriptForPrompt(transcript, 36000);
  const noteText = notes ? JSON.stringify(notes).slice(0, 16000) : '';
  const prompt = [metaBlock(meta), noteText ? '【学习笔记】\n' + noteText : '', '', '【转写稿节选】', full, '', '请输出 quiz JSON 数组。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: QUIZ_SYSTEM, prompt, maxTokens: 4096, signal, sessionId });
  const parsed = parseJsonLoose(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.quiz) ? parsed.quiz : null;
  if (!list) throw new StudyError('BAD_JSON', '模型返回的试题不是合法 JSON 数组');
  const quiz = list.map((q) => ({ q: String(q.q ?? '').trim(), type: q.type === 'choice' ? 'choice' : 'short', options: Array.isArray(q.options) ? q.options.map(String) : [], answer: String(q.answer ?? '').trim(), explain: String(q.explain ?? '').trim(), t: Number(q.t ?? 0) || 0 })).filter((q) => q.q && q.answer);
  return repairListTimestamps(quiz, transcript, (q) => q.q + ' ' + (q.explain || ''));
}

/* ------------------------------ RAG ask ------------------------------ */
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
    for (const t of qt) { if (text.includes(t)) score += t.length >= 2 ? 2 : 1; }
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

const ASK_SYSTEM = "你是视频学习助理。用户会针对一个视频提问：下面给出按相关度挑出的带 [mm:ss] 时间戳的转写稿片段，以及可选的视频总结/笔记。\n要求：\n1. 只依据给出的片段和笔记回答，不要编造视频里没有的内容；片段里找不到就说「视频里没有明显提到」，并可补充一般性知识但标注「补充（非视频内容）」。\n2. 回答要具体、有结构；引用视频内容时在句末标 [mm:ss] 或 [mm:ss]-[mm:ss]。\n3. 如果问题是概念解释，可以结合片段给出简洁定义 + 视频中的例子。\n4. 中文回答（除非用户用英文问）。";

export async function answerQuestion(ctx, route, { meta, transcript, notes, question, signal, sessionId } = {}) {
  const ranked = rankSegments(transcript?.segments || [], question, 10);
  const context = ranked.map((s) => '[' + clock(s.start) + '] ' + s.text).join('\n');
  const noteText = notes ? '\n【视频学习笔记（摘要）】\n' + notes.overview + '\n' + (notes.takeaways || []).join('\n') : '';
  const prompt = [metaBlock(meta), noteText, '', '【相关转写稿片段】', context || '（没有可用的转写稿）', '', '【用户问题】' + question, '', '请回答。'].join('\n');
  const text = await streamCompletion(ctx, route, { system: ASK_SYSTEM, prompt, maxTokens: 2048, signal, sessionId });
  return { text, citations: ranked.map((s) => ({ t: s.start, end: s.end, text: String(s.text).slice(0, 120) })) };
}

/* ------------------------------ markdown export ------------------------------ */
export function renderNotesMarkdown(meta, transcript, summaryText, notes, quiz, cards) {
  const lines = [];
  lines.push('# ' + meta.title, '');
  lines.push('- UP 主：' + (meta.author || '未知'), '- 时长：' + clock(meta.duration), '- 原片：' + meta.url, '- 转写来源：' + (meta.transcriptSource || '—') + '（' + (meta.transcriptChars || 0) + ' 字）', '');
  if (summaryText) { lines.push('## 一、AI 总结', '', summaryText, ''); }
  if (notes) {
    lines.push('## 二、知识点笔记', '', '**主题**：' + notes.title, '', notes.overview, '');
    for (const c of notes.chapters || []) {
      lines.push('### [' + clock(c.start) + '] ' + c.title, '', c.summary, '');
      for (const p of c.points || []) {
        lines.push('- **' + p.title + '**：' + p.detail + (p.evidence?.length ? ' ' + p.evidence.map((e) => '[' + clock(e.t) + ']').join(' ') : ''));
      }
      lines.push('');
    }
    if (notes.concepts?.length) { lines.push('### 关键概念', '', '| 概念 | 解释 | 时间 |', '| --- | --- | --- |', ...notes.concepts.map((c) => '| ' + c.term + ' | ' + String(c.meaning).replace(/\|/g, '/') + ' | ' + clock(c.t) + ' |'), ''); }
    if (notes.formulas?.length) { lines.push('### 关键数字 / 公式 / 参数', '', ...notes.formulas.map((f) => '- **' + f.name + '**：' + f.value + (f.note ? '（' + f.note + '）' : '') + ' [' + clock(f.t) + ']'), ''); }
    if (notes.tips?.length) { lines.push('### 易错点与提醒', '', ...notes.tips.map((t) => '- ' + t), ''); }
    if (notes.takeaways?.length) { lines.push('### 核心收获', '', ...notes.takeaways.map((t) => '- ' + t), ''); }
  }
  if (cards?.length) { lines.push('## 三、复习闪卡（主动回忆）', '', ...cards.flatMap((c, i) => [(i + 1) + '. **' + c.q + '**', '   - 答案：' + c.a + (c.t ? ' [' + clock(c.t) + ']' : '')]), ''); }
  if (quiz?.length) { lines.push('## 四、自测题', '', ...quiz.flatMap((q, i) => ['**' + (i + 1) + '. ' + q.q + '**', ...(q.options || []).map((o, j) => '   ' + String.fromCharCode(65 + j) + '. ' + o), '   - 答案：' + q.answer, '   - 解析：' + q.explain + (q.t ? ' [' + clock(q.t) + ']' : ''), '']), ''); }
  const segs = transcript?.segments || [];
  lines.push('## 五、原文（带时间戳）', '', ...segs.map((s) => '- [' + clock(s.start) + '] ' + s.text), '');
  return lines.join('\n');
}
