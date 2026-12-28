import MarkdownIt from 'markdown-it';
import { VEREDICTO, TONO } from './taller.js';
import { iniciarEstudios } from './estudio.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...hijos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) n[k] = v; else if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== '' && x !== false));
  return n;
};
const ESTADOS = { probada: 'Probada', 'sin-probar': 'Sin probar', falla: 'Falla', concepto: 'Concepto', superada: 'Superada' };
const codificar = ruta => ruta.split('/').map(encodeURIComponent).join('/');
const mm = p => p.mm ? p.mm.map(v => v.toLocaleString('es-ES', { maximumFractionDigits: 1 })).join(' × ') + ' mm' : '';
const peso = b => b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
const duracion = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const fecha = f => f && new Date(`${f}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const esMalla = a => a.ext === 'stl' || a.ext === 'obj';
const sinTildes = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const recordar = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const urlVersion = (p, v) => `?${new URLSearchParams({ proyecto: p.id, version: v.id })}`;
const urlPieza = a => `?${new URLSearchParams({ pieza: a.ruta })}`;

const urlMontaje = (v, a) => `?${new URLSearchParams({ montaje: v.carpeta, ...a && { anim: a.id } })}`;
const urlSim = id => `?${new URLSearchParams({ simulacion: id })}`;

export function iniciarBiblioteca({ abrirPieza, toast, taller, banco, modoImpresion }) {
  let datos = { proyectos: [], piezas: [] }, abierta = '', turno = 0, volverA = './';
  const nav = $('navegacion'), contenido = $('contenido'), buscar = $('buscar');

  // Enlaces normales (se pueden abrir en otra pestaña) que navegan sin recargar.
  const ir = (url, reemplaza, soloUrl) => { history[reemplaza ? 'replaceState' : 'pushState'](null, '', url); if (!soloUrl) encaminar(); };
  const enlace = (href, props, ...hijos) => h('a', { href, onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); ir(href); }, ...props }, ...hijos);
  const estado = v => v.estado && h('span', { class: `estado estado-${v.estado}` }, ESTADOS[v.estado] || v.estado);
  const codigo = a => a.codigo && h('code', {}, a.codigo);
  const mini = a => h('img', { src: `mini/${codificar(a.ruta)}`, alt: '', loading: 'lazy', width: 400, height: 300 });
  const todos = v => [...v.modelos, ...v.camas, ...v.gcode, ...v.docs, ...v.archivo];

  function buscarRuta(ruta) {
    for (const v of datos.prototipos || []) { const a = todos(v).find(x => x.ruta === ruta); if (a) return { p: deBanco(), v, a }; }
    for (const p of datos.proyectos) {
      for (const v of p.versiones) { const a = todos(v).find(x => x.ruta === ruta); if (a) return { p, v, a }; }
      const a = p.archivo.find(x => x.ruta === ruta); if (a) return { p, a };
    }
    return null;
  }

  function pintarNavegacion(p, actual) {
    nav.replaceChildren();
    if (!datos.proyectos.length) return;
    if (datos.piezas.length) nav.append(enlace('?piezas', { 'aria-current': p ? null : 'page' }, 'Piezas recientes'));
    const proyectos = h('div', { class: p ? 'nav-proyectos' : null }, h('h2', {}, 'Proyectos'), datos.proyectos.map(x => enlace(urlVersion(x, { id: x.actual }), { 'aria-current': x === p ? 'true' : null }, x.nombre)));
    if (!p) { nav.append(proyectos); return; }
    const versiones = h('div', { class: 'nav-versiones' }, h('h2', {}, 'Versiones'), p.versiones.map(v => enlace(urlVersion(p, v), { 'aria-current': v === actual ? 'page' : null },
      h('span', { class: 'nav-version' }, v.nombre, v.id === p.actual && h('em', {}, 'actual')), estado(v))));
    // En el móvil las dos listas pasan a ser desplegables.
    const elegir = (rotulo, opciones, valor, alCambiar) => h('label', { class: 'nav-movil' }, rotulo, h('select', { onchange: e => alCambiar(e.target.value) }, opciones.map(([v, t]) => h('option', { value: v, selected: v === valor }, t))));
    nav.append(proyectos, versiones,
      elegir('Proyecto', datos.proyectos.map(x => [x.id, x.nombre]), p.id, id => ir(urlVersion({ id }, { id: datos.proyectos.find(x => x.id === id).actual }))),
      elegir('Versión', p.versiones.map(v => [v.id, `${v.nombre}${v.id === p.actual ? ' (actual)' : ''} · ${ESTADOS[v.estado] || v.estado || 'sin describir'}`]), actual?.id, id => ir(urlVersion(p, { id }))));
  }

  const tarjeta = (a, donde) => enlace(urlPieza(a), { class: 'pieza' }, mini(a),
    h('span', { class: 'pieza-texto' }, h('strong', {}, a.nombre), donde && h('span', { class: 'pieza-donde' }, donde), h('span', { class: 'pieza-datos' }, codigo(a), mm(a)), a.nota && h('span', { class: 'pieza-nota' }, a.nota)));
  const cuadricula = (piezas, donde) => h('div', { class: 'cuadricula' }, piezas.map(a => tarjeta(a, donde?.(a))));
  const filaGcode = (a, donde) => h('li', {}, h('div', { class: 'gcode-nombre' }, h('strong', {}, a.nombre), codigo(a), donde && h('span', { class: 'pieza-donde' }, donde), a.nota && h('p', {}, a.nota)),
    h('span', { class: 'dato' }, a.minutos ? duracion(a.minutos) : '—'), h('span', { class: 'dato' }, a.gramos ? `${a.gramos.toLocaleString('es-ES', { maximumFractionDigits: 1 })} g` : '—'),
    h('a', { class: 'boton', href: `archivos/${codificar(a.ruta)}`, download: true, 'aria-label': `Descargar ${a.nombre} ${a.codigo}` }, 'Descargar'));
  const listaGcode = (lista, donde) => h('ul', { class: 'gcode' }, lista.map(a => filaGcode(a, donde?.(a))));
  const TIPOS_DOC = { md: 'Texto', txt: 'Texto', pdf: 'PDF', csv: 'Tabla', html: 'Página', mp4: 'Vídeo', zip: 'ZIP', svg: 'Plano', png: 'Imagen', webp: 'Imagen', jpg: 'Imagen' };
  const listaDocs = (docs, vecinos) => h('ul', { class: 'docs' }, docs.map(a => h('li', {}, h('a', {
    href: `archivos/${codificar(a.ruta)}`, target: '_blank', rel: 'noopener', download: a.ext === 'zip',
    onclick: ['md', 'txt'].includes(a.ext) ? e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); abrirDocumento(a, vecinos); } : null,
  }, a.nombre), h('span', { class: 'dato' }, `${TIPOS_DOC[a.ext] || a.ext.toUpperCase()} · ${peso(a.bytes)}`))));
  const seccion = (titulo, cuerpo, ayuda) => h('section', { class: 'bloque' }, h('h3', {}, titulo), ayuda && h('p', { class: 'ayuda' }, ayuda), cuerpo);
  const animaciones = v => [v.montaje?.anclaje && enlace(`?${new URLSearchParams({ banco: v.carpeta })}`, { class: 'ficha' }, h('span', { class: 'ficha-icono', 'aria-hidden': 'true' }, '⇅'), h('span', {}, h('strong', {}, 'Banco de pruebas'), h('small', {}, 'tira hasta romperlo y compáralo con otros'))), ...(v.montaje?.animaciones || []).map(a => enlace(urlMontaje(v, a), { class: 'ficha' }, h('span', { class: 'ficha-icono', 'aria-hidden': 'true' }, '▶'), h('span', {}, h('strong', {}, a.nombre), h('small', {}, (a.etapas || []).map(e => e.nombre.toLowerCase()).join(', '))))) ].filter(Boolean);
  const filaSim = s => h('li', {}, enlace(urlSim(s.id), {}, s.nombre), s.origen === 'agente' && h('span', { class: 'dato' }, 'por un agente'),
    h('span', { class: `sim-estado ${s.estado === 'listo' ? TONO[s.veredicto] : s.estado === 'error' ? 'mal' : ''}` }, s.estado === 'listo' ? VEREDICTO[s.veredicto] : s.estado === 'error' ? 'No se pudo calcular' : 'Calculando'),
    h('span', { class: 'dato' }, new Date(s.creado).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })));
  function ensayos(v) {
    const lista = h('ul', { class: 'docs sims' }), cuerpo = h('div', {}), hechos = h('div', {});
    if (v.ensayos?.length) cuerpo.append(h('ul', { class: 'docs' }, v.ensayos.map(e => h('li', {}, h('span', {}, e.nombre), h('button', { class: 'boton', onclick: async ev => {
      ev.target.disabled = true;
      try { const r = await fetch('api/simulaciones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: v.carpeta, ensayo: e.id }) }), d = await r.json(); if (!r.ok) throw new Error(d.error); ir(urlSim(d.id)); }
      catch (err) { toast(err.message || 'No se pudo lanzar.'); ev.target.disabled = false; }
    } }, 'Calcular')))));
    cuerpo.append(hechos);
    const s = seccion('Ensayos', cuerpo, 'Resistencia y holguras calculadas. Para probar otra cosa, abre una pieza y entra en «Resistencia».');
    s.hidden = !v.ensayos?.length;
    fetch('api/simulaciones').then(r => r.json()).then(t => {
      const m = t.filter(x => !x.banco && (x.objeto === v.carpeta || x.objeto.startsWith(`${v.carpeta}/`))); if (!m.length) return;
      lista.append(...m.slice(0, 12).map(filaSim)); hechos.append(h('h4', {}, 'Resultados'), lista); s.hidden = false;
      if (m.length > 12) hechos.append(h('button', { class: 'enlace', onclick: e => { lista.append(...m.slice(12).map(filaSim)); e.target.remove(); } }, `Ver los ${m.length} resultados`));
    }).catch(() => {});
    return s;
  }
  const videos = l => h('div', { class: 'videos' }, l.map(a => h('figure', {}, h('video', { src: `archivos/${codificar(a.ruta)}`, controls: true, preload: 'metadata', playsinline: true }), h('figcaption', {}, a.nombre))));
  const cajon = (archivo, ayuda) => {
    const mallas = archivo.filter(esMalla), gcode = archivo.filter(a => a.ext === 'gcode'), resto = archivo.filter(a => !esMalla(a) && a.ext !== 'gcode');
    return h('details', { class: 'cajon' }, h('summary', {}, `Archivo (${archivo.length})`), h('div', {}, h('p', { class: 'ayuda' }, ayuda),
      gcode.length > 0 && listaGcode(gcode), mallas.length > 0 && cuadricula(mallas), resto.length > 0 && listaDocs(resto, resto)));
  };

  function pintarVersion(p, v) {
    pintarNavegacion(p, v);
    const cabecera = h('div', { class: 'proyecto' }, h('h1', {}, p.nombre), h('p', {}, p.resumen), p.aviso && h('p', { class: 'aviso' }, `${p.aviso}: se muestran las carpetas tal cual.`));
    if (!v) { contenido.replaceChildren(cabecera, h('p', { class: 'vacio' }, 'Este proyecto aún no tiene versiones.')); return; }
    const pelis = v.docs.filter(a => a.ext === 'mp4'), otros = v.docs.filter(a => a.ext !== 'mp4'), [imagenes, docs] = [otros.filter(a => a.carpeta), otros.filter(a => !a.carpeta)];
    contenido.replaceChildren(cabecera,
      h('div', { class: 'version' }, h('div', { class: 'version-titulo' }, h('h2', {}, v.nombre), v.id === p.actual && h('span', { class: 'actual' }, 'Versión actual'), estado(v)),
        h('p', {}, v.resumen || 'Sin describir en proyecto.json.'), h('p', { class: 'dato' }, [fecha(v.fecha), v.gcode.length > 0 && p.impresora].filter(Boolean).join(' · '))),
      ...[
        v.aviso && h('p', { class: 'aviso' }, `${v.aviso}.`),
        (v.montaje?.animaciones?.length || pelis.length) && seccion(v.montaje?.anclaje ? 'Pruebas y animaciones' : 'Animaciones', h('div', {}, h('div', { class: 'fichas' }, animaciones(v)), pelis.length > 0 && videos(pelis))),
        v.modelos.length && seccion('Piezas', cuadricula(v.modelos)),
        v.gcode.length && seccion('Listo para imprimir', listaGcode(v.gcode), 'Tiempos y gramos estimados por el laminador.'),
        ensayos(v),
        v.camas.length && seccion('Camas completas', cuadricula(v.camas)),
        docs.length && seccion('Documentos', listaDocs(docs, v.docs)),
        imagenes.length && seccion('Fotos', listaDocs(imagenes, v.docs)),
        v.archivo.length && cajon(v.archivo, 'Descartes, pruebas y tandas sustituidas. No es lo que toca imprimir.'),
        p.docs.length && seccion('Documentos del proyecto', listaDocs(p.docs, p.docs)),
        p.archivo.length && cajon(p.archivo, 'Modelos anteriores sin versión conocida.'),
      ].filter(Boolean),
      h('p', { class: 'ruta' }, 'Carpeta: ', h('code', {}, v.carpeta)));
  }

  function pintarBusqueda() {
    const palabras = sinTildes(buscar.value).split(/\s+/).filter(Boolean), piezas = [], gcode = [], donde = new Map();
    for (const a of datos.piezas) {
      const texto = sinTildes(`${a.nombre} ${a.ruta}`);
      if (palabras.every(t => texto.includes(t))) { piezas.push(a); donde.set(a, 'Piezas recientes'); }
    }
    for (const p of datos.proyectos) for (const v of [...p.versiones, { nombre: 'archivo', modelos: [], camas: [], gcode: [], docs: [], archivo: p.archivo }]) for (const a of todos(v)) {
      if (!esMalla(a) && a.ext !== 'gcode') continue;
      const texto = sinTildes(`${a.nombre} ${a.codigo} ${p.nombre} ${v.nombre}`);
      if (!palabras.every(t => texto.includes(t))) continue;
      donde.set(a, `${p.nombre} · ${v.nombre}${v.archivo.includes(a) && v.modelos.length ? ' · archivo' : ''}`);
      (esMalla(a) ? piezas : gcode).push(a);
    }
    const total = piezas.length + gcode.length;
    contenido.replaceChildren(h('div', { class: 'proyecto' }, h('h1', {}, total ? `${total} ${total === 1 ? 'resultado' : 'resultados'}` : 'Sin resultados'), h('p', {}, total ? `Para «${buscar.value.trim()}», en la biblioteca.` : `Nada coincide con «${buscar.value.trim()}». Prueba con el nombre de la pieza, la versión o el código.`)),
      ...[piezas.length && seccion('Piezas', cuadricula(piezas, a => donde.get(a))), gcode.length && seccion('G-code', listaGcode(gcode, a => donde.get(a)))].filter(Boolean));
  }

  const md = new MarkdownIt({ html: false, linkify: true });
  async function abrirDocumento(a, vecinos) {
    $('documento-titulo').textContent = a.nombre;
    const texto = $('documento-texto'); texto.replaceChildren(h('p', {}, 'Abriendo…'));
    if (!$('documento').open) $('documento').showModal();
    try {
      const r = await fetch(`archivos/${codificar(a.ruta)}`); if (!r.ok) throw new Error();
      const crudo = (await r.text()).replace(/^---\n[\s\S]*?\n---\n/, '');
      if (a.ext === 'txt') { texto.replaceChildren(h('pre', {}, crudo)); return; }
      const doc = new DOMParser().parseFromString(md.render(crudo), 'text/html');
      const base = s => decodeURIComponent(s.split('?')[0].split('/').pop());
      // Los documentos conservan rutas de su sitio original: se resuelven por nombre o código, o quedan como texto.
      for (const img of doc.querySelectorAll('img')) {
        const f = vecinos.find(x => x.ruta.endsWith(`/${base(img.getAttribute('src'))}`));
        if (!f) img.replaceWith(img.alt); else if (f.ext === 'mp4') img.replaceWith(h('video', { src: `archivos/${codificar(f.ruta)}`, controls: true, preload: 'metadata' })); else { img.src = `archivos/${codificar(f.ruta)}`; img.loading = 'lazy'; }
      }
      const archivos = datos.proyectos.flatMap(p => [...p.versiones.flatMap(todos), ...p.docs, ...p.archivo]);
      for (const l of doc.querySelectorAll('a')) {
        const href = l.getAttribute('href'), externo = /^https?:/.test(href), nombre = base(href), punto = nombre.lastIndexOf('.'), cod = nombre.slice(0, punto), ext = nombre.slice(punto + 1).toLowerCase();
        const f = punto > 0 && archivos.find(x => x.ext === ext && (x.codigo === cod || x.ruta.endsWith(`/${nombre}`)));
        if (f && esMalla(f)) l.href = urlPieza(f);
        else if (f) { l.href = `archivos/${codificar(f.ruta)}`; l.target = '_blank'; }
        else if (externo) { l.target = '_blank'; l.rel = 'noopener noreferrer'; }
        else if (!href.startsWith('#')) l.replaceWith(...l.childNodes);
      }
      texto.replaceChildren(...doc.body.childNodes); $('documento').scrollTop = texto.scrollTop = 0;
    } catch { texto.replaceChildren(h('p', {}, 'No se pudo abrir el documento.')); }
  }

  function pintarVisor(p, v, a) {
    $('titulo').textContent = a.nombre;
    $('subtitulo').replaceChildren(...[[p.nombre, v?.nombre].filter(Boolean).join(' · '), codigo(a)].filter(Boolean));
    $('descargar').href = `archivos/${codificar(a.ruta)}`; $('descargar').hidden = false;
    pintarHermanas(p, v, a);
    $('nota').textContent = a.nota; $('nota').hidden = !a.nota;
    // Los G-code de esta misma pieza; si no hay, los de toda la versión.
    const enArchivo = v?.archivo.includes(a), propios = v && a.codigo ? [...v.gcode, ...(enArchivo ? v.archivo.filter(x => x.ext === 'gcode') : [])].filter(g => g.codigo.startsWith(a.codigo)) : [];
    const gcode = propios.length || enArchivo || !v ? propios : v.gcode;
    $('imprimir').hidden = !esMalla(a); $('imprimir-mejor').hidden = false; $('imprimir-mejor').href = `impresion.html?${new URLSearchParams({ pieza: a.ruta })}`;
    $('imprimir-lista').replaceChildren(...gcode.map(g => h('a', { class: 'gcode-enlace', href: `archivos/${codificar(g.ruta)}`, download: true }, h('strong', {}, g.nombre), h('span', {}, [g.codigo, g.minutos && duracion(g.minutos), g.gramos && `${g.gramos.toLocaleString('es-ES', { maximumFractionDigits: 1 })} g`].filter(Boolean).join(' · ')))));
  }

  function pintarHermanas(p, v, a, anim) {
    const grupo = (t, l) => l.length > 0 && h('div', {}, h('h2', {}, t), l.map(x => enlace(urlPieza(x), { 'aria-current': x === a ? 'page' : null }, mini(x), h('span', {}, x.nombre, codigo(x)))));
    const movs = v?.montaje?.animaciones?.length && h('div', {}, h('h2', {}, 'Animaciones'), v.montaje.animaciones.map(x => enlace(urlMontaje(v, x), { 'aria-current': x.id === anim ? 'page' : null }, h('span', { class: 'ficha-icono', 'aria-hidden': 'true' }, '▶'), h('span', {}, x.nombre))));
    const listas = v ? [movs, grupo('Piezas', v.modelos), grupo('Camas completas', v.camas), v.archivo.includes(a) && grupo('Archivo', v.archivo.filter(esMalla))] : [grupo('Archivo', p.archivo.filter(esMalla))];
    $('hermanas').replaceChildren(...listas.filter(Boolean)); $('hermanas').hidden = false;
    // Centra la pieza abierta en su lista sin mover el resto de la página.
    const lista = $('hermanas'), marcada = lista.querySelector('[aria-current]');
    if (marcada) { const l = lista.getBoundingClientRect(), m = marcada.getBoundingClientRect(); lista.scrollBy(m.left - l.left - (l.width - m.width) / 2, m.top - l.top - (l.height - m.height) / 2); }
    scrollTo(0, 0);
  }

  async function cargar({ p, v, a }) {
    const mio = ++turno;
    document.body.dataset.vista = 'visor'; document.title = `${a.nombre} · ${v?.nombre || p.nombre}`;
    volverA = v ? urlVersion(p, v) : urlVersion(p, { id: p.actual });
    modoImpresion(); pintarVisor(p, v, a);
    if (abierta === a.ruta) { taller.prepararPieza(a.ruta); return true; }
    $('viewport').classList.add('cargando');
    try {
      const r = await fetch(`archivos/${codificar(a.ruta)}`);
      if (!r.ok) throw new Error(r.status === 404 ? 'ya no está en la carpeta' : 'no se pudo descargar');
      const buffer = await r.arrayBuffer(); if (mio !== turno) return;
      abrirPieza(buffer, a.ruta.split('/').pop(), peso(buffer.byteLength)); abierta = a.ruta; taller.prepararPieza(a.ruta); return true;
    } catch (error) { if (mio === turno) { toast(`${a.nombre}: ${error.message || 'no se pudo leer la malla'}`); ir(volverA, true); } }
    finally { if (mio === turno) $('viewport').classList.remove('cargando'); }
  }

  const buscarVersion = c => { const x = (datos.prototipos || []).find(v => v.carpeta === c); if (x) return { p: deBanco(), v: x }; for (const p of datos.proyectos) for (const v of p.versiones) if (v.carpeta === c) return { p, v }; return null; };
  async function verMontaje(carpeta, animId, datosSueltos) {
    const mio = ++turno, e = buscarVersion(carpeta), datosM = datosSueltos || e?.v.montaje;
    if (!datosM) { toast('Ese montaje ya no está en la carpeta 3d.'); ir('./', true); return false; }
    const a = datosM.animaciones?.find(x => x.id === animId) || datosM.animaciones?.[0];
    modoImpresion(); document.body.dataset.vista = 'visor'; volverA = e ? urlVersion(e.p, e.v) : './'; abierta = '';
    $('titulo').textContent = a?.nombre || 'Montaje'; document.title = `${$('titulo').textContent} · ${e?.v.nombre || ''} · Gantry`;
    $('subtitulo').textContent = e ? `${e.p.nombre} · ${e.v.nombre}` : 'Piezas colocadas a mano'; $('descargar').hidden = true;
    if (e) pintarHermanas(e.p, e.v, null, a?.id); else $('hermanas').hidden = true;
    $('viewport').classList.add('cargando');
    try { await taller.abrirMontaje(datosM, datosSueltos ? '' : carpeta, a?.id, { reproducir: !datosSueltos && !location.search.includes('simulacion') }); return mio === turno; }
    catch (err) { if (mio === turno) { toast(`No se pudo abrir el montaje: ${err.message}`); ir(volverA, true); } return false; }
    finally { if (mio === turno) $('viewport').classList.remove('cargando'); }
  }
  async function cargarSubida(ruta) {
    const mio = ++turno, pieza = datos.piezas.find(a => a.ruta === ruta), nombre = pieza?.nombre || ruta.split('/').pop();
    modoImpresion(); banco.cerrar(); document.body.dataset.vista = 'visor'; volverA = '?piezas'; document.title = `${nombre} · Gantry`;
    $('titulo').textContent = nombre; $('subtitulo').textContent = ['Piezas recientes', pieza?.codigo].filter(Boolean).join(' · ');
    $('descargar').href = `archivos/${codificar(ruta)}`; $('descargar').hidden = false;
    $('imprimir').hidden = false; $('imprimir-lista').replaceChildren(); $('imprimir-mejor').hidden = false;
    $('imprimir-mejor').href = `impresion.html?${new URLSearchParams({ pieza: ruta })}`;
    for (const k of ['hermanas', 'nota']) $(k).hidden = true;
    const r = await fetch(`archivos/${codificar(ruta)}`); if (!r.ok) throw new Error('Esa pieza subida ya no está.');
    const b = await r.arrayBuffer(); if (mio !== turno) return false;
    abrirPieza(b, ruta.split('/').pop(), peso(b.byteLength)); abierta = ruta; taller.prepararPieza(ruta); return true;
  }
  async function verSimulacion(id) {
    const mio = ++turno;
    try {
      const r = await fetch(`api/simulaciones/${encodeURIComponent(id)}`); if (mio !== turno) return;
      if (!r.ok) throw new Error('Ese ensayo ya no existe.');
      const s = await r.json(), q = s.peticion; let listo;
      if (s.tipo === 'esfuerzo' && q.pieza.startsWith('_piezas/')) listo = await cargarSubida(q.pieza);
      else if (s.tipo === 'esfuerzo') { const e = buscarRuta(q.pieza); if (!e) throw new Error('La pieza de ese ensayo ya no está en la carpeta 3d.'); listo = await cargar(e); }
      else listo = await verMontaje(q.montaje?.replace(/^\/|\/$/g, ''), s.tipo === 'anclaje' ? (q.rotura ? 'abrir' : 'bajo') : q.animacion, q.piezas && { piezas: q.piezas });
      if (listo) await taller.simulacion(id);
    } catch (err) { if (mio === turno) { toast(err.message); ir('./', true); } else console.error(err); }
  }

  // Proyecto al que pertenecen los seguros que se pueden poner en el banco.
  const deBanco = () => datos.proyectos.find(p => p.versiones.some(v => v.montaje?.anclaje)) || datos.proyectos[0];
  const candidatos = () => [...datos.prototipos || [], ...datos.proyectos.flatMap(p => p.versiones.filter(v => v.montaje?.anclaje))];
  function verBanco(q) {
    turno++; taller.cancelar(); modoImpresion(); abierta = ''; document.body.dataset.vista = 'visor'; document.title = 'Banco de pruebas · Gantry';
    const p = deBanco(); volverA = p ? urlVersion(p, { id: p.actual }) : './'; $('titulo').textContent = 'Banco de pruebas'; $('subtitulo').textContent = 'La misma correa tira de todos hasta que ceden'; $('descargar').hidden = true;
    $('viewport').classList.remove('cargando'); banco.abrir(q, candidatos()).catch(e => { console.error(e); toast('No se pudo abrir el banco de pruebas.'); });
  }

  const paginas = iniciarEstudios({ contenido, enlace, ir, toast });
  function verEstudios(id) {
    turno++; taller.cancelar(); $('viewport').classList.remove('cargando'); document.body.dataset.vista = 'biblioteca'; document.body.dataset.pagina = 'estudios'; buscar.value = ''; nav.replaceChildren();
    if (id) paginas.estudio(id); else paginas.lista(); scrollTo(0, 0);
  }

  function verValidacion() { verEstudios(''); paginas.validacion(); }
  function encaminar() {
    const q = new URLSearchParams(location.search), pieza = q.get('pieza');
    paginas.parar(); delete document.body.dataset.pagina;
    if ($('documento').open) $('documento').close();
    if (q.has('banco')) return verBanco(q);
    banco.cerrar();
    if (q.has('validacion')) return verValidacion();
    if (q.has('ensayos') || q.get('estudio')) return verEstudios(q.get('estudio'));
    if (q.get('simulacion')) return verSimulacion(q.get('simulacion'));
    if (q.get('montaje')) return verMontaje(q.get('montaje'), q.get('anim'));
    if (pieza?.startsWith('_piezas/')) return cargarSubida(pieza).catch(err => { toast(err.message); ir('./', true); });
    if (pieza) {
      const e = buscarRuta(pieza);
      if (e && esMalla(e.a)) return cargar(e);
      toast('Esa pieza ya no está en la carpeta 3d.'); history.replaceState(null, '', './');
    }
    turno++; taller.cancelar(); $('viewport').classList.remove('cargando');
    document.body.dataset.vista = 'biblioteca';
    buscar.value = '';
    if (!datos.proyectos.length || (q.has('piezas') && datos.piezas.length)) {
      pintarNavegacion();
      const titulo = datos.piezas.length ? 'Piezas recientes' : 'Biblioteca';
      document.title = `${titulo} · Gantry`;
      contenido.replaceChildren(h('div', { class: 'proyecto' }, h('h1', {}, titulo)), datos.piezas.length
        ? cuadricula(datos.piezas)
        : h('div', { class: 'vacio' }, h('p', {}, 'La biblioteca está vacía. Abre un STL u OBJ para empezar.'), h('button', { class: 'boton', onclick: () => $('upload').click() }, 'Abrir archivo')));
      scrollTo(0, 0); return;
    }
    const porId = id => datos.proyectos.find(x => x.id === id);
    const p = porId(q.get('proyecto')) || porId(recordar('proyecto')) || datos.proyectos.reduce((a, b) => b.versiones.length > a.versiones.length ? b : a);
    const v = p.versiones.find(x => x.id === (q.get('version') || p.actual)) || p.versiones.find(x => x.id === p.actual);
    recordar('proyecto', p.id); document.title = `${p.nombre} · Gantry`;
    pintarVersion(p, v); scrollTo(0, 0);
  }

  async function leer() {
    const r = await fetch('api/catalogo'); if (!r.ok) throw new Error();
    datos = await r.json();
  }
  buscar.oninput = () => {
    if (document.body.dataset.vista === 'visor') { const texto = buscar.value; ir(volverA); buscar.value = texto; }
    paginas.parar(); delete document.body.dataset.pagina;
    if (buscar.value.trim()) pintarBusqueda(); else encaminar();
  };
  $('inicio').onclick = e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); ir('./'); };
  $('ir-ensayos').onclick = e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); ir('?ensayos'); };
  $('volver').onclick = () => ir(volverA);
  $('documento-cerrar').onclick = () => $('documento').close();
  $('documento').onclick = e => { if (e.target === $('documento')) $('documento').close(); };
  addEventListener('popstate', encaminar);
  // Al volver a la pestaña se relee la carpeta, por si hay piezas nuevas.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    const antes = JSON.stringify(datos);
    try { await leer(); } catch { return; }
    if (JSON.stringify(datos) !== antes && document.body.dataset.vista === 'biblioteca' && !document.body.dataset.pagina && !buscar.value && !$('documento').open) encaminar();
  });
  contenido.replaceChildren(h('p', { class: 'vacio' }, 'Leyendo la carpeta…'));
  leer().then(encaminar, () => contenido.replaceChildren(h('p', { class: 'vacio' }, 'No se pudo leer la carpeta 3d. Recarga la página.')));

  return {
    /** Todas las piezas para comparar, y cuáles son la misma en otras versiones. */
    otrasPiezas(ruta) {
      const yo = buscarRuta(ruta), clave = a => sinTildes(a.nombre).replace(/[^a-z]+[a-z0-9]?$/, '').trim(), todas = [];
      for (const a of datos.piezas) if (a.ruta !== ruta) todas.push({ ruta: a.ruta, nombre: a.nombre, donde: 'Piezas recientes' });
      for (const p of datos.proyectos) for (const v of p.versiones) for (const a of v.modelos) if (esMalla(a) && a.ruta !== ruta) todas.push({ ruta: a.ruta, nombre: a.nombre, donde: v.nombre, p });
      return { propia: yo ? `${yo.a.nombre} · ${yo.v?.nombre || ''}` : $('titulo').textContent, grupos: { todas, parecidas: new Set(yo ? todas.filter(x => x.p === yo.p && clave(x) === clave(yo.a)).map(x => x.ruta) : []) } };
    },
    ir, recargar: leer,
    irASimulacion: id => ir(urlSim(id)), irAEstudio: id => ir(`?estudio=${id}`),
    // Cambia la dirección sin recargar la pieza, para poder compartir lo que se está viendo.
    marcarSimulacion(id, objeto) { if (id) history.pushState(null, '', urlSim(id)); else if (location.search.includes('simulacion=') && objeto) history.replaceState(null, '', /\.(stl|obj)$/i.test(objeto) ? urlPieza({ ruta: objeto }) : `?${new URLSearchParams({ montaje: objeto })}`); },
    archivoPropio(nombre, archivo) {
      turno++; abierta = ''; taller.prepararPieza('', archivo); document.body.dataset.vista = 'visor'; document.title = `${nombre} · Gantry`;
      $('viewport').classList.remove('cargando');
      $('titulo').textContent = nombre; $('subtitulo').textContent = 'Archivo de este dispositivo';
      for (const id of ['descargar', 'hermanas', 'imprimir-mejor', 'nota']) $(id).hidden = true;
      $('imprimir').hidden = !archivo;
      if (!archivo) return;
      const mio = turno;
      $('imprimir-lista').replaceChildren(h('button', { class: 'boton principal ancho', onclick: async e => {
        const boton = e.currentTarget; boton.disabled = true;
        try {
          const r = await fetch(`api/piezas/${encodeURIComponent(archivo.name)}`, { method: 'PUT', body: archivo }), d = await r.json();
          if (!r.ok) throw new Error(d.error);
          if (mio === turno) location.href = `impresion.html?${new URLSearchParams({ pieza: d.ruta })}`;
        } catch (err) { toast(err.message); boton.disabled = false; }
      } }, 'Guardar y laminar el original'));
    },
  };
}
