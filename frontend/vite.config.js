import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = { target: 'http://127.0.0.1:8000', ws: true };

export default defineConfig({
  plugins: [react()],
  // Same address for website and API in development too, so cookies work like in production.
  server: { port: 3000, strictPort: true, proxy: { '/api': api } },
  // Inlined files would be data: URLs, which our CSP refuses for fonts and scripts.
  build: { assetsInlineLimit: 0, target: 'es2022' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test-setup.js',
    include: ['src/**/*.test.{js,jsx}'],
  },
});
