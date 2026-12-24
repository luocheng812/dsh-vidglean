# 发布流程（PUBLISHING）

> 适用于 dsh-vidglean / 观笺。维护者按本清单发版：**先绿门禁 → 再 bump → 再验证 tag → 建 Release → 最后才是 npm publish**。
> 当前最新：**v0.6.1**（2026-12-25；npm 尚未发布）。

## 0. 一句话

```bash
# 发版方（一次）
pnpm run check                                 # 全门禁（见 §2）
pnpm run release                               # bumpp：bump → check → commit → tag vX.Y.Z（不 push）
git push --follow-tags origin main             # 推 main + tag
node scripts/release-notes.ts --out notes.md   # 生成 UTF-8 notes 文件（不要用 PowerShell `>` 重定向：会写 UTF-16LE）
gh release create vX.Y.Z --notes-file notes.md
npm publish --access public                    # 需已 npm login；prepublishOnly 会再跑 check
```

> 注意：`pnpm run release` 里的 bumpp 只改 `package.json`（`pnpm-lock.yaml` 没有 root 版本字段、不参与 bump）并 commit+tag；**不会**改 `CHANGELOG.md` / README / ARCHITECTURE 的版本串。**发版前**先把这些文档改好并单独提交。此时文档已写新版本而 `package.json` 仍是旧版，`docs.test.ts` / `release.test.ts` 的断言允许「恰好领先一个 minor」的发版准备态（bumpp 的 `execute` 在 commit 版本号之前跑 `pnpm run check`，不允许会死锁）。`DSH_ALLOW_VERSION_BUMP=1` 由 bumpp 经版本守卫时按发版流程处理。

## 1. 版本号与 CHANGELOG 约定

### 发版节奏（0.6.0 起）

- **不再「每轮做完就 bump」**：0.1.0 → 0.6.0 曾在约 40 小时内按批次连发 12 个 tag（含 10 分钟连发 3 个），用户已明确要求改节奏。
- **平时**：改动 + 测试直接进 `main`（commit message 带类型即可）；CHANGELOG 只写顶部 `## [Unreleased]` 段；不改版本号、不打 tag、不建 Release。**不要每轮都 bump。**
- **只在有意义的里程碑、且用户确认后才发版**：把 `[Unreleased]` 改成 `[X.Y.Z] - YYYY-MM-DD`，同步版本文档，再走本清单 §3 的 bump / tag / CI / Release。
- **已发布的 tag / Release 不回改、不删除**（v0.1.0–v0.6.1 保留原样；不为了合并版本重写历史）。

- 语义化版本 `MAJOR.MINOR.PATCH`；功能/行为变化 → minor；修复/文档 → patch。当前 0.6.1；破坏性变更会升 minor。
- `CHANGELOG.md` 用 Keep a Changelog 风格：**日常改动先记在顶部 `## [Unreleased]` 段，不因此升版本**；发版时把该段改成 `## [X.Y.Z] - YYYY-MM-DD` 并补一段导语；下面按 `### Added/Changed/Fixed/Removed` 分组。
- **必须同步的版本串**（`release.test.ts` 与文档一致性靠人工+断言）：
  1. `package.json` → 由 bumpp 改；
  2. `pnpm-lock.yaml`：**没有 root 版本字段，bumpp 不改**（`bump.config.mjs` 的 `files` 只含 `package.json`）；
  3. `README.md` 顶部 `> `dsh-vidglean` X.Y.Z — …`；
  4. `docs/ARCHITECTURE.md` 标题 `# 架构（VidGlean / 观笺 X.Y.Z）`、`> 以 X.Y.Z 为准` 段、§13「版本：package.json X.Y.Z」；
  5. `docs/PUBLISHING.md` 第 4 行「当前最新：**vX.Y.Z**」；
  6. 版本带文档 `docs/CONTRIBUTING.md`、`docs/SECURITY.md`、`docs/TROUBLESHOOTING.md`、`docs/GLOSSARY.md` 的 `0.6.x` → `0.7.x`（`docs.test.ts` 会按当前 minor 断言）；`CHANGELOG.md` 首段改成 `## [X.Y.Z] - YYYY-MM-DD`。
- 包管理：**pnpm 12**（`packageManager: pnpm@12.30.1`），lockfile 是 `pnpm-lock.yaml`（v9；pnpm 12 写出的是多文档 YAML：第 1 份是 packageManagerDependencies，第 2 份才是 importers/packages）。CI 用 `pnpm/action-setup@v6` + `actions/checkout@v7` + `actions/setup-node@v7`（`cache: pnpm`） + `pnpm install --frozen-lockfile`。
- 写完 docs 后跑 `pnpm run check`：断言允许文档恰好领先一个 minor，但**版本带必须四处同时改**，否则 `docs.test.ts` 会以 `stale version headers` 失败。
- `CHANGELOG.md` 最后加 `**Full Changelog**: <repo>/compare/vPrev...vNew`？可选；`scripts/release-notes.ts` 会自动生成 compare 链接。

## 2. 发版前门禁（必须全绿）

```bash
pnpm run check
# = verify:pnpm → build:check → format:check → typecheck → lint（--max-warnings=0）→ test（node --test）→ verify:pack
```

- CI：`.github/workflows/ci.yml` 的 7 个必绿检查：6 矩阵（ubuntu-latest + windows-latest × Node 22/24/26）+ 1 个 ubuntu Node 24 覆盖率门禁 `coverage`（`timeout-minutes: 25`，同 ref 并发会取消旧 run）在**发版 commit/tag 上**必须 success：`gh run list --limit 3`；另有 `e2e` job（`continue-on-error`）作为可选质量信号。分支保护实测正是这 7 项。
- `pnpm run verify:pack`（内部 `pnpm pack` 到临时目录后读 JSON 清单）校验 tarball 白名单：必须含 `index.js`、`client.js`、`src/host/**`、`locale/*.json`、`icon.svg`、`cordis.patch.yml`、`README.md`、`README.zh.md`、`CHANGELOG.md`、`docs/ARCHITECTURE.md`、`docs/PUBLISHING.md`、`docs/PROVENANCE.md`、`docs/DETAIL.md`、`preview.svg`、`LICENSE`、`THIRD-PARTY-NOTICES.md`、`package.json`；不打包 `src/client/**`、`test/`、`scripts/`、`.github/` 与其余开发文档。
- `package.json` 的 `prepublishOnly` = `pnpm run check`（npm publish 前自动再跑一次）。

## 3. 发版步骤（推荐顺序）

1. **冻结**：`git status` 干净，`main` 与 `origin/main` 同步。
2. **写 CHANGELOG**：把 `[Unreleased]` 改成 `[X.Y.Z] - 日期`；写清 breaking/迁移/新增依赖/未验证项。
3. **改版本文档**：README 顶部、`docs/ARCHITECTURE.md` 三处（见 §1）；**先提交**（`docs: record vX.Y.Z`）。
4. **bump**：`pnpm run release`（bumpp 10.4.1，交互确认；非交互用 `pnpm exec bumpp --release X.Y.Z --yes`，`--release` 接 release 类型或精确版本号，`bumpp patch` 会相对旧版再升一级，这里不要用）。`pnpm-lock.yaml` 不参与 bump（无 root version）；若升级依赖用 `pnpm add` / `pnpm remove` 更新 lock。生成 `chore(release): vX.Y.Z` commit + `vX.Y.Z` annotated tag；**不 push**。版本守卫会在这一步拦截 commit，需要 `DSH_ALLOW_VERSION_BUMP=1` 环境变量（或按项目既定发版脚本的放行机制）。
5. **确认 tag 指向最终 commit**：先改 docs 再 bump，tag 才会直接指向最终版（0.1.2 曾因 docs 提交在 bump 之后重打过三次 tag）。**tag 一旦推送就不回改**（与 §1「已发布 tag 不回改」一致）：若推送后才发现漏了文档，发下个 patch，不要 `git tag -f` / force push 已发布的 tag。只有**本地未推**的 tag 才允许重打。
6. **推送**：`git push --follow-tags origin main`（或 `git push origin main && git push origin vX.Y.Z`）。
7. **等 CI**：`gh run list --limit 3` 确认 tag/commit 的 7 个必绿检查 success（用 GitHub API `actions/runs`；e2e 可选）。
8. **GitHub Release**：`node scripts/release-notes.ts --out notes.md` 生成 UTF-8 notes（从 CHANGELOG 该版本段 + compare 链接；Windows 上别用 `>` 重定向，PowerShell 会写 UTF-16LE 带 NUL），再 `gh release create vX.Y.Z --title "vX.Y.Z — <一句话>" --notes-file notes.md`；核对 `gh release view vX.Y.Z --json tagName,isDraft,isPrerelease`。**不是 draft、不是 prerelease** 才是正式发布。
9. **npm publish**（可选 / 需要凭据）：`npm login` → `npm publish --access public`。`prepublishOnly` 自动跑 `pnpm run check`。发布后 `npm view dsh-vidglean version` 应为 X.Y.Z；再在 DSH 里用 `dsh plugin --profile desktop add dsh-vidglean` 验证可安装（发布后）。
   - **当前未发布**：本机 `npm whoami` 未登录（ENEEDAUTH）、无 `~/.npmrc` / `NPM_TOKEN`；npm registry 对 `dsh-vidglean` 返回 404。要发布得先有 npm 账号登录态（或让维护者配 token）。
10. **发布后验证**：`npm view dsh-vidglean`；`gh release view`；DSH 插件页重新加载版本；`vidglean(action=doctor)` 版本一致。

## 4. 发布产物与回滚

- `pnpm pack`（或 `pnpm pack --dry-run`）看 tarball 清单；`verify-pack.ts` 用临时目录真实打包并自动校验。
- 若发错：**已发布的 npm 版本不可回退**（只能 deprecate 或发下一个 patch），GitHub Release 可编辑或删；tag 移动仅限未推送前的本地。
- 回滚代码：`git revert <bump commit>`，不要强推 main。
- 发布前建议在 **临时 clone** 试一次 `pnpm run release`（bumpp 历史踩过 `{version}` → `%s` 占位符坑；`release.test.ts` 已守）。**临时 clone 里要先 `pnpm install --frozen-lockfile`**。
- **bumpp 12 升级未成功（0.6.0 尝试，已回退）**：`pnpm add -D bumpp@^12.3.0 --config.strict-peer-dependencies=false` 可装上，临时 clone 里 patch → commit → tag 也能跑通；但重解析 peer 图后 `@deepseek-ai/dsh-tools` 丢失 `@deepseek-ai/dsh-scope` 链接（`import` 失败）。已还原到 10.4.1。以后再试：升完必须验证 `import('@deepseek-ai/dsh-tools')` 仍 OK 且 `pnpm install --frozen-lockfile` 通过。

## 5. 发版核对清单（勾）

- [ ] `git status` 干净；`main == origin/main`
- [ ] `CHANGELOG.md` 顶部是 `## [X.Y.Z] - YYYY-MM-DD`（发版时把 `[Unreleased]` 段并进本次条目，不留未发布的 Unreleased 段）
- [ ] README / ARCHITECTURE / package.json 三处版本一致（pnpm-lock 无 root 版本）；`pnpm-lock.yaml` 已随依赖变更更新
- [ ] `pnpm run check` 全绿（build:check / format / typecheck / lint / test / verify:pack）
- [ ] CI 7 个必绿检查：6 矩阵（ubuntu/windows × 22/24/26）+ coverage 门禁 success
- [ ] tag 是 annotated 且指向 `main` 最新 commit；`gh release view` 非 draft 非 prerelease
- [ ] Release notes 含「新增/修复/未验证」
- [ ] 若要发 npm：`npm whoami` 已登录；`npm publish --access public` 后 `npm view dsh-vidglean version` 一致

## 6. 与 DSH 运行态的关系

- 本机 DSH 用 **profile 链接安装**（profile 的 `package.json` 中 `dsh-vidglean` 指向本仓库目录的 link 安装）。
- 改仓库文件后：`plugin_manager set_plugin(target:'include:dsh-vidglean', enabled:true)` 会触发插件重载（recompose）。**但 host 模块已加载进进程时热替换并不保证生效**——客户端的 HMR 行为未验证；遇到不生效就**完全退出并重开 DSH**（见 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) §10）。之后用 `vidglean(action=doctor)` / `list_bundles` 验证。
