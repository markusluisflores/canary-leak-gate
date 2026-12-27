import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Relative, so the build works under the repository path on GitHub Pages.
  base: './',
  plugins: [react()],
  // The evidence JSON is bundled, so the one chunk is large; gzipped it is about 100 kB.
  build: { chunkSizeWarningLimit: 800 },
});
