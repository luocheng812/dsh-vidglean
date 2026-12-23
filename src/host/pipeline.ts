/** Ingest entry point: dispatch to the platform adapter registered for the input, and re-export the media helpers. */
import { getAdapter, getAdapterById, unrecognizedInputError } from './media/adapters.ts';

/**
 * Prepare a video: metadata, subtitles or ASR transcript, and optionally media files.
 * Works for Bilibili (web API), YouTube (yt-dlp) and any other yt-dlp-supported site (generic adapter).
 * Dispatch goes through the static PlatformAdapter registry (`media/adapters.js`):
 * an explicit `opts.platform` selects the adapter by id, otherwise the first matching adapter wins.
 * The adapter receives `opts` unchanged (YouTube/generic set `platform` themselves; the
 * bilibili/generic wrappers strip the YouTube `cookies` path — see `capabilities`).
 * Existing local data is reused unless `force` is true.
 *
 * @param {string} input
 * @param {{ platform?: string } & Record<string, any>} [opts]
 * @returns {Promise<any>}
 */
export async function prepare(input: any, opts: any = {}) {
  const adapter = opts && opts.platform ? getAdapterById(opts.platform) : getAdapter(input);
  if (!adapter) throw unrecognizedInputError();
  return adapter.prepare(input, opts);
}
