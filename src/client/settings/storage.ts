/**
     * @param {VgSettingsViewProps} props
     */
    function settingsStorage(props) {
      const { status, storage, storageMsg, loadStatus, loadStorage, setStorageMsg, cleanStorage, openFolder, copyPath, importDir, importOverwrite, importMerge, importBusy, setImportDir, setImportOverwrite, setImportMerge, importKnowledgePack } = props;
      const st = storage;
      const env = /** @type {VgEnv} */ (status?.env || {});
      return h(
        'div',
        { className: 'vg-settings-pane' },
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-st-datadir-label' }, t('st.dataDir')),
          h('div', { className: 'vg-kv' }, h('code', { className: 'vg-path' }, (st && st.dataRoot) || env.dataRoot || '~/.dsh/vidglean')),
          h('div', { className: 'vg-hint' }, t('st.dataDirHint'))
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('dataRoot') }, t('st.openDataDir')),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('library') }, t('st.openLibraryDir')),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => copyPath(st && st.dataRoot) }, t('st.copyPath')),
          h('button', { type: 'button', className: 'vg-btn', onClick: loadStorage }, t('st.refreshStats')),
          h(
            'button',
            {
              type: 'button',
              className: 'vg-btn',
              onClick: () => {
                loadStatus({ fresh: true });
                loadStorage();
                setStorageMsg(t('st.rechecked'));
              },
            },
            t('st.recheck')
          ),
          h('button', { type: 'button', className: 'vg-btn', onClick: cleanStorage }, t('st.clean')),
          storageMsg ? h('span', { className: 'vg-muted', role: 'status' }, storageMsg) : null
        ),
        st
          ? h(
              'div',
              { className: 'vg-card' },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('st.usageTitle', { size: fmtBytes(st.totalBytes) })),
              ['library', 'models', 'venv', 'exports', 'bin'].map((k) => {
                if (!st.parts || !st.parts[k]) return null;
                return h(
                  'div',
                  { key: k, className: 'vg-storage-row' },
                  h(
                    'span',
                    { className: 'vg-storage-name' },
                    { library: t('st.part.library'), models: t('st.part.models'), venv: t('st.part.venv'), exports: t('st.part.exports'), bin: t('st.part.bin') }[k] || k
                  ),
                  h('span', { className: 'vg-muted' }, t('st.partFiles', { files: st.parts[k].files, size: fmtBytes(st.parts[k].bytes) }))
                );
              }),
              h(
                'div',
                { className: 'vg-hint', style: { marginTop: 6 } },
                t('st.librarySummary', {
                  count: st.libraryCount || 0,
                  file: st.settingsFile || '',
                  state: st.settingsExists ? t('st.settingsExists', { size: fmtBytes(st.settingsBytes) }) : t('st.settingsMissing'),
                })
              )
            )
          : h('div', { className: 'vg-muted' }, t('st.loading')),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('st.layoutTitle')),
          h(
            'div',
            { className: 'vg-mono-lines' },
            h('div', null, t('st.layout.root')),
            h(
              'div',
              null,
              t('st.layout.library')
            ),
            h('div', null, t('st.layout.creds')),
            h('div', null, t('st.layout.models')),
            h('div', null, t('st.layout.bin')),
            h('div', null, t('st.layout.venv')),
            h('div', null, t('st.layout.exports')),
            h('div', { className: 'vg-hint' }, t('st.layout.hint'))
          )
        ),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('st.importPackTitle')),
          h('div', { className: 'vg-hint', style: { marginBottom: 6 } }, t('st.importPackHint')),
          h(
            'div',
            { className: 'vg-row' },
            h('input', {
              className: 'vg-input',
              type: 'text',
              placeholder: t('st.importPackPlaceholder'),
              'aria-label': t('st.importPackAria'),
              value: importDir || '',
              onChange: /** @param {VgValueEvent} e */ (e)=> setImportDir(e.target.value),
              onKeyDown: /** @param {VgKeyEvent} e */ (e)=> {
                if (e.key === 'Enter' && !importBusy && !isImeComposing(e)) importKnowledgePack();
              },
              disabled: Boolean(importBusy),
            }),
            h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: importKnowledgePack, disabled: Boolean(importBusy) }, importBusy ? t('st.importPackBusy') : t('st.importPackBtn'))
          ),
          h('label', { htmlFor: 'vg-st-import-merge', className: 'vg-row', style: { marginTop: 6, fontSize: 12, cursor: 'pointer' } }, h('input', { id: 'vg-st-import-merge', type: 'checkbox', checked: Boolean(importMerge), onChange: /** @param {VgCheckedEvent} e */ (e)=> setImportMerge(e.target.checked), disabled: Boolean(importBusy) }), h('span', null, t('st.importPackMerge'))),
          h(
            'label',
            { htmlFor: 'vg-st-import-overwrite', className: 'vg-row', style: { marginTop: 6, fontSize: 12, cursor: 'pointer' } },
            h('input', { id: 'vg-st-import-overwrite', type: 'checkbox', checked: Boolean(importOverwrite), onChange: /** @param {VgCheckedEvent} e */ (e)=> setImportOverwrite(e.target.checked), disabled: Boolean(importBusy) }),
            h('span', null, t('st.importPackOverwrite'))
          )
        ),
        h('div', { className: 'vg-sep' }),
        h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('st.depsTitle')),
        env && Object.keys(env).length
          ? h(
              'div',
              { className: 'vg-dep-list' },
              h('div', null, (env.ffmpeg?.ok ? '✅' : '❌') + ' ' + t('st.dep.ffmpeg', { version: env.ffmpeg?.version || env.ffmpeg?.bin || t('st.notInstalled') })),
              h('div', null, (env.asr?.ok ? '✅' : '❌') + ' ' + t('st.dep.asr', { status: env.asr?.ok ? t('st.dep.asrReady', { model: env.asr.model }) : env.asr?.native === false ? t('st.dep.asrNoNative') : t('st.dep.asrNoModel') })),
              h('div', null, (env.ytDlp?.ok ? '✅' : '❌') + ' ' + t('st.dep.ytdlp', { version: env.ytDlp?.ok ? env.ytDlp.version : t('st.dep.ytdlpMissing') })),
              h('div', null, (env.qrcode?.ok ? '✅' : '❌') + ' ' + t('st.dep.qrcode')),
              h('div', null, (env.youtube?.proxy ? '✅' : '⚠️') + ' ' + t('st.dep.ytProxy', { proxy: env.youtube?.proxy || t('st.dep.proxyNone') })),
              h('div', null, (env.cookie ? '✅' : 'ℹ️') + ' ' + t('st.dep.biliLogin', { status: env.cookie ? t('st.dep.biliCookieSet') : t('st.dep.biliNoLogin') })),
              h('div', null, (env.youtube?.cookies ? '✅' : 'ℹ️') + ' ' + t('st.dep.ytCookies', { status: env.youtube?.cookies ? t('st.dep.ytCookiesSet') : t('st.dep.ytCookiesUnset') })),
              h('div', null, (status?.model ? '✅' : '⚠️') + ' ' + t('st.dep.model', { model: status?.model ? status.model.provider + ' / ' + status.model.model : t('st.dep.modelNone') })),
              h('div', { style: { opacity: 0.55, marginTop: 6 } }, t('st.dep.rootLine', { path: env.dataRoot || '', version: status?.version || '?' }))
            )
          : h('div', { className: 'vg-muted' }, t('st.checking')),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('st.aboutTitle')),
          h('div', { className: 'vg-muted', style: { lineHeight: 1.8 } }, t('st.aboutLine', { version: status?.version || '?' })),
          h(
            'div',
            { className: 'vg-hint' },
            t('st.depsLine')
          ),
          h('div', { className: 'vg-hint' }, t('st.docsLine'))
        )
      );
    }
