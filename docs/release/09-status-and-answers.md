# 09 · 本轮交付总览（0.5.0）— 四个问题的答案

> 2026-12-20 · lead · 适用于 `dsh-vidglean` 0.5.0 · 数据/UI 已实测

## 1. 多平台：不是「以后再说」，已经改成适配器架构的入口

**现状（0.5.0 已落地）**
- `lib/pipeline.js` `platformOf(input)` → `bilibili | youtube | generic | null`；`prepare()` 三路分发。
- 新增 `lib/platforms.js`：平台标签/徽标映射（B站 / YouTube / 其他站点）；B 站 web API 与 yt-dlp 两个执行器。
- **generic**：任意 http(s) URL → yt-dlp 通用提取器（本机 yt-dlp 2026.12.12，1756 个 extractor / 1735 个支持站点）；本地 id `web-<host>-<hash>`、`platform: "generic"`；复用 YouTube 的 字幕→ASR→媒体 流水线；资料库自动出现「其他站点」筛选；/cover 本地封面；yt-dlp 元数据带 `extractor`。
- 已修复 P0：`resolveIdFromUrl` 之前把 B 站页面 URL 送到 generic，导致 show/tag/ask/export 找不到；现与 `platformOf` 统一。YouTube `?v=` 不再误判 bilibili URL。
- 实测：archive.org 元数据 + 下载（约 318MB AVI）成功；10 分钟 AVI 的本机 Whisper 返回 0 段 → 现抛 `ASR_EMPTY`（不写假 transcribed）。Vimeo 匿名要登录、TED 403 ASN 拦截：generic 是「尽力而为」，不可能全站通吃；需登录/DRM/付费的站点不承诺。字幕解析目前只认 json3，多数 generic 站点会落到本机 ASR。
- 已知边界：generic 与本机其他站点共享 YouTube 的 proxy/cookies 设置；cookies 校验只接受 youtube/google 域；id 哈希含 query 未归一化；`noplaylist` 取 entries[0]；无 per-site 设置。0.6 目标：真正的 `PlatformAdapter` 对象注册表（detect/resolveId/prepare/capabilities）+ VTT/SRT 解析 + 按站 cookies + URL 归一化。详见 `05-platforms.md`。

**加一个新平台的路径（目标态）**：实现 `{ id, detect(input), resolveId(input), prepare(input, ctx), capabilities }` → 注册到 registry → 加 label → 平台能力驱动 UI。B站/YouTube 永不被 generic 抢。

## 2. 抽取物放哪、怎么存：标准已定稿（0.5.0 未实现迁移）

**标准 = `docs/release/06-storage-standard.md`**
- 数据根唯一：`VIDGLEAN_HOME` → 旧 `BILI_STUDY_HOME` → `<DSH_HOME>/bili-study`（已存在，本机命中）→ 新装 `<DSH_HOME>/vidglean`；**0.5.0 不搬数据**（`meta.files`、venv 有绝对路径，风险大）。
- 单条 `library/<id>/knowledge.json`（`kind: video-knowledge`, `schemaVersion: 1`）是**逐字稿 + AI 派生知识**唯一真源（含 source / materials / knowledge / classification / provenance / lifecycle 分层；字段以 `docs/knowledge/02-knowledge-schema.md` 为准）；`user-notes.md`（用户自己的话）与 `library/user-state.json`（收藏/进度/复习）为另外两个独立真源。
- 媒体留在记录根（`audio.m4a` / `video.mp4` / `cover.webp`），路径相对、POSIX 斜杠；不进知识本体、默认不进 share；`index.json` 可重建；`exports/` = 快照；`cache/tmp/` 可清；`settings.json`（schema 2）含 cookie，永不进库包/git。
- 版本分离：插件 semver（0.5.0）/ settings schema:2 / 各对象 schemaVersion:1 / 内容 revision+sha256。**现状 0.5.0 的真源仍是旧 8 个 JSON**（meta/transcript/summary/notes/cards/quiz/chat + notes.md），不要对外宣称 knowledge.json 已上线。
- 迁移路线：M0 现网 → M1 只读迁移（旧 8 文件 → knowledge.json，保留旧文件）→ M2 双写（新旧镜像，校验）→ M3 切真源（旧文件只读兼容到 0.6）。下次迭代做 M1。

## 3. 项目状态 / 发布 / 版本管理

- **仓库位置**：`D:\Projects\dsh-plugins\dsh-vidglean`（本轮从 `default-workspace\dsh-vidglean` 搬到 `D:\Projects\dsh-plugins\`，统一由该容器目录管理；profile 的 `link:` 与 `node_modules` 软链已由 `plugin_manager` 重装指向 D 盘，数据目录 `~/.dsh/bili-study` 不变）；仓库内 `.git`，main，annotated tag `v0.5.0`，无 remote（需要用户建 GitHub/Gitee 仓库后 add origin 并 push）。仓库文件 39 项；`.gitignore` 排除 settings/cookies/library/exports/models/venv/bin/*.tgz 等。
- **版本 0.5.0**：package.json 唯一来源；README/DETAIL/CHANGELOG/locale 同步；8 个 node:test 测试通过（`npm test`）；9 个 JS + 3 个 Python 语法检查通过。
- **发布物**（工作区根）：`dsh-vidglean-0.5.0.tgz`（npm pack，30 files，~156KB）、`dsh-vidglean-0.5.0.zip`（~392KB，不含 .git）、`SHA256SUMS.txt`；旧 `dsh-bili-study-0.4.0.zip` 留作历史。
- 包元数据：name=dsh-vidglean、license=MIT、author=klausluo、repository/homepage/bugs 指向 github.com/klausluo/dsh-vidglean（**仓库尚未创建，待建后 push**）；files 仅公开文档（docs/DETAIL、PROVENANCE、release/05–09），内部 design/knowledge 只在 git，不进 npm 包。
- LICENSE / CHANGELOG / THIRD-PARTY-NOTICES / .gitattributes / .gitignore 已补齐；本地管理员绝对路径已在随包文档脱敏（内部 design/knowledge 保留原始审计证据，不进 npm 包）。
- 发布闸门（详见 07-release-checklist.md）：① 新建 GitHub/Gitee 仓库并 push main + tag（repository 字段目前是预期 URL）；② npm 登录后 `npm publish` 或 `npm publish dsh-vidglean-0.5.0.tgz` 占名（npm 上 dsh-vidglean 目前 404）；③ 从 tgz 做一次干净 profile 安装验证；④ 正式发布前如需公开源码，再复查 design/knowledge 内脱敏。
- 已做：本机 desktop profile 已改名切换（依赖 `dsh-vidglean` link 指向新目录、node_modules 软链、bundle 列表）；插件已热重载 active；`video_study action=list` 仍看到旧库 2 条；`show url=…` 验证 P0 修复；面板显示「观笺 v0.5.0」。**注意**：侧边栏我已固定的旧按钮文字仍是「视频学习助手」（热重载残留的 slot 显示名），重启 DSH 应变为「观笺」。备份在 `~/.dsh/profiles/desktop/backup-before-vidglean-rename-20261220-175038`。
- 未做/阻塞：npm publish（未登录且没有远端仓库）；干净新 profile 安装从 tgz 验过没做（本机是 link: 安装）；真正的 adapter 注册表（0.6）；knowledge.json 迁移（0.5.1）；CI。

## 4. 改名：从 `dsh-bili-study` 到 `dsh-vidglean`（观笺 / VidGlean）

- **为什么必须改**：`dsh-bili-study@1.0.0` 在 npm 已被 ijerrywong 占用（另一个 B 站学习台插件），GitHub 也有同名仓库；且名字带 bili，与多平台定位冲突。
- **新名**：包名/目录 `dsh-vidglean`，英文 **VidGlean**（video + glean 拾取），中文 **观笺**（看视频留下的笺注）；npm 404 未见同名、GitHub 404；备选 `dsh-vidnook`（VidNook / 片隅）。未做正式商标检索；`vidglean.com` 已注册但未发现同名软件产品。
- **已改身份**：package.json name；cordis.patch.yml 的 id+name；`lib/index.js` export name + 3 个 effect 名 + sessionId 前缀；client 模块 id / PANEL_ID / API prefix `api/vidglean` / data-dsh-vidglean / 面板 h1/label/关于行；locale zh/en；py UA。**不变**：工具名 `video_study`、旧别名 `bilibili_study`、.bs- CSS、settings 字段、meta.platform 值、knowledge-pack schema 串 `dsh-bili-study/knowledge-pack@1`（互操作 ID，README 文案已改「由 VidGlean 导出」）；知识包 README 文案见 lib/knowledge.js 注释可后续改。
- **兼容**：旧 API 前缀 `/api/bili-study` 与 `/api/vidglean` 同时注册（0.5.x）；旧数据 `~/.dsh/bili-study` 自动识别；`BILI_STUDY_HOME/PYTHON/FFMPEG/YTDLP_NO_CHECK_CERTIFICATES` 仍认，新 `VIDGLEAN_*` 优先；数据不迁移；旧包保留。
- **回滚**：恢复 profile 备份 package.json，把目录名/软链改回 dsh-bili-study 并 toggle；数据从未动。

## 给用户的下一步建议
1. 建 GitHub/Gitee 仓库 `dsh-vidglean`，`git remote add origin … && git push -u origin main --tags`（当前 repository 字段是预期地址）；2. `npm login` 后发布 0.5.0 占名（越早越好）；3. 重启 DSH 使侧边栏文字刷新为「观笺」；4. 0.5.1 做 knowledge.json 只读迁移 + 补 URL 归一化/cookies 范围等 7 项低风险修补；0.6 做真正 PlatformAdapter 注册表。
