// Reproduce una rotura calculada: la pieza se carga, la grieta avanza y los trozos se separan.
import * as THREE from 'three';

const RAMPA = [[.80, .82, .84], [.97, .80, .63], [.93, .49, .24], [.72, .15, .09], [.38, .02, .05]].map(c => new THREE.Color().setRGB(...c, THREE.SRGBColorSpace));
const TABLA = new Float32Array(257 * 3); { const c = new THREE.Color(); for (let i = 0; i <= 256; i++) { const x = i / 64, k = Math.min(3, Math.floor(x)); c.lerpColors(RAMPA[k], RAMPA[k + 1], x - k).toArray(TABLA, i * 3); } }
export const TROZOS = ['#aeb6bd', '#e2703a', '#4f8fd6', '#5fae6e', '#b98ad0', '#d8b13c'];

/** t va de 0 a 1: hasta CARGA sube la fuerza, hasta CORRE avanza la grieta y después se apartan los trozos. */
export const CARGA = .42, CORRE = .72;

export async function cargarRotura(id, r) {
  const res = await fetch(`api/simulaciones/${id}/rotura.bin`); if (!res.ok) throw new Error('No se pudo leer la rotura.');
  const ab = await res.arrayBuffer(), nv = r.vertices, nt = r.triangulos, base = new Float32Array(ab, 0, nv * 3), tri = new Uint32Array(ab, nv * 12, nt * 3), de = new Uint8Array(ab, nv * 12 + nt * 12, nv), q = new Int16Array(ab, nv * 12 + nt * 12 + Math.ceil(nv / 4) * 4);
  const g = new THREE.BufferGeometry(), pos = base.slice(), col = new Float32Array(nv * 3); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(tri, 1)); g.computeBoundingBox();
  const malla = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .82, side: THREE.DoubleSide })); malla.castShadow = true; malla.frustumCulled = false;
  const tam = g.boundingBox.getSize(new THREE.Vector3()), L = Math.max(tam.x, tam.y, tam.z), F = r.cuadros, iPico = F.reduce((m, f, i) => f.newtons > F[m].newtons ? i : m, 0), n = F.length;
  // Deformación visible aunque sea de décimas, sin exagerar las piezas flexibles.
  const maxU = Math.max(...F.slice(0, iPico + 1).map(f => f.escala * 32000)), aumento = Math.min(8, Math.max(1, .04 * L / Math.max(maxU, 1e-6)));
  const colores = TROZOS.map(c => new THREE.Color(c)), M = r.trozos.map(() => new THREE.Matrix4()), giro = new THREE.Quaternion(), eje = new THREE.Vector3(), v3 = new THREE.Vector3(), uno = new THREE.Vector3(1, 1, 1);
  const dir = new THREE.Vector3(...r.direccion);
  const mayor = r.trozos.reduce((m, x, i) => x.volumen > r.trozos[m].volumen ? i : m, 0);
  let color = 'tension';
  function estado(t) { return t <= CARGA ? { a: 0, u: 0, f: t / CARGA } : { ...(() => { const x = Math.min(1, (t - CARGA) / (CORRE - CARGA)) * Math.max(n - 1, 0), a = Math.min(n - 1, Math.floor(x)); return { a, u: x - a }; })(), f: 1 }; }
  return {
    malla, get newtons() { return this.actual; }, actual: 0, mm: 0, L,
    colorear(c) { color = c; },
    poner(t) {
      const { a, u, f } = estado(t), b = Math.min(n - 1, a + 1), A = a * nv * 5, B = b * nv * 5, ea = F[a].escala * (1 - u) * f, eb = F[b].escala * u * f, vuelo = r.parte ? Math.max(0, (t - CORRE) / (1 - CORRE)) : 0, s = vuelo * (2 - vuelo);
      const am = aumento * (1 - Math.min(1, Math.max(0, (t - CARGA) / (CORRE - CARGA)))) + Math.min(1, Math.max(0, (t - CARGA) / (CORRE - CARGA)));
      this.actual = t <= CARGA ? F[0].newtons * f : F[a].newtons * (1 - u) + F[b].newtons * u; this.mm = t <= CARGA ? (F[0].mm || 0) * f : (F[a].mm || 0) * (1 - u) + (F[b].mm || 0) * u; if (vuelo > 0) this.actual = 0;
      r.trozos.forEach((x, k) => {
        if (!x.suelto || !s) { M[k].identity(); return; }
        const fuerza = v3.set(...x.fuerza).lengthSq() > .1 ? v3.clone().normalize() : new THREE.Vector3(x.centro[0] - r.centro[0], x.centro[1] - r.centro[1], x.centro[2] - r.centro[2]).normalize();
        eje.crossVectors(new THREE.Vector3(...x.centro).sub(new THREE.Vector3(...r.centro)), fuerza); if (eje.lengthSq() < 1e-6) eje.set(1, .4, 0); eje.normalize();
        const c = new THREE.Vector3(...x.centro); giro.setFromAxisAngle(eje, s * (.35 + .12 * k)); const lejos = fuerza.multiplyScalar(L * .3 * s);
        M[k].makeTranslation(c.x + lejos.x, c.y + lejos.y, c.z + lejos.z).multiply(new THREE.Matrix4().compose(new THREE.Vector3(), giro, uno)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      });
      // Se queda quieto el trozo más grande y se apartan los demás: así no se sale nada de la pantalla.
      if (s && r.trozos[mayor]?.suelto) { const inv = M[mayor].clone().invert(); for (const x of M) x.premultiply(inv); }
      const vacio = Math.max(0, 1 - s * 2.5);
      for (let i = 0; i < nv; i++) {
        const j = i * 3, x = A + i * 5, y = B + i * 5, e = M[de[i]]?.elements;
        const px = base[j] + (q[x] * ea + q[y] * eb) * am, py = base[j + 1] + (q[x + 1] * ea + q[y + 1] * eb) * am, pz = base[j + 2] + (q[x + 2] * ea + q[y + 2] * eb) * am;
        if (s && e) { pos[j] = e[0] * px + e[4] * py + e[8] * pz + e[12]; pos[j + 1] = e[1] * px + e[5] * py + e[9] * pz + e[13]; pos[j + 2] = e[2] * px + e[6] * py + e[10] * pz + e[14]; } else { pos[j] = px; pos[j + 1] = py; pos[j + 2] = pz; }
        const daño = t <= CARGA ? 0 : (q[x + 3] * (1 - u) + q[y + 3] * u) / 32000, ten = (q[x + 4] * (1 - u) + q[y + 4] * u) / 20000 * f * vacio, k = Math.min(256, Math.max(0, Math.round(ten * 256))) * 3, C = colores[de[i] % 6];
        const w = color === 'trozos' ? 1 : s, grieta = Math.max(0, Math.min(1, (daño - .55) / .35)) * (1 - s * .8);
        col[j] = (TABLA[k] * (1 - w) + C.r * w) * (1 - grieta) + .02 * grieta; col[j + 1] = (TABLA[k + 1] * (1 - w) + C.g * w) * (1 - grieta) + .01 * grieta; col[j + 2] = (TABLA[k + 2] * (1 - w) + C.b * w) * (1 - grieta) + .01 * grieta;
      }
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
      const z = F[a].base.map((v, k) => (v * (1 - u) + F[b].base[k] * u) * f); this.base = z;
    },
    soltar() { malla.removeFromParent(); g.dispose(); malla.material.dispose(); },
  };
}
