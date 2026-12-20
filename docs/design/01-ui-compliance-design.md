# 观笺 DSH UI 合规设计（基线 0.1.0；面向 0.1.1 之后）

> 范围：只做设计与分阶段规划，**不改仓库代码**。基线：仓库 @ `08e8647`（0.1.0，working tree 干净；0.1.1 行号已变，见下文说明）；运行宿主 `0.3.0-rc.4`。
> 规范来源：`dsh-doc` 技能 `references/ui-plugin.md`、`practices.md`；宿主包源码/README 均在 DSH 安装目录的 app.asar 内 `@deepseek-ai/*`。本文行号均为提案前基线行号（`git show 08e8647:client/client.js`；写作期间工作树已有并行改动，以 HEAD 为准）。
> **行号基线说明**：所有行号均指 git `HEAD 08e8647` 的 `client/client.js`（2172 行）。写作期间仓库已有其他并行改动（`client/client.js` 变 2194 行、confirm 行号偏移到 572/578/738/783/796），**引用时以 HEAD 基线为准**（`git show HEAD:client/client.js`）。

## 0. 一页结论

| 项 | 现状 | 目标方案 | 最小风险切入点 |
|---|---|---|---|
| 文案 i18n | 294 行中文硬编码（约 323 个不同中文字面量），只有 `locale/{zh,en}.json` 的 `meta` | 用 `ctx.locale.register('vidglean', {zh,en})` 注册一份字典；`ctx.locale.bind('vidglean')`；`sidebar.panellist` 的 `label` 换成 `() => t('app.title')` | `inject: ['slots','locale']` + 1 个字典 + 头部/导航 ~15 个 key（不重排 JSX） |
| CSS token | 40 行里 60 处**非 fallback** 字面色（29 个唯一值）+ 37 处已有 `var(--dsw-alias-*, <旧暗色字面>)` | 删掉全部 fallback 字面；B 站粉主操作→`--dsw-alias-button-primary-fill` 等；强调/选中语义化；平台徽标走「artwork」边界 | 先删 37 个 fallback（同 token、纯删字符），再换 60 处映射 |
| confirm/alert | 1 处 `alert`（L552）+ 4 处 `window.confirm`（L558/718/763/776） | 自写 `ConfirmDialog`（portal + `role=dialog aria-modal` + focus trap + Escape + 焦点恢复），包成 `confirmDialog(options): Promise<boolean>`，调用点一行替换 | 只替换 `alert`→页内 `role=status` 提示；再替换 3 个设置类 confirm |
| 进度条 | `viewProgress` 只显示日志文本；`/job` 无 progress 字段 | `pollJob` 维护 `jobProgress`（`{mode:'measured'|'indeterminate', phase, current?, total?}`）；`progress` 由 Host `startJob` 的 `setProgress({mode,phase,current,total})` 产生，缺省降级 indeterminate | 前端先按 `status==='running'` 渲染 indeterminate 条（零 Host 改动） |

推荐落地顺序（详见 §6）：**P0 CSS fallback → P1 locale 骨架 → P4 进度条 indeterminate → P3 ConfirmDialog → P2 CSS token 映射 → P5 Host measured → P6 全量文案 → P7 可选**。

---

## 1. 现状与差距（带证据）

### 1.1 结构性事实

- `client/client.js` 2172 行，**无构建**：`window.__ModuleLoader__.load({ id:'dsh-vidglean', factory(require){…} })`（L2–4）；只 `require('react')`（L5）；`h=React.createElement`（L6）；未 require 任何宿主服务包。
- 样式是 L12–139 的模板字符串 `CSS`，由 `apply()` 注入 `<style data-dsh-vidglean>`（L2137–2147）；全部 `vg-` 前缀。
- 注册两处 slot：`sidebar.panellist`（`label: () => '观笺'`，L2149–2161）与 `main`（key=`dsh-vidglean`，L2163–2167）；**`ctx.slots.inject` 回调里直接 `ctx.slots.register`，无 `locale:` 声明**（L2150、L2164）。
- `inject: ['slots']`（L2135）——没有 `locale`，没有任何 `ctx.locale.*` 调用，没有 `ctx.theme.*`，没有 `ctx.remote.*`（grep 0 命中）。
- 文案：294/2172 行含汉字（2475 个汉字码点，0 个在 CSS 里）；约 323 个不同中文字符串字面量（357 次出现）；`platformLabel`（L154）等模块级 helper 在 `StudyApp` 之外硬编码中文「其他站点/其他」。
- locale 资源只有 `locale/zh.json`、`locale/en.json`，内容仅 `meta.title/meta.description`；`package.json` 已 `exports './locale/*.json'` 且 `files` 已含 `locale`（L18/L29）。

### 1.2 逐项差距

**A. 文案**：无 `ctx.locale`；无法随宿主「设置→通用→语言」实时切换；英文用户看到全中文界面（仅插件介绍是英文）。

**B. 颜色**：
- CSS 里有 37 处 `var(--dsw-alias-*, #旧暗色)` 的 fallback 字面（如 L13 `#e6e6e6/#161616`、L14 `#2c2c2c`），来自早先的暗色主题假设——**fallback 在 light 主题下永远不会生效（var 有值），但会误导维护者**；真正生效的是与主题不匹配的字面色。
- **60 处非 fallback 字面**（17×`#FB7299`、7×`#b81d5a`、6×`#fff`、5×`#222`…，29 个唯一值）。典型：
  - L19 `.vg-input:focus{border-color:#FB7299}`（focus 应跟宿主 focus ring）
  - L23 `.vg-btn-primary{background:#b81d5a;…color:#fff}`、L24 hover `#d02668`
  - L25 `outline:2px solid #FB7299`（7 个选择器）
  - L68 `.vg-flash-a{…color:#9fe0b0}`、L71–72 `.vg-opt.ok/.bad` `#3fae6b/#d46565`
  - L83 `.vg-q{background:#FB7299;color:#fff}`、L97/L104/L77 `.on` 态 `#b81d5a`
  - L109–111 平台徽标 `bili/yt/gen` 三种品牌色
  - L119–120 `.vg-dot` `#d4a04c/#3fae6b`、L123 `.vg-qr-img{background:#fff}`（二维码白底必须保留）、L855 内联 `color:'#e08a8a'`、L245/250 表格边框 `rgba(128,128,128,.35)`（内联样式）
- 已有 4 个正确 token：`--dsw-alias-label-primary`、`--dsw-alias-bg-base`、`--dsw-alias-border-l1`、`--dsw-alias-bg-layer-1`。

**C. 对话框**：5 个阻塞式原生调用——`alert` 在 `doExport`（L552）、`window.confirm` 在 `doDelete`（L558）、`biliLogout`（L718）、`clearYtCookies`（L763）、`cleanStorage`（L776）。原生弹窗不在页面树里、不受主题控制、阻塞主线程、无焦点语义，不属于宿主 UI。

**D. 进度**：`viewProgress`（L1216–1229）只显示 `busy` 文字 + `<div class=vg-log>` 纯文本日志；顶部 ribbon（L1863–1871）也只有「⏳ busy 点击查看实时日志」；无 `<progress>` / `role=progressbar`。`pollJob`（L454–488）每 1200ms `GET /job?id=`，只取 `logs` 与 `status`。Host `startJob`（lib/index.js L56–78）创建的 job 无 `progress` 字段；`compactJob`（L79–90）也无。唯一现成的测量钩子是 `bili.js` L283–298 的 `downloadTo({onProgress})`（`got/total`），但 `pipeline.js` 调用处（L301、L316）未传。

---

## 2. 客户端文案接入宿主 locale 服务

### 2.1 Host 真实 API（已读 `dsh-client-locale` 源码 `src/client/index.ts` + README）

- 服务挂在 **`ctx.locale`**（`LocaleRuntime`），由默认 Web 组合里的 `@deepseek-ai/dsh-client-locale` 提供（`dsh-web-app/cordis.patch.yml` L292 实测）；`ctx.slots.installLocale(locale)` 后 slot 渲染会自动带 `t` 座位并按 locale revision 重渲染（`ui-renderer/src/client/scoped-slots.tsx` 的 `useLocaleRevision`）。
- `ctx.locale.register(ns, { zh, en, ... })` → 返回 disposer；**必须同时给 `zh` 与 `en`**（typed 形式）；ns 必须被 declaration-merge 进 `LocaleNamespaceMap`，单文件 JS 直接传 string 用未类型化 overload 即可。**同一 `(ns, locale)` 重复注册会 throw**（`index.ts` L420–422）。
- `ctx.locale.bind(ns)` → `t(key, params?)`，**稳定引用、调用时读当前 locale**；`{name}` 占位符替换（L476–477）。
- 回退链：`active → 该语言 fallback → … → en`（=en 兜底），**先查本 ns，再查 `common`**，再回显 key 本身（L470–478）。`common` 已有跨功能词：`ok/cancel/close/copy/retry/loading/delete/edit/save/search/back/…`（`src/locales/zh.ts`）。
- 切语言：`locale.subscribe(fn)` / `locale.getSnapshot().active`；slot 组件会**自动重渲染**（无需手动订阅）；但 slot 的静态 `label` 不会自动重渲染，所以 `label` 要写 **thunk**（sidebar 的 `syncPanels` 对 `label()` 求值并订阅 `ctx.locale.subscribe(syncPanels)`，`dsh-client-ui-sidebar/src/client/index.ts` L57–71）。
- `getLocale()`、`resolveText(LocalizedText)`、`addLanguage()`、`setLocale(id)`、`locale/change` 事件均存在，但我们只需要 `register`+`bind`。
- 支持内置 8 语言 `zh/en/ja/es/fr/de/ru/pt`；自定义 `addLanguage` 不是我们的需求。**本期只提供 zh+en**（`register` 的 pair 形式），其余语言按回退链落到 en。

**关键约束**：`ctx.slots.register({ …, locale: NS })` 才会给组件 props 注入 `t`；我们当前是**函数组件返回单文件 `StudyApp`**，不想把 `t` 贯穿 200 个调用点，因此**采用 `const t = ctx.locale.bind('vidglean')` 闭包**（`bind` 返回稳定函数、内部读当前快照）——slot 组件在 locale 切换时会因 revision 变化重渲染，所以闭包 `t` 读到新语言。副作用：非 slot 渲染期（注册期）只取一次的场景不自动更新（与 README 的 “Registry-held text reads its translation once” 一致）。

### 2.2 资源放置、清单与 key 命名

**放置**：把字典**放进 `client/client.js` 内、紧随 CSS 之后（L140 附近）**，不要单独 `client/locales.js`。理由：
- `locale/*.json` 是宿主 Plugin Manager 读的**元数据**（`meta.title/meta.description`），`exports './locale/*.json'` 面向宿主按语言文件名查找，**不是客户端字典加载协议**——宿主没有「按 locale 名导入插件 dictionary」的 API，字典只能由插件 `ctx.locale.register()` 主动注册。
- 单文件无构建下没有自己的相对 chunk 注册（registration 的 `chunk`/`deps` 由构建产物给出；`dsh.client.external` 只声明模块表请求，不能声明自己的相对路径）。要拆成独立 `client/locales.js` 就必须引入构建，不划算。→ **字典常量放 `client/client.js` 内**。
- `package.json`：**无需改 `files`/`exports`**（`client` 目录与 `./client` 导出已覆盖；若未来拆文件且仍在 `client/` 下也覆盖）。**不要**把字典塞进 `locale/*.json`，以免动 `test/release.test.mjs` 的 `meta` 断言（L84–90）。

**key 命名**（扁平 `dot.case`、全小写、语义前缀；`{name}` 占位）：

```js
// client/client.js 内（示意）
const VIDGLEAN_LOCALE = {
  zh: {
    'app.title': '观笺',
    'app.subtitle': 'B 站 / YouTube · 视频音频下载 · 字幕或本机语音转写 · …',
    'nav.overview': '概览', 'nav.summary': 'AI 总结', 'nav.notes': '知识点',
    'nav.mindmap': '思维导图', 'nav.cards': '闪卡', 'nav.quiz': '自测',
    'nav.transcript': '原文', 'nav.ask': '追问', 'nav.progress': '进度',
    'action.learn': '一键学习', 'action.ingestOnly': '仅转写',
    'action.settings': '设置', 'action.exportPack': '导出知识包',
    'progress.running': '任务进行中', 'progress.noTask': '当前没有运行中的任务',
    'progress.phase.download': '下载媒体', 'progress.elapsed': '已用时 {s} 秒',
    'confirm.delete.title': '删除这个视频？',
    'confirm.delete.body': '从本地资料库删除《{title}》？这会删除已下载的音视频和笔记。',
    'confirm.logoutBili.title': '退出 B 站登录？',
    'confirm.logoutBili.body': '退出 B 站登录并从 DSH 凭据库删除保存的登录凭据？',
    'confirm.clearYt.body': '清除 YouTube cookies？之后遇到机器人验证的视频将无法访问。',
    'confirm.cleanStorage.body': '清理临时文件？只会删除 .yt-test / .yt-tmp-* / .qr-render.json 等临时产物，不会碰资料库、模型、设置或 cookies。',
    'error.loadVideo': '读取视频失败：{message}',
  },
  en: { 'app.title': 'VidGlean', /* … same key set … */ },
};
```

用 `common` 已有词（`cancel/close/delete/retry/loading/back/…`，经 `t()` 直接命中）优先，别再重复定义；ns 用 `vidglean`。key 无硬性规则，但遵循宿主习惯：功能前缀 + 语义（`confirm.*.title/body`、`action.*`、`error.*`、`progress.*`）。占位符只写 `{title}`、`{message}`，不写 HTML。**约 300–330 key/语言**。

### 2.3 apply 里的注册与接线（最小 diff）

```js
// L2134 return 对象改为：
return {
  inject: ['slots', 'locale'],            // 原 ['slots']
  apply(ctx) {
    ctx.effect(() => ctx.locale.register('vidglean', VIDGLEAN_LOCALE), 'dsh-vidglean: locale');
    const t = ctx.locale.bind('vidglean');

    // 样式注册保持原样 (L2137–2147)
    ctx.slots.inject('sidebar.panellist', function () {
      return ctx.slots.register(
        { name: 'sidebar.panellist', id: PANEL_ID, order: 30,
          label: () => t('app.title') },          // thunk，切换语言时 sidebar 会重新求值
        PanelIcon,
      );
    });
    ctx.slots.inject('main', function () {
      return ctx.slots.register({ name: 'main', key: PANEL_ID },
        function StudyPage() { return h(StudyApp, { t }); });   // 把 t 作为 prop 传入
    });
  },
};
```

`StudyApp` 头部改为 `function StudyApp({ t })`，内部把 `t(...)` 用在 JSX 文本节点（`h('h1', …, t('app.title'))`）。`t` 是 stable 引用，不需要进依赖数组。

备选（更「框架原生」）：`ctx.slots.register({ name:'main', key: PANEL_ID, locale:'vidglean' }, StudyPage)` → `StudyPage(props)` 拿 `props.t`，再传给 `StudyApp`。**推荐第一种（bind 闭包）**，因为它同时能给 `PanelIcon`/模块级 helper 用。

**模块级 helper**（`renderInline` L175、`Markdown` L189、`platformLabel` L154）没有 `t` 参数。方案：给 `platformLabel(p, t)`、`renderInline(text, meta, t)`、`Markdown({ text, meta, t })` 加一个显式 `t` 参数（调用点：L919、L941、L2017 及 `Markdown` 内部递归）。

### 2.4 不破坏 2172 行单文件的分步迁移（优先级）

| 批次 | 范围（行号） | 约几个 key | 风险 |
|---|---|---|---|
| **L0 骨架** | `inject`+`register`+`bind`+`label` thunk+`StudyApp({t})`；只迁 `app.title` | ~5 | 极低。验证：切语言侧栏「观笺」→「VidGlean」 |
| **L1 导航/按钮** | `tabs`(L803–812)、`SETTINGS_TABS`(L1232–1237)、主按钮（L1849–1856）、`viewProgress` 标题（L1221–1226） | ~25 | 低。ID 不变，只换显示文本 |
| **L2 确认框文案** | 5 个弹窗文案（L552/558/718/763/776 附近）——与 ConfirmDialog 同批 | ~20 | 低 |
| **L3 状态与错误** | `setError('…失败：'…)` 统一为 `t('error.*',{message})`（约 30 处）；`setSettingsMsg`、`setPackMsg`、`setQrMsg` 等 | ~60 | 中：占位符与拼接不能丢 `{message}`；**别翻译后端 `error.message`** |
| **L4 内容区视图** | `viewOverview/viewSummary/viewNotes/viewMindmap/viewCards/viewQuiz/viewTranscript/viewAsk`（L816–1214） | ~90 | 中：大量 JSX 文本；逐 view 一次一小段 |
| **L5 设置区** | `settingsBili/Youtube/Transcribe/Storage`（L1327–1714）+ `accountCard` | ~80 | 中：长说明 |
| **L6 尾项** | `aria-label`（L1265、L1885、L2000+…）、`title`、`placeholder`、`platformLabel` 等 | ~30 | 低 |

- **不要一次性重排/重写 2172 行**：每批只做「字面量 → `t('key')`」的**原地替换**，不移动 JSX 结构、不改 CSS 类、不重命名 state。
- 每批后跑 `npm run check`（format+lint+test+verify:pack）；`npm test` 不覆盖 client 文本，但 `release.test.mjs` 扫描 `client/` 里的本机绝对路径/旧名，别引入。
- 验收自动化（建议）：`node --test` 新增「`client/client.js` 在 `VIDGLEAN_LOCALE` 块之外不含中文字符串字面量」守卫；以及「zh/en key 集合相等」测试。可后加。
- 规模估算：323 个唯一字面量 ≈ 300–330 个 key（含少量复用），zh+en 两字典约 600–700 行（可接受，仍在单文件内，文件约 3000 行）。可先按 L0–L2 交付，L3–L5 分多个 PR。

### 2.5 验收
- 切换设置语言 zh↔en：侧栏 label、导航 tab、按钮、进度标题**不刷新页面即变**；刷新后保持（宿主持久化）。
- `document.documentElement.lang` 随宿主切换（宿主负责，本插件无需管）。
- en 缺失 key 时自动回退 en（base 必须完整：**写一个「zh/en key 集合相等」测试**，因 JS 无编译检查）。
- 不出现 key 名裸显（除 true fallback）；不出现中英混排残留（`git grep` 中文应只剩字典与外层注释）。

---

## 3. CSS 改用宿主主题 token

### 3.1 真实 token 来源

- `@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css`：light 在 `body`(L176–327)、dark 在 `body[data-ds-dark-theme]`(L331–480)；另有 `--dsw-static-*` 色阶（L4–174）。**只用 `--dsw-alias-*`（语义别名）**，不要用 `--dsw-static-*`。
- 尺寸/其他：`base.css` 的 `--dsw-radius-xs/sm/md/lg/xl/panel`(4/8/12/16/20/28px)、`--ds-transition-duration(-fast/-slow)`、`--ds-ease-in-out`；`focus.css` 的 `--dsw-focus-ring-width:2px`；`gradient-shadow-text.css` 的 `--dsw-elevation-panel/prominent/soft`、`--dsw-mask-blur`、`--dsw-shadow-lv*`；`--dsw-font-family` / `--ds-font-family-code`。
- 主题切换由 `body[data-ds-dark-theme]` 控制；**我们只消费 var()，不要读 `ctx.theme`、不要写 `data-ds-dark-theme`**（ui-layout 已做）。

### 3.2 映射原则

1. **先语义、后颜色**：一个元素「是什么」→找语义 token（主按钮→`button-primary-fill`、选中态→`button-ghost-active-fill`/`border-selected`、错误→`state-error-*`、成功→`state-success-*`、警示→`state-warn-*`）。
2. **B 站粉不是主题色**：宿主主题是中性色 + 品牌蓝。插件主操作**必须用宿主主按钮 token**（`--dsw-alias-button-primary-fill` / `--dsw-alias-button-primary-hover` / 文字 `--dsw-alias-label-primary-foreground`），不能整屏 `#FB7299`。粉只保留在**可选的强调**与**B 站平台徽标**（artwork 边界，见 3.4）。
3. **删 fallback**：`var(--dsw-alias-*, <字面>)` 的字面必须删（token 已在 light/dark 定义；保留旧暗色 fallback 会在 token 缺失时给错颜色，且违背「literal colors are for artwork only」）。
4. **选区/焦点**：跟宿主 `:focus-visible` 机制——不要自己写粉色 outline（L25）；用 `outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px;`。
5. **透明度**：不要用 `rgba(251,114,153,.14)` 这种硬编码 alpha；用 `color-mix(in srgb, var(--token) 14%, transparent)`（宿主 CSS 已用 `color-mix`）或直接用带 alpha 的语义 token。
6. **状态色**：成功/错误用 `--dsw-alias-state-success-*` / `state-error-*`，不到万不得已不用 `--dsw-static-*`。

### 3.3 逐色对照表（覆盖 60 处非 fallback 字面 + 37 处 fallback）

| 现状（行/次数） | 现值 | 语义 | 替换 token / 做法 |
|---|---|---|---|
| L13 `color`/`background` fallback | `#e6e6e6` / `#161616` | 正文/底色 | 已有 token，**删 fallback** |
| L14/L28/L38/L93/L94/L112/L138 border fallback | `#2c2c2c` | 分隔线 | `--dsw-alias-border-l1`（保留 var、删 fallback） |
| L18/L20/L70/L74/L92/L96 border fallback | `#333` | 控件描边 | `--dsw-alias-border-l1`（要明显些用 `-border-l3`） |
| L20/L92/L57/L123… bg fallback | `#222` | 输入/封面底 | `--dsw-alias-bg-layer-2` 或 `-bg-base`；外部图片底用 `--dsw-alias-bg-module-platform` |
| L23/L77/L97/L104 主/选中填色 | `#b81d5a` | 主按钮/active 分段/筛选/标签 on | **主按钮**：`--dsw-alias-button-primary-fill`；**选中态**：`--dsw-alias-button-ghost-active-fill` + `--dsw-alias-border-selected`；文字 `--dsw-alias-label-primary-foreground` |
| L23/L77/L83/L97/L104/L123 `#fff` | 白字/白底 | `--dsw-alias-label-primary-foreground`（白字）；QR 白底保留字面（见 3.4） |
| L24 主按钮 hover | `#d02668` | 主按钮 hover | `--dsw-alias-button-primary-hover` |
| L19/L21/L33/L40/L44/L45/L50/L51/L64/L101/L115/L134/L25/L109/L36 `#FB7299`（17 次） | 品牌粉 | 强调/链接/选中 | **主操作→`button-primary-fill`**；链接→`--dsw-alias-link`；选中指示→`--dsw-alias-state-business-primary` 或 `--dsw-alias-border-selected`；徽标→保留（3.4） |
| L36/L49/L51/L62/L79/L103/L109/L110/L111 alpha 粉/蓝/红 `rgba(251,114,153,.12/.14/.15/.1/.16/.35)` 等 | 浅色底/边框 | `color-mix(in srgb, var(--dsw-alias-state-business-primary) N%, transparent)`；或状态 token |
| L68 `.vg-flash-a` | `#9fe0b0` | 答案绿 | `--dsw-alias-state-success-secondary` 或 `-primary` |
| L71 `.vg-opt.ok` | `#3fae6b` + `rgba(63,174,107,.12)` | 正确 | `--dsw-alias-state-success-primary` + `color-mix(…, 12%, transparent)`（bg 也可用 `--dsw-alias-state-success-tertiary`） |
| L72 `.vg-opt.bad` | `#d46565` + `rgba(212,101,101,.1)` | 错误 | `--dsw-alias-state-error-primary` + `-error-secondary`/`color-mix` |
| L80 `.vg-banner.err` | `rgba(212,101,101,.12/.45)` | 错误横幅 | `--dsw-alias-state-error-secondary`/`-primary` + `color-mix` |
| L79 `.vg-banner` | 粉底/粉边 | 信息横幅 | `--dsw-alias-state-business-tertiary` + `--dsw-alias-border-l2` |
| L118/L120 成功边框/点 | `rgba(63,174,107,.55)` / `#3fae6b` | 成功 | `--dsw-alias-state-success-primary` |
| L119 `.vg-dot` 待办 | `#d4a04c` | 警示/未完成 | `--dsw-alias-state-warn-primary` |
| L135 `.vg-pill.ok` | `rgba(63,174,107,.6)` / `#7bd39d` | 成功 pill | `--dsw-alias-state-success-primary` / `-success-secondary` |
| L103 `.vg-tag` | `#e08aa8` + 粉 alpha | 标签 | `--dsw-alias-state-business-primary` + `state-business-tertiary`（或 `--dsw-alias-markdown-tag`） |
| L109–111 平台徽标 | 粉/红/蓝 | 品牌 artwork | **保留字面**（见 3.4）；仅此 3 处 + QR 白底允许 |
| L245/L250 表格边框（inline） | `rgba(128,128,128,.35)` | 表格线 | `--dsw-alias-border-l2`（内联 style `border: '1px solid var(--dsw-alias-border-l2)'`） |
| L855 `删除` 按钮 inline | `#e08a8a` | 危险操作 | `--dsw-alias-state-error-primary`（或默认 `label-secondary`，hover `error-primary`） |
| L123 `.vg-qr-img` 白底 | `#fff` | 二维码需要白底可扫描 | **保留字面**（artwork/data 资产边界；见 3.4） |
| 37 处 `var(…,#…)` fallback | 旧暗色 | — | **全部删 fallback**（只保留 `var(--dsw-alias-…)`） |

可做一个局部别名降低 diff（**只套 `--dsw-alias-*`，不得回退字面**）：

```css
.vg-root{
  --vg-accent: var(--dsw-alias-state-business-primary);
  --vg-accent-soft: color-mix(in srgb, var(--vg-accent) 14%, transparent);
  --vg-ok: var(--dsw-alias-state-success-primary);
  --vg-bad: var(--dsw-alias-state-error-primary);
}
```

### 3.4 artwork / 字面色的允许边界（明确清单）

允许保留字面色（**仅此 4 类**，并在注释里标记 `/* artwork: … */`）：
1. **平台品牌徽标** `.vg-platform.bili/.yt/.gen`（L109–111）：B 站粉、YouTube 红、通用蓝——第三方品牌识别，属于 artwork。
2. **二维码图片承载底** `.vg-qr-img{background:#fff}`（L123）：QR 必须白底才能被扫描，属数据资产。
3. **封面图占位** `.vg-cover{background:#222}`（L57）可保留为「图片未加载的 artwork 占位」，但建议改 `--dsw-alias-bg-module-platform` 更稳（非必须）。
4. 现有 `icon.svg` / 未来插画可自带品牌色（不在 CSS 内）。

**不允许**：按钮/链接/边框/背景/文字/状态色再出现字面（`#FB7299` 17 处中，除 bili 徽标 1 处外都必须换）。

### 3.5 实施步骤
1. **第一步（纯删字符）**：正则 `var\((--dsw-alias-[a-z0-9-]+),\s*#[0-9a-fA-F]{3,8}\)` → `var($1)`；只删 37 处；逐 hunk 看 diff+`npm run check`。**零语义变化**（有 token 时 fallback 永不生效）。
2. **第二步（高价值 ~20 处）**：focus ring、`:focus-visible` outline、主按钮、hover、链接、`.on` 态、`.vg-q`、banner、`.vg-opt.ok/bad`、`.vg-dot`、`.vg-pill.ok`、`.vg-tag`、inline 表格线/删除按钮。
3. **第三步（剩余 alpha/派生）**：`rgba(...)` alpha → `color-mix(… var(--dsw-alias-*) …%)`；`--dsw-radius-*` 替换 `border-radius:8/10/12`（可选）；`--ds-transition-duration` 用于新动画；`--dsw-elevation-*` 用于对话框。
4. 验收：light 与 dark 两套主题下截图（`body[data-ds-dark-theme]` 切换）逐 view 看对比度；`getComputedStyle` 确认 `--dsw-alias-*` 有值；grep 断言：CSS 字符串内 `#[0-9a-f]{3,8}` ≤ 4 处（平台徽标+QR）；无 `rgba(251,114,153` 残留。

**验收注意**：`--dsw-alias-border-l1` 在 light 是 `rgba(0,0,0,.04)`（极淡），当前 `#2c2c2c` 的视觉对比会**变淡**——这是宿主规范；某些分隔线在 light 下看不清就用 `--dsw-alias-border-l2/l3`，不要退回字面。

---

## 4. ConfirmDialog：替换 window.confirm / alert

### 4.1 现状 5 个调用点（精确行号）

| # | 函数 | 行 | 文案 | 类型 | 改造 |
|---|---|---|---|---|---|
| 1 | `doExport` | **552** | `alert('已导出：' + done.result.path)` | alert（成功通知） | 不用 ConfirmDialog；改成页内 `setPackMsg` 或新增 `exportMsg` + `.vg-banner`（L1859）+ `role='status'`，不阻塞、不弹窗 |
| 2 | `doDelete` | **558** | `window.confirm('从本地资料库删除《' + title + '》？…')` | 危险确认 | `confirmDialog({ title: t('confirm.delete.title'), description: t('confirm.delete.body',{title}), confirmLabel: t('delete'), tone:'danger' })` → `if (!(await …)) return;` |
| 3 | `biliLogout` | **718** | `window.confirm('退出 B 站登录并从 DSH 凭据库删除保存的登录凭据？')` | 危险确认 | 同上，`tone:'danger'`，confirmLabel 用 `t('action.logout')` |
| 4 | `clearYtCookies` | **763** | `window.confirm('清除 YouTube cookies？…')` | 危险确认 | 同上 |
| 5 | `cleanStorage` | **776** | `window.confirm('清理临时文件？…')` | 不可逆清理 | 同上（可 `tone:'warning'`） |

**改造模式（Promise 化，最小改动）**：

```js
// StudyApp 内：
const [dialog, setDialog] = useState(null);   // { title, description, confirmLabel, cancelLabel, tone, resolve }
const confirmDialog = (opts) => new Promise((resolve) => setDialog({ ...opts, resolve }));
const closeDialog = (answer) => { dialog?.resolve(answer); setDialog(null); };

// 原 L558 变成：
async function doDelete() {
  if (!current) return;
  const ok = await confirmDialog({
    title: t('confirm.delete.title'),
    description: t('confirm.delete.body', { title: current.meta.title || current.meta.id }),
    confirmLabel: t('delete'),
    cancelLabel: t('cancel'),
    tone: 'danger',
  });
  if (!ok) return;
  const done = await runJob('delete', { id: current.meta.id }, t('action.deleting'));
  ...
}
```

调用点总计只改 5 段；`runJob`/`pollJob` 不动。`doExport` 的 `alert` 改为 `setPackMsg(t('export.done', {path: done.result.path}))`（已有 `packMsg` banner L1859）+ `role='status'` 即可。

### 4.2 组件契约与 a11y（自写，**不 import** `dsh-client-ui-primitives`）

规范原文：*Do not require('@deepseek-ai/dsh-client-ui-primitives') … Write your own controls instead: copy markup, CSS, and behavior from the primitive's src/*.tsx and *.module.css … Rename copied classes under your plugin's prefix, keep only --dsw-alias-* token references, and keep behavior users rely on, such as Modal focus and Escape handling*。

参考源码（在 asar）：`dsh-client-ui-primitives/src/client/Modal.tsx`、`Modal.module.css`、`useModalLayer.ts`、`Button.module.css`。

**Portal 方案（推荐）**：`react-dom` 在共享模块表里（`dsh-client-ui-react` 的 `immediately` 行提供 `react-dom`、`react-dom/client`，见其 README「Provided modules」）；9 个 shipped client 包 require 了 `react-dom` 且 `external: null` → 属 baseline。→ `const { createPortal } = require('react-dom');` 把 dialog 挂到 `document.body`（宿主 `Modal.tsx` 同样 `createPortal(..., document.body)`，`z-index:1000`，root `padding: max(24px, var(--dsh-frame-overlay-top,24px)) 24px`）。**若 loader 报 `require("react-dom") missed the module table`**（本插件 0.1.0 未验证过）→ 回退：把 dialog 渲染在 `.vg-root` 内 `position:fixed; inset:0`（注意祖先 transform/filter 可能裁切，未验证）。**先试 portal。**

**Props**：

```js
function ConfirmDialog({ open, title, description, confirmLabel, cancelLabel, tone='warning', busy=false, onConfirm, onCancel, t }) { … }
```

**DOM 结构（拷 Modal.tsx 语义，改类名 `vg-dialog-*`）**：

```js
h('div', { className:'vg-dialog-root', role:'presentation' },
  h('div', { className:'vg-dialog-mask', 'aria-hidden':'true', onClick: onCancel }),
  h('div', { ref: dialogRef, className:'vg-dialog-card', role:'dialog', 'aria-modal':'true',
            'aria-labelledby': titleId, 'aria-describedby': descId, tabIndex:-1, onKeyDown: onKeyDown },
    h('div', { className:'vg-dialog-head' },
      h('h2', { id:titleId, className:'vg-dialog-title' }, title),
      h('button', { type:'button', className:'vg-dialog-close', 'aria-label': t('close'), onClick:onCancel }, '×'),
    ),
    h('p', { id:descId, className:'vg-dialog-desc' }, description),
    h('div', { className:'vg-dialog-actions' },
      h('button', { type:'button', className:'vg-btn', onClick:onCancel, disabled: busy }, cancelLabel),
      h('button', { type:'button', className: 'vg-btn ' + (tone==='danger' ? 'vg-btn-danger' : 'vg-btn-primary'),
                    onClick:onConfirm, disabled: busy }, confirmLabel),
    ),
  ),
)
```

- 根 `role=presentation`；mask `aria-hidden=true` + click 关闭。
- **焦点管理**（拷贝 `useModalLayer.ts` 语义，用 `useEffect` 实现）：
  1. 打开时保存 `document.activeElement`（触发按钮）→ 自动聚焦 `[data-modal-autofocus]`（默认**取消**按钮，安全）；
  2. `document` 上 `keydown`：`Escape`（非 shift）→ `preventDefault()` + `onCancel()`（`busy` 时忽略）；`Tab`/`Shift+Tab` 在 card 内循环（focus trap：`card.querySelectorAll('button:not(:disabled), [href], input, ...')`，首尾回绕；activeElement 不在 card 内→挪到 first/last）；
  3. 关闭/卸载时恢复焦点到保存的 `previous`（`if (previous?.isConnected) previous.focus()`）；
  4. card `tabIndex=-1`；mask fixed 捕获背景点击；可选 `aria-hidden` 背景/inert（宿主 Modal 也没做 inert）。
- 按钮语义：取消=`type=button` 次按钮；确认=`type=button` 主按钮（`tone=danger` 用 `--dsw-alias-state-error-primary` 底的 `.vg-btn-danger`）。**不要** `<form>`（避免 Enter 误提交）；默认焦点在取消，Enter 即取消，安全。
- busy：确认后 `onConfirm` 为 async handler → 置 `busy=true`、两按钮 disabled 防双击。我们的 `confirmDialog` 返回 boolean，调用方 await 后执行，dialog 可立即关闭。
- 样式（token）：card `background: var(--dsw-alias-bg-layer-2); border-radius: var(--dsw-radius-lg); box-shadow: var(--dsw-elevation-prominent); width:min(420px,100%); padding:20px 24px`；mask `background: var(--dsw-alias-bg-mask-1)`（可不加 `backdrop-filter`；宿主用 `var(--dsw-mask-blur)`，取不到就无效果，无害）；title `16px/500 var(--dsw-alias-label-primary)`；desc `14px/22px var(--dsw-alias-label-secondary)`；root `position:fixed; inset:0; z-index:1000; display:flex; align-items:center; justify-content:center`。
- 可访问性细节：`aria-labelledby` 指 h2，`aria-describedby` 指 p，`aria-modal=true`；关闭按钮 `aria-label` 本地化；QA：Tab 只在 3 个按钮循环、Shift+Tab 反向、Esc 关闭、点遮罩关闭、打开时 `document.activeElement` 在 dialog 内。
- 与宿主一致：`z-index:1000`、`--dsw-radius-panel`（宿主 Modal 用 28px）或 `--dsw-radius-lg`；优先宿主原值（`--dsw-radius-panel` 对 420px 卡片略大，可以 `--dsw-radius-lg` 16px 更稳）。

### 4.3 风险
- `react-dom` 是否一定在共享表（已由 `dsh-client-ui-react` README + 9 个 shipped 包 require 证实，但我们 0.1.0 没 require 过）→ 先实测；失败回退 fixed 于 `.vg-root`。
- 焦点恢复要处理「触发按钮被卸载」：`isConnected` 判断。
- 删除确认后 `doDelete` 会 `setCurrent(null)`——在 dialog 关闭后再执行，顺序保持。

---

## 5. 长任务进度条：measured / indeterminate

### 5.1 原则（`practices.md`：*Show a progress bar for a long-running operation the user waits for or monitors: measured progress when available, indeterminate otherwise.*）

- **indeterminate**（无可靠百分比时）：细条 + 扫过动画 + `role=progressbar` **无 `aria-valuenow`**（`aria-valuetext` 有）→ 屏幕阅读器知道「进行中」。
- **measured**（有 `current/total`）：`role=progressbar aria-valuemin=0 aria-valuemax=100 aria-valuenow=N` + 填充宽度 N% + 文本 `{phase} · {N}%`（或 `下载 12.3 MB / 30.1 MB`）。
- 位置：`viewProgress` 顶部（L1216–1229）现有标题（L1221）之下、日志之上；顶部 ribbon（L1863–1871）也可放一条细条（可选）。
- 动效 `prefers-reduced-motion: reduce` 下禁用扫过动画。

### 5.2 现状数据流与缺口

```text
doLearn/doTabAction → runJob(action, params, label)
  → POST /jobs  → startJob(action, params, fn)  { id, status:'running', logs:[], result, error }
  → pollJob(jobId): 每 1200ms GET /job?id= → { id, action, status, logs, startedAt, finishedAt, error, ...(无 progress) }
  → setLogs(job.logs); status done/error → resolve/reject
```

- `pollJob` 目前**没有进度 setState**（只 `setLogs`），`busy` 是 string（label，L276）。没有 `jobId`、`startedAt` 等进度态。
- `GET /job` 响应 `{...compactJob(job), logs: job.logs, result: job.result}`（lib/index.js L1122）；`compactJob` L79–90 不含 `progress`。

### 5.3 方案：Host 增加 `progress`，Client 两模式渲染

**Host（lib/index.js）**——最小增量：

```js
// startJob 内 job 对象加：
const job = { id, action, params, status:'running', logs:[], result:null, error:null,
  progress: null,   // { mode:'measured'|'indeterminate', phase:string, current?:number, total?:number, updatedAt:string } | null
  startedAt: …, finishedAt: null };

// 给 fn 的第二个参数加 setProgress：
function startJob(action, params, fn) {
  …
  const setProgress = (p) => { job.progress = p == null ? null : { ...p, updatedAt: new Date().toISOString() }; };
  Promise.resolve().then(() => fn(log, setProgress)) …
  return job;
}
// 各 action 关键节点：setProgress({ mode:'indeterminate', phase:'transcribe' })
//                   setProgress({ mode:'measured', phase:'download', current, total })
// compactJob 需加 progress: job.progress（否则 GET /job 拿不到）
```

**不影响现有字段**：`progress` 是新增可选键，`api.test.mjs` 只断言 400 与 `/jobs/clear`，无深比较；仍跑 `npm test` 确认。

**字段约定**（用 `null` 而非省略以便 JSON 稳定）：

```ts
type JobProgress =
  | { mode:'measured'; phase:string; current:number; total:number; percent?:number }
  | { mode:'indeterminate'; phase:string }
```

`percent` 由前端算：`Math.max(0, Math.min(100, Math.round(current/total*100)))`；`phase` 用**机器 id**（`download`/`transcribe`/`summary`/`notes`/`cards`/`quiz`/`ask`），前端 `t('progress.phase.'+phase)`；不要把 Host 的中文日志塞进 `phase`。

**Client 改动**：
1. `StudyApp` 增加 `const [jobProgress, setJobProgress] = useState(null);`（`null`=无）。
2. `pollJob`：每 tick `setJobProgress(job.progress || null)`（只在 `updatedAt` 变化时 set）；`status done/error` 时 `setJobProgress(null)`。
3. `runJob`：`setBusy(label)` 后 `setJobProgress(null)`；`finally` 清空。
4. `viewProgress` 顶部渲染：

```js
function progressBar(p, t) {
  if (!p) return null;   // 可由 busy 驱动 indeterminate（见下）
  const measured = p.mode === 'measured' && p.total > 0;
  const pct = measured ? Math.max(0, Math.min(100, Math.round(p.current / p.total * 100))) : null;
  return h('div', { className:'vg-progress', role:'progressbar',
      'aria-valuemin': 0, 'aria-valuemax': measured ? 100 : undefined,
      'aria-valuenow': measured ? pct : undefined,
      'aria-valuetext': measured ? (t('progress.phase.'+p.phase)+' '+pct+'%') : t('progress.phase.'+p.phase),
      'aria-label': t('progress.label') },
    h('div', { className:'vg-progress-track' },
      h('div', { className:'vg-progress-fill' + (measured ? '' : ' is-indeterminate'),
                 style: measured ? { width: pct + '%' } : undefined })),
    h('div', { className:'vg-progress-text' }, measured ? t('progress.measured', { phase: t('progress.phase.'+p.phase), percent: pct }) : t('progress.indeterminate', { phase: t('progress.phase.'+p.phase) })),
  );
}
```

5. `viewProgress` 里：**`busy` 本身即足以进入 indeterminate**（`jobProgress===null` 时用 `{mode:'indeterminate', phase:''}`），不要求 Host 先上 progress；有 `jobProgress.mode==='measured'` 才用 measured。
6. CSS（用 token，不写字面）：

```css
.vg-progress{margin:8px 0 12px}
.vg-progress-track{height:6px;border-radius:999px;background:var(--dsw-alias-bg-skeleton);overflow:hidden}
.vg-progress-fill{height:100%;border-radius:inherit;background:var(--dsw-alias-state-business-primary);transition:width .3s var(--ds-ease-in-out)}
.vg-progress-fill.is-indeterminate{width:35%;animation:vg-progress-sweep 1.2s ease-in-out infinite alternate}
@keyframes vg-progress-sweep{from{transform:translateX(-70%)}to{transform:translateX(220%)}}
@media (prefers-reduced-motion: reduce){.vg-progress-fill{transition:none}.vg-progress-fill.is-indeterminate{animation:none;transform:none}}
```

（宿主 `ComposerAttachments` 的 `progressTrack/progressBar` 就是这套：track 用 `--dsw-specific-file-upload-track` 或 `--dsw-alias-bg-skeleton`、fill 用 `--dsw-alias-brand-primary`；这里用 `state-business-primary` 更贴「业务进行中」。）

**状态机**：

| 状态 | 进度条 |
|---|---|
| `busy` 且 `jobProgress==null` | indeterminate（`phase` 可为空 → 显示 `busy` label） |
| `jobProgress.mode==='indeterminate'` | indeterminate + phase 文案 |
| `jobProgress.mode==='measured'` | measured（`current/total` clamp） |
| `busy===''`（done/error/空闲） | 不渲染（error 用现有 `vg-banner err`） |

**无障碍**：视觉条 `aria-hidden=true`，可访问属性放外层 `role=progressbar`；measured 时每 1.2s 更新 `aria-valuenow` 即可，避免频繁 `aria-live` 打断读屏（`aria-valuetext` 有本地化 phase）。

### 5.4 measured 的数据来源（可落地的最小集）

**能立刻 measured 的**：B 站下载——`bili.downloadTo({onProgress})` 已存在（lib/bili.js L283–298，`got/total` 来自 `content-length`）。在 `pipeline.js` L301/L316 传 `onProgress`，转成 `setProgress({mode:'measured',phase:'download',current:got,total})`；`total` 为 0 时自动降级 indeterminate。
**按 phase 的粗粒度 measured**（可靠、跨平台）：`opLearn` 5 个阶段 → `current=stepIndex,total=5`（`progress = 0,20,40,60,80,100`），文案显示 `阶段 2/5 · 摘要`。优点：零新能力；缺点：阶段内无细粒度。**建议先做这个**（`opLearn` L204–233 每进入 opSummary/opNotes/… 前设置）。
**转写**：`asrTranscribe` 的 `run(...)` 现在 `log: undefined`（L101），faster-whisper 无进度输出（`py/transcribe.py` 结束时一次性输出 JSON）→ 转写只能 indeterminate；要 measured 需改 Python（列为后续）。
**yt-dlp 下载**：`yt.download` 走 `run`，可加 `--newline` 并解析 `[download] xx%`，但需改 `youtube.js` + 测试；列为 P7 可选。
**YouTube/generic 字幕获取**：无进度 → indeterminate。

**Host 侧接口（建议签名）**：

```js
// lib/index.js — startJob 的 fn 第二参 setProgress
function startJob(action, params, fn) { /* fn(log, setProgress) */ }
// 调用：fn(log, (p) => { job.progress = p; })
// action handler 可收 { settings, log, ctx, signal, progress }；
// 最小改动：只让 opLearn / opIngest 用 progress，其余 action 不调用即保持 null。
```

### 5.5 验收
- `viewProgress`：开始 `learn` 后 1.2s 内出现 `<div role=progressbar>`；无 progress 字段时显示 indeterminate（动画存在、无 `aria-valuenow`）；`opLearn` 阶段推进时 `aria-valuenow` 20→40…；完成/失败后条消失。
- 旧 `GET /job` 响应向后兼容（无 `progress` 字段时前端不出错）；`/jobs` 列表也带 progress（可选）。
- `prefers-reduced-motion` 下动画停止；`aria-valuenow` 仅 measured 时出现。
- 不新增轮询频率（仍 1.2s）；不因为 `setJobProgress` 触发多余重渲染（比较 `updatedAt`）。
- 2 小时超时、`aliveRef` 卸载清理保持（L477–480、L430–433）。

### 5.6 风险
- **假进度**：`total=0`（服务器不给 content-length）→ 必须降级 indeterminate，不能除以 0 得 NaN → `pct=null`。
- 阶段 percent 是「阶梯跳」不是平滑；加 `transition:width .3s`。
- `compactJob` 加字段：已查 `api.test.mjs` 仅测 400 与 `/jobs/clear`，**无深比较**；仍跑 `npm test`。
- Host 的 job Map 无上限（既有问题，不在本任务范围）。

---

## 6. 分阶段实施顺序与估价

| 阶段 | 内容 | 改动文件 | 预估 | 风险 | 回滚 |
|---|---|---|---|---|---|
| **P0** | 删除 37 处 `var(…, 字面)` fallback（纯删字符） | `client/client.js` CSS | 0.25 人日 | 极低 | git revert |
| **P1** | locale 骨架：`inject`+`register`（先 ~15 key：title/nav/主按钮/进度标题）+ `bind`+label thunk+`StudyApp({t})` | client.js 1 个文件 | 0.5–1 人日 | 低 | 去掉 `locale` inject 即回旧行为（同时还原替换） |
| **P2** | CSS 字面色 → token（60 处，先 20 高价值） | client.js | 1–1.5 人日 | 低-中（视觉回归） | 逐 hunk revert |
| **P3** | ConfirmDialog：组件 + 5 调用点 + `role=status` 替换 alert | client.js | 1–1.5 人日 | 中（焦点/portal/React 行为） | 保留旧函数注释掉 |
| **P4** | 进度条 indeterminate（纯前端，`busy` 驱动）+ CSS | client.js | 0.5 人日 | 低 | |
| **P5** | Host `progress` 字段 + `compactJob` + `/job` 透传；`opLearn` 阶段 measured；B 站下载 onProgress | lib/index.js, lib/pipeline.js | 1 人日 | 中（改 Host 契约） | 字段可选，前端已兼容 null |
| **P6** | 文案全量迁移（L1–L6 批次，~300 key） | client.js | 3–5 人日 | 中（漏/错/占位符） | 分批 PR |
| **P7**（可选） | yt-dlp 下载百分比解析；`prefers-reduced-motion` 复查；截图对比 | lib/youtube.js, lib/pipeline.js | 1 人日 | 中 | |

**建议 PR 顺序**：**P0 → P1 → P4 → P3 → P2 → P5 → P6 → P7**。
理由：P4 抢先给出「进度条」改善且零 Host 改动；P1 是后续所有文案迁移的地基，越早越好；P2 视觉风险中等，可在有截图能力时做。若只允许一个 PR：**P0+P1（骨架）**。

**测试/校验命令**：`npm run check`（= format:check + lint + test + verify:pack）；每阶段后 `git diff --stat` + `node --check client/client.js`。

---

## 7. 验收标准（总）

1. **locale**：`ctx.locale.register('vidglean', {zh,en})` 成功；切语言后 `label()` 与 `t()` 文案实时变化；zh/en key 集合一致（新增测试）；`VIDGLEAN_LOCALE` 之外无中文字面量残留；`npm test`/`verify:pack` 通过（`locale/*.json` 不变、`files` 不需改）。
2. **token**：CSS 内非 fallback 字面色只剩 4 类 artwork（平台徽标 ×3、QR 白底、封面占位可选）；`var(--dsw-alias-*)` 之外无 `#xxx/rgba(...)` 非 artwork 项；light/dark 两套主题截图通过；`:focus-visible` 用 `--dsw-focus-ring-color`，不再粉框；无 `var(…,#…)` fallback。
3. **dialog**：原生调用为 0（`grep -c 'window.confirm\|window.alert'` = 0）；`role=dialog aria-modal=true`、Escape、Tab 循环、焦点恢复齐全；两按钮可键盘操作；关闭后焦点回触发按钮；不 import `@deepseek-ai/dsh-client-ui-primitives`。
4. **进度**：`role=progressbar` 在 busy 时可见；无 progress → indeterminate（无 `aria-valuenow`）；有 `progress.mode='measured'` → 有 `aria-valuenow` 且宽度正确；`prefers-reduced-motion` 生效；`/job` 向后兼容（缺字段不崩）；`aria-valuetext` 有本地化 phase。
5. **回归**：`npm run check` 全绿；不新增运行期依赖；不改 `locale/*.json`、`package.json` `files/exports`；`lib` 除 P5 不动。

---

## 8. 主要风险与缓解

| 风险 | 缓解 |
|---|---|
| `ctx.locale` 在精简组合中不存在 → slot 不渲染 | `inject: ['slots','locale']` 让 Cordis 在 locale 缺失时不激活插件（规范建议）；当前桌面组合有 locale（web-app patch L292 实测）。 |
| `label` 写成静态 `() => '观笺'` 不随语言变 | 必须 `() => t('app.title')`；sidebar 的 `syncPanels` 已在 `locale.subscribe` 时重求值（已读源码）。 |
| 300+ key 一次迁完 conflict/漏翻 | 分批 PR，每批 `git diff` 可审；写 key 集合一致性测试；`t(key)` 缺失回显 key 可肉眼抓出。 |
| 换 token 后 light 对比度变低（如 `border-l1` 的 4% 黑） | 分隔线选 `border-l2/l3`；截图对比；遵循宿主等价组件（Modal 用 `border-l3`、卡片 `bg-layer-2`）。 |
| 自写 dialog 的 focus trap 在多层/嵌套时冲突 | 只有 ConfirmDialog 一个，无嵌套；`keydown` 处理并只处理自己；恢复焦点时 `isConnected`。 |
| 需要 `react-dom`（本插件未验证 require 过） | 先试 `require('react-dom')`；失败则 fixed 于 `.vg-root`（方案 B）。`react-dom` 是共享表 baseline（`ui-react` immediately tier 提供）；9 个 shipped 包已 require。 |
| Host `progress` 改 `/job` 响应导致旧客户端/测试 | 只**新增**可选字段（null 默认）；不改既有键；`api.test.mjs` 无深比较。 |
| 阶段 measured 让人误以为是真实下载进度 | 文案明确 `阶段 2/5 · X`；下载用字节 `current/total`；`total=0` 降级 indeterminate；不用 `logs.length` 造假百分比。 |
| 轮询 setState 性能 | 只在 `job.progress?.updatedAt` 变化时 `setJobProgress`；1.2s 一次可接受。 |
| 把后端 `error.message` 也翻译 | **不翻译** `e.message`（来自 Host，可能中英混合）→ 只包模板 `t('error.loadVideo', {message})`。 |
| 保留 fallback `var(--x,#333)` 误导且可能错色 | 全删（P0）。 |

---

## 9. 参考来源（均在本机已读）

- `dsh-doc` skill：`references/ui-plugin.md`、`practices.md`、`artwork.md`、`host-plugin.md`。
- `…\@deepseek-ai\dsh-client-locale\README.md` 与 `src/client/index.ts`（`LocaleRuntime`、`register/bind/fallbackChain`、`setLocale`、`locale/change`）、`src/locales/{zh,en}.ts`（`common` keys）。
- `…\dsh-client-ui-theme\README.md` + `src/styles/design-platform.css`（alias token 全表）、`base.css`、`focus.css`、`gradient-shadow-text.css`。
- `…\dsh-client-ui-primitives\src\client\{Modal.tsx,Modal.module.css,useModalLayer.ts,Button.module.css,Toast.tsx,RiskConfirmation.tsx}`。
- `…\dsh-client-ui-renderer\src\client\scoped-slots.tsx`（`useLocaleRevision`、`localeSeat`）；`…\dsh-client-ui-sidebar\src\client\index.ts`（label thunk + `locale.subscribe(syncPanels)`）。
- `…\dsh-client-ui-react\README.md`（react/react-dom/react/jsx-runtime 在 shared module table）；`…\dsh-client-ui-attachment\src\client\ComposerAttachments.{tsx,module.css}`（progress track/bar 宿主实现）。
- `…\dsh-client-ui-jobs\src\client\JobActivityViews.tsx`（宿主 `job.progress` 是**字符串状态标签**，语义不同于我们的数值 progress——命名可避开混淆，或沿用并加 `mode` 判别）。
- 仓库：`client/client.js`、`package.json`、`locale/{zh,en}.json`、`lib/index.js`、`lib/pipeline.js`、`lib/bili.js`、`docs/ARCHITECTURE.md`（§12 已知缺口第 8 条正对应本任务）。
- 探针（本文数据来源）：`vidglean-design/_probe_*.mjs`（颜色/han/require/共享表验证）。

---

*附：实测数字：97 个颜色字面 = 60 处非 fallback（29 唯一）+ 37 处 `var()` fallback；汉字 294 行 / 2475 码点 / 约 323 个唯一字面量；`window.confirm` 4 处（558/718/763/776）+ `alert` 1 处（552）。*

---

## 10. 改动面速览（不改仓库，仅供评估）

- `client/client.js`：唯一需要改的文件（P0–P4、P6）——CSS 3.5、locale 2.3、ConfirmDialog 4.2、进度条 5.3。
- `lib/index.js`：仅 P5 新增 `progress` 字段 + `compactJob` 透传。
- `lib/pipeline.js`：仅 P5 传 `onProgress`（B 站下载）。
- 不改：`package.json`、`locale/*.json`、`icon.svg`、`cordis.patch.yml`、`test/*`（除非新增 key 一致性测试）。
- 可新增测试（可选）：`test/client-locale.test.mjs`——读 `client/client.js` 的 `VIDGLEAN_LOCALE` 块并断言 zh/en key 集合一致、无空字符串、占位符 `{x}` 成对。