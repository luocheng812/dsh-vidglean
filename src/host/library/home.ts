/** Read-only knowledge-home aggregation: library stats, today's review queue and cross-video concepts. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { mapLimit } from '../shared/map-limit.ts';
import * as store from './store.ts';

/** Today's queue is capped; the newest videos shown on the home page are capped too. */
export const QUEUE_LIMIT = 8;
export const RECENT_LIMIT = 5;
export const CONCEPT_LIMIT = 60;
/** A reviewed video whose last review is older than this is shown as "stale" in the queue. */
export const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** Read one small artifact JSON; any read/parse failure is a zero/empty fallback (never fails the endpoint). */
async function readJsonSafe(file: any, fallback: any) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function countOf(v: any) {
  return Array.isArray(v) ? v.length : 0;
}

function toCount(v: any) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

/**
 * Read the three per-video artifact counts the home page needs. Only quiz/chat/notes are touched;
 * listVideos() stays a meta-only scan (see the perf budget). Malformed JSON or an unexpected shape
 * degrades to 0/empty for that file and never rejects.
 * @param {{ id: any, invalid?: boolean }} summary
 */
async function readCounts(summary: any) {
  let dir;
  try {
    dir = store.videoDir(String(summary.id ?? ''));
  } catch {
    return { quiz: 0, chat: 0, chapters: 0, concepts: [] };
  }
  const [quiz, chat, notes] = await Promise.all([readJsonSafe(join(dir, 'quiz.json'), []), readJsonSafe(join(dir, 'chat.json'), []), readJsonSafe(join(dir, 'notes.json'), null)]);
  const notesObj = notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : null;
  const chapters = notesObj && Array.isArray(notesObj.chapters) ? notesObj.chapters.length : 0;
  const concepts = notesObj && Array.isArray(notesObj.concepts) ? notesObj.concepts : [];
  return { quiz: countOf(quiz), chat: countOf(chat), chapters, concepts };
}

function timeMs(iso: any) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
}

/**
 * "Today's review queue" is a simple deterministic to-study list, NOT an SM-2 spaced-repetition
 * scheduler: it ranks items by review state, recency of the last review and card count only.
 * Eligible: has cards or quiz, and is not an error/invalid library entry.
 *
 * Order: (1) learning/new before reviewed/mastered; (2) inside a group, never-reviewed
 * (lastReviewedAt == null) first, then earlier lastReviewedAt first; (3) cardCount desc, id asc.
 *
 * @param {any} summary listVideos() summary
 * @param {number} quizCount quiz.json array length
 * @param {number} nowMs
 * @returns {null | { id: string, title: string, platform: string, duration: number, state: string, reviewCount: number, lastReviewedAt: string | null, cardCount: number, quiz: number, reason: 'new' | 'due' | 'stale' }}
 */
function queueItem(summary: any, quizCount: any, nowMs: any) {
  if (summary.invalid || summary.error) return null;
  const cardCount = toCount(summary.cardCount);
  if (!(cardCount > 0 || quizCount > 0)) return null;
  const state = summary.state || 'new';
  const lastReviewedAt = summary.lastReviewedAt || null;
  let reason;
  if (state === 'learning') reason = 'due';
  else if (state === 'new') reason = 'new';
  else if (state === 'reviewed' && lastReviewedAt && Date.parse(lastReviewedAt) < nowMs - STALE_AFTER_MS) reason = 'stale';
  else reason = 'due';
  return {
    id: summary.id,
    title: summary.title ?? '',
    platform: summary.platform ?? '',
    duration: summary.duration ?? 0,
    state,
    reviewCount: summary.reviewCount ?? 0,
    lastReviewedAt,
    cardCount,
    quiz: quizCount,
    reason,
  };
}

function queueRank(item: any) {
  return item.state === 'learning' || item.state === 'new' ? 0 : 1;
}

function compareQueue(a: any, b: any) {
  const group = queueRank(a) - queueRank(b);
  if (group) return group;
  // Never-reviewed items first; otherwise the earlier lastReviewedAt comes first.
  if (a.lastReviewedAt === null && b.lastReviewedAt !== null) return -1;
  if (a.lastReviewedAt !== null && b.lastReviewedAt === null) return 1;
  if (a.lastReviewedAt !== null && b.lastReviewedAt !== null) {
    const ta = timeMs(a.lastReviewedAt);
    const tb = timeMs(b.lastReviewedAt);
    if (ta !== tb) return ta < tb ? -1 : 1;
  }
  if (a.cardCount !== b.cardCount) return b.cardCount - a.cardCount;
  if (a.id === b.id) return 0;
  return String(a.id) < String(b.id) ? -1 : 1;
}

function normalizeCollection(v: any) {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * Build the knowledge-home payload from the current library.
 * @param {{ now?: Date | string | number }} [opts] now is injectable for deterministic tests
 */
export async function knowledgeHome({ now = new Date() }: any = {}) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const nowValue = Number.isFinite(nowMs) ? nowMs : Date.now();
  const videos = await store.listVideos();
  const rows = await mapLimit(videos, 16, async (summary: any) => ({ summary, counts: await readCounts(summary) }));

  const stats = {
    videos: videos.length,
    reviewed: 0,
    learning: 0,
    mastered: 0,
    reviewCount: 0,
    cards: 0,
    quiz: 0,
    chapters: 0,
    concepts: 0,
    chat: 0,
    favorites: 0,
    collections: 0,
    lastStudiedAt: null,
    lastReviewedAt: null,
  };
  const collectionSet = new Set();
  /** @type {Map<string, any>} */
  const conceptMap = new Map();

  for (const { summary, counts } of rows) {
    const s = summary;
    if (s.state === 'reviewed') stats.reviewed += 1;
    else if (s.state === 'learning') stats.learning += 1;
    else if (s.state === 'mastered') stats.mastered += 1;
    stats.reviewCount += toCount(s.reviewCount);
    stats.cards += toCount(s.cardCount);
    stats.quiz += counts.quiz;
    stats.chapters += counts.chapters;
    stats.concepts += counts.concepts.length;
    stats.chat += counts.chat;
    if (s.favorite === true) stats.favorites += 1;
    for (const raw of Array.isArray(s.collections) ? s.collections : []) {
      const name = normalizeCollection(raw);
      if (name) collectionSet.add(name);
    }
    if (typeof s.studiedAt === 'string' && s.studiedAt && (stats.lastStudiedAt === null || s.studiedAt > stats.lastStudiedAt)) stats.lastStudiedAt = s.studiedAt;
    if (typeof s.lastReviewedAt === 'string' && s.lastReviewedAt && (stats.lastReviewedAt === null || s.lastReviewedAt > stats.lastReviewedAt))
      stats.lastReviewedAt = s.lastReviewedAt;

    // Cross-video concept index: one entry per normalized term; credits = number of distinct
    // videos it appears in; title/meaning/t come from the first occurrence (in library order).
    const seenInVideo = new Set();
    for (const raw of counts.concepts) {
      if (!raw || typeof raw !== 'object') continue;
      const term = typeof raw.term === 'string' ? raw.term.trim() : '';
      if (!term) continue;
      const key = term.toLowerCase();
      if (seenInVideo.has(key)) continue;
      seenInVideo.add(key);
      const existing = conceptMap.get(key);
      if (existing) {
        existing.credits += 1;
        continue;
      }
      conceptMap.set(key, {
        term,
        meaning: typeof raw.meaning === 'string' ? raw.meaning : '',
        t: Number.isFinite(Number(raw.t)) && raw.t !== null && raw.t !== '' ? Number(raw.t) : 0,
        id: s.id,
        title: s.title ?? '',
        platform: s.platform ?? '',
        credits: 1,
      });
    }
  }
  stats.collections = collectionSet.size;

  const concepts = [...conceptMap.values()]
    .sort((a: any, b: any) => {
      if (a.credits !== b.credits) return b.credits - a.credits;
      if (a.term !== b.term) return a.term < b.term ? -1 : 1;
      if (a.id !== b.id) return String(a.id) < String(b.id) ? -1 : 1;
      return 0;
    })
    .slice(0, CONCEPT_LIMIT);

  const queue: any[] = [];
  for (const { summary, counts } of rows) {
    const item = queueItem(summary, counts.quiz, nowValue);
    if (item) queue.push(item);
  }
  queue.sort(compareQueue);

  const recent = rows.slice(0, RECENT_LIMIT).map(({ summary: s, counts }: any) => ({
    id: s.id,
    title: s.title ?? '',
    platform: s.platform ?? '',
    duration: s.duration ?? 0,
    state: s.state || 'new',
    reviewCount: s.reviewCount ?? 0,
    lastReviewedAt: s.lastReviewedAt || null,
    cardCount: toCount(s.cardCount),
    quiz: counts.quiz,
    hasSummary: Boolean(s.hasSummary),
    hasNotes: Boolean(s.hasNotes),
  }));

  return { stats, queue: queue.slice(0, QUEUE_LIMIT), concepts, recent };
}

/** Alias kept for the route/handler naming in the original contract. */
export const buildKnowledgeHome = knowledgeHome;
