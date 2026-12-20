/** Host operations behind video_study: ingest, summarize, notes, cards, quiz, ask, learn, export, delete. */
import { promises as fs } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';
import { throwIfAborted } from './abort.js';
import * as store from './store.js';
import * as pipeline from './pipeline.js';
import * as analyze from './analyze.js';
import * as yt from './youtube.js';
import { withTempYoutubeCookies } from './settings.js';
import { readSecrets } from './state.js';
import { jobs } from './jobs.js';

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
  const route = analyze.currentRoute(ctx, settings);
  log('生成 AI 总结...');
  const text = await analyze.summarize(ctx, route, { meta: data.meta, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.saveSummary(params.id, { text, lang: 'zh', createdAt: new Date().toISOString() });
  data.meta.summary = { chars: text.length, createdAt: new Date().toISOString() };
  await store.writeMeta(params.id, data.meta);
  return { id: params.id, text, summary: data.meta.summary };
}

export async function opNotes(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = analyze.currentRoute(ctx, settings);
  log('提取知识点结构...');
  const notes = await analyze.buildNotes(ctx, route, { meta: data.meta, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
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
  const route = analyze.currentRoute(ctx, settings);
  log('生成复习闪卡...');
  const cards = await analyze.buildCards(ctx, route, { meta: data.meta, notes: data.notes, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.saveCards(params.id, cards);
  data.meta.cardCount = cards.length;
  await store.writeMeta(params.id, data.meta);
  return { id: params.id, cards };
}

export async function opQuiz(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = analyze.currentRoute(ctx, settings);
  log('生成自测题...');
  const quiz = await analyze.buildQuiz(ctx, route, { meta: data.meta, notes: data.notes, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.writeJson(join(store.videoDir(params.id), 'quiz.json'), quiz);
  return { id: params.id, quiz };
}

export async function opAsk(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = analyze.currentRoute(ctx, settings);
  log('检索转写稿并回答...');
  const res = await analyze.answerQuestion(ctx, route, {
    meta: data.meta,
    transcript: data.transcript,
    notes: data.notes,
    question: params.question,
    sessionId: 'vidglean-' + params.id,
    signal,
  });
  const dir = store.videoDir(params.id);
  const chatFile = join(dir, 'chat.json');
  let chat = [];
  try {
    chat = JSON.parse(await fs.readFile(chatFile, 'utf8'));
  } catch {}
  chat.push({ q: params.question, a: res.text, citations: res.citations, at: new Date().toISOString() });
  await store.writeJson(chatFile, chat.slice(-100));
  return { id: params.id, ...res };
}

export async function loadVideo(id) {
  const data = await store.getVideo(id);
  if (!data) return null;
  const dir = store.videoDir(id);
  try {
    data.quiz = JSON.parse(await fs.readFile(join(dir, 'quiz.json'), 'utf8'));
  } catch {
    data.quiz = [];
  }
  try {
    data.chat = JSON.parse(await fs.readFile(join(dir, 'chat.json'), 'utf8'));
  } catch {
    data.chat = [];
  }
  return data;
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
  const md = analyze.renderNotesMarkdown(data.meta, data.transcript, data.summary?.text || '', data.notes, data.quiz, data.cards);
  const dir = store.videoDir(params.id);
  const file = join(dir, 'notes.md');
  await fs.writeFile(file, md, 'utf8');
  return { id: params.id, path: file, chars: md.length };
}

export async function opDelete(params) {
  if (!params?.id) throw new Error('缺少 id');
  // Never pull a video out from under a running job (ingest / summary / ask / export).
  const busy = [...jobs.values()].find((j) => j.status === 'running' && j.action !== 'delete' && j.params?.id === params.id);
  if (busy) throw new Error('该视频还有任务正在运行（' + busy.action + '），请等它结束或取消后再删除');
  const dir = store.videoDir(params.id);
  // Containment must hold on every platform: compare with path.relative (a trailing
  // backslash prefix fails on POSIX, where LIB_DIR uses '/').
  const rel = relative(store.LIB_DIR, dir);
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('bad path');
  await fs.rm(dir, { recursive: true, force: true });
  // Also remove this video's task snapshots from exports/ (exact id + known action only).
  try {
    const ex = join(store.DATA_ROOT, 'exports');
    const own = store.safeId(params.id);
    const re = new RegExp('^' + own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(ingest|summary|notes|cards|quiz|learn|export|ask)\\.json$');
    for (const name of await fs.readdir(ex)) {
      if (re.test(name)) {
        try {
          await fs.rm(join(ex, name), { force: true });
        } catch {}
      }
    }
  } catch {}
  return { id: params.id, deleted: true };
}
