# 观笺 VidGlean 的来源与出处

- **原创**：dsh-vidglean 是为 DeepSeek Harness 从零编写的原生插件，不基于任何现成插件 fork。UI、prompt、流水线、资料库均为原创。
- **第三方代码**：`lib/define-tool.js` 是 vendored 自 `@deepseek-ai/dsh-tools@0.3.0-rc.4` 的工具定义助手（MIT，文件头有来源注释），因为 link 包不能直接从 app.asar import。运行期 npm 依赖为零。
- **Python 依赖**（装在独立 venv，不 vendored）：faster-whisper 1.2.1（转写）、yt-dlp 2026.12.12（YouTube 与通用站点）、qrcode 8.3.1（B 站扫码二维码渲染）。
- **系统依赖**：FFmpeg（`winget Gyan.FFmpeg`）、Node ≥ 20.11（DSH 自带）。
- **外部数据源**：B 站非官方 web API（view / playurl / WBI / subtitle / passport / nav）；YouTube 与 generic 通过 yt-dlp。均非官方开放平台，接口变动可能导致需要更新依赖。
- **致谢**：B 站 WBI 签名与扫码协议参考了公开社区实现；详细出处保留在 git 历史中（0.5.0 及更早提交）。
- **许可**：MIT（见 LICENSE）；第三方许可见 THIRD-PARTY-NOTICES.md。
