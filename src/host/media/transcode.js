/** Audio/video transcoding helpers: Whisper ASR wrapper (sherpa-onnx worker), WAV extraction, muxing. */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { abortError, throwIfAborted } from '../shared/abort.js';
import { StudyError } from '../shared/errors.js';
import { ensureWhisperModel, sherpaAvailable } from './whisper.js';
import { findFfmpeg, run } from './exec.js';

/**
 * Transcribe a 16 kHz mono WAV with local Whisper in a dedicated child process.
 * The worker is killed on abort/timeout because native sherpa decode is synchronous.
 * @param {string} audioPath
 * @param {string} outJson
 * @param {{ model?: string, language?: string, log?: (m: string) => void, signal?: AbortSignal, proxy?: string }} [opts]
 */
export async function asrTranscribe(audioPath, outJson, { model = 'small', language = 'zh', log = () => {}, signal, proxy = '' } = {}) {
  throwIfAborted(signal);
  if (!sherpaAvailable())
    throw new StudyError('ASR_UNAVAILABLE', '缺少 sherpa-onnx-node 原生模块（当前平台没有预编译构建）。请运行 pnpm install --frozen-lockfile 重新安装（本仓库强制 pnpm）。');
  await ensureWhisperModel(model, { log, signal, proxy });
  throwIfAborted(signal);
  const worker = join(import.meta.dirname, 'whisper-worker.js');
  log(`本地语音转写中（sherpa-onnx Whisper ${model} int8，CPU）...`);
  await fs.rm(outJson, { force: true }).catch(() => {});
  /** @type {{ code: number, stderr: string }} */
  const out = await new Promise((resolve) => {
    // Under DSH Desktop process.execPath is the Electron binary; ELECTRON_RUN_AS_NODE makes it run as plain Node.
    const child = spawn(process.execPath, [worker, audioPath, outJson, model, language, '4'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, 3600000);
    const onAbort = () => {
      try {
        child.kill();
      } catch {}
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stderr.on('data', (d) => {
      stderr = (stderr + d.toString()).slice(-8000);
    });
    child.on('error', (e) => {
      stderr += `\n${String(e?.message || e)}`;
    });
    child.on('close', (c) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        resolve({ code: -2, stderr });
        return;
      }
      resolve({ code: c ?? -1, stderr });
    });
  });
  if (signal?.aborted || out.code === -2) throw abortError();
  if (out.code !== 0) {
    const tail = out.stderr.split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 400);
    throw new StudyError('ASR_FAILED', `本地语音转写失败（退出码 ${out.code}）：${tail || '未知错误'}`);
  }
  const data = JSON.parse(await fs.readFile(outJson, 'utf8'));
  return data;
}

/** @param {string} audioPath @param {string} videoPath @param {string} outPath @param {{ log?: (m: string) => void, signal?: AbortSignal }} [opts] */
export async function muxAudioVideo(audioPath, videoPath, outPath, { log = () => {}, signal } = {}) {
  throwIfAborted(signal);
  const ff = findFfmpeg();
  log('ffmpeg 合并音视频为 mp4...');
  const r = await run(ff, ['-y', '-i', videoPath, '-i', audioPath, '-c', 'copy', '-map', '0:v:0', '-map', '1:a:0', '-shortest', outPath], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  if (r.code !== 0) return { ok: false, error: (r.stderr || '').slice(-400) };
  return { ok: true };
}

/** @param {string} ffmpegIn @param {string} outWav @param {{ signal?: AbortSignal }} [opts] */
export async function extractAudioWav(ffmpegIn, outWav, { signal } = {}) {
  throwIfAborted(signal);
  const ff = findFfmpeg();
  const r = await run(ff, ['-y', '-i', ffmpegIn, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outWav], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  return r.code === 0;
}
