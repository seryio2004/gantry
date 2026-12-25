import { crearVisorGcode } from './visor-gcode.js';
import { crearVisorScatter } from './visor-scatter.js';
import { crearCurva } from './visor-curva.js';
import { BANDAS_FEA, bandaDe } from './bandas.js';
import { es } from './lienzo.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pulsar = (botones, cual) => botones.forEach(b => b.setAttribute('aria-pressed', String(cual(b))));
const G = 9.81;

const paneles = Object.fromEntries($$('.panel').map(p => [p.dataset.panel, p]));
const ancho = matchMedia('(min-width: 960px)');
const indice = $('.indice');
const enlaceGcode = $('nav a[href="#probar_gcode"]', indice);

/* Estado de cada panel: cargando, error con enlace al archivo, o nada. */
function estado(panel) {
  const p = $('.estado', paneles[panel]);
  return {
    onLoading(texto) {
      if (texto === undefined) return;
      p.hidden = !texto;
      p.textContent = texto || '';
    },
    onError(texto, archivo) {
      p.hidden = false;
      p.textContent = `${texto} `;
      if (archivo) p.append(Object.assign(document.createElement('a'), { href: archivo, textContent: archivo.split('/').pop() }));
    },
  };
}

/* ---------- Qué panel se ve ---------- */
// En ancho, los paneles comparten el visor y se ve uno. En estrecho, cada uno va dentro de su parte.
let activo = 'gcode';
let antesDelTrailer = null;
const iniciar = {};
const iniciado = {};

function encender(nombre) {
  if (iniciado[nombre] || !iniciar[nombre]) return;
  iniciado[nombre] = true;
  iniciar[nombre]();
}

function mostrar(nombre) {
  activo = nombre;
  if (ancho.matches) {
    for (const [k, p] of Object.entries(paneles)) p.hidden = k !== nombre;
    encender(nombre);
  } else {
    for (const [k, p] of Object.entries(paneles)) p.hidden = k === 'trailer' ? nombre !== 'trailer' : k === 'gcode' && nombre === 'trailer';
  }
  pulsar($$('[data-ir]'), b => b.dataset.ir === nombre);
}

function colocar() {
  for (const [k, p] of Object.entries(paneles)) {
    const sitio = ancho.matches ? $('#paneles') : $(`[data-hueco="${k === 'trailer' ? 'gcode' : k}"]`);
    if (p.parentElement !== sitio) sitio.append(p);
  }
  // En estrecho, junto al dibujo solo quedan el resultado y el selector; los mandos de capa van debajo, con su gráfico.
  const capas = $('#g-capas');
  if (ancho.matches) {
    $('#g-mandos').prepend($('#g-lectura'));
    $('#g-mandos').append(capas);
  } else {
    capas.prepend($('#g-lectura'));
    $('#g-leyenda').after(capas);
  }
  enlaceGcode.hash = ancho.matches ? '#probar_gcode' : '#gcode';
  indice.open = ancho.matches;
  mostrar(activo);
}

const cerca = new IntersectionObserver(es => {
  for (const e of es) if (e.isIntersecting && !ancho.matches) encender($('.panel', e.target)?.dataset.panel);
}, { rootMargin: '300px 0px' });
$$('.hueco').forEach(h => cerca.observe(h));

$$('[data-ir]').forEach(b => b.addEventListener('click', () => {
  cerrarVideo();
  mostrar(b.dataset.ir);
}));

/* La parte que se lee decide el panel y marca su enlace en la barra. */
const partes = $$('main section[id]');
const enlaces = $$('.barra nav a').map(a => [a, a.hash.slice(1)]);
let leyendo = '';
function mirar() {
  const y = innerHeight * 0.4;
  const parte = partes.filter(s => s.getBoundingClientRect().top <= y).pop() || partes[0];
  if (parte.id === leyendo) return;
  leyendo = parte.id;
  for (const [a, id] of enlaces) {
    if (id === leyendo) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
  if (ancho.matches && parte.dataset.panelDe && activo !== 'trailer') mostrar(parte.dataset.panelDe);
}
let pedido = 0;
addEventListener('scroll', () => { pedido ||= requestAnimationFrame(() => { pedido = 0; mirar(); }); }, { passive: true });

indice.addEventListener('click', e => { if (e.target.closest('a') && !ancho.matches) indice.open = false; });

// Salto de teclado: al selector de paneles en ancho, y a los mandos del G-code en estrecho.
$('.salto').addEventListener('click', e => {
  e.preventDefault();
  if (!ancho.matches) paneles.gcode.scrollIntoView();
  $(ancho.matches ? '.selector [aria-pressed="true"]' : '.panel[data-panel="gcode"] [data-pon][aria-pressed="true"]')?.focus();
});

/* ---------- Tráiler ---------- */
const video = $('#v-video');
function cerrarVideo() {
  if (activo !== 'trailer') return;
  video.pause();
  mostrar(antesDelTrailer || 'gcode');
}
$('[data-trailer]').addEventListener('click', e => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  if (!video.src) video.src = e.currentTarget.href;
  if (activo !== 'trailer') antesDelTrailer = ancho.matches ? activo : 'gcode';
  mostrar('trailer');
  if (!ancho.matches) paneles.trailer.scrollIntoView({ block: 'nearest' });
  video.focus({ preventScroll: true });
  video.play().catch(() => {});
});
$('#v-cerrar').addEventListener('click', () => {
  cerrarVideo();
  $('[data-trailer]').focus({ preventScroll: true });
});

/* ---------- Copiar ---------- */
let dossier = null;
$$('[data-copiar]').forEach(b => {
  const texto = b.textContent;
  let reloj;
  b.addEventListener('click', async () => {
    const que = b.dataset.copiar;
    const t = que === 'skill' ? dossier?.skill.raw : que === 'scad' ? dossier?.pieza.scad : $(`#${que}`).textContent;
    let dice = 'Copiado';
    try {
      if (!t) throw new Error('sin datos');
      await navigator.clipboard.writeText(t);
    } catch {
      dice = 'No se ha podido copiar';
    }
    b.textContent = dice;
    clearTimeout(reloj);
    reloj = setTimeout(() => { b.textContent = texto; }, 2000);
  });
});

/* ---------- Filtros ---------- */
const plano = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const coincide = (texto, q) => plano(q).split(/\s+/).filter(Boolean).every(t => texto.includes(t));

const defectos = $$('#tabla-defectos tbody tr');
$('#f-defectos').addEventListener('input', e => {
  let n = 0;
  for (const f of defectos) {
    f.hidden = !coincide(f.dataset.buscar, e.target.value);
    n += !f.hidden;
  }
  $('#f-defectos-n').textContent = e.target.value.trim() ? `${n} de ${defectos.length}` : '';
});

const marcas = $$('#lista-impresoras section').map(s => ({ s, n: $('h3 span', s), items: $$('li', s).map(li => ({ li, t: plano(li.textContent) })) }));
const totalImpresoras = marcas.reduce((a, m) => a + m.items.length, 0);
$('#f-impresoras').addEventListener('input', e => {
  let total = 0;
  for (const m of marcas) {
    let n = 0;
    for (const { li, t } of m.items) {
      li.hidden = !coincide(t, e.target.value);
      n += !li.hidden;
    }
    m.s.hidden = !n;
    m.n.textContent = n;
    total += n;
  }
  $('#f-impresoras-n').textContent = `${total} de ${totalImpresoras}`;
});

/* ---------- Paneles que dependen de los datos ---------- */
/* El estado va en la consulta (?capa=49&soportes=si&fila=14) y no en el ancla, así que recargar en #mcp también lo conserva. */
const PENDIENTE = 200;
const url = {
  reloj: 0,
  cambios: {},
  leer() {
    const p = new URLSearchParams(location.search);
    return {
      capa: Number(p.get('capa')) || 49,
      variante: p.get('soportes') === 'si' ? 'con_soportes' : 'sin_soportes',
      aislar: p.get('aislar') === 'si',
      fila: Number(p.get('fila')) || 1,
      orden: p.get('orden') || 'id',
    };
  },
  // Un valor null quita la clave. Se reemplaza la entrada actual, agrupando los cambios seguidos de un arrastre.
  guardar(cambios) {
    Object.assign(this.cambios, cambios);
    clearTimeout(this.reloj);
    this.reloj = setTimeout(() => this.volcar(), PENDIENTE);
  },
  // Escribe ya lo pendiente. Se llama antes de seguir un enlace, para que nada pise después su ancla.
  volcar() {
    clearTimeout(this.reloj);
    if (!Object.keys(this.cambios).length) return;
    history.replaceState(null, '', this.componer(location.hash));
  },
  // Un salto explícito deja su propia entrada: Atrás devuelve a lo de antes.
  saltar(cambios, ancla) {
    this.volcar();
    this.cambios = cambios;
    history.pushState(null, '', this.componer(ancla));
  },
  componer(ancla) {
    const p = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(this.cambios)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    this.cambios = {};
    return `${location.pathname}${p.size ? `?${p}` : ''}${ancla}`;
  },
};
const enUrl = e => ({ capa: e.capa, soportes: e.variante === 'con_soportes' ? 'si' : 'no', aislar: e.aislar ? 'si' : null });

// Los enlaces antiguos llevaban el estado en el ancla: #capa=47&soportes=si.
function traerAnclaAntigua() {
  if (!location.hash.startsWith('#capa=')) return;
  url.cambios = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  history.replaceState(null, '', url.componer(''));
}
traerAnclaAntigua();
document.addEventListener('click', e => { if (e.target.closest('a[href]')) url.volcar(); }, { capture: true });

const restaurar = [];
const aplicarUrl = () => {
  clearTimeout(url.reloj);
  url.cambios = {};
  traerAnclaAntigua();
  const e = url.leer();
  restaurar.forEach(fn => fn(e));
};
addEventListener('popstate', aplicarUrl);

function montarGcode(d) {
  const barras = $('#g-barras');
  let anotar = false;
  const g = crearVisorGcode($('#g-lienzo'), barras, d, {
    ...estado('gcode'),
    onUpdate(e) {
      const v = e.variante;
      const con = v === 'con_soportes';
      $('#g-lectura').textContent = `capa ${e.capa}/${e.totalCapas} · z ${es(e.z, 2)} mm · ${es(e.segundos, 1)} s`;
      // La distancia es el máximo de todo el archivo; fuera de la capa del fallo se dice en cuál está.
      const { luz, problemas } = d.gcode[v];
      const mala = problemas[0]?.capa;
      const veredicto = Object.assign(document.createElement('strong'), { textContent: con ? 'Lista' : 'Fallaría' });
      $('#g-diagnostico').replaceChildren(`Capa ${e.capa} · `, veredicto, mala && mala !== e.capa ? ` en la ${mala} · máx. ${es(luz, 1)} mm` : ` · máx. ${es(luz, 1)} mm ${con ? 'al' : 'sin'} apoyo`);
      $('#g-apoyos').textContent = con && e.capaApoyo < e.capa ? `soportes hasta la ${e.capaApoyo}` : 'soportes';
      barras.setAttribute('aria-valuenow', e.capa);
      barras.setAttribute('aria-valuetext', `capa ${e.capa}, ${es(e.segundos, 1)} segundos`);
      pulsar($$('[data-pon]'), b => b.dataset.pon === v);
      pulsar([$('#g-aislar')], () => e.aislar);
      $$('[data-variante]').forEach(x => { x.hidden = x.dataset.variante !== v; });
      $$('[data-fila]').forEach(f => f.classList.toggle('elegida', f.dataset.fila === v));
      $('[data-ver="soportes"]').textContent = con ? 'sí' : 'no';
      if (anotar) url.guardar(enUrl(e));
    },
  });
  // Todo lo que cambia el G-code enseña también su panel.
  const cambiar = fn => {
    anotar = true;
    fn();
    if (activo !== 'gcode' && ancho.matches) { cerrarVideo(); mostrar('gcode'); }
  };
  const irACapa = x => {
    if (x.dataset.varianteA) g.setVariante(x.dataset.varianteA);
    g.setCapa(Number(x.dataset.capa));
  };
  $$('[data-pon]').forEach(b => b.addEventListener('click', () => cambiar(() => g.setVariante(b.dataset.pon))));
  $$('button[data-capa]').forEach(b => b.addEventListener('click', () => cambiar(() => irACapa(b))));
  $('#g-menos').addEventListener('click', () => cambiar(() => g.setCapa(g.getState().capa - 1)));
  $('#g-mas').addEventListener('click', () => cambiar(() => g.setCapa(g.getState().capa + 1)));
  $('#g-aislar').addEventListener('click', () => cambiar(() => g.setAislarSoportes(!g.getState().aislarSoportes)));
  for (const ev of ['pointerdown', 'keydown']) barras.addEventListener(ev, () => { anotar = true; }, { capture: true });

  $$('a[data-capa]').forEach(a => a.addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    cambiar(() => irACapa(a));
    const { capa, variante, aislarSoportes } = g.getState();
    url.saltar(enUrl({ capa, variante, aislar: aislarSoportes }), ancho.matches ? '#probar_gcode' : '#gcode');
    // En estrecho hay que subir hasta el lienzo; en ancho ya está a la vista, salvo desde las partes a todo el ancho.
    const destino = ancho.matches ? $('#probar_gcode') : paneles.gcode;
    if (!ancho.matches || a.closest('.ancha')) destino.scrollIntoView();
    barras.focus({ preventScroll: true });
  }));

  // setVariante cambia el estado al momento y luego espera al archivo, así que no hay que esperarla para lo demás.
  const poner = e => {
    anotar = false;
    const cargado = g.setVariante(e.variante);
    if (e.variante === 'con_soportes') g.setAislarSoportes(e.aislar);
    g.setCapa(e.capa);
    return cargado;
  };
  restaurar.push(poner);
  poner(url.leer()).then(() => g.precargar());
}

function montarLaminados(d) {
  const tabla = $('#tabla-laminados');
  const cuerpo = $('tbody', tabla);
  const filas = new Map($$('tr', cuerpo).map(f => [Number(f.dataset.id), f]));
  const porId = new Map(d.opciones.map(o => [o.id, o]));
  // En estrecho el gráfico queda lejos de la lista: la fila elegida lleva un enlace, y Atrás devuelve a ella.
  const verPunto = Object.assign(document.createElement('a'), { className: 'ver-punto', href: '#grafico-laminados' });
  // Si esta entrada ya tenía ancla, Chromium vuelve al ancla y no a la fila. Sin ella recupera la posición.
  verPunto.addEventListener('click', () => history.replaceState(null, '', location.pathname + location.search));
  let elegido = 1;

  const leer = id => {
    const o = porId.get(id);
    $('#l-lectura').textContent = `${o.id} · ${o.nombre}, ${o.material}, ${o.arriba.replace('-', '−')} arriba · ${es(o.segundos / 60, 0)} min · ${es(o.gramos, 2)} g · ${es(o.coste, 2)} € · factor ${es(o.seguridad, 2)} · ${o.veredicto}`;
  };
  const nube = crearVisorScatter($('#l-lienzo'), d.opciones, {
    onSelect: id => {
      elegir(id);
      url.guardar({ fila: id });
      if (ancho.matches) filas.get(id).scrollIntoView({ block: 'nearest' });
    },
    onHover: id => leer(id ?? elegido),
  });
  function elegir(id) {
    filas.get(elegido).classList.remove('elegida');
    filas.get(id).classList.add('elegida');
    pulsar($$('button', cuerpo), b => Number(b.dataset.id) === id);
    verPunto.textContent = `Ver punto ${id}`;
    const celda = filas.get(id).lastElementChild;
    if (verPunto.parentElement !== celda) celda.append(verPunto);
    elegido = id;
    leer(id);
    nube.setSelected(id);
  }
  cuerpo.addEventListener('click', e => {
    const f = e.target.closest('tr');
    if (!f || e.target === verPunto) return;
    const y = f.getBoundingClientRect().top;
    elegir(Number(f.dataset.id));
    // Al mover el enlace cambia el alto de otra fila: la que se ha tocado se queda bajo el dedo.
    if (!ancho.matches) scrollBy({ top: f.getBoundingClientRect().top - y, behavior: 'instant' });
    url.guardar({ fila: elegido });
    if (ancho.matches && activo !== 'laminados') { cerrarVideo(); mostrar('laminados'); }
  });

  // Las filas se mueven sin recrearse: conservan su número y el foco se queda en la cabecera pulsada.
  // En la URL, «segundos» es de menor a mayor y «-segundos», al revés.
  const cabeceras = $$('th[data-col]', tabla);
  function ordenar(clave) {
    const baja = clave.startsWith('-');
    const th = cabeceras.find(o => o.dataset.col === clave.slice(baja ? 1 : 0));
    if (!th) return;
    const { col } = th.dataset;
    cabeceras.forEach(o => o.removeAttribute('aria-sort'));
    th.setAttribute('aria-sort', baja ? 'descending' : 'ascending');
    const s = baja ? -1 : 1;
    const orden = [...d.opciones].sort((a, b) => s * (typeof a[col] === 'number' ? a[col] - b[col] : a[col].localeCompare(b[col], 'es')) || a.id - b.id);
    cuerpo.append(...orden.map(o => filas.get(o.id)));
  }
  cabeceras.forEach(th => $('button', th).addEventListener('click', () => {
    const clave = `${th.getAttribute('aria-sort') === 'ascending' ? '-' : ''}${th.dataset.col}`;
    ordenar(clave);
    url.guardar({ orden: clave });
  }));

  const poner = e => {
    const th = cabeceras.find(o => o.hasAttribute('aria-sort'));
    const actual = `${th.getAttribute('aria-sort') === 'descending' ? '-' : ''}${th.dataset.col}`;
    // Seguir un ancla también dispara popstate: si nada cambia, no se mueven las filas y no se pierde el foco.
    if (e.orden !== actual) ordenar(e.orden);
    elegir(porId.has(e.fila) ? e.fila : 1);
  };
  restaurar.push(poner);
  poner(url.leer());
}

function vistas(panel, visor) {
  const botones = $$(`[data-vistas="${panel}"] button`);
  botones.forEach(b => b.addEventListener('click', () => {
    visor.setVista(b.dataset.vista);
    pulsar(botones, x => x === b);
  }));
  return () => pulsar(botones, () => false);
}

function montarModelo(d) {
  let visor = null;
  let fase = 3;
  let alGirar = () => {};
  const botones = $$('.panel [data-fase]');
  iniciar.modelo = async () => {
    const e = estado('modelo');
    try {
      const { crearVisor3D } = await import('./visor-fea.js');
      visor = await crearVisor3D($('#m-lienzo'), d, { ...e, onGirar: () => alGirar() });
      if (!visor) return;
      alGirar = vistas('modelo', visor);
      visor.setPhase(fase);
      await visor.setMode('cad');
      visor.setPhase(fase);
    } catch (err) {
      iniciado.modelo = false;
      e.onError(`No se ha podido cargar el visor 3D (${err.message}).`, './datos/f4.stl');
    }
  };
  const poner = n => {
    fase = n;
    pulsar(botones, b => Number(b.dataset.fase) === n);
    pulsar($$('.en-codigo'), b => Number(b.dataset.fase) === n);
    visor?.setPhase(n);
  };
  $$('[data-fase]').forEach(b => b.addEventListener('click', () => {
    poner(Number(b.dataset.fase));
    if (ancho.matches) {
      if (activo !== 'modelo') { cerrarVideo(); mostrar('modelo'); }
    } else if (b.matches('.en-codigo')) {
      paneles.modelo.scrollIntoView({ block: 'nearest' });
    }
  }));
  poner(3);
}

function montarTension(d) {
  let visor = null;
  let alGirar = () => {};
  const mando = $('#t-carga');
  const cota = $('#t-cota');
  const curva = crearCurva($('#t-curva'), d.rotura);
  const escalas = $$('[data-escala]');
  const vertice = Number(mando.dataset.vertice);
  const techo = d.tension.resistencia;
  const bandas = BANDAS_FEA.map((c, i) => {
    const s = document.createElement('span');
    s.style.borderTopColor = c;
    s.textContent = es((techo / BANDAS_FEA.length) * i, i ? 1 : 0);
    return s;
  });
  $('#t-bandas').append(...bandas, Object.assign(document.createElement('span'), { className: 'tope', textContent: `${techo} MPa` }));
  const amplia = () => $('[data-escala="36"]').getAttribute('aria-pressed') === 'true';
  const leer = () => {
    const kg = Number(mando.value);
    const n = (d.pieza.carga_objetivo_n * kg) / d.pieza.carga_objetivo_kg;
    // El vértice y el informe miden cosas distintas. El color y la banda son los del vértice.
    const enVertice = (vertice * kg) / d.pieza.carga_objetivo_kg;
    const informe = es((d.tension.tension * kg) / d.pieza.carga_objetivo_kg, 2);
    const [pide, mide] = $('#t-lectura').children;
    pide.textContent = `${kg} kg · ${es(n, 0)} N`;
    mide.textContent = `vértice ${es(enVertice, 2)} MPa · informe ${informe} MPa`;
    mando.setAttribute('aria-valuetext', `${kg} kilos, vértice ${es(enVertice, 2)} megapascales, informe ${informe}`);
    cota.firstChild.textContent = `vértice ${es(enVertice, 2)} MPa`;
    const banda = bandaDe(enVertice, techo);
    bandas.forEach((s, i) => s.classList.toggle('activa', i === banda));
    curva.setNewtons(n);
    visor?.setCarga(kg);
  };
  mando.addEventListener('input', leer);
  escalas.forEach(b => b.addEventListener('click', () => {
    pulsar(escalas, x => x === b);
    visor?.setAmplificar(amplia());
  }));
  leer();

  iniciar.tension = async () => {
    const e = estado('tension');
    try {
      const { crearVisor3D } = await import('./visor-fea.js');
      visor = await crearVisor3D($('#t-lienzo'), d, {
        ...e,
        onGirar: () => alGirar(),
        onCritico({ x, y, tapado }) {
          cota.hidden = false;
          cota.classList.toggle('tapado', tapado);
          cota.lastChild.textContent = tapado ? ', tapado' : '';
          // Si no cabe a la derecha del punto, va a la izquierda.
          cota.classList.toggle('izquierda', x + (tapado ? 230 : 170) > cota.parentElement.clientWidth);
          cota.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        },
      });
      if (!visor) return;
      alGirar = vistas('tension', visor);
      visor.setAmplificar(amplia());
      visor.setCarga(Number(mando.value));
      await visor.setMode('fea');
    } catch (err) {
      iniciado.tension = false;
      e.onError(`No se ha podido cargar el visor 3D (${err.message}).`, './datos/tension.fea.gz');
    }
  };
}

/* ---------- Arranque ---------- */
colocar();
ancho.addEventListener('change', colocar);
mirar();

async function arrancar() {
  const res = await fetch('./datos/dossier.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  dossier = await res.json();
  montarGcode(dossier);
  montarModelo(dossier);
  montarTension(dossier);
  montarLaminados(dossier);
  if (ancho.matches) encender(activo);
  else for (const h of $$('.hueco')) if (h.getBoundingClientRect().top < innerHeight + 300) encender($('.panel', h)?.dataset.panel);
}

arrancar().catch(err => {
  for (const k of ['gcode', 'modelo', 'tension']) estado(k).onError(`No se han podido leer los datos (${err.message}).`, './datos/dossier.json');
});
