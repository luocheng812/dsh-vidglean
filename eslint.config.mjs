import js from '@eslint/js';
import globals from 'globals';

/** Lint the hand-written host, client and test code. lib/define-tool.js is a pinned vendored copy. */
export default [
  { ignores: ['node_modules/**', 'lib/define-tool.js', 'coverage/**', 'dist/**'] },
  js.configs.recommended,
  {
    files: ['lib/**/*.js', 'test/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-useless-escape': 'warn',
      'no-control-regex': 'off',
    },
  },
  {
    files: ['client/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser, window: 'readonly', document: 'readonly', navigator: 'readonly' } },
    rules: {
      'no-unused-vars': ['warn', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['eslint.config.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
  },
];
