/** 0.3.0 cleanup/alias regressions: utm-normalized generic ids, cache cleanup on delete, stale .part cleanup. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostContext } from '../../index.ts';

const dir = await mkdtemp(join(tmpdir(), 'vg-clean-'));
process.env['VIDGLEAN_HOME'] = dir;
after(async () => {
  await rm(dir, { recursive: true, force: true });
});
const store = await import('../../src/host/library/store.ts');
const { opDelete } = await import('../../src/host/ops.ts');
const { extractUrlId, genericIdCandidates, normalizeGenericUrl, extractUrlIdLegacy } = await import('../../src/host/media/youtube.ts');
const { getAdapter, BUILTIN_ADAPTERS } = await import('../../src/host/media/adapters.ts');
const mod = await import('../../index.ts');

test('generic ids drop utm_* tracking params but keep meaningful query params', () => {
  const clean = 'https://vimeo.com/76979871';
  const tracked = 'https://vimeo.com/76979871?utm_source=x&utm_medium=y&utm_campaign=z';
  assert.equal(extractUrlId(tracked), extractUrlId(clean));
  assert.equal(normalizeGenericUrl(tracked), 'https://vimeo.com/76979871');
  const withQ = 'https://example.com/watch?b=2&a=1&utm_source=tw';
  const withQ2 = 'https://example.com/watch?a=1&b=2';
  assert.equal(extractUrlId(withQ), extractUrlId(withQ2));
  // very different urls still differ
  assert.notEqual(extractUrlId('https://vimeo.com/76979872'), extractUrlId(clean));
  // fbclid is a tracking param too
  assert.equal(extractUrlId('https://vimeo.com/76979871?fbclid=abc'), extractUrlId(clean));
});

test('genericIdCandidates returns normalized first and legacy id only when they differ; adapter resolves existing legacy dir', async () => {
  const url = 'https://vimeo.com/76979871?utm_source=newsletter';
  const norm = extractUrlId(url);
  const legacy = extractUrlIdLegacy(url) ?? '';
  assert.notEqual(norm, legacy);
  assert.deepEqual(genericIdCandidates(url), [norm, legacy]);
  assert.deepEqual(genericIdCandidates('https://vimeo.com/76979871'), [norm]);

  const adapter = getAdapter(url)!;
  assert.equal(adapter.id, 'generic');
  assert.equal(await adapter.resolveId(url), norm, 'no existing dir -> normalized id');

  // Simulate an entry created before 0.3.0 under the legacy id (with tracking query).
  await mkdir(join(store.LIB_DIR, legacy), { recursive: true });
  await writeFile(join(store.LIB_DIR, legacy, 'meta.json'), JSON.stringify({ id: legacy, platform: 'generic', title: 'legacy', url }));
  assert.equal(await adapter.resolveId(url), legacy, 'existing legacy dir wins (lazy alias)');
  // another URL (no existing dir) still maps to normalized
  assert.equal(await adapter.resolveId('https://vimeo.com/76979872?utm_source=x'), extractUrlId('https://vimeo.com/76979872'));
  assert.equal(BUILTIN_ADAPTERS[2]!.id, 'generic');
});

test('opDelete removes the per-video cache dir (chunk summaries) as well as the library dir', async () => {
  const id = 'vid-cache-del';
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: 'x', platform: 'bilibili' }));
  await mkdir(join(dir, 'cache', id), { recursive: true });
  await writeFile(join(dir, 'cache', id, 'chunk-summaries.json'), '{"schema":"x"}');
  await opDelete({ id });
  assert.equal((await readdir(store.LIB_DIR)).includes(id), false);
  const cacheNames: string[] = await readdir(join(dir, 'cache')).catch(() => []);
  assert.equal(cacheNames.includes(id), false, 'cache/<id> must be removed by opDelete');
});

test('opDelete removes the derived embedding index cache/embeddings/<id>.json and leaves other vectors alone', async () => {
  const id = 'vid-embed-del';
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: 'x', platform: 'bilibili' }));
  await mkdir(join(dir, 'cache', 'embeddings'), { recursive: true });
  await writeFile(join(dir, 'cache', 'embeddings', `${id}.json`), JSON.stringify({ schema: 'dsh-vidglean/embeddings@1', chunks: [] }));
  await writeFile(join(dir, 'cache', 'embeddings', 'keep-me.json'), JSON.stringify({ schema: 'dsh-vidglean/embeddings@1', chunks: [] }));
  await opDelete({ id });
  const left = await readdir(join(dir, 'cache', 'embeddings'));
  assert.equal(left.includes(`${id}.json`), false, 'cache/embeddings/<id>.json is removed with the video');
  assert.equal(left.includes('keep-me.json'), true, 'other videos embedding indexes survive');
});

test('opDelete serializes with an in-flight updateMeta: no resurrected half-empty directory after delete', async () => {
  const id = 'vid-delete-lock';
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: 'x', platform: 'bilibili' }));
  let release!: () => void;
  let entered!: () => void;
  const enteredP = new Promise<void>((r) => {
    entered = r;
  });
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const upd = store.updateMeta(id, async (m) => {
    entered();
    await gate;
    m.title = 'updated';
  });
  await enteredP; // updateMeta holds the per-video lock and is paused mid-mutation
  const del = opDelete({ id });
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(existsSync(join(store.LIB_DIR, id)), true, 'delete waits for the in-flight meta writer');
  release();
  await upd.catch(() => {});
  await del;
  assert.equal(existsSync(join(store.LIB_DIR, id)), false, 'video directory stays deleted (not recreated by the writer)');
});
test('storageClean also removes stale .part downloads but never completed media or the library', async () => {
  const id = 'vid-part-clean';
  const vdir = join(store.LIB_DIR, id);
  await mkdir(vdir, { recursive: true });
  await writeFile(join(vdir, 'meta.json'), '{"id":"vid-part-clean"}');
  await writeFile(join(vdir, 'audio.m4a.part'), Buffer.alloc(10, 1));
  await writeFile(join(vdir, 'video.mp4'), 'complete');
  // Leftover yt-dlp caption temp files from older versions must be cleaned too (0.5.0).
  await writeFile(join(vdir, 'cap.en.json3'), '{"events":[]}');
  await writeFile(join(vdir, 'cap.zh-Hans.vtt'), 'WEBVTT');
  await writeFile(join(vdir, 'cap-keep.txt'), 'not a caption file');
  // Crash leftovers from multi-part durl concat (0.6.0).
  await mkdir(join(vdir, '.durl-parts'), { recursive: true });
  await writeFile(join(vdir, '.durl-parts', 'part1.m4s'), 'x');
  await writeFile(join(vdir, '.durl-parts', 'merged.mp4'), 'y');
  const state: { handler: ((req: http.IncomingMessage, res: http.ServerResponse) => unknown) | null } = { handler: null };
  const ctx: HostContext = {
    get: (name) => (name === 'credentials' ? undefined : undefined),
    inject(_names, cb) {
      const child: HostContext = {
        inject: ctx.inject,
        effect(fn) {
          fn();
        },
        tools: { register: () => () => {} },
        webServer: {
          register: (o) => {
            state.handler = o.handler as (req: http.IncomingMessage, res: http.ServerResponse) => unknown;
            return () => {};
          },
        },
      };
      cb(child);
    },
    effect(fn) {
      fn();
    },
  };
  mod.apply(ctx);
  const server = http.createServer((req, res) => {
    state.handler?.(req, res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/vidglean/storage/clean`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const out = (await r.json()) as { ok: boolean; value: { partRemoved: number; captionRemoved: number; durlPartsRemoved: number } };
    assert.equal(out.ok, true);
    assert.ok(out.value.partRemoved >= 1, `partRemoved=${out.value.partRemoved}`);
    assert.ok(out.value.captionRemoved >= 2, `captionRemoved=${out.value.captionRemoved}`);
    assert.ok(out.value.durlPartsRemoved >= 1, `durlPartsRemoved=${out.value.durlPartsRemoved}`);
    const left = await readdir(vdir);
    assert.equal(left.includes('audio.m4a.part'), false);
    assert.equal(left.includes('cap.en.json3'), false);
    assert.equal(left.includes('cap.zh-Hans.vtt'), false);
    assert.equal(left.includes('cap-keep.txt'), true, 'non-caption files are untouched');
    assert.equal(left.includes('.durl-parts'), false, 'durl concat crash leftovers are cleaned');
    assert.equal(left.includes('video.mp4'), true);
    assert.ok((await stat(join(vdir, 'video.mp4'))).size > 0);
    await readFile(join(vdir, 'meta.json'), 'utf8');
  } finally {
    server.close();
  }
});
