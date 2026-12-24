// Construye un montaje desde su montaje.json y lo coloca en cualquier instante t (0–1).
// La misma interpretación que hace calculo/tolerancias.py.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { crearAnclaje } from './anclaje.js';

const V = a => new THREE.Vector3(...(a || [0, 0, 0]));
const giro = g => new THREE.Quaternion().setFromEuler(new THREE.Euler(...(g || [0, 0, 0]).map(THREE.MathUtils.degToRad), 'ZYX'));
const COLORES = ['#9aa3ab', '#e2703a', '#4f8fd6', '#5fae6e'];
export const codificar = ruta => ruta.split('/').map(encodeURIComponent).join('/');

function tramo(pasos, t, suave) {
  let i = 0; while (i < pasos.length - 1 && t >= pasos[i + 1].t) i++;
  const a = pasos[i], b = pasos[i + 1] || a; let u = b === a ? 0 : (t - a.t) / Math.max(b.t - a.t, 1e-9);
  if (suave) u = u * u * (3 - 2 * u);
  return [a, b, u];
}
const mezcla = (pasos, t, clave, suave) => { const [a, b, u] = tramo(pasos, t, suave); return V(a[clave]).lerp(V(b[clave]), u); };
const numero = (pasos, t, clave, suave) => { const [a, b, u] = tramo(pasos, t, suave); return (a[clave] ?? 0) + ((b[clave] ?? 0) - (a[clave] ?? 0)) * u; };

function pose(mov, t, suave) {
  const M = new THREE.Matrix4(); if (!mov?.pasos?.length) return M;
  const eje = V(mov.eje), [a, b, u] = tramo(mov.pasos, t, suave), q = giro(a.giro).slerp(giro(b.giro), u);
  const antes = mezcla(mov.pasos, t, 'mover', suave).sub(eje), despues = mezcla(mov.pasos, t, 'llevar', suave).add(eje);
  return M.compose(despues, q, new THREE.Vector3(1, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(antes.x, antes.y, antes.z));
}

function doblador(geometria, f) {
  const pos = geometria.attributes.position, origen = pos.array.slice(), e = { x: 0, y: 1, z: 2 }, peso = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const c = k => origen[i * 3 + e[k]];
    if (!(f.zona || []).every(z => c(z.eje) > (z.min ?? -1e9) && c(z.eje) < (z.max ?? 1e9))) continue;
    const u = Math.max(0, (c(f.eje || 'x') - f.desde) / (f.hasta - f.desde)); peso[i] = u * u * (3 - u) / 2;
  }
  return valor => { for (let i = 0; i < pos.count; i++) if (peso[i]) for (let k = 0; k < 3; k++) pos.array[i * 3 + k] = origen[i * 3 + k] + f.direccion[k] * valor * peso[i]; pos.needsUpdate = true; };
}

function crearExtra(x, grupo, entorno) {
  if (x.tipo === 'anclaje') { const a = crearAnclaje(entorno); grupo.add(a.grupo); return t => { const u = Math.min(1, Math.max(0, (t - x.desde) / (1 - x.desde))); a.poner(u * u * (3 - 2 * u)); }; }
  const mat = o => new THREE.MeshStandardMaterial({ color: x.color || '#4f8fd6', roughness: .5, transparent: o < 1, opacity: o, depthWrite: o >= 1 });
  if (x.tipo === 'caja') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...x.medidas), mat(x.opacidad ?? 1)); m.quaternion.copy(giro(x.giro)); grupo.add(m);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: x.color || '#4f8fd6' })));
    return (t, suave) => { m.visible = numero(x.pasos, t, 'visible', false) > 0; m.position.copy(mezcla(x.pasos, t, 'posicion', suave)); };
  }
  const curva = new THREE.CatmullRomCurve3(x.puntos.map(V), false, 'centripetal'), m = new THREE.Mesh(new THREE.TubeGeometry(curva, 240, x.radio, 12, false), mat(x.tipo === 'flujo' ? .45 : 1)); grupo.add(m);
  if (x.tipo === 'cable') { const total = m.geometry.index.count; return t => m.geometry.setDrawRange(0, Math.floor(total * t / 6) * 6); }
  const bolas = Array.from({ length: x.bolas || 6 }, () => { const b = new THREE.Mesh(new THREE.SphereGeometry(x.radio * 2.6, 14, 10), mat(1)); grupo.add(b); return b; });
  return t => bolas.forEach((b, i) => b.position.copy(curva.getPointAt((t * (x.vueltas || 1) + i / bolas.length) % 1)));
}

export async function cargarMontaje(datos, carpeta) {
  let entorno = null;
  const grupo = new THREE.Group(), piezas = [];
  await Promise.all((datos.piezas || []).map(async (p, i) => {
    const r = await fetch(`archivos/${codificar(carpeta ? `${carpeta}/${p.archivo}` : p.archivo)}`); if (!r.ok) throw new Error(`falta ${p.archivo}`);
    const g = new STLLoader().parse(await r.arrayBuffer());
    // Primero se coloca en su sitio; el movimiento parte de ahí.
    g.applyMatrix4(new THREE.Matrix4().compose(V(p.posicion), giro(p.giro), new THREE.Vector3(1, 1, 1))); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: p.color || COLORES[i % 4], roughness: .56, metalness: .05, side: THREE.DoubleSide }));
    m.castShadow = m.receiveShadow = m.userData.pieza = true; m.matrixAutoUpdate = false; piezas[i] = { ...p, malla: m, dobleces: new Map() };
  }));
  piezas.forEach(p => grupo.add(p.malla));
  const extras = new THREE.Group(); grupo.add(extras);
  let anim = null, moverExtras = [], maquina = null, t = 0;
  const api = {
    grupo, piezas, get maquina() { return maquina; },
    async elegir(a) {
      anim = a; extras.clear(); moverExtras = (a?.extras || []).map(x => crearExtra(x, extras, entorno));
      if (a?.maquina && !maquina) {
        const { createMachine } = await (a.maquina === 'compacta' ? import('./maquinas/compacta.js') : import('./maquinas/larga.js'));
        maquina = createMachine(a.maquina === 'economica'); maquina.guards.visible = false; grupo.add(maquina.master);
      }
      for (const p of piezas) { const f = a?.claves?.[p.id]?.flexion; for (const d of p.dobleces.values()) d(0); if (f && !p.dobleces.has(a.id)) p.dobleces.set(a.id, doblador(p.malla.geometry, f)); }
      api.poner(0);
    },
    /** Medidas del botón y la correa. Rehace la escena sin mover la animación. */
    async entorno(e) { entorno = e; if (anim?.extras?.some(x => x.tipo === 'anclaje')) { const antes = t; await api.elegir(anim); api.poner(antes); } },
    // dt solo lo usan las máquinas, que giran de forma continua.
    poner(nuevo, dt = 0) {
      t = nuevo; if (!anim) return;
      for (const p of piezas) {
        const mov = anim.claves?.[p.id]; p.malla.matrix.copy(pose(mov, t, anim.suave)); p.malla.matrixWorldNeedsUpdate = true;
        if (mov?.flexion) p.dobleces.get(anim.id)?.(numero(mov.flexion.pasos, t, 'valor', anim.suave));
      }
      moverExtras.forEach(f => f(t, anim.suave));
      if (maquina) maquina.step(dt, [0, 1, 2, 4, 5][Math.min(4, Math.floor(t * 5))], dt > 0);
    },
    // Caja que cubre todo el recorrido, para que la cámara no tenga que perseguirlo.
    caja() {
      const b = new THREE.Box3(), antes = t;
      for (const x of anim && !maquina ? [0, .15, .3, .5, .7, .85, 1] : [0]) { api.poner(x); grupo.updateMatrixWorld(true); grupo.traverseVisible(o => { if (o.isMesh) b.expandByObject(o); }); }
      api.poner(antes); return b;
    },
    soltar() { grupo.removeFromParent(); grupo.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose(); }); },
  };
  return api;
}
