import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUILTIN_ADAPTERS,
  PLATFORM_ADAPTERS,
  UNRECOGNIZED_INPUT_MESSAGE,
  createBuiltinAdapters,
  getAdapter,
  getAdapterById,
  needsYoutubeCookies,
  registerAdapter,
  unregisterAdapter,
} from '../../src/host/media/adapters.ts';
import { PLATFORM_LABELS, labelOf, platformOf } from '../../src/host/media/platforms.ts';
import { resolveIdFromUrl } from '../../src/host/media/ids.ts';
import { prepare } from '../../src/host/pipeline.ts';
import { StudyError } from '../../src/host/shared/errors.ts';
import { extractUrlId } from '../../src/host/media/youtube.ts';

interface TestAdapter {
  id: string;
  label: string;
  matches: (input: unknown) => boolean;
  resolveId: (input: string) => Promise<string>;
  prepare: (input: string, opts: Record<string, unknown>) => Promise<Record<string, unknown>>;
  capabilities: Readonly<{ usesCookies: boolean; acceptsYoutubeCookies: boolean; cookieKind: string }>;
}

const YT_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const BILI_URL = 'https://www.bilibili.com/video/BV1JHJD6fEU8';
const GENERIC_URL = 'https://vimeo.com/76979871';

/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
async function withoutFetch<T>(fn: () => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  let called = 0;
  globalThis.fetch = async () => {
    called++;
    throw new Error('unexpected network call');
  };
  try {
    const value = await fn();
    assert.equal(called, 0, 'resolveId must not touch the network for youtube/generic');
    return value;
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('registry exposes exactly three built-in adapters in priority order', () => {
  assert.deepEqual(
    BUILTIN_ADAPTERS.map((a) => a.id),
    ['youtube', 'bilibili', 'generic']
  );
  assert.deepEqual(
    PLATFORM_ADAPTERS.map((a) => a.id),
    ['youtube', 'bilibili', 'generic']
  );
  assert.equal(BUILTIN_ADAPTERS.length, 3);
  for (const adapter of BUILTIN_ADAPTERS) {
    assert.equal(typeof adapter.label, 'string');
    assert.equal(typeof adapter.matches, 'function');
    assert.equal(typeof adapter.resolveId, 'function');
    assert.equal(typeof adapter.prepare, 'function');
    assert.ok(Object.isFrozen(adapter));
    assert.ok(Object.isFrozen(adapter.capabilities));
  }
  assert.ok(Object.isFrozen(BUILTIN_ADAPTERS), 'builtin list must not be mutable from outside');
});

test('getAdapter / getAdapterById agree with platformOf and keep YouTube before Bilibili', () => {
  assert.equal(getAdapter(YT_URL)!.id, 'youtube');
  assert.equal(getAdapter(BILI_URL)!.id, 'bilibili');
  assert.equal(getAdapter('BV1JHJD6fEU8')!.id, 'bilibili');
  assert.equal(getAdapter('https://b23.tv/abc123')!.id, 'bilibili');
  assert.equal(getAdapter(GENERIC_URL)!.id, 'generic');
  // A Bilibili URL that carries a decoy ?v= must still be classified as Bilibili (not YouTube).
  const decoy = 'https://www.bilibili.com/video/BV1JHJD6fEU8?v=abcdefghijk';
  assert.equal(getAdapter(decoy)!.id, 'bilibili');
  assert.equal(platformOf(decoy), 'bilibili');
  for (const garbage of ['not a url', '', null, undefined, 42, {}]) {
    assert.equal(getAdapter(garbage), null);
    assert.equal(platformOf(garbage), null);
  }
  // Priority: an input that looks like both a YouTube link and contains a BV id is YouTube.
  const both = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&x=BV1JHJD6fEU8';
  assert.equal(getAdapter(both)!.id, 'youtube', 'youtube is evaluated before bilibili');
  assert.equal(platformOf(both), 'youtube');
  // ...while a Bilibili host with a YouTube-looking ?v= stays Bilibili (see the decoy assertion above).
  assert.equal(getAdapterById('youtube')!.id, 'youtube');
  assert.equal(getAdapterById('bilibili')!.id, 'bilibili');
  assert.equal(getAdapterById('generic')!.id, 'generic');
  assert.equal(getAdapterById('nope'), null);
  assert.equal(getAdapterById(undefined), null);
});

test('PLATFORM_LABELS / labelOf stay exported and derive from the adapter labels', () => {
  assert.deepEqual(PLATFORM_LABELS, { bilibili: 'B站', youtube: 'YouTube', generic: '其他站点' });
  assert.equal(labelOf('bilibili'), 'B站');
  assert.equal(labelOf('youtube'), 'YouTube');
  assert.equal(labelOf('generic'), '其他站点');
  assert.equal(labelOf(''), '其他站点');
  assert.equal(labelOf(undefined), '其他站点');
  assert.equal(labelOf('unknown-site'), 'unknown-site');
});

test('resolveIdFromUrl: YouTube and generic ids resolve without any network call', async () => {
  await withoutFetch(async () => {
    assert.equal(await resolveIdFromUrl(YT_URL), 'yt-dQw4w9WgXcQ');
    assert.equal(await resolveIdFromUrl('https://youtu.be/dQw4w9WgXcQ'), 'yt-dQw4w9WgXcQ');
    assert.equal(await resolveIdFromUrl('dQw4w9WgXcQ'), 'yt-dQw4w9WgXcQ');
    const generic = await resolveIdFromUrl(GENERIC_URL);
    assert.equal(generic, extractUrlId(GENERIC_URL));
    assert.match(generic ?? '', /^web-/);
    // Deterministic per URL, namespaced per site.
    assert.equal(await resolveIdFromUrl(GENERIC_URL), generic);
    assert.notEqual(await resolveIdFromUrl('https://vimeo.com/76979872'), generic);
    // A spoofed YouTube ?v= is treated as generic, not YouTube.
    const spoof = await resolveIdFromUrl('https://example.com/watch?v=dQw4w9WgXcQ');
    assert.equal(spoof, extractUrlId('https://example.com/watch?v=dQw4w9WgXcQ'));
  });
});

interface FetchCall {
  url: string;
  headers: Record<string, string>;
}

test('resolveIdFromUrl: Bilibili resolves async via API and keeps the <BV>-p<page> id contract', async () => {
  const realFetch = globalThis.fetch;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return {
      ok: true,
      status: 200,
      async json() {
        return { code: 0, data: { bvid: 'BV1JHJD6fEU8' } };
      },
    };
  }) as unknown as typeof fetch;
  try {
    assert.equal(await resolveIdFromUrl(BILI_URL, { cookie: 'SESSDATA=abc' }), 'BV1JHJD6fEU8-p1');
    assert.match(calls[0]!.url, /x\/web-interface\/view\?bvid=BV1JHJD6fEU8/);
    assert.match(calls[0]!.headers['cookie'] || '', /SESSDATA=abc/);
    assert.equal(await resolveIdFromUrl(`${BILI_URL}?p=3`, { cookie: 'SESSDATA=abc' }), 'BV1JHJD6fEU8-p3');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('unknown input: BAD_INPUT with the original user-facing message; empty url keeps its message', async () => {
  await assert.rejects(
    () => resolveIdFromUrl('not a url'),
    (e) => e instanceof StudyError && e.code === 'BAD_INPUT' && e.message === UNRECOGNIZED_INPUT_MESSAGE
  );
  await assert.rejects(
    () => prepare('not a url'),
    (e) => e instanceof StudyError && e.code === 'BAD_INPUT' && e.message === UNRECOGNIZED_INPUT_MESSAGE
  );
  // An explicit but unknown platform falls through to the same BAD_INPUT as before.
  await assert.rejects(
    () => prepare(YT_URL, { platform: 'nope' }),
    (e) => e instanceof StudyError && e.code === 'BAD_INPUT' && e.message === UNRECOGNIZED_INPUT_MESSAGE
  );
  assert.equal(UNRECOGNIZED_INPUT_MESSAGE, '不是可识别的视频链接：支持 B 站链接 / BV 号 / b23.tv 短链、YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED、archive.org 等）');
  await assert.rejects(() => resolveIdFromUrl(''), /缺少 id 或 url/);
  await assert.rejects(() => resolveIdFromUrl(undefined), /缺少 id 或 url/);
});

test('capability flags: only YouTube accepts YouTube cookies; generic/bilibili must never use them', () => {
  const caps = Object.fromEntries(BUILTIN_ADAPTERS.map((a) => [a.id, a.capabilities]));
  assert.deepEqual({ ...caps['youtube'] }, { usesCookies: true, acceptsYoutubeCookies: true, cookieKind: 'youtube' });
  assert.deepEqual({ ...caps['bilibili'] }, { usesCookies: true, acceptsYoutubeCookies: false, cookieKind: 'bilibili' });
  assert.deepEqual({ ...caps['generic'] }, { usesCookies: false, acceptsYoutubeCookies: false, cookieKind: 'none' });
  assert.equal(needsYoutubeCookies(YT_URL), true);
  assert.equal(needsYoutubeCookies('dQw4w9WgXcQ'), true);
  assert.equal(needsYoutubeCookies(GENERIC_URL), false);
  assert.equal(needsYoutubeCookies('https://www.ted.com/talks/x'), false);
  assert.equal(needsYoutubeCookies(BILI_URL), false);
  assert.equal(needsYoutubeCookies('BV1JHJD6fEU8'), false);
  assert.equal(needsYoutubeCookies('not a url'), false);
  assert.equal(needsYoutubeCookies(''), false);
});

type PrepareCall = [string, string, Record<string, unknown>];

test('prepare dispatch (injected handlers): forwards platform, strips YouTube cookies for generic/bilibili', async () => {
  const calls: PrepareCall[] = [];
  const adapters = createBuiltinAdapters({
    prepareBili: async (input: string, opts: Record<string, unknown>) => {
      calls.push(['bilibili', input, opts]);
      return { id: 'BV1JHJD6fEU8-p1', platform: 'bilibili' };
    },
    prepareYtdlp: async (input: string, opts: Record<string, unknown>) => {
      calls.push([String(opts['platform']), input, opts]);
      return { id: opts['platform'] === 'youtube' ? 'yt-dQw4w9WgXcQ' : 'web-vimeo-abc', platform: opts['platform'] };
    },
  });
  const [youtube, bilibili, generic] = adapters;
  const common = { proxy: 'http://127.0.0.1:7890', cookies: 'C:/tmp/.yt-cookies-123.txt', cookie: 'SESSDATA=bili-secret', maxHeight: 720 };

  const ytMeta = await youtube!.prepare(YT_URL, common);
  assert.equal(ytMeta.platform, 'youtube');
  assert.equal(calls[0]![0], 'youtube');
  assert.equal(calls[0]![2]['platform'], 'youtube');
  assert.equal(calls[0]![2]['cookies'], common.cookies, 'YouTube keeps its cookies file');
  assert.equal(calls[0]![2]['proxy'], common.proxy);
  assert.equal(calls[0]![2]['maxHeight'], 720);

  const genMeta = await generic!.prepare(GENERIC_URL, common);
  assert.equal(genMeta.platform, 'generic');
  assert.equal(calls[1]![0], 'generic');
  assert.equal(calls[1]![2]['platform'], 'generic');
  assert.equal('cookies' in calls[1]![2], false, 'generic must not receive the YouTube cookies path');
  assert.equal(calls[1]![2]['cookie'], common.cookie, 'Bilibili SESSDATA is untouched / unused by yt-dlp');
  assert.equal(calls[1]![2]['proxy'], common.proxy);

  const biliMeta = await bilibili!.prepare(BILI_URL, common);
  assert.equal(biliMeta.platform, 'bilibili');
  assert.equal(calls[2]![0], 'bilibili');
  assert.equal('cookies' in calls[2]![2], false, 'Bilibili never receives the YouTube cookies path');
  assert.equal(calls[2]![2]['cookie'], common.cookie, 'Bilibili SESSDATA stays on the cookie option');
  assert.equal(calls[2]![2]['proxy'], common.proxy);
});

test('pipeline.prepare dispatches through the registry (explicit platform or detection)', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('unexpected network call in dispatch test');
  };
  const calls: Array<{ input: string; opts: Record<string, unknown> }> = [];
  const demo: TestAdapter = {
    id: 'demo',
    label: 'Demo 站',
    matches: (input) => String(input ?? '').startsWith('demo://'),
    async resolveId(input) {
      return `demo-${String(input).replace('demo://', '')}`;
    },
    async prepare(input, opts) {
      calls.push({ input, opts });
      return { id: `demo-${input.replace('demo://', '')}`, platform: 'demo', passed: opts };
    },
    capabilities: Object.freeze({ usesCookies: false, acceptsYoutubeCookies: false, cookieKind: 'none' }),
  };
  try {
    // Before registration the custom scheme is unrecognized.
    assert.equal(platformOf('demo://clip/1'), null);
    registerAdapter(demo);
    // Inserted before the generic catch-all: the new adapter wins for its own URLs.
    assert.deepEqual(
      PLATFORM_ADAPTERS.map((a) => a.id),
      ['youtube', 'bilibili', 'demo', 'generic']
    );
    assert.equal(getAdapter('demo://clip/1')!.id, 'demo');
    assert.equal(platformOf('demo://clip/1'), 'demo');
    assert.equal(labelOf('demo'), 'Demo 站', 'labelOf knows dynamically registered adapters');
    assert.equal(needsYoutubeCookies('demo://clip/1'), false);
    // Other URLs keep their previous owners.
    assert.equal(getAdapter(YT_URL)!.id, 'youtube');
    assert.equal(getAdapter(BILI_URL)!.id, 'bilibili');
    assert.equal(getAdapter(GENERIC_URL)!.id, 'generic');
    // Both id resolution and ingest dispatch flow through the same registered adapter.
    assert.equal(await resolveIdFromUrl('demo://clip/1'), 'demo-clip/1');
    const meta = await prepare('demo://clip/1', { force: true, keepMedia: false });
    assert.equal(meta.id, 'demo-clip/1');
    assert.equal(meta.platform, 'demo');
    assert.deepEqual(meta['passed'], { force: true, keepMedia: false });
    // Explicit opts.platform selects by id without detection.
    const forced = await prepare('unrelated-input', { platform: 'demo', force: true });
    assert.equal(forced.platform, 'demo');
    assert.deepEqual(forced['passed'], { platform: 'demo', force: true }, 'opts (including explicit platform) reach the adapter unchanged');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    unregisterAdapter('demo');
  }
  assert.deepEqual(
    PLATFORM_ADAPTERS.map((a) => a.id),
    ['youtube', 'bilibili', 'generic']
  );
  assert.equal(platformOf('demo://clip/1'), null, 'unregister restores the built-in table');
});

test('registerAdapter validates and supports priority control', () => {
  assert.throws(() => registerAdapter(null), /对象/);
  assert.throws(() => registerAdapter({ id: '', matches: () => false, resolveId: async () => 'x', prepare: async () => ({}) }), /id/);
  assert.throws(() => registerAdapter({ id: 'broken', matches: () => false, resolveId: async () => 'x' }), /prepare/);
  assert.throws(() => registerAdapter({ id: 'youtube', matches: () => false, resolveId: async () => 'x', prepare: async () => ({}) }), /已存在/);
  assert.equal(unregisterAdapter('definitely-not-registered'), false);
  assert.equal(unregisterAdapter('youtube'), false, 'built-ins are not removable by accident in this test');

  // `before: 'youtube'` takes the highest priority; cleanup restores the built-in table.
  const early: TestAdapter = {
    id: 'early-site',
    label: 'Early',
    matches: (input) => String(input ?? '').startsWith('early://'),
    resolveId: async () => 'early-1',
    prepare: async () => ({ id: 'early-1', platform: 'early-site' }),
    capabilities: Object.freeze({ usesCookies: false, acceptsYoutubeCookies: false, cookieKind: 'none' }),
  };
  registerAdapter(early, { before: 'youtube' });
  try {
    assert.equal(PLATFORM_ADAPTERS[0]!.id, 'early-site');
    assert.equal(getAdapter('early://x')!.id, 'early-site');
    assert.equal(platformOf(YT_URL), 'youtube', 'built-ins still match their own URLs');
  } finally {
    unregisterAdapter('early-site');
  }
  assert.deepEqual(
    PLATFORM_ADAPTERS.map((a) => a.id),
    ['youtube', 'bilibili', 'generic']
  );

  // `before: null` appends after the generic catch-all (matches would never be reached for http URLs).
  const late: TestAdapter = { ...early, id: 'late-site', matches: (input) => String(input ?? '') === 'late' };
  registerAdapter(late, { before: null });
  try {
    assert.equal(PLATFORM_ADAPTERS.at(-1)!.id, 'late-site');
  } finally {
    unregisterAdapter('late-site');
  }
});
