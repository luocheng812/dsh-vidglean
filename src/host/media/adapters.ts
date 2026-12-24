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
import * as bili from './bili.ts';
import * as yt from './youtube.ts';
import { prepareBili } from './ingest-bili.ts';
import { prepareYtdlp } from './ingest-ytdlp.ts';
import { StudyError } from '../shared/errors.ts';

/** Capabilities declared by an adapter. */
export interface AdapterCapabilities {
  /** Whether the adapter uses any stored login credential (YouTube cookies or Bilibili SESSDATA). */
  usesCookies: boolean;
  /** Whether the YouTube cookies.txt may be handed to this adapter's ingest path. */
  acceptsYoutubeCookies: boolean;
  /** Which credential kind this adapter consumes: 'youtube' | 'bilibili' | 'none'. */
  cookieKind: string;
}

/** Options for resolving a URL / raw id to a local library video id. */
export interface ResolveIdOptions {
  /** Bilibili SESSDATA cookie (ignored by the YouTube/generic adapters). */
  cookie?: string | undefined;
  signal?: AbortSignal | undefined;
}

/** The metadata shape returned by an adapter's `prepare()` (VideoMeta has an index signature too). */
export interface PreparedMeta {
  id?: unknown;
  platform?: unknown;
  [key: string]: unknown;
}

export interface PlatformAdapter {
  /** Stable platform key stored in meta.platform and used by search filters. */
  id: string;
  /** UI label (e.g. 'B站'). */
  label: string;
  /** Pure detection predicate; no I/O. */
  matches: (input: unknown) => boolean;
  /** Map a URL / raw id to the local library video id. */
  resolveId(input: string, opts?: ResolveIdOptions): Promise<string>;
  /** Run the ingest pipeline for this platform. */
  prepare(input: string, opts?: Record<string, unknown>): Promise<PreparedMeta>;
  capabilities: Readonly<AdapterCapabilities>;
}

/** Message used by `prepare` / `resolveIdFromUrl` when no adapter recognizes the input. */
export const UNRECOGNIZED_INPUT_MESSAGE = '不是可识别的视频链接：支持 B 站链接 / BV 号 / b23.tv 短链、YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED、archive.org 等）';

export function unrecognizedInputError(): StudyError {
  return new StudyError('BAD_INPUT', UNRECOGNIZED_INPUT_MESSAGE);
}

/** Drop the `cookies` option for adapters that must never use the YouTube cookies file. */
function withoutCookies(opts: Record<string, unknown>): Record<string, unknown> {
  if (!opts || typeof opts !== 'object' || !('cookies' in opts)) return opts;
  const { cookies: _cookies, ...rest } = opts;
  return rest;
}

/** Handlers injected by tests to verify dispatch without network or child processes. */
export interface BuiltinAdapterHandlers {
  prepareBili?(input: string, opts: Record<string, unknown>): Promise<PreparedMeta>;
  prepareYtdlp?(input: string, opts: Record<string, unknown>): Promise<PreparedMeta>;
}

/** Build the three built-in adapters in detection order (youtube → bilibili → generic). */
export function createBuiltinAdapters({ prepareBili: runPrepareBili = prepareBili, prepareYtdlp: runPrepareYtdlp = prepareYtdlp }: BuiltinAdapterHandlers = {}): PlatformAdapter[] {
  const adapters: PlatformAdapter[] = [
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
      async resolveId(input, { cookie = '', signal }: ResolveIdOptions = {}) {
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
            const store = await import('../library/store.ts');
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
export const PLATFORM_ADAPTERS: PlatformAdapter[] = [...BUILTIN_ADAPTERS];

/** Find the first adapter whose `matches(input)` is true; null when nothing recognizes the input. */
export function getAdapter(input: unknown): PlatformAdapter | null {
  for (const adapter of PLATFORM_ADAPTERS) if (adapter.matches(input)) return adapter;
  return null;
}

export function getAdapterById(id: unknown): PlatformAdapter | null {
  return PLATFORM_ADAPTERS.find((adapter) => adapter.id === id) || null;
}

/** Narrow an unvalidated value to an adapter-like object before touching its fields. */
function isAdapterShape(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

/**
 * Register an additional platform adapter in the live registry. By default it is inserted right
 * before the `generic` catch-all so it can match its own URLs; pass `before: 'youtube'` to take
 * the highest priority or `before: null` to append at the end. Duplicate ids are rejected.
 */
export function registerAdapter(adapter: unknown, { before = 'generic' }: { before?: string | null | undefined } = {}): PlatformAdapter {
  if (!isAdapterShape(adapter)) throw new TypeError('platform adapter 必须是对象');
  if (typeof adapter['id'] !== 'string' || !adapter['id'].trim()) throw new TypeError('platform adapter 缺少非空 id');
  for (const fn of ['matches', 'resolveId', 'prepare']) {
    if (typeof adapter[fn] !== 'function') throw new TypeError(`platform adapter ${adapter['id']} 缺少 ${fn}() 函数`);
  }
  const registered = adapter as unknown as PlatformAdapter;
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
export function unregisterAdapter(id: unknown): boolean {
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
export function needsYoutubeCookies(input: unknown): boolean {
  const adapter = getAdapter(input);
  return Boolean(adapter && adapter.capabilities && adapter.capabilities.acceptsYoutubeCookies);
}
