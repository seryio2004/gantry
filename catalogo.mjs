// Recorre la carpeta 3d y la convierte en proyectos → versiones → archivos.
import fs from 'node:fs/promises';
import path from 'node:path';
import { leerMalla, medir } from './malla.mjs';

const TIPOS = ['modelos', 'camas', 'gcode', 'docs', 'fuente', 'archivo'];
const orden = new Intl.Collator('es', { numeric: true });
export const esMalla = n => /\.(stl|obj)$/i.test(n);
const visible = n => !/^[._]/.test(n);
const legible = t => { const s = t.replace(/(\d)\.(\d)/g, '$1,$2').replaceAll('-', ' '); return s[0].toUpperCase() + s.slice(1); };
const listar = async dir => { try { return (await fs.readdir(dir, { withFileTypes: true })).filter(e => visible(e.name)); } catch { return []; } };

const medidas = new Map(); // clave: ruta + fecha + tamaño, así un archivo cambiado se vuelve a leer
async function detalles(abs, info) {
  const clave = `${abs}|${info.mtimeMs}|${info.size}`;
  if (!medidas.has(clave)) {
    let d = {};
    try {
      if (esMalla(abs)) d = { mm: medir(leerMalla(await fs.readFile(abs), abs)) };
      else if (/\.gcode$/i.test(abs)) {
        const f = await fs.open(abs), leer = async (desde, n) => { const b = Buffer.alloc(Math.min(n, info.size)); const { bytesRead } = await f.read(b, 0, b.length, Math.max(0, desde)); return b.toString('latin1', 0, bytesRead); };
        const inicio = await leer(0, 65536), fin = await leer(info.size - 131072, 131072); await f.close();
        const min = inicio.match(/^M73 .*R(\d+)/m), g = (fin + inicio).match(/total filament used \[g\]\s*=\s*([\d.]+)/);
        d = { minutos: min ? +min[1] : null, gramos: g ? +g[1] : null };
      }
    } catch { d = { error: true }; }
    medidas.set(clave, d);
  }
  return medidas.get(clave);
}

async function archivos(raiz, rel, notas = {}, base = rel) {
  const salida = [];
  for (const e of await listar(path.join(raiz, rel))) {
    const ruta = `${rel}/${e.name}`;
    if (e.isDirectory()) { salida.push(...await archivos(raiz, ruta, notas, base)); continue; }
    if (!e.isFile()) continue;
    const abs = path.join(raiz, ruta), info = await fs.stat(abs), ext = path.extname(e.name).slice(1).toLowerCase();
    const [nombre, codigo = ''] = path.basename(e.name, path.extname(e.name)).split(/_(?=[^_]*$)/);
    const sub = path.posix.dirname(ruta).slice(base.length + 1);
    salida.push({ ruta, nombre: legible(nombre), codigo, ext, carpeta: sub, bytes: info.size, nota: notas[codigo] || notas[nombre] || '', ...await detalles(abs, info) });
  }
  return salida.sort((a, b) => orden.compare(a.carpeta, b.carpeta) || orden.compare(a.nombre, b.nombre));
}

async function version(raiz, proyecto, id, ficha = {}) {
  const base = `${proyecto}/${id}`, v = { id, nombre: id.replace('/', ' ').replace(/-(?=\p{Ll})/gu, ' '), carpeta: base, fecha: ficha.fecha || '', estado: ficha.estado || '', resumen: ficha.resumen || '' };
  for (const t of TIPOS) v[t] = t === 'fuente' ? (await archivos(raiz, `${base}/${t}`)).length : await archivos(raiz, `${base}/${t}`, ficha.notas);
  for (const [k, f] of [['montaje', 'montaje.json'], ['ensayos', 'ensayos.json']]) {
    try { v[k] = JSON.parse(await fs.readFile(path.join(raiz, base, f), 'utf8')); }
    catch (e) { v[k] = null; if (e.code !== 'ENOENT') v.aviso = `${f} tiene un error de formato`; }
  }
  // Primero la pieza completa: es lo que casi siempre se busca.
  v.modelos.sort((a, b) => /complet/i.test(b.nombre) - /complet/i.test(a.nombre));
  return v;
}

export async function catalogo(raiz) {
  const proyectos = [];
  for (const e of await listar(raiz)) {
    if (!e.isDirectory()) continue;
    const id = e.name; let ficha = {}, aviso = '';
    try { ficha = JSON.parse(await fs.readFile(path.join(raiz, id, 'proyecto.json'), 'utf8')); }
    catch (err) { aviso = err.code === 'ENOENT' ? 'Falta proyecto.json' : 'proyecto.json tiene un error de formato'; }
    const ids = [];
    for (const v of await listar(path.join(raiz, id))) {
      if (!v.isDirectory() || TIPOS.includes(v.name)) continue;
      const hijos = (await listar(path.join(raiz, id, v.name))).filter(h => h.isDirectory()), variantes = hijos.filter(h => !TIPOS.includes(h.name));
      if (hijos.length > variantes.length || !hijos.length) ids.push(v.name);
      ids.push(...variantes.map(h => `${v.name}/${h.name}`));
    }
    // Manda el orden de la ficha; lo que no esté descrito va después, de más nuevo a más antiguo.
    const fichas = ficha.versiones || {}, claves = Object.keys(fichas);
    const puesto = v => claves.includes(v) ? claves.indexOf(v) : claves.length;
    ids.sort((a, b) => puesto(a) - puesto(b) || orden.compare(b, a));
    const versiones = [];
    for (const v of ids) versiones.push(await version(raiz, id, v, fichas[v]));
    proyectos.push({
      id, nombre: ficha.nombre || legible(id), resumen: ficha.resumen || '', impresora: ficha.impresora || '', aviso,
      actual: ids.includes(ficha.actual) ? ficha.actual : ids[0] || '', versiones,
      docs: await archivos(raiz, `${id}/docs`), archivo: await archivos(raiz, `${id}/archivo`),
    });
  }
  // Los prototipos tienen la misma forma que una versión, pero se guardan aparte.
  const prototipos = [];
  let ids = []; try { ids = (await fs.readdir(path.join(raiz, '_prototipos'), { withFileTypes: true })).filter(e => e.isDirectory()); } catch { /* ninguno */ }
  for (const e of ids) {
    try {
      const f = path.join(raiz, '_prototipos', e.name, 'ficha.json'), ficha = JSON.parse(await fs.readFile(f, 'utf8'));
      prototipos.push({ ...await version(raiz, '_prototipos', e.name, ficha), nombre: ficha.nombre, medidas: ficha.medidas, problemas: ficha.problemas || [], origen: ficha.origen, prototipo: true, cuando: (await fs.stat(f)).mtimeMs });
    } catch { /* a medio crear */ }
  }
  prototipos.sort((a, b) => b.cuando - a.cuando);
  // Las subidas y los modelos de OpenSCAD comparten carpeta y sufijo de contenido.
  const piezas = [];
  for (const e of await listar(path.join(raiz, '_piezas'))) {
    if (!e.isFile() || !esMalla(e.name)) continue;
    const ruta = `_piezas/${e.name}`, abs = path.join(raiz, ruta), info = await fs.stat(abs);
    const ext = path.extname(e.name), base = path.basename(e.name, ext);
    const codigo = base.match(/-([0-9a-f]{8})$/i)?.[1] || '';
    const nombre = legible((codigo ? base.slice(0, -9) : base).replaceAll('_', ' ') || base);
    piezas.push({ ruta, nombre, codigo, ext: ext.slice(1).toLowerCase(), bytes: info.size, cuando: info.mtimeMs, ...await detalles(abs, info) });
  }
  piezas.sort((a, b) => b.cuando - a.cuando || orden.compare(a.ruta, b.ruta));
  return { piezas, prototipos, proyectos: proyectos.sort((a, b) => orden.compare(a.nombre, b.nombre)) };
}
