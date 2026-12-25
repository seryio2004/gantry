// Las 30 opciones reales, en minutos (X) y otra medida (Y). Punto relleno: «lista». Hueco: «revisar».
import { es, porFotograma } from './lienzo.js';

const NS = 'http://www.w3.org/2000/svg';
function el(nombre, attrs, texto) {
  const n = document.createElementNS(NS, nombre);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (texto !== undefined) n.textContent = texto;
  return n;
}
const redondo = (v, paso, fn) => fn(v / paso) * paso;

export function crearNube(caja, opciones, { campo, paso, decimales = 0, titulo, unidad = '', desdeCero = false, onElegir }) {
  const svg = el('svg', { 'aria-hidden': 'true', class: 'nube' });
  caja.append(svg);
  let elegido = 1;
  const min = o => o.segundos / 60;
  const xs = opciones.map(min);
  const ys = opciones.map(o => o[campo]);
  const [x0, x1] = [redondo(Math.min(...xs), 30, Math.floor), redondo(Math.max(...xs), 30, Math.ceil)];
  const [y0, y1] = [desdeCero ? 0 : redondo(Math.min(...ys), paso, Math.floor), redondo(Math.max(...ys), paso, Math.ceil)];
  let puntos = [];

  function pintar() {
    const w = caja.clientWidth;
    const h = caja.clientHeight;
    if (!w || !h) return;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const estrecho = w < 520;
    const [izq, der, arr, aba] = estrecho ? [40, 18, 64, 44] : [60, 36, 78, 58];
    const sx = v => izq + ((v - x0) / (x1 - x0)) * (w - izq - der);
    const sy = v => arr + (1 - (v - y0) / (y1 - y0)) * (h - arr - aba);
    const n = [];
    for (let v = y0; v <= y1 + 1e-6; v += paso) {
      n.push(el('line', { x1: izq, x2: w - der, y1: sy(v), y2: sy(v), class: v === y0 ? 'eje' : 'reja' }));
      n.push(el('text', { x: izq - 10, y: sy(v) + 4, class: 'fin' }, es(v, decimales)));
    }
    for (let v = x0; v <= x1; v += 30) {
      n.push(el('line', { x1: sx(v), x2: sx(v), y1: h - aba, y2: h - aba + 5, class: 'eje' }));
      n.push(el('text', { x: sx(v), y: h - aba + 19, class: 'medio' }, String(v)));
    }
    n.push(el('text', { x: izq, y: arr - 14 }, titulo));
    n.push(el('text', { x: w - der, y: h - 8, class: 'fin' }, 'minutos de impresión'));

    puntos = opciones.map(o => ({ o, x: sx(min(o)), y: sy(o[campo]) }));
    const p = puntos.find(q => q.o.id === elegido);
    const ref = puntos[0];
    // Guías hasta los ejes, y una línea hasta la primera opción, que es con la que se compara.
    n.push(el('path', { d: `M${izq} ${p.y}H${p.x}V${h - aba}`, class: 'guia' }));
    if (p !== ref) n.push(el('path', { d: `M${ref.x} ${ref.y}L${p.x} ${p.y}`, class: 'enlace' }));
    const r = estrecho ? 4.5 : 6;
    for (const q of puntos) if (q !== p) n.push(el('circle', { cx: q.x, cy: q.y, r, class: q.o.veredicto === 'lista' ? 'lista' : 'revisar' }));
    if (p !== ref) n.push(el('text', { x: ref.x, y: ref.y - r - 6, class: 'medio fuerte' }, '1'));
    n.push(el('circle', { cx: p.x, cy: p.y, r: r + 3, class: `elegido ${p.o.veredicto}` }));
    // El rótulo va donde quepa y tape menos puntos.
    const etiqueta = `${es(min(p.o), 0)} min · ${es(p.o[campo], 2)}${unidad}`;
    const ancho = etiqueta.length * 0.6 * parseFloat(getComputedStyle(svg).fontSize) + 13;
    const s = r + 10;
    const [ex, ey] = [[s, -11], [s, -33], [s, 11], [-s - ancho, -11], [-s - ancho, -33], [-s - ancho, 11], [-ancho / 2, -s - 22], [-ancho / 2, s]]
      .map(([dx, dy]) => [p.x + dx, p.y + dy])
      .map(([x, y], i) => {
        const fuera = x < izq || x + ancho > w - 4 || y < arr - 8 || y + 22 > h - aba;
        const tapa = puntos.filter(q => q !== p && q.x > x - r && q.x < x + ancho + r && q.y > y - r && q.y < y + 22 + r).length;
        return [x, y, (fuera ? 100 : 0) + tapa * 10 + i / 10];
      })
      .sort((a, b) => a[2] - b[2])[0];
    n.push(el('rect', { x: ex, y: ey, width: ancho, height: 22, rx: 2, class: 'ficha' }));
    n.push(el('text', { x: ex + 6, y: ey + 15, class: 'en-ficha' }, etiqueta));
    svg.replaceChildren(...n);
  }
  const redibujar = porFotograma(pintar);
  new ResizeObserver(redibujar).observe(caja);

  if (onElegir) {
    svg.style.cursor = 'pointer';
    svg.addEventListener('click', e => {
      const c = svg.getBoundingClientRect();
      const cerca = puntos.map(q => [Math.hypot(q.x - (e.clientX - c.left), q.y - (e.clientY - c.top)), q.o.id]).sort((a, b) => a[0] - b[0])[0];
      if (cerca && cerca[0] < 28) onElegir(cerca[1]);
    });
  }
  return { elegir(id) { elegido = id; pintar(); } };
}
