    /* ---------------- HTTP helpers ---------------- */
    // Host errors carry a stable machine-readable `code` (e.g. JOB_CONFLICT). Keep it on the
    // thrown Error so the UI can localize the message instead of showing the host's Chinese text.
/**
     * @param {VgApiEnvelope | null | undefined} json
     * @param {Pick<Response, 'status'>} res
     * @returns {VgError}
     */
    function apiFailure(json,res) {
      const err = /** @type {VgError} */ (new Error((json && json.error) || 'HTTP ' + res.status));
      if (json && json.code) err.code = json.code;
      err.status = res.status;
      return err;
    }
/**
     * @param {string} path
     * @returns {Promise<unknown>}
     */
    async function apiGet(path) {
      const res = await fetch(API + '/' + path, { headers: { accept: 'application/json' } });
      const json = /** @type {VgApiEnvelope} */ (await res.json().catch(() => ({ ok: false, error: 'bad json' })));
      if (!json.ok) throw apiFailure(json, res);
      return json.value;
    }
/**
     * @param {string} path
     * @param {Record<string, unknown>} [body]
     * @returns {Promise<unknown>}
     */
    async function apiPost(path,body) {
      const res = await fetch(API + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      const json = /** @type {VgApiEnvelope} */ (await res.json().catch(() => ({ ok: false, error: 'bad json' })));
      if (!json.ok) throw apiFailure(json, res);
      return json.value;
    }
    // Stable host error codes the client renders in the active UI locale. Anything else
    // falls back to the host's own message (usually already user-readable).
    /** @type {Record<VgHostErrorCode, string>} */
    const HOST_ERROR_KEYS = {
      JOB_CONFLICT: 'error.code.jobConflict',
      META_LOCK_TIMEOUT: 'error.code.metaLockTimeout',
      BAD_SETTING: 'error.code.badSetting',
      BODY_TOO_LARGE: 'error.code.bodyTooLarge',
      JOB_INTERRUPTED: 'error.code.jobInterrupted',
      NO_LLM: 'error.code.noLlm',
      NO_MODEL: 'error.code.noModel',
      YOUTUBE_COOKIE_DB_LOCKED: 'error.code.cookieDbLocked',
      YOUTUBE_COOKIE_DECRYPT: 'error.code.cookieDecrypt',
      YOUTUBE_COOKIE_DB_MISSING: 'error.code.cookieDbMissing',
      YOUTUBE_BOT: 'error.code.youtubeBot',
      YOUTUBE_PRIVATE: 'error.code.youtubePrivate',
      YOUTUBE_MEMBERS: 'error.code.youtubeMembers',
    };
    /** Localize a caught error: known host error codes use the dictionary; otherwise keep the message.
     * @param {unknown} [e]
     */
    function errorText(e) {
      const err = /** @type {VgErrorLike | null | undefined} */ (e && typeof e === 'object' ? e : null);
      const code = err ? err.code : '';
      if (code && Object.hasOwn(HOST_ERROR_KEYS, code)) return t(HOST_ERROR_KEYS[/** @type {VgHostErrorCode} */ (code)]);
      return String((err && err.message) || e || '');
    }
