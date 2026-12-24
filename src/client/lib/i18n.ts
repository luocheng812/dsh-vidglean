    /* ---------------- client i18n ----------------
     * ZH/EN dictionaries live in lib/i18n-zh.js and lib/i18n-en.js. The active
     * translator is the module-scope `t`; panel-apply.js binds it from
     * ctx.locale.bind(NS) (a stable reference that reads the live locale). When no
     * locale service is available (legacy tests, standalone preview) `t` falls
     * back to the zh dictionary so the UI keeps its original Chinese copy.
     */
    const I18N_NS = 'dsh-vidglean';

/**
     * @param {unknown} [text]
     * @param {VgI18nParams} [params]
     * @returns {unknown}
     */
    function interpolate(text,params) {
      if (text === null || text === undefined) return text;
      const s = String(text);
      if (!params) return s;
      return s.replace(/\{(\w+)\}/g, (m, name) => {
        const v = params[name];
        return v === undefined || v === null ? m : String(v);
      });
    }

    /** Translate with the zh dictionary only (no locale service).
     * @param {string} key
     * @param {VgI18nParams} [params]
     * @returns {string}
     */
    function fallbackT(key,params) {
      const s = /** @type {Record<string, string | undefined>} */ (ZH)[key];
      return /** @type {string} */ (interpolate(typeof s === 'string' ? s : key, params));
    }

    /** @type {VgTranslate} */
    let t = fallbackT;

/**
     * @param {((key: string, params?: VgI18nParams) => unknown) | null} [fn]
     */
    function setTranslator(fn) {
      t = typeof fn === 'function' ? /** @type {VgTranslate} */ (fn) : fallbackT;
    }

    /** Bind the active translator to the DSH Client locale service (or fall back to zh).
     * @param {VgLocale | null | undefined} locale
     */
    function bindLocale(locale) {
      /** @type {VgBoundTranslate | null | undefined} */
      let bound = null;
      try {
        if (locale && typeof locale.bind === 'function') bound = locale.bind(I18N_NS);
      } catch (e) {
        bound = null;
      }
      if (typeof bound !== 'function') {
        setTranslator(null);
        return;
      }
      const reader = /** @type {VgBoundTranslate} */ (bound);
      setTranslator(/** @param {string} key @param {VgI18nParams} [params] */ (key,params) => {
        let s;
        try {
          s = reader(key, params);
        } catch (e) {
          s = undefined;
        }
        if (typeof s !== 'string' || s === '' || s === key) return fallbackT(key, params);
        return s;
      });
    }
