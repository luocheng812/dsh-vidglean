# 排错（TROUBLESHOOTING）

> 适用于 dsh-vidglean（观笺）0.6.x。先做「30 秒定位」，再按主题查；错误码速查在 §13。架构与安全边界见 [ARCHITECTURE.md](ARCHITECTURE.md) / [SECURITY.md](SECURITY.md)。

## 0. 30 秒定位

1. **先看依赖状态**：在 Agent 里运行 `vidglean(action=doctor)`（返回 environment JSON），或在面板「设置 → 存储与依赖 → 重新检测依赖」。看：

   | 字段                                | 看什么                                                               |
   | ----------------------------------- | -------------------------------------------------------------------- |
   | `ffmpeg.ok` / `version`             | 有没有 FFmpeg；没有先解决 §1                                         |
   | `asr.ok` / `modelReady` / `native`  | Whisper 模型是否下载完、原生模块是否可加载                           |
   | `ytDlp.ok` / `version` / `error`    | yt-dlp 二进制是否就绪 / 是否下载校验失败                             |
   | `youtube.proxy` / `proxyConfigured` | 实际用的代理；空字符串表示没探测到                                   |
   | `youtube.cookies` / `cookie`        | 是否配置了 YouTube cookies / B 站登录（只给布尔）                    |
   | `credentialsAvailable`              | DSH 凭据服务是否可用（false → 保存凭据会 `CREDENTIALS_UNAVAILABLE`） |
   | `dataRoot` / `library`              | 数据根与资料库路径（看磁盘 / 权限）                                  |

   面板 / `GET /status` 的环境探测缓存 **60 秒**；要立刻重探用 `?fresh=1`（按钮「重新检测依赖」会强制刷新）。`doctor` 本身每次实时探测。

2. **找到错误码**：工具错误形如 `VidGlean（观笺）出错（<code>）：<message>`；HTTP job 的 `error` 是 `{ message, code }`；面板会显示带 code 的提示。用 §13 的码表定位。
3. **看日志 / job 记录**：`vidglean(action=show)` 或面板的任务日志；job 文件在 `~/.dsh/vidglean/jobs/<id>.json`（存盘最多 200 条；`GET /job` / 面板展示层只给最近 30 条）。
4. **最常见三件事**：90% 的「转写失败」是 FFmpeg 没装 / 不在 PATH，或 Whisper 模型没下完；「YouTube 失败」是代理 / cookies；「没模型」是 DSH 没选默认模型（`NO_MODEL`）或没装 llm 服务（`NO_LLM`）。

> 0.4.0 起提示文案已改为 `pnpm install --frozen-lockfile`；`YOUTUBE_BOT` 文案改为在「设置 → YouTube」粘贴 Netscape cookies.txt 全文。

## 1. FFmpeg

FFmpeg 是**唯一系统依赖**（抽 16 kHz WAV、合并 mp4、给 yt-dlp 合并音视频）。找不到时的症状：`ASR_FAILED`「ffmpeg 抽取音频失败…」、合并日志「合并 mp4 失败，但分轨文件已保存」、YouTube 多流格式失败。

| 现象                           | 原因                                                   | 处理                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor` 里 `ffmpeg.ok=false`  | 没装 / 不在 PATH / 路径不对                            | Windows：`winget install Gyan.FFmpeg`（或从 ffmpeg.org 下载，解压到某目录并把 `bin` 加进 PATH）。macOS：`brew install ffmpeg`；Linux：发行版包管理器。重开终端后 `ffmpeg -version` 能跑。                                                   |
| 明明装了还是 `ffmpeg.ok=false` | DSH 启动时的 PATH 没包含它；或装的是别的位置           | 设环境变量 `VIDGLEAN_FFMPEG` 为绝对路径（如 `C:\ffmpeg\bin\ffmpeg.exe`），**重启 DSH** 再 `doctor`。查找顺序：`VIDGLEAN_FFMPEG` → `~/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe` → `<DATA_ROOT>/bin/ffmpeg.exe` → PATH 上的 `ffmpeg`。 |
| 配置 `VIDGLEAN_FFMPEG` 不生效  | 只设了当前 shell 的 `$env:VIDGLEAN_FFMPEG`；DSH 不继承 | 在启动 DSH 的那个环境里设，或设为用户环境变量后**完全重启 DSH**（退出再开）。                                                                                                                                                               |
| 抽音频失败 / 子进程超时        | 源音频损坏、磁盘满、ffmpeg 版本太旧                    | 看 job 日志里 ffmpeg 的 stderr 尾部；更新 FFmpeg；确认能播放 / 磁盘够。                                                                                                                                                                     |

## 2. yt-dlp

yt-dlp 是首次使用 YouTube / generic 站点时自动下载的独立二进制，pin 在 `YTDLP_VERSION`（2026.12.12），落到 `<DATA_ROOT>/bin/yt-dlp(.exe)`；下载后按官方 `SHA2-256SUMS` 校验 SHA-256。不是 npm 依赖，无需单独装；需要网络（或代理）才下得下来。

| 现象                                                     | 原因                                                           | 处理                                                                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `YTDLP_CHECKSUM`：校验不匹配                             | 下载被代理 / 镜像篡改、截断，或旧残留下 `.part`                | 删 `<DATA_ROOT>/bin/yt-dlp.exe.part` 后重试；检查代理 / 企业 TLS 拦截；仍不行就用 `VIDGLEAN_YTDLP_BIN` 指向你信任的二进制。 |
| `YTDLP_UNSUPPORTED`                                      | 当前平台没有官方 release 资产（或需要解压 zip 的资产尚未适配） | 用 `VIDGLEAN_YTDLP_BIN` 指定自己装的 yt-dlp 可执行文件（绝对路径）；或换平台。                                              |
| `ytDlp.ok=false` 且有 `error`                            | 首次下载失败 / 磁盘不写 / 路径找不到                           | 看 `error` 文本；检查网络代理与磁盘权限；`doctor` 重新检测。                                                                |
| 之前可用，现在 YouTube 报错 / 站点支持变了               | pinned 版本过旧，站点改了                                      | 插件不做 `yt-dlp -U` 自更新。自行下载新版 yt-dlp，用 `VIDGLEAN_YTDLP_BIN` 指过去（或等新插件版本更新 pin）。                |
| 下载慢 / 连不上                                          | 没走代理或代理节点不可用                                       | 见 §4；`设置 → YouTube → 代理地址` 填好后点「测试 YouTube 连通性」；或设环境变量代理。                                      |
| 合并 mp4 失败（日志「合并 mp4 失败，但分轨文件已保存」） | 缺 FFmpeg 或合并失败                                           | 装 FFmpeg（§1）；分轨音频 / 视频仍在，可另行合并。                                                                          |

## 3. Whisper 模型与 ASR

没有字幕（或用户选了本机转写）时，用 sherpa-onnx-node 在本机跑 Whisper。模型首次使用时下载到 `<DATA_ROOT>/models/sherpa-onnx-whisper-<model>/`（encoder / decoder / tokens）+ `models/silero-vad/silero_vad.onnx`；每个文件按 **大小 + SHA-256** 校验。

| 现象                                              | 原因                                                                                     | 处理                                                                                                                                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `不支持的转写模型：<name>`（普通 Error，无 code） | 设置里的 `asrModel` 不在 `tiny/base/small/medium/large-v3` 清单里                        | 「设置 → 转写与模型」选 `tiny` / `base` / `small`（默认）/ `medium` / `large-v3`（5 个模型都在面板里）；API 接受同一清单。`NO_MODEL` 是 LLM 无默认模型的错误，见 §6。 |
| 首次转写卡在「下载模型」很久                      | 模型大（small 约 360 MiB）且走 Hugging Face 慢                                           | 用 `HF_ENDPOINT` 指定镜像（如 `https://hf-mirror.com`），然后**重启 DSH**；或设置可用的 YouTube 代理（模型下载会走设置的 `youtubeProxy` / 探测到的代理）。            |
| 下载报 `HTTP 404/403/5xx` / 超时                  | 网络不通、镜像不对、代理不可用                                                           | 检查网络 / `HF_ENDPOINT` 拼写 / 代理；重试。下载支持 Range 分块与重试，失败会删 `.part` 后重来。                                                                      |
| `模型文件校验失败：<file>（sha256 不匹配）`       | 下载内容被改 / 截断，或镜像文件与 pinned 校验不一致                                      | 自动删掉坏文件；重试（换网络 / 换镜像）。不要手工改校验值。                                                                                                           |
| `ASR_UNAVAILABLE`                                 | `sherpa-onnx-node` 原生模块加载失败（平台无预编译、安装不完整）                          | `pnpm install --frozen-lockfile`（必要时 `pnpm rebuild`），确认 pnpm 安装完整；该模块走 optionalDependencies。**别用 npm install**。                                  |
| `ASR_EMPTY`                                       | 转写没返回文字：真的没语音、音频格式异常、或太长                                         | 已保留下载的媒体；换更小模型（如 base）试；或先手动提供字幕 / 确认视频有语音。                                                                                        |
| `ASR_FAILED`                                      | worker 非零退出、ffmpeg 抽 WAV 失败、或超过 1 小时超时                                   | 先确认 FFmpeg（§1）；看 job 日志里 worker 的 stderr 尾部；极长视频可分段或调低模型。                                                                                  |
| 转写语言不对                                      | `language` 设置是提示而非强约束                                                          | 「设置 → 转写与模型」改语言 `zh` / `en` / `auto` / `ja` / `ko`（默认 zh）；字幕优先按语言匹配，无字幕时作为 Whisper 提示。                                            |
| VAD 下载失败                                      | 网络或代理不可达；0.6.0 起 `HF_ENDPOINT` 也覆盖 Silero VAD（`vadUrl()` 同走 `hfBase()`） | 给 Silero 下载留可达的网络 / 代理或设 `HF_ENDPOINT`；也可手动放好 `models/silero-vad/silero_vad.onnx`（须与 pinned 大小 / sha256 一致）。                             |

## 4. 代理与网络

- **YouTube / generic** 走 yt-dlp：代理来源顺序为 设置 `youtubeProxy` → 环境变量 `HTTPS_PROXY` / `https_proxy` / `ALL_PROXY` / `all_proxy` → 自动探测本地 `127.0.0.1` 的 7890 / 7897 / 10809 / 1080 端口。
- **模型下载**（Whisper / VAD）也走代理（`HttpsProxyAgent`），值来自设置的 `youtubeProxy` 或探测结果。
- **B 站 API 不走** 你设置的 `youtubeProxy`：它直接 `fetch` / `https` 请求（要代理请从 OS / 进程环境层解决）。
- 代理格式：`http://127.0.0.1:7890` 或 `socks5://127.0.0.1:1080`（scheme + host:port，不含空白；`POST /settings` 会校验）。改完无需重启（`resolveProxy` 每次读设置），但环境变量改完要重启 DSH。

| 现象                             | 原因                                              | 处理                                                                                                                                  |
| -------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `YOUTUBE_NETWORK` / 超时         | 代理未配置 / 节点挂了 / 本地探测端口上是别的服务  | 设置 → YouTube → 代理地址填正确值；或用「测试 YouTube 连通性」；清空设置里错误的自动探测值并手动指定。检查 `HTTPS_PROXY` 等环境变量。 |
| 自动探测到奇怪代理，所有请求失败 | 7890 / 7897 / 10809 / 1080 上跑着别的本地服务     | 在设置里明确填 `youtubeProxy`（覆盖探测），或清空 `HTTPS_PROXY` 等环境变量后重启 DSH。                                                |
| B 站能上、YouTube 不能（或反之） | 两者代理路径不同（见上）                          | YouTube 配 `youtubeProxy`；B 站需要在系统或 DSH 进程层挂代理。                                                                        |
| 模型下载不走代理                 | 没设 `youtubeProxy` 且环境变量 / 本地探测都不命中 | 显式设 `youtubeProxy` 或 `HTTPS_PROXY`。                                                                                              |
| `/yt-test` 失败                  | yt-dlp + 代理 / cookies 组合不可用                | 先在 `doctor` 确认 `ytDlp.ok` 与 `youtube.proxy`；`POST /yt-test` 会实际跑一次 yt-dlp（可能带 cookies），临时文件用后删除。           |

## 5. 登录 / cookies（B 站与 YouTube）

| 现象                                                                                             | 原因                                           | 处理                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B 站 `RISK`（-352）                                                                              | 风控 / 请求太频繁 / 未登录                     | 稍等再试；扫码登录或导入 SESSDATA 后再试；减少并发。                                                                                                                                                                                                                                                                                                             |
| B 站 `FORBIDDEN`（-403）/ `NOT_FOUND`（-404）                                                    | 视频私有 / 地区限制 / 已删除 / 需要登录        | 用能看的账号登录后重试；确认链接正确。                                                                                                                                                                                                                                                                                                                           |
| B 站 `QR_NO_COOKIE`                                                                              | 扫码成功但拿不到登录信息                       | 重新生成二维码再扫。                                                                                                                                                                                                                                                                                                                                             |
| 登录过期                                                                                         | Cookie 失效                                    | 设置 → B 站 → 重新扫码（`POST /bili-qr` + `/bili-qr-poll`）或粘单个 `SESSDATA`（`POST /bili-sessdata`）；不要粘整段 Cookie。                                                                                                                                                                                                                                     |
| 粘贴 SESSDATA 报「SESSDATA 无效或已过期」                                                        | 值不对 / 过期 / 多了分号                       | 只粘贴 `SESSDATA` 一个值（不要 `Cookie:` 前缀，不要整段 Cookie，不要带空格）；重新登录后再取。                                                                                                                                                                                                                                                                   |
| `YOUTUBE_BOT`（「Sign in to confirm you're not a bot」）                                         | YouTube 要求登录确认                           | 设置 → YouTube →「用 Chrome 登录 YouTube」（推荐，新版 Chrome/Edge 的 v20 Cookie 只能走这个临时窗口），或「从浏览器读取 YouTube 登录态」选旧版浏览器 / Firefox 并测试，或粘贴 **Netscape cookies.txt 全文**（需有 `# Netscape HTTP Cookie File` 头、含 youtube.com / google.com 的 7 列行）或选文件导入；或换代理节点。消息里「填写 cookies.txt 路径」是旧文案。 |
| `YOUTUBE_COOKIE_DB_LOCKED`（Cookie 数据库被占用 / could not copy cookie database）               | Chrome / Edge 正在运行锁住数据库               | **完全退出该浏览器**（含后台托盘 / 任务管理器中的进程）再点「读取该浏览器并测试」；或换 Firefox；或继续导入 cookies.txt（两者都有时 cookies.txt 优先）。                                                                                                                                                                                                         |
| `YOUTUBE_COOKIE_DECRYPT`（DPAPI 无法解密） / `YOUTUBE_COOKIE_DB_MISSING`（找不到 Cookie 数据库） | Cookie 加密解密失败，或该浏览器没装 / 没打开过 | 新版 Chrome/Edge（v20 App-Bound）改用「用 Chrome 登录 YouTube」临时窗口；或换 Firefox / 旧版浏览器；或在设置 → YouTube 导入 cookies.txt。                                                                                                                                                                                                                        |
| 首页「今日复习」按什么排序                                                                       | SM-2 间隔重复（旧记录无 dueAt 时回退旧启发式） | 已到期（`dueAt ≤ now`）在前，组内按 `dueAt` 升序，再按 ease、卡片数；学习视图复习区有三档评分按钮（忘了/模糊/记住了），写回 ease/interval/dueAt/lapses。                                                                                                                                                                                                         |
| `YOUTUBE_PRIVATE` / `YOUTUBE_MEMBERS`                                                            | 私有视频 / 会员专属                            | 用有权限的账号 cookies；会员视频需对应会员。                                                                                                                                                                                                                                                                                                                     |
| 导入 cookies 报「不是 Netscape…」「没有找到 7 列行」                                             | 文件格式不对（可能是 JSON 导出 / 只有文本）    | 从浏览器扩展导出 Netscape `cookies.txt` 格式；确认含 `youtube.com` / `google.com` 行、7 列、tab 分隔。                                                                                                                                                                                                                                                           |
| cookies 用几天就失效 / 轮转                                                                      | YouTube 会话轮换                               | 重新导出并导入；清除旧 cookies 或退出登录后重来。                                                                                                                                                                                                                                                                                                                |
| `YOUTUBE_EMPTY_CAPTIONS`                                                                         | YouTube 返回了空字幕                           | 换视频 / 语言；系统会尝试回退本地转写（需 Whisper）；或检查字幕语言设置。                                                                                                                                                                                                                                                                                        |
| 退出登录                                                                                         | —                                              | B 站：设置 → B 站 → 退出登录（`POST /bili-logout`）；YouTube：设置 → YouTube → 清除 cookies（`POST /youtube-cookies {clear:true}`）。                                                                                                                                                                                                                            |
| 凭据无法保存 `CREDENTIALS_UNAVAILABLE`                                                           | DSH 凭据服务没加载 / 版本不含                  | 升级或重启 DSH 让 credentials 服务可用；legacy schema 2 明文会被保留不丢（迁移 blocked），修好后再启动会重试迁移。                                                                                                                                                                                                                                               |

## 6. LLM 相关（summary / notes / cards / quiz / ask）

| 现象                      | 原因                                                                                  | 处理                                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_LLM`                  | 当前 profile 没有 `ctx.llm` 服务                                                      | 确认 DSH 的 LLM 插件已启用 / 重启 DSH。                                                                                                                                                           |
| `NO_MODEL`                | 没有选默认模型 / 未配置 provider                                                      | 在 DSH 里选一个默认模型。插件设置面板只有 4 个页签（B 站 / YouTube / 转写与模型 / 存储与依赖），**没有**「模型」tab；`provider` / `model` 只能用 DSH 默认模型，或直接 `POST /settings` 两个设置。 |
| `LLM_FAILED`              | 模型调用失败：余额、网络、服务端错误、finish error                                    | 看 message 里的原始错误；检查 provider 配置 / 余额 / 网络；重试。                                                                                                                                 |
| `LLM_EMPTY`               | 模型返回空回复                                                                        | 重试；换模型。                                                                                                                                                                                    |
| `BAD_JSON`                | 模型没按 JSON 输出（解析器已容错去围栏 / 截取 / 去尾逗号）                            | 重试，或换更强的模型；调低 chunk 大小（长视频分块）。                                                                                                                                             |
| 只有一部分生成成功        | `opLearn` 部分成功：`summaryError / notesError / cardsError / quizError` 记了各项错误 | 面板对失败的那一步单独重试；其它产物不受影响。                                                                                                                                                    |
| 问 `ask` 说没找到相关内容 | 没有转写（未 ingest）、或问题词命中不了转写片段                                       | 先 `ingest` / `learn`；`ask` **只检索 transcript 片段**（BM25-lite），不检索 summary；notes 只在命中后把 overview / takeaways 附给模型。不是向量库。                                              |
| AI 内容有错 / 不精确      | 模型本身可能幻觉                                                                      | 带时间戳可回查原转写；换更强模型重试；AI 产出不是事实核验。                                                                                                                                       |
| 等待超久                  | 长视频分块多、模型慢                                                                  | 看 job 日志 / 进度；可取消后换小模型 / 分段。转写与下载**不消耗**模型 token。                                                                                                                     |

## 7. 任务：中断、取消、冲突、超时

- 任务在内存队列里跑（`runtime/jobs.js`），状态：`running` → `done` / `error` / `cancelled`。**0.6.0 起**：重启时白名单动作（`summary` / `notes` / `cards` / `quiz` / `export`）会**自动续跑**（原 id，日志追加「重启后自动恢复」）；其它（`ask` / `ask-all` / `ingest` / `learn` / `delete`）仍变 `interrupted`，需重新提交。
- 跨视频问答也可作为 job：`POST /jobs {action:"ask-all", question, topK?, perVideo?, platform?, tag?, collection?}` → 可轮询 `GET /job?id=`（logs / progress / result `{text,citations,sources,retrieved}`）并用 `POST /jobs/cancel` 取消；它是只读动作，不与同视频写任务冲突。同步的 `POST /ask-all` 仍可用（请求断开即中止）。
- 取消：面板的取消按钮 / `POST /jobs/cancel` —— cooperative abort：signal 透传到下载 / 子进程 / LLM（ffmpeg、yt-dlp、Whisper worker 会 kill）；`ask-all` 的检索候选循环也会检查 signal。工具侧抛 `ABORTED`。
- 冲突：同一视频 / 同一输入 URL 的写操作互斥（`JOB_CONFLICT`，HTTP 409）；别的视频可以并行。删除遇到该视频有运行中任务也会被拒（`JOB_CONFLICT`）。
- 客户端轮询 1.2s 一次，超过 **2 小时** 报超时（`job.timeout`），但后端任务可能还在跑。

| 现象                                                    | 原因                                                           | 处理                                                                                                             |
| ------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `JOB_CONFLICT` / 提示「该视频还有任务正在运行」         | 同一视频 / URL 已有任务；或删除时该视频在跑                    | 等它结束或先取消；看 `GET /jobs` 列表。                                                                          |
| `JOB_INTERRUPTED`「插件进程重启，任务中断；可重新提交」 | DSH / 插件重启时任务还在 running（非白名单动作，或续跑前失败） | 白名单 `summary/notes/cards/quiz/export` 已自动续跑；其余重新提交即可（长视频分块 cache 可按签名命中已完成块）。 |
| 点取消后还显示 running / 又出结果                       | 取消是协作式的，正在收尾                                       | 等状态变 `cancelled`；之后可能残留 `.part` / 缓存，可「存储 → 清理临时文件」。                                   |
| 取消后有残留文件                                        | 中断的下载 / 临时文件                                          | `POST /storage/clean`（无运行中任务时）清 `.part`、`.yt-cookies-*` 等；不会删成品。                              |
| 面板报「任务等待超时（超过 2 小时）」                   | 前端 `pollJob` 2 小时上限                                      | 后端可能仍在跑：看 `GET /jobs` / `GET /job?id=…`；完成后再 `show` / `list` 看结果。                              |
| 关掉面板 / 切走后任务「失败」                           | 轮询被取消（`job.panelClosed`），后端任务仍在跑                | 回到列表重新看该视频，或等它完成后 `show`。                                                                      |
| 报 `BODY_TOO_LARGE`（HTTP 413）                         | 请求体超过 2 MiB                                               | 缩小请求体；正常操作不会触发。                                                                                   |
| `BAD_INPUT`                                             | 链接 / 参数不合法（如不支持的 URL、空 id）                     | 看 message；检查 URL 是否是 B 站视频 / YouTube / 支持的站点。                                                    |
| 直播链接报 `YOUTUBE_LIVE` / `SITE_LIVE`                 | 正在直播不支持录制                                             | 等直播结束用录播链接。                                                                                           |
| `UNSUPPORTED_URL`                                       | 不在 yt-dlp 支持列表 / 需登录的站点                            | 换支持的站点；这类站点当前不支持。                                                                               |
| `NO_FORMATS`                                            | 画质上限下没有可用格式                                         | 设置 → YouTube → 最高画质调高（360/480/720/1080）；也可能是登录 / 地区限制。                                     |
| `YOUTUBE_NO_FILE`                                       | yt-dlp 说完成但找不到输出文件                                  | 重试；查代理 / 磁盘 / 权限；看 job 日志。                                                                        |

## 8. 磁盘、清理与保留

数据根默认 `~/.dsh/vidglean`：`library/<id>/`、`models/`、`bin/`、`exports/`、`jobs/`、`cache/<id>/`、`settings.json`；`VIDGLEAN_HOME` 可整体改。`POST /storage/clean`（设置 → 存储与依赖 →「清理临时文件」）只删：数据根下的 `.yt-test`、`.qr-render.json`、`.yt-tmp-*`、`.yt-cookies-*`，以及 `library/<id>/*.part`。**不删** library 成品、models、settings、凭据。有 `running` job 时拒绝（「⏳ 有任务正在运行，稍后再清理临时文件」）。

| 现象                                         | 原因                          | 处理                                                                                                                                                  |
| -------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 清理按钮说「有任务正在运行」                 | 有 running 的 job             | 等它结束或取消后再点。                                                                                                                                |
| 磁盘越来越大                                 | 媒体 / 模型 / 导出快照 / 缓存 | 看 `GET /storage` 的各类大小；不需要的媒体可关「保留媒体」（`keepMedia`）；导出目录 `exports/` 会累积；可手动清理不用的导出；别删正在使用的 library。 |
| 想彻底删某个视频                             | —                             | 面板删除 / `vidglean(action=delete, id)` 会删该视频目录 + 它的 exports 快照 + cache；不会删别的。                                                     |
| job 历史太多                                 | 终态 job 保留上限             | 自动保留最近 50 条终态、30 天内的；总数上限 100。`POST /jobs/clear` 清已完成历史；要全清可停 DSH 后手动删 `jobs/*.json`（谨慎）。                     |
| 崩溃后残留 `.yt-cookies-*` / `.part`         | 中断未清                      | 启动会清 24 小时前的 `.yt-cookies-*`；手动跑「清理临时文件」；或停 DSH 后删。                                                                         |
| 旧 `bin/yt-dlp.exe.part` / 模型 `.part` 残留 | 中断的下载                    | 停 DSH 后手动删，下次重下。                                                                                                                           |
| 想换数据目录                                 | —                             | 设 `VIDGLEAN_HOME`（绝对路径）后重启 DSH；旧数据不会自动迁移，要自己搬 `library` / `models` 等。                                                      |

## 9. 权限、Windows 路径与其他环境问题

| 现象                      | 原因                                                                                                      | 处理                                                                                                                                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EACCES` / `EPERM`        | 文件只读 / 被杀毒占用 / 目录 ACL 不让写 / 正在被别的进程打开                                              | 关掉占用程序（资源管理器预览、播放器）；检查目录权限；把数据根设到可写位置（`VIDGLEAN_HOME`），重启 DSH。                                                                                                                                                  |
| 写入 `settings.json` 失败 | 数据根不可写                                                                                              | 同上；确认当前用户对自己主目录有写权限。                                                                                                                                                                                                                   |
| 模型 / 二进制 chmod 失败  | Windows 无 POSIX 权限；POSIX 下权限异常                                                                   | Windows 可忽略（靠目录 ACL）；POSIX 检查 `chmod`。                                                                                                                                                                                                         |
| 路径含空格 / 中文         | 拼接不对或命令未引用                                                                                      | 用引号；在 PowerShell 里用单引号包裹；环境变量值用绝对路径。本插件内部不用 shell 拼命令（argv 数组），一般不受影响。                                                                                                                                       |
| 设了环境变量但没生效      | 只对当前 shell 生效，DSH 未继承                                                                           | 设为用户 / 系统环境变量后**完全重启 DSH**；或在启动 DSH 的环境里设。PowerShell 示例：`$env:HF_ENDPOINT='https://hf-mirror.com'`（仅当前会话）；持久化用 `[Environment]::SetEnvironmentVariable('HF_ENDPOINT','https://hf-mirror.com','User')` 后重启 DSH。 |
| 端口被占 / `EADDRINUSE`   | **本插件不监听端口**：API 挂在 DSH 的 `webServer` 上（前缀 `/api/vidglean`）；端口冲突来自 DSH 本体或代理 | 查 DSH 的 webServer 端口与运行日志；本插件没有可调端口。自动探测代理端口（7890/7897/10809/1080）若被别的服务占，见 §4。                                                                                                                                    |
| 打开文件夹没反应          | `open-folder` 调 `explorer.exe` / `open` / `xdg-open`                                                     | 手动打开 `dataRoot`（`doctor` 有路径）；Linux 需要图形会话。                                                                                                                                                                                               |
| 关于页面 / 文档说错版本   | 版本号源在 `package.json`                                                                                 | `doctor` / `/status` 返回 `version`；当前 0.6.0。                                                                                                                                                                                                          |

## 10. 插件不加载 / 重启 / 升级

| 现象                                                                                    | 原因                                                 | 处理                                                                                                                      |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `plugin_manager` 返回 `restart-required`（`restartReason`: `no-hmr` / `package-moved`） | 安装 / 启用 / 升级插件的包路径或模块变了，热替换不了 | 这是「需要重启」，不是失败。**完全退出并重开 DSH**（不是刷新页面）。                                                      |
| 升级后旧提示词里旧工具名报「未知工具」                                                  | 0.4.0 工具改名为 `vidglean`，旧名不再注册            | 刷新会话 / 重启 DSH，用 `vidglean` 调用（action / 参数不变）。                                                            |
| 界面是旧版 / 改了 `src/client` 没生效                                                   | 没重建 `client.js`                                   | `pnpm run build` 后重启 / 刷新 DSH；`pnpm run build:check` 可查是否一致。                                                 |
| 改了 `src/host` 不生效                                                                  | 宿主模块已加载，热替换不保证生效                     | **完全退出并重开 DSH**，或先试 `plugin_manager set_plugin` 让插件重载（HMR 行为未验证）。                                 |
| 插件根本没有工具 / 没有 HTTP API                                                        | 没启用 / 缺少 DSH 服务                               | 确认插件已启用、DSH 是 0.3.x（`engines.dsh`）；缺 `webServer` 就没有 HTTP API；缺 `llm` 就 `NO_LLM`。                     |
| 改完设置需要重启吗                                                                      | 大多数设置即时生效                                   | 数据根（`VIDGLEAN_HOME`）、环境变量（`HF_ENDPOINT`、`VIDGLEAN_FFMPEG`、`VIDGLEAN_YTDLP_BIN`）、代理环境变量需要重启 DSH。 |

## 11. 安装 / 依赖 / 构建

| 现象                                                               | 原因                                                                                              | 处理                                                                                                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm run verify:pnpm` 失败 / 提示「This repo uses pnpm only…」    | 脚本不是经 pnpm 启动的（npm / yarn，或 IDE / CI 改写了 `npm_config_user_agent` / `npm_execpath`） | 用 `pnpm run verify:pnpm` / `pnpm run check`（0.4.1 起是 check 的第一步）；检查环境变量是否被覆盖。**0.4.1 起没有 install 期守卫**：`npm install` 不再被 preinstall 拦。 |
| `pnpm run ...` 报 node_modules 与 lockfile 不一致 / 要求先 install | `verifyDepsBeforeRun: error`                                                                      | `pnpm install --frozen-lockfile`；不要 `--no-verify-deps` 绕过；若 lockfile 有别人改动，先拉最新再 install。                                                             |
| `pnpm install` 因 engine 不匹配失败                                | `engineStrict: true`，Node < 22.18 或依赖要求                                                     | 升级 Node（≥ 22.18，CI 22 / 24 / 26）。                                                                                                                                  |
| 安装报 peer 依赖错误                                               | `strictPeerDependencies: true` + `autoInstallPeers: false`                                        | 用 pnpm 正常安装；确认 `@deepseek-ai/dsh-tools` 可解析（它是 peer + devDependency）。                                                                                    |
| 安装报未审批 build 脚本                                            | `strictDepBuilds: true` 阻止了未审批的依赖构建                                                    | 本仓库当前依赖不需要 build 审批（`sherpa-onnx-node` 无 install 脚本）；新增依赖按 pnpm 提示显式批准，别整段关掉严格模式。                                                |
| 「没有 postinstall」相关困惑                                       | 本仓库**没有** install 期生命周期脚本（无 preinstall / postinstall；只有 `prepublishOnly`）       | 不要加 / 不要期待它自动修环境；环境靠 install + FFmpeg + 首次下载。pnpm 守卫是 `pnpm run verify:pnpm`（check 第一步）。                                                  |
| pnpm 版本不对                                                      | 不在 12.30.1                                                                                      | 装 `pnpm@12.30.1`，或用 Corepack 按 `packageManager` 切换。                                                                                                              |

## 12. 常见错误日志片段在哪里

| 想看什么                        | 去哪看                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| 依赖 / 模型 / yt-dlp / 代理状态 | `vidglean(action=doctor)`，`GET /status?fresh=1`，面板「设置 → 存储与依赖 → 重新检测依赖」       |
| 一次任务的过程日志              | 面板任务日志、`GET /job?id=…` 的 `logs`（展示层最近 30 条）；`jobs/<id>.json`（存盘最多 200 条） |
| 某个视频当前产物                | `vidglean(action=show, id)` / `GET /video?id=…`；`library/<id>/` 文件                            |
| 转写文本                        | `library/<id>/transcript.json`（`segments` 带起止时间）                                          |
| LLM 原始报错                    | job 的 `error.message`；`vidglean` 工具报错会带最近 8 条过程日志                                 |
| 存储占用                        | `GET /storage`（`library / models / bin / exports / jobs / cache` 大小）                         |
| 数据根在哪                      | 默认 `~/.dsh/vidglean`；`doctor` 的 `dataRoot` / `library` 字段；`VIDGLEAN_HOME` 可改            |

> 贴日志 / issue 前务必脱敏：不要贴 Cookie、SESSDATA、cookies.txt 内容、API key、完整本地路径（把用户名换成 `<user>`）。见 [SECURITY.md](SECURITY.md) §9.

## 13. 错误码速查

> 错误对象带稳定的 `code`（大写蛇形）。工具错误文本是 `VidGlean（观笺）出错（<code>）：<message>`；HTTP job 的 `error` 是 `{ message, code }`。没有列出的未知错误归 `ERROR`。

### 13.1 通用 / 任务 / HTTP

| code                         | 含义                                                                        | 处理                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `BAD_INPUT`                  | 输入不合法（链接 / 参数 / 空 id / 不支持的 URL 形状）                       | 看 message；检查 URL 与参数。                                                               |
| `ABORTED`                    | 用户取消 / signal 中止                                                      | 正常取消，不是故障；需要结果就重新提交。                                                    |
| `JOB_CONFLICT`（HTTP 409）   | 同一视频 / URL 有运行中任务；或删除时该视频有任务                           | 等它结束或先取消（§7）。                                                                    |
| `JOB_INTERRUPTED`            | 进程重启导致任务中断（0.6.0 起 `summary/notes/cards/quiz/export` 自动续跑） | 非白名单动作重新提交；白名单接看 `GET /jobs` 是否 running。                                 |
| `META_LOCK_TIMEOUT`          | 等 `meta.json` 的跨进程文件锁超过 10s（另一进程一直持锁）                   | 稍后重试；确认没有僵死 DSH 进程；仍卡可删 `library/<id>/.meta.lock`（确认无进程在写）。     |
| `NO_CROSS_MATCH_ANSWER`      | 跨视频问答没检索到任何匹配片段（不是错误，不调用 LLM）                      | 换更具体的关键词，或先用 `search` 看库里有什么。                                            |
| `BODY_TOO_LARGE`（HTTP 413） | 请求体 > 2 MiB                                                              | 缩小请求体。                                                                                |
| `BAD_SETTING`（HTTP 400）    | 设置键不在白名单（如 Cookie）或值非法                                       | 用对应入口（B 站 / YouTube 登录），设置页允许的键见 [ARCHITECTURE.md](ARCHITECTURE.md) §8。 |
| `CREDENTIALS_UNAVAILABLE`    | DSH 凭据服务不可用                                                          | 升级 / 重启 DSH；legacy 明文保留不丢（迁移 blocked）。                                      |
| `ERROR`                      | 未分类兜底                                                                  | 看 message 与 job 日志。                                                                    |

### 13.2 LLM（`StudyError`）

| code         | 含义                                                | 处理                                         |
| ------------ | --------------------------------------------------- | -------------------------------------------- |
| `NO_LLM`     | 当前 profile 没有 `ctx.llm` 服务                    | 启用 DSH LLM 插件 / 重启 DSH。               |
| `NO_MODEL`   | 没有可用的默认模型 / provider                       | 在 DSH 选默认模型或设 `provider` / `model`。 |
| `LLM_FAILED` | 模型调用失败（网络 / 余额 / 服务端 / finish error） | 看 message；检查 provider 配置；重试。       |
| `LLM_EMPTY`  | 模型返回空回复                                      | 重试 / 换模型。                              |
| `BAD_JSON`   | 模型输出不是合法 JSON（容错解析后仍失败）           | 重试 / 换更强模型 / 减小 chunk。             |

### 13.3 媒体与 ASR（`StudyError`）

| code                         | 含义                                          | 处理                                                                    |
| ---------------------------- | --------------------------------------------- | ----------------------------------------------------------------------- |
| `NO_AUDIO`                   | 没抽到音轨 / 视频没有可用音频                 | 换视频；检查确认视频有声音。                                            |
| `ASR_UNAVAILABLE`            | `sherpa-onnx-node` 原生模块缺失 / 加载失败    | `pnpm install --frozen-lockfile` / `pnpm rebuild`，确认 pnpm 安装完整。 |
| `ASR_EMPTY`                  | 转写没返回文字                                | 换小模型 / 确认有语音 / 手动提供字幕；媒体已保留。                      |
| `ASR_FAILED`                 | worker 非零退出 / ffmpeg 抽 WAV 失败 / 超时   | 先查 FFmpeg（§1）；看日志 stderr；极长视频分段。                        |
| `YOUTUBE_LIVE` / `SITE_LIVE` | 正在直播，不支持录制                          | 等结束后用录播链接。                                                    |
| `UNSUPPORTED_URL`            | URL 不在支持列表（可能是需登录 / DRM 的站点） | 换支持的站点。                                                          |

### 13.4 B 站（`BiliError` / 媒体错误）

| code                                                                                                                   | 含义                                                                                                 | 处理                                                   |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `NETWORK`                                                                                                              | B 站请求网络失败                                                                                     | 检查网络 / DNS / 防火墙；重试。                        |
| `TIMEOUT`                                                                                                              | B 站接口读响应超时（20 s，含 `res.json()`；0.4.1 新增）                                              | 稍后重试；检查网络 / 代理；接口持续超时看是否被风控。  |
| `HTTP_<status>`                                                                                                        | B 站 HTTP 状态异常（如 `HTTP_412` / `HTTP_503`）                                                     | 通常是风控 / 限流 / 服务端波动；稍后重试。             |
| `BAD_RESPONSE`                                                                                                         | B 站返回的 JSON 不符合预期                                                                           | 可能接口变了；重试，仍失败则报告。                     |
| `NOT_FOUND`（B 站 -404）                                                                                               | 视频不存在 / 已删除                                                                                  | 确认链接 / BV 号。                                     |
| `FORBIDDEN`（B 站 -403）                                                                                               | 私有 / 地区限制 / 需登录                                                                             | 登录能看的账号；确认视频可见。                         |
| `RISK`（B 站 -352）                                                                                                    | 风控                                                                                                 | 稍后重试；登录后重试；减少并发。                       |
| `API_<code>`                                                                                                           | 其它 B 站业务错误码                                                                                  | 看 message 与 B 站 code；重试 / 报告。                 |
| `BAD_PAGE`                                                                                                             | 没有第 n P（分 P 不存在）                                                                            | 确认分 P 编号；用视频列表看可用 P。                    |
| `WBI`                                                                                                                  | 拿不到 WBI 签名密钥                                                                                  | 稍后重试（B 站 nav 接口波动）；检查网络。              |
| `PLAYURL`                                                                                                              | 取播放地址失败                                                                                       | 重试；可能需要登录 / 地区限制；检查 SESSDATA。         |
| `NO_DURL`                                                                                                              | 取不到 durl 单文件地址                                                                               | 重试 / 登录；换视频。                                  |
| `DURL_CONCAT`                                                                                                          | durl 多段（durl.length>1）用 ffmpeg concat 拼接失败（ffmpeg 缺失 / 非零退出 / 无输出）；0.6.0 新增   | 检查 FFmpeg 是否可用后重试；不会再悄悄只保留第一段。   |
| `QR_GENERATE` / `QR_HTTP`                                                                                              | 生成二维码失败 / 拉取二维码状态 HTTP 失败                                                            | 稍后重试；检查 B 站连通性。                            |
| `QR_NO_COOKIE`                                                                                                         | 扫码成功但没拿到登录信息                                                                             | 重新生成二维码再扫。                                   |
| `DOWNLOAD` / `DOWNLOAD_EMPTY` / `DOWNLOAD_INCOMPLETE` / `DOWNLOAD_INTERRUPTED` / `DOWNLOAD_NETWORK` / `DOWNLOAD_RANGE` | B 站媒体下载失败（HTTP 错误 / 空 / 不完整 / 中断 / 网络 / Range 不支持）；DASH 取不到会自动回退 durl | 重试；检查网络；清 `.part` 后重试；仍失败看 job 日志。 |

B 站扫码轮询状态码（不是错误 code）：`86101` 未扫码（waiting）、`86090` 已扫待确认（scanned）、`86038` 二维码过期（expired）、`0` 成功。

### 13.5 YouTube / yt-dlp（`YouTubeError`）

| code                     | 含义                                                  | 处理                                                              |
| ------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------- |
| `YOUTUBE_BOT`            | YouTube「not a bot」校验                              | 设置 → YouTube 粘贴 Netscape cookies.txt 全文，或换代理（§5）。   |
| `YOUTUBE_UNAVAILABLE`    | 视频不可用（删除 / 私有 / 地区）                      | 换视频 / 登录后重试。                                             |
| `YOUTUBE_PRIVATE`        | 私有视频                                              | 用有权限账号的 cookies。                                          |
| `YOUTUBE_MEMBERS`        | 会员专属                                              | 带频道会员的账号 cookies。                                        |
| `YOUTUBE_NETWORK`        | 连不上 YouTube / 超时                                 | 检查代理（§4）；点「测试 YouTube 连通性」。                       |
| `NO_FORMATS`             | 当前画质上限下没有可用格式                            | 调高「最高画质」（360/480/720/1080）；可能是登录 / 地区限制。     |
| `YOUTUBE_FAILED`         | 其它 yt-dlp 失败（message 带原始 stderr 前 500 字符） | 看 message；查代理 / cookies / 是否支持站点；更新 yt-dlp。        |
| `YOUTUBE_EMPTY_CAPTIONS` | YouTube 返回了空字幕                                  | 换语言 / 重试；系统会回退本地转写（需 Whisper）。                 |
| `YOUTUBE_NO_FILE`        | yt-dlp 报完成但找不到输出文件                         | 重试；查代理 / 磁盘 / 权限；清残留 `.part`。                      |
| `YTDLP_CHECKSUM`         | yt-dlp 下载的 SHA-256 与官方校验和不符                | 删 `.part` 重试；检查代理 / TLS 拦截；或用 `VIDGLEAN_YTDLP_BIN`。 |
| `YTDLP_UNSUPPORTED`      | 当前平台没有官方 yt-dlp 构建 / 需要解压               | 用 `VIDGLEAN_YTDLP_BIN` 指定已有二进制。                          |

### 13.6 前端内部状态（不是后端 code）

| 名称                | 含义                                                         | 处理                                   |
| ------------------- | ------------------------------------------------------------ | -------------------------------------- |
| `CANCELLED`         | 客户端 `pollJob` 发现 job 状态是 `cancelled` 时内部用的 code | 说明任务被取消了；需要结果请重新提交。 |
| `job.panelClosed`   | 轮询因面板关闭 / 切走而取消                                  | 后端任务仍在跑；回来再看。             |
| `job.timeout`       | 客户端轮询超过 2 小时                                        | 看后端 job 状态；完成后再 `show`。     |
| `ERROR` / `message` | 未分类错误                                                   | 看 message 与 job 日志。               |

> 模型下载 / 校验失败、磁盘 / 权限错误、ffmpeg 子进程失败等可能是普通 `Error`（没有稳定 code），message 形如 `模型文件校验失败：<file>（sha256 不匹配）`、`HTTP <status>`、`download timeout`、`EACCES` 等：看 message / job 日志处理（§1、§3、§9）。

## 14. 相关文档

- [ARCHITECTURE.md](ARCHITECTURE.md) — 分层、数据流、错误处理
- [SECURITY.md](SECURITY.md) — 凭据、代理、路径安全、漏洞报告
- [CONTRIBUTING.md](CONTRIBUTING.md) — 开发规范、测试、命令
- [GLOSSARY.md](GLOSSARY.md) — 术语表
- [README.md](../README.md) — 安装与使用
- [CHANGELOG.md](../CHANGELOG.md) — 版本变更
