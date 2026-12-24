    function viewTranscript(props = /** @type {any} */ (undefined)) {
      const { current, meta } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const segs = current.transcript?.segments || [];
      if (!segs.length) return h('div', { className: 'vg-empty' }, t('transcript.empty'));
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('transcript.sourceHint', { source: meta.transcriptSource || '', n: segs.length })),
        segs.map((s = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) =>
          h(
            'div',
            { key: i, style: { display: 'flex', gap: 10, margin: '5px 0', alignItems: 'baseline' } },
            h(
              'span',
              {
                className: 'vg-ts',
                style: { flex: 'none' },
                role: 'button',
                tabIndex: 0,
                onKeyDown: (e = /** @type {any} */ (undefined)) => {
                  if (isActivationKey(e)) {
                    e.preventDefault();
                    openAt(meta, s.start);
                  }
                },
                onClick: () => openAt(meta, s.start),
              },
              clock(s.start)
            ),
            h('span', { style: { flex: 1 } }, s.text)
          )
        )
      );
    }

    function viewAsk(props = /** @type {any} */ (undefined)) {
      const { current, meta, question, setQuestion, ask, askBusy } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const chat = current.chat || [];
      return h(
        'div',
        { className: 'vg-chat' },
        h('div', { className: 'vg-muted' }, t('ask.intro')),
        chat.length
          ? chat.map((c = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) =>
              h(
                'div',
                { key: i },
                h('div', { className: 'vg-q' }, c.q),
                h('div', { className: 'vg-a' }, c.a),
                c.citations?.length
                  ? h(
                      'details',
                      { style: { fontSize: 11, opacity: 0.65, marginBottom: 8 } },
                      h('summary', null, t('ask.citations', { n: c.citations.length })),
                      c.citations.map((ct = /** @type {any} */ (undefined), j = /** @type {any} */ (undefined)) =>
                        h(
                          'div',
                          { key: j },
                          h(
                            'span',
                            {
                              className: 'vg-ts',
                              role: 'button',
                              tabIndex: 0,
                              onKeyDown: (e = /** @type {any} */ (undefined)) => {
                                if (isActivationKey(e)) {
                                  e.preventDefault();
                                  openAt(meta, ct.t);
                                }
                              },
                              onClick: () => openAt(meta, ct.t),
                            },
                            '[' + clock(ct.t) + ']'
                          ),
                          ' ' + ct.text
                        )
                      )
                    )
                  : null
              )
            )
          : h('div', { className: 'vg-empty', style: { padding: '30px 0' } }, t('ask.examples')),
        h(
          'div',
          { className: 'vg-askbar' },
          h('input', {
            className: 'vg-input',
            'aria-label': t('ask.placeholder'),
            placeholder: t('ask.placeholder'),
            value: question,
            onChange: (e = /** @type {any} */ (undefined)) => setQuestion(e.target.value),
            onKeyDown: (e = /** @type {any} */ (undefined)) => {
              if (e.key === 'Enter' && !isImeComposing(e)) ask();
            },
            disabled: askBusy,
          }),
          h('button', { className: 'vg-btn vg-btn-primary', onClick: ask, disabled: askBusy || !question.trim() }, askBusy ? t('ask.thinking') : t('ask.submit'))
        )
      );
    }

    /** Measured progress percent (0-100) from a host job.progress object, or null when unknown. */
    function progressPercent(p = /** @type {any} */ (undefined)) {
      if (!p || p.mode !== 'measured') return null;
      if (typeof p.current === 'number' && typeof p.total === 'number' && p.total > 0) {
        return Math.max(0, Math.min(100, Math.round((p.current / p.total) * 100)));
      }
      if (typeof p.percent === 'number' && isFinite(p.percent)) {
        const n = p.percent <= 1 ? p.percent * 100 : p.percent;
        return Math.max(0, Math.min(100, Math.round(n)));
      }
      return null;
    }

    /** Accessible progress block for the running job. Always renders a progressbar while running. */
    function progressBlock(p = /** @type {any} */ (undefined), busy = /** @type {any} */ (undefined)) {
      const measured = Boolean(p && p.mode === 'measured');
      const pct = measured ? progressPercent(p) : null;
      const hasPct = pct !== null;
      // Prefer the host's i18n key so the phase follows the active UI locale; fall
      // back to the host's Chinese label for older hosts without phaseKey.
      const phase = (p && p.phaseKey && t(p.phaseKey, p.phaseParams)) || (p && p.phase) || busy || t('progress.defaultPhase');
      const barProps = {
        className: 'vg-progress' + (hasPct ? '' : ' vg-progress-indeterminate'),
        role: 'progressbar',
        'aria-label': t('progress.ariaLabel'),
        'aria-valuemin': hasPct ? 0 : undefined,
        'aria-valuemax': hasPct ? 100 : undefined,
        'aria-valuenow': hasPct ? pct : undefined,
        'aria-valuetext': hasPct ? phase + ' ' + pct + '%' : phase,
      };
      return h(
        'div',
        barProps,
        h(
          'div',
          { className: 'vg-progress-meta' },
          h('span', { className: 'vg-progress-phase' }, phase),
          hasPct ? h('span', { className: 'vg-progress-pct' }, pct + '%') : h('span', { className: 'vg-progress-pct' }, t('progress.running'))
        ),
        h('div', { className: 'vg-progress-track' }, h('div', { className: 'vg-progress-fill', style: hasPct ? { width: pct + '%' } : undefined })),
        measured && typeof p.current === 'number' && typeof p.total === 'number'
          ? h('div', { className: 'vg-progress-sub' }, t('progress.doneCount', { current: p.current, total: p.total }))
          : h('div', { className: 'vg-progress-sub' }, t('progress.working'))
      );
    }

    /** Human label for a job-history action; unknown actions fall back to the raw id. */
    function jobActionLabel(action = /** @type {any} */ (undefined)) {
      const key = 'jobs.action.' + String(action || '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const s = t(key);
      return s === key ? String(action || '') : s;
    }
    /** A short one-line summary of what a history row worked on (question / video / url). */
    function jobHistoryTarget(j = /** @type {any} */ (undefined)) {
      const p = (j && j.params) || {};
      const raw = p.question || p.url || p.id || p.title || '';
      const s = String(raw || '');
      return s.length > 90 ? s.slice(0, 89) + '…' : s;
    }
    function jobHistoryList(props = /** @type {any} */ (undefined)) {
      const { jobHistory, jobHistoryBusy, jobHistoryMsg, jobHistoryErr, loadJobHistory, clearJobHistory } = props;
      const list = Array.isArray(jobHistory) ? jobHistory : [];
      const settledCount = list.filter((j) => j && j.status !== 'running').length;
      const stamp = (j = /** @type {any} */ (undefined)) => String((j && (j.startedAt || j.finishedAt)) || '').slice(0, 16).replace('T', ' ');
      return h(
        'div',
        { className: 'vg-job-history' },
        h(
          'div',
          { className: 'vg-job-history-head' },
          h('div', { className: 'vg-job-history-title' }, t('jobs.historyTitle')),
          h(
            'div',
            { className: 'vg-job-history-actions' },
            h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => loadJobHistory && loadJobHistory(), disabled: jobHistoryBusy }, t('jobs.refresh')),
            h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => clearJobHistory && clearJobHistory(), disabled: jobHistoryBusy || !settledCount }, t('jobs.clear'))
          )
        ),
        jobHistoryMsg ? h('div', { className: 'vg-banner', role: 'status' }, jobHistoryMsg) : null,
        jobHistoryErr ? h('div', { className: 'vg-banner err', role: 'alert' }, jobHistoryErr) : null,
        list.length
          ? h(
              'ul',
              { className: 'vg-job-list' },
              list.map((j) => {
                const jlogs = Array.isArray(j.logs) ? j.logs : [];
                const target = jobHistoryTarget(j);
                const status = String((j && j.status) || '');
                const errMsg = j && j.error && (j.error.message || j.error.code) ? String(j.error.message || j.error.code) : '';
                return h(
                  'li',
                  { key: j.id || j.startedAt || Math.random(), className: 'vg-job-item vg-job-item-' + status },
                  h(
                    'div',
                    { className: 'vg-job-item-main' },
                    h('span', { className: 'vg-job-action' }, jobActionLabel(j.action)),
                    h('span', { className: 'vg-job-state vg-job-state-' + status }, t('jobs.status.' + status)),
                    h('span', { className: 'vg-job-when' }, t('jobs.startedAt', { time: stamp(j) }))
                  ),
                  target ? h('div', { className: 'vg-job-target' }, target) : null,
                  errMsg ? h('div', { className: 'vg-job-error' }, errMsg) : null,
                  jlogs.length
                    ? h('details', { className: 'vg-job-details' }, h('summary', null, t('jobs.logs', { n: jlogs.length })), h('pre', { className: 'vg-log' }, jlogs.join('\n')))
                    : null
                );
              })
            )
          : h('div', { className: 'vg-muted' }, jobHistoryBusy ? t('jobs.loading') : t('jobs.empty'))
      );
    }

    function viewProgress(props = /** @type {any} */ (undefined)) {
      const { busy, error, activeJobId, cancelJob, logs, setTab, jobProgress } = props;
      const running = Boolean(busy);
      const progress = running && jobProgress && typeof jobProgress === 'object' ? jobProgress : null;
      return h(
        'div',
        { className: 'vg-doc', style: { paddingTop: 10 } },
        h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 10 } }, busy || (error ? t('progress.notFinished') : t('progress.noTask'))),
        running ? progressBlock(progress, busy) : null,
        error && !busy ? h('div', { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } }, error) : null,
        running && activeJobId
          ? h('div', { className: 'vg-row', style: { marginBottom: 8 } }, h('button', { type: 'button', className: 'vg-btn', onClick: cancelJob }, t('progress.cancel')))
          : null,
        h('div', { className: 'vg-muted' }, t('progress.whisperHint')),
        h('div', { className: 'vg-log', role: 'log', 'aria-live': 'polite', 'aria-label': t('progress.logAria') }, (logs.length ? logs : [t('progress.waitingLogs')]).join('\n')),
        h(jobHistoryList, props),
        // Always offer a way back when idle, even if no video is loaded (e.g. a
        // learn job failed before the first ingest produced a current video).
        !running
          ? h('div', { className: 'vg-row', style: { marginTop: 12 } }, h('button', { type: 'button', className: 'vg-btn', onClick: () => setTab('overview') }, t('progress.backOverview')))
          : null
      );
    }

    function partialBanner(props = /** @type {any} */ (undefined)) {
      const { partial, current, doTabAction, setPartial } = props;
      if (!partial || !current || partial.id !== current.meta.id) return null;
      return h(
        'div',
        { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } },
        t('partial.failed', { labels: partial.fails.map((f = /** @type {any} */ (undefined)) => f.label).join(t('list.separator')) }),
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
          t('partial.retry')
        ),
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => setPartial(null) }, t('common.close'))
      );
    }
