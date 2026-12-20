# 观笺 VidGlean · 详细说明（v0.6.0）

VidGlean 是一个 DSH 0.3 原生「单包双端」插件：Host（Node）向 Agent 注册唯一工具 `video_study`、向 Web 注册唯一 API 前缀 `/api/vidglean`；Client 是同一包里的无构建 React 面板。数据只在本机 `~/.dsh/vidglean`。

## 功能

- **三类来源**：B 站（web API：BV/av/b23、分 P、CC/AI 字幕、DASH、扫码登录）；YouTube（yt-dlp：人工/自动字幕 json3、代理探测、cookies）；任意其他 yt-dlp 站点（`generic`，id `web-<host>-<hash>`）。
- **转写**：站方字幕优先；无字幕则本机 faster-whisper（small）转写；B 站与 YouTube 空转写都会抛 `ASR_EMPTY`。
- **AI 学习产物**：AI 总结（7 段 Markdown）、知识点笔记、思维导图（由笔记章节渲染）、复习闪卡、自测题、带 `[mm:ss]` 时间戳的追问。模型走 DSH 当前默认模型（或 settings 里指定的 provider/model）。
- **资料库**：平台筛选（全部/B 站/YouTube/其他站点）、状态筛选、标题/作者/ID 搜索、全库正文搜索、标签 chips、收藏；导出 Markdown；导出只读知识包（默认不含逐字稿/聊天/媒体/Cookie）。
- **设置**：4 个 tab —— B 站（扫码/SESSDATA/退出）、YouTube（cookies 导入/清除、代理、画质、测试）、转写与模型（ASR 模型/语言/保留媒体/当前模型）、存储与依赖（数据目录、占用统计、清理临时、依赖自检）。

## 工具 `video_study`

一个工具，action：`learn | ingest | summary | notes | cards | quiz | ask | export | list | show | doctor | delete | search | tag | pack`。

- `ingest` 仅转写，不调模型；`learn` 一条龙（部分失败会返回 `summaryError/notesError/cardsError/quizError`）。
- 其他 action 传 `id` 或 `url`；`search` 支持 `query/tag/platform`；`pack` 支持 `includeTranscript/includeChat`。
- 例：`video_study(action="learn", url="https://www.youtube.com/watch?v=...")`。

## HTTP API `/api/vidglean`

GET：`/status`、`/library`、`/video?id=`、`/cover?id=`、`/account`、`/storage`、`/search`、`/jobs`、`/job?id=`。
POST：`/settings`、`/video-tags`、`/knowledge-pack`、`/jobs`、`/jobs/clear`、`/bili-qr`、`/bili-qr-poll`、`/bili-sessdata`、`/bili-logout`、`/youtube-cookies`、`/yt-test`、`/open-folder`、`/storage/clean`。

## 数据落盘

`~/.dsh/vidglean/`：`settings.json`（schema 2）、`library/<id>/`（meta/transcript/summary/notes/cards/quiz/chat JSON、notes.md、媒体）、`exports/`（任务快照、knowledge-pack-*）、`models/`、`venv/`、`bin/`。
环境变量：`VIDGLEAN_HOME`（数据根）、`VIDGLEAN_PYTHON`、`VIDGLEAN_FFMPEG`、`VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`。

## 已知边界

- generic 是尽力而为：需登录/DRM/付费站点不可用；字幕仅 json3；与 YouTube 共用 proxy/cookies。
- 无 PlatformAdapter 注册表；无 knowledge.json 单真源迁移；无全文索引；jobs 仅内存；无播放列表/直播/弹幕/多账号/srt 导出。
- AI 输出可能有误，时间戳可回查。

## 相关

架构与代码地图见 `docs/ARCHITECTURE.md`；来源见 `docs/PROVENANCE.md`；变更见 `CHANGELOG.md`。
