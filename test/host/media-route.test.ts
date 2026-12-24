/** HTTP tests for GET /media (streaming + Range) and the knowledge-home route registration. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: set VIDGLEAN_HOME before importing any host module (store.js reads it at load).
const HOME = await mkdtemp(join(tmpdir(), 'vg-media-route-'));
process.env['VIDGLEAN_HOME'] = HOME;
import type { RouteContext } from '../../src/host/http/http.ts';
const { createApiHandler } = await import('../../src/host/http/router.ts');
const { mediaContentType, parseByteRange, isSafeMediaId } = await import('../../src/host/http/routes/library.ts');

const LIB = join(HOME, 'library');
const handler = createApiHandler(() => ({ get: () => undefined }) as unknown as RouteContext['ctx']);
const server = http.createServer((req, res) => handler(req, res));
let base = '';

// 64 distinguishable bytes: [0, 1, ..., 63].
const FULL = Buffer.from(Array.from({ length: 64 }, (_, i) => i));

interface SeedFiles {
  [name: string]: string | Buffer | unknown;
}

async function seedVideo(id: string, meta: Record<string, unknown> = {}, files: SeedFiles = {}) {
  const dir = join(LIB, id);
  await mkdir(dir, { recursive: true });
  const doc = { id, title: `Media ${id}`, platform: 'bilibili', duration: 10, ...meta };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(doc));
  for (const [name, value] of Object.entries(files)) {
    await writeFile(join(dir, name), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  }
  return dir;
}

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  base = `http://127.0.0.1:${port}/api/vidglean`;

  // Full video: meta.files uses an absolute path (as real libs do).
  const fullDir = await seedVideo('vid-full', {}, {});
  await writeFile(join(fullDir, 'video.mp4'), FULL);
  await writeFile(join(fullDir, 'meta.json'), JSON.stringify({ id: 'vid-full', title: 'Full', platform: 'youtube', duration: 5, files: { mp4: join(fullDir, 'video.mp4') } }));

  // Convention fallback: no meta.files, only library/<id>/video.mp4.
  await seedVideo('vid-convention', {}, { 'video.mp4': FULL });

  // meta.files.video (m4s) with no mp4 → served as video/mp4.
  const m4sDir = await seedVideo('vid-m4s', {}, { 'video.m4s': FULL });
  await writeFile(join(m4sDir, 'meta.json'), JSON.stringify({ id: 'vid-m4s', title: 'M4S', files: { video: join(m4sDir, 'video.m4s') } }));

  // Both mp4 and video set: mp4 wins.
  const prioDir = await seedVideo('vid-priority', {}, { 'a.mp4': Buffer.from('MP4!'), 'b.m4s': Buffer.from('M4S!') });
  await writeFile(join(prioDir, 'meta.json'), JSON.stringify({ id: 'vid-priority', files: { mp4: join(prioDir, 'a.mp4'), video: join(prioDir, 'b.m4s') } }));

  // Audio via meta.files.audio (m4a → audio/mp4).
  const audioDir = await seedVideo('vid-audio', {}, { 'audio.m4a': FULL });
  await writeFile(join(audioDir, 'meta.json'), JSON.stringify({ id: 'vid-audio', files: { audio: join(audioDir, 'audio.m4a') } }));

  // Audio via the convention filename (no meta.files).
  await seedVideo('vid-audio-conv', {}, { 'audio.m4a': FULL });

  // meta.files points OUTSIDE library/<id>/ — an existing secret must not be served.
  const evilDir = await seedVideo('vid-evil', {}, { 'video.mp4': Buffer.from('IN-DIR') });
  await writeFile(join(HOME, 'secret.mp4'), Buffer.from('TOP SECRET BYTES'));
  await writeFile(join(evilDir, 'meta.json'), JSON.stringify({ id: 'vid-evil', files: { mp4: join(HOME, 'secret.mp4') } }));

  // Sibling video's file via a relative path is also outside this video's dir.
  const siblingDir = await seedVideo('vid-sibling', {}, {});
  await writeFile(join(siblingDir, 'meta.json'), JSON.stringify({ id: 'vid-sibling', files: { mp4: join('..', 'vid-full', 'video.mp4') } }));

  // A video with meta.json but no media at all.
  await seedVideo('vid-nofile', {}, {});

  // Other extensions via meta.files.mp4 (content type is decided by the real extension).
  const webmDir = await seedVideo('vid-webm', {}, { 'clip.webm': FULL });
  await writeFile(join(webmDir, 'meta.json'), JSON.stringify({ id: 'vid-webm', files: { mp4: join(webmDir, 'clip.webm') } }));
  const mp3Dir = await seedVideo('vid-mp3', {}, { 'sound.mp3': FULL });
  await writeFile(join(mp3Dir, 'meta.json'), JSON.stringify({ id: 'vid-mp3', files: { audio: join(mp3Dir, 'sound.mp3') } }));
  const binDir = await seedVideo('vid-bin', {}, { 'blob.bin': FULL });
  await writeFile(join(binDir, 'meta.json'), JSON.stringify({ id: 'vid-bin', files: { mp4: join(binDir, 'blob.bin') } }));
  // A symlink inside the video dir pointing outside it must not be followed out of the dir.
  const linkDir = await seedVideo('vid-symlink', {}, { 'video.mp4': FULL });
  try {
    await symlink(join(HOME, 'secret.mp4'), join(linkDir, 'escape.mp4'), 'file');
    await writeFile(join(linkDir, 'meta.json'), JSON.stringify({ id: 'vid-symlink', files: { mp4: join(linkDir, 'escape.mp4') } }));
  } catch {
    // Symlinks are unavailable on some Windows setups; the lexical outside-dir cases above still run.
  }
});

after(async () => {
  await new Promise((resolve) => server.close(() => resolve(undefined)));
  await rm(HOME, { recursive: true, force: true });
});

const mediaUrl = (id: string, kind?: string) => `${base}/media?id=${encodeURIComponent(id)}${kind ? `&kind=${kind}` : ''}`;

async function getBytes(id: string, headers: Record<string, string> = {}, kind?: string) {
  const r = await fetch(mediaUrl(id, kind), { headers });
  return { r, buf: Buffer.from(await r.arrayBuffer()) };
}

test('GET /media without Range returns 200 with the full file, Content-Length, Content-Type and Accept-Ranges', async () => {
  const { r, buf } = await getBytes('vid-full', {}, 'video');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  assert.equal(r.headers.get('accept-ranges'), 'bytes');
  assert.equal(r.headers.get('content-length'), String(FULL.length));
  assert.equal(r.headers.get('content-range'), null);
  assert.deepEqual(buf, FULL);
  assert.deepEqual(buf, await (await fetch(mediaUrl('vid-full'))).arrayBuffer().then((b) => Buffer.from(b)), 'kind defaults to video');
});

test('GET /media Range middle segment (bytes=10-19) returns 206 with exact slice and headers', async () => {
  const { r, buf } = await getBytes('vid-full', { range: 'bytes=10-19' }, 'video');
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 10-19/64');
  assert.equal(r.headers.get('accept-ranges'), 'bytes');
  assert.equal(r.headers.get('content-length'), '10');
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(buf, FULL.subarray(10, 20));
  // Single-byte range at the very start and end.
  const first = await getBytes('vid-full', { range: 'bytes=0-0' }, 'video');
  assert.equal(first.r.status, 206);
  assert.equal(first.r.headers.get('content-range'), 'bytes 0-0/64');
  assert.deepEqual(first.buf, Buffer.from([0]));
  const last = await getBytes('vid-full', { range: 'bytes=63-63' }, 'video');
  assert.equal(last.r.status, 206);
  assert.equal(last.r.headers.get('content-range'), 'bytes 63-63/64');
  assert.deepEqual(last.buf, Buffer.from([63]));
});

test('GET /media open-ended Range (bytes=start-) and open-ended full range return 206 from start to EOF', async () => {
  const { r, buf } = await getBytes('vid-full', { range: 'bytes=60-' }, 'video');
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 60-63/64');
  assert.equal(r.headers.get('content-length'), '4');
  assert.deepEqual(buf, FULL.subarray(60));
  const all = await getBytes('vid-full', { range: 'bytes=0-' }, 'video');
  assert.equal(all.r.status, 206);
  assert.equal(all.r.headers.get('content-range'), 'bytes 0-63/64');
  assert.equal(all.r.headers.get('content-length'), '64');
  assert.deepEqual(all.buf, FULL);
  // End beyond EOF is clamped to the last byte.
  const clamped = await getBytes('vid-full', { range: 'bytes=60-9999' }, 'video');
  assert.equal(clamped.r.status, 206);
  assert.equal(clamped.r.headers.get('content-range'), 'bytes 60-63/64');
  assert.deepEqual(clamped.buf, FULL.subarray(60));
});

test('GET /media suffix Range (bytes=-N) returns the last N bytes, and N larger than the file returns all of it', async () => {
  const { r, buf } = await getBytes('vid-full', { range: 'bytes=-4' }, 'video');
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 60-63/64');
  assert.equal(r.headers.get('content-length'), '4');
  assert.deepEqual(buf, FULL.subarray(60));
  const whole = await getBytes('vid-full', { range: 'bytes=-1000' }, 'video');
  assert.equal(whole.r.status, 206);
  assert.equal(whole.r.headers.get('content-range'), 'bytes 0-63/64');
  assert.equal(whole.r.headers.get('content-length'), '64');
  assert.deepEqual(whole.buf, FULL);
});

test('GET /media invalid or out-of-range Range returns 416 + Content-Range: bytes */total', async () => {
  for (const range of ['bytes=64-', 'bytes=100-200', 'bytes=10-5', 'bytes=-0', 'bytes=-', 'bytes=abc', 'items=0-1', 'bytes=0-1,4-5']) {
    const { r } = await getBytes('vid-full', { range }, 'video');
    assert.equal(r.status, 416, `range=${range}`);
    assert.equal(r.headers.get('content-range'), 'bytes */64', `range=${range}`);
    assert.equal(r.headers.get('accept-ranges'), 'bytes', `range=${range}`);
    assert.equal(Number(r.headers.get('content-length')), 0, `range=${range}`);
  }
});

test('GET /media refuses a symlinked meta.files target that resolves outside library/<id>/', async () => {
  const r = await fetch(mediaUrl('vid-symlink'));
  const text = await r.text();
  if (r.status === 200) assert.equal(text.includes('TOP SECRET'), false, 'a symlink must never leak an out-of-dir file');
  else assert.equal(r.status, 404, 'symlinked escape target is a 404 (or, if symlinks are unavailable, convention fallback serves in-dir video)');
});
test('GET /media returns 404 JSON for unknown ids, missing files and out-of-library meta.files paths', async () => {
  for (const id of ['no-such-video', 'vid-nofile']) {
    const { r, buf } = await getBytes(id, {}, 'video');
    assert.equal(r.status, 404, id);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.deepEqual(JSON.parse(buf.toString('utf8')), { ok: false, error: 'not found' }, id);
  }
  // vid-nofile has no audio either; vid-audio has no video.
  for (const [id, kind] of [
    ['vid-nofile', 'audio'],
    ['vid-audio', 'video'],
    ['vid-audio-conv', 'video'],
  ] as [string, string][]) {
    const { r, buf } = await getBytes(id, {}, kind);
    assert.equal(r.status, 404, `${id}/${kind}`);
    assert.deepEqual(JSON.parse(buf.toString('utf8')), { ok: false, error: 'not found' });
  }
  // Absolute meta.files.mp4 outside library/<id>/ → 404 even though the target exists (and a local video.mp4 exists).
  for (const id of ['vid-evil', 'vid-sibling']) {
    const { r, buf } = await getBytes(id, {}, 'video');
    assert.equal(r.status, 404, id);
    const text = buf.toString('utf8');
    assert.match(text, /not found/);
    assert.equal(buf.includes(Buffer.from('SECRET')), false);
    assert.equal(buf.includes(Buffer.from('IN-DIR')), false);
  }
});

test('GET /media rejects path-traversal ids and invalid kinds before touching the filesystem', async () => {
  const badIds = ['../secret', '..\\secret', 'a/b', 'a\\b', '..', '.', 'vid-full/../vid-full', 'vid-full..'];
  for (const id of badIds) {
    const r = await fetch(`${base}/media?id=${encodeURIComponent(id)}`);
    assert.equal(r.status, 400, `id=${id}`);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
    const body = await r.json();
    assert.equal(body.ok, false);
    assert.equal(r.status === 400, true);
  }
  // A traversal via a nested URL path is not a media route at all (still not a 200).
  const nested = await fetch(`${base}/media/../secret.mp4`);
  assert.notEqual(nested.status, 200);
  const noId = await fetch(`${base}/media`);
  assert.equal(noId.status, 400);
  assert.equal((await noId.json()).error, 'missing id');
  const badKind = await fetch(mediaUrl('vid-full', 'document'));
  assert.equal(badKind.status, 400);
  assert.equal((await badKind.json()).error, 'bad kind');
});

test('GET /media audio kind serves audio/mp4 (meta.files.audio or audio.m4a convention) and ignores video fallback', async () => {
  for (const id of ['vid-audio', 'vid-audio-conv']) {
    const { r, buf } = await getBytes(id, {}, 'audio');
    assert.equal(r.status, 200, id);
    assert.equal(r.headers.get('content-type'), 'audio/mp4');
    assert.equal(r.headers.get('accept-ranges'), 'bytes');
    assert.equal(r.headers.get('content-length'), String(FULL.length));
    assert.deepEqual(buf, FULL);
    const ranged = await getBytes(id, { range: 'bytes=2-5' }, 'audio');
    assert.equal(ranged.r.status, 206);
    assert.equal(ranged.r.headers.get('content-type'), 'audio/mp4');
    assert.equal(ranged.r.headers.get('content-range'), 'bytes 2-5/64');
    assert.deepEqual(ranged.buf, FULL.subarray(2, 6));
  }
});

test('GET /media picks meta.files.mp4 before meta.files.video, falls back to video.m4s as video/mp4, and maps extensions to content types', async () => {
  const prio = await getBytes('vid-priority', {}, 'video');
  assert.equal(prio.r.status, 200);
  assert.equal(prio.r.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(prio.buf, Buffer.from('MP4!'));
  const m4s = await getBytes('vid-m4s', {}, 'video');
  assert.equal(m4s.r.status, 200);
  assert.equal(m4s.r.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(m4s.buf, FULL);
  const conv = await getBytes('vid-convention', {}, 'video');
  assert.equal(conv.r.status, 200);
  assert.deepEqual(conv.buf, FULL);
  assert.equal((await getBytes('vid-webm')).r.headers.get('content-type'), 'video/webm');
  assert.equal((await getBytes('vid-mp3', {}, 'audio')).r.headers.get('content-type'), 'audio/mpeg');
  assert.equal((await getBytes('vid-bin')).r.headers.get('content-type'), 'application/octet-stream');
  // Pure mapping unit checks for every documented extension.
  assert.equal(mediaContentType('a.mp4'), 'video/mp4');
  assert.equal(mediaContentType('a.m4s'), 'video/mp4');
  assert.equal(mediaContentType('a.m4a'), 'audio/mp4');
  assert.equal(mediaContentType('a.webm'), 'video/webm');
  assert.equal(mediaContentType('a.mp3'), 'audio/mpeg');
  assert.equal(mediaContentType('a.MP4'), 'video/mp4');
  assert.equal(mediaContentType('a.txt'), 'application/octet-stream');
});

test('parseByteRange and isSafeMediaId unit edges', () => {
  assert.equal(parseByteRange(undefined, 100), null);
  assert.deepEqual(parseByteRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseByteRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange('bytes=-500', 100), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange('bytes=90-500', 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange('bytes=100-', 100), { invalid: true });
  assert.deepEqual(parseByteRange('bytes=5-4', 100), { invalid: true });
  assert.deepEqual(parseByteRange('bytes=-0', 100), { invalid: true });
  assert.deepEqual(parseByteRange('bytes=0-1', 0), { invalid: true });
  assert.equal(isSafeMediaId('yt-dQw4w9WgXcQ'), true);
  assert.equal(isSafeMediaId('BV1JHJD6fEU8-p1'), true);
  assert.equal(isSafeMediaId('web-example-com-ab12cd34'), true);
  assert.equal(isSafeMediaId('../x'), false);
  assert.equal(isSafeMediaId('a/b'), false);
  assert.equal(isSafeMediaId('a\\b'), false);
  assert.equal(isSafeMediaId(''), false);
  assert.equal(isSafeMediaId('has space'), false);
});

test('router registers GET /knowledge-home and only GET /media; POST gets 404', async () => {
  const home = await fetch(`${base}/knowledge-home`);
  assert.equal(home.status, 200);
  const body = await home.json();
  assert.equal(body.ok, true);
  assert.deepEqual(Object.keys(body.value).sort(), ['concepts', 'queue', 'recent', 'reviewHistory', 'stats']);
  assert.equal(body.value.stats.videos, 13);
  assert.equal(body.value.queue.length, 0, 'seeded fixture videos have no cards/quiz');
  assert.equal(body.value.recent.length, 5);
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const r = await fetch(`${base}/media?id=vid-full`, { method });
    assert.equal(r.status, 404, method);
    const h = await fetch(`${base}/knowledge-home`, { method });
    assert.equal(h.status, 404, `${method} /knowledge-home`);
  }
});
