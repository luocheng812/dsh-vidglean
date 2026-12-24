/** One-click YouTube login: opens a throwaway Chrome/Edge profile, polls sign-in, imports cookies. */
import { createChromeLogin } from '../../media/chrome-login.ts';
import type { ChromeLoginFinishResult, ChromeLoginSavedCookies, ChromeLoginSnapshot } from '../../media/chrome-login.ts';
import { settingsStore } from '../../runtime/state.ts';
import { invalidateEnvironmentCache } from '../../runtime/environment.ts';
import { json } from '../http.ts';
import type { RouteContext } from '../http.ts';

/** The login operations this route calls (structurally fulfilled by createChromeLogin). */
export interface ChromeLoginRouteControl {
  start(): Promise<ChromeLoginSnapshot>;
  status(): Promise<ChromeLoginSnapshot>;
  cancel(): Promise<ChromeLoginSnapshot>;
  finish(): Promise<ChromeLoginFinishResult | { ok: boolean; value?: ChromeLoginSavedCookies; code?: string; error?: string; phase?: string | undefined }>;
}

let instance: ChromeLoginRouteControl | null = null;

/** Test hook: swap the Chrome login implementation and reset lazily. */
export function setChromeLogin(overrides?: ChromeLoginRouteControl) {
  instance = overrides === undefined ? null : overrides;
}

function login(): ChromeLoginRouteControl {
  if (!instance) {
    instance = createChromeLogin({
      saveCookies: (content: string) => settingsStore.setYoutubeCookies(content),
    });
  }
  return instance;
}

export async function ytLoginStart({ res }: RouteContext) {
  json(res, 200, { ok: true, value: await login().start() });
}

export async function ytLoginStatus({ res }: RouteContext) {
  json(res, 200, { ok: true, value: await login().status() });
}

export async function ytLoginFinish({ res }: RouteContext) {
  const r = await login().finish();
  if (!r || !r.ok) {
    const fail = r || {};
    json(res, 200, { ok: false, code: fail.code || 'YT_LOGIN_FAILED', error: fail.error || '保存 YouTube 登录失败', phase: fail.phase });
    return;
  }
  invalidateEnvironmentCache();
  json(res, 200, { ok: true, value: r.value });
}

export async function ytLoginCancel({ res }: RouteContext) {
  json(res, 200, { ok: true, value: await login().cancel() });
}
