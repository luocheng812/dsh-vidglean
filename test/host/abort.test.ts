import test from 'node:test';
import assert from 'node:assert/strict';
import { abortError, throwIfAborted } from '../../src/host/shared/abort.ts';
import { errorLike } from '../../src/host/shared/errors.ts';

test('abort helpers expose the AbortError shape DSH classifies as ABORTED', () => {
  const e = abortError();
  assert.equal(e.name, 'AbortError');
  assert.equal(e.code, 'ABORTED');
  assert.throws(
    () => throwIfAborted(AbortSignal.abort()),
    (x) => errorLike(x).name === 'AbortError'
  );
  throwIfAborted(undefined);
  throwIfAborted(new AbortController().signal);
});

test('pipeline.run kills the child and resolves with aborted=true when the signal fires', async () => {
  const { run } = await import('../../src/host/media/exec.ts');
  const ac = new AbortController();
  const started = Date.now();
  const p = run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { signal: ac.signal, timeoutMs: 120000 });
  setTimeout(() => ac.abort(), 80);
  const r = await p;
  assert.equal(r.aborted, true);
  assert.equal(r.code, -1);
  assert.ok(Date.now() - started < 8000, 'child was killed promptly instead of waiting for the timeout');
});

test('exec.run: spawn error resolves with code -1 and message in stderr (no throw)', async () => {
  const { run } = await import('../../src/host/media/exec.ts');
  const r = await run('vg-definitely-not-a-real-command-xyz', ['--version'], { timeoutMs: 5000 });
  assert.equal(r.code, -1);
  assert.equal(r.aborted, false);
  assert.match(r.stderr, /ENOENT|not found|spawn/i);
});

test('exec.run: streams stdout/stderr via onLine, collects stdout, and kills the child on timeout', async () => {
  const { run } = await import('../../src/host/media/exec.ts');
  const seen: string[] = [];
  const r = await run(process.execPath, ['-e', 'console.log("hello-out"); console.error("hello-err")'], { onLine: (s: string) => seen.push(s), timeoutMs: 10000 });
  assert.equal(r.code, 0);
  assert.ok(r.stdout.includes('hello-out'));
  assert.ok(r.stderr.includes('hello-err'));
  assert.ok(seen.join('').includes('hello-out') && seen.join('').includes('hello-err'));
  const t0 = Date.now();
  const killed = await run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeoutMs: 150 });
  assert.ok(Date.now() - t0 < 8000, 'timed-out child is killed promptly');
  assert.notEqual(killed.code, 0);
});
test('pipeline.run with a pre-aborted signal never spawns and reports aborted', async () => {
  const { run } = await import('../../src/host/media/exec.ts');
  const r = await run(process.execPath, ['-e', 'process.exit(0)'], { signal: AbortSignal.abort() });
  assert.equal(r.aborted, true);
});

test('asrTranscribe and extractAudioWav reject with AbortError for a pre-aborted signal', async () => {
  const { asrTranscribe, extractAudioWav } = await import('../../src/host/media/transcode.ts');
  await assert.rejects(asrTranscribe('a.wav', 'out.json', { signal: AbortSignal.abort() }), (e) => errorLike(e).name === 'AbortError');
  await assert.rejects(extractAudioWav('a.wav', 'b.wav', { signal: AbortSignal.abort() }), (e) => errorLike(e).name === 'AbortError');
});

test('streamCompletion classifies an aborted signal as AbortError rather than LLM_FAILED', async () => {
  const { streamCompletion } = await import('../../src/host/ai/llm.ts');
  const ac = new AbortController();
  ac.abort();
  const ctx = {
    llm: {
      async *stream() {
        yield { type: 'text-delta', text: 'partial' };
      },
    },
  };
  await assert.rejects(streamCompletion(ctx, { provider: 'p', model: 'm' }, { system: 's', prompt: 'p', signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
});
