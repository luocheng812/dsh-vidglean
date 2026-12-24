/** Tests for the throwaway Chrome YouTube login session + /yt-login routes (no real browser). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createChromeLogin, findChrome, toNetscapeCookies, summarizeCookies } from '../../src/host/media/chrome-login.ts';
import type { RouteContext } from '../../src/host/http/http.ts';
import type { ChromeLoginDeps } from '../../src/host/media/chrome-login.ts';

const AUTH = [
  { name: 'SID', value: 'sid-v', domain: '.youtube.com', path: '/', secure: true, httpOnly: true, expires: 1900000000, hostOnly: false },
  { name: 'LOGIN_INFO', value: 'li-v', domain: '.youtube.com', path: '/', secure: true, httpOnly: false, expires: -1, hostOnly: false },
  { name: 'PREF', value: 'pref-v', domain: '.youtube.com', path: '/', secure: true, httpOnly: false, expires: 1900000000, hostOnly: false },
];
const VISITOR = [{ name: 'VISITOR_INFO1_LIVE', value: 'vis-v', domain: '.youtube.com', path: '/', secure: true, httpOnly: true, expires: 1900000000, hostOnly: false }];
const OTHER = [
  { name: 'NID', value: 'nid-v', domain: '.google.com', path: '/', secure: true, httpOnly: true, expires: 1900000000, hostOnly: false },
  { name: 'x', value: 'y', domain: '.example.com' },
];

interface CookieRow {
  name: string;
  value: string;
  domain: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  expires?: number;
  hostOnly?: boolean;
}

interface FakeChild extends EventEmitter {
  exitCode: number | null;
  killed: boolean;
  kill: () => void;
}

interface SpawnArgs {
  bin: string;
  args: string[];
}

interface FakeDeps {
  env: Record<string, string>;
  platform: string;
  existsSync: (p: string) => boolean;
  getFreePort: () => Promise<number>;
  mkdtemp: (prefix: string) => Promise<string>;
  rmrf: (dir: string) => Promise<void>;
  spawn: (bin: string, args: string[]) => FakeChild;
  fetchJson: (url: string) => Promise<{ webSocketDebuggerUrl: string }>;
  request: (ws: string, method: string) => Promise<Record<string, unknown>>;
  saveCookies: (content: string) => Promise<void>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

function fakeChild(): FakeChild {
  const c = new EventEmitter() as FakeChild;
  c.exitCode = null;
  c.killed = false;
  c.kill = () => {
    c.killed = true;
  };
  return c;
}

type ScriptedSocketMode = 'noise' | 'error-reply' | 'error-event' | 'close' | 'throw-send' | 'ctor-throw' | 'timeout';

/** Minimal WebSocket stand-in so the module's non-injected default CDP request can be exercised offline. */
function makeScriptedSockets(mode: ScriptedSocketMode) {
  class ScriptedSocket extends EventTarget {
    static created = 0;
    static instances: ScriptedSocket[] = [];
    readonly url: string;
    readonly index: number;
    sent: string[] = [];
    closed = 0;

    constructor(url: string) {
      super();
      this.index = ++ScriptedSocket.created;
      if (mode === 'ctor-throw' && this.index === 2) throw new Error('invalid websocket url');
      this.url = url;
      ScriptedSocket.instances.push(this);
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }

    send(data: string): void {
      this.sent.push(String(data));
      const req = JSON.parse(String(data)) as { method?: string };
      if (mode === 'noise' && this.index === 1) {
        this.deliver('not json');
        this.deliver(JSON.stringify([]));
        this.deliver(JSON.stringify({ id: 2, result: { cookies: VISITOR } }));
        this.deliver(JSON.stringify({ id: 1, result: { cookies: AUTH } }));
        return;
      }
      if (this.index === 2) {
        if (mode === 'error-reply') {
          this.deliver(JSON.stringify({ id: 1, error: { message: 'boom' } }));
          return;
        }
        if (mode === 'error-event') {
          this.dispatchEvent(new Event('error'));
          return;
        }
        if (mode === 'close') {
          this.dispatchEvent(new Event('close'));
          return;
        }
        if (mode === 'throw-send') throw new Error('send failed');
        if (mode === 'timeout') return;
      }
      const result = req.method === 'Storage.getCookies' ? { cookies: AUTH } : {};
      this.deliver(JSON.stringify({ id: 1, result }));
    }

    close(): void {
      this.closed++;
    }

    private deliver(data: string): void {
      const ev = new Event('message');
      Object.defineProperty(ev, 'data', { value: data });
      this.dispatchEvent(ev);
    }
  }
  return { ScriptedSocket, instances: ScriptedSocket.instances };
}

function depsWithout(h: ReturnType<typeof harness>, omit: Array<'request' | 'fetchJson' | 'getFreePort'>): ChromeLoginDeps {
  const deps: ChromeLoginDeps = { ...h.deps };
  for (const key of omit) delete deps[key];
  return deps;
}

/** Build a fake login environment whose CDP cookie jar is `state.jar` and whose browser is 'alive'. */
function harness({ jar = [], browser: _browser = 'chrome' }: { jar?: CookieRow[]; browser?: string } = {}) {
  const state: { jar: CookieRow[]; alive: boolean; closed: number; removed: string[]; saved: string | null; spawnArgs: SpawnArgs | null; t: number } = {
    jar,
    alive: true,
    closed: 0,
    removed: [],
    saved: null,
    spawnArgs: null,
    t: 1000,
  };
  const child = fakeChild();
  const deps: FakeDeps = {
    env: { VIDGLEAN_CHROME_BIN: 'C:/fake/chrome.exe' },
    platform: 'win32',
    existsSync: (p) => p === 'C:/fake/chrome.exe',
    getFreePort: async () => 9333,
    mkdtemp: async (prefix) => `${prefix}TEST`,
    rmrf: async (dir) => {
      state.removed.push(dir);
    },
    spawn: (bin, args) => {
      state.spawnArgs = { bin, args };
      return child;
    },
    fetchJson: async () => {
      if (!state.alive) throw new Error('ECONNREFUSED');
      return { webSocketDebuggerUrl: 'ws://127.0.0.1:9333/devtools/browser/x' };
    },
    request: async (_ws, method) => {
      if (method === 'Storage.getCookies') return { cookies: state.jar };
      if (method === 'Browser.close') {
        state.closed++;
        state.alive = false;
        return {};
      }
      return {};
    },
    saveCookies: async (content) => {
      state.saved = content;
    },
    now: () => state.t,
    sleep: async (ms) => {
      state.t += ms;
    },
  };
  const login = createChromeLogin(deps);
  return { login, state, child, deps };
}

test('findChrome picks an installed browser from env override and returns null when none exists', () => {
  assert.deepEqual(findChrome({ env: { VIDGLEAN_CHROME_BIN: 'C:/x/chrome.exe' }, platform: 'win32', existsSync: (p: string) => p === 'C:/x/chrome.exe' }), {
    bin: 'C:/x/chrome.exe',
    browser: 'chrome',
  });
  assert.equal(findChrome({ env: {}, platform: 'win32', existsSync: () => false }), null);
  const edge = findChrome({ env: {}, platform: 'win32', existsSync: (p: string) => String(p).includes('msedge.exe') });
  assert.ok(edge && edge.browser === 'edge', 'falls back to Edge when Chrome is absent');
  const linux = findChrome({ env: { PATH: '/usr/bin' }, platform: 'linux', existsSync: (p: string) => p === '/usr/bin/google-chrome' });
  assert.ok(linux && String(linux.bin).endsWith('google-chrome'));
  const mac = findChrome({ env: {}, platform: 'darwin', existsSync: (p: string) => String(p).includes('Google Chrome') });
  assert.ok(mac && mac.browser === 'chrome');
});

test('toNetscapeCookies emits a valid 7-column Netscape file for youtube/google cookies only', () => {
  const out = toNetscapeCookies([...AUTH, ...OTHER]);
  const lines = out.trim().split('\n');
  assert.match(lines[0] ?? '', /^# Netscape HTTP Cookie File/);
  const rows = lines.filter((l) => !l.startsWith('# ') && l.includes('\t'));
  assert.equal(rows.length, 4, '3 youtube + 1 google, example.com dropped');
  assert.equal(
    lines.some((l) => l.startsWith('#HttpOnly_')),
    true,
    'HttpOnly rows keep the #HttpOnly_ prefix'
  );
  const sid = rows.find((r) => r.includes('\tSID\t')) ?? '';
  assert.ok(sid.startsWith('#HttpOnly_.youtube.com\t'), 'HttpOnly marker prefixed to the domain');
  assert.equal(sid.split('\t').length, 7);
  assert.equal(sid.split('\t')[6], 'sid-v');
  const li = rows.find((r) => r.includes('LOGIN_INFO')) ?? '';
  assert.equal(li.split('\t')[4], '0', 'session cookies have expiry 0');
  assert.equal(li.split('\t')[1], 'TRUE', 'domain cookies are not host-only');
  // Host-only cookie (no leading dot) -> FALSE and no marker when not HttpOnly.
  const hostOnly = toNetscapeCookies([{ name: 'a', value: 'b', domain: 'youtube.com', path: '/', secure: false }]);
  assert.equal(hostOnly.includes('youtube.com\tFALSE\t/\tFALSE\t0\ta\tb'), true);
  assert.equal(toNetscapeCookies(null).includes('# Netscape'), true, 'empty input still yields a header');
});

test('summarizeCookies counts youtube cookies and detects a signed-in jar', () => {
  assert.deepEqual(summarizeCookies([...AUTH, ...OTHER]), { total: 5, yt: 3, loggedIn: true });
  assert.deepEqual(summarizeCookies(VISITOR), { total: 1, yt: 1, loggedIn: false });
  assert.deepEqual(summarizeCookies(null), { total: 0, yt: 0, loggedIn: false });
});

test('chrome login session: start opens a temp profile window, waits, then finish imports cookies and cleans up', async () => {
  const { login, state } = harness({ jar: VISITOR });
  let s = await login.start();
  assert.equal(s.active, true);
  assert.equal(s.phase, 'waiting');
  assert.equal(s.browser, 'chrome');
  assert.equal(s.loggedIn, false);
  const args = state.spawnArgs!.args;
  assert.ok(
    args.some((a: string) => a.startsWith('--user-data-dir=') && a.includes('vg-yt-login-')),
    'uses a throwaway profile'
  );
  assert.ok(
    args.some((a: string) => a.startsWith('--remote-debugging-port=')),
    'exposes a CDP port'
  );
  assert.ok(
    args.some((a: string) => a.includes('accounts.google.com')),
    'opens the Google sign-in page'
  );
  assert.equal(args.includes('--profile-directory=Default'), false, 'never points at the default profile');
  assert.equal(state.spawnArgs!.bin, 'C:/fake/chrome.exe');
  // Still waiting: finish refuses without saving anything.
  let r = await login.finish();
  assert.equal(r.ok, false);
  assert.equal(r.code, 'YT_LOGIN_NOT_READY');
  assert.equal(state.saved, null, 'no cookies saved before sign-in');
  // The user signs in -> poll surfaces loggedIn and finish persists a Netscape file.
  state.jar = [...AUTH, ...VISITOR];
  s = await login.status();
  assert.equal(s.loggedIn, true);
  assert.equal(s.ytCookieCount, 4);
  r = await login.finish();
  assert.equal(r.ok, true);
  assert.equal(r.value.configured, true);
  assert.equal(r.value.ytCookieCount, 4);
  assert.ok(r.value.bytes > 100);
  const savedText = state.saved as string | null;
  assert.ok(savedText && savedText.includes('# Netscape HTTP Cookie File'));
  assert.ok(savedText.includes('\tSID\tsid-v'));
  assert.equal(savedText.includes('example.com'), false);
  assert.equal(savedText.includes('VISITOR_INFO1_LIVE'), true, 'visitor cookies are kept too');
  assert.equal(state.closed, 1, 'the Chrome window is closed through Browser.close');
  assert.equal(state.removed.length, 1, 'the temp profile is deleted');
  const after = await login.status();
  assert.equal(after.active, false);
});

test('chrome login session: cancel closes the window and cleans up; a closed window reports closed', async () => {
  const { login, state, child } = harness({ jar: VISITOR });
  await login.start();
  await login.cancel();
  assert.equal(state.closed, 1);
  assert.equal(state.removed.length, 1);
  assert.deepEqual(await login.status(), { active: false, phase: 'idle' });
  // window closed by the user: exit event flips the session to closed
  await login.start();
  child.exitCode = 0;
  child.emit('exit', 0, null);
  const s = await login.status();
  assert.equal(s.active, false);
  assert.equal(s.phase, 'closed');
  const r = await login.finish();
  assert.equal(r.ok, false);
  assert.equal(r.code, 'YT_LOGIN_CLOSED');
  await login.cancel();
});

test('chrome login session: missing browser, expiry and CDP failures degrade without throwing', async () => {
  const none = createChromeLogin({ env: {}, platform: 'win32', existsSync: () => false });
  assert.deepEqual(await none.start(), { active: false, phase: 'no-browser' });
  assert.deepEqual(await none.finish(), { ok: false, phase: 'no-browser', code: 'YT_LOGIN_NONE', error: '没有正在进行的 Chrome 登录窗口。' });
  assert.equal(await none.cancel().then((r) => r.active), false);
  // TTL expiry disposes the abandoned session.
  const h = harness({ jar: VISITOR });
  await h.login.start();
  h.state.t += 16 * 60 * 1000;
  const exp = await h.login.status();
  assert.equal(exp.phase, 'expired');
  assert.equal(h.state.removed.length, 1);
  // CDP error while saving (second getCookies throws) returns a friendly code, not a throw.
  const h2 = harness({ jar: [...AUTH, ...VISITOR] });
  const orig = h2.deps.request;
  let calls = 0;
  h2.deps.request = async (ws, method) => {
    if (method === 'Storage.getCookies') {
      calls++;
      if (calls > 1) throw new Error('boom');
    }
    return orig(ws, method);
  };
  // rebuild with the patched request
  const login2 = createChromeLogin(h2.deps);
  await login2.start();
  h2.state.jar = [...AUTH, ...VISITOR];
  const r2 = await login2.finish();
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'YT_LOGIN_CDP');
  await login2.cancel();
});

test('chrome login session: status() does not expire a session while finish is importing cookies', async () => {
  const h = harness({ jar: AUTH });
  let releaseSave!: () => void;
  let saveStarted!: () => void;
  const started = new Promise<void>((r) => {
    saveStarted = r;
  });
  const origSave = h.deps.saveCookies;
  h.deps.saveCookies = async (c) => {
    saveStarted();
    await new Promise<void>((r) => {
      releaseSave = r;
    });
    await origSave(c);
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  const fin = login.finish();
  await started;
  h.state.t += 16 * 60 * 1000; // past the 15-minute TTL while saveCookies is still running
  const stPromise = login.status(); // must wait for finish instead of expiring/disposing underneath it
  releaseSave();
  const [st, f] = await Promise.all([stPromise, fin]);
  assert.equal(f.ok, true);
  assert.equal(st.active, false, 'session is already complete after finish');
  assert.equal(h.state.closed, 1, 'window closed once by finish, not twice');
  assert.equal(h.state.removed.length, 1);
});
test('chrome login session: cancel during an in-flight finish waits and does not close the window under it', async () => {
  const h = harness({ jar: AUTH });
  let releaseSave!: () => void;
  let saveStarted!: () => void;
  const started = new Promise<void>((r) => {
    saveStarted = r;
  });
  const origSave = h.deps.saveCookies;
  h.deps.saveCookies = async (c) => {
    saveStarted();
    await new Promise<void>((r) => {
      releaseSave = r;
    });
    await origSave(c);
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  const fin = login.finish();
  await started;
  let cancelDone = false;
  const can = login.cancel().then((r) => {
    cancelDone = true;
    return r;
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cancelDone, false, 'cancel waits while finish is still importing cookies');
  assert.equal(h.state.closed, 0, 'window is not closed while getCookies/save is in flight');
  releaseSave();
  const [f, c] = await Promise.all([fin, can]);
  assert.equal(f.ok, true);
  assert.equal(c.active, false);
  assert.equal(h.state.closed, 1, 'Browser.close called once in total');
  assert.equal(h.state.removed.length, 1, 'temp profile removed once');
});
test('chrome login session: concurrent finish calls share one save/dispose (no double credential write)', async () => {
  const h = harness({ jar: AUTH });
  let saves = 0;
  const origSave = h.deps.saveCookies;
  h.deps.saveCookies = async (c) => {
    saves++;
    await origSave(c);
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  const [a, b] = await Promise.all([login.finish(), login.finish()]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(saves, 1, 'cookies are saved once even when finish is called concurrently');
  assert.equal(h.state.closed, 1, 'Browser.close is called once');
  assert.equal(h.state.removed.length, 1, 'temp profile is removed once');
});
test('chrome login session: a synchronous spawn failure removes the just-created temp profile and reports error', async () => {
  const h = harness({ jar: VISITOR });
  h.deps.spawn = () => {
    throw new Error('spawn EACCES');
  };
  const login = createChromeLogin(h.deps);
  const r = await login.start();
  assert.equal(r.active, false);
  assert.equal(r.phase, 'error');
  assert.match(String(r.error), /EACCES/);
  assert.equal(h.state.removed.length, 1, 'leaked temp profile is removed when spawn throws');
  assert.equal(await login.finish().then((x) => x.code), 'YT_LOGIN_NONE');
});

test('chrome login routes: start/status/finish/cancel are wired and never echo cookie values', async () => {
  const routes = await import('../../src/host/http/routes/yt-login.ts');
  const calls: Array<{ route: string; payload: unknown }> = [];
  const fake = {
    start: async () => ({ active: true, phase: 'waiting', loggedIn: false }),
    status: async () => ({ active: true, phase: 'waiting', loggedIn: false }),
    finish: async () => ({ ok: true, value: { configured: true, bytes: 300, cookieCount: 5, ytCookieCount: 4 } }),
    cancel: async () => ({ active: false, phase: 'idle' }),
  };
  routes.setChromeLogin(fake);
  interface FakeRes {
    out: { status: number; body: string };
    writeHead(s: number): void;
    end(b: string): void;
  }
  const res = (): FakeRes => {
    const out = { status: 0, body: '' };
    return {
      out,
      writeHead(s: number) {
        out.status = s;
      },
      end(b: string) {
        out.body = b;
      },
    };
  };
  const routeCtx = (fakeRes: FakeRes) => ({ req: {}, res: fakeRes, url: new URL('http://x/'), settings: {}, ctx: null }) as unknown as RouteContext;
  try {
    let r = res();
    await routes.ytLoginStart(routeCtx(r));
    assert.equal(r.out.status, 200);
    assert.equal(JSON.parse(r.out.body).value.phase, 'waiting');
    r = res();
    await routes.ytLoginStatus(routeCtx(r));
    assert.equal(JSON.parse(r.out.body).value.loggedIn, false);
    r = res();
    await routes.ytLoginFinish(routeCtx(r));
    const ok = JSON.parse(r.out.body);
    assert.equal(ok.ok, true);
    assert.equal(ok.value.ytCookieCount, 4);
    assert.equal(r.out.body.includes('sid-v'), false, 'cookie values are never returned to the client');
    r = res();
    await routes.ytLoginCancel(routeCtx(r));
    assert.equal(JSON.parse(r.out.body).value.active, false);
    // Failure result is rendered as { ok:false, code } with HTTP 200 so the UI can localize it.
    routes.setChromeLogin({ ...fake, finish: async () => ({ ok: false, code: 'YT_LOGIN_NOT_READY', error: 'wait' }) });
    r = res();
    await routes.ytLoginFinish(routeCtx(r));
    const bad = JSON.parse(r.out.body);
    assert.equal(bad.ok, false);
    assert.equal(bad.code, 'YT_LOGIN_NOT_READY');
    assert.equal(calls.length, 0);
  } finally {
    routes.setChromeLogin();
  }
});

test('default CDP WebSocket request: reads Storage.getCookies, ignores non-JSON/wrong-id messages, closes the socket', async () => {
  const { ScriptedSocket, instances } = makeScriptedSockets('noise');
  const realWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = ScriptedSocket as unknown as typeof WebSocket;
  try {
    const h = harness({ jar: AUTH });
    const login = createChromeLogin(depsWithout(h, ['request']));
    await login.start();
    const s = await login.status();
    assert.equal(s.phase, 'waiting');
    assert.equal(s.loggedIn, true);
    assert.equal(s.cookieCount, 3);
    assert.equal(s.ytCookieCount, 3);
    assert.equal(instances.length, 1, 'status sent one CDP request');
    const sock = instances[0]!;
    assert.equal(sock.url, 'ws://127.0.0.1:9333/devtools/browser/x');
    assert.deepEqual(JSON.parse(sock.sent[0] ?? ''), { id: 1, method: 'Storage.getCookies', params: {} });
    assert.equal(sock.closed, 1, 'the socket is closed after the matching response');
    await login.cancel();
  } finally {
    globalThis.WebSocket = realWebSocket;
  }
});

test('default CDP WebSocket request: protocol errors surface as YT_LOGIN_CDP without saving cookies', async () => {
  const realWebSocket = globalThis.WebSocket;
  try {
    for (const mode of ['error-reply', 'error-event', 'close', 'throw-send', 'ctor-throw'] as const) {
      globalThis.WebSocket = makeScriptedSockets(mode).ScriptedSocket as unknown as typeof WebSocket;
      const h = harness({ jar: AUTH });
      const login = createChromeLogin(depsWithout(h, ['request']));
      await login.start();
      const r = await login.finish();
      assert.equal(r.ok, false, `${mode}: finish must fail`);
      assert.equal(r.code, 'YT_LOGIN_CDP', `${mode}: CDP failure code`);
      assert.equal(h.state.saved, null, `${mode}: nothing saved`);
      await login.cancel();
    }
  } finally {
    globalThis.WebSocket = realWebSocket;
  }
});

test('default CDP WebSocket request: a silent DevTools socket times out after 6s', async (t) => {
  const { ScriptedSocket, instances } = makeScriptedSockets('timeout');
  const realWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = ScriptedSocket as unknown as typeof WebSocket;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const h = harness({ jar: AUTH });
    const login = createChromeLogin(depsWithout(h, ['request']));
    await login.start();
    const pending = login.finish();
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(instances.length, 2, 'probe then cookie import both opened a socket');
    t.mock.timers.tick(6000);
    const r = await pending;
    assert.equal(r.ok, false);
    assert.equal(r.code, 'YT_LOGIN_CDP');
    assert.equal(h.state.saved, null);
    assert.equal(instances[1]!.closed, 1, 'timed-out socket is closed');
    await login.cancel();
  } finally {
    t.mock.timers.reset();
    globalThis.WebSocket = realWebSocket;
  }
});

test('default getFreePort allocates a local port that start passes to Chrome and the CDP probe', async () => {
  const h = harness({ jar: VISITOR });
  const versions: string[] = [];
  h.deps.fetchJson = async (url) => {
    versions.push(url);
    return { webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/browser/port' };
  };
  const login = createChromeLogin(depsWithout(h, ['getFreePort']));
  const s = await login.start();
  assert.equal(s.phase, 'waiting');
  const m = /^http:\/\/127\.0\.0\.1:(\d+)\/json\/version$/.exec(versions[0] ?? '');
  assert.ok(m, 'the probe URL uses the allocated loopback port');
  const port = Number(m[1]);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  assert.equal(h.state.spawnArgs!.args.includes(`--remote-debugging-port=${port}`), true);
  await login.cancel();
});

test('default fetchJson fetches /json/version with a timeout signal and parses its JSON', async () => {
  const h = harness({ jar: VISITOR });
  const realFetch = globalThis.fetch;
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:9333/devtools/browser/fetch' }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  try {
    const login = createChromeLogin(depsWithout(h, ['fetchJson']));
    const s = await login.start();
    assert.equal(s.phase, 'waiting');
    assert.equal(calls[0]!.url, 'http://127.0.0.1:9333/json/version');
    assert.ok(calls[0]!.init?.signal instanceof AbortSignal, 'fetch is bounded by an AbortSignal timeout');
    assert.equal(calls[0]!.init?.signal?.aborted, false);
    await login.cancel();
    assert.equal(h.state.removed.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('chrome login session: temp-profile removal retries after transient Windows locks and gives up after 5 failures', async () => {
  const h = harness({ jar: VISITOR });
  let attempts = 0;
  const sleeps: number[] = [];
  h.deps.rmrf = async () => {
    attempts++;
    if (attempts < 3) throw new Error('EBUSY');
  };
  h.deps.sleep = async (ms) => {
    sleeps.push(ms);
  };
  const login = createChromeLogin({ ...h.deps });
  await login.start();
  assert.deepEqual(await login.cancel(), { active: false, phase: 'idle' });
  assert.equal(attempts, 3, 'removal is retried until the lock clears');
  assert.deepEqual(sleeps, [300, 300]);

  const h2 = harness({ jar: VISITOR });
  let failed = 0;
  const waits: number[] = [];
  h2.deps.rmrf = async () => {
    failed++;
    throw new Error('EPERM');
  };
  h2.deps.sleep = async (ms) => {
    waits.push(ms);
  };
  const login2 = createChromeLogin({ ...h2.deps });
  await login2.start();
  assert.deepEqual(await login2.cancel(), { active: false, phase: 'idle' }, 'cancel still resolves when removal never succeeds');
  assert.equal(failed, 5);
  assert.equal(waits.length, 5);
});

test('chrome login session: a browser error event marks the session failed; a later start disposes it and relaunches', async () => {
  const h = harness({ jar: AUTH });
  const children: FakeChild[] = [];
  h.deps.spawn = () => {
    const c = fakeChild();
    children.push(c);
    return c;
  };
  h.deps.request = async (_ws, method) => {
    if (method === 'Browser.close') {
      h.state.closed++;
      return {};
    }
    return { cookies: h.state.jar };
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  assert.equal(children.length, 1);
  const again = await login.start();
  assert.equal(again.active, true);
  assert.equal(again.phase, 'waiting');
  assert.equal(children.length, 1, 'start on the live session reuses it instead of spawning another browser');
  children[0]!.emit('error', new Error('renderer failed'));
  let s = await login.status();
  assert.equal(s.phase, 'error');
  assert.equal(s.active, false);
  const restarted = await login.start();
  assert.equal(restarted.phase, 'waiting');
  assert.equal(children.length, 2, 'a failed session is replaced');
  assert.equal(children[0]!.killed, true);
  assert.equal(h.state.closed, 1, 'old window closed through CDP first');
  assert.equal(h.state.removed.length, 1, 'old temp profile removed');
  children[0]!.emit('error', new Error('late error from the old browser'));
  s = await login.status();
  assert.equal(s.phase, 'waiting', 'a stale child error must not poison the new session');
  assert.equal(s.active, true);
  await login.cancel();
  assert.equal(children[1]!.killed, true);
  assert.deepEqual(await login.status(), { active: false, phase: 'idle' });
});

test('chrome login session: start after the window closed disposes the old profile and opens a fresh session', async () => {
  const h = harness({ jar: VISITOR });
  const children: FakeChild[] = [];
  h.deps.spawn = () => {
    const c = fakeChild();
    children.push(c);
    return c;
  };
  h.deps.request = async (_ws, method) => {
    if (method === 'Browser.close') {
      h.state.closed++;
      return {};
    }
    return { cookies: h.state.jar };
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  children[0]!.exitCode = 0;
  children[0]!.emit('exit', 0, null);
  assert.equal((await login.status()).phase, 'closed');
  const r = await login.start();
  assert.equal(r.phase, 'waiting');
  assert.equal(children.length, 2);
  assert.equal(h.state.closed, 1);
  assert.equal(h.state.removed.length, 1);
  await login.cancel();
});

test('chrome login session: status keeps a starting session alive through CDP failures, then detects a dead child', async () => {
  const h = harness({ jar: VISITOR });
  h.deps.fetchJson = async () => {
    throw new Error('ECONNREFUSED');
  };
  h.deps.sleep = async (ms) => {
    h.state.t += ms + 20000; // let the start wait loop hit its 12s deadline without real waiting
  };
  const login = createChromeLogin(h.deps);
  let s = await login.start();
  assert.equal(s.phase, 'starting');
  assert.equal(s.active, true);
  s = await login.status();
  assert.equal(s.phase, 'starting', 'a failed probe while booting leaves the phase as starting');
  await login.cancel();
});

test('chrome login session: a browser that dies while a waiting session is probed is reported closed', async () => {
  const h = harness({ jar: VISITOR });
  let dieDuringFetch = false;
  h.deps.fetchJson = async () => {
    if (dieDuringFetch) {
      h.child.exitCode = 1; // the browser dies while the CDP probe is in flight
      throw new Error('ECONNREFUSED');
    }
    return { webSocketDebuggerUrl: 'ws://127.0.0.1:9333/devtools/browser/x' };
  };
  const login = createChromeLogin(h.deps);
  let s = await login.start();
  assert.equal(s.phase, 'waiting');
  dieDuringFetch = true;
  s = await login.status();
  assert.equal(s.phase, 'closed', 'a dead child discovered in the probe catch path becomes closed');
  assert.equal(s.active, false);
  assert.equal((await login.finish()).code, 'YT_LOGIN_CLOSED');
  await login.cancel();
});

test('chrome login session: status degrades to waiting when a live browser is temporarily unreachable on CDP', async () => {
  const h = harness({ jar: VISITOR });
  let fail = false;
  h.deps.fetchJson = async () => {
    if (fail) throw new Error('ECONNREFUSED');
    return { webSocketDebuggerUrl: 'ws://127.0.0.1:9333/devtools/browser/x' };
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  fail = true;
  const s = await login.status();
  assert.equal(s.phase, 'waiting');
  assert.equal(s.active, true, 'a transient CDP failure does not close a live browser session');
  await login.cancel();
});

test('chrome login session: cookies that stop looking signed in between probe and import are rejected as not ready', async () => {
  const h = harness({ jar: AUTH });
  let getCookies = 0;
  h.deps.request = async (_ws, method) => {
    if (method === 'Storage.getCookies') {
      getCookies++;
      return { cookies: getCookies === 1 ? AUTH : VISITOR };
    }
    return {};
  };
  const login = createChromeLogin(h.deps);
  await login.start();
  const r = await login.finish();
  assert.equal(r.ok, false);
  assert.equal(r.code, 'YT_LOGIN_NOT_READY');
  assert.equal(r.phase, 'waiting');
  assert.equal(getCookies, 2, 'probe saw auth, the import re-read the now-visitor jar');
  assert.equal(h.state.saved, null, 'a jar without auth cookies must never be persisted');
  assert.equal(h.state.removed.length, 0, 'the window stays open so the user can sign in again and retry');
  await login.cancel();
});
