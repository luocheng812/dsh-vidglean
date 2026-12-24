/** Local embedding provider (Ollama) used by the knowledge-base semantic index. */
import { errorLike, StudyError } from '../shared/errors.ts';
import type { Settings } from '../shared/types.ts';

/** Minimal response shape accepted from fetch (lets tests inject a fake). */
export interface FetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** Minimal fetch signature accepted by the embedding helpers (lets tests inject a fake). */
export type FetchLike = (url: string, init?: RequestInit) => Promise<FetchResponse>;

/** On-disk embedding index schema (one JSON file per video under cache/embeddings/). */
export const EMBEDDING_SCHEMA = 'dsh-vidglean/embeddings@1';
/** Providers supported by the settings UI. `off` keeps search purely keyword-based (BM25). */
export const EMBEDDING_PROVIDERS = ['ollama', 'off'];
export const DEFAULT_EMBEDDING_BASE_URL = 'http://127.0.0.1:11434';
export const DEFAULT_EMBEDDING_MODEL = 'qwen3-embedding:0.6b';
/** Texts sent to one /api/embed request; Ollama handles small batches much faster than one call per chunk. */
export const EMBED_BATCH_SIZE = 16;
/** Bounded wait for one embedding request; a dead local Ollama should not stall the whole UI. */
export const EMBED_TIMEOUT_MS = 20000;
/** Bounded wait for the reachability probe shown in the KB status card. */
export const PROBE_TIMEOUT_MS = 1500;

export interface EmbeddingConfig {
  enabled: boolean;
  provider: 'ollama' | 'off';
  baseUrl: string;
  model: string;
}

/** The embedding-related settings fields; partial/old settings objects are accepted. */
export type EmbeddingSettings = Partial<Pick<Settings, 'embeddingProvider' | 'embeddingBaseUrl' | 'embeddingModel'>>;

/**
 * Normalize the embedding-related settings fields. A settings object without an explicit
 * `embeddingProvider` is treated as disabled — callers such as tests or old hosts pass partial
 * objects, while normalizeSettings() always materializes the default provider.
 */
export function embeddingConfig(settings: EmbeddingSettings | null | undefined): EmbeddingConfig {
  const raw: EmbeddingSettings = settings && typeof settings === 'object' ? settings : {};
  const configured = raw.embeddingProvider === 'ollama' ? 'ollama' : raw.embeddingProvider === 'off' ? 'off' : 'off';
  const baseUrl =
    String(raw.embeddingBaseUrl || DEFAULT_EMBEDDING_BASE_URL)
      .trim()
      .replace(/\/+$/, '') || DEFAULT_EMBEDDING_BASE_URL;
  const model = String(raw.embeddingModel || DEFAULT_EMBEDDING_MODEL).trim() || DEFAULT_EMBEDDING_MODEL;
  return { enabled: configured === 'ollama', provider: configured, baseUrl, model };
}

/** Build an AbortSignal that fires after `ms` and also follows the caller's signal. */
function timeoutSignal(ms: number, signal: AbortSignal | null | undefined): { signal: AbortSignal; cleanup(): void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  if (timer.unref) timer.unref();
  const onAbort = () => controller.abort();
  if (signal && typeof signal.addEventListener === 'function') {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', onAbort);
    },
  };
}

/** True when the caller's own signal (not our timeout) was aborted. */
function isCallerAbort(signal: AbortSignal | null | undefined): boolean {
  return Boolean(signal && signal.aborted);
}

/** Wrap a low-level failure in the stable EMBED_UNAVAILABLE code the UI can localize. */
function embeddingError(message: string, cause?: unknown): StudyError {
  const e = new StudyError('EMBED_UNAVAILABLE', message);
  const code = cause == null ? null : errorLike(cause).code;
  if (code) e.detailCode = String(code);
  return e;
}

export interface EmbedTextsOpts {
  baseUrl?: string | undefined;
  model?: string | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  fetchImpl?: FetchLike | undefined;
  batchSize?: number | undefined;
}

/** The JSON body of /api/embed (error responses carry error/message). */
interface EmbedPayload {
  embeddings?: unknown;
  error?: unknown;
  message?: unknown;
}

/** The JSON body of /api/tags. */
interface TagsPayload {
  models?: unknown;
}

/**
 * Embed a batch of texts through Ollama's native POST /api/embed endpoint.
 * Returns plain number[][] in the same order as `texts`.
 */
export async function embedTexts(texts: readonly unknown[], opts: EmbedTextsOpts = {}): Promise<number[][]> {
  const list = Array.isArray(texts) ? texts.map((x) => String(x ?? '')) : [];
  if (!list.length) return [];
  const baseUrl = String(opts.baseUrl || DEFAULT_EMBEDDING_BASE_URL).replace(/\/+$/, '');
  const model = String(opts.model || DEFAULT_EMBEDDING_MODEL);
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : EMBED_TIMEOUT_MS;
  const batchSize = Number(opts.batchSize) > 0 ? Math.trunc(Number(opts.batchSize)) : EMBED_BATCH_SIZE;
  const doFetch: FetchLike = opts.fetchImpl || globalThis.fetch;
  const out: number[][] = [];
  for (let start = 0; start < list.length; start += batchSize) {
    const input = list.slice(start, start + batchSize);
    const timed = timeoutSignal(timeoutMs, opts.signal);
    let res: FetchResponse | null = null;
    let payload: unknown = null;
    try {
      res = await doFetch(`${baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, input }),
        signal: timed.signal,
      });
      payload = await res.json().catch(() => null);
    } catch (e) {
      timed.cleanup();
      if (isCallerAbort(opts.signal)) throw errorLike(e).name === 'AbortError' ? e : Object.assign(new Error('操作已取消'), { name: 'AbortError', code: 'ABORTED' });
      throw embeddingError(`无法连接本地 embedding 服务（${baseUrl}）：${String(errorLike(e).message || e)}`);
    }
    timed.cleanup();
    if (!res || !res.ok) {
      const body = payload && typeof payload === 'object' ? (payload as EmbedPayload) : null;
      const detail = body && (body.error || body.message) ? String(body.error || body.message) : `HTTP ${res ? res.status : '?'}`;
      throw embeddingError(`embedding 服务返回错误：${detail}`);
    }
    const body = payload && typeof payload === 'object' ? (payload as EmbedPayload) : null;
    const vectors = body && Array.isArray(body.embeddings) ? body.embeddings : null;
    if (!vectors || vectors.length !== input.length) {
      throw embeddingError('embedding 服务返回的向量数量与输入不一致');
    }
    for (const vec of vectors) {
      if (!Array.isArray(vec) || !vec.length) throw embeddingError('embedding 服务返回了空向量');
      out.push(vec.map(Number));
    }
  }
  return out;
}

/** L2-normalize a numeric vector (returns a new array). Zero vectors stay zero. */
export function normalizeVector(vec: readonly number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += Number(v) * Number(v);
  const len = Math.sqrt(sum);
  if (!len) return vec.map(() => 0);
  return vec.map((v) => Number(v) / len);
}

/** Cosine similarity of two equal-length vectors (safe for un-normalized input). */
export function cosine(a: readonly number[], b: readonly number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const den = Math.sqrt(na) * Math.sqrt(nb);
  return den ? dot / den : 0;
}

/** Pack a numeric vector as a base64 little-endian Float32Array (half the size of a JSON float list). */
export function encodeVector(vec: readonly number[]): string {
  const arr = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) arr[i] = Number(vec[i]) || 0;
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64');
}

/** Unpack a base64 Float32Array vector produced by encodeVector(). Invalid input yields []. */
export function decodeVector(text: unknown): number[] {
  try {
    const buf = Buffer.from(String(text || ''), 'base64');
    if (!buf.length || buf.length % 4 !== 0) return [];
    const arr = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    return Array.from(arr);
  } catch {
    return [];
  }
}

export interface ProbeOpts {
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  fetchImpl?: FetchLike | undefined;
}

export interface ProbeResult {
  ok: boolean;
  reachable: boolean;
  modelInstalled: boolean;
  models?: string[];
  error: string;
  ms: number;
}

/** Quick reachability probe: GET /api/tags reports whether Ollama is up and the model is installed. */
export async function probeEmbedding(config: EmbeddingConfig | null | undefined, { signal, timeoutMs, fetchImpl }: ProbeOpts = {}): Promise<ProbeResult> {
  const cfg = config || embeddingConfig({});
  const started = Date.now();
  if (!cfg.enabled) return { ok: false, reachable: false, modelInstalled: false, error: 'disabled', ms: 0 };
  const doFetch: FetchLike = fetchImpl || globalThis.fetch;
  const timed = timeoutSignal(Number(timeoutMs) > 0 ? Number(timeoutMs) : PROBE_TIMEOUT_MS, signal);
  try {
    const res = await doFetch(`${cfg.baseUrl}/api/tags`, { method: 'GET', signal: timed.signal });
    const payload = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, reachable: false, modelInstalled: false, error: `HTTP ${res.status}`, ms: Date.now() - started };
    const body = payload && typeof payload === 'object' ? (payload as TagsPayload) : null;
    const rawModels = body && Array.isArray(body.models) ? body.models : [];
    const names = rawModels.map((entry) => {
      const m = entry && typeof entry === 'object' ? (entry as { name?: unknown; model?: unknown }) : null;
      return String(m?.name || m?.model || '');
    });
    const modelInstalled = names.includes(cfg.model) || names.some((n) => n === `${cfg.model}:latest` || n.split(':')[0] === cfg.model);
    return { ok: true, reachable: true, modelInstalled, models: names, error: '', ms: Date.now() - started };
  } catch (e) {
    return { ok: false, reachable: false, modelInstalled: false, error: String(errorLike(e).message || e), ms: Date.now() - started };
  } finally {
    timed.cleanup();
  }
}

/** Human-readable label of one embedding config (used by diagnostics/tests). */
export function embeddingLabel(config: Partial<EmbeddingConfig> | null | undefined): string {
  if (!config || !config.enabled) return 'off';
  return `${config.provider}:${config.model}`;
}
