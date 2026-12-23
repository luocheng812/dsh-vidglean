/** Single source of truth for the plugin version: the package manifest. UI (status.version), doctor and docs all read this value; never hard-code a version elsewhere. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function readPackageVersion() {
  try {
    return JSON.parse(readFileSync(fileURLToPath(new URL('../../../package.json', import.meta.url)), 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}
export const VERSION = readPackageVersion();
