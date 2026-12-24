# Third-party notices

This plugin is MIT-licensed (see [LICENSE](LICENSE)). It bundles or depends on the following third-party components:

## Peer dependency: @deepseek-ai/dsh-tools@0.3.0-rc.4

- The `vidglean` tool is declared with the official `defineTool` helper from `@deepseek-ai/dsh-tools@0.3.0-rc.4` (DeepSeek Harness), Copyright © 2026 DeepSeek. MIT License. It is a peer dependency supplied by the DSH installation, not vendored or redistributed in this package; `src/host/define-tool.js` has been removed. The upstream MIT license follows below.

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

## npm runtime dependencies (installed by npm; not vendored in the tarball)

| Package           | Version | License    | Purpose                                                                                      |
| ----------------- | ------- | ---------- | -------------------------------------------------------------------------------------------- |
| uqr               | 0.1.3   | MIT        | Bilibili login QR → SVG data URL (pure JS, zero deps)                                        |
| sherpa-onnx-node  | 1.13.8  | Apache-2.0 | Local Whisper ASR native binding (prebuilt N-API addon)                                      |
| https-proxy-agent | 9.1.0   | MIT        | Proxy support for the model Range downloader (`^9.1.0` in package.json; lockfile pins 9.1.0) |
| p-limit           | 7.3.3   | MIT        | Bounded concurrency for library/index fan-out reads (1 pure-ESM dep: yocto-queue)            |

sherpa-onnx-node pulls one platform binary via optionalDependencies (`sherpa-onnx-win-x64` / `sherpa-onnx-linux-x64` / `sherpa-onnx-linux-arm64` / `sherpa-onnx-darwin-x64` / `sherpa-onnx-darwin-arm64` / `sherpa-onnx-win-ia32`), which bundles ONNX Runtime.

**License files — what is actually there.** `uqr`, `https-proxy-agent` (and its `agent-base` dependency) and `p-limit` ship a `LICENSE` file in their npm packages. `https-proxy-agent` also pulls `debug@4.4.3` (MIT, ships LICENSE) and `proxy-agent-negotiate@1.1.0` (MIT, **no LICENSE file in the package** — like sherpa-onnx, only the `package.json` license field); both are transitive dependencies installed by the package manager, not redistributed in this project's tarball. The `sherpa-onnx-node` package and its platform binary package (`sherpa-onnx-win-x64`, etc.) **do not include a LICENSE / NOTICE file** — their npm metadata only declares `"license": "Apache-2.0"`. This project therefore does not ship the Apache-2.0 text with the tarball; it records the dependency and its declared license here. Apache-2.0 permits use, reproduction and distribution, requires retaining copyright/license notices (which upstream packages only expose via `package.json` here — consider filing an upstream issue) and providing a copy of the license on redistribution; the canonical text is at <https://www.apache.org/licenses/LICENSE-2.0>.

## Downloaded at first use (not redistributed)

| Component                       | Version / source                               | License               | Purpose                                   |
| ------------------------------- | ---------------------------------------------- | --------------------- | ----------------------------------------- |
| yt-dlp standalone binary        | 2026.12.12, official GitHub release            | Unlicense             | YouTube and generic-site download/extract |
| sherpa-onnx-whisper-<size> int8 | csukuangfj/sherpa-onnx-whisper                 | MIT (Whisper weights) | Whisper ONNX encoder / decoder / tokens   |
| silero_vad.onnx                 | csukuangfj/vad, csukuangfj/sherpa-onnx release | MIT                   | Voice activity detection                  |

These are downloaded on first use into the data root (`~/.dsh/vidglean/bin/`, `~/.dsh/vidglean/models/`) and are not part of the npm tarball. yt-dlp is verified against the release `SHA2-256SUMS`; model files are verified against pinned SHA-256 values in `src/host/media/whisper.js`.

## System tools

- **FFmpeg 9.1** (Gyan.FFmpeg Windows build) — LGPL/GPL, invoked via CLI only (not distributed with this plugin).

## Platforms / protocols

- Bilibili: unofficial web API (view, playurl WBI, subtitles, passport QR login, nav).
- YouTube and other sites: via yt-dlp extractors.
- This plugin does not bypass paid, DRM-protected or region-restricted content.
