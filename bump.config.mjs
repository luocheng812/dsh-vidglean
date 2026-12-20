/** Release config for bumpp. `npm run release` bumps the version, commits and creates a v<version> tag (no push). */
import { defineConfig } from 'bumpp';

export default defineConfig({
  files: ['package.json', 'package-lock.json'],
  tag: 'v{version}',
  commit: 'chore(release): v{version}',
  push: false,
  confirm: true,
  install: false,
  execute: 'npm run verify:pack',
});
