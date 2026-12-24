/** Settings and credential records for dsh-vidglean.
 *
 * Non-secret preferences live in <DATA_ROOT>/settings.json (schema 3).
 * Login secrets live in DSH's credential store as owner-defined grant records:
 *   dsh-vidglean/bilibili        { version: 1, cookie, uid, uname }
 *   dsh-vidglean/youtube-cookies { version: 1, content }
 *
 * Legacy schema 2 settings (cookie / youtube.cookiesPath) are migrated once into
 * those records and stripped from settings.json. If the credentials service is
 * unavailable, legacy secrets are left untouched and remain readable so no user
 * secret is silently lost. Temporary YouTube cookie files (for yt-dlp) are written
 * with mode 0600 and always removed by the caller through withTempYoutubeCookies.
 */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { TEMP_COOKIE_PREFIX } from './cookie-files.ts';
import { YOUTUBE_BROWSER_CHOICES } from './validate.ts';

export const SETTINGS_SCHEMA = 3;
export const CREDENTIAL_KEYS = Object.freeze({
  bilibili: 'dsh-vidglean/bilibili',
  youtubeCookies: 'dsh-vidglean/youtube-cookies',
});
export const DEFAULT_SETTINGS = Object.freeze({
  asrModel: 'small',
  language: 'zh',
  keepMedia: true,
  provider: '',
  model: '',
  youtubeProxy: '',
  youtubeMaxHeight: 720,
  youtubeBrowser: '',
  genericProxy: '',
  genericMaxHeight: 720,
  biliUid: '',
  biliUname: '',
  embeddingProvider: 'ollama',
  embeddingBaseUrl: 'http://127.0.0.1:11434',
  embeddingModel: 'qwen3-embedding:0.6b',
});
export const SETTINGS_KEYS = Object.freeze(Object.keys(DEFAULT_SETTINGS));
/** Keys that only ever belonged to the old schema 2 settings file. */
export const SECRET_SETTING_KEYS = Object.freeze(['cookie', 'youtubeCookies', 'youtubeCookiesPath', 'youtubeCookiesFile']);
/** Keys accepted from POST /settings. */
export const HTTP_WRITABLE_SETTINGS = Object.freeze([
  'asrModel',
  'language',
  'keepMedia',
  'provider',
  'model',
  'youtubeProxy',
  'youtubeMaxHeight',
  'youtubeBrowser',
  'genericProxy',
  'genericMaxHeight',
  'embeddingProvider',
  'embeddingBaseUrl',
  'embeddingModel',
]);

export class CredentialsUnavailableError extends Error {
  code: string;
  constructor() {
    super('DSH 凭据服务（credentials）不可用：无法读取或保存登录 Cookie。请确认 DSH 的凭据服务已加载后重试。');
    this.name = 'CredentialsUnavailableError';
    this.code = 'CREDENTIALS_UNAVAILABLE';
  }
}

function asString(v: any, fallback: any = '') {
  return typeof v === 'string' ? v : fallback;
}
function asNumber(v: any, fallback: any) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function asYoutubeBrowser(v: any) {
  return typeof v === 'string' && YOUTUBE_BROWSER_CHOICES.includes(v) ? v : '';
}

/**
 * Decide how YouTube requests authenticate: an explicitly imported cookies file is the most
 * deterministic source and always wins; otherwise use the configured browser cookie source;
 * otherwise run without login (most public videos still work).
 * @param {any} settings
 * @param {any} secrets
 * @returns {{ mode: 'cookies' | 'browser' | 'none', browser: string, cookiesContent: string }}
 */
export function youtubeCookieSource(settings: any, secrets: any) {
  const browser = asYoutubeBrowser(settings?.youtubeBrowser || '');
  const cookiesContent = asString(secrets?.youtube?.content);
  const mode = cookiesContent ? 'cookies' : browser ? 'browser' : 'none';
  return { mode, browser, cookiesContent };
}

/** Normalize either the current schema 3 or legacy schema 2 document. */
export function normalizeSettings(raw: any) {
  const d = DEFAULT_SETTINGS;
  if (raw && raw.schema === SETTINGS_SCHEMA) {
    return {
      asrModel: asString(raw.transcribe?.asrModel, d.asrModel),
      language: asString(raw.transcribe?.language, d.language),
      keepMedia: raw.transcribe?.keepMedia !== false,
      provider: asString(raw.provider),
      model: asString(raw.model),
      youtubeProxy: asString(raw.youtube?.proxy),
      youtubeMaxHeight: asNumber(raw.youtube?.maxHeight, d.youtubeMaxHeight),
      youtubeBrowser: asYoutubeBrowser(raw.youtube?.browser),
      genericProxy: asString(raw.generic?.proxy),
      genericMaxHeight: asNumber(raw.generic?.maxHeight, d.genericMaxHeight),
      biliUid: asString(raw.bili?.uid),
      biliUname: asString(raw.bili?.nickname),
      embeddingProvider: raw.embedding?.provider === 'off' ? 'off' : raw.embedding?.provider === 'ollama' ? 'ollama' : d.embeddingProvider,
      embeddingBaseUrl: asString(raw.embedding?.baseUrl, d.embeddingBaseUrl),
      embeddingModel: asString(raw.embedding?.model, d.embeddingModel),
    };
  }
  if (raw && raw.schema === 2) {
    return {
      asrModel: asString(raw.transcribe?.asrModel, d.asrModel),
      language: asString(raw.transcribe?.language, d.language),
      keepMedia: raw.transcribe?.keepMedia !== false,
      provider: asString(raw.provider),
      model: asString(raw.model),
      youtubeProxy: asString(raw.youtube?.proxy),
      youtubeMaxHeight: asNumber(raw.youtube?.maxHeight, d.youtubeMaxHeight),
      youtubeBrowser: asYoutubeBrowser(raw.youtube?.browser),
      biliUid: asString(raw.bili?.uid),
      biliUname: asString(raw.bili?.nickname),
      embeddingProvider: raw.embedding?.provider === 'off' ? 'off' : raw.embedding?.provider === 'ollama' ? 'ollama' : d.embeddingProvider,
      embeddingBaseUrl: asString(raw.embedding?.baseUrl, d.embeddingBaseUrl),
      embeddingModel: asString(raw.embedding?.model, d.embeddingModel),
    };
  }
  return { ...d };
}

/** The only secret fields a legacy schema 2 document could contain. */
export function legacySecrets(raw: any) {
  if (!raw || raw.schema !== 2) return { biliCookie: '', youtubeCookiesPath: '' };
  return {
    biliCookie: asString(raw.bili?.cookie).trim(),
    youtubeCookiesPath: asString(raw.youtube?.cookiesPath).trim(),
  };
}

function toV3(s: any, raw: any) {
  return {
    schema: SETTINGS_SCHEMA,
    bili: { uid: s.biliUid || '', nickname: s.biliUname || '', lastVerifiedAt: raw?.bili?.lastVerifiedAt || null },
    youtube: { proxy: s.youtubeProxy || '', maxHeight: s.youtubeMaxHeight || 720, browser: asYoutubeBrowser(s.youtubeBrowser) },
    generic: { proxy: s.genericProxy || '', maxHeight: s.genericMaxHeight || 720 },
    transcribe: { asrModel: s.asrModel || 'small', language: s.language || 'zh', keepMedia: s.keepMedia !== false },
    embedding: {
      provider: s.embeddingProvider === 'off' ? 'off' : 'ollama',
      baseUrl: s.embeddingBaseUrl || 'http://127.0.0.1:11434',
      model: s.embeddingModel || 'qwen3-embedding:0.6b',
    },
    provider: s.provider || '',
    model: s.model || '',
  };
}

/** Preserve legacy plaintext fields until they can be migrated into credentials. */
function toLegacyV2(s: any, raw: any) {
  const legacy = legacySecrets(raw);
  return {
    schema: 2,
    bili: { cookie: legacy.biliCookie, uid: s.biliUid || '', nickname: s.biliUname || '', lastVerifiedAt: raw?.bili?.lastVerifiedAt || null },
    youtube: {
      proxy: s.youtubeProxy || '',
      cookiesPath: legacy.youtubeCookiesPath,
      maxHeight: s.youtubeMaxHeight || 720,
      browser: asYoutubeBrowser(s.youtubeBrowser),
    },
    generic: { proxy: s.genericProxy || '', maxHeight: s.genericMaxHeight || 720 },
    transcribe: { asrModel: s.asrModel || 'small', language: s.language || 'zh', keepMedia: s.keepMedia !== false },
    embedding: {
      provider: s.embeddingProvider === 'off' ? 'off' : 'ollama',
      baseUrl: s.embeddingBaseUrl || 'http://127.0.0.1:11434',
      model: s.embeddingModel || 'qwen3-embedding:0.6b',
    },
    provider: s.provider || '',
    model: s.model || '',
  };
}

export function createSettingsStore({ dataRoot, getCredentials, now = () => new Date().toISOString() }: any) {
  const file = join(dataRoot, 'settings.json');
  const legacyYoutubeFile = join(dataRoot, 'youtube-cookies.txt');
  /** @type {Promise<any>} */
  let writeChain = Promise.resolve();
  /** @param {() => Promise<any>} task */
  function queue(task: any) {
    const run = writeChain.then(task);
    writeChain = run.catch(() => {});
    return run;
  }
  async function readRaw() {
    try {
      return JSON.parse(String(await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    } catch {
      return null;
    }
  }
  async function persist(doc: any) {
    await fs.mkdir(dataRoot, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tmp, JSON.stringify(doc, null, 2), 'utf8');
    } catch (e: any) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
    // Same Windows transient EPERM/EBUSY retry as library/store.js atomicWrite.
    for (let i = 0; ; i++) {
      try {
        await fs.rename(tmp, file);
        break;
      } catch (e: any) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(e?.code) || i >= 5) {
          await fs.rm(tmp, { force: true }).catch(() => {});
          throw e;
        }
        await new Promise((r: any) => setTimeout(r, 5 * (i + 1)));
      }
    }
    try {
      await fs.chmod(file, 0o600);
    } catch {}
  }
  async function loadSettings() {
    return normalizeSettings(await readRaw());
  }

  /** Move legacy plaintext secrets into credentials and rewrite settings as schema 3. */
  function ensureMigrated(): Promise<any> {
    return queue(async () => {
      const raw = await readRaw();
      if (!raw || raw.schema === SETTINGS_SCHEMA || raw.schema !== 2) return { status: 'clean', migrated: false };
      const legacy = legacySecrets(raw);
      const hasSecrets = Boolean(legacy.biliCookie || legacy.youtubeCookiesPath);
      const creds = getCredentials();
      if (!hasSecrets) {
        await persist(toV3(normalizeSettings(raw), raw));
        return { status: 'migrated', migrated: true, migratedBili: false, migratedYoutube: false };
      }
      if (!creds) return { status: 'blocked', migrated: false, error: 'credentials service is not available' };
      try {
        let migratedBili = false;
        let migratedYoutube = false;
        if (legacy.biliCookie) {
          await creds.modifyRecord(
            CREDENTIAL_KEYS.bilibili,
            (current: any) =>
              current || { kind: 'grant', payload: { version: 1, cookie: legacy.biliCookie, uid: raw.bili?.uid || '', uname: raw.bili?.nickname || '', savedAt: now() } }
          );
          migratedBili = true;
        }
        if (legacy.youtubeCookiesPath) {
          let content = '';
          try {
            content = await fs.readFile(legacy.youtubeCookiesPath, 'utf8');
          } catch {}
          if (content) {
            await creds.modifyRecord(CREDENTIAL_KEYS.youtubeCookies, (current: any) => current || { kind: 'grant', payload: { version: 1, content, savedAt: now() } });
            migratedYoutube = true;
          }
        }
        await persist(toV3(normalizeSettings(raw), raw));
        if (legacy.youtubeCookiesPath === legacyYoutubeFile) {
          try {
            await fs.rm(legacyYoutubeFile, { force: true });
          } catch {}
        }
        return { status: 'migrated', migrated: true, migratedBili, migratedYoutube };
      } catch (e: any) {
        return { status: 'blocked', migrated: false, error: String(e?.message || e) };
      }
    });
  }

  function saveSettings(patch: any): Promise<any> {
    return ensureMigrated().then((migration: any) =>
      queue(async () => {
        const raw = await readRaw();
        const next: any = normalizeSettings(raw);
        for (const k of SETTINGS_KEYS) if (patch && Object.hasOwn(patch, k)) next[k] = patch[k];
        const legacy = legacySecrets(raw);
        const legacyStillPending = raw?.schema === 2 && Boolean(legacy.biliCookie || legacy.youtubeCookiesPath);
        // Never strip legacy secrets from settings.json while there is no credential record to hold them.
        if (legacyStillPending && (!getCredentials() || migration.status === 'blocked')) await persist(toLegacyV2(next, raw));
        else await persist(toV3(next, raw));
        return next;
      })
    );
  }

  /** Read credentials (never mutate); falls back to legacy plaintext only when migration is blocked. */
  async function readSecrets() {
    let migration: any = { status: 'clean' };
    try {
      migration = await ensureMigrated();
    } catch (e: any) {
      migration = { status: 'blocked', error: String(e?.message || e) };
    }
    const creds = getCredentials();
    const bili = { cookie: '', uid: '', uname: '' };
    let youtubeContent = '';
    if (creds) {
      try {
        const rec = await creds.readRecord(CREDENTIAL_KEYS.bilibili);
        const p = rec?.payload;
        if (p && typeof p === 'object') {
          bili.cookie = asString(p.cookie);
          bili.uid = asString(p.uid);
          bili.uname = asString(p.uname);
        }
      } catch {}
      try {
        const rec = await creds.readRecord(CREDENTIAL_KEYS.youtubeCookies);
        if (typeof rec?.payload?.content === 'string') youtubeContent = rec.payload.content;
      } catch {}
    }
    if (migration.status === 'blocked' || !creds) {
      const raw = await readRaw();
      const legacy = legacySecrets(raw);
      if (!bili.cookie && legacy.biliCookie) {
        bili.cookie = legacy.biliCookie;
        bili.uid = bili.uid || asString(raw?.bili?.uid);
        bili.uname = bili.uname || asString(raw?.bili?.nickname);
      }
      if (!youtubeContent && legacy.youtubeCookiesPath) {
        try {
          youtubeContent = await fs.readFile(legacy.youtubeCookiesPath, 'utf8');
        } catch {}
      }
    }
    return { bilibili: bili, youtube: { content: youtubeContent }, credentialsAvailable: Boolean(creds), migration: migration.status === 'migrated' ? 'clean' : migration.status };
  }

  async function requireCredentials() {
    const creds = getCredentials();
    if (!creds) throw new CredentialsUnavailableError();
    return creds;
  }
  async function setBilibiliCookie(cookie: any, { uid = '', uname = '' }: any = {}) {
    const creds = await requireCredentials();
    await ensureMigrated();
    await creds.modifyRecord(CREDENTIAL_KEYS.bilibili, () => ({ kind: 'grant', payload: { version: 1, cookie, uid, uname, savedAt: now() } }));
  }
  async function clearBilibiliCookie() {
    const creds = await requireCredentials();
    await ensureMigrated();
    const existed = Boolean(await creds.readRecord(CREDENTIAL_KEYS.bilibili).catch(() => null));
    await creds.deleteRecord(CREDENTIAL_KEYS.bilibili);
    return existed;
  }
  async function setYoutubeCookies(content: any) {
    const creds = await requireCredentials();
    await ensureMigrated();
    await creds.modifyRecord(CREDENTIAL_KEYS.youtubeCookies, () => ({ kind: 'grant', payload: { version: 1, content, savedAt: now() } }));
  }
  async function clearYoutubeCookies() {
    const hadRecord = Boolean(
      await getCredentials()
        ?.readRecord(CREDENTIAL_KEYS.youtubeCookies)
        .catch(() => null)
    );
    const rawBefore = await readRaw();
    const legacy = legacySecrets(rawBefore);
    try {
      await clearOwnLegacyCookieFile();
    } catch {}
    const creds = getCredentials();
    if (!creds) {
      if (legacy.youtubeCookiesPath) {
        // Without a credential service the legacy field is the only holder: strip just that field.
        const cleared = { ...rawBefore, youtube: { ...(rawBefore.youtube || {}), cookiesPath: '' } };
        await persist(cleared);
        return { deleted: true };
      }
      if (hadRecord) throw new CredentialsUnavailableError();
      return { deleted: false };
    }
    let existed = hadRecord;
    try {
      const rec = await creds.readRecord(CREDENTIAL_KEYS.youtubeCookies);
      existed = existed || Boolean(rec);
    } catch {}
    await creds.deleteRecord(CREDENTIAL_KEYS.youtubeCookies);
    const raw = await readRaw();
    if (raw && raw.schema === 2) {
      try {
        await persist(toV3(normalizeSettings(raw), raw));
      } catch {}
    }
    return { deleted: existed };
  }
  async function clearOwnLegacyCookieFile() {
    try {
      await fs.rm(legacyYoutubeFile, { force: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Remove temporary cookie files left behind by crashed runs (older than maxAgeMs). */
  async function cleanupStaleTempCookies(maxAgeMs: any = 24 * 60 * 60 * 1000) {
    let removed = 0;
    let names: string[] = [];
    try {
      names = await fs.readdir(dataRoot);
    } catch {
      return 0;
    }
    for (const name of names) {
      if (!name.startsWith(TEMP_COOKIE_PREFIX)) continue;
      const p = join(dataRoot, name);
      try {
        const st = await fs.stat(p);
        if (Date.now() - st.mtimeMs >= maxAgeMs) {
          await fs.rm(p, { force: true });
          removed += 1;
        }
      } catch {}
    }
    return removed;
  }

  return {
    file,
    legacyYoutubeFile,
    loadSettings,
    saveSettings,
    ensureMigrated,
    readSecrets,
    setBilibiliCookie,
    clearBilibiliCookie,
    setYoutubeCookies,
    clearYoutubeCookies,
    cleanupStaleTempCookies,
    clearOwnLegacyCookieFile,
  };
}
