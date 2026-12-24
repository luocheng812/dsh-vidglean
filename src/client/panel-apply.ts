/**
     * @param {VgPanelIconProps} props
     */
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

    return {
      inject: ['slots', 'locale'],
      /** @param {VgPluginContext} ctx */
      apply(ctx) {
        const locale = ctx.locale;
        if (locale && typeof locale.register === 'function') {
          const register = locale.register;
          ctx.effect(function () {
            return register.call(locale, I18N_NS, { zh: ZH, en: EN });
          }, 'dsh-vidglean: dictionaries');
        }
        bindLocale(ctx && ctx.locale);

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

      },
    };
  },
});