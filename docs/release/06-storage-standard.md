# 06 · 存储标准：抽取出来的东西放哪、怎么存

> task-9 · storage-standardizer · 2026-12-20 17:45（Asia/Shanghai）
> 适用版本：dsh-bili-study **0.5.0**（package.json 0.5.0；0.5.0 尚未实现 v1 存储，本文是**决定**，不是“现状描述”）
> 范围：只定存储标准，不改产品代码 / 配置 / 数据。对象字段以 `docs/knowledge/02-knowledge-schema.md` 为准；本文与其冲突时，字段结构听 02，**落点、命名、版本、生命周期、备份单位听本文**。
> 关联：`docs/knowledge/01–04`（设计输入）、`docs/release/05-platforms.md`（平台扩展）、`07-release-checklist.md`（发布）、`08-naming.md`（改名）。

## 0. 先给决定（一页纸，不再列选项）

**一句话总纲：本地目录是唯一主库；单条视频的 `knowledge.json` 是 AI 抽取内容与逐字稿的唯一真源；用户自己的 `user-notes.md`、`user-state.json` 是另外两个独立真源；其余文件一律是兼容镜像、派生视图、缓存或快照。文本优先、媒体可删、凭据永不入包；备份/同步按“条”而不是按“文件”。**

| # | 问题 | 标准决定（0.5.x 起采用） |
|---|---|---|
| D1 | 数据根 | 唯一根，解析顺序 `BILI_STUDY_HOME` → `$DSH_HOME/bili-study` → `~/.dsh/bili-study`。不按平台、不按内容类型另起数据根；UI 中“打开数据目录/资料库”与所有读写共用这一个根。 |
| D2 | 唯一真源 | 每条视频 `library/<id>/knowledge.json`（`kind:"video-knowledge"`、`schemaVersion:1`）是**逐字稿 + AI 派生知识**的唯一真源。全库的 `library/user-state.json`（学习状态）与每条 `user-notes.md`（用户自己的话）是**独立的一等真源**，AI 重生成永远不覆盖。 |
| D3 | 0.4.0/0.5.0 怎么办 | 0.5.0 代码还没写 `knowledge.json`：**现状事实上的真源仍是旧的 8 个文件**。本标准是迁移目标：在迁移器 + 校验器落地前，不得再添第三种来源；新功能只能写现有文件；落地时先“只读迁移/双写”，再切真源（§5）。**不能对外宣称 knowledge.json 已上线。** |
| D4 | 媒体放哪 | 媒体不进 knowledge.json 本体；**留在记录根目录**，v1 不搬到 `assets/`：`audio.m4a`、`video.mp4`、`cover.webp`（YouTube/通用站）；B 站分轨 `video.m4s` 是中间物。特殊源可为 `audio.webm/opus/mp3`，但必须登记在 `materials.assets[]`。路径一律相对记录目录、POSIX 斜杠。 |
| D5 | 用户自己的笔记 | `library/<id>/user-notes.md`，独立真源，AI 永不写、导出永不覆盖；知识包里默认不带。对 AI 产物的修改/重生成前旧版放 `revisions/`，并在 `provenance.humanEdited=true` 记账。 |
| D6 | 学习状态 | `library/user-state.json`：收藏、已看、最后位置、复习排程、答题结果等，**不进 knowledge.json**。现状 `meta.favorite / studiedAt` 是旧位置，迁移时并入 user-state，`meta` 只做兼容投影。 |
| D7 | 索引 | `library/index.json` 只是可重建的列表目录，**不是真源**；删了必须能从各 `knowledge.json` 重建。0.5.0 的 `searchLibrary` 现场扫库，没有索引，也不需要为了搜而造第二套数据。 |
| D8 | 缓存与临时 | 统一 `<DATA_ROOT>/cache/tmp/`（清理时只清这里 + 旧根的 `.yt-*` / `.qr-render.json`）。不在 `library/<id>/` 长留 `.asr.json`、`audio.wav`、`.yt-*`；崩溃残留可清、可重建、永不备份、永不进包。 |
| D9 | 导出 | `exports/` 永远不是真源，可整目录删。目标是 `exports/packs/<packId>/`（不可变知识包，先目录、外发再 zip + .sha256）与 `exports/snapshots/<id>-<action>.json`（任务结果副本）。现有 `exports/knowledge-pack-<stamp>/` 是 share profile 的旧布局，保留读到 0.6。 |
| D10 | 配置与凭据 | `settings.json`（schema 2，含 B 站 cookie）和 `youtube-cookies.txt` 只在数据根；不进 `library/`、不进包、不进 git、不进日志、不进错误文案。Cookie 只本机、0600；**不迁进 user-state 或 knowledge**。 |
| D11 | 备份 / 同步单位 | 单位是**一条视频的 bundle**（knowledge.json + user-notes.md + 可选媒体 + 该条的 transcript/reviews 引用）+ 全库状态（user-state、collections、concepts、topics）。默认**只带文本**；不按单文件同步。同一时刻只允许一个写者；冲突保留双方，绝不自动覆盖。 |
| D12 | 保留 / 清理 | 知识、逐字稿、用户笔记、学习状态**永不自动删**。清缓存不动知识；删媒体 ≠ 删知识（只删 assets 条目）；删除进 `trash/<id>/` 默认 30 天；包保留最近 10 个；任务快照 30 天；模型/venv 可重建、显式清理。 |
| D13 | 版本 | 四套名字分开：插件版本（package.json，语义化 0.5.0）；设置 `schema:2`；每个对象自己的整数 `schemaVersion:1`（knowledge / index / user-state / collection / concept / pack / backup manifest）；内容版本（`revision` + 各 sha256/packId）。**没有全局 storageVersion**；破坏性变更才把对应 `schemaVersion` +1。 |
| D14 | 改名 / 品牌 | 存储身份 ≠ 品牌名。`id`、目录、`BILI_STUDY_HOME`、数据根默认路径**不随改名动**；改名文档里的新名只影响包名、显示名、文档。若未来换环境变量名，旧名继续读且优先，数据不自动搬家。 |

**为什么是 knowledge.json 而不是继续 8 个文件**：8 个文件会把“来源元数据 / 原文 / AI 产物 / 用户状态 / 产物完成度缓存”混在每个文件里；现有实测已出现 `meta.summary` 与 `summary.json` 漂移、`notes.md` 过期、`meta.files` 绝对路径、quiz/chat 不更新 updatedAt。一个带 schemaVersion 的单条对象 + 三个独立真源 + 可重建视图，才能同时满足校验、原子提交、迁移和共享。代价是要写迁移器与双写窗口——这比长期维护多真源便宜，因此是决定，不是备选。

---

## 1. 现状证据（0.5.0，2026-12-20 17:30–17:37 快照）

### 1.1 实际目录与体积

```text
C:/Users/<user>/.dsh/bili-study/            ← DATA_ROOT（BILI_STUDY_HOME 未设；DSH_HOME 默认 ~/.dsh）
├─ settings.json          707 B             ← schema:2，含 bili.cookie（不读值）、youtube.*、transcribe.*
├─ library/               22 files, 49,581,366 B = 47.28 MiB（2 条）
│  ├─ BV1JHJD6fEU8-p1/    11 files
│  │    text: meta/transcript/summary/notes/cards/quiz/chat.json + notes.md
│  │    media: audio.m4a 4,050,155 B；video.m4s 3,867,495 B；video.mp4 8,114,080 B
│  └─ yt-dQw4w9WgXcQ/     11 files
│       text: 同上 8 个 + 媒体；media: audio.m4a 3,447,032 B；video.mp4 29,969,207 B；cover.webp 28,620 B
├─ models/                5 files, 486,212,387 B = 463.69 MiB
├─ venv/                  4,751 files, 305,125,865 B = 290.99 MiB
├─ bin/                   空
└─ exports/               14 files, 77,036 B
     └─ knowledge-pack-2026-12-20T08-58-26-688Z/  ← manifest.json、README.md、videos/<id>/{meta,notes,cards,quiz,summary.md/notes.md}
```

实测：library 里 **16 个文本文件合计约 104.8 KB（0.21%），6 个媒体文件 49,476,589 B（99.79%）**。模型 + venv 是机器相关的可重建运行时（约 755 MiB）；整根目录含 `settings.json` 与 cookie 时**绝不可整体作为“知识备份/共享包”**。数字为快照，随安装/样本变化；方法见 §10。

单条记录当前文件：`meta.json / transcript.json / summary.json / notes.json / cards.json / quiz.json / chat.json / notes.md` + 媒体。`meta.tags / favorite` 只在新写入的样本出现（YouTube 有，B 站无），缺省必须按空兼容。没有 `knowledge.json`、`index.json`、`user-state.json`、`collections/`、`concepts/`、`trash/`、`backups/`、`tombstones.json`（实测均不存在）。

### 1.2 源码证据（0.5.0 行号）

| 事实 | 位置 | 说明 |
|---|---|---|
| 唯一数据根与库 | `lib/store.js:6-7` | `BILI_STUDY_HOME` → `DSH_HOME` → `~/.dsh`；`LIB_DIR = DATA_ROOT/library` |
| id 清洗 与记录目录 | `lib/store.js:13-19` | `safeId` 把非 `[A-Za-z0-9_-]` 替成 `_`、截断 80；`videoDir = LIB_DIR/safeId(id)` |
| 原子写 | `lib/store.js:25-35` | 同目录 `.tmp` → `rename`；**只包 JSON，不含 fsync、无跨文件事务** |
| 列表与读 | `lib/store.js:37-73` | `listVideos` 只读 `meta.json`；`getVideo` 读 meta/transcript/summary/notes/cards；quiz/chat 在 `lib/index.js:166-173` 另读；**无 schemaVersion 分支** |
| 设置与迁移 | `lib/index.js:26,33-50,62-74` | `settings.json` schema 2；v1 扁平读时迁移；首次保存备份 `.bak-v1`（:69）；`chmod 0600`（:71） |
| 分文件写入 | `lib/index.js:105-149` | summary/notes/cards/quiz 各自写自己的 JSON 再改 `meta`；不是一条事务；quiz 不更新 meta |
| 导出 notes.md | `lib/index.js:186-194` | 直接 `fs.writeFile(dir/notes.md)`；生成后不会自动重算 |
| 删除 | `lib/index.js:196-207` | `fs.rm(dir, recursive)` 硬删 + 尽力删 `exports/<id>-*`；**无 trash、无 tombstone** |
| 存储统计 | `lib/index.js:225-251` | 只统计 library/models/venv/exports/bin；`layout` 硬编码字符串（:249）；无 cache/backups/index |
| 临时清理 | `lib/index.js:519-532` | 只清根下 `.yt-test`、`.qr-render.json`、`.yt-tmp-*`；有运行中 job 时直接拒绝清理 |
| 任务快照 | `lib/index.js:640` | `exports/<id或latest>-<action>.json`，是返回体副本（可能含 `meta.files` 绝对路径），非真源 |
| 知识包 | `lib/knowledge.js:59-91` | 输出 `exports/knowledge-pack-<UTC>`（:63）；manifest 是旧串 `schema:"dsh-bili-study/knowledge-pack@1"`（:65），`profile:"share"`、`items[]`；删投影 `files`、删本机 `cover`（:73-76）；**无逐文件 sha256、无 zip、无导入、只有 share** |
| 包内 notes.md | `lib/knowledge.js:84-85` | 读 library 的 `notes.md` 后按 `## 五、原文` 截断，**不是从最新的 notes/summary 现场渲染**；注释说“fresh”，实际不 fresh |
| tags/favorite | `lib/index.js:466-477`；`lib/store.js:51-62` | 写进 `meta.tags/collections/favorite`；无独立 user-state |
| 媒体命名 | `lib/pipeline.js:195-197`（B 站）、`:363-371`（YT/通用） | `audio.m4a|audio.webm|audio.mp3|audio.opus`、`video.mp4`、`video.m4s`；`cover.webp` 由 `lib/youtube.js:166-177` |
| 临时介质 | `lib/pipeline.js:164-167,327-330,263` | `audio.wav`、`.asr.json` 写在**记录目录**；`.yt-tmp-<vid>` 写在数据根（:263） |
| 平台 id | `lib/youtube.js:29-38`；`lib/platforms.js` | 通用站目录 id `web-<host>-<hash8>`（URL 路径 FNV hash）；`platform="generic"`；目录仍走 `safeId` |
| 路径回退硬编码 | `lib/pipeline.js:15-35` | `defaultPython` / `findFfmpeg` 回退到 `homedir()/.dsh/bili-study`，**不跟随 `BILI_STUDY_HOME`**；设了自定义根时可能找错运行时（标准缺口，需修） |

### 1.3 已确认的具体缺陷（迁移验收要复现）

| 编号 | 缺陷 | 实测 / 依据 |
|---|---|---|
| F1 | 无任何 schemaVersion、无 revision、无模型/prompt/输入哈希、无 provenance；「知识、状态、缓存」混在 meta 里 | 对照 02 §1.1；`grep schemaVersion lib/*.js` 零命中 |
| F2 | `meta.files`、YouTube `meta.cover` 是绝对路径（如 `C:/Users/.../library/<id>/audio.m4a`） | 实读两个 meta；知识包只做投影删除（`knowledge.js:73-76`），**库内原文件仍是绝对路径** |
| F3 | 多文件写入无事务、meta 是“完成度缓存” | `index.js:105-149`；`meta.summary.createdAt` 与 `summary.json` 可不同步；quiz/chat 不更新 meta.updatedAt |
| F4 | `notes.md` 过期，知识包把它当权威复制 | B 站 notes.md mtime 14:30:29 vs notes.json 15:20:37；YouTube 15:18:08 vs 15:23:36。两者 H1 仍是旧标题（notes.json 已是 `TextFold：可折叠文本阅读工具` / `Rick Astley 经典歌曲…`）。**当前包内 notes.md 的 H1 与 library 相同、仍为旧标题**，只是删掉了 `## 五、原文` 一节 |
| F5 | 知识包没有完整性校验、没有导入/恢复、没有 backup profile；`notes.md` 只靠字符串截断剔逐字稿 | `knowledge.js:59-91`；manifest 无 `files[].sha256`；`exports/` 只有该目录 |
| F6 | 默认包之外没有索引/回收站/删除日志；删除即硬删 | `index.js:196-207`；数据根看不到 trash/tombstones |
| F7 | 临时物散落在数据根与记录目录；清理白名单不包含记录内残留 | `pipeline.js:164,167,327,330,263`；`index.js:519-532`；崩溃时 `audio.wav`/`.asr.json` 可能留档 |
| F8 | 旧记录无 tags/favorite 字段；`collections` 只是 meta 的字符串列表，没有合辑实体 | B 站 meta 无 `tags`；`store.js:58-59` 用兜底，读取不会崩，但迁移要写空值 |
| F9 | share 包把 metadata 非白名单字段带出（`meta.desc` 原样，YouTube 样本含整段歌词/推广链接）；`notes.json` 等仍是旧文件形状 | `knowledge.js:73-76` 只删 `files` 和本机 cover；`meta.desc` 未裁剪 |

---

## 2. 标准目录（v1 目标；0.5.x 迁移窗口结束后以此为准）

```text
<DATA_ROOT>/
├─ settings.json                   # 配置（schema:2）；唯一允许放 cookie 的文件（另有 youtube-cookies.txt）
├─ youtube-cookies.txt             # 可选，用户导入的 YouTube 凭据副本；只本机
├─ tombstones.json                 # 删除日志（同步/恢复判定用）；非内容真源，不覆盖 live 记录
├─ library/
│  ├─ index.json                   # 派生列表索引（可重建，不是真源）
│  ├─ user-state.json              # ★ 用户学习状态（收藏/已看/复习/答题）全库一份
│  ├─ topics.json                  # 受控主题词表（全库）
│  ├─ concepts/<conceptId>.json    # 跨视频概念实体（全库；c_<slug>）
│  ├─ collections/<collectionId>.json  # 主题合辑（全库；只引用 videoIds）
│  ├─ trash/<id>/                  # 软删记录（含 knowledge + user-notes；默认 30 天）
│  └─ <id>/                        # ★ 一条视频 = 一个记录 = 备份/校验单位
│     ├─ knowledge.json            # ★ 唯一真源：来源、逐字稿、AI 知识、溯源、生命周期（schemaVersion 1）
│     ├─ user-notes.md             # ★ 用户自己的笔记（可选，独立真源）
│     ├─ revisions/<UTC>-<name>.json  # 人工修改/被覆盖的旧版（只增不改；可选）
│     ├─ notes.md                  # 派生阅读稿（由 knowledge 生成；不是真源；不直接手改）
│     ├─ meta.json                 # 兼容镜像（列表摘要；由 knowledge 派生，0.6 前只读）
│     ├─ transcript.json           # 兼容镜像（0.5 客户端读；由 knowledge.materials.transcript 派生）
│     ├─ summary.json              # 兼容镜像（.knowledge.summary）
│     ├─ notes.json                # 兼容镜像（.knowledge.notes）
│     ├─ cards.json                # 兼容镜像（.knowledge.flashcards.items）
│     ├─ quiz.json                 # 兼容镜像（.knowledge.quiz.items）
│     ├─ chat.json                 # 兼容镜像（.knowledge.qa.items；最后 100 条）
│     ├─ audio.m4a  video.mp4  cover.webp   # 媒体（v1 不搬家；可删可重建，不进知识包）
│     └─ audio.webm|opus|mp3 / video.m4s    # 仅特殊源/分轨中间物；登记 assets、retention=cleanup
├─ exports/
│  ├─ packs/<packId>/              # 不可变知识包（share/backup）；导出快照，不是真源
│  │   ├─ manifest.json
│  │   ├─ README.md  INDEX.md
│  │   └─ videos/<id>/...
│  └─ snapshots/<id>-<action>.json # 0.5 任务结果副本的规范位置；30 天
├─ backups/<UTC>/                  # 迁移/手工完整备份（只由用户或迁移器创建；不进包）
├─ cache/
│  ├─ tmp/                         # 所有临时文件：.asr.json、audio.wav、.yt-tmp-*、.yt-test、.qr-render.json ...
│  └─ locks/                       # 每记录写锁（临时、可重建）
├─ models/  venv/  bin/            # 机器相关运行时/模型：可重建，永不备份、永不进包
└─ (可选) logs/                    # 仅排障日志；不含凭据/正文；默认不建
```

**不放进 library 的**：`settings.json`、`youtube-cookies.txt`、`models/`、`venv/`、`bin/`、`cache/`、`exports/`、`backups/`。**不进知识包/备份的**：凭据、运行时、缓存、索引、快照、`exports/` 自身。**媒体不搬进 `assets/`**：v1 约定文件名在记录根，`materials.assets[].path` 写相对路径（如 `audio.m4a`）；等 v2 真要搬家时再一次性迁移，0.5.x 不折腾。

### 2.1 每类内容放哪、叫什么、谁是真源

| 类别 | 落点 / 文件名 | 真源？ | 命名与形态 | 保留 / 备份 | share 包 |
|---|---|---|---|---|---|
| 来源身份、版权、统计、来源 URL | `knowledge.json` → `source` | 是 | 字段名按 02；时间 ISO 8601 UTC；时长**秒**（不是 mm:ss） | 永久；文本备份 | 只投影白名单到 `meta.json` |
| 原始媒体（音/视频/封面） | `<id>/audio.m4a`、`video.mp4`、`cover.webp` | 原始素材，非知识 | 文件名固定、小写扩展名；**不加 hash 到文件名**，hash 在 assets | 不自动删；`keepMedia` 只在采集时生效；媒体默认不进备份 | **永不** |
| 逐字稿 / 字幕 | `knowledge.json` → `materials.transcript`；兼容镜像 `transcript.json` | 是 | segments 秒数、段 id `s1...`；来源/引擎/语言/字数按 02 | 永久；文本备份 | 默认**不含**；显式 `includeTranscript=true` 才带 `transcript.json` |
| AI 总结 | `knowledge.json` → `knowledge.summary`；兼容 `summary.json` | 是 | Markdown text + provenance；独立 `summary.md` 在库内**不建**（包内可派生） | 永久；文本备份 | 是（`note.md` / 可选 JSON） |
| AI 笔记（章节/要点/概念/公式/tips） | `knowledge.json` → `knowledge.notes`；兼容 `notes.json` | 是 | 结构化；每个 evidence 有秒数与 quote | 永久；文本备份 | 是 |
| 闪卡 / 自测 | `knowledge.json` → `knowledge.flashcards` / `.quiz`；兼容 `cards.json` / `quiz.json` | 是 | 每项稳定 id；choice 的 options 去前缀、`{key,text}` | 永久；文本备份 | 是 |
| 追问问答 | `knowledge.json` → `knowledge.qa`；兼容 `chat.json`（限 100 条） | 是 | 提问/回答/citations/retrieved；citations ≠ retrieved | 永久；文本备份 | 默认不含；显式 `includeChat` 才带 `chat.json` |
| 用户自己的笔记 / 批注 | `<id>/user-notes.md` | **是（独立）** | UTF-8 Markdown；AI 只读、不覆盖；没有任何自动改写 | 永久；文本备份 | 默认不含（除非用户明确带） |
| 人工修改 AI 产物 | 最新值在 `knowledge.json`（`provenance.humanEdited`）；旧值在 `<id>/revisions/<UTC>-<name>.json` | 最新值是；revisions 是审计 | 文件名 UTC + 产物名；只增不改 | 永久（最近 20 个/产物，后续可归档） | 只带最终值；不带 revisions |
| 标签 | `knowledge.json#tags`（人工）/ `autoTags`（AI 建议） | 是 | 人工 tags AI 不覆盖；≤30 个、单 ≤40 字 | 永久 | 是（`meta.json#tags`） |
| 收藏 / 已看 / 复习 / 答题 / 置顶 | `library/user-state.json` | **是（独立）** | 全库一份；按 videoId / 闪卡稳定 id；不存 AI 正文 | 永久；单独文本备份 | **永不** |
| 主题合辑 | `library/collections/<collectionId>.json` | 是 | 只存 `videoIds[]` 引用，不复制内容；改名不改 id | 永久；文本备份 | 默认不带（可只渲染名称） |
| 主题词表 / 概念实体 | `library/topics.json`、`library/concepts/<id>.json` | 是（全库） | 概念 id 稳定；视频只引用 id | 永久；文本备份 | 默认不带；`note.md` 里显示 term 文本 |
| 列表索引 | `library/index.json` | 否，可重建 | 从各 `knowledge.json` 扫描生成；带 `knowledgeSha256` | 不备份；丢了重建 | 永不 |
| 阅读稿 `notes.md` | `<id>/notes.md` | 否，派生视图 | 由 knowledge 现场生成；写 `derived.notesMd{path,sha256,generatedAt,inputs}`；旧则标 `NOTES_MD_STALE` | 不备份；重建；**不直接手改**（要改去 user-notes.md 或改知识项） | **不直接打包 notes.md**，用 `note.md` 现场渲染 |
| 知识包 | `exports/packs/<packId>/`（外发再 zip + sha256 边车） | 否，不可变快照 | `kind:"knowledge-pack"`、`schemaVersion:1`、`profile:"share"`（backup 另论）；manifest 列相对路径 + 字节 + sha256 | 不是备份；默认留 10 个 | 它就是 share 包（§8） |
| 任务结果快照 | `exports/snapshots/<id>-<action>.json` | 否，可删 | 任务返回副本；可能含绝对路径，**不得转发** | 30 天；随视频删 | 永不 |
| 缓存 / 临时 | `cache/tmp/`（目标）；现根下 `.yt-*` 等（旧） | 否 | 一任务一子目录或固定名；可清 | 不备份；立即清/按需清 | 永不 |
| 删除日志 | `<DATA_ROOT>/tombstones.json` | 否（事件日志） | `{schemaVersion:1,tombstones:[{id,deletedAt}]}`；导入/同步判定用 | 随备份；不随 share | 否 |
| 回收站 | `library/trash/<id>/` | 软删状态 | 同记录结构；恢复可回 `library/<id>/` | 30 天后可彻底删；用户可恢复 | 永不 |
| 配置 / 凭据 | `settings.json`；`youtube-cookies.txt` | 配置，非知识 | schema 2；cookie 只本机、0600、不打印 | 永不进包/备份默认；用户自担手工加密备份 | **永不** |
| 模型 / venv / bin | `models/`、`venv/`、`bin/` | 否，可重建 | 机器相关；不写进 knowledge | 不备份；不随同步；显式清理 | **永不** |
| 备份 | `backups/<UTC>/` | 否，副本 | 迁移前/手工完整备份；结构同 DATA_ROOT 子集 | 保留最近 3 份；不进包 | 永不 |

### 2.2 id 与命名规则（硬约束）

1. **目录主键 `id` = `safeId(sourceId)`**：只允许 `[A-Za-z0-9_-]`，≤80 字符；当前规则：B 站 `BV<bvid>-p<page>`，YouTube `yt-<11位>`，通用站 `web-<host>-<hash8>`（`lib/youtube.js:29-38`）。**不按标题、不按作者、不按平台改目录名；改名/改标题不动 id。** id 一旦落盘终身不变（除非用户显式删库重导）。
2. `canonicalKey` 是逻辑身份（`bilibili:BV...:pN` / `youtube:<id>` / 通用站由 05 与适配器定义，建议 `generic:<host>:<id>` 形态，但**目录仍用 id，不从 canonicalKey 反推路径**）。id 与 canonicalKey 冲突时保留 id、记 warning，不自动搬家。
3. **文件名是协议，不是 UI**：`knowledge.json`、`user-notes.md`、`notes.md`、`meta.json`、`transcript.json`、`summary.json`、`notes.json`、`cards.json`、`quiz.json`、`chat.json`、`audio.m4a`、`video.mp4`、`video.m4s`、`cover.webp` 全部小写固定；不按平台分目录、不按内容阶段分目录。新平台新增的是 **adapter id**，不是新目录层。
4. 时间戳：文件里 ISO 8601 UTC（`2026-12-20T09:31:56.548Z`）；时长/时间点一律**秒数 number**，`mm:ss` 只在展示层由 `clock()` 生成。不要用本地时间字符串做文件名——只有 packId / revisions / backups 用 UTC 紧凑时间。
5. 新平台 / 新来源只改 `platform`/`source.extractor` 等字段和 adapter；**不新增顶层目录**。媒体扩展名白名单之外的格式必须写入 `assets[].path` 并说明，`assets[]` 是媒体清点与清理的唯一依据。
6. 不存用户删除历史之外的东西在文件名；不加 `.bak`、不加版本号副本到 canonical 文件名（版本在 revision/provenance 与 revisions/ 里）。临时文件统一 `cache/tmp/`，**不写进 library**。

---

## 3. 路径与可移植性（硬约束）

- 物化知识（`knowledge.json` 内所有 path）和包内所有引用**一律相对**：相对记录目录（`audio.m4a`、`revisions/2026-...json`）或相对包根（`videos/<id>/note.md`）；用 `/` 分隔；**禁止**盘符（`C:`）、开头 `/`、`..`、`~`、UNC、file://、绝对路径、带签名的 CDN URL。
- 绝对路径只允许存在于**本机运行期**：`/storage` 返回、UI 展示、`exports/snapshots/` 任务副本；**不得写入 `knowledge.json`、`user-notes.md`、`notes.md`、share/backup 包、日志/错误消息**。旧 `meta.files` / `meta.cover` 绝对路径在迁移时由 `materials.assets[]` 取代；读旧数据时只做展示，绝不再写回绝对路径（`lib/knowledge.js:73-76` 的投影做法只算止血，迁移必须改库内源）。
- 目录访问统一走 `store.videoDir / safeId`；做任何删除/移动前用 `path.resolve` + `path.relative(LIB_DIR, target)` 判断“不是以 `..` 开头且非绝对”，不要用裸 `startsWith(LIB_DIR)`（`library2` 前缀问题）。
- 不跟随符号链接；不把目录同步工具制造的冲突副本（`xxx (1)`、`*conflict*`）当记录读；发现即移入 `trash/` 并报错。库目录假设大小写敏感（id 全 ASCII，避免大小写重复）。
- 环境依赖路径：`BILI_STUDY_HOME` 覆盖根；**运行时查找（python/ffmpeg）必须以解析后的 DATA_ROOT 为先**（`lib/pipeline.js:15-35` 现有 `homedir()/.dsh/bili-study` 回退不随覆盖根，是待修缺陷）。`BILI_STUDY_PYTHON`/`BILI_STUDY_FFMPEG` 只做显式外部覆盖。
- 换机器：把文本包导入后，`id`、`knowledge.json` 内相对路径不变即可用；媒体可重新下载（按 source），`assets[]` 无文件时降级为“无媒体”而非报错；**不复制本机绝对路径**。数据根位置可变（换路径只改 env），记录内部结构不变。

---

## 4. 写入规则与一致性

### 4.1 原子写

- 复用 `store.atomicWrite` 的“同目录 tmp → rename”思路，但标准要求：`tmp` 与目标同目录、名字 `<file>.tmp-<pid>-<rand>`；写完 `fsync` 文件（能则做）再 rename；rename 失败保留旧文件；启动/清理只扫并清 `*.tmp-*`，**不把 tmp 当数据**。Windows 上 rename 失败（文件被占用）重试 2 次，仍失败则报错并保留旧值。
- 读取必须容忍损坏：JSON parse 失败 → 不静默覆盖；原文改名 `<file>.corrupt-<UTC>`，回退到上一可用来源并记 `lifecycle.review.reasons`（`FELL_BACK_TO_LEGACY` 等）。**永不把异常当空数组然后回写**（当前 `readJson` 的 catch 返回 fallback 是 0.5 缺陷；新写路径不能沿用）。
- 一条记录的所有真源写入是“单条事务”：先拿 `cache/locks/<id>.lock`（独占创建，超时提示“该视频正在生成”），再读旧 knowledge → 由纯函数改新对象 → 校验 → 写 tmp → rename → 派生镜像（best effort）→ 更新 index（best effort）→ 释放锁。**同一视频不得两个 job 并发写**。
- 部分失败：不留下“半条 knowledge”；新产物已写入但 derived/notes.md 没更新 → 标 stale（`derived.notesMd.sha256` 不匹配 → `NOTES_MD_STALE`），不是丢数据。旧版保留在 `revisions/` 或 `*.bak-<UTC>`。
- 跨条一致性（如删除视频）不在单事务内：用 tombstone + 幂等修复（移除 collection 引用、重建 index）分批完成，失败可重试。

### 4.2 提交顺序（迁移后写路径）

1. 获取 per-record 锁。
2. 读 `knowledge.json`（缺失/损坏 → 走迁移读取或从 legacy 重建；见 §5）。
3. 修改 `knowledge` 对象（新增只改授权字段）；`revision += 1`、`updatedAt = now`、重算 `provenance.inputs[].sha256`。
4. `validateKnowledge` L0 通过才写；L1 warning 进 `lifecycle.review`。失败 → 不落盘，返回可读错误。
5. 原子写 `knowledge.json`（写入成功后它才是最新真源）。
6. 双写窗口内：由 knowledge **派生**写 `meta/transcript/summary/notes/cards/quiz/chat.json`；旧数据里不需要全文复制的字段按 02 映射。**方向只能是 knowledge → legacy，不能反向改写**。
7. `notes.md`：产物变了要么立即重渲染并记 `derived.notesMd`，要么只标 stale；**禁止让旧 notes.md 被当作最新**（可延迟渲染，但必须可检测）。
8. 更新 `index.json`（失败不影响知识；下次扫描修复）；index 记 `knowledgeSha256`。
9. 释放锁。

### 4.3 人工编辑（不静默覆盖）

- 用户对 tags/summary/notes/cards/quiz 的修改，最终值写进 `knowledge.json`，并置对应 `provenance.humanEdited=true`、`editedAt`、`editNote`（02 §7.2）。
- 重新生成遇到 `humanEdited=true`：**默认拒绝覆盖**；必须显式确认；覆盖前把旧产物完整存 `revisions/<UTC>-<artifact>.json`，并在新 provenance 记 `inputs` 引用旧产物/或 audit。
- 用户自由书写：只写 `user-notes.md`；不合并进 AI 字段，不被任何生成任务重写/删除。UI 若要“一键纳入 AI 笔记”必须让用户确认并作为一次人工编辑。
- 标签/主题冲突：AI 只写 `autoTags` / suggestedTopics；人工 tags/topics 不被覆盖。
- `user-state.json` 只由学习动作（收藏、看、复习评分、答题）改；重新生成知识不清空。删除闪卡/题时按稳定 id 保留或标 orphan，不自动删历史。

### 4.4 notes.md 的定位

- `notes.md` 是**派生阅读稿**，永远可由 knowledge + 当前渲染器重建；写头部注明生成时间与输入 hash（或可由 `derived.notesMd` 得到）。**不直接打包 library 的 notes.md**（它含全文原文且有历史过期）；share 包的 `note.md` 现场从 knowledge 渲染、默认不含原文。
- 是否包含逐字稿由渲染参数决定（当前 library notes.md 含 `## 五、原文`，share 包不带）；两条路径必须共用同一确定性渲染函数，禁止靠字符串 split 拼运气（`knowledge.js:85` 的现做法到 0.5 兼容期后移除）。
- 用户若手改 notes.md：下次导出前检测 sha 与 `derived.notesMd.sha256` 不符 → 先备份为用户文件 `revisions/<UTC>-notes-md-user.md`，不静默覆盖；正确入口是 `user-notes.md`。

---

## 5. 版本 / schemaVersion / 迁移 / 回滚

### 5.1 四套版本，别混

| 对象 | 字段 / 位置 | 0.5.0 实际 | v1 标准 | 何时升 |
|---|---|---|---|---|
| 插件版本 | `package.json#version`；`provenance.pluginVersion` | 0.5.0 | 语义化版本；只用于记录/兼容提示，**不用于判 schema** | 发布时（0.5 → 0.6） |
| 设置 | `settings.json#schema` | 2（v1 扁平读时迁移；首存备份） | 保持 2；新增可选 `storage` 段不升，破坏才 3 | 结构不兼容 |
| 单条知识 | `knowledge.json#schemaVersion` + `kind:"video-knowledge"` | **无**（旧 8 文件） | **1** | 删除/改类型/改必填才 +1；加可选字段不升 |
| 索引 / 状态 / 合辑 / 概念 / 主题 | 各自 `schemaVersion` | 无文件 | 1 | 各自独立升 |
| 知识包 manifest | `kind` + `schemaVersion` | `schema:"dsh-bili-study/knowledge-pack@1"`（旧串，`knowledge.js:65`） | `kind:"knowledge-pack"`、`schemaVersion:1`；旧串读取时识别为 legacy share | 包结构破坏才 +1 |
| 内容版本 | `revision`、`updatedAt`、`derived.notesMd.sha256`、包 `contentHash`、`packId` | 无 revision/hash | 每次语义变更 `revision+1`；sha256 针对文件字节；包不可变、新 packId | 每次内容变化 |
| 迁移溯源 | `provenance.migratedFrom`、`warnings[]` | 无 | 如 `"0.3.0 files"`、`"0.4.0 files"` | 一次性记录 |

规则：`schemaVersion` 用**整数**（不是 settings 的 `schema` 语义）；读到未知/更高的 schemaVersion → **只读拒绝，不降级覆盖**；读到更旧 → 运行迁移器；未知字段不丢（收进 `extensions` 或原样保留）。**不要用插件版本判断数据 schema**。`knowledge.json` 的文件字节 sha256（`knowledgeSha256`）与 `contentHash`（按排序文件清单再哈希）是两种摘要，按 02 §3.4/§3.7 用，不要混。

### 5.2 平台扩展对 schema 的硬要求（与 05 对齐）

- 02 当前把 `source.platform` 写成 enum `["bilibili","youtube"]`、`canonicalKey` 正则也只接受这两个——**加入 `generic` 后旧校验器会拒**。因为 v1 schema 尚未随代码落地，定稿时把 `platform` 改为 **adapter id 字符串**（开放；内置 bilibili/youtube/generic，第三方 adapter 可扩展），`canonicalKey` 由 adapter 声明/校验；不要在 storage 层设平台白名单。
- `source.extractor`/`identifiers` 可存具体站点与平台 id；`id` 目录名永不依赖平台枚举。平台新增不改目录结构、不升 schemaVersion（可选字段）。
- 02 没有 `userNotes` 字段，本标准用独立 `user-notes.md`，**不要**塞进 knowledge.json 的未知字段；若将来要纳入 v2 再议。`user-state` 也不在 knowledge schema 内。

### 5.3 迁移：旧的 8 文件 → knowledge v1

**前提**：迁移器 + 校验器 + 测试先落（0.5.1 建议），先只读干跑；**同一时刻只一个写者**（停 DSH 或 per-record lock）。任何阶段都保留旧文件可回滚。

| 阶段 | 动作 | 读路径 | 写路径 | 回滚 |
|---|---|---|---|---|
| M0（0.5.0 现状） | 只有 legacy 8 文件 | legacy | legacy | — |
| M1 只读迁移 | 加 `migrateLegacyToKnowledge` / `validateKnowledge`（纯函数 + CLI dry-run，不写库）；对两个样本出报告 | 仍 legacy | 仍 legacy | 无写入 |
| M2 双写 | 写新产物时写 `knowledge.json` + 旧镜像（由 knowledge 派生）；读优先 knowledge，缺则读 legacy | knowledge 优先，legacy 兜底 | knowledge + 镜像 | 删 knowledge → 旧客户端仍可读镜像 |
| M3 切真源 | 所有写路径只改 knowledge，镜像由提交后纯派生；旧镜像只读；`notes.md` 视作派生 | knowledge | knowledge | 需回滚器从 knowledge 重建镜像（迁移器配套） |
| M4 移除旧文件（可选，≥0.6 后） | 移除旧镜像/兼容读取；在此之前不得删 | — | — | 不能回旧版 |

**0.5.x 的承诺**：M2/M3 至少跨 2 个小版本保留旧镜像；**0.5.0 发布时仍 M0，不要对外说 knowledge.json 已可用**。

**逐条迁移规则**（字段全表以 02 §4.3 为准；存储要点）：
1. 迁移前整库文本冻结备份：`backups/<UTC>/library/`（text + user-notes，媒体可跳过；`settings.json` 不进此备份也可以，但若备份整根，放独立 0600 目录且绝不打包）。
2. 逐条：读 legacy → 校验（02 的 6 个负例 + 真实样本计数）→ 写 `knowledge.json`（临时 + rename）→ 不修改旧文件（保留为只读镜像，供回滚）。**第一次生成是新增文件，不就地重写**。
3. 媒体：**原路径不动**；`meta.files.*` 绝对路径转相对文件名，写入 `materials.assets[]`（audio/video/cover 的 role、相对 path、bytes、sha256、retention、regenerable）；不存在的文件不进 assets，记 `ASSET_MISSING:<role>`。`meta.cover` 是 URL 的只记 `source.thumbnailUrl`；本地 `cover.webp` 才作 asset。
4. `transcript.json` → `materials.transcript`（segments 加 id/秒数；`sourceType` 由 `source` 推导；local-whisper 缺 model 就 `null`，不要用“当前 asrModel”冒充历史）；`summary/notes/cards/quiz/chat` → knowledge 对应字段；`notes.md` → `derived.notesMd`（sha/mtime 记账，过期标 `NOTES_MD_STALE`，不手改内容）。
5. `meta.tags/favorite/collections/studiedAt` → tags 归 knowledge；favorite/studiedAt → `user-state.json`；collections 迁移到 `collections/<id>.json` 的 `videoIds[]`（旧字段先保留只读）；缺省为空，不补假值。
6. `settings.json` **不迁入** knowledge；不把 cookie/代理写进 provenance。ASR model 历史未知就 null（不推断）。
7. `exports/`、`cookies`、运行时不迁；旧 pack 不更新（它是不可变历史快照）。
8. 重跑幂等：内容一致则不动 revision/updatedAt；写 `provenance.migratedFrom:"0.5.0 files"`、`warnings[]`；失败条目回滚到备份并从剩余继续（报告清单）。
9. 验收：B 站样本 `chapters=6, points=12, evidence=45, concepts=6, formulas=0, tips=2, takeaways=5, cards=18, quiz=11 (7 choice/4 short), qa=1`；YouTube `4/8/24/3/0/2/3, 23, 10 (7/3), 1`；两样本 schema 0 errors；命中 `NOTES_MD_STALE`、`CARD_T0`(YT 6)、`QUIZ_T0`(YT 1)、`EVIDENCE_UNRESOLVED`(YT 1)；legacy 文件 hash 迁移前后不变（只读）。
10. 回滚：迁移期间旧文件未改 → 删 `knowledge.json`/`index.json`/`concepts/` 即回 0.5.0；M3 后回滚需用 `revisions/` + 迁移器“反向投影”（配套实现前不要删旧文件）。

---

## 6. 备份与同步的单位、边界

**单位 = 一条视频记录 + 全库用户状态。** 不是按文件：同一个 knowledge 改了而 cards 没改时，按条快照；否则会出现“同步了一半的 AI 内容”。索引/notes.md 是派生，不进备份清单，导入后重建。

| 范围 | 备份包（backup profile，文本默认） | share 包（share profile） |
|---|---|---|
| 每条 | `knowledge.json` + `user-notes.md` + 可选 `revisions/` | 投影：`videos/<id>/{note.md,notes.json,cards.json,quiz.json,meta.json}`（按 04；实现可先沿用旧文件名） |
| 全库 | `user-state.json`、`collections/`、`topics.json`、`concepts/`、`tombstones.json` | **不带**（状态/合辑/收藏属私人元数据；不带 tombstone 广播删除） |
| 逐字稿 / 聊天 | 含（knowledge 内嵌） | 默认不含；逐项显式 `includeTranscript`/`includeChat` |
| 媒体 | 默认不含；显式 `includeMedia` 另包（大、版权） | **永不**（share 恒 text；媒体按需另传） |
| 凭据 / settings / 模型 / venv / cache / exports / backups | **永不** | **永不** |
| 目标 | 换机/恢复/同步；同格式可导入 | 给人/其他 Agent/外部工具；**不可当备份回导到 library** |
| 命名 | `exports/packs/<packId>/`（本地）→ `<packId>.zip` + `<packId>.zip.sha256`（传输） | 同左；`manifest.profile:"share"`；`bili-study-share-...` 可选别名 |

规则：
1. 只同步**不可变包**，不同步整个 `DATA_ROOT`。理由：`settings.json` 含 B 站 cookie，`youtube-cookies.txt` 是登录凭据；`venv/models` 机器相关；`library/` 里有半成品/临时写。把根指到 OneDrive 会让凭据上云并产生冲突副本——**禁止作为产品方案**。
2. 每次导出生成新 `packId`（UTC 时间 + 8 位随机 hex，如 `20261220T094500Z-a1b2c3d4`）；不覆盖旧包；同内容重复导出是不同 packId、但 `contentHash` 相同可判重。包内文件写相对路径；`manifest.json` 列所有文件（除自身）的 `bytes` + `sha256`；外发 zip 时旁写 `.sha256`，导入先校验。
3. **单写者**：同一资料库同一时刻只让一台机器写；多设备先拉取/对账；冲突（同 id、不同 contentHash）→ 保留双方（本地一份 + 导入方以 `-conflict-<hash8>` 或 quarantine 留档），标 `SYNC_CONFLICT`，绝不 LWW 自动覆盖。同步工具制造的冲突副本进 `trash/`，不进 library 正常扫描。
4. 删除传播靠 `tombstones.json`（id + deletedAt）；导入时仅提示/确认后删除，且先备份。**永不在导入时自动删除用户数据**。
5. 备份保留：迁移前每次一份，保留最近 3 份（`backups/<UTC>/`）；用户手工备份不自动清。备份默认文本（约当前两样本 100 KB 级），媒体另包，**不要默认打包 99.79% 体积的媒体**。
6. 导出/导入先 dry-run；导入必须校验 manifest、拒绝绝对路径/`..`/符号链接/超限解压、先解到暂存再逐条 rename；不要“边解边覆盖 library”。（0.5.0 尚未实现导入/backup —— 这是路线，不是现状。）

---

## 7. 保留与清理（默认值，可配置但默认按此）

| 对象 | 默认动作 / 期限 | 绝不能做 |
|---|---|---|
| 缓存/临时（`cache/tmp/`；旧根 `.yt-*`、`.qr-render.json`；记录内 `.asr.json`、`audio.wav`、`.yt-tmp-*`） | 启动时清过期；`/storage/clean` 显式清；运行中 job 拒绝清；一个任务结束即删 wav/asr | 把临时当数据；清到 `library` 真源 / `models` / `venv` / 用户文件；有运行中 job 时硬清 |
| `exports/snapshots/` | 30 天或 200 个（先到为准）；随视频删 | 当知识真源；进分享包；当作可恢复备份 |
| `exports/packs/` | 默认保留最近 10 个；`keepPacks` 只清本插件生成、用户未 pin 的旧包 | 清用户手工放入的文件；自动删唯一备份（提示用户先确认） |
| `library/trash/<id>/` | 默认 30 天后彻底删（可配置 0=不自动）；恢复免费 | 和真库混读；永久删除前不确认 |
| 媒体（audio/video/cover） | 采集时 `keepMedia` 决定；**永不因时间自动删**；提供“只删媒体留笔记”：删 assets 中的 audio/video、保留 knowledge/transcript/user-notes；记清理事件 | 删媒体时删 knowledge/transcript/notes/user-notes；无提示清空整目录 |
| `knowledge.json`、`user-notes.md`、`user-state.json`、`collections/`、`concepts/`、`topics.json` | 永不自动删；只有用户明确删除/清理回收站 | 因索引坏了/重新生成/清缓存而删；清掉学习进度 |
| `notes.md`、`index.json`、镜像 | 派生：可随时重建；不一致时先标 stale 再重算 | 把它们当唯一数据源；改它们后不回写 knowledge |
| `backups/` | 最近 3 份迁移备份；手工备份用户自管 | 进 share 包；自动同步到公网 |
| `models/`、`venv/`、`bin/` | 显式“清理运行时”时才删；可重下/重装 | 随 library 备份/同步；删除后不提示需重建 |
| 删除视频 | 先进 `trash/<id>/`；30 天后彻底删；写 `tombstones.json`；清对应 snapshots；从 collections 引用与 index 移除；概念/主题词表不随视频删（只删引用） | 直接硬删且不写 tombstone；删视频时删全局 concepts/topics/user-state 整个文件 |

清理语义：`clean` 只对白名单生效，未命中一律不动；清理结果返回 removed/freed/names；绝不把“清理”当迁移或备份。**媒体清理与知识清理是两个动作**（对应 02 的 asset.retention 与 lifecycle）。

---

## 8. 与知识包 share profile 的对应（0.5.0 现状 → 标准）

### 8.1 现状（0.4/0.5 的 knowledge-pack）

- 落点：`exports/knowledge-pack-<ISO时间戳>/`（`knowledge.js:63`）；当前只有一个 `knowledge-pack-2026-12-20T08-58-26-688Z/`（14 files, 77,036 B）。
- manifest：`schema:"dsh-bili-study/knowledge-pack@1"`（旧字符串，不是整数 schemaVersion）、`kind:"knowledge-pack"`、`profile:"share"`、`exportedAt`、`count`、`includes:{transcript,chat,media,cookies}`、`items[]`（metaKnowledge 投影 + `files[]` 文件名）。**无逐文件 sha256/bytes、无 contentHash、无 packId 独立字段、无 zip、无导入、无 backup profile**。
- 包内：`README.md`、`manifest.json`、`videos/<id>/{meta.json,summary.md,notes.json,cards.json,quiz.json,notes.md}`；`includeTranscript` 才加 `transcript.json`；`includeChat` 才加 `chat.json`；媒体永远不带。meta 做了投影（删 `files`、删本机 `cover`），但 `desc` 原样保留（F9）。
- 实测（17:36）：包内两篇 `notes.md` 与 library 版仅差被截掉的 `## 五、原文` 一节（截断后相等）；两篇的 H1 仍是旧标题，与当前 `notes.json.title` 不一致 → **当前 pack 的 notes.md 是过期副本，不是最新知识的投影**（F4）。manifest 的 `includes.transcript=false` 但旧 notes.md 的正文经截断仍保留原文以外内容，需以新渲染为准。

### 8.2 share 包（目标格式，读方按此消费）

- **身份**：`kind:"knowledge-pack"`、`schemaVersion:1`、`profile:"share"`；`packId` 独立；`exportedAt`、`generator:{name,version}`、`count`、`includes`、`rights`、`excludes`。**只读投影，不可回导为 library 真源；要恢复用 backup profile**。
- **投影**（allow-list，按 04 §3.2/§3.3）：

| knowledge.json 源 | share 包内 | 规则 |
|---|---|---|
| source 白名单 | `videos/<id>/meta.json` | `id, platform, title, author, durationSec, url, publishedAt, rights, tags`；**不带** `files`、本机 `cover`、`stats`、`description`（默认；desc 含歌词/推广/跟踪链接，需显式 opt-in 才可带）、不含任何绝对路径 |
| `knowledge.summary` + `knowledge.notes` | `note.md` | **现场由 knowledge 渲染**，人类可读、含 AI 声明与版权提示、默认**不含原文**；与库内 notes.md 不是同一文件 |
| `knowledge.notes` | `notes.json` | 结构化投影（章节/要点/evidence 时间戳）；旧客户端同时可读 |
| `knowledge.flashcards` | `cards.json` | 投影数组（`{q,a,t,tag}` 兼容或 v1 字段） |
| `knowledge.quiz` | `quiz.json` | 投影（选项规范去 A. 前缀） |
| `knowledge.summary` | `summary.md` | 可选派生；若 note.md 已含总结可不重复（旧包现有此文件，0.5 兼容保留） |
| `materials.transcript` | `transcript.json` | 默认**不带**；`includeTranscript=true` 显式加，并提示版权/体积 |
| `knowledge.qa` | `chat.json` | 默认**不带**；`includeChat=true` 显式加 |
| `materials.assets[]`（媒体/cover） | 不带 | **永不**；不含本机绝对路径/签名 URL |
| `user-notes.md`、`user-state.json`、collections、concepts/topics、revisions | 不带 | 默认不进 share；概念只在 note.md 中显示 term 文本；不带全局词表/内部 id 依赖 |
| `notes.md`（旧 library 文件） | 不打包 | **不再把旧 notes.md 直接复制进包**；用 `note.md` 现场渲染（否则过期的坑一直在） |

- `manifest.items[]` 每条含 `id, platform, title, author, url, tags, counts{chapters,concepts,formulas,tips,takeaways,cards,quiz}, updatedAt, contentHash, files:[{path,bytes,sha256}]`；`files[]` 是包根相对路径全清单；`includes:{transcript,chat,media:false,cookies:false}`；`tombstones:[]`（share 不广播删除）；`excludes` 写出硬排除项。`notes.md` 不由包读回（只读投影）。
- 生成必须**先读 knowledge 最新值**、校验通过、再渲染；生成后写 manifest（含所有哈希）放到暂存目录，整目录 rename 为最终 packId；失败不留半个包。share 写手不写 library。
- 版权/隐私：分享包不等于授权；`rights.status:"unknown"` 的条目默认不进入公开分发；README 写明“AI 衍生、非原文、原片版权归作者、个人学习用”。包是明文，无加密/权限；发出不可撤回。

### 8.3 0.5.0 与目标之间的 gap（必须诚实列出）

1. 没有 `knowledge.json`，因此 share 包现在从 7 个旧文件投影，不是从单一真源。
2. 当前 `notes.md` 过期被带进包（实测 F4）；目标必须现场渲染 `note.md`，不复制旧 notes.md。
3. 无逐文件 sha256、无 zip + .sha256 边车、无 contentHash；目标加齐后才能“校验完整性/判重”。
4. 无 backup profile、无导入/恢复、无冲突处理、无 tombstones；当前只有 share 导出。
5. `meta.desc` 未做 allow-list；需收紧（默认不带）。
6. 现 manifest 用旧 `schema` 字符串；目标 `schemaVersion:1`+kind；读方需兼容旧串（视为 legacy share@1）。
7. 模型/存量的旧 notes.md 含 `## 五、原文`；用户若直接发它仍然会泄逐字稿——share 永远用 note.md。

---

## 9. 与其他专项的接口

- **05 平台**：新增平台 = 新 adapter + 新 `platform` 值；目录 id 走 `web-<host>-<hash8>` 或 adapter 稳定 id；**不新增目录层**；`canonicalKey` 规则由 05 定并在 02 放开 enum（§5.2）。通用站的 `extractor` 存 source；id 只要稳定、可映射，不要求可读。
- **07 发布**：`library/`、`exports/`、`models/`、`venv/`、`bin/`、`cache/`、`backups/`、`settings.json`、`youtube-cookies.txt`、`*.zip`、`*.tmp-*` 不得进 git / npm 包；测试 fixture 只用合成数据，不放真实视频内容/逐字稿（版权）。`.gitignore` 必须覆盖（07 已列）。发布包不含用户数据。升级/卸载不删数据；只有显式清理才删。
- **08 改名**：包名/显示名/工具名可改；**`id`、数据根目录名、`BILI_STUDY_HOME`、`/api/bili-study` 前缀、`library/` 内文件名不改**（改名不是数据迁移）。如 0.6 换默认目录：先 `new → old → default` 的回退链并保留旧路径读取；不得自动搬库；要给用户可见的“数据仍在旧目录”提示。新 env 若添加，旧 env 仍读且优先，直到一个 major 后才弃用。
- **01/02/03/04**：本文采纳 01 的 `user-state.json/collections/concepts`、02 的 `knowledge.json` 五层与 schemaVersion 1、03 的 local-first/永不整根同步/不可变快照、04 的 share profile 白名单。与 02 的两处补充：`platform` enum 开放为 adapter id；`user-notes.md` 作为独立真源（不入 knowledge）。

---

## 10. 验收清单（迁移/发布前逐项）

1. [ ] 数据根：设 `BILI_STUDY_HOME=<tmp>` 时，settings、library、exports、cache、models/venv 查找、`/storage` 全部用该根；不出现 `homedir/.dsh/bili-study` 的隐式回退（修 `pipeline.js:15-35`）。
2. [ ] 新记录只出现 §2 目录与文件名；媒体仍在记录根；没有 `*.tmp-*` 留在 library；没有 `audio.wav`/`.asr.json` 残留。
3. [ ] 迁移两个真实样本（在临时目录副本上）：schema 校验 0 error；计数按 §5.3 全部命中；重复迁移幂等（revision/updatedAt 不变）；旧文件字节哈希迁移前后相同。
4. [ ] 路径：`knowledge.json`、`note.md`、manifest 中搜索 `^[A-Za-z]:\\`、`file://`、`..`、`/Users/` 均 0 命中；相对路径用 `/`；无签名 URL。
5. [ ] 原子性：写入中 kill 进程，旧 knowledge 仍可读；tmp 可清理；`*.corrupt-*` 有告警不静默回写。
6. [ ] notes.md：重新生成 notes 后 `derived.notesMd.sha256` 不匹配即报 `NOTES_MD_STALE`；重渲染后匹配；旧 notes.md 永不被 share 包读取。
7. [ ] 人工编辑：`humanEdited=true` 的产物被重新生成前必须确认并留 `revisions/`；user-notes.md 哈希在重生成前后不变；user-state 不被清。
8. [ ] user-state：收藏/已看/复习在重生成、删索引、删 exports 后不丢；旧 `meta.favorite/studiedAt` 正确迁入。
9. [ ] index：删除 `library/index.json` 后 list/search 正常，重建结果 `knowledgeSha256` 与各文件一致；索引不写回 knowledge。
10. [ ] 清理：`/storage/clean` 只删缓存白名单；删媒体后 knowledge/transcript/notes.md/user-notes 仍可读；清媒体后 `materials.assets` 更新、无 dangling 文件；`user-state` 保留。
11. [ ] 知识包（share）：默认输出不含 transcript/chat/media/settings/cookies/绝对路径/`meta.desc`；含 `note.md` 为最新 knowledge 渲染；manifest 哈希逐文件可验；篡改一个字节可被拒；同内容重复导出 contentHash 相同、packId 不同。
12. [ ] 备份/同步（若本轮实现）：只同步不可变包；冲突保留双方不覆盖；导入预览/确认/备份/回滚；tombstone 需确认后才删；share 包不能被当 backup 回导。
13. [ ] 改名：改包名/显示名后，旧库/旧 id/旧 env 仍可读；没有数据目录移动；旧工具别名仍可用或无破坏提示。
14. [ ] 安全：`git ls-files`、npm pack 清单、share 包解包全文均无 `settings.json`、cookie、SESSDATA、`youtube-cookies.txt`、`C:/Users`；`/storage`、日志、错误不泄露。
15. [ ] 体积：默认文本备份约当前两样本 100 KB 量级；媒体（约 47 MiB / 2 条）默认不进包；库内文本 < 1%。

---

## 11. 风险与未决（诚实边界）

| 风险 / 未决 | 影响 | 处置 |
|---|---|---|
| 本文是标准，0.5.0 **尚未实现** knowledge.json / 迁移 / index / user-state / trash / 备份导入 / zip 哈希 | 不能对外说“已按标准”；用户问“现在存哪”仍答旧 8 文件 | 在 release notes / README 写明“v1 存储：设计中”；按 §5.3 M1→M3 排期；本文不修改代码 |
| 迁移工作量与回归面：读取 paths 遍布 store/index/knowledge/client | 迁移后 UI/工具/旧脚本可能读不到 | 双写 + 只读兼容窗口；不改目录 id；以两样本计数 + 现有测试为验收 |
| 02 的 platform enum/canonicalKey 不接纳 generic | generic 视频写 knowledge 会被旧 schema 拒 | §5.2 定稿 schema 前改开放 adapter id；与 05 对齐 |
| 02 没有 userNotes；本标准的 user-notes.md 是 sidecar | 有人或工具以为 knowledge.json 包含全部用户内容 | 文档/UI 明确“AI 知识在 knowledge，个人笔记在 user-notes.md”；备份清单两者都列 |
| 旧 notes.md 含逐字稿且历史过期 | 用户直接分享旧 notes.md 会泄 L1、带过期内容 | share 永不打包旧 notes.md；UI 提示改发知识包；新渲染 `note.md` |
| 把整个数据根指到网盘/同步盘 | cookie/凭据上云、冲突副本破坏记录、半写文件被同步 | 文档/UI 禁止；只同步 exports/packs 的不可变 zip 包；单写者 |
| Windows 上 rename/文件占用、OneDrive 按需文件、大小写 | 原子写失败/读到占位文件 | 重试 + 报错不覆盖；不跟随 symlink；校验 JSON 成功才算；不假设 POSIX fsync 语义 |
| 多端同时编辑 = 冲突，无自动合并 | 用户丢一边 | 冲突保留双方 + 标记；导入前备份；不做 LWW/CRDT（0.5 范围外） |
| 媒体体积与版权；包默认不带媒体 | 换机器后需重下；原视频可能下架 | 文本优先；媒体按需另带或重下；`rights` 标注；不在 share 里带媒体 |
| 本次未跑写入类测试/迁移（只读审计） | 标准字段和行号以 0.5.0 快照为准，代码可能被并行改动 | 发布前以 §10 清单在临时副本真实验收；行号以 0.5.0 为准 |

---

## 12. 参考

- 本地：`docs/knowledge/01-kb-management.md`（§5 数据模型）、`02-knowledge-schema.md`（§3 布局、§3.2 Schema、§4 版本/迁移、§7 生命周期）、`03-remote-storage.md`（§4 知识包、§5 保留/成本、§4.6 做/不做）、`04-sharing.md`（§3 share profile、§7 隐私/版权）；`docs/release/07-release-checklist.md`（§5 隐私/打包红线）；`docs/design/01-audit.md`（现状缺陷）。
- JSON Schema 2020-12：<https://json-schema.org/draft/2020-12/schema>；RFC 8785 JCS（规范化 JSON 参考；本文文件摘要直接用字节 sha256，不做重排）：<https://www.rfc-editor.org/rfc/rfc8785>；W3C PROV-O（provenance 概念来源）：<https://www.w3.org/TR/prov-o/>；Open Knowledge Format v0.1（人/Agent 可读的 markdown 知识包先例；本文件仅借“自描述/可 diff”原则，不引入其 frontmatter 必填项）：<https://github.com/GoogleCloudPlatform/knowledge-catalog/tree/main/okf>；XDG Base Directory（仅对照；DSH 约定 `~/.dsh` 优先，不采用 XDG 分拆）：<https://specifications.freedesktop.org/basedir-spec/latest/>；Frictionless Data Package（manifest/资源清单先例）：<https://datapackage.org/standard/data-package/>。
- 本文所有数字与行号来自 2026-12-20 17:30–17:37 的只读快照；未修改产品代码/配置/数据。

---

### 附：给 lead 的 5 条以内结论

1. **决定**：单条 `library/<id>/knowledge.json`（schemaVersion 1）是逐字稿+AI 知识的唯一真源；`user-notes.md`、`library/user-state.json` 是另两个独立真源；其余全是兼容镜像/派生/缓存/快照；媒体留在记录根、可删、永不进 share。**0.5.0 尚未实现，不能宣称已上线**，现状仍是旧 8 文件。
2. **目录**：保留唯一 `DATA_ROOT` 与目录 id；新增 `index.json`、`user-state.json`、`collections/`、`concepts/`、`topics.json`、`trash/`、`tombstones.json`、`backups/`、`cache/tmp/`；导出目标 `exports/packs/<packId>/` + `snapshots/`；秘密永不进 library/包/git。
3. **硬约束**：知识内路径全相对、秒数为数字、id 不改名；`schemaVersion` 整数、破坏才 +1；插件版本 0.5.0、settings schema:2 各管各的；迁移按 M0→M1 只读→M2 双写→M3 切源，旧文件在 0.6 前只读兼容。
4. **备份/清理**：单位是“一条记录 + 全库状态”，文本默认（约 100 KB vs 媒体 47 MiB/2 条、99.79%）；不整根同步；包不可变 + sha256；清缓存/删媒体绝不删知识/用户笔记/学习状态；trash 30 天、包 10 个、snapshots 30 天。
5. **share 包 gap**：当前 pack 从旧文件投影、notes.md 是过期副本（实测两篇 H1 与最新 notes.json 不一致，只是删了 `## 五、原文`）；目标改为从 knowledge 现场渲染 `note.md`，补 sha256/packId/contentHash、收紧 `meta.desc`、旧 `schema` 字符串兼容；当前无 backup/导入。
