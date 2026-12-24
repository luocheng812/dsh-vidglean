/** Route-level coverage for the five HTTP route modules api.test.ts only touches lightly: status, library, account, settings and storage. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
import { promises as fsp } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { QuizItem, SummaryFile, Transcript, VideoMeta, VideoSummary } from '../../src/host/shared/types.ts';
import type { RouteContext } from '../../src/host/http/http.ts';
import type { RuntimeJob } from '../../src/host/runtime/jobs.ts';

// Hermetic: point VIDGLEAN_HOME at a temp dir before importing any host module.
const HOME = await mkdtemp(join(tmpdir(), 'vg-routes-'));
process.env['VIDGLEAN_HOME'] = HOME;
const BIN_DIR = join(HOME, 'bin');
await mkdir(BIN_DIR, { recursive: true });
const FFMPEG_BIN = join(BIN_DIR, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const YTDLP_BIN = join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
await writeFile(FFMPEG_BIN, '');
await writeFile(YTDLP_BIN, '');
process.env['VIDGLEAN_FFMPEG'] = FFMPEG_BIN;
process.env['VIDGLEAN_YTDLP_BIN'] = YTDLP_BIN;

const { createApiHandler } = await import('../../src/host/http/router.ts');
const { ctxRefRef, loadSettings, saveSettings } = await import('../../src/host/runtime/state.ts');
const { invalidateBiliLoginCache } = await import('../../src/host/runtime/account.ts');
const { invalidateEnvironmentCache } = await import('../../src/host/runtime/environment.ts');
const { jobs } = await import('../../src/host/runtime/jobs.ts');
const store = await import('../../src/host/library/store.ts');
const kb = await import('../../src/host/library/knowledge.ts');
const { VERSION } = await import('../../src/host/shared/version.ts');
const { CREDENTIAL_KEYS } = await import('../../src/host/settings/settings.ts');
const { status: statusRoute } = await import('../../src/host/http/routes/status.ts');
const { youtubeCookies: youtubeCookiesRoute, biliLogout: biliLogoutRoute, biliSessdata: biliSessdataRoute } = await import('../../src/host/http/routes/account.ts');

const realFetch = globalThis.fetch;

interface CredPayload {
  version?: number;
  cookie?: string;
  uid?: string;
  uname?: string;
  content?: string;
  savedAt?: string;
}
interface CredRecord {
  kind: string;
  payload: CredPayload;
}
type CredMutator = (cur: CredRecord | undefined) => CredRecord | undefined | Promise<CredRecord | undefined>;
interface TestCreds {
  map: Map<string, CredRecord>;
  readRecord(key: string): Promise<CredRecord | undefined>;
  modifyRecord(key: string, mutate: CredMutator): Promise<CredRecord | undefined>;
  deleteRecord(key: string): Promise<void>;
}

function fakeCreds(initial: Record<string, CredRecord> = {}): TestCreds {
  const map = new Map<string, CredRecord>(Object.entries(initial));
  return {
    map,
    readRecord: async (key) => map.get(key),
    modifyRecord: async (key, mutate) => {
      const cur = map.get(key);
      const next = await mutate(cur);
      if (next !== undefined) map.set(key, next);
      return next ?? cur;
    },
    deleteRecord: async (key) => {
      map.delete(key);
    },
  };
}

interface TestCtx {
  get(name: string): TestCreds | undefined;
  credentials: TestCreds;
  agentDefaultModel: null;
}
function makeCtx(creds: TestCreds): TestCtx {
  return { get: (name) => (name === 'credentials' ? creds : undefined), credentials: creds, agentDefaultModel: null };
}

/** Bind a fresh credential store to the process-wide host state used by loadSettings/readSecrets. */
function bind(creds: TestCreds = fakeCreds()): TestCreds {
  (ctxRefRef as { current: unknown }).current = makeCtx(creds);
  invalidateBiliLoginCache();
  return creds;
}

/** Read a credential record the test just stored (fails loudly when the handler did not store one). */
function credOf(creds: TestCreds, key: string): CredRecord {
  const rec = creds.map.get(key);
  if (!rec) throw new Error(`missing credential record: ${key}`);
  return rec;
}

const handler = createApiHandler(() => ctxRefRef.current);
const server = http.createServer((req, res) => handler(req, res));
await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
const address = server.address();
const port = typeof address === 'object' && address ? address.port : 0;
const base = `http://127.0.0.1:${port}/api/vidglean`;

interface BiliAccountView {
  loggedIn: boolean;
  title: string;
  uid: string | number;
  uname: string;
  configured?: boolean;
  saved?: boolean;
  mid?: number;
  error: string;
}
interface YoutubeAccountView {
  cookiesConfigured?: boolean;
  cookiesOk?: boolean;
  title?: string;
  browser?: string;
  cookies: { configured: boolean; storage: string; bytes: number };
  proxy?: string;
  maxHeight?: number;
}
interface SettingsView {
  provider?: string;
  model?: string | null;
  youtubeProxy?: string;
  youtubeMaxHeight?: number;
  youtubeBrowser?: string;
  asrModel?: string;
  language?: string;
  keepMedia?: boolean;
  hasCookie?: boolean;
  hasYoutubeCookies?: boolean;
}
interface StatusEnvView {
  ffmpeg: { ok: boolean; version: string };
  ytDlp: { ok: boolean; version: string };
  asr: { engine: string };
  youtube: { proxy: string; maxHeight: number; genericProxy: string; genericProxyConfigured: boolean; genericMaxHeight: number; cookies: boolean };
  cookie?: boolean;
}
interface ManifestView {
  count: number;
  includes: { transcript: boolean; chat: boolean; media: boolean; cookies: boolean };
}
interface ImportErrorView {
  id: string;
  message: string;
}
interface StorageView {
  search: { size: number; saves: number; builds: number; loads: number };
  dataRoot: string;
  libraryDir: string;
  libraryCount: number;
  parts: { library: { files: number; exists: boolean } };
  totalBytes: number;
  envOverride: boolean;
  envVar: string;
  node: string;
  settingsExists: boolean;
  credentials: { available: boolean; bilibiliConfigured: boolean; youtubeConfigured: boolean; keys: string[] };
  youtubeCookiesFile: { configured: boolean };
}
interface ApiValue {
  version?: string;
  model?: string | null;
  count?: number;
  settings: SettingsView;
  account: { bilibili: BiliAccountView; youtube: YoutubeAccountView };
  env: StatusEnvView;
  credentials: { available: boolean; migration?: string; bilibiliConfigured?: boolean; youtubeConfigured?: boolean; keys?: string[] };
  credentialsAvailable?: boolean;
  probe?: { error: string; ok?: boolean };
  totals?: { videos: number; indexedVideos: number; chunks?: number; embedded?: number };
  bilibili: BiliAccountView;
  youtube: YoutubeAccountView & { maxHeight?: number; proxy?: string };
  hasCookie?: boolean;
  hasYoutubeCookies?: boolean;
  provider?: string;
  youtubeProxy?: string;
  youtubeMaxHeight?: number;
  youtubeBrowser?: string;
  asrModel?: string;
  language?: string;
  keepMedia?: boolean;
  ok?: boolean;
  proxy?: string;
  title?: string;
  duration?: number;
  ms?: number;
  message: string;
  code: string;
  browser?: string;
  mode?: string;
  id?: string;
  total?: number;
  imported?: string[];
  skipped?: string[];
  errors: ImportErrorView[];
  dir: string;
  manifest: ManifestView;
  meta: VideoMeta;
  transcript: Transcript;
  summary: SummaryFile;
  quiz: QuizItem[];
  chat: unknown[];
  key?: string;
  url: string;
  dataUrl: string;
  ascii: string;
  opened?: string;
  partRemoved?: number;
  asrLeftoversRemoved?: number;
  removed?: number;
  freed: number;
  names: string[];
  search?: StorageView['search'];
  dataRoot?: string;
  libraryDir?: string;
  libraryCount?: number;
  parts: StorageView['parts'];
  totalBytes: number;
  envOverride?: boolean;
  envVar?: string;
  node?: string;
  settingsExists?: boolean;
  youtubeCookiesFile: StorageView['youtubeCookiesFile'];
  state: string;
  userId?: string;
  uname: string;
  tags: string[];
  collections: string[];
  favorite: boolean;
}
interface ApiJson {
  ok?: boolean;
  code?: string;
  error: string;
  allowed?: string[];
  value: ApiValue;
}
interface ApiList {
  ok?: boolean;
  code?: string;
  error?: string;
  value: VideoSummary[];
}
interface JobRow {
  id: string;
  action: string;
  status: string;
  synthetic?: boolean;
  params?: unknown;
  logs?: string[];
}
interface ApiJobs {
  ok?: boolean;
  value: JobRow[];
}

async function apiGet<T = ApiJson>(path: string): Promise<{ status: number; json: T }> {
  const r = await realFetch(`${base}${path}`);
  return { status: r.status, json: (await r.json()) as T };
}
async function apiPost<T = ApiJson>(path: string, body: unknown = {}): Promise<{ status: number; json: T }> {
  const r = await realFetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as T };
}

async function cleanLibrary() {
  await rm(store.LIB_DIR, { recursive: true, force: true });
}
async function resetSettings() {
  await rm(join(HOME, 'settings.json'), { force: true });
}

/** Seed one video directory with meta.json plus optional artifact files. */
async function seedVideo(id: string, meta: Record<string, unknown> = {}, files: Record<string, unknown> = {}) {
  const dir = join(store.LIB_DIR, id);
  await mkdir(dir, { recursive: true });
  const doc = { id, title: `Video ${id}`, platform: 'bilibili', createdAt: '2026-01-01T00:00:00.000Z', ...meta };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(doc, null, 2));
  for (const [name, value] of Object.entries(files)) {
    await writeFile(join(dir, name), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  }
  return dir;
}

/** The subset of RequestInit the handlers set when calling fetch. */
interface TestFetchInit {
  method?: string;
  headers: Record<string, string>;
  body?: string;
  redirect?: string;
  signal?: AbortSignal | null;
}
type TestFetch = (input: string, init: TestFetchInit) => Promise<Response>;
/** Replace global fetch for one test body; our own HTTP helpers keep using realFetch. */
function withFetch(handlerFetch: TestFetch, fn: () => Promise<void>): Promise<void> {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
    handlerFetch(String(input), (init ?? {}) as unknown as TestFetchInit)) as typeof globalThis.fetch;
  return Promise.resolve()
    .then(() => fn())
    .finally(() => {
      globalThis.fetch = realFetch;
    });
}

interface SpawnOutcome {
  code?: number;
  stdout?: string;
  stderr?: string;
  throws?: Error;
}
interface SpawnOpts {
  detached?: boolean;
  stdio?: unknown;
  cwd?: string;
  [key: string]: unknown;
}
interface SpawnCall {
  cmd: string;
  args: string[];
  opts: SpawnOpts;
}
type SpawnPlan = SpawnOutcome | ((cmd: string, args: string[], opts: SpawnOpts) => SpawnOutcome | undefined);
interface FakeChild extends EventEmitter {
  stdout: PassThrough;
  stderr: PassThrough;
  kill(): void;
  unref(): FakeChild;
}
/** Patch child_process.spawn with an in-process child that reports canned stdout/stderr/exit. */
function withFakeSpawn<T>(plan: SpawnPlan, fn: (calls: SpawnCall[]) => Promise<T>): Promise<T> {
  const calls: SpawnCall[] = [];
  const cp = childProcess as unknown as Record<'spawn', unknown>;
  const original = cp.spawn;
  cp.spawn = (cmd: string, args: readonly string[] = [], opts: SpawnOpts = {}) => {
    calls.push({ cmd, args: [...args], opts });
    const outcome = typeof plan === 'function' ? plan(cmd, [...args], opts) : plan || {};
    if (outcome && outcome.throws) throw outcome.throws;
    const child = new EventEmitter() as FakeChild;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    child.unref = () => child;
    process.nextTick(() => {
      if (outcome && outcome.stdout) child.stdout.write(outcome.stdout);
      if (outcome && outcome.stderr) child.stderr.write(outcome.stderr);
      child.stdout.end();
      child.stderr.end();
      setImmediate(() => child.emit('close', (outcome && outcome.code) ?? 0, null));
    });
    return child;
  };
  syncBuiltinESMExports();
  return Promise.resolve()
    .then(() => fn(calls))
    .finally(() => {
      cp.spawn = original;
      syncBuiltinESMExports();
    });
}

/** Default fake yt-dlp/ffmpeg outcomes; individual tests override only the call they care about. */
function spawnPlan(overrides: { ffmpeg?: SpawnOutcome; version?: SpawnOutcome; meta?: SpawnOutcome } = {}): (cmd: string, args: string[]) => SpawnOutcome {
  const ffmpeg = overrides.ffmpeg ?? { code: 0, stdout: 'ffmpeg version 7.0-test\n' };
  const version = overrides.version ?? { code: 0, stdout: '2026.12.12\n' };
  const meta = overrides.meta ?? { code: 0, stdout: JSON.stringify({ title: 'Fake Video', duration: 42 }) };
  return (_cmd, args) => {
    if (args.includes('-version')) return ffmpeg;
    if (args.includes('--version')) return version;
    if (args.includes('-J')) return meta;
    return { code: 0, stdout: '' };
  };
}

/** Temporary override of process.platform (restored even when the body throws). */
async function withPlatform<T>(platform: string, fn: () => Promise<T>): Promise<T> {
  const desc = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  try {
    return await fn();
  } finally {
    if (desc) Object.defineProperty(process, 'platform', desc);
  }
}

interface FakeRes {
  out: { status: number; headers: Record<string, string>; body: string };
  writeHead(code: number, headers?: Record<string, string>): void;
  end(body?: unknown): void;
}
/** Minimal ServerResponse stand-in for direct handler calls that do not go over HTTP. */
function fakeRes(): FakeRes {
  const out = { status: 0, headers: {} as Record<string, string>, body: '' };
  return {
    out,
    writeHead(code, headers) {
      out.status = code;
      out.headers = headers || {};
    },
    end(body) {
      out.body = body as string;
    },
  };
}

interface JsonResponseInit {
  status?: number;
  headers?: Array<[string, string]> | Record<string, string>;
}

/** The fs.promises functions these tests temporarily replace to inject a failure. */
interface FspPatch {
  readFile(file: string, ...args: unknown[]): Promise<unknown>;
  mkdir(path: string, options?: { recursive?: boolean } | undefined): Promise<unknown>;
  readdir(path: string, ...args: unknown[]): Promise<unknown>;
}

interface RouteCtxParts {
  res: FakeRes;
  req?: unknown;
  url?: URL;
  settings?: unknown;
  ctx?: RouteContext['ctx'];
}
/** Build a RouteContext for direct handler calls from the lightweight req/res doubles. */
function routeCtx(parts: RouteCtxParts): RouteContext {
  return {
    req: (parts.req ?? {}) as unknown as RouteContext['req'],
    res: parts.res as unknown as RouteContext['res'],
    url: parts.url ?? new URL('http://127.0.0.1/api/vidglean/status'),
    settings: parts.settings as RouteContext['settings'],
    ctx: parts.ctx,
  };
}

after(async () => {
  await new Promise((resolve) => server.close(() => resolve(undefined)));
  await rm(HOME, { recursive: true, force: true });
});

/* --------------------------------- status --------------------------------- */

test('GET /status returns version, env probe, settings and unconfigured account; fresh=1 bypasses caches', async () => {
  bind();
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890' });
  await cleanLibrary();
  await withFakeSpawn(spawnPlan(), async (calls) => {
    const r = await apiGet('/status?fresh=1');
    assert.equal(r.status, 200);
    const v = r.json.value;
    assert.equal(v.version, VERSION);
    assert.equal(v.model, null);
    assert.equal(v.settings.youtubeProxy, 'http://127.0.0.1:7890');
    assert.equal(v.settings.youtubeMaxHeight, 720);
    assert.equal(v.settings.youtubeBrowser, '', 'GET /status surfaces youtubeBrowser (default empty)');
    assert.equal(v.settings.asrModel, 'small');
    assert.equal(v.account.bilibili.loggedIn, false);
    assert.equal(v.account.bilibili.title, '未登录');
    assert.equal(v.account.bilibili.uid, '');
    assert.equal(v.account.bilibili.uname, '');
    assert.equal(v.account.youtube.cookiesConfigured, false);
    assert.equal(v.account.youtube.cookiesOk, false);
    assert.equal(v.account.youtube.title, '未登录（多数公开视频可学）');
    assert.equal(v.account.youtube.browser, '');
    assert.equal(v.env.ffmpeg.ok, true);
    assert.match(v.env.ffmpeg.version, /^ffmpeg version/);
    assert.equal(v.env.ytDlp.ok, true);
    assert.equal(v.env.ytDlp.version, '2026.12.12');
    assert.equal(v.env.asr.engine, 'sherpa-onnx-whisper');
    assert.equal(v.env.youtube.proxy, 'http://127.0.0.1:7890');
    assert.equal(v.credentials.available, true);
    assert.equal(v.credentials.migration, 'clean');
    assert.equal(v.count, 0);
    assert.ok(
      calls.some((c) => c.args.includes('-version')),
      'ffmpeg -version was invoked'
    );
    assert.ok(
      calls.some((c) => c.args.includes('--version')),
      'yt-dlp --version was invoked'
    );
    const cached = await apiGet('/status');
    assert.equal(cached.status, 200);
    assert.equal(cached.json.value.count, 0);
  });
});

test('GET /status renders Bilibili login title variants, profile fallbacks and YouTube cookie state', async () => {
  const creds = fakeCreds({
    [CREDENTIAL_KEYS.bilibili]: { kind: 'grant', payload: { version: 1, cookie: 'SESSDATA=abc', uid: '7', uname: 'Cached', savedAt: '2026-01-01T00:00:00.000Z' } },
    [CREDENTIAL_KEYS.youtubeCookies]: {
      kind: 'grant',
      payload: { version: 1, content: '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tv\n', savedAt: '2026-01-01T00:00:00.000Z' },
    },
  });
  bind(creds);
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890', biliUid: '999', biliUname: 'Saved', youtubeBrowser: 'edge' });
  await cleanLibrary();
  const urls: string[] = [];
  /** @type {{ isLogin: boolean, uname?: string, mid?: number }} */
  let navReply: { isLogin: boolean; uname?: string; mid?: number } = { isLogin: true, uname: 'Alice', mid: 123 };
  const navFetch = async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify({ code: 0, data: navReply }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  await withFakeSpawn(spawnPlan(), async () => {
    // Logged in with both uname and mid.
    await withFetch(navFetch, async () => {
      const r = await apiGet('/status?fresh=1');
      const v = r.json.value;
      assert.equal(v.account.bilibili.loggedIn, true);
      assert.equal(v.account.bilibili.title, '已登录 Alice');
      assert.equal(v.account.bilibili.uid, 123);
      assert.equal(v.account.bilibili.uname, 'Alice');
      assert.equal(v.account.youtube.cookiesConfigured, true);
      assert.equal(v.account.youtube.cookiesOk, true);
      assert.equal(v.account.youtube.title, '已配置 cookies');
      assert.equal(v.account.youtube.browser, 'edge');
      assert.equal(v.settings.youtubeBrowser, 'edge');
      assert.equal(v.settings.hasCookie, true);
      assert.equal(v.settings.hasYoutubeCookies, true);
      assert.equal(v.env.cookie, true);
      assert.equal(v.env.youtube.cookies, true);
    });
    assert.equal(urls.length, 1);
    assert.match(urls[0]!, /api\.bilibili\.com\/x\/web-interface\/nav/);
    // A warm login cache serves the next /status without another nav request.
    await withFetch(
      async () => {
        throw new Error('bili login cache should prevent a second nav request');
      },
      async () => {
        const r = await apiGet('/status');
        assert.equal(r.json.value.account.bilibili.loggedIn, true);
        assert.equal(r.json.value.account.bilibili.title, '已登录 Alice');
      }
    );
    // Logged in, but the account has only a numeric mid.
    navReply = { isLogin: true, uname: '', mid: 456 };
    await withFetch(navFetch, async () => {
      const r = await apiGet('/status?fresh=1');
      assert.equal(r.json.value.account.bilibili.title, '已登录 UID 456');
      assert.equal(r.json.value.account.bilibili.uid, 456);
      assert.equal(r.json.value.account.bilibili.uname, 'Saved');
    });
    // Logged in with neither uname nor mid falls back to settings profile fields.
    navReply = { isLogin: true, uname: '', mid: 0 };
    await withFetch(navFetch, async () => {
      const r = await apiGet('/status?fresh=1');
      assert.equal(r.json.value.account.bilibili.title, '已登录');
      assert.equal(r.json.value.account.bilibili.uid, '999');
      assert.equal(r.json.value.account.bilibili.uname, 'Saved');
    });
    // A stored cookie the API reports as logged out yields the expired title and saved profile name.
    navReply = { isLogin: false };
    await withFetch(navFetch, async () => {
      const r = await apiGet('/status?fresh=1');
      assert.equal(r.json.value.account.bilibili.loggedIn, false);
      assert.equal(r.json.value.account.bilibili.title, '登录已失效');
      assert.equal(r.json.value.account.bilibili.uid, '999');
      assert.equal(r.json.value.account.bilibili.uname, 'Cached');
    });
    // No cookie at all: no login probe is made and settings still provide the saved uid/uname.
    creds.map.delete(CREDENTIAL_KEYS.bilibili);
    await withFetch(
      async () => {
        throw new Error('no fetch without a Bilibili cookie');
      },
      async () => {
        const r = await apiGet('/status?fresh=1');
        assert.equal(r.json.value.account.bilibili.loggedIn, false);
        assert.equal(r.json.value.account.bilibili.title, '未登录');
        assert.equal(r.json.value.settings.hasCookie, false);
        assert.equal(r.json.value.account.bilibili.uid, '999');
        assert.equal(r.json.value.account.bilibili.uname, 'Saved');
      }
    );
  });
});

test('GET /status tolerates environment and account probe failures', async () => {
  bind();
  await cleanLibrary();
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890' });
  const current = await loadSettings();
  let reads = 0;
  const flaky = { ...current };
  Object.defineProperty(flaky, 'youtubeMaxHeight', {
    enumerable: true,
    configurable: true,
    get() {
      reads += 1;
      if (reads <= 2) throw new Error('probe exploded');
      return 720;
    },
  });
  invalidateEnvironmentCache();
  await withFakeSpawn(spawnPlan(), async () => {
    const res = fakeRes();
    await statusRoute(routeCtx({ req: null, res, url: new URL('http://127.0.0.1/api/vidglean/status'), settings: flaky, ctx: ctxRefRef.current }));
    const body = JSON.parse(String(res.out.body));
    assert.equal(res.out.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.value.env, null);
    assert.equal(body.value.account.bilibili.loggedIn, false);
    assert.equal(body.value.account.bilibili.title, '未登录');
    assert.equal(body.value.settings.youtubeMaxHeight, 720);
    assert.equal(reads, 3, 'env probe, account probe and the response payload each read the setting');
  });
});

/* -------------------------------- settings -------------------------------- */

test('POST /settings persists writable fields, reports credential flags and rejects unknown keys', async () => {
  bind(fakeCreds({ [CREDENTIAL_KEYS.youtubeCookies]: { kind: 'grant', payload: { version: 1, content: 'cookie-content', savedAt: '2026-01-01T00:00:00.000Z' } } }));
  await resetSettings();
  const bad = await apiPost('/settings', { youtubeCookies: 'sneak' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, 'BAD_SETTING');
  const invalid = await apiPost('/settings', { youtubeMaxHeight: 999 });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.code, 'BAD_SETTING');
  assert.match(invalid.json.error, /youtubeMaxHeight/);
  const badBrowser = await apiPost('/settings', { youtubeBrowser: 'safari' });
  assert.equal(badBrowser.status, 400);
  assert.equal(badBrowser.json.code, 'BAD_SETTING');
  assert.match(badBrowser.json.error, /youtubeBrowser 不支持：safari/);
  const ok = await apiPost('/settings', {
    provider: 'prov',
    model: 'mdl',
    youtubeProxy: 'http://127.0.0.1:7890',
    youtubeMaxHeight: 1080,
    youtubeBrowser: 'firefox',
    asrModel: 'tiny',
    language: 'en',
    keepMedia: false,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.value.provider, 'prov');
  assert.equal(ok.json.value.model, 'mdl');
  assert.equal(ok.json.value.youtubeProxy, 'http://127.0.0.1:7890');
  assert.equal(ok.json.value.youtubeMaxHeight, 1080);
  assert.equal(ok.json.value.youtubeBrowser, 'firefox');
  assert.equal(ok.json.value.asrModel, 'tiny');
  assert.equal(ok.json.value.language, 'en');
  assert.equal(ok.json.value.keepMedia, false);
  assert.equal(ok.json.value.hasCookie, false);
  assert.equal(ok.json.value.hasYoutubeCookies, true);
  const saved = await loadSettings();
  assert.equal(saved.model, 'mdl');
  assert.equal(saved.youtubeMaxHeight, 1080);
  assert.equal(saved.youtubeBrowser, 'firefox');
});

test('POST /yt-test reports yt-dlp success, unavailability and metadata errors without the network', async () => {
  bind();
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890' });
  await rm(join(HOME, '.yt-test'), { recursive: true, force: true });
  try {
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.value.ok, true);
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:7890');
      assert.equal(r.json.value.title, 'Fake Video');
      assert.equal(r.json.value.duration, 42);
      assert.equal(typeof r.json.value.ms, 'number');
      const metaCall = calls.find((c) => c.args.includes('-J'));
      assert.ok(metaCall, 'yt-dlp -J was invoked');
      assert.ok(metaCall && metaCall.args.includes('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
      assert.equal(metaCall && metaCall.opts && metaCall.opts.cwd, join(HOME, '.yt-test'));
      await assert.rejects(stat(join(HOME, '.yt-test')), 'the probe temp dir is removed after success');
      assert.equal(calls.filter((c) => c.args.includes('--version')).length, 1, 'ytdlpVersion checks the binary once');
    });

    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { proxy: '  http://127.0.0.1:9999  ' });
      assert.equal(r.json.value.ok, true);
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:9999');
      const metaCall = calls.find((c) => c.args.includes('-J'));
      assert.ok(metaCall && metaCall.args.includes('--proxy'));
      assert.equal(metaCall && metaCall.args[metaCall.args.indexOf('--proxy') + 1], 'http://127.0.0.1:9999');
    });

    await withFakeSpawn(spawnPlan({ version: { code: 1, stderr: 'not installed' } }), async (calls) => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.value.ok, false);
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:7890');
      assert.match(r.json.value.message, /yt-dlp 不可用：not installed/);
      assert.equal(r.json.value.code, undefined);
      assert.equal(
        calls.some((c) => c.args.includes('-J')),
        false,
        'no metadata probe after a missing yt-dlp'
      );
    });

    await withFakeSpawn(spawnPlan({ meta: { code: 1, stderr: 'ERROR: Video unavailable' } }), async () => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.value.ok, false);
      assert.equal(r.json.value.code, 'YOUTUBE_UNAVAILABLE');
      assert.match(r.json.value.message, /这个 YouTube 视频不可用/);
    });
  } finally {
    await rm(join(HOME, '.yt-test'), { recursive: true, force: true });
  }

  // No explicit or saved proxy: resolveProxy() is consulted (HTTPS_PROXY makes it deterministic).
  await saveSettings({ youtubeProxy: '' });
  const previousHttpsProxy = process.env['HTTPS_PROXY'];
  process.env['HTTPS_PROXY'] = 'http://127.0.0.1:4567';
  try {
    await withFakeSpawn(spawnPlan(), async () => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.json.value.ok, true);
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:4567');
    });
  } finally {
    if (previousHttpsProxy === undefined) delete process.env['HTTPS_PROXY'];
    else process.env['HTTPS_PROXY'] = previousHttpsProxy;
  }
});

test('POST /yt-test picks genericProxy for platform:generic and youtubeProxy otherwise; body.proxy wins', async () => {
  bind();
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890', genericProxy: 'http://127.0.0.1:7897' });
  const lastProxy = (calls: SpawnCall[]) => {
    const metaCall = calls.find((c) => c.args.includes('-J'));
    assert.ok(metaCall, 'yt-dlp -J was invoked');
    return metaCall.args[metaCall.args.indexOf('--proxy') + 1];
  };
  try {
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { platform: 'generic' });
      assert.equal(r.json.value.ok, true);
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:7897', 'generic probe prefers genericProxy');
      assert.equal(lastProxy(calls), 'http://127.0.0.1:7897');
    });
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:7890', 'plain YouTube probe never uses genericProxy');
      assert.equal(lastProxy(calls), 'http://127.0.0.1:7890');
    });
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { platform: 'generic', proxy: 'http://127.0.0.1:9999' });
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:9999', 'explicit body.proxy wins even for generic');
      assert.equal(lastProxy(calls), 'http://127.0.0.1:9999');
    });
    // genericProxy blank → generic probe falls back to youtubeProxy.
    await saveSettings({ genericProxy: '' });
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { platform: 'generic' });
      assert.equal(r.json.value.proxy, 'http://127.0.0.1:7890');
      assert.equal(lastProxy(calls), 'http://127.0.0.1:7890');
    });
    // genericProxy set but no youtubeProxy and no env proxy → auto-detection is consulted for generic.
    await saveSettings({ youtubeProxy: '', genericProxy: 'http://127.0.0.1:7897' });
    const prevHttps = process.env['HTTPS_PROXY'];
    const prevAll = process.env['ALL_PROXY'];
    delete process.env['HTTPS_PROXY'];
    delete process.env['https_proxy'];
    delete process.env['ALL_PROXY'];
    delete process.env['all_proxy'];
    try {
      await withFakeSpawn(spawnPlan(), async () => {
        const r = await apiPost('/yt-test', { platform: 'generic' });
        assert.equal(r.json.value.proxy, 'http://127.0.0.1:7897', 'genericProxy still wins without a youtube proxy');
      });
    } finally {
      if (prevHttps === undefined) delete process.env['HTTPS_PROXY'];
      else process.env['HTTPS_PROXY'] = prevHttps;
      if (prevAll === undefined) delete process.env['ALL_PROXY'];
      else process.env['ALL_PROXY'] = prevAll;
    }
    // With neither configured, HTTPS_PROXY is used by auto-detection for both.
    await saveSettings({ youtubeProxy: '', genericProxy: '' });
    const prevProxy = process.env['HTTPS_PROXY'];
    process.env['HTTPS_PROXY'] = 'http://127.0.0.1:4567';
    try {
      await withFakeSpawn(spawnPlan(), async () => {
        const ytR = await apiPost('/yt-test', {});
        assert.equal(ytR.json.value.proxy, 'http://127.0.0.1:4567');
        const gR = await apiPost('/yt-test', { platform: 'generic' });
        assert.equal(gR.json.value.proxy, 'http://127.0.0.1:4567', 'auto-detected proxy is the generic fallback');
      });
    } finally {
      if (prevProxy === undefined) delete process.env['HTTPS_PROXY'];
      else process.env['HTTPS_PROXY'] = prevProxy;
    }
  } finally {
    await rm(join(HOME, '.yt-test'), { recursive: true, force: true });
    await resetSettings();
  }
});

test('POST /yt-test passes browser to yt-dlp, prefers explicit body.browser, reports mode and rejects invalid values', async () => {
  const cookieText = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tsecret-row\n';
  const cookieCreds = {
    [CREDENTIAL_KEYS.youtubeCookies]: { kind: 'grant', payload: { version: 1, content: cookieText, savedAt: '2026-01-01T00:00:00.000Z' } },
  };
  bind();
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890', youtubeBrowser: 'edge' });
  const metaArgs = (calls: SpawnCall[]) => {
    const metaCall = calls.find((c) => c.args.includes('-J'));
    assert.ok(metaCall, 'yt-dlp -J was invoked');
    return metaCall.args;
  };
  try {
    // Saved browser is used when the body has no browser (no cookies file -> browser mode).
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.value.ok, true);
      assert.equal(r.json.value.browser, 'edge');
      assert.equal(r.json.value.mode, 'browser');
      const args = metaArgs(calls);
      assert.equal(args[args.indexOf('--cookies-from-browser') + 1], 'edge');
      assert.equal(args.includes('--cookies'), false);
    });
    // Explicit body.browser overrides the saved one; an empty string explicitly disables browser cookies.
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { browser: 'chrome' });
      assert.equal(r.json.value.browser, 'chrome');
      assert.equal(r.json.value.mode, 'browser');
      const args = metaArgs(calls);
      assert.equal(args[args.indexOf('--cookies-from-browser') + 1], 'chrome');
    });
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { browser: '' });
      assert.equal(r.json.value.browser, '');
      assert.equal(r.json.value.mode, 'none');
      const args = metaArgs(calls);
      assert.equal(args.includes('--cookies-from-browser'), false);
    });
    // Invalid browser is a 400 BAD_SETTING and never reaches yt-dlp.
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', { browser: 'safari' });
      assert.equal(r.status, 400);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.code, 'BAD_SETTING');
      assert.match(r.json.error, /youtubeBrowser 不支持：safari/);
      assert.equal(
        calls.some((c) => c.args.includes('-J')),
        false
      );
    });
    // A stored cookies file wins over browser inside netArgs, while the browser still reaches getMeta.
    bind(fakeCreds(cookieCreds));
    await withFakeSpawn(spawnPlan(), async (calls) => {
      const r = await apiPost('/yt-test', {});
      assert.equal(r.json.value.ok, true);
      assert.equal(r.json.value.browser, 'edge');
      assert.equal(r.json.value.mode, 'cookies');
      const args = metaArgs(calls);
      assert.equal(args[args.indexOf('--cookies') + 1]!.includes('yt-cookies'), true);
      assert.equal(args.includes('--cookies-from-browser'), false);
    });
    // Metadata failure keeps the browser/mode hints and maps browser cookie read failures to a friendly code.
    bind();
    await withFakeSpawn(spawnPlan({ meta: { code: 1, stderr: 'ERROR: Could not copy Chrome cookie database.' } }), async () => {
      const r = await apiPost('/yt-test', { browser: 'chrome' });
      assert.equal(r.status, 200);
      assert.equal(r.json.value.ok, false);
      assert.equal(r.json.value.code, 'YOUTUBE_COOKIE_DB_LOCKED');
      assert.equal(r.json.value.browser, 'chrome');
      assert.equal(r.json.value.mode, 'browser');
      assert.match(r.json.value.message, /退出/);
    });
  } finally {
    await rm(join(HOME, '.yt-test'), { recursive: true, force: true });
    await resetSettings();
    bind();
  }
});

test('GET /status env.youtube exposes genericProxy/genericMaxHeight with fallback', async () => {
  bind();
  await resetSettings();
  await cleanLibrary();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890', youtubeMaxHeight: 1080, genericProxy: 'http://127.0.0.1:7897', genericMaxHeight: 480 });
  await withFakeSpawn(spawnPlan(), async () => {
    const r = await apiGet('/status?fresh=1');
    const yt = r.json.value.env.youtube;
    assert.equal(yt.proxy, 'http://127.0.0.1:7890');
    assert.equal(yt.maxHeight, 1080);
    assert.equal(yt.genericProxy, 'http://127.0.0.1:7897', 'genericProxy is surfaced for the generic settings UI');
    assert.equal(yt.genericProxyConfigured, true);
    assert.equal(yt.genericMaxHeight, 480);
  });
  // Empty genericProxy falls back to the resolved YouTube proxy; maxHeight defaults to 720.
  await saveSettings({ genericProxy: '', genericMaxHeight: 720 });
  await withFakeSpawn(spawnPlan(), async () => {
    const r = await apiGet('/status?fresh=1');
    const yt = r.json.value.env.youtube;
    assert.equal(yt.genericProxy, 'http://127.0.0.1:7890', 'genericProxy falls back to youtubeProxy/auto');
    assert.equal(yt.genericProxyConfigured, false);
    assert.equal(yt.genericMaxHeight, 720, 'genericMaxHeight defaults to 720, not youtubeMaxHeight');
  });
  await resetSettings();
});
/* ----------------------------- status: library ----------------------------- */

test('GET /library returns summaries and GET /search filters, defaults and clamps the limit', async () => {
  bind();
  await cleanLibrary();
  await seedVideo('lib-a', { title: 'Alpha video', platform: 'bilibili', tags: ['alpha'], updatedAt: '2026-01-01T00:00:00.000Z' });
  await seedVideo('lib-b', { title: 'Beta video', platform: 'youtube', tags: ['alpha'], collections: ['colA'], updatedAt: '2026-01-02T00:00:00.000Z' });
  await seedVideo('lib-c', { title: 'Gamma video', platform: 'bilibili', tags: ['beta'], updatedAt: '2026-01-03T00:00:00.000Z' });
  const lib = await apiGet<ApiList>('/library');
  assert.equal(lib.status, 200);
  assert.deepEqual(
    lib.json.value.map((v) => v.id),
    ['lib-c', 'lib-b', 'lib-a']
  );
  const alpha = await apiGet<ApiList>('/search?q=Alpha');
  assert.equal(alpha.status, 200);
  assert.deepEqual(
    alpha.json.value.map((v) => v.id),
    ['lib-a', 'lib-b']
  ); // title of lib-a plus the alpha tag on lib-b
  const alphaBili = await apiGet<ApiList>('/search?q=Alpha&platform=bilibili');
  assert.deepEqual(
    alphaBili.json.value.map((v) => v.id),
    ['lib-a']
  );
  const filtered = await apiGet<ApiList>('/search?q=video&platform=youtube&tag=alpha&collection=colA&limit=1');
  assert.deepEqual(
    filtered.json.value.map((v) => v.id),
    ['lib-b']
  );
  for (const limit of ['0', '-1', 'abc', '']) {
    const all = await apiGet<ApiList>(`/search?q=video&limit=${limit}`);
    assert.equal(all.json.value.length, 3, `limit=${limit} falls back to the default`);
  }
  const two = await apiGet<ApiList>('/search?q=video&limit=2');
  assert.equal(two.json.value.length, 2);
  const huge = await apiGet<ApiList>('/search?q=video&limit=1000');
  assert.equal(huge.json.value.length, 3);
  const tagged = await apiGet<ApiList>('/search?tag=beta');
  assert.deepEqual(
    tagged.json.value.map((v) => v.id),
    ['lib-c']
  );
  const none = await apiGet<ApiList>('/search?q=zzzzno-match');
  assert.deepEqual(none.json.value, []);
  const everything = await apiGet<ApiList>('/search');
  assert.equal(everything.json.value.length, 3);
});

/* ------------------------------ library routes ------------------------------ */

test('POST /video-tags normalizes tags/collections/favorite and 404s unknown ids', async () => {
  bind();
  await cleanLibrary();
  await seedVideo('tag-1', { title: 'Tag me' });
  const nf = await apiPost('/video-tags', { id: 'tag-missing', tags: ['x'] });
  assert.equal(nf.status, 404);
  assert.equal(nf.json.ok, false);
  const r = await apiPost('/video-tags', { id: 'tag-1', tags: [' #alpha ', 'alpha', 'beta'], collections: '组一, 组二', favorite: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.value, { id: 'tag-1', tags: ['alpha', 'beta'], collections: ['组一', '组二'], favorite: true });
  const meta = JSON.parse(await readFile(join(store.LIB_DIR, 'tag-1', 'meta.json'), 'utf8'));
  assert.deepEqual(meta.tags, ['alpha', 'beta']);
  assert.deepEqual(meta.collections, ['组一', '组二']);
  assert.equal(meta.favorite, true);
  assert.ok(meta.updatedAt);
  // A partial patch leaves the other fields untouched and accepts a scalar tag list.
  const partial = await apiPost('/video-tags', { id: 'tag-1', favorite: false });
  assert.equal(partial.json.value.favorite, false);
  assert.deepEqual(partial.json.value.tags, ['alpha', 'beta']);
  const scalar = await apiPost('/video-tags', { id: 'tag-1', tags: '单标签' });
  assert.deepEqual(scalar.json.value.tags, ['单标签']);
  assert.deepEqual(scalar.json.value.collections, ['组一', '组二']);
});

test('POST /video-review validates state, records reviews and 404s when meta disappears mid-request', async () => {
  bind();
  await cleanLibrary();
  await seedVideo('rev-1', { title: 'Review me' });
  const bad = await apiPost('/video-review', { id: 'rev-1', state: 'nope' });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.json.allowed, ['new', 'learning', 'reviewed', 'mastered']);
  assert.equal((await apiPost('/video-review', { id: 'rev-1' })).status, 400);
  assert.equal((await apiPost('/video-review', { id: 'ghost', state: 'learning' })).status, 404);
  const ok = await apiPost('/video-review', { id: 'rev-1', state: 'reviewed' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.value.id, 'rev-1');
  assert.equal(ok.json.value.state, 'reviewed');
  assert.equal(ok.json.value.count, 1);
  const ok2 = await apiPost('/video-review', { id: 'rev-1', state: 'mastered' });
  assert.equal(ok2.json.value.count, 2);
  assert.equal(ok2.json.value.state, 'mastered');
  // Simulate the metadata vanishing between the existence read and the serialized write.
  const metaFile = join(store.LIB_DIR, 'rev-1', 'meta.json');
  const fsPatch = fsp as unknown as FspPatch;
  const realReadFile = fsPatch.readFile;
  let reads = 0;
  fsPatch.readFile = async (file: string, ...args: unknown[]) => {
    if (typeof file === 'string' && file === metaFile && ++reads === 2) await rm(metaFile, { force: true });
    return realReadFile.call(fsp, file as string, ...(args as []));
  };
  try {
    const race = await apiPost('/video-review', { id: 'rev-1', state: 'learning' });
    assert.equal(race.status, 404);
    assert.equal(race.json.ok, false);
    assert.equal(reads, 2);
  } finally {
    fsPatch.readFile = realReadFile;
  }
});

test('POST /knowledge-pack-import validates dir and imports, skips or overwrites a pack', async () => {
  bind();
  await cleanLibrary();
  const missing = await apiPost('/knowledge-pack-import', {});
  assert.equal(missing.status, 400);
  assert.equal(missing.json.error, 'missing dir');
  const packDir = join(HOME, 'pack-in');
  await mkdir(join(packDir, 'videos', 'pack-a'), { recursive: true });
  await writeFile(join(packDir, 'manifest.json'), JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: [{ id: 'pack-a', title: 'Pack A' }] }));
  await writeFile(join(packDir, 'videos', 'pack-a', 'meta.json'), JSON.stringify({ id: 'pack-a', title: 'Pack A', tags: ['imported'] }));
  await writeFile(join(packDir, 'videos', 'pack-a', 'summary.md'), '# Pack A\n\n正文\n');
  const first = await apiPost('/knowledge-pack-import', { dir: packDir });
  assert.equal(first.status, 200);
  assert.equal(first.json.ok, true);
  assert.equal(first.json.value.total, 1);
  assert.deepEqual(first.json.value.imported, ['pack-a']);
  assert.deepEqual(first.json.value.errors, []);
  const again = await apiPost('/knowledge-pack-import', { dir: packDir });
  assert.equal(again.status, 200);
  assert.deepEqual(again.json.value.skipped, ['pack-a']);
  const overwrite = await apiPost('/knowledge-pack-import', { dir: packDir, overwrite: true });
  assert.deepEqual(overwrite.json.value.imported, ['pack-a']);
  const bad = await apiPost('/knowledge-pack-import', { dir: join(HOME, 'no-such-pack-dir') });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.ok, false);
  assert.match(bad.json.error, /manifest\.json/);
});

test('POST /knowledge-pack-import refuses a video with a running job via findRunningJobFor (reported in errors)', async () => {
  bind();
  await cleanLibrary();
  const packDir = join(HOME, 'pack-busy');
  await mkdir(join(packDir, 'videos', 'busy-http'), { recursive: true });
  await writeFile(join(packDir, 'manifest.json'), JSON.stringify({ schema: 'dsh-vidglean/knowledge-pack@1', items: [{ id: 'busy-http', title: 'Busy' }] }));
  await writeFile(join(packDir, 'videos', 'busy-http', 'meta.json'), JSON.stringify({ id: 'busy-http', title: 'Busy' }));
  const fake = {
    id: 'job-busy-import',
    action: 'summary',
    params: { id: 'busy-http' },
    status: 'running',
    logs: [],
    result: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    progress: null,
    controller: new AbortController(),
  };
  jobs.set(fake.id, fake as unknown as RuntimeJob);
  try {
    const blocked = await apiPost('/knowledge-pack-import', { dir: packDir });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.json.ok, true);
    assert.deepEqual(blocked.json.value.imported, []);
    assert.deepEqual(blocked.json.value.skipped, []);
    assert.equal(blocked.json.value.errors.length, 1);
    assert.equal(blocked.json.value.errors[0]!.id, 'busy-http');
    assert.match(blocked.json.value.errors[0]!.message, /任务正在运行/);
    assert.equal(existsSync(join(store.LIB_DIR, 'busy-http')), false, 'busy import left no video dir');
    // Once the job settles, the same import succeeds.
    fake.status = 'done';
    const ok = await apiPost('/knowledge-pack-import', { dir: packDir });
    assert.deepEqual(ok.json.value.imported, ['busy-http']);
    assert.equal((await store.getVideo('busy-http'))!.meta.status, 'new');
  } finally {
    jobs.delete(fake.id);
  }
});
test('POST /knowledge-pack builds selected packs and returns 500 when the export fails', async () => {
  bind();
  await cleanLibrary();
  await seedVideo(
    'kp-1',
    { title: 'Pack One' },
    {
      'transcript.json': { segments: [{ start: 0, end: 1, text: 'hello' }] },
      'summary.json': { text: 'summary text' },
      'notes.json': { title: 'Notes', chapters: [] },
      'cards.json': [{ q: 'Q', a: 'A' }],
      'quiz.json': [{ q: 'Q2', options: ['A', 'B'], answer: 'A', explain: 'E' }],
      'chat.json': [{ role: 'user', text: 'hi' }],
    }
  );
  const r = await apiPost('/knowledge-pack', { ids: ['kp-1'], includeTranscript: true, includeChat: true });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  const dir = r.json.value.dir;
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.count, 1);
  assert.equal(manifest.includes.transcript, true);
  assert.equal(manifest.includes.chat, true);
  const item = manifest.items[0];
  assert.ok(item);
  assert.ok(item && item.files.includes('transcript.json'));
  assert.ok(item && item.files.includes('chat.json'));
  assert.ok(item && item.files.includes('notes.md'));
  const all = await apiPost('/knowledge-pack', { ids: [] });
  assert.equal(all.status, 200);
  assert.equal(all.json.value.manifest.count, 1);
  assert.deepEqual(all.json.value.manifest.includes, { transcript: false, chat: false, media: false, cookies: false });
  const fsPatch = fsp as unknown as FspPatch;
  const realMkdir = fsPatch.mkdir;
  fsPatch.mkdir = async (dirPath: string, opts?: { recursive?: boolean }) => {
    if (String(dirPath).includes('knowledge-pack-')) throw new Error('disk full');
    return realMkdir.call(fsp, dirPath, opts);
  };
  try {
    const failed = await apiPost('/knowledge-pack', {});
    assert.equal(failed.status, 500);
    assert.equal(failed.json.ok, false);
    assert.match(failed.json.error, /disk full/);
  } finally {
    fsPatch.mkdir = realMkdir;
  }
});

test('GET /video returns full detail and 404 for unknown ids', async () => {
  bind();
  await cleanLibrary();
  await seedVideo(
    'detail-1',
    { title: 'Detail' },
    {
      'transcript.json': { segments: [{ start: 0, end: 1, text: 'hello' }] },
      'summary.json': { text: 's' },
      'notes.json': { title: 'n', chapters: [] },
      'cards.json': [{ q: 'q', a: 'a' }],
      'quiz.json': [{ q: 'q2', options: ['A'], answer: 'A', explain: 'e' }],
      'chat.json': [{ role: 'user', text: 'hi' }],
    }
  );
  const ok = await apiGet('/video?id=detail-1');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.value.meta.id, 'detail-1');
  assert.equal(ok.json.value.transcript.segments.length, 1);
  assert.equal(ok.json.value.summary.text, 's');
  assert.equal(ok.json.value.quiz.length, 1);
  assert.equal(ok.json.value.chat.length, 1);
  const missing = await apiGet('/video?id=missing-1');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.ok, false);
  // Missing/blank ids are rejected with 400 before they can reach safeId().
  const noId = await apiGet('/video');
  assert.equal(noId.status, 400);
  assert.equal(noId.json.error, 'missing id');
  const blankId = await apiGet('/video?id=');
  assert.equal(blankId.status, 400);
});

test('GET /cover serves local webp first, fetches remote only for bilibili and maps failures to 404/502', async () => {
  bind();
  await cleanLibrary();
  await seedVideo('cover-local', { platform: 'youtube', title: 'Local', cover: 'https://img.example.test/original.jpg' });
  const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x01, 0x02]);
  await writeFile(join(store.LIB_DIR, 'cover-local', 'cover.webp'), webp);
  // A non-bilibili video with only a remote cover: must NOT be fetched (SSRF hardening).
  await seedVideo('cover-remote', { platform: 'youtube', title: 'Remote', cover: 'https://img.example.test/c.png' });
  await seedVideo('cover-generic', { platform: 'generic', title: 'Generic', cover: 'http://127.0.0.1:9/secret' });
  await seedVideo('cover-bili', { platform: 'bilibili', title: 'Bili', cover: 'https://i0.hdslb.com/b.jpg' });
  await seedVideo('cover-none', { platform: 'bilibili', title: 'No cover', cover: '' });
  await seedVideo('cover-ftp', { platform: 'bilibili', title: 'Bad scheme', cover: 'ftp://i0.hdslb.com/b.jpg' });
  await seedVideo('cover-bili-evil', { platform: 'bilibili', title: 'Evil bili host', cover: 'http://127.0.0.1:9/internal' });
  await seedVideo('cover-bili-lookalike', { platform: 'bilibili', title: 'Lookalike', cover: 'https://evil-hdslb.com/x.jpg' });
  const missing = await apiGet('/cover?id=missing');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.ok, false);
  const noCover = await apiGet('/cover?id=cover-none');
  assert.equal(noCover.status, 404);
  const local = await realFetch(`${base}/cover?id=cover-local`);
  assert.equal(local.status, 200);
  assert.equal(local.headers.get('content-type'), 'image/webp');
  assert.equal(local.headers.get('cache-control'), 'public, max-age=3600');
  assert.deepEqual(Buffer.from(await local.arrayBuffer()), webp);
  // bilibili metadata still proxies its remote cover with the expected headers.
  interface SeenCover {
    url: string;
    headers: Record<string, string>;
    redirect: string | undefined;
    signal: AbortSignal | null | undefined;
  }
  const seen: { value: SeenCover | null } = { value: null };
  await withFetch(
    async (url, init) => {
      seen.value = { url, headers: init.headers, redirect: init.redirect, signal: init.signal };
      return new Response(new Uint8Array([9, 8, 7]), { status: 200, headers: { 'content-type': 'image/png' } });
    },
    async () => {
      const bili = await realFetch(`${base}/cover?id=cover-bili`);
      assert.equal(bili.status, 200);
      assert.equal(bili.headers.get('content-type'), 'image/png');
      assert.equal(bili.headers.get('cache-control'), 'public, max-age=3600');
      assert.deepEqual(Buffer.from(await bili.arrayBuffer()), Buffer.from([9, 8, 7]));
    }
  );
  assert.ok(seen.value);
  assert.equal(seen.value.url, 'https://i0.hdslb.com/b.jpg');
  assert.equal(seen.value.headers['user-agent'], 'Mozilla/5.0');
  assert.equal(seen.value.headers['referer'], 'https://www.bilibili.com/');
  assert.equal(seen.value.redirect, 'error', 'redirects are not followed (could target an internal host)');
  assert.ok(seen.value.signal instanceof AbortSignal, 'the remote fetch carries an abort signal for the timeout');
  // 404/502 mapping: upstream error, and a non-bilibili remote URL is never fetched.
  await withFetch(
    async () => new Response('gone', { status: 404 }),
    async () => {
      const broken = await realFetch(`${base}/cover?id=cover-bili`);
      assert.equal(broken.status, 502);
      const body = await broken.json();
      assert.equal(body.ok, false);
    }
  );
  let fetchedNonBili = false;
  await withFetch(
    async () => {
      fetchedNonBili = true;
      return new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'image/png' } });
    },
    async () => {
      for (const id of ['cover-remote', 'cover-generic']) {
        const r = await realFetch(`${base}/cover?id=${id}`);
        assert.equal(r.status, 404, `${id}: remote cover for a non-bilibili platform must not be fetched`);
        assert.deepEqual(await r.json(), { ok: false });
      }
      const badScheme = await realFetch(`${base}/cover?id=cover-ftp`);
      assert.equal(badScheme.status, 404, 'non-http(s) cover is not fetched');
      for (const id of ['cover-bili-evil', 'cover-bili-lookalike']) {
        const r = await realFetch(`${base}/cover?id=${id}`);
        assert.equal(r.status, 404, `${id}: a bilibili platform claim with a non-CDN host must not be fetched`);
      }
    }
  );
  assert.equal(fetchedNonBili, false, 'no server-side fetch for non-bilibili remote covers');
  // A bilibili video with a local cover.webp prefers the local file (no fetch).
  await seedVideo('cover-bili-local', { platform: 'bilibili', title: 'BiliLocal', cover: 'https://i0.hdslb.com/x.jpg' });
  await writeFile(join(store.LIB_DIR, 'cover-bili-local', 'cover.webp'), webp);
  await withFetch(
    async () => {
      throw new Error('local cover must be served without a remote fetch');
    },
    async () => {
      const r = await realFetch(`${base}/cover?id=cover-bili-local`);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'image/webp');
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), webp);
    }
  );
  // A remote-only non-bilibili cover that carries no meta.cover at all is a 404 even with a cover.webp-less id.
  await seedVideo('cover-generic-nocover', { platform: 'generic', title: 'NoCoverGeneric' });
  assert.equal((await apiGet('/cover?id=cover-generic-nocover')).status, 404);
});

test('GET /cover remote fetch enforces timeout, size cap and image/* content-type', async () => {
  const { fetchRemoteCover, COVER_MAX_BYTES, COVER_FETCH_TIMEOUT_MS } = await import('../../src/host/http/routes/library.ts');
  assert.equal(COVER_MAX_BYTES, 5 * 1024 * 1024);
  assert.equal(COVER_FETCH_TIMEOUT_MS, 8000);
  // Content-Length over the cap is rejected before reading the body.
  await withFetch(
    async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(COVER_MAX_BYTES + 1) } }),
    async () => {
      await assert.rejects(fetchRemoteCover('https://i0.hdslb.com/big.jpg'), /过大/);
    }
  );
  // Streaming body over the cap without a Content-Length is cut off mid-stream.
  let cancelled = false;
  await withFetch(
    async () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(COVER_MAX_BYTES));
          controller.enqueue(new Uint8Array(1));
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'image/png' } });
    },
    async () => {
      await assert.rejects(fetchRemoteCover('https://i0.hdslb.com/stream.jpg'), /过大/);
    }
  );
  assert.equal(cancelled, true, 'the oversized stream is cancelled');
  // Non-image content-type is rejected (an HTML error page must not be reflected as an image).
  await withFetch(
    async () => new Response('<html>nope</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
    async () => {
      await assert.rejects(fetchRemoteCover('https://i0.hdslb.com/not-image.jpg'), /image/);
    }
  );
  // A stalling upstream is aborted by the timeout (short test override of the 8s default).
  await withFetch(
    async (_url, init) => {
      return new Promise((_resolve, reject) => {
        const t = setTimeout(() => reject(new Error('should have timed out first')), 1500);
        init.signal!.addEventListener('abort', () => {
          clearTimeout(t);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      });
    },
    async () => {
      await assert.rejects(fetchRemoteCover('https://i0.hdslb.com/slow.jpg', { timeoutMs: 30 }), /超时/);
    }
  );
  // Redirects are disabled.
  await withFetch(
    async (_url, init) => {
      assert.equal(init.redirect, 'error');
      throw Object.assign(new Error('redirect blocked'), { name: 'TypeError' });
    },
    async () => {
      await assert.rejects(fetchRemoteCover('https://i0.hdslb.com/redir.jpg'), /redirect blocked/);
    }
  );
  // HTTP error status maps to a rejection (502 at the route).
  await withFetch(
    async () => new Response('nope', { status: 403 }),
    async () => {
      await assert.rejects(fetchRemoteCover('https://i0.hdslb.com/forbidden.jpg'), /HTTP 403/);
    }
  );
});

/** POST a raw (non-JSON) request body; readBody() normalizes malformed JSON to {} and primitives to {} too. */
async function apiPostRaw(path: string, raw: string) {
  const r = await realFetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw });
  return { status: r.status, json: await r.json() };
}

test('POST /video-tags and /video-review treat malformed bodies as empty payloads (the bad-body guard is unreachable via HTTP)', async () => {
  bind();
  await cleanLibrary();
  // readBody() normalizes empty, non-JSON, null and primitive bodies to {}; arrays also pass its
  // typeof === 'object' check. Routes now reject a missing id explicitly with 400.
  for (const raw of ['', 'not json', 'null', '42', '[]', '["x"]']) {
    const review = await apiPostRaw('/video-review', raw);
    assert.equal(review.status, 400, `raw=${raw}`);
    assert.equal(review.json.error, 'missing id');
    const tags = await apiPostRaw('/video-tags', raw);
    assert.equal(tags.status, 400, `raw=${raw}`);
    assert.equal(tags.json.error, 'missing id');
  }
  // A valid id but an invalid state is still 400 bad state.
  const badState = await apiPost('/video-review', { id: 'x1', state: 'nope' });
  assert.equal(badState.status, 400);
  assert.equal(badState.json.error, 'bad state');
});

/** Direct handler call with a JSON body stream, for branch coverage that does not need the router. */
async function invokeWithBody(fn: (args: RouteContext) => Promise<void>, path: string, body: unknown, settings: Awaited<ReturnType<typeof loadSettings>>) {
  const res = fakeRes();
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = (async function* () {
    if (raw) yield Buffer.from(raw);
  })();
  await fn(routeCtx({ req, res, url: new URL(`http://127.0.0.1/api/vidglean${path}`), settings, ctx: ctxRefRef.current }));
  return { status: res.out.status, body: res.out.body ? JSON.parse(String(res.out.body)) : null };
}

test('account handlers: youtube-cookies validation/clear and bili-sessdata/logout early-return branches', async () => {
  const creds = bind();
  await resetSettings();
  const settings = await loadSettings();
  // YouTube cookies: too short, wrong header, valid rows, then clear.
  const tooShort = await invokeWithBody(youtubeCookiesRoute, '/youtube-cookies', { content: 'short' }, settings);
  assert.equal(tooShort.status, 400);
  assert.match(tooShort.body.error, /太短/);
  const wrongFile = await invokeWithBody(youtubeCookiesRoute, '/youtube-cookies', { content: 'not a cookie file at all' }, settings);
  assert.equal(wrongFile.status, 400);
  assert.match(wrongFile.body.error, /Netscape/);
  const cookieText = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tsecret-row\n';
  const saved = await invokeWithBody(youtubeCookiesRoute, '/youtube-cookies', { content: cookieText }, settings);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.value.configured, true);
  assert.equal(saved.body.value.bytes, Buffer.byteLength(cookieText, 'utf8'));
  assert.equal(credOf(creds, CREDENTIAL_KEYS.youtubeCookies).payload.content, cookieText);
  const cleared = await invokeWithBody(youtubeCookiesRoute, '/youtube-cookies', { clear: true }, settings);
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.value.configured, false);
  assert.equal(cleared.body.value.deleted, true);
  assert.equal(creds.map.has(CREDENTIAL_KEYS.youtubeCookies), false);

  // Bilibili SESSDATA: empty, cookie-jar paste and non-SESSDATA values are rejected without persisting.
  const empty = await invokeWithBody(biliSessdataRoute, '/bili-sessdata', { cookie: '' }, settings);
  assert.equal(empty.status, 400);
  assert.match(empty.body.error, /不能为空/);
  const jar = await invokeWithBody(biliSessdataRoute, '/bili-sessdata', { cookie: 'SESSDATA=x; bili_jct=y' }, settings);
  assert.equal(jar.status, 400);
  assert.match(jar.body.error, /只粘贴 SESSDATA/);
  assert.equal(creds.map.has(CREDENTIAL_KEYS.bilibili), false);
  // Note: the `看起来不是 SESSDATA` guard (account.js:61-64) is dead code: any token that reaches
  // it has SESSDATA= prepended and therefore always matches its own regex. A bare 'not-sessdata'
  // token is accepted as SESSDATA=not-sessdata; the 400 in api.test.ts comes from Bilibili's
  // isLogin=false answer, not from this route guard.

  // Logout clears the Bilibili credential and the saved profile fields.
  creds.map.set(CREDENTIAL_KEYS.bilibili, { kind: 'grant', payload: { version: 1, cookie: 'SESSDATA=old', uid: '9', uname: 'Old' } });
  await saveSettings({ biliUid: '9', biliUname: 'Old' });
  const logout = await invokeWithBody(biliLogoutRoute, '/bili-logout', {}, settings);
  assert.equal(logout.status, 200);
  assert.deepEqual(logout.body, { ok: true, value: { hasCookie: false } });
  assert.equal(creds.map.has(CREDENTIAL_KEYS.bilibili), false);
  const reloaded = await loadSettings();
  assert.equal(reloaded.biliUid, '');
  assert.equal(reloaded.biliUname, '');
});

/* ------------------------------ account routes ------------------------------ */

function jsonResponse(value: unknown, init: JsonResponseInit = {}) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (Array.isArray(init.headers)) {
    for (const [name, val] of init.headers) headers.append(name, val);
  } else if (init.headers) {
    for (const [name, val] of Object.entries(init.headers)) headers.set(name, String(val));
  }
  return new Response(JSON.stringify(value), { status: init.status ?? 200, headers });
}

test('GET /account reports Bilibili cookie state, login cache fallback and YouTube cookie bytes', async () => {
  const creds = fakeCreds({
    [CREDENTIAL_KEYS.bilibili]: { kind: 'grant', payload: { version: 1, cookie: 'SESSDATA=acct', uid: '5', uname: 'SavedName', savedAt: '2026-01-01T00:00:00.000Z' } },
    [CREDENTIAL_KEYS.youtubeCookies]: { kind: 'grant', payload: { version: 1, content: '12345', savedAt: '2026-01-01T00:00:00.000Z' } },
  });
  bind(creds);
  await resetSettings();
  await saveSettings({ youtubeProxy: 'http://127.0.0.1:7890', youtubeBrowser: 'firefox' });
  await withFetch(
    async (url) => {
      if (url.includes('/x/web-interface/nav')) return jsonResponse({ code: 0, data: { isLogin: true, uname: 'LiveName', mid: 77 } });
      throw new Error(`unexpected fetch: ${url}`);
    },
    async () => {
      const r = await apiGet('/account');
      assert.equal(r.status, 200);
      const v = r.json.value;
      assert.equal(v.bilibili.loggedIn, true);
      assert.equal(v.bilibili.configured, true);
      assert.equal(v.bilibili.uname, 'LiveName');
      assert.equal(v.bilibili.mid, 77);
      assert.equal(v.youtube.cookies.configured, true);
      assert.equal(v.youtube.cookies.storage, 'dsh-credentials');
      assert.equal(v.youtube.cookies.bytes, 5);
      assert.equal(v.youtube.proxy, 'http://127.0.0.1:7890');
      assert.equal(v.youtube.maxHeight, 720);
      assert.equal(v.youtube.browser, 'firefox');
      assert.equal(v.credentialsAvailable, true);
      assert.equal(JSON.stringify(v).includes('SESSDATA='), false, 'cookie value never leaves the host');
      // The warm login cache answers again without touching the network.
      invalidateBiliLoginCache();
      const cached = await apiGet('/account');
      assert.equal(cached.json.value.bilibili.loggedIn, true);
    }
  );
  // Logged out with saved profile fields, and a failing probe that keeps the cookie configured.
  invalidateBiliLoginCache();
  await withFetch(
    async () => jsonResponse({ code: 0, data: { isLogin: false } }),
    async () => {
      const r = await apiGet('/account');
      assert.equal(r.json.value.bilibili.loggedIn, false);
      assert.equal(r.json.value.bilibili.configured, true);
      assert.equal(r.json.value.bilibili.uid, '5');
      assert.equal(r.json.value.bilibili.uname, 'SavedName');
      assert.equal(r.json.value.bilibili.saved, true);
    }
  );
  await withFetch(
    async () => {
      throw new Error('network down');
    },
    async () => {
      const r = await apiGet('/account');
      assert.equal(r.status, 200);
      assert.equal(r.json.value.bilibili.loggedIn, false);
      // getLoginInfo() already catches its own network error and returns the BiliError text;
      // account.js's own '校验失败' fallback only triggers if getLoginInfo itself throws.
      assert.match(r.json.value.bilibili.error, /连不上 B 站/);
      assert.equal(r.json.value.bilibili.configured, true);
    }
  );
});

test('POST /youtube-cookies rejects a well-formed header whose rows are not YouTube cookies', async () => {
  bind();
  await resetSettings();
  const headerOnly = '# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tTRUE\t0\tSID\tnot-youtube\n';
  const r = await apiPost('/youtube-cookies', { content: headerOnly });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /youtube\.com/);
  const shortRows = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\t0\tSID\n';
  assert.equal((await apiPost('/youtube-cookies', { content: shortRows })).status, 400);
});

test('POST /bili-sessdata verifies via nav, stores uid/uname and tolerates probe failures', async () => {
  const creds = bind();
  await resetSettings();
  let seenCookie = '';
  await withFetch(
    async (url, init) => {
      assert.match(url, /x\/web-interface\/nav/);
      seenCookie = init.headers['cookie'] ?? '';
      return jsonResponse({ code: 0, data: { isLogin: true, uname: 'Verified', mid: 88 } });
    },
    async () => {
      const r = await apiPost('/bili-sessdata', { cookie: 'SESSDATA=goodcookie' });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.value, { hasCookie: true, verified: true, uname: 'Verified' });
    }
  );
  assert.equal(seenCookie, 'SESSDATA=goodcookie');
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.cookie, 'SESSDATA=goodcookie');
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uid, '88');
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uname, 'Verified');
  assert.equal((await loadSettings()).biliUid, '88');
  assert.equal((await loadSettings()).biliUname, 'Verified');

  // A bare token is normalized to SESSDATA=... before verification.
  await withFetch(
    async (_url, init) => {
      seenCookie = init.headers['cookie'] ?? '';
      return jsonResponse({ code: 0, data: { isLogin: true, uname: '', mid: 0 } });
    },
    async () => {
      const r = await apiPost('/bili-sessdata', { cookie: 'bare-token' });
      assert.equal(r.status, 200);
      assert.equal(seenCookie, 'SESSDATA=bare-token');
      assert.equal(r.json.value.hasCookie, true);
      assert.equal(r.json.value.uname, '');
    }
  );
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.cookie, 'SESSDATA=bare-token');

  // Bilibili answering isLogin=false without an error is treated as an invalid cookie.
  await withFetch(
    async () => jsonResponse({ code: 0, data: { isLogin: false } }),
    async () => {
      const r = await apiPost('/bili-sessdata', { cookie: 'SESSDATA=expired' });
      assert.equal(r.status, 400);
      assert.match(r.json.error, /无效或已过期/);
    }
  );
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.cookie, 'SESSDATA=bare-token', 'rejected cookie does not overwrite');

  // A network failure leaves the unverified cookie saved (offline login still allowed).
  await withFetch(
    async () => {
      throw new Error('offline');
    },
    async () => {
      const r = await apiPost('/bili-sessdata', { cookie: 'SESSDATA=offline' });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.value, { hasCookie: true, verified: false, uname: '' });
    }
  );
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.cookie, 'SESSDATA=offline');
});

test('POST /bili-qr returns a rendered QR and reports generation failures as ok:false', async () => {
  bind();
  await withFetch(
    async (url) => {
      assert.match(url, /passport-login\/web\/qrcode\/generate/);
      return jsonResponse({ code: 0, data: { url: 'https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=qrkey', qrcode_key: 'qrkey' } });
    },
    async () => {
      const r = await apiPost('/bili-qr', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.value.key, 'qrkey');
      assert.match(r.json.value.url, /qrcode_key=qrkey/);
      assert.match(r.json.value.dataUrl, /^data:image\/svg\+xml;base64,/);
      assert.equal(typeof r.json.value.ascii, 'string');
      assert.ok(r.json.value.ascii.length > 0);
    }
  );
  await withFetch(
    async () => jsonResponse({ code: 86038, message: '二维码已失效' }),
    async () => {
      const r = await apiPost('/bili-qr', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.code, 'QR_GENERATE');
      assert.match(r.json.error, /生成二维码失败/);
    }
  );
  await withFetch(
    async () => {
      throw new Error('network down');
    },
    async () => {
      const r = await apiPost('/bili-qr', {});
      assert.equal(r.json.ok, false);
      assert.equal(r.json.code, 'ERROR');
      assert.match(r.json.error, /network down/);
    }
  );
});

test('POST /bili-qr-poll covers waiting/scanned states, successful login with nav enrichment and failures', async () => {
  const creds = bind();
  await resetSettings();
  const poll = async (data: Record<string, unknown>) => jsonResponse({ code: 0, data });
  await withFetch(
    async () => poll({ code: 86101 }),
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.equal(r.status, 200);
      assert.equal(r.json.value.state, 'waiting');
    }
  );
  await withFetch(
    async () => poll({ code: 86090, message: '已扫码' }),
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.deepEqual(r.json.value, { state: 'scanned', message: '已扫码' }); // qrPoll forwards j.data.message now
    }
  );
  await withFetch(
    async () => poll({ code: 86038 }),
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.equal(r.json.value.state, 'expired');
    }
  );
  // Success: passport poll hands back cookies, then the nav lookup fills uid/uname.
  const headers: Array<[string, string]> = [
    ['set-cookie', 'SESSDATA=qr-sess; Path=/; HttpOnly'],
    ['set-cookie', 'DedeUserID=4321; Path=/'],
    ['set-cookie', 'bili_jct=csrf; Path=/'],
  ];
  let navCookie = '';
  await withFetch(
    async (url, init) => {
      if (url.includes('qrcode/poll')) return jsonResponse({ code: 0, data: { code: 0, url: 'https://www.bilibili.com/', message: '' } }, { headers });
      if (url.includes('/x/web-interface/nav')) {
        navCookie = init.headers['cookie'] ?? '';
        return jsonResponse({ code: 0, data: { isLogin: true, uname: 'ScannedUser', mid: 4321 } });
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { ok: true, value: { state: 'ok', userId: '4321' } });
    }
  );
  assert.match(navCookie, /SESSDATA=qr-sess/);
  assert.match(navCookie, /DedeUserID=4321/);
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.cookie, 'SESSDATA=qr-sess; bili_jct=csrf; DedeUserID=4321');
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uid, '4321');
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uname, 'ScannedUser');
  assert.equal((await loadSettings()).biliUname, 'ScannedUser');
  assert.equal((await loadSettings()).biliUid, '4321');

  // Success where the nav enrichment fails: the poll's own userId is kept.
  invalidateBiliLoginCache();
  await withFetch(
    async (url) => {
      if (url.includes('qrcode/poll')) return jsonResponse({ code: 0, data: { code: 0, url: 'https://www.bilibili.com/' } }, { headers });
      throw new Error('nav down');
    },
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.deepEqual(r.json, { ok: true, value: { state: 'ok', userId: '4321' } });
    }
  );
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uid, '4321');
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uname, '');

  // Nav answers loggedIn=false: keep the poll userId and empty uname.
  await withFetch(
    async (url) => {
      if (url.includes('qrcode/poll')) return jsonResponse({ code: 0, data: { code: 0, url: 'https://www.bilibili.com/' } }, { headers });
      return jsonResponse({ code: 0, data: { isLogin: false } });
    },
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.equal(r.json.value.state, 'ok');
    }
  );
  assert.equal(credOf(creds, CREDENTIAL_KEYS.bilibili).payload.uname, '');

  // A successful poll without any SESSDATA cookie becomes an ok:false with the BiliError code.
  await withFetch(
    async () => jsonResponse({ code: 0, data: { code: 0, url: 'https://www.bilibili.com/' } }),
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.code, 'QR_NO_COOKIE');
    }
  );
  // A thrown poll failure (network) is also returned as ok:false.
  await withFetch(
    async () => {
      throw new Error('poll network down');
    },
    async () => {
      const r = await apiPost('/bili-qr-poll', { key: 'k1' });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.code, 'ERROR');
      assert.match(r.json.error, /poll network down/);
    }
  );
});

test('POST /bili-qr-poll rejects an oversized body with 413 BODY_TOO_LARGE before polling Bilibili', async () => {
  bind();
  await resetSettings();
  let fetched = false;
  await withFetch(
    async () => {
      fetched = true;
      return jsonResponse({ code: 0, data: { code: 86101 } });
    },
    async () => {
      const huge = JSON.stringify({ key: 'k1', pad: 'x'.repeat(2 * 1024 * 1024 + 100) });
      const r = await apiPostRaw('/bili-qr-poll', huge);
      assert.equal(r.status, 413);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.code, 'BODY_TOO_LARGE');
      assert.equal(fetched, false, 'readBody runs outside the route try/catch, so the oversized body is rejected by the router');
    }
  );
});

/* ----------------------------- storage routes ----------------------------- */

test('POST /open-folder spawns the platform file manager and reports spawn failures', async () => {
  bind();
  await withFakeSpawn(
    () => ({ code: 0 }),
    async (calls) => {
      const r = await apiPost('/open-folder', { which: 'library' });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.value.opened, store.LIB_DIR);
      assert.equal(calls.length, 1);
      const expected = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
      assert.equal(calls[0]?.cmd, expected);
      assert.deepEqual(calls[0]?.args, [store.LIB_DIR]);
      assert.deepEqual(calls[0]?.opts, { detached: true, stdio: 'ignore' });
      const def = await apiPost('/open-folder', {});
      assert.equal(def.status, 200);
      assert.equal(def.json.value.opened, store.DATA_ROOT);
      assert.equal(calls.length, 2);
    }
  );
  await withPlatform('darwin', async () => {
    await withFakeSpawn(
      () => ({ code: 0 }),
      async (calls) => {
        const r = await apiPost('/open-folder', { which: 'dataRoot' });
        assert.equal(r.status, 200);
        assert.equal(calls[0]?.cmd, 'open');
      }
    );
  });
  await withPlatform('linux', async () => {
    await withFakeSpawn(
      () => ({ code: 0 }),
      async (calls) => {
        const r = await apiPost('/open-folder', { which: 'dataRoot' });
        assert.equal(r.status, 200);
        assert.equal(calls[0]?.cmd, 'xdg-open');
      }
    );
  });
  // Being unable to mkdir the target is tolerated; the spawn still happens.
  const fsPatch = fsp as unknown as FspPatch;
  const realMkdir = fsPatch.mkdir;
  fsPatch.mkdir = async (dir: string, opts?: { recursive?: boolean }) => {
    if (String(dir) === store.LIB_DIR) throw new Error('cannot mkdir');
    return realMkdir.call(fsp, dir, opts);
  };
  try {
    await withFakeSpawn(
      () => ({ code: 0 }),
      async (calls) => {
        const r = await apiPost('/open-folder', { which: 'library' });
        assert.equal(r.status, 200);
        assert.equal(calls.length, 1);
      }
    );
  } finally {
    fsPatch.mkdir = realMkdir;
  }
  // A synchronous spawn failure becomes a JSON error instead of a 500.
  await withFakeSpawn(
    () => {
      throw new Error('spawn denied');
    },
    async () => {
      const r = await apiPost('/open-folder', {});
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, false);
      assert.match(r.json.error, /无法打开文件夹.*spawn denied/);
    }
  );
});

test('POST /storage/clean refuses while a job runs and removes only temp artifacts and .part files; GET /storage reports usage', async () => {
  bind();
  await cleanLibrary();
  await resetSettings();
  await saveSettings({});
  // Remove leftovers from earlier tests before counting this run's cleanup.
  for (const name of await readdir(HOME)) {
    if (name === '.yt-test' || name === '.qr-render.json' || name.startsWith('.yt-tmp-') || name.startsWith('.yt-cookies-')) {
      await rm(join(HOME, name), { recursive: true, force: true });
    }
  }
  const running = {
    id: 'job-running-route-test',
    action: 'summary',
    params: {},
    status: 'running',
    logs: [],
    result: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    progress: null,
  };
  jobs.set(running.id, running as unknown as RuntimeJob);
  try {
    const blocked = await apiPost('/storage/clean', {});
    assert.equal(blocked.status, 200);
    assert.equal(blocked.json.ok, false);
    assert.match(blocked.json.error, /有任务正在运行/);
  } finally {
    jobs.delete(running.id);
  }
  await mkdir(join(HOME, '.yt-test'), { recursive: true });
  await writeFile(join(HOME, '.yt-test', 'inner.txt'), 'inner');
  await writeFile(join(HOME, '.qr-render.json'), 'qr');
  await writeFile(join(HOME, '.yt-tmp-1'), 'tmp');
  await writeFile(join(HOME, '.yt-cookies-1'), 'ck');
  await writeFile(join(HOME, 'keep-me.txt'), 'keep');
  const vidDir = join(store.LIB_DIR, 'clean-1');
  await mkdir(vidDir, { recursive: true });
  await writeFile(join(vidDir, 'meta.json'), '{"id":"clean-1"}');
  await writeFile(join(vidDir, 'audio.m4a.part'), Buffer.alloc(12, 1));
  await writeFile(join(vidDir, 'video.mp4'), 'done');
  // Crash leftovers of local ASR: audio.wav + .asr.json are cleaned; other wav files are not.
  await writeFile(join(vidDir, 'audio.wav'), Buffer.alloc(16, 2));
  await writeFile(join(vidDir, '.asr.json'), '{"segments":[]}');
  await writeFile(join(vidDir, 'keep.wav'), 'not an asr leftover');
  await mkdir(join(store.LIB_DIR, 'clean-2'), { recursive: true });
  await writeFile(join(store.LIB_DIR, 'clean-2', 'meta.json'), '{"id":"clean-2"}');
  await writeFile(join(store.LIB_DIR, 'not-a-dir.txt'), 'stray');
  const clean = await apiPost('/storage/clean', {});
  assert.equal(clean.status, 200);
  assert.equal(clean.json.ok, true);
  const v = clean.json.value;
  assert.equal(v.partRemoved, 1);
  assert.equal(v.asrLeftoversRemoved, 2);
  assert.equal(v.removed, 7);
  assert.ok(v.freed > 0);
  assert.ok(v.names.includes('.yt-test'));
  assert.ok(v.names.includes('.qr-render.json'));
  assert.ok(v.names.includes('.yt-tmp-1'));
  assert.ok(v.names.includes('.yt-cookies-1'));
  assert.ok(v.names.includes('library/clean-1/audio.m4a.part'));
  assert.ok(v.names.includes('library/clean-1/audio.wav'));
  assert.ok(v.names.includes('library/clean-1/.asr.json'));
  const top = await readdir(HOME);
  assert.equal(top.includes('.yt-test'), false);
  assert.equal(top.includes('.qr-render.json'), false);
  assert.equal(top.includes('.yt-tmp-1'), false);
  assert.equal(top.includes('.yt-cookies-1'), false);
  assert.ok(top.includes('keep-me.txt'));
  assert.deepEqual(await readdir(store.LIB_DIR), ['clean-1', 'clean-2', 'not-a-dir.txt']);
  assert.deepEqual(await readdir(vidDir), ['keep.wav', 'meta.json', 'video.mp4']);
  // Run a search first so the transient search cache has entries; GET /storage exposes its
  // diagnostics as the `search` field without loading/rebuilding anything itself.
  await apiGet('/search');
  const stats = kb.searchCacheStats();
  assert.ok(stats.size >= 1);
  assert.ok(stats.saves >= 1);
  const info = await apiGet('/storage');
  assert.equal(info.status, 200);
  assert.equal(info.json.ok, true);
  const s = info.json.value;
  assert.deepEqual(s.search, stats);
  assert.deepEqual(Object.keys(s.search).sort(), ['builds', 'loads', 'saves', 'size']);
  assert.equal(s.dataRoot, store.DATA_ROOT);
  assert.equal(s.libraryDir, store.LIB_DIR);
  assert.equal(s.libraryCount, 3);
  assert.equal(s.parts.library.files, 5);
  assert.equal(s.parts.library.exists, true);
  assert.ok(s.totalBytes > 0);
  assert.equal(s.envOverride, true);
  assert.equal(s.envVar, 'VIDGLEAN_HOME');
  assert.equal(s.node, process.version);
  assert.equal(s.settingsExists, true);
  assert.equal(s.credentials.available, true);
  assert.equal(s.credentials.bilibiliConfigured, false);
  assert.equal(s.credentials.youtubeConfigured, false);
  assert.equal(s.youtubeCookiesFile.configured, false);
  assert.deepEqual(s.credentials.keys, ['dsh-vidglean/bilibili', 'dsh-vidglean/youtube-cookies']);
});

test('POST /storage/clean re-checks hasRunningJobs after listing and leaves temp files alone when a job starts mid-scan', async () => {
  bind();
  await cleanLibrary();
  await resetSettings();
  await saveSettings({});
  await mkdir(join(HOME, '.yt-test-refused'), { recursive: true });
  await writeFile(join(HOME, '.yt-test-refused', 'inner.txt'), 'inner');
  const vidDir = join(store.LIB_DIR, 'clean-race');
  await mkdir(vidDir, { recursive: true });
  await writeFile(join(vidDir, 'meta.json'), '{"id":"clean-race"}');
  await writeFile(join(vidDir, 'audio.wav'), Buffer.alloc(8, 3));
  await writeFile(join(vidDir, '.asr.json'), '{"segments":[]}');
  // Simulate a job starting while storageClean is waiting for the initial readdir: the first
  // hasRunningJobs() passed, so only the re-check right before the delete can stop us.
  const fsPatch = fsp as unknown as FspPatch;
  const realReaddir = fsPatch.readdir;
  let injected = false;
  fsPatch.readdir = async (dirPath: string, ...args: unknown[]) => {
    const out = await realReaddir.call(fsp, dirPath, ...(args as []));
    if (!injected && String(dirPath) === store.DATA_ROOT) {
      injected = true;
      jobs.set('job-started-mid-clean', {
        id: 'job-started-mid-clean',
        action: 'summary',
        params: {},
        status: 'running',
        logs: [],
        result: null,
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        progress: null,
      });
    }
    return out;
  };
  try {
    const r = await apiPost('/storage/clean', {});
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, false);
    assert.match(r.json.error, /有任务正在运行/);
    assert.equal(injected, true, 'a job appeared between the first check and the delete');
    assert.deepEqual(await readdir(vidDir), ['.asr.json', 'audio.wav', 'meta.json'], 'no temp file was deleted after the race');
    assert.equal((await readdir(HOME)).includes('.yt-test-refused'), true);
  } finally {
    fsPatch.readdir = realReaddir;
    jobs.delete('job-started-mid-clean');
    await rm(join(HOME, '.yt-test-refused'), { recursive: true, force: true });
  }
});

test('cleanExportSnapshots removes only the six actions that can write snapshots (not export/ask)', async () => {
  const ex = join(store.DATA_ROOT, 'exports');
  await mkdir(ex, { recursive: true });
  const id = 'snap-clean-1';
  for (const a of ['ingest', 'summary', 'notes', 'cards', 'quiz', 'learn']) await writeFile(join(ex, `${id}-${a}.json`), '{}');
  for (const name of [`${id}-export.json`, `${id}-ask.json`, `${id}-keep.json`, 'other-summary.json']) await writeFile(join(ex, name), '{}');
  await store.cleanExportSnapshots(id);
  const left = (await readdir(ex)).filter((n) => n.startsWith(id));
  assert.deepEqual(left.sort(), [`${id}-ask.json`, `${id}-export.json`, `${id}-keep.json`]);
  // Not a wildcard: safeId ids never escape the regex, and only the exact id family is removed.
  await writeFile(join(ex, `${id}x-summary.json`), '{}');
  await store.cleanExportSnapshots(id);
  assert.equal((await readdir(ex)).includes(`${id}x-summary.json`), true);
  await rm(ex, { recursive: true, force: true });
});

test('GET /jobs includes synthetic running rows for tool-side active ops without persisting them', async () => {
  const jm = await import('../../src/host/runtime/jobs.ts');
  assert.equal(typeof jm.listActiveOps, 'function');
  assert.deepEqual(jm.listActiveOps(), []);
  const release = jm.beginActiveOp('summary', { id: 'v-tool-row' });
  try {
    assert.equal(jm.listActiveOps().length, 1);
    const r = await apiGet<ApiJobs>('/jobs');
    assert.equal(r.status, 200);
    const rows = r.json.value;
    const row = rows.find((j) => j.id && j.id.startsWith('tool-') && j.action === 'summary');
    assert.ok(row, 'active tool op is listed');
    assert.equal(row.status, 'running');
    assert.equal(row.synthetic, true);
    assert.deepEqual(row.params, { id: 'v-tool-row' });
    assert.equal(jm.jobs.has(row.id), false, 'synthetic rows are not inserted into the persistent jobs map');
  } finally {
    release();
  }
  const afterRelease = await apiGet<ApiJobs>('/jobs');
  assert.equal(
    afterRelease.json.value.some((j) => j.id && j.id.startsWith('tool-') && j.action === 'summary'),
    false
  );
});
