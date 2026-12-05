import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: process.env.STOCKSAI_API_URL || 'http://127.0.0.1:4185',
        changeOrigin: true,
      },
      // Live quote WebSocket (backend/server.py QuoteHub). Without this entry the
      // terminal's feed can never connect under `npm run dev`.
      '/ws': {
        target: (process.env.STOCKSAI_API_URL || 'http://127.0.0.1:4185').replace(/^http/, 'ws'),
        ws: true,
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
        backtest: resolve(import.meta.dirname, 'backtest.html'),
        maritime: resolve(import.meta.dirname, 'maritime.html'),
      },
    },
  },
});
