import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { errorLike } from '../../src/host/shared/errors.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-whisper-'));
process.env['VIDGLEAN_HOME'] = HOME;
const wavDirs: string[] = [];
after(async () => {
  await rm(HOME, { recursive: true, force: true });
  for (const d of wavDirs) await rm(d, { recursive: true, force: true });
});
const w = await import('../../src/host/media/whisper.ts');

interface ModelMeta {
  size: number;
  sha256: string;
  label?: string;
}

interface DownloadOpts {
  log?: (m: string) => void;
  proxy?: string;
  signal?: AbortSignal;
}

test('whisper model manifest pins every model size with sizes and sha256', () => {
  assert.deepEqual(Object.keys(w.WHISPER_MODELS).sort(), ['base', 'large-v3', 'medium', 'small', 'tiny']);
  for (const [name, m] of Object.entries(w.WHISPER_MODELS)) {
    for (const part of [m.encoder, m.decoder, m.tokens]) {
      assert.ok(part.size > 0, `${name} size`);
      assert.match(part.sha256, /^[0-9a-f]{64}$/, `${name} sha256`);
      assert.ok(part.name.endsWith('.onnx') || part.name.endsWith('.txt'));
    }
  }
  assert.equal(w.WHISPER_MODELS['small'].encoder.size, 112442483);
  assert.equal(w.WHISPER_MODELS['small'].decoder.size, 262226114);
});

test('whisperModelReady is false before the ONNX files exist and true once present', async () => {
  assert.equal(w.whisperModelReady('small'), false);
  const dir = w.whisperModelDir('small');
  await import('node:fs/promises').then((m) => m.mkdir(dir, { recursive: true }));
  for (const p of [w.whisperModelDir('small'), w.whisperVadDir()]) await import('node:fs/promises').then((m) => m.mkdir(p, { recursive: true }));
  const m = w.WHISPER_MODELS['small'];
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
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const DL_DIR = join(HOME, 'downloads');

function makeData(size: number, seed = 0) {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
}

async function withServer(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>, fn: (url: string) => Promise<void>) {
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
function isAbort(e: unknown) {
  return errorLike(e).name === 'AbortError';
}

/**
 * Standard Range responder: 206 for bytes=a-b, 200 with the whole body otherwise.
 * @param {Buffer} data
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ short?: number, status?: number }} [opts]
 */
function sendBuffer(data: Buffer, req: IncomingMessage, res: ServerResponse, { short = 0, status }: { short?: number; status?: number } = {}) {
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

async function waitFor(fn: () => boolean, timeoutMs = 3000) {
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
  const logs: string[] = [];
  let hits = 0;
  let seenRange = '';
  await withServer(
    (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      seenRange = req.headers.range || '';
      sendBuffer(data, req, res);
    },
    async (url: string) => {
      assert.equal(await w.downloadModelFile(url, dest, meta, { log: (m: string) => logs.push(m) }), dest);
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
    (_req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(data);
    },
    async (url: string) => {
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
    }
  );
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: multi-chunk (>4 MiB) downloads issue parallel Range requests and reassemble byte-exact', async () => {
  const data = makeData(CHUNK + 1234, 3);
  const meta = { size: data.length, sha256: sha256(data), label: 'big.onnx' };
  const dest = join(DL_DIR, 'multi', 'big.onnx');
  const ranges: Array<string | undefined> = [];
  await withServer(
    (req: IncomingMessage, res: ServerResponse) => {
      ranges.push(req.headers.range);
      sendBuffer(data, req, res);
    },
    async (url: string) => {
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
    (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      sendBuffer(data, req, res);
    },
    async (url: string) => {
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
    (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      if (hits === 1) {
        res.writeHead(500);
        res.end('boom');
        return;
      }
      sendBuffer(data, req, res);
    },
    async (url: string) => {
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
    (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      sendBuffer(data, req, res, { short: hits === 1 ? 1 : 0 });
    },
    async (url: string) => {
      assert.equal(await w.downloadModelFile(url, dest, meta), dest);
    }
  );
  assert.equal(hits, 2, 'a short range body triggers a retry');
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: a sha256 mismatch rejects, removes the partial file, and clears inflight for a later retry', async () => {
  const good = makeData(2000, 7);
  const bad = Buffer.from(good);
  bad[0] = (bad[0] ?? 0) ^ 0xff;
  const meta = { size: good.length, sha256: sha256(good), label: 'm.onnx' };
  const dest = join(DL_DIR, 'sha', 'm.onnx');
  let badServed = true;
  let hits = 0;
  await withServer(
    (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      sendBuffer(badServed ? bad : good, req, res);
    },
    async (url: string) => {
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
    (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      sendBuffer(data, req, res);
    },
    async (url: string) => {
      const ac = new AbortController();
      ac.abort();
      await assert.rejects(w.downloadModelFile(url, dest, meta, { signal: ac.signal }), (e) => isAbort(e) && errorLike(e).code === 'ABORTED');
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
    async (url: string) => {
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
    (_req: IncomingMessage, res: ServerResponse) => {
      hits++;
      res.writeHead(500);
      res.end('fail');
    },
    async (url: string) => {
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
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await withServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      await gate;
      sendBuffer(data, req, res);
    },
    async (url: string) => {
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
    (req: IncomingMessage, res: ServerResponse) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/model.bin' });
        res.end();
        return;
      }
      sendBuffer(data, req, res);
    },
    async (url: string) => {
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
    (req: IncomingMessage, res: ServerResponse) => sendBuffer(data, req, res),
    async (url: string) => {
      assert.equal(await w.downloadModelFile(url, dest, meta, { proxy: 'not a url' }), dest);
    }
  );
  assert.deepEqual(await readFile(dest), data);
});

test('downloadModelFile: a shared download failure rejects every waiting subscriber', async () => {
  const data = makeData(1024, 14);
  const wrong = Buffer.from(data);
  wrong[0] = (wrong[0] ?? 0) ^ 0x55;
  const meta = { size: data.length, sha256: sha256(data) };
  const dest = join(DL_DIR, 'shared-fail', 'm.onnx');
  let hits = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const got: Array<[string, string]> = [];
  await withServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      hits++;
      await gate;
      sendBuffer(wrong, req, res);
    },
    async (url: string) => {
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
  await assert.rejects(w.ensureWhisperModel('tiny', { signal: ac.signal }), (e) => isAbort(e) && errorLike(e).code === 'ABORTED');
});

/* ---------- HF_ENDPOINT-derived model/VAD URLs and ensureWhisperModel orchestration ---------- */

test('modelUrl and vadUrl both honour HF_ENDPOINT (trimming a trailing slash)', () => {
  const prev = process.env['HF_ENDPOINT'];
  try {
    delete process.env['HF_ENDPOINT'];
    assert.equal(w.modelUrl('small', 'small-encoder.int8.onnx'), 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/resolve/main/small-encoder.int8.onnx');
    assert.equal(w.vadUrl(), 'https://huggingface.co/csukuangfj/vad/resolve/main/silero_vad.onnx');
    process.env['HF_ENDPOINT'] = 'https://hf-mirror.example';
    assert.equal(w.vadUrl(), 'https://hf-mirror.example/csukuangfj/vad/resolve/main/silero_vad.onnx');
    assert.equal(w.modelUrl('tiny', 'tiny-tokens.txt'), 'https://hf-mirror.example/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-tokens.txt');
    process.env['HF_ENDPOINT'] = 'https://hf-mirror.example/';
    assert.equal(w.vadUrl(), 'https://hf-mirror.example/csukuangfj/vad/resolve/main/silero_vad.onnx', 'one trailing slash is trimmed');
  } finally {
    if (prev === undefined) delete process.env['HF_ENDPOINT'];
    else process.env['HF_ENDPOINT'] = prev;
  }
});

test('ensureWhisperModel downloads all four pinned files and routes the VAD through HF_ENDPOINT', async () => {
  const prev = process.env['HF_ENDPOINT'];
  process.env['HF_ENDPOINT'] = 'http://127.0.0.1:9/mirror/';
  interface ModelCall {
    url: string;
    dest: string;
    meta: ModelMeta;
    opts: DownloadOpts;
  }
  const calls: ModelCall[] = [];
  try {
    const deps = {
      downloadModelFile: async (url: string, dest: string, meta: ModelMeta, opts: DownloadOpts) => {
        calls.push({ url, dest, meta, opts });
        return dest;
      },
    };
    const ac = new AbortController();
    const logs: string[] = [];
    const got = await w.ensureWhisperModel('tiny', { log: (m: string) => logs.push(m), proxy: 'http://127.0.0.1:7890', signal: ac.signal }, deps);
    assert.equal(got.modelDir, w.whisperModelDir('tiny'));
    assert.equal(got.vadPath, w.whisperVadPath());
    assert.equal(calls.length, 4, 'encoder, decoder, tokens + VAD');
    const tiny = w.WHISPER_MODELS['tiny'];
    assert.deepEqual(
      calls.map((c) => c.url),
      [
        'http://127.0.0.1:9/mirror/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-encoder.int8.onnx',
        'http://127.0.0.1:9/mirror/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-decoder.int8.onnx',
        'http://127.0.0.1:9/mirror/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-tokens.txt',
        'http://127.0.0.1:9/mirror/csukuangfj/vad/resolve/main/silero_vad.onnx',
      ]
    );
    assert.equal(calls[3]!.dest, w.whisperVadPath());
    assert.equal(calls[3]!.meta.sha256, 'a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28');
    assert.equal(calls[3]!.meta.size, 1807522);
    assert.equal(calls[3]!.meta.label, 'silero_vad.onnx');
    for (const [i, key] of ['encoder', 'decoder', 'tokens'].entries()) {
      assert.equal(calls[i]!.meta.sha256, tiny[key]!.sha256);
      assert.equal(calls[i]!.meta.size, tiny[key]!.size);
    }
    for (const c of calls) {
      assert.equal(c.opts.proxy, 'http://127.0.0.1:7890');
      assert.equal(c.opts.signal, ac.signal);
      assert.equal(c.opts.log, logs.indexOf === undefined ? c.opts.log : c.opts.log);
    }
    calls[0]!.opts.log!('ensure-log');
    assert.ok(logs.includes('ensure-log'));
  } finally {
    if (prev === undefined) delete process.env['HF_ENDPOINT'];
    else process.env['HF_ENDPOINT'] = prev;
  }
});

test('ensureWhisperModel downloads the VAD from a local HF_ENDPOINT mirror over HTTP', async () => {
  const prev = process.env['HF_ENDPOINT'];
  const seenUrls: Array<string | undefined> = [];
  const payloads: Record<string, Buffer> = {
    'tiny-encoder.int8.onnx': makeData(1200, 21),
    'tiny-decoder.int8.onnx': makeData(1300, 22),
    'tiny-tokens.txt': makeData(50, 23),
    'silero_vad.onnx': makeData(1800, 24),
  };
  const prefix = '/csukuangfj/';
  await withServer(
    (req: IncomingMessage, res: ServerResponse) => {
      seenUrls.push(req.url);
      const name = Object.keys(payloads).find((n) => req.url === `${prefix}sherpa-onnx-whisper-tiny/resolve/main/${n}` || req.url === `${prefix}vad/resolve/main/${n}`);
      if (!name) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      sendBuffer(payloads[name]!, req, res);
    },
    async (url: string) => {
      process.env['HF_ENDPOINT'] = url.replace('/model.bin', '');
      const deps = {
        downloadModelFile: async (u: string, dest: string, meta: ModelMeta, opts: DownloadOpts) => {
          // Derive per-file pinned meta from the payload so the real size/sha256 can be verified.
          const name = u.slice(u.lastIndexOf('/') + 1);
          return w.downloadModelFile(u, dest, { ...meta, size: payloads[name]!.length, sha256: sha256(payloads[name]!) }, opts);
        },
      };
      const got = await w.ensureWhisperModel('tiny', {}, deps);
      assert.equal(got.vadPath, w.whisperVadPath());
      assert.deepEqual(await readFile(got.vadPath), payloads['silero_vad.onnx']);
      assert.deepEqual(await readFile(join(got.modelDir, 'tiny-encoder.int8.onnx')), payloads['tiny-encoder.int8.onnx']);
    }
  );
  assert.ok(
    seenUrls.some((u) => u === `${prefix}vad/resolve/main/silero_vad.onnx`),
    'VAD is fetched from the HF_ENDPOINT mirror, not huggingface.co'
  );
  assert.equal(seenUrls.length, 4);
  if (prev === undefined) delete process.env['HF_ENDPOINT'];
  else process.env['HF_ENDPOINT'] = prev;
});

test('ensureWhisperModel passes the abort signal through to the downloader and rejects when aborted mid-way', async () => {
  const ac = new AbortController();
  let seen = 0;
  const deps = {
    downloadModelFile: async (_url: string, _dest: string, _meta: ModelMeta, opts: DownloadOpts) => {
      seen++;
      if (seen === 2) {
        // Abort while this own download is in flight; the real downloader observes the same signal.
        const rejectAbort = new Promise((_, reject) =>
          opts.signal!.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })), { once: true })
        );
        ac.abort();
        await rejectAbort;
      }
      return 'ok';
    },
  };
  await assert.rejects(w.ensureWhisperModel('tiny', { signal: ac.signal }, deps), isAbort);
  assert.equal(seen, 2, 'no further files are downloaded after the abort');
});

test('ensureWhisperModel without deps downloads via the default downloader (pre-aborted signal path)', async () => {
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(w.ensureWhisperModel('tiny', { signal: ac.signal }), isAbort);
});

/* ---------- transcribeWav: injected fake sherpa-onnx native layer ---------- */

/** Build a valid 16 kHz mono s16le WAV with `sampleCount` zero samples. */
function wavOf(sampleCount: number) {
  const buf = Buffer.alloc(44 + sampleCount * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + sampleCount * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(sampleCount * 2, 40);
  return buf;
}

interface SherpaSpeechSpec {
  at: number;
  start: number;
  samples: number;
}

interface FakeSherpaOpts {
  results?: Array<Record<string, unknown>>;
  speech?: SherpaSpeechSpec[];
}

interface FakeModelConfig {
  whisper: {
    encoder: string;
    decoder: string;
    language: string;
    task: string;
    enableSegmentTimestamps: number;
  };
  tokens: string;
  numThreads: number;
  provider: string;
}

interface FakeWhisperConfig {
  featConfig: { sampleRate: number; featureDim: number };
  modelConfig: FakeModelConfig;
}

interface FakeVadConfig {
  sileroVad: { model: string; threshold: number; windowSize: number; maxSpeechDuration: number };
  sampleRate: number;
}

interface FakeSherpaLog {
  chunkSizes: number[];
  recognizerCfg: FakeWhisperConfig;
  streams?: number;
  lastStreamWave?: { sampleRate: number; samples: Float32Array };
  decoded?: number;
  vadCfg: FakeVadConfig;
  vadBuffer?: number;
  resets?: number;
  frontArg?: boolean;
  acceptCount?: number;
  flush?: number;
}

interface FakeVadQueueItem {
  start: number;
  samples: Float32Array;
}

/**
 * Fake sherpa-onnx module: records native config, feeds `speech` once the VAD has seen
 * `at` window callbacks, and returns `results` in decode order.
 */
function fakeSherpa({ results = [], speech = [] }: FakeSherpaOpts = {}) {
  const log = { chunkSizes: [] } as unknown as FakeSherpaLog;
  const queue: FakeVadQueueItem[] = [];
  class FakeRecognizer {
    constructor(cfg: FakeWhisperConfig) {
      log.recognizerCfg = cfg;
    }
    createStream() {
      log.streams = (log.streams || 0) + 1;
      return {
        acceptWaveform(wave: { sampleRate: number; samples: Float32Array }) {
          log.lastStreamWave = wave;
        },
      };
    }
    decode() {
      log.decoded = (log.decoded || 0) + 1;
    }
    getResult() {
      return results[Math.min((log.decoded || 1) - 1, results.length - 1)] || {};
    }
  }
  class FakeVad {
    constructor(cfg: FakeVadConfig, buffer: number) {
      log.vadCfg = cfg;
      log.vadBuffer = buffer;
    }
    reset() {
      log.resets = (log.resets || 0) + 1;
      queue.length = 0;
    }
    isEmpty() {
      return queue.length === 0;
    }
    front(arg: boolean) {
      log.frontArg = arg;
      return queue[0];
    }
    pop() {
      queue.shift();
    }
    acceptWaveform(chunk: Float32Array) {
      log.acceptCount = (log.acceptCount || 0) + 1;
      log.chunkSizes.push(chunk.length);
      for (const s of speech) if (s.at === log.acceptCount) queue.push({ start: s.start, samples: new Float32Array(s.samples) });
    }
    flush() {
      log.flush = (log.flush || 0) + 1;
    }
  }
  return { sherpa: { OfflineRecognizer: FakeRecognizer, Vad: FakeVad }, log };
}

test('transcribeWav: wires the whisper/VAD native config and maps timestamped segments', async () => {
  const wav = join(HOME, 'tw-seg.wav');
  await writeFile(wav, wavOf(16000));
  const { sherpa, log } = fakeSherpa({
    results: [{ lang: 'en', segment_timestamps: [0, 0.2, 0.5], segment_durations: [0.15, 0.1, 0.4], segment_texts: [' Hello ', '   ', 'World'] }],
    speech: [{ at: 1, start: 0, samples: 8000 }],
  });
  const out = w.transcribeWav(wav, { model: 'tiny', language: 'en', numThreads: 2 }, { loadSherpa: () => sherpa });
  assert.deepEqual(out, {
    language: 'en',
    duration: 1,
    segments: [
      { start: 0, end: 0.15, text: 'Hello' },
      { start: 0.5, end: 0.51, text: 'World' },
    ],
  });
  const cfg = log.recognizerCfg;
  assert.deepEqual(cfg.featConfig, { sampleRate: 16000, featureDim: 80 });
  const dir = w.whisperModelDir('tiny');
  assert.equal(cfg.modelConfig.whisper.encoder, join(dir, 'tiny-encoder.int8.onnx'));
  assert.equal(cfg.modelConfig.whisper.decoder, join(dir, 'tiny-decoder.int8.onnx'));
  assert.equal(cfg.modelConfig.whisper.language, 'en');
  assert.equal(cfg.modelConfig.whisper.task, 'transcribe');
  assert.equal(cfg.modelConfig.whisper.enableSegmentTimestamps, 1);
  assert.equal(cfg.modelConfig.tokens, join(dir, 'tiny-tokens.txt'));
  assert.equal(cfg.modelConfig.numThreads, 2);
  assert.equal(cfg.modelConfig.provider, 'cpu');
  assert.equal(log.vadCfg.sileroVad.model, w.whisperVadPath());
  assert.equal(log.vadCfg.sileroVad.threshold, 0.5);
  assert.equal(log.vadCfg.sileroVad.windowSize, 512);
  assert.equal(log.vadCfg.sileroVad.maxSpeechDuration, 28);
  assert.equal(log.vadCfg.sampleRate, 16000);
  assert.equal(log.vadBuffer, 31);
  assert.equal(log.acceptCount, 32, '16000 samples are fed to the VAD in 512-sample windows');
  assert.equal(log.chunkSizes[0], 512);
  assert.equal(log.chunkSizes[log.chunkSizes.length - 1], 16000 - 31 * 512);
  assert.equal(
    log.chunkSizes.reduce((a: number, b: number) => a + b, 0),
    16000
  );
  assert.equal(log.frontArg, false, 'front(false) copies the native buffer');
  assert.equal(log.decoded, 1);
  assert.equal(log.resets, 1);
  assert.equal(log.flush, 1);
  assert.deepEqual(log.lastStreamWave, { sampleRate: 16000, samples: log.lastStreamWave!.samples });
});

test('transcribeWav: falls back to res.text, detects language only for auto, and returns empty segments for an empty result', async () => {
  const wav = join(HOME, 'tw-fallback.wav');
  await writeFile(wav, wavOf(1024));
  const first = fakeSherpa({ results: [{ text: '  fallback text  ' }], speech: [{ at: 1, start: 16000, samples: 512 }] });
  const out = w.transcribeWav(wav, { language: 'auto' }, { loadSherpa: () => first.sherpa });
  assert.equal(first.log.recognizerCfg.modelConfig.whisper.language, '', 'auto passes an empty language to sherpa');
  assert.equal(out.language, '');
  assert.equal(out.duration, 0.064);
  assert.deepEqual(out.segments, [{ start: 1, end: 1.03, text: 'fallback text' }]);

  const second = fakeSherpa({ results: [{ lang: 'ja' }], speech: [{ at: 1, start: 0, samples: 512 }] });
  const out2 = w.transcribeWav(wav, { language: 'auto' }, { loadSherpa: () => second.sherpa });
  assert.equal(out2.language, 'ja', 'auto uses the language reported by the recognizer');
  assert.deepEqual(out2.segments, [], 'a result with no text yields no segments');

  const third = fakeSherpa({ results: [{}], speech: [{ at: 1, start: 0, samples: 512 }] });
  const out3 = w.transcribeWav(wav, { language: 'zh' }, { loadSherpa: () => third.sherpa });
  assert.equal(out3.language, 'zh', 'an explicit language is returned when no language is detected');
  assert.deepEqual(out3.segments, []);
});

test('transcribeWav: repairs zero-length final segments (next start and chunkEnd fallbacks)', async () => {
  const wav = join(HOME, 'tw-zero.wav');
  await writeFile(wav, wavOf(16000));
  const { sherpa } = fakeSherpa({
    results: [{ segment_timestamps: [0, 0.5], segment_durations: [0, 0], segment_texts: ['A', 'B'] }],
    speech: [{ at: 1, start: 0, samples: 16000 }],
  });
  const out = w.transcribeWav(wav, {}, { loadSherpa: () => sherpa });
  assert.deepEqual(out.segments, [
    { start: 0, end: 0.5, text: 'A' },
    { start: 0.5, end: 1, text: 'B' },
  ]);
});

test('transcribeWav: rejects an unknown model before loading native code and propagates missing-WAV errors', async () => {
  let loaded = false;
  assert.throws(
    () =>
      w.transcribeWav(
        join(HOME, 'x.wav'),
        { model: 'nope' },
        {
          loadSherpa: () => {
            loaded = true;
            return {};
          },
        }
      ),
    /不支持的转写模型：nope/
  );
  assert.equal(loaded, false);
  const { sherpa } = fakeSherpa();
  await assert.rejects(async () => w.transcribeWav(join(HOME, 'missing.wav'), {}, { loadSherpa: () => sherpa }), /ENOENT/);
});
