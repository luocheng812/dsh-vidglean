/** Static PlatformAdapter registry: platform detection, id resolution and ingest dispatch in one table.
 *
 * Evaluation order (first `matches` wins): youtube → bilibili → generic (catch-all for any other http(s) URL).
 * Adding a platform: build `{ id, label, matches, resolveId, prepare, capabilities }` and call
 * `registerAdapter(adapter)` — it is inserted before the `generic` catch-all unless `before` says otherwise.
 * Importing this module performs no I/O (no network, no filesystem, no child process).
 *
 * Cookie policy is declared per adapter in `capabilities`:
 *   - youtube:  `usesCookies: true,  acceptsYoutubeCookies: true`
 *   - bilibili: `usesCookies: true,  acceptsYoutubeCookies: false` (uses its own SESSDATA `cookie` option)
 *   - generic:  `usesCookies: false, acceptsYoutubeCookies: false` (must never receive YouTube cookies)
 * `needsYoutubeCookies(input)` lets callers (ops.opIngest) decide whether to materialise the YouTube
 * cookies file at all. In addition, the bilibili/generic `prepare` wrappers strip a `cookies` option
 * defensively, so a stray YouTube cookies path is never forwarded to yt-dlp for generic sites.
 */
import * as bili from './bili.js';
import * as yt from './youtube.js';
import { prepareBili } from './ingest-bili.js';
import { prepareYtdlp } from './ingest-ytdlp.js';
import { StudyError } from '../shared/errors.js';
/** Message used by `prepare` / `resolveIdFromUrl` when no adapter recognizes the input. */
export const UNRECOGNIZED_INPUT_MESSAGE = '不是可识别的视频链接：支持 B 站链接 / BV 号 / b23.tv 短链、YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED、archive.org 等）';
export function unrecognizedInputError() {
  return new StudyError('BAD_INPUT', UNRECOGNIZED_INPUT_MESSAGE);
}
/** Drop the `cookies` option for adapters that must never use the YouTube cookies file. */
function withoutCookies(opts) {
  if (!opts || typeof opts !== 'object' || !('cookies' in opts)) return opts;
  const { cookies: _cookies, ...rest } = opts;
  return rest;
}
/** Build the three built-in adapters in detection order (youtube → bilibili → generic). */
export function createBuiltinAdapters({ prepareBili: runPrepareBili = prepareBili, prepareYtdlp: runPrepareYtdlp = prepareYtdlp } = {}) {
  const adapters = [
    {
      id: 'youtube',
      label: 'YouTube',
      matches: (input) => Boolean(yt.extractId(input)),
      async resolveId(input) {
        const vid = yt.extractId(input);
        if (!vid) throw new StudyError('BAD_INPUT', '不是可识别的 YouTube 链接或视频 ID');
        return `yt-${vid}`;
      },
      prepare: (input, opts = {}) => runPrepareYtdlp(input, { ...opts, platform: 'youtube' }),
      capabilities: Object.freeze({ usesCookies: true, acceptsYoutubeCookies: true, cookieKind: 'youtube' }),
    },
    {
      id: 'bilibili',
      label: 'B站',
      matches: (input) => Boolean(bili.extractBvid(input)) || /(?:b23\.tv|bili2233\.cn)\//i.test(String(input ?? '')),
      async resolveId(input, { cookie = '', signal } = {}) {
        const ref = await bili.resolveInput(input, { cookie, signal });
        const view = await bili.getView(ref, { cookie, signal });
        const pageNo = Number(ref.page) || 1;
        return `${view.bvid}-p${pageNo}`;
      },
      prepare: (input, opts = {}) => runPrepareBili(input, withoutCookies(opts)),
      capabilities: Object.freeze({ usesCookies: true, acceptsYoutubeCookies: false, cookieKind: 'bilibili' }),
    },
    {
      id: 'generic',
      label: '其他站点',
      matches: (input) => /^https?:\/\//i.test(String(input ?? '')),
      async resolveId(input) {
        const ids = yt.extractUrlId(input) ? yt.genericIdCandidates(input) : [];
        if (!ids.length) throw new StudyError('BAD_INPUT', '不是可识别的视频 URL');
        // Lazy alias lookup: an entry created before 0.3.0 may still live under the legacy
        // id that included tracking query params (utm_* etc.). Prefer an existing dir.
        if (ids.length > 1) {
          try {
            const store = await import('../library/store.js');
            for (const id of ids) if (await store.getVideo(id)) return id;
          } catch {}
        }
        const first = ids[0];
        if (!first) throw new StudyError('BAD_INPUT', '不是可识别的视频 URL');
        return first;
      },
      prepare: (input, opts = {}) => runPrepareYtdlp(input, { ...(opts['allowSiteCookies'] === true ? opts : withoutCookies(opts)), platform: 'generic' }),
      capabilities: Object.freeze({ usesCookies: false, acceptsYoutubeCookies: false, cookieKind: 'none' }),
    },
  ];
  return adapters.map((adapter) => Object.freeze(adapter));
}
/** Immutable built-ins in detection order (youtube → bilibili → generic); used to derive PLATFORM_LABELS. */
export const BUILTIN_ADAPTERS = Object.freeze(createBuiltinAdapters());
/**
 * Live, ordered adapter list used by getAdapter()/getAdapterById(). `registerAdapter()` mutates it
 * (inserts before `generic` by default) and `unregisterAdapter()` restores it.
 */
export const PLATFORM_ADAPTERS = [...BUILTIN_ADAPTERS];
/** Find the first adapter whose `matches(input)` is true; null when nothing recognizes the input. */
export function getAdapter(input) {
  for (const adapter of PLATFORM_ADAPTERS) if (adapter.matches(input)) return adapter;
  return null;
}
export function getAdapterById(id) {
  return PLATFORM_ADAPTERS.find((adapter) => adapter.id === id) || null;
}
/** Narrow an unvalidated value to an adapter-like object before touching its fields. */
function isAdapterShape(value) {
  return Boolean(value) && typeof value === 'object';
}
/**
 * Register an additional platform adapter in the live registry. By default it is inserted right
 * before the `generic` catch-all so it can match its own URLs; pass `before: 'youtube'` to take
 * the highest priority or `before: null` to append at the end. Duplicate ids are rejected.
 */
export function registerAdapter(adapter, { before = 'generic' } = {}) {
  if (!isAdapterShape(adapter)) throw new TypeError('platform adapter 必须是对象');
  if (typeof adapter['id'] !== 'string' || !adapter['id'].trim()) throw new TypeError('platform adapter 缺少非空 id');
  for (const fn of ['matches', 'resolveId', 'prepare']) {
    if (typeof adapter[fn] !== 'function') throw new TypeError(`platform adapter ${adapter['id']} 缺少 ${fn}() 函数`);
  }
  const registered = adapter;
  if (getAdapterById(registered.id)) throw new Error(`platform adapter 已存在：${registered.id}`);
  const idx = before ? PLATFORM_ADAPTERS.findIndex((a) => a.id === before) : -1;
  if (idx >= 0) PLATFORM_ADAPTERS.splice(idx, 0, registered);
  else PLATFORM_ADAPTERS.push(registered);
  return registered;
}
/**
 * Remove a dynamically registered adapter by id (mainly for tests / optional platform packs).
 * Built-in adapters cannot be removed (returns false); returns true when removed.
 */
export function unregisterAdapter(id) {
  if (BUILTIN_ADAPTERS.some((adapter) => adapter.id === id)) return false;
  const idx = PLATFORM_ADAPTERS.findIndex((adapter) => adapter.id === id);
  if (idx < 0) return false;
  PLATFORM_ADAPTERS.splice(idx, 1);
  return true;
}
/**
 * Whether `input` resolves to an adapter that accepts the stored YouTube cookies file. True today
 * only for YouTube links/ids; false for Bilibili, generic sites and unrecognized input. Callers can
 * then skip materialising `youtube-cookies` to a temp file at all.
 */
export function needsYoutubeCookies(input) {
  const adapter = getAdapter(input);
  return Boolean(adapter && adapter.capabilities && adapter.capabilities.acceptsYoutubeCookies);
}
