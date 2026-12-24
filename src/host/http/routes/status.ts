/** GET /status, /library, /search — the read-mostly overview endpoints. */
import { currentRoute } from '../../ai/llm.ts';
import * as store from '../../library/store.ts';
import * as kb from '../../library/knowledge.ts';
import { VERSION } from '../../shared/version.ts';
import { environmentCached } from '../../runtime/environment.ts';
import { accountInfo } from '../../runtime/account.ts';
import { readSecrets } from '../../runtime/state.ts';
import { json } from '../http.ts';
import type { RouteContext } from '../http.ts';

export async function status({ res, url, settings, ctx }: RouteContext) {
  const fresh = url.searchParams.get('fresh') === '1';
  let envNow;
  try {
    envNow = await environmentCached(settings, { fresh });
  } catch {
    envNow = null;
  }
  let accNow;
  try {
    accNow = await accountInfo(settings, { fresh });
  } catch {
    accNow = null;
  }
  const secrets = await readSecrets();
  const hasCookie = Boolean(secrets.bilibili.cookie);
  const hasYoutubeCookies = Boolean(secrets.youtube.content);
  const biliLoggedIn = Boolean(accNow?.bilibili?.loggedIn);
  const biliTitle = biliLoggedIn
    ? `已登录${accNow?.bilibili?.uname ? ` ${accNow.bilibili.uname}` : accNow?.bilibili?.mid ? ` UID ${accNow.bilibili.mid}` : ''}`
    : hasCookie
      ? '登录已失效'
      : '未登录';
  const ytCookieOk = Boolean(hasYoutubeCookies);
  const ytTitle = ytCookieOk ? '已配置 cookies' : '未登录（多数公开视频可学）';
  json(res, 200, {
    ok: true,
    value: {
      version: VERSION,
      model: currentRoute(ctx, settings),
      settings: {
        hasCookie,
        hasYoutubeCookies,
        youtubeProxy: settings.youtubeProxy || '',
        youtubeMaxHeight: settings.youtubeMaxHeight || 720,
        youtubeBrowser: settings.youtubeBrowser || '',
        genericProxy: settings.genericProxy || '',
        genericMaxHeight: settings.genericMaxHeight || 720,
        perSite: settings.perSite || {},
        asrModel: settings.asrModel,
        language: settings.language,
        keepMedia: settings.keepMedia,
        embeddingProvider: settings.embeddingProvider || 'ollama',
        embeddingBaseUrl: settings.embeddingBaseUrl || '',
        embeddingModel: settings.embeddingModel || '',
      },
      account: {
        bilibili: {
          loggedIn: biliLoggedIn,
          title: biliTitle,
          uid: accNow?.bilibili?.mid || settings.biliUid || '',
          uname: accNow?.bilibili?.uname || settings.biliUname || '',
        },
        youtube: { cookiesConfigured: hasYoutubeCookies, cookiesOk: ytCookieOk, title: ytTitle, browser: settings.youtubeBrowser || '' },
      },
      credentials: { available: secrets.credentialsAvailable, migration: secrets.migration },
      env: envNow,
      count: (await store.listVideos()).length,
    },
  });
}

export async function library({ res }: RouteContext) {
  json(res, 200, { ok: true, value: await store.listVideos() });
}

export async function search({ res, url }: RouteContext) {
  const q = url.searchParams.get('q') || '';
  const platform = url.searchParams.get('platform') || '';
  const tag = url.searchParams.get('tag') || '';
  const collection = url.searchParams.get('collection') || '';
  const rawLimit = Number(url.searchParams.get('limit'));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 100) : 20;
  json(res, 200, { ok: true, value: await kb.searchLibrary(q, { platform, tag, collection, limit }) });
}
