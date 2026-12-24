    /* ---------------- client i18n ----------------
     * ZH/EN dictionaries live in lib/i18n-zh.js and lib/i18n-en.js. The active
     * translator is the module-scope `t`; panel-apply.js binds it from
     * ctx.locale.bind(NS) (a stable reference that reads the live locale). When no
     * locale service is available (legacy tests, standalone preview) `t` falls
     * back to the zh dictionary so the UI keeps its original Chinese copy.
     */
    const I18N_NS = 'dsh-vidglean';

    function interpolate(text = /** @type {any} */ (undefined), params = /** @type {any} */ (undefined)) {
      if (text === null || text === undefined) return text;
      const s = String(text);
      if (!params) return s;
      return s.replace(/\{(\w+)\}/g, (m, name) => (params[name] === undefined || params[name] === null ? m : String(params[name])));
    }

    /** Translate with the zh dictionary only (no locale service). */
    function fallbackT(key = /** @type {any} */ (undefined), params = /** @type {any} */ (undefined)) {
      const s = /** @type {any} */ (ZH)[key];
      return interpolate(typeof s === 'string' ? s : key, params);
    }

    let t = fallbackT;

    function setTranslator(fn = /** @type {any} */ (undefined)) {
      t = typeof fn === 'function' ? fn : fallbackT;
    }

    /** Bind the active translator to the DSH Client locale service (or fall back to zh). */
    function bindLocale(locale = /** @type {any} */ (undefined)) {
      let bound = /** @type {any} */ (null);
      try {
        if (locale && typeof locale.bind === 'function') bound = locale.bind(I18N_NS);
      } catch (e) {
        bound = null;
      }
      if (typeof bound !== 'function') {
        setTranslator(null);
        return;
      }
      setTranslator((key = /** @type {any} */ (undefined), params = /** @type {any} */ (undefined)) => {
        let s;
        try {
          s = bound(key, params);
        } catch (e) {
          s = undefined;
        }
        if (typeof s !== 'string' || s === '' || s === key) return fallbackT(key, params);
        return s;
      });
    }

