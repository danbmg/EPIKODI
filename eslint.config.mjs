import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  // Les sorties de build et les dépendances ne sont jamais lintées.
  globalIgnores(['node_modules/', '.vite/', 'out/', 'coverage/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Process principal, preload et configs d'outillage : tournent dans Node.
    files: ['src/main/**/*.ts', 'src/preload.ts', 'tests/**/*.ts', '*.ts', '*.mjs', '*.mts'],
    languageOptions: { globals: globals.node },
  },
  {
    // Le renderer tourne dans le navigateur (DOM).
    files: ['src/renderer/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
]);
