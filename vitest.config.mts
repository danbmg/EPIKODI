import { defineConfig } from 'vitest/config';

// Tests unitaires. Lancés via `npm test`, avec le Node embarqué d'Electron (ELECTRON_RUN_AS_NODE)
// pour que le module natif better-sqlite3, compilé pour Electron, se charge.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
