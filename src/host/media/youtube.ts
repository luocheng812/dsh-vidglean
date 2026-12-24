/** YouTube / generic source via the standalone yt-dlp binary (no Python interpreter needed). */
import { spawn } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import type { Agent, IncomingMessage } from 'node:http';
import * as http from 'node:http';
import * as https from 'node:https';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { abortError } from '../shared/abort.ts';
import { errorLike } from '../shared/errors.ts';
import * as store from '../library/store.ts';
import type { TranscriptSegment } from '../shared/types.ts';

type UnknownRecord = Record<string, unknown>;

function isRecord(v: unknown): v is UnknownRecord {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export class YouTubeError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'YouTubeError';
    this.code = code;
  }
}

export function extractId(input: unknown): string | null {
  const s = String(input ?? '').trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(s) && !/^BV/i.test(s)) return s;
  // URL forms: anchor the host so a non-YouTube site cannot be classified as YouTube.
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const m = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?:$|\/)/);
      if (m) return m[1] ?? null;
    }
    if (/(^|\.)youtube\.com$/.test(host) || /(^|\.)youtube-nocookie\.com$/.test(host)) {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v') || '';
        return /^[A-Za-z0-9_-]{11}$/.test(v) ? v : null;
      }
      const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:$|\/)/);
      if (m) return m[1] ?? null;
    }
  } catch {}
  return null;
}

export function isYouTube(input: unknown): boolean {
  return Boolean(extractId(input));
}

/** Tracking query params dropped when hashing a generic URL (utm_*, fbclid, etc.). */
const TRACKING_PARAMS = /^(utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|yclid|mc_cid|mc_eid|igshid|ref|ref_src|spm_id_from|vd_source)$/i;

/** Return a URL with tracking query params removed (and remaining search params sorted for stability). */
export function normalizeGenericUrl(input: unknown): string | null {
  const s = String(input ?? '').trim();
  try {
    const u = new URL(s);
    const keep = [...u.searchParams].filter(([k]) => !TRACKING_PARAMS.test(k));
    keep.sort((a, b) => `${a[0]}\u0000${a[1]}`.localeCompare(`${b[0]}\u0000${b[1]}`));
    u.search = '';
    for (const [k, v] of keep) u.searchParams.append(k, v);
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

/** Stable local id for a generic yt-dlp URL (non-YouTube). Query tracking params are dropped. */
export function extractUrlId(input: unknown): string | null {
  const s = String(input ?? '').trim();
  let host = '',
    path = '';
  try {
    const u = new URL(s);
    host = u.hostname.replace(/^www\./, '').toLowerCase();
    const norm = normalizeGenericUrl(s);
    if (!norm) return null;
    const nu = new URL(norm);
    path = nu.pathname + nu.search;
  } catch {
    return null;
  }
  if (!host) return null;
  let h = 2166136261;
  for (let i = 0; i < path.length; i++) {
    h ^= path.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const slug = `${host.replace(/[^a-z0-9]+/g, '-').slice(0, 28)}-${(h >>> 0).toString(36).slice(0, 8)}`;
  return `web-${slug}`;
}

/** Ordered candidate ids for a generic URL: normalized first, then legacy (pre-0.3.0, tracking query included). */
export function genericIdCandidates(input: unknown): string[] {
  const norm = extractUrlId(input);
  if (!norm) return [];
  const legacy = extractUrlIdLegacy(input);
  return legacy && legacy !== norm ? [norm, legacy] : [norm];
}

/** Legacy extUrlId hash that included query tracking params (before 0.3.0), for alias lookup only. */
export function extractUrlIdLegacy(input: unknown): string | null {
  try {
    const u = new URL(String(input ?? '').trim());
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (!host) return null;
    const path = u.pathname + u.search;
    let h = 2166136261;
    for (let i = 0; i < path.length; i++) {
      h ^= path.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `web-${host.replace(/[^a-z0-9]+/g, '-').slice(0, 28)}-${(h >>> 0).toString(36).slice(0, 8)}`;
  } catch {
    return null;
  }
}

export function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

function tcpOpen(port: number, timeoutMs: number = 350): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      try {
        socket.destroy();
      } catch {}
      resolve(v);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export interface ProxySettings {
  youtubeProxy?: string | undefined;
  proxy?: string | undefined;
}

/** Pick a local proxy when settings/environment do not name one (common Clash/V2Ray ports). */
export async function resolveProxy(settings: ProxySettings = {}): Promise<string> {
  const explicit = String(settings.youtubeProxy ?? settings.proxy ?? '').trim();
  if (explicit) return explicit;
  const env = process.env['HTTPS_PROXY'] || process.env['https_proxy'] || process.env['ALL_PROXY'] || process.env['all_proxy'] || '';
  if (env) return env;
  for (const port of [7890, 7897, 10809, 1080]) {
    if (await tcpOpen(port)) return `http://127.0.0.1:${port}`;
  }
  return '';
}

/* ------------------------------ yt-dlp binary ------------------------------ */

/** Pinned yt-dlp release + official standalone assets (no Python runtime required). */
export const YTDLP_VERSION = '2026.12.12';
const RELEASE_BASE = `https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/`;
const BIN_DIR = join(store.DATA_ROOT, 'bin');
let downloadPromise: Promise<string> | null = null;

/** Asset name for this OS/arch (override with VIDGLEAN_YTDLP_BIN to point at any yt-dlp build). */
export function ytdlpAssetName(platform: string = process.platform, arch: string = process.arch): string | null {
  if (platform === 'win32') return arch === 'arm64' ? 'yt-dlp_win_arm64.zip' : arch === 'ia32' ? 'yt-dlp_x86.exe' : 'yt-dlp.exe';
  if (platform === 'darwin') return 'yt-dlp_macos';
  if (platform === 'linux') return arch === 'arm64' ? 'yt-dlp_linux_aarch64' : arch === 'arm' ? 'yt-dlp_linux_armv7l.zip' : 'yt-dlp_linux';
  return null;
}

/** Path of the managed yt-dlp binary under <DATA_ROOT>/bin/yt-dlp(.exe). */
export function ytdlpPath(): string {
  const override = process.env['VIDGLEAN_YTDLP_BIN'];
  if (override && existsSync(override)) return override;
  return join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
}

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256');
  h.update(await fs.readFile(file));
  return h.digest('hex');
}

interface DownloadToOptions {
  timeoutMs?: number | undefined;
  proxy?: string | undefined;
  signal?: AbortSignal | undefined;
}

function downloadTo(url: string, dest: string, { timeoutMs = 120000, proxy = '', signal }: DownloadToOptions = {}): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const done = (e?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (e) reject(e);
      else resolve();
    };
    let agent: Agent | undefined;
    if (proxy) {
      try {
        agent = new HttpsProxyAgent(proxy);
      } catch {}
    }
    const ac = new AbortController();
    if (signal) {
      if (signal.aborted) ac.abort();
      else signal.addEventListener('abort', () => ac.abort(), { once: true });
    }
    const timer: NodeJS.Timeout = setTimeout(() => {
      ac.abort();
      done(new Error('download timeout'));
    }, timeoutMs);
    // Follow up to 5 redirects (GitHub release assets redirect to the object store).
    let redirects = 0;
    const go = async (target: string): Promise<void> => {
      const u = new URL(target);
      const mod = u.protocol === 'http:' ? http : https;
      const res = await new Promise<IncomingMessage>((resolveRes, reject2) => {
        const req = mod.get(u, { headers: { 'user-agent': 'dsh-vidglean' }, agent, signal: ac.signal }, resolveRes);
        req.on('error', reject2);
      });
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (++redirects > 5) throw new Error('too many redirects');
        await go(new URL(res.headers.location, target).toString());
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        throw new Error(`HTTP ${res.statusCode}`);
      }
      const fh = await fs.open(dest, 'w');
      try {
        for await (const chunk of res) await fh.write(chunk);
      } finally {
        await fh.close();
      }
    };
    go(url)
      .then(() => done())
      .catch((e: unknown) => done(e instanceof Error ? e : new Error(String(e))));
  });
}

/** Fetch a small text resource (checksum list) through the same proxy/redirect path. */
async function fetchText(url: string, { proxy = '', timeoutMs = 30000 }: { proxy?: string | undefined; timeoutMs?: number | undefined } = {}): Promise<string> {
  let agent: Agent | undefined;
  if (proxy) {
    try {
      agent = new HttpsProxyAgent(proxy);
    } catch {}
  }
  const deadline = Date.now() + timeoutMs;
  const go = (target: string, hops: number): Promise<string> =>
    new Promise<string>((resolve, reject) => {
      const u = new URL(target);
      const mod = u.protocol === 'http:' ? http : https;
      const req = mod.get(u, { headers: { 'user-agent': 'dsh-vidglean' }, agent }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
          res.resume();
          go(new URL(res.headers.location, target).toString(), hops + 1).then(resolve, reject);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (body += c));
        res.on('end', () => (res.statusCode === 200 ? resolve(body) : reject(new Error(`HTTP ${res.statusCode}`))));
      });
      req.on('error', reject);
      req.setTimeout(Math.max(1000, deadline - Date.now()), () => req.destroy(new Error('timeout')));
    });
  return go(url, 0);
}

/**
 * Ensure the managed yt-dlp binary is present. Downloads the pinned official
 * release (sha256-checked against SHA2-256SUMS) on first use; concurrent callers share one download.
 */
export async function ensureYtdlp({ log = () => {}, proxy = '' }: { log?: ((message: string) => void) | undefined; proxy?: string | undefined } = {}): Promise<string> {
  const exe = ytdlpPath();
  if (existsSync(exe)) return exe;
  if (downloadPromise) return downloadPromise;
  downloadPromise = (async () => {
    await fs.mkdir(BIN_DIR, { recursive: true });
    const asset = ytdlpAssetName();
    if (!asset) throw new YouTubeError('YTDLP_UNSUPPORTED', '当前平台没有可用的 yt-dlp 构建');
    log(`首次使用：下载 yt-dlp ${YTDLP_VERSION}（${asset}）...`);
    const tmp = `${exe}.part`;
    await downloadTo(RELEASE_BASE + asset, tmp, { proxy });
    try {
      // Verify against the pinned release checksum list when the network allows it.
      const sums = await fetchText(`${RELEASE_BASE}SHA2-256SUMS`, { proxy });
      const line = sums.split('\n').find((l) => l.endsWith(`  ${asset}`));
      if (!line) throw new YouTubeError('YTDLP_CHECKSUM', `yt-dlp 校验清单里找不到 ${asset}`);
      const want = line.split(/\s+/)[0];
      const got = await sha256(tmp);
      if (want !== got) throw new YouTubeError('YTDLP_CHECKSUM', `yt-dlp 下载校验失败：${asset}`);
      log('  yt-dlp SHA-256 校验通过');
    } catch (e) {
      try {
        await fs.rm(tmp, { force: true });
      } catch {}
      throw e;
    }
    if (asset.endsWith('.zip')) throw new YouTubeError('YTDLP_UNSUPPORTED', `该平台需要解压 yt-dlp zip（未实现）: ${asset}`);
    await fs.rename(tmp, exe);
    if (process.platform !== 'win32') await fs.chmod(exe, 0o755).catch(() => {});
    return exe;
  })().finally(() => {
    downloadPromise = null;
  });
  return downloadPromise;
}

export interface YtRunResult {
  code: number;
  stdout: string;
  stderr: string;
  aborted?: boolean | undefined;
}

export interface RunYtDlpOptions {
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
  cwd?: string | undefined;
}

/** Run the yt-dlp binary with cancellation and a hard timeout; returns { code, stdout, stderr, aborted }. */
function runYtDlp(args: string[], { timeoutMs = 300000, signal, cwd }: RunYtDlpOptions = {}): Promise<YtRunResult> {
  return new Promise<YtRunResult>((resolve) => {
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '', aborted: true });
      return;
    }
    let child: ChildProcessByStdio<null, Readable, Readable>;
    try {
      child = spawn(ytdlpPath(), args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e instanceof Error ? e.message : e) });
      return;
    }
    let stdout = '',
      stderr = '',
      settled = false;
    const finish = (r: YtRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const onAbort = () => {
      try {
        child.kill();
      } catch {}
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString();
      if (stdout.length > 32 * 1024 * 1024) stdout = stdout.slice(-16 * 1024 * 1024);
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 200000) stderr = stderr.slice(-100000);
    });
    child.on('error', (e: Error) => finish({ code: -1, stdout, stderr: String(e.message || e) }));
    child.on('close', (c: number | null) => finish({ code: c ?? -1, stdout, stderr, aborted: Boolean(signal?.aborted) }));
  });
}

export function friendlyError(raw: unknown, maxHeight?: number | string): YouTubeError | null {
  const s = String(raw || '');
  if (/could not copy.*cookie.*database|failed to copy.*cookie/i.test(s))
    return new YouTubeError(
      'YOUTUBE_COOKIE_DB_LOCKED',
      '读取浏览器 Cookie 数据库失败：浏览器正在运行占用了数据库（Chrome/Edge 常见）。请先完全退出该浏览器（含后台托盘）再点重试；或换用 Edge / Firefox，或仍不行就在「设置 → YouTube」手动导入 cookies.txt。'
    );
  if (/failed to decrypt.*dpapi|decrypt.*cookie/i.test(s))
    return new YouTubeError(
      'YOUTUBE_COOKIE_DECRYPT',
      '读取浏览器 Cookie 失败：新版 Chrome/Edge 的 Cookie 已升级为 v20 App-Bound 加密（DPAPI 解密失败），yt-dlp 的 --cookies-from-browser 无法解密（不是没关浏览器的问题）。请在「设置 → YouTube」点「用 Chrome 登录 YouTube」在独立窗口登录后自动导入，或手动导入 cookies.txt。'
    );
  if (/could not find .*cookies database|cookies database.*not found/i.test(s))
    return new YouTubeError(
      'YOUTUBE_COOKIE_DB_MISSING',
      '找不到该浏览器的 Cookie 数据库：可能没安装这个浏览器，或还没打开过它（没有配置文件）。请换一个已安装并登录过 YouTube 的浏览器，或在「设置 → YouTube」手动导入 cookies.txt。'
    );
  if (/Sign in to confirm you.?re not a bot|not a bot/i.test(s))
    return new YouTubeError(
      'YOUTUBE_BOT',
      'YouTube 要求确认不是机器人（常见于网络被风控）。请先在「设置 → YouTube → 从浏览器读取」选择浏览器读取 cookies 后重试；仍不行就在「设置 → YouTube」手动导入 cookies.txt，或更换代理节点后再试。多数公开视频不登录也能学。'
    );
  if (/Video unavailable|This video is unavailable/i.test(s)) return new YouTubeError('YOUTUBE_UNAVAILABLE', '这个 YouTube 视频不可用（可能已删除、私有或地区限制）');
  if (/Private video/i.test(s))
    return new YouTubeError('YOUTUBE_PRIVATE', '这是私有视频，需要登录后才有权限。请先在「设置 → YouTube → 从浏览器读取」读取已登录账号的 cookies，或手动导入 cookies.txt。');
  if (/members-only|Join this channel/i.test(s))
    return new YouTubeError(
      'YOUTUBE_MEMBERS',
      '会员专属视频，需要加入频道会员的账号 Cookie。请先在「设置 → YouTube → 从浏览器读取」读取已登录账号的 cookies，或手动导入 cookies.txt。'
    );
  if (/timed out|Timeout|ETIMEDOUT|ECONNRESET|Connection reset|Failed to resolve/i.test(s))
    return new YouTubeError('YOUTUBE_NETWORK', '连不上 YouTube。请检查本机代理（设置 → YouTube → 代理地址）是否可用。');
  if (/Unsupported URL/i.test(s)) return new YouTubeError('UNSUPPORTED_URL', '这个链接不在 yt-dlp 支持的站点列表中（该站点可能需登录或尚未适配）。');
  if (/No video formats found|Requested format is not available/i.test(s)) {
    const h = Number(maxHeight) || 720;
    return new YouTubeError(
      'NO_FORMATS',
      `当前画质上限 ≤${h}p 下没有可用的音视频格式（不会回退到超过上限的画质）。请在「设置 → YouTube → 最高画质」调高（如 1080），或该内容可能需要登录/受地区限制。`
    );
  }
  return null;
}

export interface NetArgsOptions {
  proxy?: string | undefined;
  cookies?: string | undefined;
  browser?: string | undefined;
}

/** Common yt-dlp network flags: proxy, cookies / cookies-from-browser, cert toggle. */
export function netArgs({ proxy, cookies, browser }: NetArgsOptions = {}): string[] {
  const a: string[] = [];
  if (proxy) a.push('--proxy', proxy);
  // An explicitly imported cookies file is the most deterministic login source, so it wins.
  // Only when no cookies file is given do we ask yt-dlp to read cookies from a local browser.
  if (cookies) a.push('--cookies', cookies);
  else if (browser) a.push('--cookies-from-browser', browser);
  if (process.env['VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES'] === '1') a.push('--no-check-certificates');
  return a;
}

function fail(raw: unknown, maxHeight?: number): never {
  const fe = friendlyError(raw, maxHeight);
  if (fe) throw fe;
  throw new YouTubeError('YOUTUBE_FAILED', `YouTube 处理失败：${String(raw).replace(/\s+/g, ' ').slice(0, 500)}`);
}

export interface YtChapter {
  title: string;
  start: number;
  end: number;
}

/** yt-dlp -J metadata, as consumed by the ingest pipeline (also accepts a subset from test stubs). */
export interface YtInfo {
  id?: string | undefined;
  extractor?: string | undefined;
  extractor_key?: string | undefined;
  title?: string | undefined;
  channel?: string | undefined;
  uploader?: string | undefined;
  uploader_id?: string | undefined;
  duration?: number | string | undefined;
  thumbnail?: string | undefined;
  description?: string | undefined;
  upload_date?: string | undefined;
  view_count?: number | null | undefined;
  like_count?: number | null | undefined;
  webpage_url?: string | undefined;
  is_live?: boolean | undefined;
  availability?: unknown;
  subtitles?: string[] | undefined;
  automatic_captions?: string[] | undefined;
  chapters?: YtChapter[] | undefined;
  has_manual_en?: boolean | undefined;
}

/** Extract yt-dlp -J JSON into the shape the ingest pipeline consumes. */
export function normalizeMeta(rawInfo: unknown): YtInfo {
  const raw = isRecord(rawInfo) ? rawInfo : {};
  const entries = Array.isArray(raw['entries']) ? raw['entries'] : undefined;
  const firstEntry = entries ? entries[0] : undefined;
  const info: UnknownRecord = entries ? (isRecord(firstEntry) ? firstEntry : {}) : raw;
  const subtitles = isRecord(info['subtitles']) ? info['subtitles'] : {};
  const automaticCaptions = isRecord(info['automatic_captions']) ? info['automatic_captions'] : {};
  const chapters = Array.isArray(info['chapters']) ? info['chapters'] : [];
  const view = info['view_count'];
  const like = info['like_count'];
  return {
    id: asString(info['id']) || undefined,
    extractor: asString(info['extractor']) || asString(info['extractor_key']),
    extractor_key: asString(info['extractor_key']),
    title: asString(info['title']) || asString(info['fulltitle']),
    channel: asString(info['channel']) || asString(info['uploader']),
    uploader: asString(info['uploader']),
    uploader_id: asString(info['uploader_id']),
    duration: typeof info['duration'] === 'number' || typeof info['duration'] === 'string' ? info['duration'] : 0,
    thumbnail: asString(info['thumbnail']),
    description: asString(info['description']).slice(0, 4000),
    upload_date: asString(info['upload_date']),
    view_count: typeof view === 'number' ? view : null,
    like_count: typeof like === 'number' ? like : null,
    webpage_url: asString(info['webpage_url']),
    is_live: Boolean(info['is_live']),
    availability: info['availability'],
    subtitles: Object.keys(subtitles).sort(),
    automatic_captions: Object.keys(automaticCaptions).sort(),
    chapters: chapters.filter(isRecord).map((c) => ({
      title: asString(c['title']),
      start: typeof c['start_time'] === 'number' ? c['start_time'] : Number(c['start_time']) || 0,
      end: typeof c['end_time'] === 'number' ? c['end_time'] : Number(c['end_time']) || 0,
    })),
    has_manual_en: Boolean(isRecord(info['subtitles']) && info['subtitles']['en']),
  };
}

/** Options understood by the yt-dlp getMeta/getCaptions/download/getThumbnail helpers. */
export interface YtSourceOptions {
  proxy?: string | undefined;
  cookies?: string | undefined;
  browser?: string | undefined;
  outDir?: string | undefined;
  signal?: AbortSignal | undefined;
  langs?: string[] | undefined;
  mode?: string | undefined;
  maxHeight?: number | undefined;
  ffmpeg?: string | undefined;
}

export async function getMeta(url: string, { proxy, cookies, browser, outDir, signal }: YtSourceOptions = {}): Promise<YtInfo> {
  await ensureYtdlp({ proxy });
  if (outDir) await fs.mkdir(outDir, { recursive: true });
  const args = ['-J', '--skip-download', '--no-warnings', '--no-playlist', ...netArgs({ proxy, cookies, browser }), url];
  const r = await runYtDlp(args, { timeoutMs: 120000, signal, cwd: outDir });
  if (r.aborted) throw abortError();
  if (r.code !== 0) fail(r.stderr || r.stdout);
  let info: unknown;
  try {
    info = JSON.parse(r.stdout);
  } catch {
    fail(r.stdout.slice(0, 400));
  }
  return normalizeMeta(info);
}

export function parseJson3(json: unknown): TranscriptSegment[] {
  const root = isRecord(json) ? json : {};
  const events = Array.isArray(root['events']) ? root['events'] : [];
  const segs: TranscriptSegment[] = [];
  for (const ev of events) {
    if (!isRecord(ev)) continue;
    const rawSegs = ev['segs'];
    if (!Array.isArray(rawSegs)) continue;
    const text = rawSegs
      .map((s: unknown) => (isRecord(s) ? asString(s['utf8']) : ''))
      .join('')
      .replace(/\r/g, '')
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const tStart = Number(ev['tStartMs'] || 0);
    const start = tStart / 1000;
    const end = (tStart + Number(ev['dDurationMs'] || 0)) / 1000;
    segs.push({ start: Math.round(start * 100) / 100, end: Math.round(Math.max(end, start + 0.3) * 100) / 100, text });
  }
  // YouTube auto captions can send append-only newline events and a duplicated
  // trailing window; drop empty/duplicate neighbours and collapse overlap noise.
  const out: TranscriptSegment[] = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && prev.text === s.text && Math.abs(prev.start - s.start) < 0.5) continue;
    out.push(s);
  }
  return out;
}

/** Parse a WebVTT/SRT timestamp ("00:01:02.500" / "01:02,500") into seconds. */
export function parseCueTime(s: unknown): number | null {
  const m = String(s || '')
    .trim()
    .match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const h = Number(m[1] || 0);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const ms = Number((m[4] || '0').padEnd(3, '0'));
  return h * 3600 + min * 60 + sec + ms / 1000;
}

/** Parse WebVTT/SRT cue text into segments: [{start,end,text}] (timestamps rounded to 2 decimals). */
export function parseVtt(text: unknown): TranscriptSegment[] {
  const src = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '');
  const lines = src.split('\n');
  const segs: TranscriptSegment[] = [];
  let cue: { start: number; end: number } | null = null;
  let body: string[] = [];
  /** Flush the cue body collected so far (cue ends at blank line, next cue timestamp or EOF). */
  const flush = () => {
    if (!cue || !body.length) {
      cue = null;
      body = [];
      return;
    }
    const cueText = body
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\{[^}]*\}/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cueText) segs.push({ start: Math.round(cue.start * 100) / 100, end: Math.round(Math.max(cue.end, cue.start + 0.3) * 100) / 100, text: cueText });
    cue = null;
    body = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (line.includes('-->')) {
      // New cue even without a blank line: many YouTube auto-caption VTTs omit the blank separator.
      flush();
      const [a, b] = line.split('-->');
      const start = parseCueTime(a);
      // split('-->') leaves a leading space on b; trim before parsing the timestamp token.
      const end = parseCueTime(
        String(b || '')
          .trim()
          .split(/\s+/)[0]
      );
      if (start === null) continue;
      cue = { start, end: end === null ? start + 0.3 : end };
      continue;
    }
    if (!line) {
      flush();
      continue;
    }
    if (cue) {
      // Cue settings ("align:start position:0%") are part of the timestamp line in WebVTT;
      // some exporters put them on their own line. Skip them so they never leak into the text.
      if (/^(?:align|line|position|size|region|vertical):/i.test(line)) continue;
      body.push(line);
    }
    // Lines before the first timestamp (WEBVTT header, NOTE blocks, cue ids) are ignored.
  }
  flush();
  // Drop exact adjacent duplicates and cues that repeat the previous wording with roll-up timing.
  const out: TranscriptSegment[] = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && prev.text === s.text && Math.abs(prev.start - s.start) < 0.5) continue;
    if (prev && prev.text) {
      // YouTube auto captions (VTT) often repeat previous cue text prefixed to the new line.
      if (s.text.startsWith(prev.text) && s.text.length > prev.text.length && Math.abs(prev.end - s.start) < 1.5) {
        const rest = s.text.slice(prev.text.length).trim();
        if (rest) {
          out.push({ ...s, text: rest });
          continue;
        }
      }
    }
    out.push(s);
  }
  return out;
}

/** SRT is close enough to WebVTT to reuse the same parser (commas in timestamps are accepted). */
export const parseSrt = parseVtt;

/** Read one downloaded caption file (json3 / vtt / srt / json) into segments. */
function parseCaptionFile(file: string, raw: string): TranscriptSegment[] {
  if (/\.json3?$/i.test(file)) {
    try {
      const json: unknown = JSON.parse(raw);
      return parseJson3(json);
    } catch {
      return [];
    }
  }
  return parseVtt(raw);
}

/** Temporary caption artifacts written by yt-dlp under a video dir (cap.<lang>.<ext>). */
const CAPTION_FILE_RE = /^cap\..*\.(json3|vtt|srt)$/i;

/**
 * Remove temporary cap.* caption files from outDir. Called after every getCaptions attempt (success,
 * empty result or abort), before each language attempt, and from a cached re-ingest, so subtitle text
 * never lingers in library/<id>/. Never throws.
 */
export async function cleanupCaptionFiles(outDir: string): Promise<number> {
  let files: string[] = [];
  try {
    files = await fs.readdir(outDir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const f of files) {
    if (!CAPTION_FILE_RE.test(f)) continue;
    try {
      await fs.rm(join(outDir, f), { force: true });
      removed++;
    } catch {}
  }
  return removed;
}

export interface CaptionResult {
  lang: string;
  segments: TranscriptSegment[];
}

/** Download the best caption track for any of `langs` and return parsed segments. */
export async function getCaptions(url: string, { proxy, cookies, browser, outDir, langs = [], signal }: YtSourceOptions = {}): Promise<CaptionResult> {
  const dir = outDir ?? '';
  try {
    await ensureYtdlp({ proxy });
    await fs.mkdir(dir, { recursive: true });
    const ordered = [...new Set(langs)].filter(Boolean);
    for (const lang of ordered.length ? ordered : ['en']) {
      // Remove cap.* left by a previous language attempt or a crashed earlier run.
      await cleanupCaptionFiles(dir);
      const args = [
        '--skip-download',
        '--no-warnings',
        '--no-playlist',
        '--write-subs',
        '--write-auto-subs',
        '--sub-langs',
        lang,
        // Prefer json3; fall back to VTT/SRT for sites whose extractor offers only those formats.
        '--sub-format',
        'json3/vtt/srt/best',
        ...netArgs({ proxy, cookies, browser }),
        '-o',
        join(dir, 'cap.%(ext)s'),
        url,
      ];
      const r = await runYtDlp(args, { timeoutMs: 180000, signal, cwd: dir });
      if (r.aborted) throw abortError();
      const files = (await fs.readdir(dir)).filter((f) => CAPTION_FILE_RE.test(f));
      if (!files.length) continue;
      // Prefer the exact requested language and the json3 variant when both exist.
      const pref = ['json3', 'vtt', 'srt'];
      files.sort((a, b) => {
        const ea = a.split('.').pop()?.toLowerCase() ?? '';
        const eb = b.split('.').pop()?.toLowerCase() ?? '';
        return pref.indexOf(ea) - pref.indexOf(eb);
      });
      const exact = files.find((f) => f === `cap.${lang}.json3`) || files.find((f) => f === `cap.${lang}.vtt`) || null;
      const chosen = files[0];
      if (!exact && !chosen) continue;
      const file = exact ? join(dir, exact) : join(dir, chosen ?? '');
      let segments: TranscriptSegment[] = [];
      try {
        segments = parseCaptionFile(file, await fs.readFile(file, 'utf8'));
      } catch {
        continue;
      }
      if (!segments.length) continue;
      // cap.* are temporary: the transcript is persisted by the caller, never leave subtitle text behind.
      return { lang, segments };
    }
    throw new YouTubeError('YOUTUBE_EMPTY_CAPTIONS', 'YouTube 返回了空字幕');
  } finally {
    await cleanupCaptionFiles(dir);
  }
}

/**
 * 纯函数：构造 yt-dlp 的格式选择参数。
 * - audio 模式不受 maxHeight 限制（只下音频）；
 * - video 模式的所有回退分支都带 height<=h，绝不出现无高度限制的裸 /best。
 */
export function formatArgs(mode: string, maxHeight?: number): string[] {
  if (mode === 'audio') return ['-f', 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best', '-o', 'audio.%(ext)s'];
  const h = Number(maxHeight) || 720;
  return [
    '-f',
    [
      `bestvideo[height<=${h}][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]`,
      `bestvideo[height<=${h}][ext=mp4]+bestaudio[ext=m4a]`,
      `best[height<=${h}][ext=mp4]`,
      `bestvideo[height<=${h}]+bestaudio`,
      `best[height<=${h}]`,
    ].join('/'),
    '--merge-output-format',
    'mp4',
    '-o',
    'video.%(ext)s',
  ];
}

/** Resolve the downloaded file path from yt-dlp stdout (falls back to the dir scan). */
function pathFromStdout(stdout: string): string | null {
  for (const line of String(stdout).split(/\r?\n/).reverse()) {
    const m = line.match(/^\[download\] Destination: (.+)$/) || line.match(/^\[Merger\] Merging formats into "(.+)"$/);
    if (m) return m[1] ?? null;
  }
  return null;
}

export interface DownloadArgsOptions extends NetArgsOptions {
  mode?: string | undefined;
  maxHeight?: number | undefined;
  ffmpeg?: string | undefined;
}

/**
 * 纯函数：构造 yt-dlp 下载参数（含重试参数，保留 yt-dlp 自己的 .part 续传，不加 --no-part）。
 */
export function downloadArgs(url: string, { proxy, cookies, browser, mode = 'audio', maxHeight = 720, ffmpeg = '' }: DownloadArgsOptions = {}): string[] {
  return [
    '--no-warnings',
    '--no-playlist',
    '--retries',
    '3',
    '--fragment-retries',
    '3',
    ...netArgs({ proxy, cookies, browser }),
    ...formatArgs(mode, maxHeight),
    ...(ffmpeg ? ['--ffmpeg-location', ffmpeg] : []),
    url,
  ];
}

export interface DownloadOptions extends YtSourceOptions {
  timeoutMs?: number | undefined;
}

export async function download(
  url: string,
  { proxy, cookies, browser, outDir, mode = 'audio', maxHeight = 720, ffmpeg = '', timeoutMs = 1200000, signal }: DownloadOptions = {}
): Promise<string> {
  const dir = outDir ?? '';
  await ensureYtdlp({ proxy });
  await fs.mkdir(dir, { recursive: true });
  const before = new Set(await fs.readdir(dir));
  const args = downloadArgs(url, { proxy, cookies, browser, mode, maxHeight, ffmpeg });
  const r = await runYtDlp(args, { timeoutMs, signal, cwd: dir });
  if (r.aborted) throw abortError();
  if (r.code !== 0) fail(r.stderr || r.stdout, maxHeight);
  const listed = pathFromStdout(r.stdout);
  if (listed && existsSync(listed)) {
    if ((await fs.stat(listed)).size > 0) return listed;
    throw new YouTubeError('YOUTUBE_NO_FILE', 'yt-dlp 产出的媒体文件为空');
  }
  const added = (await fs.readdir(dir)).filter((f) => !before.has(f) && !f.startsWith('.'));
  const wanted = mode === 'audio' ? /^audio\./i : /^video\./i;
  const pick = added.find((f) => wanted.test(f));
  if (pick) {
    const picked = join(dir, pick);
    if ((await fs.stat(picked)).size > 0) return picked;
    throw new YouTubeError('YOUTUBE_NO_FILE', 'yt-dlp 产出的媒体文件为空');
  }
  throw new YouTubeError('YOUTUBE_NO_FILE', 'yt-dlp 没有产出媒体文件');
}

async function looksLikeImage(file: string): Promise<boolean> {
  try {
    const fd = await fs.open(file, 'r');
    try {
      const buf = Buffer.alloc(12);
      await fd.read(buf, 0, 12, 0);
      return buf.toString('ascii', 0, 4) === 'RIFF' || buf[0] === 0x89 || buf[0] === 0xff;
    } finally {
      await fd.close();
    }
  } catch {
    return false;
  }
}

/** Download the video thumbnail as cover.webp via yt-dlp (honours proxy/cookies). */
export async function getThumbnail(url: string, { proxy, cookies, browser, outDir, signal }: YtSourceOptions = {}): Promise<string | null> {
  const dir = outDir ?? '';
  await ensureYtdlp({ proxy });
  await fs.mkdir(dir, { recursive: true });
  const out = join(dir, 'cover.webp');
  if (existsSync(out) && (await looksLikeImage(out))) return out;
  try {
    if (existsSync(out)) await fs.rm(out, { force: true });
    const args = [
      '--no-warnings',
      '--no-playlist',
      '--skip-download',
      '--write-thumbnail',
      '--convert-thumbnails',
      'webp',
      ...netArgs({ proxy, cookies, browser }),
      '-o',
      join(dir, 'cover.%(ext)s'),
      url,
    ];
    const r = await runYtDlp(args, { timeoutMs: 60000, signal, cwd: dir });
    if (r.aborted) throw abortError();
    if (existsSync(out) && (await looksLikeImage(out))) return out;
    const alt = (await fs.readdir(dir)).find((f) => /^cover\.(jpg|jpeg|png|webp)$/i.test(f));
    if (alt) return join(dir, alt);
    return null;
  } catch (e) {
    try {
      await fs.rm(out, { force: true });
    } catch {}
    const err = errorLike(e);
    if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
    return null;
  }
}

export interface YtdlpProbe {
  ok: boolean;
  bin: string;
  version: string;
  error?: string | undefined;
}

/** Probe yt-dlp availability without downloading (for /status and doctor). */
export async function probeYtdlp(): Promise<YtdlpProbe> {
  const bin = ytdlpPath();
  if (!existsSync(bin)) return { ok: false, bin, version: '', error: 'yt-dlp 未下载（首次下载或转写时自动获取）' };
  const r = await runYtDlp(['--version'], { timeoutMs: 15000 });
  if (r.code !== 0) return { ok: false, bin, version: '', error: (r.stderr || '').trim().slice(0, 200) };
  return { ok: true, bin, version: (r.stdout || '').trim().slice(0, 40) };
}

export type YtdlpVersionResult = { ok: true; version: string } | { ok: false; error: string };

/** Ensure yt-dlp is installed, then report its version (used by the settings connectivity test). */
export async function ytdlpVersion(proxy: string = ''): Promise<YtdlpVersionResult> {
  try {
    await ensureYtdlp({ proxy });
  } catch (e) {
    return { ok: false, error: String(errorLike(e).message || e) };
  }
  const r = await runYtDlp(['--version'], { timeoutMs: 15000 });
  if (r.code !== 0) return { ok: false, error: (r.stderr || '').trim().slice(0, 200) };
  return { ok: true, version: (r.stdout || '').trim().slice(0, 40) };
}
