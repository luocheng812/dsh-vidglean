/** Knowledge-base retrieval: chunk builder, Ollama embedding index, hybrid (semantic + lexical) search.
 *
 * Two index layers live under <DATA_ROOT>/cache/:
 *   search-index.json   BM25 token cache built by library/knowledge.js (always available)
 *   embeddings/<id>.json  per-video chunks with one base64 Float32 vector each (built on demand)
 * The embedding index is derived data: deleting it never loses a user artefact and the next
 * reindex rebuilds only chunks whose content hash changed.
 */
/** @typedef {import('../ai/embeddings.ts').FetchLike} FetchLike */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from './store.ts';
import { metaKnowledge } from './knowledge.ts';
import { tokenize, tokenizeIndex } from '../shared/text.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { mapLimit } from '../shared/map-limit.ts';
import { StudyError } from '../shared/errors.ts';
import { EMBEDDING_SCHEMA, embeddingConfig, embedTexts, encodeVector, decodeVector, normalizeVector, cosine, probeEmbedding } from '../ai/embeddings.ts';

export const EMBED_DIR = join(store.DATA_ROOT, 'cache', 'embeddings');
export const EMBEDDING_INDEX_SCHEMA = EMBEDDING_SCHEMA;
/** Character budget of one transcript window (roughly 2-4 spoken sentences). */
export const TRANSCRIPT_CHUNK_CHARS = 420;
/** Hard cap for a single chunk text (cards/quiz/summary may be long). */
export const CHUNK_TEXT_MAX = 800;
/** Chunk kinds, used as UI labels and for the cross-video transcript filter. */
export const CHUNK_KINDS = ['transcript', 'notes', 'concept', 'card', 'quiz', 'summary', 'meta'];

function cleanText(s: any) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}
function shortHash(text: any) {
  return createHash('sha1').update(String(text)).digest('hex').slice(0, 16);
}
function clampText(text: any, max: any = CHUNK_TEXT_MAX) {
  const s = cleanText(text);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
function secOf(v: any) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Build the retrieval chunks of one loaded video. Deterministic ids (kind-index) make a
 * persisted index reusable: only chunks whose content hash changed are re-embedded.
 * @param {{ meta: any, transcript?: any, notes?: any, cards?: any[], quiz?: any[], summary?: any }} video
 */
export function buildChunks(video: any) {
  const meta = video?.meta || {};
  /** @type {Array<{ id: string, kind: string, start: number, end: number, text: string, hash: string }>} */
  const out: any[] = [];
  const add = (kind: any, start: any, end: any, text: any) => {
    const body = clampText(text);
    if (body.length < 2) return;
    const boundedStart = secOf(start);
    const boundedEnd = Math.max(boundedStart, secOf(end) || boundedStart);
    out.push({ id: `${kind}-${out.length}`, kind, start: boundedStart, end: boundedEnd, text: body, hash: '' });
  };
  // 1) Transcript windows: consecutive segments merged up to the char budget, keeping the
  //    first start and last end so a hit can jump to (and cite) the right moment.
  const segs = Array.isArray(video?.transcript?.segments) ? video.transcript.segments : [];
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
  for (const c of Array.isArray(video?.cards) ? video.cards : []) {
    if (c?.q) add('card', c?.t, c?.t, `问：${c.q} 答：${c.a || ''}${c.tag ? `（${c.tag}）` : ''}`);
  }
  for (const q of Array.isArray(video?.quiz) ? video.quiz : []) {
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
  const desc = cleanText(meta.desc);
  const tags = Array.isArray(meta.tags) ? meta.tags.join('、') : '';
  add('meta', 0, 0, `视频：${meta.title || meta.id || ''}${meta.author ? ` 作者：${meta.author}` : ''}${tags ? ` 标签：${tags}` : ''}${desc ? ` 简介：${desc}` : ''}`);
  // Hash the exact text that will be embedded (title + kind + content), so a title edit
  // invalidates the chunk's vector even though the body stayed the same.
  for (const c of out) c.hash = shortHash(embeddingInput(meta, c));
  return out;
}

/** Text actually sent to the embedding model: title/kind context + chunk body. */
export function embeddingInput(meta: any, chunk: any) {
  return `${cleanText(meta?.title || meta?.id || '')} · ${chunk.kind}\n${chunk.text}`;
}

/** Per-video embedding index path. */
export function embeddingFile(id: any) {
  return join(EMBED_DIR, `${store.safeId(id)}.json`);
}

/** Read one persisted embedding index (null when absent/corrupt/wrong schema). Uses the same stat-validated cache as the KB listings. */
export async function loadEmbeddingIndex(id: any): Promise<any> {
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
    const doc = JSON.parse(await fs.readFile(file, 'utf8'));
    const valid = doc && doc.schema === EMBEDDING_SCHEMA && Array.isArray(doc.chunks) ? doc : null;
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
const embedCache: any = new Map();
const EMBED_CACHE_MAX = 500;
let embedCacheLoads = 0;
let embedCacheHits = 0;

function bumpEmbedCache(name: any, entry: any) {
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

async function listEmbeddingIndexes() {
  let names: string[] = [];
  try {
    names = (await fs.readdir(EMBED_DIR)).filter((n: any) => n.endsWith('.json'));
  } catch {
    if (embedCache.size) embedCache.clear();
    return [];
  }
  // Drop cached documents for files that no longer exist.
  if (embedCache.size) {
    const present = new Set(names);
    for (const name of [...embedCache.keys()]) if (!present.has(name)) embedCache.delete(name);
  }
  const docs = await mapLimit(names, 8, async (name: any) => {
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
      const doc = JSON.parse(await fs.readFile(file, 'utf8'));
      const valid = doc && doc.schema === EMBEDDING_SCHEMA && Array.isArray(doc.chunks) ? doc : null;
      bumpEmbedCache(name, valid ? { sig, doc: valid } : null);
      return valid;
    } catch {
      embedCache.delete(name);
      return null;
    }
  });
  return docs.filter(Boolean);
}

/** Remove the derived embedding index of one video (called when the video itself is deleted). */
export async function removeEmbeddingIndex(id: any) {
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
async function saveEmbeddingIndex(id: any, doc: any) {
  await fs.mkdir(EMBED_DIR, { recursive: true });
  await store.atomicWrite(embeddingFile(id), JSON.stringify(doc));
  embedCache.delete(`${store.safeId(id)}.json`);
}

/**
 * Remove derived embedding indexes whose video no longer exists in the library (orphans left by
 * pre-fix deletes, crashes or manual folder removal). Only touches cache/embeddings/*.json.
 * @returns {Promise<{removed:number, files:string[]}>}
 */
export async function pruneOrphanEmbeddingIndexes() {
  let names: string[] = [];
  try {
    names = (await fs.readdir(EMBED_DIR)).filter((n: any) => n.endsWith('.json'));
  } catch {
    return { removed: 0, files: [] };
  }
  if (!names.length) return { removed: 0, files: [] };
  // Base liveness on library DIRECTORY names, not listVideos(): a directory whose meta.json is
  // missing/unreadable (crash mid-import, manual edit) is still a live video; listVideos skips
  // dirs without meta, so using it could delete a valid index for a still-present video.
  let dirs: any = null;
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
export async function loadVideoForIndex(id: any) {
  const data = await store.loadVideo(id);
  if (!data || !data.meta) return null;
  return { ...data, quiz: Array.isArray(data.quiz) ? data.quiz : [] };
}

/**
 * Embed any missing/changed chunks for the selected videos and persist per-video indexes.
 * `force` re-embeds every chunk (e.g. after switching embedding models). A model mismatch
 * invalidates the whole video's vectors regardless of hash.
 * @param {{ settings?: any, ids?: string[], force?: boolean, signal?: AbortSignal, log?: (m: string) => void, onProgress?: (p: any) => void, fetchImpl?: FetchLike, embedFn?: typeof embedTexts }} [opts]
 */
export async function ensureEmbeddings(opts: any = {}) {
  const cfg = embeddingConfig(opts.settings);
  if (!cfg.enabled) throw new StudyError('EMBED_DISABLED', '没有启用 embedding 服务：请在知识库的「检索设置」中选择 Ollama。');
  throwIfAborted(opts.signal);
  const all = await store.listVideos();
  const want = Array.isArray(opts.ids) && opts.ids.length ? new Set(opts.ids.map((x: any) => String(x))) : null;
  // A full rebuild (no ids filter) also drops derived indexes whose video is gone.
  let orphansRemoved = 0;
  if (!want) orphansRemoved = (await pruneOrphanEmbeddingIndexes()).removed;
  const targets = all.filter((v: any) => !want || want.has(v.id));
  const embedFn = opts.embedFn || embedTexts;
  const videos: any[] = [];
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
    const prevById: Map<string, any> = new Map(sameModel ? prev.chunks.filter((c: any) => c && c.id).map((c: any) => [c.id, c]) : []);
    const pending: any[] = [];
    const kept = new Map();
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
        pending.map((c: any) => embeddingInput(video.meta, c)),
        {
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          signal: opts.signal,
          fetchImpl: opts.fetchImpl,
        }
      );
      throwIfAborted(opts.signal);
      for (let j = 0; j < pending.length; j++) {
        if (!Array.isArray(vectors[j]) || !vectors[j].length) continue;
        kept.set(pending[j].id, normalizeVector(vectors[j]));
        embeddedHere++;
      }
    }
    const dimHere = kept.size ? Array.from(kept.values())[0].length : Number(prev?.dim) || 0;
    if (dimHere) dim = dimHere;
    const prevChunks: Map<string, any> = new Map((prev?.chunks || []).filter((c: any) => c && c.id).map((c: any) => [c.id, c]));
    const nextChunks = chunks.map((c: any) => {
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
export function rankChunksLexical(chunks: any, query: any) {
  const terms = [...new Set(tokenize(String(query ?? '')))];
  if (!terms.length || !Array.isArray(chunks) || !chunks.length) return [];
  const docs = chunks.map((c: any) => tokenizeIndex(String(c?.text ?? '').toLowerCase()));
  const n = docs.length;
  const avgdl = docs.reduce((a: any, d: any) => a + d.length, 0) / n || 1;
  const df: any = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  const k1 = 1.2;
  const b = 0.75;
  const scored: any[] = [];
  for (let i = 0; i < n; i++) {
    const doc = docs[i] || [];
    const dl = doc.length || 1;
    const tf: any = new Map();
    for (const t of doc) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const t of terms) {
      const f = tf.get(t) || 0;
      if (!f) continue;
      const idf = Math.log(1 + (n - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * dl) / avgdl));
    }
    if (score > 0) scored.push({ chunk: chunks[i], score: Math.round(score * 10000) / 10000 });
  }
  scored.sort((a: any, b2: any) => b2.score - a.score);
  return scored;
}

/** Semantic scores for every chunk of every index (filtered by the library metadata filters). */
/** @param {string} query @param {any} cfg @param {{ signal?: AbortSignal, fetchImpl?: FetchLike, platform?: string, tag?: string, collection?: string }} [opts] */
async function semanticChunkScores(query: any, cfg: any, { signal, fetchImpl, platform = '', tag = '', collection = '' }: any = {}) {
  const library = await store.listVideos();
  const metas = new Map(library.map((v: any) => [v.id, v]));
  const indexes = await listEmbeddingIndexes();
  const [qvec] = await embedTexts([query], { baseUrl: cfg.baseUrl, model: cfg.model, signal, fetchImpl });
  const qn = normalizeVector(Array.isArray(qvec) ? qvec : []);
  if (!qn.length) throw new StudyError('EMBED_UNAVAILABLE', 'embedding 服务返回了空查询向量');
  const hits: any[] = [];
  for (const doc of indexes) {
    const meta = metas.get(doc.id);
    if (!meta) continue;
    if (platform && (meta.platform || 'bilibili') !== platform) continue;
    if (tag && !(Array.isArray(meta.tags) && meta.tags.includes(tag))) continue;
    if (collection && !(Array.isArray(meta.collections) && meta.collections.includes(collection))) continue;
    if (doc.model !== cfg.model) continue;
    for (const c of doc.chunks) {
      if (!c || typeof c.vec !== 'string' || !c.vec) continue;
      const vec = decodeVector(c.vec);
      if (vec.length !== qn.length) continue;
      const score = cosine(qn, vec);
      hits.push({ id: doc.id, kind: c.kind, start: c.start, end: c.end, text: c.text, semantic: score });
    }
  }
  hits.sort((a: any, b: any) => b.semantic - a.semantic);
  return { hits, metas, dim: qn.length, indexes: indexes.length };
}

/**
 * Hybrid knowledge-base search over chunks.
 *   mode 'auto'     semantic + lexical fusion (falls back to keyword if Ollama is unavailable)
 *   mode 'semantic' semantic only (falls back to keyword on failure, flagged `degraded`)
 *   mode 'keyword'  lexical only, no embedding call
 * Returns { hits, mode, requestedMode, degraded, reason, tookMs, stats }.
 */
export async function hybridSearch(query: any, opts: any = {}) {
  const started = Date.now();
  const q = String(query ?? '').trim();
  const requestedMode = ['auto', 'semantic', 'keyword'].includes(opts.mode) ? opts.mode : 'auto';
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(opts.limit)) || 20));
  const cfg = embeddingConfig(opts.settings);
  if (!q) return { hits: [], mode: 'keyword', requestedMode, degraded: false, reason: 'empty', tookMs: 0, stats: await indexStats(cfg) };
  const library = await store.listVideos();
  const metas = new Map(library.map((v: any) => [v.id, v]));
  let lexicalHits: any[] = [];
  let chunksScanned = 0;
  // Load chunks for every video: reuse a compatible embedding index when present; otherwise
  // build the chunks from the library files (no vectors needed for lexical scoring).
  const indexes = await listEmbeddingIndexes();
  const indexByVideo = new Map(indexes.map((d: any) => [d.id, d]));
  const chunksByVideo: any = new Map();
  const chunkDocs = await mapLimit(library, 4, async (v: any) => {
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
  lexicalHits.sort((a: any, b: any) => b.lexical - a.lexical);
  lexicalHits = lexicalHits.slice(0, Math.max(limit * 3, 60));
  let semanticHits: any[] = [];
  let mode = 'keyword';
  let degraded = false;
  let reason = cfg.enabled ? '' : 'disabled';
  if (cfg.enabled && requestedMode !== 'keyword') {
    try {
      const sem = await semanticChunkScores(q, cfg, { signal: opts.signal, fetchImpl: opts.fetchImpl, platform: opts.platform, tag: opts.tag, collection: opts.collection });
      semanticHits = sem.hits;
      mode = requestedMode === 'semantic' ? 'semantic' : 'hybrid';
      chunksScanned = Math.max(chunksScanned, semanticHits.length);
    } catch (e: any) {
      if (e?.name === 'AbortError' || opts.signal?.aborted) throw e;
      degraded = true;
      reason = String(e?.message || e);
    }
  }
  // Fuse. Hybrid mode = cosine relevance + a bounded lexical bonus (8% max), then lexical-only
  // hits (semantic found nothing for them) appended with a small score so exact-term matches
  // still surface. Scores are comparable across modes; semantic/lexical keep their raw values.
  const maxLex = lexicalHits.reduce((m: any, h: any) => Math.max(m, h.lexical), 0) || 1;
  const byKey: any = new Map();
  const keyOf = (h: any) => `${h.id}:${h.kind}:${h.start}:${h.text}`;
  const touch = (h: any) => {
    const k = keyOf(h);
    const cur = byKey.get(k) || { ...h, semantic: undefined, lexical: undefined };
    cur.semantic = h.semantic !== undefined ? h.semantic : cur.semantic;
    cur.lexical = h.lexical !== undefined ? h.lexical : cur.lexical;
    byKey.set(k, cur);
  };
  if (mode !== 'keyword') for (const h of semanticHits) touch(h);
  for (const h of lexicalHits) touch(h);
  const scored = [...byKey.values()]
    .map((h: any) => {
      const sem = Number.isFinite(h.semantic) ? h.semantic : null;
      const lexNorm = Number.isFinite(h.lexical) ? h.lexical / maxLex : null;
      let score;
      if (mode === 'keyword') score = lexNorm === null ? 0 : lexNorm;
      else if (mode === 'semantic') score = sem === null ? 0 : sem;
      else if (sem === null) score = 0.2 * (lexNorm || 0);
      else score = sem + 0.08 * (lexNorm || 0);
      const meta = metas.get(h.id) || {};
      return {
        id: h.id,
        title: meta.title || h.id,
        platform: meta.platform || 'bilibili',
        author: meta.author || '',
        duration: meta.duration || 0,
        url: meta.url || '',
        kind: h.kind,
        start: h.start,
        end: h.end,
        text: h.text,
        score: Math.round(score * 10000) / 10000,
        semantic: sem === null ? null : Math.round(sem * 10000) / 10000,
        lexical: h.lexical === undefined || h.lexical === null ? null : Math.round(h.lexical * 10000) / 10000,
      };
    })
    .filter((h: any) => (mode === 'semantic' ? h.semantic !== null : h.score > 0));
  scored.sort((a: any, b: any) => b.score - a.score || String(a.id).localeCompare(String(b.id)) || a.start - b.start);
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
async function indexStats(cfg: any) {
  const indexes = await listEmbeddingIndexes();
  return { indexes: indexes.length, model: cfg.model, provider: cfg.provider };
}

/* ------------------------------ cross-video semantic retrieval ------------------------------ */

/**
 * Semantic counterpart of retrieveCrossSources(): rank transcript chunks by cosine similarity,
 * aggregate per video and return the same source shape ({label,id,title,author,duration,platform,
 * score,matchedTerms,segments:[{start,end,text,score}]}) so citation verification works unchanged.
 */
export async function retrieveSemanticSources(question: any, opts: any = {}) {
  const cfg = embeddingConfig(opts.settings);
  if (!cfg.enabled) return { sources: [], candidates: 0 };
  const q = String(question ?? '').trim();
  if (!q) return { sources: [], candidates: 0 };
  const topK = Math.max(1, Math.min(8, Math.trunc(Number(opts.topK)) || 4));
  const per = Math.max(1, Math.min(8, Math.trunc(Number(opts.perVideo)) || 4));
  const maxChars = Math.max(600, Math.trunc(Number(opts.maxChars)) || 12000);
  const minScore = Number.isFinite(Number(opts.minScore)) ? Number(opts.minScore) : 0.3;
  const library = await store.listVideos();
  const metas = new Map(library.map((v: any) => [v.id, v]));
  const indexes = await listEmbeddingIndexes();
  if (!indexes.length) return { sources: [], candidates: 0 };
  const [qvec] = await embedTexts([q], { baseUrl: cfg.baseUrl, model: cfg.model, signal: opts.signal, fetchImpl: opts.fetchImpl });
  const qn = normalizeVector(Array.isArray(qvec) ? qvec : []);
  if (!qn.length) throw new StudyError('EMBED_UNAVAILABLE', 'embedding 服务返回了空查询向量');
  const perVideoHits: any = new Map();
  let candidates = 0;
  for (const doc of indexes) {
    const meta = metas.get(doc.id);
    if (!meta) continue;
    if (opts.platform && (meta.platform || 'bilibili') !== opts.platform) continue;
    if (opts.tag && !(Array.isArray(meta.tags) && meta.tags.includes(opts.tag))) continue;
    if (opts.collection && !(Array.isArray(meta.collections) && meta.collections.includes(opts.collection))) continue;
    if (doc.model !== cfg.model) continue;
    const videoHits: any[] = [];
    for (const c of doc.chunks) {
      if (!c || c.kind !== 'transcript' || typeof c.vec !== 'string' || !c.vec) continue;
      const vec = decodeVector(c.vec);
      if (vec.length !== qn.length) continue;
      const score = cosine(qn, vec);
      if (score < minScore) continue;
      videoHits.push({ start: c.start, end: c.end, text: c.text, score: Math.round(score * 10000) / 10000 });
    }
    if (videoHits.length) {
      videoHits.sort((a: any, b: any) => b.score - a.score);
      perVideoHits.set(doc.id, videoHits);
      candidates += videoHits.length;
    }
  }
  opts.onProgress?.({ current: Math.min(candidates, 1), total: Math.max(candidates, 1) });
  const ordered = [...perVideoHits.entries()].sort((a: any, b: any) => Math.max(...b[1].map((h: any) => h.score)) - Math.max(...a[1].map((h: any) => h.score)));
  let budget = maxChars;
  const sources: any[] = [];
  for (const [id, hits] of ordered) {
    if (sources.length >= topK || budget <= 0) break;
    throwIfAborted(opts.signal);
    const meta = metas.get(id) || {};
    const picked: any[] = [];
    for (const h of hits.slice(0, per)) {
      const text = String(h.text).replace(/\s+/g, ' ').trim().slice(0, 360);
      if (!text) continue;
      const cost = text.length + 12;
      if (cost > budget) break;
      budget -= cost;
      picked.push({ start: h.start, end: h.end, text, score: h.score, vector: h.score });
    }
    if (!picked.length) continue;
    picked.sort((a: any, b: any) => a.start - b.start);
    sources.push({
      label: sources.length + 1,
      id,
      title: meta.title || id,
      url: meta.url || '',
      author: meta.author || '',
      duration: meta.duration || 0,
      platform: meta.platform || 'bilibili',
      score: Math.round(Math.max(...hits.map((h: any) => h.score)) * 10000) / 10000,
      matchedTerms: [],
      segments: picked.map((p: any) => ({ start: p.start, end: p.end, text: p.text, score: p.score })),
    });
  }
  return { sources, candidates };
}

/* ------------------------------ status for the knowledge-base UI ------------------------------ */

/**
 * Human-readable index state: how many chunks/videos are embedded, where files live, whether
 * the configured Ollama endpoint is reachable and the model installed. Never throws on a
 * dead embedding service (the probe result is reported instead).
 */
/** @param {{ settings?: any, probe?: boolean, fetchImpl?: FetchLike, signal?: AbortSignal }} [opts] */
export async function kbStatus({ settings, probe = true, fetchImpl, signal }: any = {}) {
  const cfg = embeddingConfig(settings);
  const library = await store.listVideos();
  const indexes = await listEmbeddingIndexes();
  const byId = new Map(indexes.map((d: any) => [d.id, d]));
  const videos: any[] = [];
  let chunks = 0;
  let embedded = 0;
  let bytes = 0;
  for (const v of library) {
    const doc = byId.get(v.id);
    const chunksHere = doc ? doc.chunks.length : 0;
    const embeddedHere = doc ? doc.chunks.filter((c: any) => c && typeof c.vec === 'string' && c.vec.length > 0).length : 0;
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
  const probeResult =
    cfg.enabled && probe
      ? await probeEmbedding(cfg, { signal, fetchImpl, timeoutMs: 1200 })
      : { ok: false, reachable: false, modelInstalled: false, error: cfg.enabled ? 'not probed' : 'disabled', ms: 0 };
  const needsReindex = videos.filter((v: any) => !v.indexed).map((v: any) => v.id);
  return {
    schema: EMBEDDING_SCHEMA,
    provider: cfg.provider,
    enabled: cfg.enabled,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    dim: videos.find((v: any) => v.dim)?.dim || 0,
    probe: probeResult,
    ready: Boolean(cfg.enabled && probeResult.reachable && probeResult.modelInstalled && needsReindex.length === 0 && chunks > 0),
    totals: { videos: library.length, indexedVideos: videos.filter((v: any) => v.indexed).length, chunks, embedded, missing: Math.max(0, chunks - embedded), bytes },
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
export async function hitMeta(videoId: any) {
  const v = (await store.listVideos()).find((x: any) => x.id === videoId);
  return v ? metaKnowledge(v) : null;
}
