// Per-video meta concurrency: serialized review counting, field-level patches and
// stale-snapshot protection (v0.3.1). Hermetic: temp VIDGLEAN_HOME before host imports.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync as existsSyncCompatLocal } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const HOME = await mkdtemp(join(tmpdir(), 'vg-metalock-'));
process.env.VIDGLEAN_HOME = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});

const store = await import('../../src/host/library/store.js');
const ops = await import('../../src/host/ops.js');

const readMeta = async (id) => JSON.parse(await readFile(join(store.LIB_DIR, id, 'meta.json'), 'utf8'));

async function seed(id, extra = {}) {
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
  const stale = await store.getVideo(id);
  // Simulate: an AI job loaded meta before the user clicked review.
  await store.setReview(id, 'learning');
  await store.setReview(id, 'learning');
  // Old code did writeMeta(stale meta) after the LLM finished — that would reset review.
  await store.patchMeta(id, { summary: { chars: 42, createdAt: new Date().toISOString() } });
  const meta = await readMeta(id);
  assert.equal(meta.review.count, 2);
  assert.equal(meta.summary.chars, 42);
  assert.equal(stale.meta.review, undefined, 'the stale snapshot really predates the review');
});

test('withMetaLock serializes tasks and a failing task does not poison the queue', async () => {
  const id = 'ml-lock';
  await seed(id);
  const order = [];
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
      m.x = 1;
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
  assert.equal(meta.summary.chars, 9, 'AI summary survives re-ingest');
  assert.equal(meta.cardCount, 5);
});

test('concurrent updateMeta callbacks run one after another (no interleaved read-modify-write)', async () => {
  const id = 'ml-serial';
  await seed(id);
  const seen = [];
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      store.updateMeta(id, async (m) => {
        m.n = (m.n || 0) + 1;
        seen.push(m.n);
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

/** Minimal plugin harness from api.test.mjs, just for the HTTP routes. */
function fakeCtx() {
  const state = { tools: [], handler: null, disposers: [] };
  const services = {
    tools: {
      register: (t) => {
        state.tools.push(t);
        return () => {};
      },
    },
    webServer: {
      register: (opts) => {
        state.handler = opts.handler;
        return () => {};
      },
    },
    llm: null,
    agentDefaultModel: null,
  };
  return {
    state,
    ctx: {
      get: (name) => services[name],
      inject(names, cb) {
        cb({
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
    },
  };
}
const post = async (base, path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, json: await r.json() };
};

test('HTTP: concurrent /video-review and /video-tags keep both updates (no lost update)', async () => {
  const id = 'ml-http';
  await seed(id);
  const mod = await import('../../index.js');
  const fake = fakeCtx();
  mod.apply(fake.ctx);
  const server = http.createServer((req, res) => fake.state.handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/vidglean`;
  try {
    const posts = [];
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
    await new Promise((resolve) => server.close(resolve));
    for (const d of fake.state.disposers)
      try {
        d();
      } catch {}
  }
});

test('opSummary writes only summary fields: tags/review present at start survive the LLM call', async () => {
  const id = 'ml-op';
  await seed(id, { tags: ['keepme'], review: { state: 'reviewed', count: 7, lastReviewedAt: '2026-01-02T00:00:00.000Z' } });
  await writeFile(join(store.LIB_DIR, id, 'transcript.json'), JSON.stringify({ language: 'zh', duration: 60, segments: [{ start: 0, end: 10, text: '梯度下降 学习率' }] }));
  const summaryText = '## 概览\n概述\n\n## 章节\n- 章节\n\n## 关键概念\n- 概念\n\n## 公式\n- 公式\n\n## 易错点\n- 点\n\n## 要点\n- 一\n\n## 结论\n- 结';
  const calls = [];
  const ctx = {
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
  const origStream = ctx.llm.stream;
  ctx.llm.stream = (options) => {
    const gen = origStream(options);
    return (async function* () {
      for await (const c of gen) yield c;
      await store.patchMeta(id, { tags: ['changed-in-flight'] });
      await store.setReview(id, 'mastered');
    })();
  };
  const res = await ops.opSummary({ id }, { settings, log: () => {}, ctx, signal: undefined, setProgress: () => {} });
  assert.ok(res.text.length > 0);
  const meta = await readMeta(id);
  assert.deepEqual(meta.tags, ['changed-in-flight']);
  assert.equal(meta.review.count, 8);
  assert.equal(meta.review.state, 'mastered');
  assert.ok(meta.summary.chars > 0);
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
      /** @type {any} */ const e = new Error('EPERM: operation not permitted');
      e.code = 'EPERM';
      throw e;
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
    /** @type {any} */ const e = new Error('EPERM: operation not permitted');
    e.code = 'EPERM';
    throw e;
  };
  try {
    await assert.rejects(() => store.renameWithRetry(src2, dst2), /EPERM/);
  } finally {
    fsp.rename = realRename;
  }
  assert.equal(existsSyncCompatLocal(src2), false, 'temp file cleaned after giving up');
});
