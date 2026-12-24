// Reconoce las caras de una malla: un clic elige la cara plana entera, o toda la pared curva de un agujero o un cilindro.
// El mismo criterio que superficie() en calculo/esfuerzo.py: si cambia uno, hay que cambiar el otro.
import * as THREE from 'three';

const PLANA = Math.cos(THREE.MathUtils.degToRad(1)), SUAVE = Math.cos(THREE.MathUtils.degToRad(25)), SALTO = 6;

/** Triángulos y parejas que comparten arista: [triángulo a, triángulo b, vértice i, vértice j]. b = -1 si es un borde. */
function vecinos(g) {
  const p = g.attributes.position.array, ix = g.index?.array, n = (ix ? ix.length : p.length / 3) / 3, ids = new Map(), v = new Uint32Array(n * 3), de = new Uint32Array(n * 3), N = new Float32Array(n * 3), A = new Float32Array(n);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n * 3; i++) { const k = ix ? ix[i] : i, clave = `${p[k * 3]},${p[k * 3 + 1]},${p[k * 3 + 2]}`; let id = ids.get(clave); if (id === undefined) ids.set(clave, id = ids.size); v[i] = id; de[i] = k; }
  for (let t = 0; t < n; t++) { a.fromArray(p, de[t * 3] * 3); b.fromArray(p, de[t * 3 + 1] * 3).sub(a); c.fromArray(p, de[t * 3 + 2] * 3).sub(a); b.cross(c); A[t] = b.length() / 2; b.normalize().toArray(N, t * 3); }
  const aristas = new Map(), total = ids.size;
  for (let t = 0; t < n; t++) for (let j = 0; j < 3; j++) { const x = v[t * 3 + j], y = v[t * 3 + (j + 1) % 3]; if (x === y) continue; const k = Math.min(x, y) * total + Math.max(x, y), e = aristas.get(k); if (!e) aristas.set(k, [t, -1, de[t * 3 + j], de[t * 3 + (j + 1) % 3]]); else e[1] = e[1] === -1 ? t : -2; }
  const cos = (s, t) => N[s * 3] * N[t * 3] + N[s * 3 + 1] * N[t * 3 + 1] + N[s * 3 + 2] * N[t * 3 + 2];
  return { n, de, N, A, aristas: [...aristas.values()], cos };
}

/** Líneas de las aristas vivas. Comparte los vértices con la malla, así que se deforman con ella. */
export function lineasDe(g) {
  const { aristas, cos } = vecinos(g), ix = []; for (const [a, b, i, j] of aristas) if (b === -1 || (b >= 0 && cos(a, b) < SUAVE)) ix.push(i, j);
  const l = new THREE.BufferGeometry(); l.setAttribute('position', g.attributes.position); l.setIndex(ix); return l;
}

export function crearCaras(g) {
  const { n, de, N, A, aristas, cos } = vecinos(g), pares = aristas.filter(e => e[1] >= 0);
  const juntar = () => { const r = Uint32Array.from({ length: n }, (_, i) => i), busca = i => { while (r[i] !== i) { r[i] = r[r[i]]; i = r[i]; } return i; }; return { busca, une(a, b) { const x = busca(a), y = busca(b); if (x !== y) r[Math.max(x, y)] = Math.min(x, y); } }; };
  // Primero los trozos planos; luego se unen los que siguen una curva suave y tienen un tamaño parecido. Así una cara
  // plana no se traga el redondeo de su borde, y la pared de un cilindro sale entera.
  const planos = juntar(), zonas = juntar(), area = new Float64Array(n), tri = new Map(), hechas = new Map();
  for (const [a, b] of pares) if (cos(a, b) >= PLANA) { planos.une(a, b); zonas.une(a, b); }
  for (let t = 0; t < n; t++) area[planos.busca(t)] += A[t];
  for (const [a, b] of pares) if (cos(a, b) >= SUAVE) { const x = area[planos.busca(a)], y = area[planos.busca(b)]; if (Math.max(x, y) <= SALTO * Math.min(x, y)) zonas.une(a, b); }
  for (let t = 0; t < n; t++) { const f = zonas.busca(t); if (!tri.has(f)) tri.set(f, []); tri.get(f).push(t); }
  // Piezas sueltas dentro del mismo archivo. Las que se tocan o se solapan cuentan como una.
  const cuerpos = juntar(), cajas = new Map(), P0 = g.attributes.position.array, v = new THREE.Vector3(); for (const [a, b] of pares) cuerpos.une(a, b);
  for (let t = 0; t < n; t++) { const k = cuerpos.busca(t); if (!cajas.has(k)) cajas.set(k, new THREE.Box3()); for (let j = 0; j < 3; j++) cajas.get(k).expandByPoint(v.fromArray(P0, de[t * 3 + j] * 3)); }
  for (let otra = true; otra;) { otra = false; const l = [...cajas]; fuera: for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (l[i][1].clone().expandByScalar(.2).intersectsBox(l[j][1])) { cuerpos.une(l[i][0], l[j][0]); cajas.delete(l[i][0]); cajas.delete(l[j][0]); cajas.set(cuerpos.busca(l[i][0]), l[i][1].union(l[j][1])); otra = true; break fuera; } }
  return {
    piezas: cajas.size, cuerpo: t => cuerpos.busca(t), cajaDe: k => cajas.get(k).clone(),
    /** Todo lo que no es la pieza elegida, para atenuarlo. */
    resto(k) { const pos = []; for (let t = 0; t < n; t++) if (cuerpos.busca(t) !== k) for (let j = 0; j < 3; j++) { const i = de[t * 3 + j] * 3; pos.push(P0[i], P0[i + 1], P0[i + 2]); } return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); },
    /** Cara a la que pertenece un triángulo: geometría para pintarla, área y normal media (corta si la cara se cierra sobre sí misma). */
    de(t) {
      const id = zonas.busca(t); if (hechas.has(id)) return hechas.get(id);
      const T = tri.get(id), pos = new Float32Array(T.length * 9), P = g.attributes.position.array, normal = new THREE.Vector3(); let total = 0;
      T.forEach((x, k) => { for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) pos[k * 9 + j * 3 + c] = P[de[x * 3 + j] * 3 + c]; normal.x += N[x * 3] * A[x]; normal.y += N[x * 3 + 1] * A[x]; normal.z += N[x * 3 + 2] * A[x]; total += A[x]; });
      const r = { id, area: total, normal: normal.divideScalar(total || 1), geometria: new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)) }; hechas.set(id, r); return r;
    },
    soltar() { for (const r of hechas.values()) r.geometria.dispose(); },
  };
}
