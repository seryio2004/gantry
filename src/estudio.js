// Páginas de estudios: la lista y el informe de cada uno, con su avance mientras se calcula.
import { h, es, pedir, enviar, cifra } from './casos.js';

const cuando = c => new Date(c).toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const acabado = e => ['listo', 'error'].includes(e.informe);

export function iniciarEstudios({ contenido, enlace, ir, toast }) {
  let turno = 0, reloj = 0;
  const parar = () => { turno++; clearTimeout(reloj); };

  async function lista() {
    parar(); const mio = turno; document.title = 'Ensayos · Visor 3D'; contenido.replaceChildren(h('p', { class: 'vacio' }, 'Leyendo los ensayos…'));
    try {
      const [estudios, sims] = await Promise.all([pedir('api/estudios'), pedir('api/simulaciones')]); if (mio !== turno) return;
      const sueltos = sims.filter(s => !s.banco && !estudios.some(e => e.simulaciones.includes(s.id)));
      const fila = s => { const [tono, t] = cifra(s); return h('tr', {}, h('th', { scope: 'row' }, enlace(`?simulacion=${s.id}`, {}, s.nombre)), h('td', {}, s.objeto), h('td', { class: tono }, s.tipo === 'tolerancias' && s.estado === 'listo' ? 'Holguras' : t), h('td', {}, cuando(s.creado))); };
      contenido.replaceChildren(h('div', { class: 'proyecto' }, h('h1', {}, 'Ensayos'), h('p', {}, 'Cada informe reúne los ensayos que se lanzaron juntos. Para hacer uno nuevo, abre una pieza y entra en «Resistencia». '), h('p', {}, enlace('?validacion', {}, 'Pruebas de los motores'))),
        estudios.length ? h('ul', { class: 'docs estudios' }, estudios.map(e => h('li', {}, h('div', {}, enlace(`?estudio=${e.id}`, {}, e.nombre), h('p', { class: 'ayuda' }, e.objetos.map(o => o.replace(/^_\w+\//, '')).join(', '))), h('span', { class: 'dato' }, `${e.total} ${e.total === 1 ? 'ensayo' : 'ensayos'}`), h('span', { class: `dato ${e.informe === 'error' ? 'mal' : ''}` }, e.informe === 'listo' ? 'Informe listo' : e.informe === 'error' ? 'Falló el informe' : `${e.hechos} de ${e.total} hechos`), h('span', { class: 'dato' }, cuando(e.creado))))) : h('p', { class: 'vacio' }, 'Todavía no hay informes.'),
        sueltos.length > 0 && h('details', { class: 'cajon' }, h('summary', {}, `Ensayos sin informe (${sueltos.length})`), h('div', { class: 'tabla' }, h('table', {}, h('thead', {}, h('tr', {}, ['Ensayo', 'Pieza', 'Resultado', 'Fecha'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, sueltos.map(fila))))) || '');
    } catch (e) { if (mio === turno) contenido.replaceChildren(h('p', { class: 'vacio' }, e.message)); }
  }

  async function estudio(id) {
    parar(); const mio = turno; let pintado = '';
    const paso = async () => {
      let e; try { e = await pedir(`api/estudios/${encodeURIComponent(id)}`); } catch (err) { if (mio === turno) contenido.replaceChildren(h('p', { class: 'vacio' }, err.message)); return; }
      if (mio !== turno) return; document.title = `${e.nombre} · Visor 3D`;
      const firma = JSON.stringify(e); if (firma !== pintado) { pintado = firma; await pintar(e, mio); }
      if (!acabado(e) && mio === turno) reloj = setTimeout(paso, 1800);
    };
    await paso();
  }

  async function pintar(e, mio) {
    const base = `api/estudios/${e.id}/`, listo = e.informe === 'listo';
    const cabecera = h('div', { class: 'proyecto informe-cab' }, h('p', { class: 'migas' }, enlace('?ensayos', {}, 'Ensayos')), h('h1', {}, e.nombre), h('p', {}, `${cuando(e.creado)} · ${e.total} ${e.total === 1 ? 'ensayo' : 'ensayos'}${e.origen === 'agente' ? ' · pedido por un agente' : ''}`),
      h('div', { class: 'acciones' }, listo && [h('a', { class: 'boton principal', href: `${base}informe.pdf`, target: '_blank', rel: 'noopener' }, 'Abrir el PDF'), h('a', { class: 'boton', href: `${base}resumen.csv`, download: true }, 'Resultados en CSV'), h('a', { class: 'boton', href: `${base}curvas.csv`, download: true }, 'Curvas en CSV')],
        h('button', { class: 'boton', onclick: async () => { if (!confirm(`¿Borrar el informe «${e.nombre}»? Los ensayos no se borran.`)) return; try { await pedir(`api/estudios/${e.id}`, { method: 'DELETE' }); ir('?ensayos', true); } catch (x) { toast(x.message); } } }, 'Borrar el informe')));
    const filas = h('ul', { class: 'docs avance-lista' }, e.ensayos.map(s => { const [tono, t] = cifra(s); return h('li', {}, s.estado === 'listo' ? enlace(`?simulacion=${s.id}`, {}, s.nombre) : h('span', {}, s.nombre), h('span', { class: `dato ${tono}` }, s.estado === 'error' ? s.error || t : t)); }));
    if (!listo) {
      contenido.replaceChildren(cabecera, h('div', { class: 'avance', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': e.total, 'aria-valuenow': e.hechos }, h('i', { style: `width:${Math.max(3, e.hechos / e.total * 100)}%` })),
        h('p', { class: e.informe === 'error' ? 'aviso' : 'ayuda', role: 'status' }, e.informe === 'error' ? 'No se pudo dibujar el informe. Los ensayos sí están: ábrelos desde la lista.' : e.hechos < e.total ? `${e.hechos} de ${e.total} hechos. El informe aparecerá aquí solo.` : 'Dibujando las figuras. Tarda unos segundos por caso.'), filas,
        e.informe === 'error' ? h('button', { class: 'boton', onclick: async () => { try { ir(`?estudio=${(await enviar('api/estudios', { nombre: e.nombre, simulaciones: e.ensayos.filter(s => s.estado === 'listo').map(s => s.id) })).id}`, true); } catch (x) { toast(x.message); } } }, 'Volver a intentarlo') : '');
      return;
    }
    const html = await fetch(`${base}cuerpo.html`).then(r => r.ok ? r.text() : Promise.reject(new Error('No se pudo leer el informe.'))).catch(err => `<p class="aviso">${err.message}</p>`); if (mio !== turno) return;
    const doc = new DOMParser().parseFromString(html, 'text/html'), cuerpo = h('article', { class: 'informe' }); cuerpo.append(...doc.body.childNodes);
    for (const img of cuerpo.querySelectorAll('img')) { const src = base + img.getAttribute('src'); img.src = src; img.replaceWith(h('a', { href: src, target: '_blank', rel: 'noopener', title: 'Abrir la figura a tamaño completo' }, img.cloneNode())); }
    for (const a of cuerpo.querySelectorAll('.ver3d')) { const u = a.getAttribute('href'); a.replaceWith(enlace(u, { class: 'boton' }, a.textContent)); }
    for (const a of cuerpo.querySelectorAll('.fuentes a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    const indice = h('nav', { class: 'indice', 'aria-label': 'Apartados del informe' }, [...cuerpo.querySelectorAll('section')].map((s, i) => { s.id ||= `ap${i}`; return h('a', { href: `#${s.id}`, onclick: ev => { ev.preventDefault(); s.scrollIntoView({ behavior: 'smooth' }); } }, s.querySelector('h2').textContent); }));
    contenido.replaceChildren(cabecera, h('div', { class: 'informe-caja' }, indice, cuerpo));
  }
  const COLOR = d => Math.abs(d) < .1 ? '0' : `${d > 0 ? '+' : ''}${es(d, 1)} %`.replace('-', '−'), n = v => Number(v).toLocaleString('es-ES', { maximumSignificantDigits: 4 });
  async function validacion() {
    parar(); const mio = turno; document.title = 'Pruebas de los motores · Visor 3D'; contenido.replaceChildren(h('p', { class: 'vacio' }, 'Leyendo las pruebas…'));
    let v; try { v = await pedir('api/validacion'); } catch (e) { if (mio === turno) contenido.replaceChildren(h('p', { class: 'vacio' }, e.message)); return; } if (mio !== turno) return;
    const cubos = Object.entries(v.tension_cubos || {}), peor = cubos.length && Math.max(...cubos.map(([, x]) => Math.abs(x)));
    contenido.replaceChildren(h('div', { class: 'proyecto' }, h('p', { class: 'migas' }, enlace('?ensayos', {}, 'Ensayos')), h('h1', {}, 'Pruebas de los motores'), h('p', {}, `${v.superadas} de ${v.total} pruebas superadas, el ${v.fecha}. Los límites se fijan antes de calcular y una versión que no los cumple no se publica.`)),
      h('div', { class: 'tabla' }, h('table', {}, h('caption', {}, 'Qué calcula cada motor'), h('thead', {}, h('tr', {}, ['Cálculo', 'Motor', 'Contra qué se prueba'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, [['Tensiones', h('span', {}, h('a', { href: 'http://www.calculix.de/', target: '_blank', rel: 'noopener noreferrer' }, `CalculiX ${v.motores.CalculiX}`), ', programa libre de uso general'), 'Fórmulas publicadas y una malla más fina'], ['Contacto', 'Propio', 'CalculiX'], ['Rotura', 'Propio, campo de fase', h('span', {}, h('a', { href: 'https://akantu.ch/', target: '_blank', rel: 'noopener noreferrer' }, `Akantu ${v.motores.Akantu}`), ' (EPFL) y mecánica de fractura')]].map(f => h('tr', {}, h('th', { scope: 'row' }, f[0]), h('td', {}, f[1]), h('td', {}, f[2])))))),
      peor ? h('p', { class: 'nota ancho-texto' }, `El motor propio no da tensiones: en estas piezas se aparta de CalculiX hasta un ${es(peor, 0)} %, y en paredes finas mucho más. Solo se usa para eso si CalculiX no puede con una pieza, y el resultado lo avisa.`) : '',
      ...v.grupos.map(g => h('section', { class: 'bloque' }, h('h3', {}, g.nombre), h('p', { class: 'ayuda' }, `${g.que} Diferencia admitida: ${es(g.tope, 1)} %.`), h('div', { class: 'tabla' }, h('table', { class: 'num' }, h('thead', {}, h('tr', {}, ['Prueba', 'Aquí', 'Referencia', 'Diferencia', 'Resultado'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, g.pruebas.map(p => { const pct = p.unidad === '%'; return h('tr', {}, h('th', { scope: 'row' }, p.nombre, h('small', {}, p.contra)), h('td', {}, pct || !p.unidad ? '—' : `${n(p.valor)} ${p.unidad}`), h('td', {}, pct || !p.unidad ? '—' : `${n(p.esperado)} ${p.unidad}`), h('td', {}, pct ? `${es(p.diferencia, 4)} %` : COLOR(p.diferencia)), h('td', { class: p.ok ? 'bien' : 'mal' }, p.ok ? 'Supera' : 'No supera')); })))))),
      h('p', { class: 'ayuda ancho-texto' }, 'En rotura, el motor propio queda siempre por debajo de la referencia: avisa antes de tiempo, no después. Las pruebas comparan cálculos con cálculos y con fórmulas; no sustituyen a romper piezas impresas.'));
  }
  return { lista, estudio, validacion, parar };
}
