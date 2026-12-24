    /* ---------------- shared formatting helpers ---------------- */
    const platformLabel = (p = /** @type {any} */ (undefined)) => (p === 'youtube' ? t('platform.youtube') : p === 'bilibili' ? t('platform.bilibili') : p ? t('platform.otherSite') : t('platform.other'));
    const platformClass = (p = /** @type {any} */ (undefined)) => (p === 'youtube' ? 'yt' : p === 'bilibili' ? 'bili' : 'gen');
    const clock = (s = /** @type {any} */ (undefined)) => {
      s = Math.max(0, Math.round(Number(s) || 0));
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        x = s % 60;
      return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
    };
    const tsToSec = (t = /** @type {any} */ (undefined)) => {
      const p = t.split(':').map(Number);
      return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
    };
    /** Only plain http(s) URLs may become clickable/openable targets (no javascript:/data:). */
    const isHttpUrl = (u = /** @type {any} */ (undefined)) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
    /** True while an IME (e.g. Chinese composition) is active: Enter confirms the candidate, not the form. */
    const isImeComposing = (e = /** @type {any} */ (undefined)) => Boolean(e && (e.isComposing || (e.nativeEvent && e.nativeEvent.isComposing)));
    /** Keyboard activation helper for role=button elements: Enter or Space. */
    const isActivationKey = (e = /** @type {any} */ (undefined)) => Boolean(e && (e.key === 'Enter' || e.key === ' '));
    /* ---- shared ARIA tab machinery: ids, selected state and arrow/Home/End keys ---- */
    const tabId = (group = /** @type {any} */ (undefined), key = /** @type {any} */ (undefined)) => 'vg-' + group + '-tab-' + key;
    const tabPanelId = (group = /** @type {any} */ (undefined)) => 'vg-' + group + '-panel';
    /** Text keys for an ARIA tab button: roving tabindex + selection + controls + keyboard. */
    function tabButtonProps(group = /** @type {any} */ (undefined), key = /** @type {any} */ (undefined), selected = /** @type {any} */ (undefined), keys = /** @type {any} */ (undefined), activate = /** @type {any} */ (undefined), extra = /** @type {any} */ (undefined)) {
      return {
        type: 'button',
        role: 'tab',
        id: tabId(group, key),
        'aria-selected': Boolean(selected),
        'aria-controls': tabPanelId(group),
        tabIndex: selected ? 0 : -1,
        onClick: () => activate(key),
        onKeyDown: (ev = /** @type {any} */ (undefined)) => tabKeyDown(ev, group, keys, key, activate),
        ...extra,
      };
    }
    /** ArrowLeft/ArrowRight wrap, Home/End jump: activate the tab and move focus to it. */
    function tabKeyDown(ev = /** @type {any} */ (undefined), group = /** @type {any} */ (undefined), keys = /** @type {any} */ (undefined), activeKey = /** @type {any} */ (undefined), activate = /** @type {any} */ (undefined)) {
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

    function openAt(meta = /** @type {any} */ (undefined), sec = /** @type {any} */ (undefined)) {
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

    function fmtBytes(n = /** @type {any} */ (undefined)) {
      n = Number(n) || 0;
      if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return Math.round(n / 1024) + ' KB';
      return n + ' B';
    }

    /* review states: canonical order shared by the overview control and library filter */
const REVIEW_STATES = ['new', 'learning', 'reviewed', 'mastered'];

/** Normalize a meta.review record (legacy metas have none) -> { state, count, lastReviewedAt }.
 * Also accepts a library summary (state / reviewCount / lastReviewedAt). */
function reviewOf(raw = /** @type {any} */ (undefined)) {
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
