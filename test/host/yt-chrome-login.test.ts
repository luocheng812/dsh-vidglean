/** Tests for the throwaway Chrome YouTube login session + /yt-login routes (no real browser). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createChromeLogin, findChrome, toNetscapeCookies, summarizeCookies } from '../../src/host/media/chrome-login.ts';
import type { RouteContext } from '../../src/host/http/http.ts';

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
