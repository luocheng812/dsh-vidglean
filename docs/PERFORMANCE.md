# 性能（PERFORMANCE）

> 实测环境：Windows 11 / Node v26.13.1 / pnpm 12.30.1，合成资料库（每条含 meta/summary/notes/transcript ≥50 段）。
> 复现：`pnpm run bench`（默认 200 条）或 `node scripts/bench.ts 500`。

## 1. 怎么测的

`scripts/bench.ts` 用 `mkdtemp` 建一个隔离的 `VIDGLEAN_HOME`，写入 N 条合成的视频目录（meta.json、summary.json、notes.json、transcript.json），然后测：

| 指标              | 含义                                                                  |
| ----------------- | --------------------------------------------------------------------- |
| `listVideos`      | 面板打开 / 资料库列表：读全部 `meta.json` 并按 updatedAt 排序（毫秒） |
| `search cold`     | 进程内搜索缓存为空时，全库搜索一次（毫秒）                            |
| `search warm`     | 缓存已热，再搜一次（毫秒）                                            |
| `listVideos x50`  | 连续 listVideos 50 次的累计耗时（毫秒）                               |
| `search warm x20` | 连续热搜索 20 次的累计耗时（毫秒）                                    |

## 2. 优化前后（200 条合成库）

| 指标               |  优化前 | 优化后 |  改善 |
| ------------------ | ------: | -----: | ----: |
| listVideos（单次） |   55 ms |  17 ms | ≈3.2× |
| listVideos ×50     | 2533 ms | 704 ms | ≈3.6× |
| search cold        |   40 ms |  24 ms | ≈1.7× |
| search warm        |    4 ms |   1 ms |   ≈4× |
| search warm ×20    |   91 ms |  25 ms | ≈3.6× |

（优化前基线来自同一台机器、同一形状的 200 条合成库；具体数值随磁盘与负载波动，看数量级即可。）

**倒排索引（schema @2）复测，同一机器 200 条合成库**：`pnpm run bench` 输出 `search cold 32 ms` / `search warm 2 ms` / `search warm ×20 24 ms`。与上表同量级（上表为较早一次实测，绝对数随机器波动）；这一版仍对全部候选做签名校验与逐条 `tokens` 终判，posting 预过滤尚未带来数量级差异，主要收益是持久化结构从「每视频 token 数组」变为可增量构建的倒排。

## 3. 做了什么

1. **`listVideos` 并发读 meta（`mapLimit` 16 路）**：原来是 `for … await readJson` 串行 N 次 stat+read，N=200 时约 55ms、500+ 条时面板可见卡顿。现在用 `src/host/shared/map-limit.js` 的 `mapLimit(items, 16, fn)` 并发读，保持输出顺序不变。
2. **`searchSignature` 并行 stat 6 个索引文件**：原来对每个视频顺序 `await fs.stat` × 6；现在 `Promise.all` 一次并发，缓存命中路径（热搜索）从 4ms 降到 ~1ms。
3. **`searchLibrary` 分块并发 + 早停**：每 16 条一个 chunk 并发做签名/索引；**收满 `limit` 个命中就停**，不把后面的视频全 stat 一遍（保留原有「按目录顺序、凑满 limit 即返回」的语义）。
4. **`bench` 脚本 + `test/host/perf.test.ts`**：`pnpm run bench` 给数字；`perf.test.ts` 在 CI 上跑 120 条库的宽松预算（listVideos < 4s、warm search < 1s、cold < 6s）并断言顺序/缓存复用/并发上限，防性能回退。

## 4. 已知上限与下一步（不作过度承诺）

- **已落盘倒排 posting list（schema @2）**：0.6.0 起搜索索引落盘到 `cache/search-index.json`（gzip+base64，按 6 文件 `size+mtimeMs+ctimeMs+ino` 签名逐条失效）；重启后首次搜索读盘，未变视频不重建（`searchCacheStats().loads` 计数）。schema @2 起同一文件还有 `postings` 载荷（`term -> [[videoDir, tf]]`）：`searchLibrary` 用 AND 交集预过滤候选，`searchLibraryScored` 用并集预过滤部分匹配，逐条 `tokens` 仍是最终判定。entry 快照（每视频 token 数组 + 全文）仍为持久化与片段生成保留，体积仍随全库正文线性增长。**向量语义索引已在 0.6.0 落地**（`cache/embeddings/<id>.json`，hybrid 检索见 ARCHITECTURE §9.1）。
- **`listVideos` 仍 O(N) 读全部 meta.json**：已并发，但没有索引文件；N 上千时仍会线性增长。
- **媒体/转写/AI 是外部耗时**（yt-dlp、FFmpeg、Whisper、LLM），不在本基准内，也不是本项目的瓶颈；长视频分块串行调用 LLM（每块可续跑）。
- **客户端**是单 bundle `client.js`（~390 KB，399,236 字节）无 code-splitting；`src/client` 共 83 个 `useState(...)` 调用（`state.ts` 的 StudyApp 57 个 + `views-kb.ts` 的 KbApp 23 个 + `settings/youtube.ts` 3 个），是一次渲染的固定成本，当前未做 React 重渲染 profiling。本行字节数与 useState 数由 `docs.test.ts` 动态断言，重建 client.js 后要同步。
- **测试里的数字是宽松预算**（避免 CI runner 抖动造成假红），不代表绝对值承诺；真实数字以 `pnpm run bench` 为准。
