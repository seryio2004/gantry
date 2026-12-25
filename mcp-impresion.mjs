// Herramientas de agentes para modelar, laminar, optimizar y probar la impresión.
import * as imp from './impresion.mjs';
import { Invalida } from './simulaciones.mjs';

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const IMPRESORA = { type: 'string', description: 'Printer model, e.g. "Elegoo Neptune 4 Pro" (default), "Bambu Lab A1", "Prusa MK4S". Search all 383 with list_printers.' };
const BOQUILLA = { type: 'string', description: 'Nozzle diameter in mm; default 0.4.' };
const ARRIBA = { enum: ['z', '-z', 'x', '-x', 'y', '-y'], description: 'Which part axis points up on the build plate (default z). Sets the layer-stacking direction, which is the weakest load axis.' };
const AJUSTES = {
  type: 'object', additionalProperties: false, description: 'Overrides on top of the recipe and factory printer profile.',
  properties: {
    capa: { type: 'number', description: 'Layer height in mm.' }, paredes: { type: 'integer', description: 'Wall loops (perimeters). Strengthens more than infill.' }, relleno: { type: 'number', description: 'Infill percentage.' },
    patron: { enum: ['gyroid', 'grid', 'cubic', 'honeycomb', 'rectilinear', 'lightning', 'triangles', 'adaptivecubic', 'concentric'] }, capas_solidas: { type: 'integer', description: 'Top and bottom solid layers.' }, soportes: { enum: ['auto', 'si', 'arbol', 'no'], description: 'Supports: auto, si, arbol (tree), or no.' },
    borde: { type: 'number', description: 'Brim width in mm; 0 disables it.' }, velocidad: { type: 'number', description: 'Speed percentage relative to profile (20–150).' }, temperatura: { type: 'number', description: 'Nozzle temperature, °C.' }, cama: { type: 'number', description: 'Bed temperature, °C.' },
  },
};
const RECETA = { enum: ['equilibrada', 'rapida', 'economica', 'fuerte', 'fina'] };

export const HERRAMIENTAS = [
  { name: 'model_part', description: 'Create a parametric 3D part from OpenSCAD code (in mm). Compiles, verifies watertight manifold geometry, and saves STL + .scad source. Put key dimensions as top-level variables so later edits only pass partir_de + parametros.',
    inputSchema: obj({ nombre: { type: 'string' }, codigo: { type: 'string', description: 'Complete OpenSCAD code.' }, partir_de: { type: 'string', description: 'Existing part path to modify instead of rewriting code.' }, parametros: { type: 'object', description: 'Variable overrides, e.g. {"ancho": 30}.' } }, ['nombre']) },
  { name: 'list_printers', description: 'Search official factory printer profiles (383 models) with available nozzles and filaments.', inputSchema: obj({ buscar: { type: 'string', description: 'Brand or model query, e.g. «neptune 4» or «bambu a1».' } }), annotations: { readOnlyHint: true } },
  { name: 'optimize_print', description: 'Find the best print orientation, recipe, and material by slicing real combinations, auditing every G-code, and ranking by cost, time, estimated strength, and finish. When fijar + cargas are provided, evaluates each layer direction with FEA.',
    inputSchema: obj({ pieza: { type: 'string', description: 'STL or OBJ path.' }, objetivo: { enum: ['equilibrio', 'coste', 'resistencia', 'velocidad', 'acabado'] }, pesos: { type: 'object' }, materiales: { type: 'array', items: { type: 'string' }, maxItems: 3 }, impresora: IMPRESORA, boquilla: BOQUILLA, fijar: { type: 'array', items: { type: 'object' } }, cargas: { type: 'array', items: { type: 'object' } }, seguridad_minima: { type: 'number' }, ajustes: AJUSTES, nombre: { type: 'string' } }, ['pieza']) },
  { name: 'slice_part', description: 'Slice a part with ElegooSlicer using official printer profiles and run virtual G-code inspection (unsupported plastic, overhangs, bed adhesion, volumetric flow, temperatures).',
    inputSchema: obj({ pieza: { type: 'string', description: 'STL or OBJ path.' }, impresora: IMPRESORA, boquilla: BOQUILLA, material: { type: 'string', description: 'PLA, PETG, ABS, ASA, TPU… Default PLA.' }, receta: RECETA, arriba: ARRIBA, giro: { type: 'number' }, copias: { type: 'integer' }, ajustes: AJUSTES, nombre: { type: 'string' } }, ['pieza']) },
  { name: 'check_gcode', description: 'Run virtual G-code inspection on an existing G-code file (Orca/Bambu/Prusa/Elegoo family) to catch air extrusion, overhangs, flow, or thermal issues.', inputSchema: obj({ gcode: { type: 'string', description: 'G-code path inside the 3D library.' }, nombre: { type: 'string' } }, ['gcode']) },
  { name: 'get_print', description: 'Check status or full result of a slicing, optimization, or G-code inspection job.', inputSchema: obj({ id: { type: 'string' } }, ['id']), annotations: { readOnlyHint: true } },
  { name: 'list_prints', description: 'List recent slicing, optimization, and G-code inspection jobs, newest first.', inputSchema: obj({}), annotations: { readOnlyHint: true } },
];

const VEREDICTO = { lista: 'Lista para imprimir', revisar: 'Revisa los avisos antes de imprimir', fallara: 'Fallaría' }, es = v => String(v).replace('.', ',');
export const duracion = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const POSTURA = { z: 'tal como está', '-z': 'boca abajo', x: 'con +X arriba', '-x': 'con −X arriba', y: 'con +Y arriba', '-y': 'con −Y arriba' };
function resumen(t, WEB) {
  const l = [`${t.nombre} · ${t.objeto}`, `Ver en la web: ${WEB}/impresion.html?id=${t.id}`, `id: ${t.id}`], r = t.resultado;
  if (t.estado === 'error') return [...l, `Error: ${t.error}`].join('\n');
  if (!r) return [...l, `En marcha${t.paso ? `: ${t.paso.texto} (${Math.round(t.paso.hecho * 100)} %)` : ''}. Llama a get_print con este id, que espera hasta 50 s.`].join('\n');
  const f = r.ficha, p = r.prueba; l.push('', `Prueba del G-code: ${VEREDICTO[p.veredicto]}`, `${duracion(p.segundos)} · ${es(p.gramos)} g · ${es(p.coste.toFixed(2))} € · ${p.capas} capas · boquilla ${p.boquilla_temp} °C, cama ${p.cama_temp} °C`);
  if (f) l.push(`${f.impresora}, boquilla ${f.boquilla} · ${f.filamento} · ${f.receta_nombre}: capa ${es(f.capa)}, ${f.paredes} paredes, ${es(f.relleno)} % ${f.patron}, ${f.soportes ? 'con' : 'sin'} soportes · ${POSTURA[f.arriba]}`);
  for (const x of p.problemas) l.push(`${x.nivel === 'mal' ? 'Fallo' : 'Aviso'}: ${x.texto}`);
  if (r.opciones) {
    l.push('', `Mejores de ${r.opciones.length} combinaciones laminadas (nota sobre 100):`, ...r.opciones.slice(0, 6).map((o, i) => `${i + 1}. ${o.nombre}, ${o.material}, ${POSTURA[o.arriba]}: nota ${o.nota} · ${duracion(o.segundos)} · ${es(o.gramos)} g · ${es(o.coste.toFixed(2))} €${o.seguridad !== undefined ? ` · aguanta ${es(o.seguridad)} veces la carga` : ''}${o.descarte ? ` · descartada: ${o.descarte}` : ''}`));
    l.push(...r.avisos.map(a => `Aviso: ${a}`));
  }
  const rotulo = p.veredicto === 'fallara' ? 'G-code (fallaría — solo diagnóstico)' : 'G-code';
  l.push('', `${rotulo}: ${WEB}/${t.descarga}`, ...p.limites); return l.join('\n');
}
const solo = texto => ({ content: [{ type: 'text', text: texto }] });
async function conImagen(texto, pieza, arriba, mal) {
  const c = [{ type: 'text', text: texto }], png = pieza && await imp.imagen(pieza, arriba).catch(() => null);
  if (png) c.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }); return { content: c, isError: !!mal };
}
async function responder(id, { WEB, ESPERA }) {
  await imp.esperar(id, ESPERA); const t = imp.ver(id); if (!t) throw new Invalida('No existe ese trabajo.');
  return conImagen(resumen(t, WEB), t.resultado?.ficha && t.objeto, t.resultado?.ficha?.arriba, t.estado === 'error');
}
export async function usar(nombre, a, ctx) {
  const lanzar = async tipo => {
    if (tipo !== 'probar' && Object.hasOwn(a, 'soportes')) {
      throw new Invalida('«soportes» debe ir dentro de ajustes: { "ajustes": { "soportes": "si" } }. Usa "no" para desactivarlos.');
    }
    return responder((await imp.crear({ ...a, tipo, origen: 'agente' })).id, ctx);
  };
  if (nombre === 'slice_part' || nombre === 'laminar') return lanzar('laminar');
  if (nombre === 'check_gcode' || nombre === 'probar_gcode') return lanzar('probar');
  if (nombre === 'optimize_print' || nombre === 'optimizar_impresion') return lanzar('optimizar');
  if (nombre === 'get_print' || nombre === 'ver_impresion') return responder(String(a.id), ctx);
  if (nombre === 'list_prints' || nombre === 'listar_impresiones') return solo(imp.listar().slice(0, 50).map(t => `${t.id} · ${{ laminar: 'Laminado', probar: 'Prueba', optimizar: 'Optimización' }[t.tipo]} · ${t.nombre} · ${t.veredicto ? `${VEREDICTO[t.veredicto]} · ${duracion(t.segundos)} · ${es(t.gramos)} g` : t.estado}`).join('\n') || 'Todavía no hay ninguna.');
  if (nombre === 'list_printers' || nombre === 'listar_impresoras') { const r = await imp.pedir('/impresoras', a); return solo(`${r.total} impresoras${r.total > 60 ? '; estas son las 60 primeras' : ''}:\n${r.impresoras.slice(0, 60).map(x => `- ${x.nombre} · boquillas ${x.boquillas.join(', ')}${x.materiales ? ` · ${x.materiales.join(', ')}` : ''}`).join('\n')}`); }
  const r = await imp.pedir('/modelar', a);
  return conImagen([`Guardada en ${r.ruta}`, `${r.medidas.map(es).join(' × ')} mm · ${es(r.volumen)} cm³ · ${r.cerrada ? 'sólido cerrado' : 'con huecos en la malla'}`, `Ver en la web: ${ctx.WEB}/?${new URLSearchParams({ pieza: r.ruta })}`, ...r.avisos.map(x => `Aviso: ${x}`)].join('\n'), r.ruta, 'z');
}
