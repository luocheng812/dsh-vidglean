import js from '@eslint/js';
import globals from 'globals';

/** Lint the hand-written host, built client bundle, test and script code. src/client fragments are assembled by scripts/build-client.mjs and linted via the generated client.js. */
export default [
  { ignores: ['node_modules/**', 'coverage/**', 'dist/**', 'src/client/**'] },
  js.configs.recommended,
  {
    files: ['index.js', 'src/host/**/*.js', 'test/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-useless-escape': 'warn',
      'no-control-regex': 'off',
    },
  },
  {
    files: ['client.js'],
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
