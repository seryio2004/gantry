// Cola de ensayos: valida, lanza el motor de Python de uno en uno y guarda cada resultado en su carpeta.
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { leerMalla, miniatura } from './malla.mjs';

const RAIZ = path.resolve(process.env.MODELOS || '/modelos'), DIR = path.resolve(process.env.SIMULACIONES || '/simulaciones');
const PYTHON = process.env.PYTHON || '/opt/calculo/bin/python', MOTOR = path.resolve('calculo/motor.py');
const LIMITE = 10 * 60 * 1000, COLA_MAX = 80;
// Un resultado de otra versión del motor no se reutiliza.
const MOTOR_HUELLA = JSON.parse(readFileSync('calculo/validacion.json', 'utf8')).huella;
const estados = new Map(), cola = [], esperas = new Map();
let ocupado = false;
const avisos = new Set();
/** Avisa cada vez que un ensayo termina, falla o se borra. */
export const alCambiar = f => avisos.add(f);
const avisar = id => { for (const f of avisos) f(id); };
/** Pone un trabajo en la misma cola que los ensayos, para que no compitan por la máquina. */
export function encolar(trabajo) { cola.push(trabajo); avanzar(); }

export class Invalida extends Error {}
export const idValido = id => /^\d{8}-\d{6}-[0-9a-f]{4}$/.test(id);
const leer = async (id, f) => JSON.parse(await fs.readFile(path.join(DIR, id, f), 'utf8'));
async function escribir(id, f, datos) {
  const destino = path.join(DIR, id, f);
  await fs.writeFile(`${destino}.tmp`, JSON.stringify(datos)); await fs.rename(`${destino}.tmp`, destino);
}

export async function iniciar() {
  await fs.mkdir(DIR, { recursive: true });
  for (const id of await fs.readdir(DIR)) {
    if (!idValido(id)) continue;
    try {
      const e = await leer(id, 'estado.json');
      if (['en-cola', 'calculando'].includes(e.estado)) { Object.assign(e, { estado: 'error', error: 'Se interrumpió al reiniciar el servicio.' }); await escribir(id, 'estado.json', e); }
      estados.set(id, e);
    } catch { /* carpeta a medias: se ignora */ }
  }
}

// Un ensayo preparado vive en <versión>/ensayos.json con rutas relativas a la versión.
export async function preparado(version, id) {
  const base = path.resolve(RAIZ, String(version || ''));
  if (!base.startsWith(RAIZ + path.sep)) throw new Invalida('Versión no válida.');
  let lista;
  try { lista = JSON.parse(await fs.readFile(path.join(base, 'ensayos.json'), 'utf8')); } catch { throw new Invalida(`«${version}» no tiene ensayos preparados.`); }
  const e = lista.find(x => x.id === id);
  if (!e) throw new Invalida(`No existe el ensayo «${id}». Hay: ${lista.map(x => x.id).join(', ')}.`);
  const p = { ...e, ensayo: id }; delete p.id;
  for (const k of ['pieza', 'montaje']) if (p[k]) p[k] = path.posix.normalize(`${path.relative(RAIZ, base)}/${p[k]}`).replace(/\/$/, '');
  return p;
}

// Un ensayo ya hecho con las mismas condiciones y las mismas piezas no se repite.
async function huella(p) {
  const { nombre, origen, reutilizar, ensayo, etiqueta, ...resto } = p, base = path.resolve(RAIZ, String(p.montaje || '')), h = createHash('sha1').update(MOTOR_HUELLA + JSON.stringify(Object.entries(resto).sort()));
  if (p.tipo === 'esfuerzo') {
    const f = path.resolve(RAIZ, String(p.pieza)); if (!f.startsWith(RAIZ + path.sep)) return '';
    try { const i = await fs.stat(f); return h.update(`${f}|${i.size}|${i.mtimeMs}`).digest('hex'); } catch { return ''; }
  }
  if (!base.startsWith(RAIZ + path.sep)) return '';
  try {
    const f = path.join(base, 'montaje.json'), m = JSON.parse(await fs.readFile(f, 'utf8'));
    for (const a of [f, ...(m.piezas || []).map(x => path.resolve(base, x.archivo))]) { const i = await fs.stat(a); h.update(`${a}|${i.size}|${i.mtimeMs}`); }
  } catch { return ''; }
  return h.digest('hex');
}

const texto = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
export async function crear(entrada) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) throw new Invalida('Hace falta un objeto JSON.');
  const p = entrada.version && entrada.ensayo && !entrada.tipo ? { ...await preparado(entrada.version, entrada.ensayo), origen: entrada.origen } : { ...entrada };
  if (!['esfuerzo', 'tolerancias', 'anclaje'].includes(p.tipo)) throw new Invalida('El tipo tiene que ser «esfuerzo», «tolerancias» o «anclaje».');
  if (p.tipo === 'esfuerzo' && typeof p.pieza !== 'string') throw new Invalida('Falta la ruta de la pieza.');
  if (p.tipo === 'esfuerzo' && p.referencia !== undefined && typeof p.referencia !== 'string') throw new Invalida('«referencia» es la ruta de la pieza donde se marcaron las zonas.');
  if (p.tipo === 'tolerancias' && typeof p.montaje !== 'string' && !Array.isArray(p.piezas)) throw new Invalida('Falta el montaje (carpeta de la versión) o la lista de piezas.');
  if (p.tipo === 'anclaje' && typeof p.montaje !== 'string') throw new Invalida('Falta el montaje (carpeta de la versión).');
  const marca = p.reutilizar && p.tipo !== 'tolerancias' ? await huella(p) : '';
  if (marca) { const ya = [...estados.values()].find(x => x.huella === marca && x.estado !== 'error' && (p.rampa || x.datos)); if (ya) return ya; }
  if (cola.length >= COLA_MAX) throw new Invalida('Hay demasiados ensayos en espera. Prueba dentro de un rato.');
  const d = new Date(), dos = n => String(n).padStart(2, '0');
  const id = `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}-${randomBytes(2).toString('hex')}`;
  const e = {
    id, tipo: p.tipo, estado: 'en-cola', creado: d.toISOString(), origen: p.origen === 'agente' ? 'agente' : 'web',
    nombre: texto(p.nombre, 120) || ({ esfuerzo: 'Esfuerzo', anclaje: 'Con la correa puesta' }[p.tipo] || 'Holguras'), objeto: texto(p.pieza || p.montaje, 300), ensayo: texto(p.ensayo, 60), ...marca && { huella: marca }, ...p.rampa && { banco: true }, ...p.rotura && { rotura: true }, ...!p.rampa && p.tipo !== 'tolerancias' && { datos: true },
    material: texto(p.material, 20) || 'PLA', ...p.etiqueta && { etiqueta: texto(p.etiqueta, 120) },
  };
  await fs.mkdir(path.join(DIR, id)); await escribir(id, 'peticion.json', p); await escribir(id, 'estado.json', e);
  estados.set(id, e); cola.push(id); avanzar();
  return e;
}

async function avanzar() {
  if (ocupado || !cola.length) return;
  ocupado = true;
  const id = cola.shift();
  if (typeof id === 'function') { try { await id(); } catch (err) { console.error(err); } finally { ocupado = false; avanzar(); } return; }
  const e = estados.get(id);
  try {
    if (!e) return;
    e.estado = 'calculando'; e.empezado = new Date().toISOString(); await escribir(id, 'estado.json', e);
    const { codigo, salida, cortado } = await ejecutar(path.join(DIR, id));
    if (codigo === 0) {
      const r = await leer(id, 'resultado.json');
      Object.assign(e, { estado: 'listo', segundos: r.segundos, ...r.rotura ? { rompe: r.rotura.pico } : r.tipo === 'anclaje' ? { limite: (r.limite_kg || 0) * 9.81 } : r.fuerza_limite ? { limite: r.fuerza_limite } : {}, veredicto: r.veredicto, cifra: r.tipo !== 'tolerancias' ? r.seguridad : r.parejas[r.peor].holgura });
    } else {
      let motivo = cortado ? 'Ha tardado más de diez minutos. Prueba con precisión rápida.' : 'El cálculo ha fallado, seguramente por falta de memoria. Prueba con precisión rápida.';
      try { motivo = JSON.parse(salida.trim().split('\n').pop()).error || motivo; } catch { /* sin mensaje propio */ }
      Object.assign(e, { estado: 'error', error: motivo });
    }
  } catch (err) { console.error(err); if (e) Object.assign(e, { estado: 'error', error: 'No se pudo ejecutar el ensayo.' }); }
  finally {
    if (e && estados.has(id)) await escribir(id, 'estado.json', e).catch(() => {});
    for (const f of esperas.get(id) || []) f();
    esperas.delete(id); avisar(id); ocupado = false; avanzar();
  }
}

const ejecutar = carpeta => python(MOTOR, carpeta, LIMITE);
export function python(guion, carpeta, limite) {
  return new Promise((bien, mal) => {
    const h = spawn(PYTHON, [path.resolve(guion), carpeta], { env: { ...process.env, MODELOS: RAIZ, MALLAS: path.join(DIR, '_mallas'), MKL_NUM_THREADS: '6', OMP_NUM_THREADS: '6', PYTHONDONTWRITEBYTECODE: '1', XDG_CACHE_HOME: '/tmp', HOME: '/tmp' } });
    let salida = '', cortado = false;
    const reloj = setTimeout(() => { cortado = true; h.kill('SIGKILL'); }, limite);
    h.stdout.on('data', d => { salida = (salida + d).slice(-60000); });
    h.stderr.on('data', d => process.stderr.write(d));
    h.on('error', mal); h.on('close', codigo => { clearTimeout(reloj); bien({ codigo, salida, cortado }); });
  });
}

/** Vuelve a calcular un ensayo antiguo en su sitio, para que guarde los datos que pide el informe. */
export async function repetir(id) {
  const e = estados.get(id); if (!e || ['en-cola', 'calculando'].includes(e.estado)) return;
  Object.assign(e, { estado: 'en-cola', datos: true }); await escribir(id, 'estado.json', e); cola.push(id); avanzar();
}
export const estado = id => estados.get(id);
export const listar = () => [...estados.values()].sort((a, b) => b.creado.localeCompare(a.creado));
export async function ver(id) {
  const e = idValido(id) && estados.get(id);
  if (!e) return null;
  return { ...e, peticion: await leer(id, 'peticion.json'), resultado: e.estado === 'listo' ? await leer(id, 'resultado.json') : null };
}
export function esperar(id, ms) {
  const e = estados.get(id);
  if (!e || !['en-cola', 'calculando'].includes(e.estado)) return Promise.resolve();
  return new Promise(f => { const r = setTimeout(f, ms); esperas.set(id, [...esperas.get(id) || [], () => { clearTimeout(r); f(); }]); });
}
export async function borrar(id) {
  const e = idValido(id) && estados.get(id);
  if (!e) return false;
  if (e.estado === 'calculando') throw new Invalida('Se está calculando ahora mismo; espera a que termine.');
  const i = cola.indexOf(id); if (i >= 0) cola.splice(i, 1);
  estados.delete(id); await fs.rm(path.join(DIR, id), { recursive: true, force: true }); avisar(id);
  return true;
}
export const carpeta = DIR;

const RAMPA = [[.80, .82, .84], [.97, .80, .63], [.93, .49, .24], [.72, .15, .09], [.38, .02, .05]];
export function color(u) {
  const x = Math.min(Math.max(u, 0), 1) * (RAMPA.length - 1), i = Math.min(Math.floor(x), RAMPA.length - 2), f = x - i;
  return RAMPA[i].map((c, k) => c + (RAMPA[i + 1][k] - c) * f);
}
// Imagen del resultado para los agentes y las listas: tensiones en color, o el montaje en su momento crítico.
export async function imagen(id) {
  const s = await ver(id);
  if (!s?.resultado) return null;
  if (s.resultado.rotura) return imagenRotura(s);
  const caso = s.tipo === 'anclaje' && s.resultado.casos[s.resultado.peor];
  if (s.tipo === 'anclaje' && !caso) return null; // no cabe: no hay nada que dibujar
  if (caso && s.resultado.rampa) return imagenRampa(s, caso);
  const esf = s.tipo !== 'tolerancias', tope = caso ? caso.tension : s.resultado.tension, b = await fs.readFile(path.join(DIR, id, caso ? `${caso.lado}.bin` : esf ? 'malla.bin' : 'pose.bin'));
  const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), paso = esf ? 7 : 6, n = f.length / paso;
  const t = new Float32Array(n * 3), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    t.set(f.subarray(i * paso, i * paso + 3), i * 3);
    c.set(esf ? color(f[i * 7 + 6] / tope) : f.subarray(i * 6 + 3, i * 6 + 6), i * 3);
  }
  return miniatura(t, 800, 600, null, c);
}

// Lee rampa.bin y dibuja el seguro justo en su límite.
async function imagenRampa(s, caso) {
  const b = await fs.readFile(path.join(DIR, s.id, 'rampa.bin')), { vertices: nv, triangulos: nt } = s.resultado.rampa, casos = s.resultado.casos;
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), v = new Float32Array(ab, 0, nv * 3), tri = new Uint32Array(ab, nv * 12, nt * 3);
  const nivel = 4, antes = casos.slice(0, casos.indexOf(caso)).reduce((a, c) => a + c.niveles.length, 0) + nivel, q = new Int16Array(ab, nv * 12 + nt * 12 + antes * nv * 8, nv * 4), [, e] = caso.niveles[nivel].escala, limite = s.resultado.material.resistencia;
  const t = new Float32Array(nt * 9), c = new Float32Array(nt * 9);
  for (let i = 0; i < nt * 3; i++) { t.set(v.subarray(tri[i] * 3, tri[i] * 3 + 3), i * 3); c.set(color(q[tri[i] * 4 + 3] * e / limite), i * 3); }
  return miniatura(t, 800, 600, null, c);
}

// La pieza partida, con los trozos sueltos un poco apartados.
async function imagenRotura(s) {
  const r = s.resultado.rotura, b = await fs.readFile(path.join(DIR, s.id, 'rotura.bin')), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), nv = r.vertices, nt = r.triangulos;
  const v = new Float32Array(ab, 0, nv * 3), tri = new Uint32Array(ab, nv * 12, nt * 3), de = new Uint8Array(ab, nv * 12 + nt * 12, nv), q = new Int16Array(ab, nv * 12 + nt * 12 + Math.ceil(nv / 4) * 4, nv * 5);
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < nv * 3; i++) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i]; }
  const lejos = (hi - lo) * .12, t = new Float32Array(nt * 9), c = new Float32Array(nt * 9), tonos = [[.72, .75, .78], [.89, .44, .23], [.31, .56, .84], [.37, .68, .43]];
  for (let i = 0; i < nt * 3; i++) { const k = de[tri[i]], x = r.trozos[k], suelto = x?.suelto ? lejos : 0; for (let j = 0; j < 3; j++) { t[i * 3 + j] = v[tri[i] * 3 + j] + (x ? r.direccion[j] * suelto : 0); c[i * 3 + j] = tonos[k % 4][j]; } }
  return miniatura(t, 800, 600, null, c);
}

/** Caras de una pieza con un punto de cada una, para marcar zonas sin verla. */
export async function caras(pieza) {
  const { codigo, salida } = await python('calculo/caras.py', String(pieza), 60000); let r; try { r = JSON.parse(salida.trim().split('\n').pop()); } catch { r = {}; }
  if (codigo !== 0 || !Array.isArray(r.caras)) throw new Invalida(r.error || 'No se han podido leer las caras.'); return r;
}
const SUBIDAS = path.resolve(process.env.PIEZAS || '/piezas');
/** Guarda un STL propio para poder ensayarlo. El nombre lleva su huella: subirlo dos veces no lo duplica. */
export async function guardarPieza(nombre, base64) {
  const b = Buffer.isBuffer(base64) ? base64 : Buffer.from(String(base64 || ''), 'base64'), ext = /\.obj$/i.test(nombre) ? 'obj' : 'stl';
  if (b.length < 84 || b.length > 60e6) throw new Invalida('El archivo está vacío o pasa de 60 MB.');
  const limpio = String(nombre || 'pieza').replace(/\.(stl|obj)$/i, '').normalize('NFD').replace(/[^\w-]+/g, '-').replace(/_/g, '-').slice(0, 50) || 'pieza', f = `${limpio}-${createHash('sha1').update(b).digest('hex').slice(0, 8)}.${ext}`;
  try { const t = leerMalla(b, f); if (!t?.length) throw 0; } catch { throw new Invalida('No se ha podido leer: tiene que ser un STL o un OBJ.'); }
  await fs.mkdir(SUBIDAS, { recursive: true });
  if ((await fs.readdir(SUBIDAS)).length > 300) throw new Invalida('Hay demasiados archivos subidos.');
  await fs.writeFile(path.join(SUBIDAS, f), b); return { ruta: `_piezas/${f}` };
}
