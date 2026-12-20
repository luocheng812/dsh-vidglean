# 观笺 VidGlean（`dsh-vidglean`）· 详细说明（v0.5.0）

一个 DSH 0.3 原生插件：把 B 站、YouTube 或其他 yt-dlp 站点视频变成可学习、可复习、可检索的资产。曾用名 `dsh-bili-study`（0.1–0.4）。

## 0.5.0 变更

- 改名 `dsh-vidglean`（观笺 / VidGlean）；工具名 `video_study` 与旧别名 `bilibili_study` 不变；旧 API 前缀 `/api/bili-study` 0.5.x 兼容；旧数据目录 `~/.dsh/bili-study` 原地自动识别；新增 `VIDGLEAN_HOME` / `VIDGLEAN_PYTHON` / `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES`（旧名仍认）。
- 平台：`platformOf` → `bilibili | youtube | generic | null`；任意 http(s) URL 走 yt-dlp 通用适配器（id `web-<host>-<hash>`，`platform: generic`，资料库「其他站点」筛选）。字幕仅 json3（多数站点落本机 Whisper）；需登录/DRM 的站点不支持；ASR 0 段抛 `ASR_EMPTY`。
- 修复：`resolveIdFromUrl` 统一用 `platformOf`（B 站页面 URL 的 show/tag/ask/export 不再当 generic）；YouTube `?v=` 仅 YouTube host；/cover generic 走本地封面；yt-dlp 元数据加 `extractor`。
- 存储标准、平台架构、发布清单、命名研究：`docs/release/05–08`。knowledge.json 真源迁移尚未实现（标准已定）。

## 0.4.0 知识库起步（历史）

- 文档标签：概览编辑 tags / 资料库标签 chip 过滤；`video_study action=tag`。
- 收藏：`meta.favorite`。
- 全库正文搜索：`搜正文`按钮 / `video_study action=search` / `GET /search?q=`：标题、作者、标签、summary、notes、转写正文。
- 只读知识包导出：`导出知识包`/`action=pack` → `exports/knowledge-pack-<时间>/`，默认 share profile，不带动逐字稿/聊天/媒体/Cookie/绝对路径；`includeTranscript=true`/`includeChat=true` 可选。
- 知识库设计研究（4 位研究员）：`docs/knowledge/00-overview.md` + 01–04。未做项明确列在 00-overview §3。

## 0.3.0 改版要点

- **设置独立页 + 4 个 tab**：B 站（登录/扫码/SESSDATA/退出）/ YouTube（cookies 导入、代理、连通性测试、画质）/ 转写与模型（Whisper、语言、保留媒体、当前 AI 模型）/ 存储与依赖（目录、占用统计、打开/复制、清理 temp、依赖自检含 FFmpeg / Python / faster-whisper / yt-dlp / qrcode / YouTube 代理 / B站登录 / YouTube cookies / 当前模型）。每个 tab 带状态副标题，左右方向键切换。
- **顶栏账号 pill**：B 站「未登录 / 已登录 UID」、YouTube「未配置 cookies / 已配置 / 文件丢失」，点击直达对应设置 tab。
- **资料库**：全部 / B 站 / YouTube 计数筛选 + 搜索 + 平台徽标；当前视频不因筛选而丢失。
- **B 站扫码登录**：设置 → B 站 → 扫码登录 → 二维码（本地 qrcode 渲染，3 分钟倒计时）→ 已扫码 / 过期 / 成功 → 自动保存 Cookie，并持久化 UID/昵称。另支持 SESSDATA 手动登录（先 nav 校验）与退出登录。
- **YouTube cookies 导入**：选中 cookies.txt 文件或粘贴全文 → 校验 Netscape 格式 → 保存为本机 `~/.dsh/bili-study/youtube-cookies.txt`（chmod 600）→ 可清除。无需手填路径。
- **设置按 tab 分别保存**；settings.json 升级到 v2 嵌套结构，旧扁平文件读时迁移，首次保存备份 `settings.json.bak-v1`。
- **版本单一来源**：`package.json`（当前 0.5.0）；`VERSION` 从 package.json 读取，`/status.version` 与面板 chip 一致。
- 旧 0.2.0 的全部数据按原样可读（library 2 条：B 站 BV1JHJD6fEU8-p1、YouTube yt-dQw4w9WgXcQ；均被 0.3.0 面板正常显示和筛选）。
- **修复**：keepMedia=false 不再强制下载视频；一键学习部分失败显示横幅 + 重试失败项；resolveProxy 正确读 youtubeProxy；QR 关闭即清 timer；扫码/退出/清理均有确认或状态。

## 功能

- **收集**：B 站视频链接 / BV 号 / b23.tv 短链（分 P）；YouTube watch、youtu.be、shorts、live 与 11 位视频 ID；其他站点任意 http(s) URL（generic，yt-dlp 通用提取器）。
- **媒体下载**：
  - B 站：解析 DASH 流，下载 `audio.m4a` + `video.m4s`，FFmpeg 无损封装 `video.mp4`（「只保留音频」时跳过视频轨）。
  - YouTube：yt-dlp 下载，音频 m4a / 视频 mp4（H.264，≤360/480/720/1080p，设置可选），合并 mp4。
- **转写**：
  - B 站：优先站方 CC / AI 字幕；没有字幕则本机 faster-whisper。
  - YouTube：优先人工字幕，其次自动字幕（json3）；都没有则 faster-whisper。YouTube 无中文字幕且语言设为中文时自动检测，避免把英文音频硬转成中文。
- **AI 学习产物**：7 段式总结、章节化知识点（要点+原话证据+概念+公式+易错点+收获）、思维导图、12–20 张闪卡、8–12 道自测题、带 `[mm:ss]` 的 RAG 追问、`notes.md` 导出。
- **资料库**：每个视频一个文件夹，保存元数据、转写、总结、笔记、闪卡、测验、对话、媒体与 notes.md。
- **数据透明**：设置 → 存储与依赖显示真实数据目录、配置文件状态、资料库/模型/venv 占用；可打开目录、复制路径、清理白名单临时文件。

## 界面（信息架构）

```
顶栏：观笺 · VidGlean v0.5.0   [B 站：未登录] [YouTube：未配置 cookies]
      输入框：粘贴 B 站/YouTube 链接   [一键学习] [仅转写] [⚙ 设置]
┌──────────────┬──────────────────────────────────────────┐
│ 我的资料库    │ 视频详情（当前视频）：概览/总结/知识点/     │
│ 全部 2 | B站1 │ 导图/闪卡/自测/原文/追问                    │
│ | YouTube 1   │                                            │
│ 搜索...       │                                            │
│ 列表(平台徽标) │                                            │
└──────────────┴──────────────────────────────────────────┘
设置页（独立）：
  [← 返回资料库]
  设置
  [B 站 · 未登录] [YouTube · 未配置] [转写与模型 · small] [存储与依赖 · 794.8 MB]
```

## 数据与配置

数据目录：`~/.dsh/bili-study/`（旧数据原地保留；新安装 `~/.dsh/vidglean/`；`VIDGLEAN_HOME` / 旧 `BILI_STUDY_HOME` 可覆盖）

| 路径 | 内容 |
|---|---|
| `settings.json` | schema:2，含 `bili:{cookie,uid,nickname,...}`、`youtube:{proxy,cookiesPath,maxHeight}`、`transcribe:{asrModel,language,keepMedia}`、provider/model。首次保存 v2 时备份 `.bak-v1`。明文，chmod 600。 |
| `youtube-cookies.txt` | 导入的 YouTube Netscape cookies 副本，仅本机。 |
| `library/<id>/` | `meta.json`（含 platform）、`transcript.json`、`summary.json`、`notes.json`、`cards.json`、`quiz.json`、`chat.json`、`notes.md`、`audio.m4a`、`video.mp4`、`cover.webp`。B 站 id = `BV1xxxx-p1`；YouTube id = `yt-<vid>`。 |
| `models/` | faster-whisper small 模型（约 480 MB）。 |
| `venv/` | Python 依赖（faster-whisper 1.2.1 / yt-dlp 2026.12.12 / qrcode 8.3.1，约 284 MB）。 |
| `exports/` | 任务结果 JSON 快照（删除视频会一并清理该 id 副本）。 |

旧版 B 站数据（无 platform 字段）自动视为 bilibili；旧 settings 扁平字段读时映射。

## HTTP API（同源 `/api/vidglean/*`；0.5.x 兼容旧 `/api/bili-study/*`）

- GET `status`（含 version、model、嵌套脱敏 settings、account 摘要、env 依赖）、`library`、`video?id=`、`cover?id=`、`account`、`storage`、`jobs`、`job?id=`
- POST `settings`（白名单字段）、`bili-qr`、`bili-qr-poll`、`bili-sessdata`、`bili-logout`、`youtube-cookies`（content/clear）、`yt-test`、`storage/clean`、`open-folder`、`jobs`、`jobs/clear`

所有响应不回显 cookie / cookies.txt 内容。

## Agent 工具 `video_study`（旧名 `bilibili_study` 仍可用）

| action | 作用 |
|---|---|
| `doctor` | 检查 ffmpeg / python / faster-whisper / yt-dlp / qrcode / 代理 / Cookie / 数据目录 |
| `learn`（推荐） | 一条龙：转写 → 总结 → 知识点 → 闪卡 → 自测题 |
| `ingest` | 只准备素材（转写 + 媒体），不调用模型 |
| `summary` / `notes` / `cards` / `quiz` | 单独生成某一项 |
| `ask` / `export` / `list` / `show` / `delete` | 追问 / 导出 / 资料库管理 |

## YouTube 代理与 cookies

- 自动探测 `127.0.0.1:7890`、`7897`、`10809`、`1080`；设置页可手填；`resolveProxy` 已修正确读 `youtubeProxy`。
- 遇「Sign in to confirm you're not a bot」：设置 → YouTube 导入 cookies.txt 或换代理节点再测试。
- YouTube 不做扫码登录：Google 无本地扫码换 Cookie 接口，改用 cookies.txt（浏览器扩展 Get cookies.txt LOCALLY 导出）。
- cookies 只读本机文件；不会上传，不写入日志。

## 实测记录（2026-12-20，0.3.0–0.5.0）

- 面板：四 tab 设置渲染、tab 状态副标题、账号 pill、v0.3.0 chip、返回资料库、资料库筛选（YouTube 只显示 1 条）、存储统计（794.8 MB / 2 视频）、清理确认弹窗、B 站扫码二维码 + 倒计时（正常生成，关闭清 timer）、YouTube 连通性测试（2312 ms）。
- settings v2：保存转写设置后文件为 `schema:2`、`transcribe.keepMedia` 更新并可还原；无 cookie 泄露；`settings.json.bak-v1` 迁移逻辑实现（旧 v1 尚无真实文件可测）。
- 诊断：ffmpeg / python / faster-whisper / yt-dlp / qrcode 均 ok；YouTube 代理自动探测 http://127.0.0.1:7890。
- 旧 0.2.0 功能回归：YouTube dQw4w9WgXcQ 资料完整；B 站 BV1JHJD6fEU8 资料完整。
- 未实测：真实 B 站账号扫码确认后的登录态（需你本人扫码）；真实 YouTube cookies 文件导入后的连通性；B 站站方字幕路径。

## 边界

- 只读取公开可访问视频信息与音视频流；不绕过付费/会员/地区限制；不提供弹幕、评论、关注、收藏等账号运营功能。
- AI 生成内容可能有误，知识点带时间戳可回查。
- 长视频转写较慢；YouTube 下载依赖 yt-dlp，可能需要定期升级：`uv pip install -U --python ~/.dsh/bili-study/venv/Scripts/python.exe yt-dlp`。
