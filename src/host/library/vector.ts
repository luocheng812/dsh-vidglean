/** Knowledge-base retrieval: chunk builder, Ollama embedding index, hybrid (semantic + lexical) search.
 *
 * Two index layers live under <DATA_ROOT>/cache/:
 *   search-index.json   BM25 token cache built by library/knowledge.js (always available)
 *   embeddings/<id>.json  per-video chunks with one base64 Float32 vector each (built on demand)
 * The embedding index is derived data: deleting it never loses a user artefact and the next
 * reindex rebuilds only chunks whose content hash changed.
 */
import { createHash } from 'node:crypto';
import { promises as fs, type Dirent } from 'node:fs';
import { join } from 'node:path';
import type { Card, LoadedVideo, Notes, QuizItem, SummaryFile, Transcript, TranscriptSegment, VideoMeta, VideoSummary } from '../shared/types.ts';
import * as store from './store.ts';
import { metaKnowledge } from './knowledge.ts';
import { tokenize, tokenizeIndex } from '../shared/text.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { mapLimit } from '../shared/map-limit.ts';
import { StudyError, errorLike } from '../shared/errors.ts';
import { EMBEDDING_SCHEMA, embeddingConfig, embedTexts, encodeVector, decodeVector, normalizeVector, cosine, probeEmbedding } from '../ai/embeddings.ts';
import type { EmbeddingConfig, EmbeddingSettings, FetchLike, ProbeResult } from '../ai/embeddings.ts';

export const EMBED_DIR = join(store.DATA_ROOT, 'cache', 'embeddings');
export const EMBEDDING_INDEX_SCHEMA = EMBEDDING_SCHEMA;
/** Character budget of one transcript window (roughly 2-4 spoken sentences). */
export const TRANSCRIPT_CHUNK_CHARS = 420;
/** Hard cap for a single chunk text (cards/quiz/summary may be long). */
export const CHUNK_TEXT_MAX = 800;
/** Chunk kinds, used as UI labels and for the cross-video transcript filter. */
export type ChunkKind = 'transcript' | 'notes' | 'concept' | 'card' | 'quiz' | 'summary' | 'meta';
export const CHUNK_KINDS: ChunkKind[] = ['transcript', 'notes', 'concept', 'card', 'quiz', 'summary', 'meta'];

/** One retrieval chunk built from a loaded video. */
export interface Chunk {
  id: string;
  kind: ChunkKind;
  start: number;
  end: number;
  text: string;
  hash: string;
}

/** One chunk of the persisted embedding index: a Chunk plus its base64 Float32 vector. */
export interface EmbeddingIndexChunk {
  id: string;
  kind: string;
  start: number;
  end: number;
  text: string;
  hash: string;
  vec: string;
}

/** Per-video persisted embedding index (cache/embeddings/<id>.json). */
export interface EmbeddingIndex {
  schema: string;
  id: string;
  model: string;
  dim: number;
  updatedAt: string;
  chunks: EmbeddingIndexChunk[];
}

/** The video slices buildChunks() reads (all optional: malformed/partial input is tolerated). */
export interface ChunkSource {
  meta?: VideoMeta | null | undefined;
  transcript?: Transcript | null | undefined;
  notes?: Notes | null | undefined;
  cards?: Card[] | null | undefined;
  quiz?: QuizItem[] | null | undefined;
  summary?: SummaryFile | null | undefined;
}

/** The meta fields embeddingInput() uses for title context. */
export interface EmbeddingInputMeta {
  id?: unknown;
  title?: unknown;
}

/** One entry of the in-process parsed-index cache. */
interface EmbedCacheEntry {
  sig: string;
  doc: EmbeddingIndex;
}

/** Options for ensureEmbeddings(). */
export interface EnsureEmbeddingsOptions {
  settings?: EmbeddingSettings | null | undefined;
  ids?: string[] | null | undefined;
  force?: boolean | undefined;
  signal?: AbortSignal | undefined;
  log?: ((m: string) => void) | undefined;
  onProgress?: ((p: { mode: 'measured'; phase: string; phaseKey: string; current: number; total: number }) => void) | undefined;
  fetchImpl?: FetchLike | undefined;
  embedFn?: typeof embedTexts | undefined;
}

/** Per-video summary returned by ensureEmbeddings(). */
export interface EmbeddingVideoResult {
  id: string;
  title: string;
  chunks: number;
  embedded: number;
  reused: number;
}

/** Result of ensureEmbeddings(). */
export interface EnsureEmbeddingsResult {
  provider: string;
  model: string;
  dim: number;
  videos: EmbeddingVideoResult[];
  chunks: number;
  embedded: number;
  reused: number;
  orphansRemoved: number;
}

/** Options for retrieval requests (hybridSearch and semanticChunkScores). */
export interface RetrievalFilterOptions {
  signal?: AbortSignal | undefined;
  fetchImpl?: FetchLike | undefined;
  platform?: string | undefined;
  tag?: string | undefined;
  collection?: string | undefined;
}

export type RequestedSearchMode = 'auto' | 'semantic' | 'keyword';
export type ResolvedSearchMode = 'keyword' | 'semantic' | 'hybrid';

/** Options for hybridSearch(). */
export interface HybridSearchOptions extends RetrievalFilterOptions {
  settings?: EmbeddingSettings | null | undefined;
  mode?: string | undefined;
  limit?: number | undefined;
}

/** A chunk candidate with optional semantic and lexical scores during fusion. */
export interface RankedChunk {
  id: string;
  kind: string;
  start: number;
  end: number;
  text: string;
  semantic?: number | undefined;
  lexical?: number | undefined;
}

/** One ranked chunk hit returned by hybridSearch(). */
export interface HybridHit {
  id: string;
  title: string;
  platform: string;
  author: string;
  duration: number;
  url: string;
  kind: string;
  start: number;
  end: number;
  text: string;
  score: number;
  semantic: number | null;
  lexical: number | null;
}

/** Result of hybridSearch(). */
export interface HybridSearchResult {
  hits: HybridHit[];
  mode: ResolvedSearchMode;
  requestedMode: RequestedSearchMode;
  degraded: boolean;
  reason: string;
  tookMs: number;
  stats: { chunks: number; videos: number; provider: string; model: string } | IndexStats;
}

/** Counts + config summary (no embedding probe). */
export interface IndexStats {
  indexes: number;
  model: string;
  provider: string;
}

/** Options for retrieveSemanticSources(). */
export interface RetrieveSemanticOptions {
  settings?: EmbeddingSettings | null | undefined;
  topK?: number | undefined;
  perVideo?: number | undefined;
  maxChars?: number | undefined;
  minScore?: number | undefined;
  platform?: string | undefined;
  tag?: string | undefined;
  collection?: string | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((p: { current: number; total: number }) => void) | undefined;
  fetchImpl?: FetchLike | undefined;
}

/** One transcript chunk hit (vector component) before per-video aggregation. */
export interface SemanticVideoHit {
  start: number;
  end: number;
  text: string;
  score: number;
}

/** One selected transcript segment of a semantic source (with its vector score). */
export interface PickedSegment extends SemanticVideoHit {
  vector: number;
}

/** Options for kbStatus(). */
export interface KbStatusOptions {
  settings?: EmbeddingSettings | null | undefined;
  probe?: boolean | undefined;
  fetchImpl?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
}

/** Per-video index coverage row of kbStatus(). */
export interface KbVideoStatus {
  id: string;
  title: string;
  platform: string;
  chunks: number;
  embedded: number;
  model: string;
  modelMatch: boolean;
  dim: number;
  updatedAt: string;
  indexed: boolean;
  bytes: number;
}

/** The kbStatus() payload. */
export interface KbStatus {
  schema: string;
  provider: string;
  enabled: boolean;
  model: string;
  baseUrl: string;
  dim: number;
  probe: ProbeResult;
  ready: boolean;
  totals: { videos: number; indexedVideos: number; chunks: number; embedded: number; missing: number; bytes: number };
  needsReindex: string[];
  videos: KbVideoStatus[];
  paths: { dataRoot: string; library: string; embeddings: string; searchIndex: string };
  updatedAt: string;
}

function cleanText(s: unknown) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}
function shortHash(text: unknown) {
  return createHash('sha1').update(String(text)).digest('hex').slice(0, 16);
}
function clampText(text: unknown, max: number = CHUNK_TEXT_MAX) {
  const s = cleanText(text);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
function secOf(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Build the retrieval chunks of one loaded video. Deterministic ids (kind-index) make a
 * persisted index reusable: only chunks whose content hash changed are re-embedded.
 */
export function buildChunks(video: ChunkSource | null | undefined): Chunk[] {
  const meta = video?.meta;
  const out: Chunk[] = [];
  const add = (kind: ChunkKind, start: unknown, end: unknown, text: unknown) => {
    const body = clampText(text);
    if (body.length < 2) return;
    const boundedStart = secOf(start);
    const boundedEnd = Math.max(boundedStart, secOf(end) || boundedStart);
    out.push({ id: `${kind}-${out.length}`, kind, start: boundedStart, end: boundedEnd, text: body, hash: '' });
  };
  // 1) Transcript windows: consecutive segments merged up to the char budget, keeping the
  //    first start and last end so a hit can jump to (and cite) the right moment.
  const transcript = video?.transcript;
  const segs: TranscriptSegment[] = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  let buf = '';
  let winStart: number | null = null;
  let winEnd = 0;
  const flush = () => {
    if (buf.trim()) add('transcript', winStart, winEnd, buf);
    buf = '';
    winStart = null;
    winEnd = 0;
  };
  for (const seg of segs) {
    const text = cleanText(seg?.text);
    if (!text) continue;
    const s = secOf(seg?.start);
    const e = Math.max(s, secOf(seg?.end) || s);
    if (buf && buf.length + text.length > TRANSCRIPT_CHUNK_CHARS) flush();
    if (winStart === null) winStart = s;
    winEnd = Math.max(winEnd, e);
    buf = buf ? `${buf} ${text}` : text;
  }
  flush();
  // 2) Structured study artefacts: notes chapters / points / concepts / formulas / takeaways.
  const notes = video?.notes && typeof video.notes === 'object' ? video.notes : null;
  if (notes) {
    if (notes.overview) add('notes', 0, 0, `概述：${notes.overview}`);
    for (const ch of Array.isArray(notes.chapters) ? notes.chapters : []) {
      const chStart = secOf(ch?.start);
      if (ch?.title || ch?.summary) add('notes', chStart, chStart, `${ch?.title || ''}${ch?.summary ? `：${ch.summary}` : ''}`);
      for (const p of Array.isArray(ch?.points) ? ch.points : []) {
        const ev = Array.isArray(p?.evidence) && p.evidence[0] ? p.evidence[0] : null;
        const t0 = ev && Number.isFinite(Number(ev.t)) ? secOf(ev.t) : chStart;
        add('notes', t0, t0, `${ch?.title ? `[${ch.title}] ` : ''}${p?.title || ''}${p?.detail ? `：${p.detail}` : ''}`);
      }
    }
    for (const c of Array.isArray(notes.concepts) ? notes.concepts : []) {
      if (c?.term) add('concept', c?.t, c?.t, `${c.term}：${c.meaning || ''}`);
    }
    for (const f of Array.isArray(notes.formulas) ? notes.formulas : []) {
      if (f?.name || f?.value) add('notes', f?.t, f?.t, `公式 ${f?.name || ''}：${f?.value || ''}${f?.note ? `（${f.note}）` : ''}`);
    }
    if (Array.isArray(notes.tips) && notes.tips.length) add('notes', 0, 0, `易错点与提醒：${notes.tips.join('；')}`);
    if (Array.isArray(notes.takeaways) && notes.takeaways.length) add('notes', 0, 0, `核心收获：${notes.takeaways.join('；')}`);
  }
  // 3) Flashcards, quiz questions and the free-form AI summary.
  const cards = video?.cards;
  for (const c of Array.isArray(cards) ? cards : []) {
    if (c?.q) add('card', c?.t, c?.t, `问：${c.q} 答：${c.a || ''}${c.tag ? `（${c.tag}）` : ''}`);
  }
  const quiz = video?.quiz;
  for (const q of Array.isArray(quiz) ? quiz : []) {
    if (!q?.q) continue;
    const opts = Array.isArray(q.options) ? ` 选项：${q.options.join(' / ')}` : '';
    add('quiz', q?.t, q?.t, `题：${q.q}${opts} 答案：${q.answer || ''}${q.explain ? ` 解析：${q.explain}` : ''}`);
  }
  const summaryText = cleanText(video?.summary?.text);
  if (summaryText) {
    // Split on paragraph boundaries; a long paragraph is cut at the hard cap.
    let acc = '';
    const flushSummary = () => {
      if (acc.trim()) add('summary', 0, 0, acc);
      acc = '';
    };
    for (const para of summaryText.split(/\n{2,}|(?<=\n)/)) {
      const p = cleanText(para);
      if (!p) continue;
      if (acc && acc.length + p.length > TRANSCRIPT_CHUNK_CHARS) flushSummary();
      acc = acc ? `${acc} ${p}` : p;
    }
    flushSummary();
  }
  // 4) A small meta chunk: title / author / description / tags help topical queries.
  const desc = cleanText(meta?.desc);
  const tags = Array.isArray(meta?.tags) ? meta.tags.join('、') : '';
  add('meta', 0, 0, `视频：${meta?.title || meta?.id || ''}${meta?.author ? ` 作者：${meta.author}` : ''}${tags ? ` 标签：${tags}` : ''}${desc ? ` 简介：${desc}` : ''}`);
  // Hash the exact text that will be embedded (title + kind + content), so a title edit
  // invalidates the chunk's vector even though the body stayed the same.
  for (const c of out) c.hash = shortHash(embeddingInput(meta, c));
  return out;
}

/** Text actually sent to the embedding model: title/kind context + chunk body. */
export function embeddingInput(meta: EmbeddingInputMeta | null | undefined, chunk: Pick<Chunk, 'kind' | 'text'>) {
  return `${cleanText(meta?.title || meta?.id || '')} · ${chunk.kind}\n${chunk.text}`;
}

/** Per-video embedding index path. */
export function embeddingFile(id: string | number | null | undefined) {
  return join(EMBED_DIR, `${store.safeId(id)}.json`);
}

/** Accept only an object with the current schema and a chunks array (anything else is corrupt). */
function asEmbeddingIndex(raw: unknown): EmbeddingIndex | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const doc = raw as { schema?: unknown; chunks?: unknown };
  return doc.schema === EMBEDDING_SCHEMA && Array.isArray(doc.chunks) ? (raw as EmbeddingIndex) : null;
}

/** Read one persisted embedding index (null when absent/corrupt/wrong schema). Uses the same stat-validated cache as the KB listings. */
export async function loadEmbeddingIndex(id: string | number | null | undefined): Promise<EmbeddingIndex | null> {
  const name = `${store.safeId(id)}.json`;
  const file = embeddingFile(id);
  try {
    const st = await fs.stat(file);
    const sig = `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
    const hit = embedCache.get(name);
    if (hit && hit.sig === sig) {
      embedCacheHits += 1;
      return hit.doc;
    }
    embedCacheLoads += 1;
    const doc: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    const valid = asEmbeddingIndex(doc);
    bumpEmbedCache(name, valid ? { sig, doc: valid } : null);
    return valid;
  } catch {
    embedCache.delete(name);
    return null;
  }
}

/**
 * In-process cache of parsed embedding indexes (file name -> { sig, doc }). Embedding payloads are
 * large (base64 Float32 per chunk); re-reading + JSON.parse on every KB search/ask adds up as the
 * library grows. Each entry is validated against the file's size/mtime/ctime/inode signature, so
 * atomic rewrites (new inode/ctime), external edits, deletions and rebuilds are picked up without
 * an explicit invalidate. Bounded so memory stays proportional to the most recently read indexes.
 */
const embedCache = new Map<string, EmbedCacheEntry>();
const EMBED_CACHE_MAX = 500;
let embedCacheLoads = 0;
let embedCacheHits = 0;

function bumpEmbedCache(name: string, entry: EmbedCacheEntry | null) {
  embedCache.delete(name);
  if (entry) embedCache.set(name, entry);
  while (embedCache.size > EMBED_CACHE_MAX) {
    const oldest = embedCache.keys().next().value;
    if (oldest === undefined) break;
    embedCache.delete(oldest);
  }
}

/** Drop parsed embedding indexes from memory (normal invalidation is stat-signature based). */
export function clearEmbeddingIndexCache() {
  embedCache.clear();
}

export function embeddingCacheStats() {
  return { size: embedCache.size, loads: embedCacheLoads, hits: embedCacheHits };
}

async function listEmbeddingIndexes(): Promise<EmbeddingIndex[]> {
  let names: string[] = [];
  try {
    names = (await fs.readdir(EMBED_DIR)).filter((n) => n.endsWith('.json'));
  } catch {
    if (embedCache.size) embedCache.clear();
    return [];
  }
  // Drop cached documents for files that no longer exist.
  if (embedCache.size) {
    const present = new Set(names);
    for (const name of [...embedCache.keys()]) if (!present.has(name)) embedCache.delete(name);
  }
  const docs = await mapLimit(names, 8, async (name: string): Promise<EmbeddingIndex | null> => {
    const file = join(EMBED_DIR, name);
    try {
      const st = await fs.stat(file);
      const sig = `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
      const hit = embedCache.get(name);
      if (hit && hit.sig === sig) {
        embedCacheHits += 1;
        return hit.doc;
      }
      embedCacheLoads += 1;
      const doc: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
      const valid = asEmbeddingIndex(doc);
      bumpEmbedCache(name, valid ? { sig, doc: valid } : null);
      return valid;
    } catch {
      embedCache.delete(name);
      return null;
    }
  });
  return docs.filter((d): d is EmbeddingIndex => d !== null);
}

/** Remove the derived embedding index of one video (called when the video itself is deleted). */
export async function removeEmbeddingIndex(id: string | number | null | undefined) {
  try {
    const safe = store.safeId(id);
    await fs.rm(embeddingFile(safe), { force: true });
    embedCache.delete(`${safe}.json`);
    return true;
  } catch {
    return false;
  }
}
/** Save one index atomically (pretty JSON is fine: the float payload is base64, not a JSON array). */
async function saveEmbeddingIndex(id: string | number | null | undefined, doc: EmbeddingIndex) {
  await fs.mkdir(EMBED_DIR, { recursive: true });
  await store.atomicWrite(embeddingFile(id), JSON.stringify(doc));
  embedCache.delete(`${store.safeId(id)}.json`);
}

/**
 * Remove derived embedding indexes whose video no longer exists in the library (orphans left by
 * pre-fix deletes, crashes or manual folder removal). Only touches cache/embeddings/*.json.
 * @returns {Promise<{removed:number, files:string[]}>}
 */
export async function pruneOrphanEmbeddingIndexes(): Promise<{ removed: number; files: string[] }> {
  let names: string[] = [];
  try {
    names = (await fs.readdir(EMBED_DIR)).filter((n) => n.endsWith('.json'));
  } catch {
    return { removed: 0, files: [] };
  }
  if (!names.length) return { removed: 0, files: [] };
  // Base liveness on library DIRECTORY names, not listVideos(): a directory whose meta.json is
  // missing/unreadable (crash mid-import, manual edit) is still a live video; listVideos skips
  // dirs without meta, so using it could delete a valid index for a still-present video.
  let dirs: Dirent[] | null = null;
  try {
    dirs = await fs.readdir(store.LIB_DIR, { withFileTypes: true });
  } catch {
    // Library unreadable (moved / transient IO error): cannot tell orphans from live videos.
    return { removed: 0, files: [] };
  }
  if (!dirs) return { removed: 0, files: [] };
  const live: Set<string> = new Set();
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    live.add(d.name);
    try {
      live.add(store.safeId(d.name));
    } catch {}
  }
  const removed: string[] = [];
  for (const name of names) {
    const id = name.slice(0, -'.json'.length);
    if (live.has(id)) continue;
    try {
      await fs.rm(join(EMBED_DIR, name), { force: true });
      embedCache.delete(name);
      removed.push(name);
    } catch {}
  }
  return { removed: removed.length, files: removed };
}
/** Read everything needed to chunk a video: meta + transcript/notes/summary/cards/quiz. */
export async function loadVideoForIndex(id: string): Promise<LoadedVideo | null> {
  const data = await store.loadVideo(id);
  if (!data || !data.meta) return null;
  return { ...data, quiz: Array.isArray(data.quiz) ? data.quiz : [] };
}

/**
 * Embed any missing/changed chunks for the selected videos and persist per-video indexes.
 * `force` re-embeds every chunk (e.g. after switching embedding models). A model mismatch
 * invalidates the whole video's vectors regardless of hash.
 */
export async function ensureEmbeddings(opts: EnsureEmbeddingsOptions = {}): Promise<EnsureEmbeddingsResult> {
  const cfg: EmbeddingConfig = embeddingConfig(opts.settings);
  if (!cfg.enabled) throw new StudyError('EMBED_DISABLED', '没有启用 embedding 服务：请在知识库的「检索设置」中选择 Ollama。');
  throwIfAborted(opts.signal);
  const all = await store.listVideos();
  const want = Array.isArray(opts.ids) && opts.ids.length ? new Set(opts.ids.map((x: unknown) => String(x))) : null;
  // A full rebuild (no ids filter) also drops derived indexes whose video is gone.
  let orphansRemoved = 0;
  if (!want) orphansRemoved = (await pruneOrphanEmbeddingIndexes()).removed;
  const targets = all.filter((v) => !want || want.has(v.id));
  const embedFn = opts.embedFn || embedTexts;
  const videos: EmbeddingVideoResult[] = [];
  let totalChunks = 0;
  let totalEmbedded = 0;
  let totalReused = 0;
  let dim = 0;
  for (let i = 0; i < targets.length; i++) {
    throwIfAborted(opts.signal);
    const summary = targets[i]!;
    opts.onProgress?.({ mode: 'measured', phase: '构建检索索引', phaseKey: 'progress.phase.reindex', current: i + 1, total: targets.length });
    const video = await loadVideoForIndex(summary.id);
    if (!video) continue;
    const chunks = buildChunks(video);
    const prev = await loadEmbeddingIndex(summary.id);
    const sameModel = Boolean(prev && prev.model === cfg.model && prev.schema === EMBEDDING_SCHEMA);
    const prevById = new Map<string, EmbeddingIndexChunk>(sameModel && prev ? prev.chunks.filter((c) => c && c.id).map((c) => [c.id, c] as [string, EmbeddingIndexChunk]) : []);
    const pending: Chunk[] = [];
    const kept = new Map<string, number[]>();
    for (const c of chunks) {
      const old = !opts.force && prevById.get(c.id);
      const vec = old && old.hash === c.hash && typeof old.vec === 'string' ? decodeVector(old.vec) : [];
      if (vec.length) kept.set(c.id, vec);
      else pending.push(c);
    }
    let embeddedHere = 0;
    if (pending.length) {
      opts.log?.(`${summary.title || summary.id}：嵌入 ${pending.length} / ${chunks.length} 个片段`);
      const vectors = await embedFn(
        pending.map((c) => embeddingInput(video.meta, c)),
        {
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          signal: opts.signal,
          fetchImpl: opts.fetchImpl,
        }
      );
      throwIfAborted(opts.signal);
      for (let j = 0; j < pending.length; j++) {
        const chunk = pending[j];
        const vector = vectors[j];
        if (!chunk || !Array.isArray(vector) || !vector.length) continue;
        kept.set(chunk.id, normalizeVector(vector));
        embeddedHere++;
      }
    }
    const firstKept = kept.size ? Array.from(kept.values())[0] : undefined;
    const dimHere = firstKept ? firstKept.length : Number(prev?.dim) || 0;
    if (dimHere) dim = dimHere;
    const prevChunks = new Map<string, EmbeddingIndexChunk>((prev?.chunks || []).filter((c) => c && c.id).map((c) => [c.id, c] as [string, EmbeddingIndexChunk]));
    const nextChunks: EmbeddingIndexChunk[] = chunks.map((c) => {
      const vec = kept.get(c.id);
      const old = prevChunks.get(c.id);
      if (vec) return { id: c.id, kind: c.kind, start: c.start, end: c.end, text: c.text, hash: c.hash, vec: encodeVector(vec) };
      // Unchanged chunk whose vector is still valid under this model: keep the old payload.
      if (old && old.hash === c.hash && typeof old.vec === 'string') return { ...old, text: c.text, start: c.start, end: c.end, kind: c.kind };
      return { id: c.id, kind: c.kind, start: c.start, end: c.end, text: c.text, hash: c.hash, vec: '' };
    });
    const changed = embeddedHere > 0 || !prev || prev.model !== cfg.model || prev.chunks.length !== nextChunks.length;
    if (changed) {
      await saveEmbeddingIndex(summary.id, {
        schema: EMBEDDING_SCHEMA,
        id: summary.id,
        model: cfg.model,
        dim: dimHere,
        updatedAt: new Date().toISOString(),
        chunks: nextChunks,
      });
    }
    totalChunks += chunks.length;
    totalEmbedded += embeddedHere;
    totalReused += chunks.length - embeddedHere;
    videos.push({ id: summary.id, title: summary.title || summary.id, chunks: chunks.length, embedded: embeddedHere, reused: chunks.length - embeddedHere });
  }
  return { provider: 'ollama', model: cfg.model, dim, videos, chunks: totalChunks, embedded: totalEmbedded, reused: totalReused, orphansRemoved };
}

/* ------------------------------ lexical chunk ranking ------------------------------ */

/** BM25-lite score of every chunk against a query; returns ranked entries with a positive score. */
export function rankChunksLexical<T extends { text: string }>(chunks: readonly T[] | null | undefined, query: unknown) {
  const terms = [...new Set(tokenize(String(query ?? '')))];
  if (!terms.length || !Array.isArray(chunks) || !chunks.length) return [];
  const docs = chunks.map((c) => tokenizeIndex(String(c?.text ?? '').toLowerCase()));
  const n = docs.length;
  const avgdl = docs.reduce((a, d) => a + d.length, 0) / n || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  const k1 = 1.2;
  const b = 0.75;
  const scored: Array<{ chunk: T; score: number }> = [];
  for (let i = 0; i < n; i++) {
    const doc = docs[i] || [];
    const dl = doc.length || 1;
    const tf = new Map<string, number>();
    for (const t of doc) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const t of terms) {
      const f = tf.get(t) || 0;
      if (!f) continue;
      const idf = Math.log(1 + (n - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * dl) / avgdl));
    }
    if (score > 0) scored.push({ chunk: chunks[i]!, score: Math.round(score * 10000) / 10000 });
  }
  scored.sort((a, b2) => b2.score - a.score);
  return scored;
}

/** Result of semanticChunkScores(). */
interface SemanticScoresResult {
  hits: RankedChunk[];
  metas: Map<string, VideoSummary>;
  dim: number;
  indexes: number;
}

/** Semantic scores for every chunk of every index (filtered by the library metadata filters). */
async function semanticChunkScores(
  query: string,
  cfg: EmbeddingConfig,
  { signal, fetchImpl, platform = '', tag = '', collection = '' }: RetrievalFilterOptions = {}
): Promise<SemanticScoresResult> {
  const library = await store.listVideos();
  const metas = new Map(library.map((v) => [v.id, v]));
  const indexes = await listEmbeddingIndexes();
  const [qvec] = await embedTexts([query], { baseUrl: cfg.baseUrl, model: cfg.model, signal, fetchImpl });
  const qn: number[] = normalizeVector(Array.isArray(qvec) ? qvec : []);
  if (!qn.length) throw new StudyError('EMBED_UNAVAILABLE', 'embedding 服务返回了空查询向量');
  const hits: RankedChunk[] = [];
  for (const doc of indexes) {
    const meta = metas.get(doc.id);
    if (!meta) continue;
    if (platform && (meta.platform || 'bilibili') !== platform) continue;
    if (tag && !(Array.isArray(meta.tags) && meta.tags.includes(tag))) continue;
    if (collection && !(Array.isArray(meta.collections) && meta.collections.includes(collection))) continue;
    if (doc.model !== cfg.model) continue;
    for (const c of doc.chunks) {
      if (!c || typeof c.vec !== 'string' || !c.vec) continue;
      const vec: number[] = decodeVector(c.vec);
      if (vec.length !== qn.length) continue;
      const score: number = cosine(qn, vec);
      hits.push({ id: doc.id, kind: c.kind, start: c.start, end: c.end, text: c.text, semantic: score });
    }
  }
  hits.sort((a, b) => (b.semantic ?? 0) - (a.semantic ?? 0));
  return { hits, metas, dim: qn.length, indexes: indexes.length };
}

/**
 * Hybrid knowledge-base search over chunks.
 *   mode 'auto'     semantic + lexical fusion (falls back to keyword if Ollama is unavailable)
 *   mode 'semantic' semantic only (falls back to keyword on failure, flagged `degraded`)
 *   mode 'keyword'  lexical only, no embedding call
 * Returns { hits, mode, requestedMode, degraded, reason, tookMs, stats }.
 */
export async function hybridSearch(query: unknown, opts: HybridSearchOptions = {}): Promise<HybridSearchResult> {
  const started = Date.now();
  const q = String(query ?? '').trim();
  const requestedMode: RequestedSearchMode = opts.mode === 'auto' || opts.mode === 'semantic' || opts.mode === 'keyword' ? opts.mode : 'auto';
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(opts.limit)) || 20));
  const cfg: EmbeddingConfig = embeddingConfig(opts.settings);
  if (!q) return { hits: [], mode: 'keyword', requestedMode, degraded: false, reason: 'empty', tookMs: 0, stats: await indexStats(cfg) };
  const library = await store.listVideos();
  const metas = new Map(library.map((v) => [v.id, v]));
  let lexicalHits: RankedChunk[] = [];
  let chunksScanned = 0;
  // Load chunks for every video: reuse a compatible embedding index when present; otherwise
  // build the chunks from the library files (no vectors needed for lexical scoring).
  const indexes = await listEmbeddingIndexes();
  const indexByVideo = new Map(indexes.map((d) => [d.id, d]));
  const chunksByVideo = new Map<string, Array<Chunk | EmbeddingIndexChunk>>();
  const chunkDocs = await mapLimit(library, 4, async (v: VideoSummary) => {
    if (opts.platform && (v.platform || 'bilibili') !== opts.platform) return null;
    if (opts.tag && !(Array.isArray(v.tags) && v.tags.includes(opts.tag))) return null;
    if (opts.collection && !(Array.isArray(v.collections) && v.collections.includes(opts.collection))) return null;
    const doc = indexByVideo.get(v.id);
    if (doc && doc.chunks && doc.chunks.length) return { id: v.id, chunks: doc.chunks };
    const video = await loadVideoForIndex(v.id);
    return video ? { id: v.id, chunks: buildChunks(video) } : null;
  });
  for (const doc of chunkDocs) if (doc) chunksByVideo.set(doc.id, doc.chunks);
  // Lexical scoring is cheap and always computed: hybrid mode fuses it with cosine, and it is
  // the fallback when the embedding service is unreachable.
  for (const [id, chunks] of chunksByVideo) {
    chunksScanned += chunks.length;
    for (const r of rankChunksLexical(chunks, q)) lexicalHits.push({ ...r.chunk, id, lexical: r.score });
  }
  lexicalHits.sort((a, b) => (b.lexical ?? 0) - (a.lexical ?? 0));
  lexicalHits = lexicalHits.slice(0, Math.max(limit * 3, 60));
  let semanticHits: RankedChunk[] = [];
  let mode: ResolvedSearchMode = 'keyword';
  let degraded = false;
  let reason = cfg.enabled ? '' : 'disabled';
  if (cfg.enabled && requestedMode !== 'keyword') {
    try {
      const sem = await semanticChunkScores(q, cfg, { signal: opts.signal, fetchImpl: opts.fetchImpl, platform: opts.platform, tag: opts.tag, collection: opts.collection });
      semanticHits = sem.hits;
      mode = requestedMode === 'semantic' ? 'semantic' : 'hybrid';
      chunksScanned = Math.max(chunksScanned, semanticHits.length);
    } catch (e) {
      if (errorLike(e).name === 'AbortError' || opts.signal?.aborted) throw e;
      degraded = true;
      reason = String(errorLike(e).message || e);
    }
  }
  // Fuse. Hybrid mode = cosine relevance + a bounded lexical bonus (8% max), then lexical-only
  // hits (semantic found nothing for them) appended with a small score so exact-term matches
  // still surface. Scores are comparable across modes; semantic/lexical keep their raw values.
  const maxLex = lexicalHits.reduce((m, h) => Math.max(m, h.lexical ?? 0), 0) || 1;
  const byKey = new Map<string, RankedChunk>();
  const keyOf = (h: RankedChunk) => `${h.id}:${h.kind}:${h.start}:${h.text}`;
  const touch = (h: RankedChunk) => {
    const k = keyOf(h);
    const cur = byKey.get(k) || { ...h, semantic: undefined, lexical: undefined };
    cur.semantic = h.semantic !== undefined ? h.semantic : cur.semantic;
    cur.lexical = h.lexical !== undefined ? h.lexical : cur.lexical;
    byKey.set(k, cur);
  };
  if (mode !== 'keyword') for (const h of semanticHits) touch(h);
  for (const h of lexicalHits) touch(h);
  const scored: HybridHit[] = [...byKey.values()]
    .map((h) => {
      const sem = typeof h.semantic === 'number' && Number.isFinite(h.semantic) ? h.semantic : null;
      const lexNorm = typeof h.lexical === 'number' && Number.isFinite(h.lexical) ? h.lexical / maxLex : null;
      let score: number;
      if (mode === 'keyword') score = lexNorm === null ? 0 : lexNorm;
      else if (mode === 'semantic') score = sem === null ? 0 : sem;
      else if (sem === null) score = 0.2 * (lexNorm || 0);
      else score = sem + 0.08 * (lexNorm || 0);
      const meta = metas.get(h.id);
      return {
        id: h.id,
        title: meta?.title || h.id,
        platform: meta?.platform || 'bilibili',
        author: meta?.author || '',
        duration: meta?.duration || 0,
        url: meta?.url || '',
        kind: h.kind,
        start: h.start,
        end: h.end,
        text: h.text,
        score: Math.round(score * 10000) / 10000,
        semantic: sem === null ? null : Math.round(sem * 10000) / 10000,
        lexical: h.lexical === undefined || h.lexical === null ? null : Math.round(h.lexical * 10000) / 10000,
      };
    })
    .filter((h) => (mode === 'semantic' ? h.semantic !== null : h.score > 0));
  scored.sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)) || a.start - b.start);
  return {
    hits: scored.slice(0, limit),
    mode,
    requestedMode,
    degraded,
    reason,
    tookMs: Date.now() - started,
    stats: { chunks: chunksScanned, videos: library.length, provider: cfg.provider, model: cfg.model },
  };
}
/** Counts + path info without probing the embedding service (used by search responses). */
async function indexStats(cfg: EmbeddingConfig): Promise<IndexStats> {
  const indexes = await listEmbeddingIndexes();
  return { indexes: indexes.length, model: cfg.model, provider: cfg.provider };
}

/* ------------------------------ cross-video semantic retrieval ------------------------------ */

/**
 * Semantic counterpart of retrieveCrossSources(): rank transcript chunks by cosine similarity,
 * aggregate per video and return the same source shape ({label,id,title,author,duration,platform,
 * score,matchedTerms,segments:[{start,end,text,score}]}) so citation verification works unchanged.
 */
export async function retrieveSemanticSources(question: unknown, opts: RetrieveSemanticOptions = {}): Promise<{ sources: SemanticSource[]; candidates: number }> {
  const cfg: EmbeddingConfig = embeddingConfig(opts.settings);
  if (!cfg.enabled) return { sources: [], candidates: 0 };
  const q = String(question ?? '').trim();
  if (!q) return { sources: [], candidates: 0 };
  const topK = Math.max(1, Math.min(8, Math.trunc(Number(opts.topK)) || 4));
  const per = Math.max(1, Math.min(8, Math.trunc(Number(opts.perVideo)) || 4));
  const maxChars = Math.max(600, Math.trunc(Number(opts.maxChars)) || 12000);
  const minScore = Number.isFinite(Number(opts.minScore)) ? Number(opts.minScore) : 0.3;
  const library = await store.listVideos();
  const metas = new Map(library.map((v) => [v.id, v]));
  const indexes = await listEmbeddingIndexes();
  if (!indexes.length) return { sources: [], candidates: 0 };
  const [qvec] = await embedTexts([q], { baseUrl: cfg.baseUrl, model: cfg.model, signal: opts.signal, fetchImpl: opts.fetchImpl });
  const qn: number[] = normalizeVector(Array.isArray(qvec) ? qvec : []);
  if (!qn.length) throw new StudyError('EMBED_UNAVAILABLE', 'embedding 服务返回了空查询向量');
  const perVideoHits = new Map<string, SemanticVideoHit[]>();
  let candidates = 0;
  for (const doc of indexes) {
    const meta = metas.get(doc.id);
    if (!meta) continue;
    if (opts.platform && (meta.platform || 'bilibili') !== opts.platform) continue;
    if (opts.tag && !(Array.isArray(meta.tags) && meta.tags.includes(opts.tag))) continue;
    if (opts.collection && !(Array.isArray(meta.collections) && meta.collections.includes(opts.collection))) continue;
    if (doc.model !== cfg.model) continue;
    const videoHits: SemanticVideoHit[] = [];
    for (const c of doc.chunks) {
      if (!c || c.kind !== 'transcript' || typeof c.vec !== 'string' || !c.vec) continue;
      const vec: number[] = decodeVector(c.vec);
      if (vec.length !== qn.length) continue;
      const score: number = cosine(qn, vec);
      if (score < minScore) continue;
      videoHits.push({ start: c.start, end: c.end, text: c.text, score: Math.round(score * 10000) / 10000 });
    }
    if (videoHits.length) {
      videoHits.sort((a, b) => b.score - a.score);
      perVideoHits.set(doc.id, videoHits);
      candidates += videoHits.length;
    }
  }
  opts.onProgress?.({ current: Math.min(candidates, 1), total: Math.max(candidates, 1) });
  const ordered = [...perVideoHits.entries()].sort((a, b) => Math.max(...b[1].map((h) => h.score)) - Math.max(...a[1].map((h) => h.score)));
  let budget = maxChars;
  const sources: SemanticSource[] = [];
  for (const [id, hits] of ordered) {
    if (sources.length >= topK || budget <= 0) break;
    throwIfAborted(opts.signal);
    const meta = metas.get(id);
    const picked: PickedSegment[] = [];
    for (const h of hits.slice(0, per)) {
      const text = String(h.text).replace(/\s+/g, ' ').trim().slice(0, 360);
      if (!text) continue;
      const cost = text.length + 12;
      if (cost > budget) break;
      budget -= cost;
      picked.push({ start: h.start, end: h.end, text, score: h.score, vector: h.score });
    }
    if (!picked.length) continue;
    picked.sort((a, b) => a.start - b.start);
    sources.push(buildSemanticSource(sources.length + 1, id, meta, Math.round(Math.max(...hits.map((h) => h.score)) * 10000) / 10000, picked));
  }
  return { sources, candidates };
}

/** Cross-video answer source shape (see shared/types.ts CrossSource) plus the selected segment scores. */
export interface SemanticSource {
  label: number;
  id: string;
  title: string;
  url: string;
  author: string;
  duration: number;
  platform: string;
  score: number;
  matchedTerms: string[];
  segments: Array<{ start: number; end: number; text: string; score: number }>;
}

function buildSemanticSource(label: number, id: string, meta: VideoSummary | undefined, score: number, picked: PickedSegment[]): SemanticSource {
  return {
    label,
    id,
    title: meta?.title || id,
    url: meta?.url || '',
    author: meta?.author || '',
    duration: meta?.duration || 0,
    platform: meta?.platform || 'bilibili',
    score,
    matchedTerms: [],
    segments: picked.map((p) => ({ start: p.start, end: p.end, text: p.text, score: p.score })),
  };
}

/* ------------------------------ status for the knowledge-base UI ------------------------------ */

/**
 * Human-readable index state: how many chunks/videos are embedded, where files live, whether
 * the configured Ollama endpoint is reachable and the model installed. Never throws on a
 * dead embedding service (the probe result is reported instead).
 */
export async function kbStatus({ settings, probe = true, fetchImpl, signal }: KbStatusOptions = {}): Promise<KbStatus> {
  const cfg: EmbeddingConfig = embeddingConfig(settings);
  const library = await store.listVideos();
  const indexes = await listEmbeddingIndexes();
  const byId = new Map(indexes.map((d) => [d.id, d]));
  const videos: KbVideoStatus[] = [];
  let chunks = 0;
  let embedded = 0;
  let bytes = 0;
  for (const v of library) {
    const doc = byId.get(v.id);
    const chunksHere = doc ? doc.chunks.length : 0;
    const embeddedHere = doc ? doc.chunks.filter((c) => c && typeof c.vec === 'string' && c.vec.length > 0).length : 0;
    const modelMatch = Boolean(doc && doc.model === cfg.model);
    let fileBytes = 0;
    try {
      fileBytes = (await fs.stat(embeddingFile(v.id))).size;
    } catch {}
    chunks += chunksHere;
    embedded += embeddedHere;
    bytes += fileBytes;
    videos.push({
      id: v.id,
      title: v.title || v.id,
      platform: v.platform || 'bilibili',
      chunks: chunksHere,
      embedded: embeddedHere,
      model: doc?.model || '',
      modelMatch,
      dim: doc?.dim || 0,
      updatedAt: doc?.updatedAt || '',
      indexed: modelMatch && chunksHere > 0 && embeddedHere === chunksHere,
      bytes: fileBytes,
    });
  }
  const probeResult: ProbeResult =
    cfg.enabled && probe
      ? await probeEmbedding(cfg, { signal, fetchImpl, timeoutMs: 1200 })
      : { ok: false, reachable: false, modelInstalled: false, error: cfg.enabled ? 'not probed' : 'disabled', ms: 0 };
  const needsReindex = videos.filter((v) => !v.indexed).map((v) => v.id);
  return {
    schema: EMBEDDING_SCHEMA,
    provider: cfg.provider,
    enabled: cfg.enabled,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    dim: videos.find((v) => v.dim)?.dim || 0,
    probe: probeResult,
    ready: Boolean(cfg.enabled && probeResult.reachable && probeResult.modelInstalled && needsReindex.length === 0 && chunks > 0),
    totals: { videos: library.length, indexedVideos: videos.filter((v) => v.indexed).length, chunks, embedded, missing: Math.max(0, chunks - embedded), bytes },
    needsReindex,
    videos,
    paths: {
      dataRoot: store.DATA_ROOT,
      library: store.LIB_DIR,
      embeddings: EMBED_DIR,
      searchIndex: join(store.DATA_ROOT, 'cache', 'search-index.json'),
    },
    updatedAt: new Date().toISOString(),
  };
}

/** Resolve one hit's video metadata for a client that only has the chunk id (not used by routes yet). */
export async function hitMeta(videoId: string) {
  const v = (await store.listVideos()).find((x) => x.id === videoId);
  return v ? metaKnowledge(v) : null;
}
