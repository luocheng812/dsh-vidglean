/** Job endpoints: start a video operation, poll it, cancel it, list or clear finished jobs. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../../library/store.ts';
import * as ops from '../../ops.ts';
import { jobs, jobConflict, startJob, compactJob, clearFinishedJobs, listActiveOps } from '../../runtime/jobs.ts';
import type { JobDispatch, JobExecutor, JobLog, JobParams, JobProgressSetter, RuntimeJob } from '../../runtime/jobs.ts';
import { json, readBody } from '../http.ts';
import type { RouteContext } from '../http.ts';
import type { Settings, TaskContext } from '../../shared/types.ts';

type JobHandler = (params: JobParams, opts: ops.OpOptions) => Promise<unknown>;

const JOB_HANDLERS: Record<string, JobHandler> = {
  ingest: ops.opIngest,
  summary: ops.opSummary,
  notes: ops.opNotes,
  cards: ops.opCards,
  quiz: ops.opQuiz,
  ask: ops.opAsk,
  // Cross-video Q&A is read-only (no library writes) and has no video id/url; it is a job so the
  // panel can poll progress/logs and cancel it, but it is not listed in WRITE_ACTIONS (no conflict).
  'ask-all': ops.opAskAll,
  learn: ops.opLearn,
  export: ops.opExport,
  delete: ops.opDelete,
  // Rebuild the knowledge-base embedding index (derived data only; cancellable job).
  reindex: ops.opReindex,
};
/** Actions whose result is also written to exports/<id>-<action>.json and referenced by resultRef. ask-all is
 * deliberately absent: it has no video id (no per-video snapshot) and its result carries the full sources list. */
const SNAPSHOT_ACTIONS = new Set(['ingest', 'summary', 'notes', 'cards', 'quiz', 'learn']);
/** Actions that need the LLM service; a boot-time resume may race with service injection. ask / ask-all are
 * user-initiated only (never auto-resumed) and may answer from retrieval without an LLM call, so they are
 * not listed here (waitForLlm would needlessly delay a no-match ask-all). */
const LLM_ACTIONS = new Set(['summary', 'notes', 'cards', 'quiz', 'learn']);

/**
 * Wait briefly for the async llm/agentDefaultModel injection at plugin boot before a
 * resumed AI job starts. Never throws: if it times out the operation reports its normal
 * NO_LLM / NO_MODEL error and the job settles to status "error".
 */
async function waitForLlm(ctx: TaskContext | null | undefined, signal: AbortSignal | undefined, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!ctx?.llm?.stream && Date.now() < deadline && !signal?.aborted) {
    await new Promise<void>((r) => setTimeout(r, 100));
  }
}

/** Dependencies of jobExecutor(): settings/context getters plus the job record being updated. */
export interface JobExecutorDeps {
  getSettings: () => Promise<Settings>;
  getCtx: () => TaskContext | null | undefined;
  getJob?: (() => RuntimeJob | null | undefined) | undefined;
}

/**
 * Build the executor for one job action. Shared by POST /jobs and boot-time resume so a
 * resumed job performs exactly what a fresh one would (including the exports snapshot).
 * Returns null for unknown actions (own-property lookup only; prototype members must not match).
 */
export function jobExecutor(action: string, params: JobParams, { getSettings, getCtx, getJob }: JobExecutorDeps): JobExecutor | null {
  const handler = Object.hasOwn(JOB_HANDLERS, action) ? JOB_HANDLERS[action] : null;
  if (!handler) return null;
  return async (log: JobLog, signal: AbortSignal, setProgress: JobProgressSetter) => {
    if (LLM_ACTIONS.has(action)) await waitForLlm(getCtx(), signal);
    const ctx = getCtx();
    const settings = await getSettings();
    const result = await handler(params, { settings, log, ctx, signal, setProgress });
    if (SNAPSHOT_ACTIONS.has(action)) {
      try {
        const resultObj = result && typeof result === 'object' ? (result as { id?: unknown }) : null;
        const snapId = params.id || (typeof resultObj?.id === 'string' ? resultObj.id : '') || 'latest';
        await store.writeExportSnapshot(snapId, action, result);
        const job = getJob?.();
        if (job) job.resultRef = `exports/${store.safeId(snapId)}-${action}.json`;
      } catch {}
    }
    return result;
  };
}

/** Dependencies for createResumeDispatch(): live context/settings getters. */
export interface ResumeDispatchDeps {
  getCtx: () => TaskContext | null | undefined;
  getSettings: () => Promise<Settings>;
}

/**
 * Dispatch callback for recoverJobs/resumeJobs: maps an auto-resume whitelisted action to
 * an executor. getCtx is a live getter because the boot-time injected LLM proxy and the
 * bound DSH context are only valid once apply() finishes wiring them.
 */
export function createResumeDispatch({ getCtx, getSettings }: ResumeDispatchDeps): JobDispatch {
  return (action, params, rec) => jobExecutor(action, params, { getSettings, getCtx, getJob: () => rec });
}

export async function start({ req, res, settings, ctx }: RouteContext) {
  const body = await readBody(req);
  const action = typeof body['action'] === 'string' ? body['action'] : '';
  // Own-property lookup only: 'toString'/'constructor' must not resolve to Object.prototype members.
  const handler = Object.hasOwn(JOB_HANDLERS, action) ? JOB_HANDLERS[action] : null;
  if (!handler) {
    json(res, 400, { ok: false, error: 'unknown action' });
    return;
  }
  const params: JobParams = { ...body };
  delete params.action;
  const conflict = jobConflict(action, params);
  if (conflict) {
    json(res, 409, { ok: false, error: conflict, code: 'JOB_CONFLICT' });
    return;
  }
  let jobRef: RuntimeJob | null = null;
  const job = startJob(action, params, jobExecutor(action, params, { getSettings: async () => settings, getCtx: () => ctx, getJob: () => jobRef })!);
  jobRef = job;
  json(res, 200, { ok: true, value: compactJob(job) });
}

export async function list({ res }: RouteContext) {
  // Tool-side active ops (vidglean tool learn/summary/...) are not persistent jobs but are running
  // work: include them as read-only synthetic rows so the task history / storage-clean refusal is visible.
  const active = listActiveOps().map((op) => ({ ...op, synthetic: true }));
  const sorted = [...active, ...jobs.values()].sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
  json(res, 200, { ok: true, value: sorted.slice(0, 30).map((j) => ('synthetic' in j ? { ...compactJob(j), synthetic: true } : compactJob(j))) });
}

export async function get({ res, url }: RouteContext) {
  const job = jobs.get(url.searchParams.get('id') || '');
  if (!job) {
    json(res, 404, { ok: false, error: 'job not found' });
    return;
  }
  let result: unknown = job.result;
  // After a restart only a small inline result survives; larger results live in the
  // exports/ snapshot (same id/action) and are read back on demand.
  if (result == null && job.resultRef) {
    try {
      const dir = join(store.DATA_ROOT, 'exports');
      const file = join(store.DATA_ROOT, String(job.resultRef));
      if (file.startsWith(dir + (process.platform === 'win32' ? '\\' : '/')) || file.startsWith(`${dir}/`)) {
        result = JSON.parse(await fs.readFile(file, 'utf8'));
      }
    } catch {}
  }
  json(res, 200, { ok: true, value: { ...compactJob(job), logs: job.logs, result, resultRef: job.resultRef || null } });
}

export async function cancel({ req, res }: RouteContext) {
  const body = await readBody(req);
  const job = jobs.get(String(body['id'] || ''));
  if (!job) {
    json(res, 404, { ok: false, error: 'job not found' });
    return;
  }
  if (job.status !== 'running') {
    json(res, 200, { ok: true, value: compactJob(job) });
    return;
  }
  try {
    job.controller?.abort();
  } catch {}
  // Cooperative: the running operation observes the signal and settles shortly; poll /job.
  json(res, 200, { ok: true, value: { ...compactJob(job), cancelling: true } });
}

export async function clear({ res }: RouteContext) {
  const removed = clearFinishedJobs();
  json(res, 200, { ok: true, value: { removed } });
}
