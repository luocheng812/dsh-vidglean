/** Storage endpoints: disk usage, temp cleanup, and opening the data folder in the OS file manager. */
import { promises as fs } from 'node:fs';
import type { Dirent } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import * as store from '../../library/store.ts';
import * as kb from '../../library/knowledge.ts';
import { hasRunningJobs } from '../../runtime/jobs.ts';
import { dirStats, storageInfo } from '../../runtime/storage.ts';
import { json, readBody } from '../http.ts';
import type { RouteContext } from '../http.ts';
import { errorLike } from '../../shared/errors.ts';

export async function openFolder({ req, res }: RouteContext) {
  const body = await readBody(req);
  const which = String(body['which'] || 'dataRoot');
  const target = which === 'library' ? store.LIB_DIR : store.DATA_ROOT;
  try {
    await fs.mkdir(target, { recursive: true });
  } catch {}
  try {
    // A detached child that fails to spawn (e.g. xdg-open missing) emits an async 'error'
    // event; without a listener that becomes an uncaughtException and can crash the host.
    const child =
      process.platform === 'win32'
        ? spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' })
        : process.platform === 'darwin'
          ? spawn('open', [target], { detached: true, stdio: 'ignore' })
          : spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    json(res, 200, { ok: true, value: { opened: target } });
  } catch (e: unknown) {
    json(res, 200, { ok: false, error: `无法打开文件夹：${String(errorLike(e).message || e)}` });
  }
}

export async function storageClean({ res }: RouteContext) {
  // Remove only known temp artifacts. Never touch library, models, venv, settings or cookies.
  // Re-checked after each async gap (TOCTOU): a job may start while we are scanning, and
  // deleting its in-flight download / ASR temp files would corrupt that job.
  const busy = () => json(res, 200, { ok: false, error: '⏳ 有任务正在运行，稍后再清理临时文件' });
  if (hasRunningJobs()) {
    busy();
    return;
  }
  let removed = 0;
  let freed = 0;
  const names: string[] = [];
  let ents: Dirent[] = [];
  try {
    ents = await fs.readdir(store.DATA_ROOT, { withFileTypes: true });
  } catch {}
  for (const e of ents) {
    const hit = e.name === '.yt-test' || e.name === '.qr-render.json' || e.name.startsWith('.yt-tmp-') || e.name.startsWith('.yt-cookies-');
    if (!hit) continue;
    const p = join(store.DATA_ROOT, e.name);
    try {
      const s = await dirStats(p);
      // TOCTOU re-check after the awaits above, right before the actual delete: a job may have
      // started while we were scanning and its temp files must not be removed.
      if (hasRunningJobs()) {
        busy();
        return;
      }
      freed += s.bytes;
      removed += s.files || 1;
      names.push(e.name);
      await fs.rm(p, { recursive: true, force: true });
    } catch {}
  }
  // Crash leftovers of multi-part durl concat (0.6.0): library/<id>/.durl-parts/.
  // Only safe while no jobs run; next multi-part download also replaces it.
  let durlPartsRemoved = 0;
  const libNames = await fs.readdir(store.LIB_DIR).catch(() => []);
  for (const id of libNames) {
    const dir = join(store.LIB_DIR, id);
    const partsDir = join(dir, '.durl-parts');
    const exists = await fs
      .stat(partsDir)
      .then(() => true)
      .catch(() => false);
    if (!exists) continue;
    const s = await dirStats(partsDir);
    // TOCTOU re-check after the awaits above, right before the actual delete.
    if (hasRunningJobs()) {
      busy();
      return;
    }
    freed += s.bytes;
    removed += s.files || 1;
    durlPartsRemoved += 1;
    names.push(`library/${id}/.durl-parts`);
    await fs.rm(partsDir, { recursive: true, force: true });
  }
  // Incomplete media downloads under library/<id>/*.part, old yt-dlp caption temp files (cap.*)
  // and crash leftovers of local ASR (audio.wav, .asr.json): only safe while no jobs run.
  // Completed videos keep no .part and normal ingest cleans its wav/asr files in finally; only
  // a crashed process leaves them behind. (TOCTOU: re-checked after the readdir awaits below.)
  let partRemoved = 0;
  let captionRemoved = 0;
  let asrLeftoversRemoved = 0;
  for (const id of libNames) {
    const dir = join(store.LIB_DIR, id);
    const files = await fs.readdir(dir).catch(() => []);
    for (const f of files) {
      const isPart = f.endsWith('.part');
      // Leftover yt-dlp caption temp files from older versions (0.5.0 cleans on ingest too).
      const isCaption = /^cap\..*\.(json3|vtt|srt)$/i.test(f);
      // Local ASR scratch files (ingest-bili / ingest-ytdlp): audio.wav and .asr.json.
      const isAsrLeftover = f === 'audio.wav' || f === '.asr.json';
      if (!isPart && !isCaption && !isAsrLeftover) continue;
      const p = join(dir, f);
      try {
        const st = await fs.stat(p);
        // TOCTOU re-check after the await above, right before the actual delete.
        if (hasRunningJobs()) {
          busy();
          return;
        }
        freed += st.size;
        removed += 1;
        if (isPart) partRemoved += 1;
        else if (isCaption) captionRemoved += 1;
        else asrLeftoversRemoved += 1;
        names.push(`library/${id}/${f}`);
        await fs.rm(p, { force: true });
      } catch {}
    }
  }
  json(res, 200, { ok: true, value: { removed, freed, names, partRemoved, captionRemoved, durlPartsRemoved, asrLeftoversRemoved } });
}

export async function storage({ res, settings }: RouteContext) {
  // `search` exposes the persistent search cache diagnostics ({size,builds,loads,saves}) beside
  // the disk usage; it is read-only and does not load or rebuild the index.
  json(res, 200, { ok: true, value: { ...(await storageInfo(settings)), search: kb.searchCacheStats() } });
}
