/** Resolve a user-supplied URL / id into the local library video id (shared by the tool and pipeline). */
import { getAdapter, unrecognizedInputError } from './adapters.ts';

/**
 * Resolve the local video id for a URL via the platform adapter registry.
 * YouTube (`yt-<11位>`) and generic (`web-<host>-<hash>`) are synchronous/pure; Bilibili
 * (`<BV>-p<page>`) calls the web API and uses the caller-provided SESSDATA cookie.
 * The Bilibili cookie is passed in by the caller (tools.js / ops.js reads it from the credential
 * store) so media/ does not depend on runtime/.
 * @param {string} url
 * @param {{ cookie?: string, signal?: AbortSignal }} [opts]
 * @returns {Promise<string>}
 */
export async function resolveIdFromUrl(url: any, { cookie = '', signal }: any = {}) {
  if (!url) throw new Error('缺少 id 或 url');
  const adapter = getAdapter(url);
  if (!adapter) throw unrecognizedInputError();
  return adapter.resolveId(String(url), { cookie, signal });
}
