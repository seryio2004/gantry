import { defineConfig } from 'vite';
import path from 'node:path';
import { rellenar } from './scripts/plantilla.mjs';

// Las redes sociales solo aceptan og:image con dirección completa. En GitHub Actions se sabe cuál es; en local queda relativa.
function imagenSocial(html) {
  const [dueno, repo] = (process.env.GITHUB_REPOSITORY || '').split('/');
  return repo ? html.replaceAll('content="./og-gantry.png"', `content="https://${dueno}.github.io/${repo}/og-gantry.png"`) : html;
}

export default defineConfig({
  base: './',
  plugins: [{
    name: 'expediente',
    transformIndexHtml: { order: 'pre', handler: html => imagenSocial(rellenar(html)) },
  }],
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
