# Changelog

All notable changes to this plugin are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versions follow [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`).

## [Unreleased]

## [0.5.0] - 2026-12-20

### Added
- Platform adapter registry (`lib/platforms.js`): `platformOf()` now recognizes `bilibili`, `youtube`, and `generic` (any other yt-dlp-supported site).
- Generic yt-dlp adapter: paste any supported URL (Vimeo, TED, archive.org, …). Local id: `web-<host>-<hash>`; `platform: "generic"`; subtitle/ASR chain identical to YouTube.
- 资料库新增「其他站点」平台筛选（仅有 generic 条目时出现）。
- Git repository initialized, LICENSE (MIT), THIRD-PARTY-NOTICES.md, CHANGELOG, .gitignore, `test/` (9 cases, `npm test`), package metadata (`repository`, `license`, `author`, `scripts`, `homepage`, `bugs`).
- `npm test` (node:test) smoke tests for platform detection and tag normalization.

### Changed
- **Renamed:** `dsh-bili-study` → `dsh-vidglean` (观笺 / VidGlean). Old npm name is taken by another plugin and the old name was Bilibili-specific. Compatibility kept: tool `video_study` + legacy alias `bilibili_study`, old API prefix `/api/bili-study` (0.5.x), legacy data dir `~/.dsh/bili-study`, `BILI_STUDY_*` env vars (new `VIDGLEAN_*` win). See `docs/release/08-naming.md`.
- Package version 0.5.0; docs synced.
- yt-dlp helper: `bestaudio/.../best` fallback for generic sites; dynamic `audio.*` scan; optional env `BILI_STUDY_YTDLP_NO_CHECK_CERTIFICATES=1` for TLS-inspecting proxies; clearer errors for unsupported URL / no formats.

### Fixed
- 搜索命中列表里变量遮蔽导致面板崩溃（`kbSearchHits.map((h)=>h(...))` → hit）。
- 资料库条目里嵌套 <button> 导致点击视频不生效（改为 div role=button + 独立标签按钮）。
- 之前 `platformOf` 把非 YouTube 的任意 URL 误当 B 站分支（导致 generic 站点报「不是可识别的 B 站视频链接」）。

## [0.4.0] - 2026-12-20

### Added
- Knowledge-base start: document tags, favorite, full-library body search (`搜正文` / `video_study action=search`), read-only share-profile knowledge pack (`导出知识包` / `action=pack`).
- Four research docs: `docs/knowledge/01-kb-management.md`, `02-knowledge-schema.md`, `03-remote-storage.md`, `04-sharing.md`, plus `00-overview.md`.

## [0.3.0] - 2026-12-20

### Added
- Product-level redesign: settings as an independent page with 4 tabs (B站 / YouTube / 转写与模型 / 存储与依赖), library platform/status filters + search, account pills, YouTube cookies import, settings v2 + v1 migration backup, single-source version, `about` card, storage stats/cleanup, Bilibili QR login with countdown.

## [0.2.0] - 2026-12-20

### Added
- YouTube source via yt-dlp; proxy auto-detect; cookies; tool renamed `video_study` (alias `bilibili_study`).

## [0.1.0] - 2026-12-20

### Added
- Initial Bilibili learning assistant: ingest, transcript (subtitles or Whisper), summaries, notes, mind map, flashcards, quiz, timestamped Q&A, Markdown export.
