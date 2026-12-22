/** Settings endpoints: validated settings patches and the YouTube connectivity probe. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../../library/store.js';
import * as yt from '../../media/youtube.js';
import { HTTP_WRITABLE_SETTINGS } from '../../settings/settings.js';
import { withTempYoutubeCookies } from '../../settings/cookie-files.js';
import { loadSettings, saveSettings, readSecrets } from '../../runtime/state.js';
import { invalidateEnvironmentCache } from '../../runtime/environment.js';
import { invalidateBiliLoginCache } from '../../runtime/account.js';
import { validateSettingsPatch } from '../../settings/validate.js';
import { json, readBody } from '../http.js';

export async function ytTest({ req, res, url, settings: currentSettings, ctx }) {
  const body = await readBody(req);
  // Explicit body.proxy always wins. Otherwise a probe for other sites (platform: 'generic') uses
  // genericProxy → youtubeProxy → auto-detection, matching ingestSiteSettings(); a plain YouTube
  // probe keeps youtubeProxy → auto-detection (and never sends the generic-specific proxy).
  const explicit = String(body.proxy ?? '').trim();
  const isGeneric = body.platform === 'generic';
  const configured = isGeneric
    ? String(currentSettings.genericProxy || '').trim() || currentSettings.youtubeProxy || (await yt.resolveProxy(currentSettings))
    : currentSettings.youtubeProxy || (await yt.resolveProxy(currentSettings));
  const proxy = explicit || configured;
  try {
    const v = await yt.ytdlpVersion(proxy);
    if (!v.ok) {
      json(res, 200, { ok: true, value: { ok: false, proxy, message: `yt-dlp 不可用：${v.error || '未安装'}` } });
      return;
    }
    const outDir = join(store.DATA_ROOT, '.yt-test');
    await fs.mkdir(outDir, { recursive: true });
    const t0 = Date.now();
    const { youtube } = await readSecrets();
    const info = await withTempYoutubeCookies(store.DATA_ROOT, youtube.content, (cookiesFile) =>
      yt.getMeta('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { proxy, cookies: cookiesFile, outDir })
    );
    await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
    json(res, 200, { ok: true, value: { ok: true, proxy, ms: Date.now() - t0, title: info.title, duration: info.duration } });
  } catch (e) {
    json(res, 200, { ok: true, value: { ok: false, proxy, message: String(e?.message || e).slice(0, 400), code: e?.code || 'ERROR' } });
  }
}

export async function settings({ req, res, url, settings: currentSettings, ctx }) {
  const body = await readBody(req);
  const rejected = Object.keys(body).filter((k) => !HTTP_WRITABLE_SETTINGS.includes(k));
  if (rejected.length) {
    json(res, 400, { ok: false, error: `不支持的设置项（登录 Cookie 请用扫码或专用导入接口）：${rejected.join(', ')}`, code: 'BAD_SETTING' });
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
      genericProxy: next.genericProxy || '',
      genericMaxHeight: next.genericMaxHeight || 720,
      asrModel: next.asrModel,
      language: next.language,
      keepMedia: next.keepMedia,
      provider: next.provider,
      model: next.model,
    },
  });
}
