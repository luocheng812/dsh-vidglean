/* ---------------- knowledge base: index/data pane (paths, pipeline, per-video coverage, embedding settings) ---------------- */
/**
 * @param {VgKbDataPaneProps} props
 */
function kbDataPane(props) {
  const { status, loadStatus, reindexing, reindexLog, reindexErr, error, progress, logs, cancelReindex, draft, setDraft, saving, msg, saveEmbedding } = props;
  const lastLog = reindexLog || (Array.isArray(logs) && logs.length ? logs[logs.length - 1] : '');
  const paths = /** @type {Partial<VgKbPaths>} */ ((status && status.paths) || {});
  const videos = (status && status.videos) || [];
  const totals = (status && status.totals) || /** @type {VgKbTotals} */ ({});
  /** @type {Array<[string, string | undefined]>} */
  const pathRows = [
    ['kb.data.pathRoot', paths.dataRoot],
    ['kb.data.pathLibrary', paths.library],
    ['kb.data.pathEmbed', paths.embeddings],
    ['kb.data.pathSearch', paths.searchIndex],
  ];
  const pipeline = [t('kb.data.pipeline1'), t('kb.data.pipeline2'), t('kb.data.pipeline3'), t('kb.data.pipeline4')];
  const covered = videos.filter(/** @param {VgKbVideo} v */ (v)=> v.indexed).length;
  return h(
    'div',
    { className: 'vg-kb-pane' },
    reindexErr ? h('div', { className: 'vg-banner err', role: 'alert' }, reindexErr) : error ? h('div', { className: 'vg-banner err', role: 'alert' }, error) : null,
    reindexing && progress ? progressBlock(progress, t('kb.reindexing')) : null,
    reindexing && cancelReindex
      ? h('div', { className: 'vg-row', style: { marginBottom: 8 } }, h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-reindex-cancel', onClick: cancelReindex }, t('progress.cancel')))
      : null,
    lastLog ? h('div', { className: 'vg-banner', role: 'status' }, lastLog) : null,
    reindexing && Array.isArray(logs) && logs.length ? h('div', { className: 'vg-log', role: 'log', 'aria-live': 'polite', 'aria-label': t('progress.logAria') }, logs.join('\n')) : null,
    h(
      'section',
      { className: 'vg-kb-card' },
      h('div', { className: 'vg-kb-card-head' }, h('h3', { className: 'vg-kb-card-title' }, kbIcon('bytes', 16), t('kb.data.storageTitle')), h('span', { className: 'vg-kb-hint' }, t('kb.data.pathHint'))),
      h('p', { className: 'vg-kb-hint' }, t('kb.data.storageDesc')),
      h(
        'dl',
        { className: 'vg-kb-paths' },
        pathRows.map(([lk, v]) => h('div', { key: lk, className: 'vg-kb-path-row' }, h('dt', { className: 'vg-kb-path-label' }, t(lk)), h('dd', { className: 'vg-kb-path-value' }, h('code', null, v || '—'))))
      )
    ),
    h(
      'section',
      { className: 'vg-kb-card' },
      h('h3', { className: 'vg-kb-card-title' }, kbIcon('spark', 16), t('kb.data.pipelineTitle')),
      h(
        'ol',
        { className: 'vg-kb-pipeline' },
        pipeline.map((s, i) => h('li', { key: i }, h('span', { className: 'vg-kb-step-n' }, String(i + 1)), h('span', null, s)))
      ),
      !((totals.chunks || 0) > 0) && status ? h('div', { className: 'vg-kb-hint vg-kb-hint-block' }, t('kb.data.indexEmpty')) : null
    ),
    h(
      'section',
      { className: 'vg-kb-card' },
      h(
        'div',
        { className: 'vg-kb-card-head' },
        h('h3', { className: 'vg-kb-card-title' }, kbIcon('video', 16), t('kb.data.videoTitle')),
        h(
          'div',
          { className: 'vg-kb-samples' },
          h('span', { className: 'vg-kb-chip vg-kb-chip-sem' }, t('kb.stat.embedded') + ' ' + (totals.embedded || 0) + ' / ' + (totals.chunks || 0)),
          h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => loadStatus && loadStatus(), disabled: reindexing }, reindexing ? t('kb.reindexing') : t('kb.refresh'))
        )
      ),
      videos.length
        ? h(
            'div',
            { className: 'vg-kb-table-wrap' },
            h(
              'table',
              { className: 'vg-kb-table' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', null, t('kb.data.colVideo')),
                  h('th', null, t('kb.data.colChunks')),
                  h('th', null, t('kb.data.colEmbedded')),
                  h('th', null, t('kb.data.colDim')),
                  h('th', null, t('kb.data.colModel')),
                  h('th', null, t('kb.data.colUpdated'))
                )
              ),
              h(
                'tbody',
                null,
                videos.map(/** @param {VgKbVideo} v */ (v)=>
                  h(
                    'tr',
                    { key: v.id, className: v.indexed ? '' : 'vg-kb-row-warn' },
                    h('td', { className: 'vg-kb-td-title' }, v.title || v.id, v.indexed ? null : h('span', { className: 'vg-kb-chip vg-kb-chip-warn' }, t('kb.data.needReindex'))),
                    h('td', null, String(v.chunks || 0)),
                    h('td', null, String(v.embedded || 0)),
                    h('td', null, String(v.dim || 0)),
                    h('td', { className: 'vg-kb-td-model' }, v.model || '—'),
                    h('td', { className: 'vg-kb-td-model' }, v.updatedAt ? String(v.updatedAt).slice(0, 16).replace('T', ' ') : '—')
                  )
                )
              )
            )
          )
        : h('div', { className: 'vg-kb-hint' }, t('kb.data.noVideos')),
      covered ? h('div', { className: 'vg-kb-hint' }, covered + ' / ' + videos.length + ' ' + t('kb.stat.videos') + ' · ' + t('kb.cover.label') + ' ' + Math.round((covered / videos.length) * 100) + '%') : null
    ),
    h(
      'section',
      { className: 'vg-kb-card' },
      h('h3', { className: 'vg-kb-card-title' }, kbIcon('dim', 16), t('kb.data.settingsTitle')),
      h(
        'div',
        { className: 'vg-kb-form' },
        h(
          'label',
          { className: 'vg-kb-field' },
          h('span', { className: 'vg-kb-field-label' }, t('kb.data.provider')),
          h(
            'select',
            { className: 'vg-input', value: draft.embeddingProvider, onChange: /** @param {VgValueEvent} e */ (e)=> setDraft((p)=> /** @type {VgEmbeddingDraft} */ ({ ...p, embeddingProvider: e.target.value })) },
            h('option', { value: 'ollama' }, t('kb.data.providerOllama')),
            h('option', { value: 'off' }, t('kb.data.providerOff'))
          )
        ),
        h(
          'label',
          { className: 'vg-kb-field' },
          h('span', { className: 'vg-kb-field-label' }, t('kb.data.baseUrl')),
          h('input', { className: 'vg-input', type: 'url', value: draft.embeddingBaseUrl, placeholder: 'http://127.0.0.1:11434', onChange: /** @param {VgValueEvent} e */ (e)=> setDraft((p)=> /** @type {VgEmbeddingDraft} */ ({ ...p, embeddingBaseUrl: e.target.value })) })
        ),
        h(
          'label',
          { className: 'vg-kb-field' },
          h('span', { className: 'vg-kb-field-label' }, t('kb.data.model')),
          h('input', { className: 'vg-input', type: 'text', value: draft.embeddingModel, placeholder: 'qwen3-embedding:0.6b', onChange: /** @param {VgValueEvent} e */ (e)=> setDraft((p)=> /** @type {VgEmbeddingDraft} */ ({ ...p, embeddingModel: e.target.value })) })
        ),
        h('div', { className: 'vg-kb-hint' }, t('kb.data.modelHint')),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: saveEmbedding, disabled: saving }, saving ? t('kb.search.busy') : t('kb.data.save')),
          msg ? h('span', { className: 'vg-kb-hint', role: 'status' }, msg) : null
        )
      )
    )
  );
}
