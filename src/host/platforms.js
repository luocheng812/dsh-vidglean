/** Platform presentation helpers: one place that maps a platform key to UI labels.
 *
 * Source detection and execution live in host/pipeline.js (platformOf / prepare):
 *   bilibili  -> dedicated Bilibili web API adapter (BV/av ids, b23.tv short links)
 *   youtube   -> yt-dlp adapter, 11-char ids
 *   generic   -> generic yt-dlp adapter for any other http(s) URL (web-<host>-<hash>)
 *
 * Adding a new first-class platform: add its branch in pipeline.platformOf/prepare and
 * a label/class here. See docs/release/05-platforms.md for the target adapter registry.
 */
export const PLATFORM_LABELS = {
  bilibili: 'B站',
  youtube: 'YouTube',
  generic: '其他站点',
};

export function labelOf(platform) {
  return PLATFORM_LABELS[platform] || (platform ? String(platform) : '其他站点');
}
