# B 站视频学习插件能力汇总（选型依据 · 历史调研）

调研时间：2026-12-20（0.5.0 已改名 VidGlean / 观笺，本表仍是当时 B 站插件选型记录）。以下信息来自 npm 元数据、各项目 README 与源码（详见工作区 `_bili_research/`），均非 B 站官方产品。

| 插件 | 版本 / 适配 | 下载媒体 | 转写 | 学习产物 | 追问 | 账号能力 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **dsh-bili-recap** (Ann5t) | v0.4.2，`engines.dsh ^0.3.0-rc.2` ✅ | ❌ 不保留视频/音频 | 站方字幕 / 自动转写 | L1–L5 五级阅读、章节、`summary.md/.html`、截图、章节搜索；无导图/闪卡 | 有（章节搜索/阅读） | 无 | 五级阅读做得最好，但媒体不落盘、产物类型少 |
| **dsh-video-insight** (Azerz) | v0.13.1，未声明 `engines.dsh` ⚠️ | ❌（只处理转写） | 本地 Whisper / SenseVoice（Mac/Linux），OCR 仅 macOS | 摘要卡片、章节、双语转写、SVG 思维导图、分镜 | RAG 追问（BM25） | 无 | 学习形态最全，但 Windows 本地转写支持弱、未声明 0.3 兼容 |
| **dsh-bilibili-video-summary** (Aurum807) | v0.4.2，仅适配 dsh 0.2.x ❌（<0.4） | ✅ yt-dlp 下 `video.mp4`+`audio.m4a`，ffmpeg 抽帧 | 站方字幕 / faster-whisper | `transcript.txt/.srt`、`frames/`、`sheets/`、固定套路总结 | 无 | 无 | 唯一会留下完整媒体+分镜的，但 0.3 装不上 |
| **dsh-bili-eyes** (QiuYeDx) | v0.10.0，有 0.3 版本线 | 少量 | 无 | 不是学习插件 | 无 | QR 登录、Cookie、播放列表/收藏、权限矩阵、评论守卫、自动冲浪 | 账号运营向，不适合当学习主力 |
| **dsh-BiliBridge** | v0.1.4，`engines.dsh <0.3` ❌ | — | — | 27 个账号工具箱工具 | — | 全套账号 API | 0.3 不兼容 |
| **@seiuna/dsh-bilibili-plugin** | npm 1.0.4 / repo 1.0.6 | — | — | — | — | — | 已知加载 bug（issue #5）、client id 问题，不推荐 |
| **dsh-video-to-notes** | v0.1.0 | yt-dlp | python + whisper | 只是 skill 包，非插件 | — | — | 依赖全要自己装，体验差 |
| **dsh-mastery-loop** | v0.5.3 | — | — | 知识库+关系图+测验+错题 | — | — | 不是 B 站下载/转写器，可借鉴测验/错题 |

## 结论：为什么自己写一个

没有一个插件同时满足：**0.3 可装 + 下载视频/音频 + 字幕优先/本机 Whisper + 总结 + 知识点 + 导图 + 闪卡 + 测验 + 带时间戳追问 + 可问可查的资料库**。所以做了 `dsh-bili-study`，把这些能力直接内置，不依赖任何第三方插件包，也没有 npm 依赖。

## dsh-bili-study 的能力覆盖

| 来源插件的能力 | 在 dsh-bili-study 是否具备 |
| --- | --- |
| dsh-bili-recap：五级阅读 / `summary.md` / `transcript` | ✅ 总结+知识点+原文分段；导出 `notes.md`（支持 5 个层级阅读目标，但 UI 为标签页，非 L1–L5 抽认控件） |
| dsh-video-insight：思维导图 / 双语 / 分镜 | ✅ 思维导图由知识点自动生成；❌ 无分镜/OCR/双语翻译 |
| dsh-bilibili-video-summary：`video.mp4` + `audio.m4a` + srt 帧表 | ✅ `video.mp4`、`audio.m4a`、`transcript.json`；❌ 不抽帧/不做 `srt`/`sheets` |
| dsh-bili-eyes：QR 登录 / Cookie | ⚠️ 支持在设置里填 SESSDATA；暂未做扫码登录 UI |
| dsh-mastery-loop：测验 / 错题 | ✅ 自测题（选择题+简答+解析）；❌ 无错题本/间隔重复 |

## 已知限制

- 依赖 B 站非官方 web API，接口变更需适配；- 不支持付费/充电/地区限制视频，不提供弹幕/评论；
- 没有 QR 扫码登录，Cookie 需手动粘贴 SESSDATA；
- 本次端到端验证用的是无字幕样本视频，验证了 faster-whisper 本机转写；站方字幕路径已实现但未在有字幕视频上实测；
- AI 生成内容（总结/笔记/题）可能有误，全部带时间戳供核对；

## v0.2.0 更新：从 B 站扩展到 B 站 + YouTube

- 原始版本只支持 B 站，现已把 YouTube 作为第二个数据源接入：`video_study` 工具（旧名 `bilibili_study` 保留）与侧边栏「视频学习助手」面板同时支持两种链接。
- YouTube 元数据 / 字幕（json3）/ 音视频下载通过 yt-dlp 完成；代理自动探测本机 7890 等端口；bot 验证时给出 cookies.txt 指引。
- 实测：YouTube dQw4w9WgXcQ 元数据/字幕/下载/总结/笔记/闪卡/自测/追问/导出全链路通过。

## v0.3.0 更新：产品级改版（团队协作）

- 团队审计 → 产品规范 → 实现 → QA 验收，文档在 `docs/design/`。
- 设置独立页拆 4 tab（B 站 / YouTube / 转写与模型 / 存储与依赖），各自状态副标题、独立保存；资料库平台筛选+搜索+计数；顶栏账号状态 pill；B 站扫码登录保留并加倒计时；YouTube 改为 cookies.txt 导入/粘贴；存储透明化（路径、占用、打开/复制、清理临时文件）。
- settings v2（旧版读时迁移并备份），版本单一来源 0.3.0，修复 keepMedia 语义、部分失败提示、resolveProxy 手填失效等。
- 不依赖其他 DSH 插件；不依赖 npm 包；Python venv：faster-whisper 1.2.1 / yt-dlp 2026.12.12 / qrcode 8.3.1；FFmpeg 9.1；vendored define-tool。

