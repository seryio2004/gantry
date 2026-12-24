// Aspecto de imprenta técnica: tonos planos con tramado Bayer, contorno de tinta y bandas de tensión como en los programas de cálculo de los 80.
import * as THREE from 'three';
THREE.ColorManagement.enabled = false;
export const INK = '#0c0b0a', PAPEL = '#ece7db', NARANJA = '#ff4a12', GRIS = '#b9b2a3', ROJO = '#d4141a', AMARILLO = '#ffb100', AZUL = '#1f3fd0';
const v3 = c => new THREE.Color(c);
const SALIDA = `layout(location=0) out highp vec4 o0; layout(location=1) out highp vec4 o1;
 void suelta(vec3 tono,float l,vec3 n,float d,float marca){ o0=vec4(tono,.1+.9*clamp(l/1.5,0.,1.)); o1=vec4(n*marca,d); }`;
const LUZ = `float luzDe(vec3 n){ vec3 L=normalize(vec3(-.62,.80,.55)); return .27+.98*max(dot(mat3(viewMatrix)*n,L),0.)+.12*max(n.z,0.); }`;
export function tinta({ color = NARANJA, bandas = false, luz = 1, plano = false } = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { tono: { value: v3(color) }, bandas: { value: bandas ? 1 : 0 }, fuerza: { value: luz }, plano: { value: plano ? 1 : 0 }, grieta: { value: v3(INK) } },
    vertexShader: `in vec3 color; out vec3 vP; out vec3 vC; out float vD; void main(){ vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; vC=color; vec4 q=viewMatrix*p; vD=-q.z; gl_Position=projectionMatrix*q; }`,
    fragmentShader: `${SALIDA}\n${LUZ} in vec3 vP; in vec3 vC; in float vD; uniform vec3 tono; uniform vec3 grieta; uniform float bandas; uniform float fuerza; uniform float plano;
      vec3 banda(float u){ vec3 c[7]; c[0]=vec3(.925,.906,.859); c[1]=vec3(.98,.86,.58); c[2]=vec3(1.,.72,.20); c[3]=vec3(1.,.49,.10); c[4]=vec3(1.,.29,.07); c[5]=vec3(.83,.08,.10); c[6]=vec3(.40,.02,.12); return c[int(clamp(floor(u*7.),0.,6.))]; }
      void main(){ vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(n,cameraPosition-vP)<0.) n=-n; float l=luzDe(n)*fuerza; vec3 t=tono; float marca=1.;
        if(bandas>.5){ float u=vC.x; t=banda(u); float f=fract(u*7.), w=fwidth(u*7.); if(u*7.>.6&&f<w*1.1) t=vec3(.05); l=max(l,.72); }
        if(vC.y>.5&&bandas>-.5&&bandas!=0.||(bandas==0.&&vC.y>.5&&vC.z<200.)) { t=grieta; l=1.; }
        if(plano>.5) l=1.; suelta(t,l,n,vD,marca); }`,
  });
}
/** Cambia el material de los cordones del G-code por uno que escribe en las dos salidas. */
export function entintarCordones(c) {
  const m = c.malla.material; m.glslVersion = THREE.GLSL3; m.vertexShader = m.vertexShader.replaceAll('attribute ', 'in ').replaceAll('varying ', 'out ').replace('void main(){', 'out float vD; void main(){').replace('gl_Position=projectionMatrix*viewMatrix*mundo;', 'vec4 qq=viewMatrix*mundo; vD=-qq.z; gl_Position=projectionMatrix*qq;');
  m.fragmentShader = `${SALIDA}\n${LUZ} in vec3 vN; in vec3 vC; in vec3 vP; in float vD; uniform float mezcla; uniform vec3 tinte; void main(){ vec3 n=normalize(vN); if(dot(n,cameraPosition-vP)<0.) n=-n; suelta(mix(vC,tinte,mezcla),luzDe(n)*1.05,vec3(0.),vD,0.); }`; m.needsUpdate = true; return c;
}
export function crearImprenta(W, H, S = 2) {
  const lienzo = document.createElement('canvas'), r = new THREE.WebGLRenderer({ canvas: lienzo, alpha: true, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: true }); r.setPixelRatio(1); r.setSize(W * S, H * S, false); r.outputColorSpace = THREE.LinearSRGBColorSpace; r.setClearColor(0, 0);
  const rt = new THREE.WebGLRenderTarget(W * S, H * S, { count: 2, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const post = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, transparent: true, blending: THREE.NoBlending, uniforms: { a: { value: rt.textures[0] }, b: { value: rt.textures[1] }, s: { value: S }, ink: { value: v3(INK) }, papel: { value: v3(PAPEL) }, linea: { value: v3(INK) }, solo: { value: 0 }, grosor: { value: 1.25 }, trama: { value: 4 } },
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; uniform sampler2D a; uniform sampler2D b; uniform float s; uniform vec3 ink; uniform vec3 papel; uniform vec3 linea; uniform float solo; uniform float grosor; uniform float trama; out vec4 o;
      float bayer(ivec2 p){ int x=p.x&7,y=p.y&7,v=0; int q=x^y; v=((q&1)<<5)|((y&1)<<4)|((q&2)<<2)|((y&2)<<1)|((q&4)>>1)|((y&4)>>2); return (float(v)+.5)/64.; }
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(a,p,0), g=texelFetch(b,p,0); int e=int(max(1.,floor(grosor*s+.35))); float borde=0.; ivec2 t=textureSize(a,0)-1;
        for(int i=0;i<4;i++){ ivec2 d=i==0?ivec2(e,0):i==1?ivec2(-e,0):i==2?ivec2(0,e):ivec2(0,-e); ivec2 q=clamp(p+d,ivec2(0),t); vec4 c2=texelFetch(a,q,0), g2=texelFetch(b,q,0);
          if((c.a<.05)!=(c2.a<.05)) borde=1.; else if(c.a>.05){ if(abs(g.w-g2.w)>.018*g.w) borde=1.; if(dot(g.xyz,g.xyz)>.5&&dot(g2.xyz,g2.xyz)>.5&&dot(g.xyz,g2.xyz)<.62) borde=1.; } }
        if(borde>.5){ o=vec4(linea,1.); return; } if(c.a<.05||solo>.5){ o=vec4(0.); return; }
        float l=(c.a-.1)/.9*1.5, k=bayer(ivec2(gl_FragCoord.xy/(trama*s)))-.5; vec3 h=c.rgb; if(l+k*.30<.50) h=mix(h,ink,.86); else if(l+k*.22>1.16) h=mix(h,papel,.55); o=vec4(h,1.); }` });
  const esc = new THREE.Scene(), cam = new THREE.Camera(), tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), post); tri.frustumCulled = false; esc.add(tri);
  return { lienzo, u: post.uniforms, pintar(e, c) { r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(e, c); r.setRenderTarget(null); r.clear(); r.render(esc, cam); return lienzo; } };
}
