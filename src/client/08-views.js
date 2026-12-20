    /* ---------------- study views (all data arrives via one props object) ---------------- */

    function viewOverview(props) {
      const { meta, busy, doDelete, doExport, doTabAction, favBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite } = props;
      if (!meta) return h('div', { className: 'vg-empty' }, '从左侧选择一个视频，或粘贴 B 站 / YouTube 链接开始学习');
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'vg-hero' },
          meta.cover ? h('img', { className: 'vg-cover', src: API + '/cover?id=' + encodeURIComponent(meta.id), alt: '封面', loading: 'lazy' }) : null,
          h(
            'div',
            { style: { minWidth: 0 } },
            h('h1', { className: 'vg-h1' }, meta.title),
            h(
              'div',
              { className: 'vg-meta' },
              h('span', null, 'UP：' + (meta.author || '未知')),
              h('span', null, '时长 ' + clock(meta.duration)),
              meta.pages > 1 ? h('span', null, 'P' + meta.page + ' / 共 ' + meta.pages + ' P') : null,
              h('span', null, '转写：' + (meta.transcriptSource || '未转写') + '（' + (meta.transcriptChars || 0) + ' 字）')
            ),
            h(
              'div',
              { className: 'vg-chips' },
              meta.summary ? h('span', { className: 'vg-chip' }, '✓ AI 总结') : null,
              meta.notes ? h('span', { className: 'vg-chip' }, '✓ 知识点') : null,
              meta.cardCount ? h('span', { className: 'vg-chip' }, '✓ ' + meta.cardCount + ' 张闪卡') : null
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('a', { className: 'vg-btn vg-btn-sm', href: meta.url, target: '_blank', rel: 'noreferrer', style: { textDecoration: 'none' } }, '打开原片'),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doExport }, '导出 Markdown'),
              h(
                'button',
                { className: 'vg-btn vg-btn-sm', onClick: toggleFavorite, disabled: favBusy, 'aria-pressed': Boolean(meta.favorite) },
                meta.favorite ? '★ 已收藏' : '☆ 收藏'
              ),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: () => doTabAction('summary') }, '重做总结'),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doDelete, style: { color: '#e08a8a' } }, '删除')
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('span', { className: 'vg-muted' }, '标签：'),
              (meta.tags || []).map((t) => h('span', { key: t, className: 'vg-tag on' }, '#' + t)),
              h('input', {
                className: 'vg-input',
                style: { maxWidth: 240, padding: '4px 8px', fontSize: 11 },
                placeholder: '逗号分隔，回车保存…',
                value: tagEdit,
                'aria-label': '编辑标签',
                onChange: (e) => setTagEdit(e.target.value),
                onKeyDown: async (e) => {
                  if (e.key === 'Enter') {
                    if (await saveTagsFor(meta.id, tagEdit)) setTagEdit('');
                  }
                },
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'vg-btn vg-btn-sm',
                  onClick: async () => {
                    if (await saveTagsFor(meta.id, tagEdit)) setTagEdit('');
                  },
                },
                '保存标签'
              )
            )
          )
        ),
        meta.desc ? h('div', { className: 'vg-card', style: { fontSize: 12, opacity: 0.75, whiteSpace: 'pre-wrap' } }, meta.desc.slice(0, 500)) : null,
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '开始学习'),
          h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '一条龙生成：AI 总结 → 知识点笔记 → 思维导图 → 闪卡 → 自测题。也可以单独生成。'),
          h(
            'div',
            { className: 'vg-row' },
            h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, 'AI 总结'),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('notes') }, '知识点'),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('cards') }, '闪卡'),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('quiz') }, '自测题')
          )
        ),
        h('div', { className: 'vg-meta', style: { marginTop: 12 } }, h('span', null, '文件目录：' + (meta.files?.mp4 || meta.files?.audio || '（未保存媒体）')))
      );
    }

    function viewSummary(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      if (!current.summary?.text)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有 AI 总结。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, '生成 AI 总结')
        );
      return h('div', { className: 'vg-doc vg-summary' }, h(Markdown, { text: current.summary.text, meta }));
    }

    function viewNotes(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const n = current.notes;
      if (!n)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有知识点笔记。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, '提取知识点')
        );
      const ts = (sec, title) => h('span', { className: 'vg-ts', title: title || '', onClick: () => openAt(meta, sec) }, '[' + clock(sec) + ']');
      const chapterEls = (n.chapters || []).map((c, i) => {
        const points = (c.points || []).map((p, j) =>
          h(
            'li',
            { key: j },
            h('strong', null, p.title),
            '：',
            renderInline(p.detail, meta),
            (p.evidence || []).map((e, k) => h('span', { key: k, className: 'vg-ts', title: e.quote, onClick: () => openAt(meta, e.t) }, '[' + clock(e.t) + ']'))
          )
        );
        return h(
          'div',
          { key: i, style: { marginTop: 16 } },
          h('h3', null, ts(c.start), ' ' + c.title),
          c.summary ? h('p', { style: { opacity: 0.8 } }, c.summary) : null,
          h('ul', null, points)
        );
      });
      const concepts = (n.concepts || []).length
        ? h(
            'div',
            null,
            h('h2', null, '关键概念'),
            h(
              'ul',
              null,
              n.concepts.map((c, i) => h('li', { key: i }, h('strong', null, c.term), '：', c.meaning, ' ', ts(c.t)))
            )
          )
        : null;
      const formulas = (n.formulas || []).length
        ? h(
            'div',
            null,
            h('h2', null, '关键数字 / 公式 / 参数'),
            h(
              'ul',
              null,
              n.formulas.map((f, i) => h('li', { key: i }, h('strong', null, f.name), '：', f.value, f.note ? '（' + f.note + '）' : '', ' ', ts(f.t)))
            )
          )
        : null;
      const tips = (n.tips || []).length
        ? h(
            'div',
            null,
            h('h2', null, '易错点与提醒'),
            h(
              'ul',
              null,
              n.tips.map((t, i) => h('li', { key: i }, t))
            )
          )
        : null;
      const takeaways = (n.takeaways || []).length
        ? h(
            'div',
            null,
            h('h2', null, '核心收获'),
            h(
              'ul',
              null,
              n.takeaways.map((t, i) => h('li', { key: i }, t))
            )
          )
        : null;
      return h('div', { className: 'vg-doc' }, h('h2', null, n.title || meta.title), h('p', null, n.overview), chapterEls, concepts, formulas, tips, takeaways);
    }

    function viewMindmap(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const n = current.notes;
      if (!n || !(n.chapters || []).length)
        return h(
          'div',
          { className: 'vg-empty' },
          '思维导图由知识点笔记自动生成。先提取知识点。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, '提取知识点')
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '点击时间戳可跳回原片对应位置'),
        h(
          'div',
          { className: 'vg-map' },
          h('div', { className: 'vg-map-root' }, '🎯 ' + (n.title || '视频知识结构')),
          (n.chapters || []).map((c, i) =>
            h(
              'div',
              { key: i, className: 'vg-map-branch' },
              h('div', { className: 'vg-map-node' }, h('span', { className: 'vg-ts', onClick: () => openAt(meta, c.start) }, clock(c.start)), h('strong', null, c.title)),
              (c.points || []).map((p, j) =>
                h(
                  'div',
                  { key: j, className: 'vg-map-branch vg-map-leaf' },
                  h('span', { className: 'vg-ts', onClick: () => openAt(meta, p.evidence?.[0]?.t || c.start) }, clock(p.evidence?.[0]?.t || c.start)),
                  ' ' + p.title
                )
              )
            )
          )
        )
      );
    }

    function viewCards(props) {
      const { current, meta, busy, doTabAction, flashOpen, setFlashOpen } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const cards = current.cards || [];
      if (!cards.length)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有复习闪卡。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('cards') }, '生成闪卡')
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 6 } }, '共 ' + cards.length + ' 张 · 点击卡片翻面，先自己回忆答案再对照'),
        cards.map((c, i) =>
          h(
            'div',
            {
              key: i,
              className: 'vg-flash',
              role: 'button',
              tabIndex: 0,
              onClick: () => setFlashOpen((o) => ({ ...o, [i]: !o[i] })),
              onKeyDown: (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setFlashOpen((o) => ({ ...o, [i]: !o[i] }));
                }
              },
            },
            h('div', { className: 'vg-flash-q' }, i + 1 + '. ' + c.q),
            flashOpen[i]
              ? h(
                  'div',
                  { className: 'vg-flash-a' },
                  c.a,
                  c.t
                    ? h(
                        'div',
                        { style: { marginTop: 6 } },
                        h(
                          'span',
                          {
                            className: 'vg-ts',
                            onClick: (e) => {
                              e.stopPropagation();
                              openAt(meta, c.t);
                            },
                          },
                          '[' + clock(c.t) + '] 回看'
                        )
                      )
                    : null
                )
              : h('div', { className: 'vg-flash-tip' }, '点击显示答案' + (c.tag ? ' · ' + c.tag : ''))
          )
        )
      );
    }

    function viewQuiz(props) {
      const { current, meta, busy, doTabAction, quizShow, setQuizShow } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const quiz = current.quiz || [];
      if (!quiz.length)
        return h(
          'div',
          { className: 'vg-empty' },
          '还没有自测题。',
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('quiz') }, '生成自测题')
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '共 ' + quiz.length + ' 题 · 点击题目下方按钮查看答案和解析'),
        quiz.map((q, i) =>
          h(
            'div',
            { key: i, className: 'vg-card' },
            h('div', { style: { fontWeight: 600, marginBottom: 6 } }, i + 1 + '. ' + q.q),
            (q.options || []).map((o, j) => {
              const letter = String.fromCharCode(65 + j);
              const raw = String(o);
              const shown = raw.replace(/^[A-Z][.、)．]\s*/, '');
              const isAns = q.answer === letter || q.answer === raw || q.answer === shown;
              return h('div', { key: j, className: 'vg-opt' + (quizShow[i] && isAns ? ' ok' : '') }, letter + '. ' + shown);
            }),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h(
                'button',
                { className: 'vg-btn vg-btn-sm', onClick: () => setQuizShow((s) => ({ ...s, [i]: s[i] ? '' : q.answer || 'show' })) },
                quizShow[i] ? '收起答案' : '看答案'
              ),
              q.t ? h('span', { className: 'vg-ts', onClick: () => openAt(meta, q.t) }, '[' + clock(q.t) + ']') : null
            ),
            quizShow[i]
              ? h(
                  'div',
                  { style: { marginTop: 8, fontSize: 13, lineHeight: 1.7 } },
                  h('div', null, h('strong', null, '答案：'), q.answer),
                  q.explain ? h('div', null, h('strong', null, '解析：'), q.explain) : null
                )
              : null
          )
        )
      );
    }
