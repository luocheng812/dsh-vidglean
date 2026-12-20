    /* ---------------- shared formatting helpers ---------------- */
    const platformLabel = (p) => (p === 'youtube' ? 'YouTube' : p === 'bilibili' ? 'B站' : p ? '其他站点' : '其他');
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
    function openAt(meta, sec) {
      if (!meta || !meta.url) return;
      const url = meta.url + (meta.url.includes('?') ? '&' : '?') + 't=' + Math.floor(sec || 0);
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

    /* settings panes: [key, label] */
    const SETTINGS_TABS = [
      ['bili', 'B 站'],
      ['youtube', 'YouTube'],
      ['transcribe', '转写与模型'],
      ['storage', '存储与依赖'],
    ];
