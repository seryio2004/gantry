// Dibuja un G-code entero como cordones de plástico. Cada cordón es una copia del mismo prisma; el orden es el de impresión, así que avanzar es dibujar más copias.
import * as THREE from 'three';

export const COLORES = ['#8a949c', '#e2703a', '#f0b27a', '#4f8fd6', '#7f6fd0', '#d6455d', '#2fa7a0', '#9aa3ab', '#b9bfc4', '#c23b22', '#c9ccd1'];

export function leerCapas(buffer, n) {
  const f = k => new Float32Array(buffer, k * n * 4, n), b = k => new Uint8Array(buffer, 24 * n + k * n, n);
  return { n, x0: f(0), y0: f(1), x1: f(2), y1: f(3), z: f(4), t: f(5), tipo: b(0), ancho: b(1), alto: b(2), velocidad: b(3), caudal: b(4) };
}

export function crearCordones(d, { colores = COLORES } = {}) {
  // Sección de seis lados, apoyada en la capa de abajo; el prisma va de 0 a 1 en X.
  const sec = [[.5, 0], [.32, .5], [-.32, .5], [-.5, 0], [-.32, -.5], [.32, -.5]], pos = [], nor = [], idx = [];
  sec.forEach(([y, z], i) => { const [y2, z2] = sec[(i + 1) % 6], k = pos.length / 3, l = Math.hypot(z2 - z, y2 - y), ny = (z2 - z) / l, nz = -(y2 - y) / l; pos.push(0, y, z, 1, y, z, 1, y2, z2, 0, y2, z2); for (let j = 0; j < 4; j++) nor.push(0, ny, nz); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); });
  for (const x of [0, 1]) { const k = pos.length / 3; sec.forEach(([y, z]) => { pos.push(x, y, z); nor.push(x * 2 - 1, 0, 0); }); for (let j = 1; j < 5; j++) idx.push(k, ...x ? [k + j + 1, k + j] : [k + j, k + j + 1]); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  const recta = new Float32Array(d.n * 4), res = new Uint8Array(d.n * 4); for (let i = 0; i < d.n; i++) { recta[i * 4] = d.x0[i]; recta[i * 4 + 1] = d.y0[i]; recta[i * 4 + 2] = d.x1[i]; recta[i * 4 + 3] = d.y1[i]; res[i * 4] = d.tipo[i]; res[i * 4 + 1] = d.ancho[i]; res[i * 4 + 2] = d.alto[i]; }
  const medida = new Uint8Array(d.n * 2); for (let i = 0; i < d.n; i++) { medida[i * 2] = d.velocidad[i]; medida[i * 2 + 1] = d.caudal[i]; }
  g.setAttribute('recta', new THREE.InstancedBufferAttribute(recta, 4)); g.setAttribute('cota', new THREE.InstancedBufferAttribute(d.z, 1)); g.setAttribute('dato', new THREE.InstancedBufferAttribute(res, 4)); g.setAttribute('medida', new THREE.InstancedBufferAttribute(medida, 2)); g.instanceCount = d.n;
  const max = a => { let m = 1; for (let i = 0; i < d.n; i++) if (d.tipo[i] && d.tipo[i] !== 10 && a[i] > m) m = a[i]; return m; };
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { colores: { value: colores.map(c => new THREE.Color(c)) }, modo: { value: 0 }, topes: { value: new THREE.Vector2(max(d.velocidad), max(d.caudal)) }, capaZ: { value: 1e9 }, resalte: { value: 0 }, corte: { value: -1e9 }, luz: { value: new THREE.Vector3(-.45, -.6, .9).normalize() }, tinte: { value: new THREE.Color(0, 0, 0) }, mezcla: { value: 0 } },
    vertexShader: `attribute vec4 recta; attribute float cota; attribute vec4 dato; attribute vec2 medida; uniform vec3 colores[11]; uniform float modo; uniform vec2 topes; uniform float corte; uniform float capaZ; uniform float resalte; varying vec3 vN; varying vec3 vC; varying vec3 vP;
      vec3 rampa(float u){ vec3 a=vec3(.16,.30,.55),b=vec3(.18,.62,.62),c=vec3(.95,.76,.30),e=vec3(.78,.18,.12); return u<.33?mix(a,b,u/.33):u<.66?mix(b,c,(u-.33)/.33):mix(c,e,(u-.66)/.34); }
      void main(){ vec2 v=recta.zw-recta.xy; float l=max(length(v),1e-5); vec2 u=v/l; float w=dato.y*.01, h=dato.z*.01; int t=int(dato.x+.5); bool nada=t==0||t==10||recta.y<corte;
        vec2 p=mix(recta.xy-u*w*.3, recta.zw+u*w*.3, position.x)+vec2(-u.y,u.x)*position.y*w; vec3 q=vec3(p, cota-h*.5+position.z*h);
        if(nada) q=vec3(0.,0.,-1e4);
        vN=normalize(mat3(modelMatrix)*vec3(u*normal.x+vec2(-u.y,u.x)*normal.y, normal.z)); vec4 mundo=modelMatrix*vec4(q,1.); vP=mundo.xyz;
        vC=modo<.5?colores[t]:rampa(clamp(modo<1.5?medida.x/topes.x:medida.y/topes.y,0.,1.)); if(resalte>.0&&cota>capaZ-.001) vC=mix(vC,vec3(1.),resalte);
        gl_Position=projectionMatrix*viewMatrix*mundo; }`,
    fragmentShader: `uniform vec3 luz; uniform vec3 tinte; uniform float mezcla; varying vec3 vN; varying vec3 vC; varying vec3 vP; void main(){ vec3 n=normalize(vN), o=normalize(cameraPosition-vP); if(dot(n,o)<0.) n=-n; float d=max(dot(n,luz),0.), s=pow(max(dot(n,normalize(luz+o)),0.),28.); vec3 c=mix(vC,tinte,mezcla)*(.38+.12*n.z+.72*d)+.16*s; gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
      }`,
  });
  const malla = new THREE.Mesh(g, m); malla.frustumCulled = false;
  return { malla, hasta(i) { g.instanceCount = Math.max(0, Math.min(d.n, i)); }, uniforms: m.uniforms, caja: cajaDe(d), soltar() { g.dispose(); m.dispose(); } };
}
export function cajaDe(d) {
  const c = new THREE.Box3(); for (let i = 0; i < d.n; i++) if (d.tipo[i] && d.tipo[i] < 8) { c.min.set(Math.min(c.min.x, d.x0[i], d.x1[i]), Math.min(c.min.y, d.y0[i], d.y1[i]), 0); c.max.set(Math.max(c.max.x, d.x0[i], d.x1[i]), Math.max(c.max.y, d.y0[i], d.y1[i]), Math.max(c.max.z, d.z[i])); } return c;
}
/** Primer índice con tiempo mayor que t. */
export function enTiempo(d, t) { let a = 0, b = d.n; while (a < b) { const m = (a + b) >> 1; if (d.t[m] <= t) a = m + 1; else b = m; } return a; }
export function crearCama([x0, y0, x1, y1], { claro = 0xb8bdc2, linea = 0x59636b, paso = 10 } = {}) {
  const g = new THREE.Group(), w = x1 - x0, h = y1 - y0, p = new THREE.Mesh(new THREE.BoxGeometry(w, h, 2), new THREE.MeshBasicMaterial({ color: claro })); p.position.set((x0 + x1) / 2, (y0 + y1) / 2, -1.05); g.add(p);
  const l = []; for (let i = 0; i <= w + .1; i += paso) l.push(x0 + i, y0, 0, x0 + i, y1, 0); for (let i = 0; i <= h + .1; i += paso) l.push(x0, y0 + i, 0, x1, y0 + i, 0);
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(l, 3)), new THREE.LineBasicMaterial({ color: linea, transparent: true, opacity: .4 }))); return g;
}
export function crearBoquilla(color = 0x2b3136) {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color, roughness: .4, metalness: .6 }), punta = new THREE.Mesh(new THREE.CylinderGeometry(3, .35, 4, 24), new THREE.MeshStandardMaterial({ color: 0xc9963b, roughness: .35, metalness: .7 })), bloque = new THREE.Mesh(new THREE.BoxGeometry(11, 7, 9), m), disi = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 14, 24), m);
  punta.rotation.x = disi.rotation.x = Math.PI / 2; punta.position.z = 2; bloque.position.z = 8.5; disi.position.z = 20; g.add(punta, bloque, disi); return g;
}
