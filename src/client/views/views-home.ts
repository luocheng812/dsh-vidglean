    /* ---------------- knowledge home: stats, review queue, concepts, recent ---------------- */
    // Tolerate older hosts / partial payloads: every field is read through a tiny guard.
/**
     * @param {unknown} v
     */
    function homeCount(v) {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
    }
/**
     * @param {unknown} v
     * @returns {Record<string, unknown>}
     */
    function homeObj(v) {
      return /** @type {Record<string, unknown>} */ (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    }
/**
     * @param {unknown} v
     * @returns {unknown[]}
     */
    function homeList(v) {
      return Array.isArray(v) ? v : [];
    }
/**
     * @param {string | null | undefined} state
     */
    function homeStateText(state) {
      return t('overview.reviewState.' + (REVIEW_STATES.includes(/** @type {string} */ (state)) ? state : 'new'));
    }

    // The home page is the default view when no video is selected: it is the
    // "what should I study now?" answer. Everything is derived from GET /knowledge-home
    // (static queue, not SM-2) and never filters the sidebar library.
/**
     * @param {VgViewHomeProps} props
     */
    function viewHome(props) {
      const { home, library, openVideo, openFromHome, homeAll, setHomeAll, setSeek, openKb } = props;
      const hh = homeObj(home);
      const stats = homeObj(hh['stats']);
      /** @type {VgHomeQueueItem[]} */
      const queue = /** @type {VgHomeQueueItem[]} */ (homeList(hh['queue']));
      /** @type {VgHomeConcept[]} */
      const concepts = /** @type {VgHomeConcept[]} */ (homeList(hh['concepts']));
      /** @type {VgHomeRecentItem[]} */
      const recent = /** @type {VgHomeRecentItem[]} */ (homeList(hh['recent']));
      const libCount = homeList(library).length;
      const statItems = /** @type {Array<[string, string, string]>} */ ([
        ['videos', 'home.stat.videos', '🎬'],
        ['cards', 'home.stat.cards', '🃏'],
        ['quiz', 'home.stat.quiz', '✅'],
        ['chapters', 'home.stat.chapters', '📑'],
        ['concepts', 'home.stat.concepts', '💡'],
        ['reviewCount', 'home.stat.reviews', '🔁'],
      ]);
      const shownConcepts = homeAll ? concepts : concepts.slice(0, 12);
/**
       * @param {VgHomeQueueItem} it
       */
      const goReview = (it) => {
        const target = homeCount(it.cardCount) > 0 ? 'cards' : 'quiz';
        if (typeof openFromHome === 'function') openFromHome(it.id, target);
        else openVideo(it.id);
      };
      // Opening a concept jumps to its source video *and* seeks to the concept's timestamp.
/**
       * @param {VgHomeConcept} c
       */
      const openConcept = (c) => {
        const sec = Math.max(0, Math.floor(Number(c.t) || 0));
        const p = openVideo(c.id);
        if (p && typeof p.then === 'function') {
          return p.then(/** @param {VgVideo | null} data */ (data)=> {
            if (data && typeof setSeek === 'function' && sec > 0) setSeek({ id: c.id, sec });
            return data;
          });
        }
        if (typeof setSeek === 'function' && sec > 0) setSeek({ id: c.id, sec });
        return p;
      };

      return h(
        'div',
        { className: 'vg-home' },
        h(
          'section',
          { className: 'vg-home-hero' },
          h(
            'div',
            { className: 'vg-home-head' },
            h('div', { className: 'vg-home-eyebrow' }, t('home.eyebrow')),
            h('h2', { className: 'vg-home-title' }, t('home.title')),
            h('p', { className: 'vg-home-sub' }, t('app.emptyLine1')),
            libCount ? null : h('p', { className: 'vg-home-sub vg-home-sub-dim' }, t('app.emptyLine2'), ' ', t('home.emptyHint'))
          ),
          h(
            'div',
            { className: 'vg-stat-grid', 'aria-label': t('home.title') },
            statItems.map(([k, lk, icon]) =>
              h(
                'div',
                { key: k, className: 'vg-stat' + (k === 'reviewCount' && homeCount(stats[k]) > 0 ? ' vg-stat-hot' : '') },
                h('span', { className: 'vg-stat-ico', 'aria-hidden': 'true' }, icon),
                h('div', { className: 'vg-stat-n' }, String(homeCount(stats[k]))),
                h('div', { className: 'vg-stat-l' }, t(lk))
              )
            )
          ),
          h(
            'div',
            { className: 'vg-home-review-activity', 'aria-label': t('home.reviewActivity') },
            h('span', { className: 'vg-home-sec-h' }, t('home.reviewActivity')),
            h('span', { className: 'vg-badge' }, t('home.reviewToday', { n: homeCount(stats['reviewsToday']) })),
            h('span', { className: 'vg-badge' }, t('home.review7d', { n: homeCount(stats['reviewsLast7Days']) })),
            h(
              'span',
              { className: 'vg-home-review-bars', 'aria-hidden': 'true' },
              homeList(hh['reviewHistory']).map((d, i) => {
                const o = homeObj(d);
                const n = homeCount(o['count']);
                return h('span', { key: String(o['date'] || i), className: 'vg-review-bar' + (n > 0 ? ' vg-review-bar-on' : ''), title: String(o['date'] || '') + ' · ' + n });
              })
            )
          ),
          h('button', { type: 'button', className: 'vg-btn vg-btn-kb vg-kb-enter', onClick: () => openKb && openKb(), title: t('kb.subtitle') }, '◈ ' + t('kb.open'))
        ),
        libCount
          ? h(
              'div',
              { className: 'vg-home-cols' },
              h(
                'section',
                { className: 'vg-home-sec vg-home-sec-queue' },
                h(
                  'div',
                  { className: 'vg-home-sec-head' },
                  h('h3', { className: 'vg-home-sec-h' }, '📌 ' + t('home.queueTitle')),
                  h('span', { className: 'vg-home-sec-n' }, String(queue.length))
                ),
                h('div', { className: 'vg-hint' }, t('home.queueHint')),
                queue.length
                  ? h(
                      'ul',
                      { className: 'vg-home-list' },
                      queue.map((it, i) =>
                        h(
                          'li',
                          { key: it.id, className: 'vg-queue-item' },
                          h('span', { className: 'vg-queue-idx', 'aria-hidden': 'true' }, String(i + 1)),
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
                            h('span', { className: 'vg-badge vg-reason-' + (['new', 'due', 'stale'].includes(it.reason) ? it.reason : 'due') }, t('home.reason.' + (['new', 'due', 'stale'].includes(it.reason) ? it.reason : 'due'))),
                            h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-btn-primary', onClick: () => goReview(it) }, t('home.reviewNow'))
                          )
                        )
                      )
                    )
                  : h('div', { className: 'vg-muted vg-home-note' }, t('home.queueEmpty'))
              ),
              concepts.length
                ? h(
                    'section',
                    { className: 'vg-home-sec vg-home-sec-concepts' },
                    h(
                      'div',
                      { className: 'vg-home-sec-head' },
                      h('h3', { className: 'vg-home-sec-h' }, '💡 ' + t('home.conceptTitle')),
                      h('span', { className: 'vg-home-sec-n' }, String(concepts.length))
                    ),
                    h('div', { className: 'vg-hint' }, t('home.conceptHint')),
                    h(
                      'ul',
                      { className: 'vg-concept-list' },
                      shownConcepts.map((c) =>
                        h(
                          'li',
                          { key: c.term + '|' + c.id, className: 'vg-concept' },
                          h(
                            'div',
                            { className: 'vg-concept-term' },
                            h('strong', null, c.term),
                            homeCount(c.credits) > 1 ? h('span', { className: 'vg-badge vg-badge-credit' }, t('home.crossVideos', { n: homeCount(c.credits) })) : null
                          ),
                          c.meaning ? h('div', { className: 'vg-concept-meaning' }, c.meaning) : null,
                          h(
                            'button',
                            { type: 'button', className: 'vg-link-btn vg-concept-src', onClick: () => openConcept(c) },
                            t('home.fromVideo', { title: c.title || c.id }),
                            homeCount(c.t) > 0 ? ' · ' + clock(c.t) : ''
                          )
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
                : null
            )
          : null,
        libCount && recent.length
          ? h(
              'section',
              { className: 'vg-home-sec vg-home-sec-recent' },
              h('div', { className: 'vg-home-sec-head' }, h('h3', { className: 'vg-home-sec-h' }, '🕘 ' + t('home.recentTitle'))),
              h(
                'ul',
                { className: 'vg-home-list vg-recent-grid' },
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
