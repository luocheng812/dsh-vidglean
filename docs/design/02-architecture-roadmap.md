# 02 · VidGlean 架构演进路线图（设计稿）

> 只做设计与规划，不改仓库代码。
> 基线：`dsh-vidglean@0.1.0`，git `08e8647`；DSH `0.3.0-rc.4`；Node 运行时实测 `v24.22.3`，但 `engines.node >=20.11` 必须守。
> 行号均以 **HEAD 08e8647** 为准（`git show HEAD:<file>` 核对）。撰写当轮 lead 的工作树已在改 `lib/index.js`、`lib/pipeline.js`、`lib/bili.js`、`lib/youtube.js`、`client/client.js` 并新增 `lib/abort.js`；这些用「**在途**」标注，**不计入基线行号**（工作树 index.js 已从 1194 行长到 1268）。
> 路径相对仓库根；数据路径相对 `~/.dsh/vidglean`。
> 调研事实：DSH 内置包 README/源码（`@deepseek-ai/*` 0.3.0-rc.4）；`dsh-doc` skill 的 `host-plugin.md` / `practices.md` / `configuration.md`；本机 profile `~/.dsh/profiles/desktop`。均为只读。

## 0. 结论摘要（先看这一页）

| # | 决定 | 一句话理由 |
|---|---|---|
| 1 | **0.1.x 只加固** → **0.2.0 做可靠性** → **0.3.0 做长视频/规模化** | 先止血（取消/超时/body/校验），再把「重启丢任务」「搜索每次全量读」修掉，最后做贵且要评测的事 |
| 2 | **不引入 `knowledge.json` 作唯一真源**；保持 `library/<id>/*.json` 分文件 + 派生 `cache/` | 分文件已按工件解耦；聚合大文件会让每次 note/card 写入都重写 transcript，且丢部分成功语义 |
| 3 | 全文索引 = **进程内快照缓存**（mtime+size 签名失效，TTL 只做 stat 节流），先不落盘；倒排只在实测触发后做 | 当前只有 2 条视频、单条 transcript 7–10 KB；零依赖、改动最小、可回退 |
| 4 | jobs 自建 **`dataRoot/jobs/<id>.json`**；重启把 `running` 记为 `interrupted`，**不续跑**；内存 Map 保留为热缓存 | 下载/ASR/LLM 都不可幂等续跑；能恢复「状态 + 日志 + 结果引用」已满足面板需求 |
| 5 | DSH `ctx.jobs` **不复用** | 0.3.0-rc.4 的 `dsh-jobs-local` 是进程内、按 agent session 归属；README 明说重启即失，持久要另实现；面板 HTTP 任务没有 session |
| 6 | RAG：**先评测集/基线，再改算法**；零命中不再退回最早片段；citations 只列回答里真实标注的时间戳 | 目前无金标准数据、无 RAG 测试；「改好」必须可测，否则只能叫「换了打分」 |
| 7 | PlatformAdapter 注册表是**插件内部抽象**（不是 DSH API）；静态注册、无 I/O；generic 默认**不再**复用 YouTube cookies、只沿用代理 | generic 复用 YouTube cookies 属隐私越权；注册表解决三处重复分发（pipeline ×2 + index） |
| 8 | 现有 7 个用户偏好继续 `settings.json`+面板；**新部署级 tunable 才进 DSH Config**，先做 schemastery peer 依赖 spike；同 key 不双写 | DSH 规范要求 tunable 进 Config，但 Config 表单只编辑 `.volatile()`、持久化到 profile patch，且需 `@deepseek-ai/schemastery`；未验证前不动现状 |

**版本一句话**：0.1.1 = 在途加固 + 测试；0.2.0 = jobs 持久化 / 搜索缓存 / RAG 最小改进 / PlatformAdapter / 校验统一 / Config spike；0.3.0 = 长视频分块摘要 + 条件性持久索引 + Config 或明确不做。

---

## 1. 现状与证据

> 只列与本次六项设计直接相关的事实。全量现状见 `docs/ARCHITECTURE.md`。

### 1.1 平台层：三值 if + 三处重复分发

| 事实 | 证据（HEAD） |
|---|---|
| 判定三值：`youtube`（host 锚定）→ `bilibili`（BV/av/b23/bili2233）→ `generic`（任意 http(s)）→ `null` | `lib/pipeline.js:110-117` |
| `prepare()` 用 `if platform === …` 分发到 `prepareBili` / `prepareYtdlp` | `lib/pipeline.js:124-130`；`prepareBili` 132-248；`prepareYtdlp` 325-490 |
| `resolveIdFromUrl` **又写了一遍**平台分支（youtube 直接拼 id、generic 取 hash、其余落入 B 站 API） | `lib/index.js:619-635`（623-628 重复判定） |
| `prepareYtdlp` 一个函数同时服务 youtube 与 generic（`isYt` 分支 + `platform` 参数），generic 的 id 用 `extractUrlId`（path+**query** 的 FNV-1a） | `lib/pipeline.js:325-341`；`lib/youtube.js:45-64`（`path = u.pathname + u.search`，utm 会变新 id——ARCHITECTURE.md:186 已认） |
| 两端 env 在 `opIngest` 一处拼好、**不分平台**一起传给 `prepare`：同时带 `cookie`（B站）、`cookies`（YouTube 临时文件）、`proxy`、`maxHeight`；连 B 站 ingest 也会写 YouTube 临时 cookies 文件 | `lib/index.js:93-115`（尤其 94-110）；`lib/settings.js:123-138` |
| generic 的代理 = `settings.youtubeProxy` 或自动探测（同一 `resolveProxy`）；MAX_HEIGHT 也用 `youtubeMaxHeight` | `lib/index.js:94,108`；`lib/youtube.js:88-97`；`lib/pipeline.js:327,456-457` |
| 平台标签只有 3 个常量 + `labelOf`；注释自己写了「加新平台要改 pipeline 分支」 | `lib/platforms.js:11-19` |
| 平台测试只测识别 + id + 标签（纯函数），没有 `prepare` 分发测试、没有 adapter 合约 | `test/platforms.test.mjs:1-47`（47 行）；`git show HEAD:test/platforms.test.mjs` |

### 1.2 存储与搜索：多文件真源，搜索每次全量读

| 事实 | 证据 |
|---|---|
| 每条视频一个目录，`meta/transcript/summary/notes/cards/quiz/chat.json` + `notes.md` + 媒体 | `lib/store.js:94-125`；`docs/ARCHITECTURE.md:127-141` |
| **写者分散**：`quiz.json` / `chat.json` 绕过 store，直接 `store.writeJson(join(videoDir…))` / `fs.readFile` | `lib/index.js:160, 180-183, 192, 197` |
| `getVideo` 只读 5 个文件；`quiz`/`chat` 由 `loadVideo` 补读 → 「一个视频的完整形状」有两处定义 | `lib/store.js:94-103` vs `lib/index.js:187-202` |
| `meta` 内嵌派生投影：`summary` / `notes` / `cardCount` 在写完产物后再 `writeMeta`（两步、可中途崩）；`quiz` 没有对应 meta 字段；`saveNotes` 不改 `meta.updatedAt` ⇒ 列表排序/状态可能与文件不一致 | `lib/index.js:124-125,137-138,149-150,160`；`lib/store.js:115-125` |
| `listVideos()` 每次 `GET /library` 都同步读 N 个 `meta.json`（无缓存） | `lib/store.js:49-65`；`lib/index.js:777-779` |
| `searchLibrary` 每次查询：`readdir` 后对每条读 meta + notes + cards + quiz + summary + transcript 共 6 个文件，再拼大字符串 `hay` 做 `includes`；**无缓存、无索引** | `lib/knowledge.js:55-122`（读 62-104、拼 105、过滤 106） |
| 搜索被静默截断：`summary` 只取前 8000 字、`transcript` 只取前 20000 字 → 长视频后半段搜不到 | `lib/knowledge.js:95, 103` |
| 无 `knowledge.json`、无全文索引；`knowledge-pack` 已经是 manifest + 文件（只读导出，不是真源） | `docs/ARCHITECTURE.md:157, 187`；`lib/knowledge.js:125-207` |
| 测试只有 1 条搜索冒烟（正文命中 + platform/tag 过滤 + limit） | `test/knowledge.test.mjs:106-114` |
| 数据事实：本机 library 2 条（BV 一条 15.7 MB、yt 一条 32.7 MB；transcript 10 KB / 7 KB），`settings.json` schema 3 | 只读统计（`~/.dsh/vidglean`），2026-12-20 |

### 1.3 jobs：内存 Map、无上限、无持久、无取消（HEAD）

| 事实 | 证据 |
|---|---|
| `const jobs = new Map()`；`jobSeq` 自增；`startJob` 新建 `{id, action, params, status, logs[], result, error, startedAt, finishedAt}`；`.then` 设 done / `.catch` 设 error；`finally` 只写 `finishedAt` | `lib/index.js:54-78` |
| 无容量上限（在途 lead 已加 `MAX_JOBS = 100` + `pruneJobs`：先删最老终态，不动 running） | 基线无；在途 diff |
| 只有 `GET /jobs`（最后 30 条倒序）、`GET /job?id=`、`POST /jobs/clear`（删非 running） | `lib/index.js:1112-1129` |
| 无 `/jobs/cancel`、无 AbortController、`startJob` 不接 signal；`execute` 也没接 `exec.signal` | `lib/index.js:479-614`（execute(args, exec) 没用 exec）；`startJob` 56 |
| 重启 = 全丢：日志、状态、结果都只在内存；`exports/<id>-<action>.json` 只对 6 个动作写快照（ingest/summary/notes/cards/quiz/learn），且不是 job 状态 | `lib/index.js:1100-1105` |
| 并发竞争：`POST /jobs` 对同一 id 可重复启动；`/video-tags` 等写 meta 的路由不受 job 锁约束；`/storage/clean` 只用「有 running 就拒绝」做粗保护 | `lib/index.js:790-808, 878-884, 1079-1110` |
| 测试：只有 `/jobs` 未知 action 400 + `/jobs/clear` 200 两条 | `test/api.test.mjs:179-192` |

### 1.4 RAG：关键词 includes，citations 不是「引用」

| 事实 | 证据 |
|---|---|
| `tokenize`：小写后正则取 ASCII 词（≥2 字符）或 CJK 1–2 字（`/[a-z0-9_]{2,}/g`、`/[\u4e00-\u9fff]{1,2}/g` 两个分支）— 中文是**不重叠**的 1–2 字块（`视频总结` → `视频`, `总结`），无停用词 | `lib/analyze.js:304-309` |
| `rankSegments`：对每个 query token 做 `text.includes(t)`，长度 ≥2 加 2 分、否则 1 分；数字命中 +3；**无 IDF、无 tf、无长度归一、无位置/时间因素**；按 `score` 排序取 top `limit` 后按时间重排 | `lib/analyze.js:311-329` |
| **零命中兜底 = 最早 limit 段**（`chosen = top.length ? top : scored.slice(0, limit)`）→ 答案可能拿无关片段当依据 | `lib/analyze.js:326` |
| `answerQuestion`：取 top 10 → 拼 `[mm:ss]` 上下文 → 调 LLM；返回值 `citations = ranked.map({t,end,text.slice(0,120)})` — 是**检索列表**，不是模型实际引用；`ASK_SYSTEM` 只要求模型在句末标 `[mm:ss]`，**没有事后核对** | `lib/analyze.js:331-341`（335-336, 340） |
| chat 记录写成 `{q,a,citations,at}`；client 直接以「依据片段（N）」展开这 10 条检索片段，与答案是否真的引用无关 | `lib/index.js:182`；`client/client.js:1186-1195` |
| 长视频：`transcriptForPrompt` 严格 ≤ maxChars：头 88% + 尾 12%，中间被整段丢弃，summary/notes 只看头尾 → 无分块摘要 | `lib/analyze.js:58-81`；`docs/ARCHITECTURE.md:191` |
| 测试：`test/` 中 **0 条** `rankSegments` / `answerQuestion` 测试 | 全仓 grep `test/` |

### 1.5 配置：`settings.json` + 面板是现有事实标准

| 事实 | 证据 |
|---|---|
| `settings.json` schema 3 共 9 个键：`asrModel, language, keepMedia, provider, model, youtubeProxy, youtubeMaxHeight, biliUid, biliUname`；`DEFAULT_SETTINGS` 23-33；`HTTP_WRITABLE_SETTINGS` = 前 7 个（38） | `lib/settings.js:23-38` |
| `POST /settings` 只做「键在白名单」检查，**不做类型/枚举/范围校验**；任意值进 `saveSettings` → `normalizeSettings` 宽松强转（`asString`/`asNumber` 只挡非预期类型，`keepMedia` 用 `!== false`：字符串 `"false"` 会变成 true；`youtubeMaxHeight` 任意数字、`asrModel` 任意字符串） | `lib/index.js:1053-1077`；`lib/settings.js:49-87` |
| 面板是动态读写：4 个设置 tab，分段按钮按枚举值选择后 `POST /settings`；打开设置页会触发 `loadStatus/loadAccount/loadStorage` | `client/client.js:1478-1577`（枚举：maxHeight 360/480/720/1080、asrModel base/small/medium、language zh/en/auto、keepMedia bool）；`client/client.js:356-362, 699, 710` |
| 插件**没有** `export const Config`；`cordis.patch.yml` 只有 `insert id/name`，没有 `config`；`apply(ctx)` 只收 ctx | `lib/index.js:1140`；`cordis.patch.yml`；`package.json:44-51` |
| 无 `peerDependencies`、无 `@deepseek-ai/schemastery` 依赖；devDependencies 仅 lint/prettier/bumpp（`package.json:80-86`）；全仓 `node_modules` 无 `@deepseek-ai/*` | `package.json`；`node_modules` 列表 |
| 本机安装方式：profile `package.json` 里 `"dsh-vidglean": "link:<本地仓库路径>"`；profile 的 `node_modules/@deepseek-ai` 目录为空（`Get-ChildItem` 0 项） | profile `~/.dsh/profiles/desktop/package.json`（只读） |
| `provider/model` 与宿主 `agentDefaultModel.currentSelection()` 是「二选一」语义：settings 非空优先，否则宿主默认 | `lib/analyze.js:7-16`；`client/client.js:1581-1583` |

### 1.6 取消/超时/安全（HEAD 现状；多数在途）

| 项 | HEAD 现状 | 证据 |
|---|---|---|
| `exec.signal` | tool `execute(args, exec)` 完全不读 `exec.signal`；`op*` 都不接 signal | `lib/index.js:479`；`lib/index.js` 93-233 |
| LLM 取消 | `streamCompletion` 已收 `signal` 并传 `ctx.llm.stream`；但所有 op 都没传；`catch` 把任何异常包成 `StudyError('LLM_FAILED')` → 丢掉 AbortError 身份 | `lib/analyze.js:18-45`（28, 37-39）；`lib/index.js:122,134,147,159,169-175` |
| `opLearn` 逐步 catch | 每步 `try/catch` 后继续 → 即使 abort 也会把后续步骤记成 `*Error` 并最终「成功返回」 | `lib/index.js:204-233` |
| B 站 API / 下载 | `api()` 只有自己的 20s timeout AbortController，不能接外部 signal；`downloadTo` 接受 signal，但调用方不传 | `lib/bili.js:25-47`；`lib/bili.js:283-290` |
| 子进程 | `run()` 只有 `timeoutMs`，超时 `child.kill()`（无 SIGKILL 升级、不区分超时错误）；ASR/ffmpeg/yt-dlp helper 全部没有 signal：`asrTranscribe`、`extractAudioWav`、`muxAudioVideo`、`youtube.runPython`、`runHelper` | `lib/pipeline.js:40-103`；`lib/youtube.js:99-165` |
| `/status` 成本 | **每次 GET** 都 `environment()`：spawn ffmpeg/python/faster_whisper/yt_dlp/qrcode 共 5 个子进程（超时 8–20s）+ `accountInfo()` 调 B 站 nav + `resolveProxy` tcp 扫 4 端口 + 读凭据 | `lib/index.js:728-776`；`370-427`；`343-368`；`lib/youtube.js:69-97` |
| `readBody` | 无大小上限，`for await` 拼完整个 body；JSON parse 失败**静默返回 `{}`**；数组也通过 `typeof === 'object'` | `lib/index.js:709-719` |
| `opDelete` POSIX bug | 用 `LIB_DIR + '\\'` 做前缀；POSIX 下 `dir` 无法以 `\` 结尾 → 永远抛 `bad path` | `lib/index.js:248-250`（在途修） |
| 超时口径 | tool `timeoutMs: 3600000`（1h） vs client `pollJob` 2h 超时；`pipeline.run` 默认 30m、ASR 60m、下载 20m，各不一致 | `lib/index.js:478`；`client/client.js:477`；`lib/pipeline.js:40,83` |

在途（工作树 diff，截至写稿）：已看到 `lib/abort.js`（`abortError()/throwIfAborted()`，name `AbortError` + code `ABORTED`）、`MAX_JOBS`+`pruneJobs`、`signal` 进 bili/pipeline/ops/execute、`MAX_BODY_BYTES = 2 MiB`、`envCache` / `biliLoginCache` + `?fresh=1`。这些**不在 HEAD 行号内**，下文 §2.6 只列「还要确认的缺口与验收点」。

### 1.7 DSH 侧事实核查（决定 Config / jobs 怎么做）

| 问题 | 结论 | 证据（0.3.0-rc.4 已安装包） |
|---|---|---|
| DSH 有持久化 job 服务可复用吗？ | **没有**。`@deepseek-ai/dsh-jobs` 是抽象 contract；`dsh-jobs-local` 是进程内实现：`"Jobs are process-local — live execution and output rings die with the harness process"`；`dsh-jobs` README：`"Jobs managed by the shipped in-process registry die with the harness process; durable execution across restarts needs a different backend implementing this contract"`。且 job 属于 agent session（`SessionId` owner 隔离），面板的 HTTP 任务没有 session，要接还得有 controller（`dsh-tool-jobs`）。`dsh-schedule` 是定时指令投递（持久但不是 job 记录），`dsh-storage-json` 是通用 JSON 域后端（无 job 语义），都不采用。 | `@deepseek-ai/dsh-jobs/README.md`（Summary / Known Limitations）；`dsh-jobs-local/README.md`（Known Limitations 第 1 条）；两包 `package.json` 均 `0.3.0-rc.4` |
| DSH 插件怎样声明零代码配置？ | `export function apply(ctx, config) {}` + 可选 `export const Config`（host-plugin.md「Host plugin export forms」）；「Put tunable values in the plugin's `Config` so users change them in `cordis.patch.yml`」（practices.md「Stability」）。 | `dsh-doc` skill 的 `host-plugin.md:64`、`practices.md:22` |
| DSH 设置表单能编辑什么？ | 只暴露**活跃、唯一寻址** profile entry 的 `.volatile()` 字段；全部写入经 profile 的 Cordis patch（或 home patch override）；普通字段改动会 **remount 插件**；`volatile` 改动经 `loader/volatile-update` 原地提交。插件要「自己的页面」需 `settings.configure({ auto: false }, ctx.fiber)`。 | `@deepseek-ai/dsh-settings/README.md`；`cordis-plugin-loader/README.md`「Volatile configuration」 |
| Config schema 能用普通对象/zod 吗？ | **不能指望 volatile**：loader 用 `schema?.["~standard"].vendor === "schemastery"` 判定（`cordis-plugin-loader/lib/index.js:617`）；非 schemastery 按 raw 比较，volatile 不生效。DSH 内置与第三方插件都 `import z from "@deepseek-ai/schemastery"`（如 `dsh-better-sidebar` 的 `lib/index.js:1`、`package.json` peerDependencies 声明 `>=3.20.0 <4`），并在 `lib/index.js` 注释里提醒「必须用 DSH 的 schemastery，public 包会静默丢 volatile 写」。 | `cordis-plugin-loader/lib/index.js:617`；`dsh-better-sidebar/lib/index.js:1,91-112,179-187`（只读） |
| linked 插件能否解析 `@deepseek-ai/schemastery`？ | **未验证**。DSH 的 profile resolver 对 linked importer 做 peer 拦截：当某祖先 `package.json` 的 `peerDependencies` 声明了该名字才拦截（`routeLinked` + `readPeerNames`）。`dsh-vidglean` 当前既无 `peerDependencies` 也无该依赖；我用裸 `createRequire` 从 linked 包路径直接解析是 `MODULE_NOT_FOUND`，但那只证明裸 Node 路径，**不代表 DSH loader 下的结果**，必须 spike。 | `dsh-app-boot/src/profile-resolution/resolver.ts:638-676, 244-256`；`dsh-vidglean/package.json` |
| 插件是否可把面板现有设置写进 Config？ | 可以但麻烦：要经 `ctx.get('configEditor').edit(ctx.fiber.entry, …)`（`configuration.md` 明文：禁止自己读写 profile 的 `cordis.patch.yml`），写的是 profile patch、不是 `settings.json`；普通字段会重挂插件（内存 jobs 会没）。 | `dsh-doc` `configuration.md:3-12` |


---

## 2. 设计详述

> 通用约定：新模块一律放 `lib/`、纯函数优先、ESM、零 npm 依赖；新测试一律 `node:test`、`mkdtemp(join(tmpdir(), …))` + `VIDGLEAN_HOME`（沿用 `test/knowledge.test.mjs:8-11` 的 hermetic 写法）；每次新增行为配一条「反例」断言（同 id 冲突、空查询、404、非法类型）。文件行号以 HEAD 为基线。

### 2.1 PlatformAdapter 注册表（插件内部抽象，非 DSH API）

**目标**：把「识别 → 解析 id → prepare」三件互相重复的事收进一个注册表；`opIngest` 不再把全套凭据无差别交给所有平台；新增平台 = 新增一个 adapter + 一行数组注册 + 一份合约测试。

**明确边界**
- 这是 `dsh-vidglean` 的内部模块约定，不是 `@deepseek-ai/*` 的扩展点；不注册进 `ctx`、不暴露给其它插件、不导出为公共 API（`package.json` `exports` 不变）。
- 要供测试/未来复用，只从 `lib/adapters/index.js` 导出工厂 `createSourceRegistry`；默认单例 `sources` 供 `pipeline` 兼容层使用。

**目录与文件**

| 文件 | 职责 |
|---|---|
| `lib/adapters/registry.js` | `createSourceRegistry(adapters)`；`detect(input)`、`prepare(input, env)`、`resolveId(input, env)`、`list()`、`get(id)` |
| `lib/adapters/bilibili.js` | 把现 `pipeline.prepareBili` + `ensureMedia`（132-305）平移；`match` = 旧判定；`accepts: ['bilibili']` |
| `lib/adapters/ytdlp.js` | `createYtdlpAdapter({ id, platform, match, identify, captionPrefs, accepts })` — 把现 `prepareYtdlp` + `ensureYouTubeMedia`（325-535）整体搬入；youtube 与 generic 只是两份配置 |
| `lib/adapters/youtube.js` | 只填 youtube 的差异：`match: yt.isYouTube`、`identify → {id:'yt-'+extractId, url:watchUrl}`、`accepts: ['youtubeCookies']` |
| `lib/adapters/generic.js` | `match: isHttpUrl`（**必须最后注册/最低优先**）、`identify → {id: extractUrlId(url), url}`、`accepts: []` |
| `lib/adapters/index.js` | `sources = createSourceRegistry([youtubeAdapter, bilibiliAdapter, genericAdapter])`；`platformOf` / `prepare` 兼容 wrapper |
| `lib/platforms.js` | 保持 `PLATFORM_LABELS` / `labelOf`；删掉注释里「加新平台要改 pipeline」那段，改为「加 adapter」 |

**接口（draft，JSDoc typedef，纯 ESM）**

```js
// lib/adapters/registry.js  —— 纯逻辑，不 import fs / child_process / network
/**
 * @typedef {object} Adapter
 * @property {string} id                      // 稳定键，写入 meta.platform；如 'bilibili' | 'youtube' | 'generic'
 * @property {number} priority                // 大者优先；generic 最低（catch-all）
 * @property {(input: string) => boolean} match              // 纯函数、不联网、不抛错；决定 detect()
 * @property {(input: string) => { id: string, url: string } | null} [identify]
 *         // 无需网络即可得到的本地 id 与规范 URL；没有就返回 null（B 站要网络解析）
 * @property {readonly string[]} accepts       // 该 adapter 需要的凭据种类：'bilibili' | 'youtubeCookies' | []
 * @property {(input: string, env: SourceEnv) => Promise<VideoMeta>} prepare
 * @property {(input: string, env: SourceEnv) => Promise<{ id: string }>} [resolveId]
 *         // 工具用 url 代 id 时用；缺省走 identify()，再缺省抛 BAD_INPUT
 */

/**
 * @typedef {object} SourceEnv  // 由 host 按 adapter.accepts 物化，只给该拿的
 * @property {object} settings               // 只读快照
 * @property {readonly string[]} credentials // 已按 accepts 过滤后的凭据种类
 * @property {(name: 'bilibili'|'youtubeCookies') => string} secret  // 未 accepts 的 key 调用抛错
 * @property {{ proxy: string, maxHeight: number }} net
 * @property {{ page?: number, force?: boolean, keepMedia?: boolean, asrModel?: string, lang?: string }} params
 * @property {(line: string) => void} log
 * @property {AbortSignal} [signal]
 */

export function createSourceRegistry(adapters) {
  // 1) 断言 id 唯一、priority 数值；按 priority 降序冻结（不改调用方数组）
  // 2) detect(input): 返回第一个 adapter.match(input) 为 true 的 adapter；否则 null
  // 3) prepare(input, env): const a = detect(input); if (!a) throw StudyError('BAD_INPUT', ...)
  //    验证 env.credentials ⊆ a.accepts；return a.prepare(input, env)
  // 4) resolveId(input, env): a.identify?.(input) ?? await a.resolveId?.(input, env) ?? throw BAD_INPUT
  // 5) list(): 冻结副本
  return { detect, prepare, resolveId, list, get };
}
```

**冲突与优先级**：`youtube`（host 锚定，`lib/youtube.js:16-42`）> `bilibili`（BV/av/b23/bili2233）> `generic`（`^https?://`）。`generic` 的 `match` 只匹配 http(s)，绝不会吞掉前两者；如果未来新增 Vimeo/TED 专用 adapter，它们 `priority` 高于 generic 即可覆盖。**不要用对象属性顺序/Map 插入顺序表达优先级**，用显式数字，方便测试。

**`SourceEnv` 与凭据隔离（关键）**
- 现在 `opIngest`（`lib/index.js:93-115`）同时把 `cookie`、`cookies`（YouTube 临时文件）、`proxy`、`maxHeight` 塞给 `prepare`；`withTempYoutubeCookies` 对 B 站也会建一个临时文件。改为：`apply` 侧只解析一次 `settings + readSecrets()`，构造 `SourceEnv` 时按 `adapter.accepts` 过滤；youtube 才写临时 cookies 文件（`withTempYoutubeCookies` 包裹在 youtube adapter 的 prepare 调用期间），B 站不带 `cookies`。
- **generic 不复用 YouTube cookies**（默认也不带临时 cookies 文件）；`proxy` 与 `maxHeight` 目前仍共用（`youtubeProxy` / `youtubeMaxHeight` 是 setting 级、与来源无关的网络设置，本版继续沿用，不新造键）。如需登录的第三方站点，0.3 用新凭据键 `dsh-vidglean/site-cookies/<adapterId>`（adapter `accepts` 新值、新 grant record），**绝不再借 YouTube 的 cookies**（隐私：YouTube 登录态不应对任意第三方站点可见）。
- `opIngest` 的错误文案仍由 `StudyError('BAD_INPUT', …)` 给出（`lib/pipeline.js:129`）。

**注册时机**
- 模块加载时静态构造（`lib/adapters/index.js` 顶层 `createSourceRegistry([...])`），无 I/O、无 `ctx`、无时序依赖。原因：adapter 是编译期已知的本地平台；不存在第三方运行时注册需求。
- `pipeline.platformOf` / `pipeline.prepare` 保留为薄 wrapper（直接调 `sources`），避免一次改动打断 44 个存量测试与 `index.js` 的 `resolveIdFromUrl` 直到同 PR 改完。完成后 `pipeline.platformOf` 可留作 re-export 或删（删要改 `test/platforms.test.mjs`）。

**`resolveIdFromUrl` 去重（`lib/index.js:619-635`）**
- 现在的分支（`youtube → 拼 id`、`generic → extractUrlId`、else → B 站 API）改成 `source.resolveId(input, env)`：youtube/generic 用 `identify()`（纯函数）；bilibili 用 adapter 的 `resolveId`（`bili.resolveInput → getView`）。
- `pipeline.platformOf` 保留返回字符串（测试兼容），内部 `sources.detect(input)?.id ?? null`。

**generic 的已知坑（本设计不藏起来）**
- id 哈希含 query（`lib/youtube.js:52` 的 `u.pathname + u.search`）→ `utm_*` 会生成新条目。0.2 只记录不修（改哈希会让已入库的 generic 条目失联）；0.3 若要修：新 id 方案 + 旧 id 别名表（`meta.aliases`）。
- generic 字幕只认 json3（`ARCHITECTURE.md:92`）——属于 ytdlp engine 的参数，不是 registry 的职责。

**测试（新增 `test/adapters.test.mjs`）**
1. 合约测试工具 `assertAdapterContract(adapter)`：`id` 非空唯一、`match` 对垃圾输入不抛、`accepts` ⊆ 已知集合、`priority` 数值、`identify` 返回的 `id` 满足 `safeId`。
2. 优先级回归表（沿用 `test/platforms.test.mjs:8-23,43-46` 的样例）：`youtube.com/watch?v=…` → youtube；`bilibili.com/…?v=…` → bilibili（不被 ?v= 偷）；`vimeo.com/…` → generic；`not a url` → null。
3. 分发：用 `createSourceRegistry` 注册 2 个 stub adapter（记录被调）；命中优先、miss 抛 `BAD_INPUT`、未知输入不调用任何 `prepare`。
4. 凭据隔离：`env.credentials` 只含 `adapter.accepts`；stub 断言 generic 的 env 没有 youtubeCookies（`secret('youtubeCookies')` throws）。
5. `resolveId`：youtube/generic 不出网（stub 一个会抛的 fetch），bilibili 路径用注入 stub。
6. 新增平台样例：测试里注册第三个 adapter（如 `example`）能 detect + prepare，不改 registry 代码——证明「新增平台 = 一个文件 + 一行注册 + 测试」。
7. 不对真实网络/真实下载做集成测试（保持既有 `test/` 全离线风格）。

**工作量**：约 0.5–1 天（含 3 个现有函数搬迁与测试），无数据迁移。风险：搬迁丢边界行为（如 `meta` 字段是旧 ingest 时保留 prior 状态的逻辑，`pipeline.js:161-175` 与 `401-416` 一样两边各有一份——搬进 adapter 时先抽 `buildMeta(prior, base)`，否则仍是两份）。

---

### 2.2 存储：分文件为真源 + 派生缓存；不做 knowledge.json

**结论（一句话）**：**保持 `library/<id>/*.json` 为唯一真源**，不引入 `knowledge.json`；用「store 唯一读写入口 + 派生缓存（可删可重建）+ schemaVersion/lazy migration」把一致性问题管起来。`knowledge.json` 唯一合理的用法是作为**导出物**（已有 knowledge-pack），不是真源。

**为什么不 knowledge.json**
1. 写放大：`transcript` 7–10 KB / 条（真实数据），长视频可达 100 KB+；每次改 tags 或写完 cards 都重写整份 = 每次 3 份大对象 + 事务边界消失，反而更容易丢部分成功（`opLearn` 的 `*Error` 语义，`lib/index.js:204-233`）。
2. 迁移风险：已有 2 条真实资料（15.7 MB / 32.7 MB，`~/.dsh/vidglean/library`），既有知识包 `@1` 与 `docs/ARCHITECTURE.md:127-141` 描述的文件布局；换成单文件 = 读旧写的所有路径都要改，收益只是「少几个 readFile」。
3. 真实缺口不是格式，是**所有权**：`quiz.json` / `chat.json` 绕过 `store`（`lib/index.js:160,180-183,192,197`）；`meta` 与产物双写（`index.js:124-125,137-138,149-150`）；`getVideo` 与 `loadVideo` 两份 shape（`store.js:94-103` vs `index.js:187-202`）；没有 schemaVersion。

**0.2.0 落地（最小）**

| 步骤 | 内容 | 兼容性 |
|---|---|---|
| S1 | `lib/store.js` 成为唯一读写入口：新增 `readVideo(id)` 返回完整 canonical shape `{meta, transcript, summary, notes, cards, quiz, chat}`（缺省 `[]`/`null`）；`quiz`/`chat` 新增 `saveQuiz(id, quiz)` / `readChat(id)` / `appendChat(id, entry)` / `saveChat`；`opQuiz`、`opAsk` 改走 store；删 `index.js:187-202` 的 `loadVideo` 或留一层转调 | 纯读改造；旧文件零改动 |
| S2 | `meta.summary` / `meta.notes` / `meta.cardCount` 保留（client 读 `hasSummary` 等：`knowledge.js:39-41`、`store.js:81-83`），但统一由 `store.writeMeta` 之后的同一函数维护；`opNotes` 等改完后统一 `touch(id)` 更新 `updatedAt`；`quiz` 不进 meta 也行 | 向后兼容 |
| S3 | 每次写 `meta.json` 时加 `"schema": 1`（读时缺省当 1）；artifact 顶层可选 `schema:1`。**不加全局 knowledge.json** | 读旧文件不受影响 |
| S4 | 缓存位于 `dataRoot/cache/`（**再生数据**）：搜索缓存（见下）、未来 chunks 缓存。`cache/` 可整目录删除而不丢知识；不进知识包；`/storage` 可单列 `cache` | 新增目录 |

**若未来真的要迁移（流程模板）**
- 触发条件：只有**形状改变**（比如 meta 字段拆分）才迁，不做「为了单文件」的迁移。
- 机制：`lib/migrate.js`：`CURRENT_DATA_VERSION = 2`；`dataRoot/.schema.json` 记 `{version, migratedAt}`；**lazy**：读时按文件实际形状归一（`normalizeVideo()`），写时写新形状；一次性 `migrateIfNeeded()` 只在「需要批量改写」时跑。
- 安全：迁移前把受影响的 `library/<id>/` `fs.cp(..., {recursive:true})` 到 `dataRoot/backups/pre-migrate-<stamp>/<id>/`（不删旧备份）；迁移写临时文件 + 原子 rename（`store.atomicWrite`，`store.js:37-42`）；失败**不**写 `.schema.json`，下次重试；幂等；日志列出每个 id 结果；`/status` 或 `/storage` 暴露 `dataVersion` 与 `backupDir`。
- 不做：不原地 rename/删文件式的迁移；不批量改真实数据（测试用副本夹具）。
- 回滚：保留备份目录 + 代码 `CURRENT_DATA_VERSION` 降级时旧读路径兼容一个版本（读 `schema 1` 与 `schema 2` 都能读）。

**全文索引 / 搜索缓存（0.2.0 推荐做法，先不上倒排）**

现状：`searchLibrary` 每次读 6N 个 JSON 并 `join` 大字符串（`knowledge.js:55-122`），还截断 summary 8000 / transcript 20000（95、103）。**先做缓存 + 修截断，不做持久索引**，依据：现在 2 条、transcript 7–10 KB；6 次 read + parse 实际可能只有个位数 ms。判断要不要索引必须**先量**（见 §3 验收）。

设计 `lib/search.js`（新，纯函数 + 缓存层分离）：

```js
// 纯函数：可单测，不碰 fs
buildDoc(meta, artifacts) -> {
  id, platform, title, author, tags, collections, desc,
  fields: [{ name: 'title'|'author'|'tags'|'summary'|'notes'|'cards'|'quiz'|'transcript', text: string, weight: number }]
}
// 缓存层（lib/search-cache.js 或 knowledge.js 内）
{ signature, docs, bytes, at }  // module-level，单例
```

- **失效签名**：`signature = sha1( sorted( for each dir: meta.json + 5 artifact files → mtimeMs:size ) )`；每次搜索只做 `readdir` + `stat`（不读内容、不 parse）。`mtimeMs + size` 同时变才判 staleness；Windows 文件系统 mtime 精度足够（同一秒内逐字节改且 size 不变才可能漏——`writeJson` 原子 rename）。**另加写穿失效**：`store` 每次成功写入调用 `invalidateSearchCache(id?)`（简单 `searchCache = null`），保证本进程内写入即时可见；stat 签名是外部编辑器修改的兜底。
- **TTL**：`TTL = 5_000 ms` 只用于 `stat` 节流（TTL 内直接复用，不 stat）；**不要**只靠 TTL（否则写后 5s 内搜不到）。`?fresh=1` 或 `POST` 后强制清。若不加 TTL，则每搜都 stat；2 条时无感；>100 条再加 TTL。
- **上限**：build 时总 chars 若 > `SEARCH_CACHE_MAX_CHARS = 8_000_000`（约 16 MB UTF-16）则不缓存、每次现算（或只缓存前 N 条），避免内存爆。单视频 transcript 不截断（修复 20k 截断），单条 doc 上限 `PER_VIDEO_MAX_CHARS = 2_000_000`。
- **并发**：缓存构建用 in-flight Promise 去重（两个并发搜索同时 build 只读一次）；cache 变量永远整体替换（不可变），不原地改。
- **搜索算法（0.2）**：保持「AND 词命中」语义（不破坏 `knowledge.test.mjs:106-114`）；但把 `textParts` 拼大串改为按 field 加权：`score = Σ weight(field) * hits`；返回 `{...metaKnowledge, snippet, score}`（新增 score 可选）。`summary` 不再 8000 截断、`transcript` 不再 20000 截断（限制改由 doc 上限兜底）。
- **停止词 / CJK**：与 §2.4 共用 tokenizer（`lib/text.js`）：CJK 连续段 → 全部 bigram；ASCII 词按 `\w{2,}` 小写。搜索的 AND 语义用 token 去重后的集合。

**什么时候才上持久倒排 / SQLite**
- 触发条件（任一）：`library` 视频 > 500；或 20 条并发搜索 p95 > 200 ms；或搜索总数据 > 8M chars。**先埋点再决定**。
- 存储仍不用 SQLite：Node 20.11 没有 `node:sqlite`（22.5+ 才实验性可用；`engines.node >=20.11`，`package.json:52-55`；CI Node 20/22/24 的 `.github/workflows/ci.yml`），改 engines 是 breaking。零依赖约束下 SQLite 只能自己编 native / 引 npm 依赖，两样都不做。
- 若触发：可选「JSON 倒排快照」`cache/inverted-index.json`：`{schema:1, builtAt, signature, docs:{id:{...}}, terms:{token:{docId:[field,tf]}}}`，按上面签名重建；仅**缓存**不是真源；损坏就删 `cache/` 重建。优先级低，0.3 条件项。

**测试**
- `test/search.test.mjs`：纯函数 `buildDoc/score` 的切词、命中、权重、`summary`/`transcript` 尾部（超过旧 8000/20000 阈值）能搜到；`empty query + tag` 仍能列（现行为 `knowledge.js:106`）。
- 缓存：第一次 `searchLibrary` 读文件计数（注入 fs 或 spy 不便——用行为断言）→ 改 `notes.json`（mtime/size 变）后立即命中新词 → 仅改 `meta.tags` 后旧词失效 → `saveNotes` 后不 stat 也命中（写穿）。
- 并发：`Promise.all([searchLibrary('a'), searchLibrary('b')])` 两次 build 只发生一次（可注入计数器）。
- 回归：`test/knowledge.test.mjs:106-114` 全绿；新增「旧 20k 截断」用例。
- `getVideo` canonical：`readVideo` 返回 7 个键、缺文件给默认值、老数据无 `schema` 可读。

---

### 2.3 jobs：内存 Map → 文件持久化（不续跑）

**先回答 DSH 复用**（证据见 §1.7）：**没有可复用的持久 job 服务**。`@deepseek-ai/dsh-jobs` 是 abstract contract，`dsh-jobs-local` 是 process-local 且按 agent session 归属、重启即失；面板触发的任务不是 agent session，套进去还要 controller 与 session owner，语义不合。`dsh-schedule` 是定时指令投递，不是 job 记录。→ **自建 `dataRoot/jobs/*.json`**，不注入 `ctx.jobs`。

**模块拆分（为可测）**：`lib/jobs.js` 导出 `createJobManager({ dir, now, maxSettled, maxRecordBytes, onSettle })`；`index.js` 只保留 HTTP 路由与 `startJob` 的薄调用。内存 `Map` 继续存在（热数据），磁盘是**镜像 + 历史**；`GET /job` 先查内存再查磁盘。

**磁盘布局与结构**

```text
~/.dsh/vidglean/jobs/
  job-20261220-231500-a1b2c3.json     # 一条任务一个文件；原子写
```

```json
{
  "schema": 1,
  "id": "job-20261220-231500-a1b2c3",
  "action": "learn",                  // ingest|summary|notes|cards|quiz|ask|learn|export|delete
  "params": { "url": "https://…", "page": 1 },   // 脱敏；不得含 cookie/secret；≤ 2 KB
  "status": "running",                // running | done | error | cancelled | interrupted
  "logs": ["[23:15:01] 获取视频信息…"],  // 环形，最多 200 行（现 index.js:62 的 200 上限沿用），总字符 ≤ 32 KB
  "result": null,                     // 小结果直接内联（JSON ≤ 64 KB，如 ask/export/delete）
  "resultRef": "exports/yt-….json",  // 或指向已写出的快照（相对 dataRoot；ingest/summary/notes/cards/quiz/learn 已有，index.js:1100-1105）
  "error": null,                      // { "message": "...", "code": "JOB_INTERRUPTED" }
  "targetId": null,                   // 解析出的视频 id（用于互斥与关联）
  "lockKey": "id:yt-…",               // 启动时用于互斥的 key
  "startedAt": "ISO", "updatedAt": "ISO", "finishedAt": null
}
```

- **id**：不用 `jobSeq`（重启归零 + `Date.now().toString(36)` 可撞）；改 `job-<yyyyMMddHHmmss>-<randomBytes(3).hex>`，全局唯一且可按 `startedAt` 排序。`jobSeq` 可删。
- **大小上限**：单条记录序列化 ≤ 256 KB；`params` ≤ 2 KB（`POST /jobs` 本就受 `readBody` 16 KB 上限约束）；`logs` 环形 200 行/32 KB；`result` 内联 ≤ 64 KB，超则只写 `resultRef`（快照文件）。
- **`GET /job` 结果还原**：内存 job 有 `result` 就原样返回（兼容 client `client.js:516-527, 578`）；重启后磁盘记录 `result` 为 null 且 `resultRef` 存在 → 按需读该文件返回（找不到就返回 `result:null, resultRef`）；`resultRef` 用 `path.resolve` 校验必须在 `dataRoot/exports/` 内，防穿越。让 `exports/` 快照成为 restart 后可查结果的唯一来源；`ask` 结果小直接内联（现在没有 ask 快照），`export`/`delete` 小直接内联。
- **落盘时机**：状态迁移（创建 → done/error/cancelled/interrupted）**立即**原子写（`store.atomicWrite`）；`log` 追加只改内存 + 标 dirty，每 500 ms 或状态迁移时 flush 一次（避免每条日志一次 write）；`finishedAt` 与终态同一次写（现在 `finally` 才写、与状态不同步：`index.js:64-76`）。写盘失败只记日志、不影响任务（尽力而为）。
- **进程内并发写**：每 job 一个内存对象 + 一个待写 Promise 链（串行化）；`JobManager` 的 `save(job)` 只由 manager 调，避免 HTTP 路由各处改 map。`jobs` Map 从 `index.js` 移入 JobManager 私有。

**重启恢复（不续跑）**
- `apply` 的 `ctx.effect` 启动时（`index.js:1186-1193` 的 init 块）调 `jobManager.recover()`：`readdir(jobs/)` → 解析每个 json（坏文件跳过并记日志，不抛）→ 若 `status === 'running'` → 改 `status='interrupted'`、`error={code:'JOB_INTERRUPTED', message:'插件进程重启，任务中断；可重新提交'}`、`finishedAt=now`、写回；**不启动任何工作、不恢复下载**（下载/ASR/LLM 都不可幂等续跑，硬恢复会写坏半成品）。
- 残留临时文件：现有 `cleanupStaleTempCookies`（`settings.js:341-362`）只清 `.yt-cookies-*`；补一份「超过 24h 的 `.yt-tmp-*` / `*.wav` / `.asr.json`」的启动清理（与 `/storage/clean` 的名单 `index.js:893` 对齐），**不**在恢复里立刻删（可能用户还想要）。
- 恢复后列表：`GET /jobs` = 内存中（running/done…）+ 磁盘中非内存 id（interrupted 历史）合并，按 `startedAt` 倒序，`slice(0, 30)`（与 `index.js:1113` 一致；30 是显示上限，不是保留上限）。
- 崩溃窗口：状态改完还没落盘 → 重启仍是旧状态（如 running → 变 interrupted）；可接受。若 `done` 落盘但 `exports` 缺失 → `resultRef` 读不到 → 客户端看到「已完成但无结果」；接受，或终态落盘前先写 result 快照（当前顺序已是先 `fn` 结果再写 exports 再 `finally`，重排让快照先于 done 落盘）。

**容量上限 / 清理（LRU 语义：按终态时间淘汰）**
- `MAX_SETTLED = 50`（可调）；`MAX_RECORD_AGE_DAYS = 30`。**绝不删 running**。
- `prune()`：在 `startJob` 前、每次 `done` 后调用：取所有终态按 `finishedAt ?? startedAt` 升序，保留最新 50（同时删内存 map 与磁盘文件）；或 `finishedAt < now - 30d` 的也删；`running` 不参与。
- 在途 lead 的 `MAX_JOBS=100`（`pruneJobs`）与此冲突：合并成一个实现（**建议只保留 `MAX_SETTLED=50` + 30 天**，或 `MAX_JOBS=100` 作为含 running 的硬顶）。二者只留一处，不要两份数字。
- `/jobs/clear`：删所有非 running 的（内存 + 磁盘文件），返回 `{removed}`；`/storage/clean` 维持「有 running 就拒绝」并可按同样条件顺带清 expired 终态（可选）。
- 启动时若 `jobs/` 文件数异常（> 500），按同规则紧急 prune 并记日志。
- 单条损坏：`JSON.parse` 失败 → 跳过该文件（记 warn），不阻断 recovery；不自动删（留给用户/后续版本）。

**同 id 互斥锁**
- 目的：避免同一视频同时跑两份 `learn`/`summary`（LLM 双花、meta 互相覆盖）、`delete` 与生成并发。
- 键：`lockKey` = `id:<params.id>`（有 id 时）；否则 `url:<归一化 input>`（去首尾空格，`youtube.com/watch?v=X` 与 `youtu.be/X` 归一：先 `adapter.identify` 能出 id 就用 `id:yt-X`，B 站短链解析后才能知道 → 解析前先占 `url:` 键，解析出 `targetId` 后升级检查 `id:` 是否已被占，被占则释放并抛 `JOB_BUSY`）。
- 行为：`POST /jobs` 在启动前查「活动锁」（running 的 `lockKey` 或 `targetId`）→ 冲突返回 **409 `{ok:false, code:'JOB_BUSY', error:'…', busyJobId}`**；`job` 记录加 `targetId` 后写入。
- 进程级：`lockKey` 由内存 Map 推导（不用额外锁文件）；重启后 running 都变 interrupted → 锁自然释放。
- **不**对只读（`list/show/search/pack`）加锁；`/video-tags` 这类 meta 写与 job 的竞态：0.2 记 known issue（可用 mtime CAS 或按 id 锁，放 0.3）。
- 不做队列/排队：冲突即 409，由调用方决定等待或换目标（`dsh-jobs-local` 也是拒绝而非排队，见其 README「neither queues nor preempts」）。

**取消**
- 每个 running job 在 manager 里配一个 `AbortController`（**仅内存**，不序列化）；`JobManager` 的 `start(action, params, run)` 把 `signal` 传给 `run(log, signal)`。
- 新路由 `POST /jobs/cancel {id}`：找不到 → 404；已终态 → 200 幂等返回当前状态（`{ok:true, value:{id,status}}`）；running → `controller.abort()`，状态先标 `stopping`? 简化：直接等 `run` 以 `AbortError` 结束时由 catch 设 `cancelled`；若 1.5s 未结束仍标 `cancelled` 并让 `run` 的 finally 只补 finishedAt（避免卡死）；如 DSH 的 `killing` 一样可以加 `stopping` 过渡态，但 client 需认识 —— **0.2 最小：cancelled + 终态幂等**。设置 `error = {code:'ABORTED', message:'已取消'}` 或 null + status cancelled；`finishedAt` 写。内存 controller 在 settle 时 delete。
- 各层必须真的响应：`analyze.streamCompletion`（已有 `signal`，`analyze.js:28`）、`fetch`（`bili.api` / `downloadTo`）、子进程（`pipeline.run`、`youtube.runHelper`/`runPython`）。详见 §2.6。
- 客户端：`pollJob`（`client.js:454-488`）现只认 `done`/`error`；加 `cancelled`/`interrupted` 为终态（显示原因、停止轮询、`setBusy('')`）；进度页加「取消任务」按钮 → `POST /jobs/cancel`。`/jobs` 列表的 `compactJob` 也应含 `status`。
- `delete` 取消：删目录是不可中断的一步，若已开始则照常完成（取消只是 best-effort）；文档写明。
- 测试 `test/jobs.test.mjs`（纯 manager，无 HTTP）：start → 模拟 running 落盘 → 用新的 manager 对同一 dir `recover()` → 断言 `interrupted` 且无运行中；`MAX_SETTLED` 淘汰最旧终态且不淘汰 running；`/jobs/clear` 只删终态；同 key 第二次 start 抛 `JOB_BUSY`；`cancel()` 使 fake 长任务收到 `signal.aborted` 并落 `cancelled`；`logs` 超 200 截断；原子写后重读一致。`test/api.test.mjs` 加 `/jobs/cancel` 404/200、409 `JOB_BUSY`、重启后 `GET /job` 返回 interrupted（用新 manager 实例模拟）。
- **DSH 进程退出时**：`ctx.effect` 的 disposer 可对 running 全部 `abort()` 并 `await` 短暂时间（避免把未完成的写一半留在磁盘）；不能在 `beforeExit` 做重活。可实现「disposer 里遍历 cancel + 全部 settle 后返回」；若超时（如 3s）强制返回。


---

### 2.4 RAG：从「关键词打分」到可测的最小改进

**现状证据**（§1.4）：tokenizer 把中文切成不重叠的 1–2 字块（`analyze.js:304-309`）；纯 `includes` 打分，无 IDF / 停用词 / 长度归一 / 时间邻近（311-329）；零命中退回最早 `limit` 段（326）；`citations` = 检索 top 10，不是答案真正引用的（340）；`ASK_SYSTEM` 只要求模型标 `[mm:ss]`（332），没有核对；无任何测试。

**本机实测（只读，HEAD 的 analyze.js：当前 2 条真实视频、61 段转写）**：
- `rankSegments(segs, 'quantum entanglement', 2)` → 返回 `score: 0, 0`，`starts: 0, 5`（零命中退最早，证实）。
- `rankSegments(segs, '这个视频讲了什么', 3)` → `0:4, 5:4`（「这个」「视频」等停用词主导分数，命中「讲了什么」的段落排不到前面）。
- `searchLibrary('视频学习')` → 0 命中；`searchLibrary('视频 学习')` → 1 命中（无空格中文整串被当单一 term）。
- `searchLibrary` 实测 1–5 ms / 20 条（2 条视频）。

**0.2.0 最小可行改动（按顺序，前 3 项不改 LLM、纯确定性可测）**

1. **共享 tokenizer + 停用词（新 `lib/text.js`，供 `rankSegments` 与搜索共用）**
   - CJK 连续段 → **滑动窗口 bigram**（与现状不重叠不同）+ 单字 CJK 保留；ASCII → `/[a-z0-9_]{2,}/g` 小写；去掉中英停用词表（`这个/那个/什么/怎么/如何/为什么/可以/我们/你们/他们/就是/然后/但是/因为/所以/其实/一下/一个/一种` + `the/a/an/is/are/was/were/of/to/in/on/for/and/or/it/this/that/what/how/why/do/does/can`，常量数组约 60–100 词）。
   - 查询侧：token 去重；全部是停用词 → `ranked = []`（不要退最早）。文档侧：停用词不索引、不参与命中。
   - 检索侧（`searchLibrary`）沿用 AND 语义，但 `terms` 先 tokenize：`'视频学习'` → `['视频','频学','学习']` 全部命中 → 能搜到（解决上面 0 命中）；这是行为变化，需要更新 `knowledge.test.mjs` 并加「无空格中文」用例。
2. **BM25-lite（在单条视频的 segment 集上算）；不需要全库统计**
   - 对 transcript `segments`：`N = segments.length`，`df(t)` = 含 token t 的段数（含 CJK bigram），`tf` 归一，`idf(t) = ln((N − df + 0.5)/(df + 0.5) + 1)`，`score = Σ idf(t)·(tf·(k1+1))/(tf + k1·(1−b+b·len/avgLen))`，`k1=1.2, b=0.75`（经典取值）；同分按时间早；数字查询命中加成保留。
   - **时间邻近**：把命中的相邻段（i−1, i+1）以 0.3× 分数补进候选；若问题含「开头/结尾/最后/前面/结尾」或时间（`mm:ss` / `第N分钟`），给该时间窗口 ±30s 的段 + 小权重（0.15）。**不做**跨视频检索、不做 embedding。
3. **零命中不再编造依据**
   - `rankSegments` 只返回 `score > 0` 的段（空数组）；`answerQuestion` 在 context 为空时走专门分支：不调用/调用也可以，但 prompt 明确「转写稿没有检索到相关片段，请直接回答『视频里没有明显提到』，不要不存在的 [mm:ss]」；返回值 `citations: []`, `retrieved: []`。可选：把 `notes.overview` 给出但明确标注不是引用。
4. **分块（chunk）用于长转写检索**（不改 summary/notes）
   - 新 `lib/rag.js`：`chunkSegments(segments, { targetChars=900, overlapSegments=1 })` → `[{id, start, end, text, segIndexes:[…]}]`；短转写（≤ targetChars）chunk 就是整段，自然退化为现状。
   - `rankSegments` 改为 `rankChunks(chunks, question, limit)`：排序 chunk（BM25）→ 展开为 segments；返回保留 `chunkId` 与 `score`，供 citations 用。chunk 存入 `dataRoot/cache/<id>/chunks.json`（派生缓存，带 transcript `mtime+size` 签名，不写回真源；可随时删）。
5. **citations：从「检索片段」到「答案里真实出现的引用」**
   - `ASK_SYSTEM` 改为编号引用契约：上下文每行 `[1] [mm:ss] text`，要求模型句末写 `[mm:ss]`（保留现风格），或更严格 `[^n]` 对应编号。推荐**保留 `[mm:ss]`**（UI 已能解析时间戳），只做**事后提取**。
   - `extractCitations(answerText, segments)`：正则 `/\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g` → 秒 → 落到「覆盖该秒的 segment」（找不到 ±2s 内最近段 → 仍找不到则标 `unmatched`）；去重后返回 `[{t, end, text(该段原文 ≤ 120), segIndex}]`；**不再返回未被引用的检索片段**。
   - 返回体同时给 `retrieved`（原 `ranked` 列表，debug/UI「参考片段」折叠可选）与 `citationsVersion: 2`；写入 `chat.json` 的 entry 记 `citationsVersion:2`。旧 chat 无此字段 → UI 仍按「依据片段」显示（兼容 `client.js:1186-1195`），新记录按「引用（N）」。
   - 诚实标注：答案若没写任何 `[mm:ss]` → `citations: []` + `citationsNote:'答案未标注时间戳'`；时间戳指向不存在的段 → 该条放 `unmatched` 并 UI 标「未在转写稿核对到」；**不能声称是模型思维里的引用**，只能叫「答案中标注且已在转写稿核对的引用」。
   - 可选（0.3）：要求模型对每个 citation 附带短引文；服务端对引文做模糊包含校验（bigram 相似度 ≥ 0.6）→ 更可信；未达阈值降级 `verified:false`。
6. **长视频分块摘要（0.3，不在 0.2 承诺）**
   - `summarize` / `buildNotes` 的 `transcriptForPrompt`（`analyze.js:58-81`）头 88% + 尾 12% 丢中段。0.3：`chunkSummaries(transcript)` → 每 ~8–12k chars chunk 一次 `ctx.llm.stream`（并发 2）→ `cache/<id>/chunk-summaries.json`（带签名 + prompt 版本号）；最终 `summarize` 用 chunk summaries + 头尾；`notes` 仍可用全长或 chunk summaries。**要单独评测**（摘要把中段信息补回来 vs 多花 token/延迟）。

**验收基线（没有金标准数据——诚实声明）**
- 现阶段**没有**人工标注的问答金标集，也没有 RAG 指标。不能声称「RAG 质量提升 X%」。以下都是可自动断言的**机械正确性** + 一个小型人工冒烟集，结果如实记为「小样本、非统计显著」：
  1. **零命中**：构造无关键词问题（如 `'quantum entanglement'` 对中文段）→ `rankSegments` 返回 `[]`（现为最早 2 段）；`answerQuestion` stub LLM 断言 prompt 含「没有检索到」且 `citations.length === 0`。
  2. **停用词**：`'这个视频讲了什么'` 对含该词与不含该词的段，断言包含「讲了什么」的段得分 > 纯停用词段（现为 4:4 并列）。
  3. **BM25 有区分度**：构造 N=20 段，某 token 只出现在 1 段 → 该段排第 1；出现在 19 段 → 不因 `includes` 而全员同分（比较 `score` 唯一性/排序）；空查询 → 不 crash，返回 `[]` 或约定值。
  4. **CJK 无空格查询**：`'视频学习'` 能命中 `'…视频学习…'`（现 0 命中）。
  5. **chunk**：100 段合成转写 → chunk 覆盖全部 segment（`union(segIndexes) === 0…N-1`），无越界/重不漏；`rankChunks` top-1 落在含答案的 chunk。
  6. **citations**：stub 答案 `'… [01:05] … [00:10]'` → `citations.length===2`，`t` 为 65/10，`text` 等于对应段原文（≤120）；答案无时间戳 → `[]`；`[99:99]` → `unmatched`；重复 `[00:10]` 出现两次 → 去重 1 条。
  7. **小型人工冒烟集（可选，10–20 条）**：从真实视频里手选 10 个问题 + 期望「出现在哪个段」；记录改动前 recall@3 与改动后 recall@3 **一起写进 CHANGELOG/评测脚本**，小样本只作回归护栏，不外推。脚本 `scripts/eval-rag.mjs`（dev-only，不进 tarball）。
  8. **延迟**：`rankSegments` 1000 段一次实测 1 ms（本机），改动后应仍 ≤ 10 ms；`searchLibrary` 20 条 ≤ 10 ms 冷、≤ 2 ms 热（缓存命中）；不达标回退。
- **先记录基线再改代码**：把上述 probe 固化为 `test/rag.test.mjs` 的「当前行为」快照（零命中 → 2 条 score 0），改完让新断言替掉它。

**不做**：向量 embedding / 外部 rerank 服务（引入网络 + 隐私 + 依赖）；跨视频问答；把 LLM 的「依据」当事实；全量对话记忆。

---

### 2.5 配置：DSH Config 与 settings.json + 面板如何共存

**矛盾**：DSH 规范说「tunable values 放 plugin 的 `Config`，用户在 `cordis.patch.yml` 改」（practices.md「Stability」）；本插件 7 个用户偏好早已在 `settings.json` schema 3 + 自建 4-tab 面板里动态读写。**两套都能「改配置」，但语义、持久化位置、生效方式完全不同**：

| 维度 | `settings.json` + 面板（现状） | DSH `Config`（规范路线） |
|---|---|---|
| 写入口 | `POST /settings` → `saveSettings`（`index.js:1053-1077`；`lib/settings.js:215-229`） | `cordis.patch.yml` / Settings 表单（`dsh-settings`）/ `configEditor.edit(ctx.fiber.entry, …)` |
| 持久化 | `~/.dsh/vidglean/settings.json`（dataRoot，可随数据搬） | profile 的 Cordis patch（用户配置，跨升级保留） |
| 生效 | 下次读 `loadSettings()` 即生效（每 op/每次 HTTP 都读）；**不重启插件** | 普通字段 = **remount 插件**（内存 jobs 丢）；`.volatile()` = 原地更新、用 `config.field.get()` 读 |
| 可读 | 运行期任意改 | 只有 `volatile` 进 DSH Settings 表单；普通字段在 yml 里改 |
| Schema | 手写 `normalizeSettings`（宽松；**无枚举/类型校验**，`settings.js:58-87`） | Schemastery `Config`；loader 校验；需 `@deepseek-ai/schemastery` + 正确 `peerDependencies`（见 §1.7） |
| 影响面 | 面板 8 处枚举按钮 / 4 tab（`client.js:1478-1577`）、`/status`、`doctor` | `apply(ctx, config)` 签名 + 打包清单 + 测试 |

**建议（分两步，避免双写）**

**A. 0.2.0：维持 `settings.json` + 面板为「用户偏好」的唯一来源；只把「部署/开发者级调优项」放进 `Config`，且两套 key 集合不相交。**

- **用户偏好（留在 settings.json，不迁移）**：`asrModel, language, keepMedia, provider, model, youtubeProxy, youtubeMaxHeight`（+ `biliUid/biliUname` 是缓存派生、不是配置）。理由：面板是产品的核心 UX（不要求用户编辑 YAML），且用户切模型/代理需要即时生效，不能触发 remount 丢正在跑的任务。这是**有意偏离** DSH 规范，写进 `docs/ARCHITECTURE.md` 的「与 DSH 规范的已知偏差」并给出原因；也可向上游提「动态 settings」需求。
- **新增部署级 tunable 才进 `Config`**（0.2 候选，按需）：
  - `jobs.maxSettled`（默认 50）、`jobs.maxAgeDays`（30）
  - `search.cacheMaxChars`（8_000_000）、`search.ttlMs`（5_000）
  - `rag.chunkChars`（900）、`rag.topK`（10）、`rag.enableChunking`（true）
  - `env.cacheTtlMs`（30_000）
  - 这些都是**普通字段**（不 `.volatile()`）：改了要 remount，但用户不需要在面板改；在 `cordis.patch.yml` 的 `dsh-vidglean` 行下加 `config:`；注意当前 `cordis.patch.yml` 只有 `insert id/name`（无 config）——升级时要**带默认值**，缺省全部走 `DEFAULT_CONFIG`（无 Config 时 `apply(ctx)` 的 `config` 可能是 `undefined`，要 `?? {}` 兜底）。
- **不把 `provider/model` 迁进 Config**：它们是每会话可变、与宿主 `agentDefaultModel` 二选一（`analyze.js:7-16`）且面板要改；放 Config 反而让「跟随 DSH 默认模型」的语义变复杂。
- **不把 `youtubeProxy` 迁进 Config**：它含用户本机网络细节，而且 `/yt-test` 会临时用 `body.proxy` 覆盖（`index.js:1031`）——典型运行期偏好。
- **实现前必须做的 spike（0.2 第 1 周，时间盒 0.5 天）**：
  1. 在 `package.json` 加 `peerDependencies: { "@deepseek-ai/schemastery": ">=3.20.0 <4" }`；`import Schema from '@deepseek-ai/schemastery'`；`export const Config = Schema.object({ … })`。
  2. 用 **linked 安装**（本机 `link:D:/Projects/dsh-plugins/dsh-vidglean`）验证：`apply(ctx, config)` 能拿到配置默认值；`cordis.patch.yml` 加 `config: { rag: { topK: 8 } }` 被校验；**缺 key 时默认值生效**；非法值（`topK: "x"`）启动报错/被拒。
  3. 重点验证 `@deepseek-ai/schemastery` 在 linked 安装下能否被 resolver 按 peer 拦截解析（§1.7：未验证；裸 `createRequire` 是 `MODULE_NOT_FOUND`，不代表 loader）。**若验证失败**：不要在仓库里加一个装不上的 import；先在 `docs/ARCHITECTURE.md` 记「pending」，0.2 不上 Config，只把 `lib/config.js` 的默认值对象留作占位（`apply(ctx, config = {})` 可读但无 DSH schema）；0.3 前再解决（可能要走 bundle 安装而非 linked，或升级 DSH 后其暴露 schema 依赖）。
- **绝不双写同一个 key**：如果哪天把 `asrModel` 等迁进 Config，则 `POST /settings` 必须改为经 `ctx.get('configEditor').edit(ctx.fiber.entry, …)` 写 profile patch，而**不是**继续写 `settings.json`；且要 `.volatile()` + `config.field.get()` 才不 remount（否则每个保存都重启插件）。在迁移完成前，`settings.json` 是唯一真源；Config 中不出现同名 key。
- **面板与 DSH Settings 表单的关系**：插件自己的 UI 继续用 `sidebar.panellist` + `main` 的 `StudyApp`（`client.js`），不改为 `ctx.slots` 的 host settings 表单。若未来 Config 有 volatile 字段，DSH 的 Settings 会再显示一份表单（`dsh-settings` 的 `auto:true` 对**所有** volatile 字段自动生成）→ 防止「两个地方改同一字段」：对自有页面调 `ctx.get('settings').configure({ auto: false }, ctx.fiber)`（参考 `dsh-better-sidebar/lib/index.js:8521` 的用法；此 API 为可选 `ctx.inject(['settings'])`，不存在则跳过）。**0.2 的 Config 字段全部非 volatile，不触发自动表单**，这条留给 0.3。
- **文档**：`README` 加一节「配置在哪改」：用户偏好 → 面板（`settings.json`）；部署调优 → `cordis.patch.yml` `config`。

**替代方案（被否）**
- 把 7 个键全部塞进 Config 并让面板成为 Config 的编辑器：工作量大（重写 `/settings` 与 4 tab 的保存路径），改为 remount 会打断任务，且链路 `configEditor` 需要 profile entry（测试环境里是临时 `ctx` 没有 entry → 单测会挂）；收益仅「符合规范」。不做。
- 保留 settings.json 但同时暴露同名 Config 并由 Config 覆盖：**双真源**，用户面板改了看不到效果（或反之），绝对不做。
- 用 DSH `ctx.settings` / `dsh-storage` 服务取代 `settings.json`：`dsh-settings` 是**插件 Config 表单**，不是业务状态存储；`dsh-storage-json` 是通用域后端，接进来要匹配其 domain 模型与安装依赖，收益低。不做。

---

### 2.6 取消 / 超时 / 安全：实现要点（给当轮修复的清单）

> 这是**当轮**就要在 `lib/index.js` 等做的加固；这里只列要点/验收，不复述已写的代码。**在途 diff 已看到** `lib/abort.js`、`signal` 透传、`MAX_JOBS`、`MAX_BODY_BYTES = 2 MiB`、`envCache`/`biliLoginCache` + `?fresh=1`。以下按「该确认是否完整」写。

**A. `exec.signal` 全链路（tool 入口 → 子进程/网络）**
1. tool `execute(args, exec)` 取 `const signal = exec?.signal`（在途已有），传入每个 `op*` 的 context（`opIngest/summary/notes/cards/quiz/ask/learn/export`；`delete` 不可中断，可忽略）；`opLearn` 每步前 `throwIfAborted(signal)`。
2. 各层「不吞 abort」：`analyze.streamCompletion` 的 `catch` 把 AbortError 包成 `StudyError('LLM_FAILED')`（`analyze.js:37-39`）→ 先判 `e?.name === 'AbortError' || signal?.aborted` 就原样 throw；`answerQuestion` 同。`opLearn` 的逐步 `try/catch` 里若 `signal.aborted` 或 `e.name==='AbortError'` → 直接 rethrow，不要记 `*Error` 继续跑后续步骤（现在会）。
3. tool 的 `catch` 若 `signal?.aborted` → 原样抛 `AbortError`（在途已有）；DSH 据此归类 `ABORTED`（dsh-tools README「Execution and cancellation」）。注意：DSH 只对 `Error.name === 'AbortError'`（无 HarnessError 身份时）或 throw 的 reason 有 `message` 做保留——沿用 `abort.js` 的 `abortError()` 即可。
4. 网络层：`bili.api` 的 `fetch` 目前只挂自己的 `ac.signal`（`bili.js:25-47`）→ 监听外部 `signal`：`signal.addEventListener('abort', () => ac.abort(), {once:true})`，并在 catch 里若外部 `signal.aborted` 抛 `abortError()`（不能报 `NETWORK`）；`bili.downloadTo` 已收 `signal`（283-290），把 signal 从 `ensureMedia`/`ensureYouTubeMedia` 传下去；`youtube` 的 `runPython`/`runHelper`（99-165）与 `pipeline.run` 要接 `signal`。
5. 子进程：`pipeline.run(cmd,args,{onLine,timeoutMs,cwd,signal})`（`40-76`）——`signal.addEventListener('abort', kill)`；超时也 `kill`；统一 `{code, stdout, stderr, timedOut, aborted}`；`child.kill()` 之后应等 close（现在 close 才 resolve，OK），但若进程不退出永不 resolve → 超时再 `SIGKILL / taskkill` 兜底并 resolve；`asrTranscribe/muxAudioVideo/extractAudioWav`（78-103）透传 `signal`；`yt.runPython`/`runHelper` 同理。**监听器记得 removeEventListener**（避免 1h 内泄漏）。
6. 超时口径统一：tool `timeoutMs: 3600000`（`index.js:478`）是 DSH 的上限（`TOOL_TIMEOUT`）；`pipeline.run` 默认 30m（40），ASR 60m（83），yt download 20m（228）。建议：tool 保持 1h；**jobs 用同一个总超时**（JobManager 里 `setTimeout(abort, 3600000)` 或沿用 tool 不做 job 级）；client `pollJob` 2h（`client.js:477`）应 ≤ 服务端上限，建议改 65 分钟并提示。验收：fake 长任务 + `AbortController` → `signal.aborted === true`、close 事件到达、无 timer 泄漏（用 `node --test` 断言 `activeHandles` 或至少不挂起）。

**B. Job 取消**
- 端点 `POST /jobs/cancel {id}`（见 §2.3）；`AbortController` 存内存；id 只认已存在（404）。
- client：进度页显示「取消任务」按钮；`pollJob` 认识 `cancelled`/`interrupted` 终态（`client.js:469-476` 目前只认 done/error；其它状态会一直轮询到 2h）。`runJob` 失败路径 `setBusy('')` + 错误提示；取消后不要弹「任务失败」红条，改提示「已取消」。`/jobs` 列表 `compactJob` 也要带 `status`。
- 已知边界：`delete`、`/open-folder`、`/storage/clean` 不可中断。

**C. `/status` / `/account` 缓存（在途已有 envCache/biliLoginCache/`fresh=1`；确认点）**
- 现状 `/status` 每次 5 个子进程 + B 站 nav（`index.js:728-776`，`370-427`，`343-368`）。在途 `ENV_TTL_MS` 缓存 + in-flight 去重 + `?fresh=1` 方向正确。要确认：
  - TTL 合理（30–60s）；`fresh=1` 时强制重测；**写凭据/登出/保存 settings 后失效**（`bili-sessdata`、`bili-logout`、`bili-qr-poll`、`/youtube-cookies`、`/settings` 成功后 `invalidateBiliLoginCache()/invalidateEnvironmentCache()`；在途有函数，确认挂点）。
  - `?fresh=1` 不能绕过鉴权（同源本来就无鉴权；但别让它变成任意外部请求的放大器——它只重跑本机探测）。
  - 并发 `Promise.all` 同刻到 5 个 `/status` 只跑一次探测（in-flight Promise）。
  - 返回给 client 的 `/status` 现在有 `envNow`（`environment` 全量，含 path）——本来就有，非新增泄漏。
  - 面板打开设置页、轮询时也别高频调用：`loadStatus` 在 `openSettings` 和 job 完成/保存后调用（`client.js:359, 427, 499` 后等）；已有缓存就够。
- 验收：两次连续 `GET /status` 第二次耗时 ≈ 个位数 ms 且不打子进程（可加临时计数）；`?fresh=1` 重新探测；改 cookie 后 `/account` 显示新用户。

**D. `readBody` 上限（在途已有 `MAX_BODY_BYTES = 2 MiB`；确认点）**
- 早期检查 `content-length > max` → 直接 413 并 `req.resume()` 排空/`destroy()`；流式累计 `bytes += chunk.length > max` → 立即停止累积、返回 **413 `{ok:false, code:'BODY_TOO_LARGE'}`**（不要只抛到外层 500）；错误分类：JSON 解析失败/非对象 → **400 `{code:'BAD_JSON'}`**，不要 `catch{ return {} }`（`index.js:716-718` 的静默 `{}` 会让 `/video-tags` 以为没有字段而成功）；数组要拒（`Array.isArray` → 400）；`content-type` 非 JSON 可宽松。
- 上限值：2 MiB 合理（最大 body 是 youtube cookies 文本，几十 KB）；但 `/youtube-cookies` 的 `content` 建议单独设 ≥ 2 MiB 够用。`/settings`、`/jobs`、`/video-tags` 远小于此。
- 注意：返回 413 后不要继续读一个未消费的 socket 造成 keep-alive 污染——`res.end` 后若未读完，Node 会自己关连接（或 `req.destroy()`）。

**E. `/settings` 类型校验（当前完全缺失，`index.js:1053-1077`）**
- 改为逐 key 校验（可放 `lib/settings.js` 的 `validateSettingsPatch()`，返回 `{ok, errors}`）：
  - `asrModel` ∈ {`base`, `small`, `medium`}（与面板 `client.js:1522` 对齐；若想支持 `tiny` 先加枚举再放）。
  - `language` ∈ {`zh`, `en`, `auto`}（`client.js:1539-1543`）。
  - `keepMedia` 必须 **boolean**（现在字符串 `"false"` 会被 `!== false` 变成 true——修 `normalizeSettings` 用 `typeof === 'boolean'`）。
  - `youtubeMaxHeight` ∈ {360,480,720,1080} 或整数 `144–4320`；面板只有 4 档 → 用枚举 4 档，API 传别的给 400（或 clamp + 记录？建议严格 400）。
  - `youtubeProxy`：空串 或 `http(s)://` URL（`new URL` 校验；拒绝 `file:`/`javascript:`/带换行）；长度 ≤ 500。
  - `provider` / `model`：非空 string ≤ 128/256（或空）；不做存在性校验（宿主模型列表会变）。
  - 未知 key 仍 `400 BAD_SETTING`（现有 `HTTP_WRITABLE_SETTINGS` 白名单保留）；`biliUid/biliUname` 仍不可写（由 B 站流程写）。
  - 校验失败：`400 {ok:false, code:'BAD_SETTING', errors:[{key, message}]}`，**不**写入任何字段（全有或全无）。
  - `normalizeSettings` 读路径同样类型守卫（手改 settings.json 的坏值 → fallback default）；写路径校验后不依赖 normalize 的宽松强转。
  - 影响测试：`api.test.mjs` 的合法 payload（`language:'en', asrModel:'base', youtubeProxy:'http://127.0.0.1:7890'`）仍须通过；新增 8–10 条非法类型/枚举用例。
- 另：`opDelete` 的 POSIX bug（`index.js:248-250`）：把 `LIB_DIR + '\\'` 改 `path.relative(LIB_DIR, dir)`：`rel && !rel.startsWith('..') && !path.isAbsolute(rel)` 才允许；或 `path.dirname(dir) === LIB_DIR` + `safeId(id)===path.basename(dir)`；在途已修，加一个 `process.platform` 无关的单测（用 `path.join` 测相对性，Windows 跑也 OK）+ 一个「id 为 `..` 或空」的事例（`safeId` 已挡）。
- 其他小项：`/open-folder` 只允许 `library`/`dataRoot`（现状 `index.js:863-864` OK）；`/cover` 的 `meta.cover` 远程 `fetch`（`index.js:851`）来自数据文件——若担心 SSRF，限制 `https?://` 且超时（低优先）；`/yt-test` 的 `proxy` 来自 body（`index.js:1031`）→ 也该做 URL 校验（否则 `yt-dlp --proxy` 可传任意串）。

**验收（当轮）**：`npm test` 全绿（基线 44 条，见 §5）；新增用例手动过：abort 时 tool 抛 `AbortError` 不被包成字符串、`opLearn` 中途 abort 不再继续 summary、`POST /jobs/cancel` 200/404、`/status` 连发两次只探测一次、body > 2 MiB → 413、`"false"` → 400、`youtubeMaxHeight: 999` → 400。**没做的写进 CHANGELOG 的 Known issues**（如「job cancel 不保证立即停掉已开始的 ffmpeg」）。


## 3. 分版本阶段规划

### 3.0 优先级排序原则

1. **先止血再重构**：用户可感知的正确性/安全问题（取消、超时、超大 body、settings 类型、POSIX 删除）→ 0.1.x；架构重构不抢在它前面。
2. **性价比 = 影响 × 频度 ÷ 风险**：jobs 持久化影响「重启后一切丢失」→ 0.2.0 头号；搜索缓存影响「每次搜全量读」→ 0.2.0；PlatformAdapter 是「为未来加平台降成本」，当前只有 3 个平台 → 排 0.2.0 后段（P1）。
3. **无基线不动算法**：RAG 先落 tokenizer/零命中/citations 这些**可机械断言**的改进与测试，再谈 BM25/分块；「质量提升」没有金标集前只能叫「可测的正确性改进」。
4. **一个版本一个主题，每个 PR 一份变更 + 一组测试 + 文档**；不把「大重构 + 行为变化」混在一个 PR。
5. **条件性工作写清触发条件**，不提前做（倒排索引、Config 迁移、分块摘要）。

### 3.1 版本时间线

| 版本 | 主题 | 包含 | 不包含 |
|---|---|---|---|
| **0.1.1**（patch，当轮） | 加固 / 可取消 / 安全 | `exec.signal` 全链路、`/jobs/cancel`、`/status`+`/account` 缓存与 `?fresh=1`、`readBody` 2 MiB + 400 `BAD_JSON`、`/settings` 类型枚举校验、`opDelete` POSIX 修复、jobs 上限、`opLearn` abort 不续步 + 单测 | 任何新模块/新结构/持久化/注册表 |
| **0.2.0**（minor） | 可靠性与可见质量 | `lib/jobs.js` 持久化 + 恢复 + 互斥 + LRU；`lib/text.js` tokenizer；搜索缓存 + 截断修复；RAG 最小改进（BM25-lite、零命中、真实 citations、chunk 缓存）；`store` 单写入口 + `readVideo` canonical + `schema:1`；`PlatformAdapter` 注册表；`Config` spike；文档/测试 | 分块摘要、持久倒排、Config 全量迁移、generic id 归一、跨视频 RAG |
| **0.3.0**（minor） | 长视频与规模化 | 长视频分块摘要（`summarize` 用 chunk summaries）；持久倒排（**仅当触发条件满足**）；`Config` 落地（若 0.2 spike 通过）与 `settings.configure({auto:false})`；generic id 归一 + `aliases`；按 id 的 meta 写锁/CAS；下载重试/续传/完整性校验；`/status` 进一步拆分（惰性） | 向量检索/外部 rerank、跨视频知识图谱、多用户/云同步、非零依赖 |

### 3.2 0.1.1 — 只加固，不动结构（当轮已做大部分）

| 工作 | 优先级 | 验收 | 估计 |
|---|---|---|---|
| `exec.signal` → op → analyze / bili / pipeline.run / yt helper | P0 | 2 个用例：abort 后 `execute` 抛 `AbortError`（不是文本）、`opLearn` 中途 abort 不继续 summary；子进程 close 被观察到 | 半天（在途） |
| `POST /jobs/cancel` + client 终态识别（cancelled/interrupted）+ 取消按钮 | P0 | 200/404/幂等；pollJob 停止；`setBusy` 复位；取消不显示「失败」 | 2–3 h |
| `/status` / `/account` 缓存（TTL + in-flight + `?fresh=1` + 写后失效） | P0 | 第二次 `/status` 不打子进程；`fresh=1` 重测；改 cookie 后 account 变 | 2 h（在途） |
| `readBody` ≤ 2 MiB、413；坏 JSON/非对象/数组 → 400 `BAD_JSON`（不再静默 `{}`） | P0 | 超限 → 413；`body='[1]'` → 400；合法 JSON 正常 | 1–2 h（在途） |
| `/settings` 逐键类型/枚举/URL 校验（`validateSettingsPatch`），全有或全无 | P0 | `"false"` → 400；`999` → 400；合法 payload 仍 200；`normalizeSettings` 读路径类型守卫 | 2 h |
| `opDelete` POSIX 相对路径校验（`path.relative`） | P0 | Win/POSIX 都通；`id='..'`/空 仍拒 | 0.5 h（在途） |
| jobs 上限（保留一处实现：`MAX_SETTLED 50` 或 `MAX_JOBS 100`） | P1 | 超限淘汰最老终态；running 绝不淘汰 | 1 h（在途） |
| 回归测试：`npm test` 44 → 55+ 全绿；`npm run check`（format/lint/test/pack） | P0 | `npm run check` 通过 | 1 h |

**0.1.1 出口条件**：`npm run check` 全绿；新增用例覆盖 §2.6 的验收清单；`CHANGELOG.md` 补 `[0.1.1]`（含「job 取消为 best-effort，ffmpeg 已启动的步骤可能稍后才结束」等 Known issues）；`docs/ARCHITECTURE.md` 现状行号与「尚无…」列表更新（现在文档说 0.1.0，行号已偏）。


### 3.3 0.2.0 — 可靠性与可见质量（建议顺序 = 依赖顺序）

**依赖图（文字）**：`text.js` → 搜索缓存 + RAG（共用 tokenizer）；`jobs.js` 独立（依赖 `store.atomicWrite` 与 `abort`）；`store` 单写入口 → 搜索缓存写穿失效（先做）；`PlatformAdapter` 依赖 `signal` 已在 0.1.1 透传，且会搬 `pipeline`，**放在最后**避免与 `signal` 改动冲突；`Config` spike 独立、时间盒。

| 顺序 | 工作 | 优先级 | 依赖 | 验收（可执行） | 估计 |
|---|---|---|---|---|---|
| 1 | `lib/store.js` 单写入口：`readVideo` / `saveQuiz` / `appendChat` / `touch`；删 `loadVideo` 重复；`schema:1` | P0 | — | 新老数据（无 schema）可读；`getVideo` 返回 7 键；`opQuiz`、`opAsk` 走 store 后 `search` 仍见 chat?（chat 不索引） | 0.5 天 |
| 2 | `lib/jobs.js`：持久化、`recover()`、互斥 `409 JOB_BUSY`、LRU 50、`/jobs/clear` 清磁盘、`/job` 回退磁盘 `resultRef` | P0 | 1 | §2.3 的 `test/jobs.test.mjs`（≥10 用例）；重启模拟：running→interrupted；并发同 id → 409；clear 后磁盘空 | 1–1.5 天 |
| 3 | `lib/text.js`：CJK bigram tokenizer + 停用词；`searchLibrary` 改用它（AND 语义保留） | P0 | — | `'视频学习'` 命中；`'视频 学习'` 仍命中；停用词不参与；原 `knowledge.test.mjs:106-114` 全绿 | 0.5 天 |
| 4 | 搜索缓存 + 去截断：`lib/search.js`（`buildDoc`）、mtime+size 签名、写穿失效、`?fresh=1`、上限 8M | P0 | 1,3 | §2.2 测试清单：改 notes 后立刻命中、改 meta 后旧词失效、并发 build 一次、>8000 summary 尾部可搜、>20000 transcript 尾部可搜 | 1 天 |
| 5 | `lib/rag.js`：`rankChunks`（BM25-lite + 邻近 + 数字）、`chunkSegments`、零命中不兜底、`extractCitations`（时间戳→段）、`citationsVersion:2`、`retrieved` 分离；`answerQuestion` 用新契约 | P1 | 3 | `test/rag.test.mjs`（≥12 用例，含 §2.4 1–6）；stub LLM 验证 prompt 与 citations；真实 2 条视频人工冒烟 10 问记录 recall@3 前后（非显著） | 1–1.5 天 |
| 6 | `PlatformAdapter`：`lib/adapters/*`、`pipeline` 变 wrapper、`resolveIdFromUrl` 去重、`SourceEnv` 凭据隔离（generic 不拿 youtube cookies）、`buildMeta` 合并 | P1 | 0.1.1 signal | §2.1 `test/adapters.test.mjs`；44 存量测试不改应全绿（除 `platforms.test.mjs` 若删 `platformOf`）；generic env 无 cookies 断言 | 1 天 |
| 7 | `Config` spike（时间盒 0.5 天）：`peerDependencies` + `@deepseek-ai/schemastery` + `export const Config` + linked 安装下验证；通过则加 `jobs/search/rag` 部署级默认值（非 volatile） | P2 | 无（与 2/4/5 的默认值对齐） | §1.7 的 3 步验证；失败→记文档、撤掉 import（不留坏依赖） | 0.5 天 |
| 8 | 文档：`README` 配置在哪改；`docs/ARCHITECTURE.md` 更新（新模块/行数/数据布局 `jobs/cache/`）；`CHANGELOG` | P1 | 全部 | `npm run check`（含 `verify-pack`：新 `lib/*.js` 自动在 `files` 的 `lib` 目录下，无需改 `files`，但 `verify-pack` 的 `required` 清单若要列新核心文件需加） | 0.5 天 |

**0.2.0 出口条件**：`npm run check` 全绿；存储/索引/作业/RAG/平台各有一组 `node:test`；`docs/ARCHITECTURE.md` 的「已知缺口」与实现一致；`settings.json` schema 仍 3、旧数据无需迁移即可用（`schema:1` 缺省=1）；`readBody`/`/settings` 校验已进 0.1.1。**不要求**性能数字达到某个绝对值；只要求「测过并记录」。

### 3.4 0.3.0 — 长视频与规模化（条件项）

| 工作 | 触发/前提 | 设计要点 | 估计 |
|---|---|---|---|
| 长视频分块摘要 | 0.2 的 chunk 缓存已在；现状头尾丢失（`analyze.js:58-81`） | `chunkSummaries` → `cache/<id>/chunk-summaries.json`（签名 + `promptVersion`）；`summarize` 用 `[chunk summaries] + 头尾`；每 chunk `ctx.llm.stream` 并发 2；可中断；失败回退现有 `transcriptForPrompt` | 1–1.5 天 |
| 持久倒排索引 | **仅当**：library > 500 或 20 并发 p95 > 200 ms 或 搜索数据 > 8M chars | `cache/inverted-index.json`（schema/signature/terms）；构建用同一 tokenizer；签名或 `?fresh=1` 重建；损坏删 cache | 1–2 天（条件） |
| `Config` 落地 | 0.2 spike 通过 | 部署级字段；若加 volatile → `settings.configure({auto:false}, ctx.fiber)` 防止双表单；**不同 key** 于 settings.json | 0.5–1 天 |
| generic id 归一并保留旧 id | 有用户抱怨 utm 生成重复条目时 | `extractUrlId(url, {dropTracking:true})`（去 `utm_*`/`fbclid`）；`meta.aliases` 旧 id 可读；迁移只能 lazy | 0.5–1 天 |
| 按 id 的 meta 写锁 / CAS | 0.2 后仍有 `/video-tags` 与 job 写冲突 | 每 id 一把内存 mutex；或 `meta.rev` 乐观锁（写入带 rev，读-改-写冲突重试） | 0.5 天 |
| 下载重试 / 断点续传 / 完整性 | 用户反馈下载失败/中断多时 | `retry(fetch)` 次数/退避；HTTP Range 续传；大小/时长核对；失败不覆盖已有好文件 | 1 天 |
| `/status` 惰性拆分 | `/status` 面板轮询仍慢 | 把 `env` 移到单独 `/doctor`，`/status` 只留轻量；client 按需 | 0.5 天 |
| generic 的 per-site 凭据 | 有具体站点要求登录时 | `dsh-vidglean/site-cookies/<adapterId>` 凭据 record；adapter `accepts` 扩展；仍不复用 YouTube cookies | 1 天 |
| 引文核验增强 | 0.2 `extractCitations` 已有 | 模型附 `quote` → bigram 相似度 ≥ 0.6 → `verified`；不达标 `verified:false` | 0.5 天 |

### 3.5 跨版本不变项

- 零 npm 运行期依赖（`package.json` 无 `dependencies`）；不引 `node:sqlite`；不改 `engines.node >=20.11`（要改是 major + 需用户同意）。
- 不改 `settings.json` schema 3 与凭据 key（`dsh-vidglean/bilibili`、`dsh-vidglean/youtube-cookies`）。
- 不改知识包 schema `dsh-vidglean/knowledge-pack@1` 的「默认不含 transcript/chat/媒体/cookie」语义（`knowledge.js:125-207`）。
- 现有 44 条测试；每个版本新增测试且 `node --test` 全绿。

## 4. 风险与不做清单

### 4.1 风险（按严重度）

| 风险 | 触发点 | 影响 | 缓解 |
|---|---|---|---|
| **`@deepseek-ai/schemastery` 在 linked 安装下解析不了 / 升级 rc 改 API** | 0.2 Config 引入 | 插件启动失败（`import` 失败即不加载） | 时间盒 spike；`peerDependencies` 声明；失败就不加 import，回到 `apply(ctx, config = {})` 可选读取 + 文档记 pending；用 DSH 内置版本范围 `>=3.20.0 <4` |
| **jobs 落盘与内存状态不一致 / 写入抛错** | 磁盘满、权限、并发写 | 任务仍跑但列表错乱、恢复错状态 | 写盘 best-effort + try/catch 记日志；每 job 串行 Promise 链；`recover` 遇坏文件跳过；单测覆盖半写文件（截断 json） |
| **重启恢复把 `running` 误判为可续跑** | 实现走偏 | 重复下载/重复 LLM 花费 | 只改状态 `interrupted`，**绝不**自动重启任务；文档与 README 明说 |
| **`/jobs/cancel` 后任务没真停（孤儿 ffmpeg/yt-dlp）** | 子进程不响应 kill / 超时 | CPU 占用、文件半写 | `signal` 进 `pipeline.run`/`runHelper`；超时 `SIGKILL` 兜底；文档写 best-effort；测试只验 signal 传递 |
| **搜索 tokenizer 变化让存量查询语义变** | `'视频学习'` 从 0 命中→命中；反之「整串」不再算一个 term | 用户/测试预期变化 | 更新 `knowledge.test.mjs`；同时保留 `'视频 学习'` 与英文行为；发版说明写「中文无空格查询现在也命中」 |
| **缓存 stale：mtime 精度/外部编辑漏判** | 编辑同 size 内容并回写同 mtime | 搜到旧内容 | 写穿失效覆盖进程内路径；签名含 size；文档写「外部编辑器修改依赖 mtime」；提供 `?fresh=1`（或下一版加 force） |
| **缓存内存过大（8M chars ≈ 16 MB UTF-16 + 对象开销）** | 几百条长视频 | 进程内存涨 | 上限后不缓存/只缓存前段；记录 `bytes`；可调；0.3 才考虑倒排 |
| **RAG 改动让答案更差 / 更慢** | BM25 对中文短句、专有名词不友好；停用词误删 | 用户体验回退 | 先落 `test/rag.test.mjs` 机械断言 + 10 问答冒烟；保留旧 `rankSegments` 导出/开关；不删旧功能先并行测 |
| **citations 从「检索片段」改为「答案里出现的引用」后出现 0 条** | 模型不遵 `[mm:ss]` 指令 | UI 显示「未标注」更多 | 在 `ASK_SYSTEM` 继续强调；返回 `retrieved` 作「参考片段」折叠；UI 兼容旧 chat；「无引用」本身是更诚实的结果 |
| **`opLearn` 逐步 `try/catch` 与 abort 冲突**（在途已改） | 用户取消后仍把后续步骤记 `*Error` | 假成功、浪费 token | abort 时立刻 rethrow，不写 `*Error`；`test/tools.test.mjs` 加用例 |
| **PlatformAdapter 搬迁丢行为**（prior 字段、`ensureMedia` 边界、`asrLang` 分支） | 直接复制 500 行 | 真实 ingest 回归 | 先抽 `buildMeta` 共用；保留 wrapper；测试用 stub 注入；真实 2 条视频手工 ingest 冒烟（不强制） |
| **Config 与 settings.json 双写** | 为「符合规范」迁一半 | 用户改一处不生效 | 硬规则：同一个 key 只能有一个真源；迁移必须整 key 迁移并改 `/settings` 走 `configEditor`；0.2 的 Config 不碰已有 7 键 |
| **在途改动与本文档行号漂移** | lead 并行修 | 读者对不上行号 | 文档顶部标「行号以 HEAD 08e8647 为准」；改代码时同步 `docs/ARCHITECTURE.md` |
| **测试只在 Windows 跑** | POSIX bug 之所以漏 | 跨平台回归 | 使用 `path.relative` 的纯函数测试不依赖平台；CI 平台矩阵未核实 |

### 4.2 不做清单（做了会后悔）

**明确不做（Now / 0.2 / 0.3 都不做）**
- ❌ 引入 `knowledge.json` 作唯一真源 / 单一大 JSON 存储（写放大、丢部分成功、迁移风险）。
- ❌ `node:sqlite` / better-sqlite3 / 自编 native / 任何运行期 npm 依赖（`engines.node >=20.11`、DSH 插件零依赖惯例、CI 矩阵）。
- ❌ 向量 embedding / 外部 rerank / 跨视频 QA / 知识图谱（网络 + 隐私 + 成本 + 无评测数据；不是本插件定位）。
- ❌ 把 `settings.json` 的 7 个用户偏好**全部**迁进 DSH Config；更不双写同名 key。
- ❌ 持久化 job 后自动重跑 `running`（不可幂等：下载/ASR/LLM）。
- ❌ 自造 `ctx` 扩展点 / 导出「公共 PlatformAdapter API」给其他插件（不是 DSH API）。
- ❌ 用 DSH `ctx.jobs` / `dsh-jobs-local` 替代自有 JobManager（进程内、session 归属，见 §1.7）。
- ❌ 改 `settings.json` schema / 凭据 key / 知识包 `@1` 语义 / 数据根路径 `~/.dsh/vidglean`。
- ❌ 为了 `Config` 而 remount 插件（普通字段改动会重挂、内存 jobs 丢）——用户偏好必须走 `volatile` 或继续 settings.json。
- ❌ 改 `engines.node` 或 `engines.dsh`（升 DSH 需要单独评估 `dsh-upgrade-plugin`）。
- ❌ 迁移/改写真实用户数据目录（本设计只读它；迁移代码只对副本测试；上线前备份）。

**不做但留口子（有触发条件才做）**
- ⏸ 持久倒排索引：>500 条或 p95 > 200 ms 才做（§2.2）。
- ⏸ 分块摘要：0.3 首项，但要单独评测。
- ⏸ `?fresh=1` 之外的手动「重建索引」UI：等有索引再说。
- ⏸ `/video-tags` 与 job 的写冲突：0.2 记 known issue；0.3 CAS/mutex。
- ⏸ generic id 去 utm：0.3 + 别名表（改 id 会失联旧条目）。
- ⏸ 跨进程/多实例 job 协调：单进程假设不变（DSH 单 Host）；不引锁文件。
- ⏸ 把 JobManager 做成 `ctx` 服务给其他插件用：不必要。

### 4.3 「不改代码」声明

本轮**只写了**设计文档；仓库的改动全部来自 lead 的在途工作（`git status` 的 `M lib/index.js` 等），**非本 agent 所为**。本 agent 未执行任何 git 写、未改 settings/数据目录。只读探针产出的临时文件（`_probe_list.cjs` / `_probe_out.txt` / `_probe_err.txt`）已删除。

---


## 5. 验收与测试矩阵（一页）

| 模块 | 新增测试文件 | 关键断言 | 对应设计 |
|---|---|---|---|
| 平台注册表 | `test/adapters.test.mjs` | 优先级、miss→BAD_INPUT、`accepts` 隔离、`resolveId` 不出网、第三 adapter 可加入、契约校验 | §2.1 |
| 存储/搜索 | `test/search.test.mjs` + 改 `knowledge.test.mjs` | tokenizer CJK、AND、权重、缓存命中/失效/写穿、尾部截断修复、`readVideo` 7 键 | §2.2 |
| jobs | `test/jobs.test.mjs` + 改 `api.test.mjs` | 落盘/恢复 interrupted、LRU 不淘汰 running、409 JOB_BUSY、cancel→cancelled、`/job` 从 `resultRef` 读、坏文件跳过 | §2.3 |
| RAG | `test/rag.test.mjs` | 零命中 `[]`、停用词、BM25 区分度、CJK、chunk 覆盖、citations 提取/去重/`unmatched` | §2.4 |
| 配置 | `test/config.test.mjs`（若 Config 落地） | `apply(ctx, config)` 默认值、非法 Config 被拒、`settings.json` 校验（在 `settings.test.mjs`） | §2.5 |
| 取消/安全 | 改 `api.test.mjs` / `tools.test.mjs` / `settings.test.mjs` | `AbortError` 透传、`opLearn` 中断不续、413、400 `BAD_JSON`、`/settings` 类型、`opDelete` POSIX、`/status` 只探测一次 | §2.6 |

**基线**：HEAD `npm test` = **44 tests / 44 pass**（本 agent 实跑，`node --test`，2026-12-20）。目标：0.1.1 ≥ 55，0.2.0 ≥ 100（具体数按实）。**CI 未在本轮确认平台矩阵**；`.github/workflows/ci.yml` 为 Node 20/22/24 + Python 语法检查（据 `CHANGELOG` 与 `package.json` scripts）。

**建议的「先写失败测试」顺序（0.2）**：`search.test.mjs` 的 CJK/尾截断 → `rag.test.mjs` 零命中/停用词 → `jobs.test.mjs` 恢复/互斥 → `adapters.test.mjs` 合约。每项先让新测试红、再改实现绿。

---

## 6. 证据与核验记录（可复查）

**已核（只读）**
- `git show HEAD:<file>` 逐行核对行号（index 1164 行 / pipeline 509 / bili 275 / youtube 268 / analyze 390 / store 131 / knowledge 204 / settings 363 / platforms 18 / client 2130 行——均 `git show HEAD` 的 `Measure-Object -Line`，与工作树 1194/535/294/283/411/148/207/378 的差别来自 lead 在途改动）。
- `node --test` 实跑 HEAD 44/44 pass（在 lead 开始编辑工作树之前）。
- DSH 内置包 0.3.0-rc.4：`@deepseek-ai/dsh/package.json` `"version":"0.3.0-rc.4"`；`dsh-jobs`/`dsh-jobs-local` README（「die with the harness process」）；`dsh-settings` README；`cordis-plugin-loader` README「Volatile configuration」+ `lib/index.js:617` `schemastery` 检测；`dsh-app-boot/src/profile-resolution/resolver.ts:244-256, 638-676`（linked peer 拦截）；`dsh-better-sidebar@0.35.1` 的 `peerDependencies` 与 `lib/index.js:1,91-112,179-187,29964`（第三方 Config 写法参考）。
- 只读数据：`~/.dsh/vidglean/library` 2 条（BV 15.7 MB / yt 32.7 MB，transcript 10 KB / 7 KB）；`settings.json` schema 3。
- 只读探针：`rankSegments` 零命中 → `score 0,0` 且返回最早段；`'这个视频讲了什么'` → `0:4, 5:4`；`searchLibrary('视频学习')` 0 命中 vs `'视频 学习'` 1 命中；`searchLibrary` 1–5 ms。
- 运行时：DSH 自带的 Electron Node `v24.22.3`（`ELECTRON_RUN_AS_NODE` 起 helper 读到）；`DSH_INSTALL_DIR` 指向 app.asar 内 `@deepseek-ai/dsh`。

**未验证 / 存疑（不要当结论）**
- ⚠️ `@deepseek-ai/schemastery` 在 **linked 安装** 下是否被 DSH loader 的 peer 拦截解析成功（我看到 resolver 的 `readPeerNames` 机制，但 `dsh-vidglean` 尚未声明 `peerDependencies`；裸 `createRequire` 报 `MODULE_NOT_FOUND` **不**代表 loader 的结果）。→ 0.2 spike 第一件事。
- ⚠️ 真实 `/status` 耗时与子进程数：按代码路径推断（5 spawn + 1 B站 nav + tcp 端口扫），未做真实计时。
- ⚠️ 真实 ingest / ASR / LLM 行为、取消时子进程是否立刻退：未实测（本任务只读；跑真实任务会改数据）。
- ⚠️ CI 平台矩阵（是否 windows/ubuntu 都有）未逐行确认。
- ⚠️ DSH 是否在 0.3.0-rc.4 的 `/status` 路由有鉴权/反代要求：本插件路由挂在 `webServer.register({kind:'prefix'})`，未测未授权访问面。
- ⚠️ 本机 profile 的 `node_modules/@deepseek-ai` 空、`@deepseek-ai/schemastery` 不在 profile `node_modules` → 走 linked peer 拦截；走 `install_bundle` 后是否有差异未测。

**复现命令（只读）**
```powershell
cd <仓库根>
git show HEAD:lib/index.js | Select-String -Pattern "^const jobs = new Map|^function startJob|^async function readBody|^export function apply"
git show HEAD:lib/analyze.js | Select-String -Pattern "^export function rankSegments|^export async function answerQuestion"
git show HEAD:lib/knowledge.js | Select-String -Pattern "^export async function searchLibrary"
node --test
```