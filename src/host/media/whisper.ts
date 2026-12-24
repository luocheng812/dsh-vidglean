/**
 * Local Whisper transcription in pure Node: sherpa-onnx-node (ONNX Runtime) + Whisper
 * ONNX int8 models + Silero VAD. Same native stack as DSH’s official local STT plugin.
 * No Python, no compiler: prebuilt N-API binaries come from sherpa-onnx-node optionalDeps.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import type { Agent } from 'node:http';
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { HttpsProxyAgent } from 'https-proxy-agent';
import * as store from '../library/store.ts';
import { abortError } from '../shared/abort.ts';
import type { TranscriptSegment } from '../shared/types.ts';

const nodeRequire = createRequire(import.meta.url);

export const SAMPLE_RATE = 16000;
const WINDOW = 512; // Silero VAD window at 16 kHz
const MAX_SEGMENT = 28; // Whisper hard limit is 30 s per decode; stay under it

/** Hugging Face base for model files (override with HF_ENDPOINT, e.g. a local mirror). */
function hfBase(): string {
  return (process.env['HF_ENDPOINT'] || 'https://huggingface.co').replace(/\/$/, '');
}

/** Pinned model files: exact size + SHA-256 (from the HF repositories LFS metadata). */
const SHARED_TOKENS_SHA = 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126';
const TOKENS_SIZE = 816730;

export interface WhisperFileSpec {
  name: string;
  size: number;
  sha256: string;
}

export interface WhisperModelSpec {
  encoder: WhisperFileSpec;
  decoder: WhisperFileSpec;
  tokens: WhisperFileSpec;
  [key: string]: WhisperFileSpec;
}

const MODELS = {
  tiny: {
    encoder: { name: 'tiny-encoder.int8.onnx', size: 12937772, sha256: 'd24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434' },
    decoder: { name: 'tiny-decoder.int8.onnx', size: 89855401, sha256: 'd2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925' },
    tokens: { name: 'tiny-tokens.txt', size: TOKENS_SIZE, sha256: SHARED_TOKENS_SHA },
  },
  base: {
    encoder: { name: 'base-encoder.int8.onnx', size: 29120534, sha256: '0b8fb1304b6109976038efff5ace81720e00386f3ff6b54ee8c75291ca0a1e11' },
    decoder: { name: 'base-decoder.int8.onnx', size: 130672026, sha256: '9759d217388a01b3a4c7c15533201067b48ae819c4daafc8624e64b9409dc02d' },
    tokens: { name: 'base-tokens.txt', size: TOKENS_SIZE, sha256: SHARED_TOKENS_SHA },
  },
  small: {
    encoder: { name: 'small-encoder.int8.onnx', size: 112442483, sha256: '4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9' },
    decoder: { name: 'small-decoder.int8.onnx', size: 262226114, sha256: 'acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee' },
    tokens: { name: 'small-tokens.txt', size: TOKENS_SIZE, sha256: SHARED_TOKENS_SHA },
  },
  medium: {
    encoder: { name: 'medium-encoder.int8.onnx', size: 374196283, sha256: '1c54582b4d829de0089f6cb63bbbdb3bf7555398bacaf855fbecf1a84dfd193e' },
    decoder: { name: 'medium-decoder.int8.onnx', size: 571059257, sha256: '595d00a338a365a7bfa0ca7f296cabc639583bef770ab6130df90f49a6412747' },
    tokens: { name: 'medium-tokens.txt', size: TOKENS_SIZE, sha256: SHARED_TOKENS_SHA },
  },
  'large-v3': {
    encoder: { name: 'large-v3-encoder.int8.onnx', size: 766671985, sha256: 'd531cf17248acc43e8c09b472a0877055e770877857a5332fc1304b36534ec85' },
    decoder: { name: 'large-v3-decoder.int8.onnx', size: 1008265203, sha256: 'ebc6bfd88e162a46cb3edee8a7e727e1dcbc65cabecb19e2573695e4d495e1af' },
    tokens: { name: 'large-v3-tokens.txt', size: TOKENS_SIZE, sha256: SHARED_TOKENS_SHA },
  },
} satisfies Record<string, WhisperModelSpec>;

export type WhisperModelId = 'tiny' | 'base' | 'small' | 'medium' | 'large-v3';

export const WHISPER_MODELS: Readonly<Record<WhisperModelId, WhisperModelSpec>> = Object.freeze(MODELS);

/** Look up a model spec by a caller-provided name (undefined when unsupported). */
function modelSpec(model: string): WhisperModelSpec | undefined {
  return (MODELS as Record<string, WhisperModelSpec | undefined>)[model];
}

const VAD = {
  name: 'silero_vad.onnx',
  size: 1807522,
  sha256: 'a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28',
};

/** Directory holding the ONNX Whisper model files for one model size. */
export function whisperModelDir(model: string = 'small'): string {
  return join(store.DATA_ROOT, 'models', `sherpa-onnx-whisper-${model}`);
}

/** Directory holding the Silero VAD model. */
export function whisperVadDir(): string {
  return join(store.DATA_ROOT, 'models', 'silero-vad');
}

/** Path to silero_vad.onnx. */
export function whisperVadPath(): string {
  return join(whisperVadDir(), 'silero_vad.onnx');
}

/** True when every model file for `model` plus the VAD model is present. */
export function whisperModelReady(model: string = 'small'): boolean {
  const m = modelSpec(model);
  if (!m) return false;
  const dir = whisperModelDir(model);
  for (const f of [m.encoder, m.decoder, m.tokens]) if (!existsSync(join(dir, f.name))) return false;
  return existsSync(whisperVadPath());
}

/** Whether the sherpa-onnx native addon can be loaded (installed for this platform). */
export function sherpaAvailable(): boolean {
  try {
    const s = nodeRequire('sherpa-onnx-node') as unknown as { OfflineRecognizer?: unknown; Vad?: unknown } | null | undefined;
    return Boolean(s && s.OfflineRecognizer && s.Vad);
  } catch {
    return false;
  }
}

/** Download URL for one file of a Whisper model repo; honours HF_ENDPOINT. */
export function modelUrl(model: string, file: string): string {
  return `${hfBase()}/csukuangfj/sherpa-onnx-whisper-${model}/resolve/main/${file}`;
}

/** Download URL for the pinned Silero VAD model; honours HF_ENDPOINT just like modelUrl. */
export function vadUrl(): string {
  return `${hfBase()}/csukuangfj/vad/resolve/main/silero_vad.onnx`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(abortError());
      },
      { once: true }
    );
  });
}

/** Minimal HTTP(S) GET returning the full body; follows redirects. */
function httpGet(url: string, headers: Record<string, string> = {}, agent: Agent | undefined, signal: AbortSignal | undefined): Promise<{ status: number; body: Buffer }> {
  const https = nodeRequire('node:https') as typeof import('node:https');
  const http = nodeRequire('node:http') as typeof import('node:http');
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.get(u, { headers, agent, signal }, (res) => {
      const loc = res.headers.location;
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && loc && loc !== url) {
        res.resume();
        httpGet(new URL(loc, url).toString(), headers, agent, signal).then(resolve, reject);
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

/** Fetch one byte range with retries; returns the exact bytes or throws. */
async function fetchRange(url: string, start: number, end: number, agent: Agent | undefined, signal?: AbortSignal): Promise<Buffer> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const r = await httpGet(url, { Range: `bytes=${start}-${end}` }, agent, signal);
      if (r.status !== 206 && r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const want = end - start + 1;
      if (r.status === 200) {
        if (start === 0 && r.body.length === want) return r.body;
        throw new Error(`server ignored Range (${r.body.length} bytes)`);
      }
      if (r.body.length !== want) throw new Error(`short range ${r.body.length}/${want}`);
      return r.body;
    } catch (e) {
      if (signal?.aborted) throw abortError();
      lastError = e;
      await sleep(1000 * attempt, signal);
    }
  }
  throw lastError;
}

async function sha256File(file: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const h = createHash('sha256');
    const s = createReadStream(file);
    s.on('data', (d: Buffer) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

const inflight = new Map<string, Promise<string>>();

/** Metadata pinned for one model file: exact size + SHA-256. */
export interface ModelMeta {
  size: number;
  sha256: string;
  label?: string | undefined;
}

export interface DownloadModelFileOpts {
  log?: ((m: string) => void) | undefined;
  proxy?: string | undefined;
  signal?: AbortSignal | undefined;
}

/**
 * Download one file with 4 MiB parallel Range requests, then verify size + SHA-256
 * before rename. A partial file left by an interrupted run is discarded and re-fetched.
 */
export async function downloadModelFile(url: string, dest: string, meta: ModelMeta, { log = () => {}, proxy = '', signal }: DownloadModelFileOpts = {}): Promise<string> {
  if (existsSync(dest)) {
    const st = await fs.stat(dest);
    if (st.size === meta.size && (await sha256File(dest)) === meta.sha256) return dest;
    await fs.rm(dest, { force: true });
  }
  const key = dest;
  const sharedDownload = inflight.get(key);
  if (sharedDownload) {
    // Reuse the shared download without inheriting the first caller's AbortSignal: cancelling
    // one ASR job must not fail another job that merely waits for the same model file.
    return waitShared(sharedDownload, signal);
  }
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (signal) {
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const p = (async () => {
    await fs.mkdir(join(dest, '..'), { recursive: true });
    const part = `${dest}.part`;
    let agent: Agent | undefined;
    if (proxy) {
      try {
        agent = new HttpsProxyAgent(proxy);
      } catch {}
    }
    const CHUNK = 4 * 1024 * 1024;
    const CONC = 8;
    const total = meta.size;
    const chunks = Math.ceil(total / CHUNK);
    log(`下载 ${meta.label || dest.split(/[\\/]/).pop()}（${(total / 1048576).toFixed(0)} MB）...`);
    const handle = await fs.open(part, 'w+');
    try {
      await handle.truncate(total);
      let next = 0;
      let done = 0;
      const worker = async () => {
        while (true) {
          const i = next++;
          if (i >= chunks) return;
          const start = i * CHUNK;
          const end = Math.min(total, start + CHUNK) - 1;
          const buf = await fetchRange(url, start, end, agent, ac.signal);
          await handle.write(buf, 0, buf.length, start);
          done++;
          if (done === chunks || done % 8 === 0) log(`  ${done}/${chunks} 块`);
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONC, chunks) }, () => worker()));
    } catch (e) {
      await handle.close().catch(() => {});
      await fs.rm(part, { force: true }).catch(() => {});
      throw e;
    }
    await handle.close();
    const got = await sha256File(part);
    if (got !== meta.sha256) {
      await fs.rm(part, { force: true });
      throw new Error(`模型文件校验失败：${meta.label || dest}（sha256 不匹配）`);
    }
    await fs.rename(part, dest);
    return dest;
  })().finally(() => {
    inflight.delete(key);
    if (signal) signal.removeEventListener('abort', onAbort);
  });
  inflight.set(key, p);
  return p;
}

/**
 * Await a shared download promise while observing THIS caller's AbortSignal (the download
 * itself keeps running for other subscribers).
 */
function waitShared<T>(shared: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return shared;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    shared.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      }
    );
  });
}

export interface EnsureWhisperModelOpts {
  log?: ((m: string) => void) | undefined;
  proxy?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface EnsureWhisperModelDeps {
  downloadModelFile?(url: string, dest: string, meta: ModelMeta, opts: DownloadModelFileOpts): Promise<unknown> | unknown;
}

export interface EnsureWhisperModelResult {
  modelDir: string;
  vadPath: string;
}

/**
 * Ensure the Whisper ONNX model for `model` and the Silero VAD model are present,
 * downloading/verifying any missing files.
 */
export async function ensureWhisperModel(
  model: string = 'small',
  { log = () => {}, proxy = '', signal }: EnsureWhisperModelOpts = {},
  deps: EnsureWhisperModelDeps = {}
): Promise<EnsureWhisperModelResult> {
  const m = modelSpec(model);
  if (!m) throw new Error(`不支持的转写模型：${model}`);
  const download = deps.downloadModelFile || downloadModelFile;
  const dir = whisperModelDir(model);
  const vadPath = whisperVadPath();
  for (const key of ['encoder', 'decoder', 'tokens'] as const) {
    const f = m[key];
    await download(modelUrl(model, f.name), join(dir, f.name), { size: f.size, sha256: f.sha256, label: f.name }, { log, proxy, signal });
  }
  await download(vadUrl(), vadPath, { size: VAD.size, sha256: VAD.sha256, label: VAD.name }, { log, proxy, signal });
  return { modelDir: dir, vadPath };
}

export interface Wav16k {
  samples: Float32Array;
  sampleRate: number;
  duration: number;
}

/**
 * Parse 16-bit mono 16 kHz PCM WAV (skipping extra chunks) into Float32Array samples.
 */
export function readWav16k(file: string): Wav16k {
  const buf = readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('不是 WAV 文件');
  let off = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let dataStart = -1;
  let dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = { format: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    } else if (id === 'data') {
      dataStart = off + 8;
      dataLen = Math.min(size, buf.length - dataStart);
      break;
    }
    off += 8 + size + (size & 1);
  }
  if (!fmt || dataStart < 0) throw new Error('WAV 缺少 fmt/data 块');
  if (fmt.format !== 1 || fmt.channels !== 1 || fmt.rate !== SAMPLE_RATE || fmt.bits !== 16) {
    throw new Error(`WAV 必须是 16 kHz 单声道 16-bit PCM（实际 ${fmt.rate}Hz ${fmt.channels}ch ${fmt.bits}bit）`);
  }
  const n = dataLen >> 1;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = buf.readInt16LE(dataStart + i * 2) / 32768;
  return { samples, sampleRate: SAMPLE_RATE, duration: n / SAMPLE_RATE };
}

/** Minimal structural view of the sherpa-onnx-node native API used below. */
interface SherpaResult {
  lang?: string | undefined;
  text?: string | undefined;
  segment_timestamps?: number[] | undefined;
  segment_durations?: number[] | undefined;
  segment_texts?: string[] | undefined;
}

interface SherpaStream {
  acceptWaveform(wave: { sampleRate: number; samples: Float32Array }): void;
}

interface SherpaRecognizer {
  createStream(): SherpaStream;
  decode(stream: SherpaStream): void;
  getResult(stream: SherpaStream): SherpaResult;
}

interface SherpaVadSegment {
  start: number;
  samples: Float32Array;
}

interface SherpaVad {
  reset(): void;
  isEmpty(): boolean;
  front(copy: boolean): SherpaVadSegment | undefined;
  pop(): void;
  acceptWaveform(samples: Float32Array): void;
  flush(): void;
}

interface SherpaModule {
  OfflineRecognizer: new (config: unknown) => SherpaRecognizer;
  Vad: new (config: unknown, bufferSeconds: number) => SherpaVad;
}

export interface TranscribeWavOptions {
  model?: string | undefined;
  language?: string | undefined;
  numThreads?: number | undefined;
}

export interface TranscribeWavDeps {
  /** Injectable native loader (defaults to require('sherpa-onnx-node')). */
  loadSherpa?: () => unknown;
}

export interface TranscribeWavResult {
  language: string;
  duration: number;
  segments: TranscriptSegment[];
}

/**
 * Transcribe a 16 kHz mono WAV with sherpa-onnx Whisper + Silero VAD.
 * The native decode is synchronous: call this from the dedicated worker process, not the host.
 */
export function transcribeWav(wavPath: string, { model = 'small', language = 'zh', numThreads = 4 }: TranscribeWavOptions = {}, deps: TranscribeWavDeps = {}): TranscribeWavResult {
  if (!modelSpec(model)) throw new Error(`不支持的转写模型：${model}`);
  const sherpa = (deps.loadSherpa || (() => nodeRequire('sherpa-onnx-node')))() as unknown as SherpaModule;
  const dir = whisperModelDir(model);
  const lang = language && language !== 'auto' ? language : '';
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      whisper: {
        encoder: join(dir, `${model}-encoder.int8.onnx`),
        decoder: join(dir, `${model}-decoder.int8.onnx`),
        language: lang,
        task: 'transcribe',
        enableSegmentTimestamps: 1, // required for segment_timestamps/durations/texts
      },
      tokens: join(dir, `${model}-tokens.txt`),
      numThreads,
      provider: 'cpu',
      debug: 0,
    },
  });
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: whisperVadPath(),
        threshold: 0.5,
        minSilenceDuration: 0.4,
        minSpeechDuration: 0.25,
        maxSpeechDuration: MAX_SEGMENT,
        windowSize: WINDOW,
      },
      sampleRate: SAMPLE_RATE,
      numThreads: 1,
      provider: 'cpu',
      debug: 0,
    },
    MAX_SEGMENT + 3
  );
  const { samples } = readWav16k(wavPath);
  const duration = samples.length / SAMPLE_RATE;
  interface WorkingSegment extends TranscriptSegment {
    chunkEnd: number;
  }
  const segments: WorkingSegment[] = [];
  let detected = '';
  vad.reset();
  const decodeSpeech = (speechSamples: Float32Array, startSec: number, endSec: number) => {
    const stream = recognizer.createStream();
    stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples: speechSamples });
    recognizer.decode(stream);
    const res = recognizer.getResult(stream);
    if (res?.lang && !detected) detected = String(res.lang);
    const sTs = res.segment_timestamps || [];
    const sDur = res.segment_durations || [];
    const sTxt = res.segment_texts || [];
    if (sTxt.length > 0) {
      for (let i = 0; i < sTxt.length; i++) {
        const text = String(sTxt[i] || '').trim();
        if (!text) continue;
        const segStart = startSec + (sTs[i] ?? 0);
        const segEnd = Math.min(endSec, segStart + (sDur[i] ?? Math.max(0, endSec - segStart)));
        segments.push({ start: +segStart.toFixed(2), end: +segEnd.toFixed(2), text, chunkEnd: +endSec.toFixed(2) });
      }
    } else if (res.text?.trim()) {
      segments.push({ start: +startSec.toFixed(2), end: +endSec.toFixed(2), text: res.text.trim(), chunkEnd: +endSec.toFixed(2) });
    }
  };
  const drain = () => {
    while (!vad.isEmpty()) {
      const seg = vad.front(false); // false = copy native buffer (Electron/V8 memory cage safe)
      if (!seg) break;
      const startSec = seg.start / SAMPLE_RATE;
      decodeSpeech(seg.samples, startSec, startSec + seg.samples.length / SAMPLE_RATE);
      vad.pop();
    }
  };
  for (let offset = 0; offset < samples.length; offset += WINDOW) {
    vad.acceptWaveform(samples.subarray(offset, Math.min(samples.length, offset + WINDOW)));
    drain();
  }
  vad.flush();
  drain();
  segments.sort((a, b) => a.start - b.start);
  // sherpa quirk: a decode window ending on a start-timestamp token yields a zero-length final segment.
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (!s) continue;
    if (s.end <= s.start) {
      const next = segments[i + 1];
      s.end = next && next.start > s.start && next.start <= s.chunkEnd ? next.start : Math.max(s.start + 0.01, s.chunkEnd);
    }
    delete (s as Partial<WorkingSegment>).chunkEnd;
    s.start = +s.start.toFixed(2);
    s.end = +s.end.toFixed(2);
  }
  return { language: detected || (language === 'auto' ? '' : language), duration: +duration.toFixed(3), segments };
}
