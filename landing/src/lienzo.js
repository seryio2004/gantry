// Utilidades comunes: cifras en español, tamaño de los lienzos, descompresión y redibujado agrupado por fotograma.
export const TINTA = '#0C0B0A';
export const PAPEL = '#ECE7DB';
export const GRIS = '#B9B2A3';
export const REJA = '#2B2823';
export const NARANJA = '#FF4A12';

export const letra = (px = 12) => `500 ${px}px "JetBrains Mono", monospace`;
export const es = (v, d) => Number(v).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });

// Devuelve null si el lienzo está oculto: no hay nada que dibujar.
export function ajustar(canvas) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rw = Math.round(w * dpr);
  const rh = Math.round(h * dpr);
  if (canvas.width !== rw || canvas.height !== rh) {
    canvas.width = rw;
    canvas.height = rh;
  }
  return { w, h, dpr };
}

export async function leerGzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  // Algunos servidores mandan los .gz con Content-Encoding y el navegador ya los entrega abiertos.
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export function porFotograma(fn) {
  let pendiente = 0;
  return () => {
    if (!pendiente) pendiente = requestAnimationFrame(() => { pendiente = 0; fn(); });
  };
}

// Guarda la promesa por clave. Si falla se olvida, para poder reintentar.
export function unaVez(fn) {
  const hechas = new Map();
  return (...k) => {
    const clave = k.join('|');
    if (!hechas.has(clave)) hechas.set(clave, fn(...k).catch(err => { hechas.delete(clave); throw err; }));
    return hechas.get(clave);
  };
}

export const leerDossier = unaVez(async () => {
  const res = await fetch('./datos/dossier.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
});
