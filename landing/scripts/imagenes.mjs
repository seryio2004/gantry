// Genera las imágenes fijas con el mismo visor de la página: src/pieza-inicial.png (primer fotograma de la demo),
// public/og-gantry-2.png (tarjeta para compartir) y public/favicon.png y .ico (el SVG del icono de index.html).
// Hay que repetirlo si cambian la pieza, la cámara o los colores. X guarda la tarjeta por nombre: si cambia, súbele el número.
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
  execFile(chromium, ['--headless', '--no-sandbox', '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--default-background-color=00000000', `--user-data-dir=${perfil}`, `--force-device-scale-factor=${escala}`,
    `--window-size=${ancho},${alto}`, '--virtual-time-budget=8000', `--screenshot=${salida}`, `http://127.0.0.1:5189${url}`], err => {
    fs.rmSync(perfil, { recursive: true, force: true });
    if (err) no(err); else si();
  });
});
await captura('/scripts/pieza.html', path.join(RAIZ, 'src/pieza-inicial.png'), 520, 520, 2);
await captura('/scripts/tarjeta.html', path.join(RAIZ, 'public/og-gantry-2.png'), 1200, 630);

const png = path.join(RAIZ, 'public/favicon.png');
await captura('/scripts/icono.html', png, 192, 192);
// Un .ico admite un PNG dentro: cabecera, una entrada de 192 × 192 y el archivo tal cual.
const datos = fs.readFileSync(png);
const cabecera = Buffer.alloc(22);
[[1, 2], [1, 4], [1, 10], [32, 12]].forEach(([v, en]) => cabecera.writeUInt16LE(v, en));
cabecera.writeUInt8(192, 6);
cabecera.writeUInt8(192, 7);
cabecera.writeUInt32LE(datos.length, 14);
cabecera.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(RAIZ, 'public/favicon.ico'), Buffer.concat([cabecera, datos]));
await server.close();
