// Catálogo local y piezas comerciales. Las masas se expresan en gramos y las posiciones en mm.
import { readFileSync, existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { array, check, number, object, register, string, vec } from './engineering.mjs';
import { leerMalla, medir } from './malla.mjs';

const fichero = new URL('./componentes/catalogo.json', import.meta.url);
let catalogo;
export function cargarCatalogo(ruta) {
  if (!ruta && catalogo) return catalogo;
  try {
    const data = JSON.parse(readFileSync(ruta || fichero, 'utf8'));
    check(Array.isArray(data.components) && data.fasteners?.metrics && data.fasteners.materials, 'Invalid catalog format.');
    return catalogo = data;
  } catch (e) { check(false, `Cannot load component catalog ${ruta || fichero.pathname}: ${e.message}`); }
}

const tipos = ['shcs', 'bhcs', 'csk', 'nut', 'washer', 'insert', 'standoff'];
const corto = /^(M\d+(?:\.\d+)?)(?:x(\d+(?:\.\d+)?))?(?:-([a-z]+))?$/i;
const positivo = n => Number.isFinite(n) && n > 0;
const cantidad = n => check(Number.isSafeInteger(n) && n > 0, 'Expected a positive integer quantity.');
const vector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const uso = 'use <gantry_vitamins.scad>';

export function especificacionTornillo(entrada) {
  const a = typeof entrada === 'string' ? { metric: entrada } : entrada;
  const m = corto.exec(a?.metric);
  check(m, 'Expected a metric fastener such as M3x12 or M3-insert.');
  const metric = m[1].toUpperCase(), type = a.type ?? m[3]?.toLowerCase() ?? 'shcs';
  const { metrics, materials } = cargarCatalogo().fasteners, d = metrics[metric];
  const material = a.material ?? (type === 'insert' ? 'brass' : 'steel'), quantity = a.quantity ?? 1;
  check(d && tipos.includes(type) && typeof material === 'string' && Object.hasOwn(materials, material), 'Unknown fastener metric, type or material.');
  cantidad(quantity);
  const fijo = { nut: d.nut_h_mm, washer: d.washer_h_mm, insert: d.insert_len_mm }[type];
  const length_mm = fijo ?? a.length_mm ?? (m[2] ? Number(m[2]) : 10);
  check(positivo(length_mm), 'Expected a positive length_mm.');
  const head_d_mm = d[type + '_head_d_mm'], head_h_mm = d[type + '_head_h_mm'];
  const ancho = head_d_mm ?? ({ washer: d.washer_od_mm, insert: d.insert_od_mm }[type] ?? 2*d.nut_af_mm/Math.sqrt(3));
  // El separador tiene la misma sección hexagonal roscada que la tuerca.
  const base = fijo ? d[type + '_mass_g'] : type === 'standoff' ? d.nut_mass_g * length_mm / d.nut_h_mm
    : d.head_mass_g + length_mm * d.shank_mass_g_per_mm;
  const mass_g = base * (materials[material].density_factor / materials[type === 'insert' ? 'brass' : 'steel'].density_factor);
  const id = metric + (fijo ? '' : 'x' + length_mm) + (type === 'shcs' ? '' : '-' + type);
  return { ...d, id, name: id + ' ' + material, category: 'fastener', metric, type, material, length_mm, quantity,
    head_d_mm, head_h_mm, mass_g, unit_mass_g: mass_g, total_mass_g: mass_g * quantity,
    size_mm: [ancho, ancho, length_mm + (type === 'csk' ? 0 : head_h_mm ?? 0)],
    source: { kind: 'iso_standard', verified: true },
    openscad_snippet: `${uso}\ngantry_fastener("${metric}", type="${type}", length=${length_mm});` };
}

export function buscarComponentes({ query = '', category = '' } = {}) {
  check(typeof query === 'string' && typeof category === 'string', 'Expected text for query and category.');
  const { components, fasteners } = cargarCatalogo(), q = query.toLowerCase(), cat = category.toLowerCase();
  const rows = [...components];
  if (!cat || cat === 'fastener') {
    for (const metric of Object.keys(fasteners.metrics)) for (const type of tipos) {
      rows.push({ ...especificacionTornillo({ metric, type }), tags: [metric, type, 'iso'] });
    }
    const match = corto.exec(q);
    if (match?.[2] && fasteners.metrics[match[1].toUpperCase()] && (!match[3] || tipos.includes(match[3])) && +match[2] > 0) {
      const item = especificacionTornillo(q);
      if (!rows.some(r => r.id === item.id)) rows.push(item);
    }
  }
  return rows.filter(r => (!cat || r.category.toLowerCase() === cat) &&
    [r.id, r.name, r.category, ...r.tags ?? []].some(v => v.toLowerCase().includes(q)))
    .map(({ id, name, category, mass_g, size_mm, mounting, source, specs }) =>
      ({ id, name, category, mass_g, size_mm, mounting: { fastener: mounting?.fastener ?? null }, verified: source.verified, specs }));
}

export function obtenerComponente(id, opciones = {}) {
  check(typeof id === 'string' && id, 'Expected a component id.');
  if (corto.test(id)) return especificacionTornillo({ ...opciones, metric: id });
  if (/^C\d+$/i.test(id)) {
    const info = cache(id.toUpperCase());
    check(info, `Download ${id} with fetch_lcsc_component first.`);
    return info;
  }
  const c = cargarCatalogo().components.find(r => r.id.toLowerCase() === id.toLowerCase());
  check(c, `Unknown component: ${id}`);
  return { ...c, openscad_snippet: `${uso}
// Visual / assembly:
gantry_component("${c.id}");
// Enclosure cutout + mount holes:
gantry_component("${c.id}", cutout=true, keepout=true, clearance=0.2);
gantry_mount_holes("${c.id}", depth=10, clearance=0.2);` };
}

const piezas = path.resolve(process.env.PIEZAS || (process.env.MODELOS ? path.join(process.env.MODELOS, '_piezas') : '/piezas'));
const metadatos = id => path.join(piezas, '_componentes', id + '.json');
const archivo = id => 'lcsc-' + id.toLowerCase() + '.obj';
function cache(id) {
  if (!existsSync(path.join(piezas, archivo(id)))) return null;
  try { return JSON.parse(readFileSync(metadatos(id), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
}

function modelo(data) {
  for (const shape of Array.isArray(data.shape) ? data.shape : []) {
    if (typeof shape !== 'string' || !shape.startsWith('SVGNODE~')) continue;
    try {
      const { attrs } = JSON.parse(shape.slice(8));
      if (attrs?.uuid) return attrs.uuid;
    } catch { /* Otro nodo de dibujo. */ }
  }
  const params = data.head?.c_para ?? data.c_para;
  const model = data.model_3d ?? params?.model_3d ?? params?.['3DModel'];
  return model?.uuid ?? model ?? params?.uuid ?? params?.['3DModelUUID'];
}

async function descargar(url, fetchImpl, formato) {
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(15000) });
    check(r.ok, 'HTTP ' + r.status);
    const limite = 60e6;
    check(Number(r.headers?.get?.('content-length') ?? 0) <= limite, 'File exceeds 60 MB.');
    if (!r.body?.[Symbol.asyncIterator]) return await r[formato]();
    const partes = [];
    let bytes = 0;
    for await (const parte of r.body) {
      bytes += parte.byteLength;
      check(bytes <= limite, 'File exceeds 60 MB.');
      partes.push(parte);
    }
    const texto = Buffer.concat(partes).toString('utf8');
    return formato === 'json' ? JSON.parse(texto) : texto;
  } catch (e) { check(false, `EasyEDA download failed (${url}): ${e.message}`); }
}

function limpiarObj(texto) {
  const lineas = [];
  let vertices = 0;
  for (const linea of texto.split('\n')) {
    const [tipo, ...v] = linea.split('#', 1)[0].trim().split(/\s+/);
    if (tipo === 'v') {
      const xyz = v.slice(0, 3).map(Number);
      check(vector(xyz), 'Invalid OBJ vertex.');
      lineas.push('v ' + xyz.join(' ')); vertices++;
    } else if (tipo === 'f') {
      const cara = v.map(x => Number(x.split('/')[0])).map(n => n < 0 ? vertices + 1 + n : n);
      check(cara.length >= 3 && cara.every(n => Number.isInteger(n) && n > 0 && n <= vertices), 'Invalid OBJ face.');
      lineas.push('f ' + cara.join(' '));
    }
  }
  return Buffer.from(lineas.join('\n') + '\n');
}

const sinMasa = 'Mass not provided by LCSC/EasyEDA. Measure or check the datasheet before using in flight or dynamics simulations.';
export async function descargarComponenteLcsc({ lcsc_id, fetchImpl = fetch }) {
  check(typeof lcsc_id === 'string' && /^C\d+$/i.test(lcsc_id), 'Expected an LCSC id such as C2040.');
  const id = lcsc_id.toUpperCase(), previo = cache(id);
  if (previo) return previo;
  const url = `https://easyeda.com/api/products/${id}/components?version=6.4.19.5`;
  const json = await descargar(url, fetchImpl, 'json'), r = json?.result;
  check(r && json.success !== false, `EasyEDA component ${id} not found.`);
  const data = typeof r.dataStr === 'string' ? JSON.parse(r.dataStr) : r.dataStr ?? {};
  const fp = r.packageDetail?.dataStr;
  const uuid = modelo(typeof fp === 'string' ? JSON.parse(fp) : fp ?? {}) ?? modelo(data) ?? modelo(r);
  check(typeof uuid === 'string' && /^[\w-]+$/.test(uuid), `No EasyEDA 3D model for ${id}.`);
  const texto = await descargar('https://modules.easyeda.com/3dmodel/' + uuid, fetchImpl, 'text');
  const obj = limpiarObj(texto), mesh = leerMalla(obj, archivo(id));
  check(mesh.length && mesh.every(Number.isFinite), 'EasyEDA returned an empty or invalid OBJ.');
  const params = data.head?.c_para ?? data.c_para ?? {}, lcsc = r.lcsc ?? {};
  const weight = r.mass_g ?? r.weight_g ?? lcsc.weight_g ?? lcsc.weight ?? r.weight ?? params.weight_g ?? params.Weight ?? params.weight;
  const match = /^([\d.]+)\s*(mg|g)?$/i.exec(String(weight).trim());
  const gramos = match && Number(match[1]) / (match[2]?.toLowerCase() === 'mg' ? 1000 : 1);
  const mass_verified = positivo(gramos);
  const info = { id, lcsc_id: id, name: r.title ?? params.name ?? id, package: r.packageDetail?.title ?? params.package ?? r.package ?? null,
    datasheet: r.datasheet ?? r.datasheet_url ?? lcsc.datasheet ?? params.Datasheet ?? lcsc.url ?? null, uuid, ruta: '_piezas/' + archivo(id), size_mm: medir(mesh),
    mass_g: mass_verified ? gramos : null, mass_verified, warnings: mass_verified ? [] : [sinMasa],
    source: { kind: 'easyeda', ref: url, verified: mass_verified } };
  await fs.mkdir(path.dirname(metadatos(id)), { recursive: true });
  check((await fs.readdir(piezas)).length <= 300, 'Too many uploaded parts.');
  for (const [file, contents] of [[path.join(piezas, archivo(id)), obj], [metadatos(id), JSON.stringify(info)]]) {
    const tmp = file + '.' + randomUUID();
    await fs.writeFile(tmp, contents);
    await fs.rename(tmp, file);
  }
  return info;
}

export function resolverEnsamblaje(entrada) {
  const { components, extra_masses = [] } = entrada ?? {};
  check(Array.isArray(components) && Array.isArray(extra_masses) && components.length + extra_masses.length > 0, 'Provide components or extra masses.');
  const masses = [], groups = new Map(), warnings = [], recomendaciones = new Map();
  let motor = null, incomplete = false;
  function agregar(c, a, quantity, verified) {
    const { id, size_mm: size, cg_mm = [0, 0, 0] } = c;
    const unit_mass_g = a.mass_g ?? c.mass_g, name = a.name ?? c.name;
    check(vector(a.at) && vector(cg_mm) && (!size || vector(size) && size.every(n => n >= 0)), `Invalid position or size for ${id}.`);
    check(unit_mass_g == null || positivo(unit_mass_g), `Invalid mass for ${id}.`);
    const key = JSON.stringify([id, c.material, unit_mass_g, verified]);
    const row = groups.get(key) ?? { id, name: c.name, quantity: 0, unit_mass_g: unit_mass_g ?? null, verified };
    row.quantity += quantity;
    row.total_mass_g = unit_mass_g == null ? null : unit_mass_g * row.quantity;
    groups.set(key, row);
    if (!verified) warnings.push({ code: 'unverified_mass', id, text: unit_mass_g == null
      ? `${id} excluded from masses. ${sinMasa}` : `Verify the mass of ${id} before simulation.` });
    if (unit_mass_g == null) { incomplete = true; return; }
    masses.push({ name, mass_g: unit_mass_g * quantity, at: a.at.map((x, i) => x + cg_mm[i]), size });
  }
  for (const a of components) {
    const c = obtenerComponente(a?.id, a), quantity = a.quantity ?? 1;
    cantidad(quantity);
    if (a.mass_g !== undefined) check(positivo(a.mass_g), 'Expected a positive measured mass_g.');
    agregar(c, a, quantity, a.mass_g !== undefined || c.source.verified === true);
    if (entrada.include_fasteners && c.mounting?.fastener && c.mounting.holes?.length) {
      const id = c.mounting.fastener;
      recomendaciones.set(id, (recomendaciones.get(id) ?? 0) + c.mounting.holes.length * quantity);
    }
    if (c.category === 'motor_rc') {
      const { static_thrust_n, pitch_speed_m_s } = c.specs ?? {}, direction = a.direction ?? [-1, 0, 0];
      check(vector(direction) && Math.hypot(...direction) > 0, 'Invalid motor direction.');
      if (!positivo(static_thrust_n) || !positivo(pitch_speed_m_s)) {
        warnings.push({ code: 'missing_motor_specs', id: c.id, text: 'Provide measured static thrust and pitch speed.' });
      } else {
        if (motor || quantity > 1) warnings.push({ code: 'multiple_motors', text: 'Only the first motor is used. Supply equivalent aircraft.motor for combined thrust.' });
        motor ??= { at: a.at, direction, static_thrust_n, pitch_speed_m_s, source_component: c.id };
      }
    }
  }
  for (const a of extra_masses) {
    check(positivo(a?.mass_g), 'Expected a positive mass_g.');
    const name = a.name ?? 'Extra mass';
    agregar({ id: 'extra:' + name, name, size_mm: a.size }, a, 1, true);
  }
  const total_mass_g = incomplete ? null : masses.reduce((sum, m) => sum + m.mass_g, 0);
  const cg_mm = incomplete ? null : [0, 1, 2].map(i => masses.reduce((sum, m) => sum + m.at[i] * m.mass_g, 0) / total_mass_g);
  return { total_mass_g, cg_mm, masses, motor, bom: [...groups.values()], warnings,
    ...(entrada.include_fasteners && { recommended_fasteners: [...recomendaciones].map(([id, quantity]) => ({ id, quantity })) }) };
}

const opciones = { type: { enum: tipos }, length_mm: number, material: { enum: ['steel', 'brass', 'nylon', 'titanium'] }, quantity: { type: 'integer', minimum: 1 } };
export const componentes = array(object({ id: string, name: string, at: vec, direction: vec,
  mass_g: { ...number, description: 'Measured mass per unit, in grams.' }, ...opciones }, ['id', 'at']));
register('search_components', 'Find catalog components and metric fasteners by name, ID, category or tag.',
  object({ query: string, category: string }, []), buscarComponentes);
register('get_component', 'Get a component spec and OpenSCAD snippet by ID, or a fastener by metric and type. Default screw length 10 mm.',
  object({ id: string, metric: { enum: ['M2', 'M2.5', 'M3', 'M4', 'M5'] }, ...opciones }, []),
  a => a.id ? obtenerComponente(a.id, a) : especificacionTornillo(a));
register('fetch_lcsc_component', 'Download and cache an EasyEDA OBJ by LCSC ID. Returns library path, measured size and mass verification.',
  object({ lcsc_id: string }), ({ lcsc_id }) => descargarComponenteLcsc({ lcsc_id }));
register('resolve_components_assembly', 'Resolve catalog IDs, cached LCSC IDs and fasteners (M3x12, M3-insert) to BOM, mass, CG and flight inputs. Supply missing masses before simulation.',
  object({ components: componentes, include_fasteners: { type: 'boolean', description: 'List mounting recommendations separately. Only explicitly placed hardware adds mass.' }, extra_masses: array(object({ name: string, mass_g: number, at: vec, size: vec }, ['mass_g', 'at'])) }, ['components']), resolverEnsamblaje);
