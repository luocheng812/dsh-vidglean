    /* ---------------- study views (all data arrives via one props object) ---------------- */

    // Timestamp chips are keyboard-operable: role=button + Enter/Space with the
    // activation keys stopped so they cannot reach an enclosing control.
    function tsA11y(onActivate = /** @type {any} */ (undefined)) {
      return {
        role: 'button',
        tabIndex: 0,
        onKeyDown: (e = /** @type {any} */ (undefined)) => {
          if (isActivationKey(e)) {
            e.preventDefault();
            e.stopPropagation();
            onActivate();
          }
        },
        onClick: onActivate,
      };
    }
    function viewOverview(props = /** @type {any} */ (undefined)) {
      const { meta, busy, doDelete, doExport, doTabAction, favBusy, reviewBusy, saveTagsFor, setTagEdit, tagEdit, toggleFavorite, saveCollectionsFor, setCollectionEdit, collectionEdit, setReviewState } = props;
      if (!meta) return h('div', { className: 'vg-empty' }, t('overview.pick'));
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'vg-hero' },
          meta.cover ? h('img', { className: 'vg-cover', src: API + '/cover?id=' + encodeURIComponent(meta.id), alt: t('overview.coverAlt'), loading: 'lazy' }) : null,
          h(
            'div',
            { style: { minWidth: 0 } },
            h('h1', { className: 'vg-h1' }, meta.title),
            h(
              'div',
              { className: 'vg-meta' },
              h('span', null, t('overview.up', { name: meta.author || t('overview.unknown') })),
              h('span', null, t('overview.duration', { time: clock(meta.duration) })),
              meta.pages > 1 ? h('span', null, t('overview.pages', { page: meta.page, pages: meta.pages })) : null,
              h('span', null, t('overview.transcript', { source: meta.transcriptSource || t('overview.notTranscribed'), chars: meta.transcriptChars || 0 }))
            ),
            h(
              'div',
              { className: 'vg-chips' },
              meta.summary ? h('span', { className: 'vg-chip' }, t('overview.chipSummary')) : null,
              meta.notes ? h('span', { className: 'vg-chip' }, t('overview.chipNotes')) : null,
              meta.cardCount ? h('span', { className: 'vg-chip' }, t('overview.chipCards', { n: meta.cardCount })) : null
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              isHttpUrl(meta.url) ? h('a', { className: 'vg-btn vg-btn-sm', href: meta.url, target: '_blank', rel: 'noreferrer', style: { textDecoration: 'none' } }, t('overview.openSource')) : null,
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doExport, disabled: Boolean(busy) }, t('overview.exportMarkdown')),
              h(
                'button',
                { className: 'vg-btn vg-btn-sm', onClick: toggleFavorite, disabled: favBusy, 'aria-pressed': Boolean(meta.favorite) },
                meta.favorite ? t('overview.favorited') : t('overview.favorite')
              ),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: () => doTabAction('summary'), disabled: Boolean(busy) }, t('overview.redoSummary')),
              h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-btn-delete', onClick: doDelete, disabled: Boolean(busy) }, t('common.delete'))
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('span', { className: 'vg-muted' }, t('overview.tagsLabel')),
              (meta.tags || []).map((t = /** @type {any} */ (undefined)) => h('span', { key: t, className: 'vg-tag on' }, '#' + t)),
              h('input', {
                className: 'vg-input',
                style: { maxWidth: 240, padding: '4px 8px', fontSize: 11 },
                placeholder: t('overview.tagsPlaceholder'),
                value: tagEdit,
                'aria-label': t('overview.tagsAria'),
                onChange: (e = /** @type {any} */ (undefined)) => setTagEdit(e.target.value),
                onKeyDown: async (e = /** @type {any} */ (undefined)) => {
                  if (e.key === 'Enter' && !isImeComposing(e)) {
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
                t('overview.saveTags')
              )
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('span', { className: 'vg-muted' }, t('overview.collectionsLabel')),
              (meta.collections || []).length
                ? (meta.collections || []).map((c = /** @type {any} */ (undefined)) => h('span', { key: c, className: 'vg-chip' }, '📁 ' + c))
                : h('span', { className: 'vg-muted' }, t('overview.noCollections')),
              h('input', {
                className: 'vg-input',
                style: { maxWidth: 260, padding: '4px 8px', fontSize: 11 },
                placeholder: t('overview.collectionsPlaceholder'),
                value: collectionEdit,
                'aria-label': t('overview.collectionsAria'),
                onChange: (e = /** @type {any} */ (undefined)) => setCollectionEdit(e.target.value),
                onKeyDown: async (e = /** @type {any} */ (undefined)) => {
                  if (e.key === 'Enter' && !isImeComposing(e)) {
                    if (await saveCollectionsFor(meta.id, collectionEdit)) setCollectionEdit('');
                  }
                },
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'vg-btn vg-btn-sm',
                  onClick: async () => {
                    if (await saveCollectionsFor(meta.id, collectionEdit)) setCollectionEdit('');
                  },
                },
                t('overview.saveCollections')
              )
            ),
            (() => {
              const rv = reviewOf(meta.review);
              return h(
                'div',
                { style: { marginTop: 8 } },
                h(
                  'div',
                  { className: 'vg-row' },
                  h('span', { className: 'vg-muted' }, t('overview.reviewTitle') + t('punct.colon')),
                  h(
                    'div',
                    { className: 'vg-seg', role: 'group', 'aria-label': t('overview.reviewAria') },
                    REVIEW_STATES.map((s) =>
                      h(
                        'button',
                        {
                          key: s,
                          type: 'button',
                          className: 'vg-seg-btn' + (rv.state === s ? ' on' : ''),
                          'aria-pressed': rv.state === s,
                          disabled: Boolean(reviewBusy || busy),
                          onClick: () => setReviewState(s),
                        },
                        t('overview.reviewState.' + s)
                      )
                    )
                  ),
                  h('span', { className: 'vg-muted' }, rv.count ? t('overview.reviewCount', { n: rv.count }) : t('overview.reviewCountNone')),
                  rv.lastReviewedAt ? h('span', { className: 'vg-muted' }, t('overview.reviewLast', { date: rv.lastReviewedAt.slice(0, 10) })) : null
                ),
                h('div', { className: 'vg-hint' }, t('overview.reviewHint'))
              );
            })(),
          )
        ),
        meta.desc ? h('div', { className: 'vg-card', style: { fontSize: 12, opacity: 0.75, whiteSpace: 'pre-wrap' } }, meta.desc.slice(0, 500)) : null,
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('overview.startLearning')),
          h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('overview.learnPipeline')),
          h(
            'div',
            { className: 'vg-row' },
            h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, t('overview.aiSummaryBtn')),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('notes') }, t('overview.notesBtn')),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('cards') }, t('overview.cardsBtn')),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('quiz') }, t('overview.quizBtn'))
          )
        ),
        h('div', { className: 'vg-meta', style: { marginTop: 12 } }, h('span', null, t('overview.filesDir', { path: meta.files?.mp4 || meta.files?.audio || t('overview.noMedia') })))
      );
    }

    function viewSummary(props = /** @type {any} */ (undefined)) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      if (!current.summary?.text)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.summary'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, t('action.generateSummary'))
        );
      return h('div', { className: 'vg-doc vg-summary' }, h(Markdown, { text: current.summary.text, meta }));
    }

    function viewNotes(props = /** @type {any} */ (undefined)) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const n = current.notes;
      if (!n)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.notes'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, t('action.extractNotes'))
        );
      const ts = (sec = /** @type {any} */ (undefined), title = /** @type {any} */ (undefined)) => h('span', { className: 'vg-ts', title: title || '', ...tsA11y(() => openAt(meta, sec)) }, '[' + clock(sec) + ']');
      const chapterEls = (n.chapters || []).map((c = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) => {
        const points = (c.points || []).map((p = /** @type {any} */ (undefined), j = /** @type {any} */ (undefined)) =>
          h(
            'li',
            { key: j },
            h('strong', null, p.title),
            t('punct.colon'),
            renderInline(p.detail, meta),
            (p.evidence || []).map((e = /** @type {any} */ (undefined), k = /** @type {any} */ (undefined)) => h('span', { key: k, className: 'vg-ts', title: e.quote, ...tsA11y(() => openAt(meta, e.t)) }, '[' + clock(e.t) + ']'))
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
            h('h2', null, t('notes.keyConcepts')),
            h(
              'ul',
              null,
              n.concepts.map((c = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) => h('li', { key: i }, h('strong', null, c.term), t('punct.colon'), c.meaning, ' ', ts(c.t)))
            )
          )
        : null;
      const formulas = (n.formulas || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.keyFormulas')),
            h(
              'ul',
              null,
              n.formulas.map((f = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) => h('li', { key: i }, h('strong', null, f.name), t('punct.colon'), f.value, f.note ? t('notes.parenthetical', { note: f.note }) : '', ' ', ts(f.t)))
            )
          )
        : null;
      const tips = (n.tips || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.tips')),
            h(
              'ul',
              null,
              n.tips.map((t = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) => h('li', { key: i }, t))
            )
          )
        : null;
      const takeaways = (n.takeaways || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.takeaways')),
            h(
              'ul',
              null,
              n.takeaways.map((t = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) => h('li', { key: i }, t))
            )
          )
        : null;
      return h('div', { className: 'vg-doc' }, h('h2', null, n.title || meta.title), h('p', null, n.overview), chapterEls, concepts, formulas, tips, takeaways);
    }

    function viewMindmap(props = /** @type {any} */ (undefined)) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const n = current.notes;
      if (!n || !(n.chapters || []).length)
        return h(
          'div',
          { className: 'vg-empty' },
          t('mindmap.needsNotes'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, t('action.extractNotes'))
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('mindmap.timestampHint')),
        h(
          'div',
          { className: 'vg-map' },
          h('div', { className: 'vg-map-root' }, '🎯 ' + (n.title || t('mindmap.rootFallback'))),
          (n.chapters || []).map((c = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) =>
            h(
              'div',
              { key: i, className: 'vg-map-branch' },
              h('div', { className: 'vg-map-node' }, h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, c.start)) }, clock(c.start)), h('strong', null, c.title)),
              (c.points || []).map((p = /** @type {any} */ (undefined), j = /** @type {any} */ (undefined)) =>
                h(
                  'div',
                  { key: j, className: 'vg-map-branch vg-map-leaf' },
                  h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, p.evidence?.[0]?.t || c.start)) }, clock(p.evidence?.[0]?.t || c.start)),
                  ' ' + p.title
                )
              )
            )
          )
        )
      );
    }

    function viewCards(props = /** @type {any} */ (undefined)) {
      const { current, meta, busy, doTabAction, flashOpen, setFlashOpen } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const cards = current.cards || [];
      if (!cards.length)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.cards'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('cards') }, t('action.generateCards'))
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 6 } }, t('cards.countHint', { n: cards.length })),
        cards.map((c = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) => {
          const open = Boolean(flashOpen[i]);
          // The question block is a native disclosure button (Enter/Space come for
          // free). The answer region is its sibling, so the timestamp chip inside
          // it is never nested inside another button.
          const answerId = 'vg-flash-a-' + i;
          return h(
            'div',
            { key: i, className: 'vg-flash' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-flash-toggle',
                'aria-expanded': open,
                'aria-controls': answerId,
                onClick: () => setFlashOpen((o = /** @type {any} */ (undefined)) => ({ ...o, [i]: !o[i] })),
              },
              h('span', { className: 'vg-flash-q' }, i + 1 + '. ' + c.q),
              h('span', { className: 'vg-flash-tip' }, open ? t('quiz.hideAnswer') : t('cards.showAnswer') + (c.tag ? ' · ' + c.tag : ''))
            ),
            h(
              'div',
              { id: answerId },
              open
                ? h(
                    'div',
                    { className: 'vg-flash-a' },
                    c.a,
                    c.t
                      ? h('div', { style: { marginTop: 6 } }, h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, c.t)) }, t('cards.review', { time: clock(c.t) })))
                      : null
                  )
                : null
            )
          );
        })
      );
    }

    function viewQuiz(props = /** @type {any} */ (undefined)) {
      const { current, meta, busy, doTabAction, quizShow, setQuizShow } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const quiz = current.quiz || [];
      if (!quiz.length)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.quiz'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('quiz') }, t('action.generateQuiz'))
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('quiz.countHint', { n: quiz.length })),
        quiz.map((q = /** @type {any} */ (undefined), i = /** @type {any} */ (undefined)) =>
          h(
            'div',
            { key: i, className: 'vg-card' },
            h('div', { style: { fontWeight: 600, marginBottom: 6 } }, i + 1 + '. ' + q.q),
            (q.options || []).map((o = /** @type {any} */ (undefined), j = /** @type {any} */ (undefined)) => {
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
                { className: 'vg-btn vg-btn-sm', onClick: () => setQuizShow((s = /** @type {any} */ (undefined)) => ({ ...s, [i]: s[i] ? '' : q.answer || 'show' })) },
                quizShow[i] ? t('quiz.hideAnswer') : t('quiz.showAnswer')
              ),
              q.t ? h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, q.t)) }, '[' + clock(q.t) + ']') : null
            ),
            quizShow[i]
              ? h(
                  'div',
                  { style: { marginTop: 8, fontSize: 13, lineHeight: 1.7 } },
                  h('div', null, h('strong', null, t('quiz.answer')), q.answer),
                  q.explain ? h('div', null, h('strong', null, t('quiz.explain')), q.explain) : null
                )
              : null
          )
        )
      );
    }
