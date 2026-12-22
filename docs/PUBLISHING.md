# 发布流程（PUBLISHING）

> 适用于 dsh-vidglean / 观笺。维护者按本清单发版：**先绿门禁 → 再 bump → 再验证 tag → 建 Release → 最后才是 npm publish**。
> 当前最新：**v0.6.0**（2026-12-22；npm 尚未发布）。

## 0. 一句话

```bash
# 发版方（一次）
pnpm run check                                 # 全门禁（见 §2）
pnpm run release                               # bumpp：bump → CHANGELOG 检查 → check → commit → tag vX.Y.Z（不 push）
git push --follow-tags origin main             # 推 main + tag
node scripts/release-notes.mjs --out notes.md   # 生成 UTF-8 notes 文件（不要用 PowerShell `>` 重定向：会写 UTF-16LE）
gh release create vX.Y.Z --notes-file notes.md
npm publish --access public                    # 需已 npm login；prepublishOnly 会再跑 check
```

> 注意：`pnpm run release` 里的 bumpp 只改 `package.json`（`pnpm-lock.yaml` 没有 root 版本字段、不参与 bump）并 commit+tag；**不会**改 `CHANGELOG.md` / README / ARCHITECTURE 的版本串。**发版前**先把这些文档改好并单独提交（否则 `release.test.mjs` 会红——它断言 `docs/ARCHITECTURE.md` 必须包含当前 `package.json` 的版本号）。

## 1. 版本号与 CHANGELOG 约定

- 语义化版本 `MAJOR.MINOR.PATCH`；功能/行为变化 → minor；修复/文档 → patch。当前 0.4.x；破坏性变更会升 minor。
- `CHANGELOG.md` 用 Keep a Changelog 风格：顶部先写 `## [Unreleased]`，发版时改为 `## [X.Y.Z] - YYYY-MM-DD` 并补一段导语；下面按 `### Added/Changed/Fixed/Removed` 分组。
- **必须同步的版本串**（`release.test.mjs` 与文档一致性靠人工+断言）：
  1. `package.json` → 由 bumpp 改；
  2. `pnpm-lock.yaml`：**没有 root 版本字段，bumpp 不改**（`bump.config.mjs` 的 `files` 只含 `package.json`）；
  3. `README.md` 顶部 `> `dsh-vidglean` X.Y.Z — …`；
  4. `docs/ARCHITECTURE.md` 标题 `# 架构（VidGlean / 观笺 X.Y.Z）`、`> 以 X.Y.Z 为准` 段、§13「版本：package.json X.Y.Z」。
- 包管理：**pnpm 12**（`packageManager: pnpm@12.30.1`），lockfile 是 `pnpm-lock.yaml`（v9；pnpm 12 写出的是多文档 YAML：第 1 份是 packageManagerDependencies，第 2 份才是 importers/packages）。CI 用 `pnpm/action-setup@v6` + `actions/checkout@v7` + `actions/setup-node@v7`（`cache: pnpm`） + `pnpm install --frozen-lockfile`。
- 写完 docs 后跑 `pnpm run check`（含 `release.test.mjs` 的版本断言）。
- `CHANGELOG.md` 最后加 `**Full Changelog**: <repo>/compare/vPrev...vNew`？可选；`scripts/release-notes.mjs` 会自动生成 compare 链接。

## 2. 发版前门禁（必须全绿）

```bash
pnpm run check
# = verify:pnpm → build:check → format:check → typecheck → lint（--max-warnings=0）→ test（node --test）→ verify:pack
```

- CI：`.github/workflows/ci.yml` 的 7 个 job：6 矩阵（ubuntu-latest + windows-latest × Node 22/24/26）+ 1 个 ubuntu Node 24 覆盖率门禁 `coverage`（`timeout-minutes: 25`，同 ref 并发会取消旧 run）在**发版 commit/tag 上**必须 success：`gh run list --limit 3`。
- `pnpm run verify:pack`（内部 `pnpm pack` 到临时目录后读 JSON 清单）校验 tarball 白名单：必须含 `index.js`、`client.js`、`src/host/**`、`locale/*.json`、`icon.svg`、`cordis.patch.yml`、`README.md`、`CHANGELOG.md`、`docs/ARCHITECTURE.md`、`docs/PROVENANCE.md`、`LICENSE`、`THIRD-PARTY-NOTICES.md`、`package.json`；不打包 `src/client/**`、`test/`、`scripts/`、`.github/`。`docs/PUBLISHING.md` 已列入 `files`（随包分发，方便维护者）。
- `package.json` 的 `prepublishOnly` = `pnpm run check`（npm publish 前自动再跑一次）。

## 3. 发版步骤（推荐顺序）

1. **冻结**：`git status` 干净，`main` 与 `origin/main` 同步。
2. **写 CHANGELOG**：把 `[Unreleased]` 改成 `[X.Y.Z] - 日期`；写清 breaking/迁移/新增依赖/未验证项。
3. **改版本文档**：README 顶部、`docs/ARCHITECTURE.md` 三处（见 §1）；**先提交**（`docs: record vX.Y.Z`）。
4. **bump**：`pnpm run release`（bumpp 12.3.0，confirm 会让确认；CI/非交互可用 `npx bumpp patch --yes --execute "pnpm run check"`）。`pnpm-lock.yaml` 不参与 bump（无 root version）；若升级依赖用 `pnpm add` / `pnpm remove` 更新 lock。生成 `chore(release): vX.Y.Z` commit + `vX.Y.Z` annotated tag；**不 push**。
5. **把 tag 指向最终 commit**：如果 docs 改动在 bump 之前就提交了，tag 已经指向最终版；若你在 bump 之后还有改动（如补文档），重新 `git tag -f -a vX.Y.Z -m "…" <final>` 并 `git push origin vX.Y.Z --force`（0.1.2 就因 docs 提交在 bump 之后，重打过三次 tag——**以后先改 docs 再 bump 可避免**）。
6. **推送**：`git push --follow-tags origin main`（或 `git push origin main && git push origin vX.Y.Z`）。
7. **等 CI**：`gh run list --limit 3` 确认 tag/commit 的 7 个 job success（用 GitHub API `actions/runs`）。
8. **GitHub Release**：`node scripts/release-notes.mjs --out notes.md` 生成 UTF-8 notes（从 CHANGELOG 该版本段 + compare 链接；Windows 上别用 `>` 重定向，PowerShell 会写 UTF-16LE 带 NUL），再 `gh release create vX.Y.Z --title "vX.Y.Z — <一句话>" --notes-file notes.md`；核对 `gh release view vX.Y.Z --json tagName,isDraft,isPrerelease`。**不是 draft、不是 prerelease** 才是正式发布。
9. **npm publish**（可选 / 需要凭据）：`npm login` → `npm publish --access public`。`prepublishOnly` 自动跑 `pnpm run check`。发布后 `npm view dsh-vidglean version` 应为 X.Y.Z；再在 DSH 里用 `dsh plugin --profile desktop add dsh-vidglean` 验证可安装（发布后）。
   - **当前未发布**：本机 `npm whoami` 未登录（ENEEDAUTH）、无 `~/.npmrc` / `NPM_TOKEN`；npm registry 对 `dsh-vidglean` 返回 404。要发布得先有 npm 账号登录态（或让维护者配 token）。
10. **发布后验证**：`npm view dsh-vidglean`；`gh release view`；DSH 插件页重新加载版本；`vidglean(action=doctor)` 版本一致。

## 4. 发布产物与回滚

- `pnpm pack`（或 `pnpm pack --dry-run`）看 tarball 清单；`verify-pack.mjs` 用临时目录真实打包并自动校验。
- 若发错：**已发布的 npm 版本不可回退**（只能 deprecate 或发下一个 patch），GitHub Release 可编辑或删；tag 移动仅限未推送前的本地。
- 回滚代码：`git revert <bump commit>`，不要强推 main。
- 发布前建议在 **临时 clone** 试一次 `pnpm run release`（bumpp 历史踩过 `{version}` → `%s` 占位符坑；`release.test.mjs` 已守；bumpp 12.3.0 已在临时 clone 实测 patch → commit `chore(release): v0.5.1` → tag 流程通过）。**临时 clone 里要先 `pnpm install --frozen-lockfile`**。
- **bumpp 12 升级注意**：bumpp 12 依赖 `unconfig`/`verkit` 会重新解析 peer 图；用 `pnpm add -D bumpp@^12.3.0` 首次可能报 `ERR_PNPM_PEER_DEP_ISSUES`（@deepseek-ai/dsh-tools 的 peer 缺声明）。本轮用 `pnpm add -D bumpp@^12.3.0 --config.strict-peer-dependencies=false` 生成新 lockfile 后，`pnpm install --frozen-lockfile` 恢复通过（lockfile 内的 dsh-tools peer suffix 变简）。`pnpm peers check` 现在「satisfied，只有 declaration warnings」（dsh-tools 的 peer 未在本项目 package.json 声明，属既有状态）。

## 5. 发版核对清单（勾）

- [ ] `git status` 干净；`main == origin/main`
- [ ] `CHANGELOG.md` 顶部是 `## [X.Y.Z] - YYYY-MM-DD`，无 `[Unreleased]` 残留条目
- [ ] README / ARCHITECTURE / package.json 三处版本一致（pnpm-lock 无 root 版本）；`pnpm-lock.yaml` 已随依赖变更更新
- [ ] `pnpm run check` 全绿（build:check / format / typecheck / lint / test / verify:pack）
- [ ] CI 9 job：6 矩阵（ubuntu/windows × 22/24/26）+ coverage 门禁 success
- [ ] tag 是 annotated 且指向 `main` 最新 commit；`gh release view` 非 draft 非 prerelease
- [ ] Release notes 含「新增/修复/未验证」
- [ ] 若要发 npm：`npm whoami` 已登录；`npm publish --access public` 后 `npm view dsh-vidglean version` 一致

## 6. 与 DSH 运行态的关系

- 本机 DSH 用 **profile 链接安装**（profile 的 `package.json` 中 `dsh-vidglean` 指向本仓库目录的 link 安装）。
- 改仓库文件后：`plugin_manager set_plugin(target:'include:dsh-vidglean', enabled:true)` 会触发插件重载（recompose）。**但 host 模块已加载进进程时热替换并不保证生效**——0.4.x 未验证客户端的 HMR 行为；遇到不生效就**完全退出并重开 DSH**（见 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) §10）。之后用 `vidglean(action=doctor)` / `list_bundles` 验证。
