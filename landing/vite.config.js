import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { rellenar } from './scripts/plantilla.mjs';

// Las redes sociales solo aceptan og:image con dirección completa. En GitHub Actions usa el dominio de CNAME (o github.io); en local queda relativa.
function imagenSocial(html) {
  if (!process.env.GITHUB_REPOSITORY) return html;
  const cname = path.resolve(__dirname, 'public/CNAME');
  const dominio = fs.existsSync(cname) ? fs.readFileSync(cname, 'utf8').trim() : '';
  const base = dominio
    ? `https://${dominio}`
    : (() => { const [dueno, repo] = process.env.GITHUB_REPOSITORY.split('/'); return `https://${dueno}.github.io/${repo}`; })();
  return html.replaceAll('content="./og-gantry.png"', `content="${base}/og-gantry.png"`);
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
