/** Bilibili account state (cached login probe) plus the account panel snapshot. */
import * as bili from '../media/bili.ts';
import * as yt from '../media/youtube.ts';
import { readSecrets } from './state.ts';
import { ENV_TTL_MS } from '../shared/constants.ts';

let biliLoginCache: { cookie: string; at: number; value: any } | null = null; // { cookie, at, value }
export function invalidateBiliLoginCache() {
  biliLoginCache = null;
}

export async function accountInfo(settings: any, { fresh = false }: any = {}) {
  const secrets = await readSecrets();
  let biliInfo: any = { loggedIn: false };
  if (secrets.bilibili.cookie) {
    if (!fresh && biliLoginCache && biliLoginCache.cookie === secrets.bilibili.cookie && Date.now() - biliLoginCache.at < ENV_TTL_MS) {
      biliInfo = biliLoginCache.value;
    } else {
      try {
        biliInfo = await bili.getLoginInfo(secrets.bilibili.cookie);
      } catch {
        biliInfo = { loggedIn: false, error: '校验失败' };
      }
      if (biliInfo.loggedIn) biliLoginCache = { cookie: secrets.bilibili.cookie, at: Date.now(), value: biliInfo };
    }
    if (!biliInfo.loggedIn && !biliInfo.error && (secrets.bilibili.uid || secrets.bilibili.uname || settings.biliUid || settings.biliUname)) {
      biliInfo = { ...biliInfo, uid: secrets.bilibili.uid || settings.biliUid || '', uname: secrets.bilibili.uname || settings.biliUname || '', saved: true };
    }
  }
  const ytBytes = Buffer.byteLength(secrets.youtube.content || '', 'utf8');
  const ytCookies = { configured: Boolean(secrets.youtube.content), storage: 'dsh-credentials', bytes: ytBytes };
  let proxy = '';
  try {
    proxy = await yt.resolveProxy(settings);
  } catch {}
  return {
    bilibili: { ...biliInfo, configured: Boolean(secrets.bilibili.cookie) },
    youtube: { cookies: ytCookies, proxy, maxHeight: settings.youtubeMaxHeight || 720, browser: settings.youtubeBrowser || '' },
    credentialsAvailable: secrets.credentialsAvailable,
    migration: secrets.migration,
  };
}
