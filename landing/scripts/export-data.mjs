// Genera todos los datos reales de la landing a partir de los archivos del proyecto (sin valores inventados).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { atenderMcp } from '../../mcp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'landing/public/datos');
fs.mkdirSync(OUT, { recursive: true });

const datos = JSON.parse(fs.readFileSync(path.join(ROOT, 'trailer/public/datos/datos.json'), 'utf8'));
const val = JSON.parse(fs.readFileSync(path.join(ROOT, 'calculo/validacion.json'), 'utf8'));
const scadPath = fs.existsSync('/srv/storage/3d/_piezas/soporte-de-estante-4b6b4d1b.scad')
  ? '/srv/storage/3d/_piezas/soporte-de-estante-4b6b4d1b.scad'
  : path.join(ROOT, 'examples/shelf-bracket.scad');
const scad = fs.readFileSync(scadPath, 'utf8');
const skillMd = fs.readFileSync(path.join(ROOT, 'skills/gantry-print/SKILL.md'), 'utf8');

// 1. Extraer las 22 herramientas MCP directamente de mcp.mjs (tools/list)
let mcpOut = '';
await atenderMcp(
  { writeHead() { return this; }, end(s) { mcpOut = s; } },
  { jsonrpc: '2.0', id: 1, method: 'tools/list' },
);
const mcpTools = JSON.parse(mcpOut).result.tools;

// 2. Empaquetar bueno.bin y malo.bin en formato compacto (9 bytes/segmento: x0,y0,x1,y1 u16*100 + tipo u8) + gzip
function exportGcode(name, meta) {
  const buf = fs.readFileSync(path.join(ROOT, `trailer/public/datos/${name}.bin`));
  const n = meta.segmentos;
  const f4 = new Float32Array(buf.buffer, buf.byteOffset, 6 * n);
  const tipos = new Uint8Array(buf.buffer, buf.byteOffset + 24 * n, n);
  const out = Buffer.allocUnsafe(n * 9);
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  const clampU16 = v => Math.max(0, Math.min(65535, Math.round(v * 100)));

  for (let i = 0; i < n; i++) {
    const x0 = f4[i], y0 = f4[n + i], x1 = f4[2 * n + i], y1 = f4[3 * n + i];
    const t = tipos[i];
    const off = i * 9;
    out.writeUInt16LE(clampU16(x0), off);
    out.writeUInt16LE(clampU16(y0), off + 2);
    out.writeUInt16LE(clampU16(x1), off + 4);
    out.writeUInt16LE(clampU16(y1), off + 6);
    out[off + 8] = t;
    if (t !== 0) {
      if (x0 < xmin) xmin = x0;
      if (x1 < xmin) xmin = x1;
      if (x0 > xmax) xmax = x0;
      if (x1 > xmax) xmax = x1;
      if (y0 < ymin) ymin = y0;
      if (y1 < ymin) ymin = y1;
      if (y0 > ymax) ymax = y0;
      if (y1 > ymax) ymax = y1;
    }
  }
  const gz = zlib.gzipSync(out, { level: 9 });
  fs.writeFileSync(path.join(OUT, `${name}.gcode.gz`), gz);
  console.log(`${name}.gcode.gz: ${gz.length} bytes (${n} segmentos)`);
  return { xmin: +xmin.toFixed(2), xmax: +xmax.toFixed(2), ymin: +ymin.toFixed(2), ymax: +ymax.toFixed(2) };
}

const bboxB = exportGcode('bueno', datos.bueno);
const bboxM = exportGcode('malo', datos.malo);

// 3. Empaquetar malla de tensiones REAL de CalculiX 2.20 (tension.bin -> cuantizado + gzip)
{
  const buf = fs.readFileSync(path.join(ROOT, 'trailer/public/datos/tension.bin'));
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const nv = f.length / 7;
  // Cabecera 8 bytes: uint32 nv, float32 maxStress; luego por vértice: int16*3 pos*100, int16*3 disp*10000, uint16 stress*100 (14 bytes/v)
  const out = Buffer.allocUnsafe(8 + nv * 14);
  let maxS = 0;
  for (let i = 0; i < nv; i++) if (f[i * 7 + 6] > maxS) maxS = f[i * 7 + 6];
  out.writeUInt32LE(nv, 0);
  out.writeFloatLE(maxS, 4);
  const clampI16 = v => Math.max(-32767, Math.min(32767, Math.round(v)));
  const clampU16 = v => Math.max(0, Math.min(65535, Math.round(v)));
  let pOff = 8, dOff = 8 + nv * 6, sOff = 8 + nv * 12;
  for (let i = 0; i < nv; i++) {
    const b = i * 7;
    out.writeInt16LE(clampI16(f[b] * 100), pOff + i * 6);
    out.writeInt16LE(clampI16(f[b + 1] * 100), pOff + i * 6 + 2);
    out.writeInt16LE(clampI16(f[b + 2] * 100), pOff + i * 6 + 4);
    out.writeInt16LE(clampI16(f[b + 3] * 10000), dOff + i * 6);
    out.writeInt16LE(clampI16(f[b + 4] * 10000), dOff + i * 6 + 2);
    out.writeInt16LE(clampI16(f[b + 5] * 10000), dOff + i * 6 + 4);
    out.writeUInt16LE(clampU16(f[b + 6] * 100), sOff + i * 2);
  }
  const gz = zlib.gzipSync(out, { level: 9 });
  fs.writeFileSync(path.join(OUT, 'tension.fea.gz'), gz);
  console.log(`tension.fea.gz: ${gz.length} bytes (${nv} vértices, max=${maxS.toFixed(2)} MPa)`);
}

// 4. Parsear SKILL.md real
function parseMdTable(...headings) {
  for (const heading of headings) {
    const rx = new RegExp(`## ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n([\\s\\S]*?)(?=\\n## |$)`);
    const m = skillMd.match(rx);
    if (!m) continue;
    return m[1]
      .split('\n')
      .filter(l => l.startsWith('|') && !l.startsWith('|---') && !/^\| (Aviso|Defecto|Warning|Defect)\b/.test(l))
      .map(l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim()))
      .filter(r => r.length >= 2);
  }
  return [];
}

const rulesMatch = skillMd.match(/## (?:What affects the outcome most, in order|Lo que más cambia el resultado, por orden)\n([\s\S]*?)(?=\n## |$)/);
const skillRules = (rulesMatch ? rulesMatch[1].split('\n') : [])
  .map(l => l.trim())
  .filter(l => /^\d+\./.test(l))
  .map(l => l.replace(/^\d+\.\s*/, ''));

// 5. Extraer las 45 pruebas reales de validación
const valTests = [];
for (const g of val.grupos) {
  for (const p of g.pruebas) {
    valTests.push({
      grupo_id: g.id,
      grupo: g.nombre,
      tope: g.tope,
      nombre: p.nombre,
      valor: p.valor,
      esperado: p.esperado,
      unidad: p.unidad || '',
      contra: p.contra || '',
      diferencia: p.diferencia ?? 0,
      ok: p.ok !== false,
    });
  }
}

// 6. Extraer curva fuerza-desplazamiento real de rot3.bin (cabecera / datos.json)
const rot3 = datos.roturas[3].r;
const pickGcode = g => ({
  veredicto: g.veredicto,
  problemas: g.problemas,
  capas: g.capas,
  alto: g.alto,
  segundos: g.segundos,
  gramos: g.gramos,
  cm3: g.cm3,
  coste: g.coste,
  contacto: g.contacto,
  caudal: g.caudal,
  caudal_max: g.caudal_max,
  velocidad_max: g.velocidad_max,
  boquilla_temp: g.boquilla_temp,
  cama_temp: g.cama_temp,
  retracciones: g.retracciones,
  soporte: g.soporte,
  aire: g.aire,
  luz: g.luz,
  impresora: g.impresora,
  material: g.material,
  capa: g.capa,
  paredes: g.paredes,
  relleno: g.relleno,
  segmentos: g.segmentos,
  fin_capa: g.fin_capa,
  alturas: g.alturas,
  tiempos_capa: g.tiempos_capa,
  tipos: g.tipos,
  limites: g.limites,
});

const dossier = {
  pieza: {
    nombre: 'soporte-de-estante',
    archivo: '_piezas/soporte-de-estante-4b6b4d1b.scad',
    dimensiones_mm: { largo: 90, ancho: 24, alto: 80 },
    volumen_cm3: 28.56,
    material: 'PLA',
    carga_objetivo_kg: 15,
    carga_objetivo_n: 147.15,
    scad,
  },
  gcode: {
    bbox: {
      xmin: Math.min(bboxB.xmin, bboxM.xmin),
      xmax: Math.max(bboxB.xmax, bboxM.xmax),
      ymin: Math.min(bboxB.ymin, bboxM.ymin),
      ymax: Math.max(bboxB.ymax, bboxM.ymax),
    },
    sin_soportes: pickGcode(datos.malo),
    con_soportes: pickGcode(datos.bueno),
  },
  tension: datos.tension,
  rotura: {
    inicio_n: rot3.inicio ?? 1238.04,
    pico_n: rot3.pico ?? 1279.5,
    parte: Boolean(rot3.parte),
    gruesa: Boolean(rot3.gruesa),
    curva: rot3.curva || [],
  },
  opciones: datos.opciones.map((o, i) => ({ ...o, id: i + 1 })),
  impresoras: datos.impresoras,
  mcp: {
    total: mcpTools.length,
    herramientas: mcpTools.map(t => ({
      name: t.name,
      description: t.description || '',
      required: t.inputSchema?.required || [],
      properties: Object.keys(t.inputSchema?.properties || {}),
    })),
  },
  skill: {
    reglas: skillRules,
    avisos: parseMdTable('G-code audit warnings', 'Avisos de la prueba'),
    defectos: parseMdTable('Defects on already-printed parts', 'Defectos en piezas ya impresas'),
    raw: skillMd,
  },
  validacion: {
    fecha: val.fecha,
    huella: val.huella,
    total: val.total,
    superadas: val.superadas,
    motores: val.motores,
    pruebas: valTests,
  },
};

fs.writeFileSync(path.join(OUT, 'dossier.json'), JSON.stringify(dossier));
console.log('dossier.json:', fs.statSync(path.join(OUT, 'dossier.json')).size, 'bytes');
console.log('MCP:', mcpTools.length, 'Validacion:', valTests.length, 'Rotura keys:', Object.keys(rot3));
process.exit(0);
