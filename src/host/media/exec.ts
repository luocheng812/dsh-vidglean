/** External tool discovery and subprocess helpers: FFmpeg lookup and a cancellable spawn wrapper. */
import { spawn } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import * as store from '../library/store.ts';

export interface RunOptions {
  onLine?: ((chunk: string) => void) | undefined;
  timeoutMs?: number | undefined;
  cwd?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  aborted?: boolean | undefined;
}

export function findFfmpeg(): string {
  if (process.env['VIDGLEAN_FFMPEG'] && existsSync(process.env['VIDGLEAN_FFMPEG'])) return process.env['VIDGLEAN_FFMPEG'];
  const cands = [join(homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'), join(store.DATA_ROOT, 'bin', 'ffmpeg.exe')];
  for (const c of cands) if (existsSync(c)) return c;
  return 'ffmpeg';
}

/** yt-dlp rejects a bare command name for ffmpeg_location (it checks os.path.exists). */
function ffmpegLocation(): string {
  const ff = findFfmpeg();
  return existsSync(ff) ? ff : '';
}

/** Run a command to completion, capturing stdout/stderr and optionally streaming both. */
export function run(cmd: string, args: string[], { onLine, timeoutMs = 1800000, cwd, signal }: RunOptions = {}): Promise<RunResult> {
  return new Promise<RunResult>((resolve) => {
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '', aborted: true });
      return;
    }
    let child: ChildProcessByStdio<null, Readable, Readable>;
    try {
      child = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e: unknown) {
      resolve({ code: -1, stdout: '', stderr: String(e instanceof Error ? e.message : e) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (r: RunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const onAbort = () => {
      // Stop the child as soon as the caller cancels; the close event resolves the promise.
      try {
        child.kill();
      } catch {}
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      const s = d.toString();
      stdout += s;
      onLine?.(s);
    });
    child.stderr.on('data', (d: Buffer) => {
      const s = d.toString();
      stderr += s;
      if (stderr.length > 200000) stderr = stderr.slice(-100000);
      onLine?.(s);
    });
    child.on('error', (e: Error) => {
      finish({ code: -1, stdout, stderr: String(e.message || e), aborted: Boolean(signal?.aborted) });
    });
    child.on('close', (code: number | null) => {
      finish({ code: code ?? -1, stdout, stderr, aborted: Boolean(signal?.aborted) });
    });
  });
}
export { ffmpegLocation };
