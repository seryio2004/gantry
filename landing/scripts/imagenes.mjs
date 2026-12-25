// Genera las dos imágenes fijas con la misma cámara que el visor: src/pieza-inicial.png (primer fotograma de la demo)
// y public/og-gantry.png (tarjeta para compartir). Hay que repetirlo si cambian la pieza, la cámara o los colores.
// Uso: CHROMIUM=/ruta/a/chrome node landing/scripts/imagenes.mjs
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromium = process.env.CHROMIUM || 'chromium';
const server = await createServer({ root: RAIZ, configFile: false, logLevel: 'error', server: { port: 5189, host: '127.0.0.1' } });
await server.listen();
const captura = (url, salida, ancho, alto, escala = 1) => new Promise((si, no) => {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'gantry-'));
  execFile(chromium, ['--headless', '--no-sandbox', '--hide-scrollbars', '--enable-unsafe-swiftshader', `--user-data-dir=${perfil}`, `--force-device-scale-factor=${escala}`,
    `--window-size=${ancho},${alto}`, '--virtual-time-budget=8000', `--screenshot=${salida}`, `http://127.0.0.1:5189${url}`], err => {
    fs.rmSync(perfil, { recursive: true, force: true });
    if (err) no(err); else si();
  });
});
await captura('/scripts/pieza.html', path.join(RAIZ, 'src/pieza-inicial.png'), 520, 520, 2);
await captura('/scripts/tarjeta.html', path.join(RAIZ, 'public/og-gantry.png'), 1200, 630);
await server.close();
