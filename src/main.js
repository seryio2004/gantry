import './style.css';
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { createIcons, Upload, Box, Maximize, Camera, Download, Plus, Search, ArrowLeft } from 'lucide';
import { splitConnectedComponents } from './components.js';
import { validateGeometry, meshVolume } from './model.js';
import { createAppearance } from './appearance.js';
import { iniciarBiblioteca } from './biblioteca.js';
import { iniciarTaller } from './taller.js';
import { iniciarBanco } from './banco.js';
import { crearCamara, crearCubo } from './camara.js';
import { crearVista } from './vista.js';
createIcons({icons:{Upload,Box,Maximize,Camera,Download,Plus,Search,ArrowLeft}});
const $=id=>document.getElementById(id),viewport=$('viewport');
let renderer;
try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})}catch{viewport.innerHTML='<p>Activa WebGL para usar el visor.</p>';throw new Error('WebGL no disponible')}
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;viewport.prepend(renderer.domElement);
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,1,.01,20000);camera.up.set(0,0,1);
// Doble clic en la pieza: ese punto pasa a ser el centro de giro.
const controls=crearCamara(camera,renderer.domElement,{alDoble:e=>taller?.eligiendo||appearance.isRendering()?null:tocar(e)?.point,tapado:()=>{for(const c of ['.reproductor','.banco-barra','.barra-rotura']){const n=viewport.querySelector(c).offsetHeight;if(n)return n+16}return 0}}),girarCubo=crearCubo($('cubo'),camera,controls);
const ambient=new THREE.HemisphereLight(0xe5f3ff,0x636556,2);scene.add(ambient);
const key=new THREE.DirectionalLight(0xfff9e9,3.4);key.position.set(-130,-170,280);key.castShadow=true;key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-250,right:250,top:250,bottom:-250,near:1,far:900});key.shadow.bias=-.0005;scene.add(key);
const rim=new THREE.DirectionalLight(0xc1dcff,1.8);rim.position.set(120,100,190);scene.add(rim);
const bed=new THREE.Group();scene.add(bed);
// Tramos cortos: las líneas largas que pasan por detrás de la cámara no se dibujan bien en algunas GPU.
const tramos=[];for(let i=-300;i<=300;i+=10)for(let j=-300;j<300;j+=20)tramos.push(i,j,0,i,j+20,0,j,i,0,j+20,i,0);
const freeGrid=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(tramos,3)),new THREE.LineBasicMaterial({color:0x87919a,transparent:true,opacity:.35}));scene.add(freeGrid);
const transform=new TransformControls(camera,renderer.domElement);scene.add(transform.getHelper());transform.addEventListener('dragging-changed',e=>controls.enabled=!e.value);
let parts=[],partId=0,mesh,edges,mode='print',bedSize=[225,225,265],modelColor='#e2703a',gizmo=false,activeTool='translate';
let reemplazar=true,taller=null,banco=null,tarea='ver';const suelo={editar:true};
const oscuro=matchMedia('(prefers-color-scheme: dark)');
const projects={},histories={print:{past:[],future:[]},free:{past:[],future:[]}};
const material=new THREE.MeshStandardMaterial({roughness:.56,metalness:.08,side:THREE.DoubleSide,vertexColors:true});
const appearance=createAppearance({renderer,scene,camera,controls,key,rim,ambient,getMesh:()=>mesh,getMeshes:()=>parts.map(p=>p.mesh),getMode:()=>mode,getGizmo:()=>gizmo,restoreGizmo:setGizmo,toast,download,onRenderChange:render=>{if(render)setGizmo(false);updateEnvironment();for(const part of parts)if(part.edges)part.edges.visible=false;}});
function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('visible'),3000)}
function snapshot(){return{id:mesh.userData.partId,position:mesh.position.toArray(),quaternion:mesh.quaternion.toArray(),scale:mesh.scale.toArray()}}
function restore(s){const part=parts.find(p=>p.id===s.id);if(!part)return;selectPart(part.id,false);mesh.position.fromArray(s.position);mesh.quaternion.fromArray(s.quaternion);mesh.scale.fromArray(s.scale);updateModel()}
function historyButtons(){const h=histories[mode];$('undo').disabled=!h.past.length;$('redo').disabled=!h.future.length}
function remember(){const h=histories[mode];h.past.push(snapshot());if(h.past.length>80)h.past.shift();h.future=[];historyButtons()}
function edit(fn){remember();fn();updateModel()}
function dispose(node){node.traverse(n=>{n.geometry?.dispose();if(n.material && n.material!==material && n.material!==appearance.material && n.material!==appearance.solidMaterial && n.material!==appearance.hiddenMaterial){for(const m of [].concat(n.material))m.dispose()}})}
function buildBed(){for(const child of [...bed.children]){bed.remove(child);dispose(child)}const [x,y,z]=bedSize;
const plate=new THREE.Mesh(new THREE.BoxGeometry(x,y,2),new THREE.MeshStandardMaterial({color:oscuro.matches?0x30363b:0xaeb4b9,roughness:.85}));plate.position.z=-1.05;plate.receiveShadow=true;bed.add(plate);
const points=[];for(let i=-x/2;i<=x/2;i+=10)points.push(i,-y/2,0,i,y/2,0);for(let i=-y/2;i<=y/2;i+=10)points.push(-x/2,i,0,x/2,i,0);
const grid=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(points,3)),new THREE.LineBasicMaterial({color:oscuro.matches?0x7b868d:0x59636b,transparent:true,opacity:.35}));grid.name='grid';bed.add(grid);
const volume=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(x,y,z)),new THREE.LineBasicMaterial({color:oscuro.matches?0xa9b3ba:0x5b666e,transparent:true,opacity:.35}));volume.position.z=z/2;volume.name='bounds';volume.visible=$('bounds').checked;bed.add(volume);updateEnvironment()}
function updateEnvironment(){
  const pieza=!taller?.activo&&!banco?.activo,ver=!!suelo[tarea],render=appearance.isRendering();
  bed.visible=pieza&&mode==='print'&&ver;freeGrid.visible=!render&&ver&&!(pieza&&mode==='print');key.castShadow=mode==='free'||bed.visible;
  $('ver-suelo').textContent=pieza&&mode==='print'?'Cama':'Cuadrícula';$('ver-suelo').setAttribute('aria-pressed',ver);$('ver-suelo').hidden=render;
  $('bedlabel').textContent=bed.visible?`Cama de ${bedSize.join(' × ')} mm`:'';
}
$('ver-suelo').onclick=()=>{suelo[tarea]=!suelo[tarea];appearance.refresh();updateEnvironment()};
function alignModel(){mesh.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(mesh),center=box.getCenter(new THREE.Vector3());mesh.position.x-=center.x;mesh.position.y-=center.y;mesh.position.z-=box.min.z;}
const partColors=['#e2703a','#4f8fd6','#5fae6e','#c9ccd1'];
function renderParts(){
  $('part-count').textContent=`${parts.length} ${parts.length===1?'pieza':'piezas'}`;
  $('parts').replaceChildren(...parts.map(part=>{const button=document.createElement('button');button.className='part-row';button.classList.toggle('selected',part.mesh===mesh);button.setAttribute('aria-pressed',part.mesh===mesh);button.title=part.name;const dot=document.createElement('span');dot.className='part-dot';dot.style.background=part.color;const name=document.createElement('span');name.textContent=part.name;button.append(dot,name);button.onclick=()=>selectForEditing(part.id);return button}));
  $('removePart').disabled=parts.length<2;
}
function selectPart(id,refresh=true){const part=parts.find(p=>p.id===id);if(!part)return;mesh=part.mesh;edges=part.edges;modelColor=part.color;$('filename').textContent=part.name;$('filename').title=part.name;$('filesub').textContent=part.sub;document.querySelectorAll('[data-color]').forEach(b=>b.classList.toggle('selected',b.dataset.color===modelColor));if(gizmo)transform.attach(mesh);renderParts();if(refresh)updateModel();}
function selectForEditing(id){selectPart(id);setGizmo(editando());}
const editando=()=>tarea==='editar'&&!taller?.activo&&!banco?.activo;
function loadGeometry(geometry,name,sub,{append=false,preservePosition=false}={}){
  try{if(geometry.index){const flat=geometry.toNonIndexed();geometry.dispose();geometry=flat}validateGeometry(geometry)}catch(error){geometry.dispose();throw error}
  if(!append){transform.detach();for(const part of parts){scene.remove(part.mesh);dispose(part.mesh)}parts=[];histories[mode]={past:[],future:[]};}
  geometry.computeVertexNormals(); // las del archivo a veces vienen a cero y la pieza saldría negra

  geometry.computeBoundingBox();const pivot=geometry.boundingBox.getCenter(new THREE.Vector3());geometry.translate(-pivot.x,-pivot.y,-pivot.z);
  const id=++partId,color=partColors[parts.length%partColors.length];
  const object=new THREE.Mesh(geometry,mode==='free'?appearance.material:material);object.userData.partId=id;object.userData.pieza=true;object.castShadow=true;object.position.copy(pivot);
  const part={id,mesh:object,edges:null,name,sub,color,pivote:pivot.clone()};parts.push(part);scene.add(object);selectPart(id,false);
  if(mode==='print'&&!preservePosition)alignModel();part.initialPosition=mesh.position.toArray();updateModel();historyButtons();
}
function assemblyBox(){const box=new THREE.Box3();for(const part of parts){part.mesh.updateMatrixWorld(true);box.union(new THREE.Box3().setFromObject(part.mesh))}return box;}
function refreshAll(){const selected=mesh.userData.partId;for(const part of parts){selectPart(part.id,false);updateModel()}selectPart(selected);}
$('removePart').onclick=()=>{if(parts.length<2)return;const id=mesh.userData.partId,part=parts.find(p=>p.id===id);transform.detach();scene.remove(part.mesh);dispose(part.mesh);parts=parts.filter(p=>p!==part);for(const key of ['past','future'])histories[mode][key]=histories[mode][key].filter(s=>s.id!==id);selectPart(parts.at(-1).id);historyButtons();};
let pickStart=null;const raycaster=new THREE.Raycaster();
function tocar(e,lista){const rect=renderer.domElement.getBoundingClientRect();raycaster.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera);if(!lista){lista=[];scene.traverseVisible(o=>{if(o.userData.pieza)lista.push(o)})}return raycaster.intersectObjects(lista,false)[0]}
// Al marcar zonas, la cara que hay bajo el cursor se ilumina antes de hacer clic.
let flota=null;renderer.domElement.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&!e.buttons&&taller?.eligiendo)flota=e});renderer.domElement.addEventListener('pointerleave',()=>{flota=null;taller?.sobre(null)});
renderer.domElement.addEventListener('pointerdown',e=>{pickStart={x:e.clientX,y:e.clientY,transform:!!transform.axis}});
renderer.domElement.addEventListener('pointerup',e=>{if(!pickStart||pickStart.transform||transform.dragging||e.button!==0||Math.hypot(e.clientX-pickStart.x,e.clientY-pickStart.y)>(e.pointerType==='touch'?10:4))return;const hit=tocar(e,parts.map(p=>p.mesh));if(taller.eligiendo)return hit?taller.clic(hit):undefined;if(hit&&mesh.visible&&parts.length>1)selectForEditing(hit.object.userData.partId);});
function updateModel(){mesh.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(mesh),size=box.getSize(new THREE.Vector3());['dx','dy','dz'].forEach((id,i)=>$(id).value=Number(size.getComponent(i).toFixed(3)));$('medidas').textContent=size.toArray().map(v=>v.toLocaleString('es-ES',{maximumFractionDigits:1})).join(' × ');$('scale').value=Number((mesh.scale.x*100).toFixed(3));['px','py','pz'].forEach((id,i)=>$(id).value=Number(mesh.position.getComponent(i).toFixed(3)));['rx','ry','rz'].forEach((id,i)=>$(id).value=Number(THREE.MathUtils.radToDeg(mesh.rotation[['x','y','z'][i]]).toFixed(2)));$('triangles').textContent=(mesh.geometry.attributes.position.count/3).toLocaleString('es-ES');
const transformed=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);$('volume').textContent=`${(meshVolume(transformed)/1000).toLocaleString('es-ES',{maximumFractionDigits:2})} cm³`;
const fits=box.min.x>=-bedSize[0]/2-.01&&box.max.x<=bedSize[0]/2+.01&&box.min.y>=-bedSize[1]/2-.01&&box.max.y<=bedSize[1]/2+.01&&box.min.z>=-.01&&box.max.z<=bedSize[2]+.01;$('fit-title').textContent=!fits?'No cabe':Math.abs(box.min.z)<.01?'Cabe':`Cabe, a ${box.min.z.toFixed(1)} mm de la base`;$('fit-title').classList.toggle('mal',!fits);
const p=transformed.attributes.position,colors=new Float32Array(p.count*3),n=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),v=new THREE.Vector3(),color=new THREE.Color(modelColor),red=new THREE.Color('#f58f76'),limit=-Math.sin(THREE.MathUtils.degToRad(Number($('angle').value)));for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);n.subVectors(b,a).cross(v.subVectors(c,a)).normalize();const over=mode==='print'&&$('overhang').checked&&n.z<limit&&Math.max(a.z,b.z,c.z)>.05;for(let j=0;j<3;j++)(over?red:color).toArray(colors,(i+j)*3)}mesh.geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));transformed.dispose();appearance.refresh();updateEnvironment();}
const cajaActual=()=>banco?.caja()||taller?.caja()||assemblyBox();
const encuadrar=(dir=true,op)=>controls.ver(cajaActual(),dir,op);
function saveProject(){projects[mode]={parts,selected:mesh.userData.partId};}
function switchMode(next){if(next===mode)return;saveProject();vista.sinCorte();transform.detach();if(next==='free'){for(const part of projects.free?.parts||[])dispose(part.mesh);delete projects.free;histories.free={past:[],future:[]}}for(const part of parts)scene.remove(part.mesh);const previous=parts,previousSelected=mesh.userData.partId;mode=next;document.body.dataset.mode=mode;const project=projects[mode];if(project){parts=project.parts;for(const part of parts)scene.add(part.mesh);selectPart(project.selected)}else{parts=[];let copiedSelected;for(const part of previous){loadGeometry(part.mesh.geometry.clone(),part.name,part.sub,{append:true,preservePosition:true});mesh.position.copy(part.mesh.position);mesh.quaternion.copy(part.mesh.quaternion);mesh.scale.copy(part.mesh.scale);parts.at(-1).initialPosition=[...part.initialPosition];if(part.id===previousSelected)copiedSelected=mesh.userData.partId}if(copiedSelected)selectPart(copiedSelected,false);refreshAll()}updateEnvironment();historyButtons();setGizmo(editando());}
function setGizmo(value){if(value&&appearance.isRendering())appearance.setRender(false);gizmo=value;gizmo?transform.attach(mesh):transform.detach();}
transform.addEventListener('mouseDown',remember);transform.addEventListener('objectChange',()=>{if(mesh)updateModel()});transform.addEventListener('mouseUp',()=>{if(mode==='print'&&parts.length===1&&activeTool!=='translate'){alignModel();updateModel()}});
new ResizeObserver(()=>{const w=viewport.clientWidth,h=viewport.clientHeight;if(!w||!h)return;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix()}).observe(viewport);renderer.setAnimationLoop(()=>{if(!viewport.clientWidth)return;taller?.tick(performance.now());banco?.tick(performance.now());controls.update();girarCubo();
  if(flota){const e=flota;flota=null;taller.sobre(taller.eligiendo?tocar(e,parts.map(p=>p.mesh)):null)}
  // Sin cama, la luz acompaña a la cámara: ningún lado queda a oscuras, tampoco por debajo.
  if(mode==='print'&&!bed.visible){const t=controls.tam();key.target.position.copy(controls.target);ambient.intensity=1.05;key.position.set(-.95*t,.8*t,.9*t).applyQuaternion(camera.quaternion).add(controls.target);rim.position.set(1.2*t,-.3*t,.8*t).applyQuaternion(camera.quaternion).add(controls.target)}
  vista.aplicar();renderer.render(scene,camera)});
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{activeTool=b.dataset.tool;transform.setMode(activeTool);setGizmo(true);document.querySelectorAll('[data-tool]').forEach(t=>t.classList.toggle('selected',t===b))});$('fit').onclick=()=>encuadrar(null);$('paralela').onclick=()=>{controls.ponerParalela(!controls.paralela);$('paralela').classList.toggle('active',controls.paralela);$('paralela').setAttribute('aria-pressed',controls.paralela)};
$('undo').onclick=()=>{const h=histories[mode];if(h.past.length){const previous=h.past.pop();selectPart(previous.id,false);h.future.push(snapshot());restore(previous);historyButtons()}};$('redo').onclick=()=>{const h=histories[mode];if(h.future.length){const next=h.future.pop();selectPart(next.id,false);h.past.push(snapshot());restore(next);historyButtons()}};
function setScale(value){const n=Number(value);if(!Number.isFinite(n)||n<.01||n>10000){updateModel();return toast('Escala: 0,01–10000 %.')}edit(()=>{mesh.scale.setScalar(n/100);if(mode==='print'&&parts.length===1)alignModel()})}
$('scale').onchange=e=>setScale(e.target.value);$('scaleDown').onclick=()=>setScale(Math.max(.01,Number($('scale').value)-10));$('scaleUp').onclick=()=>setScale(Math.min(10000,Number($('scale').value)+10));
['dx','dy','dz'].forEach((id,i)=>$(id).onchange=()=>{const requested=Number($(id).value),size=new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).getComponent(i);if(!Number.isFinite(requested)||requested<=0||requested>100000||size<=1e-8){updateModel();return toast('Dimensión no válida.')}edit(()=>{mesh.scale.multiplyScalar(requested/size);if(mode==='print'&&parts.length===1)alignModel()})});
['px','py','pz'].forEach((id,i)=>$(id).onchange=()=>{const value=Number($(id).value);if(!Number.isFinite(value)){updateModel();return}edit(()=>mesh.position.setComponent(i,value))});['rx','ry','rz'].forEach((id,i)=>$(id).onchange=()=>{const value=Number($(id).value);if(!Number.isFinite(value)){updateModel();return}edit(()=>{mesh.rotation[['x','y','z'][i]]=THREE.MathUtils.degToRad(value);if(mode==='print'&&parts.length===1)alignModel()})});
document.querySelectorAll('[data-axis]').forEach(b=>b.onclick=()=>edit(()=>{mesh.rotateOnWorldAxis(new THREE.Vector3(...({x:[1,0,0],y:[0,1,0],z:[0,0,1]}[b.dataset.axis])),Math.PI/2);if(mode==='print'&&parts.length===1)alignModel()}));$('reset').onclick=()=>{edit(()=>{mesh.rotation.set(0,0,0);mesh.scale.setScalar(1);mesh.position.fromArray(parts.find(p=>p.mesh===mesh).initialPosition);if(mode==='print'&&parts.length===1)alignModel()});encuadrar(null)};$('center').onclick=()=>edit(()=>{if(mode==='print')alignModel();else{const center=new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());mesh.position.sub(center)}});$('autoFit').onclick=()=>{edit(()=>{const size=new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());mesh.scale.multiplyScalar(Math.min(...bedSize.map((v,i)=>v/Math.max(size.getComponent(i),1e-8)))*.995);alignModel()});encuadrar(null)};
$('bounds').onchange=()=>bed.getObjectByName('bounds').visible=$('bounds').checked;$('overhang').onchange=refreshAll;$('angle').onchange=()=>{if(Number($('angle').value)<1||Number($('angle').value)>89||!Number.isFinite(Number($('angle').value)))$('angle').value=45;refreshAll()};document.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{modelColor=b.dataset.color;parts.find(p=>p.mesh===mesh).color=modelColor;renderParts();document.querySelectorAll('[data-color]').forEach(s=>s.classList.toggle('selected',s===b));updateModel()});
function updateBed(){const values=['bx','by','bz'].map(id=>Number($(id).value));if(values.some(v=>!Number.isFinite(v)||v<10||v>2000)){['bx','by','bz'].forEach((id,i)=>$(id).value=bedSize[i]);return toast('Volumen: 10–2000 mm por eje.')}bedSize=values;buildBed();updateModel()}
$('printer').onchange=()=>{if($('printer').value==='custom')return;$('printer').value.split(',').forEach((v,i)=>$(['bx','by','bz'][i]).value=v);updateBed()};['bx','by','bz'].forEach(id=>$(id).onchange=()=>{$('printer').value='custom';updateBed()});
function parseOBJ(text){const object=new OBJLoader().parse(text),geometries=[];object.updateMatrixWorld(true);object.traverse(child=>{if(child.isMesh){const g=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone();g.applyMatrix4(child.matrixWorld);for(const key of Object.keys(g.attributes))if(key!=='position')g.deleteAttribute(key);geometries.push(g)}});if(!geometries.length)throw new Error('Sin mallas');return geometries;}
let importQueue=Promise.resolve();
async function readFiles(files){
  const destination=mode;let loaded=0,failed=0;
  for(const file of files){const sources=[],components=[];try{
    const ext=file.name.split('.').pop().toLowerCase();if(!['stl','obj'].includes(ext))throw new Error('Usa STL u OBJ');if(file.size>100*1024*1024)throw new Error('Máximo 100 MB por archivo');const buffer=await file.arrayBuffer();if(destination!==mode){toast('Carga cancelada al cambiar de modo.');return}
    sources.push(...(ext==='stl'?[new STLLoader().parse(buffer)]:parseOBJ(new TextDecoder().decode(buffer))));
    for(const source of sources){validateGeometry(source);components.push(...splitConnectedComponents(source))}
    for(const component of components)validateGeometry(component);
    const primero=reemplazar;reemplazar=false;
    for(let i=0;i<components.length;i++){
      const name=components.length>1?`${file.name} · componente ${i+1}`:file.name;
      loadGeometry(components[i],name,`${(file.size/1024/1024).toFixed(2)} MB · ${ext.toUpperCase()}${components.length>1?` · ${i+1}/${components.length}`:''}`,{append:!(primero&&i===0),preservePosition:true});loaded++;
    }
  }catch(error){for(const component of components)if(!parts.some(p=>p.mesh.geometry===component))component.dispose();failed++;toast(`${file.name}: ${error.message||'No se pudo leer la malla'}`)}finally{sources.forEach(g=>g.dispose())}}
  if(loaded){biblioteca.archivoPropio(parts.length>1?`${parts.length} piezas cargadas`:parts[0].name,files.length===1&&loaded===parts.length?files[0]:null);encuadrar(true,{animar:false});ponerTarea(tarea);if(failed)toast(`${failed} archivo(s) no se pudieron leer.`)}
}
function queueFiles(files){if(document.body.dataset.vista==='biblioteca')reemplazar=true;const batch=Array.from(files);importQueue=importQueue.then(()=>readFiles(batch)).catch(()=>toast('No se pudo completar la carga.'));}
$('upload').onclick=()=>$('file').click();$('file').onchange=()=>{queueFiles($('file').files);$('file').value=''};let dragCount=0;document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('dragenter',e=>{e.preventDefault();if(e.dataTransfer.types.includes('Files')){dragCount++;viewport.classList.add('dragging')}});document.addEventListener('dragleave',()=>{if(--dragCount<=0){dragCount=0;viewport.classList.remove('dragging')}});document.addEventListener('drop',e=>{e.preventDefault();dragCount=0;viewport.classList.remove('dragging');queueFiles(e.dataTransfer.files)});
function download(data,type,name){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function exportMesh(){const group=new THREE.Group();for(const part of parts){part.mesh.updateMatrixWorld(true);const out=new THREE.Mesh(part.mesh.geometry,material);out.matrix.copy(part.mesh.matrixWorld);out.matrixAutoUpdate=false;group.add(out)}group.updateMatrixWorld(true);return group;}
function exportName(){return parts.length>1?'ensamblaje':$('filename').textContent.replace(/\.(stl|obj)$/i,'');}
$('export').onclick=()=>download(new STLExporter().parse(exportMesh(),{binary:true}),'application/octet-stream',exportName()+'-editado.stl');$('exportObj').onclick=()=>download(new OBJExporter().parse(exportMesh()),'text/plain',exportName()+'-editado.obj');$('capture').onclick=()=>{const helper=transform.getHelper(),visible=helper.visible;helper.visible=false;renderer.render(scene,camera);renderer.domElement.toBlob(blob=>{if(blob)download(blob,'image/png',exportName()+'.png')});helper.visible=visible};$('newSketch').onclick=()=>{const type=$('primitive').value;let geometry={box:()=>new THREE.BoxGeometry(50,50,50),sphere:()=>new THREE.SphereGeometry(30,48,32),cylinder:()=>new THREE.CylinderGeometry(25,25,60,48),torus:()=>new THREE.TorusGeometry(30,8,24,64)}[type]();if(type==='cylinder')geometry.rotateX(Math.PI/2);edges=null;loadGeometry(geometry,`${$('primitive').selectedOptions[0].textContent}.stl`,'Boceto · mm',{append:true});encuadrar(null)};
document.addEventListener('keydown',e=>{if(e.target.matches('input,select,textarea'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();$('redo').click()}if(document.body.dataset.vista!=='visor'||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='Escape'){setGizmo(false);taller.escape()}if(e.key.toLowerCase()==='f')encuadrar(null)});
document.body.dataset.mode=mode;buildBed();oscuro.addEventListener('change',buildBed);
const vista=crearVista({scene,renderer,caja:cajaActual,alEntorno:()=>encuadrar(null),libre:()=>mode==='free'});
// ---------- Pestañas: cada una enseña solo lo suyo.
const TAREAS={pieza:[['ver','Pieza'],['resistencia','Resistencia'],['editar','Editar'],['render','Render']],montaje:[['ver','Movimiento'],['resistencia','Resistencia'],['holguras','Holguras']],banco:[]};
function ponerTarea(t){
  const panel=document.body.dataset.panel||'pieza',lista=TAREAS[panel].filter(([k])=>panel!=='montaje'||k==='ver'||(k==='resistencia'?taller.conCorrea:taller.conHolguras));
  if(lista.length&&!lista.some(([k])=>k===t))t='ver';const cambia=t!==tarea;tarea=t;document.body.dataset.tarea=t;
  $('tareas').hidden=lista.length<2;$('tareas').replaceChildren(...lista.map(([k,n])=>{const b=document.createElement('button');b.type='button';b.role='tab';b.textContent=n;b.setAttribute('aria-selected',k===t);b.onclick=()=>{if(k!==tarea)taller.salirDeResultado();ponerTarea(k)};return b}));
  for(const e of document.querySelectorAll('[data-en]'))e.classList.toggle('fuera',!e.dataset.en.split(' ').some(x=>x===`${panel}:${t}`||x===`${panel}:*`));
  $('ver-entorno').hidden=!(panel==='banco'||(panel==='montaje'&&taller.conCorrea));
  switchMode(panel==='pieza'&&t==='render'?'free':'print');if(cambia)vista.sinCorte();setGizmo(editando());appearance.refresh();updateEnvironment();taller.alCambiarTarea(t,cambia);
}
function abrirPieza(buffer,name,sub){
  taller.cancelar();
  const sources=/\.obj$/i.test(name)?parseOBJ(new TextDecoder().decode(buffer)):[new STLLoader().parse(buffer)];
  sources.forEach(validateGeometry);
  const other=mode==='print'?'free':'print';for(const part of projects[other]?.parts||[])dispose(part.mesh);
  delete projects[other];histories[other]={past:[],future:[]};
  sources.forEach((geometry,i)=>loadGeometry(geometry,sources.length>1?`${name} · ${i+1}`:name,sub,{append:i>0,preservePosition:sources.length>1}));
  setGizmo(false);encuadrar(true,{animar:false});
}
taller=iniciarTaller({scene,viewport,toast,pieza:()=>({mesh,pivote:parts.find(p=>p.mesh===mesh).pivote}),
  ocultarPiezas(v){for(const p of parts)p.mesh.visible=!v;if(v)setGizmo(false);updateEnvironment()},
  encuadrar:()=>encuadrar(true,{animar:false}),ponerTarea,tarea:()=>tarea,sentido:()=>controls.sentido(),otrasPiezas:r=>biblioteca.otrasPiezas(r),
  alAbrir:(id,objeto)=>biblioteca.marcarSimulacion(id,objeto),irAEstudio:id=>biblioteca.irAEstudio(id)});
banco=iniciarBanco({scene,camera,viewport,toast,encuadrar:()=>encuadrar(true,{animar:false}),alAbrir:()=>ponerTarea('ver'),
  ocultarPiezas(v){for(const p of parts)p.mesh.visible=!v;if(v)setGizmo(false);updateEnvironment()},
  navegar:(u,r,s)=>biblioteca.ir(u,r,s),recargar:()=>biblioteca.recargar()});
const biblioteca=iniciarBiblioteca({abrirPieza,toast,taller,banco,modoImpresion:()=>{vista.sinCorte();switchMode('print')}});
