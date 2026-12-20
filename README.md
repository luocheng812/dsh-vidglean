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

Whisper small 模型在 `~/.dsh/vidglean/models/faster-whisper-small`（约 464 MB）；缺模型时 `py/transcribe.py` 会从 hf-mirror.com 下载。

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
- Cookie、路径不进入 `/status`、`/account` 响应与知识包导出；建议 B 站 / Google 都用小号。
- **离开本机的数据**：读取视频信息 / 字幕 / 媒体时请求 B 站 web API 或通过 yt-dlp 请求 YouTube / 目标站点；转写稿与笔记片段会发送给你在 DSH 中选择的模型（总结、知识点、闪卡、自测、追问）；首次转写会从 hf-mirror.com 下载 Whisper 模型。除此之外插件没有自己的云端服务、遥测或统计。
- 关闭插件后，`video_study` 工具、侧边栏面板与 `/api/vidglean` 路由消失；已下载的媒体与笔记仍留在磁盘上。
- 环境变量：`VIDGLEAN_HOME`、`VIDGLEAN_PYTHON`、`VIDGLEAN_FFMPEG`、`VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`。
- 删除视频会同时删除资料库目录与该 id 的 exports 副本。

## 依赖

- **DSH 宿主**：只使用公开的 `tools` / `llm` / `agentDefaultModel` / `webServer` / `credentials` 与客户端 `slots`，不依赖其他 DSH 插件。
- **零运行期 npm 依赖**：客户端是原生 React `h()`，无打包步骤；`lib/define-tool.js` vendored 自 `@deepseek-ai/dsh-tools@0.3.0-rc.4`（MIT，见 THIRD-PARTY-NOTICES.md）。
- **Python venv**（`~/.dsh/vidglean/venv`）：`faster-whisper` 1.2.1、`yt-dlp` 2026.12.12、`qrcode` 8.3.1。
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
npm ci                  # 安装 devDependencies（运行期无依赖）
npm run lint            # ESLint（lib/define-tool.js 为 vendored，已忽略）
npm run format:check    # Prettier
npm test                # node --test（无需网络）
npm run test:coverage   # 覆盖率报告
npm run verify:pack     # npm pack --dry-run 清单校验（不发布）
npm run check           # 以上全部
```

`test/` 覆盖平台识别、工具 action 分发、设置与凭据迁移、HTTP API、知识包与打包清单。云端不跑真实下载 / LLM 调用。

## 目录结构

```
lib/index.js        宿主入口：apply(ctx)、工具注册、HTTP API、任务队列、ops
lib/settings.js     设置 schema 3、凭据记录、schema 2 迁移、临时 cookies 文件
lib/pipeline.js     统一素材流水线：platformOf/prepare → 字幕 → ASR → 媒体；ffmpeg/ASR 封装
lib/bili.js         B 站 web API：BV/av 解析、WBI、字幕、DASH、扫码登录、nav 登录态
lib/youtube.js      yt-dlp 封装：YouTube URL 解析、代理探测、json3 字幕、元数据/下载/封面
lib/platforms.js    平台标签映射（B站 / YouTube / 其他站点）
lib/analyze.js      模型调用与 prompt：总结/笔记/闪卡/测验/追问/Markdown
lib/knowledge.js    标签规范化、全库正文搜索、只读知识包导出
lib/store.js        本地资料库：DATA_ROOT、原子写、视频读写
lib/define-tool.js  工具定义助手（vendored）
py/transcribe.py    faster-whisper 转写（WAV stdlib 解码）
py/ytdlp_helper.py  yt-dlp 元数据/字幕/音视频/封面（UTF-8 JSON 输出）
py/qr_svg.py        B 站登录二维码 → SVG data URL
client/client.js    单文件 React 面板 UI：资料库、8 个内容 tab、4-tab 设置
docs/ARCHITECTURE.md 架构与代码地图
docs/PROVENANCE.md  来源与出处、依赖边界
test/               node:test 单测（npm test）
```

## 架构速览

- 单包双端：Host（Node）注册工具 `video_study` + HTTP `/api/vidglean/*`；Client 是同一包内无构建的 React 面板。
- 两条入口共享 `lib/index.js` 的 `op*`：UI 通过 `POST /jobs`（内存任务队列 + 轮询 `/job`）；Agent 直接调工具。
- 平台三路分发：`bilibili`（专用 web API）→ `youtube` / `generic`（yt-dlp 通用适配器）。
- 数据根唯一：`~/.dsh/vidglean`；条目一个目录一套 JSON；知识包导出到 `exports/knowledge-pack-<时间>/`。
- 详细分层、数据流、已知缺口见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 边界（诚实说明）

- 未做：播放列表、直播、弹幕/评论、分镜抽帧、srt 导出、多账号、knowledge.json 唯一真源迁移、全文索引、真正的 PlatformAdapter 注册表。
- generic 是尽力而为：需登录/DRM/付费站点不可用；字幕仅 json3，多数落本机 ASR；与 YouTube 共享 proxy/cookies 设置。
- AI 生成内容可能有误，全部带时间戳可回查。
- 已知缺陷与后续改进见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)「已知缺口」。
- 0.1.0 评审后的 UI 合规设计与架构演进路线： [docs/design/01-ui-compliance-design.md](docs/design/01-ui-compliance-design.md)、[docs/design/02-architecture-roadmap.md](docs/design/02-architecture-roadmap.md)。

## 许可

MIT。B 站走非官方 web API，YouTube 与 generic 走 yt-dlp，均非官方开放平台；接口变动可能导致需要更新依赖。第三方组件与许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
