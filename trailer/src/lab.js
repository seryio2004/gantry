// Gantry Lab trailer: music, picture and text, no voice. pintar(t) draws any instant. Data: scripts/datos-lab.py. Cues are shared with scripts/musica-lab.py.
import * as THREE from 'three';
import { INK, PAPEL, NARANJA, ROJO, AMARILLO, tinta, crearImprenta, entintarCordones } from './tinta.js';
import { leerCapas, crearCordones } from '../../src/gcode3d.js';
const W = 1920, H = 1080, TOTAL = 48, lienzo = document.getElementById('c'), g = lienzo.getContext('2d'), imp = crearImprenta(W, H, +(new URLSearchParams(location.search).get('s') || 1.5)), D = {};
const lim = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mez = (a, b, u) => a + (b - a) * u, sale = u => 1 - (1 - lim(u)) ** 4, suave = u => { u = lim(u); return u * u * (3 - 2 * u); }, es = (v, d = 1) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const F = { b: t => `${t}px Bruta`, m: t => `500 ${t}px Mono`, M: t => `800 ${t}px Mono` };
function txt(s, x, y, { f = F.M(28), c = INK, a = 'left', trazo = 0 } = {}) { g.font = f; g.textAlign = a; g.textBaseline = 'alphabetic'; if (trazo) { g.strokeStyle = c; g.lineWidth = trazo; g.lineJoin = 'miter'; g.miterLimit = 2; g.strokeText(s, x, y); } else { g.fillStyle = c; g.fillText(s, x, y); } return g.measureText(s).width; }
const ancho = (s, f) => { g.font = f; return g.measureText(s).width; }, ajusta = (s, w) => w / ancho(s, F.b(100)) * 100;
const rec = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, lin = (x0, y0, x1, y1, c = INK, w = 3, dash = []) => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); };
function etiqueta(s, x, y, { fondo = INK, c = PAPEL, t = 34, p = 16, a = 'left' } = {}) { const w = ancho(s, F.M(t)) + p * 2, x0 = a === 'right' ? x - w : a === 'center' ? x - w / 2 : x; rec(x0, y, w, t + p * 1.5, fondo); txt(s, x0 + p, y + t + p * .45, { f: F.M(t), c }); return w; }
/** Text rising from behind a cut. */
function corte(s, x, y, t, u, o = {}) { if (u <= 0) return; g.save(); g.beginPath(); g.rect(0, y - t * .9, W, t * 1.12); g.clip(); txt(s, x, y + (1 - sale(u)) * t * 1.15, { ...o, f: F.b(t) }); g.restore(); }
function banda(s, y, u, { fondo = INK, c = PAPEL, t = 84, a = 'left' } = {}) { if (u <= 0) return; const w = ancho(s, F.b(t)) + 116, h = t * 1.36, d = (1 - sale(u)) * (w + 20); const x = a === 'left' ? -d : W - w + d; rec(x, y, w, h, fondo); txt(s, x + 58, y + h * .5 + t * .36, { f: F.b(t), c }); }
function papel(c = PAPEL, linea = 'rgba(12,11,10,.10)') { rec(0, 0, W, H, c); g.strokeStyle = linea; g.lineWidth = 1.5; g.beginPath(); for (let x = 60; x < W; x += 60) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = 60; y < H; y += 60) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke(); }
function marco(t, titulo, c = INK, f = PAPEL) { rec(0, 0, W, 54, c); txt('GANTRY LAB', 36, 38, { f: F.M(26), c: f }); txt(titulo, 270, 38, { f: F.m(24), c: f }); const s = Math.floor(t + 1e-6), q = Math.floor((t - s) * 60 + .01); txt(`T+00:${String(s).padStart(2, '0')}.${String(Math.max(0, q)).padStart(2, '0')}`, W - 36, 38, { f: F.M(26), c: f, a: 'right' }); for (const x of [36, W - 36]) { lin(x - 14, H - 36, x + 14, H - 36, c, 2); lin(x, H - 50, x, H - 22, c, 2); } }

const cam = new THREE.PerspectiveCamera(26, W / H, 1, 6000), esc = new THREE.Scene(); cam.up.set(0, 0, 1); let puestos = [];
function mira([x, y, z], az, el, d, { dx = 0, dy = 0 } = {}) { cam.setViewOffset(W, H, -dx, -dy, W, H); const a = az * Math.PI / 180, b = el * Math.PI / 180; cam.position.set(x + Math.cos(a) * Math.cos(b) * d, y + Math.sin(a) * Math.cos(b) * d, z + Math.sin(b) * d); cam.lookAt(x, y, z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
const pant = p => { const v = new THREE.Vector3(...p).project(cam); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
function sello(m, linea = INK) { for (const x of puestos) esc.remove(x); puestos = m; esc.add(...m); imp.u.linea.value.set(linea); g.drawImage(imp.pintar(esc, cam), 0, 0, W, H); }

const ceros = m => m.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3), 3));
const listo = (async () => {
  await Promise.all(['100px Bruta', '500 30px Mono', '800 30px Mono'].map(f => document.fonts.load(f, 'Aá×')));
  const bin = async u => { const r = await fetch(`/datos/lab/${u}`); if (!r.ok) throw new Error(u); return r.arrayBuffer(); }; Object.assign(D, await (await fetch('/datos/lab/lab.json')).json());
  for (const v of D.vigas) { // CalculiX surface: position, displacement, stress
    const f = new Float32Array(await bin(`viga${v.h}.bin`)), n = f.length / 7, q = new THREE.BufferGeometry(), P = new Float32Array(n * 3), C = new Float32Array(n * 3); q.setAttribute('position', new THREE.BufferAttribute(P, 3)); q.setAttribute('color', new THREE.BufferAttribute(C, 3));
    v.m = new THREE.Mesh(q, tinta({ bandas: true })); v.m.frustumCulled = false; v.liso = tinta({ color: PAPEL }); v.gana = tinta({ color: NARANJA }); v.bandas = v.m.material;
    v.poner = (k, am, tope) => { for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) P[i * 3 + j] = f[i * 7 + j] + f[i * 7 + 3 + j] * am * k; C[i * 3] = Math.min(.999, Math.abs(f[i * 7 + 6] * k) / tope); } q.attributes.position.needsUpdate = q.attributes.color.needsUpdate = true; return v.m; };
  }
  D.cajas = D.dinamica.cuerpos.map((b, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...b.size), tinta({ color: b.id === 'brazo' ? NARANJA : b.id === 'mesa' ? '#d9d2c1' : i % 2 ? PAPEL : '#4a4640' })); m.userData.id = b.id; ceros(m); return m; });
  { const m = tinta({ color: INK }); D.eje = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 44, 24), m); D.eje.position.set(-14, 0, 148); ceros(D.eje); }
  { const d = leerCapas(await bin('capas.bin'), D.laminado.prueba.segmentos); D.capas = entintarCordones(crearCordones(d, { colores: ['#000000', PAPEL, '#a39c8d', NARANJA, '#6d675c', PAPEL, AMARILLO, '#777777', '#555555', PAPEL, '#777777'] })); }
  // The measured test image, exactly as sent to measure_print.
  D.foto_c = document.createElement('canvas'); D.foto_c.width = 800; D.foto_c.height = 500; const h = D.foto_c.getContext('2d'); h.fillStyle = '#fff'; h.fillRect(0, 0, 800, 500); h.fillStyle = INK; h.fillRect(100, 80, 200, 100); h.fillRect(100, 290, 96, 140);
})();

const V4 = () => D.vigas[0], MESAZ = [30, 5, 0];
function aguanta(v) { // 0–4, the load lands at 2
  papel(); const t = v < 2 ? v / 2 : v - 1, k = t < 1 ? 0 : 1 - Math.exp(-(t - 1) * 9) * Math.cos((t - 1) * 26), s = ajusta('AGUANTA', 1800);
  corte('AGUANTA', 60, 430, s, v / .7); mira([30, 5, -2], -62 + v * 1.5, 20, 135, { dy: 130, dx: 60 }); sello([V4().poner(k, 6, 10.02)]);
  const [x, y] = pant([60, 5, 4 - 2.2 * 6 * k]), b = t < 1 ? mez(-420, 0, lim(t) ** 4) : 0; lin(x, y - 190 + b, x, y - 34 + b, NARANJA, 18); g.fillStyle = NARANJA; g.beginPath(); g.moveTo(x - 32, y - 44 + b); g.lineTo(x + 32, y - 44 + b); g.lineTo(x, y - 4 + b); g.fill(); etiqueta('5 N', x + 34, y - 190 + b);
  if (v >= 2.75) banda('UNA VEZ.', 860, (v - 2.75) / .5, { fondo: NARANJA, c: INK }); marco(v, 'VIGA DE PLA · CALCULIX · DEFORMACIÓN ×6');
}
const FASE = u => u + .35 * u * u, FIN = 5.585; // visible cycles: 1 to 5 per second, 16.5 in all, then held at 10,000
function fatiga(t) { // 4–10
  const u = Math.min(FIN, t - 4), f = FASE(u); papel(INK, 'rgba(236,231,219,.08)'); const n = Math.round(10000 * (f / FASE(FIN)) ** 2), k = .5 - .5 * Math.cos(f * 2 * Math.PI), s = es(n, 0), tam = ajusta('10.000', 1800);
  txt(s, 60, 960, { f: F.b(tam), c: mezcla(NARANJA, ROJO, u / FIN) }); mira([30, 5, -2], -56 + u * 2.5, 20, 135, { dy: -150, dx: 330 }); sello([V4().poner(k, 6, 10.02)], PAPEL);
  corte('¿Y DIEZ MIL?', 58, 180, 100, u / .7, { c: PAPEL });
  const dano = D.fatiga.damage * n / 10000, x = 60, y = 994, w = 1100; rec(x, y, w, 40, '#3a3733'); rec(x, y, w * dano, 40, PAPEL); txt(`DAÑO ${es(dano * 100, 0)} %`, x + w + 26, y + 33, { f: F.M(36), c: PAPEL }); txt('CURVA S-N DE EJEMPLO', W - 60, y + 31, { f: F.m(26), c: '#b9b2a3', a: 'right' });
  marco(t, 'SIMULATE_FATIGUE · DAÑO ACUMULADO', PAPEL, INK);
}
const mezcla = (a, b, u) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), lim(u)).getHexString();
function ecos(t, s, tam, y0, fin) { g.save(); for (let i = -6; i <= 6; i++) if (i) { g.globalAlpha = .75; txt(s, 60, y0 + i * tam * .30 * sale(fin), { f: F.b(tam), c: INK, trazo: 2.5 }); } g.restore(); }
function titulo(t) { // 10–14
  const u = t - 10, s = ajusta('GANTRY LAB', 1800), z = 1 + .08 * (1 - sale(u / 1.2)); papel(NARANJA, 'rgba(12,11,10,.08)'); g.save(); g.translate(W / 2, H / 2); g.scale(z, z); g.translate(-W / 2, -H / 2); ecos(t, 'GANTRY LAB', s, 600, u / 2); rec(0, 600 - s * .80, W, s * .88, NARANJA); txt('GANTRY LAB', 60, 600, { f: F.b(s) }); g.restore();
  banda('CINCO ENSAYOS NUEVOS', 760, (u - 1) / .6, { a: 'right' }); marco(t, 'FATIGA · DINÁMICA · RELLENO · GEOMETRÍA · FOTO');
}
// Simulated time: the hammer hits the first domino on the beat (t = 16).
const GOLPE = .15, tsim = u => u < 2 ? GOLPE * u / 2 : u < 4.5 ? mez(GOLPE, .408, (u - 2) / 2.5) : .408 + (u - 4.5) * .16;
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function dinamica(t) { // 14–20
  const u = t - 14, s = tsim(u), f = D.dinamica.frames; let i = 0; while (i < f.length - 2 && f[i + 1].time_s <= s) i++; const a = f[i], b = f[i + 1], v = lim((s - a.time_s) / (b.time_s - a.time_s));
  for (const m of D.cajas) { const p = a.poses[m.userData.id], q = b.poses[m.userData.id]; m.position.set(...[0, 1, 2].map(k => mez(p[k], q[k], v))); m.quaternion.copy(qa.fromArray(p, 3)).slerp(qb.fromArray(q, 3), v); }
  papel(AMARILLO); const tam = ajusta('SUÉLTALO', 1800); if (u < 2) corte('SUÉLTALO', 60, 470, tam, u / .6); else { const n = D.cajas.filter(m => /^d/.test(m.userData.id) && new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion).z < .9976).length, q = `${n}/12`; txt(q, 60, 470, { f: F.b(tam) }); }
  const c = suave(u / 6), sac = u > 2 ? Math.exp(-(u - 2) * 8) * 8 * Math.sin((u - 2) * 70) : 0; mira([mez(75, 125, c), mez(30, 60, c), 25], mez(-72, -40, c), mez(18, 32, c), mez(720, 760, c), { dy: 150 + sac, dx: 60 }); sello([...D.cajas, D.eje]);
  const p = D.dinamica.peak_normal_n.find(x => x.pair.includes('brazo')).force; if (u > 2) etiqueta(`GOLPE ${es(p)} N`, 60, 950, { t: 44, fondo: NARANJA, c: INK }); if (u > 4.25) banda('GRAVEDAD. CHOQUES. BISAGRAS.', 90, (u - 4.25) / .5, { a: 'right', t: 62 });
  marco(t, 'SIMULATE_DYNAMICS · CUERPOS RÍGIDOS · CÁMARA LENTA');
}
function relleno(t) { // 20–26
  const u = t - 20, fc = D.laminado.prueba.fin_capa; papel(INK, 'rgba(236,231,219,.08)'); const total = fc.at(-1), corta = suave((u - 3) / 1), n = u < 3 ? total * lim(u / 2.7) ** 1.3 : mez(total, fc[13], corta);
  D.capas.hasta(Math.round(n)); mira([117.5, 118.5, 2], mez(-70, -48, u / 6), mez(24, 52, suave((u - 2.5) / 1.8)), mez(125, 150, suave((u - 2.5) / 1.8)), { dy: mez(90, 10, suave((u - 2.5) / 1.8)), dx: 330 * suave((u - 2.5) / 1.8) }); sello([D.capas.malla], INK);
  const s = ajusta('CADA LÍNEA', 1100); corte('CADA LÍNEA', 58, 210, s, u / .6, { c: PAPEL }); corte('CUENTA', 58, 210 + s * .95, s, (u - 1) / .6, { c: NARANJA });
  if (u < 3) { const k = fc.findIndex(x => x >= n) + 1; txt(`CAPA ${k}/30`, W - 60, 180, { f: F.b(66), c: PAPEL, a: 'right' }); } else { banda(`FLEXIÓN ${es(D.relleno.tip_mm, 2)} MM`, 850, (u - 3.5) / .5, { fondo: PAPEL, c: INK }); if (u > 4) etiqueta('ESTIMADO · 5 N A 50 MM · 15 % GYROID', W - 60, 890, { a: 'right', t: 30, fondo: NARANJA, c: INK }); }
  marco(t, 'SIMULATE_INFILL · G-CODE REAL', PAPEL, INK);
}
function geometria(t) { // 26–32
  const u = t - 26; papel(); const tt = u < 4 ? 'LA MÁS LIGERA' : 'QUE CUMPLE'; corte(tt, 58, 215, ajusta('LA MÁS LIGERA', 1800), (u < 4 ? u : u - 4) / .6, {});
  D.vigas.forEach((v, i) => { const x0 = 60 + i * 610, w = 580, y0 = 280, h = 720, gana = v.h === 6, dec = v.h === 4 ? u >= 2 : v.h === 8 ? u >= 3 : u >= 4; const apar = sale((u - i * .25) / .7); g.save(); g.translate(0, (1 - apar) * 900);
    rec(x0, y0, w, h, dec && gana ? NARANJA : dec ? '#c9c2b3' : '#f7f3ea'); g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(x0, y0, w, h);
    const k = suave((u - .9) / .9); mira([30, 5, 0], -62, 14, 250, { dx: x0 + w / 2 - W / 2, dy: y0 + 300 - H / 2 }); v.poner(k, 6, 10.02); v.m.material = dec && gana ? v.liso : v.bandas; sello([v.m]);
    txt(`${v.h} MM`, x0 + 28, y0 + 92, { f: F.b(70) }); txt(`BAJA ${es(v.mm, 2)} MM`, x0 + 28, y0 + 566, { f: F.M(38) }); txt(`GASTA ${es(v.cm3)} CM³`, x0 + 28, y0 + 616, { f: F.M(38) });
    if (dec) { const m = gana ? 'ELEGIDA' : v.h === 4 ? 'CEDE DE MÁS' : 'SOBRA MATERIAL', q = 1 + .35 * (1 - sale((u - (gana ? 4 : v.h === 4 ? 2 : 3)) / .35)); g.save(); g.translate(x0 + w / 2, y0 + 672); g.scale(q, q); etiqueta(m, 0, -30, { a: 'center', t: 38, fondo: gana ? INK : v.h === 4 ? ROJO : INK }); g.restore(); }
    g.restore(); });
  marco(t, 'OPTIMIZE_GEOMETRY · 5 N · MÁXIMO 1 MM · DEFORMACIÓN ×6');
}
function foto(t) { // 32–38
  const u = t - 32; papel(ROJO, 'rgba(12,11,10,.12)'); g.save(); g.translate(560, 620); g.rotate(-.035 - .05 * (1 - sale(u / .9))); const z = 1.15 + .012 * u; g.scale(z, z); g.translate(-400, -250 + (1 - sale(u / .8)) * 1000); rec(-14, -2, 836, 536, INK); rec(-24, -24, 848, 548, PAPEL); g.drawImage(D.foto_c, 0, 0);
  const cota = (x0, x1, y, s, q) => { if (q <= 0) return; const x = mez(x0, x1, sale(q)); lin(x0, y, x, y, NARANJA, 7); lin(x0, y - 16, x0, y + 16, NARANJA, 7); lin(x, y - 16, x, y + 16, NARANJA, 7); if (q > .6) etiqueta(s, x1 + 24, y - 26, { fondo: NARANJA, c: INK, t: 32, p: 10 }); };
  cota(100, 300, 58, 'REFERENCIA 20 MM', (u - .75) / .7); cota(100, 196, 268, 'PIEZA', (u - 1.5) / .7); if (u > .75 && u < 2.5) { const x = ((u - .75) / 1.75) * 800; rec(x - 3, 0, 6, 500, NARANJA); } g.restore();
  corte('HAZLE UNA FOTO', 58, 215, ajusta('HAZLE UNA FOTO', 1800), u / .6, { c: PAPEL });
  if (u >= 2.5) { const s = u < 4.25 ? es(D.foto.measured_mm) : `+${es(D.foto.correction_mm)}`; const q = u < 4.25 ? u - 2.5 : u - 4.25; txt(u < 4.25 ? 'MIDE' : 'CORRIGE', 1180, 420, { f: F.b(74), c: INK }); corte(s, 1172, 720, u < 4.25 ? 300 : 225, q / .5, { c: PAPEL }); txt('MM', 1180, 870, { f: F.b(74), c: PAPEL }); if (u < 4.25) txt('DEBÍA SER 10', 1390, 865, { f: F.M(40), c: INK }); else txt('EN EL MODELO', 1390, 865, { f: F.M(40), c: INK }); }
  marco(t, 'MEASURE_PRINT · IMAGEN DE PRUEBA');
}
export const RAFAGA = [0, .75, 1.5, 2.25, 3];
function rafaga(t) { // 38–42
  const u = t - 38, k = RAFAGA.filter(x => u >= x - 1e-6).length - 1, s = ['FATIGA', 'DINÁMICA', 'RELLENO', 'GEOMETRÍA', 'FOTO'][k], [f, c] = [[INK, NARANJA], [AMARILLO, INK], [PAPEL, INK], [NARANJA, INK], [ROJO, PAPEL]][k]; rec(0, 0, W, H, f); const tam = Math.min(ajusta(s, 1800), 560), z = 1 + .05 * (1 - sale((u - RAFAGA[k]) / .6)); g.save(); g.translate(W / 2, H / 2 + tam * .36); g.scale(z, z); txt(s, 0, 0, { f: F.b(tam), c, a: 'center' }); g.restore(); marco(t, `${k + 1}/5`, c, f);
}
function cierre(t) { // 42–48
  const u = t - 42, s = ajusta('GANTRY LAB', 1800); papel(NARANJA, 'rgba(12,11,10,.08)'); ecos(t, 'GANTRY LAB', s, 480, 1); rec(0, 480 - s * .80, W, s * .88, NARANJA); txt('GANTRY LAB', 60, 480, { f: F.b(s) }); rec(0, 620, W, H - 620, INK);
  corte('PÍDESELO A TU AGENTE', 60, 790, ajusta('PÍDESELO A TU AGENTE', 1800), (u - .75) / .7, { c: PAPEL }); if (u > 2) { etiqueta('MCP · CLI · WEB · EN TU SERVIDOR', 60, 850, { t: 38, fondo: NARANJA, c: INK }); txt('gantry.continuousdisintegration.com', 60, 985, { f: F.M(42), c: PAPEL }); }
  if (u > 2.5) txt('Resultados estimados: no sustituyen a una prueba física.', W - 80, 985, { f: F.m(22), c: '#b9b2a3', a: 'right' });
  marco(t, 'CINCO ENSAYOS NUEVOS'); if (u > 5.2) { g.globalAlpha = lim((u - 5.2) / .7); rec(0, 0, W, H, INK); g.globalAlpha = 1; }
}
const LISTA = [[0, aguanta], [4, fatiga], [10, titulo], [14, dinamica], [20, relleno], [26, geometria], [32, foto], [38, rafaga], [42, cierre]];
function pintar(t) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; LISTA.findLast(([a]) => t >= a - 1e-6)[1](t); }
window.listo = listo; window.fotograma = (t, q = .93) => { pintar(t); return lienzo.toDataURL('image/jpeg', q); };
listo.then(() => { const t = new URLSearchParams(location.search).get('t'); if (t !== null) pintar(+t); else if (!navigator.webdriver) { const a = performance.now(); (function r() { pintar(((performance.now() - a) / 1000) % TOTAL); requestAnimationFrame(r); })(); } }).catch(e => console.error(e));
