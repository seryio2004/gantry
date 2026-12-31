// Cámara sin topes: gira en cualquier sentido, también por debajo, y el zoom va hacia el cursor. Incluye el cubo de orientación.
import * as THREE from 'three';

const Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0), V = () => new THREE.Vector3();
const INICIO = [1, -1.5, 1.15], FOV = 38, PARALELA = 3;
/** Giro de una cámara que mira hacia el centro desde «dir». */
function mirarDesde(dir) {
  const d = V().set(...dir).normalize(), arriba = Math.abs(d.z) > .999 ? new THREE.Vector3(0, Math.sign(d.z), 0) : Z;
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(d, V(), arriba));
}

export function crearCamara(camera, el, { alDoble, tapado = () => 0 } = {}) {
  const ahora = { q: mirarDesde(INICIO), c: V(), d: 100 }, meta = { q: ahora.q.clone(), c: V(), d: 100 }, dedos = new Map();
  let bajo = 0, medida = '', tam = 100, gesto = '', signo = 1, antes = performance.now(), ultimoToque = 0;
  const altoVista = d => 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, el.clientHeight);
  function girar(dx, dy) {
    const k = Math.PI / Math.max(320, Math.min(el.clientWidth, el.clientHeight));
    meta.q.premultiply(new THREE.Quaternion().setFromAxisAngle(Z, -dx * k * signo)).multiply(new THREE.Quaternion().setFromAxisAngle(X, -dy * k)).normalize();
  }
  function mover(dx, dy) { const k = altoVista(meta.d); meta.c.add(V().set(-dx * k, dy * k, 0).applyQuaternion(meta.q)); }
  function acercar(f, x, y) {
    const d = Math.min(tam * 60 * FOV / camera.fov, Math.max(tam * .02, meta.d * f)), r = el.getBoundingClientRect(), k = altoVista(meta.d);
    meta.c.add(V().set((x - r.left - r.width / 2) * k, -(y - r.top - (r.height - bajo) / 2) * k, 0).applyQuaternion(meta.q).multiplyScalar(1 - d / meta.d)); meta.d = d;
  }
  // Boca abajo, el giro horizontal se invierte para que la pieza siga al ratón.
  const fijarSigno = () => { signo = V().set(0, 1, 0).applyQuaternion(meta.q).z < -1e-6 ? -1 : 1; };
  const centro = () => { const p = [...dedos.values()]; return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1 }; };
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId); dedos.set(e.pointerId, { x: e.clientX, y: e.clientY }); fijarSigno();
    gesto = e.pointerType === 'touch' ? 'girar' : e.button || e.shiftKey || e.ctrlKey || e.metaKey ? 'mover' : 'girar';
  });
  el.addEventListener('pointermove', e => {
    const p = dedos.get(e.pointerId); if (!p) return;
    const dos = dedos.size === 2, a = dos && centro(), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (!api.enabled) return;
    if (dos) { const b = centro(); mover(b.x - a.x, b.y - a.y); acercar(a.d / b.d, b.x, b.y); } else if (dedos.size === 1) gesto === 'mover' ? mover(dx, dy) : girar(dx, dy);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => dedos.delete(e.pointerId));
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('wheel', e => { e.preventDefault(); if (api.enabled) acercar(Math.exp(Math.max(-160, Math.min(160, e.deltaY * (e.deltaMode === 1 ? 30 : 1))) * .0016), e.clientX, e.clientY); }, { passive: false });
  el.addEventListener('dblclick', e => { const p = alDoble?.(e); if (p) meta.c.copy(p); });

  const api = {
    enabled: true, get target() { return ahora.c; }, get paralela() { return camera.fov < 10; }, tam: () => tam,
    girar(dx, dy) { fijarSigno(); girar(dx, dy); },
    /** Encuadra una caja. Sin «dir» conserva el giro que tenga la cámara. */
    ver(caja, dir, { animar = true } = {}) {
      if (dir) meta.q.copy(mirarDesde(dir === true ? INICIO : dir));
      if (!caja.isEmpty()) {
        bajo = tapado(); const util = (el.clientHeight - bajo) / Math.max(1, el.clientHeight);
        const m = caja.getSize(V()).multiplyScalar(.5), inv = meta.q.clone().invert(), tv0 = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), tv = tv0 * util, th = tv0 * Math.max(.2, el.clientWidth / Math.max(1, el.clientHeight)); let d = 0;
        for (let i = 0; i < 8; i++) { const p = V().set(i & 1 ? m.x : -m.x, i & 2 ? m.y : -m.y, i & 4 ? m.z : -m.z).applyQuaternion(inv); d = Math.max(d, p.z + Math.max(Math.abs(p.x) / th, Math.abs(p.y) / tv)); }
        tam = Math.max(m.length() * 2, .1); meta.c.copy(caja.getCenter(V())); meta.d = Math.max(d * 1.32, tam * .05);
      }
      if (!animar) { ahora.q.copy(meta.q); ahora.c.copy(meta.c); ahora.d = meta.d; } api.update();
    },
    mirar(dir) { meta.q.copy(mirarDesde(dir)); },
    /** Desplaza la vista con lo que sigue, sin retraso ni perder el giro. */
    acompanar(delta) { meta.c.add(delta); ahora.c.add(delta); },
    ponerParalela(v) { const f = v ? PARALELA : FOV, k = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(f / 2)); camera.fov = f; ahora.d *= k; meta.d *= k; camera.updateProjectionMatrix(); },
    /** Hacia dónde mira, en el espacio de la escena. */
    sentido: () => V().set(0, 0, -1).applyQuaternion(ahora.q),
    update() {
      const t = performance.now(), k = 1 - Math.exp(-Math.min(.1, (t - antes) / 1000) * 20); antes = t; if (!api.enabled) return;
      // Lo que tapa la barra de abajo no cuenta: la pieza queda centrada en el hueco libre.
      bajo = tapado(); const w = el.clientWidth, a = el.clientHeight, m = `${w},${a},${bajo}`; if (m !== medida) { medida = m; if (bajo) camera.setViewOffset(w, a, 0, bajo / 2, w, a); else camera.clearViewOffset(); }
      ahora.q.slerp(meta.q, k); ahora.c.lerp(meta.c, k); ahora.d += (meta.d - ahora.d) * k;
      camera.quaternion.copy(ahora.q); camera.position.set(0, 0, ahora.d).applyQuaternion(ahora.q).add(ahora.c);
      camera.near = Math.max(ahora.d * .004, ahora.d - tam * 8); camera.far = ahora.d + Math.max(tam * 20, 1200); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    },
  };
  return api;
}

// Cada cara: nombre, normal, derecha y arriba en ejes de la escena.
const CARAS = [['Frente', [0, -1, 0], [1, 0, 0], [0, 0, 1]], ['Detrás', [0, 1, 0], [-1, 0, 0], [0, 0, 1]], ['Derecha', [1, 0, 0], [0, 1, 0], [0, 0, 1]], ['Izquierda', [-1, 0, 0], [0, -1, 0], [0, 0, 1]], ['Arriba', [0, 0, 1], [1, 0, 0], [0, 1, 0]], ['Abajo', [0, 0, -1], [1, 0, 0], [0, -1, 0]]];
/** Cubo que gira con la vista: clic en una cara para mirarla de frente, o arrastrar para girar. */
export function crearCubo(sitio, camera, camara) {
  let movido = false, ultimo = '', p = null; const MEDIO = 30;
  const caras = CARAS.map(([nombre, n, d, a]) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = nombre; b.setAttribute('aria-label', `Ver desde ${{ Frente: 'el frente', Detrás: 'detrás', Derecha: 'la derecha', Izquierda: 'la izquierda', Arriba: 'arriba', Abajo: 'abajo' }[nombre]}`);
    b.onclick = () => { if (!movido) camara.mirar(n); }; sitio.append(b); return { b, n: V().set(...n), d: V().set(...d), a: V().set(...a) };
  });
  sitio.addEventListener('pointerdown', e => { p = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }; movido = false; });
  addEventListener('pointermove', e => { if (!p) return; if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 4) movido = true; if (movido) camara.girar((e.clientX - p.x) * 2.5, (e.clientY - p.y) * 2.5); p.x = e.clientX; p.y = e.clientY; });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { p = null; });
  return () => {
    const clave = camera.quaternion.toArray().map(x => x.toFixed(4)).join(); if (clave === ultimo) return; ultimo = clave;
    const inv = camera.quaternion.clone().invert(), css = v => { const c = v.clone().applyQuaternion(inv); return [c.x, -c.y, c.z]; };
    for (const f of caras) {
      const n = css(f.n), d = css(f.d), a = css(f.a);
      f.b.style.transform = `matrix3d(${[...d, 0, -a[0], -a[1], -a[2], 0, ...n, 0, ...n.map(x => x * MEDIO), 1].map(x => x.toFixed(5)).join()})`; f.b.style.visibility = n[2] > .02 ? 'visible' : 'hidden'; f.b.style.filter = `brightness(${(.86 + .14 * n[2]).toFixed(3)})`;
    }
  };
}
