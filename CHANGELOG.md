# Changelog

All notable changes to this plugin are documented here.

## [0.1.1] - 2026-12-21

0.1.0 发布后评审整改：修复 4 个 P0/P1 与 3 个 P2 缺陷，加固工程基线。无数据格式变更（settings schema 3 / library 布局不变）。

### Fixed

- **POSIX 上 `POST /jobs delete` 必失败**：`opDelete` 用 `LIB_DIR + '\\'` 做前缀判断，POSIX 的 `/` 路径永远不匹配 → 改用 `path.relative()` 包含校验；新增真实 `opDelete`（HTTP `/jobs` 与临时 `VIDGLEAN_HOME`）跨平台回归测试。
- **`ctxRefRef` 卸载后不复位**：disposer 的 `if (prevRef === undefined)` 条件恒为 false → 改为 `if (ctxRefRef.current === ctxProxy) ctxRefRef.current = prevRef`。
- **`video_study` 忽略 `exec.signal`**：signal 从 `exec.signal` / job 的 `AbortController` 透传到 `op*` → `analyze.streamCompletion` → `pipeline.prepare` → `bili.*` fetch 与 `pipeline.run` / `youtube.runPython` 子进程 `kill()`；`AbortError` 原样抛出，由 DSH 归类为 `ABORTED`；`opLearn` 取消时立刻停止后续步骤；新增 `POST /jobs/cancel` 与进度页「取消任务」按钮。
- **`GET /status` 每次探测 5 个子进程 + 远程登录校验**：`environment()` 加 60s TTL 缓存 + in-flight 去重，`accountInfo` 登录态同缓存；`?fresh=1` / 「重新检测依赖」强制重探。
- **`readBody` 无上限**：2 MiB 上限，超出返回 413 `BODY_TOO_LARGE`。
- **jobs Map 无上限 / 同视频并发写 / 删除不查运行中 job**：上限 100（只淘汰最老已完成）、同视频写任务互斥、删除前置检查（409 `JOB_CONFLICT`）、`/jobs/cancel`。
- **`POST /settings` 只校验键不校验值**：asrModel/language 枚举、`youtubeMaxHeight ∈ {360,480,720,1080}`、proxy 形如 `http[s]://` / `socks5://`、keepMedia 布尔、provider/model 不含空白；非法值 400 `BAD_SETTING` 且不落盘。
- 源码注释/文档漂移：`ARCHITECTURE.md` 模块行数按 0.1.1 实测更新（补 `lib/abort.js`、测试 7 文件 1054 行 58 个用例）；`.prettierignore` 不再排除 `docs/ARCHITECTURE.md` 与 `CHANGELOG.md`。

### Changed

- CI 矩阵加 `windows-latest`：`os: [ubuntu-latest, windows-latest] × node [20.x, 22.x, 24.x]`（POSIX-only bug 漏检的根因）。
- 修 `.gitattributes` 的 UTF-8 BOM 与 CRLF：此前文件首行带 BOM 使 `* text=auto eol=lf` 规则不生效，Windows CI 检出为 CRLF、Prettier 检查 32 个文件全报错；去掉 BOM/CRLF 后规则生效，Windows 6 个矩阵全部通过。
- `npm run lint` 改为 `eslint . --max-warnings=0`（警告即失败）。
- 测试：44 → **58** 个 node:test（新增 `test/abort.test.mjs` 5 个、API 校验/413/真实 delete/取消 5 个、工具 signal 2 个）；打包 26 文件（新增 `lib/abort.js`）。

### Design

- `docs/design/01-ui-compliance-design.md`（locale / 主题 token / ConfirmDialog / 进度条四项合规设计与 L0–L6 分批实施计划）。
- `docs/design/02-architecture-roadmap.md`（PlatformAdapter、存储与索引、jobs、RAG、Config、安全与取消的演进路线）。

## [0.1.0] - 2026-12-20

首个公开版本。此前 0.5.0 / 0.6.0 为未发布的内部迭代（记录保留在下方作为开发历史），0.1.0 统一按首个公开版本发布。

### Added

- `lib/settings.js`：设置 schema 3；登录凭据改存 DSH 凭据库的 grant 记录 `dsh-vidglean/bilibili` 与 `dsh-vidglean/youtube-cookies`；schema 2 → schema 3 自动迁移；DSH 凭据服务不可用时保留旧值不丢数据；`withTempYoutubeCookies` 临时文件（0600，用后即删）与陈旧临时文件清理。
- 工程基线：ESLint flat config、Prettier、`.editorconfig`、`npm run lint / format:check / check / test:coverage / verify:pack / release`，GitHub Actions CI（Node 20/22/24 + Python 语法检查），`bumpp` 版本管理（`v<version>` tag，不自动 push）。
- 测试：`test/settings.test.mjs`、`test/api.test.mjs`、`test/tools.test.mjs`、`test/knowledge.test.mjs`，共 44 个 node:test（含既有 15 个与 `test/release.test.mjs`）；覆盖凭据迁移、HTTP API、`ingest` 不走模型、`learn` 走 opLearn、`ids` 参数、settings 拒绝 secret、知识包隐私与发布元数据。
- `scripts/verify-pack.mjs` 打包清单断言。
- 中英 `meta.description` 重写：功能、入口、数据外发与限制；`docs/DETAIL.md` 内容并入 README 后删除，`meta.detail` 移除（回退 README）。

### Changed

- 版本号：0.6.0 → **0.1.0**（首个公开版本）；`engines.dsh` 收紧为 `^0.3.0-rc.4`，`engines.node` 改为 `>=20.11`。
- 登录 Cookie 不再写入 `settings.json` 或长期保存 `youtube-cookies.txt`；`POST /settings` 仅接受白名单字段，传 secret 键返回 400 `BAD_SETTING`。
- `/status` 不再返回 `youtubeCookies` / cookie 路径；`/account` 的 cookies 信息只给 `configured` / `bytes` / `storage`；`/storage` 增 `credentials` 状态。
- 工具参数补声明 `ids`（array of string，用于 `action=pack`）；`resolveIdFromUrl` 从凭据库读取 B 站 Cookie。
- 新原创 36×36 单色 currentColor 图标（侧栏 PanelIcon 同步），替换 B 站粉底小电视；`docs/PROVENANCE.md` 与 `THIRD-PARTY-NOTICES.md` 更新（MIT 正文、pin `@deepseek-ai/dsh-tools@0.3.0-rc.4`）。
- README 重写：npm 安装、Python venv 与 FFmpeg 准备、隐私/外部请求、版本管理与开发命令；移除本机绝对路径。

### Removed

- `docs/DETAIL.md`（改为 README 回退详情）。

### Fixed

- `bump.config.mjs` 的 `tag` / `commit` 占位符从 `{version}` 改为 bumpp 10 的 `%s`：此前实测会生成 `v{version}0.1.1` 之类的 tag 名；临时 clone 实测 `npm run release -- --release patch` 现在产出 `v0.1.1` tag 与 `chore(release): v0.1.1` 提交。
- `npm test` / `test:coverage` 改为 `node --test`（自动发现 `test/*.test.mjs`）：`node --test test/` 在 Node 22/24 CI 上被当作模块路径而失败（Node 20 通过）。
- `lib/pipeline.js` 删除无意义自赋值；清理 ESLint 警告（未用变量/转义等）。

## [0.6.0] - 2026-12-20（内部迭代，未发布）

### Changed（清理与去兼容）

- **全量去旧名/去兼容**：删除工具别名 `bilibili_study`、旧 API 前缀 `/api/bili-study`、旧环境变量 `BILI_STUDY_*`、旧数据目录回退（`~/.dsh/bili-study`）、settings v1 迁移、旧知识包 schema、旧登录元数据字段；客户端 CSS 前缀 `bs-` → `vg-`。
- **数据迁移**：`~/.dsh/bili-study` 整体迁到 `~/.dsh/vidglean`（含 library、models、exports、settings），重建 venv 于新路径，重写 meta/导出中的绝对路径。`DATA_ROOT` 现在只由 `VIDGLEAN_HOME` 或 `~/.dsh/vidglean` 决定。
- 文档重写：`docs/ARCHITECTURE.md`（0.6.0 架构与代码地图）、`docs/DETAIL.md`、`README.md`、`docs/PROVENANCE.md`；删除已被取代的 `docs/design`、`docs/knowledge`、`docs/release`、`docs/CAPABILITY-SUMMARY.md` 与旧 `dist/`。

### Fixed（代码审查发现）

- **工具 `ingest` 以前实际走了 `opLearn`（会调用模型）** → 现在只转写。
- **空 id 调 delete 会删空整个 library** → `safeId`/`videoDir` 拒绝空 id，`opDelete` 校验路径与 id；exports 快照用 safeId、删除按精确 id+action 正则（不再前缀误删）。
- 重新 ingest 保留 `tags / collections / favorite / studiedAt`（不再清空用户状态）。
- B 站 ASR 空结果抛 `ASR_EMPTY`；ffmpeg 抽 WAV 失败直接 `ASR_FAILED`（不再静默回退到不兼容的 PyAV 解码）。
- 15B 的 `preprocessor_config.json` 不再每次被判缺失而重下（离线 ASR 可用了）。
- 缩略图下载失败不再把错误 JSON 写进 `cover.webp` 并永久缓存；`getThumbnail` 校验图片 magic。
- YouTube URL 识别锚定 host（`notyoutube.com/watch?v=...` 不再被当 YouTube）。
- `transcriptForPrompt` 超预算修复（头 88% + 尾 12%，总长 ≤ maxChars）；空笔记/数组不再被当成成功；笔记/总结 prompt 不再写死「B 站/UP 主」。
- 知识包：`notes.md` 现场用结构化数据生成（不依赖旧导出）、`items[].files` 只列实际文件、`schema` 改为 `dsh-vidglean/knowledge-pack@1`；知识包 generatorVersion 读 package.json。
- 全库正文搜索补齐笔记章节/要点/公式/闪卡/自测；搜索 limit clamp 1–100。
- 清除 YouTube cookies 会真正删除 `youtube-cookies.txt` 本机副本。
- `ensureMedia` 只报告存在且非空的文件；缺 mp4 时会重试 mux；`meta.files.audio` 在 YouTube ASR 分支也记录。
- 客户端：YouTube 设置副标题 cookies 状态读对字段；轮询加 unmount/超时保护；ask/tags/favorite/生成结果按 id 防串写；任务失败进度页显示错误；kb 搜索快照与筛选同步；`.bs-hint` 等缺失样式修复；标签保存失败不清空输入。
- 移除死代码（`chunkTranscript`、mindmap 生成函数、`probeDuration`、`toPlainTranscript`、`getOfficialSummary`、`captionLangs`、`textResult` 等）与未用导入/变量。
- `package.json`：版本 0.6.0，补 `icon`，`files` 加 `docs/ARCHITECTURE.md`，test 脚本改为 `node --test test/`。

## [0.5.0] - 2026-12-20

- 平台扩展：`platformOf()` 支持 `bilibili | youtube | generic`；任意 http(s) URL 走 yt-dlp 通用适配器；资料库「其他站点」筛选。
- 发布工程：git 仓库、MIT LICENSE、THIRD-PARTY-NOTICES、CHANGELOG、.gitignore、test/（node:test）。
- 改名 `dsh-bili-study` → `dsh-vidglean`（观笺 / VidGlean）。

## [0.4.0] 及更早

- 0.4.0：标签、收藏、全库正文搜索、只读知识包。
- 0.3.0：设置独立页（4 tab）、B 站扫码登录、YouTube cookies、转写设置、存储统计。
- 0.2.0：YouTube（yt-dlp）支持、代理探测。
- 0.1.0：B 站视频学习助手初版（转写、总结、笔记、导图、闪卡、自测、追问、导出）。
