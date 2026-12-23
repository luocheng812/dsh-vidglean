# 架构（VidGlean / 观笺 0.6.0）

> 以 0.6.0 为准（当前版本）。以下按时间顺序的沿革数字均为当时版本，不代表当前；0.1.0 是首个公开版本（此前内部版本号 0.5.0/0.6.0 未发布）。0.6.0 完成了全量去旧名与数据目录统一到 `~/.dsh/vidglean`；0.1.1 修复路径/取消/缓存/校验问题并补 Windows CI；0.1.2 去掉 Python（uqr / 独立 yt-dlp / sherpa-onnx Whisper）+ JSDoc 类型门禁 + 结构重构；0.2.0 可靠性 / 可见质量：任务持久化与进度、搜索 / RAG、长视频分块总结、PlatformAdapter、下载续传、客户端 i18n / 对话框 / 主题 token；0.3.0 长视频分块产物、复习状态 / 合辑 / 知识包导入、VTT/SRT 字幕、utm 归一 + 旧 id 别名、缓存清理、client tsc；0.3.1：meta 并发写锁（`withMetaLock` / `updateMeta` / `patchMeta` / `mergeIngestMeta`）+ pnpm 迁移 + ops 测试 + 文档对码（无新功能、无 schema 变更）；0.3.2/0.3.3：修 job 清理与落盘竞态（0.3.2 把删除排到 `writeChain`；0.3.3 找到真根因：`status` 先变 `done` 而 `finishedAt` 在 `finally` 才设，另一 job 的 `pruneJobs` 会先删掉 `finishedAt` 仍为 null 的项，随后它的 finalizer 又把文件写回来——现在 `finishedAt` 与状态同微任务设置、`pruneJobs` 只算有 `finishedAt` 的 settled job、`settleState` 对已被 prune 的 job 不再落盘）。
>
> 0.1.1 之后做了一轮**不改行为的结构重构**：宿主原 `lib/index.js`（1389 行）拆成根 `index.js` + `src/host/*` 模块；客户端 `client/client.js`（2195 行）拆成 `src/client/*` 分片并由 `scripts/build-client.mjs` 构建成根 `client.js`；原 `lib/define-tool.js` 的 vendored 副本删除，改用官方 `@deepseek-ai/dsh-tools` peer 依赖；设计稿移出仓库。**随后按域再分层**：`lib/` → `src/host/`，`py/` → `python/`，宿主模块再分 `shared/ library/ media/ ai/ settings/ runtime/ http/` 七个域（原 `analyze.js` → `ai/*`，原 `pipeline.js` → `media/*` + 21 行分发器）。版本号仍为 0.1.1。
>
> 0.4.0：Agent 工具名改为 **`vidglean`**（Breaking，旧名不保留）；pnpm 强制（`pnpm-workspace.yaml`；0.4.1 起守卫是 `pnpm run verify:pnpm`，0.4.0 的 `preinstall` 已移除）；ESLint 正确性规则加严；tsconfig 启用 5 个 strict 子项；`listVideos`/`searchLibrary` 并发优化 + `shared/map-limit.js`；新增 5 份文档（CONTRIBUTING / SECURITY / TROUBLESHOOTING / GLOSSARY / PERFORMANCE）与 docs 一致性测试。

## 1. 一句话

**一个 DSH 原生「单包双端」插件**：Host（Node，根 `index.js` 装配 + `src/host/*` 模块）向 Agent 注册工具 `vidglean` + 向 Web 注册同源 HTTP API；Client（浏览器，`src/client/*` → 构建为根 `client.js`）是同一包里的原生 React `h()` 面板；本机能力全部在 Node：sherpa-onnx Whisper、独立 yt-dlp 二进制、uqr 二维码；非敏感设置落本机 `~/.dsh/vidglean/settings.json`，登录 Cookie 存 DSH 凭据库。

```
Agent: vidglean(action, …)
        │
        ▼
index.js (apply(ctx))  ──http──►  /api/vidglean/*  ◄──fetch── client.js (src/client/*, React h())
  ├─ src/host/tools.js → toolsFor() → defineTool → tools.register
  ├─ src/host/http/router.js → createApiHandler → webServer.register({kind:'prefix'})
  ├─ src/host/http/routes/* → status / library / storage / account / settings / jobs
  ├─ src/host/runtime/jobs.js: jobs Map: startJob() + GET /job 轮询 + jobConflict
  ├─ src/host/settings/settings.js: settings schema 3 + credential records + migration
  ├─ src/host/runtime/state.js: ctxRefRef / settingsStore / loadSettings / readSecrets
  └─ src/host/ops.js: opIngest / opSummary / opNotes / opCards / opQuiz / opAsk / opLearn / opExport / opDelete
        │                    │                     │
        ▼                    ▼                     ▼
  src/host/media/*          src/host/ai/*              src/host/library/knowledge.js
  platformOf/prepare  ctx.llm.stream        tags / searchLibrary / buildKnowledgePack
  ├─ bili.js          currentRoute          manifest schema dsh-vidglean/knowledge-pack@1
  └─ youtube.js
        │
        ├─ 系统 ffmpeg     ├─ sherpa-onnx-node (Whisper worker)  ├─ yt-dlp 独立二进制
        └─ media/whisper.js + whisper-worker.js · media/youtube.js · media/qr.js
        │
        ▼
  src/host/library/store.js → ~/.dsh/vidglean/library/<id>/*.json + media
```

## 2. 模块职责（按域分层，高内聚低耦合）

宿主按「变化的原因」分域；依赖只能向下，不能反向。共 **60 个宿主模块** + 根 `index.js` = 61 个文件，11,725 行（`src/host` 11,642 + `index.js` 83）；另有 28 个客户端分片 6,068 行、35 个测试文件 623 用例。**这些数字由 `pnpm run docs:counts` 重算（本批实测）；改动 src 后请重跑，下表同。**

```
src/host/
├─ shared/       零业务依赖：abort / errors / clock / constants / version / types / text（tokenizer + 停用词）
├─ library/      磁盘布局的唯一所有者：store（含 quiz/chat/notes.md/exports 访问器）· knowledge
├─ media/        外部世界与子进程：exec · transcode · ingest-bili · ingest-ytdlp · bili · youtube · platforms · ids · adapters（PlatformAdapter 注册表）
├─ ai/           文本 → 模型 → 文本：llm · prompts · json · timestamps · chunks（长视频分块）· summarize · notes · cards · quiz · ask · markdown
├─ settings/     设置 schema 3 + 凭据：settings · validate · cookie-files
├─ runtime/      进程级状态与诊断：state · jobs（持久化 + progress + 恢复） · environment · account · storage
├─ http/         传输层：http · router · routes/{status,library,storage,account,settings,jobs}
├─ ops.js        编排：opIngest / opSummary / opNotes / opCards / opQuiz / opAsk / opLearn / opExport / opDelete
├─ tools.js      vidglean 工具 schema + action 分发（薄壳）
├─ format.js     vidglean 文本结果格式化
└─ pipeline.js   ingest 入口：PlatformAdapter 注册表分发（getAdapter → adapter.prepare）
```

| 域           | 文件                                                                                                                   |                       行数 | 职责                                                                                                                                                                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **shared**   | `shared/abort.js` · `errors.js` · `clock.js` · `constants.js` · `version.js` · `types.js` · `text.js` · `map-limit.js` |                      4–373 | 取消错误/AbortError 判定、`StudyError`、`[mm:ss]` 格式化、API 前缀/TTL、版本号、CJK bigram 分词/停用词。只 import `node:*`。                                                                                                                                                             |
| **library**  | `library/store.js`                                                                                                     |                        619 | `DATA_ROOT`/`LIB_DIR`、`safeId`/`videoDir`、原子写、meta 写锁/字段级 patch（`withMetaLock`/`updateMeta`/`patchMeta`/`mergeIngestMeta`）、`loadVideo`、`readQuiz/writeQuiz`、`readChat/appendChat`、`writeVideoNotes`、`writeExportSnapshot/cleanExportSnapshots`。**磁盘布局只在这里。** |
|              | `library/knowledge.js`                                                                                                 |                      1,044 | 标签规范化、全库正文搜索、只读知识包导出（只依赖 `store` + 纯函数 `ai/markdown.js`）。                                                                                                                                                                                                   |
| **media**    | `media/exec.js`                                                                                                        |                         82 | `findFfmpeg`/`ffmpegLocation`/`run`（带 timeout/abort 的子进程封装）。                                                                                                                                                                                                                   |
|              | `media/transcode.js`                                                                                                   |                        107 | `asrTranscribe`（spawn whisper-worker，可 kill）、`muxAudioVideo`、`extractAudioWav`。                                                                                                                                                                                                   |
|              | `media/whisper.js` · `whisper-worker.js`                                                                               |                   443 · 18 | sherpa-onnx Whisper + Silero VAD、WAV 解析、ONNX 模型清单/Range 下载/校验。                                                                                                                                                                                                              |
|              | `media/qr.js`                                                                                                          |                         14 | uqr 渲染 B 站登录二维码 → SVG data URL。                                                                                                                                                                                                                                                 |
|              | `media/ingest-bili.js`                                                                                                 |                        417 | B 站 ingest：元数据 → 字幕或本机 ASR → 可选媒体。                                                                                                                                                                                                                                        |
|              | `media/ingest-ytdlp.js`                                                                                                |                        293 | YouTube / generic ingest：yt-dlp → json3/vtt/srt 字幕或 ASR → 可选媒体。                                                                                                                                                                                                                 |
|              | `media/bili.js` · `youtube.js`                                                                                         |                  644 · 859 | 上游适配器（API/WBI/字幕/DASH/扫码；yt-dlp 元数据/字幕/下载/封面）。                                                                                                                                                                                                                     |
|              | `media/platforms.js` · `ids.js`                                                                                        |                    26 · 19 | `platformOf`/`labelOf`；`resolveIdFromUrl(url,{cookie})`。                                                                                                                                                                                                                               |
|              | `media/adapters.js`                                                                                                    |                        195 | PlatformAdapter 注册表：平台识别、id 解析与 ingest 分发。                                                                                                                                                                                                                                |
| **ai**       | `ai/llm.js`                                                                                                            |                         54 | `currentRoute`、`streamCompletion`。                                                                                                                                                                                                                                                     |
|              | `ai/prompts.js`                                                                                                        |                         82 | 元信息块、`transcriptForPrompt`（长度预算）、10 套系统提示词（含分块 map/reduce）。                                                                                                                                                                                                      |
|              | `ai/json.js` · `timestamps.js`                                                                                         |                    71 · 85 | 容错 JSON 解析 / normalizeNotes；时间戳吸附修复。                                                                                                                                                                                                                                        |
|              | `ai/summarize.js` · `notes.js` · `cards.js` · `quiz.js` · `ask.js`                                                     | 97 · 217 · 124 · 144 · 379 | 五个生成任务（各自只 import `ai/*` 与 `shared/*`）。                                                                                                                                                                                                                                     |
|              | `ai/markdown.js`                                                                                                       |                         67 | `renderNotesMarkdown`（纯函数，只依赖 `shared/clock.js`）。                                                                                                                                                                                                                              |
|              | `ai/chunks.js`                                                                                                         |                        406 | 长视频分块：字符预算、transcript 签名、分块缓存与 `runChunkMap`。                                                                                                                                                                                                                        |
| **settings** | `settings/settings.js`                                                                                                 |                        418 | schema 3 读写、凭据 grant 记录、schema 2 迁移。                                                                                                                                                                                                                                          |
|              | `settings/validate.js` · `cookie-files.js`                                                                             |                    36 · 24 | `POST /settings` 校验；临时 cookies 文件（0600，用后即删）。                                                                                                                                                                                                                             |
| **runtime**  | `runtime/state.js` · `jobs.js`                                                                                         |                   24 · 448 | `ctxRefRef` + `settingsStore` 单例；持久化任务 Map、互斥、进度、恢复与查询函数。                                                                                                                                                                                                         |
|              | `runtime/environment.js` · `account.js` · `storage.js`                                                                 |               79 · 42 · 84 | 环境探测缓存、B 站登录态、存储统计。                                                                                                                                                                                                                                                     |
| **http**     | `http/http.js` · `router.js`                                                                                           |                    32 · 72 | JSON/2 MiB body；35 条路由表 + 统一错误边界。                                                                                                                                                                                                                                            |
|              | `http/routes/*.js`                                                                                                     |                     43–484 | status / library / storage / account / settings / jobs / yt-login 的 handler。                                                                                                                                                                                                           |
| **编排**     | `ops.js`                                                                                                               |                        391 | 10 个 `op*`：两条入口共用。                                                                                                                                                                                                                                                              |
|              | `tools.js` · `format.js` · `pipeline.js`                                                                               |              282 · 68 · 21 | 工具定义与分发；文本格式化；`prepare` 分发器。                                                                                                                                                                                                                                           |
| **客户端**   | `src/client/**/*.js`（28 片，4 个子目录）                                                                              |                     10–449 | 见 §10；`client.js` 为构建产物。                                                                                                                                                                                                                                                         |
| **测试**     | `test/host/*.test.mjs` + `test/client/*.test.mjs`                                                                      |        623 用例（35 文件） | `node --test`。含 QR / yt-dlp / Whisper / 类型门禁测试；0.6.0 实测，**以 `pnpm run docs:counts` 输出为准**。                                                                                                                                                                             |

### 2.1 依赖方向（必须成立；`test/host/release.test.mjs` 有断言守住）

```
index.js → http/router, tools, runtime/state, library/store, shared/*
http/, tools, ops.js  →  全部下层（组合根）
runtime/  →  shared, library/store, settings/*, media/{exec,youtube,bili}, ai/llm
media/    →  shared, library/store, settings/cookie-files（仅 ingest 用）
ai/       →  shared（纯子集）; ai/llm → shared; ai/ingest 生成器 → ai/{llm,prompts,json,timestamps}
library/  →  shared; knowledge → ai/markdown（纯函数，不 import 其余 ai）
settings/ →  shared
shared/   →  node:* only
```

- **AI 不再依赖 media**：`StudyError` 与 `clock` 下沉到 `shared/`，`analyze.js` 的 7 份职责拆成 `ai/*`，`knowledge` 只依赖纯 `ai/markdown.js`。
- **诊断不再依赖整条 pipeline**：`runtime/environment.js`、`http/routes/{settings,account}.js` 直接 import `media/exec.js`。
- **单一所有者**：quiz/chat/notes.md/exports 快照只经 `library/store.js`；jobs Map 的查询经 `runtime/jobs.js` 的 `hasRunningJobs/findRunningJobFor/clearFinishedJobs`。
- **工具不再遮蔽 ctx**：`toolsFor(ctxRefArg, deps)` 用传入的 `ctxRef`（修复旧版 `tools.js:68` 局部变量遮蔽形参、真实使用全局 `ctxRefRef.current` 的问题）；`resolveIdFromUrl` 迁到 `media/ids.js`，cookie 由 `tools.js` 显式传入。
- `pipeline.js` 只保留 21 行的 `prepare` 分发；`analyze.js` 兼容 barrel 已删除（新代码直接 import `ai/*`）。
- **无环**：`shared` 是叶子；`library`/`ai` 不反向 import `media`/`runtime`；`runtime → media` 单向。

### 2.2 为什么不再需要 Python（Unreleased，去 Python 化）

0.1.1 及以前，三件本机能力借 Python 子进程（faster-whisper / yt-dlp / qrcode）。本轮把三条全部改回 Node，`python/` 目录已删除：

1. **无字幕语音转写** —— `media/whisper.js` + `media/whisper-worker.js`：`sherpa-onnx-node@1.13.8`（预编译 N-API，无 node-gyp）+ Whisper ONNX int8 + Silero VAD。这是 DSH 官方本地 STT 插件（`dsh-experimental-speech-to-text-sensevoice`）的同一套原生运行时；模型从 `csukuangfj/sherpa-onnx-whisper-<size>` 拉取（small int8：encoder 107.2 MiB + decoder 250.1 MiB + tokens 0.8 MiB + VAD 1.7 MiB ≈ 360 MiB，SHA-256 校验）。一次 decode ≤ 30 s，所以先用 Silero VAD 切块（≤ 28 s）。
   同步原生解码放在独立子进程（`whisper-worker.js`）：父进程 `signal.abort` / 超时 → `child.kill()`；JSON 落盘契约仍是 `{language,duration,segments:[{start,end,text}]}`。
2. **YouTube / generic 解析下载** —— `media/youtube.js` 直接 spawn 官方独立 `yt-dlp` 二进制（版本 pin 2026.12.12，按平台选 asset，首次使用下载到 `~/.dsh/vidglean/bin/`，校验 `SHA2-256SUMS`）。`-J` 元数据、`--write-subs --sub-format json3/vtt/srt/best` 字幕、`-f ... -o` 媒体、`--write-thumbnail` 封面。**只是去掉了 Python 解释器，yt-dlp 本身仍保留**（1000+ 站点）。
3. **B 站登录二维码 → SVG** —— `media/qr.js`：`uqr`（MIT，纯 JS，零依赖）生成 SVG data URL 与 Unicode 回退。

Node 运行期 npm 依赖 3 个：`uqr`、`sherpa-onnx-node`（按平台可选依赖，Windows x64 约 22 MB）、`https-proxy-agent`（模型 Range 下载走系统代理）。其余是运行时自动下载的外部二进制/模型（`bin/yt-dlp.exe` ~23 MB、`models/` ~360 MiB）。
**已知取舍**：sherpa-onnx Whisper 的识别结果与旧 faster-whisper 不完全一致（同段 296 s 音频：段数 98 vs 84，归一化 bigram Dice 0.69，OpenCC 简繁归一后 0.79；`@huggingface/transformers` q8 可到 0.87/0.94，但 node_modules 463 MB + 模型 240 MB）。选 sherpa 是因为它与 DSH 官方同栈、依赖小、无编译；模型可从设置里换 `medium` 提升质量。

### 2.3 类型检查（不迁 TS，用 JSDoc + `tsc --noEmit`）

- **官方不要求插件用 TypeScript**：dsh-doc 的 Host 插件模板是普通 ESM JS（`index.js`/`client.js`），交付校验口径是「JavaScript 语法 + manifest」。官方自家包用 TS 源码 + `lib/*.js` + `lib/types/*.d.ts` 是 monorepo 内部选择。
- 本项目保留 JS 运行时 + JSDoc 类型：`tsconfig.json`（`allowJs` + `checkJs` + `noEmit`，`strict:false`）覆盖 `index.js`、`src/host/**`、`scripts/**`、`test/**`；`tsconfig.client.json` 另外把构建产物 `client.js` + `types/client-globals.d.ts` 纳入检查；`pnpm run typecheck` 依次跑两个 tsconfig（`tsc -p tsconfig.json && tsc -p tsconfig.client.json`），已进入 `pnpm run check`。
- **0.4.0 起启用 5 个 strict 子项**（host + client 两个 tsconfig，均为 0 error）：`strictFunctionTypes`、`strictBindCallApply`、`noImplicitReturns`、`noUncheckedIndexedAccess`、`noUnusedLocals`。`noImplicitAny`（约 1255 条）与 `strictNullChecks`（约 300 条）仍未开，`strict:false` 保留；这是已知技术债，按域分批清，不假装已 strict。
- `src/client/**` 是同一闭包的分片（独立解析会失败），不直接纳入 tsc；由构建脚本产出 `client.js` 后再整体检查（strict:false，已纳入 `pnpm run typecheck`）。
- 首轮清掉 154 → 0 条错误（含修掉真问题：`tools.js` 里 schema 没有的 `args.q`、`transcode.js` 传了不存在的 `run({log})` 选项）。

### 2.4 包管理（pnpm，0.3.1 起）

- `packageManager: pnpm@12.30.1`；lockfile 是 `pnpm-lock.yaml`（lockfileVersion 9；pnpm 12 写多文档 YAML：第 1 份是 packageManagerDependencies，第 2 份是 importers/packages）。`package-lock.json` 已删。
- CI：`actions/checkout@v7` + `pnpm/action-setup@v6`（版本取自 packageManager）+ `actions/setup-node@v7` 的 `cache: pnpm` + `pnpm install --frozen-lockfile` + `pnpm run check`；矩阵 ubuntu/windows × Node 22/24/26。
- 严格布局暴露了一个**幻影依赖**：`test/client/client-modules.test.mjs` 直接 import `espree`，此前靠 eslint 的传递依赖「碰巧」解析；pnpm 下已显式声明为 `devDependencies`（`espree@^11.2.0`）。
- `verify-pack.mjs` 改用 `pnpm pack --pack-destination <临时目录>` 取真实 tarball 清单与体积（`pnpm pack` 的 JSON 无 unpackedSize）。`bump.config.mjs` 只 bump `package.json`：pnpm-lock 没有 root 版本字段，文本替换会把 `0.3.0-rc.4` 这类依赖 pin 也改掉。
- **0.4.0 起依赖强制**：`pnpm-workspace.yaml` 设 `verifyDepsBeforeRun: error`（node_modules 过期时 `pnpm run`/`pnpm exec` 直接报错）、`engineStrict: true`、`strictPeerDependencies: true`、`autoInstallPeers: false`（lock 的 `settings.autoInstallPeers` 也是 false）、`strictDepBuilds: true`。**0.4.1 起**守卫改为 `pnpm run verify:pnpm`（`node scripts/check-pnpm.mjs`，看 `npm_config_user_agent` / `npm_execpath` 是否 pnpm）并放在 `pnpm run check` 第一步；0.4.0 曾用 `preinstall` + `scripts/check-pnpm.mjs`，但 `scripts/` 不进 tarball，消费者 `npm install` 必败，故移除；tarball 不再带 install 期生命周期脚本。`test/host/release.test.mjs` 有正反例断言。
- 原生依赖 `sherpa-onnx-node` 在 pnpm 布局下加载正常（已实测 `import('sherpa-onnx-node')`）；无需 build-script 审批（其无 install 脚本）。

### 2.5 代码规范与 lint（0.4.0 起加严）

- 格式：Prettier（printWidth 180、单引号、semi、2 空格、LF）；`pnpm run format:check` 全仓。
- ESLint 9 flat config；`eslint . --max-warnings=0`（warning 即失败）。
  - 全文件（含生成的 `client.js`）：`eqeqeq`、`no-var`、`prefer-const`、`no-throw-literal`、`no-return-await`、`no-unneeded-ternary`、`no-useless-return`、`no-loop-func`、`no-useless-concat`、`object-shorthand`。
  - 仅宿主/测试/脚本：`prefer-template`、`no-shadow`、`no-param-reassign(props:false)`、`consistent-return`。
  - `client.js` 是 25 个片段拼接的生成物，`src/client/**` 不单独 lint（闭包跨文件），只在重建后整体 lint；`prefer-template` 对其关闭（历史字符串拼接 519 处，单独特化无收益）。
- 类型门禁见 §2.3；JSDoc 用 `@param` / `@returns` 标注公开函数，tsc 的 `checkJs` 兜底。
- 约定：依赖只能向下（§2.1）；磁盘布局只经 `library/store.js`；`shared/` 只 import `node:*`；每个域一个目录、一文件一职责；测试用 `node:test` + `node:assert/strict` + `mkdtemp` 隔离 `VIDGLEAN_HOME`，网络/进程一律注入 fake。详见 `docs/CONTRIBUTING.md`。
- 文档：`test/host/docs.test.mjs` 守 README/docs 相对链接、版本串、当前工具名、5 份新文档存在与 ESLint/pnpm 配置存在；并从 `scripts/docs-counts.mjs` 的 `collectDocsCounts()` 动态取数（host 模块 / 行数、client 分片 / 行数、测试数 / 文件数、路由数、i18n key 数）与本文断言一致；文档头不得残留旧版本带（`0.4.x`/`0.5.x` 等，CHANGELOG 历史除外）；README 必须写 `ask-all`/`topK` 与 meta 锁环境变量，CONTRIBUTING 的宿主测试表必须点名 `test/host/` 下每个测试文件。

## 3. 装配（`apply(ctx)`）

- `export const name = 'dsh-vidglean'`、`inject = ['tools']`、`VERSION` 读 package.json（`src/host/shared/version.js`）。
- `apply(ctx)`（根 `index.js`）：
  - `ctx.inject(['llm','agentDefaultModel'])`：把宿主模型服务挂到 Proxy 上（`runtime/state.js` 的 `ctxRefRef`），供 `ai/llm.currentRoute` 读取；
  - `ctx.inject(['tools'])`：`toolsFor(ctxRefRef).map(t => toolCtx.tools.register(t))` → 只注册 **`vidglean`**；
  - `ctx.inject(['webServer'])`：`createApiHandler(() => ctxRefRef.current)` → `webServer.register({kind:'prefix', path:'/api/vidglean', handler})` → 只注册 **`/api/vidglean`**；
  - 凭据服务通过 `ctx.get('credentials')` 可选读取（不存在时降级，见 §8）；
  - `ctx.effect` / `ctx.inject` 返回 disposer，卸载时注销工具、路由与状态。
- Client 侧（`src/client/panel-apply.js` → `client.js`）：`ctx.slots.inject('sidebar.panellist')` 注册「观笺」；`ctx.slots.inject('main')` 注册 `StudyApp`；`ctx.effect` 注入 `<style data-dsh-vidglean>`；`window.__ModuleLoader__.load({id:'dsh-vidglean', factory})`。
- 包清单：`main` 与 `exports["."]` → 根 `index.js`；`exports["./client"]` → 根 `client.js`；`dsh.bundle.patch=./cordis.patch.yml`、`dsh.client.platform='web'`、`peerDependencies["@deepseek-ai/dsh-tools"]="^0.3.0-rc.4"`。
- 宿主测试从具体模块导入（`index.js` 的 `apply`、`src/host/runtime/{jobs,environment,state}.js`、`src/host/settings/validate.js`、`src/host/library/{store,knowledge}.js`、`src/host/media/{youtube,platforms}.js`、`src/host/ai/{llm,prompts,json}.js`、`src/host/ops.js` 等），不再有 `__testOps` 测试门面。

## 4. 两条入口、一套 op

### 4.1 Agent 工具 `vidglean(action, …)`

| 类别   | action                                                | 行为                                                                                                                                                      |
| ------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 取材   | `ingest`                                              | 只转写、不调模型（`opIngest` → `prepare`）→ 返回 `formatIngestResult`                                                                                     |
| 一条龙 | `learn`                                               | `opLearn`：ingest → summary → notes → cards → quiz；每步 try/catch，失败记 `*Error` 不中断                                                                |
| 分步   | `summary / notes / cards / quiz`                      | 调对应 analyze 函数 → 写 JSON → 更新 meta 摘要字段                                                                                                        |
| 追问   | `ask`                                                 | `rankSegments(transcript.segments, question, 10)` → 带 `[mm:ss]` 引用的回答 → 追加 `chat.json`；不带 id/url 时走 `ask-all`                                |
| 跨视频 | `ask-all`                                             | `opAskAll`：跨多个视频检索并回答（`topK` 默认 4、`perVideo` 默认 4，可加 `platform`/`tag`/`collection` 筛选）→ 带 `[#n mm:ss]` 来源引用；不写 `chat.json` |
| 阅读   | `list / show / doctor`                                | 资料库列表 / 单条详情 / 依赖自检                                                                                                                          |
| 管理   | `search / tag / pack / import-pack / export / delete` | 全库正文搜索；写 tags；知识包（`ids` 数组可选）；导入知识包（`dir`/`overwrite`）；`notes.md`；删目录+该 id 的 exports 快照                                |

`execute(args, exec)` 把调用方拥有的 `exec.signal` 透传到 op 与子进程（`AbortError` 会原样抛出，由 DSH 归类为 `ABORTED`，不再写成错误文本）；其余异常统一转成 `VidGlean（观笺）出错（CODE）：…` 文本 + 最近 8 条日志。`timeoutMs` 1 小时。`toolsFor(ctxRef, deps)` 支持注入 op 实现，用于回归测试。

### 4.2 Web API `/api/vidglean/*`（同源、无框架）

- **读**：`GET /status`、`/library`、`/video?id=`、`/cover?id=`、`/account`、`/storage`、`/search?q=&platform=&tag=&limit=`（limit 1–100）、`/jobs`（最近 30）、`/job?id=`、`/knowledge-home`（首页聚合：统计 / 今日复习清单 / 跨视频概念索引 / 最近 5 条）、`/media?id=&kind=video|audio`（本地媒体流：支持单段 `Range`，200/206 + `Content-Range`，越界 416；词法 + realpath 双检只允许 `library/<id>/` 内文件）。
- **写**：`POST /settings`（仅 `asrModel/language/keepMedia/provider/model/youtubeProxy/youtubeMaxHeight/genericProxy/genericMaxHeight/youtubeBrowser`；其他键 400 `BAD_SETTING`；值类型/范围也校验：asrModel 枚举、youtubeMaxHeight/genericMaxHeight ∈ {360,480,720,1080}、youtubeBrowser ∈ 空|chrome|edge|firefox|brave|chromium|opera|vivaldi、language 枚举、proxy 形如 `http[s]://` 或 `socks5://`、keepMedia 布尔）、`/bili-qr`、`/bili-qr-poll`、`/bili-sessdata`、`/bili-logout`、`/youtube-cookies`、`/yt-test`、`/video-tags`、`/video-review`、`/knowledge-pack`、`/knowledge-pack-import`、`/ask-all`、`/open-folder`、`/storage/clean`、`/jobs`、`/jobs/cancel`、`/jobs/clear`。
- 统一响应：`{ ok:true, value }` / `{ ok:false, error, code? }`；404/400/409/413/500 有对应 HTTP 状态；`readBody` 上限 2 MiB（超出 413 `BODY_TOO_LARGE`）。`/status` 与 `/account` 只返回 `hasCookie` / `hasYoutubeCookies` 等布尔与字节数，不返回 Cookie 值或路径。
- **性能**：`environment()` 要顺序 spawn FFmpeg、探测模型文件与 yt-dlp（3 个探针），`/status` 用 60s TTL 缓存 + in-flight Promise 去重；`?fresh=1` 强制重探（客户端「重新检测依赖」按钮）；`accountInfo` 的 B 站登录态同样缓存 60s。`/doctor` 仍直接探测。`/status.env.youtube` 同时给出 `genericProxy`（`genericProxy` 空则回退到已解析的 YouTube/自动代理）、`genericProxyConfigured`、`genericMaxHeight`；`POST /yt-test` 传 `platform:'generic'` 时按 `genericProxy → youtubeProxy → 自动探测` 选代理（`body.proxy` 显式值优先）；`opIngest` 以 `getAdapter(input)` 的真实适配器为准，`params.platform` 只是识别失败时的提示（不让 HTTP 传旧 platform 选错代理/画质/cookies）。
- **任务队列**：`POST /jobs {action, …}` → `startJob` 把任务存进内存 `Map`：`{id, action, params, status: running|done|error|cancelled, logs[≤200], result, error, startedAt, finishedAt}`；Client `pollJob` 每 1.2 s GET `/job?id=`。job 完成后对 **ingest / summary / notes / cards / quiz / learn** 写结果快照 `exports/<safeId>-<action>.json`（`safeId` 防路径穿越）；**ask / ask-all / export 不写快照**（export 只写 `library/<id>/notes.md`）。
- **跨视频问答两条 HTTP 入口**：`POST /jobs {action:"ask-all", question, topK?, perVideo?, platform?, tag?, collection?}` 是正式 job（`JOB_HANDLERS['ask-all'] → opAskAll`，可 `GET /job` 看进度 / 日志、`POST /jobs/cancel` 取消；无匹配直接返回不调 LLM、不写 `chat.json`）；同步的 `POST /ask-all` 保留兼容（也透传 AbortSignal：请求断开即中止）。`ask-all` 是只读动作，不在 `WRITE_ACTIONS`（不参与 `JOB_CONFLICT`），不在 `AUTO_RESUME_ACTIONS`（重启后 running → `interrupted`）。
- **并发与容量**：`Map` 上限 100（`pruneJobs` 只淘汰已完成的最老条目）；同一视频的写任务互斥、删除前检查运行中 job（409 `JOB_CONFLICT`）；`POST /jobs/cancel {id}` → `AbortController.abort()` → 正在跑的 op 收到 signal → `status='cancelled'`；客户端进度页有「取消任务」按钮。`ask-all` 是读类 job：不与其它写任务互斥，取消信号在检索循环（`retrieveCrossSources`）与 LLM 调用处都会检查。 **`reindex` 为全局独占写**（`WRITE_ACTIONS` 含 reindex）：与任何写任务互斥，`ask-all` 仍可并行。
- **共用 op**：面板「一键学习」走 `/jobs` → `opLearn`；Agent 走 `vidglean learn` → 同一 `opLearn`。无第二套业务逻辑。

## 5. 平台层（PlatformAdapter 注册表）

- 注册表在 `media/adapters.js`：静态 `BUILTIN_ADAPTERS` = **youtube → bilibili → generic**（first match wins），每项 `{ id, label, matches(input), resolveId(input,{cookie,signal}), prepare(input,opts), capabilities }`。
- `pipeline.prepare(input,opts)` 与 `media/ids.resolveIdFromUrl` 都走同一注册表（`getAdapter(input)` / `getAdapterById(opts.platform)`）；未知输入抛 `StudyError('BAD_INPUT', UNRECOGNIZED_INPUT_MESSAGE)`（文案与 0.1.x 一致）。`platformOf` / `labelOf` / `PLATFORM_LABELS` 仍兼容导出。
- 扩展：`registerAdapter(adapter, { before: 'generic' })`（默认插在 generic 兜底前；`before: 'youtube'` 置顶；`before: null` 追加）；`unregisterAdapter(id)` 只删动态注册。无模块顶层 I/O。
- 本地 ID：B 站 `<BV>-p<page>`；YouTube `yt-<11位>`；generic `web-<host>-<hash8>`（URL path+search 的 FNV-1a）。
- **cookie 隔离**：`capabilities.acceptsYoutubeCookies` 仅 youtube 为 true；`needsYoutubeCookies(input)` 供 `opIngest` 决定是否创建 YouTube cookies 临时文件；bilibili / generic 的 prepare wrapper 也会防御性剥离 `cookies`，generic 不再拿到 YouTube cookies。
- **字幕回退（0.3.0）**：`getCaptions` 用 `--sub-format json3/vtt/srt/best`，`parseVtt` / `parseSrt` / `parseCueTime` 解析非 json3 字幕（优先 json3）。**0.5.0 起** `getCaptions` 的临时 `cap.*` 字幕文件在每次尝试结束（成功/空/中止）与每次语言尝试前清掉（`cleanupCaptionFiles`），cache 命中 re-ingest 也清残留；`/storage/clean` 顺带清旧版本遗留的 `cap.*`。
- **generic id 归一（0.3.0）**：`normalizeGenericUrl` / `extractUrlId` 去掉 `utm_*` / fbclid / gclid 等跟踪参数并排序其余 query；`extractUrlIdLegacy` / `genericIdCandidates`；generic `resolveId` 先查旧 id 目录（懒别名），`meta.url` 存归一 URL。
- **诚实边界**：generic 有独立 `genericProxy`（空则回退 YouTube 代理/自动探测）与 `genericMaxHeight`（默认 720，不跟随 YouTube）；字幕支持 json3 / vtt / srt（优先 json3）；无 per-site 凭据（YouTube cookies 全局一个）；需登录 / DRM / 付费站点不可用。

## 6. Ingest 流水线

```
resolve input → 元数据
   ├─ B 站：getView + pickPage → 写 meta.json（保留 prior 的 tags/collections/favorite/studiedAt）
   └─ YouTube/generic：tmpDir 里 yt.getMeta（失败则删 tmp，不留空条目）→ 移入 library 目录 → meta
转写（已有 transcript 且非 force 则跳过）
   ├─ 字幕：B站 CC/AI 或 YouTube/yt-dlp json3 / vtt / srt → transcript.json
   └─ 无字幕：下载音频 → ffmpeg 抽 16k wav（失败直接 ASR_FAILED）→ whisper-worker（sherpa-onnx）→ transcript.json
        └─ 0 段 → StudyError('ASR_EMPTY')（B 站与 YouTube 两条路一致）
meta.status='transcribed'
keepMedia? 下载媒体（B 站 DASH→m4s+m4a→mux mp4；yt-dlp ≤ 设置高度）→ meta.files（只记实际存在且非空的文件）
```

- 临时产物 `.asr.json`、`audio.wav`、`.yt-tmp-*` 用后清；`ensureMedia` 会重试缺失的 mp4。
- **B 站 durl 回退**：`getDash` 失败 / 无音轨 → `getDurl`（`playurl?fnval=1`）下载单文件到 `audio.m4a`（`keepMedia` 时硬链接/复制为 `video.mp4`，`.durl-single` 标记复用）。**0.6.0 起多段 durl**：`pickDurl` 返回 `parts` → 逐段下载到 `.durl-parts/part{i}.m4s` → ffmpeg concat demuxer → `audio.m4a`/`video.mp4`；失败 `DURL_CONCAT`。
- **ASR 语言**：B 站 `lang==='zh'` 且无 `^zh` 字幕 → 自动 `'auto'`；`pickAsrLang(lang, subs)`。
- **yt-dlp maxHeight**：`formatArgs` 的回退链全部 `height<=h`（无裸 `/best`）；失败提示 `NO_FORMATS`；`--retries 3 --fragment-retries 3`。
- **下载完整性**：`downloadTo` 写 `<dest>.part` 再 rename；`Range` 续传（仅 206 且 Content-Range 对齐才 append）；核对长度（`DOWNLOAD_INCOMPLETE`）；可重试错误退避 2 次；`.part` 保留供下次续传；不覆盖已有完整文件。
- **取消**：`signal` 从 `vidglean` 的 `exec.signal` / job 的 `AbortController` 一路传到 `op*` → `ai/llm.streamCompletion` → `prepare` → `bili.*` 的 fetch `signal` 与 `run` / `runYtDlp` / whisper-worker 子进程 `kill()`；`opLearn` 取消时立刻停止后续步骤而不是把取消记成 `*Error`。
- 重入：已有转写复用（`force` 才重做）；`opDelete` 删目录与该 id 的 exports 快照。
- 错误码：`BAD_INPUT`、`ASR_EMPTY`、`ASR_FAILED`、`NO_AUDIO`、`NO_FORMATS`、`UNSUPPORTED_URL`、`YOUTUBE_*`、`BiliError` 等。

## 7. AI 层

- **路由**：`currentRoute(ctx, settings)`：settings 的 provider+model → 否则 `ctx.agentDefaultModel.currentSelection()` → 否则 `null`（NO_MODEL）。统一走 `ctx.llm.stream({provider, model, system, messages, maxTokens, sessionId})`，`sessionId='vidglean-<id>'`。
- **产物**：summary（7 段 Markdown；超 52000 字符预算时分块 map-reduce，块摘要缓存 `cache/<id>/chunk-summaries.json`，`promptVersion=summary-chunk-v1`）；notes（title/overview/chapters[]/concepts/formulas/tips/takeaways，`normalizeNotes` 容错归一，拒绝空笔记，`repairNotesTimestamps` 吸附到转写片段）；cards（12–20，最多存 40）；quiz（8–12，合并硬上限 20）；ask（BM25-lite 检索 + 时间戳引用）。
- **长视频分块（0.3.0）**：notes / cards / quiz 也超出各自输入预算（52000 / 42000 / 36000）时 map-reduce；块上限 40000 / 36000 / 30000；缓存 `cache/<id>/{notes,cards,quiz}-chunks.json`（schema `dsh-vidglean/<kind>-chunks@1`、`promptVersion=notes-chunk-v1` 等、签名含 transcriptSignature，quiz 还含 notes digest）；逐块原子落盘、可续跑；notes 一次 reduce（失败回退确定性合并）；cards ≤40、quiz ≤20，去重 + 时间序 + 均匀采样；共用 `chunks.js` 的 `runChunkMap` / `readChunkCache` / `writeChunkCache` / `chunkCachePath`。
- `timestamps.js` 的 `snapToTranscript` 用 bigram Dice 相似度吸附（0.3.0 修 `_contain` 对 Map 误用 `.length` 导致恒 0 的 bug）。
- **RAG（`ai/ask.js`）**：`rankSegments` BM25-lite（IDF + 长度归一 + 数字/时间加成；零命中返回 `[]`，不兜底）；`answerQuestion` 零命中不调 LLM、返回 `NO_MATCH_ANSWER`；`citations` 从答案实际出现的 `[mm:ss]` 提取（`citationsFromAnswer`，去重升序，`{t,end,text}`），`retrieved` 为检索片段。
- **长度预算**：`transcriptForPrompt` 严格 ≤ maxChars（头 88% + 尾 12%）；`parseJsonLoose` 容错解析（去 code fence、去尾逗号）。
- **导出**：`renderNotesMarkdown(meta, transcript, summary, notes, quiz, cards)`；`transcript=null` 时不输出「五、原文」。`opExport` 写 `notes.md`。

## 8. 设置、凭据与存储

### 8.1 数据根

`DATA_ROOT = process.env.VIDGLEAN_HOME || join(DSH_HOME, 'vidglean')`，`DSH_HOME = process.env.DSH_HOME || ~/.dsh`。**只有这一个根**：无旧目录回退、无旧环境变量、无 v1 设置迁移。启动时 `ctx.effect(store.ensureRoot())`。

### 8.2 目录

```
~/.dsh/vidglean/
├─ settings.json            # schema 3：{schema:3, bili:{uid,nickname,lastVerifiedAt}, youtube:{proxy,maxHeight}, transcribe:{asrModel,language,keepMedia}, provider, model}
├─ library/<id>/            # 一条视频一个目录
│   ├─ meta.json            # id/platform/title/author/duration/cover/url/stats/tags/collections/favorite/studiedAt/status/transcriptSource/files...
│   ├─ transcript.json      # {source, language, duration, segments:[{start,end,text}]}
│   ├─ summary.json / notes.json / cards.json / quiz.json / chat.json
│   ├─ notes.md             # opSummary/opNotes/opCards/opQuiz 后自动同步；opExport 仍可重写
│   ├─ *.part               # 下载中的断点续传片段（完成后 rename 成目标文件）
│   └─ audio.m4a / video.m4s / video.mp4 / cover.webp / audio.wav(临时)
├─ exports/                 # 任务快照 <safeId>-<action>.json + knowledge-pack-<stamp>/
├─ jobs/<id>.json           # 任务持久化（schema 1；0.6.0 起白名单动作重启自动续跑，其它 running → interrupted）
├─ cache/search-index.json  # 0.6.0 持久搜索索引（gzip+base64；签名失效 + 损坏回退）
├─ cache/embeddings/<id>.json  # 0.6.0 向量索引（schema dsh-vidglean/embeddings@1；chunks[{id,kind,start,end,text,hash,vec(base64 Float32)}]；派生缓存，可删可重建）
├─ cache/<id>/chunk-summaries.json  # summary 分块摘要缓存（签名 + promptVersion）
├─ cache/<id>/{notes,cards,quiz}-chunks.json  # 0.3.0 长视频分块产物缓存
├─ .yt-cookies-*.txt        # 仅 yt-dlp 调用期间存在（0600），结束即删
├─ models/                  # sherpa-onnx-whisper-<size>/ + silero-vad/
└─ bin/                     # yt-dlp 独立二进制（首次自动下载）
```

### 8.3 凭据（DSH credentials）

- 两条 owner-defined grant 记录：`dsh-vidglean/bilibili` → `{version:1, cookie, uid, uname, savedAt}`；`dsh-vidglean/youtube-cookies` → `{version:1, content, savedAt}`。
- 写入只走 `ctx.credentials.modifyRecord(key, mutate)`；清除走 `deleteRecord(key)`。服务通过 `ctx.get('credentials')` 可选读取，不强制 inject。
- `settings.json` **不再含** `cookie`、`youtubeCookies`、`cookiesPath`。`POST /settings` 拒绝 secret 键。
- **schema 2 自动迁移**：`ensureMigrated()` 把旧 `bili.cookie` / `youtube.cookiesPath`（读文件内容）写入凭据库，然后把 settings 重写为 schema 3 并删掉自有的 `youtube-cookies.txt`。幂等。若凭据服务不可用：返回 `blocked`，旧值保留在 settings 供读取，不删数据；`/status` 的 `credentials` 字段反映状态。
- **临时 cookies**：`withTempYoutubeCookies(dataRoot, content, fn)` 用 `randomBytes` 名写 `0600` 临时文件，`finally` 删除；`cleanupStaleTempCookies` 启动时清 24h 以上残留；`/storage/clean` 也清 `.yt-cookies-*` / `.yt-tmp-*` 等临时项。
- 现有凭据记录不会被覆盖式重置：迁移仅在当前记录不存在时写入（`current || {...}`）。

### 8.4 原子写与 ID

- `safeId`：`[^a-zA-Z0-9_-]→_，≤80`，空串抛错；`videoDir(id)` 拒绝空 id（避免等于 LIB_DIR）。
- `atomicWrite`：临时文件 `<file>.<pid>.<Date.now()>.<rand>.tmp` + rename（Windows 瞬时 EPERM/EBUSY 重试 ≤6 次，0.5.0 起）。`settings` 写串行化；chmod 600。
- **job 进程归属（P2）**：job 记录含 `ownerPid`（startJob = 本进程；resume 时改写为本进程）。`recoverJobs` 遇 `ownerPid` 为别的仍存活 pid 的 running 记录 → 跳过（不续跑/不标 interrupted/不写盘），避免第二个 host 把第一个仍在跑的 job 当崩溃重跑；缺 ownerPid / 本进程 / 已死 pid 走原逻辑。
- **跨进程 meta 锁（0.6.0）**：`withMetaLock` 在进程内 promise 队列外再取 `library/<id>/.meta.lock`（`fs.open("wx")` 写 `{pid,ts,token}`，25ms 轮询 / 最长 10s → `META_LOCK_TIMEOUT`；死 pid / >30s / 本进程遗留 pid 视为 stale；finally token 校验 + EPERM 重试释放）。
- `opDelete` 用 `path.relative(LIB_DIR, dir)` 校验包含关系（不依赖 `\` 分隔符；0.1.0 的 `LIB_DIR + '\\'` 前缀在 POSIX 上恒 false 导致删除必失败，已修并有跨平台测试）。
- `listVideos()` 只读每目录 meta 返回 `summaryOf(meta)`；列表按 updatedAt 降序。**0.5.0 起** meta.json 存在但解析失败时不再静默跳过：返回 `id/title=目录名、invalid:true、metaError` 的占位 summary 并 `console.warn` 一次（client 资料库列表显示「meta 损坏」徽章）。
- 搜索：**0.6.0 起**持久索引 `cache/search-index.json`（外层 `{schema: search-index@1, version, savedAt, encoding: gzip+base64}`；entry `{n,s,m,t,k}` = name / 6 文件签名 / meta / 全文 / token 数组）。冷启动读一次；按 `size+mtimeMs+ctimeMs+ino` 签名逐条失效；删除 prune；损坏/版本不符/坏 gzip → 安全回退重建；`store.atomicWrite` 串行写盘；`searchCacheStats()` → `{size,builds,loads,saves}`；`forgetSearchVideo(id)` 由 opDelete 调用。**不是** posting-list 倒排 / 向量索引（仍是每视频 token 数组快照）；无 `knowledge.json` 唯一真源（刻意保留多文件真源）。
- 任务记录与下载 `.part` 会在数据根累积：终态任务保留 50 条（30 天以上未清）；`.part` 只在成功/删除/手动清理时消失。

## 9. 知识库

- **知识库首页聚合（`library/home.js` → `GET /knowledge-home`）**：`buildKnowledgeHome()/knowledgeHome({now})` 只读聚合：`stats`（videos/reviewed/learning/mastered/reviewCount/cards/quiz/chapters/concepts/chat/favorites/collections/lastStudiedAt/lastReviewedAt，来自 listVideos 的 meta + 逐视频读 quiz.json/chat.json/notes.json，坏 JSON 容错 0/[]）；`queue`（≤8；只收有闪卡或自测且非 error/invalid 的视频；排序 learning/new 优先 → 从未复习在前 → 更早的 lastReviewedAt 在前 → cardCount 降序 → id 升序；`reason: new|due|stale`（reviewed 且最近复习 >7 天为 stale）——**是静态清单，不是 SM-2 间隔重复**）；`concepts`（跨视频按 trim+小写去重，`credits`=出现在几个视频，同视频只计一次；credits 降序 → term 升序，≤60）；`recent`（listVideos 前 5 条）。并发读每条最多 16 个文件（`mapLimit(16)`）。
- `normTags`：字符串按 `[,，;；]` 切分、去 `#`、去重、≤30 个。
- `searchLibrary(query,{platform,tag,collection,limit})`：逐条读 meta / notes（含章节、要点、概念、公式、tips、takeaways）/ summary / cards / quiz / transcript，全部词命中的即命中，返回 `metaKnowledge` + snippet（含 `state` / `reviewCount` / `lastReviewedAt`）；**0.6.0 起**走持久索引缓存（见 §8.4），并新增 `searchLibraryScored`（IDF 加权部分匹配，供跨视频问答召回）。
- **跨视频问答（0.6.0）**：`vidglean(action="ask")` 无 id / `action="ask-all"` / `POST /ask-all` / `POST /jobs {action:"ask-all"}` → `opAskAll` → `retrieveCrossSources`（`searchLibraryScored` topK → `rankSegments` 段级 BM25；topK 默认 4、`perVideo` 默认 4（两者范围 1–8）、上下文 ≤12000 字；检索循环检查 `signal`）→ `buildCrossPrompt`（来源 `#1..#n`，要求 `[#n mm:ss]` 引用）→ `answerAcrossVideos` → `parseCrossCitations`（只认已检索来源且在段内/30s 容差）。无匹配 → `NO_CROSS_MATCH_ANSWER` 不调 LLM；跨视频 `chat.json` 不写（无归属）；`perVideo` 同时在 tool schema 与 HTTP body 中。
- **复习状态**：`meta.review={state:new|learning|reviewed|mastered,count,lastReviewedAt}`；`store.REVIEW_STATES` / `normalizeReview` / `setReview`；`POST /video-review {id,state}`；`summaryOf` 带 `state` / `reviewCount` / `lastReviewedAt`。
- **合辑**：`meta.collections`（normTags）可在概览编辑（`POST /video-tags {collections}`），资料库可按合辑筛选；`searchLibrary` 支持 `collection`。
- **知识包导入**：`importKnowledgePack(dir,{overwrite,isBusy})`（`knowledge.js`）校验 manifest / 安全 id / videos/ 路径（含 realpath 防符号链接），默认跳过已存在，`overwrite` 时保留本地用户状态与本地 `status`；**RMW 在 `withMetaLock(id)` 内完成**（新视频先建目录再持锁；锁内复查是否已被并发导入）；新导入视频 `status='new'`、`transcriptSource=null`（包内无转写）；`POST /knowledge-pack-import` 传 `isBusy: id => findRunningJobFor(id)`，有运行中 job 的条目进 `errors` 不写盘；HTTP `POST /knowledge-pack-import`、tool `import-pack`。
- `buildKnowledgePack(ids,{outDir,includeTranscript=false,includeChat=false})`：`exports/knowledge-pack-<ISO>/`；`manifest.json`（`schema:'dsh-vidglean/knowledge-pack@1'`, generator dsh-vidglean, generatorVersion 读 package.json, includes, items[].files 只列实际写入文件）+ README + `videos/<id>/`。
  - `meta.json` 投影：删 `files` 与非 http cover，避免绝对路径泄漏。
  - `notes.md` **现场**用 `renderNotesMarkdown` 生成（不读旧磁盘文件）；默认不含逐字稿/聊天/媒体/Cookie，`includeTranscript` 才带 transcript.json 与「原文」段。
  - notes 只在存在时输出；`quiz.json` 从磁盘读取。

### 9.1 Embedding 检索（0.6.0，Unreleased）

- **chunk 构建（`library/vector.js` → `buildChunks`）**：deterministic ids；transcript 连续 segment 合并到 ~420 字（保留首 start / 末 end）；notes 的章节/要点/概念/公式/tips/takeaways、cards、quiz、summary 段落与 meta 简介各自成 chunk，kind = transcript / notes / concept / card / quiz / summary / meta。文本上限 800 字；hash = sha1(title + kind + text)，缓存增量复用。
- **Ollama embedding（`ai/embeddings.js`）**：`POST {embeddingBaseUrl}/api/embed {model, input:[…]}`，每批 16 条，默认 `http://127.0.0.1:11434` + `qwen3-embedding:0.6b`；`/api/tags` 只做 1.2s 探测。超时 20s，AbortSignal 取消会原样抛 AbortError；任何失败统一 `StudyError('EMBED_UNAVAILABLE')`（连接失败 / HTTP 错 / 数量不符 / 空向量）。向量 L2 归一化后以 base64 Float32 存入 `cache/embeddings/<id>.json`（每视频一个文件，不写 meta.json）。
- **增量与重建（`ensureEmbeddings`）**：只嵌入 hash 变化或 model 变化的 chunk；`force` 全量重算；`ids` 可限定视频。`POST /jobs {action:'reindex', force?}` → `opReindex`（可取消 job；进度 phaseKey `progress.phase.reindex`），完成后返回 `{chunks, embedded, reused, dim, videos}`。空/损坏/非本 schema 的缓存文件按缺失处理。
- **状态（`GET /kb/status`）**：`{provider, enabled, model, baseUrl, dim, probe:{ok,reachable,modelInstalled,ms,models?,error}, ready, needsReindex[], totals:{videos,indexedVideos,chunks,embedded,missing,bytes}, videos:[{id,title,chunks,embedded,dim,model,indexed,updatedAt}], paths:{dataRoot,library,embeddings,searchIndex}}`。探测不到 Ollama 也不会抛错，`ready=false`。
- **混合检索（`GET /kb/search?q=&mode=auto|semantic|keyword&limit=&platform=&tag=&collection=`）**：`hybridSearch()` 对每个 chunk 先算 BM25-lite（`rankChunksLexical`；query 用 `tokenize`、文档用 `tokenizeIndex`），再对已建索引的 chunk 算 cosine。`hybrid` 分数 = cosine + 0.08 × 归一化 BM25，语义没命中的纯关键词 hit 以 0.2 × 归一化 BM25 追加；`semantic` 只按 cosine 排序；`keyword` 不调 embedding。Ollama 不可达/调用失败 → 自动回退关键词并返回 `degraded:true, reason`。无索引时关键词仍可搜（chunk 现场从库文件构建）。返回 `{query, hits:[{id,title,platform,author,duration,url,kind,start,end,text,score,semantic,lexical}], mode, requestedMode, degraded, reason, tookMs, stats}`。
- **跨视频问答语义路径（`ai/ask.js` → `retrieveCrossSources`）**：当 `settings.embeddingProvider === 'ollama'` 时先 `retrieveSemanticSources`（只取 kind=transcript 的 chunk，cosine ≥ 0.3，按视频聚合、保持 `{label,id,title,url,author,duration,platform,score,matchedTerms,segments}` 原形状），命中即返回并附 `retrieval:{mode:'semantic', model}`；失败或无命中回退原 BM25 路径（返回形状不变，`retrieval` 缺省 → 视作 keyword）。`opAskAll` 结果带 `retrieval`，并在回退时写日志。
- **设置**：schema 3 的 `embedding:{provider:'ollama'|'off', baseUrl, model}` ↔ 扁平字段 `embeddingProvider / embeddingBaseUrl / embeddingModel`（`DEFAULT_SETTINGS` 默认 ollama，`HTTP_WRITABLE_SETTINGS` 可写，`validateSettingsPatch` 校验枚举与 http(s) 地址）；`GET /status` 与 `POST /settings` 的白名单同步包含这三个字段。默认值让真实安装开箱即用；测试里的 `{}` / 旧 settings 没有字段时 `embeddingConfig()` 视为 off，不会触网。
- **路由**：`GET /kb/status`（`kbStatus`）、`GET /kb/search`（`kbSearch`，缺 q → 400 BAD_REQUEST；`keywordOnly=1` 等价 mode=keyword）、以及既有 `POST /jobs {action:'reindex'}`（JOB_HANDLERS 新增 reindex）。**reindex 是全局独占写（round 7）**：它把 `reindex` 加入 `WRITE_ACTIONS` 并单独判定——运行期间阻塞任何其它写任务（不论 id/url）与另一个 reindex，任何运行中的写任务也阻塞 reindex；只读 `ask-all` 不受影响，也不阻塞 reindex。

## 10. 客户端（`src/client/*` → `client.js`）

- **源码分片**（28 片，按领域分子目录；拼接顺序在 `scripts/build-client.mjs` 的 `CLIENT_ORDER` 中显式声明，构建脚本递归枚举 `src/client/**/*.js` 防漏登记）：
  - 根：`bundle-header.js`（loader 外壳与 `React`/`h` 常量）→ `styles.js` → `state.js`（`useStudyState`：state/refs/loaders）→ `video-actions.js`、`settings-actions.js`（注入式 handler 工厂）→ `app-shell.js`（顶栏/资料库）→ `study-app.js`（`StudyApp` 容器）→ `panel-apply.js`（`PanelIcon` + `apply(ctx)`）。
  - `components/`：`confirm-dialog.js`（ConfirmDialog + 焦点陷阱工具 dialogFocusables / trapDialogTab）。
  - `lib/`：`api.js`（apiGet/apiPost）· `format.js`（时间/字节/平台标签/SETTINGS_TABS）· `markdown.js`（renderInline/Markdown）· `i18n.js` / `i18n-zh.js` / `i18n-en.js`（字典/翻译助手）。
  - `views/`：`views-kb.js` / `views-kb-parts.js`（KB 展示件：内联图标、状态 pill、统计卡、命中卡、答案引用渲染）/ `views-kb-data.js`（索引与数据页）· `views-study.js`（概览/总结/笔记/导图/闪卡/自测）· `views-session.js`（原文/追问/进度/横幅；原 `views-ask.js`，4 个组件只有 1 个是 ask，改名）· `views-home.js`（知识库首页：统计/今日复习/概念索引/最近更新）· `views-player.js`（`mediaKind`/`playerBar` 站内 `<video>`/`<audio>`，纯视图不调 hooks）。
  - `settings/`：`common.js`（settingsHead/settingsTabBar/accountCard）· `bili.js` · `youtube.js` · `transcribe.js` · `storage.js` · `router.js`（`viewSettings` dispatcher；原 `settings-view.js`）。
  - 仓库里不手改 `client.js`；改 `src/client/**` 后运行 `pnpm run build`（`scripts/build-client.mjs` 按 `CLIENT_ORDER` 拼接并 Prettier 格式化，输出根 `client.js`；移动/改名只动文件、不动内容时产物字节不变——实测 SHA-256 `356D4338…D34C17`）。
- 使用 `React.createElement`（别名 `h`），无 JSX、无 bundler、无运行期依赖；CSS class 前缀 `vg-`，样式注入 `<style data-dsh-vidglean>`。
- `StudyApp()` 持有 state（56 个 useState 槽位）：status/library/current/tab/busy/logs/error/flashOpen/quizShow/question/askBusy/settings/settingsTab/account/storage/libFilter/libStatus/libTag/libQuery/kbSearchHits/kbSearchQ/qr/jobProgress/dialog…；各 view/settings 组件为独立函数，只接收自己需要的 props。
- 布局：顶栏（观笺+v{version}、账号 pills、输入框、一键学习/仅转写/设置/导出知识包）→ 左侧资料库（平台筛选/状态/搜标题/搜正文/标签 chips）→ 右侧 8 content tabs（概览、AI 总结、知识点、思维导图、闪卡、自测、原文、追问）或 4 设置 tabs（B站/YouTube/转写与模型/存储与依赖）。
- 轮询：`pollJob` 1.2 s 一次；每次带出 `job.progress` → `jobProgress`，`runJob` 结束清空；进度页运行中渲染 `role="progressbar"`（measured: aria-valuenow + 百分比；否则 indeterminate 动画条）与「取消任务」按钮（`POST /jobs/cancel`）；2 小时超时；`cancelled` 单独处理。异步回写（ask/tags/favorite/生成）按 id 防护。
- **跨视频问答 UI（UX round 6，0.6.0 Unreleased）**：侧栏旧的「💬 全库提问」按钮 / `askAllPanel` 浮层与 `askAllOpen/askAllQ/askAllResult/askAllBusy` 四个 state 槽位已删除（56 → 52 槽）；全库问答只剩 **知识库 → 全库问答** tab。`KbApp` 自己的 `runAsk` 走 `POST /jobs {action:'ask-all', question, ...filters}`，随后每 1.2 s `GET /job?id=` 轮询：running 时显示 `progressBlock(askProgress)`（`progress.phase.ask` 等）与日志（`role=log`，复用 `.vg-log`）和「取消任务」按钮（`POST /jobs/cancel {id}`；取消不算错误，不弹失败横幅），done 后把 `result` 渲染为答案 + 引用 + 来源。空问题 / IME Enter 不提交，`askRef` 同步锁防同 tick 重复 POST。挂载时 `GET /jobs?list=1` 接回的 `ask-all` job 完成后写 `kbAskSeedRef.current = {question, result}` 并 `setTab('kb')`，`KbApp` 首次挂载消费该 seed 直接显示带引用的答案。EN 错误沿用 `err.code` → `errorText` → `error.code.*`（JOB_CONFLICT 等）；ASR 模型选项与 host 对齐：`tiny` / `base` / `small` / `medium` / `large-v3`（未知值回显）。
- **UX round 7（P2-2/P2-3/P2-12，0.6.0 Unreleased）**：**P2-2 reindex 接入共享 job**——`KbApp.runReindex` 不再自己轮询：调 `StudyApp.runJob('reindex', {force:true}, t('kb.reindexing'))`，进度/日志走共享 `busy/activeJobId/jobProgress/logs`，KB data pane 显示 `progressBlock` + 日志 + 「取消任务」（`cancelJob` → `POST /jobs/cancel`）；完成后 `loadStatus()` 并显示 `kb.reindexDone`，取消不算错误也不显示完成；`ASK_ALL_BUSY_KEYS` 增加 `reindex: 'progress.phase.reindex'`（恢复中的 reindex 也正确本地化）。宿主 `jobConflict` 把 reindex 当**全局独占写**（见 §9.1）。**P2-3 任务历史**——`state.js` 新增 4 个 useState 槽位（`jobHistory/jobHistoryBusy/jobHistoryMsg/jobHistoryErr`，52→56）：`loadJobHistory()` → `GET /jobs?list=1`，`clearJobHistory()` → 页内 `confirmDialog` → `POST /jobs/clear`；打开 progress tab 时 `useEffect([tab])` 刷新，`runJob` 结束与孤儿 job 结束时也刷新；`viewProgress` 下方 `jobHistoryList` 列出 action/状态/开始时间/目标摘要/错误/可折叠日志（`<details>`，复用 `.vg-log`），运行中的行可点「查看进度」；`.vg-job*` 样式。**P2-12 侧栏↔KB 筛选联动**——`kbFilters` 由 `StudyApp` 从 `activeFilter/libTag/libCollection` 派生传入 `KbApp`，`onFilterChange` 写回三个 setter；KB 平台 chip / 标签 / 合辑选择即写侧栏 state，侧栏改筛选 KB chips/selects 同步；`videoActions.runKbSearch` 的 `GET /search` 增加 `platform`（来自 `libFilter`，`all` 不传）且保留 `tag`/`collection`。新增 3 个 i18n 组（`progress.phase.reindex` + `jobs.*` 共 28 key，596→624）；新增 5 个 client 用例 + 2 个 host 用例（reindex 全局锁），623 用例；`client.js` 366,828 字节（~358 KB）；`styles.js` 449 行（450 上限内）。
- **对话框**：`state.js` 的 `dialog` + `confirmDialog(opts): Promise<boolean>`；`ConfirmDialog` 是自写 a11y 组件（role=dialog、aria-modal、Esc、Tab 焦点循环、关闭后恢复焦点）。`window.confirm` / `alert` 已全部移除（导出改为页内 role=status 提示）。扫码 dialog 同样有焦点管理。
- **主题**：`styles.js` 只用 `--dsw-alias-*` 语义 token（无 var fallback 字面）；alpha 用 `color-mix`；焦点用宿主 focus ring；仅平台徽标 3 色 + 二维码白底保留字面。
- **知识库首页 / 站内播放器 / YouTube 浏览器登录（UX 反馈批次）**：无选中视频时 `StudyApp` 渲染 `views-home.js` 的 `viewHome`（默认视图）：6 个统计瓦片（视频/闪卡/自测题/章节/概念/复习次数）、「今日复习」静态清单（reason 徽标 + 「去复习」按钮直达 flashcard/quiz tab；明确标注不是 SM-2）、「概念索引」（默认 12 条，`aria-expanded` 展开全部；`credits>1` 显示「跨 N 个视频」；点来源打开视频）、「最近更新」。选中视频时资料库标题行出现「知识库首页」按钮（`openHome`）→ 回到首页并刷新 `GET /knowledge-home`；`refreshLibrary()` 同时触发 `loadHome()`；`GET /knowledge-home` 失败时回退零值，不阻塞旧 host。**站内播放器** `views-player.js` 的 `playerBar`：`meta.files` 有 `mp4/video` → `<video>`，仅有 `audio` → `<audio>`，`src=api/vidglean/media?id=<id>&kind=video|audio`、`controls`、`preload=metadata`；位于 study tabs 之下、内容之上。`openAt(meta,sec)`（lib/format.js）在 `activePlayer.id === meta.id` 时改为 `activePlayer.seek(sec)`（state.js 每渲染注册；`seek` state → `useEffect` 写 `mediaRef.current.currentTime` 并 `play()`），无本地媒体或未选中该视频时仍 `window.open` 原片 `?t=`。**YouTube 设置**：`settings.youtubeBrowser`（select `vg-yt-browser`，8 个选项：空/chrome/edge/firefox/brave/chromium/opera/vivaldi）+ 「读取该浏览器并测试」按钮 → `POST /yt-test {proxy, browser}` → host 用 `--cookies-from-browser <browser>`（`netArgs`；cookies.txt 存在时优先 cookies 文件）；`loadStatus` 同步 `youtubeBrowser`（受 draft dirty 保护）；`ownYoutubeSave` 随 `/settings` 一并保存；新增 host 错误码本地化 `YOUTUBE_COOKIE_DB_LOCKED` / `YOUTUBE_COOKIE_DECRYPT` / `YOUTUBE_COOKIE_DB_MISSING` / `YOUTUBE_BOT` / `YOUTUBE_PRIVATE` / `YOUTUBE_MEMBERS` → `error.code.*`。顶部 YouTube pill 未配置文案改为「免登录可学 / works without login」。
- **i18n**：`panel-apply.js` 的 `inject` 含 `'locale'`；`ctx.locale.register('dsh-vidglean', { zh, en })`（624 key）+ `ctx.locale.bind('dsh-vidglean')`；可见文案走 `t()`；slot 注册带 `locale`。宿主语言切换即时生效。
- **知识库（0.6.0，Unreleased；UX round 5 收归单入口，round 6 接 job 与筛选）**：`views-kb.js` + `views-kb-parts.js` + `views-kb-data.js`（`KbApp`，自管状态；data pane 是纯组件、embedding 表单草稿提升到 `KbApp`）是 `StudyApp` 的条件视图：`tab === 'kb'` 时 `vg-content` 渲染 `KbApp` 并使用 `vg-content-kb` 布局（内层 `.vg-kb` 占满剩余高度），此时不渲染 study tabs / 播放器 / `tabpanel` ARIA。入口只有两个且都在同一面板内：顶栏「◈ 知识库 →」（`openKb` → `goKb`）与学习首页的 `.vg-kb-enter` 按钮；`goKb()` 把当前 study tab 记到 `kbReturnRef`（从 settings/progress 进入不覆盖），知识库的「← 返回视频学习」`openStudy` 回到该 tab（默认 `overview`）。`openSettings` 从 kb 进入时把 `prevTabRef` 记为 `overview`，所以设置返回不再落回 kb。三页签：检索（query + 混合/语义/关键词 + `platform`/`tag`/`collection` 筛选条 + 命中卡片：kind、标题、时间、正文、语义/关键词分；`GET /kb/search?...&platform=&tag=&collection=`）、全库问答（`POST /jobs {action:"ask-all", question, platform?, tag?, collection?}` → 轮询进度/日志/取消 → 引用/来源/检索方式）、索引与数据（存储路径、pipeline 说明、逐视频覆盖表、embedding 设置保存 `POST /settings`、重建向量索引 job 轮询）。筛选数组来自 `StudyApp` 传入的 `library`（`kbFilterBar`：平台分段按钮 + 标签/合辑 `<select>`）；**round 7 起筛选值不再由 `KbApp` 自管**：`StudyApp` 把 `{platform: activeFilter, tag: libTag, collection: libCollection}` 作为 props 传入，`onFilterChange` 写回 `setLibFilter/setLibTag/setLibCollection`——侧栏筛选与 KB 筛选是同一份 state（双向联动），侧栏正文搜索 `runKbSearch` 也带 platform/tag/collection；`KbApp` 保留本地 `filtersLocal` 仅作独立兜底，不占 state.js 槽位。检索与问答共用同一组筛选。**检索命中 / 引用 / 内联 chip 都在同一个 `StudyApp` 内完成**：`openKbHit(hit)` → `openVideo(id)` → 按 hit.kind 切到对应 study tab（transcript / cards / quiz / notes / overview / summary）→ `setSeek({id, sec})`（`start > 0` 时）。**不再注册第二 sidebar 入口 / 第二 main panel / `conversation.view`**；`plugin.inject` 仍只有 `['slots', 'locale']`，无 `layout` 依赖、无 `kbHandoff` / `kbRequestOpen` / `kbTakeHandoff` 跨面板状态。原「知识库首页」已更名「学习首页」（`home.title` / `home.open`）。
- **知识库视觉打磨（UX round 4，0.6.0 Unreleased）**：`styles.js` 末尾的 `.vg-kb*` 整块重写为「渐变 hero（品牌徽标 + 状态胶囊 + 三枚操作）+ 5 个带 inline SVG 图标的分级统计瓦片 + 向量覆盖率进度条 + 分段式 tab + 搜索空态插画 + 编号命中卡（语义/关键词分 + 分数条 + 主按钮）」；新增 `views-kb-parts.js`（`kbIcon` / `kbStatCards` / `kbHitCard` / `kbAnswerBody`，与 `views-kb.js` 合计均在 450 行分片预算内）。修复返回按钮双箭头（`kb.back` 文案已含 `←`）、pipeline 的 `1. 1.` 双重编号（`<ol>` 用 `list-style:none` + 序号圆点）；全库问答的正文把 `[#n mm:ss]` 内联引用渲染成可点击 chip（点击可跳转到引用片段）。tabs 改用 `tabButtonProps('kb', …)`，支持 ←/→/Home/End 键盘导航与 roving tabindex。新增 3 例 client 用例（hero/覆盖率/ARIA+键盘、内联引用跳转、待重建行/路径 code/pipeline 单编号）。计数更新：28 客户端分片 / 5,942 client 行 / 611 用例 / 606 i18n keys / `client.js` 352,731 字节（~344 KB）。
- **知识库收归观笺单入口（UX round 5，0.6.0 Unreleased）**：删除 `sidebar.panellist` 的 `dsh-vidglean-kb` 入口、`main` 的 `dsh-vidglean-kb` 第二 keyed panel 与 `conversation.view` 注册（register 5 → 2、inject 3 → 2）；`panel-apply.js` 移除 `KbIcon` 与 `ctx.layout.selectPanel`，`bundle-header.js` 移除 `kbHandoff/openKbPanel/openStudyPanel`，`state.js` 移除 mount 时 handoff 消费并新增 `kbReturnRef`（`useRef`，不占 useState 槽位；round 5 时仍 56，round 6 删 `askAll*` 4 槽后为 52）+ `goKb()`；`study-app.js` 增加 `openKbHit(hit)`（同 App 内 `openVideo` → 按 kind 切 study tab → `setSeek`）并在 `tab === 'kb'` 时渲染 `h(KbApp, {canGoStudy, openStudy, onOpenHit})`；`views-kb.js` 的 `KbApp` 改为读 `props.onOpenHit` / `props.openStudy`（不再直接调 `layout`/`kbRequestOpen`）；`views-home.js` 增加 `.vg-kb-enter` 入口；`styles.js` 加 `.vg-content-kb` / `.vg-kb-enter` 三条规则。测试：重写 `createKbHarness` 为共享 `createAppHarness` 的整 App harness（`createHooksHarness` 增加 `childCursor` / `componentStart` / `seek` 供 KbApp 在自己的 hook 槽位展开），loader 契约 / legacy ctx / KB 注册契约改为单入口断言，三个跳转断言改为同 App 的 `tab` / `current` / `seek` 断言，新增 2 例集成用例（顶栏+首页入口、返回学习 tab、设置返回 overview）→ 613 用例；计数 5,868 client 行 / 28 分片 / 613 用例 / 606 i18n keys / `client.js` 352,731 字节（~344 KB）。
- **知识库 UI（0.3.0）**：概览的复习状态四态按钮 + 复习次数/日期、合辑 chips/编辑、资料库的复习状态/合辑筛选与 badge；设置 → 存储与依赖 的知识包导入卡片（目录、overwrite、计数/错误提示）。
- **类型门禁（0.3.0）**：`tsconfig.client.json` + `types/client-globals.d.ts` 把 `client.js` 纳入 `pnpm run typecheck`（strict:false）。
- **契约（0.3.1）**：`store.js` 新增 per-video 写锁原语 `withMetaLock` / `updateMeta` / `patchMeta` / `mergeIngestMeta`（内存队列，process 内串行）；`setReview`、`video-tags`、tool `tag`、`opSummary` / `opNotes` / `opCards` 改为锁内字段级 patch；ingest 用 merge/patch 保留并发期间的用户状态；`writeMeta` 保留但仅作兼容整写（不再被内部调用）。
- a11y：设置 tabs 有 tablist/role=tab；卡片与资料库条目支持 Enter/Space；错误/进度按钮是真 button；`aria-live` 状态区；进度条 role=progressbar；ConfirmDialog/扫码 dialog 有焦点管理。
- 测试：`test/client/client-modules.test.mjs` 校验构建一致、语法、loader/slot 契约与分片结构；`scripts/build-client.mjs` 的 `buildClientSource()` 同时供构建与测试使用。

## 11. 失败策略与安全

- `opLearn` 部分成功：每步失败记录在 result 的 `*Error`，面板显示横幅并可重试失败项。
- API 参数校验：`video-tags` 要求对象；favorite 只认 boolean；search limit clamp 1–100；`readBody` 非对象回落 `{}` 且 ≤2 MiB；`/settings` 白名单键 + 值校验。
- 路径安全：safeId 拒空；opDelete 用 `path.relative` 校验 dir 在 LIB_DIR 内、且不是 LIB_DIR；exports 快照文件名用 safeId；删除用精确正则 `^<id>-(ingest|summary|notes|cards|quiz|learn)\.json# 架构（VidGlean / 观笺 0.6.0）

> 以 0.6.0 为准。0.1.0 是首个公开版本（此前内部版本号 0.5.0/0.6.0 未发布）。0.6.0 完成了全量去旧名与数据目录统一到 `~/.dsh/vidglean`；0.1.1 修复路径/取消/缓存/校验问题并补 Windows CI；0.1.2 去掉 Python（uqr / 独立 yt-dlp / sherpa-onnx Whisper）+ JSDoc 类型门禁 + 结构重构；0.2.0 可靠性 / 可见质量：任务持久化与进度、搜索 / RAG、长视频分块总结、PlatformAdapter、下载续传、客户端 i18n / 对话框 / 主题 token；0.3.0 长视频分块产物、复习状态 / 合辑 / 知识包导入、VTT/SRT 字幕、utm 归一 + 旧 id 别名、缓存清理、client tsc；0.3.1：meta 并发写锁（`withMetaLock` / `updateMeta` / `patchMeta` / `mergeIngestMeta`）+ pnpm 迁移 + ops 测试 + 文档对码（无新功能、无 schema 变更）；0.3.2/0.3.3：修 job 清理与落盘竞态（0.3.2 把删除排到 `writeChain`；0.3.3 找到真根因：`status` 先变 `done` 而 `finishedAt` 在 `finally` 才设，另一 job 的 `pruneJobs` 会先删掉 `finishedAt` 仍为 null 的项，随后它的 finalizer 又把文件写回来——现在 `finishedAt` 与状态同微任务设置、`pruneJobs` 只算有 `finishedAt` 的 settled job、`settleState` 对已被 prune 的 job 不再落盘）。
>
> 0.1.1 之后做了一轮**不改行为的结构重构**：宿主原 `lib/index.js`（1389 行）拆成根 `index.js` + `src/host/*` 模块；客户端 `client/client.js`（2195 行）拆成 `src/client/*` 分片并由 `scripts/build-client.mjs` 构建成根 `client.js`；原 `lib/define-tool.js` 的 vendored 副本删除，改用官方 `@deepseek-ai/dsh-tools` peer 依赖；设计稿移出仓库。**随后按域再分层**：`lib/` → `src/host/`，`py/` → `python/`，宿主模块再分 `shared/ library/ media/ ai/ settings/ runtime/ http/` 七个域（原 `analyze.js` → `ai/*`，原 `pipeline.js` → `media/*` + 21 行分发器）。版本号仍为 0.1.1。
>
> 0.4.0：Agent 工具名改为 **`vidglean`**（Breaking，旧名不保留）；pnpm 强制（`pnpm-workspace.yaml`；0.4.1 起守卫是 `pnpm run verify:pnpm`，0.4.0 的 `preinstall` 已移除）；ESLint 正确性规则加严；tsconfig 启用 5 个 strict 子项；`listVideos`/`searchLibrary` 并发优化 + `shared/map-limit.js`；新增 5 份文档（CONTRIBUTING / SECURITY / TROUBLESHOOTING / GLOSSARY / PERFORMANCE）与 docs 一致性测试。

## 1. 一句话

**一个 DSH 原生「单包双端」插件**：Host（Node，根 `index.js` 装配 + `src/host/*` 模块）向 Agent 注册工具 `vidglean` + 向 Web 注册同源 HTTP API；Client（浏览器，`src/client/*` → 构建为根 `client.js`）是同一包里的原生 React `h()` 面板；本机能力全部在 Node：sherpa-onnx Whisper、独立 yt-dlp 二进制、uqr 二维码；非敏感设置落本机 `~/.dsh/vidglean/settings.json`，登录 Cookie 存 DSH 凭据库。

```
Agent: vidglean(action, …)
        │
        ▼
index.js (apply(ctx))  ──http──►  /api/vidglean/*  ◄──fetch── client.js (src/client/*, React h())
  ├─ src/host/tools.js → toolsFor() → defineTool → tools.register
  ├─ src/host/http/router.js → createApiHandler → webServer.register({kind:'prefix'})
  ├─ src/host/http/routes/* → status / library / storage / account / settings / jobs
  ├─ src/host/runtime/jobs.js: jobs Map: startJob() + GET /job 轮询 + jobConflict
  ├─ src/host/settings/settings.js: settings schema 3 + credential records + migration
  ├─ src/host/runtime/state.js: ctxRefRef / settingsStore / loadSettings / readSecrets
  └─ src/host/ops.js: opIngest / opSummary / opNotes / opCards / opQuiz / opAsk / opLearn / opExport / opDelete
        │                    │                     │
        ▼                    ▼                     ▼
  src/host/media/*          src/host/ai/*              src/host/library/knowledge.js
  platformOf/prepare  ctx.llm.stream        tags / searchLibrary / buildKnowledgePack
  ├─ bili.js          currentRoute          manifest schema dsh-vidglean/knowledge-pack@1
  └─ youtube.js
        │
        ├─ 系统 ffmpeg     ├─ sherpa-onnx-node (Whisper worker)  ├─ yt-dlp 独立二进制
        └─ media/whisper.js + whisper-worker.js · media/youtube.js · media/qr.js
        │
        ▼
  src/host/library/store.js → ~/.dsh/vidglean/library/<id>/*.json + media
```

## 2. 模块职责（按域分层，高内聚低耦合）

宿主按「变化的原因」分域；依赖只能向下，不能反向。共 **60 个宿主模块** + 根 `index.js` = 61 个文件，11,725 行（`src/host` 11,642 + `index.js` 83）；另有 28 个客户端分片 6,068 行、35 个测试文件 623 用例。**这些数字由 `pnpm run docs:counts` 重算（本批实测）；改动 src 后请重跑，下表同。**

```
src/host/
├─ shared/       零业务依赖：abort / errors / clock / constants / version / types / text（tokenizer + 停用词）
├─ library/      磁盘布局的唯一所有者：store（含 quiz/chat/notes.md/exports 访问器）· knowledge
├─ media/        外部世界与子进程：exec · transcode · ingest-bili · ingest-ytdlp · bili · youtube · platforms · ids · adapters（PlatformAdapter 注册表）
├─ ai/           文本 → 模型 → 文本：llm · prompts · json · timestamps · chunks（长视频分块）· summarize · notes · cards · quiz · ask · markdown
├─ settings/     设置 schema 3 + 凭据：settings · validate · cookie-files
├─ runtime/      进程级状态与诊断：state · jobs（持久化 + progress + 恢复） · environment · account · storage
├─ http/         传输层：http · router · routes/{status,library,storage,account,settings,jobs}
├─ ops.js        编排：opIngest / opSummary / opNotes / opCards / opQuiz / opAsk / opLearn / opExport / opDelete
├─ tools.js      vidglean 工具 schema + action 分发（薄壳）
├─ format.js     vidglean 文本结果格式化
└─ pipeline.js   ingest 入口：PlatformAdapter 注册表分发（getAdapter → adapter.prepare）
```

| 域           | 文件                                                                                                                   |                       行数 | 职责                                                                                                                                                                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **shared**   | `shared/abort.js` · `errors.js` · `clock.js` · `constants.js` · `version.js` · `types.js` · `text.js` · `map-limit.js` |                      4–373 | 取消错误/AbortError 判定、`StudyError`、`[mm:ss]` 格式化、API 前缀/TTL、版本号、CJK bigram 分词/停用词。只 import `node:*`。                                                                                                                                                             |
| **library**  | `library/store.js`                                                                                                     |                        619 | `DATA_ROOT`/`LIB_DIR`、`safeId`/`videoDir`、原子写、meta 写锁/字段级 patch（`withMetaLock`/`updateMeta`/`patchMeta`/`mergeIngestMeta`）、`loadVideo`、`readQuiz/writeQuiz`、`readChat/appendChat`、`writeVideoNotes`、`writeExportSnapshot/cleanExportSnapshots`。**磁盘布局只在这里。** |
|              | `library/knowledge.js`                                                                                                 |                      1,033 | 标签规范化、全库正文搜索、只读知识包导出（只依赖 `store` + 纯函数 `ai/markdown.js`）。                                                                                                                                                                                                   |
| **media**    | `media/exec.js`                                                                                                        |                         82 | `findFfmpeg`/`ffmpegLocation`/`run`（带 timeout/abort 的子进程封装）。                                                                                                                                                                                                                   |
|              | `media/transcode.js`                                                                                                   |                        107 | `asrTranscribe`（spawn whisper-worker，可 kill）、`muxAudioVideo`、`extractAudioWav`。                                                                                                                                                                                                   |
|              | `media/whisper.js` · `whisper-worker.js`                                                                               |                   443 · 18 | sherpa-onnx Whisper + Silero VAD、WAV 解析、ONNX 模型清单/Range 下载/校验。                                                                                                                                                                                                              |
|              | `media/qr.js`                                                                                                          |                         14 | uqr 渲染 B 站登录二维码 → SVG data URL。                                                                                                                                                                                                                                                 |
|              | `media/ingest-bili.js`                                                                                                 |                        417 | B 站 ingest：元数据 → 字幕或本机 ASR → 可选媒体。                                                                                                                                                                                                                                        |
|              | `media/ingest-ytdlp.js`                                                                                                |                        293 | YouTube / generic ingest：yt-dlp → json3/vtt/srt 字幕或 ASR → 可选媒体。                                                                                                                                                                                                                 |
|              | `media/bili.js` · `youtube.js`                                                                                         |                  644 · 859 | 上游适配器（API/WBI/字幕/DASH/扫码；yt-dlp 元数据/字幕/下载/封面）。                                                                                                                                                                                                                     |
|              | `media/platforms.js` · `ids.js`                                                                                        |                    26 · 19 | `platformOf`/`labelOf`；`resolveIdFromUrl(url,{cookie})`。                                                                                                                                                                                                                               |
|              | `media/adapters.js`                                                                                                    |                        195 | PlatformAdapter 注册表：平台识别、id 解析与 ingest 分发。                                                                                                                                                                                                                                |
| **ai**       | `ai/llm.js`                                                                                                            |                         54 | `currentRoute`、`streamCompletion`。                                                                                                                                                                                                                                                     |
|              | `ai/prompts.js`                                                                                                        |                         82 | 元信息块、`transcriptForPrompt`（长度预算）、10 套系统提示词（含分块 map/reduce）。                                                                                                                                                                                                      |
|              | `ai/json.js` · `timestamps.js`                                                                                         |                    71 · 85 | 容错 JSON 解析 / normalizeNotes；时间戳吸附修复。                                                                                                                                                                                                                                        |
|              | `ai/summarize.js` · `notes.js` · `cards.js` · `quiz.js` · `ask.js`                                                     | 97 · 217 · 124 · 144 · 379 | 五个生成任务（各自只 import `ai/*` 与 `shared/*`）。                                                                                                                                                                                                                                     |
|              | `ai/markdown.js`                                                                                                       |                         67 | `renderNotesMarkdown`（纯函数，只依赖 `shared/clock.js`）。                                                                                                                                                                                                                              |
|              | `ai/chunks.js`                                                                                                         |                        406 | 长视频分块：字符预算、transcript 签名、分块缓存与 `runChunkMap`。                                                                                                                                                                                                                        |
| **settings** | `settings/settings.js`                                                                                                 |                        418 | schema 3 读写、凭据 grant 记录、schema 2 迁移。                                                                                                                                                                                                                                          |
|              | `settings/validate.js` · `cookie-files.js`                                                                             |                    36 · 24 | `POST /settings` 校验；临时 cookies 文件（0600，用后即删）。                                                                                                                                                                                                                             |
| **runtime**  | `runtime/state.js` · `jobs.js`                                                                                         |                   24 · 448 | `ctxRefRef` + `settingsStore` 单例；持久化任务 Map、互斥、进度、恢复与查询函数。                                                                                                                                                                                                         |
|              | `runtime/environment.js` · `account.js` · `storage.js`                                                                 |               79 · 42 · 84 | 环境探测缓存、B 站登录态、存储统计。                                                                                                                                                                                                                                                     |
| **http**     | `http/http.js` · `router.js`                                                                                           |                    32 · 72 | JSON/2 MiB body；35 条路由表 + 统一错误边界。                                                                                                                                                                                                                                            |
|              | `http/routes/*.js`                                                                                                     |                     43–484 | status / library / storage / account / settings / jobs / yt-login 的 handler。                                                                                                                                                                                                           |
| **编排**     | `ops.js`                                                                                                               |                        391 | 10 个 `op*`：两条入口共用。                                                                                                                                                                                                                                                              |
|              | `tools.js` · `format.js` · `pipeline.js`                                                                               |              282 · 68 · 21 | 工具定义与分发；文本格式化；`prepare` 分发器。                                                                                                                                                                                                                                           |
| **客户端**   | `src/client/**/*.js`（28 片，4 个子目录）                                                                              |                     10–449 | 见 §10；`client.js` 为构建产物。                                                                                                                                                                                                                                                         |
| **测试**     | `test/host/*.test.mjs` + `test/client/*.test.mjs`                                                                      |        623 用例（35 文件） | `node --test`。含 QR / yt-dlp / Whisper / 类型门禁测试；0.6.0 实测，**以 `pnpm run docs:counts` 输出为准**。                                                                                                                                                                             |

### 2.1 依赖方向（必须成立；`test/host/release.test.mjs` 有断言守住）

```
index.js → http/router, tools, runtime/state, library/store, shared/*
http/, tools, ops.js  →  全部下层（组合根）
runtime/  →  shared, library/store, settings/*, media/{exec,youtube,bili}, ai/llm
media/    →  shared, library/store, settings/cookie-files（仅 ingest 用）
ai/       →  shared（纯子集）; ai/llm → shared; ai/ingest 生成器 → ai/{llm,prompts,json,timestamps}
library/  →  shared; knowledge → ai/markdown（纯函数，不 import 其余 ai）
settings/ →  shared
shared/   →  node:* only
```

- **AI 不再依赖 media**：`StudyError` 与 `clock` 下沉到 `shared/`，`analyze.js` 的 7 份职责拆成 `ai/*`，`knowledge` 只依赖纯 `ai/markdown.js`。
- **诊断不再依赖整条 pipeline**：`runtime/environment.js`、`http/routes/{settings,account}.js` 直接 import `media/exec.js`。
- **单一所有者**：quiz/chat/notes.md/exports 快照只经 `library/store.js`；jobs Map 的查询经 `runtime/jobs.js` 的 `hasRunningJobs/findRunningJobFor/clearFinishedJobs`。
- **工具不再遮蔽 ctx**：`toolsFor(ctxRefArg, deps)` 用传入的 `ctxRef`（修复旧版 `tools.js:68` 局部变量遮蔽形参、真实使用全局 `ctxRefRef.current` 的问题）；`resolveIdFromUrl` 迁到 `media/ids.js`，cookie 由 `tools.js` 显式传入。
- `pipeline.js` 只保留 21 行的 `prepare` 分发；`analyze.js` 兼容 barrel 已删除（新代码直接 import `ai/*`）。
- **无环**：`shared` 是叶子；`library`/`ai` 不反向 import `media`/`runtime`；`runtime → media` 单向。

### 2.2 为什么不再需要 Python（Unreleased，去 Python 化）

0.1.1 及以前，三件本机能力借 Python 子进程（faster-whisper / yt-dlp / qrcode）。本轮把三条全部改回 Node，`python/` 目录已删除：

1. **无字幕语音转写** —— `media/whisper.js` + `media/whisper-worker.js`：`sherpa-onnx-node@1.13.8`（预编译 N-API，无 node-gyp）+ Whisper ONNX int8 + Silero VAD。这是 DSH 官方本地 STT 插件（`dsh-experimental-speech-to-text-sensevoice`）的同一套原生运行时；模型从 `csukuangfj/sherpa-onnx-whisper-<size>` 拉取（small int8：encoder 107.2 MiB + decoder 250.1 MiB + tokens 0.8 MiB + VAD 1.7 MiB ≈ 360 MiB，SHA-256 校验）。一次 decode ≤ 30 s，所以先用 Silero VAD 切块（≤ 28 s）。
   同步原生解码放在独立子进程（`whisper-worker.js`）：父进程 `signal.abort` / 超时 → `child.kill()`；JSON 落盘契约仍是 `{language,duration,segments:[{start,end,text}]}`。
2. **YouTube / generic 解析下载** —— `media/youtube.js` 直接 spawn 官方独立 `yt-dlp` 二进制（版本 pin 2026.12.12，按平台选 asset，首次使用下载到 `~/.dsh/vidglean/bin/`，校验 `SHA2-256SUMS`）。`-J` 元数据、`--write-subs --sub-format json3/vtt/srt/best` 字幕、`-f ... -o` 媒体、`--write-thumbnail` 封面。**只是去掉了 Python 解释器，yt-dlp 本身仍保留**（1000+ 站点）。
3. **B 站登录二维码 → SVG** —— `media/qr.js`：`uqr`（MIT，纯 JS，零依赖）生成 SVG data URL 与 Unicode 回退。

Node 运行期 npm 依赖 3 个：`uqr`、`sherpa-onnx-node`（按平台可选依赖，Windows x64 约 22 MB）、`https-proxy-agent`（模型 Range 下载走系统代理）。其余是运行时自动下载的外部二进制/模型（`bin/yt-dlp.exe` ~23 MB、`models/` ~360 MiB）。
**已知取舍**：sherpa-onnx Whisper 的识别结果与旧 faster-whisper 不完全一致（同段 296 s 音频：段数 98 vs 84，归一化 bigram Dice 0.69，OpenCC 简繁归一后 0.79；`@huggingface/transformers` q8 可到 0.87/0.94，但 node_modules 463 MB + 模型 240 MB）。选 sherpa 是因为它与 DSH 官方同栈、依赖小、无编译；模型可从设置里换 `medium` 提升质量。

### 2.3 类型检查（不迁 TS，用 JSDoc + `tsc --noEmit`）

- **官方不要求插件用 TypeScript**：dsh-doc 的 Host 插件模板是普通 ESM JS（`index.js`/`client.js`），交付校验口径是「JavaScript 语法 + manifest」。官方自家包用 TS 源码 + `lib/*.js` + `lib/types/*.d.ts` 是 monorepo 内部选择。
- 本项目保留 JS 运行时 + JSDoc 类型：`tsconfig.json`（`allowJs` + `checkJs` + `noEmit`，`strict:false`）覆盖 `index.js`、`src/host/**`、`scripts/**`、`test/**`；`tsconfig.client.json` 另外把构建产物 `client.js` + `types/client-globals.d.ts` 纳入检查；`pnpm run typecheck` 依次跑两个 tsconfig（`tsc -p tsconfig.json && tsc -p tsconfig.client.json`），已进入 `pnpm run check`。
- **0.4.0 起启用 5 个 strict 子项**（host + client 两个 tsconfig，均为 0 error）：`strictFunctionTypes`、`strictBindCallApply`、`noImplicitReturns`、`noUncheckedIndexedAccess`、`noUnusedLocals`。`noImplicitAny`（约 1255 条）与 `strictNullChecks`（约 300 条）仍未开，`strict:false` 保留；这是已知技术债，按域分批清，不假装已 strict。
- `src/client/**` 是同一闭包的分片（独立解析会失败），不直接纳入 tsc；由构建脚本产出 `client.js` 后再整体检查（strict:false，已纳入 `pnpm run typecheck`）。
- 首轮清掉 154 → 0 条错误（含修掉真问题：`tools.js` 里 schema 没有的 `args.q`、`transcode.js` 传了不存在的 `run({log})` 选项）。

### 2.4 包管理（pnpm，0.3.1 起）

- `packageManager: pnpm@12.30.1`；lockfile 是 `pnpm-lock.yaml`（lockfileVersion 9；pnpm 12 写多文档 YAML：第 1 份是 packageManagerDependencies，第 2 份是 importers/packages）。`package-lock.json` 已删。
- CI：`actions/checkout@v7` + `pnpm/action-setup@v6`（版本取自 packageManager）+ `actions/setup-node@v7` 的 `cache: pnpm` + `pnpm install --frozen-lockfile` + `pnpm run check`；矩阵 ubuntu/windows × Node 22/24/26。
- 严格布局暴露了一个**幻影依赖**：`test/client/client-modules.test.mjs` 直接 import `espree`，此前靠 eslint 的传递依赖「碰巧」解析；pnpm 下已显式声明为 `devDependencies`（`espree@^11.2.0`）。
- `verify-pack.mjs` 改用 `pnpm pack --pack-destination <临时目录>` 取真实 tarball 清单与体积（`pnpm pack` 的 JSON 无 unpackedSize）。`bump.config.mjs` 只 bump `package.json`：pnpm-lock 没有 root 版本字段，文本替换会把 `0.3.0-rc.4` 这类依赖 pin 也改掉。
- **0.4.0 起依赖强制**：`pnpm-workspace.yaml` 设 `verifyDepsBeforeRun: error`（node_modules 过期时 `pnpm run`/`pnpm exec` 直接报错）、`engineStrict: true`、`strictPeerDependencies: true`、`autoInstallPeers: false`（lock 的 `settings.autoInstallPeers` 也是 false）、`strictDepBuilds: true`。**0.4.1 起**守卫改为 `pnpm run verify:pnpm`（`node scripts/check-pnpm.mjs`，看 `npm_config_user_agent` / `npm_execpath` 是否 pnpm）并放在 `pnpm run check` 第一步；0.4.0 曾用 `preinstall` + `scripts/check-pnpm.mjs`，但 `scripts/` 不进 tarball，消费者 `npm install` 必败，故移除；tarball 不再带 install 期生命周期脚本。`test/host/release.test.mjs` 有正反例断言。
- 原生依赖 `sherpa-onnx-node` 在 pnpm 布局下加载正常（已实测 `import('sherpa-onnx-node')`）；无需 build-script 审批（其无 install 脚本）。

### 2.5 代码规范与 lint（0.4.0 起加严）

- 格式：Prettier（printWidth 180、单引号、semi、2 空格、LF）；`pnpm run format:check` 全仓。
- ESLint 9 flat config；`eslint . --max-warnings=0`（warning 即失败）。
  - 全文件（含生成的 `client.js`）：`eqeqeq`、`no-var`、`prefer-const`、`no-throw-literal`、`no-return-await`、`no-unneeded-ternary`、`no-useless-return`、`no-loop-func`、`no-useless-concat`、`object-shorthand`。
  - 仅宿主/测试/脚本：`prefer-template`、`no-shadow`、`no-param-reassign(props:false)`、`consistent-return`。
  - `client.js` 是 25 个片段拼接的生成物，`src/client/**` 不单独 lint（闭包跨文件），只在重建后整体 lint；`prefer-template` 对其关闭（历史字符串拼接 519 处，单独特化无收益）。
- 类型门禁见 §2.3；JSDoc 用 `@param` / `@returns` 标注公开函数，tsc 的 `checkJs` 兜底。
- 约定：依赖只能向下（§2.1）；磁盘布局只经 `library/store.js`；`shared/` 只 import `node:*`；每个域一个目录、一文件一职责；测试用 `node:test` + `node:assert/strict` + `mkdtemp` 隔离 `VIDGLEAN_HOME`，网络/进程一律注入 fake。详见 `docs/CONTRIBUTING.md`。
- 文档：`test/host/docs.test.mjs` 守 README/docs 相对链接、版本串、当前工具名、5 份新文档存在与 ESLint/pnpm 配置存在；并从 `scripts/docs-counts.mjs` 的 `collectDocsCounts()` 动态取数（host 模块 / 行数、client 分片 / 行数、测试数 / 文件数、路由数、i18n key 数）与本文断言一致；文档头不得残留旧版本带（`0.4.x`/`0.5.x` 等，CHANGELOG 历史除外）；README 必须写 `ask-all`/`topK` 与 meta 锁环境变量，CONTRIBUTING 的宿主测试表必须点名 `test/host/` 下每个测试文件。

## 3. 装配（`apply(ctx)`）

- `export const name = 'dsh-vidglean'`、`inject = ['tools']`、`VERSION` 读 package.json（`src/host/shared/version.js`）。
- `apply(ctx)`（根 `index.js`）：
  - `ctx.inject(['llm','agentDefaultModel'])`：把宿主模型服务挂到 Proxy 上（`runtime/state.js` 的 `ctxRefRef`），供 `ai/llm.currentRoute` 读取；
  - `ctx.inject(['tools'])`：`toolsFor(ctxRefRef).map(t => toolCtx.tools.register(t))` → 只注册 **`vidglean`**；
  - `ctx.inject(['webServer'])`：`createApiHandler(() => ctxRefRef.current)` → `webServer.register({kind:'prefix', path:'/api/vidglean', handler})` → 只注册 **`/api/vidglean`**；
  - 凭据服务通过 `ctx.get('credentials')` 可选读取（不存在时降级，见 §8）；
  - `ctx.effect` / `ctx.inject` 返回 disposer，卸载时注销工具、路由与状态。
- Client 侧（`src/client/panel-apply.js` → `client.js`）：`ctx.slots.inject('sidebar.panellist')` 注册「观笺」；`ctx.slots.inject('main')` 注册 `StudyApp`；`ctx.effect` 注入 `<style data-dsh-vidglean>`；`window.__ModuleLoader__.load({id:'dsh-vidglean', factory})`。
- 包清单：`main` 与 `exports["."]` → 根 `index.js`；`exports["./client"]` → 根 `client.js`；`dsh.bundle.patch=./cordis.patch.yml`、`dsh.client.platform='web'`、`peerDependencies["@deepseek-ai/dsh-tools"]="^0.3.0-rc.4"`。
- 宿主测试从具体模块导入（`index.js` 的 `apply`、`src/host/runtime/{jobs,environment,state}.js`、`src/host/settings/validate.js`、`src/host/library/{store,knowledge}.js`、`src/host/media/{youtube,platforms}.js`、`src/host/ai/{llm,prompts,json}.js`、`src/host/ops.js` 等），不再有 `__testOps` 测试门面。

## 4. 两条入口、一套 op

### 4.1 Agent 工具 `vidglean(action, …)`

| 类别   | action                                                | 行为                                                                                                                                                      |
| ------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 取材   | `ingest`                                              | 只转写、不调模型（`opIngest` → `prepare`）→ 返回 `formatIngestResult`                                                                                     |
| 一条龙 | `learn`                                               | `opLearn`：ingest → summary → notes → cards → quiz；每步 try/catch，失败记 `*Error` 不中断                                                                |
| 分步   | `summary / notes / cards / quiz`                      | 调对应 analyze 函数 → 写 JSON → 更新 meta 摘要字段                                                                                                        |
| 追问   | `ask`                                                 | `rankSegments(transcript.segments, question, 10)` → 带 `[mm:ss]` 引用的回答 → 追加 `chat.json`；不带 id/url 时走 `ask-all`                                |
| 跨视频 | `ask-all`                                             | `opAskAll`：跨多个视频检索并回答（`topK` 默认 4、`perVideo` 默认 4，可加 `platform`/`tag`/`collection` 筛选）→ 带 `[#n mm:ss]` 来源引用；不写 `chat.json` |
| 阅读   | `list / show / doctor`                                | 资料库列表 / 单条详情 / 依赖自检                                                                                                                          |
| 管理   | `search / tag / pack / import-pack / export / delete` | 全库正文搜索；写 tags；知识包（`ids` 数组可选）；导入知识包（`dir`/`overwrite`）；`notes.md`；删目录+该 id 的 exports 快照                                |

`execute(args, exec)` 把调用方拥有的 `exec.signal` 透传到 op 与子进程（`AbortError` 会原样抛出，由 DSH 归类为 `ABORTED`，不再写成错误文本）；其余异常统一转成 `VidGlean（观笺）出错（CODE）：…` 文本 + 最近 8 条日志。`timeoutMs` 1 小时。`toolsFor(ctxRef, deps)` 支持注入 op 实现，用于回归测试。

### 4.2 Web API `/api/vidglean/*`（同源、无框架）

- **读**：`GET /status`、`/library`、`/video?id=`、`/cover?id=`、`/account`、`/storage`、`/search?q=&platform=&tag=&limit=`（limit 1–100）、`/jobs`（最近 30）、`/job?id=`、`/knowledge-home`（首页聚合：统计 / 今日复习清单 / 跨视频概念索引 / 最近 5 条）、`/media?id=&kind=video|audio`（本地媒体流：支持单段 `Range`，200/206 + `Content-Range`，越界 416；词法 + realpath 双检只允许 `library/<id>/` 内文件）。
- **写**：`POST /settings`（仅 `asrModel/language/keepMedia/provider/model/youtubeProxy/youtubeMaxHeight/genericProxy/genericMaxHeight/youtubeBrowser`；其他键 400 `BAD_SETTING`；值类型/范围也校验：asrModel 枚举、youtubeMaxHeight/genericMaxHeight ∈ {360,480,720,1080}、youtubeBrowser ∈ 空|chrome|edge|firefox|brave|chromium|opera|vivaldi、language 枚举、proxy 形如 `http[s]://` 或 `socks5://`、keepMedia 布尔）、`/bili-qr`、`/bili-qr-poll`、`/bili-sessdata`、`/bili-logout`、`/youtube-cookies`、`/yt-test`、`/video-tags`、`/video-review`、`/knowledge-pack`、`/knowledge-pack-import`、`/ask-all`、`/open-folder`、`/storage/clean`、`/jobs`、`/jobs/cancel`、`/jobs/clear`。
- 统一响应：`{ ok:true, value }` / `{ ok:false, error, code? }`；404/400/409/413/500 有对应 HTTP 状态；`readBody` 上限 2 MiB（超出 413 `BODY_TOO_LARGE`）。`/status` 与 `/account` 只返回 `hasCookie` / `hasYoutubeCookies` 等布尔与字节数，不返回 Cookie 值或路径。
- **性能**：`environment()` 要顺序 spawn FFmpeg、探测模型文件与 yt-dlp（3 个探针），`/status` 用 60s TTL 缓存 + in-flight Promise 去重；`?fresh=1` 强制重探（客户端「重新检测依赖」按钮）；`accountInfo` 的 B 站登录态同样缓存 60s。`/doctor` 仍直接探测。`/status.env.youtube` 同时给出 `genericProxy`（`genericProxy` 空则回退到已解析的 YouTube/自动代理）、`genericProxyConfigured`、`genericMaxHeight`；`POST /yt-test` 传 `platform:'generic'` 时按 `genericProxy → youtubeProxy → 自动探测` 选代理（`body.proxy` 显式值优先）；`opIngest` 以 `getAdapter(input)` 的真实适配器为准，`params.platform` 只是识别失败时的提示（不让 HTTP 传旧 platform 选错代理/画质/cookies）。
- **任务队列**：`POST /jobs {action, …}` → `startJob` 把任务存进内存 `Map`：`{id, action, params, status: running|done|error|cancelled, logs[≤200], result, error, startedAt, finishedAt}`；Client `pollJob` 每 1.2 s GET `/job?id=`。job 完成后对 **ingest / summary / notes / cards / quiz / learn** 写结果快照 `exports/<safeId>-<action>.json`（`safeId` 防路径穿越）；**ask / ask-all / export 不写快照**（export 只写 `library/<id>/notes.md`）。
- **跨视频问答两条 HTTP 入口**：`POST /jobs {action:"ask-all", question, topK?, perVideo?, platform?, tag?, collection?}` 是正式 job（`JOB_HANDLERS['ask-all'] → opAskAll`，可 `GET /job` 看进度 / 日志、`POST /jobs/cancel` 取消；无匹配直接返回不调 LLM、不写 `chat.json`）；同步的 `POST /ask-all` 保留兼容（也透传 AbortSignal：请求断开即中止）。`ask-all` 是只读动作，不在 `WRITE_ACTIONS`（不参与 `JOB_CONFLICT`），不在 `AUTO_RESUME_ACTIONS`（重启后 running → `interrupted`）。
- **并发与容量**：`Map` 上限 100（`pruneJobs` 只淘汰已完成的最老条目）；同一视频的写任务互斥、删除前检查运行中 job（409 `JOB_CONFLICT`）；`POST /jobs/cancel {id}` → `AbortController.abort()` → 正在跑的 op 收到 signal → `status='cancelled'`；客户端进度页有「取消任务」按钮。`ask-all` 是读类 job：不与其它写任务互斥，取消信号在检索循环（`retrieveCrossSources`）与 LLM 调用处都会检查。 **`reindex` 为全局独占写**（`WRITE_ACTIONS` 含 reindex）：与任何写任务互斥，`ask-all` 仍可并行。
- **共用 op**：面板「一键学习」走 `/jobs` → `opLearn`；Agent 走 `vidglean learn` → 同一 `opLearn`。无第二套业务逻辑。

## 5. 平台层（PlatformAdapter 注册表）

- 注册表在 `media/adapters.js`：静态 `BUILTIN_ADAPTERS` = **youtube → bilibili → generic**（first match wins），每项 `{ id, label, matches(input), resolveId(input,{cookie,signal}), prepare(input,opts), capabilities }`。
- `pipeline.prepare(input,opts)` 与 `media/ids.resolveIdFromUrl` 都走同一注册表（`getAdapter(input)` / `getAdapterById(opts.platform)`）；未知输入抛 `StudyError('BAD_INPUT', UNRECOGNIZED_INPUT_MESSAGE)`（文案与 0.1.x 一致）。`platformOf` / `labelOf` / `PLATFORM_LABELS` 仍兼容导出。
- 扩展：`registerAdapter(adapter, { before: 'generic' })`（默认插在 generic 兜底前；`before: 'youtube'` 置顶；`before: null` 追加）；`unregisterAdapter(id)` 只删动态注册。无模块顶层 I/O。
- 本地 ID：B 站 `<BV>-p<page>`；YouTube `yt-<11位>`；generic `web-<host>-<hash8>`（URL path+search 的 FNV-1a）。
- **cookie 隔离**：`capabilities.acceptsYoutubeCookies` 仅 youtube 为 true；`needsYoutubeCookies(input)` 供 `opIngest` 决定是否创建 YouTube cookies 临时文件；bilibili / generic 的 prepare wrapper 也会防御性剥离 `cookies`，generic 不再拿到 YouTube cookies。
- **字幕回退（0.3.0）**：`getCaptions` 用 `--sub-format json3/vtt/srt/best`，`parseVtt` / `parseSrt` / `parseCueTime` 解析非 json3 字幕（优先 json3）。**0.5.0 起** `getCaptions` 的临时 `cap.*` 字幕文件在每次尝试结束（成功/空/中止）与每次语言尝试前清掉（`cleanupCaptionFiles`），cache 命中 re-ingest 也清残留；`/storage/clean` 顺带清旧版本遗留的 `cap.*`。
- **generic id 归一（0.3.0）**：`normalizeGenericUrl` / `extractUrlId` 去掉 `utm_*` / fbclid / gclid 等跟踪参数并排序其余 query；`extractUrlIdLegacy` / `genericIdCandidates`；generic `resolveId` 先查旧 id 目录（懒别名），`meta.url` 存归一 URL。
- **诚实边界**：generic 有独立 `genericProxy`（空则回退 YouTube 代理/自动探测）与 `genericMaxHeight`（默认 720，不跟随 YouTube）；字幕支持 json3 / vtt / srt（优先 json3）；无 per-site 凭据（YouTube cookies 全局一个）；需登录 / DRM / 付费站点不可用。

## 6. Ingest 流水线

```
resolve input → 元数据
   ├─ B 站：getView + pickPage → 写 meta.json（保留 prior 的 tags/collections/favorite/studiedAt）
   └─ YouTube/generic：tmpDir 里 yt.getMeta（失败则删 tmp，不留空条目）→ 移入 library 目录 → meta
转写（已有 transcript 且非 force 则跳过）
   ├─ 字幕：B站 CC/AI 或 YouTube/yt-dlp json3 / vtt / srt → transcript.json
   └─ 无字幕：下载音频 → ffmpeg 抽 16k wav（失败直接 ASR_FAILED）→ whisper-worker（sherpa-onnx）→ transcript.json
        └─ 0 段 → StudyError('ASR_EMPTY')（B 站与 YouTube 两条路一致）
meta.status='transcribed'
keepMedia? 下载媒体（B 站 DASH→m4s+m4a→mux mp4；yt-dlp ≤ 设置高度）→ meta.files（只记实际存在且非空的文件）
```

- 临时产物 `.asr.json`、`audio.wav`、`.yt-tmp-*` 用后清；`ensureMedia` 会重试缺失的 mp4。
- **B 站 durl 回退**：`getDash` 失败 / 无音轨 → `getDurl`（`playurl?fnval=1`）下载单文件到 `audio.m4a`（`keepMedia` 时硬链接/复制为 `video.mp4`，`.durl-single` 标记复用）。**0.6.0 起多段 durl**：`pickDurl` 返回 `parts` → 逐段下载到 `.durl-parts/part{i}.m4s` → ffmpeg concat demuxer → `audio.m4a`/`video.mp4`；失败 `DURL_CONCAT`。
- **ASR 语言**：B 站 `lang==='zh'` 且无 `^zh` 字幕 → 自动 `'auto'`；`pickAsrLang(lang, subs)`。
- **yt-dlp maxHeight**：`formatArgs` 的回退链全部 `height<=h`（无裸 `/best`）；失败提示 `NO_FORMATS`；`--retries 3 --fragment-retries 3`。
- **下载完整性**：`downloadTo` 写 `<dest>.part` 再 rename；`Range` 续传（仅 206 且 Content-Range 对齐才 append）；核对长度（`DOWNLOAD_INCOMPLETE`）；可重试错误退避 2 次；`.part` 保留供下次续传；不覆盖已有完整文件。
- **取消**：`signal` 从 `vidglean` 的 `exec.signal` / job 的 `AbortController` 一路传到 `op*` → `ai/llm.streamCompletion` → `prepare` → `bili.*` 的 fetch `signal` 与 `run` / `runYtDlp` / whisper-worker 子进程 `kill()`；`opLearn` 取消时立刻停止后续步骤而不是把取消记成 `*Error`。
- 重入：已有转写复用（`force` 才重做）；`opDelete` 删目录与该 id 的 exports 快照。
- 错误码：`BAD_INPUT`、`ASR_EMPTY`、`ASR_FAILED`、`NO_AUDIO`、`NO_FORMATS`、`UNSUPPORTED_URL`、`YOUTUBE_*`、`BiliError` 等。

## 7. AI 层

- **路由**：`currentRoute(ctx, settings)`：settings 的 provider+model → 否则 `ctx.agentDefaultModel.currentSelection()` → 否则 `null`（NO_MODEL）。统一走 `ctx.llm.stream({provider, model, system, messages, maxTokens, sessionId})`，`sessionId='vidglean-<id>'`。
- **产物**：summary（7 段 Markdown；超 52000 字符预算时分块 map-reduce，块摘要缓存 `cache/<id>/chunk-summaries.json`，`promptVersion=summary-chunk-v1`）；notes（title/overview/chapters[]/concepts/formulas/tips/takeaways，`normalizeNotes` 容错归一，拒绝空笔记，`repairNotesTimestamps` 吸附到转写片段）；cards（12–20，最多存 40）；quiz（8–12，合并硬上限 20）；ask（BM25-lite 检索 + 时间戳引用）。
- **长视频分块（0.3.0）**：notes / cards / quiz 也超出各自输入预算（52000 / 42000 / 36000）时 map-reduce；块上限 40000 / 36000 / 30000；缓存 `cache/<id>/{notes,cards,quiz}-chunks.json`（schema `dsh-vidglean/<kind>-chunks@1`、`promptVersion=notes-chunk-v1` 等、签名含 transcriptSignature，quiz 还含 notes digest）；逐块原子落盘、可续跑；notes 一次 reduce（失败回退确定性合并）；cards ≤40、quiz ≤20，去重 + 时间序 + 均匀采样；共用 `chunks.js` 的 `runChunkMap` / `readChunkCache` / `writeChunkCache` / `chunkCachePath`。
- `timestamps.js` 的 `snapToTranscript` 用 bigram Dice 相似度吸附（0.3.0 修 `_contain` 对 Map 误用 `.length` 导致恒 0 的 bug）。
- **RAG（`ai/ask.js`）**：`rankSegments` BM25-lite（IDF + 长度归一 + 数字/时间加成；零命中返回 `[]`，不兜底）；`answerQuestion` 零命中不调 LLM、返回 `NO_MATCH_ANSWER`；`citations` 从答案实际出现的 `[mm:ss]` 提取（`citationsFromAnswer`，去重升序，`{t,end,text}`），`retrieved` 为检索片段。
- **长度预算**：`transcriptForPrompt` 严格 ≤ maxChars（头 88% + 尾 12%）；`parseJsonLoose` 容错解析（去 code fence、去尾逗号）。
- **导出**：`renderNotesMarkdown(meta, transcript, summary, notes, quiz, cards)`；`transcript=null` 时不输出「五、原文」。`opExport` 写 `notes.md`。

## 8. 设置、凭据与存储

### 8.1 数据根

`DATA_ROOT = process.env.VIDGLEAN_HOME || join(DSH_HOME, 'vidglean')`，`DSH_HOME = process.env.DSH_HOME || ~/.dsh`。**只有这一个根**：无旧目录回退、无旧环境变量、无 v1 设置迁移。启动时 `ctx.effect(store.ensureRoot())`。

### 8.2 目录

```
~/.dsh/vidglean/
├─ settings.json            # schema 3：{schema:3, bili:{uid,nickname,lastVerifiedAt}, youtube:{proxy,maxHeight}, transcribe:{asrModel,language,keepMedia}, provider, model}
├─ library/<id>/            # 一条视频一个目录
│   ├─ meta.json            # id/platform/title/author/duration/cover/url/stats/tags/collections/favorite/studiedAt/status/transcriptSource/files...
│   ├─ transcript.json      # {source, language, duration, segments:[{start,end,text}]}
│   ├─ summary.json / notes.json / cards.json / quiz.json / chat.json
│   ├─ notes.md             # opSummary/opNotes/opCards/opQuiz 后自动同步；opExport 仍可重写
│   ├─ *.part               # 下载中的断点续传片段（完成后 rename 成目标文件）
│   └─ audio.m4a / video.m4s / video.mp4 / cover.webp / audio.wav(临时)
├─ exports/                 # 任务快照 <safeId>-<action>.json + knowledge-pack-<stamp>/
├─ jobs/<id>.json           # 任务持久化（schema 1；0.6.0 起白名单动作重启自动续跑，其它 running → interrupted）
├─ cache/search-index.json  # 0.6.0 持久搜索索引（gzip+base64；签名失效 + 损坏回退）
├─ cache/<id>/chunk-summaries.json  # summary 分块摘要缓存（签名 + promptVersion）
├─ cache/<id>/{notes,cards,quiz}-chunks.json  # 0.3.0 长视频分块产物缓存
├─ .yt-cookies-*.txt        # 仅 yt-dlp 调用期间存在（0600），结束即删
├─ models/                  # sherpa-onnx-whisper-<size>/ + silero-vad/
└─ bin/                     # yt-dlp 独立二进制（首次自动下载）
```

### 8.3 凭据（DSH credentials）

- 两条 owner-defined grant 记录：`dsh-vidglean/bilibili` → `{version:1, cookie, uid, uname, savedAt}`；`dsh-vidglean/youtube-cookies` → `{version:1, content, savedAt}`。
- 写入只走 `ctx.credentials.modifyRecord(key, mutate)`；清除走 `deleteRecord(key)`。服务通过 `ctx.get('credentials')` 可选读取，不强制 inject。
- `settings.json` **不再含** `cookie`、`youtubeCookies`、`cookiesPath`。`POST /settings` 拒绝 secret 键。
- **schema 2 自动迁移**：`ensureMigrated()` 把旧 `bili.cookie` / `youtube.cookiesPath`（读文件内容）写入凭据库，然后把 settings 重写为 schema 3 并删掉自有的 `youtube-cookies.txt`。幂等。若凭据服务不可用：返回 `blocked`，旧值保留在 settings 供读取，不删数据；`/status` 的 `credentials` 字段反映状态。
- **临时 cookies**：`withTempYoutubeCookies(dataRoot, content, fn)` 用 `randomBytes` 名写 `0600` 临时文件，`finally` 删除；`cleanupStaleTempCookies` 启动时清 24h 以上残留；`/storage/clean` 也清 `.yt-cookies-*` / `.yt-tmp-*` 等临时项。
- 现有凭据记录不会被覆盖式重置：迁移仅在当前记录不存在时写入（`current || {...}`）。

### 8.4 原子写与 ID

- `safeId`：`[^a-zA-Z0-9_-]→_，≤80`，空串抛错；`videoDir(id)` 拒绝空 id（避免等于 LIB_DIR）。
- `atomicWrite`：临时文件 `<file>.<pid>.<Date.now()>.<rand>.tmp` + rename（Windows 瞬时 EPERM/EBUSY 重试 ≤6 次，0.5.0 起）。`settings` 写串行化；chmod 600。
- **跨进程 meta 锁（0.6.0）**：`withMetaLock` 在进程内 promise 队列外再取 `library/<id>/.meta.lock`（`fs.open("wx")` 写 `{pid,ts,token}`，25ms 轮询 / 最长 10s → `META_LOCK_TIMEOUT`；死 pid / >30s / 本进程遗留 pid 视为 stale；finally token 校验 + EPERM 重试释放）。
- `opDelete` 用 `path.relative(LIB_DIR, dir)` 校验包含关系（不依赖 `\` 分隔符；0.1.0 的 `LIB_DIR + '\\'` 前缀在 POSIX 上恒 false 导致删除必失败，已修并有跨平台测试）。
- `listVideos()` 只读每目录 meta 返回 `summaryOf(meta)`；列表按 updatedAt 降序。**0.5.0 起** meta.json 存在但解析失败时不再静默跳过：返回 `id/title=目录名、invalid:true、metaError` 的占位 summary 并 `console.warn` 一次（client 资料库列表显示「meta 损坏」徽章）。
- 搜索：**0.6.0 起**持久索引 `cache/search-index.json`（外层 `{schema: search-index@1, version, savedAt, encoding: gzip+base64}`；entry `{n,s,m,t,k}` = name / 6 文件签名 / meta / 全文 / token 数组）。冷启动读一次；按 `size+mtimeMs+ctimeMs+ino` 签名逐条失效；删除 prune；损坏/版本不符/坏 gzip → 安全回退重建；`store.atomicWrite` 串行写盘；`searchCacheStats()` → `{size,builds,loads,saves}`；`forgetSearchVideo(id)` 由 opDelete 调用。**不是** posting-list 倒排 / 向量索引（仍是每视频 token 数组快照）；无 `knowledge.json` 唯一真源（刻意保留多文件真源）。
- 任务记录与下载 `.part` 会在数据根累积：终态任务保留 50 条（30 天以上未清）；`.part` 只在成功/删除/手动清理时消失。

## 9. 知识库

- **知识库首页聚合（`library/home.js` → `GET /knowledge-home`）**：`buildKnowledgeHome()/knowledgeHome({now})` 只读聚合：`stats`（videos/reviewed/learning/mastered/reviewCount/cards/quiz/chapters/concepts/chat/favorites/collections/lastStudiedAt/lastReviewedAt，来自 listVideos 的 meta + 逐视频读 quiz.json/chat.json/notes.json，坏 JSON 容错 0/[]）；`queue`（≤8；只收有闪卡或自测且非 error/invalid 的视频；排序 learning/new 优先 → 从未复习在前 → 更早的 lastReviewedAt 在前 → cardCount 降序 → id 升序；`reason: new|due|stale`（reviewed 且最近复习 >7 天为 stale）——**是静态清单，不是 SM-2 间隔重复**）；`concepts`（跨视频按 trim+小写去重，`credits`=出现在几个视频，同视频只计一次；credits 降序 → term 升序，≤60）；`recent`（listVideos 前 5 条）。并发读每条最多 16 个文件（`mapLimit(16)`）。
- `normTags`：字符串按 `[,，;；]` 切分、去 `#`、去重、≤30 个。
- `searchLibrary(query,{platform,tag,collection,limit})`：逐条读 meta / notes（含章节、要点、概念、公式、tips、takeaways）/ summary / cards / quiz / transcript，全部词命中的即命中，返回 `metaKnowledge` + snippet（含 `state` / `reviewCount` / `lastReviewedAt`）；**0.6.0 起**走持久索引缓存（见 §8.4），并新增 `searchLibraryScored`（IDF 加权部分匹配，供跨视频问答召回）。
- **跨视频问答（0.6.0）**：`vidglean(action="ask")` 无 id / `action="ask-all"` / `POST /ask-all` / `POST /jobs {action:"ask-all"}` → `opAskAll` → `retrieveCrossSources`（`searchLibraryScored` topK → `rankSegments` 段级 BM25；topK 默认 4、`perVideo` 默认 4（两者范围 1–8）、上下文 ≤12000 字；检索循环检查 `signal`）→ `buildCrossPrompt`（来源 `#1..#n`，要求 `[#n mm:ss]` 引用）→ `answerAcrossVideos` → `parseCrossCitations`（只认已检索来源且在段内/30s 容差）。无匹配 → `NO_CROSS_MATCH_ANSWER` 不调 LLM；跨视频 `chat.json` 不写（无归属）；`perVideo` 同时在 tool schema 与 HTTP body 中。
- **复习状态**：`meta.review={state:new|learning|reviewed|mastered,count,lastReviewedAt}`；`store.REVIEW_STATES` / `normalizeReview` / `setReview`；`POST /video-review {id,state}`；`summaryOf` 带 `state` / `reviewCount` / `lastReviewedAt`。
- **合辑**：`meta.collections`（normTags）可在概览编辑（`POST /video-tags {collections}`），资料库可按合辑筛选；`searchLibrary` 支持 `collection`。
- **知识包导入**：`importKnowledgePack(dir,{overwrite,isBusy})`（`knowledge.js`）校验 manifest / 安全 id / videos/ 路径（含 realpath 防符号链接），默认跳过已存在，`overwrite` 时保留本地用户状态与本地 `status`；**RMW 在 `withMetaLock(id)` 内完成**（新视频先建目录再持锁；锁内复查是否已被并发导入）；新导入视频 `status='new'`、`transcriptSource=null`（包内无转写）；`POST /knowledge-pack-import` 传 `isBusy: id => findRunningJobFor(id)`，有运行中 job 的条目进 `errors` 不写盘；HTTP `POST /knowledge-pack-import`、tool `import-pack`。
- `buildKnowledgePack(ids,{outDir,includeTranscript=false,includeChat=false})`：`exports/knowledge-pack-<ISO>/`；`manifest.json`（`schema:'dsh-vidglean/knowledge-pack@1'`, generator dsh-vidglean, generatorVersion 读 package.json, includes, items[].files 只列实际写入文件）+ README + `videos/<id>/`。
  - `meta.json` 投影：删 `files` 与非 http cover，避免绝对路径泄漏。
  - `notes.md` **现场**用 `renderNotesMarkdown` 生成（不读旧磁盘文件）；默认不含逐字稿/聊天/媒体/Cookie，`includeTranscript` 才带 transcript.json 与「原文」段。
  - notes 只在存在时输出；`quiz.json` 从磁盘读取。

## 10. 客户端（`src/client/*` → `client.js`）

- **源码分片**（28 片，按领域分子目录；拼接顺序在 `scripts/build-client.mjs` 的 `CLIENT_ORDER` 中显式声明，构建脚本递归枚举 `src/client/**/*.js` 防漏登记）：
  - 根：`bundle-header.js`（loader 外壳与 `React`/`h` 常量）→ `styles.js` → `state.js`（`useStudyState`：state/refs/loaders）→ `video-actions.js`、`settings-actions.js`（注入式 handler 工厂）→ `app-shell.js`（顶栏/资料库）→ `study-app.js`（`StudyApp` 容器）→ `panel-apply.js`（`PanelIcon` + `apply(ctx)`）。
  - `components/`：`confirm-dialog.js`（ConfirmDialog + 焦点陷阱工具 dialogFocusables / trapDialogTab）。
  - `lib/`：`api.js`（apiGet/apiPost）· `format.js`（时间/字节/平台标签/SETTINGS_TABS）· `markdown.js`（renderInline/Markdown）· `i18n.js` / `i18n-zh.js` / `i18n-en.js`（字典/翻译助手）。
  - `views/`：`views-kb.js` / `views-kb-parts.js`（KB 展示件：内联图标、状态 pill、统计卡、命中卡、答案引用渲染）/ `views-kb-data.js`（索引与数据页）· `views-study.js`（概览/总结/笔记/导图/闪卡/自测）· `views-session.js`（原文/追问/进度/横幅；原 `views-ask.js`，4 个组件只有 1 个是 ask，改名）· `views-home.js`（知识库首页：统计/今日复习/概念索引/最近更新）· `views-player.js`（`mediaKind`/`playerBar` 站内 `<video>`/`<audio>`，纯视图不调 hooks）。
  - `settings/`：`common.js`（settingsHead/settingsTabBar/accountCard）· `bili.js` · `youtube.js` · `transcribe.js` · `storage.js` · `router.js`（`viewSettings` dispatcher；原 `settings-view.js`）。
  - 仓库里不手改 `client.js`；改 `src/client/**` 后运行 `pnpm run build`（`scripts/build-client.mjs` 按 `CLIENT_ORDER` 拼接并 Prettier 格式化，输出根 `client.js`；移动/改名只动文件、不动内容时产物字节不变——实测 SHA-256 `356D4338…D34C17`）。
- 使用 `React.createElement`（别名 `h`），无 JSX、无 bundler、无运行期依赖；CSS class 前缀 `vg-`，样式注入 `<style data-dsh-vidglean>`。
- `StudyApp()` 持有 state（56 个 useState 槽位）：status/library/current/tab/busy/logs/error/flashOpen/quizShow/question/askBusy/settings/settingsTab/account/storage/libFilter/libStatus/libTag/libQuery/kbSearchHits/kbSearchQ/qr/jobProgress/dialog…；各 view/settings 组件为独立函数，只接收自己需要的 props。
- 布局：顶栏（观笺+v{version}、账号 pills、输入框、一键学习/仅转写/设置/导出知识包）→ 左侧资料库（平台筛选/状态/搜标题/搜正文/标签 chips）→ 右侧 8 content tabs（概览、AI 总结、知识点、思维导图、闪卡、自测、原文、追问）或 4 设置 tabs（B站/YouTube/转写与模型/存储与依赖）。
- 轮询：`pollJob` 1.2 s 一次；每次带出 `job.progress` → `jobProgress`，`runJob` 结束清空；进度页运行中渲染 `role="progressbar"`（measured: aria-valuenow + 百分比；否则 indeterminate 动画条）与「取消任务」按钮（`POST /jobs/cancel`）；2 小时超时；`cancelled` 单独处理。异步回写（ask/tags/favorite/生成）按 id 防护。
- **跨视频问答 UI（UX round 6，0.6.0 Unreleased）**：侧栏旧的「💬 全库提问」按钮 / `askAllPanel` 浮层与 `askAllOpen/askAllQ/askAllResult/askAllBusy` 四个 state 槽位已删除（56 → 52 槽）；全库问答只剩 **知识库 → 全库问答** tab。`KbApp` 自己的 `runAsk` 走 `POST /jobs {action:'ask-all', question, ...filters}`，随后每 1.2 s `GET /job?id=` 轮询：running 时显示 `progressBlock(askProgress)`（`progress.phase.ask` 等）与日志（`role=log`，复用 `.vg-log`）和「取消任务」按钮（`POST /jobs/cancel {id}`；取消不算错误，不弹失败横幅），done 后把 `result` 渲染为答案 + 引用 + 来源。空问题 / IME Enter 不提交，`askRef` 同步锁防同 tick 重复 POST。挂载时 `GET /jobs?list=1` 接回的 `ask-all` job 完成后写 `kbAskSeedRef.current = {question, result}` 并 `setTab('kb')`，`KbApp` 首次挂载消费该 seed 直接显示带引用的答案。EN 错误沿用 `err.code` → `errorText` → `error.code.*`（JOB_CONFLICT 等）；ASR 模型选项与 host 对齐：`tiny` / `base` / `small` / `medium` / `large-v3`（未知值回显）。
- **UX round 7（P2-2/P2-3/P2-12，0.6.0 Unreleased）**：**P2-2 reindex 接入共享 job**——`KbApp.runReindex` 不再自己轮询：调 `StudyApp.runJob('reindex', {force:true}, t('kb.reindexing'))`，进度/日志走共享 `busy/activeJobId/jobProgress/logs`，KB data pane 显示 `progressBlock` + 日志 + 「取消任务」（`cancelJob` → `POST /jobs/cancel`）；完成后 `loadStatus()` 并显示 `kb.reindexDone`，取消不算错误也不显示完成；`ASK_ALL_BUSY_KEYS` 增加 `reindex: 'progress.phase.reindex'`（恢复中的 reindex 也正确本地化）。宿主 `jobConflict` 把 reindex 当**全局独占写**（见 §9.1）。**P2-3 任务历史**——`state.js` 新增 4 个 useState 槽位（`jobHistory/jobHistoryBusy/jobHistoryMsg/jobHistoryErr`，52→56）：`loadJobHistory()` → `GET /jobs?list=1`，`clearJobHistory()` → 页内 `confirmDialog` → `POST /jobs/clear`；打开 progress tab 时 `useEffect([tab])` 刷新，`runJob` 结束与孤儿 job 结束时也刷新；`viewProgress` 下方 `jobHistoryList` 列出 action/状态/开始时间/目标摘要/错误/可折叠日志（`<details>`，复用 `.vg-log`），运行中的行可点「查看进度」；`.vg-job*` 样式。**P2-12 侧栏↔KB 筛选联动**——`kbFilters` 由 `StudyApp` 从 `activeFilter/libTag/libCollection` 派生传入 `KbApp`，`onFilterChange` 写回三个 setter；KB 平台 chip / 标签 / 合辑选择即写侧栏 state，侧栏改筛选 KB chips/selects 同步；`videoActions.runKbSearch` 的 `GET /search` 增加 `platform`（来自 `libFilter`，`all` 不传）且保留 `tag`/`collection`。新增 3 个 i18n 组（`progress.phase.reindex` + `jobs.*` 共 28 key，596→624）；新增 5 个 client 用例 + 2 个 host 用例（reindex 全局锁），623 用例；`client.js` 366,828 字节（~358 KB）；`styles.js` 449 行（450 上限内）。
- **对话框**：`state.js` 的 `dialog` + `confirmDialog(opts): Promise<boolean>`；`ConfirmDialog` 是自写 a11y 组件（role=dialog、aria-modal、Esc、Tab 焦点循环、关闭后恢复焦点）。`window.confirm` / `alert` 已全部移除（导出改为页内 role=status 提示）。扫码 dialog 同样有焦点管理。
- **主题**：`styles.js` 只用 `--dsw-alias-*` 语义 token（无 var fallback 字面）；alpha 用 `color-mix`；焦点用宿主 focus ring；仅平台徽标 3 色 + 二维码白底保留字面。
- **知识库首页 / 站内播放器 / YouTube 浏览器登录（UX 反馈批次）**：无选中视频时 `StudyApp` 渲染 `views-home.js` 的 `viewHome`（默认视图）：6 个统计瓦片（视频/闪卡/自测题/章节/概念/复习次数）、「今日复习」静态清单（reason 徽标 + 「去复习」按钮直达 flashcard/quiz tab；明确标注不是 SM-2）、「概念索引」（默认 12 条，`aria-expanded` 展开全部；`credits>1` 显示「跨 N 个视频」；点来源打开视频）、「最近更新」。选中视频时资料库标题行出现「知识库首页」按钮（`openHome`）→ 回到首页并刷新 `GET /knowledge-home`；`refreshLibrary()` 同时触发 `loadHome()`；`GET /knowledge-home` 失败时回退零值，不阻塞旧 host。**站内播放器** `views-player.js` 的 `playerBar`：`meta.files` 有 `mp4/video` → `<video>`，仅有 `audio` → `<audio>`，`src=api/vidglean/media?id=<id>&kind=video|audio`、`controls`、`preload=metadata`；位于 study tabs 之下、内容之上。`openAt(meta,sec)`（lib/format.js）在 `activePlayer.id === meta.id` 时改为 `activePlayer.seek(sec)`（state.js 每渲染注册；`seek` state → `useEffect` 写 `mediaRef.current.currentTime` 并 `play()`），无本地媒体或未选中该视频时仍 `window.open` 原片 `?t=`。**YouTube 设置**：`settings.youtubeBrowser`（select `vg-yt-browser`，8 个选项：空/chrome/edge/firefox/brave/chromium/opera/vivaldi）+ 「读取该浏览器并测试」按钮 → `POST /yt-test {proxy, browser}` → host 用 `--cookies-from-browser <browser>`（`netArgs`；cookies.txt 存在时优先 cookies 文件）；`loadStatus` 同步 `youtubeBrowser`（受 draft dirty 保护）；`ownYoutubeSave` 随 `/settings` 一并保存；新增 host 错误码本地化 `YOUTUBE_COOKIE_DB_LOCKED` / `YOUTUBE_COOKIE_DECRYPT` / `YOUTUBE_COOKIE_DB_MISSING` / `YOUTUBE_BOT` / `YOUTUBE_PRIVATE` / `YOUTUBE_MEMBERS` → `error.code.*`。顶部 YouTube pill 未配置文案改为「免登录可学 / works without login」。
- **i18n**：`panel-apply.js` 的 `inject` 含 `'locale'`；`ctx.locale.register('dsh-vidglean', { zh, en })`（624 key）+ `ctx.locale.bind('dsh-vidglean')`；可见文案走 `t()`；slot 注册带 `locale`。宿主语言切换即时生效。
- **知识库 UI（0.3.0）**：概览的复习状态四态按钮 + 复习次数/日期、合辑 chips/编辑、资料库的复习状态/合辑筛选与 badge；设置 → 存储与依赖 的知识包导入卡片（目录、overwrite、计数/错误提示）。
- **类型门禁（0.3.0）**：`tsconfig.client.json` + `types/client-globals.d.ts` 把 `client.js` 纳入 `pnpm run typecheck`（strict:false）。
- **契约（0.3.1）**：`store.js` 新增 per-video 写锁原语 `withMetaLock` / `updateMeta` / `patchMeta` / `mergeIngestMeta`（内存队列，process 内串行）；`setReview`、`video-tags`、tool `tag`、`opSummary` / `opNotes` / `opCards` 改为锁内字段级 patch；ingest 用 merge/patch 保留并发期间的用户状态；`writeMeta` 保留但仅作兼容整写（不再被内部调用）。
- a11y：设置 tabs 有 tablist/role=tab；卡片与资料库条目支持 Enter/Space；错误/进度按钮是真 button；`aria-live` 状态区；进度条 role=progressbar；ConfirmDialog/扫码 dialog 有焦点管理。
- 测试：`test/client/client-modules.test.mjs` 校验构建一致、语法、loader/slot 契约与分片结构；`scripts/build-client.mjs` 的 `buildClientSource()` 同时供构建与测试使用。

## 11. 失败策略与安全

- `opLearn` 部分成功：每步失败记录在 result 的 `*Error`，面板显示横幅并可重试失败项。
- API 参数校验：`video-tags` 要求对象；favorite 只认 boolean；search limit clamp 1–100；`readBody` 非对象回落 `{}` 且 ≤2 MiB；`/settings` 白名单键 + 值校验。
- 路径安全：safeId 拒空；opDelete 用 `path.relative` 校验 dir 在 LIB_DIR 内、且不是 LIB_DIR；exports 快照文件名用 safeId；（只删这六类快照；ask/export 从不写快照）。
- 封面 SSRF：`GET /cover` 本地 `cover.webp` 优先（任意平台）；仅 `platform === 'bilibili'` 且 host 属于 B 站封面 CDN 白名单（`hdslb.com` / `biliimg.com` / `bilibili.com` 及其子域，`isBilibiliCoverHost`）才服务端 fetch `meta.cover`；`redirect:'error'`、8 s 超时、`Content-Length` 预检 + 5 MiB 流式上限、`image/*` content-type 白名单；上游非 2xx / 超时 / 超限 / 非图片 → 502，不允许的来源 → 404（不 fetch）。`fetchRemoteCover(url,{timeoutMs,maxBytes})` 导出供测试注入。
- 卸载：`apply(ctx)` 的 effect disposer 在 `ctxRefRef.current === ctxProxy` 时恢复 `prevRef`（0.1.0 的条件恒不成立，proxy 永不释放）。
- 隐私：Cookie/SESSDATA 存 DSH 凭据库；settings.json 仅非敏感设置；知识包剥离绝对路径；LLM 走宿主 `ctx.llm`。
- 无云端服务、无统计；运行期 npm `dependencies` 3 个：`uqr`、`sherpa-onnx-node`、`https-proxy-agent`；peer 依赖只有 `@deepseek-ai/dsh-tools`（由 DSH 安装提供）。

## 12. 已知缺口 / 后续方向

> 0.3.0 已清掉：长视频 notes/cards/quiz 分块、复习状态 / 合辑 / 知识包导入、VTT/SRT 字幕回退、generic 去 utm + 旧 id 懒别名、删除清 cache、storage/clean 清 .part、job 30 天保留、`src/client` 纳入 tsc、`snapToTranscript` 恒 0 的 bug。0.2.0 及更早已清掉见 CHANGELOG。
> 0.6.0 已清掉：持久搜索索引（`cache/search-index.json`，gzip+base64，签名失效/损坏回退）；跨视频问答（`ask` 无 id / `ask-all`，`POST /ask-all`，`[#n mm:ss]` 引用验证）；多进程 meta 文件锁（`library/<id>/.meta.lock`，stale 清理，超时 `META_LOCK_TIMEOUT`）；job 重启自动续跑（白名单 `summary/notes/cards/quiz/export`）；B 站 durl 多段（`parts` + ffmpeg concat，`DURL_CONCAT`）；per-site 网络设置（`genericProxy`/`genericMaxHeight`）；a11y 专项（tablist/tab/tabpanel、aria-selected/controls、方向键、闪卡 aria-expanded、label htmlFor、live region）；`HF_ENDPOINT` 覆盖 Silero VAD；transcode 100% / whisper 98.9% 覆盖率；bumpp 12 尝试后回退（peer 图破坏 dsh-tools import，保持 10.4.1）；branch protection（7 required checks）+ vulnerability alerts。
> 0.5.0 已清掉：YouTube `cap.*` 字幕残留（含 re-ingest 与 `/storage/clean`）；搜索缓存签名加 ctime/inode + 500 条上限；坏 meta.json 占位可见；进度 phase 本地化（`phaseKey`）、设置草稿不再被 `loadStatus` 覆盖、导入包状态筛选、IME 回车、标签/导入双提交、QR 轮询竞态、时间戳键盘可达；`tools.js`/`ai/json.js`/whisper 下载测试补齐（覆盖率 87.2%→90.4% line）；`pnpm run coverage:gate` 门禁 + CI `coverage` job + Dependabot；eslint 10 / @types/node 26 / https-proxy-agent 9 / pnpm 12.30.1；Node ≥22.18。
> 0.4.0 已清掉：工具名统一为 `vidglean`；pnpm 强制安装守卫；lint 正确性规则（含 no-shadow/no-param-reassign/consistent-return）；5 个 TS strict 子项；ingest-ytdlp/ingest-bili 注入式测试覆盖（行覆盖 7.84%→100%、56%→100%）；HTTP routes 覆盖；listVideos/search 性能与预算测试；运行 job 时复习按钮同时禁用。

1. **平台**：generic 已有独立 `genericProxy`（空则回退 YouTube 代理/自动探测）/ `genericMaxHeight`（默认 720，不跟随 YouTube）；**仍未做**：per-site 凭据（YouTube cookies 仍全局一个）、真正的 per-site 设置页（目前 generic 与 YouTube 共用设置页的「其他站点」区）。B 站 durl 多段已支持（0.6.0）。
2. **存储**：刻意保留多 JSON 文件真源（不做 knowledge.json）；**0.6.0 起**持久搜索索引 `cache/search-index.json`（gzip+base64，按文件签名增量失效；不是倒排 posting list，仍是每视频 token 数组的全量快照，体积随全库全文线性增长——真倒排 posting list 仍未做；**向量语义索引已做**：`cache/embeddings/<id>.json` + `GET /kb/search` 的 hybrid 检索，见 §9.1）；无 `Config` 落地（settings.json 仍是唯一非敏感配置）。
3. **状态**：**0.6.0 起**同机文件锁 `library/<id>/.meta.lock` 覆盖多进程写（NFS/多主机不适用）；job 重启自动续跑白名单 `summary/notes/cards/quiz/export`（ask/ingest/learn/delete 仍只标 interrupted）；job 终态 50 条 + 30 天龄期双上限；长视频分块缓存随 opDelete 清理，但失败/取消留下的 `.part` 需手动 `storage/clean` 才清。
4. **测试**：node:test 用例数**以 `pnpm test` 输出为准**（本批实测 623 用例 / 35 个测试文件；0.6.0 时为 485、0.5.0 时为 393）；无真实浏览器 E2E（client 是 React stub 驱动）；真实联网只冒烟了 B 站 live view/getDash/getDurl 下载、yt-dlp live getMeta、真实 LLM 分块 summary 与 ask；真实 notes/cards/quiz 分块 LLM 全链路、真实 VTT/SRT 下载未冒烟；CI 矩阵 ubuntu + windows × Node 22/24/26。
5. **AI**：**0.6.0 起**有跨视频问答（BM25-lite + IDF 打分 + 可选 embedding 语义检索、topK 来源、`[#n mm:ss]` 引用验证；不是端到端 RAG 训练模型）；citations 是「答案里出现的时间戳 + 映射段」，不等同于模型实际推理依据；长视频分块串行调用（3h+ 会慢，但每块可续跑）；notes 的 reduce 长视频多 1 次调用；quiz 合并上限 20、cards 40；`snapToTranscript` 阈值启发式（0.38/0.5），非人工核实。
6. **知识库**：有知识库首页（统计瓦片 + 静态「今日复习」清单 + 跨视频概念索引 + 最近更新）与站内播放器；但「今日复习」只是按复习状态/最近复习时间排序的静态清单（**不是 SM-2 间隔重复**，没有到期日/间隔调度、没有每日统计历史）；无知识包双向同步（导入不合并 chat 本地互删，只覆盖有包内 chat 时）；无主题/多级树（collections 是平铺标签式）。
7. **客户端**：`src/client` 的 tsc 是 strict:false 的尽力检查（client.js 整体）；英文翻译仍为初翻；`locale` 运行时切换未做真实浏览器验证；a11y 0.6.0 已做 tablist/aria/方向键/闪卡 aria-expanded/label/live region，但未做完整 WCAG 审计 / 自动化 axe 扫描。
8. **发布**：npm **尚未发布**（本机 npm 未登录，registry 404，`ENEEAUTH`）；GitHub Release + tag 已就位至 v0.6.0；`prepublishOnly` 已加 `pnpm run check`；branch protection 已开（7 个 required checks）+ vulnerability alerts + Dependabot。**仍未做**：npm 发布需要用户 npm 登录。

## 13. 关键契约速查

- 工具：`vidglean`（唯一；无旧别名）。HTTP：`/api/vidglean/*`（唯一；无旧前缀）。
- 环境变量：`VIDGLEAN_HOME` / `VIDGLEAN_FFMPEG` / `VIDGLEAN_YTDLP_BIN` / `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES` / `HF_ENDPOINT`；跨进程 meta 锁可调 `VIDGLEAN_META_LOCK_WAIT_MS`（默认 10000）/ `VIDGLEAN_META_LOCK_RETRY_MS`（默认 25）/ `VIDGLEAN_META_LOCK_STALE_MS`（默认 30000）；搜索索引跨进程锁 `VIDGLEAN_SEARCH_LOCK_WAIT_MS`（默认 2000）/ `..._RETRY_MS` / `..._STALE_MS`（默认 30000）。
- 本地 ID：`<BV>-p<page>` / `yt-<id>` / `web-<host>-<hash>`（0.3.0 起 hash 去 utm 等跟踪参数；旧 id 懒别名）。
- settings schema 3；凭据 key `dsh-vidglean/bilibili`、`dsh-vidglean/youtube-cookies`；知识包 schema `dsh-vidglean/knowledge-pack@1`。
- 数据根：`~/.dsh/vidglean`（唯一）；`jobs/`（任务记录）与 `cache/<id>/`（summary / notes / cards / quiz 分块缓存）。
- 复习状态：`meta.review={state,count,lastReviewedAt}`；HTTP `POST /video-review`；知识包导入 `POST /knowledge-pack-import`（tool `import-pack`）。
- 字幕：`getCaptions` 支持 json3 / vtt / srt；`parseVtt`/`parseSrt`/`parseCueTime`。
- 类型检查：`tsc -p tsconfig.json`（host/test） + `tsc -p tsconfig.client.json`（client.js，strict:false）。
- 任务：`progress: {mode, phase, phaseKey?, phaseParams?, current?, total?}`（0.5.0 起带 `phaseKey` 供 client 本地化；`phase` 中文保留向后兼容）；jobs 持久化；`setProgress` 第 3 参数；`GET /job` 带 `progress`/`resultRef`。
- 适配器：`media/adapters.js` 的 `getAdapter/getAdapterById/registerAdapter`；`capabilities.acceptsYoutubeCookies`；`needsYoutubeCookies(input)`。
- 版本：package.json 0.6.0；`/status.version` 读 package.json。
- 发布：`pnpm run release`（bumpp）→ `git push --follow-tags` → `gh release create`（notes 用 `node scripts/release-notes.mjs --out notes.md`，UTF-8）→ `npm publish --access public`；发布前 `pnpm run check`；完整清单见 `docs/PUBLISHING.md`。
- 构建：`pnpm run build`（src/client → client.js）；`pnpm run check` 先 `verify:pnpm`，再只读的 `build:check`，然后 format/typecheck/lint/test/verify:pack（**不会**替你重写 `client.js`）；`pnpm run typecheck` 同时查 host 与 client。
- 其他文档：`README.md`（使用）、`docs/PROVENANCE.md`（来源与出处）、`CHANGELOG.md`（变更）。
