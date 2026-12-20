# 01 · 知识管理模型：从「每个视频一个目录」到可管理的知识库

| 项 | 内容 |
|---|---|
| 文档编号 | 01（知识管理系列；面向 0.4 设计与用户第 9 轮提问） |
| 日期 | 2026-12-20 |
| 作者 | kb-manager（只读研究；不修改产品代码） |
| 适用版本 | 现状实测 dsh-bili-study **0.3.0**（本机 2 个样本） |
| 配套文档 | `02-knowledge-schema.md`（schema-architect）、`03-remote-storage.md`（storage-researcher）、`04-sharing.md`（sharing-researcher） |
| 证据口径 | 源码 `lib/*.js`、`client/client.js`、README、`docs/design/02-product-spec.md`、`docs/design/03-qa-report.md`；本机 `~/.dsh/bili-study/library/` 实测（2026-12-20 16:35–16:50 +08:00）；外部资料于 2026-12-20 抓取，见 §9 |

> **一句话结论**：0.3.0 已经是一个「**能生成**五种学习产物的视频资料库」，但还不是「**能管理**的知识库」——没有主题归类、标签、编辑、复习状态、全库正文检索；生命周期只能从「转写/总结/笔记是否存在」旁路推断，且这些产物没有版本和用户学习状态。0.4 的杠杆点是先补 **统一模型（单视频知识文档 + 可选主题合辑 + 独立学习状态）**，而不是先做 AI 自动分类或向量库。

---

## 1. 四问直答（执行摘要）

| 用户问题 | 现状（诚实回答） | 0.4 建议 | 对应章节 |
|---|---|---|---|
| **1）知识库应该怎么管理？** | **现状**：只有「资料库列表 + 每视频 8 个 tab」，没有管理动作。不能打标签、不能归主题、不能编辑/纠错、不能收藏置顶、不能归档，删除=永久 `fs.rm` 整目录。列表只按 `updatedAt` 倒序。 | **两层模型**：「单视频知识文档（原子单元）」+「主题合辑（只引用视频 ID）」；再加**独立的学习状态**（`user-state.json`，重新生成不清进度）和**索引**（`index.json`）。照 Zettelkasten「原子笔记 + 结构笔记」和 PARA「按行动性组织」的混合：视频页 = 信源笔记，主题页 = 结构笔记。 | §3 §4 §5 |
| **2）整个收集的知识应该是怎样的？** | **现状**：`library/<id>/` 10~11 个文件全是**并列产物**：`meta.json`（列表摘要+部分产物指针+status=transcribed）、`transcript.json`、`summary.json`（纯 text）、`notes.json`（章节/要点/证据/概念/公式/提示/收获）、`cards.json`（q/a/t/tag）、`quiz.json`（仅文件，meta 不记）、`chat.json`（≤100 条）、`notes.md`（手工导出、会过期）、音视频封面。**有「知识」没有「知识体系」**：无跨视频主题、无实体去重、无标签（`cards[].tag` 是每题的小主题，不可检索）、无来源版本/生成批次。 | 以 `knowledge.json` 为单视频唯一真源（与 schema-architect 对齐），派生 `index.json` 与 `notes.md`；**保留出处**：每条知识点/闪卡/问答必须能回到 `t` 秒 + 原句或转写段；**用户内容与 AI 内容分区**（`userNotes`/`tags` vs `autoTags`/AI 字段）；`user-state` 独立。详见 §3、§5、`02-knowledge-schema.md`。 | §3 §5 |
| **3）是否支持远端存储？** | **现状**：**不支持**。所有数据只在 `BILI_STUDY_HOME`（默认 `~/.dsh/bili-study/`）本机目录；无同步、无云、无 API 服务端。仅 `notes.md` 可手动导出（且可能过期），`exports/` 是任务结果快照（当前实测为空）。远端方案、同步冲突与加密见 `03-remote-storage.md`。 | 本文件只给**知识管理侧的存储前提**：单视频文档自包含、带 `schemaVersion` 与稳定 ID；`index.json` 可重建；`user-state` 与内容分离以便独立备份/同步；`notes.md` 为派生可弃。**本地优先**（local-first），远端是可选快照/同步层，不把「云端」当真相源。 | §5.5、`03` |
| **4）怎么跟人、跟 Agent 共享使用？** | **现状**：人——本机面板、导出 Markdown（`notes.md`）；Agent——`video_study` 工具（learn/ingest/summary/notes/cards/quiz/ask/export/list/show/doctor/delete）、HTTP API（`/library`、`/video`）；**没有**分享链接、只读包、MCP、外部工具导出。且工具 `list` 只返回摘要、`show` 只到单视频，`ask` 只在单视频转写内检索。 | 管理模式上先稳定 **ID + 选择集（videoIds） + 可序列化的主题页/只读包**：人能分享「主题合集（视频 ID + 摘要 + 标签）」或 Markdown 包；Agent 能读 `index.json`/`knowledge.json` 与 `user-state.json`，按标签、主题、未复习过滤。权限/隐私/共享协议见 `04-sharing.md`。 | §6.3、`04` |

---

## 2. 现状：实测证据与能力缺口

### 2.1 实测：2 个样本只有「目录」，没有「知识库」

本机 `~/.dsh/bili-study/library/` 实测（2026-12-20）：

| 指标 | BV1JHJD6fEU8-p1（B 站，TextFold） | yt-dQw4w9WgXcQ（YouTube） | 说明 |
|---|---|---|---|
| 目录文件数 / 总字节 | 11 文件 / 16,094,295 B | 10 文件 / 33,486,992 B | 两视频合计 49.58 MB |
| 其中音视频+封面 | 16,031,730 B | 33,444,859 B | **占 99.79%**；知识文本仅 104,698 B（0.21%） |
| 产物 | transcript 84 段（1256 字，`local-whisper`）、summary 1498 字、notes 6 章、cards 18（10 个 tag）、quiz 11（choice 7 / short 4）、notes.md 9898 B、chat 1 条 | transcript 61 段（2029 字，`youtube-sub:en`）、summary 1405 字、notes 4 章、cards 23（5 个 tag）、quiz 10（choice 7 / short 3）、notes.md 6253 B、chat 1 条 | 两平台产物同构，均为 AI 生成 |
| meta | `status:"transcribed"`、`cardCount:18`、`summary`/`notes` 仅摘要、**无 quiz 字段** | `status:"transcribed"`、`cardCount:23`、同左 | `quiz.json` 存在（5388 B / 5611 B）但 meta 不记录 |
| 标签 | 只有 `cards[].tag`（如「产品概览」「格式支持」「理论背景」） | 只有 `cards[].tag`（「主歌」「副歌」「歌曲背景」） | 题级小主题，不是可管理的文档标签 |
| notes.md mtime vs `updatedAt` | 06:30:29Z vs 07:20:42Z | 07:18:08Z vs 07:23:36Z | **已过期**：重新生成后未同步（Spec §11 待修项） |
| 重复度 | 18 卡 q+a 归一化后 0 重复 | 23 卡 0 重复 | 仅样本内精确去重，无跨视频去重 |

> 观察：`notes.md` 章节是规则的二级/三级标题（五个一级部分 + 章节/概念/易错/收获），适合作为**派生导出**，不适合作为真源；它没有版本、没有 `videoId` 之外的机器可读元数据、也不包含标签和学习状态。

### 2.2 逐项能力核对（Gap 表）

| 能力 | 0.3.0 现状（证据） | Gap 等级 | 0.4 建议 |
|---|---|---|---|
| 列表 / 平台筛选 / 状态筛选 | ✅ `client.js:843-855` 平台+状态+标题/作者/ID 的**列表过滤**；状态由 `statusOf()` 从 `error/transcriptSource/hasSummary&&hasNotes` 旁路计算 | — | 保留并补「学习阶段」筛选（已看/待复习/已归档/收藏） |
| 全库搜索 | ❌ 只有列表元数据过滤（title/author/id，`client.js:854`）。**不搜** summary / notes / transcript / cards / quiz / chat | **P0** | 0.4 先做**本地全文索引**（`index.json` 的标题/摘要/标签 + 可选正文 grep）；语义/向量检索放 0.5+ |
| 标签 / 分类 | ❌ 无文档级 tag、无分类、无主题；`cards[].tag` 只是卡片内小主题 | **P0** | `knowledge.json.tags[]` 用户可编辑 + `autoTags` AI 建议；主题 → 用合辑（collection）表达 |
| 主题合辑 | ❌ 无 | **P0** | `collections/<id>.json` 只存 `videoIds` + 简介 + 排序；**不复制内容** |
| 收藏 / 置顶 / 最近 | ❌ 无 favorite/pin；列表按 `updatedAt` 倒序 | P1 | `user-state.favorites[]`、`pinned`；首页「继续学习 / 最近」 |
| 编辑 / 勘误 | ❌ 所有产物只读展示；只能重新生成整块（覆盖旧内容，createdAt 重置） | **P0** | 用户笔记 `userNotes`、对 AI 内容的 `corrections`（保留原文与修改人/时间）；「更正一条」而不是「覆盖全文」 |
| 版本 | ❌ 无 history。重新生成即覆盖；只有 `createdAt`；`meta.updatedAt` 被每次写 meta 刷新，不表示内容变更 | **P0** | 生成批次 `generation: {id,model,promptVersion,createdAt,transcriptHash}`；每次重生成保留旧版到 `versions/<id>/` 或只留 lastKnownGood + diff（见 §5.4） |
| 复习状态 | ❌ 无「已看 / 已复习 / 掌握度」。闪卡点击展开只是 React 内存 `flashOpen`（`client.js:210`），刷新即丢；自测只是「看答案」`quizShow`（`:211`），**不记录对错、不算分** | **P0** | `user-state.json`：`viewedAt`、`lastTab`、`cards[cardId] = {state, dueAt, lastReviewedAt}`；0.4 只做自评三档（不认识/模糊/会）与简化间隔，不假装 FSRS；详见 §4.4 |
| 学习进度 | ⚠️ 只有派生的内容状态：未转写 / 待生成 / 已学完（`hasSummary&&hasNotes`）/ 失败；**无「我学到哪」**——无阅读位置、无章节完成度、无学习时长、无 streak | P1 | 以 `user-state` 记 `lastViewedAt`、`chaptersDone[]`、`reviewCount`、`lastReviewedAt`；可派生「未开始/学习中/待复习/已完成」 |
| 归档 / 删除 | ❌ 删除 = `fs.rm` 整目录 + exports 清理（`index.js:194-206`，二次确认 `window.confirm`）；无归档、无回收站、不可恢复 | P1 | 归档 = 软标记 `archivedAt`（不删除、不参与默认筛选）；删除先入 `trash/`（可恢复），保留期后再清；「删媒体留笔记」作为独立动作 |
| 导出 / 互通 | ⚠️ 仅 `notes.md`（手工触发，`opExport`；**会过期**）与任务 `exports/` 快照（当前 0）；无 Anki / Obsidian / Notion 导出 | P1 | 导出派生自 `knowledge.json`：Markdown（带 frontmatter）、Anki txt/CSV、JSON 只读包；格式见 `04-sharing.md` |
| 去重 | ❌ 无（也无重复采集风险提示）：同一 ID 重采会覆盖 `meta`；B 站分 P 为不同 ID（`BV...-p1`）；YouTube 与 B 站搬运同一内容不会识别 | P1 | 主键 = 规范化内容 ID（见 §5.3）；`contentHash` 做近似重复提示；不做自动合并 |
| 隐私 / 明文 | ⚠️ 知识全明文；cookies 同目录 `settings.json`（`index.js:24`） | 风险 | 知识库导出/同步前须**剥离** settings、cookies、`files` 绝对路径（详见 `03`/`04`） |

> 证据行号来自 0.3.0 当前工作区；`docs/design/02-product-spec.md` 本身也把「播放列表/合集/收藏夹批量学习」「错题本 / 间隔重复复习」列为 **0.4/后续** 目标（spec §8.2），与本文建议一致。

### 2.3 现有结构为什么不够「管理」

- **只有「视频维度」，没有「主题维度」**：`listVideos()`（`store.js:37-49`）只扫描 `library/*/meta.json` 并 `updatedAt` 倒序；所有关系都停在单个视频内。
- **状态不可持久且混在内容里**：`meta.status` 只到 `transcribed`（pipeline 写死，`pipeline.js:168`、`:325`）；`summary/notes/cards/quiz` 是 null 或存在性判断；`meta` 无 `quiz`、无 `tags`、无 `review`。元数据与内容、内容与用户动作互相纠缠。
- **没有 revision / 出处血缘**：`summary.json` 只有 `text, lang, createdAt`（`analyze.js`/实测），无模型、无 prompt 版本、无源转写哈希；重生成覆盖同名文件，无法回滚、无法判断「旧笔记基于旧转写」。
- **派生物被当作物**：`notes.md` 过期但仍被「导出」当作结果；`meta.updatedAt` 不区分「内容变了」还是「元数据碰了一下」。

---

## 3. 目标模型：一个视频 = 一份知识文档；主题 = 引用它的合辑

### 3.1 三个概念与边界

1. **视频知识文档（Video Knowledge Doc）**：`library/<videoId>/knowledge.json` 是**单视频唯一真源**。包含：源元数据、转写、章节/要点/概念/公式/证据、总结、闪卡、测验、问答、标签、生成批次、质量标记。**不含**学习状态：**用户笔记/用户标签可以放这里**（属内容，跟着知识走、可导出/分享），**学习行为/复习调度放 `user-state.json`**（属进度，跟人走、换设备/重置不同步内容）。
2. **主题合辑（Collection / 主题页）**：`library/collections/<collectionId>.json`。只是**列表 + 简介 + 排序 + 可选学习目标**，引用 `videoIds`；**不复制**任何视频内容。一个视频可属于多个合辑。合辑页面聚合：成员视频、标签、总时长、已看/待复习统计、跨视频「核心要点」（由成员 takeaways 汇总，标注来源）。
3. **学习状态与索引（User State / Derived）**：
   - `library/user-state.json`：按 `videoId`/卡片 `cardId` 记已看、收藏、置顶、归档、复习日志、章节进度；**重新生成内容不清它**。单用户本机状态，同步冲突最小（按 `updatedAt` 整文件或按 key 合并）。
   - `library/index.json`：可随时从各 `knowledge.json` **重建**的目录缓存/搜索源：`{videoId,title,author,platform,duration,tags,collections,summaryOneLine,contentStage,hasCards,updatedAt}`。**不是真源**，损坏可重生成。

> 与 schema-architect 对齐（2026-12-20 已互通）：`knowledge.json`（单视频真源，`schemaVersion:1`）、`index.json`（跨视频目录）、`concepts/<id>.json`（概念图，属 02 文档范围）、`user-state.json`（学习状态独立）、`notes.md`（派生，带源哈希，旧即 stale）。本文只新增 `collections/<id>.json` 与 `trash/<id>/`。

### 3.2 信息单元与「原子性」原则（借 Zettelkasten，但不教条）

Zettelkasten 强调「原子笔记 + 链接 > 收藏」（zettelkasten.de：*emphasize connection, not a collection*；*It adheres to the Principle of Atomicity*）。但视频**本身就是有边界的长内容**，强行拆成几百条原子卡片会毁掉「看一个视频」的完整上下文。建议折中：

| 层级 | 单元 | 可独立管理？ | 说明 |
|---|---|---|---|
| L0 信源 | 视频 + 转写 | 归档/删除；不拆分 | 不可替代的原始凭证 |
| L1 结构笔记 | 章节 `chapters[]` + 要点 `points[]` + 证据 `evidence[]` | 可折叠、可标注「已读/重点」 | 属于该视频 |
| L2 原子复习卡 | `cards[]`（带稳定 `cardId`，`t` 指回原片） | 可标记、可编辑、可删 | 复习调度最小单元；**跨视频复用同一张卡 0.4 不做**（避免引用完整性复杂度） |
| L2' 原子概念 | `concepts[]`（term/meaning/t）与跨视频概念图 | 0.4 只做展示与同词聚合 | `concepts/<id>.json`；去重先按 `term.normalize()` 精确匹配 |
| L3 结构/主题页 | Collection | 可编辑、可归档 | 只引用 `videoId`，不复制 L0-L2 |

**原则**：凡「可被单独搜索、引用、标记」的东西必须**有稳定 ID**；当前 `cards[]`、`chapters[]`、`quiz[]` 都是裸数组、靠下标寻址——**下标不能当 ID**（重新生成或编辑会漂移）。0.4 生成时写入 `id`（如 `card:<videoId>:<hash(q+a)>` 或短随机 id 存下），复习记录就挂在稳定 id 上。

### 3.3 标签 vs 分类 vs 合辑（三者不要互相替代）

| 维度 | 用什么 | 规则 |
|---|---|---|
| **主题（topic）**（02 已有定义） | `classification.topics[]`（受控词表 `topics.json`，id/label/parentId/aliases） | 「这个视频讲什么」的受控标签；AI 只可建议，人工审核入表；用于跨视频筛选与「同主题推荐」。**02 负责**，本文只消费它做筛选 |
| **主题合辑（Collection）** | `collections/<id>.json`：**有标题、有序、可写简介、可含学习目标** | 「我为了某个目的把哪些视频放在一起学」——用户显式建；一个视频可多属；不自动建；无父子层级（0.4） |
| **标签（tags）** | `knowledge.json.tags[]`（用户） + `autoTags[]`（AI 建议，浅色显示） | 扁平、无层级、用户可增删；AI 建议需用户「采纳」才进 tags；每个 24 字符内，去重（大小写/全半角归一） |
| **平台 / 时长 / 作者** | 结构字段 | 不作为标签；平台已是筛选维度 |
| **卡片小主题** | `cards[].tag`（保留） | 只是题内提示，**不进**文档级 tags；可用于「按薄弱主题抽卡」（后续） |
| **状态（未看/待复习/归档）** | 独立状态域，**不是标签** | 避免「用标签表达状态」导致筛选爆炸 |

> PARA 的启发：组织应服务于「行动性」（*the ultimate system ... is one that is actionable*）——所以**收藏/置顶/待复习/最近**这些「现在要做的事」要在首屏；**归档**是 PARA 的 Archives（*anything ... no longer active, but you might want to save for future reference*）的对应，0.4 用 `archivedAt` 保留而非删除。但 PARA 的 Projects/Areas 对个人视频学习过重：**0.4 不引入 PARA 四层文件夹**，只用「合辑 + 状态」。

### 3.4 知识生命周期（双轴，避免把「内容生成」和「人的学习」混为一谈）

现状 `meta.status` 只有 `new/transcribed`，且 `hasSummary&&hasNotes` 被当作「已学完」（`client.js:847`）——**「生成了」不等于「学会了」**。建议拆两轴：

**A. 内容阶段 `contentStage`（派生，不持久化或可重算）**

`collected` → `transcribed` → `summarized` → `completed`
- `collected`：有 `meta`（源信息），无转写（或转写失败）。
- `transcribed`：有 `transcript.segments`。仅有转写。
- `summarized`：有 summary 和/或 notes（部分产物也算）。
- `completed`：summary + notes + cards + quiz 均存在（**「生成完整」而非「已学会」**）。
- `failed` 是正交错误标记（`meta.error` 或 `generationErrors`），不与阶段互斥；`partial` 可由缺失项派生。

**B. 学习阶段 `learningStage`（持久化在 user-state，人的动作）**

`unseen`（未开始）→ `viewed`（打开过/读过概览）→ `reviewing`（练习过且有过期/待复习卡）→ `reviewed`（本轮复习完成 / 用户标记已掌握）——**枚举与 `02-knowledge-schema.md` §2.1 的 `learningStage` 一致**；`suspended`（暂停复习）可选，0.5 再议；「学习中」作为展示态（`viewed` 且 0 < 已复习 < 全部）派生，不新增枚举。
- **0.4 最小实现**：只记 `viewedAt`、`lastTab`、`cards[].lastReviewedAt`、`quizAttempts[]`，页面显示派生标签「未开始 / 学习中 / 待复习 / 已复习 / 已归档」；不做「已掌握」自动判定，**用户可手动标记**。
- **归档 `archivedAt` 是独立标记**（不在阶段链上）：归档后默认不出现在资料库，可「全部/已归档」切换；归档 ≠ 删除。删除 → 回收站（0.4 可选 P1）。

**0.4 的「最近 / 每日」不是新存储**：由 `user-state` 的 `lastViewedAt`、`lastReviewedAt`、`dueAt` 与 `knowledge.updatedAt` 排序派生；每日复习队列 = 当天 `dueAt <= today` 的卡 + 新卡（上限可配，默认 10）。

---

## 4. 成熟实践对照（我们借什么、不借什么）

| 实践 / 产品 | 核心机制（出处） | 对本插件的启发 | 不直接照搬的 |
|---|---|---|---|
| **Zettelkasten**（zettelkasten.de, 2020-10-27） | 原子笔记（Principle of Atomicity）；**结构笔记 Structure Notes** 当主题入口；链接优先于收藏；每张永久笔记用自己的话写 | 视频=信源笔记；**合辑=结构笔记**；概念跨视频链接（`concepts`）；用户笔记要「自己的话」而非只贴 AI 摘要 | 不强制逐条原子化、不强制双向链接/编号谱系；学习视频不是写作工具 |
| **PARA**（Forte Labs, 2023-02-24 / 更新 2026-04-15） | Projects（短目标）/ Areas（长期责任）/ Resources（兴趣资料）/ **Archives**（不再活跃但保留）；按**行动性**组织 | 合辑可带「学习目标/为什么学」；**收藏/置顶/待复习**首屏；归档是标签而非删除 | 不引入四级目录/工作区；个人用「主题」足够，Projects/Areas 过重 |
| **Obsidian**（1.9.0 changelog, 2025-05-21；Properties/Tags/Backlinks；Bases 入门） | 纯本地 Markdown + YAML frontmatter `properties`、`tags`；`[[links]]` 反链；Bases 把「任意笔记集合」变成表/卡数据库视图（`filter` on properties） | **文件仍是真相源**；元数据放 frontmatter（`notes.md` 导出带 YAML）；视图（「未复习/本周到期/某标签」）是保存下来的查询而非新存储；导出到 Obsidian 友好 | 0.4 不做插件生态/双链编辑器；不要求用户装 Obsidian 才能用 |
| **Anki**（Anki Docs：Deck Options/FSRS；Studying） | 卡片状态（New/Learning/Due/Review）；**FSRS** 按记忆保留概率排程（desired retention 默认 90%）；按标签/状态筛卡 | 闪卡要有**稳定 cardId** 与状态；复习队列有 `dueAt`；0.4 可以用**简化的自评 3 档**（忘/模糊/会）先跑通，0.5 再讨论 FSRS 或对接 AnkiConnect（导出） | 0.4 不内置 SM-2/FSRS 全调度器（需要大量数据与调参）；不重写 Anki 的牌组/模板系统 |
| **Readwise / Reader**（Readwise Docs：Mastery；Reviewing Highlights） | 高亮→**Daily Review**（每日邮件/App）；**Mastery** 把高亮变成 Q&A / 完形填空卡；按文档 **Frequency Tuning** 调出现频率 | **「每日回顾」是留存的关键**，不是「生成完就结束」；高亮→卡片的转化链路；可按视频/主题调复习频率 | 它围绕「高亮」组织，插件当前没有原文高亮模型；0.4 的等价物是「章节要点/证据时间戳」作为可收藏的锚点 |
| **Notion**（Relations & rollups；Views, filters, sorts & groups） | 多数据库 + **relation**（双向关联）+ **rollup** 汇总（计数/取字段）；同一数据库多视图（filter/sort/group） | `video ↔ collection` 是 many-to-many relation；合辑页「计数/总时长/已复习数」是 rollup 语义；资料库多视图（全部 / 待复习 / 已归档） | 不做云端数据库/协作权限；我们只有单机 JSON，不存在 Notion 的在线多人编辑冲突模型 |
| **YouTube digest / 播客学习产品**（Snipd 功能页；NotebookLM 官方博客 2023-07-12；Podwise 文档——抓取超时仅标题级） | Snipd：AI 章节/摘要、边听边存 snips、**Daily recap（spaced repetition）**、同步 Readwise/Notion/导出 Markdown；NotebookLM：「**sources** 是你上传的静态副本，回答只基于 sources」 | 「**有 source 范围**」的问答很重要（Ask 应只答所选视频/合辑）；多来源=多视频合辑；把片段/要点导出到外部工具（Obsidian/Anki）比锁在插件里更重要 | NotebookLM 以 notebook 为容器（可多来源）；我们以 video 为原子、collection 为容器，**同构**；Snipd 的时间点捕获可启发 0.5 的「收藏一段要点」 |

**收敛出的 0.4 设计原则**：
1. 文件/文档仍是真相源（Obsidian 式），视图是查询（Notion/Obsidian Bases 式）。
2. 主题 = 结构笔记/合辑（Zettelkasten/Notion relation），不是文件夹；一个视频可属多主题。
3. 生成 ≠ 学会：内容阶段与学习阶段分离；有「每日复习/待复习」（Anki/Readwise Snipd 式），哪怕调度很简。
4. 归档保留、删除可恢复；收藏/置顶服务「现在」（PARA 式）。
5. 一切可导出；不要把价值锁在插件私有格式里（Obsidian/Anki 导出是 0.4 P1）。

---

## 5. 0.4 推荐数据模型（可落地、最小改动）

> 完整 JSON Schema 与字段见 `02-knowledge-schema.md`；这里只给**管理相关**的最小集与关键不变量。

### 5.1 文件布局（在现有 `library/<id>/` 上增量，不搬家）

```
~/.dsh/bili-study/
  library/
    <videoId>/                    # 不变：BV1JHJD6fEU8-p1 / yt-dQw4w9WgXcQ
      knowledge.json              # 新：单视频唯一真源（schemaVersion:1）；兼容旧 JSON 亦可保留
      meta.json                   # 保留：列表快速摘要（从 knowledge 派生/兼容旧版）
      transcript.json summary.json notes.json cards.json quiz.json chat.json
      notes.md                    # 派生（带 sourceHash，旧则 stale）
      audio.m4a video.mp4 ...     # 媒体不搬
    concepts/<videoId>.json       # 概念图（schema-architect 负责）
    collections/<collectionId>.json
    user-state.json               # 学习状态：已看/收藏/置顶/复习/归档
    index.json                    # 可重建目录（列表+搜索）
    trash/<videoId>/              # 可选 P1：回收站（含 knowledge + 用户笔记；媒体可仅标记）
  settings.json                   # 不动；分享/同步时排除
```

### 5.2 `knowledge.json` 的管理字段（节选，示意；完整以 02 为准）

```jsonc
{
  "schemaVersion": 1,
  "id": "BV1JHJD6fEU8-p1",
  "source": { "platform": "bilibili", "url": "https://...", "title": "...", "author": "...", "duration": 297, "publishedAt": 1792100969 },
  "contentStage": "completed",              // 可派生：collected|transcribed|summarized|completed
  "tags": ["AI阅读", "工具"],               // 用户标签；可编辑
  "autoTags": ["TextFold", "认知负担"],      // AI 建议；采纳后才进 tags
  "collections": ["reading-tools"],          // 反向索引（真实关系存 collections）
  "generation": {
    "id": "gen-20261220-072029",
    "model": "deepseek/deepseek-chat",
    "promptVersion": "0.3.0",
    "transcriptHash": "sha256:...",          // 源转写指纹；变了则下游可能过期
    "createdAt": "2026-12-20T07:20:29Z"
  },
  "summary": { "text": "...", "lang": "zh" },
  "notes": { "title": "...", "overview": "...", "chapters": [ { "id": "ch-...", "start": 5, "title": "...", "points": [ { "id": "pt-...", "detail": "...", "evidence": [ { "t": 5, "quote": "..." } ] } ] } ], "concepts": [ { "id": "cp-...", "term": "...", "meaning": "...", "t": 1 } ] },
  "cards": [ { "id": "cd-...", "q": "...", "a": "...", "t": 5, "tag": "产品概览" } ],
  "quiz": [ { "id": "qz-...", "q": "...", "type": "choice", "options": ["..."], "answer": "B", "explain": "...", "t": 5 } ],
  "qa": [ { "id": "qa-...", "q": "...", "a": "...", "citations": [ { "t": 4.2, "end": 5.3, "text": "..." } ], "at": "..." } ],
  "userNotes": "",                          // 用户自己的总结/勘误（与 AI 生成隔离）
  "corrections": [ { "target": "chapter:ch-...|card:cd-...", "before": "...", "after": "...", "at": "...", "note": "..." } ]
}
```

**不变量**
- 每个 `chapters/points/concepts/cards/quiz/qa` 项有**稳定 `id`**（生成时一次性写入；重生成可复用 `hash(q+a)` 同键，供复习记录迁移）。
- `transcriptHash` / `generation.transcriptHash` 用来判断派生是否过期（`notes.md`、summary、cards 是否基于旧转写）；**旧转写变了要提示「可能过期」**而不是静默使用。
- 所有知识项的时间戳 `t` 必须落在 `[0, duration]` 且能对应到 `transcript.segments`（已知样本里 YT 6 张卡 `t=0` 是质量缺陷，见 schema 文档）。
- `meta.json` 可作为**派生/兼容层**（`listVideos` 仍能读旧库）：0.4 读 `knowledge.json` 优先，旧目录无 `knowledge.json` 时走迁移读取；写时双写或标 `legacy:true`（迁移策略见 §7）。

### 5.3 `collections/<collectionId>.json`（主题合辑）

```jsonc
{
  "schemaVersion": 1,
  "id": "reading-tools",
  "title": "AI 阅读工具",
  "description": "关于折叠阅读、认知负担与 AI 助读的工具与观点",
  "videoIds": ["BV1JHJD6fEU8-p1"],       // 只引用，不复制
  "pinned": false,
  "createdAt": "2026-12-20T08:00:00Z",
  "updatedAt": "2026-12-20T08:00:00Z"
}
```
- ID 规则：用户可读 slug（中文可保留），唯一性冲突加后缀；重命名只改 `title`，**不改 id**（引用稳定）。
- 合辑页由 `videoIds` join `index.json` 派生：数量、总时长、标签并集、已看/待复习统计、按 `createdAt` 排序的成员。
- 删合辑**不删视频**；删视频时从合辑 `videoIds` 移除（或保留 dangling 由读取时过滤——建议写入时清理并记 `updatedAt`）。
- 0.4 不做嵌套合辑、不做自动合辑、不做共享/多人编辑。

### 5.4 `user-state.json`（学习状态 + 复习）

```jsonc
{
  "schemaVersion": 1,
  "videos": {
    "BV1JHJD6fEU8-p1": {
      "viewedAt": "2026-12-20T08:10:00Z",     // 首次/最近打开
      "lastViewedAt": "2026-12-20T08:30:00Z",
      "lastTab": "cards",
      "favorite": true,
      "pinned": false,
      "archivedAt": null,
      "chaptersDone": ["ch-..."],             // 章节 id
      "quizAttempts": [ { "at": "...", "correct": 8, "total": 11 } ]
    }
  },
  "cards": {
    "cd-abc123": { "state": "learning", "lastGrade": "good", "lastReviewedAt": "2026-12-20T08:20:00Z", "dueAt": "2026-12-22T00:00:00Z", "reps": 2, "lapses": 0 }
  },
  "activity": [ { "at": "...", "type": "view|review|quiz|edit|collection_add", "videoId": "...", "n": 1 } ]  // 可截断最近 500 条
}
```
- **0.4 复习调度取最简**：三档「没记住 / 有点模糊 / 记住了」→ `dueAt = now + [10min, 1d, 3d]` 或按 `reps` 简单翻倍；**不承诺 FSRS**；每日上限默认 20。后续可把 `cards` 状态映射到 AnkiConnect 或接 FSRS。
- **记录粒度**：看闪卡答案不自动算「复习」——只有**自评**才记；打开视频只记 `viewedAt`；**「未看/已看」与「已掌握」分开**，不要用「看了」冒充「会了」。
- 写操作要**串行 + 原子写**（复用 `store.atomicWrite` 的临时文件+rename）；`user-state.json` 体积小，**整文件写**即可；多设备冲突 0.4 不做（见 `03`）。
- 迁就旧数据：没有 id 的旧卡按 `hash(q+a).slice(0,12)` 在读取时补 id（并在第一次写回时持久化），不丢用户进度。

### 5.5 检索与 `index.json`

- **`index.json` 字段**：`{ schemaVersion, generatedAt, entries: [{ id, title, author, platform, duration, createdAt, updatedAt, tags, topics, collections, contentStage, learningStage, hasSummary, hasNotes, cardCount, quizCount, dueCount, oneLine, searchBlob? }] }`。
- **0.4 搜索（先做，全部本地）**：
  1. 元数据（title/author/id/tags/collection 名）——即时过滤；
  2. **正文**：`summary.text` + `notes.overview/chapters[].title/summary/points[].detail` + `concepts[].term/meaning` + `cards[].q/a` + `quiz[].q` + `transcript` 的本地子串匹配。2 个样本全文只有 ~100 KB，最多几 MB 时 `JSON.stringify(index)` 缓存 + 命中行上下文即可，**不需要向量库**。可让 `store.search(query)` 在内存拼接 `searchText`（可从 knowledge.json 现场构建或写进 index 的 `searchBlob`，并注明可重建）。
  3. 结果高亮命中并给出 tab 定位（「命中：闪卡 3 / 原文 00:41」）；按 title/标签命中权重 > 正文。
  4. 过滤链保持现顺序：【平台】【内容/学习阶段】【标签/合辑】【收藏/归档】+ 搜索，全部取交集；空结果给条件摘要 + 清除。
- 0.5+ 再考虑：SQLite FTS5 / MiniSearch、向量嵌入（`sqlite-vec`/`LanceDB`）、跨视频语义问答（依赖 02 的 concept 图和 03 的存储）。

### 5.6 去重、版本、编辑、归档/删除（规则要点）

| 主题 | 规则 |
|---|---|
| **主键/去重** | `videoId` = 规范化源 ID：B 站 `BV...-pN`（分 P 各自独立知识文档），YouTube `yt-<11位>`。再次学习同 ID 是**更新同一文档**，不是新增。跨平台同名/同转写不自动合并：写 `contentHash = sha256(normalizedTranscript)`，`index` 发现相同哈希时在 UI 提示「可能重复，是否合并/建立关联」——**只提示不自动删**。B 站与 YouTube 搬运需用户决定主文档。 |
| **版本** | 生成类产物（summary/notes/cards/quiz）每次写入记录 `generation`（id/model/promptVersion/transcriptHash/time）。重生成前若已有内容，把旧值写入 `versions/<videoId>/<generationId>.json`（只保留最近 N=3 或「用户标记保留」的版本）。**默认展示最新**；回滚时只改指针（`activeGeneration`）。用户编辑不因重生成丢失：`userNotes`、`corrections` 独立存放，冲突时优先保留。 |
| **编辑/勘误** | 0.4 支持：改 `tags`、`userNotes`、对 `cards` 的 q/a 小改（存 `corrections`）、删除单条卡/题、重命名合辑。**不**做任意 AI 正文的自由富文本编辑（成本高、与「重新生成」冲突）；需要时用「更正记录」而非覆盖。用户可看到「已修改」标记 + 恢复 AI 原值。 |
| **归档** | `archivedAt` 时间戳；默认资料库不显示，可通过「已归档」筛选查看；归档不影响合辑引用与导出；可一键取消归档。 |
| **删除** | 0.4 P1：删除进 `trash/<videoId>/`（移目录，保留 `knowledge.json` 与用户笔记；媒体可仅回收/留待清理），列表显示回收站，支持恢复或「永久删除」；临时 `exports/` 同步清理。**必须二次确认 + 说明影响**（沿用 0.3.0 口径）。「删媒体、留笔记」独立入口，为省空间主诉求。 |
| **收藏/置顶** | `favorite`（书签，有「收藏」筛选）+ `pinned`（置顶列表顶部，最多 5 个，不自动排序）；均存 `user-state`。 |
| **最近/每日** | 「最近」来自 `user-state.lastViewedAt`（或回退 `knowledge.updatedAt`）；「每日复习」来自 `cards[].dueAt`；UI 首页两块：继续学习（最近 3–5） / 今日待复习 n 张。**不持久化「每日计划」**，派生即可。 |

---

## 6. 信息架构（0.4 建议 UI）

### 6.1 导航与页面

```
视频学习助手 v0.4
┌ 顶栏：标题 · 账号 pill · [设置] ─ 粘贴链接 [一键学习] [仅转写] ┐
├ 左栏（原资料库，补管理入口）：                         │
│   搜索（标题/作者/标签/正文；0.4 可标「全文」）            │
│   视图：[全部] [收藏] [待复习 n] [最近] [已归档]          │
│   平台筛选 | 标签 chips（可多选）| 合辑列表 [＋新建合辑]    │
│   列表行：标题 / 作者 / 平台 / 标签 · 学习状态 chip（收藏★）│
│   排序：最近更新 / 最近学习 / 时长                         │
├ 主区（三种页面，复用现 8 tabs）：                         │
│  ① 视频页（不变 8 tabs）＋ 头区新增：标签行、收藏/置顶、   │
│     归档、加入合辑；概览新增「学习状态」「上次学到」        │
│  ② 主题页 / 合辑：标题、简介、成员视频表（作者/时长/状态）、  │
│     聚合统计（总时长、已看 x/y、待复习 n）、标签并集、       │
│     核心收获摘要（标注来自某视频）                          │
│  ③ 今日复习：抽卡（问题→自评 3 档）、自测可重做、到期数     │
└ 设置仍 4 tabs；新增「数据与管理」可放存储 tab（备份/导出/回收站）
```

### 6.2 关键交互（最小集）

- **打标签**：视频页标题下加 tag chip +「＋」；输入时提示已有标签（autocomplete），支持从 AI 的 `autoTags` 一键采纳。**不用弹窗**。
- **加合辑**：视频头「加入合辑…」→ 选已有或新建；合辑页可拖/上下移动顺序、移除成员（只移除关系）。
- **搜索**：列表顶部搜索框不变；结果摘要显示命中位置；正文命中可跳到对应 tab。**不做**全局命令面板/高级查询语法。
- **复习**：视频页「闪卡」tab 增「开始复习」按钮 → 进入复习模式（一次一卡，显示问题→自评三档→下张）；「自测」增「重做」并记分数；每日复习入口在左栏。
- **归档/删除**：视频头「…」菜单：收藏、置顶、加入合辑、归档、删除（→回收站）。破坏性操作确认沿用 0.3.0 规范。
- **空态**：字段无数据时不显示 0 噪声；无合辑时提示「把同一主题的视频放进合辑」；复习无到期时「今天没有待复习的卡片」。

### 6.3 与分享 / Agent 的接口（详见 04）

- **选择集导出**：合辑 or 勾选的一组 `videoId` → 只读包（`manifest.json` + 每视频 `knowledge.json` + 可选 `notes.md`；**排除** `settings.json`、cookies、`user-state`、音视频除非用户勾选）。`manifest` 记 `schemaVersion`、生成时间、条目、`tags`、`collections`。
- **Agent 可读**：`video_study(action=list)` 增加返回 `tags/collections/learningStage`；新增只读 action（如 `search` / `collection`）或让 Agent 直接读 `index.json`（0.4 先做前者，稳定契约）。**不**把 cookie 或绝对路径放进返回。
- **跨工具**：0.4 做 Markdown（带 YAML frontmatter：title/tags/source/url/duration/published）+ Anki CSV 导出（`front\tback\ttags`）即可；Obsidian/Notion 同步放后面。

---

## 7. 分阶段路线与验收

### 0.4（建议 1 个迭代内，按顺序）

| # | 交付 | 验收（Given/When/Then 断言） |
|---|---|---|
| 1 | **数据模型落地**：`knowledge.json` + 稳定 id + `schemaVersion`；旧库读时迁移、写时升级 | 现有 2 个旧目录无需手工操作即可打开；`listVideos()` 仍返回 2 条；生成一个 id 写入；无数据丢失 |
| 2 | **标签 + 合辑 + `user-state`**（favorite/pin/archived/viewedAt） | 给 BV 加 2 个 tag、新建合辑放 1 个视频并重命名为「AI 阅读工具」→ 重启插件仍在；归档后默认列表消失、已归档可见；收藏筛选正确 |
| 3 | **搜索升级**：正文/标签/合辑；保留现筛选链 | 搜 "StretchText"（只在 notes/transcript 不只在标题）可命中 BV；搜 "AI 阅读工具" 命中合辑成员；搜不存在词有空态+清除 |
| 4 | **版本/过期**：`transcriptHash` + `notes.md` stale 标记；重生成保留上一版 | 重生成 notes 后旧版可回看；`notes.md` 标「待重新导出」或自动重写；用户 `userNotes` 不丢 |
| 5 | **复习最小闭环**：卡片 `id` + 自评三档 + `dueAt` + 每日队列 | 复习 3 张卡后刷新，`user-state` 有记录；到期卡再次出现；闪卡关闭再打开不会把「已看」误算成「已复习」；重生成 cards 后同 q+a 的复习记录保留 |
| 6 | **UI**：标签行、合辑页、视图切换（全部/收藏/待复习/最近/已归档）、复习模式 | 键盘可达；不破坏现有 8 tabs / 4 设置 tabs；200% 缩放不溢出（沿用 0.3.x a11y 规范） |
| 7 | **导出**：Markdown frontmatter（由 knowledge 派生）+（P1）Anki CSV、只读包 | 导出包含 tags/url/timestamps；不包含 cookie、settings、`user-state` |

### 0.5+（不在 0.4 承诺）

- 全文索引库（SQLite FTS5）、向量检索 / 跨视频语义问答、概念图交互（引用 02）。
- FSRS 调度 / 与 Anki 双向同步 / 错题本（`quizAttempts` 的错题重做）。
- 远端同步/多设备（03）、分享链接/多人协作（04）、MCP server。
- 自动合辑/自动标签（0.4 只做 AI 建议 `autoTags`，不自动生效）。
- 章节级阅读进度、学习时长统计、streak、提醒/日历。

### 需明确「不做」（0.4）

- 不做自动合并重复视频、不做自动主题聚类、不做共享/多用户权限、不做云存储本体、不做 Anki 内置克隆、不做 markdown 自由编辑器。

---

## 8. 风险、未知与需要验证的假设

| 风险 / 未知 | 说明 | 缓解 |
|---|---|---|
| **把「生成」当「学会」** | 0.3.0 已用 `hasSummary&&hasNotes` 叫「已学完」（`client.js:847`）；若沿用，用户会误以为学完 | 0.4 文案一律「已生成/资料完整」；学习状态单独显示且默认「未开始」；复习需主动自评 |
| **卡片/条目无稳定 ID** | 现 `cards[].q,a,t,tag` 裸数组，下标不稳定；重新生成会导致复习记录漂移 | 迁移时按 `hash(q+a)` 生成 id，写回；复习记录按 id；重生成同 q+a 保留 |
| **数据迁移双写不一致** | `meta.json` + `knowledge.json` 双源；中途崩溃 | 单写入口（store 层）；`atomicWrite`；`index.json` 可重建；`meta.json` 标为派生/兼容；迁移幂等（有 knowledge 就跳过） |
| **用户编辑被重生成覆盖** | 用户 `corrections`/`userNotes` 若与 AI 产物同文件，重生成即丢 | 分区（user 字段永不覆盖）；重生成写 `versions/` 指针；冲突时保留用户内容并提示 |
| **标签失控** | 自由标签出现「AI/ai/人工智能」分裂或几十个同义标签 | 用户标签 autocomplete + 归一化（trim/全半角/大小写）；AI 只建议 `autoTags`；0.4 不做层级与同义词表 |
| **合辑/视频引用不一致** | 删视频留下 dangling id；合辑页报错 | 读取时过滤不存在 id，写时清理；测试覆盖 |
| **复习调度「假装科学」** | 简化三档间隔不是 FSRS，可能被误认为科学记忆 | 文案明示「简化复习，非 FSRS」；0.5 再评估 FSRS 或接 Anki；保留 `reps/lapses` 便于以后升级 |
| **全文搜索性能** | 现有 2 个视频仅 100 KB；几百个视频（含转写）可能几十 MB | 0.4 先内存/索引子串；设定阈值（如 index > 2 MB 或 > 200 视频）再换 FTS；`searchBlob` 可重建 |
| **隐私/泄露到导出或远端** | 知识明文含个人笔记；同目录 `settings.json` 有 cookie | 导出白名单字段；排除 settings/cookies/user-state（除非用户显式勾选）；详见 03/04 |
| **「远端存储」的默认预期** | 用户可能以为已有云同步；实际 0.3.0 全本机 | 产品文案与设置页明示「仅本机」；0.4 给「导出/备份」入口，云端作为 03 的可选后续 |
| **未知** | 多设备单人同时用同一库的冲突模型未验证；Obsidian/Anki 真实往返未实测；`cards[].tag` 价值未经用户验证；「主题合辑 vs 只靠标签」哪种更常用需调研 | 0.4 先做最小真实验证（本机 2 样本 + 3~5 个假想主题）；收集使用数据后再定 0.5 |

**仍需验证的假设**：
1. 用户真的需要「主题合辑」而不是只要标签？→ 建议 0.4 两者都做最小版（合辑引用 + 标签），用使用数据裁剪。
2. 用户是否愿意手动打标签/自评复习？→ 若不愿，自动标签/每日复习靠默认值会失败；需把「一键加入合辑/一键采纳标签」做顺手。
3. `knowledge.json` 单文件随视频体积（几十 KB 文本）在几百视频规模下 `list` 是否够快？→ 用 `index.json` 缓存，压测 500 条再定。
4. 现有 2 个样本不代表语言/平台多样性（1 中文 ASR、1 英文歌曲字幕）；迁移与搜索需用更多样本验证。

---

## 9. 参考资料（抓取日期均为 2026-12-20；发布日期为页面标注）

1. **Introduction to the Zettelkasten Method** — Sascha Fast / Christian Tietze，Zettelkasten Method，2020-10-27。https://zettelkasten.de/introduction/ （原子性、结构笔记、连接优先于收藏）
2. **The PARA Method: The Simple System for Organizing Your Digital Life in Seconds** — Tiago Forte，Forte Labs，2023-02-24（页面标注更新 2026-04-15）。https://fortelabs.com/blog/para/ （Projects / Areas / Resources / Archives；行动性）
3. **Obsidian 1.9.0 Desktop changelog** — Obsidian，2025-05-21。https://obsidian.md/changelog/2025-05-21-desktop-v1.9.0/ （Bases：把任意一组笔记按 YAML 属性变成可筛选的数据库视图；数据仍是本地 Markdown）
4. **Properties** — Obsidian Help（官方文档，无显式日期）。https://obsidian.md/help/properties （properties / tags / YAML frontmatter）
5. **Introduction to Bases** — Obsidian Help（官方文档，无显式日期）。https://obsidian.md/help/bases （数据库式视图、筛选、排序）
6. **Tags / Backlinks** — Obsidian Help。https://obsidian.md/help/tags 、https://obsidian.md/help/plugins/backlinks （标签与反链）
7. **Anki Manual — Deck Options（FSRS 章节）** — Anki Docs，持续更新（抓取 2026-12-20）。https://docs.ankiweb.net/deck-options.html#fsrs （FSRS、desired retention 默认 90%、预设）
8. **What spaced repetition algorithm does Anki use? / Studying** — Anki Docs。https://docs.ankiweb.net/faqs/what-spaced-repetition-algorithm 、https://docs.ankiweb.net/studying.html （SM-2 与 FSRS、New/Learn/Due 状态）
9. **Database relations & rollups** — Notion Help。https://www.notion.com/help/relations-and-rollups （relation、rollup）
10. **Database views, filters, sorts & groups** — Notion Help。https://www.notion.com/help/views-filters-and-sorts （同库多视图）
11. **How to Increase Retention with Mastery** — Readwise Docs。https://docs.readwise.io/readwise/guides/mastery （高亮→Q&A/完形卡、主动回忆）
12. **Reviewing Your Highlights** — Readwise Docs。https://docs.readwise.io/readwise/docs/faqs/reviewing-highlights （Daily Review、Frequency Tuning）
13. **Snipd — Feature Overview** — Snipd。https://www.snipd.com/all-features （AI 章节/摘要、snips、Daily recap spaced repetition、同步 Readwise/Notion、导出 Markdown 到 Obsidian 等）
14. **NotebookLM: How to try Google's experimental AI-first notebook** — Google Blog（2023-07-12，2026-01 更新）。https://blog.google/innovation-and-ai/technology/ai/notebooklm-google-ai/ ；另参考 NotebookLM Help "Add or discover sources"（抓取超时，仅标题级：https://support.google.com/notebooklm/answer/16215270 ）
15. **Podwise Docs — Core Concepts / Getting Started** — Podwise（抓取超时，标题级摘要来自搜索片段：transcript、summary、mind map、keywords、highlights）。https://podwise.ai/docs/core-concepts

> 本地一手证据（代码/数据）：`dsh-bili-study/lib/store.js`（L37-59 列表与 summaryOf）、`lib/index.js`（L164-170 loadVideo、L184-206 export/delete）、`lib/analyze.js`（L302-325 notes.md 生成）、`lib/pipeline.js`（L113-125 / L269-280 meta 构造、L168 / L325 status）、`client/client.js`（L210-211 flashOpen/quizShow、L843-855 列表过滤）、`docs/design/02-product-spec.md` §8.2、`docs/design/03-qa-report.md`（导出过期、状态筛选）。数据实测目录：`C:\Users\Administrator\.dsh\bili-study\library\`（BV1JHJD6fEU8-p1、yt-dQw4w9WgXcQ）。
