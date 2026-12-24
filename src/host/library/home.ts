/** Read-only knowledge-home aggregation: library stats, today's review queue and cross-video concepts. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { mapLimit } from '../shared/map-limit.ts';
import type { VideoSummary } from '../shared/types.ts';
import * as store from './store.ts';

/** Today's queue is capped; the newest videos shown on the home page are capped too. */
export const QUEUE_LIMIT = 8;
export const RECENT_LIMIT = 5;
export const CONCEPT_LIMIT = 60;
/** A reviewed video whose last review is older than this is shown as "stale" in the queue. */
export const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** Why a queue item is shown: new (never studied), due (learning/reviewed) or stale (old review). */
export type QueueReason = 'new' | 'due' | 'stale';

/** Per-video artifact counts read from quiz.json / chat.json / notes.json (malformed files read as empty). */
export interface HomeCounts {
  quiz: number;
  chat: number;
  chapters: number;
  concepts: unknown[];
}

/** One entry of the aggregated cross-video concept index. */
export interface HomeConcept {
  term: string;
  meaning: string;
  t: number;
  id: string;
  title: string;
  platform: string;
  credits: number;
}

/** One item of today's review queue. */
export interface HomeQueueItem {
  id: string;
  title: string;
  platform: string;
  duration: number;
  state: string;
  reviewCount: number;
  lastReviewedAt: string | null;
  cardCount: number;
  quiz: number;
  reason: QueueReason;
  /** SM-2 next due time (ISO) when the record has been scheduled. */
  dueAt: string | null;
  intervalDays: number;
  ease: number;
}

/** Library totals shown on the knowledge home. */
export interface HomeStats {
  videos: number;
  reviewed: number;
  learning: number;
  mastered: number;
  reviewCount: number;
  cards: number;
  quiz: number;
  chapters: number;
  concepts: number;
  chat: number;
  favorites: number;
  collections: number;
  lastStudiedAt: string | null;
  lastReviewedAt: string | null;
  /** Items whose next review is due today or overdue (SM-2 dueAt <= now). */
  dueToday: number;
  /** Items whose dueAt is in the past. */
  overdue: number;
  /** Earliest future dueAt across the library (absent when nothing is scheduled). */
  nextDueAt?: string | null | undefined;
  /** Review actions recorded today (local date, from reviews.jsonl). */
  reviewsToday: number;
  /** Review actions recorded over the current local day + the previous 6 days. */
  reviewsLast7Days: number;
}

/** One day of the review-activity history (local calendar date, oldest first). */
export interface HomeReviewDay {
  date: string;
  count: number;
}

/** One of the newest videos on the home page. */
export interface HomeRecentItem {
  id: string;
  title: string;
  platform: string;
  duration: number;
  state: string;
  reviewCount: number;
  lastReviewedAt: string | null;
  cardCount: number;
  quiz: number;
  hasSummary: boolean;
  hasNotes: boolean;
}

/** The knowledge-home payload. */
export interface KnowledgeHome {
  stats: HomeStats;
  queue: HomeQueueItem[];
  concepts: HomeConcept[];
  recent: HomeRecentItem[];
  /** Review counts for the last 14 local days (oldest first, zero-filled). */
  reviewHistory: HomeReviewDay[];
}

/** Options for knowledgeHome(); now is injectable for deterministic tests. */
export interface KnowledgeHomeOptions {
  now?: Date | string | number | undefined;
}

/** Read one small artifact JSON; any read/parse failure is a zero/empty fallback (never fails the endpoint). */
async function readJsonSafe(file: string, fallback: unknown): Promise<unknown> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    return parsed;
  } catch {
    return fallback;
  }
}

function countOf(v: unknown) {
  return Array.isArray(v) ? v.length : 0;
}

function toCount(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

/** Local calendar day of a timestamp as YYYY-MM-DD (the same clock the UI shows). */
function dayKey(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A local day shifted by `delta` days: reuse Date's calendar arithmetic without DST surprises. */
function shiftDay(ms: number, delta: number): string {
  const d = new Date(ms);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + delta);
  return dayKey(d.getTime());
}

/** Shapes of the optional artifact fields read here; every field is validated at use. */
interface NotesArtifact {
  chapters?: unknown;
  concepts?: unknown;
}
interface ConceptArtifact {
  term?: unknown;
  meaning?: unknown;
  t?: unknown;
}

/** A plain JSON object viewed as T (not null, not an array); callers validate each field. */
function asObject<T extends object>(v: unknown): T | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : null;
}

/**
 * Read the three per-video artifact counts the home page needs. Only quiz/chat/notes are touched;
 * listVideos() stays a meta-only scan (see the perf budget). Malformed JSON or an unexpected shape
 * degrades to 0/empty for that file and never rejects.
 */
async function readCounts(summary: VideoSummary): Promise<HomeCounts> {
  let dir;
  try {
    dir = store.videoDir(String(summary.id ?? ''));
  } catch {
    return { quiz: 0, chat: 0, chapters: 0, concepts: [] };
  }
  const [quiz, chat, notes] = await Promise.all([readJsonSafe(join(dir, 'quiz.json'), []), readJsonSafe(join(dir, 'chat.json'), []), readJsonSafe(join(dir, 'notes.json'), null)]);
  const notesObj = asObject<NotesArtifact>(notes);
  const chapters = notesObj && Array.isArray(notesObj.chapters) ? notesObj.chapters.length : 0;
  const concepts: unknown[] = notesObj && Array.isArray(notesObj.concepts) ? notesObj.concepts : [];
  return { quiz: countOf(quiz), chat: countOf(chat), chapters, concepts };
}

function timeMs(iso: string) {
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
 */
/**
 * Build one queue item. With an SM-2 dueAt on the record the reason is derived from the due date
 * (due = dueAt <= now, upcoming otherwise); legacy records without dueAt fall back to the old
 * state heuristic (new / learning / stale-after-7d), so old metas keep a useful queue.
 */
function queueItem(summary: VideoSummary, quizCount: number, nowMs: number): HomeQueueItem | null {
  if (summary.invalid || summary.error) return null;
  const cardCount = toCount(summary.cardCount);
  if (!(cardCount > 0 || quizCount > 0)) return null;
  const state = summary.state || 'new';
  const lastReviewedAt = summary.lastReviewedAt || null;
  const dueAt = typeof summary.dueAt === 'string' && summary.dueAt ? summary.dueAt : null;
  let reason: QueueReason;
  if (dueAt) {
    const dueMs = Date.parse(dueAt);
    reason = !Number.isFinite(dueMs) || dueMs <= nowMs ? 'due' : state === 'reviewed' && lastReviewedAt && Date.parse(lastReviewedAt) < nowMs - STALE_AFTER_MS ? 'stale' : 'due';
  } else if (state === 'learning') reason = 'due';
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
    dueAt,
    intervalDays: toCount(summary.intervalDays),
    ease: Number.isFinite(Number(summary.ease)) ? Number(summary.ease) : 2.5,
  };
}

function queueRank(item: HomeQueueItem) {
  return item.state === 'learning' || item.state === 'new' ? 0 : 1;
}

/**
 * Queue order. SM-2-scheduled items (dueAt present) come first, due ones before future ones,
 * most overdue first; inside the due group a lower ease then a bigger card count breaks ties.
 * Legacy records without dueAt keep the original deterministic state/recency ordering, so the
 * existing knowledge-home contract is unchanged for libraries that predate SM-2.
 */
function compareQueue(a: HomeQueueItem, b: HomeQueueItem, nowMs: number = Date.now()) {
  const ta = a.dueAt ? Date.parse(a.dueAt) : NaN;
  const tb = b.dueAt ? Date.parse(b.dueAt) : NaN;
  const aHas = Number.isFinite(ta);
  const bHas = Number.isFinite(tb);
  if (aHas || bHas) {
    if (aHas !== bHas) return aHas ? -1 : 1;
    const aDue = ta <= nowMs ? 0 : 1;
    const bDue = tb <= nowMs ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    if (ta !== tb) return ta < tb ? -1 : 1;
    if (aDue === 0 && a.ease !== b.ease) return a.ease - b.ease;
    if (a.cardCount !== b.cardCount) return b.cardCount - a.cardCount;
    if (a.id === b.id) return 0;
    return String(a.id) < String(b.id) ? -1 : 1;
  }
  const group = queueRank(a) - queueRank(b);
  if (group) return group;
  // Never-reviewed items first; otherwise the earlier lastReviewedAt comes first.
  if (a.lastReviewedAt === null && b.lastReviewedAt !== null) return -1;
  if (a.lastReviewedAt !== null && b.lastReviewedAt === null) return 1;
  if (a.lastReviewedAt !== null && b.lastReviewedAt !== null) {
    const x = timeMs(a.lastReviewedAt);
    const y = timeMs(b.lastReviewedAt);
    if (x !== y) return x < y ? -1 : 1;
  }
  if (a.cardCount !== b.cardCount) return b.cardCount - a.cardCount;
  if (a.id === b.id) return 0;
  return String(a.id) < String(b.id) ? -1 : 1;
}

function normalizeCollection(v: unknown) {
  return typeof v === 'string' ? v.trim() : '';
}

/** Build the knowledge-home payload from the current library. */
export async function knowledgeHome({ now = new Date() }: KnowledgeHomeOptions = {}): Promise<KnowledgeHome> {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const nowValue = Number.isFinite(nowMs) ? nowMs : Date.now();
  const videos = await store.listVideos();
  const rows = await mapLimit(videos, 16, async (summary: VideoSummary) => ({ summary, counts: await readCounts(summary) }));

  const stats: HomeStats = {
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
    dueToday: 0,
    overdue: 0,
    reviewsToday: 0,
    reviewsLast7Days: 0,
  };
  const collectionSet = new Set<string>();
  const conceptMap = new Map<string, HomeConcept>();
  /** Earliest future dueAt across the library (null when nothing is scheduled). */
  let nextDueAt: string | null = null;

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
    // SM-2 due statistics: only records that actually carry a dueAt are counted.
    if (typeof s.dueAt === 'string' && s.dueAt) {
      const dueMs = Date.parse(s.dueAt);
      if (Number.isFinite(dueMs)) {
        if (dueMs <= nowValue) stats.dueToday += 1;
        if (dueMs < nowValue) stats.overdue += 1;
        if (dueMs > nowValue && (nextDueAt === null || dueMs < Date.parse(nextDueAt))) nextDueAt = s.dueAt;
      }
    }

    // Cross-video concept index: one entry per normalized term; credits = number of distinct
    // videos it appears in; title/meaning/t come from the first occurrence (in library order).
    const seenInVideo = new Set<string>();
    for (const raw of counts.concepts) {
      const c = asObject<ConceptArtifact>(raw);
      if (!c) continue;
      const term = typeof c.term === 'string' ? c.term.trim() : '';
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
        meaning: typeof c.meaning === 'string' ? c.meaning : '',
        t: Number.isFinite(Number(c.t)) && c.t !== null && c.t !== '' ? Number(c.t) : 0,
        id: s.id,
        title: s.title ?? '',
        platform: s.platform ?? '',
        credits: 1,
      });
    }
  }
  stats.collections = collectionSet.size;

  const concepts = [...conceptMap.values()]
    .sort((a: HomeConcept, b: HomeConcept) => {
      if (a.credits !== b.credits) return b.credits - a.credits;
      if (a.term !== b.term) return a.term < b.term ? -1 : 1;
      if (a.id !== b.id) return String(a.id) < String(b.id) ? -1 : 1;
      return 0;
    })
    .slice(0, CONCEPT_LIMIT);

  const queue: HomeQueueItem[] = [];
  for (const { summary, counts } of rows) {
    const item = queueItem(summary, counts.quiz, nowValue);
    if (item) queue.push(item);
  }
  queue.sort((a, b) => compareQueue(a, b, nowValue));
  if (nextDueAt !== null) (stats as HomeStats & { nextDueAt?: string | null }).nextDueAt = nextDueAt;

  // Review activity history from the best-effort reviews.jsonl log (0 on legacy libraries).
  const historyCounts = new Map<string, number>();
  try {
    for (const e of await store.readReviewLog(5000)) {
      const ms = Date.parse(e.at);
      if (!Number.isFinite(ms)) continue;
      const key = dayKey(ms);
      historyCounts.set(key, (historyCounts.get(key) ?? 0) + 1);
    }
  } catch {
    /* history is best-effort: an unreadable log must not fail the home payload */
  }
  const reviewHistory: HomeReviewDay[] = [];
  for (let i = 13; i >= 0; i--) {
    const date = shiftDay(nowValue, -i);
    reviewHistory.push({ date, count: historyCounts.get(date) ?? 0 });
  }
  stats.reviewsToday = historyCounts.get(shiftDay(nowValue, 0)) ?? 0;
  stats.reviewsLast7Days = reviewHistory.slice(-7).reduce((sum, d) => sum + d.count, 0);

  const recent: HomeRecentItem[] = rows.slice(0, RECENT_LIMIT).map(({ summary: s, counts }) => ({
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

  return { stats, queue: queue.slice(0, QUEUE_LIMIT), concepts, recent, reviewHistory };
}

/** Alias kept for the route/handler naming in the original contract. */
export const buildKnowledgeHome = knowledgeHome;
