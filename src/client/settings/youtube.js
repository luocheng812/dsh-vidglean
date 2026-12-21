    function settingsYoutube(props) {
      const { status, settings, settingsMsg, setSettings, account, loadAccount, authedYt, ytFileRef, ytCookieText, setYtCookieText, ytTestBusy, ytTestMsg, testYoutube, saveYtCookieText, onPickYtCookieFile, clearYtCookies, ownYoutubeSave } = props;
      const envYt = status?.env?.youtube || {};
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': t('yt.panelAria') },
        h(accountCard, { kind: 'youtube', account, loadAccount }),
        h(
          'div',
          { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } },
          t('yt.whyNoQr')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, t('yt.method1')),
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
              t('yt.chooseFile')
            ),
            h('input', { ref: ytFileRef, type: 'file', accept: '.txt,text/plain', style: { display: 'none' }, onChange: onPickYtCookieFile }),
            h('span', { className: 'vg-hint' }, t('yt.fileHint'))
          ),
          h('div', { className: 'vg-hint' }, t('yt.exportHow'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-cookie-text' }, t('yt.method2')),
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
            h('button', { type: 'button', className: 'vg-btn', disabled: !ytCookieText.trim(), onClick: saveYtCookieText }, t('yt.savePasted')),
            authedYt ? h('button', { type: 'button', className: 'vg-btn', onClick: clearYtCookies }, t('yt.clearCookies')) : null
          )
        ),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-proxy' }, t('yt.proxyLabel')),
          h('input', {
            id: 'vg-yt-proxy',
            className: 'vg-input',
            placeholder: t('yt.proxyPlaceholder'),
            value: settings.youtubeProxy || '',
            onChange: (e) => setSettings((s) => ({ ...s, youtubeProxy: e.target.value })),
          }),
          h(
            'div',
            { className: 'vg-hint' },
            envYt.proxy ? t(envYt.proxyConfigured ? 'yt.proxyCurrentManual' : 'yt.proxyCurrentAuto', { proxy: envYt.proxy }) : t('yt.proxyNone')
          ),
          h(
            'div',
            { className: 'vg-row', style: { marginTop: 8 } },
            h('button', { type: 'button', className: 'vg-btn', onClick: testYoutube, disabled: ytTestBusy }, ytTestBusy ? t('yt.testing') : t('yt.testBtn')),
            ytTestMsg ? h('span', { className: 'vg-muted', role: 'status' }, ytTestMsg) : null
          )
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, t('yt.qualityLabel')),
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
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownYoutubeSave }, t('yt.saveSettings')),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }
