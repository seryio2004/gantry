// Herramientas de agentes para modelar, laminar, optimizar y probar la impresión.
import * as imp from './impresion.mjs';
import { Invalida } from './simulaciones.mjs';

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const IMPRESORA = { type: 'string', description: 'Modelo, p. ej. «Elegoo Neptune 4 Pro» (por defecto), «Bambu Lab A1», «Prusa MK4S». Hay casi 400: búscala con listar_impresoras.' };
const BOQUILLA = { type: 'string', description: 'Diámetro en mm; por defecto 0.4.' };
const ARRIBA = { enum: ['z', '-z', 'x', '-x', 'y', '-y'], description: 'Qué eje de la pieza queda hacia arriba en la cama. Por defecto z: tal como está en el archivo. Decide en qué dirección se apilan las capas, que es por donde menos aguanta.' };
const AJUSTES = {
  type: 'object', additionalProperties: false, description: 'Cambios sobre la receta. Lo que no pongas sale de ella o del perfil del fabricante.',
  properties: {
    capa: { type: 'number', description: 'Altura de capa, mm.' }, paredes: { type: 'integer', description: 'Perímetros. Refuerza más que el relleno.' }, relleno: { type: 'number', description: 'Porcentaje.' },
    patron: { enum: ['gyroid', 'grid', 'cubic', 'honeycomb', 'rectilinear', 'lightning', 'triangles', 'adaptivecubic', 'concentric'] }, capas_solidas: { type: 'integer', description: 'Capas macizas arriba y abajo.' }, soportes: { enum: ['auto', 'si', 'arbol', 'no'] },
    borde: { type: 'number', description: 'Anchura del brim en mm; 0 lo quita.' }, velocidad: { type: 'number', description: 'Porcentaje respecto al perfil, de 20 a 150.' }, temperatura: { type: 'number', description: 'Boquilla, °C.' }, cama: { type: 'number', description: 'Cama, °C.' },
  },
};
const RECETA = { enum: ['equilibrada', 'rapida', 'economica', 'fuerte', 'fina'] };

export const HERRAMIENTAS = [
  { name: 'modelar_pieza', description: 'Crea una pieza escribiendo código de OpenSCAD, en milímetros. La compila, comprueba que sea un sólido cerrado y la guarda como STL con su código al lado. Devuelve la ruta para ensayarla o laminarla, sus medidas y una imagen. Pon las medidas importantes como variables al principio: así después se cambian con «partir_de» y «parametros» sin reescribir nada. Puedes importar piezas de la biblioteca con import("/modelos/<ruta>.stl").',
    inputSchema: obj({ nombre: { type: 'string' }, codigo: { type: 'string', description: 'Código de OpenSCAD completo.' }, partir_de: { type: 'string', description: 'En lugar de código: ruta de una pieza hecha antes con esta herramienta.' }, parametros: { type: 'object', description: 'Valores para las variables del código, p. ej. {"ancho": 30}.' } }, ['nombre']) },
  { name: 'listar_impresoras', description: 'Busca impresoras con perfil oficial y dice qué boquillas y materiales tienen.', inputSchema: obj({ buscar: { type: 'string', description: 'Marca o modelo, p. ej. «neptune 4» o «bambu a1».' } }), annotations: { readOnlyHint: true } },
  { name: 'optimizar_impresion', description: 'Encuentra la mejor forma de imprimir una pieza según el objetivo. Lamina de verdad cada combinación de postura, receta y material, prueba cada G-code y las ordena por coste, tiempo, resistencia y acabado. Si das «fijar» y «cargas» (como en simular_esfuerzo) ensaya también cada dirección de capas y descarta lo que no aguante. Deja el G-code de la mejor listo. Tarda de 20 s a varios minutos.',
    inputSchema: obj({ pieza: { type: 'string', description: 'Ruta del STL u OBJ.' }, objetivo: { enum: ['equilibrio', 'coste', 'resistencia', 'velocidad', 'acabado'] }, pesos: { type: 'object', description: 'En lugar de objetivo: importancia de cada cosa, p. ej. {"coste": 3, "resistencia": 1, "velocidad": 0, "acabado": 0}.' }, materiales: { type: 'array', items: { type: 'string' }, maxItems: 3, description: 'Por defecto, PLA.' }, impresora: IMPRESORA, boquilla: BOQUILLA, fijar: { type: 'array', items: { type: 'object' }, description: 'Zonas sujetas, como en simular_esfuerzo.' }, cargas: { type: 'array', items: { type: 'object' }, description: 'Fuerzas, como en simular_esfuerzo.' }, seguridad_minima: { type: 'number', description: 'Veces que tiene que aguantar la carga; por defecto 2.' }, ajustes: AJUSTES, nombre: { type: 'string' } }, ['pieza']) },
  { name: 'laminar', description: 'Lamina una pieza con ElegooSlicer y los perfiles oficiales de la impresora, y prueba el G-code antes de imprimir: zonas en el aire, voladizos, agarre a la cama, caudal, temperaturas y enfriado. Devuelve tiempo, gramos, coste, avisos, el G-code y un enlace para ver la impresión capa a capa.',
    inputSchema: obj({ pieza: { type: 'string', description: 'Ruta del STL u OBJ.' }, impresora: IMPRESORA, boquilla: BOQUILLA, material: { type: 'string', description: 'PLA, PETG, ABS, ASA, TPU… o el nombre exacto de un filamento. Por defecto PLA.' }, receta: RECETA, arriba: ARRIBA, giro: { type: 'number', description: 'Grados alrededor de la vertical.' }, copias: { type: 'integer' }, ajustes: AJUSTES, nombre: { type: 'string' } }, ['pieza']) },
  { name: 'probar_gcode', description: 'Prueba virtual de un G-code que ya existe en la biblioteca, de cualquier laminador de la familia Orca, Bambu o Prusa. Dice si saldría y por qué no.', inputSchema: obj({ gcode: { type: 'string', description: 'Ruta dentro de la carpeta 3D.' }, nombre: { type: 'string' } }, ['gcode']) },
  { name: 'ver_impresion', description: 'Avance o resultado de un laminado, una prueba o una optimización.', inputSchema: obj({ id: { type: 'string' } }, ['id']), annotations: { readOnlyHint: true } },
  { name: 'listar_impresiones', description: 'Laminados, pruebas y optimizaciones ya hechos, del más nuevo al más antiguo.', inputSchema: obj({}), annotations: { readOnlyHint: true } },
];

const VEREDICTO = { lista: 'Lista para imprimir', revisar: 'Revisa los avisos antes de imprimir', fallara: 'Fallaría' }, es = v => String(v).replace('.', ',');
export const duracion = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const POSTURA = { z: 'tal como está', '-z': 'boca abajo', x: 'con +X arriba', '-x': 'con −X arriba', y: 'con +Y arriba', '-y': 'con −Y arriba' };
function resumen(t, WEB) {
  const l = [`${t.nombre} · ${t.objeto}`, `Ver en la web: ${WEB}/impresion.html?id=${t.id}`, `id: ${t.id}`], r = t.resultado;
  if (t.estado === 'error') return [...l, `Error: ${t.error}`].join('\n');
  if (!r) return [...l, `En marcha${t.paso ? `: ${t.paso.texto} (${Math.round(t.paso.hecho * 100)} %)` : ''}. Llama a ver_impresion con este id, que espera hasta 50 s.`].join('\n');
  const f = r.ficha, p = r.prueba; l.push('', `Prueba del G-code: ${VEREDICTO[p.veredicto]}`, `${duracion(p.segundos)} · ${es(p.gramos)} g · ${es(p.coste.toFixed(2))} € · ${p.capas} capas · boquilla ${p.boquilla_temp} °C, cama ${p.cama_temp} °C`);
  if (f) l.push(`${f.impresora}, boquilla ${f.boquilla} · ${f.filamento} · ${f.receta_nombre}: capa ${es(f.capa)}, ${f.paredes} paredes, ${es(f.relleno)} % ${f.patron}, ${f.soportes ? 'con' : 'sin'} soportes · ${POSTURA[f.arriba]}`);
  for (const x of p.problemas) l.push(`${x.nivel === 'mal' ? 'Fallo' : 'Aviso'}: ${x.texto}`);
  if (r.opciones) {
    l.push('', `Mejores de ${r.opciones.length} combinaciones laminadas (nota sobre 100):`, ...r.opciones.slice(0, 6).map((o, i) => `${i + 1}. ${o.nombre}, ${o.material}, ${POSTURA[o.arriba]}: nota ${o.nota} · ${duracion(o.segundos)} · ${es(o.gramos)} g · ${es(o.coste.toFixed(2))} €${o.seguridad !== undefined ? ` · aguanta ${es(o.seguridad)} veces la carga` : ''}${o.descarte ? ` · descartada: ${o.descarte}` : ''}`));
    l.push(...r.avisos.map(a => `Aviso: ${a}`));
  }
  l.push('', `G-code: ${t.tipo === 'probar' ? t.objeto : `${WEB}/api/impresiones/${t.id}/pieza.gcode`}`, ...p.limites); return l.join('\n');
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
  const lanzar = async tipo => responder((await imp.crear({ ...a, tipo, origen: 'agente' })).id, ctx);
  if (nombre === 'laminar') return lanzar('laminar');
  if (nombre === 'probar_gcode') return lanzar('probar');
  if (nombre === 'optimizar_impresion') return lanzar('optimizar');
  if (nombre === 'ver_impresion') return responder(String(a.id), ctx);
  if (nombre === 'listar_impresiones') return solo(imp.listar().slice(0, 50).map(t => `${t.id} · ${{ laminar: 'Laminado', probar: 'Prueba', optimizar: 'Optimización' }[t.tipo]} · ${t.nombre} · ${t.veredicto ? `${VEREDICTO[t.veredicto]} · ${duracion(t.segundos)} · ${es(t.gramos)} g` : t.estado}`).join('\n') || 'Todavía no hay ninguna.');
  if (nombre === 'listar_impresoras') { const r = await imp.pedir('/impresoras', a); return solo(`${r.total} impresoras${r.total > 60 ? '; estas son las 60 primeras' : ''}:\n${r.impresoras.slice(0, 60).map(x => `- ${x.nombre} · boquillas ${x.boquillas.join(', ')}${x.materiales ? ` · ${x.materiales.join(', ')}` : ''}`).join('\n')}`); }
  const r = await imp.pedir('/modelar', a);
  return conImagen([`Guardada en ${r.ruta}`, `${r.medidas.map(es).join(' × ')} mm · ${es(r.volumen)} cm³ · ${r.cerrada ? 'sólido cerrado' : 'con huecos en la malla'}`, `Ver en la web: ${ctx.WEB}/?${new URLSearchParams({ pieza: r.ruta })}`, ...r.avisos.map(x => `Aviso: ${x}`)].join('\n'), r.ruta, 'z');
}
