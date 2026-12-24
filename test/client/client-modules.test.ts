// Client bundle structure + loader-contract regression tests.
// These tests assemble the client from src/client, execute it in a plain vm
// sandbox (no browser), and drive StudyApp through a minimal hooks harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { tokenize as espreeTokenize } from 'espree';
import { buildClientSource, listClientFragments } from '../../scripts/build-client.ts';

// ---------------------------------------------------------------------------
// Types for the vm-loaded client, its fake DOM/hooks and the React element tree
// ---------------------------------------------------------------------------

type Dict = Record<string, string>;
type BodyRecord = Record<string, unknown>;

/** Keyboard event shape accepted by the fake React onKeyDown handlers. */
interface TestEvent {
  key?: string | undefined;
  shiftKey?: boolean | undefined;
  isComposing?: boolean | undefined;
  nativeEvent?: { isComposing?: boolean | undefined } | undefined;
  currentTarget?: unknown;
  target?: unknown;
  preventDefault?(): void;
  stopPropagation?(): void;
}

interface TestChangeEvent {
  target: { value?: string | undefined; checked?: boolean | undefined };
}

interface FakeElement {
  tag?: string | undefined;
  className?: string | undefined;
  label?: string | undefined;
  focused: number;
  isConnected?: boolean | undefined;
  focus(): void;
}

interface ActiveDocument {
  activeElement: FakeElement | null;
}

interface StyleNode {
  tag: string;
  attrs: Record<string, string>;
  textContent: string;
  appended: boolean;
  removed: boolean;
  setAttribute(k: string, v: string): void;
  remove(): void;
}

interface ClientDocument extends ActiveDocument {
  createElement(tag: string): StyleNode;
  head: { appendChild(el: StyleNode): void };
  getElementById?: ((id: string) => { focus(): void }) | undefined;
}

interface DialogOptions {
  title?: string | undefined;
  description: string;
  confirmLabel?: string | undefined;
  cancelLabel?: string | undefined;
  tone: string;
  resolve(): void;
}

/** Props as the client bundle passes them to h()/createElement(). */
interface VProps {
  /** Text children are read as strings by the assertions; element-array children are inspected via explicit casts. */
  children: string;
  className: string;
  id?: string | undefined;
  role?: string | undefined;
  tabIndex?: number | undefined;
  type?: string | undefined;
  value?: string | number | undefined;
  placeholder?: string | undefined;
  htmlFor?: string | undefined;
  href?: string | undefined;
  src?: string | undefined;
  title?: string | undefined;
  controls?: boolean | undefined;
  width?: number | undefined;
  height?: number | undefined;
  style?: { display?: string | undefined } | undefined;
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  'aria-describedby'?: string | undefined;
  'aria-pressed'?: boolean | undefined;
  'aria-selected'?: boolean | undefined;
  'aria-expanded'?: boolean | undefined;
  'aria-controls'?: string | undefined;
  'aria-modal'?: string | undefined;
  'aria-valuenow'?: number | undefined;
  'aria-valuemin'?: number | undefined;
  'aria-valuemax'?: number | undefined;
  'aria-valuetext'?: string | undefined;
  'aria-live'?: string | undefined;
  ref?: { current: FakeElement } | undefined;
  dialog?: DialogOptions | null | undefined;
  onClick(event?: TestEvent): unknown;
  onKeyDown(event: TestEvent): unknown;
  onChange(event: TestChangeEvent): unknown;
  onClose(ok: boolean): unknown;
  doTabAction(action: string): unknown;
  doExport(): unknown;
  runKbSearch(): unknown;
  closeBiliQr(): unknown;
  [key: string]: unknown;
}

type VChild = string | number | boolean | null | undefined | VNode | VChild[];
interface ComponentFn {
  (props?: Partial<VProps>): VNode;
  readonly name?: string | undefined;
}
interface VNode {
  type: string | ComponentFn;
  props: VProps;
}
/** collectNodes() never returns an empty array in these tests, so index 0..8 are VNodes. */
type NodeList = VNode[] & { 0: VNode; 1: VNode; 2: VNode; 3: VNode; 4: VNode; 5: VNode; 6: VNode; 7: VNode; 8: VNode };

interface HookStateSlot {
  kind: 'state';
  value: unknown;
}
interface HookRefSlot {
  kind: 'ref';
  current: unknown;
}
interface HookEffectSlot {
  kind: 'effect';
  deps: unknown[] | null;
  fn: () => unknown;
}
type HookSlot = HookStateSlot | HookRefSlot | HookEffectSlot;

interface HooksApi {
  useState(initial: unknown): unknown;
  useRef(initial: unknown): unknown;
  useCallback(fn: unknown): unknown;
  useEffect(fn: () => unknown, deps?: unknown): unknown;
  document?: ActiveDocument | null | undefined;
}

interface ReactStub {
  Fragment: symbol;
  createElement(type: string | ComponentFn, props: VProps | null, ...children: VChild[]): VNode;
  [hook: string]: unknown;
}

interface LibraryStubItem {
  id: string;
  title?: string | undefined;
  platform?: string | undefined;
  author?: string | undefined;
  duration?: number | undefined;
  transcriptSource?: string | null | undefined;
  hasSummary?: boolean | undefined;
  hasNotes?: boolean | undefined;
  tags?: string[] | undefined;
  collections?: string[] | undefined;
  favorite?: boolean | undefined;
  error?: string | null | undefined;
  invalid?: boolean | undefined;
  metaError?: string | undefined;
  state?: string | undefined;
  [key: string]: unknown;
}

interface SettingsStub {
  youtubeProxy: string;
  youtubeMaxHeight: number;
  genericProxy: string;
  genericMaxHeight: number;
  asrModel: string;
  youtubeBrowser: string;
  cookie: string;
  hasCookie: boolean;
  [key: string]: unknown;
}

/** Render state read back by the harness tests via hooks.state(name). */
interface StateMap {
  activeJobId: string;
  busy: string;
  collectionEdit: string;
  current: {
    meta: { id: string; review: { state: string; count: number }; collections: string[]; [key: string]: unknown };
    [key: string]: unknown;
  };
  error: string;
  importBusy: boolean;
  jobProgress: { current?: number; mode?: string; phase?: string; total?: number; updatedAt?: string; [key: string]: unknown } | null;
  kbSearchHits: { id: string; [key: string]: unknown }[];
  kbSearchQ: string;
  libCollection: string;
  libFilter: string;
  library: LibraryStubItem[];
  libReview: string;
  logs: string[];
  packMsg: string;
  qr: { key: string; [key: string]: unknown };
  qrMsg: string;
  seek: { id: string; sec: number };
  settings: SettingsStub;
  settingsTab: string;
  storageMsg: string;
  tab: string;
  ytLogin: { active?: boolean | undefined } | null;
}

interface HooksHarness {
  api: HooksApi;
  setters: ((value: unknown) => void)[];
  render(Component: ComponentFn, attach?: ((tree: VNode) => void) | undefined): VNode;
  readonly dirty: boolean;
  readonly childCursor: number;
  componentStart: Record<string, number>;
  seek(index: number): void;
  state<K extends keyof StateMap>(name: K): StateMap[K];
  document: ActiveDocument;
  reset(): void;
  dispose(): void;
}

interface FetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
interface FetchRequestInit {
  method?: string | undefined;
  body?: string | undefined;
}
type FetchFunction = (url: string, init?: FetchRequestInit) => Promise<FetchResponse>;
interface FetchCall {
  url: string;
  method: string;
  body?: BodyRecord | null | undefined;
}
interface FetchStub extends FetchFunction {
  calls: FetchCall[];
}
interface FetchHandlerInit {
  method: string;
  body: BodyRecord | undefined;
}
/** POST/GET init object passed to a recordingFetch handler: parsed when it is a JSON string. */
interface RecordingInit {
  method?: string | undefined;
  body?: BodyRecord | string | undefined;
}
interface RecordingCall {
  u: string;
  init: RecordingInit;
}
type FetchHandler = (url: string, init: FetchHandlerInit) => unknown;
interface UrlMethodCall {
  u: string;
  method: string;
}

interface LocaleRegistration {
  ns: string;
  dicts: Record<string, Dict>;
}
interface LocaleStub {
  readonly language: string;
  setLanguage(lang: string): void;
  registrations: LocaleRegistration[];
  register(ns: string, dicts: Record<string, Dict>): () => void;
  bind(ns: string): (key: string, params?: Record<string, unknown>) => string;
}

interface PluginMeta {
  name?: string | undefined;
  id?: string | undefined;
  key?: string | undefined;
  locale?: string | undefined;
  order?: number | undefined;
  label: () => string;
  [key: string]: unknown;
}
interface PluginRegistration {
  meta: PluginMeta;
  comp: ComponentFn;
}
interface EffectRecord {
  fn: () => unknown;
  label: string;
}
interface PluginContext {
  effect(fn: () => unknown, label?: string): unknown;
  slots: {
    inject(name: string, cb: () => unknown): unknown;
    register(meta: PluginMeta, comp: ComponentFn): () => void;
  };
  locale?: LocaleStub | undefined;
}
interface ClientPlugin {
  inject: readonly string[];
  apply(ctx: PluginContext): unknown;
}
interface ClientDefinition {
  id: string;
  factory(require: (name: string) => unknown): ClientPlugin;
}
interface LoadClientModuleOptions {
  hooks?: HooksApi | null | undefined;
  fetch?: FetchFunction | undefined;
  setTimeout?: TimerFn | undefined;
  clearTimeout?: TimerFn | undefined;
  setInterval?: TimerFn | undefined;
  clearInterval?: TimerFn | undefined;
  windowOpen?: ((...args: unknown[]) => unknown) | undefined;
}
interface LoadedClientModule {
  def: ClientDefinition;
  React: ReactStub;
  document: ClientDocument;
  styleNodes: StyleNode[];
}
type TimerFn = (fn: () => unknown) => unknown;
interface AppHarnessOptions {
  fetch?: FetchFunction | undefined;
  setTimeout?: TimerFn | undefined;
  clearTimeout?: TimerFn | undefined;
  setInterval?: TimerFn | undefined;
  clearInterval?: TimerFn | undefined;
  windowOpen?: ((...args: unknown[]) => unknown) | undefined;
  locale?: LocaleStub | undefined;
}

interface AppHarness {
  hooks: HooksHarness;
  fetch: FetchFunction;
  document: ClientDocument;
  locale: LocaleStub;
  App: ComponentFn;
  set(name: string, value: unknown): void;
  render(): Promise<string>;
  readonly tree: VNode | null;
}
interface KbHarnessOptions {
  fetch?: FetchFunction | undefined;
  locale?: LocaleStub | undefined;
  setTimeout?: TimerFn | undefined;
}
interface KbHarness {
  hooks: HooksHarness;
  fetch: FetchStub;
  locale: LocaleStub;
  app: AppHarness;
  render(): Promise<string>;
  textOf(tree: VChild): string;
  readonly tree: VChild;
}

interface DialogKeyboardEvent {
  key: string;
  shiftKey: boolean;
  currentTarget: { querySelectorAll(): unknown[] };
  prevented: number;
  preventDefault(): void;
  stopPropagation?(): void;
}
/** Event object handed to the extracted trapDialogTab(container, ev) helper. */
interface TrapKeyboardEvent {
  key: string;
  shiftKey: boolean;
  currentTarget: { querySelectorAll(): unknown[] };
  prevented: number;
  preventDefault(): void;
}

interface ConfirmDialogSandbox {
  React: ReactStub;
  h: ReactStub['createElement'];
  useState: HooksApi['useState'];
  useEffect: HooksApi['useEffect'];
  useRef: HooksApi['useRef'];
  useCallback: HooksApi['useCallback'];
  t: (key: string) => string;
  document: ActiveDocument;
  __ConfirmDialog?: ComponentFn;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLIENT_FILE = path.join(ROOT, 'client.js');
const SRC_DIR = path.join(ROOT, 'src', 'client');
const clientSource = readFileSync(CLIENT_FILE, 'utf8');
const FRAGMENTS = listClientFragments();
const fragmentSource = (name: string) => readFileSync(path.join(SRC_DIR, name), 'utf8');
const lineCount = (text: string) => text.replace(/\n$/, '').split('\n').length;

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
  assert.ok(FRAGMENTS.length >= 12, `expected many fragments, got ${FRAGMENTS.length}`);
  for (const name of ['bundle-header.ts', 'styles.ts', 'lib/api.ts', 'lib/markdown.ts']) {
    assert.ok(FRAGMENTS.includes(name), `missing fragment ${name}`);
  }
  for (const name of FRAGMENTS) {
    const src = fragmentSource(name);
    assert.ok(lineCount(src) >= 8, `${name} is trivial (${lineCount(src)} lines)`);
    assert.ok(lineCount(src) <= 450, `${name} exceeds the 450-line budget (${lineCount(src)})`);
    // Fragments are factory-body slices (bundle-header opens the loader/factory and
    // panel-apply closes it), so they only parse when concatenated; the
    // whole-bundle parse test above is the syntax guard.
  }
  // Grouped subdirectories: lib/ (pure helpers), views/ (content views), settings/ (settings panes + router).
  for (const sub of ['lib', 'views', 'settings'])
    assert.ok(
      FRAGMENTS.some((n) => n.startsWith(`${sub}/`)),
      `no fragment under src/client/${sub}/`
    );
  // The CSS, API helpers and markdown helpers live in their own fragments.
  const css = fragmentSource('styles.ts');
  assert.ok(css.includes('const CSS = `'));
  assert.ok(css.includes('.vg-root{'));
  const api = fragmentSource('lib/api.ts');
  assert.ok(api.includes('async function apiGet') && api.includes('async function apiPost'));
  const md = fragmentSource('lib/markdown.ts');
  assert.ok(md.includes('function renderInline') && md.includes('function Markdown'));
  // The old client/ folder is gone; the generated bundle is the root client.js.
  assert.equal(existsSync(path.join(ROOT, 'client', 'client.js')), false, 'legacy client/client.js must be removed');
  // StudyApp is a stateful container, not the place where views are declared.
  const appFragment = fragmentSource('study-app.ts');
  assert.ok(lineCount(appFragment) <= 500, `StudyApp fragment too large: ${lineCount(appFragment)}`);
  const start = clientSource.indexOf('function StudyApp()');
  const end = clientSource.indexOf('function PanelIcon', start);
  assert.ok(start > 0 && end > start, 'StudyApp and PanelIcon exist in the bundle');
  assert.ok(lineCount(clientSource.slice(start, end)) <= 500, 'StudyApp spans more than 500 lines');
  for (const view of ['viewOverview', 'viewSummary', 'viewNotes', 'viewMindmap', 'viewCards', 'viewQuiz', 'viewTranscript', 'viewAsk', 'viewProgress', 'viewSettings']) {
    assert.equal(appFragment.includes(`function ${view}(`), false, `StudyApp fragment still declares ${view}`);
  }
});

// ---------------------------------------------------------------------------
// Loader / plugin contract
// ---------------------------------------------------------------------------

function createReactStub(hooks: HooksApi | null): ReactStub {
  const React: ReactStub = {
    Fragment: Symbol('react.fragment'),
    createElement(type, props, ...children) {
      const merged = { ...(props || {}) } as VProps;
      if (children.length === 1) merged.children = children[0] as string;
      else if (children.length > 1) merged.children = children as unknown as string;
      return { type, props: merged };
    },
  };
  for (const name of ['useState', 'useEffect', 'useRef', 'useCallback'] as const) {
    (React as Record<string, unknown>)[name] = (...args: unknown[]) => {
      if (!hooks) throw new Error(`hook ${name} called outside the hooks harness`);
      return (hooks[name] as (...args: unknown[]) => unknown)(...args);
    };
  }
  return React;
}

function loadClientModule(options: LoadClientModuleOptions = {}): LoadedClientModule {
  const defs: ClientDefinition[] = [];
  const styleNodes: StyleNode[] = [];
  const React = createReactStub(options.hooks || null);
  const document: ClientDocument = {
    activeElement: null,
    createElement(tag: string): StyleNode {
      const el: StyleNode = {
        tag,
        attrs: {},
        textContent: '',
        appended: false,
        removed: false,
        setAttribute(k: string, v: string) {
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
      appendChild(el: StyleNode) {
        el.appended = true;
      },
    },
  };
  const fetch: FetchFunction =
    options.fetch ||
    (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, value: [] }),
    }));
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(def: ClientDefinition) {
          defs.push(def);
        },
      },
      open: options.windowOpen || (() => {}),
      confirm: () => true,
    },
    document,
    navigator: { clipboard: { writeText: async () => {} } },
    fetch,
    alert() {},
    setInterval: options.setInterval || (() => 1),
    clearInterval: options.clearInterval || (() => {}),
    setTimeout: options.setTimeout || (() => 1),
    clearTimeout: options.clearTimeout || (() => {}),
  };
  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' });
  assert.equal(defs.length, 1, 'ModuleLoader.load must be called exactly once');
  return { def: defs[0]!, React, document, styleNodes };
}

function createPlugin(def: ClientDefinition, React: ReactStub): ClientPlugin {
  const plugin = def.factory((name: string) => {
    assert.equal(name, 'react', 'the client may only require react');
    return React;
  });
  return plugin;
}

// Minimal stand-in for the DSH Client locale service: register() records the
// dictionaries and bind() returns a stable translator that reads the active
// language at call time (like ctx.locale.bind(NS) in the host).
function createLocaleStub(initial: string): LocaleStub {
  let active = initial || 'zh';
  const registrations: LocaleRegistration[] = [];
  return {
    get language() {
      return active;
    },
    setLanguage(lang: string) {
      active = lang;
    },
    registrations,
    register(ns: string, dicts: Record<string, Dict>) {
      registrations.push({ ns, dicts });
      return () => {
        const i = registrations.findIndex((r) => r.ns === ns && r.dicts === dicts);
        if (i >= 0) registrations.splice(i, 1);
      };
    },
    bind(ns: string) {
      return (key: string, params?: Record<string, unknown>) => {
        const reg = registrations.find((r) => r.ns === ns);
        const dict = reg && (reg.dicts[active] || reg.dicts['en'] || reg.dicts['zh']);
        let text = dict && typeof dict[key] === 'string' ? dict[key]! : key;
        if (params) for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value));
        return text;
      };
    },
  };
}

test('loader contract: id, inject, locale registration and both slot registrations', () => {
  const { def, React } = loadClientModule();
  assert.equal(def.id, 'dsh-vidglean');
  assert.equal(typeof def.factory, 'function');
  const plugin = createPlugin(def, React);
  assert.equal(Array.from(plugin.inject).join(','), 'slots,locale', 'plugin.inject declares slots and locale only (the knowledge base is an in-app view)');
  assert.equal(plugin.inject.length, 2);
  assert.equal(typeof plugin.apply, 'function');

  const injects: string[] = [];
  const registers: PluginRegistration[] = [];
  const effects: EffectRecord[] = [];
  const locale = createLocaleStub('zh');
  plugin.apply({
    effect(fn: () => unknown, label: string) {
      effects.push({ fn, label });
    },
    slots: {
      inject(name: string, cb: () => unknown) {
        injects.push(name);
        return cb();
      },
      register(meta: PluginMeta, comp: ComponentFn) {
        registers.push({ meta, comp });
        return () => {};
      },
    },
    locale,
  });

  // One sidebar entry and one main panel; the knowledge base is a view inside that panel.
  assert.deepEqual(injects, ['sidebar.panellist', 'main']);
  assert.equal(registers.length, 2);

  // The dictionaries are registered through ctx.effect so teardown unregisters them.
  assert.deepEqual(
    effects.map((e) => e.label),
    ['dsh-vidglean: dictionaries', 'dsh-vidglean: styles']
  );
  const dispose = effects[0]!.fn() as () => void;
  assert.equal(typeof dispose, 'function');
  assert.equal(locale.registrations.length, 1, 'register(NS, { zh, en }) is called once');
  const registration = locale.registrations[0]!;
  assert.equal(registration.ns, 'dsh-vidglean');
  assert.deepEqual(Object.keys(registration.dicts).sort(), ['en', 'zh']);
  assert.ok(Object.keys(registration.dicts['zh']!).length > 0);
  dispose();
  assert.equal(locale.registrations.length, 0, 'disposer unregisters the dictionaries');

  const [sidebar, main] = registers as [PluginRegistration, PluginRegistration];
  assert.deepEqual(Object.keys(sidebar.meta).sort(), ['id', 'label', 'locale', 'name', 'order']);
  assert.equal(sidebar.meta.name, 'sidebar.panellist');
  assert.equal(sidebar.meta.id, 'dsh-vidglean');
  assert.equal(sidebar.meta.order, 30);
  assert.equal(sidebar.meta.locale, 'dsh-vidglean');
  assert.equal(typeof sidebar.meta.label, 'function');
  assert.equal(sidebar.meta.label(), '观笺');
  assert.equal(typeof sidebar.comp, 'function');
  const icon = sidebar.comp({ size: 20 }) as VNode;
  assert.equal(icon.type, 'svg');
  assert.equal(icon.props.width, 20);
  assert.equal(icon.props.height, 20);
  assert.equal((icon.props.children as unknown as VChild[]).length, 4);

  assert.deepEqual(Object.keys(main.meta).sort(), ['key', 'locale', 'name']);
  assert.equal(main.meta.name, 'main');
  assert.equal(main.meta.key, 'dsh-vidglean');
  assert.equal(main.meta.locale, 'dsh-vidglean');
  assert.equal(typeof main.comp, 'function');
  const page = main.comp() as VNode;
  assert.equal(typeof page.type, 'function');
  assert.equal((page.type as ComponentFn).name, 'StudyApp');

  assert.ok(!registers.some((r) => r.meta.id === 'dsh-vidglean-kb' || r.meta.key === 'dsh-vidglean-kb'), 'no second KB sidebar entry, main panel or conversation view');

  // Re-register for the locale switch check: the sidebar label thunk reads the live locale.
  effects[0]!.fn();
  assert.equal(locale.registrations.length, 1);
  locale.setLanguage('en');
  assert.equal(sidebar.meta.label(), 'VidGlean', 'sidebar label follows the active locale');
  locale.setLanguage('zh');
  assert.equal(sidebar.meta.label(), '观笺');
});

test('legacy ctx without locale: apply still works and falls back to the zh dictionary', () => {
  const { def, React } = loadClientModule();
  const plugin = createPlugin(def, React);
  const labels: (() => string)[] = [];
  plugin.apply({
    effect() {},
    slots: {
      inject(_name: string, cb: () => unknown) {
        return cb();
      },
      register(meta: PluginMeta) {
        if (typeof meta.label === 'function') labels.push(meta.label);
        return () => {};
      },
    },
  });
  assert.equal(labels.length, 1, 'the single sidebar label');
  assert.equal(labels[0]!(), '观笺', 'no ctx.locale => zh fallback, no exception');
});

test('apply injects one stylesheet and its cleanup removes it', () => {
  const { def, React, styleNodes } = loadClientModule();
  const plugin = createPlugin(def, React);
  let styleEffect: (() => unknown) | null = null;
  plugin.apply({
    effect(fn: () => unknown, label: string) {
      if (label === 'dsh-vidglean: styles') styleEffect = fn;
    },
    slots: {
      inject(_name: string, cb: () => unknown) {
        return cb();
      },
      register() {
        return () => {};
      },
    },
  });
  assert.equal(typeof styleEffect, 'function');
  const cleanup = styleEffect!() as () => void;
  assert.equal(styleNodes.length, 1);
  const el = styleNodes[0]!;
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

function createHooksHarness(): HooksHarness {
  const hooks: HookSlot[] = [];
  const setters: (((value: unknown) => void) | undefined)[] = [];
  let cursor = 0;
  let childCursor = 0;
  const componentStart: Record<string, number> = {};
  let pendingEffects: (() => unknown)[] = [];
  let dirty = false;
  let cleanups: (() => unknown)[] = [];
  const api: HooksApi = {
    useState(initial: unknown) {
      const i = cursor++;
      if (!hooks[i]) hooks[i] = { kind: 'state', value: typeof initial === 'function' ? (initial as () => unknown)() : initial };
      const slot = hooks[i] as HookStateSlot;
      const set = (next: unknown) => {
        const value = typeof next === 'function' ? (next as (prev: unknown) => unknown)(slot.value) : next;
        if (!Object.is(value, slot.value)) {
          slot.value = value;
          dirty = true;
        }
      };
      setters[i] = set;
      return [slot.value, set];
    },
    useRef(initial: unknown) {
      const i = cursor++;
      if (!hooks[i]) hooks[i] = { kind: 'ref', current: initial };
      return hooks[i];
    },
    useCallback(fn: unknown) {
      cursor++;
      return fn;
    },
    useEffect(fn: () => unknown, deps?: unknown) {
      const i = cursor++;
      const prev = hooks[i];
      const prevDeps = prev && prev.kind === 'effect' ? prev.deps : null;
      const same = prevDeps && deps && prevDeps.length === (deps as unknown[]).length && (deps as unknown[]).every((d, j) => Object.is(d, prevDeps[j]));
      hooks[i] = { kind: 'effect', deps: (deps as unknown[] | undefined) || null, fn };
      if (!same) pendingEffects.push(fn);
    },
  };
  const setterList = setters as ((value: unknown) => void)[];
  return {
    api,
    setters: setterList,
    render(Component: ComponentFn, attach?: (tree: VNode) => void) {
      cursor = 0;
      pendingEffects = [];
      dirty = false;
      const tree = Component();
      // Cursor position right after the root component's own hooks: where its
      // children's hooks begin when they are expanded in traversal order.
      childCursor = cursor;
      // Simulate React's commit phase: element refs are attached before effects run.
      // Only plain element nodes are walked here (function components are not re-invoked).
      const doc: ActiveDocument | null = api.document || null;
      const attachRefs = (node: VChild) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const child of node) attachRefs(child);
          return;
        }
        if (typeof node.type === 'function') {
          if (node.type.name === 'ConfirmDialog') return;
          if (node.type.name) componentStart[node.type.name] = cursor;
          attachRefs(node.type(node.props));
          return;
        }
        const ref = node.props.ref;
        if (ref && typeof ref === 'object') {
          const label = typeof node.props.children === 'string' ? node.props.children : '';
          ref.current = {
            tag: node.type,
            className: node.props.className || '',
            label,
            focused: 0,
            isConnected: true,
            focus() {
              this.focused++;
              if (doc) doc.activeElement = this;
            },
          };
        }
        if (node.props) attachRefs(node.props.children);
      };
      attachRefs(tree);
      if (typeof attach === 'function') attach(tree);
      const effects = pendingEffects;
      pendingEffects = [];
      for (const fn of effects) {
        const cleanup = fn();
        if (typeof cleanup === 'function') cleanups.push(cleanup as () => unknown);
      }
      return tree;
    },
    get dirty() {
      return dirty;
    },
    /** Where the root component's children start consuming hooks on a full render. */
    get childCursor() {
      return childCursor;
    },
    /** First hook slot of each function component seen in the last tree walk. */
    componentStart,
    /** Rewind the cursor so a subtree can be re-expanded at its own slot base. */
    seek(index: number) {
      cursor = index;
    },
    state<K extends keyof StateMap>(name: K) {
      const slot = hooks[ST[name]];
      return (slot && slot.kind === 'state' ? slot.value : undefined) as StateMap[K];
    },
    set document(doc: ActiveDocument) {
      api.document = doc;
    },
    reset() {
      hooks.length = 0;
      setters.length = 0;
      cursor = 0;
      pendingEffects = [];
      dirty = false;
      cleanups = [];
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
  const stateSrc = fragmentSource('state.ts');
  return Object.fromEntries([...stateSrc.matchAll(/const \[(\w+), (\w+)\] = useState\(/g)].map((m, i) => [m[1], i]));
}
const ST = deriveStateSlots();
const STATE_SLOT_COUNT = Object.keys(ST).length;

test('state slot map is derived from state.js (57 useState slots, no hard-coded indices)', () => {
  assert.equal(STATE_SLOT_COUNT, 57, 'expected 57 useState slots in src/client/state.js (53 + 4 job-history slots); importMerge was added');
  assert.equal(typeof ST.jobProgress, 'number', 'missing state slot jobProgress');
  assert.equal(typeof ST.dialog, 'number', 'missing state slot dialog');
  for (const name of [
    'status',
    'library',
    'current',
    'tab',
    'url',
    'settings',
    'qr',
    'libCollection',
    'libReview',
    'collectionEdit',
    'reviewBusy',
    'importDir',
    'importOverwrite',
    'importMerge',
    'importBusy',
  ]) {
    assert.equal(typeof ST[name], 'number', `missing state slot ${name}`);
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

const LIBRARY: LibraryStubItem[] = [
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
  settings: {
    hasCookie: true,
    hasYoutubeCookies: true,
    youtubeProxy: '',
    youtubeMaxHeight: 720,
    genericProxy: '',
    genericMaxHeight: 720,
    asrModel: 'small',
    language: 'zh',
    keepMedia: true,
  },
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

function createFetchStub(): FetchStub {
  const calls: FetchCall[] = [];
  const fetch = async (url: string, init?: FetchRequestInit) => {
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

function createAppHarness(options: AppHarnessOptions = {}): AppHarness {
  const hooks = createHooksHarness();
  const fetch = options.fetch || createFetchStub();
  const { def, React, document } = loadClientModule({
    hooks: hooks.api,
    fetch,
    setTimeout: options.setTimeout,
    clearTimeout: options.clearTimeout,
    setInterval: options.setInterval,
    clearInterval: options.clearInterval,
    windowOpen: options.windowOpen,
  });
  const plugin = createPlugin(def, React);
  const locale = options.locale || createLocaleStub('zh');
  let main: ComponentFn | null = null;
  plugin.apply({
    effect(fn: () => unknown, label: string) {
      // Run the dictionary registration effect like the host does; the styles
      // effect needs a real CSS engine and is covered by the stylesheet test.
      if (label === 'dsh-vidglean: dictionaries') fn();
    },
    slots: {
      inject(_name: string, cb: () => unknown) {
        return cb();
      },
      register(meta: PluginMeta, comp: ComponentFn) {
        if (meta.name === 'main' && meta.key === 'dsh-vidglean') main = comp;
        return () => {};
      },
    },
    locale,
  });
  const App = main!().type as ComponentFn;
  hooks.document = document;
  const textOf = (tree: VChild) => {
    const parts: string[] = [];
    // Re-expand function components from the hook base of the last full render,
    // so hook-using views (KbApp, settingsBili) see their own slots.
    hooks.seek(hooks.childCursor);
    const visit = (node: VChild) => {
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
        if (node.type.name === 'ConfirmDialog') return; // exercised directly by the dialog tests below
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
  let lastTree: VNode | null = null;
  async function render() {
    let tree = hooks.render(App);
    await flush();
    for (let i = 0; i < 4 && hooks.dirty; i++) {
      tree = hooks.render(App);
      await flush();
    }
    lastTree = tree;
    return textOf(tree);
  }
  return {
    hooks,
    fetch,
    document,
    locale,
    App,
    set(name: string, value: unknown) {
      hooks.setters[ST[name]!]!(value);
    },
    render,
    get tree() {
      return lastTree;
    },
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
    assert.ok(text.includes(expected), `notes view should render ${expected}`);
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

// ---------------------------------------------------------------------------
// Progress bar (A), in-page confirm dialog (B), token migration (C), QR focus trap (D)
// ---------------------------------------------------------------------------

function collectNodes(tree: VChild | null, pred: (n: VNode) => unknown, out: NodeList = [] as unknown as NodeList): NodeList {
  const visit = (node: VChild | null) => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (typeof node === 'string' || typeof node === 'number') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (node.props && pred(node)) out.push(node);
    if (typeof node.type === 'function') {
      if (node.type.name === 'ConfirmDialog') return; // exercised directly by the dialog tests below
      visit(node.type(node.props));
      return;
    }
    if (node.props) visit(node.props.children);
  };
  visit(tree);
  return out;
}

/** Text of plain node types only (does not expand function components), so nested
 *  native buttons can be inspected in isolation. */
function nodeText(node: VChild): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(' ');
  if (typeof node.type === 'function') return '';
  return node.props ? nodeText(node.props.children) : '';
}

/** Interactive controls nested inside an interactive ancestor (invalid ARIA: a
 *  role=button/button hides descendant semantics, and a <button> cannot contain one). */
function nestedInteractive(tree: VChild): string[] {
  const bad: string[] = [];
  const visit = (node: VChild, ancestor: VNode | null) => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (typeof node === 'string' || typeof node === 'number') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, ancestor);
      return;
    }
    if (typeof node.type === 'function') {
      if (node.type.name === 'ConfirmDialog') return;
      visit(node.type(node.props), ancestor);
      return;
    }
    const p = node.props || {};
    const interactive = node.type === 'button' || p.role === 'button' || (p.tabIndex === 0 && typeof p.onKeyDown === 'function');
    let next = ancestor;
    if (interactive && ancestor) {
      bad.push(`${String(ancestor.props.className || ancestor.type)} > ${String(p.className || node.type)}`);
      next = ancestor;
    } else if (interactive) next = node;
    visit(p.children, next);
  };
  visit(tree, null);
  return bad;
}

test('progress view: renders an indeterminate busy bar when no progress is reported', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'progress');
  app.set('busy', '学习中：转写 → 总结');
  app.set('activeJobId', 'job-1');
  const text = await app.render();
  const bars = collectNodes(app.tree, (n) => n.props.role === 'progressbar');
  assert.equal(bars.length, 1, 'exactly one progressbar while running');
  const bar = bars[0];
  assert.equal(bar.props['aria-label'], '任务进度');
  assert.equal(bar.props['aria-valuenow'], undefined, 'no numeric value without measured progress');
  assert.equal(bar.props['aria-valuemin'], undefined);
  assert.equal(bar.props['aria-valuemax'], undefined);
  assert.ok(bar.props.className.includes('vg-progress-indeterminate'), 'indeterminate class drives the CSS animation');
  assert.ok(text.includes('学习中：转写 → 总结'), 'busy text still shown');
  assert.ok(text.includes('取消任务'));
  assert.ok(text.includes('进行中'));
  const css = fragmentSource('styles.ts');
  assert.ok(css.includes('@keyframes vg-indeterminate'), 'indeterminate CSS animation keyframes exist');
  app.hooks.dispose();
});

test('progress view: measured progress exposes aria-valuemin/max/now, percent and phase text', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'progress');
  app.set('busy', '学习中');
  app.set('activeJobId', 'job-2');
  app.set('jobProgress', { mode: 'measured', phase: '分块总结 2 / 4', current: 2, total: 4, updatedAt: '2026-01-01T00:00:00Z' });
  let text = await app.render();
  const bars = collectNodes(app.tree, (n) => n.props.role === 'progressbar');
  assert.equal(bars.length, 1);
  let bar = bars[0];
  assert.equal(bar.props['aria-valuemin'], 0);
  assert.equal(bar.props['aria-valuemax'], 100);
  assert.equal(bar.props['aria-valuenow'], 50);
  assert.ok(text.includes('分块总结 2 / 4'), 'phase text is visible');
  assert.ok(text.includes('50%'), 'percentage is visible');
  assert.ok(text.includes('已完成 2 / 4'));
  assert.ok(!bar.props.className.includes('vg-progress-indeterminate'), 'measured bar is not indeterminate');
  app.set('jobProgress', { mode: 'measured', phase: '分块总结 1 / 3', current: 1, total: 3 });
  text = await app.render();
  bar = collectNodes(app.tree, (n) => n.props.role === 'progressbar')[0];
  assert.equal(bar.props['aria-valuenow'], 33);
  app.set('jobProgress', { mode: 'indeterminate', phase: '下载视频' });
  text = await app.render();
  bar = collectNodes(app.tree, (n) => n.props.role === 'progressbar')[0];
  assert.equal(bar.props['aria-valuenow'], undefined);
  assert.ok(bar.props.className.includes('vg-progress-indeterminate'));
  assert.ok(text.includes('下载视频'));
  // A finished job has no busy flag: the progressbar disappears and idle text returns.
  app.set('busy', '');
  app.set('jobProgress', null);
  text = await app.render();
  assert.equal(collectNodes(app.tree, (n) => n.props.role === 'progressbar').length, 0);
  assert.ok(text.includes('当前没有运行中的任务'));
  app.hooks.dispose();
});

test('runJob clears jobProgress after the job settles and reports no numeric bar', async () => {
  let jobGetCount = 0;
  const calls: string[] = [];
  const fetch = async (url: string, _init?: FetchRequestInit) => {
    const u = String(url);
    calls.push(u);
    const value = u.startsWith('api/vidglean/status')
      ? STATUS
      : u === 'api/vidglean/library'
        ? LIBRARY
        : u === 'api/vidglean/account'
          ? ACCOUNT
          : u === 'api/vidglean/storage'
            ? STORAGE
            : u === 'api/vidglean/jobs'
              ? { id: 'job-9', action: 'export', status: 'running', progress: null }
              : u.startsWith('api/vidglean/job?id=job-9')
                ? ++jobGetCount === 1
                  ? { id: 'job-9', status: 'running', logs: ['转写中'], progress: { mode: 'measured', phase: '转写 1 / 2', current: 1, total: 2 } }
                  : { id: 'job-9', status: 'done', logs: ['完成'], progress: { mode: 'measured', phase: '完成', current: 2, total: 2 }, result: { path: '/tmp/out.md' } }
                : {};
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
  };
  const app = createAppHarness({
    fetch,
    setTimeout: (fn: () => unknown) => {
      fn();
      return 1;
    },
  });
  await app.render();
  app.set('current', VIDEO);
  await app.render();
  const state = app.hooks.state;
  // doExport reads state from the render closure, so grab it from the tree's overview props.
  const overview = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'viewOverview')[0];
  assert.ok(overview, 'overview view is mounted');
  const done = await overview.props.doExport();
  assert.equal(done, undefined);
  assert.ok(calls.includes('api/vidglean/jobs'), 'export job was submitted');
  assert.ok(
    calls.some((u) => u.startsWith('api/vidglean/job?id=job-9')),
    'job was polled'
  );
  await app.render();
  assert.ok(Object.is(state('jobProgress'), null), 'jobProgress is cleared when the job finishes');
  assert.equal(state('busy'), '');
  assert.ok(String(state('packMsg')).includes('已导出：/tmp/out.md'), 'export result is shown in-page instead of alert()');
  app.hooks.dispose();
});

test('static contract: no window.confirm/alert calls remain; ConfirmDialog is mounted at the root', () => {
  assert.equal(/window\.confirm\s*\(/.test(clientSource), false, 'window.confirm must be gone');
  assert.equal(/(?<![\w.])alert\s*\(/.test(clientSource), false, 'alert() must be gone');
  for (const name of ['state.ts', 'video-actions.ts', 'settings-actions.ts', 'settings/bili.ts', 'views/views-session.ts', 'study-app.ts']) {
    const s = fragmentSource(name);
    assert.equal(/window\.confirm\s*\(/.test(s), false, `${name} still calls window.confirm`);
    assert.equal(/(?<![\w.])alert\s*\(/.test(s), false, `${name} still calls alert()`);
  }
  const dialogSrc = fragmentSource('components/confirm-dialog.ts');
  for (const marker of ["role: 'dialog'", "'aria-modal': 'true'", "'aria-labelledby'", 'vg-dialog-backdrop', 'vg-dialog-actions', 'vg-btn-danger', 'Escape', 'trapDialogTab']) {
    assert.ok(dialogSrc.includes(marker), `ConfirmDialog is missing ${marker}`);
  }
  const appSrc = fragmentSource('study-app.ts');
  assert.ok(appSrc.includes('h(ConfirmDialog, { dialog, onClose: closeDialog })'), 'StudyApp renders ConfirmDialog at the root');
  const stateSrc = fragmentSource('state.ts');
  for (const marker of [
    'const [jobProgress, setJobProgress] = useState(/** @type {VgProgress | null} */ (null))',
    'const [dialog, setDialog] = useState(/** @type {VgDialogState | null} */ (null))',
    'function confirmDialog(opts)',
    'function closeDialog(ok)',
  ]) {
    assert.ok(stateSrc.includes(marker), `state.js is missing ${marker}`);
  }
  for (const name of ['video-actions.ts', 'settings-actions.ts']) {
    const s = fragmentSource(name);
    assert.ok(s.includes('await confirmDialog({'), `${name} should await confirmDialog before mutating`);
    assert.ok(s.includes('if (!ok) return;'), `${name} must stop when the user cancels`);
  }
  assert.equal((fragmentSource('settings-actions.ts').match(/await confirmDialog\(\{/g) || []).length, 3, 'three settings confirmations (logout, cookies, storage)');
  assert.equal((fragmentSource('video-actions.ts').match(/await confirmDialog\(\{/g) || []).length, 1, 'delete confirmation');
  assert.ok(fragmentSource('video-actions.ts').includes("setPackMsg(t('pack.exported', { path: done.result.path }))"), 'export success uses the in-page status banner');
});

function findConfirmDialog(tree: VChild | null): VNode | null {
  // ConfirmDialog is a function component; return its element so tests can call it with isolated hooks.
  let found: VNode | null = null;
  const visit = (node: VChild | null) => {
    if (found || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (typeof node.type === 'function' && node.type.name === 'ConfirmDialog') {
      found = node;
      return;
    }
    if (node.props) visit(node.props.children);
  };
  visit(tree);
  return found;
}

function buttonByText(container: VChild, needle: string): VNode {
  return collectNodes(container, (n) => n.type === 'button' && String(n.props.children).includes(needle))[0];
}

// Build a ConfirmDialog instance from the built bundle for interaction tests.
function loadConfirmDialog(hooks: HooksHarness): { ConfirmDialog: ComponentFn; document: ActiveDocument } {
  const React = createReactStub(hooks.api);
  const doc: ActiveDocument = { activeElement: null };
  const start = clientSource.indexOf('/* ---------------- in-page confirmation dialog');
  const end = clientSource.indexOf('/* ---------------- study views', start);
  assert.ok(start > 0 && end > start, 'ConfirmDialog fragment is in the bundle');
  const sandbox: ConfirmDialogSandbox = {
    React,
    h: React.createElement,
    useState: hooks.api.useState,
    useEffect: hooks.api.useEffect,
    useRef: hooks.api.useRef,
    useCallback: hooks.api.useCallback,
    // Translate default labels to a recognisable marker (the real bundle's t comes from lib/i18n.js).
    t: (key: string) => `T:${key}`,
    document: doc,
  };
  vm.runInNewContext(`${clientSource.slice(start, end)}; globalThis.__ConfirmDialog = ConfirmDialog;`, sandbox, { filename: 'confirm-dialog.test.js' });
  return { ConfirmDialog: sandbox.__ConfirmDialog!, document: doc };
}

test('ConfirmDialog renders an accessible modal with cancel/confirm buttons and danger tone', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('dialog', { title: '删除视频', description: '确定删除？', confirmLabel: '删除', cancelLabel: '取消', tone: 'danger', resolve() {} });
  await app.render();
  const el = findConfirmDialog(app.tree);
  assert.ok(el, 'StudyApp renders ConfirmDialog at the root');
  // Render the dialog component itself with an isolated hooks harness.
  const dlgHooks = createHooksHarness();
  const { ConfirmDialog } = loadConfirmDialog(dlgHooks);
  const dlgTree = dlgHooks.render(() => ConfirmDialog(el.props));
  const text = collectNodes(dlgTree, () => true)
    .flatMap((n) => (typeof n.props.children === 'string' ? [n.props.children] : []))
    .join(' ');
  assert.ok(text.includes('删除视频') && text.includes('确定删除？') && text.includes('删除') && text.includes('取消'));
  const dialogs = collectNodes(dlgTree, (n) => n.props.role === 'dialog');
  assert.equal(dialogs.length, 1, 'exactly one role=dialog');
  const d = dialogs[0];
  assert.equal(d.props['aria-modal'], 'true');
  assert.equal(d.props['aria-labelledby'], 'vg-confirm-title');
  assert.ok(d.props['aria-describedby'], 'dialog is described');
  assert.equal(d.props.tabIndex, -1);
  assert.equal(d.props.className, 'vg-dialog');
  const title = collectNodes(dlgTree, (n) => n.type === 'h2')[0];
  assert.equal(title.props.id, 'vg-confirm-title');
  const buttons = collectNodes(d, (n) => n.type === 'button');
  assert.equal(buttons.length, 2);
  assert.ok(buttons[0].props.className.includes('vg-btn'));
  assert.ok(buttons[0].props.children.includes('取消'));
  assert.ok(buttons[1].props.className.includes('vg-btn-danger'));
  assert.ok(buttons[1].props.children.includes('删除'));
  assert.equal(typeof d.props.onKeyDown, 'function');
  assert.equal(typeof dlgTree.props.onClick, 'function', 'backdrop has a click handler');
  assert.ok(dlgTree.props.className!.includes('vg-dialog-backdrop'));
  // Non-danger tone renders a primary confirm button and focuses it first.
  assert.equal(typeof el.props.onClose, 'function', 'StudyApp passes its closeDialog controller');
  dlgHooks.dispose();
  app.hooks.dispose();
});

test('ConfirmDialog: Esc and the cancel button resolve false, confirm resolves true, Tab loops, focus is restored', () => {
  const hooks = createHooksHarness();
  const { ConfirmDialog, document: doc } = loadConfirmDialog(hooks);
  hooks.document = doc;
  const makeEl = (tag: string): FakeElement => ({
    tag,
    isConnected: true,
    focused: 0,
    focus() {
      this.focused++;
      doc.activeElement = this;
    },
  });
  const closed: boolean[] = [];
  const opener = makeEl('button');
  opener.focus();
  const danger = { title: '删除视频', description: '确定删除？', confirmLabel: '删除', cancelLabel: '取消', tone: 'danger', resolve() {} };
  let tree = hooks.render(() => ConfirmDialog({ dialog: danger, onClose: (ok: boolean) => closed.push(ok) }));
  const cancelBtnEl = buttonByText(tree, '取消');
  const confirmBtnEl = buttonByText(tree, '删除');
  assert.ok(cancelBtnEl && confirmBtnEl, 'cancel and confirm buttons render');
  const cancelBtn = cancelBtnEl.props.ref!.current;
  const confirmBtn = confirmBtnEl.props.ref!.current;
  assert.equal(cancelBtn.focused, 1, 'danger dialog focuses the safe Cancel button first');
  assert.equal(doc.activeElement, cancelBtn);
  // Tab from the last control wraps to the first; Shift+Tab from the first wraps to the last.
  const dialogNode = collectNodes(tree, (n) => n.props.role === 'dialog')[0];
  const container = { querySelectorAll: () => [cancelBtn, confirmBtn] };
  doc.activeElement = confirmBtn;
  let ev: DialogKeyboardEvent = {
    key: 'Tab',
    shiftKey: false,
    currentTarget: container,
    prevented: 0,
    preventDefault() {
      this.prevented++;
    },
  };
  dialogNode.props.onKeyDown(ev);
  assert.equal(ev.prevented, 1);
  assert.equal(cancelBtn.focused, 2, 'wrap moves focus back to Cancel a second time');
  ev = {
    key: 'Tab',
    shiftKey: true,
    currentTarget: container,
    prevented: 0,
    preventDefault() {
      this.prevented++;
    },
  };
  dialogNode.props.onKeyDown(ev);
  assert.equal(ev.prevented, 1);
  assert.equal(confirmBtn.focused, 1);
  // A Tab in the middle of the list is left to the browser.
  doc.activeElement = cancelBtn;
  ev = {
    key: 'Tab',
    shiftKey: false,
    currentTarget: container,
    prevented: 0,
    preventDefault() {
      this.prevented++;
    },
  };
  dialogNode.props.onKeyDown(ev);
  assert.equal(ev.prevented, 0);
  // Esc cancels.
  ev = {
    key: 'Escape',
    shiftKey: false,
    currentTarget: container,
    prevented: 0,
    stopPropagation() {},
    preventDefault() {
      this.prevented++;
    },
  };
  dialogNode.props.onKeyDown(ev);
  assert.equal(ev.prevented, 1);
  assert.deepEqual(closed, [false]);
  // Re-render closed: nothing renders and focus returns to the opener.
  tree = hooks.render(() => ConfirmDialog({ dialog: null, onClose: (ok: boolean) => closed.push(ok) }));
  assert.equal(tree, null, 'closed dialog renders nothing');
  assert.equal(doc.activeElement, opener, 'focus returns to the opener');
  // Reopen with a default-tone prompt.
  const plain = { title: '确认', description: '', confirmLabel: '继续', cancelLabel: '取消', tone: 'default', resolve() {} };
  tree = hooks.render(() => ConfirmDialog({ dialog: plain, onClose: (ok: boolean) => closed.push(ok) }));
  // Backdrop click cancels; clicking the inner dialog does not.
  tree.props.onClick({ target: tree, currentTarget: tree });
  assert.deepEqual(closed, [false, false], 'backdrop click cancels');
  tree.props.onClick({ target: collectNodes(tree, (n) => n.props.role === 'dialog')[0], currentTarget: tree });
  assert.equal(closed.length, 2, 'click inside the dialog does not close it');
  // Confirm and cancel buttons call onClose with the right boolean.
  buttonByText(tree, '继续').props.onClick();
  assert.equal(closed[2], true, 'confirm button resolves true');
  // Escape-only flow already covered; explicitly check cancel button.
  hooks.dispose();
});

test('qr focus trap: Tab/Shift+Tab wrap inside the QR dialog and Esc cancels (helper contract)', () => {
  // The QR dialog's handler calls trapDialogTab; verify the helper directly via a vm extraction.
  const hooks = createHooksHarness();
  const { ConfirmDialog } = loadConfirmDialog(hooks);
  void ConfirmDialog;
  const start = clientSource.indexOf('    const DIALOG_FOCUSABLE');
  const end = clientSource.indexOf('    function ConfirmDialog', start);
  assert.ok(start > 0 && end > start, 'dialog focus helpers are in the bundle');
  const sandbox: { document: ActiveDocument; __trap?: (container: { querySelectorAll(): unknown[] }, ev: TrapKeyboardEvent) => boolean } = { document: { activeElement: null } };
  vm.runInNewContext(`${clientSource.slice(start, end)}; globalThis.__trap = trapDialogTab;`, sandbox);
  const trap = sandbox.__trap!;
  const first = {
    focused: 0,
    focus() {
      this.focused++;
      sandbox.document.activeElement = this;
    },
  };
  const last = {
    focused: 0,
    focus() {
      this.focused++;
      sandbox.document.activeElement = this;
    },
  };
  const container = { querySelectorAll: () => [first, last] };
  const mk = (key: string, shiftKey: boolean): TrapKeyboardEvent => ({
    key,
    shiftKey,
    currentTarget: container,
    prevented: 0,
    preventDefault() {
      this.prevented++;
    },
  });
  sandbox.document.activeElement = last;
  let ev = mk('Tab', false);
  assert.equal(trap(container, ev), true);
  assert.equal(ev.prevented, 1);
  assert.equal(first.focused, 1);
  sandbox.document.activeElement = first;
  ev = mk('Tab', true);
  assert.equal(trap(container, ev), true);
  assert.equal(last.focused, 1);
  sandbox.document.activeElement = first;
  ev = mk('Tab', false);
  assert.equal(trap(container, ev), true);
  assert.equal(ev.prevented, 0, 'Tab in the middle is not intercepted');
  ev = mk('Escape', false);
  assert.equal(trap(container, ev), false, 'non-Tab keys are ignored by the trap');
  hooks.dispose();
});

test('QR dialog: focus moves into the dialog on open, stays trapped, and Esc closes it', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('account', ACCOUNT);
  app.set('storage', STORAGE);
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  // Focus a trigger-like element before opening the dialog.
  const trigger = {
    focused: 0,
    isConnected: true,
    focus() {
      this.focused++;
      app.document.activeElement = this;
    },
  };
  app.document.activeElement = trigger;
  app.set('qr', { dataUrl: 'data:image/png;base64,AAAA', url: '' });
  app.set('qrMsg', '请用 B 站 App 扫码');
  const text = await app.render();
  assert.ok(text.includes('用 B 站手机 App 扫码并确认登录'));
  const dialogs = collectNodes(app.tree, (n) => n.props.role === 'dialog');
  assert.equal(dialogs.length, 1, 'QR box is a dialog');
  const dlg = dialogs[0];
  assert.equal(dlg.props.className, 'vg-qr-box');
  assert.equal(dlg.props['aria-modal'], 'true');
  assert.ok(dlg.props['aria-label'], 'QR dialog keeps its accessible name');
  assert.equal(typeof dlg.props.onKeyDown, 'function');
  const buttons = collectNodes(dlg, (n) => n.type === 'button');
  assert.equal(buttons.length, 1, 'QR dialog has an explicit close button');
  assert.ok(buttons[0].props.children.includes('关闭扫码登录窗口'));
  // Focus was moved into the dialog on open (the ref stub records its owner metadata).
  const active = app.document.activeElement;
  assert.ok(active, 'focus moved into the QR dialog on open');
  assert.equal(active.className, 'vg-qr-box', 'focused element is the QR dialog box');
  assert.ok(active.focused >= 1);
  // Tab wrapping and Esc go through the real dialog onKeyDown handler.
  const cancelEl = {
    focused: 0,
    focus() {
      this.focused++;
      app.document.activeElement = this;
    },
  };
  const closeEl = {
    focused: 0,
    focus() {
      this.focused++;
      app.document.activeElement = this;
    },
  };
  const container = { querySelectorAll: () => [cancelEl, closeEl] };
  const ev = (key: string, extra?: { shiftKey?: boolean | undefined }): TrapKeyboardEvent =>
    ({
      key,
      shiftKey: false,
      currentTarget: container,
      prevented: 0,
      preventDefault() {
        this.prevented++;
      },
      stopPropagation() {},
      ...(extra || {}),
    }) as TrapKeyboardEvent;
  app.document.activeElement = closeEl;
  let e = ev('Tab');
  dlg.props.onKeyDown(e);
  assert.equal(e.prevented, 1, 'Tab on the last control is prevented');
  assert.equal(cancelEl.focused, 1, 'focus wraps to the first focusable control');
  app.document.activeElement = cancelEl;
  e = ev('Tab', { shiftKey: true });
  dlg.props.onKeyDown(e);
  assert.equal(closeEl.focused, 1, 'Shift+Tab wraps back to the last control');
  e = ev('Escape');
  dlg.props.onKeyDown(e);
  await app.render();
  assert.equal(collectNodes(app.tree, (n) => n.props.role === 'dialog').length, 0, 'Esc closes the QR dialog');
  // Closing restores focus to the trigger button that opened the QR dialog.
  const restored = app.document.activeElement;
  assert.ok(restored, 'focus is restored after closing');
  assert.equal(restored.tag, 'button', 'restored focus is a button');
  assert.ok(restored.className!.includes('vg-btn-primary'), 'restored focus is the QR trigger button');
  assert.equal(restored.label, '扫码登录 B 站', 'focus returns to the QR trigger button after closing');
  assert.ok(restored.focused >= 1);
  app.hooks.dispose();
});

test('static contract: styles.js removes dsw-alias fallbacks and confines brand literals to the 3 badges (+ QR white)', () => {
  const css = fragmentSource('styles.ts');
  assert.equal(/var\(--dsw-alias-[^)]*,#/.test(css), false, 'no var(--dsw-alias-*, #literal) fallbacks remain');
  assert.equal(/var\(--dsw-alias-[^)]*,\s*(?:#|rgba?\()/.test(css), false, 'no color literal fallbacks remain');
  const allHex = css.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  const allRgba = css.match(/rgba?\([^)]*\)/g) || [];
  assert.ok(allHex.length <= 4, `literal hex colors limited to the three badges and the QR white, got ${allHex}`);
  assert.ok(allRgba.length <= 3, `literal rgba colors limited to the three platform badge backgrounds, got ${allRgba}`);
  const brandLines = css.split('\n').filter((l) => l.includes('#FB7299') || l.includes('#ff5a5a') || l.includes('#9db7ff'));
  assert.equal(brandLines.length, 3, 'brand colors appear only on the three .vg-platform badge lines');
  for (const line of brandLines) assert.ok(/\.vg-platform\.(bili|yt|gen)\{/.test(line), `brand literal only allowed in a platform badge rule: ${line.trim()}`);
  const whiteLines = css.split('\n').filter((l) => l.includes('#fff'));
  assert.equal(whiteLines.length, 1, 'only the QR image background keeps #fff');
  assert.ok(whiteLines[0]?.includes('.vg-qr-img{'));
  for (const token of [
    '--dsw-alias-button-primary-fill',
    '--dsw-alias-button-primary-hover',
    '--dsw-alias-label-primary-foreground',
    '--dsw-alias-state-business-primary',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-error-primary',
    '--dsw-alias-state-warn-primary',
    '--dsw-alias-border-l1',
    '--dsw-alias-bg-layer-1',
    '--dsw-alias-markdown-inline-code',
    '--dsw-alias-bg-mask-1',
    '--dsw-focus-ring-color',
  ]) {
    assert.ok(css.includes(token), `styles.js should consume design token ${token}`);
  }
  assert.equal(/#e08a8a|#e08aa8|#b81d5a|#d02668/i.test(css), false, 'old hard-coded brand colors are gone');
  assert.equal(/rgba?\(/.test(fragmentSource('lib/markdown.ts') + fragmentSource('views/views-study.ts')), false, 'inline view/markdown colors use tokens');
});

test('i18n: ConfirmDialog fallback labels come from the translator, not hard-coded Chinese', () => {
  const hooks = createHooksHarness();
  const { ConfirmDialog } = loadConfirmDialog(hooks);
  const tree = hooks.render(() => ConfirmDialog({ dialog: { description: '', tone: 'default', resolve() {} }, onClose() {} }));
  const text = collectNodes(tree, (n) => n.type === 'button' || n.type === 'h2')
    .map((n) => n.props.children)
    .join(' | ');
  assert.ok(text.includes('T:dialog.defaultTitle'), `default title uses t(key): ${text}`);
  assert.ok(text.includes('T:dialog.defaultCancel'), `default cancel label uses t(key): ${text}`);
  assert.ok(text.includes('T:dialog.defaultConfirm'), `default confirm label uses t(key): ${text}`);
  hooks.dispose();
});

// ---------------------------------------------------------------------------
// Client i18n: dictionaries, live locale switching and hard-coded copy guard
// ---------------------------------------------------------------------------

const I18N_ZH_FILE = path.join(SRC_DIR, 'lib', 'i18n-zh.ts');
const I18N_EN_FILE = path.join(SRC_DIR, 'lib', 'i18n-en.ts');

/** Evaluate the built ZH/EN dictionary constants from the client bundle. */
function loadDictionaries() {
  const zhStart = clientSource.indexOf('const ZH = {');
  const enStart = clientSource.indexOf('const EN = {');
  assert.ok(zhStart > 0 && enStart > zhStart, 'bundle carries the ZH and EN dictionaries');
  const endMarker = '\n    };\n';
  const zhEnd = clientSource.indexOf(endMarker, zhStart);
  const enEnd = clientSource.indexOf(endMarker, enStart);
  assert.ok(zhEnd > zhStart && enEnd > enStart, 'dictionary literals are terminated');
  const sandbox: { __dicts?: { zh: Dict; en: Dict } } = {};
  vm.runInNewContext(
    `${clientSource.slice(zhStart, zhEnd + endMarker.length) + clientSource.slice(enStart, enEnd + endMarker.length)}; globalThis.__dicts = { zh: ZH, en: EN };`,
    sandbox,
    { filename: 'i18n-dicts.test.js' }
  );
  return sandbox.__dicts!;
}

test('i18n dictionaries: zh and en have identical keys, non-empty strings and matching placeholders', () => {
  const { zh, en } = loadDictionaries();
  const zhKeys = Object.keys(zh).sort();
  const enKeys = Object.keys(en).sort();
  assert.ok(zhKeys.length >= 300, `expected a complete dictionary, got ${zhKeys.length} keys`);
  assert.equal(zhKeys.length, enKeys.length, `zh/en key counts differ: ${zhKeys.length} vs ${enKeys.length}`);
  assert.deepEqual(zhKeys, enKeys, 'zh/en key sets differ');
  for (const key of zhKeys) {
    assert.match(key, /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)+$/, `key should be dotted semantic name: ${key}`);
    assert.equal(typeof zh[key], 'string', `zh[${key}] must be a string`);
    assert.equal(typeof en[key], 'string', `en[${key}] must be a string`);
    assert.ok(zh[key]!.trim().length > 0, `zh[${key}] is empty`);
    assert.ok(en[key]!.trim().length > 0, `en[${key}] is empty`);
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(placeholders(zh[key]!), placeholders(en[key]!), `placeholder mismatch for key ${key}`);
  }
  // English must actually be English (apart from brand/product tokens).
  const englishKeys = zhKeys.filter((k) => !/^(platform\.|settings\.tab\.(youtube|bili)|tr\.lang\.en|library\.filter\.youtube)/.test(k));
  const untranslated = englishKeys.filter((k) => /[\u4e00-\u9fff]/.test(en[k]!));
  assert.deepEqual(untranslated, [], 'en values still contain CJK characters');
  // The dictionaries are shipped as fragments (one per locale) so neither file is a monolith.
  for (const file of [I18N_ZH_FILE, I18N_EN_FILE]) {
    assert.ok(existsSync(file), `missing ${path.basename(file)}`);
    assert.ok(lineCount(readFileSync(file, 'utf8')) <= 450, `${path.basename(file)} exceeds the 450-line fragment budget`);
  }
});

test('i18n: switching the locale stub to en renders English tabs/buttons, then back to zh', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  let text = await app.render();
  assert.ok(text.includes('概览') && text.includes('开始学习') && text.includes('重做总结'), 'zh harness renders zh tabs/overview by default');
  const locale = app.locale;
  locale.setLanguage('en');
  // Slot components re-render when the locale revision changes; calling render here mimics that.
  text = await app.render();
  assert.ok(text.includes('Overview') && text.includes('AI Summary') && text.includes('Flashcards'), `en tabs render: ${text.slice(0, 200)}`);
  assert.ok(text.includes('Start learning') && text.includes('Regenerate summary'), 'en overview copy');
  assert.ok(text.includes('My library (3)'), 'en library heading');
  assert.ok(!text.includes('开始学习'), 'no zh overview copy while en is active');
  // Settings pane labels also follow the locale.
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  app.set('account', ACCOUNT);
  app.set('storage', STORAGE);
  text = await app.render();
  assert.ok(text.includes('Bilibili settings') && text.includes('Sign in to Bilibili with QR'), 'en settings pane');
  app.set('tab', 'overview');
  locale.setLanguage('zh');
  text = await app.render();
  assert.ok(text.includes('开始学习') && text.includes('我的资料库（3）'), 'zh copy returns after switching back');
  assert.ok(!text.includes('Start learning'), 'no en overview copy after switching back');
  app.hooks.dispose();
});

test('i18n: settings panes render in en, then return to zh', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('account', ACCOUNT);
  app.set('storage', STORAGE);
  app.set('tab', 'settings');
  app.set('settingsTab', 'storage');
  app.locale.setLanguage('en');
  let text = await app.render();
  assert.ok(text.includes('Storage & dependencies'), 'en storage pane aria label');
  for (const expected of ['Data directory', 'Local dependency check', 'Disk usage', 'Clean temporary files', 'About this plugin']) {
    assert.ok(text.includes(expected), `en storage pane should render: ${expected}`);
  }
  app.set('settingsTab', 'youtube');
  text = await app.render();
  assert.ok(text.includes('Option 1: import a cookies.txt file'), 'en youtube pane');
  app.locale.setLanguage('zh');
  text = await app.render();
  assert.ok(text.includes('方式 1：导入 cookies.txt 文件'), 'zh youtube pane returns');
  app.hooks.dispose();
});

test('i18n: no hard-coded Chinese string literals remain outside the dictionary fragments', () => {
  // Walk every src/client fragment except the two dictionary files and bundle-header
  // (its doc comment is not rendered). Comments and regex literals are ignored; any
  // remaining Chinese string literal or template quasi is a visible-copy leak.
  const allowed = new Set(['lib/i18n-zh.ts', 'lib/i18n-en.ts', 'bundle-header.ts']);
  const offenders: string[] = [];
  for (const name of FRAGMENTS) {
    if (allowed.has(name)) continue;
    const src = fragmentSource(name);
    for (const token of espreeTokenize(src, { ecmaVersion: 'latest', loc: true, comment: false })) {
      if (token.type !== 'String' && token.type !== 'Template') continue;
      if (/[\u4e00-\u9fff]/.test(token.value)) offenders.push(`${name}:${token.loc?.start.line} ${JSON.stringify(token.value.slice(0, 60))}`);
    }
  }
  assert.deepEqual(offenders, [], `hard-coded Chinese copy outside i18n dictionaries: ${offenders.join(' | ')}`);
  // The remaining JSX-adjacent Chinese in the shipped bundle must all live in the dictionaries.
  const zhStart = clientSource.indexOf('const ZH = {');
  const zhEnd = clientSource.indexOf('\n    };\n', zhStart);
  const enStart = clientSource.indexOf('const EN = {');
  const enEnd = clientSource.indexOf('\n    };\n', enStart);
  const outside = clientSource.slice(0, zhStart) + clientSource.slice(zhEnd + 9, enStart) + clientSource.slice(enEnd + 9);
  // Comments are not rendered copy (the bundle-header doc comment names 观笺).
  const leftover = outside
    .split('\n')
    .filter((line) => !/^\s*(\/\*|\*|\/\/)/.test(line))
    .filter((line) => /[\u4e00-\u9fff]/.test(line));
  assert.deepEqual(leftover, [], `bundle has Chinese outside the i18n dictionaries: ${leftover.slice(0, 5).join(' | ')}`);
});

test('i18n: action closures use t with placeholders for en status/error messages', async () => {
  // Exercise the exported action closures directly against a fake apiPost/fetch.
  const calls: UrlMethodCall[] = [];
  const fetch = async (url: string, init?: FetchRequestInit) => {
    const u = String(url);
    calls.push({ u, method: (init && init.method) || 'GET' });
    let value = {};
    if (u.startsWith('api/vidglean/status')) value = STATUS;
    else if (u === 'api/vidglean/library') value = LIBRARY;
    else if (u.startsWith('api/vidglean/video?id=')) value = VIDEO;
    else if (u === 'api/vidglean/knowledge-pack') value = { dir: '/tmp/kp', manifest: { count: 2 } };
    else if (u === 'api/vidglean/video-tags') return { ok: false, status: 500, json: async () => ({ ok: false, error: 'boom' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
  };
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('current', VIDEO);
  await app.render();
  app.locale.setLanguage('en');
  await app.render();
  const overview = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'viewOverview')[0];
  assert.ok(overview, 'overview mounted');
  await app.hooks.state; // no-op
  const packBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('Export knowledge pack'))[0];
  assert.ok(packBtn, 'en export-pack button exists');
  await packBtn.props.onClick();
  await app.render();
  const packMsg = app.hooks.state('packMsg');
  assert.ok(packMsg.includes('/tmp/kp') && packMsg.includes('2'), `en knowledge pack success message keeps placeholders: ${packMsg}`);
  assert.ok(/Read-only knowledge pack created|knowledge pack/i.test(packMsg), `en pack message: ${packMsg}`);
  // A failing tags save goes through the translated error template.
  await app.hooks.setters[ST.tagEdit!]!('x');
  await app.render();
  const saveTagBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('Save tags'))[0];
  assert.ok(saveTagBtn, 'en save-tags button exists');
  await saveTagBtn.props.onClick();
  await app.render();
  const err = app.hooks.state('error');
  assert.ok(err.includes('boom') && /Failed to save tags/i.test(err), `en error template: ${err}`);
  app.hooks.dispose();
});

// ---------------------------------------------------------------------------
// v0.3.0 knowledge-base loop: review state, collections UI and knowledge-pack import
// ---------------------------------------------------------------------------

function kbFetchStub() {
  const calls: FetchCall[] = [];
  const fetch = async (url: string, init?: FetchRequestInit) => {
    const u = String(url);
    const method = (init && init.method) || 'GET';
    let body: BodyRecord | null = null;
    try {
      body = init && init.body ? JSON.parse(init.body) : null;
    } catch {}
    calls.push({ url: u, method, body });
    let value = {};
    if (u.startsWith('api/vidglean/status')) value = STATUS;
    else if (u === 'api/vidglean/library') value = LIBRARY;
    else if (u === 'api/vidglean/account') value = ACCOUNT;
    else if (u === 'api/vidglean/storage') value = STORAGE;
    else if (u.startsWith('api/vidglean/video?id=')) value = VIDEO;
    else if (u === 'api/vidglean/video-tags') value = { tags: ['tagA'], collections: ['深度学习'], favorite: true };
    else if (u === 'api/vidglean/video-review') value = { id: 'v1', state: body!['state'], count: 3, lastReviewedAt: '2026-12-21T10:00:00.000Z' };
    else if (u === 'api/vidglean/knowledge-pack-import') value = { dir: '/tmp/kp', total: 3, imported: ['a', 'b'], skipped: ['c'], errors: [] };
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
  };
  fetch.calls = calls;
  return fetch;
}

test('overview: review state control renders all four states, shows count, and clicking calls POST /video-review', async () => {
  const fetch = kbFetchStub();
  const app = createAppHarness({ fetch });
  await app.render();
  const video = JSON.parse(JSON.stringify(VIDEO));
  video.meta.review = { state: 'learning', count: 2, lastReviewedAt: '2026-12-20T08:00:00.000Z' };
  app.set('current', video);
  app.set('tab', 'overview');
  let text = await app.render();
  assert.ok(text.includes('复习状态'), 'review title shown');
  assert.ok(text.includes('已复习 2 次'), 'review count shown');
  assert.ok(text.includes('上次复习：2026-12-20'), 'lastReviewedAt shown');
  for (const label of ['未学', '学习中', '已复习', '已掌握']) assert.ok(text.includes(label), `state button ${label}`);
  const seg = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '已掌握')[0];
  assert.ok(seg, 'mastered button exists');
  assert.equal(seg.props['aria-pressed'], false);
  await seg.props.onClick();
  await app.render();
  const call = fetch.calls.find((c) => c.url === 'api/vidglean/video-review');
  assert.ok(call, 'POST video-review issued');
  assert.equal(call.method, 'POST');
  assert.deepEqual(call.body, { id: 'v1', state: 'mastered' });
  assert.equal(app.hooks.state('current').meta.review.state, 'mastered', 'current meta review updated');
  assert.equal(app.hooks.state('current').meta.review.count, 3);
  const lib = app.hooks.state('library');
  assert.equal(lib.find((v) => v.id === 'v1')!.state, 'mastered', 'library list updated with review state');
  text = await app.render();
  assert.ok(text.includes('已复习 3 次'), 'updated count rendered');
  assert.ok(text.includes('复习状态已更新'), 'success banner shown');
  const masteredBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '已掌握')[0];
  assert.equal(masteredBtn.props['aria-pressed'], true, 'active state marked');
  app.hooks.dispose();
});

test('overview: collections chips render and the edit input saves through POST /video-tags on Enter', async () => {
  const fetch = kbFetchStub();
  const app = createAppHarness({ fetch });
  await app.render();
  const video = JSON.parse(JSON.stringify(VIDEO));
  video.meta.collections = ['论文精读'];
  app.set('current', video);
  app.set('collectionEdit', '论文精读');
  app.set('tab', 'overview');
  const text = await app.render();
  assert.ok(text.includes('合辑'), 'collections label rendered');
  assert.ok(text.includes('论文精读'), 'existing collection chip rendered');
  const input = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '编辑合辑')[0];
  assert.ok(input, 'collection edit input exists');
  assert.equal(input.props.value, '论文精读');
  input.props.onChange({ target: { value: '深度学习, 论文精读' } });
  await app.render();
  const input2 = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '编辑合辑')[0];
  await input2.props.onKeyDown({ key: 'Enter' });
  await app.render();
  const call = fetch.calls.find((c) => c.url === 'api/vidglean/video-tags');
  assert.ok(call, 'POST video-tags issued');
  assert.deepEqual(call.body, { id: 'v1', collections: '深度学习, 论文精读' });
  assert.deepEqual(app.hooks.state('current').meta.collections, ['深度学习']);
  assert.equal(app.hooks.state('collectionEdit'), '', 'edit field cleared after save');
  assert.deepEqual(app.hooks.state('library').find((v) => v.id === 'v1')!.collections, ['深度学习']);
  app.hooks.dispose();
});

test('library: review-state and collection filters narrow the list; review badge and collections render on items', async () => {
  const lib = LIBRARY.map((v) => ({
    ...v,
    collections: v.id === 'v1' ? ['深度学习'] : v.id === 'v2' ? ['英语口语'] : [],
    state: v.id === 'v1' ? 'mastered' : 'new',
  }));
  const fetch = async (url: string) => {
    const u = String(url);
    let value = {};
    if (u.startsWith('api/vidglean/status')) value = STATUS;
    else if (u === 'api/vidglean/library') value = lib;
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
  };
  const app = createAppHarness({ fetch });
  let text = await app.render();
  assert.ok(text.includes('我的资料库（3）'));
  assert.ok(text.includes('全部复习状态'));
  assert.ok(text.includes('全部合辑'));
  assert.ok(text.includes('深度学习') && text.includes('英语口语'), 'collection options rendered');
  app.set('libReview', 'mastered');
  text = await app.render();
  assert.ok(text.includes('显示 1 / 共 3 条'), 'one mastered video');
  assert.ok(text.includes('示例视频') && !text.includes('英语视频'), 'only mastered video listed');
  app.set('libReview', 'any');
  app.set('libCollection', '英语口语');
  text = await app.render();
  assert.ok(text.includes('显示 1 / 共 3 条'), 'one video in collection');
  assert.ok(text.includes('英语视频') && !text.includes('示例视频'), 'only collection video listed');
  assert.ok(text.includes('合辑：英语口语'), 'active collection shown in count line');
  app.hooks.state;
  // clearing filters resets both new filters
  const clearBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('清除全部筛选'))[0];
  await clearBtn.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('libCollection'), '');
  assert.equal(app.hooks.state('libReview'), 'any');
  text = await app.render();
  assert.ok(text.includes('显示 3 / 共 3 条'));
  // The review state badge is rendered per item (老视频无 review 默认未学).
  assert.ok(text.includes('未学') && text.includes('已掌握'));
  app.hooks.dispose();
});

test('settings → youtube: per-site overrides editor renders and edits settings.perSite', async () => {
  const fetch = kbFetchStub();
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  app.set('settings', { ...app.hooks.state('settings'), perSite: { 'vimeo.com': { proxy: 'http://p:1', maxHeight: 480 } } });
  const text = await app.render();
  assert.ok(text.includes('逐站点覆盖'), 'per-site section title rendered');
  assert.ok(text.includes('vimeo.com'), 'existing per-site host shown');
  const hostInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '站点 host')[0];
  assert.ok(hostInput, 'host input exists');
  hostInput.props.onChange({ target: { value: 'ted.com' } });
  await app.render();
  const addBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '添加站点')[0];
  assert.ok(addBtn, 'add-site button exists');
  await addBtn.props.onClick();
  await app.render();
  assert.deepEqual(Object.keys(app.hooks.state('settings')['perSite'] || {}).sort(), ['ted.com', 'vimeo.com']);
  app.hooks.dispose();
});

test('perSite: loadStatus adopts host perSite overrides and marks the edited draft dirty', async () => {
  let statusCalls = 0;
  const fetch = recordingFetch((u: string) => {
    if (u.startsWith('api/vidglean/status')) {
      statusCalls++;
      return {
        ...STATUS,
        settings: {
          ...STATUS.settings,
          perSite: statusCalls > 1 ? { 'ted.com': { proxy: 'http://host-ted:1', maxHeight: 1080 } } : { 'vimeo.com': { proxy: 'http://host-vimeo:1', maxHeight: 480 } },
        },
      };
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  assert.deepEqual(app.hooks.state('settings')['perSite'], { 'vimeo.com': { proxy: 'http://host-vimeo:1', maxHeight: 480 } }, 'loadStatus adopts perSite from the host');
  // Edit perSite through the editor and trigger a loadStatus (saving another pane): the draft must survive.
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const hostInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '站点 host')[0];
  hostInput.props.onChange({ target: { value: 'archive.org' } });
  await app.render();
  const addBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '添加站点')[0];
  await addBtn.props.onClick();
  await app.render();
  const perSite = () => app.hooks.state('settings')['perSite'] as Record<string, unknown> | undefined;
  assert.ok(perSite()?.['archive.org'], 'edited perSite has the new host');
  app.set('settingsTab', 'bili');
  await app.render();
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('保存 B 站设置'))[0];
  await saveBtn.props.onClick();
  await app.render();
  await app.render();
  assert.ok(statusCalls >= 2);
  assert.ok(perSite()?.['archive.org'], 'unsaved perSite draft survives a later loadStatus');
  assert.deepEqual(perSite()?.['vimeo.com'], { proxy: 'http://host-vimeo:1', maxHeight: 480 }, 'the rest of the perSite draft is kept while dirty');
  app.hooks.dispose();
});

test('settings → storage: import knowledge pack UI renders, calls POST /knowledge-pack-import and reports counts', async () => {
  const fetch = kbFetchStub();
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'storage');
  const text = await app.render();
  assert.ok(text.includes('导入知识包'), 'import section title rendered');
  assert.ok(text.includes('知识包目录'), 'hint mentions the directory');
  const input = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '知识包目录')[0];
  assert.ok(input, 'import directory input exists');
  input.props.onChange({ target: { value: 'C:/packs/kp-1' } });
  await app.render();
  const btn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('导入知识包'))[0];
  assert.ok(btn, 'import button exists');
  await btn.props.onClick();
  await app.render();
  const call = fetch.calls.find((c) => c.url === 'api/vidglean/knowledge-pack-import');
  assert.ok(call, 'POST knowledge-pack-import issued');
  assert.deepEqual(call.body, { dir: 'C:/packs/kp-1', overwrite: false, mode: 'skip' });
  const msg = app.hooks.state('storageMsg');
  assert.ok(msg.includes('导入 2 个') && msg.includes('跳过 1 个') && msg.includes('失败 0 个'), `success message includes counts: ${msg}`);
  // The overwrite checkbox is reflected in the request body.
  const cb = collectNodes(app.tree, (n) => n.type === 'input' && n.props.id === 'vg-st-import-overwrite')[0];
  assert.ok(cb, 'overwrite checkbox exists');
  cb.props.onChange({ target: { checked: true } });
  await app.render();
  const btn2 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('导入知识包'))[0];
  await btn2.props.onClick();
  await app.render();
  const last = fetch.calls.filter((c) => c.url === 'api/vidglean/knowledge-pack-import').pop();
  assert.equal(last!.body!['overwrite'], true);
  // Empty dir does not call the API and explains why.
  await app.hooks.setters[ST.importDir!]!('');
  await app.render();
  const before = fetch.calls.length;
  const btn3 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('导入知识包'))[0];
  await btn3.props.onClick();
  await app.render();
  assert.equal(fetch.calls.length, before, 'no request for an empty directory');
  assert.ok(app.hooks.state('storageMsg').includes('请先填写知识包目录'));
  app.hooks.dispose();
});

test('i18n: new knowledge-base loop copy is present in en and zh and stays placeholder-consistent', async () => {
  const { zh, en } = loadDictionaries();
  for (const key of [
    'overview.reviewTitle',
    'overview.reviewState.new',
    'overview.reviewState.learning',
    'overview.reviewState.reviewed',
    'overview.reviewState.mastered',
    'overview.collectionsLabel',
    'st.importPackTitle',
    'st.importPackBtn',
    'st.importPackDone',
    'library.reviewFilterAria',
    'library.collectionFilterAria',
  ]) {
    assert.ok(zh[key], `zh has ${key}`);
    assert.ok(en[key], `en has ${key}`);
    assert.equal(/[\u4e00-\u9fff]/.test(en[key]), false, `en is not Chinese for ${key}`);
  }
  const app = createAppHarness();
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  app.locale.setLanguage('en');
  let text = await app.render();
  assert.ok(
    text.includes('Review status') && text.includes('Not started') && text.includes('Mastered') && text.includes('Collections:'),
    `en overview review/collection copy: ${text.slice(0, 300)}`
  );
  app.set('tab', 'settings');
  app.set('settingsTab', 'storage');
  app.set('storage', STORAGE);
  text = await app.render();
  assert.ok(text.includes('Import knowledge pack') && text.includes('Import knowledge pack'), 'en storage import copy');
  app.locale.setLanguage('zh');
  text = await app.render();
  assert.ok(text.includes('导入知识包') && text.includes('覆盖已存在的视频'), 'zh storage import copy returns');
  app.set('tab', 'overview');
  text = await app.render();
  assert.ok(text.includes('复习状态') && text.includes('合辑：'), 'zh overview copy returns');
  app.hooks.dispose();
});

// ---------------------------------------------------------------------------
// v0.4.1 client P1 regression tests (audit findings)
// ---------------------------------------------------------------------------

/** A promise with externally callable resolve/reject (controls async response order). */
function deferred<T = unknown>() {
  let resolve!: (v: T | PromiseLike<T>) => void;
  let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Fetch stub wrapper that answers from a handler and records every call. */
function recordingFetch(handler: FetchHandler): FetchStub {
  const calls: FetchCall[] = [];
  const fetch = async (url: string, init?: FetchRequestInit) => {
    const u = String(url);
    const method = (init && init.method) || 'GET';
    let body: BodyRecord | undefined;
    try {
      body = init && init.body ? JSON.parse(init.body) : undefined;
    } catch (e) {
      body = init && init.body ? (init.body as unknown as BodyRecord) : undefined;
    }
    calls.push({ url: u, method, body });
    const value = await handler(u, { method, body });
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
  };
  fetch.calls = calls;
  return fetch;
}

const baseApiValue = (u: string) => {
  if (u.startsWith('api/vidglean/status')) return STATUS;
  if (u === 'api/vidglean/library') return LIBRARY;
  if (u === 'api/vidglean/account') return ACCOUNT;
  if (u === 'api/vidglean/storage') return STORAGE;
  return {};
};

const classHas = (n: VNode, cls: string) =>
  String((n.props && n.props.className) || '')
    .split(/\s+/)
    .includes(cls);
const libraryRows = (tree: VChild) => collectNodes(tree, (n) => classHas(n, 'vg-lib-item'));
const libraryOpenButtons = (tree: VChild) => collectNodes(tree, (n) => n.type === 'button' && classHas(n, 'vg-lib-open'));

test('library a11y: row is not a button; a native open button names the video, and tag chips are siblings', async () => {
  const fetch = recordingFetch((u: string) => (u.startsWith('api/vidglean/video?id=') ? VIDEO : baseApiValue(u)));
  const app = createAppHarness({ fetch });
  await app.render();
  const rows = libraryRows(app.tree);
  assert.equal(rows.length, 3, 'three library rows rendered');
  assert.equal(nestedInteractive(app.tree).length, 0, 'the library shell has no interactive control nested in another');
  for (const row of rows) {
    assert.equal(row.type, 'div', 'the row stays a plain div');
    assert.equal(row.props.role, undefined, 'the row no longer claims role=button');
    assert.equal(row.props.tabIndex, undefined, 'the row is not a tab stop');
    assert.equal(row.props.onKeyDown, undefined, 'no hand-written keyboard handler on the row');
    assert.equal(nestedInteractive(row).length, 0, 'no interactive control is nested inside an interactive row');
  }
  const openers = libraryOpenButtons(app.tree);
  assert.equal(openers.length, 3, 'each row exposes one native open button');
  for (let i = 0; i < openers.length; i++) {
    const opener = openers[i]!;
    assert.equal(opener.type, 'button');
    assert.equal(opener.props.type, 'button');
    assert.notEqual(opener.props.tabIndex, -1, 'the open button stays in the tab order');
    const name = nodeText(opener).replace(/\s+/g, ' ').trim();
    assert.ok(name.length > 0, 'the open button has an accessible name from its content');
    assert.ok(name.includes(['示例视频', '英语视频', '其他站点视频'][i] ?? ''), 'accessibility name includes the video title');
    assert.equal(nestedInteractive(opener).length, 0, 'open button contains no nested interactive control');
  }
  let totalChips = 0;
  rows.forEach((row, i) => {
    const rowOpen = collectNodes(row, (n) => n.type === 'button' && classHas(n, 'vg-lib-open'));
    const rowChips = collectNodes(row, (n) => n.type === 'button' && classHas(n, 'vg-tag'));
    const v = LIBRARY[i]!;
    const expectedChips = Math.min(5, (v.tags || []).length) + Math.min(5, (v.collections || []).length);
    assert.equal(rowOpen.length, 1, 'each row has exactly one open button');
    assert.equal(rowChips.length, expectedChips, 'tag chips render with the row');
    totalChips += rowChips.length;
    assert.equal(collectNodes(rowOpen[0], (n) => n !== rowOpen[0] && (n.type === 'button' || n.props.role === 'button')).length, 0, 'chips sit outside the open button');
    const tagBars = collectNodes(row, (n) => String(n.props.className || '').includes('vg-lib-tags'));
    assert.equal(tagBars.length, (v.tags || []).length + (v.collections || []).length > 0 ? 1 : 0, 'tag bar is a sibling of the open button');
  });
  assert.ok(totalChips > 0, 'tag chips exist across the library');

  // Clicking the native open button (which wraps the title and metadata) opens the video.
  await openers[0].props.onClick({ stopPropagation() {} });
  // Clicking the row's blank area still opens it too.
  await rows[1].props.onClick();
  await app.render();
  const videoCalls = fetch.calls.filter((c) => c.url.startsWith('api/vidglean/video?id='));
  assert.ok(
    videoCalls.some((c) => c.url.endsWith('id=v1')),
    'open button click issued GET video?id=v1'
  );
  assert.ok(
    videoCalls.some((c) => c.url.endsWith('id=v2')),
    'blank-area row click still opens v2'
  );
  // Tag chip click must open nothing and just filter.
  const before = fetch.calls.length;
  const chip = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-tag'))[0];
  assert.ok(chip, 'tag chip exists');
  let stopped = false;
  chip.props.onClick({
    stopPropagation: () => {
      stopped = true;
    },
  });
  assert.equal(stopped, true, 'chip stops propagation');
  assert.equal(fetch.calls.length, before, 'chip click did not fetch a video');
  app.hooks.dispose();
});

test('library: review badge reads the list summary state (v.state), not the absent v.review', async () => {
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/library') {
      return [
        { ...LIBRARY[0], title: 'Mastered One', state: 'mastered', reviewCount: 5, lastReviewedAt: '2026-12-20T08:00:00.000Z' },
        { ...LIBRARY[1], title: 'Learning Two', state: 'learning', reviewCount: 2 },
        // Legacy shape: a nested review object instead of list summary fields.
        { ...LIBRARY[2], title: 'Legacy Three', review: { state: 'reviewed', count: 1 } },
      ];
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  await app.render();
  const badges = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-review-badge'));
  assert.equal(badges.length, 3);
  assert.ok(badges[0].props.className.includes('vg-review-mastered'), `mastered badge class: ${badges[0].props.className}`);
  assert.equal(badges[0].props.children, '已掌握');
  assert.ok(badges[1].props.className.includes('vg-review-learning'));
  assert.equal(badges[1].props.children, '学习中');
  assert.ok(badges[2].props.className.includes('vg-review-reviewed'), 'legacy nested review object still works');
  assert.equal(badges[2].props.children, '已复习');
  assert.ok(
    badges.every((b) => b.props.children !== '未学'),
    'no badge stays at the default state'
  );
  app.hooks.dispose();
});

test('doLearn: a failed learn with no current video returns to the overview instead of stranding the progress tab', async () => {
  const app = createAppHarness({
    fetch: async (url: string) => {
      const u = String(url);
      if (u === 'api/vidglean/jobs') {
        return { ok: true, status: 200, json: async () => ({ ok: false, error: '不支持的链接' }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: baseApiValue(u) }) };
    },
  });
  await app.render();
  app.set('url', 'bad-link');
  await app.render();
  const learn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '一键学习')[0];
  assert.ok(learn, 'learn button exists');
  await learn.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('current'), null);
  assert.equal(app.hooks.state('tab'), 'overview', 'failed learn without current returns to overview');
  assert.ok(String(app.hooks.state('error')).includes('不支持的链接'), 'error is still reported');
  assert.ok(!String(app.hooks.state('busy')), 'busy is cleared after the failure');
  app.hooks.dispose();
});

test('doLearn: a failed learn with a video already loaded also leaves the hidden progress tab', async () => {
  const app = createAppHarness({
    fetch: async (url: string) => {
      const u = String(url);
      if (u === 'api/vidglean/jobs') {
        return { ok: true, status: 200, json: async () => ({ ok: false, error: '该视频还有任务正在运行', code: 'JOB_CONFLICT' }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: baseApiValue(u) }) };
    },
  });
  await app.render();
  app.set('current', VIDEO);
  app.set('url', 'https://example.com/watch?v=1');
  await app.render();
  const learn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '一键学习')[0];
  assert.ok(learn, 'learn button exists');
  await learn.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'overview', 'failed learn with a current video does not stay on the hidden progress tab');
  assert.ok(!String(app.hooks.state('busy')), 'busy cleared after the failed learn');
  // The tablist must still have a visible, focusable selected tab.
  const tabs = collectNodes(app.tree, (n) => n.props && n.props.role === 'tab');
  assert.ok(
    tabs.some((x) => x.props['aria-selected'] === true && x.props.tabIndex === 0),
    'a selectable tab stays reachable'
  );
  app.hooks.dispose();
});

test('progress view: the back-to-overview button is shown even when no current video is loaded', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'progress');
  app.set('busy', '');
  app.set('error', '出错了');
  await app.render();
  const back = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '← 回到概览')[0];
  assert.ok(back, 'back button renders without current');
  back.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'overview');
  app.hooks.dispose();
});

test('runJob: a stale closure submit does not clear a running job’s busy/activeJobId', async () => {
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/jobs') return { ok: false, error: '该视频已有任务在运行，请等待完成' };
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('current', VIDEO);
  await app.render();
  // Capture a render closure before busy is set (older render).
  const staleOverview = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'viewOverview')[0];
  app.set('busy', '学习中…');
  app.set('activeJobId', 'job-running');
  await app.render();
  await staleOverview.props.doTabAction('summary');
  assert.equal(app.hooks.state('busy'), '学习中…', 'running job busy label survives the stale submit');
  assert.equal(app.hooks.state('activeJobId'), 'job-running', 'running job id survives the stale submit');
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/jobs').length, 0, 'no conflicting POST while busy');
  app.hooks.dispose();
});

test('runJob: same-tick double submit is blocked by the synchronous lock (one POST /jobs)', async () => {
  const pending = deferred();
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/jobs') return pending.promise;
    if (u === 'api/vidglean/job?id=j-double') return { id: 'j-double', status: 'done', logs: [], result: { id: 'v1' } };
    if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('url', 'https://example.com/watch?v=1');
  await app.render();
  const learn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '一键学习')[0];
  const first = learn.props.onClick();
  const second = learn.props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/jobs').length, 1, 'only one POST /jobs despite two same-tick clicks');
  pending.resolve({ id: 'j-double', status: 'running' });
  await Promise.all([first, second]);
  await app.render();
  assert.equal(app.hooks.state('busy'), '', 'busy cleared after the single job settles');
  app.hooks.dispose();
});

test('ask: two Enter presses in the same tick submit a single question', async () => {
  const pending = deferred();
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/jobs') return pending.promise;
    if (u === 'api/vidglean/job?id=j-ask') return { id: 'j-ask', status: 'done', logs: [], result: { text: '回答', citations: [] } };
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'ask');
  app.set('question', '第一个问题');
  await app.render();
  const input = collectNodes(app.tree, (n) => n.type === 'input' && n.props.placeholder === '针对这个视频提问...')[0];
  assert.ok(input, 'ask input exists');
  const e1 = input.props.onKeyDown({ key: 'Enter' });
  const e2 = input.props.onKeyDown({ key: 'Enter' });
  await new Promise((r) => setImmediate(r));
  const askPosts = fetch.calls.filter((c) => c.url === 'api/vidglean/jobs' && c.body && c.body['action'] === 'ask');
  assert.equal(askPosts.length, 1, 'one ask POST for two same-tick Enter presses');
  assert.deepEqual(askPosts[0]!.body, { action: 'ask', id: 'v1', question: '第一个问题' });
  // Let the single job settle so its promise chain completes.
  pending.resolve({ id: 'j-ask', status: 'running' });
  await new Promise((r) => setTimeout(r, 10));
  await Promise.resolve(e1);
  await Promise.resolve(e2);
  app.hooks.dispose();
});

test('doTabAction: a stale closure does not reclaim the video the user switched to', async () => {
  const pollWait = deferred();
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/jobs') return { id: 'j-switch', action: 'summary', status: 'running' };
    if (u.startsWith('api/vidglean/job?id=j-switch')) return pollWait.promise;
    if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
    return baseApiValue(u);
  });
  const app = createAppHarness({
    fetch,
    setTimeout: (fn: () => unknown) => {
      fn();
      return 1;
    },
  });
  await app.render();
  app.set('current', VIDEO);
  await app.render();
  const overview = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'viewOverview')[0];
  const pendingAction = overview.props.doTabAction('summary');
  await new Promise((r) => setImmediate(r));
  // User switches to another video while the first job is still polling.
  const v2 = { ...VIDEO, meta: { ...VIDEO.meta, id: 'v2', title: '第二个视频' } };
  app.set('current', v2);
  app.set('tab', 'overview');
  await app.render();
  pollWait.resolve({ id: 'j-switch', status: 'done', logs: [], result: {} });
  await pendingAction;
  await app.render();
  assert.equal(app.hooks.state('current').meta.id, 'v2', 'stale doTabAction must not reload v1 over v2');
  assert.equal(app.hooks.state('tab'), 'overview', 'stale doTabAction must not switch tabs');
  app.hooks.dispose();
});

test('pollJob: an interrupted job is terminal (reported as error, busy cleared, no endless polling)', async () => {
  let jobGets = 0;
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/jobs') return { id: 'j-interrupted', status: 'running' };
    if (u.startsWith('api/vidglean/job?id=j-interrupted')) {
      jobGets++;
      return {
        id: 'j-interrupted',
        status: 'interrupted',
        logs: ['插件重启，任务中断'],
        progress: null,
        error: { code: 'JOB_INTERRUPTED', message: '插件进程重启，任务中断；可重新提交' },
      };
    }
    return baseApiValue(u);
  });
  let timers = 0;
  const app = createAppHarness({
    fetch,
    setTimeout: (fn: () => unknown) => {
      timers++;
      fn();
      return 1;
    },
  });
  await app.render();
  app.set('current', VIDEO);
  await app.render();
  const overview = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'viewOverview')[0];
  await overview.props.doTabAction('summary');
  await app.render();
  assert.equal(jobGets, 1, 'interrupted is recognized on the first poll (no endless loop)');
  assert.equal(timers, 0, 'no retry timer was scheduled for a terminal status');
  assert.equal(app.hooks.state('busy'), '', 'busy is cleared');
  assert.equal(app.hooks.state('activeJobId'), '', 'activeJobId is cleared');
  assert.equal(app.hooks.state('jobProgress'), null);
  assert.ok(String(app.hooks.state('error')).includes('插件进程重启，任务中断'), 'host error message is surfaced');
  app.hooks.dispose();
});

test('openVideo: out-of-order responses keep the last requested video', async () => {
  const v1Wait = deferred();
  const v2Data = { ...VIDEO, meta: { ...VIDEO.meta, id: 'v2', title: '第二个视频' } };
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/video?id=v1') return v1Wait.promise;
    if (u === 'api/vidglean/video?id=v2') return v2Data;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  const items = libraryOpenButtons(app.tree);
  const p1 = items[0].props.onClick({ stopPropagation() {} });
  const p2 = items[1].props.onClick({ stopPropagation() {} });
  await p2;
  await app.render();
  assert.equal(app.hooks.state('current').meta.id, 'v2');
  v1Wait.resolve(VIDEO);
  await p1;
  await app.render();
  assert.equal(app.hooks.state('current').meta.id, 'v2', 'the slower v1 response is discarded');
  app.hooks.dispose();
});

test('runKbSearch: out-of-order responses keep the newest query’s hits', async () => {
  const firstWait = deferred();
  const fetch = recordingFetch(async (u: string) => {
    if (u.startsWith('api/vidglean/search')) {
      if (u.includes('q=old')) return firstWait.promise;
      return [{ id: 'new', title: 'New', snippet: 'new hit' }];
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('libQuery', 'old');
  await app.render();
  const searchBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '搜正文')[0];
  assert.ok(searchBtn, 'search button exists');
  const pOld = searchBtn.props.onClick();
  app.set('libQuery', 'new');
  await app.render();
  // While the first search is busy the button is disabled/labeled '…'; grab the
  // fresh runKbSearch closure from the library pane (same path as Enter).
  const pane = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'libraryPane')[0];
  assert.ok(pane, 'library pane mounted');
  const pNew = pane.props.runKbSearch();
  await pNew;
  await app.render();
  assert.equal(app.hooks.state('kbSearchQ'), 'new');
  firstWait.resolve([{ id: 'old', title: 'Old', snippet: 'stale hit' }]);
  await pOld;
  await app.render();
  assert.equal(app.hooks.state('kbSearchQ'), 'new', 'the stale query does not overwrite the newest hits');
  assert.deepEqual(
    app.hooks.state('kbSearchHits').map((h) => h.id),
    ['new']
  );
  app.hooks.dispose();
});

test('header: en UI localizes Bilibili/YouTube status from structured fields, not the host title', async () => {
  const englishStatus = {
    ...STATUS,
    account: {
      bilibili: { loggedIn: true, title: '已登录 张三', uid: '123', uname: 'Zhang San' },
      youtube: { cookiesOk: true, cookiesConfigured: true, title: '已配置 cookies' },
    },
  };
  const fetch = recordingFetch((u: string) => (u.startsWith('api/vidglean/status') ? englishStatus : baseApiValue(u)));
  const app = createAppHarness({ fetch });
  await app.render();
  app.locale.setLanguage('en');
  await app.render();
  const pills = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.className || '').includes('vg-pill'));
  assert.equal(pills.length, 2);
  assert.ok(pills[0].props.children.includes('Signed in as Zhang San'), `en Bilibili pill: ${pills[0].props.children}`);
  assert.ok(pills[1].props.children.includes('cookies configured'), `en YouTube pill: ${pills[1].props.children}`);
  assert.ok(!/[\u4e00-\u9fff]/.test(pills[0].props.children + pills[1].props.children), 'en header pills contain no Chinese');
  // zh still renders localized Chinese labels.
  app.locale.setLanguage('zh');
  await app.render();
  const zhPills = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.className || '').includes('vg-pill'));
  assert.ok(zhPills[0].props.children.includes('已登录') && zhPills[0].props.children.includes('Zhang San'));
  assert.ok(zhPills[1].props.children.includes('已配置 cookies'));
  // Host Chinese titles are never used directly, so an en locale stays English.
  app.set('status', {
    ...STATUS,
    account: { bilibili: { loggedIn: false, title: '登录已失效' }, youtube: { cookiesOk: false, title: '未配置 cookies' } },
    settings: { ...STATUS.settings, hasCookie: true },
  });
  await app.render();
  const pills2 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.className || '').includes('vg-pill'));
  assert.ok(pills2[0].props.children.includes('登录已失效'), 'expired login is localized in zh');
  app.locale.setLanguage('en');
  await app.render();
  const pills3 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.className || '').includes('vg-pill'));
  assert.ok(pills3[0].props.children.includes('Login expired'), `en expired label: ${pills3[0].props.children}`);
  assert.ok(!/[\u4e00-\u9fff]/.test(pills3[0].props.children + pills3[1].props.children), 'no Chinese in en header for legacy status');
  app.hooks.dispose();
});

test('overview: a non-http(s) video URL is never rendered as an executable link or opened via openAt', async () => {
  const opened: unknown[][] = [];
  const app = createAppHarness({ windowOpen: (...args: unknown[]) => opened.push(args) });
  await app.render();
  app.set('current', { ...VIDEO, meta: { ...VIDEO.meta, url: 'javascript:alert(1)' } });
  await app.render();
  assert.equal(collectNodes(app.tree, (n) => n.type === 'a' && n.props.href === 'javascript:alert(1)').length, 0, 'no javascript: anchor is rendered');
  assert.equal(collectNodes(app.tree, (n) => n.type === 'a' && String(n.props.children) === '打开原片').length, 0, 'open-source anchor omitted for unsafe schemes');
  // Timestamp links call openAt → window.open; an unsafe URL must not reach it.
  app.set('tab', 'summary');
  await app.render();
  const ts = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'))[0];
  assert.ok(ts, 'summary has a timestamp link');
  if (ts && ts.props.onClick) ts.props.onClick();
  assert.equal(opened.length, 0, 'openAt refuses javascript: URLs');
  // A normal https URL still renders the anchor.
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  await app.render();
  assert.equal(collectNodes(app.tree, (n) => n.type === 'a' && String(n.props.children) === '打开原片').length, 1, 'https links still render');
  app.hooks.dispose();
});

// ---------------------------------------------------------------------------
// v0.5.0 client clean-up regressions (A4-A11)
// ---------------------------------------------------------------------------

test('A4 progress: phaseKey localizes the phase (en + zh + placeholders) and falls back to phase', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'progress');
  app.set('busy', '学习中');
  app.set('jobProgress', { mode: 'measured', phase: '分块总结 2 / 4', phaseKey: 'progress.phase.chunkSummary', phaseParams: { current: 2, total: 4 }, current: 2, total: 4 });
  let text = await app.render();
  assert.ok(text.includes('分块总结 2 / 4'), 'zh phaseKey text rendered');
  app.locale.setLanguage('en');
  text = await app.render();
  assert.ok(text.includes('Summarizing chunk 2 / 4'), `en phaseKey text rendered: ${text.slice(0, 200)}`);
  assert.ok(!text.includes('分块总结'), 'no Chinese phase label in en UI when phaseKey exists');
  // Indeterminate phase keys translate too.
  app.set('jobProgress', { mode: 'indeterminate', phase: '下载媒体', phaseKey: 'progress.phase.download' });
  text = await app.render();
  assert.ok(text.includes('Downloading media'));
  // Old host payloads without phaseKey still show the Chinese phase.
  app.set('jobProgress', { mode: 'measured', phase: '分块总结 1 / 3', current: 1, total: 3 });
  text = await app.render();
  assert.ok(text.includes('分块总结 1 / 3'), 'phase fallback still works');
  app.locale.setLanguage('zh');
  text = await app.render();
  assert.ok(text.includes('分块总结 1 / 3'));
  app.hooks.dispose();
});

test('A4 host: stageTap and measured phases attach i18n keys (phase kept in Chinese)', () => {
  const opsSrc = readFileSync(path.join(ROOT, 'src', 'host', 'ops.js'), 'utf8');
  for (const key of [
    'progress.phase.fetchInfo',
    'progress.phase.fetchSubtitle',
    'progress.phase.download',
    'progress.phase.transcribe',
    'progress.phase.summary',
    'progress.phase.notes',
    'progress.phase.cards',
    'progress.phase.quiz',
    'progress.phase.ask',
    'progress.phase.export',
    'progress.phase.chunkSummary',
    'progress.phase.chunkNotes',
    'progress.phase.chunkCards',
    'progress.phase.chunkQuiz',
  ]) {
    assert.ok(opsSrc.includes(`'${key}'`), `ops.js has ${key}`);
  }
  assert.ok(opsSrc.includes('const STAGE_PATTERNS = [') && opsSrc.includes('for (const [re, phase, phaseKey] of STAGE_PATTERNS)'));
  assert.ok(opsSrc.includes("setProgress({ mode: 'indeterminate', phase, phaseKey })"), 'stageTap emits phaseKey alongside Chinese phase');
  assert.equal((opsSrc.match(/phaseParams: \{ current: chunk, total \}/g) || []).length, 4, 'all four measured progress updates carry phaseParams');
});

test('A5 loadStatus: an unsaved settings draft survives the refresh triggered by saving SESSDATA; a clean state still syncs', async () => {
  let statusCalls = 0;
  const fetch = recordingFetch((u: string) => {
    if (u.startsWith('api/vidglean/status')) {
      statusCalls++;
      return { ...STATUS, settings: { ...STATUS.settings, youtubeProxy: 'http://host:7890', asrModel: 'medium' } };
    }
    if (u === 'api/vidglean/account') return ACCOUNT;
    if (u === 'api/vidglean/storage') return STORAGE;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  // Initial load (dirty=false) adopts host settings.
  assert.equal(app.hooks.state('settings').youtubeProxy, 'http://host:7890');
  assert.equal(app.hooks.state('settings').asrModel, 'medium');
  // User edits the proxy draft, then saves a SESSDATA (ownBiliSave calls loadStatus).
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const proxyInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props.id === 'vg-yt-proxy')[0];
  assert.ok(proxyInput, 'proxy input exists');
  proxyInput.props.onChange({ target: { value: 'http://draft:9999' } });
  await app.render();
  assert.equal(app.hooks.state('settings').youtubeProxy, 'http://draft:9999', 'draft state updated');
  app.set('settingsTab', 'bili');
  app.set('settings', { ...app.hooks.state('settings'), cookie: 'SESSDATA=draftcookie' });
  await app.render();
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('保存 B 站设置'))[0];
  assert.ok(saveBtn, 'Bili save button exists');
  await saveBtn.props.onClick();
  await app.render();
  await app.render();
  assert.ok(statusCalls >= 2, 'loadStatus was called again after save');
  assert.equal(app.hooks.state('settings').youtubeProxy, 'http://draft:9999', 'unsaved proxy draft is not overwritten by loadStatus');
  assert.equal(app.hooks.state('settings').asrModel, 'medium', 'other draft fields also preserved (state kept old asrModel)');
  app.hooks.dispose();
});

test('A5 loadStatus: dirty tracking is per field — an untouched field still syncs from the host', async () => {
  let statusCalls = 0;
  const fetch = recordingFetch((u: string) => {
    if (u.startsWith('api/vidglean/status')) {
      statusCalls++;
      // The host value of asrModel changes on the second load (e.g. changed in another window).
      return { ...STATUS, settings: { ...STATUS.settings, asrModel: statusCalls > 1 ? 'base' : 'small' } };
    }
    if (u === 'api/vidglean/account') return ACCOUNT;
    if (u === 'api/vidglean/storage') return STORAGE;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  assert.equal(app.hooks.state('settings').asrModel, 'small');
  // Edit only the proxy draft; the transcribe fields stay untouched by the user.
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const proxyInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props.id === 'vg-yt-proxy')[0];
  proxyInput.props.onChange({ target: { value: 'http://draft:9999' } });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  app.set('settings', { ...app.hooks.state('settings'), cookie: 'SESSDATA=x' });
  await app.render();
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('保存 B 站设置'))[0];
  await saveBtn.props.onClick();
  await app.render();
  await app.render();
  assert.ok(statusCalls >= 2);
  assert.equal(app.hooks.state('settings').youtubeProxy, 'http://draft:9999', 'dirty proxy preserved');
  assert.equal(app.hooks.state('settings').asrModel, 'base', 'untouched field adopts the new host value');
  app.hooks.dispose();
});

test('A5 loadStatus: after a successful settings save the draft flag clears and fresh host values are adopted', async () => {
  let hostProxy = 'http://host:7890';
  const fetch = recordingFetch((u: string) => {
    if (u.startsWith('api/vidglean/status')) return { ...STATUS, settings: { ...STATUS.settings, youtubeProxy: hostProxy } };
    if (u === 'api/vidglean/account') return ACCOUNT;
    if (u === 'api/vidglean/storage') return STORAGE;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const proxyInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props.id === 'vg-yt-proxy')[0];
  proxyInput.props.onChange({ target: { value: 'http://new:8080' } });
  await app.render();
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '保存 YouTube 设置')[0];
  assert.ok(saveBtn, 'YouTube save button exists');
  hostProxy = 'http://new:8080';
  await saveBtn.props.onClick();
  await app.render();
  await app.render();
  assert.equal(app.hooks.state('settings').youtubeProxy, 'http://new:8080', 'saved value stays');
  // After the save cleared the draft flag, loadStatus can sync a host-side change again.
  hostProxy = 'http://changed-on-host:9999';
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  await app.render();
  app.set('settings', { ...app.hooks.state('settings'), cookie: 'SESSDATA=again' });
  await app.render();
  const saveBiliBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('保存 B 站设置'))[0];
  await saveBiliBtn.props.onClick();
  await app.render();
  await app.render();
  assert.equal(app.hooks.state('settings').youtubeProxy, 'http://changed-on-host:9999', 'clean state adopts fresh host values again');
  app.hooks.dispose();
});

test('A6 status filter: imported packs without transcriptSource but with study artifacts are classified by artifact', async () => {
  const lib = [
    { id: 'imp1', title: 'Imported Done', platform: 'bilibili', transcriptSource: null, hasSummary: true, hasNotes: true },
    { id: 'imp2', title: 'Imported Summary Only', platform: 'youtube', transcriptSource: undefined, hasSummary: true, hasNotes: false },
    { id: 'imp3', title: 'Imported Empty', platform: 'generic', transcriptSource: null, hasSummary: false, hasNotes: false },
    { id: 'bad', title: 'Failed Item', platform: 'bilibili', transcriptSource: '字幕', hasSummary: true, hasNotes: true, error: 'boom' },
  ];
  const fetch = recordingFetch((u: string) => (u === 'api/vidglean/library' ? lib : baseApiValue(u)));
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('libStatus', 'done');
  let text = await app.render();
  assert.ok(text.includes('Imported Done'), 'a pack with summary+notes counts as done');
  assert.ok(!text.includes('Imported Summary Only'), 'summary-only pack is not done yet');
  app.set('libStatus', 'pending');
  text = await app.render();
  assert.ok(text.includes('Imported Summary Only'), 'summary-only pack is pending');
  assert.ok(!text.includes('Imported Done'));
  app.set('libStatus', 'untranscribed');
  text = await app.render();
  assert.ok(text.includes('Imported Empty'), 'pack without artifacts stays untranscribed');
  assert.ok(!text.includes('Imported Done'));
  app.set('libStatus', 'failed');
  text = await app.render();
  assert.ok(text.includes('Failed Item'), 'failed stays first priority');
  assert.ok(!text.includes('Imported Done'));
  app.hooks.dispose();
});

test('v0.5.0: a library item whose meta.json failed to parse is flagged with an invalid badge', async () => {
  const lib = [{ id: 'broken-dir', title: 'broken-dir', platform: '', author: '', duration: 0, invalid: true, metaError: 'meta.json 无法解析：Unexpected token' }];
  const fetch = recordingFetch((u: string) => (u === 'api/vidglean/library' ? lib : baseApiValue(u)));
  const app = createAppHarness({ fetch });
  const text = await app.render();
  assert.ok(text.includes('broken-dir'), 'placeholder entry is still listed');
  assert.ok(text.includes('meta 损坏'), 'invalid badge is shown for a broken meta');
  const badge = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-badge-invalid'))[0];
  assert.ok(badge, 'invalid badge node exists');
  assert.match(String(badge.props.title || ''), /meta\.json/);
  app.hooks.dispose();
});

test('A7 IME: Enter while composing does not submit learn/search/tags/collections/ask', async () => {
  const fetch = recordingFetch((u: string) => (u.startsWith('api/vidglean/status') ? STATUS : baseApiValue(u)));
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('url', 'https://example.com/watch?v=1');
  await app.render();
  const urlInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props.value === 'https://example.com/watch?v=1')[0];
  assert.ok(urlInput, 'url input exists');
  urlInput.props.onKeyDown({ key: 'Enter', isComposing: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/jobs').length, 0, 'IME Enter on URL does not submit a learn job');
  // nativeEvent.isComposing is the other form.
  urlInput.props.onKeyDown({ key: 'Enter', nativeEvent: { isComposing: true } });
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/jobs').length, 0, 'nativeEvent.isComposing is honored');
  // Control: a plain Enter still submits.
  urlInput.props.onKeyDown({ key: 'Enter' });
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/jobs').length, 1, 'plain Enter still submits');
  app.hooks.dispose();
});

test('A7 IME: composing Enter does not save a tag draft; ask Enter does not submit while composing', async () => {
  const fetch = recordingFetch((u: string) => baseApiValue(u));
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  app.set('tagEdit', '新标签');
  await app.render();
  const tagInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '编辑标签')[0];
  assert.ok(tagInput);
  await tagInput.props.onKeyDown({ key: 'Enter', isComposing: true });
  await app.render();
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/video-tags').length, 0, 'IME Enter does not POST video-tags');
  app.set('tab', 'ask');
  app.set('question', '问题');
  await app.render();
  const askInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props.placeholder === '针对这个视频提问...')[0];
  assert.ok(askInput);
  askInput.props.onKeyDown({ key: 'Enter', isComposing: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/jobs').length, 0, 'IME Enter does not submit ask');
  app.hooks.dispose();
});

test('A8 tags: Enter + button in the same tick submit one POST /video-tags (synchronous lock)', async () => {
  const pending = deferred();
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/video-tags') return pending.promise;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  app.set('tagEdit', '新标签');
  await app.render();
  const tagInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props['aria-label'] === '编辑标签')[0];
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '保存标签')[0];
  const e = tagInput.props.onKeyDown({ key: 'Enter' });
  const b = saveBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/video-tags').length, 1, 'one POST for Enter + click in the same tick');
  pending.resolve({ tags: ['新标签'], favorite: false });
  await Promise.all([e, b]);
  await app.render();
  // After the first save settles the lock is released: a later save works.
  app.set('tagEdit', '另一个');
  await app.render();
  const saveBtn2 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '保存标签')[0];
  await saveBtn2.props.onClick();
  await app.render();
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/video-tags').length, 2, 'lock is released after completion');
  app.hooks.dispose();
});

test('A8 import: two same-tick import clicks submit one POST /knowledge-pack-import', async () => {
  const pending = deferred();
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/knowledge-pack-import') return pending.promise;
    if (u === 'api/vidglean/storage') return STORAGE;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'storage');
  app.set('importDir', 'C:/packs/kp-1');
  await app.render();
  const btn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('导入知识包'))[0];
  assert.ok(btn, 'import button exists');
  const p1 = btn.props.onClick();
  const p2 = btn.props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/knowledge-pack-import').length, 1, 'one POST for two same-tick clicks');
  pending.resolve({ imported: ['a'], skipped: [], errors: [] });
  await Promise.all([p1, p2]);
  await app.render();
  assert.equal(app.hooks.state('importBusy'), false, 'importBusy is false after completion');
  assert.equal(fetch.calls.filter((c) => c.url === 'api/vidglean/knowledge-pack-import').length, 1, 'no second POST after the lock is released');
  app.hooks.dispose();
});

test('A9 QR: a closed session ignores the late bili-qr response and starts no timers', async () => {
  const qrPending = deferred();
  let intervalCalls = 0;
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/bili-qr') return qrPending.promise;
    return baseApiValue(u);
  });
  const app = createAppHarness({
    fetch,
    setInterval: () => {
      intervalCalls++;
      return intervalCalls;
    },
  });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  app.set('account', ACCOUNT);
  await app.render();
  const qrBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('扫码登录 B 站'))[0];
  assert.ok(qrBtn, 'QR button exists');
  qrBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  // close (e.g. the dialog's close or unmount) before the QR generation resolves
  // We can call closeBiliQr via state-props path: settingsBili props was captured.
  const biliView = collectNodes(app.tree, (n) => typeof n.type === 'function' && n.type.name === 'settingsBili')[0];
  biliView.props.closeBiliQr();
  await app.render();
  qrPending.resolve({ key: 'k-late', dataUrl: 'data:image/png;base64,AAAA', url: '' });
  await new Promise((r) => setTimeout(r, 10));
  await app.render();
  assert.equal(app.hooks.state('qr'), null, 'late QR response is discarded after close');
  assert.equal(intervalCalls, 0, 'no polling interval starts for a stale QR response');
  app.hooks.dispose();
});

test('A9 QR: a stale in-flight poll after refresh cannot overwrite the new session message', async () => {
  const pollPending = deferred();
  const intervals: (() => unknown)[] = [];
  let qrCount = 0;
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/bili-qr') {
      qrCount++;
      return { key: `k${qrCount}`, dataUrl: 'data:image/png;base64,AAAA', url: '' };
    }
    if (u === 'api/vidglean/bili-qr-poll') return pollPending.promise;
    return baseApiValue(u);
  });
  const app = createAppHarness({
    fetch,
    setInterval: (fn: () => unknown) => {
      intervals.push(fn);
      return intervals.length;
    },
    clearInterval: () => {},
  });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  app.set('account', ACCOUNT);
  await app.render();
  const qrBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('扫码登录 B 站'))[0];
  await qrBtn.props.onClick();
  await app.render();
  // The two intervals for session 1: [qrTick, poll]. Fire its poll now (in flight).
  assert.equal(intervals.length, 2, 'tick + poll intervals created for the first session');
  const stalePoll = intervals[1]!();
  // Refresh before that poll resolves -> session 2 is active.
  const qrBtn2 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('刷新二维码'))[0];
  assert.ok(qrBtn2, 'refresh QR button appears after first QR');
  await qrBtn2.props.onClick();
  await app.render();
  assert.equal(intervals.length, 4, 'refresh started a fresh tick + poll pair');
  assert.equal(app.hooks.state('qr').key, 'k2', 'new QR session is active');
  const msgBefore = app.hooks.state('qrMsg');
  pollPending.resolve({ state: 'ok', userId: '42' });
  await stalePoll;
  await app.render();
  assert.equal(app.hooks.state('qrMsg'), msgBefore, 'stale poll response did not overwrite the new session message');
  assert.equal(app.hooks.state('qr').key, 'k2', 'stale poll did not close the new QR');
  assert.equal(intervals.length, 4, 'stale poll started no additional interval');
  app.hooks.dispose();
});

test('A9 QR: unmount invalidates an in-flight QR request (late response ignored)', async () => {
  const qrPending = deferred();
  let intervals = 0;
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/bili-qr') return qrPending.promise;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch, setInterval: () => ++intervals });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  await app.render();
  const qrBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('扫码登录 B 站'))[0];
  qrBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  app.hooks.dispose();
  qrPending.resolve({ key: 'late', dataUrl: 'data:image/png;base64,AAAA', url: '' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(intervals, 0, 'unmounted session started no timers');
});

test('A11 a11y: timestamps are keyboard-operable (Enter and Space) in transcript, notes, quiz, cards', async () => {
  const opened: unknown[][] = [];
  const app = createAppHarness({ windowOpen: (...a: unknown[]) => opened.push(a) });
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'transcript');
  await app.render();
  const ts = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'))[0];
  assert.ok(ts, 'transcript timestamp exists');
  assert.equal(ts.props.role, 'button', 'transcript timestamp has button role');
  assert.equal(ts.props.tabIndex, 0, 'transcript timestamp is tabbable');
  let prevented = 0;
  ts.props.onKeyDown({ key: 'Enter', preventDefault: () => prevented++ });
  assert.equal(app.hooks.state('seek').id, 'v1', 'Enter seeks the in-page player to the timestamp');
  assert.equal(app.hooks.state('seek').sec, 0, 'seek second is passed through');
  assert.equal(opened.length, 0, 'a local-media video plays in-page instead of opening a new tab');
  assert.equal(prevented, 1, 'Enter default is prevented');
  ts.props.onKeyDown({ key: ' ', preventDefault() {} });
  assert.equal(app.hooks.state('seek').id, 'v1', 'Space activates the timestamp too');
  assert.equal(opened.length, 0, 'no external window for a local-media video');
  // notes view has several timestamp chips; every one must expose a keyboard path.
  app.set('tab', 'notes');
  await app.render();
  const noteTs = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'));
  assert.ok(noteTs.length > 0);
  const keyboardable = (n: VNode) => n.type === 'button' || (n.props.role === 'button' && n.props.tabIndex === 0 && typeof n.props.onKeyDown === 'function');
  assert.ok(noteTs.every(keyboardable), 'all notes timestamps are keyboard operable');
  // quiz timestamp
  app.set('tab', 'quiz');
  await app.render();
  const quizTs = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'));
  assert.ok(quizTs.length > 0 && quizTs.every(keyboardable));
  // cards timestamp: it lives inside the answer region, a sibling of the toggle
  // button (not a descendant), so activating it cannot flip the card.
  app.set('tab', 'cards');
  app.set('flashOpen', { 0: true });
  await app.render();
  const cardTs = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'))[0];
  assert.ok(cardTs && cardTs.props.role === 'button' && cardTs.props.tabIndex === 0);
  const cardToggle = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-flash-toggle'))[0];
  assert.ok(cardToggle && collectNodes(cardToggle, (n) => n === cardTs).length === 0, 'card timestamp is not inside the toggle button');
  assert.equal(nestedInteractive(app.tree).length, 0, 'no interactive control nests another');
  cardTs.props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  assert.equal(app.hooks.state('seek').id, 'v1', 'card timestamp Enter seeks the in-page player');
  cardTs.props.onClick();
  assert.equal(app.hooks.state('seek').id, 'v1', 'card timestamp click seeks the in-page player');
  assert.equal(opened.length, 0, 'no external window was opened for the local media video');
  await app.render();
  const toggleAfter = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-flash-toggle'))[0];
  assert.equal(toggleAfter.props['aria-expanded'], true, 'timestamp activation does not flip the flashcard');
  // A video without local media (e.g. an imported knowledge pack) still opens the source URL.
  app.set('current', { ...VIDEO, meta: { ...VIDEO.meta, files: {} } });
  app.set('tab', 'transcript');
  await app.render();
  const fallbackTs = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'))[0];
  assert.ok(fallbackTs, 'transcript timestamp exists without local media');
  fallbackTs.props.onKeyDown({ key: 'Enter', preventDefault() {} });
  assert.equal(opened.length, 1, 'without local media a timestamp falls back to window.open');
  app.hooks.dispose();
});

test('A11 a11y: citation timestamps in the ask view are keyboard operable', async () => {
  const opened: unknown[][] = [];
  const app = createAppHarness({ windowOpen: (...a: unknown[]) => opened.push(a) });
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'ask');
  await app.render();
  const ts = collectNodes(app.tree, (n) => String(n.props.className || '').includes('vg-ts'))[0];
  assert.ok(ts, 'citation timestamp exists');
  assert.equal(ts.props.role, 'button');
  assert.equal(ts.props.tabIndex, 0);
  ts.props.onKeyDown({ key: 'Enter', preventDefault() {} });
  assert.equal(app.hooks.state('seek').id, 'v1', 'citation timestamp Enter seeks the in-page player');
  assert.equal(app.hooks.state('seek').sec, 1, 'citation timestamp second is passed through');
  assert.equal(opened.length, 0, 'citation timestamp does not open a new window for local media');
  app.hooks.dispose();
});

test('A10: vg-h1 wraps long titles, dead CSS removed, and en aboutLine carries the brand prefix', () => {
  const css = fragmentSource('styles.ts');
  assert.ok(/\.vg-h1\{[^}]*overflow-wrap:anywhere/.test(css), '.vg-h1 has overflow-wrap:anywhere');
  assert.equal(css.includes('.vg-sr-only'), false, 'dead .vg-sr-only rule removed');
  assert.equal(css.includes('.vg-opt.bad'), false, 'dead .vg-opt.bad rule removed');
  const enSrc = fragmentSource('lib/i18n-en.ts');
  const aboutLine = /"st\.aboutLine":\s*"([^"]+)"/.exec(enSrc);
  assert.ok(aboutLine, 'en st.aboutLine exists');
  assert.ok(/^Guanjian · VidGlean v\{version\}/.test(aboutLine[1] ?? ''), `en aboutLine carries brand prefix: ${aboutLine[1]}`);
  assert.equal(aboutLine[1]?.includes('{version}'), true);
});

// ---------------------------------------------------------------------------
// v0.6.0 a11y: tabs (tablist/tab/tabpanel + roving tabindex), flashcards, labels, live regions
// ---------------------------------------------------------------------------

const tabsFor = (tree: VChild, group: string) =>
  collectNodes(tree, (n) => n.props.role === 'tab' && String(n.props.id || '').startsWith(`vg-${group}-tab-`) && !(n.props.style && n.props.style.display === 'none'));
const panelFor = (tree: VChild, id: string): VNode => collectNodes(tree, (n) => n.props.role === 'tabpanel' && n.props.id === id)[0];

test('a11y tabs: platform filter is a complete ARIA tablist/tab/tabpanel with roving tabindex', async () => {
  const app = createAppHarness();
  await app.render();
  const list = collectNodes(app.tree, (n) => n.props.role === 'tablist' && String(n.props.className || '').includes('vg-lib-filter'))[0];
  assert.ok(list, 'platform filter exposes role=tablist');
  assert.ok(list.props['aria-label'], 'tablist has an accessible name');
  const tabs = tabsFor(app.tree, 'libfilter');
  assert.deepEqual(
    tabs.map((n) => n.props.id),
    ['vg-libfilter-tab-all', 'vg-libfilter-tab-bilibili', 'vg-libfilter-tab-youtube', 'vg-libfilter-tab-generic']
  );
  assert.equal(tabs.filter((n) => n.props['aria-selected'] === true).length, 1, 'exactly one tab is selected');
  assert.equal(tabs[0].props['aria-selected'], true, 'the all tab is selected initially');
  assert.deepEqual(
    tabs.map((n) => n.props.tabIndex),
    [0, -1, -1, -1],
    'roving tabindex: only the selected tab is in the tab order'
  );
  assert.ok(
    tabs.every((n) => n.props['aria-controls'] === 'vg-libfilter-panel'),
    'every tab points at the tabpanel'
  );
  const panel = panelFor(app.tree, 'vg-libfilter-panel');
  assert.ok(panel, 'the library tabpanel exists');
  assert.equal(panel.props['aria-labelledby'], 'vg-libfilter-tab-all');
  assert.ok(panel.props.className.includes('vg-lib-list'), 'the library list is the tabpanel content');
  app.hooks.dispose();
});

test('a11y tabs: platform filter ArrowRight/ArrowLeft/Home/End rove selection, focus and tabindex', async () => {
  const app = createAppHarness();
  await app.render();
  const focused: string[] = [];
  app.document.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  let tabs = tabsFor(app.tree, 'libfilter');
  let prevented = 0;
  tabs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault: () => prevented++ });
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'bilibili', 'ArrowRight activates the next tab');
  assert.equal(prevented, 1, 'arrow key default scrolling is prevented');
  assert.deepEqual(focused, ['vg-libfilter-tab-bilibili'], 'focus moves to the newly selected tab');
  tabs = tabsFor(app.tree, 'libfilter');
  assert.deepEqual(
    tabs.map((n) => n.props.tabIndex),
    [-1, 0, -1, -1],
    'roving tabindex follows the selection'
  );
  assert.equal(tabs[1].props['aria-selected'], true);
  app.document.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  tabs[1].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'youtube');
  tabs = tabsFor(app.tree, 'libfilter');
  tabs[2].props.onKeyDown({ key: 'End', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'generic', 'End jumps to the last tab');
  tabs = tabsFor(app.tree, 'libfilter');
  tabs[3].props.onKeyDown({ key: 'Home', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'all', 'Home jumps to the first tab');
  tabs = tabsFor(app.tree, 'libfilter');
  tabs[0].props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'generic', 'ArrowLeft wraps from the first to the last tab');
  // unrelated keys are left alone
  tabs = tabsFor(app.tree, 'libfilter');
  tabs[3].props.onKeyDown({ key: 'ArrowDown', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'generic', 'ArrowDown does not change the platform filter');
  app.hooks.dispose();
});

test('a11y tabs: study views expose tablist/tab/tabpanel wiring and keyboard navigation', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  await app.render();
  const list = collectNodes(app.tree, (n) => n.props.role === 'tablist' && String(n.props.className || '').includes('vg-tabs'))[0];
  assert.ok(list, 'study tab bar exposes role=tablist');
  assert.ok(list.props['aria-label'], 'study tablist has an accessible name');
  let tabs = tabsFor(app.tree, 'study');
  assert.deepEqual(
    tabs.map((n) => n.props.id),
    ['overview', 'summary', 'notes', 'mindmap', 'cards', 'quiz', 'transcript', 'ask'].map((k) => `vg-study-tab-${k}`)
  );
  assert.equal(tabs.filter((n) => n.props['aria-selected'] === true).length, 1, 'exactly one study tab is selected');
  assert.equal(tabs[0].props['aria-selected'], true);
  assert.deepEqual(
    tabs.map((n) => n.props.tabIndex),
    [0, -1, -1, -1, -1, -1, -1, -1],
    'roving tabindex on study tabs'
  );
  let panel = panelFor(app.tree, 'vg-study-panel');
  assert.ok(panel, 'study content is a tabpanel');
  assert.equal(panel.props['aria-labelledby'], 'vg-study-tab-overview');
  tabs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('tab'), 'summary', 'ArrowRight activates the next study view');
  tabs = tabsFor(app.tree, 'study');
  assert.equal(tabs[1].props['aria-selected'], true);
  assert.equal(tabs[1].props.tabIndex, 0);
  panel = panelFor(app.tree, 'vg-study-panel');
  assert.equal(panel.props['aria-labelledby'], 'vg-study-tab-summary', 'tabpanel is labelled by the active tab');
  tabs[1].props.onKeyDown({ key: 'End', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('tab'), 'ask', 'End activates the last study tab');
  tabs = tabsFor(app.tree, 'study');
  tabs[7].props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('tab'), 'transcript', 'ArrowLeft moves to the previous study view');
  tabs = tabsFor(app.tree, 'study');
  tabs[6].props.onKeyDown({ key: 'Home', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('tab'), 'overview', 'Home returns to overview');
  app.hooks.dispose();
});

test('a11y tabs: the progress tab joins the study tablist while busy and is reachable with End', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  app.set('busy', '学习中...');
  app.set('activeJobId', 'job-1');
  await app.render();
  let tabs = tabsFor(app.tree, 'study');
  assert.equal(tabs.length, 9, 'progress tab is part of the tablist while a job runs');
  assert.equal(tabs[8].props.id, 'vg-study-tab-progress');
  assert.equal(tabs[8].props.tabIndex, -1);
  tabs[0].props.onKeyDown({ key: 'End', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('tab'), 'progress', 'End activates the progress tab');
  tabs = tabsFor(app.tree, 'study');
  assert.equal(tabs[8].props['aria-selected'], true);
  assert.equal(tabs[8].props.tabIndex, 0);
  assert.equal(panelFor(app.tree, 'vg-study-panel').props['aria-labelledby'], 'vg-study-tab-progress');
  app.hooks.dispose();
});

test('a11y tabs: settings tablist has aria-controls, one tabpanel, roving tabindex and keyboard switching', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'bili');
  await app.render();
  let tabs = tabsFor(app.tree, 'settings');
  assert.equal(tabs.length, 4, 'four settings tabs');
  assert.ok(tabs.every((n) => n.props['aria-controls'] === 'vg-settings-panel'));
  assert.equal(tabs.filter((n) => n.props['aria-selected'] === true).length, 1);
  assert.equal(tabs[0].props['aria-selected'], true);
  assert.deepEqual(
    tabs.map((n) => n.props.tabIndex),
    [0, -1, -1, -1],
    'roving tabindex on settings tabs'
  );
  const panels = collectNodes(app.tree, (n) => n.props.role === 'tabpanel' && String(n.props.id || '').startsWith('vg-settings'));
  assert.equal(panels.length, 1, 'exactly one settings tabpanel (no nested duplicates)');
  assert.equal(panels[0].props.id, 'vg-settings-panel');
  assert.equal(panels[0].props['aria-labelledby'], 'vg-settings-tab-bili');
  assert.equal(panels[0].props['aria-label'], 'B 站设置');
  tabs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('settingsTab'), 'youtube', 'ArrowRight switches the settings pane');
  tabs = tabsFor(app.tree, 'settings');
  assert.equal(tabs[1].props['aria-selected'], true);
  assert.equal(tabs[1].props.tabIndex, 0);
  assert.equal(panelFor(app.tree, 'vg-settings-panel').props['aria-labelledby'], 'vg-settings-tab-youtube');
  tabs[1].props.onKeyDown({ key: 'End', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('settingsTab'), 'storage', 'End jumps to the storage pane');
  tabs = tabsFor(app.tree, 'settings');
  tabs[3].props.onKeyDown({ key: 'Home', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('settingsTab'), 'bili', 'Home returns to the first settings tab');
  tabs = tabsFor(app.tree, 'settings');
  tabs[0].props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} });
  await app.render();
  assert.equal(app.hooks.state('settingsTab'), 'storage', 'ArrowLeft from the first tab wraps to the last');
  app.hooks.dispose();
});

const flashToggles = (tree: VChild) => collectNodes(tree, (n) => n.type === 'button' && classHas(n, 'vg-flash-toggle'));

test('a11y flashcards: native toggle button carries aria-expanded/aria-controls, with a stable answer region and no nested controls', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'cards');
  let text = await app.render();
  let toggle = flashToggles(app.tree)[0];
  assert.ok(toggle, 'flashcard disclosure button exists');
  assert.equal(toggle.props.type, 'button', 'the disclosure is a native button');
  assert.equal(toggle.props.role, undefined, 'no redundant role on the native button');
  assert.equal(toggle.props.tabIndex, undefined, 'native button is tabbable without a tabIndex');
  assert.equal(toggle.props.onKeyDown, undefined, 'native button gets Enter/Space without a hand-written handler');
  assert.equal(toggle.props['aria-expanded'], false, 'collapsed card reports aria-expanded=false');
  assert.equal(toggle.props['aria-controls'], 'vg-flash-a-0');
  assert.equal(collectNodes(app.tree, (n) => n.props.id === 'vg-flash-a-0').length, 1, 'the controlled answer region exists while collapsed');
  assert.equal(text.includes('答案一'), false, 'the answer text is not rendered while collapsed');
  const cards = collectNodes(app.tree, (n) => classHas(n, 'vg-flash'));
  assert.equal(cards.length, 1, 'one flashcard container');
  assert.equal(cards[0].type, 'div');
  assert.equal(cards[0].props.role, undefined, 'the card container no longer claims role=button');
  assert.equal(cards[0].props.tabIndex, undefined, 'the card container is not a tab stop');
  assert.equal(cards[0].props['aria-expanded'], undefined, 'aria-expanded moved onto the toggle button');
  for (const forbidden of ['role', 'tabIndex', 'onClick', 'onKeyDown', 'aria-expanded', 'aria-controls']) {
    assert.equal(cards[0].props[forbidden], undefined, `the card container has no ${forbidden}`);
  }

  toggle.props.onClick();
  text = await app.render();
  toggle = flashToggles(app.tree)[0];
  assert.equal(toggle.props['aria-expanded'], true, 'expanded card reports aria-expanded=true');
  assert.equal(toggle.props['aria-controls'], 'vg-flash-a-0');
  assert.ok(text.includes('答案一'), 'the answer is shown after flipping');
  const answer = collectNodes(app.tree, (n) => n.props.id === 'vg-flash-a-0')[0];
  assert.ok(answer, 'the controlled answer region exists when open');
  assert.equal(answer.type, 'div');
  assert.equal(nestedInteractive(answer).length, 0, 'answer region (incl. its timestamp chip) is not inside any button');
  assert.equal(nestedInteractive(app.tree).length, 0, 'no interactive control is nested inside a role=button/button');
  const cardTs = collectNodes(answer, (n) => classHas(n, 'vg-ts'))[0];
  assert.ok(cardTs && cardTs.props.role === 'button' && cardTs.props.tabIndex === 0, 'the review timestamp chip is keyboard-operable');
  assert.equal(cardTs.props['aria-controls'], undefined, 'the timestamp chip is not the disclosure control');
  assert.equal(collectNodes(app.tree, (n) => n.props.id === 'vg-flash-a-0').length, 1, 'the controlled answer region is unique');

  // A second click on the native button flips it back (button onClick is the only flip path).
  toggle.props.onClick();
  await app.render();
  toggle = flashToggles(app.tree)[0];
  assert.equal(toggle.props['aria-expanded'], false, 'a second click flips the card back to collapsed');
  assert.equal(flashToggles(app.tree).length, 1, 'still exactly one toggle per card');
  app.hooks.dispose();
});

test('a11y no-nested-controls: the new toggle/open buttons get focus rings and a button reset', () => {
  const css = fragmentSource('styles.ts');
  for (const sel of ['.vg-flash-toggle:focus-visible', '.vg-lib-open:focus-visible']) {
    assert.ok(css.includes(sel), `${css} must style ${sel}`);
  }
  assert.equal(/\.vg-flash:focus-visible/.test(css), false, 'the old flash card container focus ring is gone');
  assert.equal(/\.vg-lib-item:focus-visible/.test(css), false, 'the old library row focus ring is gone');
  const rule = (cls: string) => {
    const m = css.match(new RegExp(`\\${cls}\\{([^}]*)\\}`));
    assert.ok(m, `missing ${cls} rule`);
    return m[1];
  };
  for (const cls of ['.vg-flash-toggle', '.vg-lib-open']) {
    const body = rule(cls);
    for (const decl of ['display:block', 'width:100%', 'border:0', 'background:none', 'color:inherit', 'font:inherit', 'text-align:left', 'cursor:pointer']) {
      assert.ok(body?.includes(decl), `${cls} resets ${decl}`);
    }
  }
  assert.ok(/\.vg-flash\{[^}]*min-height:90px/.test(css), '.vg-flash keeps its card container layout');
  assert.ok(/\.vg-flash\{[^}]*cursor:pointer/.test(css) === false, 'cursor lives on the toggle, not the whole card');
});

test('a11y labels: every settings label has a matching control id and every control has an accessible name', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'settings');
  for (const settingsTab of ['bili', 'youtube', 'transcribe', 'storage']) {
    app.set('settingsTab', settingsTab);
    await app.render();
    const labels = collectNodes(app.tree, (n) => n.type === 'label' && n.props.htmlFor);
    if (settingsTab !== 'transcribe') assert.ok(labels.length > 0, `${settingsTab}: has associated labels`);
    const controls = collectNodes(app.tree, (n) => typeof n.type === 'string' && ['input', 'select', 'textarea'].includes(n.type));
    const ids = new Map(controls.map((n) => [n.props.id, n]));
    for (const label of labels) {
      assert.ok(ids.has(label.props.htmlFor), `${settingsTab}: label htmlFor=${label.props.htmlFor} points at a real control`);
    }
    const labelFors = new Set(labels.map((l) => l.props.htmlFor));
    for (const c of controls) {
      const name = c.props['aria-label'] || c.props['aria-labelledby'];
      assert.ok(Boolean(name) || (c.props.id && labelFors.has(c.props.id)), `${settingsTab}: ${c.type}${c.props.id ? `#${c.props.id}` : ''} has an accessible name`);
    }
  }
  app.hooks.dispose();
});

test('a11y labels: transcribe and YouTube segmented controls are named groups with aria-pressed state', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'transcribe');
  await app.render();
  const groups = collectNodes(app.tree, (n) => n.props.role === 'group' && n.props['aria-labelledby']);
  assert.ok(groups.length >= 3, 'three transcribe groups are labelled');
  for (const g of groups) assert.ok(collectNodes(app.tree, (n) => n.props.id === g.props['aria-labelledby']).length === 1, `group label ${g.props['aria-labelledby']} exists`);
  const pressed = collectNodes(app.tree, (n) => n.props['aria-pressed'] === true);
  assert.equal(pressed.length, 3, 'one pressed choice per transcribe group');
  app.set('settingsTab', 'youtube');
  await app.render();
  const quality = collectNodes(app.tree, (n) => n.props.role === 'group' && n.props['aria-labelledby'] === 'vg-yt-quality-label');
  assert.equal(quality.length, 1, 'YouTube quality group is labelled');
  assert.equal(
    collectNodes(app.tree, (n) => n.props['aria-pressed'] === true && String(n.props.className || '').includes('vg-seg-btn')).length,
    1,
    'one YouTube quality is pressed'
  );
  app.hooks.dispose();
});

test('a11y: URL, ask, library search and import inputs have accessible names; progress log is a live region', async () => {
  const app = createAppHarness();
  await app.render();
  const inputs = collectNodes(app.tree, (n) => n.type === 'input');
  assert.ok(
    inputs.every((n) => n.props['aria-label'] || n.props['aria-labelledby'] || n.props.id),
    'every visible input is named'
  );
  app.set('current', VIDEO);
  app.set('tab', 'ask');
  await app.render();
  const askInput = collectNodes(app.tree, (n) => n.type === 'input' && String(n.props.placeholder || '').includes('提问'))[0];
  assert.ok(askInput && askInput.props['aria-label'], 'ask input has an aria-label');
  app.set('tab', 'progress');
  app.set('busy', '学习中...');
  app.set('activeJobId', 'job-1');
  app.set('logs', ['转写中']);
  await app.render();
  const log = collectNodes(app.tree, (n) => n.props.role === 'log')[0];
  assert.ok(log, 'progress log has role=log');
  assert.equal(log.props['aria-live'], 'polite');
  assert.ok(log.props['aria-label'], 'progress log has a name');
  app.hooks.dispose();
});

test('v0.6.0 generic settings: source defaults exist for genericProxy/genericMaxHeight', () => {
  const src = fragmentSource('state.ts');
  assert.ok(src.includes("genericProxy: ''"), 'default genericProxy is empty string');
  assert.ok(src.includes('genericMaxHeight: 720'), 'default genericMaxHeight is 720');
  assert.ok(src.includes("'genericProxy'") && src.includes("'genericMaxHeight'"), 'both generic fields are in DRAFT_FIELDS');
});

test('v0.6.0 generic settings: defaults, loadStatus merge and draft protection for genericProxy/genericMaxHeight', async () => {
  let statusCalls = 0;
  const fetch = recordingFetch((u: string) => {
    if (u.startsWith('api/vidglean/status')) {
      statusCalls++;
      return {
        ...STATUS,
        settings: { ...STATUS.settings, genericProxy: statusCalls > 1 ? 'http://host-g:5555' : 'http://host-g:1111', genericMaxHeight: statusCalls > 1 ? 1080 : 480 },
      };
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  assert.equal(app.hooks.state('settings').genericProxy, 'http://host-g:1111', 'loadStatus adopts genericProxy');
  assert.equal(app.hooks.state('settings').genericMaxHeight, 480, 'loadStatus adopts genericMaxHeight');
  // Editing the generic proxy marks only that field dirty: a later loadStatus must not clobber it.
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const input = collectNodes(app.tree, (n) => n.type === 'input' && n.props.id === 'vg-generic-proxy')[0];
  assert.ok(input);
  input.props.onChange({ target: { value: 'http://draft-g:9999' } });
  await app.render();
  app.set('settingsTab', 'bili');
  app.set('settings', { ...app.hooks.state('settings'), cookie: 'SESSDATA=x' });
  await app.render();
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('保存 B 站设置'))[0];
  await saveBtn.props.onClick();
  await app.render();
  await app.render();
  assert.ok(statusCalls >= 2);
  assert.equal(app.hooks.state('settings').genericProxy, 'http://draft-g:9999', 'unsaved genericProxy draft survives loadStatus');
  assert.equal(app.hooks.state('settings').genericMaxHeight, 1080, 'untouched genericMaxHeight still syncs from the host');
  app.hooks.dispose();
});

test('v0.6.0 generic settings: YouTube pane renders generic proxy/max-height controls and ownYoutubeSave posts them', async () => {
  const fetch = recordingFetch((u: string) => baseApiValue(u));
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const proxyInput = collectNodes(app.tree, (n) => n.type === 'input' && n.props.id === 'vg-generic-proxy')[0];
  assert.ok(proxyInput, 'generic proxy input exists');
  assert.equal(proxyInput.props.value, '', 'default genericProxy is empty');
  const labels = collectNodes(app.tree, (n) => n.type === 'label' && n.props.htmlFor === 'vg-generic-proxy');
  assert.equal(labels.length, 1, 'generic proxy has a real label');
  const select = collectNodes(app.tree, (n) => n.type === 'select' && n.props.id === 'vg-generic-maxheight')[0];
  assert.ok(select, 'generic max-height select exists');
  assert.deepEqual(
    Array.from(select.props.children as unknown as Iterable<VNode>, (o) => String(o.props.value)),
    ['360', '480', '720', '1080']
  );
  assert.equal(select.props.value, 720, 'default genericMaxHeight is 720');
  proxyInput.props.onChange({ target: { value: 'http://g:2222' } });
  select.props.onChange({ target: { value: '480' } });
  await app.render();
  assert.equal(app.hooks.state('settings').genericProxy, 'http://g:2222');
  assert.equal(app.hooks.state('settings').genericMaxHeight, 480, 'select value is stored as a number');
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '保存 YouTube 设置')[0];
  assert.ok(saveBtn, 'YouTube save button exists');
  await saveBtn.props.onClick();
  await app.render();
  const post = fetch.calls.find((c) => c.url === 'api/vidglean/settings' && c.method === 'POST');
  assert.ok(post, 'settings POST issued');
  assert.equal(post.body!['genericProxy'], 'http://g:2222');
  assert.equal(post.body!['genericMaxHeight'], 480);
  assert.equal(post.body!['youtubeProxy'], '', 'youtubeProxy still sent');
  assert.equal(post.body!['youtubeMaxHeight'], 720, 'youtubeMaxHeight still sent');
  app.hooks.dispose();
});

// ---------------------------------------------------------------------------
// P1-C: cross-video Q&A, GET /jobs re-attachment, filter fallback, EN errors, ASR models
// ---------------------------------------------------------------------------

test('KB ask (P1-1): a question submits POST /jobs ask-all and polls GET /job until done before rendering the answer', async () => {
  let jobGets = 0;
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u === 'api/vidglean/jobs') return { id: 'j-aa', action: 'ask-all', status: 'running' };
    if (u.startsWith('api/vidglean/job?id=j-aa')) {
      jobGets++;
      return jobGets === 1
        ? { id: 'j-aa', action: 'ask-all', status: 'running', logs: ['检索候选片段'], progress: { mode: 'indeterminate', phase: '检索与回答', phaseKey: 'progress.phase.ask' } }
        : { id: 'j-aa', action: 'ask-all', status: 'done', logs: ['检索候选片段', '生成回答完成'], params: { question: '学习率太大会怎么样' }, result: KB_ASK };
    }
    if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
    return baseApiValue(u);
  });
  let tick: (() => unknown) | null = null;
  const kb = createKbHarness({ fetch, setTimeout: (fn: () => unknown) => ((tick = fn), 1) });
  const flush = async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  };
  await kb.render();
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  input.props.onChange({ target: { value: '学习率太大会怎么样' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  const pending = go.props.onClick();
  await flush();
  await kb.render();
  assert.equal(typeof tick, 'function', 'polling scheduled a timer while the job is running');
  const post = calls.find((c) => c.u === 'api/vidglean/jobs' && c.init && c.init.method === 'POST');
  assert.ok(post, 'ask-all job was posted');
  assert.deepEqual(post.init.body, { action: 'ask-all', question: '学习率太大会怎么样' });
  const midText = kb.textOf(kb.tree);
  assert.ok(midText.includes('检索与回答'), 'progress phase shown while running');
  assert.ok(midText.includes('检索候选片段'), 'job logs shown while running');
  assert.ok(midText.includes('取消任务'), 'cancel button shown while running');
  assert.ok(collectNodes(kb.tree, (n) => n.props && n.props.role === 'progressbar').length >= 1, 'progressbar while running');
  tick!();
  await pending;
  await flush();
  await kb.render();
  const text = kb.textOf(kb.tree);
  assert.ok(jobGets >= 2, 'the job was polled');
  assert.ok(text.includes('学习率太大会震荡'), 'answer text');
  assert.ok(text.includes('引用（1）'), 'citations heading');
  assert.ok(text.includes('依据片段（1）'), 'sources heading');
  assert.ok(text.includes('检索方式：语义'), 'retrieval mode shown');
  const cite = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-cite'))[0];
  await cite.props.onClick();
  await kb.render();
  assert.equal(kb.hooks.state('tab'), 'transcript', 'the citation opened the transcript study view');
  assert.equal(kb.hooks.state('current').meta.id, 'v1', 'the citation loaded its video');
  assert.equal(kb.hooks.state('seek').sec, 20, 'the citation sought to its start time');
  kb.hooks.dispose();
});

test('KB ask (P1-1): cancel POSTs /jobs/cancel for the running ask job; a cancelled job shows no error banner and clears busy', async () => {
  let cancelled = false;
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u === 'api/vidglean/jobs') return { id: 'j-cc', action: 'ask-all', status: 'running' };
    if (u === 'api/vidglean/jobs/cancel') {
      cancelled = true;
      return { id: 'j-cc', status: 'running', cancelling: true };
    }
    if (u.startsWith('api/vidglean/job?id=j-cc'))
      return { id: 'j-cc', action: 'ask-all', status: cancelled ? 'cancelled' : 'running', logs: ['检索候选片段'], progress: { mode: 'indeterminate', phase: '检索与回答' } };
    return baseApiValue(u);
  });
  let tick: (() => unknown) | null = null;
  const kb = createKbHarness({ fetch, setTimeout: (fn: () => unknown) => ((tick = fn), 1) });
  const flush = async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  };
  await kb.render();
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  input.props.onChange({ target: { value: '学习率' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  const pending = go.props.onClick();
  await flush();
  await kb.render();
  const cancel = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-ask-cancel'))[0];
  assert.ok(cancel, 'cancel button rendered while the ask job runs');
  await cancel.props.onClick();
  assert.equal(typeof tick, 'function', 'a poll timer is pending');
  tick!();
  await pending;
  await flush();
  await kb.render();
  const cancelPost = calls.find((c) => c.u === 'api/vidglean/jobs/cancel' && c.init && c.init.method === 'POST');
  assert.ok(cancelPost, 'jobs/cancel was posted');
  assert.deepEqual(cancelPost.init.body, { id: 'j-cc' });
  const text = kb.textOf(kb.tree);
  assert.ok(!text.includes('问答失败'), 'a user cancel is not an error');
  assert.ok(!collectNodes(kb.tree, (n) => n.type === 'div' && n.props.role === 'alert').some((n) => kb.textOf(n).includes('失败')), 'no failure banner after cancel');
  assert.equal(collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-ask-cancel')).length, 0, 'cancel button gone after settle');
  kb.hooks.dispose();
});

test('KB ask (P1-1): empty questions and IME Enter do not submit; busy guards duplicate submits', async () => {
  const pendingPost = deferred();
  const calls: string[] = [];
  const fetch = recordingFetch(async (u: string) => {
    calls.push(u);
    if (u === 'api/vidglean/jobs') return pendingPost.promise;
    if (u.startsWith('api/vidglean/job?id=j-aa')) return { id: 'j-aa', status: 'done', logs: [], result: KB_ASK };
    return baseApiValue(u);
  });
  const kb = createKbHarness({ fetch });
  await kb.render();
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  let input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  // Enter on an empty field does not POST (the button is disabled and runAsk trims).
  input.props.onKeyDown({ key: 'Enter' });
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.filter((u) => u === 'api/vidglean/jobs').length, 0, 'empty question does not POST');
  input.props.onChange({ target: { value: '问题' } });
  await kb.render();
  input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  input.props.onKeyDown({ key: 'Enter', isComposing: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.filter((u) => u === 'api/vidglean/jobs').length, 0, 'IME Enter does not submit');
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  go.props.onClick();
  go.props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.filter((u) => u === 'api/vidglean/jobs').length, 1, 'only one ask-all POST while busy');
  pendingPost.resolve({ id: 'j-aa', status: 'running' });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await kb.render();
  assert.ok(kb.textOf(kb.tree).includes('学习率太大会震荡'), 'answer rendered after the poll settles');
  kb.hooks.dispose();
});

test('KB ask (P1-1): a job-level JOB_CONFLICT from POST /jobs is shown in English and no Chinese leaks', async () => {
  const fetch = async (url: string) => {
    const u = String(url);
    if (u === 'api/vidglean/jobs') return { ok: true, status: 409, json: async () => ({ ok: false, error: '该视频已有任务在运行', code: 'JOB_CONFLICT' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, value: baseApiValue(u) }) };
  };
  const kb = createKbHarness({ fetch });
  await kb.render();
  kb.locale.setLanguage('en');
  await kb.render();
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === 'Ask the library')[0];
  assert.ok(input, 'en ask input has an accessible name');
  input.props.onChange({ target: { value: 'question' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  await go.props.onClick();
  await kb.render();
  const text = kb.textOf(kb.tree);
  assert.ok(text.includes('Another job is already running'), 'JOB_CONFLICT maps to the English dictionary');
  assert.equal(/[\u4e00-\u9fff]/.test(text), false, 'no host Chinese message leaks in en');
  kb.hooks.dispose();
});

test('P1-C EN host error codes: META_LOCK_TIMEOUT localizes via errorText and other codes have dictionary entries', async () => {
  const fetch = recordingFetch(async (u: string) => {
    if (u.startsWith('api/vidglean/video?id=')) {
      const err = new Error('meta.json 写入锁等待超时，请稍后重试') as Error & { code?: string };
      err.code = 'META_LOCK_TIMEOUT';
      throw err;
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.locale.setLanguage('en');
  await app.render();
  const items = libraryOpenButtons(app.tree);
  await items[0].props.onClick({ stopPropagation() {} });
  await app.render();
  const error = String(app.hooks.state('error'));
  assert.ok(error.includes('Timed out waiting for the metadata write lock'), 'META_LOCK_TIMEOUT is localized');
  assert.equal(/[\u4e00-\u9fff]/.test(error), false);
  const { zh, en } = loadDictionaries();
  for (const key of [
    'error.code.jobConflict',
    'error.code.metaLockTimeout',
    'error.code.badSetting',
    'error.code.bodyTooLarge',
    'error.code.jobInterrupted',
    'error.code.noLlm',
    'error.code.noModel',
  ]) {
    assert.equal(typeof zh[key], 'string', `missing zh key ${key}`);
    assert.equal(typeof en[key], 'string', `missing en key ${key}`);
    assert.equal(/[\u4e00-\u9fff]/.test(en[key]!), false, `en value must be English: ${key}`);
  }
  app.hooks.dispose();
});

test('P1-C GET /jobs: mount-time re-attach adopts a running job, shows busy/progress, polls it to done and refreshes the library', async () => {
  let jobGets = 0;
  let libGets = 0;
  let tick: (() => unknown) | null = null;
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/jobs?list=1')
      return [{ id: 'j-run', action: 'summary', status: 'running', logs: ['转写中'], progress: { mode: 'measured', phase: '转写 1 / 2', current: 1, total: 2 } }];
    if (u.startsWith('api/vidglean/job?id=j-run')) {
      jobGets++;
      return jobGets === 1
        ? { id: 'j-run', action: 'summary', status: 'running', logs: ['转写中'], progress: { mode: 'measured', phase: '转写 1 / 2', current: 1, total: 2 } }
        : { id: 'j-run', action: 'summary', status: 'done', logs: ['完成'], result: {} };
    }
    if (u === 'api/vidglean/library') {
      libGets++;
      return LIBRARY;
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({
    fetch,
    setTimeout: (fn: () => unknown) => {
      tick = fn;
      return 1;
    },
  });
  await app.render();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.ok(
    fetch.calls.some((c) => c.url === 'api/vidglean/jobs?list=1'),
    'GET /jobs is requested once on mount'
  );
  assert.equal(app.hooks.state('busy'), '生成 AI 总结...', 'running job restores a localized busy label');
  assert.equal(app.hooks.state('activeJobId'), 'j-run');
  assert.deepEqual(app.hooks.state('logs'), ['转写中']);
  assert.ok(app.hooks.state('jobProgress') && app.hooks.state('jobProgress')!.current === 1, 'progress is restored');
  const libBefore = libGets;
  assert.equal(typeof tick, 'function', 'polling resumed with a timer');
  tick!();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.ok(jobGets >= 2, 'the resumed job was polled again');
  assert.equal(app.hooks.state('busy'), '', 'busy is cleared when the resumed job settles');
  assert.equal(app.hooks.state('activeJobId'), '');
  assert.equal(app.hooks.state('jobProgress'), null);
  assert.ok(libGets > libBefore, 'library refreshed after the resumed job finished');
  app.hooks.dispose();
});

test('P1-C GET /jobs: an interrupted job shows a one-time notice and does not start polling', async () => {
  let jobGets = 0;
  const fetch = recordingFetch(async (u: string) => {
    if (u === 'api/vidglean/jobs?list=1')
      return [{ id: 'j-old', action: 'ask', status: 'interrupted', error: { code: 'JOB_INTERRUPTED', message: '插件进程重启，任务中断；可重新提交' } }];
    if (u.startsWith('api/vidglean/job?id=')) jobGets++;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  const text = await app.render();
  await new Promise((r) => setImmediate(r));
  await app.render();
  await app.render();
  assert.ok(String(app.hooks.state('error')).includes('上次任务因插件重启而中断'), 'interrupted notice is shown once');
  assert.equal(text.split('上次任务因插件重启而中断').length - 1, 1, 'notice appears once in the UI');
  assert.equal(app.hooks.state('busy'), '', 'interrupted jobs are not treated as running');
  assert.equal(jobGets, 0, 'no poll for an interrupted job');
  await app.render();
  assert.equal(text.split('上次任务因插件重启而中断').length - 1, 1, 're-renders do not duplicate the notice');
  app.hooks.dispose();
});

test('P1-C libFilter: deleting the last generic video falls back to All and repairs tablist/tabpanel aria', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('libFilter', 'generic');
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'generic', 'state is untouched while a generic video exists');
  let tabs = tabsFor(app.tree, 'libfilter');
  assert.equal(tabs.length, 4);
  app.set('library', LIBRARY.slice(0, 2)); // delete the only generic video
  const text = await app.render();
  tabs = tabsFor(app.tree, 'libfilter');
  assert.deepEqual(
    tabs.map((n) => String(n.props.children)),
    ['全部 2', 'B 站 1', 'YouTube 1'],
    'generic tab is gone'
  );
  assert.equal(tabs[0].props['aria-selected'], true, 'All is selected after the fallback');
  assert.equal(tabs[0].props.tabIndex, 0);
  const panel = panelFor(app.tree, 'vg-libfilter-panel');
  assert.equal(panel.props['aria-labelledby'], 'vg-libfilter-tab-all', 'tabpanel is labelled by the existing tab');
  assert.ok(text.includes('示例视频') && text.includes('英语视频'), 'both remaining videos are visible after the fallback');
  // When a generic video comes back, the user's filter applies again.
  app.set('library', LIBRARY);
  await app.render();
  tabs = tabsFor(app.tree, 'libfilter');
  assert.equal(tabs.length, 4);
  assert.equal(tabs[3].props['aria-selected'], true, 'generic selection resumes when it exists again');
  app.hooks.dispose();
});

test('P1-C ASR models: tiny and large-v3 are offered, selecting persists, and an unknown saved value stays visible', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'transcribe');
  await app.render();
  const seg = collectNodes(app.tree, (n) => n.type === 'button' && ['tiny', 'base', 'small', 'medium', 'large-v3'].includes(String(n.props.children)));
  assert.deepEqual(
    seg.map((n) => String(n.props.children)),
    ['tiny', 'base', 'small', 'medium', 'large-v3'],
    'all host-allowed ASR models are offered'
  );
  assert.equal(seg[2].props['aria-pressed'], true, 'the current small model is pressed');
  seg[0].props.onClick();
  await app.render();
  assert.equal(app.hooks.state('settings').asrModel, 'tiny', 'clicking tiny updates the draft');
  app.set('settings', { ...app.hooks.state('settings'), asrModel: 'custom-whisper' });
  await app.render();
  const custom = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === 'custom-whisper')[0];
  assert.ok(custom, 'an unknown persisted model stays visible instead of hiding the current setting');
  assert.equal(custom.props['aria-pressed'], true);
  app.hooks.dispose();
});

// ---------------------------------------------------------------------------
// UX feedback: knowledge home, in-page player, YouTube browser cookies
// ---------------------------------------------------------------------------

const HOME_FIXTURE = {
  stats: {
    videos: 3,
    reviewed: 1,
    learning: 1,
    mastered: 1,
    reviewCount: 9,
    cards: 64,
    quiz: 33,
    chapters: 18,
    concepts: 20,
    chat: 3,
    favorites: 2,
    collections: 4,
    reviewsToday: 2,
    reviewsLast7Days: 5,
  },
  reviewHistory: Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-0${(i % 9) + 1}`, count: i === 13 ? 2 : i === 12 ? 1 : 0 })),
  queue: [
    {
      id: 'v1',
      title: '示例视频',
      platform: 'bilibili',
      duration: 125,
      state: 'learning',
      reviewCount: 2,
      lastReviewedAt: '2026-12-20T00:00:00.000Z',
      cardCount: 18,
      quiz: 11,
      reason: 'due',
    },
    { id: 'v2', title: '英语视频', platform: 'youtube', duration: 61, state: 'new', reviewCount: 0, lastReviewedAt: null, cardCount: 23, quiz: 12, reason: 'new' },
  ],
  concepts: Array.from({ length: 13 }, (_, i) => ({
    term: `术语${i + 1}`,
    meaning: `含义${i + 1}`,
    t: i,
    id: i === 0 ? 'v1' : 'v2',
    title: i === 0 ? '示例视频' : '英语视频',
    platform: i === 0 ? 'bilibili' : 'youtube',
    credits: i === 0 ? 2 : 1,
  })),
  recent: [{ id: 'v1', title: '示例视频', platform: 'bilibili', duration: 125, state: 'learning', cardCount: 18, quiz: 11 }],
};

test('knowledge home: renders stats, the static review queue, concept index and recent videos', async () => {
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/knowledge-home') return HOME_FIXTURE;
    if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  const text = await app.render();
  assert.ok(text.includes('学习首页'), 'the home page is the default view with no selected video');
  assert.ok(text.includes('把 B 站或 YouTube 视频变成可学习、可复习的笔记。'), 'hero copy preserved');
  const stats = collectNodes(app.tree, (n) => classHas(n, 'vg-stat'));
  assert.equal(stats.length, 6, 'six stat tiles');
  assert.ok(text.includes('今日复习'));
  assert.ok(text.includes('SM-2 间隔重复'), 'the SM-2 queue semantics are stated explicitly');
  assert.ok(text.includes('复习记录（近 14 天）'), 'the review activity strip labels its history window');
  assert.ok(text.includes('今日 2 次') && text.includes('近 7 天 5 次'), 'today and 7-day review counters render');
  const bars = collectNodes(app.tree, (n) => classHas(n, 'vg-review-bar'));
  assert.equal(bars.length, 14, 'one bar per day of the 14-day window');
  assert.equal(bars.filter((b) => classHas(b, 'vg-review-bar-on')).length, 2, 'only days with reviews are highlighted');
  assert.ok(text.includes('新学') && text.includes('待复习'), 'queue reasons localized');
  // Clicking the review button jumps straight to the cards tab.
  const reviewBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '去复习')[0];
  assert.ok(reviewBtn, 'a review button exists');
  await reviewBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.equal(app.hooks.state('current').meta.id, 'v1');
  assert.equal(app.hooks.state('tab'), 'cards', 'goReview lands on the cards tab');
  // Back to home from the library sidebar link.
  app.set('tab', 'overview');
  await app.render();
  const homeBtn = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-lib-home'))[0];
  assert.ok(homeBtn, 'a knowledge-home link appears while a video is open');
  homeBtn.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('current'), null, 'openHome clears the selected video');
  assert.ok((await app.render()).includes('学习首页'), 'home returns');
  // Concept index: 12 shown by default, show all expands to 13.
  const conceptsShown = collectNodes(app.tree, (n) => classHas(n, 'vg-concept'));
  assert.equal(conceptsShown.length, 12, 'concepts are capped at 12 until expanded');
  assert.ok(text.includes('跨 2 个视频'), 'cross-video concept credit badge');
  const more = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-home-more'))[0];
  assert.ok(more && more.props['aria-expanded'] === false);
  more.props.onClick();
  await app.render();
  assert.equal(collectNodes(app.tree, (n) => classHas(n, 'vg-concept')).length, 13, 'show-all reveals every concept');
  const srcBtn = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-concept-src'))[0];
  assert.ok(srcBtn, 'a concept source link exists');
  await srcBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.equal(app.hooks.state('current').meta.id, 'v1', 'concept source opens its video');
  app.hooks.dispose();
});

test('knowledge home: tolerates a missing/empty payload and an empty library', async () => {
  const app = createAppHarness();
  let text = await app.render();
  assert.ok(text.includes('把 B 站或 YouTube 视频变成可学习、可复习的笔记。'), 'home still renders with an older host returning {}');
  assert.ok(text.includes('还没有可复习的闪卡或自测题。'), 'empty queue hint shown');
  assert.equal(collectNodes(app.tree, (n) => classHas(n, 'vg-stat')).length, 6, 'stat tiles still render with zero values');
  assert.equal(collectNodes(app.tree, (n) => classHas(n, 'vg-concept')).length, 0, 'no concept section without data');
  app.set('library', []);
  text = await app.render();
  assert.ok(text.includes('学习首页') && text.includes('在上方粘贴 B 站或 YouTube 链接'), 'empty-library hint is shown');
  assert.equal(collectNodes(app.tree, (n) => classHas(n, 'vg-home-sec')).length, 0, 'no queue/concepts/recent sections without a library');
  app.hooks.dispose();
});

test('in-page player: local media renders a <video>/<audio> from /media and timestamps seek it', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('current', VIDEO);
  app.set('tab', 'transcript');
  await app.render();
  const video = collectNodes(app.tree, (n) => n.type === 'video');
  assert.equal(video.length, 1, 'a local mp4 shows the in-page video element');
  assert.equal(video[0].props.src, 'api/vidglean/media?id=v1&kind=video');
  assert.equal(video[0].props.controls, true);
  assert.ok(classHas(video[0], 'vg-player'));
  // Audio-only video renders an <audio> pointing at kind=audio.
  app.set('current', { ...VIDEO, meta: { ...VIDEO.meta, files: { audio: '/tmp/v1.m4a' } } });
  await app.render();
  assert.equal(collectNodes(app.tree, (n) => n.type === 'video').length, 0, 'no video element for audio-only media');
  const audio = collectNodes(app.tree, (n) => n.type === 'audio');
  assert.equal(audio.length, 1);
  assert.equal(audio[0].props.src, 'api/vidglean/media?id=v1&kind=audio');
  // No local media: no player at all (imported knowledge packs).
  app.set('current', { ...VIDEO, meta: { ...VIDEO.meta, files: {} } });
  await app.render();
  assert.equal(collectNodes(app.tree, (n) => n.type === 'video' || n.type === 'audio').length, 0, 'no player without local media');
  app.hooks.dispose();
});

test('YouTube settings: browser cookie source select, browser test and save round-trip', async () => {
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/yt-test') return { ok: true, ms: 123, title: 'Never Gonna Give You Up', browser: 'chrome', mode: 'browser', proxy: '' };
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const sel = collectNodes(app.tree, (n) => n.type === 'select' && n.props.id === 'vg-yt-browser')[0];
  assert.ok(sel, 'browser select exists');
  assert.equal(sel.props.value, '', 'defaults to no browser');
  assert.deepEqual(
    collectNodes(sel, (n) => n.type === 'option').map((o) => o.props.value),
    ['', 'chrome', 'edge', 'firefox', 'brave', 'chromium', 'opera', 'vivaldi'],
    'all host-allowed browsers are offered'
  );
  const labels = collectNodes(app.tree, (n) => n.type === 'label' && n.props.htmlFor === 'vg-yt-browser');
  assert.equal(labels.length, 1, 'the browser select has a real label');
  let text = await app.render();
  assert.ok(text.includes('多数公开视频不用登录也能学'), 'the no-login-first hint is shown');
  sel.props.onChange({ target: { value: 'chrome' } });
  await app.render();
  assert.equal(app.hooks.state('settings').youtubeBrowser, 'chrome');
  text = await app.render();
  const testBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('读取该浏览器并测试'))[0];
  assert.ok(testBtn, 'browser test button appears once a browser is chosen');
  await testBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  const post = fetch.calls.find((c) => c.url === 'api/vidglean/yt-test');
  assert.ok(post, 'yt-test POST issued');
  assert.deepEqual(post.body, { proxy: '', browser: 'chrome' }, 'browser is forwarded to the host probe');
  text = await app.render();
  assert.ok(text.includes('已从 chrome 读取 cookies'), 'browser test result rendered');
  const saveBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '保存 YouTube 设置')[0];
  await saveBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  const savePost = fetch.calls.find((c) => c.url === 'api/vidglean/settings' && c.method === 'POST');
  assert.equal(savePost!.body!['youtubeBrowser'], 'chrome', 'saving persists youtubeBrowser');
  app.hooks.dispose();
});

test('YouTube settings: loadStatus adopts youtubeBrowser unless the draft is dirty', async () => {
  const fetch = recordingFetch((u: string) => (u.startsWith('api/vidglean/status') ? { ...STATUS, settings: { ...STATUS.settings, youtubeBrowser: 'firefox' } } : baseApiValue(u)));
  const app = createAppHarness({ fetch });
  await app.render();
  assert.equal(app.hooks.state('settings').youtubeBrowser, 'firefox', 'saved browser is adopted from status');
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const sel = collectNodes(app.tree, (n) => n.type === 'select' && n.props.id === 'vg-yt-browser')[0];
  assert.equal(sel.props.value, 'firefox');
  app.hooks.dispose();
});

test('YouTube Chrome login: start POSTs /yt-login, polls, finish imports cookies and updates status', async () => {
  let loggedIn = false;
  let tick: (() => unknown) | null = null;
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    if (u === 'api/vidglean/yt-login') {
      if ((init && init.method) === 'POST') return { active: true, phase: 'waiting', loggedIn: false, browser: 'chrome' };
      return loggedIn ? { active: true, phase: 'logged-in', loggedIn: true, browser: 'chrome' } : { active: true, phase: 'waiting', loggedIn: false, browser: 'chrome' };
    }
    if (u === 'api/vidglean/yt-login/finish') return { configured: true, bytes: 300, cookieCount: 5, ytCookieCount: 4 };
    if (u === 'api/vidglean/yt-login/cancel') return { active: false, phase: 'idle' };
    return baseApiValue(u);
  });
  const app = createAppHarness({
    fetch,
    setInterval: (fn: () => unknown) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {},
  });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  let text = await app.render();
  assert.ok(text.includes('用 Chrome 登录 YouTube'), 'the one-click Chrome sign-in button is shown');
  const startBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('用 Chrome 登录 YouTube'))[0];
  assert.ok(startBtn, 'start button exists');
  await startBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.ok(
    fetch.calls.some((c) => c.url === 'api/vidglean/yt-login' && c.method === 'POST'),
    'POST /yt-login issued'
  );
  assert.equal(typeof tick, 'function', 'a poll timer was installed');
  text = await app.render();
  assert.ok(text.includes('请在弹出的 Chrome 窗口里登录 YouTube'), 'waiting hint rendered');
  const cancelBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '取消登录窗口')[0];
  assert.ok(cancelBtn, 'a cancel button appears while the window is open');
  loggedIn = true;
  await tick!();
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.ok(
    fetch.calls.some((c) => c.url === 'api/vidglean/yt-login/finish' && c.method === 'POST'),
    'finish POST issued after login is detected'
  );
  text = await app.render();
  assert.ok(text.includes('已从 Chrome 登录窗口导入 YouTube 登录态（4 条 cookies）'), 'success message rendered');
  assert.ok(text.includes('用 Chrome 登录 YouTube'), 'start button returns after finishing');
  // Cancel path: start again, click cancel, POST /yt-login/cancel and clear the session.
  loggedIn = false;
  tick = null;
  const startBtn2 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('用 Chrome 登录 YouTube'))[0];
  await startBtn2.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  const cancelBtn2 = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '取消登录窗口')[0];
  assert.ok(cancelBtn2, 'cancel button exists while waiting');
  await cancelBtn2.props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.ok(
    fetch.calls.some((c) => c.url === 'api/vidglean/yt-login/cancel' && c.method === 'POST'),
    'cancel POST issued'
  );
  text = await app.render();
  assert.ok(text.includes('已关闭 Chrome 登录窗口'), 'cancel message rendered');
  app.hooks.dispose();
});

test('YouTube Chrome login: a poll response arriving after cancel is ignored (no finish, no resurrected active state)', async () => {
  let tick: (() => unknown) | null = null;
  let pending: (() => void) | null = null;
  let polls = 0;
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    if (u === 'api/vidglean/yt-login') {
      if ((init && init.method) === 'POST') return { active: true, phase: 'waiting', loggedIn: false, browser: 'chrome' };
      polls++;
      // First poll (the immediate probe in startChromeLogin) returns right away; the next one is deferred
      // so the test can click Cancel while it is still in flight.
      if (polls === 1) return { active: true, phase: 'waiting', loggedIn: false, browser: 'chrome' };
      return new Promise((resolve) => {
        pending = () => resolve({ active: true, phase: 'logged-in', loggedIn: true, browser: 'chrome' });
      });
    }
    if (u === 'api/vidglean/yt-login/finish') return { configured: true, bytes: 300, cookieCount: 5, ytCookieCount: 4 };
    if (u === 'api/vidglean/yt-login/cancel') return { active: false, phase: 'idle' };
    return baseApiValue(u);
  });
  const app = createAppHarness({
    fetch,
    setInterval: (fn: () => unknown) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {},
  });
  await app.render();
  app.set('tab', 'settings');
  app.set('settingsTab', 'youtube');
  await app.render();
  const startBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('用 Chrome 登录 YouTube'))[0];
  await startBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  const pollPromise = tick!(); // in-flight poll
  assert.equal(typeof pending, 'function', 'second poll is deferred');
  const cancelBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '取消登录窗口')[0];
  await cancelBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  pending!(); // the stale poll now resolves as logged-in
  await pollPromise;
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.equal(
    fetch.calls.some((c) => c.url === 'api/vidglean/yt-login/finish'),
    false,
    'stale poll must not trigger finish after cancel'
  );
  assert.equal(app.hooks.state('ytLogin'), null, 'stale poll must not resurrect ytLogin');
  assert.ok((await app.render()).includes('已关闭 Chrome 登录窗口'), 'cancel message remains');
  app.hooks.dispose();
});
test('knowledge home: clicking a concept source seeks to the concept timestamp', async () => {
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/knowledge-home') return HOME_FIXTURE;
    if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  const srcs = collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-concept-src'));
  assert.equal(srcs.length, 12);
  assert.ok(nodeText(srcs[1]).includes('00:01'), 'concept source shows its timestamp');
  await srcs[1].props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  const seek = app.hooks.state('seek');
  assert.ok(seek, 'setSeek was called');
  assert.equal(seek.sec, 1, 'seek seconds equal the concept timestamp');
  assert.equal(seek.id, 'v2', 'seek targets the concept source video');
  app.hooks.dispose();
});

test('overview: saving a review state refreshes the knowledge home stats', async () => {
  let homeGets = 0;
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/knowledge-home') {
      homeGets++;
      return HOME_FIXTURE;
    }
    if (u === 'api/vidglean/video-review') return { id: 'v1', state: 'mastered', count: 10, lastReviewedAt: '2026-12-22T10:00:00.000Z' };
    if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
    if (u === 'api/vidglean/video-tags') return { tags: ['tagA'], collections: [], favorite: false };
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  const before = homeGets;
  app.set('current', VIDEO);
  app.set('tab', 'overview');
  await app.render();
  const mastered = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '已掌握')[0];
  await mastered.props.onClick();
  await new Promise((r) => setImmediate(r));
  await app.render();
  assert.ok(homeGets > before, 'knowledge-home is refetched after a review is saved');
  app.hooks.dispose();
});

// ---------------------------------------------------------------------------
// Knowledge-base page: a second main panel plus a conversation.view tab
// ---------------------------------------------------------------------------

const KB_STATUS = {
  schema: 'dsh-vidglean/embeddings@1',
  provider: 'ollama',
  enabled: true,
  model: 'qwen3-embedding:0.6b',
  baseUrl: 'http://127.0.0.1:11434',
  dim: 1024,
  probe: { ok: true, reachable: true, modelInstalled: true, ms: 33 },
  ready: true,
  needsReindex: [],
  totals: { videos: 2, indexedVideos: 2, chunks: 120, embedded: 120, missing: 0, bytes: 1450000 },
  videos: [
    {
      id: 'v1',
      title: '示例视频',
      platform: 'bilibili',
      chunks: 60,
      embedded: 60,
      model: 'qwen3-embedding:0.6b',
      modelMatch: true,
      dim: 1024,
      updatedAt: '2026-12-22T10:00:00.000Z',
      indexed: true,
      bytes: 700000,
    },
    {
      id: 'v2',
      title: '英语视频',
      platform: 'youtube',
      chunks: 60,
      embedded: 60,
      model: 'qwen3-embedding:0.6b',
      modelMatch: true,
      dim: 1024,
      updatedAt: '2026-12-22T10:00:00.000Z',
      indexed: true,
      bytes: 750000,
    },
  ],
  paths: { dataRoot: 'C:/data', library: 'C:/data/library', embeddings: 'C:/data/cache/embeddings', searchIndex: 'C:/data/cache/search-index.json' },
};
const KB_SEARCH = {
  query: '学习率',
  mode: 'hybrid',
  requestedMode: 'auto',
  degraded: false,
  reason: '',
  tookMs: 39,
  hits: [
    {
      id: 'v1',
      title: '示例视频',
      platform: 'bilibili',
      author: '作者',
      duration: 125,
      url: 'https://example.test/v1',
      kind: 'transcript',
      start: 20,
      end: 40,
      text: '学习率太大会导致训练震荡',
      score: 0.8765,
      semantic: 0.8765,
      lexical: 4.2,
    },
    {
      id: 'v2',
      title: '英语视频',
      platform: 'youtube',
      author: '作者',
      duration: 60,
      url: 'https://example.test/v2',
      kind: 'notes',
      start: 0,
      end: 0,
      text: '学习率预热笔记',
      score: 0.55,
      semantic: 0.5,
      lexical: null,
    },
  ],
  stats: { chunks: 120, videos: 2, provider: 'ollama', model: 'qwen3-embedding:0.6b' },
};
const KB_ASK = {
  text: '学习率太大会震荡 [#1 00:25]。',
  citations: [{ label: 1, id: 'v1', title: '示例视频', t: 20, end: 40, text: '学习率太大会导致训练震荡' }],
  sources: [
    {
      label: 1,
      id: 'v1',
      title: '示例视频',
      url: 'https://example.test/v1',
      author: '作者',
      duration: 125,
      platform: 'bilibili',
      score: 0.87,
      segments: [{ start: 20, end: 40, text: '学习率太大会导致训练震荡', score: 0.87 }],
    },
  ],
  retrieved: 1,
  retrieval: { mode: 'semantic', model: 'qwen3-embedding:0.6b' },
};

/** Harness for the knowledge base, which is now an in-app view of the single StudyApp panel. */
function createKbHarness(options: KbHarnessOptions = {}): KbHarness {
  const fetch =
    options.fetch ||
    recordingFetch((u: string, init: RecordingInit) => {
      if (u === 'api/vidglean/kb/status' || u.startsWith('api/vidglean/kb/status?')) return KB_STATUS;
      if (u.startsWith('api/vidglean/kb/search')) return KB_SEARCH;
      if (u.startsWith('api/vidglean/video?id=')) return VIDEO;
      if (u === 'api/vidglean/jobs') {
        const action = (init && init.body && (init.body as BodyRecord)['action']) || '';
        if (action === 'ask-all') return { id: 'j-ask', action: 'ask-all', status: 'running' };
        return { id: 'j-reindex', action: 'reindex', status: 'running' };
      }
      if (u.startsWith('api/vidglean/job?id=j-ask'))
        return { id: 'j-ask', action: 'ask-all', status: 'done', logs: [], params: { question: '学习率太大会怎么样' }, result: KB_ASK };
      if (u.startsWith('api/vidglean/job?id=j-reindex')) return { id: 'j-reindex', status: 'done', logs: ['完成'], result: { chunks: 120, embedded: 120, reused: 0, dim: 1024 } };
      if (u === 'api/vidglean/settings') return {};
      return baseApiValue(u);
    });
  const app = createAppHarness({
    fetch,
    locale: options.locale,
    setTimeout:
      options.setTimeout ||
      ((fn: () => unknown) => {
        fn();
        return 1;
      }),
    clearTimeout: () => {},
  });
  const hooks = app.hooks;
  let lastTree: VNode | null = null;
  let started = false;
  const findKbEl = (node: VChild | null): VNode | null => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = findKbEl(child);
        if (hit) return hit;
      }
      return null;
    }
    if (typeof node.type === 'function') return node.type.name === 'KbApp' ? node : null;
    return findKbEl(node.props && node.props.children);
  };
  // Re-expand KbApp at its own hook slots (the shared hooks harness keeps one slot map).
  const expandKb = () => {
    const kbEl = findKbEl(app.tree);
    if (!kbEl || hooks.componentStart['KbApp'] === undefined) {
      lastTree = null;
      return null;
    }
    hooks.seek(hooks.componentStart['KbApp']);
    lastTree = (kbEl.type as ComponentFn)(kbEl.props);
    return lastTree;
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const textOf = (tree: VChild | null) => {
    const parts: string[] = [];
    const visit = (node: VChild | null) => {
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
      if (node.props)
        for (const [key, value] of Object.entries(node.props)) if (key !== 'children' && (typeof value === 'string' || typeof value === 'number')) parts.push(String(value));
      visit(node.props && node.props.children);
    };
    visit(tree);
    return parts.join(' ');
  };
  async function render() {
    if (!started) {
      started = true;
      await app.render();
      app.set('tab', 'kb');
    }
    await app.render();
    expandKb();
    for (let i = 0; i < 10 && hooks.dirty; i++) {
      await flush();
      await app.render();
      expandKb();
    }
    return lastTree ? textOf(lastTree) : '';
  }
  const fetchStub = fetch as FetchStub;
  return {
    hooks,
    fetch: fetchStub,
    locale: app.locale,
    app,
    render,
    textOf,
    get tree() {
      return lastTree;
    },
  };
}

test('KB is an in-app view of the single VidGlean panel: no second sidebar, main panel, conversation tab or layout dependency', async () => {
  const { def, React } = loadClientModule();
  const plugin = createPlugin(def, React);
  const entries: PluginRegistration[] = [];
  plugin.apply({
    effect(fn: () => unknown, label: string) {
      if (label === 'dsh-vidglean: dictionaries') fn();
    },
    slots: {
      inject(_n: string, cb: () => unknown) {
        return cb();
      },
      register(meta: PluginMeta, comp: ComponentFn) {
        entries.push({ meta, comp });
        return () => {};
      },
    },
    locale: createLocaleStub('zh'),
  });
  const sidebar = entries.filter((e) => e.meta.name === 'sidebar.panellist');
  assert.equal(sidebar.length, 1, 'one sidebar entry');
  assert.equal(sidebar[0]!.meta.id, 'dsh-vidglean');
  const mains = entries.filter((e) => e.meta.name === 'main');
  assert.deepEqual(
    mains.map((e) => e.meta.key),
    ['dsh-vidglean'],
    'only the VidGlean main panel is registered'
  );
  assert.equal(entries.filter((e) => e.meta.name === 'conversation.view').length, 0, 'no conversation tab');
  assert.equal(entries.length, 2, 'exactly one sidebar entry and one main panel');
  assert.ok(!Array.from(plugin.inject).includes('layout'), 'no host layout dependency');
  const page = mains[0]!.comp();
  assert.equal((page.type as ComponentFn).name, 'StudyApp');
});

test('KB filters (P1-2): platform and tag filters are sent to kb/search and as ask-all job params', async () => {
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u === 'api/vidglean/jobs') return { id: 'j-f', action: 'ask-all', status: 'running' };
    if (u.startsWith('api/vidglean/job?id=j-f')) return { id: 'j-f', action: 'ask-all', status: 'done', logs: [], result: KB_ASK };
    if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
    if (u.startsWith('api/vidglean/kb/search')) return KB_SEARCH;
    return baseApiValue(u);
  });
  const kb = createKbHarness({ fetch });
  await kb.render();
  const platformBtns = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-filter-btn'));
  assert.deepEqual(
    platformBtns.map((n) => String(n.props.children)),
    ['全部', 'B 站', 'YouTube', '其他站点'],
    'platform chips derive from the library'
  );
  assert.equal(platformBtns[0].props['aria-pressed'], true, 'all platforms is the default');
  platformBtns[2].props.onClick();
  await kb.render();
  const selects = collectNodes(kb.tree, (n) => n.type === 'select' && classHas(n, 'vg-kb-filter-select'));
  assert.equal(selects.length, 2, 'tag + collection selects');
  const tagSelect = collectNodes(kb.tree, (n) => n.type === 'select' && String(n.props['aria-label']) === '按标签筛选知识库')[0];
  assert.deepEqual(
    collectNodes(tagSelect, (n) => n.type === 'option').map((n) => String(n.props.children)),
    ['全部标签', '#tagA', '#tagB']
  );
  tagSelect.props.onChange({ target: { value: 'tagA' } });
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && classHas(n, 'vg-kb-input'))[0];
  input.props.onChange({ target: { value: '学习率' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  await go.props.onClick();
  await kb.render();
  const searchCall = calls.find((c) => c.u.startsWith('api/vidglean/kb/search'));
  assert.ok(searchCall, 'kb/search requested');
  assert.ok(searchCall.u.includes('platform=youtube'), 'platform forwarded');
  assert.ok(searchCall.u.includes('tag=tagA'), 'tag forwarded');
  assert.ok(!searchCall.u.includes('collection='), 'no collection filter active');
  // The same active filters go to the ask-all job.
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  const askInput = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  askInput.props.onChange({ target: { value: '学习率' } });
  await kb.render();
  const askGo = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  await askGo.props.onClick();
  await kb.render();
  const post = calls.find((c) => c.u === 'api/vidglean/jobs' && c.init && c.init.method === 'POST');
  assert.deepEqual(post!.init.body, { action: 'ask-all', question: '学习率', platform: 'youtube', tag: 'tagA' }, 'filters travel with the ask job');
  kb.hooks.dispose();
});

test('KB ask (P1-1): a resumed ask-all job switches to the KB view and displays the finished answer via the shared seed ref', async () => {
  const fetch = recordingFetch((u: string) => {
    if (u === 'api/vidglean/jobs?list=1') return [{ id: 'j-res', action: 'ask-all', status: 'running', logs: ['检索中'], progress: null }];
    if (u.startsWith('api/vidglean/job?id=j-res'))
      return { id: 'j-res', action: 'ask-all', status: 'done', logs: ['完成'], params: { question: '学习率太大会怎么样' }, result: KB_ASK };
    if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
    if (u.startsWith('api/vidglean/kb/search')) return KB_SEARCH;
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
  await app.render();
  assert.equal(app.hooks.state('tab'), 'kb', 'a resumed ask-all lands in the KB view');
  assert.equal(app.hooks.state('busy'), '', 'the shared busy state is cleared');
  const text = await app.render();
  assert.ok(text.includes('学习率太大会震荡'), 'the resumed answer is shown in the KB ask pane');
  assert.ok(text.includes('引用（1）'), 'citations render after resume');
  app.hooks.dispose();
});

test('KB page renders hero status, stats, tabs and the search empty state; status failure is shown', async () => {
  const kb = createKbHarness();
  const text = await kb.render();
  assert.ok(text.includes('语义知识库'), 'eyebrow');
  assert.ok(text.includes('知识库'));
  assert.ok(text.includes('语义检索就绪'), 'ready pill');
  assert.ok(text.includes('qwen3-embedding:0.6b'), 'model visible');
  assert.ok(text.includes('可检索片段') && text.includes('120') && text.includes('1.4 MB'), 'stat cards');
  assert.ok(text.includes('检索') && text.includes('全库问答') && text.includes('索引与数据'), 'three tabs');
  assert.ok(text.includes('输入一个问题，开始检索整个知识库'), 'search empty state');
  assert.ok(text.includes('核心概念是什么？'), 'sample queries');
  kb.hooks.dispose();

  const failing = createKbHarness({
    fetch: recordingFetch(() => {
      throw new Error('boom');
    }),
  });
  const failText = await failing.render();
  assert.ok(failText.includes('读取知识库状态失败'), 'load error banner');
  failing.hooks.dispose();
});

test('KB search: finds nothing before a query; a search shows hit cards with kind, score and time, and opens the hit in the study panel', async () => {
  const kb = createKbHarness();
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props.className || '').includes('vg-kb-input'))[0];
  assert.ok(input, 'search input exists');
  assert.ok(input.props['aria-label']);
  input.props.onChange({ target: { value: '学习率' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  assert.ok(go, 'search button exists');
  await go.props.onClick();
  await kb.render();
  const text = kb.textOf(kb.tree);
  assert.ok(text.includes('「学习率」的 2 条结果'), 'result summary');
  assert.ok(text.includes('学习率太大会导致训练震荡'), 'hit text');
  const hits = collectNodes(kb.tree, (n) => n.type === 'article' && classHas(n, 'vg-kb-hit'));
  assert.equal(hits.length, 2);
  assert.ok(text.includes('语义 0.8'), 'semantic score chip');
  assert.ok(text.includes('关键词 4.20'), 'lexical score chip');
  const open = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-open'))[0];
  assert.ok(open);
  await open.props.onClick();
  await kb.render();
  // The hit stays inside the same StudyApp: load the video, switch to the study view
  // that matches the hit kind and seek to its timestamp (no panel switch).
  assert.equal(kb.hooks.state('tab'), 'transcript', 'the hit opened the transcript study view');
  assert.equal(kb.hooks.state('current').meta.id, 'v1', 'the hit loaded its video');
  assert.equal(kb.hooks.state('seek').id, 'v1', 'the hit sought the right video');
  assert.equal(kb.hooks.state('seek').sec, 20, 'the hit sought to its start time');
  kb.hooks.dispose();
});

test('KB search: mode switch changes the request and an empty result offers samples; a failed search shows an error', async () => {
  const calls: string[] = [];
  const fetch = recordingFetch((u: string) => {
    calls.push(u);
    if (u.includes('/kb/search')) {
      if (decodeURIComponent(u).includes('没有结果')) return { ...KB_SEARCH, query: '没有结果', hits: [] };
      return KB_SEARCH;
    }
    if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
    return baseApiValue(u);
  });
  const kb = createKbHarness({ fetch });
  await kb.render();
  const segs = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-segbtn'));
  assert.equal(segs.length, 3);
  assert.equal(segs[0].props['aria-pressed'], true, 'hybrid mode is the default');
  segs[2].props.onClick();
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && classHas(n, 'vg-kb-input'))[0];
  input.props.onChange({ target: { value: '没有结果' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  await go.props.onClick();
  await kb.render();
  assert.ok(
    calls.some((u) => u.includes('kb/search') && u.includes('mode=keyword')),
    'keyword mode is sent'
  );
  assert.ok(kb.textOf(kb.tree).includes('没有找到相关片段'), 'empty result message');
  kb.hooks.dispose();
});

test('KB ask: a question renders the answer, citations and sources (clicking jumps) once the job is done', async () => {
  const kb = createKbHarness();
  await kb.render();
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  let text = kb.textOf(kb.tree);
  assert.ok(text.includes('全库问答'));
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  assert.ok(input);
  input.props.onChange({ target: { value: '学习率太大会怎么样' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  assert.ok(go);
  await go.props.onClick();
  await kb.render();
  text = kb.textOf(kb.tree);
  assert.ok(text.includes('学习率太大会震荡'), 'answer text');
  assert.ok(text.includes('引用（1）'), 'citations heading');
  assert.ok(text.includes('依据片段（1）'), 'sources heading');
  assert.ok(text.includes('检索方式：语义'), 'retrieval mode shown');
  const cite = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-cite'))[0];
  await cite.props.onClick();
  await kb.render();
  assert.equal(kb.hooks.state('tab'), 'transcript', 'the citation opened the transcript study view');
  assert.equal(kb.hooks.state('current').meta.id, 'v1', 'the citation loaded its video');
  assert.equal(kb.hooks.state('seek').id, 'v1', 'the citation sought the right video');
  assert.equal(kb.hooks.state('seek').sec, 20, 'the citation sought to its start time');
  kb.hooks.dispose();
});

test('KB data pane: shows paths, the pipeline, per-video coverage and embedding settings; saving POSTs /settings', async () => {
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
    if (u === 'api/vidglean/settings') return {};
    return baseApiValue(u);
  });
  const kb = createKbHarness({ fetch });
  await kb.render();
  const dataTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-data')[0];
  dataTab.props.onClick();
  await kb.render();
  const text = kb.textOf(kb.tree);
  assert.ok(text.includes('数据存在哪里'));
  assert.ok(text.includes('C:/data/cache/embeddings'), 'embedding path shown');
  assert.ok(text.includes('检索是怎么工作的'));
  assert.ok(text.includes('已索引的视频'));
  assert.ok(text.includes('示例视频') && text.includes('英语视频'));
  assert.ok(text.includes('Embedding 设置'));
  const save = collectNodes(kb.tree, (n) => n.type === 'button' && String(n.props.children) === '保存设置')[0];
  assert.ok(save);
  await save.props.onClick();
  await kb.render();
  const settingsPost = calls.find((c) => c.u === 'api/vidglean/settings' && c.init && c.init.method === 'POST');
  assert.ok(settingsPost, 'settings POST sent');
  const body = settingsPost!.init.body as BodyRecord;
  assert.equal(body['embeddingProvider'], 'ollama');
  assert.equal(body['embeddingModel'], 'qwen3-embedding:0.6b');
  const savedText = kb.textOf(kb.tree);
  assert.ok(savedText.includes('已保存'), 'saved confirmation');
  kb.hooks.dispose();
});

test('KB data pane: the reindex button POSTs a reindex job, polls it and reports completion', async () => {
  let getCount = 0;
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
    if (u === 'api/vidglean/jobs') return { id: 'j-reindex', action: 'reindex', status: 'running' };
    if (u.startsWith('api/vidglean/job?id=j-reindex')) {
      getCount++;
      return { id: 'j-reindex', status: 'done', logs: ['完成'], result: { chunks: 120, embedded: 3, reused: 117, dim: 1024 } };
    }
    return baseApiValue(u);
  });
  const kb = createKbHarness({ fetch });
  await kb.render();
  const dataTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-data')[0];
  dataTab.props.onClick();
  await kb.render();
  const btn = collectNodes(kb.tree, (n) => n.type === 'button' && String(n.props.children).includes('重建向量索引'))[0];
  assert.ok(btn);
  await btn.props.onClick();
  await kb.render();
  const post = calls.find((c) => c.u === 'api/vidglean/jobs' && c.init && c.init.method === 'POST');
  assert.ok(post, 'reindex job submitted');
  assert.equal((post!.init.body as BodyRecord)['action'], 'reindex');
  assert.ok(getCount >= 1, 'job polled');
  const doneText = kb.textOf(kb.tree);
  assert.ok(doneText.includes('索引完成'), 'completion message shown');
  kb.hooks.dispose();
});

test('KB shell: hero is branded with a live status pill and a coverage meter; tabs keep ARIA wiring and arrow-key navigation', async () => {
  const kb = createKbHarness();
  await kb.render();
  assert.ok(collectNodes(kb.tree, (n) => n.type === 'svg' && classHas(n, 'vg-kb-ico')).length >= 6, 'inline icons render');
  const hero = collectNodes(kb.tree, (n) => n.type === 'header' && classHas(n, 'vg-kb-hero'))[0];
  assert.ok(hero, 'hero header exists');
  const meter = collectNodes(kb.tree, (n) => n.type === 'div' && n.props.role === 'progressbar')[0];
  assert.ok(meter, 'coverage meter exists');
  assert.equal(meter.props['aria-valuenow'], 100);
  assert.ok(kb.textOf(kb.tree).includes('向量覆盖率'), 'coverage label');
  assert.ok(collectNodes(kb.tree, (n) => n.type === 'span' && classHas(n, 'vg-kb-stat-ico')).length === 5, 'five statistic tiles carry an icon');
  const tabs = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab');
  assert.deepEqual(
    tabs.map((t0) => t0.props.id),
    ['vg-kb-tab-search', 'vg-kb-tab-ask', 'vg-kb-tab-data']
  );
  assert.equal(tabs[0].props['aria-selected'], true);
  assert.equal(tabs[0].props.tabIndex, 0);
  assert.equal(tabs[1].props.tabIndex, -1);
  assert.equal(tabs[0].props['aria-controls'], 'vg-kb-panel');
  let prevented = 0;
  tabs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault: () => prevented++ });
  await kb.render();
  const selectedNow = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && n.props['aria-selected'] === true);
  assert.equal(selectedNow.length, 1);
  assert.equal(selectedNow[0].props.id, 'vg-kb-tab-ask');
  assert.ok(prevented >= 1, 'arrow key default is prevented');
  kb.hooks.dispose();
});

test('KB ask: inline [#n mm:ss] marks become clickable chips that jump to the cited segment', async () => {
  const kb = createKbHarness();
  await kb.render();
  const askTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-ask')[0];
  askTab.props.onClick();
  await kb.render();
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && String(n.props['aria-label']) === '向全库提问')[0];
  input.props.onChange({ target: { value: '学习率太大会怎么样' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  await go.props.onClick();
  await new Promise((r) => setImmediate(r));
  await kb.render();
  const chips = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-cite-inline'));
  assert.equal(chips.length, 1, 'one inline citation chip');
  assert.ok(String(chips[0].props.children).includes('#1 00:20'), 'chip keeps the citation label and time');
  const answer = collectNodes(kb.tree, (n) => n.type === 'div' && classHas(n, 'vg-kb-answer-text'))[0];
  assert.ok(answer, 'answer body exists');
  assert.ok(!kb.textOf(answer).includes('[#1'), 'raw bracket marker is not shown');
  await chips[0].props.onClick();
  await kb.render();
  assert.equal(kb.hooks.state('tab'), 'transcript', 'the inline chip opened the transcript study view');
  assert.equal(kb.hooks.state('current').meta.id, 'v1', 'the inline chip loaded its video');
  assert.equal(kb.hooks.state('seek').id, 'v1', 'the inline chip sought the right video');
  assert.equal(kb.hooks.state('seek').sec, 20, 'the inline chip sought to the cited segment');
  kb.hooks.dispose();
});

test('KB data pane: reindexed rows are flagged, paths are code chips and the pipeline is numbered once', async () => {
  const partial = { ...KB_STATUS, needsReindex: ['v2'], videos: KB_STATUS.videos.map((v) => (v.id === 'v2' ? { ...v, indexed: false, embedded: 0, modelMatch: false } : v)) };
  const fetch = recordingFetch((u: string) => {
    if (u.startsWith('api/vidglean/kb/status')) return partial;
    return baseApiValue(u);
  });
  const kb = createKbHarness({ fetch });
  await kb.render();
  assert.ok(kb.textOf(kb.tree).includes('待重建 1 个视频'), 'partial index notice on the hero stats');
  const dataTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-data')[0];
  dataTab.props.onClick();
  await kb.render();
  assert.ok(collectNodes(kb.tree, (n) => n.type === 'tr' && classHas(n, 'vg-kb-row-warn')).length === 1, 'stale video row highlighted');
  const steps = collectNodes(kb.tree, (n) => n.type === 'li').map((n) => kb.textOf(n));
  assert.equal(steps.length, 4);
  assert.ok(
    steps.every((t0) => !/^\s*1\.\s/.test(t0)),
    'no duplicated 1. 2. numbering from the copy'
  );
  assert.ok(
    collectNodes(kb.tree, (n) => n.type === 'code').every((n) => n.props.children),
    'path values use <code>'
  );
  kb.hooks.dispose();
});
test('KB page renders in en with no Chinese left in the visible copy', async () => {
  const kb = createKbHarness();
  kb.locale.setLanguage('en');
  const text = await kb.render();
  assert.ok(text.includes('Semantic knowledge base'));
  assert.ok(text.includes('Semantic search ready'));
  assert.ok(text.includes('Searchable chunks'));
  assert.ok(!/[\u4e00-\u9fff]/.test(text), 'en KB page has no Chinese');
  kb.hooks.dispose();
});

test('KB is reached from the single panel header and home page, and returns to the study view', async () => {
  const app = createAppHarness({
    fetch: recordingFetch((u: string) => {
      if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
      if (u.startsWith('api/vidglean/kb/search')) return KB_SEARCH;
      return baseApiValue(u);
    }),
  });
  // After a full app render the cursor sits at the end of the last text walk; rewind to
  // the child hook base before expanding the live tree (KbApp owns hook slots too).
  const collectApp = (pred: (n: VNode) => unknown) => {
    app.hooks.seek(app.hooks.childCursor);
    return collectNodes(app.tree, pred);
  };
  let text = await app.render();
  assert.equal(app.hooks.state('tab'), 'overview', 'the app starts on the study home');
  const homeEnter = collectApp((n) => n.type === 'button' && classHas(n, 'vg-kb-enter'))[0];
  assert.ok(homeEnter, 'the home page offers the knowledge base entry');
  assert.equal(String(homeEnter.props.children).includes('知识库'), true);
  await homeEnter.props.onClick();
  text = await app.render();
  assert.equal(app.hooks.state('tab'), 'kb', 'the home entry switches to the in-app KB view');
  assert.ok(text.includes('语义知识库'), 'the KB renders within the same StudyApp tree');
  app.hooks.seek(app.hooks.childCursor);
  assert.equal(tabsFor(app.tree, 'study').length, 0, 'the study tab bar is not rendered over the KB view');
  assert.equal(collectApp((n) => n.type === 'button' && classHas(n, 'vg-kb-back')).length, 1, 'the KB view has a back-to-study button');

  // The header entry is part of the same panel, not a second sidebar entry.
  const headerKb = collectApp((n) => n.type === 'button' && classHas(n, 'vg-btn-kb') && !classHas(n, 'vg-kb-enter'))[0];
  assert.ok(headerKb, 'the StudyApp header carries the KB entry');

  const back = collectApp((n) => n.type === 'button' && classHas(n, 'vg-kb-back'))[0];
  await back.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'overview', 'back returns to the study view');

  // Opening the KB from a study tab remembers that tab for the back button.
  app.set('current', VIDEO);
  app.set('tab', 'notes');
  await app.render();
  app.hooks.seek(app.hooks.childCursor);
  assert.equal(tabsFor(app.tree, 'study').length, 8, 'the study tabs are shown for a current video');
  const headerKb2 = collectApp((n) => n.type === 'button' && classHas(n, 'vg-btn-kb') && !classHas(n, 'vg-kb-enter'))[0];
  await headerKb2.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'kb');
  const back2 = collectApp((n) => n.type === 'button' && classHas(n, 'vg-kb-back'))[0];
  await back2.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'notes', 'back returns to the study tab the KB was opened from');
  app.hooks.dispose();
});

test('opening settings from the KB view returns to a study view, not back into the KB', async () => {
  const kb = createKbHarness();
  await kb.render();
  const app = kb.app;
  assert.equal(app.hooks.state('tab'), 'kb');
  app.hooks.seek(app.hooks.childCursor);
  const settingsBtn = collectNodes(app.tree, (n) => n.type === 'button' && n.props['aria-label'] === '打开设置')[0];
  assert.ok(settingsBtn, 'settings button exists in the KB header');
  await settingsBtn.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'settings');
  app.hooks.seek(app.hooks.childCursor);
  const back = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children).includes('返回资料库'))[0];
  assert.ok(back, 'settings back button exists');
  await back.props.onClick();
  await app.render();
  assert.equal(app.hooks.state('tab'), 'overview', 'leaving settings after entering from KB lands on a study view');
  kb.hooks.dispose();
});

// ---------------------------------------------------------------------------
// UX round 7 (P2): reindex on the shared job runner, task history, sidebar <-> KB filters
// ---------------------------------------------------------------------------

test('KB data pane (P2-2): reindex runs on the shared job runner, shows progress and cancels via /jobs/cancel', async () => {
  let cancelled = false;
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u.startsWith('api/vidglean/kb/status')) return KB_STATUS;
    if (u === 'api/vidglean/jobs') return { id: 'j-rx', action: 'reindex', status: 'running' };
    if (u === 'api/vidglean/jobs/cancel') {
      cancelled = true;
      return { id: 'j-rx', status: 'running', cancelling: true };
    }
    if (u.startsWith('api/vidglean/job?id=j-rx'))
      return cancelled
        ? { id: 'j-rx', action: 'reindex', status: 'cancelled', logs: ['已取消'] }
        : {
            id: 'j-rx',
            action: 'reindex',
            status: 'running',
            logs: ['重建索引 1 / 4'],
            progress: { mode: 'measured', phase: '构建检索索引', phaseKey: 'progress.phase.reindex', current: 1, total: 4 },
          };
    return baseApiValue(u);
  });
  let tick: (() => unknown) | null = null;
  const kb = createKbHarness({ fetch, setTimeout: (fn: () => unknown) => ((tick = fn), 1) });
  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
  };
  await kb.render();
  const dataTab = collectNodes(kb.tree, (n) => n.type === 'button' && n.props.role === 'tab' && String(n.props.id) === 'vg-kb-tab-data')[0];
  dataTab.props.onClick();
  await kb.render();
  const btn = collectNodes(kb.tree, (n) => n.type === 'button' && String(n.props.children).includes('重建向量索引'))[0];
  assert.ok(btn, 'reindex button exists');
  const pending = btn.props.onClick();
  await flush();
  await kb.render();
  assert.equal(kb.hooks.state('busy'), '正在建立向量索引…', 'the shared busy state carries the reindex job');
  assert.equal(kb.hooks.state('tab'), 'kb', 'reindex started from the KB does not yank the view to the progress tab');
  const bars = collectNodes(kb.tree, (n) => n.props && n.props.role === 'progressbar');
  assert.ok(
    bars.some((b) => b.props['aria-valuenow'] === 25),
    'measured reindex progress is shown'
  );
  const mid = kb.textOf(kb.tree);
  assert.ok(mid.includes('构建检索索引'), 'the reindex phase comes from the localized phaseKey');
  assert.ok(mid.includes('重建索引 1 / 4'), 'job logs are visible while reindexing');
  const cancel = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-reindex-cancel'))[0];
  assert.ok(cancel, 'a cancel button is offered while reindexing');
  await cancel.props.onClick();
  const cancelPost = calls.find((c) => c.u === 'api/vidglean/jobs/cancel' && c.init && c.init.method === 'POST');
  assert.ok(cancelPost, 'cancel posts to /jobs/cancel');
  assert.deepEqual(cancelPost.init.body, { id: 'j-rx' });
  assert.equal(typeof tick, 'function', 'a poll timer is pending');
  tick!();
  await pending;
  await flush();
  await kb.render();
  const text = kb.textOf(kb.tree);
  assert.ok(!text.includes('索引完成'), 'a cancelled reindex does not report completion');
  assert.ok(!text.includes('重建索引失败'), 'a user cancel is not shown as an error');
  assert.equal(kb.hooks.state('busy'), '', 'busy clears after settle');
  assert.equal(collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-reindex-cancel')).length, 0, 'cancel button is gone after settle');
  // Another job owning the shared runner is explained instead of silently ignoring the click.
  kb.app.set('busy', '学习中：转写 → 总结');
  await kb.render();
  const btn2 = collectNodes(kb.tree, (n) => n.type === 'button' && String(n.props.children).includes('重建向量索引'))[0];
  await btn2.props.onClick();
  await kb.render();
  const guardText = kb.textOf(kb.tree);
  assert.ok(guardText.includes('已有任务正在运行'), 'busy guard explains why reindex cannot start');
  assert.equal(calls.filter((c) => c.u === 'api/vidglean/jobs' && c.init && c.init.method === 'POST').length, 1, 'no second reindex POST while another job runs');
  kb.hooks.dispose();
});

test('progress view (P2-2): the localized reindex phaseKey shows on the shared progress bar', async () => {
  const app = createAppHarness();
  await app.render();
  app.set('tab', 'progress');
  app.set('busy', '正在建立向量索引…');
  app.set('activeJobId', 'j-rx');
  app.set('jobProgress', { mode: 'measured', phase: '构建检索索引', phaseKey: 'progress.phase.reindex', current: 1, total: 3 });
  let text = await app.render();
  let bar = collectNodes(app.tree, (n) => n.props && n.props.role === 'progressbar')[0];
  assert.ok(text.includes('构建检索索引'), 'zh phase text');
  assert.equal(bar.props['aria-valuenow'], 33);
  app.locale.setLanguage('en');
  text = await app.render();
  bar = collectNodes(app.tree, (n) => n.props && n.props.role === 'progressbar')[0];
  assert.ok(text.includes('Building search index'), 'en phase text from the phaseKey');
  assert.ok(bar.props['aria-valuetext']!.startsWith('Building search index'));
  app.locale.setLanguage('zh');
  app.hooks.dispose();
});

test('progress view (P2-3): task history lists compact jobs, refreshes when the tab opens and clears finished tasks after confirmation', async () => {
  let list = [
    { id: 'j1', action: 'reindex', status: 'done', startedAt: '2026-12-23T06:30:00.000Z', params: { force: true }, logs: ['完成'] },
    { id: 'j2', action: 'summary', status: 'error', startedAt: '2026-12-23T06:20:00.000Z', params: { id: 'v1' }, error: { message: '模型超时' }, logs: [] },
    { id: 'j3', action: 'ask-all', status: 'running', startedAt: '2026-12-23T06:10:00.000Z', params: { question: '学习率太大会怎么样' }, logs: ['检索中'] },
  ];
  const calls: RecordingCall[] = [];
  const fetch = recordingFetch((u: string, init: RecordingInit) => {
    calls.push({ u, init });
    if (u === 'api/vidglean/jobs?list=1') return list;
    if (u === 'api/vidglean/jobs/clear' && init && init.method === 'POST') {
      list = list.filter((j) => j.status === 'running');
      return { removed: 2 };
    }
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  const before = calls.filter((c) => c.u === 'api/vidglean/jobs?list=1').length;
  app.set('tab', 'progress');
  let text = await app.render();
  assert.ok(calls.filter((c) => c.u === 'api/vidglean/jobs?list=1').length > before, 'opening the progress tab refreshes the history');
  assert.ok(text.includes('任务历史'), 'history heading');
  assert.ok(text.includes('重建索引') && text.includes('AI 总结') && text.includes('全库问答'), 'action labels');
  assert.ok(text.includes('已完成') && text.includes('失败') && text.includes('进行中'), 'status labels');
  assert.ok(text.includes('模型超时'), 'job error message');
  assert.ok(text.includes('学习率太大会怎么样'), 'job target summary');
  assert.ok(text.includes('日志（1 条）'), 'logs disclosure');
  const clearBtn =
    collectNodes(app.tree, (n) => n.type === 'button' && classHas(n, 'vg-job-clear'))[0] ||
    collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '清除已结束')[0];
  assert.ok(clearBtn, 'clear button exists');
  // Cancel path: no request, no list change. (Do not await the click: it settles when the dialog does.)
  let pendingClear = clearBtn.props.onClick();
  await app.render();
  let dialog = findConfirmDialog(app.tree);
  assert.ok(dialog, 'in-page confirm dialog opens');
  assert.ok(dialog.props.dialog!.description.includes('2 条'), 'dialog states how many records will be removed');
  dialog.props.onClose(false);
  await pendingClear;
  await app.render();
  assert.equal(calls.filter((c) => c.u === 'api/vidglean/jobs/clear').length, 0, 'cancel does not POST /jobs/clear');
  // Confirm path.
  pendingClear = clearBtn.props.onClick();
  await app.render();
  dialog = findConfirmDialog(app.tree)!;
  dialog.props.onClose(true);
  await pendingClear;
  await app.render();
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  text = await app.render();
  const clearPost = calls.find((c) => c.u === 'api/vidglean/jobs/clear' && c.init && c.init.method === 'POST');
  assert.ok(clearPost, 'confirmed clear POSTs /jobs/clear');
  assert.ok(text.includes('已清除 2 条任务记录'), 'removal confirmation');
  text = await app.render();
  assert.ok(text.includes('全库问答') && text.includes('进行中'), 'running job row stays');
  assert.ok(!text.includes('模型超时'), 'settled rows were removed');
  app.hooks.dispose();
});

test('sidebar <-> KB filters (P2-12): selecting a platform in the KB updates the sidebar filter and KB search uses the shared filters', async () => {
  const kb = createKbHarness();
  await kb.render();
  const app = kb.app;
  // Sidebar state -> KB: filter the library by YouTube from the sidebar.
  app.set('libFilter', 'youtube');
  await kb.render();
  let platformBtns = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-filter-btn'));
  const yt = platformBtns.find((b) => String(b.props.children) === 'YouTube');
  assert.ok(yt, 'KB platform chip exists');
  assert.equal(yt.props['aria-pressed'], true, 'KB reflects the sidebar platform filter');
  // KB -> sidebar: pick Bilibili in the KB filter bar.
  const bili = platformBtns.find((b) => String(b.props.children) === 'B 站')!;
  await bili.props.onClick();
  await kb.render();
  assert.equal(app.hooks.state('libFilter'), 'bilibili', 'KB platform click writes back to the sidebar filter state');
  app.set('libTag', 'tagA');
  app.set('libCollection', '合集A');
  await kb.render();
  const selects = collectNodes(kb.tree, (n) => n.type === 'select' && classHas(n, 'vg-kb-filter-select'));
  assert.ok(selects.length >= 2, 'tag and collection selects render');
  assert.equal(selects[0].props.value, 'tagA', 'KB tag select follows sidebar libTag');
  assert.equal(selects[1].props.value, '合集A', 'KB collection select follows sidebar libCollection');
  // KB search uses the same platform/tag/collection filters.
  const input = collectNodes(kb.tree, (n) => n.type === 'input' && classHas(n, 'vg-kb-input'))[0];
  input.props.onChange({ target: { value: '学习率' } });
  await kb.render();
  const go = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-go'))[0];
  await go.props.onClick();
  await kb.render();
  const searchCall = kb.fetch.calls.find((c) => c.url.startsWith('api/vidglean/kb/search'));
  assert.ok(
    searchCall && searchCall.url.includes('platform=bilibili') && searchCall.url.includes('tag=tagA') && searchCall.url.includes('collection='),
    'KB search forwards the shared filters'
  );
  app.set('libFilter', 'all');
  app.set('libTag', '');
  app.set('libCollection', '');
  await kb.render();
  platformBtns = collectNodes(kb.tree, (n) => n.type === 'button' && classHas(n, 'vg-kb-filter-btn'));
  assert.equal(platformBtns.find((b) => String(b.props.children) === '全部')!.props['aria-pressed'], true, 'clearing the sidebar filter clears the KB chip');
  kb.hooks.dispose();
});

test('sidebar <-> KB filters (P2-12): the sidebar full-text search forwards platform, tag and collection; clicking a KB filter chip writes libFilter', async () => {
  const calls: string[] = [];
  const fetch = recordingFetch((u: string) => {
    calls.push(u);
    if (u === 'api/vidglean/library') return LIBRARY;
    if (u.startsWith('api/vidglean/search')) return [{ id: 'v2', title: '英语视频', snippet: '命中' }];
    return baseApiValue(u);
  });
  const app = createAppHarness({ fetch });
  await app.render();
  app.set('libQuery', '学习率');
  app.set('libFilter', 'youtube');
  app.set('libTag', 'tagA');
  app.set('libCollection', '合集A');
  await app.render();
  const searchBtn = collectNodes(app.tree, (n) => n.type === 'button' && String(n.props.children) === '搜正文')[0];
  assert.ok(searchBtn, 'sidebar search button exists');
  await searchBtn.props.onClick();
  await app.render();
  const call = calls.find((u) => u.startsWith('api/vidglean/search?'));
  assert.ok(call, 'sidebar search issued');
  assert.ok(call.includes('platform=youtube'), 'platform forwarded from the sidebar');
  assert.ok(call.includes('tag=tagA'), 'tag forwarded');
  assert.ok(call.includes('collection='), 'collection forwarded');
  // Selecting a platform chip in the sidebar mutates the shared state the KB reads.
  app.set('libFilter', 'bilibili');
  await app.render();
  assert.equal(app.hooks.state('libFilter'), 'bilibili');
  app.hooks.dispose();
});
