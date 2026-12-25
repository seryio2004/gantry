// Visor 3D, cargado bajo demanda: modelo STL por fases y malla real de CalculiX (tension.fea.gz).
// Cámara ortográfica a escala fija, sin giro automático. Solo se dibuja cuando cambia algo.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { leerGzip, porFotograma, unaVez, TINTA, GRIS, NARANJA } from './lienzo.js';
import { BANDAS_FEA } from './bandas.js';
import { leerMalla, verticeCercano } from './malla.js';

// «iso» es la vista de referencia: la de la imagen fija y la de Carga. «dorso» enseña el lado del punto crítico.
// La tecla Inicio recupera la de partida.
const VISTAS = { iso: [-52, 22], dorso: [52, 22] };
// Medio alto del encuadre, en mm: en la vista de referencia la pieza ocupa tres cuartos.
const MEDIO = 54.5;
const AMPLIADA = 36;
const N = BANDAS_FEA.length;

const DEFORMA = 'uniform float mult; attribute vec3 disp;';
const EN_PANTALLA = 'projectionMatrix * modelViewMatrix * vec4(p, 1.0)';
// Tono según hacia dónde mira la cara: arriba lo más claro, los costados más oscuros.
const TONO = 'varying vec3 vp; float tono() { vec3 n = normalize(cross(dFdx(vp), dFdy(vp))); vec3 q = n * n; return q.x * 0.84 + q.y * 0.66 + q.z * (n.z > 0.0 ? 1.0 : 0.46); }';
const plano = hex => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const OFFSET = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };

const leerStl = unaVez(async f => {
  const res = await fetch(`./datos/${f}`);
  if (!res.ok) throw new Error(`${f}, HTTP ${res.status}`);
  return res.arrayBuffer();
});
export const leerEnsayo = unaVez(async () => {
  const [malla, aristas] = await Promise.all([leerGzip('./datos/tension.fea.gz'), leerGzip('./datos/tension.aristas.gz')]);
  return { malla: leerMalla(malla), aristas: new Int16Array(aristas) };
});

export function crearVisor3D(canvas, { dimensiones, tension, kgInforme, vista = 'iso', onDibujar } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  const gModelo = new THREE.Group();
  const gEnsayo = new THREE.Group();
  gEnsayo.visible = false;
  scene.add(gModelo, gEnsayo);

  const { largo, ancho, alto } = dimensiones;
  // Se gira alrededor del centro de la silueta, que en una escuadra queda más arriba que el de su caja.
  const centro = new THREE.Vector3(largo / 2, ancho / 2, alto * 0.63);
  const esquinas = [[0, 0], [5, 0], [0, alto], [largo, alto], [largo, alto - 5]].flatMap(([x, z]) => [0, ancho].map(y => new THREE.Vector3(x, y, z).sub(centro)));
  let modo = 'modelo';
  let fase = 3;
  let kg = kgInforme;
  let amplia = true;
  let libre = true;
  // Cada modo recuerda su cámara: volver a la pieza la deja como estaba.
  const camaras = { modelo: [...VISTAS[vista]], ensayo: [...VISTAS[vista]] };

  const uniformes = {
    mult: { value: 0 },
    ratio: { value: 1 },
    techo: { value: tension.resistencia },
    bandas: { value: BANDAS_FEA.map(plano) },
  };
  let datos = null;
  let critico = null;

  function proyectar(p, w, h) {
    const q = p.clone().project(cam);
    return { x: ((q.x + 1) / 2) * w, y: ((1 - q.y) / 2) * h };
  }

  // Punto de la malla más cercano a otro, con su desplazamiento actual, en píxeles del lienzo.
  function puntoMalla(ref) {
    const { i } = ref.v ??= verticeCercano(datos, ref.p);
    const p = new THREE.Vector3().fromArray(datos.pos, i * 3).addScaledVector(new THREE.Vector3().fromArray(datos.disp, i * 3), uniformes.mult.value);
    return { p, ...proyectar(p, canvas.clientWidth, canvas.clientHeight) };
  }

  // ¿Hay malla entre un punto y la cámara? Entonces el color que se ve ahí es de otra superficie.
  function tapado(o) {
    const { pos, disp, nv } = datos;
    const m = uniformes.mult.value;
    const dir = cam.position.clone().sub(centro).normalize();
    const u = new THREE.Vector3().crossVectors(cam.up, dir).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u);
    const [ou, ov, od] = [o.dot(u), o.dot(v), o.dot(dir)];
    const [a, b, c] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < nv; i += 3) {
      for (let k = 0; k < 3; k++) {
        const j = (i + k) * 3;
        const x = pos[j] + disp[j] * m;
        const y = pos[j + 1] + disp[j + 1] * m;
        const z = pos[j + 2] + disp[j + 2] * m;
        a[k] = x * u.x + y * u.y + z * u.z - ou;
        b[k] = x * v.x + y * v.y + z * v.z - ov;
        c[k] = x * dir.x + y * dir.y + z * dir.z - od;
      }
      const w0 = a[1] * b[2] - a[2] * b[1];
      const w1 = a[2] * b[0] - a[0] * b[2];
      const w2 = a[0] * b[1] - a[1] * b[0];
      const s = w0 + w1 + w2;
      // Medio milímetro de margen: las caras que tocan el propio vértice no lo tapan.
      if (s && w0 * s >= 0 && w1 * s >= 0 && w2 * s >= 0 && (w0 * c[0] + w1 * c[1] + w2 * c[2]) / s > 0.5) return true;
    }
    return false;
  }

  function render() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const [az, el] = camaras[modo];
    const a = THREE.MathUtils.degToRad(az);
    const b = THREE.MathUtils.degToRad(el);
    // El «arriba» se calcula para que la vista desde arriba del todo no se quede sin orientación.
    cam.up.set(-Math.cos(a) * Math.sin(b), -Math.sin(a) * Math.sin(b), Math.cos(b));
    // Escala fija, como object-fit: contain sobre la imagen cuadrada. Solo se aleja si en algún ángulo no cupiera.
    const lado = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
    const pide = Math.max(...esquinas.map(p => Math.max(Math.abs(p.dot(cam.up)), (Math.abs(p.dot(lado)) * h) / w))) * 1.04;
    const medio = Math.max(MEDIO * Math.max(1, h / w), pide);
    [cam.left, cam.right, cam.top, cam.bottom] = [(-medio * w) / h, (medio * w) / h, medio, -medio];
    cam.updateProjectionMatrix();
    cam.position.set(Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)).multiplyScalar(400).add(centro);
    cam.lookAt(centro);
    cam.updateMatrixWorld();
    renderer.render(scene, cam);
    if (modo === 'ensayo' && datos) {
      onDibujar?.({
        punto: p => puntoMalla(p),
        critico: () => { const c = puntoMalla(critico); return { x: c.x, y: c.y, tapado: tapado(c.p) }; },
      });
    }
  }
  const redibujar = porFotograma(render);

  /* ---------- Modelo ---------- */
  const solido = new THREE.ShaderMaterial({
    ...OFFSET,
    uniforms: { base: { value: plano('#E6E0D2') } },
    vertexShader: `varying vec3 vp; void main() { vec3 p = position; vp = p; gl_Position = ${EN_PANTALLA}; }`,
    fragmentShader: `uniform vec3 base; ${TONO} void main() { gl_FragColor = vec4(base * tono(), 1.0); }`,
  });
  const linea = hex => new THREE.ShaderMaterial({
    uniforms: { c: { value: plano(hex) } },
    vertexShader: `void main() { vec3 p = position; gl_Position = ${EN_PANTALLA}; }`,
    fragmentShader: 'uniform vec3 c; void main() { gl_FragColor = vec4(c, 1.0); }',
  });
  const [vieja, nueva] = [linea(TINTA), linea(NARANJA)];

  const grupos = new Map();
  const tramosDe = geo => {
    const pos = new THREE.EdgesGeometry(geo, 25).attributes.position;
    return Array.from({ length: pos.count / 2 }, (_, j) => [0, 1].map(k => new THREE.Vector3().fromBufferAttribute(pos, j * 2 + k)));
  };
  // Con `resaltar`, en naranja solo las aristas que no estaban en la fase anterior.
  const asegurarModelo = unaVez(async (n, resaltar) => {
    const cargador = new STLLoader();
    const [geo, antes] = await Promise.all([n, resaltar && n ? n - 1 : null].map(async k => (k === null ? null : cargador.parse(await leerStl(`f${k + 1}.stl`)))));
    const previas = antes ? tramosDe(antes) : [];
    const q = new THREE.Vector3();
    const estaba = t => previas.some(([c, d]) => {
      const l = new THREE.Line3(c, d);
      return t.every(p => l.closestPointToPoint(p, true, q).distanceTo(p) < 0.02);
    });
    const reparto = [[], []];
    for (const t of tramosDe(geo)) reparto[antes && !estaba(t) ? 1 : 0].push(...t);
    const grupo = new THREE.Group();
    grupo.add(new THREE.Mesh(geo, solido));
    reparto.forEach((pts, k) => { if (pts.length) grupo.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), k ? nueva : vieja)); });
    grupos.set(n, grupo);
    gModelo.add(grupo);
  });

  /* ---------- Ensayo ---------- */
  const asegurarEnsayo = unaVez(async () => {
    const e = await leerEnsayo();
    datos = e.malla;
    critico = { p: tension.punto_critico };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(datos.pos, 3));
    geo.setAttribute('disp', new THREE.BufferAttribute(datos.disp, 3));
    geo.setAttribute('mpa', new THREE.BufferAttribute(datos.mpa, 1));
    const malla = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      ...OFFSET,
      uniforms: uniformes,
      vertexShader: `${DEFORMA} attribute float mpa; varying float v; varying vec3 vp; void main() { v = mpa; vec3 p = position + disp * mult; vp = p; gl_Position = ${EN_PANTALLA}; }`,
      fragmentShader: `uniform float ratio; uniform float techo; uniform vec3 bandas[${N}]; varying float v; ${TONO}
        void main() {
          int b = int(clamp(floor(log2(max(v * ratio, 1e-6) / techo) + ${N}.0), 0.0, ${N - 1}.0));
          vec3 c = bandas[0];
          for (int i = 1; i < ${N}; i++) if (i == b) c = bandas[i];
          gl_FragColor = vec4(c * mix(1.0, tono(), 0.7), 1.0);
        }`,
    }));
    // Aristas vivas de la misma malla, deformadas con ella.
    const as = e.aristas;
    const na = as.length / 6;
    const aPos = new Float32Array(na * 3);
    const aDisp = new Float32Array(na * 3);
    for (let i = 0; i < na; i++) {
      for (let k = 0; k < 3; k++) {
        aPos[i * 3 + k] = as[i * 6 + k] / 100;
        aDisp[i * 3 + k] = as[i * 6 + 3 + k] / 10000;
      }
    }
    const geoA = new THREE.BufferGeometry();
    geoA.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
    geoA.setAttribute('disp', new THREE.BufferAttribute(aDisp, 3));
    const aristas = new THREE.LineSegments(geoA, new THREE.ShaderMaterial({
      uniforms: uniformes,
      vertexShader: `${DEFORMA} void main() { vec3 p = position + disp * mult; gl_Position = ${EN_PANTALLA}; }`,
      fragmentShader: `void main() { gl_FragColor = vec4(${plano(TINTA).toArray().map(v => v.toFixed(3)).join(', ')}, 1.0); }`,
    }));
    // La posición sin peso, por detrás: solo asoma donde la pieza se ha movido.
    const original = new THREE.LineSegments(geoA, linea(GRIS));
    original.material.depthTest = false;
    original.material.depthWrite = false;
    original.renderOrder = -1;
    for (const o of [malla, aristas, original]) o.frustumCulled = false;
    gEnsayo.add(original, malla, aristas);
  });

  function escalar() {
    uniformes.ratio.value = kg / kgInforme;
    uniformes.mult.value = (kg / kgInforme) * (amplia ? AMPLIADA : 1);
    redibujar();
  }
  escalar();

  /* ---------- Giro ---------- */
  let arrastre = null;
  const girar = (dx, dy) => {
    const c = camaras[modo];
    c[0] -= dx;
    c[1] = Math.max(-90, Math.min(90, c[1] + dy));
    redibujar();
  };
  const inicio = () => { camaras[modo] = [...VISTAS[vista]]; redibujar(); };
  canvas.addEventListener('pointerdown', e => {
    if (e.button || !libre) return;
    arrastre = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!arrastre) return;
    girar((e.clientX - arrastre[0]) * 0.5, (e.clientY - arrastre[1]) * 0.4);
    arrastre = [e.clientX, e.clientY];
  });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { arrastre = null; });
  canvas.addEventListener('keydown', e => {
    if (!libre || e.ctrlKey || e.metaKey || e.altKey) return;
    const g = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (!g && e.key !== 'Home') return;
    e.preventDefault();
    if (g) girar(...g);
    else inicio();
  });

  new ResizeObserver(redibujar).observe(canvas);
  canvas.addEventListener('webglcontextrestored', redibujar);

  return {
    async verModelo(n = 3, resaltar = false) {
      modo = 'modelo';
      fase = n;
      gModelo.visible = true;
      gEnsayo.visible = false;
      redibujar();
      await asegurarModelo(n, resaltar);
      grupos.forEach((g, k) => { g.visible = k === fase; });
      render();
    },
    // Mientras llega la malla se queda a la vista el modelo, con la misma cámara.
    async verEnsayo() {
      modo = 'ensayo';
      redibujar();
      await asegurarEnsayo();
      if (modo !== 'ensayo') return;
      gModelo.visible = false;
      gEnsayo.visible = true;
      render();
    },
    setCarga(v) { kg = Math.max(0, v); escalar(); },
    setAmplificar(si) { amplia = Boolean(si); escalar(); },
    setLibre(si) { libre = si; if (!si) arrastre = null; },
    redibujar,
  };
}
