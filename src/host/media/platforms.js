import * as bili from './bili.js';
import * as yt from './youtube.js';

/** Platform identity: detect the source platform and map a platform key to UI labels.
 *
 * `platformOf` lives here (next to its two source adapters); `prepare` in ../pipeline.js dispatches:
 *   bilibili  -> dedicated Bilibili web API adapter (BV/av ids, b23.tv short links)
 *   youtube   -> yt-dlp adapter, 11-char ids
 *   generic   -> generic yt-dlp adapter for any other http(s) URL (web-<host>-<hash>)
 *
 * Adding a new first-class platform: add its branch in platformOf + ../pipeline.js prepare and
 * a label here. Current scope is documented in docs/ARCHITECTURE.md §5 (three-way if, no adapter registry).
 */
export const PLATFORM_LABELS = {
  bilibili: 'B站',
  youtube: 'YouTube',
  generic: '其他站点',
};

export function labelOf(platform) {
  return PLATFORM_LABELS[platform] || (platform ? String(platform) : '其他站点');
}

/** Detect source platform from a link or raw ID. Returns 'bilibili' | 'youtube' | 'generic' | null. */
export function platformOf(input) {
  if (yt.isYouTube(input)) return 'youtube';
  if (bili.extractBvid(input)) return 'bilibili';
  const s = String(input ?? '');
  if (/(?:b23\.tv|bili2233\.cn)\//i.test(s)) return 'bilibili';
  if (/^https?:\/\//i.test(s)) return 'generic';
  return null;
}
