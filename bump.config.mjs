/** Release config for bumpp. `npm run release` bumps the version, commits and creates a v<version> tag (no push). */
import { defineConfig } from 'bumpp';

export default defineConfig({
  files: ['package.json', 'package-lock.json'],
  // bumpp 10 用 %s 占位符表示新版本号（不是 {version}；没有占位符时会直接拼接）。
  tag: 'v%s',
  commit: 'chore(release): v%s',
  push: false,
  confirm: true,
  install: false,
  execute: 'npm run verify:pack',
});
