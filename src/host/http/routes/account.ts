/** Account endpoints: Bilibili QR/SESSDATA login, logout, YouTube cookies, and the account snapshot. */
import * as bili from '../../media/bili.ts';
import { renderQr } from '../../media/qr.ts';
import { accountInfo, invalidateBiliLoginCache } from '../../runtime/account.ts';
import { settingsStore, saveSettings } from '../../runtime/state.ts';
import { errorLike } from '../../shared/errors.ts';
import { json, readBody } from '../http.ts';
import type { RouteContext } from '../http.ts';

export async function account({ res, settings }: RouteContext) {
  json(res, 200, { ok: true, value: await accountInfo(settings) });
}

export async function youtubeCookies({ req, res }: RouteContext) {
  const body = await readBody(req);
  const content = String(body['content'] ?? '');
  const clearFirst = Boolean(body['clear']);
  if (clearFirst) {
    const r = await settingsStore.clearYoutubeCookies();
    json(res, 200, { ok: true, value: { configured: false, deleted: r.deleted } });
    return;
  }
  if (content.length < 20) {
    json(res, 400, { ok: false, error: 'cookies 内容太短。请优先在「设置 → YouTube」一键从浏览器读取；仍不行再粘贴 Netscape cookies.txt 全文' });
    return;
  }
  if (!/# Netscape HTTP Cookie File/i.test(content) && !/\tyoutube\.com\t/i.test(content)) {
    json(res, 400, {
      ok: false,
      error: '这看起来不是 YouTube 的 Netscape cookies.txt 文件（需带 # Netscape HTTP Cookie File 头）。请优先在「设置 → YouTube」一键从浏览器读取，仍不行再手动粘贴',
    });
    return;
  }
  const cookieRows = content
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('\t'))
    .map((l) => l.split('\t'));
  const validRows = cookieRows.filter((c) => c.length >= 7 && /(^|\.)(youtube\.com|google\.com)$/.test(c[0] ?? ''));
  if (!validRows.length) {
    json(res, 400, {
      ok: false,
      error: 'cookies.txt 里没有找到 youtube.com / google.com 的 7 列 Netscape Cookie 行。请优先在「设置 → YouTube」一键从浏览器读取，仍不行再手动粘贴',
    });
    return;
  }
  await settingsStore.setYoutubeCookies(content);
  json(res, 200, { ok: true, value: { configured: true, storage: 'dsh-credentials', bytes: Buffer.byteLength(content, 'utf8') } });
}

export async function biliLogout({ res }: RouteContext) {
  await settingsStore.clearBilibiliCookie();
  await saveSettings({ biliUid: '', biliUname: '' });
  invalidateBiliLoginCache();
  json(res, 200, { ok: true, value: { hasCookie: false } });
}

export async function biliSessdata({ req, res }: RouteContext) {
  const body = await readBody(req);
  const raw = String(body['cookie'] ?? '').trim();
  if (!raw) {
    json(res, 400, { ok: false, error: 'SESSDATA 不能为空' });
    return;
  }
  if (/[;\s]/.test(raw) || (raw.includes('=') && !/^SESSDATA=[^;\s]+$/.test(raw))) {
    json(res, 400, { ok: false, error: '只粘贴 SESSDATA 一个值，不要粘贴整段 Cookie' });
    return;
  }
  const cookie = raw.includes('=') ? raw : `SESSDATA=${raw}`;
  let info: Awaited<ReturnType<typeof bili.getLoginInfo>> | null = null;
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
}

export async function biliQr({ res }: RouteContext) {
  try {
    const q = await bili.qrGenerate();
    // Pure-JS QR rendering (uqr) — no Python / qrcode package required.
    const { dataUrl, ascii } = renderQr(q.url);
    json(res, 200, { ok: true, value: { key: q.key, url: q.url, dataUrl, ascii } });
  } catch (e: unknown) {
    json(res, 200, { ok: false, error: String(errorLike(e).message || e), code: errorLike(e).code || 'ERROR' });
  }
}

export async function biliQrPoll({ req, res }: RouteContext) {
  const body = await readBody(req);
  try {
    const r = await bili.qrPoll(String(body['key'] ?? ''));
    if (r.state === 'ok') {
      let uid = r.userId || '';
      let uname = '';
      try {
        const info = await bili.getLoginInfo(r.cookie || '');
        if (info.loggedIn) {
          uid = String(info.mid || uid);
          uname = info.uname || '';
        }
      } catch {}
      await settingsStore.setBilibiliCookie(r.cookie || '', { uid, uname });
      await saveSettings({ biliUid: uid, biliUname: uname });
      invalidateBiliLoginCache();
      json(res, 200, { ok: true, value: { state: 'ok', userId: r.userId || '' } });
    } else {
      json(res, 200, { ok: true, value: { state: r.state, message: 'message' in r ? r.message || '' : '' } });
    }
  } catch (e: unknown) {
    json(res, 200, { ok: false, error: String(errorLike(e).message || e), code: errorLike(e).code || 'ERROR' });
  }
}

/** POST /site-cookies { host, content?, clear? } — store/clear generic-site cookies in DSH credentials. */
export async function siteCookies({ req, res }: RouteContext) {
  const body = await readBody(req);
  const host = String(body['host'] ?? '')
    .trim()
    .toLowerCase();
  if (!host || !/^[a-z0-9.-]+$/.test(host) || host.length > 253) {
    json(res, 400, { ok: false, error: 'bad host' });
    return;
  }
  if (body['clear'] === true || String(body['content'] ?? '') === '') {
    const r = await settingsStore.clearSiteCookies(host);
    json(res, 200, { ok: true, value: { host, configured: false, deleted: r.deleted } });
    return;
  }
  const content = String(body['content'] ?? '');
  if (content.length < 20) {
    json(res, 400, { ok: false, error: 'cookies 内容太短' });
    return;
  }
  if (!/# Netscape HTTP Cookie File/i.test(content)) {
    json(res, 400, { ok: false, error: '需要 Netscape cookies.txt 格式（带 # Netscape HTTP Cookie File 头）' });
    return;
  }
  await settingsStore.setSiteCookies(host, content);
  json(res, 200, { ok: true, value: { host, configured: true, storage: 'dsh-credentials', bytes: Buffer.byteLength(content, 'utf8') } });
}
