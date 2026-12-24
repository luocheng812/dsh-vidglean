/** Bilibili public web-API client for dsh-vidglean (no external deps). */
import { createHash } from 'node:crypto';
import * as http from 'node:http';
import * as https from 'node:https';
import type { IncomingMessage } from 'node:http';
import { abortError, throwIfAborted } from '../shared/abort.ts';
import { errorLike } from '../shared/errors.ts';
import type { TranscriptSegment } from '../shared/types.ts';

const API = 'https://api.bilibili.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MIXIN_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51,
  30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

export class BiliError extends Error {
  code: string;
  retryable: boolean;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'BiliError';
    this.code = code;
    /** 下载类错误是否可重试（网络中断/5xx/长度不符）；abort 永不重试。 */
    this.retryable = false;
  }
}

function cookieHeader(cookie: string): string {
  const c = String(cookie ?? '').trim();
  if (!c) return '';
  return c.includes('=') ? c : `SESSDATA=${c}`;
}

export interface BiliCallOpts {
  cookie?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface BiliApiOpts extends BiliCallOpts {
  method?: string | undefined;
  timeoutMs?: number | undefined;
}

interface BiliEnvelope {
  code?: number;
  message?: string;
  data?: unknown;
  [key: string]: unknown;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asRecord(v: unknown): Record<string, unknown> {
  return isRecord(v) ? v : {};
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function api(url: string, { cookie = '', method = 'GET', timeoutMs = 20000, signal }: BiliApiOpts = {}): Promise<BiliEnvelope> {
  throwIfAborted(signal);
  const headers: Record<string, string> = { 'user-agent': UA, referer: 'https://www.bilibili.com/', origin: 'https://www.bilibili.com' };
  const ck = cookieHeader(cookie);
  if (ck) headers['cookie'] = ck;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const onAbort = () => ac.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    // Keep the timeout + caller signal wired for the whole request, including res.json():
    // previously the timer/listener was cleared as soon as headers arrived, so a stalled
    // response body could hang the task forever and ignore cancellation.
    const res = await fetch(url, { method, headers, signal: ac.signal });
    if (!res.ok) throw new BiliError(`HTTP_${res.status}`, `B 站接口 HTTP ${res.status}`);
    try {
      const json: unknown = await res.json();
      return isRecord(json) ? (json as BiliEnvelope) : {};
    } catch {
      if (signal?.aborted || ac.signal.aborted) throw signal?.aborted ? abortError() : new BiliError('TIMEOUT', 'B 站接口读取响应超时');
      throw new BiliError('BAD_RESPONSE', 'B 站返回的不是 JSON');
    }
  } catch (e) {
    if (e instanceof BiliError) throw e;
    if (signal?.aborted) throw abortError();
    if (ac.signal.aborted) {
      if (signal?.aborted) throw abortError();
      throw new BiliError('TIMEOUT', 'B 站接口读取响应超时');
    }
    const err = errorLike(e);
    const cause = err.cause ? errorLike(err.cause).code : undefined;
    throw new BiliError('NETWORK', `连不上 B 站（${cause || err.name || e}）`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/* ---------- input parsing ---------- */
export type BiliInputRef = string | { aid: number };

export function extractBvid(text: unknown): BiliInputRef | null {
  const s = String(text ?? '');
  const m = s.match(/BV[0-9A-Za-z]{10}/);
  if (m) return m[0] ?? null;
  const av = s.match(/(?:^|[^0-9a-zA-Z])av(\d{1,12})/i);
  if (av) return { aid: Number(av[1]) };
  return null;
}

export function extractPage(text: unknown, fallback: number = 1): number {
  const m = String(text ?? '').match(/[?&]p=(\d+)/);
  return m ? Number(m[1]) : fallback;
}

export interface BiliRef {
  bvid: string;
  aid?: number | undefined;
  page?: number | undefined;
}

function toBiliRef(target: BiliInputRef, raw: string): BiliRef {
  return typeof target === 'string' ? { bvid: target, page: extractPage(raw) } : { bvid: '', aid: target.aid, page: extractPage(raw) };
}

export async function resolveInput(input: string, opts: BiliApiOpts): Promise<BiliRef> {
  const { cookie: _cookie = '', timeoutMs: _timeoutMs = 20000, signal } = opts ?? {};
  throwIfAborted(signal);
  const raw = String(input ?? '').trim();
  if (!raw) throw new BiliError('BAD_INPUT', '请提供 B 站视频链接或 BV 号');
  const direct = extractBvid(raw);
  if (direct) return toBiliRef(direct, raw);
  const short = raw.match(/https?:\/\/(?:b23\.tv|bili2233\.cn)\/[0-9A-Za-z]+/);
  if (short) {
    const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
    const r = await fetch(short[0] ?? '', { redirect: 'manual', headers, ...(signal ? { signal } : {}) });
    const loc = r.headers.get('location') || '';
    const got = extractBvid(loc);
    if (!got) throw new BiliError('BAD_INPUT', '短链接没有解析出 BV 号');
    // A redirect often drops the ?p= part of a short link: fall back to the original URL's page.
    return { ...toBiliRef(got, loc), page: extractPage(loc, extractPage(raw)) };
  }
  throw new BiliError('BAD_INPUT', '不是可识别的 B 站视频链接或 BV 号');
}

/* ---------- metadata ---------- */
export interface BiliOwner {
  name?: string | undefined;
  mid?: number | undefined;
}

export interface BiliPageInfo {
  page: number;
  cid: number;
  part?: string | undefined;
  duration?: number | string | undefined;
}

/** View response (all fields optional: real API data is partial, tests stub subsets). */
export interface BiliView {
  bvid?: string | undefined;
  aid?: number | undefined;
  cid?: number | undefined;
  title?: string | undefined;
  owner?: BiliOwner | undefined;
  pages?: BiliPageInfo[] | undefined;
  duration?: number | string | undefined;
  pic?: string | undefined;
  desc?: string | undefined;
  stat?: { view?: number | undefined; like?: number | undefined } | null | undefined;
  pubdate?: number | undefined;
}

export async function getView(ref: BiliRef, opts: BiliCallOpts): Promise<BiliView> {
  const { cookie = '', signal } = opts ?? {};
  const q = ref.bvid ? `bvid=${ref.bvid}` : `aid=${ref.aid}`;
  const j = await api(`${API}/x/web-interface/view?${q}`, { cookie, signal });
  if (j.code !== 0) {
    if (j.code === -404) throw new BiliError('NOT_FOUND', '视频不存在或已删除');
    if (j.code === -403) throw new BiliError('FORBIDDEN', '视频不可见（可能是私有、地区限制或需登录）');
    if (j.code === -352) throw new BiliError('RISK', 'B 站风控拦截（-352），稍后再试或配置 SESSDATA');
    throw new BiliError(`API_${j.code}`, `B 站返回 ${j.code}：${j.message || '未知错误'}`);
  }
  return asRecord(j.data) as BiliView;
}

export function pickPage(view: BiliView, page: number = 1): BiliPageInfo {
  const pages: BiliPageInfo[] = Array.isArray(view.pages) && view.pages.length ? view.pages : [{ page: 1, cid: view.cid ?? 0, part: view.title, duration: view.duration }];
  const n = Number(page) || 1;
  const hit = pages.find((p) => Number(p.page) === n);
  if (!hit) throw new BiliError('BAD_PAGE', `这个视频没有第 ${n} P（共 ${pages.length} P）`);
  return hit;
}

/* ---------- WBI + subtitle ---------- */
let wbiCache: { mixin: string; at: number } | null = null;
export async function wbiMixin(cookie: string = ''): Promise<string> {
  if (wbiCache && Date.now() - wbiCache.at < 30 * 60_000) return wbiCache.mixin;
  const j = await api(`${API}/x/web-interface/nav`, { cookie });
  const data = asRecord(j.data);
  const wbi = asRecord(data['wbi_img']);
  const img = asString(wbi['img_url']);
  const sub = asString(wbi['sub_url']);
  const pick = (u: string) => u.split('/').pop()?.split('.')[0] || '';
  const raw = pick(img) + pick(sub);
  if (raw.length < 32) throw new BiliError('WBI', '拿不到 WBI 签名密钥');
  const mixin = MIXIN_TABLE.map((i) => raw[i] || '')
    .join('')
    .slice(0, 32);
  wbiCache = { mixin, at: Date.now() };
  return mixin;
}

export function signWbi(params: Record<string, unknown>, mixin: string): string {
  const wts = Math.floor(Date.now() / 1000);
  const all: Record<string, unknown> = { ...params, wts };
  const query = Object.keys(all)
    .sort()
    .map((k) => {
      const v = String(all[k] ?? '').replace(/[!'()*]/g, '');
      return `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    })
    .join('&');
  const wRid = createHash('md5')
    .update(query + mixin)
    .digest('hex');
  return `${query}&w_rid=${wRid}`;
}

export interface BiliSubtitle {
  lan: string;
  lanDoc: string;
  url: string;
}

export async function getSubtitleList(view: BiliView, cid: number, opts: BiliCallOpts): Promise<BiliSubtitle[]> {
  const { cookie = '', signal } = opts ?? {};
  throwIfAborted(signal);
  const attempts: unknown[][] = [];
  const collect = (j: BiliEnvelope): void => {
    const data = asRecord(j.data);
    const subtitle = asRecord(data['subtitle']);
    const list = subtitle['subtitles'];
    if (j.code === 0 && Array.isArray(list)) attempts.push(list);
  };
  try {
    const mixin = await wbiMixin(cookie);
    const q = signWbi({ bvid: view.bvid, aid: view.aid, cid }, mixin);
    const j = await api(`${API}/x/player/wbi/v2?${q}`, { cookie, signal });
    collect(j);
  } catch (e) {
    const err = errorLike(e);
    if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
    /* fall through */
  }
  try {
    const j = await api(`${API}/x/player/v2?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}`, { cookie, signal });
    collect(j);
  } catch (e) {
    const err = errorLike(e);
    if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
    /* fall through */
  }
  const all = attempts.flat().filter(isRecord);
  const usable = all.filter((s) => typeof s['subtitle_url'] === 'string' && s['subtitle_url']);
  const rank = (s: Record<string, unknown>): number => {
    const lan = asString(s['lan']).toLowerCase();
    const doc = `${asString(s['lan_doc'])} ${lan}`;
    let score = 0;
    if (lan.startsWith('ai-zh') || /中文.*自动|中文.*AI/i.test(doc)) score += 100;
    if (lan === 'zh-cn' || lan === 'zh-hans') score += 90; // `lan` is already lower-cased
    if (lan.startsWith('zh')) score += 60;
    if (/auto|自动|ai/i.test(doc)) score += 10;
    return score;
  };
  usable.sort((a, b) => rank(b) - rank(a));
  return usable.map((s) => {
    const url = asString(s['subtitle_url']);
    return { lan: asString(s['lan']), lanDoc: asString(s['lan_doc']) || asString(s['lan']), url: url.startsWith('//') ? `https:${url}` : url };
  });
}

export interface SubtitleSegmentsResult {
  segments: TranscriptSegment[];
  meta: { lan: string; lanDoc: string };
}

export async function fetchSubtitleSegments(item: BiliSubtitle, opts: BiliCallOpts): Promise<SubtitleSegmentsResult> {
  const { signal } = opts ?? {};
  const j = await api(item.url, { signal });
  const body = Array.isArray(j['body']) ? j['body'] : [];
  const segments: TranscriptSegment[] = body
    .filter(isRecord)
    .map((b) => ({
      start: Number(b['from'] ?? b['start'] ?? 0),
      end: Number(b['to'] ?? b['end'] ?? 0),
      text: String(b['content'] ?? b['text'] ?? '')
        .replace(/\r/g, '')
        .trim(),
    }))
    .filter((s) => s.text);
  return { segments, meta: { lan: item.lan, lanDoc: item.lanDoc } };
}

/* ---------- playurl ---------- */
export interface BiliDashTrack {
  url: string;
  backupUrls: string[];
  width?: number | undefined;
  height?: number | undefined;
  codecs?: string | undefined;
  mime?: string | undefined;
  id?: number | undefined;
}

export interface BiliDash {
  video: BiliDashTrack | null;
  audio: BiliDashTrack;
  duration: number;
}

export async function getDash(view: BiliView, cid: number, { cookie = '', qn = 80, signal }: BiliCallOpts & { qn?: number | undefined } = {}): Promise<BiliDash> {
  const j = await api(`${API}/x/player/playurl?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}&qn=${qn}&fnval=4048&fnver=0&fourk=1`, { cookie, signal });
  const data = asRecord(j.data);
  const dash = isRecord(data['dash']) ? data['dash'] : null;
  if (j.code !== 0 || !dash) throw new BiliError('PLAYURL', `拿不到播放流（${j.code} ${j.message || ''}）`);
  const videos = (Array.isArray(dash['video']) ? dash['video'] : []).filter(isRecord).filter((v) => Boolean(v['baseUrl']));
  const audios = (Array.isArray(dash['audio']) ? dash['audio'] : []).filter(isRecord).filter((a) => Boolean(a['baseUrl']));
  if (!audios.length) throw new BiliError('NO_AUDIO', '这个视频没有可用音轨');
  // prefer AVC + highest resolution for broad compatibility; fall back to any
  const avc = videos.filter((v) => String(v['codecs'] || '').startsWith('avc'));
  const pool = avc.length ? avc : videos;
  const sorted = [...pool].sort((a, b) => num(b['id']) - num(a['id']) || num(b['bandwidth']) - num(a['bandwidth']));
  const audio = [...audios].sort((a, b) => num(b['bandwidth']) - num(a['bandwidth']))[0];
  if (!audio) throw new BiliError('NO_AUDIO', '这个视频没有可用音轨');
  const top = sorted[0];
  return {
    video: top
      ? {
          id: num(top['id']),
          width: num(top['width']),
          height: num(top['height']),
          codecs: asString(top['codecs']),
          mime: asString(top['mimeType']) || asString(top['mime_type']),
          url: asString(top['baseUrl']),
          backupUrls: Array.isArray(top['backupUrl']) ? top['backupUrl'].map(String) : Array.isArray(top['backup_url']) ? top['backup_url'].map(String) : [],
        }
      : null,
    audio: {
      id: num(audio['id']),
      codecs: asString(audio['codecs']),
      mime: asString(audio['mimeType']) || asString(audio['mime_type']),
      url: asString(audio['baseUrl']),
      backupUrls: Array.isArray(audio['backupUrl']) ? audio['backupUrl'].map(String) : Array.isArray(audio['backup_url']) ? audio['backup_url'].map(String) : [],
    },
    duration: num(dash['duration']) || num(view.duration),
  };
}

export interface BiliDurlPart {
  url: string;
  backupUrls: string[];
  size: number;
  length: number;
}

export interface BiliDurl {
  url: string;
  backupUrls: string[];
  size: number;
  length: number;
  quality: number;
  format: string;
  duration: number;
  parts: BiliDurlPart[];
}

export async function getDurl(view: BiliView, cid: number, { cookie = '', qn = 80, signal }: BiliCallOpts & { qn?: number | undefined } = {}): Promise<BiliDurl> {
  throwIfAborted(signal);
  const j = await api(`${API}/x/player/playurl?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}&qn=${qn}&fnval=1&fnver=0&fourk=1`, { cookie, signal });
  if (j.code !== 0) throw new BiliError('PLAYURL', `拿不到播放流（${j.code} ${j.message || ''}）`);
  return pickDurl(j.data, view);
}

/**
 * 纯函数：从 playurl fnval=1 的 data 中取出全部 durl 分段（保持接口返回顺序；优先 url，其次 backup_url）。
 * parts 是完整的有序分段列表（每段带自己的 url / backupUrls / size / length）；顶层 url / backupUrls
 * 仍指向第一段（兼容旧调用方），size / length 为全部段之和，quality / format / duration 为整个视频的元数据。
 * 任意一段没有可用地址（durl 有洞）时抛 NO_DURL，而不是悄悄跳过该段拼出不完整的文件。
 */
export function pickDurl(data: unknown, view: { duration?: number | string | undefined } = {}): BiliDurl {
  const root = asRecord(data);
  const list = Array.isArray(root['durl']) ? root['durl'] : [];
  const hasUrl = (u: unknown): u is string => typeof u === 'string' && u.length > 0;
  const parts: BiliDurlPart[] = [];
  for (let i = 0; i < list.length; i++) {
    const d = asRecord(list[i]);
    const backups = Array.isArray(d['backup_url']) ? d['backup_url'].filter(hasUrl) : [];
    const rawUrl = d['url'];
    const url = hasUrl(rawUrl) ? rawUrl : backups[0];
    if (!url) {
      throw new BiliError('NO_DURL', list.length > 1 ? `durl 分段不完整（第 ${i + 1}/${list.length} 段没有可用地址）` : '这个视频没有可用的单文件播放流（durl）');
    }
    parts.push({ url, backupUrls: backups.filter((u) => u !== url), size: num(d['size']), length: num(d['length']) });
  }
  const first = parts[0];
  if (!first) throw new BiliError('NO_DURL', '这个视频没有可用的单文件播放流（durl）');
  return {
    url: first.url,
    backupUrls: first.backupUrls,
    size: parts.reduce((n, p) => n + p.size, 0),
    length: parts.reduce((n, p) => n + p.length, 0),
    quality: num(root['quality']),
    format: String(root['format'] || 'mp4'),
    duration: Math.round(num(root['timelength']) / 1000) || num(view.duration),
    parts,
  };
}

/* ---------- QR login (web passport, unofficial) ---------- */
const PASSPORT = 'https://passport.bilibili.com/x/passport-login/web/qrcode';
const LOGIN_COOKIE_KEEP = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'];

export interface BiliLoginInfo {
  loggedIn: boolean;
  uname?: string;
  mid?: number;
  face?: string;
  level?: number | null;
  error?: string;
}

export async function getLoginInfo(cookie: string = ''): Promise<BiliLoginInfo> {
  if (!String(cookie || '').trim()) return { loggedIn: false };
  try {
    const j = await api(`${API}/x/web-interface/nav`, { cookie });
    const d = asRecord(j.data);
    const level = asRecord(d['level_info']);
    return {
      loggedIn: Boolean(d['isLogin']),
      uname: asString(d['uname']),
      mid: num(d['mid']),
      face: asString(d['face']),
      level: level['current_level'] === undefined || level['current_level'] === null ? null : num(level['current_level']),
    };
  } catch (e) {
    return { loggedIn: false, error: String(errorLike(e).message || e) };
  }
}

export async function qrGenerate(): Promise<{ url: string; key: string }> {
  const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
  const r = await fetch(`${PASSPORT}/generate`, { headers });
  if (!r.ok) throw new BiliError('QR_HTTP', `生成二维码失败：HTTP ${r.status}`);
  const raw: unknown = await r.json();
  const j = asRecord(raw);
  const d = asRecord(j['data']);
  const url = asString(d['url']);
  const key = asString(d['qrcode_key']);
  if (j['code'] !== 0 || !url || !key) throw new BiliError('QR_GENERATE', `生成二维码失败：${j['message'] || j['code']}`);
  return { url, key };
}

export type BiliQrPoll =
  | { state: 'waiting' | 'scanned'; message: string }
  | { state: 'expired' }
  | { state: 'error'; message: string }
  | { state: 'ok'; cookie: string; userId: string; cookies: Record<string, string> };

export async function qrPoll(key: string): Promise<BiliQrPoll> {
  const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
  const r = await fetch(`${PASSPORT}/poll?qrcode_key=${encodeURIComponent(key)}`, { headers });
  if (!r.ok) throw new BiliError('QR_HTTP', `轮询扫码状态失败：HTTP ${r.status}`);
  const raw: unknown = await r.json();
  const j = asRecord(raw);
  const data = asRecord(j['data']);
  const code = data['code'];
  if (code === 86101) return { state: 'waiting', message: asString(data['message']) };
  if (code === 86090) return { state: 'scanned', message: asString(data['message']) };
  if (code === 86038) return { state: 'expired' };
  if (code !== 0) return { state: 'error', message: asString(data['message']) || asString(j['message']) || String(code) };
  const cookies: Record<string, string> = {};
  let setCookies: string[] = [];
  try {
    setCookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  } catch {
    setCookies = [];
  }
  for (const sc of setCookies) {
    const pair = String(sc).split(';')[0];
    if (pair === undefined) continue;
    const i = pair.indexOf('=');
    if (i < 0) continue;
    const name = pair.slice(0, i).trim();
    if (LOGIN_COOKIE_KEEP.includes(name)) cookies[name] = pair.slice(i + 1).trim();
  }
  const dataUrl = asString(data['url']);
  if (!cookies['SESSDATA'] && dataUrl) {
    try {
      const u = new URL(dataUrl);
      for (const k of LOGIN_COOKIE_KEEP) {
        const v = u.searchParams.get(k);
        if (v) cookies[k] = v;
      }
    } catch {}
  }
  if (!cookies['SESSDATA']) throw new BiliError('QR_NO_COOKIE', '扫码成功但没拿到登录信息，请重试');
  const cookie = LOGIN_COOKIE_KEEP.filter((k) => cookies[k])
    .map((k) => `${k}=${cookies[k]}`)
    .join('; ');
  return { state: 'ok', cookie, userId: cookies['DedeUserID'] || '', cookies };
}

/* ---------- media download ---------- */
export const MEDIA_HEADERS = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
const DOWNLOAD_PART_SUFFIX = '.part';
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** 可续传的临时文件路径（与目标同目录，下载完成后原子 rename）。 */
export function partPath(dest: string): string {
  return dest + DOWNLOAD_PART_SUFFIX;
}

function downloadError(code: string, message: string, retryable: boolean = false): BiliError {
  const e = new BiliError(code, message);
  e.retryable = retryable;
  return e;
}

export interface PlanDownloadInput {
  partBytes?: number | undefined;
  status?: number | undefined;
  contentRange?: string | null | undefined;
  contentLength?: number | undefined;
  contentEncoding?: string | null | undefined;
}

export interface PlanDownloadResult {
  mode: 'append' | 'restart' | 'complete' | 'reject';
  total?: number | undefined;
  retryable?: boolean | undefined;
  reason?: string | undefined;
}

/**
 * 纯函数：按已有 .part 字节数与响应头决定写入方式。
 * - 仅当带 Range 请求、服务端回 206、且 Content-Range 起点与本地 .part 对齐时才续传（append）；
 * - 200 表示服务端忽略 Range，必须从头重下（restart，truncate .part）；
 * - 416 且 part 大小等于远端总大小 → 视为此前已下完（complete）。
 */
export function planDownload({ partBytes = 0, status = 0, contentRange = '', contentLength = 0, contentEncoding = '' }: PlanDownloadInput = {}): PlanDownloadResult {
  const range = String(contentRange || '').trim();
  const encoded = Boolean(contentEncoding && contentEncoding !== 'identity');
  if (status === 416) {
    const m = range.match(/^bytes\s+\*\/(\d+)$/i);
    if (m && partBytes > 0 && Number(m[1]) === partBytes) return { mode: 'complete', total: partBytes };
    return { mode: 'reject', retryable: true, reason: 'range-not-satisfiable' };
  }
  if (status === 206) {
    const m = range.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
    if (!m) return { mode: 'reject', retryable: true, reason: 'bad-content-range' };
    const start = Number(m[1]);
    const end = Number(m[2]);
    const chunk = end - start + 1;
    const total = m[3] === '*' ? 0 : Number(m[3]);
    if (chunk <= 0) return { mode: 'reject', retryable: true, reason: 'range-mismatch' };
    if (contentLength > 0 && !encoded && contentLength !== chunk) return { mode: 'reject', retryable: true, reason: 'length-mismatch' };
    if (total && end >= total) return { mode: 'reject', retryable: true, reason: 'range-out-of-bounds' };
    // 没有 .part（或范围从 0 开始）说明服务端主动返回了整段：按从头写处理
    if (partBytes <= 0 || start === 0) return { mode: 'restart', total: total || chunk };
    if (start !== partBytes) return { mode: 'reject', retryable: true, reason: 'range-mismatch' };
    return { mode: 'append', total: total || partBytes + chunk };
  }
  if (status === 200) return { mode: 'restart', total: contentLength > 0 && !encoded ? contentLength : 0 };
  return { mode: 'reject', retryable: RETRYABLE_STATUS.has(status), reason: `http-${status}` };
}

/** 纯函数：判断下载错误是否值得重试（abort 永不重试；磁盘错误/4xx 不重试）。 */
export function isRetryableDownloadError(e: unknown): boolean {
  if (!e) return false;
  const err = errorLike(e);
  if (err.name === 'AbortError' || err.code === 'ABORTED') return false;
  if (typeof err.retryable === 'boolean') return err.retryable;
  if (typeof err.code === 'string' && /^HTTP_\d+$/.test(err.code)) return RETRYABLE_STATUS.has(Number(err.code.slice(5)));
  const code = String(err.code || (err.cause ? errorLike(err.cause).code : '') || '');
  if (
    [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'EPIPE',
      'ENOTFOUND',
      'EAI_AGAIN',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'UND_ERR_SOCKET',
      'UND_ERR_CONNECT_TIMEOUT',
      'UND_ERR_HEADERS_TIMEOUT',
      'UND_ERR_BODY_TIMEOUT',
    ].includes(code)
  )
    return true;
  return /terminated|socket|other side closed|premature close|network|fetch failed|ECONNRESET|EPIPE/i.test(String(err.message || ''));
}

/** 可被 abort 打断的退避等待。 */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    if (!ms) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * GET with node:http(s): follows up to 5 redirects and resolves with the final IncomingMessage.
 * Using node:http (not fetch) makes a truncated body surface as an error on every Node version:
 * Node 20's fetch ends the WHATWG body silently at EOF (done=true) after a dropped connection.
 */
function nodeGet(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<IncomingMessage> {
  return new Promise<IncomingMessage>((resolve, reject) => {
    let redirects = 0;
    const go = (target: string): void => {
      let u: URL;
      try {
        u = new URL(target);
      } catch (e) {
        reject(e);
        return;
      }
      const mod = u.protocol === 'http:' ? http : https;
      const req = mod.get(u, { headers }, (res) => {
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          if (++redirects > 5) {
            reject(new Error('too many redirects'));
            return;
          }
          go(new URL(res.headers.location, target).toString());
          return;
        }
        resolve(res);
      });
      const onAbort = () => {
        try {
          req.destroy();
        } catch {}
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          reject(abortError());
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      req.on('error', (e: Error) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(signal?.aborted ? abortError() : e);
      });
      req.on('close', () => {
        if (signal) signal.removeEventListener('abort', onAbort);
      });
    };
    go(url);
  });
}

interface DownloadAttemptOpts {
  dest: string;
  part: string;
  onProgress?: ((progress: { got: number; total: number }) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface DownloadResult {
  path: string;
  bytes: number;
  resumed: boolean;
}

async function downloadAttempt(url: string, { dest, part, onProgress, signal }: DownloadAttemptOpts): Promise<DownloadResult> {
  const { stat, rename, rm, open } = await import('node:fs/promises');
  let partBytes = 0;
  try {
    partBytes = (await stat(part)).size;
  } catch {}
  const headers: Record<string, string> = { ...MEDIA_HEADERS };
  if (partBytes > 0) headers['range'] = `bytes=${partBytes}-`;
  // Use node:http(s) rather than fetch() here: on Node 20 a truncated chunked
  // response ends the WHATWG stream silently (done=true), so a broken transfer
  // could be mistaken for a complete small file. node:http emits 'aborted'/
  // ECONNRESET via async iteration on every supported Node version.
  let res: IncomingMessage;
  try {
    res = await nodeGet(url, headers, signal);
  } catch (e) {
    const err = errorLike(e);
    if (signal?.aborted || err.name === 'AbortError' || err.code === 'ABORTED') throw abortError();
    const cause = err.cause ? errorLike(err.cause) : undefined;
    const code = err.code || cause?.code || err.name || e;
    throw downloadError('DOWNLOAD_NETWORK', `下载中断（${code}）`, true);
  }
  const contentLength = Number(res.headers['content-length']) || 0;
  const contentRange = String(res.headers['content-range'] || '');
  const contentEncoding = String(res.headers['content-encoding'] || '');
  const status = res.statusCode || 0;
  if (status === 416) {
    try {
      res.resume();
    } catch {}
    const plan = planDownload({ partBytes, status: 416, contentRange, contentLength, contentEncoding });
    if (plan.mode === 'complete') {
      await rename(part, dest);
      const st = await stat(dest);
      return { path: dest, bytes: st.size, resumed: true };
    }
    await rm(part, { force: true });
    throw downloadError('DOWNLOAD_RANGE', `下载续传范围无效（已有 ${partBytes} 字节），将重新下载`, true);
  }
  if (status < 200 || status >= 300) {
    try {
      res.resume();
    } catch {}
    throw downloadError('DOWNLOAD', `下载失败 HTTP ${status}`, RETRYABLE_STATUS.has(status));
  }
  const plan = planDownload({ partBytes, status, contentRange, contentLength, contentEncoding });
  if (plan.mode === 'reject') {
    try {
      res.resume();
    } catch {}
    if (/^(bad-content-range|range-mismatch|length-mismatch|range-out-of-bounds)$/.test(String(plan.reason || ''))) {
      // 服务端返回的分片与本地 .part 对不上：丢弃 .part 从头再来
      await rm(part, { force: true });
    }
    throw downloadError('DOWNLOAD_RANGE', `下载响应异常（${plan.reason}）`, Boolean(plan.retryable));
  }
  const append = plan.mode === 'append';
  const encoded = Boolean(contentEncoding && contentEncoding !== 'identity');
  // Content-Encoding 会改变落盘字节数口径；编码响应不做 content-length 强校验。
  const total = encoded ? 0 : Number(plan.total) || 0;
  let got = append ? partBytes : 0;
  onProgress?.({ got, total });
  // 逐块显式写入并等待落盘：连接中断时已收到的字节一定在 .part 里（能被下次 Range 续传），
  // 不会像 pipeline 那样在源流报错时被立即 destroy 丢掉写缓冲。
  const fh = await open(part, append ? 'a' : 'w');
  try {
    for await (const chunk of res) {
      if (signal?.aborted) throw abortError();
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      await fh.write(buf);
      got += buf.length;
      onProgress?.({ got, total });
    }
  } catch (e) {
    const err = errorLike(e);
    if (signal?.aborted || err.name === 'AbortError' || err.code === 'ABORTED') throw abortError();
    throw downloadError('DOWNLOAD_INTERRUPTED', `下载中断（已保存 ${got} 字节，可续传）：${err.code || err.message || e}`, true);
  } finally {
    await fh.close().catch(() => {});
  }
  if (total > 0 && got !== total) {
    throw downloadError('DOWNLOAD_INCOMPLETE', `下载不完整：期望 ${total} 字节，实际 ${got} 字节（已保留 .part 可续传）`, true);
  }
  const st = await stat(part).catch(() => null);
  const size = st ? st.size : 0;
  if (total > 0 && size !== total) {
    throw downloadError('DOWNLOAD_INCOMPLETE', `下载不完整：期望 ${total} 字节，实际 ${size} 字节（已保留 .part 可续传）`, true);
  }
  if (size <= 0) {
    await rm(part, { force: true });
    throw downloadError('DOWNLOAD_EMPTY', '下载到的文件为空', false);
  }
  await rename(part, dest);
  const out = await stat(dest);
  return { path: dest, bytes: out.size, resumed: append };
}

export interface DownloadToOpts extends BiliCallOpts {
  onProgress?: ((progress: { got: number; total: number }) => void) | undefined;
  retries?: number | undefined;
  retryDelayMs?: number | undefined;
}

/**
 * 下载到 dest：先写 `<dest>.part`，完成后校验长度再 rename；已有完整文件在失败时不会被覆盖。
 * 有 `.part` 时带 Range 续传（仅服务端回 206 才续，200 则重下）；中断/长度不符会自动退避重试（默认 2 次）。
 * signal abort 会立刻抛 AbortError 并保留 .part，不重试。
 */
export async function downloadTo(url: string, dest: string, { onProgress, signal, retries = 2, retryDelayMs = 400 }: DownloadToOpts = {}): Promise<DownloadResult> {
  const { mkdir } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  throwIfAborted(signal);
  await mkdir(dirname(dest), { recursive: true });
  const part = partPath(dest);
  const maxAttempts = Math.max(1, Math.trunc(Number(retries) || 0) + 1);
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    throwIfAborted(signal);
    try {
      return await downloadAttempt(url, { dest, part, onProgress, signal });
    } catch (e) {
      const err = errorLike(e);
      if (signal?.aborted || err.name === 'AbortError' || err.code === 'ABORTED') throw abortError();
      lastErr = e;
      if (!isRetryableDownloadError(e) || attempt >= maxAttempts) break;
      await sleep(Math.max(0, Number(retryDelayMs) || 0) * attempt, signal);
    }
  }
  throw lastErr;
}

export const PLAYER_URL = (view: BiliView, page?: number): string => `https://www.bilibili.com/video/${view.bvid}${page && page > 1 ? `?p=${page}` : ''}`;
