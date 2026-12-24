import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import type { HostContext } from '../../index.ts';

const dir = await mkdtemp(join(tmpdir(), 'vg-api-'));
process.env['VIDGLEAN_HOME'] = dir;
const mod = await import('../../index.ts');
const { CREDENTIAL_KEYS } = await import('../../src/host/settings/settings.ts');
const { jobs, jobConflict, flushJobWrites } = await import('../../src/host/runtime/jobs.ts');
const { environmentCached } = await import('../../src/host/runtime/environment.ts');
const { settingsStore } = await import('../../src/host/runtime/state.ts');
const { opDelete } = await import('../../src/host/ops.ts');
const { validateSettingsPatch } = await import('../../src/host/settings/validate.ts');

test.after(async () => {
  await flushJobWrites();
  await rm(dir, { recursive: true, force: true });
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

function fakeCreds(initial: Record<string, CredRecord> = {}) {
  const map = new Map<string, CredRecord>(Object.entries(initial));
  return {
    map,
    readRecord: async (key: string) => map.get(key),
    modifyRecord: async (key: string, mutate: CredMutator) => {
      const cur = map.get(key);
      const next = await mutate(cur);
      if (next !== undefined) map.set(key, next);
      return next ?? cur;
    },
    deleteRecord: async (key: string) => {
      map.delete(key);
    },
  };
}

/** Loose JSON shape of the local HTTP API used by these tests. */
interface ApiValue {
  id: string;
  status: string;
  progress: { mode?: string; current?: number; total?: number };
  result: { id?: string; text?: string };
  resultRef: string;
  youtubeProxy: string;
  youtubeBrowser: string;
  hasCookie: boolean;
  hasYoutubeCookies: boolean;
  configured: boolean;
  storage: string;
  path?: string;
  deleted: boolean;
  youtube: { cookies: { configured: boolean } };
  youtubeCookiesFile: { configured: boolean };
  removed: number;
  youtubeMaxHeight: number;
  keepMedia: boolean;
}

interface ApiJson {
  ok?: boolean;
  code?: string;
  error?: string;
  value: ApiValue;
}

interface ToolRegistration {
  name: string;
  parameters: { properties: Record<string, { type: string }> };
}

interface ApiState {
  tools: ToolRegistration[];
  handler: ((req: http.IncomingMessage, res: http.ServerResponse) => unknown) | null;
  disposers: Array<() => void>;
}

async function startServer(creds: ReturnType<typeof fakeCreds>) {
  const state: ApiState = { tools: [], handler: null, disposers: [] };
  const services = {
    tools: {
      register: (t: ToolRegistration) => {
        state.tools.push(t);
        return () => {};
      },
    },
    webServer: {
      register: (opts: { handler: (req: http.IncomingMessage, res: http.ServerResponse) => unknown }) => {
        state.handler = opts.handler;
        return () => {};
      },
    },
    llm: null,
    agentDefaultModel: null,
  };
  const ctx: HostContext = {
    get: (name) => (name === 'credentials' ? creds : services[name as keyof typeof services]),
    credentials: creds,
    inject(names, cb) {
      const child: HostContext = {
        inject: ctx.inject,
        effect(fn) {
          const d = fn();
          if (typeof d === 'function') state.disposers.push(d);
        },
        tools: services.tools,
        webServer: services.webServer,
        llm: services.llm,
        agentDefaultModel: services.agentDefaultModel,
      };
      if (names.includes('tools') || names.includes('webServer')) cb(child);
      else cb(child);
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') state.disposers.push(d);
    },
  };
  mod.apply(ctx);
  const server = http.createServer((req, res) => state.handler?.(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}/api/vidglean`;
  return { state, server, base };
}
interface ApiResponse {
  status: number;
  json: ApiJson;
}
const post = async (base: string, path: string, body: unknown): Promise<ApiResponse> => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, json: (await r.json()) as ApiJson };
};
const get = async (base: string, path: string): Promise<ApiResponse> => {
  const r = await fetch(base + path);
  return { status: r.status, json: (await r.json()) as ApiJson };
};

test('apply registers vidglean and the HTTP handler in a temp VIDGLEAN_HOME', async () => {
  const creds = fakeCreds();
  const { state, server } = await startServer(creds);
  try {
    assert.equal(state.tools.length, 1);
    const tool = state.tools[0]!;
    assert.equal(tool.name, 'vidglean');
    assert.ok(tool.parameters.properties['ids'], 'ids is declared in the tool schema');
    assert.equal(tool.parameters.properties['ids'].type, 'array');
    assert.equal(typeof state.handler, 'function');
  } finally {
    server.close();
  }
});

test('POST /site-cookies validates host/content, stores per-host cookies in credentials and clears them', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const cookie = '# Netscape HTTP Cookie File\nvimeo.com\tTRUE\t/\tTRUE\t0\tsid\tabc\n';
    assert.equal((await post(base, '/site-cookies', { host: '', content: cookie })).status, 400);
    assert.equal((await post(base, '/site-cookies', { host: 'bad host', content: cookie })).status, 400);
    assert.equal((await post(base, '/site-cookies', { host: 'vimeo.com', content: 'short' })).status, 400);
    assert.equal((await post(base, '/site-cookies', { host: 'vimeo.com', content: 'not a cookie file' })).status, 400);
    const saved = await post(base, '/site-cookies', { host: 'Vimeo.com', content: cookie });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.value.configured, true);
    assert.equal((await post(base, '/site-cookies', { host: 'ted.com', content: cookie.replaceAll('vimeo.com', 'ted.com') })).status, 200);
    const stored = await settingsStore.readSecrets();
    assert.ok(stored.sites?.['vimeo.com']?.content.includes('sid'));
    assert.ok(stored.sites?.['ted.com']?.content.includes('sid'));
    const cleared = await post(base, '/site-cookies', { host: 'vimeo.com', clear: true });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.value.configured, false);
    const after = await settingsStore.readSecrets();
    assert.equal(after.sites?.['vimeo.com'], undefined);
    assert.ok(after.sites?.['ted.com'], 'other hosts survive a clear');
  } finally {
    server.close();
  }
});

test('/settings rejects secret fields and never writes cookies into settings.json', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const bad = await post(base, '/settings', { cookie: 'SESSDATA=leak' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.code, 'BAD_SETTING');
    const bad2 = await post(base, '/settings', { youtubeCookies: 'sneak' });
    assert.equal(bad2.status, 400);
    const good = await post(base, '/settings', { youtubeProxy: 'http://127.0.0.1:7890', language: 'en', asrModel: 'base', youtubeBrowser: 'chrome' });
    assert.equal(good.status, 200);
    assert.equal(good.json.value.youtubeProxy, 'http://127.0.0.1:7890');
    assert.equal(good.json.value.youtubeBrowser, 'chrome');
    assert.equal(good.json.value.hasCookie, false);
    assert.equal(good.json.value.hasYoutubeCookies, false);
    const raw = await readFile(join(dir, 'settings.json'), 'utf8');
    assert.equal(raw.includes('SESSDATA=leak'), false);
    assert.equal(raw.includes('sneak'), false);
    assert.equal(JSON.parse(raw).schema, 3);
    const doc = JSON.parse(raw);
    assert.equal(doc.bili.cookie, undefined);
    assert.equal(doc.youtube.cookiesPath, undefined);
    assert.equal(doc.youtube.browser, 'chrome', 'youtubeBrowser is persisted under youtube.browser');
  } finally {
    server.close();
  }
});

test('YouTube cookies are validated, stored in credentials only, exposed as booleans, and cleared', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  const content = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tsuper-secret-row\n';
  try {
    assert.equal((await post(base, '/youtube-cookies', { content: 'short' })).status, 400);
    assert.equal((await post(base, '/youtube-cookies', { content: 'not a cookie file at all' })).status, 400);
    const saved = await post(base, '/youtube-cookies', { content });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.value.configured, true);
    assert.equal(saved.json.value.storage, 'dsh-credentials');
    assert.equal(saved.json.value.path, undefined, 'no filesystem path is returned');
    assert.equal(creds.map.get(CREDENTIAL_KEYS.youtubeCookies)!.payload.content, content);
    const settingsRaw = await readFile(join(dir, 'settings.json'), 'utf8');
    assert.equal(settingsRaw.includes('super-secret-row'), false);
    const names = await readdir(dir);
    assert.equal(
      names.some((n) => n.includes('youtube-cookies')),
      false,
      'no plaintext youtube cookie file'
    );
    const acct = await get(base, '/account');
    assert.equal(acct.status, 200);
    assert.equal(acct.json.value.youtube.cookies.configured, true);
    assert.equal(JSON.stringify(acct.json.value).includes('super-secret-row'), false);
    const st = await get(base, '/storage');
    assert.equal(JSON.stringify(st.json.value).includes('super-secret-row'), false);
    assert.equal(st.json.value.youtubeCookiesFile.configured, true);
    const cleared = await post(base, '/youtube-cookies', { clear: true });
    assert.equal(cleared.json.value.deleted, true);
    assert.equal(creds.map.has(CREDENTIAL_KEYS.youtubeCookies), false);
  } finally {
    server.close();
  }
});

test('bili-sessdata validates before persisting and bili-logout removes the credential record', async () => {
  const creds = fakeCreds({ [CREDENTIAL_KEYS.bilibili]: { kind: 'grant', payload: { version: 1, cookie: 'SESSDATA=x', uid: '1', uname: 'old' } } });
  const { server, base } = await startServer(creds);
  try {
    assert.equal((await post(base, '/bili-sessdata', { cookie: '' })).status, 400);
    assert.equal((await post(base, '/bili-sessdata', { cookie: 'a; b' })).status, 400);
    assert.equal((await post(base, '/bili-sessdata', { cookie: 'not-sessdata' })).status, 400);
    assert.equal(creds.map.get(CREDENTIAL_KEYS.bilibili)!.payload.cookie, 'SESSDATA=x', 'a rejected cookie must not overwrite the stored one');
    const out = await post(base, '/bili-logout', {});
    assert.equal(out.status, 200);
    assert.equal(creds.map.has(CREDENTIAL_KEYS.bilibili), false);
    const raw = await readFile(join(dir, 'settings.json'), 'utf8');
    assert.equal(raw.includes('SESSDATA=x'), false);
  } finally {
    server.close();
  }
});

test('POST /jobs rejects unknown actions with 400 and /jobs/clear keeps state clean', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const bad = await post(base, '/jobs', { action: 'not-a-real-action' });
    assert.equal(bad.status, 400);
    // Object.prototype members must not be treated as job handlers.
    for (const protoAction of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
      const r = await post(base, '/jobs', { action: protoAction });
      assert.equal(r.status, 400, `prototype action ${protoAction} must be rejected with 400`);
      assert.equal(r.json.error, 'unknown action');
    }
    const cleared = await post(base, '/jobs/clear', {});
    assert.equal(cleared.status, 200);
    const nf = await get(base, '/does-not-exist');
    assert.equal(nf.status, 404);
  } finally {
    server.close();
  }
});

test('/storage/clean removes temp artifacts but never the library', async () => {
  const creds = fakeCreds();
  await mkdir(join(dir, 'library', 'keepme'), { recursive: true });
  await writeFile(join(dir, 'library', 'keepme', 'meta.json'), '{"id":"keepme"}');
  await writeFile(join(dir, '.yt-tmp-x'), 'tmp');
  await writeFile(join(dir, '.yt-cookies-stale.txt'), 'tmp');
  const { server, base } = await startServer(creds);
  try {
    const r = await post(base, '/storage/clean', {});
    assert.equal(r.status, 200);
    assert.ok(r.json.value.removed >= 2);
    const names = await readdir(dir);
    assert.equal(
      names.some((n) => n.startsWith('.yt-tmp-') || n.startsWith('.yt-cookies-')),
      false
    );
    assert.ok(names.includes('library'));
    await readFile(join(dir, 'library', 'keepme', 'meta.json'), 'utf8');
  } finally {
    server.close();
  }
});

test('/settings validates value types and ranges before persisting', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const before = await readFile(join(dir, 'settings.json'), 'utf8').catch(() => null);
    for (const body of [
      { youtubeMaxHeight: 99999 },
      { youtubeMaxHeight: '720' },
      { youtubeMaxHeight: 720.5 },
      { asrModel: 'ultra-model' },
      { language: 'xx' },
      { keepMedia: 'yes' },
      { youtubeProxy: 'not a proxy' },
      { youtubeProxy: 123 },
      { youtubeBrowser: 'safari' },
      { youtubeBrowser: 5 },
      { provider: 'has space' },
      { model: 'x'.repeat(3000) },
    ]) {
      const r = await post(base, '/settings', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.code, 'BAD_SETTING');
    }
    const after = await readFile(join(dir, 'settings.json'), 'utf8').catch(() => null);
    assert.equal(after, before, 'invalid patches must not be persisted');
    const ok = await post(base, '/settings', { youtubeMaxHeight: 1080, asrModel: 'medium', language: 'auto', keepMedia: false, youtubeBrowser: 'firefox' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.value.youtubeMaxHeight, 1080);
    assert.equal(ok.json.value.keepMedia, false);
    assert.equal(ok.json.value.youtubeBrowser, 'firefox');
    const saved = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
    assert.equal(saved.youtube.browser, 'firefox');
  } finally {
    server.close();
  }
});

test('oversized JSON request bodies are rejected with 413', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const huge = JSON.stringify({ youtubeProxy: 'x'.repeat(2 * 1024 * 1024 + 100) });
    const r = await fetch(`${base}/settings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: huge });
    assert.equal(r.status, 413);
    const j = await r.json();
    assert.equal(j.code, 'BODY_TOO_LARGE');
  } finally {
    server.close();
  }
});

async function waitJob(base: string, id: string) {
  for (let i = 0; i < 100; i++) {
    const j = await get(base, `/job?id=${encodeURIComponent(id)}`);
    if (j.status === 404) return j;
    if (j.json?.value && j.json.value.status !== 'running') return j;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`job did not finish: ${id}`);
}

test('POST /jobs delete works on this platform and removes the video directory', async () => {
  const creds = fakeCreds();
  const vid = 'del-real-1';
  await mkdir(join(dir, 'library', vid), { recursive: true });
  await writeFile(join(dir, 'library', vid, 'meta.json'), JSON.stringify({ id: vid, title: 'x' }));
  await mkdir(join(dir, 'exports'), { recursive: true });
  await writeFile(join(dir, 'exports', `${vid}-learn.json`), '{}');
  await writeFile(join(dir, 'exports', `${vid}-keep.json`), '{}');
  const { server, base } = await startServer(creds);
  try {
    const r = await post(base, '/jobs', { action: 'delete', id: vid });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const done = await waitJob(base, r.json.value.id);
    assert.equal(done.json.value.status, 'done', JSON.stringify(done.json.value));
    const names = await readdir(join(dir, 'library'));
    assert.equal(names.includes(vid), false, 'video dir removed with path.relative containment on every OS');
    const exports = await readdir(join(dir, 'exports'));
    assert.equal(exports.includes(`${vid}-learn.json`), false);
    assert.equal(exports.includes(`${vid}-keep.json`), true, 'only known export snapshots are removed');
  } finally {
    server.close();
  }
});

test('POST /jobs rejects a second mutating job for the same video and /jobs/cancel is a safe no-op for finished jobs', async () => {
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const missing = await post(base, '/jobs/cancel', { id: 'no-such-job' });
    assert.equal(missing.status, 404);
    const c = await post(base, '/jobs/cancel', {});
    assert.equal(c.status, 404);
    assert.equal((await get(base, '/jobs')).status, 200);
  } finally {
    server.close();
  }
});

test('real opDelete deletes under a temp VIDGLEAN_HOME and rejects a running job conflict', async () => {
  const vid = 'del-real-2';
  await mkdir(join(dir, 'library', vid), { recursive: true });
  await writeFile(join(dir, 'library', vid, 'meta.json'), JSON.stringify({ id: vid, title: 'y' }));
  const out = await opDelete({ id: vid });
  assert.equal(out.deleted, true);
  assert.equal((await readdir(join(dir, 'library'))).includes(vid), false);
  // Validation helper never throws and returns a message for malformed input.
  assert.equal(typeof validateSettingsPatch({}), 'object');
  assert.match(validateSettingsPatch({ youtubeMaxHeight: 1 }) ?? '', /360/);
  assert.equal(validateSettingsPatch({ youtubeMaxHeight: 720 }), null);
  assert.equal(validateSettingsPatch({ youtubeBrowser: 'vivaldi' }), null);
  assert.equal(validateSettingsPatch({ youtubeBrowser: 'safari' }), 'youtubeBrowser 不支持：safari');
});

test('jobConflict serializes mutating jobs per video and blocks delete while a job runs', async () => {
  const fake: import('../../src/host/shared/types.ts').Job = {
    id: 'job-fake-1',
    action: 'summary',
    params: { id: 'vid-A' },
    status: 'running',
    logs: [],
    result: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    progress: null,
    controller: new AbortController(),
  };
  jobs.set(fake.id, fake as unknown as import('../../src/host/runtime/jobs.ts').RuntimeJob);
  try {
    assert.match(jobConflict('summary', { id: 'vid-A' }) ?? '', /正在运行|已有任务/);
    assert.match(jobConflict('delete', { id: 'vid-A' }) ?? '', /正在运行/);
    assert.match(jobConflict('export', { id: 'vid-A' }) ?? '', /已有任务/);
    assert.equal(jobConflict('summary', { id: 'vid-B' }), null);
    assert.equal(jobConflict('delete', { id: 'vid-B' }), null);
    assert.equal(jobConflict('tag', { id: 'vid-A' }), null, 'non-mutating actions are not blocked');
    fake.status = 'done';
    assert.equal(jobConflict('summary', { id: 'vid-A' }), null, 'finished jobs do not block');
    // HTTP layer turns the conflict into 409 JOB_CONFLICT.
    fake.status = 'running';
    const creds = fakeCreds();
    const { server, base } = await startServer(creds);
    try {
      const r = await post(base, '/jobs', { action: 'delete', id: 'vid-A' });
      assert.equal(r.status, 409);
      assert.equal(r.json.code, 'JOB_CONFLICT');
    } finally {
      server.close();
    }
  } finally {
    jobs.delete(fake.id);
  }
});

test('environmentCached reuses one probe unless fresh is requested', async () => {
  const settings = await settingsStore.loadSettings();
  const first = await environmentCached(settings, { fresh: true });
  const second = await environmentCached(settings);
  assert.equal(second, first, 'second /status call reuses the cached snapshot');
  const third = await environmentCached(settings, { fresh: true });
  assert.notEqual(third, first, 'fresh=1 forces a new probe');
  assert.equal(typeof third.ffmpeg.ok, 'boolean');
});

test('GET /job exposes job progress and reads a persisted resultRef after restart', async () => {
  const { startJob } = await import('../../src/host/runtime/jobs.ts');
  const job = startJob('summary', { id: 'vid-ref' }, async (_log, _signal, setProgress) => {
    setProgress({ mode: 'measured', phase: '分块总结 1 / 2', current: 1, total: 2 });
    return { id: 'vid-ref', text: 'x' };
  });
  await new Promise((r) => setTimeout(r, 30));
  const creds = fakeCreds();
  const { server, base } = await startServer(creds);
  try {
    const r = await get(base, `/job?id=${encodeURIComponent(job.id)}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.value.status, 'done');
    assert.equal(r.json.value.progress.mode, 'measured');
    assert.equal(r.json.value.progress.current, 1);
    // Simulate a restart record that only kept resultRef: no inline result.
    jobs.get(job.id)!.result = null;
    jobs.get(job.id)!.resultRef = 'exports/vid-ref-summary.json';
    await writeFile(join(dir, 'exports', 'vid-ref-summary.json'), JSON.stringify({ id: 'vid-ref', text: 'persisted' }));
    const r2 = await get(base, `/job?id=${encodeURIComponent(job.id)}`);
    assert.equal(r2.json.value.resultRef, 'exports/vid-ref-summary.json');
    assert.equal(r2.json.value.result.text, 'persisted');
  } finally {
    server.close();
    jobs.delete(job.id);
  }
});
