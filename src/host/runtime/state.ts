/** Process-wide host state: the bound DSH context, settings store and credential readers. */
import * as store from '../library/store.ts';
import { createSettingsStore } from '../settings/settings.ts';

// Non-secret settings live in <DATA_ROOT>/settings.json (schema 3). Login secrets live in DSH's
// credential store as grant records (see host/settings.js for the keys and migration).
export const ctxRefRef = { current: null };
function credentialsOf(ctx: any) {
  if (!ctx) return null;
  let svc: any = null;
  try {
    svc = typeof ctx.get === 'function' ? ctx.get('credentials') : null;
  } catch {}
  if (!svc) {
    try {
      svc = ctx.credentials;
    } catch {}
  }
  return svc && typeof svc.modifyRecord === 'function' ? svc : null;
}
export const settingsStore = createSettingsStore({ dataRoot: store.DATA_ROOT, getCredentials: () => credentialsOf(ctxRefRef.current) });
export const loadSettings = () => settingsStore.loadSettings();
export const saveSettings = (patch: any) => settingsStore.saveSettings(patch);
export const readSecrets = () => settingsStore.readSecrets();
