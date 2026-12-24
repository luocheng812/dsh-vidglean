/** SM-2 spaced-repetition scheduler: pure functions, no I/O (see docs/ROADMAP.md P1-A). */
import type { ReviewState } from '../shared/types.ts';

/** The review bookkeeping the scheduler mutates (state/count/lastReviewedAt plus the SM-2 fields). */
export interface Sm2State extends ReviewState {
  ease: number;
  intervalDays: number;
  reps: number;
  dueAt: string | null;
  lapses: number;
}

export const SM2_DEFAULT_EASE = 2.5;
export const SM2_MIN_EASE = 1.3;
export const SM2_MAX_INTERVAL_DAYS = 365;
export const SM2_MIN_QUALITY = 0;
export const SM2_MAX_QUALITY = 5;
/** Grade >= 3 is a successful recall; below that the item lapses back to learning. */
export const SM2_PASS_QUALITY = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The three built-in buttons map onto SM-2 qualities: forgot / fuzzy / remembered. */
export const SM2_GRADES: Readonly<Record<string, number>> = Object.freeze({ again: 1, hard: 3, good: 5 });

function clampEase(v: number): number {
  if (!Number.isFinite(v)) return SM2_DEFAULT_EASE;
  return Math.min(SM2_DEFAULT_EASE, Math.max(SM2_MIN_EASE, v));
}

function validIso(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Normalize the SM-2 fields of a persisted review record. Legacy records (state/count/lastReviewedAt
 * only) get the defaults without being rewritten; garbage values fall back to the defaults.
 */
export function sm2State(review: Partial<ReviewState> | null | undefined): Sm2State {
  const r = review && typeof review === 'object' ? review : {};
  const ease = clampEase(Number(r.ease));
  const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.trunc(Number(v)) : 0);
  const intervalDays = Math.min(SM2_MAX_INTERVAL_DAYS, n(r.intervalDays));
  const reps = n(r.reps);
  const lapses = n(r.lapses);
  return {
    state: typeof r.state === 'string' ? r.state : 'new',
    count: n(r.count),
    lastReviewedAt: typeof r.lastReviewedAt === 'string' && r.lastReviewedAt ? r.lastReviewedAt : null,
    ease: Number.isFinite(Number(r.ease)) ? ease : SM2_DEFAULT_EASE,
    intervalDays,
    reps,
    dueAt: validIso(r.dueAt),
    lapses,
  };
}

/**
 * Apply one SM-2 grade (0..5) to a review record and return the next record.
 * q < 3: reset repetitions and interval to 1 day, count a lapse; q >= 3: 1d, 6d, then
 * round(interval * ease). Ease is updated for every grade (clamped 1.3..2.5) and the interval
 * is capped at 365 days. The `state` field ends as learning/reviewed (or stays mastered on
 * a top grade above the long-interval threshold); callers persist the record.
 */
export function scheduleReview(prev: Partial<ReviewState> | null | undefined, quality: number, now: Date | string | number = Date.now()): Sm2State {
  const q = Math.trunc(Number(quality));
  if (!Number.isFinite(q) || q < SM2_MIN_QUALITY || q > SM2_MAX_QUALITY) throw new Error(`无效的复习评分：${String(quality)}（需要 0–5）`);
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const at = Number.isFinite(nowMs) ? nowMs : Date.now();
  const cur = sm2State(prev);
  const ease = clampEase(cur.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  let { reps, intervalDays, lapses } = cur;
  if (q < SM2_PASS_QUALITY) {
    reps = 0;
    intervalDays = 1;
    lapses += 1;
  } else {
    reps += 1;
    intervalDays = reps === 1 ? 1 : reps === 2 ? 6 : Math.max(1, Math.round(intervalDays * ease));
    intervalDays = Math.min(SM2_MAX_INTERVAL_DAYS, intervalDays);
  }
  const state = q < SM2_PASS_QUALITY ? 'learning' : intervalDays >= 30 ? 'mastered' : 'reviewed';
  return {
    state,
    count: cur.count + 1,
    lastReviewedAt: new Date(at).toISOString(),
    ease,
    intervalDays,
    reps,
    dueAt: new Date(at + intervalDays * DAY_MS).toISOString(),
    lapses,
  };
}

/**
 * Legacy state-only review (POST /video-review without a grade): keep the old count/time semantics
 * and derive a simple due date from the chosen state (new = now, learning = 1d, reviewed = 7d,
 * mastered = 30d) so the due queue has something to rank until the first graded review.
 */
export function reviewWithState(prev: Partial<ReviewState> | null | undefined, state: string, now: Date | string | number = Date.now()): Sm2State {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const at = Number.isFinite(nowMs) ? nowMs : Date.now();
  const cur = sm2State(prev);
  const days: Record<string, number> = { new: 0, learning: 1, reviewed: 7, mastered: 30 };
  const intervalDays = Math.min(SM2_MAX_INTERVAL_DAYS, days[state] ?? 0);
  return {
    state,
    count: cur.count + 1,
    lastReviewedAt: new Date(at).toISOString(),
    ease: cur.ease,
    intervalDays,
    reps: cur.reps,
    dueAt: intervalDays > 0 ? new Date(at + intervalDays * DAY_MS).toISOString() : new Date(at).toISOString(),
    lapses: cur.lapses,
  };
}

/** Map the three UI button grades (again/hard/good) to an SM-2 quality; null for anything else. */
export function gradeQuality(grade: unknown): number | null {
  if (typeof grade === 'number' && Number.isFinite(grade) && grade >= SM2_MIN_QUALITY && grade <= SM2_MAX_QUALITY) return Math.trunc(grade);
  if (typeof grade === 'string' && Object.hasOwn(SM2_GRADES, grade)) return SM2_GRADES[grade] ?? null;
  return null;
}

/** Is a review record due at `now` (dueAt <= now, or never scheduled)? */
export function isDue(review: Partial<ReviewState> | null | undefined, now: Date | string | number = Date.now()): boolean {
  const s = sm2State(review);
  if (!s.dueAt) return true;
  const ms = Date.parse(s.dueAt);
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return !Number.isFinite(ms) || ms <= (Number.isFinite(nowMs) ? nowMs : Date.now());
}
