/** Cached runtime environment probe (ffmpeg, Python, ASR, yt-dlp, qrcode, proxy, cookies). */
import * as store from './store.js';
import * as pipeline from './pipeline.js';
import * as yt from './youtube.js';
import { readSecrets } from './state.js';
import { ENV_TTL_MS } from './constants.js';

/**
 * Environment probing spawns several Python/FFmpeg processes, so /status must not run it
 * on every poll. Cache one successful/complete probe for a short TTL and let callers ask
 * for a fresh one (`?fresh=1`, used by the explicit "刷新" button); concurrent requests share
 * the in-flight probe instead of stacking processes.
 */
let envCache = null; // { at, value }
let envInflight = null;
let envGeneration = 0; // bumped on invalidation so a stale in-flight probe cannot repopulate the cache
export function invalidateEnvironmentCache() {
  envGeneration++;
  envCache = null;
  envInflight = null;
}

export async function environmentCached(settings, { fresh = false } = {}) {
  if (!fresh && envCache && Date.now() - envCache.at < ENV_TTL_MS) return envCache.value;
  if (!envInflight) {
    const gen = envGeneration;
    envInflight = environment(settings)
      .then((value) => {
        if (gen === envGeneration) envCache = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        if (gen === envGeneration) envInflight = null;
      });
  }
  return envInflight;
}

export async function environment(settings) {
  const py = pipeline.defaultPython();
  const ff = pipeline.findFfmpeg();
  let ffOk = false;
  let pyOk = false;
  let asrOk = false;
  let ffVersion = '';
  let pyVersion = '';
  try {
    const r = await pipeline.run(ff, ['-version'], { timeoutMs: 8000 });
    ffOk = r.code === 0;
    ffVersion = (r.stdout.split('\n')[0] || '').slice(0, 100);
  } catch {}
  try {
    const r = await pipeline.run(py, ['--version'], { timeoutMs: 8000 });
    pyOk = r.code === 0;
    pyVersion = (r.stdout || r.stderr || '').trim().slice(0, 60);
  } catch {}
  try {
    if (pyOk) {
      const r = await pipeline.run(py, ['-c', 'import faster_whisper'], { timeoutMs: 20000 });
      asrOk = r.code === 0;
    }
  } catch {}
  let ytDlpOk = false;
  let ytDlpVersion = '';
  try {
    if (pyOk) {
      const r = await pipeline.run(py, ['-m', 'yt_dlp', '--version'], { timeoutMs: 20000 });
      ytDlpOk = r.code === 0;
      ytDlpVersion = (r.stdout || r.stderr || '').trim().slice(0, 40);
    }
  } catch {}
  let qrOk = false;
  try {
    if (pyOk) {
      const r = await pipeline.run(py, ['-c', 'import qrcode'], { timeoutMs: 15000 });
      qrOk = r.code === 0;
    }
  } catch {}
  let proxy = '';
  try {
    proxy = await yt.resolveProxy(settings);
  } catch {}
  const secrets = await readSecrets();
  return {
    ffmpeg: { ok: ffOk, bin: ff, version: ffVersion },
    python: { ok: pyOk, bin: py, version: pyVersion },
    asr: { ok: asrOk, engine: 'faster-whisper', model: settings.asrModel },
    ytDlp: { ok: ytDlpOk, version: ytDlpVersion },
    qrcode: { ok: qrOk },
    youtube: { proxy, proxyConfigured: Boolean(settings.youtubeProxy), cookies: Boolean(secrets.youtube.content), maxHeight: settings.youtubeMaxHeight || 720 },
    cookie: Boolean(secrets.bilibili.cookie),
    credentialsAvailable: secrets.credentialsAvailable,
    dataRoot: store.DATA_ROOT,
    library: store.LIB_DIR,
  };
}
