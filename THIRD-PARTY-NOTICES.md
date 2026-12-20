# Third-party notices

This plugin is MIT-licensed (see [LICENSE](LICENSE)). It bundles or depends on the following third-party components:

## Vendored code

- **lib/define-tool.js** — vendored from `@deepseek-ai/dsh-tools` (DeepSeek Harness), Copyright © 2026 DeepSeek. MIT License. Only the pure `defineTool` / JSON-schema helpers are included; the file header documents the change. See the upstream project (DeepSeek Harness) for the full license text.

## Python runtime dependencies (installed in ~/.dsh/bili-study/venv, not vendored)

| Package | Version | License | Purpose |
|---|---|---|---|
| faster-whisper | 1.2.1 | MIT | local speech-to-text (CTranslate2) |
| yt-dlp | 2026.12.12 | Unlicense | YouTube and generic-site download/extraction |
| qrcode | 8.3.1 | BSD-3-Clause | render Bilibili login QR to SVG |

## System tools

- **FFmpeg 9.1** (Gyan.FFmpeg Windows build) — LGPL/GPL, invoked via CLI only (not distributed with this plugin).

## Platforms / protocols

- Bilibili: unofficial web API (view, playurl WBI, subtitles, passport QR login, nav).
- YouTube and other sites: via yt-dlp extractors.
- This plugin does not bypass paid, DRM-protected or region-restricted content.
