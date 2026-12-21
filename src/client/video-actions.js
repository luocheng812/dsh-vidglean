    /* ---------------- video, library and job actions ----------------
     * Pure factory: called on every StudyApp render with that render's values,
     * setters and refs. The returned closures behave exactly like the handlers
     * that used to be declared inside StudyApp.
     */
    function createVideoActions(ctx) {
      const {
        url, current, activeJobId, packBusy, favBusy, askBusy, question, tab, libQuery, libCollection, reviewBusy,
        prevTabRef, pollRef, aliveRef,
        refreshLibrary, loadStatus, loadAccount, loadStorage,
        setTab, setError, setLogs, setBusy, setActiveJobId, setCurrent, setLibrary,
        setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setReviewBusy, setPackMsg, setPackBusy, setPartial, setUrl,
        setAskBusy, setQuestion, setKbSearchBusy, setKbSearchHits, setKbSearchQ, setFavBusy, setLibQuery,
        setJobProgress, confirmDialog,
      } = ctx;

      const openSettings = () => {
        if (tab !== 'settings') prevTabRef.current = tab;
        setTab('settings');
        loadStatus();
        loadAccount();
        loadStorage();
      };
      async function runKbSearch() {
        const q = libQuery.trim();
        if (!q) {
          setKbSearchHits(null);
          return;
        }
        setKbSearchBusy(true);
        try {
          setKbSearchHits(await apiGet('search?q=' + encodeURIComponent(q) + '&limit=20' + (libCollection ? '&collection=' + encodeURIComponent(libCollection) : '')));
          setKbSearchQ(q);
        } catch (e) {
          setError(t('error.search', { message: e.message || e }));
        } finally {
          setKbSearchBusy(false);
        }
      }
      function clearKbSearch() {
        setKbSearchHits(null);
        setKbSearchQ('');
        setLibQuery('');
      }
      async function saveTagsFor(id, tags) {
        try {
          const r = await apiPost('video-tags', { id, tags });
          setLibrary((ls) => ls.map((v) => (v.id === id ? { ...v, tags: r.tags } : v)));
          setCurrent((c) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, tags: r.tags } } : c));
          return true;
        } catch (e) {
          setError(t('error.saveTags', { message: e.message || e }));
          return false;
        }
      }
      async function saveCollectionsFor(id, collections) {
        try {
          const r = await apiPost('video-tags', { id, collections });
          setLibrary((ls) => ls.map((v) => (v.id === id ? { ...v, collections: r.collections } : v)));
          setCurrent((c) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, collections: r.collections } } : c));
          return true;
        } catch (e) {
          setError(t('error.saveCollections', { message: e.message || e }));
          return false;
        }
      }
      async function setReviewState(state) {
        if (!current || reviewBusy) return;
        const targetId = current.meta.id;
        setReviewBusy(true);
        try {
          const r = await apiPost('video-review', { id: targetId, state });
          const review = { state: r.state, count: r.count, lastReviewedAt: r.lastReviewedAt };
          setCurrent((c) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, review } } : c));
          setLibrary((ls) => ls.map((v) => (v.id === targetId ? { ...v, state: r.state, reviewCount: r.count, lastReviewedAt: r.lastReviewedAt } : v)));
          setError('');
          setPackMsg(t('overview.reviewSaved', { state: t('overview.reviewState.' + r.state), n: r.count }));
        } catch (e) {
          setError(t('error.review', { message: e.message || e }));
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
          setCurrent((c) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, favorite: r.favorite } } : c));
          await refreshLibrary();
        } catch (e) {
          setError(t('error.favorite', { message: e.message || e }));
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
          setPackMsg(t('error.pack', { message: e.message || e }));
        } finally {
          setPackBusy(false);
        }
      }
      const backFromSettings = () => {
        setTab(prevTabRef.current || 'overview');
      };

      async function openVideo(id) {
        try {
          const data = await apiGet('video?id=' + encodeURIComponent(id));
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
        } catch (e) {
          setError(t('error.readVideo', { message: e.message || e }));
        }
      }

      function pollJob(jobId) {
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
              if (job.status === 'error') {
                reject(new Error((job.error && job.error.message) || t('job.failed')));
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

      async function runJob(action, params, label) {
        setBusy(label || action);
        setError('');
        setLogs([t('job.submitted')]);
        try {
          const job = await apiPost('jobs', { action, ...params });
          setActiveJobId(job.id);
          const done = await pollJob(job.id);
          await refreshLibrary();
          return done;
        } catch (e) {
          if (e.code !== 'CANCELLED') setError(String(e.message || e));
          await refreshLibrary();
          return null;
        } finally {
          setActiveJobId('');
          setBusy('');
          setJobProgress(null);
        }
      }

      async function cancelJob() {
        if (!activeJobId) return;
        try {
          await apiPost('jobs/cancel', { id: activeJobId });
        } catch (e) {
          setError(String(e.message || e));
        }
      }

      async function doLearn(ingestOnly) {
        const link = url.trim();
        if (!link) {
          setError(t('error.emptyUrl'));
          return;
        }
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
          await openVideo(id);
          setTab(ingestOnly ? 'transcript' : done.result.notes ? 'summary' : done.result.summary ? 'summary' : 'overview');
          setUrl('');
        }
      }

      async function doTabAction(action) {
        if (!current) return;
        const id = current.meta.id;
        const label = { summary: t('job.label.summary'), notes: t('job.label.notes'), cards: t('job.label.cards'), quiz: t('job.label.quiz') }[action] || action;
        setTab('progress');
        const done = await runJob(action, { id }, label);
        if (!done) {
          setTab('overview');
          return;
        }
        if (current?.meta?.id === id) {
          await openVideo(id);
          setTab(action);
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
          setCurrent(null);
          await refreshLibrary();
        }
      }

      async function ask() {
        if (!current || !question.trim() || askBusy) return;
        const targetId = current.meta.id;
        const q = question.trim();
        setQuestion('');
        setAskBusy(true);
        setError('');
        try {
          const job = await apiPost('jobs', { action: 'ask', id: targetId, question: q });
          const done = await pollJob(job.id);
          setCurrent((c) =>
            c && c.meta.id === targetId ? { ...c, chat: [...(c.chat || []), { q, a: done.result.text, citations: done.result.citations || [], at: new Date().toISOString() }] } : c
          );
        } catch (e) {
          setError(t('error.ask', { message: e.message || e }));
          setQuestion(q);
        } finally {
          setAskBusy(false);
          setLogs([]);
        }
        setTab('ask');
      }

      return {
        openSettings, backFromSettings, runKbSearch, clearKbSearch, saveTagsFor, saveCollectionsFor, setReviewState, toggleFavorite,
        exportKnowledgePack, openVideo, pollJob, runJob, cancelJob, doLearn, doTabAction,
        doExport, doDelete, ask,
      };
    }
