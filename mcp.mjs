import * as engineering from './engineering.mjs';
import './vuelos.mjs';
import './componentes.mjs';
// Servidor MCP mínimo (HTTP, sin sesión) para que los agentes usen los mismos ensayos que la web.
import path from 'node:path';
import { catalogo, esMalla } from './catalogo.mjs';
import * as sim from './simulaciones.mjs';
import * as proto from './prototipos.mjs';
import * as est from './estudios.mjs';
import { HERRAMIENTAS as DE_IMPRESION, usar as usarImpresion } from './mcp-impresion.mjs';
import { readFileSync } from 'node:fs';

const RAIZ = path.resolve(process.env.MODELOS || '/modelos'), WEB = (process.env.URL_PUBLICA || 'http://127.0.0.1:8094').replace(/\/$/, '');
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const ZONA = {
  type: 'object', description: 'Surface zone in mm in STL coordinates. Multiple keys are intersected.',
  properties: {
    cara: { enum: ['abajo', 'arriba', 'izquierda', 'derecha', 'frente', 'detras'], description: 'Bounding-box side (izquierda = min X, frente = min Y, abajo = min Z).' },
    cuerpo: { type: 'array', items: { type: 'number' }, description: 'Only with «cara» when a file contains multiple disconnected bodies: a point [x, y, z] on the target body.' },
    superficie: { type: 'object', properties: { punto: { type: 'array', items: { type: 'number' } } }, required: ['punto'], description: 'Entire face containing [x, y, z]: planar face or full cylindrical/hole wall. Closest match to real mounting and loading.' },
    esfera: { type: 'object', properties: { centro: { type: 'array', items: { type: 'number' } }, radio: { type: 'number' } } },
    caja: { type: 'object', properties: { min: { type: 'array', items: { type: 'number' } }, max: { type: 'array', items: { type: 'number' } } } },
    cilindro: { type: 'object', description: 'Vertical axis (Z).', properties: { centro: { type: 'array', items: { type: 'number' }, description: '[x, y]' }, radio: { type: 'number' }, radio_interior: { type: 'number' }, z: { type: 'array', items: { type: 'number' }, description: '[min z, max z]' } } },
  },
};
const MATERIALES = JSON.parse(readFileSync('calculo/materiales.json', 'utf8')), MATERIAL = { enum: Object.keys(MATERIALES), description: 'Aluminum and steel support stress analysis only (not fracture).' };
const CAPAS = { enum: ['z', 'y', 'x'], description: 'Layer-stacking axis during printing. Default z (part as oriented in the file).' }, REFERENCIA = 'Reference part where zones are defined when mapping zones onto another revision.';
const MEDIDAS = JSON.parse(readFileSync('calculo/parametros.json', 'utf8'));
const HERRAMIENTAS = [
  { name: 'list_parts', description: 'List projects, versions, parts (paths and dimensions), animated assemblies, and preset tests in the 3D library. Start here to discover valid paths.', inputSchema: obj({ proyecto: { type: 'string', description: 'Filter by folder or project name.' } }), annotations: { readOnlyHint: true } },
  {
    name: 'simulate_stress', description: 'Run FEA stress and deformation analysis on any STL or OBJ using CalculiX, cross-checked with a second solver. Returns verdict, safety factor, stress, displacement, image, and link. Takes 20 s to 2 min. Limits: linear elastic, solid part, no fatigue or impact.',
    inputSchema: obj({
      pieza: { type: 'string', description: 'Path inside the 3D library, e.g. bassdojo-seguro-correa/v5.3/C/modelos/cuerpo.stl' },
      fijar: { type: 'array', items: ZONA, description: 'Fixed support zones (combined).' },
      cargas: { type: 'array', items: { type: 'object', properties: { zona: ZONA, fuerza: { type: 'number', description: 'Newtons (10 N ≈ 1 kg).' }, desplazamiento: { type: 'number', description: 'Millimeters, instead of force.' }, direccion: { description: '«empujar» or «tirar» relative to surface; x, -x, y, -y, z, -z; or vector [x, y, z].' } }, required: ['zona', 'direccion'] } },
      rotura: { type: 'boolean', description: 'Continue loading until fracture: estimates peak load, crack path, and fragments with web animation. Takes 1 to 5 min.' }, material: MATERIAL, capas: CAPAS, referencia: { type: 'string', description: REFERENCIA }, propiedades: { type: 'object', description: 'Measured material values instead of defaults: modulo, resistencia, entre_capas (MPa), tenacidad (N/mm).' }, precision: { enum: ['rapida', 'normal', 'fina'] }, nombre: { type: 'string', description: 'Short label for the web UI.' },
    }, ['pieza', 'fijar', 'cargas']),
  },
  {
    name: 'simulate_tolerances', description: 'Measure horizontal clearance between assembly parts across an entire motion cycle accounting for printer wall expansion.',
    inputSchema: obj({
      montaje: { type: 'string', description: 'Version folder, e.g. bassdojo-seguro-correa/v5.3/C' }, animacion: { type: 'string', description: 'Animation id; defaults to the clearance animation.' },
      piezas: { type: 'array', description: 'Instead of an assembly: static positioned parts.', items: { type: 'object', properties: { id: { type: 'string' }, archivo: { type: 'string', description: 'Path inside the 3D library.' }, posicion: { type: 'array', items: { type: 'number' } }, giro: { type: 'array', items: { type: 'number' }, description: 'Degrees in X, Y, Z.' } }, required: ['id', 'archivo'] } },
      error_impresora: { type: 'number', description: 'Per-wall print expansion in mm. Default 0.1.' }, nombre: { type: 'string' },
    }),
  },
  {
    name: 'simulate_anchor', description: 'Dedicated strap-lock template (for any other part use simulate_stress). Tests fit and four-way pull load on a guitar/bass strap button.',
    inputSchema: obj({
      montaje: { type: 'string', description: 'Version folder, e.g. bassdojo-seguro-correa/v5.3/C' }, boton: { enum: ['gibson', 'fender', 'grande'], description: 'Button style; default fender.' }, correa: { enum: ['fina', 'cuero', 'gruesa'] },
      situacion: { enum: ['colgado', 'salto', 'arrancar'], description: 'Hanging (×1, 30°), jump/tug (×3, 45°), pull-out (×3, 90°).' },
      peso: { type: 'number', description: 'Instrument mass in kg; default 4.5.' }, factor: { type: 'number', description: 'Load multiplier instead of situation preset.' }, angulo: { type: 'number', description: 'Strap angle in degrees.' },
      rotura: { type: 'boolean', description: 'Simulate fracture load and crack path (~2 min).' }, lado: { enum: ['fondo', 'abertura', 'izquierda', 'derecha'] },
      cabeza: { type: 'number', description: 'Measured button head diameter, mm.' }, cuello: { type: 'number', description: 'Measured neck diameter, mm.' }, hueco: { type: 'number', description: 'Wood-to-head gap, mm.' }, grosor: { type: 'number', description: 'Strap thickness, mm.' },
      material: MATERIAL, precision: { enum: ['rapida', 'normal', 'fina'] }, nombre: { type: 'string' },
    }, ['montaje']),
  },
  {
    name: 'create_prototype', description: 'Generate a parametric BassDojo strap-lock prototype from custom dimensions and check fit/motion. For other parts use upload_part or model_part.',
    inputSchema: obj({ nombre: { type: 'string' }, medidas: obj(Object.fromEntries(MEDIDAS.map(m => [m.id, { type: 'number', minimum: m.min, maximum: m.max, description: `${m.nombre}, mm (default ${m.defecto}). ${m.ayuda}` }]))) }, ['nombre', 'medidas']),
  },
  {
    name: 'compare_prototypes', description: 'Benchmark multiple strap-lock prototypes under identical pull loads. For other parts use compare_parts.',
    inputSchema: obj({
      versiones: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4, description: 'Folders, e.g. bassdojo-seguro-correa/v5.3/C or _prototipos/<id>.' }, boton: { enum: ['gibson', 'fender', 'grande'] }, correa: { enum: ['fina', 'cuero', 'gruesa'] }, situacion: { enum: ['colgado', 'salto', 'arrancar'] }, peso: { type: 'number' }, golpe: { type: 'number' }, angulo: { type: 'number' },
      cabeza: { type: 'number' }, cuello: { type: 'number' }, hueco: { type: 'number' }, material: MATERIAL, precision: { enum: ['rapida', 'normal'] },
    }, ['versiones']),
  },
  { name: 'upload_part', description: `Save an STL or OBJ and return its library path. The MCP JSON request is limited to 512 KiB including Base64. For files above ~350 KB before encoding, use the CLI or «curl -T part.stl ${WEB}/api/piezas/part.stl».`, inputSchema: obj({ nombre: { type: 'string', description: 'Filename with extension, e.g. part.stl' }, datos: { type: 'string', description: 'Base64 file contents.' } }, ['nombre', 'datos']) },
  { name: 'inspect_faces', description: 'List part faces sorted by area with a surface point, normal direction, and bounding box. Call before defining load/support zones.', inputSchema: obj({ pieza: { type: 'string' } }, ['pieza']), annotations: { readOnlyHint: true } },
  { name: 'compare_parts', description: 'Run the same FEA load case across multiple parts or revisions and generate a comparison report (zones mapped from the first part).', inputSchema: obj({ nombre: { type: 'string' }, piezas: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 10 }, fijar: { type: 'array', items: ZONA }, cargas: { type: 'array', items: { type: 'object' } }, material: MATERIAL, capas: CAPAS, precision: { enum: ['rapida', 'normal', 'fina'] }, rotura: { type: 'boolean' } }, ['piezas', 'fijar', 'cargas']) },
  { name: 'get_validation', description: 'Return solver versions and all 45 validation benchmarks against analytical formulas, CalculiX, and Akantu.', inputSchema: obj({}), annotations: { readOnlyHint: true } },
  { name: 'create_study', description: 'Batch multiple FEA/fracture cases into a single technical report with figures, tables, PDF, and CSV.', inputSchema: obj({ nombre: { type: 'string' }, casos: { type: 'array', maxItems: 40, items: { type: 'object' } }, simulaciones: { type: 'array', items: { type: 'string' } } }, ['nombre']) },
  { name: 'get_study', description: 'Check status and results of a technical study.', inputSchema: obj({ id: { type: 'string' } }, ['id']), annotations: { readOnlyHint: true } },
  { name: 'run_test', description: 'Execute a predefined test case stored in a project version (listed by list_parts).', inputSchema: obj({ version: { type: 'string' }, ensayo: { type: 'string' } }, ['version', 'ensayo']) },
  { name: 'list_simulations', description: 'List completed and running simulations, newest first.', inputSchema: obj({ filtro: { type: 'string', description: 'Substring filter on part path or version.' } }), annotations: { readOnlyHint: true } },
  { name: 'get_simulation', description: 'Get full result summary and rendered image of a simulation.', inputSchema: obj({ id: { type: 'string' } }, ['id']), annotations: { readOnlyHint: true } },
];

const ALIAS = {
  listar_piezas: 'list_parts', simular_esfuerzo: 'simulate_stress', simular_tolerancias: 'simulate_tolerances',
  simular_anclaje: 'simulate_anchor', crear_prototipo: 'create_prototype', comparar_prototipos: 'compare_prototypes',
  subir_pieza: 'upload_part', ver_caras: 'inspect_faces', comparar_piezas: 'compare_parts',
  ver_validacion: 'get_validation', crear_estudio: 'create_study', ver_estudio: 'get_study',
  ejecutar_ensayo: 'run_test', listar_simulaciones: 'list_simulations', ver_simulacion: 'get_simulation',
  modelar_pieza: 'model_part', listar_impresoras: 'list_printers', optimizar_impresion: 'optimize_print',
  laminar: 'slice_part', probar_gcode: 'check_gcode', ver_impresion: 'get_print', listar_impresiones: 'list_prints',
};

const LADO = { fondo: 'el fondo de la U', abertura: 'la abertura', izquierda: 'la izquierda', derecha: 'la derecha' };
const VEREDICTO = { nocabe: 'No cabe', aguanta: 'Aguanta con margen', justo: 'Va justo', falla: 'Probablemente falla', choca: 'Las piezas chocan', forzado: 'Puede rozar', presion: 'A presión', ajustado: 'Ajustado', holgado: 'Con margen' };
function resumen(s) {
  const l = [`${s.nombre} · ${s.objeto || 'piezas sueltas'}`, `Ver en la web: ${WEB}/?simulacion=${s.id}`, `id: ${s.id}`], r = s.resultado;
  if (!r) return [...l, s.estado === 'error' ? `Error: ${s.error}` : `Estado: ${s.estado}. Sigue en marcha: llama otra vez a get_simulation con este id, que espera hasta 50 s.`].join('\n');
  l.push('', `Veredicto: ${VEREDICTO[r.veredicto]}`);
  if (r.rotura) {
    const x = r.rotura, sueltos = x.trozos.filter(t => t.suelto);
    l.push(`${r.pieza ? `Se parte: ${r.pieza}, tirando por ${LADO[r.lado]}. ` : ''}Rompe a ${x.pico} N (${(x.pico / 9.81).toFixed(1)} kg); empieza a dañarse a ${x.inicio} N.`, `La grieta nace ${x.nace} y se parte ${x.donde}, en [${x.centro}].`,
      x.entre_capas > .5 ? 'Rompe entre capas: se despegan.' : 'Rompe atravesando las capas.', x.parte ? `Se suelta ${sueltos.map(t => `un trozo del ${t.porcentaje} %`).join(', ') || 'el lado cargado'}.` : 'No llega a separarse del todo.');
  } else if (r.tipo === 'esfuerzo') {
    l.push(`Margen de seguridad: ${r.seguridad} (límite por ${r.limite === 'capas' ? 'separación de capas' : 'el material'}; material ${r.seguridad_material}, capas ${r.seguridad_capas})`,
      `Tensión: ${r.tension} MPa de ${r.material.resistencia} · entre capas ${r.tension_capas} de ${r.material.entre_capas} · se estira ${r.deformacion} %`,
      `Desplazamiento máximo: ${r.desplazamiento_max} mm · zona más cargada: [${r.punto_critico}]`,
      ...r.cargas.map((c, i) => `Carga ${i + 1}: ${c.newtons} N hacia [${c.direccion}] → se mueve ${c.desplazamiento_medio} mm${c.tipo === 'desplazamiento' ? ' (fuerza calculada)' : ''}`));
    if (r.fuerza_limite) l.push(`Con esta carga llegaría al límite hacia ${r.fuerza_limite} N.`);
    l.push(`Motor: ${r.motor?.nombre || 'propio'}${r.motor?.version ? ` ${r.motor.version}` : ''}.${r.motor?.contraste ? ` Un segundo motor difiere un ${r.motor.contraste.desplazamiento} % en desplazamiento y un ${r.motor.contraste.tension} % en tensión.` : ''}`);
  } else if (r.tipo === 'anclaje') {
    const e = r.encaje;
    if (r.motivo) l.push(r.motivo);
    l.push(`Botón: cabeza ${e.cabeza}, cuello ${e.cuello}, hueco ${e.hueco} mm. Correa de ${e.correa} mm.`, `Encaje: ranura ${e.ranura} (sobran ${e.holgura_cuello} al cuello), la cabeza apoya ${e.apoyo} mm por lado, y bajo ella sobran ${e.sobra} mm con correa y seguro puestos.`);
    if (r.casos.length) l.push(`Tirón de la correa: ${r.tension_correa} N (${r.peso} kg × ${r.factor}) a ${r.angulo}°. En la peor postura llegaría al límite hacia ${r.limite_kg} kg de tirón.`, ...r.casos.map(c => `- Tirando por ${LADO[c.lado]}: margen ${c.seguridad}, falla antes el ${c.debil}. Cuerpo ${c.cuerpo.tension} MPa${c.pestillo ? `, pestillo ${c.pestillo.tension} MPa y cede ${c.pestillo.desplazamiento_max} mm` : ''} (límite ${r.material.resistencia}).`));
  } else {
    for (const p of r.parejas) {
      const j = Object.entries(p.juego).map(([k, v]) => `${k} ${v ?? 'libre'}`).join(', ');
      l.push('', `${p.piezas.join(' ↔ ')}: ${VEREDICTO[p.veredicto]}. Holgura mínima ${p.holgura} mm, al ${Math.round(p.momento * 100)} % del movimiento, en [${p.punto}].`,
        `  Cada pared puede crecer hasta ${p.expansion_max} mm antes de tocar. Juego en reposo (mm): ${j}.${p.solape ? ` Volumen que choca: ${p.solape} mm³.` : ''}`);
    }
    l.push('', `Error de impresora supuesto: ${r.error_impresora} mm por pared.`);
  }
  if (r.avisos?.length) l.push('', ...r.avisos.map(a => `Aviso: ${a}`));
  return l.join('\n');
}
async function responder(id) {
  await sim.esperar(id, ESPERA); const s = await sim.ver(id);
  if (!s) throw new sim.Invalida('No existe esa simulación.');
  const contenido = [{ type: 'text', text: resumen(s) }], png = await sim.imagen(id).catch(() => null);
  if (png) contenido.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
  return { content: contenido, isError: s.estado === 'error' };
}
// Muchos clientes cortan una llamada al minuto: se contesta antes y se sigue con ver_simulacion o ver_estudio, que también esperan.
const ESPERA = 50000;
const lanzar = async p => responder((await sim.crear({ ...p, origen: 'agente' })).id);
const solo = texto => ({ content: [{ type: 'text', text: texto }] });

// Las mismas condiciones y en el mismo orden que src/banco.js, para compartir resultados.
const condiciones = c => ({ tipo: 'anclaje', rampa: true, reutilizar: true, boton: c.boton || 'fender', correa: c.correa || 'cuero', situacion: 'salto', material: c.material || 'PLA', precision: c.precision || 'rapida', ...['cabeza', 'cuello', 'hueco', 'angulo'].reduce((o, k) => c[k] ? { ...o, [k]: Number(c[k]) } : o, {}) });

const verEstudio = e => solo([`${e.nombre} · ${e.hechos} de ${e.total} ensayos hechos · informe: ${e.informe}`, `Ver en la web: ${WEB}/?estudio=${e.id}`, ...e.informe === 'listo' ? [`PDF: ${WEB}/api/estudios/${e.id}/informe.pdf`, `CSV: ${WEB}/api/estudios/${e.id}/resumen.csv`] : [`Aún no ha terminado: usa get_study con id ${e.id}.`], ...e.ensayos.map(s => `- ${s.nombre}: ${s.estado !== 'listo' ? s.error || s.estado : s.rompe ? `rompe a ${s.rompe} N (${(s.rompe / 9.81).toFixed(1)} kg)` : `seguridad ${s.cifra}${s.limite ? `, límite ${s.limite.toFixed(0)} N` : ''}`} · id ${s.id}`)].join('\n'));
async function usar(nombreRaw, a = {}) {
  const nombre = ALIAS[nombreRaw] || nombreRaw;
  if (engineering.tools.some(h => h.name === nombre)) return engineering.run(nombre, a);
  if (DE_IMPRESION.some(h => h.name === nombre)) return usarImpresion(nombre, a, { WEB, ESPERA });
  if (nombre === 'create_study') { const e = await est.crear({ ...a, origen: 'agente' }); await est.esperar(e.id, ESPERA); return verEstudio(est.ver(e.id)); }
  if (nombre === 'get_study') { if (!est.ver(String(a.id))) throw new sim.Invalida('No existe ese estudio.'); await est.esperar(String(a.id), ESPERA); return verEstudio(est.ver(String(a.id))); }
  if (nombre === 'upload_part') { const r = await sim.guardarPieza(a.nombre, a.datos); return solo(`Guardada en ${r.ruta}\nVer en la web: ${WEB}/?${new URLSearchParams({ pieza: r.ruta })}`); }
  if (nombre === 'inspect_faces') { const { total, caras: l } = await sim.caras(a.pieza); return solo(`${a.pieza} tiene ${total} caras${total > l.length ? `; estas son las ${l.length} mayores` : ''}, en mm:\n${l.map(c => `- punto [${c.punto}] · ${c.area} mm² · mira a ${c.mira} · de [${c.min}] a [${c.max}]`).join('\n')}`); }
  if (nombre === 'compare_parts') {
    const { piezas, rotura, nombre: titulo, ...c } = a; if (!Array.isArray(piezas) || piezas.length < 2 || piezas.length > 10) throw new sim.Invalida('Indica entre dos y diez piezas.');
    const corto = f => String(f).replace(/^_piezas\//, '').replace(/\.(stl|obj)$/i, '').replace('/modelos/', ' · ');
    const e = await est.crear({ nombre: titulo || `Comparación de ${piezas.length} piezas`, origen: 'agente', casos: piezas.flatMap((f, i) => [false, ...rotura ? [true] : []].map(r => ({ ...c, tipo: 'esfuerzo', pieza: f, ...i && { referencia: piezas[0] }, etiqueta: corto(f), ...r && { rotura: true }, nombre: `${r ? 'Rotura' : 'Tensiones'} · ${corto(f)}` }))) });
    await est.esperar(e.id, ESPERA); return verEstudio(est.ver(e.id));
  }
  if (nombre === 'get_validation') {
    const v = JSON.parse(readFileSync('calculo/validacion.json', 'utf8'));
    return solo([`${v.superadas} de ${v.total} pruebas superadas el ${v.fecha}. Detalle: ${WEB}/?validacion`, 'Tensiones: CalculiX con malla de tetraedros. Rotura y contacto: motor propio, contrastado con CalculiX y Akantu.', ...v.grupos.map(g => `- ${g.nombre}: ${g.superadas} de ${g.total}, mayor diferencia ${g.peor.toFixed(1)} % (admitida ${g.tope} %). ${g.que}`)].join('\n'));
  }
  if (nombre === 'simulate_stress') return lanzar({ ...a, tipo: 'esfuerzo' });
  if (nombre === 'simulate_tolerances') return lanzar({ ...a, tipo: 'tolerancias' });
  if (nombre === 'create_prototype') {
    const p = await proto.crear({ nombre: a.nombre, medidas: a.medidas, origen: 'agente' });
    return solo([`Creado «${p.nombre}» en ${p.carpeta}`, p.resumen, ...p.problemas.map(x => `Problema: ${x}`), `Banco: ${WEB}/?banco=${encodeURIComponent(`bassdojo-seguro-correa/v5.3/C,${p.carpeta}`)}`].join('\n'));
  }
  if (nombre === 'compare_prototypes') {
    const { versiones, ...c } = a; if (!Array.isArray(versiones) || !versiones.length || versiones.length > 4) throw new sim.Invalida('Indica entre una y cuatro versiones.');
    const sit = { colgado: [1, 30], salto: [3, 45], arrancar: [3, 90] }[c.situacion || 'salto']; if (!sit) throw new sim.Invalida('Situación no válida.');
    const angulo = c.angulo ?? sit[1], kg = (c.peso ?? 4.5) * (c.golpe ?? sit[0]); if (!(kg > 0)) throw new sim.Invalida('El peso y el golpe tienen que ser mayores que cero.');
    const cond = condiciones({ ...c, angulo: angulo === 45 ? undefined : angulo }), es = []; for (const v of versiones) es.push(await sim.crear({ ...cond, montaje: String(v), nombre: 'Banco de pruebas', origen: 'agente' }));
    const fin = Date.now() + ESPERA, l = [];
    for (const e of es) { await sim.esperar(e.id, Math.max(1, fin - Date.now())); l.push(await sim.ver(e.id)); }
    const texto = l.map((s, i) => { const r = s.resultado; return { kg: r?.limite_kg ?? -1, t: r?.casos?.length ? `- ${versiones[i]}: rompe a ${r.limite_kg} kg (${r.gramos} g); con el tirón pedido ${kg >= r.limite_kg ? 'CEDE' : `va al ${Math.round(kg / r.limite_kg * 100)} %`}. ${r.casos.map(x => `${x.lado} ${x.limite_kg} kg, ${x.debil}`).join('; ')}` : `- ${versiones[i]}: ${r?.motivo || s.error || `${s.estado}, repite la llamada en un momento`}` }; }).sort((x, y) => y.kg - x.kg).map(x => x.t);
    return solo([`Tirón pedido: ${kg.toFixed(1)} kg a ${angulo}°. Límite de cada uno en su peor postura:`, ...texto, '', `Verlo en movimiento: ${WEB}/?${new URLSearchParams({ banco: versiones.join(','), ...c })}`].join('\n'));
  }
  if (nombre === 'simulate_anchor') return lanzar({ ...a, tipo: 'anclaje' });
  if (nombre === 'run_test') return lanzar({ version: a.version, ensayo: a.ensayo });
  if (nombre === 'get_simulation') return responder(a.id);
  if (nombre === 'list_simulations') {
    const l = sim.listar().filter(s => !a.filtro || s.objeto.includes(a.filtro)).slice(0, 60);
    return solo(l.map(s => `${s.id} · ${s.nombre} · ${s.objeto} · ${s.estado === 'listo' ? VEREDICTO[s.veredicto] : s.estado}`).join('\n') || 'No hay simulaciones.');
  }
  if (nombre === 'list_parts') {
    const l = [], q = (a.proyecto || '').toLowerCase();
    const { proyectos, piezas } = await catalogo(RAIZ);
    const fila = m => `- ${m.ruta}${m.mm ? ` · ${m.mm.join(' × ')} mm` : ''}`;
    const recientes = piezas.filter(m => `${m.ruta} ${m.nombre}`.toLowerCase().includes(q));
    if (recientes.length) l.push('# Piezas recientes', ...recientes.map(fila));
    for (const p of proyectos) {
      if (q && !`${p.id} ${p.nombre}`.toLowerCase().includes(q)) continue;
      l.push(`# ${p.nombre} (${p.id})${p.impresora ? ` · ${p.impresora}` : ''}`);
      for (const v of p.versiones) {
        l.push(`## ${v.carpeta}${v.id === p.actual ? ' (actual)' : ''} · ${v.estado} · ${v.resumen}`);
        for (const m of v.modelos.filter(x => esMalla(x.ruta))) l.push(fila(m));
        const an = v.montaje?.animaciones?.filter(x => x.claves); if (an?.length) l.push(`- montaje: ${an.map(x => `${x.id} (${x.nombre})`).join(', ')}`);
        if (v.ensayos?.length) l.push(`- ensayos: ${v.ensayos.map(x => `${x.id} (${x.nombre})`).join(', ')}`);
      }
    }
    const ps = await proto.listar(); if (ps.length && !q) l.push('# Prototipos', ...ps.map(p => `- _prototipos/${p.id} · ${p.nombre} · ${p.resumen}`));
    return solo(l.join('\n') || (q ? 'Ningún proyecto o pieza coincide.' : 'La biblioteca está vacía.'));
  }
  throw new sim.Invalida(`No existe la herramienta «${nombre}».`);
}

export async function atenderMcp(res, m) {
  const enviar = (codigo, datos) => res.writeHead(codigo, { 'Content-Type': 'application/json' }).end(datos && JSON.stringify(datos));
  if (!m || Array.isArray(m) || m.jsonrpc !== '2.0') return enviar(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Petición no válida' } });
  if (m.id === undefined) return enviar(202);
  const bien = result => enviar(200, { jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return bien({ protocolVersion: ['2025-06-18', '2025-03-26', '2024-11-05'].includes(m.params?.protocolVersion) ? m.params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'gantry', title: 'Gantry', version: '1.1.0' }, instructions: `Gantry local 3D workbench: model parametric parts in OpenSCAD, run FEA stress/fracture and clearance checks, optimize print orientation/settings, slice with official printer profiles, and inspect G-code layer by layer before printing. Use simulate_fatigue, simulate_dynamics, simulate_infill, optimize_geometry, get_geometry_search and measure_print for engineering studies. Before printing advice or slicing, read ${WEB}/gantry-print.md. When turning a photo of a hand-drawn sketch or prototype into a verified printable part, read ${WEB}/gantry-sketch.md. Use list_parts to discover library paths or upload_part to upload an STL/OBJ. Prefer surface points («superficie») for load/support zones. Poll get_simulation / get_study / get_print if a job is running. Always include the result link, warnings, and clearly state that mechanical estimates are not physical tests. Full guide: ${WEB}/agents.md` });
  if (m.method === 'ping') return bien({});
  if (m.method === 'tools/list') return bien({ tools: [...HERRAMIENTAS, ...DE_IMPRESION, ...engineering.tools] });
  if (m.method === 'tools/call') {
    try { return bien(await usar(m.params?.name, m.params?.arguments)); }
    catch (e) { if (!(e instanceof sim.Invalida)) console.error(e); return bien({ content: [{ type: 'text', text: e instanceof sim.Invalida ? e.message : 'Fallo interno.' }], isError: true }); }
  }
  return enviar(200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Método no disponible' } });
}
