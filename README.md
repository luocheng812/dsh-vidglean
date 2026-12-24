# VidGlean（观笺）

> `dsh-vidglean` 0.6.0 — 把看过的视频，变成留得下的知识。

一个 DeepSeek Harness 原生插件：B 站、YouTube 及其他 yt-dlp 支持的站点 → 站方字幕或本机转写 → AI 总结、知识点、闪卡、自测题、带时间戳追问，全部沉淀进可检索的本机资料库。

![观笺面板预览](preview.svg)

| 你想做的事   | 在观笺里怎么做                                                                        |
| ------------ | ------------------------------------------------------------------------------------- |
| 学一个视频   | 侧栏「观笺」粘贴链接 →「一键学习」，或让 Agent 调用 `vidglean(action="learn", url=…)` |
| 只准备素材   | `action="ingest"` 只转写、不调用模型                                                  |
| 回头复习     | 知识库首页的 SM-2 今日到期队列、闪卡与自测题                                          |
| 跨视频找答案 | `action="ask-all"`（或 `ask` 不带 id），带 `[#n mm:ss]` 来源引用                      |
| 带走 / 分享  | `action="export"` 导出 Markdown / SRT，`action="pack"` 导出知识包                     |

详细操作见 [docs/DETAIL.md](docs/DETAIL.md)，中文速查见 [README.zh.md](README.zh.md)。

## 安装

### 前置条件

- **DeepSeek Harness 0.3.0-rc.4**、Node ≥ 22.18（DSH 自带）。
- **FFmpeg 是唯一系统依赖，不再需要 Python**：Windows 用 `winget install Gyan.FFmpeg`，macOS 用 `brew install ffmpeg`，Debian/Ubuntu 用 `apt install ffmpeg`。
- 首次使用时插件会自动下载两个运行时资源到 `~/.dsh/vidglean/`（不随 npm 包分发）：独立 yt-dlp 二进制（约 23 MB，按 SHA-256 校验）与 sherpa-onnx Whisper int8 模型 + Silero VAD（约 360 MiB，无字幕时才需要）。`/status` 的环境自检会显示是否已就绪。

### 安装插件

```powershell
# npm 发布后可用（当前 registry 尚无此包，见「边界」）
dsh plugin --profile desktop add dsh-vidglean
```

**当前可用方式**：在 DSH 的 **Plugins → Add plugin** 里添加本地目录（`dsh-vidglean` 仓库根目录）。`dsh plugin … add` / `npm publish` 属于发版完成后的安装路径，流程见 [docs/PUBLISHING.md](docs/PUBLISHING.md)。

可选配置：模型尺寸 `tiny` / `base` / `small`（默认）/ `medium` / `large-v3`（设置 → 转写与模型）；`HF_ENDPOINT` 指定模型镜像，`VIDGLEAN_FFMPEG` 指定 FFmpeg，`VIDGLEAN_YTDLP_BIN` 复用已有 yt-dlp 二进制。已实测 Windows x64（Node 22/24/26）与 Linux x64（Node 22）；macOS 未实测。

## 五分钟上手

1. 侧边栏点「**观笺**」→ 粘贴 B 站 / YouTube / 其他站点链接 →「一键学习」。
2. 或对 Agent 说「帮我总结这个视频 <链接>」，Agent 会调用 `vidglean(action="learn", url=…)`。
3. 产物在 `~/.dsh/vidglean/library/<id>/`：`meta.json` / `transcript.json` / `summary.json` / `notes.json` / `cards.json` / `quiz.json` / `chat.json` / `notes.md` 与媒体文件。
4. 没选视频时是**知识库首页**（统计瓦片 / 今日复习 / 概念索引 / 最近更新）；选中视频后可在 tabs 下方**站内播放**，点正文或笔记里的时间戳直接跳进度。
5. YouTube 多数公开视频**无需登录**；遇到「确认不是机器人」/ 私有 / 会员视频时，才到 设置 → YouTube 点「**用 Chrome 登录 YouTube**」（独立临时 Chrome 窗口，不读取你平时的浏览器 profile），或导入 cookies.txt。

## 支持的数据源

| 平台                    | 链接格式                                                               | 字幕来源                                                               | 媒体下载                                               |
| ----------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------ |
| **B 站**                | 视频链接 / BV 号 / b23.tv 短链，支持分 P                               | 站方 CC / AI 字幕（登录可提高命中）                                    | DASH → m4a + m4s → FFmpeg 封装 mp4；durl 多段拼接回退  |
| **YouTube**             | `watch?v=`、youtu.be、shorts、live、11 位 ID                           | 人工 / 自动字幕（json3 / vtt / srt，优先 json3），无字幕走本机 Whisper | yt-dlp（H.264 mp4 ≤ 360/480/720/1080p 可选；音频 m4a） |
| **其他站点（generic）** | 任意 http(s) URL，经 yt-dlp 通用提取器（Vimeo / TED / archive.org 等） | 尝试 json3 / vtt / srt，多数落本机 Whisper                             | yt-dlp 最佳音视频；需登录 / DRM / 付费的站点不可用     |

## `vidglean` 工具

| 类别   | action                                                | 作用                                                            |
| ------ | ----------------------------------------------------- | --------------------------------------------------------------- |
| 取材   | `ingest`                                              | 只下载/转写，不调用模型                                         |
| 一条龙 | `learn`                                               | ingest → summary → notes → cards → quiz（单步失败不丢其他结果） |
| 分步   | `summary` `notes` `cards` `quiz`                      | 分别生成并保存                                                  |
| 追问   | `ask`                                                 | 检索最相关转写片段 → 带 `[mm:ss]` 引用回答                      |
| 跨视频 | `ask-all`（或 `ask` 不带 id/url）                     | 整库 / 筛选后多视频检索并回答，带 `[#n mm:ss]` 来源引用         |
| 阅读   | `list` `show` `doctor`                                | 资料库列表、单条详情、依赖自检                                  |
| 管理   | `search` `tag` `export` `pack` `import-pack` `delete` | 全库正文搜索、标签、Markdown / SRT、知识包、删除                |

- **跨视频问答**：`ask-all`（或 `ask` 不带 `id` / `url`）用 `topK` 控制最多参考几个视频（默认 4，1–8）、`perVideo` 控制每个视频取几段（默认 4，1–8），还可加 `platform` / `tag` / `collection` 缩小候选；走可取消的 job，结果渲染为答案 + 引用 chips + 依据片段，无匹配直接返回 `NO_CROSS_MATCH_ANSWER`。HTTP 侧为 `POST /jobs {action:"ask-all"}` 或兼容的 `POST /ask-all`。
- **知识库视图**：在「观笺」同一个侧栏面板内（`tab === "kb"`），提供混合 / 语义 / 关键词检索（默认本机 Ollama `qwen3-embedding:0.6b` + BM25，Ollama 不可达自动回退关键词）、向量索引重建（共享 job，全局独占写）、全库问答与任务历史。语义索引是可重建的派生缓存，删掉不丢学习内容。
- **复习**：SM-2 间隔重复，三档评分（忘了 / 模糊 / 记住了 → q=1/3/5）写回 `ease` / `intervalDays` / `reps` / `dueAt` / `lapses`；每次被接受的复习追加一行到 `reviews.jsonl`，首页显示「复习记录（近 14 天）」细条与今日 / 近 7 天计数。
- **知识包**：`pack` 可传 `ids` 指定范围、`includeTranscript` / `includeChat` 控制附带内容；`import-pack` 支持 `skip`（默认）/ `replace` / `merge` 三种模式，merge 按内容去重、冲突保留本地并在结果里给出 `local` / `incoming` 值预览。

## 数据与隐私

```
~/.dsh/vidglean/            # 数据根，VIDGLEAN_HOME 可覆盖
  settings.json            # 非敏感设置（代理、画质、转写、provider/model）
  library/<视频ID>/        # 每个视频一套产物（见「五分钟上手」）
  models/ bin/ exports/ cache/embeddings/  # 模型、yt-dlp、任务快照、知识包、向量缓存
  reviews.jsonl            # 追加写的复习历史（按天统计用）
```

- **凭据**：B 站 SESSDATA 与 YouTube cookies 存在 DSH 凭据库（`dsh-vidglean/bilibili`、`dsh-vidglean/youtube-cookies`、`dsh-vidglean/site-cookies`），不写入 `settings.json`；cookie 值不进入 `/status`、`/account` 与知识包导出。「用 Chrome 登录 YouTube」只读插件自己启动的临时窗口，不碰你平时的浏览器 profile。建议用小号。
- **离开本机的数据**：读取视频信息 / 字幕 / 媒体时请求 B 站 web API 或经 yt-dlp 请求目标站点；转写稿与笔记片段会发送给你在 DSH 中选择的模型（总结、知识点、闪卡、自测、追问）；首次转写默认从 `https://huggingface.co` 下载 Whisper 模型（可用 `HF_ENDPOINT` 改镜像）。语义检索默认发给**本机** Ollama，不出网。除此之外没有云端服务、遥测或统计。
- **临时文件**：YouTube cookies 仅在调用 yt-dlp 时写成 `0600` 临时文件并立即删除；删除视频会同时清掉该 id 的资料库目录与 exports 副本。关闭插件后工具、面板与 `/api/vidglean` 路由消失，已下载的媒体与笔记仍留在磁盘上。
- 完整威胁模型与路径校验见 [docs/SECURITY.md](docs/SECURITY.md)。

### 环境变量

| 变量                                                                                                               | 用途                                          |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `VIDGLEAN_HOME`                                                                                                    | 覆盖整个数据根（改了要重启 DSH）              |
| `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_BIN`                                                                           | 指定已有二进制                                |
| `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`                                                                           | yt-dlp 跳过证书校验                           |
| `HF_ENDPOINT`                                                                                                      | 模型下载镜像（默认 `https://huggingface.co`） |
| `HTTPS_PROXY` / `ALL_PROXY`、`DSH_HOME`                                                                            | 代理回退、DSH home                            |
| `VIDGLEAN_META_LOCK_WAIT_MS`（10000）/ `VIDGLEAN_META_LOCK_RETRY_MS`（25）/ `VIDGLEAN_META_LOCK_STALE_MS`（30000） | 跨进程 meta 写锁                              |
| `VIDGLEAN_SEARCH_LOCK_WAIT_MS`（2000）/ `VIDGLEAN_SEARCH_LOCK_RETRY_MS` / `VIDGLEAN_SEARCH_LOCK_STALE_MS`（30000） | 搜索索引跨进程锁                              |

## 运行与开发

- **形态**：单包双端。Host（Node）在 `index.js` 的 `apply(ctx)` 里注册 `vidglean` 工具与 `POST /api/vidglean/*`（36 条路由，分在 9 个按资源拆的 routes handler 文件）；Client 是同一包内的 React 面板，由 28 个分片拼成根 `client.js`，经 `window.__ModuleLoader__` 注册到 `sidebar.panellist` / `main` slot。两条入口共享 `src/host/ops.js` 的 `op*`。
- **源码是 TypeScript**：`index.ts` + `src/host/**/*.ts` + `src/client/**/*.ts` + `scripts` / `test` 全是 `.ts`；`pnpm run build` 用 `tsc -p tsconfig.build.json` 编译出同目录 `.js`、用 `scripts/build-client.ts`（`stripTypeScriptTypes` + 拼接 + Prettier）生成 `client.js`。**`.js` 是提交进仓库的构建产物**，因为 DSH 加载器与 npm 包运行 JS、Node 不允许在 `node_modules` 内做类型剥离；`build:check` 逐字节校验产物与源码一致，切勿手改 `.js`。三份 tsconfig 均 `strict: true`，`pnpm run typecheck` 覆盖 host / scripts / tests / 构建后的 `client.js`。
- **依赖**：运行期只有 `uqr`、`sherpa-onnx-node`、`https-proxy-agent`、`p-limit` 四个 npm 包，peer 依赖是官方 `@deepseek-ai/dsh-tools@0.3.0-rc.4`；FFmpeg 与 yt-dlp / 模型都是外部二进制。数据源分别是 B 站非官方 web API 与 yt-dlp，均非官方开放平台。

| 命令                                      | 作用                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`          | 唯一受支持的安装方式（`packageManager: pnpm@12.30.1`）                                             |
| `pnpm run build`                          | 从 `.ts` 重建 `.js` 与 `client.js`（改 `.ts` 后必须跑）                                            |
| `pnpm run check`                          | 全门禁：verify:pnpm → build:check → format:check → typecheck → lint → test → verify:pack           |
| `pnpm test` / `pnpm run test:coverage`    | `node --test`（745 用例）/ 覆盖率报告                                                              |
| `pnpm run coverage:gate` / `pnpm run e2e` | 覆盖率阈值（85 / 70 / 80）/ headless Chrome 真实浏览器 smoke                                       |
| `pnpm run verify:pack`                    | 用临时目录真实 `pnpm pack` 校验 tarball 清单（不发布）                                             |
| `pnpm run docs:counts`                    | 重算文档中引用的模块 / 行数 / 用例数（改 src 后同步 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)） |

版本号以 `package.json` 为唯一来源。**发版节奏**：日常改动记在 [CHANGELOG.md](CHANGELOG.md) 顶部 `[Unreleased]` 段，只有用户确认的里程碑才 bump；流程见 [docs/PUBLISHING.md](docs/PUBLISHING.md)。贡献规范见 [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)。

## 边界（诚实说明）

- **未做**：播放列表、直播、弹幕/评论、分镜抽帧、多账号、`knowledge.json` 唯一真源迁移（刻意保留多文件真源）、完整 WCAG 审计；真实浏览器 E2E 目前只是最小 smoke，不是全流程 E2E。
- **generic 是尽力而为**：需登录 / DRM / 付费站点不可用；字幕支持 json3 / vtt / srt（优先 json3），多数落本机 ASR；有独立 `genericProxy` / `genericMaxHeight`（代理留空回退 YouTube 代理或自动探测，画质默认 720 且不跟随 YouTube 的 `youtubeMaxHeight`），**不共享 cookies**。
- **AI 生成内容可能有误**，全部带时间戳可回查。已知缺口与后续方向见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §12 与 [docs/ROADMAP.md](docs/ROADMAP.md)。
- 本轮 `[Unreleased]` 已落地主题树合辑、SM-2 + 每日复习历史、SRT 导出、知识包 merge、逐站点设置与凭据、倒排索引 `schema@2`、`docs/DETAIL.md` + `preview.svg`、真实浏览器 E2E smoke 与全量 TS / strict 迁移；**版本仍 0.6.0，本批未发布**（npm registry 上 `dsh-vidglean` 尚不存在，最新 GitHub Release 是 `v0.6.0`）。

## 文档地图

| 文档                                               | 看什么                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| [README.zh.md](README.zh.md)                       | 中文速查：安装、常用 action、复习与文档导航                                  |
| [docs/DETAIL.md](docs/DETAIL.md)                   | 深度使用指南：生命周期、面板、SM-2、主题树、per-site、知识包 merge、故障排查 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)       | 分层、模块职责、数据流、安全边界、已知缺口                                   |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)       | 开发环境、pnpm 强制、ESLint/TS 规范、测试分层、提交规范                      |
| [docs/SECURITY.md](docs/SECURITY.md)               | 威胁模型、凭据处理、路径与外部输入安全、漏洞报告                             |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | 常见问题：FFmpeg / yt-dlp / Whisper / 代理 / cookies / LLM / 任务            |
| [docs/GLOSSARY.md](docs/GLOSSARY.md)               | 术语表：action、job、meta、review、知识包、DASH、WBI…                        |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md)         | 性能基准（`pnpm run bench`）、优化前后数字、已知上限                         |
| [docs/ROADMAP.md](docs/ROADMAP.md)                 | 未实现能力推进计划与验收记录                                                 |
| [docs/PUBLISHING.md](docs/PUBLISHING.md)           | 发版清单（bump → tag → CI → Release → npm）                                  |
| [docs/PROVENANCE.md](docs/PROVENANCE.md)           | 来源、第三方依赖与许可                                                       |
| [CHANGELOG.md](CHANGELOG.md)                       | 各版本变更                                                                   |

## 许可

MIT。B 站走非官方 web API，YouTube 与 generic 走 yt-dlp，均非官方开放平台，接口变动可能导致需要更新依赖。第三方组件与许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
