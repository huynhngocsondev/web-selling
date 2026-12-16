import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/dist/**', '**/build/**', '**/coverage/**', '**/.headless-profile/**'] },
  js.configs.recommended,
  {
    files: ['client/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
  },
  {
    files: ['**/*.{ts,tsx,mts}'],
    extends: [tseslint.configs.recommended],
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['server/test/browser/**/*.mjs'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['docker/mongo-init.js'],
    languageOptions: { globals: { db: 'readonly', sleep: 'readonly', quit: 'readonly', print: 'readonly' } },
  },
);
