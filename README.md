# VidGlean（观笺）· 多平台视频学习与知识库

> `dsh-vidglean` 0.6.0 — 把看过的视频，变成留得下的知识。

一个 DSH 原生视频学习插件：B 站、YouTube 及任意 yt-dlp 支持的站点 → 字幕或本机转写 → AI 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 带时间戳追问 / 知识库。

![观笺面板预览](preview.svg)

### 三个一眼能看到的亮点

- **知识库首页（默认视图）**：没选视频时看到的是「现在该学什么」——视频 / 闪卡 / 自测题 / 章节 / 概念 / 复习次数的统计瓦片，「今日复习」清单（每项带「新学 / 待复习 / 该回顾了」原因与「去复习」按钮，直达闪卡或自测），跨视频的**概念索引**（显示出现于几个视频，点来源直达笔记），以及最近更新的 5 条视频。今日复习由 **SM-2 间隔重复**调度：`dueAt` 到期优先，`dueToday` / `overdue` 统计，三档评分（忘了/模糊/记住了 → q=1/3/5）写回 `ease / intervalDays / reps / dueAt / lapses`。每次复习追加进 `reviews.jsonl`，首页有「复习记录（近 14 天）」细条与今日 / 近 7 天计数。
- **站内播放器**：选中视频后在 tabs 下方直接播放本机媒体（`<video>` / 仅音频时 `<audio>`，走支持 `Range` 的 `GET /media`）；点正文 / 笔记 / 闪卡 / 自测 / 引用里的**时间戳**就在原位跳进度（不再跳走到 B 站 / YouTube 开新标签）；没有本地媒体的知识包仍回退到 `window.open` 原片 `?t=`。资料库标题行有「知识库首页」可随时返回。
- **YouTube 少登录一步**：多数公开视频**不用登录就能学**（直接粘贴链接 → 学习）。只有遇到「确认不是机器人」/ 私有 / 会员视频时，才在 设置 → YouTube 点「**用 Chrome 登录 YouTube**」：插件开一个独立临时 Chrome 窗口（临时配置，不动你平时用的浏览器与登录），在里面登录 Google/YouTube 后自动把登录态存进 DSH 凭据库并关闭窗口（15 分钟未完成自动关闭；找不到 Chrome 时回退 Edge）。也可选「从本机浏览器读取 YouTube 登录态」：由 yt-dlp `--cookies-from-browser` 直接读（旧版 Chrome/Edge 或 Firefox 可用；新版 Chrome/Edge 的 v20 Cookie 读不了），或继续用 cookies.txt（三者都有时以 cookies.txt 为准）。

## 安装

### 1. 安装插件

```powershell
# 发布后（npm）
dsh plugin --profile desktop add dsh-vidglean
```

也可以在 DSH 的 **Plugins**（插件管理）页面用 **Add plugin** 添加本地目录（开发时用）。

### 2. 准备 FFmpeg（唯一系统依赖）

**不再需要 Python。** 本机只需要 FFmpeg；其余运行时资源由插件在首次使用时自动下载到 `~/.dsh/vidglean/`：

```powershell
# FFmpeg（Windows；macOS 用 brew install ffmpeg，Debian/Ubuntu 用 apt install ffmpeg）
winget install Gyan.FFmpeg
```

| 首次使用时自动获取                                  | 位置                                                | 体积     | 说明                                                     |
| --------------------------------------------------- | --------------------------------------------------- | -------- | -------------------------------------------------------- |
| yt-dlp 独立二进制（官方 release 2026.12.12）        | `~/.dsh/vidglean/bin/yt-dlp(.exe)`                  | ~23 MB   | 不依赖 Python 解释器；元数据 / 字幕 / 音频 / 视频 / 封面 |
| Whisper ONNX 模型（sherpa-onnx-whisper-small int8） | `~/.dsh/vidglean/models/sherpa-onnx-whisper-small/` | ~358 MiB | 首次无字幕转写时下载，按大小 + SHA-256 校验              |
| Silero VAD                                          | `~/.dsh/vidglean/models/silero-vad/silero_vad.onnx` | 1.7 MB   | 语音切块（Whisper 单次解码 ≤ 30 s）                      |

模型可选 `tiny` / `base` / `small`（默认）/ `medium` / `large-v3`（设置 → 转写与模型，共 5 个；未知值回显）。可用环境变量 `HF_ENDPOINT` 指定镜像，`VIDGLEAN_FFMPEG` 指定 FFmpeg，`VIDGLEAN_YTDLP_BIN` 指定已有 yt-dlp 二进制。

已实测平台：Windows x64（Node 22/24/26）与 Linux x64（Node 22，Docker Debian）。macOS 尚未实测。

### 为什么不再需要 Python？

本轮起三条本机能力全部改为 Node 原生，`python/` 目录已删除：

1. **无字幕语音转写** → `media/whisper.js`：`sherpa-onnx-node`（ONNX Runtime 预编译 N-API，无 compiler）+ Whisper ONNX int8 + Silero VAD。与 DSH 官方本地 STT 插件（`dsh-experimental-speech-to-text-sensevoice`）同一套原生运行时；同步解码放在 `media/whisper-worker.js` 子进程里，取消/超时靠 kill。
2. **YouTube / generic 站点解析下载** → `media/youtube.js` 直接 spawn 官方独立 `yt-dlp` 二进制（`-J`、`--write-subs`、`-f` 等），不再经 `ytdlp_helper.py`。
3. **B 站登录二维码** → `media/qr.js`：`uqr`（纯 JS，零依赖）直接生成 SVG data URL。

**边界**：第一次无字幕转写需要联网下载 ~358 MiB 模型（encoder 107.2 + decoder 250.1 + tokens 0.8 MiB）+ 1.7 MiB VAD（或提前放好）；没有网络可用 `HF_ENDPOINT` 镜像。`/status` 的环境自检会显示 Whisper 模型是否已就绪、yt-dlp 是否已下载。

## 快速开始

1. 侧边栏点「**观笺**」→ 粘贴 B 站 / YouTube / 其他站点链接 → 「一键学习」。
2. 或对 Agent 说：「帮我总结这个视频 <链接>」，Agent 会调用 `vidglean(action=learn, url=...)`。
3. 结果在 `~/.dsh/vidglean/library/<id>/`；面板可按平台筛选、搜索、查看、导出 `notes.md` / 知识包。
4. 没选视频时就是**知识库首页**（统计 / 今日复习 / 概念索引 / 最近更新）；选中视频后可在 tabs 下方**站内播放**，点任何时间戳直接跳进度。
5. YouTube 免登录先试；需要登录时才到 设置 → YouTube，优先点「用 Chrome 登录 YouTube」（不读取你平时的浏览器 profile），或用 cookies.txt 导入。

## 支持的数据源

| 平台                    | 链接格式                                                                          | 元数据       | 字幕                                                                                        | 下载                                                   | AI 学习产物                         |
| ----------------------- | --------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| **B 站**                | 视频链接 / BV 号 / b23.tv 短链，支持分 P                                          | 公开 web API | 站方 CC / AI 字幕（登录可提高命中）                                                         | DASH → m4a + m4s → ffmpeg 封装 mp4                     | 全部                                |
| **YouTube**             | watch?v=、youtu.be、shorts、live、11 位 ID                                        | yt-dlp       | 人工字幕 / 自动字幕（json3 / vtt / srt，优先 json3），无字幕走 ffmpeg + sherpa-onnx Whisper | yt-dlp（mp4 H.264 ≤ 360/480/720/1080p 可选；音频 m4a） | 全部                                |
| **其他站点（generic）** | 任意 http(s) URL，经 yt-dlp 通用提取器（Vimeo/TED/archive.org/…；不保证全部站点） | yt-dlp       | 尝试 json3 / vtt / srt 字幕（优先 json3），多数会落到本机 Whisper                           | yt-dlp 最佳音视频（best fallback）                     | 全部（需登录/DRM/付费的站点不可用） |

## 工具 action（`vidglean`）

| 类别   | action                                  | 作用                                                            |
| ------ | --------------------------------------- | --------------------------------------------------------------- |
| 取材   | `ingest`                                | 只下载/转写，不调用模型                                         |
| 一条龙 | `learn`                                 | ingest → summary → notes → cards → quiz（单步失败不丢其他结果） |
| 分步   | `summary` `notes` `cards` `quiz`        | 分别生成并保存                                                  |
| 追问   | `ask`                                   | 检索最相关转写片段 → 带 `[mm:ss]` 引用回答                      |
| 跨视频 | `ask-all`（或 `ask` 不带 id）           | 整库 / 筛选后多视频检索并回答，带 `[#n mm:ss]` 来源引用         |
| 阅读   | `list` `show` `doctor`                  | 资料库列表、单条详情、依赖自检                                  |
| 管理   | `search` `tag` `pack` `export` `delete` | 全库正文搜索、标签、知识包、Markdown、删除                      |

`ask` 带 `id` / `url` 时只问这一个视频；不带 `id` / `url`（或显式用 `ask-all`）时跨资料库问答：`topK` 是最多参考几个视频（默认 4，1–8），`perVideo` 是每个视频最多取几段（默认 4，1–8），还可加 `platform` / `tag` / `collection` 缩小候选范围。`pack` 可传 `ids`（视频 ID 数组）指定打包范围，默认整个资料库；`includeTranscript` / `includeChat` 控制是否带逐字稿 / 问答记录。`search` 可加 `collection` 按合辑过滤；`import-pack`（`dir` / `overwrite`）导入之前导出的知识包。

### 跨视频问答（全库提问）

- **入口**：**知识库 → 全库问答** tab（全库唯一入口；侧栏旧的「💬 全库提问」浮层已在 UX round 6 删除）。输入问题 →「提问」→ 走 `POST /jobs {action:"ask-all", question, platform?, tag?, collection?}`（可取消 / 看进度与日志；取消不算错误）；结果渲染为答案文本 +「引用（N）」（`[#编号 mm:ss]` chip，点击打开对应视频并跳时间点）+「依据片段（N）」。答案带 `[#n mm:ss]` 来源编号引用，无匹配时直接返回 `NO_CROSS_MATCH_ANSWER`（不调用模型）。
- **Agent**：`vidglean(action="ask-all", question="…", topK?=4, perVideo?=4, platform?/tag?/collection?)`；或 `action="ask"` 不带 `id` / `url`（同义）。
- **HTTP**：`POST /jobs {action:"ask-all", question, topK?, perVideo?, platform?, tag?, collection?}` → 普通 job（`GET /job?id=` 取 `progress` / `logs` / `result: {text, citations, sources, retrieved}`，`POST /jobs/cancel` 取消；只读、不参与 `JOB_CONFLICT`、不写 exports 快照、重启后不自动续跑）。同步 `POST /ask-all {question, …}` 仍保留兼容（请求断开即中止，返回 `{ok, value, logs}`）。
- **刷新接回**：面板挂载时 `GET /jobs` 查最近 `running` 的 job 并用 `pollJob` 接回（busy / 进度 / 日志）；重启后 `interrupted` 的 job 给一次提示。
- **任务历史**：进度页列出最近任务（`GET /jobs?list=1`：动作 / 状态 / 开始时间 / 目标 / 错误 / 可折叠日志）；「清除已结束」经页内确认后 `POST /jobs/clear`，运行中的任务保留。打开进度页即刷新；也可以通过顶栏 busy 横幅的「查看」进入。
- **错误本地化**：EN 界面按 host 的稳定 `code` 映射（`JOB_CONFLICT` / `META_LOCK_TIMEOUT` / `BAD_SETTING` / `BODY_TOO_LARGE` / `JOB_INTERRUPTED` / `NO_LLM` / `NO_MODEL`，以及 YouTube 的 `YOUTUBE_COOKIE_DB_LOCKED` / `YOUTUBE_COOKIE_DECRYPT` / `YOUTUBE_COOKIE_DB_MISSING` / `YOUTUBE_BOT` / `YOUTUBE_PRIVATE` / `YOUTUBE_MEMBERS`），无 `code` 时回退 host message。
- **数据源 / 筛选**：删掉最后一条 generic 视频后，资料库的 generic 平台筛选自动回退到「全部」（不会留一个空 tab）。**侧栏与知识库筛选双向联动**（round 7）：平台 / 标签 / 合辑是同一份 state——在 KB 的筛选条里选平台会写回侧栏筛选，在侧栏改筛选 KB 的 chips/selects 同步；侧栏「搜正文」的 `GET /search` 也带 platform / tag / collection。

0.3.0 新增：概览里的**复习状态**（未学 / 学习中 / 已复习 / 已掌握，记录复习次数与最近时间）与**合辑**编辑；资料库按复习状态 / 合辑筛选；设置 → 存储与依赖里的**导入知识包**；长视频的 notes / cards / quiz 也会**分块生成**（不再丢中段）；VTT / SRT 字幕回退；generic 链接自动去掉 utm 等跟踪参数。

### 知识库：观笺内的 embedding 检索视图

- **入口**：知识库是「观笺」**同一个侧栏面板内的视图**（`tab === 'kb'`），不再有第二个侧栏入口 / 第二个主面板 / 会话 tab。学习页顶栏有「◈ 知识库 →」，学习首页有同名入口按钮；知识库页有「← 返回视频学习」（回到进入前的 study tab，默认概览）。
- **检索**：知识库 → 检索 → 输入自然语言问题，选「混合 / 语义 / 关键词」，并可按 **平台（全部 / B 站 / YouTube / 其他站点）/ 标签 / 合辑** 筛选（`GET /kb/search?...&platform=&tag=&collection=`；同一个筛选条也作用于全库问答）。混合 = Ollama cosine 语义相似度 + BM25 关键词分（+0.08 上限）；每条结果显示类型（字幕/笔记/概念/闪卡/自测/总结）、时间戳、语义分与关键词分，可一键打开视频并跳到该时间点。
- **建立向量索引**：知识库 → 索引与数据 → 「⚡ 重建向量索引」（走共享 job：KB data pane 显示进度 / 日志 / 「取消任务」，也可在进度页查看；完成后显示索引完成摘要）。**`reindex` 是全局独占写**：运行期间不能启动其它写任务，其它写任务运行时也不能启动 reindex（只读 `ask-all` 不受影响）。先在本机 Ollama 拉取模型（`ollama pull qwen3-embedding:0.6b`）。索引存 `~/.dsh/vidglean/cache/embeddings/<视频ID>.json`（base64 Float32，每视频一个文件，不写进 meta.json）；内容 hash 不变不重复嵌入，换模型才需重建。
- **全库问答**：知识库 → 全库问答；**异步 job**（`POST /jobs {action:"ask-all"}` → 轮询 `GET /job?id=`，进度条 / 日志 / 取消按钮）→ 语义检索找 evidence → 模型按 `[#编号 mm:ss]` 引用作答；Ollama 不可达自动回退关键词。筛选（平台 / 标签 / 合辑，与侧栏联动）同样传入 ask-all。刷新后由挂载时的 `GET /jobs` 接回，完成后自动切到知识库并显示已生成的答案。
- **设置**：`embeddingProvider`（`ollama` 默认 / `off`）、`embeddingBaseUrl`、`embeddingModel`（schema 3 `embedding:{provider,baseUrl,model}`，可写、有校验）。

## 数据、隐私与外部请求

```
~/.dsh/vidglean/            # 数据根（VIDGLEAN_HOME 可覆盖）
  settings.json            # schema 3：非敏感设置（代理、画质、转写、provider/model）
  library/<视频ID>/        # meta.json / transcript.json / summary.json / notes.json / cards.json /
                           # quiz.json / chat.json / notes.md / audio.m4a / video.mp4 / cover.webp
  models/                  # sherpa-onnx-whisper-<size>/ 与 silero-vad/（small 约 360 MiB）
  bin/                     # 独立 yt-dlp 二进制（约 23 MB）
  exports/                 # 任务结果 JSON 快照 + knowledge-pack-<时间>/
  cache/embeddings/<id>.json  # 语义向量索引（可重建的派生缓存；删掉不丢学习内容）
  venv/                    # 旧版 Python 环境，已不再使用（可删）
```

- 登录 Cookie（B 站 SESSDATA、YouTube cookies）通过 DSH 凭据库保存（`~/.dsh/.credentials.yaml` 中的 `dsh-vidglean/bilibili`、`dsh-vidglean/youtube-cookies` 两条 grant 记录），不再写入 `settings.json`。
- YouTube cookies 只在调用 yt-dlp 时写入 `~/.dsh/vidglean/.yt-cookies-*.txt` 临时文件（0600），调用结束后立即删除；异常退出的残留会在下次启动 / 清理临时文件时处理。
- 「用 Chrome 登录 YouTube」：插件只读它自己启动的临时 Chrome/Edge 窗口（独立临时 profile + 本机调试端口），通过 CDP `Storage.getCookies` 取 cookie，写成语义为 YouTube/Google 登录态的 Netscape 文件存入 `dsh-vidglean/youtube-cookies` 凭据记录；**不读取、不解密你平时浏览器 profile 的 cookie 数据库**。登录态只用于后续 YouTube yt-dlp 调用时生成临时 cookies 文件（同下一条）；日志与 HTTP 响应只给 cookie 数量与登录态，不回显 cookie 值。15 分钟未完成自动关闭并删除临时目录；`finish` / `cancel` 也会关闭窗口并清理。
- 「从本机浏览器读取 YouTube 登录态（yt-dlp）」：yt-dlp 以 `--cookies-from-browser <browser>` 直接读本机浏览器 Cookie 数据库，插件自身不复制、不写入、不上传 Cookie 值（只在设置里保存浏览器名 `youtubeBrowser`）；该方式可能因浏览器正在运行锁住数据库（Chrome / Edge 常见）或 DPAPI 解密失败而报错。新版 Chrome/Edge（v20 App-Bound 加密）建议改用上面的「用 Chrome 登录 YouTube」窗口，或导入 cookies.txt。
- 旧版 schema 2 的 `settings.json`（含 cookie / cookiesPath）会在首次启动或首次读取时自动迁移到凭据库并从设置文件移除；如果 DSH 凭据服务不可用，插件会保留旧值并提示，不会静默丢凭据。
- Cookie 值不进入 `/status`、`/account` 响应与知识包导出；`/account` 与知识包不含本机路径（`/status.env` 会返回 ffmpeg/yt-dlp 路径与数据根的本机路径，供面板显示）。建议 B 站 / Google 都用小号。
- **Embedding（本地 Ollama）**：语义检索默认用本机 Ollama `http://127.0.0.1:11434` 的 `qwen3-embedding:0.6b`，转写/笔记等 chunk 文本只发给本机 Ollama，不出网；可在「知识库 → 索引与数据 → Embedding 设置」改成别的本机地址/模型或关闭（关闭即纯 BM25 关键词检索；Ollama 不可达时自动回退）。
- **离开本机的数据**：读取视频信息 / 字幕 / 媒体时请求 B 站 web API 或通过 yt-dlp 请求 YouTube / 目标站点；转写稿与笔记片段会发送给你在 DSH 中选择的模型（总结、知识点、闪卡、自测、追问）；首次转写默认从 `https://huggingface.co` 下载 Whisper 模型（可用 `HF_ENDPOINT` 改镜像，如 `https://hf-mirror.com`）。除此之外插件没有自己的云端服务、遥测或统计。
- 关闭插件后，`vidglean` 工具、侧边栏面板与 `/api/vidglean` 路由消失；已下载的媒体与笔记仍留在磁盘上。
- 环境变量：`VIDGLEAN_HOME`、`VIDGLEAN_FFMPEG`、`VIDGLEAN_YTDLP_BIN`（指定已有 yt-dlp 二进制）、`VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`、`HF_ENDPOINT`（模型下载源，默认 `https://huggingface.co`）、`HTTPS_PROXY`/`ALL_PROXY`（代理回退）、`DSH_HOME`（数据根默认 `$DSH_HOME/vidglean`）；跨进程 meta 锁可调 `VIDGLEAN_META_LOCK_WAIT_MS`（默认 10000）、`VIDGLEAN_META_LOCK_RETRY_MS`（默认 25）、`VIDGLEAN_META_LOCK_STALE_MS`（默认 30000）；搜索索引跨进程锁 `VIDGLEAN_SEARCH_LOCK_WAIT_MS`（默认 2000）、`VIDGLEAN_SEARCH_LOCK_RETRY_MS`、`VIDGLEAN_SEARCH_LOCK_STALE_MS`（默认 30000）。
- 删除视频会同时删除资料库目录与该 id 的 exports 副本。

## 依赖

- **DSH 宿主**：只使用公开的 `tools` / `llm` / `agentDefaultModel` / `webServer` / `credentials` 与客户端 `slots` / `locale`，不依赖其他 DSH 插件。
- **运行期依赖（3 个 npm 包）**：`uqr@^0.1.3`（二维码，纯 JS）、`sherpa-onnx-node@^1.13.8`（本地 Whisper 的 ONNX Runtime 原生绑定，按平台自动安装预编译包）、`https-proxy-agent@^9.1.0`（模型下载走系统代理）。peer 依赖只有官方 `@deepseek-ai/dsh-tools@0.3.0-rc.4`（`defineTool`，MIT，由 DSH 安装提供）。客户端是原生 React `h()`，源码按功能拆成 `src/client/*.js`，由本地构建脚本拼成 `client.js`（无 bundler）。
- **外部二进制 / 模型**：yt-dlp 2026.12.12 独立发布版自动下载到 `bin/`；sherpa-onnx Whisper ONNX int8 + Silero VAD 自动下载到 `models/`。二者都不经 npm 打包。
- **TypeScript 源码**：`index.ts` 与 `src/host/**/*.ts` 是唯一手写真源，`pnpm run build` 用 `tsc -p tsconfig.build.json` 编译并 Prettier 成同目录 `.js`（随包提交，DSH 加载器与 npm 包运行 `.js`；Node 不允许从 `node_modules` 做类型剥离）。`src/client/**/*.ts` 是客户端分片，`scripts/build-client.ts` 用 Node `stripTypeScriptTypes` 去掉类型后按 `CLIENT_ORDER` 拼接为根 `client.js`。**改任何 `.ts` 后必须 `pnpm run build`，`build:check` 会拒绝过期产物。** `pnpm run typecheck` 用三套 tsconfig（`tsconfig.json` 覆盖 host/test/scripts；`tsconfig.shared.json` 只含 host + scripts；`tsconfig.client.json` 检查构建后的 `client.js`），三套都是 `strict:true`。
- **系统**：FFmpeg（`winget Gyan.FFmpeg`）、Node ≥ 22.18（DSH 自带）。
- **数据源**：B 站非官方 web API；YouTube 与 generic 通过 yt-dlp；均非官方开放平台。

## 版本与发布

版本号以 `package.json` 为唯一来源，也用 `package.json#version` 显示在插件 UI 与 `/status.version`。**发版节奏（0.6.0 起）**：不再每轮收尾就 bump；日常改动记在 `CHANGELOG.md` 顶部 `[Unreleased]` 段，只有有意义的里程碑且用户确认后才发版（见 [docs/PUBLISHING.md](docs/PUBLISHING.md) §1）。已发布 tag 保留不动。

发版用 [bumpp](https://github.com/antfu/bumpp)（当前 10.4.1；12.x 试过已回退）：

```bash
pnpm run release       # bumpp：选择版本号 → 改 package.json → 提交 → 打 v<version> tag（不 push）
git push --follow-tags
npm publish --access public
```

`pnpm run release` 只改 `package.json`（`pnpm-lock.yaml` 没有 root 版本字段、不参与 bump），然后创建 `v<version>` tag；CHANGELOG 需要同步手写当次条目。发布前务必跑 `pnpm run check`（格式化检查 + ESLint + 全部测试 + 打包清单校验）。

## 开发与测试

```bash
pnpm install            # 安装依赖（lockfile：pnpm-lock.yaml；含 @deepseek-ai/dsh-tools，仅 peer + dev）
pnpm run lint           # ESLint：index.js、src/host/**/*.js、test、scripts 与生成的 client.js（.ts 源码不直接 lint，经编译产物检查）
pnpm run format:check   # Prettier
pnpm run build          # src/host/**/*.ts → 同目录 .js（tsc）+ src/client/**/*.ts → client.js（strip + 拼接 + Prettier），提交产物
                        # 改任何 .ts 后先 build；pnpm run check 先是 verify:pnpm，再做只读的 build:check（不会重写产物）
pnpm test               # node --test（无需网络）
pnpm run test:coverage  # 覆盖率报告
pnpm run verify:pack    # pnpm pack 清单校验（临时目录真实打包，不发布）
pnpm run build:check    # 只读：校验 client.js 与 src/client 一致（CI 用；不会替你重写产物）
pnpm run typecheck      # tsc --noEmit：host/test/scripts 全 strict:true + client.js（strict:true）
pnpm run verify:pnpm    # 校验当前用的是 pnpm（npm/yarn 运行的 `pnpm run` 会失败；check 的第一步）
pnpm run check          # verify:pnpm + build:check + format:check + typecheck + lint + test + verify:pack（以上全部）
```

`test/host/` 覆盖平台识别与适配器注册表、工具 action 分发、设置与凭据迁移、HTTP API、知识包与打包清单、任务持久化/进度、搜索/RAG、分块摘要、媒体下载续传、ingest 注入式测试、性能预算与文档一致性；`test/client/` 校验客户端源码分片可拼接为 `client.js`、模块加载器约定、slot 注册、视图组件、进度条/ConfirmDialog/焦点管理/CSS token/i18n 字典。云端不跑真实下载 / LLM 调用。

**工程约束（0.4.0 起）**

- **只能用 pnpm**：`packageManager: pnpm@12.30.1` + `pnpm-workspace.yaml`（`verifyDepsBeforeRun: error`、`engineStrict`、`strictPeerDependencies`、`autoInstallPeers: false`、`strictDepBuilds: true`）+ **0.4.1 起** `pnpm run check` 的第一步是 `pnpm run verify:pnpm`（`scripts/check-pnpm.ts`；npm/yarn 环境下运行 pnpm 脚本会失败）。0.4.0 曾把守卫做成 `preinstall`，但 `scripts/` 不进 npm tarball，消费者安装时必败，故已移除；现在 npm tarball 不带任何 install 期生命周期脚本。`pnpm install --frozen-lockfile` 是唯一受支持的安装方式。
- **ESLint 正确性规则加严**：`eqeqeq` / `no-var` / `prefer-const` / `no-throw-literal` / `no-return-await` / `no-unneeded-ternary` / `no-useless-return` / `no-loop-func` / `no-useless-concat` / `object-shorthand` / `prefer-template`（host/test/scripts）+ `no-shadow` / `no-param-reassign` / `consistent-return`；`eslint . --max-warnings=0`。
- **TS 子项**：**全部源码、脚本、测试、client 都是 TypeScript 且三份 tsconfig 均 `strict: true`**（0 error）：`tsconfig.shared.json` 覆盖 `index.ts` + `src/host/**/*.ts` + `scripts/**/*.ts`；`tsconfig.json` 覆盖 tests + 两份 `.mjs` 配置；`tsconfig.client.json` 覆盖构建产物 `client.js`。strict 的 `useUnknownInCatchVariables`、`noImplicitThis` 也已开启（catch 变量在本轮改成 `: any` 显式标注；client 5 处用 JSDoc 收窄）。附加开关还有 `noImplicitReturns`、`noUncheckedIndexedAccess`、`noUnusedLocals`、`noUnusedParameters`、`noFallthroughCasesInSwitch`、`noPropertyAccessFromIndexSignature`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noUncheckedSideEffectImports`、`erasableSyntaxOnly`、`isolatedModules`。
- **性能**：`pnpm run bench`（200 条合成库 listVideos 55→17ms、warm search 4→1ms，详见 [docs/PERFORMANCE.md](docs/PERFORMANCE.md)）；`test/host/perf.test.ts` 守预算。

发布流程（版本约定、门禁、bump/tag/Release/npm publish、回滚）见 [docs/PUBLISHING.md](docs/PUBLISHING.md)。

## 目录结构

```
index.ts             宿主装配入口（源码）：export name/inject/VERSION/apply(ctx)，只做注册；index.js 为编译产物
client.js            客户端构建产物（提交，勿手改）
src/
  host/              宿主（Node）实现，按域分层（依赖只能向下）
    shared/          abort.js · errors.js · clock.js · constants.js · version.js · types.js · text.js   零业务依赖
    library/         store.js（磁盘布局唯一所有者）· knowledge.js（搜索 / 知识包）
    media/           exec.js · transcode.js · whisper.js · whisper-worker.js · ingest-bili.js ·
                     ingest-ytdlp.js · bili.js · youtube.js · qr.js · platforms.js · ids.js · adapters.js
    ai/              llm.js · prompts.js · json.js · timestamps.js · chunks.js ·
                     summarize.js · notes.js · cards.js · quiz.js · ask.js · markdown.js
    settings/        settings.js · validate.js · cookie-files.js
    runtime/         state.js · jobs.js · environment.js · account.js · storage.js
    http/            http.js · router.js · routes/{status,home,library,storage,account,settings,jobs,kb,yt-login}.js
    pipeline.js      21 行的 ingest 分发器：PlatformAdapter 注册表（getAdapter → adapter.prepare）
    ops.js           操作编排：ingest/summary/notes/cards/quiz/ask/ask-all/learn/export/delete
    tools.js         vidglean 工具定义（defineTool schema + action 分发）
    format.js        vidglean 文本结果格式化
  client/            客户端（React h()）源码，28 个分片（4 个子目录），由 scripts/build-client.ts 拼接
    bundle-header.js / styles.js / state.js / video-actions.js / settings-actions.js /
    app-shell.js / study-app.js / panel-apply.js           # 入口、状态与动作
    components/         confirm-dialog.js                   # ConfirmDialog + 焦点陷阱工具
    lib/                api.js / format.js / markdown.js / i18n.js / i18n-zh.js / i18n-en.js   # 纯工具（HTTP、时间/字节格式化、Markdown 渲染、i18n 字典）
     views/              views-study.js / views-session.js / views-home.js / views-player.js / views-kb*.js  # 内容视图（概览/总结/笔记/导图/闪卡/自测；原文/追问/进度/横幅；知识库首页/播放器/KB）
    settings/           common.js / bili.js / youtube.js / transcribe.js / storage.js / router.js
tsconfig.json        TypeScript 类型门禁（noEmit；覆盖 ts 源码、scripts 与测试，strict:true）
tsconfig.build.json  宿主构建：tsc .ts → 同目录 .js（rewriteRelativeImportExtensions）
tsconfig.shared.json 全 host + scripts strict 门禁（index.ts + src/host/**/*.ts + scripts/**/*.ts，strict:true）
tsconfig.client.json client.js 的类型门禁（strict:true）+ types/client-globals.d.ts
scripts/
  build-client.ts   src/client 分片按 CLIENT_ORDER 拼接 + Prettier → client.js
  verify-pack.ts    pnpm pack 清单校验（临时目录打包）
docs/
  ARCHITECTURE.md    架构与代码地图（含依赖方向、为什么不再需要 Python）
  PROVENANCE.md      来源与出处、依赖边界
test/
  host/              node:test 宿主单测（含 QR / yt-dlp 资产 / Whisper 列表）
  client/            客户端构建一致 / loader 契约 / 渲染 smoke 测试
locale/              界面文案 en.json / zh.json
```

**为什么有这些目录**

- `src/host/shared`：没有业务依赖的最小件（错误类、取消、clock、版本号、常量），所有层可 import。
- `src/host/library`：唯一拥有 `~/.dsh/vidglean` 磁盘布局的层（store 含 quiz/chat/notes.md/exports 访问器）。
- `src/host/media`：外部世界与子进程（B 站 API、yt-dlp、ffmpeg、ASR、平台识别）。不 import runtime/ops/ai。
- `src/host/ai`：文本 → 模型 → 文本。纯函数子集（prompts/json/timestamps/markdown）不依赖 media 或磁盘。
- `src/host/settings`：设置 schema 3、凭据记录、schema 2 迁移、临时 cookies 文件、POST 校验。
- `src/host/runtime`：进程级状态与诊断（ctx 绑定、任务 Map、环境探测缓存、登录态缓存、存储统计）。
- `src/host/http`：传输层（JSON/2 MiB body、36 条路由表含 `POST /ask-all`、`POST /yt-login`、`GET /yt-login`、`POST /yt-login/finish`、`POST /yt-login/cancel`、`GET /knowledge-home`、`GET /media` + 统一错误边界、9 个按资源拆的 routes handler 文件）。
- `src/host/pipeline.js` + `ops.js` + `tools.js`：入口薄壳与编排（两条入口共用同一套 `op*`）。
- `src/client/`：浏览器面板源码，按领域分 `lib/`（纯工具）· `views/`（内容视图）· `settings/`（设置面板 + 路由）与根级入口/状态/动作；`pnpm run build` 生成根 `client.js`，运行期只加载 `client.js`。
- `media/whisper*.js`：本地 Whisper（sherpa-onnx-node + ONNX 模型）；`media/youtube.js` 直接调用独立 yt-dlp；`media/qr.js` 纯 JS 二维码。**没有 Python。**
- `scripts/`、`test/` 与 `docs/` 的大部分是开发用，不进 npm 包；随包的只有 `docs/ARCHITECTURE.md` / `docs/PUBLISHING.md` / `docs/PROVENANCE.md` / `docs/DETAIL.md`、`README.md` / `README.zh.md`、`CHANGELOG.md` 与 `preview.svg`（见 `files` 白名单；详情页不声明 `meta.detail`，回退到 `README.md`，其余仓库文档只在 GitHub 上看）。
- `THIRD-PARTY-NOTICES.md`：第三方许可声明。分发包里保留的合规文本，不参与运行；`LICENSE` 是本项目自己的 MIT 许可。

依赖方向（单向，无环；`test/host/release.test.ts` 有断言守住）：

```
index.js → http/router · tools · runtime/state · library/store · shared/*
http / tools / ops.js → 全部下层（组合根）
runtime → shared · library · settings · media/exec · ai/llm
media   → shared · library/store · settings/cookie-files
ai      → shared（+ ai 内部生成器 → llm/prompts/json/timestamps）
library → shared（+ knowledge → ai/markdown，仅此一个纯函数）
settings → shared
shared  → node:* only
```

## 架构速览

- 单包双端：Host（Node）注册工具 `vidglean` + HTTP `/api/vidglean/*`；Client 是同一包内的 React 面板，源码在 `src/client/`，构建成 `client.js`。
- 两条入口共享 `src/host/ops.js` 的 `op*`：UI 通过 `POST /jobs`（`src/host/runtime/jobs.js` 内存任务队列 + 轮询 `/job`）；Agent 直接调 `src/host/tools.js` 的 `vidglean`。
- 平台三路分发：`bilibili`（专用 web API）→ `youtube` / `generic`（yt-dlp 通用适配器）。
- 数据根唯一：`~/.dsh/vidglean`；条目一个目录一套 JSON；知识包导出到 `exports/knowledge-pack-<时间>/`。
- 详细分层、数据流、已知缺口见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 边界（诚实说明）

- 0.6.0 已做：持久搜索索引（`cache/search-index.json`）、跨视频问答（`vidglean(action="ask")` 不带 id 或 `action="ask-all"`、`POST /ask-all`）、多进程 meta 文件锁、job 重启自动续跑（summary/notes/cards/quiz/export）、B 站 durl 多段拼接、per-site generic 代理/画质、a11y 专项（tablist/aria/方向键/闪回 aria-expanded/label）。
- 未做：播放列表、直播、弹幕/评论、分镜抽帧、多账号、knowledge.json 唯一真源迁移（刻意保留多文件真源）。主题树（合辑 `父/子` 路径）、SM-2 间隔重复 + 每日复习历史、SRT 导出、知识包 merge（冲突带 local/incoming 值预览）、逐站点设置、倒排索引 `schema@2` 均在本轮 `[Unreleased]` 里（版本仍 0.6.0，未发布）；真实浏览器 E2E 的最小 smoke（`pnpm run e2e`，headless Chrome + 真实 React 19）已加，尚不是全流程 E2E。
- generic 是尽力而为：需登录/DRM/付费站点不可用；字幕支持 json3 / vtt / srt（优先 json3），多数落本机 ASR；有独立 `genericProxy` / `genericMaxHeight`（0.6.0 起；代理留空回退 YouTube 代理或自动探测；画质默认 720，**不**跟随 YouTube 的 youtubeMaxHeight）；**不再共享 cookies**。
- AI 生成内容可能有误，全部带时间戳可回查。
- 已知缺陷与后续改进见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)「已知缺口」。
- 0.1.0 评审后的 UI 合规设计与架构演进路线稿已移出插件仓库（归档于插件仓库之外），当前实现以本文与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 为准。
- 0.3.0 已知未验证项：真实浏览器里的 locale 切换 / 对话框 / 复习按钮点击（client 为 React stub 测试）；真实 notes/cards/quiz 分块 LLM 全链路（mock 测试）与真实 VTT/SRT 下载；`src/client` 纳入 tsc（0.3.0 时 strict:false；现已 strict:true）。已做真实联网冒烟：B 站 live view/getDash/getDurl 下载、yt-dlp live getMeta、真实 LLM 分块 summary 与 ask。

## 文档地图

| 文档                                               | 看什么                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| [README.zh.md](README.zh.md)                       | 中文版入口标识（主 README 本身即中文，完整内容见 README.md）       |
| [docs/DETAIL.md](docs/DETAIL.md)                   | 深度使用指南：SM-2 复习、主题树、per-site 设置、知识包 merge、导出 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)       | 架构、模块职责、数据流、安全边界、已知缺口                         |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)       | 开发环境、pnpm 强制、ESLint/TS 规范、测试分层、提交规范            |
| [docs/SECURITY.md](docs/SECURITY.md)               | 威胁模型、凭据处理、路径与外部输入安全、漏洞报告                   |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | 常见问题：FFmpeg / yt-dlp / Whisper / 代理 / cookies / LLM / 任务  |
| [docs/GLOSSARY.md](docs/GLOSSARY.md)               | 术语表：action、job、meta、review、知识包、DASH、WBI…              |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md)         | 性能基准（`pnpm run bench`）、优化前后数字、已知上限               |
| [docs/ROADMAP.md](docs/ROADMAP.md)                 | 未实现能力推进计划：分阶段、验收标准、估算                         |
| [docs/PUBLISHING.md](docs/PUBLISHING.md)           | 发版清单（bump → tag → CI → Release → npm）                        |
| [docs/PROVENANCE.md](docs/PROVENANCE.md)           | 来源、第三方依赖与许可                                             |
| [CHANGELOG.md](CHANGELOG.md)                       | 各版本变更                                                         |

**0.4.0 变更要点**：Agent 工具名改为 **`vidglean`**（Breaking，旧名不再注册）；pnpm 强制（`pnpm-workspace.yaml`；0.4.0 曾用 `preinstall` 守卫，0.4.1 起改为 `pnpm run check` 第一步 `pnpm run verify:pnpm`）；ESLint 正确性规则加严（`--max-warnings=0`）；tsconfig 启用 5 个 strict 子项；补 ingest / routes 覆盖率与性能基准；新增 CONTRIBUTING / SECURITY / TROUBLESHOOTING / GLOSSARY / PERFORMANCE 文档与文档一致性测试。

## 许可

MIT。B 站走非官方 web API，YouTube 与 generic 走 yt-dlp，均非官方开放平台；接口变动可能导致需要更新依赖。第三方组件与许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
