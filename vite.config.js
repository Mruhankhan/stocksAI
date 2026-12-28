import { defineConfig } from 'vite';
import { resolve } from 'node:path';

function expertRoute(server) {
  server.middlewares.use((req, res, next) => {
    req.url = req.url.replace(/^\/expert\.html(?=\?|$)/, '/terminal.html');
    next();
  });
}

export default defineConfig({
  plugins: [{name:'aureon-expert-route', configureServer:expertRoute, configurePreviewServer:expertRoute}],
  resolve: {
    alias: {
      '#app': resolve(import.meta.dirname, 'frontend/app'),
      '#components': resolve(import.meta.dirname, 'frontend/components'),
      '#lib': resolve(import.meta.dirname, 'frontend/lib'),
      '#services': resolve(import.meta.dirname, 'frontend/services'),
      '#styles': resolve(import.meta.dirname, 'frontend/styles'),
    },
  },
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
        paper: resolve(import.meta.dirname, 'paper.html'),
        maritime: resolve(import.meta.dirname, 'maritime.html'),
      },
    },
  },
});
