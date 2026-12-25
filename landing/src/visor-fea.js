// Visor 3D, cargado bajo demanda: fases STL de OpenSCAD y malla real de CalculiX (tension.fea.gz).
// Cámara ortográfica, sin giro automático. Solo se dibuja cuando cambia algo.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { leerGzip, porFotograma } from './lienzo.js';
import { BANDAS_FEA } from './bandas.js';
import { leerMalla, verticeCercano } from './malla.js';

const VISTAS = { iso: [58, 24], alzado: [90, 0], planta: [90, 90] };
const FASES = ['f1.stl', 'f2.stl', 'f3.stl', 'f4.stl'];
const AMPLIADA = 36;
const N = BANDAS_FEA.length;

// Los tres dibujan la posición guardada más su desplazamiento, escalado en la tarjeta gráfica.
const DEFORMA = 'uniform float mult; attribute vec3 disp;';
const EN_PANTALLA = 'projectionMatrix * modelViewMatrix * vec4(position + disp * mult, 1.0)';

export async function crearVisor3D(canvas, dossier, callbacks = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch {
    callbacks.onError?.('Este navegador no puede dibujar en 3D (falta WebGL).', './datos/f4.stl');
    return null;
  }
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  const luz = new THREE.DirectionalLight(0xffffff, 2.2);
  const luz2 = new THREE.DirectionalLight(0xffffff, 0.8);
  scene.add(new THREE.AmbientLight(0xffffff, 0.5), luz, luz2);
  const cadGroup = new THREE.Group();
  const feaGroup = new THREE.Group();
  scene.add(cadGroup, feaGroup);

  let mode = 'cad';
  let phase = 3;
  const kgInforme = dossier.pieza.carga_objetivo_kg;
  let cargaKg = kgInforme;
  let amplificar = true;
  let [az, el] = VISTAS.iso;
  const { largo, ancho, alto } = dossier.pieza.dimensiones_mm;
  const centro = new THREE.Vector3(largo / 2, ancho / 2, alto / 2);

  const uniformes = {
    mult: { value: 0 },
    ratio: { value: 1 },
    techo: { value: dossier.tension.resistencia },
    // Los colores van tal cual a la pantalla para que coincidan con la leyenda.
    bandas: { value: BANDAS_FEA.map(h => new THREE.Color().setStyle(h, THREE.LinearSRGBColorSpace)) },
  };
  let critico = null;

  // ¿Hay malla entre el vértice señalado y la cámara? Entonces el color que se ve bajo el aro es de otra superficie.
  function tapado(dir) {
    const { pos, disp, nv } = critico.datos;
    const m = uniformes.mult.value;
    const u = new THREE.Vector3().crossVectors(cam.up, dir).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u);
    const o = critico.p.clone().addScaledVector(critico.d, m);
    const [ou, ov, od] = [o.dot(u), o.dot(v), o.dot(dir)];
    const a = [0, 0, 0];
    const b = [0, 0, 0];
    const c = [0, 0, 0];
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

    const a = THREE.MathUtils.degToRad(az);
    const b = THREE.MathUtils.degToRad(el);
    // Medio ancho y medio alto que ocupa la caja de la pieza desde este ángulo, con algo de aire.
    const semi = [largo / 2, ancho / 2, alto / 2];
    const mx = Math.abs(Math.sin(a)) * semi[0] + Math.abs(Math.cos(a)) * semi[1];
    const my = (Math.abs(Math.cos(a)) * semi[0] + Math.abs(Math.sin(a)) * semi[1]) * Math.abs(Math.sin(b)) + Math.cos(b) * semi[2];
    const medio = Math.max(my, (mx * h) / w) * 1.14;
    const k = [medio * (w / h), medio];
    [cam.left, cam.right, cam.top, cam.bottom] = [-k[0], k[0], k[1], -k[1]];
    cam.updateProjectionMatrix();

    // El «arriba» se calcula para que la planta exacta no se quede sin orientación.
    cam.up.set(-Math.cos(a) * Math.sin(b), -Math.sin(a) * Math.sin(b), Math.cos(b));
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b));
    cam.position.copy(centro).addScaledVector(dir, 400);
    cam.lookAt(centro);
    luz.position.copy(cam.position).add(new THREE.Vector3(80, 60, 260));
    luz2.position.copy(cam.position).add(new THREE.Vector3(-260, 60, -60));
    renderer.render(scene, cam);

    if (critico && mode === 'fea') {
      cam.updateMatrixWorld();
      const p = critico.p.clone().addScaledVector(critico.d, uniformes.mult.value).project(cam);
      callbacks.onCritico?.({ x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, tapado: tapado(dir) });
    }
  }
  const redibujar = porFotograma(render);

  let cad = null;
  function asegurarCad() {
    cad ??= (async () => {
      callbacks.onLoading?.('Leyendo el modelo, 63 KB');
      const cargador = new STLLoader();
      const geos = await Promise.all(FASES.map(async f => {
        const res = await fetch(`./datos/${f}`);
        if (!res.ok) throw new Error(`${f}, HTTP ${res.status}`);
        return cargador.parse(await res.arrayBuffer());
      }));
      const solido = new THREE.MeshLambertMaterial({ color: 0x9a9a9a, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const vieja = new THREE.LineBasicMaterial({ color: 0xffffff });
      const nueva = new THREE.LineBasicMaterial({ color: 0xff4500 });
      let previas = [];
      geos.forEach((geo, i) => {
        // En naranja, solo las aristas que no estaban en la fase anterior.
        const pos = new THREE.EdgesGeometry(geo, 22).attributes.position;
        const tramos = [];
        for (let j = 0; j < pos.count; j += 2) tramos.push([new THREE.Vector3().fromBufferAttribute(pos, j), new THREE.Vector3().fromBufferAttribute(pos, j + 1)]);
        const estaba = ([a, b]) => previas.some(([c, d]) => {
          const linea = new THREE.Line3(c, d);
          const q = new THREE.Vector3();
          return [a, b].every(p => linea.closestPointToPoint(p, true, q).distanceTo(p) < 0.02);
        });
        const grupo = new THREE.Group();
        grupo.add(new THREE.Mesh(geo, solido));
        const reparto = [[], []];
        for (const t of tramos) reparto[i && !estaba(t) ? 1 : 0].push(...t);
        reparto.forEach((pts, k) => { if (pts.length) grupo.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), k ? nueva : vieja)); });
        grupo.visible = i === phase;
        cadGroup.add(grupo);
        previas = tramos;
      });
      callbacks.onLoading?.(null);
    })().catch(err => {
      cad = null;
      callbacks.onError?.(`No se ha podido leer el modelo (${err.message}).`, './datos/f4.stl');
    });
    return cad;
  }

  let fea = null;
  function asegurarFea() {
    fea ??= (async () => {
      callbacks.onLoading?.('Leyendo la malla de CalculiX, 1,1 MB');
      const [buf, bufA] = await Promise.all([leerGzip('./datos/tension.fea.gz'), leerGzip('./datos/tension.aristas.gz')]);
      const datos = leerMalla(buf);
      const { pos, disp, mpa } = datos;

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('disp', new THREE.BufferAttribute(disp, 3));
      geo.setAttribute('mpa', new THREE.BufferAttribute(mpa, 1));
      const malla = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: uniformes,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        vertexShader: `${DEFORMA} attribute float mpa; varying float v; void main() { v = mpa; gl_Position = ${EN_PANTALLA}; }`,
        fragmentShader: `uniform float ratio; uniform float techo; uniform vec3 bandas[${N}]; varying float v; void main() { int b = int(clamp(floor(v * ratio / techo * ${N}.0), 0.0, ${N - 1}.0)); vec3 c = bandas[0]; for (int i = 1; i < ${N}; i++) if (i == b) c = bandas[i]; gl_FragColor = vec4(c, 1.0); }`,
      }));
      malla.frustumCulled = false;

      // Aristas vivas de la misma malla, para leer la forma sin sombrear los colores.
      const as = new Int16Array(bufA);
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
        vertexShader: `${DEFORMA} void main() { gl_Position = ${EN_PANTALLA}; }`,
        fragmentShader: 'void main() { gl_FragColor = vec4(vec3(0.745), 1.0); }',
      }));
      aristas.frustumCulled = false;
      feaGroup.add(malla, aristas);

      // El vértice que se señala: el más cercano al punto crítico del informe.
      const { i: v } = verticeCercano(datos, dossier.tension.punto_critico);
      critico = { p: new THREE.Vector3().fromArray(pos, v * 3), d: new THREE.Vector3().fromArray(disp, v * 3), datos };
      callbacks.onLoading?.(null);
    })().catch(err => {
      fea = null;
      callbacks.onError?.(`No se ha podido leer la malla de tensiones (${err.message}).`, './datos/tension.fea.gz');
    });
    return fea;
  }

  function escalar() {
    const ratio = cargaKg / kgInforme;
    uniformes.ratio.value = ratio;
    uniformes.mult.value = ratio * (amplificar ? AMPLIADA : 1);
    redibujar();
  }

  let arrastre = null;
  const girar = (dx, dy) => {
    az -= dx;
    el = Math.max(-90, Math.min(90, el + dy));
    callbacks.onGirar?.();
    redibujar();
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.button) return;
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
    const g = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (!g || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    girar(...g);
  });

  const ro = new ResizeObserver(redibujar);
  ro.observe(canvas);
  canvas.addEventListener('webglcontextrestored', redibujar);
  escalar();

  return {
    async setMode(next) {
      mode = next;
      cadGroup.visible = mode === 'cad';
      feaGroup.visible = mode === 'fea';
      await (mode === 'cad' ? asegurarCad() : asegurarFea());
      redibujar();
    },
    setPhase(p) {
      phase = Math.max(0, Math.min(3, p));
      cadGroup.children.forEach((g, i) => { g.visible = i === phase; });
      redibujar();
    },
    setCarga(kg) { cargaKg = Math.max(0, kg); escalar(); },
    setAmplificar(si) { amplificar = Boolean(si); escalar(); },
    setVista(v) { [az, el] = VISTAS[v] || VISTAS.iso; redibujar(); },
    redraw: redibujar,
    destroy() { ro.disconnect(); renderer.dispose(); },
  };
}
