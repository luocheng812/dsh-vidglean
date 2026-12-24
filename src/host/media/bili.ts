/** Bilibili public web-API client for dsh-vidglean (no external deps). */
import { createHash } from 'node:crypto';
import * as http from 'node:http';
import * as https from 'node:https';
import { abortError, throwIfAborted } from '../shared/abort.ts';

const API = 'https://api.bilibili.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MIXIN_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51,
  30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

export const BiliError = class extends Error {
  code: any;
  retryable: boolean;
  constructor(code: any, message: any) {
    super(message);
    this.name = 'BiliError';
    this.code = code;
    /** 下载类错误是否可重试（网络中断/5xx/长度不符）；abort 永不重试。 */
    this.retryable = false;
  }
};

function cookieHeader(cookie: any) {
  const c = String(cookie ?? '').trim();
  if (!c) return '';
  return c.includes('=') ? c : `SESSDATA=${c}`;
}

/** @param {string} url @param {{ cookie?: string, method?: string, timeoutMs?: number, signal?: AbortSignal }} [opts] */
async function api(url: any, { cookie = '', method = 'GET', timeoutMs = 20000, signal }: any = {}) {
  throwIfAborted(signal);
  const headers: any = { 'user-agent': UA, referer: 'https://www.bilibili.com/', origin: 'https://www.bilibili.com' };
  const ck = cookieHeader(cookie);
  if (ck) headers.cookie = ck;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const onAbort = () => ac.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  let res;
  try {
    // Keep the timeout + caller signal wired for the whole request, including res.json():
    // previously the timer/listener was cleared as soon as headers arrived, so a stalled
    // response body could hang the task forever and ignore cancellation.
    res = await fetch(url, { method, headers, signal: ac.signal });
    if (!res.ok) throw new BiliError(`HTTP_${res.status}`, `B 站接口 HTTP ${res.status}`);
    try {
      return await res.json();
    } catch {
      if (signal?.aborted || ac.signal.aborted) throw signal?.aborted ? abortError() : new BiliError('TIMEOUT', 'B 站接口读取响应超时');
      throw new BiliError('BAD_RESPONSE', 'B 站返回的不是 JSON');
    }
  } catch (e: any) {
    if (e instanceof BiliError) throw e;
    if (signal?.aborted) throw abortError();
    if (ac.signal.aborted) {
      if (signal?.aborted) throw abortError();
      throw new BiliError('TIMEOUT', 'B 站接口读取响应超时');
    }
    throw new BiliError('NETWORK', `连不上 B 站（${e?.cause?.code || e?.name || e}）`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/* ---------- input parsing ---------- */
export function extractBvid(text: any) {
  const s = String(text ?? '');
  const m = s.match(/BV[0-9A-Za-z]{10}/);
  if (m) return m[0];
  const av = s.match(/(?:^|[^0-9a-zA-Z])av(\d{1,12})/i);
  if (av) return { aid: Number(av[1]) };
  return null;
}
export function extractPage(text: any) {
  const m = String(text ?? '').match(/[?&]p=(\d+)/);
  return m ? Number(m[1]) : 1;
}

/** @param {string} input @param {{ cookie?: string, timeoutMs?: number, signal?: AbortSignal }} [opts] */
export async function resolveInput(input: any, { cookie: _cookie = '', timeoutMs: _timeoutMs = 20000, signal }: any = {}) {
  throwIfAborted(signal);
  const raw = String(input ?? '').trim();
  if (!raw) throw new BiliError('BAD_INPUT', '请提供 B 站视频链接或 BV 号');
  const direct = extractBvid(raw);
  if (direct) return typeof direct === 'string' ? { bvid: direct, page: extractPage(raw) } : { ...direct, page: extractPage(raw) };
  const short = raw.match(/https?:\/\/(?:b23\.tv|bili2233\.cn)\/[0-9A-Za-z]+/);
  if (short) {
    const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
    const r = await fetch(short[0], { redirect: 'manual', headers, ...(signal ? { signal } : {}) });
    const loc = r.headers.get('location') || '';
    const got = extractBvid(loc);
    if (!got) throw new BiliError('BAD_INPUT', '短链接没有解析出 BV 号');
    return typeof got === 'string' ? { bvid: got, page: extractPage(loc) || extractPage(raw) } : { ...got, page: extractPage(loc) || extractPage(raw) };
  }
  throw new BiliError('BAD_INPUT', '不是可识别的 B 站视频链接或 BV 号');
}

/* ---------- metadata ---------- */
/** @param {any} ref @param {{ cookie?: string, signal?: AbortSignal }} [opts] */
export async function getView(ref: any, { cookie = '', signal }: any = {}) {
  const q = ref.bvid ? `bvid=${ref.bvid}` : `aid=${ref.aid}`;
  const j = await api(`${API}/x/web-interface/view?${q}`, { cookie, signal });
  if (j.code !== 0) {
    if (j.code === -404) throw new BiliError('NOT_FOUND', '视频不存在或已删除');
    if (j.code === -403) throw new BiliError('FORBIDDEN', '视频不可见（可能是私有、地区限制或需登录）');
    if (j.code === -352) throw new BiliError('RISK', 'B 站风控拦截（-352），稍后再试或配置 SESSDATA');
    throw new BiliError(`API_${j.code}`, `B 站返回 ${j.code}：${j.message || '未知错误'}`);
  }
  return j.data;
}

export function pickPage(view: any, page: any = 1) {
  const pages = Array.isArray(view.pages) && view.pages.length ? view.pages : [{ page: 1, cid: view.cid, part: view.title, duration: view.duration }];
  const n = Number(page) || 1;
  const hit = pages.find((p: any) => Number(p.page) === n);
  if (!hit) throw new BiliError('BAD_PAGE', `这个视频没有第 ${n} P（共 ${pages.length} P）`);
  return hit;
}

/* ---------- WBI + subtitle ---------- */
let wbiCache: { mixin: string; at: number } | null = null;
export async function wbiMixin(cookie: any = '') {
  if (wbiCache && Date.now() - wbiCache.at < 30 * 60_000) return wbiCache.mixin;
  const j = await api(`${API}/x/web-interface/nav`, { cookie });
  const img = j?.data?.wbi_img?.img_url || '';
  const sub = j?.data?.wbi_img?.sub_url || '';
  const pick = (u: any) => u.split('/').pop()?.split('.')[0] || '';
  const raw = pick(img) + pick(sub);
  if (raw.length < 32) throw new BiliError('WBI', '拿不到 WBI 签名密钥');
  const mixin = MIXIN_TABLE.map((i: any) => raw[i] || '')
    .join('')
    .slice(0, 32);
  wbiCache = { mixin, at: Date.now() };
  return mixin;
}
export function signWbi(params: any, mixin: any) {
  const wts = Math.floor(Date.now() / 1000);
  const all = { ...params, wts };
  const query = Object.keys(all)
    .sort()
    .map((k: any) => {
      const v = String(all[k] ?? '').replace(/[!'()*]/g, '');
      return `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    })
    .join('&');
  const wRid = createHash('md5')
    .update(query + mixin)
    .digest('hex');
  return `${query}&w_rid=${wRid}`;
}

/** @param {any} view @param {number} cid @param {{ cookie?: string, signal?: AbortSignal }} [opts] */
export async function getSubtitleList(view: any, cid: any, { cookie = '', signal }: any = {}) {
  throwIfAborted(signal);
  const attempts: any[][] = [];
  try {
    const mixin = await wbiMixin(cookie);
    const q = signWbi({ bvid: view.bvid, aid: view.aid, cid }, mixin);
    const j = await api(`${API}/x/player/wbi/v2?${q}`, { cookie, signal });
    if (j.code === 0 && Array.isArray(j.data?.subtitle?.subtitles)) attempts.push(j.data.subtitle.subtitles);
  } catch (e: any) {
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
    /* fall through */
  }
  try {
    const j = await api(`${API}/x/player/v2?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}`, { cookie, signal });
    if (j.code === 0 && Array.isArray(j.data?.subtitle?.subtitles)) attempts.push(j.data.subtitle.subtitles);
  } catch (e: any) {
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
    /* fall through */
  }
  const all = attempts.flat();
  const usable = all.filter((s: any) => s && typeof s.subtitle_url === 'string' && s.subtitle_url);
  const rank = (s: any) => {
    const lan = String(s.lan || '').toLowerCase();
    const doc = `${s.lan_doc || ''} ${lan}`;
    let score = 0;
    if (lan.startsWith('ai-zh') || /中文.*自动|中文.*AI/i.test(doc)) score += 100;
    if (lan === 'zh-CN' || lan === 'zh-Hans') score += 90;
    if (lan.startsWith('zh')) score += 60;
    if (/auto|自动|ai/i.test(doc)) score += 10;
    return score;
  };
  usable.sort((a: any, b: any) => rank(b) - rank(a));
  return usable.map((s: any) => ({ lan: s.lan, lanDoc: s.lan_doc || s.lan, url: s.subtitle_url.startsWith('//') ? `https:${s.subtitle_url}` : s.subtitle_url }));
}

/** @param {{ url: string, lan?: string, lanDoc?: string }} item @param {{ signal?: AbortSignal }} [opts] */
export async function fetchSubtitleSegments(item: any, { signal }: any = {}) {
  const j = await api(item.url, { signal });
  const body = Array.isArray(j.body) ? j.body : [];
  const segments = body
    .map((b: any) => ({
      start: Number(b.from ?? b.start ?? 0),
      end: Number(b.to ?? b.end ?? 0),
      text: String(b.content ?? b.text ?? '')
        .replace(/\r/g, '')
        .trim(),
    }))
    .filter((s: any) => s.text);
  return { segments, meta: { lan: item.lan, lanDoc: item.lanDoc } };
}

/* ---------- playurl ---------- */
/** @param {any} view @param {number} cid @param {{ cookie?: string, qn?: number, signal?: AbortSignal }} [opts] */
export async function getDash(view: any, cid: any, { cookie = '', qn = 80, signal }: any = {}) {
  const j = await api(`${API}/x/player/playurl?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}&qn=${qn}&fnval=4048&fnver=0&fourk=1`, { cookie, signal });
  if (j.code !== 0 || !j.data?.dash) throw new BiliError('PLAYURL', `拿不到播放流（${j.code} ${j.message || ''}）`);
  const dash = j.data.dash;
  const videos = (dash.video || []).filter((v: any) => v.baseUrl);
  const audios = (dash.audio || []).filter((a: any) => a.baseUrl);
  if (!audios.length) throw new BiliError('NO_AUDIO', '这个视频没有可用音轨');
  // prefer AVC + highest resolution for broad compatibility; fall back to any
  const avc = videos.filter((v: any) => String(v.codecs || '').startsWith('avc'));
  const pool = avc.length ? avc : videos;
  const sorted = [...pool].sort((a: any, b: any) => (b.id || 0) - (a.id || 0) || (b.bandwidth || 0) - (a.bandwidth || 0));
  const audio = [...audios].sort((a: any, b: any) => (b.bandwidth || 0) - (a.bandwidth || 0))[0];
  return {
    video: sorted[0]
      ? {
          id: sorted[0].id,
          width: sorted[0].width,
          height: sorted[0].height,
          codecs: sorted[0].codecs,
          mime: sorted[0].mimeType || sorted[0].mime_type,
          url: sorted[0].baseUrl,
          backupUrls: sorted[0].backupUrl || sorted[0].backup_url || [],
        }
      : null,
    audio: { id: audio.id, codecs: audio.codecs, mime: audio.mimeType || audio.mime_type, url: audio.baseUrl, backupUrls: audio.backupUrl || audio.backup_url || [] },
    duration: j.data.dash.duration || view.duration,
  };
}

/**
 * durl 回退：部分视频/画质拿不到 DASH（data.dash 缺失或没有音轨），改用 fnval=1 的单文件 FLV/MP4（含音视频）。
 * durl.length > 1 时（旧版/超长分 P 等）返回完整的有序分段列表（parts），由 ingest-bili 逐段下载后拼接。
 * @param {any} view
 * @param {number} cid
 * @param {{ cookie?: string, qn?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ url: string, backupUrls: string[], size: number, length: number, quality: number, format: string, duration: number, parts: { url: string, backupUrls: string[], size: number, length: number }[] }>}
 */
export async function getDurl(view: any, cid: any, { cookie = '', qn = 80, signal }: any = {}) {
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
 * @param {any} data playurl 响应的 data
 * @param {{ duration?: number }} [view]
 */
export function pickDurl(data: any, view: any = {}) {
  const list = Array.isArray(data?.durl) ? data.durl : [];
  const hasUrl = (u: any) => typeof u === 'string' && u.length > 0;
  /** @type {{ url: string, backupUrls: string[], size: number, length: number }[]} */
  const parts: Array<{ url: string; backupUrls: string[]; size: number; length: number }> = [];
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    const backups = Array.isArray(d?.backup_url) ? d.backup_url.filter(hasUrl) : [];
    const url = hasUrl(d?.url) ? d.url : backups[0];
    if (!url) {
      throw new BiliError('NO_DURL', list.length > 1 ? `durl 分段不完整（第 ${i + 1}/${list.length} 段没有可用地址）` : '这个视频没有可用的单文件播放流（durl）');
    }
    parts.push({ url, backupUrls: backups.filter((u: any) => u !== url), size: Number(d.size) || 0, length: Number(d.length) || 0 });
  }
  if (!parts.length) throw new BiliError('NO_DURL', '这个视频没有可用的单文件播放流（durl）');
  const first = parts[0]!;
  return {
    url: first.url,
    backupUrls: first.backupUrls,
    size: parts.reduce((n: any, p: any) => n + p.size, 0),
    length: parts.reduce((n: any, p: any) => n + p.length, 0),
    quality: Number(data?.quality) || 0,
    format: String(data?.format || 'mp4'),
    duration: Math.round((Number(data?.timelength) || 0) / 1000) || Number(view?.duration) || 0,
    parts,
  };
}

/* ---------- QR login (web passport, unofficial) ---------- */
const PASSPORT = 'https://passport.bilibili.com/x/passport-login/web/qrcode';
const LOGIN_COOKIE_KEEP = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'];

export async function getLoginInfo(cookie: any = '') {
  if (!String(cookie || '').trim()) return { loggedIn: false };
  try {
    const j = await api(`${API}/x/web-interface/nav`, { cookie });
    const d = j?.data || {};
    return { loggedIn: Boolean(d.isLogin), uname: d.uname || '', mid: d.mid || 0, face: d.face || '', level: d.level_info?.current_level ?? null };
  } catch (e: any) {
    return { loggedIn: false, error: String(e?.message || e) };
  }
}

export async function qrGenerate() {
  const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
  const r = await fetch(`${PASSPORT}/generate`, { headers });
  if (!r.ok) throw new BiliError('QR_HTTP', `生成二维码失败：HTTP ${r.status}`);
  const j = await r.json();
  if (j.code !== 0 || !j.data?.url || !j.data?.qrcode_key) throw new BiliError('QR_GENERATE', `生成二维码失败：${j.message || j.code}`);
  return { url: j.data.url, key: j.data.qrcode_key };
}

export async function qrPoll(key: any) {
  const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
  const r = await fetch(`${PASSPORT}/poll?qrcode_key=${encodeURIComponent(key)}`, { headers });
  if (!r.ok) throw new BiliError('QR_HTTP', `轮询扫码状态失败：HTTP ${r.status}`);
  const j = await r.json();
  const code = j.data?.code;
  if (code === 86101) return { state: 'waiting', message: j.data?.message || '' };
  if (code === 86090) return { state: 'scanned', message: j.data?.message || '' };
  if (code === 86038) return { state: 'expired' };
  if (code !== 0) return { state: 'error', message: j.data?.message || j.message || String(code) };
  const cookies: Record<string, any> = {};
  let setCookies: any[] = [];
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
  if (!cookies['SESSDATA'] && j.data?.url) {
    try {
      const u = new URL(j.data.url);
      for (const k of LOGIN_COOKIE_KEEP) if (u.searchParams.get(k)) cookies[k] = u.searchParams.get(k);
    } catch {}
  }
  if (!cookies['SESSDATA']) throw new BiliError('QR_NO_COOKIE', '扫码成功但没拿到登录信息，请重试');
  const cookie = LOGIN_COOKIE_KEEP.filter((k: any) => cookies[k])
    .map((k: any) => `${k}=${cookies[k]}`)
    .join('; ');
  return { state: 'ok', cookie, userId: cookies['DedeUserID'] || '', cookies };
}

/* ---------- media download ---------- */
export const MEDIA_HEADERS = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
const DOWNLOAD_PART_SUFFIX = '.part';
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** 可续传的临时文件路径（与目标同目录，下载完成后原子 rename）。 */
export function partPath(dest: any) {
  return dest + DOWNLOAD_PART_SUFFIX;
}

/** @param {string} code @param {string} message @param {boolean} [retryable] */
function downloadError(code: any, message: any, retryable: any = false) {
  const e = new BiliError(code, message);
  e.retryable = retryable;
  return e;
}

/**
 * 纯函数：按已有 .part 字节数与响应头决定写入方式。
 * - 仅当带 Range 请求、服务端回 206、且 Content-Range 起点与本地 .part 对齐时才续传（append）；
 * - 200 表示服务端忽略 Range，必须从头重下（restart，truncate .part）；
 * - 416 且 part 大小等于远端总大小 → 视为此前已下完（complete）。
 * @param {{ partBytes?: number, status?: number, contentRange?: string | null, contentLength?: number, contentEncoding?: string | null }} [input]
 * @returns {{ mode: 'append' | 'restart' | 'complete' | 'reject', total?: number, retryable?: boolean, reason?: string }}
 */
export function planDownload({ partBytes = 0, status = 0, contentRange = '', contentLength = 0, contentEncoding = '' }: any = {}) {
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
export function isRetryableDownloadError(e: any) {
  if (!e) return false;
  if (e.name === 'AbortError' || e.code === 'ABORTED') return false;
  if (typeof e.retryable === 'boolean') return e.retryable;
  if (typeof e.code === 'string' && /^HTTP_\d+$/.test(e.code)) return RETRYABLE_STATUS.has(Number(e.code.slice(5)));
  const code = String(e.code || e.cause?.code || '');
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
  return /terminated|socket|other side closed|premature close|network|fetch failed|ECONNRESET|EPIPE/i.test(String(e.message || ''));
}

/** 可被 abort 打断的退避等待。 */
/** @param {number} ms @param {AbortSignal} [signal] @returns {Promise<void>} */
function sleep(ms: any, signal: any) {
  return new Promise((resolve: any, reject: any) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    if (!ms) {
      resolve(undefined);
      return;
    }
    /** @type {NodeJS.Timeout} */
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(undefined);
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 单次下载尝试：读取当前 .part 大小 →（必要时）带 Range 续传 → 校验总字节数 → rename 到 dest。
 * 失败时保留 .part，且绝不触碰已有 dest。
 * @param {string} url @param {{ dest: string, part: string, onProgress?: (progress: { got: number, total: number }) => void, signal?: AbortSignal }} opts
 */
/**
 * GET with node:http(s): follows up to 5 redirects and resolves with the final IncomingMessage.
 * Using node:http (not fetch) makes a truncated body surface as an error on every Node version:
 * Node 20's fetch ends the WHATWG body silently at EOF (done=true) after a dropped connection.
 * @param {string} url
 * @param {Record<string, string>} headers
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('node:http').IncomingMessage>}
 */
function nodeGet(url: any, headers: any, signal: any) {
  return new Promise((resolve: any, reject: any) => {
    let redirects = 0;
    /** @param {string} target */
    const go = (target: any) => {
      let u;
      try {
        u = new URL(target);
      } catch (e: any) {
        reject(e);
        return;
      }
      const mod = u.protocol === 'http:' ? http : https;
      /** @type {import('node:http').ClientRequest} */
      const req = mod.get(u, { headers }, (res: any) => {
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
      req.on('error', (e: any) => {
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
async function downloadAttempt(url: any, { dest, part, onProgress, signal }: any) {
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
  let res: any;
  try {
    res = await nodeGet(url, headers, signal);
  } catch (e: any) {
    if (signal?.aborted || e?.name === 'AbortError' || e?.code === 'ABORTED') throw abortError();
    const code = e?.code || e?.cause?.code || e?.name || e;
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
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      await fh.write(buf);
      got += buf.length;
      onProgress?.({ got, total });
    }
  } catch (e: any) {
    if (signal?.aborted || e?.name === 'AbortError' || e?.code === 'ABORTED') throw abortError();
    throw downloadError('DOWNLOAD_INTERRUPTED', `下载中断（已保存 ${got} 字节，可续传）：${e?.code || e?.message || e}`, true);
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

/**
 * 下载到 dest：先写 `<dest>.part`，完成后校验长度再 rename；已有完整文件在失败时不会被覆盖。
 * 有 `.part` 时带 Range 续传（仅服务端回 206 才续，200 则重下）；中断/长度不符会自动退避重试（默认 2 次）。
 * signal abort 会立刻抛 AbortError 并保留 .part，不重试。
 * @param {string} url
 * @param {string} dest
 * @param {{ onProgress?: (progress: { got: number, total: number }) => void, signal?: AbortSignal, retries?: number, retryDelayMs?: number }} [opts]
 */
export async function downloadTo(url: any, dest: any, { onProgress, signal, retries = 2, retryDelayMs = 400 }: any = {}) {
  const { mkdir } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  throwIfAborted(signal);
  await mkdir(dirname(dest), { recursive: true });
  const part = partPath(dest);
  const maxAttempts = Math.max(1, Math.trunc(Number(retries) || 0) + 1);
  /** @type {any} */
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    throwIfAborted(signal);
    try {
      return await downloadAttempt(url, { dest, part, onProgress, signal });
    } catch (e: any) {
      if (signal?.aborted || e?.name === 'AbortError' || e?.code === 'ABORTED') throw abortError();
      lastErr = e;
      if (!isRetryableDownloadError(e) || attempt >= maxAttempts) break;
      await sleep(Math.max(0, Number(retryDelayMs) || 0) * attempt, signal);
    }
  }
  throw lastErr;
}

export const PLAYER_URL = (view: any, page: any) => `https://www.bilibili.com/video/${view.bvid}${page && page > 1 ? `?p=${page}` : ''}`;
