/** Storage endpoints: disk usage, temp cleanup, and opening the data folder in the OS file manager. */
import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import * as store from '../../library/store.js';
import { hasRunningJobs } from '../../runtime/jobs.js';
import { dirStats, storageInfo } from '../../runtime/storage.js';
import { json, readBody } from '../http.js';

export async function openFolder({ req, res, url, settings, ctx }) {
  const body = await readBody(req);
  const which = String(body.which || 'dataRoot');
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
  } catch (e) {
    json(res, 200, { ok: false, error: `无法打开文件夹：${String(e?.message || e)}` });
  }
}

export async function storageClean({ req, res, url, settings, ctx }) {
  // Remove only known temp artifacts. Never touch library, models, venv, settings or cookies.
  if (hasRunningJobs()) {
    json(res, 200, { ok: false, error: '⏳ 有任务正在运行，稍后再清理临时文件' });
    return;
  }
  let removed = 0;
  let freed = 0;
  const names = [];
  let ents = [];
  try {
    ents = await fs.readdir(store.DATA_ROOT, { withFileTypes: true });
  } catch {}
  for (const e of ents) {
    const hit = e.name === '.yt-test' || e.name === '.qr-render.json' || e.name.startsWith('.yt-tmp-') || e.name.startsWith('.yt-cookies-');
    if (!hit) continue;
    const p = join(store.DATA_ROOT, e.name);
    try {
      const s = await dirStats(p);
      freed += s.bytes;
      removed += s.files || 1;
      names.push(e.name);
      await fs.rm(p, { recursive: true, force: true });
    } catch {}
  }
  // Crash leftovers of multi-part durl concat (0.6.0): library/<id>/.durl-parts/.
  // Only safe while no jobs run (the check above); next multi-part download also replaces it.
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
    freed += s.bytes;
    removed += s.files || 1;
    durlPartsRemoved += 1;
    names.push(`library/${id}/.durl-parts`);
    await fs.rm(partsDir, { recursive: true, force: true });
  }
  // Incomplete media downloads under library/<id>/*.part: only safe while no jobs run
  // (the check above). Completed videos keep no .part; these are left for resume and
  // can otherwise sit forever.
  let partRemoved = 0;
  let captionRemoved = 0;
  for (const id of libNames) {
    const dir = join(store.LIB_DIR, id);
    const files = await fs.readdir(dir).catch(() => []);
    for (const f of files) {
      const isPart = f.endsWith('.part');
      // Leftover yt-dlp caption temp files from older versions (0.5.0 cleans on ingest too).
      const isCaption = /^cap\..*\.(json3|vtt|srt)$/i.test(f);
      if (!isPart && !isCaption) continue;
      const p = join(dir, f);
      try {
        const st = await fs.stat(p);
        freed += st.size;
        removed += 1;
        if (isPart) partRemoved += 1;
        else captionRemoved += 1;
        names.push(`library/${id}/${f}`);
        await fs.rm(p, { force: true });
      } catch {}
    }
  }
  json(res, 200, { ok: true, value: { removed, freed, names, partRemoved, captionRemoved, durlPartsRemoved } });
}

export async function storage({ req, res, url, settings, ctx }) {
  json(res, 200, { ok: true, value: await storageInfo(settings) });
}
