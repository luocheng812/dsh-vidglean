    function PanelIcon(props) {
      const size = (props && props.size) || 18;
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M7 27.5c0-5.2 2.6-9.7 7.8-13.4 1.7-1.2 3.5-2.3 5.4-3.3', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round' }),
        h('path', { d: 'M11.2 27.5c.3-4 2.3-7 6-9.7 1.9-1.4 4-2.5 6.2-3.3', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round', opacity: 0.55 }),
        h('path', { d: 'M23.4 21.6c1.9-1.3 3.8-2.2 5.7-2.8', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round', opacity: 0.55 }),
        h('circle', { cx: 7, cy: 27.5, r: 2.6, fill: 'currentColor' })
      );
    }

    const KB_PANEL_ID = 'dsh-vidglean-kb';

    function KbIcon(props) {
      const size = (props && props.size) || 18;
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true' },
        h('circle', { cx: 10.5, cy: 10.5, r: 4.6, stroke: 'currentColor', strokeWidth: 2.6 }),
        h('circle', { cx: 25.5, cy: 10.5, r: 4.6, stroke: 'currentColor', strokeWidth: 2.6 }),
        h('circle', { cx: 10.5, cy: 25.5, r: 4.6, stroke: 'currentColor', strokeWidth: 2.6 }),
        h('circle', { cx: 25.5, cy: 25.5, r: 4.6, stroke: 'currentColor', strokeWidth: 2.6 }),
        h('path', { d: 'M15 10.5h6M15 25.5h6M10.5 15v6M25.5 15v6', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' })
      );
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        if (ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(function () {
            return ctx.locale.register(I18N_NS, { zh: ZH, en: EN });
          }, 'dsh-vidglean: dictionaries');
        }
        bindLocale(ctx && ctx.locale);
        const layout = (() => {
          try {
            return ctx && ctx.layout ? ctx.layout : null;
          } catch (e) {
            return null;
          }
        })();
        // Cross-panel navigation through the layout service: a keyed `main` slot unmounts
        // the inactive panel, so "open video from a KB hit" and "back to KB" both go here.
        openStudyPanel = function () {
          try {
            if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(PANEL_ID);
          } catch (e) {}
        };
        openKbPanel = function () {
          try {
            if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(KB_PANEL_ID);
          } catch (e) {}
        };

        ctx.effect(function () {
          const el = document.createElement('style');
          el.setAttribute('data-dsh-vidglean', '1');
          el.textContent = CSS;
          document.head.appendChild(el);
          return function () {
            try {
              el.remove();
            } catch (e) {}
          };
        }, 'dsh-vidglean: styles');

        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label() {
                return t('app.title');
              },
              locale: I18N_NS,
            },
            PanelIcon
          );
        });

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: PANEL_ID, locale: I18N_NS }, function StudyPage() {
            return h(StudyApp);
          });
        });

        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: KB_PANEL_ID,
              order: 31,
              label() {
                return t('kb.panelLabel');
              },
              locale: I18N_NS,
            },
            KbIcon
          );
        });

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: KB_PANEL_ID, locale: I18N_NS }, function KbPage() {
            return h(KbApp, { canGoStudy: true, openStudy: openStudyPanel });
          });
        });

        // Same knowledge-base page as a session view tab (next to chat / trajectory / stats),
        // so it is reachable from a conversation without leaving the session.
        ctx.slots.inject('conversation.view', function () {
          return ctx.slots.register(
            {
              name: 'conversation.view',
              id: 'dsh-vidglean-kb',
              order: 90,
              label() {
                return t('kb.panelLabel');
              },
              locale: I18N_NS,
            },
            function KbConversationView() {
              return h(KbApp, { canGoStudy: true, openStudy: openStudyPanel });
            }
          );
        });
      },
    };
  },
});