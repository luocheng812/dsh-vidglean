/**
     * @param {VgSettingsViewProps} props
     */
    function settingsYoutube(props) {
      const { status, settings, settingsMsg, setSettings, account, loadAccount, authedYt, ytFileRef, ytCookieText, setYtCookieText, ytTestBusy, ytTestMsg, testYoutube, saveYtCookieText, onPickYtCookieFile, clearYtCookies, ownYoutubeSave } = props;
      const envYt = status?.env?.youtube || /** @type {VgYtEnv} */ ({});
      const loginOn = Boolean(props.ytLogin && props.ytLogin.active);
      const loginWaiting = loginOn && props.ytLogin ? !props.ytLogin.loggedIn : false;
      const [psHost, setPsHost] = useState('');
      const [psProxy, setPsProxy] = useState('');
      const [psHeight, setPsHeight] = useState(720);
      const ps = settings.perSite || {};
      const addPerSite = () => {
        const host = psHost.trim().toLowerCase();
        if (!host) return;
        setSettings((s)=> ({ ...s, perSite: { ...(s.perSite || {}), [host]: { proxy: psProxy.trim() || undefined, maxHeight: Number(psHeight) || 720 } } }));
        setPsHost(''); setPsProxy(''); setPsHeight(720);
      };
      /** @param {string} host */
      const delPerSite = (host) => setSettings((s)=> { const next = { ...(s.perSite || {}) }; delete next[host]; return { ...s, perSite: next }; });
      const perSiteEditor = h('div', { className: 'vg-field', id: 'vg-yt-persite' }, h('div', { className: 'vg-field-label' }, t('yt.perSiteTitle')), h('div', { className: 'vg-hint' }, t('yt.perSiteHint')), Object.entries(ps).map(([host, cfg]) => h('div', { key: host, className: 'vg-row' }, h('code', null, host), h('span', { className: 'vg-muted' }, (cfg.proxy || t('yt.perSiteProxyInherit')) + ' · ' + (cfg.maxHeight || 720) + 'p'), h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => delPerSite(host) }, t('common.delete')))), h('div', { className: 'vg-row' }, h('input', { className: 'vg-input', 'aria-label': t('yt.perSiteHost'), placeholder: 'vimeo.com', value: psHost, onChange: /** @param {VgValueEvent} e */ (e)=> setPsHost(e.target.value) }), h('input', { className: 'vg-input', 'aria-label': t('yt.perSiteProxy'), placeholder: t('yt.genericProxyPlaceholder'), value: psProxy, onChange: /** @param {VgValueEvent} e */ (e)=> setPsProxy(e.target.value) }), h('select', { className: 'vg-input', 'aria-label': t('yt.perSiteHeight'), value: psHeight, onChange: /** @param {VgValueEvent} e */ (e)=> setPsHeight(Number(e.target.value)) }, [360, 480, 720, 1080].map((hg) => h('option', { key: hg, value: hg }, hg + 'p'))), h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: addPerSite }, t('yt.perSiteAdd'))));

      return h(
        'div',
        { className: 'vg-settings-pane' },
        h(accountCard, { kind: 'youtube', account, loadAccount }),
        h(
          'div',
          { className: 'vg-yt-chrome', role: 'region', 'aria-label': t('yt.chromeLogin') },
          h('div', { className: 'vg-yt-chrome-head' }, h('strong', null, '🔐 ' + t('yt.chromeLogin')), loginOn ? h('span', { className: 'vg-badge' }, t('yt.chromeLoginWaiting')) : null),
          h('p', { className: 'vg-hint', style: { margin: '4px 0 8px' } }, t('yt.chromeLoginHint')),
          h(
            'div',
            { className: 'vg-row' },
            loginOn
              ? h('button', { type: 'button', className: 'vg-btn', onClick: props.cancelChromeLogin }, t('yt.chromeLoginCancel'))
              : h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: props.startChromeLogin, disabled: Boolean(props.ytLoginBusy) }, props.ytLoginBusy ? t('yt.chromeLoginOpening') : '🔐 ' + t('yt.chromeLogin')),
            loginWaiting ? null : h('span', { className: 'vg-hint' }, t('yt.freeHint'))
          ),
          props.ytLoginMsg ? h('div', { className: 'vg-muted', role: 'status', style: { marginTop: 6 } }, props.ytLoginMsg) : null
        ),
        h('div', { className: 'vg-sep' }),
        h('div', { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } }, t('yt.freeHint')),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-browser' }, t('yt.browserLabel')),
          h(
            'div',
            { className: 'vg-row' },
            h(
              'select',
              {
                id: 'vg-yt-browser',
                className: 'vg-input',
                value: settings.youtubeBrowser || '',
                onChange: /** @param {VgValueEvent} e */ (e)=> setSettings((s)=> ({ ...s, youtubeBrowser: e.target.value })),
              },
              [
                ['', t('yt.browserNone')],
                ['chrome', 'Chrome'],
                ['edge', 'Edge'],
                ['firefox', 'Firefox'],
                ['brave', 'Brave'],
                ['chromium', 'Chromium'],
                ['opera', 'Opera'],
                ['vivaldi', 'Vivaldi'],
              ].map(([k, l]) => h('option', { key: k, value: k }, l))
            ),
            h(
              'button',
              { type: 'button', className: 'vg-btn', onClick: testYoutube, disabled: ytTestBusy },
              ytTestBusy ? t('yt.testing') : settings.youtubeBrowser ? t('yt.browserTestBtn') : t('yt.testBtn')
            )
          ),
          h('div', { className: 'vg-hint' }, t('yt.browserHint')),
          ytTestMsg ? h('div', { className: 'vg-muted', role: 'status' }, ytTestMsg) : null
        ),
        h(
          'div',
          { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } },
          t('yt.whyNoQr')
        ),
        h(
          'div',
          { className: 'vg-field', role: 'group', 'aria-labelledby': 'vg-yt-method1' },
          h('div', { className: 'vg-field-label', id: 'vg-yt-method1' }, t('yt.method1')),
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
            h('input', {
              ref: ytFileRef,
              type: 'file',
              accept: '.txt,text/plain',
              style: { display: 'none' },
              'aria-label': t('yt.chooseFile'),
              onChange: onPickYtCookieFile,
            }),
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
            onChange: /** @param {VgValueEvent} e */ (e)=> setYtCookieText(e.target.value),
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
            onChange: /** @param {VgValueEvent} e */ (e)=> setSettings((s)=> ({ ...s, youtubeProxy: e.target.value })),
          }),
          h(
            'div',
            { className: 'vg-hint' },
            envYt.proxy ? t(envYt.proxyConfigured ? 'yt.proxyCurrentManual' : 'yt.proxyCurrentAuto', { proxy: envYt.proxy }) : t('yt.proxyNone')
          ),
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-yt-quality-label' }, t('yt.qualityLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-yt-quality-label' },
            [360, 480, 720, 1080].map((hgt) =>
              h(
                'button',
                {
                  key: hgt,
                  type: 'button',
                  className: 'vg-seg-btn' + ((settings.youtubeMaxHeight || 720) === hgt ? ' on' : ''),
                  'aria-pressed': (settings.youtubeMaxHeight || 720) === hgt,
                  onClick: () => setSettings((s)=> ({ ...s, youtubeMaxHeight: hgt })),
                },
                hgt + 'p'
              )
            )
          )
        ),
        h(
          'div',
          { className: 'vg-sep' },
          // Other yt-dlp sites (generic adapter): own proxy and max height, falling
          // back to YouTube's values when left empty/default.
          h('div', { className: 'vg-field' },
            h('h3', { style: { fontSize: 13, margin: '0 0 4px' } }, t('yt.genericTitle')),
            h('div', { className: 'vg-hint', style: { marginBottom: 4 } }, t('yt.genericHint'))
          ),
          h(
            'div',
            { className: 'vg-field' },
            h('label', { htmlFor: 'vg-generic-proxy' }, t('yt.genericProxyLabel')),
            h('input', {
              id: 'vg-generic-proxy',
              className: 'vg-input',
              placeholder: t('yt.genericProxyPlaceholder'),
              value: settings.genericProxy || '',
              onChange: /** @param {VgValueEvent} e */ (e)=> setSettings((s)=> ({ ...s, genericProxy: e.target.value })),
            }),
            h('div', { className: 'vg-hint' }, t('yt.genericProxyHint'))
          ),
          h(
            'div',
            { className: 'vg-field' },
            h('label', { htmlFor: 'vg-generic-maxheight' }, t('yt.genericQualityLabel')),
            h(
              'select',
              {
                id: 'vg-generic-maxheight',
                className: 'vg-input',
                value: settings.genericMaxHeight || 720,
                onChange: /** @param {VgValueEvent} e */ (e)=> setSettings((s)=> ({ ...s, genericMaxHeight: Number(e.target.value) })),
              },
              [360, 480, 720, 1080].map((hgt) => h('option', { key: hgt, value: hgt }, hgt + 'p'))
            )
          ),
          perSiteEditor,
          h(
            'div',
            { className: 'vg-row' },
            h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownYoutubeSave }, t('yt.saveSettings')),
            settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
          )
        )
      );
    }
