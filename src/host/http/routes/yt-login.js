/** One-click YouTube login: opens a throwaway Chrome/Edge profile, polls sign-in, imports cookies. */
import { createChromeLogin } from '../../media/chrome-login.js';
import { settingsStore } from '../../runtime/state.js';
import { invalidateEnvironmentCache } from '../../runtime/environment.js';
import { json } from '../http.js';
let instance = null;
/** Test hook: swap the Chrome login implementation and reset lazily. */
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
export async function ytLoginStart({ res }) {
  json(res, 200, { ok: true, value: await login().start() });
}
export async function ytLoginStatus({ res }) {
  json(res, 200, { ok: true, value: await login().status() });
}
export async function ytLoginFinish({ res }) {
  const r = await login().finish();
  if (!r || !r.ok) {
    const fail = r || {};
    json(res, 200, { ok: false, code: fail.code || 'YT_LOGIN_FAILED', error: fail.error || '保存 YouTube 登录失败', phase: fail.phase });
    return;
  }
  invalidateEnvironmentCache();
  json(res, 200, { ok: true, value: r.value });
}
export async function ytLoginCancel({ res }) {
  json(res, 200, { ok: true, value: await login().cancel() });
}
