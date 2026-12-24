// Botón, madera y correa de un bajo o guitarra alrededor del seguro. El origen es el centro del botón y Z = 0, la cara
// inferior del seguro, que descansa sobre la correa.
import * as THREE from 'three';

const DIR = { fondo: [0, -1], abertura: [0, 1], izquierda: [-1, 0], derecha: [1, 0] };
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .7, side: THREE.DoubleSide, ...o });

export function crearAnclaje({ cabeza, cuello, hueco, grosor, angulo, asiento, lado = 'fondo', borde = 17.4, centro = [0, 0], ancho = 50, transparente = false }) {
  const grupo = new THREE.Group(), g = grosor, R = cabeza / 2, r = cuello / 2, sobra = Math.max(0, hueco - g - asiento), metal = mat('#c3c9ce', { metalness: .85, roughness: .28 });
  const fijo = new THREE.Group(); fijo.position.set(centro[0], centro[1], 0); grupo.add(fijo);
  // Perfil del botón: base, cuello y cabeza abombada.
  const V2 = (x, y) => new THREE.Vector2(x, y), z0 = -g, zc = z0 + hueco;
  const perfil = [V2(0, z0), V2(r + 1.2, z0), V2(r + 1.2, z0 + .6), V2(r, z0 + 1.6), V2(r, zc - .5), V2(r + .5, zc), V2(R - .4, zc), V2(R, zc + .4), V2(R, zc + 1.3), V2(R - .7, zc + 2), V2(R * .45, zc + 2.3), V2(R * .42, zc + 1.5), V2(0, zc + 1.2)];
  const boton = new THREE.Mesh(new THREE.LatheGeometry(perfil, 64), metal); boton.rotation.x = Math.PI / 2; boton.castShadow = true;
  if (transparente) Object.assign(metal, { transparent: true, opacity: .35, depthWrite: false });
  const madera = new THREE.Mesh(new THREE.BoxGeometry(96, 84, 14), mat('#8a4b2a', { roughness: .45 })); madera.position.z = z0 - 7; madera.receiveShadow = true;
  fijo.add(boton, madera);
  // El visor puede esconder todo esto para dejar solo el seguro.
  boton.userData.entorno = madera.userData.entorno = true;

  const d = DIR[lado], cuero = mat('#3b2a20', { roughness: .9 }), correa = new THREE.Group(); correa.rotation.z = Math.atan2(d[1], d[0]); grupo.add(correa);
  // Tramo plano, con su ojal alrededor del cuello. En su eje X está el lado del que tira.
  const c = centro[0] * d[0] + centro[1] * d[1], ct = -centro[0] * d[1] + centro[1] * d[0], b = borde, w = ancho / 2, cola = c - 20, s = new THREE.Shape();
  s.moveTo(cola + 12, ct - w * .72); s.lineTo(c + 2, ct - w); s.lineTo(b, ct - w); s.lineTo(b, ct + w); s.lineTo(c + 2, ct + w); s.lineTo(cola + 12, ct + w * .72); s.quadraticCurveTo(cola - 2, ct + w * .5, cola - 2, ct); s.quadraticCurveTo(cola - 2, ct - w * .5, cola + 12, ct - w * .72);
  const ojal = new THREE.Path(); ojal.absarc(c, ct, r + .4, .18, Math.PI * 2 - .18, false); ojal.lineTo(c + r + 8, ct - .3); ojal.lineTo(c + r + 8, ct + .3); s.holes.push(ojal);
  const plano = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: g, bevelEnabled: false, curveSegments: 24 }), cuero); plano.position.z = -g; plano.castShadow = plano.receiveShadow = true; correa.add(plano);
  // Tramo que tira: arco en el borde y luego recto.
  const N = 14, geo = new THREE.BufferGeometry(), pos = new Float32Array((N + 2) * 4 * 3), idx = [];
  for (let i = 0; i <= N; i++) for (const [p, q] of [[0, 1], [1, 3], [3, 2], [2, 0]]) idx.push(i * 4 + p, i * 4 + q, i * 4 + 4 + p, i * 4 + q, i * 4 + 4 + q, i * 4 + 4 + p);
  idx.push((N + 1) * 4, (N + 1) * 4 + 1, (N + 1) * 4 + 2, (N + 1) * 4 + 1, (N + 1) * 4 + 3, (N + 1) * 4 + 2);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
  const tira = new THREE.Mesh(geo, cuero); tira.castShadow = true; tira.frustumCulled = false; correa.add(tira); tira.userData.entorno = plano.userData.entorno = true;
  const flecha = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 16, '#c2281c', 6, 4); correa.add(flecha);

  // k = 0: correa suelta sobre la madera. k = 1: tirando con todo el ángulo.
  function poner(k) {
    const a = THREE.MathUtils.degToRad(angulo) * k, radio = 1.5;
    // El borde superior de la correa se apoya en el filo del seguro y gira alrededor de él.
    for (let i = 0; i <= N + 1; i++) {
      const u = Math.min(i / N, 1) * a, largo = i === N + 1 ? 52 : 0, x = b + radio * Math.sin(u) + largo * Math.cos(a), z = radio * (1 - Math.cos(u)) + largo * Math.sin(a);
      for (const [j, t] of [[0, 0], [2, g]]) for (const m of [0, 1]) pos.set([x + t * Math.sin(u), ct + (m ? w : -w), z - t * Math.cos(u)], (i * 4 + j + m) * 3);
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox();
    fijo.position.z = -sobra * k; // al tirar, el seguro sube hasta tocar la cabeza
    flecha.visible = k > .05; flecha.position.set(b + 40 * Math.cos(a), ct, 40 * Math.sin(a) + 3); flecha.setDirection(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
  }
  poner(0);
  return { grupo, poner };
}
