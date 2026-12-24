/**
 * Build a self-contained browser bundle for the real-browser smoke test (no bundler dependency).
 * Reads the CJS builds of react / react-dom / scheduler from node_modules and wraps them in a
 * tiny require registry; exposes window.React + window.ReactDOM.
 * Run: node e2e/build-react-bundle.mjs <outfile>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'react-dom', 'package.json'), 'utf8'));
// scheduler is a transitive dep: locate it in the pnpm store layout used by this repo.
const schedVersion = String(pkg.dependencies?.scheduler || '0.28.0').replace(/^[^0-9]*/, '');
const schedDir = join(ROOT, 'node_modules', '.pnpm', `scheduler@${schedVersion}`, 'node_modules', 'scheduler');
let schedulerDir = schedDir;
try {
  readFileSync(join(schedDir, 'cjs', 'scheduler.development.js'));
} catch {
  schedulerDir = join(ROOT, 'node_modules', 'scheduler');
}
const files = {
  react: join(ROOT, 'node_modules', 'react', 'cjs', 'react.development.js'),
  scheduler: join(schedulerDir, 'cjs', 'scheduler.development.js'),
  'react-dom': join(ROOT, 'node_modules', 'react-dom', 'cjs', 'react-dom.development.js'),
  'react-dom/client': join(ROOT, 'node_modules', 'react-dom', 'cjs', 'react-dom-client.development.js'),
};
const defs = Object.entries(files).map(([name, file]) => {
  const src = readFileSync(file, 'utf8').replace(/\r?\n/g, '\n');
  return `${JSON.stringify(name)}: function(module, exports, require) {${src}\n}`;
});
const out = [
  '(function(){',
  '  var process = { env: { NODE_ENV: "development" } };',
  `  var defs = {${defs.join(',\n')}};`,
  '  var cache = {};',
  '  function req(name) {',
  '    if (cache[name]) return cache[name].exports;',
  '    if (!defs[name]) throw new Error("bundle: missing module " + name);',
  '    var module = { exports: {} }; cache[name] = module;',
  '    defs[name](module, module.exports, req);',
  '    return module.exports;',
  '  }',
  '  window.React = req("react");',
  '  window.ReactDOM = req("react-dom/client");',
  '  window.ReactDOMClient = window.ReactDOM;',
  '  window.__reactBundleReady = true;',
  '})();',
];
const outfile = process.argv[2];
if (!outfile) {
  console.error('usage: node test/e2e/build-react-bundle.mjs <outfile>');
  process.exit(2);
}
mkdirSync(dirname(outfile), { recursive: true });
writeFileSync(outfile, out.join('\n'));
console.log('wrote', outfile, out.join('\n').length, 'chars');
