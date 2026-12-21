#!/usr/bin/env node
/** Verify the npm tarball contents for a release candidate without publishing it. */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const useShell = process.platform === 'win32';
let raw;
try {
  raw = useShell
    ? execFileSync([npm, 'pack', '--dry-run', '--json', '--ignore-scripts'].join(' '), { cwd: ROOT, encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
    : execFileSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  console.error('npm pack --dry-run failed:', e.stderr?.toString?.() || e.message);
  process.exit(1);
}
const parsed = JSON.parse(raw.trim().slice(raw.indexOf('[')));
const pack = Array.isArray(parsed) ? parsed[0] : parsed;
const paths = pack.files.map((f) => f.path).sort();
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const problems = [];
function walkJs(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkJs(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const hostFiles = walkJs(join(ROOT, 'src', 'host'))
  .map((p) => relative(ROOT, p).replace(/\\/g, '/'))
  .sort();
const required = [
  'index.js',
  'client.js',
  ...hostFiles,
  'python/transcribe.py',
  'python/ytdlp_helper.py',
  'python/qr_svg.py',
  'locale/en.json',
  'locale/zh.json',
  'icon.svg',
  'cordis.patch.yml',
  'docs/ARCHITECTURE.md',
  'docs/PROVENANCE.md',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
  'package.json',
];
for (const f of required) if (!paths.includes(f)) problems.push('missing from tarball: ' + f);
// No extra files inside directory entries that are shipped wholesale.
for (const f of paths) {
  if (f.startsWith('src/host/') && !hostFiles.includes(f)) problems.push('unexpected extra file under src/host: ' + f);
  if (f.startsWith('python/') && !/^python\/(transcribe|ytdlp_helper|qr_svg)\.py$/.test(f)) problems.push('unexpected extra file under python/: ' + f);
}
const forbidden = /^(test|scripts|node_modules|coverage|\.github|screenshots|docs\/design)\//;
for (const f of paths) if (forbidden.test(f)) problems.push('dev file in tarball: ' + f);
for (const f of paths) if (f.startsWith('src/client/')) problems.push('client source fragment in tarball: ' + f);
for (const gone of ['src/host/index.js', 'src/host/define-tool.js', 'client/client.js'])
  if (paths.includes(gone)) problems.push('monolithic or vendored file still packed: ' + gone);
if (paths.includes('docs/DETAIL.md')) problems.push('docs/DETAIL.md was removed but is still packed');
for (const f of [...paths, 'package.json']) {
  if (!/\.(js|mjs|json|md|yml|yaml|py)$/.test(f) && f !== 'package.json') continue;
  const text = f === 'package.json' ? JSON.stringify(pkg) : readFileSync(join(ROOT, f), 'utf8');
  if (/(?:^|[^A-Za-z])[A-Za-z]:[\\/](?![\\/])|\/(?:Users|home)\/[^\s/]+\//i.test(text)) problems.push('local absolute path in shipped file: ' + f);
}
for (const locale of ['en', 'zh']) {
  const meta = JSON.parse(readFileSync(join(ROOT, 'locale', locale + '.json'), 'utf8')).meta;
  if (!meta.title || !meta.description) problems.push(locale + ' locale is missing meta.title or meta.description');
  if ('detail' in meta) problems.push(locale + ' locale still declares meta.detail');
}
if (!/^\^0\.3\.0-rc\.4$/.test(pkg.engines?.dsh || '')) problems.push('engines.dsh must be ^0.3.0-rc.4, got ' + pkg.engines?.dsh);
if (pkg.engines?.node !== '>=20.11') problems.push('engines.node must be >=20.11, got ' + pkg.engines?.node);
if (!pkg.dsh?.bundle?.patch || !pkg.dsh?.client?.platform) problems.push('package.json is missing the dsh bundle/client manifest');
if (pkg.files.includes('docs/DETAIL.md')) problems.push('package.json files still lists docs/DETAIL.md');
if (!pkg.exports['./client'] || !pkg.exports['./locale/*.json'] || !pkg.exports['./icon'] || !pkg.exports['.']) problems.push('package.json exports are incomplete');
if (pkg.main !== 'index.js' || pkg.exports['.'] !== './index.js' || pkg.exports['./client'] !== './client.js')
  problems.push('package entry points must be root index.js/client.js');
if (!pkg.peerDependencies?.['@deepseek-ai/dsh-tools']) problems.push('peerDependencies must declare @deepseek-ai/dsh-tools');
console.log('tarball files (' + paths.length + ', ' + Math.round(pack.unpackedSize / 1024) + ' KiB unpacked, ' + Math.round(pack.size / 1024) + ' KiB packed):');
console.log(paths.map((p) => '  ' + p).join('\n'));
if (problems.length) {
  console.error('\nPACK VERIFY FAILED:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('\npack verify OK: ' + pkg.name + '@' + pkg.version);
