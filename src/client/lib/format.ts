    /* ---------------- shared formatting helpers ---------------- */
/**
     * @param {string | null | undefined} p
     */
    const platformLabel = (p) => (p === 'youtube' ? t('platform.youtube') : p === 'bilibili' ? t('platform.bilibili') : p ? t('platform.otherSite') : t('platform.other'));
/**
     * @param {string | null | undefined} p
     */
    const platformClass = (p) => (p === 'youtube' ? 'yt' : p === 'bilibili' ? 'bili' : 'gen');
/**
     * @param {number | string | null | undefined} s
     */
    const clock = (s) => {
      s = Math.max(0, Math.round(Number(s) || 0));
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        x = s % 60;
      return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
    };
/**
     * @param {string} t
     */
    const tsToSec = (t) => {
      const p = t.split(':').map(Number);
      const a = /** @type {number} */ (p[0]), b = /** @type {number} */ (p[1]), c = /** @type {number} */ (p[2]);
      return p.length === 3 ? a * 3600 + b * 60 + c : a * 60 + b;
    };
    /** Only plain http(s) URLs may become clickable/openable targets (no javascript:/data:).
     * @param {unknown} u
     */
    const isHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
    /** True while an IME (e.g. Chinese composition) is active: Enter confirms the candidate, not the form.
     * @param {{ isComposing?: boolean | undefined, nativeEvent?: { isComposing?: boolean | undefined } | null | undefined } | null | undefined} e
     */
    const isImeComposing = (e) => Boolean(e && (e.isComposing || (e.nativeEvent && e.nativeEvent.isComposing)));
    /** Keyboard activation helper for role=button elements: Enter or Space.
     * @param {{ key?: string | undefined } | null | undefined} e
     */
    const isActivationKey = (e) => Boolean(e && (e.key === 'Enter' || e.key === ' '));
    /* ---- shared ARIA tab machinery: ids, selected state and arrow/Home/End keys ---- */
/**
     * @param {string} group
     * @param {string} key
     */
    const tabId = (group,key) => 'vg-' + group + '-tab-' + key;
/**
     * @param {string} group
     */
    const tabPanelId = (group) => 'vg-' + group + '-panel';
    /** Text keys for an ARIA tab button: roving tabindex + selection + controls + keyboard.
     * @param {string} group
     * @param {string} key
     * @param {boolean} selected
     * @param {string[]} keys
     * @param {(key: string) => void} activate
     * @param {Record<string, unknown>} [extra]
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
        onKeyDown: /** @param {VgKeyEvent} [ev] */ (ev)=> tabKeyDown(ev, group, keys, key, activate),
        ...extra,
      };
    }
    /** ArrowLeft/ArrowRight wrap, Home/End jump: activate the tab and move focus to it.
     * @param {VgKeyEvent | null | undefined} ev
     * @param {string} group
     * @param {string[]} keys
     * @param {string} activeKey
     * @param {(key: string) => void} activate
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
      const key = /** @type {string} */ (keys[next]);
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
    /** @type {VgActivePlayer | null} */
    let activePlayer = null;

/**
     * @param {VgMeta | null | undefined} meta
     * @param {number | null | undefined} [sec]
     */
    function openAt(meta,sec) {
      const f = meta && meta.files && typeof meta.files === 'object' ? meta.files : null;
      const hasMedia = Boolean(f && (f.mp4 || f.video || f.audio));
      if (hasMedia && activePlayer && activePlayer.id && meta && activePlayer.id === meta.id) {
        activePlayer.seek(sec);
        return;
      }
      if (!meta || typeof meta.url !== 'string' || !isHttpUrl(meta.url)) return;
      const url = meta.url.trim() + (meta.url.includes('?') ? '&' : '?') + 't=' + Math.floor(sec || 0);
      try {
        window.open(url, '_blank', 'noopener');
      } catch (e) {}
    }

/**
     * @param {number | string | null | undefined} n
     */
    function fmtBytes(n) {
      n = /** @type {number} */ (Number(n) || 0);
      if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return Math.round(n / 1024) + ' KB';
      return n + ' B';
    }

    /* review states: canonical order shared by the overview control and library filter */
    /** @type {string[]} */
const REVIEW_STATES = ['new', 'learning', 'reviewed', 'mastered'];

/** Normalize a meta.review record (legacy metas have none) -> { state, count, lastReviewedAt }.
 * Also accepts a library summary (state / reviewCount / lastReviewedAt).
  * @param {VgReviewSource | null | undefined} [raw]
  * @returns {VgReviewRecord}
  */
function reviewOf(raw) {
  const r = /** @type {VgReviewSource} */ (raw && typeof raw === 'object' ? raw : {});
  const state = typeof r.state === 'string' && REVIEW_STATES.includes(r.state) ? r.state : 'new';
  const rawCount = r.count !== undefined ? r.count : r.reviewCount;
  const count = Number(rawCount) > 0 ? Math.trunc(Number(rawCount)) : 0;
  return { state, count, lastReviewedAt: typeof r.lastReviewedAt === 'string' && r.lastReviewedAt ? r.lastReviewedAt : null };
}


/* collection paths: 'A/B' is a child path under 'A'; used to group the filter dropdowns */
/**
 * @param {string[]} paths
 * @returns {Array<{ label: string, options: string[] }>}
 */
function groupCollections(paths) {
  const seen = new Set();
  const roots = new Map();
  for (const raw of paths) {
    const path = String(raw || '').trim();
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const parts = path.split('/').filter(Boolean);
    let level = roots;
    let acc = '';
    for (const part of parts) {
      acc = acc ? acc + '/' + part : part;
      if (!level.has(acc)) level.set(acc, new Map());
      level = level.get(acc);
    }
  }
  const out = [];
  for (const [rootPath, kids] of roots) {
    const options = [rootPath];
    /** @param {Map<string, unknown>} m */
    const walk = (m) => { for (const [full, child] of m) { options.push(full); walk(/** @type {Map<string, unknown>} */ (child)); } };
    walk(kids);
    out.push({ label: rootPath.split('/').pop() || rootPath, options });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/* settings panes: [key, labelKey]; labels are resolved at render time so locale switches apply */
    /** @type {Array<[string, string]>} */
    const SETTINGS_TABS = [
      ['bili', 'settings.tab.bili'],
      ['youtube', 'settings.tab.youtube'],
      ['transcribe', 'settings.tab.transcribe'],
      ['storage', 'settings.tab.storage'],
    ];
