/** Root-level coverage for transcode.js: injected whisper-worker spawn, ffmpeg mux and WAV extraction. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: point VIDGLEAN_HOME at a temp dir before importing host modules.
const HOME = await mkdtemp(join(tmpdir(), 'vg-transcode-'));
process.env['VIDGLEAN_HOME'] = HOME;
after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));
const { asrTranscribe, muxAudioVideo, extractAudioWav } = await import('../../src/host/media/transcode.ts');

import { errorLike } from '../../src/host/shared/errors.ts';

interface FakeChild extends EventEmitter {
  stderr: EventEmitter;
  killed: boolean;
  kill: () => void;
}

interface FakeChildOpts {
  code?: number | null;
  stderr?: string;
  error?: string;
  onClose?: () => void | Promise<void>;
}

const isAbort = (e: unknown) => errorLike(e).name === 'AbortError';

const OUT = join(HOME, 'asr-out.json');
const WAV = join(HOME, 'audio.wav');
const VIDEO = join(HOME, 'video.mp4');
const MP4 = join(HOME, 'merged.mp4');

interface EnsureOpts {
  log?: (m: string) => void;
  signal?: AbortSignal | undefined;
  proxy?: string | undefined;
}

interface SpawnOpts {
  windowsHide?: boolean;
  stdio?: unknown;
  env?: Record<string, string | undefined>;
}

interface SpawnCall {
  cmd: string;
  args: string[];
  opts: SpawnOpts;
}

interface AsrDeps {
  sherpaAvailable: () => boolean;
  ensureWhisperModel: (model: string, opts: EnsureOpts) => Promise<unknown> | unknown;
  spawn: (cmd: string, args: string[], opts: SpawnOpts) => FakeChild;
}

interface RunOpts {
  timeoutMs?: number;
  signal?: AbortSignal | undefined;
}

/**
 * Fake child process: emits stderr lines, an optional error event, runs onClose, then emits close.
 */
function fakeChild({ code = 0, stderr = '', error = '', onClose }: FakeChildOpts = {}): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stderr = new EventEmitter();
  child.killed = false;
  child.kill = () => {
    child.killed = true;
  };
  setImmediate(async () => {
    if (stderr) child.stderr.emit('data', Buffer.from(stderr));
    if (error) child.emit('error', new Error(error));
    if (onClose) await onClose();
    child.emit('close', code);
  });
  return child;
}

/**
 * Base deps for asrTranscribe with a recording spawn; override per test.
 */
function asrDeps(overrides: Partial<AsrDeps> = {}) {
  const calls = {} as { spawn: SpawnCall; ensure: [string, EnsureOpts] };
  const deps: AsrDeps = {
    sherpaAvailable: () => true,
    ensureWhisperModel: async (model, opts) => {
      calls.ensure = [model, opts];
    },
    spawn: (cmd, args, opts) => {
      calls.spawn = { cmd, args, opts };
      return fakeChild();
    },
    ...overrides,
  };
  return { deps, calls };
}

const RESULT = { language: 'zh', duration: 1.25, segments: [{ start: 0, end: 1.25, text: '你好' }] };

test('asrTranscribe: spawns the whisper worker, forwards options, and returns parsed outJson', async () => {
  await writeFile(OUT, 'stale');
  const logs: string[] = [];
  const ac = new AbortController();
  const { deps, calls } = asrDeps({
    spawn: (cmd, args, opts) => {
      calls.spawn = { cmd, args, opts };
      return fakeChild({ stderr: 'worker log line\n', onClose: async () => writeFile(OUT, JSON.stringify(RESULT)) });
    },
  });
  const data = await asrTranscribe(WAV, OUT, { model: 'base', language: 'en', log: (m: string) => logs.push(m), proxy: 'http://127.0.0.1:7890', signal: ac.signal }, deps);
  assert.deepEqual(data, RESULT);
  assert.equal(calls.ensure[0], 'base');
  calls.ensure[1].log!('ensure-log-line');
  assert.ok(logs.includes('ensure-log-line'), 'the same log sink is forwarded to ensureWhisperModel');
  assert.equal(calls.ensure[1].proxy, 'http://127.0.0.1:7890');
  assert.equal(calls.ensure[1].signal, ac.signal);
  assert.equal(calls.spawn.cmd, process.execPath);
  assert.equal(calls.spawn.args.length, 6);
  assert.ok(String(calls.spawn.args[0]).endsWith('whisper-worker.js'));
  assert.deepEqual(calls.spawn.args.slice(1), [WAV, OUT, 'base', 'en', '4']);
  assert.equal(calls.spawn.opts.windowsHide, true);
  assert.equal(calls.spawn.opts.env?.['ELECTRON_RUN_AS_NODE'], '1');
  assert.ok(logs.some((m) => m.includes('本地语音转写中') && m.includes('base')));
});

test('asrTranscribe: missing sherpa-onnx throws StudyError ASR_UNAVAILABLE before any download or spawn', async () => {
  let spawned = false;
  let ensured = false;
  const { deps } = asrDeps({
    sherpaAvailable: () => false,
    ensureWhisperModel: async () => {
      ensured = true;
    },
    spawn: () => {
      spawned = true;
      return fakeChild();
    },
  });
  await assert.rejects(asrTranscribe(WAV, OUT, {}, deps), (e) => {
    const x = errorLike(e);
    return x.code === 'ASR_UNAVAILABLE' && /缺少 sherpa-onnx-node/.test(x.message ?? '');
  });
  assert.equal(ensured, false);
  assert.equal(spawned, false);
});

test('asrTranscribe: a non-zero worker exit becomes StudyError ASR_FAILED with the stderr tail', async () => {
  const { deps } = asrDeps({
    spawn: () => fakeChild({ code: 3, stderr: 'line one\nline two\nline three\nline four\n' }),
  });
  await assert.rejects(asrTranscribe(WAV, OUT, {}, deps), (e) => {
    const x = errorLike(e);
    return (
      x.code === 'ASR_FAILED' && /退出码 3/.test(x.message ?? '') && (x.message ?? '').includes('line two | line three | line four') && !(x.message ?? '').includes('line one')
    );
  });
});

test('asrTranscribe: empty stderr on failure falls back to 未知错误', async () => {
  const { deps } = asrDeps({ spawn: () => fakeChild({ code: 2 }) });
  await assert.rejects(asrTranscribe(WAV, OUT, {}, deps), (e) => {
    const x = errorLike(e);
    return x.code === 'ASR_FAILED' && /未知错误/.test(x.message ?? '');
  });
});

test('asrTranscribe: a child error event is appended to the failure message', async () => {
  const { deps } = asrDeps({ spawn: () => fakeChild({ code: null, error: 'spawn ENOENT' }) });
  await assert.rejects(asrTranscribe(WAV, OUT, {}, deps), (e) => {
    const x = errorLike(e);
    return x.code === 'ASR_FAILED' && /退出码 -1/.test(x.message ?? '') && (x.message ?? '').includes('spawn ENOENT');
  });
});

test('asrTranscribe: aborting after spawn kills the child and rejects with AbortError', async () => {
  const ac = new AbortController();
  let child!: FakeChild;
  const { deps } = asrDeps({
    spawn: () => {
      const c = new EventEmitter() as FakeChild;
      child = c;
      child.stderr = new EventEmitter();
      child.kill = () => {
        child.killed = true;
        setImmediate(() => child.emit('close', null));
      };
      return child;
    },
  });
  const p = asrTranscribe(WAV, OUT, { signal: ac.signal }, deps);
  await new Promise((r) => setTimeout(r, 20));
  ac.abort();
  await assert.rejects(p, isAbort);
  assert.equal(child.killed, true);
});

test('asrTranscribe: aborting during ensureWhisperModel stops before spawning', async () => {
  const ac = new AbortController();
  let spawned = false;
  const { deps } = asrDeps({
    ensureWhisperModel: async () => {
      ac.abort();
    },
    spawn: () => {
      spawned = true;
      return fakeChild();
    },
  });
  await assert.rejects(asrTranscribe(WAV, OUT, { signal: ac.signal }, deps), isAbort);
  assert.equal(spawned, false);
});

test('asrTranscribe: malformed worker outJson rejects instead of returning garbage', async () => {
  const { deps } = asrDeps({ spawn: () => fakeChild({ onClose: async () => writeFile(OUT, '{not json') }) });
  await assert.rejects(asrTranscribe(WAV, OUT, {}, deps), SyntaxError);
});

test('muxAudioVideo: invokes ffmpeg with copy-map-shortest and returns ok on exit 0', async () => {
  const logs: string[] = [];
  const ac = new AbortController();
  const runs: Array<{ ff: string; args: string[]; opts: RunOpts }> = [];
  const res = await muxAudioVideo(
    WAV,
    VIDEO,
    MP4,
    { log: (m: string) => logs.push(m), signal: ac.signal },
    {
      findFfmpeg: () => 'C:/fake/ffmpeg.exe',
      run: async (ff: string, args: string[], opts: RunOpts) => {
        runs.push({ ff, args, opts });
        return { code: 0, stdout: '', stderr: '' };
      },
    }
  );
  assert.deepEqual(res, { ok: true });
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.ff, 'C:/fake/ffmpeg.exe');
  assert.deepEqual(runs[0]!.args, ['-y', '-i', VIDEO, '-i', WAV, '-c', 'copy', '-map', '0:v:0', '-map', '1:a:0', '-shortest', MP4]);
  assert.equal(runs[0]!.opts.timeoutMs, 600000);
  assert.equal(runs[0]!.opts.signal, ac.signal);
  assert.ok(logs.includes('ffmpeg 合并音视频为 mp4...'));
});

test('muxAudioVideo: non-zero ffmpeg returns {ok:false} with only the last 400 chars of stderr', async () => {
  const longStderr = `${'x'.repeat(1000)}TAIL`;
  const res = await muxAudioVideo(WAV, VIDEO, MP4, {}, { findFfmpeg: () => 'ffmpeg', run: async () => ({ code: 1, stdout: '', stderr: longStderr }) });
  assert.equal(res.ok, false);
  assert.equal(res.error.length, 400);
  assert.ok(res.error.endsWith('TAIL'));
});

test('muxAudioVideo: an aborted run throws AbortError, and a pre-aborted signal never calls ffmpeg', async () => {
  await assert.rejects(muxAudioVideo(WAV, VIDEO, MP4, {}, { findFfmpeg: () => 'ffmpeg', run: async () => ({ code: -1, stdout: '', stderr: '', aborted: true }) }), isAbort);
  let called = false;
  await assert.rejects(
    muxAudioVideo(
      WAV,
      VIDEO,
      MP4,
      { signal: AbortSignal.abort() },
      {
        findFfmpeg: () => {
          called = true;
          return 'ffmpeg';
        },
        run: async () => ({ code: 0, stdout: '', stderr: '' }),
      }
    ),
    isAbort
  );
  assert.equal(called, false);
});

test('muxAudioVideo: default findFfmpeg is used when only run is injected', async () => {
  let seen = '';
  const res = await muxAudioVideo(
    WAV,
    VIDEO,
    MP4,
    {},
    {
      run: async (ff: string) => {
        seen = ff;
        return { code: 0, stdout: '', stderr: '' };
      },
    }
  );
  assert.deepEqual(res, { ok: true });
  assert.equal(typeof seen, 'string');
  assert.ok(seen.length > 0);
});

test('extractAudioWav: builds 16 kHz mono s16le PCM args and returns true on exit 0', async () => {
  const ac = new AbortController();
  const runs: Array<{ ff: string; args: string[]; opts: RunOpts }> = [];
  const ok = await extractAudioWav(
    WAV,
    'out-16k.wav',
    { signal: ac.signal },
    {
      findFfmpeg: () => 'C:/fake/ffmpeg.exe',
      run: async (ff: string, args: string[], opts: RunOpts) => {
        runs.push({ ff, args, opts });
        return { code: 0, stdout: '', stderr: '' };
      },
    }
  );
  assert.equal(ok, true);
  assert.equal(runs[0]!.ff, 'C:/fake/ffmpeg.exe');
  assert.deepEqual(runs[0]!.args, ['-y', '-i', WAV, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', 'out-16k.wav']);
  assert.equal(runs[0]!.opts.timeoutMs, 600000);
  assert.equal(runs[0]!.opts.signal, ac.signal);
});

test('extractAudioWav: returns false for a non-zero ffmpeg exit and throws AbortError for an aborted run', async () => {
  assert.equal(await extractAudioWav(WAV, 'bad.wav', {}, { findFfmpeg: () => 'ffmpeg', run: async () => ({ code: 1, stdout: '', stderr: 'bad' }) }), false);
  await assert.rejects(extractAudioWav(WAV, 'bad.wav', {}, { findFfmpeg: () => 'ffmpeg', run: async () => ({ code: -1, stdout: '', stderr: '', aborted: true }) }), isAbort);
});

test('extractAudioWav: default findFfmpeg is used when only run is injected', async () => {
  let seen = '';
  const ok = await extractAudioWav(
    WAV,
    'out.wav',
    {},
    {
      run: async (ff: string) => {
        seen = ff;
        return { code: 0, stdout: '', stderr: '' };
      },
    }
  );
  assert.equal(ok, true);
  assert.equal(typeof seen, 'string');
  assert.ok(seen.length > 0);
});

test('asrTranscribe: the 1-hour timeout kills a stuck worker and fails as ASR_FAILED', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let child!: FakeChild;
  let markSpawned!: () => void;
  const spawned = new Promise<void>((r) => {
    markSpawned = r;
  });
  const { deps } = asrDeps({
    spawn: () => {
      const c = new EventEmitter() as FakeChild;
      child = c;
      c.stderr = new EventEmitter();
      c.killed = false;
      c.kill = () => {
        c.killed = true;
        setImmediate(() => c.emit('close', null));
      };
      markSpawned();
      return c;
    },
  });
  try {
    const p = asrTranscribe(WAV, OUT, {}, deps);
    await spawned;
    t.mock.timers.tick(3600000);
    await assert.rejects(p, (e) => errorLike(e).code === 'ASR_FAILED');
    assert.equal(child.killed, true);
  } finally {
    t.mock.timers.reset();
  }
});
