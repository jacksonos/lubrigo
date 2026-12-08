import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [react()],
  server: { port: 5174, strictPort: true, host: '0.0.0.0' },
  // Per the PowerSync example-vite demo.
  optimizeDeps: { exclude: ['@powersync/web'] },
  worker: { format: 'es' },
});
