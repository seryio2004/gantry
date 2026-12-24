import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  base: './',
  server: {
    port: 5175,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      allow: [path.resolve(__dirname, '..')],
    },
  },
  preview: {
    port: 5175,
    host: '0.0.0.0',
    allowedHosts: true,
  },
  resolve: {
    dedupe: ['three'],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
});
