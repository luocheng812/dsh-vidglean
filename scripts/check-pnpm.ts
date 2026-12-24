#!/usr/bin/env node
/** Refuse npm/yarn installs: this repo uses pnpm only (see packageManager + pnpm-workspace.yaml). */
const agent = process.env['npm_config_user_agent'] || '';
const execPath = process.env['npm_execpath'] || '';
if (!agent.startsWith('pnpm/') && !/pnpm/i.test(execPath)) {
  console.error(JSON.stringify({ npm_execpath: execPath || null, npm_config_user_agent: agent || null }));
  console.error('This repo uses pnpm only. Run: pnpm install (npm/yarn are not supported; package-lock.json is absent).');
  process.exit(1);
}
