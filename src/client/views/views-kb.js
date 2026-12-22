/* ---------------- knowledge base: semantic search, whole-library Q&A and index data ---------------- */
// The KB is a second main panel (sidebar entry "知识库"). Main is a keyed slot, so switching
// between panels unmounts this app; the only shared hand-off is the pending "open video at t"
// target stored in kbHandoff by kbRequestOpen() and consumed by StudyApp on mount (state.js).
function kbRequestOpen(hit) {
  if (!hit || !hit.id) return;
  const tab = hit.kind === 'transcript' ? 'transcript' : hit.kind === 'card' ? 'cards' : hit.kind === 'quiz' ? 'quiz' : 'summary';
  kbHandoff = { id: hit.id, sec: Math.max(0, Math.floor(Number(hit.start) || 0)), tab };
}
function kbTakeHandoff() {
  const h0 = kbHandoff;
  kbHandoff = null;
  return h0;
}
function kbKindLabel(kind) {
  const key = 'kb.result.kind.' + kind;
  const s = t(key);
  return s === key ? kind : s;
}
function kbModeLabel(mode) {
  return mode === 'hybrid' ? t('kb.search.mode.auto') : mode === 'semantic' ? t('kb.search.mode.semantic') : t('kb.search.mode.keyword');
}

/** Hero: one status pill + five facts read from GET /kb/status. */
function kbStatusPill(status) {
  if (!status) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.search.busy'));
  if (!status.enabled) return h('span', { className: 'vg-kb-pill vg-kb-pill-off' }, t('kb.status.disabled'));
  if (!status.probe || !status.probe.reachable) return h('span', { className: 'vg-kb-pill vg-kb-pill-err' }, t('kb.status.offline'));
  if (!status.probe.modelInstalled) return h('span', { className: 'vg-kb-pill vg-kb-pill-err' }, t('kb.status.modelMissing', { model: status.model }));
  if (!status.totals.indexedVideos) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.status.noindex'));
  if (status.needsReindex && status.needsReindex.length) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.status.partial'));
  return h('span', { className: 'vg-kb-pill vg-kb-pill-ok' }, t('kb.status.ready'));
}
function kbStatCards(status) {
  const totals = (status && status.totals) || {};
  const items = [
    ['videos', t('kb.stat.videos'), String(totals.videos || 0)],
    ['chunks', t('kb.stat.chunks'), String(totals.chunks || 0)],
    ['embedded', t('kb.stat.embedded'), String(totals.embedded || 0)],
    ['dim', t('kb.stat.dim'), String((status && status.dim) || 0)],
    ['bytes', t('kb.stat.bytes'), fmtBytes(totals.bytes || 0)],
  ];
  return h(
    'div',
    { className: 'vg-kb-stats', 'aria-label': t('kb.title') },
    items.map(([k, label, value]) => h('div', { key: k, className: 'vg-kb-stat' }, h('div', { className: 'vg-kb-stat-v' }, value), h('div', { className: 'vg-kb-stat-l' }, label)))
  );
}

function kbSearchPane(props) {
  const { query, setQuery, mode, setMode, busy, res, err, runSearch } = props;
  const samples = [t('kb.search.sample1'), t('kb.search.sample2'), t('kb.search.sample3')];
  const modes = [['auto', 'kb.search.mode.auto', 'kb.search.hint.auto'], ['semantic', 'kb.search.mode.semantic', 'kb.search.hint.semantic'], ['keyword', 'kb.search.mode.keyword', 'kb.search.hint.keyword']];
  const hits = (res && res.hits) || [];
  const activeMode = res ? res.mode : '';
  return h(
    'div',
    { className: 'vg-kb-pane' },
    h(
      'div',
      { className: 'vg-kb-searchbox' },
      h('input', {
        className: 'vg-input vg-kb-input',
        type: 'search',
        value: query,
        placeholder: t('kb.search.placeholder'),
        'aria-label': t('kb.search.aria'),
        onChange: (e) => setQuery(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter' && !isImeComposing(e)) runSearch();
        },
      }),
      h('button', { type: 'button', className: 'vg-btn vg-btn-primary vg-kb-go', onClick: () => runSearch(), disabled: busy || !String(query || '').trim() }, busy ? t('kb.search.busy') : t('kb.search.button'))
    ),
    h(
      'div',
      { className: 'vg-kb-modes' },
      h('div', { className: 'vg-kb-seg', role: 'group', 'aria-label': t('kb.search.modeAria') }, modes.map(([k, labelKey]) => h('button', { key: k, type: 'button', className: 'vg-kb-segbtn' + (mode === k ? ' on' : ''), 'aria-pressed': mode === k, onClick: () => setMode(k) }, t(labelKey)))),
      h('span', { className: 'vg-kb-hint' }, t(modes.find((m) => m[0] === mode)[2]))
    ),
    err ? h('div', { className: 'vg-banner err', role: 'alert' }, err) : null,
    res && res.degraded ? h('div', { className: 'vg-banner', role: 'status' }, t('kb.search.degraded', { reason: res.reason || '' })) : null,
    res
      ? h(
          'div',
          { className: 'vg-kb-results' },
          h('div', { className: 'vg-kb-results-head' }, t('kb.search.summary', { q: res.query, n: hits.length, mode: kbModeLabel(activeMode), ms: Number(res.tookMs) || 0 })),
          hits.length
            ? hits.map((hit, i) =>
                h(
                  'article',
                  { key: hit.id + ':' + hit.kind + ':' + hit.start + ':' + i, className: 'vg-kb-hit' },
                  h(
                    'div',
                    { className: 'vg-kb-hit-head' },
                    h('span', { className: 'vg-kb-kind vg-kb-kind-' + hit.kind }, kbKindLabel(hit.kind)),
                    h('button', { type: 'button', className: 'vg-kb-hit-title', onClick: () => props.openHit(hit), title: t('kb.result.openTitle') }, hit.title),
                    hit.start > 0 || hit.end > 0 ? h('span', { className: 'vg-kb-hit-time' }, clock(hit.start)) : null
                  ),
                  h('p', { className: 'vg-kb-hit-text' }, hit.text),
                  h(
                    'div',
                    { className: 'vg-kb-hit-foot' },
                    hit.semantic !== null && hit.semantic !== undefined ? h('span', { className: 'vg-kb-chip' }, t('kb.result.semantic', { n: Number(hit.semantic).toFixed(3) })) : null,
                    hit.lexical !== null && hit.lexical !== undefined && hit.lexical > 0 ? h('span', { className: 'vg-kb-chip' }, t('kb.result.lexical', { n: Number(hit.lexical).toFixed(2) })) : null,
                    h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-open', onClick: () => props.openHit(hit) }, '▶ ' + t('kb.result.jump'))
                  )
                )
              )
            : h(
                'div',
                { className: 'vg-kb-none' },
                h('div', { className: 'vg-kb-none-title' }, t('kb.search.none')),
                h('div', { className: 'vg-kb-hint' }, t('kb.search.noneHint')),
                h('div', { className: 'vg-kb-samples' }, samples.map((s) => h('button', { key: s, type: 'button', className: 'vg-kb-sample', onClick: () => { setQuery(s); runSearch(s); } }, s)))
              )
        )
      : h(
          'div',
          { className: 'vg-kb-empty' },
          h('div', { className: 'vg-kb-empty-title' }, t('kb.search.emptyTitle')),
          h('div', { className: 'vg-kb-hint' }, t('kb.search.emptySub')),
          h('div', { className: 'vg-kb-samples' }, samples.map((s) => h('button', { key: s, type: 'button', className: 'vg-kb-sample', onClick: () => { setQuery(s); runSearch(s); } }, s)))
        )
  );
}

function kbAskPane(props) {
  const { askQ, setAskQ, askBusy, askRes, askErr, runAsk, openHit, openSource } = props;
  const cites = (askRes && askRes.citations) || [];
  const sources = (askRes && askRes.sources) || [];
  const retrieval = askRes && askRes.retrieval;
  return h(
    'div',
    { className: 'vg-kb-pane' },
    h('p', { className: 'vg-kb-pane-desc' }, t('kb.ask.desc')),
    h(
      'div',
      { className: 'vg-kb-searchbox' },
      h('input', {
        className: 'vg-input vg-kb-input',
        type: 'text',
        value: askQ,
        placeholder: t('kb.ask.placeholder'),
        'aria-label': t('kb.ask.aria'),
        onChange: (e) => setAskQ(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter' && !isImeComposing(e)) runAsk();
        },
      }),
      h('button', { type: 'button', className: 'vg-btn vg-btn-primary vg-kb-go', onClick: () => runAsk(), disabled: askBusy || !String(askQ || '').trim() }, askBusy ? t('kb.ask.busy') : t('kb.ask.button'))
    ),
    askErr ? h('div', { className: 'vg-banner err', role: 'alert' }, askErr) : null,
    askRes
      ? h(
          'div',
          { className: 'vg-kb-answer' },
          h('div', { className: 'vg-kb-answer-text' }, askRes.text || ''),
          retrieval && retrieval.mode ? h('div', { className: 'vg-kb-hint' }, t('kb.ask.retrieval', { mode: retrieval.mode === 'semantic' ? t('kb.search.mode.semantic') : kbModeLabel(retrieval.mode) })) : null,
          cites.length
            ? h(
                'div',
                { className: 'vg-kb-cites' },
                h('div', { className: 'vg-kb-cites-title' }, t('kb.ask.cites', { n: cites.length })),
                cites.map((c, i) => h('button', { key: i, type: 'button', className: 'vg-kb-cite', onClick: () => openHit({ id: c.id, start: c.t, kind: 'transcript', title: c.title }) }, '#' + c.label + ' [' + clock(c.t) + '] ' + (c.title || '') + ' — ' + String(c.text || '').slice(0, 80)))
              )
            : null,
          sources.length
            ? h(
                'div',
                { className: 'vg-kb-sources' },
                h('div', { className: 'vg-kb-cites-title' }, t('kb.ask.sources', { n: sources.length })),
                sources.map((s) => h('div', { key: s.id, className: 'vg-kb-source' }, h('button', { type: 'button', className: 'vg-kb-hit-title', onClick: () => openSource(s) }, '#' + s.label + ' ' + s.title), h('span', { className: 'vg-kb-hint' }, ' · ' + String((s.segments || []).length) + ' ' + t('kb.result.kind.transcript'))))
              )
            : null
        )
      : h('div', { className: 'vg-kb-empty vg-kb-empty-slim' }, h('div', { className: 'vg-kb-hint' }, t('kb.ask.empty')))
  );
}

function KbApp(props) {
  const layout = props || {};
  const [sect, setSect] = useState('search');
  const [status, setStatus] = useState(null);
  const [statusErr, setStatusErr] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [askQ, setAskQ] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askRes, setAskRes] = useState(null);
  const [askErr, setAskErr] = useState('');
  const [reindexing, setReindexing] = useState(false);
  const [reindexLog, setReindexLog] = useState('');
  const [reindexErr, setReindexErr] = useState('');
  // Embedding settings form (data pane) lives here: pane components stay hook-free so
  // their state is owned by one stable component (KbApp) across tab switches.
  const [embDraft, setEmbDraft] = useState(null);
  const [embSaving, setEmbSaving] = useState(false);
  const [embMsg, setEmbMsg] = useState('');
  const aliveRef = useRef(true);
  const seqRef = useRef(0);
  const askSeqRef = useRef(0);
  const reindexRef = useRef(false);

  async function loadStatus(probe) {
    try {
      const data = await apiGet('kb/status' + (probe === false ? '?probe=0' : ''));
      if (!aliveRef.current) return;
      setStatus(data);
      setStatusErr('');
      setEmbDraft((prev) =>
        prev || {
          embeddingProvider: data.provider || 'ollama',
          embeddingBaseUrl: data.baseUrl || 'http://127.0.0.1:11434',
          embeddingModel: data.model || 'qwen3-embedding:0.6b',
        }
      );
    } catch (e) {
      if (aliveRef.current) setStatusErr(t('kb.loadFail', { message: errorText(e) }));
    }
  }

  useEffect(() => {
    aliveRef.current = true;
    loadStatus();
    return () => {
      aliveRef.current = false;
    };
  }, []);

  async function runSearch(qOverride) {
    const q = String(qOverride !== undefined ? qOverride : query).trim();
    if (!q || busy) return;
    const seq = ++seqRef.current;
    setBusy(true);
    setErr('');
    try {
      const data = await apiGet('kb/search?q=' + encodeURIComponent(q) + '&mode=' + encodeURIComponent(mode) + '&limit=20');
      if (seq !== seqRef.current || !aliveRef.current) return;
      setRes(data);
    } catch (e) {
      if (seq === seqRef.current) setErr(t('kb.search.fail', { message: errorText(e) }));
    } finally {
      if (seq === seqRef.current) setBusy(false);
    }
  }

  async function runAsk() {
    const q = String(askQ || '').trim();
    if (!q || askBusy) return;
    const seq = ++askSeqRef.current;
    setAskBusy(true);
    setAskErr('');
    try {
      const data = await apiPost('ask-all', { question: q });
      if (seq !== askSeqRef.current || !aliveRef.current) return;
      setAskRes(data || null);
    } catch (e) {
      if (seq === askSeqRef.current) setAskErr(t('kb.ask.fail', { message: errorText(e) }));
    } finally {
      if (seq === askSeqRef.current) setAskBusy(false);
    }
  }

  async function runReindex() {
    if (reindexing || reindexRef.current) return;
    reindexRef.current = true;
    setReindexing(true);
    setReindexErr('');
    setReindexLog('');
    try {
      const job = await apiPost('jobs', { action: 'reindex', force: true });
      let done = null;
      for (let i = 0; i < 2000; i++) {
        if (!aliveRef.current) return;
        const cur = await apiGet('job?id=' + encodeURIComponent(job.id));
        setReindexLog((cur.logs || []).slice(-1)[0] || '');
        if (cur.status === 'done') {
          done = cur;
          break;
        }
        if (cur.status === 'cancelled') throw new Error(t('job.cancelled'));
        if (cur.status === 'error' || cur.status === 'interrupted') throw new Error((cur.error && cur.error.message) || t('job.failed'));
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      if (!done) throw new Error(t('job.failed'));
      const r = done.result || {};
      await loadStatus();
      if (aliveRef.current) setReindexLog(t('kb.reindexDone', { chunks: r.chunks || 0, embedded: r.embedded || 0, reused: r.reused || 0, dim: r.dim || 0 }));
    } catch (e) {
      if (aliveRef.current) setReindexErr(t('kb.reindexFail', { message: errorText(e) }));
    } finally {
      reindexRef.current = false;
      if (aliveRef.current) setReindexing(false);
    }
  }

  async function saveEmbedding() {
    if (embSaving) return;
    const d = embDraft || {};
    setEmbSaving(true);
    setEmbMsg('');
    try {
      await apiPost('settings', { embeddingProvider: d.embeddingProvider, embeddingBaseUrl: String(d.embeddingBaseUrl || '').trim(), embeddingModel: String(d.embeddingModel || '').trim() });
      if (aliveRef.current) setEmbMsg(t('kb.data.saved'));
      await loadStatus();
    } catch (e) {
      if (aliveRef.current) setEmbMsg(t('kb.data.saveFail', { message: errorText(e) }));
    } finally {
      if (aliveRef.current) setEmbSaving(false);
    }
  }

  function openHit(hit) {
    kbRequestOpen(hit);
    if (typeof layout.openStudy === 'function') layout.openStudy();
  }
  function openSource(src) {
    const seg = (src && src.segments && src.segments[0]) || {};
    openHit({ id: src.id, start: seg.start || 0, kind: 'transcript', title: src.title });
  }

  const tabs = [['search', 'kb.tab.search'], ['ask', 'kb.tab.ask'], ['data', 'kb.tab.data']];
  return h(
    'div',
    { className: 'vg-kb' },
    h(
      'header',
      { className: 'vg-kb-hero' },
      h(
        'div',
        { className: 'vg-kb-hero-main' },
        h('div', { className: 'vg-kb-eyebrow' }, t('kb.eyebrow')),
        h('h1', { className: 'vg-kb-title' }, t('kb.title')),
        h('p', { className: 'vg-kb-sub' }, t('kb.subtitle')),
        h('div', { className: 'vg-kb-statusrow' }, kbStatusPill(status), status && status.model ? h('span', { className: 'vg-kb-chip' }, status.model + (status.dim ? ' · ' + status.dim + 'd' : '')) : null, status && status.provider === 'ollama' && status.probe && status.probe.ms ? h('span', { className: 'vg-kb-hint' }, t('kb.data.probe', { ms: status.probe.ms })) : null)
      ),
      h(
        'div',
        { className: 'vg-kb-hero-actions' },
        layout.canGoStudy ? h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => layout.openStudy && layout.openStudy() }, '← ' + t('kb.back')) : null,
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => loadStatus() }, t('kb.refresh')),
        h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: runReindex, disabled: reindexing || !status || !status.enabled }, reindexing ? t('kb.reindexing') : '⚡ ' + t('kb.reindex'))
      )
    ),
    statusErr ? h('div', { className: 'vg-banner err', role: 'alert' }, statusErr) : null,
    kbStatCards(status),
    h(
      'div',
      { className: 'vg-kb-tabs', role: 'tablist', 'aria-label': t('kb.tablistAria') },
      tabs.map(([k, lk]) => h('button', { key: k, type: 'button', role: 'tab', id: 'vg-kb-tab-' + k, 'aria-selected': sect === k, 'aria-controls': 'vg-kb-panel', tabIndex: sect === k ? 0 : -1, className: 'vg-kb-tab' + (sect === k ? ' on' : ''), onClick: () => setSect(k) }, t(lk)))
    ),
    h(
      'div',
      { className: 'vg-kb-panel', role: 'tabpanel', id: 'vg-kb-panel', 'aria-labelledby': 'vg-kb-tab-' + sect },
      sect === 'search'
        ? h(kbSearchPane, { query, setQuery, mode, setMode, busy, res, err, runSearch, openHit })
        : sect === 'ask'
          ? h(kbAskPane, { askQ, setAskQ, askBusy, askRes, askErr, runAsk, openHit, openSource })
          : h(kbDataPane, {
              status,
              loadStatus,
              reindexing,
              reindexLog,
              reindexErr,
              runReindex,
              draft: embDraft || { embeddingProvider: 'ollama', embeddingBaseUrl: 'http://127.0.0.1:11434', embeddingModel: 'qwen3-embedding:0.6b' },
              setDraft: setEmbDraft,
              saving: embSaving,
              msg: embMsg,
              saveEmbedding,
            })
    )
  );
}