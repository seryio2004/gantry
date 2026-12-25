// La película entera es una función del tiempo: pintar(t) dibuja el fotograma. Todo lo que se ve sale de cálculos y laminados reales (public/datos).
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { INK, PAPEL, NARANJA, GRIS, ROJO, AMARILLO, tinta, crearImprenta, entintarCordones } from './tinta.js';
import { cargarRotura, CARGA, CORRE } from './rotura.js';
import { leerCapas, crearCordones, enTiempo } from '../../src/gcode3d.js';
import { cargarMontaje } from '../../src/montaje.js';
import T from './tiempos.json';
import VOZ from './voz.json';
import GUION from './guion.json';

const W = 1920, H = 1080, lienzo = document.getElementById('c'), g = lienzo.getContext('2d'), E = T.escenas, G = T.golpes, imp = crearImprenta(W, H, +(new URLSearchParams(location.search).get('s') || 1.5)), D = {};
const lim = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mez = (a, b, u) => a + (b - a) * u, sale = u => 1 - (1 - lim(u)) ** 4, entra = u => lim(u) ** 3, suave = u => { u = lim(u); return u * u * (3 - 2 * u); }, es = (v, d = 1) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const azar = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const palabra = (id, i) => T.voz[id] + VOZ[id][i].de;

// ---------- Letra y gráfica
const F = { b: (t) => `${t}px Bruta`, a: t => `${t}px Alta`, m: t => `500 ${t}px Mono`, M: t => `800 ${t}px Mono` };
function txt(s, x, y, { f = F.M(28), c = INK, a = 'left', b = 'alphabetic', ls = 0, trazo = 0 } = {}) { g.font = f; g.textAlign = a; g.textBaseline = b; g.letterSpacing = `${ls}px`; if (trazo) { g.strokeStyle = c; g.lineWidth = trazo; g.lineJoin = 'miter'; g.miterLimit = 2; g.strokeText(s, x, y); } else { g.fillStyle = c; g.fillText(s, x, y); } const w = g.measureText(s).width; g.letterSpacing = '0px'; return w; }
const ancho = (s, f, ls = 0) => { g.font = f; g.letterSpacing = `${ls}px`; const w = g.measureText(s).width; g.letterSpacing = '0px'; return w; };
/** Tamaño de letra para que el texto ocupe justo ese ancho. */
const ajusta = (s, w, k = 'b') => w / ancho(s, F[k](100)) * 100;
const rec = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, lin = (x0, y0, x1, y1, c = INK, w = 3, dash) => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); };
function etiqueta(s, x, y, { fondo = INK, c = PAPEL, t = 26, p = 12, a = 'left' } = {}) { const w = ancho(s, F.M(t)) + p * 2, x0 = a === 'right' ? x - w : a === 'center' ? x - w / 2 : x; rec(x0, y, w, t + p * 1.5, fondo); txt(s, x0 + p, y + t + p * .45, { f: F.M(t), c }); return w; }
/** Texto que sube desde detrás de un corte. */
function corte(s, x, y, u, o) { const t = o.alto || 200; g.save(); g.beginPath(); g.rect(-200, y - t * .86, W + 400, t * 1.08); g.clip(); txt(s, x, y + (1 - sale(u)) * t * 1.1, o); g.restore(); }
function papel(c = PAPEL, linea = 'rgba(12,11,10,.10)', paso = 60) { rec(0, 0, W, H, c); if (!linea) return; g.strokeStyle = linea; g.lineWidth = 1.5; g.beginPath(); for (let x = paso; x < W; x += paso) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = paso; y < H; y += paso) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke(); }
function rayas(x, y, w, h, a = INK, b = AMARILLO, paso = 46, corre = 0) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); rec(x, y, w, h, b); g.fillStyle = a; for (let i = -h - paso * 2 + (corre % (paso * 2)); i < w + paso; i += paso * 2) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + h, y); g.lineTo(x + i + h + paso, y); g.lineTo(x + i + paso, y + h); g.fill(); } g.restore(); }
let hoja = 1;
function marco(t, titulo, c = INK, f = PAPEL) {
  rec(0, 0, W, 54, c); txt('GANTRY', 36, 38, { f: F.M(26), c: f }); txt(titulo, 200, 38, { f: F.m(24), c: f }); txt(`HOJA ${String(hoja).padStart(2, '0')}/11`, 1500, 38, { f: F.m(24), c: f, a: 'right' });
  const s = Math.floor(t), q = Math.floor((t - s) * 60); txt(`T+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(q).padStart(2, '0')}`, W - 36, 38, { f: F.M(26), c: f, a: 'right' });
  for (const [x, y] of [[36, H - 36], [W - 36, H - 36]]) { lin(x - 14, y, x + 14, y, c, 2); lin(x, y - 14, x, y + 14, c, 2); }
}
function subtitulo(t) {
  for (const { id, v } of GUION.lineas) {
    const p = VOZ[id], t0 = T.voz[id]; if (t < t0 + p[0].de - .02 || t > t0 + p.at(-1).a + .3) continue; if (['01', '02', '03', '04', '06', '18'].includes(id) || id === '05' && t >= E.titulo) return; // ya están en grande
    // Frases cortas: se corta en la puntuación y, si pasa de siete palabras, antes de una «y».
    const frases = [[]]; p.forEach((w, i) => { frases.at(-1).push(w); if (i < p.length - 1 && /[.?!…,]$/.test(w.t) && frases.at(-1).length > 1) frases.push([]); });
    const trozos = frases.flatMap(f => { if (f.length <= 7) return [f]; const y = f.findIndex((w, i) => i > 2 && w.t === 'y'), c = y > 0 ? y : 7; return [f.slice(0, c), f.slice(c)]; });
    let k = 0; trozos.forEach((x, i) => { if (t >= t0 + x[0].de - .04) k = i; }); const s = id === '05' ? 'Se llama…' : trozos[k].map(w => w.t).join(' ').replace('tres dé', '3D'), w = ancho(s, F.M(38)) + 44, x = (W - w) / 2, y = H - 118, ag = v === 'A';
    const wa = ag ? 178 : 0; if (ag) { rec(x - wa / 2, y, wa, 64, INK); txt('AGENTE', x - wa / 2 + 20, y + 44, { f: F.M(34), c: NARANJA }); } rec(x + wa / 2, y, w, 64, ag ? NARANJA : INK); txt(s, x + wa / 2 + 22, y + 45, { f: F.M(38), c: ag ? INK : PAPEL }); return;
  }
}

// ---------- 3D
const cam = new THREE.PerspectiveCamera(26, W / H, 1, 6000); cam.up.set(0, 0, 1);
function mira([x, y, z], az, el, d, { fov = 26, dx = 0, dy = 0 } = {}) { cam.fov = fov; cam.setViewOffset(W, H, -dx, -dy, W, H); const a = az * Math.PI / 180, b = el * Math.PI / 180; cam.position.set(x + Math.cos(a) * Math.cos(b) * d, y + Math.sin(a) * Math.cos(b) * d, z + Math.sin(b) * d); cam.lookAt(x, y, z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
const pant = p => { const v = new THREE.Vector3(...p).project(cam); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
const esc = new THREE.Scene(); let puestos = [];
function pon(...m) { for (const x of puestos) esc.remove(x); puestos = m; esc.add(...m); }
function sello({ x = 0, y = 0, solo = 0, linea = INK, grosor = 1.25 } = {}) { imp.u.solo.value = solo; imp.u.linea.value.set(linea); imp.u.grosor.value = grosor; g.drawImage(imp.pintar(esc, cam), x, y, W, H); }
const bin = async u => { const r = await fetch(`/datos/${u}`); if (!r.ok) throw new Error(u); return r.arrayBuffer(); }, js = async u => (await fetch(`/datos/${u}`)).json();
function suelo(g3) { g3.computeBoundingBox(); return g3; }

const listo = (async () => {
  await Promise.all(['100px Bruta', '100px Alta', '500 30px Mono', '800 30px Mono'].map(f => document.fonts.load(f, 'Aá€×')));
  const stl = async n => suelo(new STLLoader().parse(await bin(n)));
  const conf = await js('datos.json'); Object.assign(D, conf);
  D.rot = await Promise.all(conf.roturas.map(async r => { const x = await cargarRotura(`/datos/${r.archivo}`, r.r); x.malla.material = tinta(); x.r = r.r; x.pico = r.r.pico; x.malla.geometry.computeBoundingBox(); return x; }));
  D.fases = []; for (const f of ['f1', 'f2', 'f3', 'f4']) { const m = new THREE.Mesh(await stl(`${f}.stl`), tinta()); const n = m.geometry.attributes.position.count; m.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); D.fases.push(m); }
  // Campo de tensiones de CalculiX
  { const f = new Float32Array(await bin('tension.bin')), n = f.length / 7, p = new Float32Array(n * 3), u = new Float32Array(n * 3), c = new Float32Array(n * 3); let mx = 0; for (let i = 0; i < n; i++) { p.set(f.subarray(i * 7, i * 7 + 3), i * 3); u.set(f.subarray(i * 7 + 3, i * 7 + 6), i * 3); c[i * 3] = f[i * 7 + 6]; } mx = conf.tension.tension; const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(p.slice(), 3)); q.setAttribute('color', new THREE.BufferAttribute(c.slice(), 3)); const m = new THREE.Mesh(q, tinta({ bandas: true })); m.frustumCulled = false; D.fem = { m, p, u, c, mx, poner(k, am) { const P = q.attributes.position.array, C = q.attributes.color.array; for (let i = 0; i < n; i++) C[i * 3] = Math.min(.999, c[i * 3] / mx * k); for (let i = 0; i < n * 3; i++) P[i] = p[i] + u[i] * am * k; q.attributes.position.needsUpdate = q.attributes.color.needsUpdate = true; } }; }
  const pinta = ['#8a949c', NARANJA, '#ff8a4d', PAPEL, '#d9d2c1', AMARILLO, '#ffffff', '#6d675c', '#8b8475', ROJO, '#c9ccd1'];
  for (const k of ['bueno', 'malo']) { const p = conf[k], d = leerCapas(await bin(`${k}.bin`), p.segmentos), c = entintarCordones(crearCordones(d, { colores: pinta })); D[k] = { p, d, c }; }
  D.boq = new THREE.Group(); { const m = tinta({ color: PAPEL }), o = tinta({ color: AMARILLO }), pta = new THREE.Mesh(new THREE.CylinderGeometry(3.4, .35, 4.6, 40), o), bl = new THREE.Mesh(new THREE.BoxGeometry(14, 9, 10), m), hex = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 2.4, 6), o); pta.rotation.x = hex.rotation.x = Math.PI / 2; pta.position.z = 2.3; hex.position.z = 5.8; bl.position.z = 12; D.boq.add(pta, hex, bl); for (let i = 0; i < 6; i++) { const a = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.4, 1.2, 40), m); a.rotation.x = Math.PI / 2; a.position.z = 19 + i * 2.4; D.boq.add(a); } const e = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 60, 30), m); e.rotation.x = Math.PI / 2; e.position.z = 46; D.boq.add(e); D.boq.traverse(x => { if (x.isMesh) x.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(x.geometry.attributes.position.count * 3), 3)); }); }
  D.pesa = new THREE.Mesh(new THREE.BoxGeometry(44, 34, 22), tinta({ color: '#2a2724' })); D.pesa.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(72), 3));
  // cargarMontaje pide las piezas a «archivos/…», que aquí es public/archivos.
  const mo = await js('montaje.json'); D.mon = await cargarMontaje(mo, 'montaje'); await D.mon.elegir(mo.animaciones.find(a => a.id === 'abrir')); const tonos = [NARANJA, PAPEL, AMARILLO]; D.mon.piezas.forEach((p, i) => { p.malla.material = tinta({ color: tonos[i % 3] }); p.malla.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.malla.geometry.attributes.position.count * 3), 3)); });
})();

// ---------- Escenas
const caja = m => m.geometry.boundingBox.getCenter(new THREE.Vector3()).toArray(), talla = m => m.geometry.boundingBox.getSize(new THREE.Vector3()).length();
function astillas(l, x, y, sem, cs) { for (let k = 0; k < 34; k++) { const a = azar(k + sem * 50) * 6.283, v = 500 + 1500 * azar(k + 90 + sem * 7), u = (1 - Math.exp(-l * 3.2)) / 3.2, px = x + Math.cos(a) * v * u, py = y + Math.sin(a) * v * u * .8 + 900 * l * l, q = 9 + 34 * azar(k + 5) ** 2, r = a + l * 9 * (azar(k) - .5); g.save(); g.translate(px, py); g.rotate(r); g.fillStyle = cs[k % 3 ? 0 : 1]; g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(-q, -q * .4); g.lineTo(q * .7, -q * .7); g.lineTo(q, q * .5); g.lineTo(-q * .3, q * .7); g.closePath(); g.fill(); g.stroke(); g.restore(); } }
function rompe(t, i, t0, crac, fin) {
  const r = D.rot[i], roto = t >= crac, est = [[PAPEL, INK, NARANJA, INK], [INK, PAPEL, NARANJA, PAPEL], [NARANJA, INK, PAPEL, INK]][i], [fondo, tin, pieza, lin2] = est;
  // La carga sube, la grieta corre en un suspiro y los trozos salen despedidos.
  const u = roto ? CARGA + (CORRE - CARGA) * lim((t - crac) / .10) + (1 - CORRE) * sale((t - crac - .10) / 1.1) * .98 : CARGA * mez(.25, 1, entra((t - t0) / (crac - t0)) * .6 + .4 * (t - t0) / (crac - t0)); r.poner(u);
  const fl = roto && t - crac < .067; papel(fl ? (i === 2 ? PAPEL : NARANJA) : fondo, i === 0 ? undefined : i === 1 ? 'rgba(236,231,219,.09)' : 'rgba(12,11,10,.12)');
  const kg = (roto ? r.pico : r.newtons) / 9.81, tem = roto ? Math.exp(-(t - crac) * 7) * 26 : (t - t0) / (crac - t0) * 2.2, sx = (azar(Math.floor(t * 60)) - .5) * tem, sy = (azar(Math.floor(t * 60) + 9) - .5) * tem;
  g.save(); g.translate(sx, sy);
  if (roto) { const s = 'CRAC', f = ajusta(s, 1990); txt(s, W / 2, 730, { f: F.b(f), c: fl ? INK : i === 1 ? NARANJA : i === 2 ? PAPEL : INK, a: 'center', ls: -8 }); }
  else { const s = es(kg, 1), f = Math.min(560, 860 / ancho(es(r.pico / 9.81, 1), F.b(100), -3) * 100); txt(s, 60, 960, { f: F.b(f), c: tin, ls: -18 }); const w = ancho(s, F.b(f), -18); txt('KG', 84 + w, 960, { f: F.b(120), c: tin }); }
  const m = r.malla, u3 = m.material.uniforms; u3.tono.value.set(pieza); u3.bandas.value = roto && t - crac > .1 ? 0 : i === 2 ? 0 : 1; u3.grieta.value.set(i === 1 ? INK : INK); pon(m); const d = talla(m), p = [[118 + 6 * (t - t0), 20, 2.55, 200, -40], [-62 - 8 * (t - t0), 48, 2.5, 60, -30], [38 + 8 * (t - t0), 16, 2.7, 300, -20]][i];
  mira(caja(m), (roto ? 6 * sale((t - crac) / 1) : 0) + p[0], p[1], d * p[2] * (roto ? 1.0 : mez(1.04, .96, (t - t0) / (crac - t0))), { dx: roto ? 0 : p[3] + 200, dy: p[4] }); sello({ linea: lin2 === PAPEL ? PAPEL : INK, grosor: 1.6 }); g.restore();
  if (roto) astillas(t - crac, W / 2, 480, i, [pieza, tin]);
  marco(t, ['ENSAYO DE ROTURA · SOPORTE SIN NERVIO', 'ENSAYO DE ROTURA · SEGURO DE CORREA', 'ENSAYO DE ROTURA · PERILLA'][i], tin, fondo);
  if (roto) etiqueta(`PARTE A ${es(r.pico / 9.81)} KG · ESTIMADO`, W / 2, 900, { fondo: tin, c: fondo, t: 54, p: 24, a: 'center' });
  else { const id = ['01', '02', '03'][i], P = VOZ[id]; let x = 60; g.font = F.b(74); P.forEach(w => { if (t >= T.voz[id] + w.de - .03) { txt(w.t.toUpperCase(), x, 160, { f: F.b(74), c: tin, ls: -2 }); } x += ancho(w.t.toUpperCase(), F.b(74), -2) + 26; }); }
}
function noexiste(t) {
  const l = t - E.noexiste, r = D.rot[0]; papel(INK, 'rgba(236,231,219,.07)'); r.poner(mez(1, 0, suave(l / 1.4))); r.malla.material.uniforms.bandas.value = -1; pon(r.malla); mira(caja(r.malla), 124 + l * 9, 22, talla(r.malla) * 2.25, { dx: 420, dy: -20 }); sello({ solo: 1, linea: NARANJA, grosor: 1.3 });
  if (t < palabra('04', 1) - .04) corte('TRANQUILO', 70, 590, (t - palabra('04', 0) + .04) / .28, { f: F.b(ajusta('TRANQUILO', 1080)), c: PAPEL, ls: -4, alto: 200 });
  else ['TODAVÍA', 'NO LA HAS', 'IMPRESO'].forEach((s, i) => corte(s, 70, 390 + i * 200, (t - palabra('04', [1, 2, 5][i]) + .04) / .28, { f: F.b(200), c: i === 2 ? NARANJA : PAPEL, ls: -6, alto: 200 })); marco(t, 'PLÁSTICO GASTADO: 0,0 G', NARANJA, INK);
}
function titulo(t) {
  const l = t - E.titulo; papel(NARANJA, null); const f = ajusta('GANTRY', 1860), y = 640; for (let i = 5; i > 0; i--) txt('GANTRY', W / 2, y + i * 118 * sale((l - .1) / .6) * (l < .1 ? 0 : 1), { f: F.b(f), c: INK, a: 'center', ls: -6, trazo: 3 });
  for (let i = 4; i > 0; i--) txt('GANTRY', W / 2, y - i * 118 * sale((l - .1) / .6), { f: F.b(f), c: INK, a: 'center', ls: -6, trazo: 3 }); rec(0, y - f * .72, W, f * .75, NARANJA); txt('GANTRY', W / 2, y, { f: F.b(f * mez(1.25, 1, sale(l / .2))), c: INK, a: 'center', ls: -6 });
  const m = D.fases[3]; m.material.uniforms.tono.value.set(PAPEL); pon(m); m.position.set(0, 0, 0); mira(caja(m), 130 + l * 34, 24, 820 - 60 * sale(l / .5), { dx: 0, dy: -300 }); if (l > .25) sello({ grosor: 2 });
  // Las dos bandas dicen lo mismo que la voz.
  const a = palabra('05', 3) - .04; if (t > a) { const u = sale((t - a) / .3); rec(0, 760, W * u, 120, INK); if (u > .5) txt('EL TALLER 3D', 60, 852, { f: F.b(82), c: PAPEL, ls: -2 }); }
  const b = palabra('05', 7) - .04; if (t > b) { const u = sale((t - b) / .3), s = 'DE TU AGENTE', w = ancho(s, F.b(82), -2) + 120; rec(W - w * u, 880, w, 120, PAPEL); txt(s, W - 60 + (1 - u) * w, 972, { f: F.b(82), c: INK, a: 'right', ls: -2 }); }
  marco(t, 'MODELAR · ENSAYAR · LAMINAR · PROBAR', INK, NARANJA);
}
function encargo(t) {
  papel(INK, 'rgba(236,231,219,.06)'); const P = VOZ['06'], lineas = [[]]; P.forEach(w => { const s = w.t; if (ancho([...lineas.at(-1), w].map(x => x.t).join(' '), F.M(140)) > 1500) lineas.push([]); lineas.at(-1).push(w); void s; });
  txt('>', 60, 330, { f: F.M(150), c: NARANJA }); let cx = 190, cy = 330; lineas.forEach((l, i) => { let x = 190; l.forEach(w => { const n = Math.ceil(lim((t - palabra('06', P.indexOf(w)) + .12) / (w.a - w.de)) * w.t.length), s = w.t.slice(0, n), mar = /quince|kilos/.test(w.t); if (n) { if (mar) rec(x - 10, 330 + i * 190 - 125, ancho(s, F.M(140)) + 20, 160, NARANJA); txt(s, x, 330 + i * 190, { f: F.M(140), c: mar ? INK : PAPEL }); cx = x + ancho(s, F.M(140)) + 24; cy = 330 + i * 190; } x += ancho(w.t + ' ', F.M(140)); }); });
  if (Math.floor(t * 3) % 2 === 0 || t < E.encargo + 2.3) rec(cx, cy - 112, 74, 132, NARANJA); marco(t, 'LO ÚNICO QUE ESCRIBES TÚ', PAPEL, INK);
}
const CODIGO = ['fondo  = 90;', 'alto   = 80;', 'ancho  = 24;', 'grosor = 5;', 'nervio = 5;', '', 'module placa()', 'module brazo()', 'module lateral()', '', 'difference() {', '  union() {', '    placa();', '    brazo();', '    lateral();', '  }', '  taladros();', '}'], ACTIVA = [[6, 12], [7, 13], [8, 14], [16, 16]];
function cota(a, b, s, dx, dy, c = INK, u = 1) { const [x0, y0] = pant(a), [x1, y1] = pant(b); if (u <= 0) return; const X0 = x0 + dx, Y0 = y0 + dy, X1 = mez(X0, x1 + dx, u), Y1 = mez(Y0, y1 + dy, u); lin(x0, y0, X0 + dx * .15, Y0 + dy * .15, c, 2); lin(x1, y1, x1 + dx * 1.15, y1 + dy * 1.15, c, 2); lin(X0, Y0, X1, Y1, c, 3); if (u > .8) etiqueta(s, (X0 + X1) / 2, (Y0 + Y1) / 2 - 24, { t: 32, a: 'center' }); }
function modela(t) {
  const l = t - E.modela, paso = G.fases.reduce((k, x, i) => t >= x ? i : k, 0), tp = G.fases[paso] - E.modela; papel(); rec(0, 54, 700, H, INK); const f = ajusta('MODELA', 1130); txt('MODELA', 735, 285, { f: F.b(f), c: INK, ls: -4 });
  const n = Math.floor(l * 34) + 7; CODIGO.forEach((s, i) => { if (i > n) return; const on = ACTIVA[paso].includes(i); if (on) rec(0, 128 + i * 47, 700, 47, NARANJA); txt(String(i + 1).padStart(2, '0'), 36, 162 + i * 47, { f: F.m(26), c: on ? INK : '#6d675c' }); txt(s, 100, 162 + i * 47, { f: F.M(32), c: on ? INK : PAPEL }); });
  const m = D.fases[paso]; m.material.uniforms.tono.value.set(NARANJA); m.position.z = 40 * (1 - sale((l - tp) / .22)) * (paso ? .35 : 1); pon(m); mira([42, 12, 36], 110 - 16 * l / 3, 20, 360, { dx: 350, dy: 90 }); const k = Math.exp(-Math.max(0, l - tp) * 14) * 10; sello({ y: -k, grosor: 1.6 });
  if (paso === 3) { const u = sale((l - 1.75) / .3); cota([0, 0, 0], [90, 0, 0], '90', 0, 90, INK, u); cota([0, 24, 0], [0, 24, 80], '80', 90, 0, INK, sale((l - 1.95) / .3)); } marco(t, 'OPENSCAD · SÓLIDO CERRADO · 28,6 CM³');
}
function carga(t) {
  const l = t - E.carga, k = suave((t - G.peso) / .7), cerca = suave((t - G.cerca) / .7), crac = G.crac[3], sube = palabra('09', 4) - .04; papel(PAPEL);
  if (t < sube) {
    D.fem.poner(k, D.fem_aumento); pon(D.fem.m, D.pesa); D.pesa.position.set(66, 12, 91.5 + 90 * (1 - sale(l / .4)) - D.fem_baja * k); const pc = D.tension.punto_critico; mira([mez(42, pc[0], cerca), mez(12, pc[1], cerca), mez(48, pc[2], cerca)], mez(118 + l * 5, 38 + l * 3, cerca), 16 + 12 * cerca, mez(400, 170, cerca), { dx: 260, dy: 10 });
    if (cerca < .3) txt(es(15 * k, 1), 60, 960, { f: F.b(430), c: INK, ls: -14 }), txt('KG', 70, 585, { f: F.b(110), c: INK }); sello({ grosor: 1.5 });
    if (cerca >= .3) { const [x, y] = pant(pc), r = mez(260, 62, sale((cerca - .3) / .5)), f = Math.min(300, 640 / ancho('8,57', F.b(100), -3) * 100); g.strokeStyle = INK; g.lineWidth = 7; g.strokeRect(x - r, y - r, r * 2, r * 2); lin(x - r, y, 720, y, INK, 5); corte(es(D.tension.tension * suave((cerca - .3) / .5), 2), 60, 640, 1, { f: F.b(f), c: INK, ls: -f * .03, alto: 320 }); txt('MPa', 70, 760, { f: F.b(90), c: ROJO }); txt(`CON 15 KG · EL PLA AGUANTA ${es(D.tension.resistencia, 0)}`, 70, 830, { f: F.M(36), c: INK }); }
    // Escala por bandas
    const c = ['#ece7db', '#fadb94', '#ffb833', '#ff7d1a', '#ff4a12', '#d4141a', '#66051f']; c.forEach((q, i) => { rec(1790, 150 + (6 - i) * 92, 70, 92, q); g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(1790, 150 + (6 - i) * 92, 70, 92); txt(es(D.tension.tension * (i + 1) / 7), 1776, 162 + (6 - i) * 92, { f: F.M(24), a: 'right' }); }); txt('MPa', 1860, 826, { f: F.M(26), a: 'right' });
  } else {
    // Más peso: la cifra sube hasta la rotura estimada y se para justo en el chasquido.
    const r = D.rot[3], roto = t >= crac, u = roto ? CARGA + (CORRE - CARGA) * lim((t - crac) / .5) : CARGA * suave((t - sube) / (crac - sube)); r.poner(u); r.malla.material.uniforms.bandas.value = 1; if (roto && t - crac < .067) papel(NARANJA); pon(r.malla); const te = roto ? Math.exp(-(t - crac) * 6) * 20 : 0; g.save(); g.translate((azar(Math.floor(t * 60)) - .5) * te, (azar(Math.floor(t * 60) + 5) - .5) * te);
    const kg = (roto ? r.pico : r.newtons) / 9.81; txt(es(kg, 0), 50, 940, { f: F.b(620), c: roto ? ROJO : INK, ls: -22 }); mira([44, 12, 44], 126 + (t - sube) * 3, 18, 380, { dx: 330, dy: 20 }); sello({ grosor: 1.6 }); g.restore(); rec(0, 90, 1250, 150, INK); txt(roto ? `CEDE A ${es(kg, 0)} KG` : 'MÁS CARGA', 60, 208, { f: F.b(120), c: PAPEL, ls: -4 }); if (roto) etiqueta('ESTIMADO', 60, 268, { fondo: ROJO, t: 56, p: 22 });
  }
  marco(t, t >= sube ? 'CARGA MÁXIMA · ESTIMACIÓN CON LA PIEZA MACIZA' : 'TENSIONES · CALCULIX · ELEMENTOS FINITOS');
}
const POS = { z: 'DE PIE', '-z': 'BOCA ABAJO', x: 'EN VERTICAL', '-x': 'EN VERTICAL', y: 'TUMBADA', '-y': 'TUMBADA' }, dur = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
let mini = null;
function minis() { if (mini) return mini; mini = {}; const m = D.fases[3], q = { y: [-Math.PI / 2, 0, 0], '-y': [Math.PI / 2, 0, 0], z: [0, 0, 0], '-z': [Math.PI, 0, 0], x: [0, -Math.PI / 2, 0], '-x': [0, Math.PI / 2, 0] }; const c = caja(m); m.geometry.translate(-c[0], -c[1], -c[2]); m.position.set(0, 0, 0); for (const k in q) { m.rotation.set(...q[k]); for (const [n, col] of [['a', NARANJA], ['b', PAPEL]]) { m.material.uniforms.tono.value.set(col); pon(m); mira([0, 0, 0], 125, 24, 330); imp.u.solo.value = 0; imp.u.linea.value.set(INK); imp.u.grosor.value = 3; const s = document.createElement('canvas'); s.width = 640; s.height = 360; s.getContext('2d').drawImage(imp.pintar(esc, cam), 0, 0, 640, 360); mini[k + n] = s; } } m.rotation.set(0, 0, 0); m.geometry.translate(...c); return mini; }
function celda(o, x, y, w, h, t, i, { mata = false, mejor = false } = {}) { const M = minis(); rec(x, y, w, h, mejor ? NARANJA : PAPEL); g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(x, y, w, h); g.drawImage(M[o.arriba + (mejor ? 'b' : 'a')], x + w * .30, y + 2, w * .74, w * .74 * 9 / 16); txt(String(i + 1).padStart(2, '0'), x + 12, y + 36, { f: F.M(30) }); txt(o.material, x + 12, y + 66, { f: F.M(20) }); txt(o.nombre.toUpperCase(), x + 12, y + h - 40, { f: F.a(28) }); txt(`${dur(o.segundos)}  ${es(o.gramos, 0)} g  ×${es(o.seguridad)}`, x + 12, y + h - 13, { f: F.M(20) }); if (mata) { rec(x, y, w, h, 'rgba(12,11,10,.80)'); lin(x, y, x + w, y + h, NARANJA, 6); } }
function treinta(t) {
  const l = t - E.treinta, O = D.opciones, ig = D.orden, cw = 300, ch = 176, x0 = 60, y0 = 74; papel(INK, null); const { de, paso, criba } = G.laminados, a0 = de - E.treinta, fin = E.mejor; ig.forEach((k, j) => { const c = j % 6, f = Math.floor(j / 6), a = a0 + j * paso; if (l < a) return; const u = sale((l - a) / .16), muerta = t > criba && k !== 0 && azar(j + 3) < (t - criba) / .5; celda(O[k], x0 + c * cw, y0 + f * ch + (1 - u) * 60, cw - 10, ch - 10, t, k, { mata: muerta, mejor: k === 0 && t > criba }); });
  const n = Math.min(30, Math.max(0, Math.floor((l - a0) / paso) + 1)); if (t < fin) { g.save(); const p = palabra('10', 5) - .04; if (t > p && t < criba) { rec(540, 330, 840, 400, NARANJA); txt(String(n), W / 2, 680, { f: F.b(430), c: INK, a: 'center', ls: -14 }); } g.restore(); } marco(t, `${n} LAMINADOS REALES · ELEGOOSLICER 1.5.3.5`, PAPEL, INK);
}
function mejor(t) {
  const l = t - E.mejor, o = D.opciones[0], u = sale(l / .35); papel(NARANJA, 'rgba(12,11,10,.13)'); const m = D.fases[3]; m.material.uniforms.tono.value.set(PAPEL); m.position.set(0, 0, 0); const c = caja(m); m.rotation.set(-Math.PI / 2, 0, 0); m.position.set(-c[0], -c[2], c[1]); pon(m); mira([0, 0, 0], 40 + l * 11, 32, 370 - 30 * u, { dx: -470, dy: 40 }); sello({ grosor: 2 }); m.rotation.set(0, 0, 0); m.position.set(0, 0, 0);
  const F0 = [['TUMBADA', palabra('11', 1), 'CAPAS A FAVOR DE LA FUERZA'], [dur(o.segundos).toUpperCase(), palabra('11', 2), `${es(o.gramos)} G DE ${o.material}`], [`${es(o.coste, 2)} €`, palabra('11', 6), `${o.nombre.toUpperCase()} · CAPA ${es(o.capa, 2)} · ${o.paredes} PAREDES`], [`×${es(o.seguridad)}`, G.seguridad + .05, 'LA CARGA PEDIDA · ESTIMADO']];
  F0.forEach(([s, a, d], i) => { const y = 74 + i * 215; g.strokeStyle = INK; const v = sale((t - a + .05) / .22), nuevo = t >= a - .05 && (i === 3 || t < F0[i + 1][1] - .05); rec(1000, y, 920, 205, t < a - .05 ? 'rgba(12,11,10,.14)' : nuevo ? INK : PAPEL); if (t < a - .05) return; const ff = Math.min(150, ajusta(s, 840)); g.save(); g.beginPath(); g.rect(1000, y, 920, 205); g.clip(); txt(s, 1036 + (1 - v) * 500, y + 126, { f: F.b(ff), c: nuevo ? PAPEL : INK, ls: -4 }); txt(d, 1040, y + 191, { f: F.M(27), c: nuevo ? NARANJA : INK }); g.restore(); }); marco(t, `LA MEJOR DE ${D.opciones.length}`);
}
function hilo(k, i, { boq = true } = {}) { const { d, c } = D[k]; c.hasta(i); const j = Math.min(i, d.n - 1); D.boq.position.set(d.x1[j], d.y1[j], d.z[j]); pon(c.malla, ...boq ? [D.boq] : []); return j; }
const capaDe = (k, i) => { const x = D[k].p.fin_capa.findIndex(f => i <= f); return x < 0 ? D[k].p.capas : x + 1; };
function cama(c, w = 2) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = 0; i <= 230; i += 10) for (const [a, b] of [[[i, 0, 0], [i, 230, 0]], [[0, i, 0], [230, i, 0]]]) { const A = new THREE.Vector3(...a).applyMatrix4(cam.matrixWorldInverse), B = new THREE.Vector3(...b).applyMatrix4(cam.matrixWorldInverse); if (A.z > -8 && B.z > -8) continue; if (A.z > -8) A.lerp(B, (-8 - A.z) / (B.z - A.z)); if (B.z > -8) B.lerp(A, (-8 - B.z) / (A.z - B.z)); A.applyMatrix4(cam.projectionMatrix); B.applyMatrix4(cam.projectionMatrix); g.moveTo((A.x + 1) / 2 * W, (1 - A.y) / 2 * H); g.lineTo((B.x + 1) / 2 * W, (1 - B.y) / 2 * H); } g.stroke(); }
function imprime(t) {
  const l = t - E.imprime, { d, p } = D.bueno, tt = d.t[d.n - 1], ini = p.fin_capa[2], t0 = d.t[ini], fin = G.lista - E.imprime, len = 1.8, seg = l < len ? t0 + l * 16 : t0 + len * 16 + (tt - t0 - len * 16) * entra((l - len) / (fin - len)) ** .72, i = l >= fin ? d.n : enTiempo(d, seg); papel(INK, null); const j = Math.min(i, d.n - 1), z = d.z[j], c = [115, 115], w = suave((l - 1.1) / 2.4), px = mez(D.cam0[0], c[0], w), py = mez(D.cam0[1], c[1], w);
  mira([px, py, mez(2, 9, w)], 212 + l * 15, mez(17, 36, w), mez(66, 330, w), { fov: 30, dx: mez(120, 330, w), dy: mez(90, 40, w) }); cama('rgba(236,231,219,.20)'); const n = capaDe('bueno', i); txt(String(n).padStart(3, '0'), 50, 960, { f: F.b(520), c: '#3b352f', ls: -18 }); hilo('bueno', i, { boq: i < d.n }); sello({ linea: INK, grosor: 1.2 });
  { const w = ancho(`CAPA ${n}/${p.capas}`, F.b(80), -2); rec(1860 - w - 28, 130, w + 56, 110, INK); } txt(`CAPA ${n}/${p.capas}`, 1860, 215, { f: F.b(80), c: PAPEL, a: 'right', ls: -2 }); const a = palabra('12', 3), b = palabra('12', 9); if (t > a && t < b - .1) { rec(0, 110, 1130 * sale((t - a) / .25), 150, NARANJA); txt('BOQUILLA FRÍA', 60, 230, { f: F.b(Math.min(124, ajusta('BOQUILLA FRÍA', 1010))), c: INK, ls: -4 }); } if (t >= b - .1) { rec(0, 110, 1130, 150, PAPEL); txt('EN VIRTUAL', 60, 230, { f: F.b(124), c: INK, ls: -4 }); } if (l >= fin) { g.save(); g.translate(1430, 860); g.rotate(-.07); const v = mez(1.6, 1, sale((l - fin) / .15)); g.scale(v, v); rec(-400, -86, 800, 150, NARANJA); txt('LISTA', 0, 38, { f: F.b(130), c: INK, a: 'center', ls: -3 }); g.restore(); }
  marco(t, `G-CODE REAL · ${es(d.n / 1000, 0)} MIL MOVIMIENTOS · ${es(p.gramos)} G · ${dur(p.segundos).toUpperCase()}`, NARANJA, INK);
}
function falla(t) {
  const l = t - E.falla, { d, p } = D.malo, pr = p.problemas.find(x => x.nivel === 'mal'), i0 = p.fin_capa[pr.capa - 4], i1 = p.fin_capa[pr.capa - 1], fa = G.fallo - E.falla, u = suave(l / fa), i = Math.round(mez(i0, i1, u)), para = l >= fa, tiem = para ? Math.exp(-(l - fa) * 6) * 24 : 0; papel(para && l < fa + .07 ? PAPEL : ROJO, 'rgba(12,11,10,.16)'); g.save(); g.translate((azar(Math.floor(t * 60)) - .5) * tiem, (azar(Math.floor(t * 60) + 7) - .5) * tiem);
  mira([115, 118, 6], 236 + l * 5, 30, 300 - 26 * suave(l / 5), { fov: 28, dx: 330, dy: 60 }); cama('rgba(12,11,10,.35)', 2.5); txt(String(capaDe('malo', i)), 40, 830, { f: F.b(640), c: INK, ls: -24 }); hilo('malo', i, { boq: false }); sello({ grosor: 1.4 }); g.restore(); txt('CAPA', 60, 330, { f: F.b(84), c: INK });
  if (para) { rayas(0, 884, W, 60, INK, AMARILLO, 46, l * 120); g.save(); g.translate(1390, 270); g.rotate(.06); const v = mez(1.7, 1, sale((l - fa) / .14)); g.scale(v, v); rec(-480, -100, 960, 180, INK); txt('FALLARÍA', 0, 41, { f: F.b(142), c: PAPEL, a: 'center', ls: -4 }); g.restore(); const q = palabra('14', 2) - .04; if (t > palabra('13', 8) - .04 && t <= q) etiqueta(`PLÁSTICO A ${es(p.luz)} MM DEL APOYO`, 1390, 390, { t: 38, p: 16, a: 'center', fondo: AMARILLO, c: INK });
    if (t > q) etiqueta('AQUÍ: 0 G Y 0 MIN', 1500, 386, { t: 38, p: 16, a: 'center', fondo: PAPEL, c: INK }); if (t > palabra('14', 4) - .04) etiqueta(`EN LA CAMA: ${es(p.gramos, 0)} G Y ${dur(p.segundos).toUpperCase()}`, 1500, 458, { t: 38, p: 16, a: 'center' }); }
  marco(t, para ? `ALERTA EN CAPA ${pr.capa} · LA MISMA PIEZA SIN SOPORTES` : 'LA MISMA PIEZA · SIN SOPORTES', INK, PAPEL);
}
function mueve(t) {
  const l = t - E.mueve, u = suave(l / 3.4); papel(PAPEL); const x = l < 1.7 ? suave(l / 1.6) : 1 - suave((l - 1.8) / 1.5); D.mon.poner(x); pon(D.mon.grupo); const b = D.monCaja ||= new THREE.Box3().setFromObject(D.mon.grupo), c = b.getCenter(new THREE.Vector3()).toArray(), dd = b.getSize(new THREE.Vector3()).length(); txt('¿ROZAN?', W / 2, 430, { f: F.b(ajusta('¿ROZAN?', 1840)), c: INK, a: 'center', ls: -6 }); mira(c, -70 + 40 * u, 42, dd * 2.35, { dx: 200, dy: 60 }); sello({ grosor: 1.8 });
  const a = palabra('15', 4) - .04; if (t > a) { rec(0, 610, 850 * sale((t - a) / .25), 250, NARANJA); txt(`${es(D.holgura, 2)} mm`, 50, 755, { f: F.b(130), c: INK, ls: -5 }); txt('HOLGURA MÍNIMA: PUEDE ROZAR', 54, 820, { f: F.M(34), c: INK }); } lin(50, 900, 50 + 1820, 900, INK, 4); for (let i = 0; i <= 40; i++) lin(50 + i * 45.5, 900, 50 + i * 45.5, i % 5 ? 914 : 930, INK, 3); rec(44 + 1820 * x, 872, 14, 58, ROJO); marco(t, 'MECANISMO REAL · SEGURO DE CORREA V5.3');
}
function maquinas(t) {
  const l = t - E.maquinas, N = D.impresoras, b = palabra('16', 2) - .04, c = palabra('16', 6) - .04; papel(INK, null); const alto = 40, col = 5; for (let k = 0; k < col; k++) for (let i = -1; i < 27; i++) { const v = l * (170 + 60 * azar(k)) * (k % 2 ? -1 : 1), q = Math.floor(v / alto), y = 90 + i * alto + (v - q * alto), n = N[(((i - q) + k * 77) % N.length + N.length) % N.length], mia = n === 'Elegoo Neptune 4 Pro'; if (mia) rec(24 + k * 380, y - 30, 372, 38, NARANJA); txt(n.slice(0, 22), 32 + k * 380, y, { f: F.M(26), c: mia ? INK : '#8b8475' }); }
  if (t < c) { rec(0, 936, W, 144, INK); const v = sale((t - b) / .22), y = mez(380, 84, v), h = mez(320, 180, v); rec(0, y, W * sale(l / .25), h, NARANJA); txt('LAMINADOR OFICIAL', W / 2, y + h * .69, { f: F.b(ajusta('LAMINADOR OFICIAL', mez(1800, 1180, v))), c: INK, a: 'center', ls: -3 }); if (t >= b) { const n = Math.round(D.impresoras.length * sale((t - b) / .5)); rec(300, 290, 1320, 630, PAPEL); txt(String(n), W / 2, 720, { f: F.b(520), c: INK, a: 'center', ls: -18 }); txt('IMPRESORAS', W / 2, 870, { f: F.b(120), c: INK, a: 'center', ls: -3 }); } }
  else { rec(0, 0, W, H, NARANJA); const v = mez(1.3, 1, sale((t - c) / .2)); txt('TODO EN', 60, 400, { f: F.b(300 * v), c: INK, ls: -10 }); corte('TU MÁQUINA', 60, 700, (t - palabra('16', 8) + .04) / .25, { f: F.b(ajusta('TU MÁQUINA', 1790)), c: PAPEL, ls: -6, alto: 300 }); etiqueta('SIN NUBE · SIN CUENTA · MCP + TERMINAL + WEB', 66, 790, { t: 42, p: 18 }); } marco(t, 'PERFILES DE FÁBRICA', t >= c ? INK : PAPEL, t >= c ? NARANJA : INK);
}
function cuatro(t) {
  const P = G.cuatro; let k = 0; P.forEach((p, i) => { if (t >= p) k = i; }); const l = Math.max(0, t - P[k]), s = ['MODELA', 'ROMPE', 'LAMINA', 'IMPRIME'][k], [f, c, ln] = [[PAPEL, INK, INK], [NARANJA, INK, INK], [INK, PAPEL, INK], [AMARILLO, INK, INK]][k]; papel(f, null); const z = mez(1.16, 1, sale(l / .18));
  txt(s, W / 2, 960, { f: F.b(ajusta(s, 1840) * z), c, a: 'center', ls: -6 }); if (k === 0) { const m = D.fases[Math.min(3, Math.floor(l * 8))]; m.material.uniforms.tono.value.set(NARANJA); m.position.z = 0; pon(m); mira([42, 12, 40], 118 + l * 20, 20, 420, { dy: -170 }); } if (k === 1) { const r = D.rot[2]; r.poner(l < .12 ? CARGA : CARGA + (CORRE - CARGA) * lim((l - .12) / .1) + (1 - CORRE) * sale((l - .22) / .8)); r.malla.material.uniforms.tono.value.set(PAPEL); r.malla.material.uniforms.bandas.value = 0; pon(r.malla); mira(caja(r.malla), 40 + l * 14, 34, talla(r.malla) * 3.5, { dy: -170 }); }
  if (k > 1) { const { d, p } = D.bueno; const i = k === 2 ? p.fin_capa[Math.min(p.capas - 1, Math.floor(l * 70))] : d.n; hilo('bueno', i, { boq: false }); mira([115, 115, 10], 215 + l * 16, 38, 300, { fov: 28, dy: -235 }); } sello({ linea: ln, grosor: 1.8 }); marco(t, `${k + 1}/4`, c, f);
}
function cierre(t) {
  const l = t - E.cierre; papel(PAPEL); const f = ajusta('GANTRY', 1800); rec(0, 54, W, 480, INK); txt('GANTRY', W / 2, 440, { f: F.b(f * mez(1.2, 1, sale(l / .2))), c: NARANJA, a: 'center', ls: -6 }); const a = palabra('18', 1) - .04, b = palabra('18', 2) - .04; corte('RÓMPELO', 60, 730, (t - a) / .25, { f: F.b(170), c: INK, ls: -6, alto: 180 }); corte('ANTES DE IMPRIMIRLO', 60, 880, (t - b) / .3, { f: F.b(ajusta('ANTES DE IMPRIMIRLO', 1800)), c: INK, ls: -4, alto: 170 });
  if (t >= G.banda) { rec(0, 950, W, 130, NARANJA); txt('PARA EL RETO DE @ADRIAN_DEV', 60, 1034, { f: F.M(44), c: INK }); txt('CALCULIX · ELEGOOSLICER · OPENSCAD · THREE.JS', W - 60, 1031, { f: F.M(27), c: INK, a: 'right' }); } marco(t, 'TODOS LOS DATOS DE ESTE VÍDEO SON CÁLCULOS REALES', INK, PAPEL); if (t > T.total - .4) rec(0, 0, W, H, `rgba(12,11,10,${lim((t - T.total + .4) / .35)})`);
}
const LISTA = [['rompe1', t => rompe(t, 0, 0, T.golpes.crac[0])], ['rompe2', t => rompe(t, 1, E.rompe2, T.golpes.crac[1])], ['rompe3', t => rompe(t, 2, E.rompe3, T.golpes.crac[2])], ['noexiste', noexiste], ['titulo', titulo], ['encargo', encargo], ['modela', modela], ['carga', carga], ['treinta', treinta], ['mejor', mejor], ['imprime', imprime], ['falla', falla], ['mueve', mueve], ['maquinas', maquinas], ['cuatro', cuatro], ['cierre', cierre]];
function pintar(t) { let k = 0; LISTA.forEach(([n], i) => { if (t >= E[n] - 1e-6) k = i; }); hoja = [1, 1, 1, 1, 2, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 11][k]; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; LISTA[k][1](t); subtitulo(t); }
window.listo = listo; window.fotograma = (t, q = .93) => { pintar(t); return lienzo.toDataURL('image/jpeg', q); };
listo.then(() => { const t = new URLSearchParams(location.search).get('t'); if (t !== null) pintar(+t); else if (!navigator.webdriver) { const a = performance.now(); (function r() { pintar(((performance.now() - a) / 1000) % T.total); requestAnimationFrame(r); })(); } }).catch(e => { console.error(e); });
