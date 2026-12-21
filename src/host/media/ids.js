/** Resolve a user-supplied URL / id into the local library video id (shared by the tool and pipeline). */
import * as bili from './bili.js';
import * as yt from './youtube.js';
import { platformOf } from './platforms.js';

/**
 * Resolve the local video id for a URL. The Bilibili cookie is passed in by the
 * caller (tools.js reads it from the credential store) so media/ does not depend on runtime/.
 */
export async function resolveIdFromUrl(url, { cookie = '' } = {}) {
  if (!url) throw new Error('缺少 id 或 url');
  const platform = platformOf(url);
  if (platform === 'youtube') return `yt-${yt.extractId(url)}`;
  if (platform === 'generic') {
    const gid = yt.extractUrlId(url);
    if (gid) return gid;
  }
  const ref = await bili.resolveInput(url, { cookie });
  const view = await bili.getView(ref, { cookie });
  const pageNo = Number(ref.page) || 1;
  return `${view.bvid}-p${pageNo}`;
}
