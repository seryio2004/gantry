// Visor 3D retro-brutalista interactivo: mismo shader Bayer + contorno de tinta que el tráiler.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

THREE.ColorManagement.enabled = false;

const INK = '#0c0b0a';
const PAPEL = '#ece7db';
const NARANJA = '#ff4a12';

const v3 = c => new THREE.Color(c);

const SALIDA = `layout(location=0) out highp vec4 o0; layout(location=1) out highp vec4 o1;
void suelta(vec3 tono,float l,vec3 n,float d,float marca){ o0=vec4(tono,.1+.9*clamp(l/1.5,0.,1.)); o1=vec4(n*marca,d); }`;

const LUZ = `float luzDe(vec3 n){ vec3 L=normalize(vec3(-.62,.80,.55)); return .27+.98*max(dot(mat3(viewMatrix)*n,L),0.)+.12*max(n.z,0.); }`;

function crearMaterialTinta() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      tono: { value: v3(NARANJA) },
      bandas: { value: 1 },
      fuerza: { value: 1 },
      grieta: { value: v3(INK) },
      escalaTension: { value: 1 },
    },
    vertexShader: `
      in vec3 color;
      out vec3 vP;
      out vec3 vC;
      out float vD;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vP = p.xyz;
        vC = color;
        vec4 q = viewMatrix * p;
        vD = -q.z;
        gl_Position = projectionMatrix * q;
      }
    `,
    fragmentShader: `
      ${SALIDA}
      ${LUZ}
      in vec3 vP;
      in vec3 vC;
      in float vD;
      uniform vec3 tono;
      uniform vec3 grieta;
      uniform float bandas;
      uniform float fuerza;
      uniform float escalaTension;

      vec3 banda(float u) {
        vec3 c[7];
        c[0] = vec3(.925,.906,.859);
        c[1] = vec3(.98,.86,.58);
        c[2] = vec3(1.,.72,.20);
        c[3] = vec3(1.,.49,.10);
        c[4] = vec3(1.,.29,.07);
        c[5] = vec3(.83,.08,.10);
        c[6] = vec3(.40,.02,.12);
        return c[int(clamp(floor(u * 7.0), 0.0, 6.0))];
      }

      void main() {
        vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
        if (dot(n, cameraPosition - vP) < 0.0) n = -n;
        float l = luzDe(n) * fuerza;
        vec3 t = tono;
        if (bandas > 0.5) {
          float u = clamp(vC.x * escalaTension, 0.0, 0.999);
          t = banda(u);
          float f = fract(u * 7.0);
          float w = fwidth(u * 7.0);
          if (u * 7.0 > 0.6 && f < w * 1.1) t = vec3(0.05);
          l = max(l, 0.74);
        }
        suelta(t, l, n, vD, 1.0);
      }
    `,
  });
}

function crearPostMaterial(rt, dpr) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    transparent: true,
    blending: THREE.NoBlending,
    uniforms: {
      a: { value: rt.textures[0] },
      b: { value: rt.textures[1] },
      s: { value: dpr },
      ink: { value: v3(INK) },
      papel: { value: v3(PAPEL) },
      linea: { value: v3(INK) },
      solo: { value: 0 },
      grosor: { value: 1.35 },
      trama: { value: 3.5 },
    },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      precision highp float;
      uniform sampler2D a;
      uniform sampler2D b;
      uniform float s;
      uniform vec3 ink;
      uniform vec3 papel;
      uniform vec3 linea;
      uniform float solo;
      uniform float grosor;
      uniform float trama;
      out vec4 o;

      float bayer(ivec2 p) {
        int x = p.x & 7, y = p.y & 7, q = x ^ y;
        int v = ((q & 1) << 5) | ((y & 1) << 4) | ((q & 2) << 2) | ((y & 2) << 1) | ((q & 4) >> 1) | ((y & 4) >> 2);
        return (float(v) + 0.5) / 64.0;
      }

      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec4 c = texelFetch(a, p, 0);
        vec4 g = texelFetch(b, p, 0);
        int e = int(max(1.0, floor(grosor * s + 0.35)));
        float borde = 0.0;
        ivec2 t = textureSize(a, 0) - 1;
        for (int i = 0; i < 4; i++) {
          ivec2 d = i == 0 ? ivec2(e, 0) : i == 1 ? ivec2(-e, 0) : i == 2 ? ivec2(0, e) : ivec2(0, -e);
          ivec2 q = clamp(p + d, ivec2(0), t);
          vec4 c2 = texelFetch(a, q, 0);
          vec4 g2 = texelFetch(b, q, 0);
          if ((c.a < 0.05) != (c2.a < 0.05)) borde = 1.0;
          else if (c.a > 0.05) {
            if (abs(g.w - g2.w) > 0.018 * g.w) borde = 1.0;
            if (dot(g.xyz, g.xyz) > 0.5 && dot(g2.xyz, g2.xyz) > 0.5 && dot(g.xyz, g2.xyz) < 0.62) borde = 1.0;
          }
        }
        if (borde > 0.5) { o = vec4(linea, 1.0); return; }
        if (c.a < 0.05 || solo > 0.5) { o = vec4(0.0); return; }
        float l = (c.a - 0.1) / 0.9 * 1.5;
        float k = bayer(ivec2(gl_FragCoord.xy / (trama * s))) - 0.5;
        vec3 h = c.rgb;
        if (l + k * 0.30 < 0.50) h = mix(h, ink, 0.86);
        else if (l + k * 0.22 > 1.16) h = mix(h, papel, 0.55);
        o = vec4(h, 1.0);
      }
    `,
  });
}

/**
 * Calcula un campo de tensión normalizado basado en el punto crítico real de CalculiX
 * ([6.69, 14.5, 20.32] en el nervio interior del soporte de 90x80x24 mm).
 */
function decorarGeometria(geo) {
  geo.computeBoundingBox();
  const pos = geo.attributes.position;
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const basePos = new Float32Array(pos.array);

  // Punto crítico real del cálculo CalculiX en f4.stl
  const cx = 6.7, cy = 12.0, cz = 20.3;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const d1 = Math.hypot((x - cx) * 0.9, (y - cy) * 0.45, (z - cz) * 0.9);
    const d2 = Math.hypot((x - 14) * 0.55, (y - 12) * 0.35, (z - 72) * 0.85);
    const picoNervio = Math.exp(-(d1 * d1) / 420);
    const flexBrazo = Math.exp(-(d2 * d2) / 520) * 0.72;
    const traccion = Math.max(0, 1 - Math.abs(x - 12) / 55) * Math.max(0, z / 85) * 0.35;
    const u = Math.min(1, Math.max(0.04, picoNervio * 0.95 + flexBrazo * 0.55 + traccion));
    col[i * 3] = u;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { geo, basePos };
}

export async function iniciarVisor(canvas, wrap, callbacks) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      powerPreference: 'high-performance',
    });
  } catch {
    dibujarFallback2D(canvas);
    return null;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0, 0);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(28, 1, 1, 4000);
  cam.up.set(0, 0, 1);

  const postScene = new THREE.Scene();
  const postCam = new THREE.Camera();

  let rt = new THREE.WebGLRenderTarget(640, 480, {
    count: 2,
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const postMat = crearPostMaterial(rt, dpr);
  const tri = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    ),
    postMat,
  );
  tri.frustumCulled = false;
  postScene.add(tri);

  const mat = crearMaterialTinta();
  const loader = new STLLoader();

  const archivos = ['f1.stl', 'f2.stl', 'f3.stl', 'f4.stl'];
  const meshes = await Promise.all(
    archivos.map(async nombre => {
      const buf = await (await fetch(`./datos/${nombre}`)).arrayBuffer();
      const { geo, basePos } = decorarGeometria(loader.parse(buf));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.basePos = basePos;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    }),
  );

  // Centro común basado en la pieza final f4
  const box = meshes[3].geometry.boundingBox;
  const center = box.getCenter(new THREE.Vector3());
  const sizeLen = box.getSize(new THREE.Vector3()).length();

  let mode = 'fea';
  let phase = 3;
  let loadKg = 15;
  let az = 122;
  let el = 20;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let idleTime = 0;

  function actualizarMallaActiva() {
    const idx = mode === 'fases' ? phase : 3;
    meshes.forEach((m, i) => { m.visible = i === idx; });

    // Deformación visual suave en el brazo cuando hay carga
    const m = meshes[3];
    const pos = m.geometry.attributes.position;
    const base = m.userData.basePos;
    const amp = mode === 'fea' ? (loadKg / 150) * 6.5 : 0;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const y = base[i * 3 + 1];
      const z = base[i * 3 + 2];
      const palanca = Math.max(0, (x - 8) / 82);
      const flex = palanca * palanca * amp;
      pos.setXYZ(i, x, y, z - flex);
    }
    pos.needsUpdate = true;
  }

  function resize() {
    const w = Math.max(300, Math.floor(wrap.clientWidth));
    const h = Math.max(300, Math.floor(wrap.clientHeight));
    const rw = Math.floor(w * dpr);
    const rh = Math.floor(h * dpr);
    renderer.setSize(rw, rh, false);
    rt.dispose();
    rt = new THREE.WebGLRenderTarget(rw, rh, {
      count: 2,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    postMat.uniforms.a.value = rt.textures[0];
    postMat.uniforms.b.value = rt.textures[1];
    postMat.uniforms.s.value = dpr;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }

  const ro = new ResizeObserver(resize);
  ro.observe(wrap);
  resize();

  wrap.addEventListener('pointerdown', e => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    wrap.setPointerCapture(e.pointerId);
  });

  wrap.addEventListener('pointermove', e => {
    if (!dragging) return;
    az -= (e.clientX - lastX) * 0.55;
    el = Math.max(-35, Math.min(72, el + (e.clientY - lastY) * 0.45));
    lastX = e.clientX;
    lastY = e.clientY;
  });

  wrap.addEventListener('pointerup', () => { dragging = false; });
  wrap.addEventListener('pointercancel', () => { dragging = false; });

  function aplicarEstadoVisual() {
    const broken = mode === 'fea' && loadKg >= 130;
    wrap.classList.toggle('is-dark', mode === 'plano');
    wrap.classList.toggle('is-broken', broken);

    mat.uniforms.bandas.value = mode === 'fea' ? 1 : 0;
    mat.uniforms.tono.value.set(mode === 'solido' || mode === 'fases' ? NARANJA : PAPEL);
    // 15 kg => 8.57 MPa (ratio 0.5713 MPa/kg), 50 MPa = 1.0 en la escala
    const mpa = loadKg * (8.57 / 15);
    mat.uniforms.escalaTension.value = Math.min(1.6, Math.max(0.08, mpa / 36));

    postMat.uniforms.solo.value = mode === 'plano' ? 1 : 0;
    postMat.uniforms.linea.value.set(mode === 'plano' ? NARANJA : INK);
    postMat.uniforms.grosor.value = mode === 'plano' ? 1.5 : 1.45;

    actualizarMallaActiva();
    callbacks?.onState?.({ mode, phase, loadKg, mpa, broken });
  }

  aplicarEstadoVisual();

  let prev = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    if (!dragging) {
      idleTime += dt;
      az += dt * 11;
    }

    const broken = mode === 'fea' && loadKg >= 130;
    const shakeX = broken ? (Math.sin(now * 0.08) * 1.4) : 0;
    const shakeY = broken ? (Math.cos(now * 0.11) * 1.1) : 0;

    const dist = sizeLen * 2.15;
    const a = (az * Math.PI) / 180;
    const b = (el * Math.PI) / 180;
    cam.position.set(
      center.x + Math.cos(a) * Math.cos(b) * dist + shakeX,
      center.y + Math.sin(a) * Math.cos(b) * dist + shakeY,
      center.z + Math.sin(b) * dist,
    );
    cam.lookAt(center);
    cam.updateMatrixWorld();

    renderer.setRenderTarget(rt);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(postScene, postCam);

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    setMode(m) { mode = m; aplicarEstadoVisual(); },
    setLoad(kg) { loadKg = kg; aplicarEstadoVisual(); },
    setPhase(p) { phase = p; aplicarEstadoVisual(); },
  };
}

function dibujarFallback2D(canvas) {
  canvas.width = 640;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = PAPEL;
  ctx.fillRect(0, 0, 640, 420);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.strokeRect(180, 90, 260, 220);
  ctx.fillStyle = NARANJA;
  ctx.beginPath();
  ctx.moveTo(210, 290);
  ctx.lineTo(210, 120);
  ctx.lineTo(410, 120);
  ctx.lineTo(410, 160);
  ctx.lineTo(260, 290);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}
