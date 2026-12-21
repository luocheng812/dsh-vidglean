/** Audio/video transcoding helpers: faster-whisper ASR wrapper, WAV extraction, muxing. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { abortError, throwIfAborted } from '../shared/abort.js';
import { StudyError } from '../shared/errors.js';
import { defaultPython, findFfmpeg, run } from './exec.js';

export async function asrTranscribe(audioPath, outJson, { model = 'small', language = 'zh', log = () => {}, signal } = {}) {
  throwIfAborted(signal);
  const py = defaultPython();
  const script = join(import.meta.dirname, '..', '..', '..', 'python', 'transcribe.py');
  const args = [script, audioPath, '--model', model, '--language', language, '--output', outJson];
  log(`本地语音转写中（faster-whisper ${model}，CPU int8）...`);
  const r = await run(py, args, { log: undefined, timeoutMs: 3600000, signal });
  if (r.aborted) throw abortError();
  if (r.code !== 0) {
    throw new StudyError('ASR_FAILED', `本地语音转写失败：${(r.stderr || r.stdout || '').split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 400)}`);
  }
  const data = JSON.parse(await fs.readFile(outJson, 'utf8'));
  return data;
}

export async function muxAudioVideo(audioPath, videoPath, outPath, { log = () => {}, signal } = {}) {
  throwIfAborted(signal);
  const ff = findFfmpeg();
  log('ffmpeg 合并音视频为 mp4...');
  const r = await run(ff, ['-y', '-i', videoPath, '-i', audioPath, '-c', 'copy', '-map', '0:v:0', '-map', '1:a:0', '-shortest', outPath], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  if (r.code !== 0) return { ok: false, error: (r.stderr || '').slice(-400) };
  return { ok: true };
}

export async function extractAudioWav(ffmpegIn, outWav, { signal } = {}) {
  throwIfAborted(signal);
  const ff = findFfmpeg();
  const r = await run(ff, ['-y', '-i', ffmpegIn, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outWav], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  return r.code === 0;
}
