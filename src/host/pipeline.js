/** Ingest pipeline: metadata -> transcript (subtitle or ASR) -> media download. Supports Bilibili and YouTube. */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import * as bili from './bili.js';
import * as yt from './youtube.js';
import * as store from './store.js';
import { abortError, throwIfAborted } from './abort.js';

export class StudyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StudyError';
    this.code = code;
  }
}

export function defaultPython() {
  if (process.env.VIDGLEAN_PYTHON && existsSync(process.env.VIDGLEAN_PYTHON)) return process.env.VIDGLEAN_PYTHON;
  const base = store.DATA_ROOT;
  const cands = [join(base, 'venv', 'Scripts', 'python.exe'), join(base, 'venv', 'bin', 'python')];
  for (const c of cands) if (existsSync(c)) return c;
  return 'python';
}

export function findFfmpeg() {
  if (process.env.VIDGLEAN_FFMPEG && existsSync(process.env.VIDGLEAN_FFMPEG)) return process.env.VIDGLEAN_FFMPEG;
  const cands = [join(homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'), join(store.DATA_ROOT, 'bin', 'ffmpeg.exe')];
  for (const c of cands) if (existsSync(c)) return c;
  return 'ffmpeg';
}

/** yt-dlp rejects a bare command name for ffmpeg_location (it checks os.path.exists). */
function ffmpegLocation() {
  const ff = findFfmpeg();
  return existsSync(ff) ? ff : '';
}

export function run(cmd, args, { onLine, timeoutMs = 1800000, cwd, signal } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '', aborted: true });
      return;
    }
    let child;
    try {
      child = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e?.message || e) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const onAbort = () => {
      // Stop the child as soon as the caller cancels; the close event resolves the promise.
      try {
        child.kill();
      } catch {}
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      const s = d.toString();
      stdout += s;
      onLine?.(s);
    });
    child.stderr.on('data', (d) => {
      const s = d.toString();
      stderr += s;
      if (stderr.length > 200000) stderr = stderr.slice(-100000);
      onLine?.(s);
    });
    child.on('error', (e) => {
      finish({ code: -1, stdout, stderr: String(e?.message || e) });
    });
    child.on('close', (code) => {
      finish({ code: code ?? -1, stdout, stderr, aborted: Boolean(signal?.aborted) });
    });
  });
}

export async function asrTranscribe(audioPath, outJson, { model = 'small', language = 'zh', log = () => {}, signal } = {}) {
  throwIfAborted(signal);
  const py = defaultPython();
  const script = join(import.meta.dirname, '..', '..', 'python', 'transcribe.py');
  const args = [script, audioPath, '--model', model, '--language', language, '--output', outJson];
  log(`本地语音转写中（faster-whisper ${model}，CPU int8）...`);
  const r = await run(py, args, { log: undefined, timeoutMs: 3600000, signal });
  if (r.aborted) throw abortError();
  if (r.code !== 0) {
    throw new StudyError('ASR_FAILED', `本地语音转写失败：${(r.stderr || r.stdout || '').split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 400)}`);
  }
  const data = JSON.parse(await fs.readFile(outJson, 'utf8'));
  return data;
}

export async function muxAudioVideo(audioPath, videoPath, outPath, { log = () => {}, signal } = {}) {
  throwIfAborted(signal);
  const ff = findFfmpeg();
  log('ffmpeg 合并音视频为 mp4...');
  const r = await run(ff, ['-y', '-i', videoPath, '-i', audioPath, '-c', 'copy', '-map', '0:v:0', '-map', '1:a:0', '-shortest', outPath], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  if (r.code !== 0) return { ok: false, error: (r.stderr || '').slice(-400) };
  return { ok: true };
}

export async function extractAudioWav(ffmpegIn, outWav, { signal } = {}) {
  throwIfAborted(signal);
  const ff = findFfmpeg();
  const r = await run(ff, ['-y', '-i', ffmpegIn, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outWav], { timeoutMs: 600000, signal });
  if (r.aborted) throw abortError();
  return r.code === 0;
}

/** Detect source platform from a link or raw ID. Returns 'bilibili' | 'youtube' | 'generic' | null.
 * - bilibili: BV/av ids, bilibili.com links, b23.tv / bili2233.cn short links
 * - youtube: YouTube URLs / 11-char ids
 * - generic: any other http(s) URL — handled by the generic yt-dlp adapter (1000+ sites)
 */
export function platformOf(input) {
  if (yt.isYouTube(input)) return 'youtube';
  if (bili.extractBvid(input)) return 'bilibili';
  const s = String(input ?? '');
  if (/(?:b23\.tv|bili2233\.cn)\//i.test(s)) return 'bilibili';
  if (/^https?:\/\//i.test(s)) return 'generic';
  return null;
}

/**
 * Prepare a video: metadata, subtitles or ASR transcript, and optionally media files.
 * Works for Bilibili (web API), YouTube (yt-dlp) and any other yt-dlp-supported site (generic adapter).
 * Existing local data is reused unless `force` is true.
 */
export async function prepare(input, opts = {}) {
  const platform = opts.platform || platformOf(input);
  if (platform === 'youtube') return prepareYtdlp(input, { ...opts, platform: 'youtube' });
  if (platform === 'generic') return prepareYtdlp(input, { ...opts, platform: 'generic' });
  if (platform === 'bilibili') return prepareBili(input, opts);
  throw new StudyError('BAD_INPUT', '不是可识别的视频链接：支持 B 站链接 / BV 号 / b23.tv 短链、YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED、archive.org 等）');
}

async function prepareBili(input, { cookie = '', page, force = false, keepMedia = true, asrModel = 'small', lang = 'zh', log = () => {}, signal } = {}) {
  throwIfAborted(signal);
  const ref = await bili.resolveInput(input, { cookie, signal });
  const view = await bili.getView(ref, { cookie, signal });
  const pg = bili.pickPage(view, page ?? ref.page ?? 1);
  const pageNo = Number(pg.page) || 1;
  const cid = pg.cid || view.cid;
  const id = `${view.bvid}-p${pageNo}`;
  await store.ensureRoot();
  const dir = store.videoDir(id);
  await fs.mkdir(dir, { recursive: true });
  const prior = await store.getVideo(id);
  const now = new Date().toISOString();
  const meta = {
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
  };
  await store.writeMeta(id, meta);

  const hasTranscript = prior?.transcript?.segments?.length && !force;
  if (!hasTranscript) {
    log('获取 B 站 AI/CC 字幕...');
    let subtitleOk = false;
    try {
      const subs = await bili.getSubtitleList(view, cid, { cookie, signal });
      if (subs.length) {
        for (const s of subs.slice(0, 3)) {
          try {
            const { segments } = await bili.fetchSubtitleSegments(s, { signal });
            if (segments.length) {
              meta.transcriptSource = `bilibili-subtitle:${s.lan}`;
              meta.transcriptChars = segments.reduce((n, x) => n + x.text.length, 0);
              await store.saveTranscript(id, { source: meta.transcriptSource, language: s.lan, duration: meta.duration, segments });
              subtitleOk = true;
              break;
            }
          } catch (e) {
            if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
            /* try next subtitle */
          }
        }
      }
    } catch (e) {
      if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
      log(`字幕接口异常：${e.message}`);
    }

    if (!subtitleOk) {
      log('没有可用字幕，准备下载音频并在本机转写...');
      // keepMedia controls only whether the video track is kept; ASR needs audio only.
      const media = await ensureMedia(view, cid, id, { cookie, keepMedia: false, log, signal });
      meta.files = { ...(meta.files || {}), audio: media.audioPath || null };
      if (!media.audioPath) throw new StudyError('NO_AUDIO', '没有字幕，也没能下载到音频');
      const wav = join(dir, 'audio.wav');
      const wavReady = await extractAudioWav(media.audioPath, wav, { signal });
      if (!wavReady) throw new StudyError('ASR_FAILED', 'ffmpeg 抽取音频失败，无法转写（可检查 FFmpeg 安装或音频文件）');
      const inputAudio = wav;
      const outJson = join(dir, '.asr.json');
      try {
        const data = await asrTranscribe(inputAudio, outJson, { model: asrModel, language: lang, log, signal });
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
    meta.status = 'transcribed';
    await store.writeMeta(id, meta);
  }

  if (keepMedia) {
    try {
      const media = await ensureMedia(view, cid, id, { cookie, keepMedia: true, log, signal });
      meta.files = { audio: media.audioPath || null, video: media.videoPath || null, mp4: media.mp4Path || null };
      await store.writeMeta(id, meta);
    } catch (e) {
      log(`媒体下载跳过：${e.message}`);
    }
  }
  return meta;
}

async function ensureMedia(view, cid, id, { cookie, keepMedia, log, signal }) {
  throwIfAborted(signal);
  const dir = store.videoDir(id);
  const out = { audioPath: null, videoPath: null, mp4Path: null };
  const audioPath = join(dir, 'audio.m4a');
  const videoPath = join(dir, 'video.m4s');
  const mp4Path = join(dir, 'video.mp4');
  const nonEmpty = async (f) => existsSync(f) && (await fs.stat(f)).size > 0;
  const audioOk = await nonEmpty(audioPath);
  const mp4Ok = await nonEmpty(mp4Path);
  // Complete cached result: audio always; video+mp4 when keepMedia is requested.
  if (audioOk && (!keepMedia || mp4Ok)) {
    out.audioPath = audioPath;
    out.videoPath = existsSync(videoPath) ? videoPath : mp4Ok ? mp4Path : null;
    out.mp4Path = mp4Ok ? mp4Path : null;
    return out;
  }
  log('获取播放流地址（DASH）...');
  const dash = await bili.getDash(view, cid, { cookie, signal });
  if (!audioOk) {
    log('下载音频轨...');
    let lastErr;
    for (const u of [dash.audio.url, ...(dash.audio.backupUrls || [])]) {
      try {
        await bili.downloadTo(u, audioPath, { signal });
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (lastErr) throw lastErr;
  }
  const videoOk = await nonEmpty(videoPath);
  if (keepMedia && dash.video && !videoOk) {
    log(`下载视频轨（${dash.video.width}x${dash.video.height} ${dash.video.codecs}）...`);
    let lastErr;
    for (const u of [dash.video.url, ...(dash.video.backupUrls || [])]) {
      try {
        await bili.downloadTo(u, videoPath, { signal });
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (lastErr) throw lastErr;
  }
  if (keepMedia && (await nonEmpty(videoPath)) && (await nonEmpty(audioPath)) && !mp4Ok) {
    const mux = await muxAudioVideo(audioPath, videoPath, mp4Path, { log, signal });
    if (!mux.ok) log('合并 mp4 失败，但分轨文件已保存');
  }
  out.audioPath = (await nonEmpty(audioPath)) ? audioPath : null;
  out.videoPath = (await nonEmpty(videoPath)) ? videoPath : null;
  out.mp4Path = (await nonEmpty(mp4Path)) ? mp4Path : null;
  return out;
}

/* ------------------------------ YouTube ------------------------------ */

function ytCaptionCandidates(meta, lang) {
  const manual = meta.subtitles || [];
  const auto = meta.automatic_captions || [];
  const wantEn = String(lang || '')
    .toLowerCase()
    .startsWith('en');
  const manualOrder = wantEn ? ['en', 'en-US', 'en-GB'] : ['zh-Hans', 'zh-Hant', 'zh', 'zh-CN', 'zh-TW', 'en'];
  const autoOrder = wantEn ? ['en', 'en-US', 'en-GB'] : ['zh-Hans', 'zh-Hant', 'zh', 'en'];
  const out = [];
  for (const l of [...manualOrder, ...manual, ...autoOrder, ...auto]) {
    if (l && !out.includes(l)) out.push(l);
  }
  // Only attempt languages that actually exist in one of the tracks.
  return out.filter((l) => manual.includes(l) || auto.includes(l));
}

async function prepareYtdlp(
  input,
  { platform = 'youtube', proxy = '', cookies = '', force = false, keepMedia = true, asrModel = 'small', lang = 'zh', log = () => {}, maxHeight = 720, signal } = {}
) {
  throwIfAborted(signal);
  const isYt = platform === 'youtube';
  let vid, url, id;
  if (isYt) {
    vid = yt.extractId(input);
    if (!vid) throw new StudyError('BAD_INPUT', '不是可识别的 YouTube 链接或视频 ID');
    url = yt.watchUrl(vid);
    id = `yt-${vid}`;
  } else {
    url = String(input ?? '').trim();
    vid = yt.extractUrlId(url);
    if (!vid) throw new StudyError('BAD_INPUT', '不是可识别的视频 URL');
    id = vid;
  }
  const siteLabel = isYt ? 'YouTube' : '第三方站点';
  await store.ensureRoot();
  const dir = store.videoDir(id);
  const prior = await store.getVideo(id);
  const now = new Date().toISOString();
  const python = defaultPython();
  // Keep a temporary metadata dir until extraction succeeds so a failed
  // (bot check / network) attempt leaves no empty library entry behind.
  const tmpDir = join(store.DATA_ROOT, '.yt-tmp-' + vid);
  await fs.mkdir(tmpDir, { recursive: true });
  const ytOpts = { python, proxy, cookies, outDir: tmpDir, signal };

  log('获取 ' + siteLabel + ' 视频信息（yt-dlp）...');
  let info;
  try {
    info = await yt.getMeta(url, ytOpts);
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
  const libOpts = { python, proxy, cookies, outDir: dir, signal };
  try {
    await fs.rm(tmpDir, { recursive: true, force: true });
  } catch {}
  let coverFile = null;
  try {
    coverFile = await yt.getThumbnail(url, libOpts);
  } catch {}
  let cover = coverFile || info.thumbnail || '';

  const uploadMs =
    info.upload_date && /^\d{8}$/.test(info.upload_date)
      ? Date.UTC(Number(info.upload_date.slice(0, 4)), Number(info.upload_date.slice(4, 6)) - 1, Number(info.upload_date.slice(6, 8))) / 1000
      : 0;

  const meta = {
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
    url,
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
  };
  await store.writeMeta(id, meta);

  const hasTranscript = prior?.transcript?.segments?.length && !force;
  if (!hasTranscript) {
    log('尝试获取 ' + siteLabel + ' 字幕...');
    let captionOk = false;
    const candidates = ytCaptionCandidates(info, lang);
    // Try a few most relevant languages; don't iterate all 160 auto languages.
    const tries = candidates.slice(0, 6);
    if (tries.length) {
      try {
        const cap = await yt.getCaptions(url, { ...libOpts, langs: tries });
        if (cap.segments.length) {
          const isAuto = !(info.subtitles || []).includes(cap.lang);
          meta.transcriptSource = (isYt ? 'youtube' : info.extractor || platform) + `-${isAuto ? 'auto' : 'sub'}:${cap.lang}`;
          meta.transcriptChars = cap.segments.reduce((n, x) => n + x.text.length, 0);
          await store.saveTranscript(id, { source: meta.transcriptSource, language: cap.lang, duration: meta.duration, segments: cap.segments });
          captionOk = true;
        }
      } catch (e) {
        if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
        log(`字幕获取失败：${e.message}`);
      }
    }

    if (!captionOk) {
      log('没有可用字幕，下载音频并在本机转写...');
      const media = await ensureYouTubeMedia(url, id, libOpts, { mode: 'audio', maxHeight, log, siteLabel, signal });
      if (!media.audioPath) throw new StudyError('NO_AUDIO', '没有字幕，也没能下载到音频');
      meta.files = { ...(meta.files || {}), audio: media.audioPath || null };
      const wav = join(dir, 'audio.wav');
      const wavReady = await extractAudioWav(media.audioPath, wav, { signal });
      if (!wavReady) throw new StudyError('ASR_FAILED', 'ffmpeg 抽取音频失败，无法转写（可检查 FFmpeg 安装或音频文件）');
      const inputAudio = wav;
      const outJson = join(dir, '.asr.json');
      try {
        // For YouTube, the default UI language (zh) is a preference for captions, not a
        // command to force Chinese transcription of non-Chinese audio. Fall back to auto
        // language detection when the video has no Chinese captions and no explicit choice.
        const hasZhCaption = (info.subtitles || []).some((l) => /^zh/i.test(l)) || (info.automatic_captions || []).some((l) => /^zh/i.test(l));
        const asrLang = lang === 'zh' && !hasZhCaption ? 'auto' : lang;
        const data = await asrTranscribe(inputAudio, outJson, { model: asrModel, language: asrLang, log, signal });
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
    meta.status = 'transcribed';
    await store.writeMeta(id, meta);
  }

  if (keepMedia) {
    try {
      const media = await ensureYouTubeMedia(url, id, libOpts, { mode: 'video', maxHeight, log, siteLabel, signal });
      meta.files = { audio: media.audioPath || null, video: media.videoPath || null, mp4: media.mp4Path || null };
      await store.writeMeta(id, meta);
    } catch (e) {
      if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e;
      log(`媒体下载跳过：${e.message}`);
    }
  }
  return meta;
}

async function ensureYouTubeMedia(url, id, ytOpts, { mode, maxHeight, log, siteLabel = 'YouTube', signal }) {
  throwIfAborted(signal);
  const dir = store.videoDir(id);
  const out = { audioPath: null, videoPath: null, mp4Path: null };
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
    log('下载 ' + siteLabel + ' 音频（yt-dlp）...');
    const p = await yt.download(url, { ...ytOpts, mode: 'audio', maxHeight, ffmpeg: ffmpegLocation() });
    if (existsSync(p)) {
      out.audioPath = p;
      out.mp4Path = mp4;
      out.videoPath = join(dir, 'video.m4s');
    }
    if (mode === 'audio') return out;
  }
  log(`下载 ${siteLabel} 视频（≤${maxHeight}p，yt-dlp）...`);
  const vp = await yt.download(url, { ...ytOpts, mode: 'video', maxHeight, ffmpeg: ffmpegLocation() });
  if (existsSync(vp)) {
    out.mp4Path = vp;
    out.videoPath = vp;
    if (!out.audioPath) out.audioPath = vp;
  }
  return out;
}
