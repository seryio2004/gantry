// Rellena index.html con dossier.json al compilar: tablas completas en el HTML y ninguna cifra copiada a mano.
// {{clave}} es un valor de `valores`; <!--tabla:x--> es un bloque de `bloques`. Si falta alguno, la compilación falla.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { verticeCercano } from '../src/malla.js';
import { BANDAS_FEA, limites } from '../src/bandas.js';

const DATOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/datos');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v, d) => Number(v).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const minutos = s => String(Math.round(s / 60));

// La skill entera. Su filtro por síntoma va delante de la tabla de defectos, así que sale en dos partes.
function skillHtml(raw) {
  const m = new MarkdownIt();
  // El título de la página es h1 y el del apartado h2: los de la skill bajan dos niveles.
  for (const r of ['heading_open', 'heading_close']) m.renderer.rules[r] = (t, i, o, e, s) => { t[i].tag = `h${Math.min(6, Number(t[i].tag[1]) + 2)}`; return s.renderToken(t, i, o); };
  m.renderer.rules.table_open = () => '<div class="desliza"><table>';
  m.renderer.rules.table_close = () => '</table></div>';
  const cuerpo = raw.replace(/^---\n[\s\S]*?\n---\n/, '');
  const titulo = ['## Defects on already-printed parts', '## Defectos en piezas ya impresas'].find(t => cuerpo.includes(t));
  const corte = titulo ? cuerpo.indexOf(titulo) : -1;
  if (corte < 0) throw new Error('SKILL.md ya no tiene la tabla de defectos');
  const fin = cuerpo.indexOf('\n## ', corte + 5);
  const desde = cuerpo.slice(corte + titulo.length, fin < 0 ? undefined : fin);
  const tabla = desde.indexOf('\n|');
  return {
    antes: m.render(cuerpo.slice(0, corte + titulo.length) + desde.slice(0, tabla)),
    defectos: m.render(desde.slice(tabla)),
    despues: fin < 0 ? '' : m.render(cuerpo.slice(fin)),
  };
}

function codigoScad(scad) {
  // Los trozos que llevan a una fase del modelo, en el orden en que aparecen.
  const saltos = [
    ['nervio = 5;', 2],
    ['tornillo = 4.4;', 3],
    ['module placa()', 0],
    ['cylinder(d = tornillo, h = grosor + 2);', 3],
    ['module brazo()', 1],
    ['module lateral()', 2],
  ];
  let resto = scad.trimEnd();
  let html = '';
  for (const [texto, fase] of saltos) {
    const i = resto.indexOf(texto);
    if (i < 0) throw new Error(`El .scad ya no contiene «${texto}»`);
    html += `${esc(resto.slice(0, i))}<button type="button" class="en-codigo" data-fase="${fase}">${esc(texto)}</button>`;
    resto = resto.slice(i + texto.length);
  }
  return html + esc(resto);
}

export function rellenar(html) {
  const d = JSON.parse(fs.readFileSync(path.join(DATOS, 'dossier.json'), 'utf8'));
  const sin = d.gcode.sin_soportes;
  const con = d.gcode.con_soportes;
  const ops = d.opciones;
  const val = d.validacion;
  const malla = zlib.gunzipSync(fs.readFileSync(path.join(DATOS, 'tension.fea.gz')));

  const vertice = verticeCercano(new Uint8Array(malla).buffer, d.tension.punto_critico);
  const kgLimite = (d.pieza.carga_objetivo_kg * d.tension.resistencia) / d.tension.tension;

  const scadNum = k => Number(d.pieza.scad.match(new RegExp(`^${k} = ([\\d.]+);`, 'm'))[1]);
  const ancho = scadNum('ancho');
  const nervio = scadNum('nervio');
  const capa = sin.problemas[0].capa;
  const revisar = ops.filter(o => o.veredicto === 'revisar');
  const lista = ops.filter(o => o.veredicto === 'lista');
  if (!revisar.every(o => o.paredes === 2 && ['Rápida', 'Económica'].includes(o.nombre))) throw new Error('El texto de las filas «revisar» ya no es cierto');
  if (sin.veredicto !== 'fallara' || con.veredicto !== 'lista' || con.problemas.length) throw new Error('Los veredictos han cambiado');
  const roturas = val.pruebas.filter(p => ['resistencia', 'fractura', 'akantu'].includes(p.grupo_id));
  if (!roturas.every(p => p.diferencia < 0)) throw new Error('Las pruebas de rotura ya no quedan todas por debajo');
  const difRot = roturas.map(p => -p.diferencia);
  const extra = con.segundos - sin.segundos;
  const skill = skillHtml(d.skill.raw);
  const nombreSkill = d.skill.raw.match(/^name: (.+)$/m)[1];

  const valores = {
    capa,
    capas: sin.capas,
    ancho,
    nervio,
    nervio_z: num((ancho - nervio) / 2, 1),
    z47: num(sin.alturas[capa - 3], 1),
    z48: num(sin.alturas[capa - 2], 1),
    z49: num(sin.alturas[capa - 1], 1),
    z49_2: num(sin.alturas[capa - 1], 2),
    seg49: num(sin.tiempos_capa[capa - 1], 1),
    aviso49: esc(sin.problemas[0].texto),
    limite_gcode: esc(sin.limites[0]),
    impresora: esc(sin.impresora),
    paredes: sin.paredes,
    relleno: sin.relleno,
    alto_capa: num(sin.capa, 2),
    sin_min: minutos(sin.segundos), sin_g: num(sin.gramos, 2), sin_eur: num(sin.coste, 2), sin_aire: num(sin.aire, 1), sin_luz: num(sin.luz, 1),
    con_min: minutos(con.segundos), con_g: num(con.gramos, 2), con_eur: num(con.coste, 2), con_aire: num(con.aire, 1), con_luz: num(con.luz, 1),
    mas_g: num(con.gramos - sin.gramos, 2),
    mas_t: `${Math.floor(extra / 60)} min ${extra % 60} s`,
    mas_eur: num(con.coste - sin.coste, 2),
    largo: d.pieza.dimensiones_mm.largo,
    alto: d.pieza.dimensiones_mm.alto,
    volumen: num(d.pieza.volumen_cm3, 2),
    kg: d.pieza.carga_objetivo_kg,
    newtons: num(d.pieza.carga_objetivo_n, 0),
    mpa: num(d.tension.tension, 2),
    mpa_max: d.tension.resistencia,
    mpa_malla: num(malla.readFloatLE(4), 2),
    vertices: num(malla.readUInt32LE(0), 0),
    margen: num(d.tension.resistencia / d.tension.tension, 2),
    mueve: num(d.tension.desplazamiento, 4),
    mueve2: num(d.tension.desplazamiento, 2),
    margen_kg: num((100 * d.pieza.carga_objetivo_kg) / Math.floor(kgLimite), 3).replace(',', '.'),
    skill: esc(nombreSkill),
    critico: ['x', 'y', 'z'].map((e, i) => `${e} ${num(d.tension.punto_critico[i], 2)}`).join('&ensp;'),
    kg_limite: num(kgLimite, 1),
    kg_tope: Math.floor(kgLimite),
    vertice_crudo: vertice.mpa,
    mpa_vertice: num(vertice.mpa, 2),
    vertice_mm: num(vertice.mm, 2),
    rot_pasos: d.rotura.curva.length,
    rot_inicio: num(d.rotura.inicio_n, 0),
    rot_pico: num(d.rotura.pico_n, 1),
    rot_kg: num(d.rotura.pico_n / 9.81, 0),
    n_ops: ops.length,
    n_lista: lista.length,
    n_revisar: revisar.length,
    op1_g: num(ops[0].gramos, 2), op1_s: num(ops[0].seguridad, 2),
    op2_g: num(ops[1].gramos, 2), op2_s: num(ops[1].seguridad, 2),
    op2_min: num((ops[1].segundos - ops[0].segundos) / 60, 0),
    n_mcp: d.mcp.total,
    n_imp: d.impresoras.length,
    n_val: val.total,
    n_ok: val.superadas,
    fecha_val: esc(val.fecha),
    n_rot: roturas.length,
    rot_min: num(Math.min(...difRot), 1),
    rot_max: num(Math.max(...difRot), 1),
    calculix: esc(val.motores.CalculiX),
    akantu: esc(val.motores.Akantu),
    motores: Object.entries(val.motores).map(([k, v]) => `${esc(k)} ${esc(v)}`.replace('fTetWild pytetwild', 'fTetWild, pytetwild')).join(' · '),
    huella: esc(val.huella),
  };

  const tr = (clase, celdas, attrs = '') => `<tr${clase ? ` class="${clase}"` : ''}${attrs}>${celdas.join('')}</tr>`;
  const td = (v, clase = '', attrs = '') => `<td${clase ? ` class="${clase}"` : ''}${attrs}>${v}</td>`;

  const bloques = {
    scad: codigoScad(d.pieza.scad),

    // Lo que necesita la demo antes de pedir ningún archivo.
    demo: JSON.stringify({
      dimensiones: d.pieza.dimensiones_mm,
      tension: d.tension,
      kg: d.pieza.carga_objetivo_kg,
      newtons: d.pieza.carga_objetivo_n,
      kgTope: Math.floor(kgLimite),
      capa,
      masGramos: Number((con.gramos - sin.gramos).toFixed(2)),
      opciones: ops,
    }).replace(/</g, '\\u003c'),

    muestras: BANDAS_FEA.map(c => `<i style="background:${c}"></i>`).join(''),

    bandas: BANDAS_FEA.map((c, i) => `<span data-banda="${i}"><i style="background:${c}"></i>${num(limites(d.tension.resistencia)[i], i && i < 5 ? 1 : 0)}</span>`).join(''),

    laminados: ops.map(o => tr('', [
      `<th scope="row" class="n"><button type="button" class="num" data-id="${o.id}" aria-label="Ver la opción ${o.id} en el gráfico">${o.id}</button></th>`,
      td(esc(o.nombre)),
      td(o.material),
      td(esc(o.arriba).replace('-', '−')),
      td(num(o.capa, 2), 'n'),
      td(o.paredes, 'n'),
      td(minutos(o.segundos), 'n'),
      td(num(o.gramos, 2), 'n'),
      td(num(o.coste, 2), 'n'),
      td(num(o.seguridad, 2), 'n'),
      td(o.veredicto === 'lista' ? 'Lista' : 'Revisar'),
    ], ` data-id="${o.id}"`)).join('\n'),

    skill_antes: skill.antes,
    skill_defectos: skill.defectos,
    skill_despues: skill.despues,

    mcp: d.mcp.herramientas.map(h => {
      const orden = [...h.required, ...h.properties.filter(p => !h.required.includes(p))];
      const par = orden.map(p => (h.required.includes(p) ? `<strong>${esc(p)}</strong>` : esc(p))).join(', ') || 'sin parámetros';
      return tr('', [`<th scope="row">${esc(h.name)}</th>`, td(par), td(esc(h.description))]);
    }).join('\n'),

    pruebas: (() => {
      const cifra = (p, v) => {
        const u = p.unidad ? ` ${esc(p.unidad)}` : '';
        const dec = Math.abs(v) >= 1000 ? 1 : Math.abs(v) >= 10 ? 2 : 4;
        return `${num(v, Math.min(dec, (String(v).split('.')[1] || '').length))}${u}`;
      };
      let grupo = '';
      return val.pruebas.map(p => {
        const cab = p.grupo === grupo ? '' : `<tr class="grupo"><th scope="rowgroup" colspan="7">${esc(p.grupo)}</th></tr>\n`;
        grupo = p.grupo;
        const dif = p.diferencia === 0 ? '0' : num(p.diferencia, Math.abs(p.diferencia) < 0.01 ? 5 : 2).replace('-', '−');
        return cab + tr('', [
          `<th scope="row">${esc(p.nombre)}</th>`,
          td(cifra(p, p.valor), 'n', ' data-t="valor"'),
          td(cifra(p, p.esperado), 'n', ' data-t="esperado"'),
          td(esc(p.contra), '', ' data-t="referencia"'),
          td(`${dif} %`, 'n', ' data-t="desviación"'),
          td(`${num(p.tope, p.tope < 1 ? 3 : 0).replace(/(,\d*?)0+$/, '$1')} %`, 'n', ' data-t="tolerancia"'),
          td(p.ok ? 'Dentro' : 'Fuera', '', ' data-t="resultado"'),
        ]);
      }).join('\n');
    })(),
  };

  return html
    .replace(/<!--tabla:(\w+)-->/g, (_, k) => {
      if (!(k in bloques)) throw new Error(`Falta el bloque «${k}»`);
      return bloques[k];
    })
    .replace(/\{\{(\w+)\}\}/g, (_, k) => {
      if (valores[k] === undefined) throw new Error(`Falta el valor «${k}»`);
      return valores[k];
    });
}
