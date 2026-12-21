/** Bilibili ingest: metadata -> subtitle or local ASR -> optional media download. */
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as bili from './bili.js';
import * as store from '../library/store.js';
import { throwIfAborted } from '../shared/abort.js';
import { StudyError } from '../shared/errors.js';
import { asrTranscribe, extractAudioWav, muxAudioVideo } from './transcode.js';

/**
 * @param {string} input
 * @param {{ cookie?: string, page?: number, force?: boolean, keepMedia?: boolean, asrModel?: string, lang?: string, log?: (m: string) => void, signal?: AbortSignal, proxy?: string }} [opts]
 */
export async function prepareBili(input, { cookie = '', page, force = false, keepMedia = true, asrModel = 'small', lang = 'zh', log = () => {}, signal, proxy = '' } = {}) {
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
        const data = await asrTranscribe(inputAudio, outJson, { model: asrModel, language: lang, log, signal, proxy });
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
