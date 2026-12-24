/**
 * Dedicated Whisper worker process. sherpa-onnx decode is synchronous, so the host
 * spawns this file as a child; abort/timeout is implemented by killing the child.
 * Usage: node whisper-worker.js <wav> <outJson> <model> <language> [threads]
 */
import { promises as fs } from 'node:fs';
import { errorLike } from '../shared/errors.ts';
import { transcribeWav, whisperModelDir, whisperVadPath } from './whisper.ts';

const [wavPath, outJson, model = 'small', language = 'zh', threads = '4'] = process.argv.slice(2);
try {
  if (!wavPath || !outJson) throw new Error('usage: whisper-worker <wav> <outJson> <model> <language> [threads]');
  const result = transcribeWav(wavPath, { model, language, numThreads: Number(threads) || 4 });
  await fs.writeFile(outJson, JSON.stringify(result), 'utf8');
  process.stdout.write(JSON.stringify({ ok: true, count: result.segments.length, modelDir: whisperModelDir(model), vadPath: whisperVadPath() }));
} catch (e) {
  const err = errorLike(e);
  process.stderr.write(String(err.stack || err.message || e));
  process.exitCode = 1;
}
