    /* ---------------- header and library sidebar ---------------- */
    // Header status labels are composed from structured account fields, never from
    // the host-supplied (Chinese) title, so the English UI stays English. The host's
    // `loginExpired` condition is "cookie saved but not logged in".
    function biliHeaderStatus(status) {
      const b = status?.account?.bilibili || {};
      if (b.loggedIn) {
        const who = b.uname || (b.uid ? t('account.uid', { id: b.uid }) : '');
        return who ? t('header.biliSignedIn', { name: who }) : t('settings.sub.loggedIn');
      }
      if (status?.settings?.hasCookie) return t('header.biliExpired');
      return t('header.notLoggedIn');
    }
    function youtubeHeaderStatus(status) {
      const y = status?.account?.youtube || {};
      const configured = Boolean(y.cookiesOk || y.cookiesConfigured || status?.settings?.hasYoutubeCookies);
      return configured ? t('header.youtubeConfigured') : t('header.youtubeNotConfigured');
    }
    // listVideos summaries expose state/reviewCount/lastReviewedAt; older records
    // may carry a nested review object instead. Accept both shapes.
    function reviewOfLibraryItem(v) {
      return reviewOf(v && (v.state || v.reviewCount !== undefined) ? v : (v && v.review) || v);
    }
    function appHeader(props) {
      const { status, tab, url, busy, error, packMsg, packBusy, setUrl, setError, setSettingsTab, setTab, openSettings, backFromSettings, doLearn, exportKnowledgePack, openKb } = props;
      return h(
        'div',
        { className: 'vg-head' },
        h(
          'div',
          { className: 'vg-head-top' },
          h(
            'div',
            null,
            h('h1', { className: 'vg-title' }, t('app.title'), h('span', { className: 'vg-ver' }, 'v' + (status?.version || '?'))),
            h('div', { className: 'vg-sub' }, t('app.subtitle'))
          ),
          h(
            'div',
            { className: 'vg-pills' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.bilibili?.loggedIn ? ' ok' : ''),
                title: t('header.biliTitle'),
                onClick: () => {
                  setSettingsTab('bili');
                  openSettings();
                },
              },
              t('header.biliStatus', { status: biliHeaderStatus(status) })
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.youtube?.cookiesOk ? ' ok' : ''),
                title: t('header.youtubeTitle'),
                onClick: () => {
                  setSettingsTab('youtube');
                  openSettings();
                },
              },
              t('header.youtubeStatus', { status: youtubeHeaderStatus(status) })
            )
          )
        ),
        tab === 'settings'
          ? h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('button', { type: 'button', className: 'vg-btn', onClick: backFromSettings, style: { display: 'inline' } }, t('header.backToLibrary')),
              h('span', { className: 'vg-muted' }, t('header.settingsHint'))
            )
          : h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('input', {
                className: 'vg-input',
                'aria-label': t('header.urlAria'),
                placeholder: t('header.urlPlaceholder'),
                value: url,
                onChange: (e) => setUrl(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && !busy && !isImeComposing(e)) doLearn(false);
                },
                disabled: !!busy,
              }),
              h('button', { className: 'vg-btn vg-btn-primary', onClick: () => doLearn(false), disabled: !!busy }, busy ? t('header.processing') : t('header.learn')),
              h('button', { className: 'vg-btn', onClick: () => doLearn(true), disabled: !!busy, title: t('header.ingestOnlyTitle') }, t('header.ingestOnly')),
              h('button', { className: 'vg-btn', onClick: openSettings, 'aria-label': t('header.settingsAria') }, t('header.settings')),
              h('button', { type: 'button', className: 'vg-btn vg-btn-kb', onClick: () => openKb && openKb(), title: t('kb.subtitle') }, '◈ ' + t('kb.open')),
              h(
                'button',
                { type: 'button', className: 'vg-btn', onClick: exportKnowledgePack, disabled: packBusy, title: t('header.exportPackTitle') },
                packBusy ? t('header.packing') : t('header.exportPack')
              )
            ),
        packMsg ? h('div', { className: 'vg-banner', role: 'status' }, packMsg) : null,
        error
          ? h('div', { className: 'vg-banner err', role: 'alert' }, error, ' ', h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setError('') }, t('common.close')))
          : null,
        busy
          ? h(
              'div',
              { className: 'vg-banner' },
              t('header.busyBanner', { busy }),
              ' ',
              h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setTab('progress') }, t('header.view'))
            )
          : null
      );
    }

    function libraryPane(props) {
      const {
        library, visibleLibrary, current, libFilter, libStatus, libTag, libCollection, libReview, libQuery,
        kbSearchHits, kbSearchQ, kbSearchBusy, filtersActive,
        clearFilters, clearKbSearch, runKbSearch, openVideo, openHome,
        setLibFilter, setLibStatus, setLibTag, setLibCollection, setLibReview, setLibQuery,
        askAllQ, askAllResult, askAllBusy, askAllOpen, setAskAllQ, askAll, openAskAll, closeAskAll,
      } = props;
      return h(
        'div',
        { className: 'vg-lib' },
        h(
          'div',
          { className: 'vg-lib-head' },
          h(
            'div',
            { className: 'vg-row', style: { justifyContent: 'space-between' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.7 } }, t('library.title', { n: library.length })),
            current ? h('button', { type: 'button', className: 'vg-link-btn vg-lib-home', onClick: openHome }, t('home.open')) : null
          ),
          h(
            'div',
            { className: 'vg-lib-filter', role: 'tablist', 'aria-label': t('library.platformFilterAria') },
            (() => {
              const hasGeneric = library.some((v) => !['bilibili', 'youtube'].includes(v.platform));
              const tabs = [
                ['all', t('library.filter.all')],
                ['bilibili', t('library.filter.bilibili')],
                ['youtube', t('library.filter.youtube')],
              ];
              if (hasGeneric) tabs.push(['generic', t('library.filter.generic')]);
              const tabKeys = tabs.map(([k]) => k);
              return tabs.map(([k, l]) => {
                const n =
                  k === 'all'
                    ? library.length
                    : library.filter((v) => (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') === k).length;
                return h(
                  'button',
                  tabButtonProps('libfilter', k, libFilter === k, tabKeys, setLibFilter, {
                    key: k,
                    className: 'vg-filter-btn' + (libFilter === k ? ' on' : ''),
                  }),
                  l + ' ' + n
                );
              });
            })()
          ),
          h(
            'select',
            { className: 'vg-input vg-lib-status', 'aria-label': t('library.statusFilterAria'), value: libStatus, onChange: (e) => setLibStatus(e.target.value) },
            [
              ['any', t('library.status.any')],
              ['done', t('library.status.done')],
              ['pending', t('library.status.pending')],
              ['untranscribed', t('library.status.untranscribed')],
              ['failed', t('library.status.failed')],
            ].map(([k, l]) => h('option', { key: k, value: k }, l))
          ),
          h(
            'select',
            { className: 'vg-input vg-lib-status', 'aria-label': t('library.reviewFilterAria'), value: libReview, onChange: (e) => setLibReview(e.target.value) },
            [['any', t('library.review.any')], ...REVIEW_STATES.map((s) => [s, t('overview.reviewState.' + s)])].map(([k, l]) => h('option', { key: k, value: k }, l))
          ),
          h(
            'select',
            { className: 'vg-input vg-lib-status', 'aria-label': t('library.collectionFilterAria'), value: libCollection, onChange: (e) => setLibCollection(e.target.value) },
            [['', t('library.collection.all')], ...[...new Set(library.flatMap((v) => (Array.isArray(v.collections) ? v.collections : [])))].map((c) => [c, c])].map(([k, l]) =>
              h('option', { key: k, value: k }, l)
            )
          ),
          h(
            'div',
            { className: 'vg-row', style: { gap: 4 } },
            h('input', {
              className: 'vg-input vg-lib-search',
              type: 'search',
              placeholder: t('library.searchPlaceholder'),
              value: libQuery,
              onChange: (e) => setLibQuery(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && !isImeComposing(e)) runKbSearch();
              },
              'aria-label': t('library.searchAria'),
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-btn vg-btn-sm',
                onClick: runKbSearch,
                disabled: kbSearchBusy || !libQuery.trim(),
                title: t('library.searchTitle'),
              },
              kbSearchBusy ? '…' : t('library.searchBody')
            )
          ),
          h(
            'div',
            { className: 'vg-lib-count' },
            t('library.showing', { shown: visibleLibrary.length, total: library.length }) + (libTag ? ' · #' + libTag : '') + (libCollection ? ' · ' + t('library.collection.label', { name: libCollection }) : ''),
            filtersActive ? h('button', { type: 'button', className: 'vg-link-btn', onClick: clearFilters }, t('library.clearFilters')) : null
          ),
          kbSearchHits !== null
            ? h(
                'div',
                { className: 'vg-kb-hits' },
                h(
                  'div',
                  { className: 'vg-muted' },
                  t('library.kbSearchSummary', { q: kbSearchQ || libQuery, n: kbSearchHits.length }),
                  h('button', { type: 'button', className: 'vg-link-btn', onClick: clearKbSearch }, t('library.clear'))
                ),
                kbSearchHits.slice(0, 8).map((hit) =>
                  h(
                    'button',
                    {
                      key: hit.id,
                      type: 'button',
                      className: 'vg-kb-hit',
                      onClick: () => {
                        openVideo(hit.id);
                        clearKbSearch();
                      },
                    },
                    h('strong', null, hit.title),
                    h('div', { className: 'vg-muted' }, (hit.snippet || '').slice(0, 110))
                  )
                )
              )
            : null,
          h(
            'div',
            { className: 'vg-askall-trigger' },
            h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-askall-btn', onClick: openAskAll, 'aria-expanded': Boolean(askAllOpen) }, '💬 ' + t('askAll.title'))
          )
        ),
        h(
          'div',
          { className: 'vg-lib-list', id: tabPanelId('libfilter'), role: 'tabpanel', 'aria-labelledby': tabId('libfilter', libFilter) },
          !library.length
            ? h('div', { className: 'vg-lib-empty' }, t('library.emptyTitle'), h('br'), t('library.emptyHint'))
            : visibleLibrary.length
              ? visibleLibrary.map((v) =>
                  h(
                    'div',
                    {
                      key: v.id,
                      className: 'vg-lib-item' + (current?.meta?.id === v.id ? ' on' : ''),
                      // Unlabelled blank-area clicks still open the row; keyboard users
                      // use the real button below, which is the only tabbable control.
                      onClick: () => openVideo(v.id),
                    },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'vg-lib-open',
                        // Stop the bubbling row click from opening the same video twice.
                        onClick: (ev) => {
                          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
                          return openVideo(v.id);
                        },
                      },
                      h('span', { className: 'vg-lib-t' }, v.title),
                      h(
                        'span',
                        { className: 'vg-lib-m' },
                        v.favorite ? h('span', { title: t('library.favoriteTitle') }, '★') : null,
                        v.invalid ? h('span', { className: 'vg-badge vg-badge-invalid', title: v.metaError || t('library.invalidMetaTitle') }, t('library.invalidMeta')) : null,
                        h('span', { className: 'vg-platform ' + platformClass(v.platform) }, platformLabel(v.platform)),
                        h('span', null, v.author || ''),
                        h('span', null, clock(v.duration)),
                        v.hasSummary ? h('span', { className: 'vg-badge' }, t('library.badge.summary')) : null,
                        v.hasNotes ? h('span', { className: 'vg-badge' }, t('library.badge.notes')) : null,
                        h('span', { className: 'vg-badge vg-review-badge vg-review-' + reviewOfLibraryItem(v).state }, t('overview.reviewState.' + reviewOfLibraryItem(v).state))
                      )
                    ),
                    v.collections && v.collections.length
                      ? h(
                          'div',
                          { className: 'vg-lib-tags' },
                          v.collections.slice(0, 5).map((c) =>
                            h(
                              'button',
                              {
                                key: c,
                                type: 'button',
                                className: 'vg-tag vg-collection-chip',
                                onClick: (ev) => {
                                  ev.stopPropagation();
                                  setLibCollection(c === libCollection ? '' : c);
                                  setLibQuery('');
                                },
                              },
                              '📁 ' + c
                            )
                          )
                        )
                      : null,
                    v.tags && v.tags.length
                      ? h(
                          'div',
                          { className: 'vg-lib-tags' },
                          v.tags.slice(0, 5).map((t) =>
                            h(
                              'button',
                              {
                                key: t,
                                type: 'button',
                                className: 'vg-tag',
                                onClick: (ev) => {
                                  ev.stopPropagation();
                                  setLibTag(t === libTag ? '' : t);
                                  setLibQuery('');
                                },
                              },
                              '#' + t
                            )
                          )
                        )
                      : null
                  )
                )
              : h(
                  'div',
                  { className: 'vg-lib-empty' },
                  t('library.noMatches'),
                  h('br'),
                  h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters, style: { marginTop: 8 } }, t('library.clearFilters'))
                )
        ),
        askAllOpen
          ? h(askAllPanel, { askAllQ, askAllResult, askAllBusy, setAskAllQ, askAll, closeAskAll, openVideo })
          : null
      );
    }

    /** Cross-video Q&A panel rendered at the bottom of the library sidebar. */
    function askAllPanel(props) {
      const { askAllQ, askAllResult, askAllBusy, setAskAllQ, askAll, closeAskAll, openVideo } = props;
      const citations = (askAllResult && askAllResult.citations) || [];
      const sources = (askAllResult && askAllResult.sources) || [];
      const jump = (id, t0) => {
        const src = sources.find((s) => s.id === id);
        openVideo(id);
        if (src && src.url) openAt({ url: src.url }, t0);
      };
      return h(
        'div',
        { className: 'vg-askall', role: 'region', 'aria-label': t('askAll.title') },
        h(
          'div',
          { className: 'vg-askall-head' },
          h('strong', null, t('askAll.title')),
          h('button', { type: 'button', className: 'vg-link-btn', onClick: closeAskAll }, t('askAll.back'))
        ),
        h('div', { className: 'vg-muted' }, t('askAll.intro')),
        h(
          'div',
          { className: 'vg-askbar' },
          h('input', {
            className: 'vg-input',
            'aria-label': t('askAll.placeholder'),
            placeholder: t('askAll.placeholder'),
            value: askAllQ,
            onChange: (e) => setAskAllQ(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Enter' && !isImeComposing(e)) askAll();
            },
            disabled: askAllBusy,
          }),
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary vg-btn-sm', onClick: askAll, disabled: askAllBusy || !String(askAllQ || '').trim() }, askAllBusy ? t('askAll.thinking') : t('askAll.submit'))
        ),
        askAllBusy ? h('div', { className: 'vg-muted', role: 'status' }, t('askAll.thinking')) : null,
        askAllResult
          ? h(
              'div',
              { className: 'vg-askall-result', 'aria-live': 'polite' },
              askAllResult.question ? h('div', { className: 'vg-q' }, askAllResult.question) : null,
              h('div', { className: 'vg-a' }, askAllResult.text),
              citations.length
                ? h(
                    'div',
                    { className: 'vg-askall-cites' },
                    h('div', { className: 'vg-muted' }, t('ask.citations', { n: citations.length })),
                    citations.map((c, i) =>
                      h(
                        'div',
                        { key: i, className: 'vg-askall-cite' },
                        h(
                          'button',
                          { type: 'button', className: 'vg-link-btn vg-askall-jump', onClick: () => jump(c.id, c.t), title: t('askAll.jump', { title: c.title || c.id, ts: clock(c.t) }) },
                          '[#' + (c.label || '?') + ' ' + clock(c.t) + '] ' + (c.title || c.id || '')
                        ),
                        h('span', { className: 'vg-muted' }, ' ' + String(c.text || ''))
                      )
                    )
                  )
                : null,
              sources.length
                ? h(
                    'details',
                    { className: 'vg-askall-sources' },
                    h('summary', null, t('askAll.sources', { n: sources.length })),
                    sources.map((s) =>
                      h(
                        'div',
                        { key: s.id, className: 'vg-askall-source' },
                        h(
                          'button',
                          { type: 'button', className: 'vg-link-btn', onClick: () => openVideo(s.id) },
                          '#' + s.label + ' ' + (s.title || s.id)
                        ),
                        h('span', { className: 'vg-muted' }, ' · ' + platformLabel(s.platform) + ' · ' + clock(s.duration))
                      )
                    )
                  )
                : null
            )
          : askAllBusy
            ? null
            : h('div', { className: 'vg-muted' }, t('askAll.examples'))
      );
    }