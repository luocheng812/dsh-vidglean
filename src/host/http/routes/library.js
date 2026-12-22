/** Per-video read/write endpoints: tags/favourite, review state, knowledge pack import/export, video detail, cover proxy. */
import { promises as fs, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as store from '../../library/store.js';
import * as kb from '../../library/knowledge.js';
import { loadVideo, opAskAll } from '../../ops.js';
import { json, readBody } from '../http.js';

export async function videoTags({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  const id = String(body.id || '');
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  // Read-modify-write under the per-video meta lock: never overwrite review/summary/tags
  // that another request or a running AI job just wrote from its own snapshot.
  const meta = await store.updateMeta(id, (m) => {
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
export async function videoReview({ req, res, url, settings, ctx }) {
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
export async function knowledgePackImport({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  const dir = String(body?.dir || '').trim();
  if (!dir) {
    json(res, 400, { ok: false, error: 'missing dir' });
    return;
  }
  try {
    const value = await kb.importKnowledgePack(dir, { overwrite: body.overwrite === true });
    json(res, 200, { ok: true, value });
  } catch (e) {
    json(res, 400, { ok: false, error: String(e?.message || e) });
  }
}

export async function knowledgePack({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  try {
    const r = await kb.buildKnowledgePack(Array.isArray(body.ids) && body.ids.length ? body.ids : null, {
      includeTranscript: body.includeTranscript === true,
      includeChat: body.includeChat === true,
    });
    json(res, 200, { ok: true, value: r });
  } catch (e) {
    json(res, 500, { ok: false, error: String(e?.message || e) });
  }
}

export async function video({ req, res, url, settings, ctx }) {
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

export async function cover({ req, res, url, settings, ctx }) {
  const id = url.searchParams.get('id') || '';
  if (!id) {
    json(res, 400, { ok: false, error: 'missing id' });
    return;
  }
  const data = await loadVideo(id);
  if (!data?.meta?.cover) {
    json(res, 404, { ok: false });
    return;
  }
  if (data.meta.platform !== 'bilibili') {
    const local = join(store.videoDir(id), 'cover.webp');
    if (existsSync(local)) {
      res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'public, max-age=3600' });
      res.end(await fs.readFile(local));
      return;
    }
    // fall through to remote cover URL (yt-dlp gave us an absolute thumbnail URL)
  }
  const r = await fetch(data.meta.cover, { headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.bilibili.com/' } });
  if (!r.ok) {
    json(res, 502, { ok: false });
    return;
  }
  const buf = Buffer.from(await r.arrayBuffer());
  res.writeHead(200, { 'content-type': r.headers.get('content-type') || 'image/jpeg', 'cache-control': 'public, max-age=3600' });
  res.end(buf);
}

/**
 * POST /ask-all { question, topK?, platform?, tag?, collection? } — cross-video Q&A over the whole
 * library (retrieval + one LLM call, source-attributed verified citations).
 * NOTE: registration lives in router.js ('POST /ask-all': libraryRoutes.askAll); the route is only
 * reachable once that table entry exists. Kept here so the HTTP surface matches the tool action.
 */
export async function askAll({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  const question = String(body?.question ?? '').trim();
  if (!question) {
    json(res, 400, { ok: false, error: 'missing question' });
    return;
  }
  const logs = [];
  try {
    const value = await opAskAll(
      { question, topK: body.topK, platform: body.platform || '', tag: body.tag || '', collection: body.collection || '', perVideo: body.perVideo },
      { settings, log: (m) => logs.push(m), ctx }
    );
    json(res, 200, { ok: true, value, logs });
  } catch (e) {
    json(res, 400, { ok: false, error: String(e?.message || e), code: e?.code || 'ERROR', logs });
  }
}
