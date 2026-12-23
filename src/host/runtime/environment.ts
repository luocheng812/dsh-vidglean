/** Cached runtime environment probe (ffmpeg, Whisper ASR, yt-dlp, proxy, cookies). */
import * as store from '../library/store.ts';
import { findFfmpeg, run } from '../media/exec.ts';
import * as yt from '../media/youtube.ts';
import { sherpaAvailable, whisperModelReady } from '../media/whisper.ts';
import { readSecrets } from './state.ts';
import { ENV_TTL_MS } from '../shared/constants.ts';

/**
 * Environment probing spawns FFmpeg and checks model files, so /status must not run it
 * on every poll. Cache one successful/complete probe for a short TTL and let callers ask
 * for a fresh one (`?fresh=1`, used by the explicit "刷新" button); concurrent requests share
 * the in-flight probe instead of stacking processes.
 */
let envCache: { at: number; value: any } | null = null; // { at, value }
let envInflight: Promise<any> | null = null;
let envGeneration = 0; // bumped on invalidation so a stale in-flight probe cannot repopulate the cache
export function invalidateEnvironmentCache() {
  envGeneration++;
  envCache = null;
  envInflight = null;
}

export async function environmentCached(settings: any, { fresh = false }: any = {}) {
  if (!fresh && envCache && Date.now() - envCache.at < ENV_TTL_MS) return envCache.value;
  if (!envInflight) {
    const gen = envGeneration;
    envInflight = environment(settings)
      .then((value: any) => {
        if (gen === envGeneration) envCache = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        if (gen === envGeneration) envInflight = null;
      });
  }
  return envInflight;
}

export async function environment(settings: any) {
  const ff = findFfmpeg();
  let ffOk = false;
  let ffVersion = '';
  try {
    const r = await run(ff, ['-version'], { timeoutMs: 8000 });
    ffOk = r.code === 0;
    ffVersion = (r.stdout.split('\n')[0] || '').slice(0, 100);
  } catch {}
  const model = settings.asrModel || 'small';
  const asrOk = sherpaAvailable() && whisperModelReady(model);
  const ytdlp = await yt.probeYtdlp();
  let proxy = '';
  try {
    proxy = await yt.resolveProxy(settings);
  } catch {}
  const secrets = await readSecrets();
  return {
    ffmpeg: { ok: ffOk, bin: ff, version: ffVersion },
    asr: { ok: asrOk, engine: 'sherpa-onnx-whisper', model, modelReady: whisperModelReady(model), native: sherpaAvailable() },
    ytDlp: { ok: ytdlp.ok, version: ytdlp.version, bin: ytdlp.bin, error: ytdlp.error },
    qrcode: { ok: true, engine: 'uqr' },
    youtube: {
      proxy,
      proxyConfigured: Boolean(settings.youtubeProxy),
      cookies: Boolean(secrets.youtube.content),
      maxHeight: settings.youtubeMaxHeight || 720,
      browser: settings.youtubeBrowser || '',
      // Per-site network settings for generic yt-dlp sites (same fallback order as ingest/yt-test):
      // genericProxy (when set) → YouTube proxy / auto-detected proxy, genericMaxHeight (default 720).
      genericProxy: String(settings.genericProxy || '').trim() || proxy,
      genericProxyConfigured: Boolean(String(settings.genericProxy || '').trim()),
      genericMaxHeight: settings.genericMaxHeight || 720,
    },
    cookie: Boolean(secrets.bilibili.cookie),
    credentialsAvailable: secrets.credentialsAvailable,
    dataRoot: store.DATA_ROOT,
    library: store.LIB_DIR,
  };
}
