    function viewTranscript(props) {
      const { current, meta } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const segs = current.transcript?.segments || [];
      if (!segs.length) return h('div', { className: 'vg-empty' }, '还没有转写稿。先运行「仅转写」。');
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, '来源：' + (meta.transcriptSource || '') + ' · ' + segs.length + ' 段 · 点击时间戳跳回原片'),
        segs.map((s, i) =>
          h(
            'div',
            { key: i, style: { display: 'flex', gap: 10, margin: '5px 0', alignItems: 'baseline' } },
            h('span', { className: 'vg-ts', style: { flex: 'none' }, onClick: () => openAt(meta, s.start) }, clock(s.start)),
            h('span', { style: { flex: 1 } }, s.text)
          )
        )
      );
    }

    function viewAsk(props) {
      const { current, meta, question, setQuestion, ask, askBusy } = props;
      if (!current) return h('div', { className: 'vg-empty' }, '还没有选择视频');
      const chat = current.chat || [];
      return h(
        'div',
        { className: 'vg-chat' },
        h('div', { className: 'vg-muted' }, '基于视频转写稿回答，会先检索最相关的片段，引用时间戳可点击回看。'),
        chat.length
          ? chat.map((c, i) =>
              h(
                'div',
                { key: i },
                h('div', { className: 'vg-q' }, c.q),
                h('div', { className: 'vg-a' }, c.a),
                c.citations?.length
                  ? h(
                      'details',
                      { style: { fontSize: 11, opacity: 0.65, marginBottom: 8 } },
                      h('summary', null, '依据片段（' + c.citations.length + '）'),
                      c.citations.map((ct, j) =>
                        h('div', { key: j }, h('span', { className: 'vg-ts', onClick: () => openAt(meta, ct.t) }, '[' + clock(ct.t) + ']'), ' ' + ct.text)
                      )
                    )
                  : null
              )
            )
          : h('div', { className: 'vg-empty', style: { padding: '30px 0' } }, '试着问：视频的核心观点是什么？ / 作者提到的步骤有哪些？ / 某个概念是什么意思？'),
        h(
          'div',
          { className: 'vg-askbar' },
          h('input', {
            className: 'vg-input',
            placeholder: '针对这个视频提问...',
            value: question,
            onChange: (e) => setQuestion(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Enter') ask();
            },
            disabled: askBusy,
          }),
          h('button', { className: 'vg-btn vg-btn-primary', onClick: ask, disabled: askBusy || !question.trim() }, askBusy ? '思考中...' : '提问')
        )
      );
    }

    function viewProgress(props) {
      const { busy, error, activeJobId, cancelJob, logs, current, setTab } = props;
      const running = Boolean(busy);
      return h(
        'div',
        { className: 'vg-doc', style: { paddingTop: 10 } },
        h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 10 } }, busy || (error ? '任务未完成' : '当前没有运行中的任务')),
        error && !busy ? h('div', { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } }, error) : null,
        running && activeJobId
          ? h('div', { className: 'vg-row', style: { marginBottom: 8 } }, h('button', { type: 'button', className: 'vg-btn', onClick: cancelJob }, '取消任务'))
          : null,
        h('div', { className: 'vg-muted' }, '首次转写需要下载 Whisper 模型，可能较慢；可以在下方看到实时日志。'),
        h('div', { className: 'vg-log' }, (logs.length ? logs : ['等待日志...']).join('\n')),
        !running && current
          ? h('div', { className: 'vg-row', style: { marginTop: 12 } }, h('button', { type: 'button', className: 'vg-btn', onClick: () => setTab('overview') }, '← 回到概览'))
          : null
      );
    }

    function partialBanner(props) {
      const { partial, current, doTabAction, setPartial } = props;
      if (!partial || !current || partial.id !== current.meta.id) return null;
      return h(
        'div',
        { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } },
        '部分内容没有生成成功：' + partial.fails.map((f) => f.label).join('、') + '。 ',
        h(
          'button',
          {
            type: 'button',
            className: 'vg-btn vg-btn-sm',
            onClick: async () => {
              for (const f of partial.fails) {
                const action = f.key.replace('Error', '');
                await doTabAction(action);
              }
              setPartial(null);
            },
          },
          '重试失败项'
        ),
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => setPartial(null) }, '关闭')
      );
    }
