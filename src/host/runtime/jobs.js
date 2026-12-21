/** In-memory video job registry: start, prune, compact, and the per-video conflict mutex. */

export const jobs = new Map();
let jobSeq = 0;
const MAX_JOBS = 100;
const WRITE_ACTIONS = new Set(['ingest', 'summary', 'notes', 'cards', 'quiz', 'ask', 'learn', 'export', 'delete']);
function pruneJobs() {
  if (jobs.size < MAX_JOBS) return;
  // Drop oldest finished jobs first; never evict a running job.
  for (const [k, j] of jobs) {
    if (jobs.size < MAX_JOBS) break;
    if (j.status !== 'running') jobs.delete(k);
  }
}
export function startJob(action, params, fn) {
  pruneJobs();
  const id = 'job-' + ++jobSeq + '-' + Date.now().toString(36);
  const controller = new AbortController();
  const signal = controller.signal;
  const job = { id, action, params, status: 'running', logs: [], result: null, error: null, startedAt: new Date().toISOString(), finishedAt: null, controller };
  jobs.set(id, job);
  const log = (m) => {
    job.logs.push('[' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + '] ' + m);
    if (job.logs.length > 200) job.logs.shift();
  };
  Promise.resolve()
    .then(() => fn(log, signal))
    .then((result) => {
      job.result = result;
      job.status = 'done';
    })
    .catch((e) => {
      job.error = { message: String(e?.message || e), code: e?.code || null };
      job.status = signal?.aborted ? 'cancelled' : 'error';
    })
    .finally(() => {
      job.finishedAt = new Date().toISOString();
    });
  return job;
}
export function compactJob(job) {
  return {
    id: job.id,
    action: job.action,
    params: job.params,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error,
    logs: job.logs.slice(-30),
  };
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
  for (const [k, j] of jobs) if (j.status !== 'running') jobs.delete(k);
}
