import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const api = process.env.API_ORIGIN ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'LubriFlow',
        short_name: 'LubriFlow',
        description: 'Lubricentro y lavado: órdenes, caja e inventario, incluso sin internet.',
        theme_color: '#0f172a',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Offline start needs every asset, including PowerSync workers and WASM (spike H5).
        globPatterns: ['**/*.{js,mjs,css,html,wasm,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/t\//],
      },
    }),
  ],
  server: { port: 5173, strictPort: true, proxy: { '/api': { target: api, changeOrigin: false } } },
  preview: { port: 4173, strictPort: true, proxy: { '/api': { target: api, changeOrigin: false } } },
  // Workspace packages are source: never pre-bundle them (stale schema otherwise).
  optimizeDeps: { exclude: ['@powersync/web', '@lubriflow/sync', '@lubriflow/domain'] },
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
