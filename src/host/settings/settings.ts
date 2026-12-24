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
import type { Settings, Secrets } from '../shared/types.ts';
import { errorLike } from '../shared/errors.ts';

export const SETTINGS_SCHEMA = 3;
export const CREDENTIAL_KEYS = Object.freeze({
  bilibili: 'dsh-vidglean/bilibili',
  youtubeCookies: 'dsh-vidglean/youtube-cookies',
  /** One credential record holding a host -> cookies map for generic yt-dlp sites. */
  siteCookies: 'dsh-vidglean/site-cookies',
});
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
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
  perSite: {},
  biliUid: '',
  biliUname: '',
  embeddingProvider: 'ollama',
  embeddingBaseUrl: 'http://127.0.0.1:11434',
  embeddingModel: 'qwen3-embedding:0.6b',
});
export const SETTINGS_KEYS: readonly (keyof Settings)[] = Object.freeze(Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>);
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
  'perSite',
  'embeddingProvider',
  'embeddingBaseUrl',
  'embeddingModel',
]);

/** A grant record payload read from the DSH credential store. */
export interface CredentialPayload {
  version?: number;
  /** host -> Netscape cookies.txt content (only in the dsh-vidglean/site-cookies record). */
  sites?: Record<string, string> | undefined;
  cookie?: string;
  uid?: string;
  uname?: string;
  content?: string;
  savedAt?: string;
}
/** One record held by the DSH credential service. */
export interface CredentialRecord {
  kind: string;
  payload: CredentialPayload;
}
export type CredentialMutator = (current: CredentialRecord | undefined) => CredentialRecord | undefined | Promise<CredentialRecord | undefined>;
/** The subset of the DSH credential service this store needs. */
export interface CredentialsService {
  readRecord(key: string): Promise<CredentialRecord | undefined>;
  modifyRecord(key: string, mutate: CredentialMutator): Promise<CredentialRecord | undefined>;
  deleteRecord(key: string): Promise<void>;
}

export class CredentialsUnavailableError extends Error {
  code: string;
  constructor() {
    super('DSH 凭据服务（credentials）不可用：无法读取或保存登录 Cookie。请确认 DSH 的凭据服务已加载后重试。');
    this.name = 'CredentialsUnavailableError';
    this.code = 'CREDENTIALS_UNAVAILABLE';
  }
}

function asString(v: unknown, fallback: string = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function asNumber(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function asYoutubeBrowser(v: unknown): string {
  return typeof v === 'string' && YOUTUBE_BROWSER_CHOICES.includes(v) ? v : '';
}

/** The raw settings.json document (schema 2 or 3, possibly partial or malformed). */
export interface SettingsDoc {
  schema?: unknown;
  bili?: { cookie?: unknown; uid?: unknown; nickname?: unknown; lastVerifiedAt?: unknown } | null;
  youtube?: { proxy?: unknown; cookiesPath?: unknown; maxHeight?: unknown; browser?: unknown } | null;
  generic?: { proxy?: unknown; maxHeight?: unknown } | null;
  perSite?: unknown;
  transcribe?: { asrModel?: unknown; language?: unknown; keepMedia?: unknown } | null;
  embedding?: { provider?: unknown; baseUrl?: unknown; model?: unknown } | null;
  provider?: unknown;
  model?: unknown;
}

/** The schema 3 document written to disk. */
export interface SettingsV3Doc {
  schema: 3;
  bili: { uid: string; nickname: string; lastVerifiedAt: unknown };
  youtube: { proxy: string; maxHeight: number; browser: string };
  generic: { proxy: string; maxHeight: number };
  perSite?: Record<string, { proxy?: string | undefined; maxHeight?: number | undefined }> | undefined;
  transcribe: { asrModel: string; language: string; keepMedia: boolean };
  embedding: { provider: string; baseUrl: string; model: string };
  provider: string;
  model: string;
}

/** The legacy schema 2 document kept while credentials are unavailable. */
export interface SettingsV2Doc {
  schema: 2;
  bili: { cookie: string; uid: string; nickname: string; lastVerifiedAt: unknown };
  youtube: { proxy: string; cookiesPath: string; maxHeight: number; browser: string };
  generic: { proxy: string; maxHeight: number };
  transcribe: { asrModel: string; language: string; keepMedia: boolean };
  embedding: { provider: string; baseUrl: string; model: string };
  provider: string;
  model: string;
}

/** Result of one ensureMigrated() run. */
export interface MigrationResult {
  status: 'clean' | 'migrated' | 'blocked';
  migrated: boolean;
  migratedBili?: boolean;
  migratedYoutube?: boolean;
  error?: string;
}

/** Inputs for POST /settings validation and the shared YouTube cookie-source decision. */
export interface CookieSourceSettings {
  youtubeBrowser?: unknown;
}
export interface CookieSourceSecrets {
  youtube?: { content?: unknown } | null;
}

/**
 * Decide how YouTube requests authenticate: an explicitly imported cookies file is the most
 * deterministic source and always wins; otherwise use the configured browser cookie source;
 * otherwise run without login (most public videos still work).
 */
export function youtubeCookieSource(
  settings: CookieSourceSettings | null | undefined,
  secrets: CookieSourceSecrets | null | undefined
): { mode: 'cookies' | 'browser' | 'none'; browser: string; cookiesContent: string } {
  const browser = asYoutubeBrowser(settings?.youtubeBrowser || '');
  const cookiesContent = asString(secrets?.youtube?.content);
  const mode = cookiesContent ? 'cookies' : browser ? 'browser' : 'none';
  return { mode, browser, cookiesContent };
}

/** Coerce a parsed JSON value into a settings document shape. */
function asSettingsDoc(raw: unknown): SettingsDoc {
  return raw && typeof raw === 'object' ? (raw as SettingsDoc) : {};
}

/** Normalize the optional per-site override map: lowercased hostnames, valid values only. */
function normalizePerSite(raw: unknown): Record<string, { proxy?: string; maxHeight?: number }> {
  const out: Record<string, { proxy?: string; maxHeight?: number }> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [host, value] of Object.entries(raw as Record<string, unknown>)) {
    const h = host.trim().toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(h) || h.length > 253) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const v = value as { proxy?: unknown; maxHeight?: unknown };
    const entry: { proxy?: string; maxHeight?: number } = {};
    if (typeof v.proxy === 'string' && v.proxy.trim()) entry.proxy = v.proxy.trim().slice(0, 2048);
    if (typeof v.maxHeight === 'number' && Number.isInteger(v.maxHeight) && v.maxHeight >= 0) entry.maxHeight = v.maxHeight;
    if (entry.proxy !== undefined || entry.maxHeight !== undefined) out[h] = entry;
    if (Object.keys(out).length >= 100) break;
  }
  return out;
}

/** Normalize either the current schema 3 or legacy schema 2 document. */
export function normalizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const doc = asSettingsDoc(raw);
  if (raw && doc.schema === SETTINGS_SCHEMA) {
    return {
      asrModel: asString(doc.transcribe?.asrModel, d.asrModel),
      language: asString(doc.transcribe?.language, d.language),
      keepMedia: doc.transcribe?.keepMedia !== false,
      provider: asString(doc.provider),
      model: asString(doc.model),
      youtubeProxy: asString(doc.youtube?.proxy),
      youtubeMaxHeight: asNumber(doc.youtube?.maxHeight, d.youtubeMaxHeight),
      youtubeBrowser: asYoutubeBrowser(doc.youtube?.browser),
      genericProxy: asString(doc.generic?.proxy),
      genericMaxHeight: asNumber(doc.generic?.maxHeight, d.genericMaxHeight),
      perSite: normalizePerSite(doc.perSite),
      biliUid: asString(doc.bili?.uid),
      biliUname: asString(doc.bili?.nickname),
      embeddingProvider: doc.embedding?.provider === 'off' ? 'off' : doc.embedding?.provider === 'ollama' ? 'ollama' : d.embeddingProvider,
      embeddingBaseUrl: asString(doc.embedding?.baseUrl, d.embeddingBaseUrl),
      embeddingModel: asString(doc.embedding?.model, d.embeddingModel),
    };
  }
  if (raw && doc.schema === 2) {
    return {
      asrModel: asString(doc.transcribe?.asrModel, d.asrModel),
      language: asString(doc.transcribe?.language, d.language),
      keepMedia: doc.transcribe?.keepMedia !== false,
      provider: asString(doc.provider),
      model: asString(doc.model),
      youtubeProxy: asString(doc.youtube?.proxy),
      youtubeMaxHeight: asNumber(doc.youtube?.maxHeight, d.youtubeMaxHeight),
      youtubeBrowser: asYoutubeBrowser(doc.youtube?.browser),
      genericProxy: asString(doc.generic?.proxy),
      genericMaxHeight: asNumber(doc.generic?.maxHeight, d.genericMaxHeight),
      biliUid: asString(doc.bili?.uid),
      biliUname: asString(doc.bili?.nickname),
      embeddingProvider: doc.embedding?.provider === 'off' ? 'off' : doc.embedding?.provider === 'ollama' ? 'ollama' : d.embeddingProvider,
      embeddingBaseUrl: asString(doc.embedding?.baseUrl, d.embeddingBaseUrl),
      embeddingModel: asString(doc.embedding?.model, d.embeddingModel),
    };
  }
  return { ...d };
}

/** The only secret fields a legacy schema 2 document could contain. */
export function legacySecrets(raw: unknown): { biliCookie: string; youtubeCookiesPath: string } {
  const doc = asSettingsDoc(raw);
  if (!raw || doc.schema !== 2) return { biliCookie: '', youtubeCookiesPath: '' };
  return {
    biliCookie: asString(doc.bili?.cookie).trim(),
    youtubeCookiesPath: asString(doc.youtube?.cookiesPath).trim(),
  };
}

function toV3(s: Settings, raw: SettingsDoc | null): SettingsV3Doc {
  return {
    schema: SETTINGS_SCHEMA,
    bili: { uid: s.biliUid || '', nickname: s.biliUname || '', lastVerifiedAt: raw?.bili?.lastVerifiedAt || null },
    youtube: { proxy: s.youtubeProxy || '', maxHeight: s.youtubeMaxHeight || 720, browser: asYoutubeBrowser(s.youtubeBrowser) },
    generic: { proxy: s.genericProxy || '', maxHeight: s.genericMaxHeight || 720 },
    perSite: s.perSite || {},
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
function toLegacyV2(s: Settings, raw: SettingsDoc | null): SettingsV2Doc {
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

/** Options accepted by createSettingsStore(). */
export interface SettingsStoreOptions {
  dataRoot: string;
  getCredentials: () => CredentialsService | null | undefined;
  now?: () => string;
}

export function createSettingsStore({ dataRoot, getCredentials, now = () => new Date().toISOString() }: SettingsStoreOptions) {
  const file = join(dataRoot, 'settings.json');
  const legacyYoutubeFile = join(dataRoot, 'youtube-cookies.txt');
  let writeChain: Promise<unknown> = Promise.resolve();
  function queue<T>(task: () => Promise<T>): Promise<T> {
    const run = writeChain.then(task);
    writeChain = run.catch(() => {});
    return run;
  }
  async function readRaw(): Promise<SettingsDoc | null> {
    try {
      const parsed: unknown = JSON.parse(String(await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
      return parsed && typeof parsed === 'object' ? (parsed as SettingsDoc) : null;
    } catch {
      return null;
    }
  }
  async function persist(doc: SettingsV3Doc | SettingsV2Doc | SettingsDoc): Promise<void> {
    await fs.mkdir(dataRoot, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tmp, JSON.stringify(doc, null, 2), 'utf8');
    } catch (e: unknown) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
    // Same Windows transient EPERM/EBUSY retry as library/store.js atomicWrite.
    for (let i = 0; ; i++) {
      try {
        await fs.rename(tmp, file);
        break;
      } catch (e: unknown) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(String(errorLike(e).code)) || i >= 5) {
          await fs.rm(tmp, { force: true }).catch(() => {});
          throw e;
        }
        await new Promise<void>((r) => setTimeout(r, 5 * (i + 1)));
      }
    }
    try {
      await fs.chmod(file, 0o600);
    } catch {}
  }
  async function loadSettings(): Promise<Settings> {
    return normalizeSettings(await readRaw());
  }

  /** Move legacy plaintext secrets into credentials and rewrite settings as schema 3. */
  function ensureMigrated(): Promise<MigrationResult> {
    return queue(async (): Promise<MigrationResult> => {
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
            (current) =>
              current || { kind: 'grant', payload: { version: 1, cookie: legacy.biliCookie, uid: asString(raw.bili?.uid), uname: asString(raw.bili?.nickname), savedAt: now() } }
          );
          migratedBili = true;
        }
        if (legacy.youtubeCookiesPath) {
          let content = '';
          try {
            content = await fs.readFile(legacy.youtubeCookiesPath, 'utf8');
          } catch {}
          if (content) {
            await creds.modifyRecord(CREDENTIAL_KEYS.youtubeCookies, (current) => current || { kind: 'grant', payload: { version: 1, content, savedAt: now() } });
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
      } catch (e: unknown) {
        return { status: 'blocked', migrated: false, error: String(errorLike(e).message || e) };
      }
    });
  }

  function saveSettings(patch: Partial<Settings>): Promise<Settings> {
    return ensureMigrated().then((migration) =>
      queue(async (): Promise<Settings> => {
        const raw = await readRaw();
        const next: Settings = normalizeSettings(raw);
        for (const k of SETTINGS_KEYS) if (patch && Object.hasOwn(patch, k)) Reflect.set(next, k, Reflect.get(patch, k));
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
  async function readSecrets(): Promise<Secrets> {
    let migration: MigrationResult = { status: 'clean', migrated: false };
    try {
      migration = await ensureMigrated();
    } catch (e: unknown) {
      migration = { status: 'blocked', migrated: false, error: String(errorLike(e).message || e) };
    }
    const creds = getCredentials();
    const bili = { cookie: '', uid: '', uname: '' };
    let youtubeContent = '';
    const siteCookies: Record<string, { content: string }> = {};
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
      try {
        const rec = await creds.readRecord(CREDENTIAL_KEYS.siteCookies);
        const map = rec?.payload?.['sites'];
        if (map && typeof map === 'object' && !Array.isArray(map)) {
          for (const [h, c] of Object.entries(map as Record<string, unknown>)) if (typeof c === 'string' && c) siteCookies[h] = { content: c };
        }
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
    return {
      bilibili: bili,
      youtube: { content: youtubeContent },
      sites: siteCookies,
      credentialsAvailable: Boolean(creds),
      migration: migration.status === 'migrated' ? 'clean' : migration.status,
    };
  }

  async function requireCredentials(): Promise<CredentialsService> {
    const creds = getCredentials();
    if (!creds) throw new CredentialsUnavailableError();
    return creds;
  }
  async function setBilibiliCookie(cookie: string, { uid = '', uname = '' }: { uid?: string; uname?: string } = {}): Promise<void> {
    const creds = await requireCredentials();
    await ensureMigrated();
    await creds.modifyRecord(CREDENTIAL_KEYS.bilibili, () => ({ kind: 'grant', payload: { version: 1, cookie, uid, uname, savedAt: now() } }));
  }
  async function clearBilibiliCookie(): Promise<boolean> {
    const creds = await requireCredentials();
    await ensureMigrated();
    const existed = Boolean(await creds.readRecord(CREDENTIAL_KEYS.bilibili).catch(() => null));
    await creds.deleteRecord(CREDENTIAL_KEYS.bilibili);
    return existed;
  }
  async function setYoutubeCookies(content: string): Promise<void> {
    const creds = await requireCredentials();
    await ensureMigrated();
    await creds.modifyRecord(CREDENTIAL_KEYS.youtubeCookies, () => ({ kind: 'grant', payload: { version: 1, content, savedAt: now() } }));
  }
  /** Set (or replace) the generic-site cookies for one hostname in the shared credential record. */
  async function setSiteCookies(host: string, content: string): Promise<void> {
    const h = host.trim().toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(h) || h.length > 253) throw new Error('无效的站点 host');
    const creds = await requireCredentials();
    await ensureMigrated();
    await creds.modifyRecord(CREDENTIAL_KEYS.siteCookies, (current) => {
      const prev = current?.payload?.['sites'];
      const sites: Record<string, string> = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as Record<string, string>) } : {};
      if (content) sites[h] = content;
      else delete sites[h];
      return { kind: 'grant', payload: { version: 1, sites, savedAt: now() } };
    });
  }
  /** Remove one hostname's generic-site cookies; returns whether anything was deleted. */
  async function clearSiteCookies(host: string): Promise<{ deleted: boolean }> {
    const h = host.trim().toLowerCase();
    const creds = getCredentials();
    if (!creds) return { deleted: false };
    let existed = false;
    await creds.modifyRecord(CREDENTIAL_KEYS.siteCookies, (current) => {
      const prev = current?.payload?.['sites'];
      const sites: Record<string, string> = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as Record<string, string>) } : {};
      existed = Object.hasOwn(sites, h);
      delete sites[h];
      return { kind: 'grant', payload: { version: 1, sites, savedAt: now() } };
    });
    return { deleted: existed };
  }
  async function clearYoutubeCookies(): Promise<{ deleted: boolean }> {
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
        const cleared: SettingsDoc = { ...(rawBefore ?? {}), youtube: { ...(rawBefore?.youtube ?? {}), cookiesPath: '' } };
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
  async function clearOwnLegacyCookieFile(): Promise<boolean> {
    try {
      await fs.rm(legacyYoutubeFile, { force: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Remove temporary cookie files left behind by crashed runs (older than maxAgeMs). */
  async function cleanupStaleTempCookies(maxAgeMs: number = 24 * 60 * 60 * 1000): Promise<number> {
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
    setSiteCookies,
    clearSiteCookies,
    cleanupStaleTempCookies,
    clearOwnLegacyCookieFile,
  };
}
