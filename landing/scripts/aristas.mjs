// Saca de tension.fea.gz las aristas vivas de la malla (ángulo entre caras > 30°), con su desplazamiento.
// Sirven para leer la forma sobre las bandas planas, que no llevan sombreado. Uso: node landing/scripts/aristas.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DATOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/datos');
const b = zlib.gunzipSync(fs.readFileSync(path.join(DATOS, 'tension.fea.gz')));
const nv = b.readUInt32LE(0);
const P = i => [0, 2, 4].map(k => b.readInt16LE(8 + i * 6 + k));
const D = i => [0, 2, 4].map(k => b.readInt16LE(8 + nv * 6 + i * 6 + k));

const aristas = new Map();
for (let t = 0; t < nv; t += 3) {
  const p = [P(t), P(t + 1), P(t + 2)];
  const u = p[1].map((v, k) => v - p[0][k]);
  const w = p[2].map((v, k) => v - p[0][k]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const l = Math.hypot(...n);
  if (!l) continue;
  n.forEach((v, k) => { n[k] = v / l; });
  for (let e = 0; e < 3; e++) {
    const f = (e + 1) % 3;
    const ka = p[e].join();
    const kb = p[f].join();
    if (ka === kb) continue;
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    const a = aristas.get(key);
    if (a) a.n.push(n);
    else aristas.set(key, { i: t + e, j: t + f, n: [n] });
  }
}

const COS = Math.cos(Math.PI / 6);
const vivas = [...aristas.values()].filter(a => a.n.length === 2 && a.n[0].reduce((s, v, k) => s + v * a.n[1][k], 0) < COS);
const out = Buffer.alloc(vivas.length * 24);
vivas.forEach((a, k) => [a.i, a.j].forEach((v, m) => [...P(v), ...D(v)].forEach((x, q) => out.writeInt16LE(x, k * 24 + m * 12 + q * 2))));
const gz = zlib.gzipSync(out, { level: 9 });
fs.writeFileSync(path.join(DATOS, 'tension.aristas.gz'), gz);
console.log(`tension.aristas.gz: ${gz.length} bytes, ${vivas.length} de ${aristas.size} aristas`);
