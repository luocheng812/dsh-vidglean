/** Ingest entry point: dispatch to the platform adapter registered for the input, and re-export the media helpers. */
import { getAdapter, getAdapterById, unrecognizedInputError } from './media/adapters.js';
/**
 * Prepare a video: metadata, subtitles or ASR transcript, and optionally media files.
 * Works for Bilibili (web API), YouTube (yt-dlp) and every other yt-dlp-supported site (generic adapter).
 * Dispatch goes through the static PlatformAdapter registry (`media/adapters.ts`):
 * an explicit `opts.platform` selects the adapter by id, otherwise the first matching adapter wins.
 * The adapter receives `opts` unchanged (YouTube/generic set `platform` themselves; the
 * bilibili/generic wrappers strip the YouTube `cookies` path — see `capabilities`).
 * Existing local data is reused unless `force` is true.
 */
export async function prepare(input, opts = {}) {
  const adapter = opts && opts.platform ? getAdapterById(opts.platform) : getAdapter(input);
  if (!adapter) throw unrecognizedInputError();
  const prepared = await adapter.prepare(input, opts);
  return prepared;
}
