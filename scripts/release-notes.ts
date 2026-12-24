#!/usr/bin/env node
/**
 * Build release notes for a version from CHANGELOG.md and print a summary for the maintainer.
 * Usage: node scripts/release-notes.ts [version] [--out notes.md]
 *
 * On Windows, PowerShell redirection (`> notes.md`) writes UTF-16LE (BOM 0xFF 0xFE), which is
 * how the v0.3.3 / v0.4.0 GitHub Release bodies ended up full of NUL bytes. Pass --out so the
 * script writes UTF-8 itself; plain stdout is written as a UTF-8 Buffer for pipes too.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
const verArg = args.find((a, i) => !a.startsWith('-') && i !== outIdx + 1);
const version: string = verArg ? verArg.replace(/^v/, '') : pkg.version;
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
const lines = changelog.split(/\r?\n/);
const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
if (start < 0) {
  console.error(`CHANGELOG.md has no section for version ${version}`);
  process.exit(1);
}
let end = lines.length;
for (let i = start + 1; i < lines.length; i++) {
  if (/^## \[/.test(lines[i] ?? '')) {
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
const out: string[] = [];
out.push(`# v${version} — ${(pkg.description || '').split(' — ')[0]}`, '');
out.push(body, '');
if (repo && prevVersion) out.push(`**Full Changelog**: ${repo}/compare/v${prevVersion}...v${version}`, '');
const text = out.join('\n');
if (outFile) {
  writeFileSync(outFile, text, 'utf8');
  console.error(`release notes written to ${outFile} (${Buffer.byteLength(text, 'utf8')} bytes, UTF-8)`);
} else {
  // Write bytes, not a string: avoids platform console encoding surprises on redirection.
  process.stdout.write(Buffer.from(text, 'utf8'));
}
