# 02 · 收集物 Schema：一个视频的「完整知识」应包含什么、存成什么结构

> task-5 · 2026-12-20 · 面向 dsh-bili-study 0.3.0 现状与 0.4 建议（**仅设计文档，不修改产品代码**）
> 配套：`01-kb-management.md`（知识库组织/分类/复盘/生命周期）、`03-remote-storage.md`、`04-sharing.md`。本文只回答「收集物」这一层：**一个视频的完整知识 = 什么 + 如何落盘 + 如何校验 + 如何迁移**。

## 0. 一页纸结论（TL;DR）

1. **现状不是「一个知识对象」，而是 8 个文件 + 2 个隐式状态源。** 0.3.0 的 `library/<id>/` 有 `meta.json / transcript.json / summary.json / notes.json / cards.json / quiz.json / chat.json / notes.md` 加媒体文件；没有 schema 版本、没有生成模型/输入哈希/人工编辑标记、没有概念/主题 ID、没有跨视频关系、没有资产清单（只有绝对路径 `meta.files`）。「知识」与「列表索引」「导出视图」混在 `meta.json` 和 `notes.md` 里。
2. **建议单视频唯一真源 `knowledge.json`（schemaVersion 1），按五层覆盖**：`source`（来源身份/版权）→ `materials`（逐字稿 + 资产）→ `knowledge`（summary / notes / flashcards / quiz / qa）→ `classification`（tags/topics/concepts/difficulty/language）→ `provenance + lifecycle`（溯源/质量/审阅/可见性）。它把现有 7 个 JSON 收进一个可校验对象，同时**保留旧文件只读兼容**，`meta.json` 降级为列表摘要缓存，`notes.md` 降级为可重建的派生视图。
3. **现状实测的两类硬伤直接写进 schema**：(a) **`notes.md` 会过期**——两个样本的 `notes.md` 都不是当前 `notes.json` 的导出（生成于 14:30/15:18，而 notes/summary/cards/quiz 在 15:20–15:23 被重新生成）；schema 用 `derived.notesMd {sha256, inputs[]}` + `NOTES_MD_STALE` 校验规则把「过期」变成一个**可检测状态**。(b) **时间戳没有可信度字段**——B 站样本 45 条 evidence 全为逐字子串，但 YouTube 样本 24 条里 1 条引文不在转写稿（`t=109` 的 “Inside we both know…” 实际出现在 69.12s 与 145.28s，且少了 “on”），另有 6 张卡片 `t=0`、1 道题 `t=0`；schema 用 `evidence {source,status,anchorMethod}` 与 `provenance.inputs` 把「视频里说的」与「根据简介/模型先验的」分开。
4. **跨视频关联不复制内容**：概念是全库共享实体（`concepts/c_<slug>.json` 为源，视频里只引用 id），主题是受控词表 `t_<slug>`，视频间关系在 `relations[]`（`same-topic / prerequisite / extends / contradicts / related / part-of / same-author`）；embedding 只作为**可选派生索引**（按模型+文本哈希命名，可删可重建），不进 `knowledge.json` 权威内容。
5. **迁移是纯派生、可回滚**：`migrate --from 0.3.0` 从 8 个文件生成 `knowledge.json`，旧文件保留为只读兼容；迁移器不改写 `notes.md`，而是给当前 `notes.md` 记哈希并在发现过期时标 `needsReview`、让 UI 显示「重新导出」。未知字段保留（forward-compatible）。

---

## 1. 现状基线（0.3.0 实测，非推测）

### 1.1 现有文件与字段（源码 + 两个样本直读）

| 文件 | 当前字段（实测） | 语义角色 | 问题（→ schema 中的处理） |
|---|---|---|---|
| `meta.json` | `id, platform, bvid/aid/cid\|vid, page, pages, title, author, authorMid, duration, cover, desc, stats, pubdate, url, status, transcriptSource, transcriptChars, summary{chars,createdAt}, notes{title,chapters}, cardCount, createdAt, updatedAt, error, files{audio,video,mp4}`；YouTube 另有 `subtitleLangs, autoCaptionLangs` | 来源元数据 + 列表摘要 + 产物完成度缓存 + 绝对文件路径 | 一文件多语义；`summary/notes` 只记 chars/count 而非哈希；`files` 写绝对路径（不可移植、不能进共享包）；缺 `license/rights`；无 `quizCount/chatCount`；`status` 只有 `transcribed`（不表达总结/笔记完成度）→ 拆为 `source` + `provenance` + `derived`，`meta.json` 只留列表投影 |
| `transcript.json` | `{source, language, duration, segments[{start,end,text}]}`；B 站 84 段 / 1256 字；YouTube 61 段 / 2029 字 | 原始材料（逐字/字幕） | 无段 id；无 `sourceType`（ASR vs 人工字幕 vs 自动字幕，只靠 `source` 前缀字符串约定）；ASR 的 `model/版本` 未落盘（`local-whisper` 不知道是 base/small/medium）；无生成时间；`duration` 与 `meta.duration` 不一致（样本：transcript 296.256 vs meta 297）→ `materials.transcript` 增加段 id、`sourceType`、`engine`、`createdAt`；`durationSec` 用 transcript 自身值，`source.durationSec` 用平台值 |
| `summary.json` | `{text (Markdown 七小节), lang, createdAt}`；~1.5 KB | 结构化知识（summary） | Markdown 是自由文本，无法逐条校验时间戳，也无 evidence；`lang` 恒 `zh` 未度量；无模型名 → `knowledge.summary {format:markdown, text, language, provenance}`；首版保持 Markdown 文本以兼容 UI |
| `notes.json` | `{title, overview, chapters[{start,title,summary,points[{title,detail,evidence[{t,quote}]}]}], concepts[{term,meaning,t}], formulas[{name,value,note,t}], tips[], takeaways[], createdAt}` | 结构化知识（主知识） | **无 ids**（无法被引用/标注/回链）；evidence 只有 `{t,quote}`（无 end、无 verified 状态）；`tips/takeaways` 是裸字符串无时间；`concepts[].term` 不是稳定 id；**无模型与 prompt 版本**；`chapters[].start` 被 `repairNotesTimestamps` 改成最小 evidence 时间（与章节真正起点可能偏差）；无 `endSec` → 本 schema 补 `id/endSec/evidence.source+status/atSec` + `provenance` |
| `cards.json` | 18 / 23 张，`[{q,a,t,tag}]` | 闪卡 | 无 id、无 difficulty、无 evidence；**YouTube 6/23 张 `t=0`**（内容来自简介，不是转写）；`tag` 是自由词 → `flashcards.items[{id,question,answer,tag,atSec,difficulty,source,evidence[]}]`，`source:description` 区分 |
| `quiz.json` | 11 / 10 道，`[{q,type:choice\|short,options[],answer,explain,t}]` | 测验 | **选项格式跨平台不一致**：B 站 7 道 choice 的 options 自带 `A. ` 前缀且 `answer:B`；YouTube 7 道 options 无前缀、`answer:B`。当前导出 `renderNotesMarkdown` 会再补 `A. ` → B 站将出现 `A. A. …`；且 YouTube 1 道题 `t=0`。→ schema 规定 `options:[{key:A,text:…}]`，**text 不含 key 前缀**，`answer:{key}` 或 `{text}` |
| `chat.json` | 1 条/样本，`[{q,a,citations[{t,end,text}],at}]`，最多 100 条 | 问答（按需生成） | 无 id；`citations` 只是检索召回的前 10 段（`rankSegments`），**不等于回答真正引用的范围**；回答里的 `[mm:ss]` 没有映射到 citations → `qa.items[{id,question,answer,askedAt,citations[],retrieved[],rating,provenance}]`，citations 与 retrieved 分开 |
| `notes.md` | 由 `opExport` 一次性 `writeFile` 生成（`lib/index.js:184-192`），~9.9 KB / ~6.3 KB；含 AI 总结、笔记、闪卡、自测、原文五节 | 导出视图 | **不会自动重写**；样本中 `notes.md` mtime 早于 notes/summary/cards/quiz 的重生成，标题仍是旧版（`**主题**：TextFold：用折叠降低认知负担的阅读工具` vs notes.json 现标题 `TextFold：可折叠文本阅读工具`）。B 站 md 仍含旧一代 16 卡 / 11 题（与当前 18 卡不一致）；YouTube md 已无闪卡/自测段 → schema 用 `derived.notesMd` + `NOTES_MD_STALE` 检测 |
| 媒体 `audio.m4a` / `video.mp4` / `video.m4s` / `cover.webp` | 样本：B 站 audio 4.05 MB + m4s 3.87 MB + mp4 8.11 MB；YouTube audio 3.45 MB + mp4 29.97 MB + cover 28.6 KB | 原始材料（可重建） | 是否保留由 `transcribe.keepMedia` 一次性决定，无清单、无哈希、无「只删媒体留笔记」；`cover` 在 B 站是外链 URL、在 YouTube 是本地路径 → `materials.assets[{role,path,sha256,sizeBytes,retention,regenerable}]`，**统一相对路径** |
| `settings.json` v2 | `{schema:2, bili:{cookie,uid,nickname,loginSource,loginAt,lastVerifiedAt,lastVerifyOk}, youtube:{proxy,cookiesPath,maxHeight}, transcribe:{asrModel:small,language:zh,keepMedia:true}, provider, model}` | 配置 | **不属于知识收集物**。schema 不存凭据/代理/cookie；只在 `provenance` 记用了哪个 provider/model 与非敏感参数（asrModel、language） |

**当前 library 的隐性事实**（来自 `lib/store.js`、`lib/index.js`、`lib/pipeline.js`、`lib/analyze.js` 直读）：

- `store.js`：`getVideo` 读 `meta/transcript/summary/notes/cards`，`index.js:loadVideo` 再补 `quiz/chat`；**无 schema 版本读取逻辑**，只有 `try JSON.parse catch fallback`。
- `atomicWrite` 用「写 `.tmp` → rename」，但只对 JSON 生效；`notes.md` 用 `fs.writeFile` 直接写。
- `pipeline.js:138-140/294-296`：`transcript.source` 编码为 `bilibili-subtitle:<lang>` / `youtube-sub:<lang>` / `youtube-auto:<lang>` / `local-whisper`；**local-whisper 不记 asrModel**，也无语言置信度。
- `analyze.js:172-195 repairNotesTimestamps`：会用 `snapToTranscript` 把 evidence 时间吸附到最相似段（score≥0.38），并把 chapter.start 改写为最小 evidence 时间——**时间戳是修复过的**，不是模型原始值；这类改写未落盘。
- `index.js:109-111/121-124`：summary/notes 每次生成更新 `meta.summary/{chars,createdAt}`；cards 更新 `cardCount`；**quiz/chat 不写 meta**，`updatedAt` 只在 summary/notes/cards 后变。
- 导出快照 `exports/<id>-<action>.json` 是任务返回值的副本（含 `meta` 绝对路径），不等于知识真源。

### 1.2 两个样本的量化对照（建议作为迁移验收夹具）

| 指标 | B 站 `BV1JHJD6fEU8-p1` | YouTube `yt-dQw4w9WgXcQ` |
|---|---|---|
| 时长 / 转写段 / 字数 | 297s / 84 段 / 1256 字 | 213s / 61 段 / 2029 字 |
| 转写来源 | `local-whisper`（ASR，中文） | `youtube-sub:en`（人工英文字幕） |
| 章节 / 知识点 / evidence | 6 / 12 / 45 | 4 / 8 / 24 |
| evidence 逐字子串命中 | 45/45 | **23/24**（1 条未命中，见 §6.1） |
| concepts / formulas / tips / takeaways | 6 / 0 / 2 / 5 | 3 / 0 / 2 / 3 |
| 闪卡（`t=0` 数） | 18（0） | 23（**6**） |
| 测验 choice/short（`t=0` 数） | 11（7/4，0） | 10（7/3，**1**） |
| 测验选项是否自带 `A. ` 前缀 | **7/7 是** | **0/7**（全无前缀） |
| 问答条数 / citations | 1 / 10 | 1 / 10 |
| `notes.md` mtime vs 当前产物 | 14:30:29 vs notes 15:20:37（**过期**） | 15:18:08 vs notes 15:23:36（**过期**） |
| `notes.md` 是否含现标题 / 当前闪卡与测验 | 否；含旧 18 卡/11 题 | 否；**无闪卡/自测段** |
| 媒体（保留） | audio 4.05 MB + m4s 3.87 MB + mp4 8.11 MB | audio 3.45 MB + mp4 29.97 MB + cover 28.6 KB |

> 这些数字是 **schema 校验与迁移验收的 golden 输入**：迁移后必须逐项可复现；不得把样本内容当测试数据提交（含版权内容）。

---

## 2. 一个视频的「完整知识」内容模型

设计原则：**证据先于结论**（每条可回查时间点）；**原始物不可变、派生可重建**；**人工编辑一等公民**（不静默覆盖）；**可移植**（相对路径、无凭据、无绝对路径）；**向前兼容**（未知字段保留）。

### 2.1 五层 + 两轴（MECE 检查点）

```
knowledge.json (schemaVersion: 1)
├─ 身份 Identity ...... id, revision, createdAt/updatedAt, schemaVersion, kind
├─ source ............. 平台/视频 ID/分P/规范 URL/标题/作者/时长/发布时间/简介/统计/版权许可
├─ materials .......... transcript（段+来源+语言+引擎+段数/字数）+ assets[]（角色/相对路径/sha256/retention）
├─ knowledge .......... summary / notes(chapters→points→evidence; concepts; formulas; tips; takeaways) / flashcards / quiz / qa
├─ classification ..... tags(人工) / autoTags(AI 建议) / topics[] / conceptIds[] / entities[] / difficulty / language
├─ relations[] ........ 跨视频关系（不复制内容）
├─ derived ............ notesMd{path,sha256,generatedAt,inputs[]} + 其它重建视图（embedding 索引指针等）
├─ provenance ......... 每个产物各带 {createdAt, model, promptId, pipelineVersion, inputs[], humanEdited, editedAt}；bundle 级 pluginVersion + 迁移信息 + warnings
├─ lifecycle .......... visibility, review{needsReview,reasons[]}, archivedAt, purgeAfter
└─ extensions ......... 未知扩展原样保留
```

**两轴**（与 `01-kb-management.md` 对齐）：

- **内容阶段 `contentStage`**：`collected → transcribed → summarized → completed`。是**物化投影**（可由「transcript 存在？summary+notes 存在？cards+quiz 存在？」重算），不写历史；`partial` 用 `knowledge.* == null` + `provenance.warnings` 表示。旧 `meta.status` 保留只读，不再新增语义。
- **学习阶段 `learningStage`**（`unseen → viewed → reviewing → reviewed`）与复习排程**不写入 `knowledge.json`**，而在 `library/user-state.json`（见 `01` 文档）——重新生成知识不能清掉用户的学习进度。
- **归档 `lifecycle.archivedAt`** 是独立标记，不是内容阶段。


### 2.2 必须收集的字段清单（按问题「应该收集什么」回答）

| 大类 | 字段（最终落点） | 必填？ | 来源 | 现状是否有 |
|---|---|---|---|---|
| 来源身份 | `platform, canonicalKey, videoId, part, partCount, url, title, author{name,id,url}, durationSec, publishedAt, publishedPrecision, description, identifiers{...}, stats, capturedAt` | 是（`stats/identifiers` 可选） | `meta.json` + 平台 API | 大部分有；**缺 canonicalKey（含 platform+part）、author.id 归一、publishedPrecision** |
| 版权/许可 | `rights{license, licenseUrl, copyrightHolder, attribution, termsUrl, status, usageNote}` | 是（`license:"unknown"` 合法） | 人工声明优先，缺省 `unknown` | **完全没有** → 新增；默认 `unknown` 不是「无版权」，共享/导出时须提示 |
| 逐字稿 | `materials.transcript{source, sourceType, language, durationSec, engine{name,model,version}, createdAt, segmentCount, charCount, segments[{id,startSec,endSec,text}], warnings[]}` | 转写后必填（可为 `null` 表示未转写） | `transcript.json` | 有主体；**缺 id/sourceType/engine/createdAt** |
| 字幕来源 | `transcript.sourceType: asr\|human-caption\|auto-caption` + `source` 旧标签 + `engine` | 是 | 由 `source` 推导 | 仅字符串约定 |
| 媒体保留 | `materials.assets[{role:"audio"\|"video"\|"cover"\|"attachment", path, mime, sizeBytes, sha256, retention:"keep"\|"rebuild"\|"cleanup", regenerable}]` | 可选（`assets:[]` 合法） | 文件扫描 | **只有 `files` 绝对路径**；无 hash/role/retention |
| 可清理性 | `asset.retention` + `regenerable`：`keep`（用户留档）/`rebuild`（可再生但保留）/`cleanup`（可删）；**「只删媒体留笔记」= 删 assets 中 `role in audio,video` 并写清理记录；`knowledge.json` 与 transcript 不动** | 是（每 asset） | 采集时设置/用户操作 | 未做（0.3.1 候选） |
| 总结 | `knowledge.summary{format:"markdown", text, language, provenance}` | 可选 | `summary.json` | 有，缺 model/provenance |
| 笔记骨架 | `knowledge.notes{title, overview, chapters[{id,startSec,endSec,title,summary,points[{id,title,detail,evidence[]}]}], concepts[], formulas[], tips[], takeaways[], provenance}` | 可选 | `notes.json` | 有主体；**无 id/endSec/evidence.source、concepts 无 id** |
| 概念 | `notes.concepts[{id:"c_<slug>", term, aliases[], meaning, atSec, evidence[]}]`；全库概念实体另存 `concepts/<id>.json` | 可选 | `notes.json` + 归并 | 有 term/meaning/t；**无稳定 id、无 aliases、无跨视频归并** |
| 公式/参数 | `notes.formulas[{id,name,value,note,atSec,evidence[]}]` | 可选 | `notes.json` | 有 |
| 要点/提醒 | `notes.tips[]`, `notes.takeaways[]` 改为 `{id,text,evidence[]}`（旧版是裸字符串） | 可选 | `notes.json` | 有但无 id/时间 |
| 闪卡 | `knowledge.flashcards{items[{id,question,answer,tag,atSec,difficulty,source,evidence[]}], provenance}` | 可选 | `cards.json` | 有；**无 id/difficulty/source/evidence** |
| 测验 | `knowledge.quiz{items[{id,type:"choice"\|"short",question,options[{key,text}],answer{key?\|text?},explanation,atSec,difficulty,evidence[]}], provenance}` | 可选 | `quiz.json` | 有，但 **options 前缀不一致（实测）** |
| 问答 | `knowledge.qa.items[{id,question,answer,askedAt,citations[],retrieved[],rating,provenance}]` | 可选（`items:[]`） | `chat.json` | 有，无 id；citations 与 retrieved 未区分 |
| 引用时间戳 | 所有 `evidence{id,atSec,endSec?,quote,source,status,segmentIds[],anchorMethod}` | 每条 evidence 是 | notes/cards/quiz/qa | 只有 `{t,quote}`（notes）/`{t}`（cards/quiz）/`{t,end,text}`（chat citations） |
| 标签 | `tags[]`（人工，唯一可写）；`autoTags[]`（AI 建议，不覆盖） | 是（可空数组） | 人工 + AI | **无**（只有 cards.tag 自由词） |
| 主题 | `classification.topics[{id:"t_<slug>", label, confidence?}]` + `conceptIds[]` + `entities[]` | 是（`topics` 可空） | 人工 + AI | **无** |
| 语言 / 难度 | `classification.language`、`classification.difficulty: intro\|intermediate\|advanced\|unknown` | 是（unknown 合法） | 转写语言 / AI / 人工 | 语言只在 transcript；难度无 |
| 实体索引 | `classification.entities[{name, kind, ref?}]`（人物/机构/工具/作品/术语） | 可选 | AI/人工 | 无 |
| 向量（可选） | **不进 knowledge.json**：`derived.embedding = {indexId, model, dim, vectorHash}` 只作指针；向量文件 `indexes/embeddings/<model>/<id>.f32` 或外部向量库 | 可选 | 检索管线 | 无 |
| 质量/溯源 | 每个产物 `provenance{createdAt, model{provider,model}\|null, promptId, pipelineVersion, runId, inputs[{ref,sha256}], humanEdited, editedAt, editNote}`；bundle 级 `provenance{pluginVersion, pipelineVersion, capturedAt, migratedFrom, warnings[]}` | 是 | 生成时写入 | **完全没有模型名/哈希/人工编辑** |
| 审阅状态 | `lifecycle{visibility:"private"\|"unlisted"\|"public", review{needsReview, reasons[], lastReviewedAt, lastReviewedBy}, archivedAt, purgeAfter}` | 是 | 校验/人工 | 无 |
| 关系 | `relations[{type, targetId, note?, confidence?, origin:"human"\|"auto"}]` | 可选 | 人工/AI+确认 | 无 |
| 导出视图 | `derived.notesMd{path:"notes.md", sha256, generatedAt, inputs[]}` | 可选 | 导出时写 | **有文件无元数据 → 过期不可检** |

### 2.3 「不收集」清单（边界很重要）

- **Cookie / SESSDATA / cookies.txt / 代理 URL / 登录扫码 URL**：任何 knowledge、导出、索引、日志、共享包中都不出现（与 02 product spec §7.2/§7.3 一致）；`provenance` 只写 `provider/model` 名称。
- **账户数据**（收藏夹、关注、历史、评论、弹幕）：0.3.0 未采集，schema 不预留成必填；将来若做，放独立 `engagement` 命名空间且默认不导出。
- **绝对路径**（`C:\Users\...`）、临时签名 URL、易失效的 `cover` 外链：`source.thumbnailUrl` 只是来源记录；资产一律相对路径 + sha256。
- **embedding 向量本体**不进 `knowledge.json`（体积大、模型相关、可重建）；只留派生指针。
- **用户学习进度/答案正确率**不进内容真源（在 `user-state.json`，与 01 对齐）。

---

## 3. 落盘布局：knowledge.json / index.json / concepts / manifest

### 3.1 目录（0.4 建议；0.3.0 目录保持不动）

```
~/.dsh/bili-study/
├─ library/
│  ├─ index.json                      # 可重建列表目录（从各 knowledge.json 派生；非真源）
│  ├─ BV1JHJD6fEU8-p1/
│  │  ├─ knowledge.json               # ★ 单视频唯一真源（本文 schema）
│  │  ├─ transcript.json              # 0.3.0 旧文件：迁移后保留为只读镜像（兼容旧客户端/工具）
│  │  ├─ summary.json notes.json cards.json quiz.json chat.json meta.json  # 同上，只读兼容
│  │  ├─ notes.md                     # 派生导出（derived.notesMd 记账）
│  │  └─ assets/                      # audio.m4a video.mp4 video.m4s cover.webp（或继续留在目录根，以 assets[].path 为准）
│  ├─ concepts/
│  │  └─ c_textfold.json              # 全库概念实体（term/aliases/definition/参见）；视频里只引用 id
│  ├─ topics.json                     # 主题词表（id/label/parentId/aliases）
│  ├─ collections/<collectionId>.json # 合辑（kb-manager 负责，引用 videoId，不复制内容）
│  ├─ user-state.json                 # 学习/复习状态（不在本文 schema 内）
│  └─ trash/<id>/                     # 软删（kb-manager 负责）
├─ indexes/                           # 可删可重建：embeddings / 全文索引
└─ exports/                           # 任务快照（已有；非真源）
```

**为什么不是把 8 个文件原地改成 1 个**：0.3.0 客户端/工具/任务仍按旧路径读；0.4 引入 `knowledge.json` 作为真源时，旧文件保留为只读镜像（由迁移器或写入器双写，直到 0.5 移除）。这样回滚只需删 `knowledge.json`。

### 3.2 `knowledge.json` JSON Schema 草案（Draft 2020-12，可直接落地）

> 已用 `jsonschema`（Draft202012Validator）验证：schema 自身合法；用真实 B 站样本生成的实例 0 errors；6 个负面用例（缺 `startSec`、错 `schemaVersion`、choice 无 `answer.key`、绝对路径、非法枚举、多余顶层字段）均被拒绝。
> 下方为完整 schema；`$id` 为占位，落盘时放 `schemas/knowledge-1.schema.json` 并加到 `package.json#files`。

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://dsh-bili-study.local/schemas/knowledge-1.schema.json",
  "title": "dsh-bili-study · 单视频知识对象 knowledge.json · schemaVersion 1",
  "description": "一个视频的完整知识（source + materials + knowledge + classification + provenance + lifecycle）。时间单位为秒；文件路径相对 bundle 根；不包含任何凭据。",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schemaVersion",
    "kind",
    "id",
    "revision",
    "createdAt",
    "updatedAt",
    "contentStage",
    "source",
    "materials",
    "knowledge",
    "tags",
    "autoTags",
    "classification",
    "provenance",
    "lifecycle"
  ],
  "properties": {
    "schemaVersion": {
      "const": 1
    },
    "kind": {
      "const": "video-knowledge"
    },
    "id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{1,80}$",
      "description": "稳定的本地 bundle id；沿用 library 目录名，不随平台改版而变"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string",
      "format": "date-time"
    },
    "updatedAt": {
      "type": "string",
      "format": "date-time"
    },
    "contentStage": {
      "enum": [
        "collected",
        "transcribed",
        "summarized",
        "completed"
      ],
      "description": "物化投影，可由存在性重算"
    },
    "source": {
      "$ref": "#/$defs/source"
    },
    "materials": {
      "$ref": "#/$defs/materials"
    },
    "knowledge": {
      "$ref": "#/$defs/knowledge"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 40
      },
      "uniqueItems": true,
      "description": "用户/策展标签（唯一人工可写）"
    },
    "autoTags": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 40
      },
      "uniqueItems": true,
      "description": "AI 建议标签；不覆盖用户 tags"
    },
    "classification": {
      "$ref": "#/$defs/classification"
    },
    "relations": {
      "type": "array",
      "items": {
        "$ref": "#/$defs/relation"
      }
    },
    "derived": {
      "$ref": "#/$defs/derived"
    },
    "provenance": {
      "$ref": "#/$defs/bundleProvenance"
    },
    "lifecycle": {
      "$ref": "#/$defs/lifecycle"
    },
    "extensions": {
      "type": "object",
      "description": "生产方扩展；消费者必须原样保留"
    }
  },
  "$defs": {
    "provenance": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "createdAt",
        "humanEdited",
        "inputs"
      ],
      "properties": {
        "createdAt": {
          "type": "string",
          "format": "date-time"
        },
        "model": {
          "anyOf": [
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "provider",
                "model"
              ],
              "properties": {
                "provider": {
                  "type": "string",
                  "minLength": 1
                },
                "model": {
                  "type": "string",
                  "minLength": 1
                }
              }
            },
            {
              "type": "null"
            }
          ]
        },
        "promptId": {
          "type": "string",
          "minLength": 1
        },
        "pipelineVersion": {
          "type": "string"
        },
        "runId": {
          "type": "string"
        },
        "inputs": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "ref",
              "sha256"
            ],
            "properties": {
              "ref": {
                "type": "string",
                "minLength": 1
              },
              "sha256": {
                "type": "string",
                "pattern": "^sha256:[a-f0-9]{64}$"
              }
            }
          }
        },
        "humanEdited": {
          "type": "boolean"
        },
        "editedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "editNote": {
          "type": "string"
        }
      }
    },
    "evidence": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "source",
        "status",
        "quote"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "atSec": {
          "type": "number",
          "minimum": 0
        },
        "endSec": {
          "type": "number",
          "minimum": 0
        },
        "quote": {
          "type": "string",
          "minLength": 1
        },
        "source": {
          "enum": [
            "transcript",
            "description",
            "metadata",
            "external",
            "unknown"
          ]
        },
        "status": {
          "enum": [
            "verified",
            "fuzzy",
            "unresolved",
            "unverified"
          ]
        },
        "segmentIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "note": {
          "type": "string"
        },
        "anchorMethod": {
          "enum": [
            "model",
            "snapped",
            "manual",
            "none"
          ]
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "source": {
                "const": "transcript"
              }
            },
            "required": [
              "source"
            ]
          },
          "then": {
            "required": [
              "atSec"
            ]
          }
        }
      ]
    },
    "inputRef": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "ref",
        "sha256"
      ],
      "properties": {
        "ref": {
          "type": "string",
          "minLength": 1
        },
        "sha256": {
          "type": "string",
          "pattern": "^sha256:[a-f0-9]{64}$"
        }
      }
    },
    "author": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "name"
      ],
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1
        },
        "id": {
          "anyOf": [
            {
              "type": "string"
            },
            {
              "type": "null"
            }
          ]
        },
        "url": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "rights": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "license",
        "status"
      ],
      "properties": {
        "license": {
          "type": "string",
          "minLength": 1,
          "description": "unknown | all-rights-reserved | CC-BY-4.0 | ..."
        },
        "licenseUrl": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "copyrightHolder": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "attribution": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "termsUrl": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "status": {
          "enum": [
            "unknown",
            "declared",
            "verified"
          ]
        },
        "usageNote": {
          "type": "string"
        }
      }
    },
    "source": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "platform",
        "canonicalKey",
        "videoId",
        "part",
        "partCount",
        "url",
        "title",
        "author",
        "durationSec",
        "publishedAt",
        "publishedPrecision",
        "description",
        "capturedAt",
        "rights"
      ],
      "properties": {
        "platform": {
          "enum": [
            "bilibili",
            "youtube"
          ]
        },
        "canonicalKey": {
          "type": "string",
          "pattern": "^(bilibili:BV[0-9A-Za-z]{10}:p[1-9][0-9]*|youtube:[A-Za-z0-9_-]{11})$"
        },
        "videoId": {
          "type": "string",
          "minLength": 1
        },
        "part": {
          "type": "integer",
          "minimum": 1
        },
        "partCount": {
          "type": "integer",
          "minimum": 1
        },
        "url": {
          "type": "string",
          "minLength": 1
        },
        "title": {
          "type": "string",
          "minLength": 1
        },
        "author": {
          "$ref": "#/$defs/author"
        },
        "durationSec": {
          "type": "number",
          "minimum": 0
        },
        "publishedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "publishedPrecision": {
          "enum": [
            "second",
            "day",
            "month",
            "year",
            "unknown"
          ]
        },
        "description": {
          "type": "string"
        },
        "descriptionTruncated": {
          "type": "boolean"
        },
        "identifiers": {
          "type": "object",
          "additionalProperties": {
            "type": [
              "string",
              "number",
              "null"
            ]
          }
        },
        "stats": {
          "type": "object",
          "additionalProperties": {
            "type": [
              "number",
              "string",
              "null"
            ]
          }
        },
        "statsCapturedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "thumbnailUrl": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "capturedAt": {
          "type": "string",
          "format": "date-time"
        },
        "rights": {
          "$ref": "#/$defs/rights"
        }
      }
    },
    "transcriptSegment": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "startSec",
        "endSec",
        "text"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "startSec": {
          "type": "number",
          "minimum": 0
        },
        "endSec": {
          "type": "number",
          "minimum": 0
        },
        "text": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "transcript": {
      "anyOf": [
        {
          "type": "null"
        },
        {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "source",
            "sourceType",
            "language",
            "durationSec",
            "segments",
            "segmentCount",
            "charCount"
          ],
          "properties": {
            "source": {
              "type": "string",
              "minLength": 1,
              "description": "旧标签，如 local-whisper | bilibili-subtitle:<lang> | youtube-sub:<lang> | youtube-auto:<lang>"
            },
            "sourceType": {
              "enum": [
                "asr",
                "human-caption",
                "auto-caption",
                "platform-unknown"
              ]
            },
            "language": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ]
            },
            "durationSec": {
              "type": "number",
              "minimum": 0
            },
            "engine": {
              "anyOf": [
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string"
                    },
                    "model": {
                      "anyOf": [
                        {
                          "type": "string"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "version": {
                      "anyOf": [
                        {
                          "type": "string"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    }
                  }
                },
                {
                  "type": "null"
                }
              ]
            },
            "createdAt": {
              "type": "string",
              "format": "date-time"
            },
            "segmentCount": {
              "type": "integer",
              "minimum": 1
            },
            "charCount": {
              "type": "integer",
              "minimum": 0
            },
            "segments": {
              "type": "array",
              "minItems": 1,
              "items": {
                "$ref": "#/$defs/transcriptSegment"
              }
            },
            "warnings": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          }
        }
      ]
    },
    "asset": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "role",
        "path",
        "retention"
      ],
      "properties": {
        "role": {
          "enum": [
            "audio",
            "video",
            "cover",
            "attachment"
          ]
        },
        "path": {
          "type": "string",
          "pattern": "^(?!/)(?![A-Za-z]:)(?!.*\\.\\.).+$",
          "description": "相对 bundle 根；禁止绝对路径、盘符、.."
        },
        "mime": {
          "type": "string"
        },
        "sizeBytes": {
          "type": "integer",
          "minimum": 0
        },
        "sha256": {
          "type": "string",
          "pattern": "^sha256:[a-f0-9]{64}$"
        },
        "retention": {
          "enum": [
            "keep",
            "rebuild",
            "cleanup"
          ]
        },
        "regenerable": {
          "type": "boolean"
        },
        "width": {
          "type": "integer",
          "minimum": 1
        },
        "height": {
          "type": "integer",
          "minimum": 1
        },
        "durationSec": {
          "type": "number",
          "minimum": 0
        },
        "note": {
          "type": "string"
        }
      }
    },
    "materials": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "transcript",
        "assets"
      ],
      "properties": {
        "transcript": {
          "$ref": "#/$defs/transcript"
        },
        "assets": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/asset"
          }
        }
      }
    },
    "knowledge": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "summary",
        "notes",
        "flashcards",
        "quiz",
        "qa"
      ],
      "properties": {
        "summary": {
          "anyOf": [
            {
              "type": "null"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "format",
                "text",
                "language",
                "provenance"
              ],
              "properties": {
                "format": {
                  "const": "markdown"
                },
                "text": {
                  "type": "string",
                  "minLength": 1
                },
                "language": {
                  "type": "string"
                },
                "provenance": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "createdAt",
                    "humanEdited",
                    "inputs"
                  ],
                  "properties": {
                    "createdAt": {
                      "type": "string",
                      "format": "date-time"
                    },
                    "model": {
                      "anyOf": [
                        {
                          "type": "object",
                          "additionalProperties": false,
                          "required": [
                            "provider",
                            "model"
                          ],
                          "properties": {
                            "provider": {
                              "type": "string",
                              "minLength": 1
                            },
                            "model": {
                              "type": "string",
                              "minLength": 1
                            }
                          }
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "promptId": {
                      "type": "string",
                      "minLength": 1
                    },
                    "pipelineVersion": {
                      "type": "string"
                    },
                    "runId": {
                      "type": "string"
                    },
                    "inputs": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                          "ref",
                          "sha256"
                        ],
                        "properties": {
                          "ref": {
                            "type": "string",
                            "minLength": 1
                          },
                          "sha256": {
                            "type": "string",
                            "pattern": "^sha256:[a-f0-9]{64}$"
                          }
                        }
                      }
                    },
                    "humanEdited": {
                      "type": "boolean"
                    },
                    "editedAt": {
                      "anyOf": [
                        {
                          "type": "string",
                          "format": "date-time"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "editNote": {
                      "type": "string"
                    }
                  }
                }
              }
            }
          ]
        },
        "notes": {
          "anyOf": [
            {
              "type": "null"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "title",
                "overview",
                "chapters",
                "concepts",
                "formulas",
                "tips",
                "takeaways",
                "provenance"
              ],
              "properties": {
                "title": {
                  "type": "string"
                },
                "overview": {
                  "type": "string"
                },
                "chapters": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/chapter"
                  }
                },
                "concepts": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/concept"
                  }
                },
                "formulas": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/formula"
                  }
                },
                "tips": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/textItem"
                  }
                },
                "takeaways": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/textItem"
                  }
                },
                "provenance": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "createdAt",
                    "humanEdited",
                    "inputs"
                  ],
                  "properties": {
                    "createdAt": {
                      "type": "string",
                      "format": "date-time"
                    },
                    "model": {
                      "anyOf": [
                        {
                          "type": "object",
                          "additionalProperties": false,
                          "required": [
                            "provider",
                            "model"
                          ],
                          "properties": {
                            "provider": {
                              "type": "string",
                              "minLength": 1
                            },
                            "model": {
                              "type": "string",
                              "minLength": 1
                            }
                          }
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "promptId": {
                      "type": "string",
                      "minLength": 1
                    },
                    "pipelineVersion": {
                      "type": "string"
                    },
                    "runId": {
                      "type": "string"
                    },
                    "inputs": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                          "ref",
                          "sha256"
                        ],
                        "properties": {
                          "ref": {
                            "type": "string",
                            "minLength": 1
                          },
                          "sha256": {
                            "type": "string",
                            "pattern": "^sha256:[a-f0-9]{64}$"
                          }
                        }
                      }
                    },
                    "humanEdited": {
                      "type": "boolean"
                    },
                    "editedAt": {
                      "anyOf": [
                        {
                          "type": "string",
                          "format": "date-time"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "editNote": {
                      "type": "string"
                    }
                  }
                }
              }
            }
          ]
        },
        "flashcards": {
          "anyOf": [
            {
              "type": "null"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "items",
                "provenance"
              ],
              "properties": {
                "items": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/flashcard"
                  }
                },
                "provenance": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "createdAt",
                    "humanEdited",
                    "inputs"
                  ],
                  "properties": {
                    "createdAt": {
                      "type": "string",
                      "format": "date-time"
                    },
                    "model": {
                      "anyOf": [
                        {
                          "type": "object",
                          "additionalProperties": false,
                          "required": [
                            "provider",
                            "model"
                          ],
                          "properties": {
                            "provider": {
                              "type": "string",
                              "minLength": 1
                            },
                            "model": {
                              "type": "string",
                              "minLength": 1
                            }
                          }
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "promptId": {
                      "type": "string",
                      "minLength": 1
                    },
                    "pipelineVersion": {
                      "type": "string"
                    },
                    "runId": {
                      "type": "string"
                    },
                    "inputs": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                          "ref",
                          "sha256"
                        ],
                        "properties": {
                          "ref": {
                            "type": "string",
                            "minLength": 1
                          },
                          "sha256": {
                            "type": "string",
                            "pattern": "^sha256:[a-f0-9]{64}$"
                          }
                        }
                      }
                    },
                    "humanEdited": {
                      "type": "boolean"
                    },
                    "editedAt": {
                      "anyOf": [
                        {
                          "type": "string",
                          "format": "date-time"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "editNote": {
                      "type": "string"
                    }
                  }
                }
              }
            }
          ]
        },
        "quiz": {
          "anyOf": [
            {
              "type": "null"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "items",
                "provenance"
              ],
              "properties": {
                "items": {
                  "type": "array",
                  "items": {
                    "$ref": "#/$defs/quizItem"
                  }
                },
                "provenance": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "createdAt",
                    "humanEdited",
                    "inputs"
                  ],
                  "properties": {
                    "createdAt": {
                      "type": "string",
                      "format": "date-time"
                    },
                    "model": {
                      "anyOf": [
                        {
                          "type": "object",
                          "additionalProperties": false,
                          "required": [
                            "provider",
                            "model"
                          ],
                          "properties": {
                            "provider": {
                              "type": "string",
                              "minLength": 1
                            },
                            "model": {
                              "type": "string",
                              "minLength": 1
                            }
                          }
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "promptId": {
                      "type": "string",
                      "minLength": 1
                    },
                    "pipelineVersion": {
                      "type": "string"
                    },
                    "runId": {
                      "type": "string"
                    },
                    "inputs": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                          "ref",
                          "sha256"
                        ],
                        "properties": {
                          "ref": {
                            "type": "string",
                            "minLength": 1
                          },
                          "sha256": {
                            "type": "string",
                            "pattern": "^sha256:[a-f0-9]{64}$"
                          }
                        }
                      }
                    },
                    "humanEdited": {
                      "type": "boolean"
                    },
                    "editedAt": {
                      "anyOf": [
                        {
                          "type": "string",
                          "format": "date-time"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "editNote": {
                      "type": "string"
                    }
                  }
                }
              }
            }
          ]
        },
        "qa": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "items"
          ],
          "properties": {
            "items": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/qaItem"
              }
            }
          }
        }
      }
    },
    "textItem": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "text"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "text": {
          "type": "string",
          "minLength": 1
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        }
      }
    },
    "chapter": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "startSec",
        "title",
        "summary",
        "points"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "startSec": {
          "type": "number",
          "minimum": 0
        },
        "endSec": {
          "type": "number",
          "minimum": 0
        },
        "title": {
          "type": "string",
          "minLength": 1
        },
        "summary": {
          "type": "string"
        },
        "points": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/point"
          }
        }
      }
    },
    "point": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "title",
        "detail",
        "evidence"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "title": {
          "type": "string",
          "minLength": 1
        },
        "detail": {
          "type": "string"
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        }
      }
    },
    "concept": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "term",
        "meaning"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^c_[a-z0-9][a-z0-9_-]{1,63}$"
        },
        "term": {
          "type": "string",
          "minLength": 1
        },
        "aliases": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "meaning": {
          "type": "string"
        },
        "atSec": {
          "type": "number",
          "minimum": 0
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        }
      }
    },
    "formula": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "name",
        "value"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "name": {
          "type": "string",
          "minLength": 1
        },
        "value": {
          "type": "string"
        },
        "note": {
          "type": "string"
        },
        "atSec": {
          "type": "number",
          "minimum": 0
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        }
      }
    },
    "flashcard": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "question",
        "answer",
        "evidence"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "question": {
          "type": "string",
          "minLength": 1
        },
        "answer": {
          "type": "string",
          "minLength": 1
        },
        "tag": {
          "type": "string"
        },
        "atSec": {
          "type": "number",
          "minimum": 0
        },
        "difficulty": {
          "enum": [
            "easy",
            "medium",
            "hard",
            "unknown"
          ]
        },
        "source": {
          "enum": [
            "transcript",
            "description",
            "mixed",
            "unknown"
          ]
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        }
      }
    },
    "quizOption": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "text"
      ],
      "properties": {
        "key": {
          "type": "string",
          "pattern": "^[A-Z]$"
        },
        "text": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "quizItem": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "type",
        "question",
        "options",
        "answer",
        "explanation",
        "evidence"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "type": {
          "enum": [
            "choice",
            "short"
          ]
        },
        "question": {
          "type": "string",
          "minLength": 1
        },
        "options": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/quizOption"
          }
        },
        "answer": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "key": {
              "type": "string",
              "pattern": "^[A-Z]$"
            },
            "text": {
              "type": "string",
              "minLength": 1
            }
          }
        },
        "explanation": {
          "type": "string"
        },
        "atSec": {
          "type": "number",
          "minimum": 0
        },
        "difficulty": {
          "enum": [
            "easy",
            "medium",
            "hard",
            "unknown"
          ]
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "type": {
                "const": "choice"
              }
            },
            "required": [
              "type"
            ]
          },
          "then": {
            "properties": {
              "options": {
                "minItems": 2
              },
              "answer": {
                "required": [
                  "key"
                ]
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "type": {
                "const": "short"
              }
            },
            "required": [
              "type"
            ]
          },
          "then": {
            "properties": {
              "options": {
                "maxItems": 0
              },
              "answer": {
                "required": [
                  "text"
                ]
              }
            }
          }
        }
      ]
    },
    "qaItem": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "question",
        "answer",
        "askedAt",
        "citations",
        "retrieved",
        "provenance"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "question": {
          "type": "string",
          "minLength": 1
        },
        "answer": {
          "type": "string",
          "minLength": 1
        },
        "askedAt": {
          "type": "string",
          "format": "date-time"
        },
        "citations": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        },
        "retrieved": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "source",
              "status",
              "quote"
            ],
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "atSec": {
                "type": "number",
                "minimum": 0
              },
              "endSec": {
                "type": "number",
                "minimum": 0
              },
              "quote": {
                "type": "string",
                "minLength": 1
              },
              "source": {
                "enum": [
                  "transcript",
                  "description",
                  "metadata",
                  "external",
                  "unknown"
                ]
              },
              "status": {
                "enum": [
                  "verified",
                  "fuzzy",
                  "unresolved",
                  "unverified"
                ]
              },
              "segmentIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "note": {
                "type": "string"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "source": {
                      "const": "transcript"
                    }
                  },
                  "required": [
                    "source"
                  ]
                },
                "then": {
                  "required": [
                    "atSec"
                  ]
                }
              }
            ]
          }
        },
        "rating": {
          "anyOf": [
            {
              "enum": [
                "up",
                "down"
              ]
            },
            {
              "type": "null"
            }
          ]
        },
        "provenance": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "createdAt",
            "humanEdited",
            "inputs"
          ],
          "properties": {
            "createdAt": {
              "type": "string",
              "format": "date-time"
            },
            "model": {
              "anyOf": [
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "provider",
                    "model"
                  ],
                  "properties": {
                    "provider": {
                      "type": "string",
                      "minLength": 1
                    },
                    "model": {
                      "type": "string",
                      "minLength": 1
                    }
                  }
                },
                {
                  "type": "null"
                }
              ]
            },
            "promptId": {
              "type": "string",
              "minLength": 1
            },
            "pipelineVersion": {
              "type": "string"
            },
            "runId": {
              "type": "string"
            },
            "inputs": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "ref",
                  "sha256"
                ],
                "properties": {
                  "ref": {
                    "type": "string",
                    "minLength": 1
                  },
                  "sha256": {
                    "type": "string",
                    "pattern": "^sha256:[a-f0-9]{64}$"
                  }
                }
              }
            },
            "humanEdited": {
              "type": "boolean"
            },
            "editedAt": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "date-time"
                },
                {
                  "type": "null"
                }
              ]
            },
            "editNote": {
              "type": "string"
            }
          }
        }
      }
    },
    "classification": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "topics",
        "conceptIds",
        "difficulty",
        "language"
      ],
      "properties": {
        "topics": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "id",
              "label"
            ],
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^t_[a-z0-9][a-z0-9_-]{1,63}$"
              },
              "label": {
                "type": "string",
                "minLength": 1
              },
              "confidence": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              }
            }
          }
        },
        "conceptIds": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^c_[a-z0-9][a-z0-9_-]{1,63}$"
          },
          "uniqueItems": true
        },
        "entities": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "name"
            ],
            "properties": {
              "name": {
                "type": "string"
              },
              "kind": {
                "type": "string"
              },
              "ref": {
                "type": "string"
              }
            }
          }
        },
        "difficulty": {
          "enum": [
            "intro",
            "intermediate",
            "advanced",
            "unknown"
          ]
        },
        "language": {
          "anyOf": [
            {
              "type": "string"
            },
            {
              "type": "null"
            }
          ]
        },
        "origin": {
          "enum": [
            "auto",
            "human",
            "mixed"
          ]
        }
      }
    },
    "relation": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "targetId",
        "origin"
      ],
      "properties": {
        "type": {
          "enum": [
            "part-of",
            "same-author",
            "same-topic",
            "prerequisite",
            "extends",
            "contradicts",
            "related"
          ]
        },
        "targetId": {
          "type": "string",
          "minLength": 1
        },
        "note": {
          "type": "string"
        },
        "confidence": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "origin": {
          "enum": [
            "human",
            "auto"
          ]
        }
      }
    },
    "derived": {
      "type": "object",
      "additionalProperties": true,
      "properties": {
        "notesMd": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "path",
            "sha256",
            "generatedAt"
          ],
          "properties": {
            "path": {
              "const": "notes.md"
            },
            "sha256": {
              "type": "string",
              "pattern": "^sha256:[a-f0-9]{64}$"
            },
            "generatedAt": {
              "type": "string",
              "format": "date-time"
            },
            "inputs": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "ref",
                  "sha256"
                ],
                "properties": {
                  "ref": {
                    "type": "string",
                    "minLength": 1
                  },
                  "sha256": {
                    "type": "string",
                    "pattern": "^sha256:[a-f0-9]{64}$"
                  }
                }
              }
            }
          }
        }
      }
    },
    "bundleProvenance": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "pluginVersion",
        "capturedAt"
      ],
      "properties": {
        "pluginVersion": {
          "type": "string"
        },
        "pipelineVersion": {
          "type": "string"
        },
        "capturedAt": {
          "type": "string",
          "format": "date-time"
        },
        "migratedFrom": {
          "type": "string"
        },
        "migratedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "runIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "warnings": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      }
    },
    "lifecycle": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "visibility",
        "review"
      ],
      "properties": {
        "visibility": {
          "enum": [
            "private",
            "unlisted",
            "public"
          ]
        },
        "review": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "needsReview"
          ],
          "properties": {
            "needsReview": {
              "type": "boolean"
            },
            "reasons": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "lastReviewedAt": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "date-time"
                },
                {
                  "type": "null"
                }
              ]
            },
            "lastReviewedBy": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "date-time"
                },
                {
                  "type": "null"
                }
              ]
            }
          }
        },
        "archivedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "purgeAfter": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    }
  }
}
```

### 3.3 最小合法实例（节选·与真实 B 站样本同构）

> 完整实例（约 28 KB）由 `~/.dsh/bili-study/library/BV1JHJD6fEU8-p1` 的真实数据用临时脚本机械转换，并用上面的 schema 跑过 `jsonschema` 0 errors（脚本不落盘、样本内容不提交）。

```json
{
  "schemaVersion": 1,
  "kind": "video-knowledge",
  "id": "BV1JHJD6fEU8-p1",
  "revision": 1,
  "createdAt": "2026-12-20T06:17:16.002Z",
  "updatedAt": "2026-12-20T07:20:42.303Z",
  "contentStage": "completed",
  "source": {
    "platform": "bilibili",
    "canonicalKey": "bilibili:BV1JHJD6fEU8:p1",
    "videoId": "BV1JHJD6fEU8",
    "part": 1,
    "partCount": 1,
    "url": "https://www.bilibili.com/video/BV1JHJD6fEU8",
    "title": "…",
    "author": {
      "name": "Chatchan",
      "id": "472741630",
      "url": null
    },
    "durationSec": 297,
    "publishedAt": "2026-10-15T21:49:29.000Z",
    "publishedPrecision": "second",
    "description": "…",
    "capturedAt": "2026-12-20T06:17:16.002Z",
    "rights": {
      "license": "all-rights-reserved",
      "status": "unknown"
    }
  },
  "materials": {
    "transcript": {
      "source": "local-whisper",
      "sourceType": "asr",
      "language": "zh",
      "durationSec": 296.256,
      "engine": {
        "name": "faster-whisper",
        "model": "small",
        "version": null
      },
      "createdAt": "…",
      "segmentCount": 84,
      "charCount": 1256,
      "segments": [
        {
          "id": "s1",
          "startSec": 0.59,
          "endSec": 5.33,
          "text": "Hello大家好…"
        }
      ]
    },
    "assets": [
      {
        "role": "audio",
        "path": "assets/audio.m4a",
        "mime": "audio/mp4",
        "retention": "cleanup",
        "regenerable": true
      }
    ]
  },
  "knowledge": {
    "summary": {
      "format": "markdown",
      "text": "## 一句话总结…",
      "language": "zh",
      "provenance": {
        "createdAt": "…",
        "model": {
          "provider": "deepseek",
          "model": "deepseek-chat"
        },
        "promptId": "summary.v1",
        "pipelineVersion": "0.3.0",
        "inputs": [
          {
            "ref": "transcript.json",
            "sha256": "sha256:…"
          }
        ],
        "humanEdited": false,
        "editedAt": null
      }
    },
    "notes": {
      "title": "…",
      "overview": "…",
      "chapters": [
        {
          "id": "ch1",
          "startSec": 5,
          "title": "介绍与折叠体验",
          "summary": "…",
          "points": [
            {
              "id": "ch1.p1",
              "title": "五级折叠文本",
              "detail": "…",
              "evidence": [
                {
                  "atSec": 5,
                  "quote": "简单来说,它就能够把你所有的文字都能折叠成五个层级,五个level",
                  "source": "transcript",
                  "status": "verified",
                  "anchorMethod": "snapped"
                }
              ]
            }
          ]
        }
      ],
      "concepts": [
        {
          "id": "c_textfold",
          "term": "TextFold",
          "aliases": [],
          "meaning": "…",
          "atSec": 1,
          "evidence": []
        }
      ],
      "formulas": [],
      "tips": [
        {
          "id": "tip1",
          "text": "…",
          "evidence": []
        }
      ],
      "takeaways": [
        {
          "id": "tk1",
          "text": "…",
          "evidence": []
        }
      ],
      "provenance": {
        "…": "同 summary.provenance 结构"
      }
    },
    "flashcards": {
      "items": [
        {
          "id": "fc1",
          "question": "…",
          "answer": "…",
          "tag": "产品概览",
          "atSec": 5,
          "difficulty": "unknown",
          "source": "transcript",
          "evidence": []
        }
      ],
      "provenance": {
        "…": "…"
      }
    },
    "quiz": {
      "items": [
        {
          "id": "qz1",
          "type": "choice",
          "question": "…",
          "options": [
            {
              "key": "A",
              "text": "自动翻译学术论文"
            },
            {
              "key": "B",
              "text": "把文字折叠成五个层级并支持原地展开"
            }
          ],
          "answer": {
            "key": "B"
          },
          "explanation": "…",
          "atSec": 5,
          "difficulty": "unknown",
          "evidence": []
        }
      ],
      "provenance": {
        "…": "…"
      }
    },
    "qa": {
      "items": [
        {
          "id": "qa1",
          "question": "…",
          "answer": "…",
          "askedAt": "…",
          "citations": [
            {
              "atSec": 181.79,
              "endSec": 186.39,
              "quote": "…",
              "source": "transcript",
              "status": "verified"
            }
          ],
          "retrieved": [],
          "rating": null,
          "provenance": {
            "…": "…"
          }
        }
      ]
    }
  },
  "tags": [
    "阅读工具",
    "TextFold"
  ],
  "autoTags": [
    "AI阅读"
  ],
  "classification": {
    "topics": [
      {
        "id": "t_reading_tools",
        "label": "阅读与知识管理工具",
        "confidence": 0.9
      }
    ],
    "conceptIds": [
      "c_textfold"
    ],
    "entities": [
      {
        "name": "TextFold",
        "kind": "tool"
      }
    ],
    "difficulty": "intermediate",
    "language": "zh"
  },
  "relations": [
    {
      "type": "same-topic",
      "targetId": "yt-dQw4w9WgXcQ",
      "note": "示例关系",
      "origin": "human"
    }
  ],
  "derived": {
    "notesMd": {
      "path": "notes.md",
      "sha256": "sha256:…",
      "generatedAt": "2026-12-20T06:30:29.389Z",
      "inputs": []
    }
  },
  "provenance": {
    "pluginVersion": "0.4.0-draft",
    "capturedAt": "2026-12-20T06:17:16.002Z",
    "migratedFrom": "0.3.0 files",
    "warnings": [
      "notes.md 早于 notes.json 重生成"
    ]
  },
  "lifecycle": {
    "visibility": "private",
    "review": {
      "needsReview": true,
      "reasons": [
        "NOTES_MD_STALE"
      ],
      "lastReviewedAt": null,
      "lastReviewedBy": null
    },
    "archivedAt": null,
    "purgeAfter": null
  }
}
```

### 3.4 `library/index.json`（列表目录，可重建）

不是真源；由扫描 `library/*/knowledge.json` 生成（或与写入同一事务更新）。0.3.0 的 `store.listVideos()/summaryOf(meta)` 读的就是这个投影的等价物。

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-20T08:00:00.000Z",
  "generator": "dsh-bili-study/0.4.0",
  "count": 2,
  "entries": [
    {
      "id": "BV1JHJD6fEU8-p1",
      "platform": "bilibili",
      "canonicalKey": "bilibili:BV1JHJD6fEU8:p1",
      "title": "…",
      "author": "Chatchan",
      "durationSec": 297,
      "contentStage": "completed",
      "hasSummary": true,
      "hasNotes": true,
      "flashcardCount": 18,
      "quizCount": 11,
      "qaCount": 1,
      "tags": [
        "阅读工具"
      ],
      "topicIds": [
        "t_reading_tools"
      ],
      "transcriptSource": "local-whisper",
      "transcriptChars": 1256,
      "cover": "assets/cover.jpg",
      "createdAt": "…",
      "updatedAt": "…",
      "knowledgeSha256": "sha256:…",
      "needsReview": true,
      "stale": [
        "notes.md"
      ]
    },
    {
      "id": "yt-dQw4w9WgXcQ",
      "platform": "youtube",
      "canonicalKey": "youtube:dQw4w9WgXcQ",
      "title": "…",
      "author": "Rick Astley",
      "durationSec": 213,
      "contentStage": "completed",
      "hasSummary": true,
      "hasNotes": true,
      "flashcardCount": 23,
      "quizCount": 10,
      "qaCount": 1,
      "tags": [],
      "topicIds": [],
      "transcriptSource": "youtube-sub:en",
      "transcriptChars": 2029,
      "cover": "assets/cover.webp",
      "createdAt": "…",
      "updatedAt": "…",
      "knowledgeSha256": "sha256:…",
      "needsReview": false,
      "stale": []
    }
  ]
}
```

- `knowledgeSha256` = 对 `knowledge.json` 文件字节的 sha256（不剥离字段，避免多套规范化）；索引记它用于判断条目是否过期。
- 索引写入必须原子（同 `store.atomicWrite`）；**索引损坏可从 library 重建**，不影响知识。
- `summary-card`（列表行 UI 的字段）是 `entries[]` 的子集：`id, platform, title, author, durationSec, cover, contentStage, flashcardCount, tags, updatedAt, needsReview, stale[]`。

### 3.5 `concepts/<id>.json`（跨视频概念实体，概念是共享的）

```json
{
  "schemaVersion": 1,
  "kind": "concept",
  "id": "c_textfold",
  "term": "TextFold",
  "aliases": [
    "Texhold（ASR 误听）"
  ],
  "definition": "…（1-3 句）",
  "topicIds": [
    "t_reading_tools"
  ],
  "mentions": [
    {
      "videoId": "BV1JHJD6fEU8-p1",
      "atSec": 1,
      "evidenceId": "ev:ch1.p1.0",
      "quote": "…",
      "note": "…"
    }
  ],
  "externalRefs": [
    {
      "url": "https://github.com/chenxiachan/textfold",
      "label": "开源项目"
    }
  ],
  "createdAt": "…",
  "updatedAt": "…",
  "provenance": {
    "createdAt": "…",
    "humanEdited": true,
    "editedAt": "…",
    "inputs": [
      {
        "ref": "BV1JHJD6fEU8-p1#knowledge.notes.concepts",
        "sha256": "sha256:…"
      }
    ]
  }
}
```

- 视频里的 `notes.concepts[].id` 与 `classification.conceptIds[]` 引用它；**term 的权威显示名**取 concept 实体，视频内可带语境别名。
- **归并规则**：生成时先按 `normalize(term)`（NFKC、小写、去空格标点）精确匹配 aliases 或 term；命中则复用 id，未命中新建 `c_<slug(term)>`（ASCII slug；中文用拼音或 `c_zh_<hash8>`）。**AI 只能建议合并，不能静默合并**；`provenance.humanEdited` 标记人工裁决。
- `topics.json` 是受控词表（`id/label/parentId/aliases`），AI 只能在词表内选或提新建建议（`autoTags` / `suggestedTopics` → 审核后入表）。

### 3.6 跨视频关系 `relations[]` 与素材归属

| type | 语义 | 例 | 生成方式 |
|---|---|---|---|
| `part-of` | 同合集/系列的分 P 或续集 | `BV1...:p1` → `BV1...:p2` | 采集时（B 站 pages / YouTube playlist） |
| `same-topic` | 共享 ≥1 个 topicId 或 ≥2 个 conceptId | 两视频同属 `t_reading_tools` | 索引时自动，可被人工确认 |
| `same-author` | 同一作者（`author.id` 归一后相同） | 同一 UP 的两期 | 自动 |
| `prerequisite` / `extends` / `contradicts` | 学习顺序/补充/观点冲突 | 入门视频 → 进阶视频 | **仅人工或 AI 建议 + 审核**（不能自动生成） |
| `related` | 弱相关 | “也可看” | 人工或 embedding 建议 + 审核 |

- **不复制内容**：关系只存 `targetId` + 类型 + 可选 `note/confidence/origin`。删一个视频时，指向它的关系由校验标 `dangling relation`（不阻断，按 01 的软删流程处理）。
- **不存反向关系**：`same-topic` 可由扫描 `topics` 得出，不由人工双向维护（避免不一致）；`prerequisite` 等语义关系才落盘。
- `canonicalKey` 是跨平台/跨机器身份：B 站是 `bilibili:BV...:pN`（`p1` 也写），YouTube 是 `youtube:<11位ID>`；本地 `id` 沿用 `BV...-p1` / `yt-<ID>`，不要为了换格式而重命名目录。分 P 的 B 站 `url` 必须带 `?p=N`（现状 `PLAYER_URL` 只在 page>1 时加，建议迁移时补齐并记录）。

### 3.7 共享/同步 `manifest.json`（与 storage-researcher 对齐）

共享包（pack）不是知识真源，而是**导出的快照清单**，用于跨机器导入、去重、冲突检测；与 task-6 的字段名对齐：

```json
{
  "schemaVersion": 1,
  "packId": "pack_20261220_sha256:…",
  "createdAt": "2026-12-20T08:00:00.000Z",
  "generator": "dsh-bili-study/0.4.0",
  "scope": "text",
  "exporter": {
    "app": "dsh-bili-study",
    "version": "0.4.0"
  },
  "entries": [
    {
      "id": "BV1JHJD6fEU8-p1",
      "platform": "bilibili",
      "title": "…",
      "contentHash": "sha256:…",
      "knowledgeSha256": "sha256:…",
      "sizeBytes": 38120,
      "files": [
        {
          "name": "knowledge.json",
          "sha256": "sha256:…",
          "bytes": 28120
        },
        {
          "name": "transcript.json",
          "sha256": "sha256:…",
          "bytes": 9848
        }
      ],
      "media": {
        "policy": "none",
        "files": []
      }
    }
  ],
  "tombstones": [
    {
      "id": "BV1...",
      "deletedAt": "2026-12-21T01:00:00.000Z"
    }
  ],
  "excludeRules": [
    "settings.json",
    "youtube-cookies.txt",
    "**/*.tmp",
    "**/.asr.json",
    "**/exports/**"
  ],
  "rightsNotice": "rights.status=unknown 的条目默认不进入公开 pack"
}
```

- `contentHash` = 对条目内**文本产物**按文件名排序后的 `sha256(name + "\0" + fileSha256)` 再哈希（确定性，用于「是否同一份」判断）；`knowledgeSha256` 单独给 `knowledge.json` 字节（用于「谁更新」）。
- `scope:"text"` 默认只带 `knowledge.json` + 按需 `transcript.json`，**绝不带 `settings.json`、cookie 文件、`.yt-tmp*`、任务快照里的绝对路径**；`scope:"text+media"` 才带 `media.files[]`。
- `tombstones` 让「删除」也能同步（与 01 的软删配合）；`excludeRules` 是导出器白名单/黑名单的声明，便于审计。
- 导入：以 `contentHash` 判等；一致跳过；不一致保留双方并标 `conflict`（`lifecycle.review.reasons += ["SYNC_CONFLICT"]`），**不自动覆盖本地**。

---
## 4. 版本号与兼容策略

### 4.1 三套版本，不要混为一谈

| 版本 | 位置 | 当前/建议 | 含义 |
|---|---|---|---|
| 插件版本 | `package.json#version` / `provenance.pluginVersion` | 0.3.0 → 0.4.x | 唯一来源（与 product spec §7.5 一致）；只做记录，不用于判 schema |
| **schema 版本** | `knowledge.json#schemaVersion` | **1**（整数；首版只接受 `1`） | **破坏性变更才 +1**：删字段/改类型/改必填。加可选字段 → 不升主版本；可选新字段进 `extensions` 或直接加（消费者忽略未知字段） |
| 文档格式版本 | `schemaVersion` + `kind` | `"video-knowledge"` | 区分同一 `schemaVersion` 下的不同对象类型（concept、index、manifest 各有自己的 `kind`/`schemaVersion`） |

- 用整数而不沿用 settings 的 `schema:2` 风格，是因为 knowledge 从 1 开始；**不要复用 settings 的 `schema` 键名**，避免复制设置文件时误判。
- `index.json` / `concepts/*.json` / `topics.json` / `manifest.json` 各自带 `schemaVersion: 1`。
- 每个 `knowledge.json` 带 `provenance.pluginVersion` 与 `provenance.migratedFrom`（如 `0.3.0 files`）；迁移可追溯。

### 4.2 读路径（建议伪代码，不改产品代码）

```js
async function readKnowledge(id) {
  const k = await readJson(dir/id/knowledge.json);
  if (k && k.schemaVersion === 1) return k;                    // 新路径
  if (k && k.schemaVersion > 1) return { unsupported: k.schemaVersion }; // 不静默降级
  return migrateLegacyToKnowledge(await readLegacyFiles(id));  // 0.3.0 旧文件；仅在内存中迁移
}
// 写路径：只有 migrate 命令或新写入器写 knowledge.json；旧 opSummary/opNotes 在 0.4 改为写 knowledge 并双写旧镜像。
```

规则：

1. **读取时迁移、不立即写盘**（与 settings v1→v2 策略一致）：发现只有旧文件时，内存迁移后服务读请求；首次写操作再落 `knowledge.json`，并对旧文件做一次 `.legacy/` 快照（或先备份 `knowledge.json.bak-<ts>`）。
2. 已存在 `knowledge.json` 时**以它为唯一真源**；旧镜像仅当 `knowledge.json` 缺失或损坏（备份为 `knowledge.json.corrupt-<ts>`）时回退，并 `lifecycle.review.reasons += ["FELL_BACK_TO_LEGACY"]`。**不得**在旧镜像比 knowledge 新时静默覆盖——标 `LEGACY_NEWER` 交人工/工具决定。
3. 未知字段保留：读取 → 修改 → 写回时保留原 `extensions` 和未知字段（forward-compatible；`additionalProperties:false` 只用于校验**已知骨架**，迁移器应把未知顶层键收进 `extensions` 而不是丢弃）。
4. 损坏 JSON：**不静默覆盖**；原文改名为 `knowledge.json.corrupt-<ts>`，从旧文件重建并记 `provenance.warnings`。

### 4.3 `0.3.0 → v1` 迁移映射（逐字段，可执行）

| 旧文件/字段 | 新落点 | 规则 |
|---|---|---|
| `meta.id` | `id` | 原样（目录名）。`canonicalKey` 由 `platform + bvid + page` / `vid` 生成；矛盾时保留 `id` 并把矛盾写 `warnings` |
| `meta.platform`（缺省 bilibili） | `source.platform` | 缺失按 `bilibili`；未知值报错 `UNKNOWN_PLATFORM` 不猜 |
| `meta.bvid/page/pages` / `meta.vid` | `source.videoId/part/partCount` | B 站 `videoId=bvid`,`part=page`,`partCount=pages`；YouTube `videoId=vid`,`part=1`,`partCount=1` |
| `meta.url` | `source.url` | B 站分 P `page>1` 必须 `?p=N`；`page=1` 由迁移器补 `?p=1` 与否都可，但必须在 `source.canonicalKey` 里写 `:p1` |
| `meta.title/author/authorMid/desc/duration/cover/stats` | `source.title/author.name/author.id/source.description/source.durationSec/source.thumbnailUrl/source.stats` | `authorMid` 对 B 站数字转字符串，对 YouTube 是 handle 也转字符串；`desc` 若长度 ≥ 4000 标 `descriptionTruncated:true`（`pipeline` 里 B 站截到 4000） |
| `meta.pubdate`（Unix 秒；0 表示未知） | `source.publishedAt/publishedPrecision` | 0 → `publishedAt:null, publishedPrecision:"unknown"`；YouTube `Date.UTC(y,m,d)` 由日期构造 → `publishedPrecision:"day"`（样本 1256428800 = 2009-10-25T00:00:00Z 是 **上传日期 2009-10-25**，不是 1987 年发行日期；不要混）；B 站 `pubdate` 精确到秒 → `"second"` |
| `meta.status` | `contentStage`（派生）+ `lifecycle` | 不复用旧字符串；`transcribed` 但无 summary → `contentStage:"transcribed"`；`new` → `"collected"`；有 summary+notes 无 cards/quiz → `"summarized"`；全部有 → `"completed"` |
| `meta.transcriptSource/transcriptChars` | `materials.transcript.source/sourceType` + `charCount` | `local-whisper`→`asr`；`bilibili-subtitle:*`→`human-caption`（B 站 CC/AI 字幕的区分目前丢失：**记 `platform-unknown` 并 `warnings += ["CAPTION_TYPE_UNKNOWN"]`**，有登录信息时再改）；`youtube-sub:*`→`human-caption`；`youtube-auto:*`→`auto-caption` |
| `meta.files.{audio,video,mp4}` | `materials.assets[]` | 绝对路径 → 相对视频目录的路径（`path.relative(videoDir, abs)`，统一 `/`）；文件不存在 → 不进入 assets，`warnings += ["ASSET_MISSING:<role>"]`；`video.m4s` 与 `video.mp4` 都保留则两条 asset（`.m4s` 是分轨中间物）；`sizeBytes/sha256` 迁移时扫描（若文件大，sha256 流式计算）；`retention`: audio/video → `"cleanup"`，cover → `"keep"`（若有本地 cover） |
| `meta.cover` 是 URL（B 站） | `source.thumbnailUrl` | **不**生成 asset；仅记录来源 |
| `meta.summary.{chars,createdAt}` | `knowledge.summary.provenance`（仅 createdAt 可继承） | `chars` 不采信（可能过期）；若 `summary.json` 存在，以文件为准；若 `meta.summary` 有而 `summary.json` 无 → `warnings += ["SUMMARY_META_WITHOUT_FILE"]`；`model:null,promptId:"legacy",humanEdited:false,inputs:[]` |
| `meta.notes.{title,chapters}` | 忽略（可校验与 notes.json 一致） | 不一致时以 `notes.json` 为准并 `warnings += ["META_NOTES_MISMATCH"]` |
| `meta.cardCount` | `knowledge.flashcards.items.length` | 以 `cards.json` 为准；不一致 `warnings += ["CARD_COUNT_MISMATCH"]`（若 cards.json 缺失但 meta 有 count → cards:null + warning） |
| `meta.createdAt/updatedAt` | `createdAt/updatedAt` | 原样（`updatedAt` 迁移时设为迁移时刻并记 `provenance.migratedAt`；`createdAt` 保留旧值） |
| `transcript.json` | `materials.transcript` | `source→source`（旧标签保留，便于回查）；`language`；`durationSec = transcript.duration || meta.duration`（**用 transcript 自己的**，不要用 meta 的整数）；`segments[i]` → `{id:"s"+(i+1), startSec:start, endSec:end, text}`；`createdAt` 无 → `null` 不允许：改用文件 mtime（记 `warnings += ["TRANSCRIPT_CREATEDAT_FROM_MTIME"]`）；`engine`：`local-whisper` 时 `{name:"faster-whisper",model:null,version:null}`（**旧记录确实不知道 model**，不要瞎填 "small"）；`sourceType` 按上表 |
| `summary.json.text` | `knowledge.summary.text` | 原文保留（Markdown 七小节）；`language = summary.lang || transcript.language`；`format:"markdown"` |
| `notes.json` | `knowledge.notes` | 映射见下表（逐项）；`createdAt` → `provenance.createdAt`；`humanEdited:false`；`inputs:[{ref:"transcript.json",sha256:<file sha>}]`（迁移时计算） |
| `notes.chapters[i].start` | `chapter.startSec` | 原样；`endSec` 由下一章 startSec 或 transcript duration 推（**不是作者口述边界**，可留空更好——schema 中 `endSec` 非必填） |
| `notes.chapters[i].points[j]` | `id:"ch{i+1}.p{j+1}"` | 同一章内 j 以 1 起；evidence 展开 `atSec:t, quote, source:"transcript", status: 由校验得出（迁移先 `unverified`，迁移工具立即跑一次校验并回填 `verified/fuzzy/unresolved`）, anchorMethod:"model"`（旧数据无法知道是否被 snap 过，只有 `repairNotesTimestamps` 会改，迁移时用「是否与某段逐字命中且 t 等于段 start」推断；推断不出用 `"none"`） |
| `notes.concepts[i]` | `id:"c_" + slug(term)` | 中文术语用 `c_zh_<sha1(term)[:8]>`；`aliases:[]`；`term/meaning/atSec:t`；evidence 由 term+meaning 吸附？**不做**：迁移不新造 evidence（`evidence:[]`） |
| `notes.formulas[i]` | `{id:"f"+(i+1), ..., atSec:t, evidence:[]}` | 原样 |
| `notes.tips[i]` / `takeaways[i]` | `{id:"tip"+(i+1), text: s, evidence:[]}` / `{id:"tk"+(i+1), text:s, evidence:[]}` | 字符串 → 对象；顺序保留 |
| `cards.json[i]` | `flashcards.items[i]` | `id:"fc"+(i+1)`, `question:q`, `answer:a`, `tag`, `atSec:t`, `difficulty:"unknown"`, `source`: t>0 ? `"transcript"` : `"unknown"`（若该卡答案引用了简介关键词，迁移器可标 `"description"`；保守用 `unknown` 并 `warnings` 提示 `CARD_T0`）, `evidence:[]` |
| `quiz.json[i]` | `quiz.items[i]` | **规范化 options**：去 `^[A-D][.、)]\s*` 前缀；若 4 个选项都无前缀但 `answer` 是字母 → key = A/B/C/D 按序；`answer:{key}`（choice）或 `{text}`（short）；`explanation:explain`；`atSec:t`；evidence:[]；**B 站 `A. A.` 双前缀由此修复** |
| `chat.json[i]` | `qa.items[i]` | `id:"qa"+(i+1)`；`question:q, answer:a, askedAt:at`；`citations`: 旧 `citations[]` 是 RAG 召回 → 迁到 `retrieved[]`；`citations:[]` 并 `warnings += ["QA_CITATIONS_WERE_RETRIEVED_ONLY"]`（不要冒充引用）；`rating:null` |
| `notes.md` | `derived.notesMd` | `sha256` 文件字节；`generatedAt` = 文件 mtime（迁移时用 mtime，标注推断）；`inputs:[]`；**校验器比对确定性投影** → 若不一致 `needsReview:true, reasons:["NOTES_MD_STALE"]` |
| `settings.json` | **不迁入** | 只读 `transcribe.asrModel/language/keepMedia` 到 `provenance.warnings` 不足以证明旧产物用了它们（设置可能事后改过）——只记录「迁移时设置」，不要写入 transcript.engine 假证据 |
| `exports/*.json` | 不动 | 任务快照不是真源；新写入器可停止导出来源含绝对路径的 `meta.files` |

**迁移验收（必须逐项断言）**：B 站样本应得 `chapters=6, points=12, evidence=45, concepts=6, formulas=0, tips=2, takeaways=5, cards=18, quiz=11 (7 choice/4 short), qa=1`；YouTube 样本 `4/8/24/3/0/2/3, 23, 10 (7/3), 1`；两样本均 `schema` 校验 0 errors；且校验输出至少命中 `NOTES_MD_STALE`（两样本）、`CARD_T0`（YouTube 6）、`QUIZ_T0`（YouTube 1）、`EVIDENCE_UNRESOLVED`（YouTube 1）。

### 4.4 回滚与备份

- 迁移前：`library/.backup-<ts>/` 或同目录 `*.legacy`；`knowledge.json` 永不就地覆盖旧文件（首次生成是新增文件）。
- 回滚：删/改名 `knowledge.json`、`index.json`、`concepts/` → 0.3.0 版本读旧文件完全不受影响（旧文件是只读镜像，未被修改）。
- 迁移器必须 **幂等**：对已有 `knowledge.json` 再跑迁移不改变 `revision` 与 `updatedAt`（比较内容后跳过）。

---

## 5. 校验规则（机器可执行 + 人可读）

分三层：**L0 结构**（JSON Schema，硬失败拒绝写入）、**L1 语义/一致性**（warning 或 error，按规则）、**L2 证据质量**（决定 `evidence.status` 与 `lifecycle.review`）。校验器 `validateKnowledge(k, {files, strict})` 返回 `{errors[], warnings[], stale[], evidenceStats}`，**写入前**运行；error 不落盘，warning 写进 `provenance.warnings` 与 `review.reasons`。

### 5.1 L0：JSON Schema（已给出）

关键结构约束一览（都已在 §3.2 的 schema 中）：

- `schemaVersion === 1`、`kind === "video-knowledge"`；`id` 安全字符；`canonicalKey` 格式；`platform` 枚举。
- 时间全部 **秒（number ≥ 0）**，不使用 `mm:ss` 字符串作为存储格式；`mm:ss` 只在展示层由 `clock()` 生成。
- `materials.transcript == null` 或至少 1 个 segment；`length(segments) === segmentCount`；`charCount === sum(text.length)`。
- `evidence.source === "transcript"` ⇒ 必须有 `atSec`；`quiz` 的 `choice` 必须有 ≥2 个 `{key,text}` 且 `answer.key`；`short` 必须 `options:[]` 且 `answer.text`。
- `asset.path` 必须相对（schema 的 pattern 拒绝 `/` 开头、盘符与 `..`）；`id` 唯一。
- 顶层 `additionalProperties:false`；`extensions` 接收扩展。

### 5.2 L1：一致性规则（实现时建议逐条编号）

| # | 规则 | 级别 | 修复/处置 |
|---|---|---|---|
| V-01 | `transcript.segments` 按 `startSec` 非降序；`endSec >= startSec`；`startSec < durationSec + 2`；无零长度段（或记 warning） | error | 拒绝写入；迁移时报告具体段号 |
| V-02 | `transcript.segmentCount/charCount` 与实际一致；`source.durationSec` 与 `transcript.durationSec` 差 ≤ 2s（样本差 0.744s） | warning | 记 `DURATION_MISMATCH`，不拒绝 |
| V-03 | 所有 `atSec` / `endSec` ∈ [0, source.durationSec]；`endSec >= atSec` | error | 拒绝；若来自模型则 clamp 后重跑（对应 `_fixTime`） |
| V-04 | `chapters[].startSec` 非降序；`points` 的 evidence 时间在所属章节 `[startSec, nextStartSec)` 内（允许 2s 容差）；不允许章节重叠 | warning | 记 `CHAPTER_RANGE`；不阻断（修复会改章节语义） |
| V-05 | 每个 `point` 至少 1 条 evidence（0 条允许但不能叫「已验证」）；`takeaways/tips` 建议有 evidence，无则提示 `UNSUPPORTED_CLAIM` | warning | `needsReview` |
| V-06 | 所有 `conceptIds`、`relations[].targetId`、`topic ids` 必须能在 `concepts/`、`library/`、`topics.json` 找到（软引用：找不到 → warning `DANGLING_REF`，不 auto 创建） | warning | 索引时忽略悬空，UI 灰显 |
| V-07 | `knowledge.summary != null` 时 `provenance.inputs` 至少包含 `transcript` 的 sha256（或 `meta` 摘要 hash），否则 `MISSING_PROVENANCE_INPUT` | warning | 旧迁移数据允许 `legacy` 例外 |
| V-08 | `provenance.humanEdited === true` 的产物必须有 `editedAt`；`humanEdited === false` 时 `editedAt` 必须为 `null`；人工编辑者不得被自动重生成覆盖（见 §7 状态机） | error | 拒绝写入 |
| V-09 | `evidence.quote` 在 `source === "transcript"` 时必须是某段/跨段拼接文本的**规范化子串**（NFKC、去空白与标点差异后）；否则 `status` 不得为 `verified` | warning → `unverified` | 见 §5.3 canonicalizer |
| V-10 | `id` 唯一性（章节/点/卡/题/QA/概念引用）；同视频内重复 id → error | error | 拒绝写入 |
| V-11 | `tags`/`autoTags` 无重复、长度 ≤ 40、无 `#` 前缀；`tags` 与 `autoTags` 可重叠（重叠表示人工确认了 AI 标签） | warning | 去重 |
| V-12 | `lifecycle.visibility !== "private"` 时 `source.rights.status !== "unknown"` 或 `lifecycle.review.lastReviewedAt != null`（共享前必须处理版权） | warning | 共享导出器阻断 |
| V-13 | `asset.path` 必须在 bundle 内存在且 `sizeBytes/sha256` 匹配（若填了）；不在 → `ASSET_MISSING`；不在 assets 里的孤儿大文件 → `ORPHAN_ASSET` | warning | 不阻断，提示「清理/登记」 |
| V-14 | `quiz` choice 的 `options[].key` 严格 `A..` 连续；`answer.key` 必须 ∈ keys；`answer` 与 `options` 不重复 key 前缀（规范化后 `text` 不得以 `^[A-Z][.、)]\s` 开头） | error | 拒绝写入（防止 `A. A.` 回归） |
| V-15 | `derived.notesMd` 存在时：`sha256` 必须等于当前 `notes.md` 的字节 sha256；且 `inputs` 中每个 `{ref,sha256}` 仍匹配当前内容（如 `notes.json`、`summary.json`、`cards.json`、`quiz.json`）——任一不匹配 → `NOTES_MD_STALE` | warning → `needsReview` | UI 标「导出已过期」；见 §6.3 |
| V-16 | `contentStage` 与存在性自洽（`completed` ⇒ summary+notes+cards+quiz 均非 null；`summarized` ⇒ summary+notes；`transcribed` ⇒ transcript；`collected` ⇒ 无 transcript） | warning | 重算并修正（派生字段） |
| V-17 | `revision` 与文件 `revision` 单调：写入时 +1；同一 `contentHash` 重复生成不应无限增加（幂等） | 实现约束 | 写入器比较内容后决定 |

### 5.3 时间戳准确性（重点：问题里点名）

**存储约定**：`atSec` 为秒（float，保留转写原始精度），`endSec` 可选；展示层才转 `mm:ss`。`quote` 只存原文片段（≤ 120 字符，与 `normalizeNotes` 的截断一致），不要改写。

**校验规范化函数**（需与 `analyze.js:_norm` 对齐，但建议独立实现并测试）：

```js
const norm = (s) => String(s).normalize("NFKC").toLowerCase()
  .replace(/[\s，。,.!?！？、；;：:（）()\[\]「」『』"'“”‘’—\-♪]/g, "");
```

**每条 evidence 的三选一状态**（`status`）：

| status | 含义 | 判定 | UI |
|---|---|---|---|
| `verified` | 引文在转写稿中**逐字**（规范化后）命中，且 `atSec` 落在命中段 `[startSec,endSec]` 内（或误差 ≤ 1.5s） | `quote ∈ norm(segments[segId].text)` 且 `|atSec - seg.startSec| <= 1.5` | 绿色 ✓，可点击跳转 |
| `fuzzy` | 引文近似命中（bigram 相似 ≥ 0.6 或跨 2 段拼接），或时间吸附到了邻近段 | `snapToTranscript(quote)` 命中，但不是子串或 t 漂移 >1.5s | 黄色 ~「最接近 [mm:ss]」 |
| `unresolved` | 引文找不到（可能 ASR 错字/模型改写/幻觉）或没有 `atSec` | 相似度 < 0.6 | 红色 ？「未能定位」 |
| `unverified` | 迁移/新生成的未校验状态（临时） | 校验器尚未运行 | 灰色 |

**`anchorMethod`**（这条时间怎么来的）：`model`（模型原始给出，未验证）、`snapped`（`repairNotesTimestamps` 改写）、`manual`（人工改）、`none`。**不要把 `snapped` 当 `verified`**：两者正交——已验证的是「引文与时间匹配」，`anchorMethod` 说「谁定的」。

**timestamp 质量指标**（写入 `lifecycle.review`/报告，不进 schema 主体）：

- `evidenceVerifiedRatio = verified / total`；`evidenceUnresolved = count`；`t0Count`（`atSec === 0` 且 quote 不来自首段）；`evidenceCoverage = 含 evidence 的 points / 有 detail 的 points`；`cardT0Count`、`quizT0Count`。
- 样本基线：B 站 `verified 45/45`；YouTube `verified 23/24, unresolved 1, cards t0 6, quiz t0 1`。**这些是现状允许的 degraded 状态**，迁移后应如实呈现，而不是把 1 条 unresolved 静默删掉。

**实测反例（YouTube, `yt-dQw4w9WgXcQ`）**：

- `notes.chapters[1].points[1]`（「相识已久与害羞」）的一条 evidence：`t=109, quote="Inside we both know what's been going on"`；转写稿 109s 附近是副歌（106.48s “Never gonna run around…”），实际最接近文本是 69.12s 与 145.28s 的 “♪ Inside we both know what's been going ♪”（少了 “on”），所以既非子串、时间也偏 40s → 应 `unresolved`（或人工修正到 145.28s 后 `manual` + `verified`）。
- 6 张闪卡 `t=0` 的答案来自视频**简介**（发行年份、导演、获奖等，不在转写稿里）→ `source:"description"`，或保持 `unknown`，**不应显示成 [00:00] 可回查**；`atSec:0` 在这些卡上不是时间证据。
- `chapters[].start` 的现状是 `min(evidence.t)`，所以 `startSec` 不是「章节起点」而是「第一个证据点」；schema 允许它，但 **UI/导出不要把它叫做「章节起点」**，文档里应写作「本节首个证据时间」。若要表达讲解起点，应另加 `timelineStartSec`（可选字段，v1 不加，`extensions` 可放）。

**跨段 evidence**：若 quote 跨两段，`segmentIds` 列 2 个 id；`atSec` 用第一段 `startSec`；`endSec` 用第二段 `endSec`。校验时拼接 `seg[a].text + " " + seg[a+1].text` 再判断子串。

**时间漂移检查**：对 `source:"transcript"` 且 `status:"verified"`，断言 `atSec` 与命中段 `startSec` 差 ≤ 1.5s；不满足降 `fuzzy`。对 `endSec`：若给出，应在 `[atSec, atSec + 30]`（一条 evidence 不超过 30s；超出 → warning `EVIDENCE_TOO_LONG`）。

### 5.4 原始资料缺失的降级矩阵（仅字幕、无视频、无音频、无转写）

「原始资料缺失」不是错误，而是**必须显式表达的能力状态**。schema 用 `materials.transcript == null` + `assets` 为空 + `warnings` + `UI grade` 表达。

| 场景 | schema 表达 | 可做 | 不可做 / 诚实提示 |
|---|---|---|---|
| 有字幕/ASR，保留媒体 | transcript 非空 + assets audio/video | 全部能力；点击时间戳可回查 | — |
| **仅字幕，无视频/音频**（`keepMedia=false` 或媒体下载失败） | transcript 非空 + `assets: []`；`warnings:["NO_MEDIA"]` | 总结/笔记/卡/题/问答/导出都可用；时间戳仍是**文本时间锚**，可跳转平台（B 站 `?t=` 行为需实测；YouTube `&t=`） | **不能说「可回查原片」**：只能「定位到转写稿对应段」。UI 标「无本地媒体」；点击按钮从「播放」改为「打开原片」；embedding/检索不受影响 |
| 有视频无音频轨（极少数） | assets video only | 转写用字幕；ASR 不可重跑 | 提示无法 ASR |
| 无字幕且 ASR 不可用（缺 venv/模型，或纯音乐） | `transcript:null` + `contentStage:"collected"`；`warnings:["NO_TRANSCRIPT"]` | 只能元数据、简介、手工笔记；可试「仅总结」但会越界 | 不得生成带时间戳的 evidence；`knowledge.notes` 若手工创建，evidence 必须 `source:"unknown"` |
| 转写失败但媒体在 | transcript null, assets 有 audio | 可重试 ASR；可播放 | 不显示空笔记 |
| 简介/标题来源的卡片/题（YouTube t=0 实测） | `flashcard.source:"description"` 或 evidence `{source:"description", quote:"…"}`；`atSec` **省略**（不是 0） | 仍可复习 | 不显示「[00:00]」；UI 标「出自简介」 |
| 平台侧视频被删/地区限制 | `source` 保留快照；`lifecycle.review.reasons += "SOURCE_UNAVAILABLE"` | 本地笔记仍可读 | 不能重下/重转；不可拿旧 URL 作「已回查」 |

**`atSec: 0` 的语义**：是合法时间（00:00），但**不应用作「无时间」**。无时间的证据直接**不写 `atSec`**（`source` 非 transcript 时 schema 允许省略）。校验规则：若 `source==="transcript"` 且 `atSec===0`，要求 quote 在第一个 segment（或前 3s 内）命中，否则 warning `SUSPICIOUS_T0`。

**封面/媒体可清理性**：`materials.assets[].retention` 的决策表：

| asset | 默认 retention | regenerable | 清理含义 |
|---|---|---|---|
| `audio.m4a`（ASR 输入/复听） | `cleanup` | true（平台可重下，但可能失效/需登录） | 删除后不能重转写；笔记仍在 |
| `video.m4s`（B 站分轨中间物） | `cleanup` | true | **优先清理对象**：合并 mp4 后不再需要 |
| `video.mp4` | `cleanup` 或 `keep`（用户选） | true | 删除不影响笔记 |
| `cover.webp`（YouTube 本地） | `keep`（小） | true | 删了列表无封面 |
| 用户上传附件（未来） | `keep` | false | 永不自动清理 |

- 0.3.0 的 `keepMedia` 是「一次性全局开关」，且 `keepMedia=false` 时只保留音频（B 站）；schema 把**每个 asset 的留存意愿**数据化，0.4 才能做「每视频/每资产 保留或清理」。
- 清理操作**不得**改 `knowledge.json` 的 `knowledge.*`，只改 `materials.assets`（移除条目）、追加 `derived.cleanups[]`（谁在何时删了什么）与 `warnings += "MEDIA_REMOVED"`；`durationSec` 与时间戳仍在，所以证据仍有效。

---

## 6. 专项：`notes.md` 过期（QA 指出的既有缺陷）如何被 schema 根治

### 6.1 现状证据（实测）

| 样本 | notes.md mtime | 当前 notes.json mtime | 现 notes.json 标题 | notes.md 里的旧标题 | 结论 |
|---|---|---|---|---|---|
| BV1JHJD6fEU8-p1 | 14:30:29 | 15:20:37 | `TextFold：可折叠文本阅读工具` | `TextFold：用折叠降低认知负担的阅读工具` | **过期** |
| yt-dQw4w9WgXcQ | 15:18:08 | 15:23:36 | `Rick Astley 经典歌曲《Never Gonna Give You Up》歌词与结构` | `Rick Astley《Never Gonna Give You Up》官方MV 4K重制版——…` | **过期** |

原因（源码）：`opExport`（`lib/index.js:184-192`）只在用户点「导出 Markdown」时 `fs.writeFile` 生成，是**一次性快照**；`opSummary/opNotes/opCards/opQuiz` 之后不会重写它，也不记录任何「输入版本」。产品规范 §11.2(B) 已经承认此缺陷（「0.3.0 最低：重新生成任一产物后自动把 notes.md 标为待重新导出」），实测 0.3.0 仍未实现该提示。

### 6.2 Schema 的解决方式：把 notes.md 从「文件」变成「有来源的派生视图」

```json
{
  "derived": {
    "notesMd": {
      "path": "notes.md",
      "sha256": "sha256:<文件字节哈希>",
      "generatedAt": "2026-12-20T06:30:29.389Z",
      "inputs": [
        { "ref": "knowledge.summary", "sha256": "sha256:<summary 文本/对象的哈希>" },
        { "ref": "knowledge.notes",  "sha256": "sha256:…" },
        { "ref": "knowledge.flashcards", "sha256": "sha256:…" },
        { "ref": "knowledge.quiz", "sha256": "sha256:…" },
        { "ref": "materials.transcript", "sha256": "sha256:…" }
      ],
      "renderer": "renderNotesMarkdown@0.3.0"
    }
  }
}
```

- `inputs[].ref` 用**逻辑引用**（`knowledge.summary` 等）而非文件路径，因为 0.4 后 `knowledge.json` 是真源；哈希取「该子对象 JSON 的规范化字节」= `stableStringify(subobject)`。为了和旧文件兼容，迁移时可对旧文件字节哈希。
- `renderer` 记生成器版本；换模板后即便输入未变，也可被判 stale。

### 6.3 判定规则（V-15 的精确算法）

```js
function notesMdState(k, fileBytes) {
  const d = k.derived?.notesMd;
  if (!d) return fileBytes ? "untracked" : "absent";          // 有文件但无记账 → 不能信
  if (sha256(fileBytes) !== d.sha256) return "modified_externally";
  for (const inp of d.inputs || []) if (hashSub(k, inp.ref) !== inp.sha256) return "stale";
  return "fresh";
}
```

| 状态 | 含义 | UI | 自动行为 |
|---|---|---|---|
| `fresh` | 字节哈希 + 全部输入哈希都匹配 | 无提示，[导出 Markdown] 可用 | — |
| `stale` | 任一输入（summary/notes/cards/quiz/transcript）变了 | 视频头 chip「导出已过期」+ [重新导出]；`review.needsReview=true, reasons += "NOTES_MD_STALE"` | 建议：**任一产物重生成成功后自动重写 notes.md**（product spec 允许「自动重写」）；若选不自动写，则必须把该状态持久化，不能只在内存 |
| `modified_externally` | 用户手改了 notes.md 或文件被拷贝 | 「导出文件已被外部修改」+ 提供 [用当前知识覆盖] / [另存为 notes.manual.md] | **不自动覆盖**，先备份 `notes.md.bak-<ts>` |
| `untracked` | 有 notes.md 但 `derived.notesMd` 缺失（迁移前/手写） | 「未验证的导出」 | 迁移时补记账；如内容与确定性渲染不一致，标 `untracked` 并提示重导 |

**确定性渲染**：`renderNotesMarkdown` 接受 `{summary, notes, cards, quiz, transcript, meta}` 并输出纯函数文本（无时间=无 now()）；迁移/校验时重渲染一次与文件比对，若不同 → stale/untracked。这给「老 notes.md 是不是当前导出」一个**客观判据**，不靠时间戳猜。

**迁移时的初始状态**：两个样本的 `derived.notesMd` 由 mtime/标题比对可判 stale（见上表）→ `lifecycle.review {needsReview:true, reasons:["NOTES_MD_STALE"]}`；`derived.notesMd.sha256` 仍记**当前文件**的哈希（它是文件现状），`inputs` 取迁移时 current hashes（所以与 inputs 不一致 → stale）。这比「不记录」强：用户能看到到底为什么过期。

**对导出的额外要求**（与共享/隐私相关）：`notes.md` 头部 YAML frontmatter 可写 `id, title, platform, url, author, duration, generatedAt, schemaVersion, tags, stale:false`（Obsidian 可读）；**不得**写绝对路径、cookie。`notes.md` 是人工可读视图，**不是真源**；任何写回都须回到 `knowledge.json`。

---
## 7. 生命周期、不可变性与人工编辑

### 7.1 单视频状态机（内容层 = 物化；不保存「历史」）

```
collected ──transcript──▶ transcribed ──summary+notes──▶ summarized ──cards+quiz──▶ completed
     │                        │                               │                          │
     └── 失败/部分失败：保持前一状态 + provenance.warnings + knowledge.* = null ─────────┘
                                ▲                                                         │
                                └──────────────── 重新转写（force）→ 所有下游产物标 stale ─┘
```

- **重新转写**（`force`）会改变 `transcript` 哈希 → 依赖它的 summary/notes/cards/quiz/qa 一律变为「基于旧转写的过期产物」：不删，但 `provenance.inputs[].sha256` 与新哈希不符 → 校验出 `STALE_ARTIFACT`；`review.needsReview=true`。UI 应给 [全部重新生成] / [保留旧产物但标过期]。**绝不能静默把旧总结当新转写的结果。**
- **重新生成单个产物**（如 notes）：只替换该产物，`revision+1`，其 `provenance.createdAt` 更新；**若该产物 `humanEdited===true`，默认阻止覆盖**，需显式「覆盖人工编辑」并保留 `derived.audit[]`（或 `*.bak`）。
- **删除**：`lifecycle.archivedAt` 或 01 的 `trash/<id>/`（软删）；`relations` 里指向它的引用变 dangling（warning）；tombstone 进 manifest 让同步端知道。
- **清理媒体**：只改 `materials.assets`（§5.4），不改 `knowledge`，不清 `derived.notesMd` 的 transcript 输入哈希（transcript 还在）。

### 7.2 人工编辑（不静默覆盖，是 schema 的一等公民）

- **字段粒度**（v1 先在产物粒度）：`provenance.humanEdited:true, editedAt, editNote`。若某个产物人工编辑后又被 AI 重新生成 → 旧版本保留在 `derived.revisions[]`（可选；或 `artifacts/<name>.<ts>.json`），新版本 `provenance` 的 `inputs` 可引旧产物；UI 显示「AI 已于 X 重写，此前有人工修改」。
- **建议的 v1.1 扩展**（可选，`extensions` 放）：`fieldEdits: [{path:"tags", at, by:"human"}]`；v1 不做复杂 CRDT。
- **标签合并冲突**：`tags` 人工写、`autoTags` AI 只写自己字段 → 永不覆盖。`classification.topics` AI 建议进 `suggestedTopics`（v1 可放 `extensions.suggestedTopics`），人工确认后写 `topics`。
- 所有 `humanEdited` 都必须能回答「谁改的」：`editedBy` 可选（v1 可无，默认本机用户）；多人共享时（task-7）必须在 pack/同步层加 actor id，schema 留 `extensions.editedBy`。

### 7.3 质量与审阅（`lifecycle.review`）

- `needsReview` 是派生 + 人工确认的组合：校验器每次写 `reasons[]`（机器可读枚举）。建议枚举：`NOTES_MD_STALE`, `EVIDENCE_UNRESOLVED`, `CARD_T0`, `QUIZ_T0`, `EVIDENCE_MISSING`, `STALE_ARTIFACT`, `SYNC_CONFLICT`, `SOURCE_UNAVAILABLE`, `MISSING_ASSET_SHA256`, `LEGACY_NEWER`, `FELL_BACK_TO_LEGACY`, `DURATION_MISMATCH`。
- `lastReviewedAt/lastReviewedBy` 只由人工「确认」动作写；确认后 `needsReview=false`，`reasons` 清空（或保留在 `previousReasons` 里）。
- 机器信号（如 `evidenceUnresolved=1`）不因人工确认而消失——它应留在 `derived.quality`（或重新计算时恢复）；**人工确认是「我已知情」，不是「数据变对了」**。

### 7.4 保留与隐私（与 01/03/04 的接口）

- `lifecycle.visibility` 默认 `private`；`unlisted`/`public` 必须由用户显式设置，并满足 V-12（版权状态已知或人工审核过）。
- `provenance` 不含任何凭据；`source.url` 是公开视频页（不要写带签名的 CDN 下载地址）。
- 共享包默认 `scope:"text"`，`media` 默认不带；`excludeRules` 明确排除 `settings.json`、`youtube-cookies.txt`、`*.tmp`、`.asr.json`、`exports/`。

---

## 8. 分阶段路线（只列 schema 相关，产品代码不在本任务范围）

| 阶段 | 目标 | 交付物 | 验收 |
|---|---|---|---|
| **P0 · 设计定稿（本轮）** | 文档 + schema 草案 + 迁移映射 + 校验规则 | `docs/knowledge/02-knowledge-schema.md`；`schemas/knowledge-1.schema.json`（把 §3.2 原样复制）；`docs/knowledge/fixtures/` 不放版权内容，只放脱敏/合成 fixture | schema 通过 `Draft202012Validator.check_schema`；合成 fixture 正/负例各 ≥3 通过 |
| **P1 · 纯函数与迁移（0.4.0）** | 不改 UI 先建数据层：`migrateLegacyToKnowledge`、`validateKnowledge`、`renderNotesMarkdown` 确定性化、`snapshotSha` | `lib/knowledge-schema.js` / `lib/migrate.js` / `lib/validate.js`；单元测试（Node builtin `node:test`，不引入 npm 依赖） | 对两样本（复制到临时目录）迁移：结构 0 error；计数与 §1.2 一致；重复迁移幂等；回滚不破坏旧文件 |
| **P2 · 写入路径切换（0.4.x）** | 新生成走 knowledge 真源 + 双写旧镜像；`notes.md` 记账 + 任一产物变化即 stale/自动重写；`meta.json` 只做列表缓存 | `lib/store.js` 增 `readKnowledge/writeKnowledge`；`lib/index.js` 的 opSummary/opNotes/opCards/opQuiz 写 knowledge；`derived.notesMd` | 重新生成 notes 后：`notesMdState==="stale"`（或自动 fresh）；UI 显示过期提示；旧客户端读旧文件不崩 |
| **P3 · 分类与跨视频（0.4.x–0.5）** | `tags`/`autoTags`/`topics`/`concepts/`/`relations`；索引重建；可选 embedding | `library/concepts/*.json`、`topics.json`、`index.json` 重建器；`derived.embedding` 指针 | 两视频有 topic/concept 引用；删 concept 不丢视频正文；索引损坏可重建；向量索引可删 |
| **P4 · 共享/同步契约（0.5，与 task-6/7 联调）** | `manifest.json`、`contentHash`、`tombstones`、冲突保留 | 导出器/导入器（storage-researcher 方案） | pack 无凭据/无绝对路径；同 pack 二次导入不重复；冲突保留双方并标 `SYNC_CONFLICT` |

**不做什么（避免范围漂移）**：不改成数据库；不做多人实时协作；不做向量数据库内置；不改 0.3.0 的 settings v2 与 cookie 处理；不把 summary 从 Markdown 改成 JSON 结构化（v1 保持文本兼容，后续再议）。

---

## 9. 风险与未知（诚实清单）

### 9.1 已确认的风险

| 风险 | 证据/原因 | 缓解 |
|---|---|---|
| **`notes.md` 过期**（已发生） | 两样本 mtime 与标题均不一致 | `derived.notesMd` + V-15 + 自动重写/标 stale（§6） |
| **时间戳可信度被高估** | YouTube 1 条 evidence 未命中；6 卡/1 题 `t=0`；`repairNotesTimestamps` 会改写时间和 chapter.start | `evidence.status` + `anchorMethod` + 校验器，不再一律显示「✓可回查」；UI 区分绿/黄/红 |
| **ASR 专名错误** | B 站样本把 TextFold 转成 “Texhold”；concepts 里 `TextFold@1` 其实在 ASR 文本中是 Texhold | `concepts[].aliases` 收 ASR 变体；不自动「纠正」逐字稿（原文不可变）；搜索时 aliases 兜底 |
| **quiz 选项前缀不一致导致导出重复 A.** | 实测 B 站 `options` 自带 `A. `，YouTube 不带 | schema V-14 规范化；迁移器去前缀 |
| **`meta.json` 的汇总与文件漂移** | `meta.summary.createdAt` 与 `summary.json` 可不同步（重生成中间失败）；`quiz/chat` 无 count | `meta` 降级为缓存；列表索引校验 `knowledgeSha256` |
| **source.durationSec ≠ transcript.durationSec** | 297 vs 296.256 | 两字段分别保留；不强行对齐；V-02 warning |
| **B 站分 P URL 缺 `?p=1`** | `PLAYER_URL` 仅 page>1 加 | canonicalKey 显式 `:p1`；迁移补齐 url 需确认不破旧数据 |
| **迁移大文件哈希耗时** | video.mp4 30 MB × N | 迁移时按需/后台算，manifest 用流式 sha256；或先用 size+mtime 占位（`sha256` 可空？schema 当前 asset 的 sha256 非必填，OK） |
| **版权未知被当作可公开** | 现状完全无 rights 字段 | `rights.status:"unknown"` 默认阻断公开导出（V-12）；共享包里带 `rightsNotice` |
| **`notes.md` 被外部手改** | 用户可能用编辑器改 | `modified_externally` + 先备份再覆盖；导出文件注明「由 knowledge 生成，手改请回写」 |

### 9.2 未决问题 / 需团队确认

1. **`concepts` 与 `topics` 的 id 生成**：中文术语的 slug（拼音 vs hash）谁定？建议 `c_zh_<8位hash>` 起步，display 靠 `term`，可后续人工 slash 命令重命名（改名改所有引用）。
2. **`contentStage` 是否要 `partial`**：本 schema 用「前一阶段 + null 产物 + warnings」表达部分失败；如果 UI 需要显式 `partial`，与 01 统一。
3. **summary 是否要结构化**（`sections[]` 而非 Markdown 文本）：v1 保留 `format:"markdown"` 兼容 0.3.0 的 `summary.json`；结构化拆分列为 v2 候选。
4. **`chapters[].startSec` 语义**：继续当「首证据时间」（现状）还是新增 `timelineStartSec`？建议文档先称「本节首个证据时间」，不改字段）。
5. **embedding 存哪**：本地 `.f32` + sqlite/JSON 索引，还是外部向量库？属 task-6/7 决定，本 schema 只留 `derived.embedding` 指针位置。
6. **`meta.json` 何时退场**：建议 0.4 只读兼容、0.5 移除写；需要与产品/QA 确认客户端是否读它。
7. **是否要给单条 knowledge 做内容寻址目录**（`objects/sha256/...`）：schema 不依赖；task-6 可自行映射，只要 `id` + `contentHash` 一致。

### 9.3 资料来源（参考标准/规范）

- JSON Schema 2020-12：<https://json-schema.org/draft/2020-12/schema>（本 schema `$schema` 用此 dialect；`jsonschema` Draft202012Validator 实测通过）。
- W3C Web Annotation Data Model（2017-02-23 REC）：<https://www.w3.org/TR/annotation-model/>；`TextQuoteSelector` 的 `exact/prefix/suffix` 与时间锚点思想 → 本 schema `evidence.quote/atSec` + `segmentIds` 的规范化匹配（见 W3C Selectors and States <https://www.w3.org/TR/2017/NOTE-selectors-states-20170223/>：`TextQuoteSelector` 用 `exact` + `prefix/suffix` 统一定位，`FragmentSelector` 用媒体片段）。
- W3C Media Fragments URI 1.0（2012-09-25 REC）：<https://www.w3.org/TR/media-frags/>，`#t=10,20` 的 `npt` 时间区间；B 站/YouTube 的 `?t=` 秒参数是同类实践 → 本 schema 的 `atSec/endSec` 单位约定与「秒」一致。
- schema.org `VideoObject`（Google 视频结构化数据必填/推荐字段：`name, thumbnailUrl, uploadDate, duration, contentUrl, embedUrl, creator` 等）<https://developers.google.cn/search/docs/appearance/structured-data/video>；本 schema `source.title/durationSec/publishedAt/thumbnailUrl/author` 与其字段语义对齐，便于未来导出 JSON-LD（不把 `duration` 写成 ISO 8601 字符串，内部用秒，导出时再转 `PT…S`）。
- Obsidian Properties / YAML frontmatter：<https://obsidian.md/help/properties>（与 <https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/Editing%20and%20formatting/Properties.md>）：属性类型 Text/List/Number/Checkbox/Date/Tags；**不支持 nested properties 的可视化**、属性里不支持 Markdown、单类型全局约束 → `notes.md` 的 YAML frontmatter 只放扁平标量/列表（`id/title/platform/url/author/duration/tags/generatedAt`），不要放嵌套对象；嵌套数据留在 `knowledge.json`。
- Google Open Knowledge Format（OKF）v0.1 草案：<https://raw.githubusercontent.com/tim-kaa-py/ai-wiki/9c5844a84a2ccac6353f65d3eb8d405c85dcc0fe/sources/repos/2026-06-12_google-cloud_open-knowledge-format-okf-v0-1-spec.md>（原始 repo：`https://github.com/GoogleCloudPlatform/knowledge-catalog/tree/main/okf`）：bundle = markdown + YAML frontmatter，必填 `type`，未知字段应保留、消费方必须容忍未知类型/断链，`index.md`/`log.md` 保留名；→ 本 schema 的 `extensions` + 未知字段保留 + `index.json`（我们选 JSON 目录而非 markdown index，属兼容取舍）。
- 内容寻址 / 哈希去重：`sha256:<hex>` 以算法前缀显式标注（类似 IETF RFC 6920 `ni:` URI 的哈希命名思路，<https://www.rfc-editor.org/rfc/rfc6920>）；本 schema 只是用 `sha256:` 前缀与 RFC 6920 的算法自描述理念一致，不声称实现 `ni:` URI。

---

## 10. 附录：给实现者的一页清单

- **JSON Schema 文件**：把 §3.2 的 `json` 代码块保存为 `schemas/knowledge-1.schema.json`（当前 `$id` 为占位 `https://dsh-bili-study.local/schemas/knowledge-1.schema.json`）。
- **校验入口**：`validateKnowledge(k, {readFile, strict})` → `{errors, warnings, stale, evidenceStats}`；L0 失败不写；L1 写 `provenance.warnings` + `review.reasons`。
- **迁移入口**：`migrateLegacyToKnowledge(videoDir)` 纯函数（输入旧 JSON 文本，输出 knowledge 对象 + warnings）；**幂等**；测试用两个样本的**临时副本**，不要提交样本内容。
- **`notes.md`**：`derived.notesMd.inputs[]` 用逻辑引用（`knowledge.summary` 等）+ `stableStringify` 哈希；`renderNotesMarkdown` 改为确定性 `renderNotesMarkdownV2`；任一产物变了先比对，stale 就提示/重写。
- **索引**：`index.json` 从 knowledge 重建；`knowledgeSha256` 用于判断缓存条目过期。
- **测试基线**：用 §1.2 的数字做断言；至少覆盖 schema 正例 1 个（合成的最小视频，不含版权文本）、负例 6 个（§3.2 所述）、V-14 quiz 前缀、V-15 notesMd stale、V-09 evidence unresolved。

*文档结束。若有与 `01-kb-management.md` 生命周期/字段名冲突，以本文的 `knowledge.json` 字段表为准协调（见 §3.5、§7.1 已对齐项）。*

