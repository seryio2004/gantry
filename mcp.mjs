// Servidor MCP mínimo (HTTP, sin sesión) para que los agentes usen los mismos ensayos que la web.
import path from 'node:path';
import { catalogo, esMalla } from './catalogo.mjs';
import * as sim from './simulaciones.mjs';
import * as proto from './prototipos.mjs';
import * as est from './estudios.mjs';
import { HERRAMIENTAS as DE_IMPRESION, usar as usarImpresion } from './mcp-impresion.mjs';
import { readFileSync } from 'node:fs';

const RAIZ = path.resolve(process.env.MODELOS || '/modelos'), WEB = (process.env.URL_PUBLICA || 'http://localhost:8080').replace(/\/$/, '');
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const ZONA = {
  type: 'object', description: 'Zona de la superficie, en mm y en las coordenadas del STL. Si pones varias claves se cumplen todas a la vez (intersección).',
  properties: {
    cara: { enum: ['abajo', 'arriba', 'izquierda', 'derecha', 'frente', 'detras'], description: 'Lado de la caja que envuelve la pieza (izquierda = X mínima, frente = Y mínima, abajo = Z mínima).' },
    cuerpo: { type: 'array', items: { type: 'number' }, description: 'Solo con «cara» y si el archivo trae varias piezas sueltas: un punto [x, y, z] de la que se prueba.' },
    superficie: { type: 'object', properties: { punto: { type: 'array', items: { type: 'number' } } }, required: ['punto'], description: 'La cara entera que contiene ese punto [x, y, z]: plana, o toda la pared curva de un agujero o cilindro. Es lo más parecido a cómo se sujeta o se carga una pieza de verdad.' },
    esfera: { type: 'object', properties: { centro: { type: 'array', items: { type: 'number' } }, radio: { type: 'number' } } },
    caja: { type: 'object', properties: { min: { type: 'array', items: { type: 'number' } }, max: { type: 'array', items: { type: 'number' } } } },
    cilindro: { type: 'object', description: 'Eje vertical (Z).', properties: { centro: { type: 'array', items: { type: 'number' }, description: '[x, y]' }, radio: { type: 'number' }, radio_interior: { type: 'number' }, z: { type: 'array', items: { type: 'number' }, description: '[z mínima, z máxima]' } } },
  },
};
const MATERIALES = JSON.parse(readFileSync('calculo/materiales.json', 'utf8')), MATERIAL = { enum: Object.keys(MATERIALES), description: 'Aluminio y acero solo admiten tensiones, no rotura.' };
const CAPAS = { enum: ['z', 'y', 'x'], description: 'Eje en el que se apilan las capas al imprimir. Por defecto z: la pieza se imprime como está en el archivo.' }, REFERENCIA = 'Pieza en la que están marcadas las zonas, si no es la misma: se llevan a esta por su posición relativa.';
const MEDIDAS = JSON.parse(readFileSync('calculo/parametros.json', 'utf8'));
const HERRAMIENTAS = [
  { name: 'listar_piezas', description: 'Proyectos, versiones, piezas (ruta y medidas), montajes con movimiento y ensayos preparados de la carpeta 3D. Empieza por aquí para saber qué rutas usar.', inputSchema: obj({ proyecto: { type: 'string', description: 'Filtra por carpeta o nombre de proyecto.' } }), annotations: { readOnlyHint: true } },
  {
    name: 'simular_esfuerzo', description: 'Calcula por elementos finitos cuánto se deforma y qué margen tiene una pieza cualquiera. Sirve para cualquier STL u OBJ. Lo resuelve CalculiX y lo contrasta un segundo motor. Devuelve veredicto, margen de seguridad, tensión, desplazamiento, imagen y enlace. Tarda de 20 s a 2 min. Con «desplazamiento» en vez de «fuerza» responde qué fuerza hace falta para mover esa zona (pestañas, clips). Límites: lineal, pieza maciza, sin fatiga ni impacto.',
    inputSchema: obj({
      pieza: { type: 'string', description: 'Ruta dentro de la carpeta 3D, p. ej. bassdojo-seguro-correa/v5.3/C/modelos/cuerpo.stl' },
      fijar: { type: 'array', items: ZONA, description: 'Zonas sujetas (se suman).' },
      cargas: { type: 'array', items: { type: 'object', properties: { zona: ZONA, fuerza: { type: 'number', description: 'Newtons (10 N ≈ 1 kg).' }, desplazamiento: { type: 'number', description: 'Milímetros, en lugar de fuerza.' }, direccion: { description: '«empujar» o «tirar» respecto a la superficie; x, -x, y, -y, z, -z; o un vector [x, y, z].' } }, required: ['zona', 'direccion'] } },
      rotura: { type: 'boolean', description: 'Sigue tirando hasta partir la pieza: dice a qué fuerza rompe, por dónde y en qué trozos, con animación en la web. Tarda de 1 a 5 minutos.' }, material: MATERIAL, capas: CAPAS, referencia: { type: 'string', description: REFERENCIA }, propiedades: { type: 'object', description: 'Valores medidos del material, en lugar de los típicos: modulo, resistencia y entre_capas en MPa, tenacidad en N/mm.' }, precision: { enum: ['rapida', 'normal', 'fina'] }, nombre: { type: 'string', description: 'Título breve para reconocerlo en la web.' },
    }, ['pieza', 'fijar', 'cargas']),
  },
  {
    name: 'simular_tolerancias', description: 'Mide la holgura entre las piezas de un montaje durante todo su movimiento y dice si chocan, rozan o van sobradas teniendo en cuenta el error de la impresora. Usa el montaje.json de una versión, o una lista de piezas colocadas a mano. Mide en horizontal, capa a capa.',
    inputSchema: obj({
      montaje: { type: 'string', description: 'Carpeta de la versión, p. ej. bassdojo-seguro-correa/v5.3/C' }, animacion: { type: 'string', description: 'Id de la animación; por defecto, la preparada para tolerancias.' },
      piezas: { type: 'array', description: 'En lugar de montaje: piezas quietas.', items: { type: 'object', properties: { id: { type: 'string' }, archivo: { type: 'string', description: 'Ruta dentro de la carpeta 3D.' }, posicion: { type: 'array', items: { type: 'number' } }, giro: { type: 'array', items: { type: 'number' }, description: 'Grados en X, Y, Z.' } }, required: ['id', 'archivo'] } },
      error_impresora: { type: 'number', description: 'Milímetros que puede crecer cada pared al imprimir. Por defecto 0,1.' }, nombre: { type: 'string' },
    }),
  },
  {
    name: 'simular_anclaje', description: 'Plantilla solo para seguros de correa; para cualquier otra pieza usa simular_esfuerzo. Prueba un seguro de correa ya montado en el botón de un bajo o guitarra, con la correa puesta y tirando. Comprueba si cabe (cuello, cabeza y hueco bajo la cabeza) y calcula cuerpo y pestillo con el tirón llegando por los cuatro lados. Es la prueba que hay que usar para el seguro BassDojo. Tarda unos 40 s.',
    inputSchema: obj({
      montaje: { type: 'string', description: 'Carpeta de la versión, p. ej. bassdojo-seguro-correa/v5.3/C' }, boton: { enum: ['gibson', 'fender', 'grande'], description: 'Tipo de botón; por defecto fender.' }, correa: { enum: ['fina', 'cuero', 'gruesa'] },
      situacion: { enum: ['colgado', 'salto', 'arrancar'], description: 'Colgado quieto (×1, 30°), salto o tirón tocando (×3, 45°), tirón hacia fuera (×3, 90°).' },
      peso: { type: 'number', description: 'Kilos del instrumento; por defecto 4,5. Se supone que un solo botón lo aguanta todo.' }, factor: { type: 'number', description: 'Veces el peso, en lugar del de la situación.' }, angulo: { type: 'number', description: 'Grados entre la correa y el instrumento.' },
      rotura: { type: 'boolean', description: 'Simula la rotura: qué pieza se parte, a cuántos kilos y por dónde. Tarda unos 2 minutos.' }, lado: { enum: ['fondo', 'abertura', 'izquierda', 'derecha'] },
      cabeza: { type: 'number', description: 'Diámetro medido de la cabeza, mm.' }, cuello: { type: 'number', description: 'Diámetro medido del cuello, mm.' }, hueco: { type: 'number', description: 'Distancia medida de la madera a la cabeza, mm.' }, grosor: { type: 'number', description: 'Grosor de la correa, mm.' },
      material: MATERIAL, precision: { enum: ['rapida', 'normal', 'fina'] }, nombre: { type: 'string' },
    }, ['montaje']),
  },
  {
    name: 'crear_prototipo', description: 'Solo para el seguro de correa BassDojo; para otras piezas, sube tu STL con subir_pieza. Genera un seguro de correa BassDojo nuevo cambiando medidas sobre la v5.3 C, y comprueba que monta, gira y cierra. Después compáralo con comparar_prototipos. Lo que no indiques queda como en la v5.3 C.',
    inputSchema: obj({ nombre: { type: 'string' }, medidas: obj(Object.fromEntries(MEDIDAS.map(m => [m.id, { type: 'number', minimum: m.min, maximum: m.max, description: `${m.nombre}, mm (por defecto ${m.defecto}). ${m.ayuda}` }]))) }, ['nombre', 'medidas']),
  },
  {
    name: 'comparar_prototipos', description: 'Solo para seguros de correa; para otras piezas usa comparar_piezas. Banco de pruebas: tira de la correa hasta romper cada versión o prototipo de seguro en las mismas condiciones, y los ordena por los kilos que aguantan. Unos 40 s por cada uno la primera vez.',
    inputSchema: obj({
      versiones: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4, description: 'Carpetas, p. ej. bassdojo-seguro-correa/v5.3/C o _prototipos/<id>.' }, boton: { enum: ['gibson', 'fender', 'grande'] }, correa: { enum: ['fina', 'cuero', 'gruesa'] }, situacion: { enum: ['colgado', 'salto', 'arrancar'], description: 'Fija golpe y ángulo: ×1 y 30°, ×3 y 45°, ×3 y 90°.' }, peso: { type: 'number', description: 'Kilos del instrumento; por defecto 4,5.' }, golpe: { type: 'number', description: 'Veces el peso, en lugar del de la situación.' }, angulo: { type: 'number', description: 'Grados entre la correa y el instrumento, de 1 a 90.' },
      cabeza: { type: 'number' }, cuello: { type: 'number' }, hueco: { type: 'number' }, material: MATERIAL, precision: { enum: ['rapida', 'normal'] },
    }, ['versiones']),
  },
  { name: 'subir_pieza', description: `Guarda un STL u OBJ para poder ensayarlo y devuelve su ruta. Para archivos de más de unos 200 KB no uses esta herramienta: súbelo desde la terminal con «curl -T archivo.stl ${WEB}/api/piezas/archivo.stl», que devuelve la misma ruta.`, inputSchema: obj({ nombre: { type: 'string', description: 'Con su extensión, p. ej. soporte.stl' }, datos: { type: 'string', description: 'Contenido en base64.' } }, ['nombre', 'datos']) },
  { name: 'ver_caras', description: 'Caras de una pieza, de mayor a menor: un punto de cada una (para «superficie»), su área, hacia dónde mira y la caja que ocupa. Úsala antes de marcar zonas.', inputSchema: obj({ pieza: { type: 'string' } }, ['pieza']), annotations: { readOnlyHint: true } },
  { name: 'comparar_piezas', description: 'Hace el mismo ensayo a varias piezas (versiones, prototipos o diseños alternativos) y las compara en un informe. Las zonas se marcan una vez, en la primera pieza, y se llevan a las demás por su posición relativa. Vale para cualquier pieza.', inputSchema: obj({ nombre: { type: 'string' }, piezas: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 10, description: 'Rutas. En la primera están marcadas las zonas.' }, fijar: { type: 'array', items: ZONA }, cargas: { type: 'array', items: { type: 'object' }, description: 'Igual que en simular_esfuerzo.' }, material: MATERIAL, capas: CAPAS, precision: { enum: ['rapida', 'normal', 'fina'] }, rotura: { type: 'boolean', description: 'Además de las tensiones, rompe cada pieza.' } }, ['piezas', 'fijar', 'cargas']) },
  { name: 'ver_validacion', description: 'Qué motores calculan los ensayos y cómo salen de las pruebas contra soluciones publicadas, CalculiX y Akantu. Consúltalo si te preguntan cuánto fiarse de un resultado.', inputSchema: obj({}), annotations: { readOnlyHint: true } },
  { name: 'crear_estudio', description: 'Lanza varios ensayos de una vez y hace un informe técnico con todos: esquema de cargas, mapas de tensión, cortes, curvas de fuerza y desplazamiento, secuencia de rotura, tablas, PDF y CSV. Es la forma recomendada de comparar materiales, fuerzas, piezas o versiones. Para cada condición conviene un caso normal y otro con rotura: true. También admite ensayos ya hechos en «simulaciones». Unos 30 s por caso de tensiones y 1-2 min por rotura.', inputSchema: obj({ nombre: { type: 'string' }, casos: { type: 'array', maxItems: 40, items: { type: 'object' }, description: 'Cada caso lleva «tipo» («esfuerzo» o «anclaje») y los mismos campos que simular_esfuerzo o simular_anclaje, más: rotura (true/false), etiqueta (nombre corto para tablas y gráficas) y propiedades, con valores medidos del material: {modulo, resistencia, entre_capas en MPa, tenacidad en N/mm}.' }, simulaciones: { type: 'array', items: { type: 'string' }, description: 'Ids de ensayos ya hechos.' } }, ['nombre']) },
  { name: 'ver_estudio', description: 'Avance y resultados de un estudio.', inputSchema: obj({ id: { type: 'string' } }, ['id']), annotations: { readOnlyHint: true } },
  { name: 'ejecutar_ensayo', description: 'Lanza un ensayo ya preparado en una versión (los lista listar_piezas). Es la forma de comparar versiones con las mismas condiciones.', inputSchema: obj({ version: { type: 'string', description: 'Carpeta de la versión.' }, ensayo: { type: 'string', description: 'Id del ensayo.' } }, ['version', 'ensayo']) },
  { name: 'listar_simulaciones', description: 'Ensayos ya hechos, por la web o por agentes, del más nuevo al más antiguo.', inputSchema: obj({ filtro: { type: 'string', description: 'Texto de la ruta de la pieza o versión.' } }), annotations: { readOnlyHint: true } },
  { name: 'ver_simulacion', description: 'Resultado completo e imagen de un ensayo.', inputSchema: obj({ id: { type: 'string' } }, ['id']), annotations: { readOnlyHint: true } },
];

const LADO = { fondo: 'el fondo de la U', abertura: 'la abertura', izquierda: 'la izquierda', derecha: 'la derecha' };
const VEREDICTO = { nocabe: 'No cabe', aguanta: 'Aguanta con margen', justo: 'Va justo', falla: 'Probablemente falla', choca: 'Las piezas chocan', forzado: 'Puede rozar', presion: 'A presión', ajustado: 'Ajustado', holgado: 'Con margen' };
function resumen(s) {
  const l = [`${s.nombre} · ${s.objeto || 'piezas sueltas'}`, `Ver en la web: ${WEB}/?simulacion=${s.id}`, `id: ${s.id}`], r = s.resultado;
  if (!r) return [...l, s.estado === 'error' ? `Error: ${s.error}` : `Estado: ${s.estado}. Sigue en marcha: llama otra vez a ver_simulacion con este id, que espera hasta 50 s.`].join('\n');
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

const verEstudio = e => solo([`${e.nombre} · ${e.hechos} de ${e.total} ensayos hechos · informe: ${e.informe}`, `Ver en la web: ${WEB}/?estudio=${e.id}`, ...e.informe === 'listo' ? [`PDF: ${WEB}/api/estudios/${e.id}/informe.pdf`, `CSV: ${WEB}/api/estudios/${e.id}/resumen.csv`] : [`Aún no ha terminado: usa ver_estudio con id ${e.id}.`], ...e.ensayos.map(s => `- ${s.nombre}: ${s.estado !== 'listo' ? s.error || s.estado : s.rompe ? `rompe a ${s.rompe} N (${(s.rompe / 9.81).toFixed(1)} kg)` : `seguridad ${s.cifra}${s.limite ? `, límite ${s.limite.toFixed(0)} N` : ''}`} · id ${s.id}`)].join('\n'));
async function usar(nombre, a = {}) {
  if (DE_IMPRESION.some(h => h.name === nombre)) return usarImpresion(nombre, a, { WEB, ESPERA });
  if (nombre === 'crear_estudio') { const e = await est.crear({ ...a, origen: 'agente' }); await est.esperar(e.id, ESPERA); return verEstudio(est.ver(e.id)); }
  if (nombre === 'ver_estudio') { if (!est.ver(String(a.id))) throw new sim.Invalida('No existe ese estudio.'); await est.esperar(String(a.id), ESPERA); return verEstudio(est.ver(String(a.id))); }
  if (nombre === 'subir_pieza') { const r = await sim.guardarPieza(a.nombre, a.datos); return solo(`Guardada en ${r.ruta}\nVer en la web: ${WEB}/?${new URLSearchParams({ pieza: r.ruta })}`); }
  if (nombre === 'ver_caras') { const { total, caras: l } = await sim.caras(a.pieza); return solo(`${a.pieza} tiene ${total} caras${total > l.length ? `; estas son las ${l.length} mayores` : ''}, en mm:\n${l.map(c => `- punto [${c.punto}] · ${c.area} mm² · mira a ${c.mira} · de [${c.min}] a [${c.max}]`).join('\n')}`); }
  if (nombre === 'comparar_piezas') {
    const { piezas, rotura, nombre: titulo, ...c } = a; if (!Array.isArray(piezas) || piezas.length < 2 || piezas.length > 10) throw new sim.Invalida('Indica entre dos y diez piezas.');
    const corto = f => String(f).replace(/^_piezas\//, '').replace(/\.(stl|obj)$/i, '').replace('/modelos/', ' · ');
    const e = await est.crear({ nombre: titulo || `Comparación de ${piezas.length} piezas`, origen: 'agente', casos: piezas.flatMap((f, i) => [false, ...rotura ? [true] : []].map(r => ({ ...c, tipo: 'esfuerzo', pieza: f, ...i && { referencia: piezas[0] }, etiqueta: corto(f), ...r && { rotura: true }, nombre: `${r ? 'Rotura' : 'Tensiones'} · ${corto(f)}` }))) });
    await est.esperar(e.id, ESPERA); return verEstudio(est.ver(e.id));
  }
  if (nombre === 'ver_validacion') {
    const v = JSON.parse(readFileSync('calculo/validacion.json', 'utf8'));
    return solo([`${v.superadas} de ${v.total} pruebas superadas el ${v.fecha}. Detalle: ${WEB}/?validacion`, 'Tensiones: CalculiX con malla de tetraedros. Rotura y contacto: motor propio, contrastado con CalculiX y Akantu.', ...v.grupos.map(g => `- ${g.nombre}: ${g.superadas} de ${g.total}, mayor diferencia ${g.peor.toFixed(1)} % (admitida ${g.tope} %). ${g.que}`)].join('\n'));
  }
  if (nombre === 'simular_esfuerzo') return lanzar({ ...a, tipo: 'esfuerzo' });
  if (nombre === 'simular_tolerancias') return lanzar({ ...a, tipo: 'tolerancias' });
  if (nombre === 'crear_prototipo') {
    const p = await proto.crear({ nombre: a.nombre, medidas: a.medidas, origen: 'agente' });
    return solo([`Creado «${p.nombre}» en ${p.carpeta}`, p.resumen, ...p.problemas.map(x => `Problema: ${x}`), `Banco: ${WEB}/?banco=${encodeURIComponent(`bassdojo-seguro-correa/v5.3/C,${p.carpeta}`)}`].join('\n'));
  }
  if (nombre === 'comparar_prototipos') {
    const { versiones, ...c } = a; if (!Array.isArray(versiones) || !versiones.length || versiones.length > 4) throw new sim.Invalida('Indica entre una y cuatro versiones.');
    const sit = { colgado: [1, 30], salto: [3, 45], arrancar: [3, 90] }[c.situacion || 'salto']; if (!sit) throw new sim.Invalida('Situación no válida.');
    const angulo = c.angulo ?? sit[1], kg = (c.peso ?? 4.5) * (c.golpe ?? sit[0]); if (!(kg > 0)) throw new sim.Invalida('El peso y el golpe tienen que ser mayores que cero.');
    const cond = condiciones({ ...c, angulo: angulo === 45 ? undefined : angulo }), es = []; for (const v of versiones) es.push(await sim.crear({ ...cond, montaje: String(v), nombre: 'Banco de pruebas', origen: 'agente' }));
    const fin = Date.now() + ESPERA, l = [];
    for (const e of es) { await sim.esperar(e.id, Math.max(1, fin - Date.now())); l.push(await sim.ver(e.id)); }
    const texto = l.map((s, i) => { const r = s.resultado; return { kg: r?.limite_kg ?? -1, t: r?.casos?.length ? `- ${versiones[i]}: rompe a ${r.limite_kg} kg (${r.gramos} g); con el tirón pedido ${kg >= r.limite_kg ? 'CEDE' : `va al ${Math.round(kg / r.limite_kg * 100)} %`}. ${r.casos.map(x => `${x.lado} ${x.limite_kg} kg, ${x.debil}`).join('; ')}` : `- ${versiones[i]}: ${r?.motivo || s.error || `${s.estado}, repite la llamada en un momento`}` }; }).sort((x, y) => y.kg - x.kg).map(x => x.t);
    return solo([`Tirón pedido: ${kg.toFixed(1)} kg a ${angulo}°. Límite de cada uno en su peor postura:`, ...texto, '', `Verlo en movimiento: ${WEB}/?${new URLSearchParams({ banco: versiones.join(','), ...c })}`].join('\n'));
  }
  if (nombre === 'simular_anclaje') return lanzar({ ...a, tipo: 'anclaje' });
  if (nombre === 'ejecutar_ensayo') return lanzar({ version: a.version, ensayo: a.ensayo });
  if (nombre === 'ver_simulacion') return responder(a.id);
  if (nombre === 'listar_simulaciones') {
    const l = sim.listar().filter(s => !a.filtro || s.objeto.includes(a.filtro)).slice(0, 60);
    return solo(l.map(s => `${s.id} · ${s.nombre} · ${s.objeto} · ${s.estado === 'listo' ? VEREDICTO[s.veredicto] : s.estado}`).join('\n') || 'No hay simulaciones.');
  }
  if (nombre === 'listar_piezas') {
    const l = [], q = (a.proyecto || '').toLowerCase();
    for (const p of (await catalogo(RAIZ)).proyectos) {
      if (q && !`${p.id} ${p.nombre}`.toLowerCase().includes(q)) continue;
      l.push(`# ${p.nombre} (${p.id})${p.impresora ? ` · ${p.impresora}` : ''}`);
      for (const v of p.versiones) {
        l.push(`## ${v.carpeta}${v.id === p.actual ? ' (actual)' : ''} · ${v.estado} · ${v.resumen}`);
        for (const m of v.modelos.filter(x => esMalla(x.ruta))) l.push(`- ${m.ruta}${m.mm ? ` · ${m.mm.join(' × ')} mm` : ''}`);
        const an = v.montaje?.animaciones?.filter(x => x.claves); if (an?.length) l.push(`- montaje: ${an.map(x => `${x.id} (${x.nombre})`).join(', ')}`);
        if (v.ensayos?.length) l.push(`- ensayos: ${v.ensayos.map(x => `${x.id} (${x.nombre})`).join(', ')}`);
      }
    }
    const ps = await proto.listar(); if (ps.length && !q) l.push('# Prototipos', ...ps.map(p => `- _prototipos/${p.id} · ${p.nombre} · ${p.resumen}`));
    return solo(l.join('\n') || 'Ningún proyecto coincide.');
  }
  throw new sim.Invalida(`No existe la herramienta «${nombre}».`);
}

export async function atenderMcp(res, m) {
  const enviar = (codigo, datos) => res.writeHead(codigo, { 'Content-Type': 'application/json' }).end(datos && JSON.stringify(datos));
  if (!m || Array.isArray(m) || m.jsonrpc !== '2.0') return enviar(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Petición no válida' } });
  if (m.id === undefined) return enviar(202);
  const bien = result => enviar(200, { jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return bien({ protocolVersion: ['2025-06-18', '2025-03-26', '2024-11-05'].includes(m.params?.protocolVersion) ? m.params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'visor-3d', version: '1.0.0' }, instructions: `Taller 3D: modelar piezas con código, ensayar su resistencia, rotura y holguras (STL u OBJ), encontrar la mejor forma de imprimirlas, laminarlas con el programa oficial y probar el G-code antes de imprimir, más la biblioteca de piezas del usuario. Para imprimir: optimizar_impresion si hay un objetivo, o laminar si ya se sabe cómo; antes lee ${WEB}/imprimir-mejor.md. Usa listar_piezas para obtener rutas, o sube un archivo con subir_pieza. Las zonas se indican mejor con «superficie» (un punto de la cara). Si un ensayo sigue en marcha, llama a ver_simulacion o ver_estudio hasta que acabe. Da siempre al usuario el enlace del resultado, con sus avisos, y di que es una estimación, no una prueba física. Guía completa: ${WEB}/agentes.md` });
  if (m.method === 'ping') return bien({});
  if (m.method === 'tools/list') return bien({ tools: [...HERRAMIENTAS, ...DE_IMPRESION] });
  if (m.method === 'tools/call') {
    try { return bien(await usar(m.params?.name, m.params?.arguments)); }
    catch (e) { if (!(e instanceof sim.Invalida)) console.error(e); return bien({ content: [{ type: 'text', text: e instanceof sim.Invalida ? e.message : 'Fallo interno.' }], isError: true }); }
  }
  return enviar(200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Método no disponible' } });
}
