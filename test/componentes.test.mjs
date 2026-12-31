import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'gantry-components-'));
after(() => rm(dir, { recursive: true, force: true }));
process.env.MODELOS = process.env.SIMULACIONES = dir;
process.env.PIEZAS = join(dir, '_piezas');
const { cargarCatalogo, buscarComponentes, obtenerComponente, especificacionTornillo, descargarComponenteLcsc, resolverEnsamblaje } = await import('../componentes.mjs');
const { run } = await import('../engineering.mjs');
const { catalogo } = await import('../catalogo.mjs');
const vuelos = await import('../vuelos.mjs');
const real = new URL('../componentes/catalogo.json', import.meta.url);

const metrics = {};
for (const [n, close, normal, tap] of [[2, 2.2, 2.4, 1.6], [2.5, 2.7, 2.9, 2.05], [3, 3.2, 3.4, 2.5], [4, 4.3, 4.5, 3.3], [5, 5.3, 5.5, 4.2]]) {
  metrics['M' + n] = { nominal_mm: n, clearance_close_mm: close, clearance_normal_mm: normal, tap_drill_mm: tap,
    shcs_head_d_mm: 2*n, shcs_head_h_mm: n, bhcs_head_d_mm: 2*n, bhcs_head_h_mm: n/2,
    csk_head_d_mm: 2*n, csk_head_h_mm: n/2, head_mass_g: 0.3, shank_mass_g_per_mm: 0.05,
    nut_mass_g: 0.4, nut_af_mm: 2*n, nut_h_mm: 2, washer_mass_g: 0.1, washer_od_mm: 2*n, washer_h_mm: 0.5,
    insert_od_mm: n+1, insert_hole_mm: n+0.8, insert_len_mm: 5, insert_mass_g: 0.6 };
}
const materials = { steel: { density_factor: 1 }, brass: { density_factor: 1.1 }, nylon: { density_factor: 0.15 }, titanium: { density_factor: 0.58 } };
const at = [0, 0, 0];
const components = [
  ['sg90', 'servo', 9], ['a2212-1000kv', 'motor_rc', 50], ['esc-30a-hobbywing', 'esc', 20],
  ['lipo-3s-1300mah', 'battery', 100], ['rx-elrs-ep1', 'receiver', 2], ['unknown-kv', 'motor_rc', 30],
].map(([id, category, mass_g]) => ({ id, name: id.toUpperCase(), category, mass_g, size_mm: [10, 20, 30],
  cg_mm: id === 'sg90' ? [1, 0, 2] : at, tags: id === 'sg90' ? ['Micro'] : [],
  mounting: { fastener: 'M2', holes: [[-5, 0, 0], [5, 0, 0]] }, keepouts: [{ name: 'shaft' }],
  specs: id === 'a2212-1000kv' ? { static_thrust_n: 8, pitch_speed_m_s: 20 } : {},
  source: { verified: id !== 'unknown-kv' } }));
const fixture = join(dir, 'fixture.json');
await writeFile(fixture, JSON.stringify({ components, fasteners: { metrics, materials } }));
cargarCatalogo(fixture);

test('Metric holes, heads, length, material and quantity', () => {
  for (const [metric, d] of Object.entries(metrics)) {
    const s = especificacionTornillo({ metric, type: 'shcs', length_mm: 12, quantity: 4 });
    for (const key of ['clearance_close_mm', 'clearance_normal_mm', 'tap_drill_mm', 'insert_hole_mm']) assert.equal(s[key], d[key]);
    assert.equal(s.head_d_mm, d.shcs_head_d_mm);
    assert.equal(s.head_h_mm, d.shcs_head_h_mm);
    assert.equal(s.mass_g, 0.3 + 12*0.05);
    assert.equal(s.total_mass_g, s.mass_g*4);
    assert.equal(especificacionTornillo({ metric, length_mm: 12, material: 'nylon' }).mass_g, s.mass_g*0.15);
    assert.deepEqual(s.source, { kind: 'iso_standard', verified: true });
  }
  assert.equal(especificacionTornillo('M3x12').length_mm, 12);
  assert.equal(especificacionTornillo('M2x8-bhcs').head_h_mm, 1);
  assert.equal(especificacionTornillo('M3-nut').mass_g, 0.4);
  assert.equal(especificacionTornillo('M3-insert').mass_g, 0.6);
  assert.equal(especificacionTornillo('M3x10-standoff').mass_g, 2);
  for (const input of ['M7x10', 'M3x0', 'M3-nope', { metric: 'M2', quantity: -1 }, { metric: 'M3', material: 'wood' }])
    assert.throws(() => especificacionTornillo(input));
});

test('Search by tag and category, retrieve geometry and MCP snippets', async () => {
  const [servo] = buscarComponentes({ query: 'MICRO', category: 'SERVO' });
  assert.equal(servo.id, 'sg90');
  assert.equal(servo.mounting.fastener, 'M2');
  assert.equal(buscarComponentes({ query: 'M3x12' })[0].mass_g, especificacionTornillo('M3x12').mass_g);
  const c = obtenerComponente('SG90');
  assert.equal(c.mounting.holes.length, 2);
  assert.equal(c.keepouts[0].name, 'shaft');
  assert.match(c.openscad_snippet, /use <gantry_vitamins.scad>/);
  assert.match(c.openscad_snippet, /gantry_mount_holes\("sg90"/);
  assert.match(c.openscad_snippet, /cutout=true, keepout=true/);
  const result = await run('get_component', { metric: 'M3', type: 'insert' });
  assert.match(JSON.parse(result.content[0].text).openscad_snippet, /gantry_fastener/);
  assert.throws(() => obtenerComponente('missing'));
});

test('RC assembly groups the BOM while retaining separate mass locations and local CG', () => {
  const r = resolverEnsamblaje({ components: [
    { id: 'a2212-1000kv', at }, { id: 'esc-30a-hobbywing', at: [10, 0, 0] },
    { id: 'lipo-3s-1300mah', at: [50, 0, 0] }, { id: 'rx-elrs-ep1', at: [100, 0, 0] },
    { id: 'sg90', at: [80, -10, 0] }, { id: 'sg90', at: [80, 10, 0] },
    { id: 'M3x12', at, quantity: 4 }], extra_masses: [{ name: 'wing', mass_g: 10, at: [40, 0, 0] }] });
  assert.equal(r.total_mass_g, 203.6);
  assert.deepEqual(r.cg_mm, [(200 + 5000 + 200 + 81*18 + 400)/203.6, 0, 36/203.6]);
  assert.deepEqual(r.masses[4].at, [81, -10, 2]);
  assert.equal(r.bom.find(b => b.id === 'sg90').quantity, 2);
  assert.equal(r.bom.find(b => b.id === 'M3x12').quantity, 4);
  assert.deepEqual(r.motor, { at, direction: [-1, 0, 0], static_thrust_n: 8, pitch_speed_m_s: 20, source_component: 'a2212-1000kv' });
  assert.deepEqual(r.warnings, []);
  const unknown = resolverEnsamblaje({ components: [{ id: 'unknown-kv', at }] });
  assert.deepEqual(unknown.warnings.map(w => w.code), ['unverified_mass', 'missing_motor_specs']);
  assert.throws(() => resolverEnsamblaje({ components: [{ id: 'sg90', at: [0] }] }));
});

test('EasyEDA footprint, sanitized OBJ, visible library path, cache and measured override', async () => {
  const urls = [];
  const fetchImpl = async url => {
    urls.push(url);
    if (urls.length === 1) return Response.json({ success: true, result: { title: 'Board', lcsc: { url: 'sheet.pdf' },
      packageDetail: { title: 'DIP', dataStr: { shape: ['SVGNODE~{"attrs":{"uuid":"abc-123"}}'] } } } });
    return new Response('newmtl paint\nmtllib bad.mtl\nusemtl paint\nv -2 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 5\nvn 1 0 0\nf 1//1 2//1 3//1\nf -1 -2 -3\n');
  };
  const r = await descargarComponenteLcsc({ lcsc_id: 'c2040', fetchImpl });
  assert.deepEqual(r.size_mm, [4, 3, 5]);
  assert.equal(r.mass_g, null);
  assert.equal(r.mass_verified, false);
  assert.match(r.warnings[0], /Measure or check the datasheet/);
  assert.doesNotMatch(await readFile(join(dir, r.ruta), 'utf8'), /mtl|\/\//);
  assert.deepEqual((await catalogo(dir)).piezas.map(p => p.ruta), [r.ruta]);
  assert.deepEqual(await descargarComponenteLcsc({ lcsc_id: 'C2040', fetchImpl }), r);
  assert.deepEqual(urls, ['https://easyeda.com/api/products/C2040/components?version=6.4.19.5', 'https://modules.easyeda.com/3dmodel/abc-123']);
  const missing = resolverEnsamblaje({ components: [{ id: 'C2040', at }] });
  assert.equal(missing.warnings[0].code, 'unverified_mass');
  assert.equal(missing.total_mass_g, null);
  assert.equal(missing.cg_mm, null);
  const measured = resolverEnsamblaje({ components: [{ id: 'C2040', at, quantity: 2, mass_g: 3 }] });
  assert.equal(measured.total_mass_g, 6);
  assert.deepEqual(measured.masses[0].size, r.size_mm);
  assert.deepEqual(measured.warnings, []);
  await assert.rejects(descargarComponenteLcsc({ lcsc_id: '../C1', fetchImpl }), /LCSC/);
  await assert.rejects(descargarComponenteLcsc({ lcsc_id: 'C1', fetchImpl: async () => new Response('', { status: 404 }) }), /HTTP 404/);
});

test('Flight expands components once, merges masses, preserves warnings and explicit motor', async () => {
  await vuelos.iniciar();
  process.env.PYTHON = join(dir, 'worker');
  await writeFile(process.env.PYTHON, `#!/usr/bin/env node
let data = '';
process.stdin.on('data', chunk => data += chunk).on('end', () => {
  const { aircraft } = JSON.parse(data);
  console.log(JSON.stringify({ aircraft, mass: { mass_g: aircraft.masses.reduce((s,m) => s+m.mass_g,0) }, stability: {}, warnings: [] }));
});`, { mode: 0o755 });
  const avion = { surfaces: [], components: [{ id: 'a2212-1000kv', at, direction: [0, 1, 0] }, { id: 'unknown-kv', at }] };
  const v = await vuelos.crear({ avion });
  assert.equal(v.aero.mass.mass_g, 80);
  assert.deepEqual(v.aero.aircraft.motor.direction, [0, 1, 0]);
  assert.equal(v.aero.warnings[0].code, 'unverified_mass');
  assert.deepEqual((await vuelos.crear({ desde: v.id })).aero, v.aero);
  const motor = { at, static_thrust_n: 12, pitch_speed_m_s: 15 };
  const mixed = await vuelos.crear({ avion: { ...avion, motor, masses: [{ at, mass_g: 15 }] } });
  assert.equal(mixed.aero.mass.mass_g, 95);
  assert.deepEqual(mixed.avion.motor, motor);
  await assert.rejects(vuelos.crear({ avion: { surfaces: [] } }), /masses/);
});

test('Production catalog IDs and metrics resolve when installed', { skip: !existsSync(real) }, () => {
  const data = cargarCatalogo(real);
  assert.ok(data.components.length);
  for (const c of data.components) assert.equal(obtenerComponente(c.id).id, c.id);
  for (const metric of Object.keys(metrics)) assert.ok(especificacionTornillo(metric + 'x12').mass_g > 0);
});
