# VidGlean（观笺）· 多平台视频学习与知识库 · v0.5.0

> `dsh-vidglean` — 把看过的视频，变成留得下的知识。曾用名 `dsh-bili-study`（0.1–0.4）。
>
> 一个 DSH 0.3 原生视频学习插件：B 站、YouTube 及任意 yt-dlp 支持的站点 → 字幕或本机转写 → AI 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 带时间戳追问 / 知识库。
>
> 仓库：`D:\Projects\dsh-plugins\dsh-vidglean`（`D:\Projects\dsh-plugins\` 是多个自建插件的容器目录，每个插件一个独立 git 仓库）；DSH desktop profile 以 `link:` 指向这里，改代码即热重载。

把一个视频变成可学习、可复习的资产：下载视频/音频 → 站方字幕或本机 faster-whisper 转写 → AI 总结 → 知识点笔记 / 思维导图 / 闪卡 / 自测题 → 带时间戳追问。

## 支持的数据源

| 平台 | 链接格式 | 元数据 | 字幕 | 下载 | AI 学习产物 |
|---|---|---|---|---|---|
| **B 站** | 视频链接 / BV 号 / b23.tv 短链，支持分 P | 公开 web API | 站方 CC / AI 字幕（登录可提高命中） | DASH → m4a + m4s → ffmpeg 封装 mp4 | 全部 |
| **YouTube** | watch?v=、youtu.be、shorts、live、11 位 ID | yt-dlp | 人工字幕 / 自动字幕（json3），无字幕走 ffmpeg + faster-whisper | yt-dlp（mp4 H.264 ≤ 360/480/720/1080p 可选；音频 m4a） | 全部 |
| **其他站点（generic）** | 任意 http(s) URL，经 yt-dlp 通用提取器（Vimeo/TED/archive.org/…；不保证全部站点） | yt-dlp | 仅尝试 json3 字幕，多数会落到本机 Whisper | yt-dlp 最佳音视频（best fallback） | 全部（需登录/DRM/付费的站点不可用） |

## 快速开始

1. 侧边栏点「**观笺**」→ 粘贴 B 站 / YouTube / 其他站点链接 → 「一键学习」。
2. 或对 Agent 说：「帮我总结这个视频 <链接>」，Agent 会调用 `video_study(action=learn, url=...)`（旧名 `bilibili_study` 兼容保留）。
3. 结果在 `~/.dsh/bili-study/library/<id>/`（旧数据目录原地保留；新安装默认 `~/.dsh/vidglean/library/<id>/`），面板可按平台筛选、搜索、查看、导出 `notes.md`。

## 0.5.0 变更（2026-12-20）

**改名：`dsh-bili-study` → `dsh-vidglean`（观笺 / VidGlean）**。旧名已被 npm 上的另一插件占用，且「bili」不再符合多平台定位；包名、面板标题、模块 id、`/api/vidglean` 全部换新。兼容保留：工具名 `video_study` + 旧别名 `bilibili_study`；旧 API 前缀 `/api/bili-study`（0.5.x）；旧数据目录 `~/.dsh/bili-study` 原地自动识别，不搬数据；环境变量 `BILI_STUDY_HOME` / `BILI_STUDY_*` 仍认（新名 `VIDGLEAN_HOME` / `VIDGLEAN_*` 优先）。

**平台扩展（generic 适配器）**：`platformOf()` 现在返回 `bilibili | youtube | generic | null`；任意非 B 站/YouTube 的 http(s) URL 交给 yt-dlp 通用适配器：本地 id `web-<host>-<hash>`、`platform: "generic"`、资料库自动出现「其他站点」筛选、封面本地缓存、yt-dlp 元数据带 extractor。工具 schema 与文档同步。**限制**：Vimeo 等已要求登录，TED 可能 403，字幕只认 json3（多数站点落本机 ASR）；实测 archive.org 元数据/下载成功，但 10 分钟 AVI 的 ASR 返回 0 段现在会抛 `ASR_EMPTY`（不再假装转写成功）。详见 `docs/release/05-platforms.md`。

**存储标准**：定稿 `docs/release/06-storage-standard.md` —— 单条 `knowledge.json`（schemaVersion 1）为 AI 知识唯一真源 + `user-notes.md` + 全库 `user-state.json` 为另外两个真源；**0.5.0 尚未实现 knowledge.json 迁移**，代码现状真源仍是旧 8 个文件。0.5.1+ 按 M0→M3 迁移。

**发布工程**：新增 git 仓库（main）、`LICENSE`（MIT）、`CHANGELOG.md`、`.gitignore`、`THIRD-PARTY-NOTICES.md`、`test/`（`npm test` 8 用例）、包元数据（author/repository/homepage/bugs/license/scripts）；`npm pack` 只带运行时与公开文档（`docs/DETAIL.md`、`docs/PROVENANCE.md`、`docs/release/`）。发布清单见 `docs/release/07-release-checklist.md`。

**修复**：`resolveIdFromUrl` 用 `platformOf` 同一判定（B 站页面 URL 在 show/tag/ask/export 不再被当 generic）；YouTube `?v=` 仅对 YouTube host 生效；/cover 对 generic 也走本地 `cover.webp`；ASR 空结果抛 `ASR_EMPTY`；yt-dlp `extractor` 字段补上；死代码清理。

### 0.5.0 相关文档

- [docs/release/05-platforms.md](docs/release/05-platforms.md) — 平台扩展架构与 generic 边界
- [docs/release/06-storage-standard.md](docs/release/06-storage-standard.md) — 存储标准（knowledge.json 真源决定）
- [docs/release/07-release-checklist.md](docs/release/07-release-checklist.md) — 发布清单与现状审计
- [docs/release/08-naming.md](docs/release/08-naming.md) — 命名与品牌：VidGlean / 观笺

## 0.4.0 新增工具动作（`video_study` / 旧名 `bilibili_study`）

| action | 作用 |
|---|---|
| `search` | `query` 全文搜资料库（标题/作者/标签/summary/notes/concepts/转写），可加 `tag`、`platform`；零 LLM |
| `tag` | `id` + `tags`（逗号分隔）设置该视频标签 |
| `pack` | 导出只读知识包（share profile）；`includeTranscript`/`includeChat` 默认 false |

原 action 不变：`learn | ingest | summary | notes | cards | quiz | ask | export | list | show | doctor | delete`。

## 0.4.0 知识库起步（2026-12-20）

在 0.3.0 产品级面板之上，按四位研究员的调研（`docs/knowledge/00-overview.md` 与 01–04）加入知识库的最小可用能力：

- **文档标签**：视频概览里编辑「标签」（逗号分隔，回车保存）；资料库条目显示 #标签；点标签 chip 即按标签过滤（再点取消）。`video_study action=tag` / `POST /video-tags` 可编程调用。
- **收藏**：概览「☆ 收藏 / ★ 已收藏」；资料库显示 ★。存 `meta.favorite`。
- **全库正文搜索**：资料库「搜正文」按钮（或回车）→ 搜标题/作者/标签/summary/notes（章节、要点、概念、收获）/转写正文；命中显示 snippet，点击打开视频。也支持 `video_study action=search query=... [tag=...] [platform=...]` 与 `GET /api/bili-study/search?q=`，零 LLM 调用。
- **只读知识包导出**：顶栏「导出知识包」/ `video_study action=pack` → 在 `exports/knowledge-pack-<时间>/` 生成 manifest.json + README.md + videos/<id>/（meta 投影、summary.md、notes.json、cards.json、quiz.json、notes.md）。默认**不含**逐字稿、聊天、媒体、Cookie、本机绝对路径（`includeTranscript=true` 才带逐字稿，`includeChat=true` 才带聊天）。
- **知识库设计文档**（`docs/knowledge/`）：01 知识管理模型（标签/主题合辑/user-state/复习/生命周期）、02 收集物 Schema（knowledge.json 唯一真源五层模型 + JSON Schema 草案 + 校验/迁移规则）、03 远端存储（local-first、WebDAV/S3/同步路线）、04 人机共享（只读知识包、Agent 检索、DSH skill、外部工具）。

> 0.4.0 是「知识库起步」：已落地 tags/favorite/full-text search/知识包；knowledge.json 唯一真源迁移、主题合辑、复习状态、WebDAV/同步、MCP、Anki TSV 等属于 0.4.x/0.5 路线，见 `docs/knowledge/00-overview.md` 与各专项文档（诚实标注未做）。

## 0.3.0 产品化改版（2026-12-20）

### 信息架构

- **顶栏**：标题 + 版本 chip（读 package.json，单一来源）+ 两枚账号状态 pill（「B 站：未登录 / 已登录 UID」、「YouTube：未配置 cookies / 已配置」），点击直达对应设置 tab。
- **资料库**：「全部 / B 站 / YouTube」带计数筛选 + 搜索标题/作者 + 平台徽标；无结果有提示。
- **设置是独立页面**（不再是视频 tabs 中的一项），含「← 返回资料库」与恰好 4 个 tab，每个 tab 带状态副标题，左右方向键可切换：
  1. **B 站**：登录状态卡、扫码登录（二维码 + 3 分钟倒计时 + 已扫码/过期/成功状态）、退出登录确认、SESSDATA 手动登录（校验后保存，不回显）。
  2. **YouTube**：cookies 状态卡（未配置 / 已配置 / 文件丢失）、选择 cookies.txt 文件导入或粘贴全文、清除 cookies、为什么没有扫码登录的说明、代理地址与自动探测结果、测试 YouTube 连通性、画质 360/480/720/1080。
  3. **转写与模型**：Whisper base/small/medium、语言 中文/English/自动、保留 mp4+m4a / 只保留音频、当前 DSH 模型（只读）。明确标注为跨平台共享。
  4. **存储与依赖**：真实数据目录与配置文件路径、资料库/模型/venv/exports 占用统计、打开数据目录 / 打开资料库 / 复制路径、清理临时文件（仅白名单 temp）、6 项依赖自检（FFmpeg / Python / faster-whisper / yt-dlp / qrcode / 代理）+ 当前模型、目录结构说明。
- 主要设置按 tab 分开保存（B 站 / YouTube / 转写），不再「一个保存按钮全局保存」。

### 数据与配置（都在本机）

```
~/.dsh/bili-study/          （旧数据目录，保留；新安装为 ~/.dsh/vidglean/）
  settings.json           设置 v2（schema:2；B站 cookie + uid/nickname、YouTube 代理/cookies 路径/画质、转写设置）
  youtube-cookies.txt     导入的 YouTube cookies 副本（仅本机，chmod 600）
  library/<视频ID>/        meta.json / transcript.json / summary.json / notes.json / cards.json /
                           quiz.json / chat.json / notes.md / audio.m4a / video.mp4 / cover.webp
  models/                 faster-whisper 模型（约 480 MB）
  venv/                   Python 依赖（faster-whisper / yt-dlp / qrcode，约 284 MB）
  exports/                任务结果 JSON 快照
```

- 可用环境变量 `BILI_STUDY_HOME` 覆盖数据根目录。
- settings v2 形如 `{ schema:2, bili:{cookie,uid,nickname,...}, youtube:{proxy,cookiesPath,maxHeight}, transcribe:{asrModel,language,keepMedia}, provider, model }`。旧的 0.1/0.2 扁平 settings.json 读时自动迁移；首次保存时备份为 `settings.json.bak-v1` 再写 v2。
- Cookie / YouTube cookies 只保存在本机，不进入 /status 响应、日志或导出；建议用 B 站 / Google 小号。
- 删除视频会同时删除资料库目录与该 id 的 exports 副本。

### 依赖一览（用了什么）

- **DSH 宿主**：当前 profile 用 `dsh plugin --profile desktop add <目录>` 以 `link:` 方式装入；只使用 DSH 公开的 `tools` / `llm` / `agentDefaultModel` / `webServer` 与客户端 `slots`。**不依赖、不 import 任何其他 DSH 插件。**
- **不依赖任何 npm 第三方包**：客户端是原生 React `h()`，无打包步骤；`lib/define-tool.js` 是 vendored 自 DSH 自己的 `@deepseek-ai/dsh-tools`（因为 link 包无法从 app.asar import；MIT，文件头有来源注释）。
- **Python venv**（`~/.dsh/bili-study/venv`）：`faster-whisper` 1.2.1（本机 ASR）、`yt-dlp` 2026.12.12（YouTube）、`qrcode` 8.3.1（B 站扫码二维码渲染）。
- **系统**：FFmpeg 9.1（`winget Gyan.FFmpeg`）、Node ≥ 20（DSH 自带）。
- **数据源**：B 站非官方 web API（view / playurl / WBI / 字幕 / passport 扫码 / nav）；YouTube 通过 yt-dlp；均非官方开放平台。

**它不是 fork 任何现成插件**：先调研 8 个社区候选插件（`_bili_research/`）→ 无一家同时满足需求 → 从零自写（UI/prompt/流水线/资料库原创），参考了 dsh-video-insight 的 WBI 与工具助手、dsh-bili-eyes 的扫码协议。详见 [docs/PROVENANCE.md](docs/PROVENANCE.md)。

### 0.3.0 修复的旧问题

- 版本号一致：`package.json` 0.3.0 为唯一来源，`/status.version` / 面板版本 chip 同步（原来 `lib/index.js` 硬编码 0.1.0）。
- `keepMedia=false`（只保留音频）时 B 站无字幕分支不再强制下载视频轨。
- 「一键学习」部分失败（总结/笔记/闪卡/自测某项失败）现在会显示「部分内容没有生成成功」横幅 + 重试失败项，不再静默。
- `resolveProxy(settings)` 正确读取 `youtubeProxy`（原来读不存在的 `settings.proxy`，导致手填代理对自动探测失效）。
- 扫码二维码加本地倒计时、关闭时清 timer、登录成功持久化 UID/昵称。
- 代理测试、存储统计、依赖自检新增 qrcode。
- 设置保存不再留空清空既有 Cookie；SESSDATA 经 nav 校验后才保存。

## YouTube 特别说明

本机**直连 YouTube 被网络屏蔽**，但检测到系统运行 Clash Verge（127.0.0.1:7890）。插件会**自动探测常见本地代理端口**（7890 / 7897 / 10809 / 1080）；也可以在「设置 → YouTube → 代理地址」手填。

- 个别 YouTube 视频会要求「Sign in to confirm you're not a bot」。此时在「设置 → YouTube」导入 **cookies.txt**（Netscape 格式，浏览器扩展 Get cookies.txt LOCALLY 可导出）或换代理节点再点「测试 YouTube 连通性」。
- 已实测 **dQw4w9WgXcQ**：元数据、英文人工字幕（61 段）、音频/720p 视频下载、AI 总结/笔记/闪卡/自测/追问/导出全部成功。
- 部分视频（如 jNQXAC9IVRw）当前节点触发 bot 验证，已给出可读错误与 cookies 解决路径（未绕过）。

## B 站扫码登录

设置 → B 站 → 「扫码登录 B 站」→ 用 B 站 App 扫码并在手机上确认 → 自动保存登录 Cookie 到 `~/.dsh/bili-study/settings.json`，并记录 UID / 昵称。也可手动粘贴 SESSDATA（经 nav 校验），或点「退出登录」清除。扫码走 B 站网页端 passport 接口（非官方 OAuth），建议用 B 站小号；Cookie 只在本机使用。

## 依赖安装（换机器时）

```powershell
winget install Gyan.FFmpeg
uv venv ~/.dsh/bili-study/venv
uv pip install --python ~/.dsh/bili-study/venv/Scripts/python.exe faster-whisper yt-dlp qrcode
```

Whisper small 模型已下载到 `~/.dsh/bili-study/models/faster-whisper-small`（约 483 MB）；缺模型时 `py/transcribe.py` 会从 hf-mirror 下载。

## 安装（当前 desktop profile 已安装 0.5.0 `dsh-vidglean`；link: 方式，改工作区文件即热更新）

```powershell
dsh plugin --profile desktop add D:\Projects\dsh-plugins\dsh-vidglean   # 或在 DSH 插件管理里安装本地包目录
```

装完后侧边栏出现「观笺」面板 + `video_study`（旧名 `bilibili_study`）工具。若未立即出现，重启 DeepSeek Harness 或在插件管理里 toggle 一次。

### 从 0.4.0 升级 / 回滚 / 卸载

- 升级：用新目录 `dsh-vidglean` 替换 profile 的 `dependencies` 与 `dsh.profile.bundles` 中的旧名后重装（本机已切换）；旧数据目录 `~/.dsh/bili-study` 不动、自动识别；旧 API 前缀在 0.5.x 仍可用。
- 回滚：恢复 `~/.dsh/profiles/desktop/backup-before-vidglean-rename-*/package.json` 并把目录改回旧名即可；数据从未搬动。
- 卸载：`dsh plugin --profile desktop remove dsh-vidglean`；数据目录不会被删除。

## 目录结构

```
lib/index.js        宿主入口：工具注册、HTTP API、任务队列、设置 v2、存储与账号信息
lib/bili.js         B 站 web API：解析、元数据、WBI、字幕、DASH、扫码登录、nav 登录态
lib/youtube.js      YouTube：URL 解析、代理探测、yt-dlp 封装、json3 字幕解析
lib/pipeline.js     统一素材流水线：平台分发 → 转写（字幕/ASR）→ 媒体；keepMedia 语义
lib/analyze.js      模型调用与 prompt：总结/笔记/闪卡/测验/追问/Markdown
lib/knowledge.js    知识库起步：tags 规范化、全库正文搜索、只读知识包导出（share profile）
lib/store.js        本地资料库（带 platform / tags / favorite 字段）
lib/define-tool.js  工具定义助手（vendored）
py/transcribe.py    faster-whisper 转写（WAV stdlib 解码规避 PyAV 19 兼容问题）
py/ytdlp_helper.py  YouTube 元数据 / 字幕 / 音频 / 视频 / 封面（UTF-8 JSON 输出）
py/qr_svg.py        B 站登录二维码 → SVG data URL
client/client.js    侧边栏面板 UI：资料库筛选 + 4-tab 设置 + 视频 8 tabs
docs/design/        01-audit.md（现状审计）02-product-spec.md（产品规范）03-qa-report.md（验收）
docs/knowledge/     00-overview.md（四问总览）+ 01-kb-management / 02-knowledge-schema / 03-remote-storage / 04-sharing
docs/PROVENANCE.md  插件来源与出处、依赖边界
docs/DETAIL.md      详细说明
docs/CAPABILITY-SUMMARY.md  候选插件能力汇总
```

## 实测记录（2026-12-20）

- **B 站** `BV1JHJD6fEU8`（4:57，无站方字幕）：DASH 下载 + ffmpeg 封装 mp4；Whisper small 转写 84 段 / 1256 字约 47 秒；总结/笔记/导图/闪卡/自测/追问/导出走通。
- **YouTube** `dQw4w9WgXcQ`（3:33）：元数据、英文人工字幕（61 段）、m4a(3.4MB) + 720p mp4(29.97MB) 下载、总结/笔记/23 张闪卡/自测/追问/导出全部走通。
- **YouTube** `jNQXAC9IVRw`：当前节点触发 bot 验证，给出可读错误与 cookies 解决路径（未绕过）。
- **0.3.0 UI**：四 tab 设置、B 站扫码二维码 + 倒计时、YouTube cookies tab、转写保存（settings v2 落盘）、存储统计/清理确认、资料库平台筛选与计数、顶栏账号 pill、版本 v0.3.0 均已实测。

## 边界（诚实说明）

- 未实测真实 B 站账号扫码确认后的登录态（需你本人用手机扫码）；已实测生成二维码、轮询到 waiting、展示倒计时。
- YouTube 不做扫码登录：Google 没有类似 B 站 passport 的本地扫码换 Cookie 接口，改为 cookies.txt 导入。
- 未做：弹幕/评论/收藏/关注等账号运营；分镜抽帧；srt 导出；播放列表；直播；多账号；YouTube cookies 真实导入后的连通性（需你的 cookies 文件）。
- AI 生成内容可能有误，全部带时间戳可回查；B 站字幕路径仍未用真实带字幕样本验证（走通的是 Whisper）。

## 许可

MIT。B 站走非官方 web API，YouTube 走 yt-dlp，均非官方开放平台；接口变动可能导致需要更新依赖。
