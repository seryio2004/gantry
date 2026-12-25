import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { rellenar } from './scripts/plantilla.mjs';

// Las redes sociales y los buscadores piden direcciones completas. En GitHub Actions, que define GITHUB_REPOSITORY, se usa
// el dominio de CNAME (o github.io); en local quedan relativas.
const DIRECCIONES = [
  ['<link rel="canonical" href="', ''],
  ['<meta property="og:url" content="', ''],
  ['<meta property="og:image" content="', 'og-gantry-2.png'],
  ['<meta name="twitter:image" content="', 'og-gantry-2.png'],
];
function direccionesCompletas(html) {
  if (!process.env.GITHUB_REPOSITORY) return html;
  const cname = path.resolve(__dirname, 'public/CNAME');
  const dominio = fs.existsSync(cname) ? fs.readFileSync(cname, 'utf8').trim() : '';
  const [dueno, repo] = process.env.GITHUB_REPOSITORY.split('/');
  const base = dominio ? `https://${dominio}/` : `https://${dueno}.github.io/${repo}/`;
  return DIRECCIONES.reduce((h, [antes, archivo]) => {
    if (!h.includes(`${antes}./${archivo}"`)) throw new Error(`index.html ya no contiene ${antes}./${archivo}"`);
    return h.replace(`${antes}./${archivo}"`, `${antes}${base}${archivo}"`);
  }, html);
}

export default defineConfig({
  base: './',
  plugins: [{
    name: 'expediente',
    transformIndexHtml: { order: 'pre', handler: html => direccionesCompletas(rellenar(html)) },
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
