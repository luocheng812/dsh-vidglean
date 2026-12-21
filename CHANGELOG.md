# Changelog

All notable changes to this plugin are documented here.

## [0.1.2] - 2026-12-21

0.1.1 之后：先做**结构重构**（行为不变），再**去 Python 化** + **TypeScript 类型门禁**。数据格式不变（settings schema 3 / library 布局）；**不再需要 Python**；新增 3 个运行期 npm 依赖。

### 去 Python 化

- **不再需要 Python**：删除整个 `python/` 目录（`transcribe.py` / `ytdlp_helper.py` / `qr_svg.py`）；`package.json#files`、CI 的 python job、`verify-pack` 白名单同步移除。
- **二维码 → 纯 JS**：新增 `src/host/media/qr.js`，用 `uqr@0.1.3`（MIT，零依赖）渲染 B 站登录二维码；`account.js` 的 `biliQr` 接口契约不变（`dataUrl` / `ascii`）。
- **yt-dlp → Node 直接调用独立二进制**：重写 `media/youtube.js`（不再写临时 JSON / 不再经 Python）。固定 yt-dlp `2026.12.12`，按平台选官方 release 资产（`yt-dlp.exe` / `yt-dlp_linux` / `yt-dlp_macos`），首次使用下载到 `~/.dsh/vidglean/bin/`，按 `SHA2-256SUMS` 校验；元数据 `-J`、字幕 `--write-subs --sub-format json3`、音视频 `-f ... -o`、封面 `--write-thumbnail`；`getMeta` / `getCaptions` / `download` / `getThumbnail` 导出签名去掉了 `python` 参数。
- **Whisper → sherpa-onnx-node（与 DSH 官方本地 STT 插件同栈）**：新增 `media/whisper.js` + `media/whisper-worker.js`；Whisper ONNX int8 + Silero VAD；模型清单（tiny/base/small/medium/large-v3）带大小与 SHA-256，4 MiB 并发 Range 下载 + 大小/SHA-256 校验 + `https-proxy-agent` 支持代理；`asrTranscribe` 改为 spawn worker 子进程（`signal` → `child.kill()`，超时 1h）；导出 `{language,duration,segments}` 契约不变。
- **环境自检**：`environment()` 去掉 python / qrcode 探针，改为 `asr: { ok, engine: "sherpa-onnx-whisper", model, modelReady, native }`、`ytDlp: { ok, version, bin, error }`、`qrcode: { ok, engine: "uqr" }`；`media/exec.js` 删除 `defaultPython`。
- **新增运行期 npm 依赖（3 个）**：`uqr@^0.1.3`、`sherpa-onnx-node@^1.13.8`（按平台 optionalDependencies 自动装预编译二进制，无需编译器）、`https-proxy-agent@^7.0.5`。
- **质量取舍（实测）**：同段 296 s 音频、Whisper small int8：旧 faster-whisper 84 段 vs sherpa 98 段，归一化 bigram Dice 0.69（OpenCC 简繁归一后 0.79）；`@huggingface/transformers` q8 为 0.87 / 0.94，但 node_modules 463 MB + 模型 240 MB（未采用）。复杂中文场景可改用 `medium` 模型（~940 MB）或 `base` / `small` 在设置里切换。

### TypeScript 类型门禁（不迁 TS）

- 官方 dsh-doc 的插件模板是普通 ESM JS，不要求 TypeScript；本项目保持 JS 运行时 + JSDoc 类型，加 `tsconfig.json`（`allowJs` + `checkJs` + `noEmit`，`strict:false`）与 `npm run typecheck`，并进入 `npm run check`（CI 6 个矩阵自动继承）。
- 覆盖 `index.js`、`src/host/**`、`scripts/**`、`test/**`；`src/client/**` 是同一闭包的分片，不纳入 tsc。
- 首轮 154 条类型错误清零：补 `Option` bag JSDoc（`exec.run`、`streamCompletion`、`bili.*`、ingest 选项、AI task opts 等）；`src/host/shared/types.js` 提供共享 typedef；修掉 `tools.js` 中 schema 不存在的 `args.q` 与 `transcode.js` 传入的 `run({log})` 遗留选项；`abortError` 用 `Object.assign` 保留类型。
- 新增 devDependencies：`typescript@^7.1.2`、`@types/node@^20.19.43`。

### 测试与文件

- 新增 `test/host/qr.test.mjs`、`test/host/youtube.test.mjs`、`test/host/whisper.test.mjs`；用例 66 → 74。
- 实测：`npm run check` 全绿（build:check、format:check、typecheck、lint、74 tests、verify:pack）；yt-dlp 独立二进制真实 `-J` / 字幕 / 音频下载 / 封面；sherpa whisper worker 对 296 s 音频出 98 段（53 s）。
- Linux 原生转写实测（Node 22.24，Debian bookworm 容器）：`sherpa-onnx-linux-x64` 加载成功；`ensureWhisperModel` 下载 tiny 模型 → `transcribeWav` 15 s 音频 3 段（约 1.4 s，Worker 子进程路径）→ 整包 `npm run check` 通过。macOS 未实测（无环境）。
- CI 6 矩阵（ubuntu + windows × Node 20/22/24）在 `6ae8679` 上通过。升级后旧 faster-whisper 模型（CTranslate2）与旧 `venv/` 不再被读取，可删。

### 结构重构：按域分层（不改行为）

结构清理：功能、HTTP API、错误文案与数据格式均不变。

#### 按域分层（高内聚低耦合）

- **宿主按域拆目录**（`src/host/` 下 7 个域 + 3 个入口薄壳）：`shared/`（abort、errors、clock、constants、version）、`library/`（store、knowledge）、`media/`（exec、transcode、ingest-bili、ingest-ytdlp、bili、youtube、platforms、ids）、`ai/`（llm、prompts、json、timestamps、summarize、notes、cards、quiz、ask、markdown）、`settings/`（settings、validate、cookie-files）、`runtime/`（state、jobs、environment、account、storage）、`http/`（http、router、routes/*）。根保留 `ops.js` / `tools.js` / `format.js` / `pipeline.js`（18 行分发器）。
- **拆掉 `analyze.js`**（416 行 → `ai/*` 10 个模块）与 **`pipeline.js`**（568 行 → `media/exec.js`、`transcode.js`、`ingest-bili.js`、`ingest-ytdlp.js`、`platforms.js` + 18 行 `pipeline.js`）；删除兼容 barrel，调用方直接 import 新模块。
- **切断跨层依赖**：`StudyError`、`clock` 下沉 `shared/`（AI 不再 import pipeline）；`knowledge` 只依赖纯函数 `ai/markdown.js`；`runtime/environment.js` 与 `http/routes/{settings,account}.js` 改用 `media/exec.js`；`ops.js` 的 quiz/chat/notes.md/exports 读写全部收口到 `library/store.js` 的访问器（`loadVideo/readQuiz/writeQuiz/readChat/appendChat/writeVideoNotes/writeExportSnapshot/cleanExportSnapshots`）；jobs Map 的查询收口为 `hasRunningJobs/findRunningJobFor/clearFinishedJobs`。
- **修 `tools.js` 的 ctx 遮蔽**：`toolsFor(ctxRefArg, deps)` 真正使用传入的 ctxRef（旧版局部 `const ctxRef = ctxRefRef.current` 遮蔽了形参）；`resolveIdFromUrl(url,{cookie})` 迁到 `media/ids.js`，cookie 由 tools 显式传入。
- **测试**：新增「host 分域 + 依赖方向」断言；`release.test.mjs` 旧名扫描改为递归（之前只扫一层，子目录会漏）；回归基线 **66 用例**（新增 1 个结构测试 + 1 个 state 槽位派生测试；原 64）。
- **客户端按领域分子目录**：`src/client/{lib,views,settings}/` —— `lib/{api,format,markdown}.js`；`views/{views-study,views-session}.js`（原 `views-ask.js` 改名，4 个组件只有 1 个是 ask）；`settings/{common,bili,youtube,transcribe,storage,router}.js`（原 `settings-common|settings-*|settings-view`）。只移动/改名、不动内容，构建产物 `client.js` 字节不变（SHA-256 `5509F874…54E310`）；`build-client.mjs` 递归枚举分片；客户端测试的 37 个 hook 槽位改为从 `state.js` 源码派生（不再硬编码下标），并成为独立第 7 个客户端测试（总 66）。
- **文档**：README 新增「为什么需要 Python？」「依赖方向」与分域目录树；`docs/ARCHITECTURE.md` §2 重写为分域模块表 + 依赖规则；修 README lint 范围（仍写 lib）、`/status` 路径说明、环境变量清单（补 HF_ENDPOINT/代理/DSH_HOME）等文档漂移。
- **发布门禁**：`check` 改为先跑只读 `build:check`（`node scripts/build-client.mjs --check`，不重写 `client.js`），所以「改了 src/client 忘提交构建产物」现在会被 CI 抓到；`bump.config.mjs` 的 `execute` 由只跑 `verify:pack` 改为 `npm run check`；`release.test.mjs` 的版本断言不再写死 `0.1.1`，改读 `package.json` 并校验 `package-lock.json` 一致（下个版本 bump 后不会再红）。
- **打包校验**：`verify-pack.mjs` 改为递归扫描 `src/host`，并对 `src/host/**`、`python/**` 做严格白名单集合断言（多余文件即失败）；本机绝对路径正则覆盖任意盘符与 POSIX 家目录。

#### 结构重构 · Changed

- **宿主拆分**：删除 1389 行的原 `lib/index.js`（拆分后宿主模块放在 `src/host/`）；根 `index.js` 只做装配（`apply(ctx)` / `name` / `inject` / `VERSION`）。其余拆为 `src/host/router.js`、`src/host/routes/*`（status / library / storage / account / settings / jobs）、`src/host/tools.js`、`src/host/ops.js`、`src/host/jobs.js`、`src/host/state.js`、`src/host/environment.js`、`src/host/account.js`、`src/host/storage.js`、`src/host/http.js`、`src/host/validate.js`、`src/host/format.js`、`src/host/version.js`、`src/host/constants.js`。测试不再依赖 `__testOps` 门面。
- **客户端拆分**：`client/client.js`（2195 行）拆为 `src/client/*.js` 19 个分片（无数字前缀）（loader 外壳 / CSS / api / format / markdown / state hook / actions 工厂 / 独立 view 组件 / 独立 settings 组件 / app-shell / StudyApp 容器（1874 → 186 行） / apply），新增 `scripts/build-client.mjs`（拼接 + Prettier）生成根 `client.js`；`npm run build` 与 `npm run check` 均会先构建。
- **工具定义改回官方依赖**：删除 vendored 的 `lib/define-tool.js`（813 行），改为 `import { defineTool } from '@deepseek-ai/dsh-tools'`；`package.json` 增加 `peerDependencies["@deepseek-ai/dsh-tools"]="^0.3.0-rc.4"` 与同名 devDependency。
- **入口与打包**：`main` / `exports["."]` → 根 `index.js`，`exports["./client"]` → 根 `client.js`；`files` 相应调整（不再打包 `client/` 或 vendored 文件）；`scripts/verify-pack.mjs` 按 `src/host/`、`src/host/routes/` 实际文件生成必含清单。
- **测试布局**：`test/*.test.mjs` → `test/host/*.test.mjs`；新增 `test/client/` 客户端静态测试（构建一致、语法、loader/slot 契约）。
- **目录命名**（同日第二轮整理）：`lib/` → `src/host/`（与 `src/client/` 成对，所有宿主实现都在 `src/` 下）；`py/` → `python/`（直白命名）；客户端 19 个分片去掉 `01-` 一类数字前缀，改为语义文件名（`bundle-header` / `styles` / `api` / `format` / `markdown` / `state` / `video-actions` / `settings-actions` / `views-study` / `views-ask` / `settings-*` / `app-shell` / `study-app` / `panel-apply`），拼接顺序由 `scripts/build-client.mjs` 的 `CLIENT_ORDER` 显式声明，不再靠文件名排序。
- **文档**：`README.md`、`docs/ARCHITECTURE.md`、`docs/PROVENANCE.md`、`THIRD-PARTY-NOTICES.md` 按新结构更新；`docs/design/` 两份设计稿移出插件仓库归档（未实施，不进发布包）；CHANGELOG 只保留发布版本记录（0.5.0 及更早内部迭代见 git 历史）。
- **格式/检查**：`eslint.config.mjs` 与 `.prettierignore` 按新布局调整（ESLint 覆盖 `index.js`、`src/host/**`、`test/`、`scripts/` 与构建后的 `client.js`；`.prettierignore` 忽略 `client.js` 与 `src/client` 分片，分片由 `scripts/build-client.mjs` 在拼接后统一 Prettier 格式化）。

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
- 源码注释/文档漂移：`ARCHITECTURE.md` 模块行数按 0.1.1 实测更新（补 `src/host/abort.js`、测试 7 文件 1054 行 58 个用例）；`.prettierignore` 不再排除 `docs/ARCHITECTURE.md` 与 `CHANGELOG.md`。

### Changed

- CI 矩阵加 `windows-latest`：`os: [ubuntu-latest, windows-latest] × node [20.x, 22.x, 24.x]`（POSIX-only bug 漏检的根因）。
- 修 `.gitattributes` 的 UTF-8 BOM 与 CRLF：此前文件首行带 BOM 使 `* text=auto eol=lf` 规则不生效，Windows CI 检出为 CRLF、Prettier 检查 32 个文件全报错；去掉 BOM/CRLF 后规则生效，Windows 6 个矩阵全部通过。
- `npm run lint` 改为 `eslint . --max-warnings=0`（警告即失败）。
- 测试：44 → **58** 个 node:test（新增 `test/abort.test.mjs` 5 个、API 校验/413/真实 delete/取消 5 个、工具 signal 2 个）；打包 26 文件（新增 `src/host/abort.js`）。

### Design

- `docs/design/01-ui-compliance-design.md`（locale / 主题 token / ConfirmDialog / 进度条四项合规设计与 L0–L6 分批实施计划）。
- `docs/design/02-architecture-roadmap.md`（PlatformAdapter、存储与索引、jobs、RAG、Config、安全与取消的演进路线）。
- 这两份设计稿已随结构重构移出插件仓库（归档、未实施）。

## [0.1.0] - 2026-12-20

首个公开版本。此前 0.5.0 / 0.6.0 为未发布的内部迭代（记录保留在下方作为开发历史），0.1.0 统一按首个公开版本发布。

### Added

- `src/host/settings.js`：设置 schema 3；登录凭据改存 DSH 凭据库的 grant 记录 `dsh-vidglean/bilibili` 与 `dsh-vidglean/youtube-cookies`；schema 2 → schema 3 自动迁移；DSH 凭据服务不可用时保留旧值不丢数据；`withTempYoutubeCookies` 临时文件（0600，用后即删）与陈旧临时文件清理。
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
- `src/host/pipeline.js` 删除无意义自赋值；清理 ESLint 警告（未用变量/转义等）。

## 更早的内部迭代（未发布）

0.1.0 之前的 0.5.0 / 0.4.0 等均为未发布内部迭代；逐条记录保留在 git 历史中（v0.1.0 tag 之前）。0.1.0 起为本项目首个公开版本。
