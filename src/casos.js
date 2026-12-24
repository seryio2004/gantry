// Preparar varios ensayos y seguirlos sin salir del visor: lista de casos, materiales, qué calcular y resultados.
const $ = id => document.getElementById(id);
export const h = (tag, props = {}, ...hijos) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) n[k] = v; else if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v); } n.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== '' && x !== false)); return n; };
export const es = (v, d = 1) => Number(v).toLocaleString('es-ES', { maximumFractionDigits: d });
export const pedir = async (url, op) => { const r = await fetch(url, op), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'El servicio no responde.'); return d; };
export const enviar = (url, d) => pedir(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
const materiales = fetch('api/materiales').then(r => r.json());
const PROPIAS = [['modulo', 'Módulo E, MPa'], ['resistencia', 'Resistencia, MPa'], ['entre_capas', 'Entre capas, MPa'], ['tenacidad', 'Energía de rotura, N/mm']];
const abierto = s => s.estado === 'en-cola' || s.estado === 'calculando';
const kg = n => `${es(n / 9.81, 1)} kg`;

/** Lo que dice de un ensayo una lista: su resultado en una frase corta. */
export function cifra(s) {
  if (s.estado === 'en-cola') return ['', 'En cola'];
  if (s.estado === 'calculando') return ['anda', 'Calculando'];
  if (s.estado === 'error') return ['mal', 'No se pudo'];
  const tono = { aguanta: 'bien', justo: 'pend', falla: 'mal', nocabe: 'mal' }[s.veredicto] || '';
  if (s.veredicto === 'nocabe') return [tono, 'No cabe'];
  if (s.rompe) return [tono, `rompe a ${kg(s.rompe)}`];
  if (s.limite) return [tono, `límite ${kg(s.limite)}`];
  return [tono, `seguridad ×${es(s.cifra, 1)}`];
}

/**
 * Formulario común para lanzar un estudio.
 * actual(): { texto, datos } con el caso que hay en el formulario, o null si le falta algo. montar(datos, material, rotura, propiedades): la petición.
 */
export function crearCasos(sitio, { otras, actual, montar, alCargar, antes, nombreEstudio, alLanzar, alGuardar, toast, falta }) {
  let casos = [], elegidos = new Set(['PLA']), catalogo = {};
  const lista = h('ol', { class: 'casos' }), otro = h('button', { class: 'enlace', type: 'button' }, 'Añadir otro caso para compararlo'), chips = h('div', { role: 'group', 'aria-label': 'Materiales' });
  // Solo para piezas sueltas: cómo se imprime y otras piezas a las que hacer lo mismo.
  const capas = h('select', { 'aria-label': 'Cómo se imprime' }, [['z', 'Tal como está'], ['y', 'De pie, con el frente en la cama'], ['x', 'De lado']].map(([v, t]) => h('option', { value: v }, t))), marcadas = new Map(), comparar = otras && h('details', { class: 'mas opciones' }, h('summary', {}, 'Probar lo mismo en otras piezas'), h('div', { class: 'otras' }));
  const ten = h('input', { type: 'checkbox', checked: true }), rot = h('input', { type: 'checkbox' }), cuenta = h('p', { class: 'ayuda', role: 'status' }), lanzar = h('button', { class: 'boton principal ancho', type: 'button' }, 'Calcular');
  const propias = h('div', { class: 'propias' }), precision = h('select', { 'aria-label': 'Precisión' }, [['rapida', 'Rápida'], ['normal', 'Normal'], ['fina', 'Fina']].map(([v, t]) => h('option', { value: v, selected: v === 'normal' }, t)));
  sitio.replaceChildren(h('div', { class: 'field-label' }, 'Material'), chips,
    otras && h('div', { class: 'capas' }, h('div', { class: 'field-label' }, 'Cómo se imprime'), capas), h('div', { class: 'field-label' }, 'Qué quieres saber'), h('label', { class: 'marca-fila' }, ten, h('span', {}, 'Si aguanta', h('small', {}, 'tensiones, dónde trabaja y cuánto margen queda'))), h('label', { class: 'marca-fila' }, rot, h('span', {}, 'Cómo rompe', h('small', {}, 'a qué fuerza se parte y por dónde, animado'))),
    h('div', { class: 'casos-caja', hidden: true }, h('div', { class: 'field-label' }, 'Otros casos'), lista), lanzar, cuenta, otro, comparar,
    h('details', { class: 'mas opciones' }, h('summary', {}, 'Precisión y datos del material'), h('div', {}, h('div', { class: 'field-label' }, 'Precisión'), precision, propias)));
  const caja = sitio.querySelector('.casos-caja');

  function preparados() { const a = actual(); return [...casos, ...a && !casos.some(c => c.texto === a.texto && JSON.stringify(c.datos) === JSON.stringify(a.datos)) ? [a] : []]; }
  function pintar() {
    caja.hidden = !casos.length;
    lista.replaceChildren(...casos.map((c, i) => h('li', {}, h('button', { type: 'button', title: 'Editar este caso', onclick: () => { casos.splice(i, 1); alCargar(c.datos); pintar(); } }, c.texto), h('button', { type: 'button', class: 'quitar', 'aria-label': `Quitar ${c.texto}`, onclick: () => { casos.splice(i, 1); pintar(); } }, '×'))));
    const listo = !!actual(), n = lote().length; otro.disabled = !listo; lanzar.disabled = !n;
    lanzar.textContent = n > 1 ? `Calcular ${n} ensayos` : 'Calcular';
    const s = lote().reduce((t, x) => t + (x.r ? 140 : 50), 10), ductil = rot.checked && [...elegidos].filter(m => catalogo[m]?.fragil === false).map(m => catalogo[m].nombre); capas.parentNode && (capas.parentNode.hidden = ![...elegidos].some(m => catalogo[m]?.capas !== false));
    cuenta.textContent = !preparados().length ? falta : !elegidos.size ? 'Elige al menos un material.' : !n ? 'Elige qué calcular.' : `${n > 1 ? `${preparados().length} ${preparados().length === 1 ? 'caso' : 'casos'} × ${elegidos.size} ${elegidos.size === 1 ? 'material' : 'materiales'}. ` : ''}Tarda unos ${s < 90 ? `${Math.round(s / 10) * 10} segundos` : `${Math.round(s / 60)} minutos`}. Puedes seguir usando el visor.`; if (ductil.length) cuenta.textContent += ` La rotura no se calcula en ${ductil.join(' ni ')}: se deforma antes de partirse.`;
  }
  function pintarPropias() {
    const uno = elegidos.size === 1 && catalogo[[...elegidos][0]];
    propias.replaceChildren(...uno ? [h('div', { class: 'field-label' }, `${uno.nombre}: tus valores`), h('p', { class: 'ayuda' }, 'Si has medido tu filamento o tienes su ficha técnica, escríbelos. Vacío usa el valor típico.'), h('div', { class: 'dos juntos' }, PROPIAS.map(([k, t]) => h('label', { class: 'propia' }, t, h('input', { type: 'text', inputmode: 'decimal', 'data-k': k, placeholder: es(uno[k], 2) }))))] : [h('p', { class: 'ayuda' }, 'Para usar valores propios, deja un solo material.')]);
  }
  materiales.then(m => {
    catalogo = m; const grupos = [...new Set(Object.values(m).map(v => v.grupo))]; chips.replaceChildren(...grupos.map(g => h('div', { class: 'grupo-material' }, h('small', {}, g), h('div', { class: 'chips' }, Object.entries(m).filter(([, v]) => v.grupo === g).map(([k, v]) => h('button', { type: 'button', 'aria-pressed': elegidos.has(k) ? 'true' : 'false', 'data-k': k, onclick: e => { elegidos.has(k) ? elegidos.delete(k) : elegidos.add(k); e.currentTarget.setAttribute('aria-pressed', elegidos.has(k)); pintarPropias(); pintar(); } }, v.nombre)))))); pintarPropias(); pintar();
  }).catch(() => toast('No se pudieron leer los materiales.'));
  // Cada caso × pieza × material × tipo de ensayo.
  const lote = () => preparados().flatMap(c => [null, ...marcadas.values()].flatMap(o => [...elegidos].flatMap(m => [ten.checked && false, rot.checked && catalogo[m]?.fragil !== false && true].filter((x, i) => i ? x === true : ten.checked).map(r => ({ c, o, m, r })))));
  function pintarOtras() {
    if (!otras) return; const caja = comparar.querySelector('.otras'), { grupos, subir } = otras();
    const fila = p => h('label', { class: 'marca-fila' }, h('input', { type: 'checkbox', checked: marcadas.has(p.ruta), onchange: e => { e.target.checked ? marcadas.set(p.ruta, p) : marcadas.delete(p.ruta); pintar(); } }), h('span', {}, p.nombre, p.donde && h('small', {}, p.donde)));
    const lista = h('div', { class: 'otras-lista' }), busca = h('input', { class: 'texto', type: 'search', placeholder: 'Buscar otra pieza', 'aria-label': 'Buscar otra pieza', oninput: () => llenar() });
    const llenar = () => { const t = busca.value.trim().toLowerCase(), todas = grupos.todas.filter(p => marcadas.has(p.ruta) || (t ? `${p.nombre} ${p.donde}`.toLowerCase().includes(t) : grupos.parecidas.has(p.ruta))); lista.replaceChildren(...todas.slice(0, 30).map(fila)); if (!todas.length) lista.replaceChildren(h('p', { class: 'ayuda' }, t ? 'Ninguna pieza coincide.' : 'No hay otras versiones con este nombre. Búscala o súbela.')); };
    const archivo = h('input', { type: 'file', accept: '.stl,.obj', hidden: true, onchange: async () => { const f = archivo.files[0]; archivo.value = ''; if (!f) return; try { const p = await subir(f); marcadas.set(p.ruta, p); pintarOtras(); pintar(); } catch (e) { toast(e.message); } } });
    for (const p of marcadas.values()) if (!grupos.todas.some(x => x.ruta === p.ruta)) grupos.todas.unshift(p);
    caja.replaceChildren(h('p', { class: 'ayuda' }, 'Las zonas que has marcado se llevan a cada pieza por su posición. Sale un informe que las compara.'), busca, lista, h('button', { type: 'button', class: 'boton ancho', onclick: () => archivo.click() }, 'Subir otro STL'), archivo); llenar();
  }
  if (comparar) comparar.ontoggle = () => comparar.open && pintarOtras();
  ten.onchange = rot.onchange = pintar;
  otro.onclick = () => { const a = actual(); if (!a) return; casos.push(a); pintar(); toast('Caso guardado. Cambia la fuerza o la dirección para el siguiente.'); alGuardar?.(); };
  lanzar.onclick = async () => {
    const prop = {}; for (const i of propias.querySelectorAll('input')) if (i.value.trim()) { const v = Number(i.value.replace(',', '.')); if (!(v > 0)) return toast('Las propiedades del material tienen que ser números mayores que cero.'); prop[i.dataset.k] = v; }
    lanzar.disabled = true;
    try {
      if (antes) await antes();
      const base = preparados(), varias = marcadas.size, peticiones = lote().map(({ c, o, m, r }) => { const p = montar(c.datos); return { ...p, ...o && { pieza: o.ruta, referencia: p.pieza }, ...varias && { etiqueta: o ? `${o.nombre}${o.donde ? ` · ${o.donde}` : ''}` : otras().propia }, ...otras && capas.value !== 'z' && { capas: capas.value }, material: m, precision: precision.value, ...Object.keys(prop).length && { propiedades: prop }, ...r && { rotura: true }, nombre: `${r ? 'Rotura' : 'Tensiones'} · ${o ? `${o.nombre} · ` : ''}${c.texto} · ${catalogo[m].nombre}` }; });
      if (peticiones.length > 40) throw new Error('Son más de 40 ensayos. Quita algún caso, pieza o material.');
      const e = await enviar('api/estudios', { nombre: varias ? `Comparación de ${varias + 1} piezas` : nombreEstudio(base.length, elegidos.size), casos: peticiones }); casos = []; alLanzar(e);
    } catch (err) { toast(err.message || 'No se pudo lanzar.'); }
    pintar();
  };
  return { pintar, vaciar() { casos = []; marcadas.clear(); if (comparar) comparar.open = false; pintar(); }, get guardados() { return casos.length; } };
}

/** Ensayos ya hechos de una pieza o montaje: se abren sobre el modelo con un clic y se comparan marcándolos. */
export function crearHistorial(sitio, { objeto, abrir, irAEstudio, toast }) {
  let reloj = 0, ver = 8, marcados = new Set(), abierta = '', firma = '';
  async function leer() {
    clearTimeout(reloj); const o = objeto(); if (!o) { sitio.hidden = true; return; }
    let sims, estudios; try { [sims, estudios] = await Promise.all([pedir('api/simulaciones'), pedir('api/estudios')]); } catch { reloj = setTimeout(leer, 8000); return; }
    if (o !== objeto()) return;
    const m = sims.filter(s => s.objeto === o && !s.banco), f = estudios.filter(e => e.objetos.includes(o)), anda = m.some(abierto) || f.some(e => !['listo', 'error'].includes(e.informe));
    const nueva = JSON.stringify([m, f, [...marcados], abierta, ver]); if (nueva !== firma) { firma = nueva; pintar(m, f); }
    if (anda && !document.hidden) reloj = setTimeout(leer, 1800);
  }
  function pintar(m, f) {
    sitio.hidden = !m.length; if (!m.length) { sitio.replaceChildren(); return; }
    f = f.filter(x => x.simulaciones.some(i => m.find(s => s.id === i)?.estado !== 'error')); // un informe sin ningún resultado no sirve
    const e = f[0]?.total > 1 ? f[0] : null, hecho = e && (e.informe === 'listo'), marca = marcados.size;
    sitio.replaceChildren(...[h('h2', {}, 'Resultados'),
      e && h('div', { class: 'ultimo' }, h('strong', {}, e.nombre), e.hechos < e.total ? h('div', { class: 'avance', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': e.total, 'aria-valuenow': e.hechos }, h('i', { style: `width:${Math.max(4, e.hechos / e.total * 100)}%` })) : null,
        h('p', { class: 'ayuda' }, hecho ? `${e.total} ${e.total === 1 ? 'ensayo' : 'ensayos'}, informe listo.` : e.informe === 'error' ? 'El informe ha fallado; los ensayos están abajo.' : e.hechos < e.total ? `${e.hechos} de ${e.total} ensayos hechos.` : 'Dibujando el informe…'), h('button', { class: `boton ancho${hecho ? ' principal' : ''}`, onclick: () => irAEstudio(e.id) }, hecho ? 'Abrir el informe' : 'Ver el avance')),
      h('ul', { class: 'historial' }, m.slice(0, ver).map(s => { const [tono, t] = cifra(s); return h('li', { 'aria-current': s.id === abierta ? 'true' : null }, h('input', { type: 'checkbox', 'aria-label': `Comparar ${s.nombre}`, checked: marcados.has(s.id), disabled: s.tipo === 'tolerancias' || s.estado === 'error', onchange: ev => { ev.target.checked ? marcados.add(s.id) : marcados.delete(s.id); leer(); } }), h('button', { onclick: () => { abierta = s.id; abrir(s.id); leer(); } }, h('span', {}, s.nombre), h('small', { class: tono }, s.tipo === 'tolerancias' && s.estado === 'listo' ? 'holguras' : t))); })),
      m.length > ver && h('button', { class: 'enlace', onclick: () => { ver += 20; leer(); } }, `Ver más (${m.length - ver})`),
      f.length > (e ? 1 : 0) && h('details', { class: 'mas' }, h('summary', {}, `${e ? 'Informes anteriores' : 'Informes'} (${f.length - (e ? 1 : 0)})`), h('ul', { class: 'historial' }, f.slice(e ? 1 : 0).map(x => h('li', {}, h('button', { onclick: () => irAEstudio(x.id) }, h('span', {}, x.nombre), h('small', {}, new Date(x.creado).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }))))))),
      marca > 0 && h('button', { class: 'boton ancho', onclick: async () => { try { const x = await enviar('api/estudios', { nombre: marca > 1 ? `Comparación de ${marca} ensayos` : m.find(s => marcados.has(s.id))?.nombre, simulaciones: [...marcados] }); marcados.clear(); irAEstudio(x.id); } catch (err) { toast(err.message); } } }, marca > 1 ? `Informe con los ${marca} marcados` : 'Informe de este ensayo')].filter(Boolean));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && document.body.dataset.vista === 'visor') leer(); });
  return { leer, marcar(id) { abierta = id; leer(); }, reiniciar() { clearTimeout(reloj); ver = 8; marcados.clear(); abierta = firma = ''; sitio.hidden = true; } };
}
