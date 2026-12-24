import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createSmoothPreview } from './smoothing.js';
import { finishes, createFinishMaterial, createGrainTexture, applyFinish } from './materials.js';

const $ = id => document.getElementById(id);
const backgrounds = { dark: '#222831', light: '#eee8dc', blue: '#53677b' };

export function createAppearance({ renderer, scene, camera, controls, key, rim, ambient, getMesh, getMeshes, getMode, getGizmo, restoreGizmo, toast, download, onRenderChange }) {
  const material = createFinishMaterial();
  const hiddenMaterial = new THREE.MeshBasicMaterial({visible: false});
  const previews = new WeakMap();
  const solidMaterial = new THREE.MeshStandardMaterial({color: '#c6cbd2', roughness: .75, side: THREE.DoubleSide});
  const settings = { preset: 'wood', color: finishes.wood.color, roughness: .65, textureScale: 1, textureRotation: 0, relief: .3 };
  const textures = new Map(), pbrMaps = new Map(), textureLoads = new Map();
  const loader = new THREE.TextureLoader();
  const assetRoot = `${import.meta.env.BASE_URL}materials/`;
  let shading = 'material', hdrPromise = null;
  let customTexture = null, customName = '', renderEnabled = false, environment = null, textureRequest = 0;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: .93, metalness: 0 }));
  floor.receiveShadow = true;
  floor.visible = false;
  scene.add(floor, key.target);

  const isRendering = () => getMode() === 'free' && renderEnabled;

  function ensureEnvironment() {
    if (environment) return;
    const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromScene(room, .04);
    room.dispose();
    pmrem.dispose();
    hdrPromise = new HDRLoader().loadAsync(`${assetRoot}studio/environment.hdr`).then(hdr => {
      const generator = new THREE.PMREMGenerator(renderer);
      const loaded = generator.fromEquirectangular(hdr);
      generator.dispose(); hdr.dispose();
      environment.dispose(); environment = loaded;
      refresh();
    }).catch(() => { toast('No se pudo cargar el entorno HDRI.'); });
  }

  function currentMaps() {
    if (customTexture) return {color: customTexture};
    const preset = finishes[settings.preset];
    if (preset.pbr) {
      if (!textureLoads.has(preset.pbr)) {
        const asset = preset.pbr;
        const pending = Promise.all(['color', 'normal', 'roughness'].map(async name => {
          const texture = await loader.loadAsync(`${assetRoot}${asset}/${name}.webp`);
          texture.colorSpace = name === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
          return [name, texture];
        })).then(entries => {
          pbrMaps.set(asset, Object.fromEntries(entries));
          refresh();
        }).catch(error => {
          toast('No se pudo cargar la textura PBR.');
          throw error;
        });
        pending.catch(() => {});
        textureLoads.set(asset, pending);
      }
      return pbrMaps.get(preset.pbr) || null;
    }
    if (!preset.grain) return null;
    if (!textures.has(preset.grain)) textures.set(preset.grain, createGrainTexture(preset.grain, Math.min(8, renderer.capabilities.getMaxAnisotropy())));
    return {color: textures.get(preset.grain)};
  }

  async function ready() {
    ensureEnvironment(); currentMaps();
    await Promise.all([hdrPromise, finishes[settings.preset].pbr && !customTexture ? textureLoads.get(finishes[settings.preset].pbr) : null]);
  }

  function updateSurface(mesh) {
    let {preview,previewSource,previewAngle}=previews.get(mesh)||{};
    const enabled = getMode() === 'free' && shading !== 'solid' && $('smoothSurface').checked;
    const angle = Number($('smoothAngle').value);
    if (enabled && (previewSource !== mesh.geometry || previewAngle !== angle || preview?.parent !== mesh)) {
      if (preview) { preview.removeFromParent(); preview.geometry.dispose(); }
      preview = new THREE.Mesh(createSmoothPreview(mesh.geometry, angle), material);
      preview.name = 'smooth-preview';
      preview.castShadow = true;
      preview.raycast = () => {};
      mesh.add(preview);
      previewSource = mesh.geometry; previewAngle = angle;
    }
    previews.set(mesh,{preview,previewSource,previewAngle});
    if (preview) preview.visible = enabled && preview.parent === mesh;
    mesh.material = enabled ? hiddenMaterial : shading === 'solid' ? solidMaterial : material;
    mesh.castShadow = !enabled;
    $('smoothAngle').disabled = !$('smoothSurface').checked;
  }

  function refresh() {
    const free = getMode() === 'free', render = isRendering(), mesh = getMesh(), meshes=getMeshes();
    document.body.dataset.render = render ? 'true' : 'false';
    document.body.dataset.shading = free ? shading : 'solid';
    document.querySelectorAll('button[data-shading]').forEach(button => {
      const selected = button.dataset.shading === shading;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', selected);
    });
    renderer.toneMapping = free ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    renderer.toneMappingExposure = free ? Number($('exposure').value) : 1;
    if (free) ensureEnvironment();
    scene.environment = free && shading !== 'solid' ? environment.texture : null;
    scene.environmentIntensity = $('lighting').value === 'daylight' ? 1.4 : 1;
    scene.environmentRotation.set(Math.PI / 2, 0, THREE.MathUtils.degToRad(Number($('environmentRotation').value)));
    scene.background = render && $('renderBackground').value !== 'transparent' ? new THREE.Color(backgrounds[$('renderBackground').value]) : null;
    floor.visible = render && $('renderGround').checked && $('renderBackground').value !== 'transparent';
    $('renderGround').disabled = $('renderBackground').value === 'transparent';
    ambient.intensity = free ? .65 : 1.5;
    key.intensity = free ? 2.5 : 2.4;
    rim.intensity = free ? 1.4 : 1;
    key.color.set(free && $('lighting').value === 'warm' ? '#ffd0a0' : '#fff9e9');
    rim.color.set(free && $('lighting').value === 'warm' ? '#ffe9d2' : '#c1dcff');
    if (mesh && free) {
      mesh.geometry.computeBoundingBox();
      const localSize = mesh.geometry.boundingBox.getSize(new THREE.Vector3());
      applyFinish(material, settings, currentMaps(), Math.max(localSize.x, localSize.y, localSize.z));
      for(const object of meshes)updateSurface(object);
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3();for(const object of meshes){object.updateMatrixWorld(true);box.union(new THREE.Box3().setFromObject(object))}const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      const extent = Math.max(size.length(), .1);
      floor.scale.setScalar(extent * 12);
      floor.position.set(center.x, center.y, box.min.z - extent * .002);
      floor.material.color.set(backgrounds[$('renderBackground').value] || '#eee8dc');
      const direction = $('lighting').value === 'daylight' ? [-1, -.8, 2] : [-1.2, -1.5, 2];
      key.position.copy(center).add(new THREE.Vector3(...direction).multiplyScalar(extent));
      key.target.position.copy(center);
      rim.position.copy(center).add(new THREE.Vector3(1.3, 1.2, 1).multiplyScalar(extent));
      Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: Math.max(.001, extent * .01), far: extent * 8 });
      key.shadow.camera.updateProjectionMatrix();
      key.shadow.normalBias = extent * .002;
    } else {
      key.position.set(-130, -170, 280);
      key.target.position.set(0, 0, 0);
      rim.position.set(120, 100, 190);
      Object.assign(key.shadow.camera, { left: -250, right: 250, top: 250, bottom: -250, near: 1, far: 900 });
      key.shadow.camera.updateProjectionMatrix();
      key.shadow.normalBias = 0;
    }
    const preset = finishes[settings.preset];
    $('textureName').textContent = customName || (preset.pbr ? (pbrMaps.has(preset.pbr) ? 'PBR · Poly Haven · 2K' : 'Cargando material PBR…') : preset.grain ? 'Textura del material' : 'Sin textura');
    $('clearTexture').hidden = !customTexture;
  }

  function setRender(value) {
    renderEnabled = value;
    shading = value ? 'render' : 'material';
    refresh();
    onRenderChange(isRendering());
  }

  document.querySelectorAll('button[data-shading]').forEach(button => button.onclick = () => {
    shading = button.dataset.shading;
    renderEnabled = shading === 'render';
    refresh(); onRenderChange(isRendering());
  });
  $('finish').onchange = () => {
    settings.preset = $('finish').value;
    const preset = finishes[settings.preset];
    settings.color = preset.color;
    settings.roughness = preset.roughness;
    $('finishColor').value = settings.color;
    $('roughness').value = settings.roughness;
    $('roughnessValue').value = `${Math.round(settings.roughness * 100)} %`;
    customTexture?.dispose();
    customTexture = null;
    customName = '';
    textureRequest++;
    if (shading === 'solid') shading = 'material';
    refresh();
  };
  $('finishColor').oninput = () => { settings.color = $('finishColor').value; refresh(); };
  $('roughness').oninput = () => {
    settings.roughness = Number($('roughness').value);
    $('roughnessValue').value = `${Math.round(settings.roughness * 100)} %`;
    refresh();
  };
  $('textureScale').oninput = () => {
    settings.textureScale = Number($('textureScale').value);
    $('textureScaleValue').value = `${settings.textureScale}×`;
    refresh();
  };
  $('smoothSurface').onchange = refresh;
  $('smoothAngle').onchange = () => { const value = Number($('smoothAngle').value); if (!Number.isFinite(value) || value < 1 || value > 85) $('smoothAngle').value = 45; refresh(); };
  $('textureRotation').oninput = () => { settings.textureRotation = Number($('textureRotation').value); $('textureRotationValue').value = `${settings.textureRotation}°`; refresh(); };
  $('relief').oninput = () => { settings.relief = Number($('relief').value); $('reliefValue').value = `${Math.round(settings.relief * 100)} %`; refresh(); };
  $('environmentRotation').oninput = refresh;
  $('exposure').oninput = () => { $('exposureValue').value = `${Number($('exposure').value)}×`; refresh(); };
  ['lighting', 'renderBackground', 'renderGround'].forEach(id => $(id).onchange = refresh);
  $('uploadTexture').onclick = () => $('textureFile').click();
  $('textureFile').onchange = async () => {
    const file = $('textureFile').files[0];
    $('textureFile').value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) return toast('Textura PNG, JPG o WebP · máximo 20 MB.');
    const request = ++textureRequest;
    try {
      const image = await createImageBitmap(file);
      const size = Math.min(1, 2048 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * size));
      canvas.height = Math.max(1, Math.round(image.height * size));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      if (request !== textureRequest) return;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      customTexture?.dispose();
      customTexture = texture;
      customName = file.name;
      settings.color = '#ffffff';
      $('finishColor').value = settings.color;
      refresh();
    } catch { toast('No se pudo leer la textura.'); }
  };
  $('clearTexture').onclick = () => {
    textureRequest++;
    customTexture?.dispose();
    customTexture = null;
    customName = '';
    settings.color = finishes[settings.preset].color;
    $('finishColor').value = settings.color;
    refresh();
  };

  $('saveRender').onclick = async () => {
    if (getMode() !== 'free') return;
    const [width, height] = $('renderSize').value.split(',').map(Number);
    const previousShading = shading, previousRender = renderEnabled, previousGizmo = getGizmo(), size = renderer.getSize(new THREE.Vector2());
    const ratio = renderer.getPixelRatio(), aspect = camera.aspect;
    // Preserve vertical framing when exporting to a wider or narrower format.
    const position = camera.position.clone(), target = controls.target.clone();
    const base = $('filename').textContent.replace(/\.(stl|obj)$/i, '');
    const preset = settings.preset;
    const previousControls = controls.enabled;
    const button = $('saveRender');
    button.disabled = true;
    try {
      await ready();
      setRender(true);
      controls.enabled = false;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.position.copy(target).add(position.clone().sub(target).multiplyScalar(Math.max(1, aspect / camera.aspect)));
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const blob = await new Promise(resolve => renderer.domElement.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG vacío');
      download(blob, 'image/png', `${base}-${preset}-${width}x${height}.png`);
      toast('Render PNG guardado.');
    } catch { toast('No se pudo guardar el render. Prueba una resolución menor.'); }
    finally {
      camera.position.copy(position);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(ratio);
      renderer.setSize(size.x, size.y, false);
      shading = previousShading; renderEnabled = previousRender;
      refresh(); onRenderChange(isRendering());
      if (previousGizmo && !previousRender) restoreGizmo(true);
      controls.enabled = previousControls;
      renderer.render(scene, camera);
      button.disabled = false;
    }
  };
  return { material, solidMaterial, hiddenMaterial, refresh, isRendering, setRender };
}
