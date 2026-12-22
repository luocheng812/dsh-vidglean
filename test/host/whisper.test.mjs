import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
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
