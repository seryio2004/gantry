// Impresión: laminar con el programa oficial, probar el G-code antes de imprimir, buscar la mejor forma de hacerlo y modelar con código.
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as sim from './simulaciones.mjs';
import { leerMalla, miniatura } from './malla.mjs';

const { Invalida } = sim;
export const carpeta = path.resolve(process.env.IMPRESIONES || '/impresiones');
const SERVICIO = process.env.LAMINADOR || 'http://laminador:8090', RAIZ = path.resolve(process.env.MODELOS || '/modelos');
const trabajos = new Map(), cola = [], MAX = 60;
let ocupado = false;
export const idValido = id => /^p\d{8}-\d{6}-[0-9a-f]{4}$/.test(id);
const guardar = async t => { const f = path.join(carpeta, t.id, 'trabajo.json'); await fs.writeFile(`${f}.tmp`, JSON.stringify(t)); await fs.rename(`${f}.tmp`, f); };

// http de Node y no fetch: laminar una bandeja entera puede tardar minutos y fetch corta antes.
export function pedir(ruta, datos = {}) {
  return new Promise((bien, mal) => {
    const cuerpo = JSON.stringify(datos), r = http.request(`${SERVICIO}${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(cuerpo) }, timeout: 330000 }, res => {
      const p = []; res.on('data', d => p.push(d)); res.on('error', mal);
      res.on('end', () => { let d; try { d = JSON.parse(Buffer.concat(p)); } catch { return mal(new Error('Respuesta rara del laminador.')); } if (res.statusCode === 200) bien(d); else mal(res.statusCode === 400 ? new Invalida(d.error) : new Error(d.error)); });
    });
    r.on('timeout', () => r.destroy(new Invalida('El laminador ha tardado demasiado.'))); r.on('error', e => mal(e instanceof Invalida ? e : new Invalida('El laminador no responde. Mira si está en marcha el servicio laminador de Gantry.')));
    r.end(cuerpo);
  });
}

export async function iniciar() {
  await fs.mkdir(carpeta, { recursive: true });
  for (const id of await fs.readdir(carpeta)) if (idValido(id)) try {
    const t = JSON.parse(await fs.readFile(path.join(carpeta, id, 'trabajo.json'), 'utf8'));
    if (['en-cola', 'haciendo'].includes(t.estado)) { Object.assign(t, { estado: 'error', error: 'Se interrumpió al reiniciar el servicio.' }); await guardar(t); }
    trabajos.set(id, t);
  } catch { /* carpeta a medias */ }
}

const OBJETIVOS = {
  equilibrio: { coste: 1, resistencia: 1, velocidad: 1, acabado: 1 }, coste: { coste: 5, resistencia: 1, velocidad: 1, acabado: .5 },
  resistencia: { coste: .7, resistencia: 5, velocidad: .7, acabado: .3 }, velocidad: { coste: .7, resistencia: .7, velocidad: 5, acabado: .3 }, acabado: { coste: .5, resistencia: .5, velocidad: .5, acabado: 5 },
};
const recorta = (v, n) => String(v ?? '').slice(0, n);
export async function crear(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Invalida('Hace falta un objeto JSON.');
  const tipo = d.tipo || 'laminar';
  if (!['laminar', 'probar', 'optimizar'].includes(tipo)) throw new Invalida('El tipo tiene que ser «laminar», «probar» u «optimizar».');
  if (tipo === 'probar' ? typeof d.gcode !== 'string' : typeof d.pieza !== 'string') throw new Invalida(tipo === 'probar' ? 'Falta la ruta del G-code.' : 'Falta la ruta de la pieza.');
  if (tipo === 'optimizar') {
    if (d.objetivo !== undefined && !OBJETIVOS[d.objetivo]) throw new Invalida(`El objetivo tiene que ser uno de estos: ${Object.keys(OBJETIVOS).join(', ')}.`);
    if (d.pesos !== undefined && (typeof d.pesos !== 'object' || !d.pesos || !Object.entries(d.pesos).every(([k, v]) => k in OBJETIVOS.equilibrio && Number.isFinite(v) && v >= 0) || !Object.values(d.pesos).some(v => v > 0))) throw new Invalida('«pesos» es {coste, resistencia, velocidad, acabado}, con números de cero en adelante.');
    if (d.materiales !== undefined && (!Array.isArray(d.materiales) || !d.materiales.length || d.materiales.length > 3)) throw new Invalida('Indica entre uno y tres materiales.');
    if (!!d.fijar?.length !== !!d.cargas?.length) throw new Invalida('Para tener en cuenta la resistencia hacen falta las dos cosas: «fijar» y «cargas».');
  }
  if (cola.length >= MAX) throw new Invalida('Hay demasiados trabajos en espera.');
  const f = new Date(), dos = n => String(n).padStart(2, '0'), id = `p${f.getFullYear()}${dos(f.getMonth() + 1)}${dos(f.getDate())}-${dos(f.getHours())}${dos(f.getMinutes())}${dos(f.getSeconds())}-${randomBytes(2).toString('hex')}`;
  const { origen, nombre, ...peticion } = d, objeto = recorta(d.pieza || d.gcode, 300);
  const t = { id, tipo, estado: 'en-cola', creado: f.toISOString(), origen: origen === 'agente' ? 'agente' : 'web', objeto, nombre: recorta(nombre, 120) || path.basename(objeto).replace(/\.\w+$/, '').replace(/-[0-9a-f]{8}$/, '').replace(/[-_]+/g, ' '), peticion: { ...peticion, tipo } };
  await fs.mkdir(path.join(carpeta, id)); await guardar(t); trabajos.set(id, t); cola.push(id); avanzar();
  return t;
}

async function avanzar() {
  if (ocupado || !cola.length) return;
  ocupado = true; const t = trabajos.get(cola.shift());
  try {
    if (t) {
      t.estado = 'haciendo'; await guardar(t); const { tipo, ...p } = t.peticion, antes = Date.now();
      t.resultado = tipo === 'optimizar' ? await optimizar(t, p) : await pedir(`/${tipo}`, { ...p, id: t.id });
      t.estado = 'listo'; t.tardo = Math.round((Date.now() - antes) / 100) / 10; delete t.paso;
    }
  } catch (e) { if (!(e instanceof Invalida)) console.error(e); Object.assign(t, { estado: 'error', error: e instanceof Invalida ? e.message : 'No se pudo hacer.' }); }
  finally { if (t && trabajos.has(t.id)) await guardar(t).catch(() => {}); ocupado = false; avanzar(); }
}

/** Prueba posturas × recetas × materiales laminando de verdad cada una, y con carga ensaya cada postura con el motor de esfuerzos. */
async function optimizar(t, p) {
  const paso = async (texto, hecho) => { t.paso = { texto, hecho }; await guardar(t).catch(() => {}); };
  await paso('Midiendo posturas', 0);
  const { orientaciones } = await pedir('/orientar', { pieza: p.pieza }), carga = !!p.cargas?.length, materiales = p.materiales || [p.material || 'PLA'];
  // Con carga interesa una postura por cada eje de capas; sin carga, las dos que mejor se imprimen.
  const posturas = carga ? ['x', 'y', 'z'].map(e => orientaciones.find(o => o.capas === e)) : orientaciones.slice(0, 2);
  const fuerza = {}, propiedades = JSON.parse(await fs.readFile('calculo/materiales.json', 'utf8'));
  if (carga) {
    const casos = posturas.flatMap(o => materiales.map(m => [o.capas, m])); let n = 0;
    for (const [, m] of casos) if (!propiedades[m]) throw new Invalida(`No tengo la resistencia de «${m}». Con carga, elige entre ${Object.keys(propiedades).filter(k => propiedades[k].grupo === 'Impresas en 3D').join(', ')}.`);
    for (const [capas, material] of casos) {
      await paso(`Ensayando con las capas en ${capas.toUpperCase()} · ${material}`, .05 + .45 * n++ / casos.length);
      const e = await sim.crear({ tipo: 'esfuerzo', pieza: p.pieza, fijar: p.fijar, cargas: p.cargas, material, capas, precision: p.precision || 'rapida', reutilizar: true, origen: t.origen, nombre: `Capas en ${capas.toUpperCase()} · ${material}` });
      await sim.esperar(e.id, 11 * 60000); const s = await sim.ver(e.id);
      if (s?.estado !== 'listo') throw new Invalida(`El ensayo de resistencia no salió: ${s?.error || 'sin respuesta'}`);
      fuerza[`${capas}|${material}`] = { id: e.id, seguridad: s.resultado.seguridad, avisos: s.resultado.avisos || [] };
    }
  }
  const { recetas } = await pedir('/opciones'), lista = posturas.flatMap(o => materiales.flatMap(material => Object.keys(recetas).map(receta => ({ o, material, receta })))), opciones = []; let hechas = 0; const fallos = [];
  const una = async ({ o, material, receta }) => {
    try {
      const { ficha: f, prueba: r } = await pedir('/laminar', { id: `${t.id}/tmp-${receta}-${o.arriba.replace('-', 'n')}-${material.toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 60), pieza: p.pieza, impresora: p.impresora, boquilla: p.boquilla, material, receta, arriba: o.arriba, ajustes: p.ajustes, capas: false });
      const e = fuerza[`${o.capas}|${material}`];
      opciones.push({ arriba: o.arriba, capas: o.capas, material, receta, nombre: f.receta_nombre, capa: f.capa, paredes: f.paredes, relleno: f.relleno, soportes: f.soportes, segundos: r.segundos, gramos: r.gramos, coste: r.coste, veredicto: r.veredicto, problemas: r.problemas.map(x => x.texto), soporte: r.soporte, macizo: f.macizo,
        ...e ? { seguridad: Math.round(e.seguridad * f.macizo * 100) / 100, seguridad_maciza: e.seguridad, ensayo: e.id } : {},
        fuerza: e ? e.seguridad * f.macizo : f.macizo * (propiedades[material]?.entre_capas ?? 25) / 28, calidad: (1 / f.capa) * (1 - r.soporte / 100) / (1 + r.luz / 10) });
    } catch (e) { if (!(e instanceof Invalida)) throw e; fallos.push(`${recetas[receta].nombre}, ${o.arriba} arriba, ${material}: ${e.message}`); }
    await paso(`Laminando ${++hechas} de ${lista.length}`, (carga ? .5 : .05) + (carga ? .45 : .9) * hechas / lista.length);
  };
  const pendientes = [...lista]; await Promise.all([0, 1].map(async () => { while (pendientes.length) await una(pendientes.shift()); }));
  for (const d of await fs.readdir(path.join(carpeta, t.id), { withFileTypes: true })) if (d.isDirectory()) await fs.rm(path.join(carpeta, t.id, d.name), { recursive: true, force: true });
  if (!opciones.length) throw new Invalida(`No se ha podido laminar de ninguna forma. ${fallos[0] || ''}`);
  const minimo = Number(p.seguridad_minima) > 0 ? Number(p.seguridad_minima) : 2, pesos = { coste: 0, resistencia: 0, velocidad: 0, acabado: 0, ...p.pesos || OBJETIVOS[p.objetivo || 'equilibrio'] }, suma = Object.values(pesos).reduce((a, b) => a + b);
  // Escala logarítmica: pasar de 1 h a 2 h cuenta igual que pasar de 2 h a 4 h.
  const nota = (k, alto) => { const v = opciones.map(o => Math.log(Math.max(o[k], 1e-6))), a = Math.min(...v), b = Math.max(...v); return o => b - a < 1e-6 ? 1 : (alto ? Math.log(Math.max(o[k], 1e-6)) - a : b - Math.log(Math.max(o[k], 1e-6))) / (b - a); };
  const n = { coste: nota('coste', false), resistencia: nota('fuerza', true), velocidad: nota('segundos', false), acabado: nota('calidad', true) };
  for (const o of opciones) {
    o.notas = Object.fromEntries(Object.entries(n).map(([k, f]) => [k, Math.round(100 * f(o))])); o.nota = Math.round(Object.entries(pesos).reduce((a, [k, w]) => a + w * o.notas[k], 0) / suma);
    o.descarte = o.veredicto === 'fallara' ? 'Fallaría al imprimir' : carga && o.seguridad < minimo ? `Aguanta ${String(o.seguridad).replace('.', ',')} veces la carga y pides ${String(minimo).replace('.', ',')}` : '';
  }
  opciones.sort((a, b) => !!a.descarte - !!b.descarte || b.nota - a.nota);
  const mejor = opciones[0]; for (const o of opciones) { delete o.fuerza; delete o.calidad; }
  await paso('Preparando la mejor', .97);
  const { ficha, prueba } = await pedir('/laminar', { id: t.id, pieza: p.pieza, impresora: p.impresora, boquilla: p.boquilla, material: mejor.material, receta: mejor.receta, arriba: mejor.arriba, ajustes: p.ajustes });
  const avisos = [...new Set(Object.values(fuerza).flatMap(x => x.avisos))];
  if (carga) avisos.push('La seguridad sale del ensayo con la pieza maciza multiplicado por la parte que queda rellena. Es una aproximación: no está contrastada con piezas rotas.'); else avisos.push('Sin fuerzas, la resistencia solo compara material y relleno. Indica dónde se sujeta y qué carga lleva para ensayarla de verdad.');
  if (mejor.descarte) avisos.unshift(`Ninguna opción cumple. La menos mala: ${mejor.descarte.toLowerCase()}.`);
  return { ficha, prueba, mejor, opciones, orientaciones, pesos, ...carga && { seguridad_minima: minimo }, avisos, fallos: fallos.slice(0, 10) };
}

const corto = ({ resultado: r, peticion, ...t }) => ({ ...t, ...r && { veredicto: r.prueba.veredicto, segundos: r.prueba.segundos, gramos: r.prueba.gramos, coste: r.prueba.coste, impresora: r.prueba.impresora, material: r.prueba.material } });
export const listar = () => [...trabajos.values()].sort((a, b) => b.id.localeCompare(a.id)).map(corto);
export function ver(id) {
  const t = trabajos.get(id);
  if (!t) return null;
  // Una revisión reutiliza el archivo original. Los trabajos internos no se sirven por /archivos.
  const original = t.tipo === 'probar' && t.objeto.startsWith('_impresiones/');
  const descarga = t.tipo === 'probar' && !original
    ? `archivos/${t.objeto.split('/').map(encodeURIComponent).join('/')}`
    : `api/impresiones/${original ? encodeURIComponent(t.objeto.split('/')[1]) : id}/pieza.gcode`;
  return { ...t, descarga };
}
export function esperar(id, ms) {
  const fin = Date.now() + ms;
  return new Promise(ok => { const mira = () => { const t = trabajos.get(id); if (!t || ['listo', 'error'].includes(t.estado) || Date.now() > fin) ok(t); else setTimeout(mira, 250); }; mira(); });
}
export async function borrar(id) {
  const t = trabajos.get(id); if (!t) return false;
  if (t.estado === 'haciendo') throw new Invalida('Está en marcha; espera a que termine.');
  const i = cola.indexOf(id); if (i >= 0) cola.splice(i, 1);
  trabajos.delete(id); await fs.rm(path.join(carpeta, id), { recursive: true, force: true }); return true;
}
export const nombreGcode = id => { const t = trabajos.get(id), r = t?.resultado; return `${(t?.nombre || 'pieza').normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}${r?.ficha ? `-${r.ficha.receta}-${r.ficha.material}` : ''}.gcode`; };

// La pieza en la postura en la que se imprime, con lo que cuelga en rojo.
const GIROS = { z: v => v, '-z': ([x, y, z]) => [x, -y, -z], x: ([x, y, z]) => [-z, y, x], '-x': ([x, y, z]) => [z, y, -x], y: ([x, y, z]) => [x, -z, y], '-y': ([x, y, z]) => [x, z, -y] };
export async function imagen(pieza, arriba = 'z') {
  const f = path.resolve(RAIZ, String(pieza)); if (!f.startsWith(RAIZ + path.sep)) return null;
  const t = leerMalla(await fs.readFile(f), f), c = new Float32Array(t.length), g = GIROS[arriba] || GIROS.z; let suelo = Infinity;
  for (let i = 0; i < t.length; i += 3) { const v = g([t[i], t[i + 1], t[i + 2]]); t.set(v, i); suelo = Math.min(suelo, v[2]); }
  for (let i = 0; i < t.length; i += 9) {
    const a = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]], b = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const cuelga = n[2] / (Math.hypot(...n) || 1) < -.71 && Math.max(t[i + 2], t[i + 5], t[i + 8]) > suelo + .05; for (let k = 0; k < 9; k += 3) c.set(cuelga ? [.86, .2, .12] : [.89, .44, .23], i + k);
  }
  return miniatura(t, 800, 600, null, c);
}
