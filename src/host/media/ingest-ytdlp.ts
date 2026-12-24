/** YouTube and generic yt-dlp ingest: metadata -> json3 captions or local ASR -> optional media download. */
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as yt from './youtube.ts';
import type { CaptionResult, DownloadOptions, YtInfo, YtSourceOptions } from './youtube.ts';
import * as store from '../library/store.ts';
import type { VideoMeta } from '../shared/types.ts';
import { throwIfAborted } from '../shared/abort.ts';
import { StudyError, errorLike } from '../shared/errors.ts';
import { asrTranscribe, extractAudioWav } from './transcode.ts';
import type { AsrOptions, AsrResult } from './transcode.ts';
import { ffmpegLocation } from './exec.ts';

/* ------------------------------ YouTube ------------------------------ */

/** The metadata subset used to rank caption language candidates. */
export interface CaptionInfo {
  subtitles?: string[] | undefined;
  automatic_captions?: string[] | undefined;
}

function ytCaptionCandidates(meta: CaptionInfo, lang: string): string[] {
  const manual = meta.subtitles || [];
  const auto = meta.automatic_captions || [];
  const wantEn = String(lang || '')
    .toLowerCase()
    .startsWith('en');
  const manualOrder = wantEn ? ['en', 'en-US', 'en-GB'] : ['zh-Hans', 'zh-Hant', 'zh', 'zh-CN', 'zh-TW', 'en'];
  const autoOrder = wantEn ? ['en', 'en-US', 'en-GB'] : ['zh-Hans', 'zh-Hant', 'zh', 'en'];
  const out: string[] = [];
  for (const l of [...manualOrder, ...manual, ...autoOrder, ...auto]) {
    if (l && !out.includes(l)) out.push(l);
  }
  // Only attempt languages that actually exist in one of the tracks.
  return out.filter((l) => manual.includes(l) || auto.includes(l));
}

/** Options accepted by prepareYtdlp (an index signature routes unknown pipeline options through). */
export interface PrepareYtdlpOptions {
  platform?: string | undefined;
  proxy?: string | undefined;
  cookies?: string | undefined;
  browser?: string | undefined;
  force?: boolean | undefined;
  keepMedia?: boolean | undefined;
  asrModel?: string | undefined;
  lang?: string | undefined;
  log?: ((m: string) => void) | undefined;
  maxHeight?: number | undefined;
  signal?: AbortSignal | undefined;
  [key: string]: unknown;
}

/** Injectable yt-dlp/ASR dependencies (all optional; production defaults come from ./youtube.ts). */
export interface PrepareYtdlpDeps {
  extractId?(input: string): string | null;
  extractUrlId?(input: string): string | null;
  watchUrl?(id: string): string;
  normalizeGenericUrl?(input: string): string | null;
  getMeta?(url: string, opts: YtSourceOptions): Promise<YtInfo>;
  getThumbnail?(url: string, opts: YtSourceOptions): Promise<string | null>;
  getCaptions?(url: string, opts: YtSourceOptions): Promise<CaptionResult>;
  download?(url: string, opts: DownloadOptions): Promise<string>;
  asrTranscribe?(wav: string, outJson: string, opts: AsrOptions): Promise<AsrResult>;
  extractAudioWav?(audioPath: string, wavPath: string, opts: { signal?: AbortSignal | undefined }): Promise<boolean>;
  ffmpegLocation?(): string;
}

interface ResolvedYtDeps {
  extractId(input: string): string | null;
  extractUrlId(input: string): string | null;
  watchUrl(id: string): string;
  normalizeGenericUrl(input: string): string | null;
  getMeta(url: string, opts: YtSourceOptions): Promise<YtInfo>;
  getThumbnail(url: string, opts: YtSourceOptions): Promise<string | null>;
  getCaptions(url: string, opts: YtSourceOptions): Promise<CaptionResult>;
  download(url: string, opts: DownloadOptions): Promise<string>;
}

/**
 * Prepare a YouTube or generic yt-dlp video: metadata, subtitles or local ASR transcript, and optionally media files.
 * @param input
 * @param opts
 * @param deps 测试可注入的依赖（缺省使用真实模块实现）
 */
export async function prepareYtdlp(
  input: string,
  {
    platform = 'youtube',
    proxy = '',
    cookies = '',
    browser = '',
    force = false,
    keepMedia = true,
    asrModel = 'small',
    lang = 'zh',
    log = () => {},
    maxHeight = 720,
    signal,
  }: PrepareYtdlpOptions = {},
  deps: PrepareYtdlpDeps = {}
): Promise<VideoMeta> {
  throwIfAborted(signal);
  const ytDeps: ResolvedYtDeps = {
    extractId: deps.extractId || yt.extractId,
    extractUrlId: deps.extractUrlId || yt.extractUrlId,
    watchUrl: deps.watchUrl || yt.watchUrl,
    normalizeGenericUrl: deps.normalizeGenericUrl || yt.normalizeGenericUrl,
    getMeta: deps.getMeta || yt.getMeta,
    getThumbnail: deps.getThumbnail || yt.getThumbnail,
    getCaptions: deps.getCaptions || yt.getCaptions,
    download: deps.download || yt.download,
  };
  const asrFn = deps.asrTranscribe || asrTranscribe;
  const extractWavFn = deps.extractAudioWav || extractAudioWav;
  const ffmpegLocationFn = deps.ffmpegLocation || ffmpegLocation;
  const isYt = platform === 'youtube';
  // Browser cookie extraction only applies to YouTube; generic yt-dlp sites must never inherit it.
  const browserArg = isYt ? browser : '';
  let vid: string | null;
  let url: string;
  let id: string;
  if (isYt) {
    vid = ytDeps.extractId(input);
    if (!vid) throw new StudyError('BAD_INPUT', '不是可识别的 YouTube 链接或视频 ID');
    url = ytDeps.watchUrl(vid);
    id = `yt-${vid}`;
  } else {
    url = String(input ?? '').trim();
    vid = ytDeps.extractUrlId(url);
    if (!vid) throw new StudyError('BAD_INPUT', '不是可识别的视频 URL');
    id = vid;
  }
  const siteLabel = isYt ? 'YouTube' : '第三方站点';
  await store.ensureRoot();
  const dir = store.videoDir(id);
  const prior = await store.getVideo(id);
  const now = new Date().toISOString();
  // Keep a temporary metadata dir until extraction succeeds so a failed
  // (bot check / network) attempt leaves no empty library entry behind.
  const tmpDir = join(store.DATA_ROOT, `.yt-tmp-${vid}`);
  await fs.mkdir(tmpDir, { recursive: true });
  const ytOpts: YtSourceOptions = { proxy, cookies, browser: browserArg, outDir: tmpDir, signal };

  log(`获取 ${siteLabel} 视频信息（yt-dlp）...`);
  let info: YtInfo;
  try {
    info = await ytDeps.getMeta(url, ytOpts);
    if (info.is_live) throw new StudyError(isYt ? 'YOUTUBE_LIVE' : 'SITE_LIVE', '这是正在直播的视频，暂不支持直播录制；请等直播结束后用录播链接。');
  } catch (e) {
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {}
    throw e;
  }
  throwIfAborted(signal);
  await fs.mkdir(dir, { recursive: true });
  // media/cover/captions all go to the real library dir from here on
  const libOpts: YtSourceOptions = { proxy, cookies, browser: browserArg, outDir: dir, signal };
  try {
    await fs.rm(tmpDir, { recursive: true, force: true });
  } catch {}
  let coverFile: string | null = null;
  try {
    coverFile = await ytDeps.getThumbnail(url, libOpts);
  } catch {}
  const cover = coverFile || info.thumbnail || '';

  const uploadMs =
    info.upload_date && /^\d{8}$/.test(info.upload_date)
      ? Date.UTC(Number(info.upload_date.slice(0, 4)), Number(info.upload_date.slice(4, 6)) - 1, Number(info.upload_date.slice(6, 8))) / 1000
      : 0;

  // Merge description fields onto the latest on-disk meta, preserving user state
  // (review/tags/collections) and AI artifacts written while metadata was fetched.
  const meta = await store.mergeIngestMeta(id, {
    id,
    platform,
    bvid: null,
    aid: null,
    cid: null,
    page: 1,
    pages: 1,
    vid,
    extractor: info.extractor || (isYt ? 'youtube' : ''),
    title: info.title || vid,
    author: info.channel || info.uploader || '',
    authorMid: info.uploader_id || '',
    duration: Number(info.duration) || 0,
    cover,
    desc: info.description || '',
    stats: { view: info.view_count ?? null, like: info.like_count ?? null },
    pubdate: uploadMs,
    // generic URLs are stored without tracking query params (0.3.0 id normalization); keep legacy
    // meta.url when ingest landed on a legacy-aliased directory so old links stay stable.
    url: isYt ? url : prior?.meta?.url && prior.meta.id === id ? prior.meta.url : ytDeps.normalizeGenericUrl(url) || url,
    status: prior?.meta?.status || 'new',
    transcriptSource: prior?.meta?.transcriptSource || null,
    transcriptChars: prior?.meta?.transcriptChars || 0,
    summary: prior?.meta?.summary || null,
    notes: prior?.meta?.notes || null,
    cardCount: prior?.meta?.cardCount || 0,
    createdAt: prior?.meta?.createdAt || now,
    updatedAt: now,
    error: null,
    files: prior?.meta?.files || {},
    subtitleLangs: info.subtitles || [],
    autoCaptionLangs: (info.automatic_captions || []).length,
    tags: prior?.meta?.tags || [],
    collections: prior?.meta?.collections || [],
    favorite: Boolean(prior?.meta?.favorite),
    studiedAt: prior?.meta?.studiedAt || null,
  });

  const hasTranscript = prior?.transcript?.segments?.length && !force;
  if (hasTranscript) {
    // A cached transcript skips getCaptions(), so remove any cap.* subtitles left by an older
    // fetch or an interrupted run. Bookkeeping only: a cleanup failure must never break ingest.
    try {
      await yt.cleanupCaptionFiles(dir);
    } catch {}
  }
  if (!hasTranscript) {
    log(`尝试获取 ${siteLabel} 字幕...`);
    let captionOk = false;
    const candidates = ytCaptionCandidates(info, lang);
    // Try a few most relevant languages; don't iterate all 160 auto languages.
    const tries = candidates.slice(0, 6);
    if (tries.length) {
      try {
        const cap = await ytDeps.getCaptions(url, { ...libOpts, langs: tries });
        if (cap.segments.length) {
          const isAuto = !(info.subtitles || []).includes(cap.lang);
          meta.transcriptSource = `${isYt ? 'youtube' : info.extractor || platform}-${isAuto ? 'auto' : 'sub'}:${cap.lang}`;
          meta.transcriptChars = cap.segments.reduce((n, x) => n + x.text.length, 0);
          await store.saveTranscript(id, { source: meta.transcriptSource, language: cap.lang, duration: meta.duration, segments: cap.segments });
          captionOk = true;
        }
      } catch (e) {
        const err = errorLike(e);
        if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
        log(`字幕获取失败：${err.message}`);
      }
    }

    if (!captionOk) {
      log('没有可用字幕，下载音频并在本机转写...');
      const media = await ensureYouTubeMedia(
        url,
        id,
        libOpts,
        { mode: 'audio', maxHeight, log, siteLabel, signal },
        { download: ytDeps.download, ffmpegLocation: ffmpegLocationFn }
      );
      const audioPath = media.audioPath;
      if (!audioPath) throw new StudyError('NO_AUDIO', '没有字幕，也没能下载到音频');
      meta.files = { ...(meta.files || {}), audio: media.audioPath || null };
      const wav = join(dir, 'audio.wav');
      const wavReady = await extractWavFn(audioPath, wav, { signal });
      if (!wavReady) throw new StudyError('ASR_FAILED', 'ffmpeg 抽取音频失败，无法转写（可检查 FFmpeg 安装或音频文件）');
      const inputAudio = wav;
      const outJson = join(dir, '.asr.json');
      try {
        // For YouTube, the default UI language (zh) is a preference for captions, not a
        // command to force Chinese transcription of non-Chinese audio. Fall back to auto
        // language detection when the video has no Chinese captions and no explicit choice.
        const hasZhCaption = (info.subtitles || []).some((l) => /^zh/i.test(l)) || (info.automatic_captions || []).some((l) => /^zh/i.test(l));
        const asrLang = lang === 'zh' && !hasZhCaption ? 'auto' : lang;
        const data = await asrFn(inputAudio, outJson, { model: asrModel, language: asrLang, log, signal, proxy });
        if (!data.segments || !data.segments.length) {
          throw new StudyError('ASR_EMPTY', '本机语音转写没有返回任何文字（音频可能无语音、格式异常或过长）。已保留下载媒体，可换更小模型/手动导入字幕后重试。');
        }
        meta.transcriptSource = 'local-whisper';
        meta.transcriptChars = data.segments.reduce((n, x) => n + x.text.length, 0);
        await store.saveTranscript(id, { source: 'local-whisper', language: data.language || lang, duration: data.duration || meta.duration, segments: data.segments });
      } finally {
        try {
          await fs.rm(outJson, { force: true });
        } catch {}
        if (wavReady) {
          try {
            await fs.rm(wav, { force: true });
          } catch {}
        }
      }
    }
    await store.updateMeta(id, (m) => {
      m.status = 'transcribed';
      m.transcriptSource = meta.transcriptSource;
      m.transcriptChars = meta.transcriptChars;
      m.files = { ...(m.files || {}), ...(meta.files || {}) };
    });
  }

  if (keepMedia) {
    try {
      const media = await ensureYouTubeMedia(
        url,
        id,
        libOpts,
        { mode: 'video', maxHeight, log, siteLabel, signal },
        { download: ytDeps.download, ffmpegLocation: ffmpegLocationFn }
      );
      meta.files = { audio: media.audioPath || null, video: media.videoPath || null, mp4: media.mp4Path || null };
      await store.patchMeta(id, { files: meta.files });
    } catch (e) {
      const err = errorLike(e);
      if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
      log(`媒体下载跳过：${err.message}`);
    }
  }
  return (await store.getVideo(id))?.meta || meta;
}

export interface YouTubeMediaOptions {
  mode?: string | undefined;
  maxHeight?: number | undefined;
  log?: ((m: string) => void) | undefined;
  siteLabel?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface YouTubeMediaDeps {
  download?: (url: string, opts: DownloadOptions) => Promise<string>;
  ffmpegLocation?: () => string;
}

export interface YouTubeMediaPaths {
  audioPath: string | null;
  videoPath: string | null;
  mp4Path: string | null;
}

async function ensureYouTubeMedia(
  url: string,
  id: string,
  ytOpts: YtSourceOptions,
  { mode, maxHeight, log = () => {}, siteLabel = 'YouTube', signal }: YouTubeMediaOptions,
  deps: YouTubeMediaDeps = {}
): Promise<YouTubeMediaPaths> {
  throwIfAborted(signal);
  const dir = store.videoDir(id);
  const out: YouTubeMediaPaths = { audioPath: null, videoPath: null, mp4Path: null };
  const downloadFn = deps.download || yt.download;
  const ffmpegLoc = () => (deps.ffmpegLocation || ffmpegLocation)();
  for (const name of ['audio.m4a', 'audio.webm', 'audio.mp3', 'audio.opus']) {
    const p = join(dir, name);
    if (existsSync(p)) {
      out.audioPath = p;
      break;
    }
  }
  if (!out.audioPath) {
    // generic sites may return e.g. audio.mp4 / audio.ogg / audio.mkv (video+audio in one file)
    try {
      const f = (await fs.readdir(dir)).find((n) => /^audio\.(mp4|mkv|ogg|flac|aac|wav|mov)$/i.test(n));
      if (f) out.audioPath = join(dir, f);
    } catch {}
  }
  const mp4 = join(dir, 'video.mp4');
  if (existsSync(mp4)) {
    out.mp4Path = mp4;
    out.videoPath = mp4;
    if (!out.audioPath) out.audioPath = mp4;
    return out;
  }

  if (!out.audioPath) {
    log(`下载 ${siteLabel} 音频（yt-dlp）...`);
    const p = await downloadFn(url, { ...ytOpts, mode: 'audio', maxHeight, ffmpeg: ffmpegLoc() });
    if (existsSync(p)) {
      out.audioPath = p;
      out.mp4Path = mp4;
      out.videoPath = join(dir, 'video.m4s');
    }
    if (mode === 'audio') return out;
  }
  log(`下载 ${siteLabel} 视频（≤${maxHeight}p，yt-dlp）...`);
  const vp = await downloadFn(url, { ...ytOpts, mode: 'video', maxHeight, ffmpeg: ffmpegLoc() });
  if (existsSync(vp)) {
    out.mp4Path = vp;
    out.videoPath = vp;
    if (!out.audioPath) out.audioPath = vp;
  }
  return out;
}
