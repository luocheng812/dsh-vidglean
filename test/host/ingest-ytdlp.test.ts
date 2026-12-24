/** Ingest coverage tests for prepareYtdlp: metadata, json3/vtt/srt captions, ASR fallback, media reuse, force, and error mapping. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: point VIDGLEAN_HOME at a fresh temp dir before importing host modules.
const HOME = await mkdtemp(join(tmpdir(), 'vg-ingest-ytdlp-'));
process.env['VIDGLEAN_HOME'] = HOME;

const { prepareYtdlp } = await import('../../src/host/media/ingest-ytdlp.ts');
const store = await import('../../src/host/library/store.ts');
const yt = await import('../../src/host/media/youtube.ts');
const { StudyError, errorLike } = await import('../../src/host/shared/errors.ts');
import type { TranscriptSegment } from '../../src/host/shared/types.ts';

after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));

const err = (e: unknown) => errorLike(e);

/** Collected log lines plus a logger function. */
function logSink() {
  const lines: string[] = [];
  return { lines, log: (m: string) => lines.push(m) };
}

interface YtInfo {
  title?: string;
  channel?: string;
  uploader_id?: string;
  upload_date?: string;
  duration?: number | string;
  extractor?: string;
  subtitles?: string[] | undefined;
  automatic_captions?: string[] | undefined;
  thumbnail?: string;
  description?: string;
  view_count?: number | null;
  like_count?: number | null;
  is_live?: boolean;
}
interface CaptionResult {
  lang: string;
  segments: TranscriptSegment[];
}
interface YtCallOpts {
  proxy: string;
  cookies: string;
  browser: string;
  outDir: string;
  signal?: AbortSignal | undefined;
  langs?: string[] | undefined;
  mode?: string | undefined;
  maxHeight?: number | undefined;
  ffmpeg?: string | undefined;
}
interface AsrOpts {
  model: string;
  language: string;
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
  proxy?: string | undefined;
}
interface MediaOpts {
  signal?: AbortSignal | undefined;
  log?: ((message: string) => void) | undefined;
}
interface AsrResult {
  language?: string;
  duration?: number;
  segments: TranscriptSegment[];
}
interface YtDeps {
  getMeta(url: string, opts: YtCallOpts): Promise<YtInfo>;
  getThumbnail(url: string, opts: YtCallOpts): Promise<string | null>;
  getCaptions(url: string, opts: YtCallOpts): Promise<CaptionResult>;
  download(url: string, opts: YtCallOpts): Promise<string>;
  asrTranscribe(wav: string, outJson: string, opts: AsrOpts): Promise<AsrResult>;
  extractAudioWav(audioPath: string, wav: string, opts: MediaOpts): Promise<boolean>;
  ffmpegLocation(): string;
}
type YtDepsOverrides = Partial<YtDeps>;

function infoOf(overrides: Partial<YtInfo> = {}): YtInfo {
  return {
    title: '测试视频',
    channel: '频道A',
    uploader_id: 'uploader-1',
    upload_date: '20240102',
    duration: 120,
    extractor: 'youtube',
    subtitles: [],
    automatic_captions: [],
    thumbnail: 'https://i.ytimg.com/vi/fallback.jpg',
    description: '视频描述',
    view_count: 11,
    like_count: 3,
    is_live: false,
    ...overrides,
  };
}

/**
 * Build an injectable dependency object whose unconfigured I/O fails the test loudly.
 */
function makeDeps(overrides: YtDepsOverrides = {}): YtDeps {
  return {
    getMeta: async () => {
      throw new Error('unexpected getMeta call');
    },
    getThumbnail: async () => null,
    getCaptions: async () => {
      throw new Error('unexpected getCaptions call');
    },
    download: async () => {
      throw new Error('unexpected download call');
    },
    asrTranscribe: async () => {
      throw new Error('unexpected asrTranscribe call');
    },
    extractAudioWav: async () => {
      throw new Error('unexpected extractAudioWav call');
    },
    ffmpegLocation: () => '/fake/ffmpeg',
    ...overrides,
  };
}

interface YtCall {
  kind: string;
  url: string;
  opts: YtCallOpts;
}

/* ------------------------------ YouTube caption success ------------------------------ */

test('prepareYtdlp: YouTube 成功路径读元数据并用 json3 字幕保存转写（keepMedia=false 不下载）', async () => {
  const vid = 'dQw4w9WgXcQ';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const id = `yt-${vid}`;
  const ac = new AbortController();
  const { lines, log } = logSink();
  const calls: YtCall[] = [];
  const json3 = {
    events: [
      { tStartMs: 0, dDurationMs: 1200, segs: [{ utf8: '你好' }] },
      { tStartMs: 1200, dDurationMs: 800, segs: [{ utf8: '世界' }] },
    ],
  };
  const deps = makeDeps({
    getMeta: async (url, opts) => {
      calls.push({ kind: 'meta', url, opts });
      return infoOf({
        title: '示例视频',
        channel: '频道A',
        uploader_id: 'u1',
        upload_date: '20240102',
        duration: '99',
        subtitles: ['zh-Hans'],
        thumbnail: 'https://img/fallback.jpg',
      });
    },
    getThumbnail: async (url, opts) => {
      calls.push({ kind: 'thumb', url, opts });
      return null;
    },
    getCaptions: async (url, opts) => {
      calls.push({ kind: 'captions', url, opts });
      return { lang: 'zh-Hans', segments: yt.parseJson3(json3) };
    },
  });
  const meta = await prepareYtdlp(
    input,
    { keepMedia: false, proxy: 'http://127.0.0.1:7890', cookies: '/tmp/cookies.txt', lang: 'zh', log, maxHeight: 480, signal: ac.signal },
    deps
  );

  const metaCall = calls.find((c) => c.kind === 'meta');
  assert.ok(metaCall);
  assert.equal(metaCall.url, input);
  assert.equal(metaCall.opts.proxy, 'http://127.0.0.1:7890');
  assert.equal(metaCall.opts.cookies, '/tmp/cookies.txt');
  assert.equal(metaCall.opts.signal, ac.signal);
  assert.equal(metaCall.opts.outDir, join(store.DATA_ROOT, `.yt-tmp-${vid}`));
  assert.equal(existsSync(metaCall.opts.outDir), false, '临时元数据目录应在成功后清理');

  const thumbCall = calls.find((c) => c.kind === 'thumb');
  assert.ok(thumbCall);
  assert.equal(thumbCall.url, input);
  assert.equal(thumbCall.opts.outDir, store.videoDir(id));
  assert.equal(thumbCall.opts.proxy, 'http://127.0.0.1:7890');
  assert.equal(thumbCall.opts.cookies, '/tmp/cookies.txt');
  assert.equal(thumbCall.opts.signal, ac.signal);

  const capCall = calls.find((c) => c.kind === 'captions');
  assert.ok(capCall);
  assert.equal(capCall.url, input);
  assert.equal(capCall.opts.outDir, store.videoDir(id));
  assert.deepEqual(capCall.opts.langs, ['zh-Hans']);
  assert.equal(capCall.opts.signal, ac.signal);

  assert.equal(meta.id, id);
  assert.equal(meta.platform, 'youtube');
  assert.equal(meta.vid, vid);
  assert.equal(meta.title, '示例视频');
  assert.equal(meta.author, '频道A');
  assert.equal(meta.authorMid, 'u1');
  assert.equal(meta.duration, 99);
  assert.equal(meta.extractor, 'youtube');
  assert.equal(meta.cover, 'https://img/fallback.jpg');
  assert.equal(meta.desc, '视频描述');
  assert.deepEqual(meta.stats, { view: 11, like: 3 });
  assert.equal(meta.pubdate, Date.UTC(2024, 0, 2) / 1000);
  assert.equal(meta.url, input);
  assert.equal(meta.status, 'transcribed');
  assert.equal(meta.transcriptSource, 'youtube-sub:zh-Hans');
  assert.equal(meta.transcriptChars, 4);
  assert.deepEqual(meta.subtitleLangs, ['zh-Hans']);
  assert.equal(meta.autoCaptionLangs, 0);
  assert.deepEqual(meta.files, {});
  assert.equal(meta.error, null);
  assert.equal(meta.page, 1);
  assert.equal(meta.pages, 1);

  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'youtube-sub:zh-Hans');
  assert.equal(saved.transcript!.language, 'zh-Hans');
  assert.equal(saved.transcript!.duration, 99);
  assert.deepEqual(saved.transcript!.segments, yt.parseJson3(json3));
  assert.ok(lines.includes('获取 YouTube 视频信息（yt-dlp）...'));
  assert.ok(lines.includes('尝试获取 YouTube 字幕...'));
});

/* ------------------------------ VTT / SRT caption fallbacks ------------------------------ */

test('prepareYtdlp: 英文字幕走自动字幕 VTT 回退，缩略图失败时回退 info.thumbnail', async () => {
  const vid = 'M7lc1UVf-VE';
  const input = `https://youtu.be/${vid}`;
  const id = `yt-${vid}`;
  const vtt = ['WEBVTT', '', '00:00:01.000 --> 00:00:02.000', 'Hello world', '', '00:00:02.500 --> 00:00:04.000', 'Second cue', ''].join('\n');
  const { log } = logSink();
  let capOpts: YtCallOpts | undefined;
  const deps = makeDeps({
    getMeta: async () => infoOf({ subtitles: [], automatic_captions: ['en', 'en-US'], thumbnail: 'https://img/fallback.jpg', title: 'English clip' }),
    getThumbnail: async () => {
      throw new Error('thumbnail 403');
    },
    getCaptions: async (_url, opts) => {
      capOpts = opts;
      return { lang: 'en', segments: yt.parseVtt(vtt) };
    },
  });
  const meta = await prepareYtdlp(input, { keepMedia: false, lang: 'en', log }, deps);
  assert.ok(capOpts);
  assert.deepEqual(capOpts.langs, ['en', 'en-US']);
  assert.equal(meta.cover, 'https://img/fallback.jpg');
  assert.equal(meta.transcriptSource, 'youtube-auto:en');
  assert.equal(meta.transcriptChars, 'Hello world'.length + 'Second cue'.length);
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.language, 'en');
  assert.deepEqual(saved.transcript!.segments, yt.parseVtt(vtt));
});

test('prepareYtdlp: generic 站点 SRT 回退字幕成功并规范化 URL/id', async () => {
  const input = 'https://vimeo.com/76979871?utm_source=news&utm_medium=email';
  const id = yt.extractUrlId(input);
  assert.ok(id);
  const srt = ['1', '00:00:00,500 --> 00:00:02,000', 'First line', 'second line', '', '2', '00:00:02,000 --> 00:00:04,000', 'Next cue', ''].join('\n');
  const deps = makeDeps({
    getMeta: async (url) => {
      assert.equal(url, input, 'getMeta 收到用户原始 URL');
      return infoOf({ extractor: 'vimeo', title: 'Vimeo 讲座', subtitles: ['en'], automatic_captions: [] });
    },
    getCaptions: async () => ({ lang: 'en', segments: yt.parseSrt(srt) }),
  });
  const meta = await prepareYtdlp(input, { platform: 'generic', keepMedia: false }, deps);
  assert.equal(meta.id, id);
  assert.equal(meta.vid, id);
  assert.equal(meta.platform, 'generic');
  assert.equal(meta.extractor, 'vimeo');
  assert.equal(meta.url, 'https://vimeo.com/76979871');
  assert.equal(meta.bvid, null);
  assert.equal(meta.aid, null);
  assert.equal(meta.cid, null);
  assert.equal(meta.page, 1);
  assert.equal(meta.pages, 1);
  assert.equal(meta.transcriptSource, 'vimeo-sub:en');
  assert.equal(
    meta.transcriptChars,
    yt.parseSrt(srt).reduce((n, s) => n + s.text.length, 0)
  );
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'vimeo-sub:en');
  assert.equal(saved.transcript!.language, 'en');
});

test('prepareYtdlp: browser is passed to YouTube deps but never to generic sites', async () => {
  interface SeenCall {
    kind: string;
    opts: YtCallOpts;
  }
  const seen: { yt: SeenCall[]; generic: SeenCall[] } = { yt: [], generic: [] };
  const ytDeps = makeDeps({
    getMeta: async (_url, opts) => {
      seen.yt.push({ kind: 'meta', opts });
      return infoOf({ subtitles: ['en'] });
    },
    getThumbnail: async (_url, opts) => {
      seen.yt.push({ kind: 'thumb', opts });
      return null;
    },
    getCaptions: async (_url, opts) => {
      seen.yt.push({ kind: 'captions', opts });
      return { lang: 'en', segments: [{ start: 0, end: 1, text: 'hi' }] };
    },
  });
  await prepareYtdlp('https://www.youtube.com/watch?v=br0wserTst1', { keepMedia: false, browser: 'chrome', lang: 'en' }, ytDeps);
  assert.deepEqual(
    seen.yt.map((c) => c.kind),
    ['meta', 'thumb', 'captions']
  );
  for (const call of seen.yt) assert.equal(call.opts.browser, 'chrome', `${call.kind} should receive the YouTube browser`);
  // keepMedia=true also forwards browser to the video download.
  const downloads: YtCallOpts[] = [];
  const dlDeps = makeDeps({
    getMeta: async () => infoOf({ subtitles: ['en'], automatic_captions: ['en'] }),
    getCaptions: async () => ({ lang: 'en', segments: [{ start: 0, end: 1, text: 'hi' }] }),
    getThumbnail: async () => null,
    download: async (_url, opts) => {
      downloads.push(opts);
      return '/fake/media.mp4';
    },
  });
  await prepareYtdlp('https://www.youtube.com/watch?v=br0wserTst2', { keepMedia: true, browser: 'firefox', lang: 'en' }, dlDeps);
  assert.ok(downloads.length >= 1);
  for (const opts of downloads) assert.equal(opts.browser, 'firefox');
  // Generic sites must never receive the YouTube browser cookie source.
  const genericDeps = makeDeps({
    getMeta: async (_url, opts) => {
      seen.generic.push({ kind: 'meta', opts });
      return infoOf({ extractor: 'vimeo', subtitles: ['en'] });
    },
    getThumbnail: async (_url, opts) => {
      seen.generic.push({ kind: 'thumb', opts });
      return null;
    },
    getCaptions: async (_url, opts) => {
      seen.generic.push({ kind: 'captions', opts });
      return { lang: 'en', segments: [{ start: 0, end: 1, text: 'hi' }] };
    },
  });
  await prepareYtdlp('https://vimeo.com/987654321', { platform: 'generic', keepMedia: false, browser: 'chrome' }, genericDeps);
  assert.deepEqual(
    seen.generic.map((c) => c.kind),
    ['meta', 'thumb', 'captions']
  );
  for (const call of seen.generic) assert.equal(call.opts.browser, '', 'generic sites never inherit youtubeBrowser');
});

test('prepareYtdlp: generic 已有 legacy meta.url 时保留旧链接，并保留用户状态', async () => {
  const input = 'https://vimeo.com/123456789?utm_source=legacy';
  const id = yt.extractUrlId(input);
  assert.ok(id);
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await store.writeMeta(id, {
    id,
    platform: 'generic',
    vid: id,
    title: '旧标题',
    url: input,
    tags: ['旧标签'],
    collections: ['旧合集'],
    favorite: true,
    studiedAt: '2024-05-01T00:00:00.000Z',
    review: { state: 'learning', count: 1, lastReviewedAt: '2024-05-02T00:00:00.000Z' },
    createdAt: '2024-05-01T00:00:00.000Z',
    summary: { chars: 9 },
    notes: { title: '旧笔记' },
    cardCount: 3,
  });
  const deps = makeDeps({
    getMeta: async () => infoOf({ extractor: 'vimeo', title: '新标题', subtitles: ['en'] }),
    getCaptions: async () => ({ lang: 'en', segments: [{ start: 0, end: 1, text: 'legacy' }] }),
  });
  const meta = await prepareYtdlp(input, { platform: 'generic', keepMedia: false }, deps);
  assert.equal(meta.url, input, 'legacy meta.url should be kept for the same id');
  assert.equal(meta.title, '新标题');
  assert.deepEqual(meta.tags, ['旧标签']);
  assert.deepEqual(meta.collections, ['旧合集']);
  assert.equal(meta.favorite, true);
  assert.equal(meta.studiedAt, '2024-05-01T00:00:00.000Z');
  assert.equal(meta.createdAt, '2024-05-01T00:00:00.000Z');
  assert.deepEqual(meta.summary, { chars: 9 });
  assert.deepEqual(meta.notes, { title: '旧笔记' });
  assert.equal(meta.cardCount, 3);
  assert.deepEqual(meta.review, { state: 'learning', count: 1, lastReviewedAt: '2024-05-02T00:00:00.000Z' });
});

/* ------------------------------ ASR fallback ------------------------------ */

test('prepareYtdlp: generic 无字幕下载音频并本机 ASR 转写成功（自动语言、清理临时文件）', async () => {
  const input = 'https://vimeo.com/100000001';
  const id = yt.extractUrlId(input);
  assert.ok(id);
  const dir = store.videoDir(id);
  const { lines, log } = logSink();
  const ac = new AbortController();
  const downloads: Array<{ url: string; opts: YtCallOpts }> = [];
  let asrOpts: AsrOpts | undefined;
  let wavSeen = '';
  let asrOut = '';
  const deps = makeDeps({
    getMeta: async () => infoOf({ extractor: 'vimeo', title: 'ASR 视频', duration: 200, subtitles: [], automatic_captions: [] }),
    download: async (url, opts) => {
      downloads.push({ url, opts });
      assert.equal(opts.mode, 'audio');
      assert.equal(opts.ffmpeg, '/fake/ffmpeg');
      assert.equal(opts.maxHeight, 480);
      assert.equal(opts.outDir, dir);
      const p = join(opts.outDir, 'audio.m4a');
      await writeFile(p, 'AUDIO-BYTES');
      return p;
    },
    extractAudioWav: async (audioPath, wavPath, opts) => {
      assert.equal(audioPath, join(dir, 'audio.m4a'));
      assert.equal(await readFile(audioPath, 'utf8'), 'AUDIO-BYTES');
      assert.equal(opts.signal, ac.signal);
      await writeFile(wavPath, 'WAV-BYTES');
      wavSeen = wavPath;
      return true;
    },
    asrTranscribe: async (wavPath, outJson, opts) => {
      assert.equal(wavPath, wavSeen);
      assert.equal(await readFile(wavPath, 'utf8'), 'WAV-BYTES');
      await writeFile(outJson, '{"partial":true}');
      asrOut = outJson;
      asrOpts = opts;
      return {
        language: 'en',
        duration: 190,
        segments: [
          { start: 0, end: 1.5, text: 'hello asr' },
          { start: 1.5, end: 3, text: 'second line' },
        ],
      };
    },
  });
  const meta = await prepareYtdlp(input, { platform: 'generic', keepMedia: false, maxHeight: 480, asrModel: 'tiny', proxy: 'http://127.0.0.1:7890', log, signal: ac.signal }, deps);

  assert.equal(downloads.length, 1, 'keepMedia=false 只下载 ASR 所需音频');
  assert.equal(downloads[0]!.opts.mode, 'audio');
  assert.ok(asrOpts);
  assert.equal(asrOpts.model, 'tiny');
  assert.equal(asrOpts.language, 'auto', '无中文字幕时交给 Whisper 自动检测');
  assert.equal(asrOpts.proxy, 'http://127.0.0.1:7890');
  assert.equal(asrOpts.signal, ac.signal);
  assert.equal(asrOpts.log, log);
  assert.equal(existsSync(wavSeen), false, 'audio.wav 应清理');
  assert.equal(existsSync(asrOut), false, '.asr.json 应清理');
  assert.equal(existsSync(join(dir, 'audio.m4a')), true);

  assert.equal(meta.transcriptSource, 'local-whisper');
  assert.equal(meta.transcriptChars, 'hello asr'.length + 'second line'.length);
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a') });
  assert.ok(lines.includes('没有可用字幕，下载音频并在本机转写...'));

  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'local-whisper');
  assert.equal(saved.transcript!.language, 'en');
  assert.equal(saved.transcript!.duration, 190);
  assert.equal(saved.transcript!.segments.length, 2);
  assert.equal(saved.meta.status, 'transcribed');
  assert.equal(saved.meta.error, null);
});

test('prepareYtdlp: keepMedia=true 时同时下载音频与视频并把 files 写回 meta', async () => {
  const vid = 'keepmedia01';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const id = `yt-${vid}`;
  const dir = store.videoDir(id);
  const modes: string[] = [];
  const deps = makeDeps({
    getMeta: async () => infoOf({ subtitles: ['zh-Hans'] }),
    getCaptions: async () => ({ lang: 'zh-Hans', segments: [{ start: 0, end: 1, text: '字幕' }] }),
    download: async (_url, opts) => {
      modes.push(opts.mode ?? '');
      assert.equal(opts.ffmpeg, '/fake/ffmpeg');
      assert.equal(opts.maxHeight, 540);
      const name = opts.mode === 'audio' ? 'audio.m4a' : 'video.mp4';
      const p = join(opts.outDir, name);
      await writeFile(p, opts.mode === 'audio' ? 'AUDIO' : 'VIDEO');
      return p;
    },
  });
  const meta = await prepareYtdlp(input, { keepMedia: true, maxHeight: 540 }, deps);
  assert.deepEqual(modes, ['audio', 'video']);
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a'), video: join(dir, 'video.mp4'), mp4: join(dir, 'video.mp4') });
  assert.equal(await readFile(join(dir, 'video.mp4'), 'utf8'), 'VIDEO');
  assert.equal(await readFile(join(dir, 'audio.m4a'), 'utf8'), 'AUDIO');
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.deepEqual(saved.meta.files, meta.files);
});

/* ------------------------------ reuse / force ------------------------------ */

test('prepareYtdlp: 已存在字幕与完整媒体时复用，不调用字幕/ASR/下载且保留用户状态', async () => {
  const vid = 'reuse000001';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const id = `yt-${vid}`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'audio.m4a'), 'CACHED-AUDIO');
  await writeFile(join(dir, 'video.mp4'), 'CACHED-VIDEO');
  await store.writeMeta(id, {
    id,
    platform: 'youtube',
    vid,
    title: '旧标题',
    status: 'transcribed',
    transcriptSource: 'youtube-sub:zh-Hans',
    transcriptChars: 2,
    tags: ['数学'],
    collections: ['线代'],
    favorite: true,
    studiedAt: '2024-03-01T00:00:00.000Z',
    review: { state: 'reviewed', count: 2, lastReviewedAt: '2024-03-02T00:00:00.000Z' },
    summary: { chars: 5 },
    notes: { title: '旧笔记' },
    cardCount: 4,
    createdAt: '2024-03-01T00:00:00.000Z',
    files: { audio: join(dir, 'audio.m4a'), video: join(dir, 'video.mp4'), mp4: join(dir, 'video.mp4') },
  });
  await store.saveTranscript(id, { source: 'youtube-sub:zh-Hans', language: 'zh-Hans', duration: 100, segments: [{ start: 0, end: 1, text: '旧字幕' }] });
  let captionsCalls = 0;
  let downloadCalls = 0;
  let asrCalls = 0;
  const deps = makeDeps({
    getMeta: async () => infoOf({ title: '新标题', duration: 100 }),
    getCaptions: async () => {
      captionsCalls += 1;
      throw new Error('must not fetch captions when a transcript already exists');
    },
    download: async () => {
      downloadCalls += 1;
      throw new Error('must not download when media cache is complete');
    },
    asrTranscribe: async () => {
      asrCalls += 1;
      throw new Error('must not transcribe when a transcript already exists');
    },
  });
  const meta = await prepareYtdlp(input, { keepMedia: true }, deps);
  assert.equal(captionsCalls, 0);
  assert.equal(downloadCalls, 0);
  assert.equal(asrCalls, 0);
  assert.equal(meta.title, '新标题');
  assert.equal(meta.status, 'transcribed');
  assert.equal(meta.transcriptSource, 'youtube-sub:zh-Hans');
  assert.equal(meta.transcriptChars, 2);
  assert.deepEqual(meta.tags, ['数学']);
  assert.deepEqual(meta.collections, ['线代']);
  assert.equal(meta.favorite, true);
  assert.equal(meta.studiedAt, '2024-03-01T00:00:00.000Z');
  assert.deepEqual(meta.review, { state: 'reviewed', count: 2, lastReviewedAt: '2024-03-02T00:00:00.000Z' });
  assert.deepEqual(meta.summary, { chars: 5 });
  assert.deepEqual(meta.notes, { title: '旧笔记' });
  assert.equal(meta.cardCount, 4);
  assert.equal(meta.createdAt, '2024-03-01T00:00:00.000Z');
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a'), video: join(dir, 'video.mp4'), mp4: join(dir, 'video.mp4') });
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.deepEqual(saved.transcript!.segments, [{ start: 0, end: 1, text: '旧字幕' }]);
});

test('prepareYtdlp: 已有转写的 re-ingest 会清掉遗留的 cap.* 字幕临时文件', async () => {
  const vid = 'stale000001';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const id = `yt-${vid}`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await store.writeMeta(id, { id, platform: 'youtube', vid, title: '旧标题', status: 'transcribed', transcriptSource: 'youtube-sub:zh-Hans', transcriptChars: 2, files: {} });
  await store.saveTranscript(id, { source: 'youtube-sub:zh-Hans', language: 'zh-Hans', duration: 100, segments: [{ start: 0, end: 1, text: '旧字幕' }] });
  // Leftovers from an interrupted earlier caption fetch (plus unrelated files that must stay).
  await writeFile(join(dir, 'cap.zh-Hans.vtt'), 'WEBVTT stale subtitle text');
  await writeFile(join(dir, 'cap.en.json3'), '{}');
  await writeFile(join(dir, 'audio.m4a'), 'AUDIO');
  let captionCalls = 0;
  const deps = makeDeps({
    getMeta: async () => infoOf({ title: '旧标题' }),
    getCaptions: async () => {
      captionCalls += 1;
      throw new Error('must not fetch captions when a transcript already exists');
    },
  });
  const meta = await prepareYtdlp(input, { keepMedia: false }, deps);
  assert.equal(captionCalls, 0);
  assert.equal(meta.transcriptSource, 'youtube-sub:zh-Hans');
  const left = (await readdir(dir)).sort();
  assert.equal(left.includes('cap.zh-Hans.vtt'), false, 'stale VTT caption left by a previous run must be removed');
  assert.equal(left.includes('cap.en.json3'), false, 'all cap.* leftovers are removed, not just one language');
  assert.ok(left.includes('meta.json'));
  assert.ok(left.includes('transcript.json'));
  assert.ok(left.includes('audio.m4a'), 'unrelated media files are untouched');
});

test('prepareYtdlp: force=true 时重新抓取字幕并覆盖旧转写', async () => {
  const vid = 'force000001';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const id = `yt-${vid}`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await store.writeMeta(id, { id, platform: 'youtube', vid, title: '旧标题', status: 'transcribed', transcriptSource: 'local-whisper', transcriptChars: 2, files: {} });
  await store.saveTranscript(id, { source: 'local-whisper', language: 'zh', duration: 50, segments: [{ start: 0, end: 1, text: '旧字幕' }] });
  const deps = makeDeps({
    getMeta: async () => infoOf({ title: '新标题', subtitles: ['zh-Hans'] }),
    getCaptions: async () => ({ lang: 'zh-Hans', segments: [{ start: 0, end: 2, text: '新字幕' }] }),
  });
  const meta = await prepareYtdlp(input, { force: true, keepMedia: false }, deps);
  assert.equal(meta.title, '新标题');
  assert.equal(meta.transcriptSource, 'youtube-sub:zh-Hans');
  assert.equal(meta.transcriptChars, '新字幕'.length);
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'youtube-sub:zh-Hans');
  assert.deepEqual(saved.transcript!.segments, [{ start: 0, end: 2, text: '新字幕' }]);
});

/* ------------------------------ live / bad input / error mapping ------------------------------ */

test('prepareYtdlp: 直播拒绝映射为 YOUTUBE_LIVE / SITE_LIVE 并清理临时目录', async () => {
  const vid = 'live0000001';
  const ytInput = `https://www.youtube.com/watch?v=${vid}`;
  const ytDeps = makeDeps({ getMeta: async () => infoOf({ is_live: true }) });
  await assert.rejects(prepareYtdlp(ytInput, {}, ytDeps), (e) => err(e).name === 'StudyError' && err(e).code === 'YOUTUBE_LIVE');
  assert.equal(existsSync(join(store.DATA_ROOT, `.yt-tmp-${vid}`)), false);
  assert.equal(existsSync(store.videoDir(`yt-${vid}`)), false, '直播失败不应留下空资料库条目');

  const gInput = 'https://vimeo.com/200000002';
  const gId = yt.extractUrlId(gInput);
  assert.ok(gId);
  const gDeps = makeDeps({ getMeta: async () => infoOf({ is_live: true, extractor: 'vimeo' }) });
  await assert.rejects(prepareYtdlp(gInput, { platform: 'generic' }, gDeps), (e) => err(e).name === 'StudyError' && err(e).code === 'SITE_LIVE');
  assert.equal(existsSync(join(store.DATA_ROOT, `.yt-tmp-${gId}`)), false);
  assert.equal(existsSync(store.videoDir(gId)), false);
});

test('prepareYtdlp: 非法输入映射为 BAD_INPUT；预取消 signal 抛 AbortError 且不调用依赖', async () => {
  await assert.rejects(prepareYtdlp('not a video id', {}, makeDeps()), (e) => err(e).name === 'StudyError' && err(e).code === 'BAD_INPUT');
  await assert.rejects(prepareYtdlp('not-a-url', { platform: 'generic' }, makeDeps()), (e) => err(e).name === 'StudyError' && err(e).code === 'BAD_INPUT');

  let metaCalls = 0;
  const deps = makeDeps({
    getMeta: async () => {
      metaCalls += 1;
      return infoOf();
    },
  });
  await assert.rejects(prepareYtdlp('https://youtu.be/zzzzzzzzzzz', { signal: AbortSignal.abort() }, deps), (e) => err(e).name === 'AbortError' && err(e).code === 'ABORTED');
  assert.equal(metaCalls, 0);
});

test('prepareYtdlp: getMeta 抛出的 YouTubeError 码原样传播且清理临时目录', async () => {
  const vid = 'bot00000001';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const boom = new yt.YouTubeError('YOUTUBE_BOT', '需要 cookies');
  const deps = makeDeps({
    getMeta: async () => {
      throw boom;
    },
  });
  await assert.rejects(prepareYtdlp(input, {}, deps), (e) => {
    assert.equal(err(e), boom);
    assert.equal(err(e).code, 'YOUTUBE_BOT');
    return true;
  });
  assert.equal(existsSync(join(store.DATA_ROOT, `.yt-tmp-${vid}`)), false);
  assert.equal(existsSync(store.videoDir(`yt-${vid}`)), false);
});

test('prepareYtdlp: 元信息缺省字段回退到视频 id/空值，不合法 upload_date 记为 0', async () => {
  const vid = 'minimal0001';
  const input = `https://www.youtube.com/watch?v=${vid}`;
  const deps = makeDeps({
    getMeta: async () => ({ is_live: false, upload_date: 'bad-date', subtitles: undefined, automatic_captions: ['en'] }),
    getCaptions: async () => ({ lang: 'en', segments: [{ start: 0, end: 1, text: 'abc' }] }),
  });
  const meta = await prepareYtdlp(input, { keepMedia: false }, deps);
  assert.equal(meta.title, vid);
  assert.equal(meta.author, '');
  assert.equal(meta.authorMid, '');
  assert.equal(meta.duration, 0);
  assert.equal(meta.extractor, 'youtube');
  assert.equal(meta.cover, '');
  assert.equal(meta.desc, '');
  assert.deepEqual(meta.stats, { view: null, like: null });
  assert.equal(meta.pubdate, 0);
  assert.deepEqual(meta.subtitleLangs, []);
  assert.equal(meta.autoCaptionLangs, 1);
  assert.equal(meta.transcriptSource, 'youtube-auto:en');
  assert.equal(meta.status, 'transcribed');
});

/* ------------------------------ caption errors ------------------------------ */

test('prepareYtdlp: 字幕获取抛非 abort 错误时记录日志并回退 ASR（有中文字幕偏好时保留 zh）', async () => {
  const input = 'https://vimeo.com/400000001';
  const id = yt.extractUrlId(input);
  assert.ok(id);
  const dir = store.videoDir(id);
  const { lines, log } = logSink();
  let asrLanguage = '';
  const deps = makeDeps({
    getMeta: async () => infoOf({ extractor: 'vimeo', subtitles: ['zh-Hans'], automatic_captions: [] }),
    getCaptions: async () => {
      throw new Error('字幕 502');
    },
    download: async (_url, opts) => {
      const p = join(opts.outDir, 'audio.m4a');
      await writeFile(p, 'AUDIO');
      return p;
    },
    extractAudioWav: async (_in, wav) => {
      await writeFile(wav, 'WAV');
      return true;
    },
    asrTranscribe: async (_wav, outJson, opts) => {
      asrLanguage = opts.language;
      await writeFile(outJson, '{}');
      return { segments: [{ start: 0, end: 1, text: '转写' }], language: 'zh', duration: 30 };
    },
  });
  const meta = await prepareYtdlp(input, { platform: 'generic', keepMedia: false, log }, deps);
  assert.ok(lines.some((m) => m.includes('字幕获取失败：字幕 502')));
  assert.equal(asrLanguage, 'zh', '有中文字幕时 zh 偏好保留');
  assert.equal(meta.transcriptSource, 'local-whisper');
  assert.equal(meta.transcriptChars, 2);
  assert.equal(existsSync(join(dir, 'audio.wav')), false);
});

test('prepareYtdlp: 字幕获取的 AbortError 不被吞掉，也不进入 ASR', async () => {
  const input = 'https://vimeo.com/500000001';
  const ac = new AbortController();
  const abort = Object.assign(new Error('cancelled'), { name: 'AbortError', code: 'ABORTED' });
  let asrCalls = 0;
  const deps = makeDeps({
    getMeta: async () => infoOf({ extractor: 'vimeo', subtitles: ['en'], automatic_captions: [] }),
    getCaptions: async () => {
      ac.abort();
      throw abort;
    },
    asrTranscribe: async () => {
      asrCalls += 1;
      throw new Error('unexpected');
    },
  });
  await assert.rejects(prepareYtdlp(input, { platform: 'generic', keepMedia: false, signal: ac.signal }, deps), (e) => err(e) === abort);
  assert.equal(asrCalls, 0);
});

/* ------------------------------ ASR failure mapping ------------------------------ */

test('prepareYtdlp: ASR 失败分支映射为 NO_AUDIO / ASR_FAILED / ASR_EMPTY，并清理 wav 与 .asr.json', async () => {
  // (a) 没有可用音频文件 -> NO_AUDIO
  {
    const input = 'https://vimeo.com/600000001';
    const deps = makeDeps({
      getMeta: async () => infoOf({ extractor: 'vimeo' }),
      download: async (_url, opts) => join(opts.outDir, 'audio.m4a'),
    });
    await assert.rejects(prepareYtdlp(input, { platform: 'generic', keepMedia: false }, deps), (e) => err(e).name === 'StudyError' && err(e).code === 'NO_AUDIO');
  }
  // (b) extractAudioWav 返回 false -> ASR_FAILED
  {
    const input = 'https://vimeo.com/600000002';
    let asrCalls = 0;
    const deps = makeDeps({
      getMeta: async () => infoOf({ extractor: 'vimeo' }),
      download: async (_url, opts) => {
        const p = join(opts.outDir, 'audio.m4a');
        await writeFile(p, 'AUDIO');
        return p;
      },
      extractAudioWav: async () => false,
      asrTranscribe: async () => {
        asrCalls += 1;
        throw new Error('unexpected');
      },
    });
    await assert.rejects(
      prepareYtdlp(input, { platform: 'generic', keepMedia: false }, deps),
      (e) => err(e).name === 'StudyError' && err(e).code === 'ASR_FAILED' && /ffmpeg/.test(err(e).message ?? '')
    );
    assert.equal(asrCalls, 0);
  }
  // (c) 空转写 -> ASR_EMPTY，wav 与 .asr.json 都被清理
  {
    const input = 'https://vimeo.com/600000003';
    const id = yt.extractUrlId(input);
    assert.ok(id);
    const dir = store.videoDir(id);
    let wavPath = '';
    let outJson = '';
    const deps = makeDeps({
      getMeta: async () => infoOf({ extractor: 'vimeo' }),
      download: async (_url, opts) => {
        const p = join(opts.outDir, 'audio.m4a');
        await writeFile(p, 'AUDIO');
        return p;
      },
      extractAudioWav: async (_in, wav) => {
        wavPath = wav;
        await writeFile(wav, 'WAV');
        return true;
      },
      asrTranscribe: async (_wav, out) => {
        outJson = out;
        await writeFile(out, '{}');
        return { segments: [] };
      },
    });
    await assert.rejects(prepareYtdlp(input, { platform: 'generic', keepMedia: false }, deps), (e) => err(e).name === 'StudyError' && err(e).code === 'ASR_EMPTY');
    assert.equal(existsSync(wavPath), false);
    assert.equal(existsSync(outJson), false);
    assert.equal(existsSync(join(dir, 'audio.m4a')), true, '已下载的媒体保留');
  }
  // (d) asrTranscribe 抛错 -> 原样传播，临时文件仍被 finally 清理
  {
    const input = 'https://vimeo.com/600000004';
    let wavPath = '';
    let outJson = '';
    const boom = new StudyError('ASR_UNAVAILABLE', '原生模块缺失');
    const deps = makeDeps({
      getMeta: async () => infoOf({ extractor: 'vimeo' }),
      download: async (_url, opts) => {
        const p = join(opts.outDir, 'audio.m4a');
        await writeFile(p, 'AUDIO');
        return p;
      },
      extractAudioWav: async (_in, wav) => {
        wavPath = wav;
        await writeFile(wav, 'WAV');
        return true;
      },
      asrTranscribe: async (_wav, out) => {
        outJson = out;
        await writeFile(out, '{}');
        throw boom;
      },
    });
    await assert.rejects(prepareYtdlp(input, { platform: 'generic', keepMedia: false }, deps), (e) => err(e) === boom);
    assert.equal(existsSync(wavPath), false);
    assert.equal(existsSync(outJson), false);
  }
});

/* ------------------------------ keepMedia failure handling ------------------------------ */

test('prepareYtdlp: keepMedia 下载失败被记录并返回；AbortError 仍然抛出', async () => {
  const vid = 'mediafail01';
  const { lines, log } = logSink();
  const deps = makeDeps({
    getMeta: async () => infoOf({ subtitles: ['zh-Hans'] }),
    getCaptions: async () => ({ lang: 'zh-Hans', segments: [{ start: 0, end: 1, text: '字幕' }] }),
    download: async () => {
      throw new Error('yt-dlp 403');
    },
  });
  const meta = await prepareYtdlp(`https://www.youtube.com/watch?v=${vid}`, { keepMedia: true, log }, deps);
  assert.ok(lines.some((m) => m.includes('媒体下载跳过：yt-dlp 403')));
  assert.equal(meta.id, `yt-${vid}`);
  assert.equal(meta.status, 'transcribed');
  assert.deepEqual(meta.files, {});

  const vid2 = 'mediaAbort1';
  const abortErr = Object.assign(new Error('cancelled'), { name: 'AbortError', code: 'ABORTED' });
  const deps2 = makeDeps({
    getMeta: async () => infoOf({ subtitles: ['zh-Hans'] }),
    getCaptions: async () => ({ lang: 'zh-Hans', segments: [{ start: 0, end: 1, text: '字幕' }] }),
    download: async () => {
      throw abortErr;
    },
  });
  await assert.rejects(prepareYtdlp(`https://www.youtube.com/watch?v=${vid2}`, { keepMedia: true }, deps2), (e) => err(e) === abortErr);
});
