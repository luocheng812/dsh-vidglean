    /* ---------------- settings dispatcher ---------------- */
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
        settingsTab === 'bili'
          ? h(settingsBili, props)
          : settingsTab === 'youtube'
            ? h(settingsYoutube, props)
            : settingsTab === 'transcribe'
              ? h(settingsTranscribe, props)
              : h(settingsStorage, props)
      );
    }
