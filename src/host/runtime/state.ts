/** Process-wide host state: the bound DSH context, settings store and credential readers. */
import * as store from '../library/store.ts';
import { createSettingsStore } from '../settings/settings.ts';
import type { CredentialsService } from '../settings/settings.ts';
import type { Settings, Secrets, TaskContext } from '../shared/types.ts';

/** The slice of the live DSH plugin context this host reads (see index.ts for the full shape). */
export interface HostRuntimeContext extends TaskContext {
  get?: (name: string) => unknown;
  credentials?: unknown;
  [key: string]: unknown;
}

// Non-secret settings live in <DATA_ROOT>/settings.json (schema 3). Login secrets live in DSH's
// credential store as grant records (see host/settings.js for the keys and migration).
export const ctxRefRef: { current: HostRuntimeContext | null } = { current: null };
/** Test seam: the live credential service is read through this export. */
export function credentialsOf(ctx: HostRuntimeContext | null | undefined): CredentialsService | null {
  if (!ctx) return null;
  let svc: unknown = null;
  try {
    svc = typeof ctx.get === 'function' ? ctx.get('credentials') : null;
  } catch {}
  if (!svc) {
    try {
      svc = ctx.credentials;
    } catch {}
  }
  return svc && typeof (svc as { modifyRecord?: unknown }).modifyRecord === 'function' ? (svc as CredentialsService) : null;
}
export const settingsStore = createSettingsStore({ dataRoot: store.DATA_ROOT, getCredentials: () => credentialsOf(ctxRefRef.current) });
export const loadSettings = (): Promise<Settings> => settingsStore.loadSettings();
export const saveSettings = (patch: Partial<Settings>): Promise<Settings> => settingsStore.saveSettings(patch);
export const readSecrets = (): Promise<Secrets> => settingsStore.readSecrets();
