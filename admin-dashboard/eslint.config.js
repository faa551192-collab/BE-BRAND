// ESLint flat config (Phase B safety net, Dec 14 2026).
// Purpose: react-hooks correctness (the codebase already carries
// eslint-disable react-hooks/exhaustive-deps comments that nothing
// enforced) + basic dead-code signals. TypeScript itself (strict,
// noUnusedLocals) remains the type gate — ESLint does not duplicate it.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'test-results/**',
      // Generated from the backend OpenAPI contract — never hand-edit,
      // never lint (see scripts/generate-api-types.mjs).
      'src/lib/api-types.generated.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // The two rules this config exists for.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Gradual adoption: pre-existing `any` is widespread in API glue;
      // warn so new code sees it, don't block the whole tree on day one.
      '@typescript-eslint/no-explicit-any': 'warn',
      // TS strict + noUnusedLocals already gate this at build time.
      '@typescript-eslint/no-unused-vars': 'off',
      'no-unused-vars': 'off',
    },
  },
  {
    // Tests + e2e + tooling scripts run in Node, not the browser.
    files: ['e2e/**/*.ts', 'scripts/**/*.mjs', '*.config.{ts,js}'],
    // scripts/ also contains page.evaluate() callbacks that run in the
    // browser (document/window), hence both global sets.
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
)
