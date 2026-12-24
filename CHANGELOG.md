# Changelog

All notable changes to this plugin are documented here.

## [Unreleased]

### Changed (DSH bundle 规范符合性收尾 — 2026-12-24)

- **交付物齐全**：新增 `README.zh.md`（中文入口标识，主 README 本身即中文，避免两份长文档分叉），加入 `package.json#files`、README 文档地图与 `scripts/verify-pack.ts` 的 required 清单；`docs/DETAIL.md` 开头明确「深度使用指南 ≠ 官方 `meta.detail` 单图文档」，根 `preview.svg` 是 README 头图，详情页仍按官方允许的 README fallback。
- **客户端加载图显式化**：`dsh.client` 补 `inject`（`@deepseek-ai/dsh-client-locale` / `dsh-client-ui-slots` / `dsh-client-ui-entry-customization` / `dsh-client-ui-sidebar`），与 `client.js` 里 `inject:['slots','locale']` 及 sidebar/main slot 的使用对齐；`verify-pack.ts` 新增 `dsh.client.inject` 类型校验（防止只在 DSH 运行期才暴露的错误）。
- **门禁加固**：`check-pnpm.ts` 改为以 `npm_config_user_agent` 为准并比对 `packageManager` 精确版本（此前路径含 pnpm 字样即可绕过、且不校验版本）；`release.test.ts` 的 icon 用例补透明/无底色断言；`docs.test.ts` 增加 README 分片数 / routes handler 数 / `PERFORMANCE.md` 的 client.js 字节数与 useState 数的动态断言（原为无人守的静态数字）。
- **文档与 CI 去漂移**：修正 README（23→28 分片、6→9 routes handler、随包文件清单）、ARCHITECTURE（60→62 模块、25→28 片段、56→57 useState、包清单与历史哈希措辞）、PERFORMANCE（399,236 字节 / 83 useState）、CONTRIBUTING（37 文件、删 `docs/design` 过时说明）、ROADMAP（P0-B 反向现状改为已交付、CI 措辞）、PUBLISHING（7 个必绿检查 + e2e 可选、tarball 清单）、ci.yml（删 Node 20 / 旧覆盖率数字注释）；`.gitignore` 补 `*.tmp` / `tmp/` / `.cache/`，修 `.prettierignore` 与 .gitignore 的 `.mjs` 过时脚本名。清理 30 个被忽略的 `.tmp-*` 本地审计残留（不进提交）。
- 显式不改：`src/client` 分片仍不单独 lint（闭包切片，靠生成的 `client.js` + tsc 守），`meta.detail` 仍不声明，`.js` 同目录产物布局不动（理由见 README/ARCHITECTURE）。

### Added (复习历史 reviews.jsonl + 冲突值明细 — 2026-12-24)

- **每日复习统计**：`store.setReview` 每次被接受的复习都会向数据根 `reviews.jsonl` 追加一行 `{ at, id, state, grade }`（grade 为归一后的 SM-2 质量或 `null`；best-effort，写失败不影响复习本身）。`readReviewLog(max=5000)` 读取并跳过坏行；`knowledgeHome()` 新增 `stats.reviewsToday` / `stats.reviewsLast7Days` 与 `reviewHistory`（近 14 个本地自然日，按天计数、零填充）；首页 hero 新增「复习记录（近 14 天）」细条与今日/近 7 天徽标（i18n zh/en 各 +3 key）。不是连续打卡 streak，也不在删除视频时改写历史。
- **知识包 merge 冲突带值**：`ImportConflict` 追加可选 `local` / `incoming`（单行、最多 160 字的紧凑预览）——保留的本地值与未采用的包内值都能看到。notes 的条目冲突改为具体字段 `notes.chapters` / `notes.concepts` / `notes.formulas` / `notes.tips` / `notes.takeaways`（不再是一行笼统的 `notes.entries`）；`summary` / `notes.overview` / `notes.title` 也带两边的值；cards/quiz/chat 仍按字段记一行且带首条冲突值。
- 测试：新增 reviews.jsonl 写入/读取与 14 天历史聚合 2 例、冲突值明细断言、首页复习记录条客户端断言；kb/sm2/home/client 测试同步。

### Fixed (覆盖补测 + bili 两处真实缺陷 — 2026-12-24)

- **`bilibili` 短链丢分 P**：`resolveInput` 跟随 b23.tv 重定向后 `page: extractPage(loc) || extractPage(raw)` 的兜底此前永远不生效（`extractPage()` 无 `p=` 时返回 1 而非 0），重定向丢掉 `?p=` 时短链的 `p=2` 会变成第 1 P。`extractPage(text, fallback=1)` 增加可选回退值，`resolveInput` 改传 `extractPage(raw)`；无 `p=` 的普通链接仍为 1（向后兼容）。
- **中文字幕排序**：`getSubtitleList` 的 `rank()` 先把 `lan` 小写再与 `zh-CN` / `zh-Hans` 比较，精确中文轨永远拿不到 90 分，导致 `zh-CN` 与 `zh-Hant` 同分、AI 字幕排第一。比较改用小写字面量后 `zh-CN` 稳定领先 `ai-zh`，`zh-Hant` 随后。
- **覆盖补测**（不涉行为）：`youtube.ts` 9→35 用例（行覆盖约 84%）、`chrome-login.ts` 11→23 用例（行约 99.4%）、`bili.ts` 29 个新用例（行约 98.9%）、`notes.ts` 3 个长视频压缩/回退用例（行约 99.6%）；`node:test` 用例 673 → 745（38 文件）。仍未覆盖的多是真联网/真 Chrome 才能走到的分支（yt-dlp 下载与校验、ws 超时等已用 fake 时钟覆盖）。

### Fixed (收尾复盘 — 2026-12-24)

- **perSite 设置回填**：`loadStatus` 之前没有把 `status.settings.perSite` 合入客户端 settings，导致页面刷新/重新加载状态后逐站点覆盖被清空（保存才会写回，但加载不显示）；已加入 `perSite` 的脏检查回填与 `DRAFT_FIELDS`（编辑中不被 loadStatus 覆盖），记录在 `types/client-globals.d.ts::VgStatusSettings`；新增客户端用例。
- **知识包 merge 保本地笔记**：当包内没有 `notes.json` 时，merge 模式之前会把本地笔记覆盖为空（`effNotes = notes` = null）；现在没有包内 notes 时保留本地 notes；写入失败/条目出错时回滚已累积的 `conflicts`，不留半条冲突。新增 kb 用例。
- **逐站点 cookies 路由覆盖**：新增 `POST /site-cookies` 的 HTTP 测试（host/content 校验、按 host 存取与清除、清一个不影响其他 host）。
- 文档滞后修正：GLOSSARY 的 review/collections/settings/凭据四条改为 SM-2、主题树、perSite、site-cookies 后的真实描述；ARCHITECTURE §5/§9/§12 去掉「静态清单，不是 SM-2」「无 per-site 凭据」「0.7 起」等过期表述；README 边界同步。

### Added (P0-B 文档树 + P3-A 真实浏览器 E2E — 2026-12-24)

- `docs/DETAIL.md`（深度使用指南：生命周期、面板、导出/知识包 merge、SM-2、主题树、per-site、故障排查）与根目录 `preview.svg`（面板示意，README 头部引用）。两者加入 `package.json#files`，`scripts/verify-pack.ts` 改为要求二者且在 tarball 中，`test/host/release.test.ts` 相应断言；README 文档地图新增 DETAIL 行。
- **真实浏览器 E2E 最小 smoke**：`pnpm run e2e`（`e2e/run-browser-smoke.mjs`）用 headless Chrome + DevTools 协议（Node 内建 fetch/WebSocket，无新增自动化依赖）、真实 React 19（devDependency `react`/`react-dom`，`e2e/build-react-bundle.mjs` 打包成浏览器可载的 CJS registry）和构建后的 `client.js`，用页面内 fetch stub 扮演 host。检查：首屏（知识库首页 + 资料库）、打开视频、知识点 tab、SM-2 评分按钮 POST `/video-review` 带 `grade=good`、切 EN locale 重渲染、设置 → 存储的导入模式勾选框、设置 → YouTube 的 per-site 编辑器、删除确认框 + Esc 关闭、无 console/page error。11 项检查全绿（本机 Chrome 158 / Node 26）。
- E2E 抓到一个真实 bug：`src/client/app-shell.ts` 资料库标签按钮的 React `key` 误用翻译函数 `t`（导致重复 key，切换/删除后可能错乱），改为 `key: tag`。CI 加可选（`continue-on-error: true`）的 `e2e` job。`eslint.config.mjs` 为 `e2e/` 增加 node+browser globals 配置块。

### Fixed

- 资料库标签按钮 React key 重复（`key: t` → `key: tag`）。

### Added (主题树 / 多级合辑 — 2026-12-24)

- 合辑支持 `父/子` 路径（`AI/检索` → `AI/检索/向量`）：新增 `src/host/library/collections.ts`（`normCollectionPath / normCollectionPaths / buildCollectionTree / collectionMatches`）；写入时统一归一（`#` 前缀、多余空格、空段），`POST /video-tags` 与知识包导入均用路径归一。
- 筛选语义：`collection=AI` 匹配 `AI` 及其子树（`AI/检索`、`AI/检索/向量`），不匹配前缀相近的兄弟（`AI 历史`）。search / scored / hybrid / 向量检索 的 collection 过滤全部改用子树匹配；旧平铺值（无 `/`）行为不变。
- 客户端：资料库侧栏与知识库的合辑筛选改为 `optgroup` 分组（`groupCollections`）；客户端侧栏过滤也用子树匹配。
- 测试：新增 `test/host/collections.test.ts`（路径归一 / 建树 / 子树匹配 3 例）；用例 669 / 37 文件。

### Added (逐站点设置与凭据 — 2026-12-24)

- **perSite 设置**（schema 3 的可选字段，不改 schema 号）：`settings.perSite: { host: { proxy?, maxHeight? } }`；`normalizeSettings` 规范化 host（去端口/小写），`validateSettingsPatch` 校验 host/代理 URL/maxHeight 白名单并把 perSite 加入 `HTTP_WRITABLE_SETTINGS`（`POST /settings`、`GET /status` 原样透传）。`ingestSiteSettings` 按 host 精确/父域匹配覆盖 generic 的 proxy/maxHeight，未设回退 generic，再回退 YouTube/自动；YouTube/B 站不受影响。设置页「其他站点」区新增逐站点编辑器（host / 代理 / 画质，可增删）；i18n +7 key。
- **逐站点凭据**：DSH 凭据记录 `dsh-vidglean/site-cookies` 按 host 存 Netscape cookies（`setSiteCookies / clearSiteCookies`，`readSecrets().sites`）；新路由 `POST /site-cookies`。只有 generic 且 host 命中 perSite 时才把这些 cookies 交给 yt-dlp（`allowSiteCookies`），YouTube 的 cookies 仍是全局一份。
- 测试：settings 3 例（normalize/validate/凭据存取）、ops 1 例（perSite 覆盖/回退）、client 1 例（编辑器）；路由 35→36、用例 666。

### Added (知识包 merge 导入 — 2026-12-24)

- `importKnowledgePack(dir, { mode })` 新增 **merge 模式**（可选 `merge | replace | skip`；`overwrite` 旧参数保持：true=replace，false/缺省=skip）。merge 时 cards 按 q+a、quiz 按 q、chat 按 q+at 去重合并，notes 章节按 (start,title)、概念按 term、公式按 name、tips/takeaways 按字符串合并；冲突保留本地值并写入 `result.conflicts: [{id, field}]`，`result.merged` 列出合并过的视频。
- 幂等：同一包连续 merge 两次不产生重复条目（单测）。HTTP `POST /knowledge-pack-import` 接 `mode`，工具 `vidglean action=import-pack mode=merge`，设置页存储面板新增「合并（去重，保留本地冲突）」复选框（i18n 各 +1 key）。`importKnowledgePack` 默认仍为 skip，旧调用不变。
- 测试：kb.test 新增 merge 幂等/冲突/替换模式用例 +2（661 用例）。

### Changed (倒排索引 schema @2 — 2026-12-24)

- **搜索索引改为倒排 posting list**：`SEARCH_INDEX_SCHEMA` / `SEARCH_INDEX_VERSION` 升到 `dsh-vidglean/search-index@2` / 2。持久化文件在原有 entry 快照（`data`）之外新增 `postings`（gzip+base64：`term -> [[videoDir, tf]]`）；内存维护 `searchPostings` + 反向表 `searchPostingDocs`，重建/删除/清缓存时同步增删。
- `searchLibrary` 用 posting 的 AND 交集做候选预过滤，`searchLibraryScored` 用 posting 并集做部分匹配预过滤，逐条 `tokens` 仍为最终依据；读盘时若 `postings` 缺失/损坏可由 entry 的 `k` 重建（频率按 1）；旧 @1 版本按版本不符自动重建。
- 新增测试：postings 载荷形状（term → video tf）、重启后从磁盘恢复不重建、部分匹配查询与精确查询结果一致。ARCHITECTURE §8/§12、PERFORMANCE 已同步；`pnpm run bench` 复测 200 条：cold 32ms / warm 2ms / warm×20 24ms。

### Added (SM-2 间隔重复 — 2026-12-24)

- **SM-2 间隔重复调度**：新 `src/host/library/sm2.ts`（纯函数 `scheduleReview` / `sm2State` / `reviewWithState` / `isDue` / `gradeQuality`，ease 1.3–2.5、间隔上限 365 天、q<3 重置并记 lapse）。`meta.review` 扩展 `ease / intervalDays / reps / dueAt / lapses`（旧记录由 `normalizeReview` 默认补齐，不写盘）；`VideoSummary`、`HomeQueueItem` 同步暴露这些字段。
- `store.setReview(id, state, grade?)` 与 `POST /video-review` 新增可选 `grade`（0–5 或 `again | hard | good`）：带 grade 时由调度器推导状态与 `dueAt`；不带 grade 仍走旧的状态路径（按状态给 0/1/7/30 天到期）。
- **知识首页**：`GET /knowledge-home` 的队列按 `dueAt` 排序（已到期 → 即将到期 → 更晚，同组按 ease、卡片数、id），新增 `stats.dueToday`、`stats.overdue`、`stats.nextDueAt`；无 dueAt 的旧记录回退原排序。客户端概览页新增「忘了 / 模糊 / 记住了」三个 SM-2 评分按钮并显示下次到期日与间隔；中英文 i18n +6 key（共 632）。
- 测试：新增 `test/host/sm2.test.ts`（7 例）；home/kb/docs 计数与客户端断言同步（658 用例 / 36 文件）。

### Added (SRT 导出 — 2026-12-24)

- **导出逐字稿 SRT**：`opExport` 新增 `format`（`md` 默认 / `srt`）；`srt` 用纯函数 `renderSrt()` 写 `transcript.srt`（`HH:MM:SS,mmm`，空段跳过、倒挂区间取起点）。工具 `vidglean action=export format=srt`、HTTP `POST /jobs {action:"export",format:"srt"}`；客户端概览页新增「导出 SRT 字幕」按钮（中英文 i18n）。无转写段落时明确报错。`renderSrt` 边界与 opExport 回归单测新增 3 例（651 用例）。

### Added (ROADMAP — 2026-12-24)

- 新增 [`docs/ROADMAP.md`](docs/ROADMAP.md)：把 ARCHITECTURE §12 的已知缺口落成可执行计划（编号/价值/估算/前置/批次，逐项范围、数据与 API 设计、测试验收、风险）；README 文档地图与 ARCHITECTURE §12 已链接。

### Changed (显式 any 清零 — 2026-12-24)

- **全仓显式 `any` 清零**：`src/host`（60 模块）、`src/client`（28 分片）、`test/`（35 文件）、`scripts/`、`index.ts`、`types/client-globals.d.ts` 里不再有 `: any` / `as any` / `<any>` / `any[]` / JSDoc `any` 类型标注，也无 `@ts-ignore`。源码中 `\bany\b` 的其余命中都是注释散文、i18n 文案与筛选值 `'any'`。三份 tsconfig 全 strict（含全套附加开关）仍 0 error，648 用例全过。
- **领域模型**：`src/host/shared/types.ts` 从 4 个 JSDoc typedef 扩成 40+ 个真实 TS interface（`VideoMeta`、`Transcript`/`TranscriptSegment`、`SummaryFile`、`Notes` 系列、`Card`、`QuizItem`、`Citation`、`ChatEntry`、`ReviewState`、`VideoData`/`LoadedVideo`、`VideoSummary`、`Settings`、`Secrets`、`LlmRoute`/`LlmChunk`/`LlmStreamOptions`、`TaskContext`/`TaskOpts`、`Job`/`JobError`/`JobProgress`、`CrossSource` 等）。`shared/errors.ts` 新增 `ErrorLike`/`errorLike(e)`（null 安全）/`errorCode(e)`，host 的 `catch (e: any)` 全部改为 `unknown` + 这些读取 helpers。
- **逐域类型化**（每域都在文件内补领域接口，未新增 `any`）：
  - `library/store.ts`：id/file 定 `string`，`updateMeta`/`patchMeta`/`mergeIngestMeta` 走 `VideoMeta`，`getVideo`/`loadVideo` 返回 `VideoData | null` / `LoadedVideo | null`。
  - `library/knowledge.ts`、`vector.ts`、`home.ts`：新增搜索命中、知识包 manifest、embedding 索引/混合检索、知识首页聚合等接口，`JSON.parse` 结果按 `unknown` 校验。
  - `ai/*`：四个任务函数用 `TaskContext`/`LlmRoute | null`/`TaskOpts`，`runChunkMap<T>` 泛型；`normalizeNotes` 返回 `Notes | null`；`parseJsonLoose` 返回 `unknown`。
  - `media/*`：平台适配器接口（`PlatformAdapter` 由 JSDoc typedef 改真实 TS interface）、B 站/YouTube 响应与字幕结构、Whisper/转码/Chrome 登录参数全部定型。
  - `http/*`、`runtime/*`、`settings/*`、`ops.ts`、`tools.ts`、`format.ts`、`pipeline.ts`：新增 `RouteContext`、`RequestBody`、`JobParams`/`RuntimeJob`/`JobExecutor`、`SettingsStore` 凭据接口、`OpParams`/`OpOptions`/`OpSettings`、`ToolDeps` 等；路由表为 `Record<string, (ctx: RouteContext) => Promise<void>>`。`index.ts` 新增 `HostContext`。
  - `src/client/*`：JSDoc `any` 全部改为 `types/client-globals.d.ts` 里的 `Vg*` 共享类型（`VgStatus`、`VgAccount`、`VgStorage`、`VgProgress`、`VgKbStatus` 等，用 `import('../src/host/shared/types.ts').X` 类型查询引用 host 模型），`client.js` 重建（388,325 字节）。
  - `test/*`：测试替身改为本文件内的接口（`FakeCtx`、`MockRes`、`VNode`、`HooksHarness`、`RouteContext` 断言等），`(x: any)` 形参全部换成真实类型/`unknown` + 收窄；`client-modules.test.ts` 的 `state.ts` JSDoc marker 同步为新文本。
- 回归修复：`ai/embeddings.ts` 的 `embeddingError()` 对 `cause === undefined` 读 `.code` 的潜在 TypeError（改为 null 安全）、`media/bili.ts` 的 `errorLike(err.cause).code` 同类问题；`errorLike(undefined)` 现在返回空对象。类型化过程中保持运行时行为不变。
- 测试/文档：`docs/ARCHITECTURE.md` 行数由 `docs:counts` 重算（host + index 14,466 行 = `src/host` 14,368 + `index.js` 98；client 28 分片 6,519 行）；ARCHITECTURE/CONTRIBUTING 的「显式 any 已知债」段落改为「已清零」。`pnpm run check` 全绿（648/648，pack verify OK 0.6.0）；`pnpm run coverage:gate` 通过（行 94.20% / 分支 78.53% / 函数 88.66%）。

### Changed (shared domain types + store.ts 去显式 any — 2026-12-24)

- **`src/host/shared/types.ts` 从 4 个 JSDoc typedef 改为 30+ 个真实 TS interface**：`VideoMeta`、`Transcript`/`TranscriptSegment`、`SummaryFile`、`Notes` 及其 `NoteChapter`/`NotePoint`/`NoteEvidence`/`NoteConcept`/`NoteFormula`、`Card`、`QuizItem`、`Citation`、`ChatEntry`、`ReviewState`、`VideoData`/`LoadedVideo`、`VideoSummary`、`Settings`、`Secrets`、`LlmRoute`/`LlmChunk`/`LlmStreamOptions`、`TaskContext`/`TaskOpts`、`Job`/`JobError`/`JobProgress`、`CrossSource`。仅类型、无运行时代码（`shared/types.js` 仍为空壳）。
- **`library/store.ts` 的 ~95 处 any 清零**：所有 id/url/file 参数定 `string`，`updateMeta`/`patchMeta`/`mergeIngestMeta` 走 `VideoMeta`/`Partial<VideoMeta>`（保留 `[key: string]: unknown` 索引签名，读改写不丢旧字段），`getVideo`/`loadVideo` 返回 `VideoData | null` / `LoadedVideo | null`，`readQuiz`/`readChat` 返回 `QuizItem[]`/`ChatEntry[]`，`normalizeReview` 返回 `ReviewState`。
- `shared/errors.ts` 新增 `ErrorLike` / `errorLike(e)` / `errorCode(e)`：host 的 77 个 `catch (e: any)` 开始改用 `unknown` 的读法（本批先改 store.ts 的 6 处与 `errorCode(e) === 'EPERM'` 等 errno 判断）。
- `shared/abort.ts` 的 signal 定 `AbortSignal | null | undefined`；`shared/clock.ts` 的 seconds 用 `unknown`；`shared/text.ts`、`shared/errors.ts`、`shared/map-limit.ts`（`mapLimit<T, R>`）补齐参数类型。
- **测试只做类型层面的 `!` 非空断言**（store 返回值改为可空/带可选属性后，~94 处断言/解引用补 `!`，不改任何断言语义）；`meta-lock.test.ts` 的 `appendChat` 补 `citations: []` / `at` 字段。
- `docs/ARCHITECTURE.md` 行数校准：host + index 12,446 行（`src/host` 12,363 + `index.js` 83）。`pnpm run check` 全绿（648/648，pack verify OK）。

### Docs (flags 与数字校准 — 2026-12-24)

- README / CONTRIBUTING 补充 `noUnusedParameters`、`noPropertyAccessFromIndexSignature`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noUncheckedSideEffectImports`、`erasableSyntaxOnly`、`isolatedModules` 等已启用的编译开关；PERFORMANCE 的 client.js 字节数校准为 380,392。

### Changed (client 恢复函数 .length：默认参数改回 JSDoc 可选 @param — 2026-12-24)

- **移除 client 全部 281 处 `param = /** @type {any} */ (undefined)` 默认值**，改为等价的 JSDoc **可选参数** 注解（`/** @param {any} [x] */`）：
  - `function foo(x)` → 紧邻函数前插入/合并 JSDoc `* @param {any} [x]`；
  - `const f = (x) => ...` → 函数声明前的 JSDoc；
  - 对象属性/回调内联箭头 → `onChange: /** @param {any} [e] */ (e) => ...`；async 箭头为 `/** @param {any} [e] */ async (e) => ...`；
  - `apply(ctx)` 方法 → 方法前 JSDoc。
- 这样恢复了函数 `.length` 语义（默认参数会少算参数个数），严格类型检查仍 0 error，全部 648 用例通过；client 源码 6,089 → 6,452 行（大量 JSDoc 注释），`client.js` 380,393 字节。
- 测试 static marker `function confirmDialog(opts)` / `function closeDialog(ok)` 同步回无默认值签名。

### Changed (client 编译选项对齐 + 文档数字校准 — 2026-12-24)

- `tsconfig.client.json` 补上 `noFallthroughCasesInSwitch: true` 与 `forceConsistentCasingInFileNames: true`（与主配置对齐，0 error）。
- `docs/PERFORMANCE.md`：client bundle 字节数 367,828 → 379,540（`client.js` 当前大小），useState 数 56 → 79（`state.ts` 56 + `views-kb.ts` 23，实测）。

### Changed (noUnusedParameters 开启 — 2026-12-24)

- **`noUnusedParameters: true`** 开在 `tsconfig.json` 与 `tsconfig.client.json`（shared 继承主配置）。178 条 TS6133 + 1 条 TS6198 清零：
  - host 路由的 `{ req, res, url, settings, ctx }: any` 请求上下文里未用的字段在解构时改名为 `req: _req` 等（不删字段、不改调用形状，只改本地绑定名，仍保留对象的完整读取）；
  - 测试 / scripts 里未用的回调参数、解构绑定同样改 `_name`（如 `_log`、`_resolve`、`_names`、`_url`）；函数形参 `(x: any)` → `_x`；
  - `ops.ts` 的 `opExport(params, { settings, log })` 改为 `{ settings: _settings, log: _log }`（TS6198 全解构未用）。
- `client.js` 的 `factory(require)` 加了一行 `void require;`（TS7 把 `require` 当作内置特殊符号，不加时 `noUnusedParameters` 会在 `factory(require)` 报 TS6133；加了后 client 在 noUnusedParameters 下 0 error，且 `require('react')` 上下文类型保持完好）。
- 同步 `docs/ARCHITECTURE.md` 的 client 行数（6,089）与最小分片行数（13）。

### Changed (noPropertyAccessFromIndexSignature 开启 — 2026-12-24)

- **`noPropertyAccessFromIndexSignature: true`** 开在 `tsconfig.json` 与 `tsconfig.client.json`（shared 继承主配置）：主配置 119 条、client 8 条，全部改为 `obj['key']` 访问（`process.env[...]`、cookies 字段、HTTP headers 的 `range`、`dirty[...]` 等），0 error。语义等价，只是索引签名不再允许点访问。
- 顺带把 `scripts/verify-pack.ts` 的 `peerDependencies?.[...]` 写法保留正确（机械替换波及后手工修复）。

### Changed (strict 子项补全 + 额外严格开关 — 2026-12-24)

- **`useUnknownInCatchVariables: true` 在三份 tsconfig 全开**：host/scripts 的 79 个 catch 变量改为显式 `catch (e: any)`（与开启前等价）；client 的 5 处 catch 用 JSDoc 收窄（`/** @type {any} */ (e).code`、`err.message`）。主配置 & shared 从 114 条降到 0。
- **`client` 的 `noImplicitThis: true`** 开启（0 error）。
- **两份 tsconfig 追加零成本严格开关**（均 0 error，不改运行行为）：`exactOptionalPropertyTypes`、`noImplicitOverride`、`noUncheckedSideEffectImports`、`erasableSyntaxOnly`（保证 Node type stripping 能跑 TS 源）、`isolatedModules`。试过 `verbatimModuleSyntax` 会改 `shared/types.js` 的 emit（typedef 注释被保留），已移除。
- 文档：GLOSSARY 的 `strict` 词条（此前仍写 strict:false）与 README/CONTRIBUTING/ARCHITECTURE 的 strict 说明同步为「全部 strict 子项开启」。

### Changed (client noImplicitAny cleared →全部 tsconfig strict:true — 2026-12-24)

- **`tsconfig.client.json` 升为 `strict:true`**（`useUnknownInCatchVariables:false`，与主配置一致）：`client.js` 在 strict 下 **0 error**（此前 noImplicitAny 293 条）。至此三份 tsconfig 全部 strict:true，全仓 0 error。
- 清 293 条 client noImplicitAny 的做法：
  - 因 `src/client` 是 stripTypeScriptTypes 去类型后拼进 `client.js`，只能写 **JSDoc 类型**（`checkJs`）。这次用 **`param = /** @type {any} */ (undefined)` 默认值** 来同时满足 noImplicitAny 且不改变「参数可选」的调用检查（普通 `/** @type {any} */ param` 会让 checkJs 认为参数必填，出现 `Expected 2 arguments, but got 1`，所以第一版失败并回退）；按 `tsc` 诊断行列（TS7006）从 client.js 映射回 24 个分片，批量补了 271 个参数，随后手工处理 22 条： markdown 的 `Markdown({text, meta})` 用 `@param {{ text: any, meta: any }}`，mutable `let list = /** @type {any[]} */ ([])`，`ZH[key]`/`HOST_ERROR_KEYS[code]` 等用 `/** @type {any} */ (obj)[k]` 索引收窄，2 个 `onKeyDown: (e) =>` 在 `views-session`/`views-study` 手工定位；`setEmbDraft((prev) => …)`、`app-shell` 的 filter 参数等。
  - 改完顺带更新了 `client-modules.test.ts` 里两处对源码文本的 static marker 断言（`function confirmDialog(opts)` → 带默认值签名），client 110 用例全过。
- **风险提示**：默认参数会改变函数 `.length`（`(a, b) =>` 的 length 从 2 → 1），`client-modules.test.ts` 里只断言过 `plugin.inject.length === 2`（它是数组，不是函数）和数组 `.length`，未发现对 client 函数 `.length` 的断言；但这是行为上的细微变化（仅 `.length`，不影响调用结果），后续可把 `= /** @type {any} */ (undefined)` 换成更精确的 JSDoc 类型后再去掉默认值。

### Changed (main TypeScript config now full strict:true — 2026-12-24)

- **`tsconfig.json` 的 `strict` 从 false 改成 true（含 `noImplicitAny:true`）**：覆盖 `index.ts` + `src/host/**/*.ts` + `scripts/**/*.ts` + `test/host/**/*.ts` + `test/client/**/*.ts` + `eslint.config.mjs`/`bump.config.mjs`，**0 error**（`pnpm run check` / 648 用例全过）。
- 清债：从 990 → 0。先按 `tsc --pretty false` 的 TS7006 诊断，用脚本给 **912 个隐式 any 的函数参数**补 `: any`（逐个按诊断行列定位，右往左插，避免后移列；未动 destructuring）；再手工清掉剩余 77 条：Promise executor 变量 `let release!: () => void`、`let resolve!: (v?: any) => void`（`deferred()`）、`let releaseSave!: () => void`、事件 `EventEmitter` 的 `Symbol.asyncIterator`/`payloads[name]!`/`stats[k]` 的下标访问、`Promise<void>` 泛型、`...args: any[]` rest 参数、`onProgress: ({ current, total }: any)`、`(services as any)[name]` 等。
- 注意与 client 的差异：`src/client` 是用 stripTypeScriptTypes 去类型后拼成 client.js 的，**TS 的 `!`/`: type` 在 client.js 里会被剥掉**；所以 client 的 strictNullChecks 修复全用 **JSDoc 类型断言**（`/** @type {any} */ (null)` 等），由 `checkJs` 读 jsdoc。而 host/tests/scripts 是 TS 源，写 TS 注解即可。
- 全仓现状：`tsconfig.json` strict:true（0 error，含 tests）、`tsconfig.shared.json` strict:true（host + scripts，0 error）、`tsconfig.client.json` strictNullChecks:true（client.js 0 error，noImplicitAny 仍 false，约 293 条待清）。

### Changed (client strictNullChecks enabled — 2026-12-24)

- **`tsconfig.client.json` 开启 `strictNullChecks: true`**：`client.js`（由 `src/client/**/*.ts` 28 分片 strip+拼接）在 strictNullChecks 下 **0 error**（此前 90 条）。
- 方式：给 `src/client` 的 `useState(null)` / `useState([])` / `useRef(null)` 初始化补 **JSDoc 类型断言**（`/** @type {any} */ (null)`、`/** @type {any[]} */ ([])`，共 4 个分片）；`activePlayer`/i18n `bound` 也用 `/** @type {any} */ (null)` 标注；markdown 表格/标题、home stats 索引、kb mode 查询与 `cur` 轮询结果用 JSDoc 非空断言/`?.[2]` 收敛。**注意：TS 的 `!`/`: type` 注解会被 stripTypeScriptTypes 剥掉，对 client.js 无效 —— 要影响生成的 client.js 必须用 JSDoc 断言（`/** @type {T} */ (expr)`），因为 `checkJs` 读取 client.js 里的 JSDoc。**
- 文档更新：README/ARCHITECTURE/CONTRIBUTING 的客户端门禁说明由 strict:false → strictNullChecks:true。
- 现状：`tsconfig.shared.json` strict:true（host + scripts，0 error）；`tsconfig.json` strictNullChecks:true（tests，0 error，noImplicitAny false，约 990 条）；`tsconfig.client.json` strictNullChecks:true（client.js，0 error，noImplicitAny false，约 293 条）。全仓目前仅剩 noImplicitAny 债。

### Changed (tests now pass strictNullChecks — 2026-12-24)

- **`tsconfig.json` 开启 `strictNullChecks: true`**：tests（35 个 `test/**/*.test.ts`）在 strictNullChecks 下 **0 error**（上一条记录的 243 条全部清掉）。`noImplicitAny` 仍为 false（tests 里还有 ~990 条隐式 any），`strict:true` 尚未开；host/scripts 的 `tsconfig.shared.json` 保持 `strict:true`。
- 清债方式（大多是把「运行时已断言非空」的索引/查找结果显式告诉类型系统，不改断言与行为）：`groups[i]!`/`calls[0]!` 非空断言、断言里的 `?? ''`（`assert.match(x ?? '', …)`、`validateSettingsPatch(…) ?? ''`）、`[string, string][]]` 元组标注、`as any[]`/`as any` 标注 helper state、`state: { handler: (…)|null; … }`、`fakeOllama(...: any = {})`、`state.saved as string | null` 收窄。
- `tsconfig.json` 的 `strictNullChecks` 与 `tsconfig.shared.json` 的 `strict:true` 并存：主配置负责 tests，shared 负责 host + scripts。`tsconfig.client.json`（生成的 client.js）仍是 strict:false（strictNullChecks 下还有 90 条，在 src/client 分片补类型后可以再单独开）。

### Changed (test files prepared for strictNullChecks — 2026-12-24)

- 把 tests 里的 `const x = []`（133 处）与 `x = null`（18 处）幂等地标成 `any[]` / `any`（`(\b(?:const|let|var)\s+\w+)\s*=\s*\[\s*\]\s*;` → `: any[] = []` 等），strictNullChecks 下的 tests 错误 **674 → 243**（-64%）。属于为最终打开 `strictNullChecks` 扫清「推断成 `never[]`/`null`」的机械债，不改断言与运行行为；全部 648 用例仍过。
- 剩余 243 条多为真实的可空解引用（`noUncheckedIndexedAccess` 带来的 `arr[i]` possibly undefined、`find()` 返回 `| undefined`、`assert.match` 的 `string | null`、`null` 初始化对象）；`tsconfig.json` 仍 strict:false，待后续分批清完再开 tests strict 门禁。

### Changed (scripts now under the strict TypeScript gate — 2026-12-24)

- `tsconfig.shared.json` 的 `strict: true` 范围从 host 扩展到全部 7 个 `scripts/*.ts`（构建、校验、计数、发布 notes、bench、guard），清掉 38 条 strictNullChecks 与 10 条 noImplicitAny（`problems: string[]`、`walkFragments(...): string[]`、`walkTs/walkJs(dir: string): string[]`、`docs: { rel: string; text: string }[]`、`out: string[]`、`stale: string[]`、`docs-counts` 的 regex group `?? ''`、verify-pack 的 `pack.files.map((f: any) => f.path)` 等）。`eslint.config.mjs` 的 strip 处理器用 JSDoc 标注参数（`// @ts-check` 仍有效）。
- 现在 strict 域 = `index.ts` + `src/host/**/*.ts` + `scripts/**/*.ts`；`tsconfig.json` 的 tests 仍是 strict:false（strictNullChecks 债见下一条，674 → 243），`tsconfig.client.json` 的 client.js 仍 strict:false。

### Changed (tests and scripts are now TypeScript — 2026-12-24)

- 全部 35 个 `test/**/*.test.ts` 与 7 个 `scripts/*.ts` 由 `.mjs` 改为 TypeScript 源（含 `docs.test.ts`、`release.test.ts`）；源码包只剩 `.ts`（另 `eslint.config.mjs` / `bump.config.mjs` 两份配置文件仍是 `.mjs`；包内发布物仍是 `index.js` / `client.js` / `src/host/**/*.js` 编译产物）。
- 运行方式：Node 26 直接执行 `.ts`（type stripping），`node --test` 自动发现 `test/**/*.test.ts`；`package.json#scripts` 的 7 条脚本引用从 `scripts/*.mjs` 改为 `scripts/*.ts`。
- 类型化：`tsconfig.json` include 改为 `scripts/**/*.ts`、`test/host/**/*.ts`、`test/client/**/*.ts` 并纳入 `eslint.config.mjs` / `bump.config.mjs` 两份配置（`allowJs` 仍开）；此前 442 条 TS 测试/脚本类型错误全部清零——把测试里的 JSDoc `@type {…} (…)` / `@type {T}` 声明机械改成 `as` 断言与 TS 注解，再补了 helper 参数、缓存数组、Map 泛型、`unknown` 错误收窄等标注（如 `fakeCreds(initial: any = {})`、`new Map<string, any>()`、`async function seedVideo(over: any = {})`）。行为未改，648 用例仍全过。
- ESLint：`.ts` 不被 espree 直接解析，新增极简 **`ts-strip` 处理器**（`stripTypeScriptTypes(text, { mode: 'strip' })` 去类型后再用原 JS 规则）；`test/**/*.ts`、`scripts/**/*.ts` 现在真的被 lint（注入 `var` 违规可报错），不再被静默跳过。`eslint.config.mjs` 相应重新分组。
- 文档（README / ARCHITECTURE / CONTRIBUTING / GLOSSARY / PERFORMANCE / PUBLISHING）与测试里的 `.mjs` 引用同步为 `.ts`（`eslint.config.mjs` / `bump.config.mjs` 除外）；ARCHITECTURE 的 testLines 由 `docs:counts` 重新校准。

### Changed (host TypeScript now fully strict:true — 2026-12-24)

- **`tsconfig.shared.json` 从 strictNullChecks 升级为 `strict: true`**：`index.ts` + 全部 `src/host/**/*.ts`（60 模块）在 strict 下 0 error；等价于开启 strictNullChecks、noImplicitAny、strictFunctionTypes、strictBindCallApply、noImplicitReturns、noImplicitThis、strictPropertyInitialization（类无属性声明，无影响）、useUnknownInCatchVariables（catch 变量仍用 any 标注处已被显式类型）、alwaysStrict、noFallthroughCasesInSwitch。
- 清掉最后 26 条 `noImplicitAny`：`ai/chunks` 的 `CHUNK_CACHE_FILES/CHUNK_CACHE_SCHEMAS` 查找加 `Record<string, string>` 视图；`http/router` 的 `ROUTES: Record<string, (arg:any)=>any>`；`http/routes/jobs` 的 `JOB_HANDLERS: Record<string, any>` 与 `jobRef: any`；`http/routes/library` 的 headers `Record<string,string>`；`http/routes/status` 的 `accNow?.bilibili?.uname/mid` 空值保护；`media/bili` 的 `let res: any`；`media/whisper` 的 `MODELS: Record<string,any>` 与 `agent: any`；`settings/settings` 的 `next: any`。
- 剩余：`tsconfig.json`（scripts/tests）与 `tsconfig.client.json`（client.js）仍是 strict:false 渐进门禁；tests 的 strictNullChecks 债 ~291 条、client strict 债未测。

### Changed (strictNullChecks covers ALL host TypeScript — 2026-12-24)

- **`tsconfig.shared.json` 的 strict 域从逐文件白名单收敛成全 host**：`include: ["index.ts", "src/host/**/*.ts"]`，`strictNullChecks: true`，0 error。此前分 5 批加的白名单（shared/settings、AI、library、http、runtime、media 等）全部合并；host 剩余 strictNullChecks 从 194 → 0。
- 本轮清域中补的类型（均为「空数组/缓存变量被推断成 never/null」的初始化标注，不改运行时行为）：`runtime/jobs` 的 `runningOperations out: any[]` / `recoverJobs names: string[]`；`media/youtube` 的 `downloadPromise: Promise<string> | null`、`netArgs a: string[]`、json3/vtt 的 `segs`/`out`/`cue`/`body` 类型、`files: string[]`、`files[0] ?? ''`；`media/bili` 的 `wbiCache`/`attempts`/`parts`/`parts[0]!`/`pair` 判空；`media/ingest-ytdlp` 的 `out: string[]` 与 `{audioPath,videoPath,mp4Path}` 可空类型；`media/whisper` 的 `chunks`/`fmt`/`segments` 类型；`runtime/account` 与 `runtime/environment` 的缓存类型；`media/ingest-bili` 的 `subs`/`partPaths`/`out`/`dash`；`media/chrome-login` 的 candidates/session/probing/finishing/ws/m/cookies 类型；`tools` 的 `logs: any[]`。
- 文档 README / ARCHITECTURE / CONTRIBUTING 同步为「全 host 开 strictNullChecks」；ARCHITECTURE 行数再次由 `docs:counts` 校准。
- **下一步**：`noImplicitAny` 在 host 中剩 26 条（bili 8、whisper 5、jobs 5、status 4、chunks 2、router/library/settings 各 1），是收紧主配置的下一个最小目标；tests 与 client 仍是 strict:false（tests 291 条 strictNullChecks 债在未开启的配置里）。

### Fixed (post-migration audit: conflicts, learn force, lock ENOENT, build guards — 2026-12-24)

- **B 站 URL 冲突保护对称**：`jobConflict` 现在从 `url`/`id` 都能取 B 站身份，运行中的短链 `{url}` 会挡住新的 BV URL 作业与删除（反向也一样）；此前只有带 `params.id` 的目标才触发保护，`tools learn/ingest` 与 `POST /jobs` 只传 `url` 时可绕过并发。补 2 向回归测试。
- **`learn` 的 `force` 真正落到 4 个 AI 步骤**：`opLearn` 现在给 summary / notes / cards / quiz 都传 `force: params.force === true`，长视频分块缓存会重新生成（此前 `learn force` 只重转写，不重算 AI）。`longvideo.test.mjs` 新增 opLearn+force 回归。
- **`import-pack` 参与 per-video 冲突**：tool 与 HTTP 入口在导入前读取 manifest ids，`beginActiveOp('import-pack', { ids })` 登记；运行中会被 `jobConflict` / `findRunningJobFor` / delete 看到，`/jobs` 也会列出（synthetic 行）。
- **meta 锁等待期间目录消失（ENOENT）不再抛裸错**：`acquireMetaFileLock` 遇到 ENOENT 时若目录已不在，走无锁路径让 `updateMeta` 返回 null（如 opDelete 删目录）；补等待者 + 删除的回归。
- **GET /jobs 显示 tool 侧 active ops**：`listActiveOps()` 生成只读 synthetic 行（status=running, synthetic=true），client 启动恢复 `resumeOrphanJobs` 跳过 synthetic 行，避免误轮询不存在的 job。
- **构建守卫补孤儿 .js**：`build-host --check` / `verify-pack` 现在拒绝没有 `.ts` 源的 `.js`（反之缺产物也报错）；`buildHostSources` 用 try/finally 保证临时目录清理。
- **恢复 `StudyError` 对象形状**：`detailCode` 改为 `declare`（不 emit 字段），没有设置时不再是自有 `detailCode: undefined` 键；补形状回归测试。

### Changed (strictNullChecks: library knowledge/vector + ai/ask — 2026-12-24)

- `src/host/library/knowledge.ts`、`src/host/library/vector.ts`、`src/host/ai/ask.ts` 纳入 `tsconfig.shared.json` 的 strictNullChecks 域，均 0 error。过程中补了这些文件里的初始化类型（`arr/out/searchIndexLoad/fh/raw/rec/againRaw/entries/hits/docs/scored/quiz/localMeta`、search index 的 manifest `items as any[]`、import-pack `out` 结果对象、vector 的 `out/winStart/embedCache/names/dirs/live/removed/videos/pending/kept/df/scored/tf/hits/lexicalHits/chunksByVideo/semanticHits/byKey/perVideoHits/videoHits/sources/picked`、ask 的 `out/scored/sources/picked` 数组），并给 `rankChunksLexical`/`rankSegments` 的 `docs[i]` 加了 `|| []` 空值兜底。

- 剩余 strictNullChecks 债：media（168）、runtime/jobs（13）、runtime/environment+account（8）、ops/tools（2），约 200 条。

### Changed (strictNullChecks: runtime state + storage — 2026-12-24)

- `src/host/runtime/state.ts`（`svc: any`）与 `src/host/runtime/storage.ts`（`ents: any[]`、`parts: Record<string, any>`、`roots: [string, string][]`）纳入 `tsconfig.shared.json` strictNullChecks 域，0 error。

### Changed (strictNullChecks: library/home + http/routes/home — 2026-12-24)

- 在上一批基础上把 `src/host/library/home.ts`（`queue: any[]`）与 `src/host/http/routes/home.ts` 也纳入 `tsconfig.shared.json` 的 strictNullChecks 域，0 error。

### Changed (strictNullChecks: http routes + http helpers — 2026-12-24)

- 新增 `src/host/http/http.ts` 纳入 `tsconfig.shared.json`（`readBody` 的 `chunks: any[]`），并清掉 `http/routes/*.ts` 在 strict 域下的全部推断错误：`account.ts` 的 `info: any`、`library.ts` 的 `remoteUrl: URL | null`、`candidates`/`found`/`chunks`/`logs` 数组、`meta: any`、`start/end` 的 number 收窄、`yt-login.ts` 的 `instance: any`、`storage.ts` 的 `names: string[]`/`ents: any[]`。路由文件整体仍然是隐性经 shared 配置传递检查吗？否——**路由文件尚未加入 strict include**，仍按主 `tsconfig.json`（strictNullChecks:false）检查。
- 本轮因新增 `.tmp-repro-bili*.mjs`/`.tmp-*` 审计脚本被 lint 扫到，给 `eslint.config.mjs` 的 ignores 增加 `.tmp-*`；`.gitignore` 已忽略 `.tmp-*`。

### Changed (strictNullChecks: library/store + all AI modules — 2026-12-24)

- `tsconfig.shared.json` 继续扩域：加入 `src/host/library/store.ts` 与全部 `src/host/ai/*.ts`（chunks/notes/cards/quiz/summarize + 之前的 markdown/timestamps/llm/embeddings），全部 0 error。
- 顺带修了这一批在新 strict 域下暴露的初始化类型推断：store 的 `fh/raw/rec/againRaw/names/out/next/invalidMetaWarned`；chunks 的 `chunks/lines/out` 和 `TranscriptChunk` 改为 TS type；notes 的 `chapters/reduced`。
- 剩余 strictNullChecks 债：media（168）与 library/knowledge+vector+home（119 减 store 后余约 97）、http 40、runtime 26。

### Changed (strictNullChecks: 4 AI leaf modules — 2026-12-24)

- **strict 域从 shared+settings 扩到 4 个 AI 叶模块**：`tsconfig.shared.json` 的 include 增加 `src/host/ai/markdown.ts`、`src/host/ai/timestamps.ts`、`src/host/ai/llm.ts`、`src/host/ai/embeddings.ts`，全部 0 error。顺带修了 4 处真实类型推断问题：`markdown.ts` 的 `lines`、`embeddings.ts` 的 `out: number[][]`、`llm.ts` 的 `finish: any`、`timestamps.ts` 的 `best: { t: number; score: number } | null`（此前 `strictNullChecks` 下被推断成 `never`）。
- 剩余 strictNullChecks 债：`src/host` 全量约 400 条（media 168 / library 119 / ai 41 / http 40 / runtime 26 / ops 5）；按域继续收紧。

### Changed (TypeScript migration: TS sources → committed JS build outputs — 2026-12-24)

- **项目源码改为 TypeScript**：`index.js` → `index.ts`、`src/host/**/*.js` → `.ts`（60 模块）、`src/client/**/*.js` → `.ts`（28 分片）；测试与脚本仍 `.mjs`，相对导入改为 `.ts`（运行时 Node 22.18+ 原生剥离类型执行测试；npm 包仍只发 `.js`）。
- **新增构建链**：`scripts/build-host.mjs` 用 `tsc -p tsconfig.build.json` 编译到临时目录 → Prettier → 写回同目录 `.js`（`rewriteRelativeImportExtensions` 把相对 `.ts` 导入改写为 `.js`）；`scripts/build-client.mjs` 拼接 TS 分片后 `stripTypeScriptTypes` 去类型 → Prettier → `client.js`。`pnpm run build` 现在同时构建 host 与 client；`build:check` 两者都只读校验。编译产物 `.js` / `client.js` 随仓库提交。
- **类型门禁**：`tsconfig.json` 覆盖 TS 源码 + scripts + tests（noEmit）；`tsconfig.shared.json` 对 shared+settings 开 `strictNullChecks`（从 `.js` 改为 `.ts` 后仍是 0 error）；`tsconfig.client.json` 仍检查 `client.js` 产物。三个均 0 error。
- **迁移中必要的类型修复**：`.ts` 文件不读取 JSDoc 类型（tsc 仅对 JS 生效），因此补了显式参数 `any` / 返回类型；修 `exec.run` Promise 泛型、`httpGet` / `runYtDlp` / `fetchText` / `formatArgs` / `friendlyError` / `setChromeLogin` / `ensureMigrated` / `saveSettings` 等签名、`summaryOf` / `getVideo` / `loadEmbeddingIndex` 返回类型、错误子类字段（`StudyError.code`、`BodyTooLargeError.status`、`BiliError.retryable`、`YouTubeError.code`、`CredentialsUnavailableError.code`）；修复 strictNullChecks 下 text.ts/settings.ts 的数组初始化类型。
- **打包**：`package.json files` 改为 `src/host/**/*.js`（不再把 `.ts` 打包进 npm tarball）；`scripts/verify-pack.mjs` 改为收集 `.js` 并拒绝 `.ts` 进入包；`scripts/docs-counts.mjs` 统计 `.ts` 源码行数。README/CONTRIBUTING/ARCHITECTURE 的 TS 策略章节重写；`test/client` 的分片引用改为 `.ts`；`release.test.mjs` 的依赖方向断言改用 `.ts` 导入。
- **兼容性**：包入口 `main` / `exports` 仍指向 `index.js`、`client.js`；`engines.node >=22.18` 本已满足原生 TS 剥离要求（测试/开发期直接运行 `.ts`）。运行时代码逻辑未改。

### Fixed (Windows meta-lock acquire transient errno — 2026-12-24)

- **消除真实出现的 `EPERM` 偶发失败**：本轮全量测试中 `meta-lock.test.mjs` 的 `ml-file-wait` 用例曾在 Windows 上报 `EPERM: operation not permitted, open …\.meta.lock`（随后重跑全绿）。根因：`store.js` 的 `acquireMetaFileLock()` 用 `fs.open(file, 'wx')` 抢锁，只把 `EEXIST` 当作「被占用」重试；Windows 在另一进程创建/删除锁文件的瞬间还会偶发 `EPERM`/`EACCES`/`EBUSY`（与同文件里的 `atomicWrite`/`releaseMetaFileLock` 已有重试同一类）。现在遇到这三种码也按 busy 处理，在等待预算内重试（预算耗尽仍抛标准 `META_LOCK_TIMEOUT`），不再把瞬态操作系统错误直接抛给上层。`docs:counts` 同步 host 11,812 行、11,895（含 index）。

### Changed (TypeScript: alwaysStrict on both configs — 2026-12-24)

- **类型门禁再收紧一格**：`tsconfig.json`（host/test）与 `tsconfig.client.json`（client.js）在保留 `strict:false` 的前提下都启用独立开关 `alwaysStrict: true`（实测两套编译均 0 error，运行时代码不变、无 `use strict` 改写风险）。同时把下一步 strict 化的成本量化进文档：`--strictNullChecks` 734（host incl. tests）/ 90（client）、`--noImplicitAny` 2487 / 298、`--useUnknownInCatchVariables` 108 / 5；其中 host/src 去掉测试后 `strictNullChecks` 约 180 条（最大单文件 `library/knowledge.js` 31、`media/youtube.js` 22、`library/store.js` 18）——这是把「JS+JSDoc」渐进迁到 strict TS 的下一步清单，未在本轮擅自全局打开（怕把运行时风险混进配置改动）。无版本号变化。

### Fixed (exec.run error path + lower-coverage tests — 2026-12-24)

- **`exec.run` 的 `error` 事件路径补齐 `aborted` 字段**：`child.on('error')` 的 resolve 结果缺 `aborted`，调用方/测试只能看到 undefined；现在与 `close` 路径一致带 `aborted: Boolean(signal?.aborted)`。另为低覆盖的 `media/exec.js` 补 2 条回归：spawn 不存在命令返回 `{code:-1, stderr}` 不抛；stdout/stderr `onLine` 流式回调、stdout 收集、超时杀子进程。测试 638 → **640**。

### Added (force regeneration for long-video chunk caches — 2026-12-24)

- **`force: true` 现在真正穿透到分块缓存**：`opSummary/opNotes/opCards/opQuiz` 之前不接受 `force`，`runChunkMap` 也没有强制重算入口——长视频即使要求「重新生成」也只能命中旧的分块缓存。现在 `runChunkMap` 新增 `force` 参数（为真时跳过 `readChunkCache`，逐个重算并覆盖写回）；`summarize/buildNotes/buildCards/buildQuiz` 透传 `force`；`ops.js` 从 `params.force` 读取并传入；`tools.js` 对 summary/notes/cards/quiz 传 `args.force === true`；HTTP `POST /jobs` 的 params 本就原样透传，因此 `{action:'summary', id, force:true}` 等也可用。回归测试 +1（`longvideo.test.mjs`：notes/summary 冷热缓存行为 + force 重算全部 map 块）。`docs:counts` 同步 host 11,908 行、11,991（含 index）、638 用例。

### Fixed (deep-audit findings from read-only host review — 2026-12-24)

- **opDelete 与 updateMeta 串行化**：`opDelete` 之前不持 per-video meta 锁；若 `POST /video-tags` / `POST /video-review` 的 `updateMeta` 已读完 meta 正在写，`opDelete` 的 `fs.rm(dir)` 之后 `writeJson` 的 `fs.mkdir(..., {recursive:true})` 会把 `library/<id>/` 重建为只剩 meta 的半残目录。现在整个删除动作放进 `store.withMetaLock(id, …)`（等待中的 writer 释放后 opDelete 再删，后续 writer 在锁内读不到 meta 返回 null）。回归测试 +1（`cleanup.test.mjs`：updateMeta 持锁挂起期间 opDelete 等待、放行后目录保持已删状态）。
- **B 站短链 / av 链接与 BV id 的任务冲突保守判定**：`jobTargetKey` 对 `https://b23.tv/…`、`https://www.bilibili.com/video/av…` 只能同步归一为 `web-*` hash（真实 BV id 要等 adapter 网络解析），此前 `jobConflict('delete'|{id:'BV…'})` 返回 null——删除可能打断正在下载/转写的同一视频。`jobs.js` 新增 `isUnresolvedBilibiliUrl()`：当有这种未解析的 B 站任务在跑时，任何 B 站目标的写任务/删除都保守拒绝；`findRunningJobFor(BV…)` 同样命中；对 YouTube 等非 B 站目标不误拦。回归测试 +2（`jobs.test.mjs`：短链/av 与 BV 的 delete/summary 冲突、无关 YouTube 不拦、release 后解除；`beginActiveOp` 可见性/idempotent release）。
- **Agent 工具侧 op 现在也进入冲突检查与 storage/clean 保护**：`vidglean` tool 的 learn/ingest/summary/notes/cards/quiz/ask/ask-all/export/delete/tag/import-pack 直接 `await op.*`，此前不在 `jobs` Map 里，`hasRunningJobs()` 为 false → 工具侧正在 Whisper 转写时 `/storage/clean` 会删 `audio.wav`，同视频的 HTTP job/tool 也能并发启动。现在 `jobs.js` 新增 `activeOps` 注册表（`beginActiveOp(action, params)` 返回 release），`jobConflict` / `findRunningJobFor` / `hasRunningJobs` 同时扫描 activeOps；`tools.js` 用 `tracked()` 包裹上述 op 并在 finally release。回归测试 +1。
- **tool `import-pack` 传入 `isBusy`**：HTTP 路由早已传 `isBusy: id => Boolean(findRunningJobFor(id))`，但 `tools.js` 的 import-pack 没传，导致 Agent 用 `vidglean(action="import-pack", overwrite=true)` 可在运行中的 summary/notes job 期间覆盖同一视频产物。已补上（并 `tracked()`）。
- **长视频分块缓存签名纳入 `metaBlock(meta)`**：summary / notes / cards / quiz 的分块 map prompt 都带视频元信息块，但 chunk cache 签名此前只含 `transcriptSignature`（quiz 只额外带 notes digest）；重新 ingest 改了标题/作者/desc 后分块仍会命中旧缓存。现在 `runChunkMap` 的 `signatureExtra` 在四个任务都带入 `metaBlock(meta)`（quiz 为 `metaBlock + \n + digest`），元信息变化自动让分块缓存 miss；`longvideo.test.mjs` 的 4 处精确签名断言同步，并新增 1 条 title/desc 变化触发全量重算、同 meta 仍命中的回归。
- 文档：`ARCHITECTURE.md`/`CONTRIBUTING.md` 同步计数（host 11,898 行、11,981 含 index、测试 637）；上述修复均记录在 `[Unreleased]`；版本号仍 0.6.0。

### Changed (strictNullChecks for shared domain — 2026-12-24)

- **类型门禁进入按域 strict 化第一步**：新增 `tsconfig.shared.json`（extends host 配置，对 `src/host/shared/**/*.js` 与 `src/host/settings/**/*.js` 开 `strictNullChecks: true`），`pnpm run typecheck` 变为 `tsc -p tsconfig.json && tsc -p tsconfig.shared.json && tsc -p tsconfig.client.json`。为让 shared 域清零，修了两处真实隐患：`shared/map-limit.js` 用 `items[i]`（受 `noUncheckedIndexedAccess` 约束可能是 undefined）改为先取本地变量、undefined 时 continue（空槽不会被调用 fn）；`shared/text.js` 的 bigram 过滤从 `g[0]`/`g[1]`（可能 undefined）改为 `g.charAt(0)`/`g.charAt(1)`（越界返回空串，语义等价）。shared 与 settings 两域 strictNullChecks 0 error（其余域实测错误数：http 173 / ops 175 / ai 73 / library 55 / media 77 / runtime 58）；`package.json` files 增列 `tsconfig.shared.json`。全局 strictNullChecks 仍未开：src-only 约 180 条（knowledge.js 31 / youtube.js 22 / store.js 18 为首），后续按域推进；本轮未动运行时契约。

### Changed (parallel video reads — 2026-12-23)

- **读整条视频时并行读盘**：`store.getVideo()` 顺序 `await` 读 `meta.json` → `transcript.json` → `summary.json` → `notes.json` → `cards.json` 共 5 次，`loadVideo()` 再串行读 `quiz.json` / `chat.json`；冷启动的 `GET /video` / job 入口要付 7 次串行文件往返。改为 `Promise.all` 并行读（`getVideo` 5 路、`loadVideo` 2 路），返回形状与缺文件默认值不变；本机实测 `getVideo` 约 3.3 ms/次（20 次均值）。无版本号变化（仍在 `[Unreleased]`）。

### Fixed (Chrome login TTL expiry during finish — 2026-12-23)

- **`status()` 的 15 分钟 TTL 过期不再在 `finish()` 保存过程中拆台**：`status()` 原本若发现 `now - startedAt > SESSION_TTL_MS` 就直接 dispose 会话（关窗 + 删临时 profile），即使此刻 `finish()` 正在 `Storage.getCookies` / `saveCookies` 也可能被提前关窗。现在过期分支若存在飞行中的 `finishing` 先等它完成再判断：保存成功则 `session` 已为 null，返回 `{active:false, phase:"saved"}`，不会重复 dispose。回归测试 +1（`yt-chrome-login.test.mjs`：saveCookies 挂起期间把时钟推过 TTL，`status()` 等到 finish 完成后返回非 active，`Browser.close` 与 `rmrf` 各只一次）。`docs:counts` 同步 host 11,804 行、11,887（含 index）、测试 633。

### Fixed (cancel during in-flight Chrome login finish — 2026-12-23)

- **宿主 `cancel()` 与进行中的 `finish()` 串行化**：自动保存（轮询检测到已登录后调用 `/yt-login/finish`）尚在 `Storage.getCookies` / `saveCookies` 时，若用户点「取消登录窗口」，原 `cancel()` 会立即 `Browser.close` 并删临时 profile，导致保存中的 CDP 读取可能失败、窗口/目录被并发关闭两次。现在 `cancel()` 若发现 `finishing` 在飞行中先 `await` 其结束，再收尾关闭窗口与清理；期间不再提前关窗。回归测试 +1（`yt-chrome-login.test.mjs`：saveCookies 延迟期间 cancel 不提前关窗、最终 Browser.close 与 rm 各只发生一次）。`docs:counts` 同步 host 11,797 行、11,880（含 index）、测试 632。

### Fixed (Chrome login client poll race — 2026-12-23)

- **客户端 Chrome 登录轮询竞态**：`settings-actions.js` 原有 QR 扫描用 `qrSessionRef` 隔离迟到响应，但 Chrome 登录没有对应会话令牌——用户点「取消登录窗口」（或重新开始）时，仍在飞行的 `GET /yt-login` 轮询若返回 `loggedIn: true`，会调用 `finishChromeLogin()` 并把 `ytLogin` 设回 active，甚至在取消后触发一次 `/yt-login/finish`。新增 `ytLoginSessionRef`（`state.js`，`useRef` 不占 useState 槽位）：`startChromeLogin` 递增令牌并带着它执行；`pollChromeLogin` / `finishChromeLogin` 在 `await` 后校验令牌，过期直接 return；`cancelChromeLogin` 先递增令牌再清 timer / 清 busy / 清 state。回归测试 +1（`client-modules.test.mjs`：取消后迟到 poll 不再发 finish、不复活 ytLogin、提示保持「已关闭」）。`client.js` 重建 367,828 字节 / 28 分片 / 6,084 行；`docs:counts` 同步 631 用例、PERFORMANCE 字节数。

### Changed (embedding index memory cache — 2026-12-23)

- **语义检索不再每次查询都重新读盘 + JSON.parse 全部向量索引**：`library/vector.js` 新增进程内 `embedCache`（文件名 → `{sig, doc}`），`sig = size:mtimeMs:ctimeMs:ino`；`listEmbeddingIndexes()`（hybrid 搜索 / 语义来源 / kbStatus / 索引统计共用）与 `loadEmbeddingIndex(id)` 都走同一缓存；`saveEmbeddingIndex` / `removeEmbeddingIndex` / `pruneOrphanEmbeddingIndexes` 成功后主动删除对应缓存项，外部文件改写由 stat 签名自动失效，上限 500 个文件防内存无界增长。新增 `clearEmbeddingIndexCache()` / `embeddingCacheStats()` 诊断导出。实测本机 3 个真实向量索引（235 chunks，约 1.3 MB）：重复读取 3.4 ms/轮 → 0.73 ms/轮；`kbStatus(probe:false)` 与 `GET /kb/search` 的磁盘读取成本随之下降。回归测试 +1（`test/host/kb-embeddings.test.mjs`：重复读取命中同对象、force 重建后读取新对象、外部改写内容被检测）。`docs:counts` 同步 host 11,790 行、11,873（含 index）、测试 630。

### Fixed (settings persist temp cleanup — 2026-12-23)

- **设置写入失败不再遗留 `.tmp`**：`settings/settings.js` 的 `persist()` 先写 `settings.json.<pid>.<ts>.<rand>.tmp` 再重试 rename；与 `atomicWrite` 同类问题——`fs.writeFile(tmp, …)` 自身抛错（磁盘满/权限）时不会清理临时文件。现在 writeFile 外层 catch 里 `fs.rm(tmp,{force:true})` 后再抛出。`docs:counts` 同步 host 11,725 行、11,808（含 index）。

### Fixed (atomicWrite temp cleanup — 2026-12-23)

- **写入失败时清理临时文件**：`library/store.js` 的 `atomicWrite()` 先写 `<file>.<pid>.<ts>.<rand>.tmp` 再 `renameWithRetry`；若 `fs.writeFile(tmp)` 自身失败（磁盘满 / 权限 / EIO），临时 `.tmp` 会留在目录里（以前只有 rename 最终失败才在 `renameWithRetry` 里清理）。现在 writeFile 失败时 `fs.rm(tmp, {force:true})` 再抛出原错误。`docs:counts` 同步 host 11,720 行、11,803（含 index）。

### Fixed (orphan embedding index pruning safety — 2026-12-23)

- **孤儿向量清理不再误删仍存在的视频**：`pruneOrphanEmbeddingIndexes()`（全量重建时运行）此前用 `store.listVideos()` 的返回结果判断视频是否还活着；但 `listVideos()` 会跳过没有 `meta.json` 的目录（崩溃/手工编辑导致），一个仍有 `library/<id>/` 目录的视频会被误判为已删除，其 `cache/embeddings/<id>.json` 被清掉。现在改为基于 `library/` 的实际目录名（外加 `safeId` 归一形式）判定存活；若 `library/` 目录读不出来（移动/瞬态 IO 失败）则直接跳过清理而不是把全部向量当孤儿。测试扩展了 无 `meta.json` 目录的场景（无 `meta.json` 的目录其索引保留，目录删掉后才清理）。`docs:counts` 同步 host 11,711 → 11,715 行、11,794 → 11,798（含 index）。

### Fixed (Chrome login temp-profile leak — 2026-12-23)

- **启动失败时清理临时 Chrome profile**：`media/chrome-login.js` 的 `start()` 在 `mkdtemp` 之后、`session` 赋值之前若 `spawn` 同步抛错（如 EACCES / 路径无效），原实现直接进 catch：没有 session 可 dispose，刚创建的 `vg-yt-login-*` 临时目录会残留在系统临时目录。现在 catch 在 `!session && dir` 时调用 `d.rmrf(dir)` 再返回 `{active:false, phase:"error"}`；后续再 `start()`/`finish()` 不残留会话。回归测试：`test/host/yt-chrome-login.test.mjs` +1（627 → 628 用例）。**另：`finish()` 并发去重**——两次并发 `POST /yt-login/finish`（或自动轮询与手动保存同时触发）原先会各跑一遍 `Storage.getCookies` → `saveCookies` → `disposeSession`（重复写凭据 / 重复 close / 重复删目录）；现在 `finishing` 共享同一个 Promise，并发调用只保存、关闭、清理一次。再 +1 回归（628 → **629** 用例 / 35 文件）；`docs:counts` 同步 host 11,684 → 11,698 行、11,767 → 11,781（含 index）。

### Fixed (embedding cache lifecycle — 2026-12-23)

- **删除视频时清理派生向量索引**：`opDelete` 原先只删 `cache/<id>/` 分块缓存，`cache/embeddings/<id>.json`（0.6.0 新增的每视频向量索引，存放在 `cache/embeddings/` 而非 `cache/<id>/`）会留成孤儿。新增 `vector.removeEmbeddingIndex(id)` 并在 `opDelete` 中调用；全量重建（`opReindex` / `ensureEmbeddings` 不带 `ids`）新增 `pruneOrphanEmbeddingIndexes()`，清掉库里已不存在视频的孤儿索引并在 `opReindex` 日志里报告 `orphansRemoved`；`ids` 过滤重建不动其它视频索引。回归测试：`test/host/cleanup.test.mjs` +1、`test/host/kb-embeddings.test.mjs` +1（625 → **627** 用例 / 35 文件）。同步 `docs:counts` 数字：host 11,642 → 11,684 行、11,725 → 11,767（含 index）、ARCHITECTURE/CONTRIBUTING 用例数 627；`docs/SECURITY.md` §4.2 删除范围补上 `cache/embeddings/<id>.json`；`docs/ARCHITECTURE.md` §9.1 记录清理规则。

### Changed (docs integrity — 2026-12-23)

- **修复被拼接损坏的文档**：`311e32b` 误把整份文档粘进自身——`docs/ARCHITECTURE.md` 曾出现两份 §1–§11（第二份缺 §9.1 且正文不出现 embeddings；第 339 行在句子中间拼进旧 H1），`docs/SECURITY.md` 的 §1–§4 重复一次（第 116 行同样在句中拼进标题），`docs/GLOSSARY.md` 的 exports 行在表格里被拼进 `| ask）。 |`、`strict` 行标题被换成 `strict⟩`。本批从损坏点前恢复：ARCHITECTURE 只保留带 §9.1 / round 1–7 条目的那份 §1–§11（699 → 约 373 行），SECURITY 只保留一份 §1–§4（330 → 约 230 行），GLOSSARY 两行改回合法表格行与 `strict` 行名；同时刷新 ARCHITECTURE §2 模块树 / 行数表（补 embeddings / vector / home / chrome-login / yt-login 等已存在模块，逐文件行数对齐 `docs:counts`）并把 GLOSSARY 的客户端分片数 25 → 28。
- **文档结构守卫**：`test/host/docs.test.mjs` 新增两条用例（共 +2 → 625）：(1) README/docs 的 ATX 标题不得重复 § 编号、不得在正文行中拼进 `# 架构（VidGlean` / `# 安全（SECURITY）` 文件标题，ARCHITECTURE 的 `## N.` 序号唯一且递增；(2) 所有 Markdown 表格行按代码 span 剥离后列数一致。两条都会在本次修复前的树上先失败，修复后通过。
- **README / SECURITY 同步「用 Chrome 登录 YouTube」**：README 顶部亮点、快速开始第 5 步与隐私段不再只写旧的 yt-dlp `--cookies-from-browser` 路径，补上临时 Chrome 窗口 + CDP 取 cookie + v20 App-Bound 说明，并明确两条路径的 cookie 处理差异；SECURITY 新增 §2.2c（临时 profile / 仅本机 CDP / finish 写 DSH 凭据库 / 15 分钟 TTL / 不回显值 / 已知边界与真实浏览器 E2E 未验证），并修正「插件从不落盘浏览器 Cookie」对登录窗口路径的旧表述。
- **数字同步**：ARCHITECTURE 头部 / 测试表 / §12 的用例数 623 → 625，CONTRIBUTING §7.1 过时的「520 条 / 31 文件」→「625 条 / 35 文件」。无版本号变更（package.json 保持 0.6.0，仍在 `[Unreleased]`）。

### Changed (UX round 7 — P2 收尾：reindex 接入共享 job + 全局写锁，任务历史/清除，侧栏↔KB 筛选联动，2026-12-23)

- **P2-2 reindex 可取消 + 全局写锁**：`host/runtime/jobs.js` 的 `jobConflict` 增加 reindex 全局独占判定——把 `reindex` 加入 `WRITE_ACTIONS`，运行中的 reindex 阻塞任何其它写任务（不论 id/url）与另一个 reindex，任何运行中的写任务也阻塞 reindex；只读 `ask-all` 不受影响。`views-kb.js` 的 `runReindex` 不再自轮询，改调 `StudyApp.runJob('reindex', {force:true}, t('kb.reindexing'))`：进度/日志走共享 `busy/activeJobId/jobProgress/logs`，KB data pane 显示 `progressBlock`（`progress.phase.reindex` 本地化）+ 日志 + 「取消任务」（`POST /jobs/cancel`）；取消不算错误、不显示完成；完成后 `loadStatus()` 并显示 `kb.reindexDone`。`ASK_ALL_BUSY_KEYS` 增加 `reindex: 'progress.phase.reindex'`，恢复中的 reindex 也正确本地化。
- **P2-3 任务历史 + 清除**：`state.js` 新增 4 个 useState 槽位（`jobHistory/jobHistoryBusy/jobHistoryMsg/jobHistoryErr`，**52 → 56**）；`loadJobHistory()` → `GET /jobs?list=1`，`clearJobHistory()` → 页内 `confirmDialog` → `POST /jobs/clear`（只清已结束，运行中保留）。打开 progress tab 时 `useEffect([tab])` 刷新，`runJob` 结束与孤儿 job 结束时也刷新。`viewProgress` 下方新增 `jobHistoryList`：action 标签 / 状态徽标 / 开始时间 / 目标摘要 / 错误 / 可折叠日志（`<details>` + `.vg-log`）；`.vg-job*` 样式。i18n 新增 `jobs.*` 27 + `progress.phase.reindex` 1 = 28 key（596 → 624）。
- **P2-12 侧栏与 KB 筛选联动**：`StudyApp` 派生 `kbFilters = {platform: activeFilter, tag: libTag, collection: libCollection}` 与 `setKbFilter`（写回 `setLibFilter/setLibTag/setLibCollection`）传给 `KbApp`；`KbApp` 的 `filters` 来自 props（本地 `filtersLocal` 仅作独立兜底），KB 平台 chip / 标签 / 合辑选择即写侧栏 state，侧栏改筛选 KB 的 chips/selects 同步；`videoActions.runKbSearch` 的 `GET /search` 增加 `platform`（来自 `libFilter`，`all` 不传）并保留 `tag` / `collection`。
- **测试**：新增 host 2 例（reindex 全局锁：与写任务/另一个 reindex 互斥、ask-all 不受影响；运行中的写任务阻塞 reindex）；新增 client 5 例（reindex 走共享 job + 进度 + 取消、progress phaseKey 中英、任务历史刷新/确认清除、KB→侧栏筛选写入 + KB 搜索带筛选、侧栏搜索带 platform/tag/collection）。`state slot map` 52 → 56；616 → 623 用例（35 文件）。计数：28 客户端分片 / 6,067 client 行（最大 449 = styles.js）/ 624 i18n keys（zh=en）/ `client.js` 366,559 字节（~358 KB）/ 60 host modules / 11,642 host 行 + index 83 = 11,725。

### Changed (UX round 6 — KB 全库问答 job 化 + 筛选 + 删旧全库提问浮层，2026-12-23)

- **KB 全库问答走可取消 job**：`views-kb.js` 的 `runAsk` 不再同步 `POST /ask-all`，改为 `POST /jobs {action:"ask-all", question, ...filters}` + 每 1.2 s `GET /job?id=` 轮询；running 时显示 `progressBlock(askProgress)`（`progress.phase.ask`）、日志（`role=log`）与「取消任务」按钮（`POST /jobs/cancel {id}`，取消不算错误、不弹失败横幅），done 后渲染 `result`（答案 / 引用 / 来源 / 检索方式）。`askRef` 同步锁防同 tick 重复提交；空问题与 IME Enter 不提交；`JOB_CONFLICT` 等错误码仍走 `errorText` → EN 本地化。挂载时 `GET /jobs?list=1` 接回的 ask-all 完成后写 `kbAskSeedRef` 并 `setTab('kb')`，`KbApp` 首次挂载消费 seed 直接展示答案（不再写已删除的 `askAll*` state）。
- **KB 搜索与问答接 platform / tag / collection 筛选（P1-2）**：`kbFilterBar`（新增于 `views-kb-parts.js`）渲染平台分段按钮（全部 / B 站 / YouTube / 其他站点，按 `library` 派生）+ 标签 / 合辑 `<select>`；`runSearch` 把 `platform/tag/collection` 拼进 `GET /kb/search` 查询串，`runAsk` 把它们作为 `ask-all` job 参数传入（host 的 `hybridSearch` 与 `opAskAll` 已支持）；检索与问答共用同一组筛选状态（`KbApp` 自管，不占 state.js 槽位）。i18n 新增 `kb.filter.*` 5 key（zh/en 同步），并清掉 5 个孤儿 key（`kb.panelLabel` / `kb.reindexRunning` / `kb.ask.title` / `kb.ask.noMatch` / `kb.data.title`）与 `askAll.*` 10 key。
- **删除侧栏旧「全库提问」浮层（P1-3）**：`app-shell.js` 删 `.vg-askall-btn` 与 `askAllPanel` 整段；`state.js` 删 `askAllOpen/askAllQ/askAllResult/askAllBusy` 4 个 useState 槽位（56 → **52**）并改由 `kbAskSeedRef`（`useRef`）把接回的答案交给 KB；`styles.js` 删 11 条 `.vg-askall*` 规则，新增筛选 / 进度块样式。全库问答现在只有 **知识库 → 全库问答** 一个入口。
- **文档漂移修正（P1-4）**：README 不再写 tiny/large-v3「面板未列出」；README/ARCHITECTURE/PERFORMANCE 把「向量 embedding 未做 / 不是向量 RAG」改为已落地（`cache/embeddings` + hybrid 检索），仅保留「真倒排 posting list 未做」；README 的「跨视频问答」入口段改指知识库 tab；TROUBLESHOOTING 的 5 个 ASR 模型说明同步为面板全列。
- **测试**：`state slot map` 56 → 52；删除 3 个旧侧栏 ask-all 用例，改写为 4 个 KB ask job 用例（提交/轮询/进度/取消、jobs/cancel + 取消无错误横幅、空问题/IME/busy 防重、EN JOB_CONFLICT）；`createKbHarness` 默认 fetch 支持 ask-all job；`KB ask`/内联引用用例改走 job；新增 2 例（筛选 → kb/search 与 ask-all 参数、ask-all 孤儿任务接回后切 KB 并显示答案）→ 616 用例（35 文件）。计数：28 客户端分片 / 5,880 client 行 / 596 i18n keys（zh=en）/ `client.js` 352,858 字节（~344 KB）；client 分片最大 441 行（`i18n-zh.js`），docs 范围 10–441。

### Changed (UX round 5 — 知识库收归观笺单入口，2026-12-23)

- **入口纠正**：知识库本来就是同一 `dsh-vidglean` 包 / 同一个 client plugin 的代码，但 round 3 把它注册成了第二侧栏入口 `dsh-vidglean-kb`（order 31）、第二个 keyed main panel、以及 `conversation.view` 会话 tab，并让 `plugin.inject` 依赖 `layout`（`ctx.layout.selectPanel` 跨 panel 跳转）——看起来像「独立插件」，属于设计错误。现在**只保留一个侧栏入口「观笺」与一个 `main` key（`dsh-vidglean`）**：知识库是 `StudyApp` 里 `tab === 'kb'` 的条件视图；`register` 5 → 2、`plugin.inject` 3 → 2（`slots,locale`）。
- **同一 App 内导航**：`state.js` 新增 `kbReturnRef`（`useRef`，useState 仍 56 槽）与 `goKb()`（记住来处 study tab、关闭旧的全库问答浮层、`setTab('kb')`）；`study-app.js` 新增 `openKbHit(hit)`：检索命中 / 引用 / 内联 chip 不再走 `kbHandoff` + `selectPanel`，而是在同一个 `StudyApp` 里 `openVideo(id)` → 按 hit.kind 切 study tab（transcript/cards/quiz/notes/overview/summary）→ `setSeek({id,sec})`；`KbApp` 改吃 `props.onOpenHit` / `props.openStudy` / `props.canGoStudy`；「← 返回视频学习」回到进入前 tab（`kbReturnRef`），从知识库进设置再返回落 `overview`。KB 视图下不渲染 study tabs / 播放器 / study tabpanel ARIA（外层 `vg-content-kb` 去 padding），首页 + 顶栏各一个入口按钮（复用现有 `kb.open` / `kb.subtitle`，不新增 i18n key）。
- **代码清理**：`panel-apply.js` 删 `KbIcon` / 第二 sidebar / 第二 main / `conversation.view` / `layout` 注入；`bundle-header.js` 删 `kbHandoff` / `kbRequestOpen` / `openKbPanel` / `openStudyPanel`；`state.js` 删 mount 时 handoff 消费；`styles.js` 增加 `.vg-content-kb` / `.vg-content-kb>.vg-kb` / `.vg-kb-enter` 三条规则。
- **测试**：`createKbHarness` 改为基于 `createAppHarness` 的整 App harness（共享 56 槽 state + KbApp 自己的 23 个 hook；`createHooksHarness` 增加 `childCursor` / `componentStart` / `seek`），KB 测试断言从 `kb.selected`（selectPanel）改为同 App 的 `tab` / `current.meta.id` / `seek`；loader 契约 / legacy ctx / 原「第二入口」契约测试改为单入口断言；新增 2 例集成用例（首页+顶栏入口、返回来处 study tab；从 KB 进设置返回 overview）。用例 611 → **613**；client 行 5,942 → **5,868**（删的多于加）；`client.js` 354,943 → **352,731** 字节（~344 KB）；其余计数不变（28 分片 / 60 host modules / 11,631 host lines / 35 routes / 606 i18n keys）。

### Changed (UX round 4 — 知识库页面视觉打磨，2026-12-23)

- **视觉层**：`styles.js` 的 `.vg-kb*` 整块重写（仍只用 `--dsw-alias-*` token / `color-mix`，hex 4 / rgba 3 不超限）：顶部渐变 hero + 4px 强调色带 + 46px 渐变品牌徽标 + 状态胶囊 + 模型/探测信息；5 个统计瓦片全部带 inline SVG 图标（`kbIcon`），数字用 22px tabular-nums，右侧「向量覆盖率」进度条与百分比；tab 改为分段 pill 导航（icon + 文字 + 选中投影）；搜索框加放大镜图标与 focus ring；空态改为渐变虚线卡 + 44px 图标 + 可点击示例问题；命中卡加序号、左侧 kind chip 色彩区分、时钟 chip、分数条、右侧主按钮；数据页的路径改为代码 chip 行、pipeline 改为圆点序号列表、表格加表头底色/圆角/待重建行高亮、设置表单加 gutter；问答结果改为分区卡片（AI 回答徽标 + 语义/模型 + 正文 + 引用 + 依据片段）。
- **交互修复**：① 「← 返回视频学习」不再是 `← ←`（移除 JS 里重复前缀）；② pipeline 不再渲染 `1. 1. 把…`（`<ol>` 序号改为 CSS 圆点编号，i18n 文案去掉自带序号）；③ 全库问答把 `[#n mm:ss]` 内联引用渲染为可点击 chip（点击打开视频并跳到引用片段）；④ KB 三个 tab 改用 `tabButtonProps('kb', …)`，支持 ←/→/Home/End 与 roving tabindex；⑤ 修复 `.vg-kb` 为 flex 列容器时子项默认 shrink 导致内容被裁切/重叠的问题（`.vg-kb>*{flex-shrink:0}`）。
- **i18n**：新增 `kb.cover.label` / `kb.status.reindexNeeded` / `kb.ask.ai` / `kb.ask.sampleTitle` / `kb.ask.sample1..3` / `kb.data.pathHint` 共 8 个 key（598 → **606**），并把 `kb.data.pipeline1..4` 去掉自带的序号前缀。
- **测试**：新增 3 例 client 用例（hero 状态/覆盖率进度条/5 个统计图标/tab ARIA + ArrowRight 切换、内联引用 chip 渲染与跳转、待重建行高亮 / 路径 `<code>` / pipeline 单编号）；608 → **611**。新增分片 `views-kb-parts.js`（`CLIENT_ORDER` 同步），client 分片 27 → **28**、client 行 5,728 → **5,942**，`client.js` 354,943 字节（~347 KB）；其余计数不变（60 host modules / 11,631 host lines / 35 test files / 35 routes）。

### Added (UX round 3 — 真正的 embedding / RAG 知识库，2026-12-23)

- **知识库从「首页聚合」升级为独立 Tab 页面**：client 在 `sidebar.panellist` 新增第二个入口 `dsh-vidglean-kb`（order 31），在 `main` 新增第二个 keyed panel `dsh-vidglean-kb`（`KbPage` → `KbApp`），并在 `conversation.view` 注册同名会话 tab（order 90）；学习页顶栏「◈ 知识库 →」按钮 + `ctx.layout.selectPanel` 双向切换（`plugin.inject` 新增 `'layout'`）。原「知识库首页」更名为「学习首页」（`home.title` / `home.open`）。知识库页面有三个 tab：**检索**（query + 混合/语义/关键词模式 + 命中卡片：kind、标题、时间、正文、语义/关键词分 → 打开视频并跳秒）、**全库问答**（`POST /ask-all`，带引用/来源/检索方式）、**索引与数据**（存储路径、pipeline 说明、逐视频覆盖表、embedding 设置保存、重建向量索引 job 轮询）。
- **真正的 embedding 检索（Ollama）**：新增 `src/host/ai/embeddings.js`（`embedTexts` 批量调用 `POST /api/embed`，默认 `qwen3-embedding:0.6b` / `http://127.0.0.1:11434`，超时/取消/`EMBED_UNAVAILABLE`，`probeEmbedding`、base64 Float32 向量编码、cosine）。`src/host/library/vector.js`：`buildChunks`（transcript ~420 字窗口 + notes/concept/card/quiz/summary/meta，deterministic ids + content hash）、`ensureEmbeddings`（增量：只嵌入 hash/model 变化的 chunk，`force`、`ids`、`AbortSignal`；写 `cache/embeddings/<id>.json`）、`hybridSearch`（BM25-lite chunk 检索 + cosine，hybrid = cosine + 0.08×归一化 BM25，纯关键词 hit 以 0.2×BM25 追加；Ollama 不可用自动降级 `degraded:true`）、`retrieveSemanticSources`（跨视频问答的语义来源，保持原 source 形状）、`kbStatus`。
- **新设置**（schema 3）：`embedding:{provider:'ollama'|'off', baseUrl, model}` ↔ 扁平 `embeddingProvider` / `embeddingBaseUrl` / `embeddingModel`（`DEFAULT_SETTINGS` 默认 ollama；`HTTP_WRITABLE_SETTINGS`、`normalizeSettings`、`toV3`/`toLegacyV2`、`validateSettingsPatch`、`GET /status`、`POST /settings` 白名单同步）。`embeddingConfig()` 对没有字段的旧 settings/测试对象视为 off → 不触网、行为与之前一致。
- **新路由 / job**：`GET /kb/status`、`GET /kb/search?q=&mode=auto|semantic|keyword&limit=&platform=&tag=&collection=`（缺 q → 400），路由 33 → **35**；`JOB_HANDLERS.reindex` → `ops.opReindex`（`POST /jobs {action:'reindex', force?}`，可取消、带 progress，不参与冲突锁、不写 exports 快照）。`opAskAll` / `retrieveCrossSources` 在 `embeddingProvider==='ollama'` 时语义优先，失败/无命中自动回到原 BM25 路径（原返回形状不变；语义成功额外带 `retrieval:{mode:'semantic',model}`），回退写日志。
- **测试**：新增 `test/host/kb-embeddings.test.mjs`（23 例：分块、向量编解码/cosine、批量/错误/abort、探测、增量+force+换模型、混合检索排序/过滤/降级、状态、kb 路由、语义 ask-all 与回退、opReindex）；`test/client/client-modules.test.mjs` 新增 8 例 KB 页面用例（注册契约、hero/统计/状态、检索与跳转、模式切换/空结果、全库问答、数据面板含路径/表格/设置保存/重建索引、英文界面），并更新 harness 以按 key 区分两个 `main`、loader 契约（inject 3 项、5 个 register、i18n label 3 个）。i18n 新增 `kb.*` 105 个 key → **598**；state 槽位仍 56。
- **文档**：ARCHITECTURE 新增 §9.1「Embedding 检索」+ §8 数据布局 `cache/embeddings/` + §10 客户端知识库页说明；计数 60 host modules / 11,631 host lines / 27 client fragments / 5,728 client lines / 35 test files / 608 tests / 35 routes / 598 i18n keys（README/CONTRIBUTING/ARCHITECTURE 同步）。

### Changed (UX round 2 — 2026-12-23)

- **YouTube：新增「用 Chrome 登录 YouTube」（独立临时 Chrome 窗口 + CDP）**：新版 Chrome/Edge 的 YouTube Cookie 是 **v20 App-Bound 加密**，yt-dlp `--cookies-from-browser` 会报 `Failed to decrypt with DPAPI`（实测 Chrome 158 / Edge 159，Chrome 351 条 cookie 全为 v20，其中 YouTube 24 条）；这不是「浏览器没退出」。
  - host：`media/chrome-login.js`（`findChrome`、`toNetscapeCookies`、`summarizeCookies`、`createChromeLogin`）与 `http/routes/yt-login.js`；新增 4 条路由 `POST /yt-login`、`GET /yt-login`、`POST /yt-login/finish`、`POST /yt-login/cancel`（29 → **33**）。只为插件自己 spawn 的临时 profile 开 CDP；用 `Storage.getCookies` 读 cookie → Netscape cookies.txt → `settingsStore.setYoutubeCookies`；从不解密/读取用户真实浏览器 profile，日志与 HTTP 响应只回 cookie 数量与登录态，不回显 cookie 值；15 分钟 TTL，`finish`/`cancel` 关闭窗口并删临时目录。
  - client：设置 → YouTube 顶部新增「🔐 用 Chrome 登录 YouTube」卡片（开始 / 取消登录窗口 / 轮询状态 / 已登录自动保存并 `loadStatus/loadAccount`）；新增 3 个 state 槽位 `ytLogin` / `ytLoginMsg` / `ytLoginBusy`（53 → **56**）；i18n 新增 13 个 `yt.chromeLogin*` key（479 → **492**）。
  - 文案纠正：`yt.whyNoQr` / `yt.browserHint` / `error.code.cookieDecrypt` 与 host `friendlyError` 的 DPAPI 文案改为如实说明 v20 限制并引导用 Chrome 登录窗口或 cookies.txt；旧的浏览器 select 仍保留（旧版 Chrome / Firefox 可用）。
  - 知识库：概念来源按钮带时间戳，点击打开视频并 `setSeek({id,sec})` 跳到对应进度；`setReviewState` 成功后调用 `loadHome()` 刷新首页统计（之前标「已复习」后首页数字不变）。
  - 视觉：`styles.js` 末尾新增视觉层（顶部渐变标题栏、胶囊状态、分层卡片、首页 hero + 6 统计瓦片带图标、两栏「今日复习 / 概念索引」、最近学习网格、概念 churn、播放器圆角阴影、设置卡片等；仍只用 `--dsw-alias-*` token，hex 4 / rgba 3 不超限）；`views-home.js` 重排（`svg-stat-ico`、`vg-home-hero`、`vg-home-cols`、`vg-recent-grid`、`vg-concept-list`、`vg-queue-idx` 等）。
  - 测试：新增 `test/host/yt-chrome-login.test.mjs`（7 用例，注入 fake spawn/CDP）与 3 个 client 用例（Chrome 登录流程、概念跳转 seek、复习后刷新首页）；文档计数更新（57 host modules / 10,688 host lines / 25 client fragments / 5,043 client lines / 34 test files / 577 tests / 33 routes / 492 i18n keys；state 56 槽位）。

- **知识库首页（默认视图）+ 站内播放器 + YouTube 浏览器登录（UX 三点反馈）**：
  - **host**：`library/home.js` 的 `buildKnowledgeHome()/knowledgeHome({now})`（只读聚合 stats / 今日复习 queue / 跨视频概念 concepts / recent；queue 只收有闪卡或自测的视频，静态排序非 SM-2，`reason:new|due|stale`）；`GET /knowledge-home`；`GET /media?id=&kind=video|audio`（单段 `Range` 200/206/416，`Content-Range`/`Accept-Ranges`，词法 + realpath 双检只允许 `library/<id>/` 内文件，流式 `createReadStream`，abort 销毁）；路由 27 → **29**。`settings.youtubeBrowser`（空/chrome/edge/firefox/brave/chromium/opera/vivaldi，schema3/2 归一化，`POST /settings` 白名单+校验）；`youtubeCookieSource(settings, secrets)`（cookies 文件优先，否则 browser）；`netArgs` 在无 cookies 文件时加 `--cookies-from-browser <browser>`；`/yt-test` 支持 `{browser}` 并返回 `{ok, proxy, browser, mode, ms, title}`；`/status` 与 `/account` 的 youtube 带 `browser`；新增错误码 `YOUTUBE_COOKIE_DB_LOCKED` / `YOUTUBE_COOKIE_DECRYPT` / `YOUTUBE_COOKIE_DB_MISSING`（并改写 `YOUTUBE_BOT` / `YOUTUBE_PRIVATE` / `YOUTUBE_MEMBERS` 文案引导先试浏览器读取）；未配置 cookies 的状态标题改「未登录（多数公开视频可学）」。
  - **client**：`views-home.js`（`viewHome`：6 个统计瓦片、今日复习清单含原因徽标与「去复习」直达 cards/quiz、概念索引默认 12 条可 `aria-expanded` 展开全部并显示「跨 N 个视频」、最近更新；空库/旧 host 容错）；`views-player.js`（`playerBar`：`meta.files.mp4/video` → `<video>`、仅 audio → `<audio>`，`src=api/vidglean/media?id=&kind=`，`controls`）；`openAt(meta,sec)` 在站内播放器挂载同一视频时改为 `activePlayer.seek(sec)`（state.js 注册 + `seek` state + `useEffect` 写 `currentTime` 并 `play()`），无本地媒体仍 `window.open`；资料库标题行「知识库首页」按钮（`openHome`）与 `openFromHome(id, tab)`；`loadHome()` 随 `refreshLibrary()` 刷新；新增 state 槽位 `home` / `seek` / `homeAll`（50 → **53**）；设置 → YouTube 新增浏览器 select（`vg-yt-browser`）+「读取该浏览器并测试」按钮 +「多数公开视频不用登录也能学」提示，`testYoutube` 传 `browser`、`ownYoutubeSave` 保存 `youtubeBrowser`；`loadStatus` 同步 `youtubeBrowser`（draft dirty 保护）；`HOST_ERROR_KEYS` 增加 6 个 YouTube 错误码；顶部 YouTube pill 未配置改「免登录可学 / works without login」；i18n 439 → **479** key（`home.*` / `player.*` / `yt.*` 4 个 / `error.code.*` 6 个，新 key 以紧凑行写入两字典以守住 450 行分片预算）。
  - **tests/docs**：`test/host/home.test.mjs` 10 例、`test/host/media-route.test.mjs` 12 例；`test/client/client-modules.test.mjs` +5 例（首页渲染与交互、空/缺省容错、播放器 video/audio/无媒体、YouTube 浏览器 select/yt-test/save、loadStatus 同步）+ A11 时间戳测试改为站内 seek 语义（无本地媒体回退 window.open）；docs-counts 的 i18n key 正则改为非行首锚定以统计紧凑行；ARCHITECTURE/README/CONTRIBUTING/SECURITY/PERFORMANCE/GLOSSARY 与 `testCount`/`clientFragments`/`i18nKeys` 等数字同步。

- **跨视频问答进 job / 可取消 / 有进度与日志**：`JOB_HANDLERS['ask-all'] = opAskAll` → `POST /jobs {action:"ask-all", question, topK?, perVideo?, platform?, tag?, collection?}` 是正式 job：`GET /job` 返回 `{text, citations, sources, retrieved}`、`logs`、`progress`；`POST /jobs/cancel` 可取消（`retrieveCrossSources` 的候选循环与 LLM 调用都会检查 AbortSignal）；检索阶段 `setProgress({mode:'measured', current, total, phaseKey:'progress.phase.ask'})`、回答阶段 indeterminate；只读、不进 `WRITE_ACTIONS`（不参与 `JOB_CONFLICT`）、不写 exports 快照、不自动续跑（`interrupted`）。`opAskAll` 新增 `setProgress` 与 `signal` 透传。同步 `POST /ask-all` 保留兼容，并绑定请求断开（`res close`/`req aborted` → AbortController → opAskAll）；tool schema 新增 `perVideo`（默认 4，1–8）并传入 `ask` 无 id / `ask-all` 两条路径。
- **client 跨视频问答入口**：资料库侧栏（搜索/筛选区下方）「💬 全库提问」按钮（`aria-expanded`）→ 侧栏底部展开 `askAllPanel`：输入「向整个资料库提问...」→「提问」→ `POST /jobs {action:'ask-all', question}`（`runJob/pollJob`，可取消、有进度与日志）；结果留在面板：答案文本（纯文本）+「依据片段（N）」（`[#编号 mm:ss] 标题` 按钮，点击 `openVideo(id)`；仅当 source 带 `url` 时才同时 `openAt(url,t)`）+「来源视频（N）」（标题/平台/时长 → `openVideo`）。无选中视频时也可用。
- **client 刷新后接回 job**：挂载时 `apiGet('jobs?list=1')` 取最近 `running` 的 job，用 `pollJob` 接回（`setBusy(label)` / `activeJobId` / logs / progress 共享，完成后 `refreshLibrary`）；`interrupted` 的 job 给一次 `jobs.interrupted` 提示（`jobNoticeRef` 去重）。
- **client 小项**：删掉最后一条 generic 视频后 `libFilter='generic'` 派生回退「全部」（aria-selected / tabpanel 同步，不清 state）；EN 界面按 host `code` 映射 `error.code.*`（JOB_CONFLICT / META_LOCK_TIMEOUT / BAD_SETTING / BODY_TOO_LARGE / JOB_INTERRUPTED / NO_LLM / NO_MODEL，无 code 回退 host message）；ASR 模型选项与 host 对齐（`tiny` / `base` / `small` / `medium` / `large-v3`，未知值回显）；i18n 421 → **439** key（+18：`askAll.*` 10、`error.code.*` 7、`jobs.interrupted` 1）。
- **docs 防漂移守门**：`scripts/docs-counts.mjs` 导出 `collectDocsCounts()`（`--json` 仍可用；新增 `i18nKeys`/`i18nKeysEn`/`i18nKeysMatch`，从 `src/client/lib/i18n-{zh,en}.js` 统计）；`test/host/docs.test.mjs` 新增：文档头版本带断言（README/docs 中 `适用于…`/`以…为准`/`当前最新`/`当前…x 主线` 必须与 `package.json` 同 band，`0.4.x`/`0.5.x` 等旧版本带失败，CHANGELOG 历史豁免）、ARCHITECTURE 关键数字与 `collectDocsCounts()` 动态对齐（host 模块 / 行数、index.js 行数、client 分片 / 行数 / 范围、测试文件 / 用例、路由数、i18n key 数，均不硬编码）、README 必须有 `ask-all`/`topK` 与 3 个 meta-lock 环境变量、CONTRIBUTING 必须点名 `test/host/` 下每个测试文件。

- **job 进程归属（ownerPid）**：`jobRecord` 写 `ownerPid`（startJob = `process.pid`，resume 时改为本进程）；`recoverJobs` 遇到 `ownerPid` 为**别的仍存活 pid** 的 running 记录直接跳过（不续跑、不标 interrupted、不写盘）——第二个 host 不再把第一个仍在跑的 job 当崩溃重跑；ownerPid 缺失 / 本进程 pid / 已死 pid 仍走原逻辑。
- **tool 路径接 jobConflict**：`vidglean` tool 的 summary/notes/cards/quiz/ask（单视频）/export/delete/learn/ingest 调用前先 `jobConflict`，与面板 job 冲突时返回中文提示、不调 op；`ask-all` / 无 id 的 ask 不检查。
- **跨视频问答 source.url + 时间跳**：`retrieveCrossSources` / `opAskAll` 的 sources 带 `meta.url`；client 依据片段点击除 `openVideo(id)` 外，有 url 时 `openAt(url, t)` 直接跳到原片时间。
- **search-index.json 跨进程写锁**：`cache/search-index.lock`（wx + `{pid,ts,token}`；stale=死 pid/自身/30s/坏锁按 mtime；≤2s 有限等待；锁被占满则跳过本次写并 `searchSavePending` 下次补写）；env `VIDGLEAN_SEARCH_LOCK_{WAIT,RETRY,STALE}_MS`。
- **`/storage` 新增 `search: searchCacheStats()`**（只读统计 size/builds/loads/saves）；**`/storage/clean`** 新增清 `audio.wav` / `.asr.json` 崩溃遗留（`asrLeftoversRemoved`），并在每个 `fs.rm` 前重查 `hasRunningJobs()`（TOCTOU 收窄）；`cleanExportSnapshots` 正则去掉从不写快照的 `export|ask`。
- **a11y 去嵌套交互**：闪卡外层不再是 `role=button`——改原生 `<button class="vg-flash-toggle" aria-expanded aria-controls>`，答案区/时间戳按钮为兄弟；资料库行不再 `role=button`——新增 `<button class="vg-lib-open">` 承载标题+元信息（tag chips 为兄弟，点空白仍可打开）；focus ring 迁到 `.vg-flash-toggle` / `.vg-lib-open`。

### Changed

- **发版节奏改慢**：不再每轮收尾就 bump / 打 tag / 建 Release；日常改动先记在本 `[Unreleased]` 段，只有有意义的里程碑且用户确认后才发版（见 [docs/PUBLISHING.md](docs/PUBLISHING.md) §1「发版节奏」）。已发布 tag 保留不动。
- **cross-video 文档**：README 工具表补 `ask-all` 行与 `topK`/`perVideo`/筛选说明、环境变量补 `VIDGLEAN_META_LOCK_{WAIT,RETRY,STALE}_MS`；ARCH 补 `ask-all` 工具表 / 两条 HTTP 入口 / job 契约 / `perVideo` / `progress.phase.ask`；CONTRIBUTING 宿主测试表补 0.6.0 新测试面（`ask-all`、`search-index`、`transcode`、`meta-lock`、`json`、`docs` 等全部 30 个 host 测试文件）。
- **genericProxy / params.platform 口径**：`/status env.youtube` 增 `genericProxy`（`settings.genericProxy` 为空则回退已解析的 YouTube/自动代理）、`genericProxyConfigured`、`genericMaxHeight`（默认 720）；`POST /yt-test` 传 `platform:'generic'` 时按 `genericProxy → youtubeProxy → 自动探测` 选代理（显式 `body.proxy` 优先）；`opIngest`/`ingestSiteSettings` 以 `getAdapter(input)` 的真实适配器为准，`params.platform` 只在识别失败时兜底，YouTube cookies 只按 `needsYoutubeCookies(input)` 给。

### Changed

- **job 续跑/owner 文档与测试**：ARCH/CHANGELOG 记录 ownerPid 规则；测试 520 → **534**（jobs +4、tools +2、ask-all +1、search-index +3、routes-coverage +3、client +1 等）；docs-counts host 9,740+83=9,823 / client 4,444（10–442）/ i18n 439 / routes 27。README 测试数、ARCH 行数与模块表同步。

### Fixed

- **`/cover` SSRF**：之前对任意 `platform !== 'bilibili'` 且无本地封面时直接服务端 fetch 任意 `meta.cover`（无超时/字节上限/类型校验，恶意知识包可打 127.0.0.1/内网）。现在本地 `library/<id>/cover.webp` 任意平台优先返回；远程只允许 `platform === 'bilibili'` 且 host 在白名单内（`hdslb.com` / `biliimg.com` / `bilibili.com` 及其子域，`isBilibiliCoverHost`），否则 404 不 fetch；`fetchRemoteCover` 加 8 s 总超时、`redirect:'error'`、`Content-Length` 预检 + 5 MiB 流式上限、`image/*` content-type 白名单；失败 502。
- **知识包导入绕过 meta 锁 + 与运行中 job 竞态**：`importKnowledgePack` 的「读本地 meta → 合并 → 写产物 → meta.json」整个 RMW 移入 `store.withMetaLock(id)`（新 id 先 mkdir 再锁、锁内重读 localMeta、等待期间被并发导入且 `!overwrite` 则 skipped）；新导入视频 `status='new'` 且 `transcriptSource=null`/`transcriptChars=0`，overwrite 保留本地 `status`（无 status 时按本地 transcriptSource 推断）；`POST /knowledge-pack-import` 传 `isBusy: id => Boolean(findRunningJobFor(id))`，busy 条目进 `errors`（HTTP 仍 200 ok:true，不写盘）；`appendChat` 也改走 `withMetaLock`。
- **空/损坏的 `.meta.lock` 永久自旋**：`store.js` 的锁循环在解析失败（`rec=null`）时 `sameLock` 恒 false，跳过 deadline 检查 → 该视频的 meta 写永久卡死。现在无 pid/无 token 的坏锁按 mtime 判 stale 删除；写锁内容失败会删掉零字节锁；补 3 种坏锁 + 未过期坏锁超时回归。
- **搜索索引冷启动竞态**：两个并发 `searchLibrary` 冷启动会各自重建全量索引（builds 翻倍、旧快照可能回写）。`searchIndexLoaded` 改为读盘真正完成后再置 true；补并发冷启动测试（builds 不增、loads 各一次）。
- **`doLearn` 失败/取消后卡在隐藏 progress tab**：已有 current 时失败只回退 overview 的条件限定 `!current`，导致 9 个 tab 只有隐藏的 progress 被选中。现在失败/取消时只要无 job 接管就回 overview；补 client 回归。
- 文档纠偏：`docs/PUBLISHING.md` 去掉对 bumpp 12.3.0 的成功描述（0.6.0 尝试后已回退到 10.4.1）、CI 9 job → 7 job；`docs/ARCHITECTURE.md` §12 同样标注 bumpp 12 回退；`test/host/release.test.mjs` 断言文案回到 bumpp 10。

## [0.6.0] - 2026-12-22

「遗留清账」：上一轮回复里列出的「未做」项逐条实现或给出真实结论。**无 Breaking API 变化**（新增 action/路由/设置字段均为向后兼容）。

### Added

- **持久搜索索引**：`cache/search-index.json`（`{schema, version, savedAt, encoding: gzip+base64, data}`；entry 含 name/签名/meta/全文/token 数组）。冷启动只读一次；按 6 个文件的 `size+mtimeMs+ctimeMs+ino` 签名逐条失效（未变不重建）；删除视频 prune；损坏/版本不符/坏 gzip 安全回退重建；`store.atomicWrite` 串行写盘；`searchCacheStats()` 增 `loads/saves`；`forgetSearchVideo(id)` 由 `opDelete` 调用。
- **跨视频问答**：`vidglean(action="ask")` **不带 id/url** 时自动走全库；`action="ask-all"` 别名；HTTP `POST /ask-all`（router 已注册）。`searchLibraryScored`（IDF 加权）→ topK 来源视频（默认 4，每视频 ≤4 段，上下文 ≤12000 字）→ `retrieveCrossSources`/`buildCrossPrompt`/`parseCrossCitations`：只认已检索来源且落在已检索段内的 `[#编号 mm:ss]` 引用，未知编号/裸时间戳丢弃；无匹配时直接返回、不调用 LLM。`topK` 新参数。
- **多进程 meta 写锁**：`withMetaLock` 在进程内队列外加 `library/<id>/.meta.lock`（`fs.open("wx")`，写 `{pid,ts,token}`）；轮询 25ms/最长 10s（超时 `META_LOCK_TIMEOUT`）；死 pid / >30s / 本进程遗留 pid 视为 stale 并清理（重读 token 防误删）；finally 释放（token 校验 + EPERM 重试）；env `VIDGLEAN_META_LOCK_{WAIT,RETRY,STALE}_MS` 可调；未知视频不建目录/锁。
- **job 重启自动续跑**：`AUTO_RESUME_ACTIONS = summary/notes/cards/quiz/export`；`recoverJobs({resume,dispatch})` / `resumeJobs({dispatch})` 原 id 续跑并追加「重启后自动恢复」；`ask`（appendChat 非幂等）/`ingest`/`learn`/`delete` 仍保持 `interrupted`；`index.js` boot 在 `ensureMigrated` 后调用 `resumeJobs`；`routes/jobs.js` 抽出 `jobExecutor`/`createResumeDispatch` 共用执行路径（含 exports 快照），LLM 服务注入最多等 8s。
- **B 站 durl 多段拼接**：`pickDurl` 返回全部 `parts`（顶层 `url`/`backupUrls` 仍首段兼容；`size`/`length` 为总和）；任一段无可用地址 → `NO_DURL`（不静默跳段）。`ingest-bili` 逐段下载到 `.durl-parts/part{i}.m4s`，`concatDurlParts` 用 ffmpeg concat demuxer（`-c copy`）→ `store.renameWithRetry` 落音频/视频；`buildConcatList` 正斜杠 + 单引号转义；list/段/merged 在 finally 清理；失败（ffmpeg 缺失/非零/无输出）→ `StudyError("DURL_CONCAT")` 不留不完整文件；abort 透传。
- **per-site 网络设置**：settings schema 3 新增 `genericProxy` / `genericMaxHeight`（文档 `generic.{proxy,maxHeight}`）；`validateSettingsPatch` 校验；`/status` 与 `POST /settings` 返回；`ops.ingestSiteSettings(settings, platform, input)`：generic 用 `genericProxy`（空则回退 YouTube/自动探测）与 `genericMaxHeight`，YouTube/B 站沿用 youtube 设置；客户端 YouTube 设置页新增「其他站点（generic / yt-dlp）」区（`vg-generic-proxy` / `vg-generic-maxheight`，同一保存按钮）。
- **a11y 专项**：共用 `tabButtonProps`/`tabKeyDown`（role=tab、aria-selected、aria-controls、roving tabindex、ArrowLeft、ArrowRight、Home、End）；平台筛选、学习 tab 栏与设置 tab 均改为 tablist + tabpanel（id 互指）；闪卡 `aria-expanded` + `aria-controls` 稳定答案容器；设置页 label `htmlFor`/id 全覆盖（分组改 `role=group` + `aria-labelledby` + `aria-pressed`）；progress 日志 `role=log aria-live=polite`；focus ring 补 `.vg-lib-item/.vg-ts/.vg-flash`；`header.urlAria`/`tabs.studyAria`/`progress.logAria` 等 i18n（412→421 key）。
- **`HF_ENDPOINT` 现在也覆盖 Silero VAD**：删除 VAD 硬编码 URL，新增导出 `vadUrl()`/`modelUrl()`（共用 `hfBase()`）。
- **可测性注入**：`transcode.js` 三个函数加可选第 4 参 `deps`（sherpaAvailable/ensureWhisperModel/spawn/findFfmpeg/run）；`whisper.js` `ensureWhisperModel(...,deps)`、`transcribeWav(...,deps)` 可注入 downloadModelFile/loadSherpa——无注入时行为不变。

### Tests / 工程

- 测试 393 → **482**（31 文件）：`transcode.test.mjs`（新 16）、`search-index.test.mjs`（新 6）、`ask-all.test.mjs`（新 12）；whisper +9、ingest-bili +13、media +4、client +12、jobs +9、meta-lock +6、settings +2、ops +1 等。
- 覆盖率：transcode.js **35.96→100% line**（branch 86.05）；whisper.js **77.24→98.87%**；全量 **93.12% line / 78.84% branch / 87.88% funcs**（a11y/残余审计修复后的实测）。
- 真实 smoke（临时脚本不进 repo）：ffmpeg `extractAudioWav`/`muxAudioVideo` 成功；native `transcribeWav` 30s 真实音频 + small 模型 → 5.9s、11 段、语言 zh；durl 多段两段 1s 合成视频 concat → 2.02s 含 h264+aac（含空格/单引号/中文路径）。
- GitHub：启用 vulnerability alerts + automated security fixes；`main` branch protection（7 个 required checks：6 矩阵 + coverage；strict、禁 force push/删除、要求 conversation resolution）。
- **bumpp 12 尝试失败并回退**：`pnpm add -D bumpp@^12.3.0` 触发 `ERR_PNPM_PEER_DEP_ISSUES`；用 `--config.strict-peer-dependencies=false` 可装上（临时 clone 里 patch→commit→tag 流程通过），但重新解析 peer 图后 `@deepseek-ai/dsh-tools` 丢失 `@deepseek-ai/dsh-scope` 链接（import 失败）。已还原 package.json/lockfile/node_modules；bumpp 保持 10.4.1。
- **`sherpa-onnx-node` 2.x 未升**：native 模块需实机重验，现版本 1.13.8 实测可用（见上）。
- 未做（需用户/外部）：npm 发布（npm 未登录，ENEEDAUTH）；真实浏览器 E2E（本机无 Playwright 依赖，未引入）；真 B 站现网多段 durl 抓取（无样本，已用真实 ffmpeg 合成段端到端验证）；完整 WCAG 审计/axe 自动化。

## [0.5.0] - 2026-12-22

遗留问题清账轮：把 v0.4.1 深审之后剩下的体感缺陷、隐私/健壮性小洞、测试盲区与依赖陈旧逐项处理。**工具名 / action / HTTP API 无 Breaking；但 `engines.node` 从 ≥20.11 提到 ≥22.18**（eslint 10 的传递依赖要求 ≥22.18）。

### Added

- **覆盖率门禁**：`pnpm run coverage:gate`（`--test-coverage-lines=85 --test-coverage-branches=70 --test-coverage-functions=80`；Node 20 不支持这些 flag）；CI 新增独立的 `coverage` job（ubuntu + Node 24）→ 现在共 7 个 job（6 矩阵 + 1 coverage）。
- **Dependabot**（`.github/dependabot.yml`）：npm dev 依赖按月分组（`dev-toolchain`）、GitHub Actions 按月更新。
- **`cleanupCaptionFiles(outDir)`**（`media/youtube.js`）：清理 yt-dlp 临时字幕 `cap.*`，成功/空字幕/中止/每次语言尝试都清；cache 命中 re-ingest 也清残留；`/storage/clean` 顺带清旧版本遗留的 `cap.*`（返回 `captionRemoved`）。
- **搜索缓存加固**（`library/knowledge.js`）：签名从 mtime+size 改为 `size+mtimeMs+ctimeMs+ino`（能发现同长同 mtime 重写）；新增 `SEARCH_CACHE_MAX = 500`（Map 插入序淘汰最旧）。
- **坏 `meta.json` 可见**：`listVideos` 遇到存在但解析失败的 meta 不再静默跳过——返回 `invalid:true` + `metaError` 的占位 summary（id/title=目录名）、`console.warn` 一次；client 资料库条目显示「meta 损坏」徽章（新 i18n key `library.invalidMeta*`）。
- **进度 phase 本地化**：host `setProgress` 新增 `phaseKey`/`phaseParams`（`phase` 中文保留向后兼容），client 优先 `t(phaseKey, phaseParams)`；新增 14 个 `progress.phase.*` i18n key（zh/en 各 412）。
- **测试补齐**：新增 `test/host/json.test.mjs`（parseJsonLoose / normalizeNotes 边界）；`tools.test.mjs` 补齐 list/show/search/tag/import-pack/doctor 等 11 条；`whisper.test.mjs` 补 15 条（Range/sha256/重试/取消/共享下载）；`captions/ingest-ytdlp/search/kb/cleanup` 补 cap 清理、缓存签名与上限、坏 meta。

### Fixed — 客户端

- **设置草稿被 `loadStatus` 覆盖**：改 proxy 未保存 → 保存 SESSDATA 后 proxy 被 host 值重置 → per-field dirty 跟踪，`loadStatus` 只合并未被用户改过的字段，保存成功后清除对应 dirty。
- **导入知识包被状态筛选归「未转写」**：无 transcriptSource 但有 summary/notes 的包现在按产物归 `done`/`pending`（failed 仍最优先）。
- **IME 回车误提交**：`isImeComposing(e)`（认 `e.isComposing` 与 `nativeEvent.isComposing`）用于 URL/搜索/标签/合辑/ask/导入输入；中文输入法上屏回车不再误提交。
- **双提交**：`saveTagsFor`/`saveCollectionsFor` 共用同步 in-flight 锁；`importKnowledgePack` 同步锁；同 tick Enter+按钮只发一次请求。
- **QR 轮询竞态**：`qrSessionRef` token；`openBiliQr` 迟到响应、旧 poll/qrTick 回调、close/unmount 后迟到响应一律忽略；重开/终态/卸载递增 token。
- **时间戳键盘可达**：8 处时间戳（notes/citations/transcript 等）改 `role=button` + `tabIndex=0` + Enter/Space；新增 `isActivationKey`。
- **Windows 并发写偶发 500（EPERM rename）**：200 轮并发 review/tags 压测复现 4 次 `EPERM: operation not permitted, rename ... meta.json`（meta 锁串行化仍挡不住 Windows 上文件短时被占用/杀毒扫描）；`atomicWrite` 与 settings `persist` 的 rename 加 EPERM/EACCES/EBUSY 短暂重试（≤6 次退避），最终失败清临时文件；复测 300 轮 0 失败。这也是上一轮观察到的 meta-lock 偶发 500 的根因。
- 小项：`.vg-h1` 加 `overflow-wrap:anywhere`；删 0 引用死 CSS（`.vg-opt.bad`/`.vg-sr-only`）；en `st.aboutLine` 品牌前缀与 zh 一致。

### Changed — 依赖 / 工程

- **依赖升级**：eslint 9→10.17 / @eslint/js 9→10.0.1 / espree 10→11.2 / globals 16→17.15 / @types/node 20→26.6.12；`https-proxy-agent` 7.0.6→9.1.0（本地代理到 YouTube 实测 200）；`packageManager` pnpm 12.18.0→12.30.1（lockfile 已刷新）。
- **`engines.node` ≥20.11 → ≥22.18**：eslint 10 的传递依赖（`hookified@3.3.0` / `qified@0.13.4`）要求 Node ≥22.18，Node 20 的 CI job 安装即失败（ERR_PNPM_UNSUPPORTED_ENGINE）。**Breaking for Node 20 用户**：CI 矩阵去掉 20.x，改为 22/24/26（6 矩阵 + coverage = 7 job）。
- **ESLint 10**：新增 recommended 规则暴露 18 处（`no-useless-assignment` 16 处、`preserve-caught-error` 2 处）。`preserve-caught-error` 两处补 `{cause:e}`；`no-useless-assignment` 在 `eslint.config.mjs` 显式关闭并写明理由（防御性 `let x = fallback; try { x = … } catch {…}` 是刻意写法）。
- 未升：`bumpp` 12（要 Node ≥22.18/24.11）、`sherpa-onnx-node` 2.x（native，需实机重验模型/转写）。
- 仓库卫生：删除本地陈旧分支 `refactor-baseline-0.1.1`；`Dependabot` 配置；docs 数字按 `pnpm run docs:counts` 更新（host 8,221+75=8,296；client 4,053；393 用例/28 文件；i18n 412 key）。

### 仍遗留（只登记，未做）

- 依赖：`bumpp` 12 需 Node ≥22.18；`sherpa-onnx-node` 2.x 需实机 smoke；npm 仍未发布（未登录）。
- 持久倒排索引 / 向量检索 / 跨视频问答、B 站 durl 多段、多进程写锁、真实浏览器 E2E、完整 a11y 专项（tablist/tabpanel/htmlFor/aria-expanded）、per-site 设置、job 断点续跑——均需设计，见 ARCHITECTURE §12 与 `_reports` backlog。
- 仍不覆盖：`transcode.js`（35.96%）、`whisper.js` 的 native 转写、`bilibili` 联网分支。

## [0.4.1] - 2026-12-22

第二轮深审后的修复发布：修掉 0.4.0 发布前深审发现的 1 个发布阻塞缺陷与若干数据丢失/竞态/解析真 bug，清掉测试临时目录泄漏与文档漂移。无 Breaking（工具名仍是 `vidglean`）。

### Fixed — 发布阻塞

- **tarball 缺少 `scripts/` 却保留 `preinstall: node scripts/check-pnpm.mjs`**：从 npm 包安装的消费者执行 preinstall 时找不到脚本，安装必败（npm 与 pnpm 均复现；0.4.0 未发布所以尚未造成线上故障）。改为**移除 preinstall**；pnpm 守卫改为 `pnpm run verify:pnpm`（`node scripts/check-pnpm.mjs`）进入 `pnpm run check` 最前；`scripts/verify-pack.mjs` 增加断言：install-time lifecycle 脚本不得出现在 tarball、其引用的 `scripts/*` 必须被打包。

### Fixed — 数据丢失 / 竞态 / 解析

- **删除与 URL 型 ingest 竞态**：`jobConflict("delete",{id})` 与 `findRunningJobFor(id)` 只看 `params.id`，而网页发起的 ingest/learn 参数是 `{url}` → 运行中可删除正在下载的目录（`delete` 不拦）。新增 `jobTargetKey(params)`：把 YouTube（watch/youtu.be/shorts/live）、B 站（BV/?p=）、generic URL 归一为稳定 video id；`jobConflict`（delete/写任务）与 `findRunningJobFor` 都按归一 key 比较。同视频不同 URL 写法（watch?v= vs youtu.be、带 &t=）现在也正确互斥。
- **`JOB_HANDLERS[body.action]` 原型链查表**：`action:"toString"/"constructor"/"__proto__"` 会取到 Object.prototype 成员，绕过 400 并创建伪 job；改为 `Object.hasOwn` 白名单判断。
- **长字幕单段切块 hash 碰撞丢内容**：超过 chunk 上限的单段被切成多个相同前缀的块，`chunkHash(text)` 相同 → `runChunkMap` 以 hash 为 key，后块复用前块结果、静默丢中段。新增 `chunkKey(chunk)` = `index:hash`，`values` / 缓存读写全部改用 `chunkKey`；旧缓存缺 `key` 自动 miss 一次（可重新生成）。
- **`normalizeNotes` 对 `[null]` TypeError**：`chapters/concepts/formulas/points/evidence` 数组含 null 时 `c.start`/`c.term` 抛 TypeError（合法坏 JSON 让 opNotes 挂掉并掀翻 fallback）；改为仅遍历普通对象元素。
- **`parseVtt` 无空行 cue**：YouTube 自动字幕 VTT 常省略空行，旧实现把 3 个 cue 并成 1 段并混入 `align:start position:0%` 与下一条时间码；改为按行扫描 `-->` 切 cue、跳过 cue settings 行。
- **B 站 API 读体不响应超时/取消**：`api()` 的 timer/abort 在拿到响应头后即清理，`res.json()` 读体挂住时取消无效；保留 signal 到响应体读完，超时抛 `TIMEOUT`。
- **`prepareBili` keepMedia 阶段吞 AbortError**：取消后函数仍 resolved、job 记 done；改为同 yt-dlp 路径 rethrow abort。
- **Whisper 模型下载 inflight 共享首个调用方的 AbortSignal**：取消一个 ASR 任务会连坐另一个等待同一模型的并发任务；改为共享底层下载、每个等待者只看自己的 signal（`waitShared`）。
- **`openFolder` detached spawn 无 error 监听**：`xdg-open` 缺失时 ENOENT 变 uncaughtException 可带崩宿主；补 `child.on("error")`。
- **`pruneJobs` 的 MAX_JOBS 分支只 `jobs.delete` 不删文件**：产生孤儿 jobs/*.json，重启 `recoverJobs` 复活；改走 `dropJob`。
- **`importKnowledgePack` 符号链接与 URL scheme**：videos/ 本身是 symlink/junction 时仍可导入（只比 realpath 两边会一致）；加 `lstat` 必须是真实目录 + itemDir 同样校验；导入 meta.url 仅保留 `http(s)`（防 `javascript:` 链接渲染）。
- **router `new URL(req.url)` 在 try 外**：畸形 URL 直接 reject 不返回 JSON；移入 try。

### Fixed — 客户端（来自 client 深审）

- 资料库条目点标题/元信息/徽章不打开视频（`ev.target !== ev.currentTarget` + 子元素无 pointer-events）→ 去掉 target 判断；键盘对交互子元素不抢键。
- 无 current 时任务失败 → Progress 页面死胡同，无「回到概览」→ 失败且无 current 时回 overview，viewProgress 也无条件给返回按钮。
- 双提交/并发：`runJob` 无同步 in-flight 锁（同一 tick 两次点击/Enter 双提交）；`runJob` finally 无条件清 busy/activeJobId 会清掉另一个仍在跑的 job；ask Enter 连按双提交 → 加 `busyRef`/`jobRef` token/`askRef` 同步锁，finally 只清自己的 token。
- 资料库 review 徽章永远「未学」：读 `v.review` 但 listVideos summary 是 `v.state` → 新增 `reviewOfLibraryItem` 兼容两种形状。
- `doTabAction` 陈旧闭包：任务完成后把用户已切走的视频抢回并切旧 tab → 用 `currentRef` 判断；`openVideo`/`runKbSearch` 乱序响应 → 请求序号只接受最新。
- `pollJob` 不认 `interrupted`（宿主重启后 job 终态）→ 永久轮询/2h 超时 → 按 error 处理并清 busy。
- 英文界面 header 混中文（host 硬编码 `已登录…`）：用 loggedIn/uname/cookiesConfigured 结构化字段本地化，新增 3 个 i18n key（393→396）。
- 导入/渲染 URL scheme：`isHttpUrl` 仅 http(s)；`openAt` 拒绝非 http(s)；overview「打开原片」非 http(s) 不渲染 `<a>`。

### Changed — 工程 / 测试 / 文档 / CI

- 测试临时目录泄漏：全量 `node --test` 每次在 `%TEMP%` 留 36 个 `vg-*` → 12 个测试文件补 after/rm 清理（含内联 mkdtemp 登记、jobs flushJobWrites 后删）→ 隔离 TEMP 全量跑残留 0。
- CI：actions/checkout@v7 / pnpm/action-setup@v6 / actions/setup-node@v7（旧 v4 触发 Node 20 deprecated 告警），新增 `concurrency` 取消旧 run、`timeout-minutes: 25`、矩阵新增 Node 26（8 个 job）。
- 测试：310 → 330；新增 `chunks` chunkKey 碰撞、`normalizeNotes(null)`、`parseVtt` 无空行、jobConflict URL 归一化、原型 action 400、`release.test` pnpm 守卫/DSH_HOME 隔离等回归。
- 新增 `scripts/docs-counts.mjs`（`pnpm run docs:counts`）统一计算 host/client 行数、测试数、路由数，ARCHITECTURE 数字改为可复算（本轮实测 host 8,050 + index 75 = 8,125；client 3,882；330 用例/27 文件；26 路由）。
- docs 事实修正：durl 多段未支持、export/ask 不写快照、NO_MODEL 归属、hf-mirror 默认、job 日志 200/展示 30、ask 只检索 transcript、设置无「模型」tab、symlink 新行为、preinstall→verify:pnpm、CI 8 矩阵、release-notes `--out`。
- `release-notes.mjs`：新增 `--out <file>` 用 UTF-8 写文件（Windows PowerShell `>` 会写 UTF-16LE），stdout 改为 Buffer 写 UTF-8；并**修复 v0.3.1–v0.4.0 四个 GitHub Release 的乱码正文**（此前 2,384–6,000 个 NUL 字符）。
- `.gitignore`：根锚定 `/library/ /models/ /bin/ /exports/`（此前未锚定会忽略 `src/host/library` 下新文件）+ `coverage/` `.pnpm-store/` `*.part`。
- 其它：`docs:counts` 脚本；`release.test` 清 `DSH_HOME`；`routes/*.js` unused import/格式；THIRD-PARTY-NOTICES：https-proxy-agent 7.0.5→7.0.6、sherpa 许可说明改实。

## [0.4.0] - 2026-12-22

以「命名与工程标准」为主题的一轮：Agent 工具改名、依赖安装强制 pnpm、lint / TS / 测试 / 文档 / 性能全部加严。**Breaking：工具名从 `video_study` 改为 `vidglean`。**

### Breaking

- **Agent 工具名改为 `vidglean`**（原 `video_study` 不再注册）。调用方请改 `vidglean(action=…, url=…)`；动作、参数、返回格式与 HTTP API 均不变。

### Added

- **pnpm 强制**：`pnpm-workspace.yaml` 设 `verifyDepsBeforeRun: error`、`engineStrict: true`、`strictPeerDependencies: true`、`autoInstallPeers: false`、`strictDepBuilds: true`；`package.json` 加 `preinstall: node scripts/check-pnpm.mjs`（npm/yarn install 直接失败）；lockfile `settings.autoInstallPeers: false`。
- **ESLint 正确性规则加严**：`eqeqeq`、`no-var`、`prefer-const`、`no-throw-literal`、`no-return-await`、`no-unneeded-ternary`、`no-useless-return`、`no-loop-func`、`no-useless-concat`、`object-shorthand`、`prefer-template`（host/test/scripts）+ `no-shadow`、`no-param-reassign`、`consistent-return`；`--max-warnings=0`。全仓 `eslint --fix` 并人工修完残余。
- **TS strict 子项**：两个 tsconfig 启用 `strictFunctionTypes`、`strictBindCallApply`、`noImplicitReturns`、`noUncheckedIndexedAccess`、`noUnusedLocals`（0 error；`strict:false` 保留）。
- **性能优化**：新增 `src/host/shared/map-limit.js` 有界并发；`listVideos` 并发读 meta（200 条库 55ms→17ms，×50 2533→704ms）；`searchSignature` 并行 stat + `searchLibrary` 分块并发早停（cold 40→24ms，warm 4→1ms，warm ×20 91→25ms）；`pnpm run bench` 基准脚本 + `test/host/perf.test.mjs` 防回退；`docs/PERFORMANCE.md`。
- **文档**：新增 `docs/CONTRIBUTING.md`、`docs/SECURITY.md`、`docs/TROUBLESHOOTING.md`、`docs/GLOSSARY.md`、`docs/PERFORMANCE.md`；README 增加「文档地图」与工程约束说明；`test/host/docs.test.mjs` 守相对链接、版本串、工具名、模块数、文档存在。
- **测试**：新增 ingest 注入式测试（`test/host/ingest-ytdlp.test.mjs`、`test/host/ingest-bili.test.mjs`）、HTTP routes 覆盖测试（`test/host/routes-coverage.test.mjs`）、`test/host/perf.test.mjs`、`test/host/docs.test.mjs`、`test/host/release.test.mjs` 的 pnpm 强制断言。

### Fixed

- 审计 P3：运行 job 期间「复习状态」按钮也被禁用（`disabled: reviewBusy || busy`），避免与 AI 任务并发写 meta 的同时用户还能点。
- 客户端 i18n 文案中工具名同步为 `vidglean`；`locale/*.json`、README、ARCHITECTURE、PUBLISHING、PROVENANCE、THIRD-PARTY-NOTICES 同步。

## [0.3.3] - 2026-12-22

0.3.2 的 job 剪枝修复仍不够：ubuntu-latest / Node 24 的 CI 依旧 `pruned files=56`。找到真根因并修掉。

### Fixed

- **job 状态与 `finishedAt` 的「半结算」窗口**：`.then` 里先 `job.status = 'done'`，`finishedAt` 却要到 `.finally` 才赋值。当 55 个 job 同时完成，某个 job 的 `settleState → pruneJobs` 会看到别的 job 已 `status='done'` 但 `finishedAt=null`，按 `startedAt` 排序把它们当作最旧项 `dropJob`（从 Map 删除并 rm 文件）；随后那个 job 自己的 `.finally` 仍会跑 `settleState → persistJob`，把已被删掉的文件重新写回（`pruned files=56`）。
  修法：① `status` 与 `finishedAt` 在同一个 `.then/.catch` 微任务里一起设置；② `pruneJobs` 的 settled 集合只收 `status !== 'running' && finishedAt` 的 job；③ `settleState` 发现 job 已不在 `jobs` Map 时直接 return，不再 persist。
- **删除与写入的排序（0.3.2 保留）**：`dropJob` / `clearFinishedJobs` 的 `fs.rm` 也排到 `writeChain`，并导出 `flushJobWrites()` 供测试等写链排空（替代固定 20ms sleep）。

## [0.3.2] - 2026-12-22

0.3.1 的 CI 热修：ubuntu-latest / Node 24 上 `jobs.test.mjs` 的剪枝测试偶发失败（`pruned files=58`）。

### Fixed

- **job 文件删除与排队写入的竞态**：`startJob` 的 `settleState → persistJob` 把「写 job 文件」排进 `writeChain`，而 `pruneJobs → dropJob`（以及 `clearFinishedJobs`）直接 `fs.rm` 且不排队；当一次 settle 写入排在 rm 之后落盘，被剪掉的 job 文件会被「复活」，超出 50 条终态上限。现在 `dropJob` / `clearFinishedJobs` 的删除也排到同一 `writeChain` 上，写入与删除严格按顺序执行。
- 测试：`test/host/jobs.test.mjs` 8 次连跑全绿（CI 修复验证，245 用例总数不变）。

## [0.3.1] - 2026-12-22

v0.3.0 之后的一次「工程化加固」：修 meta 并发写丢失更新、把包管理切到 pnpm（与 DSH 插件管理器同款）、补 ops 编排与并发测试、清除文档数字漂移。无新功能，无 schema 变更。

### Fixed

- **meta 并发写丢失更新（P1）**：AI 任务运行期间改标签 / 合辑 / 收藏 / 复习状态，任务结束用旧快照整写 meta.json 会把这些改动覆盖掉。现在 `store.js` 有 per-video 内存写锁（`withMetaLock` / `updateMeta` / `patchMeta` / `mergeIngestMeta`）；`setReview`、`POST /video-tags`、tool `tag`、`opSummary` / `opNotes` / `opCards` 改为锁内字段级 patch；`ingest-bili` / `ingest-ytdlp` 的初始与阶段写改为合并/补丁（重 ingest 不再把 review/tags/collections/summary 覆盖回旧值）。
- **文档数字漂移**：ARCHITECTURE / README / PUBLISHING 的模块行数、23 个客户端分片、245 用例、26 条路由、3 个运行期依赖、VTT/SRT 字幕回退、当前版本 v0.3.1 等与代码对码；并新增 §2.4「包管理（pnpm）」与 §12 的 0.3.1 契约条目。

### Changed

- **包管理切到 pnpm**：新增 `pnpm-lock.yaml`（pnpm 12，lockfile v9）并删除 `package-lock.json`；`package.json` 增加 `packageManager: pnpm@12.18.0`，scripts 内的 `npm run` 改为 `pnpm run`；CI 改 `pnpm/action-setup@v4` + `cache: pnpm` + `pnpm install --frozen-lockfile`；`verify-pack.mjs` 改用 `pnpm pack`（临时目录真实打包取清单与体积）；`bump.config.mjs` 只 bump `package.json`（pnpm-lock 没有 root 版本字段）；文档命令同步为 pnpm。
- **espree 成为显式 devDependency**：`test/client/client-modules.test.mjs` 直接 import `espree`；npm 扁平布局下靠 eslint 的传递依赖「碰巧可用」，pnpm 严格布局下不再能幻影解析，故显式声明 `espree@^10.4.0`。

### Added

- **`test/host/meta-lock.test.mjs`（9 例）**：并发 setReview 计数、并发字段 patch、旧快照不覆盖、锁队列故障隔离、`mergeIngestMeta` 保留用户状态、HTTP `/video-review` + `/video-tags` 并发、`opSummary` 调用期间改 review/tags 不丢。
- **`test/host/ops.test.mjs`（14 例）**：`opSummary` / `opNotes` / `opCards` / `opQuiz` / `opAsk` / `opExport` / `opLearn` 的编排层测试（fake LLM，hermetic 临时库），ops.js 覆盖率 27% → 100% line。
- 测试总数 222 → **245**；覆盖率 74.92% → 78.61% line（ops.js 27.17% → 100%）。

## [0.3.0] - 2026-12-21

0.2.0 之后「已知缺口」里的可做项继续清账：长视频的 notes / cards / quiz 也分块（不再只分块 summary）、知识库闭环（复习状态 / 合辑 / 知识包导入）、字幕 VTT/SRT 回退、generic URL 去 utm 归一 + 旧 id 懒别名、缓存与 .part 清理、任务 30 天保留、`src/client` 纳入 tsc。schema / 凭据 key / 知识包 schema 不变，旧数据免迁移。

### Added

- **长视频分块产物**：notes / cards / quiz 超出各自输入预算时改用 map-reduce，不再只用 transcriptForPrompt 的头尾。
  - notes：逐块 map（40k 字符）→ 1 次 NOTES_SYSTEM reduce（失败回退确定性合并）；chapters 时间序、concepts / formulas / tips / takeaways 去重。
  - cards：逐块 map（36k）→ 按 q 去重 → 时间序 → 均匀采样 ≤ 40；quiz：逐块 map（30k，带笔记提要）→ 校验字段 → 去重 → ≤ 20。
  - 每块产物缓存 `cache/<id>/{notes,cards,quiz}-chunks.json`（schema `dsh-vidglean/<kind>-chunks@1` + transcriptSignature + promptVersion + chunkChars）；每块完成即原子落盘，可续跑；quiz 缓存签名额外并入笔记摘要。
  - 新 prompt：`NOTES_CHUNK_SYSTEM` / `CARDS_CHUNK_SYSTEM` / `QUIZ_CHUNK_SYSTEM`；共用 `chunks.js` 的 `runChunkMap` 与缓存 helper（summarize 也重构为同一 helper，缓存 schema / 行为不变）。
  - `opNotes` / `opCards` / `opQuiz` 接 `onProgress({chunk,total})` → 进度条 measured（「分块提取知识点 1 / 3」等）。
- **复习状态**：`meta.review = { state: new|learning|reviewed|mastered, count, lastReviewedAt }`；`store.REVIEW_STATES` / `normalizeReview` / `setReview`；`summaryOf` 与搜索命中带 `state` / `reviewCount` / `lastReviewedAt`（旧数据默认 new / 0 / null）。`POST /video-review {id,state}` → 每次合法调用 count+1 并写 lastReviewedAt。client 概览新增四态按钮组 + 「已复习 N 次 / 上次复习」、资料库按复习状态筛选 + badge。
- **合辑 / 主题**：client 概览新增合辑 chips 与编辑输入（POST /video-tags {collections}）；资料库新增按合辑筛选 select 与列表 badge（点击即筛）。`searchLibrary(q,{collection})` 支持按合辑过滤；`GET /search` 与 tool `search` 接受 `collection`。
- **知识包导入**：`importKnowledgePack(dir,{overwrite=false})`：校验 manifest schema（`dsh-vidglean/knowledge-pack@1`）/ item id 必须等于 `safeId` / 目录必须在 `videos/` 内（含 realpath 防符号链接穿越）/ `meta.id` 一致；导入 meta、summary、notes、cards、quiz、可选 chat；默认跳过已存在条目，`overwrite=true` 覆盖知识文件但保留本地 tags/collections/favorite/studiedAt/review/files/transcript 指针（失败时恢复原文件）；不导入 transcript / 本地路径 / cookie。`POST /knowledge-pack-import {dir,overwrite?}`、tool `action=import-pack`、client 设置 → 存储与依赖 的「导入知识包」卡片（含覆盖勾选与计数提示）。
- **字幕格式回退**：yt-dlp 字幕 `--sub-format json3/vtt/srt/best`；新增 `parseVtt` / `parseSrt` / `parseCueTime`（VTT 标签剥离、roll-up 去重、SRT 逗号毫秒）；`getCaptions` 优先 json3 再 vtt/srt，非 JSON3 字幕源不再只能走 ASR。
- **generic URL 归一 + 旧 id 别名**：`normalizeGenericUrl` / `extractUrlId` 去掉 `utm_*` / fbclid / gclid 等跟踪参数（其余 query 排序、去 hash）；`extractUrlIdLegacy` / `genericIdCandidates`；generic adapter 的 `resolveId` 若旧 id 目录已存在则返回旧 id（懒别名，不迁移），新条目用归一 id；`meta.url` 存归一 URL（旧条目保持原 URL）。
- **清理与保留**：`opDelete` 同时删 `cache/<id>/`；`/storage/clean` 现在还会删 `library/<id>/*.part`（无运行中任务时）并返回 `partRemoved`；`pruneJobs()` 新增 30 天龄期淘汰（`MAX_SETTLED_AGE_MS`），仍永不淘汰 running。
- **客户端类型门禁**：`tsconfig.client.json` + `types/client-globals.d.ts`（React 环境声明）；`npm run typecheck` 现在同时检查 `client.js`；`types/` 与 `tsconfig.client.json` 进 npm 包。
- **i18n 新 key**：359 → **393**（+34：复习状态、合辑、知识包导入）；zh / en 同键同占位符。

### Changed

- `src/client` 的 `useState` 槽位 39 → 46（libCollection/libReview/collectionEdit/reviewBusy/importDir/importOverwrite/importBusy）；`client.js` 重建为 192,360 bytes / 23 分片。
- `npm test` 166 → **222**（新增 longvideo 28、kb 14、caption 4、cleanup 4，另扩展现有 client/jobs/search 测试）；测试文件 16 → 20。
- 文档：`docs/ARCHITECTURE.md` 与 `README.md` 已同步 0.3.0；`docs/PUBLISHING.md` 仍适用。

### Fixed

- **时间戳吸附从未生效**：`ai/timestamps.js` 的 `_contain` 对 Map 用 `.length`（恒 undefined→0），`snapToTranscript` 永远 score 0，notes 的 evidence.quote / cards / quiz 的 quote 吸附一直是空操作；改为 `.size`，现在相似度 ≥ 阈值时真的吸附到转写片段（新增回归测试：中段 quote 还原真实中段时间）。
- B 站 / YouTube / generic 字幕只有 VTT/SRT 时此前被当作「无字幕」走 ASR（现在解析并采用）。
- generic URL 带 utm_* 等跟踪参数会生成重复条目（现在归一；旧条目仍可按旧 id 访问）。
- 删除视频后 `cache/<id>/` 残留、`.part` 残留只能手动删、job 记录永不过期。

### 未验证 / 已知

- 真实联网冒烟本轮做了：B 站 live view / getDash / getDurl（返回 5,050,392 字节，downloadTo 校验通过且文件头为 MP4 ftyp）、yt-dlp live getMeta（YouTube，5 manual / 160 auto 字幕）、真实 LLM 长视频分块总结（合成 53,748 字符 / 4,434 段转写 → 3 块 → 真实产出并落 `cache/<id>/chunk-summaries.json`）、真实 LLM `ask`（带 citations）。
- 仍未做：真实浏览器里的 locale 切换 / 对话框 / 复习按钮点击（client 测试是 React stub 驱动）；真实网络下 notes / cards / quiz 的分块 LLM 全链路（仅用 mock LLM 测试 + summary 真 LLM）；B 站 durl 多段（durl.length>1）场景；真实 VTT/SRT 字幕的 yt-dlp 下载（只测了 parser 与取 caption 逻辑的单元测试）。
- `src/client` 的 tsc 是 `strict:false` 的尽力检查（client.js 整体，非 strict）。

## [0.2.0] - 2026-12-21

0.1.2 之后：把「已知缺口」里的可靠性 / 可见质量欠账清掉——任务持久化与进度条、搜索 / RAG 重做、长视频分块总结、PlatformAdapter 注册表、下载完整性 / 断点续传、durl 回退、客户端 i18n / ConfirmDialog / 主题 token。版本仍为 0.2.x；settings schema 3、library 布局、知识包 schema、凭据 key 均不变，旧数据免迁移可直接读。

### Added

- **任务持久化（重启可恢复）**：`runtime/jobs.js` 把任务记录原子写入 `~/.dsh/vidglean/jobs/<id>.json`（schema 1）；启动时 `recoverJobs()` 把上次 `running` 的任务标为 `interrupted`（`JOB_INTERRUPTED`，**不自动续跑**——下载 / ASR / LLM 不可幂等）并保留日志 / 结果引用；`GET /job` 在内存没有 `result` 时按 `resultRef`（`exports/<id>-<action>.json`）回读。`clearFinishedJobs` 同时删磁盘文件；终态最多保留 50 个（LRU），永不淘汰 running。
- **进度模型**：job 新增 `progress: { mode: 'indeterminate'|'measured', phase, current?, total?, updatedAt }`；`startJob(action, params, fn)` 的 `fn` 新增第 3 个参数 `setProgress`；`opIngest` 按日志阶段切换阶段名，`opSummary` 在长视频分块时回调 `onProgress({chunk,total})` 产生 measured 进度；`compactJob` / `GET /job` 都带 `progress`。
- **搜索重做**（`library/knowledge.js` + 新 `shared/text.js`）：中文 CJK bigram（索引含单字）+ 英文按词 + 中英停用词；AND 语义保持；**去掉 summary 8000 / transcript 20000 的静默截断**（全文可搜）；进程内搜索缓存按每个视频 6 个文件的 `mtimeMs+size` 签名失效（写后立即可见）；新增 `clearSearchCache()` / `searchCacheStats()`。`searchLibrary(query,{platform,tag,limit})` 签名与返回形状不变。
- **RAG**（`ai/ask.js`）：`rankSegments` 改为 BM25-lite（IDF + 长度归一 + 数字加成 + 时间戳 / 邻近加分，k1=1.2 b=0.75）；**零命中不再退回最早片段** → `answerQuestion` 不调 LLM，直接返回 `NO_MATCH_ANSWER`（「视频里没有明显提到相关内容…」）；`citations` 改为**从模型回答里实际出现的 `[mm:ss]` / `[h:mm:ss]` 提取**并映射到转写片段（去重、升序、`{t,end,text}` 旧形状兼容）；新增 `retrieved`（检索到的片段，最多 10 条）与 `citationsFromAnswer()` 导出。
- **长视频分块总结**（`ai/summarize.js` + 新 `ai/chunks.js` + `prompts.js` 两个新 system prompt）：转写稿超过 52000 字符预算时，按 ≤40000 字符切块（保留时间戳 / 时间范围）→ 逐块摘要 → 用全部分块摘要再生成同一份 7 段 Markdown 总结（map-reduce）；块摘要缓存在 `~/.dsh/vidglean/cache/<id>/chunk-summaries.json`（签名 + promptVersion `summary-chunk-v1` + chunkChars；每块完成即落盘、可续跑、损坏自动当 miss）；`onProgress` 逐块回调；预算内保持原单次调用路径。`summarize(ctx, route, { meta, transcript, signal, sessionId, log?, onProgress? })`。
- **PlatformAdapter 注册表**（新 `media/adapters.js`）：静态 `BUILTIN_ADAPTERS` = youtube → bilibili → generic（first match wins），每项 `{id,label,matches,resolveId,prepare,capabilities}`；`getAdapter` / `getAdapterById` / `registerAdapter` / `unregisterAdapter`；`pipeline.prepare` 与 `media/ids.resolveIdFromUrl` 都改走注册表（去掉重复的 if 分发），`platformOf` / `labelOf` 仍兼容导出。新增 `needsYoutubeCookies(input)`。
- **cookie 隔离（隐私）**：`opIngest` 只对 YouTube 任务创建 YouTube cookies 临时文件（`needsYoutubeCookies` 判定）；bilibili / generic 不再写 / 不再传 YouTube cookies。adapter 能力位 `acceptsYoutubeCookies` 同时做防御性剥离（generic / bilibili 的 prepare wrapper 会删掉 `cookies` 选项）。
- **B 站 durl 回退**：`bili.getDurl` / `pickDurl`（`playurl?fnval=1`）；`getDash` 失败或无音轨时 `ensureMedia` 回退下载单文件到 `audio.m4a`（`keepMedia` 时硬链接 / 复制为 `video.mp4`，用 `library/<id>/.durl-single` 标记复用避免重下）；DASH 正常路径不变。
- **B 站 ASR 语言自动**：无中文字幕且 `lang === 'zh'` 时改用 `'auto'` 让 Whisper 检测（与 yt-dlp 路径一致）；`pickAsrLang(lang, subs)` 导出。
- **yt-dlp maxHeight**：`formatArgs` 回退链去掉裸 `/best`，全部限制 `height<=h`；无可用格式映射为 `NO_FORMATS` 并提示调高画质 / 登录；`downloadArgs` 加 `--retries 3 --fragment-retries 3`（保留 yt-dlp 自带 `.part` 续传）。
- **B 站下载完整性 / 断点续传**：`downloadTo` 写 `<dest>.part` 再 rename；有 `.part` 时发 `Range`（仅 206 且 Content-Range 对齐才 append，200 重下）；核对 Content-Length / 落盘大小（不符 → `DOWNLOAD_INCOMPLETE`）；可重试错误退避重试 2 次（4xx / abort 不重试）；失败保留 `.part` 供下次续传、绝不覆盖已有完整文件；新增 `planDownload` / `partPath` / `isRetryableDownloadError` 导出。
- **客户端进度条**：`viewProgress` 在任务运行时渲染 `role="progressbar"`（measured 带 aria-valuemin/max/now + 百分比 / 阶段 / 已完成数；indeterminate 带 CSS 动画条）；`state.js` 新 `jobProgress` state，`pollJob` 每次带出 `job.progress`，`runJob` 结束清空。
- **ConfirmDialog 取代原生弹窗**：新 `src/client/components/confirm-dialog.js`（`role="dialog"` `aria-modal`、Esc 取消、Tab 焦点循环、关闭后恢复焦点、遮罩点击取消）；`state.js` 新 `dialog` state + `confirmDialog(opts): Promise<boolean>` / `closeDialog`；`doDelete` / `biliLogout` / `clearYtCookies` / `cleanStorage` 改用之；`doExport` 的 `alert` 改为页内 `role="status"` 提示（`setPackMsg`）。
- **扫码 dialog 焦点管理**：`settings/bili.js` 打开二维码时焦点移入、Tab 循环、Esc 关闭、关闭后焦点回到触发按钮。
- **CSS 主题 token 迁移**：`styles.js` 删除全部 `var(--dsw-alias-*, <字面>)` fallback（0 处）；非 fallback 字面色迁移到 `--dsw-alias-*` 语义 token（alpha 用 `color-mix`），焦点样式用宿主 focus ring；仅保留平台品牌徽标 3 色 + 二维码白底。`views-study` 删除按钮内联色、`markdown.js` 表格边框改 token。
- **客户端 i18n**：接入 DSH Client `ctx.locale`（`inject: ['slots','locale']`、`ctx.locale.register('dsh-vidglean', {zh,en})`、`ctx.locale.bind`）；新增 zh/en 两套完整字典（zh 与既有文案逐字一致）；客户端可见文案全部改走 `t()`；宿主语言切换（设置 → 通用 → 语言）即时生效。slot 注册带 `locale: 'dsh-vidglean'`。
- **notes.md 自动同步**：`opSummary` / `opNotes` / `opCards` / `opQuiz` 成功后自动重写 `library/<id>/notes.md`（此前只在 `opExport` 时生成）；`store.writeVideoNotes` 改为原子写并新增 `readVideoNotes`。
- **发布流程**：新增 `docs/PUBLISHING.md`（版本约定、门禁、bump / tag / Release / npm publish、回滚、清单）；新增 `scripts/release-notes.mjs`（从 CHANGELOG 该版本段 + compare 链接生成 Release notes）；`package.json` 加 `prepublishOnly: npm run check`；`storageInfo` 增 `jobs/`、`cache/` 两类统计。

### Changed

- `runtime/jobs.js` 的 job id 改为 `job-<yyyyMMdd-HHmmss>-<6 hex>`（时间可排序 + 随机后缀，重启后不撞）；`MAX_JOBS` 100 + `MAX_SETTLED` 50 双上限（永不淘汰 running）；`log` 刷盘 500ms 节流 + 终态立即落盘。
- `GET /jobs` 按 `startedAt` 倒序取 30 条；`POST /jobs/clear` 返回 `{removed}`；`GET /job` 增加 `progress`、`resultRef`。
- 搜索 / 排序行为变化：无空格中文查询（如「视频学习」）现在能命中（bigram）；纯停用词查询返回空；搜索结果不再受 summary / transcript 截断影响。
- 客户端 `state.js` 的 useState 槽位 37 → 39（新增 `jobProgress`、`dialog`）；`client.js` 23 个分片（新增 `components/confirm-dialog.js`、`lib/i18n*.js`），172,713 字节。
- 测试 74 → **166**：新增 `test/host/jobs.test.mjs`（7）、`test/host/rag.test.mjs`（15）、`test/host/search.test.mjs`（8）、`test/host/adapters.test.mjs`（10）、`test/host/media.test.mjs`（31），共 16 个测试文件；扩展 `youtube.test.mjs`、`api.test.mjs`、`client-modules.test.mjs`（23 个客户端用例，含 i18n）。

### Fixed

- B 站无中文字幕时 ASR 不再强制中文（原先 `lang=zh` 直接传给 Whisper）。
- yt-dlp video 回退 `/best` 可能下载超过设置 maxHeight 的格式。
- B 站下载中断会留下 0 字节 / 半截文件且重跑从头下；现在断点续传 + 完整性校验 + 重试。
- 任务重启丢失（状态 / 日志 / 结果）与进度条缺失；原生 `confirm/alert` 弹窗、主题 hardcode 色、扫码 dialog 无焦点管理。
- 导出 `notes.md` 只在手动 export 时更新，导致笔记 / 闪卡 / 自测后磁盘快照过期。
- generic 站点此前会拿到 YouTube cookies 文件（隐私越权）；现在只对 YouTube 使用。
- **Node 20 上下载截断未报错**：Node 20 的 `fetch().body` 在被断开连接后静默结束（`done=true`）而不是抛错，导致断点续传测试与「短读」检测失效（v0.2.0 首次 CI 在 Node 20 的 ubuntu/windows 两个 job 红）。`downloadTo` 改用 `node:http(s)`（`nodeGet`，跟 5 次重定向）读取响应体，截断在 Node 20/22/24 都走 `DOWNLOAD_INTERRUPTED` / `DOWNLOAD_INCOMPLETE`；Node 20 容器内全套 166 测试通过。

### 未验证 / 已知

- 所有改动经本机 `npm run check` 与 CI 6 矩阵；**未做真实联网冒烟**：B 站 durl 回退、真实 yt-dlp 下载重试、长视频分块总结的真实 LLM 调用、真实浏览器里的 locale 切换与对话框交互（以 client 静态测试 + React stub 驱动验证）。
- `src/client` 仍不纳入 tsc 类型检查（同一闭包分片）。
- 旧数据无需迁移：jobs / cache 目录首次使用自动创建；settings schema 3 与凭据 key 不变。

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
