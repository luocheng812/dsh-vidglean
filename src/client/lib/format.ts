    /* ---------------- shared formatting helpers ---------------- */
/**
     * @param {any} [p]
     */
    const platformLabel = (p) => (p === 'youtube' ? t('platform.youtube') : p === 'bilibili' ? t('platform.bilibili') : p ? t('platform.otherSite') : t('platform.other'));
/**
     * @param {any} [p]
     */
    const platformClass = (p) => (p === 'youtube' ? 'yt' : p === 'bilibili' ? 'bili' : 'gen');
/**
     * @param {any} [s]
     */
    const clock = (s) => {
      s = Math.max(0, Math.round(Number(s) || 0));
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        x = s % 60;
      return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
    };
/**
     * @param {any} [t]
     */
    const tsToSec = (t) => {
      const p = t.split(':').map(Number);
      return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
    };
    /** Only plain http(s) URLs may become clickable/openable targets (no javascript:/data:).
     * @param {any} [u]
     */
    const isHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
    /** True while an IME (e.g. Chinese composition) is active: Enter confirms the candidate, not the form.
     * @param {any} [e]
     */
    const isImeComposing = (e) => Boolean(e && (e.isComposing || (e.nativeEvent && e.nativeEvent.isComposing)));
    /** Keyboard activation helper for role=button elements: Enter or Space.
     * @param {any} [e]
     */
    const isActivationKey = (e) => Boolean(e && (e.key === 'Enter' || e.key === ' '));
    /* ---- shared ARIA tab machinery: ids, selected state and arrow/Home/End keys ---- */
/**
     * @param {any} [group]
     * @param {any} [key]
     */
    const tabId = (group,key) => 'vg-' + group + '-tab-' + key;
/**
     * @param {any} [group]
     */
    const tabPanelId = (group) => 'vg-' + group + '-panel';
    /** Text keys for an ARIA tab button: roving tabindex + selection + controls + keyboard.
     * @param {any} [group]
     * @param {any} [key]
     * @param {any} [selected]
     * @param {any} [keys]
     * @param {any} [activate]
     * @param {any} [extra]
     */
    function tabButtonProps(group,key,selected,keys,activate,extra) {
      return {
        type: 'button',
        role: 'tab',
        id: tabId(group, key),
        'aria-selected': Boolean(selected),
        'aria-controls': tabPanelId(group),
        tabIndex: selected ? 0 : -1,
        onClick: () => activate(key),
        onKeyDown: /** @param {any} [ev] */ (ev)=> tabKeyDown(ev, group, keys, key, activate),
        ...extra,
      };
    }
    /** ArrowLeft/ArrowRight wrap, Home/End jump: activate the tab and move focus to it.
     * @param {any} [ev]
     * @param {any} [group]
     * @param {any} [keys]
     * @param {any} [activeKey]
     * @param {any} [activate]
     */
    function tabKeyDown(ev,group,keys,activeKey,activate) {
      if (!ev || !keys || !keys.length) return false;
      const i = Math.max(0, keys.indexOf(activeKey));
      let next = -1;
      if (ev.key === 'ArrowRight') next = (i + 1) % keys.length;
      else if (ev.key === 'ArrowLeft') next = (i - 1 + keys.length) % keys.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = keys.length - 1;
      else return false;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      const key = keys[next];
      activate(key);
      try {
        if (typeof document !== 'undefined' && document && typeof document.getElementById === 'function') {
          const el = document.getElementById(tabId(group, key));
          if (el && typeof el.focus === 'function') el.focus();
        }
      } catch (e) {}
      return true;
    }
    /* The study view mounts an in-page player when the current video has local media.
     * state.js registers the active player here on every render so timestamp chips can
     * seek it; a player-less video (imported pack, media removed) still opens the source URL. */
    let activePlayer = /** @type {any} */ (null);

/**
     * @param {any} [meta]
     * @param {any} [sec]
     */
    function openAt(meta,sec) {
      const f = meta && meta.files && typeof meta.files === 'object' ? meta.files : null;
      const hasMedia = Boolean(f && (f.mp4 || f.video || f.audio));
      if (hasMedia && activePlayer && activePlayer.id && activePlayer.id === meta.id) {
        activePlayer.seek(sec);
        return;
      }
      if (!meta || !isHttpUrl(meta.url)) return;
      const url = meta.url.trim() + (meta.url.includes('?') ? '&' : '?') + 't=' + Math.floor(sec || 0);
      try {
        window.open(url, '_blank', 'noopener');
      } catch (e) {}
    }

/**
     * @param {any} [n]
     */
    function fmtBytes(n) {
      n = Number(n) || 0;
      if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return Math.round(n / 1024) + ' KB';
      return n + ' B';
    }

    /* review states: canonical order shared by the overview control and library filter */
const REVIEW_STATES = ['new', 'learning', 'reviewed', 'mastered'];

/** Normalize a meta.review record (legacy metas have none) -> { state, count, lastReviewedAt }.
 * Also accepts a library summary (state / reviewCount / lastReviewedAt).
  * @param {any} [raw]
  */
function reviewOf(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const state = REVIEW_STATES.includes(r.state) ? r.state : 'new';
  const rawCount = r.count !== undefined ? r.count : r.reviewCount;
  const count = Number(rawCount) > 0 ? Math.trunc(Number(rawCount)) : 0;
  return { state, count, lastReviewedAt: typeof r.lastReviewedAt === 'string' && r.lastReviewedAt ? r.lastReviewedAt : null };
}

/* settings panes: [key, labelKey]; labels are resolved at render time so locale switches apply */
    const SETTINGS_TABS = [
      ['bili', 'settings.tab.bili'],
      ['youtube', 'settings.tab.youtube'],
      ['transcribe', 'settings.tab.transcribe'],
      ['storage', 'settings.tab.storage'],
    ];
