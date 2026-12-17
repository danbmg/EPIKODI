import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      // Modules natifs : chargés depuis node_modules à l'exécution, pas bundlés par Vite.
      external: ['better-sqlite3'],
    },
  },
});
