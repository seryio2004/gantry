// Cómo se ve la geometría: sólida, con aristas, en rayos X o como malla; qué la rodea; y un corte para mirar dentro.
import * as THREE from 'three';
import { lineasDe } from './caras.js';

const $ = id => document.getElementById(id);
const oscuro = matchMedia('(prefers-color-scheme: dark)');

/** Actúa sobre lo marcado con userData.pieza y userData.entorno, venga de donde venga. */
export function crearVista({ scene, renderer, caja, libre, alEntorno }) {
  let aspecto = 'solido', entorno = true, corte = null; const plano = new THREE.Plane(), planos = [plano]; renderer.localClippingEnabled = true;
  const relleno = new THREE.MeshBasicMaterial({ color: '#7d8790', side: THREE.BackSide, clippingPlanes: planos });
  const poner = (m, k, v) => { if (m[k] !== v) { m[k] = v; if (k !== 'wireframe') m.needsUpdate = true; } };
  for (const b of document.querySelectorAll('[data-aspecto]')) b.onclick = () => { aspecto = b.dataset.aspecto; for (const x of document.querySelectorAll('[data-aspecto]')) { x.classList.toggle('selected', x === b); x.setAttribute('aria-pressed', x === b); } };
  $('ver-entorno').onclick = () => { entorno = !entorno; $('ver-entorno').setAttribute('aria-pressed', entorno); vista.aplicar(); alEntorno(); };

  const EJES = { x: 0, y: 1, z: 2 };
  function colocar() {
    if (!corte) return; const b = corte.caja, k = EJES[corte.eje], a = b.min.getComponent(k), c = b.max.getComponent(k), v = a + (c - a) * $('corte-t').value / 1000;
    plano.normal.set(0, 0, 0).setComponent(k, corte.gira ? 1 : -1); plano.constant = corte.gira ? -v : v; $('corte-v').value = `${(v - a).toLocaleString('es-ES', { maximumFractionDigits: 1 })} mm`;
  }
  function ponerCorte(v) { corte = v ? { eje: corte?.eje || 'y', gira: corte?.gira ?? true, caja: caja() } : null; $('ver-corte').setAttribute('aria-pressed', !!corte); $('corte-panel').hidden = !corte; colocar(); }
  $('ver-corte').onclick = () => ponerCorte(!corte); $('corte-t').oninput = colocar; $('corte-gira').onclick = () => { corte.gira = !corte.gira; colocar(); };
  for (const b of document.querySelectorAll('[data-corte]')) b.onclick = () => { corte.eje = b.dataset.corte; for (const x of document.querySelectorAll('[data-corte]')) x.classList.toggle('selected', x === b); colocar(); };

  function hijo(o, clave, crear) { let c = o.userData[clave]; if (!c || c.userData.origen !== o.geometry) { quitar(o, clave); c = crear(); c.userData.origen = o.geometry; c.raycast = () => {}; c.matrixAutoUpdate = false; o.add(c); o.userData[clave] = c; } return c; }
  function quitar(o, clave) { const c = o.userData[clave]; if (!c) return; c.removeFromParent(); if (clave === 'lineas') { c.geometry.dispose(); c.material.dispose(); } delete o.userData[clave]; }
  const vista = {
    get cortando() { return !!corte; }, sinCorte: () => corte && ponerCorte(false),
    /** Se llama antes de dibujar cada fotograma. */
    aplicar() {
      const piezas = []; scene.traverse(o => { if (o.userData.pieza) piezas.push(o); else if (o.userData.entorno) o.visible = entorno; });
      const l = libre();
      for (const o of piezas) {
        const m = o.material, con = !l && (aspecto === 'aristas' || aspecto === 'rayos') && !o.userData.sinLineas;
        if (!l) {
          const x = aspecto === 'rayos'; poner(m, 'transparent', x); m.opacity = x ? .28 : 1; m.depthWrite = !x; poner(m, 'wireframe', aspecto === 'malla'); poner(m, 'polygonOffset', con); m.polygonOffsetFactor = m.polygonOffsetUnits = 1;
          const c = corte && !x && aspecto !== 'malla'; m.clippingPlanes = corte ? planos : null; poner(m, 'side', c ? THREE.FrontSide : THREE.DoubleSide);
          if (c) hijo(o, 'relleno', () => new THREE.Mesh(o.geometry, relleno)).visible = true; else if (o.userData.relleno) o.userData.relleno.visible = false;
        } else if (o.userData.relleno) o.userData.relleno.visible = false;
        if (con) { const c = hijo(o, 'lineas', () => { const q = new THREE.LineSegments(lineasDe(o.geometry), new THREE.LineBasicMaterial()); q.frustumCulled = false; return q; }); c.visible = true; c.material.color.set(oscuro.matches ? '#f2f4f5' : '#20262b'); c.material.clippingPlanes = corte ? planos : null; }
        else if (o.userData.lineas) o.userData.lineas.visible = false;
      }
    },
    soltar(o) { quitar(o, 'lineas'); quitar(o, 'relleno'); },
  };
  return vista;
}
