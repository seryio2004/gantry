// Banco de pruebas: varios seguros lado a lado, con la misma correa tirando de todos hasta que rompen.
import * as THREE from 'three';
import { crearAnclaje } from './anclaje.js';
import { camposFuerza, leerNumero } from './fuerza.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...hijos) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) n[k] = v; else if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v); } n.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== '' && x !== false)); return n; };
const es = (v, d = 1) => Number(v).toLocaleString('es-ES', { maximumFractionDigits: d });
const G = 9.81, MAX = 4, PASO = 108;
const LADO = { peor: 'Su peor lado', fondo: 'Por el fondo', abertura: 'Por la abertura', izquierda: 'Por la izquierda', derecha: 'Por la derecha' };
const RAMPA = [[.80, .82, .84], [.97, .80, .63], [.93, .49, .24], [.72, .15, .09], [.38, .02, .05]].map(c => new THREE.Color().setRGB(...c, THREE.SRGBColorSpace));
const TABLA = new Float32Array(257 * 3); { const c = new THREE.Color(); for (let i = 0; i <= 256; i++) { const x = i / 64, k = Math.min(3, Math.floor(x)); c.lerpColors(RAMPA[k], RAMPA[k + 1], x - k).toArray(TABLA, i * 3); } }
const pedir = async (url, op) => { const r = await fetch(url, op), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'El servicio no responde.'); return d; };
const enviar = (url, d) => pedir(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });

export function iniciarBanco({ scene, camera, viewport, toast, encuadrar, alAbrir, ocultarPiezas, navegar, recargar }) {
  let abierto = false, turno = 0, opciones = [], elegidos = [], puestos = new Map(), lado = 'peor', kg = 0, tope = 20, andando = false, hasta = null, antes = 0, espera = 0, anclajes = null, medidas = null;
  const listo = Promise.all([fetch('api/anclajes').then(r => r.json()), fetch('api/medidas').then(r => r.json())]).then(([a, m]) => { anclajes = a; medidas = m; formularios(); });
  listo.catch(() => {});
  // Solo el ángulo cambia el cálculo; el peso y el golpe dicen hasta dónde tirar.
  const fuerza = camposFuerza('bf', { avisar: toast, alCambiar: k => { if (k === 'angulo') return navegar(url()); navegar(url(), true, true); colocar(); tabla(); marcha(false); poner(fuerza.kg); } });
  const num = id => Number(String($(id).value).replace(',', '.'));

  // ---------- Condiciones
  // Mismo orden y mismos valores por defecto que en mcp.mjs: así se comparten los resultados ya calculados.
  function condiciones() {
    const b = anclajes.botones[$('bk-boton').value], c = { tipo: 'anclaje', rampa: true, reutilizar: true, boton: $('bk-boton').value, correa: $('bk-correa').value, situacion: 'salto', material: $('bk-material').value, precision: $('bk-precision').value };
    for (const k of ['cabeza', 'cuello', 'hueco']) { const v = num(`bk-${k}`); if (v && Math.abs(v - b[k]) > 1e-6) c[k] = v; }
    if (fuerza.angulo !== 45) c.angulo = fuerza.angulo;
    return c;
  }
  $('bk-informe').onclick = async () => {
    if (!elegidos.length) return toast('Elige al menos un seguro.');
    const { rampa, reutilizar, situacion, ...c } = condiciones(), nombre = k => opciones.find(v => v.carpeta === k)?.nombre || k; $('bk-informe').disabled = true;
    try {
      const casos = elegidos.flatMap(k => [false, true].map(r => ({ ...c, precision: 'normal', peso: fuerza.peso, factor: +fuerza.golpe.toFixed(4), montaje: k, etiqueta: nombre(k), ...r && { rotura: true }, nombre: `${r ? 'Rotura' : 'Tensiones'} · ${nombre(k)} · ${es(fuerza.kg)} kg` })));
      const e = await enviar('api/estudios', { nombre: elegidos.length > 1 ? `Comparación de ${elegidos.length} seguros de correa` : `${nombre(elegidos[0])} con la correa`, casos }); navegar(`?estudio=${e.id}`);
    } catch (e) { toast(e.message); }
    $('bk-informe').disabled = false;
  };
  function url() {
    const c = condiciones(), q = new URLSearchParams({ banco: elegidos.join(',') });
    for (const [k, d] of [['boton', 'fender'], ['correa', 'cuero'], ['material', 'PLA'], ['precision', 'rapida'], ['cabeza'], ['cuello'], ['hueco'], ['angulo']]) if (c[k] !== undefined && c[k] !== d) q.set(k, c[k]);
    if (Math.abs(fuerza.peso - 4.5) > 1e-6) q.set('peso', fuerza.peso); if (Math.abs(fuerza.golpe - 3) > 1e-6) q.set('golpe', +fuerza.golpe.toFixed(4));
    return `?${q}`;
  }
  function formularios() {
    for (const [id, grupo, ini] of [['bk-boton', 'botones', 'fender'], ['bk-correa', 'correas', 'cuero']]) $(id).replaceChildren(...Object.entries(anclajes[grupo]).map(([k, v]) => h('option', { value: k, selected: k === ini }, v.nombre)));
    fuerza.preparar(anclajes.situaciones);
    $('bk-lado').replaceChildren(...Object.entries(LADO).map(([k, v]) => h('option', { value: k }, v)));
    ponerBoton();
    $('np-medidas').replaceChildren(...medidas.map(m => {
      const o = h('output', {}, `${es(m.defecto, 2)} mm`), i = h('input', { type: 'range', id: `np-${m.id}`, min: m.min, max: m.max, step: m.paso, value: m.defecto, oninput: () => { o.value = `${es(i.value, 2)} mm`; fila.classList.toggle('cambiada', Math.abs(i.value - m.defecto) > 1e-6); } });
      const fila = h('div', { class: 'medida' }, h('label', { class: 'field-label', for: `np-${m.id}` }, m.nombre, o), i, h('p', { class: 'ayuda' }, m.ayuda)); return fila;
    }));
  }
  const ponerBoton = () => { const b = anclajes.botones[$('bk-boton').value]; for (const k of ['cabeza', 'cuello', 'hueco']) $(`bk-${k}`).value = es(b[k], 2); };
  const cambiar = () => { navegar(url()); };
  $('bk-boton').onchange = () => { ponerBoton(); cambiar(); };
  for (const id of ['bk-correa', 'bk-material', 'bk-precision', 'bk-cabeza', 'bk-cuello', 'bk-hueco']) $(id).onchange = cambiar;
  $('bk-lado').onchange = () => { lado = $('bk-lado').value; for (const p of puestos.values()) montarEscena(p); colocar(); tabla(); poner(kg); };

  // ---------- Lista de candidatos
  function lista() {
    const fila = v => h('li', {}, h('label', { title: v.prototipo ? v.resumen : null }, h('input', { type: 'checkbox', checked: elegidos.includes(v.carpeta), onchange: e => {
      if (e.target.checked && elegidos.length >= MAX) { e.target.checked = false; return toast(`Caben ${MAX} a la vez. Quita uno antes.`); }
      elegidos = e.target.checked ? [...elegidos, v.carpeta] : elegidos.filter(x => x !== v.carpeta); navegar(url());
    } }), h('img', { src: `mini/${v.modelos.find(m => /cuerpo/i.test(m.nombre))?.ruta.split('/').map(encodeURIComponent).join('/')}`, alt: '', width: 52, height: 39 }), h('span', {}, v.nombre, v.prototipo && h('small', {}, v.resumen))),
    v.prototipo && h('button', { class: 'quitar', 'aria-label': `Borrar ${v.nombre}`, title: 'Borrar', onclick: async () => {
      if (!confirm(`¿Borrar el prototipo «${v.nombre}» y sus ensayos?`)) return;
      try { await pedir(`api/prototipos/${v.id}`, { method: 'DELETE' }); elegidos = elegidos.filter(x => x !== v.carpeta); await recargar(); navegar(url(), true); } catch (e) { toast(e.message); }
    } }, '×'));
    const pro = opciones.filter(v => v.prototipo), ver = opciones.filter(v => !v.prototipo);
    $('hermanas').replaceChildren(h('div', { class: 'candidatos' }, h('h2', {}, 'Mis prototipos'), pro.length ? h('ul', {}, pro.map(fila)) : h('p', { class: 'ayuda' }, 'Aún no hay. Crea uno en el panel de la derecha.')), h('div', { class: 'candidatos' }, h('h2', {}, 'Versiones'), h('ul', {}, ver.map(fila)))); $('hermanas').hidden = false;
    $('np-base').replaceChildren(...ver.map(v => h('option', { value: v.carpeta }, v.nombre)));
    $('np-partir').replaceChildren(h('option', { value: '' }, 'La v5.3 C'), ...pro.filter(v => v.medidas).map(v => h('option', { value: v.id }, v.nombre)));
  }

  // ---------- Escena
  const casoDe = p => { const c = p.sim?.resultado?.casos; if (!c?.length) return null; return lado === 'peor' ? c.reduce((a, b) => b.limite_kg < a.limite_kg ? b : a) : c.find(x => x.lado === lado); };
  function soltar(p) { p.grupo.removeFromParent(); p.grupo.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose?.(); }); p.rotulo.remove(); }
  function montarEscena(p) {
    const c = casoDe(p), r = p.sim?.resultado; p.caso = c; if (!c || !p.bin) return;
    if (p.anclaje) { p.anclaje.grupo.removeFromParent(); p.anclaje.grupo.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose?.(); }); }
    const b = p.malla.geometry.boundingBox, borde = { fondo: -b.min.y, abertura: b.max.y, izquierda: -b.min.x, derecha: b.max.x }[c.lado];
    p.anclaje = crearAnclaje({ ...r.boton, grosor: r.grosor, angulo: r.angulo, asiento: r.encaje.asiento, lado: c.lado, borde, centro: c.centro, ancho: anclajes.ancho_correa, transparente: true });
    p.grupo.add(p.anclaje.grupo); p.nivel = r.casos.slice(0, r.casos.indexOf(c)).reduce((a, x) => a + x.niveles.length, 0);
  }
  function colocar() {
    const l = elegidos.map(k => puestos.get(k)).filter(Boolean); l.forEach((p, i) => p.grupo.position.set((i - (l.length - 1) / 2) * PASO, 0, 0));
    tope = Math.max(5, Math.ceil(Math.max(0, ...l.map(p => (p.caso?.limite_kg || 0) * 1.2), fuerza.kg * 1.1))); $('bk-kg').max = tope * 100; if (kg > tope) kg = tope;
  }
  async function cargar(p, mio) {
    const s = p.sim; if (!s.resultado?.rampa) return;
    const r = await fetch(`api/simulaciones/${s.id}/rampa.bin`); if (!r.ok) throw new Error('No se pudo leer el resultado.');
    const ab = await r.arrayBuffer(); if (mio !== turno) return;
    const { vertices: nv, triangulos: nt } = s.resultado.rampa, base = new Float32Array(ab, 0, nv * 3), tri = new Uint32Array(ab, nv * 12, nt * 3);
    p.base = base; p.nv = nv; p.bin = new Int16Array(ab, nv * 12 + nt * 12);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); g.setIndex(new THREE.BufferAttribute(tri, 1)); g.computeBoundingBox(); g.computeBoundingSphere();
    p.malla = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, flatShading: true, side: THREE.DoubleSide })); p.malla.castShadow = p.malla.userData.pieza = true; p.malla.frustumCulled = false; p.grupo.add(p.malla); montarEscena(p);
  }

  // Estado de cada seguro con la correa a T newtons, entre los niveles calculados.
  function poner(x) {
    kg = Math.min(tope, Math.max(0, x)); $('bk-kg').value = Math.round(kg * 100); if (document.activeElement !== $('bk-lectura')) $('bk-lectura').value = es(kg);
    for (const p of puestos.values()) {
      if (!p.caso || !p.bin) continue;
      const L = p.caso.niveles, T = Math.min(kg * G, L.at(-1).newtons); let i = L.findIndex(n => T <= n.newtons); if (i < 0) i = L.length - 1;
      const b = L[i], a = L[i - 1], t0 = a?.newtons || 0, u = (T - t0) / (b.newtons - t0), n = p.nv, q1 = (p.nivel + i) * n * 4, q0 = q1 - n * 4, pos = p.malla.geometry.attributes.position.array, col = p.malla.geometry.attributes.color.array, lim = p.sim.resultado.material.resistencia, B = p.bin, P = p.base;
      const d1 = b.escala[0] * u, v1 = b.escala[1] * u, d0 = a ? a.escala[0] * (1 - u) : 0, v0 = a ? a.escala[1] * (1 - u) : 0;
      for (let k = 0; k < n; k++) {
        const x1 = q1 + k * 4, x0 = a ? q0 + k * 4 : x1, m = k * 3; pos[m] = P[m] + B[x1] * d1 + B[x0] * d0; pos[m + 1] = P[m + 1] + B[x1 + 1] * d1 + B[x0 + 1] * d0; pos[m + 2] = P[m + 2] + B[x1 + 2] * d1 + B[x0 + 2] * d0;
        const c = Math.min(256, Math.round((B[x1 + 3] * v1 + B[x0 + 3] * v0) / lim * 256)) * 3; col[m] = TABLA[c]; col[m + 1] = TABLA[c + 1]; col[m + 2] = TABLA[c + 2];
      }
      p.malla.geometry.attributes.position.needsUpdate = p.malla.geometry.attributes.color.needsUpdate = true;
      const k = Math.min(1, kg / 1.2); p.anclaje.poner(k * k * (3 - 2 * k));
      const uso = kg / p.caso.limite_kg, roto = uso >= 1; p.rotulo.dataset.estado = roto ? 'roto' : uso > .7 ? 'justo' : '';
      p.rotuloDato.textContent = roto ? `Cede a ${es(p.caso.limite_kg)} kg` : `${es(uso * 100, 0)} %`;
    }
    for (const m of $('bk-tabla').querySelectorAll('.marca')) m.style.left = `${Math.min(100, kg / tope * 100)}%`;
  }

  function tabla() {
    const l = elegidos.map(k => puestos.get(k)).filter(Boolean), ref = l[0]?.caso?.limite_kg;
    const orden = [...l].sort((a, b) => (b.caso?.limite_kg ?? -1) - (a.caso?.limite_kg ?? -1));
    $('bk-tabla').replaceChildren(...orden.map(p => {
      const r = p.sim?.resultado, c = p.caso, dif = ref && c && p !== l[0] ? Math.round((c.limite_kg / ref - 1) * 100) : null;
      return h('div', { class: 'puesto' }, h('div', { class: 'puesto-cab' }, h('strong', {}, p.v.nombre), h('span', { class: 'puesto-kg' }, c ? `${es(c.limite_kg)} kg` : r?.motivo ? 'No cabe' : p.error ? 'Sin resultado' : 'Calculando')),
        c && h('div', { class: 'barra-kg', role: 'img', 'aria-label': `${p.v.nombre}: ${es(c.limite_kg)} kg` }, h('i', { style: `width:${c.limite_kg / tope * 100}%` }), h('b', { class: 'meta', style: `left:${fuerza.kg / tope * 100}%`, title: `Tu tirón: ${es(fuerza.kg)} kg` }), h('b', { class: 'marca' })),
        c && h('p', { class: `puesto-tuyo ${c.limite_kg <= fuerza.kg ? 'mal' : fuerza.kg / c.limite_kg > .7 ? 'pend' : 'bien'}` }, c.limite_kg <= fuerza.kg ? `Con tu tirón de ${es(fuerza.kg)} kg cede` : `Con tu tirón de ${es(fuerza.kg)} kg va al ${es(fuerza.kg / c.limite_kg * 100, 0)} %`),
        h('p', { class: 'ayuda' }, c ? [`Cede el ${c.debil} tirando ${LADO[c.lado].toLowerCase()}`, `${es(r.gramos)} g`, dif !== null && (dif === 0 ? `igual que ${l[0].v.nombre}` : `${dif > 0 ? '+' : '−'}${Math.abs(dif)} % frente a ${l[0].v.nombre}`)].filter(Boolean).join(' · ') : r?.motivo || p.error || (p.sim?.estado === 'en-cola' ? 'Espera su turno.' : 'Unos 40 segundos.')),
        c && h('button', { class: 'enlace', onclick: () => romper(p) }, 'Ver cómo rompe'),
        c && h('details', { class: 'mas' }, h('summary', {}, 'Los cuatro lados'), h('dl', {}, r.casos.map(x => h('div', {}, h('dt', {}, LADO[x.lado]), h('dd', {}, `${es(x.limite_kg)} kg · ${x.debil}`))))),
        ...(p.v.problemas || []).map(t => h('p', { class: 'nota' }, t)), ...(r?.avisos || []).filter(t => /aplastar/.test(t)).map(t => h('p', { class: 'nota' }, t)));
    }));
    $('bk-aviso').hidden = l.filter(p => p.caso).length < 2;
    if (!l.length) $('bk-tabla').replaceChildren(h('p', { class: 'ayuda' }, 'Marca en la lista los que quieras comparar, hasta cuatro.'));
  }

  async function romper(p) {
    const { rampa, reutilizar, ...c } = condiciones();
    try { const e = await enviar('api/simulaciones', { ...c, rotura: true, reutilizar: true, precision: 'normal', peso: fuerza.peso, factor: +fuerza.golpe.toFixed(4), montaje: p.v.carpeta, nombre: `Rotura · ${p.v.nombre}` }); navegar(`?simulacion=${e.id}`); } catch (e) { toast(e.message); }
  }

  // ---------- Abrir y seguir los cálculos
  async function abrir(q, candidatos) {
    const mio = ++turno; await listo; if (mio !== turno) return;
    opciones = candidatos; elegidos = [...new Set((q.get('banco') || '').split(',').filter(k => candidatos.some(v => v.carpeta === k)))].slice(0, MAX);
    const poner_ = (id, v) => { if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v; };
    $('bk-boton').value = 'fender'; poner_('bk-boton', q.get('boton')); ponerBoton();
    for (const [id, k, d] of [['bk-correa', 'correa', 'cuero'], ['bk-material', 'material', 'PLA'], ['bk-precision', 'precision', 'rapida']]) { $(id).value = d; poner_(id, q.get(k)); }
    const sit = anclajes.situaciones[q.get('situacion')];
    fuerza.fijar({ peso: q.get('peso') || 4.5, golpe: q.get('golpe') || sit?.factor || 3, angulo: q.get('angulo') || sit?.angulo || 45 });
    for (const k of ['cabeza', 'cuello', 'hueco']) if (Number(q.get(k))) $(`bk-${k}`).value = es(q.get(k), 2);
    abierto = true; ocultarPiezas(true); document.body.dataset.panel = 'banco'; alAbrir(); lista(); marcha(false);
    for (const [k, p] of puestos) if (!elegidos.includes(k)) { soltar(p); puestos.delete(k); }
    const cond = condiciones(); let encuadrado = false;
    for (const k of elegidos) {
      const v = candidatos.find(x => x.carpeta === k), clave = JSON.stringify([cond, v.cuando]); let p = puestos.get(k);
      if (p && p.clave === clave && p.bin) { p.v = v; continue; }
      if (p) soltar(p);
      p = { v, clave, grupo: new THREE.Group(), rotuloDato: h('span', {}, 'Calculando…') }; p.rotulo = h('div', { class: 'rotulo' }, h('strong', {}, v.nombre), p.rotuloDato); $('rotulos').append(p.rotulo); scene.add(p.grupo); puestos.set(k, p);
    }
    colocar(); tabla(); poner(kg);
    const pendientes = elegidos.map(k => puestos.get(k)).filter(p => !p.bin);
    await Promise.all(pendientes.map(async p => { try { p.sim = await enviar('api/simulaciones', { ...cond, montaje: p.v.carpeta, nombre: 'Banco de pruebas' }); } catch (e) { p.error = e.message; } }));
    while (mio === turno) {
      for (const p of pendientes) {
        if (p.hecho || p.error || !p.sim) continue;
        try {
          p.sim = await pedir(`api/simulaciones/${p.sim.id}`); if (mio !== turno) return;
          if (p.sim.estado === 'error') p.error = p.sim.error;
          else if (p.sim.estado === 'listo') { p.hecho = true; await cargar(p, mio); if (mio !== turno) return; if (p.sim.resultado.motivo) p.rotuloDato.textContent = 'No cabe'; colocar(); poner(kg); if (!encuadrado) { encuadrado = true; encuadrar(); } }
        } catch (e) { p.error = e.message; }
        if (p.error) p.rotuloDato.textContent = 'Sin resultado';
      }
      tabla(); poner(kg);
      if (pendientes.every(p => p.hecho || p.error)) break;
      await new Promise(f => setTimeout(f, 1500));
    }
    if (mio !== turno) return;
    encuadrar(); if (elegidos.some(k => puestos.get(k)?.caso) && kg === 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) marcha(true);
  }
  function cerrar() { if (!abierto) return; turno++; abierto = false; marcha(false); for (const p of puestos.values()) soltar(p); puestos.clear(); kg = 0; }

  // ---------- Mandos
  function marcha(v) { andando = v; hasta = null; antes = 0; espera = 0; $('bk-play').textContent = v ? 'Parar' : 'Tirar'; }
  $('bk-play').onclick = () => { if (!andando && kg >= tope - .01) poner(0); marcha(!andando); };
  // Sube hasta la fuerza pedida y se queda ahí.
  $('bk-ir').onclick = () => { poner(0); marcha(true); hasta = fuerza.kg; };
  $('bk-lectura').onfocus = () => { marcha(false); $('bk-lectura').select(); };
  $('bk-lectura').onchange = () => { const x = leerNumero('bk-lectura'); if (!(x >= 0 && x <= 300)) { toast('Escribe entre 0 y 300 kg.'); $('bk-lectura').value = es(kg); return; } if (x > tope) { tope = Math.ceil(x * 1.1); $('bk-kg').max = tope * 100; tabla(); } poner(x); };
  $('bk-lectura').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('bk-kg').oninput = () => { marcha(false); poner($('bk-kg').value / 100); };

  const sube = async (d, boton) => {
    const t = boton.textContent; boton.disabled = true; boton.textContent = 'Creando…';
    try {
      const p = await enviar('api/prototipos', d); await recargar();
      if (elegidos.length >= MAX) elegidos.pop();
      elegidos.push(p.carpeta); $('nuevo-prototipo').open = $('subir-prototipo').open = false; navegar(url());
      if (p.problemas.length) toast(p.problemas[0]);
    } catch (e) { toast(e.message); } finally { boton.disabled = false; boton.textContent = t; }
  };
  $('np-partir').onchange = () => { const v = opciones.find(x => x.id === $('np-partir').value); for (const m of medidas) { const i = $(`np-${m.id}`); i.value = v?.medidas?.[m.id] ?? m.defecto; i.oninput(); } };
  $('np-crear').onclick = e => sube({ nombre: $('np-nombre').value.trim() || `Prototipo ${opciones.filter(v => v.prototipo).length + 1}`, medidas: Object.fromEntries(medidas.map(m => [m.id, Number($(`np-${m.id}`).value)])) }, e.currentTarget);
  const base64 = f => new Promise((bien, mal) => { const r = new FileReader(); r.onload = () => bien(r.result.split(',')[1]); r.onerror = () => mal(new Error('No se pudo leer el archivo.')); r.readAsDataURL(f); });
  $('sp-crear').onclick = async e => {
    const boton = e.currentTarget, c = $('sp-cuerpo').files[0], p = $('sp-pestillo').files[0]; if (!c && !p) return toast('Elige al menos un STL: el cuerpo o el pestillo.');
    sube({ nombre: $('sp-nombre').value.trim() || (c || p).name.replace(/\.stl$/i, ''), base: $('np-base').value, ...c && { cuerpo: await base64(c) }, ...p && { pestillo: await base64(p) } }, boton);
  };

  const punto = new THREE.Vector3();
  return {
    abrir, cerrar, get activo() { return abierto; },
    caja() { if (!abierto) return null; const b = new THREE.Box3(), n = Math.max(1, puestos.size), x = (n - 1) / 2 * PASO; return b.set(new THREE.Vector3(-x - 34, -50, -14), new THREE.Vector3(x + 34, 34, 24)); },
    tick(ahora) {
      if (!abierto) return;
      const dt = antes ? Math.min(.5, (ahora - antes) / 1000) : 0; antes = ahora;
      if (andando && dt) { if (espera > 0) { espera -= dt; if (espera <= 0) poner(0); } else if (hasta !== null) { poner(Math.min(hasta, kg + dt * hasta / 4)); if (kg >= hasta) marcha(false); } else { poner(kg + dt * tope / 9); if (kg >= tope) espera = 2; } }
      const w = viewport.clientWidth, a = viewport.clientHeight;
      for (const p of puestos.values()) { punto.set(p.grupo.position.x, 34, 16).project(camera); p.rotulo.style.transform = `translate(${(punto.x + 1) * w / 2}px,${(1 - punto.y) * a / 2}px) translate(-50%,-100%)`; p.rotulo.hidden = punto.z > 1; }
    },
  };
}
