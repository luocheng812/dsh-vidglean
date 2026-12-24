# VidGlean 观笺 — 未实现能力推进计划（ROADMAP）

> **执行状态（2026-12-25 更新）**：**v0.6.1 已发布**（tag + GitHub Release；npm 仍待登录）。其余各项已落地：P0-B、P1-A（含每日复习历史 `reviews.jsonl`）、P1-B、P1-C（merge 冲突带 local/incoming 值预览）、P2-A、P2-B、P2-C、P3-A、P3-B（随功能补测，gate 通过）。逐项交付见 CHANGELOG [Unreleased] 与各 commit；下面保留原计划作为验收记录。
> 本轮已 push 并发布 **v0.6.1** tag + GitHub Release（版本 0.6.1）；npm 仍未发布（未登录）。

> 制定于 2026-12-24，基于 0.6.0 + 当前 main（67c15ed，显式 any 清零）。
> 范围：docs/ARCHITECTURE.md §12「已知缺口 / 后续方向」里列出的未实现项，以及安装/发布收尾。
> 原则：**每项先写验收标准与测法，再动工**；每步一个可回滚 commit + 一条 [Unreleased] CHANGELOG；不顺手 bump 版本（发版须单独确认）。

## 0. 一页总览

工作量是**粗估**（单人、含测试与文档，不含等待 CI/评审排队）：S ≤ 0.5 人日，M ≈ 1–2 人日，L ≈ 3–5 人日，XL > 5 人日。

| 编号 | 主题                                                                 | 价值       | 估算          | 前置                   | 建议批次      |
| ---- | -------------------------------------------------------------------- | ---------- | ------------- | ---------------------- | ------------- |
| P0-A | 发布收尾：push 本地未推提交 + npm 发布                               | 高         | S（等你登录） | 你拍板版本号、npm 登录 | 第 0 批       |
| P0-B | 文档树补齐：docs/DETAIL.md、preview.svg                              | 中         | S             | 无                     | 第 0 批       |
| P1-A | SM-2 间隔重复调度（到期日 / 每日队列 / 历史）                        | 高         | L             | 无                     | 第 1 批       |
| P1-B | 真倒排 posting list 搜索索引                                         | 中         | M             | 无                     | 第 2 批       |
| P1-C | 知识包双向同步（合并而不是覆盖）                                     | 中         | L             | 无                     | 第 3 批       |
| P2-A | 逐站点设置页 / 逐站点凭据                                            | 中         | L             | 无                     | 第 3 批       |
| P2-B | 主题树 / 多级合辑                                                    | 低中       | M             | 无                     | 第 4 批       |
| P2-C | SRT 导出（逐字稿字幕）                                               | 中         | S             | 无                     | 第 1 批（小） |
| P3-A | 真实浏览器 E2E（Playwright / CDP）                                   | 高（质量） | L–XL          | CI 增加 chromium       | 第 4 批       |
| P3-B | 覆盖率补洞：youtube/bili/chrome-login/notes/state/jobs 等 < 90%      | 中         | M             | 无                     | 随功能做      |
| 不做 | 播放列表、直播、弹幕/评论、分镜抽帧、多账号、knowledge.json 唯一真源 | —          | —             | —                      | 明确暂缓      |

建议的执行顺序见 §12（先发布/文档 → SRT → SM-2 → 倒排 → 知识包 → per-site → 主题树 → E2E）。

## 1. P0：发布与文档收尾（先做，成本最低）

### P0-A 发布链

- 现状：main 领先 origin/main（制定时 56 个提交）；v0.6.0 tag 指向 dd40517（不含 TS 迁移与 any 清零）；npm view dsh-vidglean → 404，npm whoami → ENEEDAUTH。
- 步骤：
  1. 决定版本号（本轮是内部重构，建议 0.7.0 minor 或 0.6.1 patch；**需用户拍板**）。
  2. 把 CHANGELOG [Unreleased] 段改为 [X.Y.Z] - 日期，同步 README 顶端、docs/ARCHITECTURE.md 三处版本串（release.test.ts 会断言，当前期望 0.6.0 则必须同批改）。
  3. 按 docs/PUBLISHING.md §3：git push --follow-tags origin main → 等 7 个必绿 CI 检查（6 条 check 矩阵 + coverage；e2e 为可选）success → gh release create vX.Y.Z → npm publish --access public（需 npm login）。
  4. 验证：npm view dsh-vidglean version == X.Y.Z；dsh plugin --profile desktop add dsh-vidglean（新机器/新 profile）可装。
- 验收：别的 DSH 实例能一条命令装上；本机 link 安装不受影响。

### P0-B 文档树

- **已交付（原计划保留作为验收记录）**：按 A 方案 + 清单约定补齐全部三件——`docs/DETAIL.md`（深度使用指南）与 `preview.svg` 已加入 `package.json#files`、README 文档地图与 `verify-pack` 校验；`README.zh.md` 作为中文速查页同样随包。详情页仍**不声明** `meta.detail`，回退到 `README.md`（官方允许），故这两个文件不属于官方单图详情规格；`docs/DETAIL.md` 开头已写明定位。
- 验收：pnpm run check 全绿；README 文档地图含该行；docs.test 的链接/标题/表格一致性通过；verify-pack 要求三者随包。

## 2. P1-A SM-2 间隔重复（最高价值）

### 现状

- meta.review = { state, count, lastReviewedAt }（src/host/shared/types.ts::ReviewState），只有四态 new/learning/reviewed/mastered + 累计次数；home.ts::queueItem() 的「今日复习」只是排序，没有到期日、间隔、难度。
- 入口：POST /video-review（src/host/http/routes/library.ts::videoReview）→ store.setReview(id, state)；客户端 video-actions.ts::setReviewState 调用后更新列表。GET /knowledge-home 返回 queue。

### 设计

- 数据：meta.review 追加 ease（2.5 默认）、intervalDays（0）、reps（0）、dueAt（ISO 或 null）、lapses。迁移：旧 meta 无这些字段时由 normalizeReview() 给默认值（**不写盘**，只在读时算；写回时才有）。
- 评分输入：用户每次复习给 0–5 质量（或简化 3 档：忘记/模糊/记住 → 映射到 SM-2 q=1/3/5）；setReview(id, state, grade?) 向后兼容旧调用（无 grade 时等于旧行为：state 记一次 + dueAt 由 state 映射：new→立刻，learning→1 天，reviewed→7 天，mastered→30 天）。
- SM-2 算法（纯函数，新文件 src/host/library/sm2.ts）：
  - schedule(prev, quality, now)：ease 先按原公式更新（所有 q：ease + (0.1 - (5-q)*(0.08+(5-q)*0.02))，clamp 到 [1.3, 2.5]）；q<3 → reps=0, interval=1, lapses+1, state='learning'；q>=3 → reps+=1，interval = reps===1 ? 1 : reps===2 ? 6 : round(旧 interval × 新 ease)；dueAt = now + interval 天。
  - 上限：intervalDays ≤ 365（防溢出）。
  - 纯函数无 IO，单测覆盖 10+ 边界（lapse 重置、ease 下限 1.3、interval 上限、无效 q、时钟注入）。
- ReviewState 扩展为带上述字段（可选，保持旧数据兼容）；store.normalizeReview() 必须容忍缺字段与脏值。
- API：POST /video-review body 加可选 grade（0–5 或 3 档枚举），回包返回 { ...state, dueAt, intervalDays, ease }；旧客户端不传 grade 仍工作。
- 首页：GET /knowledge-home 的 queueItem() 改为按 dueAt <= now 优先、按 overdue 天数与 ease 排序；新增 stats.dueToday、stats.overdue；返回 nextDueAt。STALE_AFTER_MS 的 7 天启发式保留仅作为「无 dueAt 的旧数据」回退。
- 客户端：views-study.ts 复习区加「还记得/模糊/忘了」三按钮（或 5 分滑杆），views-home.ts 显示「今日到期 N 条」；i18n 中英文各加 key（当前 624 → 约 635）。
- 记录：新增轻量 reviews.jsonl（追加写，按天统计用，可选）；若不做则至少保留 reviewCount。

### 步骤（建议 3 个 commit）

1. feat(review): SM-2 scheduler + ReviewState fields（纯函数 + types + normalizeReview + 单测）。
2. feat(review): grade-aware review route + due-based home queue（HTTP + home + 测试）。
3. feat(ui): review grading buttons + due badge（client + i18n + client.js 重建）。

### 验收

- 单测：同一 ease 起点依次 q=5,5,5 → 间隔 1,6,round(6*ease)；q=1 后 reps=0、interval=1、lapses+1；normalizeReview({}) 返回默认且不抛。
- 旧 API POST /video-review {id,state} 不传 grade 的行为与原测试全部一致（制定时 648 用例不回退；现已 745 用例）。
- pnpm run check 全绿；pnpm run coverage:gate 通过；i18n zh/en 键数一致。
- 建议先测：home.test.ts、kb.test.ts、routes-coverage.test.ts、client-modules.test.ts。

## 3. P1-B 真倒排 posting list 搜索索引

### 现状

- cache/search-index.json 是 gzip+base64 的 SearchIndexEntry[]，每条 {n(目录名), s(签名), m(meta), t(全文), k(token 数组)}；检索时每视频 doc.tokens（Set）做全量匹配 → O(视频数 × 查询词)。
- 代码：src/host/library/knowledge.ts 的 loadSearchIndex/saveSearchIndex/buildSearchDoc/searchLibrary/searchLibraryScored，签名 SEARCH_INDEX_SCHEMA = 'dsh-vidglean/search-index@1'、SEARCH_INDEX_VERSION = 1。

### 设计

- 新 schema search-index@2：{ schema, version: 2, encoding: 'gzip+base64', data: { postings: Record<term, Array<[docIdx, tf]>>, docs: [{ n, s, m, t, len }] } }（或拆两个文件：terms.gz + docs.gz）。
- 增量维护：只对签名变化的视频重建该视频的 posting 条目（删除旧 posting 时按 docIdx 过滤或全量重算；全量重算 200 条 < 1s 可接受，v1 先全量再优化）。
- searchLibrary：先用倒排取候选集合（term → docIdx），保留现有的「按目录顺序 + 凑满 limit 早停」语义；searchLibraryScored：用 posting 的 tf + df 做现有 IDF 打分（目前是「命中即 idf×1 或 title×1.5」，不要求改为 BM25，除非顺手）。
- 兼容：读到 version !== 2 或损坏 → 当作冷缓存重建并重写（现有逻辑已如此）；clearSearchCache()、forgetSearchVideo() 同步改。
- 体积：先测一份真实库（本机 3 个视频 + 现有 cache）与 bench 的 200/500 条合成库；倒排体积应小于现全文快照（或可接受）。

### 步骤（2 个 commit）

1. refactor(search): inverted index schema v2 + builder（含 bench 前后的数字进 docs/PERFORMANCE.md）。
2. perf(search): use postings in searchLibrary/Scored + schema migration tests。

### 验收

- test/host/search-index.test.ts、search.test.ts、perf.test.ts 全绿；新增：同一批查询比较 v1 与 v2 的 hit 列表与顺序（golden test）。
- pnpm run bench 前后数字记录：500 条合成库 cold/warm 搜索耗时、索引文件大小。

## 4. P1-C 知识包双向同步

### 现状

- importKnowledgePack(dir, { overwrite, isBusy })：overwrite=false 时遇到本地已有直接 skip；overwrite=true 时整体替换 summary/notes/cards/quiz，**chat 只在包里有才写**（不会把本地 chat 合并进去）；tags/collections 是并集保留，review/favorite/studiedAt 保留本地；transcript 不动。没有「导回后合并本地新增」的机制。
- 代码：src/host/library/knowledge.ts::importKnowledgePack、buildKnowledgePack；路由 POST /knowledge-pack-import（routes/library.ts::knowledgePackImport）；tool import-pack。

### 设计

- 模式三选一（建议默认 merge）：
  - replace：今日 overwrite 语义。
  - merge：按内容去重（cards：q+a 去重；quiz：q 去重；chat：按 q+at 去重；notes：章节按 (title,start) 去重、concepts 按 term、formulas 按 name、tips/takeaways 按字符串）。注意 notes.json/cards.json/quiz.json 里**没有逐条 updatedAt**（只有 Notes.createdAt 可选），所以 merge 不能「按时间取新」：冲突时**保留本地值**并记入 conflicts，或先给这些 artifact 增补逐条时间戳（那需要一次数据版本升级）。
  - skip：今日 overwrite=false 语义。
- 冲突记录：返回 { imported, merged, skipped, conflicts: [{id, field}] } 或至少稳定排序的数组，便于 UI 显示「已合并 N 条」。
- 需要 header 元数据：包 manifest 加 exportedAt 与每 artifact 的 hash/updatedAt（已有 updatedAt 在 meta；artifact 内没有时间戳，可只按内容去重，保持幂等）。
- 幂等：同一包连导两次 → 第二次 merged 为空、无重复条目（单测）。
- 当前客户端 UI：只在知识库页有「导入」目录输入框（views-kb.ts 的 importDir/importOverwrite）；需要加模式选择（select: 合并/覆盖/跳过）。

### 步骤（3 个 commit）

1. feat(pack): merge mode for importKnowledgePack (cards/quiz/chat/notes dedupe) + 单测 + 幂等测试。
2. feat(api): mode param on POST /knowledge-pack-import + result counts（mode 兼容旧 overwrite）。
3. feat(ui): import mode selector + merged summary text（i18n + client.js）。

### 验收

- 旧 overwrite 行为单测不变；新 merge 幂等（连导两次无重复）；chat 合并而不是覆盖；meta.updatedAt 正确推进；pnpm run check 全绿。

## 5. P2-A per-site 设置页 / 凭据

### 现状

- 设置只有全局 youtubeProxy/youtubeMaxHeight/youtubeBrowser/genericProxy/genericMaxHeight（settings.ts::DEFAULT_SETTINGS、SettingsV3Doc schema 3）；settings/validate.ts 白名单校验；client 设置页 settings/youtube.ts 的「其他站点」区。
- 凭据：只有 dsh-vidglean/bilibili 与 dsh-vidglean/youtube-cookies 两条 grant 记录；generic 站不共享 cookies。
- per-site 设置页「其他站点」目前就是 global generic 字段，没有逐站点（host → proxy/height/cookies）的覆盖。

### 设计

- 在 schema 3 里加可选 perSite: { [host: string]: { proxy?: string; maxHeight?: number; browser?: string } }（规范化 host：小写、去端口）；未知 host 回退现有 global generic 值。**不改 schema 号**（只加可选字段）→ normalizeSettings/SettingsV3Doc/validateSettingsPatch 同步；HTTP_WRITABLE_SETTINGS 加 perSite。
- 凭据：CREDENTIAL_KEYS 动态 key dsh-vidglean/site/<host>，readSecrets/setSiteCookie；yt-dlp 调用时按 host 选 cookie（media/adapters.ts::getAdapter + capabilities）。
- 客户端：设置页「其他站点」区加一个小列表（host / proxy / maxHeight / cookies 状态），加/删/改。中英文文案。
- 数据迁移：旧 settings.json 无 perSite → {}，不写盘即可。

### 步骤（3 个 commit）

1. feat(settings): perSite settings schema + normalize/validate + tests。
2. feat(media): per-site settings/cookie lookup in adapters + yt-dlp args。
3. feat(ui): per-site settings editor。

### 验收

- 未知 host 回退 global；设置白名单校验拒绝坏值；现有 35 条路由计数若变要同步 README/ARCHITECTURE（docs.test.ts 有断言，新路由要重算 docs counts）。
- 凭据只存在凭据库、不进 settings.json/log。

## 6. P2-B 主题树 / 多级合辑

### 现状

- meta.collections: string[]（平铺），全库过滤按 collections.includes；客户端 views-kb-parts.ts / views-kb.ts 有合辑筛选。没有层级/父子。
- 可选简化方案：用「父/子」字符串路径（如 AI/检索），现有 UI 按 / 拆分组树；向后兼容旧平铺值（无 / 视为顶层）。**不改数据模型**。
- 或新字段 collectionTree 存节点 id/parent；代价高。推荐先做路径约定：normCollectionPath() 校验、buildCollectionTree() 纯函数返回树、GET /library 的过滤保持兼容（collection 匹配完整路径或前缀）。
- UI：资料库筛选下拉改为分组（optgroup）或可折叠树。

### 步骤

1. feat(collections): path helpers + tree builder + tests（纯函数）。
2. feat(api/ui): grouped collection filter（client + i18n）。

### 验收

- 旧 collections: ['A'] 现有行为不变；['AI/检索'] 展示为 AI > 检索；删除父节点不破坏子路径（或提示）。

## 7. P2-C SRT 导出（小项，建议先做）

### 现状

- opExport() 只写 notes.md（renderNotesMarkdown）；transcript 有 segments 但没 SRT 输出。store 有 transcript.json 与 timestampedText，format.ts 可沿用 clock()。
- 纯函数 renderSrt(segments)：序号\nHH:MM:SS,mmm --> HH:MM:SS,mmm\n text\n\n，时间用毫秒；escape 无特殊需求；空文本跳过或保留。
- 新 action：export format=srt（opExport 加 format?: 'md' | 'srt'，默认 md；写 transcript.srt）；GET /video 不动；客户端导出按钮旁加「导出 SRT」或菜单项。
- 测试：renderSrt 边界（>1h、>10h、零时长、空段）、导出文件与内容、回归旧 md。

### 验收

- 旧 action=export 仍写 notes.md；format=srt 写 transcript.srt 且可被常见播放器解析（时间格式 HH:MM:SS,mmm）；pnpm run check 全绿。

## 8. P3-A 真实浏览器 E2E

- 现状：client 测试全部是 React stub + vm 沙箱（test/client/client-modules.test.ts，约 5240 行）；无真实浏览器验证（locale 切换、对话框、复习按钮点击、键盘可达性）。
- 方案：
  - 用 Playwright（devDependency）+ 启动 DSH web 或最小静态页加载构建的 client.js 工厂。
  - 更低成本：jsdom + 真实 React 渲染替代 vm stub；仍不是「真实浏览器」，但能覆盖事件/焦点。Playwright 更真但 CI 需 chromium 安装 + 权重。
  - 建议先做一个最小 smoke（加载 client.js、打开面板、点一次 tab、按 Esc 关对话框、切 locale），作为可选 CI job（不阻塞主门）。
- 验收：一条命令 pnpm run e2e 跑通并进 CI 的非必需 job；真实浏览器里不报 console error。

## 9. P3-B 覆盖率补洞（不单独立项，随功能）

- 制定时（实测 648 用例）：all files line 94.19% / branch 78.60% / funcs 88.66%。当时的低覆盖文件：media/youtube.ts 75.88%、media/bili.ts 80.72%、media/chrome-login.ts 82.95%、ai/notes.ts 84.98%、client/state.ts 87.88%、runtime/jobs.ts 88.24%（本轮已补测到 youtube 86.38%、bili 98.92%、chrome-login 99.43%、notes 99.57%）。
- 每做一个新特性顺带补对应测试；新文件必须过 pnpm run coverage:gate（行 85% / 分支 70% / 函数 80%）。不单独为数字写空测试。

## 10. 明确不做（与 ARCHITECTURE §12 一致）

- 播放列表、直播、弹幕/评论、分镜抽帧、多账号、knowledge.json 唯一真源迁移（多文件真源保留）、SM-2 之外的间隔重复算法变体、端到端 RAG 训练模型。

## 11. 每个 commit 的固定节奏（DoD）

1. 先写/改单测（制定时为 648 用例，现以 `pnpm test` 实际输出为回归底）。
2. 实现 + pnpm exec prettier --write + pnpm run build（改 host/client 后必须重建 .js/client.js）。
3. pnpm run check 全绿（含 verify:pack）；涉及行数变化跑 node scripts/docs-counts.ts 并同步 ARCHITECTURE/README 的数字（docs.test.ts 会断言）。
4. CHANGELOG [Unreleased] 记一条；**不 bump 版本**。
5. commit message 用 feat(...) / refactor(...) / docs(...)；一次 commit 只做一件事。

## 12. 建议执行顺序（最小步 → 最大收益）

1. **P0-A 发布收尾**（等你决定版本号 + npm 登录）→ 让外部 DSH 能装。
2. **P0-B 文档树**（DETAIL/preview）→ 1 个 commit。
3. **SRT 导出**（P2-C 小项）→ 1–2 个 commit，验证导出链路。
4. **SM-2**（P1-A）→ 3 个 commit，价值最高。
5. **倒排索引**（P1-B）→ 2 个 commit，带 bench 数字。
6. **知识包 merge**（P1-C）→ 3 个 commit。
7. **per-site 设置/凭据**（P2-A）→ 3 个 commit。
8. **主题树**（P2-B）→ 2 个 commit。
9. **真实浏览器 E2E**（P3-A）→ 单独的探索/基建 commit。
10. 全程随功能补覆盖（P3-B）。
