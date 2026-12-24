// Per-video meta concurrency: serialized review counting, field-level patches and
// stale-snapshot protection (v0.3.1). Hermetic: temp VIDGLEAN_HOME before host imports.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, utimes } from 'node:fs/promises';
import { existsSync as existsSyncCompatLocal } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const HOME = await mkdtemp(join(tmpdir(), 'vg-metalock-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(async () => {
  await rmRetry(HOME);
});

import { errorLike } from '../../src/host/shared/errors.ts';
import type { TaskContext } from '../../src/host/shared/types.ts';

const store = await import('../../src/host/library/store.ts');
const ops = await import('../../src/host/ops.ts');

/** Windows can briefly report ENOTEMPTY/EBUSY while a released lock/file handle is still closing. */
async function rmRetry(path: string) {
  for (let i = 0; i < 8; i++) {
    try {
      await rm(path, { recursive: true, force: true });
      return;
    } catch (e) {
      const code = errorLike(e).code;
      if (code !== 'ENOTEMPTY' && code !== 'EBUSY' && code !== 'EPERM') throw e;
      await new Promise((r) => setTimeout(r, 40));
    }
  }
  await rm(path, { recursive: true, force: true });
}

interface StoredMeta {
  id: string;
  title?: string;
  tags: string[];
  collections: string[];
  favorite?: boolean;
  review: { state: string; count: number; lastReviewedAt: string | null };
  summary?: { chars?: number };
  cardCount?: number;
  n?: number;
  stale?: string;
  x?: number;
  timeoutPatch?: boolean;
  [key: string]: unknown;
}

const readMeta = async (id: string): Promise<StoredMeta> => JSON.parse(await readFile(join(store.LIB_DIR, id, 'meta.json'), 'utf8')) as StoredMeta;

async function seed(id: string, extra: Record<string, unknown> = {}) {
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  const meta = { id, platform: 'bilibili', title: `Lock test ${id}`, tags: ['base'], createdAt: '2026-01-01T00:00:00.000Z', ...extra };
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

test('concurrent setReview calls are serialized: every accepted call increments count', async () => {
  const id = 'ml-count';
  await seed(id);
  await Promise.all(Array.from({ length: 25 }, (_, i) => store.setReview(id, i % 2 ? 'learning' : 'reviewed')));
  const meta = await readMeta(id);
  assert.equal(meta.review.count, 25);
  assert.ok(['learning', 'reviewed'].includes(meta.review.state));
  assert.ok(meta.review.lastReviewedAt);
});

test('concurrent field-level patches never lose each other', async () => {
  const id = 'ml-patch';
  await seed(id);
  await Promise.all([...Array.from({ length: 10 }, (_, i) => store.patchMeta(id, { [`f${i}`]: i })), store.setReview(id, 'mastered'), store.patchMeta(id, { tags: ['a', 'b'] })]);
  const meta = await readMeta(id);
  for (let i = 0; i < 10; i++) assert.equal(meta[`f${i}`], i);
  assert.equal(meta.tags.join(','), 'a,b');
  assert.equal(meta.review.count, 1);
  assert.equal(meta.review.state, 'mastered');
});

test('a stale snapshot write must not erase a concurrent review (the P1 race)', async () => {
  const id = 'ml-stale';
  await seed(id);
  const stale = (await store.getVideo(id))!;
  // Simulate: an AI job loaded meta before the user clicked review.
  await store.setReview(id, 'learning');
  await store.setReview(id, 'learning');
  // Old code did writeMeta(stale meta) after the LLM finished — that would reset review.
  await store.patchMeta(id, { summary: { chars: 42, createdAt: new Date().toISOString() } });
  const meta = await readMeta(id);
  assert.equal(meta.review.count, 2);
  assert.equal(meta.summary!.chars, 42);
  assert.equal(stale.meta.review, undefined, 'the stale snapshot really predates the review');
});

test('withMetaLock serializes tasks and a failing task does not poison the queue', async () => {
  const id = 'ml-lock';
  await seed(id);
  const order: string[] = [];
  const p1 = store.withMetaLock(id, async () => {
    order.push('start-1');
    await new Promise((r) => setTimeout(r, 20));
    order.push('end-1');
  });
  const p2 = store.withMetaLock(id, async () => {
    order.push('start-2');
    throw new Error('boom');
  });
  const p3 = store.withMetaLock(id, async () => {
    order.push('start-3');
  });
  await p1;
  await assert.rejects(p2, /boom/);
  await p3;
  assert.deepEqual(order, ['start-1', 'end-1', 'start-2', 'start-3']);
  assert.ok((await readMeta(id)).id === id);
});

test('updateMeta returns null for an unknown video and does not create one', async () => {
  assert.equal(
    await store.updateMeta('ml-ghost', (m) => {
      m['x'] = 1;
    }),
    null
  );
  assert.equal(await store.patchMeta('ml-ghost', { x: 1 }), null);
  assert.equal(await store.setReview('ml-ghost', 'learning'), null);
});

test('mergeIngestMeta keeps user state and AI artifacts that are newer than the snapshot', async () => {
  const id = 'ml-ingest';
  await seed(id, { tags: ['old'], collections: ['old-col'], favorite: false, review: { state: 'learning', count: 3, lastReviewedAt: '2026-01-02T00:00:00.000Z' } });
  // A slow ingest started with stale => prior values; meanwhile the user edits + AI writes.
  await store.patchMeta(id, { tags: ['new'], favorite: true, summary: { chars: 9 }, notes: { title: 'N', chapters: 2 }, cardCount: 5 });
  await store.setReview(id, 'mastered'); // count -> 4, state mastered
  await store.mergeIngestMeta(id, { id, title: 'Updated title', platform: 'bilibili', tags: ['stale'], favorite: false, summary: null, notes: null, cardCount: 0 });
  const meta = await readMeta(id);
  assert.equal(meta.title, 'Updated title', 'description field comes from the ingest snapshot');
  assert.equal(meta.tags.join(','), 'new', 'user tags survive re-ingest');
  assert.equal(meta.favorite, true);
  assert.equal(meta.review.count, 4);
  assert.equal(meta.review.state, 'mastered');
  assert.equal(meta.summary!.chars, 9, 'AI summary survives re-ingest');
  assert.equal(meta.cardCount, 5);
});

test('concurrent updateMeta callbacks run one after another (no interleaved read-modify-write)', async () => {
  const id = 'ml-serial';
  await seed(id);
  const seen: number[] = [];
  await Promise.all(
    Array.from({ length: 20 }, (_, _i) =>
      store.updateMeta(id, async (m) => {
        const next = (Number(m['n']) || 0) + 1;
        Object.assign(m, { n: next });
        seen.push(next);
        await new Promise((r) => setTimeout(r, 1));
      })
    )
  );
  const meta = await readMeta(id);
  assert.equal(meta.n, 20);
  assert.deepEqual(
    seen,
    Array.from({ length: 20 }, (_, i) => i + 1)
  );
});

/** Minimal plugin harness from api.test.ts, just for the HTTP routes. */
function fakeCtx() {
  const state: {
    tools: Array<{ name: string }>;
    handler: ((req: http.IncomingMessage, res: http.ServerResponse) => unknown) | null;
    disposers: Array<() => void>;
  } = { tools: [], handler: null, disposers: [] };
  const services = {
    tools: {
      register: (t: { name: string }) => {
        state.tools.push(t);
        return () => {};
      },
    },
    webServer: {
      register: (opts: { handler: (req: http.IncomingMessage, res: http.ServerResponse) => unknown }) => {
        state.handler = opts.handler;
        return () => {};
      },
    },
    llm: null,
    agentDefaultModel: null,
  };
  const ctx: import('../../index.ts').HostContext = {
    get: (name: string) => services[name as keyof typeof services],
    inject(_names, cb) {
      cb({
        inject: ctx.inject,
        effect: (fn) => {
          const d = fn();
          if (typeof d === 'function') state.disposers.push(d);
        },
        ...services,
      });
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') state.disposers.push(d);
    },
  };
  return { state, ctx };
}
interface PostResult {
  status: number;
  json: { ok?: boolean };
}
const post = async (base: string, path: string, body: unknown): Promise<PostResult> => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, json: (await r.json()) as { ok?: boolean } };
};

test('HTTP: concurrent /video-review and /video-tags keep both updates (no lost update)', async () => {
  const id = 'ml-http';
  await seed(id);
  const mod = await import('../../index.ts');
  const fake = fakeCtx();
  mod.apply(fake.ctx);
  const server = http.createServer((req, res) => fake.state.handler?.(req, res));
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/vidglean`;
  try {
    const posts: Array<Promise<PostResult>> = [];
    for (let i = 0; i < 5; i++) posts.push(post(base, '/video-review', { id, state: 'learning' }));
    posts.push(post(base, '/video-tags', { id, tags: ['x', 'y'], collections: ['col'], favorite: true }));
    const results = await Promise.all(posts);
    for (const r of results) assert.equal(r.status, 200, `unexpected response: ${JSON.stringify(r.json)}`);
    const meta = await readMeta(id);
    assert.equal(meta.review.count, 5);
    assert.deepEqual(meta.tags, ['x', 'y']);
    assert.deepEqual(meta.collections, ['col']);
    assert.equal(meta.favorite, true);
  } finally {
    await new Promise((doneClose) => server.close(doneClose));
    for (const d of fake.state.disposers)
      try {
        d?.();
      } catch {}
  }
});

test('opSummary writes only summary fields: tags/review present at start survive the LLM call', async () => {
  const id = 'ml-op';
  await seed(id, { tags: ['keepme'], review: { state: 'reviewed', count: 7, lastReviewedAt: '2026-01-02T00:00:00.000Z' } });
  await writeFile(join(store.LIB_DIR, id, 'transcript.json'), JSON.stringify({ language: 'zh', duration: 60, segments: [{ start: 0, end: 10, text: '梯度下降 学习率' }] }));
  const summaryText = '## 概览\n概述\n\n## 章节\n- 章节\n\n## 关键概念\n- 概念\n\n## 公式\n- 公式\n\n## 易错点\n- 点\n\n## 要点\n- 一\n\n## 结论\n- 结';
  const calls: unknown[] = [];
  const ctx: TaskContext = {
    llm: {
      stream(options) {
        calls.push(options);
        return (async function* () {
          yield { type: 'text-delta', text: summaryText };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
  const settings = { provider: 'p', model: 'm' };
  // Mutate tags/review while the LLM call is in flight (after opSummary loaded meta, before it writes).
  const origStream = ctx.llm!.stream!.bind(ctx.llm!);
  ctx.llm!.stream = (options) => {
    const gen = origStream(options);
    return (async function* () {
      for await (const c of gen) yield c;
      await store.patchMeta(id, { tags: ['changed-in-flight'] });
      await store.setReview(id, 'mastered');
    })();
  };
  const res = await ops.opSummary({ id }, { settings, log: () => {}, ctx, signal: undefined, setProgress: () => {} });
  assert.ok(res.text!.length > 0);
  const meta = await readMeta(id);
  assert.deepEqual(meta.tags, ['changed-in-flight']);
  assert.equal(meta.review.count, 8);
  assert.equal(meta.review.state, 'mastered');
  assert.ok(meta.summary!.chars! > 0);
  assert.equal(calls.length, 1);
});

test('atomicWrite/renameWithRetry: transient Windows EPERM on rename is retried and temp files are cleaned on final failure', async () => {
  const { promises: fsp } = await import('node:fs');
  const realRename = fsp.rename;
  const src = join(HOME, 'rw-src.tmp');
  const dst = join(HOME, 'rw-dst.json');
  await writeFile(src, 'v1');
  let calls = 0;
  fsp.rename = async (a, b) => {
    calls++;
    if (calls <= 2) {
      throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    }
    return realRename(a, b);
  };
  try {
    await store.renameWithRetry(src, dst);
    assert.equal(calls, 3, 'retried twice then succeeded');
    assert.equal(await readFile(dst, 'utf8'), 'v1');
  } finally {
    fsp.rename = realRename;
  }

  // Exhaust the retry budget: the original error is surfaced and the stray temp file removed.
  const src2 = join(HOME, 'rw-src2.tmp');
  const dst2 = join(HOME, 'rw-dst2.json');
  await writeFile(src2, 'v2');
  fsp.rename = async () => {
    throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
  };
  try {
    await assert.rejects(() => store.renameWithRetry(src2, dst2), /EPERM/);
  } finally {
    fsp.rename = realRename;
  }
  assert.equal(existsSyncCompatLocal(src2), false, 'temp file cleaned after giving up');
});

/* ---------- cross-process meta lock (0.6.0): file lock inside library/<id>/.meta.lock ---------- */

/** Spawn an idle child and return its pid; caller must kill it in a finally block. */
async function liveChild() {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  await new Promise((done, fail) => {
    child.once('spawn', done);
    child.once('error', fail);
  });
  return child;
}

const lockFileOf = (id: string) => join(store.LIB_DIR, id, store.META_LOCK_FILE);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('cross-process file lock: a lock held by another live pid blocks meta writes until released', async () => {
  const id = 'ml-file-wait';
  await seed(id);
  const child = await liveChild();
  const lock = lockFileOf(id);
  try {
    await writeFile(lock, JSON.stringify({ pid: child.pid, ts: Date.now(), token: 'other' }), 'utf8');
    let settled = false;
    const pending = store.patchMeta(id, { fromLockWait: true }).then((m) => {
      settled = true;
      return m;
    });
    await sleep(120);
    assert.equal(settled, false, 'patchMeta must wait while another process holds the lock');
    await rm(lock, { force: true }); // the other process releases
    const meta = (await pending)!;
    assert.equal(meta['fromLockWait'], true);
    assert.equal((await readMeta(id))['fromLockWait'], true);
    assert.equal(existsSyncCompatLocal(lock), false, 'lock file removed after our write');
  } finally {
    child.kill();
    await rm(lock, { force: true }).catch(() => {});
  }
});

test('stale locks (dead pid, expired ts, own leftover pid) are cleaned and writes proceed', async () => {
  const id = 'ml-file-stale';
  await seed(id);
  const lock = lockFileOf(id);
  // dead pid: a child that has already exited
  const dead = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  await new Promise((r) => dead.once('exit', r));
  await writeFile(lock, JSON.stringify({ pid: dead.pid, ts: Date.now(), token: 'dead' }), 'utf8');
  await store.patchMeta(id, { stale: 'dead-pid' });
  assert.equal((await readMeta(id)).stale, 'dead-pid');
  assert.equal(existsSyncCompatLocal(lock), false);

  // expired ts with a live pid
  const child = await liveChild();
  try {
    await writeFile(lock, JSON.stringify({ pid: child.pid, ts: Date.now() - 120000, token: 'old' }), 'utf8');
    await store.patchMeta(id, { stale: 'expired-ts' });
    assert.equal((await readMeta(id)).stale, 'expired-ts');
    assert.equal(existsSyncCompatLocal(lock), false);
  } finally {
    child.kill();
    await rm(lock, { force: true }).catch(() => {});
  }

  // a leftover lock carrying our own pid (pid reuse after a crash) must not deadlock us
  await writeFile(lock, JSON.stringify({ pid: process.pid, ts: Date.now(), token: 'self' }), 'utf8');
  await store.patchMeta(id, { stale: 'own-pid' });
  assert.equal((await readMeta(id)).stale, 'own-pid');
  assert.equal(existsSyncCompatLocal(lock), false);
});

test('a lock that stays held until the wait budget throws META_LOCK_TIMEOUT without touching meta or the lock', async () => {
  const id = 'ml-file-timeout';
  await seed(id, { untouched: true });
  const child = await liveChild();
  const lock = lockFileOf(id);
  const prevWait = process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
  const prevRetry = process.env['VIDGLEAN_META_LOCK_RETRY_MS'];
  process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = '120';
  process.env['VIDGLEAN_META_LOCK_RETRY_MS'] = '15';
  try {
    await writeFile(lock, JSON.stringify({ pid: child.pid, ts: Date.now(), token: 'held' }), 'utf8');
    await assert.rejects(
      () => store.patchMeta(id, { timeoutPatch: true }),
      (e) => errorLike(e).code === 'META_LOCK_TIMEOUT'
    );
    const meta = await readMeta(id);
    assert.equal(meta.timeoutPatch, undefined, 'no write happens while the lock is held');
    assert.ok(existsSyncCompatLocal(lock), 'the holder’s lock is left in place for it to release');
  } finally {
    if (prevWait === undefined) delete process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
    else process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = prevWait;
    if (prevRetry === undefined) delete process.env['VIDGLEAN_META_LOCK_RETRY_MS'];
    else process.env['VIDGLEAN_META_LOCK_RETRY_MS'] = prevRetry;
    child.kill();
    await rm(lock, { force: true }).catch(() => {});
  }
});

test('two OS processes patching the same meta do not lose updates (real child process + parent)', async () => {
  const id = 'ml-two-proc';
  await seed(id);
  const storeUrl = new URL('../../src/host/library/store.ts', import.meta.url).href;
  const script = [
    `const store = await import(${JSON.stringify(storeUrl)});`,
    `for (let i = 0; i < 15; i++) await store.updateMeta(${JSON.stringify(id)}, (m) => { m.n = (m.n || 0) + 1; });`,
  ].join(' ');
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    cwd: resolve('.'),
    env: { ...process.env, VIDGLEAN_HOME: HOME },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  const exited = new Promise((resolveExit) => child.once('exit', (code) => resolveExit(code)));
  const parentWork = Promise.all(
    Array.from({ length: 15 }, () =>
      store.updateMeta(id, (m) => {
        const next = (Number(m['n']) || 0) + 1;
        Object.assign(m, { n: next });
      })
    )
  );
  const [code] = await Promise.all([exited, parentWork]);
  assert.equal(code, 0, `child writer exited cleanly: ${stderr}`);
  const meta = await readMeta(id);
  assert.equal(meta.n, 30, '15 parent + 15 child increments must all survive');
  assert.equal(existsSyncCompatLocal(lockFileOf(id)), false, 'no lock file left behind');
});

test('unknown video: updateMeta creates no directory and no lock file', async () => {
  await store.updateMeta('ml-file-ghost', (m) => {
    m['x'] = 1;
  });
  assert.equal(existsSyncCompatLocal(join(store.LIB_DIR, 'ml-file-ghost')), false);
});

test('listVideos/storage ignore the lock: a video directory with only meta.json and no active write lists cleanly', async () => {
  const id = 'ml-file-list';
  await seed(id, { title: 'Lock list' });
  const listed = await store.listVideos();
  assert.ok(listed.some((v) => v.id === id));
  assert.equal(existsSyncCompatLocal(lockFileOf(id)), false);
  assert.deepEqual((await readdir(join(store.LIB_DIR, id))).sort(), ['meta.json']);
});

test('a zero-byte or corrupt .meta.lock is stale after staleMs and never spins forever', async () => {
  const id = 'ml-file-poison';
  await seed(id);
  const lock = lockFileOf(id);
  const prevWait = process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
  const prevRetry = process.env['VIDGLEAN_META_LOCK_RETRY_MS'];
  const prevStale = process.env['VIDGLEAN_META_LOCK_STALE_MS'];
  process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = '400';
  process.env['VIDGLEAN_META_LOCK_RETRY_MS'] = '10';
  process.env['VIDGLEAN_META_LOCK_STALE_MS'] = '50';
  try {
    for (const [label, body] of [
      ['empty', ''],
      ['garbage', 'not json'],
      ['partial-token', '{"pid":'],
    ] as [string, string][]) {
      await writeFile(lock, body, 'utf8');
      const old = new Date(Date.now() - 1000);
      await utimes(lock, old, old);
      const t0 = Date.now();
      await store.patchMeta(id, { [label]: true });
      assert.ok(Date.now() - t0 < 2000, `${label} lock must be cleaned, not spun on`);
      assert.equal((await readMeta(id))[label], true);
    }
    // Fresh broken lock that is NOT yet stale must still time out (not delete a writer's lock).
    process.env['VIDGLEAN_META_LOCK_STALE_MS'] = '60000';
    await writeFile(lock, '', 'utf8');
    await assert.rejects(
      () => store.patchMeta(id, { freshBroken: true }),
      (e) => errorLike(e).code === 'META_LOCK_TIMEOUT'
    );
  } finally {
    for (const [k, v] of [
      ['VIDGLEAN_META_LOCK_WAIT_MS', prevWait],
      ['VIDGLEAN_META_LOCK_RETRY_MS', prevRetry],
      ['VIDGLEAN_META_LOCK_STALE_MS', prevStale],
    ] as [string, string | undefined][]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await rm(lock, { force: true }).catch(() => {});
  }
});

test('concurrent appendChat calls never lose a chat entry', async () => {
  const id = 'ml-chat';
  await seed(id);
  const writes = Array.from({ length: 20 }, (_, i) => store.appendChat(id, { q: `q${i}`, a: `a${i}`, citations: [], at: new Date().toISOString() }));
  await Promise.all(writes);
  const { chat } = (await store.loadVideo(id))!;
  assert.equal(chat.length, 20, 'all 20 chat entries survive');
  assert.deepEqual(chat.map((c) => c.q).sort(), Array.from({ length: 20 }, (_, i) => `q${i}`).sort());
});

test('a video directory deleted while a writer waits for .meta.lock does not surface raw ENOENT', async () => {
  const id = 'ml-file-vanished';
  await seed(id);
  const lock = lockFileOf(id);
  // Another process holds a fresh lock; a concurrent opDelete removes the whole video dir.
  const child = await liveChild();
  const waitMs = process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
  process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = '900';
  try {
    await writeFile(lock, JSON.stringify({ pid: child.pid, ts: Date.now(), token: 'deleter' }), 'utf8');
    const pending = store.patchMeta(id, { shouldNotThrow: true });
    // Wait until the writer is actually waiting on the held lock, then delete the video dir like opDelete does.
    await new Promise((r) => setTimeout(r, 60));
    await rmRetry(join(store.LIB_DIR, id));
    const ret = await pending;
    assert.equal(ret, null, 'a vanished video is treated as no-meta, not a thrown ENOENT');
  } finally {
    if (waitMs === undefined) delete process.env['VIDGLEAN_META_LOCK_WAIT_MS'];
    else process.env['VIDGLEAN_META_LOCK_WAIT_MS'] = waitMs;
    child.kill();
    await rmRetry(join(store.LIB_DIR, id)).catch(() => {});
  }
});
