/** Media layer regression tests: DASH->durl fallback, ASR language, yt-dlp height limit, resumable downloads. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorLike } from '../../src/host/shared/errors.ts';

// Hermetic: every test uses a temp data root; set VIDGLEAN_HOME before importing store-aware modules.
const HOME = await mkdtemp(join(tmpdir(), 'vg-media-'));
process.env['VIDGLEAN_HOME'] = HOME;
const bili = await import('../../src/host/media/bili.ts');
const { pickAsrLang, ensureMedia } = await import('../../src/host/media/ingest-bili.ts');
const store = await import('../../src/host/library/store.ts');

/** Start a local HTTP server on an ephemeral port; handler gets (req, res, url). */
async function withServer(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void) {
  /** @type {http.IncomingMessage[]} */
  const seen: http.IncomingMessage[] = [];
  const server = http.createServer((req, res) => {
    seen.push(req);
    handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const addr = server.address();
  const url = `http://127.0.0.1:${addr && typeof addr === 'object' ? addr.port : 0}/media`;
  return {
    url,
    seen,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve(undefined)));
    },
  };
}

const tmpDir = async (name: string) => {
  const d = join(HOME, 'tmp', `${name}-${Math.random().toString(36).slice(2, 8)}`);
  await mkdir(d, { recursive: true });
  return d;
};

/* ---------------------------------- planDownload ---------------------------------- */

test('planDownload: 200 restarts from zero and uses content-length as expected total', () => {
  assert.deepEqual(bili.planDownload({ status: 200, contentLength: 1000 }), { mode: 'restart', total: 1000 });
  assert.deepEqual(bili.planDownload({ status: 200, partBytes: 300, contentLength: 1000 }), { mode: 'restart', total: 1000 });
  // gzip/br responses: wire length != on-disk length, so do not enforce a total
  assert.deepEqual(bili.planDownload({ status: 200, contentLength: 1000, contentEncoding: 'gzip' }), { mode: 'restart', total: 0 });
});

test('planDownload: 206 appends only when Content-Range starts at the .part size', () => {
  const ok = bili.planDownload({ partBytes: 500, status: 206, contentRange: 'bytes 500-999/1000', contentLength: 500 });
  assert.equal(ok.mode, 'append');
  assert.equal(ok.total, 1000);
  // 206 without an existing .part is not something we asked for: restart
  assert.equal(bili.planDownload({ partBytes: 0, status: 206, contentRange: 'bytes 0-99/100', contentLength: 100 }).mode, 'restart');
  // server started at a different offset than our .part → reject (and caller discards .part)
  const bad = bili.planDownload({ partBytes: 123, status: 206, contentRange: 'bytes 500-999/1000', contentLength: 500 });
  assert.equal(bad.mode, 'reject');
  assert.equal(bad.retryable, true);
  assert.equal(bad.reason, 'range-mismatch');
  // content-length must describe exactly the returned slice
  assert.equal(bili.planDownload({ partBytes: 500, status: 206, contentRange: 'bytes 500-999/1000', contentLength: 400 }).mode, 'reject');
  // total smaller than the declared slice → inconsistent
  assert.equal(bili.planDownload({ partBytes: 0, status: 206, contentRange: 'bytes 500-999/600', contentLength: 500 }).mode, 'reject');
  // missing / malformed Content-Range can never be trusted for append
  assert.equal(bili.planDownload({ partBytes: 500, status: 206, contentRange: '', contentLength: 500 }).mode, 'reject');
});

test('planDownload: 416 means either already-complete or discard-and-redownload', () => {
  const done = bili.planDownload({ partBytes: 1000, status: 416, contentRange: 'bytes */1000' });
  assert.equal(done.mode, 'complete');
  assert.equal(bili.planDownload({ partBytes: 200, status: 416, contentRange: 'bytes */1000' }).mode, 'reject');
  assert.equal(bili.planDownload({ partBytes: 0, status: 416 }).mode, 'reject');
});

test('isRetryableDownloadError: abort is never retryable; transient network errors are', () => {
  assert.equal(bili.isRetryableDownloadError(AbortSignal.abort().reason || { name: 'AbortError' }), false);
  assert.equal(bili.isRetryableDownloadError({ name: 'AbortError' }), false);
  assert.equal(bili.isRetryableDownloadError({ code: 'ABORTED' }), false);
  assert.equal(bili.isRetryableDownloadError({ code: 'ECONNRESET' }), true);
  assert.equal(bili.isRetryableDownloadError({ code: 'ETIMEDOUT' }), true);
  assert.equal(bili.isRetryableDownloadError({ code: 'HTTP_503' }), true);
  assert.equal(bili.isRetryableDownloadError({ code: 'HTTP_404' }), false);
  assert.equal(bili.isRetryableDownloadError({ code: 'ENOSPC' }), false);
  assert.equal(bili.isRetryableDownloadError({ message: 'terminated' }), true);
  assert.equal(bili.isRetryableDownloadError({ message: 'boom' }), false);
});

/* ---------------------------------- downloadTo (local HTTP mock) ---------------------------------- */

test('downloadTo writes via .part and renames only after a complete 200 body', async () => {
  const body = Buffer.from('0123456789abcdef');
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(200, { 'content-length': String(body.length), connection: 'close' });
    res.end(body);
  });
  try {
    const dir = await tmpDir('plain');
    const dest = join(dir, 'audio.m4a');
    const progress: Array<{ got: number; total: number }> = [];
    const r = await bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0, onProgress: (p: { got: number; total: number }) => progress.push(p) });
    assert.equal(r.path, dest);
    assert.equal(r.bytes, body.length);
    assert.equal(r.resumed, false);
    assert.deepEqual(await readFile(dest), body);
    assert.equal(existsSync(`${dest}.part`), false);
    assert.ok(progress.length > 0 && progress.at(-1)!.got === body.length && progress.at(-1)!.total === body.length);
    assert.equal(srv.seen[0]?.headers.range, undefined);
  } finally {
    await srv.close();
  }
});

test('downloadTo resumes a .part with Range after an interrupted transfer, then verifies total size', async () => {
  const body = Buffer.alloc(1000, 7);
  let rangeRequests = 0;
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    const range = req.headers.range;
    if (!range) {
      // chunked body: send 400 bytes, then drop the connection mid-transfer
      res.writeHead(200, { 'transfer-encoding': 'chunked', connection: 'close' });
      res.write(body.subarray(0, 400));
      setTimeout(() => res.socket?.destroy(), 100);
      return;
    }
    rangeRequests += 1;
    assert.equal(range, 'bytes=400-');
    res.writeHead(206, { 'content-range': `bytes 400-${body.length - 1}/${body.length}`, 'content-length': String(body.length - 400), connection: 'close' });
    res.end(body.subarray(400));
  });
  try {
    const dir = await tmpDir('resume');
    const dest = join(dir, 'audio.m4a');
    await assert.rejects(bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 }), (e) =>
      /DOWNLOAD_INTERRUPTED|DOWNLOAD_INCOMPLETE|DOWNLOAD_NETWORK/.test(String(errorLike(e).code))
    );
    assert.equal(existsSync(dest), false, 'dest must not appear on a failed download');
    assert.equal(existsSync(`${dest}.part`), true, '.part is kept for the next attempt');
    assert.equal((await stat(`${dest}.part`)).size, 400);
    const r = await bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 });
    assert.equal(r.bytes, body.length);
    assert.equal(r.resumed, true);
    assert.deepEqual(await readFile(dest), body);
    assert.equal(existsSync(`${dest}.part`), false);
    assert.equal(rangeRequests, 1);
  } finally {
    await srv.close();
  }
});

test('downloadTo restarts when the server ignores Range and answers 200', async () => {
  const body = Buffer.from('abcdefghij');
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    assert.equal(req.headers.range, 'bytes=5-');
    res.writeHead(200, { 'content-length': String(body.length), connection: 'close' });
    res.end(body);
  });
  try {
    const dir = await tmpDir('range-ignored');
    const dest = join(dir, 'audio.m4a');
    await writeFile(`${dest}.part`, Buffer.from('stale'));
    const r = await bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 });
    assert.equal(r.bytes, body.length);
    assert.equal(r.resumed, false);
    assert.deepEqual(await readFile(dest), body, 'stale .part bytes must not be prefixed to a 200 response');
    assert.equal(existsSync(`${dest}.part`), false);
  } finally {
    await srv.close();
  }
});

test('downloadTo rejects a 206 whose Content-Range does not match the .part and discards the .part', async () => {
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(206, { 'content-range': 'bytes 500-999/1000', 'content-length': '500', connection: 'close' });
    res.end(Buffer.alloc(500));
  });
  try {
    const dir = await tmpDir('range-bad');
    const dest = join(dir, 'audio.m4a');
    await writeFile(`${dest}.part`, Buffer.alloc(100));
    await assert.rejects(bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 }), (e) => errorLike(e).code === 'DOWNLOAD_RANGE');
    assert.equal(existsSync(dest), false);
    assert.equal(existsSync(`${dest}.part`), false, 'mismatched partial data must be discarded');
  } finally {
    await srv.close();
  }
});

test('downloadTo rejects a mismatched content-length (content-range slice differs)', async () => {
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(206, { 'content-range': 'bytes 50-99/100', 'content-length': '30', connection: 'close' });
    res.end(Buffer.alloc(30));
  });
  try {
    const dir = await tmpDir('len-bad');
    const dest = join(dir, 'audio.m4a');
    await writeFile(`${dest}.part`, Buffer.alloc(50));
    await assert.rejects(bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 }), (e) => errorLike(e).code === 'DOWNLOAD_RANGE');
    assert.equal(existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test('downloadTo never overwrites an existing complete dest when the download fails', async () => {
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(500, { 'content-length': '5', connection: 'close' });
    res.end('error');
  });
  try {
    const dir = await tmpDir('keep-dest');
    const dest = join(dir, 'audio.m4a');
    await writeFile(dest, 'GOOD-COMPLETE-FILE');
    await assert.rejects(bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 }), (e) => errorLike(e).code === 'DOWNLOAD');
    assert.equal(await readFile(dest, 'utf8'), 'GOOD-COMPLETE-FILE');
    assert.equal(srv.seen.length, 1, 'HTTP 500 is retried only when retries > 0');
  } finally {
    await srv.close();
  }
});

test('downloadTo retries transient failures with backoff (2 retries by default, bounded attempts)', async () => {
  const body = Buffer.from('recovered');
  let hits = 0;
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    hits += 1;
    if (hits === 1) {
      res.writeHead(503, { 'content-length': '0', connection: 'close' });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-length': String(body.length), connection: 'close' });
    res.end(body);
  });
  try {
    const dir = await tmpDir('retry-ok');
    const dest = join(dir, 'audio.m4a');
    const r = await bili.downloadTo(srv.url, dest, { retryDelayMs: 1 });
    assert.equal(r.bytes, body.length);
    assert.equal(hits, 2);
    assert.equal(await readFile(dest, 'utf8'), 'recovered');
  } finally {
    await srv.close();
  }
});

test('downloadTo stops after the configured retry budget and does not retry 404', async () => {
  let hits = 0;
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    hits += 1;
    res.writeHead(503, { 'content-length': '0', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('retry-budget');
    await assert.rejects(bili.downloadTo(srv.url, join(dir, 'a.m4a'), { retries: 2, retryDelayMs: 1 }), (e) => errorLike(e).code === 'DOWNLOAD');
    assert.equal(hits, 3, '1 initial attempt + 2 retries');
  } finally {
    await srv.close();
  }
  let notFoundHits = 0;
  const srv404 = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    notFoundHits += 1;
    res.writeHead(404, { 'content-length': '0', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('retry-404');
    await assert.rejects(bili.downloadTo(srv404.url, join(dir, 'a.m4a'), { retries: 3, retryDelayMs: 1 }), (e) => errorLike(e).code === 'DOWNLOAD');
    assert.equal(notFoundHits, 1);
  } finally {
    await srv404.close();
  }
});

test('downloadTo wraps synchronous connection failures as retryable DOWNLOAD_NETWORK', async () => {
  const dir = await tmpDir('refused');
  const dest = join(dir, 'audio.m4a');
  // port 1 on loopback is closed; fetch rejects without a server
  await assert.rejects(
    bili.downloadTo('http://127.0.0.1:1/none', dest, { retries: 0, retryDelayMs: 0 }),
    (e) => errorLike(e).code === 'DOWNLOAD_NETWORK' && errorLike(e).retryable === true
  );
  assert.equal(existsSync(dest), false);
});

test('downloadTo abort keeps .part and does not retry', async () => {
  let hits = 0;
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    hits += 1;
    res.writeHead(200, { 'content-length': '100000', connection: 'close' });
    res.write(Buffer.alloc(2000, 1));
    // never end: wait for the client to abort
  });
  try {
    const dir = await tmpDir('abort');
    const dest = join(dir, 'audio.m4a');
    const ac = new AbortController();
    const p = bili.downloadTo(srv.url, dest, { signal: ac.signal, retries: 2, retryDelayMs: 5 });
    setTimeout(() => ac.abort(), 150);
    await assert.rejects(p, (e) => errorLike(e).name === 'AbortError' || errorLike(e).code === 'ABORTED');
    assert.equal(hits, 1, 'abort must not be retried');
    assert.equal(existsSync(dest), false);
    assert.equal(existsSync(`${dest}.part`), true, 'partial bytes are kept for a later resume');
  } finally {
    await srv.close();
  }
});

test('downloadTo rejects a truncated Content-Length body as DOWNLOAD_INCOMPLETE and keeps .part for resume', async () => {
  const body = Buffer.alloc(50, 3);
  let rangeRequests = 0;
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    if (!req.headers.range) {
      // declare 100 but only deliver 50, then drop the connection (truncated body)
      res.writeHead(200, { 'content-length': '100', connection: 'close' });
      res.write(body.subarray(0, 50));
      setTimeout(() => res.socket?.destroy(), 50);
      return;
    }
    rangeRequests += 1;
    assert.equal(req.headers.range, 'bytes=50-');
    res.writeHead(206, { 'content-range': 'bytes 50-99/100', 'content-length': '50', connection: 'close' });
    res.end(body);
  });
  try {
    const dir = await tmpDir('incomplete');
    const dest = join(dir, 'audio.m4a');
    await assert.rejects(
      bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 }),
      (e) => errorLike(e).code === 'DOWNLOAD_INCOMPLETE' || errorLike(e).code === 'DOWNLOAD_INTERRUPTED' || errorLike(e).code === 'DOWNLOAD_NETWORK'
    );
    assert.equal(existsSync(dest), false);
    assert.equal((await stat(`${dest}.part`)).size, 50, 'the 50 received bytes survive the truncation');
    const r = await bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 });
    assert.equal(r.bytes, 100);
    assert.equal(r.resumed, true);
    assert.equal(rangeRequests, 1);
    assert.deepEqual(await readFile(dest), Buffer.concat([body, body]));
  } finally {
    await srv.close();
  }
});

test('downloadTo treats 416 with matching .part size as already-complete', async () => {
  const body = Buffer.alloc(64, 9);
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    assert.equal(req.headers.range, 'bytes=64-');
    res.writeHead(416, { 'content-range': 'bytes */64', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('complete-416');
    const dest = join(dir, 'audio.m4a');
    await writeFile(`${dest}.part`, body);
    const r = await bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 });
    assert.equal(r.bytes, 64);
    assert.deepEqual(await readFile(dest), body);
    assert.equal(existsSync(`${dest}.part`), false);
  } finally {
    await srv.close();
  }
});

/* ---------------------------------- DASH / durl selection ---------------------------------- */

test('pickDurl prefers url, exposes backups minus the chosen one, and carries size/duration', () => {
  const out = bili.pickDurl(
    { durl: [{ url: 'https://a/1.flv', backup_url: ['https://b/1.flv', 'https://c/1.flv'], size: 12345, length: 6789 }], quality: 32, format: 'flv', timelength: 90500 },
    { duration: 90 }
  );
  assert.equal(out.url, 'https://a/1.flv');
  assert.deepEqual(out.backupUrls, ['https://b/1.flv', 'https://c/1.flv']);
  assert.equal(out.size, 12345);
  assert.equal(out.length, 6789);
  assert.equal(out.quality, 32);
  assert.equal(out.format, 'flv');
  assert.equal(out.duration, 91);
  assert.deepEqual(
    out.parts,
    [{ url: 'https://a/1.flv', backupUrls: ['https://b/1.flv', 'https://c/1.flv'], size: 12345, length: 6789 }],
    'single durl is exposed as a 1-element parts list'
  );
});

test('pickDurl falls back to backup_url when url is empty; no durl → NO_DURL', () => {
  const out = bili.pickDurl({ durl: [{ url: '', backup_url: ['https://b/1.mp4', 'https://c/1.mp4'], size: 7 }] });
  assert.equal(out.url, 'https://b/1.mp4');
  assert.deepEqual(out.backupUrls, ['https://c/1.mp4']);
  assert.equal(out.duration, 0);
  assert.deepEqual(out.parts, [{ url: 'https://b/1.mp4', backupUrls: ['https://c/1.mp4'], size: 7, length: 0 }]);
  assert.throws(
    () => bili.pickDurl({}),
    (e) => errorLike(e).code === 'NO_DURL'
  );
  assert.throws(
    () => bili.pickDurl({ durl: [] }),
    (e) => errorLike(e).code === 'NO_DURL'
  );
  assert.throws(
    () => bili.pickDurl({ durl: [{ url: '', backup_url: [] }] }),
    (e) => errorLike(e).code === 'NO_DURL'
  );
});

test('pickDurl returns every durl segment in order with per-part backupUrls, and aggregates size/length', () => {
  const out = bili.pickDurl(
    {
      durl: [
        { url: 'https://a/p0.mp4', backup_url: ['https://b/p0.mp4', 'https://a/p0.mp4', '', 42], size: 100, length: 5000 },
        { url: '', backup_url: ['https://b/p1.mp4', 'https://c/p1.mp4'], size: 200, length: 6000 },
        { url: 'https://a/p2.mp4', backup_url: [], size: 300, length: 7000 },
      ],
      quality: 80,
      format: 'mp4',
      timelength: 182000,
    },
    { duration: 170 }
  );
  assert.equal(out.parts.length, 3);
  assert.deepEqual(
    out.parts.map((p) => p.url),
    ['https://a/p0.mp4', 'https://b/p1.mp4', 'https://a/p2.mp4']
  );
  // 第一段：主 url 优先，备用里与主 url 相同的地址被去掉；空/非字符串 backup_url 项被忽略
  assert.deepEqual(out.parts[0], { url: 'https://a/p0.mp4', backupUrls: ['https://b/p0.mp4'], size: 100, length: 5000 });
  // 第二段：url 为空时用 backup_url[0]，其余备用留给调用方逐个尝试
  assert.deepEqual(out.parts[1], { url: 'https://b/p1.mp4', backupUrls: ['https://c/p1.mp4'], size: 200, length: 6000 });
  assert.deepEqual(out.parts[2], { url: 'https://a/p2.mp4', backupUrls: [], size: 300, length: 7000 });
  // 顶层字段保持单段时代语义（第一段）兼容旧调用方；size/length 是全部段之和
  assert.equal(out.url, 'https://a/p0.mp4');
  assert.deepEqual(out.backupUrls, ['https://b/p0.mp4']);
  assert.equal(out.size, 600);
  assert.equal(out.length, 18000);
  assert.equal(out.quality, 80);
  assert.equal(out.format, 'mp4');
  assert.equal(out.duration, 182);
});

test('pickDurl rejects a durl list with a missing segment instead of silently dropping it', () => {
  assert.throws(
    () => bili.pickDurl({ durl: [{ url: 'https://a/0.mp4' }, { url: '', backup_url: [] }, { url: 'https://a/2.mp4' }] }),
    (e) => errorLike(e).code === 'NO_DURL' && /第 2\/3 段/.test(errorLike(e).message ?? '')
  );
  // 单段无地址保持原有的 NO_DURL 文案
  assert.throws(
    () => bili.pickDurl({ durl: [{ url: '' }] }),
    (e) => errorLike(e).code === 'NO_DURL' && /没有可用的单文件播放流/.test(errorLike(e).message ?? '')
  );
});

test('getDurl maps every durl segment from the playurl response', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          durl: [
            { url: 'https://cdn/p0.mp4', backup_url: ['https://cdn/p0.bak'], size: 10, length: 1000 },
            { url: 'https://cdn/p1.mp4', backup_url: [], size: 20, length: 2000 },
          ],
          quality: 32,
          format: 'mp4',
          timelength: 3000,
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as unknown as typeof fetch;
  try {
    const d = await bili.getDurl({ bvid: 'BV1testtest1', aid: 123 }, 456, {});
    assert.equal(d.parts.length, 2);
    assert.deepEqual(
      d.parts.map((p) => [p.url, p.size, p.length]),
      [
        ['https://cdn/p0.mp4', 10, 1000],
        ['https://cdn/p1.mp4', 20, 2000],
      ]
    );
    assert.equal(d.url, 'https://cdn/p0.mp4');
    assert.equal(d.size, 30);
    assert.equal(d.length, 3000);
    assert.equal(d.duration, 3);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('getDurl requests playurl with fnval=1 and maps the response', async () => {
  const realFetch = globalThis.fetch;
  let requested = '';
  globalThis.fetch = (async (url: string | URL | Request) => {
    requested = String(url);
    return new Response(
      JSON.stringify({ code: 0, data: { durl: [{ url: 'https://cdn.example/v.mp4', backup_url: [], size: 42 }], quality: 16, format: 'mp4', timelength: 30000 } }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as unknown as typeof fetch;
  try {
    const d = await bili.getDurl({ bvid: 'BV1testtest1', aid: 123 }, 456, { qn: 32 });
    assert.match(requested, /playurl\?/);
    assert.match(requested, /bvid=BV1testtest1/);
    assert.match(requested, /aid=123/);
    assert.match(requested, /cid=456/);
    assert.match(requested, /fnval=1(&|$)/);
    assert.match(requested, /qn=32/);
    assert.equal(d.url, 'https://cdn.example/v.mp4');
    assert.equal(d.size, 42);
    assert.equal(d.duration, 30);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('getDurl maps API error codes to PLAYURL', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ code: -404, message: 'nope' }), { status: 200 })) as unknown as typeof fetch;
  try {
    await assert.rejects(bili.getDurl({ bvid: 'BV1testtest1', aid: 1 }, 2), (e) => errorLike(e).code === 'PLAYURL');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('getDash throws PLAYURL when data.dash is missing and NO_AUDIO when it has no audio track', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 })) as unknown as typeof fetch;
    await assert.rejects(bili.getDash({ bvid: 'BV1testtest1', aid: 1 }, 2), (e) => errorLike(e).code === 'PLAYURL');
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ code: 0, data: { dash: { video: [{ id: 80, baseUrl: 'https://v', codecs: 'avc1' }], audio: [] } } }), {
        status: 200,
      })) as unknown as typeof fetch;
    await assert.rejects(bili.getDash({ bvid: 'BV1testtest1', aid: 1 }, 2), (e) => errorLike(e).code === 'NO_AUDIO');
  } finally {
    globalThis.fetch = realFetch;
  }
});

/* ---------------------------------- pickAsrLang ---------------------------------- */

test('pickAsrLang: zh without Chinese captions → auto; with zh captions → zh; other langs unchanged', () => {
  assert.equal(pickAsrLang('zh', []), 'auto');
  assert.equal(pickAsrLang('zh'), 'auto');
  assert.equal(pickAsrLang('zh', [{ lan: 'en' }, { lan: 'ai-en' }]), 'auto');
  assert.equal(pickAsrLang('zh', [{ lan: 'zh-CN' }]), 'zh');
  assert.equal(pickAsrLang('zh', [{ lan: 'ai-zh' }]), 'zh');
  assert.equal(pickAsrLang('zh', [{ lan: 'ai-en' }]), 'auto');
  assert.equal(pickAsrLang('zh', [{ lan: 'en' }, { lan: 'zh-Hant' }]), 'zh');
  assert.equal(pickAsrLang('en', [{ lan: 'en' }]), 'en');
  assert.equal(pickAsrLang('en', []), 'en');
  assert.equal(pickAsrLang('auto', []), 'auto');
  assert.equal(pickAsrLang('ja', [{ lan: 'zh-CN' }]), 'ja');
  assert.equal(pickAsrLang('zh', ['en', 'ai-en']), 'auto');
});

/* ---------------------------------- ensureMedia fallback (injected api stub) ---------------------------------- */

test('ensureMedia falls back to durl when getDash fails and reuses the single file as audio+mp4', async () => {
  const id = 'bv-fallback-1';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const calls = { dash: 0, durl: 0, downloads: [] as string[], mux: 0 };
  const api = {
    async getDash() {
      calls.dash += 1;
      const e = new bili.BiliError('PLAYURL', '拿不到播放流（-404 ）');
      throw e;
    },
    async getDurl() {
      calls.durl += 1;
      return { url: 'https://cdn/single.mp4', backupUrls: ['https://cdn/backup.mp4'], size: 6, duration: 12 };
    },
    async downloadTo(url: string, dest: string) {
      calls.downloads.push(url);
      await writeFile(dest, 'SINGLE');
      return { path: dest, bytes: 6 };
    },
    partPath: bili.partPath,
  };
  const logs: string[] = [];
  const out = await ensureMedia(
    { bvid: 'BV1fallback1', aid: 1 },
    2,
    id,
    { keepMedia: true, log: (m: string) => logs.push(m) },
    { api, mux: async () => ((calls.mux += 1), { ok: true }) }
  );
  assert.equal(calls.dash, 1);
  assert.equal(calls.durl, 1);
  assert.deepEqual(calls.downloads, ['https://cdn/single.mp4']);
  assert.equal(calls.mux, 0, 'durl single file already contains audio+video, no mux needed');
  assert.equal(out.audioPath, join(dir, 'audio.m4a'));
  assert.equal(out.mp4Path, join(dir, 'video.mp4'));
  assert.equal(out.videoPath, join(dir, 'video.mp4'));
  assert.equal(await readFile(out.audioPath, 'utf8'), 'SINGLE');
  assert.equal(await readFile(out.mp4Path, 'utf8'), 'SINGLE');
  assert.ok(logs.some((m) => /durl/.test(m)));
});

test('ensureMedia keeps the normal DASH+mux path when getDash succeeds', async () => {
  const id = 'bv-dash-ok';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const calls = { durl: 0, downloads: [] as string[], mux: 0 };
  const api = {
    async getDash() {
      return {
        audio: { url: 'https://cdn/a.m4s', backupUrls: [] },
        video: { url: 'https://cdn/v.m4s', backupUrls: [], width: 640, height: 360, codecs: 'avc1' },
        duration: 10,
      };
    },
    async getDurl() {
      calls.durl += 1;
      throw new Error('should not be called');
    },
    async downloadTo(url: string, dest: string) {
      calls.downloads.push(url);
      await writeFile(dest, url.includes('/a.') ? 'AUDIO' : 'VIDEO');
      return { path: dest, bytes: 5 };
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia(
    { bvid: 'BV1dashok', aid: 1 },
    2,
    id,
    { keepMedia: true, log: () => {} },
    {
      api,
      mux: async (_a: string, _v: string, dest: string) => {
        calls.mux += 1;
        await writeFile(dest, 'MUXED');
        return { ok: true };
      },
    }
  );
  assert.equal(calls.durl, 0);
  assert.deepEqual(calls.downloads, ['https://cdn/a.m4s', 'https://cdn/v.m4s']);
  assert.equal(calls.mux, 1);
  assert.equal(await readFile(out.mp4Path!, 'utf8'), 'MUXED');
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'AUDIO');
  assert.equal(await readFile(out.videoPath!, 'utf8'), 'VIDEO');
});

test('ensureMedia uses a backup URL when the primary audio URL fails (DASH path)', async () => {
  const id = 'bv-backup-url';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const downloads: string[] = [];
  const api = {
    async getDash() {
      return { audio: { url: 'https://cdn/a-primary', backupUrls: ['https://cdn/a-backup'] }, video: null, duration: 1 };
    },
    async getDurl() {
      throw new Error('should not be called');
    },
    async downloadTo(url: string, dest: string) {
      downloads.push(url);
      if (url.includes('primary')) throw new Error('primary failed');
      await writeFile(dest, 'FROM-BACKUP');
      return { path: dest, bytes: 11 };
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia({ bvid: 'BV1backup', aid: 1 }, 2, id, { keepMedia: false, log: () => {} }, { api });
  assert.deepEqual(downloads, ['https://cdn/a-primary', 'https://cdn/a-backup']);
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'FROM-BACKUP');
  assert.equal(out.mp4Path, null);
});

test('ensureMedia falls back to durl when the DASH audio download fails, and prefers the original error if durl also fails', async () => {
  const id = 'bv-audio-fail';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const calls: string[] = [];
  const api = {
    async getDash() {
      calls.push('dash');
      return { audio: { url: 'https://cdn/a', backupUrls: [] }, video: null, duration: 1 };
    },
    async downloadTo(url: string, dest: string) {
      calls.push(`download:${url}`);
      if (url === 'https://cdn/a') throw new bili.BiliError('DOWNLOAD', '下载失败 HTTP 403');
      await writeFile(dest, 'DURL');
      return { path: dest, bytes: 4 };
    },
    async getDurl() {
      calls.push('durl');
      return { url: 'https://cdn/durl', backupUrls: [] };
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia({ bvid: 'BV1audiofail', aid: 1 }, 2, id, { keepMedia: false, log: () => {} }, { api });
  assert.deepEqual(calls, ['dash', 'download:https://cdn/a', 'durl', 'download:https://cdn/durl']);
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'DURL');

  const id2 = 'bv-both-fail';
  await mkdir(store.videoDir(id2), { recursive: true });
  const api2 = {
    async getDash() {
      throw new bili.BiliError('NO_AUDIO', '这个视频没有可用音轨');
    },
    async getDurl() {
      throw new bili.BiliError('NO_DURL', '没有 durl');
    },
    async downloadTo() {
      throw new Error('nope');
    },
    partPath: bili.partPath,
  };
  await assert.rejects(ensureMedia({ bvid: 'BV1bothfail', aid: 1 }, 2, id2, { keepMedia: false, log: () => {} }, { api: api2 }), (e) => errorLike(e).code === 'NO_AUDIO');
});

test('ensureMedia serves complete cache without network and rejects a pre-aborted signal', async () => {
  const id = 'bv-cache';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'audio.m4a'), 'cached-audio');
  await writeFile(join(dir, 'video.mp4'), 'cached-mp4');
  const api = {
    async getDash() {
      throw new Error('must not fetch streams when cache is complete');
    },
    async getDurl() {
      throw new Error('unexpected');
    },
    async downloadTo() {
      throw new Error('unexpected');
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia({ bvid: 'BV1cache', aid: 1 }, 2, id, { keepMedia: true, log: () => {} }, { api });
  assert.equal(out.audioPath, join(dir, 'audio.m4a'));
  assert.equal(out.mp4Path, join(dir, 'video.mp4'));
  await assert.rejects(
    ensureMedia({ bvid: 'BV1cache', aid: 1 }, 2, id, { keepMedia: true, log: () => {}, signal: AbortSignal.abort() }, { api }),
    (e) => errorLike(e).name === 'AbortError'
  );
});

test('ensureMedia does not fall back to durl when only the video track fails after audio is saved', async () => {
  const id = 'bv-video-fail';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  let durlCalls = 0;
  const api = {
    async getDash() {
      return { audio: { url: 'https://cdn/a', backupUrls: [] }, video: { url: 'https://cdn/v', backupUrls: [], width: 640, height: 360, codecs: 'avc1' }, duration: 1 };
    },
    async getDurl() {
      durlCalls += 1;
      throw new Error('unexpected');
    },
    async downloadTo(url: string, dest: string) {
      if (url === 'https://cdn/v') throw new bili.BiliError('DOWNLOAD', 'video 403');
      await writeFile(dest, 'AUDIO-OK');
      return { path: dest, bytes: 8 };
    },
    partPath: bili.partPath,
  };
  await assert.rejects(ensureMedia({ bvid: 'BV1videofail', aid: 1 }, 2, id, { keepMedia: true, log: () => {} }, { api }), (e) => errorLike(e).code === 'DOWNLOAD');
  assert.equal(durlCalls, 0, 'existing audio must not be replaced by a durl fallback');
  assert.equal(await readFile(join(dir, 'audio.m4a'), 'utf8'), 'AUDIO-OK');
});

test('ensureMedia removes a stale DASH .part before downloading the durl fallback', async () => {
  const id = 'bv-stale-part';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'audio.m4a.part'), 'DASH-BYTES');
  const api = {
    async getDash() {
      throw new bili.BiliError('PLAYURL', 'no dash');
    },
    async getDurl() {
      return { url: 'https://cdn/durl', backupUrls: [] };
    },
    async downloadTo(_url: string, dest: string) {
      assert.equal(existsSync(`${dest}.part`), false, 'DASH .part must be discarded before durl download');
      await writeFile(dest, 'DURL-OK');
      return { path: dest, bytes: 7 };
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia({ bvid: 'BV1stalepart', aid: 1 }, 2, id, { keepMedia: false, log: () => {} }, { api });
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'DURL-OK');
});

test('ensureMedia reuses a durl single-file artifact from the ASR pass instead of re-downloading DASH', async () => {
  const id = 'bv-durl-reuse';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  // ASR pass: durl fallback saved the combined file to audio.m4a and left the marker
  const api1 = {
    async getDash() {
      throw new bili.BiliError('PLAYURL', 'no dash');
    },
    async getDurl() {
      return { url: 'https://cdn/single', backupUrls: [] };
    },
    async downloadTo(_url: string, dest: string) {
      await writeFile(dest, 'COMBINED');
      return { path: dest, bytes: 8 };
    },
    partPath: bili.partPath,
  };
  const first = await ensureMedia({ bvid: 'BV1reuse', aid: 1 }, 2, id, { keepMedia: false, log: () => {} }, { api: api1 });
  assert.equal(await readFile(first.audioPath!, 'utf8'), 'COMBINED');
  assert.equal(existsSync(join(dir, '.durl-single')), true);
  // keepMedia pass: must not call the network again, just materialize video.mp4
  let networkCalls = 0;
  const api2 = {
    async getDash() {
      networkCalls += 1;
      throw new Error('unexpected dash');
    },
    async getDurl() {
      networkCalls += 1;
      throw new Error('unexpected durl');
    },
    async downloadTo() {
      networkCalls += 1;
      throw new Error('unexpected download');
    },
    partPath: bili.partPath,
  };
  const second = await ensureMedia({ bvid: 'BV1reuse', aid: 1 }, 2, id, { keepMedia: true, log: () => {} }, { api: api2 });
  assert.equal(networkCalls, 0);
  assert.equal(second.audioPath, join(dir, 'audio.m4a'));
  assert.equal(second.mp4Path, join(dir, 'video.mp4'));
  assert.equal(await readFile(second.mp4Path, 'utf8'), 'COMBINED');
});

test('ensureMedia with existing DASH audio and keepMedia downloads the durl single file as video.mp4 without touching audio.m4a', async () => {
  const id = 'bv-existing-audio';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'audio.m4a'), 'DASH-AUDIO');
  const downloads: string[] = [];
  const api = {
    async getDash() {
      throw new bili.BiliError('PLAYURL', 'dash missing');
    },
    async getDurl() {
      return { url: 'https://cdn/single.mp4', backupUrls: [] };
    },
    async downloadTo(url: string, dest: string) {
      downloads.push(url);
      await writeFile(dest, 'SINGLE-WITH-VIDEO');
      return { path: dest, bytes: 18 };
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia({ bvid: 'BV1existingaudio', aid: 1 }, 2, id, { keepMedia: true, log: () => {} }, { api });
  assert.deepEqual(downloads, ['https://cdn/single.mp4']);
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'DASH-AUDIO', 'existing DASH audio must be preserved for ASR/subtitles timestamps');
  assert.equal(await readFile(out.mp4Path!, 'utf8'), 'SINGLE-WITH-VIDEO');
  assert.equal(out.videoPath, out.mp4Path);
  assert.equal(existsSync(join(dir, '.durl-single')), false);
});
// keep the module-level temp dir for inspection on failure; nothing needs explicit cleanup here.
test.after(async () => {
  await rm(HOME, { recursive: true, force: true }).catch(() => {});
});
