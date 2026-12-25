// Lectura de tension.fea.gz ya descomprimido. La usan el visor y la plantilla, para que la cifra del HTML y la del dibujo sean la misma.
// Cabecera: nº de vértices (uint32) y máximo en MPa (float32). Después: posiciones en centésimas de mm,
// desplazamientos en diezmilésimas de mm y tensiones en centésimas de MPa.
export function leerMalla(buf) {
  const nv = new DataView(buf).getUint32(0, true);
  const ps = new Int16Array(buf, 8, nv * 3);
  const ds = new Int16Array(buf, 8 + nv * 6, nv * 3);
  const ss = new Uint16Array(buf, 8 + nv * 12, nv);
  return { nv, pos: Float32Array.from(ps, v => v / 100), disp: Float32Array.from(ds, v => v / 10000), mpa: Float32Array.from(ss, v => v / 100), centesimas: ss };
}

// Vértice dibujado más cercano a un punto: su índice, a cuántos mm queda y los MPa que guarda.
export function verticeCercano(malla, punto) {
  const { nv, pos, centesimas } = malla instanceof ArrayBuffer ? leerMalla(malla) : malla;
  let i = 0;
  let dist = Infinity;
  for (let k = 0; k < nv; k++) {
    const d2 = (pos[k * 3] - punto[0]) ** 2 + (pos[k * 3 + 1] - punto[1]) ** 2 + (pos[k * 3 + 2] - punto[2]) ** 2;
    if (d2 < dist) { dist = d2; i = k; }
  }
  return { i, mm: Math.sqrt(dist), mpa: centesimas[i] / 100 };
}
