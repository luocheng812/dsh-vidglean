/** Media layer regression tests: DASH->durl fallback, ASR language, yt-dlp height limit, resumable downloads. */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, stat, rm } from 'node:fs/promises';
import { existsSync, truncateSync } from 'node:fs';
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
/* ---------------------------------- bili client: api() / parsing / WBI / subtitles ---------------------------------- */

type FetchStub = (url: string, init: RequestInit) => Promise<Response> | Response;

/** Install a fetch stub for one scope and always restore the real fetch. */
async function withFetchStub<T>(stub: FetchStub, body: () => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => stub(String(input), init ?? {})) as typeof fetch;
  try {
    return await body();
  } finally {
    globalThis.fetch = realFetch;
  }
}

const jsonReply = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const isAbort = (e: unknown): boolean => errorLike(e).name === 'AbortError' && errorLike(e).code === 'ABORTED';
const waitUntil = async (pred: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !pred(); i++) await new Promise((r) => setTimeout(r, 2));
};

const WBI_NAV = {
  code: 0,
  data: {
    wbi_img: {
      img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
      sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
    },
  },
};
const WBI_MIXIN = 'ea1db124af3c7062474693fa704f4ff8';

test('api: non-JSON and non-object bodies are rejected or normalized, and HTTP failures keep the HTTP_<status> code', async () => {
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    if (req.url?.endsWith('/not-json')) {
      res.writeHead(200, { 'content-type': 'text/html', connection: 'close' });
      res.end('<html>oops</html>');
      return;
    }
    if (req.url?.endsWith('/array')) {
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end('[]');
      return;
    }
    res.writeHead(503, { 'content-type': 'text/plain', connection: 'close' });
    res.end('down');
  });
  try {
    const item = { lan: 'zh-CN', lanDoc: '中文', url: `${srv.url}/not-json` };
    await assert.rejects(bili.fetchSubtitleSegments(item, {}), (e) => errorLike(e).code === 'BAD_RESPONSE' && /不是 JSON/.test(errorLike(e).message ?? ''));
    assert.deepEqual(await bili.fetchSubtitleSegments({ ...item, url: `${srv.url}/array` }, {}), { segments: [], meta: { lan: 'zh-CN', lanDoc: '中文' } });
    await assert.rejects(
      bili.fetchSubtitleSegments({ ...item, url: `${srv.url}/down` }, {}),
      (e) => errorLike(e).code === 'HTTP_503' && /HTTP 503/.test(errorLike(e).message ?? '')
    );
    assert.equal(srv.seen.length, 3);
  } finally {
    await srv.close();
  }
});

test('api: transport failures become NETWORK with the underlying cause and stay non-retryable', async () => {
  await withFetchStub(
    () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })),
    async () => {
      await assert.rejects(bili.getView({ bvid: 'BV1testtest1' }, {}), (e) => {
        const err = errorLike(e);
        return err.name === 'BiliError' && err.code === 'NETWORK' && /ECONNREFUSED/.test(err.message ?? '') && err.retryable === false;
      });
    }
  );
  await withFetchStub(
    () => Promise.reject(new TypeError('socket hung up')),
    async () => {
      await assert.rejects(
        bili.fetchSubtitleSegments({ lan: 'en', lanDoc: 'English', url: 'https://example.invalid/x.json' }, {}),
        (e) => errorLike(e).code === 'NETWORK' && /TypeError/.test(errorLike(e).message ?? '')
      );
    }
  );
});

test('api: a stalled response times out as TIMEOUT both before and after headers under mocked timers', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withFetchStub(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
      async () => {
        const p = bili.getView({ bvid: 'BV1testtest1' }, {});
        await new Promise((r) => setImmediate(r));
        mock.timers.tick(20000);
        await assert.rejects(p, (e) => errorLike(e).code === 'TIMEOUT' && /超时/.test(errorLike(e).message ?? ''));
      }
    );
    await withFetchStub(
      (_url, init) =>
        ({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
            }),
        }) as unknown as Response,
      async () => {
        const p = bili.getView({ bvid: 'BV1testtest1' }, {});
        await new Promise((r) => setImmediate(r));
        mock.timers.tick(20000);
        await assert.rejects(p, (e) => errorLike(e).code === 'TIMEOUT' && /超时/.test(errorLike(e).message ?? ''));
      }
    );
  } finally {
    mock.timers.reset();
  }
});

test('api: caller abort before a request, mid-flight, and during body parsing raises AbortError instead of NETWORK/TIMEOUT', async () => {
  let called = 0;
  await withFetchStub(
    () => {
      called += 1;
      return jsonReply({ code: 0, data: {} });
    },
    async () => {
      const ac = new AbortController();
      ac.abort();
      await assert.rejects(bili.getView({ bvid: 'BV1testtest1' }, { signal: ac.signal }), isAbort);
      assert.equal(called, 0, 'an already-aborted signal never reaches fetch');
    }
  );
  await withFetchStub(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      }),
    async () => {
      const ac = new AbortController();
      const p = bili.getView({ bvid: 'BV1testtest1' }, { signal: ac.signal });
      await new Promise((r) => setImmediate(r));
      ac.abort();
      await assert.rejects(p, isAbort);
    }
  );
  await withFetchStub(
    (_url, init) =>
      ({
        ok: true,
        status: 200,
        json: () =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          }),
      }) as unknown as Response,
    async () => {
      const ac = new AbortController();
      const p = bili.getView({ bvid: 'BV1testtest1' }, { signal: ac.signal });
      await new Promise((r) => setImmediate(r));
      ac.abort();
      await assert.rejects(p, isAbort);
    }
  );
});

test('getView requests view with the bvid/aid query and sends a normalized SESSDATA cookie only when given', async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; method: string | undefined }> = [];
  await withFetchStub(
    (url, init) => {
      calls.push({ url, headers: { ...(init.headers as Record<string, string>) }, method: init.method });
      return jsonReply({ code: 0, data: { bvid: 'BV1testtest1', cid: 8 } });
    },
    async () => {
      const view = await bili.getView({ bvid: 'BV1testtest1' }, {});
      assert.equal(view.cid, 8);
      await bili.getView({ bvid: 'BV1testtest1', page: 2 }, { cookie: 'SESSDATA=abc' });
      await bili.getView({ bvid: '', aid: 123 }, { cookie: 'raw-token' });
      await bili.getView({ bvid: 'BV1testtest1' }, { cookie: 'SESSDATA=full; bili_jct=c1' });
    }
  );
  assert.equal(calls.length, 4);
  assert.match(calls[0]!.url, /\/x\/web-interface\/view\?bvid=BV1testtest1$/);
  assert.equal(calls[0]!.headers['cookie'], undefined);
  assert.match(calls[0]!.headers['user-agent'] ?? '', /Chrome/);
  assert.equal(calls[0]!.headers['referer'], 'https://www.bilibili.com/');
  assert.equal(calls[0]!.headers['origin'], 'https://www.bilibili.com');
  assert.equal(calls[0]!.method, 'GET');
  assert.equal(calls[1]!.headers['cookie'], 'SESSDATA=abc');
  assert.match(calls[1]!.url, /bvid=BV1testtest1$/);
  assert.match(calls[2]!.url, /\/x\/web-interface\/view\?aid=123$/);
  assert.equal(calls[2]!.headers['cookie'], 'SESSDATA=raw-token');
  assert.equal(calls[3]!.headers['cookie'], 'SESSDATA=full; bili_jct=c1');
});

test('getView maps API error codes to stable BiliError codes and returns non-object data as {}', async () => {
  const replies: unknown[] = [
    { code: -404 },
    { code: -403 },
    { code: -352 },
    { code: -400, message: '请求错误' },
    { code: -1 },
    { code: 0, data: { bvid: 'BV1testtest1', cid: 9 } },
    { code: 0, data: null },
  ];
  let i = 0;
  await withFetchStub(
    () => jsonReply(replies[i++]),
    async () => {
      const ref = { bvid: 'BV1testtest1' };
      await assert.rejects(bili.getView(ref, {}), (e) => errorLike(e).name === 'BiliError' && errorLike(e).code === 'NOT_FOUND' && errorLike(e).retryable === false);
      await assert.rejects(bili.getView(ref, {}), (e) => errorLike(e).code === 'FORBIDDEN' && /不可见/.test(errorLike(e).message ?? ''));
      await assert.rejects(bili.getView(ref, {}), (e) => errorLike(e).code === 'RISK' && /-352/.test(errorLike(e).message ?? ''));
      await assert.rejects(bili.getView(ref, {}), (e) => errorLike(e).code === 'API_-400' && /请求错误/.test(errorLike(e).message ?? ''));
      await assert.rejects(bili.getView(ref, {}), (e) => errorLike(e).code === 'API_-1' && /未知错误/.test(errorLike(e).message ?? ''));
      assert.deepEqual(await bili.getView(ref, {}), { bvid: 'BV1testtest1', cid: 9 });
      assert.deepEqual(await bili.getView(ref, {}), {});
    }
  );
  assert.equal(i, replies.length);
});

test('extractBvid/extractPage parse BV ids, av ids and page numbers from Bilibili URLs and noisy text', () => {
  assert.equal(bili.extractBvid('https://www.bilibili.com/video/BV1testtest1?p=2'), 'BV1testtest1');
  assert.equal(bili.extractBvid('BV1testtest1'), 'BV1testtest1');
  assert.deepEqual(bili.extractBvid('https://www.bilibili.com/video/av123/'), { aid: 123 });
  assert.deepEqual(bili.extractBvid('AV123'), { aid: 123 });
  assert.equal(bili.extractBvid('xav123'), null, 'av inside a word is not an av id');
  assert.equal(bili.extractBvid('hello'), null);
  assert.equal(bili.extractBvid(null), null);
  assert.equal(bili.extractBvid(undefined), null);
  assert.equal(bili.extractPage('https://www.bilibili.com/video/BV1testtest1?p=3'), 3);
  assert.equal(bili.extractPage('https://www.bilibili.com/video/BV1testtest1?x=1&p=12'), 12);
  assert.equal(bili.extractPage('https://www.bilibili.com/video/BV1testtest1'), 1);
  assert.equal(bili.extractPage('?p=abc'), 1);
  assert.equal(bili.extractPage(null), 1);
});

test('resolveInput keeps direct BV/av pages, follows b23.tv Location headers, and rejects unrecognizable input', async () => {
  await assert.rejects(bili.resolveInput('', {}), (e) => errorLike(e).code === 'BAD_INPUT' && /请提供/.test(errorLike(e).message ?? ''));
  await assert.rejects(bili.resolveInput('   ', {}), (e) => errorLike(e).code === 'BAD_INPUT');
  await assert.rejects(bili.resolveInput('https://example.com/watch?v=1', {}), (e) => errorLike(e).code === 'BAD_INPUT' && /不是可识别/.test(errorLike(e).message ?? ''));
  assert.deepEqual(await bili.resolveInput('https://www.bilibili.com/video/BV1testtest1?p=3', {}), { bvid: 'BV1testtest1', page: 3 });
  assert.deepEqual(await bili.resolveInput('https://www.bilibili.com/video/av123?p=2', {}), { bvid: '', aid: 123, page: 2 });

  let seen: { url: string; redirect: string | undefined; getHeader: boolean } | undefined;
  let location = 'https://m.bilibili.com/video/BV1testtest1?p=4';
  await withFetchStub(
    (url, init) => {
      const headers = init.headers as Record<string, string>;
      seen = { url, redirect: init.redirect, getHeader: /Mozilla/.test(headers['user-agent'] ?? '') && headers['referer'] === 'https://www.bilibili.com/' };
      return new Response(null, { status: 302, headers: location ? { location } : {} });
    },
    async () => {
      assert.deepEqual(await bili.resolveInput('https://b23.tv/abc', {}), { bvid: 'BV1testtest1', page: 4 });
      assert.equal(seen?.url, 'https://b23.tv/abc');
      assert.equal(seen?.redirect, 'manual');
      assert.equal(seen?.getHeader, true);
      location = 'https://m.bilibili.com/video/BV1testtest1';
      // A redirect that drops ?p= falls back to the page in the original short URL.
      assert.deepEqual(await bili.resolveInput('https://b23.tv/abc?p=2', {}), { bvid: 'BV1testtest1', page: 2 });
      location = 'https://www.bilibili.com/';
      await assert.rejects(bili.resolveInput('https://b23.tv/abc', {}), (e) => errorLike(e).code === 'BAD_INPUT' && /短链接/.test(errorLike(e).message ?? ''));
      location = '';
      await assert.rejects(bili.resolveInput('https://bili2233.cn/xyz', {}), (e) => errorLike(e).code === 'BAD_INPUT' && /短链接/.test(errorLike(e).message ?? ''));
    }
  );
});

test('pickPage returns the requested part or the top-level cid, and BAD_PAGE reports the real part count', () => {
  const view = {
    bvid: 'BV1testtest1',
    cid: 11,
    title: 'T',
    duration: 30,
    pages: [
      { page: 1, cid: 11, part: 'P1' },
      { page: 2, cid: 22, part: 'P2' },
    ],
  };
  assert.deepEqual(bili.pickPage(view), { page: 1, cid: 11, part: 'P1' });
  assert.deepEqual(bili.pickPage(view, 2), { page: 2, cid: 22, part: 'P2' });
  assert.throws(
    () => bili.pickPage(view, 3),
    (e) => errorLike(e).code === 'BAD_PAGE' && /第 3 P/.test(errorLike(e).message ?? '') && /共 2 P/.test(errorLike(e).message ?? '')
  );
  const single = { bvid: 'BV1testtest1', cid: 77, title: 'One', duration: 42 };
  assert.deepEqual(bili.pickPage(single), { page: 1, cid: 77, part: 'One', duration: 42 });
  assert.deepEqual(bili.pickPage({ ...single, pages: [] }, 0), { page: 1, cid: 77, part: 'One', duration: 42 }, '0/NaN page numbers default to 1');
  assert.deepEqual(bili.pickPage({}, Number.NaN), { page: 1, cid: 0, part: undefined, duration: undefined });
});

test('wbiMixin derives the documented mixin from nav image URLs and caches it until the 30-minute window expires', async () => {
  const realNow = Date.now;
  let now = realNow() + 24 * 60 * 60_000;
  Date.now = () => now;
  try {
    let navs = 0;
    let seenCookie = '';
    let img = 'a'.repeat(32);
    await withFetchStub(
      (url, init) => {
        assert.match(url, /\/x\/web-interface\/nav$/);
        navs += 1;
        seenCookie = String((init.headers as Record<string, string>)['cookie'] ?? '');
        if (navs === 1) return jsonReply(WBI_NAV);
        return jsonReply({
          code: 0,
          data: { wbi_img: { img_url: `https://i0.hdslb.com/bfs/wbi/${img}.png`, sub_url: 'https://i0.hdslb.com/bfs/wbi/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png' } },
        });
      },
      async () => {
        const first = await bili.wbiMixin('SESSDATA=abc');
        assert.equal(first, WBI_MIXIN);
        assert.equal(seenCookie, 'SESSDATA=abc');
        assert.equal(await bili.wbiMixin(), WBI_MIXIN);
        assert.equal(navs, 1, 'cached for 30 minutes');
        now += 31 * 60_000;
        img = 'a'.repeat(32);
        const second = await bili.wbiMixin();
        assert.equal(navs, 2, 'an expired cache refetches nav');
        assert.notEqual(second, WBI_MIXIN);
        assert.match(second, /^[ab]{32}$/);
      }
    );
  } finally {
    Date.now = realNow;
  }
});

test('wbiMixin rejects unusable nav key material as WBI and does not cache the failure', async () => {
  const realNow = Date.now;
  const now = realNow() + 72 * 60 * 60_000;
  Date.now = () => now;
  try {
    let navs = 0;
    await withFetchStub(
      () => {
        navs += 1;
        if (navs === 1) return jsonReply({ code: 0, data: { wbi_img: { img_url: 'https://i0.hdslb.com/bfs/wbi/short.png', sub_url: 'https://i0.hdslb.com/bfs/wbi/a.png' } } });
        return jsonReply(WBI_NAV);
      },
      async () => {
        await assert.rejects(bili.wbiMixin(), (e) => errorLike(e).code === 'WBI' && /签名密钥/.test(errorLike(e).message ?? ''));
        assert.equal(await bili.wbiMixin(), WBI_MIXIN);
        assert.equal(navs, 2);
      }
    );
  } finally {
    Date.now = realNow;
  }
});

test(`signWbi sorts params, replaces wts, strips !'()* and appends an md5 w_rid over query+mixin`, () => {
  const realNow = Date.now;
  Date.now = () => 1700000000000;
  try {
    assert.equal(
      bili.signWbi({ z: 'a b!*', a: "x!y'z(1)*", cn: '中文', empty: null, undef: undefined, wts: 1 }, WBI_MIXIN),
      'a=xyz1&cn=%E4%B8%AD%E6%96%87&empty=&undef=&wts=1700000000&z=a%20b&w_rid=f5f8f731758c50f35979c0ffcf389a67'
    );
    assert.equal(bili.signWbi({ bvid: 'BV1testtest1', aid: 123, cid: 456 }, WBI_MIXIN), 'aid=123&bvid=BV1testtest1&cid=456&wts=1700000000&w_rid=2fa67ec3e6492d108794ffb991e68a74');
  } finally {
    Date.now = realNow;
  }
});

test('getSubtitleList merges WBI and legacy candidates, drops unusable rows, ranks Chinese first and normalizes protocol-relative URLs', async () => {
  const requested: Array<{ url: string; cookie: string }> = [];
  await withFetchStub(
    (url, init) => {
      requested.push({ url, cookie: String((init.headers as Record<string, string>)['cookie'] ?? '') });
      if (url.includes('/x/web-interface/nav')) return jsonReply(WBI_NAV);
      if (url.includes('/x/player/wbi/v2?')) {
        return jsonReply({
          code: 0,
          data: {
            subtitle: {
              subtitles: [
                { lan: 'en', lan_doc: 'English', subtitle_url: '//i0/en.json' },
                { lan: 'ai-zh', lan_doc: '中文（自动生成）', subtitle_url: '//i0/ai-zh.json' },
                { lan: 'zh-Hant', lan_doc: '中文（繁体）', subtitle_url: 'https://i0/hant.json' },
                { lan: 'zh-CN', lan_doc: '中文（简体）', subtitle_url: '' },
                { lan: 'ja', lan_doc: '日本語' },
                'not-a-record',
                null,
              ],
            },
          },
        });
      }
      if (url.includes('/x/player/v2?')) {
        return jsonReply({
          code: 0,
          data: {
            subtitle: {
              subtitles: [
                { lan: 'zh-CN', lan_doc: '中文（简体）', subtitle_url: '//i0/zh.json' },
                { lan: 'en', lan_doc: 'English', subtitle_url: 'https://i0/en2.json' },
                { lan: 'de', subtitle_url: 'https://i0/de.json' },
              ],
            },
          },
        });
      }
      throw new Error(`unexpected request ${url}`);
    },
    async () => {
      const subs = await bili.getSubtitleList({ bvid: 'BV1testtest1', aid: 123 }, 456, { cookie: 'SESSDATA=abc' });
      // zh-CN (90 + 60 = 150) ranks above ai-zh (100 + 10 = 110); zh-Hant follows at 60.
      assert.deepEqual(
        subs.map((s) => s.lan),
        ['zh-CN', 'ai-zh', 'zh-Hant', 'en', 'en', 'de']
      );
      assert.deepEqual(
        subs.map((s) => s.url),
        ['https://i0/zh.json', 'https://i0/ai-zh.json', 'https://i0/hant.json', 'https://i0/en.json', 'https://i0/en2.json', 'https://i0/de.json']
      );
      assert.equal(subs[5]!.lanDoc, 'de', 'lanDoc falls back to lan');
      assert.equal(subs[0]!.lanDoc, '中文（简体）', 'the exact zh-CN track now outranks the AI-generated one');
      assert.equal(subs[1]!.lanDoc, '中文（自动生成）');
    }
  );
  const playerCalls = requested.filter((r) => r.url.includes('/x/player/'));
  assert.equal(playerCalls.length, 2);
  assert.match(playerCalls[0]!.url, /\/x\/player\/wbi\/v2\?aid=123&bvid=BV1testtest1&cid=456&wts=\d+&w_rid=[0-9a-f]{32}$/);
  assert.match(playerCalls[1]!.url, /\/x\/player\/v2\?bvid=BV1testtest1&aid=123&cid=456$/);
  for (const r of requested) assert.equal(r.cookie, 'SESSDATA=abc');
});

test('getSubtitleList falls back to the legacy endpoint when WBI fails and returns [] when both endpoints fail', async () => {
  let calls: string[] = [];
  await withFetchStub(
    (url) => {
      calls.push(url);
      if (url.includes('/x/web-interface/nav')) return jsonReply(WBI_NAV);
      if (url.includes('/x/player/wbi/v2?')) return new Response('upstream down', { status: 500 });
      if (url.includes('/x/player/v2?'))
        return jsonReply({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', lan_doc: '中文（简体）', subtitle_url: 'https://i0/zh.json' }] } } });
      throw new Error(`unexpected ${url}`);
    },
    async () => {
      assert.deepEqual(await bili.getSubtitleList({ bvid: 'BV1testtest1', aid: 123 }, 456, {}), [{ lan: 'zh-CN', lanDoc: '中文（简体）', url: 'https://i0/zh.json' }]);
    }
  );
  assert.ok(calls.some((u) => u.includes('/x/player/wbi/v2?')));
  assert.ok(calls.some((u) => u.includes('/x/player/v2?')));

  calls = [];
  await withFetchStub(
    (url) => {
      calls.push(url);
      if (url.includes('/x/web-interface/nav')) return jsonReply(WBI_NAV);
      if (url.includes('/x/player/wbi/v2?'))
        return jsonReply({ code: -400, message: 'bad', data: { subtitle: { subtitles: [{ lan: 'zh-CN', subtitle_url: 'https://i0/never.json' }] } } });
      if (url.includes('/x/player/v2?')) return new Response('boom', { status: 502 });
      throw new Error(`unexpected ${url}`);
    },
    async () => {
      assert.deepEqual(await bili.getSubtitleList({ bvid: 'BV1testtest1', aid: 123 }, 456, {}), [], 'non-zero code rows are dropped even when a subtitle list is present');
    }
  );
  assert.equal(calls.filter((u) => u.includes('/x/player/')).length, 2);
});

test('getSubtitleList propagates abort from either endpoint without falling through to the fallback', async () => {
  const pre = new AbortController();
  pre.abort();
  let calls = 0;
  await withFetchStub(
    () => {
      calls += 1;
      return jsonReply({ code: 0, data: {} });
    },
    async () => {
      await assert.rejects(bili.getSubtitleList({ bvid: 'BV1testtest1', aid: 123 }, 456, { signal: pre.signal }), isAbort);
    }
  );
  assert.equal(calls, 0);

  let players = 0;
  await withFetchStub(
    (url, init) => {
      if (url.includes('/x/web-interface/nav')) return jsonReply(WBI_NAV);
      players += 1;
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    },
    async () => {
      const ac = new AbortController();
      const p = bili.getSubtitleList({ bvid: 'BV1testtest1', aid: 123 }, 456, { signal: ac.signal });
      await waitUntil(() => players === 1);
      ac.abort();
      await assert.rejects(p, isAbort);
    }
  );
  assert.equal(players, 1, 'a WBI abort must not try the legacy endpoint');

  players = 0;
  await withFetchStub(
    (url, init) => {
      if (url.includes('/x/web-interface/nav')) return jsonReply(WBI_NAV);
      players += 1;
      if (url.includes('/x/player/wbi/v2?')) return jsonReply({ code: 0, data: { subtitle: { subtitles: [] } } });
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    },
    async () => {
      const ac = new AbortController();
      const p = bili.getSubtitleList({ bvid: 'BV1testtest1', aid: 123 }, 456, { signal: ac.signal });
      await waitUntil(() => players === 2);
      ac.abort();
      await assert.rejects(p, isAbort);
    }
  );
  assert.equal(players, 2, 'a legacy-endpoint abort is rethrown');
});

test('fetchSubtitleSegments accepts from/to/content or start/end/text, strips CR, trims text and drops empty rows', async () => {
  const replies: unknown[] = [
    { body: [{ from: 1.5, to: 3.25, content: ' hello\r\n' }, { start: 4, end: 5, text: '  world  ' }, { from: 6, to: 7, content: '   ' }, { content: 'tail' }, 'junk', null] },
    { body: 'not-an-array' },
    [],
  ];
  let i = 0;
  await withFetchStub(
    () => jsonReply(replies[i++]),
    async () => {
      const item = { lan: 'zh-CN', lanDoc: '中文', url: 'https://i0/sub.json' };
      assert.deepEqual(await bili.fetchSubtitleSegments(item, {}), {
        segments: [
          { start: 1.5, end: 3.25, text: 'hello' },
          { start: 4, end: 5, text: 'world' },
          { start: 0, end: 0, text: 'tail' },
        ],
        meta: { lan: 'zh-CN', lanDoc: '中文' },
      });
      assert.deepEqual(await bili.fetchSubtitleSegments(item, {}), { segments: [], meta: { lan: 'zh-CN', lanDoc: '中文' } });
      assert.deepEqual(await bili.fetchSubtitleSegments(item, {}), { segments: [], meta: { lan: 'zh-CN', lanDoc: '中文' } });
    }
  );
  assert.equal(i, 3);
});

test('getDash prefers the highest-resolution AVC video and the highest-bandwidth audio', async () => {
  const requested: string[] = [];
  await withFetchStub(
    (url) => {
      requested.push(url);
      return jsonReply({
        code: 0,
        data: {
          dash: {
            duration: 321,
            video: [
              { id: 120, codecs: 'hev1.1', baseUrl: 'https://cdn/hevc' },
              { id: 80, codecs: 'avc1.640', baseUrl: 'https://cdn/avc-low', bandwidth: 100, width: 1920, height: 1080, mime_type: 'video/mp4' },
              { id: 64, codecs: 'avc1', baseUrl: 'https://cdn/avc-64', bandwidth: 99 },
              {
                id: 80,
                codecs: 'avc1',
                baseUrl: 'https://cdn/avc-high',
                bandwidth: 500,
                width: 1920,
                height: 1080,
                mime_type: 'video/mp4',
                backup_url: ['https://cdn/avc-high.bak'],
              },
              { id: 80, codecs: 'avc1', baseUrl: '', bandwidth: 999 },
            ],
            audio: [
              { id: 30280, baseUrl: 'https://cdn/a-low', bandwidth: 100, mime_type: 'audio/mp4' },
              { id: 30250, baseUrl: 'https://cdn/a-high', bandwidth: 500, mimeType: 'audio/mp4', backupUrl: ['https://cdn/a-high.bak'] },
              { id: 30249, baseUrl: '', bandwidth: 900 },
            ],
          },
        },
      });
    },
    async () => {
      const d = await bili.getDash({ bvid: 'BV1testtest1', aid: 123, duration: 999 }, 456);
      assert.deepEqual(d.video, { id: 80, width: 1920, height: 1080, codecs: 'avc1', mime: 'video/mp4', url: 'https://cdn/avc-high', backupUrls: ['https://cdn/avc-high.bak'] });
      assert.deepEqual(d.audio, { id: 30250, codecs: '', mime: 'audio/mp4', url: 'https://cdn/a-high', backupUrls: ['https://cdn/a-high.bak'] });
      assert.equal(d.duration, 321);
    }
  );
  assert.match(requested[0]!, /playurl\?bvid=BV1testtest1&aid=123&cid=456&qn=80&fnval=4048&fnver=0&fourk=1$/);
});

test('getDash falls back to non-AVC tracks and reports a missing video track as null', async () => {
  let reply: unknown = {
    code: 0,
    data: {
      dash: {
        duration: 10,
        video: [{ id: 100, codecs: 'hev1', baseUrl: 'https://cdn/hevc', width: 3840, height: 2160, mimeType: 'video/mp4' }],
        audio: [{ id: 1, codecs: 'mp4a', baseUrl: 'https://cdn/a', mimeType: 'audio/mp4' }],
      },
    },
  };
  await withFetchStub(
    () => jsonReply(reply),
    async () => {
      const d = await bili.getDash({ bvid: 'BV1testtest1', aid: 123, duration: 20 }, 456);
      assert.deepEqual(d.video, { id: 100, width: 3840, height: 2160, codecs: 'hev1', mime: 'video/mp4', url: 'https://cdn/hevc', backupUrls: [] });
      assert.deepEqual(d.audio, { id: 1, codecs: 'mp4a', mime: 'audio/mp4', url: 'https://cdn/a', backupUrls: [] });
      assert.equal(d.duration, 10);
      reply = { code: 0, data: { dash: { audio: [{ id: 2, baseUrl: 'https://cdn/a2' }] } } };
      const noVideo = await bili.getDash({ bvid: 'BV1testtest1', aid: 123, duration: 42 }, 456);
      assert.equal(noVideo.video, null);
      assert.equal(noVideo.audio.url, 'https://cdn/a2');
      assert.equal(noVideo.audio.mime, '');
      assert.deepEqual(noVideo.audio.backupUrls, []);
      assert.equal(noVideo.duration, 42);
    }
  );
});

test('planDownload rejects unexpected HTTP statuses with http-<status> and keeps transient statuses retryable', () => {
  assert.deepEqual(bili.planDownload({ status: 404 }), { mode: 'reject', retryable: false, reason: 'http-404' });
  assert.deepEqual(bili.planDownload({ status: 503 }), { mode: 'reject', retryable: true, reason: 'http-503' });
  assert.deepEqual(bili.planDownload({ status: 429, partBytes: 10 }), { mode: 'reject', retryable: true, reason: 'http-429' });
});

test('downloadTo discards a .part when a 416 range cannot satisfy it and reports DOWNLOAD_RANGE', async () => {
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    assert.equal(req.headers.range, 'bytes=64-');
    res.writeHead(416, { 'content-range': 'bytes */100', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('range-416-stale');
    const dest = join(dir, 'audio.m4a');
    await writeFile(`${dest}.part`, Buffer.alloc(64, 7));
    await assert.rejects(bili.downloadTo(srv.url, dest, { retries: 0, retryDelayMs: 0 }), (e) => errorLike(e).code === 'DOWNLOAD_RANGE' && errorLike(e).retryable === true);
    assert.equal(existsSync(`${dest}.part`), false, 'stale .part is removed so a retry starts clean');
    assert.equal(existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test('downloadTo reports an empty 200 body as non-retryable DOWNLOAD_EMPTY and leaves no artifact', async () => {
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(200, { 'content-length': '0', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('empty-200');
    const dest = join(dir, 'audio.m4a');
    await assert.rejects(bili.downloadTo(srv.url, dest, { retries: 2, retryDelayMs: 0 }), (e) => errorLike(e).code === 'DOWNLOAD_EMPTY' && errorLike(e).retryable === false);
    assert.equal(srv.seen.length, 1, 'an empty body is not retried');
    assert.equal(existsSync(dest), false);
    assert.equal(existsSync(`${dest}.part`), false);
  } finally {
    await srv.close();
  }
});

test('downloadTo follows up to five redirects and fails as DOWNLOAD_NETWORK when the chain loops', async () => {
  const srv = await withServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    if (req.url === '/media/hop') {
      res.writeHead(302, { location: '/media/final', 'content-length': '0', connection: 'close' });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-length': '2', connection: 'close' });
    res.end('OK');
  });
  try {
    const dir = await tmpDir('redirect-ok');
    const dest = join(dir, 'audio.m4a');
    const out = await bili.downloadTo(`${srv.url}/hop`, dest, { retries: 0, retryDelayMs: 0 });
    assert.equal(out.bytes, 2);
    assert.equal(await readFile(dest, 'utf8'), 'OK');
  } finally {
    await srv.close();
  }

  let hops = 0;
  const loop = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    hops += 1;
    res.writeHead(302, { location: '/media/loop', 'content-length': '0', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('redirect-loop');
    const dest = join(dir, 'audio.m4a');
    await assert.rejects(bili.downloadTo(loop.url, dest, { retries: 0, retryDelayMs: 0 }), (e) => errorLike(e).code === 'DOWNLOAD_NETWORK' && errorLike(e).retryable === true);
    assert.equal(hops, 6, 'initial request + 5 followed redirects; the 6th redirect is refused');
    assert.equal(existsSync(dest), false);
  } finally {
    await loop.close();
  }
});

test('downloadTo wraps an invalid URL as retryable DOWNLOAD_NETWORK', async () => {
  const dir = await tmpDir('invalid-url');
  const dest = join(dir, 'audio.m4a');
  await assert.rejects(
    bili.downloadTo('not a valid url', dest, { retries: 0, retryDelayMs: 0 }),
    (e) => errorLike(e).code === 'DOWNLOAD_NETWORK' && errorLike(e).retryable === true && /ERR_INVALID_URL/.test(errorLike(e).message ?? '')
  );
  assert.equal(existsSync(dest), false);
});

test('downloadTo abort during retry backoff rejects with AbortError right away and does not retry again', async () => {
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(500, { 'content-length': '0', connection: 'close' });
    res.end();
  });
  try {
    const dir = await tmpDir('backoff-abort');
    const dest = join(dir, 'audio.m4a');
    const ac = new AbortController();
    const p = bili.downloadTo(srv.url, dest, { signal: ac.signal, retries: 2, retryDelayMs: 5000 });
    setTimeout(() => ac.abort(), 100);
    const started = Date.now();
    await assert.rejects(p, isAbort);
    assert.ok(Date.now() - started < 3000, 'backoff was interrupted instead of sleeping the full delay');
    assert.equal(srv.seen.length, 1);
    assert.equal(existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test('downloadTo retries immediately when retryDelayMs is zero', async () => {
  let hits = 0;
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    hits += 1;
    if (hits === 1) {
      res.writeHead(503, { 'content-length': '0', connection: 'close' });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-length': '5', connection: 'close' });
    res.end('hello');
  });
  try {
    const dir = await tmpDir('zero-delay');
    const dest = join(dir, 'audio.m4a');
    const out = await bili.downloadTo(srv.url, dest, { retries: 1, retryDelayMs: 0 });
    assert.equal(hits, 2);
    assert.equal(out.bytes, 5);
    assert.equal(await readFile(dest, 'utf8'), 'hello');
  } finally {
    await srv.close();
  }
});

test('downloadTo rejects a .part that shrank on disk after all bytes were counted and keeps it for inspection', async () => {
  const body = Buffer.from('0123456789');
  const srv = await withServer((_req: http.IncomingMessage, res: http.ServerResponse) => {
    res.writeHead(200, { 'content-length': String(body.length), connection: 'close' });
    res.end(body);
  });
  try {
    const dir = await tmpDir('part-shrink');
    const dest = join(dir, 'audio.m4a');
    await assert.rejects(
      bili.downloadTo(srv.url, dest, {
        retries: 0,
        retryDelayMs: 0,
        onProgress: (p: { got: number; total: number }) => {
          if (p.total > 0 && p.got === p.total) truncateSync(`${dest}.part`, 4);
        },
      }),
      (e) => errorLike(e).code === 'DOWNLOAD_INCOMPLETE' && /实际 4 字节/.test(errorLike(e).message ?? '') && errorLike(e).retryable === true
    );
    assert.equal((await stat(`${dest}.part`)).size, 4);
    assert.equal(existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test('qrPoll falls back to the success URL cookies when Set-Cookie headers are unavailable', async () => {
  let requested = '';
  await withFetchStub(
    (url) => {
      requested = url;
      return {
        ok: true,
        status: 200,
        headers: {
          getSetCookie: () => {
            throw new Error('not exposed');
          },
        },
        json: async () => ({ code: 0, data: { code: 0, message: '', url: 'https://www.bilibili.com/?SESSDATA=s1&bili_jct=c1&DedeUserID=42&other=drop' } }),
      } as unknown as Response;
    },
    async () => {
      const out = await bili.qrPoll('k/1');
      assert.deepEqual(out, { state: 'ok', cookie: 'SESSDATA=s1; bili_jct=c1; DedeUserID=42', userId: '42', cookies: { SESSDATA: 's1', bili_jct: 'c1', DedeUserID: '42' } });
      assert.match(requested, /qrcode_key=k%2F1$/);
    }
  );
});

test('qrGenerate maps passport payload/HTTP errors and qrPoll keeps only whitelisted Set-Cookie names', async () => {
  await withFetchStub(
    (url) => {
      assert.match(url, /passport-login\/web\/qrcode\/generate$/);
      return jsonReply({ code: 0, data: { url: 'https://passport.bilibili.com/h5-app/passport/login/scan?qrcode_key=k1', qrcode_key: 'k1' } });
    },
    async () => {
      assert.deepEqual(await bili.qrGenerate(), { url: 'https://passport.bilibili.com/h5-app/passport/login/scan?qrcode_key=k1', key: 'k1' });
    }
  );
  await withFetchStub(
    () => jsonReply({ code: -101, message: '账号未登录' }),
    async () => {
      await assert.rejects(bili.qrGenerate(), (e) => errorLike(e).code === 'QR_GENERATE' && /账号未登录/.test(errorLike(e).message ?? ''));
    }
  );
  await withFetchStub(
    () => new Response('no', { status: 502 }),
    async () => {
      await assert.rejects(bili.qrGenerate(), (e) => errorLike(e).code === 'QR_HTTP' && /HTTP 502/.test(errorLike(e).message ?? ''));
    }
  );

  await withFetchStub(
    () =>
      new Response(JSON.stringify({ code: 0, data: { code: 0, message: '', url: 'https://www.bilibili.com/' } }), {
        status: 200,
        headers: [
          ['set-cookie', 'SESSDATA=s1; Path=/; HttpOnly'],
          ['set-cookie', 'bili_jct=c1; Path=/'],
          ['set-cookie', 'DedeUserID=42; Path=/'],
          ['set-cookie', 'UNRELATED=nope; Path=/'],
          ['set-cookie', 'malformed'],
        ],
      }),
    async () => {
      assert.deepEqual(await bili.qrPoll('k1'), {
        state: 'ok',
        cookie: 'SESSDATA=s1; bili_jct=c1; DedeUserID=42',
        userId: '42',
        cookies: { SESSDATA: 's1', bili_jct: 'c1', DedeUserID: '42' },
      });
    }
  );
});

test('getLoginInfo returns loggedIn=false without a cookie and maps nav failures to a readable error', async () => {
  let calls = 0;
  await withFetchStub(
    () => {
      calls += 1;
      return jsonReply({ code: 0, data: { isLogin: true, uname: 'tester', mid: 7, face: 'https://i0/face.jpg', level_info: { current_level: 5 } } });
    },
    async () => {
      assert.deepEqual(await bili.getLoginInfo('  '), { loggedIn: false });
      assert.equal(calls, 0);
      assert.deepEqual(await bili.getLoginInfo('SESSDATA=s1'), { loggedIn: true, uname: 'tester', mid: 7, face: 'https://i0/face.jpg', level: 5 });
      assert.equal(calls, 1);
    }
  );
  await withFetchStub(
    () => Promise.reject(new TypeError('fetch failed')),
    async () => {
      const out = await bili.getLoginInfo('SESSDATA=s1');
      assert.equal(out.loggedIn, false);
      assert.match(out.error ?? '', /连不上 B 站/);
    }
  );
});

// keep the module-level temp dir for inspection on failure; nothing needs explicit cleanup here.
test.after(async () => {
  await rm(HOME, { recursive: true, force: true }).catch(() => {});
});
