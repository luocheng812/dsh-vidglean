# 10 · 插件架构（VidGlean / 观笺 0.5.0）

> 代码位置：`D:\Projects\dsh-plugins\dsh-vidglean` · 2026-12-20 · 以 0.5.0 为准。

## 0.0 命名：现在是 `dsh-vidglean`（观笺），不是 `bili-study`

0.5.0 已改名：包名 / 面板标题 / 模块 id / API 前缀 / 工具名全部更新；平台逻辑也已从「只做 B 站」扩展为 **B 站 + YouTube + 任意 yt-dlp 站点（generic）**。仓库里还能看到 `bili-study` 的地方只有三类，都是兼容或历史，不是项目名：

1. **旧数据目录** `~/.dsh/bili-study`：旧数据原地保留、不搬（本机即命中；新安装默认 `~/.dsh/vidglean`）。
2. **兼容层**：工具别名 `bilibili_study`、旧 API 前缀 `/api/bili-study`、旧环境变量 `BILI_STUDY_*`、知识包 schema 串 `dsh-bili-study/knowledge-pack@1`。
3. **历史文档/旧发布物**：CHANGELOG、README「曾用名」、docs/release/08-naming.md 等；`dist/dsh-bili-study-0.4.0.zip` 是 0.4.0 旧包。

## 0. 一句话

**一个 DSH 原生「单包双端」插件**：Host（Node，`lib/index.js`）向 Agent 注册工具 `video_study` + 向 Web 注册同源 HTTP API；Client（浏览器，`client/client.js`）是同一包的 React 无构建面板，调用该 API 渲染「观笺」；Python 子进程（`py/`）只做本机 ASR 与 yt-dlp 提取；所有数据落在本机 `~/.dsh/bili-study`。

```
┌────────────────────────── DSH Desktop (0.3.0-rc.4) ──────────────────────────┐
│  Agent / Tool 调用                      Web GUI（浏览器）                      │
│   video_study(action, …)                ┌──────────────────────────────┐     │
│        │                                │ client/client.js (React h()) │     │
│        │                                │  StudyApp: 资料库/8 个 tab/设置 │     │
│        ▼                                └──────────────┬───────────────┘     │
│  lib/index.js  (Host 入口, apply(ctx))                    │ fetch /api/vidglean/* │
│   ├─ toolsFor()  → defineTool → toolCtx.tools.register    ▼                      │
│   ├─ createApiHandler() → sctx.webServer.register(prefix)                    │
│   ├─ jobs Map: startJob() 异步任务 + 轮询 /job?id=                           │
│   └─ ops: opIngest/opSummary/opNotes/opCards/opQuiz/opAsk/opLearn/opExport/opDelete │
│        │                         │                        │                    │
│        ▼                         ▼                        ▼                    │
│   lib/pipeline.js            lib/analyze.js            lib/knowledge.js      │
│   platformOf → prepare       LLM: ctx.llm.stream       tags/search/pack      │
│    ├─ prepareBili  (lib/bili.js)    ▲                                        │
│    └─ prepareYtdlp (lib/youtube.js) ┘ ctx.agentDefaultModel / settings.model  │
│        │                                                                     │
│        ├─ ffmpeg (系统 PATH)  ├─ faster-whisper (venv)  ├─ yt-dlp (venv)     │
│        └─ py/transcribe.py / ytdlp_helper.py / qr_svg.py                    │
│                                                                              │
│  lib/store.js → ~/.dsh/bili-study/library/<id>/…  + settings.json            │
└──────────────────────────────────────────────────────────────────────────────┘
```

## 1. 目录与模块职责

| 层 | 文件 | 职责 |
|---|---|---|
| **插件入口（Host）** | `lib/index.js` (~662 行) | `export const name='dsh-vidglean'`、`VERSION`；`apply(ctx)` 注册工具、HTTP API、effect；settings v2 读写；任务队列；所有 op* 编排；环境/存储/账号信息 |
| 工具定义 | `lib/define-tool.js` (vendored) | JSON-schema 工具声明（`defineTool`），来自 @deepseek-ai/dsh-tools（MIT） |
| **平台检测/执行** | `lib/pipeline.js` (~364 行) | `platformOf()` → `bilibili｜youtube｜generic`；`prepare()` 三路分发；`prepareBili`；`prepareYtdlp`；ASR/ffmpeg 封装 |
| 平台标签 | `lib/platforms.js` | `PLATFORM_LABELS` / `labelOf()`（B站 / YouTube / 其他站点） |
| B 站源 | `lib/bili.js` | BV/av 解析、b23 短链、WBI 签名、view/分 P、字幕、DASH、扫码登录、Cookie |
| yt-dlp 源 | `lib/youtube.js` | URL 识别、`extractUrlId`、代理探测、`getMeta/getCaptions/download/getThumbnail/captionLangs` |
| **AI 分析** | `lib/analyze.js` (~300 行) | `currentRoute` → `ctx.llm.stream`；summarize / buildNotes / buildCards / buildQuiz / answerQuestion；`notesToMindmap`；`renderNotesMarkdown` |
| **存储** | `lib/store.js` | `DATA_ROOT` 解析；`safeId`；原子写；`meta/transcript/summary/notes/cards/quiz/chat` 读写；`listVideos` |
| 知识库 | `lib/knowledge.js` | 标签规范化；`searchLibrary` 扫库正文搜索；`buildKnowledgePack` 导出只读知识包 |
| **客户端** | `client/client.js` (~1005 行) | `window.__ModuleLoader__.load({id:'dsh-vidglean', factory})`；单文件 React（`h()`，无 JSX/无构建）；`StudyApp` 全 UI |
| Python | `py/transcribe.py` / `ytdlp_helper.py` / `qr_svg.py` | faster-whisper 转写；yt-dlp meta/captions/download/thumb；B 站二维码→SVG |
| 测试 | `test/platforms.test.mjs` | node:test 8 例 |

## 2. 生命周期 / 装配（`apply(ctx)`）

1. `export const inject = ['tools']`；bundle 由 `cordis.patch.yml` 声明，profile 安装后由 DSH 加载。
2. `apply(ctx)`：
   - `ctx.inject(['llm','agentDefaultModel'])`：拿当前 profile 的模型服务，通过 Proxy 暴露给 op；
   - `ctx.inject(['tools'])`：注册 **`video_study`** 与旧别名 **`bilibili_study`**；
   - `ctx.inject(['webServer'])`：注册 `/api/vidglean` 前缀处理器，**同一 handler 还注册旧 `/api/bili-study`（0.5.x 兼容）**；
   - `ctx.effect(store.ensureRoot())` 初始化数据根。
3. Client 侧：`ctx.slots.inject('sidebar.panellist')` 注册 label「观笺」；`ctx.slots.inject('main')` 注册 `StudyPage`；`ctx.effect` 注入样式。**Client 与 Host 同包但独立执行**（浏览器侧通过 `window.__ModuleLoader__` 加载，无打包步骤）。

## 3. 两条入口、一套 ops

### 3.1 Agent 工具：`video_study(action, …)`

一个工具、19 个 action：

| 类别 | action | 做的事 |
|---|---|---|
| 取材 | `ingest` | `opIngest` → `pipeline.prepare`：元数据 → 字幕/ASR → 可选媒体 → 写 `library/<id>/`，返回 meta |
| 一条龙 | `learn` | ingest → summary → notes → cards → quiz（每一步失败只记日志，继续，返回 partial） |
| 分步 | `summary / notes / cards / quiz` | 各自调 `analyze.*` → 写对应 JSON → 更新 meta |
| 问答 | `ask` | `rankSegments(transcript.segments, question, 10)` → 拼 prompt → LLM → 带 `[mm:ss]` 引用 |
| 阅读 | `list / show / doctor` | 资料库摘要列表；单条 meta+摘要；依赖自检 |
| 管理 | `export / delete / tag / search / pack` | 生成 `notes.md`；删目录+exports；写 tags；全库搜索；导出知识包 |
| 兼容别名 | `bilibili_study` | 与 `video_study` 完全相同 |

### 3.2 Web API：`/api/vidglean/*`（同源，旧前缀兼容）

`createApiHandler` 按 route 手写分发（无框架）：

- **读**：`GET /status`、`/library`、`/video?id=`、`/cover?id=`、`/account`、`/storage`、`/search`、`/jobs`、`/job?id=`；
- **写**：`POST /settings`、`/bili-qr`、`/bili-qr-poll`、`/bili-sessdata`、`/bili-logout`、`/youtube-cookies`、`/yt-test`、`/video-tags`、`/knowledge-pack`、`/open-folder`、`/storage/clean`、`/jobs`、`/jobs/clear`。
- **任务队列**：`POST /jobs {action,…}` → `startJob` → 内存 `Map` 保存 `{status, logs[≤200], result, error}`；Client `pollJob` 轮询 `GET /job?id=` 取日志/进度；`op*` 与工具共用同一份实现。
- **两入口共享 `lib/index.js` 的 op***：UI 的「一键学习」走 `/jobs` → `opLearn`；Agent 走 `video_study` → 同一 op。没有两套业务逻辑。

## 4. 平台抽象（0.5.0 现状）

- `platformOf(input)`：YouTube → `youtube`；BV/av/b23.tv/bili2233.cn → `bilibili`；其他任意 http(s) URL → `generic`；其他 → `null`。
- `prepare()`：`youtube|generic → prepareYtdlp(input,{platform})`；`bilibili → prepareBili`。
- 本地 ID：B 站 `<BV>-p<page>`；YouTube `yt-<11位>`；generic `web-<host>-<fnv32(base36)>`。
- **诚实的架构现状**：这是「三值分发 + 通用 yt-dlp 兜底」，还不是真正的 `PlatformAdapter` 对象注册表（目标设计见 `docs/release/05-platforms.md`）。B 站/YouTube 专用能力保留专用路径；generic 复用 yt-dlp 提取器，字幕仅 json3，多数站点落本机 ASR。

## 5. Ingest 流水线（`pipeline.prepare`）

```
resolve input → 元数据 → 写 meta.json（status=new）→ 已有 transcript 且非 force ?
   ├─ 有：跳过取字幕/转写
   └─ 无：字幕（B站 CC/AI；YouTube json3）→ 成功写 transcript.json
          └─ 失败/无字幕：下载音频 → ffmpeg 抽 16k wav → faster-whisper（本地模型）→ transcript.json
             └─ 0 段 → 抛 StudyError('ASR_EMPTY')
→ meta.status='transcribed' → keepMedia ? 下载媒体 → files 记录
```

- 中间产物（`.asr.json`、`audio.wav`、`.yt-tmp-*`）用后删；失败时尽量不留空条目。
- 转写来源写入 `transcript.source` / `meta.transcriptSource`。
- 重入：已有数据复用（`force` 才重做）；`opDelete` 删除目录及 `exports/<id>-*`。

## 6. AI 层（`lib/analyze.js`）

- **模型路由**：`currentRoute(ctx, settings)` = settings 手填 provider/model → 否则 `ctx.agentDefaultModel.currentSelection()` → 否则 `null`（NO_MODEL）。全部借 `ctx.llm.stream`，无硬编码 key。
- **产物**：summary（7 段式）→ `summary.json`；notes（标题/概览/章节：要点、原话证据、概念、公式、易错点、收获）→ 时间戳校正 → `notes.json`；`notesToMindmap` → 树/Markdown/Mermaid；cards 12–20 张；quiz 8–12 道；`answerQuestion`：`rankSegments` → 前 10 段 → 带 `[mm:ss]` 引用 → `chat.json`。
- 输入超限：`transcriptForPrompt` 限 52k 字符；`chunkTranscript` 18k 字符分块（≤8 块）。
- `parseJsonLoose` 容错解析；`normalizeNotes` 归一；导出 Markdown：`renderNotesMarkdown` → `notes.md`。

## 7. 存储模型（0.5.0 现实）

### 7.1 数据根

`DATA_ROOT` 解析顺序：`VIDGLEAN_HOME` → `BILI_STUDY_HOME`（旧，仍认）→ `<DSH_HOME>/vidglean` 若存在 → `<DSH_HOME>/bili-study` 若存在（本机命中）→ 默认 `<DSH_HOME>/vidglean`。**0.5.0 没搬数据**：`meta.files`、venv 的绝对路径与本机数据都在旧 `~/.dsh/bili-study`。

### 7.2 目录

```
~/.dsh/bili-study/
├─ settings.json            # schema:2 (bili/youtube/transcribe/provider/model); chmod 600; v1 首次写时备份 .bak-v1
├─ youtube-cookies.txt      # 可选，导入副本
├─ library/<id>/            # 一条视频 = 一个目录
│   ├─ meta.json            # id/platform/title/author/duration/cover/url/stats/tags/collections/favorite/studiedAt/status/transcriptSource/files
│   ├─ transcript.json      # {source, language, duration, segments:[{start,end,text}]}
│   ├─ summary.json / notes.json / cards.json / quiz.json / chat.json
│   ├─ notes.md             # 导出视图（可能落后于 notes.json）
│   └─ 媒体：audio.m4a / video.mp4 / video.m4s / cover.webp
├─ exports/                 # 任务快照 + knowledge-pack-<stamp>/
├─ models/                  # faster-whisper-small (~480MB)
├─ venv/                    # faster-whisper / yt-dlp / qrcode
└─ bin/                     # ffmpeg 备选目录
```

- 原子写：`atomicWrite`（临时文件 + rename）；`safeId` 只留 `[a-zA-Z0-9_-]`；`listVideos()` 扫描目录汇总（不加载全部大文件）。
- `settings`：v2 嵌套 ↔ 内部扁平；BOM tolerant；写串行化（`settingsWriteChain`）。
- **标准但尚未实现**：`knowledge.json`（schemaVersion 1）唯一真源 + `user-notes.md` + `user-state.json` 是 0.5.1+ 迁移目标；现状真源 = 旧 8 文件。

## 8. 知识库（`lib/knowledge.js`）

- `normTags`：中文逗号/分号/# 规范；
- `searchLibrary`：逐条读 meta/notes/summary/transcript 文本，按 query 词命中打分 + snippet；带 tag/platform 过滤。**没有索引**（现场扫库）。
- `buildKnowledgePack`：`exports/knowledge-pack-<ISO stamp>/` 输出 `manifest.json`（schema 串保留 `dsh-bili-study/knowledge-pack@1`、generator `dsh-vidglean`）+ README + `videos/<id>/{meta投影,summary.md,notes.json,cards.json,quiz.json,notes.md}`；默认不含逐字稿/聊天/媒体/Cookie；meta 投影剥离 `files` 与本地 cover。

## 9. Client UI 架构

- 单文件 React：`React.createElement`（别名 `h`），无 JSX 转译，零构建；CSS 为内联字符串 + `<style data-dsh-vidglean>`。
- **State**：`StudyApp()` 一个总组件，`useState` 管理资料库/当前视频/tab/输入/日志/错误/弹窗/设置表单/账号/存储/QR 等；`useEffect` 做加载、`pollJob` 轮询、QR 倒计时；`useMemo` 做 `visibleLibrary` 过滤。
- **布局**：顶栏（观笺 + 版本 chip + B站/YouTube 账号 pill + 输入框/一键学习/仅转写/设置/导出知识包）→ 横幅 → 左「我的资料库」（平台/状态筛选、标题搜索、搜正文、标签 chips、列表）/ 右内容区（8 个 tab 或设置 4 子 tab 或进度）。
- **API 层**：`apiGet/apiPost`，`API='api/vidglean'`；`runJob` 启动任务后 `pollJob`。
- **设置页**：4 tab（B站扫码/SESSDATA/退出；YouTube cookies/代理/画质/测试；转写与模型；存储与依赖）。
- 无独立路由：面板 tab 是本地 state；DSH slot 注册决定它出现在侧边栏和 main 区域。

## 10. 错误与失败策略

- `StudyError(code,message)` / `BiliError` / `YouTubeError`：带 code（`BAD_INPUT`、`ASR_EMPTY`、`NO_MODEL`、`YOUTUBE_BOT` 等）；工具错误文案带 code + 最近 8 条日志。
- 任务采用「部分成功」：`opLearn` 串行执行，各步 try/catch 记 `*Error`，不因一步失败丢掉已产出内容；面板显示失败项重试。
- 清理：`/storage/clean` 只清白名单；`opDelete` 删该视频目录 + 对应导出。
- API 统一 `{ok:true,value}` / `{ok:false,error,code}`。

## 11. 安全与隐私

- Cookie/SESSDATA 只存 `settings.json`（chmod 600）与 `youtube-cookies.txt`（仅本机副本）；`POST /bili-sessdata` 严格单段校验。
- 知识包默认剥离绝对 `files` 与非 http cover；不含 Cookie/聊天/转写（除非显式 include*）。
- 本地路径经 `safeId`；`opDelete` 校验目标在 `LIB_DIR` 下；无云端服务、无统计；LLM 通过 DSH `ctx.llm`。

## 12. 当前架构的已知缺口（诚实）

1. **平台适配器**：三值 if 分发，不是 `PlatformAdapter` 注册表；generic 与 YouTube 共享 proxy/cookies；generic 字幕只认 json3；ID hash 含 query 未归一化。见 `05-platforms.md`。
2. **存储**：`knowledge.json` 唯一真源未实现；`notes.md` 易过期；`tags/favorite` 散落 meta；索引未建。
3. **状态**：`jobs` 内存 Map（重启丢日志）；UI 单组件 useState 很大；无客户端路由。
4. **测试**：只有 8 个平台/tag 单测；无 UI/管道集成测试、无 CI。
5. **知识库**：搜索现场全库扫描；无主题/合辑/复习状态/导入导出双向。

## 13. 关键契约速查

- 工具名：`video_study`；旧别名 `bilibili_study`。
- HTTP 前缀：`/api/vidglean` + 旧 `/api/bili-study`（0.5.x 兼容）。
- 环境变量：`VIDGLEAN_HOME` / `VIDGLEAN_PYTHON` / `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES`；旧 `BILI_STUDY_*` 仍认，新名优先。
- 本地 ID：`<BV>-p<page>` / `yt-<id>` / `web-<host>-<hash>`。
- 设置 schema 2；知识包 schema 串 `dsh-bili-study/knowledge-pack@1`。
- 数据根：`~/.dsh/bili-study`（旧数据原地，本机）；新装默认 `~/.dsh/vidglean`。

> 相关文档：`README.md`、`docs/DETAIL.md`、`docs/release/05-platforms.md`、`06-storage-standard.md`、`09-status-and-answers.md`。
