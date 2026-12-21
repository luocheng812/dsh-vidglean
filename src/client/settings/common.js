    /* ---------------- settings chrome: tab bar, heading, account status card ---------------- */
    function settingsTabSub(k, props) {
      const { account, settings, status, storage } = props;
      const acc = status?.account;
      if (k === 'bili') return acc?.bilibili?.loggedIn ? t('settings.sub.loggedIn') : t('settings.sub.loggedOut');
      if (k === 'youtube') {
        const c = account?.youtube?.cookies;
        return c?.configured ? t('settings.sub.configured') : t('settings.sub.notConfigured');
      }
      if (k === 'transcribe') return t('settings.sub.transcribe', { model: settings.asrModel || 'small' });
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
        { className: 'vg-subtabs', role: 'tablist', 'aria-label': t('settings.tablistAria') },
        SETTINGS_TABS.map(([k, lk]) =>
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
            h('span', null, t(lk)),
            h('span', { className: 'vg-subtab-sub' }, ' · ' + settingsTabSub(k, { account, settings, status, storage }))
          )
        )
      );
    }

    function settingsHead() {
      return h(
        'div',
        { className: 'vg-sec-head' },
        h('h2', { className: 'vg-sec-title' }, t('settings.title')),
        h('div', { className: 'vg-muted' }, t('settings.subtitle'))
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
        title = on ? t('account.bili.loggedIn', { name: acc.uname || t('account.uid', { id: acc.mid }), level: acc.level != null ? ' · Lv' + acc.level : '' }) : t('account.bili.loggedOut');
        sub = on ? t('account.bili.subOn') : t('account.bili.subOff');
      } else {
        on = Boolean(acc && acc.cookies && acc.cookies.configured);
        title = on ? t('account.yt.titleOn') : t('account.yt.titleOff');
        sub = on ? t('account.yt.subOn', { size: fmtBytes(acc.cookies.bytes) }) : t('account.yt.subOff');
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
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: loadAccount }, t('account.refresh'))
      );
    }
