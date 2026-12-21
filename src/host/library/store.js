/** Local library for dsh-vidglean: one folder per video under the data root's library/ dir (~/.dsh/vidglean). */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { clock } from '../shared/clock.js';

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
export const DATA_ROOT = process.env.VIDGLEAN_HOME || join(DSH_HOME, 'vidglean');
export const LIB_DIR = join(DATA_ROOT, 'library');

export async function ensureRoot() {
  await fs.mkdir(LIB_DIR, { recursive: true });
}

export function safeId(id) {
  const s = String(id ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
  if (!s) throw new Error('无效的视频 ID');
  return s;
}

/** Directory for one video. Rejects empty ids so a bad call can never resolve to LIB_DIR itself. */
export function videoDir(id) {
  const dir = join(LIB_DIR, safeId(id));
  if (dir === LIB_DIR) throw new Error('无效的视频 ID');
  return dir;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function atomicWrite(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fs.mkdir(join(file, '..'), { recursive: true });
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, file);
}

export async function writeJson(file, value) {
  await fs.mkdir(join(file, '..'), { recursive: true });
  await atomicWrite(file, JSON.stringify(value, null, 2));
}

export async function listVideos() {
  await ensureRoot();
  let names = [];
  try {
    names = await fs.readdir(LIB_DIR);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    const file = join(LIB_DIR, name, 'meta.json');
    const meta = await readJson(file, null);
    if (meta) out.push(summaryOf(meta));
  }
  out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return out;
}

/** Allowed spaced-repetition / study states for a video (见 POST /video-review). */
export const REVIEW_STATES = ['new', 'learning', 'reviewed', 'mastered'];

/**
 * Normalize the persisted review state. Legacy metas without `review` fall back to
 * new / 0 / null, so listVideos() and summaryOf() never leak `undefined`.
 * @param {any} raw
 */
export function normalizeReview(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const state = REVIEW_STATES.includes(r.state) ? r.state : 'new';
  const count = Number.isFinite(Number(r.count)) && Number(r.count) > 0 ? Math.trunc(Number(r.count)) : 0;
  const lastReviewedAt = typeof r.lastReviewedAt === 'string' && r.lastReviewedAt ? r.lastReviewedAt : null;
  return { state, count, lastReviewedAt };
}

/**
 * Record one review interaction: set the state, increment the cumulative review count,
 * and stamp lastReviewedAt. The count is a tally of explicit review actions (each accepted
 * call adds one, even when the chosen state is unchanged), not a streak or a score.
 * @param {string} id
 * @param {string} state one of REVIEW_STATES
 */
export async function setReview(id, state) {
  if (!REVIEW_STATES.includes(state)) throw new Error('无效的复习状态：' + String(state));
  const dir = videoDir(id);
  const meta = await readJson(join(dir, 'meta.json'), null);
  if (!meta) return null;
  const prev = normalizeReview(meta.review);
  const next = { state, count: prev.count + 1, lastReviewedAt: new Date().toISOString() };
  meta.review = next;
  await writeMeta(id, meta);
  return { id: String(meta.id ?? id), state: next.state, count: next.count, lastReviewedAt: next.lastReviewedAt };
}

export function summaryOf(meta) {
  const review = normalizeReview(meta.review);
  return {
    id: meta.id,
    platform: meta.platform || 'bilibili',
    bvid: meta.bvid,
    page: meta.page,
    title: meta.title,
    author: meta.author,
    duration: meta.duration,
    cover: meta.cover,
    url: meta.url,
    status: meta.status,
    transcriptSource: meta.transcriptSource,
    transcriptChars: meta.transcriptChars,
    hasSummary: Boolean(meta.summary),
    hasNotes: Boolean(meta.notes),
    cardCount: meta.cardCount ?? 0,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    collections: Array.isArray(meta.collections) ? meta.collections : [],
    favorite: Boolean(meta.favorite),
    studiedAt: meta.studiedAt || null,
    state: review.state,
    reviewCount: review.count,
    lastReviewedAt: review.lastReviewedAt,
    error: meta.error || null,
  };
}

export async function getVideo(id) {
  const dir = videoDir(id);
  const meta = await readJson(join(dir, 'meta.json'), null);
  if (!meta) return null;
  const transcript = await readJson(join(dir, 'transcript.json'), null);
  const summary = await readJson(join(dir, 'summary.json'), null);
  const notes = await readJson(join(dir, 'notes.json'), null);
  const cards = await readJson(join(dir, 'cards.json'), []);
  return { meta, transcript, summary, notes, cards };
}

export async function writeMeta(id, meta) {
  meta.updatedAt = new Date().toISOString();
  await writeJson(join(videoDir(id), 'meta.json'), meta);
  return meta;
}

export async function saveTranscript(id, transcript) {
  await writeJson(join(videoDir(id), 'transcript.json'), transcript);
}

export async function saveSummary(id, summary) {
  await writeJson(join(videoDir(id), 'summary.json'), summary);
}

export async function saveNotes(id, notes) {
  await writeJson(join(videoDir(id), 'notes.json'), notes);
}

export async function saveCards(id, cards) {
  await writeJson(join(videoDir(id), 'cards.json'), cards);
}

export { clock } from '../shared/clock.js';

export function timestampedText(segments, maxChars = 60000) {
  let out = '';
  for (const seg of segments || []) {
    const line = `[${clock(seg.start)}] ${String(seg.text || '').trim()}\n`;
    if (out.length + line.length > maxChars) {
      out += `\n...[后续内容已省略，共 ${segments.length} 段]...\n`;
      break;
    }
    out += line;
  }
  return out.trim();
}

/* ---------------- photo of one video directory: quiz/chat/notes.md/exports ---------------- */

/** Full video detail used by tools and HTTP: meta + transcript/summary/notes/cards + quiz + chat. */
export async function loadVideo(id) {
  const data = await getVideo(id);
  if (!data) return null;
  const dir = videoDir(id);
  try {
    data.quiz = JSON.parse(await fs.readFile(join(dir, 'quiz.json'), 'utf8'));
  } catch {
    data.quiz = [];
  }
  try {
    data.chat = JSON.parse(await fs.readFile(join(dir, 'chat.json'), 'utf8'));
  } catch {
    data.chat = [];
  }
  return data;
}

export async function readQuiz(id) {
  try {
    return JSON.parse(await fs.readFile(join(videoDir(id), 'quiz.json'), 'utf8'));
  } catch {
    return [];
  }
}

export async function writeQuiz(id, quiz) {
  await writeJson(join(videoDir(id), 'quiz.json'), quiz);
}

export async function readChat(id) {
  try {
    return JSON.parse(await fs.readFile(join(videoDir(id), 'chat.json'), 'utf8'));
  } catch {
    return [];
  }
}

export async function appendChat(id, entry, max = 100) {
  const chat = await readChat(id);
  chat.push(entry);
  await writeJson(join(videoDir(id), 'chat.json'), chat.slice(-max));
  return chat.slice(-max);
}

export async function writeVideoNotes(id, markdown) {
  const file = join(videoDir(id), 'notes.md');
  await atomicWrite(file, markdown);
  return file;
}

/** Read notes.md if present (empty string when absent). */
export async function readVideoNotes(id) {
  try {
    return await fs.readFile(join(videoDir(id), 'notes.md'), 'utf8');
  } catch {
    return '';
  }
}

/** Task result snapshot under exports/<safeId>-<action>.json (best effort; callers ignore failures). */
export async function writeExportSnapshot(id, action, result) {
  const dir = join(DATA_ROOT, 'exports');
  await fs.mkdir(dir, { recursive: true });
  await writeJson(join(dir, safeId(id || 'latest') + '-' + action + '.json'), result);
}

/** Remove only the export snapshots owned by one video id (exact safeId + known action names). */
export async function cleanExportSnapshots(id) {
  try {
    const ex = join(DATA_ROOT, 'exports');
    const own = safeId(id);
    const re = new RegExp('^' + own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(ingest|summary|notes|cards|quiz|learn|export|ask)\\.json$');
    for (const name of await fs.readdir(ex)) {
      if (!re.test(name)) continue;
      try {
        await fs.rm(join(ex, name), { force: true });
      } catch {}
    }
  } catch {}
}
