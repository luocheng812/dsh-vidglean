    /* ---------------- stateful container ----------------
     * StudyApp owns no markup of its own: useStudyState() provides the
     * state bag (state, setters, loaders, actions), this function derives the
     * filter/tab view data and wires explicit props into the extracted views.
     */
    function StudyApp() {
      const state = useStudyState();
      const {
        status, library, current, tab, url, busy, activeJobId, logs, error, flashOpen, quizShow,
        question, askBusy, settings, settingsMsg, settingsTab, account, storage,
        ytCookieText, ytTestMsg, ytTestBusy, storageMsg, libFilter, libStatus, libTag, libCollection, libReview,
        kbSearchHits, kbSearchQ, kbSearchBusy, tagEdit, collectionEdit, reviewBusy, favBusy, packBusy, packMsg,
        partial, libQuery, qr, qrMsg, qrLeft, jobProgress, dialog, importDir, importOverwrite, importMerge, importBusy,
        jobHistory, jobHistoryBusy, jobHistoryMsg, jobHistoryErr, loadJobHistory, clearJobHistory,
        home, seek, homeAll, ytLogin, ytLoginMsg, ytLoginBusy,
        setTab, setUrl, setError, setSettingsTab, editSettings, setSettingsMsg, setStorageMsg,
        setYtCookieText, setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setQuestion,
        setLibFilter, setLibStatus, setLibTag, setLibCollection, setLibReview, setLibQuery, setKbSearchHits, setPartial,
        setImportDir, setImportOverwrite, setImportMerge, setImportBusy, setHomeAll, setSeek, mediaRef,
        ytFileRef, loadStatus, loadAccount, loadStorage, closeDialog,
        openSettings, backFromSettings, runKbSearch, clearKbSearch, saveTagsFor, saveCollectionsFor, setReviewState, toggleFavorite,
        exportKnowledgePack, openVideo, openHome, openFromHome, cancelJob, doLearn, doTabAction, doExport, doExportSrt, doDelete, ask, runJob,
        goKb, kbReturnRef, kbAskSeedRef,
        openBiliQr, closeBiliQr, testYoutube, ownBiliSave, ownYoutubeSave, ownTranscribeSave,
        biliLogout, saveYtCookieText, onPickYtCookieFile, clearYtCookies, cleanStorage, openFolder, copyPath, importKnowledgePack,
        startChromeLogin, cancelChromeLogin, finishChromeLogin,
      } = state;

      const authedYt = Boolean(account?.youtube?.cookies?.configured);

      /** @type {Array<[string, string]>} */
      const tabs = [
        ['overview', t('tabs.overview')],
        ['summary', t('tabs.summary')],
        ['notes', t('tabs.notes')],
        ['mindmap', t('tabs.mindmap')],
        ['cards', t('tabs.cards')],
        ['quiz', t('tabs.quiz')],
        ['transcript', t('tabs.transcript')],
        ['ask', t('tabs.ask')],
      ];
      const meta = current?.meta;
      const studyKeys = tabs.map(([k]) => k);
      if (busy || tab === 'progress') studyKeys.push('progress');
/**
       * @param {string} k
       */
      const studyTabProps = (k) => tabButtonProps('study', k, tab === k, studyKeys, setTab);
      // A knowledge-base hit jumps inside the same StudyApp: load the video, pick the
      // study view that matches the hit kind, then seek the timestamp (no panel switch).
/**
       * @param {VgKbHitRef} hit
       */
      const openKbHit = (hit) => {
        if (!hit || !hit.id) return Promise.resolve(null);
        const kindTab = hit.kind === 'transcript' ? 'transcript' : hit.kind === 'card' ? 'cards' : hit.kind === 'quiz' ? 'quiz' : hit.kind === 'notes' ? 'notes' : hit.kind === 'meta' ? 'overview' : 'summary';
        const sec = Math.max(0, Math.floor(Number(hit.start) || 0));
        return openVideo(/** @type {string} */ (hit.id)).then((data) => {
          if (data) {
            setTab(kindTab);
            if (sec > 0) setSeek({ id: /** @type {string} */ (hit.id), sec });
          }
          return data;
        });
      };

      const q = libQuery.trim().toLowerCase();
      // The "generic" tab is only offered while the library has a generic-site video.
      // After deleting the last one, fall back to All instead of an empty, unlabelled view.
      const hasGeneric = library.some((v) => !['bilibili', 'youtube'].includes(v.platform));
      const activeFilter = libFilter === 'generic' && !hasGeneric ? 'all' : libFilter;
      // The knowledge-base view and the sidebar library share one filter set (P2-12):
      // platform/tag/collection chosen in either place is reflected in the other.
      /** @type {VgKbFilters} */
      const kbFilters = { platform: activeFilter, tag: libTag, collection: libCollection };
/**
       * @param {string} key
       * @param {string} value
       */
      const setKbFilter = (key,value) => {
        if (key === 'platform') setLibFilter(value);
        else if (key === 'tag') setLibTag(value);
        else if (key === 'collection') setLibCollection(value);
      };
/**
       * @param {VgLibraryItem} v
       */
      const statusOf = (v) => {
        if (v.error) return 'failed';
        // Imported knowledge packs have no local transcript/media (transcriptSource
        // is null) but do carry study artifacts. Treat them by their artifacts,
        // otherwise a pack with summary+notes would be filed as "not transcribed".
        if (v.hasSummary || v.hasNotes) return v.hasSummary && v.hasNotes ? 'done' : 'pending';
        if (!v.transcriptSource) return 'untranscribed';
        return 'pending';
      };
      const visibleLibrary = library.filter((v) => {
        if (activeFilter !== 'all' && (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') !== activeFilter) return false;
        if (libStatus !== 'any' && statusOf(v) !== libStatus) return false;
        if (libReview !== 'any' && (REVIEW_STATES.includes(v.state) ? v.state : reviewOf(v.review).state) !== libReview) return false;
        if (libCollection && !(Array.isArray(v.collections) && v.collections.some((c) => c === libCollection || String(c).startsWith(libCollection + '/')))) return false;
        if (libTag && !(Array.isArray(v.tags) && v.tags.includes(libTag))) return false;
        if (!q) return true;
        return (
          String(v.title || '')
            .toLowerCase()
            .includes(q) ||
          String(v.author || '')
            .toLowerCase()
            .includes(q) ||
          String(v.id || '')
            .toLowerCase()
            .includes(q)
        );
      });
      const filtersActive = activeFilter !== 'all' || libStatus !== 'any' || libReview !== 'any' || Boolean(libCollection) || Boolean(libTag) || Boolean(q);
      const clearFilters = () => {
        setLibFilter('all');
        setLibStatus('any');
        setLibReview('any');
        setLibCollection('');
        setLibTag('');
        setLibQuery('');
        setKbSearchHits(null);
      };
      const currentHidden = Boolean(current && !visibleLibrary.some((v) => v.id === current.meta.id));

      const settingsProps = {
        settingsTab,
        status,
        settings,
        settingsMsg,
        setSettings: editSettings,
        setSettingsTab,
        setSettingsMsg,
        account,
        storage,
        storageMsg,
        loadStatus,
        loadAccount,
        loadStorage,
        setStorageMsg,
        qr,
        qrMsg,
        qrLeft,
        ytCookieText,
        setYtCookieText,
        ytTestBusy,
        ytTestMsg,
        ytLogin,
        ytLoginMsg,
        ytLoginBusy,
        startChromeLogin,
        cancelChromeLogin,
        finishChromeLogin,
        authedYt,
        ytFileRef,
        openBiliQr,
        closeBiliQr,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        testYoutube,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        setImportDir,
        setImportOverwrite,
        setImportMerge,
        setImportBusy,
        importKnowledgePack,
      };

      return h(
        'div',
        { className: 'vg-root' },
        h(appHeader, {
          status, tab, url, busy, error, packMsg, packBusy,
          setUrl, setError, setSettingsTab, setTab, openSettings, backFromSettings, doLearn, exportKnowledgePack,
          openKb: goKb,
        }),
        h(
          'div',
          { className: 'vg-body' },
          h(libraryPane, {
            library, visibleLibrary, current, libFilter: activeFilter, libStatus, libTag, libCollection, libReview, libQuery,
            kbSearchHits, kbSearchQ, kbSearchBusy, filtersActive,
            clearFilters, clearKbSearch, runKbSearch, openVideo, openHome,
            setLibFilter, setLibStatus, setLibTag, setLibCollection, setLibReview, setLibQuery,
          }),
          h(
            'div',
            { className: 'vg-main' },
            current && tab !== 'settings' && tab !== 'kb'
              ? h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'vg-tabs', role: 'tablist', 'aria-label': t('tabs.studyAria') },
                    tabs.map(([k, l]) => h('button', { key: k, className: 'vg-tab' + (tab === k ? ' on' : ''), ...studyTabProps(k) }, l)),
                    h(
                      'button',
                      { key: 'progress', className: 'vg-tab' + (tab === 'progress' ? ' on' : ''), ...studyTabProps('progress'), style: { display: busy ? undefined : 'none' } },
                      t('tabs.progress')
                    )
                  ),
                  tab === 'progress' ? null : h(playerBar, { meta, mediaRef, seek })
                )
              : null,
            h(
              'div',
              { className: 'vg-content' + (tab === 'kb' ? ' vg-content-kb' : ''), ...(current && tab !== 'settings' && tab !== 'kb' ? { role: 'tabpanel', id: tabPanelId('study'), 'aria-labelledby': tabId('study', tab) } : {}) },
              tab === 'settings'
                ? h(viewSettings, settingsProps)
                : tab === 'kb'
                  ? h(KbApp, {
                      canGoStudy: true,
                      openStudy: () => setTab(kbReturnRef.current || 'overview'),
                      onOpenHit: openKbHit,
                      library,
                      askSeedRef: kbAskSeedRef,
                      filters: kbFilters,
                      onFilterChange: setKbFilter,
                      runJob,
                      cancelJob,
                      busy,
                      jobProgress,
                      logs,
                      error,
                    })
                  : tab === 'progress'
                  ? h(viewProgress, { busy, error, activeJobId, cancelJob, logs, current, setTab, jobProgress, jobHistory, jobHistoryBusy, jobHistoryMsg, jobHistoryErr, loadJobHistory, clearJobHistory })
                  : h(
                      React.Fragment,
                      null,
                      currentHidden
                        ? h(
                            'div',
                            { className: 'vg-banner', role: 'status' },
                            t('app.filteredOut'),
                            h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters }, t('app.backToAll'))
                          )
                        : null,
                      h(partialBanner, { partial, current, doTabAction, setPartial }),
                      !current
                        ? h(viewHome, { home, library, openVideo, openFromHome, homeAll, setHomeAll, setSeek, openKb: goKb })
                        : tab === 'overview'
                          ? h(viewOverview, { meta, busy, doDelete, doExport, doExportSrt, doTabAction, favBusy, reviewBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite, saveCollectionsFor, setCollectionEdit, collectionEdit, setReviewState })
                          : tab === 'summary'
                            ? h(viewSummary, { current, meta, busy, doTabAction })
                            : tab === 'notes'
                              ? h(viewNotes, { current, meta, busy, doTabAction })
                              : tab === 'mindmap'
                                ? h(viewMindmap, { current, meta, busy, doTabAction })
                                : tab === 'cards'
                                  ? h(viewCards, { current, meta, busy, doTabAction, flashOpen, setFlashOpen })
                                  : tab === 'quiz'
                                    ? h(viewQuiz, { current, meta, busy, doTabAction, quizShow, setQuizShow })
                                    : tab === 'transcript'
                                      ? h(viewTranscript, { current, meta })
                                      : tab === 'ask'
                                        ? h(viewAsk, { current, meta, question, setQuestion, ask, askBusy })
                                        : h(viewOverview, { meta, busy, doDelete, doExport, doExportSrt, doTabAction, favBusy, reviewBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite, saveCollectionsFor, setCollectionEdit, collectionEdit, setReviewState })
                    )
            )
          ),
        ),
        h(ConfirmDialog, { dialog, onClose: closeDialog })
      );
    }