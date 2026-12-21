/** Bilibili public web-API client for dsh-vidglean (no external deps). */
import { createHash } from 'node:crypto';
import { abortError, throwIfAborted } from '../shared/abort.js';

const API = 'https://api.bilibili.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MIXIN_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51,
  30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

export const BiliError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BiliError';
    this.code = code;
  }
};

function cookieHeader(cookie) {
  const c = String(cookie ?? '').trim();
  if (!c) return '';
  return c.includes('=') ? c : `SESSDATA=${c}`;
}

/** @param {string} url @param {{ cookie?: string, method?: string, timeoutMs?: number, signal?: AbortSignal }} [opts] */
async function api(url, { cookie = '', method = 'GET', timeoutMs = 20000, signal } = {}) {
  throwIfAborted(signal);
  const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/', origin: 'https://www.bilibili.com' };
  const ck = cookieHeader(cookie);
  if (ck) headers.cookie = ck;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const onAbort = () => ac.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  let res;
  try {
    res = await fetch(url, { method, headers, signal: ac.signal });
  } catch (e) {
    if (signal?.aborted) throw abortError();
    throw new BiliError('NETWORK', `连不上 B 站（${e?.cause?.code || e?.name || e}）`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
  if (!res.ok) throw new BiliError('HTTP_' + res.status, `B 站接口 HTTP ${res.status}`);
  let json;
  try {
    json = await res.json();
  } catch {
    throw new BiliError('BAD_RESPONSE', 'B 站返回的不是 JSON');
  }
  return json;
}

/* ---------- input parsing ---------- */
export function extractBvid(text) {
  const s = String(text ?? '');
  const m = s.match(/BV[0-9A-Za-z]{10}/);
  if (m) return m[0];
  const av = s.match(/(?:^|[^0-9a-zA-Z])av(\d{1,12})/i);
  if (av) return { aid: Number(av[1]) };
  return null;
}
export function extractPage(text) {
  const m = String(text ?? '').match(/[?&]p=(\d+)/);
  return m ? Number(m[1]) : 1;
}

/** @param {string} input @param {{ cookie?: string, timeoutMs?: number, signal?: AbortSignal }} [opts] */
export async function resolveInput(input, { cookie = '', timeoutMs = 20000, signal } = {}) {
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
export async function getView(ref, { cookie = '', signal } = {}) {
  const q = ref.bvid ? `bvid=${ref.bvid}` : `aid=${ref.aid}`;
  const j = await api(`${API}/x/web-interface/view?${q}`, { cookie, signal });
  if (j.code !== 0) {
    if (j.code === -404) throw new BiliError('NOT_FOUND', '视频不存在或已删除');
    if (j.code === -403) throw new BiliError('FORBIDDEN', '视频不可见（可能是私有、地区限制或需登录）');
    if (j.code === -352) throw new BiliError('RISK', 'B 站风控拦截（-352），稍后再试或配置 SESSDATA');
    throw new BiliError('API_' + j.code, `B 站返回 ${j.code}：${j.message || '未知错误'}`);
  }
  return j.data;
}

export function pickPage(view, page = 1) {
  const pages = Array.isArray(view.pages) && view.pages.length ? view.pages : [{ page: 1, cid: view.cid, part: view.title, duration: view.duration }];
  const n = Number(page) || 1;
  const hit = pages.find((p) => Number(p.page) === n);
  if (!hit) throw new BiliError('BAD_PAGE', `这个视频没有第 ${n} P（共 ${pages.length} P）`);
  return hit;
}

/* ---------- WBI + subtitle ---------- */
let wbiCache = null;
export async function wbiMixin(cookie = '') {
  if (wbiCache && Date.now() - wbiCache.at < 30 * 60_000) return wbiCache.mixin;
  const j = await api(`${API}/x/web-interface/nav`, { cookie });
  const img = j?.data?.wbi_img?.img_url || '';
  const sub = j?.data?.wbi_img?.sub_url || '';
  const pick = (u) => u.split('/').pop()?.split('.')[0] || '';
  const raw = pick(img) + pick(sub);
  if (raw.length < 32) throw new BiliError('WBI', '拿不到 WBI 签名密钥');
  const mixin = MIXIN_TABLE.map((i) => raw[i] || '')
    .join('')
    .slice(0, 32);
  wbiCache = { mixin, at: Date.now() };
  return mixin;
}
export function signWbi(params, mixin) {
  const wts = Math.floor(Date.now() / 1000);
  const all = { ...params, wts };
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

/** @param {any} view @param {number} cid @param {{ cookie?: string, signal?: AbortSignal }} [opts] */
export async function getSubtitleList(view, cid, { cookie = '', signal } = {}) {
  throwIfAborted(signal);
  const attempts = [];
  try {
    const mixin = await wbiMixin(cookie);
    const q = signWbi({ bvid: view.bvid, aid: view.aid, cid }, mixin);
    const j = await api(`${API}/x/player/wbi/v2?${q}`, { cookie, signal });
    if (j.code === 0 && Array.isArray(j.data?.subtitle?.subtitles)) attempts.push(j.data.subtitle.subtitles);
  } catch (e) {
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
    /* fall through */
  }
  try {
    const j = await api(`${API}/x/player/v2?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}`, { cookie, signal });
    if (j.code === 0 && Array.isArray(j.data?.subtitle?.subtitles)) attempts.push(j.data.subtitle.subtitles);
  } catch (e) {
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
    /* fall through */
  }
  const all = attempts.flat();
  const usable = all.filter((s) => s && typeof s.subtitle_url === 'string' && s.subtitle_url);
  const rank = (s) => {
    const lan = String(s.lan || '').toLowerCase();
    const doc = `${s.lan_doc || ''} ${lan}`;
    let score = 0;
    if (lan.startsWith('ai-zh') || /中文.*自动|中文.*AI/i.test(doc)) score += 100;
    if (lan === 'zh-CN' || lan === 'zh-Hans') score += 90;
    if (lan.startsWith('zh')) score += 60;
    if (/auto|自动|ai/i.test(doc)) score += 10;
    return score;
  };
  usable.sort((a, b) => rank(b) - rank(a));
  return usable.map((s) => ({ lan: s.lan, lanDoc: s.lan_doc || s.lan, url: s.subtitle_url.startsWith('//') ? 'https:' + s.subtitle_url : s.subtitle_url }));
}

/** @param {{ url: string, lan?: string, lanDoc?: string }} item @param {{ signal?: AbortSignal }} [opts] */
export async function fetchSubtitleSegments(item, { signal } = {}) {
  const j = await api(item.url, { signal });
  const body = Array.isArray(j.body) ? j.body : [];
  const segments = body
    .map((b) => ({
      start: Number(b.from ?? b.start ?? 0),
      end: Number(b.to ?? b.end ?? 0),
      text: String(b.content ?? b.text ?? '')
        .replace(/\r/g, '')
        .trim(),
    }))
    .filter((s) => s.text);
  return { segments, meta: { lan: item.lan, lanDoc: item.lanDoc } };
}

/* ---------- playurl ---------- */
/** @param {any} view @param {number} cid @param {{ cookie?: string, qn?: number, signal?: AbortSignal }} [opts] */
export async function getDash(view, cid, { cookie = '', qn = 80, signal } = {}) {
  const j = await api(`${API}/x/player/playurl?bvid=${view.bvid}&aid=${view.aid}&cid=${cid}&qn=${qn}&fnval=4048&fnver=0&fourk=1`, { cookie, signal });
  if (j.code !== 0 || !j.data?.dash) throw new BiliError('PLAYURL', `拿不到播放流（${j.code} ${j.message || ''}）`);
  const dash = j.data.dash;
  const videos = (dash.video || []).filter((v) => v.baseUrl);
  const audios = (dash.audio || []).filter((a) => a.baseUrl);
  if (!audios.length) throw new BiliError('NO_AUDIO', '这个视频没有可用音轨');
  // prefer AVC + highest resolution for broad compatibility; fall back to any
  const avc = videos.filter((v) => String(v.codecs || '').startsWith('avc'));
  const pool = avc.length ? avc : videos;
  const sorted = [...pool].sort((a, b) => (b.id || 0) - (a.id || 0) || (b.bandwidth || 0) - (a.bandwidth || 0));
  const audio = [...audios].sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0))[0];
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

/* ---------- QR login (web passport, unofficial) ---------- */
const PASSPORT = 'https://passport.bilibili.com/x/passport-login/web/qrcode';
const LOGIN_COOKIE_KEEP = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'];

export async function getLoginInfo(cookie = '') {
  if (!String(cookie || '').trim()) return { loggedIn: false };
  try {
    const j = await api(API + '/x/web-interface/nav', { cookie });
    const d = j?.data || {};
    return { loggedIn: Boolean(d.isLogin), uname: d.uname || '', mid: d.mid || 0, face: d.face || '', level: d.level_info?.current_level ?? null };
  } catch (e) {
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

export async function qrPoll(key) {
  const headers = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
  const r = await fetch(`${PASSPORT}/poll?qrcode_key=${encodeURIComponent(key)}`, { headers });
  if (!r.ok) throw new BiliError('QR_HTTP', `轮询扫码状态失败：HTTP ${r.status}`);
  const j = await r.json();
  const code = j.data?.code;
  if (code === 86101) return { state: 'waiting' };
  if (code === 86090) return { state: 'scanned' };
  if (code === 86038) return { state: 'expired' };
  if (code !== 0) return { state: 'error', message: j.data?.message || j.message || String(code) };
  const cookies = {};
  let setCookies = [];
  try {
    setCookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  } catch {
    setCookies = [];
  }
  for (const sc of setCookies) {
    const pair = String(sc).split(';')[0];
    const i = pair.indexOf('=');
    if (i < 0) continue;
    const name = pair.slice(0, i).trim();
    if (LOGIN_COOKIE_KEEP.includes(name)) cookies[name] = pair.slice(i + 1).trim();
  }
  if (!cookies.SESSDATA && j.data?.url) {
    try {
      const u = new URL(j.data.url);
      for (const k of LOGIN_COOKIE_KEEP) if (u.searchParams.get(k)) cookies[k] = u.searchParams.get(k);
    } catch {}
  }
  if (!cookies.SESSDATA) throw new BiliError('QR_NO_COOKIE', '扫码成功但没拿到登录信息，请重试');
  const cookie = LOGIN_COOKIE_KEEP.filter((k) => cookies[k])
    .map((k) => `${k}=${cookies[k]}`)
    .join('; ');
  return { state: 'ok', cookie, userId: cookies.DedeUserID || '', cookies };
}

export const MEDIA_HEADERS = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };

/** @param {string} url @param {string} dest @param {{ onProgress?: (progress: { got: number, total: number }) => void, signal?: AbortSignal }} [opts] */
export async function downloadTo(url, dest, { onProgress, signal } = {}) {
  const { createWriteStream } = await import('node:fs');
  const { mkdir, stat } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  const { Readable } = await import('node:stream');
  const { pipeline } = await import('node:stream/promises');
  await mkdir(dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: MEDIA_HEADERS, signal });
  if (!res.ok || !res.body) throw new BiliError('DOWNLOAD', `下载失败 HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0;
  // Node's web-stream typings are stricter than the runtime (both are WHATWG ReadableStream).
  const nodeStream = Readable.fromWeb(/** @type {any} */ (res.body));
  nodeStream.on('data', (c) => {
    got += c.length;
    onProgress?.({ got, total });
  });
  await pipeline(nodeStream, createWriteStream(dest));
  const st = await stat(dest);
  return { path: dest, bytes: st.size };
}

export const PLAYER_URL = (view, page) => `https://www.bilibili.com/video/${view.bvid}${page && page > 1 ? '?p=' + page : ''}`;
