/**
 * Real-browser smoke test for the VidGlean client (docs/ROADMAP.md P3-A).
 *
 * Boots a throw-away static page in headless Chrome over the DevTools protocol (no browser
 * automation dependency: uses Node's built-in fetch + WebSocket) with the real React 19 build and
 * the real built client.js bundle. The DSH host is replaced by an in-page fetch stub; the locale
 * service, slots and plugin lifecycle are driven the same way the DSH client does.
 *
 * Run: pnpm run e2e   (set VIDGLEAN_CHROME to a Chrome/Edge executable to override detection)
 */
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(tmpdir(), `vg-e2e-${Date.now()}`);
mkdirSync(TMP, { recursive: true });

function findChrome() {
  if (process.env.VIDGLEAN_CHROME) return process.env.VIDGLEAN_CHROME;
  const candidates = [
    process.env.PROGRAMFILES && join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const p of candidates) if (existsSync(p)) return p;
  return null;
}

const chrome = findChrome();
if (!chrome) {
  console.error('No Chrome/Edge found. Set VIDGLEAN_CHROME to run the real-browser smoke test.');
  process.exit(2);
}

const reactBundle = join(TMP, 'react.js');
execFileSync(process.execPath, [join(ROOT, 'e2e/build-react-bundle.mjs'), reactBundle], { stdio: 'ignore' });
const clientJs = readFileSync(join(ROOT, 'client.js'), 'utf8');
const harness = readFileSync(join(ROOT, 'e2e/harness.js'), 'utf8');
const loader = 'window.__ModuleLoader__ = { load(def) { window.__vgDef = def; } };';
const html = `<!doctype html><html><head><meta charset="utf-8"><title>vg e2e</title></head><body><div id="root"></div><script>${
  loader
}</script><script src="react.js"></script><script src="client.js"></script><script>${harness.replace(/<\/script/g, '<\\/script')}</script></body></html>`;
writeFileSync(join(TMP, 'index.html'), html);
writeFileSync(join(TMP, 'client.js'), clientJs);
writeFileSync(join(TMP, 'harness.js'), harness);

const server = createServer((req, res) => {
  const f = req.url === '/' || req.url === '/index.html' ? 'index.html' : String(req.url).replace(/^\/+/, '');
  try {
    const data = readFileSync(join(TMP, f));
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('nope');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const profile = join(TMP, 'profile');
const dbgPort = 9300 + Math.floor(Math.random() * 500);
const child = spawn(
  chrome,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${dbgPort}`,
    'about:blank',
  ],
  { stdio: 'ignore' }
);
child.on('exit', () => {});

async function waitJson(url, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`timeout waiting ${url}`);
}

let ws;
let msgId = 0;
const pending = new Map();
let browserSend;
function makeSend(sessionId) {
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++msgId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
}

async function run() {
  const version = await waitJson(`http://127.0.0.1:${dbgPort}/json/version`);
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  ws.onmessage = (m) => {
    const d = JSON.parse(String(m.data));
    if (d.id && pending.has(d.id)) {
      const p = pending.get(d.id);
      pending.delete(d.id);
      d.error ? p.reject(new Error(d.error.message)) : p.resolve(d.result);
    }
  };
  browserSend = makeSend();
  const { targetId } = await browserSend('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browserSend('Target.attachToTarget', { targetId, flatten: true });
  const send = makeSend(sessionId);
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`eval exception: ${(r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text}`);
    return r.result && r.result.value;
  };
  const waitFor = async (expression, timeoutMs = 20000) => {
    const start = Date.now();
    for (;;) {
      const v = await ev(expression);
      if (v) return v;
      if (Date.now() - start > timeoutMs) throw new Error(`waitFor timeout: ${expression}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
  await waitFor('window.__e2e && window.__e2e.booted === true');
  await waitFor('document.body.innerText.includes("示例视频")');
  const checks = [];
  const add = (name, ok) => {
    checks.push([name, !!ok]);
  };
  const text0 = await ev('document.body.innerText');
  add('renders home + library in real DOM', text0.includes('示例视频') && text0.includes('今日复习'));

  await ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("示例视频")); if (b) b.click(); return !!b; })()');
  await new Promise((r) => setTimeout(r, 500));
  await waitFor('document.body.innerText.includes("AI 总结")');
  add('click library item opens study view', true);
  await ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "知识点"); if (b) b.click(); return !!b; })()');
  await waitFor('document.body.innerText.includes("第一章")');
  add('notes tab renders the chapter tree', true);

  await ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "概览"); if (b) b.click(); return !!b; })()');
  await new Promise((r) => setTimeout(r, 300));
  const gradeClicked = await ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "记住了"); if (b) b.click(); return !!b; })()');
  await new Promise((r) => setTimeout(r, 500));
  const posts = await ev('window.__e2e.calls.filter((c) => c.method === "POST").map((c) => ({ url: c.url, body: JSON.stringify(c.body) }))');
  add('review grade button posts /video-review with grade=good', gradeClicked && posts.some((c) => c.url.includes('video-review') && c.body.includes('"good"')));

  // Confirm dialog + Escape (we are on the overview of the current video after the grade click).
  const openedDialog = await ev(
    '(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "删除"); if (!b) return null; b.click(); return true; })()'
  );
  await new Promise((r) => setTimeout(r, 300));
  const hasDialog = await ev('!!document.querySelector("[role=dialog]")');
  add('delete opens the confirm dialog', Boolean(openedDialog) && hasDialog);
  if (hasDialog) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await new Promise((r) => setTimeout(r, 300));
    add('Escape closes the confirm dialog', !(await ev('!!document.querySelector("[role=dialog]")')));
  } else {
    add('Escape closes the confirm dialog', false);
  }
  await ev('window.__e2e.setLocale("en")');
  await new Promise((r) => setTimeout(r, 400));
  const textEn = await ev('document.body.innerText');
  add('locale switch re-renders in English', /Review|Summary|Notes|Library/i.test(textEn));
  await ev('window.__e2e.setLocale("zh")');
  await new Promise((r) => setTimeout(r, 200));

  const opened = await ev('(() => { const b = document.querySelector(\'button[aria-label="打开设置"]\'); if (b) { b.click(); return true; } return false; })()');
  await new Promise((r) => setTimeout(r, 500));
  await waitFor('document.body.innerText.includes("存储与依赖")');
  add('settings opens', opened);
  await ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("存储与依赖")); if (b) b.click(); return !!b; })()');
  await new Promise((r) => setTimeout(r, 300));
  add('storage tab shows merge + overwrite checkboxes', await ev('!!document.getElementById("vg-st-import-merge") && !!document.getElementById("vg-st-import-overwrite")'));
  await ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("YouTube")); if (b) b.click(); return !!b; })()');
  await new Promise((r) => setTimeout(r, 300));
  add('youtube tab shows per-site editor', await ev('!!document.getElementById("vg-yt-persite")'));

  const errors = await ev('window.__e2e.errors');
  add('no console/page errors', Array.isArray(errors) && errors.length === 0);
  const failed = checks.filter(([, ok]) => !ok).map(([n]) => n);
  console.log(JSON.stringify({ ok: failed.length === 0, checks, errors }, null, 2));
  if (failed.length) {
    console.error(`E2E failures: ${failed.join('; ')}`);
    process.exitCode = 1;
  }
  try {
    await browserSend('Browser.close');
  } catch (e) {}
}

let failed = false;
try {
  await run();
} catch (e) {
  failed = true;
  console.error('E2E error:', (e && e.stack) || e);
} finally {
  try {
    ws && ws.close();
  } catch (e) {}
  try {
    child.kill();
  } catch (e) {}
  try {
    server.close();
  } catch (e) {}
  await new Promise((r) => setTimeout(r, 300));
  try {
    rmSync(TMP, { recursive: true, force: true });
  } catch (e) {}
  if (failed) process.exitCode = 1;
}
