    /* ---------------- markdown renderers ---------------- */
/**
     * @param {string | number | null | undefined} text
     * @param {VgMeta | null | undefined} meta
     */
    function renderInline(text,meta) {
      const parts = String(text).split(/(\[(?:\d{1,2}:)?\d{2}:\d{2}\]|`[^`]+`|\*\*[^*]+\*\*)/g);
      return parts.map((p, i) => {
        if (!p) return null;
        if (/^\[(?:\d{1,2}:)?\d{2}:\d{2}\]$/.test(p)) {
          const sec = tsToSec(p.slice(1, -1));
          return h('button', { key: i, type: 'button', className: 'vg-ts vg-ts-btn', title: t('markdown.jumpTo', { ts: p }), onClick: () => openAt(meta, sec) }, p);
        }
        if (p.startsWith('`') && p.endsWith('`')) return h('code', { key: i }, p.slice(1, -1));
        if (p.startsWith('**') && p.endsWith('**')) return h('strong', { key: i }, p.slice(2, -2));
        return h(React.Fragment, { key: i }, p);
      });
    }

    /** @param {VgMarkdownProps} _p */
    function Markdown({ text, meta }) {
      if (!text) return null;
      const lines = String(text).split(/\r?\n/);
      /** @type {import('react').ReactElement[]} */
      const out = [];
      /** @type {string[]} */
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
        const line = /** @type {string} */ (lines[i]).trim();
        if (!line) {
          flush();
          continue;
        }
        const hm = line.match(/^(#{1,4})\s+(.*)$/);
        if (hm) {
          flush();
          const level = Math.min(3, /** @type {string} */ (hm[1]).length + 1);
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
          /**
           * @param {string} l
           * @returns {string[]}
           */
          const cells = (l) =>
            l
              .replace(/^\||\|$/g, '')
              .split('|')
              .map(/** @param {string} c */ (c)=> c.trim());
          const head = cells(line);
          const rows = [];
          i += 2;
          while (i < lines.length && /^\|/.test(/** @type {string} */ (lines[i]).trim())) {
            rows.push(cells(/** @type {string} */ (lines[i]).trim()));
            i++;
          }
          i--;
          const th = head.map(/** @param {string} c @param {number} j */ (c,j) => h('th', { key: j, style: { border: '1px solid var(--dsw-alias-border-l2)', padding: '5px 8px', textAlign: 'left' } }, c));
          const trs = rows.map((r, ri) =>
            h(
              'tr',
              { key: ri },
              r.map(/** @param {string} c @param {number} j */ (c,j) => h('td', { key: j, style: { border: '1px solid var(--dsw-alias-border-l2)', padding: '5px 8px' } }, renderInline(c, meta)))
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
