    /* ---------------- video, library and job actions ----------------
     * Pure factory: called on every StudyApp render with that render's values,
     * setters and refs. The returned closures behave exactly like the handlers
     * that used to be declared inside StudyApp.
     */
    function createVideoActions(ctx) {
      const {
        url, current, activeJobId, packBusy, favBusy, askBusy, question, tab, libQuery,
        prevTabRef, pollRef, aliveRef,
        refreshLibrary, loadStatus, loadAccount, loadStorage,
        setTab, setError, setLogs, setBusy, setActiveJobId, setCurrent, setLibrary,
        setFlashOpen, setQuizShow, setTagEdit, setPackMsg, setPackBusy, setPartial, setUrl,
        setAskBusy, setQuestion, setKbSearchBusy, setKbSearchHits, setKbSearchQ, setFavBusy, setLibQuery,
      } = ctx;

      const openSettings = () => {
        if (tab !== 'settings') prevTabRef.current = tab;
        setTab('settings');
        loadStatus();
        loadAccount();
        loadStorage();
      };
      async function runKbSearch() {
        const q = libQuery.trim();
        if (!q) {
          setKbSearchHits(null);
          return;
        }
        setKbSearchBusy(true);
        try {
          setKbSearchHits(await apiGet('search?q=' + encodeURIComponent(q) + '&limit=20'));
          setKbSearchQ(q);
        } catch (e) {
          setError('搜索失败：' + (e.message || e));
        } finally {
          setKbSearchBusy(false);
        }
      }
      function clearKbSearch() {
        setKbSearchHits(null);
        setKbSearchQ('');
        setLibQuery('');
      }
      async function saveTagsFor(id, tags) {
        try {
          const r = await apiPost('video-tags', { id, tags });
          setLibrary((ls) => ls.map((v) => (v.id === id ? { ...v, tags: r.tags } : v)));
          setCurrent((c) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, tags: r.tags } } : c));
          return true;
        } catch (e) {
          setError('保存标签失败：' + (e.message || e));
          return false;
        }
      }
      async function toggleFavorite() {
        if (!current || favBusy) return;
        setFavBusy(true);
        const targetId = current.meta.id;
        try {
          const r = await apiPost('video-tags', { id: targetId, favorite: !current.meta.favorite });
          setCurrent((c) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, favorite: r.favorite } } : c));
          await refreshLibrary();
        } catch (e) {
          setError('收藏失败：' + (e.message || e));
        } finally {
          setFavBusy(false);
        }
      }
      async function exportKnowledgePack() {
        if (packBusy) return;
        setPackBusy(true);
        setPackMsg('');
        try {
          const r = await apiPost('knowledge-pack', {});
          setPackMsg('已生成只读知识包：' + r.dir + '（' + r.manifest.count + ' 个视频，已去掉媒体与 Cookie）');
        } catch (e) {
          setPackMsg('生成失败：' + (e.message || e));
        } finally {
          setPackBusy(false);
        }
      }
      const backFromSettings = () => {
        setTab(prevTabRef.current || 'overview');
      };

      async function openVideo(id) {
        try {
          const data = await apiGet('video?id=' + encodeURIComponent(id));
          setCurrent(data);
          setFlashOpen({});
          setQuizShow({});
          setError('');
          setTagEdit((data.meta.tags || []).join(', '));
          setPackMsg('');
          if (data.notes) setTab('summary');
          else if (data.summary) setTab('summary');
          else setTab('transcript');
        } catch (e) {
          setError('读取视频失败：' + (e.message || e));
        }
      }

      function pollJob(jobId) {
        const started = Date.now();
        return new Promise((resolve, reject) => {
          const tick = async () => {
            if (!aliveRef.current) {
              reject(new Error('面板已关闭'));
              return;
            }
            try {
              const job = await apiGet('job?id=' + jobId);
              if (!aliveRef.current) {
                reject(new Error('面板已关闭'));
                return;
              }
              setLogs(job.logs || []);
              if (job.status === 'done') {
                resolve(job);
                return;
              }
              if (job.status === 'cancelled') {
                const err = new Error('任务已取消');
                err.code = 'CANCELLED';
                reject(err);
                return;
              }
              if (job.status === 'error') {
                reject(new Error((job.error && job.error.message) || '任务失败'));
                return;
              }
              if (Date.now() - started > 2 * 3600 * 1000) {
                reject(new Error('任务等待超时（超过 2 小时）'));
                return;
              }
              pollRef.current = setTimeout(tick, 1200);
            } catch (e) {
              reject(e);
            }
          };
          tick();
        });
      }

      async function runJob(action, params, label) {
        setBusy(label || action);
        setError('');
        setLogs(['提交任务...']);
        try {
          const job = await apiPost('jobs', { action, ...params });
          setActiveJobId(job.id);
          const done = await pollJob(job.id);
          await refreshLibrary();
          return done;
        } catch (e) {
          if (e.code !== 'CANCELLED') setError(String(e.message || e));
          await refreshLibrary();
          return null;
        } finally {
          setActiveJobId('');
          setBusy('');
        }
      }

      async function cancelJob() {
        if (!activeJobId) return;
        try {
          await apiPost('jobs/cancel', { id: activeJobId });
        } catch (e) {
          setError(String(e.message || e));
        }
      }

      async function doLearn(ingestOnly) {
        const link = url.trim();
        if (!link) {
          setError('先粘贴一个 B 站或 YouTube 视频链接');
          return;
        }
        setTab('progress');
        const done = await runJob(ingestOnly ? 'ingest' : 'learn', { url: link }, ingestOnly ? '转写中，请稍候...' : '学习中：转写 → 总结 → 笔记 → 闪卡 → 测验...');
        if (done && done.result) {
          const id = done.result.id;
          const fails = [
            ['summaryError', 'AI 总结'],
            ['notesError', '知识点'],
            ['cardsError', '闪卡'],
            ['quizError', '自测题'],
          ].filter(([k]) => done.result[k]);
          if (fails.length) setPartial({ id, fails: fails.map(([k, l]) => ({ key: k, label: l, message: String(done.result[k]).slice(0, 200) })) });
          else setPartial(null);
          await openVideo(id);
          setTab(ingestOnly ? 'transcript' : done.result.notes ? 'summary' : done.result.summary ? 'summary' : 'overview');
          setUrl('');
        }
      }

      async function doTabAction(action) {
        if (!current) return;
        const id = current.meta.id;
        const label = { summary: '生成 AI 总结...', notes: '提取知识点...', cards: '生成闪卡...', quiz: '生成自测题...' }[action] || action;
        setTab('progress');
        const done = await runJob(action, { id }, label);
        if (!done) {
          setTab('overview');
          return;
        }
        if (current?.meta?.id === id) {
          await openVideo(id);
          setTab(action);
        }
      }

      async function doExport() {
        if (!current) return;
        const done = await runJob('export', { id: current.meta.id }, '导出 Markdown...');
        if (done && done.result) {
          setError('');
          alert('已导出：' + done.result.path);
        }
      }

      async function doDelete() {
        if (!current) return;
        if (!window.confirm('从本地资料库删除《' + (current.meta.title || current.meta.id) + '》？这会删除已下载的音视频和笔记。')) return;
        const done = await runJob('delete', { id: current.meta.id }, '删除...');
        if (done) {
          setCurrent(null);
          await refreshLibrary();
        }
      }

      async function ask() {
        if (!current || !question.trim() || askBusy) return;
        const targetId = current.meta.id;
        const q = question.trim();
        setQuestion('');
        setAskBusy(true);
        setError('');
        try {
          const job = await apiPost('jobs', { action: 'ask', id: targetId, question: q });
          const done = await pollJob(job.id);
          setCurrent((c) =>
            c && c.meta.id === targetId ? { ...c, chat: [...(c.chat || []), { q, a: done.result.text, citations: done.result.citations || [], at: new Date().toISOString() }] } : c
          );
        } catch (e) {
          setError('追问失败：' + (e.message || e));
          setQuestion(q);
        } finally {
          setAskBusy(false);
          setLogs([]);
        }
        setTab('ask');
      }

      return {
        openSettings, backFromSettings, runKbSearch, clearKbSearch, saveTagsFor, toggleFavorite,
        exportKnowledgePack, openVideo, pollJob, runJob, cancelJob, doLearn, doTabAction,
        doExport, doDelete, ask,
      };
    }
