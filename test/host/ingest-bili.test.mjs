/** Ingest coverage tests for prepareBili: subtitle happy path/fallback, ASR fallback, reuse, force, error mapping, and ensureMedia copy fallbacks. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: point VIDGLEAN_HOME at a fresh temp dir before importing host modules.
const HOME = await mkdtemp(join(tmpdir(), 'vg-ingest-bili-'));
process.env.VIDGLEAN_HOME = HOME;

const { prepareBili, ensureMedia } = await import('../../src/host/media/ingest-bili.js');
const bili = await import('../../src/host/media/bili.js');
const store = await import('../../src/host/library/store.js');

after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));

// Each test starts from an empty library so ids reused across scenarios never leak transcripts.
beforeEach(async () => {
  await rm(store.LIB_DIR, { recursive: true, force: true });
  await rm(join(store.DATA_ROOT, 'library'), { recursive: true, force: true });
});

/** @param {unknown} e @returns {any} */
const err = (e) => /** @type {any} */ (e);

/** Collected log lines plus a logger function. */
function logSink() {
  /** @type {string[]} */
  const lines = [];
  return { lines, log: (m) => lines.push(m) };
}

const BVID = 'BV1test00001';
const CID = 111;
const PAGE2_CID = 222;

/** @param {Record<string, any>} [overrides] */
function viewOf(overrides = {}) {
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
 * @param {{ view?: any, ref?: any, subs?: any[], segments?: (item: any) => any, meta?: (url: string, opts: any) => Promise<any>, getDash?: any, getDurl?: any, downloadTo?: any, asrTranscribe?: any, extractAudioWav?: any, mux?: any }} [cfg]
 */
function makeDeps(cfg = {}) {
  const view = cfg.view || viewOf();
  const calls = {
    resolveInput: [],
    getView: [],
    pickPage: [],
    getSubtitleList: [],
    fetchSubtitleSegments: [],
    getDash: 0,
    getDurl: 0,
    downloads: /** @type {any[]} */ ([]),
    asr: /** @type {any[]} */ ([]),
    extract: /** @type {any[]} */ ([]),
    mux: 0,
  };
  const api = {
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
      return bili.pickPage(v, page);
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
  const deps = {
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
  assert.deepEqual(calls.getView[0].ref, { bvid: BVID, page: 1 });
  assert.deepEqual(calls.getView[0].opts, { cookie: 'SESSDATA=abc', signal: ac.signal });
  assert.deepEqual(calls.pickPage, [1]);
  assert.equal(calls.getSubtitleList.length, 1);
  assert.equal(calls.getSubtitleList[0].cid, CID);
  assert.deepEqual(calls.getSubtitleList[0].opts, { cookie: 'SESSDATA=abc', signal: ac.signal });
  assert.equal(calls.fetchSubtitleSegments.length, 1);
  assert.deepEqual(calls.fetchSubtitleSegments[0].item, subs[0]);
  assert.deepEqual(calls.fetchSubtitleSegments[0].opts, { signal: ac.signal });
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
  assert.equal(saved.transcript.source, 'bilibili-subtitle:zh-Hans');
  assert.equal(saved.transcript.language, 'zh-Hans');
  assert.equal(saved.transcript.duration, 100);
  assert.equal(saved.transcript.segments.length, 2);
  assert.ok(saved.meta.tags.length === 0);
});

test('prepareBili: page=2 使用分 P 的 cid/标题/时长并保留分 P 链接（opts.page 优先于 ref.page）', async () => {
  const { deps, calls } = makeDeps({ ref: { bvid: BVID, page: 1 }, subs: [{ lan: 'en', lanDoc: 'English', url: 'https://sub/en.json' }] });
  const meta = await prepareBili('BV1test00001?p=2', { page: 2, keepMedia: false }, deps);
  const id = `${BVID}-p2`;
  assert.deepEqual(calls.pickPage, [2]);
  assert.equal(calls.getSubtitleList[0].cid, PAGE2_CID);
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
  assert.equal(calls.fetchSubtitleSegments[2].item.lan, 'ja');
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
  assert.equal(calls.downloads[0].dest, join(dir, 'audio.m4a'));
  assert.equal(calls.mux, 0, 'keepMedia=false 不下载视频/不合并');
  assert.equal(calls.asr.length, 1);
  assert.equal(asrLanguage, 'auto', '无中文字幕时交给 Whisper 自动检测');
  const asrOpts = calls.asr[0].opts;
  assert.equal(asrOpts.model, 'tiny');
  assert.equal(asrOpts.proxy, 'http://127.0.0.1:7890');
  assert.equal(asrOpts.signal, ac.signal);
  assert.equal(calls.asr[0].wav, join(dir, 'audio.wav'));
  assert.equal(calls.asr[0].outJson, join(dir, '.asr.json'));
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
  assert.equal(saved.transcript.source, 'local-whisper');
  assert.equal(saved.transcript.language, 'en');
  assert.equal(saved.transcript.duration, 95);
  assert.equal(saved.transcript.segments.length, 2);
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
  assert.equal(calls.asr[0].opts.language, 'zh');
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
  const durlDownloads = [];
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
  assert.deepEqual(saved.transcript.segments, [{ start: 0, end: 1, text: '旧字幕' }]);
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
  assert.equal(saved.transcript.source, 'bilibili-subtitle:zh-Hans');
  assert.deepEqual(saved.transcript.segments, [{ start: 0, end: 2, text: '新字幕' }]);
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
