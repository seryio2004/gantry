// Página «Imprimir»: elegir pieza, buscar la mejor forma de hacerla y ver la impresión antes de gastar plástico.
import './style.css';
import './impresion.css';
import * as THREE from 'three';
import { h, es, pedir, enviar } from './casos.js';
import { crearCamara } from './camara.js';
import { leerCapas, crearCordones, crearCama, crearBoquilla, enTiempo, COLORES } from './gcode3d.js';

const $ = id => document.getElementById(id), q = new URLSearchParams(location.search);
const recordar = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const toast = m => { $('toast').textContent = m; $('toast').classList.add('visible'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('visible'), 3500); };
const duracion = s => { const m = Math.round(s / 60); return m < 1 ? `${Math.round(s)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const euros = v => `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const POSTURA = { z: 'Como está', '-z': 'Boca abajo', x: '+X arriba', '-x': '−X arriba', y: '+Y arriba', '-y': '−Y arriba' };
const VEREDICTO = { lista: ['bien', 'Lista para imprimir'], revisar: ['pend', 'Revisa los avisos'], fallara: ['mal', 'Fallaría'] }, TIPO = { laminar: 'Laminado', probar: 'Prueba de G-code', optimizar: 'Mejor forma' };
const url = o => `impresion.html?${new URLSearchParams(o)}`;

// ---------- Lista y formulario
async function lista() {
  $('lista').hidden = false; const [cat, hechos] = await Promise.all([pedir('api/catalogo'), pedir('api/impresiones')]), piezas = [], codigos = [];
  for (const p of cat.proyectos) for (const v of p.versiones) for (const [de, a] of [[v.modelos, piezas], [v.gcode, codigos]]) for (const m of de) if (a === codigos || /^(stl|obj)$/.test(m.ext)) a.push({ ruta: m.ruta, t: `${m.nombre} · ${p.nombre}, ${v.nombre}` });
  for (const v of cat.prototipos || []) for (const m of v.modelos) if (/^(stl|obj)$/.test(m.ext)) piezas.push({ ruta: m.ruta, t: `${m.nombre} · ${v.nombre}` });
  const pedida = q.get('pieza') || '';
  // Una cama o una pieza de archivo también puede llegar directamente desde el visor.
  let faltaPedida = false;
  if (pedida && !cat.piezas.some(p => p.ruta === pedida) && !piezas.some(p => p.ruta === pedida)) {
    const archivo = cat.proyectos.flatMap(p => [...p.archivo, ...p.versiones.flatMap(v => [...v.camas, ...v.archivo])])
      .find(a => a.ruta === pedida && /^(stl|obj)$/.test(a.ext));
    if (archivo) piezas.unshift({ ruta: pedida, t: archivo.nombre });
    else faltaPedida = true;
  }
  const opciones = (l, v) => l.map(([k, t]) => h('option', { value: k, selected: k === v }, t)), campo = (id, t, n) => h('div', {}, h('label', { class: 'field-label', for: id }, t), n);
  const recientes = cat.piezas.map(m => [m.ruta, [m.nombre, m.codigo].filter(Boolean).join(' · ')]);
  const sinPiezas = !recientes.length && !piezas.length;
  const pieza = h('select', { id: 'f-pieza', disabled: sinPiezas },
    (sinPiezas || faltaPedida) && h('option', { value: '', disabled: true, selected: true }, sinPiezas ? 'Sin piezas' : 'Pieza no disponible. Elige otra'),
    recientes.length > 0 && h('optgroup', { label: 'Piezas recientes' }, opciones(recientes, pedida)),
    piezas.length > 0 && h('optgroup', { label: 'Proyectos y prototipos' }, opciones(piezas.map(p => [p.ruta, p.t]), pedida)));
  const impresoras = h('datalist', { id: 'impresoras' }), gcode = h('select', { id: 'f-gcode' }, opciones(codigos.map(p => [p.ruta, p.t])));
  const maq = h('input', { id: 'f-maq', class: 'texto', list: 'impresoras', value: recordar('impresora') || 'Elegoo Neptune 4 Pro', autocomplete: 'off' }), boq = h('select', { id: 'f-boq' }, opciones([['0.4', '0,4 mm'], ['0.2', '0,2 mm'], ['0.6', '0,6 mm'], ['0.8', '0,8 mm']])), mat = h('select', { id: 'f-mat' }, opciones(['PLA', 'PETG', 'ABS', 'ASA', 'PA', 'PC', 'TPU'].map(x => [x, x])));
  const objetivo = h('select', { id: 'f-obj' }, opciones([['equilibrio', 'Un poco de todo'], ['coste', 'Que cueste poco'], ['resistencia', 'Que aguante'], ['velocidad', 'Que salga pronto'], ['acabado', 'Que quede bonita']]));
  const receta = h('select', { id: 'f-rec' }, opciones([['equilibrada', 'Equilibrada'], ['rapida', 'Rápida'], ['economica', 'Económica'], ['fuerte', 'Resistente'], ['fina', 'Buen acabado']]));
  const lanzar = d => async e => { const b = e.currentTarget; b.disabled = true; try { recordar('impresora', maq.value); location.href = url({ id: (await enviar('api/impresiones', d())).id }); } catch (x) { toast(x.message); b.disabled = false; } }, comun = () => ({ pieza: pieza.value, impresora: maq.value, boquilla: boq.value });
  $('lista').append(h('div', { class: 'proyecto' }, h('h1', {}, 'Imprimir'), sinPiezas && h('p', {}, 'Abre y guarda un STL u OBJ en la ', h('a', { href: './' }, 'biblioteca'), ' para poder laminarlo.')),
    h('section', { class: 'imp-form' }, h('div', { class: 'imp-campos' }, campo('f-pieza', 'Pieza', pieza), campo('f-maq', 'Impresora', maq), campo('f-boq', 'Boquilla', boq), campo('f-mat', 'Material', mat)), impresoras,
      h('div', { class: 'imp-dos' }, h('div', {}, h('h2', {}, 'Buscar la mejor forma'), h('p', { class: 'ayuda' }, 'Lamina varias posturas y ajustes, los prueba y elige.'), campo('f-obj', 'Lo que más importa', objetivo), h('button', { class: 'boton principal ancho', 'data-requiere-pieza': true, disabled: !pieza.value, onclick: lanzar(() => ({ ...comun(), tipo: 'optimizar', materiales: [mat.value], objetivo: objetivo.value })) }, 'Buscar la mejor')),
        h('div', {}, h('h2', {}, 'Laminar directamente'), h('p', { class: 'ayuda' }, 'Con la pieza tal como está en el archivo.'), campo('f-rec', 'Ajustes', receta), h('button', { class: 'boton ancho', 'data-requiere-pieza': true, disabled: !pieza.value, onclick: lanzar(() => ({ ...comun(), tipo: 'laminar', material: mat.value, receta: receta.value })) }, 'Laminar y probar')),
        codigos.length > 0 && h('div', {}, h('h2', {}, 'Probar un G-code'), h('p', { class: 'ayuda' }, 'Uno que ya tengas en la biblioteca.'), campo('f-gcode', 'Archivo', gcode), h('button', { class: 'boton ancho', onclick: lanzar(() => ({ tipo: 'probar', gcode: gcode.value })) }, 'Probar')))),
    h('section', { class: 'bloque' }, h('h3', {}, 'Hechos'), hechos.length ? h('ul', { class: 'docs' }, hechos.map(t => { const [tono, v] = t.estado === 'error' ? ['mal', 'Error'] : VEREDICTO[t.veredicto] || ['', 'En marcha']; return h('li', {}, h('div', {}, h('a', { href: url({ id: t.id }) }, t.nombre), h('p', { class: 'ayuda' }, `${TIPO[t.tipo]}${t.segundos ? ` · ${duracion(t.segundos)} · ${es(t.gramos)} g · ${t.impresora || 'impresora sin indicar'}` : ''}`)), h('span', { class: `dato ${tono}` }, v)); })) : h('p', { class: 'ayuda' }, 'Aquí aparecerán los laminados y las pruebas.')));
  pieza.onchange = () => { for (const b of document.querySelectorAll('[data-requiere-pieza]')) b.disabled = !pieza.value; };
  pedir('api/impresoras').then(r => impresoras.append(...r.impresoras.map(x => h('option', { value: x.nombre })))).catch(e => toast(e.message));
}

// ---------- Un trabajo
async function trabajo(id) {
  $('trabajo').hidden = false; $('carga').textContent = 'Leyendo…'; let t;
  for (;;) {
    try { t = await pedir(`api/impresiones/${encodeURIComponent(id)}`); } catch (e) { $('carga').textContent = e.message; return; }
    document.title = `${t.nombre} · Imprimir · Gantry`; if (['listo', 'error'].includes(t.estado)) break;
    $('ficha').replaceChildren(h('section', {}, h('h1', {}, t.nombre), h('p', { class: 'ayuda' }, TIPO[t.tipo]))); $('carga').replaceChildren(t.paso?.texto || 'En espera…', h('span', { class: 'avance' }, h('i', { style: `width:${Math.max(4, (t.paso?.hecho || 0) * 100)}%` }))); await new Promise(r => setTimeout(r, 700));
  }
  if (t.estado === 'error') { $('carga').textContent = t.error; $('ficha').replaceChildren(h('section', {}, h('h1', {}, t.nombre), h('a', { class: 'boton ancho', href: url(t.peticion.pieza ? { pieza: t.peticion.pieza } : {}) }, 'Volver a intentarlo'))); return; }
  const ver = lienzo(t); ficha(t, ver);
}

function ficha(t, ver) {
  const { ficha: f, prueba: p, opciones, avisos = [] } = t.resultado, [tono, texto] = VEREDICTO[p.veredicto], dato = (k, v) => v !== undefined && v !== '' && h('div', {}, h('dt', {}, k), h('dd', {}, v));
  const repetir = o => async e => { e.currentTarget.disabled = true; try { location.href = url({ id: (await enviar('api/impresiones', { ...t.peticion, tipo: 'laminar', material: o.material, receta: o.receta, arriba: o.arriba, nombre: `${t.nombre} · ${o.nombre}` })).id }); } catch (x) { toast(x.message); } };
  $('ficha').replaceChildren(h('section', {}, h('h1', {}, t.nombre), h('p', { class: `imp-veredicto ${tono}` }, texto), p.problemas.length > 0 && h('ul', { class: 'imp-problemas' }, p.problemas.map(x => h('li', { class: x.nivel }, x.texto, x.capa && h('button', { class: 'enlace', onclick: () => ver.capa(x.capa, x.punto) }, `Ver la capa ${x.capa}`)))),
    h('div', { class: 'imp-cifras' }, [[duracion(p.segundos), 'de impresión'], [`${es(p.gramos)} g`, p.material || 'de plástico'], [euros(p.coste), 'de material']].map(([a, b]) => h('div', {}, h('strong', {}, a), h('span', {}, b)))),
    h('a', { class: p.veredicto === 'fallara' ? 'boton ancho' : 'boton principal ancho', href: t.descarga, download: true },
      p.veredicto === 'fallara' ? 'G-code (fallaría — solo diagnóstico)' : 'Descargar G-code')),
  opciones && h('section', {}, h('h2', {}, `${opciones.length} formas comparadas`), h('ol', { class: 'imp-opciones' }, opciones.map((o, i) => h('li', { class: o.descarte ? 'descarte' : i ? '' : 'mejor' }, h('div', {}, h('strong', {}, `${o.nombre} · ${POSTURA[o.arriba]}`), h('span', { class: 'imp-nota' }, o.descarte ? '—' : o.nota)), h('p', {}, `${duracion(o.segundos)} · ${es(o.gramos)} g · ${euros(o.coste)} · ${o.material}${o.seguridad !== undefined ? ` · aguanta ×${es(o.seguridad)}` : ''}`), o.descarte && h('p', { class: 'mal' }, o.descarte), i > 0 && h('button', { class: 'enlace', onclick: repetir(o) }, 'Laminar esta'))))),
  f && h('section', {}, h('h2', {}, 'Ajustes'), h('dl', {}, dato('Impresora', `${f.impresora} · ${es(f.boquilla, 2)}`), dato('Filamento', f.filamento), dato('Receta', f.receta_nombre), dato('Postura', POSTURA[f.arriba]), dato('Capa', `${es(f.capa, 2)} mm`), dato('Paredes', f.paredes), dato('Relleno', `${es(f.relleno)} % ${f.patron}`), dato('Soportes', f.soportes ? `Sí, ${es(p.soporte)} % del plástico` : 'No')), h('p', { class: 'ayuda' }, `Perfil del fabricante: ${f.perfil}.`)),
  h('section', {}, h('h2', {}, 'Lo que hace la máquina'), h('dl', {}, dato('Capas', p.capas), dato('Boquilla y cama', `${p.boquilla_temp} / ${p.cama_temp} °C`), dato('Caudal máximo', `${es(p.caudal)}${p.caudal_max ? ` de ${es(p.caudal_max)}` : ''} mm³/s`), dato('Velocidad máxima', `${p.velocidad_max} mm/s`), dato('Apoyo en la cama', `${es(p.contacto, 0)} mm²`), dato('Retracciones', es(p.retracciones, 0)))),
  h('section', {}, [...avisos, ...p.limites, p.recortado && 'El G-code es muy largo y solo se dibuja el principio; los cálculos son del archivo entero.'].filter(Boolean).map(a => h('p', { class: 'ayuda' }, a)), t.peticion.pieza && h('a', { class: 'boton ancho', href: `./?${new URLSearchParams({ pieza: t.peticion.pieza })}` }, 'Abrir la pieza'),
    h('button', { class: 'enlace', onclick: async () => { if (!confirm(`¿Borrar «${t.nombre}» y su G-code?`)) return; try { await pedir(`api/impresiones/${t.id}`, { method: 'DELETE' }); location.href = 'impresion.html'; } catch (x) { toast(x.message); } } }, 'Borrar')));
}

function lienzo(t) {
  const p = t.resultado.prueba, caja = $('gl'), escena = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, .1, 20000); cam.up.set(0, 0, 1); let d = null, cordones = null, ahora = 0, corre = false, antes = 0, sucio = true, vista = '';
  const pendiente = { capa: null }; let render; try { render = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { $('carga').textContent = 'Activa WebGL para ver la impresión.'; return { capa() {} }; }
  render.setPixelRatio(Math.min(devicePixelRatio, 2)); caja.append(render.domElement); const mandos = crearCamara(cam, render.domElement, { tapado: () => $('mandos').offsetHeight + 16 });
  escena.add(new THREE.HemisphereLight(0xffffff, 0x667077, 2.2)); const sol = new THREE.DirectionalLight(0xffffff, 2.5); sol.position.set(-1, -1.4, 2); escena.add(sol);
  const oscuro = matchMedia('(prefers-color-scheme: dark)').matches; if (p.cama) escena.add(crearCama(p.cama, oscuro ? { claro: 0x2a2f34, linea: 0x7b868d } : {})); const boquilla = crearBoquilla(oscuro ? 0x8b959d : 0x2b3136); boquilla.visible = false; escena.add(boquilla);
  const talla = () => { sucio = true; const w = caja.clientWidth, a = caja.clientHeight; if (!w || !a) return; render.setSize(w, a); cam.aspect = w / a; cam.updateProjectionMatrix(); }; new ResizeObserver(talla).observe(caja); talla();
  const total = () => d.t[d.n - 1];
  function poner(s, escribe = true) {
    ahora = Math.max(0, Math.min(total(), s)); const i = ahora >= total() ? d.n : enTiempo(d, ahora); cordones.hasta(i); sucio = true; if (escribe) $('avance').value = Math.round(ahora / total() * 1000);
    let c = p.fin_capa.findIndex(x => i <= x); if (c < 0) c = p.capas - 1; const j = Math.min(i, d.n - 1); boquilla.visible = i < d.n; if (boquilla.visible) boquilla.position.set(d.x1[j], d.y1[j], d.z[j]);
    $('donde').textContent = `Capa ${c + 1} de ${p.capas} · ${duracion(ahora)}`; ritmo(c);
  }
  function ritmo(c) {
    const l = $('ritmo'), w = l.clientWidth, dpr = Math.min(devicePixelRatio, 2); if (!w) return; l.width = w * dpr; l.height = 34 * dpr; const g = l.getContext('2d'); g.scale(dpr, dpr); const tc = p.tiempos_capa, m = Math.max(...tc), n = Math.min(tc.length, Math.floor(w / 2)), malas = new Set(p.problemas.map(x => x.capa).filter(Boolean)), css = getComputedStyle(document.documentElement), col = k => { const e = document.createElement('i'); e.style.color = `var(${k})`; document.body.append(e); const v = getComputedStyle(e).color; e.remove(); return v; }, A = ritmo.a ||= [col('--acento'), col('--borde'), col('--mal')]; void css;
    // La barra va en tiempo, así que cada capa ocupa lo que dura.
    let x = 0; const suma = tc.reduce((a, b) => a + b, 0) || 1; tc.forEach((v, k) => { const a = v / suma * w, y = Math.max(2, 32 * Math.sqrt(v / m)); g.fillStyle = malas.has(k + 1) ? A[2] : k <= c ? A[0] : A[1]; g.fillRect(x, 34 - y, Math.max(.6, a - (a > 3 ? 1 : 0)), y); x += a; }); void n;
  }
  const api = { capa(n) { if (!d) { pendiente.capa = n; return; } corre = false; $('play').textContent = 'Seguir'; poner(d.t[Math.max(0, p.fin_capa[n - 1] - 1)]); } };
  $('carga').textContent = 'Dibujando la impresión…';
  fetch(`api/impresiones/${t.id}/capas.bin`).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error('Falta el dibujo de esta impresión.'))).then(b => {
    d = leerCapas(b, p.segmentos); cordones = crearCordones(d); escena.add(cordones.malla); $('carga').textContent = ''; $('mandos').hidden = false; mandos.ver(cordones.caja, true, { animar: false }); poner(total());
    $('ley').replaceChildren(...Object.entries(p.reparto).filter(([k]) => k !== 'Otro').map(([k, v]) => h('span', {}, h('i', { style: `background:${COLORES[p.tipos.indexOf(k)]}` }), `${k} ${es(v)} %`)));
    if (pendiente.capa) api.capa(pendiente.capa); window.__listo = true;
  }).catch(e => { $('carga').textContent = e.message; });
  $('avance').oninput = e => { corre = false; $('play').textContent = 'Seguir'; poner(e.target.value / 1000 * total(), false); };
  $('play').onclick = () => { if (corre) { corre = false; $('play').textContent = 'Seguir'; return; } if (ahora >= total()) poner(0); corre = true; antes = performance.now(); $('play').textContent = 'Parar'; };
  $('color').onchange = e => { cordones.uniforms.modo.value = +e.target.value; sucio = true; $('ley').hidden = e.target.value !== '0'; };
  render.setAnimationLoop(m => { if (corre) { poner(ahora + total() / 24 * Math.min(.1, (m - antes) / 1000)); if (ahora >= total()) { corre = false; $('play').textContent = 'Repetir'; } } antes = m; mandos.update(); cam.updateMatrixWorld(); const v = cam.matrixWorld.elements.join() + cam.projectionMatrix.elements[0]; if (sucio || v !== vista) { sucio = false; vista = v; render.render(escena, cam); } });
  return api;
}
const id = q.get('id'); (id ? trabajo(id) : lista()).catch(e => toast(e.message));
