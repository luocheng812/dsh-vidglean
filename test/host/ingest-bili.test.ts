/** Ingest coverage tests for prepareBili: subtitle happy path/fallback, ASR fallback, reuse, force, error mapping, and ensureMedia copy fallbacks. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: point VIDGLEAN_HOME at a fresh temp dir before importing host modules.
const HOME = await mkdtemp(join(tmpdir(), 'vg-ingest-bili-'));
process.env['VIDGLEAN_HOME'] = HOME;

const { prepareBili, ensureMedia, concatDurlParts, buildConcatList } = await import('../../src/host/media/ingest-bili.ts');
const bili = await import('../../src/host/media/bili.ts');
const store = await import('../../src/host/library/store.ts');
import { errorLike } from '../../src/host/shared/errors.ts';
import type { TranscriptSegment } from '../../src/host/shared/types.ts';

after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));

// Each test starts from an empty library so ids reused across scenarios never leak transcripts.
beforeEach(async () => {
  await rm(store.LIB_DIR, { recursive: true, force: true });
  await rm(join(store.DATA_ROOT, 'library'), { recursive: true, force: true });
});

const err = (e: unknown) => errorLike(e);

/** Collected log lines plus a logger function. */
function logSink() {
  const lines: string[] = [];
  return { lines, log: (m: string) => lines.push(m) };
}

const BVID = 'BV1test00001';
const CID = 111;
const PAGE2_CID = 222;

interface BiliRef {
  bvid: string;
  page?: number | undefined;
}
interface BiliOwner {
  name: string;
  mid: number;
}
interface BiliPage {
  page: number;
  cid: number;
  part?: string | undefined;
  duration: number | string;
}
interface BiliView {
  bvid?: string | undefined;
  aid?: number | undefined;
  cid?: number | undefined;
  title?: string | undefined;
  owner?: BiliOwner | undefined;
  duration?: number | string | undefined;
  pic?: string | undefined;
  desc?: string | undefined;
  stat?: { view: number; like: number } | null | undefined;
  pubdate?: number | undefined;
  pages?: BiliPage[] | undefined;
}
interface BiliSubtitle {
  lan: string;
  lanDoc: string;
  url: string;
}
interface BiliCallOpts {
  cookie?: string | undefined;
  signal?: AbortSignal | undefined;
}
interface BiliDashTrack {
  url: string;
  backupUrls: string[];
  width?: number;
  height?: number;
  codecs?: string;
}
interface BiliDash {
  audio: BiliDashTrack;
  video: BiliDashTrack;
  duration: number;
}
interface BiliDurlPart {
  url: string;
  backupUrls: string[];
  size?: number;
  length?: number;
}
interface BiliDurl {
  url?: string;
  backupUrls?: string[];
  size?: number;
  length?: number;
  parts?: BiliDurlPart[];
}
interface DownloadResult {
  path: string;
  bytes: number;
}
interface AsrResult {
  language?: string;
  duration?: number;
  segments: TranscriptSegment[];
}
interface AsrOpts {
  model: string;
  language: string;
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
  proxy?: string | undefined;
}
interface MediaOpts {
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}
interface ConcatCallOpts {
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}
type ConcatFn = (partPaths: string[], outPath: string, opts: ConcatCallOpts) => Promise<{ ok: boolean; error?: string }>;
interface RunOpts {
  timeoutMs?: number;
  signal?: AbortSignal;
}
interface BiliApi {
  resolveInput(...args: Parameters<typeof bili.resolveInput>): Promise<BiliRef>;
  getView(...args: Parameters<typeof bili.getView>): Promise<BiliView>;
  pickPage(view: BiliView, page?: number): BiliPage;
  getSubtitleList(view: BiliView, cid: number, opts: BiliCallOpts): Promise<BiliSubtitle[]>;
  fetchSubtitleSegments(item: BiliSubtitle, opts: BiliCallOpts): Promise<{ segments: TranscriptSegment[] }>;
  getDash(...args: Parameters<typeof bili.getDash>): Promise<BiliDash>;
  getDurl(...args: Parameters<typeof bili.getDurl>): Promise<BiliDurl>;
  downloadTo(url: string, dest: string, opts: BiliCallOpts): Promise<DownloadResult>;
  partPath(dest: string): string;
}
interface BiliDeps {
  api: BiliApi;
  asrTranscribe(wav: string, outJson: string, opts: AsrOpts): Promise<AsrResult>;
  extractAudioWav(audioPath: string, wavPath: string, opts: MediaOpts): Promise<boolean>;
  mux(audioPath: string, videoPath: string, outPath: string, opts: MediaOpts): Promise<{ ok: boolean }>;
  concatDurlParts: ConcatFn;
}
interface BiliDepsCfg {
  view?: BiliView;
  ref?: BiliRef;
  subs?: BiliSubtitle[];
  segments?: (item: BiliSubtitle) => { segments: TranscriptSegment[] };
  getDash?: BiliApi['getDash'];
  getDurl?: BiliApi['getDurl'];
  downloadTo?: (url: string, dest: string, opts: BiliCallOpts) => Promise<DownloadResult>;
  asrTranscribe?: (wav: string, outJson: string, opts: AsrOpts) => Promise<AsrResult>;
  extractAudioWav?: (audioPath: string, wavPath: string, opts: MediaOpts) => Promise<boolean>;
  mux?: (audioPath: string, videoPath: string, outPath: string, opts: MediaOpts) => Promise<{ ok: boolean }>;
  concatDurlParts?: ConcatFn;
}
interface BiliCalls {
  resolveInput: Array<{ input: string; opts: BiliCallOpts }>;
  getView: Array<{ ref: BiliRef; opts: BiliCallOpts }>;
  pickPage: Array<number | undefined>;
  getSubtitleList: Array<{ view: BiliView; cid: number; opts: BiliCallOpts }>;
  fetchSubtitleSegments: Array<{ item: BiliSubtitle; opts: BiliCallOpts }>;
  getDash: number;
  getDurl: number;
  downloads: Array<{ url: string; dest: string; opts?: BiliCallOpts }>;
  asr: Array<{ wav: string; outJson: string; opts: AsrOpts }>;
  extract: Array<{ audioPath: string; wav: string; opts: MediaOpts }>;
  mux: number;
  concat: Array<{ partPaths: string[]; outPath: string; opts: ConcatCallOpts }>;
}

function viewOf(overrides: Partial<BiliView> = {}): BiliView {
  return {
    bvid: BVID,
    aid: 1001,
    cid: CID,
    title: '线性代数导论',
    owner: { name: '数学老师', mid: 42 },
    duration: 600,
    pic: 'https://i0.hdslb.com/cover.jpg',
    desc: '第一讲：向量与矩阵。',
    stat: { view: 1000, like: 50 },
    pubdate: 1700000000,
    pages: [
      { page: 1, cid: CID, part: '一、向量', duration: 100 },
      { page: 2, cid: PAGE2_CID, part: '二、矩阵', duration: 200 },
    ],
    ...overrides,
  };
}

/**
 * Build a fake bili API + injectable transcode deps. Unconfigured I/O throws so no real network
 * or subprocess can ever be reached.
 */
function makeDeps(cfg: BiliDepsCfg = {}): { deps: BiliDeps; calls: BiliCalls; view: BiliView } {
  const view = cfg.view || viewOf();
  const calls: BiliCalls = {
    resolveInput: [],
    getView: [],
    pickPage: [],
    getSubtitleList: [],
    fetchSubtitleSegments: [],
    getDash: 0,
    getDurl: 0,
    downloads: [],
    asr: [],
    extract: [],
    mux: 0,
    concat: [],
  };
  const api: BiliApi = {
    resolveInput: async (input, opts) => {
      calls.resolveInput.push({ input, opts });
      return cfg.ref || { bvid: BVID, page: 1 };
    },
    getView: async (ref, opts) => {
      calls.getView.push({ ref, opts });
      return view;
    },
    pickPage: (v, page) => {
      calls.pickPage.push(page);
      return bili.pickPage(v, page) as BiliPage;
    },
    getSubtitleList: async (v, cid, opts) => {
      calls.getSubtitleList.push({ view: v, cid, opts });
      return cfg.subs || [];
    },
    fetchSubtitleSegments: async (item, opts) => {
      calls.fetchSubtitleSegments.push({ item, opts });
      if (cfg.segments) return cfg.segments(item);
      return { segments: [{ start: 0, end: 1, text: '默认字幕' }] };
    },
    getDash: async (...args) => {
      calls.getDash += 1;
      if (cfg.getDash) return cfg.getDash(...args);
      return {
        audio: { url: 'https://cdn/audio.m4s', backupUrls: [] },
        video: { url: 'https://cdn/video.m4s', backupUrls: [], width: 640, height: 360, codecs: 'avc1' },
        duration: 100,
      };
    },
    getDurl: async (...args) => {
      calls.getDurl += 1;
      if (cfg.getDurl) return cfg.getDurl(...args);
      throw new bili.BiliError('NO_DURL', '没有 durl');
    },
    downloadTo: async (url, dest, opts) => {
      calls.downloads.push({ url, dest, opts });
      if (cfg.downloadTo) return cfg.downloadTo(url, dest, opts);
      await writeFile(dest, url.includes('audio') ? 'AUDIO-BYTES' : 'VIDEO-BYTES');
      return { path: dest, bytes: 10 };
    },
    partPath: bili.partPath,
  };
  const deps: BiliDeps = {
    api,
    asrTranscribe: async (wav, outJson, opts) => {
      calls.asr.push({ wav, outJson, opts });
      if (cfg.asrTranscribe) return cfg.asrTranscribe(wav, outJson, opts);
      await writeFile(outJson, '{"partial":true}');
      return { language: 'en', duration: 95, segments: [{ start: 0, end: 1.5, text: 'hello asr' }] };
    },
    extractAudioWav: async (audioPath, wav, opts) => {
      calls.extract.push({ audioPath, wav, opts });
      if (cfg.extractAudioWav) return cfg.extractAudioWav(audioPath, wav, opts);
      await writeFile(wav, 'WAV-BYTES');
      return true;
    },
    mux: async (audioPath, videoPath, outPath, opts) => {
      calls.mux += 1;
      if (cfg.mux) return cfg.mux(audioPath, videoPath, outPath, opts);
      await writeFile(outPath, 'MUXED');
      return { ok: true };
    },
    concatDurlParts: async (partPaths, outPath, opts) => {
      if (cfg.concatDurlParts) return cfg.concatDurlParts(partPaths, outPath, opts);
      calls.concat.push({ partPaths, outPath, opts });
      let text = '';
      for (const p of partPaths) text += await readFile(p, 'utf8');
      await writeFile(outPath, text);
      return { ok: true };
    },
  };
  return { deps, calls, view };
}

/* ------------------------------ subtitle happy paths ------------------------------ */

test('prepareBili: happy path 通过字幕接口保存 B 站字幕并写全 meta 字段（keepMedia=false）', async () => {
  const ac = new AbortController();
  const { lines, log } = logSink();
  const subs = [
    { lan: 'zh-Hans', lanDoc: '中文（简体）', url: 'https://sub/zh.json' },
    { lan: 'en', lanDoc: 'English', url: 'https://sub/en.json' },
  ];
  const { deps, calls } = makeDeps({
    subs,
    segments: (item) => ({
      segments: [
        { start: 0, end: 1.2, text: item.lan === 'zh-Hans' ? '向量加法' : 'vector addition' },
        { start: 1.2, end: 2.4, text: '满足交换律' },
      ],
    }),
  });
  const meta = await prepareBili('BV1test00001', { cookie: 'SESSDATA=abc', asrModel: 'tiny', proxy: 'http://127.0.0.1:7890', keepMedia: false, log, signal: ac.signal }, deps);
  const id = `${BVID}-p1`;

  assert.deepEqual(calls.resolveInput, [{ input: 'BV1test00001', opts: { cookie: 'SESSDATA=abc', signal: ac.signal } }]);
  assert.equal(calls.getView.length, 1);
  assert.deepEqual(calls.getView[0]!.ref, { bvid: BVID, page: 1 });
  assert.deepEqual(calls.getView[0]!.opts, { cookie: 'SESSDATA=abc', signal: ac.signal });
  assert.deepEqual(calls.pickPage, [1]);
  assert.equal(calls.getSubtitleList.length, 1);
  assert.equal(calls.getSubtitleList[0]!.cid, CID);
  assert.deepEqual(calls.getSubtitleList[0]!.opts, { cookie: 'SESSDATA=abc', signal: ac.signal });
  assert.equal(calls.fetchSubtitleSegments.length, 1);
  assert.deepEqual(calls.fetchSubtitleSegments[0]!.item, subs[0]);
  assert.deepEqual(calls.fetchSubtitleSegments[0]!.opts, { signal: ac.signal });
  assert.equal(calls.getDash, 0);
  assert.equal(calls.downloads.length, 0);

  assert.equal(meta.id, id);
  assert.equal(meta.platform, 'bilibili');
  assert.equal(meta.bvid, BVID);
  assert.equal(meta.aid, 1001);
  assert.equal(meta.cid, CID);
  assert.equal(meta.page, 1);
  assert.equal(meta.pages, 2);
  assert.equal(meta.title, '线性代数导论');
  assert.equal(meta.author, '数学老师');
  assert.equal(meta.authorMid, 42);
  assert.equal(meta.duration, 100);
  assert.equal(meta.cover, 'https://i0.hdslb.com/cover.jpg');
  assert.equal(meta.desc, '第一讲：向量与矩阵。');
  assert.deepEqual(meta.stats, { view: 1000, like: 50 });
  assert.equal(meta.pubdate, 1700000000);
  assert.equal(meta.url, `https://www.bilibili.com/video/${BVID}`);
  assert.equal(meta.status, 'transcribed');
  assert.equal(meta.transcriptSource, 'bilibili-subtitle:zh-Hans');
  assert.equal(meta.transcriptChars, '向量加法'.length + '满足交换律'.length);
  assert.equal(meta.error, null);
  assert.deepEqual(meta.files, {});
  assert.ok(lines.includes('获取 B 站 AI/CC 字幕...'));

  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'bilibili-subtitle:zh-Hans');
  assert.equal(saved.transcript!.language, 'zh-Hans');
  assert.equal(saved.transcript!.duration, 100);
  assert.equal(saved.transcript!.segments.length, 2);
  assert.ok(saved.meta.tags!.length === 0);
});

test('prepareBili: page=2 使用分 P 的 cid/标题/时长并保留分 P 链接（opts.page 优先于 ref.page）', async () => {
  const { deps, calls } = makeDeps({ ref: { bvid: BVID, page: 1 }, subs: [{ lan: 'en', lanDoc: 'English', url: 'https://sub/en.json' }] });
  const meta = await prepareBili('BV1test00001?p=2', { page: 2, keepMedia: false }, deps);
  const id = `${BVID}-p2`;
  assert.deepEqual(calls.pickPage, [2]);
  assert.equal(calls.getSubtitleList[0]!.cid, PAGE2_CID);
  assert.equal(meta.id, id);
  assert.equal(meta.page, 2);
  assert.equal(meta.cid, PAGE2_CID);
  assert.equal(meta.title, '线性代数导论 · P2 二、矩阵');
  assert.equal(meta.duration, 200);
  assert.equal(meta.url, `https://www.bilibili.com/video/${BVID}?p=2`);
  assert.equal(meta.transcriptSource, 'bilibili-subtitle:en');
});

test('prepareBili: ref.page 在未传 opts.page 时生效；缺 owner/pages/desc 字段时使用默认值', async () => {
  const view = viewOf({
    owner: undefined,
    desc: undefined,
    stat: undefined,
    pic: undefined,
    pubdate: undefined,
    title: undefined,
    cid: 333,
    pages: [
      { page: 1, cid: CID, part: '一', duration: 10 },
      { page: 2, cid: PAGE2_CID, part: '二', duration: 20 },
      { page: 3, cid: 333, part: '三', duration: 30 },
    ],
  });
  const { deps, calls } = makeDeps({ ref: { bvid: BVID, page: 3 }, view, subs: [{ lan: 'en', lanDoc: 'English', url: 'https://sub/en.json' }] });
  const meta = await prepareBili('BV1test00001', { keepMedia: false }, deps);
  assert.deepEqual(calls.pickPage, [3]);
  assert.equal(meta.id, `${BVID}-p3`);
  assert.equal(meta.pages, 3);
  assert.equal(meta.author, '');
  assert.equal(meta.authorMid, 0);
  assert.equal(meta.cover, '');
  assert.equal(meta.desc, '');
  assert.equal(meta.stats, null);
  assert.equal(meta.pubdate, 0);
  assert.equal(meta.duration, 30);
  assert.equal(meta.cid, 333);
});

test('prepareBili: 字幕逐条回退——首条抛错、次条空，第三条成功；失败不记日志但最终采用可用字幕', async () => {
  const subs = [
    { lan: 'zh-Hans', lanDoc: '中文（简体）', url: 'https://sub/1.json' },
    { lan: 'en', lanDoc: 'English', url: 'https://sub/2.json' },
    { lan: 'ja', lanDoc: '日本語', url: 'https://sub/3.json' },
    { lan: 'ko', lanDoc: '한국어', url: 'https://sub/4.json' },
  ];
  let n = 0;
  const { deps, calls } = makeDeps({
    subs,
    segments: () => {
      n += 1;
      if (n === 1) throw new Error('subtitle 500');
      if (n === 2) return { segments: [] };
      return { segments: [{ start: 0, end: 1, text: '第三条可用' }] };
    },
  });
  const meta = await prepareBili('BV1test00001', { keepMedia: false }, deps);
  assert.equal(calls.fetchSubtitleSegments.length, 3);
  assert.equal(calls.fetchSubtitleSegments[2]!.item.lan, 'ja');
  assert.equal(meta.transcriptSource, 'bilibili-subtitle:ja');
  assert.equal(meta.transcriptChars, '第三条可用'.length);
  assert.equal(calls.getDash, 0);
});

/* ------------------------------ ASR fallback ------------------------------ */

test('prepareBili: 无字幕走 ASR 成功（无中文字幕→auto，keepMedia=false 只下音频，清理 wav/.asr.json）', async () => {
  const { deps, calls } = makeDeps({ subs: [] });
  const ac = new AbortController();
  const { lines, log } = logSink();
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  let asrLanguage = '';
  deps.asrTranscribe = async (wav, outJson, opts) => {
    calls.asr.push({ wav, outJson, opts });
    asrLanguage = opts.language;
    assert.equal(await readFile(wav, 'utf8'), 'WAV-BYTES');
    await writeFile(outJson, '{"partial":true}');
    return {
      language: 'en',
      duration: 95,
      segments: [
        { start: 0, end: 1.5, text: 'hello asr' },
        { start: 1.5, end: 3, text: 'second line' },
      ],
    };
  };
  const meta = await prepareBili('BV1test00001', { keepMedia: false, asrModel: 'tiny', lang: 'zh', proxy: 'http://127.0.0.1:7890', log, signal: ac.signal }, deps);

  assert.equal(calls.fetchSubtitleSegments.length, 0);
  assert.equal(calls.getDash, 1);
  assert.deepEqual(
    calls.downloads.map((d) => d.url),
    ['https://cdn/audio.m4s']
  );
  assert.equal(calls.downloads[0]!.dest, join(dir, 'audio.m4a'));
  assert.equal(calls.mux, 0, 'keepMedia=false 不下载视频/不合并');
  assert.equal(calls.asr.length, 1);
  assert.equal(asrLanguage, 'auto', '无中文字幕时交给 Whisper 自动检测');
  const asrOpts = calls.asr[0]!.opts;
  assert.equal(asrOpts.model, 'tiny');
  assert.equal(asrOpts.proxy, 'http://127.0.0.1:7890');
  assert.equal(asrOpts.signal, ac.signal);
  assert.equal(calls.asr[0]!.wav, join(dir, 'audio.wav'));
  assert.equal(calls.asr[0]!.outJson, join(dir, '.asr.json'));
  assert.equal(existsSync(join(dir, 'audio.wav')), false);
  assert.equal(existsSync(join(dir, '.asr.json')), false);
  assert.equal(existsSync(join(dir, 'audio.m4a')), true);
  assert.ok(lines.includes('没有可用字幕，准备下载音频并在本机转写...'));
  assert.ok(lines.includes('没有中文字幕，语音转写使用自动语言检测...'));

  assert.equal(meta.status, 'transcribed');
  assert.equal(meta.transcriptSource, 'local-whisper');
  assert.equal(meta.transcriptChars, 'hello asr'.length + 'second line'.length);
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a') });
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'local-whisper');
  assert.equal(saved.transcript!.language, 'en');
  assert.equal(saved.transcript!.duration, 95);
  assert.equal(saved.transcript!.segments.length, 2);
});

test('prepareBili: 有中文字幕列表但字幕不可用时 ASR 语言保留 zh', async () => {
  const { deps, calls } = makeDeps({
    subs: [{ lan: 'ai-zh', lanDoc: '中文（自动生成）', url: 'https://sub/ai-zh.json' }],
    segments: () => {
      throw new Error('字幕下载失败');
    },
  });
  const meta = await prepareBili('BV1test00001', { keepMedia: false }, deps);
  assert.equal(calls.getDash, 1);
  assert.equal(calls.asr.length, 1);
  assert.equal(calls.asr[0]!.opts.language, 'zh');
  assert.equal(meta.transcriptSource, 'local-whisper');
});

test('prepareBili: 无字幕 ASR + keepMedia=true 时第二遍 ensureMedia 下载视频轨并 mux 成 mp4', async () => {
  const { deps, calls } = makeDeps({ subs: [] });
  const { log } = logSink();
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  const meta = await prepareBili('BV1test00001', { keepMedia: true, log }, deps);
  assert.equal(calls.getDash, 2);
  assert.deepEqual(
    calls.downloads.map((d) => d.url),
    ['https://cdn/audio.m4s', 'https://cdn/video.m4s']
  );
  assert.equal(calls.mux, 1);
  assert.equal(calls.asr.length, 1);
  assert.equal(existsSync(join(dir, 'audio.m4a')), true);
  assert.equal(existsSync(join(dir, 'video.m4s')), true);
  assert.equal(existsSync(join(dir, 'video.mp4')), true);
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a'), video: join(dir, 'video.m4s'), mp4: join(dir, 'video.mp4') });
  assert.equal(await readFile(join(dir, 'video.mp4'), 'utf8'), 'MUXED');
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.deepEqual(saved.meta.files, meta.files);
  assert.equal(saved.meta.transcriptSource, 'local-whisper');
});

test('prepareBili: 字幕获取抛异常时记录日志并回退 ASR', async () => {
  const { deps, calls } = makeDeps({ subs: [] });
  deps.api.getSubtitleList = async () => {
    throw new Error('字幕接口 412');
  };
  const { lines, log } = logSink();
  const meta = await prepareBili('BV1test00001', { keepMedia: false, log }, deps);
  assert.ok(lines.some((m) => m.includes('字幕接口异常：字幕接口 412')));
  assert.equal(calls.asr.length, 1);
  assert.equal(meta.transcriptSource, 'local-whisper');
});

test('prepareBili: 无字幕且 DASH 失败→durl 单文件回退成功；keepMedia 阶段复用单文件不再联网', async () => {
  const { deps, calls } = makeDeps({
    subs: [],
    getDash: () => {
      throw new bili.BiliError('PLAYURL', 'DASH 不可用');
    },
    getDurl: async () => ({ url: 'https://cdn/single.mp4', backupUrls: ['https://cdn/single-backup.mp4'], size: 10 }),
  });
  const durlDownloads: Array<{ url: string; dest: string }> = [];
  deps.api.downloadTo = async (url, dest) => {
    durlDownloads.push({ url, dest });
    await writeFile(dest, 'SINGLE-BYTES');
    return { path: dest, bytes: 12 };
  };
  const { lines, log } = logSink();
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  const meta = await prepareBili('BV1test00001', { keepMedia: true, log }, deps);
  assert.equal(calls.getDash, 1);
  assert.equal(calls.getDurl, 1);
  assert.deepEqual(
    durlDownloads.map((d) => d.url),
    ['https://cdn/single.mp4']
  );
  assert.equal(calls.mux, 0, 'durl 单文件已含音视频，不需要 mux');
  assert.equal(existsSync(join(dir, '.durl-single')), true);
  assert.equal(await readFile(join(dir, 'audio.m4a'), 'utf8'), 'SINGLE-BYTES');
  assert.equal(await readFile(join(dir, 'video.mp4'), 'utf8'), 'SINGLE-BYTES');
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a'), video: join(dir, 'video.mp4'), mp4: join(dir, 'video.mp4') });
  assert.ok(lines.some((m) => m.includes('DASH 播放流不可用')));
  assert.ok(lines.some((m) => m.includes('尝试 durl 单文件回退')));
  assert.ok(lines.some((m) => m.includes('下载 durl 单文件')));
});

test('prepareBili: 无字幕且 ASR 失败映射错误码——NO_AUDIO / ASR_FAILED / ASR_EMPTY', async () => {
  // NO_AUDIO: ensureMedia finds no audio after download (file missing)
  {
    const { deps } = makeDeps({
      subs: [],
      downloadTo: async () => ({ path: 'missing', bytes: 0 }),
    });
    await assert.rejects(prepareBili('BV1test00001', { keepMedia: false }, deps), (e) => err(e).name === 'StudyError' && err(e).code === 'NO_AUDIO');
  }
  // ASR_FAILED: extractAudioWav false
  {
    let asrCalls = 0;
    const { deps } = makeDeps({ subs: [], extractAudioWav: async () => false });
    const orig = deps.asrTranscribe;
    deps.asrTranscribe = async (...args) => {
      asrCalls += 1;
      return orig(...args);
    };
    await assert.rejects(prepareBili('BV1test00001', { keepMedia: false }, deps), (e) => err(e).name === 'StudyError' && err(e).code === 'ASR_FAILED');
    assert.equal(asrCalls, 0);
  }
  // ASR_EMPTY: empty transcript, temp files cleaned
  {
    let wavSeen = '';
    let jsonSeen = '';
    const { deps } = makeDeps({
      subs: [],
      asrTranscribe: async (_wav, outJson) => {
        await writeFile(outJson, '{}');
        return { segments: [] };
      },
      extractAudioWav: async (_in, wav) => {
        await writeFile(wav, 'WAV');
        return true;
      },
    });
    deps.asrTranscribe = async (wav, outJson) => {
      wavSeen = wav;
      jsonSeen = outJson;
      await writeFile(outJson, '{}');
      return { segments: [] };
    };
    await assert.rejects(prepareBili('BV1test00001', { keepMedia: false }, deps), (e) => err(e).name === 'StudyError' && err(e).code === 'ASR_EMPTY');
    assert.equal(existsSync(wavSeen), false);
    assert.equal(existsSync(jsonSeen), false);
    const id = `${BVID}-p1`;
    assert.equal(existsSync(join(store.videoDir(id), 'audio.m4a')), true, '已下载的音频保留');
  }
});

/* ------------------------------ reuse / force ------------------------------ */

test('prepareBili: 已有转写时复用，不调字幕/ASR/下载，并保留用户状态与 legacy meta.url', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await store.writeMeta(id, {
    id,
    platform: 'bilibili',
    bvid: BVID,
    aid: 1001,
    cid: CID,
    page: 1,
    pages: 2,
    title: '旧标题',
    status: 'transcribed',
    transcriptSource: 'bilibili-subtitle:zh-Hans',
    transcriptChars: 2,
    tags: ['线代'],
    collections: ['复习'],
    favorite: true,
    studiedAt: '2024-04-01T00:00:00.000Z',
    review: { state: 'mastered', count: 3, lastReviewedAt: '2024-04-02T00:00:00.000Z' },
    summary: { chars: 3 },
    notes: { title: '旧笔记' },
    cardCount: 5,
    createdAt: '2024-04-01T00:00:00.000Z',
    files: {},
  });
  await store.saveTranscript(id, { source: 'bilibili-subtitle:zh-Hans', language: 'zh-Hans', duration: 100, segments: [{ start: 0, end: 1, text: '旧字幕' }] });
  let subtitleCalls = 0;
  const { deps } = makeDeps({
    subs: [{ lan: 'en', lanDoc: 'English', url: 'https://sub/en.json' }],
    segments: () => {
      subtitleCalls += 1;
      throw new Error('must not fetch subtitles when transcript exists');
    },
  });
  const meta = await prepareBili('BV1test00001', { keepMedia: false }, deps);
  assert.equal(subtitleCalls, 0);
  assert.equal(meta.title, '线性代数导论');
  assert.equal(meta.status, 'transcribed');
  assert.equal(meta.transcriptSource, 'bilibili-subtitle:zh-Hans');
  assert.equal(meta.transcriptChars, 2);
  assert.deepEqual(meta.tags, ['线代']);
  assert.deepEqual(meta.collections, ['复习']);
  assert.equal(meta.favorite, true);
  assert.equal(meta.studiedAt, '2024-04-01T00:00:00.000Z');
  assert.deepEqual(meta.review, { state: 'mastered', count: 3, lastReviewedAt: '2024-04-02T00:00:00.000Z' });
  assert.deepEqual(meta.summary, { chars: 3 });
  assert.deepEqual(meta.notes, { title: '旧笔记' });
  assert.equal(meta.cardCount, 5);
  assert.equal(meta.createdAt, '2024-04-01T00:00:00.000Z');
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.deepEqual(saved.transcript!.segments, [{ start: 0, end: 1, text: '旧字幕' }]);
});

test('prepareBili: force=true 时重新抓字幕并覆盖旧转写', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await store.writeMeta(id, { id, platform: 'bilibili', bvid: BVID, title: '旧标题', status: 'transcribed', transcriptSource: 'local-whisper', transcriptChars: 2, files: {} });
  await store.saveTranscript(id, { source: 'local-whisper', language: 'zh', duration: 50, segments: [{ start: 0, end: 1, text: '旧字幕' }] });
  const { deps, calls } = makeDeps({
    subs: [{ lan: 'zh-Hans', lanDoc: '中文（简体）', url: 'https://sub/zh.json' }],
    segments: () => ({ segments: [{ start: 0, end: 2, text: '新字幕' }] }),
  });
  const meta = await prepareBili('BV1test00001', { force: true, keepMedia: false }, deps);
  assert.equal(calls.fetchSubtitleSegments.length, 1);
  assert.equal(meta.transcriptSource, 'bilibili-subtitle:zh-Hans');
  assert.equal(meta.transcriptChars, '新字幕'.length);
  const saved = await store.getVideo(id);
  assert.ok(saved);
  assert.equal(saved.transcript!.source, 'bilibili-subtitle:zh-Hans');
  assert.deepEqual(saved.transcript!.segments, [{ start: 0, end: 2, text: '新字幕' }]);
});

/* ------------------------------ error propagation ------------------------------ */

test('prepareBili: 非法输入/上游错误原样传播，预取消 signal 不调用 api', async () => {
  {
    const { deps } = makeDeps();
    deps.api.resolveInput = async () => {
      throw new bili.BiliError('BAD_INPUT', '不是可识别的 B 站视频链接或 BV 号');
    };
    await assert.rejects(prepareBili('xx', {}, deps), (e) => err(e).name === 'BiliError' && err(e).code === 'BAD_INPUT');
  }
  {
    const { deps } = makeDeps();
    deps.api.getView = async () => {
      throw new bili.BiliError('NOT_FOUND', '视频不存在或已删除');
    };
    await assert.rejects(prepareBili('BV1test00001', {}, deps), (e) => err(e).name === 'BiliError' && err(e).code === 'NOT_FOUND');
  }
  {
    let calls = 0;
    const { deps } = makeDeps();
    deps.api.resolveInput = async () => {
      calls += 1;
      return { bvid: BVID };
    };
    await assert.rejects(prepareBili('BV1test00001', { signal: AbortSignal.abort() }, deps), (e) => err(e).name === 'AbortError' && err(e).code === 'ABORTED');
    assert.equal(calls, 0);
  }
});

test('prepareBili: keepMedia 阶段媒体失败被记录为日志并返回已转写的 meta', async () => {
  const { deps, calls } = makeDeps({ subs: [{ lan: 'en', lanDoc: 'English', url: 'https://sub/en.json' }] });
  deps.api.getDash = async () => {
    calls.getDash += 1;
    throw new bili.BiliError('PLAYURL', '没有播放流');
  };
  deps.api.getDurl = async () => {
    calls.getDurl += 1;
    throw new bili.BiliError('NO_DURL', '没有 durl');
  };
  const { lines, log } = logSink();
  const meta = await prepareBili('BV1test00001', { keepMedia: true, log }, deps);
  assert.ok(lines.some((m) => m.includes('媒体下载跳过：')));
  assert.equal(meta.status, 'transcribed');
  assert.equal(meta.transcriptSource, 'bilibili-subtitle:en');
  assert.deepEqual(meta.files, {});
});

/* ------------------------------ ensureMedia copy fallbacks ------------------------------ */

test('ensureMedia: durl 单文件复用时 fs.link 失败则回退 copyFile 生成 video.mp4', async () => {
  const id = 'bv-copy-fallback';
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'audio.m4a'), 'SINGLE');
  await writeFile(join(dir, 'video.mp4'), ''); // 0-byte placeholder makes mp4Ok false and fs.link fail with EEXIST
  await writeFile(join(dir, '.durl-single'), '1');
  let network = 0;
  const api = {
    async getDash() {
      network += 1;
      throw new Error('must not fetch');
    },
    async getDurl() {
      network += 1;
      throw new Error('must not fetch');
    },
    async downloadTo() {
      network += 1;
      throw new Error('must not fetch');
    },
    partPath: bili.partPath,
  };
  const out = await ensureMedia({ bvid: BVID, aid: 1 }, 2, id, { keepMedia: true, log: () => {} }, { api });
  assert.equal(network, 0);
  assert.equal(out.audioPath, join(dir, 'audio.m4a'));
  assert.equal(out.videoPath, join(dir, 'video.mp4'));
  assert.equal(out.mp4Path, join(dir, 'video.mp4'));
  assert.equal(await readFile(join(dir, 'video.mp4'), 'utf8'), 'SINGLE');
});

/* ------------------------------ durl multi-part concat ------------------------------ */

/** @param {number} n */
function multiDurl(n: number, prefix = 'https://cdn/seg'): BiliDurl {
  return {
    url: `${prefix}0.mp4`,
    backupUrls: [`${prefix}0.bak`],
    size: n * 10,
    length: n * 1000,
    parts: Array.from({ length: n }, (_, i) => ({ url: `${prefix}${i}.mp4`, backupUrls: [`${prefix}${i}.bak`], size: 10, length: 1000 })),
  };
}

/** Fail the first two DASH attempts with PLAYURL so ensureMedia goes straight to durl. */
const dashFails = () => {
  throw new bili.BiliError('PLAYURL', 'DASH 不可用');
};

test('ensureMedia 多段 durl：逐段下载→按序拼接→audio.m4a 完整落盘，临时段与列表全部清理', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const ac = new AbortController();
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(3) });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    await writeFile(dest, `SEG:${url}`);
    return { path: dest, bytes: 20 };
  };
  const { lines, log } = logSink();
  const out = await ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log, signal: ac.signal }, deps);

  assert.equal(calls.getDash, 1);
  assert.equal(calls.getDurl, 1);
  assert.deepEqual(
    calls.downloads.map((d) => d.url),
    ['https://cdn/seg0.mp4', 'https://cdn/seg1.mp4', 'https://cdn/seg2.mp4'],
    'segments are downloaded in interface (playback) order, primary URL first'
  );
  const segPaths = [0, 1, 2].map((i) => join(dir, '.durl-parts', `part${i}.m4s`));
  assert.deepEqual(
    calls.downloads.map((d) => d.dest),
    segPaths,
    'each segment goes to its own temp file under .durl-parts'
  );
  assert.equal(calls.concat.length, 1, 'one concat call for all three segments');
  assert.deepEqual(calls.concat[0]!.partPaths, segPaths, 'concat receives segments in order');
  assert.equal(calls.concat[0]!.outPath, join(dir, '.durl-parts', 'merged.mp4'));
  assert.equal(calls.concat[0]!.opts.signal, ac.signal);
  assert.equal(calls.concat[0]!.opts.log, log);
  assert.equal(calls.mux, 0, 'durl already carries audio+video');

  assert.equal(out.audioPath, join(dir, 'audio.m4a'));
  assert.equal(out.videoPath, null);
  assert.equal(out.mp4Path, null);
  assert.equal(await readFile(out.audioPath, 'utf8'), 'SEG:https://cdn/seg0.mp4SEG:https://cdn/seg1.mp4SEG:https://cdn/seg2.mp4');
  assert.equal(existsSync(join(dir, '.durl-parts')), false, 'temp segment dir is removed after concat');
  assert.equal(existsSync(join(dir, '.durl-single')), true);
  assert.deepEqual((await readdir(dir)).sort(), ['.durl-single', 'audio.m4a']);
  assert.ok(lines.some((m) => m.includes('下载 durl 多段（共 3 段，逐段下载后用 ffmpeg 拼接）')));
  assert.ok(lines.includes('下载 durl 第 1/3 段...') && lines.includes('下载 durl 第 3/3 段...'));
});

test('ensureMedia 多段 durl + keepMedia：拼接结果同时作为 audio.m4a 与 video.mp4，缓存命中后不再联网', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(2) });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    await writeFile(dest, `[${url}]`);
    return { path: dest, bytes: 10 };
  };
  const out = await ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: true, log: () => {} }, deps);
  assert.equal(calls.concat.length, 1);
  assert.equal(out.audioPath, join(dir, 'audio.m4a'));
  assert.equal(out.videoPath, join(dir, 'video.mp4'));
  assert.equal(out.mp4Path, join(dir, 'video.mp4'));
  const merged = '[https://cdn/seg0.mp4][https://cdn/seg1.mp4]';
  assert.equal(await readFile(out.audioPath, 'utf8'), merged);
  assert.equal(await readFile(out.mp4Path, 'utf8'), merged);
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
  assert.equal(calls.mux, 0);

  // Second call: complete artifact (audio.m4a + video.mp4 + .durl-single) is served from cache.
  let network = 0;
  const offline = {
    async getDash() {
      network += 1;
      throw new Error('must not fetch');
    },
    async getDurl() {
      network += 1;
      throw new Error('must not fetch');
    },
    async downloadTo() {
      network += 1;
      throw new Error('must not fetch');
    },
    partPath: bili.partPath,
  };
  const cache = await ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: true, log: () => {} }, { api: offline });
  assert.equal(network, 0);
  assert.equal(cache.audioPath, out.audioPath);
  assert.equal(cache.mp4Path, out.mp4Path);
});

test('prepareBili: 无字幕+DASH 失败+多段 durl → ASR 阶段拼接一次，keepMedia 阶段复用不再下载', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(3) });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    await writeFile(dest, `P${url.at(-5)}`);
    return { path: dest, bytes: 2 };
  };
  const { lines, log } = logSink();
  const meta = await prepareBili('BV1test00001', { keepMedia: true, log }, deps);

  assert.equal(calls.getDurl, 1, 'getDurl is fetched once; the keepMedia pass reuses audio.m4a');
  assert.equal(calls.downloads.length, 3);
  assert.equal(calls.concat.length, 1, 'concat runs once in the ASR pass');
  assert.equal(calls.extract.length, 1);
  assert.equal(calls.extract[0]!.audioPath, join(dir, 'audio.m4a'), 'ASR extracts from the concatenated full audio');
  assert.equal(calls.mux, 0);
  assert.equal(await readFile(join(dir, 'audio.m4a'), 'utf8'), 'P0P1P2');
  assert.equal(await readFile(join(dir, 'video.mp4'), 'utf8'), 'P0P1P2');
  assert.deepEqual(meta.files, { audio: join(dir, 'audio.m4a'), video: join(dir, 'video.mp4'), mp4: join(dir, 'video.mp4') });
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
  assert.equal(existsSync(join(dir, '.durl-single')), true);
  assert.ok(lines.some((m) => m.includes('下载 durl 多段（共 3 段，逐段下载后用 ffmpeg 拼接）')));
});

test('ensureMedia 已有 DASH 音频 + keepMedia 多段 durl：拼接到 video.mp4，保留原 audio.m4a', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'audio.m4a'), 'DASH-AUDIO');
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(2) });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    await writeFile(dest, url.includes('seg0') ? 'V0' : 'V1');
    return { path: dest, bytes: 2 };
  };
  const out = await ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: true, log: () => {} }, deps);
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'DASH-AUDIO');
  assert.equal(await readFile(out.mp4Path!, 'utf8'), 'V0V1');
  assert.equal(out.videoPath, out.mp4Path);
  assert.deepEqual(
    calls.downloads.map((d) => d.dest),
    [join(dir, '.durl-parts', 'part0.m4s'), join(dir, '.durl-parts', 'part1.m4s')]
  );
  assert.equal(calls.concat.length, 1);
  assert.equal(existsSync(join(dir, '.durl-single')), false, 'existing DASH audio is not replaced by a durl marker');
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
});

test('ensureMedia 多段 durl：某段主地址失败时回退该段备用地址，不影响其它段与拼接顺序', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const durl = {
    parts: [
      { url: 'https://cdn/seg0.mp4', backupUrls: [], size: 1, length: 1 },
      { url: 'https://cdn/seg1-bad.mp4', backupUrls: ['https://cdn/seg1-good.mp4'], size: 1, length: 1 },
    ],
  };
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => durl });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    if (url.includes('bad')) {
      await writeFile(`${dest}.part`, 'stale');
      throw new bili.BiliError('DOWNLOAD', '下载失败 HTTP 403');
    }
    await writeFile(dest, url.includes('seg0') ? 'A' : 'B');
    return { path: dest, bytes: 1 };
  };
  const out = await ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log: () => {} }, deps);
  assert.deepEqual(
    calls.downloads.map((d) => d.url),
    ['https://cdn/seg0.mp4', 'https://cdn/seg1-bad.mp4', 'https://cdn/seg1-good.mp4']
  );
  assert.equal(calls.concat.length, 1);
  assert.deepEqual(calls.concat[0]!.partPaths, [join(dir, '.durl-parts', 'part0.m4s'), join(dir, '.durl-parts', 'part1.m4s')]);
  assert.equal(await readFile(out.audioPath!, 'utf8'), 'AB');
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
});

test('ensureMedia 多段 durl：第 2 段下载失败 → 报错并清理已下载的临时段，不留不完整 audio.m4a', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(2) });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    if (url.includes('seg1')) throw new bili.BiliError('DOWNLOAD', '下载失败 HTTP 500');
    await writeFile(dest, 'SEG0');
    return { path: dest, bytes: 4 };
  };
  const { lines, log } = logSink();
  await assert.rejects(ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log }, deps), (e) => err(e).code === 'DOWNLOAD');
  assert.equal(calls.concat.length, 0, 'concat must not run after a failed segment');
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
  assert.equal(existsSync(join(dir, 'audio.m4a')), false);
  assert.equal(existsSync(join(dir, '.durl-single')), false);
  assert.ok(lines.includes('下载 durl 第 2/2 段...'));
});

test('ensureMedia 多段 durl：拼接失败或未产出文件 → StudyError DURL_CONCAT，清理临时文件且不落盘不完整音频', async () => {
  for (const concatImpl of [
    async () => ({ ok: false, error: `${'x'.repeat(500)}TAIL-FFMPEG` }),
    async () => ({ ok: true }),
    async (_paths: string[], outPath: string) => {
      await writeFile(outPath, '');
      return { ok: true };
    },
  ]) {
    const id = `${BVID}-p1`;
    const dir = store.videoDir(id);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const { deps } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(3), concatDurlParts: concatImpl });
    const { lines, log } = logSink();
    await assert.rejects(ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log }, deps), (e) => {
      assert.equal(err(e).name, 'StudyError');
      assert.equal(err(e).code, 'DURL_CONCAT');
      const message = err(e).message ?? '';
      assert.match(message, /durl 多段拼接失败/);
      assert.ok(message.includes('3 段'));
      return true;
    });
    assert.equal(existsSync(join(dir, '.durl-parts')), false, 'temp parts dir is cleaned on concat failure');
    assert.equal(existsSync(join(dir, 'audio.m4a')), false, 'no partial audio.m4a is left behind');
    assert.equal(existsSync(join(dir, '.durl-single')), false);
    assert.deepEqual(await readdir(dir), []);
    assert.ok(lines.some((m) => m.includes('下载 durl 多段（共 3 段')));
  }
});

test('ensureMedia 多段 durl：concat 抛非 abort 异常也清理临时文件并原样传播', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const boom = new bili.BiliError('DURL_CONCAT', 'ffmpeg 不可用');
  const { deps } = makeDeps({
    subs: [],
    getDash: dashFails,
    getDurl: async () => multiDurl(2),
    concatDurlParts: async () => {
      throw boom;
    },
  });
  await assert.rejects(ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log: () => {} }, deps), (e) => e === boom);
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
  assert.equal(existsSync(join(dir, 'audio.m4a')), false);
});

test('ensureMedia 多段 durl：下载中被取消 → 抛 AbortError，清理临时段，不调用 concat', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const ac = new AbortController();
  const { deps, calls } = makeDeps({ subs: [], getDash: dashFails, getDurl: async () => multiDurl(3) });
  deps.api.downloadTo = async (url, dest) => {
    calls.downloads.push({ url, dest });
    if (url.includes('seg1')) {
      ac.abort();
      throw Object.assign(new Error('操作已取消'), { name: 'AbortError', code: 'ABORTED' });
    }
    await writeFile(dest, 'SEG');
    return { path: dest, bytes: 3 };
  };
  await assert.rejects(ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log: () => {}, signal: ac.signal }, deps), (e) => err(e).name === 'AbortError');
  assert.equal(calls.downloads.length, 2, 'no further segments are downloaded after abort');
  assert.equal(calls.concat.length, 0);
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
  assert.equal(existsSync(join(dir, 'audio.m4a')), false);
  assert.equal(existsSync(join(dir, '.durl-single')), false);
});

test('ensureMedia 多段 durl：拼接阶段被取消 → 抛 AbortError 并清理临时段与输出', async () => {
  const id = `${BVID}-p1`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const ac = new AbortController();
  const { deps } = makeDeps({
    subs: [],
    getDash: dashFails,
    getDurl: async () => multiDurl(2),
    concatDurlParts: async (_paths: string[], outPath: string, opts: ConcatCallOpts) => {
      await writeFile(outPath, 'partial');
      assert.equal(opts.signal, ac.signal);
      ac.abort();
      return { ok: false, error: 'killed' };
    },
  });
  await assert.rejects(ensureMedia({ bvid: BVID, aid: 1 }, CID, id, { keepMedia: false, log: () => {}, signal: ac.signal }, deps), (e) => err(e).name === 'AbortError');
  assert.equal(existsSync(join(dir, '.durl-parts')), false);
  assert.equal(existsSync(join(dir, 'audio.m4a')), false);
});

/* ------------------------------ concatDurlParts / buildConcatList ------------------------------ */

test('buildConcatList: forward slashes, spaces preserved, single quotes escaped for ffmpeg demuxer', () => {
  assert.equal(
    buildConcatList(['C:\\Users\\a b\\video.part0.m4s', 'C:\\Users\\a b\\video.part1.m4s']),
    "file 'C:/Users/a b/video.part0.m4s'\nfile 'C:/Users/a b/video.part1.m4s'\n"
  );
  assert.equal(buildConcatList(["D:\\it's\\0.m4s", "D:\\it's\\1.m4s"]), "file 'D:/it'\\''s/0.m4s'\nfile 'D:/it'\\''s/1.m4s'\n");
  assert.equal(buildConcatList([]), '');
});

test('concatDurlParts: injectable ffmpeg run gets concat demuxer args and an existing list file with ordered segments; list file is cleaned', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vg-concat-'));
  try {
    const p0 = join(dir, 'part0.m4s');
    const p1 = join(dir, 'part1.m4s');
    await writeFile(p0, 'A');
    await writeFile(p1, 'B');
    const out = join(dir, 'merged.mp4');
    const runs: Array<{ ff: string; args: string[]; opts: RunOpts }> = [];
    const logs: string[] = [];
    const ac = new AbortController();
    const res = await concatDurlParts(
      [p0, p1],
      out,
      { log: (m: string) => logs.push(m), signal: ac.signal },
      {
        findFfmpeg: () => 'C:/fake/ffmpeg.exe',
        run: async (ff: string, args: string[], opts: RunOpts) => {
          runs.push({ ff, args, opts });
          const listIdx = args.indexOf('-i');
          const listPath = args[listIdx + 1]!;
          assert.ok(existsSync(listPath), 'list file exists while ffmpeg runs');
          assert.equal(await readFile(listPath, 'utf8'), buildConcatList([p0, p1]));
          await writeFile(out, 'MERGED');
          return { code: 0, stdout: '', stderr: '' };
        },
      }
    );
    assert.deepEqual(res, { ok: true });
    assert.equal(runs.length, 1);
    assert.equal(runs[0]!.ff, 'C:/fake/ffmpeg.exe');
    const args = runs[0]!.args;
    assert.equal(args[0], '-y');
    assert.deepEqual(args.slice(1, 6), ['-f', 'concat', '-safe', '0', '-i']);
    const listPath = args[6]!;
    assert.ok(listPath.startsWith(dir) && listPath.endsWith('.txt'));
    assert.deepEqual(args.slice(7), ['-c', 'copy', '-f', 'mp4', out]);
    assert.equal(runs[0]!.opts.timeoutMs, 1800000);
    assert.equal(runs[0]!.opts.signal, ac.signal);
    assert.equal(existsSync(listPath), false, 'concat list file is removed after success');
    assert.equal(existsSync(out), true);
    assert.ok(logs.some((m) => m.includes('ffmpeg 拼接 durl 2 段')));
    assert.deepEqual(
      (await readdir(dir)).filter((n) => n.startsWith('.durl-concat-')),
      []
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('concatDurlParts: non-zero ffmpeg → {ok:false, error tail}, list cleaned; too few parts → StudyError', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vg-concat-'));
  try {
    const p0 = join(dir, 'p0.m4s');
    const p1 = join(dir, 'p1.m4s');
    await writeFile(p0, 'A');
    await writeFile(p1, 'B');
    let seenList = '';
    const res = await concatDurlParts(
      [p0, p1],
      join(dir, 'out.mp4'),
      {},
      {
        findFfmpeg: () => 'ffmpeg',
        run: async (_ff: string, args: string[]) => {
          seenList = args[args.indexOf('-i') + 1]!;
          return { code: 1, stdout: '', stderr: `${'e'.repeat(900)}TAIL-ERROR` };
        },
      }
    );
    assert.equal(res.ok, false);
    assert.equal(res.error!.length, 400);
    assert.ok(res.error!.endsWith('TAIL-ERROR'));
    assert.equal(existsSync(seenList), false, 'list file is removed after failure');

    const ran = { value: false };
    const runThatShouldNotRun = async () => {
      ran.value = true;
      return { code: 0, stdout: '', stderr: '' };
    };
    for (const bad of [[], [p0]]) {
      await assert.rejects(
        concatDurlParts(
          bad,
          join(dir, 'out2.mp4'),
          {},
          {
            findFfmpeg: () => 'ffmpeg',
            run: runThatShouldNotRun,
          }
        ),
        (e) => err(e).name === 'StudyError' && err(e).code === 'DURL_CONCAT'
      );
    }
    assert.equal(ran.value, false, 'ffmpeg is not invoked for fewer than two parts');
    assert.deepEqual(
      (await readdir(dir)).filter((n) => n.startsWith('.durl-concat-')),
      []
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('concatDurlParts: pre-aborted signal never spawns ffmpeg; aborted run throws AbortError and cleans list', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vg-concat-'));
  try {
    const p0 = join(dir, 'p0.m4s');
    const p1 = join(dir, 'p1.m4s');
    await writeFile(p0, 'A');
    await writeFile(p1, 'B');
    let called = false;
    let ran = false;
    await assert.rejects(
      concatDurlParts(
        [p0, p1],
        join(dir, 'out.mp4'),
        { signal: AbortSignal.abort() },
        {
          findFfmpeg: () => {
            called = true;
            return 'ffmpeg';
          },
          run: async () => {
            ran = true;
            return { code: 0, stdout: '', stderr: '' };
          },
        }
      ),
      (e) => err(e).name === 'AbortError'
    );
    assert.equal(called, false);
    assert.equal(ran, false);
    assert.deepEqual(
      (await readdir(dir)).filter((n) => n.startsWith('.durl-concat-')),
      []
    );

    let seenList = '';
    await assert.rejects(
      concatDurlParts(
        [p0, p1],
        join(dir, 'out.mp4'),
        {},
        {
          findFfmpeg: () => 'ffmpeg',
          run: async (_ff: string, args: string[]) => {
            seenList = args[args.indexOf('-i') + 1]!;
            return { code: -1, stdout: '', stderr: '', aborted: true };
          },
        }
      ),
      (e) => err(e).name === 'AbortError'
    );
    assert.equal(existsSync(seenList), false, 'list file is removed after an aborted run');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
