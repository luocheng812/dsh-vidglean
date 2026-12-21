/** Persistent video job registry: start, progress, cancel, prune, conflict mutex, and restart recovery. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../library/store.js';

/** @typedef {{ id: string, action: string, params: any, status: string, logs: string[], result: any, resultRef?: string | null, error: {message: string, code: string|null}|null, startedAt: string, updatedAt?: string, finishedAt: string|null, progress: any, controller?: AbortController }} Job */

/** @type {Map<string, Job>} */
export const jobs = new Map();
const MAX_SETTLED = 50;
const MAX_JOBS = 100;
/** Settled jobs older than this are dropped (file included) — keeps the panel/disk bounded over months. */
export const MAX_SETTLED_AGE_MS = 30 * 24 * 3600 * 1000;
const WRITE_ACTIONS = new Set(['ingest', 'summary', 'notes', 'cards', 'quiz', 'ask', 'learn', 'export', 'delete']);
export const JOBS_DIR = join(store.DATA_ROOT, 'jobs');

function nowIso() {
  return new Date().toISOString();
}

function safeFilePart(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** Path of the persisted record for a job id. */
export function jobFile(id) {
  return join(JOBS_DIR, safeFilePart(id) + '.json');
}

/** Serialize a job for disk: omit the controller and the (possibly large) result. */
export function jobRecord(job) {
  const result = job.result == null ? null : JSON.stringify(job.result).length > 64 * 1024 ? null : job.result;
  return {
    schema: 1,
    id: job.id,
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

let writeChain = Promise.resolve();
/** Wait for all queued job-file writes and deletes to finish (tests and graceful shutdown). */
export function flushJobWrites() {
  return writeChain;
}
/** Best-effort atomic persistence (serialized so concurrent updates never clobber each other). */
export function persistJob(job) {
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

function settleState(job) {
  // The job may already have been pruned while its status was being set (a busy runner can
  // finish many jobs at once). A dropped job must not persist itself back to disk.
  if (!jobs.has(job.id)) return;
  job.updatedAt = job.finishedAt || nowIso();
  persistJob(job);
  pruneJobs();
}

function dropJob(j) {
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
    for (const j of [...jobs.values()]) {
      if (jobs.size < MAX_JOBS) break;
      if (j.status !== 'running') jobs.delete(j.id);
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
  const p = (n) => String(n).padStart(2, '0');
  const stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  return 'job-' + stamp + '-' + Math.random().toString(16).slice(2, 8);
}

/**
 * @param {string} action
 * @param {any} params
 * @param {(log: (m: string) => void, signal: AbortSignal, progress: (p: any) => void) => Promise<any>} fn
 */
export function startJob(action, params, fn) {
  pruneJobs();
  const id = newJobId();
  const controller = new AbortController();
  const signal = controller.signal;
  /** @type {Job} */
  const job = {
    id,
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
    controller,
  };
  jobs.set(id, job);
  persistJob(job);
  let logDirty = false;
  const log = (m) => {
    job.logs.push('[' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + '] ' + m);
    if (job.logs.length > 200) job.logs.shift();
    logDirty = true;
  };
  const progress = (p) => {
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
    .then((result) => {
      job.result = result ?? null;
      job.status = 'done';
      job.finishedAt = nowIso(); // set together with the status transition (see pruneJobs comment)
    })
    .catch((e) => {
      job.error = { message: String(e?.message || e), code: e?.code || null };
      job.status = signal?.aborted ? 'cancelled' : 'error';
      job.finishedAt = nowIso();
    })
    .finally(() => {
      clearInterval(logFlush);
      settleState(job);
    });
  return job;
}

/** Public (compact) job shape for HTTP responses: excludes params/log internals. */
export function compactJob(job) {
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
 * Load persisted job history after a restart. Running jobs become "interrupted"
 * (never resumed: downloads/ASR/LLM are not idempotent). Corrupt records are skipped.
 */
export async function recoverJobs() {
  let names = [];
  try {
    names = await fs.readdir(JOBS_DIR);
  } catch {
    return 0;
  }
  let changed = 0;
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    let rec;
    try {
      rec = JSON.parse(await fs.readFile(join(JOBS_DIR, name), 'utf8'));
    } catch {
      continue;
    }
    if (!rec || !rec.id || jobs.has(rec.id)) continue;
    if (rec.status === 'running') {
      rec.status = 'interrupted';
      rec.error = { code: 'JOB_INTERRUPTED', message: '插件进程重启，任务中断；可重新提交' };
      rec.finishedAt = nowIso();
      rec.progress = null;
      changed++;
      try {
        await store.atomicWrite(jobFile(rec.id), JSON.stringify(jobRecord(rec), null, 2));
      } catch {}
    }
    jobs.set(rec.id, rec);
  }
  pruneJobs();
  return changed;
}

/**
 * Central per-video job mutex. Returns a user-facing conflict message, or null when the
 * job may start. Mutating jobs are serialized per video id / input URL; deleting is refused
 * while any job (read or write) still targets that video.
 */
export function jobConflict(action, params = {}) {
  const running = [...jobs.values()].filter((j) => j.status === 'running');
  const targetId = typeof params.id === 'string' && params.id ? params.id : null;
  if (action === 'delete' && targetId) {
    const busy = running.find((j) => j.params?.id === targetId);
    if (busy) return '该视频还有任务正在运行（' + busy.action + '），请等它结束或取消后再删除';
  }
  if (WRITE_ACTIONS.has(action)) {
    const busy = running.find(
      (j) =>
        WRITE_ACTIONS.has(j.action) &&
        ((targetId && j.params?.id === targetId) ||
          (typeof params.input === 'string' && params.input && j.params?.input === params.input) ||
          (typeof params.url === 'string' && params.url && j.params?.url === params.url))
    );
    if (busy) return '该视频已有任务在运行（' + busy.action + '），请等待其完成或先取消';
  }
  return null;
}

/** Query helpers so callers do not poke the Map directly. */
export function hasRunningJobs() {
  for (const j of jobs.values()) if (j.status === 'running') return true;
  return false;
}

/** Is any running job (optionally excluding some actions) targeting this video id? */
export function findRunningJobFor(id, { excludeActions = [] } = {}) {
  for (const j of jobs.values()) {
    if (j.status !== 'running' || j.params?.id !== id) continue;
    if (excludeActions.includes(j.action)) continue;
    return j;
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
