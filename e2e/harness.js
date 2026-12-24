(function () {
  const errors = [];
  window.__e2e = { errors, calls: [], booted: false };
  window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));
  window.addEventListener('unhandledrejection', (e) => errors.push(`unhandledrejection: ${String(e.reason)}`));
  const origError = console.error;
  console.error = function (...args) {
    let fmt = String(args[0] || '');
    let ai = 1;
    fmt = fmt.replace(/%s/g, () => String(args[ai++]));
    errors.push(
      fmt +
        (ai < args.length
          ? ` | ${args
              .slice(ai)
              .map((a) => {
                try {
                  return typeof a === 'string' ? a : JSON.stringify(a);
                } catch (e) {
                  return String(a);
                }
              })
              .join(' | ')}`
          : '')
    );
    origError.apply(console, args);
  };
  const calls = window.__e2e.calls;
  const library = [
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
      collections: ['AI/检索'],
      favorite: false,
      review: { state: 'reviewed', count: 2, lastReviewedAt: '2026-12-01T00:00:00.000Z' },
      cardCount: 2,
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
  ];
  const video = {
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
      collections: ['AI/检索'],
      favorite: false,
      review: { state: 'reviewed', count: 2, lastReviewedAt: '2026-12-01T00:00:00.000Z', ease: 2.5, intervalDays: 6, reps: 2, dueAt: '2026-12-30T00:00:00.000Z', lapses: 0 },
      files: { mp4: '/tmp/v1.mp4' },
      desc: '示例简介',
    },
    summary: { text: '## 总结\n\n- 要点一\n- 要点二 [00:05]' },
    notes: {
      title: '笔记',
      overview: '概述',
      chapters: [{ start: 0, title: '第一章', summary: '章概述', points: [{ title: '要点', detail: '细节 [00:05]', evidence: [{ t: 5, quote: '引用' }] }] }],
      concepts: [{ term: '概念', meaning: '含义', t: 5 }],
      formulas: [],
      tips: [],
      takeaways: [],
    },
    cards: [{ q: '问题一', a: '答案一', t: 10, tag: '标签' }],
    quiz: [{ q: '题目一', options: ['A. 选项一', 'B. 选项二'], answer: 'A', explain: '解析', t: 12 }],
    transcript: { segments: [{ start: 0, text: '转写文本' }] },
    chat: [],
  };
  const home = {
    stats: {
      videos: 2,
      reviewed: 1,
      learning: 0,
      mastered: 0,
      reviewCount: 2,
      cards: 2,
      quiz: 1,
      chapters: 1,
      concepts: 1,
      chat: 0,
      favorites: 1,
      collections: 1,
      lastStudiedAt: null,
      lastReviewedAt: '2026-12-01T00:00:00.000Z',
      dueToday: 1,
      overdue: 1,
    },
    queue: [
      {
        id: 'v1',
        title: '示例视频',
        platform: 'bilibili',
        reason: 'due',
        cardCount: 2,
        quizCount: 1,
        state: 'reviewed',
        count: 2,
        lastReviewedAt: '2026-12-01T00:00:00.000Z',
        dueAt: '2026-12-30T00:00:00.000Z',
        intervalDays: 6,
        ease: 2.5,
      },
    ],
    concepts: [{ term: '概念', meaning: '含义', t: 5, id: 'v1', title: '示例视频', platform: 'bilibili' }],
    recent: [{ id: 'v1', title: '示例视频', platform: 'bilibili', updatedAt: '2026-12-01T00:00:00.000Z' }],
  };
  const settings = {
    hasCookie: false,
    hasYoutubeCookies: false,
    youtubeProxy: '',
    youtubeMaxHeight: 720,
    genericProxy: '',
    genericMaxHeight: 720,
    youtubeBrowser: '',
    asrModel: 'small',
    language: 'zh',
    keepMedia: true,
    perSite: {},
  };
  const status = {
    version: '0.6.0',
    settings,
    account: { bilibili: { loggedIn: false }, youtube: { cookiesOk: false } },
    env: {
      dataRoot: 'C:/data',
      ffmpeg: { ok: true, version: '6' },
      asr: { ok: true, engine: 'sherpa-onnx-whisper', model: 'small', modelReady: true, native: true },
      ytDlp: { ok: false },
      qrcode: { ok: true, engine: 'uqr' },
      youtube: { proxy: '', proxyConfigured: false, cookies: false },
      cookie: false,
    },
    model: { provider: '', model: '' },
  };
  const account = { bilibili: { loggedIn: false }, youtube: { cookies: { configured: false } } };
  const storage = { dataRoot: 'C:/data', totalBytes: 1024, parts: {}, libraryCount: 2, settingsFile: 'settings.json', settingsExists: true, settingsBytes: 128 };
  window.fetch = async function (url, init) {
    const u = String(url);
    const method = (init && init.method) || 'GET';
    let body;
    try {
      body = init && init.body ? JSON.parse(String(init.body)) : undefined;
    } catch (e) {}
    calls.push({ url: u, method, body });
    const ok = (value) => ({ ok: true, status: 200, json: async () => ({ ok: true, value }) });
    if (u.startsWith('api/vidglean/status')) return ok(status);
    if (u === 'api/vidglean/library') return ok(library);
    if (u === 'api/vidglean/knowledge-home') return ok(home);
    if (u === 'api/vidglean/account') return ok(account);
    if (u === 'api/vidglean/storage') return ok(storage);
    if (u.startsWith('api/vidglean/video?id=')) return ok(video);
    if (u.startsWith('api/vidglean/jobs')) return ok([]);
    if (u === 'api/vidglean/video-review')
      return ok({ state: 'reviewed', count: 3, lastReviewedAt: new Date().toISOString(), ease: 2.5, intervalDays: 6, reps: 3, dueAt: '2027-01-05T00:00:00.000Z', lapses: 0 });
    if (u === 'api/vidglean/video-tags') return ok({ tags: ['tagA'], collections: ['AI/检索'] });
    return ok({});
  };
  const localeState = { lang: 'zh', registrations: [] };
  window.__e2e.setLocale = (lang) => {
    localeState.lang = lang;
    if (window.__e2e.rerender) window.__e2e.rerender();
  };
  const locale = {
    get language() {
      return localeState.lang;
    },
    register(ns, dicts) {
      localeState.registrations.push({ ns, dicts });
      return function () {};
    },
    bind(ns) {
      return function (key, params) {
        const reg = localeState.registrations.find((r) => r.ns === ns);
        const dict = reg && (reg.dicts[localeState.lang] || reg.dicts.zh);
        let text = dict && typeof dict[key] === 'string' ? dict[key] : key;
        if (params) for (const k of Object.keys(params)) text = text.split(`{${k}}`).join(String(params[k]));
        return text;
      };
    },
  };
  let mainComp = null;
  const plugin = window.__vgDef.factory(function (name) {
    if (name !== 'react') throw new Error(`unexpected require ${name}`);
    return window.React;
  });
  plugin.apply({
    effect(fn, label) {
      if (label === 'dsh-vidglean: dictionaries' || label === 'dsh-vidglean: styles') fn();
    },
    slots: {
      inject(_n, cb) {
        return cb();
      },
      register(meta, comp) {
        if (meta.name === 'main' && meta.key === 'dsh-vidglean') mainComp = comp;
        return function () {};
      },
    },
    locale,
  });
  function Boot() {
    const [lang, setLang] = window.React.useState(localeState.lang);
    window.__e2e.rerender = () => setLang(localeState.lang);
    void lang;
    return window.React.createElement(mainComp);
  }
  const root = window.ReactDOM.createRoot(document.getElementById('root'));
  root.render(window.React.createElement(Boot));
  window.__e2e.booted = true;
})();
