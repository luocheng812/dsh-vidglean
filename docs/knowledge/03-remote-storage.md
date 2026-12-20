# 03 · 远端存储与同步：0.3.0 现状 → 本地优先的 0.4 方案

| 项目 | 内容 |
|---|---|
| 文档编号 | 03（知识库专题 · 远端存储） |
| 回答的问题 | 第 9 轮 ③「是否支持远端存储？」；④「怎么提供跟人、跟 Agent 共享使用？」的**存储/同步侧** |
| 对象版本 | dsh-bili-study **0.3.0**（2026-12-20，`package.json` 单一版本来源） |
| 调研日期 | 2026-12-20（Asia/Shanghai）；数据快照 16:35–16:50 只读实测，文中注明 ⚠ 的两条 YT 记录在 16:49 被同轮其他任务写入（`meta.json` +58 B、`chat.json` 一度 +232 B），不影响结论 |
| 角色 | storage-researcher / task-6；只读调研，只写本文件 |
| 改动声明 | **未修改任何产品代码、配置或用户数据；未向 OpenViking 写入任何资源**（仅做 GET 级只读探测） |
| 关联 | `01-audit.md`（现状审计）、`02-product-spec.md` §4.4（存储与依赖）、`docs/knowledge/01`（知识库管理，peer 稿）、`docs/knowledge/02`（收集物 schema，peer 稿）、`docs/knowledge/04`（人机共享，peer 稿） |

> 一句话结论：**0.3.0 只有本地磁盘，没有内置云同步；但「本地目录为真相源 + 可选远端快照」的路线今天就能用外部工具部分做到，0.4 值得做的是「可移植知识包（导出/导入 + manifest + sha256）」与一个「同步目录 / WebDAV」适配器；不建议内置云账号 OAuth，也不建议把 OpenViking 当作知识库的主存储。**

---

## 0. 一页纸答案

### 0.1 直接回答用户三问

1. **「是否支持远端存储？」** — **不支持。** 0.3.0 的全部读写都在 `DATA_ROOT` 本地目录（默认 `~/.dsh/bili-study`）；对源码全文检索未发现任何 WebDAV / S3 / 网盘 / 云同步 / 备份 / 恢复实现（`lib/*.js`、`client/client.js` 中 `webdav|s3|aws|minio|r2|onedrive|dropbox|icloud|云同步|snapshot|zip` 等零命中；仅有的 `backupUrls` 是 B 站视频流备用地址，与存储无关）。
2. **「现在能不能变通做到？」** — **可以，但只是「手工搬运」：** ① 用 `BILI_STUDY_HOME` 把数据根指到网盘同步目录（**不推荐整根目录同步，原因见 §3.4：`settings.json` 含 B 站 Cookie、`youtube-cookies.txt` 是登录凭据，会一起上云**）；② 用外部工具把 `library/` 的**文本产物**复制/打包到 OneDrive 等同步目录或私有 Git 仓；③ 远程机器上另装一份 DSH，用官方 SSH 执行主机连过去用（这是「换一台机器用」，不是同步）。这些**都不是插件功能**，无 UI、无冲突处理、无凭据托管、无版本校验。
3. **「怎么做成产品能力？」** — **需开发。** 建议 0.4 做「**本地优先 + 只读快照**」：本地库始终是唯一真相源；导出/导入「知识包」；默认只带文本（实测媒体占 `library/` 字节的 **99.79%**）；可选推送到同步目录或 WebDAV（P1），S3 兼容（P2）；同步口令进 DSH credentials，不进 settings.json、不进导出包、不进日志；**不做**双向实时同步、**不做**云账号 OAuth、**不做**自研端到端加密。

### 0.2 「已支持 / 可配置做到 / 需开发」三分表（本报告的核心区分）

| 能力 | 0.3.0 属于 | 事实/证据 | 用户今天要做什么 | 建议时间 |
|---|---|---|---|---|
| 本地资料库（写/读/删/导出 Markdown） | **已支持** | `lib/store.js:6-93`；`README.md:33-49`；本机 2 条 / 47.28 MiB 实测 | 直接用 | — |
| 换数据根目录 | **已支持（环境变量）** | `lib/store.js:6`：`BILI_STUDY_HOME \|\| DSH_HOME/bili-study \|\| ~/.dsh/bili-study`；`lib/index.js:245` `envOverride` | 设 `BILI_STUDY_HOME` 后重启 DSH | 已有 |
| 手动把资料拷到网盘/ NAS/ 移动硬盘 | **可配置做到（外部工具）** | 无插件内按钮；靠资源管理器 / robocopy / rclone / 云客户端；本机未装 OneDrive/Dropbox/iCloud/Google Drive 客户端 | 自己挑 `library/<id>/` 复制；注意别带 `settings.json`、`youtube-cookies.txt` | 现在 |
| 把整个 `DATA_ROOT` 指到网盘同步目录让云客户端自动同步 | **可配置做到，但有泄漏与冲突风险** | `settings.json` 与 `youtube-cookies.txt` 同目录（`README.md:35-40`）；`meta.files` 存绝对路径（`01-audit.md:170`）；Dropbox 冲突副本 / OneDrive 按需文件是已知语义（§3.1） | 不推荐；如用，先移走或排除凭据文件并接受单写者约束 | 不建议作为产品方案 |
| 私有 Git 仓库存文本产物 | **可配置做到（外部 git）** | 本机有 `git 2.x`；GitHub 单文件硬限 100 MiB；本机两个 `video.mp4` 分别约 8.1 MB / 30 MB 且随视频增大 | 另建工作副本 `git init`（别把 `.dsh/bili-study` 整个仓化） | 可作极客选项 |
| 从远端**恢复 / 导入**到另一台机器 | **需开发** | 无 import API；无 manifest / 无校验 / 无冲突模型 | 手工复制整个 `library/`；先退出 DSH 防冲突 | 0.4 P0 |
| 插件内「导出知识包」/「导入预览」 | **需开发** | 现有 `export` 只写 `library/<id>/notes.md`（`lib/index.js:184-192`），不是完整包 | — | 0.4 P0 |
| 同步目录快照（用户自备 OneDrive/iCloud/Dropbox） | **需开发**（外部客户端仍是用户自己的） | 需新增设置 + 写包 + 状态记录 | — | 0.4 P0–P1 |
| WebDAV 推送/拉取（Nextcloud / 坚果云 / 群晖 / 绿联） | **需开发** | 无任何 WebDAV 代码；同机社区 `dsh-backup-sync` 已证明零依赖 WebDAV 可行，但它的 6 个模块不含 `bili-study/library` | — | 0.4 P1 |
| S3 兼容（Cloudflare R2 / MinIO / Backblaze B2） | **需开发** | 无 SDK、无签名代码；本机无 `aws`/`rclone`；需自实现 SigV4 或引入依赖 | — | 0.5 候选 |
| DSH credentials 保存同步口令 | **需开发**（基础设施已存在） | DSH credentials 服务存在（`.credentials.yaml`，API 见 §4.5）；但 bili-study `inject=['tools']`（`lib/index.js:15`），没有用 credentials | — | 0.4 P1 |
| 加密（应用层 E2E） | **需开发**（不建议 0.4 自研） | 当前 `settings.json` 明文、cookie 明文；包也会是明文；外部可用 rclone crypt / restic | 用同步工具或网盘自身加密 | 0.5 评估 |
| 手机访问 | **未支持** | 无移动端 UI、无静态站、无外网服务；把 md 放进网盘只能「云盘预览纯文本」 | 不承诺 | 0.5+ |
| 通过官方 SSH 主机换机使用 | **可配置做到（但不是同步）** | `dsh-ssh-hosts` 0.1.0 只是官方 exec-host 配置 UI；`README` 实测 2 台主机（`ssh-weikang` 可连、`ssh-joliexu` 超时） | 在远端机装 DSH + 插件，各自的 `library` 独立 | 现在（人工） |
| OpenViking 当远端知识库 | **需开发且当前不可用** | 本机已装 `@openviking/dsh-memory-plugin` 1.0.9、Docker 容器 `openviking` v0.5.9 在 `127.0.0.1:1933`；但 `/resources` 为空、MCP 断开、1294 条 pending、日志 401（§6） | 现在不要依赖 | 0.5+ 可选检索层 |

### 0.3 推荐路线（一句话版）

**0.4：导出/导入知识包（P0）→ 同步目录镜像（P1）→ WebDAV（P1，可独立开关）→ 密钥进 DSH credentials；S3 / OpenViking 桥 / 加密都后置。** 全路线坚持「本地目录是真相源，远端只是快照/副本」；默认文本优先；默认单写者；冲突永不静默覆盖。

---

## 1. 现状审计：0.3.0 的存储事实（本机 + 源码）

### 1.1 唯一数据根与目录布局

```text
DATA_ROOT = process.env.BILI_STUDY_HOME || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'bili-study')   // lib/store.js:6
LIB_DIR   = join(DATA_ROOT, 'library')                                                                          // lib/store.js:7
```

本机（`DSH_HOME=C:/Users/Administrator/.dsh`，`BILI_STUDY_HOME` 未设）→ **`C:/Users/Administrator/.dsh/bili-study`**（`lib/index.js:239-248` 的 `/storage` 返回真实路径）。当前实测（2026-12-20 16:35–16:50）：

```text
~/.dsh/bili-study/
├─ settings.json              ← v2 设置，含 bili.cookie（明文）、youtube.*；本机 16:13:22 已存在
├─ youtube-cookies.txt        ← 仅导入后存在；本机当前不存在
├─ library/                   ← 唯一的知识库本体：22 个文件 / 49,581,287 B (47.28 MiB) / 2 条（16:49 复测 49,581,345 B；见 §9.1 ⚠）
│  ├─ BV1JHJD6fEU8-p1/        ← 16,094,295 B：8 个文本文件 62,565 B + audio.m4a + video.m4s + video.mp4
│  └─ yt-dQw4w9WgXcQ/         ← 33,486,992 B：8 个文本文件 42,133 B + audio.m4a + video.mp4 + cover.webp（⚠ 16:49 文本变为 42,191 B）
├─ models/                    ← 5 个文件 / 486,212,387 B（faster-whisper-small；可重新下载）
├─ venv/                      ← 3,816 个文件 / 297,625,264 B（Python 运行时；机器相关）
├─ bin/                       ← 空
├─ exports/                   ← 当前不存在；仅 HTTP `/jobs` 成功后的任务 JSON 快照（非用户导出，也非备份）
└─ .yt-tmp-*、.yt-test/、.qr-render.json ← 临时产物
```

每个 `library/<id>/` 的**知识文件**：`meta.json`、`transcript.json`、`summary.json`、`notes.json`、`cards.json`、`quiz.json`、`chat.json`、`notes.md`；**媒体**：`audio.m4a`、`video.mp4`、B 站的 `video.m4s`；YouTube 还有 `cover.webp`。ID 规则：B 站 `<bvid>-p<page>`，YouTube `yt-<11位ID>`；写入前经过 `safeId()`（`lib/store.js:13-19`，非 `[A-Za-z0-9_-]` 变 `_`、截断 80）。

**0.3.0 的零散存储事实（与远端方案直接相关）：**

| 事实 | 证据 | 对远端设计的影响 |
|---|---|---|
| 文本是极少数：**2 条视频的 8+8 个文本文件合计 104,698 B（含 chat）；不含 chat 为 99,646 B；媒体 49,476,589 B = 99.79%** | 本机 Node 逐文件实测（§9；16:49 复测文本 104,756 B、媒体占比仍 99.79%） | 默认只同步文本，成本约是整库的 1/473；媒体按需/可选 |
| 单条 JSON 写入用「同目录 tmp + rename」原子写 | `lib/store.js:25-35` | 单文件安全；但一条视频的多文件之间**没有事务**（先写 summary.json 再写 meta.json，见 `lib/index.js:109-111`） | 包必须按「整条视频」做一致性快照，不能按单文件判断「已同步」 |
| 无锁；同一视频并发 job 可互相覆盖；`notes.md` 是直接 `fs.writeFile` | `01-audit.md:180`；`lib/index.js:189-190` | 远端写入前需单写者 / 串行队列；不能边生成边上传 |
| `export` 只写 `library/<id>/notes.md`，且重新生成后不会自动刷新（实测已落后） | `lib/index.js:184-192`；`01-audit.md:177` | 不能把「导出 Markdown」当同步包；包需现场从各 JSON 渲染并记 `contentHash` |
| `delete` 只 `rm` 目录 + 顺带清 `exports/<id>-*`；**无 tombstone** | `lib/index.js:194-206` | 若另一设备还有该条，恢复时会「复活」已删条目；0.4 需删除日志 |
| `meta.files` 存的是**绝对路径**（含盘符、用户名） | `01-audit.md:170`；`lib/index.js:320` `show` 也会展示 | 导入到别的机器后必须重写/清空为相对路径；打包时不得带绝对路径 |
| 知识产物无 `schemaVersion`、无内容哈希、无来源清单（现有 8 个 JSON 文件是 0.3.0 形态） | `lib/store.js:37-93`；`lib/index.js:164-171` | 跨版本导入必须先有版本字段与迁移策略（与 02 对齐） |
| 设置与凭据：`settings.json` 里有 `bili.cookie`；`youtube-cookies.txt` 独立文件；`chmod 0o600` 在 Windows 上基本无效 | `lib/index.js:41-49,68-69,497-501`；`README.md:37-38`；本机 ACL 实测只有 `Administrator: FullControl`（无其他用户 ACE，但同用户进程可读） | **绝不能把 DATA_ROOT 整体当「可分享的包」**；包必须白名单出库 |
| 插件只向宿主注入 `tools`（再用 `ctx.inject(['llm','agentDefaultModel'])`、`['webServer']`） | `lib/index.js:15,606-627` | 还没有使用 DSH credentials / storage 服务；要用 DSH credentials 需开发 |
| HTTP API 挂在 DSH `webServer` 前缀 `/api/bili-study` 下；**插件代码里没有显式 token/鉴权检查** | `lib/index.js:23,411-598,621-627`；本机 GUI 仅监听 `127.0.0.1:56848` | 它不是远程共享入口；不要把开放端口到公网当「共享」方案 |

### 1.2 「有没有远端代码」的检索结果

对 `lib/{store,index,pipeline,analyze,bili,youtube}.js` 与 `client/client.js` 用关键词 `webdav|s3|aws|minio|r2|onedrive|dropbox|icloud|google drive|remote storage|云同步|cloud|backup|备份|snapshot|快照|rsync|zip|tar|restic|rclone` 检索：

- 命中仅两类：`backupUrls`（B 站视频/音频流的备用 URL，`lib/bili.js`）；`exports/` 的注释与清理逻辑（`lib/index.js:198-204`、`client/client.js` 存储说明）。
- **无**任何网络存储客户端、同步状态文件、导入/导出包、哈希清单、冲突处理、定时任务。

### 1.3 本机 DSH 环境与可用基础设施（只读实测）

| 项目 | 实测 | 说明 |
|---|---|---|
| `~/.dsh/` 目录 | `attachments`、`bili-study`、`bin`、`cache`、`dsh-runtimes`、`liveshare`、`llm-deepseek`、`profiles`、`remote-terminal`、`sessions`、`skills`、`state`、`storages`、`.credentials.yaml` 等 | DSH 自己的数据都在同一用户目录下 |
| `~/.dsh/storages` | 150 文件 / 10,922,895 B；含 `dsh-session-grove.json`、`dsh-context/`、`dsh-auto-session-grouper/`、`remote_config`、`session_projcache`、`workspace.json` 等 | 是 DSH 各类插件的「结构化存储」；**bili-study 没有用它** |
| `~/.dsh/attachments` | 38 文件 / 11,310,876 B；`v1/objects`、`v1/tmp` | 会话附件，与知识库无关 |
| `~/.dsh/sessions` | 92 文件 / 144,076,643 B | 会话日志（体量最大的 DSH 数据） |
| `~/.dsh/.credentials.yaml` | 存在，`version: 1` + `records:`（含 DeepSeek token、授权 grant 等；未打印值） | DSH 的凭据存储，**不是** bili-study 的 `settings.json` |
| 云客户端 | `~/.dsh` 外：无 OneDrive / Dropbox / Google Drive / iCloud Drive 目录，也没有运行中的对应进程 | 所以「同步文件夹」今天在这台机器上也没有现成落点 |
| 工具 | `git` 有；`tar` 为 bsdtar 3.5.2；`docker` 有；`uv` 有；**无 `rclone`、`aws`、`s3cmd`** | WebDAV/S3 不能用现成 CLI 兜底 |
| 环境变量 | 未发现 `OPENVIKING_*`；未发现 `WEBDAV|S3_|AWS_|R2_|DROPBOX|ONEDRIVE|NEXTCLOUD` 相关变量 | 没有可用的远端配置 |
| 运行时 | DSH runtime Node **v24.22.3**；系统 Node v26.13.1；`import('node:sqlite')` 可用（在本次执行环境实测 `DatabaseSync` 建表成功） | 将来做本地 FTS 索引的技术前提；**不代表现在有索引** |
| 插件注入情况 | 桌面 profile `package.json` 的 `dsh.profile.bundles` 含 `dsh-bili-study`、`@openviking/dsh-memory-plugin`、`dsh-session-grove`、`dsh-ssh-hosts` 等；**未装** `dsh-backup-sync` | 详见 §6、§7 |

---

## 2. 设计原则：为什么是 local-first，而不是云盘映射

1. **本地目录是唯一真相源（single source of truth）。** 远端是「快照 / 可丢弃副本 / 只读分享包」，不做第二套可写主库。好处：离线可用；冲突可判定；坏了可重建；不给 OpenViking / 云盘反向控制本地数据的机会。
2. **文本优先、媒体可选。** `library/` 的 99.79% 是媒体；默认包只含 8 个文本文件（当前 104,698 B），媒体用显式开关（`includeMedia`）或只同步原视频链接。媒体可重新下载（B 站接口 / yt-dlp），属于 `derivable`。
3. **快照，而不是实时双向同步。** 0.4 先把「导出 → 上传 → 新设备下载 → 预览 → 导入」做可靠；不承诺多端并发编辑、不承诺秒级同步。快照天然回避大多数文件级冲突。
4. **凭据与知识分离。** `settings.json`、`youtube-cookies.txt`、`.credentials.yaml`、SSH 私钥、云端 access token 永远不进包、不进日志、不进 `/status`；同步凭据放 DSH credentials（或进程环境）；包是明文，默认只放私有目录。
5. **可验证。** 每个条目、每个包都有 `sha256`；导入前先 dry-run（预览 added/updated/conflict/tombstone），导出不覆盖已有包；失败可回滚（先备份/先暂存再 rename）。
6. **单写者 + 显式归属。** 同一资料库同一时刻只让一台机器「写」（或人工串行）；多设备读同一份远端可以，但第一次写前必须先拉取并对账。
7. **诚实范围。** 0.4 不内置任何云账号 OAuth、不做实时协作、不做服务端、不做手机 App、不做自研加密。云连接器都做成可选适配器，失败不阻断本地使用。

---

## 3. 候选远端方案逐项评估

### 3.1 方案 A：本地目录 + 网盘同步（OneDrive / iCloud / Dropbox / Google Drive）

**怎么做**：把「要同步的目录」交给网盘客户端（用户已登录的桌面客户端），插件只把包写进这个本地文件夹。若要让**整个** `DATA_ROOT` 被同步，可设 `BILI_STUDY_HOME` 指向同步目录。

- 现状可行性：`BILI_STUDY_HOME` 已支持（`lib/store.js:6`），所以「整根目录同步」今天就能配；插件自身不会感知远端。
- 风险：
  - **凭据一起上云**：`settings.json` 的 `bili.cookie`、`youtube-cookies.txt` 与 `library/` 同级。整根同步会把 B 站/YouTube 登录态交给网盘（且云服务商可见明文）。**不应推荐**；若用户坚持，至少先删除/迁移凭据并确认客户端版本与共享设置。
  - **冲突副本**：Dropbox 明确说明多人/离线同时改同一文件时会生成 conflicted copy，需要手工合并（[Dropbox: What is a conflicted copy?](https://help.dropbox.com/organize/conflicted-copy)）。OneDrive 也有冲突/重命名行为；iCloud 没有公开的逐文件 merge 语义保证。插件无法控制这些「额外文件」的名字与位置。
  - **按需文件（Files On-Demand）**：OneDrive 的占位文件平时不占本地空间，首次打开时才下载；插件用 `fs.readFile` 读取未落盘的占位文件可能失败或触发下载（[Microsoft: Save disk space with OneDrive Files On-Demand](https://support.microsoft.com/en-us/onedrive/save-disk-space-with-onedrive-files-on-demand-for-windows)）。若 `BILI_STUDY_HOME` 放进 OneDrive，必须把资料库设为「始终保留在此设备上」。
  - **绝对路径**：`meta.files` 是绝对路径（`01-audit.md:170`）；同步到另一台机器后指向错误位置。
  - **大媒体与被限速/配额**：整库会随 720p/1080p 视频线性增长；免费额度易耗尽；移动网络上传代价高。
  - **本机现状**：没有安装任何网盘客户端 → **不能声称本机已可验证**。
- 结论：**手工复制到同步目录可配置做到；作为产品，0.4 只做「快照目录（snapshot folder）」这一种：用户选一个已存在的本地同步文件夹，插件写独立的 `bili-study-pack-*.zip`，不把 `DATA_ROOT` 整体交出去，不同步 settings。** 工作量：同步目录适配器很小（写包到本地路径 + 列目录）≈ 0.5 天，另计包格式本身。

### 3.2 方案 B：WebDAV（Nextcloud / 坚果云 / 群晖 / 绿联 / NAS）

**是什么**：基于 HTTP 的开放协议（RFC 4918），标准动词 `OPTIONS/PROPFIND/MKCOL/PUT/GET/DELETE`，通常 Basic Auth（应用专用密码）。Nextcloud 的基址形如 `/remote.php/dav/files/{user}/...`（[Nextcloud WebDAV 文档](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html)）；坚果云为第三方应用提供 WebDAV 应用密码（[坚果云帮助：Zotero 用 WebDAV 连坚果云](https://help.jianguoyun.com/?p=3168)）。

- **为什么优先**：协议简单、自托管/国内网盘均有支持、不需要引入 SDK；社区 `dsh-backup-sync` 已用**零 npm 依赖**的方式实现了 WebDAV Basic 上传/列出/下载/删除（见 §7.1），说明这条路在同生态里被验证过。
- **对接方式**：上传/下载**整个包文件**（`PUT`），而不是逐文件同步 → 冲突几乎消失；下载先到临时文件再校验 sha256 再改名为包；导入端解包并预览。
- **认证**：Basic + 应用密码；口令必须进 DSH credentials（0.4 需开发）或 fallback 到 0600 的独立文件；**不得**写进 settings.json。
- **限制**：不同服务商对单请求大小、单个文件上限、速率、WebDAV 方言有差异（`dsh-backup-sync` 自己记录了方言表并明确只依赖标准动词）；只支持 Basic 不支持 Digest；大文件（>数百 MB）不适合 0.4 的简单实现；需要用户自己会配 NAS/网盘 WebDAV。
- **结论**：**0.4 P1 首选远端适配器**（在「知识包」之后）。预估 2–3 人日（含假 WebDAV 测试服务器）+ 0.5 天 UI。

### 3.3 方案 C：S3 兼容（Cloudflare R2 / MinIO / Backblaze B2 等）

- **为什么**：对象存储天然适合「不可变快照」；R2 免费层 10 GB·月、Class A 100 万次/月、Class B 1000 万次/月、**出站流量免费**；标准存储 $0.0185/GB·月起（2027-01-01 起新订阅；旧订阅 $0.015 到 2027-03-15）（[Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)，读于 2026-12-20）。自托管 MinIO 无云费。
- **对接方式**：`PUT` 包对象到 `s3://bucket/bili-study/<packId>.zip`，旁置 `.sha256`；用 IAM / R2 Token 限定到单前缀的读写；支持生命周期规则自动清旧快照。
- **成本/工作**：Node 无内置 S3 客户端；要么引入 `@aws-sdk/client-s3`（破坏「零 npm 依赖」），要么自实现 SigV4（约 200–300 行，需 canonical request、时间戳、Region、path-style/virtual-hosted 差异、错误码处理；风险在于签名错与各家方言）。另外 `aws`/`rclone` 本机均无。**预估 3–5 人日。**
- **适配场景**：有 NAS（MinIO）/多台设备/愿意建 API Token 的进阶用户；不适合作为 0.4 首发（首发应最简、用户最多）。
- **结论**：**0.5 候选；0.4 不做**。可在 0.4 设计里预留 `target.kind` 与统一 `archiveStore` 接口，便于后续加适配器。

### 3.4 方案 D：Git 仓库

- **可做**：`git init` 一个只含文本的导出目录（`meta/transcript/summary/notes/cards/quiz/notes.md`），每次导出提交；远端用私有 GitHub/Gitee/自建 Git。天然有历史、diff、可回滚，文字笔记 diff 可读。
- **硬限制**：GitHub 阻止大于 **100 MiB** 的文件，更大需 Git LFS（[GitHub: 关于大文件](https://docs.github.com/zh/enterprise-cloud@latest/repositories/working-with-files/managing-large-files/about-large-files-on-github)）。本机两个 `video.mp4` 为 8.1 MB / 30 MB，常规 1080p 视频很容易越界；即便不越界，频繁改写的二进制也会让仓库膨胀、clone 变慢。
- **冲突**：Git merge 冲突对 JSON 不友好，插件没有逐字段合并；适合**单人单写者**，冲突时人工处理。
- **认证**：PAT / SSH key；PAT 进 DSH credentials 或系统 git credential helper；**绝不要把 token 写进 remote URL 再进包**。
- **结论**：**不作为产品内建同步**；保留「导出文本包 → 用户自己 git」这条外部路径；0.4 的 `scope=text` 包本身可以解包后直接进 Git。若 0.5 做适配器，优先级低于 WebDAV/S3。

### 3.5 方案 E：DSH 官方 SSH 主机 / 远程终端（组合用法）

本机现状：`dsh-ssh-hosts` 0.1.0（link 到工作区）是官方 `exec-host-ssh` 的**配置 UI**，不是同步工具：它不保存密码/私钥，不新建 SSH 栈；只是列出 `execHosts.list()`、测试连接、编辑官方 provider 配置行（读 `dsh-ssh-hosts/README.md:3,9-17,21-24,53-56`）。其 README 的 2026-12-20 实测显示注册了 `ssh-weikang`（可连，linux）与 `ssh-joliexu`（连接超时失败），共 2 台。`~/.dsh/remote-terminal/` 下另有 `remote ssh.cmd`、`term-askpass.cjs`、`term-secret.json` 等，服务于 DSH 自身的远程终端，与 bili-study 无耦合。

**可以怎么组合**：
1. **在远端主机上跑 DSH + dsh-bili-study**：用 SSH 执行主机把工作放到一台常开的 Linux/NAS 上；`library` 就落在那台机器的 `~/.dsh/bili-study`。多台客户端若都能连到同一台 DSH/同一主机，看到的是同一份数据 —— 但**这是「共用一个远端实例」，不是同步**；当前 DSH 的远程访问/配对与“两个客户端同时连同一主机”的用法不在本报告验证范围。
2. **用 SSH/SFTP 当传输通道**：`scp`/`rsync` 把 `library/` 文本产物推过去；或装 `rclone` 的 SFTP 后端。**没有**插件集成；需要用户自己写脚本。
3. **0.4 不做**「SSH 自动同步」；如果要复用，优先把包写到本地同步目录（A），或 WebDAV（B）——二者对非技术用户更简单，也不需要处理主机密钥、断线、权限。

**结论**：**「已在用 SSH 主机」是换机/共用的可配置路径，不是远端存储功能**；不列入 0.4 必须项。

### 3.6 方案 F：OpenViking（DSH 自身的记忆/上下文服务）

**本机现状（16:35–16:46 只读实测）**

| 项 | 实测 | 含义 |
|---|---|---|
| 服务 | Docker 容器 `openviking`，镜像 `ghcr.io/volcengine/openviking:latest`；健康检查 `GET http://127.0.0.1:1933/health` → `{"status":"ok","healthy":true,"version":"v0.5.9","auth_mode":"api_key"}` | 服务活着 |
| 数据 | `D:/openviking/`（bind mount 到容器 `/app/.openviking`）；`data/` 下有 `viking/`、`vectordb/`、`task_store/`、`_system/`；Docker named volumes `openviking-system`、`openviking-tasks` | 数据**在本机 D 盘**（Docker volume 在本机），目前不是「远端」；可改部署到别的机器后用 URL 连 |
| 配置 | `~/.openviking/ovcli.conf`：`url=http://127.0.0.1:1933` + `api_key`；`D:/openviking/ov.conf`：api_key 鉴权；embedding=`ollama qwen3-embedding:0.6b`，VLM=`qwen3:4b-instruct`，storage.vectordb=local、meta_store=sqlite | 依赖本机 Ollama/模型；配置为管理员本机 |
| 插件 | 桌面 profile 装了 `@openviking/dsh-memory-plugin` **1.0.9**；`MCP_SERVER_NAME="openviking"`（其 `config.mjs:11`），tool 前缀应为 `mcp__openviking__*`；bundle 带 5 个 skills（`openviking-memory`、`openviking-skills`、`openviking-rule-search` 等） | 说明文档存在，不代表工具可用 |
| 本会话工具 | 工具目录中**没有**任何 `mcp__openviking__*` 工具（本会话只有 `drawio` 与 `openviking` 两个 MCP server 的 resource 枚举；无 add_resource/search 工具） | **当前无法从本会话直接写资源** |
| MCP | `list_mcp_resources({server:'openviking'})` → `mcp-client(openviking): server is disconnected` | MCP 桥当前断开 |
| 资源 | 用 `ovcli.conf` 的 key 直接 `GET /api/v1/fs/ls?uri=viking://resources` 与 `.../viking://~/resources` 均返回 `result: []`；根只有 `viking://agent|resources|system|user`；`/api/v1/system/status` → initialized，user=administrator | **没有已导入的 Resources**；知识库目前只存在本地文件 |
| 队列 | `~/.openviking/pending/` 有 **1,294** 个文件（4,127,742 B）：`addMessage` 1,283 + `commitSession` 11；时间 12:58:47–16:14:44；hook-state 0、state 5 个 `ws-identity` | 有大量待重放写入；自动 capture 在排队 |
| 日志 | `docker logs --tail 200 openviking`：`status=401` × 59，集中在 `POST /api/v1/sessions/{session_id}/messages/batch`；另有 200 × 7 | **自动会话写入正在 401**，别把它当可靠同步 |
| CLI | 宿主机 PATH 无 `ov`/`ovcli`/`openviking`；`docker exec openviking sh -lc 'ov --help'` → `ov: not found`（镜像内只有 server 入口，CLI 没装） | 没有现成 CLI 可兜底；需走 HTTP API / SDK |
| 许可 | 容器 label：镜像 `org.opencontainers.image.license=AGPL-3.0`；DSH 插件 `package.json` 为 Apache-2.0 | 若将来把 OpenViking 集成进分发产品，需法务评估 AGPL 义务 |

**OpenViking 是干什么的**：它把 durable context 分三类 —— **memories**（事实/偏好/决策）、**resources**（导入的文档、网站、仓库、数据集、wiki）、**skills**（技能）。`viking://resources/` 是账号内共享资源，`viking://~/resources/` 是当前身份私有；资源通过 `add_resource` 导入（目录/文件/URL/Git），异步解析/索引，再 `search`/`find`/`read` 检索（[OpenViking: Resources and Data Organization](https://docs.openviking.ai/zh/features/resources/llms.txt)）。另有 OVPack 导出/导入/备份（`POST /api/v1/pack/export` 等，`include_vectors` 可选），可整棵子树打包（[OpenViking: OVPack API](https://docs.openviking.ai/zh/api/14-ovpack/llms.txt)）。

**适不适合存本插件的知识库？**

- **不适合当「主存储/唯一真相源」**：它是带 embedding/VLM 的检索服务，不是文件库；导入会被解析、分片、摘要，改回原文要读 `viking://` 文件/导出 OVPack；版本语义与本地 JSON 知识产物不是一对一；查询依赖服务与模型健康；当前实例还在 401/队列堆积状态。把原始 `library/` 唯一副本放进去，会把「本地坏了可重放」变成「服务挂了就麻烦」。
- **适合当「派生检索层 / Agent 共享层」**：把已定稿的 `notes.md` + `summary`（可选 `notes.json`）作为**只读派生副本**导入 `viking://resources/bili-study/<id>/`，让支持 OpenViking 的 Agent 用语义 `search` 找到、`read` 打开，再回到本地文件拿完整结构。检索层可以重建，不担负真相源。
- **可以对接的技术路径**（0.5+）：① HTTP API / Python SDK 调 `add_resource`（需确认 MCP 的 `add_resource` 工具在本会话是否暴露；本会话未暴露，且 MCP 断开）；② 或 `ov add-resource ./export-dir --to viking://resources/bili-study/<id>`（需先装 CLI；本机/容器均无）；③ 或走 OVPack 备份整个 `viking://resources/bili-study`。**0.4 不写任何 OpenViking 代码、不把 OpenViking 作为同步后端。**
- **如果 0.5 做**：前置条件是先把 MCP/401/队列修好（这属于 OpenViking 集成本身，不是本插件）；写入时只选 `scope=text` 且默认排除 `chat.json`（可能含私人提问），并告知用户「上传后内容会进入服务端及其模型链路」；默认不开启。

**结论**：**OpenViking ≠ 远端存储。当前不可依赖，定位为 0.5+ 可选「共享检索索引」；先修 401/MCP，再谈对接。**

### 3.7 方案 G：SQLite / 向量库（LanceDB / Chroma / sqlite-vec）

- 它们是**本地派生索引**，不是远端存储：可以由 `library/` 的 JSON 全量重建；丢失可接受。
- 现有插件无任何 SQLite/向量依赖；0.3.0 的「追问」是每次把 `notes`/`transcript` 文本拼进 prompt（`lib/index.js:150-162`；`lib/analyze.js:292` 起），不是向量检索。
- **SQLite over 网络盘是明确反模式**：SQLite 官方论坛的答复与 SQLite 文档长期提醒，WAL 模式下同一数据库的所有连接必须在同一主机、网络文件系统的锁与共享内存 mmap 不可靠，可能损坏（[SQLite Forum: WAL on network filesystems](https://www2.sqlite.org/forum/forumpost/bca2f674c58a5e23?raw)）。**如果将来加索引，索引文件绝不能放网盘/共享目录**；索引放本机 `~/.dsh/bili-study/index/`，网盘只同步可读的 `library/` 文本。
- LanceDB 是嵌入式向量库（文档自称 embedded、本地优先的形态，[LanceDB Embedded](https://docs.lancedb.com/enterprise/v1-17-0/basics/lancedb-embedded)）；`sqlite-vec` 是 SQLite 向量扩展（[asg017/sqlite-vec](https://github.com/asg017/sqlite-vec)）；两者都要新增依赖或二进制，且 0.4 的用户问题不是「检索不够好」，而是「数据在哪/怎么带走」。
- **结论**：**0.4 不做远端向量库；0.5 可评估本机 SQLite FTS5（Node 24 自带 `node:sqlite`）作为可重建检索索引。Chroma 等服务型向量库不推荐自托管（多一个服务、多一份数据）。**

### 3.8 方案 H：DSH attachments / `ctx.storage` / 其他 DSH 插件

| DSH 设施 | 是什么（来自本机已安装包/文档） | 能否当远端知识库 |
|---|---|---|
| `~/.dsh/attachments`（`@deepseek-ai/dsh-attachment*`） | 会话附件：图片被规范化存 `attachments/v1/objects`；**其他文件原样字节保存**、只读；不自动删除；用于把文件挂到 prompt，模型按需 `read` 保存路径；「audio and video have no dedicated handling」 | **不能**。设计目标是 prompt 附件、随会话引用，不是可管理资料库；没有标题/标签/版本/搜索/同步；不要把 library 搬进去。可用于「把导出的单个包作为文件附件分享到对话」 |
| `~/.dsh/storages` + `ctx.storageDomain`（`@deepseek-ai/dsh-storage*`） | 宿主端、非会话的 typed durable storage；需要 composition 同时挂 hub + backend（json 等）+ domain；DSH 自己的插件的域数据（grove、context、auto-grouper 等） | **不适合作为真相源**：0.3.0 没接入；它也不是远程存储；文件路径语义会把知识产物绑死在 DSH 内部。0.4 不迁移 |
| `dsh-session-grove`（0.4.0-beta.68） | 会话分组/归档/命名 profile；数据写 `.dsh/storages/dsh-session-grove.json` 等；**不改 workspaces/会话日志**；「数据与备份」文档只是讲它自己的分组记录 | **与知识存储无关**；最多用来给「学习会话」分组。不要把它当成库的备份 |
| `dsh-ssh-hosts`（0.1.0，本机 link） | 官方 SSH 执行主机设置页；见 §3.5 | 是换机执行入口，不是存储 |
| 社区 `dsh-backup-sync`（未安装） | 备份/恢复/换机同步插件；六模块：skills、plugin manifests、core config、memories、todos、sessions（opt-in）；支持 WebDAV Basic；tar.gz + sha256 sidecar；**明文、不加密**；导入有基线三方合并；云端只认自己命名的包 | **不覆盖 `~/.dsh/bili-study/library`**（不在它的模块里）；不能直接拿来当本插件备份。其 WebDAV 设计可借鉴（§7.1） |
| DSH credentials / `.credentials.yaml` | 见 §4.5 | 是放同步**口令**的地方，不是放知识的地方 |

**结论**：DSH 一侧没有「天然的远端知识库」可用；`attachments`、`storages`、`session-grove` 各有其用途，均不应作为 `library/` 的替代或远端。

### 3.9 方案比较总表（可行性排序）

| 排名 | 方案 | 用户群/场景 | 用于「远端存储」的适配度 | 冲突/一致性 | 凭证与加密 | 手机 | 预估工作量（含测试） | 结论 |
|---|---|---|---|---|---|---|---|---|
| 1 | **本地同步目录快照**（OneDrive/iCloud/Dropbox 的本地文件夹，用户自备客户端） | 普通用户；已有网盘 | 高：只写一个不可变包；不碰 DATA_ROOT 外的东西 | 快照不冲突；同名包不覆盖 | 依赖网盘；包明文 | 云盘 App 可预览 md（非 DSH 功能） | 0.5–1 天（不含包格式） | **0.4 P0–P1** |
| 2 | **WebDAV**（Nextcloud / 坚果云 / 群晖 / 绿联） | 自托管/NAS/国内网盘用户 | 高：整包 PUT/GET；可列远端包 | 快照；SHA-256 边车；下载校验 | Basic 应用密码 → DSH credentials；明文包 | 依赖对方客户端（Nextcloud App 等） | 2–3 天 | **0.4 P1** |
| 3 | **S3 兼容**（R2 / MinIO / B2） | 进阶用户、要生命周期/自动清理 | 高：对象存储天然适合快照；R2 免出站费 | 快照 + 版本 | Access Key/Secret（最小权限）；明文包 | 一般无原生阅读体验 | 3–5 天 | **0.5** |
| 4 | **Git 文本仓** | 极客；想要 diff/历史 | 中：仅文本；100 MiB 文件限制；二进制膨胀 | merge 冲突需人工 | PAT/SSH key；明文 | 可看 md（GitHub 移动端） | 1–2 天（若内建） | **0.5 之后 / 不内建** |
| 5 | **SSH 主机/远程终端**（远端装一份 DSH） | 已有远程主机的用户 | 低（不是同步，是换机/远端实例） | 无（单实例） | 由 SSH 承担 | 取决于远端访问 | 0（外部） | **今天可人工；不进 0.4** |
| 6 | **OpenViking resources** | 已用 OpenViking 的 Agent 共享 | 中：语义检索层，不是文件库；当前不可用 | 异步索引；非一对一 | API key + 服务端；数据上服务端 | 可有（其自身 UI） | 3–5 天 + 修服务 | **0.5+ 可选，非存储后端** |
| 7 | **SQLite / 向量库** | 本地检索 | 不是远端方案；索引不可放网盘 | — | — | — | 2–4 天 | **0.5 本地派生索引** |
| 8 | **DSH attachments / storages** | DSH 内部 | 不适配 | — | — | — | — | **不用** |

---

## 4. 推荐分层与 0.4 可落地设计

### 4.1 目标架构（local-first）

```text
┌──────────────────────────── 本机（唯一真相源） ────────────────────────────┐
│ DATA_ROOT/library/<id>/{meta,transcript,summary,notes,cards,quiz,chat}.json │
│                        notes.md  (+ audio/video/cover = 可选媒体，derivable)  │
│ DATA_ROOT/tombstones.json（0.4 新增：已删条目的删除日志，供同步判定）       │
│ DATA_ROOT/sync/state.json（0.4 新增：最近一次导出/同步的 packId 与哈希）    │
└───────────────┬─────────────────────────────────────────────────────────────┘
                │ (1) 读：白名单文本文件 + 计算 contentHash
                ▼
       pack builder（0.4 新增，lib/pack.js）
       • manifest.json（schemaVersion / packId / entries[contentHash, files] / tombstones）
       • 默认 scope=text；includeMedia 可选（不进默认包）
       • 硬排除：settings.json、youtube-cookies.txt、.credentials.yaml、models/、venv/、bin/、.*tmp
                ▼
      不可变 .zip 包（bili-study-pack-<UTC时间>-<短hash>.zip） + .sha256
                │
     ┌──────────┴───────────┬──────────────────┬──────────────────┐
     ▼                      ▼                  ▼                  ▼
  同步目录（P0–P1）       WebDAV（P1）        S3（0.5）        本地 exports/（始终）
  <syncFolder>/          https://nas/...     s3://bucket/...   DATA_ROOT/exports/
  用户自己的 OneDrive     Basic + 应用密码    SigV4 最小权限     （可选）
     │                      │                  │
     └──────────────┬───────┴──────────────────┘
                    ▼
        新设备：下载包 → 校验 sha256 → 解包到暂存 → dry-run 预览 → 用户确认 → 导入
        （冲突：不覆盖；提示「保留本机 / 用远端 / 两者都留」）
```

**关键取舍**：远端是**不可变快照**（append-only 的 `pack-*.zip`），不是「镜像当前目录」。这样：
- 不需要远端目录树同步 / 不需要删除传播；旧快照可保留作回滚；
- 两个设备同时导出不会争同一文件名（`packId` 带时间戳 + 随机/哈希后缀）；
- 导入是显式动作，有预览与校验；
- 远端只存「整包对象」，不需要 WebDAV 复杂 PROPPATCH/锁语义；S3 也能用生命周期规则。

### 4.2 知识包格式（0.4 草案，供 02 对齐）

**文件名**：`bili-study-pack-<YYYYMMDDTHHMMSSZ>-<8位随机hex>.zip`；同目录写同名 `.sha256`（内容：`<hex>  <文件名>`）。

**包内结构**（ZIP；UTF-8 文件名；解压后总大小 & 条目数设上限）：

```text
manifest.json
library/<safeId>/meta.json
library/<safeId>/transcript.json
library/<safeId>/summary.json
library/<safeId>/notes.json
library/<safeId>/cards.json
library/<safeId>/quiz.json
library/<safeId>/notes.md
library/<safeId>/chat.json            ← 默认不含；仅 includeChat=true（隐私，见 §5）
media/<safeId>/audio.m4a | video.mp4 | cover.webp   ← 仅 scope=text+media
tombstones.json
```

**`manifest.json` 草案**（字段名与 02 / schema-architect 对齐；若 02 定稿不同，以 02 为准）：

```json
{
  "schemaVersion": 1,
  "kind": "dsh-bili-study-pack",
  "packId": "20261220T164500Z-a1b2c3d4",
  "createdAt": "2026-12-20T16:45:00Z",
  "generator": { "name": "dsh-bili-study", "version": "0.4.0" },
  "scope": "text",
  "hashAlgorithm": "sha256",
  "contentHashRule": "sha256 over sorted(relPath + NUL + byteLength + NUL + bytes) of text artifacts, media excluded",
  "entries": [
    {
      "id": "BV1JHJD6fEU8-p1",
      "platform": "bilibili",
      "title": "降低认知负担，让文字折叠｜科研工具第二弹！TextFold 开发者实操",
      "updatedAt": "2026-12-20T07:33:00.000Z",
      "contentHash": "sha256:90e81dd051c1c59340bcb6a8b10d2a1164a1eded724dec76f6ad0a277c348c21",
      "files": ["meta.json", "transcript.json", "summary.json", "notes.json", "cards.json", "quiz.json", "notes.md"],
      "textBytes": 59433,
      "media": { "included": false, "policy": "derivable" }
    }
  ],
  "tombstones": [ { "id": "BV1xxxxxxxxx-p1", "deletedAt": "2026-12-20T08:00:00Z" } ],
  "excludes": ["settings.json", "youtube-cookies.txt", ".credentials.yaml", "models/**", "venv/**", "bin/**"],
  "includeChat": false
}
```

**实测哈希样例（本机此刻）**：

| 条目 | 默认文本文件数（不含 chat） | 默认文本字节 | contentHash（草稿算法，默认 scope=text） |
|---|---:|---:|---|
| `BV1JHJD6fEU8-p1` | 7 | 59,433 | `sha256:90e81dd051c1c59340bcb6a8b10d2a1164a1eded724dec76f6ad0a277c348c21` |
| `yt-dQw4w9WgXcQ` | 7 | 40,213 | `sha256:a44a0172029f99944502a779fa23c1acd88295cd10d6ab6b6cc0ea18883c30cf` |
| **默认两包合计** | **14** | **99,646** | 整包文本 `sha256:1a77e785ef25ca010089404217696d2f97937056376eeafbe31008e8f8707466` |
| （对照）含 `chat.json` | 8+8 | 104,698 → 16:49 时 104,756 | BV `…f0d8d2d1…`（62,565 B）／YT 16:35 时 `…4757a110…`（42,133 B；16:49 后 `meta.json` 被写入，hash 会变） |

> 哈希算法说明（可复现）：对每条视频取文本产物文件名升序，逐个 `h.update(filename + "\0" + len + "\0" + bytes)`；整包对 `(id + "/" + filename + "\0" + len + "\0" + bytes)`。实现前请把规则写进 02 的 schema 并加上测试向量；**不要**对 `meta.json` 内嵌的 `mtime`/`createdAt` 等易变字段之外的东西做未声明假设。

**`tombstones.json`**：`{ "schemaVersion": 1, "tombstones": [{ "id", "deletedAt" }] }`。删除时写；导入时若本地存在同 id 且没有更新的 `updatedAt`，向用户确认后删除；远端永不被删除，除非用户主动清旧快照。

**导入规则（`importPack(zipPath)`）**：
1. 校验 zip 结构：拒绝绝对路径、`..`、符号链接（若实现支持）、非 `library/`/`media/`/`manifest.json`/`tombstones.json` 之外的条目；限制条目数、单文件与总解压大小（防 zip bomb）。
2. 读 `manifest.json`：`kind`/`schemaVersion` 不符 → 拒绝并说明「此包来自更新/更旧版本」；`sha256` 与包旁 `.sha256` 不符 → 拒绝。
3. 解到 `DATA_ROOT/exports/.import-<packId>/` 暂存；按 `contentHash` 与本地比较：
   - 本地无该 id → `added`；
   - 本地有、`contentHash` 相同 → `unchanged`（跳过）；
   - 本地有、hash 不同 → `conflict`（**默认不覆盖**）；
   - 本地有、`updatedAt` 更新 → `local-newer`（默认保留本机）；
   - 包内 `tombstone` 对应的本地条目 → `would-delete`（需确认）。
4. 返回预览：`{ packId, counts:{added,unchanged,updated,conflict,localNewer,tombstone}, items:[...] }`。**只有用户确认后才改 `library/`**；改前先把将被覆盖/删除的目录备份到 `DATA_ROOT/exports/pre-import-<packId>/`（成功后可手动清理）。
5. 应用：逐条先写临时目录再 `rename` 进 `library/<id>`；若中途失败，已改条目留在备份中，界面报「部分导入」。
6. 冲突处理（0.4）：用户三选一 ——「用远端（本地先备份）」「保留本机」「两者都留（本地 id 加 `-conflict-<短hash>`）」；**不存在自动 LWW**。
7. 导入后重算索引、刷新 `/library`；`meta.files` 的相对路径规范化（见下）。

**媒体策略**：`scope=text`（默认）不打包音频/视频/封面。若 `meta.files` 含绝对路径：导出时**不带**；导入时清空 `files` 字段或改写为相对路径 `media/<id>/...`，绝不保留原机器 `C:/Users/...`。导入后 `meta.files` 里缺的媒体，可让用户 `video_study` 重新 ingest 或后期 `media` 包补传。

### 4.3 0.4 的最小 API 与设置（草案）

**HTTP（挂在现有 `/api/bili-study` 下，沿用 `{ok,value|error}` 风格）**：

| 方法/路径 | 输入 | 返回 / 行为 |
|---|---|---|
| `POST /storage/export-pack` | `{ ids?: string[], scope?: 'text'\|'text+media', includeChat?: boolean, target?: 'exports'\|'syncFolder' }` | 在 `exports/` 生成 `bili-study-pack-*.zip` + `.sha256`；返回 `{path, packId, bytes, entries, excludedSecrets:[...]}`。ids 缺省=全部。**不会**打包 settings/cookies。可选同时复制到配置的 `syncFolder` |
| `POST /storage/import-preview` | `{ path }` 或上传后的包 id | dry-run 结果（见上），不改数据 |
| `POST /storage/import-apply` | `{ path, packId, decisions?: {[id]:'remote'\|'local'\|'both'} }` | 先备份再应用；冲突未决策则 `ok:false` 带冲突列表 |
| `GET /storage/packs` | — | 本地 `exports/` 的包列表（文件名、大小、时间、sha256 可选） |
| `POST /storage/sync/run`（P1） | `{ direction: 'push'\|'pull'\|'list', targetId }` | 上传最新包 / 列远端 / 下载；返回进度或最终结果（0.4 同步执行，不做后台任务队列；大文件另论） |
| `GET/POST /storage/sync/config`（P1） | `{ kind:'syncFolder'\|'webdav', ... }`（密码字段**只写不读**） | 只回显 `configured:true/false`、地址、远端目录；**永不回密码** |

**鉴权注记**：现有 `/api/bili-study` 路由没有显式鉴权（`lib/index.js:411-598`），依赖 DSH 本地 GUI 会话；0.4 的新路由沿用同一模式，因此**不要把 DSH 端口直接暴露到公网**当共享。`/storage/import-apply` 这类会写 `library` 的接口仅从本机 GUI 调用；不做匿名上传端点。

**settings v3 增量（草案；0.4 只在有 `storage` 段时读写，不影响旧 v2 读取）**：

```json
{
  "schema": 3,
  "storage": {
    "syncFolder": "D:/OneDrive/bili-study-snapshots",
    "targets": [
      {
        "id": "nas-webdav",
        "kind": "webdav",
        "enabled": false,
        "url": "https://nas.example.com/remote.php/dav/files/me/bili-study/",
        "username": "dsh-bili",
        "secretRef": "BILI_STUDY_WEBDAV_PASSWORD",
        "remoteDir": "bili-study"
      }
    ],
    "keepPacks": 10,
    "autoExportAfterLearn": false,
    "includeMedia": false,
    "includeChat": false
  }
}
```

原则：**`secretRef` 只存引用名，不存口令值**；`/status` 不回显口令；连不上时本地功能不受影响。`autoExportAfterLearn` 默认 **false**（避免把半成品/失败产物推上去）；要自动化时只导出 `status=done` 成功的条目。

### 4.4 同步目录与 WebDAV 适配器行为

- **syncFolder**：只写 `exports/` 生成的不可变 zip，不写 `library/` 镜像；写入用「临时文件 → rename」；目标文件已存在则跳过或加后缀，不覆盖；`keepPacks` 仅清**自己命名的**旧包。**不要求**目录是空的（允许用户在云盘里已经有别的东西）。
- **WebDAV（P1）**：`PROPFIND` 列目录（Depth: 1）→ `PUT` 上传（可先写 `.part` 再 `MOVE` 成最终名，若服务端支持；否则 PUT 后回读 sha256 校验）→ `GET` 下载 → 校验 `.sha256`/重算 → 解包预览。只发 Basic（`Authorization: Basic base64(user:app-password)`）；**不强求** Digest、lock、PROPPATCH、版本；服务端返回 401/403/507/429 时有可读错误文案（「口令错误/空间不足/请求过多」）。超时与重试：只对幂等 GET 重试 1 次；PUT 重试前先 HEAD 比较大小/哈希，避免重复。
- **不做**：WebDAV 目录双向镜像（逐文件比较）、WebDAV 锁/ETag 乐观并发（0.4 用整包快照避免）。
- **冲突**：因为每次都是新 `packId` 文件，远端不会同名覆盖；「同一条视频在两台机器各自编辑」在导入时才判 `conflict`（内容哈希不同）。

### 4.5 认证与密钥管理：DSH credentials vs 环境变量 vs 文件

**已存在的 DSH credentials 能力（来自本机已安装的 `@deepseek-ai/dsh-credentials` / `dsh-credentials-local` README）**：

- 通过 `ctx.credentials` 服务（`inject` 声明 `credentials` 或 `ctx.get('credentials')`）使用，服务由 composition 加载；本机默认本地文件 `~/.dsh/.credentials.yaml`（实测存在）。
- **键引用（refs）**：`credentialRef('BILI_STUDY_WEBDAV_PASSWORD')`；`resolve(ref)` → `{value,source}`；`describe(ref)` → `{configured, source?, writable, masked?}`（**不返回值**）；`set(ref, value)` / `unset(ref)`。值永不出现在配置/诊断。解析优先级：**stored 文件 > 启动环境 > 项目 `.env` > harness-home `.env`**（stored 存在则环境变量不生效，要 unset 才回落）。
- **记录（records）**：以 `<scope>/<id>` 寻址，如 `credentialKey('dsh-bili-study','webdav')`；`readRecord`、`describeRecord`（configured/writable，不返回值）、`listRecords`（不返回值）、`modifyRecord(key, async cur => ({kind:'grant', payload:{...}}))`（唯一写路径，独占读改写）、`deleteRecord`。适合存「授权 grant / 多字段凭据」，如 `{url, username, password}`。
- **边界**：`.credentials.yaml` 只有 OS 用户可读，但 **agent 的工具进程以同一 OS 用户运行，所以它能读**——它不是对「同机 Agent」的隔离；不要假装是保险箱。它防的是明文进配置、日志、导出与分享包。
- **工作要做**：bili-study 现在没 inject `credentials`（`lib/index.js:15` 只有 `tools`；另有 `llm`、`agentDefaultModel`、`webServer`）；要用需在 0.4 加 `ctx.inject(['credentials'], ...)`、做可选降级（无该服务时不显示云端设置）。

**0.4 建议的密钥分层**：

| 用途 | 放哪 | 理由 |
|---|---|---|
| WebDAV / S3 同步口令、access key | **DSH credentials**（records 或 refs） + settings 只留 `secretRef` | 不进配置/包/日志；rotate 不改设置 |
| 用户手填的 WebDAV 口令 UI | 只写不读（`type=password`、保存后清空）；状态只显示「已保存」 | 防回显 |
| 无 credentials 服务时的 fallback | `DATA_ROOT/sync-credentials.json`（独占 0600）或环境变量 `BILI_STUDY_*`；**不进包** | 可用性；要明确标注不如 credentials |
| **绝对不要** | 写进 `settings.json`、`manifest.json`、URL（`https://user:pass@...`）、日志、错误栈、`/status`、任何导出 | 泄漏面 |
| 已有 B 站/YouTube Cookie | 维持现状（`settings.json` / `youtube-cookies.txt`）；**不打包、不同步** | 0.3.0 已明确「只保存在本机」（`README.md:48`） |

**加密**：0.4 的知识包**是明文**。可接受的做法：① 存放在**私有**的同步目录/私有桶（不要公开链接）；② 用网盘的服务端加密或 S3 SSE（服务商可见）；③ 要 E2E：外部用 [rclone crypt](https://rclone.org/crypt/)（在任意远端上做客户端加密）或 restic / 7z AES，把加密后的文件放进同步目录；④ 0.5 可评估「包级 AES-256-GCM + 用户口令」但**不在 0.4 自研**（口令恢复、nonce 管理、跨端兼容都是负担）。

### 4.6 0.4 明确的「做 / 不做」

**做（Must）**：
- [ ] 知识包导出（全部 / 多选；`scope=text` 默认；`includeMedia=false` 默认；`includeChat=false` 默认）→ `exports/`；manifest + sha256；硬排除 secrets/绝对路径。
- [ ] 导入预览（dry-run，只读）+ 确认导入（先备份、冲突不覆盖、可三选一）；`tombstones.json` 删除日志。
- [ ] 设置 → 存储与依赖：显示最近导出包、导出/导入入口、错误与空态、包大小与条数（沿用 0.3.0 的存储卡与无障碍规范）。
- [ ] `syncFolder`：写包到用户指定本地目录（这就是 OneDrive/iCloud/Dropbox 的对接方式）；「推送最新包 / 列出包」最小动作。
- [ ] 同步凭据只存 DSH credentials（或 0600 fallback），不在响应/日志。
- [ ] 测试：2 条样本打包 → 空 `BILI_STUDY_HOME` 导入；篡改字节→拒绝；冲突→不覆盖；secrets 不在包内；重复导入幂等。

**可做（Should，视排期）**：WebDAV 上传/列/下载（Basic）；导出后自动复制到 syncFolder（默认关）；`keepPacks` 清理。

**不做（0.4 明确排除）**：
- ❌ 内置 OneDrive / Google Drive / Dropbox / iCloud 的 OAuth 登录与 API 集成（每家一套 OAuth app 审核、token 刷新、速率/配额策略；成本高、隐私面大）。
- ❌ 实时双向同步 / 文件监听 / 后台常驻守护进程 / 多端并发编辑合并（LWW/CRDT）。
- ❌ 自建云 / 服务端 / 公网分享链接 / 多用户权限系统；手机 App。
- ❌ 同步 `models/`、`venv/`、`settings.json`、cookies、`.credentials.yaml`；迁移整库到新机器的一键换机（可在 0.5 用包 + 文档完成）。
- ❌ 自研应用层加密 / 密钥托管；S3 适配器；OpenViking 写入；向量库/嵌入检索（本地 FTS 也仅在 0.5 评估）。
- ❌ 与 `dsh-backup-sync` / SSH 主机 / `dsh-session-grove` 深度集成。

**验收草案（0.4 P0，可逐条手测）**：

| # | 验收 | 通过标准 |
|---|---|---|
| 1 | 导出全部（默认 scope=text） | `exports/` 出现 `bili-study-pack-*.zip` 与 `.sha256`；`unzip -l` 仅 manifest + 2×7 文本（不含 chat）+ tombstones；**无** settings/cookies/媒体/绝对路径 |
| 2 | 在空 `BILI_STUDY_HOME` 导入 | `/library` 恢复 2 条，标题/统计正确；`notes.md` 可读；`meta.files` 无原机绝对路径 |
| 3 | 篡改一个字节再导入 | 校验失败，明确报「sha256 不匹配」，**不写** library |
| 4 | 同一条两边都改后导入 | 预览显示 `conflict`，默认不覆盖；选择「保留本机」后本地不变｜「用远端」前已备份 |
| 5 | 删除后导出 → 新设备导入 | tombstone 使旧条目在确认后被删；无确认则不删 |
| 6 | Secret 检查 | 对 `.zip` 解包全文与二进制搜 `SESSDATA`、`youtube-cookies`、`api_key`、`password`、`C:/Users` 均不命中（测试用假值） |
| 7 | 无凭据可离线用 | 不配置同步时，本地功能与 0.3.0 等价；同步入口清晰可见但可选 |
| 8 | `/status`、日志、错误 | 不出现任何口令/密钥；只回配置状态 |

---

## 5. 带宽、成本、隐私与生命周期

**大小/带宽（按当前 2 条实测估算）**

| 内容 | 字节 | 说明 |
|---|---:|---|
| 默认文本包（2 条，不含 chat，zip 前） | 99,646 B ≈ 97 KiB | 默认；压缩后通常更小 |
| 含 chat 的文本（2 条） | 104,698 B（16:49 复测 104,756 B） | `includeChat=true` 才带 |
| 媒体（2 条） | 49,476,589 B ≈ 47.2 MiB | 默认**不**打包；按视频大小线性增长 |
| 整个 `library/` | 49,581,287 B（16:49 复测 49,581,345 B） | 媒体 = 99.79%；文本 = 0.21% |
| 全部 `DATA_ROOT`（含 models+venv） | 约 833 MB | **不同步**：模型/venv 可在新机重建 |

在 10 Mbps 上行、约 50 MB 的情况下上传整库 ≈ 40 秒；文本包可忽略不计。若 20 个 30 MB 视频的库，整库 600 MB → 10 Mbps 约 8 分钟，网盘免费额度也会吃紧。**结论：默认文本、媒体按需、`keepPacks` 默认 10 个、旧包自动清理只清自己命名的。**

**隐私/合规（0.4 必须写进 UI 文案）**

- 包是**明文**；包含视频标题、作者、逐字稿、AI 总结、笔记、题目、时间戳 —— 可能含个人信息、未公开内容、第三方版权内容。默认只放**私有**位置，不要公开分享链接。
- `chat.json`（提问与回答）可能含用户私人上下文 → **0.4 默认不进包**（`includeChat=false`）；用户明确勾选才带。
- **硬排除**：`settings.json`（B 站 `SESSDATA`）、`youtube-cookies.txt`、`.credentials.yaml`、`.env`、任何 token、`export` 日志。导出前做「关键词扫描 + 文件名白名单」双重检查（对测试假值断言）。
- 不得把「本地明文」说成「加密」。产品文案：`本机明文；云端由你选择的存储/网盘保护；需要端到端加密请自行用 rclone crypt 等`。
- 用户主动删除：本机删除 + tombstone（并提示「已上传的旧快照不会自动删除，需要到同步目录/远端清理」）；0.4 不自动删远端。
- 版权：逐字稿/摘要来自第三方视频；包只用于个人学习备份/分享给亲友，不用于公开再分发（与 0.3.0 的既有边界一致）。
- 合规：面向国内用户时，网盘/云服务的使用受各服务条款约束；不要把 Cookie 或账号密码作为「分享内容」。

**手机/多设备**

- 0.4：**多设备**= 另一台装了 DSH + bili-study 的电脑（同样 Windows/macOS/Linux 桌面）。新设备「导入包」即可；手机不是目标。
- 把文本包放进 OneDrive/iCloud 后，手机端云盘 App 可以**预览 Markdown 文本**（只读、不是 DSH 面板、没有时间戳跳转/闪卡交互）；这只能算副作用，不能作为「支持手机」宣传。真正的移动端（只读静态 HTML 包/分享链接）留给 0.5+ 与 04-sharing。
- **多设备并发**：0.4 只支持「同一时刻一台写」。规则：开始学习/编辑前点「拉取最新」→ 导入 → 再在本机操作；结束点「导出并推送」。若两台都改了，导入预览报冲突，人工选。不要把它当 Obsidian/iCloud 那种无感同步。

---

## 6. 分阶段路线与工作量（估算，未排期）

| 阶段 | 内容 | 依赖 | 预估（人日） | 出口标准 |
|---|---|---|---:|---|
| **0（现在）** | 可配置变通：外部复制文本产物到同步目录；`BILI_STUDY_HOME` 换根（不建议整根同步）；外部 git | 无 | 0（用户自理） | 不把「手工拷贝」宣传成功能 |
| **0.4.0 – P0** | `manifest.json` 规范 + `lib/pack.js`（导出、校验、解包、内容哈希、tombstone）；`POST /storage/export-pack`、`/storage/import-preview`、`/storage/import-apply`；设置页入口；测试（打包、篡改、冲突、空库导入、secret 扫描） | 02 schema 定稿；`library` 现有格式 | **2.5–3.5** | §4.6 验收 1–8 全过 |
| **0.4.1 – P1** | `syncFolder` 配置与推送/列表；DSH credentials 接入（`ctx.inject(['credentials'])`、refs/records + 不回显）；WebDAV Basic 适配器（PUT/GET/PROPFIND + sha256 校验 + 假服务器测试）；`keepPacks` | 0.4.0；credentials API 实测 | **2.5–3.5** | 对 OneDrive 同步目录 / Nextcloud 或坚果云各做一次真实往返（需用户凭据）；失败可读 |
| **0.5 – P2** | S3 兼容（R2 / MinIO；SigV4，可先只支持 path-style）；或者引入可选依赖；定时/导出后自动推送（默认关）；本地 SQLite FTS5 索引（不进同步） | 用户需求验证；依赖/体积策略决定 | **3–5**（S3）+ **2–3**（FTS） | 真实桶往返；索引可重建；不破坏零依赖承诺或明确改为可选依赖 |
| **0.5+ – 可选** | OpenViking 只读检索层（先修 401/MCP；`add_resource` 导入 compiled md；权限与隐私开关）；OVPack 备份；E2E 加密集成（rclone crypt/restic 文档化，不自研） | OpenViking 服务稳定 | **3–5**（OpenViking）+ 1–2（加密 docs/集成） | 只在显式 opt-in；不可用时本地无影响 |
| **不排期** | OneDrive/Dropbox/Google OAuth 原生集成；实时双向同步；手机 App；多用户协作 | — | — | 明确不做，除非用户需求变化 |

**推荐顺序的理由**：P0 的包是「0.4 一切价值的载体」，也是「导出一次就能拿去手工同步」的最低成本交付；syncFolder 让普通用户零配置用到网盘；WebDAV 给国内/自托管用户；S3 与 OpenViking 服务的是少数进阶用户，放到用户验证之后。**先做快照与恢复，后做适配器；永远不先做实时同步。**

---

## 7. 风险与未知

### 7.1 已知风险（需在 0.4 设计/文案/测试中处理）

| 风险 | 影响 | 缓解 |
|---|---|---|
| 整根 `DATA_ROOT` 同步会泄漏 Cookie / cookies.txt | 账号被盗、隐私 | 禁止整根同步作为推荐；包白名单 + 排除清单 + secret 扫描；文案明确 |
| 用户把包放到公开分享/公开桶 | 逐字稿、AI 笔记、聊天被公开 | 默认私有；UI 提醒；`includeChat=false`；不要自动生成公开链接 |
| 网盘冲突副本/重命名/占位文件（Dropbox、OneDrive Files On-Demand） | 读失败、出现重复副本、同步延迟 | 包是独立快照文件；不用 `DATA_ROOT` 当云目录；OneDrive 需「始终保留在此设备」；不依赖网盘实时一致 |
| 旧快照含已删除内容 | 用户以为删干净了 | 删除时提示「旧快照需自行清」；`keepPacks`；不自动传播远端删除；文档说明 |
| 包内 JSON/绝对路径/平台差异 | 跨机导入失败 | 相对路径、UTF-8、`schemaVersion`；Windows/macOS 路径统一正斜杠；测试空 `BILI_STUDY_HOME` 导入 |
| 冲突处理错判（hash 相同但语义不同；或时间戳不可靠） | 覆盖用户编辑 | **不自动合并**；hash 不同即 conflict；`updatedAt` 仅参考不作自动删除依据 |
| 包被篡改/zip bomb | 数据损坏或 DoS | sha256 校验；条目/大小上限；路径穿越拒绝；解到暂存后预览；不执行包内任何内容 |
| DSH credentials 与 agent 同用户可读 | 不是隔离边界 | 不宣传为安全隔离；仅避免明文进日志/包；高敏用户用 OS 级隔离/独立账号 |
| Windows `chmod 0600` 语义弱 | 目前 settings/cookie 靠同用户 ACL | 本机实测 ACL 仅 Administrator；文档如实说「本机明文」；不改 OS 安全模型 |
| WebDAV 服务方方言/限额/429/507 | 上传失败、半截包 | 先 `.part` + 校验；只认自己命名的包；错误可读；不在失败时删本地；显式重试 |
| S3 SigV4 自实现 bug / 依赖体积 | 签名错、兼容性差 | 0.5 再做；可用假 S3（MinIO）测；或评估可选依赖 |
| 成本不确定（R2 2027 涨价、网盘免费额度变化） | 用户费用 | 不写死价格承诺；UI 只显示包大小；文档注明价格读于 2026-12-20 |
| 媒体版权 / 隐私 | 版权与合规 | 默认不带媒体；只做个人备份；不公开分发 |
| 插件 HTTP API 无显式鉴权 | 若把 DSH 端口暴露则有风险 | 不把插件 API 当共享入口；共享交给 04-shared 的导出包/只读产物；远程访问走 DSH 自身的连接鉴权 |
| OpenViking 现状不稳定（401、1294 pending、MCP 断开） | 若 0.4 依赖它会失败 | 0.4 不依赖；0.5 先验收服务健康；只做可选派生层 |
| OpenViking 服务端 AGPL-3.0 | 分发集成时的许可义务 | 仅作为可选外部服务文档化；不内嵌代码；法务确认前不打包分发 |

### 7.2 未知 / 未验证（诚实边界）

1. **未做任何真实远端读写**：本机没有配置 WebDAV/S3 凭据，没有网盘客户端，也没有 `rclone`；上述 WebDAV/S3/网盘结论来自文档 + 同生态插件（`dsh-backup-sync`）的公开实现说明，**不是**本机实测的往返。
2. **未验证坚果云/群晖/Nextcloud 的当前方言与限额**；坚果云等对 WebDAV 第三方应用的策略可能变化；需要用户在 0.4.1 实测。
3. **未验证 DSH credentials 在 bili-study 这种 link 插件里 `inject(['credentials'])` 的运行时可用性**（只读了包文档 + 本机 `.credentials.yaml` 存在）；0.4 实现第一步需做最小探针。
4. **未验证 OneDrive 占位文件在 `BILI_STUDY_HOME` 下对插件读取的具体表现**（本机没装 OneDrive）；结论来自 Microsoft 文档，属于已知语义。
5. **未验证 OpenViking 的写入路径**（只读 GET；没有 `ov` CLI、MCP 断开、本会话无 `mcp__openviking__*` 工具）；队列 1294 与 401 的原因未定位（可能与本机同时多个 DSH 会话/凭据有关），属于 OpenViking 集成问题，不在本插件内修复。
6. **未测试多台机器同时写、长断网恢复、超大数据包（>1 GB）与长时间稳定性**；0.4 设计明确「单写者、快照、小包」。
7. **手机端/浏览器端真实体验未验证**；只提示云盘 App 可预览 md 的可能，不承诺。
8. **价格/政策有时效性**（R2 价格读于 2026-12-20，文中已记日期）；GitHub 100 MiB 限制来自其文档。
9. **DSH 宿主是否有「官方远端存储」抽象**：本次只读了 `dsh-storage` / credentials / attachment 的 README；未发现可用的远程 backend（shipped backends 是 json 等本地型）；若宿主未来提供，0.4 的 `archiveStore` 接口可对接。

---

## 8. 参考资料（读于 2026-12-20）

**官方/厂商文档**

- Microsoft Support — [Save disk space with OneDrive Files On-Demand for Windows](https://support.microsoft.com/en-us/onedrive/save-disk-space-with-onedrive-files-on-demand-for-windows)（按需文件、占位/在线缓存语义）
- Dropbox Help — [What is a conflicted copy?](https://help.dropbox.com/organize/conflicted-copy)（同时编辑/离线后编辑 → conflicted copy，需手工合并）
- Nextcloud Developer Manual — [Basic File & Folder Operations (WebDAV)](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html)（`/remote.php/dav/files/{user}/...`，Basic/app password）
- IETF — [RFC 4918: HTTP Extensions for WebDAV](https://datatracker.ietf.org/doc/rfc4918/)（协议基础）
- 坚果云帮助 — [如何在 Zotero 中设置 WebDAV 连接到坚果云](https://help.jianguoyun.com/?p=3168)（第三方应用密码实例）
- Cloudflare Docs — [R2 Pricing](https://developers.cloudflare.com/r2/pricing/)（10 GB·月免费、Class A/B 免费额度、出站免费、$0.0185/GB·月新价 2027-01-01 起）
- GitHub Docs — [关于 GitHub 上的大文件](https://docs.github.com/zh/enterprise-cloud@latest/repositories/working-with-files/managing-large-files/about-large-files-on-github)（单文件 >100 MiB 需 LFS）
- rclone Docs — [Crypt](https://rclone.org/crypt/)（客户端加密；作为外部端到端加密选项）
- Obsidian Help — [同步安全和隐私](https://obsidian.md/zh/help/sync/security)（端到端加密的第三方对照；非本插件依赖）
- SQLite Forum — [WAL on network filesystems](https://www2.sqlite.org/forum/forumpost/bca2f674c58a5e23?raw)（同一 DB 的 WAL 连接须同主机；网络盘不可靠）
- LanceDB Docs — [LanceDB Embedded](https://docs.lancedb.com/enterprise/v1-17-0/basics/lancedb-embedded)；GitHub — [asg017/sqlite-vec](https://github.com/asg017/sqlite-vec)（本地向量检索候选）
- OpenViking Docs — [Resources and Data Organization](https://docs.openviking.ai/zh/features/resources/llms.txt)（resources/skills 分区、`add-resource`、Watch、ACL 语义）与 [OVPack API](https://docs.openviking.ai/zh/api/14-ovpack/llms.txt)（导出/导入/备份、`include_vectors`、`_ovpack/`）

**本机与仓库内证据**

- `dsh-bili-study/lib/store.js:6-93`、`lib/index.js:15,23,150-206,223-249,411-598,606-627`、`lib/analyze.js`（摘要/笔记/卡片/题目/导出结构）、`README.md:33-49,51-59,128-133`
- `dsh-bili-study/docs/design/01-audit.md:132-180`（存储事实、绝对路径、无锁、notes.md 过期、delete 只删目录）
- `dsh-bili-study/docs/design/02-product-spec.md:592-700`（存储与依赖 tab、0.3.0 不做「更改数据目录/导出包」）
- `dsh-gap-research/round2/_readmes/Arlenman__dsh-backup-sync.md:239-278,346-358`（同生态 WebDAV 实现：仅 Basic、标准动词、sha256 边车、明文 tar.gz、只认自己命名的包、六模块不含 bili-study）
- `dsh-ssh-hosts/README.md:3,9-24,53-56,59-77`（官方 exec-host 薄 UI、无凭据、2 台主机实测）
- `~/.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin/{README.md,config.mjs}`；`~/.dsh/profiles/desktop/package.json`（bundle 列表）
- `~/.dsh/profiles/desktop/node_modules/dsh-session-grove/README.zh.md:58-60`（仅分组记录，写 `.dsh/storages/`）
- DSH 安装内文档：`@deepseek-ai/dsh-credentials/README.md`（refs/records、describe 不回值、优先级）、`dsh-credentials-local/README.md`（本地文件为默认、同用户可读）、`dsh-attachment/README.md`（附件定位）、`dsh-storage/README.md`（宿主端 typed storage）
- 本机实测输出：OpenViking `/health`、`/api/v1/system/status`、`/api/v1/fs/ls`；`docker inspect openviking`、`docker logs`；`~/.openviking/pending`；`~/.dsh` 各目录体积；`~/.dsh/bili-study/library` 逐文件大小与文本哈希（见 §9）

---

## 9. 附录：本机实测数据与复现方法

### 9.1 样本库（2026-12-20 16:35–16:50，只读）

| 条目 | 平台 | 文本文件（8 个）字节 | 媒体文件 | 媒体字节 | 备注 |
|---|---|---:|---|---:|---|
| `BV1JHJD6fEU8-p1` | bilibili | 62,565（不含 chat 59,433） | audio.m4a 4,050,155；video.m4s 3,867,495；video.mp4 8,114,080 | 16,031,730 | whisper 转写 84 段；summary/notes/cards(18)/quiz(11)/chat(1)/notes.md |
| `yt-dQw4w9WgXcQ` | youtube | 42,133（不含 chat 40,213）⚠ | audio.m4a 3,447,032；video.mp4 29,969,207；cover.webp 28,620 | 33,444,859 | 字幕 61 段；cards(23)/quiz(10)/chat(1)/notes.md |
| **合计** | — | **104,698**（不含 chat **99,646**） | — | **49,476,589** | library 总计 49,581,287 B / 22 文件；**媒体 99.79%** |

> 另有 `models/` 486,212,387 B（1 个 small 模型）、`venv/` 297,625,264 B（3,816 文件）、`bin/` 空、`exports/` 不存在。`settings.json` 已存在（16:13:22 修改），含 `schema:2`、`bili`、`youtube`、`transcribe`、`provider`、`model`；`bili.cookie` 为空、`youtube.cookiesPath` 为空、无 `youtube-cookies.txt`（本次核对）。
>
> ⚠ **并发写入提示（16:49 复测）**：在本报告调研期间，`yt-dQw4w9WgXcQ/meta.json` 从 3,885 B 变为 **3,943 B**（mtime 2026-12-20T08:49:49.041Z，新增 `tags` 字段；`meta.updatedAt` = `2026-12-20T08:49:49.040Z`），`chat.json` 仍 1,978 B；`library` 合计从 49,581,287 变 49,581,345 B（文本 104,698→104,756）。说明同轮其他任务也在读写样本库 → **任何哈希/大小都是时点值，必须按当时内容重算**；这正是 0.4 要「整条快照 + contentHash，不信 mtime」的现实理由。

### 9.2 复现命令（只读；Windows PowerShell）

```powershell
# 目录结构（不打印设置内容）
Get-ChildItem "$env:USERPROFILE\.dsh\bili-study" -Force | Select-Object Name
# 每条视频的文本 vs 媒体字节（Node）
node -e "const fs=require('fs'),p=require('path'),os=require('os');const L=p.join(os.homedir(),'.dsh','bili-study','library');for(const id of fs.readdirSync(L)){const d=p.join(L,id);const a=fs.readdirSync(d);const t=a.filter(f=>!/\.(mp4|m4s|m4a|webp)$/i.test(f));console.log(id,t.reduce((s,f)=>s+fs.statSync(p.join(d,f)).size,0),a.length)} "
# OpenViking 健康（不需要 key）
Invoke-WebRequest http://127.0.0.1:1933/health -UseBasicParsing | Select-Object -Expand Content
# OpenViking 资源列表（key 只从 ovcli.conf 读入变量；不要打印）
$k = (Get-Content "$env:USERPROFILE\.openviking\ovcli.conf" -Raw | ConvertFrom-Json).api_key
$h = @{ Authorization = "Bearer $k" }
(Invoke-WebRequest 'http://127.0.0.1:1933/api/v1/fs/ls?uri=viking://resources' -Headers $h -UseBasicParsing).Content
# pending 队列类型（不打印消息正文）
Get-ChildItem "$env:USERPROFILE\.openviking\pending" -File | ForEach-Object { (Get-Content $_.FullName -Raw | ConvertFrom-Json).type } | Group-Object | Select-Object Name,Count
# 本机是否有云客户端/远端 CLI
Get-Command rclone,aws,s3cmd,git,tar,docker -ErrorAction SilentlyContinue | Select-Object Name,Source
```

### 9.3 与 peer 文档的接口约定（写给后续实现）

- 与 `docs/knowledge/02-knowledge-schema.md` 对齐：`assets` 用 **bundle 相对路径**、`sha256`、`retention: keep|derivable|regenerate`；不可变内容哈希用于同步去重；**不存绝对路径与签名 URL**。本文件 §4.2 的 `contentHash`、`packId`、`tombstones` 即按此约定；若 02 定稿字段名不同，**以 02 为准**并同步改 `lib/pack.js`。
- 与 `docs/knowledge/04-sharing.md` 的分工：本文件负责「数据怎么出本机、怎么到另一台机器」；「人能怎么看、Agent 怎么检索、导出给朋友/Anki/Obsidian 的格式、分享权限」在 04；本文件只提供底层「只读文本包」作为共享载体。
- 与 `docs/knowledge/01-kb-management.md`：标签/主题/编辑/复习状态属于 01；若 01 新增非视频文件（如主题页、编辑后的笔记），0.4 的 pack 应把它们纳入白名单或明确排除（建议 0.4 只包「平台视频条目」；其他扩展 0.5 再议）。

---

*文档结束 · docs/knowledge/03-remote-storage.md · v1 · 2026-12-20 · 只读调研，未改产品代码*
