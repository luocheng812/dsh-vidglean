# Third-party notices

This plugin is MIT-licensed (see [LICENSE](LICENSE)). It bundles or depends on the following third-party components:

## Peer dependency: @deepseek-ai/dsh-tools@0.3.0-rc.4

- The `video_study` tool is declared with the official `defineTool` helper from `@deepseek-ai/dsh-tools@0.3.0-rc.4` (DeepSeek Harness), Copyright © 2026 DeepSeek. MIT License. It is a peer dependency supplied by the DSH installation, not vendored or redistributed in this package; `src/host/define-tool.js` has been removed. The upstream MIT license follows below.

```
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Python runtime dependencies (installed in ~/.dsh/vidglean/venv, not vendored)

| Package        | Version    | License      | Purpose                                      |
| -------------- | ---------- | ------------ | -------------------------------------------- |
| faster-whisper | 1.2.1      | MIT          | local speech-to-text (CTranslate2)           |
| yt-dlp         | 2026.12.12 | Unlicense    | YouTube and generic-site download/extraction |
| qrcode         | 8.3.1      | BSD-3-Clause | render Bilibili login QR to SVG              |

These packages are not redistributed in the npm tarball; they are installed by the user into the data-root venv. Their own license files are in that venv.

## System tools

- **FFmpeg 9.1** (Gyan.FFmpeg Windows build) — LGPL/GPL, invoked via CLI only (not distributed with this plugin).

## Platforms / protocols

- Bilibili: unofficial web API (view, playurl WBI, subtitles, passport QR login, nav).
- YouTube and other sites: via yt-dlp extractors.
- This plugin does not bypass paid, DRM-protected or region-restricted content.
