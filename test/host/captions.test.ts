/** 0.3.0 caption format fallback tests: VTT/SRT parsing and getCaptions file preference. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { type ChildProcess, type SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorLike } from '../../src/host/shared/errors.ts';
import { parseVtt, parseSrt, parseCueTime, getCaptions, cleanupCaptionFiles } from '../../src/host/media/youtube.ts';

// Hermetic: getCaptions writes into an explicit temp outDir; set a fake yt-dlp binary path so
// ensureYtdlp() never downloads a real one. No network or real captions are involved (spawn is faked).
const HOME = await mkdtemp(join(tmpdir(), 'vg-captions-'));
process.env['VIDGLEAN_HOME'] = HOME;
const FAKE_YTDLP = join(HOME, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
await writeFile(FAKE_YTDLP, '');
process.env['VIDGLEAN_YTDLP_BIN'] = FAKE_YTDLP;
after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));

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

/** Patch child_process.spawn with an in-process child that runs `onSpawn(args)` and exits 0. */
function withFakeSpawn(onSpawn: (args: string[], count: number) => unknown, fn: (calls: SpawnCall[]) => unknown) {
  const calls: SpawnCall[] = [];
  const cp = childProcess as unknown as SpawnModule;
  const original = cp.spawn;
  cp.spawn = (cmd, args = [], opts = {}) => {
    calls.push({ cmd, args: [...args], opts });
    const child = new EventEmitter() as FakeChild;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => true;
    child.unref = () => child;
    process.nextTick(() => {
      Promise.resolve(onSpawn([...args], calls.length)).then(
        () => {
          child.stdout.end();
          child.stderr.end();
          setImmediate(() => child.emit('close', 0, null));
        },
        () => {
          child.emit('error', new Error('fake spawn failed'));
        }
      );
    });
    return child as unknown as ChildProcess;
  };
  syncBuiltinESMExports();
  return Promise.resolve()
    .then(() => fn(calls))
    .finally(() => {
      cp.spawn = original;
      syncBuiltinESMExports();
    });
}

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
  assert.equal(segs[0]!.text, 'Hello world & friends');
  assert.equal(segs[0]!.start, 1);
  assert.equal(segs[0]!.end, 3);
  assert.ok(segs.length >= 2);
  assert.equal(segs[segs.length - 1]!.text, 'new line here');
});

test('parseSrt accepts comma milliseconds and numeric cue indices', () => {
  const srt = ['1', '00:00:00,500 --> 00:00:02,000', 'First line', 'second line', '', '2', '00:00:02,000 --> 00:00:04,000', 'Next cue'].join('\n');
  const segs = parseSrt(srt);
  assert.equal(segs.length, 2);
  assert.equal(segs[0]!.start, 0.5);
  assert.equal(segs[0]!.text, 'First line second line');
  assert.equal(segs[1]!.text, 'Next cue');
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
  assert.equal(segs[0]!.text, 'first cue text');
  assert.equal(segs[1]!.text, 'second cue text');
  assert.equal(segs[2]!.text, 'third cue text');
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
  assert.equal(segs[0]!.text, 'hello world');
});

/* ---------------- cap.* temp cleanup (0.5.0): subtitle text must not linger in library/<id>/ ---------------- */

test('cleanupCaptionFiles removes only cap.* subtitle artifacts and tolerates a missing dir', async () => {
  const dir = join(HOME, 'cleanup-direct');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'cap.en.json3'), '{}');
  await writeFile(join(dir, 'cap.zh-Hans.vtt'), 'WEBVTT');
  await writeFile(join(dir, 'cap.ja.srt'), '1');
  await writeFile(join(dir, 'meta.json'), '{}');
  await writeFile(join(dir, 'notes.json'), '{}');
  await writeFile(join(dir, 'audio.m4a'), 'AUDIO');
  assert.equal(await cleanupCaptionFiles(dir), 3);
  assert.deepEqual((await readdir(dir)).sort(), ['audio.m4a', 'meta.json', 'notes.json']);
  assert.equal(await cleanupCaptionFiles(join(HOME, 'does-not-exist')), 0);
});

test('getCaptions: successful run returns segments and removes cap.* from outDir', async () => {
  const outDir = join(HOME, 'cap-success');
  const json3 = JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'hello' }] }] });
  await withFakeSpawn(
    async (args) => {
      assert.ok(args.includes('--write-subs'));
      await writeFile(join(outDir, 'cap.en.json3'), json3);
      await writeFile(join(outDir, 'meta.json'), '{}');
    },
    async (calls) => {
      const cap = await getCaptions('https://www.youtube.com/watch?v=abcdefghijk', { outDir, langs: ['en'] });
      assert.equal(cap.lang, 'en');
      assert.equal(cap.segments.length, 1);
      assert.equal(cap.segments[0]!.text, 'hello');
      assert.equal('file' in cap, false, 'the temp file path is not returned once it is removed');
      assert.equal(calls.length, 1);
    }
  );
  assert.deepEqual(await readdir(outDir), ['meta.json'], 'cap.* must be removed after a successful parse');
});

test('getCaptions: unparseable/empty captions still clean cap.* before throwing', async () => {
  const outDir = join(HOME, 'cap-empty');
  await withFakeSpawn(
    async () => {
      await writeFile(join(outDir, 'cap.en.vtt'), 'not a caption file');
    },
    async () => {
      await assert.rejects(getCaptions('https://www.youtube.com/watch?v=abcdefghijk', { outDir, langs: ['en'] }), (e) => errorLike(e).code === 'YOUTUBE_EMPTY_CAPTIONS');
    }
  );
  assert.deepEqual(await readdir(outDir), [], 'failed caption attempts must not leave subtitle files behind');
});

test('getCaptions: abort path cleans pre-existing cap.* files too', async () => {
  const outDir = join(HOME, 'cap-abort');
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'cap.zh-Hans.vtt'), 'WEBVTT stale');
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(getCaptions('https://www.youtube.com/watch?v=abcdefghijk', { outDir, langs: ['zh-Hans'], signal: ac.signal }), (e) => errorLike(e).name === 'AbortError');
  assert.deepEqual(await readdir(outDir), [], 'aborted caption fetch must remove the stale cap.* files');
});
