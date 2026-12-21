/** Account endpoints: Bilibili QR/SESSDATA login, logout, YouTube cookies, and the account snapshot. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as bili from '../../media/bili.js';
import { defaultPython, run } from '../../media/exec.js';
import * as store from '../../library/store.js';
import { accountInfo, invalidateBiliLoginCache } from '../../runtime/account.js';
import { settingsStore, saveSettings } from '../../runtime/state.js';
import { json, readBody } from '../http.js';

export async function account({ req, res, url, settings, ctx }) {
  json(res, 200, { ok: true, value: await accountInfo(settings) });
  return;
}

export async function youtubeCookies({ req, res, url, settings, ctx }) {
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

export async function biliLogout({ req, res, url, settings, ctx }) {
  await settingsStore.clearBilibiliCookie();
  await saveSettings({ biliUid: '', biliUname: '' });
  invalidateBiliLoginCache();
  json(res, 200, { ok: true, value: { hasCookie: false } });
  return;
}

export async function biliSessdata({ req, res, url, settings, ctx }) {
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

export async function biliQr({ req, res, url, settings, ctx }) {
  try {
    const q = await bili.qrGenerate();
    // Render QR locally with Python qrcode -> data URL; fall back to URL only.
    const py = defaultPython();
    const outFile = join(store.DATA_ROOT, '.qr-render.json');
    await store.ensureRoot();
    await run(py, [join(import.meta.dirname, '..', '..', '..', '..', 'python', 'qr_svg.py'), '--url', q.url, '--out', outFile], { timeoutMs: 20000 });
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

export async function biliQrPoll({ req, res, url, settings, ctx }) {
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
