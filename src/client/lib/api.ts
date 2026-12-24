    /* ---------------- HTTP helpers ---------------- */
    // Host errors carry a stable machine-readable `code` (e.g. JOB_CONFLICT). Keep it on the
    // thrown Error so the UI can localize the message instead of showing the host's Chinese text.
    function apiFailure(json = /** @type {any} */ (undefined), res = /** @type {any} */ (undefined)) {
      const err = /** @type {any} */ (new Error((json && json.error) || 'HTTP ' + res.status));
      if (json && json.code) err.code = json.code;
      err.status = res.status;
      return err;
    }
    async function apiGet(path = /** @type {any} */ (undefined)) {
      const res = await fetch(API + '/' + path, { headers: { accept: 'application/json' } });
      const json = await res.json().catch(() => ({ ok: false, error: 'bad json' }));
      if (!json.ok) throw apiFailure(json, res);
      return json.value;
    }
    async function apiPost(path = /** @type {any} */ (undefined), body = /** @type {any} */ (undefined)) {
      const res = await fetch(API + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      const json = await res.json().catch(() => ({ ok: false, error: 'bad json' }));
      if (!json.ok) throw apiFailure(json, res);
      return json.value;
    }
    // Stable host error codes the client renders in the active UI locale. Anything else
    // falls back to the host's own message (usually already user-readable).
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
    /** Localize a caught error: known host error codes use the dictionary; otherwise keep the message. */
    function errorText(e = /** @type {any} */ (undefined)) {
      const code = e && typeof e === 'object' ? e.code : '';
      if (code && Object.hasOwn(HOST_ERROR_KEYS, code)) return t(/** @type {any} */ (HOST_ERROR_KEYS)[code]);
      return String((e && e.message) || e || '');
    }
