    /* ---------------- header and library sidebar ---------------- */
    function appHeader(props) {
      const { status, tab, url, busy, error, packMsg, packBusy, setUrl, setError, setSettingsTab, setTab, openSettings, backFromSettings, doLearn, exportKnowledgePack } = props;
      return h(
        'div',
        { className: 'vg-head' },
        h(
          'div',
          { className: 'vg-head-top' },
          h(
            'div',
            null,
            h('h1', { className: 'vg-title' }, '观笺', h('span', { className: 'vg-ver' }, 'v' + (status?.version || '?'))),
            h('div', { className: 'vg-sub' }, 'B 站 / YouTube · 视频音频下载 · 字幕或本机语音转写 · AI 总结 · 知识点 · 思维导图 · 闪卡 · 自测 · 带时间戳追问')
          ),
          h(
            'div',
            { className: 'vg-pills' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.bilibili?.loggedIn ? ' ok' : ''),
                title: '打开 B 站登录设置',
                onClick: () => {
                  setSettingsTab('bili');
                  openSettings();
                },
              },
              '● B 站：' + (status?.account?.bilibili?.title || '未登录')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.youtube?.cookiesOk ? ' ok' : ''),
                title: '打开 YouTube 设置',
                onClick: () => {
                  setSettingsTab('youtube');
                  openSettings();
                },
              },
              '● YouTube：' + (status?.account?.youtube?.title || '未配置 cookies')
            )
          )
        ),
        tab === 'settings'
          ? h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('button', { type: 'button', className: 'vg-btn', onClick: backFromSettings, style: { display: 'inline' } }, '← 返回资料库'),
              h('span', { className: 'vg-muted' }, '设置仅影响新任务；正在运行的任务继续用开始时的配置。')
            )
          : h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('input', {
                className: 'vg-input',
                placeholder: '粘贴 B 站 / YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED 等）...',
                value: url,
                onChange: (e) => setUrl(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && !busy) doLearn(false);
                },
                disabled: !!busy,
              }),
              h('button', { className: 'vg-btn vg-btn-primary', onClick: () => doLearn(false), disabled: !!busy }, busy ? '处理中...' : '一键学习'),
              h('button', { className: 'vg-btn', onClick: () => doLearn(true), disabled: !!busy, title: '只下载/转写，不调用模型' }, '仅转写'),
              h('button', { className: 'vg-btn', onClick: openSettings, 'aria-label': '打开设置' }, '⚙ 设置'),
              h(
                'button',
                { type: 'button', className: 'vg-btn', onClick: exportKnowledgePack, disabled: packBusy, title: '导出只读知识包（文本 + manifest，不含媒体/Cookie）' },
                packBusy ? '打包中…' : '导出知识包'
              )
            ),
        packMsg ? h('div', { className: 'vg-banner', role: 'status' }, packMsg) : null,
        error
          ? h('div', { className: 'vg-banner err', role: 'alert' }, error, ' ', h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setError('') }, '关闭'))
          : null,
        busy
          ? h(
              'div',
              { className: 'vg-banner' },
              '⏳ ' + busy + '  点击这里查看实时日志',
              ' ',
              h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setTab('progress') }, '查看')
            )
          : null
      );
    }

    function libraryPane(props) {
      const {
        library, visibleLibrary, current, libFilter, libStatus, libTag, libQuery,
        kbSearchHits, kbSearchQ, kbSearchBusy, filtersActive,
        clearFilters, clearKbSearch, runKbSearch, openVideo,
        setLibFilter, setLibStatus, setLibTag, setLibQuery,
      } = props;
      return h(
        'div',
        { className: 'vg-lib' },
        h(
          'div',
          { className: 'vg-lib-head' },
          h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.7 } }, '我的资料库（' + library.length + '）'),
          h(
            'div',
            { className: 'vg-lib-filter', role: 'tablist', 'aria-label': '按平台筛选资料库' },
            (() => {
              const hasGeneric = library.some((v) => !['bilibili', 'youtube'].includes(v.platform));
              const tabs = [
                ['all', '全部'],
                ['bilibili', 'B 站'],
                ['youtube', 'YouTube'],
              ];
              if (hasGeneric) tabs.push(['generic', '其他站点']);
              return tabs.map(([k, l]) => {
                const n =
                  k === 'all'
                    ? library.length
                    : library.filter((v) => (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') === k).length;
                return h(
                  'button',
                  {
                    key: k,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': libFilter === k,
                    className: 'vg-filter-btn' + (libFilter === k ? ' on' : ''),
                    onClick: () => setLibFilter(k),
                  },
                  l + ' ' + n
                );
              });
            })()
          ),
          h(
            'select',
            { className: 'vg-input vg-lib-status', 'aria-label': '按学习状态筛选', value: libStatus, onChange: (e) => setLibStatus(e.target.value) },
            [
              ['any', '全部状态'],
              ['done', '已学完'],
              ['pending', '待生成'],
              ['untranscribed', '未转写'],
              ['failed', '失败'],
            ].map(([k, l]) => h('option', { key: k, value: k }, l))
          ),
          h(
            'div',
            { className: 'vg-row', style: { gap: 4 } },
            h('input', {
              className: 'vg-input vg-lib-search',
              type: 'search',
              placeholder: '搜索标题 / 作者 / 视频 ID...',
              value: libQuery,
              onChange: (e) => setLibQuery(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter') runKbSearch();
              },
              'aria-label': '搜索资料库',
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-btn vg-btn-sm',
                onClick: runKbSearch,
                disabled: kbSearchBusy || !libQuery.trim(),
                title: '不只是标题：搜总结、笔记、概念与转写正文',
              },
              kbSearchBusy ? '…' : '搜正文'
            )
          ),
          h(
            'div',
            { className: 'vg-lib-count' },
            '显示 ' + visibleLibrary.length + ' / 共 ' + library.length + ' 条' + (libTag ? ' · #' + libTag : ''),
            filtersActive ? h('button', { type: 'button', className: 'vg-link-btn', onClick: clearFilters }, '清除全部筛选') : null
          ),
          kbSearchHits !== null
            ? h(
                'div',
                { className: 'vg-kb-hits' },
                h(
                  'div',
                  { className: 'vg-muted' },
                  '全库正文搜索「' + (kbSearchQ || libQuery) + '」：' + kbSearchHits.length + ' 条命中 ',
                  h('button', { type: 'button', className: 'vg-link-btn', onClick: clearKbSearch }, '清除')
                ),
                kbSearchHits.slice(0, 8).map((hit) =>
                  h(
                    'button',
                    {
                      key: hit.id,
                      type: 'button',
                      className: 'vg-kb-hit',
                      onClick: () => {
                        openVideo(hit.id);
                        clearKbSearch();
                      },
                    },
                    h('strong', null, hit.title),
                    h('div', { className: 'vg-muted' }, (hit.snippet || '').slice(0, 110))
                  )
                )
              )
            : null
        ),
        h(
          'div',
          { className: 'vg-lib-list' },
          !library.length
            ? h('div', { className: 'vg-lib-empty' }, '还没有学习记录。', h('br'), '在上方粘贴 B 站或 YouTube 链接，点「一键学习」。')
            : visibleLibrary.length
              ? visibleLibrary.map((v) =>
                  h(
                    'div',
                    {
                      key: v.id,
                      role: 'button',
                      tabIndex: 0,
                      className: 'vg-lib-item' + (current?.meta?.id === v.id ? ' on' : ''),
                      onClick: (ev) => {
                        if (ev.target !== ev.currentTarget) return;
                        openVideo(v.id);
                      },
                      onKeyDown: (ev) => {
                        if (ev.target !== ev.currentTarget) return;
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          openVideo(v.id);
                        }
                      },
                    },
                    h('div', { className: 'vg-lib-t' }, v.title),
                    h(
                      'div',
                      { className: 'vg-lib-m' },
                      v.favorite ? h('span', { title: '已收藏' }, '★') : null,
                      h('span', { className: 'vg-platform ' + platformClass(v.platform) }, platformLabel(v.platform)),
                      h('span', null, v.author || ''),
                      h('span', null, clock(v.duration)),
                      v.hasSummary ? h('span', { className: 'vg-badge' }, '总结') : null,
                      v.hasNotes ? h('span', { className: 'vg-badge' }, '笔记') : null
                    ),
                    v.tags && v.tags.length
                      ? h(
                          'div',
                          { className: 'vg-lib-tags' },
                          v.tags.slice(0, 5).map((t) =>
                            h(
                              'button',
                              {
                                key: t,
                                type: 'button',
                                className: 'vg-tag',
                                onClick: (ev) => {
                                  ev.stopPropagation();
                                  setLibTag(t === libTag ? '' : t);
                                  setLibQuery('');
                                },
                              },
                              '#' + t
                            )
                          )
                        )
                      : null
                  )
                )
              : h(
                  'div',
                  { className: 'vg-lib-empty' },
                  '没有符合条件的视频。',
                  h('br'),
                  h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters, style: { marginTop: 8 } }, '清除全部筛选')
                )
        )
      );
    }
