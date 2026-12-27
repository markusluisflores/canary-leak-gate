import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// `vite build --mode nocsp` is for the zero-egress test only: it shows that the code itself sends
// nothing, with no policy to stop it (design 7.3). The published build is always the default mode.
const noCsp = {
  name: 'no-csp',
  transformIndexHtml: (html: string) =>
    html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*\/>/, ''),
};

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Relative, so the build works under the repository path on GitHub Pages.
  base: './',
  plugins: [react(), ...(mode === 'nocsp' ? [noCsp] : [])],
  // The evidence JSON is bundled, so the one chunk is large; gzipped it is about 100 kB.
  build: { chunkSizeWarningLimit: 800 },
}));
