# 01 · dsh-bili-study 0.2.0 现状审计

> 审计日期：2026-12-20（Asia/Shanghai） · 审计者：auditor（只读） · 结论口径：以下每条关键结论均给出 `文件:行号`，未验证的内容单独标注。
> 审计范围：`dsh-bili-study/` 下全部源码、清单、文档与本地数据；**未修改任何产品代码**。
> 环境实测：DSH `0.3.0-rc.4`，Node `v26.13.1`，Windows；`DSH_HOME=C:/Users/Administrator/.dsh`，`BILI_STUDY_HOME` 未设置。
> 方法：逐文件阅读（`lib/*.js` 7 个、`client/client.js`、`py/*.py` 3 个、`package.json`、`cordis.patch.yml`、`docs/*.md`、`locale/*`）；PowerShell 只读列目录/统计；Node 逐条解析 `meta.json`/`transcript.json`/`cards.json` 等；查看 `~/.dsh/profiles/desktop/package.json` 与 `node_modules` 链接；读取 `ffmpeg -version`、venv `site-packages/*.dist-info`、`dsh --version`。
> 限制：未调用 B 站/YouTube/LLM 网络（不做功能性复现）；未实际扫码；对 `GET /api/bili-study/status` 的未认证探测返回 **HTTP 401**，故运行期 API 返回体未作为证据，以下以源码为准。快照：`lib/index.js` sha256 前 12 位 `94da291e3c39`、`client/client.js` `25a133d401e0`、`lib/store.js` `a6ed02ac4d1a`。

---

## 0. 结论摘要（先看这 9 条）

1. **组成**：一个纯自研的 DSH 0.3 插件（`package.json:2-3`），宿主 `lib/index.js` 注册工具 + HTTP API + 内存任务队列；`client/client.js` 原生 React（`window.__ModuleLoader__`，无构建）；`lib/pipeline.js` 统一平台流水线；`lib/analyze.js` 调 DSH 宿主 LLM。
2. **依赖**：**零 npm 三方依赖**（`package.json` 无 `dependencies`/`devDependencies`，插件无 `node_modules`、无 lockfile）；第三方依赖只有 **Python venv 里的 faster-whisper / yt-dlp / qrcode 等**、**系统 FFmpeg/ffprobe**、以及 **vendored 的 `lib/define-tool.js`**。**不 import 其他 DSH 插件**；只通过 `ctx.inject` 使用宿主服务 `tools` / `llm` / `agentDefaultModel` / `webServer` 与客户端 `slots`（`lib/index.js:417-438`、`client/client.js:609-628`）。
3. **装载**：desktop profile 用 **`link:`** 指向工作区目录（`~/.dsh/profiles/desktop/package.json:11`），并列入 `dsh.profile.bundles`（同文件 `:38`）；`node_modules/dsh-bili-study` 是符号链接。不是 npm registry 版本。
4. **存储**：`DATA_ROOT = BILI_STUDY_HOME || DSH_HOME/bili-study || ~/.dsh/bili-study`（`lib/store.js:6`）；本机实际为 `C:/Users/Administrator/.dsh/bili-study`，**794.81 MiB / 3843 文件**：library 49.58 MB（2 条×11 文件）、models 486.21 MB、venv 297.63 MB、空 `bin/`。**`settings.json` 与 `exports/` 当前不存在**。
5. **配置为何「凌乱」**：设置被实现为视频面板里的**一个 `viewSettings()` 单页长滚动**（`client/client.js:482-550`），B 站段、YouTube 段、共享 ASR/语言/留存段、保存按钮、依赖自检混排；**ASR 模型/语言/保留媒体三个共享项紧跟在「YouTube」字段之后且无独立标题**（`:502-530`）；一个扁平 `settings.json` 同时放 Cookie、代理、cookies 路径、ASR、LLM route（`lib/index.js:19`）；全局只有一个「保存设置」按钮（`:531-535`），而扫码登录与「退出登录」却**立即落盘**（`:353`、`:493`）。
6. **哪些已修/未修**：留空清空 Cookie 的问题**已修**——前端只在非空时才把 `cookie`/`youtubeCookies` 放进 payload（`client/client.js:308-309`），保存后清空输入框（`:311`）；但 **YouTube cookies 路径没有任何「清除」入口**（留空=不改，且无清除按钮）；`provider`/`model` 有默认值与 API 回显但**无 UI**（`:19`、`:307`、`:309`）；依赖自检里 `proxy` 的算法**忽略了 `youtubeProxy`**（`lib/index.js:166-167` vs `lib/youtube.js:41`）。
7. **B 站扫码登录已有**：`passport-login/web/qrcode/generate` + `poll` 已实现（`lib/bili.js:182-223`），HTTP 路由 `/bili-qr`、`/bili-qr-poll`（`lib/index.js:333-360`），前端「扫码登录 B 站」及 2s 轮询（`client/client.js:267-289`、`:491-498`）；二维码用 Python `qrcode` 渲染成 SVG data URL，失败退化为显示 URL（`py/qr_svg.py:10-33`、`client/client.js:496`）。**本次审计未实际联网扫码验证**。
8. **YouTube 登录只支持 `cookies.txt` 路径**（`client/client.js:509-511`、`lib/index.js:54,371`、`py/ytdlp_helper.py:12-13`）；无 OAuth/浏览器导入。资料库 **无平台筛选、无搜索**，仅按 `updatedAt` 倒序全量渲染（`lib/store.js:47`、`client/client.js:568-575`）；存储信息 **只显示一行 dataRoot**（`client/client.js:547`）。
9. **高价值风险**：`VERSION` 仍为 `0.1.0`（`lib/index.js:14` vs `package.json:3`）；B 站「只保留音频」时无字幕路径仍会下载视频（`lib/pipeline.js:150` 强制 `keepMedia:true`）；删除视频不清 `exports/` 副本；`notes.md` 在重新生成后**明显过期**（本机两条都如此）；**无任何测试、无 scripts、无 git**；客户端单文件 46,902 B / 632 行，无 code splitting；`learn` 的部分失败被吞掉且 UI 不提示（`lib/index.js:133-136`）。

---

## 1. 插件由什么组成、如何协作

### 1.1 文件、行数、体积、职责

统计口径：`Get-Content | Measure-Object` 行数、`Length` 字节（2026-12-20 快照）。

| 文件 | 行数 | 字节 | 职责（关键证据） |
|---|---:|---:|---|
| `lib/index.js` | 441 | 29,569 | **宿主入口**：`apply()` 装配、`video_study` + `bilibili_study` 工具、`/api/bili-study` HTTP 路由、内存任务队列、设置读写、12 个 `op*` 业务操作、`environment()` 自检（`:173-246`、`:301-409`、`:412-441`） |
| `lib/bili.js` | 245 | 12,651 | **B 站 Web API**：BV/av/b23 解析、view、WBI 签名与字幕、DASH playurl、下载、扫码登录（`:34-62`、`:65-75`、`:87-136`、`:161-178`、`:182-223`、`:227-243`） |
| `lib/youtube.js` | 170 | 8,511 | **YouTube 适配**：ID 解析、代理探测、yt-dlp helper 调用与错误翻译、json3 字幕解析、封面（`:13-49`、`:67-90`、`:101-138`、`:140-164`） |
| `lib/pipeline.js` | 360 | 17,986 | **统一素材流水线**：`prepare()` 平台分发 → 元数据 → 站方字幕/本机 ASR → 媒体下载/mux；Python/FFmpeg 发现、子进程 `run()`（`:15-49`、`:95-99`、`:101-178`、`:229-356`） |
| `lib/analyze.js` | 326 | 22,304 | **LLM 产物与导出**：`currentRoute`、`ctx.llm.stream`、总结/笔记/闪卡/自测/追问 prompt、JSON 宽松解析与时间戳修复、`notes.md` 渲染（`:7-41`、`:84-88`、`:136-145`、`:237-247`、`:252-262`、`:272-299`、`:302-325`） |
| `lib/store.js` | 110 | 3,949 | **本地资料库**：`DATA_ROOT`/`LIB_DIR`、atomic JSON 写、`listVideos`/`getVideo`/`save*`、ID 清洗、时间戳文本（`:6-7`、`:13-19`、`:25-35`、`:37-93`） |
| `lib/define-tool.js` | 811 | 29,541 | **vendored 工具定义 helper**（来自 `@deepseek-ai/dsh-tools`，见 `:1-15`）；只做 schema 编译/参数校验/包装 `execute`（`:445-494`） |
| `client/client.js` | 632 | 46,902 | **客户端**：无构建原生 React 模块；整个侧栏面板 = 资料库 + 8 个视频 tab + 进度 + 设置 + 依赖自检 + 扫码轮询 + 任务轮询 + CSS（`:12-91`、`:162-598`、`:608-630`） |
| `py/qr_svg.py` | 37 | 1,560 | 用 `qrcode` 生成 SVG data URL；失败退化为终端方块二维码文本（`:10-33`） |
| `py/transcribe.py` | 74 | 3,850 | faster-whisper CPU int8 转写；WAV 标准差分解码；模型缺失时从 hf-mirror 下载到 `models/faster-whisper-<model>/`（`:4-23`、`:42-64`） |
| `py/ytdlp_helper.py` | 139 | 6,593 | yt-dlp 子命令：`meta` / `captions` / `download` / `thumb`，结果写 UTF-8 JSON 文件（`:25-112`） |
| `cordis.patch.yml` | 3 | 62 | bundle patch：只 `insert` 一个 `id: dsh-bili-study`、`name: dsh-bili-study` 的条目（`:1-3`） |
| `package.json` | 46 | 971 | 包清单：`version 0.2.0`、`type: module`、`main: lib/index.js`、exports、`dsh.bundle.patch`、`dsh.client.platform: web`、`engines`（`:1-46`） |
| 其它 | — | — | `icon.svg` 394 B；`locale/{zh,en}.json` 各 7 行（仅 title/description/detail）；`README.md` 84 行；`docs/CAPABILITY-SUMMARY.md` 42 行、`DETAIL.md` 72 行、`PROVENANCE.md` 53 行 |

汇总：**11 个 JS/Python 源码文件 = 3,345 行 / 183,416 字节**（不含 docs/locale）；`client/client.js` 占源码字节 **25.6%**，`lib/define-tool.js` 占 16.1%（它不是自研业务代码）。**没有测试目录、没有 test/spec 文件、没有 `scripts` 字段、没有 lint/typecheck/build 配置**（`Get-ChildItem` 递归与 `package.json` 核对）。

`package.json` 关键字段：`main: lib/index.js`（`:6`）；`exports` 暴露 `.`/`./client`/`./locale/*.json`/`./icon`/`./package.json`（`:7-13`）；`files` 含 lib/client/py/docs/locale 等（`:14-23`）；`dsh.bundle.patch: ./cordis.patch.yml` 与 `dsh.client.platform: web`（`:34-41`）；`engines.node >=20`、`engines.dsh ^0.3.0-rc.4`（`:42-45`）。**没有 `license` 字段**（README 说 MIT，`:82-83`）。

### 1.2 宿主侧装配（`apply`）

- `apply(ctx, config)` 位于 `lib/index.js:412`；`config` **未被使用**（全文件只出现于函数签名）。
- LLM 路由：`ctx.inject(['llm','agentDefaultModel'], ...)` 把 `ai.llm`/`ai.agentDefaultModel` 存到 `ai`，再用 `Proxy` 包一层 `ctxProxy` 给业务用（`:416-423`）。这是**运行时依赖 DSH 宿主服务**，不是其他插件。
- 工具注册：`ctx.inject(['tools'], ...)` → `toolsFor(ctxRefRef).map(t => toolCtx.tools.register(t))`（`:425-430`）。**注册两个工具**：`video_study`（`:175`）及同对象换名的 `bilibili_study` 别名（`:244-245`）。
- HTTP：`ctx.inject(['webServer'], ...)` → `sctx.webServer.register({kind:'prefix', path:'/api/bili-study', handler})`（`:432-438`）；handler 由 `createApiHandler`（`:301-409`）返回，每次请求 `loadSettings()` 并 `loadVideo()`。
- 初始化：`ctx.effect(() => store.ensureRoot()...)`（`:440`）只创建 `library/`，不创建 models/venv/bin/exports（见 §3）。
- 客户端：`client/client.js:608-630` 返回 `{ inject: ['slots'], apply(ctx) }`；CSS 注入 + `sidebar.panellist` 注册（`:619-624`，`order:30`，图标 `PanelIcon` `:600-606`）+ `main` 页注册（`:626-628`）。这就是全部 DSH 内部契约（`slots` 服务，不依赖任何其他插件 UI）。

### 1.3 协作链路（两种入口汇合到同一套 op）

```
A. Agent 工具入口                       B. 侧栏面板入口
video_study(action=...)               React 按钮 / 输入框
  lib/index.js:194-242 execute()         client/client.js:212-313
        │  直接 await op*                       │  apiPost('jobs', {action,...})
        │                                        ▼
        │                                POST /api/bili-study/jobs  (index.js:385-398)
        │                                        │ startJob(action, params, fn)  (index.js:35-42)
        │                                        ▼
        └──────────────► op* 操作函数（index.js:48-155）◄────────────┘
                              │
                              ├─ pipeline.prepare(input)  (pipeline.js:95-99)
                              │     ├─ prepareBili  → bili.js（view/WBI/subtitle/DASH）→ FFmpeg mux / whisper
                              │     └─ prepareYouTube → youtube.js → py/ytdlp_helper.py / whisper
                              ├─ analyze.*（ctx.llm.stream，见 analyze.js:18-41）
                              ├─ store.*（library/<id>/*.json，store.js:37-93）
                              └─ 返回 → job.result / 工具文本结果；面板轮询 GET /job?id=... 取 logs/result

完成后：store 写 meta/transcript/summary/notes/cards/quiz/chat/notes.md；HTTP job 成功时另写 DATA_ROOT/exports/<id>-<action>.json（index.js:394，仅 HTTP 路径，工具路径没有）。
```

**工具**（`video_study`，旧名 `bilibili_study`）：参数 `action,url,id,question,page,force,keepMedia`（`lib/index.js:183-191`），`timeoutMs: 3600000`（`:193`），返回字符串（`output.schema type string`，`:192`），`execute` 内部 catch 一律转成「视频学习助手出错（code）：message」文本（`:238-240`）——所以 Agent 收到的是文本而非抛出错误。action：`doctor | list | show | delete | ask | export | learn | ingest | summary | notes | cards | quiz`（`:200-237`）。`learn` = `ingest` → summary → notes → cards → quiz，后四步各自 try/catch，失败只记 `summaryError/notesError/...`（`:129-138`）。

**HTTP API**（全部在 `/api/bili-study` 前缀下，`lib/index.js:15`；handler `:301-409`；响应统一 `{ok:true,value}` / `{ok:false,error}`）：

| 方法 | 路径 | 行号 | 作用 |
|---|---|---|---|
| GET | `/status` | :308-311 | `{version, model, settings(脱敏摘要), env, count}` |
| GET | `/library` | :312 | `store.listVideos()` 摘要数组 |
| GET | `/video?id=` | :313-318 | `loadVideo` 全量（meta/transcript/summary/notes/cards/quiz/chat） |
| GET | `/cover?id=` | :319-332 | B 站封面经服务端代理拉取；YouTube 读本地 `cover.webp` |
| POST | `/bili-qr` | :333-347 | 生成扫码 key/url/dataUrl/ascii（临时写 `DATA_ROOT/.qr-render.json` 后删除） |
| POST | `/bili-qr-poll` | :348-360 | 轮询；`state==='ok'` 时 `saveSettings({cookie})` 并返回 userId |
| POST | `/yt-test` | :361-378 | 运行 yt-dlp `--version` + 固定视频 `dQw4w9WgXcQ` 的 `getMeta` |
| POST | `/settings` | :379-384 | 合并保存（只保留 DEFAULT_SETTINGS 的键），返回脱敏 settings |
| POST | `/jobs` | :385-398 | 从 `{ingest,summary,notes,cards,quiz,ask,learn,export,delete}` 选 handler 并 `startJob` |
| GET | `/jobs` | :399 | 最近 30 个 job 的紧凑视图（倒序） |
| GET | `/job?id=` | :400-404 | 单个 job 完整 logs + result |
| POST | `/jobs/clear` | :405 | 删除所有非 running job |

**任务队列**（`lib/index.js:32-45`）：`const jobs = new Map()` 进程内内存（`:33`），`startJob` 生成 `job-<seq>-<base36 time>`，用 `Promise.resolve().then(fn)` 后台执行，状态只含 `running|done|error`（`:37-40`）；`compactJob` 只回最近 30 条 logs（`:44`），`/job` 回全量 logs。**不持久化**（重启即丢）、**无并发上限/串行化**、**无取消**、**无进度百分比**、**不防同一视频并发写**。日志由各 op 的 `log()` 追加（`op*` 接收的 `log` 是数组 push；`:197`、`:40`）。关键点：`asrTranscribe` 调 `run` 时没传 `onLine`（`pipeline.js:56` `{ log: undefined }`），所以「实时日志」看不到 ASR 内部进展；`blob` 下载/响应进度 `onProgress` 也未被调用方传入（`bili.js:227` 定义，`pipeline.js:193-202` 调用时未给）。

**设置读写**（`lib/index.js:18-30`）：见 §4。**环境自检**（`:157-168`）：ffmpeg `-version`、python `--version`、`import faster_whisper`、`yt_dlp --version`、`resolveProxy`、bool cookie 标记、`dataRoot`/`library`；`doctor` action 直接返回该 JSON（`:200`）。

---

## 2. 依赖清单（实测 × 代码）

| 类别 | 依赖 | 证据 | 本机实测 / 说明 |
|---|---|---|---|
| Node 内置 | `node:fs`(promises + sync)、`node:path`、`node:os`、`node:crypto`、`node:child_process`、`node:net`、`node:stream`、`node:stream/promises` | `lib/index.js:2-3`、`store.js:2-4`、`bili.js:2,228-232`、`pipeline.js:2-6`、`youtube.js:2-6`、`analyze.js:2-3` | Node `v26.13.1`；engines 要求 `>=20`（`package.json:43`） |
| npm 三方 | **无** | `package.json` 全文无 `dependencies`/`devDependencies`；插件无 `node_modules/`、无 `package-lock.json`/`pnpm-lock.yaml`；import 列表只有 `node:*` 与本地相对路径（grep 核对） | 无 npm 安装/构建步骤 |
| Python 环境 | 插件自有 venv `DATA_ROOT/venv` | `pipeline.js:15-25` `defaultPython()`；`~/.dsh/bili-study/venv/Scripts/python.exe` | Python `3.12.16`；3816 文件 / 297,625,264 B；**无 pip**（`python -m pip` 报 No module named pip，应为 uv 创建） |
| Python 包 | **faster-whisper 1.2.1**（ASR） | `py/transcribe.py:48-49` `from faster_whisper import WhisperModel`；`pipeline.js:51-62` | dist-info 实测；传递依赖：ctranslate2 4.9.4、av 19.1.0、tokenizers 0.23.3、huggingface_hub 2.8.0、onnxruntime 1.32.0、numpy 2.5.5 |
| Python 包 | **yt-dlp 2026.12.12**（YouTube 元数据/字幕/下载/封面） | `py/ytdlp_helper.py:26,50,64,92`；`youtube.js:65-90,123-163`；doctor `index.js:165` | dist-info 实测；README `:39` 写明 2026.12.12 |
| Python 包 | **qrcode 8.3.1**（B 站扫码二维码渲染） | `py/qr_svg.py:10-11,22`；`index.js:337-344` | dist-info 实测；**doctor 不检查它** |
| 模型资产 | faster-whisper `small` | `py/transcribe.py:42-46` 目录 `DSH_HOME/bili-study/models/faster-whisper-<model>`；`models/faster-whisper-small/` | 5 文件 / 486,212,387 B；`model.bin` 483,546,902 B。base/medium **未下载**，首次用时从 `HF_ENDPOINT`（默认 `https://hf-mirror.com`，`:36-37`）流式拉取（`:4-23`） |
| 系统工具 | **FFmpeg**、**ffprobe** | `pipeline.js:27-35` `findFfmpeg()`（先 WinGet Links，再 `DATA_ROOT/bin/ffmpeg.exe`，否则 `ffmpeg`）；`pipeline.js:78-82` ffprobe 由路径替换得出；调用：mux `:64-70`、抽 WAV `:72-76`、yt-dlp `--ffmpeg` `youtube.js:144-145`/`ytdlp_helper.py:104-105` | `Get-Command ffmpeg` → `C:/Users/Administrator/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe`，`ffmpeg version 9.1-full_build-www.gyan.dev`；ffprobe 同目录存在；`DATA_ROOT/bin/ffmpeg.exe` 不存在 |
| vendored | `lib/define-tool.js`（811 行；实现区 `:17-811`） | 文件头 `:1-15`：来自 `@deepseek-ai/dsh-tools`，因 `link:` 包无法从 app.asar import；`:811` 导出 `defineTool/valueSchemaSpecToJsonSchema/parameterSchemaSpecToJsonSchema/validateArgs/validateJsonSchemaValue` | 注释声称「version pinned in README」，但 README 只写「vendored」未给版本（`README.md:67`），PROVENANCE `:26` 写来源 dsh-video-insight 内置 helper；**版本锚点缺失** |
| DSH 宿主 | `tools`、`llm`、`agentDefaultModel`、`webServer` 服务；客户端 `slots` 服务 | `lib/index.js:417-438`；`client/client.js:609-628`；`analyze.js:19-29` | **不依赖其他插件包**（无 import/无依赖声明）；`engines.dsh ^0.3.0-rc.4`，`dsh --version` = `0.3.0-rc.4` |

**关于「用了什么插件」的准确回答**：`dsh-bili-study` 自身没有依赖其他 DSH 插件包，也没 import 它们；它只用 DSH 宿主契约。desktop profile 的 `dsh.profile.bundles` 共 20 个 bundle（含本插件；其余 19 个如 dsh-better-sidebar、dsh-context、dsh-sidebar-view 等，`~/.dsh/profiles/desktop/package.json:22-43`，本插件在第 38 行；`dependencies` 14 项、本插件在第 11 行），它们与本插件是并列关系，不是其依赖。PROVENANCE 记载曾调研 8 个候选插件（`docs/PROVENANCE.md:7-12`、`docs/CAPABILITY-SUMMARY.md:5-18`），「没有安装/拼装第三方 B 站插件」是文档声明；代码侧可核对的是：**没有它们的 import/require、没有依赖声明、`_bili_research/` 仅在工作区参考**。

**DSH 0.3 rc.4 的 profile 装载**（实测）：`~/.dsh/profiles/desktop/package.json` 第 11 行 `"dsh-bili-study": "link:C:/Users/Administrator/Documents/deepseek-harness/default-workspace/dsh-bili-study"`；同名条目在 `dsh.profile.bundles`（第 38 行）；`~/.dsh/profiles/desktop/node_modules/dsh-bili-study` 是 SymbolicLink 指向工作区。README 记载安装命令 `dsh plugin --profile desktop add <dir>`（`README.md:50-54`）。因为 `link:` + 客户端由宿主 `window.__ModuleLoader__` 加载（`client/client.js:2-4`），**没有构建步骤**；改工作区即热更新（README `:50`）。

**首启/可移植缺口**：`ensureRoot()` 只建 `library/`（`store.js:9-11`）；**代码不创建 venv，也不安装 Python 包**；README 的手动步骤只有 `winget install Gyan.FFmpeg` + `uv venv` + `uv pip install ... faster-whisper yt-dlp`（`README.md:42-48`）——**漏了 qrcode**（但 `README.md:39` 又依赖它）；没有安装脚本；`doctor` 不检查 qrcode、不检查模型文件是否存在、不检查 ffprobe、不检查 `youtubeCookies` 文件是否存在（`index.js:157-168`）。

---

## 3. 存储事实（源码推导 + 本机实测）

### 3.1 根目录与完整目录树

`DATA_ROOT = process.env.BILI_STUDY_HOME || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'bili-study')`（`lib/store.js:6`）；`LIB_DIR = join(DATA_ROOT,'library')`（`:7`）。本机 `DSH_HOME=C:/Users/Administrator/.dsh`、`BILI_STUDY_HOME` 为空 → **`C:/Users/Administrator/.dsh/bili-study`**（实测唯一同名目录，`~/.dsh` 下未发现其他 `bili-study`）。`safeId(id)` 把非 `[A-Za-z0-9_-]` 换 `_` 并截断 80（`store.js:13-15`），`videoDir = LIB_DIR/safeId(id)`（`:17-19`）。

```
C:/Users/Administrator/.dsh/bili-study/            ← DATA_ROOT（实测 3843 文件 / 833,418,938 B = 794.81 MiB）
├─ settings.json            ← 保存时创建（index.js:16,23-29）；【实测不存在】→ 当前全用 DEFAULT_SETTINGS
├─ library/                 ← store.ensureRoot() 唯一主动创建的目录；49,581,287 B / 22 文件
│  ├─ BV1JHJD6fEU8-p1/      ← B 站分 P 目录名 = <bvid>-p<page>（pipeline.js:107）；11 文件 / 16,094,295 B
│  └─ yt-dQw4w9WgXcQ/       ← YouTube 目录名 = 'yt-' + 11 位 ID（pipeline.js:233）；11 文件 / 33,486,992 B
├─ models/                  ← 仅 transcribe.py 按需下载（py/transcribe.py:42-46）；486,212,387 B / 5 文件
│  └─ faster-whisper-small/ config.json, model.bin, preprocessor_config.json, tokenizer.json, vocabulary.txt
├─ venv/                    ← 手工/uv 建立；297,625,264 B / 3816 文件；Scripts/python.exe (3.12.16)，无 pip
├─ bin/                     ← 实测存在但为空（0 文件）；代码从不创建它，只在 findFfmpeg 中查找 bin/ffmpeg.exe（pipeline.js:31）
├─ exports/                 ← 仅 HTTP job 成功后写 <id>-<action>.json（index.js:394）；【实测不存在】
├─ .yt-tmp-<vid>/           ← YouTube 元数据临时目录，成功/失败后删除（pipeline.js:241-258）
├─ .yt-test/                ← /yt-test 临时目录，结束后删除（index.js:368-372）
└─ .qr-render.json          ← 扫码二维码渲染临时文件，读后删除（index.js:338-343）
```

`library/<id>/` 的**可能文件**（代码证据）：`meta.json`（`store.js:64,75`）、`transcript.json`（`:66,80`）、`summary.json`（`:67,84`）、`notes.json`（`:68,88`）、`cards.json`（`:69,92`）、`quiz.json`（`index.js:102,124`）、`chat.json`（`index.js:113-116,125`，最多保留 100 条）、`notes.md`（`index.js:145-146`）、`audio.m4a` / `video.m4s` / `video.mp4`（`pipeline.js:183-185`）、YouTube `cover.webp`（`youtube.js:154`、`index.js:324`）；临时 `audio.wav`、`.asr.json`（`pipeline.js:152-163,304-320`）、`.yt-meta.json`/`.yt-cap.json`/`.yt-dl-<mode>.json`/`cap.*.json3`（`youtube.js:94-98,125-136,142-149`）。

### 3.2 本机实际文件与大小（只读 PowerShell / Node 实测）

| 数据目录 | 文件数 | 字节 | MiB | 说明 |
|---|---:|---:|---:|---|
| `library/` | 22 | 49,581,287 | 47.28 | 2 条，各 11 文件 |
| `models/` | 5 | 486,212,387 | 463.69 | 仅 faster-whisper-small |
| `venv/` | 3,816 | 297,625,264 | 283.84 | 9 个关键包 dist-info 见 §2 |
| `bin/` | 0 | 0 | 0 | 空目录 |
| **合计** | **3,843** | **833,418,938** | **794.81** | 无 `settings.json`、无 `exports/` |

**`library/BV1JHJD6fEU8-p1/`（B 站，16,094,295 B，均为 2026-12-20 本地时间）**：`audio.m4a` 4,050,155；`video.m4s` 3,867,495；`video.mp4` 8,114,080；`transcript.json` 9,848；`summary.json` 3,454；`notes.json` 12,487；`cards.json` 4,674；`quiz.json` 5,388；`chat.json` 3,132；`meta.json` 2,142；`notes.md` 21,440。**无 `cover.webp`、无 `video.m4s` 的 YouTube 侧**。

**`library/yt-dQw4w9WgXcQ/`（YouTube，33,486,992 B）**：`video.mp4` 29,969,207；`audio.m4a` 3,447,032；`cover.webp` 28,620；`transcript.json` 6,800；`summary.json` 2,656；`notes.json` 6,893；`cards.json` 4,523；`quiz.json` 5,611；`chat.json` 1,978；`meta.json` 3,885；`notes.md` 9,787。

实测元数据：BV 条目 `platform=bilibili`、`title=降低认知负担，让文字折叠｜科研工具第二弹！TextFold 开发者实操`、`author=Chatchan`、`duration=297`、`status=transcribed`、`transcriptSource=local-whisper`、`transcriptChars=1256`、`cardCount=18`，transcript 84 段 / zh，summary 1498 字、chapters 6、concepts 6、quiz 11、chat 1 条；YT 条目 `platform=youtube`、`vid=dQw4w9WgXcQ`、title `Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)`、`duration=213`、`transcriptSource=youtube-sub:en`、`transcriptChars=2029`、`cardCount=23`，transcript 61 段 / en，summary 1405 字、chapters 4、concepts 3、quiz 10、chat 1 条。`meta.files` 里保存的是**绝对 Windows 路径**（如 `C:/Users/Administrator/.dsh/bili-study/library/.../video.mp4`），换根目录或迁移后该字段失效（当前读取逻辑不依赖它，但 UI 概览 `client/client.js:357` 与工具 `show` `index.js:210` 会展示）。

### 3.3 存储透明化现状

- 面板能看到的只有设置页最后一行 `数据目录：` + `env.dataRoot`（`client/client.js:547`）；**`env.library` 虽由 status 返回（`index.js:167`）但客户端没有任何使用**（全文 grep `env.library` 无命中）。
- 设置页顶部写死「配置文件位于 `~/.dsh/bili-study/settings.json`」（`client/client.js:486`），若用户用 `BILI_STUDY_HOME` 覆盖则文案错误。
- **没有**：存储用量/各目录占用、打开文件夹、复制路径、清理缓存/导出目录、删除导出副本、设置路径/位置按钮；`/library` 返回的条目里也**没有文件大小/占用字段**（`store.js:51-60`）。
- `export` 写入固定 `library/<id>/notes.md`（`index.js:144-147`），不询问位置、不更新 `meta` 里的导出时间；`notes.md` 在重新生成笔记/总结后不会刷新——实测 mtime：BV `notes.md` 14:30 而 summary/notes/cards/quiz 15:20；YT `notes.md` 15:18 而 quiz 15:23、summary/notes 15:23（mtime 均为本地时间）。**两份导出都已落后于最新产物**。
- `delete` 仅 `fs.rm(store.videoDir(id))`（`index.js:150-155`），**不会删 `DATA_ROOT/exports/<id>-*.json` 副本**，也不会删（将来可能有的）封面缓存；隐私删除不彻底。
- `exports/` 仅由 HTTP `/jobs` 路径写入（`index.js:385-398`，白名单 action `ingest,summary,notes,cards,quiz,learn`），Agent 工具调用不写 exports；`exports` 没有索引、没有 UI、没有保留策略。文件名 `(params.id || result?.id || 'latest') + '-' + action + '.json'` 直接拼接**请求传入的 `params.id`**（`:394`），未过 `safeId`——虽然多数 action 先经 `loadVideo`（内部用 `safeId`）限制了可达性，仍是待加固的路径拼接点。
- 并发/损坏：`writeJson` 用同目录 tmp + rename 原子写（`store.js:25-35`），`meta/transcript/summary/notes/cards/quiz/chat` 走它；但 `notes.md` 是直接 `fs.writeFile`（`index.js:146`），媒体下载直接写目标文件（`bili.js:240`），无锁，同一视频两个 job 并发时可能互相覆盖。

---

## 4. 配置现状与「凌乱」的根因

### 4.1 默认值与存取语义

`DEFAULT_SETTINGS = { cookie:'', asrModel:'small', language:'zh', keepMedia:true, provider:'', model:'', youtubeProxy:'', youtubeCookies:'', youtubeMaxHeight:720 }`（`lib/index.js:19`，**10 个扁平键、无 schema/版本字段**）。`loadSettings()` 读 `DATA_ROOT/settings.json`，失败或无文件**静默回退默认值**（`:20-22`）；`saveSettings(patch)` 合并当前值，**只接收 DEFAULT_SETTINGS 中存在的键**（`:26`），写 JSON 后尝试 `chmod 0600`（`:28`，Windows 上基本无效；`docs/DETAIL.md:51` 也承认是「本机明文，Desktop 用户可读」）。**当前 `settings.json` 不存在**，所以现在运行时（若刚启动未保存过）是默认值；cookie 状态在本机不能成立为「已配置」，直到首次保存/扫码。`GET /status` 由 `loadSettings` 驱动，不缓存。

**暴露面**：
- `GET /status` 的 `settings` 只回：`hasCookie, hasYoutubeCookies, youtubeProxy, youtubeCookies:''(恒空), youtubeMaxHeight, asrModel, language, keepMedia`（`index.js:309`）；**不含** `provider, model, cookie` 原值，也**不回 `youtubeCookies` 路径**（只能知道有没有）。`env` 里另有 bool `cookie`、`youtube.cookies` 与 `dataRoot/library`（`:167`）。
- `POST /settings` 成功回 `hasCookie, hasYoutubeCookies, youtubeProxy, youtubeMaxHeight, asrModel, language, keepMedia, provider, model`（`:383`）——**但客户端不消费 `provider/model`**；`:382` 构造的 `safe`（把 cookie 改成 `'saved'`）是**未使用变量**，实际返回用的是 `next` 的挑字段副本（未泄露 cookie 原值）。
- `POST /settings` 传空串可清 cookie（`saveSettings` 对 `patch` 中存在的 key 直接赋值，`:26`）；`/settings` 没有 CSRF/类型/范围校验（`youtubeMaxHeight`、`asrModel` 可传任意值）。

### 4.2 客户端 settings 状态与保存

- 初始 state 写死 `{hasCookie:false, hasYoutubeCookies:false, youtubeProxy:'', youtubeCookies:'', youtubeMaxHeight:720, asrModel:'small', language:'zh', keepMedia:true, cookie:''}`（`client/client.js:175`）——没有 `provider/model/hasYoutubeCookiesPath` 等。`loadStatus()`（`:183`）把 status.settings 回填上述字段；`useEffect` 挂载时调用（`:185`），点「设置」按钮时再调 `loadStatus()`（`:561`）。
- 「保存设置」`saveSettings()`（`:304-313`）：payload 固定 `youtubeProxy, youtubeMaxHeight, asrModel, language, keepMedia`，**仅当非空**才附加 `cookie`、`youtubeCookies`（`:308-309`）→ POST `/settings` → 提示「已保存」并把两个输入清空（`:311`）→ `loadStatus()`。这是「留空不再清空」的修复。
- **「退出登录」**（B 站）：直接 `apiPost('settings', {cookie:''})` 立即清（`:493`），不经过保存按钮，也没有确认。**YouTube cookies 无清除入口**：只能输入一个新路径并保存；留空不会清（`:309`），状态也不回显已存路径（`placeholder` 仅「已保存（留空表示不修改）」，`:510`）。
- **「扫码登录 B 站」**（`:267-289`、`:491-498`）：POST `/bili-qr` 后 `setInterval(poll,2000)` 轮询 `/bili-qr-poll`；`scanned/expired/ok` 三种提示；`ok` 时服务端**已直接 `saveSettings({cookie})`**（`index.js:353-354`）并 `loadStatus()`（`client:284`）；**与全局「保存设置」是两套写入时机**。`bili-qr` 返回 `{key,url,dataUrl,ascii}`（`index.js:344`），但 UI 只在无 dataUrl 时显示 URL（`:496`），**从不显示 ascii**。`openBiliQr` 关二维码只清 timer 和 state（`:290-293`）；切到别的 tab 时 timer 仍在跑（组件未卸载），只有关闭/过期/成功才 clear。
- **「测试 YouTube」**（`:295-302`）：POST `/yt-test` 传当前输入框的 `youtubeProxy`（不一定已保存）；服务端只用**已保存**的 `settings.youtubeCookies`（`index.js:371`）。成功/失败写 `settingsMsg` 一个字符串；没有持久化测试结果、没有字段级错误。
- 状态回显缺陷：`hasCookie` 为 true 时，手动 Cookie textarea 的 placeholder 写「已保存（留空表示不修改）」（`:498`），但该 textarea 始终 `value=settings.cookie`（初始为空），不会显示已存内容；`hasYoutubeCookies` 同理。`settingsMsg` 是 `bs-muted` span（`:534`），**无 `aria-live`**。

### 4.3 为什么看起来「凌乱」——逐条定位

1. **单页混排、无分组导航**：设置不是一个带 tab 的子页面，而是 `viewSettings()` 一个函数、单列 `max-width:620px` 的长滚动（`client/client.js:84`、`:482-550`）。它和视频详情的 8 个 tab 共用同一个 `tab` state，`'settings'` 只是特殊值（`:583`），没有设置内部子 tab / 锚点 / 分组标题组件。
2. **共享项被「塞进」YouTube 段**：B 站块 `:488-500` → `.bs-sep` `:501` → 粗体 `YouTube` `:502` → 代理 `:503-507` → cookies.txt `:508-512` → 画质 `:513-517` → **紧接着** 语音转写模型 `:518-522` → 语言 `:523-526` → 保存视频和音频 `:527-530` → 保存/测试按钮 `:531-535`。**ASR/语言/keepMedia 没有自己的标题或分隔**，视觉上归属 YouTube，但实际两者共用（`index.js:52-54`）。
3. **一个「保存设置」+ 多个立即生效动作**：全局保存（`:531-535`）覆盖全部字段；B 站扫码结果立即写盘，退出登录立即写盘；B 站手动 cookie 又要按保存。保存行为边界不一致；没有 dirty 标记、没有未保存离开提示。
4. **命名不对称**：`cookie`（B 站，值可为 `SESSDATA=...` 或裸值，`bili.js:14-18`）vs `youtubeCookies`（**文件路径**，`index.js:54`、`ytdlp_helper.py:12-13`）；UI 有 `hasCookie`/`hasYoutubeCookies`，但响应里还出现恒空 `youtubeCookies:''`（`:309`）；B 站 cookie 是「凭据内容」，YouTube cookies 是「路径」，同一面板都叫 cookies，容易误解。
5. **设置类型混杂**：凭据（`cookie`,`youtubeCookies`）、网络（`youtubeProxy`）、下载画质（`youtubeMaxHeight`）、ASR 行为（`asrModel`,`language`,`keepMedia`）、LLM 路由（`provider`,`model`）都在同一对象/同一文件，没有分组、没有注释、没有迁移版本；`saveSettings` 只按键合并，无法区分「未传（不改）」与「显式清空」的语义——现在靠前端省略键来模拟，导致 YouTube cookies 无法清空。
6. **隐藏配置**：`provider`/`model`（`index.js:19`，`analyze.js:7-16` 优先使用）在界面上完全不可见、不可设；`asrModel` 虽有 base/small/medium 按钮（`:520`），但实际只有 small 已下载，切到 base/medium 会首次**在线下载模型**（`transcribe.py:45-46`），UI 未提示此点。
7. **自检信息与真实不符/不完整**：`environment()` 的 `proxy` 用 `yt.resolveProxy(settings)`（`index.js:166`），它只读 `settings.proxy`，**不读 `settings.youtubeProxy`**（`youtube.js:40-49`）；因此手填了代理时，自检仍可能显示自动探测到（或不是实际用的）代理，只是 `proxyConfigured` 布尔另报。自检不查 qrcode、模型文件、ffprobe、cookies 文件是否存在（`:157-168`）；`status` 只在进设置/保存后刷新，没有「重新检测」按钮。
8. **提示/文档不一致**：设置页顶部硬编码 `~/.dsh/bili-study/settings.json`（`:486`）；README 同时说「设置页 → YouTube → 代理地址」（`README.md:22`），但当前 UI 根本没有 YouTube tab/子页；README 的目录清单未提 `exports/`；`docs/CAPABILITY-SUMMARY.md:27,33` 还写着「没有 QR 扫码登录」（v0.2.0 已实现）——文档与实现不同步进一步造成「凌乱」观感。

### 4.4 配置字段矩阵

| 字段 | 默认 | UI 位置 | 作用/消费点 | 备注 |
|---|---|---|---|---|
| `cookie` | `''` | B 站段 textarea `:498`；扫码/退出 `:491,493` | `opIngest`→pipeline `bili.getView/getSubtitleList/getDash`（`index.js:51`、`pipeline.js:102-132,189`） | 扫码写多 cookie；手动可裸 SESSDATA；明文 |
| `youtubeProxy` | `''` | `:505` | `opIngest` 优先用，否则自动探测（`index.js:49`）；`/yt-test` body.proxy 优先（`:363`） | 自检 proxy 忽略它（见上） |
| `youtubeCookies` | `''` | `:510` | `opIngest` → `prepareYouTube` cookies → helper `cookiefile`（`index.js:54`、`youtube.js:77-82`、`ytdlp_helper.py:12-13`） | 仅路径；文件不存在时 helper 静默忽略 |
| `youtubeMaxHeight` | `720` | 360/480/720/1080 段按钮 `:515` | `youtube.download` 的 `--max-height`（`youtube.js:144-145`） | 只影响 mp4，不影响字幕/ASR |
| `asrModel` | `small` | `:520`（base/small/medium） | `opIngest` → `prepare` → `transcribe.py --model`（`index.js:52`、`pipeline.js:157,314`） | 仅无可用字幕时用；共享 B/YT |
| `language` | `zh` | `:525`（zh/en/auto） | 字幕语言偏好 + ASR 语言（`pipeline.js:219-226,313-314`） | 共享；YouTube 在 zh 且无中文字幕时改用 auto（`:309-314`）；B 站直接传 `lang` |
| `keepMedia` | `true` | `:529`（true/false 两段） | `opIngest` 的 `keepMedia`（`index.js:52`，可被工具 args.keepMedia 覆盖 `:225`）；`pipeline.js:170-176,327-333` | 「只保留音频」B 站无字幕路径仍下视频（§6 R1） |
| `provider` + `model` | `''` + `''` | **无 UI** | `analyze.currentRoute` 优先二者同时非空，否则 `ctx.agentDefaultModel.currentSelection()`（`analyze.js:7-16`） | 可经 API/手改 settings 设置；status 只回当前 route；UI 不可见 |

---

## 5. 已实现能力与缺口

### 5.1 能力总览（代码事实）

- **输入**：B 站 BV/av/`b23.tv`/`bili2233.cn`/带 `?p=` 分 P（`bili.js:34-62`、`pickPage :77-83`）；YouTube watch/youtu.be/shorts/live/embed 或 11 位 ID（`youtube.js:13-24`）。**没有播放列表/合集批量导入**（YouTube `noplaylist:True`，`ytdlp_helper.py:9`；B 站只取单 P）。
- **元数据**：B 站 `x/web-interface/view`（`bili.js:65-75`）；YouTube `yt-dlp extract_info`（`ytdlp_helper.py:25-46`）。
- **字幕优先**：B 站 WBI (`x/player/wbi/v2`) + 旧 `x/player/v2` 两路、按中文优先评分排序、取前 3 条候选（`bili.js:110-146`、`pipeline.js:132-145`）；YouTube 人工字幕 + 自动字幕 json3、按 language 排候选、最多试前 6 种（`pipeline.js:215-227,284-298`、`youtube.js:101-138`）。
- **ASR 回退**：无可用字幕→抽 16k 单声道 WAV（ffmpeg）→ faster-whisper CPU int8（`pipeline.js:148-165,300-322`、`py/transcribe.py:52-70`）；失败抛 `ASR_FAILED`（`pipeline.js:57-59`）。
- **媒体**：B 站 DASH 选 AVC 最高码率视频 + 最高带宽音频（`bili.js:161-178`）→ `audio.m4a`、`video.m4s` → ffmpeg `-c copy` 封装 `video.mp4`（`pipeline.js:64-70,180-211`）；YouTube yt-dlp H.264 ≤ maxHeight + m4a → mp4（`ytdlp_helper.py:91-112`）；音视频已存在则复用（`pipeline.js:187,206,340-355`）。
- **AI 产物**（都经 `ctx.llm.stream`，`analyze.js:18-41`；route 默认 DSH 当前模型，`:7-16`）：总结（Markdown 7 段，`:82-88`）、知识点笔记 JSON（`:91-145`，含章节/要点/证据/概念/公式/易错/收获；宽松 JSON 解析 `:93-112`；证据/时间戳修复 `:149-204`）、思维导图 = 由 notes.chapters 在客户端直接渲染的缩进树（`client/client.js:400-414`；`notesToMindmap` 等导出函数**未被使用**）、闪卡 12–20 张（`:235-247`，实测 18/23 张）、自测题 8–12 道 choice/short + 解析（`:250-262`，实测 11/10 题）、追问（`:264-299`：`tokenize` + `rankSegments` 简单词面打分 top10 → 拼接上下文 → LLM；**不是向量/BM25**；返回 citations）、`notes.md` 导出（`:302-325`）。
- **导出**：`notes.md` 固定写到 library 目录（`index.js:140-148`），含总结/笔记/闪卡/自测/原文；**不含 chat**；不会自动更新（§3.3）。
- **资料库**：`listVideos` 读所有子目录 `meta.json`，按 `updatedAt` 倒序（`store.js:37-49`）；摘要含 `platform`、`hasSummary/hasNotes/cardCount` 等（`:51-60`）；`getVideo` 逐文件读（`:62-71`）。

### 5.2 B 站扫码登录（已实现，未实测）

- **协议端点**：`PASSPORT='https://passport.bilibili.com/x/passport-login/web/qrcode'`（`bili.js:182`）；`qrGenerate()` POST/GET `${PASSPORT}/generate`（`:187`）返回 `{url,key:qrcode_key}`（`:191`）；`qrPoll(key)` GET `${PASSPORT}/poll?qrcode_key=...`（`:196`）。**非官方 OAuth**，是 B 站 Web 端 passport 接口（README `:31` 已声明）。
- **状态机**：`86101→waiting`、`86090→scanned`、`86038→expired`、`0→ok`、其它→`{state:'error',message}`（`bili.js:199-203`）。成功时保留 `SESSDATA, bili_jct, DedeUserID, DedeUserID__ckMd5, sid`（`:183,204-222`），先读 `Set-Cookie`（`getSetCookie`），缺失再 fallback 从 `data.url` query 取，仍无 SESSDATA 抛 `QR_NO_COOKIE`（`:214-220`）；拼成 `k=v; ...` 字符串返回（`:221`）。
- **二维码渲染**：`/bili-qr` 运行 `py/qr_svg.py --url ... --out DATA_ROOT/.qr-render.json`（`index.js:333-345`）；脚本用 `qrcode.image.svg.SvgPathImage` → base64 data URL（`qr_svg.py:10-17`），失败退化为方块字符矩阵 `text`（`:21-30`）。读完即删（`index.js:342-343`）。**UI 只显示 dataUrl 的 `<img>`（alt=「B站登录二维码」，`:495`）；失败只显示可复制的链接（`:496`）；`ascii` 从未展示**。
- **UI**：「扫码登录 B 站」按钮 `client/client.js:491`；`qr` 存在时「关闭二维码」`:492`；`hasCookie` 时「退出登录」`:493`；提示行 `:497`；状态 2s 轮询 `:274-287`。**轮询是 setInterval，错误时不清除**（`:276-287` 只有 scanned/expired/ok 分支清 timer；error/throw 分支继续跑）；客户端判断 `p.ok === false`（`:277`）但 `/bili-qr-poll` 的 value 实际没有 `ok` 字段（只有 state/message，`index.js:356`），所以服务端 `state:'error'` 只会走到 else「状态：…」并**继续轮询**。二维码过期后仅提示重新点击（`:280`），没有自动刷新。
- **缺口**：成功只回 userId 到前端并显示一次（`:283`），不保存昵称/UID 到设置；「退出登录」只是本地清 cookie（`:493`），**不调用 B 站登出/失效接口**；无多账号；不做 CSRF token 使用；扫码成功后的写入绕过「保存设置」；没有登录后的实际校验（如 nav 接口确认账号）。**本次未联网扫码，端点/状态码均来自代码阅读**。

### 5.3 YouTube 登录

- **只有 `cookies.txt` 路径**：UI 输入框 `client/client.js:509-511`，文案要求 Netscape 格式、Get cookies.txt 导出；存 `settings.youtubeCookies`（`index.js:19`）；`opIngest` 传给 `prepareYouTube` 的 `cookies`（`:54`）；`youtube.js:79-80,157-159` 追加 `--cookies`；`ytdlp_helper.py:12-13` **仅当路径 isfile 时才设 cookiefile**，否则静默忽略。
- **没有**：YouTube OAuth/设备码/浏览器 cookie 读取/扫码；没有 cookies 内容校验、`--cookies-from-browser`；没有清除已存路径的 UI（§4.2）；状态不回显路径；没有提示文件是否有效（doctor 只报 bool）。`friendlyError` 对 bot 验证的错误提示指向「设置 → YouTube 填写 cookies.txt」（`youtube.js:69`），该路径在 UI 中现为设置单页里的一个字段（无 YouTube tab）。

### 5.4 资料库 / 存储 / 搜索缺口

- **无平台筛选**（`platform` 字段存在于 summary `store.js:53` 但 UI 不展示也不用）；**无搜索/排序**（只有固定 `updatedAt` 倒序，`store.js:47`）；左侧列表仅显示标题、作者、时长、总结/笔记徽章（`client/client.js:571-574`）；无分页/虚拟滚动（一次全量 DOM）；无「按状态/失败/未转写」过滤；无刷新按钮。
- 资料库加载：`refreshLibrary` 仅挂载、每次 job 完成、删除后调用（`client/client.js:182,185,217,253`）；`apiGet` 失败被 `catch {}` **静默吞掉**（`:182`），无错误提示。`listVideos` 逐个 `await readJson`（`store.js:42-46`），条目多时串行 I/O 慢。
- 文件路径/导出/占用：见 §3.3；**无**存储管理。

### 5.5 错误处理与可访问性

**错误处理**：
- 客户端 `apiGet/apiPost`：非 2xx 或 `json.ok===false` 抛 `new Error(json.error || 'HTTP '+status)`（`client/client.js:94-105`），**丢失服务端 `code`**；`pollJob` 遇 job error 只取 `message`，**丢弃 `job.error.code`**（`:204`）。
- 顶层 `error` 横幅有 `role='alert'`（`:563`），但设置保存/YouTube 测试/扫码提示 `settingsMsg/qrMsg` **无 `aria-live`**；busy 横幅（`:564`）也无 live。
- 静默 catch 很多：`refreshLibrary`（`:182`）、`environment` 各项（`index.js:161-166`）、封面（`:320,328-331`）、`getThumbnail`（`youtube.js:163`）、settings `chmod`（`:28`）、`onProgress` 未接；**故障可能无提示**。`openVideo` 失败→`setError`（`:194`）；`runJob` 失败→`setError`（`:219`）；ask 失败有专门文案（`:263`）。
- **`learn` 部分失败被吞**：`opLearn` 对 summary/notes/cards/quiz 各自 `try/catch` 并写 `*Error`（`index.js:133-136`），HTTP job 仍 `status:'done'`；客户端 `doLearn` 拿到 `done.result` 就 `openVideo`（`client/client.js:226-231`），**从不检查 `summaryError` 等**；用户只会看到对应 tab 为空，无解释。
- 工具 `execute` 捕获所有错误转文本返回（`index.js:238-240`），Agent 收到 `视频学习助手出错（CODE）：...`；没有结构化 error 字段。
- `/bili-qr-poll` 等 QR 错误后 `setInterval` 继续（§5.2）；`/yt-test` 用 HTTP 200 + `value.ok:false` 表示失败（`index.js:374-376`），与其它路由 `ok:false` 约定不一致。
- 无重试/断点恢复/取消：任务 `running` 无法终止；页面刷新/重启即丢 job 状态；`/jobs/clear` 只清非 running（`index.js:405`）。
- 上传/请求体：`readBody` 无大小上限（`index.js:295-299`）；`POST /jobs` 请求参数无类型校验（`:386-397`）。本次未认证请求 `GET /api/bili-study/status` 返回 HTTP 401，说明上游 `webServer` 层存在访问保护；**该层不在本插件代码内、未审计**，插件路由自身未见鉴权/CSRF/限流。

**可访问性（源码核对，无 axe 运行）**：
- 表单 `<label>` 未 `htmlFor`、input 无 `id`/`aria-label`，仅靠 placeholder（`client/client.js:489-529`）；B 站 cookie 的 textarea 与 label 同样未关联。
- 顶部 tab 是一排 `<button>` 但**无 `role=tablist/tab`、`aria-selected`、`aria-controls`**（`:578-580`）；设置页是 `tab==='settings'` 的普通内容（`:583`）。
- 时间戳 `.bs-ts` 是 `span onClick`，**不可聚焦、无键盘处理**（`:115` 及 `:371,453` 等）；`.bs-flash` 有 `role='button', tabIndex=0, onKeyDown`（`:422`）算少数例外，但 Space 未 `preventDefault`；自测选项是 `div`（`:437`）非控件；错误横幅「关闭」和 busy「查看」是 `span onClick`（`:563-564`），不可键盘操作。
- 仅 2 处 `aria-hidden`（图标 `:602`）、1 处 `alt`（封面 `:326`）、1 处二维码 `alt`（`:495`）、`role=alert`（`:563`）；emoji 当图标用；未见 `focus-visible` 样式（仅 `.bs-input:focus` border，`:19`）。小号低透明度（`.55/.6`，`:16,51,76` 等）对比度存疑。
- 原生 `window.confirm` 用于删除（`:251`）、`alert()` 用于导出成功（`:246`）——阻塞式、不可定制、不利自动化/读屏。

### 5.6 AI 链路的能力边界（事实）

- **长转写被截断**：`transcriptForPrompt` 默认上限 52,000 字符，超出后拼接最后 30 段（`analyze.js:52-64`）；summary/notes 用 52,000（`:85,137`），cards 42,000（`:238`），quiz 36,000（`:253`）且 notes JSON 只取前 16,000（`:254`）。`chunkTranscript` 已写但**无调用**（`:66-79`，grep 仅定义处）→ 长视频内容丢失且**无用户提示**。
- **JSON 容错**：`parseJsonLoose` 去代码围栏、截取首尾 `{...}`/`[...]`、去尾逗号（`analyze.js:93-112`）；失败抛 `BAD_JSON`。
- **时间戳修复**：`snapToTranscript` 用字符 bigram 重叠找最近片段（`:149-163`）；纠正 `mm:ss` 被当整数（`:165-171`）；证据分数阈值 0.38、概念 0.5。
- **追问**：词面匹配（拉丁/数字 2+、中文 1–2 字 token），命中即 +1/+2，数字额外 +3，取 top 10（`:265-288`）；无命中时取前 10；无 embedding/BM25/重排；引用是所选片段前 120 字（`:298`）。
- **无 token 流式反馈**：`streamCompletion` 等流走完才返回整段（`:29-32,40`），客户端只能等 job done；进度是粗粒度 log（且 ASR 未接 onLine）。
- **无并发控制/幂等**：重复点「一键学习」可并发跑同一个 id；`force` 只在工具入参/`opIngest` 用（`index.js:51-52`、`:225`），**UI 没有重转/强制刷新入口**；「重做总结/笔记」是直接重新生成并覆盖。

---

## 6. 风险与债务清单（按优先级）

| ID | 级别 | 问题 | 证据 | 影响 |
|---|---|---|---|---|
| R1 | 高 | B 站 `keepMedia=false` 且无字幕时仍下载视频/mux | `pipeline.js:150` 无字幕 ASR 调 `ensureMedia(..., keepMedia:true)`；`ensureMedia` 在 `:198-209` 据此下视频轨并 mux；`keepMedia` 仅在 `:170-176` 控制 meta.files | 「只保留音频」不生效，额外占盘/流量，且 meta.files 不记账 |
| R2 | 高 | 删除不清理 `exports/` 副本 | `index.js:150-155` vs `:394` | 用户「删除」后学习产物 JSON 仍留在 `exports/`，隐私删除不彻底、占盘 |
| R3 | 高 | 凭据明文落盘，权限保护在 Windows 基本无效 | `index.js:19,28`（`chmod 0600` 包 try）、`docs/DETAIL.md:51`；扫码写 5 个 cookie（`bili.js:183`） | 同机可读；无加密/系统凭据库；当前无 settings.json，首次保存即出现 |
| R4 | 中 | `VERSION` 不一致 | `lib/index.js:14` `0.1.0` vs `package.json:3` `0.2.0`；`/status` 回 VERSION（`:309`） | 诊断/升级/自动化读到错误版本 |
| R5 | 中 | 无任何测试、无 scripts、无 git、无 lockfile | 递归无 test/spec；`package.json` 无 `scripts`；`dsh-bili-study/.git` 不存在；无 npm 依赖故 lockfile 缺省 | 重构 0.3.0 无回归网；改动靠手测 |
| R6 | 中 | 客户端单文件 46,902 B / 632 行，无构建/拆分/lazy | `client/client.js:1-632`；整份 CSS `:12-91`，`StudyApp` `:162-598`，`viewSettings` `:482-550` | 改设置页/资料库动全身；无法按需加载；审阅成本高 |
| R7 | 中 | `notes.md` 与生成物不同步 | `index.js:144-147` 只在 export 时写；实测两库 `notes.md` mtime 早于 summary/notes/cards/quiz（§3.3） | 用户读到旧笔记；导出结果被误认为最新 |
| R8 | 中 | `exports/` 重复全量产物、无清理/无 UI/无保留策略 | `index.js:394`；实测目录不存在但逻辑每成功 job 写一次 | 存储不可见增长；与 library 重复；删除不联动 |
| R9 | 中 | `exports` 文件名直接拼 `params.id` | `index.js:394` vs `store.js:13-15` 的 `safeId` | 路径注入风险（当前受 loadVideo 前置约束）+ 文件名可控 |
| R10 | 中 | 任务仅内存、无取消/无上限/无互斥 | `index.js:33-45,405`；`startJob` 不排队 | 重启丢任务；并发同视频写竞争；长任务无法停止 |
| R11 | 中 | 部分失败被吞且 UI 不展示 | `index.js:133-136`；`client/client.js:226-231` 只看 `done.result` | 用户以为「学完了」但无总结/笔记，原因不明 |