/** Knowledge-base helpers: tags, search across the library, and portable knowledge packs. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from './store.js';
import { renderNotesMarkdown } from '../ai/markdown.js';

export function normTag(t) {
  return String(t ?? '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}
export function normTags(v) {
  let arr = [];
  if (Array.isArray(v)) arr = v;
  else if (typeof v === 'string') arr = v.split(/[,，;；]/);
  const out = [];
  for (const t of arr) {
    const n = normTag(t);
    if (n && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 30);
}
export function metaKnowledge(meta) {
  return {
    id: meta.id,
    platform: meta.platform || 'bilibili',
    title: meta.title || '',
    author: meta.author || '',
    duration: meta.duration || 0,
    url: meta.url || '',
    tags: normTags(meta.tags),
    collections: Array.isArray(meta.collections) ? meta.collections : [],
    favorite: Boolean(meta.favorite),
    studiedAt: meta.studiedAt || null,
    transcriptSource: meta.transcriptSource || null,
    transcriptChars: meta.transcriptChars || 0,
    hasSummary: Boolean(meta.summary),
    hasNotes: Boolean(meta.notes),
    cardCount: meta.cardCount || 0,
    createdAt: meta.createdAt || null,
    updatedAt: meta.updatedAt || null,
  };
}
async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Full-library search over titles, authors, tags, summaries, notes and transcript snippets. */
export async function searchLibrary(query, { platform = '', tag = '', limit = 20 } = {}) {
  const q = String(query || '').trim();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const names = (await fs.readdir(store.LIB_DIR).catch(() => [])).filter((n) => !n.startsWith('.'));
  const hits = [];
  for (const name of names) {
    const dir = join(store.LIB_DIR, name);
    const meta = await readJson(join(dir, 'meta.json'), null);
    if (!meta) continue;
    if (platform && (meta.platform || 'bilibili') !== platform) continue;
    const tags = normTags(meta.tags);
    if (tag && !tags.includes(normTag(tag))) continue;
    const textParts = [meta.title, meta.author, meta.desc || '', tags.join(' '), (meta.collections || []).join(' ')];
    try {
      const notes = await readJson(join(dir, 'notes.json'), null);
      if (notes)
        textParts.push(
          notes.title || '',
          notes.overview || '',
          ...(notes.takeaways || []),
          ...(notes.tips || []),
          ...(notes.concepts || []).map((c) => c.term + ' ' + c.meaning),
          ...(notes.formulas || []).map((f) => f.name + ' ' + f.value + ' ' + (f.note || '')),
          ...(notes.chapters || []).flatMap((c) => [
            c.title || '',
            c.summary || '',
            ...(c.points || []).flatMap((p) => [p.title || '', p.detail || '', ...(p.evidence || []).map((e) => e.quote || '')]),
          ])
        );
    } catch {}
    try {
      const cards = await readJson(join(dir, 'cards.json'), null);
      if (Array.isArray(cards)) textParts.push(...cards.flatMap((c) => [c.q || '', c.a || '']));
    } catch {}
    try {
      const quiz = await readJson(join(dir, 'quiz.json'), null);
      if (Array.isArray(quiz)) textParts.push(...quiz.flatMap((x) => [x.q || '', ...(x.options || []), x.explain || '']));
    } catch {}
    try {
      const sum = await readJson(join(dir, 'summary.json'), null);
      if (sum?.text) textParts.push(String(sum.text).slice(0, 8000));
    } catch {}
    const tr = await readJson(join(dir, 'transcript.json'), null);
    if (tr?.segments)
      textParts.push(
        tr.segments
          .map((s) => s.text)
          .join(' ')
          .slice(0, 20000)
      );
    const hay = textParts.join('\n').toLowerCase();
    if (!terms.length || terms.every((t) => hay.includes(t))) {
      let snippet = '';
      if (terms.length) {
        const allText = textParts.join('\n');
        const i = allText.toLowerCase().indexOf(terms[0]);
        if (i >= 0)
          snippet = allText
            .slice(Math.max(0, i - 50), i + 170)
            .replace(/\s+/g, ' ')
            .trim();
      }
      hits.push({ ...metaKnowledge(meta), snippet });
      if (hits.length >= limit) break;
    }
  }
  return hits;
}

/** Build a portable, read-only knowledge pack (no cookies, no media): manifest + markdown + json. */
/** @param {string[] | null} ids @param {{ outDir?: string, includeTranscript?: boolean, includeChat?: boolean }} [opts] */
export async function buildKnowledgePack(ids, { outDir, includeTranscript = false, includeChat = false } = {}) {
  const all = await store.listVideos();
  const chosen = ids && ids.length ? all.filter((v) => ids.includes(v.id)) : all;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = outDir || join(store.DATA_ROOT, 'exports', 'knowledge-pack-' + stamp);
  await fs.mkdir(dir, { recursive: true });
  let generatorVersion = '0.0.0';
  try {
    generatorVersion = JSON.parse(await fs.readFile(new URL('../../../package.json', import.meta.url), 'utf8')).version || generatorVersion;
  } catch {}
  const manifest = {
    schema: 'dsh-vidglean/knowledge-pack@1',
    generator: 'dsh-vidglean',
    generatorVersion,
    kind: 'knowledge-pack',
    profile: 'share',
    exportedAt: new Date().toISOString(),
    count: 0,
    includes: { transcript: Boolean(includeTranscript), chat: Boolean(includeChat), media: false, cookies: false },
    items: [],
  };
  for (const v of chosen) {
    const data = await store.getVideo(v.id);
    if (!data) continue;
    const sub = join(dir, 'videos', v.id);
    await fs.mkdir(sub, { recursive: true });
    const m = data.meta;
    // Project meta: strip local absolute paths (files, local cover) before sharing.
    const metaProj = { ...m };
    delete metaProj.files;
    if (metaProj.cover && !/^https?:/i.test(metaProj.cover)) delete metaProj.cover;
    const files = ['meta.json'];
    await fs.writeFile(join(sub, 'meta.json'), JSON.stringify(metaProj, null, 2), 'utf8');
    if (includeTranscript && data.transcript) {
      await fs.writeFile(join(sub, 'transcript.json'), JSON.stringify(data.transcript, null, 2), 'utf8');
      files.push('transcript.json');
    }
    if (data.summary?.text) {
      await fs.writeFile(join(sub, 'summary.md'), '# ' + m.title + '\n\n' + data.summary.text + '\n', 'utf8');
      files.push('summary.md');
    }
    if (data.notes) {
      await fs.writeFile(join(sub, 'notes.json'), JSON.stringify(data.notes, null, 2), 'utf8');
      files.push('notes.json');
    }
    if (data.cards?.length) {
      await fs.writeFile(join(sub, 'cards.json'), JSON.stringify(data.cards, null, 2), 'utf8');
      files.push('cards.json');
    }
    let quiz = [];
    try {
      quiz = JSON.parse(await fs.readFile(join(store.videoDir(v.id), 'quiz.json'), 'utf8'));
    } catch {}
    if (Array.isArray(quiz) && quiz.length) {
      await fs.writeFile(join(sub, 'quiz.json'), JSON.stringify(quiz, null, 2), 'utf8');
      files.push('quiz.json');
    }
    if (includeChat) {
      try {
        const chat = JSON.parse(await fs.readFile(join(store.videoDir(v.id), 'chat.json'), 'utf8'));
        if (Array.isArray(chat) && chat.length) {
          await fs.writeFile(join(sub, 'chat.json'), JSON.stringify(chat, null, 2), 'utf8');
          files.push('chat.json');
        }
      } catch {}
    }
    // notes.md is rendered fresh from the structured files so it is never stale and needs no prior export.
    if (data.notes) {
      const md = renderNotesMarkdown(m, includeTranscript ? data.transcript : null, data.summary?.text || '', data.notes, quiz, data.cards || []);
      await fs.writeFile(join(sub, 'notes.md'), md, 'utf8');
      files.push('notes.md');
    }
    manifest.items.push({ ...metaKnowledge(m), files });
  }
  manifest.count = manifest.items.length;
  await fs.writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  await fs.writeFile(
    join(dir, 'README.md'),
    '# 视频学习知识包（只读）\n\n由 VidGlean（观笺，dsh-vidglean）导出，可移植、可读。\n\n- 默认包含：每条的 summary、知识点笔记、闪卡、自测、meta 投影。\n- 默认**不包含**逐字稿 transcript、聊天 chat、视频/音频/封面大文件，也不含任何 Cookie 或本机绝对路径。\n- manifest.json 列出条目（id / 标题 / 作者 / 标签 / 来源链接）与包含项。\n- 版权归原作者；AI 笔记为衍生整理，转载请注明出处。\n',
    'utf8'
  );
  return { dir, manifest };
}
