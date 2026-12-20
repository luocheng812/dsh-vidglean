/** Local library for dsh-vidglean: one folder per video under the data root's library/ dir (~/.dsh/vidglean or legacy ~/.dsh/bili-study). */
import { promises as fs } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';

import { existsSync } from 'node:fs';

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
function resolveDataRoot() {
  if (process.env.VIDGLEAN_HOME) return process.env.VIDGLEAN_HOME;
  if (process.env.BILI_STUDY_HOME) return process.env.BILI_STUDY_HOME; // legacy env from <=0.4
  const next = join(DSH_HOME, 'vidglean');
  const legacy = join(DSH_HOME, 'bili-study');
  // First install with new name uses ~/.dsh/vidglean; existing installations keep
  // their data in ~/.dsh/bili-study (never move user data silently).
  if (existsSync(next)) return next;
  if (existsSync(legacy)) return legacy;
  return next;
}
export const DATA_ROOT = resolveDataRoot();
export const LEGACY_DATA_ROOT = join(DSH_HOME, 'bili-study');
export const LIB_DIR = join(DATA_ROOT, 'library');

export async function ensureRoot() {
  await fs.mkdir(LIB_DIR, { recursive: true });
}

export function safeId(id) {
  return String(id ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

export function videoDir(id) {
  return join(LIB_DIR, safeId(id));
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

export async function atomicWrite(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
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
  try { names = await fs.readdir(LIB_DIR); } catch { return []; }
  const out = [];
  for (const name of names) {
    const file = join(LIB_DIR, name, 'meta.json');
    const meta = await readJson(file, null);
    if (meta) out.push(summaryOf(meta));
  }
  out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return out;
}

export function summaryOf(meta) {
  return {
    id: meta.id, platform: meta.platform || 'bilibili', bvid: meta.bvid, page: meta.page, title: meta.title, author: meta.author,
    duration: meta.duration, cover: meta.cover, url: meta.url, status: meta.status,
    transcriptSource: meta.transcriptSource, transcriptChars: meta.transcriptChars,
    hasSummary: Boolean(meta.summary), hasNotes: Boolean(meta.notes),
    cardCount: meta.cardCount ?? 0, createdAt: meta.createdAt, updatedAt: meta.updatedAt,
    tags: Array.isArray(meta.tags) ? meta.tags : [], collections: Array.isArray(meta.collections) ? meta.collections : [],
    favorite: Boolean(meta.favorite), studiedAt: meta.studiedAt || null,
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

export function clock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  const mm = String(m).padStart(2, '0'); const ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function timestampedText(segments, maxChars = 60000) {
  let out = '';
  for (const seg of segments || []) {
    const line = `[${clock(seg.start)}] ${String(seg.text || '').trim()}\n`;
    if (out.length + line.length > maxChars) { out += `\n...[后续内容已省略，共 ${segments.length} 段]...\n`; break; }
    out += line;
  }
  return out.trim();
}
