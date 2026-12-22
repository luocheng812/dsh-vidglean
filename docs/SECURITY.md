# 安全（SECURITY）

> 适用于 dsh-vidglean（观笺）0.6.x。本文说明威胁模型、凭据怎么处理、路径与外部输入的安全边界，以及怎么报告漏洞。实现细节以源码与 [ARCHITECTURE.md](ARCHITECTURE.md) §8 / §11 为准。
> 一句话：**这是一个本地单用户 DSH 插件，不是面向公网的多租户服务**。它的安全边界依赖 DSH Web 本身的访问控制与运行账户的隔离。

## 1. 威胁模型

### 1.1 部署假设

- 插件只跑在**用户自己的机器**上，由 DSH 在本地 profile 里加载；数据根是用户主目录下的 `~/.dsh/vidglean`（`DSH_HOME` / `VIDGLEAN_HOME` 可改）。
- HTTP API 挂在 DSH 自己的 `webServer` 上，前缀 `/api/vidglean`：**同源、不额外鉴权**。谁能在浏览器 / 本机访问 DSH Web，谁就能调用它（包括读资料库、改设置、导入知识包、看 Cookie 配置状态）。鉴权由 DSH Web 负责，插件不重做一套。
- DSH Web 默认只应监听回环 / 受信网络；**不要把 DSH Web 或 `/api/vidglean` 暴露到公网、反向代理成无鉴权的公开服务，也不要多人共享同一个 DSH 实例并期望插件隔离用户**。真要远程访问，请用 SSH 隧道 / VPN + DSH 自己的访问控制。
- 插件不提供服务端、不做统计、不上传遥测；LLM 调用走 DSH 注入的 `ctx.llm`（由用户的 provider 配置决定），下载走 B 站公开 web API 与 yt-dlp。
- 运行权限 = 启动 DSH 的 OS 用户权限。插件不是沙箱，也不能防止同账户下的恶意进程。

### 1.2 资产

| 资产                                                                  | 位置                                                       | 敏感性                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------- |
| B 站登录态（Cookie / SESSDATA、uid / uname）                          | DSH 凭据库 `dsh-vidglean/bilibili`                         | 高：可代表用户操作 B 站                         |
| YouTube cookies.txt 全文                                              | DSH 凭据库 `dsh-vidglean/youtube-cookies`                  | 高：含 `youtube.com` / `google.com` 会话 cookie |
| 非敏感设置                                                            | `~/.dsh/vidglean/settings.json`（schema 3，权限尽量 0600） | 低：模型 / 代理 / 语言 / 模型选择等             |
| 学习数据（meta、transcript、summary、notes、cards、quiz、chat、媒体） | `~/.dsh/vidglean/library/<id>/`                            | 中：可能含个人学习记录与视频内容                |
| 任务记录、导出快照、分块缓存                                          | `jobs/`、`exports/`、`cache/<id>/`                         | 低-中：内容副本                                 |
| 运行期下载的二进制 / 模型                                             | `bin/yt-dlp`、`models/`                                    | 低：从官方 release / HF 下载并校验              |

### 1.3 攻击面（我们关心的）

1. **不可信输入**：恶意或畸形的 B 站 / YouTube / 任意 yt-dlp 站点 URL、yt-dlp 的 `-J` JSON、字幕文本（json3 / vtt / srt）、视频标题 / 作者 / 简介、LLM 返回的内容、导入的知识包。
2. **同机其他进程 / 浏览器页面**：本机其它用户、恶意网页（CSRF / DNS rebinding 之类）能否借同源 API 或本机文件读走凭据。
3. **凭据落盘**：Cookie 是否意外写进 `settings.json`、日志、知识包、导出、错误消息。
4. **路径穿越 / 删除越界**：由 id、知识包里的 item id、导入目录、快照文件名等造成的越界读写。
5. **供应链**：npm 依赖、首次使用时下载的 yt-dlp 与 Whisper 模型、yt-dlp 自身的行为。
6. **外部服务**：B 站非官方 API、YouTube、yt-dlp 支持站点的可用性与内容；不是本插件的安全边界之内，但接口变化可能导致数据 / 错误消息不可控。

### 1.4 不在范围内（明确不承诺）

- 不做多用户 / 租户隔离、不加密本地学习数据（依赖 OS 账户与磁盘加密，例如 BitLocker / FileVault）。
- 不防有权访问你 OS 账户的人、不防已攻破的 DSH 进程、不防恶意 DSH 插件。
- 不对抗 DRM / 付费墙 / 会员专属内容；需要登录 / DRM 的站点不保证可用。
- 不保证 LLM 输出的事实正确性（AI 内容可能出错，全部带时间戳可回查，但不等于事实核验）。
- 不做前端 CSP 注入 / 独立页面；客户端运行在 DSH Web 里，CSP 由宿主管（见 §8）。
- 不承诺对抗本机拥有权限的恶意软件或物理接触者。

## 2. 凭据处理

### 2.1 存在哪、长什么样

- **只存 DSH 凭据库**（`ctx.get('credentials')` 的 owner-defined grant 记录），一共两条，key 固定：

  | key                            | payload 形状                                  | 内容                                        |
  | ------------------------------ | --------------------------------------------- | ------------------------------------------- |
  | `dsh-vidglean/bilibili`        | `{ version: 1, cookie, uid, uname, savedAt }` | B 站 Cookie 串（当前只保留登录所需项）      |
  | `dsh-vidglean/youtube-cookies` | `{ version: 1, content, savedAt }`            | 用户粘贴 / 选择的 Netscape cookies.txt 全文 |

- 写入走 `credentials.modifyRecord(key, () => ({ kind: 'grant', payload }))`；清除走 `deleteRecord`。 `settings.json`（schema 3）**只存非敏感设置**：`asrModel`、`language`、`keepMedia`、`youtubeProxy`、`youtubeMaxHeight`、`genericProxy`、`genericMaxHeight`、`youtubeBrowser`（浏览器名，非凭据）、`provider` / `model`、`biliUid` / `biliUname`（显示用昵称 / uid，不含 Cookie）。
- `POST /settings` 有**白名单**（`HTTP_WRITABLE_SETTINGS`），Cookie / 文件路径之类的键直接被 400 拒绝（`BAD_SETTING`）：「登录 Cookie 请用扫码或专用导入接口」。登录入口只有：B 站扫码 / SESSDATA（`POST /bili-qr` / `/bili-sessdata`）、YouTube cookies（`POST /youtube-cookies`）或设置面板里的对应表单。
- 凭据服务不可用时：写入抛 `CREDENTIALS_UNAVAILABLE`，不假装保存成功；读取只返回空（不会回退到不安全存储）。旧的 schema 2 明文（`settings.json` 里的 `cookie` / `youtube.cookiesPath`）启动时一次性迁入凭据库并把 settings 重写为 schema 3；**凭据服务不可用时迁移记为 blocked，旧明文保留原样以免丢失**，并在 `/status` / `/storage` 的 `credentials.migration` 里如实显示；此时旧字段仍是唯一持有者，用户应修好 credentials 服务后重试迁移，或手工清除旧字段（见 §2.4）。
- 旧版本用户主目录下的 `youtube-cookies.txt`：迁移时读入凭据库，若路径就是这份遗留文件则删除；不再有「填 cookies.txt 路径」的持久设置（旧字段仅作迁移输入）。

### 2.2 临时 cookies 文件：0600、用后即删、只给 YouTube

yt-dlp 需要一个 Netscape cookies 文件路径，不能直接把内容塞进命令行（会进进程表 / 日志）。所以：

- `withTempYoutubeCookies(dataRoot, content, fn)`（`src/host/settings/cookie-files.js`）把内容写到数据根下的 `.yt-cookies-<pid>-<随机>.txt`：`fs.writeFile(..., { mode: 0o600 })` 并再 `chmod(0o600)`（Windows 上 chmod 基本无效，靠用户目录 ACL）；文件名带 pid + 8 字节随机数，防撞名。
- 文件只在 `fn(cookiesFile)` 调用期间存在；`finally` 里 `fs.rm(force: true)`，成功、失败、取消都删。所有 yt-dlp 调用都在这个范围内（元数据 / 字幕 / 媒体 / 封面 / `/yt-test` 连通性测试），不会把路径泄露到别处。
- **只对 YouTube 用**：`opIngest` 只有在平台是 `youtube`（或 URL 明确是 YouTube）时才把 `secrets.youtube.content` 交给适配层；B 站与 generic 站点拿不到 YouTube cookies（`capabilities.acceptsYoutubeCookies` 为 false；`needsYoutubeCookies(input)` 守门）。B 站 Cookie 只走 B 站 API 的 self-hosted 请求；不会传给 yt-dlp。
- 崩溃 / 断电残留：启动时 `settingsStore.cleanupStaleTempCookies()` 删除 **mtime 超过 24 小时** 的 `.yt-cookies-` 文件；`POST /storage/clean` 在有运行中任务时拒绝，否则清掉这些临时文件与 `library/**/*.part`（不动 library 成品 / 模型 / 设置 / 凭据）。
- **不进**：`settings.json`、`meta.json`、`summary.json`、知识包（导出 / 导入都不带 cookie）、`notes.md`、`exports/` 快照、job 记录（job 的 `params` 只有 action 参数，没有 Cookie）、日志 / 错误消息。发给 LLM 的 prompt 只是视频标题 / 简介 / 转写 / 笔记，不含 Cookie。

### 2.2b 从本机浏览器读取 YouTube 登录态（`youtubeBrowser`）

- 设置 → YouTube 可选择一个本机浏览器（`''|chrome|edge|firefox|brave|chromium|opera|vivaldi`），**只保存浏览器名** `settings.youtubeBrowser`（非敏感、无 Cookie 值）；也可一边选浏览器一边点「读取该浏览器并测试」（`POST /yt-test {proxy, browser}`）。
- 真正读取由 yt-dlp 完成：`netArgs()` 在没有 cookies 文件时加 `--cookies-from-browser <browser>`，yt-dlp 子进程自己访问本机浏览器 Cookie 数据库；**插件不复制、不解析、不落盘、不上传** 浏览器 Cookie 值，也不经 `/status`、`/account` 返回它们。若同时配置了 cookies.txt，cookies 文件优先（`youtubeCookieSource`）。
- 已知边界：Chrome / Edge 运行时可能锁住 Cookie 数据库（`YOUTUBE_COOKIE_DB_LOCKED`），Windows 上可能 DPAPI 解密失败（`YOUTUBE_COOKIE_DECRYPT`），或找不到数据库（`YOUTUBE_COOKIE_DB_MISSING`）；提示完全退出该浏览器（含后台托盘）/ 换 Firefox / 仍不行就手动导入 cookies.txt。该方式不提供超出浏览器自身安全模型（本机用户可读）的保护；共享机器请用独立系统账户或改用 cookies.txt。
- 若浏览器正被 yt-dlp 读取，插件不缓存也不记录 Cookie 内容；错误消息只带错误码与指引，不带 Cookie 值。

### 2.3 凭据在代码里怎么流动

- 读取统一经 `runtime/state.js` 的 `readSecrets()`（`loadSettings()` 拿不到 Cookie；它只读 settings.json）。只有 ops / account 路由这些真正需要的地方才调。
- `/status` / `/account` / `/storage` **只返回布尔 / 字节数 / uid / uname**（如 `hasCookie`、`youtube.cookiesConfigured`、`bytes`），**不返回 Cookie 内容**。`/storage` 里也有 `credentials.keys` 这两个 key 名。
- `GET /video`、`GET /library`、知识包、`meta.json` 投影都不包含凭据；B 站扫码响应只在扫码会话期间给出 `qrcode URL` / 二维码（一次性），轮询成功后才把 cookie 写进凭据库。
- 调试 / 排障时**不要把完整 Cookie、SESSDATA 值、cookies.txt 贴进 issue、聊天或日志**；只看「是否已配置」「长度 / 字节数」「登录校验是否成功」。本仓库的代码不在日志里打印 Cookie；你自己加日志时也遵守这一点（DSH 的工具输入 / 输出也可能被日志插件采集）。

### 2.4 清除与轮换

- B 站：设置 → B 站 → 退出登录（`POST /bili-logout`，删 `dsh-vidglean/bilibili` 并清 uid / uname）或重新扫码 / 重新导入 SESSDATA 覆盖。
- YouTube：设置 → YouTube → 清除 cookies（`POST /youtube-cookies { clear: true }`）；或重新粘贴 / 选择文件覆盖。
- 怀疑泄露：立即在 B 站 / Google 账号里登出该会话（B 站改密 / 退出所有设备；Google 改密 / 撤销会话），然后重新导入新的凭据。插件不保存历史凭据；轮换后旧值不会被继续使用。
- 若曾开启迁移阻断：确认 `~/.dsh/vidglean/settings.json` 里不再有旧 `cookie` / `youtube.cookiesPath` 字段（旧字段残留属迁移未完成，按 §2.1 处理）。

## 3. 网络与 TLS

- **B 站**：直接 `fetch` / `node:https` 打 `api.bilibili.com`、`passport.bilibili.com` 等；只带用户配置的 B 站 Cookie + 固定 UA / referer。**不走**用户设置的 `youtubeProxy`（该代理只用于 YouTube / generic 的 yt-dlp 与模型 / yt-dlp 下载）。B 站该部分不受 `HTTPS_PROXY` 影响；需要代理访问 B 站时要在 OS / 进程环境层解决（当前实现无 B 站专用代理设置，见 §8 已知缺口）。
- **YouTube / generic**：yt-dlp 子进程接受 `--proxy`；代理来源：generic 优先 `genericProxy` → 然后按 YouTube 的 `youtubeProxy` → 环境 `HTTPS_PROXY` / `https_proxy` / `ALL_PROXY` / `all_proxy` → 自动探测本机常见端口（7890 / 7897 / 10809 / 1080，仅 `127.0.0.1` TCP 探活）。代理 URL 在 `POST /settings` 校验格式。
- **yt-dlp 二进制下载**：从 yt-dlp 官方 GitHub release 固定版本（`YTDLP_VERSION`）下载到 `bin/`，并拉 `SHA2-256SUMS` 做 SHA-256 比对；校验清单缺失或不匹配抛 `YTDLP_CHECKSUM` 并删除 `.part`。下载走同一代理（`HttpsProxyAgent`），重定向最多 5 次，超时可取消。可用 `VIDGLEAN_YTDLP_BIN` 指向你自己信任的 yt-dlp 二进制——插件会直接执行它，**如果你指到恶意二进制，那是你自己的选择**。
- **Whisper 模型 / VAD 下载**：从 Hugging Face（或 `HF_ENDPOINT` 指定的镜像）下载到 `models/`；每个文件按 pinned 的**大小 + SHA-256** 校验，失败删掉临时文件并抛错（模型文件校验失败 / `ASR_FAILED`）。`HF_ENDPOINT` 是信任边界：镜像由你指定，插件只保证校验和一致。
- **TLS**：Node 自带 `fetch` / https 默认校验证书；模型下载用 `https-proxy-agent`。yt-dlp 调用默认校验证书；环境变量 `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1` 会给 yt-dlp 加 `--no-check-certificates`——**仅限你明确信任的网络 / 代理调试，不要长期开着**，也不要写进文档示例之外的配置。
- **LLM**：请求由 DSH 的 `ctx.llm.stream` 发出，使用当前 profile 的 provider / 默认模型或设置里选的 provider + model；插件不接触 API key（key 在 DSH 侧）。发给模型的是视频元数据、转写稿、笔记摘要与你的问题。
- **无遥测**：没有独立云端；除上述下载、B 站 API、yt-dlp 要到访的站点、LLM provider 外，插件不发网络请求。
- SSRF 说明：B 站 / YouTube / generic 的 URL 是用户主动给的；generic 会交给 yt-dlp 访问任意 http(s) 站点。这是功能而非漏洞——**不要把这个 API 暴露给不可信调用方**，否则他们可以借它探测你本机可达的网络。

## 4. 路径安全与文件写入

### 4.1 视频 id：safeId 与 videoDir

- `store.safeId(id)`：把任意字符串里的非 `[a-zA-Z0-9_-]` 字符换成 `_`，截断到 80 字符；空结果抛错。所有磁盘目录名 / 快照文件名的 id 都必须先过它。
- `store.videoDir(id)` = `join(LIB_DIR, safeId(id))`；空 id / 归一后为空直接抛错，永不会解析到 `LIB_DIR` 本身。
- 本地 id 的生成规则：B 站 `<BV…>-p<page>`；YouTube `yt-<11位id>`；generic `web-<host>-<hash>`（去掉 utm 等跟踪参数再哈希）。它们天然满足 safeId 形式；旧目录（旧 hash 别名）按已有目录优先返回。
- 写入：`atomicWrite` 先写同目录下的 `<file>.<pid>.<ts>.<rand>.tmp` 再 `rename`；`meta.json` 在 0.6.0 起有**跨进程文件锁**（`library/<id>/.meta.lock`，见 §8），其它产物文件（summary/notes/cards/quiz/chat）仍由进程内队列串行、无跨进程锁。
- **不要用字符串前缀校验路径**：Windows 用 `\` 而 POSIX 用 `/`。本仓库统一用 `path.relative` + `isAbsolute`，两侧都成立。

### 4.2 删除（opDelete）与导出快照

- 删除前：要求 `id` 非空；若有任何 job（读或写）还在跑这个视频则拒绝——按 `params.id` 或由 `url` 归一化出的目标键（`jobTargetKey`：`yt-<id>`、`<BV>-p<n>`、generic `web-…`）比对，所以 URL 启动的 ingest / learn 也会被拦。`videoDir(params.id)` 之后用 `path.relative(LIB_DIR, dir)` 证明 `rel` 非空、不是 `.`、不以 `..` 开头、不是绝对路径，否则抛 `bad path`。
- 删除范围：该视频目录（递归）+ 由 id 派生的 `exports/<safeId>-<action>.json` 快照（严格正则 `^<id>-(ingest|summary|notes|cards|quiz|learn).json# 安全（SECURITY）

> 适用于 dsh-vidglean（观笺）0.6.x。本文说明威胁模型、凭据怎么处理、路径与外部输入的安全边界，以及怎么报告漏洞。实现细节以源码与 [ARCHITECTURE.md](ARCHITECTURE.md) §8 / §11 为准。
> 一句话：**这是一个本地单用户 DSH 插件，不是面向公网的多租户服务**。它的安全边界依赖 DSH Web 本身的访问控制与运行账户的隔离。

## 1. 威胁模型

### 1.1 部署假设

- 插件只跑在**用户自己的机器**上，由 DSH 在本地 profile 里加载；数据根是用户主目录下的 `~/.dsh/vidglean`（`DSH_HOME` / `VIDGLEAN_HOME` 可改）。
- HTTP API 挂在 DSH 自己的 `webServer` 上，前缀 `/api/vidglean`：**同源、不额外鉴权**。谁能在浏览器 / 本机访问 DSH Web，谁就能调用它（包括读资料库、改设置、导入知识包、看 Cookie 配置状态）。鉴权由 DSH Web 负责，插件不重做一套。
- DSH Web 默认只应监听回环 / 受信网络；**不要把 DSH Web 或 `/api/vidglean` 暴露到公网、反向代理成无鉴权的公开服务，也不要多人共享同一个 DSH 实例并期望插件隔离用户**。真要远程访问，请用 SSH 隧道 / VPN + DSH 自己的访问控制。
- 插件不提供服务端、不做统计、不上传遥测；LLM 调用走 DSH 注入的 `ctx.llm`（由用户的 provider 配置决定），下载走 B 站公开 web API 与 yt-dlp。
- 运行权限 = 启动 DSH 的 OS 用户权限。插件不是沙箱，也不能防止同账户下的恶意进程。

### 1.2 资产

| 资产                                                                  | 位置                                                       | 敏感性                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------- |
| B 站登录态（Cookie / SESSDATA、uid / uname）                          | DSH 凭据库 `dsh-vidglean/bilibili`                         | 高：可代表用户操作 B 站                         |
| YouTube cookies.txt 全文                                              | DSH 凭据库 `dsh-vidglean/youtube-cookies`                  | 高：含 `youtube.com` / `google.com` 会话 cookie |
| 非敏感设置                                                            | `~/.dsh/vidglean/settings.json`（schema 3，权限尽量 0600） | 低：模型 / 代理 / 语言 / 模型选择等             |
| 学习数据（meta、transcript、summary、notes、cards、quiz、chat、媒体） | `~/.dsh/vidglean/library/<id>/`                            | 中：可能含个人学习记录与视频内容                |
| 任务记录、导出快照、分块缓存                                          | `jobs/`、`exports/`、`cache/<id>/`                         | 低-中：内容副本                                 |
| 运行期下载的二进制 / 模型                                             | `bin/yt-dlp`、`models/`                                    | 低：从官方 release / HF 下载并校验              |

### 1.3 攻击面（我们关心的）

1. **不可信输入**：恶意或畸形的 B 站 / YouTube / 任意 yt-dlp 站点 URL、yt-dlp 的 `-J` JSON、字幕文本（json3 / vtt / srt）、视频标题 / 作者 / 简介、LLM 返回的内容、导入的知识包。
2. **同机其他进程 / 浏览器页面**：本机其它用户、恶意网页（CSRF / DNS rebinding 之类）能否借同源 API 或本机文件读走凭据。
3. **凭据落盘**：Cookie 是否意外写进 `settings.json`、日志、知识包、导出、错误消息。
4. **路径穿越 / 删除越界**：由 id、知识包里的 item id、导入目录、快照文件名等造成的越界读写。
5. **供应链**：npm 依赖、首次使用时下载的 yt-dlp 与 Whisper 模型、yt-dlp 自身的行为。
6. **外部服务**：B 站非官方 API、YouTube、yt-dlp 支持站点的可用性与内容；不是本插件的安全边界之内，但接口变化可能导致数据 / 错误消息不可控。

### 1.4 不在范围内（明确不承诺）

- 不做多用户 / 租户隔离、不加密本地学习数据（依赖 OS 账户与磁盘加密，例如 BitLocker / FileVault）。
- 不防有权访问你 OS 账户的人、不防已攻破的 DSH 进程、不防恶意 DSH 插件。
- 不对抗 DRM / 付费墙 / 会员专属内容；需要登录 / DRM 的站点不保证可用。
- 不保证 LLM 输出的事实正确性（AI 内容可能出错，全部带时间戳可回查，但不等于事实核验）。
- 不做前端 CSP 注入 / 独立页面；客户端运行在 DSH Web 里，CSP 由宿主管（见 §8）。
- 不承诺对抗本机拥有权限的恶意软件或物理接触者。

## 2. 凭据处理

### 2.1 存在哪、长什么样

- **只存 DSH 凭据库**（`ctx.get('credentials')` 的 owner-defined grant 记录），一共两条，key 固定：

  | key                            | payload 形状                                  | 内容                                        |
  | ------------------------------ | --------------------------------------------- | ------------------------------------------- |
  | `dsh-vidglean/bilibili`        | `{ version: 1, cookie, uid, uname, savedAt }` | B 站 Cookie 串（当前只保留登录所需项）      |
  | `dsh-vidglean/youtube-cookies` | `{ version: 1, content, savedAt }`            | 用户粘贴 / 选择的 Netscape cookies.txt 全文 |

- 写入走 `credentials.modifyRecord(key, () => ({ kind: 'grant', payload }))`；清除走 `deleteRecord`。 `settings.json`（schema 3）**只存非敏感设置**：`asrModel`、`language`、`keepMedia`、`youtubeProxy`、`youtubeMaxHeight`、`genericProxy`、`genericMaxHeight`、`youtubeBrowser`（浏览器名，非凭据）、`provider` / `model`、`biliUid` / `biliUname`（显示用昵称 / uid，不含 Cookie）。
- `POST /settings` 有**白名单**（`HTTP_WRITABLE_SETTINGS`），Cookie / 文件路径之类的键直接被 400 拒绝（`BAD_SETTING`）：「登录 Cookie 请用扫码或专用导入接口」。登录入口只有：B 站扫码 / SESSDATA（`POST /bili-qr` / `/bili-sessdata`）、YouTube cookies（`POST /youtube-cookies`）或设置面板里的对应表单。
- 凭据服务不可用时：写入抛 `CREDENTIALS_UNAVAILABLE`，不假装保存成功；读取只返回空（不会回退到不安全存储）。旧的 schema 2 明文（`settings.json` 里的 `cookie` / `youtube.cookiesPath`）启动时一次性迁入凭据库并把 settings 重写为 schema 3；**凭据服务不可用时迁移记为 blocked，旧明文保留原样以免丢失**，并在 `/status` / `/storage` 的 `credentials.migration` 里如实显示；此时旧字段仍是唯一持有者，用户应修好 credentials 服务后重试迁移，或手工清除旧字段（见 §2.4）。
- 旧版本用户主目录下的 `youtube-cookies.txt`：迁移时读入凭据库，若路径就是这份遗留文件则删除；不再有「填 cookies.txt 路径」的持久设置（旧字段仅作迁移输入）。

### 2.2 临时 cookies 文件：0600、用后即删、只给 YouTube

yt-dlp 需要一个 Netscape cookies 文件路径，不能直接把内容塞进命令行（会进进程表 / 日志）。所以：

- `withTempYoutubeCookies(dataRoot, content, fn)`（`src/host/settings/cookie-files.js`）把内容写到数据根下的 `.yt-cookies-<pid>-<随机>.txt`：`fs.writeFile(..., { mode: 0o600 })` 并再 `chmod(0o600)`（Windows 上 chmod 基本无效，靠用户目录 ACL）；文件名带 pid + 8 字节随机数，防撞名。
- 文件只在 `fn(cookiesFile)` 调用期间存在；`finally` 里 `fs.rm(force: true)`，成功、失败、取消都删。所有 yt-dlp 调用都在这个范围内（元数据 / 字幕 / 媒体 / 封面 / `/yt-test` 连通性测试），不会把路径泄露到别处。
- **只对 YouTube 用**：`opIngest` 只有在平台是 `youtube`（或 URL 明确是 YouTube）时才把 `secrets.youtube.content` 交给适配层；B 站与 generic 站点拿不到 YouTube cookies（`capabilities.acceptsYoutubeCookies` 为 false；`needsYoutubeCookies(input)` 守门）。B 站 Cookie 只走 B 站 API 的 self-hosted 请求；不会传给 yt-dlp。
- 崩溃 / 断电残留：启动时 `settingsStore.cleanupStaleTempCookies()` 删除 **mtime 超过 24 小时** 的 `.yt-cookies-` 文件；`POST /storage/clean` 在有运行中任务时拒绝，否则清掉这些临时文件与 `library/**/*.part`（不动 library 成品 / 模型 / 设置 / 凭据）。
- **不进**：`settings.json`、`meta.json`、`summary.json`、知识包（导出 / 导入都不带 cookie）、`notes.md`、`exports/` 快照、job 记录（job 的 `params` 只有 action 参数，没有 Cookie）、日志 / 错误消息。发给 LLM 的 prompt 只是视频标题 / 简介 / 转写 / 笔记，不含 Cookie。

### 2.2b 从本机浏览器读取 YouTube 登录态（`youtubeBrowser`）

- 设置 → YouTube 可选择一个本机浏览器（`''|chrome|edge|firefox|brave|chromium|opera|vivaldi`），**只保存浏览器名** `settings.youtubeBrowser`（非敏感、无 Cookie 值）；也可一边选浏览器一边点「读取该浏览器并测试」（`POST /yt-test {proxy, browser}`）。
- 真正读取由 yt-dlp 完成：`netArgs()` 在没有 cookies 文件时加 `--cookies-from-browser <browser>`，yt-dlp 子进程自己访问本机浏览器 Cookie 数据库；**插件不复制、不解析、不落盘、不上传** 浏览器 Cookie 值，也不经 `/status`、`/account` 返回它们。若同时配置了 cookies.txt，cookies 文件优先（`youtubeCookieSource`）。
- 已知边界：Chrome / Edge 运行时可能锁住 Cookie 数据库（`YOUTUBE_COOKIE_DB_LOCKED`），Windows 上可能 DPAPI 解密失败（`YOUTUBE_COOKIE_DECRYPT`），或找不到数据库（`YOUTUBE_COOKIE_DB_MISSING`）；提示完全退出该浏览器（含后台托盘）/ 换 Firefox / 仍不行就手动导入 cookies.txt。该方式不提供超出浏览器自身安全模型（本机用户可读）的保护；共享机器请用独立系统账户或改用 cookies.txt。
- 若浏览器正被 yt-dlp 读取，插件不缓存也不记录 Cookie 内容；错误消息只带错误码与指引，不带 Cookie 值。

### 2.3 凭据在代码里怎么流动

- 读取统一经 `runtime/state.js` 的 `readSecrets()`（`loadSettings()` 拿不到 Cookie；它只读 settings.json）。只有 ops / account 路由这些真正需要的地方才调。
- `/status` / `/account` / `/storage` **只返回布尔 / 字节数 / uid / uname**（如 `hasCookie`、`youtube.cookiesConfigured`、`bytes`），**不返回 Cookie 内容**。`/storage` 里也有 `credentials.keys` 这两个 key 名。
- `GET /video`、`GET /library`、知识包、`meta.json` 投影都不包含凭据；B 站扫码响应只在扫码会话期间给出 `qrcode URL` / 二维码（一次性），轮询成功后才把 cookie 写进凭据库。
- 调试 / 排障时**不要把完整 Cookie、SESSDATA 值、cookies.txt 贴进 issue、聊天或日志**；只看「是否已配置」「长度 / 字节数」「登录校验是否成功」。本仓库的代码不在日志里打印 Cookie；你自己加日志时也遵守这一点（DSH 的工具输入 / 输出也可能被日志插件采集）。

### 2.4 清除与轮换

- B 站：设置 → B 站 → 退出登录（`POST /bili-logout`，删 `dsh-vidglean/bilibili` 并清 uid / uname）或重新扫码 / 重新导入 SESSDATA 覆盖。
- YouTube：设置 → YouTube → 清除 cookies（`POST /youtube-cookies { clear: true }`）；或重新粘贴 / 选择文件覆盖。
- 怀疑泄露：立即在 B 站 / Google 账号里登出该会话（B 站改密 / 退出所有设备；Google 改密 / 撤销会话），然后重新导入新的凭据。插件不保存历史凭据；轮换后旧值不会被继续使用。
- 若曾开启迁移阻断：确认 `~/.dsh/vidglean/settings.json` 里不再有旧 `cookie` / `youtube.cookiesPath` 字段（旧字段残留属迁移未完成，按 §2.1 处理）。

## 3. 网络与 TLS

- **B 站**：直接 `fetch` / `node:https` 打 `api.bilibili.com`、`passport.bilibili.com` 等；只带用户配置的 B 站 Cookie + 固定 UA / referer。**不走**用户设置的 `youtubeProxy`（该代理只用于 YouTube / generic 的 yt-dlp 与模型 / yt-dlp 下载）。B 站该部分不受 `HTTPS_PROXY` 影响；需要代理访问 B 站时要在 OS / 进程环境层解决（当前实现无 B 站专用代理设置，见 §8 已知缺口）。
- **YouTube / generic**：yt-dlp 子进程接受 `--proxy`；代理来源：generic 优先 `genericProxy` → 然后按 YouTube 的 `youtubeProxy` → 环境 `HTTPS_PROXY` / `https_proxy` / `ALL_PROXY` / `all_proxy` → 自动探测本机常见端口（7890 / 7897 / 10809 / 1080，仅 `127.0.0.1` TCP 探活）。代理 URL 在 `POST /settings` 校验格式。
- **yt-dlp 二进制下载**：从 yt-dlp 官方 GitHub release 固定版本（`YTDLP_VERSION`）下载到 `bin/`，并拉 `SHA2-256SUMS` 做 SHA-256 比对；校验清单缺失或不匹配抛 `YTDLP_CHECKSUM` 并删除 `.part`。下载走同一代理（`HttpsProxyAgent`），重定向最多 5 次，超时可取消。可用 `VIDGLEAN_YTDLP_BIN` 指向你自己信任的 yt-dlp 二进制——插件会直接执行它，**如果你指到恶意二进制，那是你自己的选择**。
- **Whisper 模型 / VAD 下载**：从 Hugging Face（或 `HF_ENDPOINT` 指定的镜像）下载到 `models/`；每个文件按 pinned 的**大小 + SHA-256** 校验，失败删掉临时文件并抛错（模型文件校验失败 / `ASR_FAILED`）。`HF_ENDPOINT` 是信任边界：镜像由你指定，插件只保证校验和一致。
- **TLS**：Node 自带 `fetch` / https 默认校验证书；模型下载用 `https-proxy-agent`。yt-dlp 调用默认校验证书；环境变量 `VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1` 会给 yt-dlp 加 `--no-check-certificates`——**仅限你明确信任的网络 / 代理调试，不要长期开着**，也不要写进文档示例之外的配置。
- **LLM**：请求由 DSH 的 `ctx.llm.stream` 发出，使用当前 profile 的 provider / 默认模型或设置里选的 provider + model；插件不接触 API key（key 在 DSH 侧）。发给模型的是视频元数据、转写稿、笔记摘要与你的问题。
- **无遥测**：没有独立云端；除上述下载、B 站 API、yt-dlp 要到访的站点、LLM provider 外，插件不发网络请求。
- SSRF 说明：B 站 / YouTube / generic 的 URL 是用户主动给的；generic 会交给 yt-dlp 访问任意 http(s) 站点。这是功能而非漏洞——**不要把这个 API 暴露给不可信调用方**，否则他们可以借它探测你本机可达的网络。

## 4. 路径安全与文件写入

### 4.1 视频 id：safeId 与 videoDir

- `store.safeId(id)`：把任意字符串里的非 `[a-zA-Z0-9_-]` 字符换成 `_`，截断到 80 字符；空结果抛错。所有磁盘目录名 / 快照文件名的 id 都必须先过它。
- `store.videoDir(id)` = `join(LIB_DIR, safeId(id))`；空 id / 归一后为空直接抛错，永不会解析到 `LIB_DIR` 本身。
- 本地 id 的生成规则：B 站 `<BV…>-p<page>`；YouTube `yt-<11位id>`；generic `web-<host>-<hash>`（去掉 utm 等跟踪参数再哈希）。它们天然满足 safeId 形式；旧目录（旧 hash 别名）按已有目录优先返回。
- 写入：`atomicWrite` 先写同目录下的 `<file>.<pid>.<ts>.<rand>.tmp` 再 `rename`；`meta.json` 在 0.6.0 起有**跨进程文件锁**（`library/<id>/.meta.lock`，见 §8），其它产物文件（summary/notes/cards/quiz/chat）仍由进程内队列串行、无跨进程锁。
- **不要用字符串前缀校验路径**：Windows 用 `\` 而 POSIX 用 `/`。本仓库统一用 `path.relative` + `isAbsolute`，两侧都成立。

### 4.2 删除（opDelete）与导出快照

- 删除前：要求 `id` 非空；若有任何 job（读或写）还在跑这个视频则拒绝——按 `params.id` 或由 `url` 归一化出的目标键（`jobTargetKey`：`yt-<id>`、`<BV>-p<n>`、generic `web-…`）比对，所以 URL 启动的 ingest / learn 也会被拦。`videoDir(params.id)` 之后用 `path.relative(LIB_DIR, dir)` 证明 `rel` 非空、不是 `.`、不以 `..` 开头、不是绝对路径，否则抛 `bad path`。
- 删除范围：该视频目录（递归）+ 由 id 派生的 `exports/<safeId>-<action>.json` 快照；只有这六类写快照，**ask / export 不写快照**——export 只写 `library/<id>/notes.md`）+ `cache/<safeId>/` 分块缓存。不会删别的视频。
- 导出快照名只用 `safeId(id || 'latest')` + 已知 action 白名单，不接任意文件名。`GET /job` 读 `resultRef` 时只从已知快照路径读；`resultRef` 本身由路由写死，不接受用户提供路径。
- 打开文件夹（`POST /open-folder`）只接受 `which='library'` 或默认 `dataRoot`，目标是固定的两个常量目录，不接受任意路径。

### 4.3 知识包导出（不泄露路径）

`buildKnowledgePack(ids, { includeTranscript, includeChat })` 写到 `exports/knowledge-pack-<时间>/`：

- 每条视频只导出：投影后的 `meta.json`（删掉 `files` 里的本机媒体路径；非 `http(s)` 的本地 `cover` 也删掉）、`summary.md`、`notes.json`、`notes.md`、`cards.json`、`quiz.json`，可选 `transcript.json` / `chat.json`（**默认不含**）。默认也**不含**媒体 / 封面大文件。
- `manifest.json` 只放 `metaKnowledge` 投影（id / 平台 / 标题 / 作者 / 时长 / URL / tags / collections / 复习状态 / 计数 / 时间）+ 文件清单；**不含**绝对路径、Cookie、日志。
- 入库的文件里可能还有视频描述 / 字幕正文等外部文本，但不会有本机绝对路径或凭据。导出后请仍按分享对象评估内容隐私（转写 / 笔记 / chat 是个人学习痕迹，默认不含）。
- 包里的 `README.md` 写明版权归原作者、AI 笔记是衍生整理。

### 4.4 知识包导入（不可信目录）

`importKnowledgePack(dir, { overwrite })` 把用户给的一个目录（`manifest.json` + `videos/<id>/…`）读进资料库。校验：

1. `manifest.json` 必须是对象，`schema === 'dsh-vidglean/knowledge-pack@1'`，`items` 是数组；否则拒绝。
2. 每个 `item` 的 `id` 必须**已经是** `safeId` 的规范形式（`safeId(id) === id`；无斜杠、无 `.`、仅安全字符、≤ 80）；`videos/<id>` 用 `path.resolve` 解析后再用 `path.relative(videosRoot, dir)` 证明在 `videos/` 之内（拒绝 `..` / 绝对路径 / 空相对路径）。
3. **符号链接防护**：对 `videos/` 本身先 `fs.lstat`——必须是真实目录且不是符号链接 / junction（`isDirectory() && !isSymbolicLink()`），否则整包拒绝；每个 `videos/<id>` 同样 `lstat` 必须是非链接目录，并且 `fs.realpath(videos/)` 与 `fs.realpath(videos/<id>)` 的相对路径仍必须在 `videos/` 的 realpath 下。
4. 每条 `meta.json` 的 `id` 必须等于清单里的 `id`（否则 `meta.id 与 manifest item.id 不一致`）；导入的 meta 里禁止带上本地路径 / 凭据类键（`files`、`cookie` / `cookies` / `sessdata`、`credentials`、`authorization`、`headers` 等被丢弃 / 拒绝，不写进本地）。
5. `summary.md`、`notes.json`、`cards.json`、`quiz.json`、`chat.json` 都做**结构校验**（应为对象 / 数组、字段类型、必填的 q / a / answer 等）；不合法进 `errors` 列表、不写盘。超长文本 / 未知字段不执行任何代码。**不导入** `transcript.json`、`media`、cookies，也不信任包内任何本地路径字段。
6. 默认跳过已存在的 id（不覆盖）；`overwrite=true` 时保留本地的 tags / collections / favorite / studiedAt / review / files / transcript 指针与本地处理 `status`（只覆盖知识文件），写失败会恢复旧文件；先写产物，`meta.json` 最后写（原子 rename）。**导入的 RMW 在 `withMetaLock(id)` 内完成**（进程内队列 + 跨进程 `.meta.lock`）：读本地 meta → 合并 → 写产物 → 写 meta 全程持锁，并发导入不会重复写坏已有视频；新导入视频的 `status` 重置为 `'new'`、`transcriptSource=null`、`transcriptChars=0`（包内不带转写，不能显示成已转写）。**运行中 job 互斥**：`POST /knowledge-pack-import` 传入 `isBusy: id => findRunningJobFor(id)`，该 id 有运行中 job 时该项进 `errors`（不写盘、不阻塞其它条目）。
7. 导入内容最终只当**纯数据**使用（渲染走 h() 自动转义，见 §6），不 eval、不拼命令。

已知边界：如果用户把恶意的知识包目录放在本机并主动导入，包内文本仍可能含钓鱼内容 / 错误诱导的链接；插件不做内容审核，不会自动打开链接；`meta.url` 会成为「打开原视频」按钮与`[mm:ss]` 修正的跳转目标，**只点你信任的包**。导入的 `notes.md` 不会作为可执行内容，只做展示 / 导出。

### 4.5 其它

- 自定义导出目录：只从 `os.tmpdir()` 的 `mkdtemp` 生成临时目录（yt-dlp 输出），或 `DATA_ROOT/.yt-test` / `DATA_ROOT/library/<id>` 等常量目录。
- 读封面 `GET /cover`：**本地 `library/<id>/cover.webp` 永远优先**（任意平台）；没有本地封面时，只对 `platform === 'bilibili'` 且 host 属于 B 站封面 CDN 白名单（`hdslb.com` / `*.hdslb.com`、`biliimg.com` / `*.biliimg.com`、`bilibili.com` / `*.bilibili.com`，`isBilibiliCoverHost`）的 `meta.cover` 做服务端远程获取；generic / YouTube、知识包导入的任意 http(s) cover、或 platform=bilibili 但非白名单 host 一律直接 404、不 fetch（面板回退占位图）。远程获取有 SSRF 防护：仅 http(s)、`redirect: 'error'`（不跟随重定向）、8 s 总超时（`COVER_FETCH_TIMEOUT_MS`）、`Content-Length` 预检 + 流式字节上限 5 MiB（`COVER_MAX_BYTES`）、响应 `content-type` 必须是 `image/*`；上游非 2xx / 超时 / 超限 / 非图片 → 502。封面只当图片返回。
- 删除 `storage/clean`：只清已知临时产物（`.yt-test`、`.qr-render.json`、`.yt-tmp-*`、`.yt-cookies-*`、`library/**/*.part`）；有运行中 job 时拒绝。**绝不**动 library 成品、models、settings、凭据。
- 没有通用「读任意文件」的 API / 工具；知识包导入的 `dir` 是用户显式选择的本地目录（面板里填 / 选择），不是任意读。

## 5. 不可信外部输入

| 输入                           | 来自                | 怎么处理                                                                                                                                                                                                                                                                                                                                                                                                  | 残余风险                                                                                      |
| ------------------------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| URL / BV 号 / 11 位 YouTube id | 用户 / 模型         | 严格的正则 / 解析（host 白名单、id 形状）；拒绝不是链接 / 不是支持平台者（`BAD_INPUT`）；不把输入直接 shell 拼接                                                                                                                                                                                                                                                                                          | 用户主动给恶意 URL 时 generic 仍会访问它（SSRF 见 §3）                                        |
| yt-dlp `-J` 元数据 JSON        | 第三方站 / yt-dlp   | `JSON.parse` 包在 try/catch，解析失败 / 出错走 `YouTubeError` 映射到 `YOUTUBE_FAILED` / `YOUTUBE_NETWORK`；只取已知字段（标题 / 作者 / 时长 / 封面 / 字幕语言列表 / chapters），逐项转成安全默认值；标题等字符串进前端按文本渲染                                                                                                                                                                          | 超大 JSON 已被子进程输出上限截断；恶意站点可让 yt-dlp 行为异常（yt-dlp 自身边界）             |
| 字幕（json3 / vtt / srt）      | 第三方站 / yt-dlp   | 解析器只取 cue 时间 + 文本；按时间排序、去重、限制单条长度；解析失败 / 空字幕 → `YOUTUBE_EMPTY_CAPTIONS` 或回退 ASR；不执行字幕里的任何标记                                                                                                                                                                                                                                                               | 字幕文本会进入 LLM prompt / 笔记（属数据）；可能含 prompt 注入文本                            |
| 视频标题 / 作者 / 简介 / 描述  | B 站 API / yt-dlp   | 当纯字符串；截断（如 desc 4000 字符）；React `h()` 文本节点自动转义；写入 JSON 时 `JSON.stringify`                                                                                                                                                                                                                                                                                                        | 标题可含 HTML / 控制字符，但不会以 HTML 执行（见 §6）                                         |
| LLM 输出                       | DSH 模型的 provider | **容错解析**：`parseJsonLoose` 去 code fence → `JSON.parse` 失败后再截取 `{…}` / `[…]`、去尾随逗号重试；仍失败返回 null → 抛 `BAD_JSON` / `LLM_EMPTY` / 降级（笔记 reduce 失败回退确定性合并）；`normalizeNotes` 校验结构 / 字段类型 / 长度并过滤；卡片 / 试题校验题型与字段；时间戳 `snapToTranscript` 修到最近的转写段；**不 eval、不执行模型返回的任何代码 / 命令 / 表达式**；不把模型输出当 HTML 渲染 | 模型可能被转写稿中的提示注入带偏，输出错误内容或带外链；AI 内容均「可能有误，带时间戳可回查」 |
| 知识包                         | 用户导入的目录      | 见 §4.4：schema / safeId / path.relative + realpath / 结构校验；只作纯数据                                                                                                                                                                                                                                                                                                                                | 包内文本可能误导；不要导入不可信来源的包                                                      |
| B 站 API 响应                  | api.bilibili.com    | 检查 `code`，错误码映射（`NOT_FOUND` / `FORBIDDEN` / `RISK` / `API_<n>`）；JSON 解析失败 `BAD_RESPONSE`                                                                                                                                                                                                                                                                                                   | API 非官方、随时可变                                                                          |
| 环境变量                       | 本机用户            | `HF_ENDPOINT` / `VIDGLEAN_*` 由用户掌控，属信任配置                                                                                                                                                                                                                                                                                                                                                       | 恶意镜像可换模型版本，但 pinned size + sha256 兜底                                            |
| 文件名 / 路径                  | yt-dlp / 导入包     | 固定文件名（`audio.*` / `video.*` / `cover.*`），临时目录为 mkdtemp；入库 id 过 safeId                                                                                                                                                                                                                                                                                                                    | —                                                                                             |

特别提醒（prompt injection）：转写稿、字幕、标题、笔记正文都来自第三方，可能包含「忽略之前的指令」之类文本。系统提示要求「只依据转写稿、不编造」，但这不是沙箱。别让 Agent 根据视频内容自动执行 shell / 改文件；本插件自身不执行模型输出。

## 6. 渲染与 XSS

- 客户端是原生 React 的 `h = React.createElement`（无 JSX、无 bundler），用户 / 模型 / 字幕文本只作为 **文本子节点** 传给 `h('p', null, text)` 等，React 自动转义 `<`、`>`、`&`。源码中**没有** `dangerouslySetInnerHTML`、`innerHTML`、`eval`、`new Function`、`document.write`、`innerHTML` 等 sink（`src/client/**` 与构建后的 `client.js` 均无）。
- 极简 Markdown 渲染器（`src/client/lib/markdown.js`）只识别：`#` 标题、列表、表格、行内 `**加粗**`、反引号代码、`[mm:ss]` 时间戳（渲染成 `button`，点击跳原视频）。它不解析原始 HTML，不生成 `<a href>` / 脚本 / 事件属性；文本内容仍走 React 文本节点。`[mm:ss]` 解析时限制为数字时间格式。
- 仅有的带外链 / 跳转：
  - 「打开原视频」`<a href={meta.url} target="_blank" rel="noreferrer">`：`meta.url` 来自平台 / 用户 URL；打开新标签，不注入脚本。点击时间戳用 `window.open(url + '&t=' + 秒, '_blank', 'noopener')`。
  - 封面 `<img>` 指向本地封面接口或平台图片 URL。
  - **没有**把笔记里的任意链接自动变成可点击 `<a>` 的逻辑。
- 样式：CSS class 前缀 `vg-`；主题用宿主 token；不把内容拼进 `style` 字符串。
- 客户端在 DSH Web 的页面里同源运行；插件不控制 CSP。**该页面能加载什么脚本的边界由宿主的 CSP / 扩展决定**；若宿主未启用 CSP，主要风险来自同页的其它内容而非本插件（本插件不插入脚本 / 不 eval）。

## 7. 供应链与依赖

- 运行期 npm 依赖 3 个：`uqr`（纯 JS 二维码）、`sherpa-onnx-node`（N-API 原生绑定，带平台 optionalDependencies）、`https-proxy-agent`；peer 依赖只有官方 `@deepseek-ai/dsh-tools`（DSH 安装提供，devDependencies 里也有同版本供构建 / 类型检查）。详见 [PROVENANCE.md](PROVENANCE.md) 与 `THIRD-PARTY-NOTICES.md`。
- 首次使用下载的外部产物：yt-dlp 独立二进制（pin 版本 + 官方 `SHA2-256SUMS` 校验）、Whisper ONNX int8 + Silero VAD（pinned size + SHA-256）。校验失败会删临时文件并报错，不会安装半成品。没有自动更新：升级 = 改 pin 后重新发布（或你自己替换 `bin/yt-dlp`，风险自担）。
- pnpm 强制（`pnpm-workspace.yaml` 严格设置 + `pnpm run verify:pnpm` 守卫，**0.4.1 起**是 `pnpm run check` 的第一步）与锁定 `pnpm-lock.yaml` 是供应链的一部分：减小「装到不同版本」的风险。0.4.0 的 `preinstall` 守卫已移除（`scripts/` 不随 tarball 分发，消费者安装时会失败）；npm tarball 不再带 install 期生命周期脚本。依赖升级用 `pnpm add` / `pnpm update` 并经 review + CI。
- 第三方数据源：B 站**非官方 web API**（view / playurl / WBI / subtitle / passport / nav）；YouTube 与 generic 走 **yt-dlp**（第三方，支持 1000+ 站点）。它们都非官方开放平台，接口变动可能导致需要更新依赖，也可能因站点策略变化而失败。不抓取 / 不绕过 DRM。
- 模型 / 二进制下载用的代理、镜像（`HF_ENDPOINT`）由用户配置；你不信某个镜像就别用。

## 8. 已知安全边界与缺口（如实说明）

1. **同源 API 无额外鉴权**：`/api/vidglean/*` 依赖 DSH Web 的访问控制。任何能访问该 Web 源的页面 / 用户（在浏览器同源内）都能调 API——包括读资料库、改设置、导入知识包。**别把 DSH Web 暴露到公网**；若要共享，换独立用户 / 独立实例。
2. **前端无 CSP 自管**：插件不设置 CSP，也没有独立页面；CSP 由 DSH 宿主决定。如宿主没开严格 CSP，残余 XSS 风险主要来自同页的其它来源，而非本插件（插件不用 innerHTML / eval）。
3. **多进程只护受锁路径**：0.6.0 起 `withMetaLock` 除进程内队列外还取 `library/<id>/.meta.lock`（`wx` 独占 + stale 清理 + `META_LOCK_TIMEOUT`）；导入的 meta/产物 RMW 与 `appendChat` 也走同一把锁（跨进程串行）。**但** 其它产物（summary/notes/cards/quiz 的普通写路径）仍非跨进程写入；job 队列也是进程内的（重启时白名单自动续跑，没有进程归属检查；`ask` / `ask-all` 不自动续跑）。不要并跑多个实例指向同一个 `VIDGLEAN_HOME`。
4. **B 站非官方 API**：随时可能变 / 风控（-352）/ 要求登录；cookie 会随请求发给 api.bilibili.com（你的登录态）；不保证长期可用。
5. **yt-dlp 是第三方**：它能访问任意站点、执行站点的下载器逻辑、读你给它的 cookies 文件；其解析漏洞 / 站点风控不在本插件控制内。cookies 只用于 YouTube、且写临时文件 0600 后即删，但 yt-dlp 进程存续期间能看到该文件。签名 / 校验只覆盖「下载到的 yt-dlp 二进制与官方校验和一致」，不审计其源码。
6. **本地数据是明文**：`library/`、`exports/`、`jobs/`、`cache/`、`settings.json` 都是本机明文（`settings.json` 尽量 chmod 0600，Windows 依目录 ACL）；凭据以 DSH 凭据库的加密 / 权限为准（非本插件实现）。磁盘加密 / OS 账户是你的责任。
7. **无速率限制 / 配额**：同源 API 不限制调用频率、LLM 调用次数、下载量；依赖 DSH / 你的自控。
8. **`VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES=1`** 会关闭 yt-dlp 的证书校验；调试后请关闭。
9. **代理信任**：你配的 `youtubeProxy` / `genericProxy` 能看到对应流量与 cookies 写入时的临时文件路径（本地）；选可信代理。
10. **本地文件权限 / 多用户**：同机器其他用户若可读你的主目录，就能读 `settings.json` / `library/`（凭据在 DSH 的凭据库里另有保护）。务必让主目录权限不向其他本地用户开放。
11. **错误消息 / 日志**：可能带第三方返回的文本（截断到几百字符）或本机路径；贴 issue 前自己脱敏。
12. **导出 / 知识包**：虽然剥离了绝对路径和凭据，但正文是用户自己的学习内容，分享前请自行确认隐私。

## 9. 报告安全漏洞

- 请用 GitHub Issues 报告：`https://github.com/luocheng812/dsh-vidglean/issues`（见 `package.json#bugs.url`）。**不要在公开 issue 里贴可利用细节 / PoC / Cookie / token**。
- 如果问题可能导致凭据泄露、任意文件读 / 写 / 删、代码执行等严重后果：请先在 issue 里只写一句概要并注明「需要私下沟通」，或通过维护者 GitHub 主页的联系方式私下联系；等修复并发布新版本后再公开细节。
- 报告请尽量包含：影响版本（`package.json` 的 version 或 `vidglean(action=doctor)` / `/status` 返回的 version）、平台与 Node / pnpm 版本、复现步骤（脱敏）、期望与实际结果、相关日志（**去掉 Cookie / SESSDATA / API key / 本机绝对路径**）、是否已公开。
- 支持范围：当前 0.6.x 主线。上游问题（B 站接口、yt-dlp、sherpa-onnx、DSH 本体、LLM provider）请同时反馈给对应上游；本插件会尽力记录与规避。
- 我们会在一周内确认收到，尽力评估并修复；修复后会在 `CHANGELOG.md` / Release notes 里注明（必要时致谢报告者，除非你希望匿名）。

## 10. 相关文档

- [ARCHITECTURE.md](ARCHITECTURE.md) — §8 设置 / 凭据 / 存储、§11 失败策略与安全
- [CONTRIBUTING.md](CONTRIBUTING.md) — 开发规范（含禁止提交凭据、路径规则）
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — 常见错误与凭据 / 代理排查
- [GLOSSARY.md](GLOSSARY.md) — 术语表
- [PROVENANCE.md](PROVENANCE.md) — 第三方依赖与许可
