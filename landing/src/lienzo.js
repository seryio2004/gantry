// Utilidades comunes de los lienzos: tamaño según la pantalla, descompresión y redibujado agrupado por fotograma.

export const letra = () => `${innerWidth >= 1900 ? 14 : 12}px Iosevka, monospace`;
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
