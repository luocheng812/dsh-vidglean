    function settingsYoutube(props) {
      const { status, settings, settingsMsg, setSettings, account, loadAccount, authedYt, ytFileRef, ytCookieText, setYtCookieText, ytTestBusy, ytTestMsg, testYoutube, saveYtCookieText, onPickYtCookieFile, clearYtCookies, ownYoutubeSave } = props;
      const envYt = status?.env?.youtube || {};
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': 'YouTube 设置' },
        h(accountCard, { kind: 'youtube', account, loadAccount }),
        h(
          'div',
          { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } },
          '为什么 YouTube 没有二维码登录？YouTube 不提供类似 B 站 passport 的本地扫码接口，Google 登录还有风控；这里改为导入浏览器导出的 cookies.txt（Netscape 格式）。'
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '方式 1：导入 cookies.txt 文件'),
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
              '选择 cookies.txt 并导入'
            ),
            h('input', { ref: ytFileRef, type: 'file', accept: '.txt,text/plain', style: { display: 'none' }, onChange: onPickYtCookieFile }),
            h('span', { className: 'vg-hint' }, '文件内容只保存到 DSH 凭据库（本机），不上传。')
          ),
          h('div', { className: 'vg-hint' }, '导出方式：浏览器安装「Get cookies.txt LOCALLY」等扩展 → 打开 youtube.com 并登录 → 导出当前站点 cookies.txt。建议使用 Google 小号。')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-cookie-text' }, '方式 2：直接粘贴 cookies.txt 全文'),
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
            h('button', { type: 'button', className: 'vg-btn', disabled: !ytCookieText.trim(), onClick: saveYtCookieText }, '保存粘贴的 cookies'),
            authedYt ? h('button', { type: 'button', className: 'vg-btn', onClick: clearYtCookies }, '清除 YouTube cookies') : null
          )
        ),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-proxy' }, '代理地址（可选）'),
          h('input', {
            id: 'vg-yt-proxy',
            className: 'vg-input',
            placeholder: '留空自动探测（本机 127.0.0.1:7890 等）；也可填 http://127.0.0.1:7890',
            value: settings.youtubeProxy || '',
            onChange: (e) => setSettings((s) => ({ ...s, youtubeProxy: e.target.value })),
          }),
          h(
            'div',
            { className: 'vg-hint' },
            envYt.proxy ? '当前生效：' + envYt.proxy + (envYt.proxyConfigured ? '（手动配置）' : '（自动探测）') : '未探测到可用代理，可手动填写。'
          ),
          h(
            'div',
            { className: 'vg-row', style: { marginTop: 8 } },
            h('button', { type: 'button', className: 'vg-btn', onClick: testYoutube, disabled: ytTestBusy }, ytTestBusy ? '测试中...' : '测试 YouTube 连通性'),
            ytTestMsg ? h('span', { className: 'vg-muted', role: 'status' }, ytTestMsg) : null
          )
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '下载画质（仅影响 mp4，不影响字幕与转写）'),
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
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownYoutubeSave }, '保存 YouTube 设置'),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }
