// Vuelos: guarda cada avión con su análisis aerodinámico y su simulación. Los motores son AeroSandbox y JSBSim.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { componentes, resolverEnsamblaje } from './componentes.mjs';
import { Invalida } from './simulaciones.mjs';
import { array, check, number, object, register, string, vec, worker } from './engineering.mjs';

const DIR = path.join(path.resolve(process.env.SIMULACIONES || '/simulaciones'), '_vuelos'), MAX = 300;
const WEB = (process.env.URL_PUBLICA || 'http://127.0.0.1:8094').replace(/\/$/, '');
const indice = new Map();
export const idValido = id => /^v\d{8}-\d{6}-[0-9a-f]{4}$/.test(id);
const ficha = ({ id, nombre, creado, aero, vuelo }) => ({ id, nombre, creado, masa_g: aero.mass.mass_g, perdida_m_s: aero.stall_speed_m_s, margen: aero.stability.static_margin_percent,
  avisos: [...aero.warnings, ...vuelo?.warnings ?? []].map(a => a.code), final: vuelo?.end ?? null, segundos: vuelo?.seconds ?? null });

export async function iniciar() {
  await fs.mkdir(DIR, { recursive: true });
  for (const f of await fs.readdir(DIR)) if (f.endsWith('.json') && idValido(f.slice(0, -5))) try {
    const v = JSON.parse(await fs.readFile(path.join(DIR, f), 'utf8')); indice.set(v.id, ficha(v));
  } catch { /* archivo a medias: se ignora */ }
}
export const listar = () => [...indice.values()].sort((a, b) => b.id.localeCompare(a.id));
export async function ver(id) {
  if (!idValido(id) || !indice.has(id)) return null;
  return JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), 'utf8'));
}
export async function borrar(id) {
  if (!indice.delete(id)) return false;
  await fs.rm(path.join(DIR, `${id}.json`), { force: true }); return true;
}

/** entrada: { nombre, avion | desde, condiciones }. Con «condiciones» también vuela; sin ellas solo analiza. */
export async function crear(entrada) {
  check(entrada && typeof entrada === 'object' && !Array.isArray(entrada), 'Hace falta un objeto JSON.');
  const { nombre, desde, condiciones, velocidad, altitud } = entrada;
  let avion = entrada.avion, avisos = [];
  if (desde !== undefined) { const v = await ver(String(desde)); check(v, 'Ese avión ya no existe.'); avion = v.avion; avisos = v.avisos_componentes ?? []; }
  check(avion && typeof avion === 'object' && Array.isArray(avion.surfaces) &&
    (avion.masses === undefined || Array.isArray(avion.masses)) && (avion.components === undefined || Array.isArray(avion.components)) &&
    (avion.masses?.length || avion.components?.length), 'Falta el avión: surfaces y masses o components.');
  check(JSON.stringify(avion).length < 100000, 'El avión tiene demasiados datos.');
  check(condiciones === undefined || condiciones && typeof condiciones === 'object' && !Array.isArray(condiciones), 'Las condiciones de vuelo no son válidas.');
  check(indice.size < MAX, `Hay ${MAX} vuelos guardados. Borra alguno.`);
  if (avion.components?.length) {
    const { components, ...base } = avion, r = resolverEnsamblaje({ components });
    avisos = r.warnings;
    avion = { ...base, masses: [...base.masses ?? [], ...r.masses] };
    if (!avion.motor && r.motor) avion.motor = r.motor;
    check(avion.masses.length, 'Provide measured mass_g for components with unknown mass.');
  }
  const aero = await worker('aero', { aircraft: avion, speed_m_s: velocidad ?? condiciones?.speed_m_s, altitude_m: altitud ?? condiciones?.site_altitude_m });
  aero.warnings.push(...avisos);
  const vuelo = condiciones ? await worker('flight', { ...condiciones, aircraft: avion }) : null;
  const d = new Date(), n = x => String(x).padStart(2, '0');
  const id = `v${d.getUTCFullYear()}${n(d.getUTCMonth() + 1)}${n(d.getUTCDate())}-${n(d.getUTCHours())}${n(d.getUTCMinutes())}${n(d.getUTCSeconds())}-${randomBytes(2).toString('hex')}`;
  const v = { id, nombre: String(nombre || avion.name || 'Avión').slice(0, 80), creado: d.toISOString(), avion, ...(avisos.length && { avisos_componentes: avisos }), condiciones: condiciones ?? null, aero, vuelo }, f = path.join(DIR, `${id}.json`);
  await fs.writeFile(`${f}.tmp`, JSON.stringify(v)); await fs.rename(`${f}.tmp`, f);
  indice.set(id, ficha(v)); return v;
}

// Los agentes reciben un resumen: la trayectoria entera está en la web y en GET /api/vuelos/<id>.
function resumir(v, filas = 25) {
  const r = { id: v.id, web: `${WEB}/vuelo.html?id=${v.id}`, name: v.nombre };
  if (!v.vuelo) return { ...r, ...v.aero };
  const s = v.vuelo.samples, paso = Math.max(1, Math.ceil(s.length / Math.max(1, Math.min(600, filas))));
  return { ...r, ...v.vuelo, samples: s.filter((_, i) => i % paso === 0 || i === s.length - 1), stability: { static_margin_percent: v.aero.stability.static_margin_percent, modes: v.aero.stability.modes }, aero_warnings: v.aero.warnings };
}

const seccion = object({ at: { ...vec, description: 'Leading edge [x aft, y right, z up], mm.' }, chord: number, twist: { ...number, description: 'Incidence, degrees, nose up.' }, airfoil: { type: 'string', description: 'NACA code (naca4410) or UIUC name (ag35, e205). Thin plates: naca0004.' } }, ['at', 'chord']);
const AVION = { ...object({
  name: string, model: { type: 'string', description: 'Optional library STL of the assembly in the same axes, drawn in the web view.' },
  surfaces: { ...array(object({ id: string, symmetric: { type: 'boolean', description: 'Mirror across Y=0 (default true). Use false for a single fin.' }, sections: { ...array(seccion), description: 'From root to tip.' },
    control: object({ axis: { enum: ['pitch', 'yaw', 'roll'] }, hinge: { ...number, description: 'Hinge position, chord fraction (default 0.7).' }, max_deg: number, from: { type: 'integer', description: 'First section index.' }, to: { type: 'integer', description: 'Last section index.' } }, ['axis']) }, ['sections'])), description: 'Lifting surfaces. The largest is the reference wing.' },
  bodies: { ...array(array(object({ at: vec, width: number, height: number, shape: { ...number, description: 'Superellipse exponent: 2 ellipse, 6 box.' } }, ['at', 'width', 'height']))), description: 'Fuselage and booms as cross-sections centred at [x,y,z].' },
  motor: object({ source_component: string, at: vec, direction: { ...vec, description: 'Thrust direction, [-1,0,0] is forward.' }, static_thrust_n: number, pitch_speed_m_s: { ...number, description: 'Airspeed with zero thrust at full throttle, about rpm × pitch.' } }, ['at', 'static_thrust_n', 'pitch_speed_m_s']),
  components: { ...componentes, description: 'Catalog IDs, cached LCSC parts or metric fasteners at their origins. Adds to explicit masses.' },
  masses: { ...array(object({ name: string, mass_g: number, at: vec, size: { ...vec, description: 'Box size for the inertia, mm.' } }, ['mass_g', 'at'])), description: 'Every part, battery and electronics included. Sets the CG and inertia.' },
  extra_drag_area_mm2: { ...number, description: 'Drag area of exposed parts: horns, pushrods, landing gear.' } }, ['surfaces']), anyOf: ['masses', 'components'].map(key => ({ required: [key], properties: { [key]: { minItems: 1 } } })), description: 'Fixed-wing aircraft in STL axes: x aft, y right, z up. mm and grams.' };
const DESDE = { type: 'string', description: 'Reuse the aircraft of a saved flight ID instead of sending it again.' };
const uno = a => check(!!a.aircraft !== !!a.from, 'Send either aircraft or from.');

register('simulate_aerodynamics', 'Fixed-wing analysis with AeroSandbox: stall speed, polar, neutral point and static margin (cross-checked with a vortex lattice), trim against speed, glide, climb and dynamic modes. Saves the aircraft and returns a web link.',
  object({ name: string, aircraft: AVION, from: DESDE, speed_m_s: { ...number, description: 'Cruise speed. Default 1.4 × stall.' }, altitude_m: number }, []),
  async a => { uno(a); return resumir(await crear({ nombre: a.name, avion: a.aircraft, desde: a.from, velocidad: a.speed_m_s, altitud: a.altitude_m })); });
register('simulate_flight', 'Six-degree-of-freedom flight in JSBSim with the coefficients from AeroSandbox. Starts trimmed or hand launched, follows timed commands or a simple autopilot, with wind and turbulence. Ends on ground contact.',
  object({ name: string, aircraft: AVION, from: DESDE, seconds: { ...number, description: '0.5–120, default 20.' }, speed_m_s: { ...number, description: 'Trim speed. Default 1.4 × stall.' }, height_m: number, heading_deg: number, site_altitude_m: number,
    launch_speed_m_s: { ...number, description: 'Actual start speed, for hand launches.' }, launch_pitch_deg: number, launch_bank_deg: number,
    wind_m_s: { ...vec, description: 'Air velocity [towards north, towards east, up].' }, turbulence_m_s: { ...number, description: 'Wind at 6 m that generates MIL-F-8785C turbulence.' }, seed: { type: 'integer' }, servo_deg_s: number,
    commands: { ...array(object({ t: number, throttle: number, pitch: number, yaw: number, roll: number }, ['t'])), description: 'Steps held until changed. Throttle 0–1; controls −1…1 of max_deg around trim, positive nose up, nose right, roll right.' },
    hold: { ...object({ height_m: number, speed_m_s: number, heading_deg: number, bank_deg: number, throttle: { ...number, description: 'Fixes the throttle, 0 for a glide.' }, gains: { type: 'object', description: 'Override gains in degrees of control per degree: pitch, pitch_rate, roll, roll_rate, yaw_rate, heading, plus altitude (deg/m) and throttle (per m/s).' } }, []), description: 'Autopilot. An empty object keeps height, speed and level wings.' },
    rows: { type: 'integer', description: 'Trajectory rows in the answer, default 25.' } }, []),
  async a => { uno(a); const { name, aircraft, from, rows, ...condiciones } = a; return resumir(await crear({ nombre: name, avion: aircraft, desde: from, condiciones }), rows); });
register('get_flight', 'Saved flight or aerodynamic analysis by ID. Without an ID, lists the saved ones.',
  object({ id: string, rows: { type: 'integer' }, part: { enum: ['flight', 'aerodynamics', 'aircraft'], description: 'Default: flight if there is one.' } }, []), async a => {
    if (!a.id) return { flights: listar().slice(0, 60) };
    const v = await ver(String(a.id)); if (!v) throw new Invalida('Unknown flight ID.');
    if (a.part === 'aircraft') return { id: v.id, name: v.nombre, aircraft: v.avion };
    return resumir(a.part === 'aerodynamics' ? { ...v, vuelo: null } : v, a.rows);
  });
