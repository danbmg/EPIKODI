import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      // Modules natifs et binaires : chargés depuis node_modules à l'exécution, pas bundlés par Vite
      // (ffmpeg-static / ffprobe-static calculent le chemin du binaire à partir de leur __dirname).
      external: ['better-sqlite3', 'ffmpeg-static', 'ffprobe-static'],
    },
  },
});
