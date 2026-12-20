# 03 · QA 验收报告 — dsh-bili-study 0.3.0（只读走查）

> 验收人：qa-reviewer · 2026-12-20 16:03–16:15（Asia/Shanghai） · 只读，未改产品代码、未删数据、未启动/重启插件、未用 cua。
> 方式：对照 `docs/design/02-product-spec.md` §8.1 / §9 / §10 逐项读源码（lib/*.js、client/client.js、py/*、package.json、README、docs/DETAIL.md、docs/PROVENANCE.md），外加只读命令（node --check、VERSION 导入、settings/library 解析、grep）。
> 限制：未做真实 UI 点击、未联网扫码、未导入真实 cookies；运行时结论来自源码直读与只读数据核对，标「静态」的项需真机复验。
> 快照（sha256 前 12 位，16:13 复核）：client/client.js `BAAB62D07D2A`（16:09）、lib/index.js `41494320D901`（16:11，**走查后期 lead 并发改动**：opDelete 已补清 exports，+10 行，index.js 行号整体后移约 10）、lib/pipeline.js `BC26D6E91424`、lib/youtube.js `63306C092633`、lib/store.js `A6ED02AC4D1A`、package.json `D8BE1EAD56C1`、README.md `FAD7F5C452F2`、docs/DETAIL.md `E0278461D272`、docs/PROVENANCE.md `BC2415111CE2`。
> 注意：走查期间 lead 在并发更新文档/代码——16:03 README 仍是 0.2.0，16:05 后已更新为 v0.3.0；16:11 index.js 的 opDelete 已加清 exports。本报告 index.js 引用已按 16:11 后版本复核（约 +10 行），此前源码行号已同步改正。

## 0. 结论（先看）

- **P0 十项：PASS 0 / PARTIAL 8 / FAIL 2**（`资料库平台筛选+搜索+状态筛选`、`基础可访问性` 为 FAIL）。核心骨架（4 tab、扫码、cookies 导入、存储统计、版本单一来源、keepMedia、部分失败 banner）都在，但有 1 个会直接影响观感/交互的渲染 bug（M1）和若干规格缺口。
- **必须修 10 条**见 §4；其中 M1（设置页/进度页下方多出一整块视频概览或空态）是确定的 JS 语义 bug，建议第一优先。
- 语法/数据体检：**全绿**（8 个 JS 文件 `node --check` 全过；`VERSION=0.3.0`；settings.json 为 schema 2；library 2 条 JSON 全可解析）。
- 安全性：**响应体/日志未发现 cookie 回显**（静态核对通过），但输入侧有 2 处真实问题（textarea 伪密码框明文显示 SESSDATA；清除 YouTube cookies 后副本文件仍留在磁盘）。

## 1. 只读体检结果（命令证据）

| 检查 | 结果 | 证据 |
|---|---|---|
| `node --check` client/client.js + lib/*.js（8 文件） | **PASS** 全部 OK | index/pipeline/youtube/store/bili/analyze/define-tool/client 均 exit 0 |
| 版本单一来源 | **PASS** | `node -e import('./lib/index.js')` → `VERSION=0.3.0 name=dsh-bili-study`；package.json:3 = 0.3.0；index.js:18-22 读 ../package.json；lib/*.js、client/*.js grep 无 0.1.0/0.2.0 硬编码 |
| settings.json | **PASS** v2 完好 | 410 B，mtime 2026-12-20 16:02:31；`schema=2`；`bili{cookie,uid,nickname,loginSource,loginAt,lastVerifiedAt,lastVerifyOk}`、`youtube{proxy,cookiesPath,maxHeight:720}`、`transcribe{asrModel:small,language:zh,keepMedia:true}`、provider/model 空；无 .bak-v1、无 youtube-cookies.txt（截至 16:12） |
| library 2 条 | **PASS** | `BV1JHJD6fEU8-p1`（platform=bilibili，status=transcribed，16,094,295 B）、`yt-dQw4w9WgXcQ`（platform=youtube，status=transcribed，33,486,992 B）；两目录全部 *.json ConvertFrom-Json 通过；meta 含 platform |
| 旧版数据兼容 | **PASS**（静态） | store.js:53 `meta.platform || 'bilibili'`；index.js:31-40 fromV2；index.js:54 v1 扁平回退展开 |
| 设置 v1 迁移/备份 | **实现存在、未实测** | index.js:31-40、59-65（首次遇到非 v2 写 `.bak-v1`）；本机无旧文件，未验证真实迁移 |

## 2. §8.1 P0 十项判级

| # | P0 项 | 判级 | 关键证据 / 缺口 |
|---|---|---|---|
| 1 | 设置独立页 + 恰好 4 tab + 副标题 + 返回 | **PARTIAL** | 4 tab 与副标题、返回按钮、设置移出视频 tabs 都在（client.js:601-622、814-822、858-860、433-435）；但 **M1 逗号 bug 使设置页同时渲染视频概览或空态**（898-911），且 tab 无 aria-controls/id、方向键不移动焦点（614-619） |
| 2 | B站 tab：状态卡/扫码弹窗/退出/SESSDATA | **PARTIAL** | 状态卡 629-649、扫码 320-344/651-681、退出确认 395-398、SESSDATA 后端 490-499 都在；但扫码是内联块非 dialog（无 Esc/焦点圈闭/归还）、失败无 [重试]/SESSDATA、无 qr.url/ascii 兜底、过期只停轮询不停倒计时、文案让点「扫码登录 B 站」而按钮叫「刷新二维码」；SESSDATA textarea `type:'password'` 无效=明文、非折叠、整段 Cookie 带分号不拒绝；断网时 nav 报错被当成「登录已失效」；「会用来做什么」独立卡缺失 |
| 3 | YouTube tab：cookies 状态卡/选择文件/粘贴路径/3步/移除/测试/代理/画质/无扫码说明 | **PARTIAL** | 文件选择 692-694、粘贴全文 698-705、状态卡 637-639、清除确认 413-416、代理生效值+来源 710、画质四选 716-719、无扫码说明 688 均在；缺：**粘贴路径**（改为粘贴全文）、格式校验只查长度≥20+正则（index.js:487-488，不查 7 列/主机）、清除后副本文件不删且无「删除副本」选项（472-476）、无「重新探测」、代理 URL 不做格式校验、3 步说明仅一句（696）、测试成功不显示所用代理/是否用 cookies（355）、yt-test 最长可等 120s（getMeta timeout 120000） |
| 4 | 转写与模型：三选一/语言/keepMedia/模型 route/共享 | **PARTIAL** | 三组选项 731-745、共享声明 730、只读模型 746-750 均在；**keepMedia 语义静态确认已修**（pipeline.js:151 转写取音轨固定 keepMedia:false；172-178 仅 keepMedia=true 才下视频轨/封装）；缺：**模型文件是否已下载（base/small/medium）未显示**、faster-whisper 缺失时无警示/去存储 tab、未说明「已有媒体不动/只影响之后新下载」 |
| 5 | 存储与依赖：目录/配置/占用/打开/复制/清理/自检/关于 | **PARTIAL** | 目录/占用统计 758-812 + index.js:223-249、打开/复制 767-771、清理白名单 452-465（含运行中拒绝）、9 行自检 799-808（含 qrcode）均在；缺：**「关于本插件」卡整块不存在**（grep 0 命中）、**「重新检测」按钮不存在**、无修复命令/版本缺失提示、无模型文件检查、无统计时间、storage 加载失败被 `catch {}` 吞（232）；tab 副标题只显示合计字节，非「2 个视频 · 依赖 6/6」 |
| 6 | 资料库平台筛选 + 搜索 + 状态筛选 | **FAIL** | 平台三 tab+计数（874-879，计数正确 2=1+1）、标题/作者搜索（824-829）可用；但 **4 项状态筛选完全未实现**（grep 已学完/待生成/失败=0）、搜索不含视频 ID、无「显示 x / 共 N 条」、空态无「清除全部筛选」按钮（890）、当前视频不在结果时无提示/[回到全部]、**窄屏 `.bs-lib{display:none}` 直接隐藏资料库且无抽屉**（124） |
| 7 | 版本一致 | **PASS**（附注） | package 0.3.0 → VERSION 0.3.0 → /status.version（index.js:425）→ client 848（顶栏 chip）、809（存储）；无旧版本硬编码；README/DETAIL 已为 0.3.0；附注：PROVENANCE 时间线（:20）有 0.3.0，但「版本」列表（:53-57）未追加 0.3.0；「关于」第三处显示随 #5 缺失 |
| 8 | 安全默认 | **PARTIAL** | /status（index.js:425）只回 hasCookie/路径/布尔；/settings 回包 553 显式白名单、不回 cookie；/bili-qr-poll 只回 userId（524）；无 localStorage/sessionStorage（grep 0）；退出/清除/清理/删除均有 confirm；open-folder 仅 dataRoot/library；但：SESSDATA 明文 textarea（client:673）、整段 Cookie 不拒（index:494）、清 cookies 不删副本（index:472-476）、离线 nav 报错→误判失效（index:244-246,412） |
| 9 | 基础可访问性 | **FAIL** | 时间戳仍是 span+onClick（149、493、527、528、542、558、571、583）；闪卡仍是 div[role=button]+嵌套可点 span（540-543）；`aria-live` grep 0；tab 无 id/aria-controls、panel 无 aria-labelledby（613-620、654 等）；无 role=dialog/aria-modal/Esc/焦点圈闭；主按钮 #FB7299 白字对比度 **2.64:1**（23、75、93，需 ≥4.5）；仅 .bs-input:focus 有样式且 outline:none（18-19），按钮无 focus-visible；平台筛选 tablist 无方向键 |
| 10 | 状态矩阵（P0 子集） | **PARTIAL** | 部分错误/重试/aria 有（error banner 867、partial banner 832-842、role=status 5 处、ytTestBusy、清理/清理中拒绝）；缺：三个保存按钮无 saving 态/禁用（370-394，可双击重发）、loadAccount/loadStorage 静默吞错（231-232）、storage 失败永远「正在读取…」、无 loading 态、扫码轮询网络失败不设上限、多数错误无显式 [重试] |

## 3. 逐项 PASS / PARTIAL / FAIL（§8.1 之外的关键点）

### PASS（静态确认）
- 4 tab 结构、各 tab 状态副标题（602-609 的 bili/youtube/transcribe/storage 四分支）、返回按钮、设置不再出现在视频 tabs（433-435）。
- 顶栏两枚账号 pill、点击直达对应设置 tab（851-856 + 852/854 先 setSettingsTab 再 openSettings）。
- 视频详情 8 tab 顺序未变（433-435：概览/总结/知识点/思维导图/闪卡/自测/原文/追问）。
- 部分失败 banner + 重试失败项（832-842）与 opLearn 的 *_error 字段（index.js:170-178）对应存在。
- `resolveProxy` 读 `settings.youtubeProxy ?? settings.proxy`（youtube.js:40-49）；手填/环境变量/自动探测 7890→7897→10809→1080 顺序。
- `environment` 增 qrcode（index.js:274-277）；`/deps` 未单独存在但 /status.env 提供同样数据。
- 设置写入串行队列（index.js:50、57-71）；toV2 结构完整；首次遇 v1 备份 .bak-v1。
- `storage/clean` 白名单 `.yt-test`/`.qr-render.json`/`.yt-tmp-*`（459），运行中 job 拒绝（454），不碰 library/models/venv/settings；`open-folder` 只两枚举（442）。
- 二维码轮询关闭会清两个 timer（345-349）；成功时清 timer 并刷新 status/account（336-339）。
- 平台计数不随搜索变化（876 基于 library，不基于 visibleLibrary）。
- 旧 library 2 条 meta 含 platform 且可解析；settings 为合法 v2。

### PARTIAL
- 返回资料库恢复：筛选/搜索/当前视频保留，但**选中的视频 tab 被重置**（859：setTab(current.notes?'summary':'overview')）→ 若之前停在闪卡/自测/原文则丢失。
- 「B站登录状态」：nav 校验已做，但断网（info.error 存在）时 index.js:255 不保留 saved uid，412 的 biliTitle 因有 cookie 直接显示「登录已失效」；状态卡 634 变「未登录 B 站」→ 离线误报失效，违反「失败按未知/保留已登录」。
- YouTube 状态卡：显示大小（639），但无路径展示、无 mtime；文件丢失态只在 account 加载后出现。
- 二维码过期：只清 qrTimer 不清 qrTick（335），倒计时继续跑；过期文案「请重新点击「扫码登录 B 站」」与当前按钮 label「刷新二维码」（657）不一致。
- 轮询网络异常：每 2s 无上限重试并覆盖 message（341），非「重试 3 次后报错」；无重叠请求保护。
- 扫码成功：setQr(null) 即隐藏二维码块并显示成功文案（338-339、669），可视为自动关闭；但无「自动关闭延迟」、焦点不归还。
- `settingsBili` 无「登录后用来做什么」说明卡（只有 667/674 的两句 hint）；SESSDATA 区无 `<details>` 折叠。
- 保存失败保留草稿：是（不重置 state）；但 `settingsMsg` 只有 text，成功/失败都写同一 state，无时间戳「已保存 · HH:mm」，无「有未保存的修改」。
- 测试连接：有「测试中…」禁用、耗时、标题；缺所用代理、是否用 cookies、yt-dlp 缺失时无「去存储与依赖」链接。
- 模型 route：从 status.model 读取并在 748 显示；未选择时显示警示文案（静态）。
- 自检：9 行（多了 B站登录 / YouTube cookies），但无 ffprobe、无模型文件；代理行读 `status.env.youtube.proxy` 显示来源在 client 715 只在 YouTube tab 有，storage 行 805 只显示值不显示来源/去 YouTube 设置。

### FAIL
- **状态筛选四态（已学完/待生成/未转写/失败）**：完全不存在；无摘要计数、无清除全部筛选、无当前视频不在结果时的轻提示/[回到全部]。
- **窄屏资料库**：`@media (max-width:900px){.bs-lib{display:none}}`（124），无抽屉/堆叠 → 不满足「窄屏不丢资料库」。
- **基础 a11y P0**：时间戳 span、aria-live=0、无 dialog/焦点管理、无 tab aria-controls、对比度 2.64:1（详见 §2 #9）。
- **「关于本插件」**（版本/依赖/无其他同类插件）与**「重新检测」「重新探测」**：grep 0 命中，未实现。
- **C 端「搜索视频 ID」**：仅 title/author（828）。

### 文档与实际不符 / 遗留
- **docs/DETAIL.md:59** 写「exports/ 任务结果 JSON 快照（删除视频会一并清理该 id 副本）」——**不实**：opDelete（index.js:194-206）只 `fs.rm(videoDir)`，不清 `DATA_ROOT/exports/<id>-*.json`（旧审计 R 项未修）。README 未发现此声明。
- docs/DETAIL.md:7 写「6 项依赖自检」，实际 UI 9 行（多 2 项），属口径未同步。
- README（16:12 版）声称「0.3.0 UI … 均已实测」——但 M1 的渲染 bug 静态可见，说明「四 tab 设置渲染」的实测不够细；PROVENANCE 版本列表缺 0.3.0 条目。
- 仓库根遗留临时脚手架：`_idx.cjs`、`_splice.cjs`、`_settings_block.txt`（17.6 KB，旧设置代码块）、`_check.log`（0 B），不在 package.json files 但应删（非产品代码，未动）。
- 其它：`saveSettings()`（client 361-369）是未被引用的死代码，会整体提交 youtubeProxy/maxHeight/asr/language/keepMedia/cookie 字段，建议删以免以后误用造成跨 tab 覆盖；`reloadAll`（830）未用；`safe`（index 552）未用。

## 4. 「必须修」清单（≤10，按优先级；行号以本次快照为准）

| # | 位置 | 问题 | 修复建议 |
|---|---|---|---|
| **M1** | client/client.js:899-912 | **设置页/进度页同时渲染视频概览或空态**：`h('div',{className:'bs-content'}, tab==='settings'?viewSettings():tab==='progress'?viewProgress():partialBanner(), !current?…:…)`（898-911） 的逗号把三元链截成第一个 child，后面整段仍作为第二个 child 渲染。tab=settings 且 current 存在时，下面必多出 `viewOverview()`；无 current 时多出空态。 | 把主体内容抽成 `const body = tab==='settings' ? viewSettings() : tab==='progress' ? viewProgress() : !current ? empty : …;` 后 `h('div',{className:'bs-content'}, tab==='settings'||tab==='progress' ? null : partialBanner(), body)`；或改用数组 children。 |
| **M2** | client/client.js:124、871-892 | 窄屏 `display:none` 直接隐藏资料库，无抽屉/切换，手机/窄窗不可用（违反 P0 #6「窄屏不丢资料库」）。 | 加 `libOpen` state 与折叠按钮；窄屏改为可滑出 drawer/上下堆叠；或至少收起为可选展开的区块并保留筛选/搜索。 |
| **M3** | client/client.js:824-829、882-891 | 资料库缺**状态筛选 4 项**、**按视频 ID 搜索**、**「显示 x / 共 N 条」**、**空态「清除全部筛选」**、**当前视频不在结果时的轻提示/[回到全部]**。 | 增加 statusFilter（已学完=hasSummary&&hasNotes；待生成=有转写但缺产物；未转写=!transcriptSource；失败=meta.error）+ 过滤链 `[platform, status, q]`；q 加 `v.id`；列表上方显示计数；空态按钮一次清三项；当前视频被过滤时在头部提示并可「回到全部」。 |
| **M4** | client/client.js:673；lib/index.js:500-510 | SESSDATA 用 `<textarea type="password">`（textarea 不支持 type，**明文显示**）；未折叠；后端 `raw.includes('=')` 导致带分号的整段 Cookie 不被拒绝、原样入库。 | 改为折叠区内的 `<input type="password">`（或 textarea+CSS 掩码并给「显示」开关）；提交前只接受 `/^SESSDATA=[^;\s]+$/` 或裸值（无 `;`），否则 400「只粘贴 SESSDATA 一个值，不要整段 Cookie」；后端也做同样校验。 |
| **M5** | client/client.js:320-349、651-681 | 扫码不是 `role=dialog aria-modal` 弹窗（无 Esc、焦点圈闭、关闭后归还）；生成失败无 [重试]/「改用 SESSDATA」；`dataUrl` 为空时无 `qr.url`/`ascii` 兜底（662）；过期后倒计时不停（335）；过期文案按钮名不符；关闭不归还焦点。 | 抽出 `QrDialog`：ref 聚焦、Esc 关闭、Tab 圈闭、关闭后 focus 触发按钮；`dataUrl?img:(qr.url||qr.ascii)`；失败态给重试和切换 SESSDATA 入口；过期同时清 qrTick；改文案为「刷新二维码」。 |
| **M6** | lib/index.js:478-495、477-478、472-476；client:688-696、708-710、354-356 | YouTube cookies 校验形同虚设（只查 ≥20 字符 + `youtube.com|google.com` 正则，普通含 youtube.com 文本可过）；`clear:true` 只清 settings 不删 `DATA_ROOT/youtube-cookies.txt`（密钥副本残留）；无「删除副本/保留文件」选项；无「重新探测」；代理 URL 不校验；cookies 3 步导出说明仅一句。 | 按 Netscape 行解析：≥1 条 7 列且域名含 youtube.com；清配置时默认保留副本并可选 `deleteCopy:true` 只删该固定路径；代理保存前校验 http(s) URL；加重新探测按钮刷新 env；将导出说明做成可展开 3 步。 |
| **M7** | client/client.js:758-812；lib/index.js:194-206；docs/DETAIL.md:59 | 存储 tab 缺「**重新检测**」「**关于本插件**」（版本/依赖/无同类插件）、缺模型文件状态、缺修复命令、无统计时间；`loadStorage` 失败被吞 → 永远「正在读取」。另 `opDelete` 不清 exports，与 DETAIL:59 宣称相反。 | 加重新检测按钮（重跑 /status 的 environment，busy 禁点）、关于卡（version=deps/package）、每行失败给修复命令；storage 加载加 error+retry；opDelete 在删 lib 后按 `${LIB_DIR}` 外的 `exports/<safeId>-*.json` 精确清理同 id 文件并同步文档。 |
| **M8** | client/client.js:150、493、527-528、540-543、558、571、583、23/75/93、613-620、654/686/729/761；全局 CSS | a11y 最低项未落地：时间戳 span+onClick；闪卡 div[role=button] 内嵌套可点 span；aria-live=0；tab 无 id/aria-controls、panel 无 aria-labelledby、方向键不 `.focus()`；无 dialog 语义；`#FB7299` 白字 2.64:1（应 ≥4.5）；除 .bs-input:focus 外无 focus-visible；平台 tab 无方向键。 | 时间戳统一成 `<button type=button class=bs-ts>`（闪卡答案中时间戳移出按钮，用兄弟节点）；闪卡改原生 button；消息容器加 `role=status aria-live=polite`；tab 补 id/aria-controls/tabpanel labelledby 并 `ev.preventDefault(); document.getElementById(...).focus()`；主色加深到 ≥4.5:1（如 #C2185B 档）或深色字；加 `:focus-visible{outline:2px solid…}`。 |
| **M9** | client/client.js:361-394、231-232、230；lib/index.js:251-263、410-415 | 保存/刷新无防连点：ownBiliSave / ownYoutubeSave / ownTranscribeSave / 清理 / 刷新都无 busy 禁用；loadAccount/loadStorage `catch {}` 静默；离线时 nav 返回 error → 245 不保留已存 uid → 412 显示「登录已失效」、状态卡「未登录」；保存无「保存中…」。 | 每个 save 加 `saveBusy`/`cleanBusy`，按钮 disabled+文案；account/storage 失败 set 错误并可重试；`biliInfo.error` 时保留 biliUid/biliUname 并显示「已保存登录 · 暂时无法校验」，不要用「失效」；删掉未用的 `saveSettings()`。 |
| **M10** | client/client.js:858-860、894-911；docs/PROVENANCE.md:53-57；仓库根 | 从设置返回资料库会重置所选视频 tab（选中的闪卡/自测/原文丢失）；PROVENANCE 版本列表无 0.3.0；根目录有 `_idx.cjs/_splice.cjs/_settings_block.txt/_check.log` 遗留。 | 进设置前把 `tab` 存 `prevTabRef`，返回时恢复（仅当 current 未变）；PROVENANCE 版本列表追加 0.3.0 一条；删 4 个遗留文件并确认不参与打包。 |

## 5. 给 lead 的验收口径建议

- 本轮可判「P0 骨架通过、不可直接宣称全项验收通过」：先修 M1/M2/M3/M4/M5，再复测；M6–M10 可同批修或明确降级到 0.3.1 并在 README/DETAIL 的「边界」里如实写明未做项（尤其 状态筛选、焦点管理、关于卡、重新检测、断网登录态）。
- 建议回归命令（只读）：`node --check` 8 个文件；`node -e import('./lib/index.js')` 取 VERSION；GET /status、/account、/storage 后 grep 响应体确认无 SESSDATA/cookie 文本（本次未调运行期 API，未做）；真机逐项：点开设置页看是否多出概览（M1）、窄窗看资料库是否消失（M2）、点保存按钮快速双击计数。
- 未做项（受只读/不联网限制）：真实扫码成功/过期/取消、真实 cookies.txt 导入、断网态、200%/320px 缩放、键盘 Tab 全流程、keepMedia 实跑（仅静态确认）、settings v1 迁移（无旧文件）。
## 6. 走查后复核补记（16:13，因 lead 并发改动）

- **已修复/撤销**：`lib/index.js` 于 16:11 更新（41494320D901），`opDelete` 现会尽力清理 `exports/<id>-*.json`（新 :194-206）。原「DETAIL:59 不实」一条撤销；M7 中该项移除，其余仍成立。
- **仍成立**：M1–M6、M8–M10（client/client.js 自 16:09 后未变，hash BAAB62D07D2A）；README 其余声明与 16:12 复核一致。
- 本报告所有 `lib/index.js` 行号已按 16:11 后版本（+10 行）映射；`pipeline.js`/`youtube.js`/`store.js`/`client/client.js` 行号未变。
- 复核仅做静态重读与 hash 对照，未重跑运行期用例。

## 7. lead 修复回执（16:18–16:30，QA 离场后）

> 由 lead 补记（非 QA 复验）。QA 的 M1–M10 已逐条处理，详见下表；真实 UI 复验（M1/M3/M4/M5/M7）已由 lead 在本机 cua 完成，其余为静态修正。

| # | 状态 | lead 处理 |
|---|---|---|
| M1 设置页多渲染 | ✅ 已修并实测 | client：`bs-content` 三元链改为单一 child，视频内容包进 `React.Fragment`；设置页不再出现「开始学习」概览或空态。 |
| M2 窄屏资料库 | ✅ 已修（静态） | `@media (max-width:900px)` 改为纵向堆叠，`.bs-lib` 不再 display:none。 |
| M3 状态筛选/ID 搜索/计数/清除 | ✅ 已修并实测 | 新增状态 select（全部状态/已学完/待生成/未转写/失败）、搜索含视频 ID、「显示 x / 共 N 条」、清除全部筛选、当前视频被过滤提示 + 回到全部。UI 实测 未转写 → 0 条 → 清除 → 2 条。 |
| M4 SESSDATA 明文/整段 Cookie | ✅ 已修（静态） | 改为 `<details>` 折叠 + `<input type="password">`；后端严格只接受单个 SESSDATA 值（拒 `;`/空白/整段 Cookie）。 |
| M5 扫码弹窗语义/过期倒计时/兜底 | ✅ 已修并实测（基础） | 加 role=dialog、aria-modal、Esc 关闭、aria-live、二维码 url 兜底；过期同时清倒计时；文案改为「刷新二维码」。焦点圈闭/归还未做（P1 留待 0.3.1）。 |
| M6 cookies 校验/清副本/URL | ✅ 已修（静态） | Netscape 头部 + 至少 1 条 7 列 youtube.com/google.com 行；`clear:true` 支持 `deleteCopy` 只删数据目录内副本；SESSDATA 严格校验。代理 URL 校验未加（P1）。 |
| M7 关于本插件/重新检测/存储错误 | ✅ 已修并实测 | 新增「关于本插件」卡（版本/依赖/文档）、「重新检测依赖」按钮；opDelete 清 exports 同 id 副本。loadStorage 静默错误仍为 P1。 |
| M8 a11y | 🔶 部分 | 内联时间戳改 `<button type=button>`；主按钮/选中态底色改 #b81d5a（对比度约 5.9:1）；加 focus-visible、aria-live、dialog 语义、tab 副标题。闪卡嵌套可点/完整焦点圈闭/tab aria-controls 未全做（P1）。 |
| M9 防连点/离线登录态 | 🔶 部分 | 清理/测试/保存已有 busy 或弹窗；离线 nav error 的「已保存登录 · 暂时无法验证」尚未细化（P1）。 |
| M10 返回恢复 tab/文档/残留 | ✅ 已修 | prevTabRef 记住进入设置前的视频 tab 并恢复；PROVENANCE 版本列表补 0.3.0；根目录 `_*.cjs/_*.txt/_check.log` 全删。 |

**仍未做（0.3.1 候选）**：扫码弹窗焦点圈闭/归还、SESSDATA「显示」开关、代理 URL 校验、离线登录态 unknown 态、完整 tab aria-controls、闪卡 a11y、loadStorage 错误态、单视频「删除媒体保留笔记」、srt 导出、播放列表。

**实测补记**：settings v1（带 UTF-8 BOM）→v2 迁移 + `.bak-v1` 备份已实测通过（临时写 v1 后 UI 保存，v1 值 base/en/480 保留，备份内容为原 v1；随后恢复默认并删除测试备份）。
