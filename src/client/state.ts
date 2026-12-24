    /* ---------------- state container ----------------
     * useStudyState owns every piece of React state, all refs, the data
     * loaders and the list data effect. Action closures come from two pure
     * factories (video-actions.js, settings-actions.js) that receive
     * the current render values through one object and return the handlers.
     */
    function useStudyState() {
      const [status, setStatus] = useState(/** @type {VgStatus | null} */ (null));
      const [library, setLibrary] = useState(/** @type {VgLibraryItem[]} */ ([]));
      const [current, setCurrent] = useState(/** @type {VgVideo | null} */ (null));
      const [tab, setTab] = useState('overview');
      const [url, setUrl] = useState('');
      const [busy, setBusy] = useState('');
      const [activeJobId, setActiveJobId] = useState('');
      const [logs, setLogs] = useState(/** @type {string[]} */ ([]));
      const [error, setError] = useState('');
      const [flashOpen, setFlashOpen] = useState(/** @type {VgFlashOpen} */ ({}));
      const [quizShow, setQuizShow] = useState(/** @type {VgQuizShow} */ ({}));
      const [question, setQuestion] = useState('');
      const [askBusy, setAskBusy] = useState(false);
      const [settings, setSettings] = useState(/** @type {VgSettings} */ ({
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
        cookie: '',
      }));
      const [settingsMsg, setSettingsMsg] = useState('');
      const [settingsTab, setSettingsTab] = useState('bili');
      const [account, setAccount] = useState(/** @type {VgAccount | null} */ (null));
      const [storage, setStorage] = useState(/** @type {VgStorage | null} */ (null));
      const [ytCookieText, setYtCookieText] = useState('');
      const [ytTestMsg, setYtTestMsg] = useState('');
      const [ytTestBusy, setYtTestBusy] = useState(false);
      const [storageMsg, setStorageMsg] = useState('');
      const [importDir, setImportDir] = useState('');
      const [importOverwrite, setImportOverwrite] = useState(false);
      const [importMerge, setImportMerge] = useState(false);
      const [importBusy, setImportBusy] = useState(false);
      const [libFilter, setLibFilter] = useState('all');
      const [libStatus, setLibStatus] = useState('any');
      const [libTag, setLibTag] = useState('');
      const [libCollection, setLibCollection] = useState('');
      const [libReview, setLibReview] = useState('any');
      const [kbSearchHits, setKbSearchHits] = useState(/** @type {VgLibrarySearchHit[] | null} */ (null));
      const [kbSearchQ, setKbSearchQ] = useState('');
      const [kbSearchBusy, setKbSearchBusy] = useState(false);
      const [tagEdit, setTagEdit] = useState('');
      const [collectionEdit, setCollectionEdit] = useState('');
      const [reviewBusy, setReviewBusy] = useState(false);
      const [favBusy, setFavBusy] = useState(false);
      const [packBusy, setPackBusy] = useState(false);
      const [packMsg, setPackMsg] = useState('');
      const [partial, setPartial] = useState(/** @type {VgPartial | null} */ (null));
      const [libQuery, setLibQuery] = useState('');
      const [qr, setQr] = useState(/** @type {VgQrResponse | null} */ (null));
      const [qrMsg, setQrMsg] = useState('');
      const [qrLeft, setQrLeft] = useState(0);
      const [jobProgress, setJobProgress] = useState(/** @type {VgProgress | null} */ (null));
      const [dialog, setDialog] = useState(/** @type {VgDialogState | null} */ (null));
      const [home, setHome] = useState(/** @type {VgHomeData | null} */ (null));
      const [seek, setSeek] = useState(/** @type {VgSeek | null} */ (null));
      const [homeAll, setHomeAll] = useState(false);
      const [ytLogin, setYtLogin] = useState(/** @type {VgYtLoginState | null} */ (null));
      const [ytLoginMsg, setYtLoginMsg] = useState('');
      const [ytLoginBusy, setYtLoginBusy] = useState(false);
      // Task history shown on the progress tab (GET /jobs?list=1, cleared via POST /jobs/clear).
      const [jobHistory, setJobHistory] = useState(/** @type {VgJobInfo[]} */ ([]));
      const [jobHistoryBusy, setJobHistoryBusy] = useState(false);
      const [jobHistoryMsg, setJobHistoryMsg] = useState('');
      const [jobHistoryErr, setJobHistoryErr] = useState('');
      const qrTimer = useRef(/** @type {number | null} */ (null));
      const qrTick = useRef(/** @type {number | null} */ (null));
      const pollRef = useRef(/** @type {number | null} */ (null));
      const aliveRef = useRef(true);
      const ytFileRef = useRef(/** @type {{ click: () => void } | null} */ (null));
      const ytLoginTimerRef = useRef(/** @type {number | null} */ (null));
      // Each Chrome sign-in window gets a session token: a stale poll/finish response must not resurrect state after cancel/reopen.
      const ytLoginSessionRef = useRef(0);
      const mediaRef = useRef(/** @type {HTMLMediaElement | null} */ (null));
      const dialogResolveRef = useRef(/** @type {VgResolveDialog | null} */ (null));
      // Latest-value refs for async callbacks: a closure from an earlier render
      // must not act on a video the user has already moved away from.
      const currentRef = useRef(/** @type {VgVideo | null} */ (null));
      // Synchronous in-flight lock + job token for runJob; askRef locks Q&A submits.
      const busyRef = useRef('');
      const jobRef = useRef(/** @type {VgJobToken | null} */ (null));
      const askRef = useRef(false);
      const openSeqRef = useRef(0);
      const searchSeqRef = useRef(0);
      // One interrupted-job notice per mount (GET /jobs is fetched once on mount).
      const jobNoticeRef = useRef(false);
      // Draft fields the user has edited but not saved yet (field -> true).
      // loadStatus merges host values field by field and must skip these.
      const settingsDirtyRef = useRef(/** @type {Record<string, boolean>} */ ({}));
      const settingsRef = useRef(settings);
      // QR polling session token (0 = no active session) and import in-flight lock.
      const qrSessionRef = useRef(0);
      const importRef = useRef(false);
      // One in-flight tag/collection save at a time (Enter and button share it).
      const tagSaveRef = useRef(false);
      currentRef.current = current;
      // The in-page player registers itself here so timestamp chips can seek it (openAt in format.js).
      activePlayer = current && current.meta ? { id: current.meta.id, seek: /** @param {number | null | undefined} [sec] */ (sec)=> setSeek({ id: current.meta.id, sec: Math.max(0, Math.floor(Number(sec) || 0)) }) } : null;
      // Tracks the busy state across renders so a closure captured before another
      // action started still sees that a job is in flight.
      busyRef.current = busy;
      settingsRef.current = settings;

      const loadHome = useCallback(async () => {
        try {
          const data = await apiGet('knowledge-home');
          setHome(data && typeof data === 'object' && !Array.isArray(data) ? /** @type {VgHomeData} */ (data) : {});
        } catch (e) {
          // Older hosts without /knowledge-home still show the library fallback home.
          setHome(/** @param {VgHomeData | null} [prev] */ (prev)=> (prev && typeof prev === 'object' ? prev : {}));
        }
      }, []);
      const refreshLibrary = useCallback(async () => {
        try {
          setLibrary(/** @type {VgLibraryItem[]} */ (await apiGet('library')));
        } catch (e) {}
        loadHome();
      }, []);
      const loadStatus = useCallback(/** @param {VgLoadStatusOptions} [opts] */ async (opts = {}) => {
        try {
          // Environment probing is cached on the host for 60s; explicit refresh asks for a fresh probe.
          const s = /** @type {VgStatus} */ (await apiGet('status' + (opts && opts.fresh ? '?fresh=1' : '')));
          setStatus(s);
          setSettings((p) => {
            // Credentials flags always follow the host. Each draft field is only
            // adopted when the user has no unsaved edit for it (editing the YouTube
            // proxy and then saving SESSDATA must not reset the proxy).
            const dirty = settingsDirtyRef.current;
            const next = { ...p, hasCookie: s.settings.hasCookie, hasYoutubeCookies: s.settings.hasYoutubeCookies };
            if (!dirty['youtubeProxy']) next.youtubeProxy = s.settings.youtubeProxy || '';
            if (!dirty['youtubeMaxHeight']) next.youtubeMaxHeight = s.settings.youtubeMaxHeight || 720;
            if (!dirty['genericProxy']) next.genericProxy = s.settings.genericProxy || '';
            if (!dirty['genericMaxHeight']) next.genericMaxHeight = s.settings.genericMaxHeight || 720;
            if (!dirty['perSite'] && s.settings.perSite !== undefined) next.perSite = s.settings.perSite || {};
            if (!dirty['youtubeBrowser']) next.youtubeBrowser = s.settings.youtubeBrowser || '';
            if (!dirty['asrModel']) next.asrModel = s.settings.asrModel;
            if (!dirty['language']) next.language = s.settings.language;
            if (!dirty['keepMedia']) next.keepMedia = s.settings.keepMedia;
            return next;
          });
        } catch (e) {
          setError(errorText(e));
        }
      }, []);
      // Settings-view setter: marks the draft dirty when a draft field changes, so a
      // concurrent loadStatus does not clobber unsaved edits. Transient inputs (the
      // SESSDATA text field) are not a draft and must not freeze settings sync.
      /** @type {string[]} */
      const DRAFT_FIELDS = ['youtubeProxy', 'youtubeMaxHeight', 'genericProxy', 'genericMaxHeight', 'perSite', 'youtubeBrowser', 'asrModel', 'language', 'keepMedia'];
      const editSettings = useCallback(/** @param {VgSettingsUpdater} updater */ (updater) => {
        const prev = settingsRef.current || {};
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (next) {
          const dirty = settingsDirtyRef.current;
          const before = /** @type {Record<string, unknown>} */ (prev);
          const after = /** @type {Record<string, unknown>} */ (next);
          for (const k of DRAFT_FIELDS) if (after[k] !== before[k]) dirty[k] = true;
        }
        setSettings(updater);
      }, []);
      const loadAccount = useCallback(async () => {
        try {
          setAccount(/** @type {VgAccount} */ (await apiGet('account')));
        } catch (e) {}
      }, []);
      const loadStorage = useCallback(async () => {
        try {
          setStorage(/** @type {VgStorage} */ (await apiGet('storage')));
        } catch (e) {}
      }, []);
      const prevTabRef = useRef('overview');
      // Where the in-app knowledge-base view returns to ("← Back to video learning").
      const kbReturnRef = useRef('overview');
      // Finished cross-video answer handed to KbApp after a mount-time job resume.
      const kbAskSeedRef = useRef(/** @type {VgAskSeed | null} */ (null));

      // Promise-based confirm dialog: replaces window.confirm so the prompt is
      // rendered in-page, focus-managed and styleable (see components/confirm-dialog.js).
/**
       * @param {VgConfirmOptions} [opts]
       * @returns {Promise<boolean>}
       */
      function confirmDialog(opts) {
        const o = opts || {};
        return new Promise(/** @param {VgResolveDialog} resolve */ (resolve) => {
          const previous = dialogResolveRef.current;
          if (previous) {
            dialogResolveRef.current = null;
            try {
              previous(false);
            } catch (e) {}
          }
          dialogResolveRef.current = resolve;
          setDialog({
            title: o.title || t('dialog.defaultTitle'),
            description: o.description || '',
            confirmLabel: o.confirmLabel || t('dialog.defaultConfirm'),
            cancelLabel: o.cancelLabel || t('dialog.defaultCancel'),
            tone: o.tone || 'default',
            resolve,
          });
        });
      }
/**
       * @param {boolean} [ok]
       */
      function closeDialog(ok) {
        if (!dialog) return;
        if (dialogResolveRef.current === dialog.resolve) dialogResolveRef.current = null;
        setDialog(null);
        if (typeof dialog.resolve === 'function') dialog.resolve(Boolean(ok));
      }

      useEffect(() => {
        loadStatus();
        refreshLibrary();
        // Re-attach to a job the host is still running (e.g. after a panel reload).
        resumeOrphanJobs();
        return () => {
          aliveRef.current = false;
          if (pollRef.current) clearTimeout(pollRef.current);
          if (qrTimer.current) clearInterval(qrTimer.current);
          if (qrTick.current) clearInterval(qrTick.current);
          if (ytLoginTimerRef.current) clearInterval(ytLoginTimerRef.current);
          // Invalidate in-flight QR requests/polls so late responses do not set state.
          qrSessionRef.current++;
        };
      }, []);

      // Seek the mounted <video>/<audio> when a timestamp chip is clicked while it is playing.
      useEffect(() => {
        const el = mediaRef.current;
        if (!el || !seek || typeof el.currentTime !== 'number') return;
        try {
          el.currentTime = Math.max(0, Number(seek.sec) || 0);
          if (typeof el.play === 'function') {
            const p = el.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch (e) {}
      }, [seek]);

      // Refresh the task history whenever the progress tab is opened (and only then).
      useEffect(() => {
        if (tab === 'progress') loadJobHistory();
      }, [tab]);

      const videoActions = createVideoActions({
        url, current, activeJobId, packBusy, favBusy, askBusy, question, tab, libQuery, libFilter, libTag, libCollection, reviewBusy,
        loadJobHistory,
        prevTabRef, pollRef, aliveRef,
        currentRef, busyRef, jobRef, askRef, openSeqRef, searchSeqRef, tagSaveRef,
        refreshLibrary, loadHome, loadStatus, loadAccount, loadStorage,
        setTab, setError, setLogs, setBusy, setActiveJobId, setCurrent, setLibrary,
        setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setReviewBusy, setPackMsg, setPackBusy, setPartial, setUrl,
        setAskBusy, setQuestion, setKbSearchBusy, setKbSearchHits, setKbSearchQ, setFavBusy, setLibQuery,
        setJobProgress, confirmDialog,
      });
      const settingsActions = createSettingsActions({
        settings, ytCookieText, qrTimer, qrTick, settingsDirtyRef, settingsRef, qrSessionRef, importRef, ytLoginTimerRef, ytLoginSessionRef,
        loadStatus, loadAccount, loadStorage, refreshLibrary,
        setQr, setQrLeft, setQrMsg, setYtTestBusy, setYtTestMsg, setSettings, setYtLogin, setYtLoginMsg, setYtLoginBusy, ytLogin, ytLoginMsg, ytLoginBusy,
        setSettingsMsg, setYtCookieText, setStorageMsg,
        importDir, importOverwrite, importMerge, importBusy,
        setImportDir, setImportOverwrite, setImportMerge, setImportBusy,
        confirmDialog,
      });

      /* ---------------- cross-video Q&A + mount-time job re-attachment ----------------
       * These compose the job closures above with the shared busy/logs/progress state, so
       * they live here beside that state (video-actions.js is at its fragment line budget).
       */
      /** @type {Record<string, string>} */
      const ASK_ALL_BUSY_KEYS = {
        summary: 'job.label.summary', notes: 'job.label.notes', cards: 'job.label.cards', quiz: 'job.label.quiz',
        export: 'job.label.export', delete: 'job.label.delete', ingest: 'job.ingestBusy', learn: 'job.learnBusy',
        ask: 'ask.thinking', 'ask-all': 'kb.ask.busy', reindex: 'progress.phase.reindex',
      };
/**
       * @param {string | undefined} [action]
       */
      const busyLabelFor = (action) => t(ASK_ALL_BUSY_KEYS[action || ''] || 'progress.defaultPhase');

      /**
       * Mount-time re-attach: GET /jobs returns compact jobs (newest first). If one is still
       * running (page reloaded mid-job) adopt it into the shared busy / activeJobId / logs /
       * progress UI and keep polling through pollJob. A job the host marked interrupted after a
       * restart gets a one-time notice. Failures are silent: older hosts and test stubs may not
       * implement the list endpoint and that must never break the app.
       */
      /** Refresh the progress-tab task history. A non-array stub response is ignored (never wipes the list). */
      async function loadJobHistory() {
        if (!aliveRef.current) return;
        setJobHistoryBusy(true);
        setJobHistoryErr('');
        try {
          const listed = await apiGet('jobs?list=1');
          if (aliveRef.current && Array.isArray(listed)) setJobHistory(/** @type {VgJobInfo[]} */ (listed));
        } catch (e) {
          if (aliveRef.current) setJobHistoryErr(errorText(e));
        } finally {
          if (aliveRef.current) setJobHistoryBusy(false);
        }
      }

      /** Clear settled job records after an in-page confirmation; running jobs stay untouched. */
      async function clearJobHistory() {
        const settled = (Array.isArray(jobHistory) ? jobHistory : []).filter((j) => j && j.status !== 'running');
        if (!settled.length || jobHistoryBusy) return;
        const ok = await confirmDialog({
          title: t('jobs.clearConfirmTitle'),
          description: t('jobs.clearConfirmDesc', { n: settled.length }),
          confirmLabel: t('jobs.clearConfirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        setJobHistoryBusy(true);
        setJobHistoryMsg('');
        setJobHistoryErr('');
        try {
          const r = /** @type {VgClearJobsResult | null | undefined} */ (await apiPost('jobs/clear', {}));
          if (aliveRef.current) setJobHistoryMsg(t('jobs.cleared', { n: (r && r.removed) || 0 }));
          await loadJobHistory();
        } catch (e) {
          if (aliveRef.current) setJobHistoryErr(errorText(e));
        } finally {
          if (aliveRef.current) setJobHistoryBusy(false);
        }
      }

      async function resumeOrphanJobs() {
        try {
          const listed = await apiGet('jobs?list=1');
          if (!aliveRef.current || !Array.isArray(listed)) return;
          const jobs = /** @type {VgJobInfo[]} */ (listed);
          setJobHistory(jobs);
          if (busyRef.current || jobRef.current) return;
          // synthetic rows are tool-side active ops (not persisted jobs), never poll them here
          const running = jobs.find((j) => j && j.id && j.status === 'running' && !j.synthetic);
          const interrupted = jobs.find((j) => j && j.status === 'interrupted');
          if (interrupted && !running && !jobNoticeRef.current) {
            jobNoticeRef.current = true;
            setError(t('jobs.interrupted'));
          }
          if (!running) return;
          const token = { action: running.action || 'job', resumed: true };
          jobRef.current = token;
          busyRef.current = busyLabelFor(running.action);
          setBusy(busyRef.current);
          setActiveJobId(running.id);
          setLogs(Array.isArray(running.logs) ? running.logs : []);
          setJobProgress(running.progress && typeof running.progress === 'object' ? running.progress : null);
          try {
            const done = await videoActions.pollJob(running.id);
            if (done && running.action === 'ask-all' && done.result) {
              // The knowledge-base Q&A view owns the answer: hand the finished result over,
              // switch to the KB and let KbApp pick the seed up when it mounts.
              kbAskSeedRef.current = { question: (done.params && done.params.question) || '', result: /** @type {VgAskAllResult} */ (done.result) };
              if (aliveRef.current) setTab('kb');
            }
            await refreshLibrary();
          } catch (e) {
            if (/** @type {VgErrorLike} */ (e).code !== 'CANCELLED') setError(errorText(e));
          } finally {
            if (jobRef.current === token) {
              jobRef.current = null;
              busyRef.current = '';
              setActiveJobId('');
              setBusy('');
              setJobProgress(null);
            }
            loadJobHistory();
          }
        } catch (e) {}
      }

      /** Enter the in-app knowledge-base view, remembering which study view to return to. */
      function goKb() {
        if (tab !== 'kb' && tab !== 'settings' && tab !== 'progress' && !busyRef.current) kbReturnRef.current = tab;
        setTab('kb');
      }

      return {
        // state values
        status, library, current, tab, url, busy, activeJobId, logs, error, flashOpen, quizShow,
        question, askBusy, settings, settingsMsg, settingsTab, account, storage,
        ytCookieText, ytTestMsg, ytTestBusy, storageMsg, libFilter, libStatus, libTag, libCollection, libReview,
        kbSearchHits, kbSearchQ, kbSearchBusy, tagEdit, collectionEdit, reviewBusy, favBusy, packBusy, packMsg,
        partial, libQuery, qr, qrMsg, qrLeft, importDir, importOverwrite, importMerge, importBusy,
        jobProgress, dialog, home, seek, homeAll, ytLogin, ytLoginMsg, ytLoginBusy,
        jobHistory, jobHistoryBusy, jobHistoryMsg, jobHistoryErr,
        setYtLogin, setYtLoginMsg, setYtLoginBusy,
        // setters used by the shell and the extracted views
        setTab, setUrl, setError, setSettingsTab, setSettings, editSettings, setSettingsMsg, setStorageMsg,
        setYtCookieText, setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setQuestion,
        setLibFilter, setLibStatus, setLibTag, setLibCollection, setLibReview, setLibQuery, setKbSearchHits, setPartial,
        setImportDir, setImportOverwrite, setImportMerge, setImportBusy, setSeek, setHomeAll,
        // refs
        ytFileRef, mediaRef, kbReturnRef, kbAskSeedRef,
        // in-page confirm dialog controller
        confirmDialog, closeDialog,
        // data loaders
        loadStatus, loadAccount, loadStorage, loadHome,
        // action closures (video-actions.js / settings-actions.js)
        ...videoActions,
        ...settingsActions,
        goKb, resumeOrphanJobs, loadJobHistory, clearJobHistory,
      };
    }