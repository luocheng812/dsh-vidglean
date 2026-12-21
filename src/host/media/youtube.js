/** YouTube source: uses yt-dlp (Python helper) for metadata, captions and media. */
import { spawn } from 'node:child_process';
import { abortError, throwIfAborted } from '../shared/abort.js';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';

export class YouTubeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'YouTubeError';
    this.code = code;
  }
}

export function extractId(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(s) && !/^BV/i.test(s)) return s;
  // URL forms: anchor the host so a non-YouTube site cannot be classified as YouTube.
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const m = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?:$|\/)/);
      if (m) return m[1];
    }
    if (/(^|\.)youtube\.com$/.test(host) || /(^|\.)youtube-nocookie\.com$/.test(host)) {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v') || '';
        return /^[A-Za-z0-9_-]{11}$/.test(v) ? v : null;
      }
      const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:$|\/)/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

export function isYouTube(input) {
  return Boolean(extractId(input));
}

/** Stable local id for a generic yt-dlp URL (non-YouTube). */
export function extractUrlId(input) {
  const s = String(input ?? '').trim();
  let host = '',
    path = '';
  try {
    const u = new URL(s);
    host = u.hostname.replace(/^www\./, '').toLowerCase();
    path = u.pathname + u.search;
  } catch {
    return null;
  }
  if (!host) return null;
  let h = 2166136261;
  for (let i = 0; i < path.length; i++) {
    h ^= path.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const slug = host.replace(/[^a-z0-9]+/g, '-').slice(0, 28) + '-' + (h >>> 0).toString(36).slice(0, 8);
  return 'web-' + slug;
}
export function watchUrl(id) {
  return `https://www.youtube.com/watch?v=${id}`;
}

function tcpOpen(port, timeoutMs = 350) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    let done = false;
    const finish = (v) => {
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
/** Pick a local proxy when settings/environment do not name one (common Clash/V2Ray ports). */
export async function resolveProxy(settings = {}) {
  const explicit = String(settings.youtubeProxy ?? settings.proxy ?? '').trim();
  if (explicit) return explicit;
  const env = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.ALL_PROXY || process.env.all_proxy || '';
  if (env) return env;
  for (const port of [7890, 7897, 10809, 1080]) {
    if (await tcpOpen(port)) return `http://127.0.0.1:${port}`;
  }
  return '';
}

function runPython(python, args, { timeoutMs = 300000, signal } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '', aborted: true });
      return;
    }
    let child;
    try {
      child = spawn(python, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e?.message || e) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const onAbort = () => {
      try {
        child.kill();
      } catch {}
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 200000) stderr = stderr.slice(-100000);
    });
    child.on('error', (e) => {
      finish({ code: -1, stdout, stderr: String(e?.message || e) });
    });
    child.on('close', (c) => {
      finish({ code: c ?? -1, stdout, stderr, aborted: Boolean(signal?.aborted) });
    });
  });
}

const HELPER = () => join(import.meta.dirname, '..', '..', '..', 'python', 'ytdlp_helper.py');

function friendlyError(raw) {
  const s = String(raw || '');
  if (/Sign in to confirm you.?re not a bot|not a bot/i.test(s))
    return new YouTubeError('YOUTUBE_BOT', 'YouTube 要求确认不是机器人。请在「设置 → YouTube」填写 cookies.txt 路径（Netscape 格式），或更换代理节点后重试。');
  if (/Video unavailable|This video is unavailable/i.test(s)) return new YouTubeError('YOUTUBE_UNAVAILABLE', '这个 YouTube 视频不可用（可能已删除、私有或地区限制）');
  if (/Private video/i.test(s)) return new YouTubeError('YOUTUBE_PRIVATE', '这是私有视频，需要登录后才有权限');
  if (/members-only|Join this channel/i.test(s)) return new YouTubeError('YOUTUBE_MEMBERS', '会员专属视频，需要加入频道会员的账号 Cookie');
  if (/timed out|Timeout|ETIMEDOUT|ECONNRESET|Connection reset|Failed to resolve/i.test(s))
    return new YouTubeError('YOUTUBE_NETWORK', '连不上 YouTube。请检查本机代理（设置 → YouTube → 代理地址）是否可用。');
  if (/Unsupported URL/i.test(s)) return new YouTubeError('UNSUPPORTED_URL', '这个链接不在 yt-dlp 支持的站点列表中（该站点可能需登录或尚未适配）。');
  if (/No video formats found|Requested format is not available/i.test(s)) return new YouTubeError('NO_FORMATS', '这个站点没有可下载的音视频格式（可能需要登录或该内容受保护）。');
  return null;
}

async function runHelper(cmd, url, { python, proxy, cookies, out, extra = [], timeoutMs = 600000, signal }) {
  throwIfAborted(signal);
  const args = [HELPER(), cmd, url, '--out', out];
  if (proxy) args.push('--proxy', proxy);
  if (cookies) args.push('--cookies', cookies);
  for (const e of extra) args.push(e);
  const r = await runPython(python, args, { timeoutMs, signal });
  if (r.aborted) throw abortError();
  let payload = null;
  try {
    payload = JSON.parse(await fs.readFile(out, 'utf8'));
  } catch {}
  if (payload && payload.ok) return payload;
  const raw = payload?.error || r.stderr || r.stdout || '';
  const fe = friendlyError(raw);
  if (fe) throw fe;
  throw new YouTubeError('YOUTUBE_FAILED', `YouTube 处理失败：${String(raw).replace(/\s+/g, ' ').slice(0, 500)}`);
}

export async function getMeta(url, { python, proxy, cookies, outDir, signal }) {
  await fs.mkdir(outDir, { recursive: true });
  const out = join(outDir, '.yt-meta.json');
  try {
    await runHelper('meta', url, { python, proxy, cookies, out, timeoutMs: 120000, signal });
    return JSON.parse(await fs.readFile(out, 'utf8'));
  } finally {
    try {
      await fs.rm(out, { force: true });
    } catch {}
  }
}

export function parseJson3(json) {
  const events = Array.isArray(json?.events) ? json.events : [];
  const segs = [];
  for (const ev of events) {
    if (!ev.segs) continue;
    const text = ev.segs
      .map((s) => s.utf8 || '')
      .join('')
      .replace(/\r/g, '')
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const start = Number(ev.tStartMs || 0) / 1000;
    const end = (Number(ev.tStartMs || 0) + Number(ev.dDurationMs || 0)) / 1000;
    segs.push({ start: Math.round(start * 100) / 100, end: Math.round(Math.max(end, start + 0.3) * 100) / 100, text });
  }
  // YouTube auto captions can send append-only newline events and a duplicated
  // trailing window; drop empty/duplicate neighbours and collapse overlap noise.
  const out = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && prev.text === s.text && Math.abs(prev.start - s.start) < 0.5) continue;
    out.push(s);
  }
  return out;
}

export async function getCaptions(url, { python, proxy, cookies, outDir, langs = [], signal }) {
  await fs.mkdir(outDir, { recursive: true });
  const out = join(outDir, '.yt-cap.json');
  const ordered = [...new Set(langs)].filter(Boolean).join(',');
  try {
    const payload = await runHelper('captions', url, { python, proxy, cookies, out, extra: ['--outdir', outDir, '--langs', ordered || 'en'], timeoutMs: 180000, signal });
    const file = payload.file;
    const json = JSON.parse(await fs.readFile(file, 'utf8'));
    const segments = parseJson3(json);
    if (!segments.length) throw new YouTubeError('YOUTUBE_EMPTY_CAPTIONS', 'YouTube 返回了空字幕');
    return { lang: payload.lang, segments, file };
  } finally {
    try {
      await fs.rm(out, { force: true });
    } catch {}
    try {
      for (const f of await fs.readdir(outDir)) if (/^cap\..*\.json3$/.test(f)) await fs.rm(join(outDir, f), { force: true });
    } catch {}
  }
}

export async function download(url, { python, proxy, cookies, outDir, mode = 'audio', maxHeight = 720, ffmpeg = '', timeoutMs = 1200000, signal }) {
  await fs.mkdir(outDir, { recursive: true });
  const out = join(outDir, `.yt-dl-${mode}.json`);
  const extra = ['--outdir', outDir, '--mode', mode];
  if (mode === 'video') extra.push('--max-height', String(maxHeight));
  if (ffmpeg) extra.push('--ffmpeg', ffmpeg);
  try {
    const payload = await runHelper('download', url, { python, proxy, cookies, out, extra, timeoutMs, signal });
    return payload.path;
  } finally {
    try {
      await fs.rm(out, { force: true });
    } catch {}
  }
}

async function looksLikeImage(file) {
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

export async function getThumbnail(url, { python, proxy, cookies, outDir, signal }) {
  await fs.mkdir(outDir, { recursive: true });
  const out = join(outDir, 'cover.webp');
  if (existsSync(out) && (await looksLikeImage(out))) return out;
  try {
    if (existsSync(out)) await fs.rm(out, { force: true });
    const args = [HELPER(), 'thumb', url, '--out', out];
    if (proxy) args.push('--proxy', proxy);
    if (cookies) args.push('--cookies', cookies);
    const tr = await runPython(python, args, { timeoutMs: 60000, signal });
    if (tr.aborted) throw abortError();
    try {
      await fs.rm(out + '.json', { force: true });
    } catch {}
    if (existsSync(out) && (await looksLikeImage(out))) return out;
    try {
      await fs.rm(out, { force: true });
    } catch {}
    return null;
  } catch (e) {
    try {
      await fs.rm(out, { force: true });
    } catch {}
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
    return null;
  }
}
