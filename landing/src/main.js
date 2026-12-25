// Demo: una pieza, cuatro teclas, un visor. El anexo (anexo.js), Three.js y los G-code se cargan cuando hacen falta.
import { es, leerDossier } from './lienzo.js';
import { crearNube } from './nube.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const D = JSON.parse($('#demo-datos').textContent);
const MODULOS = ['pieza', 'carga', 'ajustes', 'impresion'];
const APARTADO_DE = { pieza: 'modelo', carga: 'ensayo', ajustes: 'ajustes', impresion: 'impresion' };
const APARTADOS = ['modelo', 'ensayo', 'ajustes', 'impresion', 'integracion', 'impresoras', 'validacion'];
const entre = (v, a, b, d) => { const n = Math.round(Number(v)); return v !== null && v !== '' && Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };

/* ---------- Estado y dirección ----------
   Demo: ?modulo=carga&peso=26&ajuste=2&apoyos=si   Anexo: ?vista=datos&apartado=impresion&capa=49&soportes=si
   Lo que vale lo de siempre no se escribe. Los valores de la demo siguen en la dirección del anexo para poder volver a ellos. */
const DEL_ANEXO = { modelo: ['fase'], ensayo: ['carga', 'escala'], ajustes: ['fila', 'orden'], impresion: ['capa', 'soportes', 'aislar'], integracion: ['sintoma'], impresoras: ['buscar', 'pagina'], validacion: [] };
// Anclas de la versión anterior de la página.
const ANCLAS = {
  modelar_pieza: 'modelo', simular_esfuerzo: 'ensayo', optimizar_impresion: 'ajustes', 'grafico-laminados': 'ajustes', probar_gcode: 'impresion', gcode: 'impresion',
  'imprimir-mejor': 'integracion', mcp: 'integracion', instalar: 'integracion', impresoras: 'impresoras', validacion: 'validacion',
};

function leerUrl() {
  const p = new URLSearchParams(location.search);
  const ancla = location.hash.slice(1);
  // Más antiguo aún: el estado iba en el ancla, #capa=47&soportes=si.
  if (ancla.includes('=')) for (const [k, v] of new URLSearchParams(ancla)) p.set(k, v);
  let apartado = p.get('apartado');
  let vista = p.get('vista') === 'datos' ? 'datos' : 'demo';
  if (vista === 'demo') {
    const antiguo = ANCLAS[ancla] || (['capa', 'soportes', 'aislar'].some(k => p.has(k)) ? 'impresion' : ['fila', 'orden'].some(k => p.has(k)) ? 'ajustes' : null);
    if (antiguo) { vista = 'datos'; apartado = antiguo; }
  }
  const modulo = MODULOS.includes(p.get('modulo')) ? p.get('modulo') : 'pieza';
  return {
    vista,
    modulo,
    peso: entre(p.get('peso'), 0, D.kgTope, D.kg),
    ajuste: entre(p.get('ajuste'), 1, D.opciones.length, 1),
    apoyos: p.get('apoyos') === 'si',
    apartado: APARTADOS.includes(apartado) ? apartado : APARTADO_DE[modulo],
    anexo: Object.fromEntries(Object.values(DEL_ANEXO).flat().filter(k => p.has(k)).map(k => [k, p.get(k)])),
  };
}

const E = leerUrl();

function componer(e = E) {
  const p = new URLSearchParams();
  if (e.vista === 'datos') {
    p.set('vista', 'datos');
    p.set('apartado', e.apartado);
  }
  if (e.modulo !== 'pieza') p.set('modulo', e.modulo);
  if (e.peso !== D.kg) p.set('peso', e.peso);
  if (e.ajuste !== 1) p.set('ajuste', e.ajuste);
  if (e.apoyos) p.set('apoyos', 'si');
  if (e.vista === 'datos') for (const k of DEL_ANEXO[e.apartado]) if (e.anexo[k] != null && e.anexo[k] !== '') p.set(k, e.anexo[k]);
  return `${location.pathname}${p.size ? `?${p}` : ''}`;
}

let reloj = 0;
function volcar() {
  clearTimeout(reloj);
  reloj = 0;
  history.replaceState(history.state, '', componer());
}
// Los cambios seguidos de un mando se agrupan y reemplazan la entrada actual.
function guardar() {
  clearTimeout(reloj);
  reloj = setTimeout(volcar, 200);
}
// Cambiar de módulo, de vista o de apartado deja su entrada: Atrás devuelve a lo de antes.
function ir(cambios) {
  if (reloj) volcar();
  Object.assign(E, cambios);
  history.pushState(null, '', componer());
  pintar();
}

/* ---------- Visor ---------- */
const pantalla = $('#pantalla');
const fija = $('#pieza-fija');
const lienzo = $('#c-3d');
const cEstado = $('#estado');
const decir = texto => { cEstado.hidden = !texto; cEstado.textContent = texto || ''; };
const anunciar = texto => { $('#anuncio').textContent = texto; };

let visor = null;
let pidiendo = null;
function pedirVisor() {
  pidiendo ??= import('./visor3d.js').then(m => {
    visor = m.crearVisor3D(lienzo, { dimensiones: D.dimensiones, tension: D.tension, kgInforme: D.kg, onDibujar: colocarFlecha });
    return visor;
  });
  return pidiendo;
}

function colocarFlecha({ punto }) {
  const f = $('#flecha-peso');
  const { x, y } = punto(PESO_EN);
  f.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  f.hidden = false;
}
// Punto de la cara cargada en el ensayo guardado.
const PESO_EN = { p: [60, 12, 80] };

// El lienzo es transparente y va encima de la imagen fija, con la misma cámara: se retira cuando ya hay algo dibujado.
let listo = false;
function dibujado() {
  listo = true;
  fija.hidden = true;
}

let nube = null;
let capas = null;

const MOSTRAR = {
  async pieza() {
    try {
      const v = await pedirVisor();
      if (E.modulo !== 'pieza') return;
      await v.verModelo(3);
      if (E.modulo !== 'pieza') return;
      dibujado();
      lienzo.classList.add('libre');
      lienzo.tabIndex = 0;
      lienzo.setAttribute('aria-label', 'Escuadra en 3D. Se gira arrastrando o con las flechas del teclado; Inicio recupera la vista.');
      v.setLibre(true);
    } catch {
      // Sin WebGL o sin red queda la imagen fija, que ya enseña la pieza.
      if (E.modulo !== 'pieza') return;
      fija.hidden = false;
      lienzo.hidden = true;
      $('#pista-texto').textContent = 'El giro no está disponible en este navegador';
    }
  },
  async carga() {
    decir('Cargando la simulación, 1,1 MB');
    try {
      const v = await pedirVisor();
      if (E.modulo !== 'carga') return;
      v.setLibre(false);
      v.setCarga(E.peso);
      await v.verEnsayo();
      if (E.modulo !== 'carga') return;
      dibujado();
      leerPeso();
      decir('');
    } catch (err) {
      if (E.modulo === 'carga') decir(`No se ha podido dibujar la simulación (${err.message}).`);
    }
  },
  ajustes() {
    nube ??= crearNube($('#c-nube'), D.opciones, { campo: 'gramos', paso: 10, titulo: 'gramos de plástico', unidad: ' g' });
    leerAjuste();
  },
  async impresion() {
    leerApoyos();
    decir('Leyendo las capas, 0,4 MB');
    try {
      if (!capas) {
        const [{ crearVisorCapas }, d] = await Promise.all([import('./visor-capas.js'), leerDossier()]);
        capas ??= crearVisorCapas($('#c-capas'), d.gcode, { capa: D.capa, onAncla: colocarLlamada });
      }
      await capas.ver(E.apoyos ? 'con_soportes' : 'sin_soportes');
      if (E.modulo === 'impresion') decir('');
      capas.precargar();
    } catch (err) {
      if (E.modulo === 'impresion') decir(`No se han podido leer las capas (${err.message}).`);
    }
  },
};

/* La llamada va arriba y su línea baja hasta el tramo que queda en el aire. */
function colocarLlamada({ x, y }) {
  const caja = $('#llamada');
  const desde = [Math.min(x, caja.offsetLeft + caja.offsetWidth - 24), caja.offsetTop + caja.offsetHeight];
  const guia = $('#guia-llamada');
  $('path', guia).setAttribute('d', `M${desde[0]} ${desde[1]}L${x} ${y}`);
  $('circle', guia).setAttribute('cx', x);
  $('circle', guia).setAttribute('cy', y);
}

/* ---------- Lecturas ---------- */
const mPeso = $('#m-peso');
const mAjuste = $('#m-ajuste');

function leerPeso() {
  const mm = `${es((D.tension.desplazamiento * E.peso) / D.kg, 2)} mm`;
  mPeso.value = E.peso;
  $('#v-peso').textContent = `${E.peso} kg`;
  $('#flecha-kg').textContent = `${E.peso} kg`;
  $('#v-mueve').textContent = mm;
  mPeso.setAttribute('aria-valuetext', `${E.peso} kilos, se desplaza ${mm}`);
  lienzo.setAttribute('aria-label', `Escuadra con ${E.peso} kilos encima, coloreada por esfuerzo. Se desplaza ${mm} como máximo.`);
  visor?.setCarga(E.peso);
  return `${E.peso} kilos. Desplazamiento máximo estimado, ${mm}.`;
}

const POSTURA = { '-z': 'Apoyada en el brazo', x: 'Apoyada en la placa' };
const minutos = o => Math.round(o.segundos / 60);
function comparar(o) {
  const a = D.opciones[0];
  if (o.id === a.id) return 'La primera de la lista. Las demás se comparan con ella.';
  const dm = Math.round((o.segundos - a.segundos) / 60);
  const plastico = o.gramos < a.gramos ? 'menos' : 'más';
  const tiempo = dm ? `tarda ${Math.abs(dm)} ${Math.abs(dm) === 1 ? 'minuto' : 'minutos'} ${dm > 0 ? 'más' : 'menos'}` : 'tarda lo mismo';
  const frase = `${POSTURA[o.arriba] ? `${POSTURA[o.arriba]}, usa` : 'Usa'} ${plastico} plástico y ${tiempo}`;
  return o.veredicto === 'lista' ? frase : `${frase}. Requiere revisión`;
}
function leerAjuste() {
  const o = D.opciones[E.ajuste - 1];
  const n = `${o.id} de ${D.opciones.length}`;
  const cifras = `${minutos(o)} min · ${es(o.gramos, 2)} g`;
  mAjuste.value = o.id;
  $('#v-ajuste').textContent = n;
  $('#v-receta').textContent = `${o.nombre} · ${o.material}`;
  $('#v-cifras').textContent = cifras;
  $('#v-compara').textContent = comparar(o);
  mAjuste.setAttribute('aria-valuetext', `${n}, ${o.nombre}, ${o.material}, ${cifras}`);
  nube?.elegir(o.id);
  return `${o.nombre}, ${o.material}, ${cifras}. ${comparar(o)}`;
}

function leerApoyos() {
  const con = E.apoyos;
  $('#m-apoyos').textContent = con ? 'Quitar apoyos' : 'Añadir apoyos';
  $('#v-fallo').textContent = con ? `Gantry ya no detecta el problema\u00a0· ${es(D.masGramos, 2)}\u00a0g\u00a0más` : 'Gantry avisa: así fallaría';
  $('#v-fallo-nota').textContent = con ? 'Es una predicción. No garantiza que la impresión salga bien.' : `El refuerzo empieza en la capa ${D.capa}, sin nada debajo.`;
  $('#llamada').textContent = con ? `Ahora el refuerzo empieza sobre los apoyos, que llegan hasta la capa ${D.capa - 2}.` : `Aquí la impresora empezaría a echar plástico en el aire (capa ${D.capa}).`;
  $('#l-aire').textContent = con ? ', sobre apoyos' : ', sin pieza debajo';
  $('#l-apoyos').hidden = !con;
  $('#c-capas').setAttribute('aria-label', `Escuadra tumbada en la capa ${D.capa}, ${con ? 'con apoyos debajo del refuerzo' : 'con el refuerzo en el aire'}.`);
  return $('#v-fallo').textContent;
}

mPeso.addEventListener('input', () => { E.peso = Number(mPeso.value); leerPeso(); guardar(); });
mAjuste.addEventListener('input', () => { E.ajuste = Number(mAjuste.value); leerAjuste(); guardar(); });
// En voz alta, solo al soltar.
mPeso.addEventListener('change', () => anunciar(leerPeso()));
mAjuste.addEventListener('change', () => anunciar(leerAjuste()));
$('#m-apoyos').addEventListener('click', () => {
  E.apoyos = !E.apoyos;
  MOSTRAR.impresion();
  anunciar(leerApoyos());
  guardar();
});

/* ---------- Cambio de tecla ---------- */
const teclas = $$('[data-ir]');
let puesto = '';
function pintarModulo() {
  if (puesto === E.modulo) return MOSTRAR[E.modulo]();
  puesto = E.modulo;
  decir('');
  pantalla.dataset.modulo = E.modulo;
  pantalla.setAttribute('aria-labelledby', `t-${E.modulo}`);
  teclas.forEach(t => {
    const si = t.dataset.ir === E.modulo;
    t.setAttribute('aria-selected', String(si));
    t.tabIndex = si ? 0 : -1;
  });
  $$('#demo [data-de]').forEach(n => {
    const si = n.dataset.de === E.modulo;
    if (n.classList.contains('capa-info')) n.hidden = !si;
    else n.classList.toggle('activo', si);
  });
  const con3d = E.modulo === 'pieza' || E.modulo === 'carga';
  lienzo.classList.remove('libre');
  lienzo.removeAttribute('tabindex');
  lienzo.hidden = !con3d;
  fija.hidden = !con3d || listo;
  $('#c-nube').hidden = E.modulo !== 'ajustes';
  $('#c-capas').hidden = E.modulo !== 'impresion';
  const apartado = APARTADO_DE[E.modulo];
  $('#a-datos').href = componer({ ...E, vista: 'datos', apartado, anexo: {} });
  return MOSTRAR[E.modulo]();
}

teclas.forEach((t, i) => {
  t.addEventListener('click', () => { if (E.modulo !== t.dataset.ir) ir({ modulo: t.dataset.ir }); });
  t.addEventListener('keydown', e => {
    const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: teclas.length - 1 }[e.key];
    if (n === undefined) return;
    e.preventDefault();
    const otra = teclas[(n + teclas.length) % teclas.length];
    otra.focus();
    otra.click();
  });
});
// Atajo de la primera vista: la carga con el mando al tope. Esta tecla se oculta, así que el foco sigue en el mando.
$('#m-tope').addEventListener('click', () => {
  ir({ modulo: 'carga', peso: D.kgTope });
  mPeso.focus({ preventScroll: true });
  anunciar(leerPeso());
});
// Al acercarse a una tecla que lleva a Carga se va pidiendo lo suyo.
for (const t of ['#t-carga', '#m-tope']) $(t).addEventListener('pointerenter', () => import('./visor3d.js').then(m => m.leerEnsayo()).catch(() => {}), { once: true });

/* ---------- Vistas ---------- */
let anexo = null;
let vistaPuesta = '';
let alturaDemo = 0;
const TITULO = document.title;

async function pintarAnexo() {
  const m = await import('./anexo.js');
  anexo ??= m.montarAnexo({ demo: D, guardar: cambios => { Object.assign(E.anexo, cambios); guardar(); } });
  if (E.vista === 'datos') anexo.mostrar(E.apartado, E.anexo);
}

function pintar() {
  const datos = E.vista === 'datos';
  document.documentElement.classList.toggle('en-datos', datos);
  $('#demo').hidden = datos;
  $('#datos').hidden = !datos;
  $('#pie').hidden = datos;
  if (datos) {
    $$('[data-ficha]').forEach(f => { f.hidden = f.dataset.ficha !== E.apartado; });
    $$('[data-apartado]').forEach(a => {
      if (a.dataset.apartado === E.apartado) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
      a.href = componer({ ...E, apartado: a.dataset.apartado, anexo: {} });
    });
    $('#apartado-corto').value = E.apartado;
    $('#volver').href = componer({ ...E, vista: 'demo' });
    document.title = `${$(`[data-apartado="${E.apartado}"]`).textContent} · Datos técnicos de Gantry`;
    pintarAnexo();
  } else {
    document.title = TITULO;
    leerPeso();
    leerAjuste();
    leerApoyos();
    pintarModulo();
  }
  const cambia = vistaPuesta && vistaPuesta !== E.vista;
  vistaPuesta = E.vista;
  return cambia;
}

const simple = e => !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button);
$('#a-datos').addEventListener('click', e => {
  if (!simple(e)) return;
  e.preventDefault();
  alturaDemo = scrollY;
  // El anexo empieza con lo que se estaba viendo; lo que se cambie allí no toca la demo.
  ir({ vista: 'datos', apartado: APARTADO_DE[E.modulo], anexo: { carga: E.peso === D.kg ? null : E.peso, fila: E.ajuste === 1 ? null : E.ajuste, soportes: E.apoyos ? 'si' : null } });
  scrollTo(0, 0);
  $('#titulo-datos').focus({ preventScroll: true });
});
$('#volver').addEventListener('click', e => {
  if (!simple(e)) return;
  e.preventDefault();
  ir({ vista: 'demo' });
  scrollTo(0, alturaDemo);
  $('#a-datos').focus({ preventScroll: true });
});
$$('[data-apartado]').forEach(a => a.addEventListener('click', e => {
  if (!simple(e)) return;
  e.preventDefault();
  if (a.dataset.apartado !== E.apartado) ir({ apartado: a.dataset.apartado });
}));
$('#apartado-corto').addEventListener('change', e => ir({ apartado: e.target.value }));

/* ---------- Tráiler ---------- */
const dialogo = $('#trailer');
const video = $('#video');
const abreTrailer = $('#ver-trailer');
abreTrailer.addEventListener('click', () => {
  if (reloj) volcar();
  if (!video.src) video.src = './gantry-trailer-720p.mp4';
  dialogo.showModal();
  // Una entrada propia, para que Atrás lo cierre sin salir de la página.
  history.pushState({ trailer: true }, '', location.href);
  video.play().catch(() => {});
});
$('#cerrar-trailer').addEventListener('click', () => dialogo.close());
dialogo.addEventListener('click', e => { if (e.target === dialogo) dialogo.close(); });
dialogo.addEventListener('close', () => {
  video.pause();
  abreTrailer.focus({ preventScroll: true });
  if (history.state?.trailer) history.back();
});

addEventListener('popstate', () => {
  if (dialogo.open) { dialogo.close(); return; }
  clearTimeout(reloj);
  reloj = 0;
  Object.assign(E, leerUrl());
  if (pintar()) scrollTo(0, E.vista === 'demo' ? alturaDemo : 0);
});
addEventListener('hashchange', () => { if (location.hash) history.replaceState(null, '', componer()); });

/* ---------- Arranque ---------- */
if (location.hash || location.search) history.replaceState(null, '', componer());
else if (history.state) history.replaceState(null, '');
pintar();
