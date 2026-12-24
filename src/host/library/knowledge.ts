/** Knowledge-base helpers: tags, search across the library, and portable knowledge packs. */
import { promises as fs, type Stats } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import * as store from './store.ts';
import { collectionMatches, normCollectionPaths } from './collections.ts';
import { renderNotesMarkdown } from '../ai/markdown.ts';
import { tokenize, tokenizeIndex } from '../shared/text.ts';
import { mapLimit } from '../shared/map-limit.ts';
import { errorLike } from '../shared/errors.ts';
import type { Card, ChatEntry, Notes, QuizItem, SummaryFile, Transcript, VideoMeta } from '../shared/types.ts';

/** The meta fields metaKnowledge() reads; both VideoMeta and VideoSummary satisfy it. */
export interface KnowledgeMetaInput {
  id: string;
  platform?: string | undefined;
  title?: string | undefined;
  author?: string | undefined;
  duration?: number | undefined;
  url?: string | undefined;
  tags?: string[] | undefined;
  collections?: string[] | undefined;
  favorite?: boolean | undefined;
  studiedAt?: string | null | undefined;
  review?: unknown;
  transcriptSource?: string | null | undefined;
  transcriptChars?: number | undefined;
  summary?: unknown;
  notes?: unknown;
  cardCount?: number | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
}

/** The compact library metadata projection returned by metaKnowledge(). */
export interface KnowledgeMeta {
  id: string;
  platform: string;
  title: string;
  author: string;
  duration: number;
  url: string;
  tags: string[];
  collections: string[];
  favorite: boolean;
  studiedAt: string | null;
  state: string;
  reviewCount: number;
  lastReviewedAt: string | null;
  transcriptSource: string | null;
  transcriptChars: number;
  hasSummary: boolean;
  hasNotes: boolean;
  cardCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

/** A searchLibrary() hit: the metaKnowledge projection plus a matching snippet. */
export interface LibrarySearchHit extends KnowledgeMeta {
  snippet: string;
}

/** A searchLibraryScored() hit: the searchLibrary shape plus its relevance score and matched terms. */
export interface LibraryScoredHit extends LibrarySearchHit {
  score: number;
  matchedTerms: string[];
}

/** Options accepted by searchLibrary() and searchLibraryScored(). */
export interface LibrarySearchOptions {
  platform?: string | undefined;
  tag?: string | undefined;
  collection?: string | undefined;
  limit?: number | undefined;
}

/** A pack manifest item: the exported knowledge meta plus the bundle files written for it. */
export interface KnowledgePackItem extends KnowledgeMeta {
  files: string[];
}

/** The manifest.json document of a portable knowledge pack. */
export interface KnowledgePackManifest {
  schema: string;
  generator: string;
  generatorVersion: string;
  kind: string;
  profile: string;
  exportedAt: string;
  count: number;
  includes: { transcript: boolean; chat: boolean; media: boolean; cookies: boolean };
  items: KnowledgePackItem[];
}

/** Options for buildKnowledgePack(). */
export interface BuildKnowledgePackOptions {
  outDir?: string | undefined;
  includeTranscript?: boolean | undefined;
  includeChat?: boolean | undefined;
}

/** Result of buildKnowledgePack(). */
export interface KnowledgePackResult {
  dir: string;
  manifest: KnowledgePackManifest;
}

/** One item error of importKnowledgePack(). */
export interface KnowledgePackItemError {
  id: string;
  message: string;
}

/** One merge conflict (a field of a video whose local value was kept). */
export interface ImportConflict {
  id: string;
  field: string;
  /** Compact preview of the value that was kept (local). Absent only when a caller strips it. */
  local?: string | undefined;
  /** Compact preview of the pack's differing value that was not applied. */
  incoming?: string | undefined;
}

/** Result of importKnowledgePack(). */
export interface ImportKnowledgePackResult {
  dir: string;
  total: number;
  imported: string[];
  skipped: string[];
  errors: KnowledgePackItemError[];
  /** Videos whose artifacts were merged with the local copies (merge mode only). */
  merged: string[];
  /** Stable list of fields where merge kept the local value instead of the pack's. */
  conflicts: ImportConflict[];
}

/** Import modes: merge (explicit mode='merge'), replace and skip (legacy default when neither flag is set). */
export type ImportMode = 'merge' | 'replace' | 'skip';

/** Options for importKnowledgePack(). isBusy is an optional running-job probe. */
export interface ImportKnowledgePackOptions {
  /** Legacy overwrite flag: true means replace, false/undefined means skip (legacy default). */
  overwrite?: boolean | undefined;
  /** Explicit mode; takes precedence over overwrite when both are given. */
  mode?: ImportMode | undefined;
  isBusy?: ((id: string) => boolean) | undefined;
}

export function normTag(t: unknown) {
  return String(t ?? '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}
export function normTags(v: unknown) {
  let arr: unknown[] = [];
  if (Array.isArray(v)) arr = v;
  else if (typeof v === 'string') arr = v.split(/[,，;；]/);
  const out: string[] = [];
  for (const t of arr) {
    const n = normTag(t);
    if (n && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 30);
}
export function metaKnowledge(meta: KnowledgeMetaInput): KnowledgeMeta {
  const review = store.normalizeReview(meta.review);
  return {
    id: meta.id,
    platform: meta.platform || 'bilibili',
    title: meta.title || '',
    author: meta.author || '',
    duration: meta.duration || 0,
    url: meta.url || '',
    tags: normTags(meta.tags),
    collections: Array.isArray(meta.collections) ? meta.collections : [],
    favorite: Boolean(meta.favorite),
    studiedAt: meta.studiedAt || null,
    state: review.state,
    reviewCount: review.count,
    lastReviewedAt: review.lastReviewedAt,
    transcriptSource: meta.transcriptSource || null,
    transcriptChars: meta.transcriptChars || 0,
    hasSummary: Boolean(meta.summary),
    hasNotes: Boolean(meta.notes),
    cardCount: meta.cardCount || 0,
    createdAt: meta.createdAt || null,
    updatedAt: meta.updatedAt || null,
  };
}
async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Files whose content feeds the full-library search index; their stat signature invalidates the cache. */
const SEARCH_FILES = ['meta.json', 'notes.json', 'cards.json', 'quiz.json', 'summary.json', 'transcript.json'];

/** Upper bound for the in-process search cache; oldest-inserted entries are evicted first (Map order). */
export const SEARCH_CACHE_MAX = 500;

/** Persisted search-index schema/version. A mismatch (or an unreadable payload) is ignored and rebuilt. */
export const SEARCH_INDEX_SCHEMA = 'dsh-vidglean/search-index@2';
export const SEARCH_INDEX_VERSION = 2;
/** Persistent search index: derived data, safe to delete, rebuilt on the next search. */
export const SEARCH_INDEX_FILE = join(store.DATA_ROOT, 'cache', 'search-index.json');
/** Cross-process lock guarding writes to SEARCH_INDEX_FILE (plugin host + CLI can both write it). */
export const SEARCH_INDEX_LOCK_FILE = join(store.DATA_ROOT, 'cache', 'search-index.lock');
/** Defaults for the cross-process search-index write lock; env vars below override per call (test-friendly). */
export const SEARCH_INDEX_LOCK_WAIT_MS = 2000;
export const SEARCH_INDEX_LOCK_RETRY_MS = 25;
export const SEARCH_INDEX_LOCK_STALE_MS = 30000;

/** One in-memory search document: the raw meta plus its indexed text, lowercased text and token set. */
export interface SearchDoc {
  meta: VideoMeta;
  text: string;
  hay: string;
  tokens: Set<string>;
  /** Token frequencies used to build the inverted index postings. */
  tf?: Map<string, number> | undefined;
}

interface SearchCacheEntry {
  sig: string;
  doc: SearchDoc | null;
}

/**
 * In-memory inverted index: token -> (video dir name -> term frequency). It is derived from the
 * cached documents and persisted alongside them (schema @2). Candidate selection for a query is a
 * postings lookup + set intersection instead of checking every document's token Set.
 */
const searchPostings = new Map<string, Map<string, number>>();
/** Reverse map: video dir name -> tokens it contributes (so a rebuild/removal can unindex exactly). */
const searchPostingDocs = new Map<string, string[]>();

function unindexPostings(name: string) {
  const old = searchPostingDocs.get(name);
  if (!old) return;
  for (const term of old) {
    const docs = searchPostings.get(term);
    if (!docs) continue;
    docs.delete(name);
    if (docs.size === 0) searchPostings.delete(term);
  }
  searchPostingDocs.delete(name);
}

function indexPostings(name: string, doc: SearchDoc | null) {
  unindexPostings(name);
  if (!doc) return;
  const terms: string[] = [];
  for (const [term, n] of doc.tf ?? new Map<string, number>()) {
    let docs = searchPostings.get(term);
    if (!docs) {
      docs = new Map<string, number>();
      searchPostings.set(term, docs);
    }
    docs.set(name, n);
    terms.push(term);
  }
  searchPostingDocs.set(name, terms);
}

/** Does the posting list of one term contain this video? */
function postingsHave(term: string, name: string): boolean {
  return Boolean(searchPostings.get(term)?.has(name));
}

/** Union of the posting lists for a term list (any-term candidate set for partial-match scoring). */
function postingUnion(terms: string[]): Set<string> {
  const out = new Set<string>();
  for (const term of terms) for (const name of searchPostings.get(term)?.keys() ?? []) out.add(name);
  return out;
}
interface SearchIndexWrapper {
  schema?: unknown;
  version?: unknown;
  encoding?: unknown;
  data?: unknown;
  postings?: unknown;
}
interface SearchIndexLockRecord {
  pid?: unknown;
  ts?: unknown;
  token?: unknown;
}
interface SearchIndexEntry {
  n: string;
  s: string;
  m: VideoMeta;
  t: string;
  k: string[];
}

const searchCache = new Map<string, SearchCacheEntry>();
let searchBuilds = 0;
let searchLoads = 0;
let searchSaves = 0;
let searchIndexLoaded = false;
let searchIndexLoad: Promise<void> | null = null;
/** The persisted index existed but could not be used (corrupt / wrong version); rewrite it after the next scan. */
let searchIndexBroken = false;
/** Serialize persisted-index writes: overlapping searches must not clobber each other's snapshot. */
let searchSaveTail = Promise.resolve();
/** A snapshot was skipped because another live process held the write lock; retry on the next scan. */
let searchSavePending = false;

/* ---------- cross-process search-index write lock ---------- */

/** Lock tunables. Read on every call so tests can use short waits/timeouts via env vars. */
function searchIndexLockConfig() {
  const n = (name: string, fallback: number) => {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    waitMs: n('VIDGLEAN_SEARCH_LOCK_WAIT_MS', SEARCH_INDEX_LOCK_WAIT_MS),
    retryMs: n('VIDGLEAN_SEARCH_LOCK_RETRY_MS', SEARCH_INDEX_LOCK_RETRY_MS),
    staleMs: n('VIDGLEAN_SEARCH_LOCK_STALE_MS', SEARCH_INDEX_LOCK_STALE_MS),
  };
}

/** Is a pid a live process? EPERM means it exists but belongs to another user (still alive). */
function searchLockPidAlive(pid: unknown) {
  if (!Number.isInteger(pid) || typeof pid !== 'number' || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errorLike(e).code === 'EPERM';
  }
}

const searchLockSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Windows-only transient errors seen while another process removes/replaces the lock file. */
const TRANSIENT_LOCK_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Take cache/search-index.lock with O_EXCL ("wx") for one persisted-index write. A lock left by
 * a dead pid, our own leftover pid, or older than staleMs is removed and retried. Waits at most
 * waitMs for another live process to release it. Returns null when the lock is still held (the
 * caller skips this write: best effort, never throws) or when the lock file cannot be created.
 */
async function acquireSearchIndexLock(): Promise<{ file: string; token: string } | null> {
  const cfg = searchIndexLockConfig();
  const file = SEARCH_INDEX_LOCK_FILE;
  const token = randomUUID();
  const deadline = Date.now() + cfg.waitMs;
  try {
    await fs.mkdir(join(file, '..'), { recursive: true });
  } catch {
    return null;
  }
  for (;;) {
    let fh: FileHandle | null = null;
    try {
      fh = await fs.open(file, 'wx');
    } catch (e) {
      // Windows reports EPERM/EACCES/EBUSY (not EEXIST) while another process is removing the
      // lock file or has it briefly open; that is a transient "held" state, not a real failure.
      // Treat it like EEXIST and retry until the deadline instead of giving up on this write.
      const code = errorLike(e).code;
      if (code !== 'EEXIST' && !TRANSIENT_LOCK_CODES.has(String(code))) return null;
    }
    if (fh) {
      try {
        await fh.writeFile(JSON.stringify({ pid: process.pid, ts: Date.now(), token }), 'utf8');
        await fh.close();
        return { file, token };
      } catch {
        await fh.close().catch(() => {});
        await fs.rm(file, { force: true }).catch(() => {});
        return null;
      }
    }
    // Someone holds the lock (or is in the tiny window between open and write).
    let raw: string | null = null;
    let mtimeMs = Date.now();
    try {
      raw = await fs.readFile(file, 'utf8');
      mtimeMs = (await fs.stat(file)).mtimeMs;
    } catch (e) {
      const code = errorLike(e).code;
      if (code === 'ENOENT') continue; // released while we looked; retry immediately
      if (TRANSIENT_LOCK_CODES.has(String(code))) {
        // The holder is mid-remove (Windows EPERM/EACCES/EBUSY): sleep and look again.
        if (Date.now() >= deadline) return null;
        await searchLockSleep(Math.min(cfg.retryMs, Math.max(1, deadline - Date.now())));
        continue;
      }
      return null;
    }
    let rec: SearchIndexLockRecord | null = null;
    try {
      const parsedRec: unknown = JSON.parse(raw);
      rec = parsedRec && typeof parsedRec === 'object' ? (parsedRec as SearchIndexLockRecord) : null;
    } catch {}
    const recOk = rec !== null && typeof rec === 'object' && Number.isInteger(rec.pid) && typeof rec.token === 'string' && Number.isFinite(Number(rec.ts));
    const age = recOk && rec ? Date.now() - Number(rec.ts) : Date.now() - mtimeMs;
    // Own pid with a fresh ts can only be a leftover from a previous crashed run: our writes are
    // serialized by searchSaveTail, so this process never holds two search-index locks at once.
    const alive = Boolean(rec && recOk && rec.pid !== process.pid && searchLockPidAlive(rec.pid));
    const stale = !recOk ? age > cfg.staleMs : !alive || age > cfg.staleMs;
    if (stale) {
      // Re-read before breaking the lock so we do not remove a fresh lock another waiter took.
      let againRaw: string | null = null;
      try {
        againRaw = await fs.readFile(file, 'utf8');
      } catch {}
      let sameLock = false;
      try {
        if (recOk && rec) {
          const again: unknown = JSON.parse(againRaw ?? '');
          const againRec = again && typeof again === 'object' ? (again as SearchIndexLockRecord) : null;
          sameLock = Boolean(againRec && againRec.token === rec.token && againRec.pid === rec.pid && Number(againRec.ts) === Number(rec.ts));
        } else {
          sameLock = againRaw === raw;
        }
      } catch {}
      if (sameLock) await fs.rm(file, { force: true }).catch(() => {});
    }
    if (Date.now() >= deadline) return null;
    await searchLockSleep(Math.min(cfg.retryMs, Math.max(1, deadline - Date.now())));
  }
}

/** Release our search-index lock. Only removes the file when the token still matches; failures swallowed. */
async function releaseSearchIndexLock(held: { file: string; token: string }) {
  for (let i = 0; i < 5; i++) {
    try {
      const raw = await fs.readFile(held.file, 'utf8').catch(() => null);
      if (raw !== null) {
        try {
          const parsed: unknown = JSON.parse(raw);
          const token = parsed && typeof parsed === 'object' ? (parsed as { token?: unknown }).token : undefined;
          if (token !== held.token) return; // not ours (should not happen)
        } catch {
          return;
        }
      }
      await fs.rm(held.file, { force: true });
      return;
    } catch {
      await searchLockSleep(10 * (i + 1));
    }
  }
}

/**
 * Drop the in-process search cache (tests/diagnostics). The persisted index stays on disk and is
 * reloaded on the next search, which is also how a process restart warms up. Normal invalidation is
 * per-file stat-signature based.
 */
export function clearSearchCache() {
  searchCache.clear();
  searchPostings.clear();
  searchPostingDocs.clear();
  searchIndexLoaded = false;
  searchIndexLoad = null;
  searchIndexBroken = false;
  searchSavePending = false;
}
/** Small diagnostic view: cached videos, per-video rebuilds, entries restored from disk, persisted writes. */
export function searchCacheStats() {
  return { size: searchCache.size, builds: searchBuilds, loads: searchLoads, saves: searchSaves };
}

/**
 * Per-video signature over every file the index reads: name + size + mtimeMs + ctimeMs + ino, '-' when absent.
 * mtime+size alone can miss a same-length rewrite whose mtime was restored (utimes), so ctimeMs and the
 * inode are part of the signature too (ctime changes on every content write, inode on atomic replace).
 */
async function searchSignature(dir: string) {
  // Stat the six index files in parallel; a sequential loop cost 6 serial syscalls per video
  // and a full search() stats every video before it can replay hits from the cache.
  const stats = await Promise.all(
    SEARCH_FILES.map((f) =>
      fs.stat(join(dir, f)).then(
        (st: Stats) => `${f}:${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`,
        () => `${f}:-`
      )
    )
  );
  return stats.join('|');
}

/** Insert or refresh one cache entry in insertion order, evicting the oldest entries over SEARCH_CACHE_MAX. */
function putSearchCache(name: string, entry: SearchCacheEntry) {
  searchCache.delete(name);
  searchCache.set(name, entry);
  indexPostings(name, entry.doc);
  while (searchCache.size > SEARCH_CACHE_MAX) {
    const oldest = searchCache.keys().next().value;
    if (oldest === undefined) break;
    searchCache.delete(oldest);
    unindexPostings(oldest);
  }
}

/** Build the in-memory document for one video from the raw JSON files (no char truncation). */
async function buildSearchDoc(dir: string): Promise<SearchDoc | null> {
  const meta = await readJson<VideoMeta | null>(join(dir, 'meta.json'), null);
  if (!meta) return null;
  const tags = normTags(meta.tags);
  const textParts: unknown[] = [meta.title, meta.author, meta.desc || '', tags.join(' '), (meta.collections || []).join(' ')];
  try {
    const notes = await readJson<Notes | null>(join(dir, 'notes.json'), null);
    if (notes)
      textParts.push(
        notes.title || '',
        notes.overview || '',
        ...(notes.takeaways || []),
        ...(notes.tips || []),
        ...(notes.concepts || []).map((c: { term?: string; meaning?: string }) => `${c.term} ${c.meaning}`),
        ...(notes.formulas || []).map((f: { name?: string; value?: string; note?: string }) => `${f.name} ${f.value} ${f.note || ''}`),
        ...(notes.chapters || []).flatMap((c: { title?: string; summary?: string; points?: Array<{ title?: string; detail?: string; evidence?: Array<{ quote?: string }> }> }) => [
          c.title || '',
          c.summary || '',
          ...(c.points || []).flatMap((p) => [p.title || '', p.detail || '', ...(p.evidence || []).map((e) => e.quote || '')]),
        ])
      );
  } catch {}
  try {
    const cards = await readJson<Card[] | null>(join(dir, 'cards.json'), null);
    if (Array.isArray(cards)) textParts.push(...cards.flatMap((c) => [c.q || '', c.a || '']));
  } catch {}
  try {
    const quiz = await readJson<QuizItem[] | null>(join(dir, 'quiz.json'), null);
    if (Array.isArray(quiz)) textParts.push(...quiz.flatMap((x) => [x.q || '', ...(x.options || []), x.explain || '']));
  } catch {}
  try {
    const sum = await readJson<SummaryFile | null>(join(dir, 'summary.json'), null);
    // Full summary text: no silent 8000-char cut anymore.
    if (sum?.text) textParts.push(String(sum.text));
  } catch {}
  try {
    const tr = await readJson<Transcript | null>(join(dir, 'transcript.json'), null);
    // Full transcript text: no silent 20000-char cut anymore.
    if (tr?.segments) textParts.push(tr.segments.map((s) => s.text).join(' '));
  } catch {}
  const text = textParts.filter((p): p is string => typeof p === 'string' && p.length > 0).join('\n');
  const hay = text.toLowerCase();
  // Index tokens include CJK unigrams so a one-character query can match a multi-character word.
  const all = tokenizeIndex(hay);
  const tokens = new Set(all);
  const tf = new Map<string, number>();
  for (const term of all) tf.set(term, (tf.get(term) || 0) + 1);
  return { meta, text, hay, tokens, tf };
}

/* ------------------------------ persistent search index ------------------------------ */
/**
 * Serialize the current in-memory cache into the on-disk wrapper. The entry payload is gzip +
 * base64 so long transcripts/token sets do not turn into a multi-megabyte pretty-printed file;
 * the wrapper stays plain JSON (schema/version visible; corrupt or old files are simply rebuilt).
 */
function encodeSearchIndex() {
  const entries: SearchIndexEntry[] = [];
  for (const [name, entry] of searchCache) {
    if (!entry?.doc) continue;
    entries.push({ n: name, s: entry.sig, m: entry.doc.meta, t: entry.doc.text, k: [...entry.doc.tokens] });
  }
  const gz = gzipSync(Buffer.from(JSON.stringify(entries), 'utf8')).toString('base64');
  // Inverted index payload (schema @2): term -> [video dir name, term frequency] pairs. It is
  // derived from the same documents; a mismatch/corruption just rebuilds it from entries.
  const postings: Array<[string, Array<[string, number]>]> = [];
  for (const [term, docs] of searchPostings) postings.push([term, [...docs]]);
  const postingsGz = gzipSync(Buffer.from(JSON.stringify(postings), 'utf8')).toString('base64');
  return JSON.stringify({
    schema: SEARCH_INDEX_SCHEMA,
    version: SEARCH_INDEX_VERSION,
    savedAt: new Date().toISOString(),
    encoding: 'gzip+base64',
    data: gz,
    postings: postingsGz,
  });
}

/** Validate one decoded persisted index entry; null when any field has the wrong shape. */
function asSearchIndexEntry(raw: unknown): SearchIndexEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const e = raw as { n?: unknown; s?: unknown; m?: unknown; t?: unknown; k?: unknown };
  if (
    typeof e.n !== 'string' ||
    !e.n ||
    typeof e.s !== 'string' ||
    !e.m ||
    typeof e.m !== 'object' ||
    typeof e.t !== 'string' ||
    !Array.isArray(e.k) ||
    e.k.some((t) => typeof t !== 'string')
  )
    return null;
  return { n: e.n, s: e.s, m: e.m as VideoMeta, t: e.t, k: e.k as string[] };
}

/**
 * Restore entries from the persisted index once per cache generation. Any problem (missing,
 * invalid JSON, wrong schema/version, bad encoding or malformed entry) is treated as a cold cache:
 * the next scan rebuilds from the source JSON files and rewrites the file. Never throws.
 */
async function loadSearchIndex() {
  if (searchIndexLoaded) return;
  if (searchIndexLoad) {
    await searchIndexLoad;
    return;
  }
  searchIndexLoad = (async () => {
    // Do NOT flip searchIndexLoaded until the load has actually finished: two concurrent
    // searches on a cold cache must both await this promise, not treat the cache as ready
    // while entries are still being parsed (which made the second search rebuild everything).
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fs.readFile(SEARCH_INDEX_FILE, 'utf8'));
    } catch (e) {
      // ENOENT is a normal cold start; an unreadable/corrupt file is repaired after the next scan.
      if (errorLike(e).code !== 'ENOENT') searchIndexBroken = true;
      return;
    }
    const wrapper = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as SearchIndexWrapper) : null;
    if (!wrapper || wrapper.schema !== SEARCH_INDEX_SCHEMA || wrapper.version !== SEARCH_INDEX_VERSION || wrapper.encoding !== 'gzip+base64' || typeof wrapper.data !== 'string') {
      searchIndexBroken = true;
      return;
    }
    let rawEntries: unknown;
    try {
      rawEntries = JSON.parse(gunzipSync(Buffer.from(wrapper.data, 'base64')).toString('utf8'));
    } catch {
      searchIndexBroken = true;
      return;
    }
    if (!Array.isArray(rawEntries)) {
      searchIndexBroken = true;
      return;
    }
    let loaded = 0;
    for (const rawEntry of rawEntries as unknown[]) {
      const e = asSearchIndexEntry(rawEntry);
      if (!e) continue;
      // Valid per-entry shape: restore it with the same in-memory doc shape buildSearchDoc produces.
      // The persisted per-entry token array is the tf source: rebuild the postings from it, so a
      // legacy/missing postings payload still yields a correct inverted index (frequency=1).
      const tf = new Map<string, number>();
      for (const term of e.k) tf.set(term, (tf.get(term) || 0) + 1);
      putSearchCache(e.n, { sig: e.s, doc: { meta: e.m, text: e.t, hay: e.t.toLowerCase(), tokens: new Set(e.k), tf } });
      loaded++;
    }
    // Prefer the persisted postings payload when present; if it is missing/corrupt, the postings
    // rebuilt from entries above remain valid (still an inverted index, just without frequencies).
    if (typeof wrapper.postings === 'string') {
      try {
        const rawPostings: unknown = JSON.parse(gunzipSync(Buffer.from(wrapper.postings, 'base64')).toString('utf8'));
        if (Array.isArray(rawPostings)) {
          const restored = new Map<string, Map<string, number>>();
          for (const raw of rawPostings as unknown[]) {
            if (!Array.isArray(raw) || typeof raw[0] !== 'string' || !Array.isArray(raw[1])) continue;
            const term = raw[0] as string;
            const list = new Map<string, number>();
            for (const pair of raw[1] as unknown[]) {
              if (Array.isArray(pair) && typeof pair[0] === 'string' && Number.isFinite(Number(pair[1]))) list.set(pair[0], Math.max(1, Math.trunc(Number(pair[1]))));
            }
            if (list.size) restored.set(term, list);
          }
          searchPostings.clear();
          searchPostingDocs.clear();
          for (const [term, docs] of restored) {
            searchPostings.set(term, docs);
            for (const name of docs.keys()) {
              const arr = searchPostingDocs.get(name);
              if (arr) arr.push(term);
              else searchPostingDocs.set(name, [term]);
            }
          }
        }
      } catch {
        // Postings rebuilt from the entries are already in place.
      }
    }
    searchLoads += loaded;
  })();
  try {
    await searchIndexLoad;
    searchIndexLoaded = true;
  } finally {
    searchIndexLoad = null;
  }
}

/** Snapshot the cache now and write it after earlier writes finish (best effort, never throws). */
function saveSearchIndex() {
  const payload = encodeSearchIndex();
  searchSaveTail = searchSaveTail.then(
    async () => {
      // Cross-process lock: another live host/CLI may be writing the same derived index. If it
      // stays held for the whole wait budget we skip this write (never fail the search) and
      // remember to retry on the next scan; the index is derived data rebuilt from source files.
      const held = await acquireSearchIndexLock().catch(() => null);
      if (!held) {
        searchSavePending = true;
        return;
      }
      try {
        // atomicWrite's tmp+rename keeps a concurrent reader from seeing a half-written index.
        await store.atomicWrite(SEARCH_INDEX_FILE, payload);
        searchSaves++;
        searchIndexBroken = false;
        searchSavePending = false;
      } catch {
      } finally {
        await releaseSearchIndexLock(held);
      }
    },
    async () => {}
  );
  return searchSaveTail;
}

/**
 * Remove one video from the search cache immediately (call after deleting its library dir) and
 * rewrite the persisted index when it has already been loaded; otherwise the next search prunes it.
 */
export async function forgetSearchVideo(id: string | number | null | undefined) {
  let name = '';
  try {
    name = store.safeId(id);
  } catch {
    return;
  }
  searchCache.delete(name);
  unindexPostings(name);
  if (searchIndexLoaded && !searchIndexBroken) await saveSearchIndex();
}

/**
 * Full-library search over titles, authors, tags, summaries, notes, cards, quiz and the full transcript.
 * CJK is matched with bigrams (+ unigrams at index time), English by word, stopwords are dropped; every
 * query token must be present (AND). Results keep the metaKnowledge shape plus a snippet.
 */
export async function searchLibrary(query: unknown, { platform = '', tag = '', collection = '', limit = 20 }: LibrarySearchOptions = {}): Promise<LibrarySearchHit[]> {
  const q = String(query || '').trim();
  const terms = tokenize(q);
  // A non-empty query made only of stopwords/punctuation has nothing to match; an empty query lists all.
  if (q && !terms.length) return [];
  const max = Math.trunc(Number(limit));
  if (Number.isFinite(max) && max <= 0) return [];
  await loadSearchIndex();
  const names = (await fs.readdir(store.LIB_DIR).catch(() => [] as string[])).filter((n) => !n.startsWith('.'));
  const present = new Set(names);
  let indexDirty = searchIndexBroken || searchSavePending;
  // Drop cache entries for videos that no longer exist.
  for (const key of searchCache.keys())
    if (!present.has(key)) {
      searchCache.delete(key);
      unindexPostings(key);
      indexDirty = true;
    }
  const hits: LibrarySearchHit[] = [];
  // Chunked bounded fan-out: within a chunk of 16 videos the signature checks run in parallel,
  // but we still stop as soon as `limit` hits are collected (so a warm search over a large
  // library does not stat every video). Listing order is preserved.
  const CHUNK = 16;
  /** Read or (re)build one cached search entry for a video directory. */
  const entryFor = async (name: string): Promise<SearchCacheEntry> => {
    const dir = join(store.LIB_DIR, name);
    const sig = await searchSignature(dir);
    let entry = searchCache.get(name);
    if (!entry || entry.sig !== sig) {
      entry = { sig, doc: await buildSearchDoc(dir) };
      putSearchCache(name, entry);
      searchBuilds++;
      indexDirty = true;
    }
    return entry;
  };
  for (let start = 0; start < names.length && hits.length < limit; start += CHUNK) {
    const chunk = names.slice(start, start + CHUNK);
    const entries = await mapLimit(chunk, CHUNK, entryFor);
    for (let ci = 0; ci < entries.length; ci++) {
      const entry = entries[ci];
      if (!entry) continue;
      const doc = entry.doc;
      if (!doc) continue;
      const entryName = chunk[ci] ?? '';
      const meta = doc.meta;
      if (platform && (meta.platform || 'bilibili') !== platform) continue;
      const tags = normTags(meta.tags);
      if (tag && !tags.includes(normTag(tag))) continue;
      if (collection && !collectionMatches(meta.collections, collection)) continue;
      // Postings lookup: every query term must list this video (still guarded by doc.tokens for a
      // rebuilt-but-not-yet-reindexed entry, which is equal to the old check).
      if (terms.length && !terms.every((tm) => doc.tokens.has(tm) && postingsHave(tm, entryName))) continue;
      let snippet = '';
      if (terms.length) {
        // Prefer the earliest query token that appears verbatim; fall back to a particle-stripped match.
        let i = -1;
        for (const t of terms) {
          const at = doc.hay.indexOf(t);
          if (at >= 0 && (i < 0 || at < i)) i = at;
        }
        if (i < 0) i = doc.hay.indexOf(q.toLowerCase());
        if (i >= 0)
          snippet = doc.text
            .slice(Math.max(0, i - 50), i + 170)
            .replace(/\s+/g, ' ')
            .trim();
      }
      hits.push({ ...metaKnowledge(meta), snippet });
      if (hits.length >= limit) break;
    }
  }
  // Persist new/refreshed entries (and repair a corrupt/old index or drop deleted videos) so the
  // next process can answer without rebuilding everything. Write failures never fail the search.
  if (indexDirty) await saveSearchIndex();
  return hits;
}

/**
 * Rank library videos for a natural-language question: tokenise it, score each video by the summed
 * IDF of the query tokens it contains (plus a small title boost), and return the best `limit`
 * candidates with their metadata, snippet and matched terms. Unlike searchLibrary (strict AND,
 * listing order) this allows partial matches and sorts by relevance, which is what cross-video Q&A
 * needs: a question contains many bigrams that no single video transcript contains verbatim.
 */
export async function searchLibraryScored(query: unknown, { platform = '', tag = '', collection = '', limit = 5 }: LibrarySearchOptions = {}): Promise<LibraryScoredHit[]> {
  const q = String(query || '').trim();
  const terms = [...new Set(tokenize(q))];
  if (!terms.length) return [];
  const max = Math.trunc(Number(limit));
  if (Number.isFinite(max) && max <= 0) return [];
  await loadSearchIndex();
  const names = (await fs.readdir(store.LIB_DIR).catch(() => [] as string[])).filter((n) => !n.startsWith('.'));
  const present = new Set(names);
  let indexDirty = searchIndexBroken || searchSavePending;
  for (const key of searchCache.keys())
    if (!present.has(key)) {
      searchCache.delete(key);
      unindexPostings(key);
      indexDirty = true;
    }
  const docs: Array<{ doc: SearchDoc; order: number; name: string }> = [];
  let order = 0;
  const CHUNK = 16;
  const entryFor = async (name: string): Promise<SearchCacheEntry> => {
    const dir = join(store.LIB_DIR, name);
    const sig = await searchSignature(dir);
    let entry = searchCache.get(name);
    if (!entry || entry.sig !== sig) {
      entry = { sig, doc: await buildSearchDoc(dir) };
      putSearchCache(name, entry);
      searchBuilds++;
      indexDirty = true;
    }
    return entry;
  };
  // Unlike searchLibrary this scans every video (no early exit): relevance ranking needs all DFs.
  for (let start = 0; start < names.length; start += CHUNK) {
    const chunk = names.slice(start, start + CHUNK);
    const entries = await mapLimit(chunk, CHUNK, entryFor);
    for (let ci = 0; ci < entries.length; ci++) {
      const entry = entries[ci];
      if (!entry) continue;
      const doc = entry.doc;
      if (!doc) continue;
      const meta = doc.meta;
      if (platform && (meta.platform || 'bilibili') !== platform) continue;
      const tags = normTags(meta.tags);
      if (tag && !tags.includes(normTag(tag))) continue;
      if (collection && !collectionMatches(meta.collections, collection)) continue;
      docs.push({ doc, order: order++, name: chunk[ci] ?? '' });
    }
  }
  const n = docs.length;
  if (n) {
    // Postings prefilter: docs that contain none of the query terms cannot score. (The per-doc
    // tokens check below stays as the final word after any rebuild.)
    const candidates = postingUnion(terms);
    const df = new Map<string, number>();
    for (const { doc } of docs) for (const t of terms) if (doc.tokens.has(t)) df.set(t, (df.get(t) || 0) + 1);
    const idf = (t: string) => Math.log(1 + (n - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
    const scored: Array<{ hit: LibraryScoredHit; score: number; order: number }> = [];
    for (const { doc, order: ord, name } of docs) {
      // Postings prefilter: a video that no query term's posting list contains cannot match.
      if (candidates && !candidates.has(name)) continue;
      const matched = terms.filter((t) => doc.tokens.has(t));
      if (!matched.length) continue;
      const meta = doc.meta;
      const titleTokens = new Set(tokenizeIndex(String(meta.title || '').toLowerCase()));
      let score = 0;
      for (const t of matched) score += idf(t) * (titleTokens.has(t) ? 1.5 : 1);
      let s = -1;
      for (const t of matched) {
        const at = doc.hay.indexOf(t);
        if (at >= 0 && (s < 0 || at < s)) s = at;
      }
      if (s < 0) s = doc.hay.indexOf(q.toLowerCase());
      const snippet =
        s >= 0
          ? doc.text
              .slice(Math.max(0, s - 50), s + 200)
              .replace(/\s+/g, ' ')
              .trim()
          : '';
      scored.push({ hit: { ...metaKnowledge(meta), snippet, score: Math.round(score * 1000) / 1000, matchedTerms: matched }, score, order: ord });
    }
    scored.sort((a, b) => b.score - a.score || a.order - b.order);
    const top = scored.slice(0, Number.isFinite(max) ? max : 5).map((x) => x.hit);
    if (indexDirty) await saveSearchIndex();
    return top;
  }
  if (indexDirty) await saveSearchIndex();
  return [];
}
/** Build a portable, read-only knowledge pack (no cookies, no media): manifest + markdown + json. */
export async function buildKnowledgePack(
  ids: string[] | null,
  { outDir, includeTranscript = false, includeChat = false }: BuildKnowledgePackOptions = {}
): Promise<KnowledgePackResult> {
  const all = await store.listVideos();
  const chosen = ids && ids.length ? all.filter((v) => ids.includes(v.id)) : all;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = outDir || join(store.DATA_ROOT, 'exports', `knowledge-pack-${stamp}`);
  await fs.mkdir(dir, { recursive: true });
  let generatorVersion = '0.0.0';
  try {
    const pkg: unknown = JSON.parse(await fs.readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
    const version = pkg && typeof pkg === 'object' ? (pkg as { version?: unknown }).version : undefined;
    if (typeof version === 'string' && version) generatorVersion = version;
  } catch {}
  const manifest: KnowledgePackManifest = {
    schema: 'dsh-vidglean/knowledge-pack@1',
    generator: 'dsh-vidglean',
    generatorVersion,
    kind: 'knowledge-pack',
    profile: 'share',
    exportedAt: new Date().toISOString(),
    count: 0,
    includes: { transcript: Boolean(includeTranscript), chat: Boolean(includeChat), media: false, cookies: false },
    items: [],
  };
  for (const v of chosen) {
    const data = await store.getVideo(v.id);
    if (!data) continue;
    const sub = join(dir, 'videos', v.id);
    await fs.mkdir(sub, { recursive: true });
    const m = data.meta;
    // Project meta: strip local absolute paths (files, local cover) before sharing.
    const metaProj: VideoMeta = { ...m };
    delete metaProj.files;
    if (metaProj.cover && !/^https?:/i.test(metaProj.cover)) delete metaProj.cover;
    const files: string[] = ['meta.json'];
    await fs.writeFile(join(sub, 'meta.json'), JSON.stringify(metaProj, null, 2), 'utf8');
    if (includeTranscript && data.transcript) {
      await fs.writeFile(join(sub, 'transcript.json'), JSON.stringify(data.transcript, null, 2), 'utf8');
      files.push('transcript.json');
    }
    if (data.summary?.text) {
      await fs.writeFile(join(sub, 'summary.md'), `# ${m.title}\n\n${data.summary.text}\n`, 'utf8');
      files.push('summary.md');
    }
    if (data.notes) {
      await fs.writeFile(join(sub, 'notes.json'), JSON.stringify(data.notes, null, 2), 'utf8');
      files.push('notes.json');
    }
    if (data.cards?.length) {
      await fs.writeFile(join(sub, 'cards.json'), JSON.stringify(data.cards, null, 2), 'utf8');
      files.push('cards.json');
    }
    let quiz: QuizItem[] = [];
    try {
      quiz = JSON.parse(await fs.readFile(join(store.videoDir(v.id), 'quiz.json'), 'utf8')) as QuizItem[];
    } catch {}
    if (Array.isArray(quiz) && quiz.length) {
      await fs.writeFile(join(sub, 'quiz.json'), JSON.stringify(quiz, null, 2), 'utf8');
      files.push('quiz.json');
    }
    if (includeChat) {
      try {
        const chat: ChatEntry[] = JSON.parse(await fs.readFile(join(store.videoDir(v.id), 'chat.json'), 'utf8')) as ChatEntry[];
        if (Array.isArray(chat) && chat.length) {
          await fs.writeFile(join(sub, 'chat.json'), JSON.stringify(chat, null, 2), 'utf8');
          files.push('chat.json');
        }
      } catch {}
    }
    // notes.md is rendered fresh from the structured files so it is never stale and needs no prior export.
    if (data.notes) {
      const md = renderNotesMarkdown(m, includeTranscript ? data.transcript : null, data.summary?.text || '', data.notes, quiz, data.cards || []);
      await fs.writeFile(join(sub, 'notes.md'), md, 'utf8');
      files.push('notes.md');
    }
    manifest.items.push({ ...metaKnowledge(m), files });
  }
  manifest.count = manifest.items.length;
  await fs.writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  await fs.writeFile(
    join(dir, 'README.md'),
    '# 视频学习知识包（只读）\n\n由 VidGlean（观笺，dsh-vidglean）导出，可移植、可读。\n\n- 默认包含：每条的 summary、知识点笔记、闪卡、自测、meta 投影。\n- 默认**不包含**逐字稿 transcript、聊天 chat、视频/音频/封面大文件，也不含任何 Cookie 或本机绝对路径。\n- manifest.json 列出条目（id / 标题 / 作者 / 标签 / 来源链接）与包含项。\n- 版权归原作者；AI 笔记为衍生整理，转载请注明出处。\n',
    'utf8'
  );
  return { dir, manifest };
}

/** Schema id written by buildKnowledgePack() and accepted by importKnowledgePack(). */
export const PACK_SCHEMA = 'dsh-vidglean/knowledge-pack@1';

// Keys that must never be copied from an untrusted pack meta (local paths / credentials).
const PACK_META_BLOCKED = ['files', 'cookie', 'cookies', 'sessdata', 'SESSDATA', 'credentials', 'authorization', 'headers'];

function isPackObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** A pack id is accepted only when it is already in store.safeId normal form (no slashes, no dots, <= 80 chars). */
function isSafePackId(id: unknown): id is string {
  if (typeof id !== 'string' || !id) return false;
  try {
    return store.safeId(id) === id;
  } catch {
    return false;
  }
}

/** Resolve videos/<id> and prove with path.relative that it stays under videos/ (Windows + POSIX safe). */
function packItemDir(videosRoot: string, id: string) {
  const dir = resolve(videosRoot, id);
  const rel = relative(videosRoot, dir);
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`非法的视频 ID（路径穿越已拒绝）：${id}`);
  return dir;
}

async function readPackText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (e) {
    if (errorLike(e).code === 'ENOENT') return null;
    throw e;
  }
}

/** Exported summary.md is '# <title>\n\n<summary text>\n'; strip that wrapper heading so text round-trips. */
function parsePackSummary(markdown: string, title: unknown) {
  const lines = String(markdown)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  let i = 0;
  while (i < lines.length && (lines[i] ?? '').trim() === '') i++;
  const m = /^#\s+(.+?)\s*$/.exec(lines[i] || '');
  if (m && String(title || '').trim() && (m[1] ?? '').trim() === String(title).trim()) i++;
  return lines.slice(i).join('\n').trim();
}

/** Structural checks for imported notes.json. Returns '' when valid, otherwise a human-readable reason. */
function validateNotesShape(n: unknown) {
  if (!isPackObject(n)) return 'notes.json 应为对象';
  if (n['title'] !== undefined && typeof n['title'] !== 'string') return 'notes.json.title 应为字符串';
  if (n['overview'] !== undefined && typeof n['overview'] !== 'string') return 'notes.json.overview 应为字符串';
  for (const k of ['chapters', 'concepts', 'formulas', 'tips', 'takeaways']) {
    if (n[k] !== undefined && !Array.isArray(n[k])) return `notes.json.${k} 应为数组`;
  }
  if (!n['title'] && !n['overview'] && !(Array.isArray(n['chapters']) && n['chapters'].length)) return 'notes.json 缺少 title/overview/chapters';
  const chapters: unknown[] = Array.isArray(n['chapters']) ? n['chapters'] : [];
  for (const c of chapters) {
    if (!isPackObject(c)) return 'notes.json.chapters 条目应为对象';
    if (c['points'] !== undefined && !Array.isArray(c['points'])) return 'notes.json.chapters.points 应为数组';
  }
  return '';
}

/** Structural checks for imported cards.json. */
function validateCardsShape(cards: unknown) {
  if (!Array.isArray(cards)) return 'cards.json 应为数组';
  for (let i = 0; i < cards.length; i++) {
    const c: unknown = cards[i];
    if (!isPackObject(c) || typeof c['q'] !== 'string' || !c['q'].trim() || typeof c['a'] !== 'string' || !c['a'].trim()) return `cards.json 第 ${i + 1} 项缺少 q/a`;
  }
  return '';
}

/** Structural checks for imported quiz.json. */
function validateQuizShape(quiz: unknown) {
  if (!Array.isArray(quiz)) return 'quiz.json 应为数组';
  for (let i = 0; i < quiz.length; i++) {
    const q: unknown = quiz[i];
    if (!isPackObject(q) || typeof q['q'] !== 'string' || !q['q'].trim() || typeof q['answer'] !== 'string' || !q['answer'].trim()) return `quiz.json 第 ${i + 1} 项缺少 q/answer`;
    if (q['options'] !== undefined && (!Array.isArray(q['options']) || q['options'].some((o: unknown) => typeof o !== 'string')))
      return `quiz.json 第 ${i + 1} 项 options 应为字符串数组`;
  }
  return '';
}

/** Structural checks for imported chat.json (chat is optional). */
function validateChatShape(chat: unknown) {
  if (!Array.isArray(chat)) return 'chat.json 应为数组';
  for (let i = 0; i < chat.length; i++) {
    const c: unknown = chat[i];
    if (!isPackObject(c) || typeof c['q'] !== 'string' || typeof c['a'] !== 'string') return `chat.json 第 ${i + 1} 项缺少 q/a`;
  }
  return '';
}

/** Parse one optional JSON pack file; missing files are fine, malformed ones are item errors. */
async function readPackJsonOptional(file: string, label: string): Promise<unknown> {
  const text = await readPackText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label} 不是合法 JSON`);
  }
}

/** Best-effort read of the manifest's video ids: lets the caller register those targets for conflict checks before importing. */
export async function readPackManifestIds(dir: string): Promise<string[]> {
  try {
    const manifest: unknown = JSON.parse(await fs.readFile(join(resolve(String(dir ?? '')), 'manifest.json'), 'utf8'));
    if (!manifest || typeof manifest !== 'object' || !Array.isArray((manifest as { items?: unknown }).items)) return [];
    const items: unknown[] = (manifest as { items: unknown[] }).items;
    return items.map((item: unknown) => (isPackObject(item) && typeof item['id'] === 'string' ? item['id'] : '')).filter((id): id is string => Boolean(id) && isSafePackId(id));
  } catch {
    return [];
  }
}

/**
 * Import a portable knowledge pack produced by buildKnowledgePack() into the local library.
 *
 * Reads manifest.json (schema dsh-vidglean/knowledge-pack@1) and each videos/<id>/ bundle:
 * meta.json (required), summary.md (-> summary.json), notes.json, cards.json, quiz.json, chat.json.
 * Transcripts, media and cookies are never imported. Existing videos are skipped unless
 * overwrite=true; an overwrite replaces knowledge artifacts but preserves local user state
 * (tags/collections merged, favorite/studiedAt/review kept) plus local media/transcript pointers.
 * Every file is written atomically (tmp + rename) and meta.json is written last, so a partial
 * failure never makes a half-imported video visible in listVideos().
 */
/** Stable key used to dedupe notes.cards/quiz/chat entries when merging a pack into local data. */
function mergeKey(value: unknown): string {
  return JSON.stringify(value);
}

/** A compact, human-readable preview of a conflicting value (single line, bounded length). */
function conflictPreview(value: unknown, max: number = 160): string {
  const text = typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Append the entries of `incoming` that are not already in `local` (by key). Local entries win on
 * collision; each collision whose payload differs yields the pair of local/incoming values so the
 * caller can report both what was kept and what was discarded.
 */
function mergeByKey<T>(local: T[], incoming: T[] | null | undefined, keyOf: (item: T) => string): { out: T[]; conflicts: Array<{ local: T; incoming: T }> } {
  const out = local.slice();
  const seen = new Map<string, T>();
  for (const item of local) seen.set(keyOf(item), item);
  const conflicts: Array<{ local: T; incoming: T }> = [];
  for (const item of incoming ?? []) {
    const key = keyOf(item);
    const prev = seen.get(key);
    if (prev === undefined) {
      out.push(item);
      seen.set(key, item);
    } else if (mergeKey(prev) !== mergeKey(item)) conflicts.push({ local: prev, incoming: item });
  }
  return { out, conflicts };
}

/** One conflict row without the id (the import loop adds the video id). */
type ConflictDetail = Pick<ImportConflict, 'field' | 'local' | 'incoming'>;

function entryConflicts<T>(field: string, conflicts: Array<{ local: T; incoming: T }>): ConflictDetail[] {
  return conflicts.map(({ local, incoming }) => ({ field, local: conflictPreview(local), incoming: conflictPreview(incoming) }));
}

/** Merge `incoming` notes into the local notes, keeping local values on conflicts. */
function mergeNotes(local: Notes, incoming: Notes | null): { notes: Notes; conflicts: ConflictDetail[] } {
  const conflicts: ConflictDetail[] = [];
  const chapters = mergeByKey(local.chapters ?? [], incoming?.chapters, (x) => `${x.start}|${x.title}`);
  conflicts.push(...entryConflicts('notes.chapters', chapters.conflicts));
  const concepts = mergeByKey(local.concepts ?? [], incoming?.concepts, (x) => x.term);
  conflicts.push(...entryConflicts('notes.concepts', concepts.conflicts));
  const formulas = mergeByKey(local.formulas ?? [], incoming?.formulas, (x) => x.name);
  conflicts.push(...entryConflicts('notes.formulas', formulas.conflicts));
  const tips = mergeByKey(local.tips ?? [], incoming?.tips, (x) => x);
  conflicts.push(...entryConflicts('notes.tips', tips.conflicts));
  const takeaways = mergeByKey(local.takeaways ?? [], incoming?.takeaways, (x) => x);
  conflicts.push(...entryConflicts('notes.takeaways', takeaways.conflicts));
  const notes: Notes = {
    ...local,
    chapters: chapters.out,
    concepts: concepts.out,
    formulas: formulas.out,
    tips: tips.out,
    takeaways: takeaways.out,
  };
  if (incoming && incoming.overview && local.overview && incoming.overview !== local.overview) {
    conflicts.push({ field: 'notes.overview', local: conflictPreview(local.overview), incoming: conflictPreview(incoming.overview) });
  }
  if (!notes.overview && incoming?.overview) notes.overview = incoming.overview;
  if (incoming && incoming.title && local.title && incoming.title !== local.title) {
    conflicts.push({ field: 'notes.title', local: conflictPreview(local.title), incoming: conflictPreview(incoming.title) });
  }
  if (!notes.title && incoming?.title) notes.title = incoming.title;
  return { notes, conflicts };
}

export async function importKnowledgePack(dir: string, { overwrite = false, isBusy, mode: modeArg }: ImportKnowledgePackOptions = {}): Promise<ImportKnowledgePackResult> {
  // Mode precedence: explicit mode param > overwrite flag > legacy default (skip existing).
  // `merge` must be requested explicitly so the historical skip-by-default contract is kept.
  const mode: ImportMode = modeArg ?? (overwrite ? 'replace' : 'skip');
  const input = String(dir ?? '').trim();
  if (!input) throw new Error('缺少知识包目录');
  const root = resolve(input);
  let manifest: unknown;
  try {
    manifest = JSON.parse(await fs.readFile(join(root, 'manifest.json'), 'utf8'));
  } catch (e) {
    throw new Error(`无法读取知识包 manifest.json：${String(errorLike(e).message || e)}`, { cause: e });
  }
  if (!isPackObject(manifest)) throw new Error('知识包 manifest.json 格式不合法');
  if (manifest['schema'] !== PACK_SCHEMA) throw new Error(`不支持的知识包 schema：${String(manifest['schema'])}（需要 ${PACK_SCHEMA}）`);
  if (!Array.isArray(manifest['items'])) throw new Error('知识包 manifest.json 缺少 items 数组');
  const manifestItems: unknown[] = manifest['items'];
  const videosRoot = resolve(root, 'videos');
  const out: ImportKnowledgePackResult = {
    dir: root,
    total: manifestItems.length,
    imported: [],
    skipped: [],
    errors: [],
    merged: [],
    conflicts: [],
  };
  // Reject a pack whose videos/ directory itself is a symlink/junction to somewhere else: comparing
  // realpath(videos/) to realpath(videos/<id>) alone always agrees when the root itself was redirected.
  try {
    const vr = await fs.lstat(videosRoot);
    if (!vr.isDirectory() || vr.isSymbolicLink()) throw new Error('知识包的 videos/ 必须是真实目录（不能是符号链接）');
  } catch (e) {
    if (errorLike(e).message?.startsWith('知识包的 videos/')) throw e;
    throw new Error(`知识包的 videos/ 不可用：${String(errorLike(e).message || e)}`, { cause: e });
  }
  for (const item of manifestItems) {
    const rawId = isPackObject(item) ? item['id'] : '';
    const id = typeof rawId === 'string' ? rawId : '';
    let cleanupDir = '';
    const conflictsMark = out.conflicts.length;
    try {
      if (!isPackObject(item)) throw new Error('manifest item 应为对象');
      if (!isSafePackId(id)) throw new Error(`非法的视频 ID（含不安全字符或路径穿越）：${String(rawId)}`);
      const itemDir = packItemDir(videosRoot, id);
      // Symlink guard: the item dir must be a real directory inside videos/ (no link/junction),
      // and both real paths must still agree.
      try {
        const isl = await fs.lstat(itemDir);
        if (!isl.isDirectory() || isl.isSymbolicLink()) throw new Error(`视频目录越界：${id}`);
        const realRoot = await fs.realpath(videosRoot);
        const realItem = await fs.realpath(itemDir);
        const rr = relative(realRoot, realItem);
        if (!rr || rr === '.' || rr.startsWith('..') || isAbsolute(rr)) throw new Error(`视频目录越界：${id}`);
      } catch (e) {
        if (errorLike(e).message?.startsWith('视频目录越界')) throw e;
        throw e;
      }
      const metaText = await readPackText(join(itemDir, 'meta.json'));
      if (metaText === null) throw new Error('缺少 meta.json');
      let importedMetaRaw: unknown;
      try {
        importedMetaRaw = JSON.parse(metaText);
      } catch {
        throw new Error('meta.json 不是合法 JSON');
      }
      if (!isPackObject(importedMetaRaw)) throw new Error('meta.json 应为对象');
      if (importedMetaRaw['id'] !== id) throw new Error('meta.id 与 manifest item.id 不一致');
      const importedMeta = importedMetaRaw as unknown as VideoMeta;
      const summaryMd = await readPackText(join(itemDir, 'summary.md'));
      const summaryText = summaryMd === null ? null : parsePackSummary(summaryMd, importedMeta.title || item['title'] || '');
      const notesRaw = await readPackJsonOptional(join(itemDir, 'notes.json'), 'notes.json');
      if (notesRaw !== null) {
        const why = validateNotesShape(notesRaw);
        if (why) throw new Error(why);
      }
      const notes = notesRaw as Notes | null;
      const cardsRaw = await readPackJsonOptional(join(itemDir, 'cards.json'), 'cards.json');
      if (cardsRaw !== null) {
        const why = validateCardsShape(cardsRaw);
        if (why) throw new Error(why);
      }
      const cards = cardsRaw as Card[] | null;
      const quizRaw = await readPackJsonOptional(join(itemDir, 'quiz.json'), 'quiz.json');
      if (quizRaw !== null) {
        const why = validateQuizShape(quizRaw);
        if (why) throw new Error(why);
      }
      const quiz = quizRaw as QuizItem[] | null;
      const chatRaw = await readPackJsonOptional(join(itemDir, 'chat.json'), 'chat.json');
      if (chatRaw !== null) {
        const why = validateChatShape(chatRaw);
        if (why) throw new Error(why);
      }
      const chat = chatRaw as ChatEntry[] | null;
      // ---- validation passed: one lock-protected read-modify-write of the local video ----
      // Reading the local meta, merging and replacing the artifacts + meta.json all happens under
      // the per-video meta lock (in-process queue + cross-process .meta.lock), so a concurrent
      // import in another process or a job patching meta cannot interleave and lose updates.
      const targetDir = store.videoDir(id);
      let existedBefore = false;
      try {
        existedBefore = (await fs.stat(targetDir)).isDirectory();
      } catch {}
      if (!existedBefore) {
        // Create the dir before locking: withMetaLock skips the file lock for a missing dir, so a
        // brand-new video would otherwise be serialized only within this process.
        await fs.mkdir(targetDir, { recursive: true });
        cleanupDir = targetDir;
      }
      await store.withMetaLock(id, async () => {
        // Do not import over a video that has a running job: the job would overwrite our artifacts
        // or lose its own updates. Busy items are reported in out.errors (not skipped).
        if (typeof isBusy === 'function' && isBusy(id)) throw new Error('该视频有任务正在运行，请等它结束或取消后再导入');
        let localMeta: VideoMeta | null = null;
        try {
          const parsedLocal: unknown = JSON.parse(await fs.readFile(join(targetDir, 'meta.json'), 'utf8'));
          if (isPackObject(parsedLocal)) localMeta = parsedLocal as unknown as VideoMeta;
        } catch {}
        if (localMeta && mode === 'skip') {
          // Another process may have imported while we waited for the lock; never remove its files.
          cleanupDir = '';
          out.skipped.push(id);
          return;
        }
        // ---- merge mode: read local artifacts first and merge them with the pack copies ----
        let effSummary = summaryText;
        let effNotes = notes;
        let effCards = cards;
        let effQuiz = quiz;
        let effChat = chat;
        if (localMeta && mode === 'merge') {
          const localDir = targetDir;
          const [localNotes, localCards, localQuiz, localChat, localSummary] = await Promise.all([
            readJson<Notes | null>(join(localDir, 'notes.json'), null),
            readJson<Card[] | null>(join(localDir, 'cards.json'), null),
            readJson<QuizItem[] | null>(join(localDir, 'quiz.json'), null),
            readJson<ChatEntry[] | null>(join(localDir, 'chat.json'), null),
            readJson<SummaryFile | null>(join(localDir, 'summary.json'), null),
          ]);
          const localHasSummary = Boolean(localSummary?.text);
          const packSummary = summaryText || '';
          if (localHasSummary && packSummary && localSummary?.text !== packSummary) {
            out.conflicts.push({ id, field: 'summary', local: conflictPreview(localSummary?.text ?? ''), incoming: conflictPreview(packSummary) });
          }
          effSummary = localHasSummary ? (localSummary?.text ?? null) : packSummary || null;
          if (localNotes && notes) {
            const merged = mergeNotes(localNotes, notes);
            effNotes = merged.notes;
            for (const c of merged.conflicts) out.conflicts.push({ id, ...c });
          } else if (notes) effNotes = notes;
          else if (localNotes) effNotes = localNotes; // pack has no notes.json: keep the local notes

          const mergedCards = mergeByKey<Card>(Array.isArray(localCards) ? localCards : [], cards, (c) => `${c.q}|${c.a}`);
          for (const c of entryConflicts('cards', mergedCards.conflicts)) out.conflicts.push({ id, ...c });
          const mergedQuiz = mergeByKey<QuizItem>(Array.isArray(localQuiz) ? localQuiz : [], quiz, (q) => q.q);
          for (const c of entryConflicts('quiz', mergedQuiz.conflicts)) out.conflicts.push({ id, ...c });
          const mergedChat = mergeByKey<ChatEntry>(Array.isArray(localChat) ? localChat : [], chat, (c) => `${c.q}|${c.at}`);
          for (const c of entryConflicts('chat', mergedChat.conflicts)) out.conflicts.push({ id, ...c });
          effCards = Array.isArray(localCards) || cards ? mergedCards.out : localCards;
          effQuiz = Array.isArray(localQuiz) || quiz ? mergedQuiz.out : localQuiz;
          effChat = Array.isArray(localChat) || chat ? mergedChat.out : localChat;
        }
        // ---- build the merged meta (nothing has been written yet) ----
        const now = new Date().toISOString();
        const meta: VideoMeta = { ...importedMeta, id };
        for (const k of PACK_META_BLOCKED) delete meta[k];
        meta.id = id;
        if (meta.cover !== undefined && !(typeof meta.cover === 'string' && /^https?:\/\//i.test(meta.cover))) delete meta.cover;
        if (!meta.platform) meta.platform = (item['platform'] || 'bilibili') as string;
        if (!meta.title) meta.title = (item['title'] || id) as string;
        if (typeof meta.url !== 'string') meta.url = typeof item['url'] === 'string' ? item['url'] : '';
        meta.tags = normTags(meta.tags);
        meta.collections = normCollectionPaths(meta.collections);
        meta.favorite = Boolean(meta.favorite);
        meta.studiedAt = meta.studiedAt || null;
        // Only http(s) urls may be rendered as clickable links (imported packs are untrusted input).
        if (typeof meta.url !== 'string' || !/^https?:\/\//i.test(meta.url)) meta.url = '';
        meta.review = store.normalizeReview(meta.review);
        meta.createdAt = meta.createdAt || now;
        meta.updatedAt = now;
        meta.error = null;
        if (localMeta) {
          // Overwrite: replace knowledge, keep the local user's state + pointers to local media/transcript.
          meta.tags = normTags([...(Array.isArray(localMeta.tags) ? localMeta.tags : []), ...meta.tags]);
          meta.collections = normCollectionPaths([...(Array.isArray(localMeta.collections) ? localMeta.collections : []), ...meta.collections]);
          meta.favorite = Boolean(localMeta.favorite);
          meta.studiedAt = localMeta.studiedAt || null;
          meta.review = store.normalizeReview(localMeta.review);
          meta.createdAt = localMeta.createdAt || meta.createdAt;
          for (const k of ['files', 'transcriptSource', 'transcriptChars']) if (k in localMeta) meta[k] = localMeta[k];
          // Preserve the local processing state: the transcript pointer kept above is local too,
          // so the pack's claimed status must not replace it (legacy local meta without a
          // status field infers it from the local transcript pointer).
          meta.status = typeof localMeta.status === 'string' && localMeta.status ? localMeta.status : localMeta.transcriptSource ? 'transcribed' : 'new';
        } else {
          // A pack carries no media/transcript: do not claim we have a transcript locally, and
          // reset the source's status (a pack may still say e.g. transcribed from its origin).
          meta.transcriptSource = null;
          meta.transcriptChars = 0;
          meta.status = 'new';
        }
        if (effSummary) meta.summary = { chars: effSummary.length, createdAt: meta.summary?.createdAt || now };
        else meta.summary = null;
        meta.notes = effNotes ? { title: effNotes.title || meta.title || id, chapters: Array.isArray(effNotes.chapters) ? effNotes.chapters.length : 0 } : null;
        meta.cardCount = effCards ? effCards.length : 0;
        // ---- write artifacts first, meta.json last (atomic per file: tmp + rename) ----
        // Overwrite: keep an in-memory snapshot so a failed write restores the previous artifacts.
        const snapshot = new Map<string, Buffer>();
        if (localMeta) {
          for (const f of ['summary.json', 'notes.json', 'cards.json', 'quiz.json', 'chat.json', 'notes.md']) {
            try {
              snapshot.set(f, await fs.readFile(join(targetDir, f)));
            } catch {}
          }
        }
        try {
          if (effSummary) await store.writeJson(join(targetDir, 'summary.json'), { text: effSummary, lang: 'zh', createdAt: meta.summary?.createdAt });
          else if (localMeta) await fs.rm(join(targetDir, 'summary.json'), { force: true });
          if (effNotes) await store.writeJson(join(targetDir, 'notes.json'), effNotes);
          else if (localMeta) await fs.rm(join(targetDir, 'notes.json'), { force: true });
          if (effCards) await store.writeJson(join(targetDir, 'cards.json'), effCards);
          else if (localMeta) await fs.rm(join(targetDir, 'cards.json'), { force: true });
          if (effQuiz) await store.writeJson(join(targetDir, 'quiz.json'), effQuiz);
          else if (localMeta) await fs.rm(join(targetDir, 'quiz.json'), { force: true });
          // Chat is the user's own Q&A history: import it when present, otherwise keep the local one.
          if (effChat) await store.writeJson(join(targetDir, 'chat.json'), effChat);
          if (localMeta) await fs.rm(join(targetDir, 'notes.md'), { force: true });
          await store.writeJson(join(targetDir, 'meta.json'), meta);
        } catch (writeError) {
          if (localMeta) {
            for (const f of ['summary.json', 'notes.json', 'cards.json', 'quiz.json', 'chat.json', 'notes.md']) {
              const prev = snapshot.get(f);
              try {
                if (prev) await fs.writeFile(join(targetDir, f), prev);
                else await fs.rm(join(targetDir, f), { force: true });
              } catch {}
            }
          }
          throw writeError;
        }
        cleanupDir = '';
        out.imported.push(id);
        if (localMeta && mode === 'merge') out.merged.push(id);
      });
    } catch (e) {
      out.conflicts.length = conflictsMark;
      if (cleanupDir) {
        try {
          await fs.rm(cleanupDir, { recursive: true, force: true });
        } catch {}
      }
      out.errors.push({ id, message: String(errorLike(e).message || e) });
    }
  }
  return out;
}
