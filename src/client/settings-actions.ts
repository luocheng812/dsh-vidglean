    /* ---------------- settings, QR login and storage actions ---------------- */
/**
     * @param {VgSettingsActionsContext} ctx
     */
    function createSettingsActions(ctx) {
      const {
        settings, ytCookieText, qrTimer, qrTick, settingsDirtyRef, settingsRef, qrSessionRef, importRef, ytLoginTimerRef, ytLoginSessionRef,
        loadStatus, loadAccount, loadStorage, refreshLibrary,
        setQr, setQrLeft, setQrMsg, setYtTestBusy, setYtTestMsg, setSettings, setYtLogin, setYtLoginMsg, setYtLoginBusy, ytLoginBusy,
        setSettingsMsg, setYtCookieText, setStorageMsg,
        importDir, importOverwrite, importMerge, importBusy,
        setImportBusy,
        confirmDialog,
      } = ctx;

      // Each openBiliQr gets a session token. A stale response (QR generation or a
      // poll) from a closed/regenerated session must never write QR state or
      // (re)start timers for the newer session.
      async function openBiliQr() {
        const session = ++qrSessionRef.current;
        setQrMsg(t('qr.generating'));
        setQr(null);
        setQrLeft(0);
        if (qrTimer.current) {
          clearInterval(qrTimer.current);
          qrTimer.current = null;
        }
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        try {
          const r = /** @type {VgQrResponse | null | undefined} */ (await apiPost('bili-qr', {}));
          if (session !== qrSessionRef.current) return;
          if (!r || !r.key) {
            setQrMsg(t('error.qrGenerate', { message: (r && r.error) || t('qr.noCode') }));
            return;
          }
          setQr(r);
          setQrLeft(180);
          setQrMsg(t('qr.scanHint'));
          qrTick.current = setInterval(() => {
            if (session !== qrSessionRef.current) return;
            setQrLeft(/** @param {number} n */ (n)=> (n > 0 ? n - 1 : 0));
          }, 1000);
          if (qrTimer.current) clearInterval(qrTimer.current);
          qrTimer.current = setInterval(async () => {
            if (session !== qrSessionRef.current) return;
            try {
              const p = /** @type {VgQrPollResult | null | undefined} */ (await apiPost('bili-qr-poll', { key: r.key }));
              if (session !== qrSessionRef.current) return;
              if (!p || p.ok === false) {
                setQrMsg(t('error.qrPoll', { message: (p && p.error) || t('error.unknown') }));
                return;
              }
              if (p.state === 'waiting') {
                /* keep */
              } else if (p.state === 'scanned') {
                setQrMsg(t('qr.scanned'));
              } else if (p.state === 'expired') {
                setQrMsg(t('qr.expired'));
                // Terminal: invalidate in-flight duplicate polls for this session.
                qrSessionRef.current++;
                clearInterval(/** @type {number} */ (qrTimer.current));
                qrTimer.current = null;
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                setQrLeft(0);
              } else if (p.state === 'ok') {
                qrSessionRef.current++;
                clearInterval(/** @type {number} */ (qrTimer.current));
                qrTimer.current = null;
                setQrMsg(p.userId ? t('qr.loginSuccessUid', { uid: p.userId }) : t('qr.loginSuccess'));
                setQr(null);
                setQrLeft(0);
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                loadStatus();
                loadAccount();
              } else {
                setQrMsg(t('qr.status', { state: p.message || p.state }));
              }
            } catch (e) {
              if (session !== qrSessionRef.current) return;
              setQrMsg(t('error.qrPollError', { message: errorText(e) }));
            }
          }, 2000);
        } catch (e) {
          if (session !== qrSessionRef.current) return;
          setQrMsg(t('error.qrGenerate', { message: errorText(e) }));
        }
      }
      function closeBiliQr() {
        // Invalidate the session first so late responses while a request is in flight are ignored.
        qrSessionRef.current++;
        if (qrTimer.current) {
          clearInterval(qrTimer.current);
          qrTimer.current = null;
        }
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        setQr(null);
        setQrMsg('');
        setQrLeft(0);
      }

      async function testYoutube() {
        setYtTestMsg(t('yt.connTesting'));
        setYtTestBusy(true);
        try {
          const browser = settings.youtubeBrowser || '';
          const r = /** @type {VgYtTestResult} */ (await apiPost('yt-test', { proxy: settings.youtubeProxy || '', browser }));
          if (r.ok) {
            const title = (r.title || '').slice(0, 60);
            setYtTestMsg(r.browser ? t('yt.testOkBrowser', { browser: r.browser, ms: r.ms, title }) : t('yt.testOk', { ms: r.ms, title }));
          } else {
            const errorKey = r.code ? /** @type {Record<string, string | undefined>} */ (HOST_ERROR_KEYS)[r.code] : '';
            const local = errorKey ? t(errorKey) : '';
            setYtTestMsg(t('yt.testFail', { message: local || r.message || t('error.unknownError') }));
          }
        } catch (e) {
          setYtTestMsg(t('error.ytTest', { message: errorText(e) }));
        } finally {
          setYtTestBusy(false);
        }
      }

      async function ownBiliSave() {
        setSettingsMsg('');
        setQrMsg('');
        try {
          if (settings.cookie) {
            const r = /** @type {VgBiliSaveResult} */ (await apiPost('bili-sessdata', { cookie: settings.cookie }));
            setSettings((p)=> ({ ...p, cookie: '' }));
            setSettingsMsg(r.verified ? (r.uname ? t('bili.sessdataValidName', { name: r.uname }) : t('bili.sessdataValid')) : t('bili.sessdataSaved'));
          } else {
            setSettingsMsg(t('bili.noSessdata'));
          }
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg(t('error.save', { message: errorText(e) }));
        }
      }
      // A successfully saved field is no longer a draft unless the user kept editing
      // it while the request was in flight (compare with the saved snapshot).
/**
       * @param {Record<string, string | number | boolean>} saved
       */
      function clearDirtyIfSaved(saved) {
        const cur = settingsRef.current || {};
        const dirty = settingsDirtyRef.current;
        const current = /** @type {Record<string, string | number | boolean | undefined>} */ (cur);
        for (const k of Object.keys(saved)) if (current[k] === saved[k]) delete dirty[k];
      }
      async function ownYoutubeSave() {
        setSettingsMsg('');
        const saved = { youtubeProxy: settings.youtubeProxy, youtubeMaxHeight: settings.youtubeMaxHeight, youtubeBrowser: settings.youtubeBrowser || '', genericProxy: settings.genericProxy || '', genericMaxHeight: settings.genericMaxHeight || 720 };
        try {
          await apiPost('settings', saved);
          clearDirtyIfSaved(saved);
          setSettingsMsg(t('settings.youtubeSaved'));
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg(t('error.save', { message: errorText(e) }));
        }
      }
      async function ownTranscribeSave() {
        setSettingsMsg('');
        const saved = { asrModel: settings.asrModel, language: settings.language, keepMedia: settings.keepMedia };
        try {
          await apiPost('settings', saved);
          clearDirtyIfSaved(saved);
          setSettingsMsg(t('settings.transcribeSaved'));
          loadStatus();
        } catch (e) {
          setSettingsMsg(t('error.save', { message: errorText(e) }));
        }
      }
      async function biliLogout() {
        const ok = await confirmDialog({
          title: t('confirm.logout.title'),
          description: t('confirm.logout.body'),
          confirmLabel: t('confirm.logout.confirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        try {
          await apiPost('bili-logout', {});
          setQr(null);
          setQrMsg(t('qr.loggedOut'));
          setSettings((p)=> ({ ...p, cookie: '', hasCookie: false }));
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg(t('error.logout', { message: errorText(e) }));
        }
      }
/**
       * @param {string} content
       * @param {VgCookieSource} [sourceLabel]
       */
      async function importYtCookies(content,sourceLabel) {
        if (!content || content.length < 20) {
          setSettingsMsg(t('cookies.tooShort'));
          return;
        }
        try {
          await apiPost('youtube-cookies', { content });
          setSettingsMsg(sourceLabel && sourceLabel.kind === 'file' ? t('cookies.importedFile', { name: sourceLabel.name, size: fmtBytes(content.length) }) : t('cookies.importedSaved', { size: fmtBytes(content.length) }));
          setYtCookieText('');
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg(t('error.import', { message: errorText(e) }));
        }
      }
      async function saveYtCookieText() {
        await importYtCookies(ytCookieText, { kind: 'saved' });
      }
/**
       * @param {VgFileEvent} e
       */
      async function onPickYtCookieFile(e) {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          await importYtCookies(text, { kind: 'file', name: f.name });
        } catch (err) {
          setSettingsMsg(t('error.readFile', { message: /** @type {VgErrorLike} */ (err).message || err }));
        }
        try {
          e.target.value = '';
        } catch (err) {}
      }
      async function clearYtCookies() {
        const ok = await confirmDialog({
          title: t('confirm.clearYt.title'),
          description: t('confirm.clearYt.body'),
          confirmLabel: t('confirm.clearYt.confirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const r = /** @type {VgYtCookieResult} */ (await apiPost('youtube-cookies', { clear: true }));
          setSettingsMsg(r.deleted ? t('cookies.cleared') : t('cookies.notFound'));
          setSettings((p)=> ({ ...p, hasYoutubeCookies: false }));
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg(t('error.clear', { message: errorText(e) }));
        }
      }
      async function cleanStorage() {
        const ok = await confirmDialog({
          title: t('confirm.cleanStorage.title'),
          description: t('confirm.cleanStorage.body'),
          confirmLabel: t('confirm.cleanStorage.confirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const r = /** @type {VgStorageCleanResult} */ (await apiPost('storage/clean', {}));
          setStorageMsg(t('storage.cleaned', { count: r.removed, size: fmtBytes(r.freed) }));
          loadStorage();
        } catch (e) {
          setStorageMsg(t('error.clean', { message: errorText(e) }));
        }
      }
      async function importKnowledgePack() {
        const dir = String(importDir || '').trim();
        if (!dir) {
          setStorageMsg(t('st.importPackNeedDir'));
          return;
        }

        // importRef is the synchronous twin of importBusy (same-tick clicks see stale importBusy=false).
        if (importBusy || importRef.current) return;
        importRef.current = true;
        setImportBusy(true);
        setStorageMsg('');
        try {
          const mode = importMerge ? 'merge' : importOverwrite ? 'replace' : 'skip';
          const r = /** @type {VgImportResult} */ (await apiPost('knowledge-pack-import', { dir, overwrite: Boolean(importOverwrite), mode }));
          let msg = t('st.importPackDone', { imported: (r.imported || []).length, skipped: (r.skipped || []).length, errors: (r.errors || []).length });
          if (r.errors && r.errors.length) {
            msg += ' ' + t('st.importPackErrors', { detail: r.errors.map(/** @param {VgImportError} x */ (x)=> (x.id || '?') + ': ' + x.message).join('; ') });
          }
          setStorageMsg(msg);
          if (typeof refreshLibrary === 'function') await refreshLibrary();
          await loadStorage();
        } catch (e) {
          setStorageMsg(t('error.importPack', { message: errorText(e) }));
        } finally {
          importRef.current = false;
          setImportBusy(false);
        }
      }
/**
       * @param {string} which
       */
      async function openFolder(which) {
        try {
          const r = /** @type {VgOpenFolderResult} */ (await apiPost('open-folder', { which }));
          setStorageMsg(t('storage.opened', { path: r.opened }));
        } catch (e) {
          setStorageMsg(t('error.open', { message: errorText(e) }));
        }
      }
/**
       * @param {string | null | undefined} p
       */
      async function copyPath(p) {
        try {
          await navigator.clipboard.writeText(p || '');
          setStorageMsg(t('storage.copied'));
        } catch (e) {
          setStorageMsg(t('error.copy', { message: errorText(e) }));
        }
      }

      /* ---------------- YouTube: sign in with a throwaway Chrome profile ----------------
       * The host opens a separate Chrome window (temp profile) and polls the CDP cookie jar;
       * once Google auth cookies exist it writes a cookies.txt into the DSH credential store.
       * We only talk to our own /yt-login endpoints; no cookie value ever reaches the client.
       */
      function stopYtLoginTimer() {
        if (ytLoginTimerRef.current) {
          clearInterval(ytLoginTimerRef.current);
          ytLoginTimerRef.current = null;
        }
      }
      /** Start a new logical login session; an in-flight poll/finish from an older token becomes stale. */
      function bumpYtLoginSession() {
        ytLoginSessionRef.current = (ytLoginSessionRef.current || 0) + 1;
        return ytLoginSessionRef.current;
      }
/**
       * @param {number} [session]
       */
      async function finishChromeLogin(session) {
        const mine = session === undefined ? ytLoginSessionRef.current : session;
        stopYtLoginTimer();
        setYtLoginBusy(true);
        setYtLoginMsg(t('yt.chromeLoginSaving'));
        try {
          const r = /** @type {VgYtLoginFinish} */ (await apiPost('yt-login/finish', {}));
          if (ytLoginSessionRef.current !== mine) return; // cancelled/reopened while the request was in flight
          if (r && r.configured) {
            setYtLogin(null);
            setYtLoginMsg(t('yt.chromeLoginDone', { n: r.ytCookieCount || r.cookieCount || 0 }));
            loadStatus();
            loadAccount();
            loadStorage();
          } else {
            setYtLoginMsg(t('yt.chromeLoginFail', { message: t('error.unknownError') }));
          }
        } catch (e) {
          if (ytLoginSessionRef.current !== mine) return;
          const err = /** @type {VgErrorLike | null | undefined} */ (e);
          const code = err && err.code;
          if (code === 'YT_LOGIN_NOT_READY') setYtLoginMsg(t('yt.chromeLoginWaiting'));
          else if (code === 'YT_LOGIN_CLOSED') setYtLoginMsg(t('yt.chromeLoginClosed'));
          else setYtLoginMsg(t('yt.chromeLoginFail', { message: errorText(e) }));
        } finally {
          if (ytLoginSessionRef.current === mine) setYtLoginBusy(false);
        }
      }
      async function pollChromeLogin() {
        const mine = ytLoginSessionRef.current;
        try {
          const r = /** @type {VgYtLoginState | null} */ (await apiGet('yt-login'));
          if (ytLoginSessionRef.current !== mine) return; // stale response from a cancelled/reopened session
          setYtLogin(r || null);
          if (!r || !r.active) {
            stopYtLoginTimer();
            if (r && r.phase === 'expired') setYtLoginMsg(t('yt.chromeLoginExpired'));
            else if (r && (r.phase === 'closed' || r.phase === 'error') && !ytLoginBusy) setYtLoginMsg(t('yt.chromeLoginClosed'));
            return;
          }
          if (r.loggedIn) {
            stopYtLoginTimer();
            await finishChromeLogin(mine);
          } else {
            setYtLoginMsg(t('yt.chromeLoginWaiting'));
          }
        } catch (e) {
          // Transient poll errors are fine; the next tick retries.
        }
      }
      async function startChromeLogin() {
        if (ytLoginBusy) return;
        stopYtLoginTimer();
        const mine = bumpYtLoginSession();
        setYtLoginBusy(true);
        setYtLoginMsg(t('yt.chromeLoginOpening'));
        try {
          const r = /** @type {VgYtLoginState | null} */ (await apiPost('yt-login', {}));
          if (ytLoginSessionRef.current !== mine) return; // cancelled while the window was being opened
          setYtLogin(r || null);
          if (r && r.phase === 'no-browser') {
            setYtLoginMsg(t('yt.chromeLoginNoBrowser'));
            return;
          }
          if (!r || !r.active) {
            setYtLoginMsg(t('yt.chromeLoginFail', { message: (r && r.error) || t('error.unknownError') }));
            return;
          }
          setYtLoginMsg(t('yt.chromeLoginWaiting'));
          ytLoginTimerRef.current = setInterval(pollChromeLogin, 1800);
          // Probe once right away so an already-signed-in temp window (rare) is handled.
          pollChromeLogin();
        } catch (e) {
          if (ytLoginSessionRef.current !== mine) return;
          setYtLoginMsg(t('yt.chromeLoginFail', { message: errorText(e) }));
        } finally {
          if (ytLoginSessionRef.current === mine) setYtLoginBusy(false);
        }
      }
      async function cancelChromeLogin() {
        bumpYtLoginSession();
        stopYtLoginTimer();
        setYtLoginBusy(false);
        setYtLogin(null);
        try {
          await apiPost('yt-login/cancel', {});
        } catch (e) {}
        setYtLoginMsg(t('yt.chromeLoginCanceled'));
      }

      return {
        openBiliQr, closeBiliQr, testYoutube, ownBiliSave, ownYoutubeSave, ownTranscribeSave,
        biliLogout, importYtCookies, saveYtCookieText, onPickYtCookieFile, clearYtCookies,
        cleanStorage, openFolder, copyPath, importKnowledgePack, startChromeLogin, cancelChromeLogin, finishChromeLogin,
      };
    }
