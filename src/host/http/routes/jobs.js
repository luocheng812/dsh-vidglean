/** Job endpoints: start a video operation, poll it, cancel it, list or clear finished jobs. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../../library/store.js';
import * as ops from '../../ops.js';
import { jobs, jobConflict, startJob, compactJob, clearFinishedJobs } from '../../runtime/jobs.js';
import { json, readBody } from '../http.js';

const JOB_HANDLERS = {
  ingest: ops.opIngest,
  summary: ops.opSummary,
  notes: ops.opNotes,
  cards: ops.opCards,
  quiz: ops.opQuiz,
  ask: ops.opAsk,
  learn: ops.opLearn,
  export: ops.opExport,
  delete: ops.opDelete,
};

export async function start({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  // Own-property lookup only: 'toString'/'constructor' must not resolve to Object.prototype members.
  const handler = Object.hasOwn(JOB_HANDLERS, body.action) ? JOB_HANDLERS[body.action] : null;
  if (!handler) {
    json(res, 400, { ok: false, error: 'unknown action' });
    return;
  }
  const params = { ...body };
  delete params.action;
  const conflict = jobConflict(body.action, params);
  if (conflict) {
    json(res, 409, { ok: false, error: conflict, code: 'JOB_CONFLICT' });
    return;
  }
  /** @type {any} */
  let jobRef = null;
  const job = startJob(body.action, params, async (log, signal, setProgress) => {
    const result = await handler(params, { settings, log, ctx, signal, setProgress });
    if (['ingest', 'summary', 'notes', 'cards', 'quiz', 'learn'].includes(body.action)) {
      try {
        const snapId = params.id || result?.id || 'latest';
        await store.writeExportSnapshot(snapId, body.action, result);
        if (jobRef) jobRef.resultRef = `exports/${store.safeId(snapId)}-${body.action}.json`;
      } catch {}
    }
    return result;
  });
  jobRef = job;
  json(res, 200, { ok: true, value: compactJob(job) });
}

export async function list({ req, res, url, settings, ctx }) {
  const sorted = [...jobs.values()].sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
  json(res, 200, { ok: true, value: sorted.slice(0, 30).map(compactJob) });
}

export async function get({ req, res, url, settings, ctx }) {
  const job = jobs.get(url.searchParams.get('id') || '');
  if (!job) {
    json(res, 404, { ok: false, error: 'job not found' });
    return;
  }
  let result = job.result;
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

export async function cancel({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  const job = jobs.get(String(body.id || ''));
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

export async function clear({ req, res, url, settings, ctx }) {
  const removed = clearFinishedJobs();
  json(res, 200, { ok: true, value: { removed } });
}
