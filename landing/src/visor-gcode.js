// G-code real en planta (120 capas) y gráfico de segundos por capa, que es también el mando.
// Pardo: lo ya impreso. Marfil: soportes. Naranja: la capa elegida.
import { ajustar, es, letra, porFotograma, GRIS, NARANJA, PAPEL, TINTA } from './lienzo.js';
import { ARCHIVO, PESO, SOPORTE, VIAJE, leerGcode } from './gcode-datos.js';

export function crearVisorGcode(canvas, barCanvas, dossier, callbacks = {}) {
  const ctx = canvas.getContext('2d');
  const bctx = barCanvas.getContext('2d');
  const gmeta = dossier.gcode;
  const cache = {};
  // Lo ya impreso se acumula aquí y solo se rehace al bajar de capa o cambiar de archivo.
  const base = document.createElement('canvas');
  const cbase = base.getContext('2d');
  let baseClave = '';
  let baseHasta = 0;
  // Copias de esa acumulación cada pocas capas, para que ir hacia atrás no obligue a empezar de cero.
  const CADA = 12;
  let copias = [];

  let variante = 'sin_soportes';
  let capa = 49;
  let aislar = false;
  let arrastrando = false;

  const asegurar = async v => (cache[v] ??= await leerGcode(v, gmeta[v]));

  async function cargar(v) {
    if (cache[v]) return;
    callbacks.onLoading?.(`Leyendo capas, ${PESO[v]}`);
    try {
      await asegurar(v);
      if (v === variante) callbacks.onLoading?.(null);
    } catch (err) {
      if (v === variante) callbacks.onError?.(`No se ha podido leer el G-code (${err.message}).`, ARCHIVO[v]);
    }
  }

  function pintarBarras() {
    const t = ajustar(barCanvas);
    if (!t) return;
    const { w, h, dpr } = t;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.fillStyle = TINTA;
    bctx.fillRect(0, 0, w, h);

    const tiempos = gmeta[variante].tiempos_capa;
    const n = tiempos.length;
    const max = Math.max(...tiempos);
    const arriba = 20;
    const alto = h - arriba - 18;
    const paso = w / n;

    bctx.font = letra();
    bctx.fillStyle = PAPEL;
    bctx.textBaseline = 'top';
    bctx.textAlign = 'left';
    bctx.fillText('segundos por capa', 0, 2);
    bctx.textAlign = 'right';
    bctx.fillText(`capa ${capa}: ${es(tiempos[capa - 1], 1)} s`, w, 2);

    for (let i = 0; i < n; i++) {
      const bh = Math.max(1, Math.round((tiempos[i] / max) * alto));
      const x = Math.round(i * paso);
      bctx.fillStyle = i + 1 === capa ? NARANJA : GRIS;
      bctx.fillRect(x, arriba + alto - bh, Math.max(1, Math.round((i + 1) * paso) - x - 1), bh);
    }

    bctx.textBaseline = 'bottom';
    const rotulo = (c, alinear, x) => {
      bctx.fillStyle = c === capa ? NARANJA : GRIS;
      bctx.textAlign = alinear;
      bctx.fillText(String(c), x, h);
    };
    rotulo(1, 'left', 0);
    rotulo(n, 'right', w);
    const x = (capa - 0.5) * paso;
    if (x > 24 && x < w - 40) rotulo(capa, 'center', x);
  }

  function pintarCapa() {
    pintarBarras();
    const t = ajustar(canvas);
    if (!t) return;
    const { w, h, dpr } = t;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = TINTA;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const d = cache[variante];
    if (!d) return;

    const { x0, y0, x1, y1, tipo } = d;
    // Los soportes asoman unos milímetros por fuera de la pieza.
    const caja = d.caja.map((v, i) => v + (i < 2 ? -5 : 5));
    const fin = gmeta[variante].fin_capa;
    const margen = 34;
    const abajo = 22;
    const escala = Math.min((w - 16) / (caja[2] - caja[0]), (h - margen - abajo) / (caja[3] - caja[1]));
    const ox = (w - (caja[2] - caja[0]) * escala) / 2 - caja[0] * escala;
    const oy = margen + (h - margen - abajo + (caja[3] - caja[1]) * escala) / 2 + caja[1] * escala;

    const trazar = (c, desde, hasta, soporte, color, ancho) => {
      c.strokeStyle = color;
      c.lineWidth = ancho;
      c.beginPath();
      let n = 0;
      for (let i = desde; i < hasta; i++) {
        const k = tipo[i];
        if (k === VIAJE || (k === SOPORTE) !== soporte) continue;
        c.moveTo(ox + x0[i] * escala, oy - y0[i] * escala);
        c.lineTo(ox + x1[i] * escala, oy - y1[i] * escala);
        // Por tandas: un solo trazo con miles de tramos tarda bastante más.
        if (++n % 128 === 0) {
          c.stroke();
          c.beginPath();
        }
      }
      if (n % 128) c.stroke();
    };

    // 1. Lo impreso hasta la capa anterior, en orden: en cada punto se ve el último plástico.
    const clave = `${variante}|${aislar}|${canvas.width}x${canvas.height}`;
    if (clave !== baseClave) copias = [];
    if (clave !== baseClave || baseHasta > capa - 1) {
      base.width = canvas.width;
      base.height = canvas.height;
      baseClave = clave;
      const k = Math.min(Math.floor((capa - 1) / CADA), copias.length);
      if (k) cbase.drawImage(copias[k - 1], 0, 0);
      cbase.setTransform(dpr, 0, 0, dpr, 0, 0);
      baseHasta = k * CADA;
    }
    const grueso = Math.max(1, escala * 0.42);
    for (; baseHasta < capa - 1; baseHasta++) {
      const desde = baseHasta ? fin[baseHasta - 1] : 0;
      if (!aislar) trazar(cbase, desde, fin[baseHasta], false, '#6F695E', grueso);
      trazar(cbase, desde, fin[baseHasta], true, PAPEL, Math.max(1, escala * 0.3));
      if ((baseHasta + 1) % CADA === 0 && copias.length === (baseHasta + 1) / CADA - 1) {
        const c = document.createElement('canvas');
        c.width = base.width;
        c.height = base.height;
        c.getContext('2d').drawImage(base, 0, 0);
        copias.push(c);
      }
    }
    ctx.drawImage(base, 0, 0);

    // 2. La capa elegida, más fina que el cordón real: entre pasadas se ve si debajo hay plástico, soporte o nada.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const desde = capa > 1 ? fin[capa - 2] : 0;
    if (!aislar) trazar(ctx, desde, fin[capa - 1], false, NARANJA, Math.max(1, escala * 0.24));
    trazar(ctx, desde, fin[capa - 1], true, PAPEL, Math.max(1, escala * 0.3));

    // 3. Escala.
    const sx = 14;
    const sy = h - 8;
    ctx.fillStyle = GRIS;
    ctx.fillRect(sx, sy, 20 * escala, 1);
    ctx.fillRect(sx, sy - 4, 1, 5);
    ctx.fillRect(sx + 20 * escala, sy - 4, 1, 5);
    ctx.font = letra();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('20 mm', sx + 20 * escala + 8, sy + 2);
  }

  const redibujar = porFotograma(pintarCapa);

  function avisar() {
    const meta = gmeta[variante];
    callbacks.onUpdate?.({ variante, capa, aislar, capaApoyo: cache[variante]?.capaApoyo, totalCapas: meta.capas, z: meta.alturas[capa - 1], segundos: meta.tiempos_capa[capa - 1] });
    redibujar();
  }

  function setCapa(c) {
    capa = Math.max(1, Math.min(gmeta[variante].capas, Math.round(c) || 1));
    avisar();
  }

  async function setVariante(v) {
    variante = v === 'con_soportes' ? v : 'sin_soportes';
    if (variante === 'sin_soportes') aislar = false;
    avisar();
    await cargar(variante);
    callbacks.onLoading?.(cache[variante] ? null : undefined);
    avisar();
  }

  // Solo el archivo con soportes tiene algo que aislar.
  async function setAislarSoportes(si) {
    aislar = Boolean(si);
    if (aislar && variante !== 'con_soportes') await setVariante('con_soportes');
    else avisar();
  }

  const capaEn = e => {
    const r = barCanvas.getBoundingClientRect();
    return Math.floor(Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width)) * gmeta[variante].capas) + 1;
  };
  barCanvas.addEventListener('pointerdown', e => {
    if (e.button) return;
    arrastrando = true;
    barCanvas.setPointerCapture(e.pointerId);
    setCapa(capaEn(e));
  });
  barCanvas.addEventListener('pointermove', e => { if (arrastrando) setCapa(capaEn(e)); });
  for (const ev of ['pointerup', 'pointercancel']) barCanvas.addEventListener(ev, () => { arrastrando = false; });

  barCanvas.addEventListener('keydown', e => {
    const a = { ArrowRight: capa + 1, ArrowUp: capa + 1, ArrowLeft: capa - 1, ArrowDown: capa - 1, PageUp: capa + 10, PageDown: capa - 10, Home: 1, End: gmeta[variante].capas }[e.key];
    if (a === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    setCapa(a);
  });

  const ro = new ResizeObserver(redibujar);
  ro.observe(canvas);
  ro.observe(barCanvas);

  return {
    setVariante,
    setCapa,
    setAislarSoportes,
    // El otro archivo, en segundo plano, para que el cambio sea inmediato.
    precargar: () => Promise.allSettled(Object.keys(ARCHIVO).map(asegurar)),
    redraw: redibujar,
    getState: () => ({ variante, capa, aislarSoportes: aislar }),
    destroy: () => ro.disconnect(),
  };
}
