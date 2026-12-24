import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostContext } from '../../index.ts';
import type { JobDispatch, JobLog, JobParams, JobProgressSetter, RuntimeJob } from '../../src/host/runtime/jobs.ts';

const HOME = await mkdtemp(join(tmpdir(), 'vg-jobs-'));
process.env['VIDGLEAN_HOME'] = HOME;
const jm = await import('../../src/host/runtime/jobs.ts');

after(async () => {
  // Let queued job-file writes/deletes drain before removing the data root.
  await jm.flushJobWrites();
  await rm(HOME, { recursive: true, force: true });
});

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function waitSettled(id: string, ms = 2000): Promise<RuntimeJob | undefined> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const j = jm.jobs.get(id);
    if (!j || j.status !== 'running') return j;
    await tick(5);
  }
  throw new Error(`job did not settle: ${id}`);
}

test('Bilibili short-link / av URL conflicts conservatively with BV id targets', () => {
  return (async () => {
    const release = jm.beginActiveOp('ingest', { url: 'https://b23.tv/abc123X' });
    try {
      assert.match(jm.jobConflict('delete', { id: 'BV1xx411c7mD-p1' }) || '', /B 站短链/);
      assert.match(jm.jobConflict('summary', { id: 'BV1xx411c7mD-p1' }) || '', /B 站短链/);
      assert.equal(jm.jobConflict('delete', { id: 'yt-dQw4w9WgXcQ' }), null, 'unrelated YouTube video is not blocked');
      assert.ok(jm.findRunningJobFor('BV1xx411c7mD-p1'), 'findRunningJobFor sees the unresolved Bilibili target');
    } finally {
      release();
    }
    assert.equal(jm.jobConflict('delete', { id: 'BV1xx411c7mD-p1' }), null, 'release clears the active op');
  })();
});

test('Bilibili URL conflicts are symmetric: a running {url} op blocks a BV URL and a running BV-URL op blocks a short link', () => {
  const releaseUrl = jm.beginActiveOp('ingest', { url: 'https://b23.tv/abc123X' });
  try {
    // A new BV URL job has no params.id (tool learn/ingest and POST /jobs send {url}), it must still conflict.
    assert.match(jm.jobConflict('ingest', { url: 'https://www.bilibili.com/video/BV1xx411c7mD' }) || '', /B 站短链|已有任务|正在运行/);
    assert.match(jm.jobConflict('learn', { url: 'https://www.bilibili.com/video/BV1xx411c7mD' }) || '', /B 站短链|已有任务|正在运行/);
    assert.match(jm.jobConflict('delete', { id: 'BV1xx411c7mD-p1' }) || '', /B 站短链|还有任务/);
  } finally {
    releaseUrl();
  }
  const releaseBvUrl = jm.beginActiveOp('ingest', { url: 'https://www.bilibili.com/video/BV1xx411c7mD' });
  try {
    assert.match(jm.jobConflict('ingest', { url: 'https://b23.tv/abc123X' }) || '', /已有任务|正在运行/);
    // Two different, fully resolved BV URLs are unrelated and stay parallel-safe.
    assert.equal(jm.jobConflict('summary', { url: 'https://www.bilibili.com/video/BV1xx411c7mE' }), null);
    assert.match(jm.jobConflict('summary', { url: 'https://www.bilibili.com/video/BV1xx411c7mD' }) || '', /已有任务|正在运行/);
  } finally {
    releaseBvUrl();
  }
});

test('import-pack active op registers manifest ids: per-video writers are blocked while it runs and delete is refused', () => {
  const release = jm.beginActiveOp('import-pack', { ids: ['import-a', 'import-b'] });
  try {
    assert.match(jm.jobConflict('summary', { id: 'import-a' }) || '', /任务正在运行|已有任务/);
    assert.match(jm.jobConflict('delete', { id: 'import-b' }) || '', /任务正在运行|还有任务/);
    assert.ok(jm.findRunningJobFor('import-a'), 'findRunningJobFor sees an in-flight import-pack target');
    assert.equal(jm.jobConflict('summary', { id: 'unrelated-import' }), null);
    // Another import-pack cannot overlap an active one.
    assert.ok(jm.jobConflict('import-pack', { ids: ['import-a'] }));
  } finally {
    release();
  }
  assert.equal(jm.jobConflict('summary', { id: 'import-a' }), null);
});

test('beginActiveOp: tool-side ops are visible to hasRunningJobs, jobConflict and findRunningJobFor; release is idempotent', () => {
  assert.equal(jm.hasRunningJobs(), false);
  const release = jm.beginActiveOp('summary', { id: 'v-tool-active' });
  assert.equal(jm.hasRunningJobs(), true);
  assert.match(jm.jobConflict('summary', { id: 'v-tool-active' }) || '', /v-tool-active|已有任务/);
  assert.ok(jm.findRunningJobFor('v-tool-active'));
  assert.equal(jm.findRunningJobFor('other-video'), null);
  release();
  release(); // idempotent
  assert.equal(jm.hasRunningJobs(), false);
  assert.equal(jm.jobConflict('summary', { id: 'v-tool-active' }), null);
});
test('startJob records progress and settles to done; job file is persisted', async () => {
  const job = jm.startJob('summary', { id: 'v-progress' }, async (log: JobLog, signal: AbortSignal, setProgress: JobProgressSetter) => {
    log('生成 AI 总结...');
    setProgress({ mode: 'measured', phase: '分块总结 1 / 2', current: 1, total: 2 });
    assert.equal(typeof signal.aborted, 'boolean');
    return { ok: true };
  });
  await waitSettled(job.id);
  const settled = jm.jobs.get(job.id)!;
  assert.equal(settled.status, 'done');
  assert.equal(settled.progress!.mode, 'measured');
  assert.equal(settled.progress!.current, 1);
  assert.equal(settled.progress!.total, 2);
  assert.ok(settled.finishedAt);
  await jm.persistJob(settled);
  const rec = JSON.parse(await readFile(jm.jobFile(job.id), 'utf8'));
  assert.equal(rec.status, 'done');
  assert.equal(rec.result.ok, true);
  assert.equal(rec.schema, 1);
  assert.equal(rec.ownerPid, process.pid, 'the record names the process that runs the job');
  assert.equal(settled.ownerPid, process.pid);
});

test('unknown/failed job settles to error with message and code', async () => {
  const job = jm.startJob('summary', { id: 'v-fail' }, async () => {
    throw Object.assign(new Error('boom'), { code: 'X_FAIL' });
  });
  await waitSettled(job.id);
  assert.equal(jm.jobs.get(job.id)!.status, 'error');
  assert.equal(jm.jobs.get(job.id)!.error!.message, 'boom');
  assert.equal(jm.jobs.get(job.id)!.error!.code, 'X_FAIL');
});

test('cancelling a running job sets status cancelled', async () => {
  const job = jm.startJob('ingest', { id: 'v-cancel' }, async (_log: JobLog, signal: AbortSignal) => {
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
    return 'never';
  });
  assert.equal(jm.jobs.get(job.id)!.status, 'running');
  await tick(5);
  job.controller!.abort();
  await waitSettled(job.id);
  assert.equal(jm.jobs.get(job.id)!.status, 'cancelled');
});

test('recoverJobs turns persisted running jobs into interrupted and keeps finished ones', async () => {
  await mkdir(jm.JOBS_DIR, { recursive: true });
  const stale = {
    schema: 1,
    id: 'job-recover-running',
    action: 'summary',
    params: { id: 'v1' },
    status: 'running',
    logs: ['x'],
    result: null,
    error: null,
    progress: { mode: 'indeterminate', phase: 'x' },
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
  };
  const done = { ...stale, id: 'job-recover-done', status: 'done', startedAt: new Date().toISOString(), finishedAt: new Date().toISOString() };
  await writeFile(join(jm.JOBS_DIR, 'job-recover-running.json'), JSON.stringify(stale));
  await writeFile(join(jm.JOBS_DIR, 'job-recover-done.json'), JSON.stringify(done));
  await writeFile(join(jm.JOBS_DIR, 'job-corrupt.json'), '{not json');
  const changed = await jm.recoverJobs();
  assert.equal(changed, 1);
  const rec = jm.jobs.get('job-recover-running')!;
  assert.equal(rec.status, 'interrupted');
  assert.equal(rec.error!.code, 'JOB_INTERRUPTED');
  assert.equal(jm.jobs.get('job-recover-done')!.status, 'done');
  const onDisk = JSON.parse(await readFile(join(jm.JOBS_DIR, 'job-recover-running.json'), 'utf8'));
  assert.equal(onDisk.status, 'interrupted');
  assert.equal(jm.hasRunningJobs(), false);
});

test('clearFinishedJobs removes only settled jobs and their files', async () => {
  const done = jm.startJob('summary', { id: 'v-clear-done' }, async () => ({ ok: 1 }));
  await waitSettled(done.id);
  const running = jm.startJob('ingest', { id: 'v-clear-run' }, async (_log: JobLog, signal: AbortSignal) => {
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
  await tick(5);
  const removed = jm.clearFinishedJobs();
  assert.ok(removed >= 1);
  assert.ok(!jm.jobs.has(done.id));
  assert.ok(jm.jobs.has(running.id));
  running.controller!.abort();
  // Let the cancelled promise settle before the test ends.
  await waitSettled(running.id);
});

test('pruning keeps at most MAX_SETTLED finished jobs and never evicts running jobs', async () => {
  const blocker = jm.startJob('ingest', { id: 'v-blocker' }, async (_log: JobLog, signal: AbortSignal) => {
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
  const ids: string[] = [];
  for (let i = 0; i < 55; i++) {
    const j = jm.startJob('summary', { id: `v-prune-${i}` }, async () => ({ n: i }));
    ids.push(j.id);
  }
  for (const id of ids) await waitSettled(id);
  // Deletes are queued on the same write chain as persistence (to prevent a late write from
  // resurrecting a pruned file). Wait for the chain to drain instead of a fixed sleep.
  await jm.flushJobWrites();
  const settled = [...jm.jobs.values()].filter((j) => j.status !== 'running').length;
  assert.ok(settled <= 50, `settled=${settled}`);
  assert.ok(jm.jobs.has(blocker.id), 'running job must never be evicted');
  const files = (await readdir(jm.JOBS_DIR)).filter((f) => f.startsWith('job-')).length;
  assert.ok(files <= 55, `pruned files=${files}`);
  blocker.controller!.abort();
  await waitSettled(blocker.id);
});

test('jobConflict still serializes per-video writes', async () => {
  const j = jm.startJob('summary', { id: 'v-conflict' }, async (_log: JobLog, signal: AbortSignal) => {
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
  assert.match(jm.jobConflict('summary', { id: 'v-conflict' }) || '', /正在运行|已有任务/);
  assert.equal(jm.jobConflict('summary', { id: 'v-other' }), null);
  await tick(5); // let the executor register its abort listener
  j.controller!.abort();
  await waitSettled(j.id);
});

/* ---------- ask-all as a job (P1): read-only, no target key, cancel settles cancelled ---------- */

test('ask-all job is read-only: it never conflicts with per-video writes and a running write does not block it', async () => {
  // Running ask-all job has no id/url: jobTargetKey is '' and WRITE_ACTIONS must not include it.
  const askAll = jm.startJob(
    'ask-all',
    { question: '学习率' },
    (_log: JobLog, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  const write = jm.startJob(
    'summary',
    { id: 'v-askall-conflict' },
    (_log: JobLog, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  try {
    assert.equal(jm.jobTargetKey({}), '');
    assert.equal(jm.jobConflict('ask-all', { question: '学习率' }), null);
    assert.equal(jm.jobConflict('ask-all', { id: 'v-askall-conflict' }), null, 'a running write for a video does not block ask-all');
    assert.equal(jm.jobConflict('summary', { id: 'v-askall-other' }), null, 'a running ask-all does not block an unrelated write');
    assert.match(jm.jobConflict('summary', { id: 'v-askall-conflict' }) || '', /已有任务|正在运行/, 'the per-video write mutex still works');
    assert.equal(jm.findRunningJobFor('v-askall-conflict')?.action, 'summary', 'ask-all is not matched as targeting a video');
  } finally {
    // Let both executors enter their abort listener before cancelling (same as a real cancel request).
    await tick(5);
    askAll.controller!.abort();
    write.controller!.abort();
    await waitSettled(askAll.id);
    await waitSettled(write.id);
  }
  assert.equal(jm.jobs.get(askAll.id)!.status, 'cancelled');
});

/* ---------- reindex as a global write lock (P2-2): exclusive with writers, read-only ask-all still runs ---------- */

test('reindex job holds a global write lock: conflicts with writers and other reindex, not with ask-all', async () => {
  const reindex = jm.startJob(
    'reindex',
    { force: true },
    (_log: JobLog, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  try {
    assert.equal(reindex.status, 'running');
    assert.match(jm.jobConflict('reindex', { force: true }) || '', /正在重建|重建需要独占/, 'a second reindex is refused while one runs');
    assert.match(jm.jobConflict('summary', { id: 'v-any' }) || '', /正在重建|独占/, 'any per-video write is refused while reindex runs');
    assert.match(jm.jobConflict('delete', { id: 'v-any' }) || '', /正在重建|独占/, 'delete is refused while reindex runs');
    assert.equal(jm.jobConflict('ask-all', { question: '学习率' }), null, 'read-only ask-all is not blocked by reindex');
    assert.match(jm.jobConflict('ask', { id: 'v-any', question: 'q' }) || '', /正在重建|独占/, 'ask still writes chat.json so it is a writer');
    assert.equal(jm.findRunningJobFor('v-any'), null, 'a global reindex does not masquerade as a per-video job');
  } finally {
    await tick(5);
    reindex.controller!.abort();
    await waitSettled(reindex.id);
  }
  assert.equal(jm.jobs.get(reindex.id)!.status, 'cancelled');
  // Once settled the lock is released.
  assert.equal(jm.jobConflict('reindex', { force: true }), null);
  assert.equal(jm.jobConflict('summary', { id: 'v-any' }), null);
});

test('a running writer blocks starting a reindex (reindex needs exclusive writes)', async () => {
  const write = jm.startJob(
    'summary',
    { id: 'v-reindex-lock' },
    (_log: JobLog, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
  );
  try {
    assert.match(jm.jobConflict('reindex', { force: true }) || '', /独占写入|正在运行/, 'a running writer blocks reindex');
    assert.equal(jm.jobConflict('reindex', { force: true, ids: ['v-other'] }), jm.jobConflict('reindex', { force: true }), 'ids does not narrow the global lock');
  } finally {
    await tick(5);
    write.controller!.abort();
    await waitSettled(write.id);
  }
  assert.equal(jm.jobConflict('reindex', { force: true }), null, 'lock released after the writer settles');
});

test('ask-all job can be cancelled cooperatively and does not auto-resume after a restart', async () => {
  const job = jm.startJob('ask-all', { question: '学习率' }, async (log: JobLog, signal: AbortSignal) => {
    log('检索全库并筛选相关视频片段...');
    await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    return 'never';
  });
  assert.equal(job.status, 'running');
  await tick(5);
  job.controller!.abort();
  const settled = (await waitSettled(job.id))!;
  assert.equal(settled.status, 'cancelled');
  // Not in AUTO_RESUME_ACTIONS: a persisted running ask-all record must stay interrupted.
  assert.equal(jm.AUTO_RESUME_ACTIONS.has('ask-all'), false);
});

test('recoverJobs drops settled jobs older than 30 days (age retention) but keeps fresh ones', async () => {
  const oldId = 'job-20200101-000000-abcdef';
  const freshId = 'job-20990101-000000-abcdef';
  const old = {
    schema: 1,
    id: oldId,
    action: 'summary',
    params: { id: 'v-old' },
    status: 'done',
    logs: [],
    result: null,
    resultRef: null,
    error: null,
    progress: null,
    startedAt: '2020-01-01T00:00:00.000Z',
    finishedAt: '2020-01-01T00:00:01.000Z',
  };
  const fresh = { ...old, id: freshId, finishedAt: new Date().toISOString() };
  await mkdir(jm.JOBS_DIR, { recursive: true });
  await writeFile(join(jm.JOBS_DIR, `${oldId}.json`), JSON.stringify(old));
  await writeFile(join(jm.JOBS_DIR, `${freshId}.json`), JSON.stringify(fresh));
  await jm.recoverJobs();
  assert.equal(jm.jobs.has(oldId), false, 'old settled job must be dropped');
  assert.equal(jm.jobs.has(freshId), true, 'fresh job is kept');
  // keep JOBS_DIR clean for later assertions about file counts
  jm.jobs.delete(freshId);
  await rm(join(jm.JOBS_DIR, `${freshId}.json`), { force: true });
});

test('jobConflict: URL-started ingest blocks delete and same-video writes by id (0.4.1)', () => {
  const job = jm.startJob('ingest', { url: 'https://www.youtube.com/watch?v=abcdefghijk' }, async () => 'never');
  try {
    assert.match(jm.jobConflict('ingest', { url: 'https://youtu.be/abcdefghijk' }) || '', /正在运行|已有任务/, 'youtu.be short form conflicts with watch?v=');
    assert.match(jm.jobConflict('ingest', { url: 'https://www.youtube.com/watch?v=abcdefghijk&t=10' }) || '', /正在运行|已有任务/, 'tracking params do not bypass the mutex');
    assert.match(jm.jobConflict('delete', { id: 'yt-abcdefghijk' }) || '', /正在运行/, 'delete is refused while a URL-started ingest of that video runs');
    assert.match(jm.jobConflict('summary', { id: 'yt-abcdefghijk' }) || '', /已有任务|正在运行/, 'same-video writes are refused while URL-started ingest runs');
    assert.equal(jm.jobConflict('delete', { id: 'yt-zzzzzzzzzzz' }), null);
    assert.equal(jm.findRunningJobFor('yt-abcdefghijk')?.action, 'ingest');
  } finally {
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    jm.jobs.delete(job.id);
  }
});

test('jobTargetKey normalizes YouTube / Bilibili / generic URLs to stable ids', () => {
  assert.equal(jm.jobTargetKey({ url: 'https://www.youtube.com/watch?v=abcdefghijk' }), 'id:yt-abcdefghijk');
  assert.equal(jm.jobTargetKey({ url: 'https://youtu.be/abcdefghijk' }), 'id:yt-abcdefghijk');
  assert.equal(jm.jobTargetKey({ url: 'https://www.bilibili.com/video/BV1xx411c7mD/?p=2' }), 'id:BV1xx411c7mD-p2');
  assert.equal(jm.jobTargetKey({ id: 'yt-abcdefghijk' }), 'id:yt-abcdefghijk');
  assert.equal(jm.jobTargetKey({}), '');
});

test('pruneJobs MAX_JOBS branch also removes on-disk job files (no orphans) (0.4.1)', async () => {
  // Not practical to create 100 real jobs here; assert dropJob is the single teardown path by
  // checking that file removal is queued through the write chain after the cap prune.
  const before = (await readdir(jm.JOBS_DIR).catch(() => [])).length;
  const blockers: Array<{ status: string; finishedAt: string | null }> = [];
  for (let i = 0; i < 50; i++) blockers.push(jm.startJob('summary', { id: `block-${i}` }, () => new Promise(() => {})));
  const quick: Array<{ id: string }> = [];
  for (let i = 0; i < 56; i++) quick.push(jm.startJob('summary', { id: `quick-${i}` }, async () => ({ ok: i })));
  await Promise.all(quick.map((j) => waitSettled(j.id)));
  await jm.flushJobWrites();
  await tick(20);
  const files = (await readdir(jm.JOBS_DIR)).filter((n) => n.endsWith('.json')).length;
  assert.ok(jm.jobs.size <= 100, `in-memory jobs stay capped: ${jm.jobs.size}`);
  assert.ok(files <= 100 + 1, `on-disk job files stay capped too (before=${before}, files=${files})`);
  for (const b of blockers) {
    b.status = 'cancelled';
    b.finishedAt = new Date().toISOString();
  }
  jm.jobs.clear();
  for (const n of await readdir(jm.JOBS_DIR).catch(() => [])) await rm(join(jm.JOBS_DIR, n), { force: true });
});

/* ---------- restart auto-resume (0.6.0): whitelisted safe jobs re-enqueue under the same id ---------- */

/** Persist a `status: running` job record in JOBS_DIR (as left by a crashed host). */
async function runningFixture(id: string, action: string, params: JobParams | null, extra: Record<string, unknown> = {}) {
  await mkdir(jm.JOBS_DIR, { recursive: true });
  const rec = {
    schema: 1,
    id,
    action,
    params,
    status: 'running',
    logs: ['old line'],
    result: null,
    resultRef: null,
    error: null,
    progress: { mode: 'indeterminate', phase: 'x' },
    startedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
    ...extra,
  };
  await writeFile(jm.jobFile(id), JSON.stringify(rec, null, 2));
  return rec;
}

async function cleanupJobs(ids: string[]) {
  await jm.flushJobWrites();
  for (const id of ids) {
    const j = jm.jobs.get(id);
    if (j?.status === 'running') j.status = 'cancelled';
    jm.jobs.delete(id);
    await rm(jm.jobFile(id), { force: true }).catch(() => {});
  }
}

test('resumeJobs auto-resumes all whitelisted actions under their original id and logs the resume', async () => {
  const ids: string[] = [];
  const actions = ['summary', 'notes', 'cards', 'quiz', 'export'];
  let dispatchCalls = 0;
  const seen: Array<{ action: string; params: JobParams; rec: Record<string, unknown> }> = [];
  for (const action of actions) {
    const id = `job-resume-ok-${action}`;
    ids.push(id);
    await runningFixture(id, action, { id: `v-${action}` });
  }
  const dispatch: JobDispatch = (action, params, rec) => {
    dispatchCalls++;
    seen.push({ action, params, rec });
    return async (log: JobLog) => {
      log('resumed body');
      await tick(5);
      return { id: params.id, action };
    };
  };
  try {
    const changed = await jm.resumeJobs({ dispatch });
    assert.ok(changed >= 5, `changed=${changed}`);
    assert.equal(dispatchCalls, actions.length);
    for (const action of actions) {
      const id = `job-resume-ok-${action}`;
      const j = jm.jobs.get(id);
      assert.ok(j, `${action} job is in the map`);
      assert.equal(j.action, action);
      assert.equal(j.params.id, `v-${action}`);
      assert.equal(j.startedAt, '2026-01-01T00:00:00.000Z', 'original startedAt is preserved');
      assert.ok(
        j.logs.some((l: string) => l.includes('重启后自动恢复')),
        'resume marker appended to logs'
      );
      assert.ok(j.logs.includes('old line'), 'old logs kept');
    }
    for (const action of actions) {
      const id = `job-resume-ok-${action}`;
      const settled = (await waitSettled(id))!;
      assert.equal(settled.status, 'done');
      assert.equal(settled.error, null);
      assert.deepEqual(settled.result, { id: `v-${action}`, action });
      assert.ok(settled.finishedAt);
    }
    await jm.flushJobWrites();
    const onDisk = JSON.parse(await readFile(jm.jobFile('job-resume-ok-summary'), 'utf8'));
    assert.equal(onDisk.status, 'done');
    assert.equal(onDisk.result.action, 'summary');
    assert.ok(onDisk.logs.some((l: string) => l.includes('重启后自动恢复')));
    assert.ok(onDisk.logs.some((l: string) => l.includes('resumed body')));
  } finally {
    await cleanupJobs(ids);
  }
});

test('resumeJobs marks a resumed job running immediately (before the executor settles)', async () => {
  const id = 'job-resume-gated';
  await runningFixture(id, 'summary', { id: 'v-gated' });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const dispatch = () => {
    calls++;
    return async (_log: JobLog, _signal: AbortSignal, progress: JobProgressSetter) => {
      progress({ mode: 'measured', current: 1, total: 2 });
      await gate;
      return { id: 'v-gated', ok: true };
    };
  };
  try {
    await jm.resumeJobs({ dispatch });
    const j = jm.jobs.get(id)!;
    assert.equal(j.status, 'running');
    assert.equal(j.params.id, 'v-gated');
    assert.equal(j.error, null);
    assert.equal(j.finishedAt, null);
    assert.equal(j.ownerPid, process.pid, 'a resumed job is now owned by this process');
    assert.equal(jm.hasRunningJobs(), true);
    await jm.flushJobWrites();
    const runningRec = JSON.parse(await readFile(jm.jobFile(id), 'utf8'));
    assert.equal(runningRec.status, 'running', 'running state persisted so a second crash can resume again');
    assert.equal(runningRec.ownerPid, process.pid);
    release();
    const settled = (await waitSettled(id))!;
    assert.equal(settled.status, 'done');
    assert.equal(calls, 1);
  } finally {
    release();
    await cleanupJobs([id]);
  }
});

test('resumeJobs does not auto-resume ask / ingest / learn / delete: they stay interrupted', async () => {
  const fixtures: Array<[string, string, JobParams]> = [
    ['job-resume-ask', 'ask', { id: 'v-ask', question: 'q?' }],
    ['job-resume-ingest', 'ingest', { id: 'v-ingest', input: 'https://example.com/v' }],
    ['job-resume-learn', 'learn', { id: 'v-learn' }],
    ['job-resume-delete', 'delete', { id: 'v-delete' }],
    ['job-resume-unknown', 'mystery-action', { id: 'v-x' }],
  ];
  let dispatchCalls = 0;
  const dispatch = () => {
    dispatchCalls++;
    return async () => 'must not run';
  };
  try {
    for (const [id, action, params] of fixtures) await runningFixture(id, action, params);
    await jm.resumeJobs({ dispatch });
    assert.equal(dispatchCalls, 0, 'no unsafe action is dispatched');
    for (const [id] of fixtures) {
      const j = jm.jobs.get(id)!;
      assert.equal(j.status, 'interrupted', `${id} must stay interrupted`);
      assert.equal(j.error!.code, 'JOB_INTERRUPTED');
      assert.ok(j.finishedAt);
      assert.equal(j.progress, null);
    }
    await jm.flushJobWrites();
    const askOnDisk = JSON.parse(await readFile(jm.jobFile('job-resume-ask'), 'utf8'));
    assert.equal(askOnDisk.status, 'interrupted');
  } finally {
    await cleanupJobs(fixtures.map(([id]) => id));
  }
});

test('resumeJobs leaves cancelled/done records alone (no resurrection)', async () => {
  const cancelledId = 'job-resume-cancelled';
  const doneId = 'job-resume-done';
  const recent = new Date().toISOString();
  await runningFixture(cancelledId, 'summary', { id: 'v-c' }, { status: 'cancelled', startedAt: recent, finishedAt: recent, error: { code: 'ABORTED', message: 'aborted' } });
  await runningFixture(doneId, 'summary', { id: 'v-d' }, { status: 'done', startedAt: recent, finishedAt: recent, result: { id: 'v-d', ok: true } });
  let dispatchCalls = 0;
  try {
    await jm.resumeJobs({ dispatch: () => (dispatchCalls++, async () => 'nope') });
    assert.equal(dispatchCalls, 0);
    assert.equal(jm.jobs.get(cancelledId)!.status, 'cancelled');
    assert.equal(jm.jobs.get(doneId)!.status, 'done');
    assert.ok(jm.jobs.get(doneId)!.finishedAt);
  } finally {
    await cleanupJobs([cancelledId, doneId]);
  }
});

test('resumeJobs rejects malformed persisted records (missing id params / missing executor) with a clear error message', async () => {
  const ids = ['job-resume-badparams', 'job-resume-badparams2', 'job-resume-noexec'];
  let dispatchCalls = 0;
  const dispatch: JobDispatch = (action) => {
    dispatchCalls++;
    return action === 'notes' ? null : async () => 'nope';
  };
  try {
    await runningFixture('job-resume-badparams', 'summary', null);
    await runningFixture('job-resume-badparams2', 'export', { id: '   ' });
    await runningFixture('job-resume-noexec', 'notes', { id: 'v-notes' });
    await jm.resumeJobs({ dispatch });
    assert.equal(dispatchCalls, 1, 'only the valid-params notes job reaches the dispatcher');
    for (const id of ids) {
      const j = jm.jobs.get(id)!;
      assert.equal(j.status, 'interrupted');
      assert.equal(j.error!.code, 'JOB_INTERRUPTED');
      assert.ok(j.error!.message.length > 0);
    }
    assert.match(jm.jobs.get('job-resume-badparams')!.error!.message, /参数/);
    assert.match(jm.jobs.get('job-resume-noexec')!.error!.message, /执行器/);
  } finally {
    await cleanupJobs(ids);
  }
});

test('resumeJobs called twice does not duplicate a running resumed job; a done one is not re-dispatched', async () => {
  const id = 'job-resume-once';
  await runningFixture(id, 'summary', { id: 'v-once' });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const dispatch = () => {
    calls++;
    return async () => {
      await gate;
      return { id: 'v-once' };
    };
  };
  try {
    await jm.resumeJobs({ dispatch });
    const second = await jm.resumeJobs({ dispatch });
    assert.equal(calls, 1, 'second recover call must not re-enqueue an in-process job');
    assert.equal(second, 0);
    release();
    await waitSettled(id);
    await jm.resumeJobs({ dispatch });
    assert.equal(calls, 1, 'a done job is never dispatched again');
    assert.equal(jm.jobs.get(id)!.status, 'done');
  } finally {
    release();
    await cleanupJobs([id]);
  }
});

test('a resumed job that throws settles to error with its message/code (like a fresh job)', async () => {
  const id = 'job-resume-fails';
  await runningFixture(id, 'summary', { id: 'v-fails' });
  try {
    await jm.resumeJobs({
      dispatch: () => async () => {
        throw Object.assign(new Error('resume boom'), { code: 'RESUME_FAIL' });
      },
    });
    const settled = (await waitSettled(id))!;
    assert.equal(settled.status, 'error');
    assert.equal(settled.error!.message, 'resume boom');
    assert.equal(settled.error!.code, 'RESUME_FAIL');
    assert.ok(settled.finishedAt);
  } finally {
    await cleanupJobs([id]);
  }
});

/* ---------- cross-process job ownership (P2): a live owner in another process is not a crash ---------- */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Spawn a real, idle child process; its pid is the ownerPid of a running job in the tests below. */
function spawnLiveHolder() {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  return { child, pid: child.pid, exited };
}

/** Read the raw bytes of a job file (for the "disk left exactly as-is" assertion). */
const jobBytes = (id: string) => readFile(jm.jobFile(id), 'utf8');

test('recoverJobs skips running records owned by another live process: no resume, no interrupt, no map entry, file untouched', async () => {
  const holder = spawnLiveHolder();
  const liveSummary = 'job-owner-live-summary';
  const liveAsk = 'job-owner-live-ask';
  const ids = [liveSummary, liveAsk];
  let dispatchCalls = 0;
  const dispatch: JobDispatch = (action, params) => {
    dispatchCalls++;
    return async () => ({ id: params.id, action });
  };
  try {
    assert.ok((holder.pid ?? 0) > 0, 'child process has a pid');
    await runningFixture(liveSummary, 'summary', { id: 'v-owner-live' }, { ownerPid: holder.pid });
    await runningFixture(liveAsk, 'ask', { id: 'v-owner-live-ask', question: 'q?' }, { ownerPid: holder.pid });
    const beforeSummary = await jobBytes(liveSummary);
    const beforeAsk = await jobBytes(liveAsk);

    // While the child is alive, the records belong to it: this process must not touch them.
    const changed = await jm.recoverJobs({ dispatch });
    assert.equal(changed, 0, 'a foreign live owner is not a crash to handle');
    assert.equal(dispatchCalls, 0, "no executor is dispatched for the live owner's job");
    assert.equal(jm.jobs.has(liveSummary), false, "the live owner's job is not put in this process's map");
    assert.equal(jm.jobs.has(liveAsk), false);
    assert.equal(await jobBytes(liveSummary), beforeSummary, 'summary record on disk is left exactly as-is');
    assert.equal(await jobBytes(liveAsk), beforeAsk, 'ask record on disk is left exactly as-is');
    assert.equal(JSON.parse(await jobBytes(liveSummary)).status, 'running');
    assert.equal(jm.hasRunningJobs(), false, "jobConflict/cleanup do not see the other process's job as ours");

    // recoverJobs without dispatch (the "mark interrupted" path) must skip it too.
    const changedNoDispatch = await jm.recoverJobs({ resume: false });
    assert.equal(changedNoDispatch, 0);
    assert.equal(JSON.parse(await jobBytes(liveSummary)).status, 'running', 'resume:false still leaves a live owner untouched');
    assert.equal(jm.jobs.has(liveSummary), false);

    // The owner exits (a real crash): the same records now follow the original recovery rules.
    holder.child.kill();
    await holder.exited;
    for (let i = 0; i < 100; i++) {
      let alive = false;
      try {
        process.kill(holder.pid ?? 0, 0);
        alive = true;
      } catch {}
      if (!alive) break;
      await sleep(10);
    }
    const changedAfterExit = await jm.resumeJobs({ dispatch });
    assert.equal(changedAfterExit, 2, 'both records are recoverable once their owner is dead');
    assert.equal(dispatchCalls, 1, 'only the whitelisted summary job is dispatched');
    const resumed = jm.jobs.get(liveSummary);
    assert.ok(resumed, 'dead owner -> summary is resumed in this process');
    assert.equal(resumed.ownerPid, process.pid, 'markResumed reassigns ownership to this process');
    const settled = (await waitSettled(liveSummary))!;
    assert.equal(settled.status, 'done');
    const interrupted = jm.jobs.get(liveAsk)!;
    assert.equal(interrupted.status, 'interrupted', 'dead owner -> non-whitelisted action is interrupted');
    assert.equal(interrupted.error!.code, 'JOB_INTERRUPTED');
  } finally {
    try {
      holder.child.kill();
    } catch {}
    await cleanupJobs(ids);
  }
});

test('two-process: a job started by a live sibling process is left alone, then resumed once that process is killed', async () => {
  const jobsUrl = new URL('../../src/host/runtime/jobs.ts', import.meta.url).href;
  const script = [
    `import { startJob, flushJobWrites } from ${JSON.stringify(jobsUrl)};`,
    "const job = startJob('summary', { id: 'v-two-proc' }, () => new Promise(() => {}));",
    'await flushJobWrites();',
    "process.stdout.write('READY ' + job.id + ' ' + process.pid + '\\n');",
    'setInterval(() => {}, 1000);',
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, VIDGLEAN_HOME: HOME },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  const exited = new Promise((resolve) => child.once('exit', resolve));
  let jobId = '';
  let dispatchCalls = 0;
  const dispatch: JobDispatch = (action, params) => {
    dispatchCalls++;
    return async () => ({ id: params.id, action });
  };
  try {
    for (let i = 0; i < 1000 && !/^READY /m.test(stdout); i++) await sleep(10);
    const ready = /^READY (\S+) (\d+)/m.exec(stdout);
    assert.ok(ready, `child did not report READY (stderr=${stderr})`);
    jobId = ready[1]!;
    const childPid = Number(ready[2]);
    assert.equal(childPid, child.pid);
    const onDisk = JSON.parse(await jobBytes(jobId));
    assert.equal(onDisk.status, 'running');
    assert.equal(onDisk.ownerPid, child.pid, 'startJob in the child process persisted its own pid as ownerPid');

    // This process shares the data root with a LIVE sibling that owns the job: do not recover it.
    const changed = await jm.recoverJobs({ dispatch });
    assert.equal(changed, 0, 'the live sibling job is not treated as a crash');
    assert.equal(dispatchCalls, 0);
    assert.equal(jm.jobs.has(jobId), false);
    assert.equal(JSON.parse(await jobBytes(jobId)).status, 'running', 'running record is untouched while its owner lives');

    // Kill the owning process: now it really is a crash and the whitelisted job resumes in this process.
    child.kill();
    await exited;
    for (let i = 0; i < 200; i++) {
      let alive = false;
      try {
        process.kill(child.pid ?? 0, 0);
        alive = true;
      } catch {}
      if (!alive) break;
      await sleep(10);
    }
    const recovered = await jm.resumeJobs({ dispatch });
    assert.equal(recovered, 1);
    assert.equal(dispatchCalls, 1);
    assert.equal(jm.jobs.get(jobId)?.ownerPid, process.pid, 'resume reassigns ownership to the recovering process');
    const settled = (await waitSettled(jobId))!;
    assert.equal(settled.status, 'done');
    assert.ok(settled.logs.some((l: string) => l.includes('重启后自动恢复')));
  } finally {
    try {
      child.kill();
    } catch {}
    if (jobId) await cleanupJobs([jobId]);
    await exited;
  }
});
test('a record whose ownerPid is this process (pid reused after a crash) or missing is still recovered as before', async () => {
  const ids = ['job-owner-self-summary', 'job-owner-self-ask', 'job-owner-legacy-summary'];
  let dispatchCalls = 0;
  const dispatch: JobDispatch = (action, params) => {
    dispatchCalls++;
    return async () => ({ id: params.id, action });
  };
  try {
    await runningFixture('job-owner-self-summary', 'summary', { id: 'v-owner-self' }, { ownerPid: process.pid });
    await runningFixture('job-owner-self-ask', 'ask', { id: 'v-owner-self-ask', question: 'q?' }, { ownerPid: process.pid });
    // Legacy record with no ownerPid field at all.
    // ownerPid: undefined is dropped by JSON.stringify, so the file really has no ownerPid key.
    await runningFixture('job-owner-legacy-summary', 'summary', { id: 'v-owner-legacy' }, { ownerPid: undefined });
    assert.equal('ownerPid' in JSON.parse(await jobBytes('job-owner-legacy-summary')), false);
    const changed = await jm.resumeJobs({ dispatch });
    assert.equal(changed, 3);
    assert.equal(dispatchCalls, 2, 'own-pid and legacy summary records are resumed; own-pid ask is interrupted');
    assert.equal(jm.jobs.get('job-owner-self-summary')!.ownerPid, process.pid);
    assert.equal((await waitSettled('job-owner-self-summary'))!.status, 'done');
    assert.equal((await waitSettled('job-owner-legacy-summary'))!.status, 'done');
    assert.equal(jm.jobs.get('job-owner-self-ask')!.status, 'interrupted');
    assert.equal(jm.jobs.get('job-owner-self-ask')!.error!.code, 'JOB_INTERRUPTED');
  } finally {
    await cleanupJobs(ids);
  }
});

test('jobRecord carries ownerPid (null when unknown); startJob records this process as the owner', async () => {
  const job = jm.startJob('summary', { id: 'v-owner-record' }, async () => ({ ok: true }));
  assert.equal(job.ownerPid, process.pid);
  const done = (await waitSettled(job.id))!;
  assert.equal(done.ownerPid, process.pid);
  assert.equal(jm.jobRecord({ ...done, ownerPid: undefined }).ownerPid, null, 'legacy jobs without ownerPid serialize null');
  await cleanupJobs([job.id]);
});
test('index.js boot wiring: apply() resumes a persisted export job end-to-end and writes notes.md', async () => {
  const storeMod = await import('../../src/host/library/store.ts');
  const vid = 'v-boot-export';
  await mkdir(join(storeMod.LIB_DIR, vid), { recursive: true });
  await writeFile(
    join(storeMod.LIB_DIR, vid, 'meta.json'),
    JSON.stringify({ id: vid, platform: 'bilibili', title: 'Boot export', duration: 30, url: 'https://example.com/v', transcriptSource: 'sub', transcriptChars: 2, files: {} })
  );
  await writeFile(join(storeMod.LIB_DIR, vid, 'transcript.json'), JSON.stringify({ language: 'zh', duration: 30, segments: [{ start: 0, end: 1, text: 'hi' }] }));
  const id = 'job-boot-export';
  await runningFixture(id, 'export', { id: vid });
  const mod = await import('../../index.ts');
  const ctx: HostContext = {
    get: () => undefined,
    inject(_names, cb) {
      cb({
        effect(fn) {
          fn();
        },
        inject: ctx.inject,
        tools: { register: () => () => {} },
        webServer: { register: () => () => {} },
        llm: null,
        agentDefaultModel: null,
      });
    },
    effect(fn) {
      fn();
    },
  };
  try {
    mod.apply(ctx);
    // register the boot-resumed job immediately so later tests never prune it while it runs
    // (waitSettled falls back to the map; the record must be in jobs before any new startJob).
    for (let i = 0; i < 100 && !jm.jobs.has(id); i++) await tick(10);
    assert.ok(jm.jobs.has(id), 'boot resume registered the persisted export job');
    const settled = (await waitSettled(id, 5000))!;
    assert.equal(settled.status, 'done', JSON.stringify(settled.error));
    assert.ok(settled.logs.some((l: string) => l.includes('重启后自动恢复')));
    const md = await readFile(join(storeMod.LIB_DIR, vid, 'notes.md'), 'utf8');
    assert.ok(md.includes('Boot export'));
    await jm.flushJobWrites();
    const onDisk = JSON.parse(await readFile(jm.jobFile(id), 'utf8'));
    assert.equal(onDisk.status, 'done');
    assert.equal(onDisk.result.path, join(storeMod.LIB_DIR, vid, 'notes.md'));
    assert.equal(onDisk.error, null);
    // leave no settled job behind: later tests in this file count/prune files.
    jm.jobs.delete(id);
    await jm.flushJobWrites();
    await rm(jm.jobFile(id), { force: true });
  } finally {
    await cleanupJobs([id]);
    await rm(join(storeMod.LIB_DIR, vid), { recursive: true, force: true });
    await rm(join(storeMod.DATA_ROOT, 'exports', `${vid}-export.json`), { force: true }).catch(() => {});
  }
});
