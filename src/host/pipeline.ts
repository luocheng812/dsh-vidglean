/** Ingest entry point: dispatch to the platform adapter registered for the input, and re-export the media helpers. */
import { getAdapter, getAdapterById, unrecognizedInputError } from './media/adapters.ts';
import type { PreparedMeta } from './media/adapters.ts';
import type { VideoMeta } from './shared/types.ts';

/** Options accepted by prepare() (adapters read the fields they need; extra keys pass through). */
export interface PrepareOptions {
  platform?: string | undefined;
  cookie?: string | undefined;
  page?: number | undefined;
  force?: boolean | undefined;
  keepMedia?: boolean | undefined;
  asrModel?: string | undefined;
  lang?: string | undefined;
  log?: ((m: string) => void) | undefined;
  proxy?: string | undefined;
  cookies?: string | undefined;
  browser?: string | undefined;
  maxHeight?: number | undefined;
  signal?: AbortSignal | undefined;
  [key: string]: unknown;
}

/**
 * Prepare a video: metadata, subtitles or ASR transcript, and optionally media files.
 * Works for Bilibili (web API), YouTube (yt-dlp) and every other yt-dlp-supported site (generic adapter).
 * Dispatch goes through the static PlatformAdapter registry (`media/adapters.ts`):
 * an explicit `opts.platform` selects the adapter by id, otherwise the first matching adapter wins.
 * The adapter receives `opts` unchanged (YouTube/generic set `platform` themselves; the
 * bilibili/generic wrappers strip the YouTube `cookies` path — see `capabilities`).
 * Existing local data is reused unless `force` is true.
 */
export async function prepare(input: string, opts: PrepareOptions = {}): Promise<VideoMeta> {
  const adapter = opts && opts.platform ? getAdapterById(opts.platform) : getAdapter(input);
  if (!adapter) throw unrecognizedInputError();
  const prepared: PreparedMeta = await adapter.prepare(input, opts);
  return prepared as VideoMeta;
}
