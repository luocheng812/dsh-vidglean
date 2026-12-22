/** Knowledge-base helpers: tags, search across the library, and portable knowledge packs. */
import { promises as fs } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import * as store from './store.js';
import { renderNotesMarkdown } from '../ai/markdown.js';
import { tokenize, tokenizeIndex } from '../shared/text.js';
import { mapLimit } from '../shared/map-limit.js';

export function normTag(t) {
  return String(t ?? '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}
export function normTags(v) {
  let arr = [];
  if (Array.isArray(v)) arr = v;
  else if (typeof v === 'string') arr = v.split(/[,，;；]/);
  const out = [];
  for (const t of arr) {
    const n = normTag(t);
    if (n && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 30);
}
export function metaKnowledge(meta) {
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
async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Files whose content feeds the full-library search index; their stat signature invalidates the cache. */
const SEARCH_FILES = ['meta.json', 'notes.json', 'cards.json', 'quiz.json', 'summary.json', 'transcript.json'];

/** Upper bound for the in-process search cache; oldest-inserted entries are evicted first (Map order). */
export const SEARCH_CACHE_MAX = 500;

/** Persisted search-index schema/version. A mismatch (or an unreadable payload) is ignored and rebuilt. */
export const SEARCH_INDEX_SCHEMA = 'dsh-vidglean/search-index@1';
export const SEARCH_INDEX_VERSION = 1;
/** Persistent search index: derived data, safe to delete, rebuilt on the next search. */
export const SEARCH_INDEX_FILE = join(store.DATA_ROOT, 'cache', 'search-index.json');

/** @type {Map<string, { sig: string, doc: { meta: any, text: string, hay: string, tokens: Set<string> } | null }>} */
const searchCache = new Map();
let searchBuilds = 0;
let searchLoads = 0;
let searchSaves = 0;
let searchIndexLoaded = false;
/** @type {Promise<void> | null} */
let searchIndexLoad = null;
/** The persisted index existed but could not be used (corrupt / wrong version); rewrite it after the next scan. */
let searchIndexBroken = false;
/** Serialize persisted-index writes: overlapping searches must not clobber each other's snapshot. */
let searchSaveTail = Promise.resolve();

/**
 * Drop the in-process search cache (tests/diagnostics). The persisted index stays on disk and is
 * reloaded on the next search, which is also how a process restart warms up. Normal invalidation is
 * per-file stat-signature based.
 */
export function clearSearchCache() {
  searchCache.clear();
  searchIndexLoaded = false;
  searchIndexLoad = null;
  searchIndexBroken = false;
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
async function searchSignature(dir) {
  // Stat the six index files in parallel; a sequential loop cost 6 serial syscalls per video
  // and a full search() stats every video before it can replay hits from the cache.
  const stats = await Promise.all(
    SEARCH_FILES.map((f) =>
      fs.stat(join(dir, f)).then(
        (st) => `${f}:${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`,
        () => `${f}:-`
      )
    )
  );
  return stats.join('|');
}

/** Insert or refresh one cache entry in insertion order, evicting the oldest entries over SEARCH_CACHE_MAX. */
function putSearchCache(name, entry) {
  searchCache.delete(name);
  searchCache.set(name, entry);
  while (searchCache.size > SEARCH_CACHE_MAX) {
    const oldest = searchCache.keys().next().value;
    if (oldest === undefined) break;
    searchCache.delete(oldest);
  }
}

/** Build the in-memory document for one video from the raw JSON files (no char truncation). */
async function buildSearchDoc(dir) {
  const meta = await readJson(join(dir, 'meta.json'), null);
  if (!meta) return null;
  const tags = normTags(meta.tags);
  /** @type {string[]} */
  const textParts = [meta.title, meta.author, meta.desc || '', tags.join(' '), (meta.collections || []).join(' ')];
  try {
    const notes = await readJson(join(dir, 'notes.json'), null);
    if (notes)
      textParts.push(
        notes.title || '',
        notes.overview || '',
        ...(notes.takeaways || []),
        ...(notes.tips || []),
        ...(notes.concepts || []).map((c) => `${c.term} ${c.meaning}`),
        ...(notes.formulas || []).map((f) => `${f.name} ${f.value} ${f.note || ''}`),
        ...(notes.chapters || []).flatMap((c) => [
          c.title || '',
          c.summary || '',
          ...(c.points || []).flatMap((p) => [p.title || '', p.detail || '', ...(p.evidence || []).map((e) => e.quote || '')]),
        ])
      );
  } catch {}
  try {
    const cards = await readJson(join(dir, 'cards.json'), null);
    if (Array.isArray(cards)) textParts.push(...cards.flatMap((c) => [c.q || '', c.a || '']));
  } catch {}
  try {
    const quiz = await readJson(join(dir, 'quiz.json'), null);
    if (Array.isArray(quiz)) textParts.push(...quiz.flatMap((x) => [x.q || '', ...(x.options || []), x.explain || '']));
  } catch {}
  try {
    const sum = await readJson(join(dir, 'summary.json'), null);
    // Full summary text: no silent 8000-char cut anymore.
    if (sum?.text) textParts.push(String(sum.text));
  } catch {}
  try {
    const tr = await readJson(join(dir, 'transcript.json'), null);
    // Full transcript text: no silent 20000-char cut anymore.
    if (tr?.segments) textParts.push(tr.segments.map((s) => s.text).join(' '));
  } catch {}
  const text = textParts.filter((p) => typeof p === 'string' && p).join('\n');
  const hay = text.toLowerCase();
  // Index tokens include CJK unigrams so a one-character query can match a multi-character word.
  const tokens = new Set(tokenizeIndex(hay));
  return { meta, text, hay, tokens };
}

/* ------------------------------ persistent search index ------------------------------ */

/**
 * Serialize the current in-memory cache into the on-disk wrapper. The entry payload is gzip +
 * base64 so long transcripts/token sets do not turn into a multi-megabyte pretty-printed file;
 * the wrapper stays plain JSON (schema/version visible; corrupt or old files are simply rebuilt).
 */
function encodeSearchIndex() {
  /** @type {Array<{ n: string, s: string, m: any, t: string, k: string[] }>} */
  const entries = [];
  for (const [name, entry] of searchCache) {
    if (!entry?.doc) continue;
    entries.push({ n: name, s: entry.sig, m: entry.doc.meta, t: entry.doc.text, k: [...entry.doc.tokens] });
  }
  const gz = gzipSync(Buffer.from(JSON.stringify(entries), 'utf8')).toString('base64');
  return JSON.stringify({
    schema: SEARCH_INDEX_SCHEMA,
    version: SEARCH_INDEX_VERSION,
    savedAt: new Date().toISOString(),
    encoding: 'gzip+base64',
    data: gz,
  });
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
    let parsed;
    try {
      parsed = JSON.parse(await fs.readFile(SEARCH_INDEX_FILE, 'utf8'));
    } catch (e) {
      // ENOENT is a normal cold start; an unreadable/corrupt file is repaired after the next scan.
      if (e?.code !== 'ENOENT') searchIndexBroken = true;
      return;
    }
    if (!parsed || parsed.schema !== SEARCH_INDEX_SCHEMA || parsed.version !== SEARCH_INDEX_VERSION || parsed.encoding !== 'gzip+base64' || typeof parsed.data !== 'string') {
      searchIndexBroken = true;
      return;
    }
    let entries;
    try {
      entries = JSON.parse(gunzipSync(Buffer.from(parsed.data, 'base64')).toString('utf8'));
    } catch {
      searchIndexBroken = true;
      return;
    }
    if (!Array.isArray(entries)) {
      searchIndexBroken = true;
      return;
    }
    let loaded = 0;
    for (const e of entries) {
      if (
        !e ||
        typeof e.n !== 'string' ||
        !e.n ||
        typeof e.s !== 'string' ||
        !e.m ||
        typeof e.m !== 'object' ||
        typeof e.t !== 'string' ||
        !Array.isArray(e.k) ||
        e.k.some((t) => typeof t !== 'string')
      )
        continue;
      // Valid per-entry shape: restore it with the same in-memory doc shape buildSearchDoc produces.
      putSearchCache(e.n, { sig: e.s, doc: { meta: e.m, text: e.t, hay: e.t.toLowerCase(), tokens: new Set(e.k) } });
      loaded++;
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
      try {
        // atomicWrite's tmp+rename keeps a concurrent reader from seeing a half-written index.
        await store.atomicWrite(SEARCH_INDEX_FILE, payload);
        searchSaves++;
        searchIndexBroken = false;
      } catch {}
    },
    async () => {}
  );
  return searchSaveTail;
}

/**
 * Remove one video from the search cache immediately (call after deleting its library dir) and
 * rewrite the persisted index when it has already been loaded; otherwise the next search prunes it.
 * @param {string} id
 */
export async function forgetSearchVideo(id) {
  let name = '';
  try {
    name = store.safeId(id);
  } catch {
    return;
  }
  searchCache.delete(name);
  if (searchIndexLoaded && !searchIndexBroken) await saveSearchIndex();
}

/**
 * Full-library search over titles, authors, tags, summaries, notes, cards, quiz and the full transcript.
 * CJK is matched with bigrams (+ unigrams at index time), English by word, stopwords are dropped; every
 * query token must be present (AND). Results keep the metaKnowledge shape plus a snippet.
 * @param {string} query
 * @param {{ platform?: string, tag?: string, collection?: string, limit?: number }} [opts]
 */
export async function searchLibrary(query, { platform = '', tag = '', collection = '', limit = 20 } = {}) {
  const q = String(query || '').trim();
  const terms = tokenize(q);
  // A non-empty query made only of stopwords/punctuation has nothing to match; an empty query lists all.
  if (q && !terms.length) return [];
  const max = Math.trunc(Number(limit));
  if (Number.isFinite(max) && max <= 0) return [];
  await loadSearchIndex();
  const names = (await fs.readdir(store.LIB_DIR).catch(() => [])).filter((n) => !n.startsWith('.'));
  const present = new Set(names);
  let indexDirty = searchIndexBroken;
  // Drop cache entries for videos that no longer exist.
  for (const key of searchCache.keys())
    if (!present.has(key)) {
      searchCache.delete(key);
      indexDirty = true;
    }
  const hits = [];
  // Chunked bounded fan-out: within a chunk of 16 videos the signature checks run in parallel,
  // but we still stop as soon as `limit` hits are collected (so a warm search over a large
  // library does not stat every video). Listing order is preserved.
  const CHUNK = 16;
  /** Read or (re)build one cached search entry for a video directory. */
  const entryFor = async (name) => {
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
    for (const entry of entries) {
      const doc = entry.doc;
      if (!doc) continue;
      const meta = doc.meta;
      if (platform && (meta.platform || 'bilibili') !== platform) continue;
      const tags = normTags(meta.tags);
      if (tag && !tags.includes(normTag(tag))) continue;
      if (collection && !(Array.isArray(meta.collections) && meta.collections.includes(normTag(collection)))) continue;
      if (terms.length && !terms.every((t) => doc.tokens.has(t))) continue;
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
 * @param {string} query
 * @param {{ platform?: string, tag?: string, collection?: string, limit?: number }} [opts]
 */
export async function searchLibraryScored(query, { platform = '', tag = '', collection = '', limit = 5 } = {}) {
  const q = String(query || '').trim();
  const terms = [...new Set(tokenize(q))];
  if (!terms.length) return [];
  const max = Math.trunc(Number(limit));
  if (Number.isFinite(max) && max <= 0) return [];
  await loadSearchIndex();
  const names = (await fs.readdir(store.LIB_DIR).catch(() => [])).filter((n) => !n.startsWith('.'));
  const present = new Set(names);
  let indexDirty = searchIndexBroken;
  for (const key of searchCache.keys())
    if (!present.has(key)) {
      searchCache.delete(key);
      indexDirty = true;
    }
  /** @type {Array<{ doc: any, order: number }>} */
  const docs = [];
  let order = 0;
  const CHUNK = 16;
  const entryFor = async (name) => {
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
    for (const entry of entries) {
      const doc = entry.doc;
      if (!doc) continue;
      const meta = doc.meta;
      if (platform && (meta.platform || 'bilibili') !== platform) continue;
      const tags = normTags(meta.tags);
      if (tag && !tags.includes(normTag(tag))) continue;
      if (collection && !(Array.isArray(meta.collections) && meta.collections.includes(normTag(collection)))) continue;
      docs.push({ doc, order: order++ });
    }
  }
  const n = docs.length;
  if (n) {
    /** @type {Map<string, number>} */
    const df = new Map();
    for (const { doc } of docs) for (const t of terms) if (doc.tokens.has(t)) df.set(t, (df.get(t) || 0) + 1);
    const idf = (t) => Math.log(1 + (n - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
    /** @type {Array<{ hit: any, score: number, order: number }>} */
    const scored = [];
    for (const { doc, order: ord } of docs) {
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
/** @param {string[] | null} ids @param {{ outDir?: string, includeTranscript?: boolean, includeChat?: boolean }} [opts] */
export async function buildKnowledgePack(ids, { outDir, includeTranscript = false, includeChat = false } = {}) {
  const all = await store.listVideos();
  const chosen = ids && ids.length ? all.filter((v) => ids.includes(v.id)) : all;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = outDir || join(store.DATA_ROOT, 'exports', `knowledge-pack-${stamp}`);
  await fs.mkdir(dir, { recursive: true });
  let generatorVersion = '0.0.0';
  try {
    generatorVersion = JSON.parse(await fs.readFile(new URL('../../../package.json', import.meta.url), 'utf8')).version || generatorVersion;
  } catch {}
  const manifest = {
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
    const metaProj = { ...m };
    delete metaProj.files;
    if (metaProj.cover && !/^https?:/i.test(metaProj.cover)) delete metaProj.cover;
    const files = ['meta.json'];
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
    let quiz = [];
    try {
      quiz = JSON.parse(await fs.readFile(join(store.videoDir(v.id), 'quiz.json'), 'utf8'));
    } catch {}
    if (Array.isArray(quiz) && quiz.length) {
      await fs.writeFile(join(sub, 'quiz.json'), JSON.stringify(quiz, null, 2), 'utf8');
      files.push('quiz.json');
    }
    if (includeChat) {
      try {
        const chat = JSON.parse(await fs.readFile(join(store.videoDir(v.id), 'chat.json'), 'utf8'));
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

function isPackObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** A pack id is accepted only when it is already in store.safeId normal form (no slashes, no dots, <= 80 chars). */
function isSafePackId(id) {
  if (typeof id !== 'string' || !id) return false;
  try {
    return store.safeId(id) === id;
  } catch {
    return false;
  }
}

/** Resolve videos/<id> and prove with path.relative that it stays under videos/ (Windows + POSIX safe). */
function packItemDir(videosRoot, id) {
  const dir = resolve(videosRoot, id);
  const rel = relative(videosRoot, dir);
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`非法的视频 ID（路径穿越已拒绝）：${id}`);
  return dir;
}

async function readPackText(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return null;
    throw e;
  }
}

/** Exported summary.md is '# <title>\n\n<summary text>\n'; strip that wrapper heading so text round-trips. */
function parsePackSummary(markdown, title) {
  const lines = String(markdown)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  const m = /^#\s+(.+?)\s*$/.exec(lines[i] || '');
  if (m && String(title || '').trim() && m[1].trim() === String(title).trim()) i++;
  return lines.slice(i).join('\n').trim();
}

/** Structural checks for imported notes.json. Returns '' when valid, otherwise a human-readable reason. */
function validateNotesShape(n) {
  if (!isPackObject(n)) return 'notes.json 应为对象';
  if (n.title !== undefined && typeof n.title !== 'string') return 'notes.json.title 应为字符串';
  if (n.overview !== undefined && typeof n.overview !== 'string') return 'notes.json.overview 应为字符串';
  for (const k of ['chapters', 'concepts', 'formulas', 'tips', 'takeaways']) {
    if (n[k] !== undefined && !Array.isArray(n[k])) return `notes.json.${k} 应为数组`;
  }
  if (!n.title && !n.overview && !(Array.isArray(n.chapters) && n.chapters.length)) return 'notes.json 缺少 title/overview/chapters';
  for (const c of n.chapters || []) {
    if (!isPackObject(c)) return 'notes.json.chapters 条目应为对象';
    if (c.points !== undefined && !Array.isArray(c.points)) return 'notes.json.chapters.points 应为数组';
  }
  return '';
}

/** Structural checks for imported cards.json. */
function validateCardsShape(cards) {
  if (!Array.isArray(cards)) return 'cards.json 应为数组';
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!isPackObject(c) || typeof c.q !== 'string' || !c.q.trim() || typeof c.a !== 'string' || !c.a.trim()) return `cards.json 第 ${i + 1} 项缺少 q/a`;
  }
  return '';
}

/** Structural checks for imported quiz.json. */
function validateQuizShape(quiz) {
  if (!Array.isArray(quiz)) return 'quiz.json 应为数组';
  for (let i = 0; i < quiz.length; i++) {
    const q = quiz[i];
    if (!isPackObject(q) || typeof q.q !== 'string' || !q.q.trim() || typeof q.answer !== 'string' || !q.answer.trim()) return `quiz.json 第 ${i + 1} 项缺少 q/answer`;
    if (q.options !== undefined && (!Array.isArray(q.options) || q.options.some((o) => typeof o !== 'string'))) return `quiz.json 第 ${i + 1} 项 options 应为字符串数组`;
  }
  return '';
}

/** Structural checks for imported chat.json (chat is optional). */
function validateChatShape(chat) {
  if (!Array.isArray(chat)) return 'chat.json 应为数组';
  for (let i = 0; i < chat.length; i++) {
    const c = chat[i];
    if (!isPackObject(c) || typeof c.q !== 'string' || typeof c.a !== 'string') return `chat.json 第 ${i + 1} 项缺少 q/a`;
  }
  return '';
}

/** Parse one optional JSON pack file; missing files are fine, malformed ones are item errors. */
async function readPackJsonOptional(file, label) {
  const text = await readPackText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} 不是合法 JSON`);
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
 *
 * @param {string} dir pack directory containing manifest.json and videos/
 * @param {{ overwrite?: boolean, isBusy?: (id: string) => boolean }} [opts] isBusy is an optional running-job probe; busy ids are reported in errors
 * @returns {Promise<{dir: string, total: number, imported: string[], skipped: string[], errors: {id: string, message: string}[]}>}
 */
export async function importKnowledgePack(dir, { overwrite = false, isBusy } = {}) {
  const input = String(dir ?? '').trim();
  if (!input) throw new Error('缺少知识包目录');
  const root = resolve(input);
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(join(root, 'manifest.json'), 'utf8'));
  } catch (e) {
    throw new Error(`无法读取知识包 manifest.json：${String(e?.message || e)}`, { cause: e });
  }
  if (!isPackObject(manifest)) throw new Error('知识包 manifest.json 格式不合法');
  if (manifest.schema !== PACK_SCHEMA) throw new Error(`不支持的知识包 schema：${String(manifest.schema)}（需要 ${PACK_SCHEMA}）`);
  if (!Array.isArray(manifest.items)) throw new Error('知识包 manifest.json 缺少 items 数组');
  const videosRoot = resolve(root, 'videos');
  /** @type {{ dir: string, total: number, imported: string[], skipped: string[], errors: {id: string, message: string}[] }} */
  const out = { dir: root, total: manifest.items.length, imported: [], skipped: [], errors: [] };
  // Reject a pack whose videos/ directory itself is a symlink/junction to somewhere else: comparing
  // realpath(videos/) to realpath(videos/<id>) alone always agrees when the root itself was redirected.
  try {
    const vr = await fs.lstat(videosRoot);
    if (!vr.isDirectory() || vr.isSymbolicLink()) throw new Error('知识包的 videos/ 必须是真实目录（不能是符号链接）');
  } catch (e) {
    if (e?.message?.startsWith('知识包的 videos/')) throw e;
    throw new Error(`知识包的 videos/ 不可用：${String(e?.message || e)}`, { cause: e });
  }
  for (const item of manifest.items) {
    const rawId = isPackObject(item) ? item.id : '';
    const id = typeof rawId === 'string' ? rawId : '';
    let cleanupDir = '';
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
        if (e?.message?.startsWith('视频目录越界')) throw e;
        throw e;
      }
      const metaText = await readPackText(join(itemDir, 'meta.json'));
      if (metaText === null) throw new Error('缺少 meta.json');
      let importedMeta;
      try {
        importedMeta = JSON.parse(metaText);
      } catch {
        throw new Error('meta.json 不是合法 JSON');
      }
      if (!isPackObject(importedMeta)) throw new Error('meta.json 应为对象');
      if (importedMeta.id !== id) throw new Error('meta.id 与 manifest item.id 不一致');
      const summaryMd = await readPackText(join(itemDir, 'summary.md'));
      const summaryText = summaryMd === null ? null : parsePackSummary(summaryMd, importedMeta.title || item.title || '');
      const notes = await readPackJsonOptional(join(itemDir, 'notes.json'), 'notes.json');
      if (notes !== null) {
        const why = validateNotesShape(notes);
        if (why) throw new Error(why);
      }
      const cards = await readPackJsonOptional(join(itemDir, 'cards.json'), 'cards.json');
      if (cards !== null) {
        const why = validateCardsShape(cards);
        if (why) throw new Error(why);
      }
      const quiz = await readPackJsonOptional(join(itemDir, 'quiz.json'), 'quiz.json');
      if (quiz !== null) {
        const why = validateQuizShape(quiz);
        if (why) throw new Error(why);
      }
      const chat = await readPackJsonOptional(join(itemDir, 'chat.json'), 'chat.json');
      if (chat !== null) {
        const why = validateChatShape(chat);
        if (why) throw new Error(why);
      }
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
        let localMeta = null;
        try {
          localMeta = JSON.parse(await fs.readFile(join(targetDir, 'meta.json'), 'utf8'));
          if (!isPackObject(localMeta)) localMeta = null;
        } catch {}
        if (localMeta && !overwrite) {
          // Another process may have imported while we waited for the lock; never remove its files.
          cleanupDir = '';
          out.skipped.push(id);
          return;
        }
        // ---- build the merged meta (nothing has been written yet) ----
        const now = new Date().toISOString();
        /** @type {any} */
        const meta = { ...importedMeta };
        for (const k of PACK_META_BLOCKED) delete meta[k];
        meta.id = id;
        if (meta.cover !== undefined && !(typeof meta.cover === 'string' && /^https?:\/\//i.test(meta.cover))) delete meta.cover;
        if (!meta.platform) meta.platform = item.platform || 'bilibili';
        if (!meta.title) meta.title = item.title || id;
        if (typeof meta.url !== 'string') meta.url = typeof item.url === 'string' ? item.url : '';
        meta.tags = normTags(meta.tags);
        meta.collections = normTags(meta.collections);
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
          meta.collections = normTags([...(Array.isArray(localMeta.collections) ? localMeta.collections : []), ...meta.collections]);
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
        if (summaryText) meta.summary = { chars: summaryText.length, createdAt: meta.summary?.createdAt || now };
        else meta.summary = null;
        meta.notes = notes ? { title: notes.title || meta.title || id, chapters: Array.isArray(notes.chapters) ? notes.chapters.length : 0 } : null;
        meta.cardCount = cards ? cards.length : 0;
        // ---- write artifacts first, meta.json last (atomic per file: tmp + rename) ----
        // Overwrite: keep an in-memory snapshot so a failed write restores the previous artifacts.
        const snapshot = new Map();
        if (localMeta) {
          for (const f of ['summary.json', 'notes.json', 'cards.json', 'quiz.json', 'chat.json', 'notes.md']) {
            try {
              snapshot.set(f, await fs.readFile(join(targetDir, f)));
            } catch {}
          }
        }
        try {
          if (summaryText) await store.writeJson(join(targetDir, 'summary.json'), { text: summaryText, lang: 'zh', createdAt: meta.summary.createdAt });
          else if (localMeta) await fs.rm(join(targetDir, 'summary.json'), { force: true });
          if (notes) await store.writeJson(join(targetDir, 'notes.json'), notes);
          else if (localMeta) await fs.rm(join(targetDir, 'notes.json'), { force: true });
          if (cards) await store.writeJson(join(targetDir, 'cards.json'), cards);
          else if (localMeta) await fs.rm(join(targetDir, 'cards.json'), { force: true });
          if (quiz) await store.writeJson(join(targetDir, 'quiz.json'), quiz);
          else if (localMeta) await fs.rm(join(targetDir, 'quiz.json'), { force: true });
          // Chat is the user's own Q&A history: import it when present, otherwise keep the local one.
          if (chat) await store.writeJson(join(targetDir, 'chat.json'), chat);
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
      });
    } catch (e) {
      if (cleanupDir) {
        try {
          await fs.rm(cleanupDir, { recursive: true, force: true });
        } catch {}
      }
      out.errors.push({ id, message: String(e?.message || e) });
    }
  }
  return out;
}
