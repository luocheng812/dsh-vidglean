/** Knowledge-base endpoints: embedding index status and hybrid (semantic + keyword) chunk search. */
import * as vector from '../../library/vector.ts';
import { json } from '../http.ts';
import type { RouteContext } from '../http.ts';

/** GET /kb/status — index counts, per-video coverage, embedding probe and data paths. */
export async function kbStatus({ res, url, settings }: RouteContext) {
  const probe = url.searchParams.get('probe') !== '0';
  const value = await vector.kbStatus({ settings, probe });
  // Data-root paths are shown to the user in the KB "where is my data" card, but only
  // through this local same-origin API; nothing here is echoed to third parties.
  json(res, 200, { ok: true, value });
}

/** GET /kb/search?q=&mode=auto|semantic|keyword&limit=&platform=&tag=&collection= */
export async function kbSearch({ res, url, settings }: RouteContext) {
  const q = String(url.searchParams.get('q') || '').trim();
  if (!q) {
    json(res, 400, { ok: false, error: 'missing q', code: 'BAD_REQUEST' });
    return;
  }
  const mode = url.searchParams.get('mode') || 'auto';
  const rawLimit = Number(url.searchParams.get('limit'));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 50) : 20;
  const platform = url.searchParams.get('platform') || '';
  const tag = url.searchParams.get('tag') || '';
  const collection = url.searchParams.get('collection') || '';
  // `keywordOnly=1` forces the BM25 chunk scan even when semantic is configured (used by
  // older callers and diagnostics); `mode=keyword` is the documented equivalent.
  const effectiveMode = url.searchParams.get('keywordOnly') === '1' ? 'keyword' : mode;
  const value = await vector.hybridSearch(q, { settings, mode: effectiveMode, limit, platform, tag, collection });
  json(res, 200, { ok: true, value: { query: q, ...value } });
}
