// Lee mallas STL/OBJ, las mide y dibuja su miniatura sin GPU ni dependencias.
import { deflateSync, crc32 } from 'node:zlib';

export function leerMalla(datos, nombre) {
  if (/\.obj$/i.test(nombre)) {
    const v = [], t = [];
    for (const linea of datos.toString().split('\n')) {
      const [tipo, ...c] = linea.trim().split(/\s+/);
      if (tipo === 'v') v.push(c.slice(0, 3).map(Number));
      if (tipo === 'f') {
        const i = c.map(x => { const n = parseInt(x, 10); return n < 0 ? v.length + n : n - 1; });
        for (let k = 2; k < i.length; k++) t.push(...v[i[0]], ...v[i[k - 1]], ...v[i[k]]);
      }
    }
    return Float32Array.from(t);
  }
  const n = datos.length >= 84 ? datos.readUInt32LE(80) : 0;
  if (n && datos.length >= 84 + n * 50) {
    const t = new Float32Array(n * 9);
    for (let i = 0, o = 96; i < n; i++, o += 50) for (let k = 0; k < 9; k++) t[i * 9 + k] = datos.readFloatLE(o + k * 4);
    return t;
  }
  return Float32Array.from([...datos.toString().matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap(m => [+m[1], +m[2], +m[3]]));
}

export function medir(t) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i++) { const k = i % 3; if (t[i] < min[k]) min[k] = t[i]; if (t[i] > max[k]) max[k] = t[i]; }
  return max.map((m, k) => Math.round((m - min[k]) * 10) / 10);
}

const unidad = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function miniatura(t, ancho = 400, alto = 300, color = [226, 112, 58], colores = null) {
  const S = 2, W = ancho * S, H = alto * S;
  const ojo = unidad([1, -1.5, 1.5]), der = unidad(cruz([0, 0, 1], ojo)), arr = cruz(ojo, der), luz = unidad([-.35, -.75, 1.3]);
  const p = new Float32Array(t.length);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    const x = p[i] = a * der[0] + b * der[1] + c * der[2], y = p[i + 1] = a * arr[0] + b * arr[1] + c * arr[2];
    p[i + 2] = a * ojo[0] + b * ojo[1] + c * ojo[2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const e = Math.min(W * .86 / (x1 - x0 || 1), H * .86 / (y1 - y0 || 1)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const fondo = new Float32Array(W * H).fill(-Infinity), tono = new Float32Array(W * H * 3), base = color?.map(c => c / 255);
  for (let i = 0; i < t.length; i += 9) {
    const n = unidad(cruz([t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]], [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]]));
    if (n[0] * ojo[0] + n[1] * ojo[1] + n[2] * ojo[2] <= 0) continue;
    const brillo = .42 + .68 * Math.max(0, n[0] * luz[0] + n[1] * luz[1] + n[2] * luz[2]);
    const X = k => (p[i + k * 3] - cx) * e + W / 2, Y = k => H / 2 - (p[i + k * 3 + 1] - cy) * e;
    const ax = X(0), ay = Y(0), bx = X(1), by = Y(1), dx = X(2), dy = Y(2), area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    if (!area) continue;
    const desde = Math.max(0, Math.floor(Math.min(ay, by, dy))), hasta = Math.min(H - 1, Math.ceil(Math.max(ay, by, dy)));
    const izq = Math.max(0, Math.floor(Math.min(ax, bx, dx))), dch = Math.min(W - 1, Math.ceil(Math.max(ax, bx, dx)));
    for (let y = desde; y <= hasta; y++) for (let x = izq; x <= dch; x++) {
      const u = ((bx - x) * (dy - y) - (by - y) * (dx - x)) / area, v = ((dx - x) * (ay - y) - (dy - y) * (ax - x)) / area, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const z = u * p[i + 2] + v * p[i + 5] + w * p[i + 8], o = y * W + x;
      if (z > fondo[o]) { fondo[o] = z; for (let c = 0; c < 3; c++) tono[o * 3 + c] = brillo * (colores ? u * colores[i + c] + v * colores[i + 3 + c] + w * colores[i + 6 + c] : base[c]); }
    }
  }
  // Cada píxel final promedia S×S muestras: bordes suaves y fondo transparente.
  const filas = Buffer.alloc((ancho * 4 + 1) * alto);
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {
    const suma = [0, 0, 0]; let n = 0;
    for (let j = 0; j < S; j++) for (let k = 0; k < S; k++) { const o = (y * S + j) * W + x * S + k; if (fondo[o] > -Infinity) { for (let c = 0; c < 3; c++) suma[c] += tono[o * 3 + c]; n++; } }
    if (!n) continue;
    const o = y * (ancho * 4 + 1) + 1 + x * 4;
    for (let c = 0; c < 3; c++) filas[o + c] = Math.min(255, 255 * suma[c] / n);
    filas[o + 3] = 255 * n / (S * S);
  }
  const trozo = (tipo, d) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length); b.write(tipo, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, d.length + 8)), d.length + 8); return b; };
  const cab = Buffer.alloc(13); cab.writeUInt32BE(ancho); cab.writeUInt32BE(alto, 4); cab[8] = 8; cab[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), trozo('IHDR', cab), trozo('IDAT', deflateSync(filas)), trozo('IEND', Buffer.alloc(0))]);
}
