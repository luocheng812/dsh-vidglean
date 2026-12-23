/** Platform identity helpers backed by the static PlatformAdapter registry (`adapters.js`).
 *
 * `platformOf` / `labelOf` / `PLATFORM_LABELS` remain exported for existing callers (tools.js, tests);
 * detection and ingest dispatch now live on the adapter objects instead of a three-way if-chain.
 * Adding a first-class platform = `registerAdapter({ id, label, matches, resolveId, prepare, capabilities })`
 * from `./adapters.js`; `platformOf(input)` then returns that adapter's id automatically.
 */
import { BUILTIN_ADAPTERS, getAdapter, getAdapterById } from './adapters.ts';

/** Built-in platform keys → UI labels (derived from the adapter table so they cannot drift). */
export const PLATFORM_LABELS = Object.freeze(Object.fromEntries(BUILTIN_ADAPTERS.map((adapter: any) => [adapter.id, adapter.label])));

/** @param {string} platform @returns {string} */
export function labelOf(platform: any) {
  if (!platform) return '其他站点';
  const key = String(platform);
  if (Object.hasOwn(PLATFORM_LABELS, key)) return PLATFORM_LABELS[key];
  const adapter = getAdapterById(key);
  return adapter ? adapter.label : key;
}

/** Detect source platform from a link or raw ID. Returns the adapter id ('bilibili' | 'youtube' | 'generic' | a registered id) or null. */
export function platformOf(input: any) {
  const adapter = getAdapter(input);
  return adapter ? adapter.id : null;
}
