#!/usr/bin/env node
/** Verify the pnpm package tarball contents for a release candidate without publishing it. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Resolve «pnpm» through the shell on Windows: winget installs pnpm.exe, npm installs pnpm.cmd.
const pnpm = 'pnpm';
const useShell = process.platform === 'win32';
// `pnpm pack --dry-run` prints the file list but no size/unpackedSize; packing to a
// throwaway dir gives us the real tarball (size on disk) and the same JSON shape as npm.
const packDir = mkdtempSync(join(tmpdir(), 'vg-verify-pack-'));
let raw;
try {
  raw = useShell
    ? execFileSync([pnpm, 'pack', '--pack-destination', packDir, '--ignore-scripts', '--json'].join(' '), {
        cwd: ROOT,
        encoding: 'utf8',
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : execFileSync(pnpm, ['pack', '--pack-destination', packDir, '--ignore-scripts', '--json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e: unknown) {
  const err = e as { stderr?: Buffer | string; message?: string };
  console.error('pnpm pack failed:', err.stderr?.toString?.() || err.message);
  rmSync(packDir, { recursive: true, force: true });
  process.exit(1);
}
interface PackFile {
  path: string;
  size?: number;
}
interface PackInfo {
  files: PackFile[];
  size?: number | string;
}
let parsed: unknown;
try {
  parsed = JSON.parse(raw.trim().replace(/^\uFEFF/, ''));
} catch {
  parsed = null;
}
const pack = (Array.isArray(parsed) ? parsed[0] : parsed) as PackInfo | null | undefined;
if (!pack || !Array.isArray(pack.files)) {
  console.error('pnpm pack --json produced no usable file list');
  rmSync(packDir, { recursive: true, force: true });
  process.exit(1);
}
const paths: string[] = pack.files.map((f) => f.path).sort();
const tarball = readdirSync(packDir).find((n) => n.endsWith('.tgz'));
const packedBytes = tarball ? statSync(join(packDir, tarball)).size : Number(pack.size) || 0;
rmSync(packDir, { recursive: true, force: true });
const unpackedBytes = paths.reduce((n: number, f: string) => {
  try {
    return n + statSync(join(ROOT, f)).size;
  } catch {
    return n;
  }
}, 0);

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const problems: string[] = [];
function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkTs(p));
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}
function walkJs(dir: string): string[] {
  const out: string[] = [];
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
// TypeScript sources live in git but the published tarball ships the compiled JavaScript only.
const hostTsFiles = walkTs(join(ROOT, 'src', 'host'));
for (const f of hostTsFiles) {
  const rel = relative(ROOT, f).replace(/\\/g, '/');
  if (paths.includes(rel)) problems.push(`TypeScript source should not be packed: ${rel}`);
}
if (!hostFiles.length) problems.push('no compiled host JS found — run pnpm run build');
// Every compiled host JS must still have a TS source; orphan .js would be packed as if valid.
for (const js of hostFiles) {
  const ts = js.replace(/\.js$/, '.ts');
  if (!hostTsFiles.some((f) => relative(ROOT, f).replace(/\\/g, '/') === ts)) problems.push(`orphaned host JS (no .ts source): ${js}`);
}
for (const ts of hostTsFiles) {
  const js = relative(ROOT, ts).replace(/\\/g, '/').replace(/\.ts$/, '.js');
  if (!hostFiles.includes(js)) problems.push(`missing compiled host JS for ${relative(ROOT, ts).replace(/\\/g, '/')} — run pnpm run build`);
}
const required = [
  'index.js',
  'client.js',
  ...hostFiles,
  'locale/en.json',
  'locale/zh.json',
  'icon.svg',
  'cordis.patch.yml',
  'docs/ARCHITECTURE.md',
  'docs/PUBLISHING.md',
  'docs/PROVENANCE.md',
  'README.md',
  'README.zh.md',
  'CHANGELOG.md',
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
  'package.json',
];
for (const f of required) if (!paths.includes(f)) problems.push(`missing from tarball: ${f}`);
// No extra files inside directory entries that are shipped wholesale.
for (const f of paths) {
  if (f.startsWith('src/host/') && !hostFiles.includes(f)) problems.push(`unexpected extra file under src/host: ${f}`);
  if (f.startsWith('src/host/') && f.endsWith('.ts')) problems.push(`TypeScript source should not be packed: ${f}`);
}
const forbidden = /^(test|scripts|node_modules|coverage|\.github|screenshots|docs\/design)\//;
for (const f of paths) if (forbidden.test(f)) problems.push(`dev file in tarball: ${f}`);
for (const f of paths) if (f.startsWith('src/client/')) problems.push(`client source fragment in tarball: ${f}`);
for (const gone of ['src/host/index.js', 'src/host/define-tool.js', 'client/client.js'])
  if (paths.includes(gone)) problems.push(`monolithic or vendored file still packed: ${gone}`);
if (!paths.includes('docs/DETAIL.md')) problems.push('docs/DETAIL.md is missing from the tarball');
if (!paths.includes('preview.svg')) problems.push('preview.svg is missing from the tarball');
for (const f of [...paths, 'package.json']) {
  if (!/\.(js|mjs|json|md|yml|yaml|py)$/.test(f) && f !== 'package.json') continue;
  const text = f === 'package.json' ? JSON.stringify(pkg) : readFileSync(join(ROOT, f), 'utf8');
  if (/(?:^|[^A-Za-z])[A-Za-z]:[\\/](?![\\/])|\/(?:Users|home)\/[^\s/]+\//i.test(text)) problems.push(`local absolute path in shipped file: ${f}`);
}
for (const locale of ['en', 'zh']) {
  const meta = JSON.parse(readFileSync(join(ROOT, 'locale', `${locale}.json`), 'utf8')).meta;
  if (!meta.title || !meta.description) problems.push(`${locale} locale is missing meta.title or meta.description`);
  if ('detail' in meta) problems.push(`${locale} locale still declares meta.detail`);
}
if (!/^\^0\.3\.0-rc\.4$/.test(pkg.engines?.dsh || '')) problems.push(`engines.dsh must be ^0.3.0-rc.4, got ${pkg.engines?.dsh}`);
if (pkg.engines?.node !== '>=22.18') problems.push(`engines.node must be >=22.18, got ${pkg.engines?.node}`);
if (!pkg.dsh?.bundle?.patch || !pkg.dsh?.client?.platform) problems.push('package.json is missing the dsh bundle/client manifest');
// dsh.client.inject drives the loader's fiber dependencies; a malformed value only fails at runtime in DSH.
const clientInject = pkg.dsh?.client?.inject;
if (clientInject !== undefined && (!Array.isArray(clientInject) || !clientInject.every((n: unknown) => typeof n === 'string' && n.length > 0))) {
  problems.push('dsh.client.inject must be an array of non-empty package names');
}
for (const f of ['README.zh.md', 'docs/DETAIL.md', 'preview.svg']) {
  if (!pkg.files.includes(f)) problems.push(`package.json files must list ${f}`);
}
if (!pkg.exports['./client'] || !pkg.exports['./locale/*.json'] || !pkg.exports['./icon'] || !pkg.exports['.']) problems.push('package.json exports are incomplete');
if (pkg.main !== 'index.js' || pkg.exports['.'] !== './index.js' || pkg.exports['./client'] !== './client.js')
  problems.push('package entry points must be root index.js/client.js');
if (!pkg.peerDependencies?.['@deepseek-ai/dsh-tools']) problems.push('peerDependencies must declare @deepseek-ai/dsh-tools');
// Lifecycle scripts run at install time from the tarball: they must only reference files that are
// actually packed. (0.4.0 shipped preinstall -> scripts/check-pnpm.ts with scripts/ excluded and
// every consumer install failed; keep this guard so a lifecycle script can never go unresolvable.)
for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
  if (!/^(pre|post)?(install|prepare|prepack|postpack|publish|prepublishOnly)$/.test(name)) continue;
  for (const m of String(cmd).matchAll(/scripts\/[A-Za-z0-9_./-]+/g)) {
    if (!paths.includes(m[0])) problems.push(`lifecycle script "${name}" references ${m[0]} which is not in the tarball`);
  }
}
if (pkg.scripts?.preinstall || pkg.scripts?.postinstall)
  problems.push('install-time lifecycle scripts must not be shipped in the npm tarball (they run in consumers without scripts/)');
if (pkg.scripts?.prepublishOnly !== 'pnpm run check') problems.push('prepublishOnly must remain pnpm run check');
console.log(`tarball files (${paths.length}, ${Math.round(unpackedBytes / 1024)} KiB unpacked, ${Math.round(packedBytes / 1024)} KiB packed):`);
console.log(paths.map((p: string) => `  ${p}`).join('\n'));
if (problems.length) {
  console.error(`\nPACK VERIFY FAILED:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`\npack verify OK: ${pkg.name}@${pkg.version}`);
