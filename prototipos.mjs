// Prototipos de seguro: se generan con medidas o se suben, y viven en _prototipos/ hasta que se borran.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Invalida, borrar as borrarSim, listar as listarSims, python } from './simulaciones.mjs';

const DIR = path.resolve(process.env.PROTOTIPOS || '/prototipos');
export const PREFIJO = '_prototipos';
const valido = id => /^[a-z0-9-]{1,60}$/.test(id);
let turno = Promise.resolve();

export async function crear(e) {
  const nombre = String(e.nombre || '').trim().slice(0, 60);
  if (!nombre) throw new Invalida('Ponle un nombre al prototipo.');
  const archivos = {};
  for (const n of ['cuerpo', 'pestillo']) {
    if (!e[n]) continue;
    archivos[n] = Buffer.from(String(e[n]), 'base64');
    if (archivos[n].length < 134 || archivos[n].length > 15e6) throw new Invalida(`El STL del ${n} está vacío o pasa de 15 MB.`);
  }
  await fs.mkdir(DIR, { recursive: true });
  if ((await fs.readdir(DIR)).length >= 200) throw new Invalida('Hay demasiados prototipos guardados. Borra alguno.');
  const id = `${nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'prototipo'}-${randomBytes(2).toString('hex')}`, dir = path.join(DIR, id);
  const tarea = turno.then(async () => {
    await fs.mkdir(dir);
    try {
      await fs.writeFile(path.join(dir, 'peticion.json'), JSON.stringify({ nombre, base: e.base, medidas: e.medidas, origen: e.origen === 'agente' ? 'agente' : 'web' }));
      for (const [n, b] of Object.entries(archivos)) await fs.writeFile(path.join(dir, `${n}.stl`), b);
      const { codigo, salida } = await python('calculo/prototipo.py', dir, 90000);
      if (codigo !== 0) { let m = 'No se pudo generar la pieza con esas medidas.'; try { m = JSON.parse(salida.trim().split('\n').pop()).error || m; } catch { /* sin mensaje propio */ } throw new Invalida(m); }
      return { id, carpeta: `${PREFIJO}/${id}`, ...JSON.parse(await fs.readFile(path.join(dir, 'ficha.json'), 'utf8')) };
    } catch (err) { await fs.rm(dir, { recursive: true, force: true }); throw err; }
  });
  turno = tarea.catch(() => {});
  return tarea;
}

export async function listar() {
  const l = [];
  for (const id of await fs.readdir(DIR).catch(() => [])) {
    if (!valido(id)) continue;
    try { l.push({ id, ...JSON.parse(await fs.readFile(path.join(DIR, id, 'ficha.json'), 'utf8')), cuando: (await fs.stat(path.join(DIR, id, 'ficha.json'))).mtimeMs }); } catch { /* a medias */ }
  }
  return l.sort((a, b) => b.cuando - a.cuando);
}

export async function borrar(id) {
  if (!valido(id)) return false;
  try { await fs.access(path.join(DIR, id)); } catch { return false; }
  for (const s of listarSims()) if (s.objeto === `${PREFIJO}/${id}`) await borrarSim(s.id).catch(() => {});
  await fs.rm(path.join(DIR, id), { recursive: true, force: true });
  return true;
}
