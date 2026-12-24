/** One-click YouTube login: opens a throwaway Chrome/Edge profile, polls sign-in, imports cookies. */
import { createChromeLogin } from '../../media/chrome-login.js';
import { settingsStore } from '../../runtime/state.js';
import { invalidateEnvironmentCache } from '../../runtime/environment.js';
import { json } from '../http.js';
let instance = null;
/** @param {any} [overrides] test hook: swap the Chrome login implementation and reset lazily. */
export function setChromeLogin(overrides) {
  instance = overrides === undefined ? null : overrides;
}
function login() {
  if (!instance) {
    instance = createChromeLogin({
      saveCookies: (content) => settingsStore.setYoutubeCookies(content),
    });
  }
  return instance;
}
export async function ytLoginStart({ req: _req, res, url: _url, settings: _settings, ctx: _ctx }) {
  json(res, 200, { ok: true, value: await login().start() });
}
export async function ytLoginStatus({ req: _req, res, url: _url, settings: _settings, ctx: _ctx }) {
  json(res, 200, { ok: true, value: await login().status() });
}
export async function ytLoginFinish({ req: _req, res, url: _url, settings: _settings, ctx: _ctx }) {
  const r = await login().finish();
  if (!r || !r.ok) {
    json(res, 200, { ok: false, code: (r && r.code) || 'YT_LOGIN_FAILED', error: (r && r.error) || '保存 YouTube 登录失败', phase: r && r.phase });
    return;
  }
  invalidateEnvironmentCache();
  json(res, 200, { ok: true, value: r.value });
}
export async function ytLoginCancel({ req: _req, res, url: _url, settings: _settings, ctx: _ctx }) {
  json(res, 200, { ok: true, value: await login().cancel() });
}
