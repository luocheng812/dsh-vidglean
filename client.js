/** dsh-vidglean (观笺) client: sidebar panel for multi-platform video learning & knowledge base. */
window.__ModuleLoader__.load({
  id: 'dsh-vidglean',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const PANEL_ID = 'dsh-vidglean';
    const API = 'api/vidglean';

    const CSS = `
      .vg-root{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;font-family:inherit;color:var(--dsw-alias-label-primary,#e6e6e6);background:var(--dsw-alias-bg-base,#161616)}
      .vg-head{padding:16px 20px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,#2c2c2c)}
      .vg-title{margin:0;font-size:20px;font-weight:650;letter-spacing:.2px}
      .vg-sub{margin:4px 0 0;font-size:12px;opacity:.6}
      .vg-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .vg-input{flex:1;min-width:200px;padding:9px 11px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,#333);background:var(--dsw-alias-bg-layer-1,#222);color:inherit;font-size:13px;outline:none}
      .vg-input:focus{border-color:#FB7299}
      .vg-btn{padding:8px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,#3a3a3a);background:var(--dsw-alias-bg-layer-1,#222);color:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
      .vg-btn:hover{border-color:#FB7299}
      .vg-btn:disabled{opacity:.45;cursor:default}
      .vg-btn-primary{background:#b81d5a;border-color:#b81d5a;color:#fff;font-weight:600}
      .vg-btn-primary:hover{background:#d02668}
      .vg-btn:focus-visible,.vg-pill:focus-visible,.vg-tab:focus-visible,.vg-filter-btn:focus-visible,.vg-seg-btn:focus-visible,.vg-subtab:focus-visible,.vg-link-btn:focus-visible{outline:2px solid #FB7299;outline-offset:2px}
      .vg-btn-sm{padding:4px 9px;font-size:12px;border-radius:6px}
      .vg-body{flex:1;min-height:0;display:flex;overflow:hidden}
      .vg-lib{width:260px;flex:none;border-right:1px solid var(--dsw-alias-border-l1,#2c2c2c);display:flex;flex-direction:column;overflow:hidden}
      .vg-lib-list{flex:1;overflow:auto;padding:8px}
      .vg-lib-empty{padding:20px 14px;font-size:12px;opacity:.55;line-height:1.7}
      .vg-lib-item{display:block;width:100%;text-align:left;border:1px solid transparent;background:transparent;border-radius:8px;padding:9px 10px;cursor:pointer;color:inherit;margin-bottom:4px}
      .vg-lib-item:hover{background:var(--dsw-alias-bg-layer-1,#222)}
      .vg-lib-item.on{background:var(--dsw-alias-bg-layer-1,#242424);border-color:#FB7299}
      .vg-lib-t{font-size:13px;font-weight:600;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .vg-lib-m{margin-top:4px;font-size:11px;opacity:.55;display:flex;gap:6px;flex-wrap:wrap}
      .vg-badge{display:inline-block;padding:1px 6px;border-radius:999px;background:rgba(251,114,153,.14);color:#FB7299;font-size:10px}
      .vg-main{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden}
      .vg-tabs{display:flex;gap:2px;padding:6px 14px 0;border-bottom:1px solid var(--dsw-alias-border-l1,#2c2c2c);overflow-x:auto;flex:none}
      .vg-tab{border:none;background:transparent;color:inherit;opacity:.6;padding:8px 11px;font-size:13px;cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}
      .vg-tab.on{opacity:1;border-bottom-color:#FB7299;font-weight:600}
      .vg-content{flex:1;overflow:auto;padding:18px 24px 40px}
      .vg-doc{max-width:860px;font-size:14px;line-height:1.8;word-break:break-word}
      .vg-doc h1,.vg-doc h2,.vg-doc h3{line-height:1.4;margin:1.2em 0 .5em}
      .vg-doc h2{font-size:18px;border-left:3px solid #FB7299;padding-left:9px}
      .vg-doc h3{font-size:15px;color:#FB7299}
      .vg-doc p{margin:.5em 0}
      .vg-doc ul,.vg-doc ol{padding-left:22px;margin:.4em 0}
      .vg-doc li{margin:.28em 0}
      .vg-doc code{background:rgba(251,114,153,.12);padding:1px 5px;border-radius:4px;font-size:12px}
      .vg-doc a{color:#FB7299}
      .vg-ts{display:inline-block;padding:0 5px;margin:0 1px;border-radius:4px;background:rgba(251,114,153,.15);color:#FB7299;font-size:11px;font-family:ui-monospace,Consolas,monospace;cursor:pointer}
      .vg-ts-btn{border:none;line-height:inherit}
      .vg-muted{opacity:.55;font-size:12px}
      .vg-card{border:1px solid var(--dsw-alias-border-l1,#303030);border-radius:10px;padding:14px 16px;margin:10px 0;background:var(--dsw-alias-bg-layer-1,#1e1e1e)}
      .vg-meta{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;opacity:.65;margin:6px 0 2px}
      .vg-hero{display:flex;gap:16px;align-items:flex-start;margin-bottom:14px}
      .vg-cover{width:168px;height:96px;object-fit:cover;border-radius:10px;flex:none;background:#222}
      .vg-h1{font-size:19px;font-weight:650;line-height:1.35;margin:0 0 6px}
      .vg-chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
      .vg-chip{font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#3a3a3a);opacity:.8}
      .vg-map{font-size:13px;line-height:1.7}
      .vg-map-branch{border-left:2px solid rgba(251,114,153,.35);margin:4px 0 4px 8px;padding-left:14px}
      .vg-map-node{display:flex;gap:7px;align-items:baseline;padding:2px 0;cursor:default}
      .vg-map-root{font-size:17px;font-weight:650;color:#FB7299;padding:0 0 8px}
      .vg-map-leaf{opacity:.86;padding:2px 0}
      .vg-flash{border:1px solid var(--dsw-alias-border-l1,#343434);border-radius:12px;padding:18px;margin:12px 0;background:var(--dsw-alias-bg-layer-1,#1f1f1f);cursor:pointer;min-height:90px}
      .vg-flash-q{font-size:15px;font-weight:600;line-height:1.55}
      .vg-flash-a{margin-top:12px;padding-top:10px;border-top:1px dashed var(--dsw-alias-border-l1,#444);font-size:14px;line-height:1.7;color:#9fe0b0}
      .vg-flash-tip{font-size:11px;opacity:.5;margin-top:8px}
      .vg-opt{padding:7px 10px;border:1px solid var(--dsw-alias-border-l1,#333);border-radius:7px;margin:4px 0;font-size:13px}
      .vg-opt.ok{border-color:#3fae6b;background:rgba(63,174,107,.12)}
      .vg-opt.bad{border-color:#d46565;background:rgba(212,101,101,.1)}
      .vg-seg{display:flex;gap:0;margin:4px 0}
      .vg-seg-btn{padding:4px 10px;border:1px solid var(--dsw-alias-border-l1,#333);background:transparent;color:inherit;font-size:12px;cursor:pointer}
      .vg-seg-btn:first-child{border-radius:6px 0 0 6px}
      .vg-seg-btn:last-child{border-radius:0 6px 6px 0}
      .vg-seg-btn.on{background:#b81d5a;border-color:#b81d5a;color:#fff}
      .vg-log{margin-top:10px;max-height:150px;overflow:auto;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.6;opacity:.7;white-space:pre-wrap}
      .vg-banner{padding:8px 12px;border-radius:8px;background:rgba(251,114,153,.12);border:1px solid rgba(251,114,153,.35);font-size:12px;margin:8px 0}
      .vg-banner.err{background:rgba(212,101,101,.12);border-color:rgba(212,101,101,.45)}
      .vg-empty{padding:46px 20px;text-align:center;opacity:.55;font-size:13px;line-height:1.9}
      .vg-chat{max-width:820px}
      .vg-q{align-self:flex-end;background:#FB7299;color:#fff;border-radius:12px 12px 2px 12px;padding:8px 12px;margin:8px 0 8px auto;max-width:80%;width:fit-content;font-size:13px}
      .vg-a{background:var(--dsw-alias-bg-layer-1,#1f1f1f);border:1px solid var(--dsw-alias-border-l1,#333);border-radius:12px 12px 12px 2px;padding:10px 14px;margin:0 0 10px;font-size:13px;line-height:1.75;white-space:pre-wrap}
      .vg-askbar{display:flex;gap:8px;margin-top:12px}
      .vg-settings{max-width:620px}
      .vg-field{margin:14px 0}
      .vg-field label{display:block;font-size:13px;font-weight:600;margin-bottom:5px}
      .vg-field .vg-hint,.vg-hint{font-size:11px;opacity:.55;margin-top:4px;line-height:1.5}
      .vg-details summary{cursor:pointer;font-size:12px;opacity:.75}
      .vg-summary{font-size:13px}
      .vg-textarea{width:100%;box-sizing:border-box;min-height:70px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,#333);background:var(--dsw-alias-bg-layer-1,#222);color:inherit;font-size:12px;font-family:ui-monospace,Consolas,monospace}
      .vg-sep{height:1px;background:var(--dsw-alias-border-l1,#2c2c2c);margin:14px 0}
      .vg-lib-head{padding:10px 10px 6px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid var(--dsw-alias-border-l1,#2c2c2c)}
      .vg-lib-filter{display:flex;gap:3px}
      .vg-filter-btn{flex:1;border:1px solid var(--dsw-alias-border-l1,#333);background:transparent;color:inherit;font-size:11px;padding:3px 0;border-radius:6px;cursor:pointer;opacity:.7}
      .vg-filter-btn.on{background:#b81d5a;border-color:#b81d5a;color:#fff;opacity:1}
      .vg-lib-search{font-size:12px;padding:5px 8px;min-width:0}
      .vg-lib-status{font-size:12px;padding:4px 6px;min-width:0}
      .vg-lib-count{font-size:10px;opacity:.6;display:flex;justify-content:space-between;align-items:center;gap:6px}
      .vg-link-btn{border:none;background:transparent;color:#FB7299;font-size:10px;cursor:pointer;text-decoration:underline;padding:0}
      .vg-lib-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
      .vg-tag{border:none;background:rgba(251,114,153,.1);color:#e08aa8;font-size:10px;border-radius:999px;padding:1px 6px;cursor:pointer}
      .vg-tag.on{background:#b81d5a;color:#fff}
      .vg-kb-hits{border-top:1px dashed var(--dsw-alias-border-l1,#333);padding:6px 0;max-height:180px;overflow:auto}
      .vg-kb-hit{display:block;width:100%;text-align:left;border:none;background:transparent;color:inherit;cursor:pointer;padding:4px 2px;border-radius:6px;font-size:11px}
      .vg-kb-hit:hover{background:var(--dsw-alias-bg-layer-1,#242424)}
      .vg-platform{display:inline-block;padding:0 5px;border-radius:4px;font-size:10px;font-weight:600;line-height:1.6}
      .vg-platform.bili{background:rgba(251,114,153,.16);color:#FB7299}
      .vg-platform.yt{background:rgba(255,0,0,.14);color:#ff5a5a}
      .vg-platform.gen{background:rgba(120,160,255,.16);color:#9db7ff}
      .vg-subtabs{display:flex;gap:4px;margin:12px 0 14px;border-bottom:1px solid var(--dsw-alias-border-l1,#2c2c2c);padding-bottom:0;flex-wrap:wrap}
      .vg-subtab{border:none;background:transparent;color:inherit;opacity:.62;padding:8px 14px;font-size:13px;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}
      .vg-subtab:hover{opacity:1}
      .vg-subtab.on{opacity:1;border-bottom-color:#FB7299;font-weight:600;color:#FB7299}
      .vg-sec-head h2.vg-sec-title{margin:0 0 4px;font-size:19px;font-weight:650}
      .vg-status-card{display:flex;gap:10px;align-items:center;padding:11px 13px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1,#333);background:var(--dsw-alias-bg-layer-1,#1e1e1e);margin-top:8px}
      .vg-status-card.ok{border-color:rgba(63,174,107,.55)}
      .vg-dot{width:8px;height:8px;border-radius:50%;background:#d4a04c;flex:none}
      .vg-status-card.ok .vg-dot{background:#3fae6b}
      .vg-status-title{font-size:13px;font-weight:600}
      .vg-qr-box{display:flex;gap:14px;align-items:flex-start;padding:12px;border:1px solid var(--dsw-alias-border-l1,#333);border-radius:10px;margin:10px 0;background:var(--dsw-alias-bg-layer-1,#1e1e1e);flex-wrap:wrap}
      .vg-qr-img{background:#fff;padding:8px;border-radius:8px;width:200px;height:200px;flex:none}
      .vg-kv{background:var(--dsw-alias-bg-layer-1,#1e1e1e);border:1px solid var(--dsw-alias-border-l1,#333);border-radius:8px;padding:8px 10px}
      .vg-path{font-size:12px;word-break:break-all;background:transparent;padding:0}
      .vg-storage-row{display:flex;justify-content:space-between;gap:10px;padding:3px 0;font-size:12px}
      .vg-storage-name{font-weight:600}
      .vg-mono-lines{font-size:11px;line-height:1.8;font-family:ui-monospace,Consolas,monospace;opacity:.82;word-break:break-all}
      .vg-dep-list{font-size:12px;line-height:1.95}
      .vg-head-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}
      .vg-ver{font-size:11px;font-weight:500;opacity:.5;margin-left:6px;vertical-align:middle}
      .vg-pills{display:flex;gap:6px;flex-wrap:wrap;margin-top:2px}
      .vg-pill{font-size:11px;padding:4px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#3a3a3a);background:transparent;color:inherit;opacity:.66;cursor:pointer;white-space:nowrap}
      .vg-pill:hover{opacity:1;border-color:#FB7299}
      .vg-pill.ok{opacity:1;border-color:rgba(63,174,107,.6);color:#7bd39d}
      .vg-subtab-sub{font-size:10px;opacity:.55;margin-left:5px;font-weight:400}
      .vg-subtab.on .vg-subtab-sub{opacity:.75}
      @media (max-width: 900px){.vg-body{flex-direction:column}.vg-lib{width:100%;max-height:38vh;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l1,#2c2c2c)}.vg-lib-list{max-height:28vh}.vg-main{min-height:0}.vg-content{padding:14px 14px 30px}}
    `;

    /* ---------------- HTTP helpers ---------------- */
    async function apiGet(path) {
      const res = await fetch(API + '/' + path, { headers: { accept: 'application/json' } });
      const json = await res.json().catch(() => ({ ok: false, error: 'bad json' }));
      if (!json.ok) throw new Error(json.error || 'HTTP ' + res.status);
      return json.value;
    }
    async function apiPost(path, body) {
      const res = await fetch(API + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      const json = await res.json().catch(() => ({ ok: false, error: 'bad json' }));
      if (!json.ok) throw new Error(json.error || 'HTTP ' + res.status);
      return json.value;
    }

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

    /* ---------------- markdown renderers ---------------- */
    function renderInline(text, meta) {
      const parts = String(text).split(/(\[(?:\d{1,2}:)?\d{2}:\d{2}\]|`[^`]+`|\*\*[^*]+\*\*)/g);
      return parts.map((p, i) => {
        if (!p) return null;
        if (/^\[(?:\d{1,2}:)?\d{2}:\d{2}\]$/.test(p)) {
          const sec = tsToSec(p.slice(1, -1));
          return h('button', { key: i, type: 'button', className: 'vg-ts vg-ts-btn', title: '跳到视频 ' + p, onClick: () => openAt(meta, sec) }, p);
        }
        if (p.startsWith('`') && p.endsWith('`')) return h('code', { key: i }, p.slice(1, -1));
        if (p.startsWith('**') && p.endsWith('**')) return h('strong', { key: i }, p.slice(2, -2));
        return h(React.Fragment, { key: i }, p);
      });
    }

    function Markdown({ text, meta }) {
      if (!text) return null;
      const lines = String(text).split(/\r?\n/);
      const out = [];
      let list = [];
      let ol = false;
      const flush = () => {
        if (!list.length) return;
        const tag = ol ? 'ol' : 'ul';
        out.push(
          h(
            tag,
            { key: 'l' + out.length },
            list.map((t, i) => h('li', { key: i }, renderInline(t, meta)))
          )
        );
        list = [];
      };
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) {
          flush();
          continue;
        }
        const hm = line.match(/^(#{1,4})\s+(.*)$/);
        if (hm) {
          flush();
          const level = Math.min(3, hm[1].length + 1);
          out.push(h('h' + level, { key: 'h' + i }, renderInline(hm[2], meta)));
          continue;
        }
        if (/^[-*]\s+/.test(line)) {
          ol = false;
          list.push(line.replace(/^[-*]\s+/, ''));
          continue;
        }
        if (/^\d+[.、)]\s+/.test(line)) {
          ol = true;
          list.push(line.replace(/^\d+[.、)]\s+/, ''));
          continue;
        }
        if (/^\|/.test(line) && /^\|?\s*:?-{2,}/.test((lines[i + 1] || '').trim())) {
          flush();
          const cells = (l) =>
            l
              .replace(/^\||\|$/g, '')
              .split('|')
              .map((c) => c.trim());
          const head = cells(line);
          const rows = [];
          i += 2;
          while (i < lines.length && /^\|/.test(lines[i].trim())) {
            rows.push(cells(lines[i].trim()));
            i++;
          }
          i--;
          const th = head.map((c, j) => h('th', { key: j, style: { border: '1px solid rgba(128,128,128,.35)', padding: '5px 8px', textAlign: 'left' } }, c));
          const trs = rows.map((r, ri) =>
            h(
              'tr',
              { key: ri },
              r.map((c, j) => h('td', { key: j, style: { border: '1px solid rgba(128,128,128,.35)', padding: '5px 8px' } }, renderInline(c, meta)))
            )
          );
          out.push(
            h(
              'div',
              { key: 'tb' + i, style: { overflowX: 'auto', margin: '10px 0' } },
              h('table', { style: { borderCollapse: 'collapse', fontSize: '12px' } }, h('thead', null, h('tr', null, th)), h('tbody', null, trs))
            )
          );
          continue;
        }
        flush();
        out.push(h('p', { key: 'p' + i }, renderInline(line, meta)));
      }
      flush();
      return h('div', { className: 'vg-doc' }, out);
    }

    /* ---------------- state container ----------------
     * useStudyState owns every piece of React state, the five refs, the data
     * loaders and the list data effect. Action closures come from two pure
     * factories (video-actions.js, settings-actions.js) that receive
     * the current render values through one object and return the handlers.
     */
    function useStudyState() {
      const [status, setStatus] = useState(null);
      const [library, setLibrary] = useState([]);
      const [current, setCurrent] = useState(null);
      const [tab, setTab] = useState('overview');
      const [url, setUrl] = useState('');
      const [busy, setBusy] = useState('');
      const [activeJobId, setActiveJobId] = useState('');
      const [logs, setLogs] = useState([]);
      const [error, setError] = useState('');
      const [flashOpen, setFlashOpen] = useState({});
      const [quizShow, setQuizShow] = useState({});
      const [question, setQuestion] = useState('');
      const [askBusy, setAskBusy] = useState(false);
      const [settings, setSettings] = useState({
        hasCookie: false,
        hasYoutubeCookies: false,
        youtubeProxy: '',
        youtubeMaxHeight: 720,
        asrModel: 'small',
        language: 'zh',
        keepMedia: true,
        cookie: '',
      });
      const [settingsMsg, setSettingsMsg] = useState('');
      const [settingsTab, setSettingsTab] = useState('bili');
      const [account, setAccount] = useState(null);
      const [storage, setStorage] = useState(null);
      const [ytCookieText, setYtCookieText] = useState('');
      const [ytTestMsg, setYtTestMsg] = useState('');
      const [ytTestBusy, setYtTestBusy] = useState(false);
      const [storageMsg, setStorageMsg] = useState('');
      const [libFilter, setLibFilter] = useState('all');
      const [libStatus, setLibStatus] = useState('any');
      const [libTag, setLibTag] = useState('');
      const [kbSearchHits, setKbSearchHits] = useState(null);
      const [kbSearchQ, setKbSearchQ] = useState('');
      const [kbSearchBusy, setKbSearchBusy] = useState(false);
      const [tagEdit, setTagEdit] = useState('');
      const [favBusy, setFavBusy] = useState(false);
      const [packBusy, setPackBusy] = useState(false);
      const [packMsg, setPackMsg] = useState('');
      const [partial, setPartial] = useState(null);
      const [libQuery, setLibQuery] = useState('');
      const [qr, setQr] = useState(null);
      const [qrMsg, setQrMsg] = useState('');
      const [qrLeft, setQrLeft] = useState(0);
      const qrTimer = useRef(null);
      const qrTick = useRef(null);
      const pollRef = useRef(null);
      const aliveRef = useRef(true);
      const ytFileRef = useRef(null);

      const refreshLibrary = useCallback(async () => {
        try {
          setLibrary(await apiGet('library'));
        } catch (e) {}
      }, []);
      const loadStatus = useCallback(async (opts) => {
        try {
          // Environment probing is cached on the host for 60s; explicit refresh asks for a fresh probe.
          const s = await apiGet('status' + (opts && opts.fresh ? '?fresh=1' : ''));
          setStatus(s);
          setSettings((p) => ({
            ...p,
            hasCookie: s.settings.hasCookie,
            hasYoutubeCookies: s.settings.hasYoutubeCookies,
            youtubeProxy: s.settings.youtubeProxy || '',
            youtubeMaxHeight: s.settings.youtubeMaxHeight || 720,
            asrModel: s.settings.asrModel,
            language: s.settings.language,
            keepMedia: s.settings.keepMedia,
          }));
        } catch (e) {
          setError(String(e.message || e));
        }
      }, []);
      const loadAccount = useCallback(async () => {
        try {
          setAccount(await apiGet('account'));
        } catch (e) {}
      }, []);
      const loadStorage = useCallback(async () => {
        try {
          setStorage(await apiGet('storage'));
        } catch (e) {}
      }, []);
      const prevTabRef = useRef('overview');

      useEffect(() => {
        loadStatus();
        refreshLibrary();
        return () => {
          aliveRef.current = false;
          if (pollRef.current) clearTimeout(pollRef.current);
          if (qrTimer.current) clearInterval(qrTimer.current);
          if (qrTick.current) clearInterval(qrTick.current);
        };
      }, []);

      const videoActions = createVideoActions({
        url,
        current,
        activeJobId,
        packBusy,
        favBusy,
        askBusy,
        question,
        tab,
        libQuery,
        prevTabRef,
        pollRef,
        aliveRef,
        refreshLibrary,
        loadStatus,
        loadAccount,
        loadStorage,
        setTab,
        setError,
        setLogs,
        setBusy,
        setActiveJobId,
        setCurrent,
        setLibrary,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setPackMsg,
        setPackBusy,
        setPartial,
        setUrl,
        setAskBusy,
        setQuestion,
        setKbSearchBusy,
        setKbSearchHits,
        setKbSearchQ,
        setFavBusy,
        setLibQuery,
      });
      const settingsActions = createSettingsActions({
        settings,
        ytCookieText,
        qrTimer,
        qrTick,
        loadStatus,
        loadAccount,
        loadStorage,
        setQr,
        setQrLeft,
        setQrMsg,
        setYtTestBusy,
        setYtTestMsg,
        setSettings,
        setSettingsMsg,
        setYtCookieText,
        setStorageMsg,
      });

      return {
        // state values
        status,
        library,
        current,
        tab,
        url,
        busy,
        activeJobId,
        logs,
        error,
        flashOpen,
        quizShow,
        question,
        askBusy,
        settings,
        settingsMsg,
        settingsTab,
        account,
        storage,
        ytCookieText,
        ytTestMsg,
        ytTestBusy,
        storageMsg,
        libFilter,
        libStatus,
        libTag,
        kbSearchHits,
        kbSearchQ,
        kbSearchBusy,
        tagEdit,
        favBusy,
        packBusy,
        packMsg,
        partial,
        libQuery,
        qr,
        qrMsg,
        qrLeft,
        // setters used by the shell and the extracted views
        setTab,
        setUrl,
        setError,
        setSettingsTab,
        setSettings,
        setSettingsMsg,
        setStorageMsg,
        setYtCookieText,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setQuestion,
        setLibFilter,
        setLibStatus,
        setLibTag,
        setLibQuery,
        setKbSearchHits,
        setPartial,
        // refs
        ytFileRef,
        // data loaders
        loadStatus,
        loadAccount,
        loadStorage,
        // action closures (video-actions.js / settings-actions.js)
        ...videoActions,
        ...settingsActions,
      };
    }

    /* ---------------- video, library and job actions ----------------
     * Pure factory: called on every StudyApp render with that render's values,
     * setters and refs. The returned closures behave exactly like the handlers
     * that used to be declared inside StudyApp.
     */
    function createVideoActions(ctx) {
      const {
        url,
        current,
        activeJobId,
        packBusy,
        favBusy,
        askBusy,
        question,
        tab,
        libQuery,
        prevTabRef,
        pollRef,
        aliveRef,
        refreshLibrary,
        loadStatus,
        loadAccount,
        loadStorage,
        setTab,
        setError,
        setLogs,
        setBusy,
        setActiveJobId,
        setCurrent,
        setLibrary,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setPackMsg,
        setPackBusy,
        setPartial,
        setUrl,
        setAskBusy,
        setQuestion,
        setKbSearchBusy,
        setKbSearchHits,
        setKbSearchQ,
        setFavBusy,
        setLibQuery,
      } = ctx;

      const openSettings = () => {
        if (tab !== 'settings') prevTabRef.current = tab;
        setTab('settings');
        loadStatus();
        loadAccount();
        loadStorage();
      };
      async function runKbSearch() {
        const q = libQuery.trim();
        if (!q) {
          setKbSearchHits(null);
          return;
        }
        setKbSearchBusy(true);
        try {
          setKbSearchHits(await apiGet('search?q=' + encodeURIComponent(q) + '&limit=20'));
          setKbSearchQ(q);
        } catch (e) {
          setError('搜索失败：' + (e.message || e));
        } finally {
          setKbSearchBusy(false);
        }
      }
      function clearKbSearch() {
        setKbSearchHits(null);
        setKbSearchQ('');
        setLibQuery('');
      }
      async function saveTagsFor(id, tags) {
        try {
          const r = await apiPost('video-tags', { id, tags });
          setLibrary((ls) => ls.map((v) => (v.id === id ? { ...v, tags: r.tags } : v)));
          setCurrent((c) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, tags: r.tags } } : c));
          return true;
        } catch (e) {
          setError('保存标签失败：' + (e.message || e));
          return false;
        }
      }
      async function toggleFavorite() {
        if (!current || favBusy) return;
        setFavBusy(true);
        const targetId = current.meta.id;
        try {
          const r = await apiPost('video-tags', { id: targetId, favorite: !current.meta.favorite });
          setCurrent((c) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, favorite: r.favorite } } : c));
          await refreshLibrary();
        } catch (e) {
          setError('收藏失败：' + (e.message || e));
        } finally {
          setFavBusy(false);
        }
      }
      async function exportKnowledgePack() {
        if (packBusy) return;
        setPackBusy(true);
        setPackMsg('');
        try {
          const r = await apiPost('knowledge-pack', {});
          setPackMsg('已生成只读知识包：' + r.dir + '（' + r.manifest.count + ' 个视频，已去掉媒体与 Cookie）');
        } catch (e) {
          setPackMsg('生成失败：' + (e.message || e));
        } finally {
          setPackBusy(false);
        }
      }
      const backFromSettings = () => {
        setTab(prevTabRef.current || 'overview');
      };

      async function openVideo(id) {
        try {
          const data = await apiGet('video?id=' + encodeURIComponent(id));
          setCurrent(data);
          setFlashOpen({});
          setQuizShow({});
          setError('');
          setTagEdit((data.meta.tags || []).join(', '));
          setPackMsg('');
          if (data.notes) setTab('summary');
          else if (data.summary) setTab('summary');
          else setTab('transcript');
        } catch (e) {
          setError('读取视频失败：' + (e.message || e));
        }
      }

      function pollJob(jobId) {
        const started = Date.now();
        return new Promise((resolve, reject) => {
          const tick = async () => {
            if (!aliveRef.current) {
              reject(new Error('面板已关闭'));
              return;
            }
            try {
              const job = await apiGet('job?id=' + jobId);
              if (!aliveRef.current) {
                reject(new Error('面板已关闭'));
                return;
              }
              setLogs(job.logs || []);
              if (job.status === 'done') {
                resolve(job);
                return;
              }
              if (job.status === 'cancelled') {
                const err = new Error('任务已取消');
                err.code = 'CANCELLED';
                reject(err);
                return;
              }
              if (job.status === 'error') {
                reject(new Error((job.error && job.error.message) || '任务失败'));
                return;
              }
              if (Date.now() - started > 2 * 3600 * 1000) {
                reject(new Error('任务等待超时（超过 2 小时）'));
                return;
              }
              pollRef.current = setTimeout(tick, 1200);
            } catch (e) {
              reject(e);
            }
          };
          tick();
        });
      }

      async function runJob(action, params, label) {
        setBusy(label || action);
        setError('');
        setLogs(['提交任务...']);
        try {
          const job = await apiPost('jobs', { action, ...params });
          setActiveJobId(job.id);
          const done = await pollJob(job.id);
          await refreshLibrary();
          return done;
        } catch (e) {
          if (e.code !== 'CANCELLED') setError(String(e.message || e));
          await refreshLibrary();
          return null;
        } finally {
          setActiveJobId('');
          setBusy('');
        }
      }

      async function cancelJob() {
        if (!activeJobId) return;
        try {
          await apiPost('jobs/cancel', { id: activeJobId });
        } catch (e) {
          setError(String(e.message || e));
        }
      }

      async function doLearn(ingestOnly) {
        const link = url.trim();
        if (!link) {
          setError('先粘贴一个 B 站或 YouTube 视频链接');
          return;
        }
        setTab('progress');
        const done = await runJob(ingestOnly ? 'ingest' : 'learn', { url: link }, ingestOnly ? '转写中，请稍候...' : '学习中：转写 → 总结 → 笔记 → 闪卡 → 测验...');
        if (done && done.result) {
          const id = done.result.id;
          const fails = [
            ['summaryError', 'AI 总结'],
            ['notesError', '知识点'],
            ['cardsError', '闪卡'],
            ['quizError', '自测题'],
          ].filter(([k]) => done.result[k]);
          if (fails.length) setPartial({ id, fails: fails.map(([k, l]) => ({ key: k, label: l, message: String(done.result[k]).slice(0, 200) })) });
          else setPartial(null);
          await openVideo(id);
          setTab(ingestOnly ? 'transcript' : done.result.notes ? 'summary' : done.result.summary ? 'summary' : 'overview');
          setUrl('');
        }
      }

      async function doTabAction(action) {
        if (!current) return;
        const id = current.meta.id;
        const label = { summary: '生成 AI 总结...', notes: '提取知识点...', cards: '生成闪卡...', quiz: '生成自测题...' }[action] || action;
        setTab('progress');
        const done = await runJob(action, { id }, label);
        if (!done) {
          setTab('overview');
          return;
        }
        if (current?.meta?.id === id) {
          await openVideo(id);
          setTab(action);
        }
      }

      async function doExport() {
        if (!current) return;
        const done = await runJob('export', { id: current.meta.id }, '导出 Markdown...');
        if (done && done.result) {
          setError('');
          alert('已导出：' + done.result.path);
        }
      }

      async function doDelete() {
        if (!current) return;
        if (!window.confirm('从本地资料库删除《' + (current.meta.title || current.meta.id) + '》？这会删除已下载的音视频和笔记。')) return;
        const done = await runJob('delete', { id: current.meta.id }, '删除...');
        if (done) {
          setCurrent(null);
          await refreshLibrary();
        }
      }

      async function ask() {
        if (!current || !question.trim() || askBusy) return;
        const targetId = current.meta.id;
        const q = question.trim();
        setQuestion('');
        setAskBusy(true);
        setError('');
        try {
          const job = await apiPost('jobs', { action: 'ask', id: targetId, question: q });
          const done = await pollJob(job.id);
          setCurrent((c) =>
            c && c.meta.id === targetId ? { ...c, chat: [...(c.chat || []), { q, a: done.result.text, citations: done.result.citations || [], at: new Date().toISOString() }] } : c
          );
        } catch (e) {
          setError('追问失败：' + (e.message || e));
          setQuestion(q);
        } finally {
          setAskBusy(false);
          setLogs([]);
        }
        setTab('ask');
      }

      return {
        openSettings,
        backFromSettings,
        runKbSearch,
        clearKbSearch,
        saveTagsFor,
        toggleFavorite,
        exportKnowledgePack,
        openVideo,
        pollJob,
        runJob,
        cancelJob,
        doLearn,
        doTabAction,
        doExport,
        doDelete,
        ask,
      };
    }

    /* ---------------- settings, QR login and storage actions ---------------- */
    function createSettingsActions(ctx) {
      const {
        settings,
        ytCookieText,
        qrTimer,
        qrTick,
        loadStatus,
        loadAccount,
        loadStorage,
        setQr,
        setQrLeft,
        setQrMsg,
        setYtTestBusy,
        setYtTestMsg,
        setSettings,
        setSettingsMsg,
        setYtCookieText,
        setStorageMsg,
      } = ctx;

      async function openBiliQr() {
        setQrMsg('正在生成二维码...');
        setQr(null);
        setQrLeft(0);
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        try {
          const r = await apiPost('bili-qr', {});
          if (!r || !r.key) {
            setQrMsg('生成二维码失败：' + ((r && r.error) || '没有拿到二维码'));
            return;
          }
          setQr(r);
          setQrLeft(180);
          setQrMsg('请用 B 站 App 扫码，并在手机上确认登录。二维码约 3 分钟有效。');
          qrTick.current = setInterval(() => setQrLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
          if (qrTimer.current) clearInterval(qrTimer.current);
          qrTimer.current = setInterval(async () => {
            try {
              const p = await apiPost('bili-qr-poll', { key: r.key });
              if (!p || p.ok === false) {
                setQrMsg('轮询失败：' + ((p && p.error) || '未知'));
                return;
              }
              if (p.state === 'waiting') {
                /* keep */
              } else if (p.state === 'scanned') {
                setQrMsg('已扫码，请在手机上确认登录...');
              } else if (p.state === 'expired') {
                setQrMsg('二维码已过期，请点击「刷新二维码」重新生成');
                clearInterval(qrTimer.current);
                qrTimer.current = null;
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                setQrLeft(0);
              } else if (p.state === 'ok') {
                clearInterval(qrTimer.current);
                qrTimer.current = null;
                setQrMsg('✅ 登录成功' + (p.userId ? '（UID ' + p.userId + '）' : '') + '，Cookie 已保存。');
                setQr(null);
                setQrLeft(0);
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                loadStatus();
                loadAccount();
              } else {
                setQrMsg('状态：' + (p.message || p.state));
              }
            } catch (e) {
              setQrMsg('轮询出错：' + (e.message || e));
            }
          }, 2000);
        } catch (e) {
          setQrMsg('生成二维码失败：' + (e.message || e));
        }
      }
      function closeBiliQr() {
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
        setYtTestMsg('正在测试 YouTube 连通性...');
        setYtTestBusy(true);
        try {
          const r = await apiPost('yt-test', { proxy: settings.youtubeProxy || '' });
          if (r.ok) setYtTestMsg('✅ YouTube 可访问（' + r.ms + ' ms）：' + (r.title || '').slice(0, 60));
          else setYtTestMsg('❌ YouTube 不可用：' + (r.message || '未知错误'));
        } catch (e) {
          setYtTestMsg('测试失败：' + (e.message || e));
        } finally {
          setYtTestBusy(false);
        }
      }

      async function ownBiliSave() {
        setSettingsMsg('');
        setQrMsg('');
        try {
          if (settings.cookie) {
            const r = await apiPost('bili-sessdata', { cookie: settings.cookie });
            setSettings((p) => ({ ...p, cookie: '' }));
            setSettingsMsg(r.verified ? '✅ SESSDATA 有效，已登录' + (r.uname ? '：' + r.uname : '') : 'SESSDATA 已保存（暂未校验成功，可能网络问题）');
          } else {
            setSettingsMsg('未填写 SESSDATA，无需保存');
          }
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg('保存失败：' + (e.message || e));
        }
      }
      async function ownYoutubeSave() {
        setSettingsMsg('');
        try {
          await apiPost('settings', { youtubeProxy: settings.youtubeProxy, youtubeMaxHeight: settings.youtubeMaxHeight });
          setSettingsMsg('YouTube 设置已保存');
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg('保存失败：' + (e.message || e));
        }
      }
      async function ownTranscribeSave() {
        setSettingsMsg('');
        try {
          await apiPost('settings', { asrModel: settings.asrModel, language: settings.language, keepMedia: settings.keepMedia });
          setSettingsMsg('转写设置已保存');
          loadStatus();
        } catch (e) {
          setSettingsMsg('保存失败：' + (e.message || e));
        }
      }
      async function biliLogout() {
        if (!window.confirm('退出 B 站登录并从 DSH 凭据库删除保存的登录凭据？')) return;
        try {
          await apiPost('bili-logout', {});
          setQr(null);
          setQrMsg('已退出 B 站登录');
          setSettings((p) => ({ ...p, cookie: '', hasCookie: false }));
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg('退出失败：' + (e.message || e));
        }
      }
      async function importYtCookies(content, sourceLabel) {
        if (!content || content.length < 20) {
          setSettingsMsg('cookies 内容太短');
          return;
        }
        try {
          await apiPost('youtube-cookies', { content });
          setSettingsMsg('✅ YouTube cookies 已' + sourceLabel + '（' + fmtBytes(content.length) + '）');
          setYtCookieText('');
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg('导入失败：' + (e.message || e));
        }
      }
      async function saveYtCookieText() {
        await importYtCookies(ytCookieText, '保存');
      }
      async function onPickYtCookieFile(e) {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          await importYtCookies(text, '导入文件 ' + f.name);
        } catch (err) {
          setSettingsMsg('读取文件失败：' + (err.message || err));
        }
        try {
          e.target.value = '';
        } catch (err) {}
      }
      async function clearYtCookies() {
        if (!window.confirm('清除 YouTube cookies？之后遇到机器人验证的视频将无法访问。')) return;
        try {
          const r = await apiPost('youtube-cookies', { clear: true });
          setSettingsMsg(r.deleted ? '已从 DSH 凭据库清除 YouTube cookies' : '未找到已保存的 YouTube cookies');
          setSettings((p) => ({ ...p, hasYoutubeCookies: false }));
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg('清除失败：' + (e.message || e));
        }
      }
      async function cleanStorage() {
        if (!window.confirm('清理临时文件？只会删除 .yt-test / .yt-tmp-* / .qr-render.json 等临时产物，不会碰资料库、模型、设置或 cookies。')) return;
        try {
          const r = await apiPost('storage/clean', {});
          setStorageMsg('已清理 ' + r.removed + ' 项，释放 ' + fmtBytes(r.freed));
          loadStorage();
        } catch (e) {
          setStorageMsg('清理失败：' + (e.message || e));
        }
      }
      async function openFolder(which) {
        try {
          const r = await apiPost('open-folder', { which });
          setStorageMsg('已打开：' + r.opened);
        } catch (e) {
          setStorageMsg('打开失败：' + (e.message || e));
        }
      }
      async function copyPath(p) {
        try {
          await navigator.clipboard.writeText(p || '');
          setStorageMsg('已复制路径');
        } catch (e) {
          setStorageMsg('复制失败：' + (e.message || e));
        }
      }

      return {
        openBiliQr,
        closeBiliQr,
        testYoutube,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        importYtCookies,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
      };
    }

    /* ---------------- study views (all data arrives via one props object) ---------------- */

    function viewOverview(props) {
      const { meta, busy, doDelete, doExport, doTabAction, favBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite } = props;
      if (!meta) return h('div', { className: 'vg-empty' }, '从左侧选择一个视频，或粘贴 B 站 / YouTube 链接开始学习');
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'vg-hero' },
          meta.cover ? h('img', { className: 'vg-cover', src: API + '/cover?id=' + encodeURIComponent(meta.id), alt: '封面', loading: 'lazy' }) : null,
          h(
            'div',
            { style: { minWidth: 0 } },
            h('h1', { className: 'vg-h1' }, meta.title),
            h(
              'div',
              { className: 'vg-meta' },
              h('span', null, 'UP：' + (meta.author || '未知')),
              h('span', null, '时长 ' + clock(meta.duration)),
              meta.pages > 1 ? h('span', null, 'P' + meta.page + ' / 共 ' + meta.pages + ' P') : null,
              h('span', null, '转写：' + (meta.transcriptSource || '未转写') + '（' + (meta.transcriptChars || 0) + ' 字）')
            ),
            h(
              'div',
              { className: 'vg-chips' },
              meta.summary ? h('span', { className: 'vg-chip' }, '✓ AI 总结') : null,
              meta.notes ? h('span', { className: 'vg-chip' }, '✓ 知识点') : null,
              meta.cardCount ? h('span', { className: 'vg-chip' }, '✓ ' + meta.cardCount + ' 张闪卡') : null
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('a', { className: 'vg-btn vg-btn-sm', href: meta.url, target: '_blank', rel: 'noreferrer', style: { textDecoration: 'none' } }, '打开原片'),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doExport }, '导出 Markdown'),
              h(
                'button',
                { className: 'vg-btn vg-btn-sm', onClick: toggleFavorite, disabled: favBusy, 'aria-pressed': Boolean(meta.favorite) },
                meta.favorite ? '★ 已收藏' : '☆ 收藏'
              ),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: () => doTabAction('summary') }, '重做总结'),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doDelete, style: { color: '#e08a8a' } }, '删除')
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('span', { className: 'vg-muted' }, '标签：'),
              (meta.tags || []).map((t) => h('span', { key: t, className: 'vg-tag on' }, '#' + t)),
              h('input', {
                className: 'vg-input',
                style: { maxWidth: 240, padding: '4px 8px', fontSize: 11 },
                placeholder: '逗号分隔，回车保存…',
                value: tagEdit,
                'aria-label': '编辑标签',
                onChange: (e) => setTagEdit(e.target.value),
                onKeyDown: async (e) => {
                  if (e.key === 'Enter') {
                    if (await saveTagsFor(meta.id, tagEdit)) setTagEdit('');
                  }
                },
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'vg-btn vg-btn-sm',
                  onClick: async () => {
                    if (await saveTagsFor(meta.id, tagEdit)) setTagEdit('');
                  },
                },
                '保存标签'
              )
            )
          )
        ),
        meta.desc ? h('div', { className: 'vg-card', style: { fontSize: 12, opacity: 0.75, whiteSpace: 'pre-wrap' } }, meta.desc.slice(0, 500)) : null,
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '开始学习'),
          h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '一条龙生成：AI 总结 → 知识点笔记 → 思维导图 → 闪卡 → 自测题。也可以单独生成。'),
          h(
            'div',
            { className: 'vg-row' },
            h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, 'AI 总结'),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('notes') }, '知识点'),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('cards') }, '闪卡'),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('quiz') }, '自测题')
          )
        ),
        h('div', { className: 'vg-meta', style: { marginTop: 12 } }, h('span', null, '文件目录：' + (meta.files?.mp4 || meta.files?.audio || '（未保存媒体）')))
      );
    }

    function viewSummary(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      if (!current.summary?.text)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有 AI 总结。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, '生成 AI 总结')
        );
      return h('div', { className: 'vg-doc vg-summary' }, h(Markdown, { text: current.summary.text, meta }));
    }

    function viewNotes(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const n = current.notes;
      if (!n)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有知识点笔记。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, '提取知识点')
        );
      const ts = (sec, title) => h('span', { className: 'vg-ts', title: title || '', onClick: () => openAt(meta, sec) }, '[' + clock(sec) + ']');
      const chapterEls = (n.chapters || []).map((c, i) => {
        const points = (c.points || []).map((p, j) =>
          h(
            'li',
            { key: j },
            h('strong', null, p.title),
            '：',
            renderInline(p.detail, meta),
            (p.evidence || []).map((e, k) => h('span', { key: k, className: 'vg-ts', title: e.quote, onClick: () => openAt(meta, e.t) }, '[' + clock(e.t) + ']'))
          )
        );
        return h(
          'div',
          { key: i, style: { marginTop: 16 } },
          h('h3', null, ts(c.start), ' ' + c.title),
          c.summary ? h('p', { style: { opacity: 0.8 } }, c.summary) : null,
          h('ul', null, points)
        );
      });
      const concepts = (n.concepts || []).length
        ? h(
            'div',
            null,
            h('h2', null, '关键概念'),
            h(
              'ul',
              null,
              n.concepts.map((c, i) => h('li', { key: i }, h('strong', null, c.term), '：', c.meaning, ' ', ts(c.t)))
            )
          )
        : null;
      const formulas = (n.formulas || []).length
        ? h(
            'div',
            null,
            h('h2', null, '关键数字 / 公式 / 参数'),
            h(
              'ul',
              null,
              n.formulas.map((f, i) => h('li', { key: i }, h('strong', null, f.name), '：', f.value, f.note ? '（' + f.note + '）' : '', ' ', ts(f.t)))
            )
          )
        : null;
      const tips = (n.tips || []).length
        ? h(
            'div',
            null,
            h('h2', null, '易错点与提醒'),
            h(
              'ul',
              null,
              n.tips.map((t, i) => h('li', { key: i }, t))
            )
          )
        : null;
      const takeaways = (n.takeaways || []).length
        ? h(
            'div',
            null,
            h('h2', null, '核心收获'),
            h(
              'ul',
              null,
              n.takeaways.map((t, i) => h('li', { key: i }, t))
            )
          )
        : null;
      return h('div', { className: 'vg-doc' }, h('h2', null, n.title || meta.title), h('p', null, n.overview), chapterEls, concepts, formulas, tips, takeaways);
    }

    function viewMindmap(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const n = current.notes;
      if (!n || !(n.chapters || []).length)
        return h(
          'div',
          { className: 'vg-empty' },
          '思维导图由知识点笔记自动生成。先提取知识点。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, '提取知识点')
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '点击时间戳可跳回原片对应位置'),
        h(
          'div',
          { className: 'vg-map' },
          h('div', { className: 'vg-map-root' }, '🎯 ' + (n.title || '视频知识结构')),
          (n.chapters || []).map((c, i) =>
            h(
              'div',
              { key: i, className: 'vg-map-branch' },
              h('div', { className: 'vg-map-node' }, h('span', { className: 'vg-ts', onClick: () => openAt(meta, c.start) }, clock(c.start)), h('strong', null, c.title)),
              (c.points || []).map((p, j) =>
                h(
                  'div',
                  { key: j, className: 'vg-map-branch vg-map-leaf' },
                  h('span', { className: 'vg-ts', onClick: () => openAt(meta, p.evidence?.[0]?.t || c.start) }, clock(p.evidence?.[0]?.t || c.start)),
                  ' ' + p.title
                )
              )
            )
          )
        )
      );
    }

    function viewCards(props) {
      const { current, meta, busy, doTabAction, flashOpen, setFlashOpen } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const cards = current.cards || [];
      if (!cards.length)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有复习闪卡。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('cards') }, '生成闪卡')
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 6 } }, '共 ' + cards.length + ' 张 · 点击卡片翻面，先自己回忆答案再对照'),
        cards.map((c, i) =>
          h(
            'div',
            {
              key: i,
              className: 'vg-flash',
              role: 'button',
              tabIndex: 0,
              onClick: () => setFlashOpen((o) => ({ ...o, [i]: !o[i] })),
              onKeyDown: (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setFlashOpen((o) => ({ ...o, [i]: !o[i] }));
                }
              },
            },
            h('div', { className: 'vg-flash-q' }, i + 1 + '. ' + c.q),
            flashOpen[i]
              ? h(
                  'div',
                  { className: 'vg-flash-a' },
                  c.a,
                  c.t
                    ? h(
                        'div',
                        { style: { marginTop: 6 } },
                        h(
                          'span',
                          {
                            className: 'vg-ts',
                            onClick: (e) => {
                              e.stopPropagation();
                              openAt(meta, c.t);
                            },
                          },
                          '[' + clock(c.t) + '] 回看'
                        )
                      )
                    : null
                )
              : h('div', { className: 'vg-flash-tip' }, '点击显示答案' + (c.tag ? ' · ' + c.tag : ''))
          )
        )
      );
    }

    function viewQuiz(props) {
      const { current, meta, busy, doTabAction, quizShow, setQuizShow } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const quiz = current.quiz || [];
      if (!quiz.length)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有自测题。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('quiz') }, '生成自测题')
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '共 ' + quiz.length + ' 题 · 点击题目下方按钮查看答案和解析'),
        quiz.map((q, i) =>
          h(
            'div',
            { key: i, className: 'vg-card' },
            h('div', { style: { fontWeight: 600, marginBottom: 6 } }, i + 1 + '. ' + q.q),
            (q.options || []).map((o, j) => {
              const letter = String.fromCharCode(65 + j);
              const raw = String(o);
              const shown = raw.replace(/^[A-Z][.、)．]\s*/, '');
              const isAns = q.answer === letter || q.answer === raw || q.answer === shown;
              return h('div', { key: j, className: 'vg-opt' + (quizShow[i] && isAns ? ' ok' : '') }, letter + '. ' + shown);
            }),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h(
                'button',
                { className: 'vg-btn vg-btn-sm', onClick: () => setQuizShow((s) => ({ ...s, [i]: s[i] ? '' : q.answer || 'show' })) },
                quizShow[i] ? '收起答案' : '看答案'
              ),
              q.t ? h('span', { className: 'vg-ts', onClick: () => openAt(meta, q.t) }, '[' + clock(q.t) + ']') : null
            ),
            quizShow[i]
              ? h(
                  'div',
                  { style: { marginTop: 8, fontSize: 13, lineHeight: 1.7 } },
                  h('div', null, h('strong', null, '答案：'), q.answer),
                  q.explain ? h('div', null, h('strong', null, '解析：'), q.explain) : null
                )
              : null
          )
        )
      );
    }

    function viewTranscript(props) {
      const { current, meta } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const segs = current.transcript?.segments || [];
      if (!segs.length) return h('div', { className: 'vg-empty' }, '还没有转写稿。先运行「仅转写」。');
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '来源：' + (meta.transcriptSource || '') + ' · ' + segs.length + ' 段 · 点击时间戳跳回原片'),
        segs.map((s, i) =>
          h(
            'div',
            { key: i, style: { display: 'flex', gap: 10, margin: '5px 0', alignItems: 'baseline' } },
            h('span', { className: 'vg-ts', style: { flex: 'none' }, onClick: () => openAt(meta, s.start) }, clock(s.start)),
            h('span', { style: { flex: 1 } }, s.text)
          )
        )
      );
    }

    function viewAsk(props) {
      const { current, meta, question, setQuestion, ask, askBusy } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const chat = current.chat || [];
      return h(
        'div',
        { className: 'vg-chat' },
        h('div', { className: 'vg-muted' }, '基于视频转写稿回答，会先检索最相关的片段，引用时间戳可点击回看。'),
        chat.length
          ? chat.map((c, i) =>
              h(
                'div',
                { key: i },
                h('div', { className: 'vg-q' }, c.q),
                h('div', { className: 'vg-a' }, c.a),
                c.citations?.length
                  ? h(
                      'details',
                      { style: { fontSize: 11, opacity: 0.65, marginBottom: 8 } },
                      h('summary', null, '依据片段（' + c.citations.length + '）'),
                      c.citations.map((ct, j) => h('div', { key: j }, h('span', { className: 'vg-ts', onClick: () => openAt(meta, ct.t) }, '[' + clock(ct.t) + ']'), ' ' + ct.text))
                    )
                  : null
              )
            )
          : h('div', { className: 'vg-empty', style: { padding: '30px 0' } }, '试着问：视频的核心观点是什么？ / 作者提到的步骤有哪些？ / 某个概念是什么意思？'),
        h(
          'div',
          { className: 'vg-askbar' },
          h('input', {
            className: 'vg-input',
            placeholder: '针对这个视频提问...',
            value: question,
            onChange: (e) => setQuestion(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Enter') ask();
            },
            disabled: askBusy,
          }),
          h('button', { className: 'vg-btn vg-btn-primary', onClick: ask, disabled: askBusy || !question.trim() }, askBusy ? '思考中...' : '提问')
        )
      );
    }

    function viewProgress(props) {
      const { busy, error, activeJobId, cancelJob, logs, current, setTab } = props;
      const running = Boolean(busy);
      return h(
        'div',
        { className: 'vg-doc', style: { paddingTop: 10 } },
        h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 10 } }, busy || (error ? '任务未完成' : '当前没有运行中的任务')),
        error && !busy ? h('div', { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } }, error) : null,
        running && activeJobId
          ? h('div', { className: 'vg-row', style: { marginBottom: 8 } }, h('button', { type: 'button', className: 'vg-btn', onClick: cancelJob }, '取消任务'))
          : null,
        h('div', { className: 'vg-muted' }, '首次转写需要下载 Whisper 模型，可能较慢；可以在下方看到实时日志。'),
        h('div', { className: 'vg-log' }, (logs.length ? logs : ['等待日志...']).join('\n')),
        !running && current
          ? h('div', { className: 'vg-row', style: { marginTop: 12 } }, h('button', { type: 'button', className: 'vg-btn', onClick: () => setTab('overview') }, '← 回到概览'))
          : null
      );
    }

    function partialBanner(props) {
      const { partial, current, doTabAction, setPartial } = props;
      if (!partial || !current || partial.id !== current.meta.id) return null;
      return h(
        'div',
        { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } },
        '部分内容没有生成成功：' + partial.fails.map((f) => f.label).join('、') + '。 ',
        h(
          'button',
          {
            type: 'button',
            className: 'vg-btn vg-btn-sm',
            onClick: async () => {
              for (const f of partial.fails) {
                const action = f.key.replace('Error', '');
                await doTabAction(action);
              }
              setPartial(null);
            },
          },
          '重试失败项'
        ),
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => setPartial(null) }, '关闭')
      );
    }

    /* ---------------- settings chrome: tab bar, heading, account status card ---------------- */
    function settingsTabSub(k, props) {
      const { account, settings, status, storage } = props;
      const acc = status?.account;
      if (k === 'bili') return acc?.bilibili?.loggedIn ? '已登录' : '未登录';
      if (k === 'youtube') {
        const c = account?.youtube?.cookies;
        return c?.configured ? '已配置' : '未配置';
      }
      if (k === 'transcribe') return '共享 · ' + (settings.asrModel || 'small');
      if (k === 'storage') return storage ? fmtBytes(storage.totalBytes) : '—';
      return '';
    }

    function settingsTabBar(props) {
      const { settingsTab, status, account, storage, settings, loadAccount, loadStorage, setSettingsTab, setSettingsMsg } = props;
      function switchSettingsTab(k) {
        setSettingsTab(k);
        setSettingsMsg('');
        if (k === 'bili' || k === 'youtube') loadAccount();
        if (k === 'storage') loadStorage();
      }
      return h(
        'div',
        { className: 'vg-subtabs', role: 'tablist', 'aria-label': '设置分类' },
        SETTINGS_TABS.map(([k, l]) =>
          h(
            'button',
            {
              key: k,
              type: 'button',
              role: 'tab',
              'aria-selected': settingsTab === k,
              className: 'vg-subtab' + (settingsTab === k ? ' on' : ''),
              onClick: () => switchSettingsTab(k),
              onKeyDown: (ev) => {
                if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
                const idx = SETTINGS_TABS.findIndex(([kk]) => kk === settingsTab);
                const next = SETTINGS_TABS[(idx + (ev.key === 'ArrowRight' ? 1 : SETTINGS_TABS.length - 1)) % SETTINGS_TABS.length][0];
                switchSettingsTab(next);
              },
            },
            h('span', null, l),
            h('span', { className: 'vg-subtab-sub' }, ' · ' + settingsTabSub(k, { account, settings, status, storage }))
          )
        )
      );
    }

    function settingsHead() {
      return h(
        'div',
        { className: 'vg-sec-head' },
        h('h2', { className: 'vg-sec-title' }, '设置'),
        h('div', { className: 'vg-muted' }, '所有配置和登录凭据只保存在本机；B 站与 YouTube 分开配置，转写与存储为跨平台共享项。')
      );
    }

    function accountCard(props) {
      const { kind, account, loadAccount } = props;
      const acc = account?.[kind];
      let on = false,
        title = '',
        sub = '';
      if (kind === 'bilibili') {
        on = Boolean(acc && acc.loggedIn);
        title = on ? '已登录：' + (acc.uname || 'UID ' + acc.mid) + (acc.level != null ? ' · Lv' + acc.level : '') : '未登录 B 站';
        sub = on ? '登录态保存在 DSH 凭据库中（仅本机使用），用于需要登录的字幕 / 清晰度，不进入导出。' : '不登录也能学习公开视频；登录后可获取部分仅登录可见的字幕与更高画质。';
      } else {
        on = Boolean(acc && acc.cookies && acc.cookies.configured);
        title = on ? '已配置 YouTube cookies' : '未配置 YouTube cookies';
        sub = on
          ? 'cookies 保存在 DSH 凭据库中（' + fmtBytes(acc.cookies.bytes) + '），仅本机使用，不会上传；yt-dlp 调用时写入临时文件并在结束后删除。'
          : '未登录时多数公开视频可正常下载；若遇到「确认不是机器人」再导入 cookies.txt。';
      }
      return h(
        'div',
        { className: 'vg-status-card' + (on ? ' ok' : '') },
        h('span', { className: 'vg-dot', 'aria-hidden': 'true' }),
        h(
          'div',
          { style: { flex: 1, minWidth: 0 } },
          h('div', { className: 'vg-status-title' }, title),
          h('div', { className: 'vg-muted', style: { lineHeight: 1.6, marginTop: 2 } }, sub)
        ),
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: loadAccount }, '刷新')
      );
    }

    function settingsBili(props) {
      const { account, loadAccount, qr, qrMsg, qrLeft, settings, settingsMsg, setSettings, openBiliQr, closeBiliQr, ownBiliSave, biliLogout } = props;
      const acc = account?.bilibili;
      const loggedIn = Boolean(acc && acc.loggedIn);
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': 'B 站设置' },
        h(accountCard, { kind: 'bilibili', account, loadAccount }),
        h(
          'div',
          { className: 'vg-row', style: { marginTop: 12 } },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: openBiliQr }, qr ? '刷新二维码' : '扫码登录 B 站'),
          qr ? h('button', { type: 'button', className: 'vg-btn', onClick: closeBiliQr }, '关闭二维码') : null,
          loggedIn || settings.hasCookie ? h('button', { type: 'button', className: 'vg-btn', onClick: biliLogout }, loggedIn ? '退出登录' : '清除失效登录') : null
        ),
        qr
          ? h(
              'div',
              {
                className: 'vg-qr-box',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': 'B 站扫码登录',
                tabIndex: -1,
                onKeyDown: (ev) => {
                  if (ev.key === 'Escape') closeBiliQr();
                },
              },
              qr.dataUrl
                ? h('img', { className: 'vg-qr-img', src: qr.dataUrl, alt: 'B站登录二维码', width: 200, height: 200 })
                : qr.url
                  ? h('div', { className: 'vg-hint' }, '二维码图片生成失败。请复制此链接到 B 站 App 打开：' + qr.url)
                  : null,
              h(
                'div',
                { style: { flex: 1, minWidth: 180 } },
                h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '用 B 站手机 App 扫码并确认登录'),
                h('div', { className: 'vg-hint', 'aria-live': 'polite' }, qrMsg || '二维码约 3 分钟有效。'),
                qrLeft > 0 ? h('div', { className: 'vg-hint' }, '剩余 ' + Math.floor(qrLeft / 60) + ' 分 ' + (qrLeft % 60) + ' 秒') : null,
                h('div', { className: 'vg-hint' }, '扫码登录只获取 SESSDATA 等登录 Cookie，保存在 DSH 凭据库（仅本机）。建议使用 B 站小号。按 Esc 关闭。')
              )
            )
          : qrMsg
            ? h('div', { className: 'vg-hint', style: { margin: '8px 0' }, 'aria-live': 'polite' }, qrMsg)
            : null,
        h('div', { className: 'vg-sep' }),
        h(
          'details',
          { className: 'vg-details' },
          h('summary', null, '手动填写 SESSDATA（可选，扫码登录的降级方式）'),
          h(
            'div',
            { className: 'vg-field', style: { marginTop: 8 } },
            h('label', { htmlFor: 'vg-bili-cookie' }, '只粘贴 SESSDATA 一个值，不要粘贴整段 Cookie'),
            h('input', {
              id: 'vg-bili-cookie',
              type: 'password',
              autoComplete: 'off',
              spellCheck: false,
              className: 'vg-input',
              placeholder: settings.hasCookie ? '已保存（留空表示不修改）' : 'SESSDATA=... 或 SESSDATA 的值',
              value: settings.cookie,
              onChange: (e) => setSettings((s) => ({ ...s, cookie: e.target.value })),
            }),
            h('div', { className: 'vg-hint' }, '获取方式：浏览器登录 B 站 → 开发者工具 → Application → Cookies → 复制 SESSDATA。只保存这一个值，不会上传。')
          )
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownBiliSave }, '保存 B 站设置'),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }

    function settingsYoutube(props) {
      const {
        status,
        settings,
        settingsMsg,
        setSettings,
        account,
        loadAccount,
        authedYt,
        ytFileRef,
        ytCookieText,
        setYtCookieText,
        ytTestBusy,
        ytTestMsg,
        testYoutube,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        ownYoutubeSave,
      } = props;
      const envYt = status?.env?.youtube || {};
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': 'YouTube 设置' },
        h(accountCard, { kind: 'youtube', account, loadAccount }),
        h(
          'div',
          { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } },
          '为什么 YouTube 没有二维码登录？YouTube 不提供类似 B 站 passport 的本地扫码接口，Google 登录还有风控；这里改为导入浏览器导出的 cookies.txt（Netscape 格式）。'
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '方式 1：导入 cookies.txt 文件'),
          h(
            'div',
            { className: 'vg-row' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-btn',
                onClick: () => {
                  if (ytFileRef.current) ytFileRef.current.click();
                },
              },
              '选择 cookies.txt 并导入'
            ),
            h('input', { ref: ytFileRef, type: 'file', accept: '.txt,text/plain', style: { display: 'none' }, onChange: onPickYtCookieFile }),
            h('span', { className: 'vg-hint' }, '文件内容只保存到 DSH 凭据库（本机），不上传。')
          ),
          h('div', { className: 'vg-hint' }, '导出方式：浏览器安装「Get cookies.txt LOCALLY」等扩展 → 打开 youtube.com 并登录 → 导出当前站点 cookies.txt。建议使用 Google 小号。')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-cookie-text' }, '方式 2：直接粘贴 cookies.txt 全文'),
          h('textarea', {
            id: 'vg-yt-cookie-text',
            className: 'vg-textarea',
            rows: 4,
            placeholder: '# Netscape HTTP Cookie File ...',
            value: ytCookieText,
            onChange: (e) => setYtCookieText(e.target.value),
          }),
          h(
            'div',
            { className: 'vg-row' },
            h('button', { type: 'button', className: 'vg-btn', disabled: !ytCookieText.trim(), onClick: saveYtCookieText }, '保存粘贴的 cookies'),
            authedYt ? h('button', { type: 'button', className: 'vg-btn', onClick: clearYtCookies }, '清除 YouTube cookies') : null
          )
        ),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-proxy' }, '代理地址（可选）'),
          h('input', {
            id: 'vg-yt-proxy',
            className: 'vg-input',
            placeholder: '留空自动探测（本机 127.0.0.1:7890 等）；也可填 http://127.0.0.1:7890',
            value: settings.youtubeProxy || '',
            onChange: (e) => setSettings((s) => ({ ...s, youtubeProxy: e.target.value })),
          }),
          h(
            'div',
            { className: 'vg-hint' },
            envYt.proxy ? '当前生效：' + envYt.proxy + (envYt.proxyConfigured ? '（手动配置）' : '（自动探测）') : '未探测到可用代理，可手动填写。'
          ),
          h(
            'div',
            { className: 'vg-row', style: { marginTop: 8 } },
            h('button', { type: 'button', className: 'vg-btn', onClick: testYoutube, disabled: ytTestBusy }, ytTestBusy ? '测试中...' : '测试 YouTube 连通性'),
            ytTestMsg ? h('span', { className: 'vg-muted', role: 'status' }, ytTestMsg) : null
          )
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '下载画质（仅影响 mp4，不影响字幕与转写）'),
          h(
            'div',
            { className: 'vg-seg' },
            [360, 480, 720, 1080].map((hgt) =>
              h(
                'button',
                {
                  key: hgt,
                  type: 'button',
                  className: 'vg-seg-btn' + ((settings.youtubeMaxHeight || 720) === hgt ? ' on' : ''),
                  onClick: () => setSettings((s) => ({ ...s, youtubeMaxHeight: hgt })),
                },
                hgt + 'p'
              )
            )
          )
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownYoutubeSave }, '保存 YouTube 设置'),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }

    function settingsTranscribe(props) {
      const { status, settings, settingsMsg, setSettings, ownTranscribeSave } = props;
      const m = status?.model;
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': '转写与模型设置' },
        h('div', { className: 'vg-hint' }, '以下设置对 B 站和 YouTube 都生效。'),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '语音转写模型（sherpa-onnx Whisper，本机 CPU）'),
          h(
            'div',
            { className: 'vg-seg' },
            ['base', 'small', 'medium'].map((mm) =>
              h(
                'button',
                { key: mm, type: 'button', className: 'vg-seg-btn' + (settings.asrModel === mm ? ' on' : ''), onClick: () => setSettings((s) => ({ ...s, asrModel: mm })) },
                mm
              )
            )
          ),
          h('div', { className: 'vg-hint' }, '只在视频没有可用字幕时才会用到。base 最快、精度一般；small 推荐；medium 更准但更慢。')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '字幕与转写语言偏好'),
          h(
            'div',
            { className: 'vg-seg' },
            [
              ['zh', '中文'],
              ['en', 'English'],
              ['auto', '自动'],
            ].map(([v, l]) =>
              h(
                'button',
                { key: v, type: 'button', className: 'vg-seg-btn' + (settings.language === v ? ' on' : ''), onClick: () => setSettings((s) => ({ ...s, language: v })) },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, '优先匹配的字幕语言；无字幕时作为 Whisper 语言提示。YouTube 无中文字幕且设为中文时会自动检测语言，避免英文音频被强行转成中文。')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '保存视频和音频'),
          h(
            'div',
            { className: 'vg-seg' },
            [
              [true, '保留 mp4 + m4a'],
              [false, '只保留音频'],
            ].map(([v, l]) =>
              h(
                'button',
                {
                  key: String(v),
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.keepMedia === v ? ' on' : ''),
                  onClick: () => setSettings((s) => ({ ...s, keepMedia: v })),
                },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, '保留 mp4 会占用更多磁盘空间（每个视频约 10–100 MB）。')
        ),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '当前 AI 模型'),
          h('div', { className: 'vg-muted' }, m ? 'DSH 默认模型：' + m.provider + ' / ' + m.model : '未选择默认模型（在 DSH 设置里选择）'),
          h('div', { className: 'vg-hint' }, '总结、知识点、思维导图、闪卡、自测、追问都会使用这个模型；转写与下载不消耗模型 token。')
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownTranscribeSave }, '保存转写设置'),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }

    function settingsStorage(props) {
      const { status, storage, storageMsg, loadStatus, loadStorage, setStorageMsg, cleanStorage, openFolder, copyPath } = props;
      const st = storage;
      const env = status?.env || {};
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': '存储与依赖' },
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '数据目录'),
          h('div', { className: 'vg-kv' }, h('code', { className: 'vg-path' }, (st && st.dataRoot) || env.dataRoot || '~/.dsh/vidglean')),
          h('div', { className: 'vg-hint' }, '插件所有数据都在这个目录（可用环境变量 VIDGLEAN_HOME 覆盖）。')
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('dataRoot') }, '打开数据目录'),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('library') }, '打开资料库目录'),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => copyPath(st && st.dataRoot) }, '复制路径'),
          h('button', { type: 'button', className: 'vg-btn', onClick: loadStorage }, '刷新统计'),
          h(
            'button',
            {
              type: 'button',
              className: 'vg-btn',
              onClick: () => {
                loadStatus({ fresh: true });
                loadStorage();
                setStorageMsg('已重新检测依赖');
              },
            },
            '重新检测依赖'
          ),
          h('button', { type: 'button', className: 'vg-btn', onClick: cleanStorage }, '清理临时文件'),
          storageMsg ? h('span', { className: 'vg-muted', role: 'status' }, storageMsg) : null
        ),
        st
          ? h(
              'div',
              { className: 'vg-card' },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '占用空间 · 合计 ' + fmtBytes(st.totalBytes)),
              ['library', 'models', 'venv', 'exports', 'bin'].map((k) => {
                if (!st.parts || !st.parts[k]) return null;
                return h(
                  'div',
                  { key: k, className: 'vg-storage-row' },
                  h(
                    'span',
                    { className: 'vg-storage-name' },
                    { library: '资料库 library', models: 'Whisper 模型 models', venv: '旧版 Python 环境 venv（可删）', exports: '导出 exports', bin: '工具 bin' }[k] || k
                  ),
                  h('span', { className: 'vg-muted' }, st.parts[k].files + ' 个文件 · ' + fmtBytes(st.parts[k].bytes))
                );
              }),
              h(
                'div',
                { className: 'vg-hint', style: { marginTop: 6 } },
                '资料库中有 ' +
                  (st.libraryCount || 0) +
                  ' 个视频；配置文件 ' +
                  (st.settingsFile || '') +
                  (st.settingsExists ? '（' + fmtBytes(st.settingsBytes) + '）' : '（尚未创建，使用默认值）') +
                  '。'
              )
            )
          : h('div', { className: 'vg-muted' }, '正在读取存储信息...'),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '目录结构'),
          h(
            'div',
            { className: 'vg-mono-lines' },
            h('div', null, '（当前数据根）settings.json — 非敏感设置；登录 Cookie 已移至 DSH 凭据库（~/.dsh/.credentials.yaml）'),
            h('div', null, 'library/<视频ID>/ — meta.json / transcript.json / summary.json / notes.json / cards.json / quiz.json / notes.md / audio.m4a / video.mp4 / cover.webp'),
            h('div', null, 'DSH 凭据库 — dsh-vidglean/bilibili 与 dsh-vidglean/youtube-cookies 两条记录；yt-dlp 调用期间才写临时文件'),
            h('div', null, 'models/ — sherpa-onnx Whisper ONNX 模型（约 360 MB）与 Silero VAD'),
            h('div', null, 'bin/ — 独立 yt-dlp 二进制（首次使用自动下载，约 23 MB）'),
            h('div', null, 'venv/ — 旧版 Python 环境（已不再使用，可删除）'),
            h('div', null, 'exports/ — 任务结果 JSON 快照'),
            h('div', { className: 'vg-hint' }, '上方「数据目录」显示真实路径；如要迁移数据目录，退出 DSH 后移动整个目录并设置 VIDGLEAN_HOME。')
          )
        ),
        h('div', { className: 'vg-sep' }),
        h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '本机依赖自检'),
        env && Object.keys(env).length
          ? h(
              'div',
              { className: 'vg-dep-list' },
              h('div', null, (env.ffmpeg?.ok ? '✅' : '❌') + ' FFmpeg：' + (env.ffmpeg?.version || env.ffmpeg?.bin || '未安装')),
              h(
                'div',
                null,
                (env.asr?.ok ? '✅' : '❌') +
                  ' 本地转写（sherpa-onnx Whisper）：' +
                  (env.asr?.ok ? '已就绪（' + env.asr.model + '）' : env.asr?.native === false ? '缺少 sherpa-onnx-node 原生模块' : '模型未下载（首次转写自动下载 ~360 MB）')
              ),
              h('div', null, (env.ytDlp?.ok ? '✅' : '❌') + ' yt-dlp：' + (env.ytDlp?.ok ? env.ytDlp.version : '未下载（首次使用自动下载 ~23 MB）')),
              h('div', null, (env.qrcode?.ok ? '✅' : '❌') + ' 二维码渲染：内置 uqr（纯 JS，零额外依赖）'),
              h('div', null, (env.youtube?.proxy ? '✅' : '⚠️') + ' YouTube 代理：' + (env.youtube?.proxy || '未探测到')),
              h('div', null, (env.cookie ? '✅' : 'ℹ️') + ' B 站登录：' + (env.cookie ? '已配置 Cookie' : '未登录（公开视频可学习）')),
              h('div', null, (env.youtube?.cookies ? '✅' : 'ℹ️') + ' YouTube cookies：' + (env.youtube?.cookies ? '已配置' : '未配置')),
              h('div', null, (status?.model ? '✅' : '⚠️') + ' 当前模型：' + (status?.model ? status.model.provider + ' / ' + status.model.model : '未选择默认模型')),
              h('div', { style: { opacity: 0.55, marginTop: 6 } }, '数据目录：' + (env.dataRoot || '') + ' · 插件 v' + (status?.version || '?'))
            )
          : h('div', { className: 'vg-muted' }, '检查中...'),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '关于本插件'),
          h('div', { className: 'vg-muted', style: { lineHeight: 1.8 } }, '观笺 · VidGlean v' + (status?.version || '?') + ' · DSH 原生插件 · 多平台视频学习与知识库'),
          h(
            'div',
            { className: 'vg-hint' },
            '依赖：DSH 宿主 + FFmpeg；npm 运行期依赖仅 uqr · sherpa-onnx-node · https-proxy-agent；yt-dlp 独立二进制与 Whisper ONNX 模型首次使用时自动下载。define-tool 来自官方 @deepseek-ai/dsh-tools peer 依赖（MIT）。'
          ),
          h('div', { className: 'vg-hint' }, '文档：README.md（使用）、docs/ARCHITECTURE.md（架构）、docs/PROVENANCE.md（出处）、CHANGELOG.md（变更）。')
        )
      );
    }

    /* ---------------- settings dispatcher ---------------- */
    function viewSettings(props) {
      const { settingsTab } = props;
      return h(
        'div',
        { className: 'vg-settings' },
        h(settingsHead),
        h(settingsTabBar, {
          settingsTab,
          status: props.status,
          account: props.account,
          storage: props.storage,
          settings: props.settings,
          loadAccount: props.loadAccount,
          loadStorage: props.loadStorage,
          setSettingsTab: props.setSettingsTab,
          setSettingsMsg: props.setSettingsMsg,
        }),
        settingsTab === 'bili'
          ? h(settingsBili, props)
          : settingsTab === 'youtube'
            ? h(settingsYoutube, props)
            : settingsTab === 'transcribe'
              ? h(settingsTranscribe, props)
              : h(settingsStorage, props)
      );
    }

    /* ---------------- header and library sidebar ---------------- */
    function appHeader(props) {
      const { status, tab, url, busy, error, packMsg, packBusy, setUrl, setError, setSettingsTab, setTab, openSettings, backFromSettings, doLearn, exportKnowledgePack } = props;
      return h(
        'div',
        { className: 'vg-head' },
        h(
          'div',
          { className: 'vg-head-top' },
          h(
            'div',
            null,
            h('h1', { className: 'vg-title' }, '观笺', h('span', { className: 'vg-ver' }, 'v' + (status?.version || '?'))),
            h('div', { className: 'vg-sub' }, 'B 站 / YouTube · 视频音频下载 · 字幕或本机语音转写 · AI 总结 · 知识点 · 思维导图 · 闪卡 · 自测 · 带时间戳追问')
          ),
          h(
            'div',
            { className: 'vg-pills' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.bilibili?.loggedIn ? ' ok' : ''),
                title: '打开 B 站登录设置',
                onClick: () => {
                  setSettingsTab('bili');
                  openSettings();
                },
              },
              '● B 站：' + (status?.account?.bilibili?.title || '未登录')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.youtube?.cookiesOk ? ' ok' : ''),
                title: '打开 YouTube 设置',
                onClick: () => {
                  setSettingsTab('youtube');
                  openSettings();
                },
              },
              '● YouTube：' + (status?.account?.youtube?.title || '未配置 cookies')
            )
          )
        ),
        tab === 'settings'
          ? h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('button', { type: 'button', className: 'vg-btn', onClick: backFromSettings, style: { display: 'inline' } }, '← 返回资料库'),
              h('span', { className: 'vg-muted' }, '设置仅影响新任务；正在运行的任务继续用开始时的配置。')
            )
          : h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('input', {
                className: 'vg-input',
                placeholder: '粘贴 B 站 / YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED 等）...',
                value: url,
                onChange: (e) => setUrl(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && !busy) doLearn(false);
                },
                disabled: !!busy,
              }),
              h('button', { className: 'vg-btn vg-btn-primary', onClick: () => doLearn(false), disabled: !!busy }, busy ? '处理中...' : '一键学习'),
              h('button', { className: 'vg-btn', onClick: () => doLearn(true), disabled: !!busy, title: '只下载/转写，不调用模型' }, '仅转写'),
              h('button', { className: 'vg-btn', onClick: openSettings, 'aria-label': '打开设置' }, '⚙ 设置'),
              h(
                'button',
                { type: 'button', className: 'vg-btn', onClick: exportKnowledgePack, disabled: packBusy, title: '导出只读知识包（文本 + manifest，不含媒体/Cookie）' },
                packBusy ? '打包中…' : '导出知识包'
              )
            ),
        packMsg ? h('div', { className: 'vg-banner', role: 'status' }, packMsg) : null,
        error
          ? h('div', { className: 'vg-banner err', role: 'alert' }, error, ' ', h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setError('') }, '关闭'))
          : null,
        busy
          ? h(
              'div',
              { className: 'vg-banner' },
              '⏳ ' + busy + '  点击这里查看实时日志',
              ' ',
              h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setTab('progress') }, '查看')
            )
          : null
      );
    }

    function libraryPane(props) {
      const {
        library,
        visibleLibrary,
        current,
        libFilter,
        libStatus,
        libTag,
        libQuery,
        kbSearchHits,
        kbSearchQ,
        kbSearchBusy,
        filtersActive,
        clearFilters,
        clearKbSearch,
        runKbSearch,
        openVideo,
        setLibFilter,
        setLibStatus,
        setLibTag,
        setLibQuery,
      } = props;
      return h(
        'div',
        { className: 'vg-lib' },
        h(
          'div',
          { className: 'vg-lib-head' },
          h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.7 } }, '我的资料库（' + library.length + '）'),
          h(
            'div',
            { className: 'vg-lib-filter', role: 'tablist', 'aria-label': '按平台筛选资料库' },
            (() => {
              const hasGeneric = library.some((v) => !['bilibili', 'youtube'].includes(v.platform));
              const tabs = [
                ['all', '全部'],
                ['bilibili', 'B 站'],
                ['youtube', 'YouTube'],
              ];
              if (hasGeneric) tabs.push(['generic', '其他站点']);
              return tabs.map(([k, l]) => {
                const n =
                  k === 'all' ? library.length : library.filter((v) => (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') === k).length;
                return h(
                  'button',
                  {
                    key: k,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': libFilter === k,
                    className: 'vg-filter-btn' + (libFilter === k ? ' on' : ''),
                    onClick: () => setLibFilter(k),
                  },
                  l + ' ' + n
                );
              });
            })()
          ),
          h(
            'select',
            { className: 'vg-input vg-lib-status', 'aria-label': '按学习状态筛选', value: libStatus, onChange: (e) => setLibStatus(e.target.value) },
            [
              ['any', '全部状态'],
              ['done', '已学完'],
              ['pending', '待生成'],
              ['untranscribed', '未转写'],
              ['failed', '失败'],
            ].map(([k, l]) => h('option', { key: k, value: k }, l))
          ),
          h(
            'div',
            { className: 'vg-row', style: { gap: 4 } },
            h('input', {
              className: 'vg-input vg-lib-search',
              type: 'search',
              placeholder: '搜索标题 / 作者 / 视频 ID...',
              value: libQuery,
              onChange: (e) => setLibQuery(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter') runKbSearch();
              },
              'aria-label': '搜索资料库',
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-btn vg-btn-sm',
                onClick: runKbSearch,
                disabled: kbSearchBusy || !libQuery.trim(),
                title: '不只是标题：搜总结、笔记、概念与转写正文',
              },
              kbSearchBusy ? '…' : '搜正文'
            )
          ),
          h(
            'div',
            { className: 'vg-lib-count' },
            '显示 ' + visibleLibrary.length + ' / 共 ' + library.length + ' 条' + (libTag ? ' · #' + libTag : ''),
            filtersActive ? h('button', { type: 'button', className: 'vg-link-btn', onClick: clearFilters }, '清除全部筛选') : null
          ),
          kbSearchHits !== null
            ? h(
                'div',
                { className: 'vg-kb-hits' },
                h(
                  'div',
                  { className: 'vg-muted' },
                  '全库正文搜索「' + (kbSearchQ || libQuery) + '」：' + kbSearchHits.length + ' 条命中 ',
                  h('button', { type: 'button', className: 'vg-link-btn', onClick: clearKbSearch }, '清除')
                ),
                kbSearchHits.slice(0, 8).map((hit) =>
                  h(
                    'button',
                    {
                      key: hit.id,
                      type: 'button',
                      className: 'vg-kb-hit',
                      onClick: () => {
                        openVideo(hit.id);
                        clearKbSearch();
                      },
                    },
                    h('strong', null, hit.title),
                    h('div', { className: 'vg-muted' }, (hit.snippet || '').slice(0, 110))
                  )
                )
              )
            : null
        ),
        h(
          'div',
          { className: 'vg-lib-list' },
          !library.length
            ? h('div', { className: 'vg-lib-empty' }, '还没有学习记录。', h('br'), '在上方粘贴 B 站或 YouTube 链接，点「一键学习」。')
            : visibleLibrary.length
              ? visibleLibrary.map((v) =>
                  h(
                    'div',
                    {
                      key: v.id,
                      role: 'button',
                      tabIndex: 0,
                      className: 'vg-lib-item' + (current?.meta?.id === v.id ? ' on' : ''),
                      onClick: (ev) => {
                        if (ev.target !== ev.currentTarget) return;
                        openVideo(v.id);
                      },
                      onKeyDown: (ev) => {
                        if (ev.target !== ev.currentTarget) return;
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          openVideo(v.id);
                        }
                      },
                    },
                    h('div', { className: 'vg-lib-t' }, v.title),
                    h(
                      'div',
                      { className: 'vg-lib-m' },
                      v.favorite ? h('span', { title: '已收藏' }, '★') : null,
                      h('span', { className: 'vg-platform ' + platformClass(v.platform) }, platformLabel(v.platform)),
                      h('span', null, v.author || ''),
                      h('span', null, clock(v.duration)),
                      v.hasSummary ? h('span', { className: 'vg-badge' }, '总结') : null,
                      v.hasNotes ? h('span', { className: 'vg-badge' }, '笔记') : null
                    ),
                    v.tags && v.tags.length
                      ? h(
                          'div',
                          { className: 'vg-lib-tags' },
                          v.tags.slice(0, 5).map((t) =>
                            h(
                              'button',
                              {
                                key: t,
                                type: 'button',
                                className: 'vg-tag',
                                onClick: (ev) => {
                                  ev.stopPropagation();
                                  setLibTag(t === libTag ? '' : t);
                                  setLibQuery('');
                                },
                              },
                              '#' + t
                            )
                          )
                        )
                      : null
                  )
                )
              : h(
                  'div',
                  { className: 'vg-lib-empty' },
                  '没有符合条件的视频。',
                  h('br'),
                  h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters, style: { marginTop: 8 } }, '清除全部筛选')
                )
        )
      );
    }

    /* ---------------- stateful container ----------------
     * StudyApp owns no markup of its own any more: useStudyState() provides the
     * state bag (state, setters, loaders, actions), this function derives the
     * filter/tab view data and wires explicit props into the extracted views.
     */
    function StudyApp() {
      const state = useStudyState();
      const {
        status,
        library,
        current,
        tab,
        url,
        busy,
        activeJobId,
        logs,
        error,
        flashOpen,
        quizShow,
        question,
        askBusy,
        settings,
        settingsMsg,
        settingsTab,
        account,
        storage,
        ytCookieText,
        ytTestMsg,
        ytTestBusy,
        storageMsg,
        libFilter,
        libStatus,
        libTag,
        kbSearchHits,
        kbSearchQ,
        kbSearchBusy,
        tagEdit,
        favBusy,
        packBusy,
        packMsg,
        partial,
        libQuery,
        qr,
        qrMsg,
        qrLeft,
        setTab,
        setUrl,
        setError,
        setSettingsTab,
        setSettings,
        setSettingsMsg,
        setStorageMsg,
        setYtCookieText,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setQuestion,
        setLibFilter,
        setLibStatus,
        setLibTag,
        setLibQuery,
        setKbSearchHits,
        setPartial,
        ytFileRef,
        loadStatus,
        loadAccount,
        loadStorage,
        openSettings,
        backFromSettings,
        runKbSearch,
        clearKbSearch,
        saveTagsFor,
        toggleFavorite,
        exportKnowledgePack,
        openVideo,
        cancelJob,
        doLearn,
        doTabAction,
        doExport,
        doDelete,
        ask,
        openBiliQr,
        closeBiliQr,
        testYoutube,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
      } = state;

      const authedYt = Boolean(account?.youtube?.cookies?.configured);

      const tabs = [
        ['overview', '概览'],
        ['summary', 'AI 总结'],
        ['notes', '知识点'],
        ['mindmap', '思维导图'],
        ['cards', '闪卡'],
        ['quiz', '自测'],
        ['transcript', '原文'],
        ['ask', '追问'],
      ];
      const meta = current?.meta;

      const q = libQuery.trim().toLowerCase();
      const statusOf = (v) => {
        if (v.error) return 'failed';
        if (!v.transcriptSource) return 'untranscribed';
        if (v.hasSummary && v.hasNotes) return 'done';
        return 'pending';
      };
      const visibleLibrary = library.filter((v) => {
        if (libFilter !== 'all' && (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') !== libFilter) return false;
        if (libStatus !== 'any' && statusOf(v) !== libStatus) return false;
        if (libTag && !(Array.isArray(v.tags) && v.tags.includes(libTag))) return false;
        if (!q) return true;
        return (
          String(v.title || '')
            .toLowerCase()
            .includes(q) ||
          String(v.author || '')
            .toLowerCase()
            .includes(q) ||
          String(v.id || '')
            .toLowerCase()
            .includes(q)
        );
      });
      const filtersActive = libFilter !== 'all' || libStatus !== 'any' || Boolean(libTag) || Boolean(q);
      const clearFilters = () => {
        setLibFilter('all');
        setLibStatus('any');
        setLibTag('');
        setLibQuery('');
        setKbSearchHits(null);
      };
      const currentHidden = Boolean(current && !visibleLibrary.some((v) => v.id === current.meta.id));

      const settingsProps = {
        settingsTab,
        status,
        settings,
        settingsMsg,
        setSettings,
        setSettingsTab,
        setSettingsMsg,
        account,
        storage,
        storageMsg,
        loadStatus,
        loadAccount,
        loadStorage,
        setStorageMsg,
        qr,
        qrMsg,
        qrLeft,
        ytCookieText,
        setYtCookieText,
        ytTestBusy,
        ytTestMsg,
        authedYt,
        ytFileRef,
        openBiliQr,
        closeBiliQr,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        testYoutube,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
      };

      return h(
        'div',
        { className: 'vg-root' },
        h(appHeader, {
          status,
          tab,
          url,
          busy,
          error,
          packMsg,
          packBusy,
          setUrl,
          setError,
          setSettingsTab,
          setTab,
          openSettings,
          backFromSettings,
          doLearn,
          exportKnowledgePack,
        }),
        h(
          'div',
          { className: 'vg-body' },
          h(libraryPane, {
            library,
            visibleLibrary,
            current,
            libFilter,
            libStatus,
            libTag,
            libQuery,
            kbSearchHits,
            kbSearchQ,
            kbSearchBusy,
            filtersActive,
            clearFilters,
            clearKbSearch,
            runKbSearch,
            openVideo,
            setLibFilter,
            setLibStatus,
            setLibTag,
            setLibQuery,
          }),
          h(
            'div',
            { className: 'vg-main' },
            current && tab !== 'settings'
              ? h(
                  'div',
                  { className: 'vg-tabs' },
                  tabs.map(([k, l]) => h('button', { key: k, className: 'vg-tab' + (tab === k ? ' on' : ''), onClick: () => setTab(k) }, l)),
                  h(
                    'button',
                    { key: 'progress', className: 'vg-tab' + (tab === 'progress' ? ' on' : ''), onClick: () => setTab('progress'), style: { display: busy ? undefined : 'none' } },
                    '进度'
                  )
                )
              : null,
            h(
              'div',
              { className: 'vg-content' },
              tab === 'settings'
                ? h(viewSettings, settingsProps)
                : tab === 'progress'
                  ? h(viewProgress, { busy, error, activeJobId, cancelJob, logs, current, setTab })
                  : h(
                      React.Fragment,
                      null,
                      currentHidden
                        ? h(
                            'div',
                            { className: 'vg-banner', role: 'status' },
                            '当前视频不在左侧筛选结果中。 ',
                            h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters }, '回到全部')
                          )
                        : null,
                      h(partialBanner, { partial, current, doTabAction, setPartial }),
                      !current
                        ? h(
                            'div',
                            { className: 'vg-empty' },
                            h('div', { style: { fontSize: 40, marginBottom: 8 } }, '📺'),
                            '把 B 站或 YouTube 视频变成可学习、可复习的笔记。',
                            h('br'),
                            '粘贴链接 → 一键学习 → 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 追问。'
                          )
                        : tab === 'overview'
                          ? h(viewOverview, { meta, busy, doDelete, doExport, doTabAction, favBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite })
                          : tab === 'summary'
                            ? h(viewSummary, { current, meta, busy, doTabAction })
                            : tab === 'notes'
                              ? h(viewNotes, { current, meta, busy, doTabAction })
                              : tab === 'mindmap'
                                ? h(viewMindmap, { current, meta, busy, doTabAction })
                                : tab === 'cards'
                                  ? h(viewCards, { current, meta, busy, doTabAction, flashOpen, setFlashOpen })
                                  : tab === 'quiz'
                                    ? h(viewQuiz, { current, meta, busy, doTabAction, quizShow, setQuizShow })
                                    : tab === 'transcript'
                                      ? h(viewTranscript, { current, meta })
                                      : tab === 'ask'
                                        ? h(viewAsk, { current, meta, question, setQuestion, ask, askBusy })
                                        : h(viewOverview, { meta, busy, doDelete, doExport, doTabAction, favBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite })
                    )
            )
          )
        )
      );
    }

    function PanelIcon(props) {
      const size = (props && props.size) || 18;
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M7 27.5c0-5.2 2.6-9.7 7.8-13.4 1.7-1.2 3.5-2.3 5.4-3.3', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round' }),
        h('path', { d: 'M11.2 27.5c.3-4 2.3-7 6-9.7 1.9-1.4 4-2.5 6.2-3.3', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round', opacity: 0.55 }),
        h('path', { d: 'M23.4 21.6c1.9-1.3 3.8-2.2 5.7-2.8', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round', opacity: 0.55 }),
        h('circle', { cx: 7, cy: 27.5, r: 2.6, fill: 'currentColor' })
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(function () {
          const el = document.createElement('style');
          el.setAttribute('data-dsh-vidglean', '1');
          el.textContent = CSS;
          document.head.appendChild(el);
          return function () {
            try {
              el.remove();
            } catch (e) {}
          };
        }, 'dsh-vidglean: styles');

        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label: function () {
                return '观笺';
              },
            },
            PanelIcon
          );
        });

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: PANEL_ID }, function StudyPage() {
            return h(StudyApp);
          });
        });
      },
    };
  },
});
