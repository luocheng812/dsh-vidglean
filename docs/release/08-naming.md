# 08 · 命名与品牌：从 dsh-bili-study 到 dsh-vidglean

> task-11 · brand-namer · 2026-12-20 17:46（Asia/Shanghai）
> 范围：只读源码 / 数据 / 资料与公开网络查询；**未修改任何产品代码、配置或数据**。本文是改名决策与执行清单，执行由 lead 负责。

## 0. 结论（先看这里）

| 项 | 决定 |
|---|---|
| **新 npm 包名 / 仓库目录名** | **`dsh-vidglean`** |
| **英文产品名** | **VidGlean**（读音 /vɪdˈɡliːn/，video + glean） |
| **中文显示名** | **观笺**（看视频时留下的笺注；也可写作「VidGlean · 观笺」） |
| 一句话定位 | 把看过的视频变成可检索、可复习的知识（跨平台 · 本地优先 · 时间戳可回看） |
| 备选 | `dsh-vidnook` / VidNook / 片隅（见 §2） |
| 工具名 | **保留 `video_study`**（本身已平台中立，改它零收益）；`bilibili_study` 继续作旧别名，0.5.x 保持可用 |
| 数据目录 | **0.5.0 不搬数据**：继续用 `~/.dsh/bili-study`（或 `BILI_STUDY_HOME`），新名只作首选并回退旧目录；可选迁移放 0.6 |
| 改不改 API 前缀 | 改为 `/api/vidglean`，并**临时双注册** `/api/bili-study` 一个 minor 版本（见 §5）；若双注册有风险，0.5.0 先保留旧前缀不动 |

**为什么叫 VidGlean**：
- `glean` = 一点一点拾取（拾穗）；视频里的字幕、要点、概念被「拾」下来，落成一页可回看的笺注，和中文名「观笺」互相扣题。
- 平台中立：名字里没有 bili / bilibili / youtube；B 站只是 `platform=bilibili` 的一种适配器（`lib/platforms.js`）。
- 短、可拼读、可检索：`dsh-vidglean` 全小写、双音节词根，插件市场按 `vidglean` / `video knowledge` 都能搜到；不和现有 `dsh-video-study`、`dsh-vidnote` 撞语义。
- 保留了 DSH 生态的 `dsh-` 前缀约定（观察到的社区插件几乎都带），装好后 `dsh plugin add dsh-vidglean` 一眼可认。

**为什么必须改名（证据，2026-12-20 查）**：
- `npm view dsh-bili-study` → **已被占用**：`dsh-bili-study@1.0.0`，作者 ijerrywong，描述「B 站学习台 · DeepSeek Harness 面板插件…」，repo `github.com/ijerrywong/bili-study-plugin`，last modified 2026-11-07。与我们是两个不同插件，**不可发布同名包**。
- GitHub 搜索还发现 `jin-ni/dsh-bili-study`（另一个同名仓库；其包名已改 `dsh-bili-learn`，但仓库名仍占着），说明旧名在 GitHub 也已撞车。
- 旧名把「bili」写进包名、面板名、API、数据目录、环境变量 —— 平台一扩展（本轮已加 generic / yt-dlp 兜底），名字就和事实不符；用户「感觉怪怪的」是准确的。
- 近名也已占：`dsh-vidnote@0.4.5`（paperk1te，vid2note，B站）、`dsh-video-study@0.9.3`（shinonomememe，YouTube/B站→讲义）、`dsh-playbook@0.0.1`、`dsh-rewind@0.11.12`；生态里还可见 `dsh-video-learning`、`dsh-vidlens`、`dsh-video-kit`、`dsh-video-to-knowledge`、`dsh-watch-notes`、`dsh-study` 等。**不要**用 `dsh-vidnote`、`dsh-video-study`、`dsh-video-notes`、`dsh-video-learning`、`dsh-vidstudy` 这类近名（`dsh-vidnotes` npm 虽 404，但语义太泛、和已占的 vidnote/video-study 难区分）。

## 1. 核验方法与口径

| 项 | 方法 | 时点 |
|---|---|---|
| npm 占用 | `npm view <name> name version description repository.url maintainers --json`；另对 70+ 候选逐个 `GET https://registry.npmjs.org/<name>`，**HTTP 404 = 未见同名包**（不等于可注册，npm 先到先得，要在定名后尽快发布） | 2026-12-20 17:20–17:44 +08 |
| GitHub 占用 | `github.com/<name>` 与 `github.com/dsh-<name>` 网页 HTTP 状态 + GitHub Search API（后期限流，改网页）；`web_search` 补搜 | 同日 |
| 域名 | RDAP：`.com` 用 `rdap.verisign.com/com/v1/domain/<d>`、`.net` 用 verisign；200=已注册、404=未注册；多个 `.app` 的 RDAP 端点报错，**未能核验** | 同日 |
| 商标 / 产品冲突 | `web_search` 粗查（阿里云商标 `tm.aliyun.com`、天眼查、应用商店、GitHub、产品站）。**不是正式商标检索**，未查 CNIPA 官方库；商用前须做第 9 / 42 类正式检索 | 同日 |
| 源码影响面 | 自己写 node 脚本统计 `lib/ client/ py/ locale/ package.json cordis.patch.yml README.md` 与 `docs/` 中的字符串命中；读 `~/.dsh/profiles/desktop/package.json`、`~/.dsh/bili-study` 实况 | 同日 17:35–17:42（**行号时点，队友后续改动后以 grep 为准**） |

## 2. 候选名（5 个，按推荐度排序）

| # | npm 包名 | 英文 / 中文显示名 | 含义与调性 | npm | GitHub | 域名（RDAP） | 公开冲突粗查 | 评价 |
|---|---|---|---|---|---|---|---|---|
| **1 ★推荐** | `dsh-vidglean` | **VidGlean** / **观笺** | video + glean（拾取）；把视频里值得留的「拾」成笺注 | **404 未见**（`npm view` E404；无未发布草稿可见） | `dsh-vidglean` 404、`vidglean` 404 | `vidglean.com` **已注册**（2025-07-06，Spaceship）；`vidglean.ai`、`vidglean.app` 404 未注册；`vidglean.com` 抓取超时、搜索无该站内容（像停放/未上线） | 无同名软件产品/视频笔记插件；「Glean」是知名企业搜索品牌，作为复合词 `VidGlean` 不撞产品，但商业上需查商标 | 干净、短、可读、平台中立；唯一扣分是 .com 被占（DSH 插件不需要域名，可后补 `.ai/.app`） |
| 2 备选 | `dsh-vidnook` | VidNook / 片隅 | video + nook（安静角落）；你的视频知识小隅 | 404 未见 | `dsh-vidnook` 404、`vidnook` 404 | `vidnook.com` 已注册（2026-03-17）；`vidnook.ai` 404 | 有旧款联盟营销工具同名 **VidNook**（marketingonline.com 文章）；`vidnook.in` 为另一站点（Scamadviser 收录） | 好念、好写；同名旧营销工具会污染搜索、观感偏「杂」；中文「片隅」较小众 |
| 3 | `dsh-vidtrail` | VidTrail / 观迹 | 看过的视频留下一条「知识足迹」 | 404 未见 | `dsh-vidtrail` 404，但 **`github.com/vidtrail` 已存在**（同名用户） | `vidtrail.com` 已注册（2026-06-17） | 学术论文 **VideoTrail / VidTrail**（视频浏览）；英国有 **VIDTRAIL LTD** | 语义好；GitHub 用户名与学术名撞、搜索不干净；中文「观迹」有已注册的 42 类商标（2019） |
| 4 | `dsh-vidatlas` | VidAtlas / 片图 | 视频知识地图/图集 | 404 未见 | `dsh-vidatlas` 404、`vidatlas` 404 | `vidatlas.com` 已注册（2004，很老） | **VidAtlas 是论文基准数据集**（ARC-Chapter, arXiv 2511.14349） | 读书笔记调性强，但学术搜名冲突重；「atlas」偏离「学习/复习」 |
| 5 | `dsh-vidink` | VidInk / 墨影 | 在视频上「落墨」记笔记 | 404 未见 | `dsh-vidink` 404、`vidink` 404 | `vidink.com` 已注册（Scamadviser 有收录，站点内容不明） | 无同名 DSH 插件；无明确软件产品 | 「ink」只抓住笔记这一层，弱化了转写/闪卡/自测/知识库；域名已被占 |

> 顺带排除的：`dsh-vidnest`（GitHub `vidnest` 已存在；应用商店有 Vidnest 下载器）、`dsh-vidmemo`（`github.com/vidmemo` 已存在）、`dsh-vidjournal`（App Store 有同名视频日记 App）、`dsh-watchbook`（Chrome 扩展 Watchbook：时间戳笔记）、`dsh-notereel`（ocean 无冲突但 `reelnest` 已存在）、`dsh-vidkeep`（iOS 同名视频下载 App）、`dsh-vidfield` / `dsh-vidgist`（同名 GitHub 用户）、`dsh-vidshelf`（Mac App VidShelf）、`dsh-vidfolio`（韩国视频制作平台）、`dsh-vidlore`（Vidlore 学习扩展）；中文名「帧知」已被 iOS App **FrameSense 帧知**（本地抽帧 OCR 笔记，功能高度相近）占用，「拾知」「影笺」「影拾」「知迹」「影记」「片语」「影巢」「观萃」也都有在用的产品/商标，**不要选**。`dsh-video-notes` / `dsh-vidnotes` / `dsh-vidstudy` / `dsh-videokb` npm 未见占用但未做完整 GitHub 核验，且与已占的 `dsh-video-study`、`dsh-vidnote` 过近，不推荐。

### 2.1 英文/中文配对说明
- **英文品牌 = VidGlean**（首字母大写；npm 全小写 `dsh-vidglean`）；**中文显示 = 观笺**。
- 中文大小写/排布：面板/页面标题用「**观笺**」，副标题或 about 区用「观笺 · VidGlean v0.5.0」。README 主标题：`VidGlean（观笺）· 视频学习与知识库 · v0.5.0`。
- 英文文案标题：`VidGlean`（去掉旧 `Video Study`、`dsh-bili-study` 字样）。
- 命名规则（写进品牌规范，避免下一轮再改）：**品牌名不带平台名**；平台只作为数据源标签出现在 UI（`lib/platforms.js` 的 `PLATFORM_LABELS`：B站 / YouTube / 其他站点）；新平台接入只改适配器，不改品牌。
- 一句话 slogan：「**看过的视频，别再忘记。**」（英文：*Turn what you watch into what you keep.*）
- 视觉：现有 icon 为 B 站粉 `#FB7299` + 播放三角（`icon.svg`，48×48）；建议 0.5.0 换成品牌主色（如靛蓝 `#5B6CFF` / 墨绿 `#1F7A6B` 二选一），**去掉 B 站粉与「小电视天线」的联想**；CSS 里的 `#FB7299/#b81d5a` 换色是可选优化，不是改名必做项。

## 3. 改名影响面（逐项，带源码位置）

行号是 2026-12-20 17:42 读到的版本；队友正在改代码，执行时请直接 grep，不要照抄行号。

### 3.1 代码 / 清单里必须改的（核心身份）

| 项 | 现值（位置） | 新值 | 备注 |
|---|---|---|---|
| 包名 | `package.json:2` `"name": "dsh-bili-study"` | `dsh-vidglean` | **必改**（npm 已被占）；顺带 `description` 去掉 B 站限定、`keywords` 加 `video-learning` `knowledge` `youtube` `bilibili`（保留可检索） |
| bundle patch | `cordis.patch.yml:2-3` `id: dsh-bili-study` / `name: dsh-bili-study` | 两行都 `dsh-vidglean` | `id` 是插件身份；**改后 profile 里旧 id 与旧 link 必须同步**（见 §3.3），否则会同时加载两份或加载失败 |
| 宿主导出名 | `lib/index.js:16` `export const name = 'dsh-bili-study'` | `'dsh-vidglean'` | 与包名 / patch id 保持一致 |
| 客户端模块 id | `client/client.js:3` `id: 'dsh-bili-study'`（`window.__ModuleLoader__.load`） | `'dsh-vidglean'` | 必须与包名/组件注册匹配 |
| 面板 ID | `client/client.js:9` `PANEL_ID = 'dsh-bili-study'` | `'dsh-vidglean'` | 同时用于 `sidebar.panellist` 的 `id`、`main` 的 `key`、样式注入 effect 名（`:1031`） |
| 样式注入属性 | `client/client.js:1027` `data-dsh-bili-study` | `data-dsh-vidglean` | 纯内部，低风险 |
| 宿主 effect 名 | `lib/index.js:675, 683, 686` `'dsh-bili-study: tools'` / `': http api'` / `': init'` | `'dsh-vidglean: …'` | 仅日志/调试名 |
| 系统提示词 / 错误文案 | `lib/index.js:376`「视频学习助手出错」、`:289` 描述开头「多平台视频学习助手…」 | 「观笺出错」「观笺（VidGlean）…」 | 工具 description 保留平台中立 |
| 面板标题 / 关于卡 | `client/client.js:919`（`h1`）、`:867`（关于行 `'视频学习助手 dsh-bili-study v…'`）、`:1036`（侧边栏 label） | 「观笺」/ `观笺 · VidGlean v…` / label「观笺」 | 三处要一起改，否则侧边栏和页面标题不一致 |
| locale 元数据 | `locale/zh.json:3` `title: "视频学习助手"`、`en.json:3` `title: "Video Study"` | `观笺` / `VidGlean` | `description` 可保留能力说明，去掉「B站 / YouTube」开头定调（改为「B 站、YouTube 等 1000+ 站点」或「多平台」） |
| Python UA | `py/transcribe.py:17` `User-Agent: dsh-bili-study` | `vidglean` 或 `dsh-vidglean` | 只是下载模型时的 UA |
| 知识包 manifest | `lib/knowledge.js:65` `schema: 'dsh-bili-study/knowledge-pack@1'`；`:90` README「由 dsh-bili-study 导出」 | **schema 串先保留**（互操作 ID，已有包/读取方按它认）；README 文案改「由 VidGlean（观笺）导出」 | 若要换 `vidglean/knowledge-pack@2`，放 0.6 并让读取端两个都认 |
| 文档 / 注释 | `README.md`、`docs/DETAIL.md`、`docs/CAPABILITY-SUMMARY.md`、`docs/PROVENANCE.md`、`docs/design/*`、`docs/knowledge/*` 大量旧名 | 新名；历史文档可只改标题+加「曾用名」注 | 统计：`dsh-bili-study` 代码 24 次/11 文件、docs 53 次/10 文件；`bili-study` 代码 52 次/12 文件、docs 177 次/11 文件（含本文件写入前的快照） |

### 3.2 需要取舍的（建议 0.5.0 这样处理）

| 项 | 现值（位置） | 0.5.0 建议 | 理由 |
|---|---|---|---|
| **工具名** | `video_study`（`lib/index.js:287`）+ 旧别名 `bilibili_study`（`:380`） | **两个都不改**，不改名 | `video_study` 已平台中立；改工具名会打断所有既有会话/提示词/文档，收益为零。旧别名继续保留（已有先例：0.2.0 的 `bilibili_study`） |
| 新工具别名（可选） | — | **不加** `vidglean_*` 之类 | 多一个同参工具只会增加模型选择成本；如将来真要改工具名，再以「新名 + `video_study` 旧别名」过渡 |
| HTTP API 前缀 | `lib/index.js:25` `API_PREFIX = '/api/bili-study'`；`client/client.js:10` `API = 'api/bili-study'`；`:681` `webServer.register({kind:'prefix', path})` | 改为 `/api/vidglean`；**同一 handler 额外注册 `/api/bili-study` 旧前缀**一个 minor（0.5.x），0.6 再删旧前缀 | 面板与宿主同改即可自洽；双注册成本很小，保护任何写死旧地址的脚本/书签。若 `webServer` 不允许同 handler 注册两次或注册顺序有副作用 → **0.5.0 先不动前缀**，在 CHANGELOG 标注 |
| 数据目录默认 | `lib/store.js:6` `DATA_ROOT = BILI_STUDY_HOME \|\| DSH_HOME/bili-study`；`lib/pipeline.js:21,31`、`py/transcribe.py:43` 硬编码 `~/.dsh/bili-study/{venv,bin,models}`；`lib/index.js:249` layout 文案；`client/client.js:816-817,842-847` 存储说明 | **0.5.0 不搬数据**；解析顺序见 §4.2 第 1 条 | 本机 `~/.dsh/bili-study` 实测约 795 MiB / 3800+ 文件，其中 `models`≈486 MB、`venv`≈284 MB；搬目录有中断/权限/venv 绝对路径风险，改 100 行代码换不来用户价值 |
| 环境变量 | `BILI_STUDY_HOME`（`store.js:6`、`index.js:247`）、`BILI_STUDY_PYTHON` / `BILI_STUDY_FFMPEG`（`pipeline.js:16,28`）、`BILI_STUDY_YTDLP_NO_CHECK_CERTIFICATES`（`py/ytdlp_helper.py:12`） | 新增 `VIDGLEAN_HOME` / `VIDGLEAN_PYTHON` / `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES`，**旧变量继续读**（新优先 → 旧回退） | 兼容既有本机部署；`/status.envOverride` 要能报告两种来源 |
| LLM `sessionId` 前缀 | `lib/index.js:110,122,135,147,157` `'bili-study-' + id`；`lib/analyze.js:5` `PANEL_SESSION = 'dsh-bili-study'` | 可改 `'vidglean-' + id` / `'dsh-vidglean'` | 只是给 `ctx.llm.stream` 的调用归属标签，不落用户数据；建议顺手改，低风险 |
| CSS 前缀 `.bs-`（141 处，`client/client.js`） | 全文件 | **不改** | 纯内部样式命名；改 140 处零收益、易引入错类 |
| 设置文件字段 | `settings.json` 内 `bili` / `youtube` / `transcribe` / `provider` / `model`（schema 2，`lib/index.js` settings 段） | **不改** | 字段是数据 schema，不是品牌；改了就要迁移 |
| 数据实体字段 | `meta.platform` 值 `bilibili` / `youtube` / `generic`；本地 id 如 `BV1JHJD6fEU8-p1`、`yt-dQw4w9WgXcQ` | **不改** | 已有库 2 条数据；id 是稳定主键 |
| 知识包 / 共享包文件名 | 代码当前是 `exports/knowledge-pack-<stamp>/`（`knowledge.js:63`）；文档里提过 `bili-study-pack-*` / `bili-study-share-*`（尚未实现/设计中） | 已实现的目录名不动；未来若实现 zip，用 `vidglean-pack-*` / `vidglean-share-*` | 不破坏已导出目录 |
| 图标 | `icon.svg`（B 站粉 + 小电视天线） | 换中性色 + 保留播放/笺注意象 | 品牌一致性；不改也能发版 |
| 发布物名 | 工作区根 `dsh-bili-study-0.4.0.zip`（311,059 B，17:16 生成，不在 repo 内） | 重新打包为 `dsh-vidglean-0.5.0.zip`（或 npm 发布） | 旧 zip 留在原地作历史，不要混用 |

### 3.3 仓库外：DSH profile / 本机状态（最容易漏）

| 位置 | 现状（实测） | 改名动作 |
|---|---|---|
| `~/.dsh/profiles/desktop/package.json` | `dependencies` 有 `"dsh-bili-study": "link:C:/Users/<user>/Documents/deepseek-harness/default-workspace/dsh-bili-study"`（第 11 行）；`dsh.profile.bundles` 里有 `"dsh-bili-study"`（第 39 行） | 键改成 `dsh-vidglean`、值指向新目录；bundles 里也换成 `dsh-vidglean`；**先备份 package.json 与 pnpm-lock.yaml**（profile 下已有多个 `.bak-*` 惯例） |
| `~/.dsh/profiles/desktop/node_modules/dsh-bili-study` | 指向工作区 `dsh-bili-study` 的链接（`link:` 安装产物） | 重新 `dsh plugin --profile desktop add <新目录>` 或手动更新 link；旧链接删掉（确认 profile 的 dependencies 已无旧名再删） |
| `~/.dsh/profiles/desktop/pnpm-lock.yaml` | 含旧名条目 | 让包管理器重新生成（重新 add）而不是手改 |
| DSH 插件管理状态（`~/.dsh/storages`、`created-plugins` 等） | 未发现 `bili-study` 键（grep 无命中）；**若 `plugin_manager` 里有老记录，按新名 toggle 一次即可** | 无需数据迁移 |
| DSH 会话历史 | 既有会话里的工具调用记录是旧工具名 `video_study`/`bilibili_study`（**没改**）；面板会话 | 不用迁移（工具名保留） |
| 用户级 skill | `~/.dsh/skills/bili-study-library` 实测**不存在** | 若将来生成，用 `vidglean-library` |
| 工作区目录 | `C:/Users/<user>/Documents/deepseek-harness/default-workspace/dsh-bili-study` | 改名 `dsh-vidglean`（建议先 `git init` + 首提交，再 `git mv`；否则用资源管理器改名并确认无进程占用） |

### 3.4 用户数据里指向旧路径的绝对路径（迁移要注意）

- `~/.dsh/bili-study/library/BV1JHJD6fEU8-p1/meta.json` 的 `files` 实测是**绝对路径**（`C:\Users\<user>\.dsh\bili-study\library\...\audio.m4a` 等），`cover` 是 B 站外链。**不搬目录 → 零影响**；若将来搬目录，必须同时改写 `meta.files`（以及检查其它绝对路径），不能只改 `DATA_ROOT`。
- `~/.dsh/bili-study/venv/pyvenv.cfg` 的 `home` 指向 uv 的 Python（`C:\Users\<user>\AppData\Local\uv\python\...`），venv 内部脚本含绝对路径 —— 搬目录后 venv 可能失效，建议重装或保留旧 venv 路径。
- `settings.json`（schema 2，键 `schema,bili,youtube,transcribe,provider,model`）不含品牌路径；`youtubeCookies` 若配置为外部路径，搬家不影响。
- 实测 `settings.json` 当前 `youtubeCookies` 为空；`models/` 是 `faster-whisper-small`（486 MB），`venv/` 约 284 MB。

## 4. 迁移策略（兼容优先，零数据迁移）

### 4.1 版本节奏

| 版本 | 内容 |
|---|---|
| **0.5.0（本次改名的那个版本）** | 身份全改新名（§3.1）；工具名不变；数据目录默认仍可读到旧数据；API 前缀新名 + 旧前缀临时兼容；补 `CHANGELOG` 的「改名 / BREAKING / 兼容」说明；**数据不做任何搬动** |
| 0.5.x（可选补丁） | 修改名漏网；文档快照；旧前缀保留 |
| 0.6（可选，单独立项） | 数据目录迁移工具：显式「迁移」按钮或命令，复制（不移动）`library/` 与 `exports/`、重写 `meta.files` 绝对路径、校验条数/哈希后再切换；模型与 venv 不自动搬，提示重装；旧目录保留一个版本 |

### 4.2 0.5.0 要写的具体兼容逻辑（按优先级）

1. **数据根解析（`lib/store.js:6`）**：
   `VIDGLEAN_HOME` → `BILI_STUDY_HOME`（旧，仍认）→ 若 `<DSH_HOME>/vidglean` 存在则用它 → 若 `<DSH_HOME>/bili-study` 存在则用它（**本机命中这条**，改完直接见老库）→ 否则默认 `<DSH_HOME>/vidglean`（新装用户用新名）。
   同时把 `lib/pipeline.js:21,31` 与 `py/transcribe.py:43` 里**硬编码的 `~/.dsh/bili-study`** 改成基于 `DATA_ROOT` 的候选（保留旧路径作为最后回退）。
2. **环境变量**：新名优先、旧名回退，例如 `VIDGLEAN_HOME || BILI_STUDY_HOME`；`/status.envOverride` 报告哪一个生效（如 `envOverride: Boolean(VIDGLEAN_HOME || BILI_STUDY_HOME)`，可加 `envVar: 'VIDGLEAN_HOME'|'BILI_STUDY_HOME'`）。
3. **旧前缀**：`/api/bili-study/*` 至少 0.5.x 内继续可用；client 用新前缀。
4. **工具**：`video_study` 主名 + `bilibili_study` 旧别名都不变；工具描述里的「旧名 bilibili_study 仍然可用」保留。
5. **profile**：先备份；只装新名（旧 link 与旧 bundle 条目删掉），**避免新旧同时加载**（两个 `sidebar.panellist` 同 order 会重复面板；两个插件同开 `/api/bili-study` 会争抢路由）。
6. **回滚**：如果发布前出问题，把目录、`package.json`（profile）、cordis patch 还原到改名前的备份即可；数据目录从未动过，所以回滚是安全的。

### 4.3 回退与验证清单（改名完成后逐项过）

- [ ] `grep -rn "dsh-bili-study\|bili-study" dsh-vidglean/{lib,client,py,locale,package.json,cordis.patch.yml,README.md}` 只剩**有意保留**的：旧环境变量读取、旧 API 前缀兼容、旧数据目录回退、知识包 schema 串、历史文档「曾用名」注、旧别名 `bilibili_study` 说明。
- [ ] `node -e "import('./lib/index.js').then(m=>console.log(m.name, m.VERSION))"` → `dsh-vidglean 0.5.0`（或当前版本）；`npm pack --dry-run` 的包名/文件名正确。
- [ ] DSH 重启后：侧边栏**只有一个**「观笺」面板；面板标题/关于卡/版本号一致；设置 → 存储显示真实 `dataRoot`（本机应仍是 `C:\Users\<user>\.dsh\bili-study`，不要显示成空的 `vidglean`）。
- [ ] `video_study action=list` 仍能看到旧库 2 条（B 站 `BV1JHJD6fEU8-p1` + YouTube `yt-dQw4w9WgXcQ`）；`show`/`search` 正常；`bilibili_study` 别名仍可调。
- [ ] `GET /api/vidglean/status` 200；`GET /api/bili-study/status` 在兼容期内也仍可用。
- [ ] 新建 `~/.dsh/vidglean` 不存在也能自愈（`ensureRoot` 创建）；`BILI_STUDY_HOME` 指向别的目录时仍生效；`VIDGLEAN_HOME` 设置后优先。
- [ ] 旧 `~/.dsh/bili-study` 目录**未改名、未删除**；`dsh-bili-study-0.4.0.zip` 旧包不在新仓库里。
- [ ] profile `package.json` 只出现 `dsh-vidglean`；`node_modules` 指向新目录。

## 5. 改名执行顺序（lead 直接照做）

1. **备份**：`dsh-bili-study` 目录（或先 `git init` + 提交，已有 `.git` 与 `.gitignore`/`LICENSE` 由 task-10 准备）；`~/.dsh/profiles/desktop/package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`。
2. **改目录**：`dsh-bili-study` → `dsh-vidglean`（工作区根）。
3. **改身份**：`package.json.name`；`cordis.patch.yml` 的 `id`+`name`；`lib/index.js:16 export const name`；`client/client.js:3` 模块 id、`:9 PANEL_ID`；顺手改 effect 名与 `data-dsh-*`。
4. **改显示**：`client/client.js:919 / :867 / :1036`；`locale/zh.json`、`locale/en.json`；`lib/index.js:376` 错误前缀与 `:289` 工具描述开头；`icon.svg` 换品牌色（可选）。
5. **改兼容层**：`store.js` 数据根顺序；`pipeline.js` 与 `transcribe.py` 硬编码路径；环境变量新旧回退；API 前缀 + 旧前缀双注册（若双注册不可行则 0.5.0 暂不动前缀）。
6. **改元数据/文档**：`README.md` 标题与安装命令、`docs/DETAIL.md`、`docs/CAPABILITY-SUMMARY.md`、`docs/PROVENANCE.md`（加「曾用名 dsh-bili-study」）、`CHANGELOG.md`、`keywords`；本文件 `08-naming.md` 保留作为决策记录。
7. **重装/重链**：更新 profile `package.json`（dependencies 键 + bundles + link 路径）→ 让 link 生成新 `node_modules/dsh-vidglean` → 删旧链接/旧 bundle → 重启 DSH 或 toggle。
8. **验证与发布**：按 §4.3；`npm pack --dry-run` 确认无 `settings.json`/cookies/venv/models；新 zip 命名 `dsh-vidglean-0.5.0.zip`；尽快发布 npm 占住 `dsh-vidglean` 名字（先到先得）。

## 6. 遗留风险与后续动作

- **npm 名未注册就还不算锁定**：`dsh-vidglean` 当前 HTTP 404 只代表「此刻没人发布」，**建议定名当天发布 0.5.0 占位**（0.5.0 需先过 task-10 发布门禁）。
- **商标未正式检索**：「Glean」为美国 Glean Technologies 的企业搜索品牌；`VidGlean` 是复合词但仍建议在商用/上架收费前做 CNIPA 第 9 类（可下载软件）与第 42 类（SaaS/软件服务）检索。`vidglean.com` 已注册但未见活动站点（抓取超时），不要假设能买到；`vidglean.ai`、`vidglean.app` 当时 RDAP 404。
- **中文名「观笺」**：粗查仅见第 25 类（服装鞋帽）「观笺」商标（申请号 80117506，2024-11 初审公告/2025-02-07 注册）与一家已注销的上海观笺文化传媒；未见在用的软件/视频笔记产品。**不构成正式结论**。
- **文档里的历史快照**（`docs/design/*`、`docs/knowledge/*` 的 0.3.0 调研）保持当时的旧名即可；只在文首加一句「当时名为 dsh-bili-study，0.5.0 起更名 VidGlean / 观笺」。不要全量查找替换历史证据里的路径（会把当时实测路径改错）。
- **知识包 schema 串**保留 `dsh-bili-study/knowledge-pack@1` 是与外部包互操作的硬约束；只改文档表述，不改这个 ID（要改走 `@2` 并双读）。
- 本轮证据的原始记录：npm 的 `dsh-bili-study@1.0.0` / `dsh-vidnote@0.4.5` / `dsh-video-study@0.9.3` 元数据来自 `npm view`（2026-12-20 17:26–17:28）；候选名的 404 来自逐名 `GET registry.npmjs.org` 与 `npm view`（见 §1）；GitHub 404/200 来自 `github.com/<name>` 页面标题；RDAP 结果见候选表。**这些都是 2026-12-20 快照，之后可能变化，发布前请再查一次 `npm view dsh-vidglean`。**

## 附：候选核验原始摘要（便于复核）

| 名字 | npm（registry HTTP / npm view） | GitHub 页面 | RDAP | 备注 |
|---|---|---|---|---|
| dsh-vidglean | 404 / E404 | dsh-vidglean 404；vidglean 404 | .com 200（2025-07-06）；.ai 404；.app 404 | web 搜索无同名产品；「Glean」为第三方企业搜索品牌 |
| vidglean（裸名） | 404 | 404 | 同上 | 可作未来非 DSH 场景的短名备选 |
| dsh-vidnook | 404 | dsh-vidnook 404；vidnook 404 | .com 200（2026-03-17）；.ai 404 | 旧联盟营销工具 VidNook；vidnook.in 存在 |
| dsh-vidtrail | 404 | dsh-vidtrail 404；vidtrail **200**（用户） | .com 200（2026-06-17） | 论文 VideoTrail；VIDTRAIL LTD |
| dsh-vidatlas | 404 | dsh-vidatlas 404；vidatlas 404 | .com 200（2004） | VidAtlas 研究基准 |
| dsh-vidink | 404 | dsh-vidink 404；vidink 404 | .com 已注册（RDAP 未取到日期） | vidink.com 被 Scamadviser 收录 |
| dsh-bili-study（旧名） | **200 / 已占 1.0.0** | `jin-ni/dsh-bili-study` 存在 | — | ijerrywong 的 `bili-study-plugin`、另一作者的仓库，均非本插件 |
| dsh-vidnote | **已占 0.4.5** | — | — | paperk1te / vid2note（B站） |
| dsh-video-study | **已占 0.9.3** | — | — | shinonomememe（YouTube/B站→讲义） |

_文档结束。改名后请回来把本文件 §3 的行号标注「已过期，用于决策留档」即可。_
