    function settingsStorage(props) {
      const { status, storage, storageMsg, loadStatus, loadStorage, setStorageMsg, cleanStorage, openFolder, copyPath } = props;
      const st = storage;
      const env = status?.env || {};
      return h(
        'div',
        { role: 'tabpanel', 'aria-label': '存储与依赖' },
        h(
          'div',
          { className: 'vg-field' },
          h('label', null, '数据目录'),
          h('div', { className: 'vg-kv' }, h('code', { className: 'vg-path' }, (st && st.dataRoot) || env.dataRoot || '~/.dsh/vidglean')),
          h('div', { className: 'vg-hint' }, '插件所有数据都在这个目录（可用环境变量 VIDGLEAN_HOME 覆盖）。')
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('dataRoot') }, '打开数据目录'),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('library') }, '打开资料库目录'),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => copyPath(st && st.dataRoot) }, '复制路径'),
          h('button', { type: 'button', className: 'vg-btn', onClick: loadStorage }, '刷新统计'),
          h(
            'button',
            {
              type: 'button',
              className: 'vg-btn',
              onClick: () => {
                loadStatus({ fresh: true });
                loadStorage();
                setStorageMsg('已重新检测依赖');
              },
            },
            '重新检测依赖'
          ),
          h('button', { type: 'button', className: 'vg-btn', onClick: cleanStorage }, '清理临时文件'),
          storageMsg ? h('span', { className: 'vg-muted', role: 'status' }, storageMsg) : null
        ),
        st
          ? h(
              'div',
              { className: 'vg-card' },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '占用空间 · 合计 ' + fmtBytes(st.totalBytes)),
              ['library', 'models', 'venv', 'exports', 'bin'].map((k) => {
                if (!st.parts || !st.parts[k]) return null;
                return h(
                  'div',
                  { key: k, className: 'vg-storage-row' },
                  h(
                    'span',
                    { className: 'vg-storage-name' },
                    { library: '资料库 library', models: 'Whisper 模型 models', venv: '旧版 Python 环境 venv（可删）', exports: '导出 exports', bin: '工具 bin' }[k] || k
                  ),
                  h('span', { className: 'vg-muted' }, st.parts[k].files + ' 个文件 · ' + fmtBytes(st.parts[k].bytes))
                );
              }),
              h(
                'div',
                { className: 'vg-hint', style: { marginTop: 6 } },
                '资料库中有 ' +
                  (st.libraryCount || 0) +
                  ' 个视频；配置文件 ' +
                  (st.settingsFile || '') +
                  (st.settingsExists ? '（' + fmtBytes(st.settingsBytes) + '）' : '（尚未创建，使用默认值）') +
                  '。'
              )
            )
          : h('div', { className: 'vg-muted' }, '正在读取存储信息...'),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '目录结构'),
          h(
            'div',
            { className: 'vg-mono-lines' },
            h('div', null, '（当前数据根）settings.json — 非敏感设置；登录 Cookie 已移至 DSH 凭据库（~/.dsh/.credentials.yaml）'),
            h(
              'div',
              null,
              'library/<视频ID>/ — meta.json / transcript.json / summary.json / notes.json / cards.json / quiz.json / notes.md / audio.m4a / video.mp4 / cover.webp'
            ),
            h('div', null, 'DSH 凭据库 — dsh-vidglean/bilibili 与 dsh-vidglean/youtube-cookies 两条记录；yt-dlp 调用期间才写临时文件'),
            h('div', null, 'models/ — sherpa-onnx Whisper ONNX 模型（约 360 MB）与 Silero VAD'),
            h('div', null, 'bin/ — 独立 yt-dlp 二进制（首次使用自动下载，约 23 MB）'),
            h('div', null, 'venv/ — 旧版 Python 环境（已不再使用，可删除）'),
            h('div', null, 'exports/ — 任务结果 JSON 快照'),
            h('div', { className: 'vg-hint' }, '上方「数据目录」显示真实路径；如要迁移数据目录，退出 DSH 后移动整个目录并设置 VIDGLEAN_HOME。')
          )
        ),
        h('div', { className: 'vg-sep' }),
        h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '本机依赖自检'),
        env && Object.keys(env).length
          ? h(
              'div',
              { className: 'vg-dep-list' },
              h('div', null, (env.ffmpeg?.ok ? '✅' : '❌') + ' FFmpeg：' + (env.ffmpeg?.version || env.ffmpeg?.bin || '未安装')),
              h('div', null, (env.asr?.ok ? '✅' : '❌') + ' 本地转写（sherpa-onnx Whisper）：' + (env.asr?.ok ? '已就绪（' + env.asr.model + '）' : env.asr?.native === false ? '缺少 sherpa-onnx-node 原生模块' : '模型未下载（首次转写自动下载 ~360 MB）')),
              h('div', null, (env.ytDlp?.ok ? '✅' : '❌') + ' yt-dlp：' + (env.ytDlp?.ok ? env.ytDlp.version : '未下载（首次使用自动下载 ~23 MB）')),
              h('div', null, (env.qrcode?.ok ? '✅' : '❌') + ' 二维码渲染：内置 uqr（纯 JS，零额外依赖）'),
              h('div', null, (env.youtube?.proxy ? '✅' : '⚠️') + ' YouTube 代理：' + (env.youtube?.proxy || '未探测到')),
              h('div', null, (env.cookie ? '✅' : 'ℹ️') + ' B 站登录：' + (env.cookie ? '已配置 Cookie' : '未登录（公开视频可学习）')),
              h('div', null, (env.youtube?.cookies ? '✅' : 'ℹ️') + ' YouTube cookies：' + (env.youtube?.cookies ? '已配置' : '未配置')),
              h('div', null, (status?.model ? '✅' : '⚠️') + ' 当前模型：' + (status?.model ? status.model.provider + ' / ' + status.model.model : '未选择默认模型')),
              h('div', { style: { opacity: 0.55, marginTop: 6 } }, '数据目录：' + (env.dataRoot || '') + ' · 插件 v' + (status?.version || '?'))
            )
          : h('div', { className: 'vg-muted' }, '检查中...'),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '关于本插件'),
          h('div', { className: 'vg-muted', style: { lineHeight: 1.8 } }, '观笺 · VidGlean v' + (status?.version || '?') + ' · DSH 原生插件 · 多平台视频学习与知识库'),
          h(
            'div',
            { className: 'vg-hint' },
            '依赖：DSH 宿主 + FFmpeg；npm 运行期依赖仅 uqr · sherpa-onnx-node · https-proxy-agent；yt-dlp 独立二进制与 Whisper ONNX 模型首次使用时自动下载。define-tool 来自官方 @deepseek-ai/dsh-tools peer 依赖（MIT）。'
          ),
          h('div', { className: 'vg-hint' }, '文档：README.md（使用）、docs/ARCHITECTURE.md（架构）、docs/PROVENANCE.md（出处）、CHANGELOG.md（变更）。')
        )
      );
    }
