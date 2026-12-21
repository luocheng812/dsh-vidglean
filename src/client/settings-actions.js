    /* ---------------- settings, QR login and storage actions ---------------- */
    function createSettingsActions(ctx) {
      const {
        settings, ytCookieText, qrTimer, qrTick,
        loadStatus, loadAccount, loadStorage,
        setQr, setQrLeft, setQrMsg, setYtTestBusy, setYtTestMsg, setSettings,
        setSettingsMsg, setYtCookieText, setStorageMsg,
      } = ctx;

      async function openBiliQr() {
        setQrMsg('正在生成二维码...');
        setQr(null);
        setQrLeft(0);
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        try {
          const r = await apiPost('bili-qr', {});
          if (!r || !r.key) {
            setQrMsg('生成二维码失败：' + ((r && r.error) || '没有拿到二维码'));
            return;
          }
          setQr(r);
          setQrLeft(180);
          setQrMsg('请用 B 站 App 扫码，并在手机上确认登录。二维码约 3 分钟有效。');
          qrTick.current = setInterval(() => setQrLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
          if (qrTimer.current) clearInterval(qrTimer.current);
          qrTimer.current = setInterval(async () => {
            try {
              const p = await apiPost('bili-qr-poll', { key: r.key });
              if (!p || p.ok === false) {
                setQrMsg('轮询失败：' + ((p && p.error) || '未知'));
                return;
              }
              if (p.state === 'waiting') {
                /* keep */
              } else if (p.state === 'scanned') {
                setQrMsg('已扫码，请在手机上确认登录...');
              } else if (p.state === 'expired') {
                setQrMsg('二维码已过期，请点击「刷新二维码」重新生成');
                clearInterval(qrTimer.current);
                qrTimer.current = null;
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                setQrLeft(0);
              } else if (p.state === 'ok') {
                clearInterval(qrTimer.current);
                qrTimer.current = null;
                setQrMsg('✅ 登录成功' + (p.userId ? '（UID ' + p.userId + '）' : '') + '，Cookie 已保存。');
                setQr(null);
                setQrLeft(0);
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                loadStatus();
                loadAccount();
              } else {
                setQrMsg('状态：' + (p.message || p.state));
              }
            } catch (e) {
              setQrMsg('轮询出错：' + (e.message || e));
            }
          }, 2000);
        } catch (e) {
          setQrMsg('生成二维码失败：' + (e.message || e));
        }
      }
      function closeBiliQr() {
        if (qrTimer.current) {
          clearInterval(qrTimer.current);
          qrTimer.current = null;
        }
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        setQr(null);
        setQrMsg('');
        setQrLeft(0);
      }

      async function testYoutube() {
        setYtTestMsg('正在测试 YouTube 连通性...');
        setYtTestBusy(true);
        try {
          const r = await apiPost('yt-test', { proxy: settings.youtubeProxy || '' });
          if (r.ok) setYtTestMsg('✅ YouTube 可访问（' + r.ms + ' ms）：' + (r.title || '').slice(0, 60));
          else setYtTestMsg('❌ YouTube 不可用：' + (r.message || '未知错误'));
        } catch (e) {
          setYtTestMsg('测试失败：' + (e.message || e));
        } finally {
          setYtTestBusy(false);
        }
      }

      async function ownBiliSave() {
        setSettingsMsg('');
        setQrMsg('');
        try {
          if (settings.cookie) {
            const r = await apiPost('bili-sessdata', { cookie: settings.cookie });
            setSettings((p) => ({ ...p, cookie: '' }));
            setSettingsMsg(r.verified ? '✅ SESSDATA 有效，已登录' + (r.uname ? '：' + r.uname : '') : 'SESSDATA 已保存（暂未校验成功，可能网络问题）');
          } else {
            setSettingsMsg('未填写 SESSDATA，无需保存');
          }
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg('保存失败：' + (e.message || e));
        }
      }
      async function ownYoutubeSave() {
        setSettingsMsg('');
        try {
          await apiPost('settings', { youtubeProxy: settings.youtubeProxy, youtubeMaxHeight: settings.youtubeMaxHeight });
          setSettingsMsg('YouTube 设置已保存');
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg('保存失败：' + (e.message || e));
        }
      }
      async function ownTranscribeSave() {
        setSettingsMsg('');
        try {
          await apiPost('settings', { asrModel: settings.asrModel, language: settings.language, keepMedia: settings.keepMedia });
          setSettingsMsg('转写设置已保存');
          loadStatus();
        } catch (e) {
          setSettingsMsg('保存失败：' + (e.message || e));
        }
      }
      async function biliLogout() {
        if (!window.confirm('退出 B 站登录并从 DSH 凭据库删除保存的登录凭据？')) return;
        try {
          await apiPost('bili-logout', {});
          setQr(null);
          setQrMsg('已退出 B 站登录');
          setSettings((p) => ({ ...p, cookie: '', hasCookie: false }));
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg('退出失败：' + (e.message || e));
        }
      }
      async function importYtCookies(content, sourceLabel) {
        if (!content || content.length < 20) {
          setSettingsMsg('cookies 内容太短');
          return;
        }
        try {
          await apiPost('youtube-cookies', { content });
          setSettingsMsg('✅ YouTube cookies 已' + sourceLabel + '（' + fmtBytes(content.length) + '）');
          setYtCookieText('');
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg('导入失败：' + (e.message || e));
        }
      }
      async function saveYtCookieText() {
        await importYtCookies(ytCookieText, '保存');
      }
      async function onPickYtCookieFile(e) {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          await importYtCookies(text, '导入文件 ' + f.name);
        } catch (err) {
          setSettingsMsg('读取文件失败：' + (err.message || err));
        }
        try {
          e.target.value = '';
        } catch (err) {}
      }
      async function clearYtCookies() {
        if (!window.confirm('清除 YouTube cookies？之后遇到机器人验证的视频将无法访问。')) return;
        try {
          const r = await apiPost('youtube-cookies', { clear: true });
          setSettingsMsg(r.deleted ? '已从 DSH 凭据库清除 YouTube cookies' : '未找到已保存的 YouTube cookies');
          setSettings((p) => ({ ...p, hasYoutubeCookies: false }));
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg('清除失败：' + (e.message || e));
        }
      }
      async function cleanStorage() {
        if (!window.confirm('清理临时文件？只会删除 .yt-test / .yt-tmp-* / .qr-render.json 等临时产物，不会碰资料库、模型、设置或 cookies。')) return;
        try {
          const r = await apiPost('storage/clean', {});
          setStorageMsg('已清理 ' + r.removed + ' 项，释放 ' + fmtBytes(r.freed));
          loadStorage();
        } catch (e) {
          setStorageMsg('清理失败：' + (e.message || e));
        }
      }
      async function openFolder(which) {
        try {
          const r = await apiPost('open-folder', { which });
          setStorageMsg('已打开：' + r.opened);
        } catch (e) {
          setStorageMsg('打开失败：' + (e.message || e));
        }
      }
      async function copyPath(p) {
        try {
          await navigator.clipboard.writeText(p || '');
          setStorageMsg('已复制路径');
        } catch (e) {
          setStorageMsg('复制失败：' + (e.message || e));
        }
      }

      return {
        openBiliQr, closeBiliQr, testYoutube, ownBiliSave, ownYoutubeSave, ownTranscribeSave,
        biliLogout, importYtCookies, saveYtCookieText, onPickYtCookieFile, clearYtCookies,
        cleanStorage, openFolder, copyPath,
      };
    }
