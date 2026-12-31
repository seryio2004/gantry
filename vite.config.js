import { defineConfig } from 'vite';
export default defineConfig({ build: { chunkSizeWarningLimit: 1200, rollupOptions: { input: ['index.html', 'impresion.html','lab.html','vuelo.html'] } } });
