# 07 · 发布准备审计与发布清单 — dsh-bili-study 0.5.0

> 审计人：release-manager（task-10） · 只读审计，未改产品代码 / 配置 / 数据 · 快照时间：2026-12-20 17:40–17:42（Asia/Shanghai）
> 审计对象：`dsh-bili-study/` @ 0.5.0（package.json 由 lead 于 17:39:58 更新）、workspace 根 `dsh-bili-study-0.4.0.zip`、本机 `~/.dsh/profiles/desktop` 的 link 安装、`~/.dsh/bili-study` 数据目录（只列名，不读凭据值）。
> 说明：审计期间 lead 在并行补齐 git init / .gitignore / LICENSE / CHANGELOG / test；本文件按最后观察到的快照写「当前状态」，并给出**发布前必须完成**的清单。标 `[x]` = 已确认存在/通过；`[ ]` = 尚未完成；`[!]` = 阻塞项。**本文件建议的命令均未由审计人执行**（除只读 `npm pack --dry-run`、`npm test`、`node --check`、`git status`）。

## 0. 结论（先看）

**现状：可以「打一个本地预览包」，但还不能公开发布。** 关键阻塞：① npm 上现名 `dsh-bili-study` 已被他人占用；② 仓库尚无任何 commit / tag / remote；③ 元数据、版本号、README 与旧 zip 均过期。逐项见下表与 §2。

| 维度 | 判定 | 一句话依据 |
|---|---|---|
| 版本管理 | 🟡 已初始化，未成史 | `.git` 存在（main）、本地身份 `klausluo <klausluo@user.noreply.gitee.com>`；**0 commits / 0 tags / 无 remote**（`git status` 报 `No commits yet on main`） |
| 包名可用性 | 🔴 **阻塞** | npm 上 `dsh-bili-study@1.0.0` 已被 `ijerrywong` 占用（2026-11-07 发布，另一个「B 站学习台」插件，repo `ijerrywong/bili-study-plugin`）→ **不能按现名发布**，见 `08-naming.md` |
| 包元数据 | 🟡 半 | 有 `version 0.5.0` / `license MIT` / `scripts.test` / 新 `files`；**缺 `author` `repository` `homepage` `bugs`；`description` 还写着 0.4.0** |
| LICENSE | 🟢 / 🟡 | `LICENSE` 已建（MIT，Copyright 2026 klausluo）；缺第三方声明（vendored dsh-tools 的版权许可原文未随文件保留，见 §4） |
| CHANGELOG | 🟡 | 已建（2,779 B，含 0.1.0→0.5.0）；但 0.5.0 段有占位符「old working name → new product name」（:18），且声称已加 `repository`/`author` 而 package.json 尚无 |
| .gitignore | 🟡 | 已建（330 B），覆盖 settings/cookies/.env/node_modules/__pycache__/*.zip 等；**未覆盖 library/ exports/ models/ venv/ bin/ .yt-test/ *.tgz**（用户把 `BILI_STUDY_HOME` 指向仓库内时会误提交） |
| 测试 | 🟢 起步 / 🟡 | `test/platforms.test.mjs` 7 用例 **7 pass**（`npm test`，17:40 实跑）；尚无 VERSION 同步 / pack 不含秘密 / store 等用例，无 CI |
| README | 🟡 | 仍标题 `v0.4.0`（README:1）、无 0.5.0 变更、无「其他站点」支持说明、安装段是「本机 desktop link 安装」专用（README:115-121）、**无升级/回滚/卸载**、含 2 处本机绝对路径（README:58,118）；文档漂移见 §3 |
| 文档版本一致 | 🟡 | package 0.5.0 ↔ CHANGELOG 0.5.0；**README 0.4.0、DETAIL 多处 0.3.0**（`docs/DETAIL.md:21,41`）；`client/client.js:867` 仍硬编码 DSH 版本 `0.3.0-rc.4` |
| 隐私/安全 | 🟡 | 源码未发现真实凭据（`SESSDATA=…` 唯一命中是规格里的假示例）；运行时数据在仓库外；但 **6 个已发布文档共 18 处本机绝对路径**（`C:\\Users\\<user>`），`docs` 整目录会进 npm 包 |
| npm 打包 | 🟢 可 dry-run / 🟡 | `npm pack --dry-run` 32 entries / ~296 KB；含 `lib/platforms.js`、`CHANGELOG.md`、`LICENSE`；**导出包会连带整包 `docs/design`+`docs/knowledge`**（内部审计与研究，含本机路径）；`npm whoami` = `ENEEDAUTH`（未登录 npm） |
| 发行物 | 🔴 **过期** | workspace 根 `dsh-bili-study-0.4.0.zip`（311,059 B，17:16:57，29 entries）早于 LICENSE/CHANGELOG/platforms.js → **缺 5 类新文件，不能当 0.5.0 发布物** |
| 安装验证 | 🔴 未做 | desktop profile 是 `link:` 安装（`~/.dsh/profiles/desktop/package.json:11`，bundles :39）；**从未从 `.tgz`/npm 全新安装验证**；插件包含 `docs/release` 之前的干净包尚未装载过 |

**发布闸门（必须按顺序，全部通过才可打 tag / publish）：**

1. **[!] 先定新包名**（task-11 / `08-naming.md`）：现名 npm 已被占用；改名波及 `package.json name`、`cordis.patch.yml` 的 `id/name`、`lib/index.js` 的 `export const name`、工具名/旧别名、`/api/bili-study` 前缀、数据目录、README、CHANGELOG。**在改名定稿前不要 `npm publish`、不要打最终 tag。**
2. **[!] 清零版本漂移**：`package.json` 0.5.0 为唯一来源；同步 README 标题、新增 0.5.0 段、`docs/DETAIL.md`、CHANGELOG 占位符；`client.js:867` 的 DSH 版本改为读环境 / 不写死。
3. **[!] 元数据补齐**：`author`、`repository`（需先有真实 GitHub/Gitee 仓库）、`homepage`、`bugs`、修正 `description`。
4. **[!] 文档去本机化 + 决定 npm 里装哪些 docs**：清 18 处 `C:/Users/<user>` 绝对路径；建议 npm `files` 只保留 `docs/DETAIL.md`、`docs/PROVENANCE.md`（或 `docs/release`），内部 `docs/design`+`docs/knowledge` 留 git 但排除出包；或全量脱敏。
5. **[!] 隐私闸门**：补 `.gitignore` 运行期目录与 `*.tgz`；`git add` 后 `git ls-files` 逐项确认；打包后扫 secret/绝对路径；见 §5。
6. **[!] 重建发行物**：删/归档旧 `dsh-bili-study-0.4.0.zip`，从干净树 `npm pack` 生成 `0.5.0` `.tgz`（+ GitHub Release），附 sha256。
7. **[!] 生成 git 历史并打 tag**：首次提交 → `git tag -a v0.5.0` → 推送远端；见 §6。
8. **[!] 从发布物做一次干净安装验证**（新 profile / 另一台机器）：工具可发现、面板可打开、版本显示 0.5.0、`locale`/`icon`/`detail` 正常。
9. 其余 P1：README 的安装/升级/回滚/卸载、第三方声明 `THIRD-PARTY-NOTICES.md`、扩测试、`.gitattributes`、CI。

## 1. 审计快照与证据（可复现）

| 项 | 观察值 | 证据 |
|---|---|---|
| 时间 / 环境 | 2026-12-20 17:40；Windows；git 2.56.0.windows.4；node v26.13.1；npm 11.20.0；DSH CLI 0.3.0-rc.4 | `git --version` / `node --version` / `npm --version` / `dsh --version` |
| 仓库 | 新 git 仓库，分支 `main`，0 commit、0 tag、0 remote；user.name=klausluo，user.email=klausluo@user.noreply.gitee.com（`.git/config`） | `git status --short --branch`、`git rev-list --count --all`、`git remote` |
| package | `version 0.5.0`、`description` 仍是「…0.4.0：…」、`license MIT`、`scripts.test`、`files` 10 项 | `package.json:3,4,50-53,14-25` |
| 目录（仓库内） | 7 个顶层项：`.gitignore` `CHANGELOG.md` `LICENSE` `README.md` `package.json` `cordis.patch.yml` `icon.svg` + `client/ docs/ lib/ locale/ py/ test/`；无 `venv/ models/ library/ exports/` | `Get-ChildItem -Force` |
| 运行时依赖（只读安装元数据） | faster-whisper 1.2.1（MIT）、yt-dlp 2026.12.12（Unlicense）、qrcode 8.3.1（BSD-3-Clause）；FFmpeg 系统级；无 npm 第三方依赖 | venv `importlib.metadata`；`docs/PROVENANCE.md:62-67` |
| DSH 宿主 | profile `desktop` 用 `link:` 指向工作区；`cordis.patch.yml` 只有 `insert: [{id: dsh-bili-study, name: dsh-bili-study}]` | `~/.dsh/profiles/desktop/package.json:11`、`:39`；`cordis.patch.yml:1-3` |
| 版本运行期 | `import('./lib/index.js')` → `VERSION=0.4.0 name=dsh-bili-study`（**17:36 时**）；17:39 改 0.5.0 后应重测（未重跑 import，仅读 package） | 17:36 `node --input-type=module -e ...` 输出 |
| 语法 | `lib/*.js` + `client/client.js` 共 10 个 JS `node --check` 全过；`py/*.py` 经 venv python `py_compile` 通过（`py/__pycache__` 为审计临时产物，已删） | 17:38 实跑 |
| 测试 | `npm test` = `node --test test/platforms.test.mjs` → tests 7 / pass 7 / fail 0（17:40） | 实跑输出；`package.json:51-53`、`test/platforms.test.mjs` |
| npm 名称 | `dsh-bili-study` → 1.0.0，MIT，maintainer ijerrywong，repo `github.com/ijerrywong/bili-study-plugin`，创建于 2026-11-07 | `npm view dsh-bili-study … --json`；web 搜索交叉确认 |
| npm 登录态 | `npm whoami` → `ENEEDAUTH`；registry `https://registry.npmjs.org/` | 实跑 |
| 旧 zip | workspace 根 `dsh-bili-study-0.4.0.zip`，311,059 B，17:16:57，29 entries | 读取 zip 清单 |

> ⚠️ 动态性：审计期间并行改动频繁（17:26 git init → 17:37 CHANGELOG → 17:39 test & 0.5.0 → 17:40 package 0.5.0）。若后续状态与上表不符，以**最终提交的 `git show`/`npm pack --dry-run` 为准**，并按 §7 闸门重跑。

## 2. 发布准备度逐项审计

### 2.1 git 版本管理

| 检查项 | 状态 | 证据 / 备注 |
|---|---|---|
| `.git` 已初始化 | [x] | 17:26:16，`main` 分支（非默认 master） |
| 首次提交 | [ ] | 0 commits；所有文件 `??` 未跟踪 |
| Tag（语义化） | [ ] | 0 tags；目标应为 annotated `v0.5.0`（与 `package.json` 0.5.0 对应） |
| remote | [ ] | 0 remote；需先建空仓库（GitHub/Gitee）再 `git remote add origin <url>` |
| 本地提交身份 | [x]（待确认公开性） | `klausluo <klausluo@user.noreply.gitee.com>`；noreply 地址可公开，但请确认这是想公开的作者身份 |
| 每版本一个 commit / tag | [ ] | 无历史。0.1–0.4 从未入库（0.4.0 只有旧 zip），**无法追溯**。见 §6 方案 A/B |
| `.gitattributes` | [ ] | 不存在；Windows 上 `git config core.autocrlf=false`，建议加 `* text=auto eol=lf` 防 CRLF 噪音 |
| `.gitignore` | [x] 基础 / [ ] 不完整 | 330 B；见 §5.1 缺项 |
| GitHub Actions / CI | [ ] | 无 `.github/`；P2，先本地闸门 |

### 2.2 包元数据（§4 给建议 JSON）

| 字段 | 现状 | 结论 / 动作 |
|---|---|---|
| `name` | `dsh-bili-study`（`package.json:2`） | 🔴 **npm 已被占用**（ijerrywong 的另一个 DSH 插件 1.0.0）→ 改名，见 `08-naming.md` 与 §4.2 |
| `version` | `0.5.0`（:3） | [x] 与 CHANGELOG 0.5.0 同；0.4.0→0.5.0 属 minor（加能力），0.x 阶段合理，须在发布说明写清 |
| `description` | 含「0.4.0」「B 站 / YouTube」「知识管理四问设计」（:4） | 过期：改成 0.5.0 一句卖点，不写版本号（版本另有字段）；应提「平台适配器 / 其他站点」。定稿前 1 句 ≤ 200 字符 |
| `license` | `MIT`（:50） | [x] 与 LICENSE 一致 |
| `author` | **缺** | 加：`"author": "klausluo"` 或对象形式带 URL；与 LICENSE 版权行一致 |
| `repository` | **缺** | 建仓后加 `{type:'git', url:'git+https://github.com/<owner>/<repo>.git'}`；CHANGELOG:14 已声称有，属提前宣称 |
| `homepage` / `bugs` | **缺** | 加 `homepage` 与 `bugs.url`（issues）；否则 npm 页无入口 |
| `keywords` | 12 个，含 knowledge-base / yt-dlp（:26-37） | [x] 可再补平台中立的 `video-learning` `knowledge` `bilibili` `youtube`；改名后视是否保留 `bili` |
| `type` / `main` / `exports` | module；`.`→lib/index.js；`./client`、`./locale/*.json`、`./icon`、`./package.json`（:5-13） | [x] 均指向存在文件；`./icon` 的 `icon.svg` 394 B（<256 KiB）；`./locale/*.json` 两文件存在 |
| `files` | lib client py docs locale icon.svg cordis.patch.yml README.md CHANGELOG.md LICENSE（:14-25） | [x] 已含新文件（`lib/platforms.js`、CHANGELOG、LICENSE 进包，已 dry-run 证实）；🟡 `docs` 整目录（含内部 research 与 18 处本机路径）→ 见 §5.2；`test/` 不进 npm 包（合理）；`docs/release/` 会经 `docs` 进包（可接受/或裁剪） |
| `scripts.test` | `node --test test/platforms.test.mjs`（:51-53） | [x] `npm test` 7 pass；仅覆平台/标签，覆盖窄 |
| `dsh.bundle.patch` / `dsh.client.platform` | `./cordis.patch.yml` / `web`（:38-45） | [x] patch 文件存在；client 为原生 web bundle |
| `engines.node` / `engines.dsh` | `>=20` / `^0.3.0-rc.4`（:46-49） | [x] 运行中 DSH 0.3.0-rc.4 满足（按 DSH 内置 `dsh-doc/dsh-version`：下界用运行版本含 prerelease 后缀，写法正确）；发布前若换 DSH 需复测 |
| `private` | 未设 | 可发布状态；改名定稿前避免误发（或临时 `npm publish --dry-run` 只预演） |

### 2.3 LICENSE 与第三方合规

- [x] `LICENSE` 存在：MIT 全文（1,065 B），`Copyright (c) 2026 klausluo`，与 `package.json:50` 一致；README:159-161 也声明 MIT。
- [!] `lib/define-tool.js:1-15` 是 **vendored 自 `@deepseek-ai/dsh-tools`（0.3.0-rc.4，MIT，Copyright (c) 2026 DeepSeek）**，文件头说明了来源与改动，但**没有保留上游版权与许可全文**。MIT 要求再分发时保留版权声明与许可；请新增 `THIRD-PARTY-NOTICES.md` 并在 README 许可段链接，内容至少：上游包名+版本、Copyright (c) 2026 DeepSeek、MIT 全文（上游 LICENSE 可从 app.asar 内 `@deepseek-ai/dsh-tools/LICENSE` 取）。
- [ ] 运行时 Python 依赖不随包分发（`uv pip install` 到用户 venv），但 README/声明仍应列：`faster-whisper` 1.2.1 MIT、`yt-dlp` 2026.12.12 Unlicense、`qrcode` 8.3.1 BSD-3-Clause；FFmpeg 为系统安装（按其构建的 LGPL/GPL 合规，插件只调用 CLI，不捆绑）。模型权重由用户下载，README 应提示遵循各自模型许可。
- [ ] 若 `icon.svg` 非原创/借用他人图形，需保留归属；`docs/PROVENANCE.md` 只说原创，未见图源声明（建议在 PROVENANCE 补一行）。
- 未选 license 备选：Apache-2.0（含专利授权，较重）不如 MIT 贴合零依赖/社区插件；当前 MIT 与上游 dsh-tools 同许可，兼容。

### 2.4 CHANGELOG

- [x] 文件已建（2,779 B，17:37:37），Keep a Changelog 风格（:3-4），含 `[Unreleased]` 与 0.5.0 / 0.4.0 / 0.3.0 / 0.2.0 / 0.1.0（:6-47）。
- [!] 0.5.0 段占位符未填：`Plugin name: **old working name → new product name**`（:18）→ 改名定稿后写真实旧名→新名，并补迁移说明（或先删该 bullet，发布时再写）。
- [!] 0.5.0 声称已加 `repository`/`author`/`scripts`/`homepage`/`bugs`（:14）、npm test（:15），但 `package.json` 尚无 author/repository/homepage/bugs → 要么补齐元数据，要么改 CHANGELOG，二者必须一致。
- [ ] 发布时间与 tag 对齐：`[0.5.0] - 2026-12-20`（:8）只在真的打 v0.5.0 当天保留；若延后发布请改日期或先挪回 `[Unreleased]`。
- [ ] 0.4.0 → 0.5.0 的迁移/兼容说明：0.5 只新增 `generic` 平台与筛选，不改数据目录/settings v2（据 CHANGELOG）；CHANGELOG 应明说「升级无需迁移；旧数据照常读」。

### 2.5 README 现状与结构建议

当前 14,071 B / 162 行（hash `71CFAE46…` 未变）。问题：

- [ ] 标题 `# dsh-bili-study · 视频学习助手（B 站 / YouTube）· v0.4.0`（:1）→ 0.5.0；无「0.5.0 新增（其他站点/适配器）」。
- [ ] 支持的数据源表（:7-12）只有 B 站/YouTube，未写 `generic`（其他 yt-dlp 站点：Vimeo/TED/archive.org…；`platform=generic`，本地 id `web-<host>-<hash>`，不支持登录/DRM）。与 task-08 / 05-platforms 对齐。
- [ ] 安装段（:115-121）是「当前 desktop profile 已安装 0.4.0；link: 方式」+ 本机绝对路径（:118）→ 改为通用：npm 包名（改名后）、Git URL、本地目录/tgz 三种方式；link/热更新写入「开发」小节；删路径。
- [ ] 无**升级 / 回滚 / 卸载**章节（§7 给文本）；无「卸载不删数据」说明；无「保留数据迁移到新版」说明。
- [ ] 数据示例目录用了本机绝对路径（:58）→ 改为 `~/.dsh/bili-study/`（或 `%USERPROFILE%\.dsh\bili-study`）通用写法。
- [ ] 缺 Contributing / 支持渠道（Issues）/ 作者与仓库链接 / LICENSE 链接（末段仅「MIT」两字，:161）。
- [ ] 实测记录 / 边界还是 0.3–0.4 的证据（:145-157）；0.5 新增 generic 至少注明「哪些通用站点实测过、哪些未验证」。

**建议目录（公开 README）：** ①一句话+徽章（version / license / node / dsh）→ ②功能与平台支持表（含 generic 边界）→ ③环境要求（DSH 0.3.0-rc.4、Node ≥20、FFmpeg、Python/uv；YouTube 代理/cookies）→ ④安装（npm 优先／Git／本地 tgz；装后如何确认）→ ⑤快速开始（侧栏 + Agent 工具动作表 + 旧工具别名）→ ⑥数据与隐私（数据根、`BILI_STUDY_HOME`、不提交 secrets）→ ⑦升级／回滚／卸载 → ⑧故障排查（bot 验证、proxy、B站扫码、Whisper 慢）→ ⑨已知边界与路线 → ⑩开发与测试（`npm test`、link 安装）→ ⑪致谢/第三方/许可 → ⑫Changelog/Issues 链接。

### 2.6 测试

- [x] `test/platforms.test.mjs`（1,828 B）：7 个 `node:test` 用例（platformOf youtube/bilibili/generic/garbage、generic id 确定性命名空间、labelOf、normTags），**7 pass / 0 fail**，耗时 ~49 ms（17:40 实跑）。
- [x] `node --check` 全部 10 个 JS + venv py_compile 3 个 py 通过。
- [ ] 缺关键发布回归（建议 P1 增补，均零依赖 `node:test`）：①`package.json.version === lib VERSION` 且 README 标题/CHANGELOG 含该版本；②`npm pack --dry-run` 结果不含 `settings.json`/`cookies`/`*.mp4`/`.env`/`venv`/`models`；③`kb` pack 默认不含 transcript/chat 的断言；④`store.summaryOf` 旧数据（无 platform）→ bilibili；⑤导出 `exports` 各子路径/`dsh.bundle.patch` 指向文件存在；⑥docs 中无绝对用户路径（正则 `[A-Za-z]:\\Users\\`）。
- [ ] 无 `.github/workflows/ci.yml`：P2 可加最小 `npm test` + `npm pack --dry-run` 检查（Node 20/22/24 matrix 可选）。

### 2.7 版本号来源与一致性

| 位置 | 当前值 | 要求 |
|---|---|---|
| `package.json:3` | `0.5.0` | **唯一来源** |
| `lib/index.js:20-24` `readPackageVersion()` / `VERSION` | 读 `../package.json` | [x] 无需改；`/status` 用 VERSION（:456）；`environment` `pluginVersion`（:248） |
| `client/client.js:862,867,919` | `status?.version` | [x] 读 API；**867 硬编码 `'0.3.0-rc.4'`** → 应删除或从 `/status.env` 读运行时版本 |
| `CHANGELOG.md:8` | 0.5.0 | [x] 与 package 同 |
| `README.md:1` | v0.4.0 | [ ] 同步 0.5.0 |
| `docs/DETAIL.md:1,21,41,97` | 标题 0.4.0，但 :21/:41 仍 0.3.0（「package.json 0.3.0」「顶栏 v0.3.0」） | [ ] 全部同步/去硬编码；实测记录可保留旧版本号但须标「历史」 |
| `docs/PROVENANCE.md:60` | 0.4.0 为最新 | [ ] 补 0.5.0 版本行（或标注「0.5 见 CHANGELOG」） |
| `locale/{zh,en}.json` | 无版本号 | [x] 无需改；但改名要改 `meta.title`/`description` |
| `cordis.patch.yml:2-3` | `id: dsh-bili-study` / `name: dsh-bili-study` | [ ] 改名时必须同步（见 08-naming 影响面） |
| `git tag` | 无 | [ ] `v0.5.0`（annotated），与 package 一致（tag 带 v、package 不带 v） |

> 另：运行中 `lib VERSION` 在 17:36 读得 0.4.0 是 package 当时还是 0.4.0；17:39 升 0.5.0 后未再 import 验证（避免与并发写入竞争），发布前需重跑 `node --input-type=module -e "import('./lib/index.js').then(m=>console.log(m.VERSION))"` 应为 0.5.0。

### 2.8 隐私与安全

- [x] 仓库内无真实凭据：扫描 `SESSDATA=<value>` / `sk-…` / `Bearer ` / `bili_jct=` 等，唯一 `SESSDATA=xxx` 命中是 `docs/design/02-product-spec.md:1177` 的假占位；未发现真实 token。
- [x] 运行时敏感文件在仓库外：`~/.dsh/bili-study/settings.json`（真存在，707 B，未读值/未复制）、`youtube-cookies.txt`（当前不存在）、`.qr-render.json` 等。仓库内无 `library/`、`venv/`、`models/`、`exports/`。
- [x] `/status` 等响应只回布尔与路径（`lib/index.js:456` `hasCookie`…）；但本审计不测运行期 API 回显（静态核对）。
- [!] **本机绝对路径 18 处**（`C:\\Users\\<user>` / `C:/Users/<user>`）：README:58,118；docs/DETAIL.md:58；docs/design/01-audit.md ×7；docs/design/02-product-spec.md ×6；docs/knowledge/01-kb-management.md ×1；docs/knowledge/03-remote-storage.md ×1。这些会随 `files: docs` 进 npm 包，暴露用户名与本机目录；应脱敏为 `~`/`%USERPROFILE%` 或把内部 docs 排除出包。
- [ ] `.gitignore` 缺运行期目录（§5.1）：`library/`、`exports/`、`models/`、`venv/`、`bin/`、`.yt-test/`、`.qr-render.json`、`*.tgz`（实测 `git check-ignore` 均 NOT IGNORED）。当前数据根不在仓库内所以不会误提交；但一旦有人设 `BILI_STUDY_HOME=./data` 或把数据拷进仓库就会中招。
- [ ] 发布前 `git ls-files` 与 `npm pack` 双清单核对（§5.2）。
- [ ] `README` 隐私说明：settings.json 明文存 Cookie、不要提交/分享；`settings.json.bak-v1` 也是敏感文件（`.gitignore` 已覆盖 `settings.json.bak-*`）。
- 本地 git email 为 `user.noreply.gitee.com` 地址（noreply，可公开）；确认即可。

### 2.9 打包与发行物

| 检查 | 状态 | 证据 |
|---|---|---|
| `npm pack --dry-run` | [x] | 32 entries，约 296 KB；列表见 §8；包含 `CHANGELOG.md` `LICENSE` `lib/platforms.js` `docs/...`；**不含** `test/`、`.gitignore`、`docs/release/*`（写本文件时尚未入包，下次 pack 会经 `docs` 自动进包） |
| 包内含敏感/运行时文件？ | [x] 无 | 清单中无 `settings.json`/`cookies*`/`venv`/`models`/`library`/`*.mp4`/`node_modules`/`.env` |
| `.npmignore` | 不需要 | 有 `files` 白名单即可；npm 自动包含 README/LICENSE/package.json |
| 旧 zip | [ ] **过期** | `../dsh-bili-study-0.4.0.zip` 311,059 B、29 entries、17:16:57：**不含** `LICENSE` `CHANGELOG.md` `test/platforms.test.mjs` `lib/platforms.js` `docs/release/*`；含旧 LICENSE 缺失态 → 不能用于 0.5.0；删除或改名归档，另生成 0.5.0 发行物 |
| `npm whoami` | [ ] | `ENEEDAUTH`：未登录 npm，不能 publish；需要用户 `npm login`（2FA/OTP 由用户执行） |
| 名称 | [ ] **阻塞** | 见 §0/§4.2，npm 现名已被 ijerrywong 占用 |
| GitHub 仓库 / remote | [ ] | 无 remote、账户未定；`repository` 字段随之待填 |
| 包内 `docs` 范围 | [ ] 待定 | 当前会发 222 KB design + 341 KB knowledge + release；建议裁剪（§5.2） |
| 校验和 | [ ] | 生成 `.tgz` 后记录 SHA-256 到 Release 说明；npm 自带 integrity 但不替代校验和广播 |

## 3. 文档漂移明细（改一处漏一处清单）

| 文件:行 | 现在写的 | 应为 / 动作 |
|---|---|---|
| `package.json:4` | description 写「0.4.0」 | 0.5.0 描述（建议不写版本号） |
| `README.md:1` | `v0.4.0` | 0.5.0，并加 0.5.0 段落 |
| `README.md:7-12` | 平台只有 B 站 / YouTube | 加「其他站点（generic yt-dlp）」+ 边界 |
| `README.md:20-40` | 只有 0.4.0 新动作 / 知识库 | 加 0.5.0 `platforms` / generic 说明与迁移 |
| `README.md:58,118` | 本机绝对路径 | 通用路径 / 占位 |
| `README.md:115` | 「当前 desktop profile 已安装 0.4.0；link:」 | 通用安装段 + 开发 link 小节 |
| `README.md:159-161` | 许可仅一句「MIT」 | 链接 LICENSE、加第三方声明链接 |
| `client/client.js:867` | `'0.3.0-rc.4'` 硬编码 | 读环境/删除；至少改成不误导 |
| `docs/DETAIL.md:1` | 标题「v0.4.0 知识库起步」 | 0.5.0 标题 + 0.5.0 段 |
| `docs/DETAIL.md:21` | 「`package.json` 0.3.0」 | 去掉版本硬编码，写「读 package.json」 |
| `docs/DETAIL.md:41` | 界面示意「v0.3.0」 | 改 `v<version>` 或删 |
| `docs/DETAIL.md:58` | 本机绝对路径 | 通用路径 |
| `docs/DETAIL.md:71-76` | HTTP API 列表缺 0.4 的 `search` / `video-tags` / `knowledge-pack`、工具缺 `search/tag/pack`（:78-86） | 补 0.4 起实际路由（`lib/index.js:460,466,478`）与动作 |
| `docs/PROVENANCE.md:55-60` | 版本列表止于 0.4.0 | 补 0.5.0 行；:65 的「0.4.0 口径」更新 |
| `CHANGELOG.md:14,18` | 声称已有字段/占位名称 | 与最终 package/name 对齐 |

> 这些漂移不会让代码跑不起来，但会让插件管理「详情页」（`locale/*.json` 的 `meta.detail: docs/DETAIL.md`）与 npm 页展示过时信息，属于发布前必修。

## 4. 建议补丁（未执行；lead 决定后应用）

### 4.1 `package.json` 元数据目标形态

```jsonc
{
  "name": "<new-name>",                 // 见 08-naming；当前 dsh-bili-study 已被占用
  "version": "0.5.0",
  "description": "多平台视频学习助手：B 站、YouTube 及其他 yt-dlp 站点 → 转写、AI 笔记、闪卡、自测与知识库（标签、搜索、知识包）。",
  "author": "klausluo",
  "license": "MIT",
  "homepage": "https://github.com/<owner>/<repo>#readme",
  "bugs": { "url": "https://github.com/<owner>/<repo>/issues" },
  "repository": { "type": "git", "url": "git+https://github.com/<owner>/<repo>.git" },
  "keywords": ["dsh", "dsh-plugin", "video-learning", "knowledge-base", "transcript", "study-notes", "bilibili", "youtube", "yt-dlp"],
  "files": ["lib", "client", "py", "locale", "icon.svg", "cordis.patch.yml", "README.md", "CHANGELOG.md", "LICENSE", "docs/DETAIL.md", "docs/PROVENANCE.md"],
  "scripts": { "test": "node --test test/*.test.mjs" },
  "engines": { "node": ">=20", "dsh": "^0.3.0-rc.4" }
}
```

说明：
- `files` 去掉整个 `docs` 改为显式 2 个公开文档（`DETAIL.md` 是插件详情页依赖，必须在；`PROVENANCE.md` 是来源声明）；`docs/design`/`docs/knowledge`/`docs/release` 留在 git，不进 npm（若想随包发 release 文档可加 `docs/release`，但先脱敏）。如坚持整 `docs` 进包，则必须清零全部本机路径。
- `scripts.test` 改 `test/*.test.mjs` 是为了以后加测试无需改脚本；若仍只有 1 个文件，现写法也可。
- `repository` 的 URL 以真实建仓地址为准，不能用占位发布。
- 可加 `"private": false` 不需要；`publishConfig`: `{"access":"public"}` 仅 scoped 包需要。

### 4.2 名称与命名影响（与 task-11 对齐，不替其决策）

- `npm view dsh-bili-study` 返回 `1.0.0`（maintainer `ijerrywong`，repo `ijerrywong/bili-study-plugin`），说明该名字已被另一位作者的 DSH 插件占用（2026-11-07 发布；web 亦见第三方目录与另一仓库提醒「npm 上的 dsh-bili-study 是别人的另一个插件，别装错」）。**绝不应用此名 `npm publish`**（会 E403/需 2FA，且若被转移会撞包）。
- 选新名后需要一次全量替换（详见 08-naming）：`package.json name`、`cordis.patch.yml` 的 `id` 与 `name`、`lib/index.js:15` 的 `export const name`、`lib/index.js:24` API_PREFIX `/api/bili-study`（若改，客户端/文档/测试同时改）、`video_study`/`bilibili_study` 工具名与旧别名、`client` 标题/帮助、`locale/{zh,en}.json meta.title/description`、数据目录 `~/.dsh/bili-study` / `BILI_STUDY_HOME` 的迁移策略、README/CHANGELOG/DETAIL/PROVENANCE 引用、docs 中的旧名。
- 推荐迁移原则：**包名先改、工具名/数据目录后改**；保留 `video_study` 与 `bilibili_study` 兼容别名至少一个大版本；旧数据目录优先「首次运行迁移/回退」而不是直接换路径（见 08-naming）。

### 4.3 README「升级 / 回滚 / 卸载」建议文本

```markdown
## 升级、回滚与卸载

升级前：先备份 `~/.dsh/bili-study/library`（或用面板「导出知识包」）；`settings.json` 含 Cookie，**不要**上传或放入 Git。

- 升级（npm）：`dsh plugin --profile desktop add <new-name>@latest`，然后在插件管理里启用/刷新；或 `dsh plugin --profile desktop add <new-name>@<version>`。
- 升级（Git）：`dsh plugin --profile desktop add git+https://github.com/<owner>/<repo>.git`。
- 升级（本地目录，开发态）：`dsh plugin --profile desktop add <本地绝对路径>`（link，改了文件热更新）。
- 回滚：把同一 profile 的插件固定回旧版本（`add <new-name>@<旧版本>` 或重装旧 `.tgz`）；数据目录不会被新版改动（0.5.0 无数据格式迁移）。
- 卸载：`dsh plugin --profile desktop remove <new-name>`。**卸载不会删除 `~/.dsh/bili-study` 的数据**；如需彻底清除，确认已备份知识包后再手工删除该目录（其中含登录 Cookie，删除前确认）。
```

> 命令里的 profile 名按实际（desktop/web）；`dsh plugin` 参数会转发给 profile 的 pnpm。发布前应在干净 profile 实测这三条路径并写回 README 的「已验证」说明。

## 5. 隐私检查与打包白名单

### 5.1 `.gitignore` 建议追加（放在现有 `*.zip` 后）

```gitignore
# runtime data if BILI_STUDY_HOME points inside the repo
library/
exports/
models/
venv/
bin/
.yt-test/
.qr-render.json

# local pack output
*.tgz
```

理由：实测以下路径当前 `git check-ignore` 为 NOT IGNORED：`library/x/meta.json`、`exports/a.json`、`venv/Scripts/python.exe`、`models/m`、`bin/ffmpeg.exe`、`.yt-test/a`、`.qr-render.json`、`foo.tgz`（17:32 验证）。现有规则已覆盖：`settings.json`、`settings.json.bak-v1`（`settings.json.bak-*`）、`youtube-cookies.txt`、`cookies.txt`、`.env`、`.env.*`、`*.log`、`node_modules/`、`__pycache__/`、`*.pyc`、`*.zip`。
另外：`_*/`（:20）只匹配目录，不匹配根目录下的 `_probe.txt` / `_ptest.mjs` 等文件；若常放临时脚本，建议加 `_*`（但需确认不会误伤真实文件；当前临时文件已由 lead 清理）。

### 5.2 提交 / 打包双检查（发布前逐条跑）

```powershell
cd dsh-bili-study
# 1) 只有预期文件被跟踪（这里先看未暂存清单）
git status --short
# 2) 暂存后确认没有任何 secrets / 运行期数据 / 大文件
git add -A
git ls-files | Select-String -Pattern 'settings|cookie|venv|models|library|exports|\.mp4|\.m4s|\.m4a|node_modules|\.env|__pycache__|\.log$|\.zip$|\.tgz$'
git ls-files | ForEach-Object { (Get-Item $_).Length } | Measure-Object -Sum -Maximum
# 3) 扫描绝对路径与疑似凭据（只列命中行号，不打印值）
git grep -nE 'SESSDATA=[A-Za-z0-9]|[A-Za-z]:\\Users\\|/home/[a-z]|sk-[A-Za-z0-9]{10,}' -- . ':!docs/design'
# 4) npm 将发布的完整清单（不写文件）
npm pack --dry-run --json | ConvertFrom-Json | Select-Object -ExpandProperty files | Select-Object -ExpandProperty path
# 5) 关键结论：应无 settings / cookies / venv / models / library / exports / *.mp4 / *.tgz / node_modules
```

**期望**：tarball 仅 ~32 个文本/代码文件；无二进制媒体/模型；无凭据；文档无明显本机用户名。若保留内部 docs，则至少把 18 处路径替换为通用形式后重新 `git grep` 到 0。

### 5.3 不应进入 git / npm 包的内容（红线）

`~/.dsh/bili-study/settings.json`（含 B 站 SESSDATA 等 Cookie 明文）、`settings.json.bak-*`、`youtube-cookies.txt`、`.env*`、`~/.dsh/.credentials.yaml`、`library/`（用户学习数据与媒体）、`exports/`（知识包/任务快照）、`models/`（~486 MB）、`venv/`（~302 MB）、`bin/`、`.yt-test/`、`.qr-render.json`、`*.log`、`__pycache__/`、`.git/`、`node_modules/`、旧 `.zip`/`.tgz`（发行物放 Release / dist，不入库）。这些均已在仓库外或应被 ignore；发布前以 `git ls-files` 与 `npm pack --dry-run` 双重确认。

## 6. 发布 Runbook（首次发布 0.5.0）

### 6.1 先决定历史策略

- **方案 A（推荐）**：承认 0.1–0.4 无历史，**首次提交 = 0.5.0**；commit message 写「chore(release): dsh-bili-study 0.5.0」，annotated tag `v0.5.0`。CHANGELOG 保留 0.1–0.4 的记录作为「进入 git 之前的版本史」。简单、诚实、不伪造时间。
- 方案 B（不推荐）：从旧 `0.4.0.zip` 反推 0.4.0 tag；但旧 zip 本身已过期且缺 LICENSE/test/platforms，且有 0.4 的 README 与 0.5 代码差异，无法还原真实 0.4 快照。**不要**为了「好看」伪造历史。

### 6.2 步骤（每一步是闸门，未过不进下一步）

```powershell
cd dsh-bili-study

# 0. 确认改名/repository 已定稿；下面 <new-name>、<repo-url> 替换为真实值

# 1. 版本与内容同步（手工）：package.json / README / DETAIL / CHANGELOG / PROVENANCE
#    CHANGELOG 占位符与「已加字段」描述改到与实际一致
# 2. 静态检查 + 单测
Get-ChildItem lib,client -Filter *.js -Recurse | ForEach-Object { node --check $_.FullName }
npm test
node --input-type=module -e "import('./lib/index.js').then(m=>console.log(m.VERSION,m.name))"   # 期望 0.5.0 <new-name>
# 3. 临时 gitignore + 发布元数据完成后再确认：
git check-ignore -v settings.json youtube-cookies.txt library/x/meta.json exports/a.json venv/Scripts/python.exe models/m bin/ffmpeg.exe .yt-test/a .qr-render.json foo.tgz
# 4. 首次提交之前，先清理临时文件（_*.tmp/_* / pycache / 旧 zip）；仓库域外文件不删
git status --short
git add -A
git status --short
git ls-files | Measure-Object   # 约 40–50 个文件（含 docs）
# 5. 提交 + 注解 tag（tag 名 v 前缀、package 不带 v）
git commit -m "chore(release): <new-name> 0.5.0"
git tag -a v0.5.0 -m "<new-name> v0.5.0"
git log --decorate --oneline -n 1
git show --stat --oneline v0.5.0
# 6. 建远端（用户建空仓库后）并推送 tag
git remote add origin <repo-url>
git push -u origin main --follow-tags
# 7. 打正式包（放仓库外 dist/，别把 .tgz 留在仓库里）
New-Item -ItemType Directory -Force ..\dist | Out-Null
npm pack --pack-destination ..\dist
Get-ChildItem ..\dist
tar -tzf ..\dist\<new-name>-0.5.0.tgz   # 或用 npm pack --dry-run 清单核对
Get-FileHash ..\dist\<new-name>-0.5.0.tgz -Algorithm SHA256
```

> 说明：`npm version` 会改 package.json 并默认自动 commit+tag；本仓库已手工把版本与 CHANGELOG 改到 0.5.0，**不建议再跑 `npm version` 以免双改/双 tag**。以后可在发布时用 `npm version patch|minor --no-git-tag-version` 后手工提交、tag。

### 6.3 发布与不发布的两种出口

- **A. npm 发布（需要改名 + 登录）**：`npm login`（用户输 2FA）→ `npm whoami` → `npm publish ..\dist\<new-name>-0.5.0.tgz --access public --dry-run`（先 dry-run）→ 正式 `npm publish ..\dist\<new-name>-0.5.0.tgz --access public` → `npm view <new-name> version dist.tarball` 核对。
  - 0.x 阶段可加 `--tag next` 先发预发布（`0.5.0-rc.1` → `--tag next`），验证后再 `--tag latest`。
- **B. 不发布 npm / GitHub Release**：把 `.tgz`（或 zip）挂 GitHub Release，README 安装写 `dsh plugin --profile desktop add <tgz 路径或 git URL>`；并在 `package.json` 写 `"private": true` 防误发（若以后要发 npm 再移除）。
- 若因名称被占而暂用 scoped 包（如 `@<scope>/<name>`），scoped 包 publish 需 `--access public`，且 `npm view @scope/name` 检查可用。

### 6.4 发布后验证（必须真机，不以「代码看着对」代替）

- [ ] `npm view <new-name>@0.5.0 version license repository` 或 GitHub Release 资产可下载、sha256 与本地一致。
- [ ] **干净 profile**（不是现在的 link: desktop）：`dsh plugin --profile <test-profile> add <new-name>@0.5.0`（或 tgz / git URL），启动后插件管理器可见标题/描述/详情文档/图标（locale `zh`/`en` 各看一次）。
- [ ] 新会话：`video_study`（及旧别名若保留）可列出；面板可打开、无控制台报错；顶栏 chip 显示 0.5.0；`/status.version` = 0.5.0。
- [ ] 用一个未学过的视频/或老 library 验证：旧数据可读、平台筛选（含「其他站点」在无 generic 条目不出现）、标签/搜索/知识包正常。
- [ ] 卸载测试：`dsh plugin --profile <test-profile> remove <new-name>` 后数据目录仍在；重装后数据仍可读。
- [ ] 在全新 `BILI_STUDY_HOME` 下首次运行：能创建目录，doctor 提示缺依赖而不是崩溃。
- [ ] 记录结果（日期、版本、commit、tgz sha256、验证人）到 GitHub Release 说明或 `docs/release/07` 附录。

## 7. 版本管理与后续发布节奏（0.6+）

**语义化版本（SemVer 2.0.0，`MAJOR.MINOR.PATCH`）在本项目的用法：**

| 变更 | 版本位 | 例 |
|---|---|---|
| 不兼容的公开行为（工具名/参数/数据目录/HTTP API 前缀、数据格式不兼容） | 0.x 的 MINOR 或 1.0 后的 MAJOR | 改名/换数据根 → `0.6.0`（0.x 阶段可落 MINOR，但必须在 CHANGELOG 写 BREAKING） |
| 向后兼容的新能力（新平台适配器、新 action、新配置项） | MINOR | 0.4.0 加知识库、0.5.0 加 generic → `0.5.0` |
| 向后兼容的 bug 修复 | PATCH | `0.5.1` |
| 预发布 | 后缀 | `0.5.0-rc.1`（npm `--tag next`，验证后再 latest） |

**单一版本来源**：`package.json version` 是唯一真源；`lib/index.js:20-24` 读取它；UI/`/status` 走 `VERSION`；**禁止**在其他 JS/文档写死版本（审计发现 `client.js:867` 的 DSH 版本硬编码、`docs/DETAIL.md:21,41` 的旧版本是反例）。`engines.dsh` 用当前运行 DSH 的精确版本作为下界（现 `^0.3.0-rc.4`；DSH 官方 dsh-doc「dsh-version」要求这样做，prerelease 下界须带后缀）。

**每次发版固定动作（可做成 `scripts/release-check.mjs`，P2 自动化）**：
1. 改 `package.json version`（或 `npm version <x> --no-git-tag-version`）→ 更新 CHANGELOG（把 Unreleased 内容移到新版本 + 日期）→ 同步 README 标题与新版本段、DETAIL、PROVENANCE。
2. 跑 `npm test` + `node --check` + `npm pack --dry-run` 清单 + 隐私扫描。
3. 提交 `chore(release): vX.Y.Z` → annotated tag `vX.Y.Z` → push `--follow-tags`。
4. `npm pack` → 记录 sha256 → GitHub Release（资产 `.tgz`）→ 可选 `npm publish`。
5. 干净 profile 安装验证 → 回填验证记录。

**可选工具**：零依赖现状下手工即可；若以后想自动化：`git-cliff` / `changesets` / `release-please` 任一，但必须与「无 npm 依赖」原则和 `files` 白名单共存（devDependencies 不进包）。

## 8. 附：`npm pack --dry-run` 清单（17:40 快照，32 entries，约 296 KB）

```text
CHANGELOG.md, LICENSE, README.md, client/client.js, cordis.patch.yml, docs/CAPABILITY-SUMMARY.md,
docs/design/01-audit.md, docs/design/02-product-spec.md, docs/design/03-qa-report.md, docs/DETAIL.md,
docs/knowledge/00-overview.md, docs/knowledge/01-kb-management.md, docs/knowledge/02-knowledge-schema.md,
docs/knowledge/03-remote-storage.md, docs/knowledge/04-sharing.md, docs/PROVENANCE.md, icon.svg,
lib/analyze.js, lib/bili.js, lib/define-tool.js, lib/index.js, lib/knowledge.js, lib/pipeline.js,
lib/platforms.js, lib/store.js, lib/youtube.js, locale/en.json, locale/zh.json, package.json,
py/qr_svg.py, py/transcribe.py, py/ytdlp_helper.py
```

（`docs/release/07-release-checklist.md` 本身在本审计快照之后写入，若保留 `files: docs` 会在下一次 pack 中出现；排除公开不该发的 docs 见 §4.1。）

## 9. 未验证 / 明确边界

- 本审计**未**：修改任何产品代码、配置、数据；未执行 `git add/commit/tag`、`npm publish`、插件安装/卸载/重启；未 `cua` 操作 UI；未读取 `settings.json` 的值（只列文件名/字节数）；未打开 `library` 内容（只列文件名）。
- 未验证：npm 登录（`npm whoami` = ENEEDAUTH，无法登录，需用户）；npm 名称改名后的可用性（task-11）；真实干净 profile 从 tarball 安装（未做，属发布闸门）；DSH 0.3.0-rc.4 之外版本的兼容（`engines.dsh` 仅当前版本匹配）；运行期 `/status` 是否泄密（静态看 `lib/index.js:456` 是布尔）；`icon.svg`/`detail` 的实际渲染（属 QA/lead）。
- 审计期间看到的 `docs/release` 其他文件：写本文件时尚未出现（`docs/release` 空），故 05/06/08 未交叉引用具体行号，仅按计划名称引用；以各队友 final 版为准。

## 10. 参考

- [Semantic Versioning 2.0.0](https://semver.org/)（2026-12-20 读取）
- [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/)（2026-12-20 读取）
- [Choose a License — MIT](https://choosealicense.com/licenses/mit/)
- [npm pack](https://docs.npmjs.com/cli/v11/commands/npm-pack) / [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish) / [package.json files](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#files)
- DSH 0.3.0-rc.4 内置 `dsh-doc` 技能参考：`references/dsh-version.md`（`engines.dsh` 写法）、`references/host-plugin.md`（`exports`/`files`/`locale`/`icon`/detail 清单；「For a packed or published bundle, verify the actual packed file list」）
- `dsh-bili-study` npm 页面 / 元数据：<https://www.npmjs.com/package/dsh-bili-study>（同名冲突证据，`npm view` 2026-12-20）
- 本仓库内部：`docs/design/01-audit.md` §存储与依赖、`docs/design/03-qa-report.md`、`docs/knowledge/00-overview.md`、`docs/PROVENANCE.md:55-67`

---

*审计产物；只写本文件。任何产品/配置/数据改动由 lead 执行。建议在完成 §0 闸门后再打 tag / publish。*
