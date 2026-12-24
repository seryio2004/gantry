import * as T from 'three';
const V=(a)=>new T.Vector3(...a);
const colors={frame:0x344c53,body:0xc2a050,hot:0xf99850,metal:0x91a6b0,dark:0x172b32,teal:0x55cbad,cyan:0x6fdcf2,red:0xff614e,wire:0xe9c861,light:0xd9e5e9,cut:0xd0995e};
export function createMachine(){
 const master=new T.Group(),still=new T.Group(),guards=new T.Group(),motion=new T.Group();
 master.add(still,guards,motion);
 const mat={};for(const [k,color] of Object.entries(colors))mat[k]=new T.MeshStandardMaterial({color,side:T.DoubleSide,roughness:.48,metalness:['metal','light','cut'].includes(k)?.38:.08});
 const m=(g,c,x,y,z,p=still)=>{const a=new T.Mesh(g,typeof c==='string'?mat[c]:c);a.position.set(x,y,z);p.add(a);return a;};
 const b=(x,y,z,a,d,h,c,p)=>m(new T.BoxGeometry(a,d,h),c,x,y,z,p);
 const cyl=(x,y,z,r,d,c,axis='x',p=still,r2=r,start=0,len=Math.PI*2,open=false)=>{
   const a=m(new T.CylinderGeometry(r,r2,d,36,1,open,start,len),c,x,y,z,p);
   if(axis==='x')a.rotation.z=-Math.PI/2;if(axis==='z')a.rotation.x=Math.PI/2;return a;
 };
 const curve=(a)=>new T.CatmullRomCurve3(a.map(V),false,'centripetal');
 const path=(a,r,k,p=still)=>{const c=curve(a);m(new T.TubeGeometry(c,42,r,8,false),k,0,0,0,p);return c;};
 const flat=(pts,c,p=still)=>{const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(pts.flat(),3));g.computeVertexNormals();return m(g,c,0,0,0,p);};
 const metalRing=(x,d,r,th,k,part,start,len)=>{
  const t=[],q=(x,r,h)=>[x,112+r*Math.sin(h),92+r*Math.cos(h)];
  const f=(a,b,c,d)=>t.push(a,b,c,a,c,d);
  for(let i=0;i<32;i++){
   const h=start+i*len/32,j=start+(i+1)*len/32,s=r-th;
   f(q(x,r,h),q(x,r,j),q(x+d,r,j),q(x+d,r,h));
   f(q(x,s,j),q(x,s,h),q(x+d,s,h),q(x+d,s,j));
   f(q(x,r,j),q(x,r,h),q(x,s,h),q(x,s,j));
   f(q(x+d,r,h),q(x+d,r,j),q(x+d,s,j),q(x+d,s,h));
  }
  for(const a of [start,start+len])f(q(x,r,a),q(x+d,r,a),q(x+d,r-th,a),q(x,r-th,a));
  return flat(t,k,part);
 };
 // Compact steel core: 320 x 180 study envelope. No common tray or long bench.
 b(160,105,-6,320,180,12,'body');
 for(const x of [25,294])for(const y of [28,178])b(x,y,-14,23,22,6,'dark');
 b(157,186,63,306,5,112,'frame');
 b(56,112,25,60,78,50,'frame');
 b(277,112,24,28,69,48,'frame');
 for(const x of [107,276])b(x,112,58,14,56,35,'metal');
 cyl(49,112,92,25,54,'dark');cyl(76,112,92,26,12,'metal');cyl(89,112,92,19,15,'frame');
 cyl(103,112,92,19,14,'metal');cyl(115,112,92,11,15,'body');
 metalRing(119,163,23,4,'metal',still,0,Math.PI);
 metalRing(119,163,23,4,'metal',guards,-Math.PI,Math.PI);
 metalRing(226,45,29,6,'hot',still,-.2,3.54);
 metalRing(226,45,29,6,'hot',guards,-3.11,2.88);
 b(251,90,83,42,18,24,'cut');cyl(251,78,83,4.2,40,'light');cyl(270,78,83,4.4,6,'red');
 cyl(254,91,114,3.5,15,'cyan','z');
 cyl(282,112,92,23,10,'metal');cyl(296,112,92,8,19,'body','x',still,17);cyl(307,112,92,5.5,8,'cut');
 // Round reused metal hopper. Front half and a simple cap are hidden in section mode.
 cyl(146,112,169,44,72,'teal','z',still,14,Math.PI/2,Math.PI,true);
 cyl(146,112,169,44,72,'teal','z',guards,14,-Math.PI/2,Math.PI,true);
 cyl(146,112,129,14,18,'metal','z',still,14,Math.PI/2,Math.PI,true);
 cyl(146,112,129,14,18,'metal','z',guards,14,-Math.PI/2,Math.PI,true);
 cyl(146,112,207,46,3,'light','z',guards);b(146,112,213,23,10,8,'frame',guards);
 const screw=new T.Group();screw.position.set(119,112,92);motion.add(screw);
 cyl(78,0,0,7,158,'frame','x',screw);
 const h=[],sv=(t,r,d)=>[156*t+d,r*Math.sin(t*7*Math.PI*2),r*Math.cos(t*7*Math.PI*2)];
 for(let i=0;i<192;i++){
  const t=i/192,u=(i+1)/192;
  for(const d of [0,2]){const a=sv(t,7,d),b=sv(u,7,d),c=sv(u,17,d),e=sv(t,17,d);h.push(a,b,c,a,c,e);}
  const a=sv(t,17,0),b=sv(u,17,0),c=sv(u,17,2),d=sv(t,17,2);h.push(a,b,c,a,c,d);
 }
 flat(h,'light',screw);
 // Low-voltage controls on the small local deck, power supply shown off-board.
 b(137,46,14,173,54,23,'frame');b(137,23,31,173,4,36,'dark');b(49,47,30,4,52,34,'dark');
 b(80,45,30,42,34,8,'teal');b(82,42,36,23,14,5,'dark');
 b(130,44,32,31,29,19,'dark');b(132,42,43,22,14,3,'cyan');
 b(168,44,33,26,28,16,'body');cyl(201,42,34,10,14,'red','z');cyl(201,42,24,13,4,'wire','z');
 b(138,47,48,180,55,4,'metal',guards);
 for(const [x,y,z,c] of [[253,91,116,'cyan'],[270,78,83,'red']])path([[x,y,z],[235,79,59],[177,71,26],[135,55,37]],1.5,c);
 path([[75,56,32],[56,67,45],[57,82,87]],1.8,'wire');
 b(29,237,17,65,41,34,'dark');path([[28,216,21],[20,191,25],[31,64,15],[62,47,20]],1.8,'wire');
 // An independent removable cold catch tray; no bobbin, no automatic puller in this phase.
 b(396,114,3,121,96,6,'metal');
 for(const y of [68,160])b(396,y,10,121,4,14,'light');
 b(455,114,10,4,94,14,'light');b(337,114,9,4,94,11,'light');
 for(const x of [350,444])for(const y of [82,146])b(x,y,-3,9,10,6,'dark');
 b(347,160,29,31,24,51,'dark');
 const fan=new T.Group();fan.position.set(347,145,48);motion.add(fan);
 cyl(0,0,0,13,6,'frame','y',fan);cyl(0,-4,0,4,4,'teal','y',fan);
 for(let i=0;i<5;i++){const a=i*Math.PI*2/5;const blade=b(Math.cos(a)*8,-4,Math.sin(a)*8,13,2,3,'cyan',fan);blade.rotation.y=-a+.43;}
 const line=path([[310,112,92],[330,112,91],[350,115,75],[374,121,37],[392,122,10],[423,108,9],[443,126,9]],1.15,'wire');
 const flakes=[],drops=[];
 for(let i=0;i<23;i++)flakes.push(m(new T.DodecahedronGeometry(2+(i%3)*.52),'teal',0,0,0,motion));
 for(let i=0;i<12;i++)drops.push(m(new T.SphereGeometry(2.2,8,6),i<6?'hot':'wire',0,0,0,motion));
 mat.hot.emissive=new T.Color(0xfb4c20);
 let time=0;
 function step(dt,stage,active){
  if(active)time+=dt;
  const t=time; screw.rotation.x=t*3.2;fan.rotation.y=t*8;
  mat.hot.emissiveIntensity=.1+(stage===2?.35:0)*(.7+.3*Math.sin(t*4));
  flakes.forEach((g,i)=>{const p=(i/23+t*.56)%1,r=5+31*(1-p);g.position.set(146+Math.sin(i*9.31)*r,111+Math.cos(i*5.7)*r*.76,199-p*106);g.rotation.set(i+t,i*2,i+t*2);});
  drops.forEach((g,i)=>{const p=(i/12+t*.47)%1;if(i<6)g.position.set(148+p*148,104+2*Math.cos(i+p*9),91);else line.getPointAt(p,g.position);});
 }
 step(0,0,false);
 return {master,still,motion,guards,step,exportView(){const g=new T.Group();for(const x of [still,screw,fan])g.add(x.clone(true));g.updateMatrixWorld(true);return g;}};
}
