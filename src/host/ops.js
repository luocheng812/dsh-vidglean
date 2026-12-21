/** Host operations behind video_study: ingest, summarize, notes, cards, quiz, ask, learn, export, delete. */
import { promises as fs } from 'node:fs';
import { relative, isAbsolute } from 'node:path';
import { throwIfAborted } from './shared/abort.js';
import * as store from './library/store.js';
import * as pipeline from './pipeline.js';
import { currentRoute } from './ai/llm.js';
import { summarize } from './ai/summarize.js';
import { buildNotes } from './ai/notes.js';
import { buildCards } from './ai/cards.js';
import { buildQuiz } from './ai/quiz.js';
import { answerQuestion } from './ai/ask.js';
import { renderNotesMarkdown } from './ai/markdown.js';
import * as yt from './media/youtube.js';
import { withTempYoutubeCookies } from './settings/cookie-files.js';
import { readSecrets } from './runtime/state.js';
import { findRunningJobFor } from './runtime/jobs.js';

import { loadVideo } from './library/store.js';
export { loadVideo };

export async function opIngest(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const proxy = settings.youtubeProxy || (await yt.resolveProxy(settings));
  const secrets = await readSecrets();
  try {
    return await withTempYoutubeCookies(store.DATA_ROOT, secrets.youtube.content, async (cookiesFile) => {
      const meta = await pipeline.prepare(params.input ?? params.url, {
        cookie: secrets.bilibili.cookie,
        page: params.page,
        force: Boolean(params.force),
        keepMedia: params.keepMedia ?? settings.keepMedia,
        asrModel: params.asrModel || settings.asrModel,
        lang: params.lang || settings.language || 'zh',
        log,
        proxy,
        cookies: cookiesFile,
        maxHeight: settings.youtubeMaxHeight || 720,
        signal,
      });
      return { id: meta.id, meta };
    });
  } finally {
    // The temp cookie file is always removed by withTempYoutubeCookies.
  }
}

export async function opSummary(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = currentRoute(ctx, settings);
  log('生成 AI 总结...');
  const text = await summarize(ctx, route, { meta: data.meta, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.saveSummary(params.id, { text, lang: 'zh', createdAt: new Date().toISOString() });
  data.meta.summary = { chars: text.length, createdAt: new Date().toISOString() };
  await store.writeMeta(params.id, data.meta);
  return { id: params.id, text, summary: data.meta.summary };
}

export async function opNotes(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = currentRoute(ctx, settings);
  log('提取知识点结构...');
  const notes = await buildNotes(ctx, route, { meta: data.meta, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  notes.createdAt = new Date().toISOString();
  await store.saveNotes(params.id, notes);
  data.meta.notes = { title: notes.title, chapters: notes.chapters.length };
  await store.writeMeta(params.id, data.meta);
  return { id: params.id, notes };
}

export async function opCards(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = currentRoute(ctx, settings);
  log('生成复习闪卡...');
  const cards = await buildCards(ctx, route, { meta: data.meta, notes: data.notes, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.saveCards(params.id, cards);
  data.meta.cardCount = cards.length;
  await store.writeMeta(params.id, data.meta);
  return { id: params.id, cards };
}

export async function opQuiz(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = currentRoute(ctx, settings);
  log('生成自测题...');
  const quiz = await buildQuiz(ctx, route, { meta: data.meta, notes: data.notes, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.writeQuiz(params.id, quiz);
  return { id: params.id, quiz };
}

export async function opAsk(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = currentRoute(ctx, settings);
  log('检索转写稿并回答...');
  const res = await answerQuestion(ctx, route, {
    meta: data.meta,
    transcript: data.transcript,
    notes: data.notes,
    question: params.question,
    sessionId: 'vidglean-' + params.id,
    signal,
  });
  await store.appendChat(params.id, { q: params.question, a: res.text, citations: res.citations, at: new Date().toISOString() }, 100);
  return { id: params.id, ...res };
}

export async function opLearn(params, { settings, log, ctx, signal }) {
  const ing = await opIngest(params, { settings, log, ctx, signal });
  const id = ing.id;
  const out = { id, meta: ing.meta };
  // A cancelled step must abort the whole learn run, not be recorded as a step error.
  const rethrowIfAborted = (e) => {
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
  };
  try {
    out.summary = await opSummary({ id }, { settings, log, ctx, signal });
  } catch (e) {
    rethrowIfAborted(e);
    log('总结失败：' + e.message);
    out.summaryError = e.message;
  }
  try {
    out.notes = await opNotes({ id }, { settings, log, ctx, signal });
  } catch (e) {
    rethrowIfAborted(e);
    log('知识点提取失败：' + e.message);
    out.notesError = e.message;
  }
  try {
    out.cards = await opCards({ id }, { settings, log, ctx, signal });
  } catch (e) {
    rethrowIfAborted(e);
    log('闪卡失败：' + e.message);
    out.cardsError = e.message;
  }
  try {
    out.quiz = await opQuiz({ id }, { settings, log, ctx, signal });
  } catch (e) {
    rethrowIfAborted(e);
    log('出题失败：' + e.message);
    out.quizError = e.message;
  }
  return out;
}

export async function opExport(params, { settings, log }) {
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const md = renderNotesMarkdown(data.meta, data.transcript, data.summary?.text || '', data.notes, data.quiz, data.cards);
  const file = await store.writeVideoNotes(params.id, md);
  return { id: params.id, path: file, chars: md.length };
}

export async function opDelete(params) {
  if (!params?.id) throw new Error('缺少 id');
  // Never pull a video out from under a running job (ingest / summary / ask / export).
  const busy = findRunningJobFor(params.id, { excludeActions: ['delete'] });
  if (busy) throw new Error('该视频还有任务正在运行（' + busy.action + '），请等它结束或取消后再删除');
  const dir = store.videoDir(params.id);
  // Containment must hold on every platform: compare with path.relative (a trailing
  // backslash prefix fails on POSIX, where LIB_DIR uses '/').
  const rel = relative(store.LIB_DIR, dir);
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('bad path');
  await fs.rm(dir, { recursive: true, force: true });
  await store.cleanExportSnapshots(params.id);
  return { id: params.id, deleted: true };
}
