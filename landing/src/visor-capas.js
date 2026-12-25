// La escuadra tumbada en la cama, capa a capa hasta la 49, dibujada con las trayectorias reales de los dos G-code.
// Siempre el mismo encuadre: al poner los apoyos solo aparece lo que hay debajo.
import { ajustar, porFotograma, GRIS, NARANJA, PAPEL, REJA } from './lienzo.js';
import { leerGcode, sinApoyo, SOPORTE, VIAJE } from './gcode-datos.js';

const AZ = (58 * Math.PI) / 180;
const EL = (33 * Math.PI) / 180;
const MARGEN = 5;

export function crearVisorCapas(canvas, gcode, { capa = 49, onAncla } = {}) {
  const ctx = canvas.getContext('2d');
  let variante = 'sin_soportes';
  let visible = false;
  const datos = {};
  const imagenes = {};
  let aire = null;

  const px = (x, y) => -Math.sin(AZ) * x + Math.cos(AZ) * y;
  const py = (x, y, z) => (Math.cos(AZ) * x + Math.sin(AZ) * y) * Math.sin(EL) - z * Math.cos(EL);

  // Encuadra la pieza, no la cama: la esquina vacía de la L no gasta sitio.
  let marco = null;
  function encuadre(w, h, caja) {
    const c = [caja[0] - MARGEN, caja[1] - MARGEN, caja[2] + MARGEN, caja[3] + MARGEN];
    marco ??= [...aire.aire, ...aire.firme].reduce((m, [x, y]) => [Math.min(m[0], px(x, y)), Math.max(m[1], px(x, y)), Math.min(m[2], py(x, y, 10)), Math.max(m[3], py(x, y, 0))], [Infinity, -Infinity, Infinity, -Infinity]);
    const [ax, bx, ay, by] = marco;
    // Arriba queda sitio para el rótulo y la llamada; abajo, para la leyenda.
    const estrecho = w < 520;
    const [arr, aba, lado] = estrecho ? [82, 40, 18] : [104, 60, 40];
    const e = Math.min((w - lado * 2) / (bx - ax), (h - arr - aba) / (by - ay));
    const ox = (w - (bx - ax) * e) / 2 - ax * e;
    const oy = arr + (h - arr - aba - (by - ay) * e) / 2 - ay * e;
    return { e, c, p: (x, y, z) => [ox + px(x, y) * e, oy + py(x, y, z) * e] };
  }

  function componer(v, { w, h, dpr }) {
    const d = datos[v];
    const lienzo = document.createElement('canvas');
    lienzo.width = canvas.width;
    lienzo.height = canvas.height;
    const g = lienzo.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round';
    const { e, c, p } = encuadre(w, h, d.caja);

    // La cama, con una retícula de 10 mm: da la referencia para ver qué flota.
    g.strokeStyle = REJA;
    g.lineWidth = 1;
    g.beginPath();
    const raya = (a, b) => { g.moveTo(...p(...a, 0)); g.lineTo(...p(...b, 0)); };
    for (let i = 0; i <= 10; i++) {
      const x = c[0] + ((c[2] - c[0]) * i) / 10;
      const y = c[1] + ((c[3] - c[1]) * i) / 10;
      raya([x, c[1]], [x, c[3]]);
      raya([c[0], y], [c[2], y]);
    }
    g.stroke();

    const trazar = (lista, color, ancho) => {
      g.strokeStyle = color;
      g.lineWidth = ancho;
      g.beginPath();
      let n = 0;
      for (const [x0, y0, x1, y1, z] of lista) {
        g.moveTo(...p(x0, y0, z));
        g.lineTo(...p(x1, y1, z));
        // Por tandas: un solo trazo con miles de tramos tarda bastante más.
        if (++n % 256 === 0) { g.stroke(); g.beginPath(); }
      }
      g.stroke();
    };
    const tramos = (n, soporte) => {
      const salida = [];
      for (let i = n > 1 ? d.fin[n - 2] : 0; i < d.fin[n - 1]; i++) {
        const t = d.tipo[i];
        if (t === VIAJE || (t === SOPORTE) !== soporte) continue;
        // La línea de purga de la primera capa cae lejos de la pieza.
        if (d.x0[i] < c[0] || d.x0[i] > c[2] || d.y0[i] < c[1] || d.y0[i] > c[3]) continue;
        salida.push([d.x0[i], d.y0[i], d.x1[i], d.y1[i], d.alturas[n - 1]]);
      }
      return salida;
    };
    for (let n = 1; n < capa; n++) {
      // Dos tonos alternos: se leen las capas en los costados.
      trazar(tramos(n, false), n % 4 < 2 ? '#6F695E' : '#837C6F', Math.max(1, e * 0.42));
      trazar(tramos(n, true), n % 4 < 2 ? PAPEL : GRIS, Math.max(1, e * 0.32));
    }
    const z = d.alturas[capa - 1];
    trazar(aire.firme.map(t => [...t, z]), '#A39B8C', Math.max(1, e * 0.42));
    trazar(aire.aire.map(t => [...t, z]), NARANJA, Math.max(0.9, e * 0.22));
    return lienzo;
  }

  function pintar() {
    const t = ajustar(canvas);
    if (!t || !visible) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!datos[variante] || !aire) return;
    const clave = `${variante}|${canvas.width}x${canvas.height}`;
    if (imagenes[variante]?.clave !== clave) imagenes[variante] = { clave, lienzo: componer(variante, t) };
    ctx.drawImage(imagenes[variante].lienzo, 0, 0);
    // La llamada señala el centro del tramo que queda en el aire.
    const { p } = encuadre(t.w, t.h, datos[variante].caja);
    const n = aire.aire.length;
    const [sx, sy] = aire.aire.reduce(([a, b], s) => [a + (s[0] + s[2]) / 2, b + (s[1] + s[3]) / 2], [0, 0]);
    const [x, y] = p(sx / n, sy / n, datos[variante].alturas[capa - 1]);
    onAncla?.({ x, y, w: t.w, h: t.h });
  }
  const redibujar = porFotograma(pintar);
  new ResizeObserver(redibujar).observe(canvas);

  async function cargar(v) {
    datos[v] ??= await leerGcode(v, gcode[v]);
    // La trayectoria de la capa es idéntica en los dos archivos: basta calcularlo una vez.
    aire ??= sinApoyo(datos[v], capa);
  }

  return {
    async ver(v) {
      visible = true;
      variante = v;
      await cargar(v);
      pintar();
    },
    // El otro archivo, en segundo plano, para que el cambio sea inmediato.
    precargar: () => Promise.allSettled(Object.keys(gcode).filter(k => gcode[k].segmentos).map(cargar)),
    ocultar() { visible = false; },
    getState: () => ({ variante, capa }),
  };
}
