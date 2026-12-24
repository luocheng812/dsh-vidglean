# 观笺 VidGlean 的来源与出处

- **原创**：dsh-vidglean 是为 DeepSeek Harness 从零编写的原生插件，不基于任何现成插件 fork。UI、prompt、流水线、资料库均为原创。
- **第三方代码**：`vidglean` 的工具定义直接 import 官方 `defineTool`（`@deepseek-ai/dsh-tools@0.3.0-rc.4`，MIT，peerDependency，由 DSH 安装提供）。此前 vendored 在 `src/host/define-tool.js` 的副本已删除，不再随包分发。
- **npm 运行期依赖**：`uqr` 0.1.3（MIT，二维码 SVG）、`sherpa-onnx-node` 1.13.8（Apache-2.0，本地 Whisper 的 ONNX Runtime 绑定，平台二进制经 optionalDependencies 安装）、`https-proxy-agent` 9.1.0（MIT，模型下载代理；`package.json` 范围 `^9.1.0`，lockfile 锁定 9.1.0）、`p-limit` 7.3.3（MIT，纯 ESM 有界并发，替代原 `shared/map-limit.ts` 的自写 worker 池；`package.json` 范围 `^7.3.3`）。sherpa-onnx 的 npm 包（node 与平台二进制包）**没有随包附带 LICENSE 文件**——只有 `package.json` 的 `license: Apache-2.0` 字段；所以本项目没有把它的许可正文随包分发，仅在此声明（Apache-2.0 要求保留版权 / 许可声明，详见 [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)）。
- **首次使用时下载（不随 npm 包分发）**：yt-dlp 独立二进制 2026.12.12（Unlicense）；`csukuangfj/sherpa-onnx-whisper-<size>` ONNX int8 模型（Whisper 权重，MIT）与 `silero_vad.onnx`（MIT）。本地转写方案与 DSH 官方 `dsh-experimental-speech-to-text-sensevoice` 插件同栈（sherpa-onnx-node）。
- **已移除的 Python 依赖**（0.1.1 及以前）：faster-whisper 1.2.1、yt-dlp Python 包、qrcode 8.3.1；`python/` 目录已删除。
- **系统依赖**：FFmpeg（`winget Gyan.FFmpeg`）、Node ≥ 22.18（DSH 自带）。
- **外部数据源**：B 站非官方 web API（view / playurl / WBI / subtitle / passport / nav）；YouTube 与 generic 通过 yt-dlp。均非官方开放平台，接口变动可能导致需要更新依赖。
- **致谢**：B 站 WBI 签名与扫码协议参考了公开社区实现；详细出处保留在 git 历史中（0.5.0 及更早提交）。
- **许可**：MIT（见 LICENSE）；第三方许可见 THIRD-PARTY-NOTICES.md。
