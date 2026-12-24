/** Disk usage accounting for the storage panel and the "clean temp files" operation. */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as store from '../library/store.ts';
import { settingsStore, readSecrets } from './state.ts';
import { VERSION } from '../shared/version.ts';
import type { Settings } from '../shared/types.ts';

/** Byte/file totals for one directory tree. */
export interface DirStats {
  files: number;
  bytes: number;
}

/** One storage root row (library, models, …). */
export interface StoragePart extends DirStats {
  path: string;
  exists: boolean;
}

export async function dirStats(root: string): Promise<DirStats> {
  let files = 0;
  let bytes = 0;
  async function walk(p: string): Promise<void> {
    let ents: import('node:fs').Dirent[] = [];
    try {
      ents = await fs.readdir(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const f = join(p, e.name);
      if (e.isDirectory()) await walk(f);
      else {
        try {
          const st = await fs.stat(f);
          files += 1;
          bytes += st.size;
        } catch {}
      }
    }
  }
  await walk(root);
  return { files, bytes };
}

export async function storageInfo(_settings: Partial<Settings>) {
  const parts: Record<string, StoragePart> = {};
  const roots: [string, string][] = [
    ['library', store.LIB_DIR],
    ['models', join(store.DATA_ROOT, 'models')],
    ['venv', join(store.DATA_ROOT, 'venv')],
    ['exports', join(store.DATA_ROOT, 'exports')],
    ['jobs', join(store.DATA_ROOT, 'jobs')],
    ['cache', join(store.DATA_ROOT, 'cache')],
    ['bin', join(store.DATA_ROOT, 'bin')],
  ];
  for (const [name, dir] of roots) {
    const s = await dirStats(dir);
    parts[name] = { path: dir, files: s.files, bytes: s.bytes, exists: s.files > 0 };
  }
  let settingsBytes = 0;
  try {
    settingsBytes = (await fs.stat(settingsStore.file)).size;
  } catch {}
  let totalBytes = 0;
  for (const k of Object.keys(parts)) totalBytes += parts[k]!.bytes;
  let libCount = 0;
  try {
    libCount = (await fs.readdir(store.LIB_DIR)).length;
  } catch {}
  const secrets = await readSecrets();
  const ytBytes = Buffer.byteLength(secrets.youtube.content || '', 'utf8');
  const ytCookie = { configured: Boolean(secrets.youtube.content), storage: 'dsh-credentials', bytes: ytBytes };
  return {
    dataRoot: store.DATA_ROOT,
    settingsFile: settingsStore.file,
    settingsExists: settingsBytes > 0,
    settingsBytes,
    libraryDir: store.LIB_DIR,
    libraryCount: libCount,
    parts,
    totalBytes,
    youtubeCookiesFile: ytCookie,
    credentials: {
      available: secrets.credentialsAvailable,
      bilibiliConfigured: Boolean(secrets.bilibili.cookie),
      youtubeConfigured: Boolean(secrets.youtube.content),
      migration: secrets.migration,
      keys: ['dsh-vidglean/bilibili', 'dsh-vidglean/youtube-cookies'],
    },
    envOverride: Boolean(process.env['VIDGLEAN_HOME']),
    envVar: process.env['VIDGLEAN_HOME'] ? 'VIDGLEAN_HOME' : null,
    node: process.version,
    pluginVersion: VERSION,
    layout: '~/.dsh/vidglean/{settings.json, library/<id>/, models/, bin/, exports/, jobs/, cache/}',
  };
}
