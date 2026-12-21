    function settingsTranscribe(props) {
      const { status, settings, settingsMsg, setSettings, ownTranscribeSave } = props;
      const m = status?.model;
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': t('tr.panelAria') },
        h('div', { className: 'vg-hint' }, t('tr.scopeHint')),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, t('tr.modelLabel')),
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
          h('div', { className: 'vg-hint' }, t('tr.modelHint'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, t('tr.langLabel')),
          h(
            'div',
            { className: 'vg-seg' },
            [
              ['zh', t('tr.lang.zh')],
              ['en', t('tr.lang.en')],
              ['auto', t('tr.lang.auto')],
            ].map(([v, l]) =>
              h(
                'button',
                { key: v, type: 'button', className: 'vg-seg-btn' + (settings.language === v ? ' on' : ''), onClick: () => setSettings((s) => ({ ...s, language: v })) },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.langHint'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, t('tr.mediaLabel')),
          h(
            'div',
            { className: 'vg-seg' },
            [
              [true, t('tr.keepBoth')],
              [false, t('tr.audioOnly')],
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
