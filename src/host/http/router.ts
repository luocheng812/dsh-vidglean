/** HTTP API router: maps METHOD + route to a handler module and renders JSON/413/500 responses. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { API_PREFIX } from '../shared/constants.ts';
import { loadSettings } from '../runtime/state.ts';
import { json, BodyTooLargeError } from './http.ts';
import type { RouteContext } from './http.ts';
import { errorLike } from '../shared/errors.ts';
import * as statusRoutes from './routes/status.ts';
import * as libraryRoutes from './routes/library.ts';
import * as storageRoutes from './routes/storage.ts';
import * as accountRoutes from './routes/account.ts';
import * as settingsRoutes from './routes/settings.ts';
import * as jobRoutes from './routes/jobs.ts';
import * as homeRoutes from './routes/home.ts';
import * as ytLoginRoutes from './routes/yt-login.ts';
import * as kbRoutes from './routes/kb.ts';

type RouteHandler = (ctx: RouteContext) => Promise<void>;

const ROUTES: Record<string, RouteHandler> = {
  'GET /': statusRoutes.status,
  'GET /status': statusRoutes.status,
  'GET /library': statusRoutes.library,
  'GET /knowledge-home': homeRoutes.knowledgeHome,
  'GET /search': statusRoutes.search,
  'GET /kb/status': kbRoutes.kbStatus,
  'GET /kb/search': kbRoutes.kbSearch,
  'POST /video-tags': libraryRoutes.videoTags,
  'POST /video-review': libraryRoutes.videoReview,
  'POST /knowledge-pack': libraryRoutes.knowledgePack,
  'POST /knowledge-pack-import': libraryRoutes.knowledgePackImport,
  'GET /video': libraryRoutes.video,
  'GET /media': libraryRoutes.media,
  'GET /cover': libraryRoutes.cover,
  'POST /open-folder': storageRoutes.openFolder,
  'POST /storage/clean': storageRoutes.storageClean,
  'GET /storage': storageRoutes.storage,
  'GET /account': accountRoutes.account,
  'POST /youtube-cookies': accountRoutes.youtubeCookies,
  'POST /site-cookies': accountRoutes.siteCookies,
  'POST /bili-logout': accountRoutes.biliLogout,
  'POST /bili-sessdata': accountRoutes.biliSessdata,
  'POST /bili-qr': accountRoutes.biliQr,
  'POST /bili-qr-poll': accountRoutes.biliQrPoll,
  'POST /yt-test': settingsRoutes.ytTest,
  'POST /yt-login': ytLoginRoutes.ytLoginStart,
  'GET /yt-login': ytLoginRoutes.ytLoginStatus,
  'POST /yt-login/finish': ytLoginRoutes.ytLoginFinish,
  'POST /yt-login/cancel': ytLoginRoutes.ytLoginCancel,
  'POST /settings': settingsRoutes.settings,
  'POST /jobs': jobRoutes.start,
  'POST /ask-all': libraryRoutes.askAll,
  'GET /jobs': jobRoutes.list,
  'GET /job': jobRoutes.get,
  'POST /jobs/cancel': jobRoutes.cancel,
  'POST /jobs/clear': jobRoutes.clear,
};

/** Build the Node http request handler. `getCtx` returns the live (proxied) DSH context. */
export function createApiHandler(getCtx: () => RouteContext['ctx']): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const route = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) || '/' : url.pathname;
      const settings = await loadSettings();
      const ctx = getCtx();
      const handler = ROUTES[`${req.method} ${route}`];
      if (handler) {
        await handler({ req, res, url, settings, ctx });
        return;
      }
      json(res, 404, { ok: false, error: 'not found' });
    } catch (e: unknown) {
      if (e instanceof BodyTooLargeError) {
        json(res, 413, { ok: false, error: e.message, code: 'BODY_TOO_LARGE' });
        return;
      }
      json(res, 500, { ok: false, error: String(errorLike(e).message || e), code: errorLike(e).code || 'ERROR' });
    }
  };
}
