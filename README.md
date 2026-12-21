# VidGlean（观笺）· 多平台视频学习与知识库

> `dsh-vidglean` 0.1.1 — 把看过的视频，变成留得下的知识。

一个 DSH 原生视频学习插件：B 站、YouTube 及任意 yt-dlp 支持的站点 → 字幕或本机转写 → AI 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 带时间戳追问 / 知识库。

## 安装

### 1. 安装插件

```powershell
# 发布后（npm）
dsh plugin --profile desktop add dsh-vidglean
```

也可以在 DSH 的 **Plugins**（插件管理）页面用 **Add plugin** 添加本地目录（开发时用）。

### 2. 准备 Python 依赖与 FFmpeg

插件运行期需要本机 Python 3.10+、FFmpeg 以及装在独立 venv 里的三个包（装到数据根 `~/.dsh/vidglean/venv`）：

```powershell
# FFmpeg（Windows；macOS 用 brew install ffmpeg，Debian/Ubuntu 用 apt install ffmpeg）
winget install Gyan.FFmpeg

# Python venv（这里以 uv 为例；也可用 python -m venv）
uv venv ~/.dsh/vidglean/venv
uv pip install --python ~/.dsh/vidglean/venv/Scripts/python.exe faster-whisper==1.2.1 yt-dlp==2026.12.12 qrcode==8.3.1
```

macOS / Linux 下 venv 的 Python 在 `~/.dsh/vidglean/venv/bin/python`。可用环境变量 `VIDGLEAN_PYTHON` 指定任意 Python，用 `VIDGLEAN_FFMPEG` 指定 FFmpeg。

Whisper small 模型在 `~/.dsh/vidglean/models/faster-whisper-small`（约 464 MB）；缺模型时 `python/transcribe.py` 会从 hf-mirror.com 下载。

### 为什么需要 Python？

宿主逻辑（工具、HTTP API、AI 调用、数据读写）全在 **Node** 里；只有三件本机能力借了 Python 生态，都是**单次子进程**调用，不常驻、不共享内存、不做服务化：

1. **无字幕时的语音转写** → `python/transcribe.py`（faster-whisper，Python / CTranslate2 生态；Node 侧没有等价的本地 Whisper 运行时）。首次在 `~/.dsh/vidglean/models/faster-whisper-small` 下载约 464 MB 模型。
2. **YouTube / generic 站点解析与下载** → `python/ytdlp_helper.py`（yt-dlp 是该领域事实标准，只有 Python 包；YouTube 的签名/格式变化靠它跟进）。元数据、字幕、媒体、封面都走它。
3. **B 站登录二维码** → `python/qr_svg.py`（qrcode 包；只为了给扫码登录画 SVG，不值得为此引入 npm 依赖）。

三者通过 `child_process.spawn` 调用（`src/host/media/exec.js` 的 `run` / `media/youtube.js`，都带 timeout + abort signal），数据经临时 JSON 文件或 stdout 交换。

**边界**：如果本机装不上 Python/venv，**有站方字幕的视频仍可走「字幕 → AI」链路**；无字幕转写、yt-dlp 源（YouTube / generic）与扫码二维码不可用（B 站 SESSDATA 粘贴登录不依赖 qrcode）。Node 主进程不背这些依赖，所以 `package.json` 没有运行期 `dependencies`。

## 快速开始

1. 侧边栏点「**观笺**」→ 粘贴 B 站 / YouTube / 其他站点链接 → 「一键学习」。
2. 或对 Agent 说：「帮我总结这个视频 <链接>」，Agent 会调用 `video_study(action=learn, url=...)`。
3. 结果在 `~/.dsh/vidglean/library/<id>/`；面板可按平台筛选、搜索、查看、导出 `notes.md` / 知识包。

## 支持的数据源

| 平台                    | 链接格式                                                                          | 元数据       | 字幕                                                           | 下载                                                   | AI 学习产物                         |
| ----------------------- | --------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| **B 站**                | 视频链接 / BV 号 / b23.tv 短链，支持分 P                                          | 公开 web API | 站方 CC / AI 字幕（登录可提高命中）                            | DASH → m4a + m4s → ffmpeg 封装 mp4                     | 全部                                |
| **YouTube**             | watch?v=、youtu.be、shorts、live、11 位 ID                                        | yt-dlp       | 人工字幕 / 自动字幕（json3），无字幕走 ffmpeg + faster-whisper | yt-dlp（mp4 H.264 ≤ 360/480/720/1080p 可选；音频 m4a） | 全部                                |
| **其他站点（generic）** | 任意 http(s) URL，经 yt-dlp 通用提取器（Vimeo/TED/archive.org/…；不保证全部站点） | yt-dlp       | 仅尝试 json3 字幕，多数会落到本机 Whisper                      | yt-dlp 最佳音视频（best fallback）                     | 全部（需登录/DRM/付费的站点不可用） |

## 工具 action（`video_study`）

| 类别   | action                                  | 作用                                                            |
| ------ | --------------------------------------- | --------------------------------------------------------------- |
| 取材   | `ingest`                                | 只下载/转写，不调用模型                                         |
| 一条龙 | `learn`                                 | ingest → summary → notes → cards → quiz（单步失败不丢其他结果） |
| 分步   | `summary` `notes` `cards` `quiz`        | 分别生成并保存                                                  |
| 追问   | `ask`                                   | 检索最相关转写片段 → 带 `[mm:ss]` 引用回答                      |
| 阅读   | `list` `show` `doctor`                  | 资料库列表、单条详情、依赖自检                                  |
| 管理   | `search` `tag` `pack` `export` `delete` | 全库正文搜索、标签、知识包、Markdown、删除                      |

`pack` 可传 `ids`（视频 ID 数组）指定打包范围，默认整个资料库；`includeTranscript` / `includeChat` 控制是否带逐字稿 / 问答记录。

## 数据、隐私与外部请求

```
~/.dsh/vidglean/            # 数据根（VIDGLEAN_HOME 可覆盖）
  settings.json            # schema 3：非敏感设置（代理、画质、转写、provider/model）
  library/<视频ID>/        # meta.json / transcript.json / summary.json / notes.json / cards.json /
                           # quiz.json / chat.json / notes.md / audio.m4a / video.mp4 / cover.webp
  models/                  # faster-whisper 模型（约 464 MB）
  venv/                    # Python 依赖（faster-whisper / yt-dlp / qrcode，约 280 MB）
  exports/                 # 任务结果 JSON 快照 + knowledge-pack-<时间>/
```

- 登录 Cookie（B 站 SESSDATA、YouTube cookies）通过 DSH 凭据库保存（`~/.dsh/.credentials.yaml` 中的 `dsh-vidglean/bilibili`、`dsh-vidglean/youtube-cookies` 两条 grant 记录），不再写入 `settings.json`。
- YouTube cookies 只在调用 yt-dlp 时写入 `~/.dsh/vidglean/.yt-cookies-*.txt` 临时文件（0600），调用结束后立即删除；异常退出的残留会在下次启动 / 清理临时文件时处理。
- 旧版 schema 2 的 `settings.json`（含 cookie / cookiesPath）会在首次启动或首次读取时自动迁移到凭据库并从设置文件移除；如果 DSH 凭据服务不可用，插件会保留旧值并提示，不会静默丢凭据。
- Cookie 值不进入 `/status`、`/account` 响应与知识包导出；`/account` 与知识包不含本机路径（`/status.env` 会返回 ffmpeg/python 可执行文件与数据根的本机路径，供面板显示）。建议 B 站 / Google 都用小号。
- **离开本机的数据**：读取视频信息 / 字幕 / 媒体时请求 B 站 web API 或通过 yt-dlp 请求 YouTube / 目标站点；转写稿与笔记片段会发送给你在 DSH 中选择的模型（总结、知识点、闪卡、自测、追问）；首次转写会从 hf-mirror.com 下载 Whisper 模型。除此之外插件没有自己的云端服务、遥测或统计。
- 关闭插件后，`video_study` 工具、侧边栏面板与 `/api/vidglean` 路由消失；已下载的媒体与笔记仍留在磁盘上。
- 环境变量：`VIDGLEAN_HOME`、`VIDGLEAN_PYTHON`、`VIDGLEAN_FFMPEG`、`VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`、`HF_ENDPOINT`（转写模型下载镜像，默认 hf-mirror.com）、`HTTPS_PROXY`/`ALL_PROXY`（yt-dlp 代理回退）、`DSH_HOME`（数据根默认 `$DSH_HOME/vidglean`）。
- 删除视频会同时删除资料库目录与该 id 的 exports 副本。

## 依赖

- **DSH 宿主**：只使用公开的 `tools` / `llm` / `agentDefaultModel` / `webServer` / `credentials` 与客户端 `slots`，不依赖其他 DSH 插件。
- **无运行期 `dependencies`**：唯一的 npm peer 依赖是官方 `@deepseek-ai/dsh-tools@0.3.0-rc.4`（`defineTool`，MIT，由 DSH 安装提供；不再 vendored 副本）。客户端是原生 React `h()`，源码按功能拆成 `src/client/*.js`，由本地构建脚本拼成 `client.js`（无 bundler、无运行期依赖）。
- **Python venv**（`~/.dsh/vidglean/venv`）：`faster-whisper` 1.2.1、`yt-dlp` 2026.12.12、`qrcode` 8.3.1。 这三项是用户手工安装的示例 pin，代码不做版本校验（只探测能否 import）。
- **系统**：FFmpeg（`winget Gyan.FFmpeg`）、Node ≥ 20.11（DSH 自带）。
- **数据源**：B 站非官方 web API；YouTube 与 generic 通过 yt-dlp；均非官方开放平台。

## 版本与发布

版本号以 `package.json` 为唯一来源，也用 `package.json#version` 显示在插件 UI 与 `/status.version`。发版用 [bumpp](https://github.com/antfu/bumpp)：

```bash
npm run release        # bumpp：选择版本号 → 改 package.json / package-lock.json → 提交 → 打 v<version> tag（不 push）
git push --follow-tags
npm publish --access public
```

`npm run release` 只改 `package.json` 与 `package-lock.json`，然后创建 `v<version>` tag；CHANGELOG 需要同步手写当次条目。发布前务必跑 `npm run check`（格式化检查 + ESLint + 全部测试 + 打包清单校验）。

## 开发与测试

```bash
npm ci                  # 安装 devDependencies（含 @deepseek-ai/dsh-tools，仅 peer + dev）
npm run lint            # ESLint：index.js、src/host、test、scripts 与生成的 client.js（src/client 分片经 client.js 检查）
npm run format:check    # Prettier
npm run build           # src/client/**/*.js → client.js（按 CLIENT_ORDER 拼接 + Prettier，提交产物）
                        # 改 src/client/* 后先 build；npm run check 会先自动 build
npm test                # node --test（无需网络）
npm run test:coverage   # 覆盖率报告
npm run verify:pack     # npm pack --dry-run 清单校验（不发布）
npm run build:check     # 只读：校验 client.js 与 src/client 一致（CI 用；不会替你重写产物）
npm run check           # build:check + format:check + lint + test + verify:pack（以上全部）
```

`test/host/` 覆盖平台识别、工具 action 分发、设置与凭据迁移、HTTP API、知识包与打包清单；`test/client/` 校验客户端源码分片可拼接为 `client.js`、模块加载器约定、slot 注册与视图组件可独立渲染。云端不跑真实下载 / LLM 调用。

## 目录结构

```
index.js             宿主装配入口：export name/inject/VERSION/apply(ctx)，只做注册
client.js            客户端构建产物（提交，勿手改）
src/
  host/              宿主（Node）实现，按域分层（依赖只能向下）
    shared/          abort.js · errors.js · clock.js · constants.js · version.js   零业务依赖
    library/         store.js（磁盘布局唯一所有者）· knowledge.js（搜索 / 知识包）
    media/           exec.js · transcode.js · ingest-bili.js · ingest-ytdlp.js ·
                     bili.js · youtube.js · platforms.js · ids.js
    ai/              llm.js · prompts.js · json.js · timestamps.js ·
                     summarize.js · notes.js · cards.js · quiz.js · ask.js · markdown.js
    settings/        settings.js · validate.js · cookie-files.js
    runtime/         state.js · jobs.js · environment.js · account.js · storage.js
    http/            http.js · router.js · routes/{status,library,storage,account,settings,jobs}.js
    pipeline.js      18 行的 ingest 分发器：platformOf → prepareBili / prepareYtdlp
    ops.js           操作编排：ingest/summary/notes/cards/quiz/ask/learn/export/delete
    tools.js         video_study 工具定义（defineTool schema + action 分发）
    format.js        video_study 文本结果格式化
  client/            客户端（React h()）源码，19 个分片，由 scripts/build-client.mjs 拼接
    bundle-header.js / styles.js / state.js / video-actions.js / settings-actions.js /
    app-shell.js / study-app.js / panel-apply.js           # 入口、状态与动作
    lib/                api.js / format.js / markdown.js    # 纯工具（HTTP、时间/字节格式化、Markdown 渲染）
    views/              views-study.js / views-session.js  # 内容视图（概览/总结/笔记/导图/闪卡/自测；原文/追问/进度/横幅）
    settings/           common.js / bili.js / youtube.js / transcribe.js / storage.js / router.js
python/              本机 Python 辅助脚本（单次子进程调用，不经 npm 安装）
  transcribe.py      faster-whisper 转写（WAV stdlib 解码）
  ytdlp_helper.py    yt-dlp 元数据/字幕/音视频/封面（UTF-8 JSON 输出）
  qr_svg.py          B 站登录二维码 → SVG data URL
scripts/
  build-client.mjs   src/client 分片按 CLIENT_ORDER 拼接 + Prettier → client.js
  verify-pack.mjs    npm pack --dry-run 清单校验
docs/
  ARCHITECTURE.md    架构与代码地图（含依赖方向、为什么需要 Python）
  PROVENANCE.md      来源与出处、依赖边界
test/
  host/              node:test 宿主单测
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
- `src/host/http`：传输层（JSON/2 MiB body、24 条路由表 + 统一错误边界、6 个按资源拆的 handler）。
- `src/host/pipeline.js` + `ops.js` + `tools.js`：入口薄壳与编排（两条入口共用同一套 `op*`）。
- `src/client/`：浏览器面板源码，按领域分 `lib/`（纯工具）· `views/`（内容视图）· `settings/`（设置面板 + 路由）与根级入口/状态/动作；`npm run build` 生成根 `client.js`，运行期只加载 `client.js`。
- `python/`：三条本机 Python 子进程脚本。**如果删掉这个目录，转写、yt-dlp 下载和 B 站扫码都会失效。** 详见「依赖」里的「为什么需要 Python」。
- `scripts/`、`test/`、`docs/`：开发用，不进 npm 包（`files` 白名单只放运行时文件）。
- `THIRD-PARTY-NOTICES.md`：第三方许可声明。分发包里保留的合规文本，不参与运行；`LICENSE` 是本项目自己的 MIT 许可。

依赖方向（单向，无环；`test/host/release.test.mjs` 有断言守住）：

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

- 单包双端：Host（Node）注册工具 `video_study` + HTTP `/api/vidglean/*`；Client 是同一包内的 React 面板，源码在 `src/client/`，构建成 `client.js`。
- 两条入口共享 `src/host/ops.js` 的 `op*`：UI 通过 `POST /jobs`（`src/host/runtime/jobs.js` 内存任务队列 + 轮询 `/job`）；Agent 直接调 `src/host/tools.js` 的 `video_study`。
- 平台三路分发：`bilibili`（专用 web API）→ `youtube` / `generic`（yt-dlp 通用适配器）。
- 数据根唯一：`~/.dsh/vidglean`；条目一个目录一套 JSON；知识包导出到 `exports/knowledge-pack-<时间>/`。
- 详细分层、数据流、已知缺口见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 边界（诚实说明）

- 未做：播放列表、直播、弹幕/评论、分镜抽帧、srt 导出、多账号、knowledge.json 唯一真源迁移、全文索引、真正的 PlatformAdapter 注册表。
- generic 是尽力而为：需登录/DRM/付费站点不可用；字幕仅 json3，多数落本机 ASR；与 YouTube 共享 proxy/cookies 设置。
- AI 生成内容可能有误，全部带时间戳可回查。
- 已知缺陷与后续改进见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)「已知缺口」。
- 0.1.0 评审后的 UI 合规设计与架构演进路线稿已移出插件仓库（未实施；归档于插件仓库之外），当前实现以本文与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 为准。

## 许可

MIT。B 站走非官方 web API，YouTube 与 generic 走 yt-dlp，均非官方开放平台；接口变动可能导致需要更新依赖。第三方组件与许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
