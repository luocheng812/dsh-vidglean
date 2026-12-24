/** Local library for dsh-vidglean: one folder per video under the data root's library/ dir (~/.dsh/vidglean). */
import { promises as fs } from 'node:fs';
import { sm2State, scheduleReview, reviewWithState, isDue, gradeQuality } from './sm2.ts';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { mapLimit } from '../shared/map-limit.ts';
import { homedir } from 'node:os';
import { clock } from '../shared/clock.ts';
import { errorCode } from '../shared/errors.ts';
import type {
  Card,
  ChatEntry,
  LoadedVideo,
  Notes,
  QuizItem,
  ReviewState,
  SummaryFile,
  Transcript,
  TranscriptSegment,
  VideoData,
  VideoMeta,
  VideoSummary,
} from '../shared/types.ts';

const DSH_HOME = process.env['DSH_HOME'] || join(homedir(), '.dsh');
export const DATA_ROOT = process.env['VIDGLEAN_HOME'] || join(DSH_HOME, 'vidglean');
export const LIB_DIR = join(DATA_ROOT, 'library');

export async function ensureRoot() {
  await fs.mkdir(LIB_DIR, { recursive: true });
}

export function safeId(id: string | number | null | undefined) {
  const s = String(id ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
  if (!s) throw new Error('无效的视频 ID');
  return s;
}

/** Directory for one video. Rejects empty ids so a bad call can never resolve to LIB_DIR itself. */
export function videoDir(id: string | number | null | undefined) {
  const dir = join(LIB_DIR, safeId(id));
  if (dir === LIB_DIR) throw new Error('无效的视频 ID');
  return dir;
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/**
 * Windows can transiently fail rename() with EPERM/EBUSY when another request/AV has the
 * destination open for a moment (observed as rare HTTP 500s under concurrent review/tag
 * writes). Retry briefly, then clean up the temp file on final failure.
 */
export async function renameWithRetry(from: string, to: string, attempts: number = 6) {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (e) {
      lastErr = e;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(errorCode(e)) || i === attempts - 1) break;
      await new Promise<void>((r) => setTimeout(r, 5 * (i + 1)));
    }
  }
  await fs.rm(from, { force: true }).catch(() => {});
  throw lastErr;
}

export async function atomicWrite(file: string, text: string) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fs.mkdir(join(file, '..'), { recursive: true });
  try {
    await fs.writeFile(tmp, text, 'utf8');
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  await renameWithRetry(tmp, file);
}

export async function writeJson(file: string, value: unknown) {
  await fs.mkdir(join(file, '..'), { recursive: true });
  await atomicWrite(file, JSON.stringify(value, null, 2));
}

/* ---------- per-video meta write serialization ---------- */

/** Name of the cross-process lock file inside a video directory (never part of meta.json or packs). */
export const META_LOCK_FILE = '.meta.lock';

/**
 * Lock tunables. Read on every call so tests can use short waits/timeouts via env vars;
 * defaults keep a real write waiting up to 10s and treat a lock older than 30s as stale.
 */
function metaLockConfig() {
  const n = (name: string, fallback: number): number => {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    waitMs: n('VIDGLEAN_META_LOCK_WAIT_MS', 10000),
    retryMs: n('VIDGLEAN_META_LOCK_RETRY_MS', 25),
    staleMs: n('VIDGLEAN_META_LOCK_STALE_MS', 30000),
  };
}

/** Is a pid a live process? EPERM means it exists but belongs to another user (still alive). */
function pidAlive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errorCode(e) === 'EPERM';
  }
}

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function lockTimeoutError() {
  const err = Object.assign(new Error('meta.json 写入锁等待超时，请稍后重试'), { code: 'META_LOCK_TIMEOUT' });
  return err;
}

/**
 * Acquire <videoDir>/.meta.lock with O_EXCL ("wx"). A lock left by a dead pid or older than
 * staleMs is removed and retried, so a crashed process never blocks the library forever.
 * @param {string} dir
 * @returns {Promise<{ file: string, token: string }>}
 */
async function acquireMetaFileLock(dir: string): Promise<{ file: string; token: string } | null> {
  const cfg = metaLockConfig();
  const file = join(dir, META_LOCK_FILE);
  const token = randomUUID();
  const deadline = Date.now() + cfg.waitMs;
  for (;;) {
    let fh: Awaited<ReturnType<typeof fs.open>> | null = null;
    try {
      fh = await fs.open(file, 'wx');
    } catch (e) {
      // EEXIST = held by someone. Windows can also surface a transient EPERM/EACCES/EBUSY while
      // another process is creating/removing the lock file; treat those as busy and retry until
      // the wait budget instead of failing the whole meta write with a raw errno.
      if (errorCode(e) === 'ENOENT') {
        // The video directory disappeared while we waited for its lock (another process deleted the
        // video and the lock file with it). Callers treat a vanished video as "no meta" rather than
        // surfacing a raw ENOENT, so retry the lockless path like a never-existing directory.
        try {
          await fs.stat(dir);
        } catch (st) {
          if (errorCode(st) === 'ENOENT') return null;
        }
      } else if (errorCode(e) !== 'EEXIST') {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(errorCode(e))) throw e;
        if (Date.now() >= deadline) throw lockTimeoutError();
        await sleepMs(Math.min(cfg.retryMs, Math.max(1, deadline - Date.now())));
        continue;
      }
    }
    if (fh) {
      // Write the lock record before returning. If the write fails we must not leave a
      // zero-byte lock behind (it would look alive to other waiters until staleMs passes).
      try {
        await fh.writeFile(JSON.stringify({ pid: process.pid, ts: Date.now(), token }), 'utf8');
        await fh.close();
        return { file, token };
      } catch (e) {
        await fh.close().catch(() => {});
        await fs.rm(file, { force: true }).catch(() => {});
        throw e;
      }
    }
    // Someone holds the lock (or is in the tiny window between open and write).
    let raw: string | null = null;
    let mtimeMs = Date.now();
    try {
      raw = await fs.readFile(file, 'utf8');
      mtimeMs = (await fs.stat(file)).mtimeMs;
    } catch (e) {
      if (errorCode(e) === 'ENOENT') continue; // released while we looked; retry immediately
      throw e;
    }
    let rec: { pid?: number; token?: string; ts?: number } | null = null;
    try {
      rec = JSON.parse(raw as string);
    } catch {}
    // A truncated/empty/garbage lock file (crash between open and write) has no pid to
    // probe: fall back to the file mtime and remove it once it is older than staleMs.
    const recOk = Boolean(rec) && typeof rec === 'object' && Number.isInteger(rec!.pid) && typeof rec!.token === 'string' && Number.isFinite(Number(rec!.ts));
    const pid = recOk ? rec!.pid! : null;
    const age = recOk ? Date.now() - Number(rec!.ts) : Date.now() - mtimeMs;
    // A lock with our own pid is a leftover from a previous crashed run that happened to
    // reuse the pid: our in-process queue is FIFO, so no live task of ours can still hold it.
    const alive = recOk ? pid === process.pid || pidAlive(pid!) : false;
    const stale = !recOk ? age > cfg.staleMs : !alive || pid === process.pid || age > cfg.staleMs;
    if (stale) {
      // Re-read before breaking the lock so we do not remove a fresh lock another waiter
      // acquired after the stale holder released (content/token/mtime must still match).
      let againRaw: string | null = null;
      try {
        againRaw = await fs.readFile(file, 'utf8');
      } catch {}
      let sameLock = false;
      try {
        if (recOk) {
          const again = JSON.parse(againRaw ?? '');
          sameLock = Boolean(again) && again.token === rec!.token && again.pid === rec!.pid && Number(again.ts) === Number(rec!.ts);
        } else {
          sameLock = againRaw === raw;
        }
      } catch {}
      if (sameLock) await fs.rm(file, { force: true }).catch(() => {});
    }
    if (Date.now() >= deadline) throw lockTimeoutError();
    await sleepMs(Math.min(cfg.retryMs, Math.max(1, deadline - Date.now())));
  }
}

/**
 * Release our lock file. Only removes it when the token still matches; retries on transient
 * Windows EPERM/EBUSY. Release failures are swallowed: a leftover lock with our live pid is
 * detected as stale by the next caller and removed.
 * @param {{ file: string, token: string }} held
 */
async function releaseMetaFileLock(held: { file: string; token: string }) {
  for (let i = 0; i < 5; i++) {
    try {
      const raw = await fs.readFile(held.file, 'utf8').catch(() => null);
      if (raw !== null) {
        try {
          if (JSON.parse(raw)?.token !== held.token) return; // not ours (should not happen)
        } catch {
          return;
        }
      }
      await fs.rm(held.file, { force: true });
      return;
    } catch {
      await sleepMs(10 * (i + 1));
    }
  }
}

/**
 * In-process write queue per video id. AI jobs run for minutes (LLM / network), and
 * HTTP routes (tags, review) can write meta.json while one is in flight; without a
 * lock the later whole-object write silently drops the earlier field update.
 * The queue is a promise chain: a failing task never poisons later tasks.
 */
const metaQueues = new Map<string, Promise<void>>();

/**
 * Run `fn` while holding the per-video meta lock: serialized per video id in this process,
 * and guarded across processes (CLI + plugin, or two plugin hosts) by <videoDir>/.meta.lock.
 * For an id whose directory does not exist no lock file is created (updateMeta on an unknown
 * video must not create a directory); such calls only need the in-process queue.
 * @template T
 * @param {string} id
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export function withMetaLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const key = safeId(id);
  const prev = metaQueues.get(key) || Promise.resolve();
  const run = prev.then(
    () => runWithMetaFileLock(key, fn),
    () => runWithMetaFileLock(key, fn)
  );
  const tail = run.then(
    () => {},
    () => {}
  );
  metaQueues.set(key, tail);
  tail.then(() => {
    if (metaQueues.get(key) === tail) metaQueues.delete(key);
  });
  return run;
}

/**
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function runWithMetaFileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const dir = videoDir(key);
  let exists = false;
  try {
    exists = (await fs.stat(dir)).isDirectory();
  } catch (e) {
    if (errorCode(e) !== 'ENOENT') throw e;
  }
  if (!exists) return fn();
  const held = await acquireMetaFileLock(dir);
  if (!held) return fn();
  try {
    return await fn();
  } finally {
    await releaseMetaFileLock(held);
  }
}

/** Write meta.json without taking the lock (callers must already hold it). */
async function writeMetaUnlocked(id: string, meta: VideoMeta) {
  meta.updatedAt = new Date().toISOString();
  await writeJson(join(videoDir(id), 'meta.json'), meta);
  return meta;
}

/**
 * Serialized read-modify-write of meta.json. `mutate` receives the fresh meta object and
 * may edit it in place or return a replacement; returning null/undefined keeps the edit.
 * Returns the written meta, or null when the video does not exist.
 * @param {string} id
 * @param {(meta: VideoMeta) => VideoMeta | void | Promise<VideoMeta | void>} mutate
 * @returns {Promise<VideoMeta | null>}
 */
export async function updateMeta(id: string, mutate: (meta: VideoMeta) => VideoMeta | void | Promise<VideoMeta | void>): Promise<VideoMeta | null> {
  return withMetaLock(id, async () => {
    const file = join(videoDir(id), 'meta.json');
    const meta = await readJson<VideoMeta | null>(file, null);
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
    const replaced = await mutate(meta);
    const next = replaced && typeof replaced === 'object' && !Array.isArray(replaced) ? replaced : meta;
    return writeMetaUnlocked(id, next);
  });
}

/**
 * Field-level merge into meta.json under the per-video lock: only the given top-level
 * fields are touched, so concurrent edits to other fields (review, tags, summary…)
 * survive. Returns the written meta, or null when the video does not exist.
 * @param {string} id
 * @param {Partial<VideoMeta>} patch
 * @returns {Promise<VideoMeta | null>}
 */
export async function patchMeta(id: string, patch: Partial<VideoMeta>) {
  return updateMeta(id, (meta) => {
    for (const [k, v] of Object.entries(patch || {})) if (v !== undefined) Object.assign(meta, { [k]: v });
  });
}

/**
 * Ingest-owned keys are refreshed from the new snapshot on (re-)ingest, while these
 * state keys always come from the CURRENT meta.json — so a slow ingest never reverts
 * a review click, tag/collection edit, or an AI artifact generated while it was running.
 * @type {string[]}
 */
const META_STATE_KEYS = [
  'status',
  'transcriptSource',
  'transcriptChars',
  'summary',
  'notes',
  'cardCount',
  'files',
  'tags',
  'collections',
  'favorite',
  'studiedAt',
  'review',
  'error',
  'createdAt',
];

/**
 * Initial (re-)ingest write: upsert description fields from the snapshot, preserving all
 * user state and derived-artifact fields that exist in the current meta.json.
 * @param {string} id
 * @param {Partial<VideoMeta>} snapshot
 * @returns {Promise<VideoMeta>}
 */
export async function mergeIngestMeta(id: string, snapshot: Partial<VideoMeta>) {
  return withMetaLock(id, async () => {
    const file = join(videoDir(id), 'meta.json');
    const cur = await readJson<VideoMeta | null>(file, null);
    const next: VideoMeta = { ...(cur && typeof cur === 'object' ? cur : {}), ...snapshot } as VideoMeta;
    if (cur && typeof cur === 'object') for (const k of META_STATE_KEYS) if (k in cur) Object.assign(next, { [k]: (cur as unknown as Record<string, unknown>)[k] });
    return writeMetaUnlocked(id, next);
  });
}

/** Names whose broken meta.json has already been warned about (one console.warn per entry until it parses). */
const invalidMetaWarned = new Set<string>();

/**
 * listVideos-only meta reader. Unlike readJson() it tells 'no meta.json' (skip the dir) apart from
 * 'meta.json exists but is unparseable' (return an invalid marker summary so the entry stays visible
 * instead of silently disappearing from the library). getVideo() intentionally keeps its old null behaviour.
 * @param {string} name directory name under LIB_DIR
 * @returns {Promise<VideoSummary | null>} summary or null when the directory has no meta.json
 */
async function readListMeta(name: string): Promise<VideoSummary | null> {
  const file = join(LIB_DIR, name, 'meta.json');
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    return null; // no meta.json: not a video (temp/half-created dir), keep skipping it
  }
  try {
    const meta = JSON.parse(raw);
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('meta.json 不是 JSON 对象');
    invalidMetaWarned.delete(name);
    return summaryOf(meta);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!invalidMetaWarned.has(name)) {
      invalidMetaWarned.add(name);
      console.warn(`[vidglean] meta.json 无法解析，条目已按无效记录显示：${file}（${msg}）`);
    }
    const summary = summaryOf({ id: name, title: name });
    summary.platform = ''; // unknown: don't claim a platform for an unreadable meta
    summary.updatedAt = ''; // unknown; sorts after dated entries
    summary.invalid = true;
    summary.metaError = `meta.json 无法解析：${msg}`;
    return summary;
  }
}

export async function listVideos() {
  await ensureRoot();
  let names: string[] = [];
  try {
    names = await fs.readdir(LIB_DIR);
  } catch {
    return [];
  }
  // Read meta.json with bounded concurrency: sequential reads were O(n) round trips
  // (200 videos ~55 ms on Windows; at 500+ this is visible in every panel open).
  for (const warned of invalidMetaWarned) if (!names.includes(warned)) invalidMetaWarned.delete(warned);
  const metas = await mapLimit(names, 16, readListMeta);
  const out: VideoSummary[] = [];
  for (const meta of metas) if (meta) out.push(meta);
  out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return out;
}

/** Allowed spaced-repetition / study states for a video (见 POST /video-review). */
export const REVIEW_STATES = ['new', 'learning', 'reviewed', 'mastered'];

/** One line of reviews.jsonl: a tiny, append-only study history (no transcript/content, no secrets). */
export interface ReviewLogEntry {
  /** ISO timestamp of the review action. */
  at: string;
  id: string;
  state: string;
  /** Normalized SM-2 quality (0–5) when a grade was supplied, else null (legacy state-only call). */
  grade: number | null;
}

/** Append-only review history under the data root; read with readReviewLog(). */
export const REVIEW_LOG_FILE = join(DATA_ROOT, 'reviews.jsonl');

/** Best-effort append of one review action; never breaks the review itself. */
export async function appendReviewLog(entry: ReviewLogEntry): Promise<void> {
  try {
    await fs.mkdir(DATA_ROOT, { recursive: true });
    await fs.appendFile(REVIEW_LOG_FILE, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    /* history is best-effort: a failed log write must not fail the review */
  }
}

/** Read the newest `max` valid review-log entries (oldest first); malformed lines are skipped. */
export async function readReviewLog(max: number = 5000): Promise<ReviewLogEntry[]> {
  let text = '';
  try {
    text = await fs.readFile(REVIEW_LOG_FILE, 'utf8');
  } catch {
    return [];
  }
  const out: ReviewLogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const raw: unknown = JSON.parse(line);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const at = typeof r['at'] === 'string' ? r['at'] : '';
      const id = typeof r['id'] === 'string' ? r['id'] : '';
      if (!at || !id || !Number.isFinite(Date.parse(at))) continue;
      const grade = typeof r['grade'] === 'number' && Number.isFinite(r['grade']) ? r['grade'] : null;
      out.push({ at, id, state: typeof r['state'] === 'string' ? r['state'] : 'new', grade });
    } catch {
      /* skip a torn or hand-edited line */
    }
  }
  return max > 0 ? out.slice(-max) : out;
}

/**
 * Normalize the persisted review state. Legacy metas without `review` fall back to
 * new / 0 / null, so listVideos() and summaryOf() never leak `undefined`.
 * @param {unknown} raw
 */
export function normalizeReview(raw: unknown): ReviewState {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<ReviewState>) : {};
  const state = typeof r.state === 'string' && REVIEW_STATES.includes(r.state) ? r.state : 'new';
  const count = Number.isFinite(Number(r.count)) && Number(r.count) > 0 ? Math.trunc(Number(r.count)) : 0;
  const lastReviewedAt = typeof r.lastReviewedAt === 'string' && r.lastReviewedAt ? r.lastReviewedAt : null;
  const sm2 = sm2State(r);
  return { state, count, lastReviewedAt, ease: sm2.ease, intervalDays: sm2.intervalDays, reps: sm2.reps, dueAt: sm2.dueAt, lapses: sm2.lapses };
}

/**
 * Record one review interaction: set the state, increment the cumulative review count,
 * and stamp lastReviewedAt. The count is a tally of explicit review actions (each accepted
 * call adds one, even when the chosen state is unchanged), not a streak or a score.
 * @param {string} id
 * @param {string} state one of REVIEW_STATES
 */
export async function setReview(id: string, state: string, grade?: number | string | undefined) {
  // Optional SM-2 grade: 0..5 or 'again' | 'hard' | 'good'. With a grade the scheduler derives the
  // next state from the interval; without one the legacy state-only path runs (count+1, state set,
  // due date derived from the state) for old callers/tests.
  if (grade === undefined || grade === null) {
    if (!REVIEW_STATES.includes(state)) throw new Error(`无效的复习状态：${String(state)}`);
  }
  let q: number | null = null;
  if (grade !== undefined && grade !== null) {
    q = gradeQuality(grade);
    if (q === null) throw new Error(`无效的复习评分：${String(grade)}（需要 0–5 或 again/hard/good）`);
  }
  let next: ReviewState | null = null;
  const meta = await updateMeta(id, (m) => {
    const prev = normalizeReview(m.review);
    next = q === null ? reviewWithState(prev, state) : scheduleReview(prev, q);
    m.review = next;
  });
  const result = next as ReviewState | null;
  if (!meta || !result) return null;
  await appendReviewLog({ at: result.lastReviewedAt || new Date().toISOString(), id: String(meta.id ?? id), state: result.state, grade: q });
  return {
    id: String(meta.id ?? id),
    state: result.state,
    count: result.count,
    lastReviewedAt: result.lastReviewedAt,
    ease: result.ease,
    intervalDays: result.intervalDays,
    reps: result.reps,
    dueAt: result.dueAt,
    lapses: result.lapses,
  };
}

/** Whether a video's next review is due at `now` (never-scheduled/legacy records count as due). */
export function reviewDue(raw: unknown, now: Date | string | number = Date.now()): boolean {
  return isDue(raw as Partial<ReviewState> | null | undefined, now);
}

export function summaryOf(meta: VideoMeta): VideoSummary {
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
    ease: review.ease,
    intervalDays: review.intervalDays,
    reps: review.reps,
    dueAt: review.dueAt,
    lapses: review.lapses,
    error: meta.error || null,
  };
}

export async function getVideo(id: string): Promise<VideoData | null> {
  const dir = videoDir(id);
  // All five artifacts live side by side: read them in parallel (a cold GET /video / job entry
  // would otherwise pay five serial round trips before any AI work starts).
  const [meta, transcript, summary, notes, cards] = await Promise.all([
    readJson<VideoMeta | null>(join(dir, 'meta.json'), null),
    readJson<Transcript | null>(join(dir, 'transcript.json'), null),
    readJson<SummaryFile | null>(join(dir, 'summary.json'), null),
    readJson<Notes | null>(join(dir, 'notes.json'), null),
    readJson<Card[]>(join(dir, 'cards.json'), []),
  ]);
  if (!meta) return null;
  return { meta, transcript, summary, notes, cards };
}

/**
 * Whole-object meta write, kept for compatibility. Serialized with the per-video lock, but
 * still replaces the entire document: prefer patchMeta/updateMeta for anything that runs
 * after an await, so edits made in the meantime are not lost.
 * @param {string} id
 * @param {VideoMeta} meta
 */
export async function writeMeta(id: string, meta: VideoMeta) {
  return withMetaLock(id, () => writeMetaUnlocked(id, meta));
}

export async function saveTranscript(id: string, transcript: Transcript) {
  await writeJson(join(videoDir(id), 'transcript.json'), transcript);
}

export async function saveSummary(id: string, summary: SummaryFile) {
  await writeJson(join(videoDir(id), 'summary.json'), summary);
}

export async function saveNotes(id: string, notes: Notes) {
  await writeJson(join(videoDir(id), 'notes.json'), notes);
}

export async function saveCards(id: string, cards: Card[]) {
  await writeJson(join(videoDir(id), 'cards.json'), cards);
}

export { clock } from '../shared/clock.ts';

export function timestampedText(segments: TranscriptSegment[], maxChars: number = 60000) {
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
export async function loadVideo(id: string): Promise<LoadedVideo | null> {
  const data = await getVideo(id);
  if (!data) return null;
  const dir = videoDir(id);
  const [quiz, chat] = await Promise.all([
    fs.readFile(join(dir, 'quiz.json'), 'utf8').then(JSON.parse, () => [] as QuizItem[]),
    fs.readFile(join(dir, 'chat.json'), 'utf8').then(JSON.parse, () => [] as ChatEntry[]),
  ]);
  return { ...data, quiz, chat };
}

export async function readQuiz(id: string): Promise<QuizItem[]> {
  try {
    return JSON.parse(await fs.readFile(join(videoDir(id), 'quiz.json'), 'utf8'));
  } catch {
    return [];
  }
}

export async function writeQuiz(id: string, quiz: QuizItem[]) {
  await writeJson(join(videoDir(id), 'quiz.json'), quiz);
}

export async function readChat(id: string): Promise<ChatEntry[]> {
  try {
    return JSON.parse(await fs.readFile(join(videoDir(id), 'chat.json'), 'utf8'));
  } catch {
    return [];
  }
}

export async function appendChat(id: string, entry: ChatEntry, max: number = 100) {
  // Read-modify-write under the per-video lock: two concurrent ask jobs (or a CLI run
  // plus a panel ask) must not overwrite each other's chat entry. Uses the same cross-
  // process .meta.lock as meta updates so a second process's append also serializes.
  return withMetaLock(id, async () => {
    const chat = await readChat(id);
    chat.push(entry);
    const out = chat.slice(-max);
    await writeJson(join(videoDir(id), 'chat.json'), out);
    return out;
  });
}

export async function writeVideoNotes(id: string, markdown: string) {
  const file = join(videoDir(id), 'notes.md');
  await atomicWrite(file, markdown);
  return file;
}

/** Write the SubRip transcript export (transcript.srt) next to the other per-video artifacts. */
export async function writeVideoTranscriptSrt(id: string, srt: string) {
  const file = join(videoDir(id), 'transcript.srt');
  await atomicWrite(file, srt);
  return file;
}

/** Read notes.md if present (empty string when absent). */
export async function readVideoNotes(id: string) {
  try {
    return await fs.readFile(join(videoDir(id), 'notes.md'), 'utf8');
  } catch {
    return '';
  }
}

/** Task result snapshot under exports/<safeId>-<action>.json (best effort; callers ignore failures). */
export async function writeExportSnapshot(id: string, action: string, result: unknown) {
  const dir = join(DATA_ROOT, 'exports');
  await fs.mkdir(dir, { recursive: true });
  await writeJson(join(dir, `${safeId(id || 'latest')}-${action}.json`), result);
}

/** Remove only the export snapshots owned by one video id (exact safeId + known action names). */
export async function cleanExportSnapshots(id: string) {
  try {
    const ex = join(DATA_ROOT, 'exports');
    const own = safeId(id);
    // Only the actions whose job result is actually written as an exports snapshot (see
    // SNAPSHOT_ACTIONS in routes/jobs.js). export/ask never write one, so they are not listed.
    const re = new RegExp(`^${own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(ingest|summary|notes|cards|quiz|learn)\\.json$`);
    for (const name of await fs.readdir(ex)) {
      if (!re.test(name)) continue;
      try {
        await fs.rm(join(ex, name), { force: true });
      } catch {}
    }
  } catch {}
}
