// Animaciones y ensayos dentro del visor: elegir zonas, lanzar el cálculo y enseñar el resultado sobre la pieza.
import * as THREE from 'three';
import { cargarMontaje } from './montaje.js';
import { crearAnclaje } from './anclaje.js';
import { camposFuerza } from './fuerza.js';
import { CARGA, CORRE, cargarRotura } from './rotura.js';
import { crearCaras } from './caras.js';
import { crearCasos, crearHistorial, enviar } from './casos.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...hijos) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) n[k] = v; else if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v); } n.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== '' && x !== false)); return n; };
const es = (v, d = 2) => Number(v).toLocaleString('es-ES', { maximumFractionDigits: d });
export const VEREDICTO = { nocabe: 'No cabe', aguanta: 'Aguanta con margen', justo: 'Va justo', falla: 'Probablemente falla', choca: 'Las piezas chocan', forzado: 'Puede rozar', presion: 'A presión', ajustado: 'Ajustado', holgado: 'Con margen' };
export const TONO = { nocabe: 'mal', aguanta: 'bien', holgado: 'bien', ajustado: 'bien', presion: 'bien', justo: 'pend', forzado: 'pend', falla: 'mal', choca: 'mal' };
const RAMPA = [[.80, .82, .84], [.97, .80, .63], [.93, .49, .24], [.72, .15, .09], [.38, .02, .05]].map(c => new THREE.Color().setRGB(...c, THREE.SRGBColorSpace));
const enRampa = (u, c) => { const x = Math.min(Math.max(u, 0), 1) * 4, i = Math.min(3, Math.floor(x)); return c.lerpColors(RAMPA[i], RAMPA[i + 1], x - i); };
const pedir = async (url, op) => { const r = await fetch(url, op), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'El servicio no responde.'); return d; };
const datosBin = async url => { const r = await fetch(url); if (!r.ok) throw new Error('No se pudo leer el resultado.'); return new Float32Array(await r.arrayBuffer()); };

export function iniciarTaller({ scene, viewport, toast, pieza, ocultarPiezas, encuadrar, ponerTarea, tarea, sentido, otrasPiezas, alAbrir, irAEstudio }) {
  let con = {}, montaje = null, anim = null, t = 0, dir = 1, andando = false, antes = 0, turno = 0, pausa = 0;
  let zonas = [], pintando = null, marcas = new THREE.Group(), rutaPieza = '', propia = null, resultado = null, malla = null, deforma = null;
  scene.add(marcas);

  // ---------- Animación
  const elPlay = $('anim-play'), elT = $('anim-t');
  function etapa() {
    const e = [...anim?.etapas || []].reverse().find(x => t >= x.t - 1e-6);
    $('anim-etapa').replaceChildren(...e ? [h('strong', {}, e.nombre), ' ', e.texto] : []);
    for (const li of $('anim-etapas').children) li.toggleAttribute('data-ahora', Number(li.dataset.t) === e?.t);
  }
  function ponerT(x, dt = 0) { t = Math.min(1, Math.max(0, x)); elT.value = Math.round(t * 1000); montaje?.poner(t, dt); etapa(); moverCursor(t); }
  function marcha(v) { andando = v && !!montaje; antes = 0; elPlay.textContent = andando ? 'Pausar' : 'Reproducir'; }
  elPlay.onclick = () => { if (!andando && t >= 1 && !anim?.ida_y_vuelta) ponerT(0); marcha(!andando); };
  elT.oninput = () => { marcha(false); ponerT(elT.value / 1000, .016); };
  async function elegirAnimacion(a) {
    marcha(false); anim = a; dir = 1; await montaje.elegir(a); ponerT(0);
    $('anim-etapas').replaceChildren(...(a.etapas || []).map(e => h('li', { 'data-t': e.t }, h('button', { onclick: () => { marcha(false); ponerT(e.t + .001, .016); } }, h('strong', {}, e.nombre), h('span', {}, e.texto)))));
    $('anim-corte').hidden = !a.maquina; etapa();
    for (const b of $('anim-lista').children) b.setAttribute('aria-pressed', b.dataset.id === a.id);
    encuadrar();
  }
  $('resguardos').onchange = () => { if (montaje?.maquina) montaje.maquina.guards.visible = $('resguardos').checked; };

  async function abrirMontaje(datos, carpeta, id, { reproducir = true } = {}) {
    const mio = ++turno; cerrar();
    const m = await cargarMontaje(datos, carpeta); if (mio !== turno) { m.soltar(); return; }
    montaje = m; montaje.carpeta = carpeta; montaje.anclaje = datos.anclaje; con = { correa: !!datos.anclaje, holguras: (datos.animaciones || []).some(x => x.claves && Object.keys(x.claves).length && x.tolerancias !== false) };
    if (datos.anclaje) { await catalogoAnclajes; if (mio !== turno) return; await montaje.entorno(entorno()); } scene.add(m.grupo); ocultarPiezas(true); document.body.dataset.panel = 'montaje'; ponerTarea(tarea());
    const lista = datos.animaciones?.length ? datos.animaciones : [{ id: '', nombre: 'Montaje', claves: {} }]; montaje.lista = lista;
    $('anim-lista').replaceChildren(...lista.map(a => h('button', { 'data-id': a.id, onclick: () => elegirAnimacion(a).then(() => marcha(true)) }, a.nombre))); $('anim-lista').hidden = lista.length < 2;
    $('anim-partes').replaceChildren(...m.piezas.map(p => h('span', {}, h('i', { style: `background:${'#' + p.malla.material.color.getHexString()}` }), p.nombre || p.id)));
    $('resguardos').checked = false;
    await elegirAnimacion(lista.find(a => a.id === id) || lista[0]);
    historial.leer(); casosCorrea.pintar();
    if (reproducir && !matchMedia('(prefers-reduced-motion: reduce)').matches) marcha(true);
  }
  // ---------- Botón y correa
  let anclajes = null;
  const fuerza = camposFuerza('co', { avisar: toast, alCambiar: k => { if (k === 'angulo') redibujar(); casosCorrea.pintar(); } });
  const catalogoAnclajes = fetch('api/anclajes').then(r => r.json()).then(d => {
    anclajes = d;
    for (const [id, grupo, inicial] of [['boton', 'botones', 'fender'], ['correa', 'correas', 'cuero']]) $(id).replaceChildren(...Object.entries(d[grupo]).map(([k, v]) => h('option', { value: k, selected: k === inicial }, v.nombre)));
    fuerza.preparar(d.situaciones); ponerBoton(); casosCorrea.pintar();
  }).catch(() => {});
  const num = id => Number(String($(id).value).replace(',', '.'));
  function ponerBoton() { const b = anclajes.botones[$('boton').value]; for (const k of ['cabeza', 'cuello', 'hueco']) $(`b-${k}`).value = es(b[k]); $('boton-nota').textContent = b.medido; }
  function entorno(extra) {
    const c = montaje?.piezas.find(p => p.id === montaje.anclaje.cuerpo); c?.malla.geometry.computeBoundingBox(); const b = c?.malla.geometry.boundingBox;
    const lado = extra?.lado || 'fondo', borde = { fondo: -b.min.y, abertura: b.max.y, izquierda: -b.min.x, derecha: b.max.x }[lado];
    return { cabeza: num('b-cabeza') || 14, cuello: num('b-cuello') || 7, hueco: num('b-hueco') || 7, grosor: anclajes.correas[$('correa').value].grosor, angulo: fuerza.angulo, asiento: montaje.anclaje.asiento, ancho: anclajes.ancho_correa, borde, ...extra };
  }
  const redibujar = () => { if (montaje?.anclaje && !vista) montaje.entorno(entorno()); };
  $('boton').onchange = () => { ponerBoton(); redibujar(); casosCorrea.pintar(); };
  for (const id of ['correa', 'b-cabeza', 'b-cuello', 'b-hueco']) $(id).onchange = () => { redibujar(); casosCorrea.pintar(); };
  const casosCorrea = crearCasos($('casos-correa'), {
    toast, falta: 'Revisa las medidas del botón.', nombreEstudio: (n, m) => `${$('subtitulo').textContent} con la correa${n > 1 ? ` · ${n} casos` : ''}`, alLanzar: lanzado,
    actual() { if (!montaje?.anclaje || !anclajes) return null; const d = { boton: $('boton').value, correa: $('correa').value, peso: fuerza.peso, factor: fuerza.golpe, angulo: fuerza.angulo, cabeza: num('b-cabeza'), cuello: num('b-cuello'), hueco: num('b-hueco') }; return d.cabeza && d.cuello && d.hueco ? { texto: `${es(fuerza.kg, 1)} kg a ${es(fuerza.angulo, 0)}°, botón ${$('boton').selectedOptions[0].textContent.split(' (')[0]}, ${$('correa').selectedOptions[0].textContent.split(' (')[0].toLowerCase()}`, datos: d } : null; },
    montar: d => ({ tipo: 'anclaje', montaje: montaje.carpeta, ...d }),
    alCargar(d) { fuerza.fijar({ peso: d.peso, golpe: d.factor, angulo: d.angulo }); $('boton').value = d.boton; $('correa').value = d.correa; ponerBoton(); for (const k of ['cabeza', 'cuello', 'hueco']) $(`b-${k}`).value = es(d[k]); redibujar(); },
  });

  const sePuedeMedir = a => a?.claves && Object.keys(a.claves).length && a.tolerancias !== false;
  $('comprobar').onclick = () => {
    const mm = Number($('error-impresora').value.replace(',', '.'));
    const a = sePuedeMedir(anim) ? anim : montaje.lista.find(sePuedeMedir); lanzar({ tipo: 'tolerancias', montaje: montaje.carpeta, animacion: a.id, error_impresora: mm, nombre: `Holguras · ${a.nombre}` });
  };

  // ---------- Zonas del ensayo de esfuerzo
  const COLOR = { fijar: '#3f7fd0', fuerza: '#c2281c' };
  const LADO_PIEZA = { izquierda: [0, 0, 'Todo el lado izquierdo'], derecha: [0, 1, 'Todo el lado derecho'], frente: [1, 0, 'Todo el frente'], detras: [1, 1, 'Todo lo de detrás'], abajo: [2, 0, 'Todo lo de abajo'], arriba: [2, 1, 'Todo lo de arriba'] };
  const SENTIDOS = { empujar: ['Empujar', 'empujando'], tirar: ['Tirar', 'tirando'], '-z': ['Abajo', 'hacia abajo'], z: ['Arriba', 'hacia arriba'], '-x': ['Izquierda', 'hacia la izquierda'], x: ['Derecha', 'hacia la derecha'], '-y': ['Adelante', 'hacia delante'], y: ['Atrás', 'hacia atrás'], vista: ['Como miro ahora', 'en una dirección propia'] };
  const EJE = { x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0], z: [0, 0, 1], '-z': [0, 0, -1] };
  let paso = 'fijar', marcar = 'superficie', sentidoFuerza = 'empujar', vectorPropio = [0, 0, -1], caras = null, carasDe = null, encima = null;
  const lasCaras = () => { const g = pieza().mesh.geometry; if (carasDe !== g) { caras?.soltar(); caras = crearCaras(g); carasDe = g; } return caras; };
  function mundo(p) { const { mesh, pivote } = pieza(); return mesh.localToWorld(new THREE.Vector3(...p).sub(pivote)); }
  const tinte = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const deCara = (geometria, color, opacidad) => { const o = new THREE.Mesh(geometria, tinte(color, opacidad)); const { mesh } = pieza(); mesh.updateMatrixWorld(true); o.matrixAutoUpdate = false; o.matrix.copy(mesh.matrixWorld); o.userData.prestada = true; return o; };
  function vaciarMarcas() { marcas.traverse(o => { if (!o.userData.prestada) o.geometry?.dispose(); o.material?.dispose?.(); }); marcas.clear(); }
  function flecha(punto, d) { const { mesh } = pieza(), L = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).length() * .22; const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: COLOR.fuerza });
    const palo = new THREE.Mesh(new THREE.CylinderGeometry(L * .022, L * .022, L * .72, 12), m), punta = new THREE.Mesh(new THREE.ConeGeometry(L * .075, L * .28, 20), m); palo.position.y = -L * .64; punta.position.y = -L * .16; g.add(palo, punta); g.position.copy(punto); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); return g; }
  function direccion(z) {
    const v = sentidoFuerza === 'vista' ? new THREE.Vector3(...vectorPropio) : EJE[sentidoFuerza] ? new THREE.Vector3(...EJE[sentidoFuerza]) : new THREE.Vector3(...z.normal).multiplyScalar(sentidoFuerza === 'empujar' ? -1 : 1);
    return v.transformDirection(pieza().mesh.matrixWorld);
  }
  const cuantas = k => zonas.filter(z => z.tipo === k), etiqueta = z => z.cara ? LADO_PIEZA[z.cara][2] : z.superficie ? `Cara de ${es(z.area, z.area < 10 ? 1 : 0)} mm²` : `Punto, radio ${es(z.radio, 1)} mm`;
  function pintarZonas() {
    vaciarMarcas(); const enPaso = tarea() === 'resistencia' && !montaje && !resultado;
    const activo = enPaso ? cuerpoActivo() : null; $('varias').hidden = !enPaso || lasCaras().piezas < 2; if (enPaso) $('varias').textContent = `Este archivo trae ${lasCaras().piezas} piezas sueltas. ${activo === null ? 'Se prueba una: la primera en la que hagas clic.' : 'Se prueba la que has elegido; para cambiar, quita las zonas marcadas.'}`;
    if (activo !== null && lasCaras().piezas > 1) { const o = deCara(lasCaras().resto(activo), getComputedStyle(viewport).backgroundColor, .8); o.userData.prestada = false; marcas.add(o); }
    for (const z of enPaso ? zonas : []) {
      if (z.superficie) marcas.add(deCara(lasCaras().de(z.triangulo).geometria, COLOR[z.tipo], .72));
      else { const b = new THREE.Mesh(z.cara ? new THREE.BoxGeometry(...z.caja) : new THREE.SphereGeometry(z.radio, 28, 18), tinte(COLOR[z.tipo], .45)); b.position.copy(mundo(z.centro)); b.quaternion.copy(pieza().mesh.quaternion); marcas.add(b); }
      if (z.tipo === 'fuerza') marcas.add(flecha(mundo(z.centro), direccion(z)));
    }
    marcas.visible = true;
    for (const k of ['fijar', 'fuerza']) $(`lista-${k}`).replaceChildren(...zonas.map((z, i) => z.tipo === k && h('li', {}, h('i', { class: k === 'fijar' ? 'fija' : 'fuerza' }), h('span', {}, etiqueta(z)), h('button', { type: 'button', class: 'quitar', 'aria-label': `Quitar ${etiqueta(z).toLowerCase()}`, onclick: () => { zonas.splice(i, 1); pintarZonas(); } }, '×'))).filter(Boolean));
    for (const p of $('ensayo').querySelectorAll('.paso')) {
      const k = p.dataset.paso, abierto = k === paso, n = k === 'calcular' ? 0 : cuantas(k).length; p.toggleAttribute('data-abierto', abierto); p.toggleAttribute('data-hecho', n > 0); p.querySelector('.paso-cab').setAttribute('aria-expanded', abierto);
      p.querySelector('.paso-cab small').textContent = k === 'fijar' ? (n ? `${n} ${n === 1 ? 'zona' : 'zonas'}` : '') : k === 'fuerza' && n ? textoFuerza() : '';
      const s = p.querySelector('.siguiente'); if (s) s.disabled = !n;
    }
    pintando = enPaso && paso !== 'calcular' ? paso : null; encima = null; viewport.classList.toggle('eligiendo', !!pintando);
    $('pista').textContent = !pintando ? '' : cuantas(pintando).length ? '' : pintando === 'fijar' ? 'Haz clic en la cara que está sujeta' : 'Haz clic en la cara que recibe la fuerza'; $('pista').hidden = !$('pista').textContent;
    casosPieza.pintar();
  }
  function irPaso(k) { paso = k; const sitio = $('ensayo').querySelector(k === 'fuerza' ? '.sitio-marcar' : '[data-paso=fijar] #lista-fijar'); if (k === 'fuerza') sitio.append($('marcar')); else if (k === 'fijar') sitio.after($('marcar')); pintarZonas(); }
  for (const p of $('ensayo').querySelectorAll('.paso')) p.querySelector('.paso-cab').onclick = () => irPaso(p.dataset.paso);
  for (const b of $('ensayo').querySelectorAll('.siguiente')) b.onclick = () => irPaso(b.dataset.ir);
  for (const b of $('marcar').querySelectorAll('[data-marcar]')) b.onclick = () => { marcar = b.dataset.marcar; for (const x of $('marcar').querySelectorAll('[data-marcar]')) { x.classList.toggle('selected', x === b); x.setAttribute('aria-pressed', x === b); } $('punto-tam').hidden = marcar !== 'punto'; };
  const cuerpoActivo = () => zonas.find(z => z.cuerpo !== undefined)?.cuerpo ?? null, esOtra = hit => cuerpoActivo() !== null && lasCaras().cuerpo(hit.faceIndex) !== cuerpoActivo();
  function sobre(hit) {
    if (hit && pintando && esOtra(hit)) hit = null;
    const cara = hit && pintando && marcar === 'superficie' ? lasCaras().de(hit.faceIndex) : null; if ((encima?.id ?? null) === (cara?.id ?? null)) return;
    if (encima) { encima.malla.removeFromParent(); encima.malla.material.dispose(); encima = null; }
    if (cara) { const o = deCara(cara.geometria, COLOR[pintando], .38); marcas.add(o); encima = { id: cara.id, malla: o }; }
  }
  // Una zona puede estar sujeta o recibir la fuerza, no las dos cosas. Otro clic en la misma cara la quita.
  function clic(hit) {
    const { mesh, pivote } = pieza(), centro = mesh.worldToLocal(hit.point.clone()).add(pivote).toArray(), normal = hit.face.normal.toArray(), cuerpo = lasCaras().cuerpo(hit.faceIndex);
    if (esOtra(hit)) return toast('Esa es otra pieza del archivo. Para probarla, quita antes las zonas marcadas.');
    if (marcar === 'superficie') {
      const c = lasCaras().de(hit.faceIndex), ya = zonas.find(z => z.superficie === c.id + 1), lisa = c.normal.length() > .5; zonas = zonas.filter(z => z !== ya);
      if (ya?.tipo !== pintando) zonas.push({ tipo: pintando, cuerpo, superficie: c.id + 1, triangulo: hit.faceIndex, centro, normal: lisa ? c.normal.clone().normalize().toArray() : normal, cerrada: !lisa, area: c.area });
    } else zonas.push({ tipo: pintando, cuerpo, centro, radio: Number($('radio-zona').value), normal });
    pintarZonas();
  }
  $('zona-cara').onchange = () => {
    const cara = $('zona-cara').value; $('zona-cara').value = ''; if (!cara || paso === 'calcular') return;
    const tipo = paso, { mesh, pivote } = pieza(), [eje, lado] = LADO_PIEZA[cara]; mesh.geometry.computeBoundingBox();
    const cc = lasCaras(), activo = cuerpoActivo(), varias = cc.piezas > 1; if (varias && activo === null) return toast('Hay varias piezas en el archivo: haz clic antes en la que quieras probar.');
    const b = (varias ? cc.cajaDe(activo) : mesh.geometry.boundingBox.clone()).translate(pivote), dentro = varias && zonas.find(z => z.cuerpo === activo && z.superficie || z.radio)?.centro, centro = b.getCenter(new THREE.Vector3()).toArray(), caja = b.getSize(new THREE.Vector3()).toArray(), normal = [0, 0, 0]; normal[eje] = lado ? 1 : -1; centro[eje] = (lado ? b.max : b.min).getComponent(eje);
    caja[eje] = Math.max(...caja) * .02; zonas = zonas.filter(z => z.cara !== cara); zonas.push({ tipo, cara, centro, caja, normal, ...varias && { cuerpo: activo, dentro: dentro || zonas.find(z => z.dentro)?.dentro } }); pintarZonas();
  };
  $('radio-zona').oninput = () => { const v = Number($('radio-zona').value); $('radio-zona-v').value = `${es(v, 1)} mm`; const u = zonas.at(-1); if (u?.radio && u.tipo === paso) u.radio = v; pintarZonas(); };
  $('direccion').replaceChildren(...Object.entries(SENTIDOS).map(([k, [n]]) => h('button', { type: 'button', 'data-k': k, onclick: () => ponerSentido(k) }, n)));
  function ponerSentido(k, vector) {
    if (k === 'vista') { const { mesh } = pieza(); vectorPropio = vector || sentido().transformDirection(mesh.matrixWorld.clone().invert()).toArray().map(x => +x.toFixed(4)); }
    sentidoFuerza = k; for (const b of $('direccion').children) b.setAttribute('aria-pressed', b.dataset.k === k); pintarZonas();
  }
  const valorCarga = () => Number($('valor-carga').value.trim().replace(',', '.'));
  const textoFuerza = () => `${es(valorCarga())} ${$('que-carga').value} ${SENTIDOS[sentidoFuerza][1]}`;
  function ayudaCarga() { const v = valorCarga(), q = $('que-carga').value; $('ayuda-carga').textContent = !(v > 0) ? 'Escribe un número mayor que cero.' : q === 'mm' ? 'Calcula qué fuerza hace falta para moverla esa distancia.' : q === 'kg' ? `Son ${es(v * 9.81, 0)} N.` : `Son ${es(v / 9.81, 1)} kg.`; }
  $('que-carga').onchange = () => { const v = valorCarga(), antes = $('que-carga').dataset.antes || 'kg', q = $('que-carga').value; if (v > 0) $('valor-carga').value = q === 'mm' ? '1' : antes === 'mm' ? (q === 'kg' ? '5' : '50') : q === antes ? $('valor-carga').value : es(q === 'N' ? v * 9.81 : v / 9.81, 1).replace(/\./g, ''); $('que-carga').dataset.antes = q; ayudaCarga(); pintarZonas(); };
  ayudaCarga();
  const enviarZona = z => z.cara ? { cara: z.cara, ...z.dentro && { cuerpo: z.dentro.map(c => +c.toFixed(3)) } } : z.superficie ? { superficie: { punto: z.centro.map(c => +c.toFixed(4)) } } : { esfera: { centro: z.centro.map(c => +c.toFixed(3)), radio: z.radio } };
  const casosPieza = crearCasos($('casos-pieza'), {
    otras: () => ({ ...otrasPiezas(rutaPieza), subir: async f => { toast('Subiendo la pieza…'); const r = await fetch(`api/piezas/${encodeURIComponent(f.name)}`, { method: 'PUT', body: f }), d = await r.json(); if (!r.ok) throw new Error(d.error); return { ruta: d.ruta, nombre: f.name.replace(/\.(stl|obj)$/i, ''), donde: 'subida ahora' }; } }),
    toast, falta: 'Falta marcar dónde está sujeta y dónde recibe la fuerza.', nombreEstudio: n => `${$('titulo').textContent}${n > 1 ? ` · ${n} casos` : ''}`, alLanzar: lanzado, alGuardar: () => irPaso('fuerza'),
    actual() {
      const valor = valorCarga(); if (!(valor > 0) || !['fijar', 'fuerza'].every(k => cuantas(k).length)) return null;
      return { texto: textoFuerza(), datos: { valor, que: $('que-carga').value, sentido: sentidoFuerza, vector: vectorPropio, zonas: zonas.map(z => ({ ...z })) } };
    },
    async antes() {
      const { mesh } = pieza(); if (Math.abs(mesh.scale.x - 1) > 1e-6) toast('Se calcula el archivo original, sin el cambio de escala.');
      if (!propia || rutaPieza) return;
      // Un archivo de este dispositivo: se sube una vez para poder calcularlo.
      toast('Subiendo la pieza…'); rutaPieza = (await enviar('api/piezas', { nombre: propia.name, datos: await new Promise((b, m) => { const l = new FileReader(); l.onload = () => b(l.result.split(',')[1]); l.onerror = m; l.readAsDataURL(propia); }) })).ruta;
    },
    montar(d) {
      const f = d.zonas.filter(z => z.tipo === 'fuerza'), mm = d.que === 'mm', v = (d.que === 'kg' ? d.valor * 9.81 : d.valor) / (mm ? 1 : f.length);
      // En una pared que se cierra sobre sí misma, «empujar» solo tiene sentido hacia el lado en el que se hizo clic.
      const hacia = z => d.sentido === 'vista' ? d.vector : z.cerrada && ['empujar', 'tirar'].includes(d.sentido) ? z.normal.map(x => +(d.sentido === 'empujar' ? -x : x).toFixed(4)) : d.sentido;
      return { tipo: 'esfuerzo', pieza: rutaPieza, fijar: d.zonas.filter(z => z.tipo === 'fijar').map(enviarZona), cargas: f.map(z => ({ zona: enviarZona(z), [mm ? 'desplazamiento' : 'fuerza']: +v.toFixed(3), direccion: hacia(z), normal: z.normal })) };
    },
    alCargar(d) { zonas = d.zonas.map(z => ({ ...z })); $('que-carga').value = $('que-carga').dataset.antes = d.que; $('valor-carga').value = String(d.valor).replace('.', ','); ayudaCarga(); ponerSentido(d.sentido, d.vector); irPaso('fuerza'); },
  });
  ponerSentido('empujar');
  $('valor-carga').oninput = () => { ayudaCarga(); const n = $('ensayo').querySelector('[data-paso=fuerza] small'); if (cuantas('fuerza').length) n.textContent = textoFuerza(); casosPieza.pintar(); };
  const historial = crearHistorial($('historial'), { toast, objeto: () => montaje ? montaje.carpeta : rutaPieza, irAEstudio, abrir(id) { alAbrir(id); api.simulacion(id); } });
  const objeto = () => montaje ? montaje.carpeta : rutaPieza;
  // Un solo ensayo se abre directamente; si son varios, van apareciendo en la lista.
  function lanzado(e) {
    if (e.total === 1) { alAbrir(e.simulaciones[0], objeto()); return api.simulacion(e.simulaciones[0]); }
    toast(e.hechos === e.total ? 'Ya estaban calculados.' : 'En marcha. Los resultados irán apareciendo en la lista.'); historial.leer().then(() => $('historial').scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  // ---------- Lanzar y seguir
  async function lanzar(p) {
    try {
      const e = await pedir('api/simulaciones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
      // Es la misma pieza que ya está en pantalla: se conserva la cámara y lo que hubiera marcado.
      alAbrir(e.id, objeto()); api.simulacion(e.id);
    } catch (err) { toast(err.message); }
  }
  async function seguir(id, mio) {
    for (;;) {
      const s = await pedir(`api/simulaciones/${id}`); if (mio !== turno) return null;
      if (s.estado === 'listo' || s.estado === 'error') return s;
      $('resultado').hidden = false; document.body.dataset.resultado = 'espera'; $('resultado-nombre').textContent = s.nombre; $('resultado-informe').hidden = $('resultado-borrar').hidden = true;
      $('resultado-cuerpo').replaceChildren(h('p', { class: 'espera', role: 'status' }, s.estado === 'en-cola' ? 'En espera: hay otro ensayo delante.' : s.rotura ? 'Rompiendo la pieza paso a paso. Suele tardar de uno a tres minutos; puedes salir y volver luego.' : 'Calculando. La primera vez con cada pieza hay que hacer la malla y puede tardar uno o dos minutos; después, menos.'));
      await new Promise(r => setTimeout(r, 1200)); if (mio !== turno) return null;
    }
  }

  // ---------- Resultados
  const dato = (n, v) => h('div', {}, h('dt', {}, n), h('dd', {}, v));
  function veredicto(s) { return h('p', { class: `veredicto ${TONO[s.resultado.veredicto]}` }, VEREDICTO[s.resultado.veredicto]); }
  async function mostrar(s, mio) {
    resultado = s; $('resultado').hidden = false; document.body.dataset.resultado = s.tipo; $('resultado-nombre').textContent = s.nombre; $('resultado-borrar').hidden = false; $('pista').hidden = true; pintando = null; viewport.classList.remove('eligiendo'); vaciarMarcas();
    $('resultado-borrar').onclick = async () => { if (!confirm(`¿Borrar el ensayo «${s.nombre}»?`)) return; try { await pedir(`api/simulaciones/${s.id}`, { method: 'DELETE' }); salirDeResultado(); pintarZonas(); historial.leer(); } catch (e) { toast(e.message); } };
    $('resultado-informe').hidden = s.tipo === 'tolerancias' || s.estado === 'error'; $('resultado-informe').onclick = async () => { try { irAEstudio((await enviar('api/estudios', { nombre: s.nombre, simulaciones: [s.id] })).id); } catch (e) { toast(e.message); } };
    if (s.estado === 'error') { $('resultado-cuerpo').replaceChildren(h('p', { class: 'veredicto mal' }, 'No se pudo calcular'), h('p', {}, s.error)); return; }
    if (s.resultado.rotura) return partir(s, mio);
    return s.tipo === 'esfuerzo' ? esfuerzo(s, mio) : s.tipo === 'anclaje' ? correa(s, mio) : tolerancias(s);
  }

  // Qué ha calculado esto y si el segundo motor está de acuerdo.
  function lineaMotor(r) {
    const m = r.motor; if (!m) return h('p', { class: 'nota' }, 'Este ensayo es anterior al cambio de motor, y en esquinas y agujeros daba menos tensión de la real. Vuelve a lanzarlo.');
    const c = m.contraste, dif = c && Math.max(Math.abs(c.desplazamiento), 0);
    return h('p', { class: 'ayuda motor' }, `Calculado con ${m.nombre}${m.version ? ` ${m.version}` : ''}. `, c && (dif > 20 ? `El segundo motor se aparta un ${es(dif, 0)} %. ` : `Un segundo motor da la misma deformación con un ${es(dif, 1)} % de diferencia. `), h('a', { href: '?validacion' }, 'Cómo se comprueba'));
  }

  async function esfuerzo(s, mio) {
    const r = s.resultado, f = await datosBin(`api/simulaciones/${s.id}/malla.bin`); if (mio !== turno) return;
    const n = f.length / 7, base = new Float32Array(n * 3), u = new Float32Array(n * 3), v = new Float32Array(n), col = new Float32Array(n * 3), g = new THREE.BufferGeometry(), c = new THREE.Color();
    for (let i = 0; i < n; i++) { base.set(f.subarray(i * 7, i * 7 + 3), i * 3); u.set(f.subarray(i * 7 + 3, i * 7 + 6), i * 3); v[i] = f[i * 7 + 6]; }
    g.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    malla = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide })); malla.castShadow = true; malla.matrixAutoUpdate = false; malla.userData.pieza = true;
    const { mesh, pivote } = pieza(); mesh.updateMatrixWorld(true); malla.matrix.copy(mesh.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(-pivote.x, -pivote.y, -pivote.z));
    scene.add(malla); ocultarPiezas(true);
    const caja = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getSize(new THREE.Vector3()), tope = Math.max(1, Math.min(200, .12 * Math.max(caja.x, caja.y, caja.z) / Math.max(r.desplazamiento_max, 1e-6)));
    const colorear = que => {
      for (let i = 0; i < n; i++) enRampa(que === 'tension' ? v[i] / r.tension : Math.hypot(u[i * 3], u[i * 3 + 1], u[i * 3 + 2]) / r.desplazamiento_max, c).toArray(col, i * 3);
      g.attributes.color.needsUpdate = true;
      $('leyenda').replaceChildren(h('span', {}, '0'), h('i'), h('span', {}, que === 'tension' ? `${es(r.tension, 1)} MPa` : `${es(r.desplazamiento_max)} mm`));
      for (const b of $('colorear').children) b.classList.toggle('selected', b.dataset.que === que);
    };
    const doblar = k => { const p = g.attributes.position.array; for (let i = 0; i < p.length; i++) p[i] = base[i] + u[i] * k; g.attributes.position.needsUpdate = true; };
    let escala = Math.min(tope, Math.max(1, Math.round(tope / 2)));
    deforma = { fase: 0, activa: !matchMedia('(prefers-reduced-motion: reduce)').matches, paso: dt => { deforma.fase += dt; doblar(escala * (1 - Math.cos(deforma.fase * 2.2)) / 2); } };
    const rango = h('input', { type: 'range', min: 1, max: Math.ceil(tope), value: escala, 'aria-label': 'Exageración de la deformación', oninput: e => { escala = Number(e.target.value); salida.value = `×${escala}`; if (!deforma.activa) doblar(escala); } }), salida = h('output', {}, `×${escala}`);
    const animar = h('button', { class: 'boton', onclick: () => { deforma.activa = !deforma.activa; animar.textContent = deforma.activa ? 'Parar' : 'Animar'; if (!deforma.activa) doblar(escala); } }, deforma.activa ? 'Parar' : 'Animar');
    if (!deforma.activa) doblar(escala);
    const c0 = r.cargas[0], fuerza = r.cargas.reduce((a, x) => a + x.newtons, 0), mm = r.cargas.some(x => x.tipo === 'desplazamiento');
    $('resultado-cuerpo').replaceChildren(veredicto(s),
      h('p', {}, mm ? `Hacen falta unos ${es(fuerza / 9.81, 1)} kg (${es(fuerza, 1)} N) para mover la zona ${es(c0.mm)} mm.` : r.fuerza_limite ? `Con ${es(fuerza / 9.81, 1)} kg usa el ${es(100 / r.seguridad, 0)} % de su resistencia. Su límite está hacia ${es(r.fuerza_limite / 9.81, 1)} kg (${es(r.fuerza_limite, 0)} N).` : ''),
      h('dl', {}, dato('Margen de seguridad', es(r.seguridad)), dato('Tensión', `${es(r.tension, 1)} de ${r.material.resistencia} MPa`), r.material.capas !== false && dato('Entre capas', `${es(r.tension_capas, 1)} de ${r.material.entre_capas} MPa`), dato('Se mueve', `${es(r.desplazamiento_max)} mm`), dato('Se estira', `${es(r.deformacion)} %`), dato('Material', r.material.nombre), r.capas && r.capas !== 'z' && r.material.capas !== false && dato('Capas', r.capas === 'x' ? 'impresa de lado' : 'impresa de pie')), lineaMotor(r),
      h('div', { class: 'field-label' }, 'Color'), h('div', { class: 'segmentos', id: 'colorear', role: 'group' }, h('button', { 'data-que': 'tension', onclick: () => colorear('tension') }, 'Tensión'), h('button', { 'data-que': 'movimiento', onclick: () => colorear('movimiento') }, 'Movimiento')),
      h('div', { class: 'field-label' }, 'Deformación exagerada', salida), h('div', { class: 'con-boton' }, rango, animar),
      r.material.fragil !== false && botonRotura(s), ...r.avisos.map(a => h('p', { class: 'nota' }, a)), h('p', { class: 'ayuda' }, 'Estimación con la pieza maciza y sin golpes ni desgaste. Compara versiones con ella; no sustituye a una prueba real.'));
    colorear('tension');
    senalar(s);
  }
  // Sobre un resultado solo se dibujan las flechas de la fuerza, para no tapar los colores.
  function senalar(s) {
    vaciarMarcas(); marcas.visible = true; const { mesh, pivote } = pieza(); mesh.geometry.computeBoundingBox(); const b = mesh.geometry.boundingBox.clone().translate(pivote);
    s.peticion.cargas.forEach((c, i) => {
      const z = c.zona || {}, d = s.resultado.cargas[i]?.direccion; let p = s.resultado.cargas[i]?.punto || z.esfera?.centro || z.superficie?.punto; if (!p && z.cara) { const [eje, lado] = LADO_PIEZA[z.cara]; if (z.cuerpo && lasCaras().piezas > 1) { let k = null, menos = Infinity; for (let t = 0; t < mesh.geometry.attributes.position.count / 3; t++) { const q = lasCaras().cuerpo(t); if (q === k) continue; const d = lasCaras().cajaDe(q).translate(pivote).distanceToPoint(new THREE.Vector3(...z.cuerpo)); if (d < menos) { menos = d; k = q; } } b.copy(lasCaras().cajaDe(k).translate(pivote)); } p = b.getCenter(new THREE.Vector3()).toArray(); p[eje] = (lado ? b.max : b.min).getComponent(eje); }
      if (p && d) marcas.add(flecha(mundo(p), new THREE.Vector3(...d).transformDirection(mesh.matrixWorld)));
    });
  }

  // La cámara se coloca sola la primera vez; después se respeta donde la haya dejado el usuario.
  function encuadrarUna() { if (montaje.encuadrado) return; montaje.encuadrado = true; encuadrar(); }
  // ---------- Rotura
  let quiebra = null;
  function quitarQuiebra() { if (!quiebra) return; quiebra.r.soltar(); quiebra.extra?.grupo.removeFromParent(); quiebra.extra?.grupo.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose?.(); }); if (montaje) { montaje.grupo.visible = true; montaje.piezas.forEach(p => { p.malla.visible = true; }); montaje.grupo.position.set(0, 0, 0); } quiebra = null; }
  function ponerQuiebra(t) {
    const q = quiebra; if (!q) return; q.t = Math.min(1, Math.max(0, t)); q.r.poner(q.t); q.barra.value = Math.round(q.t * 1000);
    if (q.extra) { q.extra.poner(Math.min(1, q.t / CARGA * 3)); montaje.grupo.position.set(...q.r.base); }
    q.grafica?.(q.r.mm, q.r.actual); q.lectura.textContent = `${es(q.r.actual / 9.81, 1)} kg`; q.fase.textContent = q.t < CARGA ? 'Sube la fuerza' : q.t < CORRE ? 'Avanza la grieta' : q.parte ? 'Se separa' : 'Ya no aguanta más';
  }
  async function partir(s, mio) {
    const x = s.resultado.rotura, r = await cargarRotura(s.id, x); if (mio !== turno) return r.soltar();
    let extra = null;
    if (s.tipo === 'anclaje') {
      const res = s.resultado; marcha(false); await montaje.elegir(null); montaje.piezas.forEach(p => { p.malla.matrix.identity(); p.malla.matrixWorldNeedsUpdate = true; p.malla.visible = p.id !== res.pieza; }); scene.add(r.malla);
      extra = crearAnclaje(entorno({ ...res.boton, grosor: res.grosor, angulo: res.angulo, lado: res.lado, centro: res.centro, transparente: true })); scene.add(extra.grupo); $('titulo').textContent = 'Rotura con la correa puesta';
    } else { const { mesh, pivote } = pieza(); mesh.updateMatrixWorld(true); r.malla.matrixAutoUpdate = false; r.malla.matrix.copy(mesh.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(-pivote.x, -pivote.y, -pivote.z)); scene.add(r.malla); ocultarPiezas(true); senalar(s); }
    r.malla.userData.pieza = r.malla.userData.sinLineas = true;
    const play = h('button', { class: 'boton principal', onclick: () => { if (!quiebra.anda && quiebra.t >= 1) ponerQuiebra(0); quiebra.anda = !quiebra.anda; play.textContent = quiebra.anda ? 'Parar' : 'Romper'; } }, 'Parar'), barra = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Momento de la rotura', oninput: () => { quiebra.anda = false; play.textContent = 'Romper'; ponerQuiebra(barra.value / 1000); } }), lectura = h('output', { class: 'lectura' }), fase = h('p', { class: 'ayuda' });
    quiebra = { r, extra, t: 0, anda: true, play, barra, lectura, fase, parte: x.parte, espera: 0 };
    $('barra-rotura').replaceChildren(play, barra, lectura, fase); document.body.dataset.resultado = 'rotura';
    const kg = x.pico / 9.81, sueltos = x.trozos.filter(t => t.suelto), que = s.tipo === 'anclaje' ? `Se parte el ${s.resultado.pieza === montaje.anclaje.pestillo ? 'pestillo' : 'cuerpo'}, tirando ${LADO[s.resultado.lado].toLowerCase()}.` : '';
    const pedido = s.tipo === 'anclaje' ? s.resultado.tension_correa : s.resultado.cargas.reduce((a, c) => a + Math.abs(c.newtons), 0);
    $('resultado-cuerpo').replaceChildren(h('p', { class: `veredicto ${pedido >= x.pico ? 'mal' : pedido > .5 * x.pico ? 'pend' : 'bien'}` }, `Rompe a ${es(kg, 1)} kg`),
      h('p', {}, `${que} Nace ${x.nace} y se parte ${x.donde}, ${x.entre_capas > .5 ? 'despegándose entre capas' : 'atravesando las capas'}.`),
      h('p', {}, pedido >= x.pico ? `Con tu fuerza de ${es(pedido / 9.81, 1)} kg se rompe.` : `Con tu fuerza de ${es(pedido / 9.81, 1)} kg no llega a romper: va al ${es(pedido / x.pico * 100, 0)} %.`),
      grafica(x, pedido),
      h('dl', {}, dato('Fuerza de rotura', `${es(x.pico, 0)} N`), dato('Empieza a dañarse', `${es(x.inicio / 9.81, 1)} kg`), dato('Trozos sueltos', sueltos.length ? sueltos.map(t => `${es(t.porcentaje, 0)} %`).join(', ') : x.parte ? 'el lado cargado' : 'ninguno'), dato('Entre capas', `${es(x.entre_capas * 100, 0)} % de la grieta`), dato('Material', s.resultado.material.nombre)), h('p', { class: 'ayuda motor' }, 'Calculado con el motor propio de rotura. ', h('a', { href: '?validacion' }, 'Cómo se comprueba')),
      h('div', { class: 'field-label' }, 'Color'), h('div', { class: 'segmentos', role: 'group' }, ...[['tension', 'Tensión'], ['trozos', 'Trozos']].map(([k, n], i) => h('button', { class: i ? null : 'selected', onclick: e => { r.colorear(k); for (const b of e.currentTarget.parentNode.children) b.classList.toggle('selected', b === e.currentTarget); ponerQuiebra(quiebra.t); } }, n))),
      ...s.resultado.avisos.map(a => h('p', { class: 'nota' }, a)), h('p', { class: 'ayuda' }, 'Rotura en seco con la pieza maciza, sin golpes repetidos. El recorrido de la grieta es lo más fiable; la fuerza, orientativa (±20 %, suele quedarse corta).'));
    ponerQuiebra(0); if (s.tipo === 'anclaje') encuadrarUna();
  }
  // Fuerza y desplazamiento, con un punto que sigue a la animación.
  function grafica(x, pedido) {
    if (!Array.isArray(x.curva[0])) return h('p', { class: 'ayuda' }, 'Este ensayo es anterior a los informes. Pulsa «Informe» para recalcularlo con todos los datos.');
    const c = [[0, 0], ...x.curva], W = 260, H = 160, I = 36, D = 8, A = 10, B = 34, mx = Math.max(...c.map(p => p[0])) * 1.04, my = x.pico * 1.15, X = v => I + v / mx * (W - I - D), Y = v => H - B - v / my * (H - A - B), ns = 'http://www.w3.org/2000/svg';
    const s = (t, a, txt) => { const n = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); if (txt) n.textContent = txt; return n; }, paso = m => { const b = 10 ** Math.floor(Math.log10(m / 3)); return [1, 2, 5, 10].map(k => k * b).find(k => m / k <= 4); };
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'curva quieta', role: 'img', 'aria-label': `Fuerza y desplazamiento: máximo ${es(x.pico, 0)} N` });
    for (let v = 0; v <= my; v += paso(my)) svg.append(s('line', { x1: I, x2: W - D, y1: Y(v), y2: Y(v), class: 'rejilla' }), s('text', { x: I - 5, y: Y(v) + 4, 'text-anchor': 'end' }, es(v, 1)));
    for (let v = 0; v <= mx; v += paso(mx)) svg.append(s('text', { x: X(v), y: H - B + 14, 'text-anchor': 'middle' }, es(v, 3)));
    svg.append(s('text', { x: W - D, y: H - 4, 'text-anchor': 'end' }, 'Desplazamiento, mm'), s('text', { x: I + 4, y: A + 2 }, 'Fuerza, N')); if (pedido < my) svg.append(s('line', { x1: I, x2: W - D, y1: Y(pedido), y2: Y(pedido), class: 'limite' }));
    const punto = s('circle', { r: 5, class: 'punto' }); svg.append(s('polyline', { points: c.map(p => `${X(p[0])},${Y(p[1])}`).join(' '), class: 'serie' }), punto);
    quiebra.grafica = (mm, n) => { punto.setAttribute('cx', X(mm)); punto.setAttribute('cy', Y(n)); }; return svg;
  }
  const volverPartiendo = async s => { const p = { ...s.peticion, rotura: true, nombre: `Rotura · ${s.nombre.replace(/^Tensiones · /, '')}`.slice(0, 110) }; delete p.ensayo; delete p.origen; delete p.rampa; delete p.reutilizar; lanzar(p); };
  const botonRotura = s => h('button', { class: 'boton ancho', onclick: () => volverPartiendo(s) }, 'Ver cómo rompe');

  // ---------- Seguro montado en el bajo
  const LADO = { fondo: 'Por el fondo', abertura: 'Por la abertura', izquierda: 'Por la izquierda', derecha: 'Por la derecha' };
  let vista = null;
  function quitarVista() { if (!vista) return; for (const g of vista) { g.removeFromParent(); g.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose?.(); }); } vista = null; if (montaje) montaje.grupo.visible = true; }
  async function correa(s, mio) {
    // El formulario queda con los datos de este ensayo, listo para repetirlo cambiando algo.
    fuerza.fijar({ peso: s.resultado.peso, golpe: s.resultado.factor, angulo: s.resultado.angulo });
    for (const [id, v] of [['boton', s.peticion.boton], ['correa', s.peticion.correa]]) if ([...$(id).options].some(o => o.value === v)) $(id).value = v;
    for (const k of ['cabeza', 'cuello', 'hueco']) $(`b-${k}`).value = es(s.resultado.boton[k]); $('boton-nota').textContent = anclajes.botones[$('boton').value].medido; casosCorrea.pintar();
    const r = s.resultado, e = r.encaje, lugar = h('div', {}), mm = v => `${es(v)} mm`;
    const medidas = h('details', { class: 'mas' }, h('summary', {}, 'Cómo encaja'), h('dl', {}, dato('Juego del cuello', mm(e.holgura_cuello)), dato('Apoyo de la cabeza', `${mm(e.apoyo)} por lado`), dato('Sobra bajo la cabeza', mm(e.sobra)), dato('Botón', `Ø ${es(e.cabeza)} · cuello ${es(e.cuello)}`), dato('Hueco bajo la cabeza', mm(e.hueco)), dato('Correa', mm(e.correa))));
    if (r.veredicto === 'nocabe') { medidas.open = true; $('resultado-cuerpo').replaceChildren(veredicto(s), h('p', {}, r.motivo), medidas); return; }
    const lados = h('div', { class: 'lados', role: 'group', 'aria-label': 'Por dónde tira la correa' }, r.casos.map((c, i) => h('button', { 'data-lado': c.lado, onclick: () => ver(c) }, h('span', {}, LADO[c.lado]), h('strong', { class: TONO[c.seguridad >= 2 ? 'aguanta' : c.seguridad >= 1 ? 'justo' : 'falla'] }, `×${es(c.seguridad)}`))));
    const peor = r.casos[r.peor], bien = r.casos.reduce((a, b) => b.seguridad > a.seguridad ? b : a);
    $('resultado-cuerpo').replaceChildren(veredicto(s),
      h('p', {}, `La correa tira con ${es(r.tension_correa, 0)} N (${es(r.tension_correa / 9.81, 1)} kg: un bajo de ${es(r.peso)} kg${r.factor > 1 ? `, ${es(r.factor)} veces por el golpe` : ''}). En la peor postura llegaría al límite hacia ${es(r.limite_kg, 1)} kg.`),
      peor.lado !== bien.lado && h('p', {}, `Aguanta más tirando ${LADO[bien.lado].toLowerCase()} que ${LADO[peor.lado].toLowerCase()}: colócalo así.`),
      h('div', { class: 'field-label' }, 'Por dónde tira la correa'), lados, lugar, medidas, lineaMotor(r), botonRotura(s), ...r.avisos.map(a => h('p', { class: 'nota' }, a)),
      h('p', { class: 'ayuda' }, 'Supone que un solo botón aguanta todo el peso, con piezas macizas y sin desgaste. Es una estimación: pruébalo antes sin arriesgar el bajo.'));
    async function ver(c) {
      const f = await datosBin(`api/simulaciones/${s.id}/${c.lado}.bin`); if (mio !== turno) return;
      quitarVista(); marcha(false); montaje.grupo.visible = false;
      const n = f.length / 7, pos = new Float32Array(n * 3), u = new Float32Array(n * 3), col = new Float32Array(n * 3), k = new THREE.Color();
      for (let i = 0; i < n; i++) { pos.set(f.subarray(i * 7, i * 7 + 3), i * 3); u.set(f.subarray(i * 7 + 3, i * 7 + 6), i * 3); enRampa(f[i * 7 + 6] / c.tension, k).toArray(col, i * 3); }
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3)).setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
      const pieza3d = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide })); pieza3d.castShadow = pieza3d.userData.pieza = true;
      const a = crearAnclaje(entorno({ ...r.boton, grosor: r.grosor, angulo: r.angulo, lado: c.lado, centro: c.centro, transparente: true })); a.poner(1); vista = [pieza3d, a.grupo]; scene.add(...vista);
      deforma = { fase: 0, activa: !matchMedia('(prefers-reduced-motion: reduce)').matches, paso: dt => { deforma.fase += dt; const x = (1 - Math.cos(deforma.fase * 2.2)) / 2, p = g.attributes.position.array; for (let i = 0; i < p.length; i++) p[i] = pos[i] + u[i] * x; g.attributes.position.needsUpdate = true; a.poner(x); } };
      $('leyenda').replaceChildren(h('span', {}, '0'), h('i'), h('span', {}, `${es(c.tension, 1)} MPa`));
      for (const b of lados.children) b.setAttribute('aria-pressed', b.dataset.lado === c.lado);
      lugar.replaceChildren(h('dl', {}, dato('Falla antes', c.debil === 'pestillo' ? 'el pestillo' : 'el cuerpo'), dato('Tensión del cuerpo', `${es(c.cuerpo.tension, 1)} de ${r.material.resistencia} MPa`), c.pestillo && dato('Tensión del pestillo', `${es(c.pestillo.tension, 1)} de ${r.material.resistencia} MPa`), c.pestillo && dato('El pestillo cede', mm(c.pestillo.desplazamiento_max)), dato('Empuje hacia la cabeza', `${es(c.hacia_fuera, 0)} N`), dato('Empuje hacia el cuello', `${es(c.hacia_cuello, 0)} N`)));
    }
    await ver(peor); if (mio === turno) encuadrarUna();
  }

  let cursor = null;
  function moverCursor(x) { cursor?.(x); }
  function curva(p, limite) {
    // Una sola serie: la holgura mínima en cada momento. La línea discontinua es lo que se come la impresora.
    const W = 260, H = 132, I = 34, D = 8, A = 10, B = 22, ys = p.curva.map(q => q[1]), lo = Math.min(0, ...ys), hi = Math.max(limite * 1.3, ...ys.map(y => Math.min(y, Math.max(limite * 4, .6)))), X = x => I + x * (W - I - D), Y = y => A + (hi - Math.min(y, hi)) / (hi - lo) * (H - A - B);
    const ns = 'http://www.w3.org/2000/svg', s = (t, a, txt) => { const n = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); if (txt) n.textContent = txt; return n; };
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'curva', role: 'img', 'aria-label': `Holgura durante el movimiento: mínimo ${es(p.holgura)} mm al ${Math.round(p.momento * 100)} %` });
    for (const y of [lo, 0, hi].filter((v, i, a) => a.indexOf(v) === i)) svg.append(s('line', { x1: I, x2: W - D, y1: Y(y), y2: Y(y), class: 'rejilla' }), s('text', { x: I - 6, y: Y(y) + 4, 'text-anchor': 'end' }, es(y, 1)));
    svg.append(s('line', { x1: I, x2: W - D, y1: Y(limite), y2: Y(limite), class: 'limite' }), s('text', { x: I, y: H - 5 }, 'inicio'), s('text', { x: W - D, y: H - 5, 'text-anchor': 'end' }, 'final'));
    svg.append(s('polyline', { points: p.curva.map(q => `${X(q[0])},${Y(q[1])}`).join(' '), class: 'serie' }));
    const raya = s('line', { y1: A, y2: H - B, class: 'cursor' }), punto = s('circle', { r: 4, class: 'punto' }), rotulo = h('p', { class: 'dato' }); svg.append(raya, punto);
    cursor = x => { const q = p.curva.reduce((a, b) => Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a); raya.setAttribute('x1', X(q[0])); raya.setAttribute('x2', X(q[0])); punto.setAttribute('cx', X(q[0])); punto.setAttribute('cy', Y(q[1])); rotulo.textContent = `${Math.round(q[0] * 100)} % del movimiento: ${q[1] < 0 ? `se solapan ${es(-q[1])}` : es(q[1])} mm`; };
    const ir = e => { const b = svg.getBoundingClientRect(); marcha(false); ponerT(Math.min(1, Math.max(0, ((e.clientX - b.left) / b.width * W - I) / (W - I - D)))); };
    svg.onpointerdown = e => { svg.setPointerCapture(e.pointerId); ir(e); }; svg.onpointermove = e => { if (e.pointerType === 'mouse' || e.buttons) ir(e); };
    return [svg, rotulo];
  }
  const FRASE = { choca: p => `Se solapan ${es(-p.holgura)} mm: así no puede hacer el recorrido.`, forzado: (p, e) => `Hay ${es(p.holgura)} mm de hueco y un error de ${es(e)} mm por pared se come ${es(2 * e)}.`, presion: p => `Hueco de ${es(p.holgura)} mm: entra apretando.`, ajustado: p => `Quedan ${es(p.holgura)} mm de hueco en el punto más estrecho.`, holgado: p => `Quedan ${es(p.holgura)} mm de hueco en el punto más estrecho.` };
  function tolerancias(s) {
    const r = s.resultado, nombre = id => montaje?.piezas.find(p => p.id === id)?.nombre || id, peor = r.parejas[r.peor];
    ponerTarea('holguras'); const tam = Math.max(...montaje.caja().getSize(new THREE.Vector3()).toArray()), bola = new THREE.Mesh(new THREE.SphereGeometry(tam * .012, 20, 14), new THREE.MeshBasicMaterial({ color: '#c2281c', depthTest: false, transparent: true })); bola.renderOrder = 9; marcas.visible = true; marcas.add(bola);
    const enfocar = p => { bola.position.set(...p.punto); marcha(false); ponerT(p.momento); };
    $('resultado-cuerpo').replaceChildren(veredicto(s), h('p', {}, FRASE[peor.veredicto](peor, r.error_impresora)),
      ...(peor.curva.length > 1 ? curva(peor, 2 * r.error_impresora) : []),
      ...r.parejas.map(p => h('div', { class: 'pareja' }, h('button', { class: 'enlace', onclick: () => enfocar(p) }, `${nombre(p.piezas[0])} y ${nombre(p.piezas[1]).toLowerCase()}`), h('span', { class: TONO[p.veredicto] }, VEREDICTO[p.veredicto]),
        h('dl', {}, dato('Hueco más estrecho', `${es(p.holgura)} mm`), dato('Cada pared puede crecer', `${es(p.expansion_max)} mm`), p.se_mueve && dato('Juego a los lados', ['-x', '+x'].map(k => p.juego[k] === null ? 'libre' : es(p.juego[k])).join(' / ') + ' mm'), p.se_mueve && dato('Juego adelante y atrás', ['-y', '+y'].map(k => p.juego[k] === null ? 'libre' : es(p.juego[k])).join(' / ') + ' mm')))),
      h('p', { class: 'ayuda' }, `El punto rojo marca dónde está más justo. Por debajo de la línea discontinua (${es(2 * r.error_impresora)} mm) el error de la impresora puede hacer que rocen. Se mide en horizontal.`));
    enfocar(peor);
  }

  function cerrarResultado() {
    if (malla) { malla.removeFromParent(); malla.geometry.dispose(); malla.material.dispose(); malla = null; }
    ocultarPiezas(!!montaje); quitarQuiebra(); quitarVista(); deforma = null; cursor = null; resultado = null; vaciarMarcas(); $('resultado').hidden = true; delete document.body.dataset.resultado;
  }
  function cerrar() {
    marcha(false); cerrarResultado(); historial.reiniciar(); casosPieza.vaciar(); casosCorrea.vaciar(); zonas = []; pintando = null; paso = 'fijar'; montaje?.soltar(); montaje = null; anim = null; con = {}; ocultarPiezas(false); document.body.dataset.panel = 'pieza'; vaciarMarcas(); $('pista').hidden = true; viewport.classList.remove('eligiendo');
  }

  function salirDeResultado() { if (!document.body.dataset.resultado) return; turno++; const o = objeto(); cerrarResultado(); if (montaje && anim) { const a = anim = (tarea() === 'resistencia' && montaje.lista.find(x => x.extras?.some(e => e.tipo === 'anclaje'))) || anim; montaje.elegir(a).then(() => { ponerT(1); encuadrar(); }); montaje.encuadrado = false; $('titulo').textContent = a.nombre; } alAbrir(null, o); historial.marcar(''); }
  $('resultado-cerrar').onclick = () => { salirDeResultado(); pintarZonas(); };
  const api = {
    abrirMontaje, get activo() { return !!montaje; }, get eligiendo() { return !!pintando && !resultado; }, caja: () => quiebra?.extra ? quiebra.r.malla.geometry.boundingBox.clone().expandByScalar(quiebra.r.L * .4) : vista ? new THREE.Box3().setFromObject(vista[0]).expandByScalar(9) : montaje?.caja() || null,
    // La pieza ya está en pantalla: prepara el panel para ella.
    prepararPieza(ruta, archivo = null) { turno++; cerrar(); rutaPieza = ruta; propia = archivo; const { mesh } = pieza(), s = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()), r = Math.max(.5, Math.round(Math.max(s.x, s.y) * 1.2) / 10); $('radio-zona').max = Math.max(4, r * 4); $('radio-zona').value = r; $('radio-zona-v').value = `${es(r, 1)} mm`; irPaso('fijar'); ponerTarea(tarea()); historial.leer(); },
    get conCorrea() { return !!con.correa; }, get conHolguras() { return !!con.holguras; }, salirDeResultado, sobre, clic,
    escape() { if (encima) sobre(null); },
    alCambiarTarea(t, cambia) {
      if (!cambia) return pintarZonas(); pintarZonas(); if (!montaje || document.body.dataset.resultado) return;
      // «Resistencia» enseña el seguro ya puesto en el bajo.
      const a = t === 'resistencia' && montaje.lista?.find(x => x.extras?.some(e => e.tipo === 'anclaje')); if (a && anim !== a) elegirAnimacion(a).then(() => { marcha(false); ponerT(1); });
    },
    async simulacion(id) { const mio = ++turno; cerrarResultado(); document.body.dataset.resultado = 'espera'; ponerTarea(tarea() === 'holguras' ? 'holguras' : 'resistencia'); historial.marcar(id); const s = await seguir(id, mio); if (s && mio === turno) await mostrar(s, mio); },
    cancelar() { turno++; cerrar(); },
    tick(ahora) {
      const dt = antes ? Math.min(.08, (ahora - antes) / 1000) : 0; antes = ahora;
      if (deforma?.activa) deforma.paso(dt);
      if (quiebra?.anda && dt) { const q = quiebra; if (q.espera > 0) { q.espera -= dt; if (q.espera <= 0) ponerQuiebra(0); } else { ponerQuiebra(q.t + dt / (q.t < CARGA ? 7 : q.t < CORRE ? 10 : 6)); if (q.t >= 1) q.espera = 2.2; } }
      if (!andando || !dt) return;
      let x = t + dir * dt / (anim.duracion || 3);
      if (x >= 1 || x <= 0) { if (anim.ida_y_vuelta) { dir = x >= 1 ? -1 : 1; pausa = .7; } else x = x >= 1 ? 0 : x; }
      if (pausa > 0 && x > 0 && x < 1) { pausa -= dt; return; }
      ponerT(x, dt);
    },
  };
  return api;
}
