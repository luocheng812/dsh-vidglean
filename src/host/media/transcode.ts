/** Audio/video transcoding helpers: Whisper ASR wrapper (sherpa-onnx worker), WAV extraction, muxing. */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { abortError, throwIfAborted } from '../shared/abort.ts';
import { StudyError } from '../shared/errors.ts';
import { ensureWhisperModel, sherpaAvailable } from './whisper.ts';
import { findFfmpeg, run } from './exec.ts';

/**
 * Transcribe a 16 kHz mono WAV with local Whisper in a dedicated child process.
 * The worker is killed on abort/timeout because native sherpa decode is synchronous.
 * @param {string} audioPath
 * @param {string} outJson
 * @param {{ model?: string, language?: string, log?: (m: string) => void, signal?: AbortSignal, proxy?: string }} [opts]
 * @param {{ sherpaAvailable?: typeof sherpaAvailable, ensureWhisperModel?: typeof ensureWhisperModel, spawn?: typeof spawn }} [deps] 测试可注入的依赖（缺省使用真实模块实现）
 */
export async function asrTranscribe(audioPath: any, outJson: any, { model = 'small', language = 'zh', log = () => {}, signal, proxy = '' }: any = {}, deps: any = {}) {
  const sherpaReady = deps.sherpaAvailable || sherpaAvailable;
  const ensureModel = deps.ensureWhisperModel || ensureWhisperModel;
  const spawnChild = deps.spawn || spawn;
  throwIfAborted(signal);
  if (!sherpaReady())
    throw new StudyError('ASR_UNAVAILABLE', '缺少 sherpa-onnx-node 原生模块（当前平台没有预编译构建）。请运行 pnpm install --frozen-lockfile 重新安装（本仓库强制 pnpm）。');
  await ensureModel(model, { log, signal, proxy });
  throwIfAborted(signal);
  const worker = join(import.meta.dirname, 'whisper-worker.js');
  log(`本地语音转写中（sherpa-onnx Whisper ${model} int8，CPU）...`);
  await fs.rm(outJson, { force: true }).catch(() => {});
  /** @type {{ code: number, stderr: string }} */
  const out = await new Promise<any>((resolve: any) => {
    // Under DSH Desktop process.execPath is the Electron binary; ELECTRON_RUN_AS_NODE makes it run as plain Node.
    const child = spawnChild(process.execPath, [worker, audioPath, outJson, model, language, '4'], {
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
    child.stderr.on('data', (d: any) => {
      stderr = (stderr + d.toString()).slice(-8000);
    });
    child.on('error', (e: any) => {
      stderr += `\n${String(e?.message || e)}`;
    });
    child.on('close', (c: any) => {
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

/**
 * @param {string} audioPath
 * @param {string} videoPath
 * @param {string} outPath
 * @param {{ log?: (m: string) => void, signal?: AbortSignal }} [opts]
 * @param {{ findFfmpeg?: typeof findFfmpeg, run?: typeof run }} [deps] 测试可注入的依赖（缺省使用真实模块实现）
 */
export async function muxAudioVideo(audioPath: any, videoPath: any, outPath: any, { log = () => {}, signal }: any = {}, deps: any = {}) {
  throwIfAborted(signal);
  const ff = (deps.findFfmpeg || findFfmpeg)();
  log('ffmpeg 合并音视频为 mp4...');
  const r = await (deps.run || run)(ff, ['-y', '-i', videoPath, '-i', audioPath, '-c', 'copy', '-map', '0:v:0', '-map', '1:a:0', '-shortest', outPath], {
    timeoutMs: 600000,
    signal,
  });
  if (r.aborted) throw abortError();
  if (r.code !== 0) return { ok: false, error: (r.stderr || '').slice(-400) };
  return { ok: true };
}

/**
 * @param {string} ffmpegIn
 * @param {string} outWav
 * @param {{ signal?: AbortSignal }} [opts]
 * @param {{ findFfmpeg?: typeof findFfmpeg, run?: typeof run }} [deps] 测试可注入的依赖（缺省使用真实模块实现）
 */
export async function extractAudioWav(ffmpegIn: any, outWav: any, { signal }: any = {}, deps: any = {}) {
  throwIfAborted(signal);
  const ff = (deps.findFfmpeg || findFfmpeg)();
  const r = await (deps.run || run)(ff, ['-y', '-i', ffmpegIn, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outWav], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  return r.code === 0;
}
