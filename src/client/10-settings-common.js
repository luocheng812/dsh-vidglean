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
