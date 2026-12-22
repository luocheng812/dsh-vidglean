    /* ---------------- state container ----------------
     * useStudyState owns every piece of React state, all refs, the data
     * loaders and the list data effect. Action closures come from two pure
     * factories (video-actions.js, settings-actions.js) that receive
     * the current render values through one object and return the handlers.
     */
    function useStudyState() {
      const [status, setStatus] = useState(null);
      const [library, setLibrary] = useState([]);
      const [current, setCurrent] = useState(null);
      const [tab, setTab] = useState('overview');
      const [url, setUrl] = useState('');
      const [busy, setBusy] = useState('');
      const [activeJobId, setActiveJobId] = useState('');
      const [logs, setLogs] = useState([]);
      const [error, setError] = useState('');
      const [flashOpen, setFlashOpen] = useState({});
      const [quizShow, setQuizShow] = useState({});
      const [question, setQuestion] = useState('');
      const [askBusy, setAskBusy] = useState(false);
      const [settings, setSettings] = useState({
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
      });
      const [settingsMsg, setSettingsMsg] = useState('');
      const [settingsTab, setSettingsTab] = useState('bili');
      const [account, setAccount] = useState(null);
      const [storage, setStorage] = useState(null);
      const [ytCookieText, setYtCookieText] = useState('');
      const [ytTestMsg, setYtTestMsg] = useState('');
      const [ytTestBusy, setYtTestBusy] = useState(false);
      const [storageMsg, setStorageMsg] = useState('');
      const [importDir, setImportDir] = useState('');
      const [importOverwrite, setImportOverwrite] = useState(false);
      const [importBusy, setImportBusy] = useState(false);
      const [libFilter, setLibFilter] = useState('all');
      const [libStatus, setLibStatus] = useState('any');
      const [libTag, setLibTag] = useState('');
      const [libCollection, setLibCollection] = useState('');
      const [libReview, setLibReview] = useState('any');
      const [kbSearchHits, setKbSearchHits] = useState(null);
      const [kbSearchQ, setKbSearchQ] = useState('');
      const [kbSearchBusy, setKbSearchBusy] = useState(false);
      const [tagEdit, setTagEdit] = useState('');
      const [collectionEdit, setCollectionEdit] = useState('');
      const [reviewBusy, setReviewBusy] = useState(false);
      const [favBusy, setFavBusy] = useState(false);
      const [packBusy, setPackBusy] = useState(false);
      const [packMsg, setPackMsg] = useState('');
      const [partial, setPartial] = useState(null);
      const [libQuery, setLibQuery] = useState('');
      const [qr, setQr] = useState(null);
      const [qrMsg, setQrMsg] = useState('');
      const [qrLeft, setQrLeft] = useState(0);
      const [jobProgress, setJobProgress] = useState(null);
      const [dialog, setDialog] = useState(null);
      const [askAllQ, setAskAllQ] = useState('');
      const [askAllResult, setAskAllResult] = useState(null);
      const [askAllBusy, setAskAllBusy] = useState(false);
      const [askAllOpen, setAskAllOpen] = useState(false);
      const [home, setHome] = useState(null);
      const [seek, setSeek] = useState(null);
      const [homeAll, setHomeAll] = useState(false);
      const [ytLogin, setYtLogin] = useState(null);
      const [ytLoginMsg, setYtLoginMsg] = useState('');
      const [ytLoginBusy, setYtLoginBusy] = useState(false);
      const qrTimer = useRef(null);
      const qrTick = useRef(null);
      const pollRef = useRef(null);
      const aliveRef = useRef(true);
      const ytFileRef = useRef(null);
      const ytLoginTimerRef = useRef(null);
      const mediaRef = useRef(null);
      const dialogResolveRef = useRef(null);
      // Latest-value refs for async callbacks: a closure from an earlier render
      // must not act on a video the user has already moved away from.
      const currentRef = useRef(null);
      // Synchronous in-flight lock + job token for runJob; askRef locks Q&A submits.
      const busyRef = useRef('');
      const jobRef = useRef(null);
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
      activePlayer = current && current.meta ? { id: current.meta.id, seek: (sec) => setSeek({ id: current.meta.id, sec: Math.max(0, Math.floor(Number(sec) || 0)) }) } : null;
      // Tracks the busy state across renders so a closure captured before another
      // action started still sees that a job is in flight.
      busyRef.current = busy;
      settingsRef.current = settings;

      const loadHome = useCallback(async () => {
        try {
          const data = await apiGet('knowledge-home');
          setHome(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
        } catch (e) {
          // Older hosts without /knowledge-home still show the library fallback home.
          setHome((prev) => (prev && typeof prev === 'object' ? prev : {}));
        }
      }, []);
      const refreshLibrary = useCallback(async () => {
        try {
          setLibrary(await apiGet('library'));
        } catch (e) {}
        loadHome();
      }, []);
      const loadStatus = useCallback(async (opts = {}) => {
        try {
          // Environment probing is cached on the host for 60s; explicit refresh asks for a fresh probe.
          const s = await apiGet('status' + (opts && opts.fresh ? '?fresh=1' : ''));
          setStatus(s);
          setSettings((p) => {
            // Credentials flags always follow the host. Each draft field is only
            // adopted when the user has no unsaved edit for it (editing the YouTube
            // proxy and then saving SESSDATA must not reset the proxy).
            const dirty = settingsDirtyRef.current;
            const next = { ...p, hasCookie: s.settings.hasCookie, hasYoutubeCookies: s.settings.hasYoutubeCookies };
            if (!dirty.youtubeProxy) next.youtubeProxy = s.settings.youtubeProxy || '';
            if (!dirty.youtubeMaxHeight) next.youtubeMaxHeight = s.settings.youtubeMaxHeight || 720;
            if (!dirty.genericProxy) next.genericProxy = s.settings.genericProxy || '';
            if (!dirty.genericMaxHeight) next.genericMaxHeight = s.settings.genericMaxHeight || 720;
            if (!dirty.youtubeBrowser) next.youtubeBrowser = s.settings.youtubeBrowser || '';
            if (!dirty.asrModel) next.asrModel = s.settings.asrModel;
            if (!dirty.language) next.language = s.settings.language;
            if (!dirty.keepMedia) next.keepMedia = s.settings.keepMedia;
            return next;
          });
        } catch (e) {
          setError(errorText(e));
        }
      }, []);
      // Settings-view setter: marks the draft dirty when a draft field changes, so a
      // concurrent loadStatus does not clobber unsaved edits. Transient inputs (the
      // SESSDATA text field) are not a draft and must not freeze settings sync.
      const DRAFT_FIELDS = ['youtubeProxy', 'youtubeMaxHeight', 'genericProxy', 'genericMaxHeight', 'youtubeBrowser', 'asrModel', 'language', 'keepMedia'];
      const editSettings = useCallback((updater) => {
        const prev = settingsRef.current || {};
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (next) {
          const dirty = settingsDirtyRef.current;
          for (const k of DRAFT_FIELDS) if (next[k] !== prev[k]) dirty[k] = true;
        }
        setSettings(updater);
      }, []);
      const loadAccount = useCallback(async () => {
        try {
          setAccount(await apiGet('account'));
        } catch (e) {}
      }, []);
      const loadStorage = useCallback(async () => {
        try {
          setStorage(await apiGet('storage'));
        } catch (e) {}
      }, []);
      const prevTabRef = useRef('overview');

      // Promise-based confirm dialog: replaces window.confirm so the prompt is
      // rendered in-page, focus-managed and styleable (see components/confirm-dialog.js).
      function confirmDialog(opts) {
        const o = opts || {};
        return new Promise((resolve) => {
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
        // A search hit clicked in the knowledge-base panel left a hand-off here: open
        // that video and jump to the hit's timestamp once its data has loaded.
        const handoff = kbTakeHandoff();
        if (handoff && handoff.id) {
          videoActions.openVideo(handoff.id).then((data) => {
            if (data && aliveRef.current) {
              setTab(handoff.tab || 'overview');
              if (handoff.sec > 0) setSeek({ id: handoff.id, sec: handoff.sec });
            }
          });
        }
        return () => {
          aliveRef.current = false;
          if (pollRef.current) clearTimeout(pollRef.current);
          if (qrTimer.current) clearInterval(qrTimer.current);
          if (qrTick.current) clearInterval(qrTick.current);
          if (ytLoginTimerRef.current) clearInterval(ytLoginTimerRef.current);
          // Invalidate any in-flight QR request/poll so late responses do not set state.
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

      const videoActions = createVideoActions({
        url, current, activeJobId, packBusy, favBusy, askBusy, question, tab, libQuery, libCollection, reviewBusy,
        prevTabRef, pollRef, aliveRef,
        currentRef, busyRef, jobRef, askRef, openSeqRef, searchSeqRef, tagSaveRef,
        refreshLibrary, loadHome, loadStatus, loadAccount, loadStorage,
        setTab, setError, setLogs, setBusy, setActiveJobId, setCurrent, setLibrary,
        setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setReviewBusy, setPackMsg, setPackBusy, setPartial, setUrl,
        setAskBusy, setQuestion, setKbSearchBusy, setKbSearchHits, setKbSearchQ, setFavBusy, setLibQuery,
        setJobProgress, confirmDialog,
      });
      const settingsActions = createSettingsActions({
        settings, ytCookieText, qrTimer, qrTick, settingsDirtyRef, settingsRef, qrSessionRef, importRef, ytLoginTimerRef,
        loadStatus, loadAccount, loadStorage, refreshLibrary,
        setQr, setQrLeft, setQrMsg, setYtTestBusy, setYtTestMsg, setSettings, setYtLogin, setYtLoginMsg, setYtLoginBusy, ytLogin, ytLoginMsg, ytLoginBusy,
        setSettingsMsg, setYtCookieText, setStorageMsg,
        importDir, importOverwrite, importBusy,
        setImportDir, setImportOverwrite, setImportBusy,
        confirmDialog,
      });

      /* ---------------- cross-video Q&A + mount-time job re-attachment ----------------
       * These compose the job closures above with the shared busy/logs/progress state, so
       * they live here beside that state (video-actions.js is at its fragment line budget).
       */
      const ASK_ALL_BUSY_KEYS = {
        summary: 'job.label.summary', notes: 'job.label.notes', cards: 'job.label.cards', quiz: 'job.label.quiz',
        export: 'job.label.export', delete: 'job.label.delete', ingest: 'job.ingestBusy', learn: 'job.learnBusy',
        ask: 'ask.thinking', 'ask-all': 'askAll.thinking',
      };
      const busyLabelFor = (action) => t(ASK_ALL_BUSY_KEYS[action] || 'progress.defaultPhase');

      /**
       * Mount-time re-attach: GET /jobs returns compact jobs (newest first). If one is still
       * running (page reloaded mid-job) adopt it into the shared busy / activeJobId / logs /
       * progress UI and keep polling through pollJob. A job the host marked interrupted after a
       * restart gets a one-time notice. Failures are silent: older hosts and test stubs may not
       * implement the list endpoint and that must never break the app.
       */
      async function resumeOrphanJobs() {
        try {
          const listed = await apiGet('jobs?list=1');
          if (!aliveRef.current || !Array.isArray(listed)) return;
          if (busyRef.current || jobRef.current) return;
          const running = listed.find((j) => j && j.id && j.status === 'running');
          const interrupted = listed.find((j) => j && j.status === 'interrupted');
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
              const res = done.result;
              setAskAllResult({ question: (done.params && done.params.question) || '', text: res.text || '', citations: res.citations || [], sources: res.sources || [], retrieved: Number(res.retrieved) || 0 });
              setAskAllOpen(true);
            }
            await refreshLibrary();
          } catch (e) {
            if (e.code !== 'CANCELLED') setError(errorText(e));
          } finally {
            if (jobRef.current === token) {
              jobRef.current = null;
              busyRef.current = '';
              setActiveJobId('');
              setBusy('');
              setJobProgress(null);
            }
          }
        } catch (e) {}
      }

      function openAskAll() {
        if (tab === 'settings' || (tab === 'progress' && !busyRef.current)) setTab(prevTabRef.current || 'overview');
        setAskAllOpen(true);
      }
      function closeAskAll() {
        setAskAllOpen(false);
      }

      /** Cross-video Q&A over the whole library: POST /jobs { action: 'ask-all', question }, poll, keep result in state. */
      async function askAll() {
        const q = String(askAllQ || '').trim();
        if (!q || askAllBusy || askRef.current || busyRef.current || jobRef.current) return;
        askRef.current = true;
        setAskAllBusy(true);
        setAskAllOpen(true);
        setAskAllResult(null);
        try {
          const done = await videoActions.runJob('ask-all', { question: q }, t('askAll.thinking'));
          if (done && done.result) {
            const res = done.result;
            setAskAllResult({ question: q, text: res.text || '', citations: res.citations || [], sources: res.sources || [], retrieved: Number(res.retrieved) || 0 });
            setAskAllQ('');
          }
        } finally {
          askRef.current = false;
          setAskAllBusy(false);
        }
      }

      return {
        // state values
        status, library, current, tab, url, busy, activeJobId, logs, error, flashOpen, quizShow,
        question, askBusy, settings, settingsMsg, settingsTab, account, storage,
        ytCookieText, ytTestMsg, ytTestBusy, storageMsg, libFilter, libStatus, libTag, libCollection, libReview,
        kbSearchHits, kbSearchQ, kbSearchBusy, tagEdit, collectionEdit, reviewBusy, favBusy, packBusy, packMsg,
        partial, libQuery, qr, qrMsg, qrLeft, importDir, importOverwrite, importBusy,
        jobProgress, dialog, askAllQ, askAllResult, askAllBusy, askAllOpen, home, seek, homeAll, ytLogin, ytLoginMsg, ytLoginBusy,
        setYtLogin, setYtLoginMsg, setYtLoginBusy,
        // setters used by the shell and the extracted views
        setTab, setUrl, setError, setSettingsTab, setSettings, editSettings, setSettingsMsg, setStorageMsg,
        setYtCookieText, setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setQuestion,
        setLibFilter, setLibStatus, setLibTag, setLibCollection, setLibReview, setLibQuery, setKbSearchHits, setPartial,
        setImportDir, setImportOverwrite, setImportBusy, setAskAllQ, setAskAllResult, setAskAllOpen, setSeek, setHomeAll,
        // refs
        ytFileRef, mediaRef,
        // in-page confirm dialog controller
        confirmDialog, closeDialog,
        // data loaders
        loadStatus, loadAccount, loadStorage, loadHome,
        // action closures (video-actions.js / settings-actions.js)
        ...videoActions,
        ...settingsActions,
        askAll, openAskAll, closeAskAll, resumeOrphanJobs,
      };
    }