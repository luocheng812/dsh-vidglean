/** 0.3.0 caption format fallback tests: VTT/SRT parsing and getCaptions file preference. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVtt, parseSrt, parseCueTime } from '../../src/host/media/youtube.js';

test('parseCueTime handles h:m:s.mmm and m:s,mmm', () => {
  assert.equal(parseCueTime('00:01:02.500'), 62.5);
  assert.equal(parseCueTime('01:02,250'), 62.25);
  assert.equal(parseCueTime('02:03.4'), 123.4);
  assert.equal(parseCueTime('bad'), null);
});

test('parseVtt parses cues, strips tags, drops roll-up duplicates', () => {
  const vtt = [
    'WEBVTT',
    '',
    '00:00:01.000 --> 00:00:03.000',
    '<v Speaker>Hello <b>world</b> &amp; friends</v>',
    '',
    '00:00:03.000 --> 00:00:05.000',
    'Hello world & friends',
    '',
    '00:00:05.000 --> 00:00:07.000',
    'Hello world & friends',
    'new line here',
    '',
    'NOTE ignored comment block',
    '',
  ].join('\n');
  const segs = parseVtt(vtt);
  assert.equal(segs[0].text, 'Hello world & friends');
  assert.equal(segs[0].start, 1);
  assert.equal(segs[0].end, 3);
  assert.ok(segs.length >= 2);
  assert.equal(segs[segs.length - 1].text, 'new line here');
});

test('parseSrt accepts comma milliseconds and numeric cue indices', () => {
  const srt = ['1', '00:00:00,500 --> 00:00:02,000', 'First line', 'second line', '', '2', '00:00:02,000 --> 00:00:04,000', 'Next cue'].join('\n');
  const segs = parseSrt(srt);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].start, 0.5);
  assert.equal(segs[0].text, 'First line second line');
  assert.equal(segs[1].text, 'Next cue');
});

test('parseVtt returns [] for garbage and plain json3-like text', () => {
  assert.deepEqual(parseVtt('not a caption file'), []);
  assert.deepEqual(parseVtt(''), []);
});

test('parseVtt: YouTube-style cues without blank lines still become separate segments', () => {
  const vtt = [
    'WEBVTT',
    'Kind: captions',
    'Language: en',
    '00:00:00.000 --> 00:00:02.000 align:start position:0%',
    'first cue text',
    '00:00:02.000 --> 00:00:04.000 align:start position:0%',
    'second cue text',
    '00:00:04.000 --> 00:00:06.000',
    'third cue text',
  ].join('\n');
  const segs = parseVtt(vtt);
  assert.equal(segs.length, 3, 'each --> line starts a new cue even without a blank separator');
  assert.equal(segs[0].text, 'first cue text');
  assert.equal(segs[1].text, 'second cue text');
  assert.equal(segs[2].text, 'third cue text');
  for (const s of segs) assert.equal(/align:|position:|-->|00:00:0/.test(s.text), false, 'no cue settings or timestamps leak into text');
  assert.deepEqual(
    segs.map((s) => s.start),
    [0, 2, 4]
  );
  assert.deepEqual(
    segs.map((s) => s.end),
    [2, 4, 6]
  );
});

test('parseVtt: cue settings on their own line are skipped, real text is kept', () => {
  const vtt = ['WEBVTT', '', '00:00:01.000 --> 00:00:02.000', 'align:start position:0%', 'hello', 'world', ''].join('\n');
  const segs = parseVtt(vtt);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].text, 'hello world');
});
