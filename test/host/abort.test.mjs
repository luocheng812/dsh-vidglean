import test from 'node:test';
import assert from 'node:assert/strict';
import { abortError, throwIfAborted } from '../../src/host/shared/abort.js';

test('abort helpers expose the AbortError shape DSH classifies as ABORTED', () => {
  const e = abortError();
  assert.equal(e.name, 'AbortError');
  assert.equal(e.code, 'ABORTED');
  assert.throws(
    () => throwIfAborted(AbortSignal.abort()),
    (x) => /** @type {any} */ (x).name === 'AbortError'
  );
  throwIfAborted(undefined);
  throwIfAborted(new AbortController().signal);
});

test('pipeline.run kills the child and resolves with aborted=true when the signal fires', async () => {
  const { run } = await import('../../src/host/media/exec.js');
  const ac = new AbortController();
  const started = Date.now();
  const p = run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { signal: ac.signal, timeoutMs: 120000 });
  setTimeout(() => ac.abort(), 80);
  const r = await p;
  assert.equal(r.aborted, true);
  assert.equal(r.code, -1);
  assert.ok(Date.now() - started < 8000, 'child was killed promptly instead of waiting for the timeout');
});

test('pipeline.run with a pre-aborted signal never spawns and reports aborted', async () => {
  const { run } = await import('../../src/host/media/exec.js');
  const r = await run(process.execPath, ['-e', 'process.exit(0)'], { signal: AbortSignal.abort() });
  assert.equal(r.aborted, true);
});

test('asrTranscribe and extractAudioWav reject with AbortError for a pre-aborted signal', async () => {
  const { asrTranscribe, extractAudioWav } = await import('../../src/host/media/transcode.js');
  await assert.rejects(asrTranscribe('a.wav', 'out.json', { signal: AbortSignal.abort() }), (e) => /** @type {any} */ (e).name === 'AbortError');
  await assert.rejects(extractAudioWav('a.wav', 'b.wav', { signal: AbortSignal.abort() }), (e) => /** @type {any} */ (e).name === 'AbortError');
});

test('streamCompletion classifies an aborted signal as AbortError rather than LLM_FAILED', async () => {
  const { streamCompletion } = await import('../../src/host/ai/llm.js');
  const ac = new AbortController();
  ac.abort();
  const ctx = {
    llm: {
      stream: async function* () {
        yield { type: 'text-delta', text: 'partial' };
      },
    },
  };
  await assert.rejects(streamCompletion(ctx, { provider: 'p', model: 'm' }, { system: 's', prompt: 'p', signal: ac.signal }), (e) => /** @type {any} */ (e).name === 'AbortError');
});
