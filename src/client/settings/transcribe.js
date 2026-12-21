    function settingsTranscribe(props) {
      const { status, settings, settingsMsg, setSettings, ownTranscribeSave } = props;
      const m = status?.model;
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': '转写与模型设置' },
        h('div', { className: 'vg-hint' }, '以下设置对 B 站和 YouTube 都生效。'),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '语音转写模型（sherpa-onnx Whisper，本机 CPU）'),
          h(
            'div',
            { className: 'vg-seg' },
            ['base', 'small', 'medium'].map((mm) =>
              h(
                'button',
                { key: mm, type: 'button', className: 'vg-seg-btn' + (settings.asrModel === mm ? ' on' : ''), onClick: () => setSettings((s) => ({ ...s, asrModel: mm })) },
                mm
              )
            )
          ),
          h('div', { className: 'vg-hint' }, '只在视频没有可用字幕时才会用到。base 最快、精度一般；small 推荐；medium 更准但更慢。')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '字幕与转写语言偏好'),
          h(
            'div',
            { className: 'vg-seg' },
            [
              ['zh', '中文'],
              ['en', 'English'],
              ['auto', '自动'],
            ].map(([v, l]) =>
              h(
                'button',
                { key: v, type: 'button', className: 'vg-seg-btn' + (settings.language === v ? ' on' : ''), onClick: () => setSettings((s) => ({ ...s, language: v })) },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, '优先匹配的字幕语言；无字幕时作为 Whisper 语言提示。YouTube 无中文字幕且设为中文时会自动检测语言，避免英文音频被强行转成中文。')
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '保存视频和音频'),
          h(
            'div',
            { className: 'vg-seg' },
            [
              [true, '保留 mp4 + m4a'],
              [false, '只保留音频'],
            ].map(([v, l]) =>
              h(
                'button',
                {
                  key: String(v),
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.keepMedia === v ? ' on' : ''),
                  onClick: () => setSettings((s) => ({ ...s, keepMedia: v })),
                },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, '保留 mp4 会占用更多磁盘空间（每个视频约 10–100 MB）。')
        ),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '当前 AI 模型'),
          h('div', { className: 'vg-muted' }, m ? 'DSH 默认模型：' + m.provider + ' / ' + m.model : '未选择默认模型（在 DSH 设置里选择）'),
          h('div', { className: 'vg-hint' }, '总结、知识点、思维导图、闪卡、自测、追问都会使用这个模型；转写与下载不消耗模型 token。')
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownTranscribeSave }, '保存转写设置'),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }
