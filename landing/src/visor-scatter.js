// Los 30 laminados reales: tiempo frente a seguridad estimada.
// Cuadrado relleno: «lista». Hueco: «revisar». Naranja: la fila elegida.
import { ajustar, letra, porFotograma } from './lienzo.js';

export function crearVisorScatter(canvas, opciones, callbacks = {}) {
  const ctx = canvas.getContext('2d');
  let elegido = opciones[0].id;
  let encima = null;
  let puntos = [];

  const min = o => o.segundos / 60;
  const x0 = Math.floor(Math.min(...opciones.map(min)) / 20) * 20;
  const x1 = Math.ceil(Math.max(...opciones.map(min)) / 20) * 20;
  const y1 = Math.ceil(Math.max(...opciones.map(o => o.seguridad)));

  function pintar() {
    const t = ajustar(canvas);
    if (!t) return;
    const { w, h, dpr } = t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    const izq = 36;
    const arr = 30;
    const pw = w - izq - 24;
    const ph = h - arr - 48;
    const sx = m => izq + ((m - x0) / (x1 - x0)) * pw;
    const sy = s => arr + ph - (s / y1) * ph;

    ctx.font = letra();
    ctx.fillStyle = '#BEBEBE';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('factor de seguridad estimado', 8, 4);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('minutos de impresión', w - 24, h - 4);

    ctx.textBaseline = 'middle';
    for (let v = 0; v <= y1; v++) {
      const y = Math.round(sy(v));
      ctx.fillStyle = v ? '#3A3A3A' : '#BEBEBE';
      ctx.fillRect(izq, y, pw, 1);
      ctx.fillStyle = '#BEBEBE';
      ctx.fillText(String(v), izq - 10, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const cada = pw < 420 ? 40 : 20;
    for (let v = x0; v <= x1; v += cada) {
      const x = Math.round(sx(v));
      ctx.fillStyle = '#BEBEBE';
      ctx.fillRect(x, arr + ph, 1, 5);
      ctx.fillText(String(v), x, arr + ph + 8);
    }

    puntos = opciones.map(o => ({ o, x: Math.round(sx(min(o))), y: Math.round(sy(o.seguridad)) }));
    const marca = (p, color, lado) => {
      const e = p.x - (lado >> 1);
      const a = p.y - (lado >> 1);
      ctx.fillStyle = color;
      ctx.fillRect(e, a, lado, lado);
      if (p.o.veredicto !== 'lista') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(e + 2, a + 2, lado - 4, lado - 4);
      }
    };
    for (const p of puntos) if (p.o.id !== elegido) marca(p, p.o.id === encima ? '#FFFFFF' : '#BEBEBE', 9);

    const p = puntos.find(q => q.o.id === elegido);
    ctx.fillStyle = '#FF4500';
    ctx.fillRect(izq, p.y, p.x - izq, 1);
    ctx.fillRect(p.x, p.y, 1, arr + ph - p.y);
    marca(p, '#FF4500', 13);
  }

  const redibujar = porFotograma(pintar);

  function cercano(e, radio) {
    const r = canvas.getBoundingClientRect();
    let mejor = null;
    let dist = radio;
    for (const p of puntos) {
      const d = Math.hypot(p.x - (e.clientX - r.left), p.y - (e.clientY - r.top));
      if (d < dist) { dist = d; mejor = p.o; }
    }
    return mejor;
  }

  function apuntar(id) {
    if (id === encima) return;
    encima = id;
    canvas.style.cursor = id ? 'pointer' : '';
    callbacks.onHover?.(id);
    redibujar();
  }
  canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') apuntar(cercano(e, 16)?.id ?? null); });
  canvas.addEventListener('pointerleave', () => apuntar(null));
  canvas.addEventListener('click', e => {
    const o = cercano(e, 28);
    if (o) callbacks.onSelect?.(o.id);
  });

  const ro = new ResizeObserver(redibujar);
  ro.observe(canvas);

  return {
    setSelected(id) { elegido = id; redibujar(); },
    redraw: redibujar,
    destroy: () => ro.disconnect(),
  };
}
