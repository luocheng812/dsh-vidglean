# VidGlean 观笺 — 深度使用指南

> 面向已经装好插件、想用顺手的读者。安装步骤见 [README](../README.md)；内部结构与模块职责见 [ARCHITECTURE](ARCHITECTURE.md)；本文只讲怎么用与排错。
>
> **文件定位**：这是仓库/发行包里的「深度使用指南」（README 文档地图指向它），**不是** DSH 插件详情页的 `meta.detail` 单图文档。`locale/*.json` 故意不声明 `meta.detail`，详情页回退到 `README.md`；根 `preview.svg` 是 README 头图的面板示意，同样不是官方单图详情规格里的预览图。

## 1. 一份视频的完整生命周期

1. 在面板顶部粘贴链接（B 站 / YouTube / 任意 yt-dlp 支持的站点）→「一键学习」；也可以让 Agent 调 `vidglean(action="learn", url=…)`。
2. `ingest` 先用站方字幕（json3 / vtt / srt），没有字幕才用本机 sherpa-onnx Whisper 转写；YouTube 与 generic 站点由 yt-dlp 取元数据与媒体。
3. 接着依次生成 summary → notes（章节 / 要点 / 概念 / 公式）→ cards → quiz；某一步失败不会丢掉前面已经成功的结果。
4. 产物写到 `~/.dsh/vidglean/library/<id>/`：`meta.json`、`transcript.json`、`summary.json`、`notes.json`、`cards.json`、`quiz.json`、`chat.json`、`notes.md` 与媒体文件。
5. 之后可在面板里复习、追问、打标签、加合辑，或导出 Markdown / SRT / 知识包。

## 2. 面板怎么逛

| 区域       | 能做什么                                                                        | 关键入口                                        |
| ---------- | ------------------------------------------------------------------------------- | ----------------------------------------------- |
| 知识库首页 | 统计瓦片、今日到期复习清单、概念索引、最近更新                                  | 没有选中视频时的默认视图                        |
| 资料库     | 按平台 / 标签 / 合辑 / 复习状态筛选，搜正文，打开单条视频                       | 左侧栏                                          |
| 学习视图   | 总结、笔记、思维导图、闪卡、自测、问答、逐字稿                                  | 选中视频后的 tabs                               |
| 复习       | 今日到期 / 逾期队列；三档评分「忘了 / 模糊 / 记住了」                           | 「知识库首页 → 今日复习」，或在学习视图的复习区 |
| 知识库问答 | 跨视频检索并回答，带 `[#编号 mm:ss]` 引用                                       | 「知识库 → 全库问答」                           |
| 设置       | B 站登录、YouTube 代理 / 画质 / 浏览器 cookie、转写模型、逐站点覆盖、存储与导入 | 顶栏「设置」                                    |

## 3. 学习产物与导出

- **Markdown 笔记**：学习视图的「导出 Markdown」写出 `notes.md`；`vidglean(action="export", id="…")` 同效。
- **SRT 逐字稿**：学习视图「导出 SRT」或 `vidglean(action="export", id="…", format="srt")` 写出 `transcript.srt`（`HH:MM:SS,mmm` 时间码；没有逐字稿会明确报错）。
- **知识包**：`pack` 导出到 `~/.dsh/vidglean/exports/knowledge-pack-<时间>/`，包含 `manifest.json` 与 `videos/<id>/` 下的派生知识；`includeTranscript` / `includeChat` 默认关闭。可用 `ids` 只打包指定视频。
- **导入知识包**：`import-pack` 或设置 → 存储里的「导入知识包」。三种模式：

| 模式                         | 行为                                                                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `skip`（默认、兼容旧客户端） | 本地已有同 id 视频就跳过，计入 `skipped`                                                                                                                                                 |
| `merge`                      | 同 id 视频的 cards（按 q+a）、quiz（按 q）、chat（按 q+at）去重合并；notes 章节按 (start,title)、概念按 term、公式按 name、tips / takeaways 按字符串合并；冲突保留本地并计入 `conflicts` |
| `replace`                    | 旧 `overwrite: true` 语义：用包内产物整体覆盖                                                                                                                                            |

连续 merge 同一个包两次不会产生重复条目；`result.merged` 列出本次合并过的视频。`result.conflicts` 每项 `{id, field, local?, incoming?}`：`local` 是保留的本地值、`incoming` 是未采用的包内值（单行、≤160 字的紧凑预览）；notes 的条目冲突按具体列表记 `notes.chapters` / `notes.concepts` / `notes.formulas` / `notes.tips` / `notes.takeaways`，条目多的列表每一条冲突各一行，cards/quiz/chat 每个字段记一行。merge 只合并同 id 视频的产物，不是跨设备自动同步。

## 4. 复习：SM-2 间隔重复

- 每次给三档评分：忘了（q=1）、模糊（q=3）、记住了（q=5）。`POST /video-review` 的 `grade` 也接受 0–5 的数字。
- 评分后写回 `meta.review`：`ease`（默认 2.5，夹在 1.3–2.5）、`intervalDays`（上限 365）、`reps`、`dueAt`、`lapses` 与累计 `count`。
- 记不住 → `reps=0`、间隔重置为 1 天；记得住 → 第一次 1 天、第二次 6 天、之后按 `round(旧间隔 × ease)` 增长；间隔 ≥ 30 天进入 `mastered`。
- 不传 `grade` 的旧调用仍有效：按 state 映射到 1 / 7 / 30 天（`new` 为立刻到期）。
- 知识库首页的队列按 `dueAt` 排序：已到期在前，再按 ease、卡片数；统计里有 `dueToday` 与 `overdue`，接口还会返回 `nextDueAt`。没有 `dueAt` 的旧数据沿用原来的启发式排序。
- 每次被接受的复习还向 `~/.dsh/vidglean/reviews.jsonl` 追加一行 `{at,id,state,grade}`（grade 是归一后的 0–5 或 `null`）；首页统计有 `reviewsToday` / `reviewsLast7Days`，并返回近 14 个本地自然日的 `reviewHistory:[{date,count}]`（没有记录的日子为 0），首页 hero 用细条和徽标展示。历史是追加日志、删除视频不改写，不是连续打卡或掌握度分析；日志损坏的行会被跳过。

## 5. 合辑：主题树

- 合辑值支持 `父/子` 路径，例如 `AI/检索`、`AI/检索/向量`；输入时首尾空格、空段与开头的 `#` 会被归一。
- 用合辑筛选 `AI` 会同时命中 `AI` 本身与其子树 `AI/检索`、`AI/检索/向量`，但不会命中 `AI 历史`。侧栏和知识库的合辑下拉按顶级合辑分组（`optgroup`）。
- 这个语义同时作用于 `search`、知识库 scored 搜索、hybrid / 向量检索与知识库首页筛选。

## 6. 逐站点设置与凭据

- 设置 → YouTube → 「其他站点（generic / yt-dlp）」有全局 `genericProxy` 与 `genericMaxHeight`，下方是逐站点覆盖：填 host（如 `vimeo.com`）、代理、画质后点「添加站点」。
- 匹配规则：先精确 host，再逐级父域（`player.vimeo.com` 会命中 `vimeo.com`）；某字段没设就回退到「其他站点」的全局值，再回退到 YouTube 代理或自动探测。YouTube 与 B 站不受这些覆盖影响。
- 逐站点 cookies 通过 `POST /site-cookies`（`{host, content}`，`clear: true` 或空 content 清除）写入 DSH 凭据库的 `dsh-vidglean/site-cookies` 记录，按 host 存 Netscape cookies 文本。只有 generic 且 host 命中 `perSite` 才会把这些 cookies 交给 yt-dlp；YouTube 的 cookies 仍是全局一份。
- 设置页也可以直接编辑 `perSite` 对象；非法 host、非白名单画质或格式错误的代理会被 `POST /settings` 以 400 拒绝。

## 7. 常用操作速查（Agent / HTTP）

| 场景          | 工具调用                                              | HTTP                                             |
| ------------- | ----------------------------------------------------- | ------------------------------------------------ |
| 一条龙学习    | `vidglean(action="learn", url=…)`                     | `POST /jobs {action:"learn", url}`               |
| 仅转写        | `vidglean(action="ingest", url=…)`                    | `POST /jobs {action:"ingest", url}`              |
| 追问单条      | `vidglean(action="ask", id=…, question=…)`            | `POST /jobs {action:"ask", id, question}`        |
| 全库问答      | `vidglean(action="ask-all", question=…)`              | `POST /ask-all` 或 `POST /jobs`                  |
| 搜正文        | `vidglean(action="search", query=…)`                  | `GET /search?q=…`                                |
| 改标签 / 合辑 | `vidglean(action="tag", id=…, tags=…, collections=…)` | `POST /video-tags`                               |
| 复习评分      | `POST /video-review {id, grade:"good"}`               | 同左                                             |
| 导出 SRT      | `export … format="srt"`                               | `POST /jobs {action:"export", id, format:"srt"}` |
| 导入知识包    | `import-pack dir=… mode=merge`                        | `POST /knowledge-pack-import {dir, mode}`        |

`POST /jobs` 返回 job id，轮询 `GET /job?id=…` 看进度与结果；`POST /jobs/cancel` 取消。重启后面板会自动接回仍在运行的 job。

## 8. 数据目录与备份

- 唯一数据根：`~/.dsh/vidglean/`（`settings.json`、`library/<id>/`、`cache/`、`exports/`、`bin/`、`models/`）。
- 备份时整目录复制即可；敏感信息（B 站 SESSDATA、YouTube cookies、逐站点 cookies）在 DSH 凭据库，不在 `settings.json` 里。
- `meta.json` 是每条的索引；`transcript.json` 原始逐字稿可能很大，想瘦身可只导出知识包再删除对应视频。

## 9. 常见故障

| 现象                        | 先检查                                              | 处理                                                                                       |
| --------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 生成 0 结果 / 无模型        | `GET /status` 的 `env`、`vidglean(action="doctor")` | 在设置里选 provider / model；确认 DSH 模型路由可用                                         |
| yt-dlp 不可用               | `GET /status` 的 yt-dlp 状态                        | 等首次自动下载，或设 `VIDGLEAN_YTDLP_BIN` 指向已有二进制                                   |
| YouTube 要求登录 / bot 检查 | YouTube 登录态是否已配置                            | 设置 → YouTube → 「用 Chrome 登录 YouTube」，或导入 cookies.txt / 从浏览器读取             |
| generic 站点下载失败        | 是否有反爬或地区限制                                | 设置逐站点代理；需要登录的站点在 perSite 中配置该 host 后再用 `/site-cookies` 写入 cookies |
| 转写很慢或失败              | FFmpeg 与 Whisper 模型是否就绪                      | 设 `VIDGLEAN_FFMPEG`；首次模型下载需要网络（约 360 MB）                                    |
| 中文界面有英文              | 语言设置                                            | 设置里切换语言；i18n 键 zh/en 一致                                                         |
| 任务冲突                    | job 是否仍在运行                                    | 等当前 job 结束；读 `GET /job` 的日志                                                      |

更细的故障库见 [TROUBLESHOOTING](TROUBLESHOOTING.md)；安全边界与凭据处理见 [SECURITY](SECURITY.md)；性能数字见 [PERFORMANCE](PERFORMANCE.md)。
