/** Settings endpoints: validated settings patches and the YouTube connectivity probe. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../../library/store.ts';
import * as yt from '../../media/youtube.ts';
import { HTTP_WRITABLE_SETTINGS, youtubeCookieSource } from '../../settings/settings.ts';
import { withTempYoutubeCookies } from '../../settings/cookie-files.ts';
import { loadSettings, saveSettings, readSecrets } from '../../runtime/state.ts';
import { invalidateEnvironmentCache } from '../../runtime/environment.ts';
import { invalidateBiliLoginCache } from '../../runtime/account.ts';
import { validateSettingsPatch, YOUTUBE_BROWSER_CHOICES } from '../../settings/validate.ts';
import { json, readBody } from '../http.ts';
import type { RouteContext } from '../http.ts';
import { errorLike } from '../../shared/errors.ts';

export async function ytTest({ req, res, settings: currentSettings }: RouteContext) {
  const body = await readBody(req);
  // Explicit body.browser wins for this probe; otherwise use the saved choice. Invalid → 400.
  const requestedBrowser = body['browser'] !== undefined && body['browser'] !== null ? body['browser'] : currentSettings.youtubeBrowser || '';
  if (typeof requestedBrowser !== 'string' || (requestedBrowser !== '' && !YOUTUBE_BROWSER_CHOICES.includes(requestedBrowser))) {
    json(res, 400, { ok: false, error: `youtubeBrowser 不支持：${String(requestedBrowser)}`, code: 'BAD_SETTING' });
    return;
  }
  const browser = requestedBrowser;
  // Explicit body.proxy always wins. Otherwise a probe for other sites (platform: 'generic') uses
  // genericProxy → youtubeProxy → auto-detection, matching ingestSiteSettings(); a plain YouTube
  // probe keeps youtubeProxy → auto-detection (and never sends the generic-specific proxy).
  const explicit = String(body['proxy'] ?? '').trim();
  const isGeneric = body['platform'] === 'generic';
  const configured = isGeneric
    ? String(currentSettings.genericProxy || '').trim() || currentSettings.youtubeProxy || (await yt.resolveProxy(currentSettings))
    : currentSettings.youtubeProxy || (await yt.resolveProxy(currentSettings));
  const proxy = explicit || configured;
  let mode: 'cookies' | 'browser' | 'none' = browser ? 'browser' : 'none';
  try {
    const v = await yt.ytdlpVersion(proxy);
    if (!v.ok) {
      json(res, 200, { ok: true, value: { ok: false, proxy, browser, mode, message: `yt-dlp 不可用：${v.error || '未安装'}` } });
      return;
    }
    const outDir = join(store.DATA_ROOT, '.yt-test');
    await fs.mkdir(outDir, { recursive: true });
    const t0 = Date.now();
    const { youtube } = await readSecrets();
    const source = youtubeCookieSource(currentSettings, { youtube });
    mode = source.cookiesContent ? 'cookies' : browser ? 'browser' : 'none';
    // Cookies file (when present) wins inside netArgs; browser is still forwarded for the probe.
    const info = await withTempYoutubeCookies(store.DATA_ROOT, source.cookiesContent, (cookiesFile) =>
      yt.getMeta('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { proxy, cookies: cookiesFile, browser, outDir })
    );
    await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
    json(res, 200, {
      ok: true,
      value: { ok: true, proxy, browser, mode, ms: Date.now() - t0, title: info.title, duration: info.duration },
    });
  } catch (e: unknown) {
    json(res, 200, { ok: true, value: { ok: false, proxy, browser, mode, message: String(errorLike(e).message || e).slice(0, 400), code: errorLike(e).code || 'ERROR' } });
  }
}

export async function settings({ req, res }: RouteContext) {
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
  await saveSettings(body as Parameters<typeof saveSettings>[0]);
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
      youtubeBrowser: next.youtubeBrowser || '',
      genericProxy: next.genericProxy || '',
      genericMaxHeight: next.genericMaxHeight || 720,
      perSite: next.perSite || {},
      asrModel: next.asrModel,
      language: next.language,
      keepMedia: next.keepMedia,
      provider: next.provider,
      model: next.model,
      embeddingProvider: next.embeddingProvider || 'ollama',
      embeddingBaseUrl: next.embeddingBaseUrl || '',
      embeddingModel: next.embeddingModel || '',
    },
  });
}
