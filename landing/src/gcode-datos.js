// Lectura de los G-code reales exportados: 9 bytes por tramo (x0, y0, x1, y1 en centésimas de mm y el tipo).
import { leerGzip, unaVez } from './lienzo.js';

export const ARCHIVO = { sin_soportes: './datos/malo.gcode.gz', con_soportes: './datos/bueno.gcode.gz' };
export const PESO = { sin_soportes: '356 KB', con_soportes: '363 KB' };
export const VIAJE = 0;
export const SOPORTE = 7;

function parsear(buf, meta) {
  const dv = new DataView(buf);
  const n = meta.segmentos;
  const [x0, y0, x1, y1] = [0, 1, 2, 3].map(() => new Float32Array(n));
  const tipo = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    x0[i] = dv.getUint16(o, true) / 100;
    y0[i] = dv.getUint16(o + 2, true) / 100;
    x1[i] = dv.getUint16(o + 4, true) / 100;
    y1[i] = dv.getUint16(o + 6, true) / 100;
    tipo[i] = dv.getUint8(o + 8);
  }
  // Última capa con soportes: por encima, los que se ven son los de abajo.
  const ultimo = tipo.lastIndexOf(SOPORTE);
  const capaApoyo = ultimo < 0 ? 0 : meta.fin_capa.findIndex(f => f > ultimo) + 1;
  // Caja de la pieza, sin la línea de purga de la primera capa. Sale igual en los dos archivos.
  const caja = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = meta.fin_capa[0]; i < n; i++) {
    if (tipo[i] === VIAJE || tipo[i] === SOPORTE) continue;
    caja[0] = Math.min(caja[0], x0[i], x1[i]);
    caja[1] = Math.min(caja[1], y0[i], y1[i]);
    caja[2] = Math.max(caja[2], x0[i], x1[i]);
    caja[3] = Math.max(caja[3], y0[i], y1[i]);
  }
  return { x0, y0, x1, y1, tipo, caja, capaApoyo, fin: meta.fin_capa, alturas: meta.alturas };
}

const metas = {};
const leer = unaVez(async v => parsear(await leerGzip(ARCHIVO[v]), metas[v]));
export function leerGcode(variante, meta) {
  metas[variante] = meta;
  return leer(variante);
}

// Trozos de una capa que no tienen plástico de la pieza justo debajo. Sale de comparar las dos trayectorias,
// así que marca lo que el archivo imprime de verdad en el aire. Devuelve [x0, y0, x1, y1] por trozo.
export function sinApoyo(d, capa) {
  const CELDA = 0.4;
  const [bx, by] = [d.caja[0] - 2, d.caja[1] - 2];
  const nx = Math.ceil((d.caja[2] + 2 - bx) / CELDA);
  const ny = Math.ceil((d.caja[3] + 2 - by) / CELDA);
  const hay = new Uint8Array(nx * ny);
  const recorrer = (c, paso, fn) => {
    for (let i = c > 1 ? d.fin[c - 2] : 0; i < d.fin[c - 1]; i++) {
      if (d.tipo[i] === VIAJE || d.tipo[i] === SOPORTE) continue;
      const [dx, dy] = [d.x1[i] - d.x0[i], d.y1[i] - d.y0[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / paso));
      for (let k = 0; k < n; k++) fn(d.x0[i] + (dx * k) / n, d.y0[i] + (dy * k) / n, d.x0[i] + (dx * (k + 1)) / n, d.y0[i] + (dy * (k + 1)) / n);
    }
  };
  recorrer(capa - 1, 0.3, (x, y) => {
    const cx = Math.floor((x - bx) / CELDA);
    const cy = Math.floor((y - by) / CELDA);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) hay[(cy + b) * nx + cx + a] = 1;
  });
  const aire = [];
  const firme = [];
  recorrer(capa, 1, (a, b, c, e) => {
    const libre = !hay[Math.floor(((b + e) / 2 - by) / CELDA) * nx + Math.floor(((a + c) / 2 - bx) / CELDA)];
    (libre ? aire : firme).push([a, b, c, e]);
  });
  return { aire, firme };
}
