import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: process.env.STOCKSAI_API_URL || 'http://127.0.0.1:4185',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        terminal: resolve(import.meta.dirname, 'terminal.html'),
        portfolio: resolve(import.meta.dirname, 'portfolio.html'),
        maritime: resolve(import.meta.dirname, 'maritime.html'),
      },
    },
  },
});
