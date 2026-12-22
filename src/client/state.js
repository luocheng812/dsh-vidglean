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
      const qrTimer = useRef(null);
      const qrTick = useRef(null);
      const pollRef = useRef(null);
      const aliveRef = useRef(true);
      const ytFileRef = useRef(null);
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
      currentRef.current = current;
      // Tracks the busy state across renders so a closure captured before another
      // action started still sees that a job is in flight.
      busyRef.current = busy;

      const refreshLibrary = useCallback(async () => {
        try {
          setLibrary(await apiGet('library'));
        } catch (e) {}
      }, []);
      const loadStatus = useCallback(async (opts = {}) => {
        try {
          // Environment probing is cached on the host for 60s; explicit refresh asks for a fresh probe.
          const s = await apiGet('status' + (opts && opts.fresh ? '?fresh=1' : ''));
          setStatus(s);
          setSettings((p) => ({
            ...p,
            hasCookie: s.settings.hasCookie,
            hasYoutubeCookies: s.settings.hasYoutubeCookies,
            youtubeProxy: s.settings.youtubeProxy || '',
            youtubeMaxHeight: s.settings.youtubeMaxHeight || 720,
            asrModel: s.settings.asrModel,
            language: s.settings.language,
            keepMedia: s.settings.keepMedia,
          }));
        } catch (e) {
          setError(String(e.message || e));
        }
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
        return () => {
          aliveRef.current = false;
          if (pollRef.current) clearTimeout(pollRef.current);
          if (qrTimer.current) clearInterval(qrTimer.current);
          if (qrTick.current) clearInterval(qrTick.current);
        };
      }, []);

      const videoActions = createVideoActions({
        url, current, activeJobId, packBusy, favBusy, askBusy, question, tab, libQuery, libCollection, reviewBusy,
        prevTabRef, pollRef, aliveRef,
        currentRef, busyRef, jobRef, askRef, openSeqRef, searchSeqRef,
        refreshLibrary, loadStatus, loadAccount, loadStorage,
        setTab, setError, setLogs, setBusy, setActiveJobId, setCurrent, setLibrary,
        setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setReviewBusy, setPackMsg, setPackBusy, setPartial, setUrl,
        setAskBusy, setQuestion, setKbSearchBusy, setKbSearchHits, setKbSearchQ, setFavBusy, setLibQuery,
        setJobProgress, confirmDialog,
      });
      const settingsActions = createSettingsActions({
        settings, ytCookieText, qrTimer, qrTick,
        loadStatus, loadAccount, loadStorage, refreshLibrary,
        setQr, setQrLeft, setQrMsg, setYtTestBusy, setYtTestMsg, setSettings,
        setSettingsMsg, setYtCookieText, setStorageMsg,
        importDir, importOverwrite, importBusy,
        setImportDir, setImportOverwrite, setImportBusy,
        confirmDialog,
      });

      return {
        // state values
        status, library, current, tab, url, busy, activeJobId, logs, error, flashOpen, quizShow,
        question, askBusy, settings, settingsMsg, settingsTab, account, storage,
        ytCookieText, ytTestMsg, ytTestBusy, storageMsg, libFilter, libStatus, libTag, libCollection, libReview,
        kbSearchHits, kbSearchQ, kbSearchBusy, tagEdit, collectionEdit, reviewBusy, favBusy, packBusy, packMsg,
        partial, libQuery, qr, qrMsg, qrLeft, importDir, importOverwrite, importBusy,
        jobProgress, dialog,
        // setters used by the shell and the extracted views
        setTab, setUrl, setError, setSettingsTab, setSettings, setSettingsMsg, setStorageMsg,
        setYtCookieText, setFlashOpen, setQuizShow, setTagEdit, setCollectionEdit, setQuestion,
        setLibFilter, setLibStatus, setLibTag, setLibCollection, setLibReview, setLibQuery, setKbSearchHits, setPartial,
        setImportDir, setImportOverwrite, setImportBusy,
        // refs
        ytFileRef,
        // in-page confirm dialog controller
        confirmDialog, closeDialog,
        // data loaders
        loadStatus, loadAccount, loadStorage,
        // action closures (video-actions.js / settings-actions.js)
        ...videoActions,
        ...settingsActions,
      };
    }
