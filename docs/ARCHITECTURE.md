# 架构（VidGlean / 观笺 0.6.0）

> 代码位置：`D:\Projects\dsh-plugins\dsh-vidglean` · 2026-12-20 · 以 0.6.0 为准。0.6.0 完成了全量去旧名：不再保留 0.5 的兼容层，数据目录迁到 `~/.dsh/vidglean`。

## 1. 一句话

**一个 DSH 原生「单包双端」插件**：Host（Node，`lib/index.js`）向 Agent 注册工具 `video_study` + 向 Web 注册同源 HTTP API；Client（浏览器，`client/client.js`）是同一包里的无构建 React 面板；Python 子进程（`py/`）只做本机 ASR 与 yt-dlp 提取；数据全部落本机 `~/.dsh/vidglean`。

```
Agent: video_study(action, …)
        │
        ▼
lib/index.js (apply(ctx))  ──http──►  /api/vidglean/*  ◄──fetch── client/client.js (React h())
  ├─ toolsFor() → defineTool → tools.register
  ├─ createApiHandler() → webServer.register({kind:'prefix'})
  ├─ jobs Map: startJob() + GET /job 轮询
  └─ ops: opIngest / opSummary / opNotes / opCards / opQuiz / opAsk / opLearn / opExport / opDelete
        │                    │                     │
        ▼                    ▼                     ▼
  lib/pipeline.js     lib/analyze.js        lib/knowledge.js
  platformOf/prepare  ctx.llm.stream        tags / searchLibrary / buildKnowledgePack
  ├─ bili.js          currentRoute          manifest schema dsh-vidglean/knowledge-pack@1
  └─ youtube.js
        │
        ├─ 系统 ffmpeg     ├─ venv python (faster-whisper)   ├─ venv yt-dlp
        └─ py/transcribe.py, py/ytdlp_helper.py, py/qr_svg.py
        │
        ▼
  lib/store.js → ~/.dsh/vidglean/library/<id>/*.json + media
```

## 2. 模块职责（0.6.0 实际行数）

| 层 | 文件 | 行数 | 职责 |
|---|---|---:|---|
| **Host 入口** | `lib/index.js` | 670 | `apply(ctx)` 注册工具 + HTTP；settings schema 2（只读写当前 schema）；jobs Map；所有 op*；环境/存储/账号信息 |
| 工具定义 | `lib/define-tool.js` | 785 | vendored 的 `defineTool`（来自 @deepseek-ai/dsh-tools，MIT） |
| **素材流水线** | `lib/pipeline.js` | 373 | `platformOf()` 三值判定 → `prepare()` 分发；B 站/yt-dlp 两路；字幕→ASR→媒体；`run` `asrTranscribe` `muxAudioVideo` `extractAudioWav` |
| B 站源 | `lib/bili.js` | 220 | BV/av 解析、b23 短链、WBI 签名、view/分 P、字幕、DASH、扫码登录、nav 登录态、downloadTo |
| yt-dlp 源 | `lib/youtube.js` | 180 | YouTube URL 识别（host 锚定）、`extractUrlId`、代理探测、json3 字幕解析、元数据/下载/封面 |
| 平台标签 | `lib/platforms.js` | 18 | `PLATFORM_LABELS` / `labelOf()`（B站 / YouTube / 其他站点） |
| **AI 分析** | `lib/analyze.js` | 273 | `currentRoute` → `ctx.llm.stream`；summarize / buildNotes / buildCards / buildQuiz / answerQuestion；`renderNotesMarkdown` |
| **存储** | `lib/store.js` | 101 | `DATA_ROOT`、`safeId`、`videoDir`（拒绝空 id）、原子写、视频 JSON 读写、`listVideos` |
| 知识库 | `lib/knowledge.js` | 102 | `normTag(s)`；`searchLibrary`（标题/作者/标签/总结/笔记章节要点/概念/公式/闪卡/自测/转写）；`buildKnowledgePack` |
| **客户端** | `client/client.js` | 1008 | 单文件 React（`h()` 无 JSX/无构建）；`vg-*` CSS 内联；`StudyApp` 资料库 + 8 内容 tab + 4 设置 tab + 轮询 |
| Python | `py/transcribe.py` 78 / `py/ytdlp_helper.py` 135 / `py/qr_svg.py` 35 | — | faster-whisper 转写（本地模型）；yt-dlp meta/captions/download/thumb；B 站二维码→SVG data URL |
| 测试 | `test/platforms.test.mjs` | 40 | node:test：平台识别、generic id、标签、YouTube host 锚定、数据根/旧名回归 |

## 3. 装配（`apply(ctx)`）

- `export const name = 'dsh-vidglean'`、`inject = ['tools']`、`VERSION` 读 package.json。
- `apply(ctx)`：
  - `ctx.inject(['llm','agentDefaultModel'])`：把宿主模型服务挂到 Proxy 上（`ctxRefRef`），供 `analyze.currentRoute` 读取；
  - `ctx.inject(['tools'])`：`toolsFor().map(t => toolCtx.tools.register(t))` → 只注册 **`video_study`**（0.6.0 起不再有旧工具名别名）；
  - `ctx.inject(['webServer'])`：`webServer.register({kind:'prefix', path:'/api/vidglean', handler})` → 只注册 **`/api/vidglean`**（旧前缀已删）；
  - `ctx.effect` / `ctx.inject` 返回 disposer，卸载时注销工具、路由与状态。
- Client 侧：`ctx.slots.inject('sidebar.panellist')` 注册「观笺」；`ctx.slots.inject('main')` 注册 `StudyPage`；`ctx.effect` 注入 `<style data-dsh-vidglean>`；`window.__ModuleLoader__.load({id:'dsh-vidglean', factory})`。

## 4. 两条入口、一套 op

### 4.1 Agent 工具 `video_study(action, …)`

| 类别 | action | 行为 |
|---|---|---|
| 取材 | `ingest` | 只转写、不调模型（`opIngest` → `prepare`）→ 返回 `formatIngestResult` |
| 一条龙 | `learn` | `opLearn`：ingest → summary → notes → cards → quiz；每步 try/catch，失败记 `*Error` 不中断 |
| 分步 | `summary / notes / cards / quiz` | 调对应 analyze 函数 → 写 JSON → 更新 meta 摘要字段 |
| 追问 | `ask` | `rankSegments(transcript.segments, question, 10)` → 带 `[mm:ss]` 引用的回答 → 追加 `chat.json` |
| 阅读 | `list / show / doctor` | 资料库列表 / 单条详情 / 依赖自检 |
| 管理 | `search / tag / pack / export / delete` | 全库正文搜索；写 tags；知识包；`notes.md`；删目录+该 id 的 exports 快照 |

`execute` 内用 `if (a === ...)` 串行分发；异常统一转成 `VidGlean（观笺）出错（CODE）：…` 文本 + 最近 8 条日志。超时 1 小时。

### 4.2 Web API `/api/vidglean/*`（同源、无框架）

- **读**：`GET /status`、`/library`、`/video?id=`、`/cover?id=`、`/account`、`/storage`、`/search?q=&platform=&tag=&limit=`（limit 1–100）、`/jobs`（最近 30）、`/job?id=`。
- **写**：`POST /settings`、`/bili-qr`、`/bili-qr-poll`、`/bili-sessdata`、`/bili-logout`、`/youtube-cookies`（`clear:true` 会删本机导入副本）、`/yt-test`、`/video-tags`、`/knowledge-pack`、`/open-folder`、`/storage/clean`、`/jobs`、`/jobs/clear`。
- 统一响应：`{ ok:true, value }` / `{ ok:false, error, code? }`；404/400/500 有对应 HTTP 状态。
- **任务队列**：`POST /jobs {action, …}` → `startJob` 把任务存进内存 `Map`：`{id, action, params, status, logs[≤200], result, error, startedAt, finishedAt}`；Client `pollJob` 每 1.2 s GET `/job?id=`。job 完成后把结果快照写到 `exports/<safeId>-<action>.json`（`safeId` 防路径穿越）。
- **共用 op**：面板「一键学习」走 `/jobs` → `opLearn`；Agent 走 `video_study learn` → 同一 `opLearn`。无第二套业务逻辑。

## 5. 平台层（三值分发，不是注册表）

- `platformOf(input)`：先 `yt.isYouTube`（URL 必须 host 是 youtube.com/youtu.be/nocookie；`?v=` 只认 YouTube host）→ `youtube`；`bili.extractBvid` 或 b23.tv/bili2233.cn → `bilibili`；其他 `https?://` → `generic`；否则 `null`。
- `prepare(input,opts)`：`bilibili → prepareBili`；`youtube|generic → prepareYtdlp(input,{platform})`。`resolveIdFromUrl` 用同一判定。
- 本地 ID：B 站 `<BV>-p<page>`；YouTube `yt-<11位>`；generic `web-<host>-<hash8>`（URL path+search 的 FNV-1a）。
- **诚实边界**：没有 PlatformAdapter 注册表；generic 复用 YouTube 的 proxy/cookies 设置；generic 字幕只认 json3；无 per-site 配置；需登录/DRM/付费站点不可用。

## 6. Ingest 流水线

```
resolve input → 元数据
   ├─ B 站：getView + pickPage → 写 meta.json（保留 prior 的 tags/collections/favorite/studiedAt）
   └─ YouTube/generic：tmpDir 里 yt.getMeta（失败则删 tmp，不留空条目）→ 移入 library 目录 → meta
转写（已有 transcript 且非 force 则跳过）
   ├─ 字幕：B站 CC/AI 或 YouTube/yt-dlp json3 → transcript.json
   └─ 无字幕：下载音频 → ffmpeg 抽 16k wav（失败直接 ASR_FAILED）→ faster-whisper → transcript.json
        └─ 0 段 → StudyError('ASR_EMPTY')（B 站与 YouTube 两条路一致）
meta.status='transcribed'
keepMedia? 下载媒体（B 站 DASH→m4s+m4a→mux mp4；yt-dlp ≤ 设置高度）→ meta.files（只记实际存在且非空的文件）
```

- 临时产物 `.asr.json`、`audio.wav`、`.yt-tmp-*` 用后清；`ensureMedia` 会重试缺失的 mp4。
- 重入：已有转写复用（`force` 才重做）；`opDelete` 删目录与该 id 的 exports 快照。
- 错误码：`BAD_INPUT`、`ASR_EMPTY`、`ASR_FAILED`、`NO_AUDIO`、`NO_FORMATS`、`UNSUPPORTED_URL`、`YOUTUBE_*`、`BiliError` 等。

## 7. AI 层

- **路由**：`currentRoute(ctx, settings)`：settings 的 provider+model → 否则 `ctx.agentDefaultModel.currentSelection()` → 否则 `null`（NO_MODEL）。统一走 `ctx.llm.stream({provider, model, system, messages, maxTokens, sessionId})`，`sessionId='vidglean-<id>'`。
- **产物**：summary（7 段 Markdown）；notes（title/overview/chapters[]/concepts/formulas/tips/takeaways，`normalizeNotes` 容错归一，拒绝空笔记，`repairNotesTimestamps` 吸附到转写片段）；cards（12–20，最多存 40）；quiz（8–12）；ask（关键词检索 top 10，带 `[mm:ss]`）。
- **长度预算**：`transcriptForPrompt` 严格 ≤ maxChars（头 88% + 尾 12%）；`parseJsonLoose` 容错解析（去 code fence、去尾逗号）。
- **导出**：`renderNotesMarkdown(meta, transcript, summary, notes, quiz, cards)`；`transcript=null` 时不输出「五、原文」。`opExport` 写 `notes.md`。

## 8. 存储（0.6.0）

### 8.1 数据根

`DATA_ROOT = process.env.VIDGLEAN_HOME || join(DSH_HOME, 'vidglean')`，`DSH_HOME = process.env.DSH_HOME || ~/.dsh`。**只有这一个根**：无旧目录回退、无旧环境变量、无 v1 设置迁移。启动时 `ctx.effect(store.ensureRoot())`。

### 8.2 目录

```
~/.dsh/vidglean/
├─ settings.json            # schema 2：{schema:2, bili:{cookie,uid,nickname}, youtube:{proxy,cookiesPath,maxHeight}, transcribe:{asrModel,language,keepMedia}, provider, model}
├─ youtube-cookies.txt      # 可选，导入副本（chmod 600）
├─ library/<id>/            # 一条视频一个目录
│   ├─ meta.json            # id/platform/title/author/duration/cover/url/stats/tags/collections/favorite/studiedAt/status/transcriptSource/files...
│   ├─ transcript.json      # {source, language, duration, segments:[{start,end,text}]}
│   ├─ summary.json / notes.json / cards.json / quiz.json / chat.json
│   ├─ notes.md             # 由 opExport 生成
│   └─ audio.m4a / video.m4s / video.mp4 / cover.webp / audio.wav(临时)
├─ exports/                 # 任务快照 <safeId>-<action>.json + knowledge-pack-<stamp>/
├─ models/                  # faster-whisper-small
├─ venv/                    # faster-whisper 1.2.1 / yt-dlp 2026.12.12 / qrcode 8.3.1
└─ bin/                     # 可选 ffmpeg
```

- `safeId`：`[^a-zA-Z0-9_-]→_，≤80`，空串抛错；`videoDir(id)` 拒绝空 id（避免等于 LIB_DIR）。
- `atomicWrite`：临时文件 `<file>.<pid>.<Date.now()>.<rand>.tmp` + rename。`settings` 写串行化；chmod 600。
- `listVideos()` 只读每目录 meta 返回 `summaryOf(meta)`；列表按 updatedAt 降序。
- **尚未实现**：`knowledge.json` 唯一真源、全文索引。

## 9. 知识库

- `normTags`：字符串按 `[,，;；]` 切分、去 `#`、去重、≤30 个。
- `searchLibrary(query,{platform,tag,limit})`：逐条读 meta / notes（含章节、要点、概念、公式、tips、takeaways）/ summary / cards / quiz / transcript，全部词命中的即命中，返回 `metaKnowledge` + snippet；**无索引**。
- `buildKnowledgePack(ids,{outDir,includeTranscript=false,includeChat=false})`：`exports/knowledge-pack-<ISO>/`；`manifest.json`（`schema:'dsh-vidglean/knowledge-pack@1'`, generator dsh-vidglean, generatorVersion 读 package.json, includes, items[].files 只列实际写入文件）+ README + `videos/<id>/`。
  - `meta.json` 投影：删 `files` 与非 http cover，避免绝对路径泄漏。
  - `notes.md` **现场**用 `renderNotesMarkdown` 生成（不读旧磁盘文件）；默认不含逐字稿/聊天/媒体/Cookie，`includeTranscript` 才带 transcript.json 与「原文」段。
  - notes 只在存在时输出；`quiz.json` 从磁盘读取。

## 10. 客户端（`client/client.js`）

- 单文件、无构建：`React.createElement`（别名 `h`）；CSS 为模板字符串，class 前缀 `vg-`；样式注入 `<style data-dsh-vidglean>`。
- `StudyApp()` 各 state：status/library/current/tab/busy/logs/error/flashOpen/quizShow/question/askBusy/settings/settingsTab/account/storage/libFilter/libStatus/libTag/libQuery/kbSearchHits/kbSearchQ/qr…。
- 布局：顶栏（观笺+v{version}、账号 pills、输入框、一键学习/仅转写/设置/导出知识包）→ 左侧资料库（平台筛选/状态/搜标题/搜正文/标签 chips）→ 右侧 8 content tabs（概览、AI 总结、知识点、思维导图、闪卡、自测、原文、追问）或 4 设置 tabs（B站/YouTube/转写与模型/存储与依赖）。
- 轮询：`pollJob` 1.2 s 一次；`aliveRef` 防卸载后 setState；2 小时超时；失败时进度页显示错误。异步回写（ask/tags/favorite/生成）按 id 防护，避免串到另一个视频。
- a11y：设置 tabs 有 tablist/role=tab；卡片与资料库条目支持 Enter/Space；错误/进度按钮是真 button；`aria-live` 状态区。

## 11. 失败策略与安全

- `opLearn` 部分成功：每步失败记录在 result 的 `*Error`，面板显示横幅并可重试失败项。
- API 参数校验：`video-tags` 要求对象；favorite 只认 boolean；search limit clamp 1–100；`readBody` 非对象回落 `{}`。
- 路径安全：safeId 拒空；opDelete 校验 dir 在 LIB_DIR 内、且不是 LIB_DIR；exports 快照文件名用 safeId；删除用精确正则 `^<id>-(action)\.json$`。
- 隐私：Cookie/SESSDATA 仅存 settings.json（chmod 600）或 youtube-cookies.txt；知识包剥离绝对路径；LLM 走宿主 `ctx.llm`。
- 无云端服务、无统计、无 npm 依赖。

## 12. 已知缺口 / 后续方向

1. **平台**：仍是三值 if 分发 + 两个执行器（bili.js / youtube.js），没有 PlatformAdapter 注册表；generic 共享 YouTube proxy/cookies；字幕仅 json3；id hash 含 query（utm 会生成新条目）。
2. **存储**：仍是多 JSON 文件（无 knowledge.json 单真源）；notes.md 只由 export/pack 生成；无全文索引（searchLibrary 现场读文件）。
3. **状态**：jobs 全在内存（重启丢日志/结果）；jobs Map 无容量上限。
4. **测试**：node:test 单测（平台识别、generic id、host 锚定、数据根/旧名回归）；无 UI/管道集成测试；无 CI。
5. **素材**：断点续传/下载完整性未校验；B 站 playurl 无 durl 回退；yt-dlp 视频 fallback `/best` 可能超 maxHeight；B 站 ASR 固定用所选 language。
6. **AI**：RAG 只有简单关键词打分（无 IDF/停用词），零命中会退到最早片段；citations 是检索片段不是模型实际引用；无长视频分块摘要。
7. **知识库**：无主题/合辑/复习状态/双向导入导出；`knowledge.json` 迁移未做。

## 13. 关键契约速查

- 工具：`video_study`（唯一；无旧别名）。HTTP：`/api/vidglean/*`（唯一；无旧前缀）。
- 环境变量：`VIDGLEAN_HOME` / `VIDGLEAN_PYTHON` / `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES`。
- 本地 ID：`<BV>-p<page>` / `yt-<id>` / `web-<host>-<hash>`。
- settings schema 2；知识包 schema `dsh-vidglean/knowledge-pack@1`。
- 数据根：`~/.dsh/vidglean`（唯一）。旧数据 2026-12-20 已迁移 + venv 重建。
- 版本：package.json 0.6.0；`/status.version` 读 package.json。

> 其他文档：`README.md`（使用）、`docs/DETAIL.md`（功能细节）、`docs/PROVENANCE.md`（来源与出处）。
