// Curva real del ensayo de rotura: fuerza (N) frente a desplazamiento en la carga (mm). La línea naranja es la carga del mando.
// Los pasos se unen en el orden del cálculo, aunque el desplazamiento retroceda entre algunos.
import { ajustar, es, letra, porFotograma } from './lienzo.js';

export function crearCurva(canvas, rotura) {
  const ctx = canvas.getContext('2d');
  let newtons = 0;
  const xMax = Math.ceil(Math.max(...rotura.curva.map(c => c[0])));
  const yMax = 1400;
  const pico = rotura.curva.reduce((a, c) => (c[1] > a[1] ? c : a));

  function pintar() {
    const t = ajustar(canvas);
    if (!t) return;
    const { w, h, dpr } = t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    const izq = 44;
    const arr = 22;
    const pw = w - izq - 8;
    const ph = h - arr - 20;
    const sx = v => izq + (v / xMax) * pw;
    const sy = v => arr + ph - (v / yMax) * ph;

    ctx.font = letra();
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('ensayo de rotura, newtons', 0, 2);

    ctx.fillStyle = '#BEBEBE';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [0, 500, 1000]) {
      const y = Math.round(sy(v));
      ctx.fillStyle = v ? '#3A3A3A' : '#BEBEBE';
      ctx.fillRect(izq, y, pw, 1);
      ctx.fillStyle = '#BEBEBE';
      ctx.fillText(es(v, 0), izq - 8, y);
    }
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText('0', izq, h);
    ctx.textAlign = 'right';
    ctx.fillText(String(xMax), w - 8, h);
    ctx.textAlign = 'center';
    ctx.fillText('desplazamiento en la carga (mm)', izq + pw / 2, h);

    // Antes de la primera grieta el cálculo es lineal: recta hasta el primer punto guardado.
    const [ini] = rotura.curva;
    ctx.strokeStyle = '#BEBEBE';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx(0), sy(0));
    ctx.lineTo(sx(ini[0]), sy(ini[1]));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    rotura.curva.forEach((c, i) => ctx[i ? 'lineTo' : 'moveTo'](sx(c[0]), sy(c[1])));
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(sx(pico[0]) - 3, sy(pico[1]) - 3, 7, 7);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${es(pico[1], 1)} N, unos ${es(pico[1] / 9.81, 0)} kg`, sx(pico[0]) + 10, sy(pico[1]));

    const y = Math.round(sy(newtons));
    ctx.fillStyle = '#FF4500';
    ctx.fillRect(izq, y, pw, 1);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`mando: ${es(newtons, 0)} N`, w - 8, y - 2);
  }

  const redibujar = porFotograma(pintar);
  new ResizeObserver(redibujar).observe(canvas);
  return { setNewtons(n) { newtons = n; redibujar(); }, redraw: redibujar };
}
