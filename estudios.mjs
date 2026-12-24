// Estudios: varios ensayos que se lanzan juntos y acaban en un solo informe (web, PDF y CSV).
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as sim from './simulaciones.mjs';

export const carpeta = path.join(sim.carpeta, 'estudios');
const MAX = 40, estudios = new Map(), encolados = new Set();
export const idValido = id => /^e\d{8}-\d{6}-[0-9a-f]{4}$/.test(id);
const guardar = async e => { const f = path.join(carpeta, e.id, 'estudio.json'); await fs.writeFile(`${f}.tmp`, JSON.stringify(e)); await fs.rename(`${f}.tmp`, f); };
const abierto = s => s && ['en-cola', 'calculando'].includes(s.estado);

export async function iniciar() {
  await fs.mkdir(carpeta, { recursive: true });
  for (const id of await fs.readdir(carpeta)) if (idValido(id)) try { estudios.set(id, JSON.parse(await fs.readFile(path.join(carpeta, id, 'estudio.json'), 'utf8'))); } catch { /* carpeta a medias */ }
  sim.alCambiar(id => { for (const e of estudios.values()) if (e.simulaciones.includes(id)) comprobar(e); });
  for (const e of estudios.values()) if (e.informe !== 'listo' && e.informe !== 'error') comprobar(e);
}

function comprobar(e) {
  if (e.informe === 'listo' || encolados.has(e.id) || e.simulaciones.some(i => abierto(sim.estado(i)))) return;
  encolados.add(e.id);
  sim.encolar(async () => {
    try {
      if (!estudios.has(e.id)) return;
      e.informe = 'haciendo'; await guardar(e);
      const { codigo } = await sim.python('calculo/informe.py', path.join(carpeta, e.id), 5 * 60 * 1000);
      e.informe = codigo === 0 ? 'listo' : 'error';
    } catch (err) { console.error(err); e.informe = 'error'; }
    finally { encolados.delete(e.id); if (estudios.has(e.id)) await guardar(e).catch(() => {}); }
  });
}

export async function crear(d) {
  const casos = Array.isArray(d?.casos) ? d.casos : [], previas = Array.isArray(d?.simulaciones) ? [...new Set(d.simulaciones)] : [];
  if (!casos.length && !previas.length) throw new sim.Invalida('Un estudio necesita al menos un caso.');
  if (casos.length + previas.length > MAX) throw new sim.Invalida(`Un estudio admite como mucho ${MAX} ensayos.`);
  for (const c of casos) if (!['esfuerzo', 'anclaje'].includes(c?.tipo)) throw new sim.Invalida('Los casos de un estudio son de tipo «esfuerzo» o «anclaje».');
  for (const i of previas) { const s = sim.idValido(i) && sim.estado(i); if (!s) throw new sim.Invalida(`No existe el ensayo ${i}.`); if (s.tipo === 'tolerancias') throw new sim.Invalida('Las holguras no entran en el informe de resistencia.'); }
  const f = new Date(), dos = n => String(n).padStart(2, '0'), id = `e${f.getFullYear()}${dos(f.getMonth() + 1)}${dos(f.getDate())}-${dos(f.getHours())}${dos(f.getMinutes())}${dos(f.getSeconds())}-${randomBytes(2).toString('hex')}`;
  const ids = [], origen = d.origen === 'agente' ? 'agente' : 'web';
  for (const i of previas) {
    // Los del banco de pruebas y los antiguos no guardaron los datos que dibuja el informe.
    if (sim.estado(i).banco) { const { rampa, origen: _, ...p } = (await sim.ver(i)).peticion; ids.push((await sim.crear({ ...p, precision: 'normal', reutilizar: true, origen })).id); }
    else { if (!sim.estado(i).datos) await sim.repetir(i); ids.push(i); }
  }
  for (const c of casos) ids.push((await sim.crear({ ...c, reutilizar: true, origen })).id);
  const e = { id, nombre: String(d.nombre || '').trim().slice(0, 120) || 'Estudio de resistencia', creado: f.toISOString(), origen, simulaciones: [...new Set(ids)], informe: 'espera' };
  await fs.mkdir(path.join(carpeta, id)); await guardar(e); estudios.set(id, e); comprobar(e);
  return ver(id);
}

const resumen = e => { const s = e.simulaciones.map(sim.estado).filter(Boolean); return { ...e, objetos: [...new Set(s.map(x => x.objeto))], hechos: e.simulaciones.length - s.filter(abierto).length, total: e.simulaciones.length }; };
export const listar = () => [...estudios.values()].sort((a, b) => b.id.localeCompare(a.id)).map(resumen);
export function ver(id) { const e = estudios.get(id); return e ? { ...resumen(e), ensayos: e.simulaciones.map(i => sim.estado(i) || { id: i, estado: 'error', nombre: 'Ensayo borrado' }) } : null; }
export function esperar(id, ms) {
  const fin = Date.now() + ms;
  return new Promise(ok => { const mira = () => { const e = estudios.get(id); if (!e || ['listo', 'error'].includes(e.informe) || Date.now() > fin) ok(); else setTimeout(mira, 500); }; mira(); });
}
export const archivo = id => (estudios.get(id)?.nombre || 'informe').normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'informe';
export async function borrar(id) { if (!estudios.delete(id)) return false; await fs.rm(path.join(carpeta, id), { recursive: true, force: true }); return true; }
