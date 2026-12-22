    /* ---------------- knowledge home: stats, review queue, concepts, recent ---------------- */
    // Tolerate older hosts / partial payloads: every field is read through a tiny guard.
    function homeCount(v) {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
    }
    function homeObj(v) {
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    }
    function homeList(v) {
      return Array.isArray(v) ? v : [];
    }
    function homeStateText(state) {
      return t('overview.reviewState.' + (REVIEW_STATES.includes(state) ? state : 'new'));
    }

    // The home page is the default view when no video is selected: it is the
    // "what should I study now?" answer. Everything is derived from GET /knowledge-home
    // (static queue, not SM-2) and never filters the sidebar library.
    function viewHome(props) {
      const { home, library, openVideo, openFromHome, homeAll, setHomeAll } = props;
      const hh = homeObj(home);
      const stats = homeObj(hh.stats);
      const queue = homeList(hh.queue);
      const concepts = homeList(hh.concepts);
      const recent = homeList(hh.recent);
      const libCount = homeList(library).length;
      const statItems = [
        ['videos', 'home.stat.videos'],
        ['cards', 'home.stat.cards'],
        ['quiz', 'home.stat.quiz'],
        ['chapters', 'home.stat.chapters'],
        ['concepts', 'home.stat.concepts'],
        ['reviewCount', 'home.stat.reviews'],
      ];
      const shownConcepts = homeAll ? concepts : concepts.slice(0, 12);
      const goReview = (it) => {
        const target = homeCount(it.cardCount) > 0 ? 'cards' : 'quiz';
        if (typeof openFromHome === 'function') openFromHome(it.id, target);
        else openVideo(it.id);
      };

      return h(
        'div',
        { className: 'vg-home' },
        h(
          'div',
          { className: 'vg-home-head' },
          h('h2', { className: 'vg-home-title' }, t('home.title')),
          h('p', { className: 'vg-home-sub' }, t('app.emptyLine1')),
          libCount ? null : h('p', { className: 'vg-home-sub' }, t('app.emptyLine2'), ' ', t('home.emptyHint'))
        ),
        h(
          'div',
          { className: 'vg-stat-grid', 'aria-label': t('home.title') },
          statItems.map(([k, lk]) => h('div', { key: k, className: 'vg-stat' }, h('div', { className: 'vg-stat-n' }, String(homeCount(stats[k]))), h('div', { className: 'vg-stat-l' }, t(lk))))
        ),
        libCount
          ? h(
              'div',
              { className: 'vg-home-sec' },
              h('h3', { className: 'vg-home-sec-h' }, t('home.queueTitle')),
              h('div', { className: 'vg-hint' }, t('home.queueHint')),
              queue.length
                ? h(
                    'ul',
                    { className: 'vg-home-list' },
                    queue.map((it) =>
                      h(
                        'li',
                        { key: it.id, className: 'vg-queue-item' },
                        h(
                          'div',
                          { className: 'vg-queue-main' },
                          h('button', { type: 'button', className: 'vg-link-btn vg-queue-title', onClick: () => openVideo(it.id) }, it.title || it.id),
                          h(
                            'div',
                            { className: 'vg-home-meta' },
                            h('span', { className: 'vg-platform ' + platformClass(it.platform) }, platformLabel(it.platform)),
                            h('span', null, homeStateText(it.state)),
                            h('span', null, t('home.cardsN', { n: homeCount(it.cardCount) })),
                            h('span', null, t('home.quizN', { n: homeCount(it.quiz) }))
                          )
                        ),
                        h(
                          'div',
                          { className: 'vg-queue-side' },
                          h('span', { className: 'vg-badge' }, t('home.reason.' + (['new', 'due', 'stale'].includes(it.reason) ? it.reason : 'due'))),
                          h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => goReview(it) }, t('home.reviewNow'))
                        )
                      )
                    )
                  )
                : h('div', { className: 'vg-muted' }, t('home.queueEmpty'))
            )
          : null,
        libCount && concepts.length
          ? h(
              'div',
              { className: 'vg-home-sec' },
              h('h3', { className: 'vg-home-sec-h' }, t('home.conceptTitle')),
              h('div', { className: 'vg-hint' }, t('home.conceptHint')),
              h(
                'ul',
                { className: 'vg-home-list' },
                shownConcepts.map((c) =>
                  h(
                    'li',
                    { key: c.term + '|' + c.id, className: 'vg-concept' },
                    h(
                      'div',
                      { className: 'vg-concept-term' },
                      h('strong', null, c.term),
                      homeCount(c.credits) > 1 ? h('span', { className: 'vg-badge' }, t('home.crossVideos', { n: homeCount(c.credits) })) : null
                    ),
                    c.meaning ? h('div', { className: 'vg-concept-meaning' }, c.meaning) : null,
                    h('button', { type: 'button', className: 'vg-link-btn vg-concept-src', onClick: () => openVideo(c.id) }, t('home.fromVideo', { title: c.title || c.id }))
                  )
                )
              ),
              concepts.length > 12
                ? h(
                    'button',
                    { type: 'button', className: 'vg-link-btn vg-home-more', 'aria-expanded': Boolean(homeAll), onClick: () => setHomeAll(!homeAll) },
                    homeAll ? t('home.showLess') : t('home.showAll', { n: concepts.length })
                  )
                : null
            )
          : null,
        libCount && recent.length
          ? h(
              'div',
              { className: 'vg-home-sec' },
              h('h3', { className: 'vg-home-sec-h' }, t('home.recentTitle')),
              h(
                'ul',
                { className: 'vg-home-list' },
                recent.map((it) =>
                  h(
                    'li',
                    { key: it.id, className: 'vg-recent-item' },
                    h('button', { type: 'button', className: 'vg-link-btn vg-queue-title', onClick: () => openVideo(it.id) }, it.title || it.id),
                    h(
                      'div',
                      { className: 'vg-home-meta' },
                      h('span', { className: 'vg-platform ' + platformClass(it.platform) }, platformLabel(it.platform)),
                      h('span', null, homeStateText(it.state)),
                      h('span', null, t('home.cardsN', { n: homeCount(it.cardCount) })),
                      h('span', null, t('home.quizN', { n: homeCount(it.quiz) }))
                    )
                  )
                )
              )
            )
          : null
      );
    }
