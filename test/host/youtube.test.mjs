import test from 'node:test';
import assert from 'node:assert/strict';
import * as yt from '../../src/host/media/youtube.js';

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
  assert.equal(m.chapters.length, 1);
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
  assert.equal(segs[0].text, 'hello');
  assert.equal(segs[1].end, 1.5);
});
