/** Platform identity helpers backed by the static PlatformAdapter registry (`adapters.js`).
 *
 * `platformOf` / `labelOf` / `PLATFORM_LABELS` remain exported for existing callers (tools.js, tests);
 * detection and ingest dispatch now live on the adapter objects instead of a three-way if-chain.
 * Adding a first-class platform = `registerAdapter({ id, label, matches, resolveId, prepare, capabilities })`
 * from `./adapters.js`; `platformOf(input)` then returns that adapter's id automatically.
 */
import { BUILTIN_ADAPTERS, getAdapter, getAdapterById } from './adapters.ts';

/** Built-in platform keys → UI labels (derived from the adapter table so they cannot drift). */
export const PLATFORM_LABELS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(BUILTIN_ADAPTERS.map((adapter) => [adapter.id, adapter.label])) as Record<string, string>
);

export function labelOf(platform: unknown): string {
  if (!platform) return '其他站点';
  const key = String(platform);
  if (Object.hasOwn(PLATFORM_LABELS, key)) {
    const label = PLATFORM_LABELS[key];
    if (label) return label;
  }
  const adapter = getAdapterById(key);
  return adapter ? adapter.label : key;
}

/** Detect source platform from a link or raw ID. Returns the adapter id ('bilibili' | 'youtube' | 'generic' | a registered id) or null. */
export function platformOf(input: unknown): string | null {
  const adapter = getAdapter(input);
  return adapter ? adapter.id : null;
}
