/** dsh-vidglean host entry: video learning assistant for Bilibili, YouTube and other yt-dlp sites. */
import { promises as fs } from 'node:fs';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { join, relative, isAbsolute } from 'node:path';
import { defineTool } from './define-tool.js';
import { throwIfAborted } from './abort.js';
import * as store from './store.js';
import * as bili from './bili.js';
import * as pipeline from './pipeline.js';
import * as analyze from './analyze.js';
import * as yt from './youtube.js';
import * as kb from './knowledge.js';
import { labelOf } from './platforms.js';
import { createSettingsStore, withTempYoutubeCookies, HTTP_WRITABLE_SETTINGS } from './settings.js';

export const name = 'dsh-vidglean';
export const inject = ['tools'];
// Single source of truth: the package manifest. UI (status.version), doctor and docs
// all read this value; never hard-code a version elsewhere.
function readPackageVersion() {
  try {
    return JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}
export const VERSION = readPackageVersion();
const API_PREFIX = '/api/vidglean';

/* ------------------------------ settings / credentials ------------------------------ */
// Non-secret settings live in <DATA_ROOT>/settings.json (schema 3). Login secrets live in DSH's
// credential store as grant records (see lib/settings.js for the keys and migration).
let ctxRefRef = { current: null };
function credentialsOf(ctx) {
  if (!ctx) return null;
  let svc = null;
  try {
    svc = typeof ctx.get === 'function' ? ctx.get('credentials') : null;
  } catch {}
  if (!svc) {
    try {
      svc = ctx.credentials;
    } catch {}
  }
  return svc && typeof svc.modifyRecord === 'function' ? svc : null;
}
const settingsStore = createSettingsStore({ dataRoot: store.DATA_ROOT, getCredentials: () => credentialsOf(ctxRefRef.current) });
const loadSettings = () => settingsStore.loadSettings();
const saveSettings = (patch) => settingsStore.saveSettings(patch);
const readSecrets = () => settingsStore.readSecrets();

/* ------------------------------ jobs ------------------------------ */
const jobs = new Map();
let jobSeq = 0;
const MAX_JOBS = 100;
const WRITE_ACTIONS = new Set(['ingest', 'summary', 'notes', 'cards', 'quiz', 'ask', 'learn', 'export', 'delete']);
function pruneJobs() {
  if (jobs.size < MAX_JOBS) return;
  // Drop oldest finished jobs first; never evict a running job.
  for (const [k, j] of jobs) {
    if (jobs.size < MAX_JOBS) break;
    if (j.status !== 'running') jobs.delete(k);
  }
}
function startJob(action, params, fn) {
  pruneJobs();
  const id = 'job-' + ++jobSeq + '-' + Date.now().toString(36);
  const controller = new AbortController();
  const signal = controller.signal;
  const job = { id, action, params, status: 'running', logs: [], result: null, error: null, startedAt: new Date().toISOString(), finishedAt: null, controller };
  jobs.set(id, job);
  const log = (m) => {
    job.logs.push('[' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + '] ' + m);
    if (job.logs.length > 200) job.logs.shift();
  };
  Promise.resolve()
    .then(() => fn(log, signal))
    .then((result) => {
      job.result = result;
      job.status = 'done';
    })
    .catch((e) => {
      job.error = { message: String(e?.message || e), code: e?.code || null };
      job.status = signal?.aborted ? 'cancelled' : 'error';
    })
    .finally(() => {
      job.finishedAt = new Date().toISOString();
    });
  return job;
}
function compactJob(job) {
  return {
    id: job.id,
    action: job.action,
    params: job.params,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error,
    logs: job.logs.slice(-30),
  };
}

/* ------------------------------ operations ------------------------------ */
async function opIngest(params, { settings, log, ctx, signal }) {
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

async function opSummary(params, { settings, log, ctx, signal }) {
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

async function opNotes(params, { settings, log, ctx, signal }) {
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

async function opCards(params, { settings, log, ctx, signal }) {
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

async function opQuiz(params, { settings, log, ctx, signal }) {
  throwIfAborted(signal);
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const route = analyze.currentRoute(ctx, settings);
  log('生成自测题...');
  const quiz = await analyze.buildQuiz(ctx, route, { meta: data.meta, notes: data.notes, transcript: data.transcript, sessionId: 'vidglean-' + params.id, signal });
  await store.writeJson(join(store.videoDir(params.id), 'quiz.json'), quiz);
  return { id: params.id, quiz };
}

async function opAsk(params, { settings, log, ctx, signal }) {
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

async function loadVideo(id) {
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

async function opLearn(params, { settings, log, ctx, signal }) {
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

async function opExport(params, { settings, log }) {
  const data = await loadVideo(params.id);
  if (!data) throw new Error('找不到视频：' + params.id);
  const md = analyze.renderNotesMarkdown(data.meta, data.transcript, data.summary?.text || '', data.notes, data.quiz, data.cards);
  const dir = store.videoDir(params.id);
  const file = join(dir, 'notes.md');
  await fs.writeFile(file, md, 'utf8');
  return { id: params.id, path: file, chars: md.length };
}

async function opDelete(params) {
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

async function dirStats(root) {
  let files = 0;
  let bytes = 0;
  async function walk(p) {
    let ents = [];
    try {
      ents = await fs.readdir(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const f = join(p, e.name);
      if (e.isDirectory()) await walk(f);
      else {
        try {
          const st = await fs.stat(f);
          files += 1;
          bytes += st.size;
        } catch {}
      }
    }
  }
  await walk(root);
  return { files, bytes };
}

async function storageInfo(settings) {
  const parts = {};
  for (const [name, dir] of [
    ['library', store.LIB_DIR],
    ['models', join(store.DATA_ROOT, 'models')],
    ['venv', join(store.DATA_ROOT, 'venv')],
    ['exports', join(store.DATA_ROOT, 'exports')],
    ['bin', join(store.DATA_ROOT, 'bin')],
  ]) {
    const s = await dirStats(dir);
    parts[name] = { path: dir, files: s.files, bytes: s.bytes, exists: s.files > 0 };
  }
  let settingsBytes = 0;
  try {
    settingsBytes = (await fs.stat(settingsStore.file)).size;
  } catch {}
  let totalBytes = 0;
  for (const k of Object.keys(parts)) totalBytes += parts[k].bytes;
  let libCount = 0;
  try {
    libCount = (await fs.readdir(store.LIB_DIR)).length;
  } catch {}
  const secrets = await readSecrets();
  const ytBytes = Buffer.byteLength(secrets.youtube.content || '', 'utf8');
  const ytCookie = { configured: Boolean(secrets.youtube.content), storage: 'dsh-credentials', bytes: ytBytes };
  return {
    dataRoot: store.DATA_ROOT,
    settingsFile: settingsStore.file,
    settingsExists: settingsBytes > 0,
    settingsBytes,
    libraryDir: store.LIB_DIR,
    libraryCount: libCount,
    parts,
    totalBytes,
    youtubeCookiesFile: ytCookie,
    credentials: {
      available: secrets.credentialsAvailable,
      bilibiliConfigured: Boolean(secrets.bilibili.cookie),
      youtubeConfigured: Boolean(secrets.youtube.content),
      migration: secrets.migration,
      keys: ['dsh-vidglean/bilibili', 'dsh-vidglean/youtube-cookies'],
    },
    envOverride: Boolean(process.env.VIDGLEAN_HOME),
    envVar: process.env.VIDGLEAN_HOME ? 'VIDGLEAN_HOME' : null,
    node: process.version,
    pluginVersion: VERSION,
    layout: '~/.dsh/vidglean/{settings.json, library/<id>/, models/, venv/, exports/}',
  };
}

let biliLoginCache = null; // { cookie, at, value }
function invalidateBiliLoginCache() {
  biliLoginCache = null;
}
async function accountInfo(settings, { fresh = false } = {}) {
  const secrets = await readSecrets();
  let biliInfo = { loggedIn: false };
  if (secrets.bilibili.cookie) {
    if (!fresh && biliLoginCache && biliLoginCache.cookie === secrets.bilibili.cookie && Date.now() - biliLoginCache.at < ENV_TTL_MS) {
      biliInfo = biliLoginCache.value;
    } else {
      try {
        biliInfo = await bili.getLoginInfo(secrets.bilibili.cookie);
      } catch {
        biliInfo = { loggedIn: false, error: '校验失败' };
      }
      if (biliInfo.loggedIn) biliLoginCache = { cookie: secrets.bilibili.cookie, at: Date.now(), value: biliInfo };
    }
    if (!biliInfo.loggedIn && !biliInfo.error && (secrets.bilibili.uid || secrets.bilibili.uname || settings.biliUid || settings.biliUname)) {
      biliInfo = { ...biliInfo, uid: secrets.bilibili.uid || settings.biliUid || '', uname: secrets.bilibili.uname || settings.biliUname || '', saved: true };
    }
  }
  const ytBytes = Buffer.byteLength(secrets.youtube.content || '', 'utf8');
  const ytCookies = { configured: Boolean(secrets.youtube.content), storage: 'dsh-credentials', bytes: ytBytes };
  let proxy = '';
  try {
    proxy = await yt.resolveProxy(settings);
  } catch {}
  return {
    bilibili: { ...biliInfo, configured: Boolean(secrets.bilibili.cookie) },
    youtube: { cookies: ytCookies, proxy, maxHeight: settings.youtubeMaxHeight || 720 },
    credentialsAvailable: secrets.credentialsAvailable,
    migration: secrets.migration,
  };
}

/**
 * Central per-video job mutex. Returns a user-facing conflict message, or null when the
 * job may start. Mutating jobs are serialized per video id / input URL; deleting is refused
 * while any job (read or write) still targets that video.
 */
function jobConflict(action, params = {}) {
  const running = [...jobs.values()].filter((j) => j.status === 'running');
  const targetId = typeof params.id === 'string' && params.id ? params.id : null;
  if (action === 'delete' && targetId) {
    const busy = running.find((j) => j.params?.id === targetId);
    if (busy) return '该视频还有任务正在运行（' + busy.action + '），请等它结束或取消后再删除';
  }
  if (WRITE_ACTIONS.has(action)) {
    const busy = running.find(
      (j) =>
        WRITE_ACTIONS.has(j.action) &&
        ((targetId && j.params?.id === targetId) ||
          (typeof params.input === 'string' && params.input && j.params?.input === params.input) ||
          (typeof params.url === 'string' && params.url && j.params?.url === params.url))
    );
    if (busy) return '该视频已有任务在运行（' + busy.action + '），请等待其完成或先取消';
  }
  return null;
}

/**
 * Environment probing spawns several Python/FFmpeg processes, so /status must not run it
 * on every poll. Cache one successful/complete probe for a short TTL and let callers ask
 * for a fresh one (`?fresh=1`, used by the explicit "刷新" button); concurrent requests share
 * the in-flight probe instead of stacking processes.
 */
const ENV_TTL_MS = 60_000;
let envCache = null; // { at, value }
let envInflight = null;
let envGeneration = 0; // bumped on invalidation so a stale in-flight probe cannot repopulate the cache
function invalidateEnvironmentCache() {
  envGeneration++;
  envCache = null;
  envInflight = null;
}
async function environmentCached(settings, { fresh = false } = {}) {
  if (!fresh && envCache && Date.now() - envCache.at < ENV_TTL_MS) return envCache.value;
  if (!envInflight) {
    const gen = envGeneration;
    envInflight = environment(settings)
      .then((value) => {
        if (gen === envGeneration) envCache = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        if (gen === envGeneration) envInflight = null;
      });
  }
  return envInflight;
}

async function environment(settings) {
  const py = pipeline.defaultPython();
  const ff = pipeline.findFfmpeg();
  let ffOk = false;
  let pyOk = false;
  let asrOk = false;
  let ffVersion = '';
  let pyVersion = '';
  try {
    const r = await pipeline.run(ff, ['-version'], { timeoutMs: 8000 });
    ffOk = r.code === 0;
    ffVersion = (r.stdout.split('\n')[0] || '').slice(0, 100);
  } catch {}
  try {
    const r = await pipeline.run(py, ['--version'], { timeoutMs: 8000 });
    pyOk = r.code === 0;
    pyVersion = (r.stdout || r.stderr || '').trim().slice(0, 60);
  } catch {}
  try {
    if (pyOk) {
      const r = await pipeline.run(py, ['-c', 'import faster_whisper'], { timeoutMs: 20000 });
      asrOk = r.code === 0;
    }
  } catch {}
  let ytDlpOk = false;
  let ytDlpVersion = '';
  try {
    if (pyOk) {
      const r = await pipeline.run(py, ['-m', 'yt_dlp', '--version'], { timeoutMs: 20000 });
      ytDlpOk = r.code === 0;
      ytDlpVersion = (r.stdout || r.stderr || '').trim().slice(0, 40);
    }
  } catch {}
  let qrOk = false;
  try {
    if (pyOk) {
      const r = await pipeline.run(py, ['-c', 'import qrcode'], { timeoutMs: 15000 });
      qrOk = r.code === 0;
    }
  } catch {}
  let proxy = '';
  try {
    proxy = await yt.resolveProxy(settings);
  } catch {}
  const secrets = await readSecrets();
  return {
    ffmpeg: { ok: ffOk, bin: ff, version: ffVersion },
    python: { ok: pyOk, bin: py, version: pyVersion },
    asr: { ok: asrOk, engine: 'faster-whisper', model: settings.asrModel },
    ytDlp: { ok: ytDlpOk, version: ytDlpVersion },
    qrcode: { ok: qrOk },
    youtube: { proxy, proxyConfigured: Boolean(settings.youtubeProxy), cookies: Boolean(secrets.youtube.content), maxHeight: settings.youtubeMaxHeight || 720 },
    cookie: Boolean(secrets.bilibili.cookie),
    credentialsAvailable: secrets.credentialsAvailable,
    dataRoot: store.DATA_ROOT,
    library: store.LIB_DIR,
  };
}

/* ------------------------------ tool helpers ------------------------------ */
function toolsFor(ctxRef, deps = {}) {
  const op = {
    ingest: deps.opIngest || opIngest,
    summary: deps.opSummary || opSummary,
    notes: deps.opNotes || opNotes,
    cards: deps.opCards || opCards,
    quiz: deps.opQuiz || opQuiz,
    ask: deps.opAsk || opAsk,
    export: deps.opExport || opExport,
    learn: deps.opLearn || opLearn,
    delete: deps.opDelete || opDelete,
  };
  const main = defineTool({
    name: 'video_study',
    description: [
      'VidGlean（观笺）视频学习助手（B 站 / YouTube / 其他 yt-dlp 站点）：把一个视频变成可学习、可复习的笔记。支持：下载视频/音频（B 站 DASH；YouTube 用 yt-dlp）、优先取站方字幕、无字幕时用本机 faster-whisper 语音转写，并生成 AI 总结、知识点笔记（章节+要点+概念+公式）、思维导图、复习闪卡、自测题，以及基于转写稿的带时间戳追问。',
      '何时用：用户发来 B 站视频链接/BV 号/b23.tv 短链、YouTube 链接（watch、youtu.be、shorts、live），或任意 yt-dlp 支持的站点 URL（Vimeo、TED、archive.org 等）并想总结、学习、整理笔记、提取知识点、做思维导图/闪卡/测验、或针对视频提问。',
      '其他站点：非 B 站/YouTube 的 URL 走通用 yt-dlp 适配器（platform=generic，本地 id 为 web-<host>-<hash>）；不支持需登录/DRM 的站点。',
      '推荐流程：先 action=learn（一条龙：转写+总结+笔记+闪卡+测验），或 action=ingest 只准备素材；再按需 summary/notes/cards/quiz/ask/export。action=list 看本地资料库，action=show 看某个视频已有内容，action=doctor 检查本机依赖（含 yt-dlp 与 YouTube 代理探测）。',
      'YouTube 说明：本机自动探测本地代理（如 Clash 127.0.0.1:7890）；若 YouTube 要求验证（not a bot）请在插件设置里导入 cookies.txt 或换代理节点。',
      '登录凭据：B 站扫码/SESSDATA 与 YouTube cookies 通过 DSH 凭据库保存（设置 → 观笺），也可通过浏览器面板导入。YouTube cookies 只在调用 yt-dlp 时写入临时文件并在结束后删除。',
      '输出会带 [mm:ss] 时间戳，可点击链接回看原片。',
    ].join('\n'),
    parameters: {
      action: {
        type: 'string',
        required: true,
        description: 'learn | ingest | summary | notes | cards | quiz | ask | export | list | show | doctor | delete | search | tag | pack',
      },
      query: { type: 'string', description: 'action=search 的关键词：跨资料库搜标题/作者/标签/总结/笔记/概念/转写正文' },
      tags: { type: 'string', description: 'action=tag 时的标签（逗号分隔，覆盖该视频标签）' },
      tag: { type: 'string', description: 'action=search 时按标签过滤' },
      platform: { type: 'string', description: 'action=search 时按平台过滤：bilibili | youtube | generic（其他站点）' },
      includeTranscript: { type: 'boolean', description: 'action=pack 时是否包含逐字稿（默认不含）' },
      includeChat: { type: 'boolean', description: 'action=pack 时是否包含问答记录（默认不含）' },
      url: {
        type: 'string',
        description:
          '视频链接：B 站链接 / BV 号 / b23.tv 短链，YouTube 链接（watch?v=、youtu.be、shorts、live）或 11 位视频 ID，或任意 yt-dlp 支持的站点 URL（Vimeo/TED 等，platform=generic）；learn/ingest 时必填；其他 action 可用 id 指定本地视频',
      },
      id: { type: 'string', description: '本地视频 ID（B 站如 BV1xxxx-p1；YouTube 如 yt-dQw4w9WgXcQ），可由 list/show/ingest 返回' },
      question: { type: 'string', description: 'action=ask 时的问题' },
      page: { type: 'integer', description: 'B 站分 P 序号，默认 1（YouTube 忽略）' },
      force: { type: 'boolean', description: '强制重新转写或重新生成' },
      keepMedia: { type: 'boolean', description: '是否保留 video.mp4 / audio.m4a（默认保留）' },
      ids: { type: 'array', items: { type: 'string' }, description: 'action=pack 时可选的视频 ID 列表；省略则打包整个资料库' },
    },
    output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: String(v) }] },
    timeoutMs: 3600000,
    async execute(args, exec) {
      const a = String(args?.action ?? '').trim();
      const settings = await loadSettings();
      const logs = [];
      const log = (m) => logs.push(m);
      const ctxRef = ctxRefRef.current;
      const signal = exec?.signal; // caller-owned cancellation from DSH
      try {
        if (a === 'doctor') return JSON.stringify(await environment(settings), null, 2);
        if (a === 'list') {
          const list = await store.listVideos();
          if (!list.length) return '资料库还是空的。发一个 B 站或 YouTube 链接并调用 video_study action=learn 开始第一个视频。';
          return list
            .map(
              (v) =>
                `- ${v.id} [${labelOf(v.platform)}] · ${v.title}（${v.author || '未知作者'}，${store.clock(v.duration)}）· 转写:${v.transcriptSource || '无'} · 总结:${v.hasSummary ? '有' : '无'} · 笔记:${v.hasNotes ? '有' : '无'} · 卡片:${v.cardCount}`
            )
            .join('\n');
        }
        if (a === 'show') {
          const id = args.id || (await resolveIdFromUrl(args.url, settings));
          const data = await loadVideo(id);
          if (!data) return '找不到视频 ' + id + '。先 action=learn 或 action=list。';
          return JSON.stringify(
            {
              meta: data.meta,
              transcriptSegments: data.transcript?.segments?.length || 0,
              summary: data.summary?.text?.slice(0, 800) || null,
              notesTitle: data.notes?.title || null,
              chapterCount: data.notes?.chapters?.length ?? 0,
              cardCount: data.cards?.length ?? 0,
              quizCount: data.quiz?.length ?? 0,
              files: data.meta?.files || null,
              dataRoot: store.videoDir(id),
            },
            null,
            2
          );
        }
        if (a === 'search') {
          const hits = await kb.searchLibrary(args.query || args.q || '', { platform: args.platform || '', tag: args.tag || '', limit: 20 });
          if (!hits.length) return '资料库里没有匹配「' + (args.query || '') + '」的视频。';
          return hits
            .map(
              (h) =>
                '- ' +
                h.id +
                ' [' +
                labelOf(h.platform) +
                '] ' +
                h.title +
                '（' +
                (h.author || '') +
                '，' +
                store.clock(h.duration) +
                '）' +
                (h.tags?.length ? ' 标签:' + h.tags.join('/') : '') +
                (h.snippet ? '\n   …' + h.snippet : '')
            )
            .join('\n');
        }
        if (a === 'tag') {
          const id = args.id || (await resolveIdFromUrl(args.url, settings));
          const data = await store.getVideo(id);
          if (!data) return '找不到视频 ' + id;
          data.meta.tags = kb.normTags(args.tags || '');
          await store.writeMeta(id, data.meta);
          return '已更新标签：' + id + ' → ' + (data.meta.tags.join(', ') || '（无）');
        }
        if (a === 'pack') {
          const ids = Array.isArray(args.ids) && args.ids.length ? args.ids.map(String) : null;
          const r = await (deps.buildKnowledgePack || kb.buildKnowledgePack)(ids, { includeTranscript: args.includeTranscript === true, includeChat: args.includeChat === true });
          return '已生成只读知识包：' + r.dir + '（' + r.manifest.count + ' 个视频，默认只含派生知识，不含逐字稿/聊天/媒体/Cookie；如需逐字稿传 includeTranscript=true）';
        }
        if (a === 'delete') {
          const id = args.id || (await resolveIdFromUrl(args.url, settings));
          await op.delete({ id });
          return '已删除 ' + id;
        }
        if (a === 'ask') {
          const id = args.id || (await resolveIdFromUrl(args.url, settings));
          const res = await op.ask({ id, question: args.question }, { settings, log, ctx: ctxRef, signal });
          return `问题：${args.question}\n\n${res.text}\n\n【依据】\n${res.citations.map((c) => `- [${store.clock(c.t)}] ${c.text}`).join('\n')}`;
        }
        if (a === 'export') {
          const id = args.id || (await resolveIdFromUrl(args.url, settings));
          const r = await op.export({ id }, { settings, log });
          return `已导出 Markdown：${r.path}（${r.chars} 字）`;
        }
        if (a === 'learn') {
          if (!args.url) return '缺少 url：请提供视频链接、BV 号或视频 ID';
          const r = await op.learn({ input: args.url, page: args.page, force: args.force, keepMedia: args.keepMedia }, { settings, log, ctx: ctxRef, signal });
          return formatLearnResult(r, logs);
        }
        if (a === 'ingest') {
          if (!args.url) return '缺少 url：请提供视频链接、BV 号或视频 ID';
          const r = await op.ingest({ input: args.url, page: args.page, force: args.force, keepMedia: args.keepMedia }, { settings, log, ctx: ctxRef, signal });
          return formatIngestResult(r.meta, logs);
        }
        if (a === 'summary' || a === 'notes' || a === 'cards' || a === 'quiz') {
          const id = args.id || (await resolveIdFromUrl(args.url, settings));
          const data = await loadVideo(id);
          if (!data) return '找不到视频 ' + id + '。先 action=ingest 准备素材。';
          if (a === 'summary') {
            const r = await op.summary({ id }, { settings, log, ctx: ctxRef, signal });
            return `【${data.meta.title}】\n${data.meta.url}\n\n${r.text}`;
          }
          if (a === 'notes') {
            const r = await op.notes({ id }, { settings, log, ctx: ctxRef, signal });
            return formatNotes(id, r.notes, data.meta);
          }
          if (a === 'cards') {
            const r = await op.cards({ id }, { settings, log, ctx: ctxRef, signal });
            return r.cards.map((c, i) => `${i + 1}. Q: ${c.q}\n   A: ${c.a}${c.t ? ' [' + store.clock(c.t) + ']' : ''}`).join('\n');
          }
          if (a === 'quiz') {
            const r = await op.quiz({ id }, { settings, log, ctx: ctxRef, signal });
            return r.quiz
              .map(
                (q, i) =>
                  `${i + 1}. ${q.q}\n${(q.options || [])
                    .map((o, j) => {
                      const L = String.fromCharCode(65 + j);
                      const s = String(o);
                      return '   ' + (/^[A-D][.、)．]\s*/.test(s) ? s : L + '. ' + s);
                    })
                    .join('\n')}\n   答案: ${q.answer}\n   解析: ${q.explain}`
              )
              .join('\n\n');
          }
        }
        return '未知 action：' + a + '。可用：learn | ingest | summary | notes | cards | quiz | ask | export | list | show | doctor | delete | search | tag | pack';
      } catch (e) {
        // Let DSH classify user cancellation as ABORTED instead of returning it as text.
        if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
        const tail = logs.length ? '\n过程日志：\n' + logs.slice(-8).join('\n') : '';
        return `VidGlean（观笺）出错（${e?.code || 'ERROR'}）：${e?.message || e}${tail}`;
      }
    },
  });
  return [main];
}

async function resolveIdFromUrl(url) {
  if (!url) throw new Error('缺少 id 或 url');
  const { bilibili } = await readSecrets();
  const cookie = bilibili.cookie;
  const platform = pipeline.platformOf(url);
  if (platform === 'youtube') return `yt-${yt.extractId(url)}`;
  if (platform === 'generic') {
    // deterministic local id from the URL (same as pipeline.prepareYtdlp)
    const gid = yt.extractUrlId(url);
    if (gid) return gid;
  }
  // bilibili (or legacy raw id): resolve via Bilibili API
  const ref = await bili.resolveInput(url, { cookie });
  const view = await bili.getView(ref, { cookie });
  const pageNo = Number(ref.page) || 1;
  return `${view.bvid}-p${pageNo}`;
}

function formatNotes(id, notes, meta) {
  const lines = [`# ${notes.title || meta.title}`, '', notes.overview || '', ''];
  for (const c of notes.chapters || []) {
    lines.push(`## [${store.clock(c.start)}] ${c.title}`, '');
    if (c.summary) lines.push(c.summary, '');
    for (const p of c.points || []) lines.push(`- **${p.title}**：${p.detail}${p.evidence?.length ? ' ' + p.evidence.map((e) => `[${store.clock(e.t)}]`).join(' ') : ''}`);
    lines.push('');
  }
  if (notes.concepts?.length) {
    lines.push('## 关键概念', '', ...notes.concepts.map((c) => `- **${c.term}**：${c.meaning} [${store.clock(c.t)}]`), '');
  }
  if (notes.formulas?.length) {
    lines.push('## 关键数字 / 公式 / 参数', '', ...notes.formulas.map((f) => `- **${f.name}**：${f.value}${f.note ? '（' + f.note + '）' : ''} [${store.clock(f.t)}]`), '');
  }
  if (notes.tips?.length) {
    lines.push('## 易错点与提醒', '', ...notes.tips.map((t) => `- ${t}`), '');
  }
  if (notes.takeaways?.length) {
    lines.push('## 核心收获', '', ...notes.takeaways.map((t) => `- ${t}`), '');
  }
  lines.push(`（视频 ID：${id}；原文与后续操作见资料库）`);
  return lines.join('\n');
}

function formatIngestResult(m, logs) {
  const lines = [
    `✅ 已转写：${m.title}`,
    `作者：${m.author || '未知'} · 时长 ${store.clock(m.duration)} · 原片 ${m.url}`,
    `转写来源：${m.transcriptSource}（${m.transcriptChars} 字）`,
  ];
  if (m.files?.mp4 || m.files?.audio) lines.push(`本地文件：${m.files.mp4 || ''} ${m.files.audio || ''}`.trim());
  lines.push('', `视频 ID：${m.id}（后续可 action=summary/notes/cards/quiz/ask/export）`);
  if (logs.length) lines.push('— 过程 —', ...logs.slice(-10));
  return lines.join('\n');
}

function formatLearnResult(r, logs) {
  const m = r.meta;
  const lines = [`✅ 已处理：${m.title}`, `UP 主：${m.author} · 时长 ${store.clock(m.duration)} · 原片 ${m.url}`, `转写来源：${m.transcriptSource}（${m.transcriptChars} 字）`];
  if (m.files?.mp4 || m.files?.audio) lines.push(`本地文件：${m.files.mp4 || ''} ${m.files.audio || ''}`.trim());
  lines.push('', `视频 ID：${m.id}（后续可 action=notes/cards/quiz/ask/export）`, '');
  if (r.summary?.text) lines.push('## AI 总结', '', r.summary.text, '');
  else lines.push('（AI 总结未生成：' + (r.summaryError || '未知') + '）', '');
  if (r.notes?.notes) lines.push(formatNotes(m.id, r.notes.notes, m), '');
  else lines.push('（知识点笔记未生成：' + (r.notesError || '未知') + '）', '');
  if (r.cards?.cards?.length) lines.push('## 复习闪卡', '', ...r.cards.cards.slice(0, 20).map((c, i) => `${i + 1}. Q: ${c.q}\n   A: ${c.a}`), '');
  if (r.quiz?.quiz?.length)
    lines.push(
      '## 自测题',
      '',
      ...r.quiz.quiz.map(
        (q, i) =>
          `${i + 1}. ${q.q}\n${(q.options || [])
            .map((o, j) => {
              const L = String.fromCharCode(65 + j);
              const s = String(o);
              return '   ' + (/^[A-D][.、)．]\s*/.test(s) ? s : L + '. ' + s);
            })
            .join('\n')}\n   答案：${q.answer}\n   解析：${q.explain}`
      ),
      ''
    );
  if (logs.length) lines.push('— 过程 —', ...logs.slice(-10));
  return lines.join('\n');
}

/* ------------------------------ HTTP API ------------------------------ */
function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
const ASR_MODELS = new Set(['tiny', 'base', 'small', 'medium', 'large-v3']);
const SETTING_LANGS = new Set(['zh', 'en', 'auto', 'ja', 'ko']);
const MAX_HEIGHT_CHOICES = new Set([360, 480, 720, 1080]);
/** Validate POST /settings values; returns a user-facing error message or null. */
function validateSettingsPatch(body) {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return '设置内容必须是 JSON 对象';
  for (const [k, v] of Object.entries(body)) {
    if (k === 'keepMedia') {
      if (typeof v !== 'boolean') return 'keepMedia 必须是布尔值';
      continue;
    }
    if (k === 'youtubeMaxHeight') {
      if (typeof v !== 'number' || !Number.isInteger(v) || !MAX_HEIGHT_CHOICES.has(v)) return 'youtubeMaxHeight 只能是 360 / 480 / 720 / 1080';
      continue;
    }
    if (typeof v !== 'string') return k + ' 必须是字符串';
    if (v.length > 2048) return k + ' 过长';
    if (k === 'asrModel') {
      if (!ASR_MODELS.has(v)) return 'asrModel 不支持：' + v + '（可选 tiny/base/small/medium/large-v3）';
    } else if (k === 'language') {
      if (!SETTING_LANGS.has(v)) return 'language 不支持：' + v + '（可选 zh/en/auto/ja/ko）';
    } else if (k === 'youtubeProxy') {
      const t = v.trim();
      if (t && !/^(https?|socks5h?|socks4a?):\/\/[^\s]+$/i.test(t)) return 'youtubeProxy 需要形如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890 的地址';
    } else if (k === 'provider' || k === 'model') {
      if (v.trim() && /\s/.test(v.trim())) return k + ' 不能包含空白字符';
    }
  }
  return null;
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
class BodyTooLargeError extends Error {
  constructor() {
    super('请求体过大');
    this.name = 'BodyTooLargeError';
    this.status = 413;
  }
}
async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const c of req) {
    bytes += c.length;
    if (bytes > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function createApiHandler(getCtx) {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const route = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) || '/' : url.pathname;
    const settings = await loadSettings();
    const ctx = getCtx();
    try {
      if (req.method === 'GET' && (route === '/' || route === '/status')) {
        const fresh = url.searchParams.get('fresh') === '1';
        let envNow;
        try {
          envNow = await environmentCached(settings, { fresh });
        } catch {
          envNow = null;
        }
        let accNow;
        try {
          accNow = await accountInfo(settings, { fresh });
        } catch {
          accNow = null;
        }
        const secrets = await readSecrets();
        const hasCookie = Boolean(secrets.bilibili.cookie);
        const hasYoutubeCookies = Boolean(secrets.youtube.content);
        const biliLoggedIn = Boolean(accNow?.bilibili?.loggedIn);
        const biliTitle = biliLoggedIn
          ? '已登录' + (accNow.bilibili.uname ? ' ' + accNow.bilibili.uname : accNow.bilibili.mid ? ' UID ' + accNow.bilibili.mid : '')
          : hasCookie
            ? '登录已失效'
            : '未登录';
        const ytCookieOk = Boolean(hasYoutubeCookies);
        const ytTitle = ytCookieOk ? '已配置 cookies' : '未配置 cookies';
        json(res, 200, {
          ok: true,
          value: {
            version: VERSION,
            model: analyze.currentRoute(ctx, settings),
            settings: {
              hasCookie,
              hasYoutubeCookies,
              youtubeProxy: settings.youtubeProxy || '',
              youtubeMaxHeight: settings.youtubeMaxHeight || 720,
              asrModel: settings.asrModel,
              language: settings.language,
              keepMedia: settings.keepMedia,
            },
            account: {
              bilibili: {
                loggedIn: biliLoggedIn,
                title: biliTitle,
                uid: accNow?.bilibili?.mid || settings.biliUid || '',
                uname: accNow?.bilibili?.uname || settings.biliUname || '',
              },
              youtube: { cookiesConfigured: hasYoutubeCookies, cookiesOk: ytCookieOk, title: ytTitle },
            },
            credentials: { available: secrets.credentialsAvailable, migration: secrets.migration },
            env: envNow,
            count: (await store.listVideos()).length,
          },
        });
        return;
      }
      if (req.method === 'GET' && route === '/library') {
        json(res, 200, { ok: true, value: await store.listVideos() });
        return;
      }
      if (req.method === 'GET' && route === '/search') {
        const q = url.searchParams.get('q') || '';
        const platform = url.searchParams.get('platform') || '';
        const tag = url.searchParams.get('tag') || '';
        const rawLimit = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 100) : 20;
        json(res, 200, { ok: true, value: await kb.searchLibrary(q, { platform, tag, limit }) });
        return;
      }
      if (req.method === 'POST' && route === '/video-tags') {
        const body = await readBody(req);
        if (!body || typeof body !== 'object') {
          json(res, 400, { ok: false, error: 'bad body' });
          return;
        }
        const id = String(body.id || '');
        const data = await store.getVideo(id);
        if (!data) {
          json(res, 404, { ok: false, error: 'not found' });
          return;
        }
        const meta = data.meta;
        if ('tags' in body) meta.tags = kb.normTags(body.tags);
        if ('collections' in body) meta.collections = kb.normTags(body.collections);
        if ('favorite' in body) meta.favorite = body.favorite === true;
        await store.writeMeta(id, meta);
        json(res, 200, { ok: true, value: { id, tags: meta.tags || [], collections: meta.collections || [], favorite: Boolean(meta.favorite) } });
        return;
      }
      if (req.method === 'POST' && route === '/knowledge-pack') {
        const body = await readBody(req);
        try {
          const r = await kb.buildKnowledgePack(Array.isArray(body.ids) && body.ids.length ? body.ids : null, {
            includeTranscript: body.includeTranscript === true,
            includeChat: body.includeChat === true,
          });
          json(res, 200, { ok: true, value: r });
          return;
        } catch (e) {
          json(res, 500, { ok: false, error: String(e?.message || e) });
          return;
        }
      }

      if (req.method === 'GET' && route === '/video') {
        const id = url.searchParams.get('id') || '';
        const data = await loadVideo(id);
        if (!data) {
          json(res, 404, { ok: false, error: 'not found' });
          return;
        }
        json(res, 200, { ok: true, value: data });
        return;
      }
      if (req.method === 'GET' && route === '/cover') {
        const id = url.searchParams.get('id') || '';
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
        return;
      }
      if (req.method === 'POST' && route === '/open-folder') {
        const body = await readBody(req);
        const which = String(body.which || 'dataRoot');
        const target = which === 'library' ? store.LIB_DIR : store.DATA_ROOT;
        try {
          await fs.mkdir(target, { recursive: true });
        } catch {}
        try {
          if (process.platform === 'win32') spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();
          else if (process.platform === 'darwin') spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
          else spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
          json(res, 200, { ok: true, value: { opened: target } });
        } catch (e) {
          json(res, 200, { ok: false, error: '无法打开文件夹：' + String(e?.message || e) });
        }
        return;
      }
      if (req.method === 'POST' && route === '/storage/clean') {
        // Remove only known temp artifacts. Never touch library, models, venv, settings or cookies.
        for (const j of jobs.values())
          if (j.status === 'running') {
            json(res, 200, { ok: false, error: '⏳ 有任务正在运行，稍后再清理临时文件' });
            return;
          }
        let removed = 0;
        let freed = 0;
        const names = [];
        let ents = [];
        try {
          ents = await fs.readdir(store.DATA_ROOT, { withFileTypes: true });
        } catch {}
        for (const e of ents) {
          const hit = e.name === '.yt-test' || e.name === '.qr-render.json' || e.name.startsWith('.yt-tmp-') || e.name.startsWith('.yt-cookies-');
          if (!hit) continue;
          const p = join(store.DATA_ROOT, e.name);
          try {
            const s = await dirStats(p);
            freed += s.bytes;
            removed += s.files || 1;
            names.push(e.name);
            await fs.rm(p, { recursive: true, force: true });
          } catch {}
        }
        json(res, 200, { ok: true, value: { removed, freed, names } });
        return;
      }
      if (req.method === 'GET' && route === '/storage') {
        json(res, 200, { ok: true, value: await storageInfo(settings) });
        return;
      }
      if (req.method === 'GET' && route === '/account') {
        json(res, 200, { ok: true, value: await accountInfo(settings) });
        return;
      }
      if (req.method === 'POST' && route === '/youtube-cookies') {
        const body = await readBody(req);
        const content = String(body.content ?? '');
        const clearFirst = Boolean(body.clear);
        if (clearFirst) {
          const r = await settingsStore.clearYoutubeCookies();
          json(res, 200, { ok: true, value: { configured: false, deleted: r.deleted } });
          return;
        }
        if (content.length < 20) {
          json(res, 400, { ok: false, error: 'cookies 内容太短，请粘贴 Netscape cookies.txt 全文' });
          return;
        }
        if (!/# Netscape HTTP Cookie File/i.test(content) && !/\tyoutube\.com\t/i.test(content)) {
          json(res, 400, { ok: false, error: '这看起来不是 YouTube 的 Netscape cookies.txt 文件（需带 # Netscape HTTP Cookie File 头）' });
          return;
        }
        const cookieRows = content
          .split(/\r?\n/)
          .filter((l) => l && !l.startsWith('#') && l.includes('\t'))
          .map((l) => l.split('\t'));
        const validRows = cookieRows.filter((c) => c.length >= 7 && /(^|\.)(youtube\.com|google\.com)$/.test(c[0]));
        if (!validRows.length) {
          json(res, 400, { ok: false, error: 'cookies.txt 里没有找到 youtube.com / google.com 的 7 列 Netscape Cookie 行' });
          return;
        }
        await settingsStore.setYoutubeCookies(content);
        json(res, 200, { ok: true, value: { configured: true, storage: 'dsh-credentials', bytes: Buffer.byteLength(content, 'utf8') } });
        return;
      }
      if (req.method === 'POST' && route === '/bili-logout') {
        await settingsStore.clearBilibiliCookie();
        await saveSettings({ biliUid: '', biliUname: '' });
        invalidateBiliLoginCache();
        json(res, 200, { ok: true, value: { hasCookie: false } });
        return;
      }
      if (req.method === 'POST' && route === '/bili-sessdata') {
        const body = await readBody(req);
        const raw = String(body.cookie ?? '').trim();
        if (!raw) {
          json(res, 400, { ok: false, error: 'SESSDATA 不能为空' });
          return;
        }
        if (/[;\s]/.test(raw) || (raw.includes('=') && !/^SESSDATA=[^;\s]+$/.test(raw))) {
          json(res, 400, { ok: false, error: '只粘贴 SESSDATA 一个值，不要粘贴整段 Cookie' });
          return;
        }
        const cookie = raw.includes('=') ? raw : 'SESSDATA=' + raw;
        if (!/^SESSDATA=[^;\s]+$/.test(cookie)) {
          json(res, 400, { ok: false, error: '看起来不是 SESSDATA' });
          return;
        }
        let info = null;
        try {
          info = await bili.getLoginInfo(cookie);
        } catch {}
        if (info && info.loggedIn === false && !info.error) {
          json(res, 400, { ok: false, error: 'SESSDATA 无效或已过期（B 站返回未登录）' });
          return;
        }
        await settingsStore.setBilibiliCookie(cookie, { uid: info?.mid ? String(info.mid) : '', uname: info?.uname || '' });
        await saveSettings({ biliUid: info?.mid ? String(info.mid) : '', biliUname: info?.uname || '' });
        invalidateBiliLoginCache();
        json(res, 200, { ok: true, value: { hasCookie: true, verified: Boolean(info && info.loggedIn), uname: info?.uname || '' } });
        return;
      }
      if (req.method === 'POST' && route === '/bili-qr') {
        try {
          const q = await bili.qrGenerate();
          // Render QR locally with Python qrcode -> data URL; fall back to URL only.
          const py = pipeline.defaultPython();
          const outFile = join(store.DATA_ROOT, '.qr-render.json');
          await store.ensureRoot();
          await pipeline.run(py, [join(import.meta.dirname, '..', 'py', 'qr_svg.py'), '--url', q.url, '--out', outFile], { timeoutMs: 20000 });
          let dataUrl = '';
          let ascii = '';
          try {
            const j = JSON.parse(await fs.readFile(outFile, 'utf8'));
            dataUrl = j.dataUrl || '';
            ascii = j.text || '';
          } catch {}
          try {
            await fs.rm(outFile, { force: true });
          } catch {}
          json(res, 200, { ok: true, value: { key: q.key, url: q.url, dataUrl, ascii } });
        } catch (e) {
          json(res, 200, { ok: false, error: String(e?.message || e), code: e?.code || 'ERROR' });
        }
        return;
      }
      if (req.method === 'POST' && route === '/bili-qr-poll') {
        const body = await readBody(req);
        try {
          const r = await bili.qrPoll(body.key || '');
          if (r.state === 'ok') {
            let uid = r.userId || '';
            let uname = '';
            try {
              const info = await bili.getLoginInfo(r.cookie);
              if (info.loggedIn) {
                uid = String(info.mid || uid);
                uname = info.uname || '';
              }
            } catch {}
            await settingsStore.setBilibiliCookie(r.cookie, { uid, uname });
            await saveSettings({ biliUid: uid, biliUname: uname });
            invalidateBiliLoginCache();
            json(res, 200, { ok: true, value: { state: 'ok', userId: r.userId || '' } });
          } else {
            json(res, 200, { ok: true, value: { state: r.state, message: r.message || '' } });
          }
        } catch (e) {
          json(res, 200, { ok: false, error: String(e?.message || e), code: e?.code || 'ERROR' });
        }
        return;
      }
      if (req.method === 'POST' && route === '/yt-test') {
        const body = await readBody(req);
        const proxy = String(body.proxy ?? '').trim() || settings.youtubeProxy || (await yt.resolveProxy(settings));
        const py = pipeline.defaultPython();
        try {
          const r = await pipeline.run(py, ['-m', 'yt_dlp', '--version'], { timeoutMs: 15000 });
          if (r.code !== 0) {
            json(res, 200, { ok: true, value: { ok: false, proxy, message: 'yt-dlp 未安装' } });
            return;
          }
          const outDir = join(store.DATA_ROOT, '.yt-test');
          await fs.mkdir(outDir, { recursive: true });
          const t0 = Date.now();
          const { youtube } = await readSecrets();
          const info = await withTempYoutubeCookies(store.DATA_ROOT, youtube.content, (cookiesFile) =>
            yt.getMeta('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { python: py, proxy, cookies: cookiesFile, outDir })
          );
          await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
          json(res, 200, { ok: true, value: { ok: true, proxy, ms: Date.now() - t0, title: info.title, duration: info.duration } });
        } catch (e) {
          json(res, 200, { ok: true, value: { ok: false, proxy, message: String(e?.message || e).slice(0, 400), code: e?.code || 'ERROR' } });
        }
        return;
      }
      if (req.method === 'POST' && route === '/settings') {
        const body = await readBody(req);
        const rejected = Object.keys(body).filter((k) => !HTTP_WRITABLE_SETTINGS.includes(k));
        if (rejected.length) {
          json(res, 400, { ok: false, error: '不支持的设置项（登录 Cookie 请用扫码或专用导入接口）：' + rejected.join(', '), code: 'BAD_SETTING' });
          return;
        }
        const invalid = validateSettingsPatch(body);
        if (invalid) {
          json(res, 400, { ok: false, error: invalid, code: 'BAD_SETTING' });
          return;
        }
        await saveSettings(body);
        // Proxy / maxHeight / model settings feed the cached /status and /account snapshots.
        invalidateEnvironmentCache();
        invalidateBiliLoginCache();
        const next = await loadSettings();
        const secrets = await readSecrets();
        json(res, 200, {
          ok: true,
          value: {
            hasCookie: Boolean(secrets.bilibili.cookie),
            hasYoutubeCookies: Boolean(secrets.youtube.content),
            youtubeProxy: next.youtubeProxy || '',
            youtubeMaxHeight: next.youtubeMaxHeight || 720,
            asrModel: next.asrModel,
            language: next.language,
            keepMedia: next.keepMedia,
            provider: next.provider,
            model: next.model,
          },
        });
        return;
      }
      if (req.method === 'POST' && route === '/jobs') {
        const body = await readBody(req);
        const handler = {
          ingest: opIngest,
          summary: opSummary,
          notes: opNotes,
          cards: opCards,
          quiz: opQuiz,
          ask: opAsk,
          learn: opLearn,
          export: opExport,
          delete: opDelete,
        }[body.action];
        if (!handler) {
          json(res, 400, { ok: false, error: 'unknown action' });
          return;
        }
        const params = { ...body };
        delete params.action;
        const conflict = jobConflict(body.action, params);
        if (conflict) {
          json(res, 409, { ok: false, error: conflict, code: 'JOB_CONFLICT' });
          return;
        }
        const job = startJob(body.action, params, (log, signal) =>
          handler(params, { settings, log, ctx, signal }).then(async (result) => {
            if (['ingest', 'summary', 'notes', 'cards', 'quiz', 'learn'].includes(body.action)) {
              try {
                await fs.mkdir(join(store.DATA_ROOT, 'exports'), { recursive: true });
                await store.writeJson(join(store.DATA_ROOT, 'exports', store.safeId(params.id || result?.id || 'latest') + '-' + body.action + '.json'), result);
              } catch {}
            }
            return result;
          })
        );
        json(res, 200, { ok: true, value: compactJob(job) });
        return;
      }
      if (req.method === 'GET' && route === '/jobs') {
        json(res, 200, { ok: true, value: [...jobs.values()].slice(-30).reverse().map(compactJob) });
        return;
      }
      if (req.method === 'GET' && route === '/job') {
        const job = jobs.get(url.searchParams.get('id') || '');
        if (!job) {
          json(res, 404, { ok: false, error: 'job not found' });
          return;
        }
        json(res, 200, { ok: true, value: { ...compactJob(job), logs: job.logs, result: job.result } });
        return;
      }
      if (req.method === 'POST' && route === '/jobs/cancel') {
        const body = await readBody(req);
        const job = jobs.get(String(body.id || ''));
        if (!job) {
          json(res, 404, { ok: false, error: 'job not found' });
          return;
        }
        if (job.status !== 'running') {
          json(res, 200, { ok: true, value: compactJob(job) });
          return;
        }
        try {
          job.controller?.abort();
        } catch {}
        // Cooperative: the running operation observes the signal and settles shortly; poll /job.
        json(res, 200, { ok: true, value: { ...compactJob(job), cancelling: true } });
        return;
      }
      if (req.method === 'POST' && route === '/jobs/clear') {
        for (const [k, j] of jobs) if (j.status !== 'running') jobs.delete(k);
        json(res, 200, { ok: true });
        return;
      }
      json(res, 404, { ok: false, error: 'not found' });
    } catch (e) {
      if (e instanceof BodyTooLargeError) {
        json(res, 413, { ok: false, error: e.message, code: 'BODY_TOO_LARGE' });
        return;
      }
      json(res, 500, { ok: false, error: String(e?.message || e), code: e?.code || 'ERROR' });
    }
  };
}

/* ------------------------------ apply ------------------------------ */
export { createApiHandler, settingsStore, toolsFor };
// Test hook: lets tests exercise real host operations (e.g. opDelete) under a temp VIDGLEAN_HOME.
export const __testOps = { opDelete, validateSettingsPatch, environmentCached, invalidateEnvironmentCache, invalidateBiliLoginCache, jobConflict, jobs };

export function apply(ctx) {
  const prevRef = ctxRefRef.current;
  ctxRefRef.current = ctx;
  const ai = { llm: null, agentDefaultModel: null };
  ctx.inject(['llm', 'agentDefaultModel'], (aiCtx) => {
    ai.llm = aiCtx.llm;
    ai.agentDefaultModel = aiCtx.agentDefaultModel;
    aiCtx.effect(() => () => {
      ai.llm = null;
      ai.agentDefaultModel = null;
    });
  });
  // expose llm/default-model on a stable object fetched by ref
  const ctxProxy = new Proxy(ctx, {
    get(target, prop) {
      if (prop === 'llm') return ai.llm || target.llm;
      if (prop === 'agentDefaultModel') return ai.agentDefaultModel || target.agentDefaultModel;
      return target[prop];
    },
  });
  ctxRefRef.current = ctxProxy;

  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => {
      const disposers = toolsFor(ctxRefRef).map((tool) => toolCtx.tools.register(tool));
      return () => {
        for (const d of disposers)
          try {
            d?.();
          } catch {}
      };
    }, 'dsh-vidglean: tools');
  });

  ctx.inject(['webServer'], (sctx) => {
    sctx.effect(() => {
      const handler = createApiHandler(() => ctxRefRef.current);
      const disposer = sctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler });
      return () => {
        try {
          disposer?.();
        } catch {}
      };
    }, 'dsh-vidglean: http api');
  });

  ctx.effect(() => {
    store.ensureRoot().catch(() => {});
    settingsStore.ensureMigrated().catch(() => {});
    settingsStore.cleanupStaleTempCookies().catch(() => {});
    return () => {
      // Only drop the binding if nobody replaced it after us; the previous value is
      // `{current:null}` (or the prior instance's proxy), never `undefined`.
      if (ctxRefRef.current === ctxProxy) ctxRefRef.current = prevRef;
    };
  }, 'dsh-vidglean: init');
}
