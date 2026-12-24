# 观笺（VidGlean）· 中文速查

> `dsh-vidglean` 0.6.0 —— 把 B 站、YouTube 及其他站点的视频变成可复习的知识：字幕或本机转写 → 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 带时间戳追问。

**一句话定位**：DSH 原生视频学习插件，装好后在侧栏「观笺」里粘贴链接即可一键学习，学习内容全部留在本机资料库。

## 兼容与环境

| 项目     | 要求                 |
| -------- | -------------------- |
| 插件版本 | `dsh-vidglean` 0.6.0 |
| DSH 宿主 | `^0.3.0-rc.4`        |
| Node     | ≥ 22.18（DSH 自带）  |
| 包管理器 | pnpm 12.30.1         |

## 安装

```powershell
dsh plugin --profile desktop add dsh-vidglean
```

> 该命令在 npm 发布后才可用；当前请用 **Plugins → Add plugin** 添加本地目录。

也可以在 DSH 的 **Plugins → Add plugin** 里添加本地目录（开发时用）。

**唯一系统依赖是 FFmpeg**：

```powershell
winget install Gyan.FFmpeg
```

其余运行时资源会在首次使用时自动下载到 `~/.dsh/vidglean/`：独立的 yt-dlp 二进制，以及无字幕转写所需的 Whisper ONNX 模型（另有 Silero VAD）。用 `doctor` 可以随时查看依赖是否就绪。

## 三步上手

1. 在侧栏点「**观笺**」，粘贴 B 站 / YouTube / 其他 yt-dlp 站点链接。
2. 点「**一键学习**」；或者直接让 Agent 调 `vidglean(action="learn", url="…")`（例如说「帮我总结这个视频 <链接>」）。
3. 学习结果落在 `~/.dsh/vidglean/library/<id>/`，面板里可筛选、搜索、查看，也能导出 `notes.md` 或知识包。

没选视频时看到的是**知识库首页**（统计瓦片、今日复习、概念索引、最近更新）；选中视频后可在面板内播放本机媒体，正文与笔记里的时间戳点一下就在原位跳转。

YouTube 多数公开视频免登录；遇到「确认不是机器人」/ 私有 / 会员视频，再到 设置 → YouTube 选择登录或导入 `cookies.txt`。B 站登录可提高字幕命中率。

## 常用 `vidglean` action

| 类别       | action                                                | 作用                                                    |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------- |
| 一条龙     | `learn`                                               | 取材并生成总结、笔记、闪卡、自测；单步失败不丢其他结果  |
| 取材       | `ingest`                                              | 只下载 / 转写，不调用模型                               |
| 分步       | `summary` `notes` `cards` `quiz`                      | 分别生成并保存对应产物                                  |
| 单视频追问 | `ask`                                                 | 检索该视频最相关的转写片段，回答带 `[mm:ss]` 引用       |
| 跨视频追问 | `ask-all`                                             | 不带 `id` / `url` 的 `ask` 同义；整库检索并给出来源引用 |
| 阅读与自检 | `list` `show` `doctor`                                | 资料库列表、单条详情、依赖自检                          |
| 管理       | `search` `tag` `export` `pack` `import-pack` `delete` | 全库正文搜索、标签、导出、知识包、导入与删除            |

常用参数：`url` / `id` 指定视频，`question` 提问，`force` 强制重生成，`page` 选 B 站分 P，`topK`（1–8，默认 4）与 `perVideo`（1–8，默认 4）控制全库问答范围；`platform` / `tag` / `collection` 可缩小候选范围。

示例：`vidglean(action="ask-all", question="这几个视频对同一概念的解释有什么不同？", topK=4)`、`vidglean(action="export", id="<id>", format="md")`。

## 复习与记录

- 闪卡 / 自测按 **SM-2 间隔重复**调度：每次三档评分（忘了 / 模糊 / 记住了），据此更新熟练度与下次到期时间。
- 每次复习追加进 `reviews.jsonl` 作为每日历史；首页有「**复习记录（近 14 天）**」与今日 / 近 7 天计数。
- 知识库首页的「今日复习」会给出「新学 / 待复习 / 该回顾了」原因，并可直达对应闪卡或自测。

## 数据与隐私（一句话）

登录态保存在 DSH 凭据库，转写稿与笔记片段会发给你在 DSH 中选择的模型，语义检索默认走本机 Ollama；详见 [README.md](README.md)「数据、隐私与外部请求」与 [docs/SECURITY.md](docs/SECURITY.md)。

## 文档导航

| 文档                                               | 看什么                                            |
| -------------------------------------------------- | ------------------------------------------------- |
| [README.md](README.md)                             | 主 README：完整安装、数据源、工具、隐私与文档地图 |
| [docs/DETAIL.md](docs/DETAIL.md)                   | 深度使用指南                                      |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | 常见问题排查                                      |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)       | 架构、数据流与安全边界                            |
| [CHANGELOG.md](CHANGELOG.md)                       | 各版本变更                                        |

---

主 README 本身即中文，本页只是**速查**：完整说明与文档地图以 [README.md](README.md) 为准。
