/**
     * @param {VgSettingsViewProps} props
     */
    function settingsBili(props) {
      const { account, loadAccount, qr, qrMsg, qrLeft, settings, settingsMsg, setSettings, openBiliQr, closeBiliQr, ownBiliSave, biliLogout } = props;
      const acc = account?.bilibili;
      const loggedIn = Boolean(acc && acc.loggedIn);
      // Focus management for the QR login dialog: move focus into the dialog when
      // it opens, keep Tab inside it, and restore focus to the trigger button
      // when it closes. The effect runs after every render (the client test
      // harness only supports useState/useEffect/useRef/useCallback), so guard
      // with a ref and tolerate missing DOM nodes.
      const qrBoxRef = useRef(/** @type {HTMLElement | null} */ (null));
      const qrTriggerRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
      const qrWasOpenRef = useRef(false);
      useEffect(() => {
        if (qr) {
          if (!qrWasOpenRef.current) {
            qrWasOpenRef.current = true;
            const box = qrBoxRef.current;
            if (box && typeof box.focus === 'function') {
              try {
                box.focus();
              } catch (e) {}
            }
          }
        } else if (qrWasOpenRef.current) {
          qrWasOpenRef.current = false;
          const trigger = qrTriggerRef.current;
          if (trigger && typeof trigger.focus === 'function' && trigger.isConnected !== false) {
            try {
              trigger.focus();
            } catch (e) {}
          }
        }
      });
      return h(
        'div',
        { className: 'vg-settings-pane' },
        h(accountCard, { kind: 'bilibili', account, loadAccount }),
        h(
          'div',
          { className: 'vg-row', style: { marginTop: 12 } },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', ref: qrTriggerRef, onClick: openBiliQr }, qr ? t('bili.refreshQr') : t('bili.qrLogin')),
          qr ? h('button', { type: 'button', className: 'vg-btn', onClick: closeBiliQr }, t('bili.closeQr')) : null,
          loggedIn || settings.hasCookie ? h('button', { type: 'button', className: 'vg-btn', onClick: biliLogout }, loggedIn ? t('bili.logout') : t('bili.clearStaleLogin')) : null
        ),
        qr
          ? h(
              'div',
              {
                className: 'vg-qr-box',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': t('bili.qrDialogAria'),
                tabIndex: -1,
                ref: qrBoxRef,
                onKeyDown: /** @param {VgKeyEvent} ev */ (ev)=> {
                  if (ev.key === 'Escape') {
                    dialogPrevent(ev);
                    closeBiliQr();
                    return;
                  }
                  trapDialogTab(ev && ev.currentTarget ? ev.currentTarget : qrBoxRef.current, ev);
                },
              },
              qr.dataUrl
                ? h('img', { className: 'vg-qr-img', src: qr.dataUrl, alt: t('bili.qrAlt'), width: 200, height: 200 })
                : qr.url
                  ? h('div', { className: 'vg-hint' }, t('bili.qrUrlFallback') + qr.url)
                  : null,
              h(
                'div',
                { style: { flex: 1, minWidth: 180 } },
                h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('bili.qrScanTitle')),
                h('div', { className: 'vg-hint', 'aria-live': 'polite' }, qrMsg || t('bili.qrValidHint')),
                qrLeft > 0 ? h('div', { className: 'vg-hint' }, t('bili.qrRemaining', { m: Math.floor(qrLeft / 60), s: qrLeft % 60 })) : null,
                h('div', { className: 'vg-hint' }, t('bili.qrPrivacyHint')),
                h(
                  'div',
                  { className: 'vg-row', style: { marginTop: 8 } },
                  h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: closeBiliQr }, t('bili.closeQrWindow'))
                )
              )
            )
          : qrMsg
            ? h('div', { className: 'vg-hint', style: { margin: '8px 0' }, 'aria-live': 'polite' }, qrMsg)
            : null,
        h('div', { className: 'vg-sep' }),
        h(
          'details',
          { className: 'vg-details' },
          h('summary', null, t('bili.sessdataSummary')),
          h(
            'div',
            { className: 'vg-field', style: { marginTop: 8 } },
            h('label', { htmlFor: 'vg-bili-cookie' }, t('bili.sessdataLabel')),
            h('input', {
              id: 'vg-bili-cookie',
              type: 'password',
              autoComplete: 'off',
              spellCheck: false,
              className: 'vg-input',
              placeholder: settings.hasCookie ? t('bili.sessdataPlaceholderSaved') : t('bili.sessdataPlaceholderEmpty'),
              value: settings.cookie,
              onChange: /** @param {VgValueEvent} e */ (e)=> setSettings((s)=> ({ ...s, cookie: e.target.value })),
            }),
            h('div', { className: 'vg-hint' }, t('bili.sessdataHow'))
          )
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownBiliSave }, t('bili.saveSettings')),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }
