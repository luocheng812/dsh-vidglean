# 术语表（GLOSSARY）

> dsh-vidglean（观笺）0.4.x 的术语速查。按主题分组；每个术语先给「看得到的名字」，再给定义与出处（可跟到 [ARCHITECTURE.md](ARCHITECTURE.md) / [README.md](../README.md)）。

## 1. 产品与命名

| 术语              | 解释                                                                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VidGlean（观笺）  | 视频学习插件：把视频变成可检索、可复习的知识（总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 追问）。名称「观」=看视频，「笺」=笔记。                                                     |
| dsh-vidglean      | npm 包名 / 仓库名 / DSH 插件 id。版本 0.4.0。                                                                                                                                       |
| `vidglean`        | **唯一注册的 Agent 工具名**（0.4.0 起）。入参是 `action` + 参数（见 §2）。旧工具名已移除、不再注册；旧提示词请改成 `vidglean`。                                                     |
| 插件单包双端      | 同一个 npm 包同时带 Host 端（`index.js` + `src/host/**`）与 Client 端（`src/client/**` → 构建成根 `client.js`），由 DSH 分别加载。                                                  |
| 面板              | DSH Web 里的插件界面：顶部 8 个内容页签（概览 / AI 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 原文 / 追问），另有「进度」页签与「设置」页。                                           |
| 资料库（library） | `~/.dsh/vidglean/library/`，一个视频一个子目录（id 命名），保存 meta、转写、AI 产物与（默认保留的）媒体。                                                                           |
| 设置页            | 插件面板的设置：转写（模型 / 语言 / 保留媒体）、YouTube（代理 / 最高画质 / cookies）、B 站（登录 / 退出）、模型（provider / model）、存储与依赖（占用 / 清理 / 重新检测）/ 知识包。 |

## 2. Action（工具动作）

`vidglean(action=…)` 的全部取值（顺序同 tools 描述）；UI 的 `POST /jobs` 复用同一套 op。

| action        | 做什么                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `learn`       | 一条龙：ingest → summary → notes → cards → quiz（部分成功会记 summaryError / notesError / cardsError / quizError）。                           |
| `ingest`      | 只准备素材：拉 meta、字幕（或本机 ASR 转写）、封面 / 媒体。                                                                                    |
| `summary`     | 生成 AI 总结（摘要 + 要点等），写 `summary.json`。                                                                                             |
| `notes`       | 生成知识点笔记（`notes.json` + `notes.md`，含章节 / 要点 / 概念 / 公式 / 技巧 / 总结）。                                                       |
| `cards`       | 生成闪卡（`cards.json`，≤ 40 张，q / a / t / tag）。                                                                                           |
| `quiz`        | 生成自测题（`quiz.json`，≤ 20 题，q / options / answer / explain / t）。                                                                       |
| `ask`         | 就当前视频提问（基于本地 summary / notes / 转写，回答带引用 / 时间戳；记录到 `chat.json`，最多 100 条）。                                      |
| `export`      | 导出该视频的 Markdown（写到 `exports/<id>-<action>.json` 快照，并在工具输出里返回路径 / 内容）。                                               |
| `list`        | 列出资料库视频（id、平台、标题、作者、时长、转写来源、有无总结 / 笔记、卡片数）。                                                              |
| `show`        | 看某个视频已有的内容（meta、摘要、笔记、卡片、测验等）。                                                                                       |
| `doctor`      | 检查本机依赖：ffmpeg / Whisper / yt-dlp / 二维码 / 代理 / cookies / credentials / dataRoot（见 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) §0）。 |
| `delete`      | 删除一个视频（其 library 目录 + exports 快照 + cache）；有运行中任务会拒绝。                                                                   |
| `search`      | 跨资料库搜索（标题 / 作者 / 标签 / 总结 / 笔记 / 概念 / 转写正文）；支持 `tag` / `collection` / `platform` 过滤。                              |
| `tag`         | 设置该视频的标签（`tags` 逗号分隔，覆盖原值，规范化 / 去重 / 最多 30 个）。                                                                    |
| `pack`        | 导出知识包（`exports/knowledge-pack-<时间>/`；可选 ids、includeTranscript、includeChat）。                                                     |
| `import-pack` | 导入知识包目录（`dir`；`overwrite` 默认 false 跳过已存在）。                                                                                   |

## 3. 核心数据模型

| 术语                                  | 解释                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| meta（`meta.json`）                   | 每个视频的主索引：id、platform、title、author、duration、url、cover、tags、collections、favorite、studiedAt、review、transcriptSource / transcriptChars、hasSummary / hasNotes、cardCount、createdAt / updatedAt、files（本机媒体路径，知识包导出时剥掉）、可选 error 等。                                                                                                                                                                                                             |
| id                                    | 本地视频目录名 / 主键：B 站 `<BV…>-p<page>`（如 `BV1xx…-p1`，第 1 P 也带 `-p1`）；YouTube `yt-<11位id>`；generic `web-<host>-<hash>`。所有 id 落盘前过 `store.safeId`（见 [SECURITY.md](SECURITY.md) §4）。                                                                                                                                                                                                                                                                            |
| transcript（`transcript.json`）       | 转写稿：`{ source, language, duration, segments:[{start,end,text}] }`（时间单位秒）。`source` 形如 `bilibili-subtitle:<lan>`、`local-whisper`、`youtube-sub:<lan>`、`youtube-auto:<lan>`、generic `<extractor>-sub:<lan>`；来源会显示在 `transcriptSource`。                                                                                                                                                                                                                           |
| summary（`summary.json`）             | AI 总结产物（文本 / 要点 / 章节等，prompt 与 schema 由 `ai/summarize.js` 定义）；`summary.md` 是渲染版本。                                                                                                                                                                                                                                                                                                                                                                             |
| notes（`notes.json` / `notes.md`）    | 知识点：`chapters`（章节，带时间戳 / 要点 / 证据）、`concepts`、`formulas`、`tips`、`takeaways` 等；`notes.md` 是渲染后的 Markdown（含逐字稿时由 `renderNotesMarkdown` 生成）。                                                                                                                                                                                                                                                                                                        |
| cards（`cards.json`）                 | 闪卡数组，每张 `{ q, a, t, tag }`（问题 / 答案 / 时间戳秒 / 标签），生成上限 40 张。                                                                                                                                                                                                                                                                                                                                                                                                   |
| quiz（`quiz.json`）                   | 自测题数组，每题 `{ q, options, answer, explain, t }`（`answer` 为选项索引），上限 20 题。                                                                                                                                                                                                                                                                                                                                                                                             |
| chat（`chat.json`）                   | 追问历史：`{ q, a, citations, at }` 的数组，最多 100 条（`appendChat` 截断）。                                                                                                                                                                                                                                                                                                                                                                                                         |
| citations（引用）                     | `ask` 答案附带的出处：引用的转写时间段（开始 / 结束 + 映射到段的文字），配合 `[mm:ss]` 可点击跳回原片；是检索命中出处，不是「推理依据」。                                                                                                                                                                                                                                                                                                                                              |
| [mm:ss] 时间戳                        | 文本里的时间标记；客户端 Markdown 渲染器把它变成可点击按钮，跳到原片对应秒数（`openAt` / `window.open(url + '&t=' + 秒)`）。                                                                                                                                                                                                                                                                                                                                                           |
| exports / snapshot                    | `exports/<id>-<action>.json`：export / summary / notes / cards / quiz / learn / ask 等结果的 JSON 快照；job 的 `resultRef` 指它。另有 `exports/knowledge-pack-<时间>/` 目录。                                                                                                                                                                                                                                                                                                          |
| resultRef                             | job 记录里指向结果快照的引用（`exports/…json` 相对路径），`GET /job` 用它读结果；删除视频时对应快照一起删。                                                                                                                                                                                                                                                                                                                                                                            |
| progress                              | job 的进度：`indeterminate`（不知道百分比，转圈 / 文字）或 `measured`（有 `done/total` 的实测进度）。                                                                                                                                                                                                                                                                                                                                                                                  |
| review / 复习状态                     | `REVIEW_STATES = ['new','learning','reviewed','mastered']`：未学 / 学习中 / 已复习 / 已掌握。字段 `state`、`count`（复习次数）、`lastReviewedAt`。**只是四态标记，不是间隔重复算法**（无 SM-2 / 调度）。                                                                                                                                                                                                                                                                               |
| favorite                              | 收藏布尔。收藏 / 合辑 / 标签属于本地元数据，不随知识包导出（导入时保留本地值）。                                                                                                                                                                                                                                                                                                                                                                                                       |
| studiedAt                             | 首次学习 / 生成的时间戳（ISO 字符串）。                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| collections                           | 平铺的合辑名数组（不是嵌套文件夹）；可搜索过滤。                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| tags                                  | 规范化后的标签数组（去重，最多 30 个；`tag` action 覆盖设置）。                                                                                                                                                                                                                                                                                                                                                                                                                        |
| library 状态（筛选）                  | 面板资料库的四个派生状态：`已学完`（有 summary / notes）、`待生成`（有转写但还没有 AI 产物）、`未转写`（无 transcript）、`失败`（meta 带 error）。由 `hasTranscript / hasSummary / hasNotes / error` 派生，不是独立字段。                                                                                                                                                                                                                                                              |
| knowledge pack（知识包）              | `exports/knowledge-pack-<时间>/` 中的只读分享包：`schema: 'dsh-vidglean/knowledge-pack@1'` 的 `manifest.json`（字段 `generator`、`generatorVersion`、`kind`、`profile`、`exportedAt`、`count`、`includes`、`items`）+ `videos/<id>/…`（meta 投影、`summary.md`、`notes.json`、`notes.md`、`cards.json`、`quiz.json`，可选 transcript / chat）。默认**不含** transcript、chat、媒体、cookies、绝对路径；导入时按 schema / safeId / 路径 / 结构校验（[SECURITY.md](SECURITY.md) §4.4）。 |
| settings（`settings.json`，schema 3） | 非敏感设置：`asrModel`、`language`、`keepMedia`、`provider`、`model`、`youtubeProxy`、`youtubeMaxHeight`、`biliUid` / `biliUname`。只认白名单里的键（`BAD_SETTING` 拒绝其它）。旧 schema 2 的一次性迁移见 [SECURITY.md](SECURITY.md) §2.1。                                                                                                                                                                                                                                            |
| 凭据（credential record）             | DSH 凭据库里的两条 grant：`dsh-vidglean/bilibili`（cookie / uid / uname / savedAt）与 `dsh-vidglean/youtube-cookies`（cookies.txt 全文 / savedAt）。不进 `settings.json`。                                                                                                                                                                                                                                                                                                             |
| 数据根（data root）                   | 默认 `~/.dsh/vidglean`（`DSH_HOME` 或 `VIDGLEAN_HOME` 可改）。子目录：`library/`、`models/`、`bin/`、`exports/`、`jobs/`、`cache/`；文件 `settings.json`。                                                                                                                                                                                                                                                                                                                             |
| `VIDGLEAN_HOME`                       | 覆盖整个数据根（绝对路径；改了要重启 DSH；旧数据不自动迁移）。                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `DSH_HOME`                            | DSH 的 home；未设 `VIDGLEAN_HOME` 时数据根在 `<DSH_HOME>/vidglean`。                                                                                                                                                                                                                                                                                                                                                                                                                   |

## 4. 平台接入与采集

| 术语                         | 解释                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PlatformAdapter              | 平台适配器接口 / 对象：描述平台能力（`capabilities`）并提供元数据、字幕、下载等能力；内置 `bilibili` / `youtube` / `generic` 三类。注册用 `registerAdapter` / `getAdapter`。                                        |
| generic                      | 除 B 站 / YouTube 之外的站点：交给 yt-dlp（1000+ 站点）。本地 id 为 `web-<host>-<hash>`。                                                                                                                           |
| capabilities                 | 适配器声明的能力：是否用 cookies（`usesCookies`）、是否接受 YouTube cookies（`acceptsYoutubeCookies`）、cookie 类型（`cookieKind`）、最高画质等；用于保证「YouTube cookies 只给 YouTube，B 站 cookies 只给 B 站」。 |
| target language / `language` | 语言偏好：`zh` / `en` / `auto` / `ja` / `ko`（默认 zh）。字幕优先按语言匹配；无字幕时作为 Whisper 提示；YouTube 无中文字幕且设中文时自动检测语言。AI 产物 prompt 目前是中文。                                       |
| ingest                       | 采集阶段：解析 URL → 拉 meta → 取字幕 / 转写 → 下载媒体 / 封面 → 写 meta / transcript。由 `ingest-bili.js` / `ingest-ytdlp.js` 完成；UI 与工具共用 `opIngest`。                                                     |
| B 站（bilibili）             | 用 B 站非官方 web API（view / playurl / WBI / subtitle / passport / nav）。支持 BV / b23.tv 短链 / 分 P（`page`，本地 id 带 `-p<n>`）。                                                                             |
| bvid / aid / cid             | B 站视频标识：`bvid`（BV 号）、`aid`（av 号）、`cid`（分 P 的播放 id）。                                                                                                                                            |
| B 站分 P                     | 一个 BV 下多个分 P；`page` 选第几 P（默认 1），本地 id 形如 `<BV>-p<n>`。没有该 P 抛 `BAD_PAGE`。                                                                                                                   |
| DASH                         | B 站分离音视频流（需合并，依赖 ffmpeg）；取不到或合并失败时回退 durl。                                                                                                                                              |
| durl                         | B 站单文件播放地址（可多段；已支持多段合并）。`NO_DURL` 表示取不到。                                                                                                                                                |
| WBI 签名                     | B 站 web API 的 `w_rid` 签名；需要从 nav 接口取密钥（失败抛 `WBI`）。                                                                                                                                               |
| 风控 / -352                  | B 站 `RISK`：请求太频繁 / 未登录等触发的校验；稍后重试或登录。                                                                                                                                                      |
| SESSDATA                     | B 站登录 Cookie 中的单个值；可粘贴（`POST /bili-sessdata`）或扫码登录，存 DSH 凭据。不是整段 Cookie。                                                                                                               |
| 扫码登录                     | `POST /bili-qr` 生成二维码（uqr 渲染）；`POST /bili-qr-poll` 轮询状态：`86101` 未扫 / `86090` 已扫 / `86038` 过期 / `0` 成功。                                                                                      |
| yt-dlp                       | 第三方下载 / 元数据工具；pin 版本 2026.12.12，首次使用下载，校验 SHA-256；支持 YouTube 与 generic。二进制在 `bin/` 或 `VIDGLEAN_YTDLP_BIN`。                                                                        |
| YouTube cookies              | Netscape 格式的 cookies.txt 全文（需 `# Netscape HTTP Cookie File` 头 + youtube.com / google.com 7 列行），存 DSH 凭据；只用于 YouTube 调用。                                                                       |
| cookies / cookie file        | 泛指登录态文件；临时文件 `.yt-cookies-<pid>-<rand>.txt` 权限 0600、用后即删（[SECURITY.md](SECURITY.md) §2.2）。                                                                                                    |

## 5. 媒体与本机识别

| 术语                                   | 解释                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ASR（自动语音识别）                    | 无字幕时在本机用 Whisper 转写；产出 `local-whisper` 的 transcript。                                                                                                |
| Whisper                                | 通过 `sherpa-onnx-node` 在本机跑的 ONNX 模型。可选 `tiny` / `base` / `small` / `medium` / `large-v3`；面板显示 base / small / medium，默认 `small`（约 360 MiB）。 |
| VAD（Silero）                          | 语音活动检测模型 `silero_vad.onnx`，帮 Whisper 切段 / 跳过静音；单独下载（HF 的 csukuangfj/vad）。                                                                 |
| `HF_ENDPOINT`                          | 模型下载的 Hugging Face 镜像基址（如 `https://hf-mirror.com`）；需要重启 DSH；当前不覆盖 Silero VAD 的 URL。                                                       |
| FFmpeg                                 | 唯一系统依赖：抽 16kHz WAV、合并音视频 / mp4；查找顺序见 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) §1。`VIDGLEAN_FFMPEG` 可指定绝对路径。                           |
| `VIDGLEAN_FFMPEG`                      | 覆盖 FFmpeg 可执行文件路径（绝对路径；重启 DSH 生效）。                                                                                                            |
| `VIDGLEAN_YTDLP_BIN`                   | 覆盖 yt-dlp 二进制（绝对路径），用你自己信任的版本。                                                                                                               |
| `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES` | 设为 `1` 时给 yt-dlp 加 `--no-check-certificates`（关闭证书校验）；仅调试，见 [SECURITY.md](SECURITY.md) §3。                                                      |
| 代理（`youtubeProxy`）                 | 给 yt-dlp 与模型下载用的代理（如 `http://127.0.0.1:7890`）；未设时读环境代理，再探测本地 7890 / 7897 / 10809 / 1080。**B 站 API 不用它**。                         |
| `HTTPS_PROXY` / `ALL_PROXY`            | 环境变量形式的代理回退（大小写都认）。                                                                                                                             |
| 媒体（media）                          | `library/<id>/` 下的 `video.mp4` / `audio.m4a` / `cover.webp` 等；`keepMedia` 控制是否保留（默认保留）。                                                           |

## 6. 检索与 AI

| 术语                               | 解释                                                                                                                                                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BM25-lite                          | 本地关键词检索：CJK bigram + 英文词 + 停用词，打分排序；**不是**向量 / embedding 检索。用于 `search` 与 `ask` 的本地上下文选择。                                                                                                          |
| searchCache                        | 进程内搜索缓存（不落盘）；资料文件 mtime + size 变化会使其失效；`kb.clearSearchCache()` 可在测试里清。                                                                                                                                    |
| chunked map-reduce                 | 长转写分期处理：按 chunk 生成（chunk map）再合并 reduce；chunk 上限、输入预算见 `chunks.js`。                                                                                                                                             |
| chunk cache                        | `cache/<id>/*-chunks.json`：分块结果缓存（schema `dsh-vidglean/chunk-summaries@1` 等）；缓存键 = transcript 签名 + `promptVersion` + `chunkChars`（`transcriptSignature` 相同才命中）。用于 summary / notes / cards / quiz 的续跑与复用。 |
| promptVersion                      | 各 prompt 的版本号（summary / notes / cards / quiz 各自）；改了 prompt 要升版本，旧 chunk cache 自动失效。                                                                                                                                |
| transcript 签名                    | 由转写文本算出的签名，用于判断 chunk cache 是否还适用（换模型 / 改转写后失效）。                                                                                                                                                          |
| normalizeNotes                     | 对 LLM 的 notes 输出做结构校验 / 限长 / 过滤的规范化函数。                                                                                                                                                                                |
| parseJsonLoose                     | 宽松 JSON 解析：剥 ````json`围栏、截`{…}`/`[…]`、去尾逗号再 `JSON.parse`；失败返回 null → 上层 `BAD_JSON`。                                                                                                                               |
| 部分成功                           | `opLearn` 里某项 AI 失败不整体失败：结果记 `summaryError / notesError / cardsError / quizError`，面板对失败项单独重试。                                                                                                                   |
| 证据（evidence）/ 章节（chapters） | 笔记结构里带 `[mm:ss]` 时间标记的要点 / 出处，便于回查转写。                                                                                                                                                                              |
| 思维导图                           | 面板页签：由 `notes.json` 的知识点结构（章节 / 概念等）自动渲染的层级视图（`views-study.js`），不单独存文件。                                                                                                                             |

## 7. 任务与运行

| 术语                      | 解释                                                                                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| job                       | 一次异步动作（`POST /jobs` 创建；`GET /jobs` / `GET /job?id=` 查询）。有 id、action、params、status、logs、progress、result、resultRef、error、时间戳。文件在 `<DATA_ROOT>/jobs/<id>.json`。 |
| job status                | `running` → `done` / `error` / `cancelled`；进程重启后曾经的 running 记 `interrupted`。                                                                                                      |
| `JOB_CONFLICT`            | 同一视频 / URL 的写 action 互斥（HTTP 409）；删除遇到该视频有运行中 job 也拒。`jobConflict()` 是判断函数。                                                                                   |
| `JOB_INTERRUPTED`         | 重启时任务被中断（不续跑；重新提交）。                                                                                                                                                       |
| `flushJobWrites()`        | 测试 / 调用方用来等 job 写盘链排空，避免 sleep 猜时间。                                                                                                                                      |
| job 保留                  | 自动保留最近 50 条终态、30 天内；总数上限 100；`POST /jobs/clear`（`clearFinishedJobs`）清已完成历史；running 不删。                                                                         |
| 轮询（poll）              | 客户端 `pollJob` 每 1.2s 查 `GET /job`；2 小时超时报错（`job.timeout`）；取消 / 关闭面板会中止轮询，但后端 job 仍跑。                                                                        |
| `activeJobId`             | 面板当前跟踪的任务 id（一次只跟踪一个；日志 / 进度显示）。                                                                                                                                   |
| 取消（cancel）            | `POST /jobs/cancel` → 协作式 abort：`AbortController` / `signal` 透传到下载、子进程、LLM；状态 `cancelled`、工具抛 `ABORTED`。                                                               |
| `recoverJobs`             | 启动时把上次的 running 记录改成 interrupted 并清理过期 job。                                                                                                                                 |
| `cleanupStaleTempCookies` | 启动时清理 mtime > 24h 的 `.yt-cookies-*` 临时文件。                                                                                                                                         |
| 深度                      | 无（本插件没有 deep 模式）；「一条龙」= `learn`。                                                                                                                                            |

## 8. 工程约定与测试

| 术语                         | 解释                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hermetic test                | 每个测试文件在 import 宿主模块**之前**把 `VIDGLEAN_HOME` 指到 `mkdtemp` 临时目录；不碰真实数据根 / 网络 / 真实 LLM。                                                 |
| node:test                    | 测试框架（内置）；断言用 `node:assert/strict`；`pnpm test` = `node --test`。                                                                                         |
| 性能预算                     | `test/host/perf.test.mjs` 的宽松上限（120 条合成库：listVideos < 4s、warm search < 1s 等）；不是性能承诺。                                                           |
| 构建（build）                | `pnpm run build`：按 `CLIENT_ORDER` 把 `src/client/**` 23 个分片拼成根 `client.js` 并 Prettier。`build:check` 只读校验。**不要手改 `client.js`**。                   |
| `CLIENT_ORDER`               | `scripts/build-client.mjs` 里显式的分片拼接顺序；新增分片必须登记。                                                                                                  |
| `pnpm run check`             | 全门禁：build:check → format:check → typecheck → lint → test → verify:pack。                                                                                         |
| `verify:pack`                | 在临时目录 `pnpm pack` 并核对 tarball 的脚本 / 白名单 / 无本机路径。                                                                                                 |
| `strict⟩                     | 并未开启（`strict: false`）；开了 `strictFunctionTypes / strictBindCallApply / noImplicitReturns / noUncheckedIndexedAccess / noUnusedLocals` 五个子项，共 0 error。 |
| 依赖方向                     | 见 [ARCHITECTURE.md](ARCHITECTURE.md) §2.1：shared 只 import node:*；ai 不反向 import media；library/store 是磁盘布局唯一所有者。                                    |
| `safeId`                     | id 归一：非 `[a-zA-Z0-9_-]` → `_`，截断 80；用于目录名与快照名的路径安全（[SECURITY.md](SECURITY.md) §4）。                                                          |
| `DATA_ROOT` / `LIB_DIR`      | `store.js` 计算的数据根 / 资料库目录常量；其它模块不要自己拼。                                                                                                       |
| `atomicWrite`                | 写临时文件再 `rename` 的原子写；所有 JSON / 文本写盘走它。                                                                                                           |
| `withMetaLock`               | 进程内每视频 meta 写锁；字段级更新用 `updateMeta` / `patchMeta`（防 AI 写覆盖标签 / 复习状态）。**仅进程内**，无多进程锁。                                           |
| `verifyDepsBeforeRun: error` | `pnpm-workspace.yaml` 设置：运行前发现 node_modules 与 lockfile 不同步就报错；先 `pnpm install --frozen-lockfile`。                                                  |
| `preinstall` 守卫            | `scripts/check-pnpm.mjs`：npm / yarn 安装直接失败（只认 pnpm）。                                                                                                     |
| Conventional Commits         | 提交规范：`feat:` / `fix:` / `docs:` / `refactor:` / `test:` / `chore:` 等；发版 commit 为 `chore(release): vX.Y.Z`（bumpp 生成）。                                  |
| `restart-required`           | DSH 插件管理器对安装 / 升级的结果提示（`restartReason`：`no-hmr` / `package-moved`）：完全重启 DSH 后生效。                                                          |

## 9. 常见本地路径与文件

| 路径（默认在 `~/.dsh/vidglean/` 下）                                        | 是什么                                                    |
| --------------------------------------------------------------------------- | --------------------------------------------------------- |
| `settings.json`                                                             | 非敏感设置（schema 3）。                                  |
| `library/<id>/meta.json`                                                    | 视频元数据 / 索引。                                       |
| `library/<id>/transcript.json`                                              | 转写稿（source / language / duration / segments）。       |
| `library/<id>/summary.json` / `summary.md`                                  | AI 总结（JSON 与渲染 Markdown）。                         |
| `library/<id>/notes.json` / `notes.md`                                      | 知识点笔记（结构化与渲染版本）。                          |
| `library/<id>/cards.json` / `quiz.json` / `chat.json`                       | 闪卡 / 自测 / 追问记录。                                  |
| `library/<id>/video.mp4 / audio.m4a / cover.webp`                           | 媒体与封面（`keepMedia` 默认保留）。                      |
| `exports/<id>-<action>.json`                                                | 导出快照（job 的 resultRef）。                            |
| `exports/knowledge-pack-<时间>/`                                            | 知识包（manifest.json + videos/<id>/ + README.md）。      |
| `jobs/<id>.json`                                                            | 一次任务的记录（logs 最多 200 条，存盘保留最近 30 条）。  |
| `cache/<id>/*-chunks.json`                                                  | 分块结果缓存。                                            |
| `bin/yt-dlp` / `bin/yt-dlp.exe`                                             | 自动下载的 yt-dlp。                                       |
| `models/sherpa-onnx-whisper-<model>/` / `models/silero-vad/silero_vad.onnx` | Whisper 与 VAD 模型。                                     |
| `.yt-cookies-<pid>-<rand>.txt` / `.yt-cookies-*`                            | 临时 cookies（0600，用后删；崩溃残留 24h 后启动清理）。   |
| `.yt-test/`、`.qr-render.json`、`.yt-tmp-*`、`library/**/*.part`            | 临时产物；「清理临时文件」（`POST /storage/clean`）会清。 |

## 10. 相关文档

- [ARCHITECTURE.md](ARCHITECTURE.md) — 分层、模块职责、数据流、边界
- [SECURITY.md](SECURITY.md) — 威胁模型、凭据、路径、外部输入
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — 排错与错误码
- [CONTRIBUTING.md](CONTRIBUTING.md) — 开发、测试、提交规范
- [PERFORMANCE.md](PERFORMANCE.md) — 基准与预算
- [README.md](../README.md) — 安装与使用
