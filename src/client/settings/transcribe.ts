/**
     * @param {VgSettingsViewProps} props
     */
    function settingsTranscribe(props) {
      const { status, settings, settingsMsg, setSettings, ownTranscribeSave } = props;
      const m = status?.model;
      // tiny/base/small/medium/large-v3 match the host allow-list; keep an unknown
      // persisted value visible (and pressed) instead of hiding the current setting.
      const models = ['tiny', 'base', 'small', 'medium', 'large-v3'];
      if (settings.asrModel && !models.includes(settings.asrModel)) models.push(settings.asrModel);
      return h(
        'div',
        { className: 'vg-settings-pane' },
        h('div', { className: 'vg-hint' }, t('tr.scopeHint')),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-tr-model-label' }, t('tr.modelLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-tr-model-label' },
            models.map((mm) =>
              h(
                'button',
                {
                  key: mm,
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.asrModel === mm ? ' on' : ''),
                  'aria-pressed': settings.asrModel === mm,
                  onClick: () => setSettings((s)=> ({ ...s, asrModel: mm })),
                },
                mm
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.modelHint'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-tr-lang-label' }, t('tr.langLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-tr-lang-label' },
            /** @type {Array<[string, string]>} */
            ([
              ['zh', t('tr.lang.zh')],
              ['en', t('tr.lang.en')],
              ['auto', t('tr.lang.auto')],
            ]).map(([v, l]) =>
              h(
                'button',
                {
                  key: v,
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.language === v ? ' on' : ''),
                  'aria-pressed': settings.language === v,
                  onClick: () => setSettings((s)=> ({ ...s, language: v })),
                },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.langHint'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-tr-media-label' }, t('tr.mediaLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-tr-media-label' },
            /** @type {Array<[boolean, string]>} */
            ([
              [true, t('tr.keepBoth')],
              [false, t('tr.audioOnly')],
            ]).map(([v, l]) =>
              h(
                'button',
                {
                  key: String(v),
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.keepMedia === v ? ' on' : ''),
                  'aria-pressed': settings.keepMedia === v,
                  onClick: () => setSettings((s)=> ({ ...s, keepMedia: v })),
                },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.mediaHint'))
        ),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('tr.currentModel')),
          h('div', { className: 'vg-muted' }, m ? t('tr.modelProvider', { provider: m.provider, model: m.model }) : t('tr.modelNone')),
          h('div', { className: 'vg-hint' }, t('tr.modelHint2'))
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownTranscribeSave }, t('tr.save')),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }
