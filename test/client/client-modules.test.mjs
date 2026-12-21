// Client bundle structure + loader-contract regression tests.
// These tests assemble the client from src/client, execute it in a plain vm
// sandbox (no browser), and drive StudyApp through a minimal hooks harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildClientSource, listClientFragments } from '../../scripts/build-client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLIENT_FILE = path.join(ROOT, 'client.js');
const SRC_DIR = path.join(ROOT, 'src', 'client');
const clientSource = readFileSync(CLIENT_FILE, 'utf8');
const FRAGMENTS = listClientFragments();
const fragmentSource = (name) => readFileSync(path.join(SRC_DIR, name), 'utf8');
const lineCount = (text) => text.replace(/\n$/, '').split('\n').length;

// ---------------------------------------------------------------------------
// Build reproducibility + bundle shape
// ---------------------------------------------------------------------------

test('client.js is byte-identical to buildClientSource() and ends with a newline', async () => {
  const built = await buildClientSource();
  assert.equal(built, clientSource);
  assert.ok(clientSource.endsWith('\n'));
});

test('client.js parses as a classic browser script', () => {
  assert.doesNotThrow(() => new vm.Script(clientSource, { filename: 'client.js' }));
});

test('src/client holds focused non-trivial fragments and StudyApp stays a small container', () => {
  assert.ok(FRAGMENTS.length >= 12, 'expected many fragments, got ' + FRAGMENTS.length);
  for (const name of ['bundle-header.js', 'styles.js', 'lib/api.js', 'lib/markdown.js']) {
    assert.ok(FRAGMENTS.includes(name), 'missing fragment ' + name);
  }
  for (const name of FRAGMENTS) {
    const src = fragmentSource(name);
    assert.ok(lineCount(src) >= 8, name + ' is trivial (' + lineCount(src) + ' lines)');
    assert.ok(lineCount(src) <= 450, name + ' exceeds the 450-line budget (' + lineCount(src) + ')');
    // Fragments are factory-body slices (bundle-header opens the loader/factory and
    // panel-apply closes it), so they only parse when concatenated; the
    // whole-bundle parse test above is the syntax guard.
  }
  // Grouped subdirectories: lib/ (pure helpers), views/ (content views), settings/ (settings panes + router).
  for (const sub of ['lib', 'views', 'settings'])
    assert.ok(
      FRAGMENTS.some((n) => n.startsWith(sub + '/')),
      'no fragment under src/client/' + sub + '/'
    );
  // The CSS, API helpers and markdown helpers live in their own fragments.
  const css = fragmentSource('styles.js');
  assert.ok(css.includes('const CSS = `'));
  assert.ok(css.includes('.vg-root{'));
  const api = fragmentSource('lib/api.js');
  assert.ok(api.includes('async function apiGet') && api.includes('async function apiPost'));
  const md = fragmentSource('lib/markdown.js');
  assert.ok(md.includes('function renderInline') && md.includes('function Markdown'));
  // The old client/ folder is gone; the generated bundle is the root client.js.
  assert.equal(existsSync(path.join(ROOT, 'client', 'client.js')), false, 'legacy client/client.js must be removed');
  // StudyApp is a stateful container, not the place where views are declared.
  const appFragment = fragmentSource('study-app.js');
  assert.ok(lineCount(appFragment) <= 500, 'StudyApp fragment too large: ' + lineCount(appFragment));
  const start = clientSource.indexOf('function StudyApp()');
  const end = clientSource.indexOf('function PanelIcon', start);
  assert.ok(start > 0 && end > start, 'StudyApp and PanelIcon exist in the bundle');
  assert.ok(lineCount(clientSource.slice(start, end)) <= 500, 'StudyApp spans more than 500 lines');
  for (const view of ['viewOverview', 'viewSummary', 'viewNotes', 'viewMindmap', 'viewCards', 'viewQuiz', 'viewTranscript', 'viewAsk', 'viewProgress', 'viewSettings']) {
    assert.equal(appFragment.includes('function ' + view + '('), false, 'StudyApp fragment still declares ' + view);
  }
});

// ---------------------------------------------------------------------------
// Loader / plugin contract
// ---------------------------------------------------------------------------

function createReactStub(hooks) {
  const React = {
    Fragment: Symbol('react.fragment'),
    createElement(type, props, ...children) {
      const merged = { ...(props || {}) };
      if (children.length === 1) merged.children = children[0];
      else if (children.length > 1) merged.children = children;
      return { type, props: merged };
    },
  };
  for (const name of ['useState', 'useEffect', 'useRef', 'useCallback']) {
    React[name] = (...args) => {
      if (!hooks) throw new Error('hook ' + name + ' called outside the hooks harness');
      return hooks[name](...args);
    };
  }
  return React;
}

function loadClientModule(options = {}) {
  const defs = [];
  const styleNodes = [];
  const React = createReactStub(options.hooks || null);
  const document = {
    createElement(tag) {
      const el = {
        tag,
        attrs: {},
        textContent: '',
        appended: false,
        removed: false,
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        remove() {
          this.removed = true;
        },
      };
      styleNodes.push(el);
      return el;
    },
    head: {
      appendChild(el) {
        el.appended = true;
      },
    },
  };
  const fetch =
    options.fetch ||
    (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, value: [] }),
    }));
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(def) {
          defs.push(def);
        },
      },
      open() {},
      confirm: () => true,
    },
    document,
    navigator: { clipboard: { writeText: async () => {} } },
    fetch,
    alert() {},
    setInterval() {
      return 1;
    },
    clearInterval() {},
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
  };
  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' });
  assert.equal(defs.length, 1, 'ModuleLoader.load must be called exactly once');
  return { def: defs[0], React, document, styleNodes };
}

function createPlugin(def, React) {
  const plugin = def.factory((name) => {
    assert.equal(name, 'react', 'the client may only require react');
    return React;
  });
  return plugin;
}

test('loader contract: id, inject, apply and both slot registrations are unchanged', () => {
  const { def, React } = loadClientModule();
  assert.equal(def.id, 'dsh-vidglean');
  assert.equal(typeof def.factory, 'function');
  const plugin = createPlugin(def, React);
  assert.equal(Array.from(plugin.inject).join(','), 'slots', 'plugin.inject must be ["slots"]');
  assert.equal(plugin.inject.length, 1);
  assert.equal(typeof plugin.apply, 'function');

  const injects = [];
  const registers = [];
  const effects = [];
  plugin.apply({
    effect(fn, label) {
      effects.push({ fn, label });
    },
    slots: {
      inject(name, cb) {
        injects.push(name);
        return cb();
      },
      register(meta, comp) {
        registers.push({ meta, comp });
        return () => {};
      },
    },
  });

  assert.deepEqual(injects, ['sidebar.panellist', 'main']);
  assert.equal(registers.length, 2);

  const [sidebar, main] = registers;
  assert.deepEqual(Object.keys(sidebar.meta).sort(), ['id', 'label', 'name', 'order']);
  assert.equal(sidebar.meta.name, 'sidebar.panellist');
  assert.equal(sidebar.meta.id, 'dsh-vidglean');
  assert.equal(sidebar.meta.order, 30);
  assert.equal(typeof sidebar.meta.label, 'function');
  assert.equal(sidebar.meta.label(), '观笺');
  assert.equal(typeof sidebar.comp, 'function');
  const icon = sidebar.comp({ size: 20 });
  assert.equal(icon.type, 'svg');
  assert.equal(icon.props.width, 20);
  assert.equal(icon.props.height, 20);
  assert.equal(icon.props.children.length, 4);

  assert.deepEqual(Object.keys(main.meta).sort(), ['key', 'name']);
  assert.equal(main.meta.name, 'main');
  assert.equal(main.meta.key, 'dsh-vidglean');
  assert.equal(typeof main.comp, 'function');
  const page = main.comp();
  assert.equal(typeof page.type, 'function');
  assert.equal(page.type.name, 'StudyApp');

  assert.equal(effects.length, 1);
  assert.equal(effects[0].label, 'dsh-vidglean: styles');
});

test('apply injects one stylesheet and its cleanup removes it', () => {
  const { def, React, styleNodes } = loadClientModule();
  const plugin = createPlugin(def, React);
  let styleEffect = null;
  plugin.apply({
    effect(fn, label) {
      if (label === 'dsh-vidglean: styles') styleEffect = fn;
    },
    slots: {
      inject(_name, cb) {
        return cb();
      },
      register() {
        return () => {};
      },
    },
  });
  assert.equal(typeof styleEffect, 'function');
  const cleanup = styleEffect();
  assert.equal(styleNodes.length, 1);
  const el = styleNodes[0];
  assert.equal(el.tag, 'style');
  assert.equal(el.attrs['data-dsh-vidglean'], '1');
  assert.equal(el.appended, true);
  assert.ok(el.textContent.includes('.vg-root'));
  assert.equal(typeof cleanup, 'function');
  cleanup();
  assert.equal(el.removed, true);
});

// ---------------------------------------------------------------------------
// Minimal hooks harness + render smoke test for StudyApp
// ---------------------------------------------------------------------------

function createHooksHarness() {
  const hooks = [];
  const setters = [];
  let cursor = 0;
  let pendingEffects = [];
  let dirty = false;
  let cleanups = [];
  const api = {
    useState(initial) {
      const i = cursor++;
      if (!hooks[i]) hooks[i] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial };
      const slot = hooks[i];
      const set = (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next;
        if (!Object.is(value, slot.value)) {
          slot.value = value;
          dirty = true;
        }
      };
      setters[i] = set;
      return [slot.value, set];
    },
    useRef(initial) {
      const i = cursor++;
      if (!hooks[i]) hooks[i] = { kind: 'ref', current: initial };
      return hooks[i];
    },
    useCallback(fn) {
      cursor++;
      return fn;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      const prev = hooks[i];
      const same = prev && prev.deps && deps && prev.deps.length === deps.length && deps.every((d, j) => Object.is(d, prev.deps[j]));
      hooks[i] = { kind: 'effect', deps: deps || null, fn };
      if (!same) pendingEffects.push(fn);
    },
  };
  return {
    api,
    setters,
    render(Component) {
      cursor = 0;
      pendingEffects = [];
      dirty = false;
      const tree = Component();
      const effects = pendingEffects;
      pendingEffects = [];
      for (const fn of effects) {
        const cleanup = fn();
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      }
      return tree;
    },
    get dirty() {
      return dirty;
    },
    dispose() {
      for (const cleanup of cleanups) cleanup();
      cleanups = [];
    },
  };
}

// Hook slot indices are derived from the useState declarations in src/client/state.js,
// so inserting or reordering a state slot in the source cannot silently desync this map.
function deriveStateSlots() {
  const stateSrc = fragmentSource('state.js');
  return Object.fromEntries([...stateSrc.matchAll(/const \[(\w+), (\w+)\] = useState\(/g)].map((m, i) => [m[1], i]));
}
const ST = deriveStateSlots();
const STATE_SLOT_COUNT = Object.keys(ST).length;

test('state slot map is derived from state.js (37 useState slots, no hard-coded indices)', () => {
  assert.equal(STATE_SLOT_COUNT, 37, 'expected 37 useState slots in src/client/state.js');
  for (const name of ['status', 'library', 'current', 'tab', 'url', 'settings', 'qr']) {
    assert.equal(typeof ST[name], 'number', 'missing state slot ' + name);
  }
  assert.ok(ST.status < ST.library && ST.library < ST.current && ST.current < ST.tab);
});

const VIDEO = {
  meta: {
    id: 'v1',
    title: '示例视频',
    url: 'https://example.com/watch?v=1',
    author: '作者甲',
    duration: 125,
    pages: 2,
    page: 1,
    transcriptSource: '字幕',
    transcriptChars: 120,
    summary: true,
    notes: true,
    cardCount: 2,
    tags: ['tagA', 'tagB'],
    favorite: false,
    files: { mp4: '/tmp/v1.mp4' },
    desc: '示例简介',
  },
  summary: { text: '## 总结\n\n- 要点一\n- 要点二 [00:05]\n\n| 列 | 值 |\n| --- | --- |\n| a | b |' },
  notes: {
    title: '笔记',
    overview: '概述',
    chapters: [{ start: 0, title: '第一章', summary: '章概述', points: [{ title: '要点', detail: '细节 [00:05]', evidence: [{ t: 5, quote: '引用' }] }] }],
    concepts: [{ term: '概念', meaning: '含义', t: 5 }],
    formulas: [{ name: '公式', value: 'a=b', note: '注', t: 6 }],
    tips: ['提示'],
    takeaways: ['收获'],
  },
  cards: [{ q: '问题一', a: '答案一', t: 10, tag: '标签' }],
  quiz: [{ q: '题目一', options: ['A. 选项一', 'B. 选项二'], answer: 'A', explain: '解析', t: 12 }],
  transcript: { segments: [{ start: 0, text: '转写文本' }] },
  chat: [{ q: '问', a: '答', citations: [{ t: 1, text: '依据' }] }],
};

const LIBRARY = [
  {
    id: 'v1',
    title: '示例视频',
    platform: 'bilibili',
    author: '作者甲',
    duration: 125,
    transcriptSource: '字幕',
    hasSummary: true,
    hasNotes: true,
    tags: ['tagA', 'tagB'],
    favorite: false,
  },
  {
    id: 'v2',
    title: '英语视频',
    platform: 'youtube',
    author: 'Author B',
    duration: 61,
    transcriptSource: '自动字幕',
    hasSummary: true,
    hasNotes: false,
    tags: ['tagB'],
    favorite: true,
  },
  { id: 'v3', title: '其他站点视频', platform: 'generic', author: 'Author C', duration: 5, transcriptSource: '', hasSummary: false, hasNotes: false, error: 'failed' },
];

const ACCOUNT = {
  bilibili: { loggedIn: true, uname: '测试用户', mid: 7, level: 5 },
  youtube: { cookies: { configured: true, bytes: 2048 } },
};

const STATUS = {
  version: '0.1.1',
  settings: { hasCookie: true, hasYoutubeCookies: true, youtubeProxy: '', youtubeMaxHeight: 720, asrModel: 'small', language: 'zh', keepMedia: true },
  account: { bilibili: { loggedIn: true, title: '测试用户' }, youtube: { cookiesOk: true, title: '已配置' } },
  env: {
    dataRoot: 'C:/data',
    ffmpeg: { ok: true, version: '6' },
    asr: { ok: true, engine: 'sherpa-onnx-whisper', model: 'small', modelReady: true, native: true },
    ytDlp: { ok: true, version: '2026.12.12' },
    qrcode: { ok: true, engine: 'uqr' },
    youtube: { proxy: 'http://127.0.0.1:7890', proxyConfigured: true, cookies: true },
    cookie: true,
  },
  model: { provider: 'provider', model: 'model' },
};

const STORAGE = {
  dataRoot: 'C:/data',
  totalBytes: 5242880,
  parts: { library: { files: 3, bytes: 1024 }, models: { files: 1, bytes: 4096 } },
  libraryCount: 3,
  settingsFile: 'settings.json',
  settingsExists: true,
  settingsBytes: 128,
};

function createFetchStub() {
  const calls = [];
  const fetch = async (url, init) => {
    const u = String(url);
    const method = (init && init.method) || 'GET';
    calls.push({ url: u, method });
    let value = {};
    if (u.startsWith('api/vidglean/status')) value = STATUS;
    else if (u === 'api/vidglean/library') value = LIBRARY;
    else if (u === 'api/vidglean/account') value = ACCOUNT;
    else if (u === 'api/vidglean/storage') value = STORAGE;
    else if (u.startsWith('api/vidglean/video?id=')) value = VIDEO;
    else if (u.startsWith('api/vidglean/search')) value = [{ id: 'v1', title: '示例视频', snippet: '命中片段' }];
    else if (u === 'api/vidglean/video-tags') value = { tags: ['tagA'], favorite: true };
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
  };
  fetch.calls = calls;
  return fetch;
}

function createAppHarness() {
  const hooks = createHooksHarness();
  const fetch = createFetchStub();
  const { def, React } = loadClientModule({ hooks: hooks.api, fetch });
  const plugin = createPlugin(def, React);
  let main = null;
  plugin.apply({
    effect() {},
    slots: {
      inject(_name, cb) {
        return cb();
      },
      register(meta, comp) {
        if (meta.name === 'main') main = comp;
        return () => {};
      },
    },
  });
  const App = main().type;
  const textOf = (tree) => {
    const parts = [];
    const visit = (node) => {
      if (node === null || node === undefined || typeof node === 'boolean') return;
      if (typeof node === 'string' || typeof node === 'number') {
        parts.push(String(node));
        return;
      }
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
        return;
      }
      if (typeof node.type === 'function') {
        visit(node.type(node.props));
        return;
      }
      if (node.props) {
        for (const [key, value] of Object.entries(node.props)) {
          if (key === 'children') continue;
          if (typeof value === 'string' || typeof value === 'number') parts.push(String(value));
        }
      }
      visit(node.props && node.props.children);
    };
    visit(tree);
    return parts.join(' ');
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  async function render() {
    let tree = hooks.render(App);
    await flush();
    for (let i = 0; i < 4 && hooks.dirty; i++) {
      tree = hooks.render(App);
      await flush();
    }
    return textOf(tree);
  }
  return {
    hooks,
    set(name, value) {
      hooks.setters[ST[name]](value);
    },
    render,
  };
}

test('StudyApp renders every study view and settings pane without runtime errors', async () => {
  const app = createAppHarness();
  let text = await app.render();
  assert.ok(text.includes('我的资料库（3）'), 'library loaded into the sidebar');
  assert.ok(text.includes('示例视频') && text.includes('英语视频') && text.includes('其他站点视频'));
  assert.ok(text.includes('把 B 站或 YouTube 视频变成可学习、可复习的笔记。'), 'empty state renders when no video is selected');

  app.set('current', VIDEO);

  app.set('tab', 'overview');
  text = await app.render();
  assert.ok(text.includes('开始学习'));
  assert.ok(text.includes('重做总结'));
  assert.ok(text.includes('文件目录：/tmp/v1.mp4'));
  assert.ok(text.includes('示例简介'));
  assert.ok(text.includes('☆ 收藏'));

  app.set('tab', 'summary');
  text = await app.render();
  assert.ok(text.includes('要点一') && text.includes('要点二'), 'markdown summary renders');

  app.set('tab', 'notes');
  text = await app.render();
  for (const expected of ['第一章', '关键概念', '关键数字 / 公式 / 参数', '易错点与提醒', '核心收获']) {
    assert.ok(text.includes(expected), 'notes view should render ' + expected);
  }

  app.set('tab', 'mindmap');
  text = await app.render();
  assert.ok(text.includes('🎯 笔记'));
  assert.ok(text.includes('第一章'));

  app.set('tab', 'cards');
  text = await app.render();
  assert.ok(text.includes('点击显示答案'));
  app.set('flashOpen', { 0: true });
  text = await app.render();
  assert.ok(text.includes('答案一'));
  assert.ok(text.includes('[00:10] 回看'));

  app.set('tab', 'quiz');
  text = await app.render();
  assert.ok(text.includes('看答案'));
  app.set('quizShow', { 0: 'A' });
  text = await app.render();
  assert.ok(text.includes('答案：') && text.includes('解析：'));
  assert.ok(text.includes('选项一'));

  app.set('tab', 'transcript');
  text = await app.render();
  assert.ok(text.includes('转写文本'));
  assert.ok(text.includes('来源：字幕'));

  app.set('tab', 'ask');
  text = await app.render();
  assert.ok(text.includes('依据片段（1）'));
  assert.ok(text.includes('针对这个视频提问...'));

  app.set('tab', 'progress');
  text = await app.render();
  assert.ok(text.includes('当前没有运行中的任务'));
  app.set('busy', '学习中...');
  app.set('activeJobId', 'job-1');
  app.set('logs', ['提交任务...', '转写中']);
  text = await app.render();
  assert.ok(text.includes('取消任务'));
  assert.ok(text.includes('转写中'));

  app.set('tab', 'overview');
  app.set('busy', '');
  app.set('activeJobId', '');
  app.set('logs', []);
  app.set('flashOpen', {});
  app.set('quizShow', {});

  // Library filters and full-text search hits.
  app.set('libFilter', 'youtube');
  text = await app.render();
  assert.ok(text.includes('显示 1 / 共 3 条'));
  assert.ok(text.includes('英语视频') && !text.includes('其他站点视频'));
  app.set('libFilter', 'all');
  app.set('kbSearchHits', [{ id: 'v1', title: '示例视频', snippet: '命中片段' }]);
  app.set('kbSearchQ', '关键词');
  text = await app.render();
  assert.ok(text.includes('全库正文搜索「关键词」：1 条命中'));
  assert.ok(text.includes('命中片段'));
  app.set('kbSearchHits', null);
  app.set('kbSearchQ', '');

  // Partial failure banner + header banners.
  app.set('partial', { id: 'v1', fails: [{ key: 'summaryError', label: 'AI 总结' }] });
  text = await app.render();
  assert.ok(text.includes('部分内容没有生成成功：AI 总结'));
  assert.ok(text.includes('重试失败项'));
  app.set('partial', null);
  app.set('error', '出错了');
  text = await app.render();
  assert.ok(text.includes('出错了'));
  app.set('error', '');
  app.set('packMsg', '已生成只读知识包');
  text = await app.render();
  assert.ok(text.includes('已生成只读知识包'));

  // Settings: four panes, plus the Bilibili QR panel branch. In the real app
  // openSettings() loads account/storage before switching tabs; seed both.
  app.set('account', ACCOUNT);
  app.set('storage', STORAGE);
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  text = await app.render();
  assert.ok(text.includes('B 站设置'));
  assert.ok(text.includes('扫码登录 B 站'));
  assert.ok(text.includes('手动填写 SESSDATA'));
  assert.ok(text.includes('已登录：测试用户 · Lv5'));
  app.set('qr', { dataUrl: 'data:image/png;base64,AAAA', url: '' });
  app.set('qrMsg', '请用 B 站 App 扫码');
  app.set('qrLeft', 90);
  text = await app.render();
  assert.ok(text.includes('用 B 站手机 App 扫码并确认登录'));
  assert.ok(text.includes('剩余 1 分 30 秒'));
  app.set('qr', null);
  app.set('qrMsg', '');
  app.set('qrLeft', 0);

  app.set('settingsTab', 'youtube');
  text = await app.render();
  assert.ok(text.includes('YouTube 设置'));
  assert.ok(text.includes('方式 1：导入 cookies.txt 文件'));
  assert.ok(text.includes('清除 YouTube cookies'));
  assert.ok(text.includes('已配置 YouTube cookies'));

  app.set('settingsTab', 'transcribe');
  text = await app.render();
  assert.ok(text.includes('转写与模型设置'));
  assert.ok(text.includes('语音转写模型'));
  assert.ok(text.includes('当前 AI 模型'));

  app.set('settingsTab', 'storage');
  text = await app.render();
  assert.ok(text.includes('存储与依赖'));
  assert.ok(text.includes('数据目录'));
  assert.ok(text.includes('本机依赖自检'));
  assert.ok(text.includes('关于本插件'));
  assert.ok(text.includes('5.0 MB'));

  app.hooks.dispose();
});
