/** Release config for bumpp. `pnpm run release` bumps the version, commits and creates a v<version> tag (no push). */
import { defineConfig } from 'bumpp';

export default defineConfig({
  // pnpm-lock.yaml is NOT bumped: it has no root version field, and a text replace of e.g.
  // 0.3.0 would also rewrite dependency pins such as 0.3.0-rc.4. Only package.json is the version source.
  files: ['package.json'],
  // bumpp 10 用 %s 占位符表示新版本号（不是 {version}；没有占位符时会直接拼接）。
  tag: 'v%s',
  commit: 'chore(release): v%s',
  push: false,
  confirm: true,
  install: false,
  execute: 'pnpm run check',
});
