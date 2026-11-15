import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The web client lives in web/. During development Vite serves it on :5173 and
// forwards /api requests (including the SSE streams) to the SDDS server on :3000.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist/web', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true } },
  },
});
