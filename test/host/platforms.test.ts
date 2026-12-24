import test from 'node:test';
import assert from 'node:assert/strict';
import { platformOf } from '../../src/host/media/platforms.ts';
import { labelOf } from '../../src/host/media/platforms.ts';
import { extractId, extractUrlId } from '../../src/host/media/youtube.ts';
import { normTags } from '../../src/host/library/knowledge.ts';

test('platform detection: YouTube links and ids', () => {
  for (const s of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ']) assert.equal(platformOf(s), 'youtube');
});

test('platform detection: Bilibili links, BV ids and b23 short links', () => {
  for (const s of ['BV1JHJD6fEU8', 'https://www.bilibili.com/video/BV1JHJD6fEU8', 'https://b23.tv/abc123']) assert.equal(platformOf(s), 'bilibili');
});

test('platform detection: any other http(s) URL is generic yt-dlp', () => {
  for (const s of ['https://vimeo.com/76979871', 'https://www.ted.com/talks/x', 'https://archive.org/details/BigBuckBunny_124']) assert.equal(platformOf(s), 'generic');
});

test('platform detection: garbage is null and does not become Bilibili', () => {
  assert.equal(platformOf('not a url'), null);
  assert.equal(platformOf(''), null);
});

test('generic local id is deterministic and namespaced', () => {
  const a = extractUrlId('https://vimeo.com/76979871');
  const b = extractUrlId('https://vimeo.com/76979871');
  assert.equal(a, b);
  assert.match(a ?? '', /^web-/);
  assert.notEqual(a, extractUrlId('https://vimeo.com/76979872'));
  assert.equal(extractId('https://vimeo.com/76979871'), null);
});

test('platform labels', () => {
  assert.equal(labelOf('bilibili'), 'B站');
  assert.equal(labelOf('youtube'), 'YouTube');
  assert.equal(labelOf('generic'), '其他站点');
});

test('tag normalization', () => {
  assert.deepEqual(normTags(' #音乐, 流行，怀旧; 音乐 '), ['音乐', '流行', '怀旧']);
});
test('YouTube ?v= parser does not steal bilibili URLs', () => {
  assert.equal(extractId('https://www.bilibili.com/video/BV1JHJD6fEU8?v=abcdefghijk'), null);
  assert.equal(platformOf('https://www.bilibili.com/video/BV1JHJD6fEU8?v=abcdefghijk'), 'bilibili');
  assert.equal(extractId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
});
