# 观笺 VidGlean（dsh-vidglean）插件是怎么来的（来源与出处）

> 2026-12-20。本文件回答「这个插件是怎么来的、哪些是原创、哪些借用了别人的东西」。曾用名 `dsh-bili-study`（0.1–0.4，2026-12-20 改名 `dsh-vidglean`；改名原因与影响面见 `docs/release/08-naming.md`）。

## 一句话

**它不是从任何一个现有插件 fork 的，也没有安装/拼装第三方 B 站插件。** 它是本次会话里，从零写出来的原生 DSH 0.3 插件：先调研社区已有的 8 个候选插件、读完它们的 README 与源码、汇总能力与兼容性缺口，再按「一个插件覆盖全部学习链路」的目标自己实现。

## 时间线（本次会话）

> 0.4.0 追加：用户提出知识库四问（怎么管理 / 收集物应是什么 / 是否支持远端存储 / 如何跟人跟 Agent 共享），再组织 4 位研究员：`kb-manager`（知识管理）、`schema-architect`（收集物 schema）、`storage-researcher`（远端存储）、`sharing-researcher`（人机共享），产出 `docs/knowledge/01–04`，并落地 tags/favorite/全库搜索/只读知识包。

> 0.3.0 追加：用户要求「召集专业团队重新分析、设计清楚、做成产品级插件」。团队 4 人：`auditor`（现状审计，01-audit.md）、`product-designer`（产品规范，02-product-spec.md）、`qa-reviewer`（验收，03-qa-report.md）、`lead`（实现与整合）。三份设计/验收文档在 `docs/design/`。

1. **调研**：在 npm / GitHub 上找到并阅读了 dsh-bili-recap、dsh-video-insight、dsh-bilibili-video-summary、dsh-bili-eyes、dsh-BiliBridge、@seiuna/dsh-bilibili-plugin、dsh-video-to-notes、dsh-mastery-loop。源码与 README 保存在工作区 `_bili_research/`。
2. **能力汇总**：形成对照表（见 `docs/CAPABILITY-SUMMARY.md`）：没有一个同时满足 0.3 可装 + 留视频音频 + 字幕/本机转写 + 总结 + 知识点 + 导图 + 闪卡 + 测验 + 追问。
3. **设计**：把链路拆成「解析 → 转写 → 模型分析 → 本地资料库 → 面板」五段；宿主与客户端分离；零 npm 依赖。
4. **实现与安装**：写好 `dsh-bili-study` 0.1.0 后用 `dsh plugin --profile desktop add` 以 link: 方式装入 desktop profile，DSH 热加载后侧边栏出现「B站学习助手」，Agent 获得 `bilibili_study` 工具。
5. **端到端实测**：样本 `BV1JHJD6fEU8`，下载 / 字幕探测 / 本机 Whisper 转写 / 总结 / 笔记 / 导图 / 闪卡 / 自测 / 追问 / 导出。
6. **v0.2.0（本次追加）**：按用户要求扩展 YouTube 数据源，工具更名 `video_study`（`bilibili_study` 保留为同参数别名），面板更名「视频学习助手」，设置页加 YouTube 代理 / cookies / 画质，并实测 `dQw4w9WgXcQ` 全链路。
7. **v0.2.0 同批补强**：加了 B 站扫码登录（设置页点击「扫码登录 B 站」出二维码，手机确认后自动存 Cookie）；修复设置保存时留空会清掉既有 Cookie 的问题；YouTube 抓取改到临时目录，失败后不再留下空资料库条目；加「测试 YouTube」连通性检测。
8. **v0.3.0 产品级改版（团队协作）**：审计 → 产品规范 → 实现 → QA 验收。设置独立页拆 4 tab（B 站 / YouTube / 转写与模型 / 存储与依赖），资料库平台筛选+搜索，账号状态 pill，YouTube cookies 导入，settings v2 + 旧版迁移备份，版本单一来源，keepMedia/部分失败/代理等缺陷修复。详见 `docs/design/` 与 README。

## 哪些是原创，哪些借用了来源

| 部分 | 来源 | 说明 |
|---|---|---|
| 插件架构、工具、HTTP API、任务队列、资料库、面板 UI、全部 prompt | **本次会话原创** | `lib/index.js` `lib/store.js` `lib/pipeline.js` `lib/analyze.js` `client/client.js` |
| B 站 web API 调用（view / playurl / WBI / 字幕） | 参考 **dsh-video-insight** 与 **dsh-BiliBridge** 的公开源码（MIT）做协议调研，**代码为自写** | WBI 混淆表与签名算法来自 dsh-video-insight 的 `lib/bilibili.js` |
| 扫码登录接口 | 参考 **dsh-bili-eyes** 的 `src/credential.js`（MIT） | v0.2 已实现：设置页「扫码登录 B 站」→ passport generate/poll，本地 Python `qrcode` 渲染二维码 SVG，成功后写入 Cookie；也仍可手填 SESSDATA |
| `lib/define-tool.js` | **vendored（原样保留）自 dsh-video-insight 内置的 `@deepseek-ai/dsh-tools` helper**（MIT） | 因为 link 安装的 profile 包无法从 app.asar 里 import 该包；文件头有来源注释 |
| `dsh-review` 风格的侧边栏 slot 用法 | 参考本机已装插件 `dsh-context` / `dsh-sidebar-view` / 工作区 `dsh-workbench` 的客户端 bundle | 我们只用了 `sidebar.panellist` 与 `main` 两个公开 slot |
| 提示词结构（五级阅读、知识点、闪卡、测验） | 融合 dsh-bili-recap 的「五级阅读 + 证据时间戳」与 dsh-video-insight 的「总结卡片 + 导图 + RAG 追问」思路，**prompt 文本全部自己写** | 没有复用它们的 prompt 原文 |
| YouTube 部分 | **本次新写**；下载/元数据用 **yt-dlp**（Unlicense） | `lib/youtube.js` + `py/ytdlp_helper.py`；yt-dlp 通过 uv 装入插件自己的 venv |
| Whisper 转写 | **faster-whisper**（MIT） | `py/transcribe.py` 自己写，含 WAV stdlib 解码绕过 PyAV 19 兼容问题、模型自动下载回退 |
| FFmpeg | 系统 winget 安装的 Gyan.FFmpeg | 只通过命令行调用 |

**没有做的事**：没有克隆/复制任何完整插件代码；没有安装 dsh-bili-recap / video-insight / bili-eyes 等原插件；profile 里除本插件外没有动其他插件。

## 关键文件地图

```
lib/index.js        宿主：注册 video_study + bilibili_study 工具、/api/bili-study HTTP、任务队列、设置
lib/bili.js         B 站：URL 解析、元数据、WBI 签名、字幕、DASH 播放流、下载
lib/youtube.js      YouTube：URL 解析、代理探测、yt-dlp 调用、json3 字幕解析
py/qr_svg.py        B 站登录二维码 → data URL SVG（Python qrcode）
lib/pipeline.js     统一入口 prepare()：按平台分发给 prepareBili / prepareYouTube
lib/analyze.js      模型调用：总结 / 知识点 / 闪卡 / 测验 / RAG 追问 / Markdown 导出 / 时间戳修复
lib/store.js        资料库：~/.dsh/bili-study/library/<id>/，带 platform 字段（旧数据默认 bilibili）
client/client.js    侧边栏面板「视频学习助手」：资料库 + 概览/总结/知识点/导图/闪卡/自测/原文/追问/设置
py/transcribe.py    faster-whisper 转写（本机 CPU int8）
py/ytdlp_helper.py  YouTube 元数据 / 字幕 / 音频 / 视频 / 封面（写 UTF-8 JSON，避免 Windows 控制台乱码）
```

## 版本

- **0.1.0**：B 站学习助手（初始版，用户称之为「大一统插件」）
- **0.2.0**：多平台——B 站 + YouTube；工具更名 `video_study`，旧名 `bilibili_study` 保留；新增 YouTube 设置、代理自动探测、yt-dlp 依赖与 `yt-test` 连通性检测
- **0.3.0**：产品级改版（团队审计+产品规范+QA 验收）。设置独立页 4 tab；资料库平台/状态筛选+搜索；顶栏账号 pill；YouTube cookies 导入；settings v2 + 旧版迁移备份；版本单一来源；keepMedia/部分失败/代理等修复。
- **0.4.0**：知识库起步（4 位研究员 → 四份专项研究 + 总览）。标签、收藏、全库正文搜索、只读知识包（share profile）。

## 用了哪些「其他插件」与库（0.4.0 口径）

- **不依赖、不 import 任何其他 DSH 插件**（含 OpenViking、dsh-context 等）；只用 DSH 宿主服务 + 客户端 slots。
- **不依赖任何 npm 包**（客户端原生 React h()，无构建）。
- Python venv：faster-whisper 1.2.1、yt-dlp 2026.12.12、qrcode 8.3.1。系统 FFmpeg 9.1。
- `lib/define-tool.js` vendored 自 `@deepseek-ai/dsh-tools`（MIT）。
- 知识库研究里评估过 OpenViking resources / DSH skills / MCP / Notion / AnkiConnect 等方案，**本轮都没有接入**，仅作路线（见 `docs/knowledge/03-remote-storage.md`、`04-sharing.md`）。；失败尝试不再留下空资料库目录。
