# Changelog

All notable changes to this plugin are documented here.

## [0.6.0] - 2026-12-20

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
