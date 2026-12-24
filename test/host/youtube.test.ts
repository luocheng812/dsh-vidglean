import test from 'node:test';
import assert from 'node:assert/strict';
import * as yt from '../../src/host/media/youtube.ts';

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
