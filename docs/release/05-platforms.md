# 05 · 平台扩展架构：从两个硬编码平台到适配器注册表 + 通用 yt-dlp 兜底

> 作者：platform-architect（task-8） · 只读审计 + 设计，未修改任何产品代码、配置或数据。
> 快照时间：2026-12-20 17:23–17:45（Asia/Shanghai）。审计对象：`dsh-bili-study/` 工作区（0.4.0 基线 vs. lead 并行落地的 0.5.0 generic 实现）。
> 引用行号以 17:45 的工作区为准；基线行号标为「0.4.0」。全文只回答平台扩展这一项，存储、发布、命名见同目录 06/07/08。

## 0. 结论（先看）

1. **方向已定且已落第一版**：0.5.0 把 `platformOf()` 扩成 `bilibili | youtube | generic | null`（`lib/pipeline.js:89-96`），任何非 B 站/YouTube 的 http(s) URL 走 yt-dlp 通用适配器（`pipeline.js:103-109`、`:241-358`），本地 ID 为 `web-<host>-<hash>`（`lib/youtube.js:29-38`）。B 站仍走专属 web API 适配器。7 条平台单测全过（`test/platforms.test.mjs`，实跑 7 pass）。
2. **但现在的「注册表」只完成了命名与分发，不是可扩展的适配器注册表**：`lib/platforms.js` 只有 label/badge/host 常量；`pipeline.prepare` 仍是三个 `if`（`pipeline.js:105-107`）；`index.resolveIdFromUrl` 另有一套**与 prepare 不一致**的分支——这是本审计发现的 **P0 缺陷**（§4.1），会让 B 站链接的 show/tag/ask/export 找不到视频。发布前必须修。
3. **yt-dlp 兜底可行，但要诚实降级**：本机 yt-dlp 2026.12.12 共 **1756 个 extractor**、supported sites 列表 1735 个条目（134 个标 Currently broken）；同一依赖已在 YouTube 路径验证，复用它成本最低（§3、§5）。实测 archive.org 元数据与下载走通（lead），但 Vimeo 已要求登录、TED 被 403 ASN 拦、archive.org 的 10 分钟 AVI ASR 返回 0 段——说明「能下载」≠「能转写/能总结」。
4. **B 站/YouTube 不应被 generic 取代**：B 站的分 P、DASH、WBI 字幕、扫码登录；YouTube 的 11 位 ID、自动字幕、cookies 校验——这些专属行为保留专用适配器；generic 只做「无登录、尽力而为」的第三方长尾（§5）。
5. **路线**：0.5.1 修 P0 + 补元数据/空转写守卫；0.6 抽出真正的 `PlatformAdapter` 对象（detect / resolveId / prepare / capabilities）与单一注册表，补 VTT/SRT 字幕解析、按站 cookies、稳定 ID（§6）。验收清单在 §7。

## 1. 现状：0.4.0 硬编码在哪（基线）

0.4.0 的代码里「平台」是散落在 5 个文件里的字符串比较，没有任何注册点。下表是基线快照（`dsh-bili-study-0.4.0.zip` 解包核对）的行号；右列是 0.5.0 的现状。

| # | 硬编码位置（0.4.0 基线） | 写了什么 | 0.5.0 现状 |
|---|---|---|---|
| 1 | `lib/pipeline.js:84-89` `platformOf()` | 只认 YouTube / B 站，返回 `null` 给其他一切 | 改为 `bilibili | youtube | generic | null`（`pipeline.js:89-96`） |
| 2 | `lib/pipeline.js:95-99` `prepare()` | `youtube → prepareYouTube`，**其余全部** `prepareBili`（未知输入会被当 B 站并报「不是可识别的 B 站视频链接」） | 三路分发 `prepareYtdlp(...,'youtube') / prepareYtdlp(...,'generic') / prepareBili`（`:103-109`） |
| 3 | `lib/index.js:384-392` `resolveIdFromUrl()` | 先 `yt.extractId` → `yt-<id>`，否则一律 `bili.resolveInput + getView` → `<bvid>-p<page>`（**带网络请求**） | 在 B 站之前插入 generic 分支（`:386-399`）→ 引入 P0，见 §4.1 |
| 4 | `lib/index.js:287-307` 工具 description / 参数 | 「多平台视频学习助手（B 站 / YouTube）」、`platform` 参数只写 `bilibili | youtube`、`url` 只列两类链接；`id` 只给两类样例 | description 加了其他站点（`:289-291`, `:304`）；**`platform` 参数说明未改**（`:301`）；旧别名 `:380` 仍写两类 |
| 5 | `lib/index.js:93-101` `opIngest` | 永远读 `youtubeProxy/youtubeCookies/youtubeMaxHeight`，把 `cookie` 传给 pipeline | 未变（`:94-102`）；generic 复用 YouTube 代理与 cookies |
| 6 | `lib/index.js:29,38,47` settings / `fromV2` / `toV2` | `bili` 与 `youtube` 两套配置段 | 未变；没有 per-platform 或 generic 配置段 |
| 7 | `lib/index.js:489-494` `/cover` | `platform === 'youtube'` 才读本地 `cover.webp`，否则按 B 站 header 去抓远程图 | 未变（`:492-501`）→ generic 本地封面不会被走，见 §4.3 |
| 8 | `lib/index.js:600-617` `/yt-test` | 只测 YouTube 固定视频 | 未变（`:607-624`）→ generic 无连通性自检 |
| 9 | `lib/index.js:320-323, 358` 提示文案、`321` list 徽标、`332` search 徽标 | 三元 `youtube ? 'YouTube' : 'B站'` | list/search 改用 `labelOf()`（`:323`, `:334`）；空库/缺 url 文案仍写两类（`:322`, `:360`） |
| 10 | `lib/index.js:543-553` `youtube-cookies` 校验 | 只接受 `youtube.com / google.com` 行 | 未变 → 非 YouTube 站点无法用 cookies |
| 11 | `lib/analyze.js:43-49, 82, 91` | metaBlock 写「UP 主」；SUMMARY/NOTES 系统提示词写「B 站视频 / UP 主」 | 未变 |
| 12 | `client/client.js:647, 889, 945-946, 971` | 设置 4 tab 固定「B 站 / YouTube」；资料库平台筛选/徽标只有两值；空态、placeholder 只提两类 | 新增 `platformLabel/platformClass`（`:152-153`）、generic 徽标 `.gen`（`:109`）、`其他站点` 筛选仅在存在 generic 时出现（`:949-956`）；设置 tab 与多处文案仍两类 |

**结论**：0.5.0 把「入口识别」与「generic 执行」补上了，但「哪些地方还假设只有两个平台」的账没有清——上表 4、5、6、7、8、9、10、11、12 就是扩展面清单。

## 2. 0.5.0 generic 实际做了什么（已落地，逐行核实）

| 能力 | 代码 | 说明 |
|---|---|---|
| 识别 | `pipeline.js:89-96` | YouTube 先判 → B 站 BV/av → `b23.tv`/`bili2233.cn` → 任意 `https?://` 为 generic → 其余 null |
| 分发 | `pipeline.js:103-109` | 无适配器对象；三条硬编码 if。`opts.platform` 可强制，但工具没有暴露该入参 |
| Local ID | `pipeline.js:242-254`；`youtube.js:29-38` | YouTube `yt-<11位>`；generic `web-<slug>-<fnv32 base36>`；B 站 `<bvid>-p<page>`（`:117`） |
| 元数据/字幕/ASR/媒体 | `pipeline.js:241-358` 复用原 `prepareYouTube` | 由 `platform` 标志切 `siteLabel`（`:255`）；字幕源写成 `<extractor或generic>-sub:<lang>`（`:315`）；ASR 保持 `local-whisper` |
| 媒体格式 | `py/ytdlp_helper.py:95-113` | 音轨候选加了 `/best`（`:99`）；`pipeline.js:366-369` 动态扫描 `audio.(mp4|mkv|ogg|flac|aac|wav|mov)` |
| 错误翻译 | `youtube.js:79-88` | 新增 `Unsupported URL`→`UNSUPPORTED_URL`、`No video formats found`→`NO_FORMATS` |
| 测试 | `test/platforms.test.mjs` | 7 用例：YouTube/B 站/generic/garbage 识别、ID 前缀与确定性、label、tag。**未覆盖** B 站 URL 走 resolveId、`?v=` 误判、capability、空 ASR |
| 辅助 | `lib/platforms.js` | `PLATFORM_LABELS`、`labelOf`、`badgeClass`、`GENERIC_HOSTS`、`isGenericUrl`、`platformIcon`。后四个**当前无人 import**（仅 `labelOf` 被 `index.js:14` 使用） |

## 3. 用 yt-dlp 作第三方兜底：可行性论证

### 3.1 覆盖与依赖成本（实测）

| 事实 | 数值 / 证据 |
|---|---|
| 已装 yt-dlp | **2026.12.12**（`venv\Scripts\python.exe -m yt_dlp --version`，与 README 依赖一致） |
| extractor 数 | `yt_dlp.extractor.list_extractors()` → **1756** 个；注意一个站点常拆成多个 extractor（播放列表/用户/子功能），不等于 1756 个独立网站 |
| 官方支持列表 | [supportedsites.md](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md) 当前 **1735** 条，其中 **134** 条标 *(Currently broken)*；README 自述支持 [thousands of sites](https://github.com/yt-dlp/yt-dlp#readme) |
| 本项目已覆盖站点（extractor 名命中） | Vimeo 11、TED 9（含 TedTalk/TedSeries）、Twitter 7、TikTok 8、Douyin 1、Bilibili 19、YouTube 21、Instagram 5、Facebook 5、Reddit 1、Twitch 7、Dailymotion 4、Baidu 1、Youku 2、iQiyi 1、Xigua(Ixigua) 1、Weibo 3、XiaoHongShu 1、AcFun 2、SoundCloud 9、Bandcamp 4 |
| 成本 | 不新增依赖；`yt-dlp` 已在 venv、`py/ytdlp_helper.py` 已有 meta/captions/download/thumb 四个子命令、`lib/youtube.js` 已有封装、`pipeline` 的字幕→ASR→媒体→AI 链路完全复用 |

**可行**：对一个「长尾 URL 粘贴后尽力学习」的需求，用 yt-dlp 一次拿到几十到上千站点的元数据/音视频，远优于逐站写 API（每站都像 B 站那样要签名、WBI、风控）。

### 3.2 本机实测（只读探测，2026-12-20 17:30–17:40）

| 目标 | 结果 | 解读 |
|---|---|---|
| 直链 MP4 `w3schools.com/html/mov_bbb.mp4` | `generic|Generic|mov_bbb|mp4`，时长 NA | **generic extractor 对任意页面/直链兜底可用**；但元数据极薄（无时长/无字幕） |
| SoundCloud（经 127.0.0.1:7890 代理） | `Soundcloud|574858791|Robbery|240.529|m4a|subs=NA` | 音频型站点可走通元数据；无字幕 → 必须 ASR |
| Vimeo `vimeo.com/76979871` | 报错：`The web client only works when logged-in. Use --cookies ...` | 站点已收紧；**通用兜底不能假设匿名可用**，需要按站 cookies（当前不支持） |
| TED Talk | 报错 `HTTP Error 403: Forbidden-ASN` | 数据中心/代理出口被 ASN 拦截；不是代码 bug，但意味着同一 URL 在不同网络下结论不同 |
| archive.org `BigBuckBunny_124`（经代理，直连时曾 `SSL CERTIFICATE_VERIFY_FAILED`） | 元数据成功；lead 报告 318 MB 视频下载成功；**10 分钟 AVI 的 ASR 返回 0 段** | 需要 `BILI_STUDY_YTDLP_NO_CHECK_CERTIFICATES=1` 才过自签根（`ytdlp_helper.py:11-13`）；ASR 空结果是新的失败形态，见 §4.4 |
| Python 可选依赖 | `curl_cffi` / `websockets` / `brotli` 均未安装（`find_spec` → False） | 需要 TLS 指纹伪装或 JS 运行时的站点会失败；0.6 可把它们列为 optional extra，不是默认必装 |

> 说明：Vimeo/TED 的失败与 archive.org 证书报错来自本机 17:30 左右的 shell 探测；archive.org 的成功下载与 0 段 ASR 来自 lead 的 `_test_generic.mjs` 运行（日志无最终结果行，本文按 lead 口述记录，标为「lead 报告」）。

### 3.3 限制与必须诚实告知用户的地方

| 限制 | 证据 | 影响 / 处置 |
|---|---|---|
| **字幕格式只认 json3** | `ytdlp_helper.py:77` 固定 `subtitlesformat: json3`；`youtube.js:115-135` 的 `parseJson3` 只解析 `events[].segs[].utf8` | 非 YouTube 站点通常给 vtt/srt/ttml/ass；要么 yt-dlp 转不出 json3 直接失败（被 `pipeline.js:320` 的 catch 吞掉），要么降级 ASR。0.6 必须加 vtt/srt/ttml 解析 + `--sub-format vtt/srt/best` 回退 |
| **自动字幕少数站点才有** | helper 返回 `subtitles` / `automatic_captions` 的键（`:29-46`）；`ytCaptionCandidates`（`pipeline.js:227-239`）按 YouTube 的 zh/en 偏好排序并取前 6 个 | generic 大量条目 `subs=NA`（SoundCloud、direct mp4 实测）；无字幕即 ASR，长音频耗时成倍 |
| **登录/cookies 不支持 generic** | `index.js:550-553` 只收 `youtube.com/google.com` 的 cookie 行；`opIngest` 只传 `youtubeCookies`（`:100`） | Vimeo/TED 这类已要求登录或拦 ASN 的站无法用现有设置解决。0.6 需「按站点 cookies 文件 + host 白名单校验」，且凭据不得进日志/导出 |
| **代理与 TLS** | `opIngest` 永远读 `youtubeProxy`（`:95`）；`ytdlp_helper.py:11-13` 的 `nocheckcertificate` 是**全局开关**（环境变量），一旦打开对 YouTube 也关闭证书校验 | 代理配置命名应为 `proxy` 而非 `youtubeProxy`；证书豁免应仅对用户显式确认的主机生效，并在 doctor 里显示为「⚠ 已关闭 TLS 校验」 |
| **播放列表被静默截断为第一条** | `ytdlp_helper.py:9` `noplaylist: True`；`:33-34` `if info.get('entries'): info = info['entries'][0]` | 用户贴合集/频道/搜索 URL 时会得到第一个视频且毫无提示。0.6：检测 `entries` 长度>1 时返回 `PLAYLIST_UNSUPPORTED` 或确认后按列表导入 |
| **直播不支持** | `pipeline.js:271` 抛 `YOUTUBE_LIVE` / `SITE_LIVE` | 明确的范围声明；YouTube 的文案与 generic 共用（`SITE_LIVE` 已分支），可接受 |
| **格式不可控 / 合并失败** | `ytdlp_helper.py:99` 音频候选含 `/best`（可能带视频）；`:103-105` 视频优先 avc1+mp4，可能回落 `best`（可能 webm/av1）；`merge_output_format: mp4` | 无 ffmpeg 或编码不支持时合并失败；`ensureYouTubeMedia`（`pipeline.js:360-383`）的回退链只覆盖少数容器；ASR 抽 WAV 依赖 ffmpeg（`:328`） |
| **文件名 / 路径** | 输出模板固定 `audio.%(ext)s` / `video.%(ext)s` / `cover.webp`，不使用 `%(title)s`；目录 `store.videoDir(id)` 经 `safeId`（`store.js:13-18`） | **无路径穿越风险**（这点是好的）。但扩展名由站点决定，`:367-368` 白名单之外的 `audio.*` 会被忽略；`cover.webp` 实际可能是 jpg/png（`youtube.js:168` 固定文件名），`/cover` 却按 `webp` 返回 |
| **extractor 名字段实际为空** | `pipeline.js:291` 读 `info.extractor`，但 `cmd_meta`（`ytdlp_helper.py:31-43`）只回传白名单字段，**没有 `extractor`/`extractor_key`** | generic 的 `meta.extractor` 恒为 `''`；字幕源变成 `generic-sub:en` 而非 `ted-sub:en`。一行可修（见 §5.2） |
| **ID 不稳定 / 可能碰撞** | `youtube.js:32` 把 `pathname + search` 整体做 FNV 哈希 | 实测同一视频：`vimeo.com/76979871`→`web-vimeo-com-2dyk4m`，`?share=copy`→`...-1ky8foc`，结尾 `/`→`...-1n4kpuz`，`player.vimeo.com/video/76979871`→`web-player-vimeo-com-qejy`——**4 个目录**。另：B 站链接 `?vd_source=...` 若 11 字符会被 `yt.extractId` 误判 YouTube（§4.2） | 需要 URL 归一化（去 utm_*/share/t/list/si、去尾斜杠、统一 host）+ 优先用 yt-dlp 的 `extractor_key:id` 做键；见 §4.5 |
| **站点随时会坏** | 134/1735 条标 broken；Vimeo 昨天还能匿名今天要登录 | 产品文案要写「其他站点是尽力而为（best-effort），不保证可用」；doctor 应显示 yt-dlp 版本并提示升级 |
| **错误码仍叫 YouTube** | `youtube.js:79-89` 的 `YOUTUBE_BOT/UNAVAILABLE/PRIVATE/MEMBERS/NETWORK` 对 generic 同样抛出，兜底文案写「YouTube 处理失败 / 连不上 YouTube」 | generic 用户看到「YouTube」会困惑；0.6 改成中性 `SITE_*` 或按 `platform` 生成文案 |
| **DRM 不碰** | yt-dlp 不破解 DRM；需要订阅/登录/付费的站点会以 `UNSUPPORTED_URL`/`NO_FORMATS` 结束（`youtube.js:84-85`） | 在 tool description（`index.js:291`）已写明「不支持需登录/DRM 的站点」；保持这条声明 |

## 4. 0.5.0 实现的问题清单（按严重度）

### 4.1 P0 — `resolveIdFromUrl` 把 B 站 URL 当 generic（发布阻塞）

`lib/index.js:386-399` 现在的顺序：

```js
const vid = yt.extractId(url); if (vid) return `yt-${vid}`;
if (/^https?:\/\//i.test(url) && !/(?:b23\.tv|bili2233\.cn)\//i.test(url)) return yt.extractUrlId(url);
const ref = await bili.resolveInput(url, ...); return `${view.bvid}-p${pageNo}`;
```

而 `prepare()` 的分发是 `platformOf()` 先判 B 站（`pipeline.js:89-96, 103-109`）。两条路径不一致，且 generic 分支只排除了 b23 短链，**没有排除 `bilibili.com`**。

实测（node 直接调用，17:42）：

| 输入 URL | `platformOf` → prepare 的 id | `resolveIdFromUrl` 返回 | 后果 |
|---|---|---|---|
| `https://www.bilibili.com/video/BV1JHJD6fEU8?p=2` | `bilibili` → `BV1JHJD6fEU8-p2` | **`web-bilibili-com-i54k1l`** | `action=show/tag/ask/export/summary/...` 传 `url` 时 404「找不到视频」 |
| `https://www.bilibili.com/video/av170001` | `bilibili` → `BV…-p1`（经 API） | **`web-bilibili-com-1f5lyfu`** | 同上 |
| 已入库 B 站样本 `BV1JHJD6fEU8-p1` | — | 用其 `meta.url`（`https://www.bilibili.com/video/BV1JHJD6fEU8`）调用 `show(url=...)` 也会命中 generic | 回归 |

**修法（0.5.1 最小改动）**：`resolveIdFromUrl` 改为调用 `platformOf(url)`，只做无网络的 ID 派生：

- `youtube` → `yt-${yt.extractId(url)}`（`watchUrl` 规范化后取 id，见 4.2）
- `generic` → `yt.extractUrlId(normalizeUrl(url))`
- `bilibili` → 尽量**不请求网络**：BV 直接 `<bvid>-p<extractPage(url)>`；av 需 `getView` 解析成 bvid（可接受一次 API），或统一存 `meta.url` 为播放页 URL 并先查库。
- 增加单测 `for each adapter: resolveId(input) === prepare(input).id`（mock 网络/用纯函数部分）。

### 4.2 P1 — `yt.extractId` 用裸 `[?&]v=` 匹配，任意站都可能被判成 YouTube

`lib/youtube.js:21`：`m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);` 不校验 host。实测：

- `https://www.bilibili.com/video/BV1JHJD6fEU8?v=dQw4w9WgXcQ` → `yt:` dQw4w9WgXcQ → `platformOf` = **youtube**（B 站链接被抢走）
- `https://vimeo.com/76979871?v=abcdefghijk`、`https://www.ted.com/talks/x?utm_campaign=abcdefghijk` → 均被判 youtube
- 相反 `?vd_source=abcdefghijk` 没问题（`vd_` 不匹配 `v=`）。

**修法**：URL 输入只在 host 为 `youtube.com / www.youtube.com / m.youtube.com / music.youtube.com / youtu.be / youtube-nocookie.com` 时走 YouTube 解析；裸 11 位 ID（`:16`）保留。并给 `platformOf` 的判定顺序加 host 级约束（B 站 host 先判），或改为注册表按优先级 `detect`。

### 4.3 P1 — generic 的封面、设置、连通性仍是「YouTube 的影子」

- `/cover`（`index.js:492-501`）：只有 `platform === 'youtube'` 读本地 `cover.webp`；generic 下载了本地封面也会走远程 fetch（带 B 站 Referer）。改为「本地 `cover.webp` 存在即返回；否则按平台适配器给 headers」。
- settings：`youtubeProxy/youtubeCookies/youtubeMaxHeight`（`index.js:29`、`:94-102`）被 generic 复用。命名与 UI 让用户以为只有 YouTube 用；改成 `proxy/cookiesFile/maxHeight` 并迁移旧键（`fromV2` 已有 v1→v2 迁移的先例，`index.js:33-50`）。
- `/yt-test`（`:607-624`）：只测 YouTube；应改为 `platforms` 或 `/site-test`，可传任意 URL。

### 4.4 P1 — ASR 返回 0 段仍被标成 `transcribed`

链路：`transcribe.py:64-68` 用 `vad_filter=True` 后只保留 `text` 非空段；`pipeline.js:337-340` 无条件 `meta.transcriptSource='local-whisper'`、`meta.transcriptChars = 0`、`saveTranscript(segments: [])`；`:346-347` 无条件 `meta.status='transcribed'`。`hasTranscript`（`:303`）要求 `prior.transcript.segments.length`，所以下次还会重跑 ASR（浪费）。

**实测**：archive.org 的 10 分钟 AVI（lead 报告）走完下载→抽 WAV→Whisper，返回 0 段。可能原因：音轨是音乐/静音、VAD 滤掉、或 AVI 音轨抽取失败；无论哪种，**产品层面必须当失败/待复核处理**，不能进入 AI 总结（空转写会让模型自由发挥）。

**修法**：`if (!data.segments?.length) { meta.status='empty'; meta.transcriptSource='none'; meta.error={code:'ASR_EMPTY',...}; writeMeta; throw StudyError('ASR_EMPTY', '语音转写为空（可能无对白/纯音乐）；已保留音频，可重试或换字幕来源'); }`；`opLearn` 对 `ASR_EMPTY` 跳过 summary/notes/cards/quiz；`/status` 与资料库显示「转写为空」。

### 4.5 P0/P1 — 通用 ID 不稳定，会分叉资料库

详见 §3.3 的 4 条实测。`web-<host>-<hash>` 把整个 query 掺进哈希。**修法**：

1. 先归一化：小写 host、去 `www.`、去尾 `/`、丢弃跟踪参数 `utm_*`、`share`、`si`、`t`、`list`、`fbclid`、`gclid`、`ref` 等；保留有语义的参数（`?p=`、`?v=`）。
2. 取 `extractor_key` + 上游 `id` 作为主键更稳（如 `web-ted-<talk id>`）；但 `prepare` 前要 metadata 才能拿到，`resolveId` 不能连网 → 建议仍用**归一化 URL 哈希**做本地主键，另存 `extractorKey`、`upstreamId`、`canonicalUrl` 供去重与展示。
3. 历史数据不迁移：`meta.id` 是权威，`resolveId` 以库里 `meta.url` 匹配优先；新任务用新规则。

### 4.6 P2 — 死代码 / 文案漂移 / 小问题

- `platforms.js:28-36` `GENERIC_HOSTS` 注释说「allowlist 让未知 URL 报错」，但 `isGenericUrl`（`:43-47`）对所有 http(s) 返回 true，且二者都无人调用。**要么删，要么真的用**（建议：不做硬 allowlist，yt-dlp 自己报 `UNSUPPORTED_URL`；`GENERIC_HOSTS` 可删或仅做 UI 推荐站列表）。
- `pipeline.js:277` `if (!isYt) info = info;` 是空操作；`pipeline.js:1` 文件头注释仍写「Supports Bilibili and YouTube」。
- `pipeline.js:376` 音频模式也返回 `videoPath=join(dir,'video.m4s')` 与 `mp4Path=video.mp4`（文件不存在）；`meta.files` 写入前应 `existsSync` 过滤。
- `index.js:301` search 的 `platform` 描述没列 `generic`；`:304` 的 `platform=generic` 措辞让用户以为有该入参；`:322`、`:360` 仍只提两类；`:380` 旧别名 description 未提其他站点。
- `client.js:650` 设置 tab、`:675`、`:782`、`:920`、`:933` 等仍有「B 站 / YouTube」两平台表述；`:152-153` 与 `platforms.js:8-22` 的 label 逻辑重复（服务端/客户端各一份，易漂移）。
- `analyze.js:46` `UP 主：`、`:82/91` 系统提示词写「B 站视频、UP 主」——对 TED/Vimeo 语义不对；改为「作者 / 创作者」并按 `meta.platform` 注入一句站点背景即可。
- `youtube.js:166-179` `getThumbnail` 固定写 `cover.webp`，不校验 content-type；`.jpg/.png`  bytes 会用 webp 的 MIME 返回。
- `youtube.js:13-24` 的 11 位裸 ID 判定 `!/^BV/i.test(s)` 很脆：任意 11 位字母数字（如 `abcdefghijk`）都会当 YouTube ID。当前工具描述允许「11 位视频 ID」，可保留，但应只在 `action=learn/ingest` 的入参上宽松；`resolveIdFromUrl` 不应把它用在 URL 字符串上。

## 5. 目标架构：PlatformAdapter 接口 + 单一注册表

### 5.1 接口（0.6 目标；JSDoc 风格，纯 JS 无构建）

```js
/** @typedef {'bilibili'|'youtube'|'generic'} PlatformId */
/**
 * @typedef {Object} PlatformAdapter
 * @property {PlatformId} id
 * @property {string} label            // 'B站' | 'YouTube' | '其他站点'
 * @property {string} badgeClass       // 'bili' | 'yt' | 'gen'
 * @property {number} priority         // 越大越先；generic 必须最低（0）
 * @property {(input: string, settings: Settings) => boolean} detect
 *   // 纯函数、不联网；deterministic；generic 仅在没有任何专用适配器命中时接管
 * @property {(input: string, settings: Settings) => Promise<{ id: string, canonicalUrl: string, page?: number, vid?: string }>} resolveId
 *   // 必须满足不变量：resolveId(input).id === prepare(input, ctx).meta.id
 * @property {(input: string, ctx: PrepareContext) => Promise<VideoMeta>} prepare
 *   // ctx = { settings, log, force, keepMedia, asrModel, lang, page, signal }
 * @property {PlatformCapabilities} capabilities
 * @property {PlatformAuth} auth
 */

/**
 * @typedef {Object} PlatformCapabilities
 * @property {'api'|'ytdlp'} engine
 * @property {boolean} metadata
 * @property {'native'|'ytdlp'|'none'} manualSubtitles
 * @property {boolean} autoSubtitles
 * @property {boolean} asr
 * @property {'dash'|'ytdlp'|'none'} video
 * @property {number|null} maxHeight      // null = 不设上限
 * @property {boolean} multiPart          // B 站分 P
 * @property {boolean} playlist
 * @property {boolean} live
 * @property {boolean} requiresLoginForSome
 */

/** @typedef {{ kind: 'bili-sessdata'|'netscape-cookies'|'none', hosts?: string[] }} PlatformAuth */
```

**设计要点**

1. **detect 是唯一事实来源**。`prepare` 与 `resolveIdFromUrl` 都先 `registry.for(input)`；不再有第二套 if 链（4.1 的根因）。`platformOf(input)` 保留为 `registry.for(input)?.id ?? null` 的兼容包装。
2. **resolveId 与 prepare 同源**。`prepare` 的第一步就是调用自己的 `resolveId` 拿 `id`；`meta.id` 不在两条路径各算一次。
3. **generic 永远最后**（priority 最低），且 `detect` 为 `isHttpUrl(input) && !isDedicatedHost(input)`；B 站 host（`bilibili.com`、`b23.tv`、`bili2233.cn`、`bilibili.tv` 另议）必须被 B 站 adapter 先接走。
4. **能力驱动 UI/工具**：`capabilities` 决定（a）`page` 参数是否可用（仅 B 站 multiPart）；（b）是否显示「代理/cookies」设置；（c）`show` 的元数据字段（`bvid/cid` 只 B 站有）；（d）设置页要不要显示「其他站点是尽力而为」。不要按 `platform === 'youtube'` 散落 if。
5. **prepare 共享骨架**：`prepareYtdlp` 已被 YouTube 与 generic 共用（`pipeline.js:241-358`），说明骨架是对的。0.6 把它提为 `prepareViaYtdlp(input, { adapter, ... })`，YouTube adapter 只提供 `resolveId`（watchUrl/11 位/字幕语言偏好/cookie host/`YOUTUBE_*` 错误）与 `capabilities`；generic adapter 提供 URL 归一化 ID 与 `SITE_*` 错误。B 站 `prepareBili`（`:111-181`）保持独立实现，只暴露同样的 `prepare` 签名。
6. **注册表**：`lib/platforms.js` 从常量表升级为 `const adapters = [bilibili, youtube, generic]`，导出 `registry = { list, get, for(input), capabilitiesOf(id), labelOf, badgeClass }`。新增平台 = 加一个适配器文件 + 在数组 `import` 一行；不改 `pipeline`/`index`/`client` 的切换逻辑。
7. **服务端为 label 的唯一来源**：`/status` 或 `/platforms` 返回 `[{ id, label, badgeClass, capabilities }]`，客户端只渲染，不再在 `client.js:152-153` 复制一份。
8. **设置按 adapter 命名空间**：`settings.json` 的 `schema: 3` 可含 `platforms: { bilibili: { cookie, ... }, youtube: { proxy, cookiesPath, maxHeight }, generic: { proxy, maxHeight, cookiesByHost? } }`；`fromV2` 兼容 `youtube.*` → 新结构。

### 5.2 0.5.1 可立即做的低风险修补（不改架构）

| # | 改动 | 位置 | 验收 |
|---|---|---|---|
| 1 | `resolveIdFromUrl` 走 `platformOf`；B 站分支纯函数算 id | `index.js:386-399` | §4.1 表格三行全部返回 prepare 同款 id |
| 2 | `extractId(url)` 仅对 YouTube host 生效 | `youtube.js:13-24` | `?v=` 误判 4 例不再命中 |
| 3 | `cmd_meta` 输出 `extractor` / `extractor_key` / `webpage_url` / `extractor_id` | `ytdlp_helper.py:31-43` | generic 元数据 `meta.extractor='TedTalk'`，字幕源 `<extractor>-sub:en` |
| 4 | ASR 0 段 → `ASR_EMPTY`，不写 `transcribed` | `pipeline.js:337-347`；`transcribe.py:68` 不变 | 模拟空 segments 时 meta.error.code=ASR_EMPTY、状态不是 transcribed；`learn` 不调用 LLM |
| 5 | 本地封面对所有平台生效 | `index.js:496-501` | generic 本地 `cover.webp` 200；不存在才回源 |
| 6 | 工具 description：`platform` 加 `generic`；删「platform=generic」误导 | `index.js:301, 304, 380` | `video_study` schema 文本与实际一致 |
| 7 | 删无用的 `GENERIC_HOSTS` / `isGenericUrl` / `platformIcon` 或接入 | `platforms.js` | 无死 export |

### 5.3 0.6：真正的注册表 + 能力驱动

- `lib/platforms/bilibili.js`、`youtube.js`、`generic.js`（或保持单文件导出 3 个对象，避免无谓拆文件）。
- `platforms.js` 导出 registry；`pipeline.platformOf/prepare` 只做委托；`index.resolveIdFromUrl` 只做委托；`GET /platforms` 给客户端；client 资料库筛选由 `/platforms` 生成（含 `generic` 计数）。
- 设定：`proxy`、`cookiesPath` 从 `youtube*` 改名并迁移；generic 的按站 cookies 放独立文件（`cookies/<host>.txt`，chmod 600，不入日志/包），校验时按 host 匹配。
- 字幕管线：`ytdlp_helper.py` captions 改用 `subtitlesformat: 'vtt/srt/best'` 或按 `ext:"json3"` 优先；Node 侧加 `parseWebVtt` / `parseSrt` 归一化到 `{start,end,text}`（与 `parseJson3` 输出同构），失败再降级 ASR。

## 6. B 站专用适配器 vs 通用 yt-dlp 的边界

| 维度 | B 站（专用，`prepareBili`） | YouTube（专用适配器 + yt-dlp） | 第三方 generic（yt-dlp 兜底） |
|---|---|---|---|
| 为什么不用 generic | 分 P（`bvid`+`p`+`cid`）、WBI 签名、DASH 选轨、官方字幕、扫码/SESSDATA 登录、官方 AI 总结接口 | 11 位 ID 语义、自动字幕语言偏好、cookies 校验与 bot 提示、封面本地化、最大 720p | 长尾站点，无专属 API；不值得逐站适配 |
| 元数据来源 | `api.bilibili.com/x/web-interface/view`（`bili.js:65-75`） | `yt-dlp extract_info`（`ytdlp_helper.py:29-46`） | 同 YouTube |
| 字幕 | 站方 CC / AI 字幕（`bili.js:110-146`），WBI | json3 人工/自动字幕（`youtube.js:137-151`） | 仅当 yt-dlp 返回 json3 可解析；否则 ASR（0.6 加 vtt/srt） |
| 媒体 | DASH→m4a+m4s→ffmpeg（`pipeline.js:182-213`） | yt-dlp → mp4 ≤maxHeight | 同 YouTube，格式/容器因站而异 |
| 登录 | SESSDATA（扫码 / 粘贴） | cookies.txt（仅 `youtube.com/google.com`） | 0.5 无；0.6 按站 cookies，可选 |
| 本地 ID | `<bvid>-p<page>` | `yt-<11位>` | `web-<host>-<hash>`（0.6：归一化 URL / extractor+id） |
| 失败语义 | `BiliError`（中文、带 B 站业务码） | `YOUTUBE_*` / `YTDLP_MISSING` | `SITE_*` / `UNSUPPORTED_URL` / `NO_FORMATS` / `ASR_EMPTY` |
| 质量承诺 | 官方/非官方 web API，接口变可能坏 | 已有端到端实测 | **best-effort，不保证**；站点改版/登录/ASN/DRM 均可能失败 |
| 何时会被 generic 抢走 | —（必须禁止） | —（必须禁止） | 仅当 URL 不是 B 站/YouTube 且是 http(s) |

特别地：`bilibili.tv`（B 站国际版）与 `bilibili.com` 是不同站，yt-dlp 有独立 extractor（BiliBili）；**不要**把 `*.bilibili*` 一概判成 B 站专用，只匹配 `bilibili.com` / `b23.tv` / `bili2233.cn`。`bilibili.com` 上的番剧/课程（bangumi/cheese）超出当前 B 站 API 适配器（`getView` 只解普通投稿），可在 0.6 由 B 站适配器显式报「暂不支持番剧/课程」，或路由给 generic——二选一并写明，别静默失败。

## 7. 路线与验收

| 版本 | 内容 | 验收（可执行） |
|---|---|---|
| **0.5.0（已落地）** | 识别三值；generic 走 yt-dlp；`web-` ID；资料库「其他站点」；README/CHANGELOG 声明；7 条单测 | `npm test` 7/7 pass；archive.org 元数据/下载走通（lead 实测） |
| **0.5.1（发布前必须）** | §5.2 的 7 项：resolveId 统一、`?v=` 限制、helper 加 extractor、ASR 空守卫、封面、description、死代码 | 新增单测：① B 站 URL 经 `resolveId` 与 `prepare` 得同一 id（mock）；② `?v=` 4 例不误判；③ `parseJson3`/字幕候选对 generic 不抛；④ 空 segments 触发 ASR_EMPTY 且 not transcribed；⑤ archive.org 的 0 段 ASR 给出可读错误而非空总结 |
| **0.6.0** | adapter 对象 + registry；`/platforms` 能力接口；VTT/SRT 解析；按站 cookies；URL 归一化+稳定 ID；设置 `schema: 3` 迁移；`/site-test` | ① 注册顺序：B 站/YouTube 永不被 generic 抢；② 不变量 `resolveId(id输入) === prepare.id`（三适配器）；③ 同一 Vimeo 链接 4 种写法 → 同一 local id；④ 有 vtt 字幕的站点不走 ASR；⑤ 设置旧键迁移后 YouTube 行为不变；⑥ 纯函数层单测 ≥15 条 |
| **0.6.x / 0.7** | 播放列表/合集（显式支持或明确拒绝）；per-site 代理；可选 `curl_cffi` extra；搜索/推荐站列表 | 粘贴合集 URL 有明确提示；doctor 显示 yt-dlp 版本与可选依赖状态 |

**建议验收矩阵（0.5.1 起纳入 `npm test`）**

| 输入 | 期望 platform | 期望 resolveId（无网络） | 期望 prepare.id |
|---|---|---|---|
| `BV1JHJD6fEU8`、`https://www.bilibili.com/video/BV1JHJD6fEU8?p=2`、`https://b23.tv/x` | bilibili | `BV1JHJD6fEU8-p1` / `-p2` / 经短链解析 | 同左 |
| `av170001`、`https://www.bilibili.com/video/av170001` | bilibili | 经 API 解析 bvid 后 `-p1` | 同左 |
| `https://www.youtube.com/watch?v=dQw4w9WgXcQ`、`https://youtu.be/dQw4w9WgXcQ`、`dQw4w9WgXcQ` | youtube | `yt-dQw4w9WgXcQ` | 同左 |
| `https://www.bilibili.com/video/BV1JHJD6fEU8?v=dQw4w9WgXcQ` | bilibili（不是 youtube） | `BV1JHJD6fEU8-p1` | 同左 |
| `https://vimeo.com/76979871` 与 `?share=copy`、尾 `/` | generic | **同一** `web-…` | 同左 |
| `https://example.com/?v=dQw4w9WgXcQ` | generic（不是 youtube） | `web-example-com-…` | 同左 |
| `not a url`、`''` | null | 抛 BAD_INPUT | — |

## 8. 开放问题（需要 lead / 产品拍板）

1. **generic 是否作为对外卖点？** 如果宣传「支持 1000+ 站点」，就必须接受站点随时坏、很多站无字幕、Vimeo/TED 需登录；建议对外口径「支持 B 站 / YouTube；其他 yt-dlp 支持的公开站点可尝试，尽力而为」。
2. **字幕兼容优先级**：0.6 是否把 VTT/SRT 解析列为 P0？（若不列，generic 的「站方字幕」在多数站实际不可用，只能 ASR。）
3. **播放列表**：拒绝（`PLAYLIST_UNSUPPORTED`）还是取第一条（现状）？建议至少**显式提示**，不要静默。
4. **按站 cookies 的存储与 UI**：是否复用现有 YouTube cookies 文件（放 `DATA_ROOT/cookies/<host>.txt`），还是让用户在设置里逐站指定？涉及安全面，需与 06/08 对齐。
5. **ID 迁移**：是否接受 0.6 新规则产生的 `web-…` 与旧目录并存（旧 ID 仍可通过 `meta.id` 访问）？本文建议不迁移旧数据，只对新建生效。
6. **命名**：`platforms.js` 的 `generic` 中文标签「其他站点」是否与最终产品名/文案一致（见 08-naming）。

## 9. 参考

- yt-dlp 支持站点列表（读取于 2026-12-20）：https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md
- yt-dlp README（thousands of sites；`--sub-format`、`--impersonate`、`--cookies`、`--js-runtimes` 说明）：https://github.com/yt-dlp/yt-dlp#readme
- yt-dlp 输出模板与格式选择：同 README `OUTPUT TEMPLATE` / `FORMAT SELECTION` 节
- 本机实测：`venv/Scripts/python.exe -m yt_dlp --version` = 2026.12.12；`list_extractors()` = 1756；Vimeo/TED/SoundCloud/直链 MP4/archive.org 探测见 §3.2（2026-12-20 17:30–17:40）
- 项目内部：`docs/design/01-audit.md`（0.3 审计，模块/行号）、`docs/knowledge/00-overview.md`（0.5 路线）、`CHANGELOG.md`（0.5.0 平台条目）
- 同目录：`07-release-checklist.md`（发布闸门）、`06-storage-standard.md`（ID 与落盘）、`08-naming.md`（改名）
