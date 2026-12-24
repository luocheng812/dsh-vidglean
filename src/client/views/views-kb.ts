/* ---------------- knowledge base: semantic search, whole-library Q&A and index data ---------------- */
/**
 * @param {string} kind
 */
function kbKindLabel(kind) {
  const key = 'kb.result.kind.' + kind;
  const s = t(key);
  return s === key ? kind : s;
}
/**
 * @param {string} mode
 */
function kbModeLabel(mode) {
  return mode === 'hybrid' ? t('kb.search.mode.auto') : mode === 'semantic' ? t('kb.search.mode.semantic') : t('kb.search.mode.keyword');
}
/** Only the active KB filters, as URL query params (blank values are omitted).
 * @param {VgKbFilters | null | undefined} [f]
 */
function kbFilterQuery(f) {
  const x = /** @type {VgKbFilters} */ (f || {});
  let out = '';
  if (x.platform && x.platform !== 'all') out += '&platform=' + encodeURIComponent(x.platform);
  if (x.tag) out += '&tag=' + encodeURIComponent(x.tag);
  if (x.collection) out += '&collection=' + encodeURIComponent(x.collection);
  return out;
}
/** The same filters as the POST /jobs body for ask-all (host reads platform/tag/collection).
 * @param {VgKbFilters | null | undefined} [f]
 */
function kbFilterParams(f) {
  const x = /** @type {VgKbFilters} */ (f || {});
  const out = {};
  if (x.platform && x.platform !== 'all') out.platform = x.platform;
  if (x.tag) out.tag = x.tag;
  if (x.collection) out.collection = x.collection;
  return out;
}

/**
 * @param {VgKbSearchPaneProps} props
 */
function kbSearchPane(props) {
  const { query, setQuery, mode, setMode, busy, res, err, runSearch, library, filters, setFilter } = props;
  const samples = [t('kb.search.sample1'), t('kb.search.sample2'), t('kb.search.sample3')];
  /** @type {Array<[string, string, string]>} */
  const modes = [['auto', 'kb.search.mode.auto', 'kb.search.hint.auto'], ['semantic', 'kb.search.mode.semantic', 'kb.search.hint.semantic'], ['keyword', 'kb.search.mode.keyword', 'kb.search.hint.keyword']];
  const hits = (res && res.hits) || [];
  const activeMode = res ? res.mode || '' : '';
  const sampleChips = h(
    'div',
    { className: 'vg-kb-samples' },
    h('span', { className: 'vg-kb-samples-label' }, t('kb.search.samples')),
    samples.map((s) => h('button', { key: s, type: 'button', className: 'vg-kb-sample', onClick: () => { setQuery(s); runSearch(s); } }, s))
  );
  return h(
    'div',
    { className: 'vg-kb-pane' },
    h(
      'div',
      { className: 'vg-kb-searchbox' },
      h(
        'div',
        { className: 'vg-kb-searchwrap' },
        h('span', { className: 'vg-kb-search-ico' }, kbIcon('search', 17)),
        h('input', {
          className: 'vg-input vg-kb-input',
          type: 'search',
          value: query,
          placeholder: t('kb.search.placeholder'),
          'aria-label': t('kb.search.aria'),
          onChange: /** @param {VgValueEvent} e */ (e)=> setQuery(e.target.value),
          onKeyDown: /** @param {VgKeyEvent} e */ (e)=> {
            if (e.key === 'Enter' && !isImeComposing(e)) runSearch();
          },
        })
      ),
      h('button', { type: 'button', className: 'vg-btn vg-btn-primary vg-kb-go', onClick: () => runSearch(), disabled: busy || !String(query || '').trim() }, busy ? t('kb.search.busy') : t('kb.search.button'))
    ),
    h(
      'div',
      { className: 'vg-kb-modes' },
      h('div', { className: 'vg-kb-seg', role: 'group', 'aria-label': t('kb.search.modeAria') }, modes.map(([k, labelKey]) => h('button', { key: k, type: 'button', className: 'vg-kb-segbtn' + (mode === k ? ' on' : ''), 'aria-pressed': mode === k, onClick: () => setMode(k) }, t(labelKey)))),
      h('span', { className: 'vg-kb-hint' }, t((modes.find((m) => m[0] === mode) || /** @type {[string, string, string]} */ (modes[0]))[2]))
    ),
    h(kbFilterBar, { library, filters, setFilter, disabled: busy }),
    err ? h('div', { className: 'vg-banner err', role: 'alert' }, err) : null,
    res && res.degraded ? h('div', { className: 'vg-banner', role: 'status' }, t('kb.search.degraded', { reason: res.reason || '' })) : null,
    res
      ? h(
          'div',
          { className: 'vg-kb-results' },
          h('div', { className: 'vg-kb-results-head' }, kbIcon('search', 13), h('span', null, t('kb.search.summary', { q: res.query, n: hits.length, mode: kbModeLabel(activeMode), ms: Number(res.tookMs) || 0 }))),
          hits.length
            ? hits.map(/** @param {VgKbHit} hit @param {number} i */ (hit,i) => kbHitCard(hit, i, props.openHit))
            : h(
                'div',
                { className: 'vg-kb-none' },
                h('div', { className: 'vg-kb-none-title' }, t('kb.search.none')),
                h('div', { className: 'vg-kb-hint' }, t('kb.search.noneHint')),
                sampleChips
              )
        )
      : h(
          'div',
          { className: 'vg-kb-empty' },
          h('span', { className: 'vg-kb-empty-ico' }, kbIcon('spark', 22)),
          h('div', { className: 'vg-kb-empty-title' }, t('kb.search.emptyTitle')),
          h('div', { className: 'vg-kb-hint' }, t('kb.search.emptySub')),
          sampleChips
        )
  );
}

/**
 * @param {VgKbAppProps} props
 */
function KbApp(props) {
  const kbProps = props || {};
  const [sect, setSect] = useState('search');
  const [status, setStatus] = useState(/** @type {VgKbStatus | null} */ (null));
  const [statusErr, setStatusErr] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(/** @type {VgKbSearchResult | null} */ (null));
  const [err, setErr] = useState('');
  const [askQ, setAskQ] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askRes, setAskRes] = useState(/** @type {VgAskAllResult | null} */ (null));
  const [askErr, setAskErr] = useState('');
  const [askProgress, setAskProgress] = useState(/** @type {VgProgress | null} */ (null));
  const [askLogs, setAskLogs] = useState(/** @type {string[]} */ ([]));
  const [askJobId, setAskJobId] = useState('');
  const [askCancelling, setAskCancelling] = useState(false);
  const [filtersLocal, setFiltersLocal] = useState(/** @type {VgKbFilters} */ ({ platform: 'all', tag: '', collection: '' }));
  // Sidebar library filters are the single source of truth when StudyApp passes them
  // (P2-12): a change on either side is reflected on the other. Standalone use keeps local state.
  const filters = kbProps.filters || filtersLocal;
  const [reindexing, setReindexing] = useState(false);
  const [reindexLog, setReindexLog] = useState('');
  const [reindexErr, setReindexErr] = useState('');
  // Embedding settings form (data pane) lives here: pane components stay hook-free so
  // their state is owned by one stable component (KbApp) across tab switches.
  const [embDraft, setEmbDraft] = useState(/** @type {VgEmbeddingDraft | null} */ (null));
  const [embSaving, setEmbSaving] = useState(false);
  const [embMsg, setEmbMsg] = useState('');
  const aliveRef = useRef(true);
  const seqRef = useRef(0);
  const askSeqRef = useRef(0);
  const askRef = useRef(false);
  const reindexRef = useRef(false);

/**
   * @param {boolean} [probe]
   */
  async function loadStatus(probe) {
    try {
      const data = /** @type {VgKbStatus} */ (await apiGet('kb/status' + (probe === false ? '?probe=0' : '')));
      if (!aliveRef.current) return;
      setStatus(data);
      setStatusErr('');
      setEmbDraft((prev)=>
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
    // A mount-time orphan resume (state.js) may have a finished ask-all answer waiting.
    const seed = kbProps.askSeedRef && kbProps.askSeedRef.current;
    if (seed && seed.result && kbProps.askSeedRef) {
      kbProps.askSeedRef.current = null;
      setSect('ask');
      setAskQ(seed.question || '');
      setAskRes(seed.result);
    }
    return () => {
      aliveRef.current = false;
    };
  }, []);

/**
   * @param {string} [qOverride]
   */
  async function runSearch(qOverride) {
    const q = String(qOverride !== undefined ? qOverride : query).trim();
    if (!q || busy) return;
    const seq = ++seqRef.current;
    setBusy(true);
    setErr('');
    try {
      const data = /** @type {VgKbSearchResult} */ (await apiGet('kb/search?q=' + encodeURIComponent(q) + '&mode=' + encodeURIComponent(mode) + '&limit=20' + kbFilterQuery(filters)));
      if (seq !== seqRef.current || !aliveRef.current) return;
      setRes(data);
    } catch (e) {
      if (seq === seqRef.current) setErr(t('kb.search.fail', { message: errorText(e) }));
    } finally {
      if (seq === seqRef.current) setBusy(false);
    }
  }

/**
   * @param {string} [qOverride]
   */
  async function runAsk(qOverride) {
    const q = String(qOverride !== undefined ? qOverride : askQ).trim();
    if (!q || askBusy || askRef.current) return;
    askRef.current = true;
    const seq = ++askSeqRef.current;
    setAskBusy(true);
    setAskErr('');
    setAskRes(null);
    setAskProgress(null);
    setAskLogs([]);
    setAskCancelling(false);
    try {
      const job = /** @type {VgJobInfo} */ (await apiPost('jobs', { action: 'ask-all', question: q, ...kbFilterParams(filters) }));
      if (seq !== askSeqRef.current || !aliveRef.current) return;
      setAskJobId(job.id || '');
      /** @type {VgJobDetail | null} */
      let cur = null;
      for (let i = 0; i < 6000; i++) {
        if (seq !== askSeqRef.current || !aliveRef.current) return;
        cur = /** @type {VgJobDetail} */ (await apiGet('job?id=' + encodeURIComponent(job.id)));
        if (seq !== askSeqRef.current || !aliveRef.current) return;
        setAskLogs(Array.isArray(cur.logs) ? cur.logs.slice(-30) : []);
        setAskProgress(cur.status === 'running' && cur.progress && typeof cur.progress === 'object' ? cur.progress : null);
        if (cur.status === 'done') break;
        if (cur.status === 'cancelled') {
          const err = /** @type {VgError} */ (new Error(t('job.cancelled')));
          err.code = 'CANCELLED';
          throw err;
        }
        if (cur.status === 'error' || cur.status === 'interrupted') {
          const jerr = /** @type {VgError} */ (new Error((cur.error && cur.error.message) || t('job.failed')));
          if (cur.error && cur.error.code) jerr.code = cur.error.code;
          throw jerr;
        }
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      if (!cur || cur.status !== 'done') throw new Error(t('job.timeout'));
      if (seq !== askSeqRef.current || !aliveRef.current) return;
      setAskRes(/** @type {VgAskAllResult | null} */ (cur.result || null));
    } catch (e) {
      if (seq === askSeqRef.current && /** @type {VgErrorLike} */ (e).code !== 'CANCELLED') setAskErr(t('kb.ask.fail', { message: errorText(e) }));
    } finally {
      askRef.current = false;
      if (seq === askSeqRef.current) {
        setAskBusy(false);
        setAskJobId('');
        setAskProgress(null);
        setAskCancelling(false);
      }
    }
  }

  async function cancelAsk() {
    if (!askJobId || askCancelling) return;
    setAskCancelling(true);
    try {
      await apiPost('jobs/cancel', { id: askJobId });
    } catch (e) {
      if (aliveRef.current) setAskErr(t('kb.ask.fail', { message: errorText(e) }));
    }
  }

  async function runReindex() {
    if (reindexing || reindexRef.current) return;
    // Another job already owns the shared runner (and the host write lock, if it is a writer):
    // runJob would silently refuse, so explain it here instead of doing nothing on click.
    if (kbProps.busy) {
      setReindexErr(t('error.code.jobConflict'));
      return;
    }
    // P2-2: reindex runs through the shared job runner so it shows on the progress tab
    // (measured progress + logs), can be cancelled, and obeys the host's global write lock.
    // A conflict/failure sets the shared error banner (rendered in the KB data pane too);
    // a user cancel is not an error and leaves no "completed" message.
    reindexRef.current = true;
    setReindexing(true);
    setReindexErr('');
    setReindexLog('');
    try {
      const runner = kbProps.runJob;
      const done = typeof runner === 'function' ? await runner('reindex', { force: true }, t('kb.reindexing')) : null;
      // null = cancelled, failed, or refused by a running job: runJob already set the shared
      // error banner for a failure (rendered above the view and in the data pane); a user
      // cancel stays silent and never shows a completion message.
      if (!done) return;
      const r = /** @type {VgReindexResult} */ (done.result || {});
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
    const d = /** @type {Partial<VgEmbeddingDraft>} */ (embDraft || {});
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

/**
   * @param {VgKbHitRef} hit
   */
  function openHit(hit) {
    if (typeof kbProps.onOpenHit === 'function') kbProps.onOpenHit(hit);
  }
/**
   * @param {VgCrossSource} src
   */
  function openSource(src) {
    const seg = (src && src.segments && src.segments[0]) || { start: 0 };
    openHit({ id: src.id, start: seg.start || 0, kind: 'transcript', title: src.title });
  }
/**
   * @param {string} key
   * @param {string} value
   */
  function setFilter(key,value) {
    if (typeof kbProps.onFilterChange === 'function') kbProps.onFilterChange(key, value);
    else setFiltersLocal((prev) => ({ ...prev, [key]: value }));
  }

  /** @type {Array<[string, string, string]>} */
  const tabs = [['search', 'kb.tab.search', 'search'], ['ask', 'kb.tab.ask', 'spark'], ['data', 'kb.tab.data', 'bytes']];
  const tabKeys = tabs.map(([k]) => k);
  return h(
    'div',
    { className: 'vg-kb' },
    h(
      'header',
      { className: 'vg-kb-hero' },
      h(
        'div',
        { className: 'vg-kb-hero-main' },
        h(
          'div',
          { className: 'vg-kb-brand' },
          h('span', { className: 'vg-kb-logo', 'aria-hidden': 'true' }, kbIcon('spark', 24)),
          h('div', null, h('div', { className: 'vg-kb-eyebrow' }, t('kb.eyebrow')), h('h1', { className: 'vg-kb-title' }, t('kb.title')))
        ),
        h('p', { className: 'vg-kb-sub' }, t('kb.subtitle')),
        h(
          'div',
          { className: 'vg-kb-statusrow' },
          kbStatusPill(status),
          status && status.model ? h('span', { className: 'vg-kb-chip' }, status.model + (status.dim ? ' · ' + status.dim + 'd' : '')) : null,
          status && status.provider === 'ollama' && status.probe && status.probe.ms ? h('span', { className: 'vg-kb-hint' }, t('kb.data.probe', { ms: status.probe.ms })) : null
        )
      ),
      h(
        'div',
        { className: 'vg-kb-hero-actions' },
        kbProps.canGoStudy ? h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-back', onClick: () => kbProps.openStudy && kbProps.openStudy() }, t('kb.back')) : null,
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-refresh', onClick: () => loadStatus(), title: t('kb.refresh'), 'aria-label': t('kb.refresh') }, kbIcon('refresh', 14)),
        h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: runReindex, disabled: reindexing || !status || !status.enabled }, reindexing ? t('kb.reindexing') : '⚡ ' + t('kb.reindex'))
      )
    ),
    statusErr ? h('div', { className: 'vg-banner err', role: 'alert' }, statusErr) : null,
    kbStatCards(status),
    h(
      'div',
      { className: 'vg-kb-tabs', role: 'tablist', 'aria-label': t('kb.tablistAria') },
      tabs.map(([k, lk, ico]) =>
        h(
          'button',
          { key: k, className: 'vg-kb-tab' + (sect === k ? ' on' : ''), ...tabButtonProps('kb', k, sect === k, tabKeys, setSect) },
          kbIcon(ico, 14),
          h('span', null, t(lk))
        )
      )
    ),
    h(
      'div',
      { className: 'vg-kb-panel', role: 'tabpanel', id: 'vg-kb-panel', 'aria-labelledby': 'vg-kb-tab-' + sect },
      sect === 'search'
        ? h(kbSearchPane, { query, setQuery, mode, setMode, busy, res, err, runSearch, openHit, library: kbProps.library, filters, setFilter })
        : sect === 'ask'
          ? h(kbAskPane, { askQ, setAskQ, askBusy, askRes, askErr, askProgress, askLogs, canCancel: Boolean(askJobId) && !askCancelling, runAsk, cancelAsk, openHit, openSource, library: kbProps.library, filters, setFilter })
          : h(kbDataPane, {
              status,
              loadStatus,
              reindexing,
              reindexLog,
              reindexErr,
              runReindex,
              error: kbProps.error || '',
              progress: kbProps.jobProgress || null,
              logs: kbProps.logs || [],
              cancelReindex: () => kbProps.cancelJob && kbProps.cancelJob(),
              draft: embDraft || { embeddingProvider: 'ollama', embeddingBaseUrl: 'http://127.0.0.1:11434', embeddingModel: 'qwen3-embedding:0.6b' },
              setDraft: setEmbDraft,
              saving: embSaving,
              msg: embMsg,
              saveEmbedding,
            })
    )
  );
}