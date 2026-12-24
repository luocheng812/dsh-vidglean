/** Audio/video transcoding helpers: Whisper ASR wrapper (sherpa-onnx worker), WAV extraction, muxing. */
import { spawn } from 'node:child_process';
import type { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { abortError, throwIfAborted } from '../shared/abort.ts';
import { StudyError } from '../shared/errors.ts';
import type { TranscriptSegment } from '../shared/types.ts';
import { ensureWhisperModel, sherpaAvailable } from './whisper.ts';
import { findFfmpeg, run } from './exec.ts';

export interface AsrOptions {
  model?: string | undefined;
  language?: string | undefined;
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
  proxy?: string | undefined;
}

export interface AsrResult {
  language?: string | undefined;
  duration?: number | undefined;
  segments: TranscriptSegment[];
}

/** The subset of a child process that the ASR wrapper uses (keeps test fakes assignable). */
interface WorkerChild extends EventEmitter {
  stderr: EventEmitter | null | undefined;
  kill(): void;
}

interface WorkerSpawnOptions {
  windowsHide?: boolean;
  stdio?: unknown;
  env?: Record<string, string | undefined>;
}

export interface AsrTranscribeDeps {
  sherpaAvailable?(...args: never[]): boolean;
  ensureWhisperModel?(model: string, opts: { log?: ((m: string) => void) | undefined; signal?: AbortSignal | undefined; proxy?: string | undefined }): Promise<unknown> | unknown;
  spawn?(cmd: string, args: string[], opts: WorkerSpawnOptions): WorkerChild;
}

function spawnWorker(cmd: string, args: string[], opts: WorkerSpawnOptions): WorkerChild {
  const stdio: ['ignore', 'pipe', 'pipe'] = ['ignore', 'pipe', 'pipe'];
  return spawn(cmd, args, { windowsHide: opts.windowsHide ?? true, stdio, env: opts.env });
}

/**
 * Transcribe a 16 kHz mono WAV with local Whisper in a dedicated child process.
 * The worker is killed on abort/timeout because native sherpa decode is synchronous.
 */
export async function asrTranscribe(
  audioPath: string,
  outJson: string,
  { model = 'small', language = 'zh', log = () => {}, signal, proxy = '' }: AsrOptions = {},
  deps: AsrTranscribeDeps = {}
): Promise<AsrResult> {
  const sherpaReady = deps.sherpaAvailable ?? sherpaAvailable;
  const ensureModel = deps.ensureWhisperModel ?? ensureWhisperModel;
  const spawnChild = deps.spawn ?? spawnWorker;
  throwIfAborted(signal);
  if (!sherpaReady())
    throw new StudyError('ASR_UNAVAILABLE', '缺少 sherpa-onnx-node 原生模块（当前平台没有预编译构建）。请运行 pnpm install --frozen-lockfile 重新安装（本仓库强制 pnpm）。');
  await ensureModel(model, { log, signal, proxy });
  throwIfAborted(signal);
  const worker = join(import.meta.dirname, 'whisper-worker.js');
  log(`本地语音转写中（sherpa-onnx Whisper ${model} int8，CPU）...`);
  await fs.rm(outJson, { force: true }).catch(() => {});
  const out = await new Promise<{ code: number; stderr: string }>((resolve) => {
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
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-8000);
    });
    child.on('error', (e: Error) => {
      stderr += `\n${String(e.message || e)}`;
    });
    child.on('close', (c: number | null) => {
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
  const data: unknown = JSON.parse(await fs.readFile(outJson, 'utf8'));
  return data as AsrResult;
}

export interface MuxOptions {
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface TranscodeRunResult {
  code: number;
  stdout: string;
  stderr: string;
  aborted?: boolean;
}

export interface TranscodeDeps {
  findFfmpeg?(): string;
  run?(ff: string, args: string[], opts: { timeoutMs?: number; signal?: AbortSignal | undefined }): Promise<TranscodeRunResult>;
}

export type MuxResult = { ok: true } | { ok: false; error: string };

/** Mux a separate audio track and video track into a copy-remuxed MP4. */
export async function muxAudioVideo(
  audioPath: string,
  videoPath: string,
  outPath: string,
  { log = () => {}, signal }: MuxOptions = {},
  deps: TranscodeDeps = {}
): Promise<MuxResult> {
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

/** Extract a 16 kHz mono s16le PCM WAV suitable for Whisper. */
export async function extractAudioWav(ffmpegIn: string, outWav: string, { signal }: { signal?: AbortSignal | undefined } = {}, deps: TranscodeDeps = {}): Promise<boolean> {
  throwIfAborted(signal);
  const ff = (deps.findFfmpeg || findFfmpeg)();
  const r = await (deps.run || run)(ff, ['-y', '-i', ffmpegIn, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outWav], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  return r.code === 0;
}
