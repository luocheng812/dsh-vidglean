// Compile the TypeScript host sources (index.ts + src/host/**/*.ts) to JavaScript and format
// the emitted files. The generated .js files are committed because the published package and
// DSH's loader run plain ESM JavaScript (Node refuses type stripping under node_modules).
// Usage: node scripts/build-host.mjs [--check]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const OUT = path.join(ROOT, '.tmp-host-build');

function compiledFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) compiledFiles(p, base, out);
    else if (e.name.endsWith('.js')) out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out.sort();
}

/** Compile to a temp dir, format with Prettier and return [{ rel, text }] in memory. */
export async function buildHostSources() {
  fs.rmSync(OUT, { recursive: true, force: true });
  try {
    execFileSync(process.execPath, [TSC, '-p', path.join(ROOT, 'tsconfig.build.json'), '--outDir', OUT], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
  } catch (e) {
    process.stderr.write(String(e.stderr || e.stdout || e.message));
    throw new Error('tsc build failed', { cause: e });
  }
  const docs = [];
  for (const rel of compiledFiles(OUT)) {
    const raw = fs.readFileSync(path.join(OUT, rel), 'utf8');
    const cfg = await prettier.resolveConfig(path.join(ROOT, rel));
    const text = await prettier.format(raw, { ...cfg, parser: 'babel' });
    docs.push({ rel, text: text.endsWith('\n') ? text : `${text}\n` });
  }
  fs.rmSync(OUT, { recursive: true, force: true });
  return docs;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const docs = await buildHostSources();
  if (process.argv.includes('--check')) {
    const stale = [];
    for (const { rel, text } of docs) {
      const file = path.join(ROOT, rel);
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) stale.push(rel);
    }
    if (stale.length) {
      console.error(`host JS is stale (run \`pnpm run build\`): ${stale.slice(0, 8).join(', ')}${stale.length > 8 ? ` … ${stale.length} files` : ''}`);
      process.exit(1);
    }
    console.log(`host JS is up to date (${docs.length} files)`);
  } else {
    for (const { rel, text } of docs) fs.writeFileSync(path.join(ROOT, rel), text, 'utf8');
    console.log(`built host JS from TS: ${docs.length} files`);
  }
}
