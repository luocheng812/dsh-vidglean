    function settingsBili(props) {
      const { account, loadAccount, qr, qrMsg, qrLeft, settings, settingsMsg, setSettings, openBiliQr, closeBiliQr, ownBiliSave, biliLogout } = props;
      const acc = account?.bilibili;
      const loggedIn = Boolean(acc && acc.loggedIn);
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': 'B 站设置' },
        h(accountCard, { kind: 'bilibili', account, loadAccount }),
        h(
          'div',
          { className: 'vg-row', style: { marginTop: 12 } },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: openBiliQr }, qr ? '刷新二维码' : '扫码登录 B 站'),
          qr ? h('button', { type: 'button', className: 'vg-btn', onClick: closeBiliQr }, '关闭二维码') : null,
          loggedIn || settings.hasCookie ? h('button', { type: 'button', className: 'vg-btn', onClick: biliLogout }, loggedIn ? '退出登录' : '清除失效登录') : null
        ),
        qr
          ? h(
              'div',
              {
                className: 'vg-qr-box',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': 'B 站扫码登录',
                tabIndex: -1,
                onKeyDown: (ev) => {
                  if (ev.key === 'Escape') closeBiliQr();
                },
              },
              qr.dataUrl
                ? h('img', { className: 'vg-qr-img', src: qr.dataUrl, alt: 'B站登录二维码', width: 200, height: 200 })
                : qr.url
                  ? h('div', { className: 'vg-hint' }, '二维码图片生成失败。请复制此链接到 B 站 App 打开：' + qr.url)
                  : null,
              h(
                'div',
                { style: { flex: 1, minWidth: 180 } },
                h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '用 B 站手机 App 扫码并确认登录'),
                h('div', { className: 'vg-hint', 'aria-live': 'polite' }, qrMsg || '二维码约 3 分钟有效。'),
                qrLeft > 0 ? h('div', { className: 'vg-hint' }, '剩余 ' + Math.floor(qrLeft / 60) + ' 分 ' + (qrLeft % 60) + ' 秒') : null,
                h('div', { className: 'vg-hint' }, '扫码登录只获取 SESSDATA 等登录 Cookie，保存在 DSH 凭据库（仅本机）。建议使用 B 站小号。按 Esc 关闭。')
              )
            )
          : qrMsg
            ? h('div', { className: 'vg-hint', style: { margin: '8px 0' }, 'aria-live': 'polite' }, qrMsg)
            : null,
        h('div', { className: 'vg-sep' }),
        h(
          'details',
          { className: 'vg-details' },
          h('summary', null, '手动填写 SESSDATA（可选，扫码登录的降级方式）'),
          h(
            'div',
            { className: 'vg-field', style: { marginTop: 8 } },
            h('label', { htmlFor: 'vg-bili-cookie' }, '只粘贴 SESSDATA 一个值，不要粘贴整段 Cookie'),
            h('input', {
              id: 'vg-bili-cookie',
              type: 'password',
              autoComplete: 'off',
              spellCheck: false,
              className: 'vg-input',
              placeholder: settings.hasCookie ? '已保存（留空表示不修改）' : 'SESSDATA=... 或 SESSDATA 的值',
              value: settings.cookie,
              onChange: (e) => setSettings((s) => ({ ...s, cookie: e.target.value })),
            }),
            h('div', { className: 'vg-hint' }, '获取方式：浏览器登录 B 站 → 开发者工具 → Application → Cookies → 复制 SESSDATA。只保存这一个值，不会上传。')
          )
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownBiliSave }, '保存 B 站设置'),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }
