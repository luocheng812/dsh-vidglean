import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const dir = await mkdtemp(join(tmpdir(), 'vg-api-'));
process.env.VIDGLEAN_HOME = dir;
const mod = await import('../lib/index.js');
const { CREDENTIAL_KEYS } = await import('../lib/settings.js');

function fakeCreds(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    readRecord: async (key) => map.get(key),
    modifyRecord: async (key, mutate) => {
      const cur = map.get(key);
      const next = await mutate(cur);
      if (next !== undefined) map.set(key, next);
      return next ?? cur;
    },
    deleteRecord: async (key) => {
      map.delete(key);
    },
  };
}

async function startServer(creds) {
  const state = { tools: [], handler: null, disposers: [] };
  const services = {
    tools: {
      register: (t) => {
        state.tools.push(t);
        return () => {};
      },
    },
    webServer: {
      register: (opts) => {
        state.handler = opts.handler;
        return () => {};
      },
    },
    llm: null,
    agentDefaultModel: null,
  };
  const ctx = {
    get: (name) => (name === 'credentials' ? creds : (services[name] ?? undefined)),
    credentials: creds,
    inject(names, cb) {
      const child = {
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
  const server = http.createServer((req, res) => state.handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/vidglean';
  return { state, server, base };
}
const post = async (base, path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, json: await r.json() };
};
const get = async (base, path) => {
  const r = await fetch(base + path);
  return { status: r.status, json: await r.json() };
};

test('apply registers video_study and the HTTP handler in a temp VIDGLEAN_HOME', async () => {
  const creds = fakeCreds();
  const { state, server } = await startServer(creds);
  try {
    assert.equal(state.tools.length, 1);
    assert.equal(state.tools[0].name, 'video_study');
    assert.ok(state.tools[0].parameters.properties.ids, 'ids is declared in the tool schema');
    assert.equal(state.tools[0].parameters.properties.ids.type, 'array');
    assert.equal(typeof state.handler, 'function');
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
    const good = await post(base, '/settings', { youtubeProxy: 'http://127.0.0.1:7890', language: 'en', asrModel: 'base' });
    assert.equal(good.status, 200);
    assert.equal(good.json.value.youtubeProxy, 'http://127.0.0.1:7890');
    assert.equal(good.json.value.hasCookie, false);
    assert.equal(good.json.value.hasYoutubeCookies, false);
    const raw = await readFile(join(dir, 'settings.json'), 'utf8');
    assert.equal(raw.includes('SESSDATA=leak'), false);
    assert.equal(raw.includes('sneak'), false);
    assert.equal(JSON.parse(raw).schema, 3);
    const doc = JSON.parse(raw);
    assert.equal(doc.bili.cookie, undefined);
    assert.equal(doc.youtube.cookiesPath, undefined);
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
    assert.equal(creds.map.get(CREDENTIAL_KEYS.youtubeCookies).payload.content, content);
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
    assert.equal(creds.map.get(CREDENTIAL_KEYS.bilibili).payload.cookie, 'SESSDATA=x', 'a rejected cookie must not overwrite the stored one');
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
