// Página de vuelo: trayectoria en 3D, estabilidad y actuaciones de un avión guardado.
import './style.css';
import './impresion.css';
import './vuelo.css';
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { h, es, pedir, enviar } from './casos.js';
import { crearCamara } from './camara.js';

const $ = id => document.getElementById(id), id = new URLSearchParams(location.search).get('id'), RAD = Math.PI / 180;
const toast = m => { $('toast').textContent = m; $('toast').classList.add('visible'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('visible'), 4000); };
const color = nombre => { const n = document.createElement('i'); n.style.color = `var(--${nombre})`; document.body.append(n); const c = getComputedStyle(n).color; n.remove(); return new THREE.Color(c); };
const ir = v => { location.href = `vuelo.html?id=${v.id}`; };
const lanzar = (boton, f) => async () => { boton.disabled = true; const antes = boton.textContent; boton.textContent = 'Calculando…'; try { ir(await f()); } catch (e) { toast(e.message); boton.disabled = false; boton.textContent = antes; } };

// Lo grave impide volar; lo dudoso se vigila; el resto solo informa.
const AVISOS = {
  unstable: ['mal', a => `Inestable en cabeceo: el centro de gravedad está ${es(-a.margin * 100)} % de la cuerda por detrás del punto neutro. Adelanta la batería.`],
  yaw_unstable: ['mal', () => 'La deriva es pequeña: el avión no recupera la guiñada.'],
  no_trim: ['mal', a => `No consigue volar nivelado a ${es(a.speed)} m/s con el recorrido que tienen los mandos.`],
  no_thrust: ['mal', () => 'Al motor le falta empuje para mantener la altura a esta velocidad.'],
  diverged: ['mal', a => `Pierde el control a los ${es(a.time)} s.`],
  low_margin: ['pend', a => `Margen estático de solo ${es(a.margin * 100)} %: muy nervioso en cabeceo.`],
  high_margin: ['pend', () => 'Pesa mucho de morro: es estable, pero costará levantarlo.'],
  no_dihedral_effect: ['pend', () => 'Sin efecto diedro: no se endereza solo y el timón no lo inclina.'],
  trim_travel: ['pend', a => `Volar nivelado gasta ${es(Math.abs(a.pitch))}° de profundidad. Queda poco mando.`],
  solver_gap: ['pend', a => `Los dos métodos discrepan en el punto neutro un ${es(a.gap * 100)} % de la cuerda. Deja más margen.`],
  near_stall: ['pend', a => `Sale casi en pérdida, que está en ${es(a.stall)} m/s.`],
  ground: ['pend', a => `Toca el suelo a los ${es(a.time)} s, bajando a ${es(a.sink)} m/s.`],
  stall: ['pend', a => `Entra en pérdida a los ${es(a.first)} s, durante ${es(a.seconds, 2)} s. Lo que sigue es orientativo.`],
  speed_range: ['', a => `La velocidad va de ${es(a.slowest)} a ${es(a.fastest)} m/s y se aleja de la que usa el cálculo.`],
  low_reynolds: ['', a => `Reynolds bajo (${es(a.reynolds, 0)}): la pérdida y la resistencia reales pueden variar bastante.`],
};

// ——— Lista ———
async function lista() {
  const vuelos = await pedir('api/vuelos'), caja = h('textarea', { spellcheck: 'false', 'aria-label': 'Avión en JSON', placeholder: '{ "name": "…", "surfaces": […], "masses": […] }' });
  const ejemplo = h('button', { class: 'boton principal' }, 'Volar el avión de ejemplo'), propio = h('button', { class: 'boton' }, 'Analizar este avión');
  ejemplo.onclick = lanzar(ejemplo, async () => enviar('api/vuelos', { avion: await pedir('api/avion-ejemplo'), condiciones: { seconds: 25, hold: { heading_deg: 90 } } }));
  propio.onclick = lanzar(propio, async () => { let a; try { a = JSON.parse(caja.value); } catch { throw new Error('Ese JSON no es válido.'); } return enviar('api/vuelos', { avion: a.aircraft ?? a, condiciones: { hold: {} } }); });
  $('lista').hidden = false;
  $('lista').replaceChildren(h('h1', {}, 'Vuelo'), h('p', { class: 'ayuda' }, 'Comprueba si un avión de ala fija es estable, a qué velocidad vuela y cómo responde antes de construirlo.'),
    h('div', { class: 'vue-acciones' }, ejemplo), h('details', { class: 'vue-json' }, h('summary', {}, 'Usar mi avión'), h('p', { class: 'ayuda' }, 'Pega sus superficies, masas y motor en JSON, con los mismos ejes que el STL. ', h('a', { href: '/engineering.md' }, 'Ver el formato')), caja, propio),
    h('section', { class: 'vue-lista' }, vuelos.length ? h('ul', {}, vuelos.map(v => h('li', {}, h('a', { href: `vuelo.html?id=${v.id}` }, h('strong', {}, v.nombre), h('span', { class: 'dato' }, new Date(v.creado).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })),
      h('span', { class: 'dato' }, `${es(v.masa_g, 0)} g · pérdida a ${es(v.perdida_m_s)} m/s · margen ${es(v.margen)} %`), h('span', { class: 'dato' }, v.segundos ? `${es(v.segundos, 0)} s de vuelo` : 'Solo análisis'))))) : h('p', { class: 'vacio' }, 'Todavía no hay vuelos guardados.')));
}

// ——— Gráficas: una medida por gráfica, con cursor ———
function grafica({ titulo, unidad, x, series, tope, cero, decimales = 1, unidadX, alElegir }) {
  const W = 340, H = 118, iz = 34, de = 6, ar = 8, ab = 18, todos = series.flatMap(s => s.y).filter(v => v !== null); if (tope) todos.push(tope.y); if (cero) todos.push(0);
  let lo = Math.min(...todos), hi = Math.max(...todos); const holgura = Math.max((hi - lo) * .08, 10 ** -decimales * 2); lo = cero && lo >= 0 ? 0 : lo - holgura; hi += holgura;
  const x0 = x[0], x1 = x.at(-1), px = v => iz + (v - x0) / (x1 - x0 || 1) * (W - iz - de), py = v => ar + (hi - v) / (hi - lo) * (H - ar - ab);
  const svg = (t, p, ...k) => { const n = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [a, v] of Object.entries(p)) n.setAttribute(a, v); n.append(...k); return n; };
  const paso = (() => { const b = (hi - lo) / 3, m = 10 ** Math.floor(Math.log10(b)); return [1, 2, 5, 10].map(k => k * m).find(k => k >= b); })(), marcas = []; for (let v = Math.ceil(lo / paso) * paso; v <= hi; v += paso) marcas.push(Math.abs(v) < paso / 1e6 ? 0 : v);
  const linea = y => y.map((v, i) => v === null ? '' : `${i && y[i - 1] !== null ? 'L' : 'M'}${px(x[i]).toFixed(1)} ${py(v).toFixed(1)}`).join('');
  const cursor = svg('g', { visibility: 'hidden' }, svg('line', { class: 'cursor', y1: ar, y2: H - ab })), puntos = series.map((s, k) => svg('circle', { class: `punto${k ? ' otro' : ''}`, r: 4 })); cursor.append(...puntos);
  const dibujo = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${titulo}, de ${es(Math.min(...todos), decimales)} a ${es(Math.max(...todos), decimales)} ${unidad}` },
    ...marcas.flatMap(v => [svg('line', { class: 'eje', x1: iz, x2: W - de, y1: py(v), y2: py(v) }), svg('text', { x: iz - 6, y: py(v) + 4, 'text-anchor': 'end' }, es(v, paso < 1 ? 1 + (paso < .1) : 0))]),
    ...[x0, x1].map((v, i) => svg('text', { x: px(v), y: H - 3, 'text-anchor': i ? 'end' : 'start' }, `${es(v, 1)}${unidadX === '°' ? '' : ' '}${unidadX}`)),
    ...tope ? [svg('line', { class: 'tope', x1: iz, x2: W - de, y1: py(tope.y), y2: py(tope.y) }), svg('text', { x: W - de, y: py(tope.y) - 4, 'text-anchor': 'end' }, tope.texto)] : [],
    ...series.map((s, k) => svg('path', { class: `linea${k ? ' otra' : ''}`, d: linea(s.y) })),
    ...series.length > 1 ? series.map(s => { const i = Math.round(x.length * .3); return svg('text', { x: px(x[i]), y: py(s.y[i]) + (s.abajo ? 15 : -7) }, s.nombre); }) : [], cursor);
  const lectura = h('span', {}); let fijo = null;
  const poner = i => { if (i === null) { cursor.setAttribute('visibility', 'hidden'); lectura.textContent = unidad; return; }
    const cx = px(x[i]); cursor.setAttribute('visibility', 'visible'); cursor.firstChild.setAttribute('x1', cx); cursor.firstChild.setAttribute('x2', cx);
    series.forEach((s, k) => { puntos[k].setAttribute('visibility', s.y[i] === null ? 'hidden' : 'inherit'); if (s.y[i] !== null) { puntos[k].setAttribute('cx', cx); puntos[k].setAttribute('cy', py(s.y[i])); } });
    lectura.textContent = `${series.map(s => s.y[i] === null ? '—' : es(s.y[i], decimales)).join(' / ')}${unidad === '°' ? '' : ' '}${unidad} · ${es(x[i], 1)}${unidadX === '°' ? '' : ' '}${unidadX}`; };
  const cual = e => { const r = dibujo.getBoundingClientRect(), v = x0 + ((e.clientX - r.left) / r.width * W - iz) / (W - iz - de) * (x1 - x0); let m = 0; x.forEach((q, i) => { if (Math.abs(q - v) < Math.abs(x[m] - v)) m = i; }); return m; };
  dibujo.addEventListener('pointermove', e => poner(cual(e))); dibujo.addEventListener('pointerleave', () => poner(fijo)); if (alElegir) { dibujo.style.cursor = 'pointer'; dibujo.addEventListener('click', e => alElegir(cual(e))); } poner(null);
  return { nodo: h('figure', { class: 'vue-graf' }, h('figcaption', {}, h('span', {}, titulo), lectura), dibujo), fijar(i) { fijo = i; if (!dibujo.matches(':hover')) poner(i); } };
}

// ——— Ficha ———
const MODOS = { short_period: 'Cabeceo rápido', phugoid: 'Fugoide', dutch_roll: 'Balanceo holandés', roll_subsidence: 'Alabeo', spiral: 'Espiral' };
const VIENTOS = [['0', 'Norte'], ['45', 'Noreste'], ['90', 'Este'], ['135', 'Sureste'], ['180', 'Sur'], ['225', 'Suroeste'], ['270', 'Oeste'], ['315', 'Noroeste']];
function formulario(v) {
  const c = v.condiciones ?? {}, viento = Math.hypot(...(c.wind_m_s ?? [0, 0]).slice(0, 2)), de = viento ? ((Math.atan2(-c.wind_m_s[1], -c.wind_m_s[0]) / RAD + 360) % 360) : 0;
  const elige = (o, val) => h('select', {}, o.map(([k, t]) => h('option', { value: k, selected: k === val }, t))), num = (val, min, max, step = 'any') => h('input', { type: 'number', value: val, min, max, step, required: true });
  const salida = elige([['aire', 'Ya en vuelo'], ['mano', 'Lanzado a mano']], c.launch_speed_m_s ? 'mano' : 'aire');
  const piloto = elige([['rumbo', 'Mantiene altura y rumbo'], ['giro', 'Gira a 90° y sube 10 m'], ['planeo', 'Planea sin motor'], ['nada', 'Ninguno: mandos fijos']], !v.condiciones ? 'rumbo' : !c.hold ? 'nada' : c.hold.throttle === 0 ? 'planeo' : c.hold.heading_deg === 90 ? 'giro' : 'rumbo');
  const altura = num(c.launch_speed_m_s ? 30 : c.height_m ?? 30, 2, 500), seg = num(c.seconds ?? 20, 1, 120), vien = num(+viento.toFixed(1), 0, 20), desde = elige(VIENTOS, String(Math.round(de / 45) % 8 * 45)), turb = num(c.turbulence_m_s ?? 0, 0, 20);
  const boton = h('button', { class: 'boton principal ancho entero' }, 'Volar así'), campo = (t, n, clase) => h('label', { class: clase }, t, n);
  const f = h('form', { class: 'vue-form' }, campo('Salida', salida), campo('Altura, m', altura), campo('Piloto automático', piloto, 'entero'), campo('Viento, m/s', vien), campo('Viene del', desde), campo('Turbulencia, m/s', turb), campo('Duración, s', seg), boton);
  const mano = () => { altura.disabled = salida.value === 'mano'; }; salida.onchange = mano; mano();
  f.onsubmit = e => {
    e.preventDefault(); const h0 = salida.value === 'mano' ? 1.7 : +altura.value, d = +desde.value * RAD, alto = salida.value === 'mano' ? 20 : h0;
    const hold = { rumbo: { height_m: alto, heading_deg: 0 }, giro: { height_m: alto + 10, heading_deg: 90 }, planeo: { throttle: 0, heading_deg: 0, height_m: h0, gains: { altitude: 0 } } }[piloto.value];
    const datos = { seconds: +seg.value, height_m: h0, wind_m_s: [-Math.cos(d) * vien.value, -Math.sin(d) * vien.value, 0].map(x => +x.toFixed(3)), turbulence_m_s: +turb.value, ...hold && { hold }, ...salida.value === 'mano' && { launch_speed_m_s: +(v.aero.stall_speed_m_s * 1.05).toFixed(2), launch_pitch_deg: 8 } };
    lanzar(boton, () => enviar('api/vuelos', { nombre: v.nombre, desde: v.id, condiciones: datos }))();
  };
  return f;
}
function ficha(v, ver) {
  const { aero: a, vuelo: f } = v, s = a.stability, todos = [...a.warnings, ...f?.warnings ?? []].filter((x, i, l) => l.findIndex(y => y.code === x.code) === i).map(x => [AVISOS[x.code]?.[0] ?? '', AVISOS[x.code]?.[1](x) ?? x.text]);
  const mal = todos.some(x => x[0] === 'mal'), pend = todos.some(x => x[0] === 'pend'), dato = (k, x) => h('div', {}, h('dt', {}, k), h('dd', {}, x)), p = a.performance, vel = p.speeds, m = v.avion.motor;
  const modo = x => { const t = x.stable ? `se amortigua a la mitad en ${es(x.half_life_s, 2)} s` : `crece al doble en ${es(x.double_time_s, 1)} s`; return x.period_s ? `${es(x.period_s, 2)} s · ${t}` : t; };
  const graf = [];
  if (f) {
    const S = f.samples, t = S.map(x => x[0]), ir = i => ver.poner(t[i]);
    graf.push(['Altura', 'm', 3, {}], ['Velocidad del aire', 'm/s', 7, { tope: { y: a.stall_speed_m_s, texto: 'pérdida' } }], ['Ángulo de ataque', '°', 8, { tope: { y: a.polar.stall_alpha_deg, texto: 'pérdida' } }], ['Alabeo', '°', 4, {}]);
    for (const [i, [titulo, unidad, k, o]] of graf.entries()) graf[i] = grafica({ titulo, unidad, x: t, unidadX: 's', series: [{ y: S.map(x => x[k]) }], alElegir: ir, ...o });
  }
  const empuje = m && vel.length > 1 && grafica({ titulo: 'Empuje según la velocidad', unidad: 'N', unidadX: 'm/s', decimales: 2, cero: true, x: vel.map(x => x.speed_m_s), series: [{ nombre: 'necesario', y: vel.map(x => x.drag_n) }, { nombre: 'disponible', y: vel.map(x => Math.max(0, m.static_thrust_n * (1 - x.speed_m_s / m.pitch_speed_m_s))) }] });
  const polar = grafica({ titulo: 'Sustentación según el ángulo', unidad: 'CL', unidadX: '°', decimales: 2, x: a.polar.alpha_deg, series: [{ y: a.polar.CL }] });
  $('ficha').replaceChildren(...[
    h('section', {}, h('h1', {}, v.nombre), h('p', { class: `imp-veredicto ${mal ? 'mal' : pend ? 'pend' : 'bien'}` }, mal ? 'Así no vuela bien' : pend ? 'Vuela, con reparos' : 'Estable y compensado'),
      h('div', { class: 'imp-cifras' }, [[`${es(a.stall_speed_m_s)} m/s`, 'pérdida'], [`${es(s.static_margin_percent)} %`, 'margen estático'], [p.best_glide ? `${es(p.best_glide.ratio)} : 1` : '—', 'mejor planeo']].map(([x, y]) => h('div', {}, h('strong', {}, x), h('span', {}, y)))),
      todos.length > 0 && h('ul', { class: 'imp-problemas' }, todos.map(([c, t]) => h('li', { class: c }, t)))),
    h('section', {}, h('h2', {}, f ? 'Cambiar las condiciones' : 'Probarlo en vuelo'), formulario(v)),
    f && h('section', {}, h('h2', {}, 'Durante el vuelo'), graf.map(g => g.nodo)),
    h('section', {}, h('h2', {}, 'Actuaciones'), empuje && empuje.nodo, polar.nodo, h('dl', {}, dato('Crucero', `${es(a.speed_m_s)} m/s${m && a.trim.throttle !== null ? ` · ${es(a.trim.throttle * 100, 0)} % de empuje` : ''}`), p.fastest_level_m_s && dato('Máxima nivelado', `≈ ${es(p.fastest_level_m_s)} m/s`), p.max_climb_m_s !== null && dato('Mejor ascenso', `${es(p.max_climb_m_s)} m/s`), p.min_sink && dato('Descenso mínimo sin motor', `${es(p.min_sink.sink_m_s, 2)} m/s`)),
      h('details', {}, h('summary', {}, 'Tabla por velocidades'), h('table', { class: 'vue-tabla' }, h('thead', {}, h('tr', {}, ['m/s', 'Ángulo', 'Profundidad', 'Empuje', 'Planeo'].map(t => h('th', {}, t)))), h('tbody', {}, vel.map(x => h('tr', {}, [es(x.speed_m_s), `${es(x.alpha_deg)}°`, `${es(x.pitch_deg)}°`, `${es(x.drag_n, 2)} N`, es(x.lift_to_drag)].map(t => h('td', {}, t)))))))),
    h('section', {}, h('h2', {}, 'Equilibrio y estabilidad'), h('dl', {}, dato('Masa', `${es(a.mass.mass_g)} g · ${es(a.mass.wing_loading_g_dm2)} g/dm²`), dato('Centro de gravedad', `X ${es(a.mass.cg_mm[0])} mm · ${es(a.mass.cg_percent_chord)} % de cuerda`), dato('Punto neutro', `X ${es(s.neutral_point_mm)} mm`), dato('Punto neutro, segundo método', `X ${es(s.vortex_lattice.neutral_point_mm)} mm`)),
      h('details', {}, h('summary', {}, 'Cómo se mueve tras una perturbación'), h('dl', {}, Object.entries(s.modes).map(([k, x]) => dato(MODOS[k] ?? k, modo(x))))),
      h('details', {}, h('summary', {}, `${v.avion.masses.length} masas`), h('table', { class: 'vue-tabla' }, h('thead', {}, h('tr', {}, ['Pieza', 'g', 'X, mm'].map(t => h('th', {}, t)))), h('tbody', {}, v.avion.masses.map(x => h('tr', {}, h('td', {}, x.name ?? '—'), h('td', {}, es(x.mass_g)), h('td', {}, es(x.at[0], 0)))))))),
    h('section', {}, h('p', { class: 'ayuda' }, 'Es una estimación: no incluye el soplo ni el par de la hélice, la flexión ni las rendijas de los mandos. Comprueba el centro de gravedad y el empuje en el avión real.'), h('p', { class: 'ayuda' }, `Cálculo: ${a.engines.aerodynamics}${f ? ` · ${f.engines.flight}` : ''}`),
      h('button', { class: 'enlace', onclick: async () => { if (!confirm(`¿Borrar «${v.nombre}»?`)) return; try { await pedir(`api/vuelos/${v.id}`, { method: 'DELETE' }); location.href = 'vuelo.html'; } catch (x) { toast(x.message); } } }, 'Borrar'))].filter(Boolean));
  return i => graf.forEach(g => g.fijar(i));
}

// ——— Avión en 3D ———
function perfil(nombre = 'naca0008', n = 18) {
  const c = /^naca(\d)(\d)(\d\d)$/i.exec(nombre), m = c ? c[1] / 100 : .02, p = c ? c[2] / 10 : .4, g = c ? c[3] / 100 : .1, lista = [];
  const punto = (x, lado) => { const e = 5 * g * (.2969 * Math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4), y = !m || !p ? 0 : x < p ? m / p / p * (2 * p * x - x * x) : m / (1 - p) ** 2 * (1 - 2 * p + 2 * p * x - x * x); return [x, y + lado * e]; };
  for (let i = 0; i <= n; i++) lista.push(punto((1 + Math.cos(Math.PI * i / n)) / 2, 1)); for (let i = 1; i < n; i++) lista.push(punto((1 - Math.cos(Math.PI * i / n)) / 2, -1)); return lista;
}
function coser(anillos) {
  const pos = [], idx = [], n = anillos[0].length; for (const a of anillos) for (const p of a) pos.push(...p);
  for (let k = 0; k + 1 < anillos.length; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = k * n; idx.push(a + i, a + j, a + n + j, a + i, a + n + j, a + n + i); }
  for (const k of [0, anillos.length - 1]) for (let i = 1; i + 1 < n; i++) idx.push(k * n, k * n + i, k * n + i + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const r = g.toNonIndexed(); r.computeVertexNormals(); return r;
}
function dibujar(avion) {
  const g = new THREE.Group(), ala = new THREE.MeshStandardMaterial({ color: 0xe2703a, roughness: .7, side: THREE.DoubleSide }), cuerpo = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: .7, side: THREE.DoubleSide });
  for (const s of avion.surfaces) for (const lado of s.symmetric === false ? [1] : [1, -1]) {
    const anillos = s.sections.map((c, i) => {
      const a = s.sections[Math.max(0, i - 1)].at, b = s.sections[Math.min(s.sections.length - 1, i + 1)].at, l = Math.hypot(b[1] - a[1], b[2] - a[2]) || 1, ny = -(b[2] - a[2]) / l, nz = (b[1] - a[1]) / l, t = (c.twist ?? 0) * RAD;
      return perfil(c.airfoil).map(([x, z]) => { const X = (x * Math.cos(t) + z * Math.sin(t)) * c.chord, Z = (z * Math.cos(t) - x * Math.sin(t)) * c.chord; return [c.at[0] + X, lado * (c.at[1] + ny * Z), c.at[2] + nz * Z]; });
    }); g.add(new THREE.Mesh(coser(anillos), ala));
  }
  for (const b of avion.bodies ?? []) g.add(new THREE.Mesh(coser(b.map(c => Array.from({ length: 24 }, (_, i) => { const t = i / 24 * 2 * Math.PI, e = 2 / (c.shape ?? 2), f = v => Math.sign(v) * Math.abs(v) ** e; return [c.at[0], c.at[1] + f(Math.cos(t)) * c.width / 2, c.at[2] + f(Math.sin(t)) * c.height / 2]; }))), cuerpo));
  return g;
}
const nubeDe = o => new THREE.Box3().setFromObject(o);

function lienzo(v, alMover) {
  const caja = $('gl'), escena = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, .01, 5000); cam.up.set(0, 0, 1); let render, sucio = true, vista = '';
  try { render = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { $('carga').textContent = 'Activa WebGL para ver el vuelo.'; return { poner() {} }; }
  render.setPixelRatio(Math.min(devicePixelRatio, 2)); caja.append(render.domElement); const camara = crearCamara(cam, render.domElement, { tapado: () => $('mandos').hidden ? 0 : $('mandos').offsetHeight + 16 });
  escena.add(new THREE.HemisphereLight(0xffffff, 0x667077, 2.2)); const sol = new THREE.DirectionalLight(0xffffff, 2.4); sol.position.set(-1, 1.4, 2); escena.add(sol);
  // El avión lleva los ejes del STL (X atrás, Y derecha, Z arriba, mm). El mundo usa X norte, Y oeste, Z arriba, m.
  const nave = new THREE.Group(), dentro = new THREE.Group(), cg = v.aero.mass.cg_mm; nave.add(dentro); escena.add(nave); dentro.scale.setScalar(.001);
  const colocar = o => { o.position.set(-cg[0], -cg[1], -cg[2]); dentro.clear(); dentro.add(o); sucio = true; }; colocar(dibujar(v.avion));
  if (typeof v.avion.model === 'string' && /\.stl$/i.test(v.avion.model)) fetch(`archivos/${v.avion.model.split('/').map(encodeURIComponent).join('/')}`).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(b => { const g = new STLLoader().parse(b); g.computeVertexNormals(); colocar(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe2703a, roughness: .7, side: THREE.DoubleSide }))); }).catch(() => {});
  const talla = () => { const w = caja.clientWidth, a = caja.clientHeight; if (!w || !a) return; render.setSize(w, a); cam.aspect = w / a; cam.updateProjectionMatrix(); sucio = true; }; new ResizeObserver(talla).observe(caja); talla();
  const S = v.vuelo?.samples, giro = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI), envergadura = v.aero.geometry.span_mm / 1000; $('carga').textContent = '';
  let api = { poner() {} }, animar = () => {};
  if (!S) { nave.quaternion.copy(giro); camara.ver(nubeDe(nave), [1, 1.2, .8], { animar: false }); }
  else {
    const total = S.at(-1)[0], en = x => new THREE.Vector3(x[1], -x[2], x[3]), puntos = S.map(en), recorrido = new THREE.Box3().setFromPoints(puntos); recorrido.expandByPoint(new THREE.Vector3(puntos[0].x, puntos[0].y, 0));
    const centro = recorrido.getCenter(new THREE.Vector3()), radio = Math.max(60, recorrido.getSize(new THREE.Vector3()).length()), lado = Math.ceil(radio * 3 / 100) * 100, fondo = new THREE.Group();
    const rejilla = (paso, op) => { const g = new THREE.GridHelper(lado, lado / paso, color('suave'), color('suave')); g.rotation.x = Math.PI / 2; g.position.set(Math.round(centro.x / 10) * 10, Math.round(centro.y / 10) * 10, 0); g.material.transparent = true; g.material.opacity = op; g.material.depthWrite = false; fondo.add(g); }; rejilla(10, .22); escena.add(fondo);
    const colores = new Float32Array(S.length * 3), normal = color('acento'), perdida = color('mal'); S.forEach((x, i) => (x[8] > v.aero.polar.stall_alpha_deg || x[8] < -12 ? perdida : normal).toArray(colores, i * 3));
    const estela = new THREE.BufferGeometry().setFromPoints(puntos); estela.setAttribute('color', new THREE.BufferAttribute(colores, 3)); escena.add(new THREE.Line(estela, new THREE.LineBasicMaterial({ vertexColors: true })));
    const suelo = new THREE.Line(new THREE.BufferGeometry().setFromPoints(puntos.map(p => new THREE.Vector3(p.x, p.y, .02))), new THREE.LineBasicMaterial({ color: color('suave'), transparent: true, opacity: .7 })); escena.add(suelo);
    const cadaSeg = []; for (let t = 0, i = 0; t <= total; t += Math.max(1, Math.round(total / 25))) { while (i < S.length - 1 && S[i][0] < t) i++; cadaSeg.push(puntos[i], new THREE.Vector3(puntos[i].x, puntos[i].y, 0)); }
    escena.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cadaSeg), new THREE.LineBasicMaterial({ color: color('suave'), transparent: true, opacity: .35 })));
    let ahora = 0, corre = false, antes = 0, anterior = puntos[0].clone(); const q = new THREE.Quaternion(), eje = (x, y, z, g) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), g * RAD);
    const lecturas = [['Altura', 'm', 1], ['Velocidad', 'm/s', 1], ['Ataque', '°', 1], ['Alabeo', '°', 0]].map(([t, u]) => { const n = h('dd', {}), d = h('div', {}, h('dt', {}, t), n); return { d, n, u }; }); $('datos').replaceChildren(...lecturas.map(l => l.d)); $('datos').hidden = false; $('mandos').hidden = false;
    const poner = (t, escribe = true) => {
      ahora = Math.max(0, Math.min(total, t)); let a = 0, b = S.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (S[m][0] <= ahora) a = m; else b = m; }
      const A = S[a], B = S[b], k = Math.min(1, Math.max(0, (ahora - A[0]) / (B[0] - A[0] || 1))), mez = i => A[i] + (B[i] - A[i]) * k, rumbo = A[6] + ((B[6] - A[6] + 540) % 360 - 180) * k;
      nave.position.copy(puntos[a]).lerp(puntos[b], k); q.copy(eje(0, 0, 1, -rumbo)).multiply(eje(0, 1, 0, -mez(5))).multiply(eje(1, 0, 0, mez(4))).multiply(giro); nave.quaternion.copy(q);
      if ($('vista').value === 'seguir') camara.acompanar(nave.position.clone().sub(anterior)); anterior.copy(nave.position);
      [mez(3), mez(7), mez(8), mez(4)].forEach((x, i) => lecturas[i].n.replaceChildren(es(x, i === 3 ? 0 : 1), h('small', {}, lecturas[i].u === '°' ? '°' : ` ${lecturas[i].u}`))); lecturas[1].d.className = mez(7) < v.aero.stall_speed_m_s ? 'mal' : ''; lecturas[2].d.className = mez(8) > v.aero.polar.stall_alpha_deg ? 'mal' : '';
      $('donde').textContent = `${es(ahora, 1)} de ${es(total, 0)} s`; if (escribe) $('avance').value = Math.round(ahora / total * 1000); alMover()?.(k > .5 ? b : a); sucio = true;
    };
    const encuadrar = animado => { const todo = $('vista').value === 'todo'; nave.scale.setScalar(todo ? Math.max(1, radio / envergadura / 22) : 1); if (todo) camara.ver(recorrido, [-1, 1.1, .9], { animar: animado }); else { const r = envergadura * .8, c = new THREE.Box3().setFromCenterAndSize(nave.position, new THREE.Vector3(r * 2, r * 2, r)); const g = S[0][6] * RAD; camara.ver(c, [-Math.cos(g) - .5 * Math.sin(g), Math.sin(g) + .5 * Math.cos(g), .55], { animar: animado }); } sucio = true; };
    $('avance').oninput = e => { corre = false; $('play').textContent = 'Seguir'; poner(e.target.value / 1000 * total, false); }; $('vista').onchange = () => encuadrar(false);
    $('play').onclick = () => { if (corre) { corre = false; $('play').textContent = 'Seguir'; return; } if (ahora >= total) poner(0); corre = true; antes = performance.now(); $('play').textContent = 'Parar'; };
    animar = m => { if (corre) { poner(ahora + Math.min(.1, (m - antes) / 1000)); if (ahora >= total) { corre = false; $('play').textContent = 'Repetir'; } } antes = m; };
    api = { poner(t) { corre = false; $('play').textContent = 'Seguir'; poner(t); } }; nave.position.copy(puntos[0]); encuadrar(false); setTimeout(() => poner(0));
  }
  render.setAnimationLoop(m => { animar(m); camara.update(); const c = cam.matrixWorld.elements.join() + cam.projectionMatrix.elements[0]; if (sucio || c !== vista) { sucio = false; vista = c; render.render(escena, cam); } });
  return api;
}

async function trabajo() {
  $('trabajo').hidden = false; $('carga').textContent = 'Cargando el vuelo…'; const v = await pedir(`api/vuelos/${encodeURIComponent(id)}`); document.title = `${v.nombre} · Vuelo · Gantry`;
  let fijar; const ver = lienzo(v, () => fijar); fijar = ficha(v, ver); window.__listo = true;
}
(id ? trabajo() : lista()).catch(e => { $('carga').textContent = e.message; toast(e.message); });
