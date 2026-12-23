/* ---------------- knowledge base: presentational pieces shared by the search and ask panes ---------------- */
/** Tiny inline icon set: one stroke-based svg per concept (no icon font dependency). */
function kbIcon(name, size) {
  const s = size || 16;
  const p = { stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
  let kids;
  if (name === 'search') kids = [h('circle', { key: 0, cx: 11, cy: 11, r: 7, ...p }), h('path', { key: 1, d: 'M20.2 20.2 16 16', ...p })];
  else if (name === 'video') kids = [h('rect', { key: 0, x: 3, y: 5, width: 18, height: 14, rx: 3.5, ...p }), h('path', { key: 1, d: 'M10 9.3 15.4 12 10 14.7z', ...p })];
  else if (name === 'chunk') kids = [h('path', { key: 0, d: 'M5 7h14M5 12h9M5 17h12', ...p })];
  else if (name === 'spark') kids = [h('path', { key: 0, d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', ...p })];
  else if (name === 'dim') kids = [h('rect', { key: 0, x: 4, y: 4, width: 6, height: 6, rx: 1.5, ...p }), h('rect', { key: 1, x: 14, y: 4, width: 6, height: 6, rx: 1.5, ...p }), h('rect', { key: 2, x: 4, y: 14, width: 6, height: 6, rx: 1.5, ...p }), h('rect', { key: 3, x: 14, y: 14, width: 6, height: 6, rx: 1.5, ...p })];
  else if (name === 'bytes') kids = [h('ellipse', { key: 0, cx: 12, cy: 6, rx: 7, ry: 2.8, ...p }), h('path', { key: 1, d: 'M5 6v12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8V6M5 12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8', ...p })];
  else if (name === 'play') kids = [h('path', { key: 0, d: 'M8 5.5v13l11-6.5z', fill: 'currentColor', stroke: 'none' })];
  else if (name === 'back') kids = [h('path', { key: 0, d: 'M19 12H5M11 18l-6-6 6-6', ...p })];
  else if (name === 'refresh') kids = [h('path', { key: 0, d: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7', ...p })];
  else if (name === 'bolt') kids = [h('path', { key: 0, d: 'M13 2 4.5 14H11l-1 8 9-12h-6.5z', ...p })];
  else if (name === 'clock') kids = [h('circle', { key: 0, cx: 12, cy: 12, r: 8.5, ...p }), h('path', { key: 1, d: 'M12 7.5V12l3 2', ...p })];
  else kids = [h('circle', { key: 0, cx: 12, cy: 12, r: 8, ...p }), h('path', { key: 1, d: 'M12 8v4l2.6 1.6', ...p })];
  return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', className: 'vg-kb-ico' }, kids);
}

/** Hero: one status pill + model facts read from GET /kb/status. */
function kbStatusPill(status) {
  if (!status) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.search.busy'));
  if (!status.enabled) return h('span', { className: 'vg-kb-pill vg-kb-pill-off' }, t('kb.status.disabled'));
  if (!status.probe || !status.probe.reachable) return h('span', { className: 'vg-kb-pill vg-kb-pill-err' }, t('kb.status.offline'));
  if (!status.probe.modelInstalled) return h('span', { className: 'vg-kb-pill vg-kb-pill-err' }, t('kb.status.modelMissing', { model: status.model }));
  if (!status.totals.indexedVideos) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.status.noindex'));
  if (status.needsReindex && status.needsReindex.length) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.status.partial'));
  return h('span', { className: 'vg-kb-pill vg-kb-pill-ok' }, t('kb.status.ready'));
}

function kbStatCards(status) {
  const totals = (status && status.totals) || {};
  const chunks = Number(totals.chunks) || 0;
  const embedded = Number(totals.embedded) || 0;
  const pct = chunks > 0 ? Math.max(0, Math.min(100, Math.round((embedded / chunks) * 100))) : 0;
  const items = [
    ['videos', 'video', t('kb.stat.videos'), String(totals.videos || 0)],
    ['chunks', 'chunk', t('kb.stat.chunks'), String(totals.chunks || 0)],
    ['embedded', 'spark', t('kb.stat.embedded'), String(totals.embedded || 0)],
    ['dim', 'dim', t('kb.stat.dim'), String((status && status.dim) || 0)],
    ['bytes', 'bytes', t('kb.stat.bytes'), fmtBytes(totals.bytes || 0)],
  ];
  return h(
    'div',
    { className: 'vg-kb-stats' },
    h(
      'div',
      { className: 'vg-kb-stat-grid' },
      items.map(([k, ico, label, value]) =>
        h(
          'div',
          { key: k, className: 'vg-kb-stat' },
          h('span', { className: 'vg-kb-stat-ico' }, kbIcon(ico, 15)),
          h('div', { className: 'vg-kb-stat-body' }, h('div', { className: 'vg-kb-stat-v' }, value), h('div', { className: 'vg-kb-stat-l' }, label))
        )
      )
    ),
    h(
      'div',
      { className: 'vg-kb-cover' },
      h('span', { className: 'vg-kb-cover-label' }, t('kb.cover.label')),
      h('div', { className: 'vg-kb-meter', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': t('kb.cover.label') }, h('span', { className: 'vg-kb-meter-fill', style: { width: pct + '%' } })),
      h('span', { className: 'vg-kb-cover-pct' }, pct + '%'),
      status && status.needsReindex && status.needsReindex.length ? h('span', { className: 'vg-kb-chip vg-kb-chip-warn' }, t('kb.status.reindexNeeded', { n: status.needsReindex.length })) : null
    )
  );
}

function kbHitCard(hit, i, open) {
  const sem = hit.semantic !== null && hit.semantic !== undefined ? Number(hit.semantic) : null;
  const lex = hit.lexical !== null && hit.lexical !== undefined && Number(hit.lexical) > 0 ? Number(hit.lexical) : null;
  return h(
    'article',
    { key: hit.id + ':' + hit.kind + ':' + hit.start + ':' + i, className: 'vg-kb-hit' },
    h('div', { className: 'vg-kb-hit-rank', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
    h(
      'div',
      { className: 'vg-kb-hit-body' },
      h(
        'div',
        { className: 'vg-kb-hit-head' },
        h('span', { className: 'vg-kb-kind vg-kb-kind-' + hit.kind }, kbKindLabel(hit.kind)),
        h('button', { type: 'button', className: 'vg-kb-hit-title', onClick: () => open(hit), title: t('kb.result.openTitle') }, hit.title),
        hit.start > 0 || hit.end > 0 ? h('span', { className: 'vg-kb-hit-time' }, kbIcon('clock', 11), clock(hit.start)) : null
      ),
      h('p', { className: 'vg-kb-hit-text' }, hit.text),
      h(
        'div',
        { className: 'vg-kb-hit-foot' },
        sem !== null ? h('span', { className: 'vg-kb-chip vg-kb-chip-sem' }, t('kb.result.semantic', { n: sem.toFixed(3) })) : null,
        lex !== null ? h('span', { className: 'vg-kb-chip vg-kb-chip-lex' }, t('kb.result.lexical', { n: lex.toFixed(2) })) : null,
        sem !== null ? h('span', { className: 'vg-kb-hit-meter', 'aria-hidden': 'true' }, h('span', { className: 'vg-kb-hit-meter-fill', style: { width: Math.max(4, Math.round(sem * 100)) + '%' } })) : null,
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-open', onClick: () => open(hit) }, kbIcon('play', 11), ' ' + t('kb.result.jump'))
      )
    )
  );
}

/** Render an answer with its [#n mm:ss] citations turned into clickable chips. */
function kbAnswerBody(text, cites, openCite) {
  const inline = (line) => {
    const out = [];
    const re = /\[#\s*(\d+)(?:\s+((?:\d{1,3}:)?\d{1,2}:\d{2}))?\]/g;
    let last = 0;
    let m;
    let k = 0;
    while ((m = re.exec(line))) {
      const from = m.index;
      const raw = m[0];
      const label = Number(m[1]);
      if (from > last) out.push(h(React.Fragment, { key: 't' + k++ }, line.slice(last, from)));
      const cite = cites.find((c) => Number(c.label) === label);
      if (cite) out.push(h('button', { key: 'c' + k++, type: 'button', className: 'vg-kb-cite vg-kb-cite-inline', onClick: () => openCite(cite), title: t('kb.result.openTitle') }, '#' + cite.label + (cite.t !== undefined ? ' ' + clock(cite.t) : '')));
      else out.push(h(React.Fragment, { key: 'x' + k++ }, raw));
      last = re.lastIndex;
    }
    if (last < line.length) out.push(h(React.Fragment, { key: 't' + k++ }, line.slice(last)));
    return out;
  };
  const blocks = String(text || '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks.map((b, i) => h('p', { key: i, className: 'vg-kb-answer-p' }, inline(b.replace(/\n/g, ' '))));
}
