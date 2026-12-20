# 04 · 人机共享：把本地知识库交给用户、其他 Agent 与外部工具

| 项目 | 内容 |
|---|---|
| 文档编号 | 04（知识库专题 · 人机共享） |
| 回答的问题 | 第 9 轮 ④「怎么提供跟人、跟 Agent 共享使用？」；并衔接 ①知识库怎么管理 ②整个收集的知识应该怎样 ③是否支持远端存储 |
| 对象版本 | dsh-bili-study **0.3.0**（2026-12-20；`package.json` 单一版本来源） |
| 调研日期 | 2026-12-20（Asia/Shanghai）；数据快照取自本机 `~/.dsh/bili-study/library` 两个样本 |
| 角色 | sharing-researcher / task-7；只读调研，**只写本文件** |
| 改动声明 | **未修改任何产品代码、配置或用户数据；未向 OpenViking 写入任何资源**（仅只读探测） |
| 关联 | `docs/design/02-product-spec.md`（0.3.0 产品规范）、`docs/knowledge/01-kb-management.md`、`02-knowledge-schema.md`、`03-remote-storage.md`（知识包/同步口径以 03 为准，本文与其**同一格式、两个 profile**） |

> **一句话结论**：0.3.0 只能做到「本机单用户 + 本会话主动调工具」——没有跨会话自动 recall、没有 MCP、没有云端链接、没有权限。0.4 最该补的是：**只读共享包 `export-pack`（share profile：默认不含逐字稿/聊天/媒体/本机路径）＋ 只读 `search` + 全量 `show` + 自动生成的 DSH skill**；其它（OpenViking resources、MCP、Notion/Anki 直连、权限/链接）按 0.4.1–0.5 逐级加，**0.4 明确不做账号/链接/权限系统**。

---

## 0. 一页结论（先看这张表）

| 共享对象 | 0.3.0 现在能怎么做 | 0.4 最小方案（推荐） | 之后 |
|---|---|---|---|
| **给自己（同机）** | 面板筛选/搜索标题；导出单篇 `notes.md`（固定路径、可能过期）；打开数据目录 | `show/view=full`、`search` 找内容；`export-pack` 到 `exports/`；修 `notes.md` 过期 | 全文搜索/标签/合集（01、02） |
| **给同事/朋友（人）** | 只能手发 `notes.md`（**含全文逐字稿**）或整个 library（含媒体/设置）——不推荐 | **share 知识包 zip**（默认脱敏、带 manifest/README）；Anki TSV；单文件 HTML | PDF、Obsidian 目录、链接分享（0.5+，需权限与托管） |
| **给其他 DSH 会话/Agent** | 只有工具 `video_study list/show/ask/export`；新会话**不会自动想起**你学过什么；`show` 只有摘要前 800 字；想读全文只能读磁盘文件或重新生成（会覆盖） | `search`（跨视频、纯本地、不调 LLM）＋ `show` 全文只读；生成用户级 DSH skill `bili-study-library`；share 包解压到 workspace | MCP server、OpenViking resources、自动 recall hook |
| **给 OpenViking** | 无任何接入（插件已装、`127.0.0.1:1933` 可达，但无数据、MCP 断开——见 §5.5） | 不接；只写文档与边界 | 把定稿 `note.md` 作 resources 导入（`viking://~/resources/...`），经 ACL 共享；**不是** memory |
| **给外部工具** | 无内置适配；只能手工搬 `notes.md` | share 包 + Anki TSV；把 `note.md` 丢进 Obsidian vault | Notion API / Readwise / NotebookLM / AnkiConnect 适配（P2） |

**四条硬结论**：

1. **能共享的是「知识」不是「资料库目录」**：视频媒体、逐字稿、聊天、Cookie、本机绝对路径默认全不进共享包；对 L2 派生知识做 allow-list 投影。
2. **共享的最小可行产品是「一个 zip + 一个 search + 一个 skill」**，不是云服务。zip 给人和任何 Agent/工具；search 让新会话的 Agent 找得到；skill 让它知道何时找、怎么找。
3. **OpenViking memory ≠ 知识库**：memory 是个人偏好/事实/经验，resources 才是导入的文档；逐字稿/笔记不应写进 memory；共享要走 resources + ACL，而个人 memories 不可直接共享。
4. **「只读包」是格式约束不是权限控制**：文件一旦发出无法撤回、可被任意修改；0.3.0/0.4 没有鉴权、没有服务端、没有加密。真正的「权限 / 多用户 / 可撤销链接」是 0.5+ 的独立项目，不应在 0.4 承诺。

---
## 1. 先分层：什么可以共享，给谁

资料库里的东西并不等价。共享前按「可公开程度」分五层（与 02-knowledge-schema 的字段分类应对应）：

| 层 | 内容 | 本机样本（2026-12-20 实测） | 默认共享策略 |
|---|---|---|---|
| L0 原始媒体 | `video.mp4` / `video.m4s` / `audio.m4a` / `cover.webp` | BV 16.0 MB；YT 33.4 MB（+ cover 28.6 KB） | **永不**（版权 + 体积；占 library 99.79%） |
| L1 证据素材 | `transcript.json`（带时间戳逐字稿） | BV 84 段 / 1,256 字（local-whisper）；YT 61 段 / 2,029 字（站方字幕 en） | **默认不进包**；需显式 `includeTranscript` 并提示版权 |
| L2 派生知识 | `summary.json`、`notes.json`、`cards.json`、`quiz.json` | BV 6 章 / 18 卡 / 11 题；YT 4 章 / 23 卡 / 10 题 | **共享的核心**（带出处、AI 声明、版权声明） |
| L3 个人学习痕迹 | `chat.json`、未来的个人批注/复习记录/进度 | 两样本各 1 条 chat（3,132 B / 1,978 B） | **默认不进包**；显式确认才带 |
| L4 配置与运行信息 | `settings.json`（含 `bili.cookie`）、`youtube-cookies.txt`、`meta.files`/`meta.cover` 本机绝对路径、`exports/` 运行快照、日志 | settings 在 DATA_ROOT（不在 library）；两样本 meta 均含绝对路径 | **永不**（凭据 / 路径） |

> 一句话：**能共享的是 L2；L1/L3 是逐项同意的例外；L0/L4 是禁区。**

共享渠道与对象的映射：

| 对象 | 同机自己 | 同事/朋友 | 其他 DSH 会话/Agent | 外部工具 |
|---|---|---|---|---|
| 本地库（全量） | 面板 + 打开文件夹 | 不直接给目录 | 经 `video_study` 工具只读 | 先导出到专用子目录 |
| share 知识包 zip | — | **首选（文件）** | 解包到 workspace，Agent 用文件工具读；或 0.4.1 `import-pack` | 解包导入 Obsidian/Notion/NotebookLM |
| 单篇 `note.md` / HTML | 预览 | 轻量、单篇 | 作为上下文附件 | 浏览器打开、打印 PDF |
| 闪卡 TSV | 自用复习 | 发 `.tsv` 文件 | — | Anki 导入 |
| 原片链接（带时间戳） | 回看 | 发链接 | 作为引用链接 | 各工具内链接 |
| 云端分享链接 | — | **0.4 不做** | — | — |

---

## 2. 现状盘点（逐项有代码/数据证据）

### 2.1 库里现在有什么（本机两个样本）

| 文件 | BV1JHJD6fEU8-p1（B 站） | yt-dQw4w9WgXcQ（YouTube） | 可否进 share 包 |
|---|---|---|---|
| `meta.json` | 2,142 B；含 `files` 绝对路径 | 3,885 B；`cover` 为 `C:\…\cover.webp`；`desc` 含大段推广与歌词 | 投影后 yes |
| `transcript.json` | 9,848 B，84 段 | 6,800 B，61 段 | 默认否（opt-in） |
| `summary.json` | text 1,498 字 + lang + createdAt | 1,405 字 | 是 |
| `notes.json` | 6 章 / 6 概念 / 0 公式 / 2 tips / 5 takeaways，12,487 B | 4 章 / 3 概念 / 0 公式 / 2 tips / 3 takeaways，6,893 B | 是 |
| `cards.json` | 18 张，4,674 B | 23 张，4,523 B | 是 |
| `quiz.json` | 11 题，5,388 B | 10 题，5,611 B | 是 |
| `chat.json` | 1 条，3,132 B | 1 条，1,978 B | 默认否（个人提问） |
| `notes.md` | 335 行，21,440 B | 170 行，9,787 B | **否**（含「五、原文（带时间戳）」全文 + 是旧导出） |
| 媒体 | 16.0 MB | 33.4 MB | 否 |
| `exports/` | 0 个文件（当前） | — | 否（运行快照） |

证据：`lib/store.js:37-71`（目录与读取）、`lib/index.js:184-192`（opExport）、`lib/analyze.js:302-325`（renderNotesMarkdown 末尾 `## 五、原文` 打全文）。两个样本的 `meta.files` 均含 Windows 绝对路径；YouTube 的 `meta.cover` 也是本机路径。

### 2.2 已有共享能力（清单 + 证据）

| 能力 | 现状 | 证据 |
|---|---|---|
| 面板浏览/搜索 | 有：平台筛选 + 标题/作者/ID **子串**搜索；**不搜**笔记正文、逐字稿 | `02-product-spec.md` §3.4 |
| `notes.md` 导出 | 有：每视频一个，固定写到 `library/<id>/notes.md`；含总结/笔记/闪卡/自测/**原文全文**；**不含 chat** | `lib/index.js:184-192`；`lib/analyze.js:302-325` |
| 导出新鲜度 | **不可靠**：只在点导出时重写；重生成后不自动刷新。实测 BV `notes.md` mtime 14:30 早于 `notes.json` 15:20；YT 15:18 早于 15:23 | 本机 mtime；`01-audit.md` R7 同结论 |
| `video_study list` | 有：id / 平台 / 标题 / 作者 / 时长 / 转写来源 / 有无总结笔记 / 卡数 | `lib/index.js:311-315` |
| `video_study show` | 有但**只读元数据**：`summary` 仅前 800 字、`notesTitle`、`chapterCount`、`cardCount`、`quizCount`、`files`、`dataRoot` | `lib/index.js:316-321` |
| 只读完整笔记/卡片/自测 | **没有只读入口**：`action=summary/notes/cards/quiz` 都会**重新调用 LLM 生成并覆盖**原文件 | `lib/index.js:338-346`，`opSummary`/`opNotes` 等 |
| `video_study ask` | 有：单视频内关键词打分取 10 段 + notes 摘要，模型回答带时间戳；写 `chat.json` | `lib/analyze.js:264-299`；`lib/index.js:323-327` |
| `video_study export` | 有：只写 `library/<id>/notes.md`，返回路径与字数；不能选目标、不能选格式 | `lib/index.js:328-332` |
| 跨视频检索 | **没有**：`list` 仅列元数据；`ask` 必须给一个 id | 同上 |
| 其他 DSH 会话可见性 | 同一 profile 的任意会话都能调 `video_study`；但插件 `apply()` 只注册 tools/webServer/目录初始化，**无 prompt hook、无 skill 注入、无自动 recall** | `lib/index.js:601-629` |
| DSH skill | **无** bili-study skill。本机 `~/.dsh/skills/` 仅有 3 个无关 skill；workspace 下 `.dsh/skills` 与 `.agents/skills` 不存在 | 目录实查 |
| workspace 共享 | 无自动导出；只能手拷（且 `notes.md` 含逐字稿） | 现状 |
| MCP server | **无**：插件未暴露 MCP；desktop profile patch 中无 bili-study MCP 条目（OpenViking 的 MCP 当前断开） | `lib/index.js:601-629`；profile 实查；03 §6 |
| OpenViking | desktop bundle 已装 `@openviking/dsh-memory-plugin`（1.0.9）；`~/.openviking/ovcli.conf` 存在，指向 `http://127.0.0.1:1933`（根路径 200）；但 **无 bili-study 资源/技能**；03 深入探测见 `/resources` 空、MCP 断开、1294 条 pending、日志 401 | profile `package.json`；03 §6 |
| 云端链接 / 账号 / 权限 | 无 | 无 |
| 本地 HTTP API | `GET /api/bili-study/library` 返回列表；`GET /api/bili-study/video?id=` 返回**整份数据（含 transcript/chat/notes/quiz）**；挂在 DSH webServer 本地前缀下，插件自身**无鉴权、无 per-user 隔离** | `lib/index.js:411-434, 621-627` |
| `exports/` 运行快照 | HTTP 任务成功时写 `exports/<id>-<action>.json`；工具调用路径不写；当前 0 个 | `lib/index.js:583`；目录实查 |

### 2.3 缺口（Gap）清单

| # | 缺口 | 影响 | 归属 |
|---|---|---|---|
| G1 | 没有「共享包」概念；能拿走的只有含逐字稿的 `notes.md` 或整个 library | 一分享就泄漏逐字稿/本机路径/媒体 | **0.4 P0**：`export-pack`（share profile，allow-list） |
| G2 | `show` 看不到完整笔记；`notes/cards/quiz` 只能重新生成 | 其他 Agent 想用已有知识只能读磁盘或烧一次 LLM（且覆盖） | **0.4 P0**：`show view=full` 只读；`search` |
| G3 | 无跨视频检索 | 新会话的 Agent 不知道「我以前学过什么」 | **0.4 P0**：`search` + skill |
| G4 | 无跨会话主动召回 | 只有用户点名「视频」，模型才会想到工具 | **0.4 P0**：用户级 skill；**0.5** 可选 OpenViking resources |
| G5 | `notes.md` 过期、路径固定、无导出选择 | 分享出去可能是旧稿；无法挑视频/格式 | **0.4 P0**：导出时从 JSON 现场渲染 |
| G6 | 元数据含本机绝对路径；`notes.md` 含逐字稿；chat 是个人内容 | 隐私/版权泄漏 | **0.4 P0**：投影清洗 + 默认不含 transcript/chat |
| G7 | 无 Anki / HTML / Obsidian / PDF 出口 | 人类消费与复习闭环断在 Markdown | **0.4 P1**：Anki TSV + 单文件 HTML；Obsidian 目录 P1 |
| G8 | 无 MCP、无导入包、无版本校验 | 不能作为稳定数据源接入 Agent 生态 | **0.4.1 / 0.5** |
| G9 | 无权限、无多用户、无链接分享 | 不能安全做团队协作 | **0.5+**；0.4 明说边界 |

---

## 3. 共享架构：只读共享包（share profile of the knowledge pack）

### 3.0 与 03-remote-storage 的关系：同一格式，两个 profile

03 已经给出了「知识包」的规范（`kind: dsh-bili-study-pack`、`schemaVersion: 1`、`lib/pack.js`、manifest/内容哈希/tombstones、`exports/` 落盘、`export-pack`/`import-preview`/`import-apply`）。**本文不另发明第二种包格式**；共享包是同一 `pack` 的一种**投影/过滤模式**：

| profile | 谁用 | 内容 | 落盘 | 0.4 优先级 |
|---|---|---|---|---|
| `backup`（=03 的默认 `scope=text`） | 换机/恢复/同步 | `library/<id>/{meta,transcript,summary,notes,cards,quiz}.json` + `notes.md`（含逐字稿），保留库内原格式便于**回导** | `~/.dsh/bili-study/exports/` | 03 负责（P0） |
| `share`（本文） | 发给人 / 别的 Agent / 外部工具 | **只读投影**：`README.md` + `INDEX.md` + 每视频 `note.md` + 4 个派生 JSON；**默认不含** `transcript.json`、`chat.json`、媒体、库内绝对路径 | 同目录 `exports/` 或指定 `outDir`（sync 由 03 管） | 本文提出（P0/P1，复用 `lib/pack.js`） |

- 两者共用：`kind`、`schemaVersion`、`packId`（`<UTC时间>-<8位hex>`）、`createdAt`、`generator`、`hashAlgorithm: sha256`、内容哈希算法、`tombstones`（share 默认不含 tombstone，见 §3.6）、zipless `.sha256` 边车、安全解包规则。
- 两者不同：`profile: 'share'`；文件名与目录投影（`videos/<id>/note.md` 或 `library/<id>/…` 可由 03 的 `manifest.entries[].files` 决定）；`includes.transcript=false`；`includes.chat=false`；**不承诺无损回导到 library**（share 包是知识消费格式；回导属 0.4.1 `import-pack` 的「只读共享区」）。
- **单一实现**：`lib/pack.js` 提供 `buildPack({profile:'share'|'backup', ids, includeTranscript, ...})`；`share` profile 只允许 `scope=text`，`includeMedia` 恒 false；把 `includeChat`/`includeTranscript` 从 03 的默认 false 固化为 share 中的显式选项。
- 命名：`bili-study-share-<YYYYMMDDTHHMMSSZ>-<8hex>.zip`（backup 仍用 `bili-study-pack-…`），避免把 share 包误当 backup 回导。
- 若 03 最终定稿字段与此不同，**以 03 的 `manifest` 字段名为准**，本文只要求 share profile 的语义约束（默认排除清单、只读、无绝对路径、AI 声明）。

### 3.1 设计原则

- **allow-list，不是 deny-list**：只投影明确列出的字段；未来新增敏感字段默认不会泄露。
- **自描述、可校验**：包自带 `manifest.json`（格式版本、生成器版本、条目、文件哈希）和 `README.md`（人话说明、版权与隐私）；拿到包的人/Agent 不必知道插件内部结构。
- **默认干净**：默认不含逐字稿、聊天、媒体、本机绝对路径、Cookie、模型/设置。
- **只读投影、不可变快照**：导出不回写 library；每次导出新 `packId`；导入的 share 包默认放 `shared/` 而不是覆盖 library。
- **人在环**：导出结果里明确报告「包含 N 篇 · 不含逐字稿/聊天/媒体/设置」；逐字稿/chat 是显式勾选。

### 3.2 share 包目录结构

```text
bili-study-share-20261220T090000Z-a1b2c3d4/
  manifest.json            # 机器读：profile=share、文件清单、SHA-256、includes、counts
  README.md                # 人读：这是什么、怎么读/导入、版权与隐私、不含什么
  INDEX.md                 # 全包目录：每条一行（标题 / 作者 / 时长 / 章数 / 卡数 / 题数 / 相对链接）
  videos/
    BV1JHJD6fEU8-p1/
      note.md              # 人类可读的「知识稿」：总结 + 知识点 + 概念 + 公式 + tips + takeaways（frontmatter）
      notes.json           # 结构化笔记（章节/要点/证据时间戳）
      cards.json           # 闪卡 [{q,a,t,tag}]
      quiz.json            # 自测 [{q,type,options,answer,explain,t}]
      meta.json            # 投影后的元数据（无 files / cover 路径）
      transcript.md        # 可选：仅 includeTranscript=true；带 [mm:ss]
  exports/                 # 可选派生物（同一次导出；0.4.1 起）
    anki-<id>.tsv          # Anki 文本导入
    <id>.html              # 单文件 HTML（0.4.1）
    <id>.md                # 单篇 markdown（面向朋友；与 note.md 等价）
```

要点：

- 目录用**视频 ID**（`store.safeId` 白名单 `[A-Za-z0-9_-]`）而非标题：避免非法字符/重名/大小写问题；标题在 frontmatter / INDEX / meta。
- **不打包旧的 `notes.md`**（含全文逐字稿且可能过期）。`note.md` 是新的派生格式，**不含「原文」一节**。
- 不带 `cover.webp`、`video.mp4`、`audio.m4a`、`video.m4s`；不带 `chat.json` 默认；不带 `exports/*.json`、`settings.json`、`youtube-cookies.txt`。
- 顶层只有 README/INDEX/manifest 与 `videos/`（+可选 `exports/`），人类解压即可读。

### 3.3 `manifest.json`（在 03 规范上加 `profile` 与 `includes`）

沿用 03 §4.2 的字段，share 下示例：

```json
{
  "schemaVersion": 1,
  "kind": "dsh-bili-study-pack",
  "profile": "share",
  "packId": "20261220T090000Z-a1b2c3d4",
  "createdAt": "2026-12-20T09:00:00Z",
  "generator": { "name": "dsh-bili-study", "version": "0.4.0" },
  "title": "我的视频学习笔记 · 2026-12-20",
  "language": "zh-CN",
  "hashAlgorithm": "sha256",
  "contentHashRule": "sha256 over sorted(relPath + NUL + byteLength + NUL + bytes) of share artifacts",
  "includes": { "transcript": false, "chat": false, "media": false, "anki": false, "html": false },
  "rights": "notes-are-ai-derived; original-video-copyright-belongs-to-creators; personal-study-use-only",
  "excludes": ["settings.json", "youtube-cookies.txt", ".credentials.yaml", "models/**", "venv/**", "chat.json", "transcript.json", "video.mp4", "audio.m4a", "cover.webp"],
  "entries": [
    {
      "id": "BV1JHJD6fEU8-p1",
      "platform": "bilibili",
      "title": "降低认知负担，让文字折叠｜科研工具第二弹！TextFold 开发者实操",
      "author": "Chatchan",
      "duration": 297,
      "url": "https://www.bilibili.com/video/BV1JHJD6fEU8",
      "publishedAt": 1792100969,
      "updatedAt": "2026-12-20T07:20:42.303Z",
      "contentHash": "sha256:…",
      "textBytes": 20117,
      "files": ["meta.json", "note.md", "notes.json", "cards.json", "quiz.json"],
      "counts": { "chapters": 6, "concepts": 6, "formulas": 0, "tips": 2, "takeaways": 5, "cards": 18, "quiz": 11 },
      "source": { "transcriptSource": "local-whisper", "transcriptChars": 1256 }
    }
  ],
  "files": [ { "path": "videos/BV1JHJD6fEU8-p1/note.md", "bytes": 9123, "sha256": "…" } ],
  "tombstones": []
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `schemaVersion` / `kind` | 是 | 同 03；读方不认识的版本**拒绝并提示升级** |
| `profile` | 是 | `share` / `backup`；读方先看 profile 再决定怎么用（share 不可当 backup 回导） |
| `packId` | 是 | 时间戳 + 随机 hex；同一内容重复导出也是新 packId；`contentHash` 相同可判重 |
| `includes` | 是 | 声明 transcript/chat/media/anki/html 是否包含；读方可据此提示「含逐字稿」 |
| `entries[].id` | 是 | 库内 ID（`<bvid>-p<N>` / `yt-<vid>`）；跨包去重主键 |
| `entries[].url` | 是 | 原片公开链接；没有链接可为 `null`（不写本机文件路径） |
| `entries[].contentHash` | 是 | 对该视频 share 文件按 03 规则计算；判断内容是否变 |
| `entries[].files` | 是 | **相对该视频目录**的文件名；读方必须拒绝 `..`、绝对路径、反斜杠 |
| `files[]` | 是 | 全量文件清单（除 manifest 自身）+ 字节 + sha256；解包前逐个校验 |
| `source` | 否 | 仅转写来源/字数统计；**不含** ASR 模型名、provider、model route、设置 |
| `rights` | 是 | 固定声明；README 同时用人话写版权声明 |
| `tombstones` | 否 | share 默认为 `[]`；不向朋友广播「我删了什么」（元数据最小化） |

**版本语义**（三个独立的东西，别混）：

1. **包格式版本** `schemaVersion`（+ `kind`）：仅结构不兼容才升；同 major 可读，高 major 拒绝。
2. **内容版本** `entries[].contentHash` + `updatedAt` + `generator.version`：每次导出是不可变快照，无「自动同步」承诺。
3. **库内产物版本**：0.3.0 的 `meta`/`notes` 无 `schemaVersion`/`revision`（事实）；若 02 引入，pack 的 `contentHash` 可沿用。

冲突/合并：同一 `packId` 重复导入=跳过；同一 `video.id` 不同 `contentHash`=冲突，**默认保留两侧**（`shared/<packId>/…` 不覆盖 `library/<id>/`），由用户决定。**永不自动删除本地数据。**

### 3.4 `note.md`（人类可读的共享稿）

由 `notes.json` + `summary.json` **现场渲染**（不读旧 `notes.md`），**不含原文**。frontmatter 字段固定，可被 Obsidian/其它工具利用：

```markdown
---
title: "降低认知负担，让文字折叠｜科研工具第二弹！TextFold 开发者实操"
author: "Chatchan"
platform: bilibili
video_id: "BV1JHJD6fEU8-p1"
source_url: "https://www.bilibili.com/video/BV1JHJD6fEU8"
duration_seconds: 297
pack_id: "20261220T090000Z-a1b2c3d4"
content_hash: "sha256:…"
generated_by: "dsh-bili-study 0.4.0"
tags: [bili-study, bilibili]
rights: "AI-derived notes; original video © its creator"
---

# 降低认知负担，让文字折叠｜科研工具第二弹！TextFold 开发者实操

> 来源：Chatchan · B站 · 04:57 · [看原片](https://www.bilibili.com/video/BV1JHJD6fEU8)
> 本文为 AI 对原片的整理，不是原文；引用可能受语音识别影响，关键事实请回看原片。

## 一句话总结
…
## 核心观点
…
## 知识点（按章节）
### [00:05] TextFold 与折叠阅读
- **…**：… [00:05]
## 关键概念 / 公式 / 易错点 / 核心收获
```

- 时间戳保留 `[mm:ss]` 文本；如需链接，沿用客户端的 `openAt` 规则 `url + ('?' 或 '&') + 't=' + 秒数`（`client/client.js:148`）。B 站/YouTube 对 `t=` 的支持以实测为准（0.3.0 未全平台验证）。
- **不**内嵌图片、**不**引用本地文件、**不**嵌入 HTML/JS（防 XSS/追踪）。
- Markdown 转义：标题/作者中的 `[ ] ( ) | #`；表格内 `|` 转义（现有 `renderNotesMarkdown` 用 `replace(/\\|/g,'/')` 处理概念表）。
- 每篇顶部必须有「AI 生成、非原文」标注；README 写明不得把 AI 总结当原作者观点。
- 「证据」`evidence[].quote` 目前**不进 note.md**（现有渲染只放时间戳），但 `notes.json` 里有；这是逐字稿的短摘录，属 L1 边缘——建议 02 明确 `evidence.quote` 的归类（≤50 字短引，默认随 notes.json 进包可接受，但需在 README 的版权声明中说明含短引）。

---

## 4. 给人：同机、同事、朋友

### 4.1 同机自己（0.3.0 已有 / 0.4 补齐）

- 已有：面板资料库（标题/作者筛选、平台 tab）；视频详情 8 个 tab；`导出 Markdown` 写 `library/<id>/notes.md`；设置 →「存储与依赖」有打开数据目录/资料库/复制路径。
- 0.4：`show view=full` 与面板搜索正文（读已生成 JSON，不调 LLM）；`export-pack` 入口（设置页或资料库多选）。**同机也可以走 share 包**：把 zip 解压到任意目录读 `README.md` / `INDEX.md`。
- 对同一台机器：分享包不是必须的——直接看面板更快；包的价值是「可带走、可校验、可给别人」。

### 4.2 同事/朋友：五种可给的形态（按推荐顺序）

| # | 形态 | 给谁 | 0.3.0 | 0.4 | 说明 |
|---|---|---|---|---|---|
| 1 | **share 知识包 zip** | 会解压的人 / 任何 Agent | 无（手工拼） | **P0** | 首选；默认脱敏、带 manifest；一个 zip 覆盖全部知识 |
| 2 | **单篇 `note.md`** | 只要一篇的人 | 需手做（`notes.md` 含逐字稿） | **P1**（`export format=md`） | 从 share 渲染逻辑取单篇；不写回 library |
| 3 | **Anki TSV** | 想背卡的人 | 无 | **P1** | 见 §6.5；UTF-8、Tab、含 `#separator:Tab` 头 |
| 4 | **单文件 HTML / 打印 PDF** | 不想装东西的人 | 无 | **P1**（HTML） | 自包含、无外链资源；用浏览器「打印为 PDF」即可，不内置 PDF 库 |
| 5 | **链接**（原片 + 时间戳） | 任何人 | 原片 URL 有；时间戳靠客户端 `openAt` | — | 只发**原片链接**，不泄露笔记；不是「分享你的笔记」的链接 |
| — | **云端分享链接** | — | 无 | **不做** | 需托管、权限、撤销、过期——0.5+ 评估，见 §7.4 |

**「只读导出包」怎么用**：

1. 你（导出方）：资料库 → 选择视频（默认全部）→「导出共享包」→ 得到 `~/.dsh/bili-study/exports/bili-study-share-<时间>-<hash>.zip` + `.sha256`。
2. 对方：先看 `README.md`（这是什么、版权、目录），再开 `INDEX.md` 选一篇，读 `videos/<id>/note.md`；卡片/自测用 `cards.json` / `quiz.json` 或 `exports/anki-<id>.tsv`。
3. 对方是 DSH 用户：把解压目录放到 workspace（或 0.4.1 `import-pack` 到 `shared/`），会话里直接让 Agent 读。
4. **没有密码、没有 DRM、没有到期**。发出去=对方永久持有；敏感内容只能不发。

**建议的 README.md 模板（share 包内固定生成）**：

```markdown
# 视频学习笔记共享包

- 生成：dsh-bili-study 0.4.0 · 2026-12-20
- 内容：N 个视频的 AI 总结、知识点笔记、闪卡、自测题
- 不含：逐字稿（除非注明）· 聊天记录 · 视频/音频/封面 · 本机配置与 Cookie

## 怎么读
- 目录：INDEX.md（全部条目）
- 每篇：videos/<id>/note.md（人读）；notes.json / cards.json / quiz.json（机读）

## 重要说明
- 所有笔记由 AI 根据视频转写稿整理，**可能有误**，不代表原作者观点；关键结论请回看原片链接。
- 原视频版权归原作者与平台所有；本包仅供个人学习，请勿公开再分发。
- 包内文件为只读快照；若原视频更新或笔记重生成，本包不会自动更新。
```

### 4.3 单篇 HTML 的边界（0.4.1 P1）

- 一个 `.html` = 一个视频（总结 + 章节 + 卡片 + 自测，样式内联，无 JS 也可读）；默认折叠答案（用 `<details>`，不依赖脚本）。
- 不引用 CDN、不外链封面；原片链接 `target=_blank rel=noopener noreferrer`。
- 转义所有来自模型的文本（避免模型输出里的 `<script>` 注入）；这也是对 `note.md` 之外的 XSS 面。
- **PDF 不内置**：用浏览器打印 HTML 得 PDF；0.4 不引入 puppeteer/Playwright 这类重依赖（插件坚持零 npm 依赖）。

---

## 5. 给其他 DSH Agent / 会话

这一节是「人机共享」里最容易被高估的部分，先把边界说清楚。

### 5.1 今天已经能做到什么（0.3.0）

- **同一 profile 的所有会话**都会看到 `video_study`（及旧名 `bilibili_study`）工具定义；模型可以 `list` 看资料库、`show` 看某条元数据、`ask` 对单条提问、`export` 写 `notes.md`。
- Agent 还可以用普通文件工具读 `~/.dsh/bili-study/library/<id>/notes.json`（前提是它能访问该路径且知道 id）。`show` 返回了 `dataRoot`，给了一条线索。
- **但这全是「主动调用」**：新会话如果没有用户提「视频」「B 站」「资料库」，模型不会自动去查。插件没有往 prompt 里注入任何内容，也没有自动召回。

### 5.2 为什么「重新生成」不是读取（现状缺陷，0.4 P0 修）

`lib/index.js:338-346`：`action=summary|notes|cards|quiz` 分别调用 `opSummary`/`opNotes`/`opCards`/`opQuiz` → `ctx.llm.stream` → 覆盖原文件。也就是说，其他会话的 Agent 想「读一下之前的笔记」，如果走工具，会被迫**重新生成**：慢、烧 token、结果可能不同、旧笔记被覆盖。
**0.4 必须提供只读路径**：

| 调用 | 语义 | 不会发生的事 |
|---|---|---|
| `video_study action=show id=… view=full` | 返回 summary 全文 + notes + cards + quiz（纯读） | 不调用 LLM、不改文件、不写 chat |
| `video_study action=search query=…` | 在已生成的知识里检索，返回命中片段 + id + 时间戳 | 不调用 LLM、不改文件 |
| 现有 `notes/cards/quiz/summary` | **保持 0.3.0 语义（生成/重做）**，但 description 明确写「会重新生成并覆盖」 | 不静默改成只读（破坏兼容） |

### 5.3 0.4 P0：`search` 设计（纯本地、零依赖）

目标：让任意新会话的 Agent 能用一句话找到「我以前学的某个视频里怎么说的」，并且**不烧 LLM**。

**参数**：`query`（必填，字符串）、`platform`（可选 bilibili/youtube）、`scope`（`all` 默认 | `notes` | `cards` | `quiz` | `summary`）、`limit`（默认 8，最大 20）。

**索引来源**（全部是已存在 JSON，不需要新存储）：`meta.title/author/desc`（低权）、`summary.text`、`notes`（title/overview/chapter title/summary/point title/detail/evidence.quote/concepts/formulas/tips/takeaways）、`cards[].q/a`、`quiz[].q/explain`。`transcript.json` **可选** `scope=transcript`，默认不搜（隐私第一，且体积大）。

**打分**（延续 `lib/analyze.js:265-288` 的 `tokenize`/`rankSegments` 思路，中文按 2 字切分、英文数字按词）：

- 对每条视频的每个「知识单元」（章节/要点/卡片/题目/摘要段落）做词项命中计数；2 字以上词项权重 2，1 字 1；数字精确命中 +3；标题命中加权 ×2。
- 归一化（按命中词项覆盖比例），避免长文档天然占优。
- 返回：`{ hits: [{ id, title, field, chapter?, t?, text (≤240 字), score }], totalScanned }`；文本按命中词周围取窗口；不返回整篇。
- 若无命中：返回空 + 一句话提示「可尝试 action=list 或换关键词」；**不要**回退到 LLM。
- 性能：n≤几百条视频、总文本 ≤ 几十 MB 时，JS 内存扫描足够（0.4 不做 SQLite FTS5，那是 0.5 选项）；设全文扫描上限（如 8 MB/20 万单元）并报告是否截断。

**工具输出格式（给 LLM 的）**：紧凑、可读，例如：

```text
找到 3 条（搜索 2 个视频的 notes/cards）：
1. BV1JHJD6fEU8-p1 · notes · [02:09] TextFold 支持对单段追问…（score 0.82）
2. yt-dQw4w9WgXcQ · cards · [01:12] Q: …
提示：用 video_study action=show id=<id> view=full 看全文；action=ask 可针对单条带时间戳追问。
```

**不做什么**：不做向量检索、不做跨用户、不做语义改写 query、不自动把命中内容注入 prompt（由 Agent 决定是否 `show`）。

### 5.4 0.4 P0：DSH Skill 自动挂载（让 Agent「知道」资料库存在）

DSH 的 skill 是**指令层**不是工具层：一个目录 `<root>/<name>/SKILL.md`，frontmatter 里 `name` + `description`（description 是语义路由的唯一入口，模型按它决定何时加载）。本地发现根（官方子系统文档，2026-12 版本）：`<projectRoot>/.dsh/skills`（rank 100）→ `<projectRoot>/.agents/skills`（200）→ `Config.customSkillDirs`（300）→ `<dshHome>/skills`（400）→ `<agentsHome>/skills`（500）→ bundled（600）。名称必须 kebab-case；支持目录包或扁平 `<name>.md`；watcher 会热发现。

**推荐：用户级 skill 目录** `~/.dsh/skills/bili-study-library/SKILL.md`（`~/.dsh` 即 `DSH_HOME`；本机实查 `~/.dsh/skills/` 存在，现有 3 个无关 skill）。理由：跨项目、跨会话可用；不依赖把资料库放在哪个 workspace；不加任何插件代码也能用（纯文件）。

**生成方式（0.4，两步）**：

1. **手动/文档化**：README 给出一段可复制的 SKILL.md（用户自己放到 `~/.dsh/skills/bili-study-library/SKILL.md`）。——这是今天就能用的零代码路径。
2. **自动**：设置 →「共享与 Agent」→ 按钮「安装资料库 skill」（或首次导出 share 包时询问）。插件写 `~/.dsh/skills/bili-study-library/SKILL.md`（只写自己的一个目录；不覆盖已有不同内容的同名 skill，先 diff 提示）。0.4 不做后台「每次启动自动写」，避免意外覆盖用户改过的文件。

**SKILL.md 草案（约 40 行，模型加载后才读全文）**：

```markdown
---
name: bili-study-library
description: 查询本机 dsh-bili-study 视频学习资料库：用户提到以前学过的视频、B站/YouTube 笔记、闪卡、自测，或问「我之前学的那个视频里怎么说的」时使用。通过 video_study 工具检索与读取已有笔记，不要重新生成。
---

# dsh-bili-study 资料库（只读使用）

资料库在本机 `~/.dsh/bili-study/library/<id>/`，通过 `video_study` 工具访问。本项目安装后已有该资料库，**先查再答，不要重复学习**。

## 何时用
- 用户提到「我之前看过/学过的视频」「B 站那个视频笔记」「闪卡/自测/资料库」；
- 用户问某个主题，而你记得资料库里可能学过（拿不准就先 search 一下）。

## 怎么用（按顺序）
1. `video_study action=search query="<关键词>"` → 得到命中 id 与片段；
2. `video_study action=show id="<id>" view=full` → 读完整总结/笔记/卡片/自测（只读，不调模型）；
3. 需要带时间戳的追问：`video_study action=ask id="<id>" question="…"`；
4. 需要导出：`video_study action=export-pack`（默认脱敏；不要带 transcript/chat）。

## 禁止 / 注意
- **不要**用 action=summary/notes/cards/quiz 去「读取」——它们会重新生成并覆盖！读用 show。
- 不要把逐字稿、chat.json、settings.json、cookie 内容贴进回复或再分享。
- 引用笔记时保留 [mm:ss] 时间戳，并说明是 AI 整理、非原作者原话。
```

**为什么 skill 比「往 prompt 塞摘要」好**：目录里只承诺 `name` + `description`（约 50 字），正文在触发时才进入上下文；不会每次会话烧大量 token；用户可编辑；可随 `~/.dsh/skills` 被其它 DSH 工作区复用。**局限**：skill 是「被发现」不是「强制召回」——模型看到 description 才会加载；如果希望更强的召回（每次提问都检索），需要 0.5 的 hook / OpenViking 集成（§5.5）。

### 5.5 共享 workspace 文件（替代方案，0.4 可零代码）

- 把 share 包解压到 workspace 的 `.dsh/shared/bili-study/` 或任意目录（例如 `notes/bili-study/`），加一个 `README.md` 说明。Agent 用 `glob`/`grep`/`read` 直接读；`INDEX.md` 就是入口。
- 优点：零依赖、任何 Agent（不只 DSH）都能读；缺点：占上下文、无时间戳追问、无检索排名、可能被误删/误提交。
- 放进 git 仓前检查：share 包本身已不含 Cookie/媒体/逐字稿；若 includeTranscript=true 则考虑 `.gitignore`。

### 5.6 OpenViking：memory、resources、skills 的边界（重要，别混）

**本机事实**（2026-12-20 只读探测）：desktop profile bundles 含 `@openviking/dsh-memory-plugin`；`~/.openviking/ovcli.conf` 指向 `http://127.0.0.1:1933` 且带 api_key；HTTP 根路径 200；**没有** bili-study 的 resource/skill/memory 写入。03 进一步发现：`/resources` 空、MCP 断开、1294 条 pending、日志 401——所以 0.4 段「不可依赖」。

OpenViking 的三类上下文（官方文档 & 本机已加载的 `openviking-memory` / `openviking-skills` skill）：

| 类型 | 是什么 | 从哪来 | 能不能放视频笔记 | 共享方式 |
|---|---|---|---|---|
| **memory** | 用户的偏好、事实、决策、经验；从会话自动抽取 | `remember` / 会话提交自动抽取 | **不应该**：不是文档库；抽取会把逐字稿/知识搅成零散记忆，污染个人记忆、难以回查 | 个人 memories 受 user 隔离，**不能直接 ACL 共享**；要共享须「整理成文档 → 发布到 resources」 |
| **resources** | 导入的文档、网站、代码仓、数据集、已编译知识库 | `add_resource` / `ov add-resource`（文件/目录/URL/git） | **适合**：把 share 的 `note.md` 作为只读派生副本导入 | `viking://resources/...` 是账号内共享区，可用 ACL（`read`/`write`/`manage`）授权 user/group；`viking://~/resources/...` 是个人私有 |
| **skills** | 可复用的任务指令（SKILL.md + 辅助文件） | `add_skill`；本地迁移 | 不是知识本身；可放 **bili-study 的 SKILL.md** 这类「怎么用」 | `viking://agent/skills` 对全账号共享（**要先经用户确认**）；个人 `viking://~/skills` |

**推荐的 0.5 集成形态（不是 0.4）**：

1. **发布资源**：把定稿的 share 包解包后的 `videos/*/note.md`（+ 可选 notes.json）经 `add_resource` 导入 `viking://~/resources/bili-study/<packId>/`；**不要**导入 transcript/chat。
2. **共享**：个人用放 `~/resources`；要给团队，由用户在 OpenViking 里 ACL 授权或发布到 `viking://resources/team-knowledge/bili-study`（OpenViking 侧有 ACL，需 account ACL 打开；见官方 access-control 文档）。**不要在插件里偷偷上传**；每次上传都要用户明确同意（数据离开本机）。
3. **检索**：支持 OpenViking 的 Agent 用 `search`/`find` 语义检索 resources；本插件**仍以本地库为真相源**，OpenViking 里是快照副本；更新=重新导出/导入（无自动同步）。
4. **memory 只放偏好**：例如「用户偏好中文笔记、常学 AI 工具类视频」这类一句话可以由用户手动 `remember` 或会话自动抽取；**不要**把逐字稿、整篇笔记写进 memories。
5. **skill**：可把 bili-study 的 SKILL.md 用 `add_skill` 存到 `viking://~/skills`，让别的机器（连同一 OpenViking）也能发现；这属于「分享使用方式」而非分享资料。**前提**：用户明确同意；SKILL.md 不含本机路径/密钥。
6. **前提与风险**：OpenViking 服务当前不稳定（401/MCP 断开）；其服务端数据上云/上服务；AGPL-3.0 的插件许可需法务评估（若随产品分发）。→ 0.5+、显式 opt-in、不可用时本地无影响。

**对比 DSH skill 与 OpenViking skill**：本地 `~/.dsh/skills` 只对这台机器/这个用户生效、零服务依赖、零代码；OpenViking skill 跨设备、跨 harness，但依赖服务与账号。**0.4 先做本地 SKILL.md。**

---

## 6. 给外部工具：Obsidian、Notion、Logseq、Anki、Readwise、NotebookLM

### 6.1 总表（先看这个）

| 工具 | 接入形态 | 0.3.0 | 0.4 | 之后 | 关键约束 |
|---|---|---|---|---|---|
| **Obsidian** | 本地 Markdown 文件夹（vault） | 手工把 `notes.md` 放进 vault（含逐字稿、格式一般） | **P1**：share 包解压 / `outDir` 指向 vault 子目录，`note.md` 带 frontmatter | 原生模板、双向链接、dataview | vault 是**本地文件夹**，外改会自动刷新；不要把 `library/` 整个当 vault |
| **Logseq** | 文件图谱（Markdown） | 手工 | P1：同 Obsidian 的 `note.md` 可读 | 适配 Logseq 属性/块引用 | 文件图谱适合；DB 图谱是 SQLite，需导入/导出，不直接读 md |
| **Anki** | TSV 文本导入（或 AnkiConnect HTTP） | 手工做表 | **P1**：`exports/anki-<id>.tsv`，带 `#separator:Tab` 头 | 0.5：AnkiConnect 一键推送（可选） | UTF-8 + Tab + 2.1.54+ 文件头；AnkiConnect 需装插件且 Anki 在运行 |
| **Notion** | ①手工导入 md/zip；②API 建页 | 无 | 不直连；包里的 md 可手工导入 | **0.5**：API 适配（用户 token） | 导入是手动；API 需 integration token + 页面授权；新版 API 支持 markdown 参数 |
| **Readwise** | API v2 `POST /highlights/`（或手工导入） | 无 | 不直连 | **0.5**：把「值得记住的说法」/ takeaways 作为 highlights 推送 | 需要 token；按 title/author/text/source_url 去重；`location_type=time_offset` 可带时间戳秒 |
| **NotebookLM** | 手工上传 source（note.md / notes.json / 原文） | 无 | 不直连 | 不计划自动化；文档给上传步骤 | 每来源 ≤50 万词/200 MB，每 notebook ≤50 来源；上传即 Google 托管 |

共同原则：**插件的输出是文件，不是账号连接器**。0.4 不内置任何第三方 token / OAuth；需要 API 的（Notion、Readwise、AnkiConnect）默认不在 0.4 做，避免凭据管理与 ToS 风险；先把手动导入路径做顺（share 包 + TSV + HTML）。

### 6.2 Obsidian（最自然的 Markdown 落点）

- Obsidian 的资料是本地文件夹（vault）里的 Markdown 文件；它监控外部改动并自动刷新（[Obsidian help: How Obsidian stores data](https://obsidian.md/help/data-storage)）。所以**直接把 share 包的 `videos/*/note.md` 复制到 vault 的某个子目录即可**，不用写 Obsidian 插件。
- 推荐目录：`<vault>/bili-study/<视频ID>.md`（或 `bili-study/<年份>/<标题>.md`，但标题含非法字符/会变；ID 稳定，标题放 frontmatter）。`note.md` 的 YAML frontmatter 可直接作为 Obsidian properties（title/author/platform/video_id/source_url/tags）。
- **不要**把 vault 指向 `~/.dsh/bili-study/library`：这样会把 `.json`、`chat.json`、`transcript.json`、媒体、旧 `notes.md` 一起暴露给 Obsidian 的索引/同步/插件。
- 0.4 可选：`export-pack` 的 `outDir` 允许选 vault 子目录；或者只做「解压后拷贝」文档步骤（**0.4 最小**）。
- 与 Obsidian Sync/Git 的边界：`note.md` 是快照，不带更新时间同步语义；Obsidian 端的编辑不会回写资料库（单向）。

### 6.3 Logseq

- 传统「文件图谱」是一堆 Markdown 文件（每页一个 `.md`），与 Obsidian 一样可以直接放入；新版 DB 图谱是 SQLite，不能直接吃文件夹。**给 Logseq 用户的说明**：用文件图谱，或把 `note.md` 导入 DB 图谱；0.4 仅保证 share 的 `note.md` 是标准 Markdown。
- 链接：`source_url` 可点击；时间戳 `[mm:ss]` 在 Logseq 里只是文本（不会跳转）。如需跳转，把 `source_url` 拼 `t=` 后做 Markdown 链接（`[02:09](https://…&t=129)`）——作为 0.4.1 的 `note.md` 可选模板开关。

### 6.4 NotebookLM

- 官方说明（Google NotebookLM Help「Add or discover new sources for your notebook」）支持的来源包括：Google Docs、PDF、音频文件、复制粘贴的文本、网址、公开 YouTube 视频等；**每个来源最多约 500,000 词或 200 MB 上传文件，每个 notebook 最多 50 个来源**（以帮助页当日为准）；来源是「静态副本」，之后原文件改动不会自动更新；官方也提醒不要上传你无权使用的内容。
- 用法：每个视频上传一份 `note.md`（或 `notes.json`/`summary` 文本），或直接贴内容；**不要**上传 `video.mp4`/`audio.m4a`（体积+版权），也**不要**上传含 `chat.json` 的包。
- 边界：NotebookLM 是 Google 托管；上传即把内容发给 Google。分享给他人要新建共享的 notebook。0.4 不做 API 集成（其也没有稳定公开 API）。

### 6.5 Anki：TSV 导入（0.4 P1），AnkiConnect（0.5）

**为什么 TSV 而不是 `.apkg`**：`.apkg` 是 Anki 内部包格式（SQLite + 模板 + 媒体），要准确生成并兼容不同版本成本高；Anki 官方原生支持「纯文本/TSV 导入」（[Anki Manual: Text Files](https://docs.ankiweb.net/importing/text-files.html)）。TSV 足够，且用户可自己选卡组/笔记类型。

**导出格式（每个视频一份 `exports/anki-<id>.tsv`）**：

```text
#separator:Tab
#html:true
#notetype:Basic
#deck:视频学习::<安全化的视频标题>
#tags column:4
#columns:Front	Back	Source	Tags
TextFold 的核心功能是什么？	它可以把文字折叠成五个层级（五个 level），让读者在了解大意和仔细精读之间随时切换，阅读深度由自己决定。<a href="https://www.bilibili.com/video/BV1JHJD6fEU8?t=5">[00:05] 回看</a>	BV1JHJD6fEU8-p1 · 降低认知负担…	bili-study TextFold 产品概览
```

规则：

- UTF-8（无 BOM 更稳）；**字段内 Tab/换行**用 HTML（`#html:true`，`<br>` 换行）或把字段放进双引号并双写内部引号（官方两种转义二选一；TSV + HTML 混用时注意把 `<` `>` `&` 转义）。
- 头部指令（Anki 2.1.54+）：`#separator:Tab`、`#html:true`、`#notetype:Basic`、`#deck:…`、`#tags column:4`、`#columns:Front	Back	Source	Tags`（后两个是制表符分隔的实际列名）。用户若已有自定义 note type，可在导入时重映射。
- `Front` = `cards[].q`；`Back` = `cards[].a` + 时间戳回看链接；`Tags` = `bili-study` + `tag`（空格分隔）；`Source` = 视频 ID + 标题。
- **卡组名**去掉 `:`、`/`、`\`、`*`、`?`、`"`、`<`、`>`、`|` 等字符；纯用「视频学习」也可（不按标题建 100 个卡组）。
- 不导出 `quiz`（自测题是选择题/简答，Anki 字段映射复杂；0.5 可做）。不做 cloze（模型产出的卡片是 Q/A，不是 cloze）。
- **重复导入**：Anki 的文本导入默认按首个字段去重；不要自己生成 GUID（官方建议自定义 ID 放第一字段而不是 GUID）。所以同一卡组重复导入通常不会大量重复，但改名/改字后可能生成新卡——在 README 说明。

**AnkiConnect（0.5，可选）**：本地 HTTP JSON-RPC（默认 `http://127.0.0.1:8765/`，需 Anki 桌面运行 + 安装 AnkiConnect 插件，最低 Anki 2.1.15）。最小调用是用 legacy 或 v1 的 `addNotes`：`{action:'addNotes', version:6, params:{notes:[{deckName, modelName:'Basic', fields:{Front, Back}, tags:[...]}]}}`（新集成建议看 v1 API）。**风险**：写用户的 Anki collection、重复卡、插件必须开着；0.4 不做，文档给 curl 示例即可。不要把 AnkiConnect 暴露到公网/局域网（默认本地绑定）。

### 6.6 Notion（手工导入为主，API 0.5）

**路径 A：手工导入（0.4 可做）**：Notion 设置 → 导入 → 文本和 Markdown（`.md`/`.txt`）或 ZIP（[Notion Help: 导入数据](https://www.notion.com/help/import-data-into-notion)）；桌面端/网页端可用，移动端不行；导入占用 workspace 文件存储（免费版 512 MB）。把 share 包 zip 或 `note.md` 导入即可。限制：Markdown 语法支持不完美（表格/折叠块可能变形），导入后检查。

**路径 B：Notion API（0.5，可选）**：Notion 现有 `POST /v1/pages` 可在 `markdown` 参数里直接传 Markdown 创建页面（2026-12-01 起默认 Notion-flavored Markdown v2；也可 `PATCH /v1/pages/:id/markdown` 更新、`GET /v1/pages/:id/markdown` 读取）——[Notion Docs: Working with markdown content](https://developers.notion.com/guides/data-apis/working-with-markdown-content)。需要：integration token（DSH credentials，不写 settings）、把目标父页面 share 给 integration、知道 parent page id。设计：一篇视频一个 page（标题=视频标题、正文=note.md）；`contentHash` 记入页面属性或本地 map 以支持幂等更新；不要重复建页。**0.5 之前不做**；token 管理、速率限制、Notion API 版本变更都要评估。

### 6.7 Readwise（0.5，可选）

- Readwise API v2 的 `POST https://readwise.io/api/v2/highlights/`，body `{highlights:[{text, title, author, source_url, source_type, category, note, location, location_type, highlighted_at, highlight_url}]}`；认证 `Authorization: Token <token>`；`text` 必填（≤8191 字符）；按 `title/author/text/source_url` 去重；`location_type: time_offset` 时 `location` 解释为视频秒数（[Readwise API docs](https://readwise.io/api_deets)）。
- 天然映射：`notes.takeaways` 与 summary 的「值得记住的说法」→ `text`；`title` = 视频标题；`author` = UP 主；`source_url` = 原片；`location` = 秒；`highlight_url` = 原片 + `&t=`。可附 `note` 里带一句「AI 整理」。
- 约束：token 权限（可写用户 Readwise）、速率限制（默认 240 req/min；LIST 类 20/min）、来源属第三方内容——只推用户自己的账号（不推公共库）。**0.4 不做**。

---

## 7. 隐私、版权、权限：共享前必须回答的问题

### 7.1 绝不能进共享包的东西（硬拒绝 + 扫描）

| 类别 | 具体文件/字段 | 为什么 | 如何保证 |
|---|---|---|---|
| 凭据 | `settings.json` 的 `bili.cookie`（SESSDATA）、`youtube.cookiesPath` 指向的 cookies 内容、`youtube-cookies.txt`、`.credentials.yaml`、任何 token | 账号被接管；平台封号 | **白名单打包**：只从 `loadVideo` 对象投影；永不删除式读取 DATA_ROOT 根；导出后扫描字符串（`SESSDATA`、`bili_jct`、`DedeUserID`、`cookie`、`api_key`、`token` 等） |
| 本机路径 | `meta.files.*`、`meta.cover`（YouTube 本机路径）、`chat` 里可能带的路径 | 泄露用户名/目录结构/主机名 | 投影元数据时**重建**对象，不复制 `files`/`cover` 字段；对最终文本再扫 `C:\\`、`/Users/`、`/home/`、`AppData` 等模式 |
| 逐字稿（默认） | `transcript.json`、`notes.md` 的「五、原文」 | 第三方版权；ASR 可能有错误/隐私；全文可被复制传播 | share 包**不打包** `notes.md`；transcript 需 `includeTranscript=true` 且弹确认；README/UI 警告 |
| 聊天 | `chat.json`（用户问题可能含个人上下文、健康/工作信息） | 个人隐私 | 默认 false；`includeChat=true` 才带，且仅进 `videos/<id>/chat.json`，不进 `note.md` |
| 媒体/封面 | `video.mp4`、`audio.m4a`、`video.m4s`、`cover.webp` | 版权 + 体积 | share profile 恒 false |
| 运行信息 | `exports/*.json` 任务快照（含错误堆栈/路径）、日志 | 泄露路径/内部信息 | 不打包 exports 目录；share 的输出单独命名 `bili-study-share-*` |
| 模型/设置 | `provider`/`model` route、ASR 模型名、代理地址、`biliUid`/`biliUname` | 个人账号标识/内部配置 | 投影 meta 不含 vendor/model/uid；`source` 仅 `transcriptSource`/`transcriptChars` |

**扫描不是万能的**：白名单是主控制，扫描是兜底。扫描到命中（如正文里恰好有 `token` 单词）不应静默丢弃；报错让用户确认/修文。**导出前的「预览」**（将包含 N 个视频、哪些字段、是否含逐字稿/聊天）是必需的 UI/工具输出。

### 7.2 版权（比隐私更容易被忽略）

- 视频内容版权属原作者/平台；转写稿（站方字幕或 ASR）是原内容的复制；AI 总结/笔记是衍生整理，**不是原创**。
- 0.3.0 的 `README` 说「AI 生成内容可能有误，全部带时间戳可回查」；共享时同样要写「AI 整理，非原作者观点」。
- **默认只给个人学习/亲友**；不要在公开网站/公开仓库/公开分享链接里发 share 包（尤其不含逐字稿的版本也仍是衍生内容）。README 里给出了固定声明；share 包 `rights` 字段机读。
- 短引用：`notes.json` 的 `evidence[].quote`（≤120 字、模型给的「原话」）可能来自转写；`summary` 的「值得记住的说法」同理。它们随 L2 进包——这是**低风险但非零**。可选更严格的 `--no-quotes` 模式（0.4.1）剥掉 quote 只留时间戳。02 应把「quote 算不算逐字稿」写清楚。
- 不用（也不应做）绕过付费/会员/地区限制的技术。

### 7.3 权限与多用户：0.3.0/0.4 的真实边界

| 问题 | 事实 |
|---|---|
| 本地 HTTP API 有鉴权吗？ | 没有显式 token/登录校验（`lib/index.js:411-598`）；依赖 DSH 本地 GUI 与 `127.0.0.1` 绑定。**不要**把 DSH 端口暴露到公网或局域网当共享。 |
| 其他本机用户能读吗？ | 能：`~/.dsh/bili-study/library` 是普通用户目录的明文文件（NTFS 权限默认当前用户，但同机管理员/同账号进程可读）；没有加密。 |
| share 包能设密码/到期/撤销吗？ | 不能。zip 可被任意解压、修改、再传播。**发出即失控**。 |
| 有「协作」吗？ | 没有。没有服务端、没有用户、没有 ACL、没有冲突合并。多人同时写同一 `library` 会互相覆盖（0.4 的导入默认放 `shared/` 也避免写 library）。 |
| 要团队共享怎么办？ | 0.5+ 选项：① 共享盘/NAS 上一个只读导出目录（单写者，其他人只读租约靠约定）；② 私有 Git 仓库存 share 包文本（有历史、diff、权限用仓库的）；③ OpenViking `viking://resources/...` + ACL（账号内，需服务与用户管理）；④ 自研/采购带权限的托管服务。0.4 只文档化 ① ② 手工步骤。 |

### 7.4 链接分享 vs 文件导出（为什么 0.4 不做链接）

| 维度 | 文件导出（share 包 / md / TSV / HTML） | 链接受控访问（0.5+） |
|---|---|---|
| 需要服务端 | 否 | 是（托管、鉴权、存储、域名/TLS 或内网地址） |
| 撤销/过期 | **不能**（只能请对方删除） | 可以（token 过期、撤销、访问日志） |
| 权限粒度 | 无（拿到文件就全有） | 可做「仅查看某视频/某集合」「只读」 |
| 更新 | 重新发一份 | 链接指向最新或版本化 |
| 隐私面 | 文件被转发无法追踪 | 令牌泄露、链接被转发、服务端被攻破、日志留存 |
| 成本 | 近乎零 | 托管成本 + 合规 + 运维 + 账号体系 |
| 结论 | **0.4 的唯一形态**；说明「发出去不可撤回」 | 0.5+ 单独立项，不塞进 bili-study 0.4 |

如果要一个「像链接」的折中：把 share 包放进**用户自己的**私有网盘/OneDrive 共享文件夹、用网盘自身的链接权限（到期/密码/撤销）。这是**网盘的功能**，不是插件功能；README 可提示，但插件不生成链接、不托管内容。

### 7.5 如果要给团队（多用户）——0.5+ 才考虑的最小形态

1. **只读共享目录**：一台机器/一个账号负责导出 share 包到 NAS/SMB 共享目录（只读权限给团队）；其他人只读。无账号、无实时性；适合 5–30 人小团队。
2. **私有 Git 仓库**：share 包的文本产物（`note.md` + JSON）进私有仓库；Git 权限/审计/版本天然有；大文件不进；冲突用 merge 或重导。
3. **OpenViking resources + ACL**：若团队已用 OpenViking，把 `note.md` 导入共享目录（`viking://resources/team-knowledge/bili-study/…`），用 ACL 给 user/group `read`；个人 memories 不共享。适合「Agent 检索」场景。
4. **不做的**：插件自建账号体系/云服务/公开链接。

---

## 8. 路线：0.4 最小实现 + 分阶段

### 8.1 0.4 最小可行方案（MVP，建议范围）

**目标**：用户能安全地把知识发给一个朋友；新会话的 Agent 能一句话搜到旧笔记并读到全文；文档写清「怎么共享、不能共享什么」。

| # | 事项 | 类型 | 改动面（预估） | 验收（可测） |
|---|---|---|---|---|
| 1 | **`video_study action=search`**：跨视频检索 notes/cards/quiz/summary（可 `scope`），纯本地；返回命中片段/时间戳；不调 LLM | 工具 | `lib/search.js`（新，~120 行）+ `lib/index.js` 注册 action/参数 + 测试 | 在 2 样本库搜「认知债务」→ 命中 BV 相关 notes/卡片；搜「never gonna」→ 命中 YT；空库返回提示；无 LLM 调用（mock 计数 0）；结果 ≤ limit |
| 2 | **`show view=full`**：只读返回完整 summary/notes/cards/quiz（按 size 截断并标注）；`view=meta`（默认）兼容 0.3.0 | 工具 | `lib/index.js` show 分支（~25 行） | 对 BV 调用返回 6 章/18 卡/11 题；不改变任何文件 mtime、不写 chat、LLM 调用 0 |
| 3 | **`video_study action=export-pack`**（share profile）：现场渲染 `note.md`；写 `manifest.json`/`README.md`/`INDEX.md`；zip + `.sha256` 到 `DATA_ROOT/exports/`（或参数 `outDir`） | 工具 + 核心 | `lib/pack.js`（新，~200–250 行，复用 03）+ `lib/index.js`；无新 npm 依赖（用 Node 内置 zlib？zip 需自实现或先写目录 + 可选 zip） | 默认导出：zip 内无 transcript/chat/媒体/settings/cookies/绝对路径；含 manifest 且哈希校验通过；`notes.md` 旧稿不进包；两次导出 `contentHash` 相同 `packId` 不同；空库/部分字段缺失不崩 |
| 4 | **用户级 DSH skill**：`~/.dsh/skills/bili-study-library/SKILL.md`（模板在代码或 docs 中；按钮/首次导出询问写入；不覆盖不同内容） | 共享 | `lib/index.js`（写文件 + 只写自有目录）+ `docs/sharing.md` 模板 | 新开会话，问「我之前学过的视频里关于 TextFold 说了什么」→ 模型加载 skill → `search` → `show` 回答；不重生成 |
| 5 | **修 `notes.md`**：导出时从 JSON 现场渲染，不再可能过期；返回路径不含误导弹药；可选 `format=md` 单篇进 `exports/` | 工具修复 | `lib/index.js:184-192` + 模板复用 | 重生成后不手动 export，`notes.md` 不再被宣传为最新；或导出时总是重渲染并证 mtime 新 |
| 6 | **文档 `docs/sharing.md`**：3 个场景的 step-by-step（给自己/给朋友/给 Agent）；share 包字段表；不要做清单 | 文档 | `README.md` 链接 + docs | 按文档可在 5 分钟内把包发给同事并让对方打开 `INDEX.md` |
| 7 | **隐私测试**：假 cookie/secret 夹具 + 路径扫描断言 + `includeTranscript/includeChat=false` 默认断言 + zip slip 测试 | 测试 | 使用 Node 内置测试或以脚本形式（0.3.0 无 test 框架，建议 Node `node:test`） | 所有硬拒绝项 0 命中 |

**工作量估计**：2.5–3.5 人日（1 人；不含 03 的 backup pack、WebDAV、设置 UI 大改）。**明确不在 0.4**：任何云/链接/账号/权限；MCP server；Notion/Readwise/AnkiConnect 直连；PDF；Obsidian 专用插件；向量检索；`import-pack` 的 library 回导（0.4.1 的 shared 只读区）。

**建议实现顺序**：`search` + `show view=full`（让 Agent 先用起来，改动最小）→ `export-pack`（核心交付）→ skill 模板/写入 → 文档与测试。若时间只够做一件：**export-pack**（它直接回答「怎么共享」）；若做两件：加 `search`（它让另一个 Agent 真正能用）。

**不引入依赖**：zip 读写优先复用 03 的方案（若无第三方库，可用 `zlib.deflateRawSync` 自写最简 ZIP writer/reader，或 0.4 先只输出目录 + 文档说明用系统 zip；但「一个 zip 发给朋友」是体验核心，建议实现最简 zip writer，测试含中文文件名 UTF-8 flag）。

### 8.2 分阶段路线总表

| 阶段 | 内容 | 依赖 | 出口标准 |
|---|---|---|---|
| **0（现在，0.3.0）** | 文档化的手工共享：导出 `notes.md` 手工发（提示含逐字稿）；手工建 `~/.dsh/skills/bili-study-library/SKILL.md`（按 §5.4 模板）；手工把 share 内容拷进 vault。**不推荐**手发 library 整个目录或 notes.md | 无 | 用户按 README/skill 模板能手动做到；文档如实说风险 |
| **0.4.0 P0** | `search`、`show view=full`、`export-pack`（share profile，含 README/INDEX/manifest）、修 `notes.md` 过期、用户级 skill 生成/文档、隐私与安全测试 | 02 schema；03 `lib/pack.js`（或合并实现） | §8.1 验收 1–7 |
| **0.4.1 P1** | 单篇 `export format=md/html`；Anki TSV；`import-pack`（解到 `shared/` 只读区，不写 library；校验+冲突提示）；从 share 包导入到 workspace 的说明；可选 Obsidian vault 目标目录 | 0.4.0 | 一个 zip 在同事机器上：手工/自动导入后可 `search`；Anki 导入 18 张卡成功；HTML 单文件离线打开 |
| **0.5 P2** | MCP server（stdio / Streamable HTTP；暴露 `search`/`show` 只读，不暴露生成/删除）；OpenViking resources 桥（显式 opt-in，上传定稿 note.md）；Notion API / Readwise / AnkiConnect 适配（各自 token 进 DSH credentials）；本地全文索引（SQLite FTS5，仅本机，不进包） | 0.4.1；用户验证需求；OpenViking 服务修复（当前 401/MCP 断） | MCP 客户端能 list/search/read；OpenViking 语义检索可得；外部工具幂等/去重 |
| **0.5+ 之后** | 链接分享 / 权限 / 多用户协作 / 团队库；公开只读页；移动端；E2E 加密 | 独立产品决策、托管、法务 | 不预设时间；未立项前不承诺 |

**为什么这个顺序**：`search`+`show` 是「Agent 能不能用」的分水岭且成本低；`export-pack` 是「人能不能用」的分水岭且是其它一切（共享/同步/外部工具）的载体；skill 是让 Agent 从「能被调用」变成「会被想到」的最低成本方式；MCP/OpenViking/外部 API 是加分项，依赖外部系统稳定性与凭据管理，放后面。**先文件，后服务；先只读，后写入。**

### 8.3 0.4 的「不做清单」（防止范围漂移）

- 不做账号、登录、组织、权限、可撤销链接、云端托管。
- 不做实时同步、双向合并、自动冲突解决（见 03）。
- 不做 MCP server、OpenViking 写入、Notion/Readwise/AnkiConnect 直连。
- 不做 PDF 生成（用 HTML + 浏览器打印）；不做 `.apkg`；不做 cloze。
- 不把 `transcript`/`chat` 变成默认导出；不默认包含媒体；不默认输入 Cloud 路径。
- 不修改 0.3.0 工具语义（`summary/notes/cards/quiz` 仍是生成）；`show` 默认 view 保持 meta。

---

## 9. 风险、未知与待验证

| # | 风险 / 未知 | 影响 | 缓解 / 下一步验证 |
|---|---|---|---|
| R1 | 用户把 share 包（即使不含逐字稿）公开分发 | 衍生内容版权、AI 错误被当原作者观点 | README 固定声明 + `rights` 字段 + UI 确认；文档写「个人学习/亲友」；不提供公开链接 |
| R2 | 用户勾选 `includeTranscript=true` 并把包公开 | 全文版权/隐私 | 勾选后二次确认文案；README 在 `includes.transcript=true` 时顶部警示；包文件名加 `-with-transcript` 后缀（建议） |
| R3 | 投影漏字段（未来新增 `meta.x` 或 `notes` 字段带路径/账号） | 静默泄露 | **重建对象**而非 spread 后删字段；敏感扫描 + 测试夹具；02 schema 给每个字段标 `sensitivity` |
| R4 | 旧 `notes.md` 或手工拼包被当 share 包 | 泄露逐字稿/旧内容 | 0.4 文档明确「不要手发 notes.md」；导出时现场渲染；verify 读 `profile=share` |
| R5 | `search` 中文分词粗糙（2 字切分）、无同义词 | 搜不到/误命中 | 0.4 接受：返回命中片段让 Agent 判断；测试典型查询；0.5 可上 FTS5/向量 |
| R6 | DSH skill 不保证被加载（模型没注意 description）/ 与用户自建同名 skill 冲突 | 自动想起失败 | description 写好触发词；安装时检查同名并 diff；文档给手动调用方式「用 video_study action=search…」 |
| R7 | `~/.dsh/skills` 的路径/发现规则随 DSH 版本变化 | skill 不生效 | 以 DSH 官方子系统文档（2026-12 版）为准；安装后请用户开新会话验证；文档给出「找不到 skill 怎么办」 |
| R8 | OpenViking 上传导致数据离开本机、服务不稳定（当前 `/resources` 空、MCP 断、待处理 1294 条、日志 401） | 失败/隐私 | 0.5+ 且显式 opt-in；每次上传用户确认；本地永为真相源；先修服务 |
| R9 | 第三方 API 变更（Notion markdown 版本 2026-12-01 v2 切换、Readwise 版本、AnkiConnect v1 迁移） | 适配失效 | 0.4 不直连；0.5 适配时 pin API 版本、写契约测试 |
| R10 | zip 实现自写有 bug（中文文件名、zip slip、zip bomb） | 损坏/安全 | 用已知测试向量；限制条目数/单文件/总解压大小；拒绝绝对路径/`..`/符号链接；不熟就直接使用目录 + 系统 zip 并标为「实验」 |
| R11 | `evidence[].quote` 与「值得记住的说法」到底算不算逐字稿（版权归类未定） | 默认包边界争议 | 02 明确归类；`--no-quotes` 严格模式放 0.4.1 |
| R12 | 未实测：share 包在新机器/新会话被 Agent 读取的效果、DSH skill 自动加载的实际触发率 | 设计假设未验 | 0.4 实现后做一次「新会话 + 同事机器」验收；记录触发成功/失败案例 |
| R13 | 0.3.0 无测试框架/无 git（审计结论），新增 pack/search 回归风险 | 质量 | 用 Node 内置 `node:test`；对两个真实样本做 golden 断言；保持 `search`/`show` 不改库文件（mtime 断言） |

---

## 10. 附录

### 10.1 关键事实的源码/实测定位（便于复核）

| 结论 | 位置 |
|---|---|
| 数据根 `BILI_STUDY_HOME` / `~/.dsh/bili-study` | `lib/store.js:6-7` |
| `listVideos` / `summaryOf` 字段 | `lib/store.js:37-60` |
| `getVideo` 只取 meta/transcript/summary/notes/cards | `lib/store.js:62-71` |
| 工具定义 action 列表（无 search/export-pack/show view） | `lib/index.js:284-302` |
| `list` / `show`（summary 前 800 字）/ `ask` / `export` 输出 | `lib/index.js:311-332` |
| `notes/cards/quiz/summary` 重新生成并覆盖 | `lib/index.js:338-346`，`103-148` |
| `opExport` 写 `library/<id>/notes.md` | `lib/index.js:184-192` |
| `renderNotesMarkdown` 含原文全文 | `lib/analyze.js:302-325`（原文在 `323-324`） |
| `rankSegments`/`tokenize`（0.4 search 可复用） | `lib/analyze.js:264-288` |
| 时间戳链接 `openAt`（`?t=` / `&t=`） | `client/client.js:148` |
| 插件只注册 tools/webServer，无 prompt hook | `lib/index.js:601-629` |
| HTTP `/library` 与 `/video`（无鉴权，含全量数据） | `lib/index.js:428-434` |
| `exports/*.json` 写入点 | `lib/index.js:583` |
| 本机样本数值 | §2.1（2026-12-20 实读；03 §9.1 记录 16:49 有同轮其他任务写入微变，不影响结论） |
| OpenViking 安装/端点 | profile `package.json` bundles；`~/.openviking/ovcli.conf`（不展示 api_key）；root 200；03 §6 深层探测 |

### 10.2 参考资料（均为 2026-12-20 访问）

- DSH Skills 子系统（本地发现根、名称规则、watcher）：[deepseek-harness docs · Skills](https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/skills.md)
- OpenViking · DeepSeek Harness 集成（插件、MCP、recall/capture）：[docs.openviking.ai · DeepSeek Harness](https://docs.openviking.ai/en/agents/dsh)
- OpenViking · Resources（`add_resource`、目录组织、可见范围）：[docs.openviking.ai · Resources](https://docs.openviking.ai/en/features/resources)
- OpenViking · Access Control（`viking://resources/` ACL、个人 memory 不共享、发布 curated 文档）：[docs.openviking.ai · Access Control](https://docs.openviking.ai/en/features/access-control)
- OpenViking · OVPack（归档/迁移、明文 zip、sha256 manifest）：[docs.openviking.ai · OVPack](https://docs.openviking.ai/en/features/ovpack)
- Anki Manual · Text Files（TSV/markdown 导入、文件头、HTML 转义）：[docs.ankiweb.net/importing/text-files](https://docs.ankiweb.net/importing/text-files.html)
- AnkiConnect（本地 HTTP API；legacy/v1，`addNotes`）：[AnkiConnect README](https://raw.githubusercontent.com/FooSoft/anki-connect/master/README.md)、[API_LEGACY](https://raw.githubusercontent.com/FooSoft/anki-connect/master/API_LEGACY.md)
- Obsidian · How Obsidian stores data（vault=本地文件夹、外部改动自动刷新）：[obsidian.md/help/data-storage](https://obsidian.md/help/data-storage)
- Notion Help · 导入数据（md/zip，桌面/网页）：[notion.com/help/import-data-into-notion](https://www.notion.com/help/import-data-into-notion)
- Notion Docs · Working with markdown content（`POST /v1/pages` markdown、`markdown_version: v2`）：[developers.notion.com](https://developers.notion.com/guides/data-apis/working-with-markdown-content)
- Readwise API（`POST https://readwise.io/api/v2/highlights/`、字段、去重、`time_offset`）：[readwise.io/api_deets](https://readwise.io/api_deets)
- NotebookLM Help · Add or discover new sources（类型与上限；本次 `support.google.com` 直连超时，数值来自搜索摘要的官方页）：[support.google.com/notebooklm/answer/16215270](https://support.google.com/notebooklm/answer/16215270)
- MCP transports 规范（stdio / Streamable HTTP）：[modelcontextprotocol.io · transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)（本次直连超时，仅作名词引用）

### 10.3 一句话回答第 9 轮四问（本文件相关的 ④；其余见 01/02/03）

- **④ 怎么共享？** 现在：本机面板 + `notes.md` + 工具 `list/show/ask/export`；**没有**跨会话自动 recall、MCP、云链接、权限。建议 0.4：share 只读包（zip + manifest，默认无逐字稿/聊天/媒体/路径）+ `search` + `show view=full` + 用户级 DSH skill。想给外部工具：解压 share 包进 Obsidian/Logseq、Anki TSV、HTML/PDF、Notion 手工导入；API 适配与 OpenViking resources 放 0.5+。
- **和 03 的关系**：03 的「知识包」是同一格式的 `backup` profile；本文的 share 包是其 `share` profile（过滤 + 只读 + 人类可读投影）。不新造第二种格式。

---

*本文档为只读调研产物；未改任何代码或配置。作者：sharing-researcher（task-7）。*

