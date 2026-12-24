/** Process-wide host state: the bound DSH context, settings store and credential readers. */
import * as store from '../library/store.js';
import { createSettingsStore } from '../settings/settings.js';
// Non-secret settings live in <DATA_ROOT>/settings.json (schema 3). Login secrets live in DSH's
// credential store as grant records (see host/settings.js for the keys and migration).
export const ctxRefRef = { current: null };
/** Test seam: the live credential service is read through this export. */
export function credentialsOf(ctx) {
  if (!ctx) return null;
  let svc = null;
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
export const saveSettings = (patch) => settingsStore.saveSettings(patch);
export const readSecrets = () => settingsStore.readSecrets();
