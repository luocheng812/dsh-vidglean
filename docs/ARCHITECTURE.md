# 架构（VidGlean / 观笺 0.1.1）

> 以 0.1.1 为准。0.1.0 是首个公开版本（此前内部版本号 0.5.0/0.6.0 未发布）。0.6.0 完成了全量去旧名与数据目录统一到 `~/.dsh/vidglean`；0.1.1 修复路径/取消/缓存/校验问题并补 Windows CI。
>
> 0.1.1 之后做了一次**不改行为的结构重构**：宿主原 `lib/index.js`（1389 行）拆成根 `index.js` + `src/host/*` 模块与 `src/host/routes/*`；客户端 `client/client.js`（2195 行）拆成 `src/client/*` 分片并由 `scripts/build-client.mjs` 构建成根 `client.js`；原 `lib/define-tool.js` 的 vendored 副本删除，改用官方 `@deepseek-ai/dsh-tools` peer 依赖；设计稿移出仓库。版本号仍为 0.1.1。

## 1. 一句话

**一个 DSH 原生「单包双端」插件**：Host（Node，根 `index.js` 装配 + `src/host/*` 模块）向 Agent 注册工具 `video_study` + 向 Web 注册同源 HTTP API；Client（浏览器，`src/client/*` → 构建为根 `client.js`）是同一包里的原生 React `h()` 面板；Python 子进程（`python/`）只做本机 ASR 与 yt-dlp 提取；非敏感设置落本机 `~/.dsh/vidglean/settings.json`，登录 Cookie 存 DSH 凭据库。

```
Agent: video_study(action, …)
        │
        ▼
index.js (apply(ctx))  ──http──►  /api/vidglean/*  ◄──fetch── client.js (src/client/*, React h())
  ├─ src/host/tools.js → toolsFor() → defineTool → tools.register
  ├─ src/host/router.js → createApiHandler → webServer.register({kind:'prefix'})
  ├─ src/host/routes/* → status / library / storage / account / settings / jobs
  ├─ src/host/jobs.js: jobs Map: startJob() + GET /job 轮询 + jobConflict
  ├─ src/host/settings.js: settings schema 3 + credential records + migration
  ├─ src/host/state.js: ctxRefRef / settingsStore / loadSettings / readSecrets
  └─ src/host/ops.js: opIngest / opSummary / opNotes / opCards / opQuiz / opAsk / opLearn / opExport / opDelete
        │                    │                     │
        ▼                    ▼                     ▼
  src/host/pipeline.js     src/host/analyze.js        src/host/knowledge.js
  platformOf/prepare  ctx.llm.stream        tags / searchLibrary / buildKnowledgePack
  ├─ bili.js          currentRoute          manifest schema dsh-vidglean/knowledge-pack@1
  └─ youtube.js
        │
        ├─ 系统 ffmpeg     ├─ venv python (faster-whisper)   ├─ venv yt-dlp
        └─ python/transcribe.py, python/ytdlp_helper.py, python/qr_svg.py
        │
        ▼
  src/host/store.js → ~/.dsh/vidglean/library/<id>/*.json + media
```

## 2. 模块职责（结构重构后）

| 层             | 文件                                                                                                                                                                                                                             |         行数 | 职责                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Host 入口**  | `index.js`                                                                                                                                                                                                                       |           73 | 只装配：`export name/inject/VERSION`；`apply(ctx)` 注册 llm 代理、tools、HTTP API 与初始化 effect                                                            |
| 路由           | `src/host/router.js`                                                                                                                                                                                                             |           60 | 方法 + 路由表 → handler（`src/host/routes/*`）；统一 404/413/500 JSON 边界                                                                                   |
| 路由 handler   | `src/host/routes/status.js` `library.js` `storage.js` `account.js` `settings.js` `jobs.js`                                                                                                                                       |       59–133 | 按资源拆的 HTTP handler，行为/文案/状态码同重构前                                                                                                            |
| 任务           | `src/host/jobs.js`                                                                                                                                                                                                               |           77 | 内存任务 Map（上限 100、取消、日志）、`startJob`/`compactJob`、`jobConflict` 互斥                                                                            |
| 操作           | `src/host/ops.js`                                                                                                                                                                                                                |          206 | `opIngest/opSummary/opNotes/opCards/opQuiz/opAsk/opLearn/opExport/opDelete`、`loadVideo`                                                                     |
| 状态           | `src/host/state.js`                                                                                                                                                                                                              |           24 | `ctxRefRef`、`settingsStore` 单例、`loadSettings/saveSettings/readSecrets`                                                                                   |
| 工具定义       | `src/host/tools.js`                                                                                                                                                                                                              |          222 | `video_study` 的 `defineTool` schema、action 分发、`resolveIdFromUrl`                                                                                        |
| 环境/账户/存储 | `src/host/environment.js` `account.js` `storage.js` `version.js` `constants.js`                                                                                                                                                  |        12–96 | 60s TTL 探测缓存、登录态缓存、存储统计、VERSION/API_PREFIX                                                                                                   |
| HTTP 小件      | `src/host/http.js` `validate.js` `format.js`                                                                                                                                                                                     | 32 / 32 / 68 | JSON 响应与 2 MiB readBody；settings 校验；工具文本格式化                                                                                                    |
| 设置与凭据     | `src/host/settings.js`                                                                                                                                                                                                           |          379 | schema 3 读写；`dsh-vidglean/bilibili` 与 `dsh-vidglean/youtube-cookies` grant 记录；schema 2 迁移；临时 cookies 文件                                        |
| 取消           | `src/host/abort.js`                                                                                                                                                                                                              |           15 | `abortError()` / `throwIfAborted()`：统一 `AbortError`，供 DSH 归类为 `ABORTED`                                                                              |
| **素材流水线** | `src/host/pipeline.js`                                                                                                                                                                                                           |          568 | `platformOf()` 三值判定 → `prepare()` 分发；B 站/yt-dlp 两路；字幕→ASR→媒体；`run` 子进程随 `signal` 中止；`asrTranscribe` `muxAudioVideo` `extractAudioWav` |
| B 站源         | `src/host/bili.js`                                                                                                                                                                                                               |          304 | BV/av 解析、b23 短链、WBI 签名、view/分 P、字幕、DASH、扫码登录、nav 登录态、downloadTo（均支持 `signal`）                                                   |
| yt-dlp 源      | `src/host/youtube.js`                                                                                                                                                                                                            |          304 | YouTube URL 识别（host 锚定）、`extractUrlId`、代理探测、json3 字幕解析、元数据/下载/封面（子进程可中止）                                                    |
| 平台标签       | `src/host/platforms.js`                                                                                                                                                                                                          |           19 | `PLATFORM_LABELS` / `labelOf()`（B站 / YouTube / 其他站点）                                                                                                  |
| **AI 分析**    | `src/host/analyze.js`                                                                                                                                                                                                            |          416 | `currentRoute` → `ctx.llm.stream`；summarize / buildNotes / buildCards / buildQuiz / answerQuestion；`renderNotesMarkdown`；取消归类为 AbortError            |
| **存储**       | `src/host/store.js`                                                                                                                                                                                                              |          148 | `DATA_ROOT`、`safeId`、`videoDir`（拒绝空 id）、原子写、视频 JSON 读写、`listVideos`                                                                         |
| 知识库         | `src/host/knowledge.js`                                                                                                                                                                                                          |          207 | `normTag(s)`；`searchLibrary`；`buildKnowledgePack`                                                                                                          |
| **客户端源码** | `src/client/*.js`（19 片：`bundle-header` / `styles` / `api` / `format` / `markdown` / `state` / `video-actions` / `settings-actions` / `views-study` / `views-ask` / `settings-*` / `app-shell` / `study-app` / `panel-apply`） |      102–343 | 加载器外壳、CSS、api、markdown、各 view、settings 组件、StudyApp 容器、PanelIcon/apply                                                                       |
| **客户端产物** | `client.js`（构建）                                                                                                                                                                                                              |         构建 | `scripts/build-client.mjs` 拼接 src/client 分片 + Prettier；提交产物，不手改；由 `test/client/` 校验一致                                                     |
| Python         | `python/transcribe.py` 82 / `python/ytdlp_helper.py` 145 / `python/qr_svg.py` 37                                                                                                                                                 |            — | faster-whisper 转写（本地模型）；yt-dlp meta/captions/download/thumb；B 站二维码→SVG data URL                                                                |
| 测试           | `test/host/*.test.mjs` + `test/client/*.test.mjs`                                                                                                                                                                                |            — | node:test：平台识别、工具分发、设置/凭据迁移、HTTP API、知识包、打包清单、取消/abort、真实 opDelete、客户端分片/加载器/slot 注册                             |
| 构建与发布校验 | `scripts/build-client.mjs` `scripts/verify-pack.mjs`                                                                                                                                                                             |            — | 客户端构建；`npm pack --dry-run` 清单断言（必含/禁含/无本机路径/engines/locale/peer）                                                                        |

## 3. 装配（`apply(ctx)`）

- `export const name = 'dsh-vidglean'`、`inject = ['tools']`、`VERSION` 读 package.json（`src/host/version.js`）。
- `apply(ctx)`（根 `index.js`）：
  - `ctx.inject(['llm','agentDefaultModel'])`：把宿主模型服务挂到 Proxy 上（`state.js` 的 `ctxRefRef`），供 `analyze.currentRoute` 读取；
  - `ctx.inject(['tools'])`：`toolsFor(ctxRefRef).map(t => toolCtx.tools.register(t))` → 只注册 **`video_study`**；
  - `ctx.inject(['webServer'])`：`createApiHandler(() => ctxRefRef.current)` → `webServer.register({kind:'prefix', path:'/api/vidglean', handler})` → 只注册 **`/api/vidglean`**；
  - 凭据服务通过 `ctx.get('credentials')` 可选读取（不存在时降级，见 §8）；
  - `ctx.effect` / `ctx.inject` 返回 disposer，卸载时注销工具、路由与状态。
- Client 侧（`src/client/panel-apply.js` → `client.js`）：`ctx.slots.inject('sidebar.panellist')` 注册「观笺」；`ctx.slots.inject('main')` 注册 `StudyApp`；`ctx.effect` 注入 `<style data-dsh-vidglean>`；`window.__ModuleLoader__.load({id:'dsh-vidglean', factory})`。
- 包清单：`main` 与 `exports["."]` → 根 `index.js`；`exports["./client"]` → 根 `client.js`；`dsh.bundle.patch=./cordis.patch.yml`、`dsh.client.platform='web'`、`peerDependencies["@deepseek-ai/dsh-tools"]="^0.3.0-rc.4"`。
- 宿主测试从具体模块导入（`index.js` 的 `apply`、`src/host/jobs.js`、`src/host/environment.js`、`src/host/state.js`、`src/host/ops.js`、`src/host/validate.js`），不再有 `__testOps` 测试门面。

## 4. 两条入口、一套 op

### 4.1 Agent 工具 `video_study(action, …)`

| 类别   | action                                  | 行为                                                                                           |
| ------ | --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 取材   | `ingest`                                | 只转写、不调模型（`opIngest` → `prepare`）→ 返回 `formatIngestResult`                          |
| 一条龙 | `learn`                                 | `opLearn`：ingest → summary → notes → cards → quiz；每步 try/catch，失败记 `*Error` 不中断     |
| 分步   | `summary / notes / cards / quiz`        | 调对应 analyze 函数 → 写 JSON → 更新 meta 摘要字段                                             |
| 追问   | `ask`                                   | `rankSegments(transcript.segments, question, 10)` → 带 `[mm:ss]` 引用的回答 → 追加 `chat.json` |
| 阅读   | `list / show / doctor`                  | 资料库列表 / 单条详情 / 依赖自检                                                               |
| 管理   | `search / tag / pack / export / delete` | 全库正文搜索；写 tags；知识包（`ids` 数组可选）；`notes.md`；删目录+该 id 的 exports 快照      |

`execute(args, exec)` 把调用方拥有的 `exec.signal` 透传到 op 与子进程（`AbortError` 会原样抛出，由 DSH 归类为 `ABORTED`，不再写成错误文本）；其余异常统一转成 `VidGlean（观笺）出错（CODE）：…` 文本 + 最近 8 条日志。`timeoutMs` 1 小时。`toolsFor(ctxRef, deps)` 支持注入 op 实现，用于回归测试。

### 4.2 Web API `/api/vidglean/*`（同源、无框架）

- **读**：`GET /status`、`/library`、`/video?id=`、`/cover?id=`、`/account`、`/storage`、`/search?q=&platform=&tag=&limit=`（limit 1–100）、`/jobs`（最近 30）、`/job?id=`。
- **写**：`POST /settings`（仅 `asrModel/language/keepMedia/provider/model/youtubeProxy/youtubeMaxHeight`；其他键 400 `BAD_SETTING`；值类型/范围也校验：asrModel 枚举、youtubeMaxHeight ∈ {360,480,720,1080}、language 枚举、proxy 形如 `http[s]://` 或 `socks5://`、keepMedia 布尔）、`/bili-qr`、`/bili-qr-poll`、`/bili-sessdata`、`/bili-logout`、`/youtube-cookies`、`/yt-test`、`/video-tags`、`/knowledge-pack`、`/open-folder`、`/storage/clean`、`/jobs`、`/jobs/cancel`、`/jobs/clear`。
- 统一响应：`{ ok:true, value }` / `{ ok:false, error, code? }`；404/400/409/413/500 有对应 HTTP 状态；`readBody` 上限 2 MiB（超出 413 `BODY_TOO_LARGE`）。`/status` 与 `/account` 只返回 `hasCookie` / `hasYoutubeCookies` 等布尔与字节数，不返回 Cookie 值或路径。
- **性能**：`environment()` 要顺序 spawn FFmpeg/Python（5 个探针），`/status` 用 60s TTL 缓存 + in-flight Promise 去重；`?fresh=1` 强制重探（客户端「重新检测依赖」按钮）；`accountInfo` 的 B 站登录态同样缓存 60s。`/doctor` 仍直接探测。
- **任务队列**：`POST /jobs {action, …}` → `startJob` 把任务存进内存 `Map`：`{id, action, params, status: running|done|error|cancelled, logs[≤200], result, error, startedAt, finishedAt}`；Client `pollJob` 每 1.2 s GET `/job?id=`。job 完成后把结果快照写到 `exports/<safeId>-<action>.json`（`safeId` 防路径穿越）。
- **并发与容量**：`Map` 上限 100（`pruneJobs` 只淘汰已完成的最老条目）；同一视频的写任务互斥、删除前检查运行中 job（409 `JOB_CONFLICT`）；`POST /jobs/cancel {id}` → `AbortController.abort()` → 正在跑的 op 收到 signal → `status='cancelled'`；客户端进度页有「取消任务」按钮。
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
- **取消**：`signal` 从 `video_study` 的 `exec.signal` / job 的 `AbortController` 一路传到 `op*` → `analyze.streamCompletion` → `prepare` → `bili.*` 的 fetch `signal` 与 `pipeline.run` / `youtube.runPython` 子进程 `kill()`；`opLearn` 取消时立刻停止后续步骤而不是把取消记成 `*Error`。
- 重入：已有转写复用（`force` 才重做）；`opDelete` 删目录与该 id 的 exports 快照。
- 错误码：`BAD_INPUT`、`ASR_EMPTY`、`ASR_FAILED`、`NO_AUDIO`、`NO_FORMATS`、`UNSUPPORTED_URL`、`YOUTUBE_*`、`BiliError` 等。

## 7. AI 层

- **路由**：`currentRoute(ctx, settings)`：settings 的 provider+model → 否则 `ctx.agentDefaultModel.currentSelection()` → 否则 `null`（NO_MODEL）。统一走 `ctx.llm.stream({provider, model, system, messages, maxTokens, sessionId})`，`sessionId='vidglean-<id>'`。
- **产物**：summary（7 段 Markdown）；notes（title/overview/chapters[]/concepts/formulas/tips/takeaways，`normalizeNotes` 容错归一，拒绝空笔记，`repairNotesTimestamps` 吸附到转写片段）；cards（12–20，最多存 40）；quiz（8–12）；ask（关键词检索 top 10，带 `[mm:ss]`）。
- **长度预算**：`transcriptForPrompt` 严格 ≤ maxChars（头 88% + 尾 12%）；`parseJsonLoose` 容错解析（去 code fence、去尾逗号）。
- **导出**：`renderNotesMarkdown(meta, transcript, summary, notes, quiz, cards)`；`transcript=null` 时不输出「五、原文」。`opExport` 写 `notes.md`。

## 8. 设置、凭据与存储（0.1.1）

### 8.1 数据根

`DATA_ROOT = process.env.VIDGLEAN_HOME || join(DSH_HOME, 'vidglean')`，`DSH_HOME = process.env.DSH_HOME || ~/.dsh`。**只有这一个根**：无旧目录回退、无旧环境变量、无 v1 设置迁移。启动时 `ctx.effect(store.ensureRoot())`。

### 8.2 目录

```
~/.dsh/vidglean/
├─ settings.json            # schema 3：{schema:3, bili:{uid,nickname,lastVerifiedAt}, youtube:{proxy,maxHeight}, transcribe:{asrModel,language,keepMedia}, provider, model}
├─ library/<id>/            # 一条视频一个目录
│   ├─ meta.json            # id/platform/title/author/duration/cover/url/stats/tags/collections/favorite/studiedAt/status/transcriptSource/files...
│   ├─ transcript.json      # {source, language, duration, segments:[{start,end,text}]}
│   ├─ summary.json / notes.json / cards.json / quiz.json / chat.json
│   ├─ notes.md             # 由 opExport 生成
│   └─ audio.m4a / video.m4s / video.mp4 / cover.webp / audio.wav(临时)
├─ exports/                 # 任务快照 <safeId>-<action>.json + knowledge-pack-<stamp>/
├─ .yt-cookies-*.txt        # 仅 yt-dlp 调用期间存在（0600），结束即删
├─ models/                  # faster-whisper-small
├─ venv/                    # faster-whisper 1.2.1 / yt-dlp 2026.12.12 / qrcode 8.3.1
└─ bin/                     # 可选 ffmpeg
```

### 8.3 凭据（DSH credentials）

- 两条 owner-defined grant 记录：`dsh-vidglean/bilibili` → `{version:1, cookie, uid, uname, savedAt}`；`dsh-vidglean/youtube-cookies` → `{version:1, content, savedAt}`。
- 写入只走 `ctx.credentials.modifyRecord(key, mutate)`；清除走 `deleteRecord(key)`。服务通过 `ctx.get('credentials')` 可选读取，不强制 inject。
- `settings.json` **不再含** `cookie`、`youtubeCookies`、`cookiesPath`。`POST /settings` 拒绝 secret 键。
- **schema 2 自动迁移**：`ensureMigrated()` 把旧 `bili.cookie` / `youtube.cookiesPath`（读文件内容）写入凭据库，然后把 settings 重写为 schema 3 并删掉自有的 `youtube-cookies.txt`。幂等。若凭据服务不可用：返回 `blocked`，旧值保留在 settings 供读取，不删数据；`/status` 的 `credentials` 字段反映状态。
- **临时 cookies**：`withTempYoutubeCookies(dataRoot, content, fn)` 用 `randomBytes` 名写 `0600` 临时文件，`finally` 删除；`cleanupStaleTempCookies` 启动时清 24h 以上残留；`/storage/clean` 也清 `.yt-cookies-*` / `.yt-tmp-*` 等临时项。
- 现有凭据记录不会被覆盖式重置：迁移仅在当前记录不存在时写入（`current || {...}`）。

### 8.4 原子写与 ID

- `safeId`：`[^a-zA-Z0-9_-]→_，≤80`，空串抛错；`videoDir(id)` 拒绝空 id（避免等于 LIB_DIR）。
- `atomicWrite`：临时文件 `<file>.<pid>.<Date.now()>.<rand>.tmp` + rename。`settings` 写串行化；chmod 600。
- `opDelete` 用 `path.relative(LIB_DIR, dir)` 校验包含关系（不依赖 `\` 分隔符；0.1.0 的 `LIB_DIR + '\\'` 前缀在 POSIX 上恒 false 导致删除必失败，已修并有跨平台测试）。
- `listVideos()` 只读每目录 meta 返回 `summaryOf(meta)`；列表按 updatedAt 降序。
- **尚未实现**：`knowledge.json` 唯一真源、全文索引。

## 9. 知识库

- `normTags`：字符串按 `[,，;；]` 切分、去 `#`、去重、≤30 个。
- `searchLibrary(query,{platform,tag,limit})`：逐条读 meta / notes（含章节、要点、概念、公式、tips、takeaways）/ summary / cards / quiz / transcript，全部词命中的即命中，返回 `metaKnowledge` + snippet；**无索引**。
- `buildKnowledgePack(ids,{outDir,includeTranscript=false,includeChat=false})`：`exports/knowledge-pack-<ISO>/`；`manifest.json`（`schema:'dsh-vidglean/knowledge-pack@1'`, generator dsh-vidglean, generatorVersion 读 package.json, includes, items[].files 只列实际写入文件）+ README + `videos/<id>/`。
  - `meta.json` 投影：删 `files` 与非 http cover，避免绝对路径泄漏。
  - `notes.md` **现场**用 `renderNotesMarkdown` 生成（不读旧磁盘文件）；默认不含逐字稿/聊天/媒体/Cookie，`includeTranscript` 才带 transcript.json 与「原文」段。
  - notes 只在存在时输出；`quiz.json` 从磁盘读取。

## 10. 客户端（`src/client/*` → `client.js`）

- **源码分片**（19 片，无数字前缀；拼接顺序在 `scripts/build-client.mjs` 的 `CLIENT_ORDER` 中显式声明）：`bundle-header.js`（loader 外壳与 `React`/`h` 常量）→ `styles.js` → `api.js` → `format.js` → `markdown.js` → `state.js`（`useStudyState`：state/refs/loaders）→ `video-actions.js`、`settings-actions.js`（纯工厂返回 handlers）→ `views-study.js`、`views-ask.js`（独立内容视图）→ `settings-common.js`、`settings-bili.js`、`settings-youtube.js`、`settings-transcribe.js`、`settings-storage.js`、`settings-view.js` → `app-shell.js`（顶栏/资料库）→ `study-app.js`（`StudyApp` 容器）→ `panel-apply.js`（`PanelIcon` + `apply(ctx)`）。仓库里不手改 `client.js`；改 `src/client/*.js` 后运行 `npm run build`（`scripts/build-client.mjs` 按 `CLIENT_ORDER` 拼接并 Prettier 格式化，输出根 `client.js`）。
- 使用 `React.createElement`（别名 `h`），无 JSX、无 bundler、无运行期依赖；CSS class 前缀 `vg-`，样式注入 `<style data-dsh-vidglean>`。
- `StudyApp()` 持有 state：status/library/current/tab/busy/logs/error/flashOpen/quizShow/question/askBusy/settings/settingsTab/account/storage/libFilter/libStatus/libTag/libQuery/kbSearchHits/kbSearchQ/qr…；各 view/settings 组件为独立函数，只接收自己需要的 props。
- 布局：顶栏（观笺+v{version}、账号 pills、输入框、一键学习/仅转写/设置/导出知识包）→ 左侧资料库（平台筛选/状态/搜标题/搜正文/标签 chips）→ 右侧 8 content tabs（概览、AI 总结、知识点、思维导图、闪卡、自测、原文、追问）或 4 设置 tabs（B站/YouTube/转写与模型/存储与依赖）。
- 轮询：`pollJob` 1.2 s 一次；`aliveRef` 防卸载后 setState；2 小时超时；`status='cancelled'` 单独处理；失败时进度页显示错误；进度页运行中显示「取消任务」按钮（`POST /jobs/cancel`）。异步回写（ask/tags/favorite/生成）按 id 防护，避免串到另一个视频。
- a11y：设置 tabs 有 tablist/role=tab；卡片与资料库条目支持 Enter/Space；错误/进度按钮是真 button；`aria-live` 状态区。
- 测试：`test/client/client-modules.test.mjs` 校验构建一致、语法、loader/slot 契约与分片结构；`scripts/build-client.mjs` 的 `buildClientSource()` 同时供构建与测试使用。

## 11. 失败策略与安全

- `opLearn` 部分成功：每步失败记录在 result 的 `*Error`，面板显示横幅并可重试失败项。
- API 参数校验：`video-tags` 要求对象；favorite 只认 boolean；search limit clamp 1–100；`readBody` 非对象回落 `{}` 且 ≤2 MiB；`/settings` 白名单键 + 值校验。
- 路径安全：safeId 拒空；opDelete 用 `path.relative` 校验 dir 在 LIB_DIR 内、且不是 LIB_DIR；exports 快照文件名用 safeId；删除用精确正则 `^<id>-(action)\.json$`。
- 卸载：`apply(ctx)` 的 effect disposer 在 `ctxRefRef.current === ctxProxy` 时恢复 `prevRef`（0.1.0 的条件恒不成立，proxy 永不释放）。
- 隐私：Cookie/SESSDATA 存 DSH 凭据库；settings.json 仅非敏感设置；知识包剥离绝对路径；LLM 走宿主 `ctx.llm`。
- 无云端服务、无统计、无运行期 npm `dependencies`；只有 peer 依赖 `@deepseek-ai/dsh-tools`（由 DSH 安装提供）。

## 12. 已知缺口 / 后续方向

> 0.1.1 已修：POSIX 上 `opDelete` 必失败（路径前缀用 `\\`）、`ctxRefRef` 卸载不复位、`exec.signal` 未透传/子进程不可取消、`/status` 每次 5 个探针、`readBody` 无上限、jobs Map 无上限/无同视频互斥、`/settings` 只白名单键不校验值、CI 缺 Windows、文档漂移。0.1.1 之后做了结构重构（见 §2）。设计稿（未实施）已移出插件仓库归档。

1. **平台**：仍是三值 if 分发 + 两个执行器（bili.js / youtube.js），没有 PlatformAdapter 注册表；generic 共享 YouTube proxy/cookies；字幕仅 json3；id hash 含 query（utm 会生成新条目）。
2. **存储**：仍是多 JSON 文件（无 knowledge.json 单真源）；notes.md 只由 export/pack 生成；无全文索引（searchLibrary 现场读文件）。
3. **状态**：jobs 全在内存（重启丢日志/结果）；已有容量上限 100 与 60s 环境缓存，但无持久化、无进度百分比。
4. **测试**：node:test（平台、工具分发、设置/凭据、HTTP API、知识包、打包清单、取消）；无 UI/真实下载/LLM 集成测试；CI 已加 windows-latest（Node 20/22/24 × ubuntu/windows）。
5. **素材**：断点续传/下载完整性未校验；B 站 playurl 无 durl 回退；yt-dlp 视频 fallback `/best` 可能超 maxHeight；B 站 ASR 固定用所选 language。
6. **AI**：RAG 只有简单关键词打分（无 IDF/停用词），零命中会退到最早片段；citations 是检索片段不是模型实际引用；无长视频分块摘要。
7. **知识库**：无主题/合辑/复习状态/双向导入导出；`knowledge.json` 迁移未做。
8. **客户端**（设计稿未实施）：源码已拆为 `src/client/*` 分片并构建为 `client.js`；可见文案仍硬编码中文（未接宿主 locale 服务）、字面色与 var fallback 仍在、5 处 window.confirm/alert、扫码 dialog 无 focus trap、进度页只有日志无 progressbar。

## 13. 关键契约速查

- 工具：`video_study`（唯一；无旧别名）。HTTP：`/api/vidglean/*`（唯一；无旧前缀）。
- 环境变量：`VIDGLEAN_HOME` / `VIDGLEAN_PYTHON` / `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES`。
- 本地 ID：`<BV>-p<page>` / `yt-<id>` / `web-<host>-<hash>`。
- settings schema 3；凭据 key `dsh-vidglean/bilibili`、`dsh-vidglean/youtube-cookies`；知识包 schema `dsh-vidglean/knowledge-pack@1`。
- 数据根：`~/.dsh/vidglean`（唯一）。
- 版本：package.json 0.1.1；`/status.version` 读 package.json。
- 发布：`npm run release`（bumpp）→ `git push --follow-tags` → `npm publish --access public`；发布前 `npm run check`。
- 构建：`npm run build`（src/client → client.js）；`npm run check` 会先 build 再 format/lint/test/verify:pack。
- 其他文档：`README.md`（使用）、`docs/PROVENANCE.md`（来源与出处）、`CHANGELOG.md`（变更）。
