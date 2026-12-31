import * as sim from './simulaciones.mjs';

export const tools = [];
const handlers = new Map();
export const number = { type: 'number' }, string = { type: 'string' };
export const array = items => ({ type: 'array', items });
export const object = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false });
export function register(name, description, inputSchema, handler) {
  tools.push({ name, description, inputSchema });
  handlers.set(name, handler);
}
export async function run(name, args) {
  return { content: [{ type: 'text', text: JSON.stringify(await handlers.get(name)(args)) }] };
}
export function check(ok, message) {
  if (!ok) throw new sim.Invalida(message);
}
const positive = x => Number.isFinite(x) && x > 0;

// Stress-life curves are specific to one load ratio, print process and orientation.
export function fatigue(peak, { ratio, blocks, curve, source }) {
  check(positive(peak) && ratio >= -1 && ratio < 1 && Number.isFinite(ratio), 'Require positive peak stress and -1 <= R < 1.');
  check(Array.isArray(blocks) && blocks.length && blocks.length <= 100, 'Provide 1–100 load blocks.');
  if (curve) {
    check(Array.isArray(curve) && curve.length >= 2 && typeof source === 'string' && source.trim(), 'Provide a curve source and at least two S-N points.');
    curve.forEach((p, i) => check(positive(p?.mpa) && positive(p.cycles) &&
      (!i || (p.mpa < curve[i-1].mpa && p.cycles > curve[i-1].cycles)), 'Order S-N points by increasing life and decreasing amplitude.'));
  }
  let damage = 0;
  const results = blocks.map(({ cycles, scale = 1 }) => {
    check(Number.isSafeInteger(cycles) && cycles > 0 && positive(scale), 'Invalid cycle count or load scale.');
    const amplitude = peak * scale * (1 - ratio) / 2;
    check(positive(amplitude), 'Invalid amplitude.');
    const i = curve?.findIndex(p => p.mpa <= amplitude);
    let life = null;
    if (i === 0 && curve[0].mpa === amplitude) life = curve[0].cycles;
    if (i > 0) {
      const a = curve[i-1], b = curve[i];
      life = a.cycles * Math.exp(Math.log(b.cycles / a.cycles) * Math.log(amplitude / a.mpa) / Math.log(b.mpa / a.mpa));
    }
    damage = life && damage !== null ? damage + cycles / life : null;
    return { cycles, scale, amplitude_mpa: amplitude, life_cycles: life, cumulative_damage: damage };
  });
  return { peak_mpa: peak, ratio, source, blocks: results, damage,
    verdict: damage === null ? (curve ? 'outside_curve' : 'curve_required') : damage >= 1 ? 'damage_limit' : 'below_damage_limit',
    limits: 'Linear proportional loading, log-log S-N interpolation and Miner sum. Match R, print direction, material and environment. Excludes wear and joint seizure.' };
}
register('simulate_fatigue', 'Cumulative fatigue from a stress simulation. Supply stress ratio R=min/max and sequential cycle blocks. Optional matched S-N curve uses alternating MPa.',
  object({ simulation_id: string, ratio: number, blocks: array(object({ cycles: { type: 'integer' }, scale: number }, ['cycles'])),
    source: string, curve: array(object({ cycles: number, mpa: number })) }, ['simulation_id','ratio','blocks']),
  async a => {
    const job = await sim.ver(String(a.simulation_id));
    const r = job?.resultado;
    check(r?.tipo === 'esfuerzo' && positive(r.tension_max), 'Use a completed stress simulation with nonzero peak stress.');
    const result = fatigue(r.tension_max, a);
    if (a.blocks.some(b => (b.scale ?? 1) >= r.seguridad || (b.scale ?? 1)*r.tension_max >= r.material.resistencia)) {
      result.verdict = 'static_limit'; result.damage = null;
    }
    return { ...result, simulation_id: job.id, material: r.material.nombre, layers: r.capas, warnings: r.avisos };
  });

import { execFile } from 'node:child_process';
export const vec = { ...array(number), minItems: 3, maxItems: 3 };
let queue = Promise.resolve(), queued = 0;
export function worker(name, args) {
  check(queued < 8, 'Engineering worker queue full. Retry shortly.');
  queued++;
  const run = () => new Promise((resolve, reject) => {
    const proc = execFile(process.env.PYTHON || '/opt/calculo/bin/python', ['calculo/engineering.py', name],
      { timeout: 90000, maxBuffer: 2**20, env: { ...process.env, OPENBLAS_NUM_THREADS: '1' } }, (error, stdout, stderr) => {
        try {
          const result = JSON.parse(stdout.trim().split('\n').at(-1));
          if (result.error) reject(new sim.Invalida(result.error));
          else if (!error) resolve(result);
          else { if (stderr) console.error(stderr); reject(new sim.Invalida('Worker failed.')); }
        } catch {
          if (stderr) console.error(stderr);
          reject(new sim.Invalida('Worker unavailable or timed out. Check Python dependencies.'));
        }
      });
    proc.stdin.on('error', () => {});
    proc.stdin.end(JSON.stringify(args));
  });
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result.finally(() => { queued--; });
}
const body = object({ id:string, size:vec, center:vec, mass_g:number, degrees:vec, friction:number,
  pivot:vec, axis:vec, brake_nm:number, velocity_mm_s:vec }, ['id','size','center','mass_g']);
register('simulate_dynamics', 'Rigid boxes with gravity, contact, friction and optional world hinges. mm, grams, XYZ degrees. Zero mass fixes a box. Returns sampled poses and peak contact forces.',
  object({ bodies:array(body), seconds:number, gravity_m_s2:vec }, ['bodies']), a => worker('dynamics',a));

const pair = { ...array(number), minItems:2, maxItems:2 };
register('simulate_infill','Equivalent cantilever bending from linear G-code. Select one continuous strip using absolute bed coordinates. Span along axis from fixed to free end, strip across axis. Z tip load.',
  object({ print_id:string, axis:{enum:['x','y']}, span_mm:pair, strip_mm:pair, modulus_mpa:number,
    transverse_ratio:number, force_n:number, filament_mm:number, bins:{type:'integer'} },
  ['print_id','axis','span_mm','strip_mm','modulus_mpa','transverse_ratio','force_n']), a => worker('beam',a));

import { randomUUID } from 'node:crypto';
import * as print from './impresion.mjs';
const searches = new Map();

export function pick(rows, min, max) {
  return rows.filter(r => !r.error && positive(r.volume_cm3) && r.safety >= min && r.displacement_mm <= max)
    .sort((a,b) => a.volume_cm3 - b.volume_cm3)[0] ?? null;
}

async function sweep(job, a) {
  for (const value of a.values) {
    const row = { value };
    job.rows.push(row);
    try {
      const m = await print.pedir('/modelar', { nombre:'variant-'+job.id.slice(0,8)+'-'+job.rows.length,
        partir_de:a.part, parametros:{[a.parameter]:value} });
      check(m.cerrada && m.cuerpos === 1 && positive(m.volumen), 'Expected one closed solid.');
      Object.assign(row, {part:m.ruta, volume_cm3:m.volumen, warnings:m.avisos});
      const e = await sim.crear({ tipo:'esfuerzo', pieza:m.ruta, nombre:a.parameter+' = '+value,
        fijar:a.fijar, cargas:a.cargas, material:a.material, capas:a.capas ?? 'z', precision:'normal', origen:'agente' });
      row.simulation_id = e.id;
      while (['en-cola','calculando'].includes(sim.estado(e.id)?.estado)) await sim.esperar(e.id, 30000);
      const result = await sim.ver(e.id);
      const r = result?.resultado;
      check(r?.motor?.nombre === 'CalculiX', result?.error || 'No CalculiX result; excluded.');
      Object.assign(row, {safety:r.seguridad, displacement_mm:r.desplazamiento_max, stress_mpa:r.tension});
      row.warnings.push(...r.avisos);
    } catch (e) { row.error = e instanceof sim.Invalida ? e.message : 'Variant failed.'; }
  }
  job.best = pick(job.rows,a.min_safety,a.max_mm ?? Infinity);
  job.status = job.best ? 'complete' : 'no_feasible_variant';
}
register('optimize_geometry','Sweep an OpenSCAD dimension and minimize solid volume subject to CalculiX safety and displacement. Keep support/load zones valid across variants. Poll get_geometry_search.',
  object({ part:string,parameter:string,values:array(number),min_safety:number,max_mm:number,material:string,
    capas:{enum:['x','y','z']},fijar:array({type:'object'}),cargas:array({type:'object'}) },
  ['part','parameter','values','min_safety','material','fijar','cargas']), a => {
    check(/^_piezas\/[\w.-]+\.stl$/.test(a.part) && /^[a-zA-Z_]\w*$/.test(a.parameter), 'Use a modeled part and a variable name.');
    check(Array.isArray(a.values) && a.values.length >= 2 && a.values.length <= 10 && a.values.every(Number.isFinite)
      && new Set(a.values).size === a.values.length && a.fijar?.length && a.cargas?.length && a.min_safety >= 1
      && Number.isFinite(a.min_safety) && (a.max_mm === undefined || positive(a.max_mm)), 'Provide 2–10 unique values, loads, anchors and valid limits.');
    check(![...searches.values()].some(j => j.status === 'running'), 'A geometry search is already running.');
    if (searches.size >= 50) searches.delete(searches.keys().next().value);
    const job = {id:randomUUID(),status:'running',parameter:a.parameter,total:a.values.length,rows:[],
      limits:'Solid volume and linear stress only. Verify fixtures, displaced load zones, fit and slicing before printing.'};
    searches.set(job.id,job);
    sweep(job,a).catch(() => { job.status = 'failed'; });
    return job;
  });
register('get_geometry_search','Fetch candidate parts, simulation IDs and best feasible geometry. Last 50 searches in this process.',
  object({ id:string }), a => {
    check(searches.has(a.id),'Unknown search ID.');
    return searches.get(a.id);
  });

const roi = { ...array({type:'integer'}), minItems:4, maxItems:4 };
register('measure_print','Calibrate a frontal JPEG/PNG against a known width. ROIs [x,y,width,height] around one vertical feature each. Dark on light by default. Optional direct 1:1 OpenSCAD dimension correction.',
  object({image_base64:string,reference_roi:roi,feature_roi:roi,reference_mm:number,target_mm:number,
    feature_light:{type:'boolean'},reference_light:{type:'boolean'},parameter:string,current_mm:number,part:string,apply:{type:'boolean'}},
  ['image_base64','reference_roi','feature_roi','reference_mm','target_mm']), async a => {
    const data = await worker('photo',a);
    if (a.parameter || a.apply) {
      check(/^[A-Za-z_]\w*$/.test(a.parameter ?? '') && positive(a.current_mm), 'Provide a parameter and its current value.');
      const next = a.current_mm + data.correction_mm;
      check(positive(next),'Invalid correction.');
      data.proposed = { [a.parameter]:next };
      if (a.apply === true) {
        check(data.resolved && Math.abs(data.correction_mm) <= a.target_mm*.2, 'Unresolved or excessive correction. Check the image.');
        check(/^_piezas\/[\w.-]+\.stl$/.test(a.part),'Use a modeled part.');
        data.variant = await print.pedir('/modelar',{nombre:'calibrated-'+randomUUID().slice(0,8),partir_de:a.part,parametros:data.proposed});
      }
    }
    return data;
  });
