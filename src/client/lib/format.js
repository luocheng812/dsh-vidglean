    /* ---------------- shared formatting helpers ---------------- */
    const platformLabel = (p) => (p === 'youtube' ? t('platform.youtube') : p === 'bilibili' ? t('platform.bilibili') : p ? t('platform.otherSite') : t('platform.other'));
    const platformClass = (p) => (p === 'youtube' ? 'yt' : p === 'bilibili' ? 'bili' : 'gen');
    const clock = (s) => {
      s = Math.max(0, Math.round(Number(s) || 0));
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        x = s % 60;
      return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
    };
    const tsToSec = (t) => {
      const p = t.split(':').map(Number);
      return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
    };
    /** Only plain http(s) URLs may become clickable/openable targets (no javascript:/data:). */
    const isHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
    /** True while an IME (e.g. Chinese composition) is active: Enter confirms the candidate, not the form. */
    const isImeComposing = (e) => Boolean(e && (e.isComposing || (e.nativeEvent && e.nativeEvent.isComposing)));
    /** Keyboard activation helper for role=button elements: Enter or Space. */
    const isActivationKey = (e) => Boolean(e && (e.key === 'Enter' || e.key === ' '));
    function openAt(meta, sec) {
      if (!meta || !isHttpUrl(meta.url)) return;
      const url = meta.url.trim() + (meta.url.includes('?') ? '&' : '?') + 't=' + Math.floor(sec || 0);
      try {
        window.open(url, '_blank', 'noopener');
      } catch (e) {}
    }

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
 * Also accepts a library summary (state / reviewCount / lastReviewedAt). */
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
