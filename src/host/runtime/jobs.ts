/** Persistent video job registry: start, progress, cancel, prune, conflict mutex, and restart recovery. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../library/store.ts';
import * as yt from '../media/youtube.ts';
import { errorLike } from '../shared/errors.ts';
import type { Job, JobError, JobProgress } from '../shared/types.ts';

/** Parameters accepted by an operation (HTTP body, tool args or a persisted job record). */
export interface JobParams {
  id?: string | undefined;
  url?: string | undefined;
  input?: string | undefined;
  ids?: string[] | undefined;
  question?: string | undefined;
  topK?: number | undefined;
  perVideo?: number | undefined;
  platform?: string | undefined;
  tag?: string | undefined;
  collection?: string | undefined;
  force?: boolean | undefined;
  keepMedia?: boolean | undefined;
  page?: number | undefined;
  includeTranscript?: boolean | undefined;
  includeChat?: boolean | undefined;
  overwrite?: boolean | undefined;
  dir?: string | undefined;
  action?: string | undefined;
  query?: string | undefined;
  tags?: string | undefined;
  asrModel?: string | undefined;
  lang?: string | undefined;
  [key: string]: unknown;
}
export type JobLog = (m: string) => void;
export type JobProgressSetter = (p: JobProgress) => void;
export type JobExecutor = (log: JobLog, signal: AbortSignal, setProgress: JobProgressSetter) => Promise<unknown> | unknown;
/** A persisted job loaded from disk: the shared Job shape plus legacy extra record fields. */
export type RuntimeJob = Job & { params: JobParams } & Record<string, unknown>;
export type JobDispatch = (action: string, params: JobParams, rec: RuntimeJob) => JobExecutor | null | undefined;

/** A running job or tool-side active op mapped to the conflict-check shape. */
export interface RunningOperation {
  action: string;
  params: JobParams;
}

/** Map of persisted/in-memory jobs by id. */
export const jobs = new Map<string, RuntimeJob>();

/**
 * In-process active operations started outside the persistent job queue — notably Agent tool calls
 * (vidglean action=learn / summary / ...), which await ops directly instead of startJob(). They
 * must still be visible to conflict checks, findRunningJobFor and hasRunningJobs (storage clean)
 * so a long tool-side ASR/LLM run is not clobbered by an HTTP job or a delete/clean request.
 * Entries are {action, params} with the same shape jobConflict/jobTargetKey expect.
 */
const activeOps = new Map<string, { action: string; params: JobParams; startedAt: string }>();
let activeOpSeq = 0;
/** Register a tool-side operation for the duration of `fn`; returns its release function. */
export function beginActiveOp(action: string, params: JobParams = {}): () => void {
  const key = `tool-${++activeOpSeq}`;
  activeOps.set(key, { action, params: params || {}, startedAt: nowIso() });
  return () => {
    activeOps.delete(key);
  };
}
/** Running jobs + tool-side active ops, in the {action, params} shape conflict checks consume. */
function runningOperations(): RunningOperation[] {
  const out: RunningOperation[] = [];
  for (const j of jobs.values()) if (j.status === 'running') out.push({ action: j.action, params: j.params || {} });
  for (const o of activeOps.values()) out.push({ action: o.action, params: o.params });
  return out;
}
const MAX_SETTLED = 50;
const MAX_JOBS = 100;
/** Settled jobs older than this are dropped (file included) — keeps the panel/disk bounded over months. */
export const MAX_SETTLED_AGE_MS = 30 * 24 * 3600 * 1000;
// Mutating actions that take the per-video write mutex. `reindex` is a GLOBAL writer: it rebuilds
// every video's derived embedding cache, so it excludes all other writers (and another reindex)
// regardless of target, while read-only jobs (ask-all) may still run alongside it.
const WRITE_ACTIONS = new Set(['ingest', 'summary', 'notes', 'cards', 'quiz', 'ask', 'learn', 'export', 'delete', 'reindex']);
export const JOBS_DIR = join(store.DATA_ROOT, 'jobs');

function nowIso() {
  return new Date().toISOString();
}

function safeFilePart(id: string | number) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** Path of the persisted record for a job id. */
export function jobFile(id: string | number) {
  return join(JOBS_DIR, `${safeFilePart(id)}.json`);
}

/** Serialize a job for disk: omit the controller and the (possibly large) result. */
export function jobRecord(job: Job) {
  const result = job.result == null ? null : JSON.stringify(job.result).length > 64 * 1024 ? null : job.result;
  return {
    schema: 1,
    id: job.id,
    ownerPid: job.ownerPid ?? null,
    action: job.action,
    params: job.params,
    status: job.status,
    logs: job.logs.slice(-200),
    result,
    resultRef: job.resultRef || null,
    error: job.error,
    progress: job.progress || null,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt || job.startedAt,
    finishedAt: job.finishedAt,
  };
}

let writeChain: Promise<unknown> = Promise.resolve();
/** Wait for all queued job-file writes and deletes to finish (tests and graceful shutdown). */
export function flushJobWrites() {
  return writeChain;
}
/** Best-effort atomic persistence (serialized so concurrent updates never clobber each other). */
export function persistJob(job: Job) {
  try {
    const record = jobRecord(job);
    writeChain = writeChain
      .then(async () => {
        await fs.mkdir(JOBS_DIR, { recursive: true });
        await store.atomicWrite(jobFile(job.id), JSON.stringify(record, null, 2));
      })
      .catch(() => {});
  } catch {}
  return writeChain;
}

function settleState(job: Job) {
  // The job may already have been pruned while its status was being set (a busy runner can
  // finish many jobs at once). A dropped job must not persist itself back to disk.
  if (!jobs.has(job.id)) return;
  job.updatedAt = job.finishedAt || nowIso();
  persistJob(job);
  pruneJobs();
}

function dropJob(j: Job) {
  jobs.delete(j.id);
  // Serialize the delete on the same write chain as persistJob: a settle-time write that
  // was queued just before pruning must not land AFTER the rm and resurrect the file
  // (CI flake: "pruned files=58" on ubuntu Node 24; 55 jobs + 1 blocker = 56 at most).
  writeChain = writeChain.then(() => fs.rm(jobFile(j.id), { force: true })).catch(() => {});
}

function pruneJobs() {
  // Age-based pruning first: settled jobs older than 30 days go (never running).
  const cutoff = Date.now() - MAX_SETTLED_AGE_MS;
  for (const j of [...jobs.values()]) {
    if (j.status === 'running') continue;
    const t = Date.parse(String(j.finishedAt || j.startedAt || ''));
    if (Number.isFinite(t) && t < cutoff) dropJob(j);
  }
  if (jobs.size >= MAX_JOBS) {
    // Same teardown path as the age/settled pruning: dropJob also removes the on-disk
    // record (serialized on the write chain) so it cannot be resurrected by recoverJobs.
    for (const j of [...jobs.values()]) {
      if (jobs.size < MAX_JOBS) break;
      if (j.status !== 'running') dropJob(j);
    }
  }
  // A status transition and its finishedAt are set in the same microtask; guard against
  // pruning a job whose finalizer has not run yet (its late persist would resurrect the file).
  const settled = [...jobs.values()].filter((j) => j.status !== 'running' && j.finishedAt);
  if (settled.length <= MAX_SETTLED) return;
  settled.sort((a, b) => String(a.finishedAt || a.startedAt).localeCompare(String(b.finishedAt || b.startedAt)));
  for (const j of settled.slice(0, settled.length - MAX_SETTLED)) dropJob(j);
}

/** Create a monotonically unique, sortable job id (date-time + random suffix). */
function newJobId() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `job-${stamp}-${Math.random().toString(16).slice(2, 8)}`;
}

/**
 * Run a job's executor and settle its state. Shared by startJob (new job) and resumeJob.
 */
function runJob(job: RuntimeJob, fn: JobExecutor) {
  const controller = new AbortController();
  const signal = controller.signal;
  job.controller = controller;
  let logDirty = false;
  const log = (m: string) => {
    job.logs.push(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${m}`);
    if (job.logs.length > 200) job.logs.shift();
    logDirty = true;
  };
  const progress = (p: JobProgress) => {
    if (!p || typeof p !== 'object') return;
    job.progress = { ...(p.mode ? p : { mode: 'indeterminate' }), ...p, updatedAt: nowIso() };
    job.updatedAt = nowIso();
  };
  const logFlush = setInterval(() => {
    if (!logDirty) return;
    logDirty = false;
    persistJob(job);
  }, 500);
  if (logFlush.unref) logFlush.unref();
  Promise.resolve()
    .then(() => fn(log, signal, progress))
    .then((result: unknown) => {
      job.result = result ?? null;
      job.status = 'done';
      job.finishedAt = nowIso(); // set together with the status transition (see pruneJobs comment)
    })
    .catch((e: unknown) => {
      job.error = { message: String(errorLike(e).message || e), code: errorLike(e).code ? String(errorLike(e).code) : null };
      job.status = signal?.aborted ? 'cancelled' : 'error';
      job.finishedAt = nowIso();
    })
    .finally(() => {
      clearInterval(logFlush);
      settleState(job);
    });
  return job;
}

/** Start a new persistent job and run its executor. */
export function startJob(action: string, params: JobParams, fn: JobExecutor): RuntimeJob {
  pruneJobs();
  const id = newJobId();
  const job: RuntimeJob = {
    id,
    ownerPid: process.pid,
    action,
    params,
    status: 'running',
    logs: [],
    result: null,
    error: null,
    startedAt: nowIso(),
    updatedAt: nowIso(),
    finishedAt: null,
    progress: { mode: 'indeterminate', phase: '', updatedAt: nowIso() },
  };
  jobs.set(id, job);
  persistJob(job);
  return runJob(job, fn);
}

/** The fields compactJob() needs from a job or an active-op row. */
export interface JobView {
  id: string;
  action: string;
  params: JobParams;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  error: JobError | null;
  progress?: JobProgress | null | undefined;
  logs?: string[] | undefined;
}

/** Public (compact) job shape for HTTP responses: excludes params/log internals. */
export function compactJob(job: JobView) {
  return {
    id: job.id,
    action: job.action,
    params: job.params,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error,
    progress: job.progress || null,
    logs: (job.logs || []).slice(-30),
  };
}

/**
 * Actions that are safe to auto-resume after a host restart: they only write derived
 * artifacts (summary / notes / cards / quiz / notes.md export) and can be overwritten
 * by re-running. ask appends to the chat history (non-idempotent); ingest/learn may
 * re-download media and rerun ASR; delete is destructive — those stay "interrupted"
 * and are left for the user to resubmit.
 */
export const AUTO_RESUME_ACTIONS = new Set(['summary', 'notes', 'cards', 'quiz', 'export']);

/** Error code recorded when a persisted running job cannot be resumed. */
export const JOB_INTERRUPTED = 'JOB_INTERRUPTED';

/** Does a persisted job record carry the params its action needs to be resumed? */
function resumableParams(action: string, params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return false;
  if (action === 'export' || action === 'summary' || action === 'notes' || action === 'cards' || action === 'quiz') {
    return typeof (params as JobParams).id === 'string' && ((params as JobParams).id ?? '').trim().length > 0;
  }
  return false;
}

/** Append a resume line to a job record without exceeding the 200-line log budget. */
function markResumed(rec: RuntimeJob) {
  rec.logs = Array.isArray(rec.logs) ? rec.logs : [];
  rec.logs.push(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] 重启后自动恢复`);
  if (rec.logs.length > 200) rec.logs = rec.logs.slice(-200);
  rec.status = 'running';
  rec.error = null;
  rec.finishedAt = null;
  rec.result = null;
  rec.resultRef = null;
  rec.progress = null;
  rec.ownerPid = process.pid;
  rec.updatedAt = nowIso();
  return rec;
}

/**
 * True when a persisted job record is owned by a different, still-live process (EPERM means the pid
 * exists but belongs to another user). Our own pid is NOT a foreign owner: a crashed previous run may
 * have reused it, so the record stays eligible for recovery. A missing/invalid pid is likewise not live.
 */
function liveForeignOwner(pid: unknown): boolean {
  const n = typeof pid === 'number' ? pid : NaN;
  if (!Number.isInteger(n) || n <= 0 || n === process.pid) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (e: unknown) {
    return errorLike(e).code === 'EPERM';
  }
}

/** Options accepted by recoverJobs(). */
export interface RecoverJobsOptions {
  resume?: boolean;
  dispatch?: JobDispatch | null;
}

/**
 * Load persisted job history after a restart and optionally resume safe jobs.
 *
 * With a dispatch callback (the default; resume:false disables it) auto-resumable jobs
 * run again under their ORIGINAL job id and file; everything else
 * (ask, ingest, learn, delete, unknown/malformed actions) stays interrupted. Corrupt
 * records are skipped, and jobs already present in this process are never re-enqueued.
 * A running record whose ownerPid is another still-live process belongs to that process and is
 * skipped entirely (not resumed, not interrupted, not put in this process's map; its file is left
 * as-is). Missing/own/dead ownerPid is treated as crashed and recovered as below.
 * Without a dispatch callback, running jobs are simply marked interrupted (JOB_INTERRUPTED).
 *
 * dispatch is called as dispatch(action, params, rec) and must return an executor
 * (or null); the same rec object is inserted into jobs so resume dispatch can update
 * resultRef on it after the run.
 * @returns how many persisted running records were handled (interrupted or resumed)
 */
export async function recoverJobs({ resume = true, dispatch = null }: RecoverJobsOptions = {}): Promise<number> {
  let names: string[] = [];
  try {
    names = await fs.readdir(JOBS_DIR);
  } catch {
    return 0;
  }
  let changed = 0;
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    let rec: RuntimeJob;
    try {
      const raw: unknown = JSON.parse(await fs.readFile(join(JOBS_DIR, name), 'utf8'));
      if (!raw || typeof raw !== 'object') continue;
      rec = raw as RuntimeJob;
    } catch {
      continue;
    }
    if (!rec || !rec.id || jobs.has(rec.id)) continue;
    if (rec.status === 'running') {
      // A running record owned by ANOTHER live process is not a crash: that process is still
      // executing it. Leave the record untouched on disk and out of this process's job map so a
      // second host window neither double-runs nor interrupts it. A missing ownerPid (legacy record),
      // our own pid (reused after a crash), or a dead pid all fall through to the original logic.
      if (liveForeignOwner(rec.ownerPid)) continue;
      let fn: JobExecutor | null = null;
      let resumeError = '';
      if (resume && AUTO_RESUME_ACTIONS.has(rec.action) && resumableParams(rec.action, rec.params) && typeof dispatch === 'function') {
        try {
          fn = dispatch(rec.action, rec.params, rec) ?? null;
        } catch (e: unknown) {
          resumeError = String(errorLike(e).message || e);
        }
        if (typeof fn !== 'function') {
          fn = null;
          if (!resumeError) resumeError = '没有可用的任务执行器';
        }
      } else if (resume && AUTO_RESUME_ACTIONS.has(rec.action) && !resumableParams(rec.action, rec.params)) {
        resumeError = '重启恢复失败：任务参数缺失或不完整';
      } else if (resume && typeof dispatch === 'function' && !AUTO_RESUME_ACTIONS.has(rec.action)) {
        resumeError = `重启后未自动恢复：${String(rec.action)}`;
      }
      changed++;
      if (fn) {
        // Keep the original record (id, params, startedAt, logs) and mark it running again.
        rec.controller = undefined;
        markResumed(rec);
        jobs.set(rec.id, rec);
        try {
          await store.atomicWrite(jobFile(rec.id), JSON.stringify(jobRecord(rec), null, 2));
        } catch {}
        // Log the resume line before the executor starts (visible immediately in GET /job).
        runJob(rec, fn);
      } else {
        rec.status = 'interrupted';
        rec.error = { code: JOB_INTERRUPTED, message: resumeError || '插件进程重启，任务中断；可重新提交' };
        rec.finishedAt = nowIso();
        rec.progress = null;
        try {
          await store.atomicWrite(jobFile(rec.id), JSON.stringify(jobRecord(rec), null, 2));
        } catch {}
        jobs.set(rec.id, rec);
      }
    } else {
      jobs.set(rec.id, rec);
    }
  }
  pruneJobs();
  return changed;
}

/** Boot-time entry point: recover persisted history and auto-resume safe jobs using `dispatch(action, params) => executor`. */
export async function resumeJobs(opts: RecoverJobsOptions = {}): Promise<number> {
  return recoverJobs({ ...opts, resume: true });
}

/**
 * Stable conflict key for a running job's target: a normalized video id when it can be derived
 * synchronously from an explicit id or URL (YouTube watch/youtu.be/shorts/live, Bilibili BV / ?p=,
 * generic URL normalized by extracting tracking params), otherwise the raw URL string.
 * jobConflict used to compare only the raw URL string, so youtu.be/X and watch?v=X (same video)
 * were not considered conflicting.
 */
export function jobTargetKey(params: JobParams = {}): string {
  const id = typeof params?.id === 'string' ? params.id.trim() : '';
  if (id) return `id:${id}`;
  const raw = typeof params?.url === 'string' ? params.url.trim() : typeof params?.input === 'string' ? params.input.trim() : '';
  if (!raw) return '';
  try {
    if (raw.startsWith('BV') || /bilibili\.com|b23\.tv|bili2233\.cn|\/video\/BV/i.test(raw)) {
      const bv = raw.match(/BV[0-9A-Za-z]{10}/);
      if (bv) {
        const page = raw.match(/[?&]p=(\d+)/);
        return `id:${bv[0]}-p${page ? Number(page[1]) || 1 : 1}`;
      }
    }
    const ytId = yt.extractId(raw);
    if (ytId) return `id:yt-${ytId}`;
    if (/^https?:\/\//i.test(raw)) {
      const gid = yt.extractUrlId(raw);
      if (gid) return `id:${gid}`;
    }
  } catch {}
  return `url:${raw}`;
}

/**
 * A Bilibili URL that cannot be mapped to a local id synchronously (b23.tv short links, av####):
 * those are resolved to a BV id only after a network call in the adapter. Until then the running
 * job's key is a generic web-* hash, so per-video conflict checks must be conservative for every
 * Bilibili target while such a job is running (otherwise delete could rm a directory mid-ingest).
 */
function isUnresolvedBilibiliUrl(params: JobParams): boolean {
  const raw = typeof params?.url === 'string' ? params.url : typeof params?.input === 'string' ? params.input : '';
  if (!raw) return false;
  if (!/b23\.tv|bili2233\.cn|bilibili\.com/i.test(raw)) return false;
  return !/BV[0-9A-Za-z]{10}/.test(raw);
}

/**
 * Central per-video job mutex. Returns a user-facing conflict message, or null when the
 * job may start. Mutating jobs are serialized per video id / input URL; deleting is refused
 * while every job (read or write) still targets that video.
 */
export function jobConflict(action: string, params: JobParams = {}): string | null {
  const running = runningOperations();
  const targetId = typeof params.id === 'string' && params.id ? params.id : null;
  const key = jobTargetKey(params);
  // Conservative Bilibili guard for short links / av ids whose BV id is not known synchronously.
  // A target can carry its BV id either in params.id or in params.url (learn/ingest get a URL), so
  // "is this a Bilibili target" must be decided from both, using jobTargetKey for URLs.
  const newIsBiliUnresolved = isUnresolvedBilibiliUrl(params);
  const targetKeyIsBili = /^id:BV/i.test(key || '');
  const targetsBilibili = /^BV/i.test(targetId || '') || targetKeyIsBili || newIsBiliUnresolved;
  const unresolvedBiliBusy = targetsBilibili ? running.find((j) => isUnresolvedBilibiliUrl(j.params)) : null;
  if (unresolvedBiliBusy && WRITE_ACTIONS.has(action)) return `有一个 B 站短链/av 链接任务正在运行（${unresolvedBiliBusy.action}），无法确认是否指向同一视频；请等它结束或先取消`;
  // A new short-link job while a Bilibili-targeted write is running: block per-video writers too.
  // The running target may be a {url} job (no params.id), so look at its normalized key as well.
  if (newIsBiliUnresolved && WRITE_ACTIONS.has(action)) {
    const biliBusy = running.find((j) => WRITE_ACTIONS.has(j.action) && (/^BV/i.test(String(j.params?.id || '')) || /^id:BV/i.test(jobTargetKey(j.params || {}))));
    if (biliBusy) return `该视频已有任务在运行（${biliBusy.action}），请等待其完成或先取消`;
  }
  // Global write lock for reindex: a running rebuild owns every video's embedding cache, so no
  // other writer (including another reindex) may start; read-only ask-all is not in WRITE_ACTIONS.
  const reindexing = running.find((j) => j.action === 'reindex');
  if (reindexing && WRITE_ACTIONS.has(action)) return '检索索引正在重建，请等待其完成或先取消后再执行其它写入任务';
  if (action === 'reindex') {
    const busy = running.find((j) => WRITE_ACTIONS.has(j.action));
    if (busy) return `检索索引重建需要独占写入：${busy.action} 任务正在运行，请等待其完成或先取消`;
  }
  // import-pack registers the manifest's target ids once known: every writer on those ids is
  // blocked, and a new per-video writer cannot start while that pack is being imported.
  const packIds = Array.isArray(params?.ids) ? params.ids.map(String) : [];
  if (action === 'import-pack' && packIds.length) {
    const busy = running.find((j) => {
      if (j.action === 'import-pack') return true; // serialise pack imports
      if (j.params?.id && packIds.includes(String(j.params.id))) return true;
      const jk = jobTargetKey(j.params || {});
      return jk.startsWith('id:') && packIds.includes(jk.slice(3));
    });
    if (busy) return `该知识包要导入的视频有任务正在运行（${busy.action}），请等它结束或取消后再导入`;
  }
  if (action === 'delete' && targetId) {
    const busy = running.find((j) => {
      if (j.params?.id === targetId) return true;
      if (j.action === 'import-pack' && Array.isArray(j.params?.ids) && j.params.ids.includes(targetId)) return true;
      // an ingest/learn job started from a URL has no params.id yet: resolve its URL to the
      // same stable id so deleting the video while it is downloading is refused.
      const jk = jobTargetKey(j.params || {});
      return jk.startsWith('id:') && (jk === `id:${targetId}` || jk === targetId);
    });
    if (busy) return `该视频还有任务正在运行（${busy.action}），请等它结束或取消后再删除`;
  }
  if (WRITE_ACTIONS.has(action)) {
    const busy = running.find((j) => {
      if (j.action === 'import-pack' && targetId && Array.isArray(j.params?.ids) && j.params.ids.includes(targetId)) return true;
      return WRITE_ACTIONS.has(j.action) && ((key && jobTargetKey(j.params || {}) === key) || (targetId && j.params?.id === targetId));
    });
    if (busy) return `该视频已有任务在运行（${busy.action}），请等待其完成或先取消`;
  }
  return null;
}

/** Query helpers so callers do not poke the Map directly. */
export function hasRunningJobs(): boolean {
  if (activeOps.size) return true;
  for (const j of jobs.values()) if (j.status === 'running') return true;
  return false;
}

/** One tool-side active op row (GET /jobs shows it beside persistent jobs). */
export interface ActiveOp {
  id: string;
  action: string;
  params: JobParams;
  status: 'running';
  startedAt: string;
  finishedAt: null;
  error: null;
  progress: null;
  logs: string[];
}

/** Active tool-side operations in the compact job shape, so GET /jobs can show them beside jobs. */
export function listActiveOps(): ActiveOp[] {
  const out: ActiveOp[] = [];
  for (const [id, op] of activeOps) {
    out.push({ id, action: op.action, params: op.params, status: 'running', startedAt: op.startedAt, finishedAt: null, error: null, progress: null, logs: [] });
  }
  return out;
}

/** Is a running job (optionally excluding some actions) targeting this video id? */
export function findRunningJobFor(id: string, { excludeActions = [] }: { excludeActions?: string[] } = {}): RunningOperation | null {
  for (const j of runningOperations()) {
    if (excludeActions.includes(j.action)) continue;
    if (j.params?.id === id) return j;
    // import-pack registers the manifest target ids; a running import blocks per-video work too.
    if (Array.isArray(j.params?.ids) && j.params.ids.includes(id)) return j;
    // URL-started ingest/learn jobs carry no params.id; compare the normalized target key.
    const jk = jobTargetKey(j.params || {});
    if (jk && jk === `id:${id}`) return j;
    // Bilibili short links / av ids are resolved to a BV id only after a network call: be conservative.
    if (/^BV/i.test(id) && isUnresolvedBilibiliUrl(j.params)) return j;
  }
  return null;
}

export function clearFinishedJobs() {
  let removed = 0;
  for (const [k, j] of jobs) {
    if (j.status === 'running') continue;
    jobs.delete(k);
    removed++;
    // Same write-chain ordering as dropJob: never let a queued persistence write follow the rm.
    writeChain = writeChain.then(() => fs.rm(jobFile(k), { force: true })).catch(() => {});
  }
  return removed;
}
