    /* ---------------- settings dispatcher ---------------- */
    /** @type {Record<string, string>} */
    const SETTINGS_PANEL_ARIA = { bili: 'bili.panelAria', youtube: 'yt.panelAria', transcribe: 'tr.panelAria', storage: 'st.panelAria' };
/**
     * @param {VgSettingsViewProps} props
     */
    function viewSettings(props) {
      const { settingsTab } = props;
      return h(
        'div',
        { className: 'vg-settings' },
        h(settingsHead),
        h(settingsTabBar, {
          settingsTab,
          status: props.status,
          account: props.account,
          storage: props.storage,
          settings: props.settings,
          loadAccount: props.loadAccount,
          loadStorage: props.loadStorage,
          setSettingsTab: props.setSettingsTab,
          setSettingsMsg: props.setSettingsMsg,
        }),
        h(
          'div',
          { role: 'tabpanel', id: tabPanelId('settings'), 'aria-labelledby': tabId('settings', settingsTab), 'aria-label': t(SETTINGS_PANEL_ARIA[settingsTab] || 'settings.tablistAria') },
          settingsTab === 'bili'
            ? h(settingsBili, props)
            : settingsTab === 'youtube'
              ? h(settingsYoutube, props)
              : settingsTab === 'transcribe'
                ? h(settingsTranscribe, props)
                : h(settingsStorage, props)
        )
      );
    }
