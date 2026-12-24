import * as THREE from 'three';

export const finishes = {
  solid: { label: 'Color liso', color: '#b9ef69', roughness: .56, metalness: .08 },
  wood: { label: 'Madera · veta fina', color: '#ffffff', roughness: .65, metalness: 0, pbr: 'fine_grained_wood', clearcoat: .12 },
  walnut: { label: 'Madera · caoba', color: '#ffffff', roughness: .48, metalness: 0, pbr: 'dark_wood', clearcoat: .2 },
  resin: { label: 'Resina', color: '#80c6b6', roughness: .16, metalness: 0, clearcoat: 1, transmission: .38, thickness: 8, ior: 1.49 },
  metal: { label: 'Metal · acero', color: '#b9c2cb', roughness: .28, metalness: 1, grain: 'brushed' },
  gold: { label: 'Metal · latón', color: '#d8ac60', roughness: .25, metalness: 1, grain: 'brushed' },
  ceramic: { label: 'Cerámica', color: '#ede4d5', roughness: .23, metalness: 0, clearcoat: .85, grain: 'ceramic' },
  stone: { label: 'Piedra', color: '#9c9a94', roughness: .88, metalness: 0, grain: 'stone' },
};

// Triplanar PBR projection works on STL meshes without UV coordinates.
const projection = `
varying vec3 vFinishPosition;
varying vec3 vFinishNormal;
uniform mat3 normalMatrix;
uniform float finishScale;
uniform float finishRotation;
vec3 finishWeights() {
  vec3 weights = pow(abs(normalize(vFinishNormal)), vec3(6.0));
  return weights / max(dot(weights, vec3(1.0)), 0.0001);
}
vec2 finishUV(vec2 uv) {
  float c = cos(finishRotation), s = sin(finishRotation);
  return mat2(c, -s, s, c) * uv;
}
vec4 finishSample(sampler2D tex) {
  vec3 weights = finishWeights();
  vec3 p = vFinishPosition * finishScale;
  return texture2D(tex, finishUV(p.yz)) * weights.x
       + texture2D(tex, finishUV(p.xz)) * weights.y
       + texture2D(tex, finishUV(p.xy)) * weights.z;
}
#ifdef USE_NORMALMAP
vec3 finishSurfaceNormal() {
  vec3 p = vFinishPosition * finishScale;
  vec3 weights = finishWeights();
  vec2 nx = (texture2D(normalMap, finishUV(p.yz)).xy * 2.0 - 1.0) * normalScale;
  vec2 ny = (texture2D(normalMap, finishUV(p.xz)).xy * 2.0 - 1.0) * normalScale;
  vec2 nz = (texture2D(normalMap, finishUV(p.xy)).xy * 2.0 - 1.0) * normalScale;
  // Rotate the sampled slopes back into each projection's tangent basis.
  float c = cos(finishRotation), s = sin(finishRotation);
  mat2 inverseRotation = mat2(c, s, -s, c);
  nx = inverseRotation * nx; ny = inverseRotation * ny; nz = inverseRotation * nz;
  vec3 slope = vec3(0.0, nx.x, nx.y) * weights.x
             + vec3(ny.x, 0.0, ny.y) * weights.y
             + vec3(nz.x, nz.y, 0.0) * weights.z;
  vec3 base = normalize(vFinishNormal);
  slope -= base * dot(base, slope);
  return normalize(normalMatrix * normalize(base + slope));
}
#endif
`;

export function createFinishMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide });
  const scale = { value: .02 }, rotation = { value: 0 };
  material.userData.textureScale = scale;
  material.userData.textureRotation = rotation;
  material.onBeforeCompile = shader => {
    shader.uniforms.finishScale = scale;
    shader.uniforms.finishRotation = rotation;
    shader.vertexShader = `varying vec3 vFinishPosition;\nvarying vec3 vFinishNormal;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinishPosition = position;\nvFinishNormal = normal;');
    // Place projection helpers after the map uniforms they reference.
    shader.fragmentShader = shader.fragmentShader.replace('#include <normalmap_pars_fragment>', '#include <normalmap_pars_fragment>\n' + projection);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', '#ifdef USE_MAP\ndiffuseColor *= finishSample(map);\n#endif')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;\n#ifdef USE_ROUGHNESSMAP\nroughnessFactor *= finishSample(roughnessMap).g;\n#endif')
      .replace('#include <normal_fragment_maps>', '#ifdef USE_NORMALMAP\nnormal = finishSurfaceNormal();\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif\n#endif');
  };
  material.customProgramCacheKey = () => 'finish-triplanar-pbr-v2';
  return material;
}

export function createGrainTexture(kind, anisotropy = 1) {
  const size = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d'), pixels = context.createImageData(size, size);
  let seed = 1743;
  const random = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, noise = random();
      let value;
      if (kind === 'brushed') {
        value = 221 + Math.sin(x * 2.4) * 12 + noise * 12;
      } else if (kind === 'stone') {
        value = 183 + noise * 46 + Math.sin(u * 42 + Math.sin(v * 24) * 3) * 19;
      } else {
        value = 240 + noise * 15;
      }
      const i = (y * size + x) * 4;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
      pixels.data[i + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

export function applyFinish(material, settings, maps, modelExtent) {
  const preset = finishes[settings.preset];
  material.color.set(settings.color);
  material.roughness = settings.roughness;
  material.metalness = preset.metalness;
  material.clearcoat = preset.clearcoat || 0;
  material.clearcoatRoughness = .15;
  material.transmission = preset.transmission || 0;
  material.thickness = preset.thickness || 0;
  material.ior = preset.ior || 1.5;
  material.map = maps?.color || null;
  material.roughnessMap = maps?.roughness || null;
  material.normalMap = maps?.normal || null;
  material.normalScale.setScalar(settings.relief ?? .3);
  material.userData.textureScale.value = settings.textureScale / Math.max(modelExtent, .001);
  material.userData.textureRotation.value = THREE.MathUtils.degToRad(settings.textureRotation || 0);
  material.needsUpdate = true;
}
