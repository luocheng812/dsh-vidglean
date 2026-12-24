import js from '@eslint/js';
import globals from 'globals';
import { stripTypeScriptTypes } from 'node:module';

/** Shared correctness rules applied to every hand-written file (host, tests, scripts, generated client). */
const strictRules = {
  eqeqeq: ['error', 'smart'],
  'no-var': 'error',
  'prefer-const': ['error', { destructuring: 'all' }],
  'no-throw-literal': 'error',
  'no-return-await': 'error',
  'no-unneeded-ternary': 'error',
  'no-useless-return': 'error',
  'no-loop-func': 'error',
  'no-useless-concat': 'error',
  'object-shorthand': ['error', 'always'],
  'prefer-template': 'error',
  // ESLint 10 added no-useless-assignment to recommended. It flags defensive
  // `let x = fallback; try { x = ... } catch { x = fallback }` initializers that are
  // deliberate here; the rest of the eslint 10 recommended set stays on.
  'no-useless-assignment': 'off',
};

/** Host/test/script-only rules (src/client fragments are concatenated and linted only as client.js). */
const hostOnlyRules = {
  'no-shadow': ['error', { builtinGlobals: false, hoist: 'functions', allow: ['h', 't'] }],
  'no-param-reassign': ['error', { props: false }],
  'consistent-return': 'error',
};

/** TS tests/scripts are type-stripped (whitespace-preserving) before the JS rules run, so line numbers stay exact. */
const tsStripProcessor = {
  /** @param {string} text */
  preprocess(text) {
    return [stripTypeScriptTypes(text, { mode: 'strip' })];
  },
  /** @param {unknown[][]} messages */
  postprocess(messages) {
    return messages.flat();
  },
};

/** Lint the hand-written host, built client bundle, test and script code. src/client fragments are assembled by scripts/build-client.ts and linted via the generated client.js. */
export default [
  { ignores: ['node_modules/**', 'coverage/**', 'dist/**', 'src/client/**', '.tmp-*', '.tmp-*/**'] },
  js.configs.recommended,
  {
    files: ['index.js', 'src/host/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      ...strictRules,
      ...hostOnlyRules,
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-useless-escape': 'warn',
      'no-control-regex': 'off',
    },
  },
  {
    files: ['test/**/*.ts', 'scripts/**/*.ts'],
    plugins: { 'ts-strip': { processors: { ts: tsStripProcessor } } },
    processor: 'ts-strip/ts',
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      ...strictRules,
      ...hostOnlyRules,
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-useless-escape': 'warn',
      'no-control-regex': 'off',
    },
  },
  {
    // Real-browser E2E harness: runs in Node (runner/bundler) and in Chrome (harness.js).
    files: ['e2e/**/*.mjs', 'e2e/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
    rules: {
      ...strictRules,
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-control-regex': 'off',
      'no-useless-escape': 'warn',
    },
  },
  {
    files: ['client.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser, window: 'readonly', document: 'readonly', navigator: 'readonly' } },
    rules: {
      ...strictRules,
      // client.js is a generated concatenation of src/client fragments that predate the
      // template-literal style; keep the correctness rules but not this stylistic one.
      'prefer-template': 'off',
      'no-unused-vars': ['warn', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['eslint.config.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
  },
];
