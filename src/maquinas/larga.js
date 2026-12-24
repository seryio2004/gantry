import * as T from 'three';
const V=(x,y,z)=>new T.Vector3(x,y,z);
const pallet={steel:0x9eacc2,metal:0x586e84,frame:0x233d55,teal:0x2cc8ab,copper:0xdd995b,amber:0xffa756,cyan:0x5dcafd,navy:0x152942,blue:0x4e91f1,red:0xff6655,black:0x17232f,white:0xe9f3ff,yellow:0xffdf6c,green:0x43ac91};
const M=(color)=>new T.MeshStandardMaterial({color:pallet[color]??color,roughness:.48,metalness:['metal','steel','copper'].includes(color)?.43:.12,side:T.DoubleSide});
export function createMachine(economical=false){
 const master=new T.Group(), still=new T.Group(), guards=new T.Group(), motion=new T.Group();
 master.add(still,guards,motion);
 const mat={};for(const k of Object.keys(pallet))mat[k]=M(k);
 const mesh=(g,c,x=0,y=0,z=0,p=still)=>{
  const o=new T.Mesh(g,typeof c==='string'?mat[c]:c);o.position.set(x,y,z);p.add(o);return o;
 };
 const box=(x,y,z,a,b,c,k,p)=>mesh(new T.BoxGeometry(a,b,c),k,x,y,z,p);
 const cyl=(x,y,z,r,d,k,axis='x',p=still,r2=r)=>{
  const o=mesh(new T.CylinderGeometry(r,r2,d,36),k,x,y,z,p);
  if(axis==='x')o.rotation.z=-Math.PI/2;if(axis==='z')o.rotation.x=Math.PI/2;return o;
 };
 const tube=(p,r,k,group=still)=>{
  const curve=new T.CatmullRomCurve3(p.map(a=>V(...a)),false,'centripetal');
  return mesh(new T.TubeGeometry(curve,Math.max(20,p.length*7),r,8,false),k,0,0,0,group);
 };
 const sheet=(verts,k,p=still)=>{
  const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(verts.flat(),3));
  g.computeVertexNormals();return mesh(g,k,0,0,0,p);
 };
 function sleeve(x,d,r,th,y,z,k,a=-.02,b=Math.PI+.02,group=still){
  const pos=[],q=(x,r,t)=>[x,y+Math.sin(t)*r,z+Math.cos(t)*r];
  const quad=(a,b,c,d)=>pos.push(a,b,c,a,c,d);
  for(let i=0;i<32;i++){
   const h=a+(b-a)*i/32,j=a+(b-a)*(i+1)/32,iR=r-th;
   quad(q(x,r,h),q(x,r,j),q(x+d,r,j),q(x+d,r,h));
   quad(q(x,iR,j),q(x,iR,h),q(x+d,iR,h),q(x+d,iR,j));
   quad(q(x,r,j),q(x,r,h),q(x,iR,h),q(x,iR,j));
   quad(q(x+d,r,h),q(x+d,r,j),q(x+d,iR,j),q(x+d,iR,h));
  }
  for(const t of [a,b])quad(q(x,r,t),q(x+d,r,t),q(x+d,r-th,t),q(x,r-th,t));
  return sheet(pos,k,group);
 }
 // Bench, machine feet and frame.
 box(540,148,-9,1090,330,18,'frame');
 for(const x of [70,490,995]) for(const y of [26,270]) box(x,y,-21,34,32,8,'black');
 box(268,208,10,453,145,20,'metal');
 for(const x of [200,450]){
  box(x,203,55,26,94,105,'frame');
  box(x,203,18,55,115,8,'steel');
 }
 // Motor, reduction stage and coupling.
 if(economical){
  cyl(88,200,116,32,89,'navy');
  cyl(137,200,116,34,19,'metal');cyl(159,200,116,23,21,'steel');
  box(184,200,82,17,68,71,'frame');cyl(184,200,116,25,17,'steel');
 }else{
  box(93,200,116,100,92,91,'navy');
  for(let i=0;i<8;i++)box(55+i*10,200,116,3,101,94,'metal');
  box(151,200,116,28,101,99,'metal');
  for(const y of [163,237])for(const z of [80,152])cyl(168,y,z,4,6,'steel');
 }
 cyl(177,200,116,22,18,'steel');
 cyl(191,200,116,14,17,'copper');
 // Hopper: sheet tray with sloped walls and removable front.
 function face(a,b,c,d,k,p=still){return sheet([a,b,c,a,c,d],k,p);}
 const A=[156,135,308],B=[294,135,308],C=[294,264,308],D=[156,264,308];
 const a=[204,177,177],b=[246,177,177],c=[246,223,177],d=[204,223,177];
 const hopperMat=new T.MeshStandardMaterial({color:0x45cbb9,roughness:.32,metalness:.3,side:T.DoubleSide});
 face(A,D,d,a,hopperMat);face(D,C,c,d,hopperMat);face(B,C,c,b,hopperMat);face(A,B,b,a,'teal',guards);
 for(const [u,w] of [[A,B],[B,C],[C,D],[D,A]])tube([u,w],3,'steel');
 box(225,219,161,46,7,37,'metal');
 for(const x of [205,245])box(x,200,159,5,45,38,'steel');
 box(225,178,160,40,5,36,'steel',guards);
 // Barrel half-section, screw, three thermal bands and nozzle.
 sleeve(198,281,31,5,200,116,'steel');
 sleeve(198,281,31,5,200,116,'metal',-Math.PI,-.04,guards);
 const screw=new T.Group();screw.position.set(195,200,116);motion.add(screw);
 cyl(143,0,0,11,282,'metal','x',screw);
 const blades=[],angle=t=>t*7.7*Math.PI*2;
 for(let i=0;i<266;i++){
  const p=i/266,q=(i+1)/266;
  const h=(t,r,dx)=>[7+268*t+dx,r*Math.sin(angle(t)),r*Math.cos(angle(t))];
  const f=(t,r,dx)=>h(t,r,dx);
  const a=f(p,11,0),b=f(q,11,0),c=f(q,23,0),d=f(p,23,0);
  const a2=f(p,11,3),b2=f(q,11,3),c2=f(q,23,3),d2=f(p,23,3);
  const quad=(o,g,v,n)=>blades.push(o,g,v,o,v,n);
  quad(a,b,c,d);quad(d2,c2,b2,a2);quad(d,c,c2,d2);
 }
 sheet(blades,'steel',screw);
 const heaters=[];
 for(const x of economical?[388]:[288,349,410]){
  const m=M('copper');m.emissive.set(0xfb3c13);m.emissiveIntensity=.08;
  heaters.push(m);
  sleeve(x,economical?65:40,39,7,200,116,m,-.42,3.54);
  if(economical){
   box(x+26,168,122,55,14,30,'copper');
   cyl(x+27,157,126,5,50,'steel');
   cyl(x+1,157,126,5,5,'amber');
  }
  sleeve(x,economical?65:40,39,7,200,116,m,-3.11,-.44,guards);
  for(const s of [-1,1])box(x+18,200+s*31,149,18,12,10,'black');
  tube([[x+18,169,149],[x+18,145,166],[x+12,115,86],[381,95,34]],2,'red');
 }
 cyl(478,200,116,33,12,'steel');
 cyl(494,200,116,10,22,'copper','x',still,25);
 cyl(507,200,116,7,7,'copper');
 cyl(383,171,132,5,14,'white','y');
 tube([[383,164,132],[389,146,153],[412,119,78],[372,90,35],[280,75,35]],2.1,'cyan');
 sleeve(425,18,42,3,200,116,'white',-.3,3.3);
 // Electronics: illustrative only. Group sits away from hot zone.
 box(246,57,9,355,96,17,'black');
 box(246,13,28,355,5,38,'metal');box(71,57,23,8,90,30,'metal');box(420,57,23,8,90,30,'metal');
 box(246,60,55,349,94,5,'navy',guards);
 box(117,58,27,73,56,22,'steel');
 for(let i=0;i<6;i++)box(97+i*8,57,39,2,43,2,'black');
 box(202,60,20,69,55,8,'green');
 box(208,63,29,26,23,9,'black');
 for(const x of [175,188,220,231])box(x,44,28,7,8,9,'white');
 box(271,61,23,43,48,13,'blue');box(271,62,32,24,17,5,'black');
 box(331,61,27,48,45,22,'amber');box(330,63,41,27,21,6,'white');
 box(386,57,26,37,42,24,'black');cyl(385,54,46,14,14,'red','z');cyl(385,54,39,18,4,'yellow','z');
 tube([[145,56,40],[153,55,37],[175,52,36]],2.3,'yellow');
 tube([[220,69,34],[231,81,39],[269,83,36]],2.3,'cyan');
 tube([[290,75,37],[316,84,38],[330,75,42]],2.15,'red');
 tube([[350,65,41],[365,76,45],[385,71,41]],2.1,'yellow');
 tube([[274,80,40],[248,109,32],[114,119,54],[112,156,77]],2.4,'yellow');
 // Cooling, sensing and spool.
 box(616,201,12,199,124,23,'frame');
 const fans=[];
 for(const x of economical?[630]:[569,630,691]){
  box(x,221,81,economical?67:53,21,68,'navy');
  cyl(x,207,82,24,7,'metal','y');
  const fan=new T.Group();fan.position.set(x,201,82);motion.add(fan);fans.push(fan);
  cyl(0,0,0,7,6,'teal','y',fan);
  for(let i=0;i<5;i++){const t=2*Math.PI*i/5;const blade=box(Math.cos(t)*13,0,Math.sin(t)*13,20,3,6,'cyan',fan);blade.rotation.y=-t+.45;}
 }
 box(800,201,16,136,135,30,'frame');
 if(!economical){
  box(751,202,73,37,51,82,'blue');box(751,173,116,38,12,18,'white');
  box(751,237,116,38,14,18,'white');
 }else{
  box(747,166,35,43,13,7,'steel');
  box(732,166,43,5,14,17,'steel');box(762,166,42,4,12,15,'steel');
 }
 box(803,226,82,40,31,127,'metal');
 for(const z of [101,131])cyl(807,197,z,13,23,'teal','y');
 box(985,203,16,165,146,30,'frame');
 for(const y of [153,249])box(987,y,91,31,12,148,'metal');
 const spool=new T.Group();spool.position.set(985,202,161);motion.add(spool);
 cyl(0,-36,0,84,9,'navy','y',spool);cyl(0,36,0,84,9,'navy','y',spool);
 cyl(0,0,0,43,68,'teal','y',spool);cyl(0,0,0,12,94,'steel','y',spool);
 for(let i=0;i<10;i++){
  const ang=i*Math.PI/5;
  for(const y of [-42,42]){
   const ray=box(Math.cos(ang)*61,y,Math.sin(ang)*61,34,4,7,'blue',spool);
   ray.rotation.y=-ang;
  }
 }
 if(economical){cyl(985,153,161,13,15,'steel','y');box(1009,144,161,62,7,8,'copper');cyl(1037,136,161,9,19,'black','y');}
 const filamentMat=new T.MeshStandardMaterial({color:0xf99169,emissive:0xd25932,emissiveIntensity:.3,roughness:.28});
 const line=[[510,200,116],[560,200,116],[682,200,116],[751,200,116],[806,200,116],[864,202,119],[919,202,136],[945,202,160]];
 const curve=new T.CatmullRomCurve3(line.map(a=>V(...a)));
 tube(line,1.8,filamentMat);
 const pellets=[],hot=[],flow=[];
 for(let i=0;i<40;i++){const q=mesh(new T.DodecahedronGeometry(3+(i%3)*.65),'teal',0,0,0,motion);pellets.push(q);}
 for(let i=0;i<18;i++)hot.push(mesh(new T.SphereGeometry(3.2,9,6),filamentMat,0,0,0,motion));
 for(let i=0;i<12;i++)flow.push(mesh(new T.SphereGeometry(3.6,9,6),'yellow',0,0,0,motion));
 let time=0;
 function step(dt,stage,active){
  if(active)time+=dt;
  const t=time;
  screw.rotation.x=t*3.1;spool.rotation.y=economical?-Math.floor(t)*.67-Math.min(1,(t%1)*2.3)*.67:-t*1.35;fans.forEach((g,i)=>g.rotation.y=t*(7+i*1.5));
  heaters.forEach((m,i)=>m.emissiveIntensity=.2+(stage===2?.55:.14)*(.65+.35*Math.sin(3*t+i)));
  pellets.forEach((m,i)=>{
   const p=(t*.63+i/40)%1,spread=11+37*(1-p),q=(i*17)%40/40;
   m.position.set(225+Math.sin(i*12.89)*spread,198+Math.cos(i*6.37)*spread*.76,282-p*(162-q*9));
   m.rotation.set(i+t,2*i+t,i*.3);
  });
  hot.forEach((m,i)=>{
   const p=(i/18+t*.47)%1,x=230+251*p;
   m.material=i<7?mat.amber:filamentMat;
   m.position.set(x,200-13+3*Math.sin(i+t*2),116+9*Math.sin(x*.038-t*2));
  });
  flow.forEach((m,i)=>curve.getPointAt((i/12+t*.39)%1,m.position));
 }
 step(0,0,false);
 return {master,still,motion,guards,step,exportView(){
  const g=new T.Group();
  for(const child of [still,screw,spool,...fans])g.add(child.clone(true));
  g.updateMatrixWorld(true);return g;
 }};
}
