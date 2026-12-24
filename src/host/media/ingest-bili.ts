/** Bilibili ingest: metadata -> subtitle or local ASR -> optional media download. */
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as bili from './bili.ts';
import type { BiliCallOpts, BiliPageInfo, BiliRef, BiliSubtitle, BiliView } from './bili.ts';
import * as store from '../library/store.ts';
import { abortError, throwIfAborted } from '../shared/abort.ts';
import { StudyError, errorLike } from '../shared/errors.ts';
import { asrTranscribe, extractAudioWav, muxAudioVideo } from './transcode.ts';
import type { AsrOptions, AsrResult } from './transcode.ts';
import { findFfmpeg, run } from './exec.ts';
import type { RunResult } from './exec.ts';
import type { TranscriptSegment, VideoMeta } from '../shared/types.ts';

/** A caption record only needs a language code for ASR language selection. */
export interface CaptionLangLike {
  lan?: string | undefined;
}

/**
 * 选择 ASR 语言：默认的 zh 只是字幕偏好，不是对音轨语言的断言。
 * 只有当视频确实有中文（^zh，含 B 站 AI 中文字幕的 ai-zh）字幕时才强制 zh；没有中文字幕时交给 Whisper 自动检测（auto）。其它语言原样返回。
 */
export function pickAsrLang(lang: string, subs: ReadonlyArray<string | CaptionLangLike> = []): string {
  const want = String(lang || 'zh');
  if (want !== 'zh') return want;
  const list = Array.isArray(subs) ? subs : [];
  const hasZh = list.some((s) => /^(zh|ai-zh)/i.test(String(typeof s === 'string' ? s : s.lan || '')));
  return hasZh ? 'zh' : 'auto';
}

/* ---------- injectable API surface ---------- */

export interface BiliDashTrackLike {
  url: string;
  backupUrls?: string[] | undefined;
  width?: number | undefined;
  height?: number | undefined;
  codecs?: string | undefined;
}

export interface BiliDashLike {
  audio: BiliDashTrackLike;
  video?: BiliDashTrackLike | null | undefined;
  duration?: number | string | undefined;
}

export interface BiliDurlPartLike {
  url?: string | undefined;
  backupUrls?: string[] | undefined;
  size?: number | undefined;
  length?: number | undefined;
}

export interface BiliDurlLike {
  url?: string | undefined;
  backupUrls?: string[] | undefined;
  size?: number | undefined;
  length?: number | undefined;
  parts?: BiliDurlPartLike[] | undefined;
}

/** The subset of the Bilibili API needed to download media. */
export interface BiliMediaApi {
  getDash(view: BiliView, cid: number, opts: BiliCallOpts): Promise<BiliDashLike>;
  getDurl(view: BiliView, cid: number, opts: BiliCallOpts): Promise<BiliDurlLike>;
  downloadTo(url: string, dest: string, opts: BiliCallOpts): Promise<unknown>;
  partPath(dest: string): string;
}

/** The full API surface used by prepareBili (real ./bili.ts or a test stub). */
export interface BiliPrepareApi extends BiliMediaApi {
  resolveInput(input: string, opts: BiliCallOpts): Promise<BiliRef>;
  getView(ref: BiliRef, opts: BiliCallOpts): Promise<BiliView>;
  pickPage(view: BiliView, page?: number): BiliPageInfo;
  getSubtitleList(view: BiliView, cid: number, opts: BiliCallOpts): Promise<BiliSubtitle[]>;
  fetchSubtitleSegments(item: BiliSubtitle, opts: BiliCallOpts): Promise<{ segments: TranscriptSegment[] }>;
}

export interface PrepareBiliOptions {
  cookie?: string | undefined;
  page?: number | undefined;
  force?: boolean | undefined;
  keepMedia?: boolean | undefined;
  asrModel?: string | undefined;
  lang?: string | undefined;
  log?: ((m: string) => void) | undefined;
  signal?: AbortSignal | undefined;
  proxy?: string | undefined;
  [key: string]: unknown;
}

export interface MuxCallOptions {
  log?: ((m: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface MuxCallResult {
  ok: boolean;
  error?: string | undefined;
}

export type MuxFn = (audioPath: string, videoPath: string, outPath: string, opts: MuxCallOptions) => Promise<MuxCallResult>;

export interface ConcatDurlOptions {
  log?: ((m: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface ConcatDurlResult {
  ok: boolean;
  error?: string | undefined;
}

export type ConcatDurlFn = (partPaths: string[], outPath: string, opts: ConcatDurlOptions) => Promise<ConcatDurlResult>;

export interface PrepareBiliDeps {
  api?: BiliPrepareApi | undefined;
  asrTranscribe?(wav: string, outJson: string, opts: AsrOptions): Promise<AsrResult>;
  extractAudioWav?(audioPath: string, wavPath: string, opts: { signal?: AbortSignal | undefined }): Promise<boolean>;
  mux?(audioPath: string, videoPath: string, outPath: string, opts: MuxCallOptions): Promise<MuxCallResult>;
  concatDurlParts?: ConcatDurlFn | undefined;
}

export interface EnsureMediaOptions {
  cookie?: string | undefined;
  keepMedia: boolean;
  log?: ((m: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface EnsureMediaDeps {
  api?: BiliMediaApi | undefined;
  mux?: MuxFn | undefined;
  concatDurlParts?: ConcatDurlFn | undefined;
}

export interface MediaPaths {
  audioPath: string | null;
  videoPath: string | null;
  mp4Path: string | null;
}

/** Prepare a Bilibili video: metadata, subtitle or local ASR transcript, and optional media files. */
export async function prepareBili(
  input: string,
  { cookie = '', page, force = false, keepMedia = true, asrModel = 'small', lang = 'zh', log = () => {}, signal, proxy = '' }: PrepareBiliOptions = {},
  deps: PrepareBiliDeps = {}
): Promise<VideoMeta> {
  throwIfAborted(signal);
  const api = deps.api || bili;
  const asrFn = deps.asrTranscribe || asrTranscribe;
  const extractWavFn = deps.extractAudioWav || extractAudioWav;
  const mediaDeps = { api, mux: deps.mux, concatDurlParts: deps.concatDurlParts };
  const ref = await api.resolveInput(input, { cookie, signal });
  const view = await api.getView(ref, { cookie, signal });
  const pg = api.pickPage(view, page ?? ref.page ?? 1);
  const pageNo = Number(pg.page) || 1;
  const cid = pg.cid || view.cid || 0;
  const id = `${view.bvid}-p${pageNo}`;
  await store.ensureRoot();
  const dir = store.videoDir(id);
  await fs.mkdir(dir, { recursive: true });
  const prior = await store.getVideo(id);
  const now = new Date().toISOString();
  // Merge the fresh description fields into whatever is on disk NOW: review/tags/collections
  // and AI artifacts written while metadata was being fetched must not be reverted.
  const meta = await store.mergeIngestMeta(id, {
    id,
    platform: 'bilibili',
    bvid: view.bvid,
    aid: view.aid,
    cid,
    page: pageNo,
    pages: (view.pages || []).length || 1,
    title: pageNo > 1 && pg.part ? `${view.title} · P${pageNo} ${pg.part}` : view.title,
    author: view.owner?.name || '',
    authorMid: view.owner?.mid || 0,
    duration: Number(pg.duration || view.duration) || 0,
    cover: view.pic || '',
    desc: (view.desc || '').slice(0, 4000),
    stats: view.stat || null,
    pubdate: view.pubdate || 0,
    url: bili.PLAYER_URL(view, pageNo),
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
    tags: prior?.meta?.tags || [],
    collections: prior?.meta?.collections || [],
    favorite: Boolean(prior?.meta?.favorite),
    studiedAt: prior?.meta?.studiedAt || null,
  });

  const hasTranscript = prior?.transcript?.segments?.length && !force;
  if (!hasTranscript) {
    log('获取 B 站 AI/CC 字幕...');
    let subtitleOk = false;
    let subs: BiliSubtitle[] = [];
    try {
      subs = await api.getSubtitleList(view, cid, { cookie, signal });
      if (subs.length) {
        for (const s of subs.slice(0, 3)) {
          try {
            const { segments } = await api.fetchSubtitleSegments(s, { signal });
            if (segments.length) {
              meta.transcriptSource = `bilibili-subtitle:${s.lan}`;
              meta.transcriptChars = segments.reduce((n, x) => n + x.text.length, 0);
              await store.saveTranscript(id, { source: meta.transcriptSource, language: s.lan, duration: meta.duration, segments });
              subtitleOk = true;
              break;
            }
          } catch (e) {
            const err = errorLike(e ?? {});
            if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
            /* try next subtitle */
          }
        }
      }
    } catch (e) {
      const err = errorLike(e ?? {});
      if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw e;
      log(`字幕接口异常：${err.message}`);
    }

    if (!subtitleOk) {
      log('没有可用字幕，准备下载音频并在本机转写...');
      // keepMedia controls only whether the video track is kept; ASR needs audio only.
      const media = await ensureMedia(view, cid, id, { cookie, keepMedia: false, log, signal }, mediaDeps);
      meta.files = { ...(meta.files || {}), audio: media.audioPath || null };
      if (!media.audioPath) throw new StudyError('NO_AUDIO', '没有字幕，也没能下载到音频');
      const wav = join(dir, 'audio.wav');
      const wavReady = await extractWavFn(media.audioPath, wav, { signal });
      if (!wavReady) throw new StudyError('ASR_FAILED', 'ffmpeg 抽取音频失败，无法转写（可检查 FFmpeg 安装或音频文件）');
      const inputAudio = wav;
      const outJson = join(dir, '.asr.json');
      try {
        // 与 yt-dlp 路径一致：zh 是字幕偏好，没有中文字幕时让 Whisper 自动检测语言。
        const asrLang = pickAsrLang(lang, subs);
        if (asrLang === 'auto' && lang === 'zh') log('没有中文字幕，语音转写使用自动语言检测...');
        const data = await asrFn(inputAudio, outJson, { model: asrModel, language: asrLang, log, signal, proxy });
        if (!Array.isArray(data.segments) || !data.segments.length) {
          throw new StudyError('ASR_EMPTY', '本机语音转写没有返回任何文字（音频可能无语音、格式异常或过长）。可换更小模型后重试。');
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
    // Patch only the fields this step owns; concurrent review/tags/AI writes stay intact.
    await store.updateMeta(id, (m) => {
      m.status = 'transcribed';
      m.transcriptSource = meta.transcriptSource;
      m.transcriptChars = meta.transcriptChars;
      m.files = { ...(m.files || {}), ...(meta.files || {}) };
    });
  }

  if (keepMedia) {
    try {
      const media = await ensureMedia(view, cid, id, { cookie, keepMedia: true, log, signal }, mediaDeps);
      meta.files = { audio: media.audioPath || null, video: media.videoPath || null, mp4: media.mp4Path || null };
      await store.patchMeta(id, { files: meta.files });
    } catch (e) {
      // Cancellation is not a "skip": propagate it so the job is recorded as cancelled
      // instead of done (the yt-dlp ingest path already rethrows abort errors here).
      if (isAbortLike(e, signal)) throw e;
      log(`媒体下载跳过：${errorLike(e ?? {}).message}`);
    }
  }
  return (await store.getVideo(id))?.meta || meta;
}

function isAbortLike(e: unknown, signal?: AbortSignal): boolean {
  const err = errorLike(e ?? {});
  return err.name === 'AbortError' || err.code === 'ABORTED' || Boolean(signal?.aborted);
}

/** 依次尝试主地址与备用地址；只有非 abort 错误才换下一个地址。 */
async function downloadFirst(
  url: string,
  backupUrls: readonly string[] | undefined,
  dest: string,
  { signal }: { signal?: AbortSignal | undefined },
  api: BiliMediaApi = bili
): Promise<void> {
  let lastErr: unknown;
  const urls = [url, ...(backupUrls || [])].filter(Boolean);
  for (let i = 0; i < urls.length; i++) {
    const target = urls[i];
    if (!target) continue;
    try {
      await api.downloadTo(target, dest, { signal });
      return;
    } catch (e) {
      if (isAbortLike(e, signal)) throw e;
      lastErr = e;
      // 换备用地址时丢弃上一个源的 .part（不同 URL 的分片不能拼接）。
      if (i + 1 < urls.length) await fs.rm(api.partPath(dest), { force: true }).catch(() => {});
    }
  }
  throw lastErr;
}

/** durl 结果里的有序分段；兼容只带 url/backupUrls 的旧形状（以及测试桩）。 */
function durlPartsOf(durl: BiliDurlLike | null | undefined): BiliDurlPartLike[] {
  if (durl && Array.isArray(durl.parts) && durl.parts.length) return durl.parts;
  if (durl && typeof durl.url === 'string' && durl.url) {
    return [{ url: durl.url, backupUrls: durl.backupUrls || [], size: durl.size || 0, length: durl.length || 0 }];
  }
  const backups = durl && Array.isArray(durl.backupUrls) ? durl.backupUrls.filter(Boolean) : [];
  const firstBackup = backups[0];
  if (firstBackup) return [{ url: firstBackup, backupUrls: backups.slice(1), size: durl?.size || 0, length: durl?.length || 0 }];
  return [];
}

/**
 * 生成 ffmpeg concat demuxer 列表文件的内容：每行 file '<路径>'。
 * 路径统一成正斜杠（Windows 盘符 + 空格 + 中文均可），单引号按 demuxer 语法转义成 '\''。
 */
export function buildConcatList(partPaths: readonly string[]): string {
  const quote = (p: string) => `'${String(p).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
  return [...partPaths.map((p) => `file ${quote(p)}`), ''].join('\n');
}

export interface ConcatRunOptions {
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface ConcatDurlDeps {
  findFfmpeg?: (() => string) | undefined;
  run?(cmd: string, args: string[], opts: ConcatRunOptions): Promise<RunResult>;
}

/**
 * 用 ffmpeg concat demuxer 把已下载的 durl 分段无损拼成一个 MP4（-c copy，不改码）。
 * 列表文件写在 outPath 同目录，结束后（成功/失败/中止）都会删除。
 */
export async function concatDurlParts(
  partPaths: readonly string[],
  outPath: string,
  { log = () => {}, signal }: ConcatDurlOptions = {},
  deps: ConcatDurlDeps = {}
): Promise<ConcatDurlResult> {
  throwIfAborted(signal);
  if (!Array.isArray(partPaths) || partPaths.length < 2) throw new StudyError('DURL_CONCAT', 'durl 分段不足（至少需要 2 段才能拼接）');
  const listPath = join(dirname(outPath), `.durl-concat-${randomUUID()}.txt`);
  try {
    await fs.writeFile(listPath, buildConcatList(partPaths), 'utf8');
    log(`ffmpeg 拼接 durl ${partPaths.length} 段...`);
    const ff = (deps.findFfmpeg || findFfmpeg)();
    const r = await (deps.run || run)(ff, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-f', 'mp4', outPath], { timeoutMs: 1800000, signal });
    if (r.aborted || signal?.aborted) throw abortError();
    if (r.code !== 0) return { ok: false, error: String(r.stderr || '').slice(-400) };
    return { ok: true };
  } finally {
    await fs.rm(listPath, { force: true }).catch(() => {});
  }
}

interface DownloadDurlDeps {
  api: BiliMediaApi;
  concat: ConcatDurlFn;
}

/**
 * 把 durl 回退的完整媒体下载到 dest。单段直接下载；多段则逐段下载到 videoDir/.durl-parts/，
 * 用 concatDurlParts 无损拼到临时输出，成功后再原子 rename 到 dest。
 * 任一段下载失败、中止或拼接失败都会清理临时目录/半成品，且不会留下不完整的 dest。
 */
async function downloadDurl(
  durl: BiliDurlLike,
  dest: string,
  { signal, log = () => {} }: { signal?: AbortSignal | undefined; log?: ((m: string) => void) | undefined },
  { api, concat }: DownloadDurlDeps
): Promise<void> {
  const parts = durlPartsOf(durl);
  if (!parts.length) throw new StudyError('NO_DURL', '这个视频没有可用的单文件播放流（durl）');
  const missing = parts.findIndex((p) => !p?.url);
  if (missing >= 0) throw new StudyError('NO_DURL', `durl 分段不完整（第 ${missing + 1}/${parts.length} 段没有可用地址）`);
  const first = parts[0];
  if (!first || !first.url) throw new StudyError('NO_DURL', '这个视频没有可用的单文件播放流（durl）');
  if (parts.length === 1) {
    await downloadFirst(first.url, first.backupUrls, dest, { signal }, api);
    return;
  }
  const dir = dirname(dest);
  const partsDir = join(dir, '.durl-parts');
  // 临时输出也放在 .durl-parts 里：无论成功、失败还是中止，finally 一次清掉整个临时目录。
  const tmpOut = join(partsDir, 'merged.mp4');
  await fs.rm(partsDir, { recursive: true, force: true });
  await fs.mkdir(partsDir, { recursive: true });
  try {
    const partPaths: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      throwIfAborted(signal);
      const part = parts[i];
      if (!part || !part.url) throw new StudyError('NO_DURL', `durl 分段不完整（第 ${i + 1}/${parts.length} 段没有可用地址）`);
      const segPath = join(partsDir, `part${i}.m4s`);
      log(`下载 durl 第 ${i + 1}/${parts.length} 段...`);
      await downloadFirst(part.url, part.backupUrls, segPath, { signal }, api);
      partPaths.push(segPath);
    }
    throwIfAborted(signal);
    const merged = await concat(partPaths, tmpOut, { log, signal });
    if (signal?.aborted) throw abortError();
    if (!merged?.ok) {
      throw new StudyError('DURL_CONCAT', `durl 多段拼接失败（${parts.length} 段，可检查 FFmpeg 安装）：${String(merged?.error || '未知错误').slice(-300)}`);
    }
    const st = await fs.stat(tmpOut).catch(() => null);
    if (!st || st.size <= 0) throw new StudyError('DURL_CONCAT', `durl 多段拼接失败：ffmpeg 没有生成有效输出（${parts.length} 段）`);
    await store.renameWithRetry(tmpOut, dest);
  } finally {
    await fs.rm(partsDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * 确保缓存里有所需媒体（音频；keepMedia 时还要 video.mp4）。
 * 正常路径：DASH 音频/视频轨 → ffmpeg 合并 mp4。
 * 回退路径：getDash 失败（PLAYURL/NO_AUDIO/网络等）或音频轨下载失败时，改用 playurl fnval=1 的 durl 单文件
 * （音视频合一，ffmpeg 按内容识别）：下载到 audio.m4a；keepMedia 时硬链接/复制为 video.mp4，不再走 mux。
 * durl.length>1 时逐段下载到 .durl-parts/，用 ffmpeg concat demuxer 无损拼接后整体落盘。
 */
export async function ensureMedia(
  view: BiliView,
  cid: number,
  id: string,
  { cookie, keepMedia, log = () => {}, signal }: EnsureMediaOptions,
  deps: EnsureMediaDeps = {}
): Promise<MediaPaths> {
  throwIfAborted(signal);
  const api = deps.api || bili;
  const muxFn = deps.mux || muxAudioVideo;
  const concatFn = deps.concatDurlParts || concatDurlParts;
  const dir = store.videoDir(id);
  const out: MediaPaths = { audioPath: null, videoPath: null, mp4Path: null };
  const audioPath = join(dir, 'audio.m4a');
  const videoPath = join(dir, 'video.m4s');
  const mp4Path = join(dir, 'video.mp4');
  const nonEmpty = async (f: string): Promise<boolean> => existsSync(f) && (await fs.stat(f)).size > 0;
  const audioOk = await nonEmpty(audioPath);
  const mp4Ok = await nonEmpty(mp4Path);
  // 标记：audio.m4a 其实是 durl 回退下载的「音视频合一」单文件（不是 DASH 纯音频轨）。
  const singleMarker = join(dir, '.durl-single');
  const singleFile = existsSync(singleMarker);
  // Complete cached result: audio always; video+mp4 when keepMedia is requested.
  if (audioOk && (!keepMedia || mp4Ok)) {
    out.audioPath = audioPath;
    out.videoPath = existsSync(videoPath) ? videoPath : mp4Ok ? mp4Path : null;
    out.mp4Path = mp4Ok ? mp4Path : null;
    return out;
  }
  // 之前 ASR 阶段用 durl 回退存下的单文件：keepMedia 阶段直接复用为 video.mp4，不重下。
  if (audioOk && keepMedia && !mp4Ok && singleFile) {
    try {
      await fs.link(audioPath, mp4Path);
    } catch {
      await fs.copyFile(audioPath, mp4Path);
    }
    out.audioPath = audioPath;
    out.videoPath = mp4Path;
    out.mp4Path = mp4Path;
    return out;
  }

  log('获取播放流地址（DASH）...');
  let dash: BiliDashLike | null = null;
  let dashErr: unknown = null;
  try {
    dash = await api.getDash(view, cid, { cookie, signal });
  } catch (e) {
    if (isAbortLike(e, signal)) throw e;
    dashErr = e;
    log(`DASH 播放流不可用（${errorLike(e ?? {}).message}），尝试 durl 单文件回退...`);
  }

  if (dash) {
    try {
      if (!audioOk) {
        log('下载音频轨...');
        await downloadFirst(dash.audio.url, dash.audio.backupUrls, audioPath, { signal }, api);
      }
      const videoOk = await nonEmpty(videoPath);
      if (keepMedia && dash.video && !videoOk) {
        log(`下载视频轨（${dash.video.width}x${dash.video.height} ${dash.video.codecs}）...`);
        await downloadFirst(dash.video.url, dash.video.backupUrls, videoPath, { signal }, api);
      }
      if (keepMedia && (await nonEmpty(videoPath)) && (await nonEmpty(audioPath)) && !mp4Ok) {
        const mux = await muxFn(audioPath, videoPath, mp4Path, { log, signal });
        if (!mux.ok) log('合并 mp4 失败，但分轨文件已保存');
      }
      if (singleFile) await fs.rm(singleMarker, { force: true }).catch(() => {});
      out.audioPath = (await nonEmpty(audioPath)) ? audioPath : null;
      out.videoPath = (await nonEmpty(videoPath)) ? videoPath : null;
      out.mp4Path = (await nonEmpty(mp4Path)) ? mp4Path : null;
      return out;
    } catch (e) {
      if (isAbortLike(e, signal)) throw e;
      // 音频轨已经落盘（之前就有或本次已下完）时，视频轨失败不回退 durl，避免重下/覆盖已得音频。
      if (audioOk || (await nonEmpty(audioPath))) throw e;
      log(`DASH 下载失败（${errorLike(e ?? {}).message}），尝试 durl 单文件回退...`);
    }
  }

  // ---- durl 单文件回退（fnval=1，含音视频）----
  let durl: BiliDurlLike;
  try {
    log('获取播放流地址（durl 单文件）...');
    durl = await api.getDurl(view, cid, { cookie, signal });
  } catch (e) {
    if (isAbortLike(e, signal)) throw e;
    // 回退也失败时优先抛原始 DASH 错误（更贴近根因）。
    throw dashErr || e;
  }
  const durlPartCount = durlPartsOf(durl).length;
  const durlMultiLog = `下载 durl 多段（共 ${durlPartCount} 段，逐段下载后用 ffmpeg 拼接）`;
  if (!audioOk) {
    log(durlPartCount > 1 ? `${durlMultiLog}...` : '下载 durl 单文件（音视频合一，ffmpeg 按内容识别）...');
    // 之前 DASH 尝试留下的 .part 属于不同源的字节，不能拿来续传 durl。
    await fs.rm(api.partPath(audioPath), { force: true }).catch(() => {});
    await downloadDurl(durl, audioPath, { signal, log }, { api, concat: concatFn });
    await fs.writeFile(singleMarker, '1').catch(() => {});
    if (keepMedia && !mp4Ok) {
      try {
        await fs.link(audioPath, mp4Path);
      } catch {
        await fs.copyFile(audioPath, mp4Path);
      }
    }
  } else if (keepMedia && !mp4Ok) {
    // 已有 DASH 纯音频（如 ASR 阶段留下）：另下 durl 单文件作为 video.mp4，保留原 audio.m4a 不动。
    log(durlPartCount > 1 ? `${durlMultiLog}用于保留视频...` : '下载 durl 单文件用于保留视频...');
    await fs.rm(api.partPath(mp4Path), { force: true }).catch(() => {});
    await downloadDurl(durl, mp4Path, { signal, log }, { api, concat: concatFn });
  }
  out.audioPath = (await nonEmpty(audioPath)) ? audioPath : null;
  out.videoPath = (await nonEmpty(mp4Path)) ? mp4Path : null;
  out.mp4Path = (await nonEmpty(mp4Path)) ? mp4Path : null;
  return out;
}
