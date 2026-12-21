#!/usr/bin/env node
/**
 * Build release notes for a version from CHANGELOG.md and print a summary for the maintainer.
 * Usage: node scripts/release-notes.mjs [version] > notes.md
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2].replace(/^v/, '') : pkg.version;
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
const lines = changelog.split(/\r?\n/);
const start = lines.findIndex((l) => l.startsWith('## [' + version + ']'));
if (start < 0) {
  console.error('CHANGELOG.md has no section for version ' + version);
  process.exit(1);
}
let end = lines.length;
for (let i = start + 1; i < lines.length; i++) {
  if (/^## \[/.test(lines[i])) {
    end = i;
    break;
  }
}
const body = lines
  .slice(start, end)
  .join('\n')
  .replace(/^## \[[^\]]+\][^\n]*\n?/, '')
  .trim();
const repo = String(pkg.repository?.url || '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '');
const prev = lines.slice(end).find((l) => /^## \[/.test(l));
const prevVersion = prev ? (prev.match(/^## \[([^\]]+)\]/) || [])[1] : null;
const out = [];
out.push('# v' + version + ' — ' + (pkg.description || '').split(' — ')[0], '');
out.push(body, '');
if (repo && prevVersion) out.push('**Full Changelog**: ' + repo + '/compare/v' + prevVersion + '...v' + version, '');
process.stdout.write(out.join('\n'));
