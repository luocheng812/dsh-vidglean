    /* ---------------- video, library and job actions ----------------
     * Pure factory: called on every StudyApp render with that render's values,
     * setters and refs. The returned closures behave exactly like the handlers
     * that used to be declared inside StudyApp.
     */
    function createVideoActions(ctx = /** @type {any} */ (undefined)) {
      const {
        url, current, activeJobId, packBusy, favBusy, askBusy, question, tab, libQuery, libFilter, libTag, libCollection, reviewBusy,
        prevTabRef, pollRef, aliveRef, currentRef, busyRef, jobRef, askRef, openSeqRef, searchSeqRef, tagSaveRef,
        refreshLibrary, loadHome, loadStatus, loadAccount, loadStorage,
        setTab, setError, setLogs, setBusy, setActiveJobId, setCurrent, setLibrary,
        setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setReviewBusy, setPackMsg, setPackBusy, setPartial, setUrl,
        setAskBusy, setQuestion, setKbSearchBusy, setKbSearchHits, setKbSearchQ, setFavBusy, setLibQuery,
        setJobProgress, confirmDialog, loadJobHistory,
      } = ctx;

      const openSettings = () => {
        if (tab !== 'settings') prevTabRef.current = tab === 'kb' ? 'overview' : tab;
        setTab('settings');
        loadStatus();
        loadAccount();
        loadStorage();
      };
      async function runKbSearch() {
        const q = libQuery.trim();
        if (!q) {
          // Clearing the query also abandons any in-flight search.
          searchSeqRef.current++;
          setKbSearchBusy(false);
          setKbSearchHits(null);
          return;
        }
        // Only the newest search may write results: a slow earlier response must
        // not overwrite a newer query's hits.
        const seq = ++searchSeqRef.current;
        setKbSearchBusy(true);
        try {
          const hits = await apiGet(
            'search?q=' + encodeURIComponent(q) + '&limit=20' + (libFilter && libFilter !== 'all' ? '&platform=' + encodeURIComponent(libFilter) : '') + (libTag ? '&tag=' + encodeURIComponent(libTag) : '') + (libCollection ? '&collection=' + encodeURIComponent(libCollection) : '')
          );
          if (seq !== searchSeqRef.current) return;
          setKbSearchHits(hits);
          setKbSearchQ(q);
        } catch (e) {
          if (seq !== searchSeqRef.current) return;
          setError(t('error.search', { message: errorText(e) }));
        } finally {
          if (seq === searchSeqRef.current) setKbSearchBusy(false);
        }
      }
      function clearKbSearch() {
        // Abandon an in-flight search so its late response cannot repopulate hits.
        searchSeqRef.current++;
        setKbSearchBusy(false);
        setKbSearchHits(null);
        setKbSearchQ('');
        setLibQuery('');
      }
      // tagSaveRef is a synchronous in-flight lock shared by tags and collections:
      // Enter and the button (or a double Enter) in the same tick must not double-POST.
      async function saveTagsFor(id = /** @type {any} */ (undefined), tags = /** @type {any} */ (undefined)) {
        if (tagSaveRef.current) return false;
        tagSaveRef.current = true;
        try {
          const r = await apiPost('video-tags', { id, tags });
          setLibrary((ls = /** @type {any} */ (undefined)) => ls.map((v = /** @type {any} */ (undefined)) => (v.id === id ? { ...v, tags: r.tags } : v)));
          setCurrent((c = /** @type {any} */ (undefined)) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, tags: r.tags } } : c));
          return true;
        } catch (e) {
          setError(t('error.saveTags', { message: errorText(e) }));
          return false;
        } finally {
          tagSaveRef.current = false;
        }
      }
      async function saveCollectionsFor(id = /** @type {any} */ (undefined), collections = /** @type {any} */ (undefined)) {
        if (tagSaveRef.current) return false;
        tagSaveRef.current = true;
        try {
          const r = await apiPost('video-tags', { id, collections });
          setLibrary((ls = /** @type {any} */ (undefined)) => ls.map((v = /** @type {any} */ (undefined)) => (v.id === id ? { ...v, collections: r.collections } : v)));
          setCurrent((c = /** @type {any} */ (undefined)) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, collections: r.collections } } : c));
          return true;
        } catch (e) {
          setError(t('error.saveCollections', { message: errorText(e) }));
          return false;
        } finally {
          tagSaveRef.current = false;
        }
      }
      async function setReviewState(state = /** @type {any} */ (undefined)) {
        if (!current || reviewBusy) return;
        const targetId = current.meta.id;
        setReviewBusy(true);
        try {
          const r = await apiPost('video-review', { id: targetId, state });
          const review = { state: r.state, count: r.count, lastReviewedAt: r.lastReviewedAt };
          setCurrent((c = /** @type {any} */ (undefined)) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, review } } : c));
          setLibrary((ls = /** @type {any} */ (undefined)) => ls.map((v = /** @type {any} */ (undefined)) => (v.id === targetId ? { ...v, state: r.state, reviewCount: r.count, lastReviewedAt: r.lastReviewedAt } : v)));
          setError('');
          setPackMsg(t('overview.reviewSaved', { state: t('overview.reviewState.' + r.state), n: r.count }));
          // Keep the knowledge home numbers (review count / queue) in sync with the new review record.
          if (typeof loadHome === 'function') loadHome();
        } catch (e) {
          setError(t('error.review', { message: errorText(e) }));
        } finally {
          setReviewBusy(false);
        }
      }
      async function toggleFavorite() {
        if (!current || favBusy) return;
        setFavBusy(true);
        const targetId = current.meta.id;
        try {
          const r = await apiPost('video-tags', { id: targetId, favorite: !current.meta.favorite });
          setCurrent((c = /** @type {any} */ (undefined)) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, favorite: r.favorite } } : c));
          await refreshLibrary();
        } catch (e) {
          setError(t('error.favorite', { message: errorText(e) }));
        } finally {
          setFavBusy(false);
        }
      }
      async function exportKnowledgePack() {
        if (packBusy) return;
        setPackBusy(true);
        setPackMsg('');
        try {
          const r = await apiPost('knowledge-pack', {});
          setPackMsg(t('pack.generated', { dir: r.dir, count: r.manifest.count }));
        } catch (e) {
          setPackMsg(t('error.pack', { message: errorText(e) }));
        } finally {
          setPackBusy(false);
        }
      }
      const backFromSettings = () => {
        setTab(prevTabRef.current || 'overview');
      };

      /** Return to the knowledge home (no selected video) and refresh its stats. */
      function openHome() {
        openSeqRef.current++;
        currentRef.current = null;
        setCurrent(null);
        setError('');
        if (tab === 'settings' || tab === 'progress' || tab === 'kb') setTab('overview');
        if (typeof loadHome === 'function') loadHome();
      }

      /** Open a video from the home page and land on the requested study tab. */
      async function openFromHome(id = /** @type {any} */ (undefined), toTab = /** @type {any} */ (undefined)) {
        const data = await openVideo(id);
        if (data && toTab) setTab(toTab);
        return data;
      }

      async function openVideo(id = /** @type {any} */ (undefined)) {
        // Clicking v1 then v2 quickly must never let v1's slower response win.
        const seq = ++openSeqRef.current;
        try {
          const data = await apiGet('video?id=' + encodeURIComponent(id));
          if (seq !== openSeqRef.current) return null;
          currentRef.current = data;
          setCurrent(data);
          setFlashOpen({});
          setQuizShow({});
          setError('');
          setTagEdit((data.meta.tags || []).join(', '));
          setCollectionEdit((data.meta.collections || []).join(', '));
          setPackMsg('');
          if (data.notes) setTab('summary');
          else if (data.summary) setTab('summary');
          else setTab('transcript');
          return data;
        } catch (e) {
          if (seq !== openSeqRef.current) return null;
          setError(t('error.readVideo', { message: errorText(e) }));
          return null;
        }
      }

      function pollJob(jobId = /** @type {any} */ (undefined)) {
        const started = Date.now();
        return new Promise((resolve, reject) => {
          const tick = async () => {
            if (!aliveRef.current) {
              reject(new Error(t('job.panelClosed')));
              return;
            }
            try {
              const job = await apiGet('job?id=' + jobId);
              if (!aliveRef.current) {
                reject(new Error(t('job.panelClosed')));
                return;
              }
              setLogs(job.logs || []);
              // Surface the host-reported progress while the job is running; a
              // terminal status clears it (the finally block also resets it).
              setJobProgress(job.status === 'running' ? job.progress || null : null);
              if (job.status === 'done') {
                resolve(job);
                return;
              }
              if (job.status === 'cancelled') {
                const err = /** @type {any} */ (new Error(t('job.cancelled')));
                err.code = 'CANCELLED';
                reject(err);
                return;
              }
              if (job.status === 'error' || job.status === 'interrupted') {
                // An interrupted job (host restart) is terminal: treat it like an
                // error instead of polling forever. Preserve the host error code so
                // the UI can localize it.
                const jerr = /** @type {any} */ (new Error((job.error && job.error.message) || t('job.failed')));
                if (job.error && job.error.code) jerr.code = job.error.code;
                reject(jerr);
                return;
              }
              if (Date.now() - started > 2 * 3600 * 1000) {
                reject(new Error(t('job.timeout')));
                return;
              }
              pollRef.current = setTimeout(tick, 1200);
            } catch (e) {
              reject(e);
            }
          };
          tick();
        });
      }

      async function runJob(action = /** @type {any} */ (undefined), params = /** @type {any} */ (undefined), label = /** @type {any} */ (undefined)) {
        // Synchronous in-flight lock: state updates are async, so two clicks in
        // the same tick would both pass a `busy` check. The token identifies the
        // job that owns the shared busy/activeJobId UI.
        // busyRef reads the latest busy state even from a render closure captured
        // before another action started a job; jobRef covers the same-tick double
        // click where React state has not re-rendered yet.
        if (busyRef.current || jobRef.current) return null;
        const token = { action };
        jobRef.current = token;
        busyRef.current = label || action;
        setBusy(label || action);
        setError('');
        setLogs([t('job.submitted')]);
        try {
          const job = await apiPost('jobs', { action, ...params });
          // Only the owning job may adopt the id after the request resolves.
          if (jobRef.current !== token) return null;
          setActiveJobId(job.id);
          const done = await pollJob(job.id);
          await refreshLibrary();
          return done;
        } catch (e) {
          if (/** @type {any} */ (e).code !== 'CANCELLED') setError(errorText(e));
          await refreshLibrary();
          return null;
        } finally {
          // A losing/conflicting submit must never wipe the running job's UI.
          if (jobRef.current === token) {
            jobRef.current = null;
            busyRef.current = '';
            setActiveJobId('');
            setBusy('');
            setJobProgress(null);
          }
          // A finished job becomes a history row; refresh without blocking the caller.
          if (typeof loadJobHistory === 'function') loadJobHistory();
        }
      }

      async function cancelJob() {
        if (!activeJobId) return;
        try {
          await apiPost('jobs/cancel', { id: activeJobId });
        } catch (e) {
          setError(errorText(e));
        }
      }

      async function doLearn(ingestOnly = /** @type {any} */ (undefined)) {
        const link = url.trim();
        if (!link) {
          setError(t('error.emptyUrl'));
          return;
        }
        if (busyRef.current || jobRef.current) return;
        setTab('progress');
        const done = await runJob(ingestOnly ? 'ingest' : 'learn', { url: link }, ingestOnly ? t('job.ingestBusy') : t('job.learnBusy'));
        if (done && done.result) {
          const id = done.result.id;
          const fails = [
            ['summaryError', t('fail.summary')],
            ['notesError', t('fail.notes')],
            ['cardsError', t('fail.cards')],
            ['quizError', t('fail.quiz')],
          ].filter(([k]) => done.result[k]);
          if (fails.length) setPartial({ id, fails: fails.map(([k, l]) => ({ key: k, label: l, message: String(done.result[k]).slice(0, 200) })) });
          else setPartial(null);
          const data = await openVideo(id);
          if (data && currentRef.current?.meta?.id === id) {
            setTab(ingestOnly ? 'transcript' : done.result.notes ? 'summary' : done.result.summary ? 'summary' : 'overview');
            setUrl('');
          } else if (!currentRef.current) {
            setTab('overview');
          }
        } else if (!jobRef.current) {
          // A failed/cancelled learn leaves nothing to watch on the progress tab. Fall
          // back to the overview whether or not a video is loaded: with a video already
          // open the progress tab is hidden (busy is cleared), so leaving tab='progress'
          // would strand the user on an invisible tab that is the only aria-selected one.
          setTab('overview');
        }
      }

      async function doTabAction(action = /** @type {any} */ (undefined)) {
        // Read the live video id from the ref, not the render closure: by the
        // time the job settles the user may have switched to another video.
        const cur = currentRef.current;
        if (!cur) return;
        // A job is already running: do not submit a conflicting one and do not
        // disturb the shared progress UI.
        if (busyRef.current || jobRef.current) return;
        const id = cur.meta.id;
        const label = /** @type {any} */ ({ summary: t('job.label.summary'), notes: t('job.label.notes'), cards: t('job.label.cards'), quiz: t('job.label.quiz') })[action] || action;
        setTab('progress');
        const done = await runJob(action, { id }, label);
        if (!done) {
          // Only return to this video's overview when no other job took over and
          // the user has not switched videos in between; a lock rejection must
          // leave the running job's progress view visible.
          if (!jobRef.current && currentRef.current?.meta?.id === id) setTab('overview');
          return;
        }
        if (currentRef.current?.meta?.id === id) {
          const data = await openVideo(id);
          if (data && currentRef.current?.meta?.id === id) setTab(action);
        }
      }

      async function doExport() {
        if (!current) return;
        const done = await runJob('export', { id: current.meta.id }, t('job.label.export'));
        if (done && done.result) {
          setError('');
          setPackMsg(t('pack.exported', { path: done.result.path }));
        }
      }

      async function doDelete() {
        if (!current) return;
        const ok = await confirmDialog({
          title: t('confirm.delete.title'),
          description: t('confirm.delete.body', { title: current.meta.title || current.meta.id }),
          confirmLabel: t('common.delete'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        const done = await runJob('delete', { id: current.meta.id }, t('job.label.delete'));
        if (done) {
          currentRef.current = null;
          setCurrent(null);
          await refreshLibrary();
        }
      }

      async function ask() {
        // askRef is the synchronous twin of askBusy: two Enter presses in the same
        // tick see the same stale askBusy=false, so only the ref can stop the 2nd.
        if (!current || !question.trim() || askBusy || askRef.current) return;
        const targetId = current.meta.id;
        const q = question.trim();
        askRef.current = true;
        setQuestion('');
        setAskBusy(true);
        setError('');
        try {
          const job = await apiPost('jobs', { action: 'ask', id: targetId, question: q });
          const done = await pollJob(job.id);
          setCurrent((c = /** @type {any} */ (undefined)) =>
            c && c.meta.id === targetId ? { ...c, chat: [...(c.chat || []), { q, a: done.result.text, citations: done.result.citations || [], at: new Date().toISOString() }] } : c
          );
        } catch (e) {
          setError(t('error.ask', { message: errorText(e) }));
          setQuestion(q);
        } finally {
          askRef.current = false;
          setAskBusy(false);
          setLogs([]);
        }
        // Do not yank the user to the ask tab if they switched videos meanwhile.
        if (currentRef.current?.meta?.id === targetId) setTab('ask');
      }

      return {
        openSettings, backFromSettings, openHome, openFromHome, runKbSearch, clearKbSearch, saveTagsFor, saveCollectionsFor, setReviewState, toggleFavorite,
        exportKnowledgePack, openVideo, pollJob, runJob, cancelJob, doLearn, doTabAction,
        doExport, doDelete, ask,
      };
    }
