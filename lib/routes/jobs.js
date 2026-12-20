/** Job endpoints: start a video operation, poll it, cancel it, list or clear finished jobs. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../store.js';
import * as ops from '../ops.js';
import { jobs, jobConflict, startJob, compactJob } from '../jobs.js';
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
  const handler = JOB_HANDLERS[body.action];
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
  const job = startJob(body.action, params, (log, signal) =>
    handler(params, { settings, log, ctx, signal }).then(async (result) => {
      if (['ingest', 'summary', 'notes', 'cards', 'quiz', 'learn'].includes(body.action)) {
        try {
          await fs.mkdir(join(store.DATA_ROOT, 'exports'), { recursive: true });
          await store.writeJson(join(store.DATA_ROOT, 'exports', store.safeId(params.id || result?.id || 'latest') + '-' + body.action + '.json'), result);
        } catch {}
      }
      return result;
    })
  );
  json(res, 200, { ok: true, value: compactJob(job) });
  return;
}

export async function list({ req, res, url, settings, ctx }) {
  json(res, 200, { ok: true, value: [...jobs.values()].slice(-30).reverse().map(compactJob) });
  return;
}

export async function get({ req, res, url, settings, ctx }) {
  const job = jobs.get(url.searchParams.get('id') || '');
  if (!job) {
    json(res, 404, { ok: false, error: 'job not found' });
    return;
  }
  json(res, 200, { ok: true, value: { ...compactJob(job), logs: job.logs, result: job.result } });
  return;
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
  return;
}

export async function clear({ req, res, url, settings, ctx }) {
  for (const [k, j] of jobs) if (j.status !== 'running') jobs.delete(k);
  json(res, 200, { ok: true });
  return;
}
