/** Ingest entry point: detect the platform, dispatch to the Bilibili or yt-dlp ingest, and re-export the media helpers. */
import { platformOf } from './media/platforms.js';
import { prepareBili } from './media/ingest-bili.js';
import { prepareYtdlp } from './media/ingest-ytdlp.js';
import { StudyError } from './shared/errors.js';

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
