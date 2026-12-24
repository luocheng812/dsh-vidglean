import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, stat, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSettingsStore, CREDENTIAL_KEYS } from '../../src/host/settings/settings.ts';
import { withTempYoutubeCookies, TEMP_COOKIE_PREFIX } from '../../src/host/settings/cookie-files.ts';

/** Every temp settings dir created below; removed once after the file finishes. */
const tempDirs: string[] = [];
async function makeTempDir() {
  const d = await mkdtemp(join(tmpdir(), 'vg-settings-'));
  tempDirs.push(d);
  return d;
}
test.after(async () => {
  for (const d of tempDirs) await rm(d, { recursive: true, force: true });
});

interface CredRecord {
  kind: string;
  payload: {
    version?: number;
    cookie?: string;
    uid?: string;
    uname?: string;
    content?: string;
    savedAt?: string;
  };
}

type CredMutator = (current: CredRecord | undefined) => CredRecord | undefined | Promise<CredRecord | undefined>;

function fakeCreds(records: Record<string, CredRecord> = {}) {
  const map = new Map<string, CredRecord>(Object.entries(records));
  return {
    map,
    async readRecord(key: string): Promise<CredRecord | undefined> {
      return map.get(key);
    },
    async modifyRecord(key: string, mutate: CredMutator): Promise<CredRecord | undefined> {
      const cur = map.get(key);
      const next = await mutate(cur);
      if (next !== undefined) map.set(key, next);
      return next ?? cur;
    },
    async deleteRecord(key: string): Promise<void> {
      map.delete(key);
    },
  };
}
const LEGACY = {
  schema: 2,
  bili: { cookie: 'SESSDATA=legacy-secret', uid: '123', nickname: 'tester', lastVerifiedAt: null },
  youtube: { proxy: 'http://127.0.0.1:7890', cookiesPath: '', maxHeight: 480 },
  transcribe: { asrModel: 'base', language: 'en', keepMedia: false },
  provider: 'p',
  model: 'm',
};

test('schema 2 -> schema 3 migration moves secrets into credential records and strips them from settings.json', async () => {
  const dir = await makeTempDir();
  const cookies = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tsecret-cookie-row\n';
  await writeFile(join(dir, 'youtube-cookies.txt'), cookies);
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ ...LEGACY, youtube: { ...LEGACY.youtube, cookiesPath: join(dir, 'youtube-cookies.txt') } }));
  const creds = fakeCreds();
  const current = creds;
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => current });
  const migrated = await store.ensureMigrated();
  assert.equal(migrated.status, 'migrated');
  assert.equal(migrated.migratedBili, true);
  assert.equal(migrated.migratedYoutube, true);
  const raw = await readFile(join(dir, 'settings.json'), 'utf8');
  assert.equal(raw.includes('legacy-secret'), false, 'bilibili cookie must leave settings.json');
  assert.equal(raw.includes('secret-cookie-row'), false, 'YouTube cookies must leave settings.json');
  const doc = JSON.parse(raw);
  assert.equal(doc.schema, 3);
  assert.equal(doc.bili.cookie, undefined);
  assert.equal(doc.youtube.cookiesPath, undefined);
  assert.equal(doc.transcribe.asrModel, 'base');
  assert.equal(doc.youtube.maxHeight, 480);
  assert.equal(creds.map.get(CREDENTIAL_KEYS.bilibili)!.kind, 'grant');
  assert.equal(creds.map.get(CREDENTIAL_KEYS.bilibili)!.payload.cookie, 'SESSDATA=legacy-secret');
  assert.equal(creds.map.get(CREDENTIAL_KEYS.youtubeCookies)!.payload.content, cookies);
  await assert.rejects(stat(join(dir, 'youtube-cookies.txt')), 'own legacy cookie file is removed after migration');
  const again = await store.ensureMigrated();
  assert.equal(again.status, 'clean', 'migration is idempotent');
});

test('readSecrets exposes migrated credentials and reports clean migration state', async () => {
  const dir = await makeTempDir();
  await writeFile(join(dir, 'youtube-cookies.txt'), '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tsecret-cookie-row\n');
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ ...LEGACY, youtube: { ...LEGACY.youtube, cookiesPath: join(dir, 'youtube-cookies.txt') } }));
  const creds = fakeCreds();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => creds });
  const secrets = await store.readSecrets();
  assert.equal(secrets.credentialsAvailable, true);
  assert.equal(secrets.bilibili.cookie, 'SESSDATA=legacy-secret');
  assert.equal(secrets.bilibili.uid, '123');
  assert.equal(secrets.bilibili.uname, 'tester');
  assert.match(secrets.youtube.content, /secret-cookie-row/);
  assert.equal(secrets.migration, 'clean');
});

test('without a credentials service legacy secrets are preserved (not deleted) and still readable', async () => {
  const dir = await makeTempDir();
  await writeFile(join(dir, 'youtube-cookies.txt'), '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tkeepme\n');
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ ...LEGACY, youtube: { ...LEGACY.youtube, cookiesPath: join(dir, 'youtube-cookies.txt') } }));
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => null });
  const res = await store.ensureMigrated();
  assert.equal(res.status, 'blocked');
  const raw = await readFile(join(dir, 'settings.json'), 'utf8');
  assert.equal(raw.includes('legacy-secret'), true, 'legacy cookie must not be dropped');
  const secrets = await store.readSecrets();
  assert.equal(secrets.credentialsAvailable, false);
  assert.equal(secrets.bilibili.cookie, 'SESSDATA=legacy-secret');
  assert.match(secrets.youtube.content, /keepme/);
  assert.equal(secrets.migration, 'blocked');
  const saved = await store.saveSettings({ language: 'en' });
  assert.equal(saved.language, 'en');
  const after = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
  assert.equal(after.bili.cookie, 'SESSDATA=legacy-secret', 'settings save keeps legacy cookie when no credential service exists');
});

test('set / read / clear bilibili credential record and settings stay secret-free', async () => {
  const dir = await makeTempDir();
  const creds = fakeCreds();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => creds });
  await store.setBilibiliCookie('SESSDATA=abc', { uid: '1', uname: 'u' });
  assert.equal((await store.readSecrets()).bilibili.cookie, 'SESSDATA=abc');
  await store.saveSettings({ youtubeProxy: 'http://127.0.0.1:7890', language: 'en' });
  const raw = await readFile(join(dir, 'settings.json'), 'utf8');
  assert.equal(raw.includes('SESSDATA=abc'), false);
  assert.equal(JSON.parse(raw).schema, 3);
  const existed = await store.clearBilibiliCookie();
  assert.equal(existed, true);
  assert.equal((await store.readSecrets()).bilibili.cookie, '');
  assert.equal(creds.map.has(CREDENTIAL_KEYS.bilibili), false);
});

test('YouTube cookies are stored as a grant record and cleared', async () => {
  const dir = await makeTempDir();
  const creds = fakeCreds();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => creds });
  const content = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tvalue123\n';
  await store.setYoutubeCookies(content);
  assert.equal((await store.readSecrets()).youtube.content, content);
  const cleared = await store.clearYoutubeCookies();
  assert.equal(cleared.deleted, true);
  assert.equal((await store.readSecrets()).youtube.content, '');
  assert.equal(await readFile(join(dir, 'settings.json'), 'utf8').catch(() => ''), '', 'no settings file written by cookie ops');
});

test('withTempYoutubeCookies writes a private temp file and always removes it', async () => {
  const dir = await makeTempDir();
  const content = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tvalue\n';
  let seen = '';
  await withTempYoutubeCookies(dir, content, async (file: string) => {
    assert.ok(file.startsWith(join(dir, TEMP_COOKIE_PREFIX)));
    seen = file;
    assert.equal(await readFile(file, 'utf8'), content);
  });
  await assert.rejects(stat(seen));
  await assert.rejects(
    withTempYoutubeCookies(dir, content, async () => {
      throw new Error('boom');
    }),
    /boom/
  );
  const left = (await import('node:fs/promises')).readdir;
  assert.deepEqual(
    (await left(dir)).filter((n) => n.startsWith(TEMP_COOKIE_PREFIX)),
    []
  );
  const empty = await withTempYoutubeCookies(dir, '', async (file: string) => file);
  assert.equal(empty, '');
});

test('cleanupStaleTempCookies removes only old temporary cookie files', async () => {
  const dir = await makeTempDir();
  const oldFile = join(dir, `${TEMP_COOKIE_PREFIX}old.txt`);
  const newFile = join(dir, `${TEMP_COOKIE_PREFIX}new.txt`);
  await mkdir(dir, { recursive: true });
  await writeFile(oldFile, 'x');
  await writeFile(newFile, 'y');
  const past = new Date(Date.now() - 48 * 3600 * 1000);
  await (await import('node:fs/promises')).utimes(oldFile, past, past);
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => null });
  const removed = await store.cleanupStaleTempCookies(24 * 3600 * 1000);
  assert.equal(removed, 1);
  await assert.rejects(stat(oldFile));
  await stat(newFile);
});

test('0.6.0 per-site settings: genericProxy/genericMaxHeight round-trip and legacy fallback', async () => {
  const dir = await makeTempDir();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => fakeCreds() });
  assert.equal((await store.loadSettings()).genericProxy, '');
  assert.equal((await store.loadSettings()).genericMaxHeight, 720);
  await store.saveSettings({ genericProxy: 'http://127.0.0.1:7890', genericMaxHeight: 480 });
  const cur = await store.loadSettings();
  assert.equal(cur.genericProxy, 'http://127.0.0.1:7890');
  assert.equal(cur.genericMaxHeight, 480);
  // schema 3 doc must have its own generic section, not overwrite youtube.*
  const raw = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
  assert.equal(raw.generic.proxy, 'http://127.0.0.1:7890');
  assert.equal(raw.generic.maxHeight, 480);
  assert.equal(raw.youtube.proxy, '');
  assert.equal(raw.youtube.maxHeight, 720);
  // Legacy schema-3 file with no generic block still normalizes to defaults.
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ schema: 3, youtube: { proxy: 'http://x:1', maxHeight: 720 } }));
  const legacy = await store.loadSettings();
  assert.equal(legacy.genericProxy, '');
  assert.equal(legacy.genericMaxHeight, 720);
  assert.equal(legacy.youtubeProxy, 'http://x:1');
});

test('0.6.0 validateSettingsPatch accepts generic fields and rejects bad values', async () => {
  const { validateSettingsPatch } = await import('../../src/host/settings/validate.ts');
  assert.equal(validateSettingsPatch({ genericProxy: 'http://127.0.0.1:7890', genericMaxHeight: 480 }), null);
  assert.equal(validateSettingsPatch({ genericProxy: '' }), null);
  assert.match(validateSettingsPatch({ genericProxy: 'not a proxy' }) ?? '', /genericProxy/);
  assert.match(validateSettingsPatch({ genericMaxHeight: 999 }) ?? '', /genericMaxHeight/);
  assert.match(validateSettingsPatch({ genericMaxHeight: '720' }) ?? '', /genericMaxHeight/);
});

test('youtubeBrowser: choices validation, schema 3 round-trip and legacy-schema fallback', async () => {
  const { validateSettingsPatch, YOUTUBE_BROWSER_CHOICES } = await import('../../src/host/settings/validate.ts');
  const { HTTP_WRITABLE_SETTINGS, DEFAULT_SETTINGS, SETTINGS_KEYS, youtubeCookieSource } = await import('../../src/host/settings/settings.ts');
  assert.deepEqual([...YOUTUBE_BROWSER_CHOICES], ['chrome', 'edge', 'firefox', 'brave', 'chromium', 'opera', 'vivaldi']);
  assert.equal(DEFAULT_SETTINGS.youtubeBrowser, '');
  assert.ok(SETTINGS_KEYS.includes('youtubeBrowser'));
  assert.ok(HTTP_WRITABLE_SETTINGS.includes('youtubeBrowser'));
  assert.equal(validateSettingsPatch({ youtubeBrowser: '' }), null, 'empty string means no browser');
  for (const b of YOUTUBE_BROWSER_CHOICES) assert.equal(validateSettingsPatch({ youtubeBrowser: b }), null, b);
  assert.equal(validateSettingsPatch({ youtubeBrowser: 'safari' }), 'youtubeBrowser 不支持：safari');
  assert.equal(validateSettingsPatch({ youtubeBrowser: 'Chrome' }), 'youtubeBrowser 不支持：Chrome');
  assert.match(validateSettingsPatch({ youtubeBrowser: 123 }) ?? '', /youtubeBrowser 必须是字符串/);
  assert.match(validateSettingsPatch({ youtubeBrowser: true }) ?? '', /youtubeBrowser 必须是字符串/);
  const dir = await makeTempDir();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => fakeCreds() });
  assert.equal((await store.loadSettings()).youtubeBrowser, '');
  await store.saveSettings({ youtubeBrowser: 'brave', youtubeProxy: 'http://127.0.0.1:7890', youtubeMaxHeight: 480 });
  const loaded = await store.loadSettings();
  assert.equal(loaded.youtubeBrowser, 'brave');
  assert.equal(loaded.youtubeProxy, 'http://127.0.0.1:7890');
  assert.equal(loaded.youtubeMaxHeight, 480);
  const raw = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
  assert.equal(raw.schema, 3);
  assert.equal(raw.youtube.browser, 'brave');
  assert.equal(raw.youtube.maxHeight, 480);
  assert.equal(raw.youtube.proxy, 'http://127.0.0.1:7890');
  // Switching back to '' clears the saved browser; an unknown stored value normalizes to ''.
  await store.saveSettings({ youtubeBrowser: '' });
  assert.equal((await store.loadSettings()).youtubeBrowser, '');
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ schema: 3, youtube: { proxy: 'http://x:1', maxHeight: 720, browser: 'netscape' } }));
  assert.equal((await store.loadSettings()).youtubeBrowser, '');
  // Legacy schema 2 documents can carry youtube.browser too; migration keeps it in the v3 doc.
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ ...LEGACY, youtube: { ...LEGACY.youtube, browser: 'firefox' } }));
  const migrated = await store.ensureMigrated();
  assert.equal(migrated.status, 'migrated');
  const v3 = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
  assert.equal(v3.youtube.browser, 'firefox');
  assert.equal((await store.loadSettings()).youtubeBrowser, 'firefox');
  // Shared cookie-source helper: cookies file wins, then browser, then no login.
  assert.deepEqual(youtubeCookieSource({ youtubeBrowser: 'edge' }, { youtube: { content: 'c' } }), { mode: 'cookies', browser: 'edge', cookiesContent: 'c' });
  assert.deepEqual(youtubeCookieSource({ youtubeBrowser: 'edge' }, { youtube: { content: '' } }), { mode: 'browser', browser: 'edge', cookiesContent: '' });
  assert.deepEqual(youtubeCookieSource({}, undefined), { mode: 'none', browser: '', cookiesContent: '' });
  assert.deepEqual(youtubeCookieSource({ youtubeBrowser: 'netscape' }, {}), { mode: 'none', browser: '', cookiesContent: '' });
});

test('perSite: normalizeSettings keeps valid host overrides, drops invalid ones, and round-trips through saveSettings', async () => {
  const { normalizeSettings } = await import('../../src/host/settings/settings.ts');
  const dir = await makeTempDir();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => fakeCreds() });
  const norm = normalizeSettings({ schema: 3, perSite: { 'Vimeo.com': { proxy: 'http://p:1', maxHeight: 480 }, 'bad host': { proxy: 'x' }, empty: {} } });
  assert.deepEqual(norm.perSite, { 'vimeo.com': { proxy: 'http://p:1', maxHeight: 480 } });
  const saved = await store.saveSettings({ perSite: { 'vimeo.com': { proxy: 'http://p:1', maxHeight: 480 } } });
  assert.deepEqual(saved.perSite, { 'vimeo.com': { proxy: 'http://p:1', maxHeight: 480 } });
  const reread = await store.loadSettings();
  assert.deepEqual(reread.perSite, { 'vimeo.com': { proxy: 'http://p:1', maxHeight: 480 } });
});

test('perSite: validateSettingsPatch accepts valid hosts and rejects malformed ones', async () => {
  const { validateSettingsPatch } = await import('../../src/host/settings/validate.ts');
  assert.equal(validateSettingsPatch({ perSite: { 'vimeo.com': { proxy: 'http://127.0.0.1:7890', maxHeight: 720 } } }), null);
  assert.match(validateSettingsPatch({ perSite: { 'bad host': {} } }) ?? '', /host/);
  assert.match(validateSettingsPatch({ perSite: { 'vimeo.com': { maxHeight: 999 } } }) ?? '', /maxHeight/);
  assert.match(validateSettingsPatch({ perSite: [] }) ?? '', /perSite/);
});

test('setSiteCookies stores and clears per-host cookies in the credential record; readSecrets exposes sites', async () => {
  const dir = await makeTempDir();
  const creds = fakeCreds();
  const store = createSettingsStore({ dataRoot: dir, getCredentials: () => creds });
  await store.setSiteCookies('Vimeo.com', '# Netscape HTTP Cookie File\nvimeo.com\tTRUE\t/\tTRUE\t0\tsid\tabc\n');
  let sec = await store.readSecrets();
  assert.ok(sec.sites?.['vimeo.com']?.content.includes('sid'));
  await store.setSiteCookies('ted.com', '# Netscape HTTP Cookie File\nted.com\tTRUE\t/\tTRUE\t0\tsid\tdef\n');
  const both = await store.readSecrets();
  assert.equal(
    Object.keys(both.sites ?? {})
      .sort()
      .join(','),
    'ted.com,vimeo.com'
  );
  const del = await store.clearSiteCookies('vimeo.com');
  assert.deepEqual(del, { deleted: true });
  sec = await store.readSecrets();
  assert.equal(sec.sites?.['vimeo.com'], undefined);
  assert.ok(sec.sites?.['ted.com']);
  await assert.rejects(() => store.setSiteCookies('bad host', 'x'), /无效的站点 host/);
});
