/** Per-video read/write endpoints: tags/favourite, review state, knowledge pack import/export, video detail, cover proxy. */
import { promises as fs, createReadStream } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import * as store from '../../library/store.ts';
import * as kb from '../../library/knowledge.ts';
import { loadVideo, opAskAll } from '../../ops.ts';
import { findRunningJobFor, beginActiveOp } from '../../runtime/jobs.ts';
import { json, readBody } from '../http.ts';

export async function videoTags({ req, res, url: _url, settings: _settings, ctx: _ctx }: any) {
  const body = await readBody(req);
  const id = String(body.id || '');
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  // Read-modify-write under the per-video meta lock: never overwrite review/summary/tags
  // that another request or a running AI job just wrote from its own snapshot.
  const meta = await store.updateMeta(id, (m: any) => {
    if ('tags' in body) m.tags = kb.normTags(body.tags);
    if ('collections' in body) m.collections = kb.normTags(body.collections);
    if ('favorite' in body) m.favorite = body.favorite === true;
  });
  if (!meta) {
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  json(res, 200, { ok: true, value: { id, tags: meta.tags || [], collections: meta.collections || [], favorite: Boolean(meta.favorite) } });
}

/**
 * POST /video-review { id, state } — record one review interaction.
 * state must be one of new | learning | reviewed | mastered. Every accepted call increments
 * review count by 1 and stamps lastReviewedAt; the response echoes the stored review record.
 */
export async function videoReview({ req, res, url: _url, settings: _settings, ctx: _ctx }: any) {
  const body = await readBody(req);
  const id = String(body.id || '');
  const state = String(body.state || '');
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  if (!store.REVIEW_STATES.includes(state)) {
    json(res, 400, { ok: false, error: 'bad state', allowed: store.REVIEW_STATES });
    return;
  }
  const data = await store.getVideo(id);
  if (!data) {
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  const value = await store.setReview(id, state);
  if (!value) {
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  json(res, 200, { ok: true, value });
}

/** POST /knowledge-pack-import { dir, overwrite? } — import a portable knowledge pack directory. */
export async function knowledgePackImport({ req, res, url: _url, settings: _settings, ctx: _ctx }: any) {
  const body = await readBody(req);
  const dir = String(body?.dir || '').trim();
  if (!dir) {
    json(res, 400, { ok: false, error: 'missing dir' });
    return;
  }
  try {
    // Register the manifest's ids (same per-video mutex as jobs) so a per-video writer or delete
    // cannot race the import; busy ids are still reported per-item in value.errors (not a 409).
    const opParams: any = { ids: await kb.readPackManifestIds(dir) };
    const release = beginActiveOp('import-pack', opParams);
    try {
      const value = await kb.importKnowledgePack(dir, {
        overwrite: body.overwrite === true,
        isBusy: (id: any) => Boolean(findRunningJobFor(id, { excludeActions: ['import-pack'] })),
      });
      json(res, 200, { ok: true, value });
    } finally {
      release();
    }
  } catch (e: any) {
    json(res, 400, { ok: false, error: String(e?.message || e) });
  }
}

export async function knowledgePack({ req, res, url: _url, settings: _settings, ctx: _ctx }: any) {
  const body = await readBody(req);
  try {
    const r = await kb.buildKnowledgePack(Array.isArray(body.ids) && body.ids.length ? body.ids : null, {
      includeTranscript: body.includeTranscript === true,
      includeChat: body.includeChat === true,
    });
    json(res, 200, { ok: true, value: r });
  } catch (e: any) {
    json(res, 500, { ok: false, error: String(e?.message || e) });
  }
}

export async function video({ req: _req, res, url, settings: _settings, ctx: _ctx }: any) {
  const id = url.searchParams.get('id') || '';
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  const data = await loadVideo(id);
  if (!data) {
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  json(res, 200, { ok: true, value: data });
}

/** Hard limits for the remote cover proxy: a slow or huge upstream must not tie up a request. */
export const COVER_FETCH_TIMEOUT_MS = 8000;
export const COVER_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Hosts Bilibili serves video covers from. An imported pack can claim platform='bilibili', so the
 * platform check alone is not an SSRF boundary: the remote URL must also be on a Bilibili CDN.
 * @param {string} hostname
 */
export function isBilibiliCoverHost(hostname: any) {
  const h = String(hostname || '').toLowerCase();
  return h === 'hdslb.com' || h.endsWith('.hdslb.com') || h === 'biliimg.com' || h.endsWith('.biliimg.com') || h === 'bilibili.com' || h.endsWith('.bilibili.com');
}

/**
 * Read the local cover.webp; returns null when the file is absent or unreadable.
 * @param {string} id
 * @returns {Promise<Buffer | null>}
 */
async function readLocalCover(id: any) {
  try {
    return await fs.readFile(join(store.videoDir(id), 'cover.webp'));
  } catch {
    return null;
  }
}

/**
 * Fetch one remote cover image with SSRF-conscious limits: a timeout covering headers + body, a
 * Content-Length pre-check and a streaming byte cap, redirects disabled (a redirect could point at
 * an internal host), and an `image/*` content-type allowlist. Throws a short reason on rejection;
 * returns { buf, contentType } on success.
 * @param {string} url
 * @param {{ timeoutMs?: number, maxBytes?: number }} [opts] test overrides; defaults are the constants above
 * @returns {Promise<{buf: Buffer, contentType: string}>}
 */
export async function fetchRemoteCover(url: any, { timeoutMs = COVER_FETCH_TIMEOUT_MS, maxBytes = COVER_MAX_BYTES }: any = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('cover URL 不合法');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('cover URL 只允许 http(s)');
  if (!isBilibiliCoverHost(parsed.hostname)) throw new Error('cover 域名不在 B 站封面白名单内');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(parsed.toString(), {
      headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.bilibili.com/' },
      redirect: 'error',
      signal: ac.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const ctype = String(r.headers.get('content-type') || '').toLowerCase();
    const mime = (ctype.split(';')[0] || '').trim();
    if (!mime.startsWith('image/')) throw new Error('响应不是图片（content-type 非 image/*）');
    const declared = Number(r.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw new Error('封面过大（超过上限）');
    if (!r.body) throw new Error('响应没有内容');
    const reader = r.body.getReader();
    const chunks: any[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {}
        throw new Error('封面过大（超过上限）');
      }
      chunks.push(Buffer.from(value));
    }
    return { buf: Buffer.concat(chunks), contentType: mime };
  } catch (e: any) {
    if (ac.signal.aborted) throw new Error('cover 下载超时', { cause: e });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET /cover?id= — SSRF-hardened cover endpoint.
 * Policy: the local library/<id>/cover.webp is always preferred (any platform). Remote URLs are
 * fetched only for bilibili metadata (its `pic` comes from the Bilibili API); for every other
 * platform an arbitrary http(s) meta.cover from a pack / yt-dlp is never fetched server-side —
 * the client falls back to its placeholder when there is no local file (404).
 */
export async function cover({ req: _req, res, url, settings: _settings, ctx: _ctx }: any) {
  const id = url.searchParams.get('id') || '';
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  const data = await loadVideo(id);
  if (!data?.meta) {
    json(res, 404, { ok: false });
    return;
  }
  // Local cover.webp always wins, regardless of platform or whether meta.cover is set.
  const local = await readLocalCover(id);
  if (local) {
    res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'public, max-age=3600' });
    res.end(local);
    return;
  }
  const remote = data.meta.cover;
  let remoteUrl: URL | null = null;
  try {
    remoteUrl = typeof remote === 'string' && /^https?:\/\//i.test(remote) ? new URL(remote) : null;
  } catch {}
  if (data.meta.platform !== 'bilibili' || !remoteUrl || !isBilibiliCoverHost(remoteUrl.hostname)) {
    // No local cover and remote fetching is not allowed for this platform/URL: 404 (no fetch).
    json(res, 404, { ok: false });
    return;
  }
  try {
    const { buf, contentType } = await fetchRemoteCover(remoteUrl.toString());
    res.writeHead(200, { 'content-type': contentType || 'image/jpeg', 'cache-control': 'public, max-age=3600' });
    res.end(buf);
  } catch (e: any) {
    json(res, 502, { ok: false, error: String(e?.message || e) });
  }
}

/** Media content types by file extension for the local stream endpoint. */
export function mediaContentType(file: any) {
  const ext = extname(String(file || '')).toLowerCase();
  if (ext === '.mp4' || ext === '.m4s') return 'video/mp4';
  if (ext === '.m4a') return 'audio/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

/** A media id must already be in store.safeId normal form: no slashes, no '..', no NUL. */
export function isSafeMediaId(id: any) {
  if (typeof id !== 'string' || !id) return false;
  if (id.includes('/') || id.includes('\\') || id.includes('..') || id.includes('\0')) return false;
  try {
    return store.safeId(id) === id;
  } catch {
    return false;
  }
}

/**
 * Parse a single-range `Range: bytes=...` header against a file of `size` bytes.
 * Returns null when the header is absent; { start, end } (inclusive) for a satisfiable range;
 * or { invalid: true } for a malformed / unsatisfiable one (the caller answers 416).
 */
export function parseByteRange(header: any, size: any) {
  if (header === undefined || header === null) return null;
  const raw = String(header).trim();
  const m = /^bytes=(\d*)-(\d*)$/i.exec(raw);
  if (!m) return { invalid: true };
  const [, s, e] = m;
  if (!s && !e) return { invalid: true };
  if (!Number.isSafeInteger(size) || size <= 0) return { invalid: true };
  if (s === '') {
    // Suffix range: the last N bytes (N=0 is unsatisfiable; N >= size yields the whole file).
    const suffix = Number(e);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  const start = Number(s);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) return { invalid: true };
  if (e === '') return { start, end: size - 1 };
  let end = Number(e);
  if (!Number.isFinite(end) || end < start) return { invalid: true };
  if (end >= size) end = size - 1;
  return { start, end };
}

/** Lexical containment check: is `candidate` inside `dir` (before touching the filesystem)? */
function isInsideDir(dir: any, candidate: any) {
  const rel = relative(resolve(dir), resolve(candidate));
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Resolve one media candidate. Returns { file, size } when it is an existing file inside the
 * realpath of library/<id>/, { outside: true } when a meta.files path points outside that
 * directory (the route then refuses with 404 instead of trying another candidate), or null
 * when the candidate simply does not exist / is not a file.
 */
async function resolveCandidate(dir: any, candidate: any, { fromMeta }: any) {
  if (fromMeta && !isInsideDir(dir, candidate)) return { outside: true };
  let realDir;
  try {
    realDir = await fs.realpath(dir);
  } catch {
    return null;
  }
  let realFile;
  try {
    realFile = await fs.realpath(candidate);
  } catch {
    return null;
  }
  const rel = relative(realDir, realFile);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { outside: true };
  try {
    const st = await fs.stat(realFile);
    return st.isFile() ? { file: realFile, size: st.size } : null;
  } catch {
    return null;
  }
}

/**
 * GET /media?id=&kind=video|audio — stream one local media file with HTTP Range support.
 * Only paths recorded in meta.files (plus the library/<id>/video.mp4 / audio.m4a conventions)
 * are ever considered, and each candidate is realpath-checked to stay inside library/<id>/.
 */
export async function media({ req, res, url }: any) {
  const id = url.searchParams.get('id') || '';
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  if (!isSafeMediaId(id)) {
    json(res, 400, { ok: false, error: 'bad id' });
    return;
  }
  const kind = url.searchParams.get('kind') || 'video';
  if (kind !== 'video' && kind !== 'audio') {
    json(res, 400, { ok: false, error: 'bad kind' });
    return;
  }
  const dir = store.videoDir(id);
  let meta: any = null;
  try {
    meta = JSON.parse(await fs.readFile(join(dir, 'meta.json'), 'utf8'));
  } catch {}
  const files = meta && typeof meta === 'object' && meta.files && typeof meta.files === 'object' ? meta.files : {};
  const candidates: { candidate: string; fromMeta: boolean }[] = [];
  const pushPath = (v: any, fromMeta: any) => {
    if (typeof v !== 'string' || !v) return;
    candidates.push({ candidate: resolve(dir, v), fromMeta });
  };
  if (kind === 'video') {
    pushPath(files.mp4, true);
    pushPath(files.video, true);
    pushPath(join(dir, 'video.mp4'), false);
  } else {
    pushPath(files.audio, true);
    pushPath(join(dir, 'audio.m4a'), false);
  }
  let found: any = null;
  let outside = false;
  for (const { candidate, fromMeta } of candidates) {
    const hit = await resolveCandidate(dir, candidate, { fromMeta });
    if (hit?.outside) {
      outside = true;
      break;
    }
    if (hit) {
      found = hit;
      break;
    }
  }
  if (outside) {
    // A meta.files path escapes library/<id>/ (or is a symlink out of it): refuse outright.
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  if (!found) {
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  const { file, size } = found;
  const contentType = mediaContentType(file);
  const range = parseByteRange(req.headers?.range, size);
  const baseHeaders = { 'content-type': contentType, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=0' };
  if (range && range.invalid) {
    res.writeHead(416, { ...baseHeaders, 'content-range': `bytes */${size}`, 'content-length': '0' });
    res.end();
    return;
  }
  const start = (range ? range.start : 0) as number;
  const end = (range ? range.end : size - 1) as number;
  const status = range ? 206 : 200;
  const headers: Record<string, string> = { ...baseHeaders, 'content-length': String(size === 0 ? 0 : end - start + 1) };
  if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(status, headers);
  if (size === 0) {
    res.end();
    return;
  }
  if (req?.aborted || res?.destroyed) return;
  const stream = createReadStream(file, { start, end });
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (typeof req?.off === 'function') req.off('aborted', onAborted);
    else if (typeof req?.removeListener === 'function') req.removeListener('aborted', onAborted);
    if (typeof res?.off === 'function') res.off('close', onClose);
    else if (typeof res?.removeListener === 'function') res.removeListener('close', onClose);
  };
  const onAborted = () => {
    stream.destroy();
    cleanup();
  };
  const onClose = () => {
    // 'close' also fires after a normal response; only an early close matters here.
    if (!res.writableEnded) stream.destroy();
    cleanup();
  };
  if (typeof req?.on === 'function') req.on('aborted', onAborted);
  if (typeof res?.on === 'function') res.on('close', onClose);
  stream.on('error', () => {
    // Headers already went out, so the only honest signal is to tear the connection down.
    cleanup();
    if (!res.destroyed) res.destroy();
  });
  res.on('finish', cleanup);
  stream.pipe(res);
}

/**
 * POST /ask-all { question, topK?, perVideo?, platform?, tag?, collection? } — synchronous cross-video
 * Q&A over the whole library (retrieval + one LLM call, source-attributed verified citations).
 * This endpoint is kept for compatibility; the same work is also registered as a job —
 * `POST /jobs { action: 'ask-all', question, topK?, perVideo?, ... }` — whose handler is ops.opAskAll
 * (see routes/jobs.js). The job form lets callers poll GET /job?id= for progress/logs and cancel via
 * POST /jobs/cancel without holding the HTTP request open.
 *
 * Cancellation: a client disconnect before the response completes aborts the AbortController below
 * and its signal is forwarded to opAskAll (retrieval + LLM). res 'close' also fires after a normal
 * response, so we abort only while !res.writableEnded (and never after we ended the response).
 */
export async function askAll({ req, res, url: _url, settings, ctx }: any) {
  // Bind the abort listeners BEFORE reading the body: a client can disconnect while the body is
  // still being consumed (req 'aborted' may fire during readBody), and that must still cancel.
  const ac = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) ac.abort();
  };
  const onAborted = () => ac.abort();
  if (typeof res?.on === 'function') res.on('close', onClose);
  if (typeof req?.on === 'function') req.on('aborted', onAborted);
  if (req?.aborted) ac.abort();
  try {
    const body = await readBody(req);
    const question = String(body?.question ?? '').trim();
    if (!question) {
      json(res, 400, { ok: false, error: 'missing question' });
      return;
    }
    const logs: any[] = [];
    try {
      const value = await opAskAll(
        { question, topK: body.topK, platform: body.platform || '', tag: body.tag || '', collection: body.collection || '', perVideo: body.perVideo },
        { settings, log: (m: any) => logs.push(m), ctx, signal: ac.signal }
      );
      if (!res.writableEnded) json(res, 200, { ok: true, value, logs });
    } catch (e: any) {
      // A client disconnect (close/aborted -> ac.abort()) leaves no usable response: do not write to it.
      // Other errors still get the legacy 400 + message + logs while the response is open.
      if (!ac.signal.aborted && !res.writableEnded) {
        try {
          json(res, 400, { ok: false, error: String(e?.message || e), code: e?.code || 'ERROR', logs });
        } catch {}
      }
    }
  } finally {
    if (typeof res?.off === 'function') res.off('close', onClose);
    else if (typeof res?.removeListener === 'function') res.removeListener('close', onClose);
    if (typeof req?.off === 'function') req.off('aborted', onAborted);
    else if (typeof req?.removeListener === 'function') req.removeListener('aborted', onAborted);
  }
}
