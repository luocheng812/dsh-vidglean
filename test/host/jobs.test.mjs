import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-jobs-'));
process.env.VIDGLEAN_HOME = HOME;
const jm = await import('../../src/host/runtime/jobs.js');

after(async () => {
  // Let queued job-file writes/deletes drain before removing the data root.
  await jm.flushJobWrites();
  await rm(HOME, { recursive: true, force: true });
});

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function waitSettled(id, ms = 2000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const j = jm.jobs.get(id);
    if (!j || j.status !== 'running') return j;
    await tick(5);
  }
  throw new Error(`job did not settle: ${id}`);
}

test('startJob records progress and settles to done; job file is persisted', async () => {
  const job = jm.startJob('summary', { id: 'v-progress' }, async (log, signal, setProgress) => {
    log('生成 AI 总结...');
    setProgress({ mode: 'measured', phase: '分块总结 1 / 2', current: 1, total: 2 });
    assert.equal(typeof signal.aborted, 'boolean');
    return { ok: true };
  });
  await waitSettled(job.id);
  const settled = jm.jobs.get(job.id);
  assert.equal(settled.status, 'done');
  assert.equal(settled.progress.mode, 'measured');
  assert.equal(settled.progress.current, 1);
  assert.equal(settled.progress.total, 2);
  assert.ok(settled.finishedAt);
  await jm.persistJob(settled);
  const rec = JSON.parse(await readFile(jm.jobFile(job.id), 'utf8'));
  assert.equal(rec.status, 'done');
  assert.equal(rec.result.ok, true);
  assert.equal(rec.schema, 1);
});

test('unknown/failed job settles to error with message and code', async () => {
  const job = jm.startJob('summary', { id: 'v-fail' }, async () => {
    const e = /** @type {any} */ (new Error('boom'));
    e.code = 'X_FAIL';
    throw e;
  });
  await waitSettled(job.id);
  assert.equal(jm.jobs.get(job.id).status, 'error');
  assert.equal(jm.jobs.get(job.id).error.message, 'boom');
  assert.equal(jm.jobs.get(job.id).error.code, 'X_FAIL');
});

test('cancelling a running job sets status cancelled', async () => {
  const job = jm.startJob('ingest', { id: 'v-cancel' }, async (log, signal) => {
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
    return 'never';
  });
  assert.equal(jm.jobs.get(job.id).status, 'running');
  await tick(5);
  job.controller.abort();
  await waitSettled(job.id);
  assert.equal(jm.jobs.get(job.id).status, 'cancelled');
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
  const rec = jm.jobs.get('job-recover-running');
  assert.equal(rec.status, 'interrupted');
  assert.equal(rec.error.code, 'JOB_INTERRUPTED');
  assert.equal(jm.jobs.get('job-recover-done').status, 'done');
  const onDisk = JSON.parse(await readFile(join(jm.JOBS_DIR, 'job-recover-running.json'), 'utf8'));
  assert.equal(onDisk.status, 'interrupted');
  assert.equal(jm.hasRunningJobs(), false);
});

test('clearFinishedJobs removes only settled jobs and their files', async () => {
  const done = jm.startJob('summary', { id: 'v-clear-done' }, async () => ({ ok: 1 }));
  await waitSettled(done.id);
  const running = jm.startJob('ingest', { id: 'v-clear-run' }, async (log, signal) => {
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
  await tick(5);
  const removed = jm.clearFinishedJobs();
  assert.ok(removed >= 1);
  assert.ok(!jm.jobs.has(done.id));
  assert.ok(jm.jobs.has(running.id));
  running.controller.abort();
  // Let the cancelled promise settle before the test ends.
  await waitSettled(running.id);
});

test('pruning keeps at most MAX_SETTLED finished jobs and never evicts running jobs', async () => {
  const blocker = jm.startJob('ingest', { id: 'v-blocker' }, async (log, signal) => {
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
  const ids = [];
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
  blocker.controller.abort();
  await waitSettled(blocker.id);
});

test('jobConflict still serializes per-video writes', () => {
  const j = jm.startJob('summary', { id: 'v-conflict' }, async (log, signal) => {
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
  assert.match(jm.jobConflict('summary', { id: 'v-conflict' }) || '', /正在运行|已有任务/);
  assert.equal(jm.jobConflict('summary', { id: 'v-other' }), null);
  j.controller.abort();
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
  const blockers = [];
  for (let i = 0; i < 50; i++) blockers.push(jm.startJob('summary', { id: `block-${i}` }, () => new Promise(() => {})));
  const quick = [];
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
