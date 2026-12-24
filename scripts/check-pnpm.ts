#!/usr/bin/env node
/** Refuse npm/yarn installs: this repo uses pnpm only (see packageManager + pnpm-workspace.yaml). */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const agent = process.env['npm_config_user_agent'] || '';
const execPath = process.env['npm_execpath'] || '';
// The user agent is authoritative (npm/pnpm both set it); execPath is only a fallback for
// launchers that omit it. A path merely containing 'pnpm' is not proof of pnpm.
const fromAgent = /^pnpm\/(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(agent);
const fromExec = /(?:^|[\\/])pnpm(?:\.cmd|\.exe)?$/i.test(execPath);
const manager = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).packageManager as string;
const wanted = /^pnpm@(\d+\.\d+\.\d+(?:-[\w.]+)?)$/.exec(manager)?.[1] ?? '';
if (!fromAgent && !fromExec) {
  console.error(JSON.stringify({ npm_execpath: execPath || null, npm_config_user_agent: agent || null }));
  console.error('This repo uses pnpm only. Run: pnpm install (npm/yarn are not supported; package-lock.json is absent).');
  process.exit(1);
}
// Guard the exact pinned version when the user agent reports it; pnpm/12.18.0 in a stale
// environment would otherwise silently pass against packageManager pnpm@12.30.1.
if (fromAgent && wanted && fromAgent[1] !== wanted) {
  console.error(`This repo pins ${manager}; got ${fromAgent[0]} in npm_config_user_agent. Run: pnpm install`);
  process.exit(1);
}
