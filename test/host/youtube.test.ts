import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { type ChildProcess, type SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorLike } from '../../src/host/shared/errors.ts';
import * as yt from '../../src/host/media/youtube.ts';

// Hermetic: all yt-dlp runs go through an in-process fake spawn, and the binary override points at an
// empty temp file in a temp home so ensureYtdlp() never downloads anything. No network is used.
const HOME = await mkdtemp(join(tmpdir(), 'vg-youtube-'));
const FAKE_YTDLP = join(HOME, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
await writeFile(FAKE_YTDLP, '');
const PREV_YTDLP_BIN = process.env['VIDGLEAN_YTDLP_BIN'];
process.env['VIDGLEAN_YTDLP_BIN'] = FAKE_YTDLP;
after(async () => {
  if (PREV_YTDLP_BIN === undefined) delete process.env['VIDGLEAN_YTDLP_BIN'];
  else process.env['VIDGLEAN_YTDLP_BIN'] = PREV_YTDLP_BIN;
  await rm(HOME, { recursive: true, force: true });
});

test('ytdlpAssetName picks the official standalone release per platform', () => {
  assert.equal(yt.ytdlpAssetName('win32', 'x64'), 'yt-dlp.exe');
  assert.equal(yt.ytdlpAssetName('win32', 'arm64'), 'yt-dlp_win_arm64.zip');
  assert.equal(yt.ytdlpAssetName('linux', 'x64'), 'yt-dlp_linux');
  assert.equal(yt.ytdlpAssetName('linux', 'arm64'), 'yt-dlp_linux_aarch64');
  assert.equal(yt.ytdlpAssetName('darwin', 'arm64'), 'yt-dlp_macos');
  assert.equal(yt.ytdlpAssetName('freebsd', 'x64'), null);
});

test('normalizeMeta maps yt-dlp -J output to the ingest shape', () => {
  const m = yt.normalizeMeta({
    id: 'abc',
    title: 'T',
    channel: 'C',
    duration: 90,
    is_live: false,
    thumbnail: 'https://i.ytimg.com/x.jpg',
    view_count: 5,
    like_count: 2,
    upload_date: '20240102',
    subtitles: { en: [], 'zh-Hans': [] },
    automatic_captions: { en: [], ja: [] },
    chapters: [{ title: 'c', start_time: 0, end_time: 2 }],
  });
  assert.equal(m.title, 'T');
  assert.equal(m.channel, 'C');
  assert.deepEqual(m.subtitles, ['en', 'zh-Hans']);
  assert.deepEqual(m.automatic_captions, ['en', 'ja']);
  assert.equal(m.has_manual_en, true);
  assert.equal(m.chapters!.length, 1);
  assert.equal(m.view_count, 5);
});

test('parseJson3 still parses YouTube caption events', () => {
  const segs = yt.parseJson3({
    events: [
      { tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'hello' }] },
      { tStartMs: 1000, dDurationMs: 500, segs: [{ utf8: ' world' }] },
    ],
  });
  assert.equal(segs.length, 2);
  assert.equal(segs[0]!.text, 'hello');
  assert.equal(segs[1]!.end, 1.5);
});

test('formatArgs restricts every video fallback to height<=maxHeight (no bare /best)', () => {
  for (const h of [360, 480, 720, 1080]) {
    const args = yt.formatArgs('video', h);
    const fmt = args[args.indexOf('-f') + 1]!;
    const branches = fmt.split('/');
    assert.ok(branches.length >= 3, 'expected a fallback chain');
    for (const b of branches) {
      assert.ok(b.includes(`height<=${h}`), `branch must be height-limited: ${b}`);
      // 以 best/bestvideo 开头，且 height 约束紧随其后（而不是无约束的裸 best / bestvideo）
      assert.match(b, new RegExp(`^(best|bestvideo)\\[height<=${h}\\]`));
    }
    assert.equal(branches.includes('best'), false, 'no bare /best fallback');
    assert.equal(branches.includes('bestvideo+bestaudio'), false, 'no height-unlimited bestvideo+bestaudio');
    assert.equal(args[args.indexOf('--merge-output-format') + 1], 'mp4');
  }
});

test('formatArgs defaults to 720 and audio mode stays unrestricted', () => {
  const a = yt.formatArgs('video');
  assert.ok(a[a.indexOf('-f') + 1]!.includes('height<=720'));
  const audio = yt.formatArgs('audio', 360);
  assert.equal(audio[0], '-f');
  assert.equal(audio[1], 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best');
  assert.equal(audio.includes('--merge-output-format'), false);
  assert.equal(audio[audio.indexOf('-o') + 1], 'audio.%(ext)s');
  assert.equal(audio.join(' ').includes('height<='), false, 'audio mode must not be height-limited');
});

test('downloadArgs passes retries and keeps yt-dlp partial downloads enabled', () => {
  const args = yt.downloadArgs('https://example.com/v', { mode: 'video', maxHeight: 480, proxy: 'http://127.0.0.1:7890', cookies: 'c.txt' });
  assert.equal(args[args.indexOf('--retries') + 1], '3');
  assert.equal(args[args.indexOf('--fragment-retries') + 1], '3');
  assert.equal(args.includes('--no-part'), false, 'must not disable yt-dlp .part resume');
  assert.equal(args[args.indexOf('--proxy') + 1], 'http://127.0.0.1:7890');
  assert.equal(args[args.indexOf('--cookies') + 1], 'c.txt');
  assert.equal(args.at(-1), 'https://example.com/v');
  const fmt = args[args.indexOf('-f') + 1]!;
  assert.ok(fmt.includes('height<=480'));
  assert.equal(fmt.split('/').includes('best'), false);
  assert.ok(fmt.split('/').every((b: string) => b.includes('height<=480')));
  const audio = yt.downloadArgs('https://example.com/v', { mode: 'audio' });
  assert.equal(audio[audio.indexOf('-f') + 1], 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best');
  assert.equal(audio.includes('--retries'), true);
});

test('friendlyError maps missing formats to NO_FORMATS with maxHeight advice', () => {
  const e1 = yt.friendlyError('ERROR: Requested format is not available. Use --list-formats', 480)!;
  assert.equal(e1.code, 'NO_FORMATS');
  assert.match(e1.message, /≤480p/);
  assert.match(e1.message, /设置/);
  const e2 = yt.friendlyError('ERROR: No video formats found', 1080)!;
  assert.equal(e2.code, 'NO_FORMATS');
  assert.match(e2.message, /≤1080p/);
  assert.equal(yt.friendlyError('some other failure', 720), null);
});

test('netArgs and downloadArgs pass --cookies-from-browser only when no cookies file is given', () => {
  const browserArgs = yt.netArgs({ browser: 'chrome' });
  assert.equal(browserArgs[browserArgs.indexOf('--cookies-from-browser') + 1], 'chrome');
  assert.equal(browserArgs.includes('--cookies'), false);
  // An explicit cookies file wins; the browser is not passed alongside it.
  const cookieWins = yt.netArgs({ cookies: 'c.txt', browser: 'chrome' });
  assert.equal(cookieWins[cookieWins.indexOf('--cookies') + 1], 'c.txt');
  assert.equal(cookieWins.includes('--cookies-from-browser'), false);
  assert.deepEqual(yt.netArgs({}), []);
  assert.equal(yt.netArgs({ browser: '' }).length, 0);
  // downloadArgs forwards browser through netArgs, proxied or not.
  const args = yt.downloadArgs('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { browser: 'firefox', proxy: 'http://127.0.0.1:7890' });
  assert.equal(args[args.indexOf('--cookies-from-browser') + 1], 'firefox');
  assert.equal(args[args.indexOf('--proxy') + 1], 'http://127.0.0.1:7890');
  assert.equal(args.includes('--cookies'), false);
  const both = yt.downloadArgs('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { browser: 'firefox', cookies: 'c.txt' });
  assert.equal(both[both.indexOf('--cookies') + 1], 'c.txt');
  assert.equal(both.includes('--cookies-from-browser'), false);
});

test('friendlyError maps browser cookie read failures to actionable Chinese messages', () => {
  const locked = yt.friendlyError('ERROR: Could not copy Chrome cookie database. See https://github.com/yt-dlp/yt-dlp/issues/7271 for more info')!;
  assert.equal(locked.code, 'YOUTUBE_COOKIE_DB_LOCKED');
  assert.match(locked.message, /退出/);
  assert.match(locked.message, /cookies\.txt/);
  assert.match(locked.message, /Edge|Firefox/);
  const locked2 = yt.friendlyError('ERROR: failed to copy chrome cookie database')!;
  assert.equal(locked2.code, 'YOUTUBE_COOKIE_DB_LOCKED');
  const decrypt = yt.friendlyError('ERROR: Failed to decrypt with DPAPI. See https://github.com/yt-dlp/yt-dlp/issues/7271 for more info')!;
  assert.equal(decrypt.code, 'YOUTUBE_COOKIE_DECRYPT');
  assert.match(decrypt.message, /DPAPI/);
  assert.match(decrypt.message, /cookies\.txt/);
  const missing = yt.friendlyError('ERROR: could not find edge cookies database in "C:\\Users\\x\\AppData\\Local\\Microsoft\\Edge\\User Data"')!;
  assert.equal(missing.code, 'YOUTUBE_COOKIE_DB_MISSING');
  assert.match(missing.message, /没安装|配置文件/);
  const missing2 = yt.friendlyError('ERROR: cookies database not found')!;
  assert.equal(missing2.code, 'YOUTUBE_COOKIE_DB_MISSING');
  // The bot-check message now suggests the browser-cookie shortcut first and keeps the code stable.
  const bot = yt.friendlyError('ERROR: Sign in to confirm you\u2019re not a bot. Use --cookies-from-browser')!;
  assert.equal(bot.code, 'YOUTUBE_BOT');
  assert.match(bot.message, /从浏览器读取/);
  assert.ok(bot.message.indexOf('从浏览器读取') < bot.message.indexOf('cookies.txt'), 'browser shortcut comes before manual cookies.txt');
  assert.ok(bot.message.length <= 300);
});

/* ---------------- hermetic yt-dlp runner helpers ---------------- */

const YT_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

interface SpawnCall {
  cmd: string;
  args: string[];
  opts: SpawnOptions;
}

interface FakeChild extends EventEmitter {
  stdout: PassThrough;
  stderr: PassThrough;
  kill: () => boolean;
  unref: () => FakeChild;
}

interface SpawnModule {
  spawn: (cmd: string, args?: readonly string[], opts?: SpawnOptions) => ChildProcess;
}

interface FakeRun extends SpawnCall {
  child: FakeChild;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  close: (code?: number | null) => void;
  fail: (err: Error) => void;
  killed: boolean;
  onKill: (() => void) | null;
}

/** Patch child_process.spawn with an in-process fake child; handler decides stdout/stderr and exit. */
function withFakeYtdlp(handler: (run: FakeRun) => void | Promise<void>, fn: (runs: FakeRun[]) => void | Promise<void>) {
  const runs: FakeRun[] = [];
  const cp = childProcess as unknown as SpawnModule;
  const original = cp.spawn;
  cp.spawn = (cmd, args = [], opts = {}) => {
    const child = new EventEmitter() as FakeChild;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    let closed = false;
    const run: FakeRun = {
      cmd,
      args: [...args],
      opts,
      child,
      stdout: (text) => child.stdout.write(text),
      stderr: (text) => child.stderr.write(text),
      close: (code = 0) => {
        if (closed) return;
        closed = true;
        // Wait for both streams to flush so 'close' is observed after every stdout/stderr chunk.
        let pending = 2;
        const flushed = () => {
          if (--pending === 0) setImmediate(() => child.emit('close', code, null));
        };
        child.stdout.end(flushed);
        child.stderr.end(flushed);
      },
      fail: (err) => child.emit('error', err),
      killed: false,
      onKill: null,
    };
    child.kill = () => {
      run.killed = true;
      run.onKill?.();
      return true;
    };
    child.unref = () => child;
    runs.push(run);
    process.nextTick(() => {
      Promise.resolve(handler(run))
        .then(() => {
          if (!closed) run.close(0); // handlers that wrote files but did not end the child exit 0
        })
        .catch((e: unknown) => run.fail(e instanceof Error ? e : new Error(String(e))));
    });
    return child as unknown as ChildProcess;
  };
  syncBuiltinESMExports();
  return Promise.resolve()
    .then(() => fn(runs))
    .finally(() => {
      cp.spawn = original;
      syncBuiltinESMExports();
    });
}

async function withEnv(key: string, value: string | undefined, fn: () => void | Promise<void>) {
  const prev = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  try {
    await fn();
  } finally {
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
}

const PROXY_ENV_NAMES = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy'];

/** Snapshot/clear/set/restore proxy env vars. Windows env names are case-insensitive, so clear all four
 * before setting one to avoid a later undefined entry deleting an earlier value. */
async function withProxyEnv(set: Record<string, string>, fn: () => Promise<void>) {
  const prev = new Map<string, string | undefined>(PROXY_ENV_NAMES.map((n) => [n, process.env[n]]));
  for (const n of PROXY_ENV_NAMES) delete process.env[n];
  for (const [k, v] of Object.entries(set)) process.env[k] = v;
  try {
    await fn();
  } finally {
    for (const n of PROXY_ENV_NAMES) delete process.env[n];
    for (const [k, v] of prev) if (v !== undefined) process.env[k] = v;
  }
}

/* ---------------- pure input / argument boundary tests ---------------- */

test('isYouTube / extractId accept only YouTube-hosted, well-formed ids', () => {
  assert.equal(yt.isYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(yt.isYouTube('dQw4w9WgXcQ'), true);
  assert.equal(yt.isYouTube('https://youtu.be/dQw4w9WgXcQ?t=12'), true);
  assert.equal(yt.isYouTube('https://www.youtube.com/shorts/dQw4w9WgXcQ'), true);
  assert.equal(yt.isYouTube('https://example.com/watch?v=dQw4w9WgXcQ'), false);
  assert.equal(yt.isYouTube('https://notyoutube.com/watch?v=dQw4w9WgXcQ'), false);
  assert.equal(yt.isYouTube('https://www.youtube.com/watch?v=too-short'), false);
  assert.equal(yt.isYouTube('BV1xx411c7m'), false, 'Bilibili ids are not YouTube');
  assert.equal(yt.isYouTube(''), false);
  assert.equal(yt.isYouTube(null), false);
  assert.equal(yt.extractId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://www.youtube.com/v/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractId('https://www.youtube.com/channel/UC123'), null);
});

test('normalizeGenericUrl drops tracking params, sorts the rest and returns null for invalid input', () => {
  assert.equal(yt.normalizeGenericUrl('not a url'), null);
  assert.equal(yt.normalizeGenericUrl(''), null);
  assert.equal(yt.normalizeGenericUrl('   '), null);
  assert.equal(yt.normalizeGenericUrl(null), null);
  assert.equal(yt.normalizeGenericUrl('https://example.com/v?b=2&utm_source=x&a=1#frag'), 'https://example.com/v?a=1&b=2');
  assert.equal(yt.normalizeGenericUrl('https://example.com/v#t=10'), 'https://example.com/v');
  assert.equal(yt.normalizeGenericUrl('https://example.com/v?fbclid=abc&keep=1'), 'https://example.com/v?keep=1');
});

test('extractUrlIdLegacy and genericIdCandidates reject invalid generic URLs', () => {
  assert.equal(yt.extractUrlIdLegacy('not a url'), null);
  assert.equal(yt.extractUrlIdLegacy(''), null);
  assert.equal(yt.extractUrlId('not a url'), null);
  assert.deepEqual(yt.genericIdCandidates('not a url'), []);
  assert.deepEqual(yt.genericIdCandidates(''), []);
});

test('formatArgs falls back to 720 for empty/invalid maxHeight; downloadArgs forwards ffmpeg only when set', () => {
  for (const bad of [0, Number.NaN, undefined]) {
    const fmt = yt.formatArgs('video', bad)[1]!;
    assert.ok(fmt.includes('height<=720'), `maxHeight=${String(bad)} should fall back to 720`);
    assert.ok(fmt.split('/').every((b: string) => b.includes('height<=720')));
  }
  const args = yt.downloadArgs('https://example.com/v', { ffmpeg: '/opt/ffmpeg' });
  assert.equal(args[args.indexOf('--ffmpeg-location') + 1], '/opt/ffmpeg');
  assert.equal(yt.downloadArgs('https://example.com/v').includes('--ffmpeg-location'), false);
});

test('netArgs toggles --no-check-certificates only for the exact env flag', async () => {
  await withEnv('VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES', '1', () => {
    assert.ok(yt.netArgs({}).includes('--no-check-certificates'));
  });
  await withEnv('VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES', '0', () => {
    assert.equal(yt.netArgs({}).includes('--no-check-certificates'), false);
  });
  await withEnv('VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES', undefined, () => {
    assert.equal(yt.netArgs({}).includes('--no-check-certificates'), false);
  });
});

test('resolveProxy prefers explicit settings then env, else probes common local ports', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://env:1' }, async () => {
    assert.equal(await yt.resolveProxy({ youtubeProxy: ' http://yt:7890 ' }), 'http://yt:7890');
    assert.equal(await yt.resolveProxy({ proxy: 'http://general:8080' }), 'http://general:8080');
    assert.equal(await yt.resolveProxy({}), 'http://env:1');
  });
  await withProxyEnv({ https_proxy: 'http://env2:2' }, async () => {
    assert.equal(await yt.resolveProxy({}), 'http://env2:2');
  });
  await withProxyEnv({ ALL_PROXY: 'socks5://env3:3' }, async () => {
    assert.equal(await yt.resolveProxy({}), 'socks5://env3:3');
  });
  await withProxyEnv({}, async () => {
    // No explicit/env proxy: resolveProxy falls back to probing local port 7890 on 127.0.0.1.
    const originalConnect = net.connect;
    const tried: { host: string; port: number }[] = [];
    let acceptedPort = 0;
    (net as any).connect = (opts: { host: string; port: number }) => {
      tried.push({ host: opts.host, port: opts.port });
      const socket = new EventEmitter() as any;
      socket.destroy = () => {};
      socket.setTimeout = () => {};
      setImmediate(() => socket.emit(opts.port === acceptedPort ? 'connect' : 'error', new Error('fake tcp')));
      return socket;
    };
    syncBuiltinESMExports();
    try {
      assert.equal(await yt.resolveProxy({}), '', 'all probes refused -> no proxy');
      assert.deepEqual(tried, [
        { host: '127.0.0.1', port: 7890 },
        { host: '127.0.0.1', port: 7897 },
        { host: '127.0.0.1', port: 10809 },
        { host: '127.0.0.1', port: 1080 },
      ]);
      tried.length = 0;
      acceptedPort = 10809;
      assert.equal(await yt.resolveProxy({}), 'http://127.0.0.1:10809');
      assert.deepEqual(
        tried.map((t) => t.port),
        [7890, 7897, 10809],
        'probes stop at the first open port'
      );
    } finally {
      net.connect = originalConnect;
      syncBuiltinESMExports();
    }
  });
});

/* ---------------- getMeta / runYtDlp through a fake spawn ---------------- */

test('getMeta runs yt-dlp -J in outDir and normalizes its JSON stdout', async () => {
  const outDir = join(HOME, 'meta-ok');
  const info = { id: 'dQw4w9WgXcQ', title: 'Hello', channel: 'Chan', duration: 42, subtitles: { en: [] }, automatic_captions: { ja: [] } };
  await withFakeYtdlp(
    (run) => {
      const raw = JSON.stringify(info);
      run.stdout(raw.slice(0, 20));
      run.stdout(raw.slice(20));
      run.close(0);
    },
    async (runs) => {
      const meta = await yt.getMeta(YT_URL, { outDir, proxy: 'http://127.0.0.1:7890', cookies: 'c.txt' });
      assert.equal(meta.title, 'Hello');
      assert.equal(meta.duration, 42);
      assert.deepEqual(meta.subtitles, ['en']);
      assert.deepEqual(meta.automatic_captions, ['ja']);
      assert.equal(runs.length, 1);
      assert.equal(runs[0]!.cmd, FAKE_YTDLP);
      assert.equal(runs[0]!.args[0], '-J');
      assert.ok(runs[0]!.args.includes('--skip-download'));
      assert.ok(runs[0]!.args.includes('--no-playlist'));
      assert.equal(runs[0]!.args[runs[0]!.args.indexOf('--proxy') + 1], 'http://127.0.0.1:7890');
      assert.equal(runs[0]!.args.at(-1), YT_URL);
      assert.equal(runs[0]!.opts.cwd, outDir);
      assert.ok(existsSync(outDir), 'outDir is created before spawning');
    }
  );
});

test('getMeta maps non-zero exit stderr through friendlyError, and unknown failures to YOUTUBE_FAILED', async () => {
  await withFakeYtdlp(
    (run) => {
      run.stderr('ERROR: Private video. Sign in if you have been granted access');
      run.close(1);
    },
    async () => {
      await assert.rejects(yt.getMeta(YT_URL), (e) => errorLike(e).code === 'YOUTUBE_PRIVATE');
    }
  );
  await withFakeYtdlp(
    (run) => {
      run.stderr('ERROR: something odd happened');
      run.close(1);
    },
    async () => {
      await assert.rejects(yt.getMeta(YT_URL), (e) => {
        const err = errorLike(e);
        return err.code === 'YOUTUBE_FAILED' && /something odd happened/.test(String(err.message));
      });
    }
  );
});

test('getMeta treats non-JSON stdout as a failure and trims the raw diagnostic to 400 chars', async () => {
  await withFakeYtdlp(
    (run) => {
      run.stdout('not json at all');
      run.close(0);
    },
    async () => {
      await assert.rejects(yt.getMeta(YT_URL), (e) => errorLike(e).code === 'YOUTUBE_FAILED' && /not json at all/.test(String(errorLike(e).message)));
    }
  );
  await withFakeYtdlp(
    (run) => {
      run.stdout('x'.repeat(600));
      run.close(0);
    },
    async () => {
      await assert.rejects(yt.getMeta(YT_URL), (e) => {
        const message = String(errorLike(e).message);
        return errorLike(e).code === 'YOUTUBE_FAILED' && message.includes('x'.repeat(400)) && !message.includes('x'.repeat(401));
      });
    }
  );
});

test('getMeta reports a child error event and a synchronous spawn throw without crashing', async () => {
  await withFakeYtdlp(
    (run) => run.fail(new Error('ENOENT: fake binary missing')),
    async () => {
      await assert.rejects(yt.getMeta(YT_URL), (e) => errorLike(e).code === 'YOUTUBE_FAILED' && /ENOENT: fake binary missing/.test(String(errorLike(e).message)));
    }
  );
  const cp = childProcess as unknown as SpawnModule;
  const original = cp.spawn;
  try {
    cp.spawn = () => {
      throw new Error('spawn exploded');
    };
    syncBuiltinESMExports();
    await assert.rejects(yt.getMeta(YT_URL), (e) => errorLike(e).code === 'YOUTUBE_FAILED' && /spawn exploded/.test(String(errorLike(e).message)));
  } finally {
    cp.spawn = original;
    syncBuiltinESMExports();
  }
});

test('getMeta rejects with AbortError both before spawning and when aborted mid-run (and kills the child)', async () => {
  const ac = new AbortController();
  ac.abort();
  await withFakeYtdlp(
    (run) => run.close(0),
    async (runs) => {
      await assert.rejects(yt.getMeta(YT_URL, { signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
      assert.equal(runs.length, 0, 'an already-aborted signal never spawns yt-dlp');
    }
  );
  const ac2 = new AbortController();
  await withFakeYtdlp(
    (run) => {
      setImmediate(() => ac2.abort());
      return new Promise<void>((resolve) => {
        run.onKill = () => {
          run.close(null);
          resolve();
        };
      });
    },
    async (runs) => {
      await assert.rejects(yt.getMeta(YT_URL, { signal: ac2.signal }), (e) => errorLike(e).name === 'AbortError');
      assert.equal(runs.length, 1);
      assert.equal(runs[0]!.killed, true, 'the abort listener must kill the child');
    }
  );
});

/* ---------------- getCaptions srt fallback and corrupt json3 ---------------- */

const VTT_OK = ['WEBVTT', '', '00:00:01.000 --> 00:00:02.000', 'hello from vtt', ''].join('\n');
const SRT_OK = ['1', '00:00:01,000 --> 00:00:02,000', 'hello from srt', ''].join('\n');
const JSON3_OK = JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'hello from json3' }] }] });

test('getCaptions falls back to an srt-only download and passes the caption flags/output template', async () => {
  const outDir = join(HOME, 'cap-srt');
  await withFakeYtdlp(
    async (run) => {
      run.stdout('some log');
      run.stdout('[info] Writing video subtitles\n');
      // Await the write: withFakeYtdlp auto-closes the child when the handler resolves, so a
      // fire-and-forget write raced the 'close' event under a loaded full-suite run.
      await writeFile(join(outDir, 'cap.en.srt'), SRT_OK);
      run.close(0);
    },
    async (runs) => {
      const cap = await yt.getCaptions(YT_URL, { outDir, langs: ['en'] });
      assert.equal(cap.lang, 'en');
      assert.equal(cap.segments.length, 1);
      assert.equal(cap.segments[0]!.text, 'hello from srt');
      const args = runs[0]!.args;
      assert.ok(args.includes('--write-subs'));
      assert.ok(args.includes('--write-auto-subs'));
      assert.equal(args[args.indexOf('--sub-langs') + 1], 'en');
      assert.equal(args[args.indexOf('--sub-format') + 1], 'json3/vtt/srt/best');
      assert.equal(args[args.indexOf('-o') + 1], join(outDir, 'cap.%(ext)s'));
      assert.equal(args.at(-1), YT_URL);
      assert.equal(runs[0]!.opts.cwd, outDir);
    }
  );
  assert.deepEqual(await readdir(outDir), [], 'temp caption files are cleaned up after success');
});

test('getCaptions prefers json3 over vtt over srt when several variants exist for the language', async () => {
  const outDir = join(HOME, 'cap-prefer');
  await withFakeYtdlp(
    async () => {
      await writeFile(join(outDir, 'cap.en.srt'), SRT_OK);
      await writeFile(join(outDir, 'cap.en.vtt'), VTT_OK);
      await writeFile(join(outDir, 'cap.en.json3'), JSON3_OK);
    },
    async () => {
      const cap = await yt.getCaptions(YT_URL, { outDir, langs: ['en'] });
      assert.equal(cap.segments[0]!.text, 'hello from json3');
    }
  );
  assert.deepEqual(await readdir(outDir), []);
});

test('getCaptions moves to the next language after no files or a corrupt json3', async () => {
  const outDir = join(HOME, 'cap-langs');
  await withFakeYtdlp(
    async (run) => {
      const lang = run.args[run.args.indexOf('--sub-langs') + 1];
      if (lang === 'en') await writeFile(join(outDir, 'cap.en.json3'), '{broken json');
      if (lang === 'ja') await writeFile(join(outDir, 'cap.ja.vtt'), VTT_OK);
    },
    async (runs) => {
      const cap = await yt.getCaptions(YT_URL, { outDir, langs: ['en', 'ja'] });
      assert.equal(cap.lang, 'ja');
      assert.equal(cap.segments[0]!.text, 'hello from vtt');
      assert.equal(runs.length, 2, 'the corrupt en json3 falls through to the ja attempt');
    }
  );
  assert.deepEqual(await readdir(outDir), [], 'the corrupt en json3 is removed before the next attempt and at the end');
});

test('getCaptions throws YOUTUBE_EMPTY_CAPTIONS when yt-dlp wrote no caption file and no cap.* lingers', async () => {
  const outDir = join(HOME, 'cap-nofile');
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'cap.zh-Hans.vtt'), VTT_OK, 'utf8');
  await withFakeYtdlp(
    (run) => {
      run.close(0);
    },
    async (runs) => {
      await assert.rejects(yt.getCaptions(YT_URL, { outDir, langs: ['en'] }), (e) => errorLike(e).code === 'YOUTUBE_EMPTY_CAPTIONS');
      assert.equal(runs.length, 1);
    }
  );
  assert.deepEqual(await readdir(outDir), [], 'pre-existing cap.* files from another language are removed');
});

/* ---------------- download ---------------- */

test('download returns the stdout Destination file for audio and the Merger target for video', async () => {
  const audioDir = join(HOME, 'dl audio');
  const audioFile = join(audioDir, 'track name.m4a');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(audioFile, 'AUDIO-DATA');
      run.stdout(`[youtube] extracting\n[download] Destination: ${audioFile}\n[download] 100% of 10.00KiB\n`);
      run.close(0);
    },
    async (runs) => {
      const got = await yt.download(YT_URL, { outDir: audioDir, mode: 'audio' });
      assert.equal(got, audioFile);
      assert.equal(runs[0]!.opts.cwd, audioDir);
      assert.deepEqual(runs[0]!.args, yt.downloadArgs(YT_URL, { mode: 'audio' }));
    }
  );
  const videoDir = join(HOME, 'dl video');
  const videoPart = join(videoDir, 'video.f137.mp4');
  const videoFile = join(videoDir, 'video.mp4');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(videoPart, 'PART');
      await writeFile(videoFile, 'MERGED-DATA');
      run.stdout(`[download] Destination: ${videoPart}\n[Merger] Merging formats into "${videoFile}"\nDeleting original file ${videoPart}\n`);
      run.close(0);
    },
    async (runs) => {
      const got = await yt.download(YT_URL, { outDir: videoDir, mode: 'video', maxHeight: 480, ffmpeg: 'C:\\tools\\ffmpeg.exe' });
      assert.equal(got, videoFile, 'the last stdout file line wins (Merger after Destination)');
      assert.deepEqual(runs[0]!.args, yt.downloadArgs(YT_URL, { mode: 'video', maxHeight: 480, ffmpeg: 'C:\\tools\\ffmpeg.exe' }));
    }
  );
});

test('download falls back to newly added audio/video files, ignoring pre-existing, hidden and unrelated files', async () => {
  const outDir = join(HOME, 'dl-scan');
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'audio.old.m4a'), 'OLD');
  await writeFile(join(outDir, 'unrelated.txt'), 'keep');
  const fresh = join(outDir, 'audio.new.m4a');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(fresh, 'NEW-AUDIO');
      await writeFile(join(outDir, 'video.new.mp4'), 'NEW-VIDEO');
      await writeFile(join(outDir, '.audio.hidden.m4a'), 'HIDDEN');
      run.close(0);
    },
    async () => {
      const got = await yt.download(YT_URL, { outDir, mode: 'audio' });
      assert.equal(got, fresh);
    }
  );
  const outDir2 = join(HOME, 'dl-scan-video');
  await mkdir(outDir2, { recursive: true });
  const freshVideo = join(outDir2, 'video.new.webm');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(outDir2, 'audio.new.m4a'), 'NEW-AUDIO');
      await writeFile(freshVideo, 'NEW-VIDEO');
      run.close(0);
    },
    async () => {
      assert.equal(await yt.download(YT_URL, { outDir: outDir2, mode: 'video' }), freshVideo);
    }
  );
});

test('download falls back to scanning outDir when the stdout file does not exist, and rejects empty/missing media', async () => {
  const outDir = join(HOME, 'dl-missing-stdout');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(outDir, 'audio.real.m4a'), 'REAL');
      run.stdout(`[download] Destination: ${join(outDir, 'already-renamed.m4a')}\n`);
      run.close(0);
    },
    async () => {
      assert.equal(await yt.download(YT_URL, { outDir, mode: 'audio' }), join(outDir, 'audio.real.m4a'));
    }
  );
  const emptyDir = join(HOME, 'dl-stdout-empty');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(emptyDir, 'audio.m4a'), '');
      run.stdout(`[download] Destination: ${join(emptyDir, 'audio.m4a')}\n`);
      run.close(0);
    },
    async () => {
      await assert.rejects(yt.download(YT_URL, { outDir: emptyDir, mode: 'audio' }), (e) => errorLike(e).code === 'YOUTUBE_NO_FILE' && /为空/.test(String(errorLike(e).message)));
    }
  );
  const emptyScanDir = join(HOME, 'dl-scan-empty');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(emptyScanDir, 'audio.empty.m4a'), '');
      run.close(0);
    },
    async () => {
      await assert.rejects(
        yt.download(YT_URL, { outDir: emptyScanDir, mode: 'audio' }),
        (e) => errorLike(e).code === 'YOUTUBE_NO_FILE' && /为空/.test(String(errorLike(e).message))
      );
    }
  );
  const noneDir = join(HOME, 'dl-none');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(noneDir, 'notes.txt'), 'not media');
      run.close(0);
    },
    async () => {
      await assert.rejects(
        yt.download(YT_URL, { outDir: noneDir, mode: 'audio' }),
        (e) => errorLike(e).code === 'YOUTUBE_NO_FILE' && /没有产出/.test(String(errorLike(e).message))
      );
    }
  );
});

test('download maps stderr through friendlyError (NO_FORMATS carries maxHeight) and rejects aborted/timed-out runs', async () => {
  const outDir = join(HOME, 'dl-errors');
  await withFakeYtdlp(
    (run) => {
      run.stderr('ERROR: Requested format is not available. Use --list-formats');
      run.close(1);
    },
    async () => {
      await assert.rejects(yt.download(YT_URL, { outDir, mode: 'video', maxHeight: 480 }), (e) => {
        const err = errorLike(e);
        return err.code === 'NO_FORMATS' && /≤480p/.test(String(err.message));
      });
    }
  );
  const ac = new AbortController();
  ac.abort();
  await withFakeYtdlp(
    (run) => run.close(0),
    async (runs) => {
      await assert.rejects(yt.download(YT_URL, { outDir, signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
      assert.equal(runs.length, 0);
    }
  );
  await withFakeYtdlp(
    (run) =>
      new Promise<void>((resolve) => {
        run.onKill = () => {
          run.close(null);
          resolve();
        };
      }),
    async (runs) => {
      await assert.rejects(yt.download(YT_URL, { outDir, timeoutMs: 40 }), (e) => errorLike(e).code === 'YOUTUBE_FAILED');
      assert.equal(runs.length, 1);
      assert.equal(runs[0]!.killed, true, 'the hard timeout must kill the child');
    }
  );
});

/* ---------------- getThumbnail / looksLikeImage ---------------- */

test('getThumbnail returns an existing valid cover.webp without spawning yt-dlp', async () => {
  const outDir = join(HOME, 'thumb-existing');
  await mkdir(outDir, { recursive: true });
  const out = join(outDir, 'cover.webp');
  await writeFile(out, Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary'));
  await withFakeYtdlp(
    (run) => run.close(0),
    async (runs) => {
      assert.equal(await yt.getThumbnail(YT_URL, { outDir }), out);
      assert.equal(runs.length, 0, 'a valid cached cover skips yt-dlp entirely');
    }
  );
});

test('getThumbnail replaces an invalid cover.webp and returns the alt jpg/png extension produced by yt-dlp', async () => {
  const outDir = join(HOME, 'thumb-alt');
  await mkdir(outDir, { recursive: true });
  const out = join(outDir, 'cover.webp');
  await writeFile(out, 'definitely not an image');
  await withFakeYtdlp(
    async (run) => {
      const alt = join(outDir, 'cover.jpg');
      await writeFile(alt, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
      run.close(0);
    },
    async (runs) => {
      const got = await yt.getThumbnail(YT_URL, { outDir, proxy: 'http://127.0.0.1:7890', cookies: 'c.txt', browser: 'firefox' });
      assert.equal(got, join(outDir, 'cover.jpg'));
      assert.equal(existsSync(out), false, 'the invalid cover.webp is removed');
      const args = runs[0]!.args;
      assert.equal(args[0], '--no-warnings');
      assert.ok(args.includes('--write-thumbnail'));
      assert.equal(args[args.indexOf('--convert-thumbnails') + 1], 'webp');
      assert.equal(args[args.indexOf('--proxy') + 1], 'http://127.0.0.1:7890');
      assert.equal(args[args.indexOf('--cookies') + 1], 'c.txt');
      assert.equal(args.includes('--cookies-from-browser'), false);
      assert.equal(args[args.indexOf('-o') + 1], join(outDir, 'cover.%(ext)s'));
      assert.equal(args.at(-1), YT_URL);
      assert.equal(runs[0]!.opts.cwd, outDir);
    }
  );
  const pngDir = join(HOME, 'thumb-png');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(pngDir, 'cover.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
      run.close(0);
    },
    async () => {
      assert.equal(await yt.getThumbnail(YT_URL, { outDir: pngDir }), join(pngDir, 'cover.png'));
    }
  );
});

test('getThumbnail accepts a freshly written valid cover.webp, returns null when nothing usable is produced', async () => {
  const outDir = join(HOME, 'thumb-fresh');
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(outDir, 'cover.webp'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
      run.close(0);
    },
    async () => {
      assert.equal(await yt.getThumbnail(YT_URL, { outDir }), join(outDir, 'cover.webp'));
    }
  );
  const emptyDir = join(HOME, 'thumb-none');
  await withFakeYtdlp(
    (run) => {
      run.stderr('ERROR: thumbnail not available');
      run.close(1);
    },
    async () => {
      assert.equal(await yt.getThumbnail(YT_URL, { outDir: emptyDir }), null);
    }
  );
});

test('getThumbnail rethrows AbortError (before spawn and mid-run) and removes the partial cover', async () => {
  const outDir = join(HOME, 'thumb-abort');
  const ac = new AbortController();
  ac.abort();
  await withFakeYtdlp(
    (run) => run.close(0),
    async (runs) => {
      await assert.rejects(yt.getThumbnail(YT_URL, { outDir, signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
      assert.equal(runs.length, 0);
    }
  );
  const ac2 = new AbortController();
  await withFakeYtdlp(
    async (run) => {
      await writeFile(join(outDir, 'cover.webp'), 'partial garbage');
      return new Promise<void>((resolve) => {
        run.onKill = () => {
          run.close(null);
          resolve();
        };
        setImmediate(() => ac2.abort());
      });
    },
    async (runs) => {
      await assert.rejects(yt.getThumbnail(YT_URL, { outDir, signal: ac2.signal }), (e) => errorLike(e).name === 'AbortError');
      assert.equal(runs.length, 1);
      assert.equal(runs[0]!.killed, true);
      assert.equal(existsSync(join(outDir, 'cover.webp')), false, 'the partially written cover is removed on abort');
    }
  );
});

/* ---------------- ytdlpVersion ---------------- */

test('ytdlpVersion reports ok with the trimmed version and failure with trimmed stderr', async () => {
  await withFakeYtdlp(
    (run) => {
      run.stdout('2026.12.12\n');
      run.close(0);
    },
    async (runs) => {
      assert.deepEqual(await yt.ytdlpVersion(), { ok: true, version: '2026.12.12' });
      assert.deepEqual(runs[0]!.args, ['--version']);
      assert.equal(runs[0]!.cmd, FAKE_YTDLP);
    }
  );
  await withFakeYtdlp(
    (run) => {
      run.stdout('ignored stdout');
      run.stderr('ERROR: cannot run yt-dlp here');
      run.close(2);
    },
    async () => {
      assert.deepEqual(await yt.ytdlpVersion(), { ok: false, error: 'ERROR: cannot run yt-dlp here' });
    }
  );
  await withFakeYtdlp(
    (run) => {
      run.stderr('y'.repeat(260));
      run.close(1);
    },
    async () => {
      const result = await yt.ytdlpVersion();
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.length, 200);
    }
  );
});

test('probeYtdlp reports ok with the version and a trimmed stderr on non-zero exit', async () => {
  await withFakeYtdlp(
    (run) => {
      run.stdout('2026.12.12\n');
      run.close(0);
    },
    async (runs) => {
      assert.deepEqual(await yt.probeYtdlp(), { ok: true, bin: FAKE_YTDLP, version: '2026.12.12' });
      assert.deepEqual(runs[0]!.args, ['--version']);
    }
  );
  await withFakeYtdlp(
    (run) => {
      run.stderr('  ERROR: broken build  \n');
      run.close(1);
    },
    async () => {
      assert.deepEqual(await yt.probeYtdlp(), { ok: false, bin: FAKE_YTDLP, version: '', error: 'ERROR: broken build' });
    }
  );
});

test('parseVtt keeps roll-up dedupe and drops repeated prefixes; getCaptions skips an unreadable caption variant', async () => {
  // A rolled-up repeat prefix is trimmed to only its new suffix, and a missing end defaults to start+0.3.
  const noEnd = ['WEBVTT', '00:00:01.000 --> garbage', 'hello'].join('\n');
  assert.deepEqual(yt.parseVtt(noEnd), [{ start: 1, end: 1.3, text: 'hello' }]);
  const rollup = ['WEBVTT', '', '00:00:01.000 --> 00:00:03.000', 'hello', '', '00:00:03.000 --> 00:00:05.000', 'hello world', ''].join('\n');
  const segs = yt.parseVtt(rollup);
  assert.equal(segs.length, 2);
  assert.equal(segs[1]!.text, 'world');
  // A VTT variant that cannot be read as a file is skipped like an empty caption.
  const outDir = join(HOME, 'cap-unreadable');
  return withFakeYtdlp(
    async () => {
      await writeFile(join(outDir, 'cap.en.json3'), '{bad');
    },
    async () => {
      await assert.rejects(yt.getCaptions(YT_URL, { outDir, langs: ['en'] }), (e) => errorLike(e).code === 'YOUTUBE_EMPTY_CAPTIONS');
    }
  );
});
