# 知识库专题 · 总览（四问直答 + 0.4 落地蓝图）

> 2026-12-20 · dsh-bili-study 0.4.0。四份专项研究：01 知识管理模型、02 收集物 Schema、03 远端存储、04 人机共享。
> 本轮已落地的最小实现（知识库起步）：**文档标签 / 收藏、全库正文搜索、只读知识包导出**（见本文「本轮已实现」）。

## 1. 四问直答

### ① 这个插件的知识库应该怎么管理？

**现状（0.3.0）**：只是「能生成的学习资料库」——每个视频一个目录、8 个只读 tab；只能按平台/状态筛标题，不能打标签、不能归主题、不能编辑纠错、不能记复习状态、没有跨视频全文检索。删除是永久删目录。

**0.4 起的管理模型**（详见 [01-kb-management.md](01-kb-management.md)）：
- **两层知识组织**：单视频「知识文档」是原子单元；**主题合辑（collection）**只引用 videoId，不复制内容。
- **文档标签**（人工 tags + AI 建议 autoTags 分开）、**收藏/置顶**、**归档**（软标记，不是删）。
- **独立学习状态**：内容阶段（collected → transcribed → summarized → completed）与学习阶段（unseen → viewed → reviewing → reviewed）分开，用 `user-state.json` 持久化，重生成不丢进度。
- **版本/勘误**：重生成保留 generation 批次（模型、promptVersion、inputHash）；用户纠错保留原文 + 人工修改标记，不覆盖 AI 原文。
- **生命周期**：新收集 → 转写 → 总结 → 已学完 → 已归档；删视频先入 `trash/` 可恢复（后续）。
- **全库搜索**：先做本地子串全文（标题/作者/标签/摘要/笔记/闪卡/测验/转写），不先上向量库。

### ② 整个收集的知识应该是怎样的？

**现状**：8 个并列文件（meta / transcript / summary / notes / cards / quiz / chat / notes.md）+ 媒体 + settings；没有 schema 版本、模型/输入哈希、人工编辑标记、版权/可见性、概念/主题 ID；notes.md 已经过期（mtime 早于 notes.json）。

**0.4 目标 schema**（详见 [02-knowledge-schema.md](02-knowledge-schema.md)）：
单视频唯一真源 `library/<id>/knowledge.json`（schemaVersion 1）五层：
1. `source`：平台、视频 ID、URL、作者、时长、发布日期、版权/许可（rights.status 默认 unknown）
2. `materials`：带时间戳逐字稿（segments，含 source 是 ASR/人工字幕/自动字幕、模型名）、媒体资产（相对路径 + sha256 + retention）
3. `knowledge`：summary、notes（章节 / 要点 / 概念 / 公式 / 证据 quotes + atSec + status）、flashcards、quiz、qa
4. `classification`：tags（人工）、autoTags（AI 建议）、topics、concepts、language、difficulty
5. `provenance + lifecycle`：生成模型 / promptId / inputs sha256 / humanEdited；审阅状态、可见性、归档

另：`index.json` 可重建目录；`concepts/c_*.json` 全库共享概念；`collections/<id>.json` 主题合辑（只存 videoIds）；`user-state.json` 学习状态。旧 8 文件保留只读兼容；`notes.md` 降级为派生导出，带 inputs 哈希，可检测 staleness（NOTES_MD_STALE）。

**诚实说明**：完整 knowledge.json 迁移器与校验（JSON Schema Draft 2020-12，25 个 $defs）已在研究文档中给出草案并做过正/负例测试，但**尚未接入产品代码**。本轮实际落地的只是一个子集：tags、favorite、全文搜索、只读知识包。

### ③ 是否支持远端存储？

**现状：不支持。** 0.3.0 全部读写都在本机 `~/.dsh/bili-study`（`BILI_STUDY_HOME` 可改根），源码里没有 WebDAV / S3 / 网盘 / 同步 / 备份。今天能做的只是用外部工具手工拷贝，或把数据根指到网盘同步目录——**不推荐整根同步**：`settings.json` 含 B 站 Cookie、`youtube-cookies.txt` 是登录凭据，会一起上云；`meta.files` 是本机绝对路径。

**推荐路线**（详见 [03-remote-storage.md](03-remote-storage.md)）：**local-first，本地为唯一真相源，远端只是可选快照**。
- 0.4 P0：**只读知识包导出 / 导入预览 / 导入**（manifest + sha256；白名单打包，默认不带动媒体、chat、cookies、绝对路径）。本轮已实现「导出知识包」。
- 0.4 P1：同步目录（用户自备 OneDrive/iCloud/Dropbox 客户端）+ WebDAV Basic（口令进 DSH credentials，不进 settings/包/日志）；S3 兼容（R2/MinIO）放 P2；不做云账号 OAuth、不做实时双向同步、不自研端到端加密。
- OpenViking 是**记忆/资源服务**，不适合当知识库主存储（本机 1933 健康但 resources 空、MCP 断开、pending 1294、AGPL）；可作为 0.5+ 可选检索层。
- 媒体占 library 字节的 99.79%（49.48 MB / 49.58 MB），文本只有 104 KB → 默认只同步文本，媒体可重建。

### ④ 怎么提供跟人、跟 Agent 共享使用？

**现状**：只能本机面板看、`notes.md` 导出（且含全文逐字稿、可能过期）；其他 DSH 会话的 Agent 只有主动调 `video_study list/show/ask/export` 才能读到，没有跨会话自动 recall、没有 MCP、没有分享链接、没有权限。

**0.4 最小可行方案**（详见 [04-sharing.md](04-sharing.md)）：
- **只读知识包**（share profile）：`manifest.json + README.md + INDEX.md + videos/<id>/{note.md, notes.json, cards.json, quiz.json}`。默认**只含 L2 派生知识**；逐字稿（L1）、chat（L3）需显式勾选；媒体（L0）、settings/cookies/绝对路径（L4）**永不进包**。本轮「导出知识包」已生成类似的只读包（manifest + 每视频 meta/transcript/summary/notes/cards，**仍需按 04 的 share profile 收紧：默认不含 transcript**——见下文「已知缺口」）。
- **面向 Agent**：✅ 本轮已加 `video_study action=search`（跨视频搜标题/作者/标签/总结/笔记/转写，零 LLM）、`show`；后续：生成用户级 DSH skill `~/.dsh/skills/bili-study-library/SKILL.md` 让新会话自动发现、MCP server（0.5+）、OpenViking resources（0.5+）。
- **面向外部工具**：Anki TSV / Obsidian vault / Notion 导入（0.4 P1），Notion API / AnkiConnect / Readwise / NotebookLM（0.5+）。
- **隐私**：分享包是格式约束不是权限，发出即不可撤销；不要暴露 DSH 端口；版权归原作者，AI 笔记是衍生整理。

## 2. 本轮已落地（0.4.0 起步，不只是文档）

| 能力 | 位置 | 说明 |
|---|---|---|
| 文档标签 tags | `video_study action=tag` / 面板概览「标签」输入 / 资料库标签 chips | 逗号分隔，≤30 个；存 `meta.tags`；点击 chip 可按标签过滤 |
| 收藏 favorite | 面板概览「☆ 收藏 / ★ 已收藏」 | 存 `meta.favorite`；资料库列表显示 ★ |
| 全库正文搜索 | 面板资料库「搜正文」按钮 / `video_study action=search query=...` / `GET /api/bili-study/search?q=` | 搜标题、作者、标签、summary、notes（章节/要点/概念/收获）、转写正文；结果带 snippet、可点开 |
| 只读知识包导出 | 面板顶栏「导出知识包」/ `video_study action=pack` / `POST /api/bili-study/knowledge-pack` | 输出到 `exports/knowledge-pack-<时间>/`，share profile：manifest.json + README.md + videos/<id>/{meta(投影),summary.md,notes.json,cards.json,quiz.json,notes.md}。**默认不含逐字稿 / 聊天 / 媒体 / Cookie / 本机绝对路径**；`includeTranscript=true` / `includeChat=true` 可显式加入 |
| 数据字段 | `meta.tags / collections / favorite / studiedAt` | `store.summaryOf` 已暴露给列表与 API；旧数据缺省为空 |
| 文档 | `docs/knowledge/01–04` + 本总览 | 4 位研究员产出约 330 KB，含 JSON Schema 草案、竞品/标准参考、路线与风险 |

**本轮未做（0.4.x / 0.5 路线，诚实列出）**：
- `knowledge.json` 单视频唯一真源 / JSON Schema 校验 / 迁移器 / concepts / collections 主题合辑 / user-state.json 学习状态 / 复习三档评分 / 版本历史 / 编辑勘误 / trash 回收站。
- 远端同步：WebDAV 适配器、同步目录、S3、导入（import-pack）与导入预览；当前仅「导出只读包」。
- 知识包含 sha256 内容校验与 zip 打包；导入（import-pack）与导入预览；Anki TSV / HTML / Obsidian 导出；自动生成 DSH skill；MCP；OpenViking resources；Notion/Readwise。
- 面板里按标签筛选（已可用）之外，尚无标签管理页、主题合辑页、学习状态/复习页。

## 3. 建议优先级（0.4.x → 0.5）

1. **0.4.1**：把 `knowledge.json` 迁移器 + 校验 + notes.md staleness 做进写入路径；`notes.md` 自动重写；`show view=full`；share profile 知识包；导入 pack 到共享只读区。
2. **0.4.2**：主题合辑 / user-state / 复习三档；Anki TSV；自动 DSH skill；标签管理。
3. **0.5**：WebDAV/同步目录适配器（口令进 DSH credentials）；MCP server；OpenViking resources；Notion / Readwise；向量检索（可选）。

## 4. 证据与边界

- 调研均由 4 名只读 subagent 完成；未改产品代码、未写 OpenViking；数据快照为 2026-12-20 16:35–16:55。
- 本总览由 lead 编写；具体证据（行号、实测数字、参考链接）见 01–04。
- 已知本轮实现缺口：`knowledge-pack` 无 sha256 校验、无 zip 打包与导入（import-pack）；`notes.md` 仍可能过期（pack 里的 notes.md 是复制自 library，未按新产物重算）；`search` 是朴素子串匹配（不区分大小写、无分词/向量），全量 2 条样本下够用；未做 `knowledge.json` 唯一真源与迁移器、主题合辑、学习状态、复习评分、版本史。
