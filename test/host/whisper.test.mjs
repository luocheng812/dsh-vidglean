import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-whisper-'));
process.env.VIDGLEAN_HOME = HOME;
const wavDirs = [];
after(async () => {
  await rm(HOME, { recursive: true, force: true });
  for (const d of wavDirs) await rm(d, { recursive: true, force: true });
});
const w = await import('../../src/host/media/whisper.js');

test('whisper model manifest pins every model size with sizes and sha256', () => {
  assert.deepEqual(Object.keys(w.WHISPER_MODELS).sort(), ['base', 'large-v3', 'medium', 'small', 'tiny']);
  for (const [name, m] of Object.entries(w.WHISPER_MODELS)) {
    for (const part of [m.encoder, m.decoder, m.tokens]) {
      assert.ok(part.size > 0, `${name} size`);
      assert.match(part.sha256, /^[0-9a-f]{64}$/, `${name} sha256`);
      assert.ok(part.name.endsWith('.onnx') || part.name.endsWith('.txt'));
    }
  }
  assert.equal(w.WHISPER_MODELS.small.encoder.size, 112442483);
  assert.equal(w.WHISPER_MODELS.small.decoder.size, 262226114);
});

test('whisperModelReady is false before the ONNX files exist and true once present', async () => {
  assert.equal(w.whisperModelReady('small'), false);
  const dir = w.whisperModelDir('small');
  await import('node:fs/promises').then((m) => m.mkdir(dir, { recursive: true }));
  for (const p of [w.whisperModelDir('small'), w.whisperVadDir()]) await import('node:fs/promises').then((m) => m.mkdir(p, { recursive: true }));
  const m = w.WHISPER_MODELS.small;
  for (const part of [m.encoder, m.decoder, m.tokens]) await writeFile(join(dir, part.name), 'x');
  await writeFile(join(w.whisperVadDir(), 'silero_vad.onnx'), 'x');
  assert.equal(w.whisperModelReady('small'), true);
  assert.equal(w.whisperModelReady('base'), false);
});

test('readWav16k rejects non-WAV and non-16k-mono input clearly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vg-wav-'));
  wavDirs.push(dir);
  const bad = join(dir, 'bad.wav');
  await writeFile(bad, 'not a wav');
  assert.throws(() => w.readWav16k(bad), /不是 WAV/);
  // Minimal 8-bit mono header should be rejected with the audio-format message.
  const buf = Buffer.alloc(44);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(8000, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(0, 40);
  const badFmt = join(dir, 'fmt.wav');
  await writeFile(badFmt, buf);
  assert.throws(() => w.readWav16k(badFmt), /16 kHz 单声道 16-bit PCM/);
  // A valid 16k mono s16le WAV with two zero samples parses to a Float32Array.
  const ok = Buffer.alloc(44 + 4);
  buf.copy(ok);
  ok.writeUInt32LE(16000, 24);
  ok.writeUInt32LE(32000, 28);
  ok.writeUInt16LE(2, 32);
  ok.writeUInt16LE(16, 34);
  ok.writeUInt32LE(4, 40);
  ok.writeInt16LE(16384, 44);
  ok.writeInt16LE(-16384, 46);
  const good = join(dir, 'ok.wav');
  await writeFile(good, ok);
  const got = w.readWav16k(good);
  assert.equal(got.sampleRate, 16000);
  assert.equal(got.samples.length, 2);
  assert.equal(got.samples[0], 0.5);
  assert.equal(got.samples[1], -0.5);
});

/* ---------- downloadModelFile: local HTTP server tests (Range, retries, abort, shared inflight) ---------- */

const CHUNK = 4 * 1024 * 1024;
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const DL_DIR = join(HOME, 'downloads');

function makeData(size, seed = 0) {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
}

async function withServer(handler, fn) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen({ port: 0, host: '127.0.0.1' }, () => resolve(undefined)));
  const addr = server.address();
  const port = addr && typeof addr === 'object' ? addr.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}/model.bin`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  }
}

/** True when a rejection is the cooperative AbortError from shared/abort.js. */
function isAbort(e) {
  const x = /** @type {any} */ (e);
  return x?.name === 'AbortError';
}

/**
 * Standard Range responder: 206 for bytes=a-b, 200 with the whole body otherwise.
 * @param {Buffer} data
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ short?: number, status?: number }} [opts]
 */
function sendBuffer(data, req, res, { short = 0, status } = {}) {
  const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (!m) {
    res.writeHead(status ?? 200, { 'content-type': 'application/octet-stream' });
    res.end(data);
    return;
  }
  const start = Number(m[1]);
  const end = Math.min(Number(m[2]), data.length - 1);
  const slice = data.subarray(start, end + 1 - short);
  res.writeHead(status ?? 206, {
    'content-type': 'application/octet-stream',
    'content-range': `bytes ${start}-${end}/${data.length}`,
    'content-length': String(slice.length),
  });
  res.end(slice);
}

async function waitFor(fn, timeoutMs = 3000) {
  const until = Date.now() + timeoutMs;
  while (!fn()) {
    if (Date.now() > until) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

test('downloadModelFile: single-chunk Range download verifies sha256 and creates parent dirs', async () => {
  const data = makeData(4000, 1);
  const meta = { size: data.length, sha256: sha256(data), label: 'm.onnx' };
  const dest = join(DL_DIR, 'nested', 'single', 'm.onnx');
  const logs = [];
  let hits = 0;
  let seenRange = '';
  await withServer(
    (req, res) => {
      hits++;
      seenRange = req.headers.range || '';
      sendBuffer(data, req, res);
    },
    async (url) => {
      assert.equal(await w.downloadModelFile(url, dest, meta, { log: (m) => logs.push(m) }), dest);
    }
  );
  assert.equal(hits, 1);
  assert.equal(seenRange, `bytes=0-${data.length - 1}`);
  assert.deepEqual(await readFile(dest), data);
  assert.equal(existsSync(`${dest}.part`), false, 'part file is renamed away');
  assert.ok(
    logs.some((l) => l.includes('m.onnx')),
    'download logs the label'
  );
  assert.ok(logs.some((l) => l.includes('1/1 块')));
});

test('downloadModelFile: accepts a plain 200 for a single full-body chunk when the server ignores Range', async () => {
  const data = makeData(3000, 2);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'plain200', 'm.onnx');
  await withServer(
    (req, res) => {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(data);
    },
    async (url) => {
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
    }
  );
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: multi-chunk (>4 MiB) downloads issue parallel Range requests and reassemble byte-exact', async () => {
  const data = makeData(CHUNK + 1234, 3);
  const meta = { size: data.length, sha256: sha256(data), label: 'big.onnx' };
  const dest = join(DL_DIR, 'multi', 'big.onnx');
  const ranges = [];
  await withServer(
    (req, res) => {
      ranges.push(req.headers.range);
      sendBuffer(data, req, res);
    },
    async (url) => {
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
    }
  );
  assert.deepEqual(ranges.sort(), [`bytes=0-${CHUNK - 1}`, `bytes=${CHUNK}-${data.length - 1}`].sort());
  assert.deepEqual(await readFile(dest), data);
  assert.equal(existsSync(`${dest}.part`), false);
});

test('downloadModelFile: skips the network when a matching dest exists; replaces a stale or corrupt dest', async () => {
  const data = makeData(5000, 4);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'cache', 'm.onnx');
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      sendBuffer(data, req, res);
    },
    async (url) => {
      await mkdir(join(DL_DIR, 'cache'), { recursive: true });
      await writeFile(dest, 'tiny');
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
      assert.equal(hits, 1, 'wrong-size dest is re-downloaded');
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
      assert.equal(hits, 1, 'matching dest skips the network');
      await writeFile(dest, Buffer.alloc(data.length, 0xff));
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
      assert.equal(hits, 2, 'same-size but wrong-sha dest is re-downloaded');
    }
  );
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: retries after a transient HTTP 500 and succeeds', async () => {
  const data = makeData(2048, 5);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'retry', 'm.onnx');
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      if (hits === 1) {
        res.writeHead(500);
        res.end('boom');
        return;
      }
      sendBuffer(data, req, res);
    },
    async (url) => {
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
    }
  );
  assert.equal(hits, 2, 'one retry after the 500');
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: retries after a short 206 range body', async () => {
  const data = makeData(2500, 6);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'short', 'm.onnx');
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      sendBuffer(data, req, res, { short: hits === 1 ? 1 : 0 });
    },
    async (url) => {
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
    }
  );
  assert.equal(hits, 2, 'a short range body triggers a retry');
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: a sha256 mismatch rejects, removes the partial file, and clears inflight for a later retry', async () => {
  const good = makeData(2000, 7);
  const bad = Buffer.from(good);
  bad[0] ^= 0xff;
  const meta = { size: good.length, sha256: sha256(good), label: 'm.onnx' };
  const dest = join(DL_DIR, 'sha', 'm.onnx');
  let badServed = true;
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      sendBuffer(badServed ? bad : good, req, res);
    },
    async (url) => {
      await assert.rejects(w.downloadModelFile(url, dest, meta), /模型文件校验失败：m\.onnx/);
      assert.equal(existsSync(`${dest}.part`), false);
      assert.equal(existsSync(dest), false);
      badServed = false;
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
      assert.equal(hits, 2);
    }
  );
  assert.deepEqual(await readFile(dest), good);
});

test('downloadModelFile: a pre-aborted signal rejects with AbortError before any request', async () => {
  const data = makeData(10, 8);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'preabort', 'm.onnx');
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      sendBuffer(data, req, res);
    },
    async (url) => {
      const ac = new AbortController();
      ac.abort();
      await assert.rejects(w.downloadModelFile(url, dest, meta, { signal: ac.signal }), (e) => isAbort(e) && /** @type {any} */ (e).code === 'ABORTED');
    }
  );
  assert.equal(hits, 0);
  assert.equal(existsSync(dest), false);
});

test('downloadModelFile: aborting the owner mid-download rejects and removes the partial file', async () => {
  const data = makeData(2048, 9);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'abort-mid', 'm.onnx');
  let hits = 0;
  await withServer(
    () => {
      hits++;
    },
    async (url) => {
      const ac = new AbortController();
      const p = w.downloadModelFile(url, dest, meta, { signal: ac.signal });
      await waitFor(() => hits === 1);
      ac.abort();
      await assert.rejects(p, isAbort);
    }
  );
  assert.equal(existsSync(`${dest}.part`), false);
  assert.equal(existsSync(dest), false);
});

test('downloadModelFile: an abort during the retry backoff rejects promptly with AbortError', async () => {
  const data = makeData(100, 10);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'abort-retry', 'm.onnx');
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      res.writeHead(500);
      res.end('fail');
    },
    async (url) => {
      const ac = new AbortController();
      const started = Date.now();
      setTimeout(() => ac.abort(), 100);
      await assert.rejects(w.downloadModelFile(url, dest, meta, { signal: ac.signal }), isAbort);
      assert.ok(Date.now() - started < 900, 'abort must not wait for the 1s backoff to finish');
    }
  );
  assert.equal(hits, 1);
  assert.equal(existsSync(`${dest}.part`), false);
});

test('downloadModelFile: a second subscriber aborting does not cancel the shared download (0.4.1)', async () => {
  const data = makeData(4096, 11);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'shared', 'm.onnx');
  let hits = 0;
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  await withServer(
    async (req, res) => {
      hits++;
      await gate;
      sendBuffer(data, req, res);
    },
    async (url) => {
      const first = w.downloadModelFile(url, dest, meta);
      await waitFor(() => hits === 1);
      const ac = new AbortController();
      const second = w.downloadModelFile(url, dest, meta, { signal: ac.signal });
      const pre = new AbortController();
      pre.abort();
      await assert.rejects(w.downloadModelFile(url, dest, meta, { signal: pre.signal }), isAbort);
      ac.abort();
      await assert.rejects(second, isAbort);
      release();
      assert.equal(await first, dest, 'the original download still succeeds after subscribers abort');
    }
  );
  assert.equal(hits, 1, 'the shared download was only started once');
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: follows a 302 redirect for the range request', async () => {
  const data = makeData(1500, 12);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'redirect', 'm.onnx');
  await withServer(
    (req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/model.bin' });
        res.end();
        return;
      }
      sendBuffer(data, req, res);
    },
    async (url) => {
      assert.equal(await w.downloadModelFile(url.replace('/model.bin', '/redirect'), dest, meta), dest);
    }
  );
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: an invalid proxy string falls back to a direct connection', async () => {
  const data = makeData(600, 13);
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'badproxy', 'm.onnx');
  await withServer(
    (req, res) => sendBuffer(data, req, res),
    async (url) => {
      assert.equal(await w.downloadModelFile(url, dest, meta, { proxy: 'not a url' }), dest);
    }
  );
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: a shared download failure rejects every waiting subscriber', async () => {
  const data = makeData(1024, 14);
  const wrong = Buffer.from(data);
  wrong[0] ^= 0x55;
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'shared-fail', 'm.onnx');
  let hits = 0;
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const got = [];
  await withServer(
    async (req, res) => {
      hits++;
      await gate;
      sendBuffer(wrong, req, res);
    },
    async (url) => {
      const first = w.downloadModelFile(url, dest, meta).catch((e) => {
        got.push(['first', e.message]);
      });
      await waitFor(() => hits === 1);
      const ac = new AbortController();
      const second = w.downloadModelFile(url, dest, meta, { signal: ac.signal }).catch((e) => {
        got.push(['second', e.message]);
      });
      release();
      await Promise.all([first, second]);
    }
  );
  assert.equal(hits, 1, 'subscribers share one download attempt');
  assert.equal(got.length, 2);
  for (const [, msg] of got) assert.match(msg, /模型文件校验失败/);
  assert.equal(existsSync(dest), false);
});

test('ensureWhisperModel rejects unsupported models and honours a pre-aborted signal', async () => {
  await assert.rejects(w.ensureWhisperModel('nope'), /不支持的转写模型：nope/);
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(w.ensureWhisperModel('tiny', { signal: ac.signal }), (e) => isAbort(e) && /** @type {any} */ (e).code === 'ABORTED');
});
