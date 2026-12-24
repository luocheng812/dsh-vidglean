# 参与贡献（CONTRIBUTING）

> 适用于 dsh-vidglean（观笺）0.6.x。先读 [README.md](../README.md)（使用）、[ARCHITECTURE.md](ARCHITECTURE.md)（分层、数据流与边界）和 [PUBLISHING.md](PUBLISHING.md)（发版）。本文讲本地怎么跑、改代码要守什么、怎么测、怎么提交。
> 0.4.0 有两处容易绊人的变化：Agent 工具名是 `vidglean`（旧名不再注册）；**只能用 pnpm**（0.4.1 起 `pnpm run check` 的第一步 `pnpm run verify:pnpm` 只认 pnpm；0.4.0 的 `preinstall` 守卫已移除）。

## 0. 30 秒上手

```bash
node --version         # ≥ 22.18（CI：22 / 24 / 26）
pnpm --version         # 12.30.1（package.json#packageManager）
ffmpeg -version        # 唯一系统依赖
pnpm install --frozen-lockfile
pnpm run check         # 全门禁：verify:pnpm → build:check → format:check → typecheck → lint → test → verify:pack
```

> 不要运行 `npm install` / `npm ci` / `yarn`。如果 `pnpm run ...` 报 `verifyDepsBeforeRun`，先 `pnpm install --frozen-lockfile` 同步 `node_modules`。

## 1. 开发环境

| 组件    | 要求                                                           | 说明                                                                                |
| ------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Node.js | ≥ 22.18                                                        | CI 矩阵 Node 22 / 24 / 26；本机开发也在 26 上跑过。见 `package.json#engines.node`。 |
| pnpm    | 12.30.1                                                        | `package.json#packageManager` 固定；CI 用 `pnpm/action-setup@v6` 自动读取。         |
| FFmpeg  | 较新版本，PATH 可见                                            | 唯一系统依赖：抽 16 kHz WAV、合并音视频、供 yt-dlp 合并格式。                       |
| DSH     | 带 `tools` / `llm` / `webServer` / `credentials` 的 0.3.x 宿主 | 只在手工联调时需要；单测不依赖 DSH。`engines.dsh: ^0.3.0-rc.4`。                    |
| Python  | 不需要                                                         | 0.1.2 起已删除：Whisper 走 sherpa-onnx-node、下载走独立 yt-dlp、二维码走 uqr。      |

- 其余运行时资源**首次使用时自动下载**到数据根，不随 npm 包分发：yt-dlp 独立二进制（`bin/`，约 23 MB）、Whisper ONNX + Silero VAD（`models/`，small 约 360 MiB）。单测不会触发这些下载。
- 运行期 npm 依赖刻意只有 4 个：`uqr`、`sherpa-onnx-node`、`https-proxy-agent`、`p-limit`；peer 依赖只有 `@deepseek-ai/dsh-tools`（DSH 提供，同时是 devDependency，供测试 / 类型门禁用）。新增运行期依赖先按下面的「依赖采纳原则」评估，再讨论。
- 数据根默认 `~/.dsh/vidglean`（`VIDGLEAN_HOME` / `DSH_HOME` 可覆盖）。开发时**不要**把测试或实验写进真实数据根；单测一律用 `mkdtemp`。
- 常用环境变量：`VIDGLEAN_HOME`（数据根）、`VIDGLEAN_FFMPEG`（FFmpeg 绝对路径）、`VIDGLEAN_YTDLP_BIN`（外部 yt-dlp）、`HF_ENDPOINT`（模型源）、`HTTPS_PROXY` / `ALL_PROXY`（代理回退）、`VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`（仅调试用，见 [SECURITY.md](SECURITY.md)）。

## 2. pnpm 强制：为什么、怎么守

为什么不用 npm / yarn：

1. **lockfile 只有一份** `pnpm-lock.yaml`（lockfileVersion 9）；`package-lock.json` 已删除。版本以 `package.json` 为唯一来源（lock 没有 root version 字段），`bumpp` 因此只改 `package.json`。
2. **严格依赖布局** 能暴露幻影依赖。`test/client/client-modules.test.ts` 直接 import `espree`，在 npm 的扁平布局下靠 eslint 的传递依赖「碰巧可用」；pnpm 下已显式声明为 devDependency。
3. DSH 的插件管理器本身就用 pnpm；脚本里一律写 `pnpm run ...`，CI 用 `pnpm install --frozen-lockfile` + `pnpm run check`。
4. 防止「在我机器上能装」。

守门一览（都在 0.4.0 生效）：

| 位置                                                   | 设置                                                       | 作用 / 失败时怎么办                                                                                                                                                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json#scripts['verify:pnpm']` + `check` 第一步 | `node scripts/check-pnpm.ts`                               | 0.4.1 起：不是经 pnpm 启动的（npm / yarn，或 IDE 改了 `npm_config_user_agent` / `npm_execpath`）就让 `pnpm run check` 失败。脚本会打印这两个环境变量与一行提示。0.4.0 的 `preinstall` 已移除（`scripts/` 不进 tarball，消费者安装必败）。 |
| `pnpm-workspace.yaml`                                  | `verifyDepsBeforeRun: error`                               | `pnpm run` / `pnpm exec` 前若 `node_modules` 与 lockfile / `package.json` 不一致就报错，不会偷偷安装。先 `pnpm install --frozen-lockfile`。                                                                                               |
| `pnpm-workspace.yaml`                                  | `engineStrict: true`                                       | 依赖声明不兼容当前 Node 引擎时安装失败。升级 Node（≥ 22.18）。                                                                                                                                                                            |
| `pnpm-workspace.yaml`                                  | `strictPeerDependencies: true` + `autoInstallPeers: false` | 缺 peer（如 `@deepseek-ai/dsh-tools`）或 peer 不合法时安装报错，不会静默自动装。用 pnpm 正常安装，不要关掉严格检查。                                                                                                                      |
| `pnpm-workspace.yaml`                                  | `strictDepBuilds: true`                                    | 有未审批的依赖生命周期构建脚本时安装失败。本仓库的 `sherpa-onnx-node` 没有 install 脚本，不需要 build 审批；新增依赖若需要，按 pnpm 提示显式批准，不要靠关闭严格模式绕过。                                                                |
| `package.json`                                         | `preinstall` / `postinstall` **都不存在**                  | 不要新增 install 期生命周期脚本来「自动修环境」（`scripts/` 不进 tarball）；发版测试与 `verify-pack` 断言它们为 undefined。                                                                                                               |

**禁止**：`npm install` / `npm ci` / `yarn`、手改 `pnpm-lock.yaml`、提交 `package-lock.json`。install 期不再有脚本守卫：npm 仍能装（只是不受支持），`pnpm run check` 会由 `pnpm run verify:pnpm` 拒绝非 pnpm 运行；`--ignore-scripts` 也绕不过它。增删依赖用 `pnpm add <pkg>` / `pnpm add -D <pkg>` / `pnpm remove <pkg>`，并把 lockfile 一起提交。若 pnpm 版本不对：装 12.30.1（或让 Corepack 按 `packageManager` 切换）。

### 2.1 依赖采纳原则（优先用成熟开源组件）

默认倾向使用成熟开源组件，不为「少一个依赖」重复造通用轮子；但**替换前必须逐条过下面的门槛**，不满足就保留自研件并在此说明理由：

1. **价值**：被替换的是通用基建（并发、锁、解析、校验、搜索等），不是本项目领域逻辑（磁盘格式、DSH 契约、站点协议、LLM 预算与缓存键）。
2. **成熟度**：上游活跃（近一年有发布）、许可证与 MIT 兼容（MIT / ISC / BSD / Apache-2.0；Apache-2.0 需在 THIRD-PARTY-NOTICES 声明）、无停更 / 无人维护风险。
3. **兼容性**：纯 ESM 或可靠的 CJS 默认导入；`engines.node` 满足 `>= 22.18`（CI 跑 22/24/26 + `engineStrict`）；无新增原生 / 编译依赖；无 install 期构建脚本（`strictDepBuilds`）。
4. **可测**：能注入 fake / stub，不破坏 hermetic 测试（`docs/CONTRIBUTING.md` §7.2）；不改变可观察行为（检索排序、字幕清洗、锁语义、错误文案）。
5. **全链同步**：`pnpm add <pkg>` 更新 lock；改 `test/host/release.test.ts` 的精确依赖断言、`THIRD-PARTY-NOTICES.md`、`docs/PROVENANCE.md`、`docs/SECURITY.md`、`README.md`、两份 i18n 的 `st.depsLine`、`CHANGELOG.md [Unreleased]`；若动 `src/client` 还需 `pnpm run build` 重建 `client.js`；`docs/ARCHITECTURE.md` 计数随 `pnpm run docs:counts` 同步。
6. **验证**：`pnpm install --frozen-lockfile` + `pnpm run check` + `pnpm run coverage:gate` + `pnpm run e2e` 全绿；新增依赖至少一条针对其注入路径的单测。

已按本原则落地：`p-limit@^7.3.3` 替换 `src/host/shared/map-limit.ts` 的自写 worker 池（保留 `mapLimit(items, limit, fn)` 契约，6 处调用点不变）。**明确不换**（理由见 [docs/PROVENANCE.md](PROVENANCE.md) 与三路依赖审计结论）：`ts-fsrs`（算法换血 + Node ≥24 冲突）、`minisearch` / `flexsearch` / `@orama/orama`（改变 `search-index@2` 磁盘格式与检索排序）、`marked` / `react-markdown`（输出 HTML 字符串，与「React 元素树 + 禁 innerHTML」安全模型冲突）、`proper-lockfile`（停更且不覆盖 Windows EPERM/EBUSY）、`chrome-remote-interface`（2 MB + ws，只为 44 行可注入 CDP）、`got` / `undici`（与 Range+SHA256+代理深度耦合，且 undici 引擎下限冲突）、`srt-parser-2`（丢 roll-up 去重等专用行为）、`zod` / `json5`（不覆盖 LLM 容错与领域归一）、`@langchain/textsplitters`（破坏 `[mm:ss]` 分块缓存键）、`p-queue` / `bullmq`（不覆盖 job 崩溃恢复与业务互斥）。

## 3. 开发命令表

| 命令                                       | 做什么                                                                                         | 什么时候用                                                                    |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`           | 按 lockfile 精确安装                                                                           | 检出、切换分支或改完 `package.json`；CI 同款                                  |
| `pnpm run build`                           | `src/client/**/*.ts` 按 `CLIENT_ORDER` 拼接 + Prettier → 根 `client.js`                        | 改过 `src/client/**` 后                                                       |
| `pnpm run build:check`                     | 只读：重建并与磁盘上的 `client.js` 比对，不通过则失败；**不会**替你写文件                      | CI / 预检；失败就 `pnpm run build`                                            |
| `pnpm run format`                          | Prettier 写入（全仓，遵守 `.prettierignore`）                                                  | 提交前，或改完文档后                                                          |
| `pnpm run format:check`                    | Prettier 只读校验                                                                              | 门禁                                                                          |
| `pnpm run lint`                            | `eslint . --max-warnings=0`                                                                    | 门禁；规则见 §5                                                               |
| `pnpm run typecheck`                       | `tsc -p tsconfig.json && tsc -p tsconfig.client.json`，只读                                    | 门禁；改 JSDoc / 数据结构后                                                   |
| `pnpm test`                                | `node --test` 自动发现 `test/**/*.test.ts`，不联网                                             | 日常；单文件可 `node --test test/host/jobs.test.ts`                           |
| `pnpm run test:coverage`                   | `node --test --experimental-test-coverage`                                                     | 看覆盖率报告（见 §7.3 的「门槛」说明）                                        |
| `pnpm run verify:pack`                     | 在临时目录 `pnpm pack`，核对 tarball 清单、白名单、本机绝对路径                                | 改过 `package.json#files` / 文档 / 打包产物时                                 |
| `pnpm run bench`                           | 合成 200 条资料库的性能基准（`scripts/bench.ts`）                                              | 改 `listVideos` / `searchLibrary` 后；数字见 [PERFORMANCE.md](PERFORMANCE.md) |
| `pnpm run docs:counts`                     | 打印 host/client 文件数、行数、测试数、路由数（`--json` 可给脚本用；`scripts/docs-counts.ts`） | 改过 `src/**`、`test/**` 后重算 [ARCHITECTURE.md](ARCHITECTURE.md) 的数字     |
| `pnpm run verify:pnpm`                     | `node scripts/check-pnpm.ts`：只认 pnpm                                                        | `check` 第一步；失败→用 `pnpm run` 而非 npm/yarn 启动脚本                     |
| `pnpm run check`                           | `verify:pnpm → build:check → format:check → typecheck → lint → test → verify:pack`             | **提交前必跑**；CI、prepublishOnly、bumpp 也跑它                              |
| `pnpm run release`                         | bumpp：bump `package.json` → 再跑 check → commit + `vX.Y.Z` tag（不 push）                     | 只在用户确认的里程碑发版（0.6.0 起不再每轮 bump；见 PUBLISHING §1）           |
| `pnpm run release:notes -- --out notes.md` | 从 `CHANGELOG.md` 当前版本段生成 UTF-8 Release notes 到文件（别用 `>` 重定向）                 | 建 Release 前                                                                 |

- `pnpm run check` 先 `verify:pnpm`，再 `build:check`（只读、**不会替你重建** `client.js`）：本地改完客户端要自己 `pnpm run build` 并提交产物。改文档只跑 `format:check` 与相关测试也行，但合并前请全量 `pnpm run check`。
- 单文件测试也可以 `node --test test/client/client-modules.test.ts`；不要用 `node --test test/`（Node 22/24 会当模块路径）。
- Prettier 配置：`printWidth: 180`、单引号、分号、2 空格、`trailingComma: es5`、LF；`.prettierignore` 忽略 `pnpm-lock.yaml`、生成的 `client.js` 与 `src/client` 分片。不要改 Prettier 配置来迁就格式，直接跑 `pnpm run format`。
- 改完 `client.js` 不需要手工排版：构建脚本自带 Prettier；反之**不要**手改 `client.js`（它会和 `src/client` 不一致，`build:check` 会红）。

## 4. 代码结构约定

```
index.ts                装配入口（源码）：apply(ctx) 只做注册（工具、HTTP API、启动初始化）；index.js 为编译产物
src/host/               宿主 Node 实现，按域分层
  shared/               node:* 专用的小件（errors / abort / clock / constants / version / types / text / map-limit）
  library/              store.js（磁盘布局唯一所有者）· knowledge.js（搜索 / 知识包）
  media/                exec · transcode · whisper · ingest-bili · ingest-ytdlp · bili · youtube · qr · ids · adapters
  ai/                   llm · prompts · json · timestamps · chunks · summarize · notes · cards · quiz · ask · markdown
  settings/             settings · validate · cookie-files
  runtime/              state · jobs · environment · account · storage
  http/                 http · router · routes/{status,library,storage,account,settings,jobs}
  ops.js / tools.js     编排 op* 与 vidglean 工具定义（两条入口共用同一套 op）
  format.js / pipeline.js   文本结果格式化；ingest 适配器分发（getAdapter → prepare）
src/client/             客户端源码分片（28 片），由 scripts/build-client.ts 构建
scripts/                build-client · check-pnpm · verify-pack · release-notes · bench
test/host/ · test/client/    node:test 测试
docs/                   架构、安全、排障、术语、性能、发布等
```

**依赖只能向下**（`test/host/release.test.ts` 有断言守住，见 [ARCHITECTURE.md](ARCHITECTURE.md) §2.1）：

```
index.js      → http/router, tools, runtime/state, library/store, shared/*
http/ tools/ ops.js → 全部下层（组合根）
runtime/      → shared, library/store, settings/*, media/{exec,youtube,bili}, ai/llm
media/        → shared, library/store, settings/cookie-files
ai/           → shared（纯子集）; ai/llm → shared; 生成器 → ai/{llm,prompts,json,timestamps}
library/      → shared; knowledge → ai/markdown（仅纯函数）
settings/     → shared
shared/       → 只 import node:*
```

- **新增一个助手，先问它属于哪个域**；不要在 `shared/` 引入业务依赖，不要让 `ai/` 反向 import `media/` / `runtime/`，不要让 `library/` 依赖整条 AI 链。跨域共享的纯函数放 `shared/`。
- **磁盘布局只经 `src/host/library/store.js`**：数据根 / `library/<id>` / 各 JSON / media 路径、原子写、meta 写锁、exports 快照、cache 清理都从那里进出。`library/knowledge.js` 是知识包 / 搜索的特例，也只通过 `store` 访问磁盘；其它模块要读 `meta.json`、`transcript.json`、`quiz.json` 等，用 `store` 的访问器（`getVideo` / `loadVideo` / `listVideos` / `summaryOf` / `saveTranscript` / `readQuiz` / `writeQuiz` / `readChat` / `appendChat` / `writeVideoNotes` / `writeExportSnapshot` / `cleanExportSnapshots` …），不要自己拼 `join(DATA_ROOT, ...)`。原因：迁移、原子写、并发锁、路径校验都只有一处。所有写文件走 `atomicWrite` / 对应 `writeJson`（tmp + rename）。
- **并发写 meta 用锁内字段级 patch**：`withMetaLock` / `updateMeta` / `patchMeta` / `mergeIngestMeta`；不要用 `writeMeta` 整写覆盖别人的字段（它只为兼容保留）。任何 `await` 之后写 meta 的地方都要走锁，否则 AI 任务会覆盖期间用户改的标签 / 复习状态。
- **两条入口一套 op**：UI 的 `POST /jobs`（`runtime/jobs.js` 内存任务队列 + 轮询）与 Agent 的 `vidglean(action, …)` 都调 `ops.js` 的同一个 `op*`；不要写第二套业务逻辑。新增动作需要同时考虑：`tools.js`（schema + 分发 + 文本格式化）、`ops.js`、`http/routes/jobs.js` 的 `JOB_HANDLERS`、客户端动作与 `i18n`（如需）。
- **错误用 `StudyError(code, message)`**（或平台专属的 `YouTubeError` / `BiliError`）：code 是稳定机器可读的大写下划线串；不要抛字符串。新增 code 请同时写进 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) 的码表。
- **`index.js` 只做装配**：工具注册、路由注册、`ensureRoot` / `recoverJobs` / `ensureMigrated` / `cleanupStaleTempCookies` 的 effect。业务不进根文件。
- **路径安全**：任何来自用户 / URL / 知识包的 id 先过 `store.safeId`；删除 / 导入用 `path.relative` 证明包含关系（不要用字符串前缀，Windows / POSIX 分隔符不同）。见 [SECURITY.md](SECURITY.md) §4。
- **网络 / 进程要可注入**：新增外部调用（ffmpeg / yt-dlp / whisper / LLM / fetch）时把实现做成参数或 `deps` 可选参数，默认值才是真实实现。测试注入 fake，不联网、不 spawn 真进程（详见 §7）。
- **没有 eval / 动态代码执行 / 宿主私有 API**：只用公开的 `tools` / `llm` / `agentDefaultModel` / `webServer` / `credentials` / 客户端 `slots` / `locale`；别引入私有 DSH 内部接口。不要用 `dangerouslySetInnerHTML` / `innerHTML`（见 [SECURITY.md](SECURITY.md) §6）。
- **客户端分片**：`src/client/*.js`（根级入口 / 状态 / 动作）+ `lib/`（纯工具）+ `views/` + `settings/` + `components/`，共 28 片；拼接顺序在 `scripts/build-client.ts` 的 `CLIENT_ORDER` 显式声明。**新增 / 重命名 / 移动分片必须同时改 `CLIENT_ORDER`**：构建脚本会递归枚举 `src/client/**/*.ts`，有漏登记或磁盘缺失都会直接抛错。`src/client/**` 不单独 lint / tsc（它们是一个闭包的分片，单独解析会失败）；检查的是构建后的 `client.js`。
- **样式 / i18n**：CSS class 前缀 `vg-`、只用 `--dsw-alias-*` 语义 token；可见文案走 `t('key')`，新增 key 必须 `zh` / `en` 两套字典同键同占位符。不要用 `window.confirm` / `alert`（用 `ConfirmDialog` / 页内提示）。
- 注释写「为什么」；JSDoc 标公开函数的参数 / 返回类型（§6）。一个文件一个职责，避免「什么都有」的巨型模块（客户端分片还有行数上限的测试约束）。

## 5. ESLint 规则（0.4.0 起加严）

- ESLint 10 flat config（`eslint.config.mjs`）；入口 `pnpm run lint` = `eslint . --max-warnings=0`——**warning 也当失败**。
- 覆盖：`index.js`、`src/host/**/*.js`、`test/**/*.ts`、`scripts/**/*.ts`（带 host-only 规则）；`client.js` 单独一段（browser globals / script）；`src/client/**` 与 `node_modules`、`coverage`、`dist` 被忽略。
- 不是 type-aware lint（没有 `parserOptions.project`）：类型问题归 `tsc`（§6），ESLint 只做语法 / 正确性 / 风格。

全文件通用的正确性规则（host / tests / scripts，以及生成的 `client.js`；`client.js` 仅关闭 `prefer-template`）：

| 规则                  | 设置                                  | 为什么 / 怎么写                                                                                |
| --------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `eqeqeq`              | `['error', 'smart']`                  | 只用 `===` / `!==`；`smart` 允许与 `null` 的 `== null` 写法。别用 `==` 做隐式类型转换。        |
| `no-var`              | `error`                               | 不用 `var`；块级作用域用 `const` / `let`。                                                     |
| `prefer-const`        | `['error', { destructuring: 'all' }]` | 不重赋值的绑定用 `const`（解构里的全部绑定都不重赋值才报）。                                   |
| `no-throw-literal`    | `error`                               | 只 `throw new Error(...)` / `StudyError` / 平台 Error；不抛字符串 / 对象字面量。               |
| `no-return-await`     | `error`                               | 不需要时就 `return promise`；要在 try/catch 里等结果就先 `const r = await ...` 再 `return r`。 |
| `no-unneeded-ternary` | `error`                               | `x ? true : false` → `Boolean(x)`；`x ? a : a` → `a`。                                         |
| `no-useless-return`   | `error`                               | 函数末尾不要写多余的 `return;`。                                                               |
| `no-loop-func`        | `error`                               | 循环里不要创建引用循环变量的函数（改用 `for…of` 块内 `const` 或提前收集）。                    |
| `no-useless-concat`   | `error`                               | 不写 `'a' + 'b'` 这种无意义拼接；拼字符串用模板串。                                            |
| `object-shorthand`    | `['error', 'always']`                 | `{ foo: foo }` → `{ foo }`；方法用简写。                                                       |
| `prefer-template`     | `error`（host / tests / scripts）     | 拼字符串用模板串；`client.js` **关闭**（生成物是历史字符串拼接，单独特化无收益）。             |

只在 host / test / scripts 启用的规则（`client.js` 与 `src/client` 不检查）：

| 规则                | 设置                                                                          | 为什么 / 怎么写                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `no-shadow`         | `['error', { builtinGlobals: false, hoist: 'functions', allow: ['h', 't'] }]` | 内层不要遮蔽外层 / 导入名（允许组件里的 `h` / `t`）。典型修法：`whisper.js` 里的 `require` → `nodeRequire`。       |
| `no-param-reassign` | `['error', { props: false }]`                                                 | 不要给形参重新赋值（`x = x.trim()` 请改成新局部变量或直接在调用处 trim）；允许改形参对象的属性（`props: false`）。 |
| `consistent-return` | `error`                                                                       | 要么所有路径都返回值，要么都不返回；不要在某个分支 `return 值`、另一个分支裸 `return`。                            |

提醒：还有 `js.configs.recommended` 的常规规则（如 `no-unused-vars` 为 `warn`、`no-empty` 为 `warn` 且允许空 catch、`no-useless-escape` 为 `warn`、`no-control-regex` 关闭）。因为 `--max-warnings=0`，这些 warning 同样是门禁失败：放掉未用变量用 `_` 前缀，或删掉它。

怎么修：

```bash
pnpm exec eslint . --fix        # 可自动修的（prefer-const / object-shorthand / prefer-template 等）
pnpm run lint                   # 复核到 0 error / 0 warning
```

- `eslint-disable` 只允许在确有必要时带原因注释的**单行**禁用；不要整文件 / 整段禁用，不要为了过 lint 关规则或改安全逻辑。
- 改硬规则（加严 / 放宽）请单独提 PR 并说明理由；不要顺手改 `eslint.config.mjs` 来让本次 CI 变绿。

## 6. TypeScript 策略：TS 源码 + tsc 编译产物

- **唯一手写真源是 TypeScript**：`index.ts`、`src/host/**/*.ts`、`src/client/**/*.ts`。同目录的 `.js` 与根 `client.js` 是构建产物，随 git 提交（DSH 加载器与 npm 消费者运行 `.js`，Node 规定 `node_modules` 内不能做类型剥离）。
- **构建**：`pnpm run build` = `scripts/build-host.ts`（`tsc -p tsconfig.build.json` 编译到临时目录 → Prettier → 写回同目录 `.js`，`rewriteRelativeImportExtensions` 把 `.ts` 相对导入改写成 `.js`）+ `scripts/build-client.ts`（把 `src/client/**/*.ts` 28 个闭包分片拼接后 `stripTypeScriptTypes` 去类型 → Prettier → `client.js`）。`pnpm run build:check` 只读比对，CI/`check` 会挡住过期产物。
- **改了任何 `.ts`（或 `tsconfig`）必须 `pnpm run build` 并提交对应 `.js`/`client.js`**；不要手改编译产物。
- `tsconfig.json`：noEmit，覆盖 `index.ts`、`src/host/**/*.ts`、`scripts/**/*.ts`、`test/**/*.ts`、`test/client/**/*.ts`、两份 `.mjs` 配置；**`strict:true`**（含 strictNullChecks、noImplicitAny 等全部 strict 开关，0 error）。host/scripts 另有 `tsconfig.shared.json` 的 `strict:true` 门禁。
- `tsconfig.shared.json`：继承主配置，对 `index.ts` + 全部 `src/host/**/*.ts` + `scripts/**/*.ts` 开启 **`strict:true`**（含 strictNullChecks + noImplicitAny；0 error）。
- `tsconfig.client.json`：检查构建产物 `client.js` + `types/client-globals.d.ts`（**`strict:true`**，全部 strict 子项开启）。
- `pnpm run typecheck` = 依次 `tsc -p tsconfig.json && tsc -p tsconfig.shared.json && tsc -p tsconfig.client.json`；已进入 `pnpm run check` 与 CI。
- **类型开关**：三份 tsconfig 均 `strict:true`，另开 `noUnusedParameters`、`noPropertyAccessFromIndexSignature`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noUncheckedSideEffectImports`、`erasableSyntaxOnly`、`isolatedModules`（0 error）。**显式 `any` 已清零**：共享领域模型在 `src/host/shared/types.ts`，client 侧共享类型在 `types/client-globals.d.ts`；新增代码请用真实类型或 `unknown` + 收窄。

写法约定：

- 新代码用 TS 类型标注（`function f(x: string): Promise<Foo>`）；已有 JSDoc `@param`/`@returns` 在 TS 文件里 **不会被当成类型**（tsc 对 `.ts` 忽略 JSDoc 类型），要迁成显式标注。
- 因为 `noUncheckedIndexedAccess`：`arr[i]` 要 `if (!el) …` / `?.` 收窄；对象字典取值同理。因为 `noUnusedLocals`：删掉无用变量 / 导入。
- 真遇到 tsc 报错：优先修类型或加空值收窄；不要加 `@ts-ignore`，不要为了过检关规则。

## 7. 测试：分层、怎么写、覆盖率

### 7.1 分层（全部 `node:test` + `node:assert/strict`，不联网）

| 层              | 位置                                        | 守什么                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 宿主单测        | `test/host/*.test.ts`                       | 按域：`abort`、`adapters` / `platforms`、`api`、`ask-all`（跨视频问答）、`captions`、`cleanup`、`docs`、`home`（知识库首页聚合：统计/复习清单/概念索引）、`collections`（合辑路径 / 主题树 / 子树匹配）、`sm2`（SM-2 间隔重复调度：评分/到期/间隔与复习队列）、`runtime-state`（凭据服务读取 seam）、`jobs`、`json`（容错 JSON / notes 归一）、`kb`、`kb-embeddings`（embedding 分块 / Ollama 批量 / 混合检索 / /kb 路由 / 语义 ask-all）、`knowledge`、`longvideo`、`media`、`media-route`（`GET /media` Range 流）、`meta-lock`（跨进程 meta 锁）、`ops`、`perf`、`qr`、`rag`、`release`、`routes-coverage`、`search`、`search-index`（持久搜索索引）、`settings`、`tools`、`transcode`（转码 / ASR 封装）、`whisper`、`youtube`、`yt-chrome-login`（独立 Chrome 登录窗口 / /yt-login 路由）、`ingest-bili` / `ingest-ytdlp` 等，共 37 个文件（`test/host/*.test.ts` 的每个文件都必须在下表点名，`docs.test.ts` 守门）。 |
| 客户端测试      | `test/client/client-modules.test.ts`        | 构建一致（`client.js` 与 `src/client` 字节相同）、经典脚本可解析、分片结构 / 行数预算、loader / slot 契约、用 `vm` + 最小 React stub 驱动视图；**不是**真实浏览器 E2E。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 发布 / 守卫测试 | `test/host/release.test.ts`、`docs.test.ts` | host 分域与依赖方向、旧名扫描、pnpm 强制、`package.json` 元数据、文档相对链接、版本一致、docs 存在性与本地路径。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 性能预算        | `test/host/perf.test.ts`                    | 120 条合成库的宽松预算（如 `listVideos` < 4s、warm search < 1s），并断言顺序 / 缓存复用 / 并发上限；见 [PERFORMANCE.md](PERFORMANCE.md)。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 回归保护        | 各文件内                                    | 每个修过的 bug 都应有一个会先失败、修后通过的用例。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

测试数量持续增长（不要写死数字；以 `pnpm test` 输出与 `pnpm run docs:counts` 为准，受 `docs.test.ts` 与 `docs/ARCHITECTURE.md` 计数断言约束）。

### 7.2 怎么加一个测试

1. 命名 `test/host/<域>.test.ts`（或 `test/client/…`），用 `node:test` + `node:assert/strict`；测试名写清「行为 + 期望」，用中文也可以。
2. **Hermetic（必须）**：每个测试文件在 import 宿主模块**之前**把 `VIDGLEAN_HOME` 指向 `mkdtemp` 的临时目录。`store` 在模块加载时计算 `DATA_ROOT`，晚了就来不及；也不要读写真实 `~/.dsh/vidglean`。
3. 用 `after` 清理临时目录；需要每条用例干净环境时 `beforeEach` 清 `library/` 并清进程内缓存（如 `kb.clearSearchCache()`）。
4. **注入 fake，不联网 / 不 spawn 真进程**：op / prepare / ingest 的可选 `deps` 参数（如 `api`、`asrTranscribe`、`extractAudioWav`、`mux`、`opIngest`、`buildKnowledgePack`）、`toolsFor(ctxRef, deps)`、fake 的 `ctx.llm.stream`（异步生成器产出 `text-delta` / `finish`）、假 `req/res` 直接调 handler；适配器用 `registerAdapter` / `unregisterAdapter` 记得在 `after` 还原。真实 ffmpeg / yt-dlp / Whisper / LLM 只在手工冒烟里跑，单测里不跑。
5. 断言语义而不是实现细节；边界 / 失败路径也测（错误码、拒绝、恢复）。异步文件写入用导出 / 返回的 promise（如 `flushJobWrites()`）等，别 sleep 猜时间。
6. 跑单文件 → 跑全量 `pnpm test` → 再跑 `pnpm run lint` / `pnpm run typecheck` / 全量 `pnpm run check`。

最小骨架：

```js
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 必须在 import 宿主模块之前：store 在加载时计算 DATA_ROOT。
const HOME = await mkdtemp(join(tmpdir(), 'vg-example-'));
process.env.VIDGLEAN_HOME = HOME;

const store = await import('../../src/host/library/store.js');

after(() => rm(HOME, { recursive: true, force: true }).catch(() => {}));

test('示例：空资料库 listVideos 返回空数组', async () => {
  await store.ensureRoot();
  assert.deepEqual(await store.listVideos(), []);
});
```

### 7.3 覆盖率与「门槛」

- `pnpm run test:coverage` = `node --test --experimental-test-coverage`，只生成报告。**0.5.0 起**有独立覆盖率门禁：`pnpm run coverage:gate` 用 `--test-coverage-lines=85 --test-coverage-branches=70 --test-coverage-functions=80` 的保守阈值（`--test-coverage-*` 只在较新 Node 可用；单列一个 Ubuntu + Node 24 的 CI job `coverage`）；`pnpm run check` 本身仍不跑覆盖率（check 矩阵为 Node 22/24/26）。
- 约定上的「门槛」：新增 / 修改的逻辑要有测试；不要降低总体行覆盖率；修 bug 带回归用例；新增路由 / 注入分支优先补上（0.4.0 补了 ingest 与 routes 覆盖率）；大段未覆盖分支要说明。历史参考：0.3.1 的 `test:coverage` 报告为 78.61% line（`ops.js` 靠新增 ops 测试到 100% line）；0.4.0 实测数字以本机 `pnpm run test:coverage` 为准，不要引用旧数字。
- 不要为了让数字好看写无断言测试，也不要私自把硬阈值加进 `check` / CI（先和维护者讨论）。
- `test/host/perf.test.ts` 的数字是防回退的**宽松预算**，不是性能承诺；不要为了过测试随意调大预算。优化前后对比用 `pnpm run bench` 与 [PERFORMANCE.md](PERFORMANCE.md)。

### 7.4 手工冒烟（可选，不提交为测试）

- 安装后设好 FFmpeg：`vidglean(action=doctor)` 看 `ffmpeg.ok` / `ytDlp.ok`；面板「设置 → 存储与依赖 → 重新检测依赖」。
- 用一个公开短视频：B 站视频（无字幕可走本机 Whisper；首次会下载模型）或 YouTube（首次会下载 yt-dlp；可能需要代理）。先 `ingest` 再 `summary` / `notes` / `cards` / `quiz` / `ask`，或用 `learn` 一条龙。
- AI 步骤要真实的 DSH 模型与额度；不要用真账号 Cookie 做自动化，尽量小号；日志 / issue 里不要贴 Cookie、key、本机绝对路径。

## 7.5 CI、依赖更新与覆盖率门禁

- `.github/workflows/ci.yml`：6 矩阵（ubuntu + windows × Node 22/24/26）跑 `pnpm run check`；另 1 个 `coverage` job（ubuntu + Node 24）跑 `pnpm run coverage:gate`。同 ref 新 push 会 `concurrency` 取消旧 run，单 job `timeout-minutes: 25`。
- `.github/dependabot.yml`（0.5.0 起）：npm 开发依赖按月分组（`dev-toolchain`）提 PR；GitHub Actions 也按月更新。运行期依赖 `sherpa-onnx-node` 为 native，不自动升——升级前必须实机 smoke。
- 覆盖率门禁阈值（0.5.0 基线：line 90.4% / branch 78.3% / funcs 87.1%）：`--test-coverage-lines=85 --test-coverage-branches=70 --test-coverage-functions=80`。改阈值请单独 PR 并说明理由。

## 8. 提交规范

- **Conventional Commits**：标题 `<type>(<scope>): <summary>` 或 `<type>: <summary>`，例如 `fix(host): …`、`refactor(client): …`、`docs(changelog): …`、`fix(ci): …`。常用 type：`feat`（功能 / 行为变化）、`fix`（修复）、`docs`、`refactor`（不改行为）、`test`、`perf`、`chore`、`ci`。标题用祈使语气、简短说清「做了什么」；正文解释**为什么**、取舍、迁移注意事项；关联 issue。
- 破坏性变更：标题可加 `!`，正文写 `BREAKING CHANGE: …`，并在 `CHANGELOG.md` 的 `### Breaking` 写清迁移（例：0.4.0 工具名从旧名改为 `vidglean`，旧名不再注册，action 与参数不变）。仓库**没有** commitlint / husky / 客户端钩子；规范靠 review 与 CHANGELOG 维护，别假装有工具强制。
- **`chore(release): vX.Y.Z`** 由 `pnpm run release`（bumpp）自动生成，**不要手写 / 手改**；它同时打 `vX.Y.Z` annotated tag。`bump.config.mjs` 只改 `package.json`、确认后先跑 `pnpm run check`、不 push。发版步骤、版本号同步位置与回滚见 [PUBLISHING.md](PUBLISHING.md)。
- 发版前把文档改好并**先提交**（README 顶部版本、ARCHITECTURE 标题 / 版本、CHANGELOG 该版本段、PUBLISHING 的「当前最新」）；`release.test.ts` / `docs.test.ts` 会检查版本串一致。`pnpm-lock.yaml` **没有 root 版本字段，不参与 bump**；如果改了依赖，用 `pnpm install` 更新 lock 并随同提交。
- 一个 PR / commit 聚焦一件事；文档和代码一起改；生成物（`client.js`）与源码一起提交（先 `pnpm run build`）。
- 提交前核对：
  - [ ] `pnpm run check` 全绿（build:check / format:check / typecheck / lint / test / verify:pack）
  - [ ] 新行为有测试；修 bug 有回归用例；覆盖了失败路径
  - [ ] 改了 `src/client/**` → 已 `pnpm run build` 并提交了 `client.js`
  - [ ] 改了 `package.json#files` / 文档 → `pnpm run verify:pack` 过；docs 的相对链接能打开
  - [ ] 没有提交 Cookie / token / `settings.json` / 真实数据根 / 模型 / 媒体 / `node_modules` / `.tgz` / 本机绝对路径（参见 `.gitignore` 与 [SECURITY.md](SECURITY.md)）
  - [ ] 版本、工具名（`vidglean`）、计数没漂移；没写的数字别写死
- 不要提交 / 不要改：真实用户数据、凭据、任何 `D:\…` / 用户主目录绝对路径（文档里用 `~/.dsh/…` 或占位符）；`CHANGELOG.md` 的历史条目只增不改（新条目加在顶部）；不重写已推送的历史。

## 9. 常见坑

| 现象                                              | 原因                                                                 | 处理                                                                          |
| ------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `build:check` 报 `client.js is stale`             | 改了 `src/client/**` 没重建，或手改了 `client.js`                    | `pnpm run build`，提交新的 `client.js`                                        |
| 构建报分片未登记 / 缺失                           | 新增 / 改名分片没登记，或删了文件没删登记                            | 同步 `scripts/build-client.ts` 的 `CLIENT_ORDER`                              |
| `pnpm run ...` 报依赖过期                         | `verifyDepsBeforeRun: error`                                         | `pnpm install --frozen-lockfile`；别关设置                                    |
| 测试里读到真实库 / 写到 `~/.dsh/vidglean`         | 在 import 宿主模块之后才设 `VIDGLEAN_HOME`，或忘了设                 | 把 `mkdtemp` + `process.env.VIDGLEAN_HOME` 放到 import 之前；用 `after` 清理  |
| ESLint 报 `no-shadow`                             | 内层变量 / 参数遮蔽导入名（如 `require`）                            | 重命名（如 `nodeRequire`）；别关规则                                          |
| `format:check` 红                                 | 没跑 Prettier 或手改表格                                             | `pnpm run format`（只对改的文件跑 `pnpm exec prettier --write <files>` 也行） |
| `typecheck` 因 JSDoc 报错                         | 新开 `noUncheckedIndexedAccess` / `noUnusedLocals` 暴露的旧写法      | 收窄空值、删未用变量、补 JSDoc；不要加 `@ts-ignore`                           |
| `verify:pack` 失败                                | tarball 缺必要文件 / 多了 dev 文件 / 含本机路径 / pnpm 不在 PATH     | 看脚本列出的问题；用 pnpm 安装；按 `package.json#files` 白名单修              |
| docs 测试红（相对链接 / 版本 / 本地路径）         | 链接写成了 `docs/…` 或指向不存在文件；版本串没同步；写了本机绝对路径 | 在 `docs/` 内用同目录相对链接；同步版本；用 `~/.dsh/…` 占位                   |
| 改完 `package.json#files` 后 `release.test.ts` 红 | 断言了白名单 / 元数据                                                | 对照测试修，不要弱化断言                                                      |

## 10. 相关文档

- [ARCHITECTURE.md](ARCHITECTURE.md) — 分层、模块职责、依赖方向、数据流、已知缺口
- [SECURITY.md](SECURITY.md) — 威胁模型、凭据、路径、外部输入、漏洞报告
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — 按症状排查与错误码
- [GLOSSARY.md](GLOSSARY.md) — 术语表
- [PERFORMANCE.md](PERFORMANCE.md) — 基准与性能预算
- [PUBLISHING.md](PUBLISHING.md) — 发版清单
- [PROVENANCE.md](PROVENANCE.md) — 来源与第三方许可
- [CHANGELOG.md](../CHANGELOG.md) — 各版本变更
